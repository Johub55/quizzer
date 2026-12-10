import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { BeamerView } from './components/BeamerView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { JoinScreen } from './components/JoinScreen';
import { PlayerPillarView } from './components/PlayerPillarView';
import { PresenterRegie } from './components/PresenterRegie';
import { QuizEditor } from './components/QuizEditor';
import { SEED_QUIZZES } from './data/seedQuizzes';
import {
  signInWithGooglePopup,
  signOutFirebase,
  subscribeAuthState,
} from './firebase';
import {
  createFirebaseRoom,
  deleteCloudQuiz,
  hostDrawWildcardLotteryFirestore,
  hostOverrideEvaluationFirestore,
  hostReviveAllFirestore,
  hostSetPhaseFirestore,
  hostStartAutoEstimationFirestore,
  hostStartQuestionFirestore,
  hostTogglePlayerEliminatedFirestore,
  hostToggleWildcardRoundFirestore,
  hostUpdateRoomFieldsFirestore,
  joinFirebaseRoomAsPlayer,
  loadCloudQuizzes,
  saveCloudQuiz,
  submitPlayerAnswerFirestore,
  submitPlayerColorMixFirestore,
  submitPlayerEstimateFirestore,
  subscribeToFirebaseRoom,
} from './services/firebaseRoomService';
import type { PillarColorId, Quiz, RoomPhase, RoomSnapshot } from './shared/types';

const LOCAL_QUIZZES_KEY = 'paaltjesquiz_local_quizzes_v1';
const ACTIVE_HOST_SESSION_KEY = 'paaltjesquiz_active_host_v1';
const ACTIVE_PLAYER_SESSION_KEY = 'paaltjesquiz_active_player_v1';

function readStoredJson<T>(key: string): T | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function writeStoredJson(key: string, value: unknown | null): void {
  try {
    if (value === null) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(value));
    }
  } catch {
    // Ignore storage failures
  }
}

function readLocalQuizzes(): Quiz[] {
  try {
    const raw = window.localStorage.getItem(LOCAL_QUIZZES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed as Quiz[];
    }
  } catch {
    // Ignore storage failures
  }
  return structuredClone(SEED_QUIZZES);
}

function writeLocalQuizzes(list: Quiz[]): void {
  try {
    window.localStorage.setItem(LOCAL_QUIZZES_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage failures
  }
}

function mergeQuizLists(localList: Quiz[], cloudList: Quiz[]): Quiz[] {
  const map = new Map<string, Quiz>();
  for (const q of localList) {
    map.set(q.id, q);
  }
  for (const q of cloudList) {
    const existing = map.get(q.id);
    if (!existing || (q.updatedAt || '') >= (existing.updatedAt || '')) {
      map.set(q.id, q);
    }
  }
  return Array.from(map.values());
}

type AppView = 'join' | 'editor' | 'regie' | 'player';

interface StoredHostSession {
  roomCode: string;
  hostToken: string;
}

interface StoredPlayerSession {
  roomCode: string;
  playerId: string;
  name: string;
}

export default function App() {
  const searchParams = useMemo(() => new URLSearchParams(window.location.search), []);
  const urlMode = searchParams.get('mode');
  const urlRoom = (searchParams.get('room') || '').trim().toUpperCase();

  return (
    <ErrorBoundary>
      {urlMode === 'beamer' && urlRoom ? (
        <BeamerView roomCode={urlRoom} />
      ) : (
        <ClassroomApp initialRoomCode={urlRoom} initialMode={urlMode} />
      )}
    </ErrorBoundary>
  );
}

function ClassroomApp({
  initialRoomCode,
  initialMode,
}: {
  initialRoomCode: string;
  initialMode: string | null;
}) {
  const [user, setUser] = useState<User | null>(null);
  const [quizzes, setQuizzes] = useState<Quiz[]>(() => readLocalQuizzes());
  const [loadingQuizzes, setLoadingQuizzes] = useState(true);

  const [hostSession, setHostSession] = useState<StoredHostSession | null>(() =>
    readStoredJson<StoredHostSession>(ACTIVE_HOST_SESSION_KEY)
  );
  const [playerSession, setPlayerSession] = useState<StoredPlayerSession | null>(() => {
    const stored = readStoredJson<StoredPlayerSession>(ACTIVE_PLAYER_SESSION_KEY);
    if (initialRoomCode && stored && stored.roomCode !== initialRoomCode) {
      return null;
    }
    return stored;
  });
  const [view, setView] = useState<AppView>(() => {
    if (initialMode === 'editor') return 'editor';
    const storedPlayer = readStoredJson<StoredPlayerSession>(ACTIVE_PLAYER_SESSION_KEY);
    if (initialRoomCode) {
      return storedPlayer && storedPlayer.roomCode === initialRoomCode ? 'player' : 'join';
    }
    const storedHost = readStoredJson<StoredHostSession>(ACTIVE_HOST_SESSION_KEY);
    if (storedHost) return 'regie';
    if (storedPlayer) return 'player';
    return 'join';
  });

  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [connectionStatus, setConnectionStatus] = useState<
    'connecting' | 'connected' | 'disconnected'
  >('connected');
  const [joinError, setJoinError] = useState<string | null>(null);

  useEffect(() => {
    return subscribeAuthState((nextUser) => {
      setUser(nextUser);
    });
  }, []);

  const refreshQuizzes = useCallback(async (uid?: string | null) => {
    const localList = readLocalQuizzes();
    setQuizzes(localList);
    try {
      const cloudList = await loadCloudQuizzes(uid);
      if (cloudList.length > 0) {
        setQuizzes(mergeQuizLists(localList, cloudList));
      }
    } finally {
      setLoadingQuizzes(false);
    }
  }, []);

  useEffect(() => {
    void refreshQuizzes(user?.uid);
  }, [refreshQuizzes, user?.uid]);

  // Subscribe to active Firestore room whenever hostSession or playerSession is active
  useEffect(() => {
    if (hostSession) {
      setConnectionStatus('connecting');
      return subscribeToFirebaseRoom({
        roomCode: hostSession.roomCode,
        role: 'host',
        onSnapshot: (next) => {
          setSnapshot(next);
          setConnectionStatus('connected');
        },
        onNotFound: () => {
          writeStoredJson(ACTIVE_HOST_SESSION_KEY, null);
          setHostSession(null);
          setSnapshot(null);
          setConnectionStatus('disconnected');
          setView('join');
        },
        onError: (msg) => {
          setJoinError(msg);
          setConnectionStatus('disconnected');
        },
      });
    }

    if (playerSession && playerSession.playerId) {
      setConnectionStatus('connecting');
      return subscribeToFirebaseRoom({
        roomCode: playerSession.roomCode,
        role: 'player',
        playerId: playerSession.playerId,
        onSnapshot: (next) => {
          setSnapshot(next);
          setConnectionStatus('connected');
        },
        onNotFound: () => {
          writeStoredJson(ACTIVE_PLAYER_SESSION_KEY, null);
          setPlayerSession(null);
          setSnapshot(null);
          setConnectionStatus('disconnected');
          setJoinError('Deze quizkamer bestaat niet meer.');
          setView('join');
        },
        onError: (msg) => {
          setJoinError(msg);
          setConnectionStatus('disconnected');
        },
      });
    }

    setSnapshot(null);
    return undefined;
  }, [hostSession, playerSession]);

  const handleSignInGoogle = async () => {
    try {
      await signInWithGooglePopup();
    } catch (err) {
      setJoinError(
        err instanceof Error ? err.message : 'Google-login kon niet worden voltooid.'
      );
    }
  };

  const handleSignOutGoogle = async () => {
    try {
      await signOutFirebase();
    } catch {
      // ignore
    }
  };

  const handleSaveQuiz = async (quiz: Quiz): Promise<Quiz | null> => {
    const now = new Date().toISOString();
    const normalized: Quiz = {
      ...quiz,
      updatedAt: now,
      createdAt: quiz.createdAt || now,
    };

    const currentLocal = readLocalQuizzes();
    const exists = currentLocal.some((q) => q.id === normalized.id);
    const updatedLocal = exists
      ? currentLocal.map((q) => (q.id === normalized.id ? normalized : q))
      : [...currentLocal, normalized];
    writeLocalQuizzes(updatedLocal);
    setQuizzes((prev) => {
      const inState = prev.some((q) => q.id === normalized.id);
      return inState
        ? prev.map((q) => (q.id === normalized.id ? normalized : q))
        : [...prev, normalized];
    });

    if (hostSession && snapshot && snapshot.quiz.id === normalized.id) {
      try {
        await hostUpdateRoomFieldsFirestore(hostSession.roomCode, { quiz: normalized });
      } catch {
        // Ignore live sync failures if room is closed or offline
      }
    }

    if (user?.emailVerified) {
      try {
        const cloudSaved = await saveCloudQuiz(normalized);
        if (cloudSaved) {
          return cloudSaved;
        }
      } catch (err) {
        setJoinError(
          err instanceof Error ? err.message : 'Opslaan naar de cloud is mislukt.'
        );
      }
    }

    return normalized;
  };

  const handleDeleteQuiz = async (id: string) => {
    const currentLocal = readLocalQuizzes();
    const updatedLocal = currentLocal.filter((q) => q.id !== id);
    writeLocalQuizzes(updatedLocal);
    setQuizzes((prev) => prev.filter((q) => q.id !== id));

    if (user?.emailVerified) {
      try {
        await deleteCloudQuiz(id);
      } catch {
        // ignore if quiz was local-only
      }
    }
  };

  const handleStartQuizAsHost = async (quizId: string, quizOverride?: Quiz) => {
    setJoinError(null);
    const chosen =
      quizOverride ||
      readLocalQuizzes().find((q) => q.id === quizId) ||
      quizzes.find((q) => q.id === quizId) ||
      quizzes[0];
    if (!chosen) {
      setView('editor');
      return;
    }

    try {
      setConnectionStatus('connecting');
      const created = await createFirebaseRoom(chosen);
      writeStoredJson(ACTIVE_PLAYER_SESSION_KEY, null);
      writeStoredJson(ACTIVE_HOST_SESSION_KEY, created);
      setPlayerSession(null);
      setHostSession(created);
      setView('regie');
    } catch (err) {
      setConnectionStatus('disconnected');
      setJoinError(
        err instanceof Error ? err.message : 'Kon geen live kamer starten.'
      );
    }
  };

  const handleJoinRoom = async (roomCode: string, playerName: string) => {
    setJoinError(null);
    try {
      setConnectionStatus('connecting');
      const { playerId } = await joinFirebaseRoomAsPlayer(roomCode, playerName);
      const nextPlayerSession = { roomCode, playerId, name: playerName };
      writeStoredJson(ACTIVE_HOST_SESSION_KEY, null);
      writeStoredJson(ACTIVE_PLAYER_SESSION_KEY, nextPlayerSession);
      setHostSession(null);
      setPlayerSession(nextPlayerSession);
      setView('player');
    } catch (err) {
      setConnectionStatus('disconnected');
      setJoinError(
        err instanceof Error ? err.message : 'Deelnemen aan deze groep is mislukt.'
      );
    }
  };

  const handleLeavePlayer = () => {
    writeStoredJson(ACTIVE_PLAYER_SESSION_KEY, null);
    setPlayerSession(null);
    setSnapshot(null);
    setView('join');
  };

  const handleEndHostSession = () => {
    writeStoredJson(ACTIVE_HOST_SESSION_KEY, null);
    setHostSession(null);
    setSnapshot(null);
    setView('join');
  };

  if (view === 'player' && snapshot && playerSession) {
    const me = snapshot.players.find((p) => p.id === playerSession.playerId);
    const currentQuestion = snapshot.quiz.questions[snapshot.currentQuestionIndex];
    if (me) {
      return (
        <PlayerPillarView
          snapshot={snapshot}
          player={me}
          connectionStatus={connectionStatus}
          onAnswer={(color: PillarColorId) => {
            void submitPlayerAnswerFirestore(
              snapshot.roomCode,
              me.id,
              me,
              currentQuestion,
              color
            );
          }}
          onColorMix={(mixedHex: string) => {
            void submitPlayerColorMixFirestore(snapshot.roomCode, me.id, mixedHex);
          }}
          onEstimate={(estimateValue: number) => {
            void submitPlayerEstimateFirestore(snapshot.roomCode, me.id, estimateValue);
          }}
          onLeave={handleLeavePlayer}
        />
      );
    }
  }

  if (view === 'player' && playerSession && !snapshot) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <p className="text-sm text-slate-300">
            Paaltje voor kamer <strong className="font-mono text-amber-300">{playerSession.roomCode}</strong> herstellen...
          </p>
          <button
            type="button"
            onClick={handleLeavePlayer}
            className="px-4 py-2 rounded-lg border border-slate-700 text-xs font-semibold text-slate-300 hover:bg-slate-800"
          >
            Terug naar startpagina
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="./"
            onClick={(e) => {
              e.preventDefault();
              if (view !== 'regie') setView('join');
            }}
            className="font-display text-xl font-extrabold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            PaaltjesQuiz
          </a>

          <nav aria-label="Hoofdnavigatie" className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <button
              type="button"
              onClick={() => setView('join')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                view === 'join' ? 'text-slate-900 font-semibold underline underline-offset-4' : 'hover:text-slate-900'
              }`}
            >
              Meedoen
            </button>
            <button
              type="button"
              onClick={() => setView('editor')}
              className={`whitespace-nowrap shrink-0 transition-colors ${
                view === 'editor' ? 'text-slate-900 font-semibold underline underline-offset-4' : 'hover:text-slate-900'
              }`}
            >
              Quiz programmeren
            </button>
            {hostSession && (
              <button
                type="button"
                onClick={() => setView('regie')}
                className={`whitespace-nowrap shrink-0 transition-colors ${
                  view === 'regie' ? 'text-slate-900 font-semibold underline underline-offset-4' : 'hover:text-slate-900'
                }`}
              >
                Presentator Regie
              </button>
            )}
          </nav>

          <div className="flex items-center gap-3 shrink-0">
            {view !== 'regie' ? (
              <button
                type="button"
                onClick={() => {
                  if (hostSession && snapshot) {
                    setView('regie');
                  } else if (quizzes[0]) {
                    void handleStartQuizAsHost(quizzes[0].id);
                  } else {
                    setView('editor');
                  }
                }}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                {hostSession ? 'Terug naar Regie' : 'Start live quiz'}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setView('editor')}
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
              >
                Quiz bewerken
              </button>
            )}
          </div>
        </div>
      </header>

      <div className="md:hidden bg-white border-b border-slate-200 px-4 py-2 flex items-center gap-4 text-xs font-semibold">
        <button
          type="button"
          onClick={() => setView('join')}
          className={view === 'join' ? 'text-blue-600' : 'text-slate-600'}
        >
          Meedoen
        </button>
        <button
          type="button"
          onClick={() => setView('editor')}
          className={view === 'editor' ? 'text-blue-600' : 'text-slate-600'}
        >
          Quiz programmeren
        </button>
        {hostSession && (
          <button
            type="button"
            onClick={() => setView('regie')}
            className={view === 'regie' ? 'text-blue-600' : 'text-slate-600'}
          >
            Regie
          </button>
        )}
      </div>

      <div className="flex-1">
        {loadingQuizzes && view === 'join' && quizzes.length === 0 ? (
          <div className="max-w-6xl mx-auto px-6 py-16 text-slate-500 text-sm">
            Quizzen laden...
          </div>
        ) : view === 'editor' ? (
          <QuizEditor
            quizzes={quizzes}
            user={user}
            onSignInGoogle={() => void handleSignInGoogle()}
            onSignOutGoogle={() => void handleSignOutGoogle()}
            onSaveQuiz={handleSaveQuiz}
            onDeleteQuiz={handleDeleteQuiz}
            onStartLiveQuiz={(id, quizOverride) => void handleStartQuizAsHost(id, quizOverride)}
          />
        ) : view === 'regie' && hostSession && !snapshot ? (
          <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-3">
            <p className="text-sm font-medium text-slate-700">
              Live regie voor kamer <strong className="font-mono text-slate-900">{hostSession.roomCode}</strong> herstellen...
            </p>
            <button
              type="button"
              onClick={handleEndHostSession}
              className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              Sessie sluiten
            </button>
          </div>
        ) : view === 'regie' && snapshot && hostSession ? (
          <PresenterRegie
            snapshot={snapshot}
            connectionStatus={connectionStatus}
            onStartQuestion={(questionIndex) => {
              void hostStartQuestionFirestore(hostSession.roomCode, snapshot, questionIndex);
            }}
            onStartAutoEstimation={() => {
              void hostStartAutoEstimationFirestore(hostSession.roomCode, snapshot);
            }}
            onSetPhase={(phase: RoomPhase) => {
              void hostSetPhaseFirestore(hostSession.roomCode, snapshot, phase);
            }}
            onSetAnswersLocked={(locked) => {
              void hostUpdateRoomFieldsFirestore(hostSession.roomCode, {
                answersLocked: locked,
              });
            }}
            onToggleWildcardRound={(active) => {
              void hostToggleWildcardRoundFirestore(hostSession.roomCode, active);
            }}
            onDrawWildcardLottery={(count) => {
              void hostDrawWildcardLotteryFirestore(hostSession.roomCode, snapshot, count);
            }}
            onOverrideCorrect={(colors) => {
              const currentQ = snapshot.quiz.questions[snapshot.currentQuestionIndex];
              const effectiveColors =
                colors ?? (currentQ ? currentQ.correctColors : []);
              void hostOverrideEvaluationFirestore(
                hostSession.roomCode,
                snapshot,
                { liveCorrectColors: colors },
                { effectiveCorrectColors: effectiveColors }
              );
            }}
            onOverrideColorMix={(payload) => {
              const currentQ = snapshot.quiz.questions[snapshot.currentQuestionIndex];
              const patch: Record<string, unknown> = {};
              if (payload.targetHex !== undefined) patch.liveTargetHex = payload.targetHex;
              if (payload.minMatchPercent !== undefined) {
                patch.liveMinMatchPercent = payload.minMatchPercent;
              }
              void hostOverrideEvaluationFirestore(
                hostSession.roomCode,
                snapshot,
                patch,
                {
                  effectiveTargetHex:
                    payload.targetHex !== undefined
                      ? payload.targetHex ?? currentQ?.colorMix?.targetHex ?? null
                      : snapshot.effectiveTargetHex,
                  effectiveMinMatchPercent:
                    payload.minMatchPercent !== undefined
                      ? payload.minMatchPercent ?? currentQ?.colorMix?.minMatchPercent ?? 75
                      : snapshot.effectiveMinMatchPercent,
                }
              );
            }}
            onOverrideTargetNumber={(targetNumber) => {
              const currentQ = snapshot.quiz.questions[snapshot.currentQuestionIndex];
              void hostOverrideEvaluationFirestore(
                hostSession.roomCode,
                snapshot,
                { liveTargetNumber: targetNumber },
                {
                  effectiveTargetNumber:
                    targetNumber ?? currentQ?.estimation?.targetNumber ?? null,
                }
              );
            }}
            onReviveAll={() => {
              void hostReviveAllFirestore(hostSession.roomCode, snapshot.players);
            }}
            onTogglePlayerEliminated={(playerId, eliminated) => {
              void hostTogglePlayerEliminatedFirestore(
                hostSession.roomCode,
                playerId,
                eliminated,
                snapshot.currentQuestionIndex
              );
            }}
            onMediaControl={(command) => {
              const qMedia = snapshot.quiz.questions[snapshot.currentQuestionIndex]?.media;
              const fallbackShow =
                (qMedia?.timing ?? (qMedia?.showAfterAnswer ? 'also_after' : 'question_only')) !==
                'question_only';
              void hostUpdateRoomFieldsFirestore(hostSession.roomCode, {
                mediaPlayback: {
                  command,
                  nonce: Date.now(),
                  showDuringResults: Boolean(
                    snapshot.mediaPlayback.showDuringResults ?? fallbackShow
                  ),
                  spotlightMedia: Boolean(snapshot.mediaPlayback.spotlightMedia),
                },
              });
            }}
            onToggleMediaDuringResults={(show) => {
              void hostUpdateRoomFieldsFirestore(hostSession.roomCode, {
                mediaPlayback: {
                  command: snapshot.mediaPlayback.command || 'pause',
                  nonce: snapshot.mediaPlayback.nonce || Date.now(),
                  showDuringResults: show,
                  spotlightMedia: Boolean(snapshot.mediaPlayback.spotlightMedia),
                },
              });
            }}
            onToggleSpotlightMedia={(spotlight) => {
              const qMedia = snapshot.quiz.questions[snapshot.currentQuestionIndex]?.media;
              const fallbackShow =
                (qMedia?.timing ?? (qMedia?.showAfterAnswer ? 'also_after' : 'question_only')) !==
                'question_only';
              void hostUpdateRoomFieldsFirestore(hostSession.roomCode, {
                mediaPlayback: {
                  command: snapshot.mediaPlayback.command || 'pause',
                  nonce: snapshot.mediaPlayback.nonce || Date.now(),
                  showDuringResults: Boolean(
                    snapshot.mediaPlayback.showDuringResults ?? fallbackShow
                  ),
                  spotlightMedia: spotlight,
                },
              });
            }}
            onEndSession={handleEndHostSession}
          />
        ) : (
          <JoinScreen
            initialRoomCode={initialRoomCode}
            quizzes={quizzes}
            joinError={joinError}
            onJoinRoom={(code, name) => void handleJoinRoom(code, name)}
            onStartQuizAsHost={(id) => void handleStartQuizAsHost(id)}
            onOpenEditor={() => setView('editor')}
          />
        )}
      </div>
    </div>
  );
}
