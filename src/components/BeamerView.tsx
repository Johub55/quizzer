import { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Film, Palette, Ruler, Sparkles, Trophy, Users } from 'lucide-react';
import { subscribeToFirebaseRoom } from '../services/firebaseRoomService';
import { isColorLight } from '../shared/colorMix';
import { GITHUB_PAGES_DISPLAY, buildGithubJoinUrl } from '../shared/links';
import { countAnswersByColor, parseMediaUrl } from '../shared/quizLogic';
import { PILLAR_COLOR_META, type PillarColorId, type RoomSnapshot } from '../shared/types';
import { CircleMapStage } from './CircleMapStage';
import { ColorShapeIcon } from './ColorShapeIcon';
import { JoinQrCard } from './JoinQrCard';

interface BeamerViewProps {
  roomCode: string;
  previewSnapshot?: RoomSnapshot;
}

export function BeamerView({ roomCode, previewSnapshot }: BeamerViewProps) {
  if (previewSnapshot) {
    return <BeamerStage snapshot={previewSnapshot} status="connected" isPreview />;
  }
  return <LiveBeamerView roomCode={roomCode} />;
}

function LiveBeamerView({ roomCode }: { roomCode: string }) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [status, setStatus] = useState<'connecting' | 'connected' | 'disconnected'>('connecting');
  const [notFoundMessage, setNotFoundMessage] = useState<string | null>(null);

  useEffect(() => {
    setSnapshot(null);
    setNotFoundMessage(null);
    setStatus('connecting');

    return subscribeToFirebaseRoom({
      roomCode,
      role: 'beamer',
      onSnapshot: (next) => {
        setSnapshot(next);
        setStatus('connected');
        setNotFoundMessage(null);
      },
      onNotFound: () => {
        setSnapshot(null);
        setStatus('disconnected');
        setNotFoundMessage(`Presentatiekamer ${roomCode} is niet actief.`);
      },
      onError: () => {
        setStatus('disconnected');
      },
    });
  }, [roomCode]);

  if (notFoundMessage) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-8">
        <div className="max-w-lg text-center">
          <p className="font-mono text-sm text-slate-400">Presentatievenster · Kamer {roomCode}</p>
          <h1 className="font-display text-3xl font-bold mt-2">Kamer niet gevonden</h1>
          <p className="text-slate-300 mt-3">{notFoundMessage}</p>
          <a
            href="./"
            className="inline-flex items-center justify-center mt-6 px-5 py-2.5 rounded-lg bg-white text-slate-900 font-semibold text-sm hover:bg-slate-200 transition-colors"
          >
            Terug naar startpagina
          </a>
        </div>
      </div>
    );
  }

  if (!snapshot) {
    return (
      <div className="min-h-screen bg-[#0B1120] text-slate-100 flex items-center justify-center p-8">
        <p className="text-lg text-slate-300">
          Presentatiescherm verbinden met kamer <span className="font-mono font-bold">{roomCode}</span>...
        </p>
      </div>
    );
  }

  return <BeamerStage snapshot={snapshot} status={status} />;
}

function BeamerStage({
  snapshot,
  status,
  isPreview = false,
}: {
  snapshot: RoomSnapshot;
  status: 'connecting' | 'connected' | 'disconnected';
  isPreview?: boolean;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const lastMediaNonceRef = useRef<number>(0);
  const [youtubeRestartKey, setYoutubeRestartKey] = useState(0);

  useEffect(() => {
    const { command, nonce } = snapshot.mediaPlayback;
    if (nonce === lastMediaNonceRef.current) return;
    lastMediaNonceRef.current = nonce;

    if (command === 'restart') {
      setYoutubeRestartKey((prev) => prev + 1);
    }

    const video = videoRef.current;
    if (!video) return;

    if (command === 'play') {
      video.play().catch(() => {});
    } else if (command === 'pause') {
      video.pause();
    } else if (command === 'restart') {
      video.currentTime = 0;
      video.play().catch(() => {});
    }
  }, [snapshot.mediaPlayback]);

  const currentQuestion = snapshot.quiz.questions[snapshot.currentQuestionIndex];
  const parsedMedia = useMemo(
    () =>
      currentQuestion
        ? parseMediaUrl(currentQuestion.media.url, currentQuestion.media.type)
        : { kind: 'none' as const, embedUrl: '', rawUrl: '' },
    [currentQuestion]
  );

  const mediaTiming =
    currentQuestion?.media.timing ??
    (currentQuestion?.media.showAfterAnswer ? 'also_after' : 'question_only');
  const allowPostAnswerMedia = Boolean(
    snapshot.mediaPlayback.showDuringResults ?? mediaTiming !== 'question_only'
  );
  const showMediaOnQuestion =
    parsedMedia.kind !== 'none' && mediaTiming !== 'after_reveal_only';
  const showMediaOnCircles =
    parsedMedia.kind !== 'none' &&
    mediaTiming !== 'after_reveal_only' &&
    allowPostAnswerMedia;
  const showMediaOnReveal =
    parsedMedia.kind !== 'none' &&
    (mediaTiming === 'after_reveal_only' || allowPostAnswerMedia);
  const showMediaInCurrentStage =
    snapshot.phase === 'MAP_CIRCLES'
      ? showMediaOnCircles
      : snapshot.phase === 'REVEAL_RESULT'
        ? showMediaOnReveal
        : false;
  const isRevealSpotlight =
    snapshot.phase === 'REVEAL_RESULT' &&
    showMediaOnReveal &&
    Boolean(snapshot.mediaPlayback.spotlightMedia);

  const renderMediaBox = (className: string) => {
    if (parsedMedia.kind === 'none') return null;
    return (
      <div className={className}>
        {parsedMedia.kind === 'video' && (
          <video
            ref={videoRef}
            src={parsedMedia.embedUrl}
            controls
            playsInline
            className="w-full h-full object-contain"
          />
        )}
        {parsedMedia.kind === 'youtube' && (
          <iframe
            key={`${currentQuestion?.id}-${youtubeRestartKey}`}
            src={parsedMedia.embedUrl}
            title={currentQuestion?.media.title || 'Quizvideo'}
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="w-full h-full border-0"
          />
        )}
        {parsedMedia.kind === 'image' && (
          <img
            src={parsedMedia.embedUrl}
            alt={currentQuestion?.media.title || currentQuestion?.prompt || 'Quizafbeelding'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-contain"
          />
        )}
      </div>
    );
  };

  const activePlayers = snapshot.players.filter((p) => !p.eliminated);
  const eliminatedPlayers = snapshot.players.filter((p) => p.eliminated);
  const revivedPlayers = snapshot.players.filter((p) =>
    snapshot.lastWildcardRevivedIds.includes(p.id)
  );
  const breakdown = countAnswersByColor(snapshot.players);
  const roundEligibleCount = snapshot.players.filter((p) => !p.eliminatedBeforeRound).length;
  const answeredCount = snapshot.players.filter(
    (p) =>
      !p.eliminatedBeforeRound &&
      ((p.selectedColors && p.selectedColors.length > 0) ||
        p.currentAnswer !== null ||
        p.mixedHex !== null ||
        p.estimateValue !== null)
  ).length;

  const qType = currentQuestion?.questionType || 'choice';
  const targetHex = snapshot.effectiveTargetHex || currentQuestion?.colorMix?.targetHex || '#F47212';
  const targetNumber =
    snapshot.effectiveTargetNumber ?? currentQuestion?.estimation?.targetNumber ?? 0;

  return (
    <div
      data-testid="beamer-view"
      data-phase={snapshot.phase}
      className={`${
        isPreview ? 'min-h-[540px] rounded-2xl' : 'min-h-screen'
      } bg-[#0B1120] text-white flex flex-col justify-between p-6 lg:p-10`}
    >
      {/* Top Broadcast Strip */}
      <header className="flex flex-wrap items-center justify-between gap-6 border-b border-slate-800/90 pb-5">
        <div className="flex items-center gap-4 min-w-0">
          <span className="font-display text-xl lg:text-2xl font-bold tracking-tight text-white whitespace-nowrap truncate">
            {snapshot.quiz.title}
          </span>
          <span className="text-slate-600 hidden sm:inline" aria-hidden="true">
            ·
          </span>
          <span className="text-sm text-slate-300 font-mono tabular-nums whitespace-nowrap">
            {snapshot.phase === 'LOBBY'
              ? 'Wachtruimte'
              : snapshot.phase === 'PODIUM'
                ? 'Eindstand'
                : snapshot.isAutoEstimationActive
                  ? 'Finale-benadering'
                  : `Vraag ${snapshot.currentQuestionIndex + 1} / ${snapshot.quiz.questions.length}`}
          </span>
          {snapshot.wildcardActive && snapshot.phase !== 'LOBBY' && snapshot.phase !== 'PODIUM' && (
            <span
              data-testid="beamer-wildcard-badge"
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-400 text-slate-950 text-xs font-bold whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Wildcard-ronde</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-6 text-sm text-slate-300 font-mono tabular-nums shrink-0">
          <span className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-400" aria-hidden="true" />
            <span>
              <strong className="text-white">{activePlayers.length}</strong> over
              {eliminatedPlayers.length > 0 ? ` · ${eliminatedPlayers.length} afgevallen` : ''}
            </span>
          </span>
          <span className="text-slate-600" aria-hidden="true">
            |
          </span>
          <span>
            Code: <strong className="text-amber-300 text-base tracking-wider">{snapshot.roomCode}</strong>
          </span>
          {!isPreview && status !== 'connected' && (
            <span className="text-rose-400 text-xs">Opnieuw verbinden...</span>
          )}
        </div>
      </header>

      {/* Main Stage */}
      <main className="flex-1 flex flex-col justify-center py-6 lg:py-8 max-w-6xl w-full mx-auto">
        {revivedPlayers.length > 0 && (
          <div
            data-testid="beamer-wildcard-revived-banner"
            className="mb-5 rounded-2xl bg-emerald-500/20 border border-emerald-400/50 px-5 py-3 flex items-center justify-center gap-2.5 text-emerald-200 text-sm sm:text-base font-semibold"
          >
            <Sparkles className="w-5 h-5 text-amber-300 shrink-0" aria-hidden="true" />
            <span>
              Terug in het spel via Wildcard:{' '}
              <strong className="text-white">
                {revivedPlayers.map((p) => p.name).join(', ')}
              </strong>
            </span>
          </div>
        )}
        {snapshot.phase === 'LOBBY' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-5">
              <p className="text-sm font-medium text-amber-300 tracking-wide">
                Meedoen vanaf je telefoon of laptop
              </p>
              <h1 className="font-display text-4xl lg:text-5xl font-extrabold tracking-tight text-balance">
                Voer de groepscode in
              </h1>
              <div className="flex flex-wrap items-center gap-4">
                <div className="inline-block rounded-2xl bg-slate-900 border border-slate-700 px-7 py-5">
                  <p className="text-xs text-slate-400 font-mono">Groepscode</p>
                  <p
                    data-testid="beamer-room-code"
                    className="font-mono text-5xl lg:text-6xl font-bold tracking-[0.18em] text-amber-300 mt-1 tabular-nums"
                  >
                    {snapshot.roomCode}
                  </p>
                </div>
                <JoinQrCard
                  url={buildGithubJoinUrl(
                    snapshot.roomCode,
                    window.location.origin,
                    window.location.search
                  )}
                  size={isPreview ? 104 : 136}
                  label="Scan om mee te doen"
                  dark
                />
              </div>
              <p className="text-slate-300 text-base leading-relaxed">
                Scan de QR-code of ga naar{' '}
                <span className="font-mono text-white font-semibold">{GITHUB_PAGES_DISPLAY}</span>{' '}
                en kies een naam. Je scherm wordt jouw lichtpaaltje.
              </p>
            </div>

            <div className="lg:col-span-7">
              <CircleMapStage
                players={snapshot.players}
                phase="LOBBY"
                effectiveCorrectColors={[]}
                compact
              />
            </div>
          </div>
        )}

        {snapshot.phase === 'QUESTION' && currentQuestion && (
          <div className="flex flex-col gap-7">
            <div className="text-center max-w-4xl mx-auto">
              {qType === 'colormix' && (
                <p className="text-sm font-semibold text-amber-300 mb-2 flex items-center justify-center gap-1.5">
                  <Palette className="w-4 h-4" aria-hidden="true" />
                  <span>
                    Kleurmeng-ronde ·{' '}
                    {currentQuestion.colorMix?.system === 'rgb' ? 'RGB-licht' : 'Verf mengen'}
                  </span>
                </p>
              )}
              {qType === 'estimation' && (
                <p className="text-sm font-semibold text-amber-300 mb-2 flex items-center justify-center gap-1.5">
                  <Ruler className="w-4 h-4" aria-hidden="true" />
                  <span>Benaderingsvraag · Wie zit er het dichtst bij?</span>
                </p>
              )}
              {qType === 'choice' && currentQuestion.selectionRule !== 'single' && (
                <p className="text-sm font-semibold text-amber-300 mb-2">
                  {currentQuestion.selectionRule === 'multi_exact'
                    ? 'Meerdere antwoorden mogelijk · Kies alle juiste kleuren'
                    : 'Meerdere antwoorden mogelijk · Kies een of meer juiste kleuren'}
                </p>
              )}

              <h1
                data-testid="beamer-question-prompt"
                className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight leading-[1.15] text-balance"
              >
                {currentQuestion.prompt}
              </h1>
              {currentQuestion.subtitle && (
                <p className="text-slate-300 text-lg mt-3">{currentQuestion.subtitle}</p>
              )}
            </div>

            {/* Optional Video / YouTube / Image Showcase (hidden when after_reveal_only) */}
            {showMediaOnQuestion &&
              renderMediaBox(
                'w-full max-w-3xl mx-auto aspect-video rounded-2xl overflow-hidden border border-slate-800 bg-black shadow-2xl'
              )}

            {/* Choice Options Grid (2..8 colors) */}
            {qType === 'choice' && currentQuestion.showLabelsOnBeamer && (
              <div
                className={`grid gap-4 max-w-6xl w-full mx-auto ${
                  currentQuestion.options.length <= 2
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : currentQuestion.options.length === 3
                      ? 'grid-cols-1 sm:grid-cols-3'
                      : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
                }`}
              >
                {currentQuestion.options.map((opt) => {
                  const meta = PILLAR_COLOR_META[opt.color];
                  return (
                    <div
                      key={opt.color}
                      style={{ backgroundColor: meta.bgHex }}
                      className={`rounded-2xl p-4 flex items-center gap-3 shadow-lg ${
                        meta.lightText ? 'text-white' : 'text-slate-950'
                      }`}
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                          meta.lightText ? 'bg-black/20' : 'bg-black/10'
                        }`}
                      >
                        <ColorShapeIcon color={opt.color} className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-mono font-bold opacity-80">
                          {meta.letter} · {meta.name}
                        </p>
                        <p className="text-lg xl:text-xl font-bold leading-tight line-clamp-2 mt-0.5">
                          {opt.label || meta.name}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Color Mix Question Showcase */}
            {qType === 'colormix' && currentQuestion.colorMix && (
              <div className="max-w-xl w-full mx-auto rounded-2xl bg-slate-900 border border-slate-700 p-6 flex items-center justify-between gap-6">
                <div>
                  <p className="text-xs font-mono text-slate-400">Doelkleur om na te mengen</p>
                  <p className="font-display text-2xl sm:text-3xl font-bold text-white mt-1">
                    {currentQuestion.colorMix.targetName}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    {currentQuestion.colorMix.evalMode === 'top_n'
                      ? `Beste ${currentQuestion.colorMix.topNCount} mengers blijven over`
                      : `Minimaal ${snapshot.effectiveMinMatchPercent}% overeenkomst nodig`}
                  </p>
                </div>

                {!currentQuestion.colorMix.hideTargetPreviewOnQuestion ? (
                  <div
                    className="w-24 h-24 rounded-2xl border-2 border-white/40 shadow-lg shrink-0"
                    style={{ backgroundColor: targetHex }}
                    aria-label={`Voorbeeld van doelkleur ${currentQuestion.colorMix.targetName}`}
                  />
                ) : (
                  <div className="w-24 h-24 rounded-2xl border-2 border-dashed border-slate-600 bg-slate-800/70 flex items-center justify-center text-xs font-mono text-slate-400 text-center p-2 shrink-0">
                    Meng op gevoel
                  </div>
                )}
              </div>
            )}

            {/* Estimation Question Showcase */}
            {qType === 'estimation' && currentQuestion.estimation && (
              <div className="max-w-xl w-full mx-auto rounded-2xl bg-slate-900 border border-slate-700 p-6 text-center">
                <p className="text-sm text-slate-300">
                  Vul op je scherm een getal in
                  {currentQuestion.estimation.unit ? ` (in ${currentQuestion.estimation.unit})` : ''}.
                </p>
                <p className="text-xs font-mono text-amber-300 mt-2">
                  De {currentQuestion.estimation.keepTopCount}{' '}
                  {currentQuestion.estimation.keepTopCount === 1
                    ? 'beste schatter wint'
                    : 'dichtstbijzijnde schatters blijven over'}
                </p>
              </div>
            )}

            <div className="text-center text-sm font-mono text-slate-400 tabular-nums">
              {answeredCount} van {roundEligibleCount} actieve spelers hebben geantwoord
              {snapshot.answersLocked ? ' · Antwoorden vergrendeld' : ''}
            </div>
          </div>
        )}

        {(snapshot.phase === 'MAP_CIRCLES' || snapshot.phase === 'REVEAL_RESULT') &&
          currentQuestion && (
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-end justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-mono text-slate-400">
                    {snapshot.phase === 'MAP_CIRCLES'
                      ? 'Kaart met antwoorden'
                      : 'Uitslag & afvallers'}
                  </p>
                  <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight mt-0.5 text-balance">
                    {currentQuestion.prompt}
                  </h1>
                </div>

                {snapshot.phase === 'REVEAL_RESULT' && qType === 'choice' && (
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {snapshot.effectiveCorrectColors.map((c: PillarColorId) => {
                      const meta = PILLAR_COLOR_META[c];
                      const opt = currentQuestion.options.find((o) => o.color === c);
                      return (
                        <div
                          key={c}
                          style={{ backgroundColor: meta.bgHex }}
                          className={`px-4 py-2 rounded-xl flex items-center gap-2 font-bold text-sm shadow-md ${
                            meta.lightText ? 'text-white' : 'text-slate-950'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                          <span>
                            Goed: {meta.name}
                            {opt?.label && opt.label.toLowerCase() !== meta.name.toLowerCase()
                              ? ` (${opt.label})`
                              : ''}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                {snapshot.phase === 'REVEAL_RESULT' && qType === 'colormix' && (
                  <div
                    className={`px-4 py-2 rounded-xl flex items-center gap-3 font-bold text-sm shadow-md border border-white/30 ${
                      isColorLight(targetHex) ? 'text-slate-950' : 'text-white'
                    }`}
                    style={{ backgroundColor: targetHex }}
                  >
                    <Palette className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>
                      Doelkleur: {currentQuestion.colorMix?.targetName || targetHex} ({targetHex})
                    </span>
                  </div>
                )}

                {snapshot.phase === 'REVEAL_RESULT' && qType === 'estimation' && (
                  <div className="px-5 py-2.5 rounded-xl bg-emerald-600 text-white font-bold text-base shadow-md font-mono tabular-nums">
                    Juiste getal: {targetNumber}
                    {currentQuestion.estimation?.unit ? ` ${currentQuestion.estimation.unit}` : ''}
                  </div>
                )}
              </div>

              {isRevealSpotlight ? (
                <div
                  data-testid="beamer-reveal-spotlight"
                  className="space-y-4"
                >
                  <div
                    data-testid="beamer-results-media"
                    className="w-full max-w-4xl mx-auto space-y-2"
                  >
                    {renderMediaBox(
                      'w-full aspect-video rounded-2xl overflow-hidden border border-slate-700 bg-black shadow-2xl'
                    )}
                    <p className="text-xs text-slate-400 text-center">
                      {currentQuestion.media.title || 'Antwoordvideo'}
                    </p>
                  </div>
                </div>
              ) : showMediaInCurrentStage ? (
                <div
                  data-testid="beamer-results-media-split"
                  className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-center"
                >
                  <div
                    data-testid="beamer-results-media"
                    className="lg:col-span-5 space-y-2"
                  >
                    {renderMediaBox(
                      'w-full aspect-video rounded-2xl overflow-hidden border border-slate-700 bg-black shadow-2xl'
                    )}
                    <p className="text-xs text-slate-400 text-center">
                      {currentQuestion.media.title || 'Media bij deze vraag'}
                    </p>
                  </div>
                  <div
                    className={`lg:col-span-7 ${
                      isPreview ? 'h-[300px]' : 'h-[360px] lg:h-[460px]'
                    }`}
                  >
                    <CircleMapStage
                      players={snapshot.players}
                      phase={snapshot.phase}
                      questionType={qType}
                      effectiveCorrectColors={snapshot.effectiveCorrectColors}
                    />
                  </div>
                </div>
              ) : (
                <div className={isPreview ? 'h-[320px]' : 'h-[440px] lg:h-[500px]'}>
                  <CircleMapStage
                    players={snapshot.players}
                    phase={snapshot.phase}
                    questionType={qType}
                    effectiveCorrectColors={snapshot.effectiveCorrectColors}
                  />
                </div>
              )}

              {/* Bottom distribution strip */}
              <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800 pt-4 text-sm">
                {qType === 'choice' ? (
                  <div className="flex flex-wrap items-center gap-5">
                    {currentQuestion.options.map((opt) => {
                      const meta = PILLAR_COLOR_META[opt.color];
                      const count = breakdown[opt.color];
                      const isRight =
                        snapshot.phase === 'REVEAL_RESULT' &&
                        snapshot.effectiveCorrectColors.includes(opt.color);
                      return (
                        <div
                          key={opt.color}
                          className={`flex items-center gap-2 font-mono tabular-nums ${
                            snapshot.phase === 'REVEAL_RESULT' && !isRight
                              ? 'opacity-45'
                              : 'opacity-100'
                          }`}
                        >
                          <span
                            className="w-3.5 h-3.5 rounded-full inline-block shrink-0"
                            style={{ backgroundColor: meta.bgHex }}
                          />
                          <span className="font-semibold text-white">{meta.name}:</span>
                          <span className="text-slate-300">{count}</span>
                        </div>
                      );
                    })}
                    {breakdown.unanswered > 0 && (
                      <span className="font-mono text-slate-400 tabular-nums">
                        Geen antwoord: {breakdown.unanswered}
                      </span>
                    )}
                  </div>
                ) : (
                  <p className="font-mono text-slate-300 tabular-nums">
                    {qType === 'colormix'
                      ? `Regel: ${
                          currentQuestion.colorMix?.evalMode === 'top_n'
                            ? `Top ${currentQuestion.colorMix.topNCount} beste mengers`
                            : `Minimaal ${snapshot.effectiveMinMatchPercent}% kleurmatch`
                        }`
                      : `Regel: Dichtst bij ${
                          snapshot.phase === 'REVEAL_RESULT'
                            ? targetNumber
                            : 'het geheime getal'
                        }`}
                  </p>
                )}

                {snapshot.phase === 'REVEAL_RESULT' && snapshot.roundSummary && (
                  <p className="font-mono text-sm tabular-nums text-slate-200">
                    <strong className="text-emerald-400">
                      {snapshot.roundSummary.survivorsCount} door
                    </strong>
                    <span className="text-slate-600 mx-2">·</span>
                    <strong className="text-rose-400">
                      {snapshot.roundSummary.newlyEliminatedCount} afgevallen in deze ronde
                    </strong>
                  </p>
                )}
              </div>
            </div>
          )}

        {snapshot.phase === 'PODIUM' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-5">
              <div className="inline-flex items-center gap-2 text-amber-300 font-semibold text-sm">
                <Trophy className="w-5 h-5" aria-hidden="true" />
                <span>Einde van de quiz</span>
              </div>
              <h1 className="font-display text-4xl lg:text-5xl font-extrabold tracking-tight">
                {activePlayers.length === 0
                  ? 'Niemand bleef overeind!'
                  : activePlayers.length === 1
                    ? `${activePlayers[0].name} wint!`
                    : `${activePlayers.length} overwinnaars!`}
              </h1>
              {activePlayers.length > 0 && (
                <ul className="space-y-2 pt-2">
                  {activePlayers.slice(0, 10).map((winner) => (
                    <li
                      key={winner.id}
                      className="flex items-center justify-between px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-800 text-base font-semibold"
                    >
                      <span>{winner.name}</span>
                      <span className="text-xs font-mono text-emerald-400">Overeind</span>
                    </li>
                  ))}
                  {activePlayers.length > 10 && (
                    <li className="text-sm text-slate-400">
                      + nog {activePlayers.length - 10} andere overgebleven spelers
                    </li>
                  )}
                </ul>
              )}
            </div>

            <div className="lg:col-span-7">
              <CircleMapStage
                players={snapshot.players}
                phase="PODIUM"
                effectiveCorrectColors={[]}
                compact
              />
            </div>
          </div>
        )}
      </main>

      <footer className="flex items-center justify-between text-xs text-slate-500 border-t border-slate-800/80 pt-3">
        <span>Presentatievenster · PaaltjesQuiz</span>
        {parsedMedia.kind !== 'none' &&
          ((snapshot.phase === 'QUESTION' && showMediaOnQuestion) ||
            (snapshot.phase === 'MAP_CIRCLES' && showMediaOnCircles) ||
            (snapshot.phase === 'REVEAL_RESULT' && showMediaOnReveal)) && (
            <span className="flex items-center gap-1.5 text-slate-400">
              <Film className="w-3.5 h-3.5" aria-hidden="true" />
              <span>
                {snapshot.phase === 'REVEAL_RESULT' && mediaTiming === 'after_reveal_only'
                  ? 'Antwoordmedia zichtbaar na uitslag'
                  : snapshot.phase !== 'QUESTION'
                    ? 'Media zichtbaar bij uitslag'
                    : 'Media gekoppeld aan deze vraag'}
              </span>
            </span>
          )}
      </footer>
    </div>
  );
}
