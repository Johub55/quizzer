import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { BeamerView } from './components/BeamerView';
import { JoinScreen } from './components/JoinScreen';
import { PlayerPillarView } from './components/PlayerPillarView';
import { PresenterRegie } from './components/PresenterRegie';
import { QuizEditor } from './components/QuizEditor';
import { useQuizSocket } from './hooks/useQuizSocket';
import type { PillarColorId, Quiz, RoomPhase } from './shared/types';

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

  if (urlMode === 'beamer' && urlRoom) {
    return <BeamerView roomCode={urlRoom} />;
  }

  return <ClassroomApp initialRoomCode={urlRoom} initialMode={urlMode} />;
}

function ClassroomApp({
  initialRoomCode,
  initialMode,
}: {
  initialRoomCode: string;
  initialMode: string | null;
}) {
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [loadingQuizzes, setLoadingQuizzes] = useState(true);
  const [view, setView] = useState<AppView>(() =>
    initialMode === 'editor' ? 'editor' : 'join'
  );

  const [hostSession, setHostSession] = useState<StoredHostSession | null>(null);
  const [playerSession, setPlayerSession] = useState<StoredPlayerSession | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);

  const hostSessionRef = useRef<StoredHostSession | null>(null);
  hostSessionRef.current = hostSession;
  const playerSessionRef = useRef<StoredPlayerSession | null>(null);
  playerSessionRef.current = playerSession;

  const { status, snapshot, setSnapshot, lastError, clearError, send } = useQuizSocket({
    onMessage: (msg) => {
      if (msg.type === 'room:created' && typeof msg.roomCode === 'string' && typeof msg.hostToken === 'string') {
        const session = { roomCode: msg.roomCode, hostToken: msg.hostToken };
        setHostSession(session);
        setPlayerSession(null);
        setView('regie');
      } else if (msg.type === 'player:joined' && typeof msg.playerId === 'string') {
        setPlayerSession((prev) => ({
          roomCode: prev?.roomCode || (msg.snapshot as { roomCode: string }).roomCode,
          playerId: msg.playerId as string,
          name: prev?.name || 'Speler',
        }));
        setJoinError(null);
        setView('player');
      } else if (msg.type === 'room:not_found') {
        setHostSession(null);
        setPlayerSession(null);
        setSnapshot(null);
        setView('join');
      } else if (msg.type === 'error' && typeof msg.message === 'string') {
        setJoinError(msg.message);
      }
    },
    onReconnect: (sendFn) => {
      if (hostSessionRef.current) {
        sendFn({
          type: 'host:reconnect',
          roomCode: hostSessionRef.current.roomCode,
          hostToken: hostSessionRef.current.hostToken,
        });
      } else if (playerSessionRef.current) {
        sendFn({
          type: 'player:join',
          roomCode: playerSessionRef.current.roomCode,
          name: playerSessionRef.current.name,
          playerId: playerSessionRef.current.playerId,
        });
      }
    },
  });

  const loadQuizzes = useCallback(async () => {
    try {
      const res = await fetch('/api/quizzes');
      const data = await res.json();
      if (Array.isArray(data.quizzes)) {
        setQuizzes(data.quizzes);
      }
    } catch {
      // ignore
    } finally {
      setLoadingQuizzes(false);
    }
  }, []);

  useEffect(() => {
    loadQuizzes();
  }, [loadQuizzes]);

  const handleSaveQuiz = async (quiz: Quiz): Promise<Quiz | null> => {
    const exists = quizzes.some((q) => q.id === quiz.id);
    const url = exists ? `/api/quizzes/${encodeURIComponent(quiz.id)}` : '/api/quizzes';
    const method = exists ? 'PUT' : 'POST';
    try {
      const res = await fetch(url, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(quiz),
      });
      if (!res.ok) return null;
      const data = await res.json();
      const saved = data.quiz as Quiz;
      await loadQuizzes();
      return saved;
    } catch {
      return null;
    }
  };

  const handleDeleteQuiz = async (id: string) => {
    try {
      await fetch(`/api/quizzes/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await loadQuizzes();
    } catch {
      // ignore
    }
  };

  const handleStartQuizAsHost = (quizId: string) => {
    clearError();
    setJoinError(null);
    send({ type: 'host:create_room', quizId });
  };

  const handleJoinRoom = (roomCode: string, playerName: string) => {
    clearError();
    setJoinError(null);
    setPlayerSession({ roomCode, playerId: '', name: playerName });
    send({ type: 'player:join', roomCode, name: playerName });
  };

  const handleLeavePlayer = () => {
    setPlayerSession(null);
    setSnapshot(null);
    setView('join');
  };

  const handleEndHostSession = () => {
    setHostSession(null);
    setSnapshot(null);
    setView('join');
  };

  if (view === 'player' && snapshot && playerSession) {
    const me = snapshot.players.find((p) => p.id === playerSession.playerId);
    if (me) {
      return (
        <PlayerPillarView
          snapshot={snapshot}
          player={me}
          connectionStatus={status}
          onAnswer={(color: PillarColorId) =>
            send({
              type: 'player:answer',
              roomCode: snapshot.roomCode,
              playerId: me.id,
              color,
            })
          }
          onColorMix={(mixedHex: string) =>
            send({
              type: 'player:colormix',
              roomCode: snapshot.roomCode,
              playerId: me.id,
              mixedHex,
            })
          }
          onEstimate={(estimateValue: number) =>
            send({
              type: 'player:estimate',
              roomCode: snapshot.roomCode,
              playerId: me.id,
              estimateValue,
            })
          }
          onLeave={handleLeavePlayer}
        />
      );
    }
  }

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          <a
            href="/"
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
                    handleStartQuizAsHost(quizzes[0].id);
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
        {loadingQuizzes && view === 'join' ? (
          <div className="max-w-6xl mx-auto px-6 py-16 text-slate-500 text-sm">
            Quizzen laden...
          </div>
        ) : view === 'editor' ? (
          <QuizEditor
            quizzes={quizzes}
            onSaveQuiz={handleSaveQuiz}
            onDeleteQuiz={handleDeleteQuiz}
            onStartLiveQuiz={handleStartQuizAsHost}
          />
        ) : view === 'regie' && snapshot && hostSession ? (
          <PresenterRegie
            snapshot={snapshot}
            connectionStatus={status}
            onStartQuestion={(questionIndex) =>
              send({
                type: 'host:start_question',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                questionIndex,
              })
            }
            onStartAutoEstimation={() =>
              send({
                type: 'host:start_auto_estimation',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
              })
            }
            onSetPhase={(phase: RoomPhase) =>
              send({
                type: 'host:set_phase',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                phase,
              })
            }
            onSetAnswersLocked={(locked) =>
              send({
                type: 'host:set_answers_locked',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                locked,
              })
            }
            onOverrideCorrect={(colors) =>
              send({
                type: 'host:override_correct',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                colors,
              })
            }
            onOverrideColorMix={(payload) =>
              send({
                type: 'host:override_colormix',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                ...payload,
              })
            }
            onOverrideTargetNumber={(targetNumber) =>
              send({
                type: 'host:override_target_number',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                targetNumber,
              })
            }
            onReviveAll={() =>
              send({
                type: 'host:revive_all',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
              })
            }
            onTogglePlayerEliminated={(playerId, eliminated) =>
              send({
                type: 'host:toggle_player_eliminated',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                playerId,
                eliminated,
              })
            }
            onMediaControl={(command) =>
              send({
                type: 'host:media_control',
                roomCode: hostSession.roomCode,
                hostToken: hostSession.hostToken,
                command,
              })
            }
            onEndSession={handleEndHostSession}
          />
        ) : (
          <JoinScreen
            initialRoomCode={initialRoomCode}
            quizzes={quizzes}
            joinError={joinError || lastError}
            onJoinRoom={handleJoinRoom}
            onStartQuizAsHost={handleStartQuizAsHost}
            onOpenEditor={() => setView('editor')}
          />
        )}
      </div>
    </div>
  );
}
