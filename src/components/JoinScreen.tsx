import { useState, type FormEvent } from 'react';
import { ArrowRight, Check, Clapperboard, Copy, MonitorPlay, QrCode } from 'lucide-react';
import { checkFirebaseRoomExists } from '../services/firebaseRoomService';
import { GITHUB_PAGES_DISPLAY, buildGithubJoinUrl } from '../shared/links';
import type { Quiz } from '../shared/types';
import { JoinQrCard } from './JoinQrCard';

interface JoinScreenProps {
  initialRoomCode?: string;
  quizzes: Quiz[];
  joinError: string | null;
  onJoinRoom: (roomCode: string, playerName: string) => void;
  onStartQuizAsHost: (quizId: string) => void;
  onOpenEditor: () => void;
}

export function JoinScreen({
  initialRoomCode = '',
  quizzes,
  joinError,
  onJoinRoom,
  onStartQuizAsHost,
  onOpenEditor,
}: JoinScreenProps) {
  const [roomCode, setRoomCode] = useState(initialRoomCode);
  const [playerName, setPlayerName] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [showQr, setShowQr] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const shareUrl = buildGithubJoinUrl(
    roomCode.trim().toUpperCase() || undefined,
    typeof window !== 'undefined' ? window.location.origin : '',
    typeof window !== 'undefined' ? window.location.search : ''
  );

  const handleCopyShareUrl = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleanCode = roomCode.trim().toUpperCase();
    const cleanName = playerName.trim();

    if (!cleanCode) {
      setLocalError('Vul de 4-letterige groepscode in.');
      return;
    }
    if (!cleanName) {
      setLocalError('Vul eerst je naam in.');
      return;
    }

    setLocalError(null);
    setChecking(true);
    try {
      const exists = await checkFirebaseRoomExists(cleanCode);
      if (!exists) {
        setLocalError(`Groepscode "${cleanCode}" is nog niet actief. Vraag je docent om de code.`);
        return;
      }
      onJoinRoom(cleanCode, cleanName);
    } catch {
      onJoinRoom(cleanCode, cleanName);
    } finally {
      setChecking(false);
    }
  };

  const errorMessage = localError || joinError;

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        {/* Left: Classroom Hero & Student Join Card */}
        <section className="lg:col-span-7 bg-white rounded-3xl border border-slate-200 p-7 sm:p-10 flex flex-col justify-between">
          <div>
            <p className="text-xs font-semibold tracking-wide text-blue-700">
              Live Klasquiz · Lichtpaaltjes op je scherm
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 mt-2 text-balance">
              Kies je kleur, blijf overeind
            </h1>
            <p className="text-slate-600 text-base mt-3 leading-relaxed max-w-xl">
              Doe mee met de groep in je klas. Jouw scherm wordt een gekleurd lichtpaaltje, op het
              grote bord verschijnt de kaart met rondjes, en wie het fout heeft valt echt af.
            </p>

            {/* 4-Pillar Visual Signature */}
            <div className="grid grid-cols-4 gap-2.5 mt-7 max-w-md" aria-hidden="true">
              <div className="h-3 rounded-full bg-[#E11D48]" />
              <div className="h-3 rounded-full bg-[#2563EB]" />
              <div className="h-3 rounded-full bg-[#EAB308]" />
              <div className="h-3 rounded-full bg-[#16A34A]" />
            </div>
          </div>

          <form onSubmit={handleSubmit} className="mt-8 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="join-code" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Groepscode
                </label>
                <input
                  id="join-code"
                  type="text"
                  maxLength={6}
                  value={roomCode}
                  onChange={(e) => setRoomCode(e.target.value.toUpperCase())}
                  placeholder="Bijv. K7MP"
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 font-mono text-lg font-bold tracking-widest uppercase text-slate-900 placeholder:normal-case placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans placeholder:text-sm focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="join-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Jouw naam
                </label>
                <input
                  id="join-name"
                  type="text"
                  maxLength={28}
                  value={playerName}
                  onChange={(e) => setPlayerName(e.target.value)}
                  placeholder="Bijv. Sanne"
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 text-base font-medium text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            {errorMessage && (
              <p role="alert" className="text-sm font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-4 py-2.5">
                {errorMessage}
              </p>
            )}

            <button
              type="submit"
              disabled={checking}
              className="w-full sm:w-auto min-h-[48px] px-7 py-3 rounded-xl bg-slate-900 text-white text-sm font-bold inline-flex items-center justify-center gap-2 hover:bg-slate-800 disabled:opacity-60 transition-colors"
            >
              <span>{checking ? 'Kamer controleren...' : 'Groep joinen & paaltje openen'}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </form>

          <div className="mt-6 pt-5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-600">
              Website voor de klas:{' '}
              <span className="font-mono font-semibold text-slate-900">{GITHUB_PAGES_DISPLAY}</span>
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyShareUrl}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors"
              >
                {copiedUrl ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedUrl ? 'Link gekopieerd' : 'Kopieer klaslink'}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQr((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                  showQr
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showQr ? 'Verberg QR' : 'QR-code'}</span>
              </button>
            </div>
          </div>

          {showQr && (
            <div className="mt-4 flex flex-wrap items-center gap-4 rounded-2xl bg-slate-50 border border-slate-200 p-4">
              <JoinQrCard url={shareUrl} size={120} />
              <div className="text-xs text-slate-600 space-y-1 max-w-xs">
                <p className="font-semibold text-slate-900">Scan om direct te openen</p>
                <p className="font-mono text-[11px] break-all text-slate-500">{shareUrl}</p>
              </div>
            </div>
          )}
        </section>

        {/* Right: Teacher / Presenter Studio Panel */}
        <section className="lg:col-span-5 bg-[#0F172A] text-white rounded-3xl p-7 sm:p-9 flex flex-col justify-between">
          <div className="space-y-4">
            <p className="text-xs font-semibold text-amber-300">Voor de presentator / docent</p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
              Organiseer direct een quiz
            </h2>
            <p className="text-slate-300 text-sm leading-relaxed">
              Open de regie op je laptop en zet het aparte presentatievenster op het digibord.
              Programmeer je vragen met filmpjes, of pas goede antwoorden live aan tijdens de ronde.
            </p>

            <div className="pt-2 space-y-2.5">
              <p className="text-xs font-semibold text-slate-400">Direct starten met een quiz:</p>
              {quizzes.slice(0, 3).map((quiz) => (
                <div
                  key={quiz.id}
                  className="rounded-2xl bg-slate-800/80 border border-slate-700/80 p-4 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-white truncate">{quiz.title}</p>
                    <p className="text-xs text-slate-400 tabular-nums mt-0.5">
                      {quiz.questions.length} vragen
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onStartQuizAsHost(quiz.id)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-500 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <MonitorPlay className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Start live</span>
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-6 mt-6 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onOpenEditor}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-slate-900 text-sm font-bold inline-flex items-center gap-2 hover:bg-slate-100 transition-colors"
            >
              <Clapperboard className="w-4 h-4" aria-hidden="true" />
              <span>Quiz programmeren & filmpjes toevoegen</span>
            </button>
          </div>
        </section>
      </div>
    </main>
  );
}
