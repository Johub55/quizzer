import { useState } from 'react';
import {
  Check,
  CheckCircle2,
  CircleDot,
  Copy,
  Dices,
  ExternalLink,
  Eye,
  Film,
  Lock,
  Maximize2,
  Palette,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  Ruler,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trophy,
  Unlock,
  UserCheck,
  UserX,
  Users,
} from 'lucide-react';
import {
  GITHUB_PAGES_DISPLAY,
  buildBeamerWindowHref,
  buildGithubBeamerUrl,
  buildGithubJoinUrl,
} from '../shared/links';
import { countAnswersByColor } from '../shared/quizLogic';
import { PILLAR_COLOR_META, type PillarColorId, type RoomPhase, type RoomSnapshot } from '../shared/types';
import { CircleMapStage } from './CircleMapStage';
import { ColorShapeIcon } from './ColorShapeIcon';
import { JoinQrCard } from './JoinQrCard';

interface PresenterRegieProps {
  snapshot: RoomSnapshot;
  connectionStatus: 'connecting' | 'connected' | 'disconnected';
  onStartQuestion: (index: number) => void;
  onStartAutoEstimation: () => void;
  onSetPhase: (phase: RoomPhase) => void;
  onSetAnswersLocked: (locked: boolean) => void;
  onToggleWildcardRound: (active: boolean) => void;
  onDrawWildcardLottery: (count: number) => void;
  onOverrideCorrect: (colors: PillarColorId[] | null) => void;
  onOverrideColorMix: (payload: { targetHex?: string | null; minMatchPercent?: number | null }) => void;
  onOverrideTargetNumber: (targetNumber: number | null) => void;
  onReviveAll: () => void;
  onTogglePlayerEliminated: (playerId: string, eliminated: boolean) => void;
  onMediaControl: (command: 'play' | 'pause' | 'restart') => void;
  onToggleMediaDuringResults: (show: boolean) => void;
  onToggleSpotlightMedia: (spotlight: boolean) => void;
  onEndSession: () => void;
}

export function PresenterRegie({
  snapshot,
  connectionStatus,
  onStartQuestion,
  onStartAutoEstimation,
  onSetPhase,
  onSetAnswersLocked,
  onToggleWildcardRound,
  onDrawWildcardLottery,
  onOverrideCorrect,
  onOverrideColorMix,
  onOverrideTargetNumber,
  onReviveAll,
  onTogglePlayerEliminated,
  onMediaControl,
  onToggleMediaDuringResults,
  onToggleSpotlightMedia,
  onEndSession,
}: PresenterRegieProps) {
  const [copiedLink, setCopiedLink] = useState<'join' | 'beamer' | null>(null);
  const [inspectQuestionIdx, setInspectQuestionIdx] = useState<number | null>(null);
  const [showQrPanel, setShowQrPanel] = useState(false);

  const currentQuestion = snapshot.quiz.questions[snapshot.currentQuestionIndex];
  const qType = currentQuestion?.questionType || 'choice';
  const breakdown = countAnswersByColor(snapshot.players);
  const activePlayers = snapshot.players.filter((p) => !p.eliminated);
  const eliminatedPlayers = snapshot.players.filter((p) => p.eliminated);
  const roundEligibleCount = snapshot.players.filter((p) => !p.eliminatedBeforeRound).length;
  const answeredCount = snapshot.players.filter(
    (p) =>
      !p.eliminatedBeforeRound &&
      ((p.selectedColors && p.selectedColors.length > 0) ||
        p.currentAnswer !== null ||
        p.mixedHex !== null ||
        p.estimateValue !== null)
  ).length;

  const beamerUrl = buildBeamerWindowHref(
    snapshot.roomCode,
    window.location.origin,
    window.location.pathname,
    window.location.search
  );
  const beamerShareUrl = buildGithubBeamerUrl(
    snapshot.roomCode,
    window.location.origin,
    window.location.search
  );
  const joinUrl = buildGithubJoinUrl(
    snapshot.roomCode,
    window.location.origin,
    window.location.search
  );

  const isLiveOverridden = snapshot.liveCorrectColors !== null;
  const effectiveSet = new Set<PillarColorId>(snapshot.effectiveCorrectColors);

  const handleToggleLiveCorrectColor = (color: PillarColorId) => {
    const currentEffective = [...snapshot.effectiveCorrectColors];
    const exists = currentEffective.includes(color);
    let next: PillarColorId[];
    if (exists) {
      next = currentEffective.filter((c) => c !== color);
      if (next.length === 0) return;
    } else {
      next = [...currentEffective, color];
    }
    onOverrideCorrect(next);
  };

  const handleSetSingleLiveCorrect = (color: PillarColorId) => {
    onOverrideCorrect([color]);
  };

  const copyToClipboard = async (text: string, which: 'join' | 'beamer') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLink(which);
      setTimeout(() => setCopiedLink(null), 1800);
    } catch {
      // Ignore clipboard failures
    }
  };

  const inspectedQuestion =
    inspectQuestionIdx !== null ? snapshot.quiz.questions[inspectQuestionIdx] : null;

  return (
    <div
      data-testid="presenter-regie"
      className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-5"
    >
      {/* Top Regie Strip */}
      <section className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-5">
          <div>
            <p className="text-xs font-medium text-slate-500">Groepscode voor leerlingen</p>
            <div className="flex items-center gap-2.5 mt-0.5">
              <span
                data-testid="regie-room-code"
                className="font-mono text-3xl font-bold tracking-[0.14em] text-slate-900 tabular-nums"
              >
                {snapshot.roomCode}
              </span>
              <button
                type="button"
                onClick={() => copyToClipboard(joinUrl, 'join')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                {copiedLink === 'join' ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>{copiedLink === 'join' ? 'Link gekopieerd' : 'Kopieer meedoen-link'}</span>
              </button>
              <button
                type="button"
                data-testid="btn-toggle-qr"
                onClick={() => setShowQrPanel((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  showQrPanel
                    ? 'bg-slate-900 border-slate-900 text-white'
                    : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                }`}
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{showQrPanel ? 'Verberg QR' : 'QR-code'}</span>
              </button>
            </div>
            <p className="text-[11px] font-mono text-slate-500 mt-1">
              Klaslink: <span className="text-slate-800 font-semibold">{GITHUB_PAGES_DISPLAY}</span>
            </p>
          </div>

          <div className="hidden sm:block h-10 w-px bg-slate-200" aria-hidden="true" />

          <div>
            <p className="text-xs font-medium text-slate-500">Actieve quiz</p>
            <p className="font-display text-lg font-bold text-slate-900">{snapshot.quiz.title}</p>
            <p className="text-xs text-slate-500 tabular-nums">
              {activePlayers.length} over · {eliminatedPlayers.length} afgevallen
              {snapshot.sessionEstimationThreshold
                ? ` · Auto-benadering bij ≤ ${snapshot.sessionEstimationThreshold} over`
                : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <a
            href={beamerUrl}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="open-beamer-link"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
          >
            <ExternalLink className="w-4 h-4" aria-hidden="true" />
            <span>Open apart presentatievenster</span>
          </a>
          <button
            type="button"
            onClick={() => copyToClipboard(beamerShareUrl, 'beamer')}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{copiedLink === 'beamer' ? 'Gekopieerd' : 'Beamer-URL'}</span>
          </button>
          <button
            type="button"
            onClick={onEndSession}
            className="px-3 py-2.5 rounded-xl border border-rose-200 text-xs font-semibold text-rose-700 hover:bg-rose-50 transition-colors whitespace-nowrap"
          >
            Sessie sluiten
          </button>
        </div>
      </section>

      {showQrPanel && (
        <section
          data-testid="regie-qr-panel"
          className="bg-white rounded-2xl border border-slate-200 p-5 flex flex-wrap items-center gap-6"
        >
          <JoinQrCard url={joinUrl} size={144} label={`Code: ${snapshot.roomCode}`} />
          <div className="space-y-2 max-w-xl">
            <h2 className="font-display text-lg font-bold text-slate-900">
              Scan om direct mee te doen
            </h2>
            <p className="text-sm text-slate-600">
              Leerlingen kunnen deze QR-code scannen met hun telefoon of zelf naar{' '}
              <span className="font-mono font-semibold text-slate-900">{GITHUB_PAGES_DISPLAY}</span>{' '}
              gaan en code <strong className="font-mono">{snapshot.roomCode}</strong> invullen.
            </p>
            <p className="text-xs font-mono text-slate-500 break-all bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
              {joinUrl}
            </p>
          </div>
        </section>
      )}

      {/* Auto-Estimation Ready Banner */}
      {snapshot.autoEstimationReady && (
        <section
          data-testid="auto-estimation-banner"
          className="rounded-2xl bg-amber-50 border border-amber-300 p-4 flex flex-wrap items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3">
            <Ruler className="w-5 h-5 text-amber-700 shrink-0" aria-hidden="true" />
            <div>
              <p className="font-display text-base font-bold text-amber-950">
                Automatische Benadering staat klaar!
              </p>
              <p className="text-xs text-amber-900">
                Er zijn nog {activePlayers.length} spelers over (drempel was ≤{' '}
                {snapshot.sessionEstimationThreshold ?? snapshot.quiz.autoEstimation.fixedThreshold}).
              </p>
            </div>
          </div>
          <button
            type="button"
            data-testid="btn-start-auto-estimation"
            onClick={onStartAutoEstimation}
            className="px-4 py-2.5 rounded-xl bg-amber-500 text-slate-950 text-sm font-bold hover:bg-amber-400 transition-colors whitespace-nowrap"
          >
            Start Finale-Benadering nu
          </button>
        </section>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left/Center: Live Flow & Live Answer Override */}
        <div className="lg:col-span-8 space-y-5">
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-mono text-slate-500 tabular-nums">
                  {snapshot.isAutoEstimationActive
                    ? 'Automatische Finale-Benadering'
                    : `Vraag ${snapshot.currentQuestionIndex + 1} van ${snapshot.quiz.questions.length}`}{' '}
                  · Fase: <strong className="text-slate-900">{snapshot.phase}</strong>
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 mt-1">
                  {currentQuestion?.prompt}
                </h2>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={snapshot.currentQuestionIndex === 0 || snapshot.isAutoEstimationActive}
                  onClick={() => onStartQuestion(snapshot.currentQuestionIndex - 1)}
                  aria-label="Vorige vraag"
                  className="p-2.5 rounded-xl border border-slate-200 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                >
                  <SkipBack className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  disabled={
                    !snapshot.autoEstimationReady &&
                    snapshot.currentQuestionIndex >= snapshot.quiz.questions.length - 1
                  }
                  onClick={() => {
                    if (snapshot.autoEstimationReady) {
                      onStartAutoEstimation();
                    } else {
                      onStartQuestion(snapshot.currentQuestionIndex + 1);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap"
                >
                  <span>
                    {snapshot.autoEstimationReady ? 'Start Benadering' : 'Volgende vraag'}
                  </span>
                  <SkipForward className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {/* Question quick-jump + Preview toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {snapshot.quiz.questions.map((q, idx) => (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => onStartQuestion(idx)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold tabular-nums transition-colors ${
                      idx === snapshot.currentQuestionIndex &&
                      snapshot.phase !== 'LOBBY' &&
                      !snapshot.isAutoEstimationActive
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    Vraag {idx + 1}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={onStartAutoEstimation}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                    snapshot.isAutoEstimationActive
                      ? 'bg-amber-500 text-slate-950'
                      : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  Benadering
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {snapshot.phase !== 'LOBBY' && !snapshot.isAutoEstimationActive && (
                  <button
                    type="button"
                    data-testid="btn-reset-current-question"
                    onClick={() => onStartQuestion(snapshot.currentQuestionIndex)}
                    title="Wis alle antwoorden voor deze huidige vraag en begin de vraag opnieuw"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3 h-3" aria-hidden="true" />
                    <span>Reset vraag</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    setInspectQuestionIdx((prev) =>
                      prev === null ? snapshot.currentQuestionIndex : null
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{inspectQuestionIdx !== null ? 'Verberg spiekbrief' : 'Spiek volgende vraag'}</span>
                </button>
              </div>
            </div>

            {inspectedQuestion && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-mono text-slate-500">
                    Voorvertoning vraag {inspectQuestionIdx! + 1}
                  </span>
                  <div className="flex items-center gap-1">
                    {snapshot.quiz.questions.map((q, i) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => setInspectQuestionIdx(i)}
                        className={`px-2 py-0.5 rounded text-xs font-mono ${
                          i === inspectQuestionIdx
                            ? 'bg-slate-900 text-white'
                            : 'bg-white border border-slate-200 text-slate-600'
                        }`}
                      >
                        {i + 1}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="font-semibold text-sm text-slate-900">{inspectedQuestion.prompt}</p>
                {inspectedQuestion.questionType === 'choice' && (
                  <p className="text-xs text-slate-600">
                    Goed geprogrammeerd:{' '}
                    {inspectedQuestion.correctColors
                      .map((c) => PILLAR_COLOR_META[c].name)
                      .join(', ')}
                  </p>
                )}
                {inspectedQuestion.questionType === 'colormix' && inspectedQuestion.colorMix && (
                  <p className="text-xs text-slate-600">
                    Kleurmengen doel: {inspectedQuestion.colorMix.targetName} (
                    {inspectedQuestion.colorMix.targetHex})
                  </p>
                )}
                {inspectedQuestion.questionType === 'estimation' && inspectedQuestion.estimation && (
                  <p className="text-xs text-slate-600">
                    Benadering doel: {inspectedQuestion.estimation.targetNumber}{' '}
                    {inspectedQuestion.estimation.unit}
                  </p>
                )}
              </div>
            )}

            {/* Primary Presenter Action Sequence */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
              <button
                type="button"
                data-testid="btn-show-question"
                onClick={() =>
                  snapshot.phase === 'LOBBY' && !snapshot.isAutoEstimationActive
                    ? onStartQuestion(snapshot.currentQuestionIndex)
                    : onSetPhase('QUESTION')
                }
                className={`min-h-[56px] px-4 py-3 rounded-xl border text-left transition-colors flex flex-col justify-center ${
                  snapshot.phase === 'QUESTION'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white border-slate-200 text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span className="text-[11px] font-mono opacity-80">Stap 1</span>
                <span className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
                  <Play className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Toon vraag</span>
                </span>
              </button>

              <button
                type="button"
                data-testid="btn-show-circle-map"
                onClick={() => onSetPhase('MAP_CIRCLES')}
                className={`min-h-[56px] px-4 py-3 rounded-xl border text-left transition-colors flex flex-col justify-center ${
                  snapshot.phase === 'MAP_CIRCLES'
                    ? 'bg-blue-600 border-blue-600 text-white'
                    : 'bg-white border-slate-200 text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span className="text-[11px] font-mono opacity-80">Stap 2</span>
                <span className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
                  <CircleDot className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Kaart met rondjes</span>
                </span>
              </button>

              <button
                type="button"
                data-testid="btn-reveal-result"
                onClick={() => onSetPhase('REVEAL_RESULT')}
                className={`min-h-[56px] px-4 py-3 rounded-xl border text-left transition-colors flex flex-col justify-center ${
                  snapshot.phase === 'REVEAL_RESULT'
                    ? 'bg-emerald-600 border-emerald-600 text-white'
                    : 'bg-white border-slate-200 text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span className="text-[11px] font-mono opacity-80">Stap 3</span>
                <span className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Uitslag & afvallen</span>
                </span>
              </button>

              <button
                type="button"
                onClick={() => onSetPhase('PODIUM')}
                className={`min-h-[56px] px-4 py-3 rounded-xl border text-left transition-colors flex flex-col justify-center ${
                  snapshot.phase === 'PODIUM'
                    ? 'bg-amber-500 border-amber-500 text-slate-950'
                    : 'bg-white border-slate-200 text-slate-900 hover:bg-slate-50'
                }`}
              >
                <span className="text-[11px] font-mono opacity-80">Finale</span>
                <span className="text-sm font-bold flex items-center gap-1.5 mt-0.5">
                  <Trophy className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>Eindstand</span>
                </span>
              </button>
            </div>

            {/* Lock & Media Controls */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSetAnswersLocked(!snapshot.answersLocked)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                    snapshot.answersLocked
                      ? 'bg-amber-50 border-amber-300 text-amber-900'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {snapshot.answersLocked ? (
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                  ) : (
                    <Unlock className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {snapshot.answersLocked
                      ? 'Antwoorden vergrendeld (klik om te openen)'
                      : 'Antwoorden staan open (klik om te sluiten)'}
                  </span>
                </button>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {answeredCount} / {roundEligibleCount} geantwoord
                </span>
              </div>

              {currentQuestion?.media.url && (() => {
                const mediaTiming =
                  currentQuestion.media.timing ??
                  (currentQuestion.media.showAfterAnswer ? 'also_after' : 'question_only');
                const currentShown = Boolean(
                  snapshot.mediaPlayback.showDuringResults ?? mediaTiming !== 'question_only'
                );
                const canSpotlight =
                  snapshot.phase === 'REVEAL_RESULT' &&
                  (mediaTiming === 'after_reveal_only' || currentShown);

                return (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium text-slate-500 flex items-center gap-1 mr-1">
                    <Film className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Media op Beamer:</span>
                  </span>
                  {mediaTiming === 'after_reveal_only' ? (
                    <span
                      data-testid="regie-media-after-reveal-badge"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 text-xs font-semibold"
                    >
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {snapshot.phase === 'REVEAL_RESULT'
                          ? 'Nu zichtbaar (uitslag)'
                          : 'Verborgen tot uitslag (geen spoilers)'}
                      </span>
                    </span>
                  ) : (
                    <button
                      type="button"
                      data-testid="btn-toggle-media-results"
                      onClick={() => onToggleMediaDuringResults(!currentShown)}
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        currentShown
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Eye className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {currentShown
                          ? 'Zichtbaar bij uitslag (aan)'
                          : 'Toon ook bij rondjes/uitslag'}
                      </span>
                    </button>
                  )}
                  {canSpotlight && (
                    <button
                      type="button"
                      data-testid="btn-toggle-spotlight-media"
                      onClick={() =>
                        onToggleSpotlightMedia(!snapshot.mediaPlayback.spotlightMedia)
                      }
                      className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-semibold transition-colors ${
                        snapshot.mediaPlayback.spotlightMedia
                          ? 'bg-blue-600 border-blue-600 text-white'
                          : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <Maximize2 className="w-3 h-3" aria-hidden="true" />
                      <span>
                        {snapshot.mediaPlayback.spotlightMedia
                          ? 'Terug naar rondjes + video'
                          : 'Filmpje schermvullend'}
                      </span>
                    </button>
                  )}
                  {currentQuestion.media.type === 'video' && (
                    <>
                      <button
                        type="button"
                        onClick={() => onMediaControl('play')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                      >
                        <Play className="w-3 h-3" aria-hidden="true" />
                        <span>Speel</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onMediaControl('pause')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <Pause className="w-3 h-3" aria-hidden="true" />
                        <span>Pauze</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onMediaControl('restart')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        <RotateCcw className="w-3 h-3" aria-hidden="true" />
                        <span>Opnieuw</span>
                      </button>
                    </>
                  )}
                  {currentQuestion.media.type === 'youtube' && (
                    <button
                      type="button"
                      onClick={() => onMediaControl('restart')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>Herstart video</span>
                    </button>
                  )}
                </div>
                );
              })()}
            </div>

            {/* Optional Wildcard Comeback Controls */}
            <div
              data-testid="wildcard-controls"
              className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4"
            >
              <div className="min-w-0">
                <p className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-600" aria-hidden="true" />
                  <span>Wildcard / Terug-in-het-spel (optioneel)</span>
                </p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Actieve spelers blijven veilig; afvallers die deze ronde goed scoren komen terug.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  data-testid="btn-toggle-wildcard"
                  onClick={() => onToggleWildcardRound(!snapshot.wildcardActive)}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors whitespace-nowrap ${
                    snapshot.wildcardActive
                      ? 'bg-amber-400 border-amber-500 text-slate-950'
                      : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {snapshot.wildcardActive
                      ? 'Wildcard-ronde actief (zet uit)'
                      : 'Speel als Wildcard-ronde'}
                  </span>
                </button>

                <button
                  type="button"
                  data-testid="btn-wildcard-lottery"
                  disabled={eliminatedPlayers.length === 0}
                  onClick={() => onDrawWildcardLottery(1)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40 transition-colors whitespace-nowrap"
                >
                  <Dices className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Loot 1 afvaller terug</span>
                </button>
              </div>
            </div>
          </section>

          {/* LIVE OVERRIDE PANEL (Choice / ColorMix / Estimation) */}
          {currentQuestion && qType === 'choice' && (
            <section
              data-testid="live-override-panel"
              className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-slate-700" aria-hidden="true" />
                    <span>Live goed antwoord kiezen / aanpassen</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Geprogrammeerd:{' '}
                    <strong className="text-slate-800">
                      {currentQuestion.correctColors
                        .map((c) => PILLAR_COLOR_META[c].name)
                        .join(', ')}
                    </strong>
                    {isLiveOverridden ? ' · Nu live aangepast door presentator' : ' · Standaard actief'}
                  </p>
                </div>

                {isLiveOverridden && (
                  <button
                    type="button"
                    onClick={() => onOverrideCorrect(null)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Herstel naar geprogrammeerd</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                {currentQuestion.options.map((opt) => {
                  const meta = PILLAR_COLOR_META[opt.color];
                  const isActiveCorrect = effectiveSet.has(opt.color);
                  const count = breakdown[opt.color];
                  return (
                    <div
                      key={opt.color}
                      className={`rounded-xl border p-3.5 flex flex-col gap-2.5 transition-colors ${
                        isActiveCorrect
                          ? 'border-emerald-500 bg-emerald-50/50'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-6 h-6 rounded-md flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: meta.bgHex,
                              color: meta.lightText ? '#FFFFFF' : '#0F172A',
                            }}
                          >
                            <ColorShapeIcon color={opt.color} className="w-3.5 h-3.5" />
                          </span>
                          <span className="font-bold text-sm text-slate-900 truncate">
                            {meta.name}
                          </span>
                        </div>
                        <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                          {count}x
                        </span>
                      </div>

                      {opt.label && opt.label.toLowerCase() !== meta.name.toLowerCase() && (
                        <p className="text-xs text-slate-600 truncate">{opt.label}</p>
                      )}

                      <div className="flex items-center gap-1.5 mt-auto pt-1">
                        <button
                          type="button"
                          onClick={() => handleSetSingleLiveCorrect(opt.color)}
                          data-testid={`live-set-${opt.color}`}
                          className={`flex-1 py-1.5 px-2 rounded-lg text-xs font-semibold transition-colors ${
                            isActiveCorrect && effectiveSet.size === 1
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          {isActiveCorrect && effectiveSet.size === 1 ? 'Dit is goed' : 'Maak goed'}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleToggleLiveCorrectColor(opt.color)}
                          title="Ook goedkeuren naast een andere kleur"
                          className={`py-1.5 px-2 rounded-lg text-xs font-semibold border transition-colors ${
                            isActiveCorrect
                              ? 'border-emerald-600 text-emerald-700 bg-white'
                              : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          {isActiveCorrect ? '✓' : '+'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {currentQuestion && qType === 'colormix' && (
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Palette className="w-4 h-4 text-slate-700" aria-hidden="true" />
                  <span>Live kleurmeng-norm aanpassen</span>
                </h3>
                {(snapshot.liveTargetHex || snapshot.liveMinMatchPercent !== null) && (
                  <button
                    type="button"
                    onClick={() =>
                      onOverrideColorMix({ targetHex: null, minMatchPercent: null })
                    }
                    className="text-xs font-semibold text-slate-600 hover:underline"
                  >
                    Herstel naar standaard
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    aria-label="Live doelkleur aanpassen"
                    value={
                      snapshot.effectiveTargetHex ||
                      currentQuestion.colorMix?.targetHex ||
                      '#F47212'
                    }
                    onChange={(e) =>
                      onOverrideColorMix({ targetHex: e.target.value.toUpperCase() })
                    }
                    className="w-12 h-10 rounded-lg border border-slate-300 cursor-pointer"
                  />
                  <div>
                    <p className="text-xs font-semibold text-slate-700">Live doelkleur</p>
                    <p className="text-xs font-mono text-slate-500">
                      {snapshot.effectiveTargetHex || currentQuestion.colorMix?.targetHex}
                    </p>
                  </div>
                </div>

                <div>
                  <label htmlFor="live-mix-pct" className="block text-xs font-semibold text-slate-700 mb-1">
                    Minimaal vereiste overeenkomst: {snapshot.effectiveMinMatchPercent}%
                  </label>
                  <input
                    id="live-mix-pct"
                    type="range"
                    min={30}
                    max={95}
                    value={snapshot.effectiveMinMatchPercent}
                    onChange={(e) =>
                      onOverrideColorMix({ minMatchPercent: Number(e.target.value) })
                    }
                    className="w-full accent-blue-600"
                  />
                </div>
              </div>
            </section>
          )}

          {currentQuestion && qType === 'estimation' && (
            <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-lg font-bold text-slate-900 flex items-center gap-2">
                  <Ruler className="w-4 h-4 text-slate-700" aria-hidden="true" />
                  <span>Live doelgetal aanpassen (Benadering)</span>
                </h3>
                {snapshot.liveTargetNumber !== null && (
                  <button
                    type="button"
                    onClick={() => onOverrideTargetNumber(null)}
                    className="text-xs font-semibold text-slate-600 hover:underline"
                  >
                    Herstel naar {currentQuestion.estimation?.targetNumber}
                  </button>
                )}
              </div>

              <div className="flex items-center gap-3 max-w-sm">
                <input
                  type="number"
                  step="any"
                  aria-label="Live doelgetal"
                  value={
                    snapshot.effectiveTargetNumber ??
                    currentQuestion.estimation?.targetNumber ??
                    0
                  }
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val)) onOverrideTargetNumber(val);
                  }}
                  className="w-40 px-3 py-2 rounded-lg border border-slate-300 font-mono text-base font-bold"
                />
                {currentQuestion.estimation?.unit && (
                  <span className="text-sm font-semibold text-slate-600">
                    {currentQuestion.estimation.unit}
                  </span>
                )}
              </div>
            </section>
          )}

          {/* Live Stage Preview */}
          <section className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-slate-900">
                Voorvertoning rondjeskaart (zoals op de Beamer)
              </h3>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {snapshot.players.length} spelers totaal
              </span>
            </div>
            <CircleMapStage
              players={snapshot.players}
              phase={snapshot.phase === 'QUESTION' ? 'MAP_CIRCLES' : snapshot.phase}
              questionType={qType}
              effectiveCorrectColors={snapshot.effectiveCorrectColors}
              compact
            />
          </section>
        </div>

        {/* Right column: Classroom Players & Eliminations */}
        <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <h3 className="font-display text-lg font-bold text-slate-900">
                  Deelnemers ({snapshot.players.length})
                </h3>
              </div>
              <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                {activePlayers.length} over · {eliminatedPlayers.length} afgevallen ·{' '}
                {connectionStatus === 'connected' ? 'Live' : 'Verbinden...'}
              </p>
            </div>
            {eliminatedPlayers.length > 0 && (
              <button
                type="button"
                onClick={onReviveAll}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700 transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Iedereen terug</span>
              </button>
            )}
          </div>

          {snapshot.players.length === 0 ? (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-5 text-center text-sm text-slate-600">
              Nog geen leerlingen in deze groep. Laat ze code{' '}
              <strong className="font-mono text-slate-900">{snapshot.roomCode}</strong> invullen.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto pr-1">
              {snapshot.players.map((p) => {
                const picks =
                  p.selectedColors && p.selectedColors.length > 0
                    ? p.selectedColors
                    : p.currentAnswer
                      ? [p.currentAnswer]
                      : [];
                const ansMeta = picks[0] ? PILLAR_COLOR_META[picks[0]] : null;
                const dotColor = p.eliminated
                  ? '#CBD5E1'
                  : qType === 'colormix' && p.mixedHex
                    ? p.mixedHex
                    : ansMeta
                      ? ansMeta.bgHex
                      : '#E2E8F0';

                let statusLabel = 'Nog geen keuze';
                if (p.eliminated) {
                  statusLabel =
                    qType === 'colormix' && p.lastMatchScore !== null
                      ? `Afgevallen (${p.lastMatchScore}%)`
                      : qType === 'estimation' && p.estimateValue !== null
                        ? `Afgevallen (${p.estimateValue})`
                        : 'Afgevallen';
                } else if (qType === 'colormix') {
                  statusLabel = p.mixedHex
                    ? `Mengsel: ${p.mixedHex}${p.lastMatchScore !== null ? ` (${p.lastMatchScore}%)` : ''}`
                    : 'Aan het mengen...';
                } else if (qType === 'estimation') {
                  statusLabel =
                    p.estimateValue !== null
                      ? `Schatting: ${p.estimateValue}`
                      : 'Nog geen schatting';
                } else if (picks.length > 0) {
                  statusLabel = `Paaltje: ${picks.map((c) => PILLAR_COLOR_META[c].name).join(' + ')}`;
                }

                return (
                  <li key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-black/15"
                        style={{ backgroundColor: dotColor }}
                        aria-hidden="true"
                      />
                      <div className="min-w-0">
                        <p
                          className={`text-sm font-semibold truncate ${
                            p.eliminated ? 'text-slate-400 line-through' : 'text-slate-900'
                          }`}
                        >
                          {p.name}
                        </p>
                        <p className="text-xs text-slate-500">{statusLabel}</p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => onTogglePlayerEliminated(p.id, !p.eliminated)}
                      aria-label={
                        p.eliminated ? `Zet ${p.name} terug in het spel` : `Laat ${p.name} afvallen`
                      }
                      className={`p-2 rounded-lg border text-xs font-semibold transition-colors shrink-0 ${
                        p.eliminated
                          ? 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          : 'border-slate-200 text-slate-500 hover:text-rose-600 hover:bg-rose-50'
                      }`}
                    >
                      {p.eliminated ? (
                        <UserCheck className="w-4 h-4" aria-hidden="true" />
                      ) : (
                        <UserX className="w-4 h-4" aria-hidden="true" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </aside>
      </div>
    </div>
  );
}
