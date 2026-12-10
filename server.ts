import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import express from 'express';
import multer from 'multer';
import { WebSocket, WebSocketServer } from 'ws';
import { SEED_QUIZZES } from './src/data/seedQuizzes.ts';
import {
  evaluateRoundElimination,
  generateRoomCode,
  getEffectiveCorrectColors,
  hashSeed,
  resolveSessionEstimationThreshold,
  shouldTriggerAutoEstimation,
} from './src/shared/quizLogic.ts';
import {
  PILLAR_COLORS,
  type AutoEstimationConfig,
  type ColorMixConfig,
  type EstimationConfig,
  type MediaPlaybackState,
  type MediaType,
  type PillarColorId,
  type PlayerState,
  type QuestionType,
  type Quiz,
  type QuizQuestion,
  type RoomPhase,
  type RoomSnapshot,
  type RoundEvaluation,
  type SelectionRule,
} from './src/shared/types.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, 'data');
const QUIZZES_FILE = path.join(DATA_DIR, 'quizzes.json');
const UPLOADS_DIR = path.resolve(__dirname, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(UPLOADS_DIR, { recursive: true });

const DEFAULT_AUTO_ESTIMATION: AutoEstimationConfig = {
  triggerMode: 'variable',
  fixedThreshold: 4,
  variableMin: 2,
  variableMax: 5,
  prompt: 'Finale-benadering: Hoeveel meter hoog is de Domtoren in Utrecht?',
  subtitle: 'Wie er het dichtst bij zit wint de ronde!',
  targetNumber: 112,
  unit: 'meter',
  keepTopCount: 1,
};

function loadQuizzes(): Quiz[] {
  try {
    if (!fs.existsSync(QUIZZES_FILE)) {
      saveQuizzes(SEED_QUIZZES);
      return structuredClone(SEED_QUIZZES);
    }
    const raw = fs.readFileSync(QUIZZES_FILE, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      // Migrate older v1 seed quiz if still unmodified without questionType
      const first = parsed[0] as Record<string, unknown>;
      const firstQs = Array.isArray(first.questions) ? (first.questions as Record<string, unknown>[]) : [];
      if (
        parsed.length === 1 &&
        first.id === 'even-tot-hier-klasquiz-demo' &&
        firstQs.length > 0 &&
        !firstQs[0].questionType
      ) {
        saveQuizzes(SEED_QUIZZES);
        return structuredClone(SEED_QUIZZES);
      }
      return parsed
        .map((q) => sanitizeQuizPayload(q, typeof (q as { id?: unknown }).id === 'string' ? (q as { id: string }).id : undefined))
        .filter((q): q is Quiz => q !== null);
    }
    saveQuizzes(SEED_QUIZZES);
    return structuredClone(SEED_QUIZZES);
  } catch {
    saveQuizzes(SEED_QUIZZES);
    return structuredClone(SEED_QUIZZES);
  }
}

function saveQuizzes(quizzes: Quiz[]): void {
  const tmpFile = `${QUIZZES_FILE}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(quizzes, null, 2), 'utf-8');
  fs.renameSync(tmpFile, QUIZZES_FILE);
}

let quizzesStore: Quiz[] = loadQuizzes();

interface ClientMeta {
  role: 'host' | 'beamer' | 'player';
  roomCode: string;
  playerId?: string;
}

interface ServerRoom {
  roomCode: string;
  hostToken: string;
  quiz: Quiz;
  phase: RoomPhase;
  currentQuestionIndex: number;
  isAutoEstimationActive: boolean;
  alreadyRanAutoEstimation: boolean;
  autoEstimationReady: boolean;
  sessionEstimationThreshold: number | null;
  answersLocked: boolean;
  liveCorrectColors: PillarColorId[] | null;
  liveTargetHex: string | null;
  liveMinMatchPercent: number | null;
  liveTargetNumber: number | null;
  players: Map<string, PlayerState>;
  mediaPlayback: MediaPlaybackState;
  roundSummary: RoundEvaluation | null;
  clients: Set<WebSocket>;
  createdAt: number;
}

const rooms = new Map<string, ServerRoom>();
const clientMeta = new WeakMap<WebSocket, ClientMeta>();

function getActiveQuestion(room: ServerRoom): QuizQuestion | undefined {
  if (room.isAutoEstimationActive) {
    const cfg = room.quiz.autoEstimation;
    return {
      id: 'auto-estimation-round',
      questionType: 'estimation',
      prompt: cfg.prompt || 'Finale-benadering',
      subtitle: cfg.subtitle || '',
      media: { type: 'none', url: '' },
      options: [],
      correctColors: [],
      selectionRule: 'single',
      showLabelsOnBeamer: true,
      estimation: {
        targetNumber: cfg.targetNumber,
        unit: cfg.unit,
        keepTopCount: cfg.keepTopCount,
      },
    };
  }
  return room.quiz.questions[room.currentQuestionIndex];
}

function buildRoomSnapshot(room: ServerRoom, role: 'host' | 'beamer' | 'player'): RoomSnapshot {
  const currentQuestion = getActiveQuestion(room);
  const effectiveCorrectColors = getEffectiveCorrectColors(
    currentQuestion,
    room.liveCorrectColors
  );
  const effectiveTargetHex =
    room.liveTargetHex ?? currentQuestion?.colorMix?.targetHex ?? null;
  const effectiveMinMatchPercent =
    room.liveMinMatchPercent ?? currentQuestion?.colorMix?.minMatchPercent ?? 75;
  const effectiveTargetNumber =
    room.liveTargetNumber ?? currentQuestion?.estimation?.targetNumber ?? null;

  const canSeeSecrets =
    role === 'host' || room.phase === 'REVEAL_RESULT' || room.phase === 'PODIUM';

  // If auto-estimation is active, expose it cleanly in quiz.questions clone at the end or via flag
  const quizForClient: Quiz = room.isAutoEstimationActive
    ? {
        ...room.quiz,
        questions: [...room.quiz.questions, currentQuestion!],
      }
    : room.quiz;

  const effectiveIndex = room.isAutoEstimationActive
    ? room.quiz.questions.length
    : room.currentQuestionIndex;

  return {
    roomCode: room.roomCode,
    quiz: quizForClient,
    phase: room.phase,
    currentQuestionIndex: effectiveIndex,
    isAutoEstimationActive: room.isAutoEstimationActive,
    autoEstimationReady: room.autoEstimationReady,
    sessionEstimationThreshold: room.sessionEstimationThreshold,
    answersLocked: room.answersLocked,
    wildcardActive: false,
    lastWildcardRevivedIds: [],
    liveCorrectColors: canSeeSecrets ? room.liveCorrectColors : null,
    effectiveCorrectColors: canSeeSecrets ? effectiveCorrectColors : [],
    liveTargetHex: canSeeSecrets ? room.liveTargetHex : null,
    effectiveTargetHex: canSeeSecrets
      ? effectiveTargetHex
      : currentQuestion?.colorMix?.hideTargetPreviewOnQuestion
        ? null
        : effectiveTargetHex,
    liveMinMatchPercent: room.liveMinMatchPercent,
    effectiveMinMatchPercent,
    liveTargetNumber: canSeeSecrets ? room.liveTargetNumber : null,
    effectiveTargetNumber: canSeeSecrets ? effectiveTargetNumber : null,
    players: Array.from(room.players.values()),
    mediaPlayback: room.mediaPlayback,
    roundSummary: room.roundSummary,
  };
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function broadcastRoomState(room: ServerRoom): void {
  const hostSnapshot = buildRoomSnapshot(room, 'host');
  const beamerSnapshot = buildRoomSnapshot(room, 'beamer');
  const playerSnapshot = buildRoomSnapshot(room, 'player');

  for (const client of room.clients) {
    if (client.readyState !== WebSocket.OPEN) continue;
    const meta = clientMeta.get(client);
    const snapshot =
      meta?.role === 'host'
        ? hostSnapshot
        : meta?.role === 'beamer'
          ? beamerSnapshot
          : playerSnapshot;
    sendJson(client, { type: 'room:state', snapshot });
  }
}

function attachClient(ws: WebSocket, room: ServerRoom, meta: ClientMeta): void {
  const prev = clientMeta.get(ws);
  if (prev && prev.roomCode !== room.roomCode) {
    const oldRoom = rooms.get(prev.roomCode);
    oldRoom?.clients.delete(ws);
  }
  clientMeta.set(ws, meta);
  room.clients.add(ws);
}

function createUniqueRoomCode(): string {
  for (let i = 0; i < 30; i++) {
    const candidate = generateRoomCode(4);
    if (!rooms.has(candidate)) return candidate;
  }
  return generateRoomCode(5);
}

function sanitizeHexColor(raw: unknown, fallback = '#F47212'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  return fallback;
}

function sanitizeAutoEstimation(raw: unknown): AutoEstimationConfig {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const mode =
    obj.triggerMode === 'fixed' ||
    obj.triggerMode === 'variable' ||
    obj.triggerMode === 'end_if_multiple' ||
    obj.triggerMode === 'off'
      ? obj.triggerMode
      : DEFAULT_AUTO_ESTIMATION.triggerMode;

  const fixedThreshold =
    typeof obj.fixedThreshold === 'number' && Number.isFinite(obj.fixedThreshold)
      ? Math.max(2, Math.min(50, Math.round(obj.fixedThreshold)))
      : DEFAULT_AUTO_ESTIMATION.fixedThreshold;
  const variableMin =
    typeof obj.variableMin === 'number' && Number.isFinite(obj.variableMin)
      ? Math.max(2, Math.min(40, Math.round(obj.variableMin)))
      : DEFAULT_AUTO_ESTIMATION.variableMin;
  const variableMax =
    typeof obj.variableMax === 'number' && Number.isFinite(obj.variableMax)
      ? Math.max(variableMin, Math.min(50, Math.round(obj.variableMax)))
      : Math.max(variableMin, DEFAULT_AUTO_ESTIMATION.variableMax);

  return {
    triggerMode: mode,
    fixedThreshold,
    variableMin,
    variableMax,
    prompt:
      typeof obj.prompt === 'string' && obj.prompt.trim()
        ? obj.prompt.trim()
        : DEFAULT_AUTO_ESTIMATION.prompt,
    subtitle:
      typeof obj.subtitle === 'string'
        ? obj.subtitle.trim()
        : DEFAULT_AUTO_ESTIMATION.subtitle,
    targetNumber:
      typeof obj.targetNumber === 'number' && Number.isFinite(obj.targetNumber)
        ? obj.targetNumber
        : DEFAULT_AUTO_ESTIMATION.targetNumber,
    unit: typeof obj.unit === 'string' ? obj.unit.trim() : DEFAULT_AUTO_ESTIMATION.unit,
    keepTopCount:
      typeof obj.keepTopCount === 'number' && Number.isFinite(obj.keepTopCount)
        ? Math.max(1, Math.min(20, Math.round(obj.keepTopCount)))
        : DEFAULT_AUTO_ESTIMATION.keepTopCount,
  };
}

function sanitizeQuizPayload(raw: unknown, existingId?: string): Quiz | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) return null;
  const description = typeof obj.description === 'string' ? obj.description.trim() : '';
  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  if (rawQuestions.length === 0) return null;

  const questions: QuizQuestion[] = rawQuestions.map((q, idx) => {
    const qObj = (q && typeof q === 'object' ? q : {}) as Record<string, unknown>;
    const qId =
      typeof qObj.id === 'string' && qObj.id.trim()
        ? qObj.id.trim()
        : `q-${Date.now()}-${idx}`;
    const questionType: QuestionType =
      qObj.questionType === 'colormix' ||
      qObj.questionType === 'estimation' ||
      qObj.questionType === 'choice'
        ? qObj.questionType
        : 'choice';
    const prompt =
      typeof qObj.prompt === 'string' && qObj.prompt.trim()
        ? qObj.prompt.trim()
        : `Vraag ${idx + 1}`;
    const subtitle = typeof qObj.subtitle === 'string' ? qObj.subtitle.trim() : '';

    const mediaObj = (
      qObj.media && typeof qObj.media === 'object' ? qObj.media : {}
    ) as Record<string, unknown>;
    const mediaType: MediaType =
      mediaObj.type === 'video' ||
      mediaObj.type === 'youtube' ||
      mediaObj.type === 'image' ||
      mediaObj.type === 'none'
        ? mediaObj.type
        : 'none';
    const mediaUrl = typeof mediaObj.url === 'string' ? mediaObj.url.trim() : '';
    const mediaTitle = typeof mediaObj.title === 'string' ? mediaObj.title.trim() : undefined;

    const rawOptions = Array.isArray(qObj.options) ? qObj.options : [];
    const seenColors = new Set<PillarColorId>();
    const options = rawOptions
      .filter((opt): opt is { color: PillarColorId; label: string } => {
        if (!opt || typeof opt !== 'object') return false;
        const o = opt as Record<string, unknown>;
        return (
          typeof o.color === 'string' &&
          PILLAR_COLORS.includes(o.color as PillarColorId) &&
          !seenColors.has(o.color as PillarColorId)
        );
      })
      .map((opt) => {
        seenColors.add(opt.color);
        return {
          color: opt.color,
          label: typeof opt.label === 'string' ? opt.label.trim() : '',
        };
      });

    const finalOptions =
      questionType === 'choice'
        ? options.length >= 2
          ? options
          : [
              { color: 'red' as const, label: 'Rood' },
              { color: 'blue' as const, label: 'Blauw' },
              { color: 'yellow' as const, label: 'Geel' },
              { color: 'green' as const, label: 'Groen' },
            ]
        : options;

    const availableSet = new Set(finalOptions.map((o) => o.color));
    const rawCorrect = Array.isArray(qObj.correctColors) ? qObj.correctColors : [];
    const correctColors = rawCorrect.filter(
      (c): c is PillarColorId =>
        typeof c === 'string' && availableSet.has(c as PillarColorId)
    );

    const selectionRule: SelectionRule =
      qObj.selectionRule === 'multi_any' ||
      qObj.selectionRule === 'multi_exact' ||
      qObj.selectionRule === 'single'
        ? qObj.selectionRule
        : 'single';

    const mixObj = (
      qObj.colorMix && typeof qObj.colorMix === 'object' ? qObj.colorMix : {}
    ) as Record<string, unknown>;
    const colorMix: ColorMixConfig | undefined =
      questionType === 'colormix'
        ? {
            system: mixObj.system === 'rgb' ? 'rgb' : 'paint',
            targetHex: sanitizeHexColor(mixObj.targetHex, '#F47212'),
            targetName:
              typeof mixObj.targetName === 'string' && mixObj.targetName.trim()
                ? mixObj.targetName.trim()
                : 'Doelkleur',
            evalMode: mixObj.evalMode === 'top_n' ? 'top_n' : 'min_percent',
            minMatchPercent:
              typeof mixObj.minMatchPercent === 'number' && Number.isFinite(mixObj.minMatchPercent)
                ? Math.max(10, Math.min(100, Math.round(mixObj.minMatchPercent)))
                : 75,
            topNCount:
              typeof mixObj.topNCount === 'number' && Number.isFinite(mixObj.topNCount)
                ? Math.max(1, Math.min(30, Math.round(mixObj.topNCount)))
                : 3,
            hideTargetPreviewOnQuestion:
              typeof mixObj.hideTargetPreviewOnQuestion === 'boolean'
                ? mixObj.hideTargetPreviewOnQuestion
                : true,
          }
        : undefined;

    const estObj = (
      qObj.estimation && typeof qObj.estimation === 'object' ? qObj.estimation : {}
    ) as Record<string, unknown>;
    const estimation: EstimationConfig | undefined =
      questionType === 'estimation'
        ? {
            targetNumber:
              typeof estObj.targetNumber === 'number' && Number.isFinite(estObj.targetNumber)
                ? estObj.targetNumber
                : 100,
            unit: typeof estObj.unit === 'string' ? estObj.unit.trim() : '',
            keepTopCount:
              typeof estObj.keepTopCount === 'number' && Number.isFinite(estObj.keepTopCount)
                ? Math.max(1, Math.min(30, Math.round(estObj.keepTopCount)))
                : 1,
          }
        : undefined;

    return {
      id: qId,
      questionType,
      prompt,
      subtitle,
      media: {
        type: (mediaUrl ? mediaType : 'none') as MediaType,
        url: mediaUrl,
        ...(mediaTitle ? { title: mediaTitle } : {}),
      },
      options: finalOptions,
      correctColors:
        questionType === 'choice'
          ? correctColors.length > 0
            ? correctColors
            : [finalOptions[0].color]
          : [],
      selectionRule,
      showLabelsOnBeamer:
        typeof qObj.showLabelsOnBeamer === 'boolean' ? qObj.showLabelsOnBeamer : true,
      ...(colorMix ? { colorMix } : {}),
      ...(estimation ? { estimation } : {}),
    };
  });

  const now = new Date().toISOString();
  const id =
    existingId ||
    (typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `quiz-${crypto.randomUUID().slice(0, 8)}`);

  return {
    id,
    title,
    description,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : now,
    updatedAt: now,
    autoEstimation: sanitizeAutoEstimation(obj.autoEstimation),
    questions,
  };
}

function runRoundEvaluation(room: ServerRoom): void {
  const currentQ = getActiveQuestion(room);
  if (!currentQ) return;

  const effectiveCorrectColors = getEffectiveCorrectColors(currentQ, room.liveCorrectColors);
  const effectiveTargetHex =
    room.liveTargetHex ?? currentQ.colorMix?.targetHex ?? '#F47212';
  const effectiveMinMatchPercent =
    room.liveMinMatchPercent ?? currentQ.colorMix?.minMatchPercent ?? 75;
  const effectiveTargetNumber =
    room.liveTargetNumber ?? currentQ.estimation?.targetNumber ?? 0;

  const { updatedPlayers, evaluation } = evaluateRoundElimination(
    Array.from(room.players.values()),
    {
      question: currentQ,
      questionIndex: room.isAutoEstimationActive
        ? room.quiz.questions.length
        : room.currentQuestionIndex,
      effectiveCorrectColors,
      effectiveTargetHex,
      effectiveMinMatchPercent,
      effectiveTargetNumber,
    }
  );

  for (const updated of updatedPlayers) {
    room.players.set(updated.id, updated);
  }
  room.roundSummary = evaluation;

  // Check if automatic estimation ("De Benadering") should now trigger!
  const activeCount = updatedPlayers.filter((p) => !p.eliminated).length;
  room.autoEstimationReady = shouldTriggerAutoEstimation({
    config: room.quiz.autoEstimation,
    sessionThreshold: room.sessionEstimationThreshold,
    activePlayersCount: activeCount,
    currentQuestionIndex: room.currentQuestionIndex,
    totalQuestionsCount: room.quiz.questions.length,
    alreadyRanAutoEstimation: room.alreadyRanAutoEstimation,
    currentQuestionType: currentQ.questionType,
  });
}

function resetPlayersForNewRound(room: ServerRoom): void {
  for (const p of room.players.values()) {
    p.eliminatedBeforeRound = p.eliminated;
    p.currentAnswer = null;
    p.selectedColors = [];
    p.mixedHex = null;
    p.estimateValue = null;
    p.lastMatchScore = null;
    p.answeredAt = null;
  }
}

async function startServer(): Promise<void> {
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });
  app.use(express.json({ limit: '5mb' }));
  app.use('/uploads', express.static(UPLOADS_DIR));

  const storage = multer.diskStorage({
    destination: (_req, _file, cb) => {
      cb(null, UPLOADS_DIR);
    },
    filename: (_req, file, cb) => {
      const ext = path
        .extname(file.originalname || '')
        .toLowerCase()
        .replace(/[^a-z0-9.]/g, '');
      const safeExt = ext || '.bin';
      cb(null, `media-${Date.now()}-${crypto.randomUUID().slice(0, 6)}${safeExt}`);
    },
  });

  const upload = multer({
    storage,
    limits: { fileSize: 100 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => {
      if (file.mimetype.startsWith('video/') || file.mimetype.startsWith('image/')) {
        cb(null, true);
      } else {
        cb(new Error('Alleen video- en afbeeldingsbestanden zijn toegestaan.'));
      }
    },
  });

  app.post('/api/upload', (req, res) => {
    upload.single('file')(req, res, (err) => {
      if (err) {
        res.status(400).json({ error: err instanceof Error ? err.message : 'Upload mislukt.' });
        return;
      }
      if (!req.file) {
        res.status(400).json({ error: 'Geen bestand ontvangen.' });
        return;
      }
      const mediaType = req.file.mimetype.startsWith('image/') ? 'image' : 'video';
      res.json({
        url: `/uploads/${req.file.filename}`,
        mediaType,
        title: req.file.originalname,
      });
    });
  });

  app.get('/api/quizzes', (_req, res) => {
    const sorted = [...quizzesStore].sort((a, b) =>
      b.updatedAt.localeCompare(a.updatedAt)
    );
    res.json({ quizzes: sorted });
  });

  app.get('/api/quizzes/:id', (req, res) => {
    const found = quizzesStore.find((q) => q.id === req.params.id);
    if (!found) {
      res.status(404).json({ error: 'Quiz niet gevonden.' });
      return;
    }
    res.json({ quiz: found });
  });

  app.post('/api/quizzes', (req, res) => {
    const clean = sanitizeQuizPayload(req.body);
    if (!clean) {
      res.status(400).json({ error: 'Ongeldige quizgegevens. Titel en minimaal 1 vraag zijn vereist.' });
      return;
    }
    quizzesStore.push(clean);
    saveQuizzes(quizzesStore);
    res.status(201).json({ quiz: clean });
  });

  app.put('/api/quizzes/:id', (req, res) => {
    const idx = quizzesStore.findIndex((q) => q.id === req.params.id);
    const clean = sanitizeQuizPayload(req.body, req.params.id);
    if (!clean) {
      res.status(400).json({ error: 'Ongeldige quizgegevens.' });
      return;
    }
    if (idx >= 0) {
      clean.createdAt = quizzesStore[idx].createdAt;
      quizzesStore[idx] = clean;
    } else {
      quizzesStore.push(clean);
    }
    saveQuizzes(quizzesStore);

    for (const room of rooms.values()) {
      if (room.quiz.id === clean.id) {
        room.quiz = clean;
        if (room.currentQuestionIndex >= clean.questions.length) {
          room.currentQuestionIndex = Math.max(0, clean.questions.length - 1);
        }
        broadcastRoomState(room);
      }
    }

    res.json({ quiz: clean });
  });

  app.delete('/api/quizzes/:id', (req, res) => {
    const before = quizzesStore.length;
    quizzesStore = quizzesStore.filter((q) => q.id !== req.params.id);
    if (quizzesStore.length === before) {
      res.status(404).json({ error: 'Quiz niet gevonden.' });
      return;
    }
    saveQuizzes(quizzesStore);
    res.json({ deleted: true });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = req.params.code.trim().toUpperCase();
    const room = rooms.get(code);
    if (!room) {
      res.status(404).json({ exists: false, error: 'Groepscode niet gevonden.' });
      return;
    }
    const players = Array.from(room.players.values());
    res.json({
      exists: true,
      roomCode: room.roomCode,
      quizTitle: room.quiz.title,
      phase: room.phase,
      playerCount: players.length,
      activeCount: players.filter((p) => !p.eliminated).length,
    });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        sendJson(ws, { type: 'error', message: 'Ongeldig berichtformaat.' });
        return;
      }

      const type = typeof msg.type === 'string' ? msg.type : '';

      if (type === 'host:create_room') {
        const quizId = typeof msg.quizId === 'string' ? msg.quizId : '';
        const quiz = quizzesStore.find((q) => q.id === quizId) || quizzesStore[0];
        if (!quiz) {
          sendJson(ws, { type: 'error', message: 'Geen quiz gevonden om te starten.' });
          return;
        }
        const roomCode = createUniqueRoomCode();
        const hostToken = crypto.randomUUID();
        const clonedQuiz = structuredClone(quiz);
        const room: ServerRoom = {
          roomCode,
          hostToken,
          quiz: clonedQuiz,
          phase: 'LOBBY',
          currentQuestionIndex: 0,
          isAutoEstimationActive: false,
          alreadyRanAutoEstimation: false,
          autoEstimationReady: false,
          sessionEstimationThreshold: resolveSessionEstimationThreshold(
            clonedQuiz.autoEstimation
          ),
          answersLocked: false,
          liveCorrectColors: null,
          liveTargetHex: null,
          liveMinMatchPercent: null,
          liveTargetNumber: null,
          players: new Map(),
          mediaPlayback: { command: 'pause', nonce: Date.now() },
          roundSummary: null,
          clients: new Set(),
          createdAt: Date.now(),
        };
        rooms.set(roomCode, room);
        attachClient(ws, room, { role: 'host', roomCode });
        sendJson(ws, {
          type: 'room:created',
          roomCode,
          hostToken,
          snapshot: buildRoomSnapshot(room, 'host'),
        });
        return;
      }

      if (type === 'host:reconnect') {
        const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const token = typeof msg.hostToken === 'string' ? msg.hostToken : '';
        const room = rooms.get(code);
        if (!room || room.hostToken !== token) {
          sendJson(ws, { type: 'room:not_found', roomCode: code });
          return;
        }
        attachClient(ws, room, { role: 'host', roomCode: code });
        sendJson(ws, { type: 'room:state', snapshot: buildRoomSnapshot(room, 'host') });
        return;
      }

      if (type === 'beamer:subscribe') {
        const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const room = rooms.get(code);
        if (!room) {
          sendJson(ws, {
            type: 'room:not_found',
            roomCode: code,
            message: 'Deze presentatiekamer bestaat niet of is beëindigd.',
          });
          return;
        }
        attachClient(ws, room, { role: 'beamer', roomCode: code });
        sendJson(ws, { type: 'room:state', snapshot: buildRoomSnapshot(room, 'beamer') });
        return;
      }

      if (type === 'player:join') {
        const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const name = typeof msg.name === 'string' ? msg.name.trim().slice(0, 28) : '';
        const existingPlayerId = typeof msg.playerId === 'string' ? msg.playerId.trim() : '';
        const room = rooms.get(code);

        if (!room) {
          sendJson(ws, {
            type: 'error',
            message: `Groepscode "${code}" niet gevonden. Controleer de code op het scherm.`,
          });
          return;
        }
        if (!name && !(existingPlayerId && room.players.has(existingPlayerId))) {
          sendJson(ws, { type: 'error', message: 'Vul eerst je naam in.' });
          return;
        }

        let player: PlayerState;
        if (existingPlayerId && room.players.has(existingPlayerId)) {
          player = room.players.get(existingPlayerId)!;
          player.connected = true;
          if (name) player.name = name;
        } else {
          const playerId = existingPlayerId || crypto.randomUUID().slice(0, 12);
          player = {
            id: playerId,
            name,
            connected: true,
            eliminated: false,
            eliminatedAtQuestion: null,
            eliminatedBeforeRound: false,
            currentAnswer: null,
            selectedColors: [],
            mixedHex: null,
            estimateValue: null,
            lastMatchScore: null,
            answeredAt: null,
            seed: hashSeed(`${playerId}-${name}`),
          };
          room.players.set(playerId, player);
        }

        attachClient(ws, room, { role: 'player', roomCode: code, playerId: player.id });
        sendJson(ws, {
          type: 'player:joined',
          playerId: player.id,
          snapshot: buildRoomSnapshot(room, 'player'),
        });
        broadcastRoomState(room);
        return;
      }

      if (type === 'player:answer') {
        const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        const room = rooms.get(code);
        if (!room) return;

        const player = room.players.get(playerId);
        if (!player || player.eliminated || room.answersLocked) return;
        if (room.phase !== 'QUESTION' && room.phase !== 'MAP_CIRCLES') return;

        const currentQ = getActiveQuestion(room);
        if (!currentQ || currentQ.questionType !== 'choice') return;
        const allowed = new Set(currentQ.options.map((o) => o.color));

        if (Array.isArray(msg.selectedColors)) {
          const filtered = Array.from(
            new Set(
              msg.selectedColors.filter(
                (c): c is PillarColorId => typeof c === 'string' && allowed.has(c as PillarColorId)
              )
            )
          );
          const finalPicks =
            currentQ.selectionRule === 'single' ? filtered.slice(0, 1) : filtered;
          player.selectedColors = finalPicks;
          player.currentAnswer = finalPicks[0] ?? null;
          player.answeredAt = finalPicks.length > 0 ? Date.now() : null;
          broadcastRoomState(room);
          return;
        }

        const color = typeof msg.color === 'string' ? (msg.color as PillarColorId) : null;
        if (!color || !allowed.has(color)) return;

        if (currentQ.selectionRule === 'single') {
          player.selectedColors = [color];
          player.currentAnswer = color;
        } else {
          const exists = player.selectedColors.includes(color);
          player.selectedColors = exists
            ? player.selectedColors.filter((c) => c !== color)
            : [...player.selectedColors, color];
          player.currentAnswer = player.selectedColors[0] ?? null;
        }
        player.answeredAt = player.selectedColors.length > 0 ? Date.now() : null;
        broadcastRoomState(room);
        return;
      }

      if (type === 'player:colormix') {
        const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        const hex = sanitizeHexColor(msg.mixedHex, '');
        const room = rooms.get(code);
        if (!room || !hex) return;

        const player = room.players.get(playerId);
        if (!player || player.eliminated || room.answersLocked) return;
        if (room.phase !== 'QUESTION' && room.phase !== 'MAP_CIRCLES') return;

        const currentQ = getActiveQuestion(room);
        if (!currentQ || currentQ.questionType !== 'colormix') return;

        player.mixedHex = hex;
        player.answeredAt = Date.now();
        broadcastRoomState(room);
        return;
      }

      if (type === 'player:estimate') {
        const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
        const playerId = typeof msg.playerId === 'string' ? msg.playerId : '';
        const rawVal = msg.estimateValue;
        const num = typeof rawVal === 'number' ? rawVal : Number(rawVal);
        const room = rooms.get(code);
        if (!room || !Number.isFinite(num)) return;

        const player = room.players.get(playerId);
        if (!player || player.eliminated || room.answersLocked) return;
        if (room.phase !== 'QUESTION' && room.phase !== 'MAP_CIRCLES') return;

        const currentQ = getActiveQuestion(room);
        if (!currentQ || currentQ.questionType !== 'estimation') return;

        player.estimateValue = num;
        player.answeredAt = Date.now();
        broadcastRoomState(room);
        return;
      }

      // Host-only mutations below
      const code = typeof msg.roomCode === 'string' ? msg.roomCode.trim().toUpperCase() : '';
      const hostToken = typeof msg.hostToken === 'string' ? msg.hostToken : '';
      const room = rooms.get(code);
      if (!room || room.hostToken !== hostToken) {
        sendJson(ws, { type: 'error', message: 'Geen geldige presentatortoegang.' });
        return;
      }

      if (type === 'host:start_question') {
        const qIndex =
          typeof msg.questionIndex === 'number'
            ? Math.max(0, Math.min(room.quiz.questions.length - 1, msg.questionIndex))
            : room.currentQuestionIndex;
        room.isAutoEstimationActive = false;
        room.autoEstimationReady = false;
        room.currentQuestionIndex = qIndex;
        room.phase = 'QUESTION';
        room.answersLocked = false;
        room.liveCorrectColors = null;
        room.liveTargetHex = null;
        room.liveMinMatchPercent = null;
        room.liveTargetNumber = null;
        room.roundSummary = null;
        room.mediaPlayback = { command: 'pause', nonce: Date.now() };
        resetPlayersForNewRound(room);
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:start_auto_estimation') {
        room.isAutoEstimationActive = true;
        room.alreadyRanAutoEstimation = true;
        room.autoEstimationReady = false;
        room.phase = 'QUESTION';
        room.answersLocked = false;
        room.liveCorrectColors = null;
        room.liveTargetHex = null;
        room.liveMinMatchPercent = null;
        room.liveTargetNumber = null;
        room.roundSummary = null;
        resetPlayersForNewRound(room);
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:set_phase') {
        const nextPhase = msg.phase as RoomPhase;
        if (
          nextPhase !== 'LOBBY' &&
          nextPhase !== 'QUESTION' &&
          nextPhase !== 'MAP_CIRCLES' &&
          nextPhase !== 'REVEAL_RESULT' &&
          nextPhase !== 'PODIUM'
        ) {
          return;
        }

        if (nextPhase === 'MAP_CIRCLES') {
          room.phase = 'MAP_CIRCLES';
          room.answersLocked = true;
          room.roundSummary = null;
        } else if (nextPhase === 'REVEAL_RESULT') {
          room.phase = 'REVEAL_RESULT';
          room.answersLocked = true;
          runRoundEvaluation(room);
        } else {
          room.phase = nextPhase;
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:set_answers_locked') {
        room.answersLocked = Boolean(msg.locked);
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:override_correct') {
        if (msg.colors === null) {
          room.liveCorrectColors = null;
        } else if (Array.isArray(msg.colors)) {
          const valid = msg.colors.filter(
            (c): c is PillarColorId =>
              typeof c === 'string' && PILLAR_COLORS.includes(c as PillarColorId)
          );
          room.liveCorrectColors = Array.from(new Set(valid));
        }

        if (room.phase === 'REVEAL_RESULT') {
          runRoundEvaluation(room);
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:override_colormix') {
        if (msg.targetHex !== undefined) {
          room.liveTargetHex =
            msg.targetHex === null ? null : sanitizeHexColor(msg.targetHex, '#F47212');
        }
        if (msg.minMatchPercent !== undefined) {
          room.liveMinMatchPercent =
            msg.minMatchPercent === null
              ? null
              : Math.max(10, Math.min(100, Math.round(Number(msg.minMatchPercent) || 75)));
        }
        if (room.phase === 'REVEAL_RESULT') {
          runRoundEvaluation(room);
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:override_target_number') {
        if (msg.targetNumber === null) {
          room.liveTargetNumber = null;
        } else if (typeof msg.targetNumber === 'number' && Number.isFinite(msg.targetNumber)) {
          room.liveTargetNumber = msg.targetNumber;
        }
        if (room.phase === 'REVEAL_RESULT') {
          runRoundEvaluation(room);
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:revive_all') {
        for (const p of room.players.values()) {
          p.eliminated = false;
          p.eliminatedAtQuestion = null;
          p.eliminatedBeforeRound = false;
          p.currentAnswer = null;
          p.selectedColors = [];
          p.mixedHex = null;
          p.estimateValue = null;
          p.lastMatchScore = null;
          p.answeredAt = null;
        }
        room.roundSummary = null;
        room.isAutoEstimationActive = false;
        room.alreadyRanAutoEstimation = false;
        room.autoEstimationReady = false;
        room.sessionEstimationThreshold = resolveSessionEstimationThreshold(
          room.quiz.autoEstimation
        );
        if (room.phase === 'REVEAL_RESULT' || room.phase === 'PODIUM') {
          room.phase = 'LOBBY';
        }
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:toggle_player_eliminated') {
        const targetId = typeof msg.playerId === 'string' ? msg.playerId : '';
        const target = room.players.get(targetId);
        if (!target) return;
        const nextElim = Boolean(msg.eliminated);
        target.eliminated = nextElim;
        target.eliminatedBeforeRound = nextElim;
        target.eliminatedAtQuestion = nextElim ? room.currentQuestionIndex : null;
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:kick_player') {
        const targetId = typeof msg.playerId === 'string' ? msg.playerId : '';
        room.players.delete(targetId);
        broadcastRoomState(room);
        return;
      }

      if (type === 'host:media_control') {
        const command = msg.command;
        if (command === 'play' || command === 'pause' || command === 'restart') {
          room.mediaPlayback = { command, nonce: Date.now() };
          broadcastRoomState(room);
        }
        return;
      }

      if (type === 'host:sync_quiz') {
        const clean = sanitizeQuizPayload(msg.quiz, room.quiz.id);
        if (clean) {
          room.quiz = clean;
          if (room.currentQuestionIndex >= clean.questions.length) {
            room.currentQuestionIndex = Math.max(0, clean.questions.length - 1);
          }
          broadcastRoomState(room);
        }
        return;
      }
    });

    ws.on('close', () => {
      const meta = clientMeta.get(ws);
      if (!meta) return;
      const room = rooms.get(meta.roomCode);
      if (!room) return;
      room.clients.delete(ws);
      if (meta.role === 'player' && meta.playerId) {
        const p = room.players.get(meta.playerId);
        if (p) {
          p.connected = false;
          broadcastRoomState(room);
        }
      }
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`PaaltjesQuiz server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
