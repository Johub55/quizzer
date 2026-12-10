import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
} from 'firebase/firestore';
import { OperationType, auth, db, handleFirestoreError } from '../firebase';
import {
  evaluateRoundElimination,
  generateRoomCode,
  getEffectiveCorrectColors,
  pickWildcardLotteryWinners,
  resolveSessionEstimationThreshold,
  shouldTriggerAutoEstimation,
} from '../shared/quizLogic';
import type {
  AutoEstimationConfig,
  MediaPlaybackState,
  PillarColorId,
  PlayerState,
  Quiz,
  QuizQuestion,
  RoomPhase,
  RoomSnapshot,
  RoundEvaluation,
} from '../shared/types';

const HOST_SECRET_STORAGE_KEY = 'paaltjesquiz_fb_host_secret_v1';

interface StoredHostSecret {
  roomCode: string;
  secret: string;
}

function readStoredHostSecret(roomCode: string): string | null {
  try {
    const localRaw = window.localStorage.getItem(HOST_SECRET_STORAGE_KEY);
    if (localRaw) {
      const parsed = JSON.parse(localRaw) as StoredHostSecret;
      if (parsed.roomCode === roomCode && typeof parsed.secret === 'string') {
        return parsed.secret;
      }
    }
    const sessionRaw = window.sessionStorage.getItem(HOST_SECRET_STORAGE_KEY);
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw) as StoredHostSecret;
      if (parsed.roomCode === roomCode && typeof parsed.secret === 'string') {
        return parsed.secret;
      }
    }
  } catch {
    // Ignore storage issues
  }
  return null;
}

function writeStoredHostSecret(roomCode: string, secret: string): void {
  const payload = JSON.stringify({ roomCode, secret });
  try {
    window.localStorage.setItem(HOST_SECRET_STORAGE_KEY, payload);
  } catch {
    // Ignore storage issues
  }
  try {
    window.sessionStorage.setItem(HOST_SECRET_STORAGE_KEY, payload);
  } catch {
    // Ignore storage issues
  }
}

function makeSecret(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '') + Math.random().toString(36).slice(2, 10);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}${Math.random().toString(36).slice(2, 10)}`;
}

function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function timestampToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  return new Date().toISOString();
}

function sanitizeQuizForFirestore(quiz: Quiz): Quiz {
  const cleanQuestions = quiz.questions.slice(0, 50).map((q, idx) => ({
    ...q,
    id: q.id || `q-${idx + 1}`,
    prompt: (q.prompt || `Vraag ${idx + 1}`).slice(0, 500),
    subtitle: (q.subtitle || '').slice(0, 400),
    isWildcard: Boolean(q.isWildcard),
  }));

  return stripUndefinedDeep({
    ...quiz,
    title: quiz.title.trim().slice(0, 160),
    description: (quiz.description || '').trim().slice(0, 500),
    questions: cleanQuestions,
  });
}

function mapDocToQuiz(data: DocumentData, id: string): Quiz {
  return {
    id,
    title: String(data.title || 'Naamloze quiz'),
    description: String(data.description || ''),
    createdAt: timestampToIso(data.createdAt),
    updatedAt: timestampToIso(data.updatedAt),
    autoEstimation: (data.autoEstimation || {}) as AutoEstimationConfig,
    questions: Array.isArray(data.questions) ? (data.questions as QuizQuestion[]) : [],
  };
}

function mapDocToPlayer(data: DocumentData, id: string): PlayerState {
  const selectedColors = Array.isArray(data.selectedColors)
    ? (data.selectedColors as PillarColorId[])
    : [];
  return {
    id,
    name: String(data.name || 'Speler'),
    connected: true,
    eliminated: Boolean(data.eliminated),
    eliminatedAtQuestion:
      typeof data.eliminatedAtQuestion === 'number' ? data.eliminatedAtQuestion : null,
    eliminatedBeforeRound: Boolean(data.eliminatedBeforeRound),
    currentAnswer:
      typeof data.currentAnswer === 'string'
        ? (data.currentAnswer as PillarColorId)
        : selectedColors[0] ?? null,
    selectedColors,
    mixedHex: typeof data.mixedHex === 'string' ? data.mixedHex : null,
    estimateValue: typeof data.estimateValue === 'number' ? data.estimateValue : null,
    lastMatchScore: typeof data.lastMatchScore === 'number' ? data.lastMatchScore : null,
    revivedByWildcard: Boolean(data.revivedByWildcard),
    answeredAt: null,
    seed: Number(data.joinedAt || 1) % 100000,
  };
}

function getActiveQuestionFromRoom(data: DocumentData): QuizQuestion | undefined {
  const quiz = data.quiz as Quiz;
  if (data.isAutoEstimationActive) {
    const cfg = quiz.autoEstimation;
    return {
      id: 'auto-estimation-round',
      questionType: 'estimation',
      prompt: cfg?.prompt || 'Finale-benadering',
      subtitle: cfg?.subtitle || '',
      media: { type: 'none', url: '' },
      options: [],
      correctColors: [],
      selectionRule: 'single',
      showLabelsOnBeamer: true,
      isWildcard: false,
      estimation: {
        targetNumber: cfg?.targetNumber ?? 100,
        unit: cfg?.unit ?? '',
        keepTopCount: cfg?.keepTopCount ?? 1,
      },
    };
  }
  const idx = typeof data.currentQuestionIndex === 'number' ? data.currentQuestionIndex : 0;
  return quiz?.questions?.[idx];
}

function buildSnapshotFromRoomDoc(
  roomData: DocumentData,
  players: PlayerState[],
  role: 'host' | 'beamer' | 'player'
): RoomSnapshot {
  const rawQuiz = roomData.quiz as Quiz;
  const activeQuestion = getActiveQuestionFromRoom(roomData);
  const liveCorrectColors = Array.isArray(roomData.liveCorrectColors)
    ? (roomData.liveCorrectColors as PillarColorId[])
    : null;
  const effectiveCorrectColors = getEffectiveCorrectColors(activeQuestion, liveCorrectColors);
  const effectiveTargetHex =
    (typeof roomData.liveTargetHex === 'string' ? roomData.liveTargetHex : null) ??
    activeQuestion?.colorMix?.targetHex ??
    null;
  const effectiveMinMatchPercent =
    (typeof roomData.liveMinMatchPercent === 'number' ? roomData.liveMinMatchPercent : null) ??
    activeQuestion?.colorMix?.minMatchPercent ??
    75;
  const effectiveTargetNumber =
    (typeof roomData.liveTargetNumber === 'number' ? roomData.liveTargetNumber : null) ??
    activeQuestion?.estimation?.targetNumber ??
    null;

  const phase = (roomData.phase as RoomPhase) || 'LOBBY';
  const canSeeSecrets = role === 'host' || phase === 'REVEAL_RESULT' || phase === 'PODIUM';

  const quizForClient: Quiz =
    roomData.isAutoEstimationActive && activeQuestion
      ? { ...rawQuiz, questions: [...rawQuiz.questions, activeQuestion] }
      : rawQuiz;

  const effectiveIndex = roomData.isAutoEstimationActive
    ? rawQuiz.questions.length
    : Number(roomData.currentQuestionIndex || 0);

  return {
    roomCode: String(roomData.roomCode || ''),
    quiz: quizForClient,
    phase,
    currentQuestionIndex: effectiveIndex,
    isAutoEstimationActive: Boolean(roomData.isAutoEstimationActive),
    autoEstimationReady: Boolean(roomData.autoEstimationReady),
    sessionEstimationThreshold:
      typeof roomData.sessionEstimationThreshold === 'number'
        ? roomData.sessionEstimationThreshold
        : null,
    answersLocked: Boolean(roomData.answersLocked),
    wildcardActive: Boolean(roomData.wildcardActive),
    lastWildcardRevivedIds: Array.isArray(roomData.lastWildcardRevivedIds)
      ? (roomData.lastWildcardRevivedIds as string[])
      : [],
    liveCorrectColors: canSeeSecrets ? liveCorrectColors : null,
    effectiveCorrectColors: canSeeSecrets ? effectiveCorrectColors : [],
    liveTargetHex: canSeeSecrets
      ? typeof roomData.liveTargetHex === 'string'
        ? roomData.liveTargetHex
        : null
      : null,
    effectiveTargetHex: canSeeSecrets
      ? effectiveTargetHex
      : activeQuestion?.colorMix?.hideTargetPreviewOnQuestion
        ? null
        : effectiveTargetHex,
    liveMinMatchPercent:
      typeof roomData.liveMinMatchPercent === 'number' ? roomData.liveMinMatchPercent : null,
    effectiveMinMatchPercent,
    liveTargetNumber: canSeeSecrets
      ? typeof roomData.liveTargetNumber === 'number'
        ? roomData.liveTargetNumber
        : null
      : null,
    effectiveTargetNumber: canSeeSecrets ? effectiveTargetNumber : null,
    players,
    mediaPlayback: (roomData.mediaPlayback as MediaPlaybackState) || {
      command: 'pause',
      nonce: 0,
    },
    roundSummary: (roomData.roundSummary as RoundEvaluation | null) ?? null,
  };
}

// ---------- Cloud Quiz CRUD ----------

export async function loadCloudQuizzes(uid?: string | null): Promise<Quiz[]> {
  try {
    const publicQ = query(
      collection(db, 'quizzes'),
      where('isPublic', '==', true),
      limit(30)
    );
    const snap = await getDocs(publicQ);
    const map = new Map<string, Quiz>();
    for (const d of snap.docs) {
      map.set(d.id, mapDocToQuiz(d.data(), d.id));
    }

    if (uid) {
      const ownQ = query(collection(db, 'quizzes'), where('ownerId', '==', uid), limit(50));
      const ownSnap = await getDocs(ownQ);
      for (const d of ownSnap.docs) {
        map.set(d.id, mapDocToQuiz(d.data(), d.id));
      }
    }

    return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.LIST, 'quizzes');
    }
    return [];
  }
}

export async function saveCloudQuiz(quiz: Quiz): Promise<Quiz | null> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return null;

  const cleanId = quiz.id.replace(/[^a-zA-Z0-9_-]/g, '') || `quiz-${Date.now().toString(36)}`;
  const sanitized = sanitizeQuizForFirestore({ ...quiz, id: cleanId });
  const ref = doc(db, 'quizzes', cleanId);

  try {
    const existingSnap = await getDoc(ref);
    if (existingSnap.exists()) {
      await updateDoc(ref, {
        title: sanitized.title,
        description: sanitized.description,
        isPublic: false,
        autoEstimation: sanitized.autoEstimation,
        questions: sanitized.questions,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        id: cleanId,
        title: sanitized.title,
        description: sanitized.description,
        ownerId: user.uid,
        isPublic: false,
        autoEstimation: sanitized.autoEstimation,
        questions: sanitized.questions,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return sanitized;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `quizzes/${cleanId}`);
  }
}

export async function deleteCloudQuiz(quizId: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const ref = doc(db, 'quizzes', quizId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `quizzes/${quizId}`);
  }
}

// ---------- Live Room Hosting & Playing ----------

export async function createFirebaseRoom(quiz: Quiz): Promise<{
  roomCode: string;
  hostToken: string;
}> {
  const cleanQuiz = sanitizeQuizForFirestore(quiz);
  const hostSecret = makeSecret();

  for (let attempt = 0; attempt < 8; attempt++) {
    const roomCode = generateRoomCode();
    const roomRef = doc(db, 'rooms', roomCode);
    try {
      const existing = await getDoc(roomRef);
      if (existing.exists()) continue;

      const privateRef = doc(db, 'rooms', roomCode, 'private', 'host');
      const batch = writeBatch(db);
      const threshold = resolveSessionEstimationThreshold(cleanQuiz.autoEstimation);

      batch.set(roomRef, {
        roomCode,
        ownerId: auth.currentUser?.uid ?? null,
        quiz: cleanQuiz,
        phase: 'LOBBY',
        currentQuestionIndex: 0,
        isAutoEstimationActive: false,
        alreadyRanAutoEstimation: false,
        autoEstimationReady: false,
        sessionEstimationThreshold: threshold,
        answersLocked: false,
        wildcardActive: false,
        lastWildcardRevivedIds: [],
        liveCorrectColors: null,
        liveTargetHex: null,
        liveMinMatchPercent: null,
        liveTargetNumber: null,
        mediaPlayback: {
          command: 'pause',
          nonce: Date.now(),
          showDuringResults: false,
          spotlightMedia: false,
        },
        roundSummary: null,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(privateRef, {
        secret: hostSecret,
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      writeStoredHostSecret(roomCode, hostSecret);
      return { roomCode, hostToken: hostSecret };
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `rooms/${roomCode}`);
    }
  }

  throw new Error('Kon geen unieke kamercode aanmaken. Probeer opnieuw.');
}

function rotateHostSecretInBatch(
  batch: ReturnType<typeof writeBatch>,
  roomCode: string
): string | null {
  const current = readStoredHostSecret(roomCode);
  const next = makeSecret();
  if (!current) {
    return null;
  }
  const privateRef = doc(db, 'rooms', roomCode, 'private', 'host');
  batch.update(privateRef, {
    prevSecret: current,
    secret: next,
    updatedAt: serverTimestamp(),
  });
  return next;
}

const roomHostQueues = new Map<string, Promise<unknown>>();

function enqueueHostOp<T>(roomCode: string, task: () => Promise<T>): Promise<T> {
  const clean = roomCode.trim().toUpperCase();
  const prev = roomHostQueues.get(clean) ?? Promise.resolve();
  const next = prev.catch(() => undefined).then(task);
  roomHostQueues.set(clean, next);
  return next;
}

export async function checkFirebaseRoomExists(roomCode: string): Promise<boolean> {
  const clean = roomCode.trim().toUpperCase();
  if (!clean) return false;
  try {
    const snap = await getDoc(doc(db, 'rooms', clean));
    return snap.exists();
  } catch (error) {
    if (error instanceof Error && error.message.toLowerCase().includes('permission')) {
      handleFirestoreError(error, OperationType.GET, `rooms/${clean}`);
    }
    return false;
  }
}

export async function joinFirebaseRoomAsPlayer(
  roomCode: string,
  playerName: string,
  existingPlayerId?: string
): Promise<{ playerId: string }> {
  const cleanCode = roomCode.trim().toUpperCase();
  const cleanName = playerName.trim().slice(0, 28);
  const roomRef = doc(db, 'rooms', cleanCode);

  let roomSnap;
  try {
    roomSnap = await getDoc(roomRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `rooms/${cleanCode}`);
  }

  if (!roomSnap.exists()) {
    throw new Error(`Groepscode "${cleanCode}" niet gevonden. Controleer de code op het scherm.`);
  }

  if (existingPlayerId) {
    const existingRef = doc(db, 'rooms', cleanCode, 'players', existingPlayerId);
    const existingPlayer = await getDoc(existingRef);
    if (existingPlayer.exists()) {
      return { playerId: existingPlayerId };
    }
  }

  const playerId = `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
  const playerRef = doc(db, 'rooms', cleanCode, 'players', playerId);

  try {
    await setDoc(playerRef, {
      id: playerId,
      name: cleanName,
      joinedAt: Date.now(),
      currentAnswer: null,
      selectedColors: [],
      mixedHex: null,
      estimateValue: null,
      eliminated: false,
      eliminatedBeforeRound: false,
      eliminatedAtQuestion: null,
      lastMatchScore: null,
      revivedByWildcard: false,
      updatedAt: serverTimestamp(),
    });
    return { playerId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `rooms/${cleanCode}/players/${playerId}`);
  }
}

export async function submitPlayerAnswerFirestore(
  roomCode: string,
  playerId: string,
  player: PlayerState,
  question: QuizQuestion | undefined,
  color: PillarColorId
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  const rule = question?.selectionRule || 'single';
  const current =
    player.selectedColors && player.selectedColors.length > 0
      ? player.selectedColors
      : player.currentAnswer
        ? [player.currentAnswer]
        : [];

  let nextSelected: PillarColorId[];
  if (rule === 'single') {
    nextSelected = [color];
  } else if (current.includes(color)) {
    nextSelected = current.filter((c) => c !== color);
  } else {
    nextSelected = [...current, color];
  }

  const playerRef = doc(db, 'rooms', cleanCode, 'players', playerId);
  try {
    await updateDoc(playerRef, {
      selectedColors: nextSelected,
      currentAnswer: nextSelected[0] ?? null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${cleanCode}/players/${playerId}`);
  }
}

export async function submitPlayerColorMixFirestore(
  roomCode: string,
  playerId: string,
  mixedHex: string
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (!/^#[0-9A-Fa-f]{6}$/.test(mixedHex)) return;
  const playerRef = doc(db, 'rooms', cleanCode, 'players', playerId);
  try {
    await updateDoc(playerRef, {
      mixedHex: mixedHex.toUpperCase(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${cleanCode}/players/${playerId}`);
  }
}

export async function submitPlayerEstimateFirestore(
  roomCode: string,
  playerId: string,
  estimateValue: number
): Promise<void> {
  const cleanCode = roomCode.trim().toUpperCase();
  if (!Number.isFinite(estimateValue)) return;
  const playerRef = doc(db, 'rooms', cleanCode, 'players', playerId);
  try {
    await updateDoc(playerRef, {
      estimateValue,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `rooms/${cleanCode}/players/${playerId}`);
  }
}

// ---------- Host Actions (Atomic Batch with Secret Rotation) ----------

export function hostStartQuestionFirestore(
  roomCode: string,
  snapshot: RoomSnapshot,
  questionIndex: number
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const baseQuestionsCount = snapshot.isAutoEstimationActive
      ? snapshot.quiz.questions.length - 1
      : snapshot.quiz.questions.length;
    const boundedIdx = Math.max(0, Math.min(questionIndex, Math.max(0, baseQuestionsCount - 1)));
    const q = snapshot.quiz.questions[boundedIdx];

    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    const roomRef = doc(db, 'rooms', cleanCode);

    batch.update(roomRef, {
      isAutoEstimationActive: false,
      autoEstimationReady: false,
      currentQuestionIndex: boundedIdx,
      phase: 'QUESTION',
      answersLocked: false,
      wildcardActive: Boolean(q?.isWildcard),
      lastWildcardRevivedIds: [],
      liveCorrectColors: null,
      liveTargetHex: null,
      liveMinMatchPercent: null,
      liveTargetNumber: null,
      roundSummary: null,
      mediaPlayback: {
        command: 'pause',
        nonce: Date.now(),
        showDuringResults:
          (q?.media?.timing ?? (q?.media?.showAfterAnswer ? 'also_after' : 'question_only')) !==
          'question_only',
        spotlightMedia: false,
      },
      updatedAt: serverTimestamp(),
    });

    for (const p of snapshot.players) {
      const pRef = doc(db, 'rooms', cleanCode, 'players', p.id);
      batch.update(pRef, {
        currentAnswer: null,
        selectedColors: [],
        mixedHex: null,
        estimateValue: null,
        lastMatchScore: null,
        eliminatedBeforeRound: p.eliminated,
        revivedByWildcard: false,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostStartAutoEstimationFirestore(
  roomCode: string,
  snapshot: RoomSnapshot
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    const roomRef = doc(db, 'rooms', cleanCode);

    batch.update(roomRef, {
      isAutoEstimationActive: true,
      alreadyRanAutoEstimation: true,
      autoEstimationReady: false,
      phase: 'QUESTION',
      answersLocked: false,
      wildcardActive: false,
      lastWildcardRevivedIds: [],
      liveCorrectColors: null,
      liveTargetHex: null,
      liveMinMatchPercent: null,
      liveTargetNumber: null,
      roundSummary: null,
      mediaPlayback: {
        command: 'pause',
        nonce: Date.now(),
        showDuringResults: false,
        spotlightMedia: false,
      },
      updatedAt: serverTimestamp(),
    });

    for (const p of snapshot.players) {
      const pRef = doc(db, 'rooms', cleanCode, 'players', p.id);
      batch.update(pRef, {
        currentAnswer: null,
        selectedColors: [],
        mixedHex: null,
        estimateValue: null,
        lastMatchScore: null,
        eliminatedBeforeRound: p.eliminated,
        revivedByWildcard: false,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostSetPhaseFirestore(
  roomCode: string,
  snapshot: RoomSnapshot,
  nextPhase: RoomPhase
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    const roomRef = doc(db, 'rooms', cleanCode);

    if (nextPhase === 'REVEAL_RESULT') {
      const currentQ = snapshot.quiz.questions[snapshot.currentQuestionIndex];
      if (currentQ) {
        const { updatedPlayers, evaluation } = evaluateRoundElimination(snapshot.players, {
          question: currentQ,
          questionIndex: snapshot.currentQuestionIndex,
          effectiveCorrectColors: snapshot.effectiveCorrectColors,
          effectiveTargetHex: snapshot.effectiveTargetHex,
          effectiveMinMatchPercent: snapshot.effectiveMinMatchPercent,
          effectiveTargetNumber: snapshot.effectiveTargetNumber,
          isWildcardRound: snapshot.wildcardActive,
        });

        const activeCount = updatedPlayers.filter((p) => !p.eliminated).length;
        const baseQuestionsCount = snapshot.isAutoEstimationActive
          ? snapshot.quiz.questions.length - 1
          : snapshot.quiz.questions.length;
        const autoReady = shouldTriggerAutoEstimation({
          config: snapshot.quiz.autoEstimation,
          sessionThreshold: snapshot.sessionEstimationThreshold,
          activePlayersCount: activeCount,
          currentQuestionIndex: snapshot.currentQuestionIndex,
          totalQuestionsCount: baseQuestionsCount,
          alreadyRanAutoEstimation: snapshot.isAutoEstimationActive,
          currentQuestionType: currentQ.questionType,
        });

        const revivedIds = updatedPlayers
          .filter((p) => p.revivedByWildcard)
          .map((p) => p.id);

        batch.update(roomRef, {
          phase: 'REVEAL_RESULT',
          answersLocked: true,
          autoEstimationReady: autoReady,
          lastWildcardRevivedIds: revivedIds,
          roundSummary: stripUndefinedDeep(evaluation),
          updatedAt: serverTimestamp(),
        });

        for (const p of updatedPlayers) {
          const pRef = doc(db, 'rooms', cleanCode, 'players', p.id);
          batch.update(pRef, {
            eliminated: p.eliminated,
            eliminatedAtQuestion: p.eliminatedAtQuestion,
            lastMatchScore: p.lastMatchScore,
            revivedByWildcard: Boolean(p.revivedByWildcard),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } else {
      batch.update(roomRef, {
        phase: nextPhase,
        answersLocked: nextPhase === 'MAP_CIRCLES' ? true : snapshot.answersLocked,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostToggleWildcardRoundFirestore(
  roomCode: string,
  wildcardActive: boolean
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    batch.update(doc(db, 'rooms', cleanCode), {
      wildcardActive,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostDrawWildcardLotteryFirestore(
  roomCode: string,
  snapshot: RoomSnapshot,
  count = 1
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const winnerIds = pickWildcardLotteryWinners(snapshot.players, count);
    if (winnerIds.length === 0) return;

    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    batch.update(doc(db, 'rooms', cleanCode), {
      lastWildcardRevivedIds: winnerIds,
      updatedAt: serverTimestamp(),
    });

    for (const id of winnerIds) {
      batch.update(doc(db, 'rooms', cleanCode, 'players', id), {
        eliminated: false,
        eliminatedBeforeRound: false,
        eliminatedAtQuestion: null,
        revivedByWildcard: true,
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostUpdateRoomFieldsFirestore(
  roomCode: string,
  fields: Record<string, unknown>
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    batch.update(doc(db, 'rooms', cleanCode), {
      ...stripUndefinedDeep(fields),
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${cleanCode}`);
    }
  });
}

export function hostOverrideEvaluationFirestore(
  roomCode: string,
  snapshot: RoomSnapshot,
  overrideFields: Record<string, unknown>,
  reEvalPatch: {
    effectiveCorrectColors?: PillarColorId[];
    effectiveTargetHex?: string | null;
    effectiveMinMatchPercent?: number;
    effectiveTargetNumber?: number | null;
  }
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    const roomRef = doc(db, 'rooms', cleanCode);

    if (snapshot.phase === 'REVEAL_RESULT') {
      const currentQ = snapshot.quiz.questions[snapshot.currentQuestionIndex];
      if (currentQ) {
        const { updatedPlayers, evaluation } = evaluateRoundElimination(snapshot.players, {
          question: currentQ,
          questionIndex: snapshot.currentQuestionIndex,
          effectiveCorrectColors: reEvalPatch.effectiveCorrectColors ?? snapshot.effectiveCorrectColors,
          effectiveTargetHex:
            reEvalPatch.effectiveTargetHex !== undefined
              ? reEvalPatch.effectiveTargetHex
              : snapshot.effectiveTargetHex,
          effectiveMinMatchPercent:
            reEvalPatch.effectiveMinMatchPercent ?? snapshot.effectiveMinMatchPercent,
          effectiveTargetNumber:
            reEvalPatch.effectiveTargetNumber !== undefined
              ? reEvalPatch.effectiveTargetNumber
              : snapshot.effectiveTargetNumber,
          isWildcardRound: snapshot.wildcardActive,
        });

        const activeCount = updatedPlayers.filter((p) => !p.eliminated).length;
        const baseQuestionsCount = snapshot.isAutoEstimationActive
          ? snapshot.quiz.questions.length - 1
          : snapshot.quiz.questions.length;
        const autoReady = shouldTriggerAutoEstimation({
          config: snapshot.quiz.autoEstimation,
          sessionThreshold: snapshot.sessionEstimationThreshold,
          activePlayersCount: activeCount,
          currentQuestionIndex: snapshot.currentQuestionIndex,
          totalQuestionsCount: baseQuestionsCount,
          alreadyRanAutoEstimation: snapshot.isAutoEstimationActive,
          currentQuestionType: currentQ.questionType,
        });

        batch.update(roomRef, {
          ...stripUndefinedDeep(overrideFields),
          autoEstimationReady: autoReady,
          lastWildcardRevivedIds: updatedPlayers
            .filter((p) => p.revivedByWildcard)
            .map((p) => p.id),
          roundSummary: stripUndefinedDeep(evaluation),
          updatedAt: serverTimestamp(),
        });

        for (const p of updatedPlayers) {
          batch.update(doc(db, 'rooms', cleanCode, 'players', p.id), {
            eliminated: p.eliminated,
            eliminatedAtQuestion: p.eliminatedAtQuestion,
            lastMatchScore: p.lastMatchScore,
            revivedByWildcard: Boolean(p.revivedByWildcard),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } else {
      batch.update(roomRef, {
        ...stripUndefinedDeep(overrideFields),
        updatedAt: serverTimestamp(),
      });
    }

    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostReviveAllFirestore(
  roomCode: string,
  players: readonly PlayerState[]
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    batch.update(doc(db, 'rooms', cleanCode), {
      autoEstimationReady: false,
      updatedAt: serverTimestamp(),
    });
    for (const p of players) {
      batch.update(doc(db, 'rooms', cleanCode, 'players', p.id), {
        eliminated: false,
        eliminatedBeforeRound: false,
        eliminatedAtQuestion: null,
        revivedByWildcard: false,
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `rooms/${cleanCode}`);
    }
  });
}

export function hostTogglePlayerEliminatedFirestore(
  roomCode: string,
  playerId: string,
  eliminated: boolean,
  currentQuestionIndex: number
): Promise<void> {
  return enqueueHostOp(roomCode, async () => {
    const cleanCode = roomCode.trim().toUpperCase();
    const batch = writeBatch(db);
    const nextSecret = rotateHostSecretInBatch(batch, cleanCode);
    batch.update(doc(db, 'rooms', cleanCode, 'players', playerId), {
      eliminated,
      eliminatedBeforeRound: eliminated,
      eliminatedAtQuestion: eliminated ? currentQuestionIndex : null,
      revivedByWildcard: !eliminated,
      updatedAt: serverTimestamp(),
    });
    try {
      await batch.commit();
      if (nextSecret) writeStoredHostSecret(cleanCode, nextSecret);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `rooms/${cleanCode}/players/${playerId}`);
    }
  });
}

// ---------- Real-Time Subscriptions ----------

export function subscribeToFirebaseRoom(params: {
  roomCode: string;
  role: 'host' | 'beamer' | 'player';
  playerId?: string;
  onSnapshot: (snapshot: RoomSnapshot) => void;
  onNotFound: () => void;
  onError: (message: string) => void;
}): () => void {
  const { roomCode, role, playerId, onSnapshot: emitSnapshot, onNotFound, onError } = params;
  const cleanCode = roomCode.trim().toUpperCase();

  let cancelled = false;
  let unsubRoom: (() => void) | null = null;
  let unsubPlayers: (() => void) | null = null;
  let latestRoomData: DocumentData | null = null;
  let latestPlayers: PlayerState[] = [];

  const flush = () => {
    if (!latestRoomData) return;
    emitSnapshot(buildSnapshotFromRoomDoc(latestRoomData, latestPlayers, role));
  };

  void (async () => {
    try {
      const initialSnap = await getDoc(doc(db, 'rooms', cleanCode));
      if (cancelled) return;
      if (!initialSnap.exists()) {
        onNotFound();
        return;
      }

      unsubRoom = onSnapshot(
        doc(db, 'rooms', cleanCode),
        (docSnap) => {
          if (!docSnap.exists()) {
            onNotFound();
            return;
          }
          latestRoomData = docSnap.data();
          flush();
        },
        (error) => {
          onError(error.message);
          handleFirestoreError(error, OperationType.GET, `rooms/${cleanCode}`);
        }
      );

      if (role === 'player' && playerId) {
        unsubPlayers = onSnapshot(
          doc(db, 'rooms', cleanCode, 'players', playerId),
          (pSnap) => {
            latestPlayers = pSnap.exists() ? [mapDocToPlayer(pSnap.data(), pSnap.id)] : [];
            flush();
          },
          (error) => {
            onError(error.message);
            handleFirestoreError(
              error,
              OperationType.GET,
              `rooms/${cleanCode}/players/${playerId}`
            );
          }
        );
      } else {
        const playersQuery = query(
          collection(db, 'rooms', cleanCode, 'players'),
          limit(100)
        );
        unsubPlayers = onSnapshot(
          playersQuery,
          (qSnap) => {
            latestPlayers = qSnap.docs.map((d) => mapDocToPlayer(d.data(), d.id));
            flush();
          },
          (error) => {
            onError(error.message);
            handleFirestoreError(error, OperationType.LIST, `rooms/${cleanCode}/players`);
          }
        );
      }
    } catch (error) {
      if (!cancelled) {
        onError(error instanceof Error ? error.message : 'Verbinding met Firestore mislukt.');
      }
    }
  })();

  return () => {
    cancelled = true;
    unsubRoom?.();
    unsubPlayers?.();
  };
}
