import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Lock, Palette, RotateCcw, Ruler, Sparkles, Trophy, XCircle } from 'lucide-react';
import { isColorLight, mixPaintColors, mixRgbColors } from '../shared/colorMix';
import { PILLAR_COLOR_META, type PillarColorId, type PlayerState, type RoomSnapshot } from '../shared/types';
import { ColorShapeIcon } from './ColorShapeIcon';

interface PlayerPillarViewProps {
  snapshot: RoomSnapshot;
  player: PlayerState;
  connectionStatus: 'connecting' | 'connected' | 'disconnected';
  onAnswer: (color: PillarColorId) => void;
  onColorMix?: (hex: string) => void;
  onEstimate?: (value: number) => void;
  onLeave: () => void;
  isPreview?: boolean;
}

export function PlayerPillarView({
  snapshot,
  player,
  connectionStatus,
  onAnswer,
  onColorMix,
  onEstimate,
  onLeave,
  isPreview = false,
}: PlayerPillarViewProps) {
  const question = snapshot.quiz.questions[snapshot.currentQuestionIndex];
  const qType = question?.questionType || 'choice';

  // Local state for Color Mix sliders
  const [paintMix, setPaintMix] = useState({ red: 50, yellow: 0, blue: 50, white: 0, black: 0 });
  const [rgbMix, setRgbMix] = useState({ r: 37, g: 99, b: 235 });
  const [estimateInput, setEstimateInput] = useState('');
  const lastMixSentRef = useRef<number>(0);
  const lastQuestionIdRef = useRef<string>('');

  // Reset local input when moving to a new question
  useEffect(() => {
    if (question && question.id !== lastQuestionIdRef.current) {
      lastQuestionIdRef.current = question.id;
      setEstimateInput(player.estimateValue !== null ? String(player.estimateValue) : '');
    }
  }, [question, player.estimateValue]);

  const isLobby = snapshot.phase === 'LOBBY';
  const isReveal = snapshot.phase === 'REVEAL_RESULT';
  const isPodium = snapshot.phase === 'PODIUM';
  const isMapCircles = snapshot.phase === 'MAP_CIRCLES';
  const isWildcardOpportunity = player.eliminated && snapshot.wildcardActive && !isLobby && !isPodium;
  const isEliminated = player.eliminated && !isWildcardOpportunity;
  const canVote =
    !isEliminated &&
    !snapshot.answersLocked &&
    (snapshot.phase === 'QUESTION' || snapshot.phase === 'MAP_CIRCLES');

  const containerHeight = isPreview ? 'min-h-[540px] rounded-2xl' : 'min-h-screen';

  const emitColorMix = (hex: string) => {
    if (!canVote || !onColorMix) return;
    const now = Date.now();
    if (now - lastMixSentRef.current > 260) {
      lastMixSentRef.current = now;
      onColorMix(hex);
    }
  };

  // Eliminated state: extinguished dark pillar
  if (isEliminated) {
    return (
      <div
        data-testid="player-pillar-eliminated"
        className={`${containerHeight} flex flex-col justify-between bg-[#0B0F19] text-slate-100 p-5 sm:p-8`}
      >
        <header className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
          <div className="min-w-0">
            <p className="text-xs font-mono text-slate-400 tabular-nums">
              Kamer {snapshot.roomCode} · {player.name}
            </p>
            <h1 className="text-lg font-semibold truncate text-slate-200">{snapshot.quiz.title}</h1>
          </div>
          {!isPreview && (
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-700 text-sm font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Verlaten
            </button>
          )}
        </header>

        <main className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto py-8">
          <div className="w-24 h-44 rounded-full bg-slate-900 border-2 border-slate-800 flex items-center justify-center mb-6 shadow-inner">
            <XCircle className="w-12 h-12 text-rose-500" aria-hidden="true" />
          </div>
          <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-white">
            Afgevallen
          </h2>
          <p className="text-slate-300 mt-3 text-base leading-relaxed">
            Jouw paaltje is gedoofd. Je kijkt deze ronde mee vanaf de zijlijn totdat de presentator
            een nieuwe ronde start.
          </p>
          {player.eliminatedAtQuestion !== null && (
            <p className="mt-4 text-sm text-slate-400 font-mono tabular-nums">
              Uitgeschakeld bij vraag {player.eliminatedAtQuestion + 1}
            </p>
          )}
        </main>

        <footer className="text-center text-xs text-slate-500">
          {connectionStatus === 'connected' ? 'Verbonden met lokaal' : 'Opnieuw verbinden...'}
        </footer>
      </div>
    );
  }

  // Winner / Podium state
  if (isPodium) {
    return (
      <div
        data-testid="player-pillar-winner"
        className={`${containerHeight} flex flex-col justify-between bg-emerald-600 text-white p-5 sm:p-8`}
      >
        <header className="flex items-center justify-between gap-4 border-b border-white/20 pb-4">
          <p className="text-sm font-mono tabular-nums">
            {snapshot.roomCode} · {player.name}
          </p>
          {!isPreview && (
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[44px] px-4 py-2 rounded-lg bg-black/20 text-sm font-medium hover:bg-black/30 transition-colors whitespace-nowrap shrink-0"
            >
              Verlaten
            </button>
          )}
        </header>

        <main className="flex-1 flex flex-col items-center justify-center text-center max-w-md mx-auto">
          <Trophy className="w-16 h-16 text-amber-300 mb-5" aria-hidden="true" />
          <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight">
            Overeind gebleven!
          </h1>
          <p className="mt-3 text-lg text-emerald-50">
            Gefeliciteerd {player.name}, jouw lichtpaaltje brandt tot het einde van de quiz.
          </p>
        </main>

        <footer className="text-center text-sm text-emerald-100">
          Kijk op het grote scherm voor de eindstand.
        </footer>
      </div>
    );
  }

  // COLOR MIX PILLAR VIEW
  if (qType === 'colormix' && !isLobby && question) {
    const system = question.colorMix?.system || 'paint';
    const currentHex =
      player.mixedHex ||
      (system === 'rgb' ? mixRgbColors(rgbMix) : mixPaintColors(paintMix));
    const light = isColorLight(currentHex);
    const textClass = light ? 'text-slate-950' : 'text-white';
    const panelClass = light
      ? 'bg-white/80 border-slate-900/15 text-slate-950'
      : 'bg-slate-950/65 border-white/20 text-white';

    return (
      <div
        data-testid="player-pillar-colormix"
        data-mixed-hex={currentHex}
        style={{ backgroundColor: currentHex }}
        className={`${containerHeight} flex flex-col justify-between p-5 sm:p-7 transition-colors duration-150 ${textClass}`}
      >
        <header className="flex items-center justify-between gap-4 border-b border-current/20 pb-3">
          <div className="min-w-0">
            <p className="text-xs font-mono opacity-80 tabular-nums">
              Kamer {snapshot.roomCode} · {player.name} · Kleurmengen
            </p>
            <p className="text-sm font-bold truncate">{question.prompt}</p>
          </div>
          {!isPreview && (
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[40px] px-3 py-1.5 rounded-lg border border-current/30 text-xs font-semibold hover:bg-black/10 whitespace-nowrap shrink-0"
            >
              Verlaten
            </button>
          )}
        </header>

        <main className="flex-1 flex flex-col items-center justify-center py-4 gap-5 max-w-md w-full mx-auto">
          {isWildcardOpportunity && (
            <div
              data-testid="player-wildcard-banner"
              className="w-full rounded-xl bg-amber-400 text-slate-950 px-4 py-2.5 text-xs font-bold flex items-center justify-center gap-2 shadow"
            >
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Wildcard-kans! Meng goed en kom terug in het spel</span>
            </div>
          )}
          <div className={`w-full rounded-2xl border backdrop-blur-md p-5 space-y-4 ${panelClass}`}>
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Palette className="w-5 h-5" aria-hidden="true" />
                <span className="font-display text-lg font-bold">
                  {question.colorMix?.targetName
                    ? `Doel: ${question.colorMix.targetName}`
                    : 'Meng de doelkleur'}
                </span>
              </div>
              <span className="font-mono text-xs font-bold px-2.5 py-1 rounded-md bg-black/15">
                {currentHex}
              </span>
            </div>

            {!canVote ? (
              <div className="py-3 text-center space-y-1">
                <p className="text-sm font-semibold flex items-center justify-center gap-2">
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Kleurmengsel vastgelegd</span>
                </p>
                {isReveal && player.lastMatchScore !== null && (
                  <p className="text-xl font-bold font-mono">
                    Score: {player.lastMatchScore}% match
                  </p>
                )}
              </div>
            ) : system === 'paint' ? (
              <div className="space-y-3">
                {(
                  [
                    { key: 'red', label: 'Rood', accent: '#E11D48' },
                    { key: 'yellow', label: 'Geel', accent: '#EAB308' },
                    { key: 'blue', label: 'Blauw', accent: '#2563EB' },
                    { key: 'white', label: 'Wit', accent: '#E2E8F0' },
                    { key: 'black', label: 'Zwart', accent: '#1E293B' },
                  ] as const
                ).map((slider) => (
                  <div key={slider.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-full inline-block border border-black/20"
                          style={{ backgroundColor: slider.accent }}
                        />
                        {slider.label}
                      </span>
                      <span className="font-mono tabular-nums">{paintMix[slider.key]}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      value={paintMix[slider.key]}
                      aria-label={`Meng ${slider.label}`}
                      onChange={(e) => {
                        const next = { ...paintMix, [slider.key]: Number(e.target.value) };
                        setPaintMix(next);
                        emitColorMix(mixPaintColors(next));
                      }}
                      className="w-full accent-slate-900 cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div className="space-y-3">
                {(
                  [
                    { key: 'r', label: 'Rood (R)', accent: '#E11D48' },
                    { key: 'g', label: 'Groen (G)', accent: '#16A34A' },
                    { key: 'b', label: 'Blauw (B)', accent: '#2563EB' },
                  ] as const
                ).map((slider) => (
                  <div key={slider.key} className="space-y-1">
                    <div className="flex items-center justify-between text-xs font-semibold">
                      <span className="flex items-center gap-2">
                        <span
                          className="w-3 h-3 rounded-full inline-block"
                          style={{ backgroundColor: slider.accent }}
                        />
                        {slider.label}
                      </span>
                      <span className="font-mono tabular-nums">{rgbMix[slider.key]}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={255}
                      value={rgbMix[slider.key]}
                      aria-label={`Meng ${slider.label}`}
                      onChange={(e) => {
                        const next = { ...rgbMix, [slider.key]: Number(e.target.value) };
                        setRgbMix(next);
                        emitColorMix(mixRgbColors(next));
                      }}
                      className="w-full accent-slate-900 cursor-pointer"
                    />
                  </div>
                ))}
              </div>
            )}

            {canVote && (
              <button
                type="button"
                onClick={() => onColorMix?.(currentHex)}
                className="w-full min-h-[44px] rounded-xl bg-slate-900 text-white text-sm font-bold hover:bg-slate-800 transition-colors"
              >
                Kleur doorsturen naar paaltje
              </button>
            )}
          </div>
        </main>

        <footer className="text-center text-xs opacity-80">
          Je hele scherm kleurt mee met jouw mengsel
        </footer>
      </div>
    );
  }

  // ESTIMATION (DE BENADERING) PILLAR VIEW
  if (qType === 'estimation' && !isLobby && question) {
    const unit = question.estimation?.unit || '';
    const submittedVal = player.estimateValue;

    const handleEstimateSubmit = (e: FormEvent) => {
      e.preventDefault();
      if (!canVote || !onEstimate) return;
      const parsed = Number(estimateInput.replace(',', '.'));
      if (!Number.isFinite(parsed)) return;
      onEstimate(parsed);
    };

    return (
      <div
        data-testid="player-pillar-estimation"
        className={`${containerHeight} flex flex-col justify-between ${
          submittedVal !== null ? 'bg-blue-700 text-white' : 'bg-[#0F172A] text-white'
        } p-5 sm:p-8 transition-colors`}
      >
        <header className="flex items-center justify-between gap-4 border-b border-white/20 pb-4">
          <div className="min-w-0">
            <p className="text-xs font-mono opacity-80 tabular-nums">
              Kamer {snapshot.roomCode} · {player.name} · Benadering
            </p>
            <p className="text-sm font-semibold truncate">{snapshot.quiz.title}</p>
          </div>
          {!isPreview && (
            <button
              type="button"
              onClick={onLeave}
              className="min-h-[44px] px-3 py-2 rounded-lg border border-white/25 text-xs font-semibold hover:bg-black/15 whitespace-nowrap shrink-0"
            >
              Verlaten
            </button>
          )}
        </header>

        <main className="flex-1 flex flex-col items-center justify-center max-w-md w-full mx-auto py-6 text-center gap-5">
          {isWildcardOpportunity && (
            <div
              data-testid="player-wildcard-banner"
              className="w-full rounded-xl bg-amber-400 text-slate-950 px-4 py-2.5 text-xs font-bold flex items-center justify-center gap-2 shadow"
            >
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>Wildcard-kans! Schat goed en kom terug in het spel</span>
            </div>
          )}
          <Ruler className="w-10 h-10 text-amber-300" aria-hidden="true" />
          <h2 className="font-display text-2xl sm:text-3xl font-bold leading-snug text-balance">
            {question.prompt}
          </h2>

          {submittedVal !== null && (
            <div className="rounded-2xl bg-black/25 border border-white/25 px-6 py-4 w-full">
              <p className="text-xs font-mono opacity-80">Jouw ingestuurde schatting</p>
              <p className="font-mono text-4xl font-bold mt-1 tabular-nums">
                {submittedVal}
                {unit ? ` ${unit}` : ''}
              </p>
              {isReveal && (
                <p className="text-sm text-emerald-300 font-semibold mt-2">
                  Dichtstbijzijnde schatting blijft in het spel!
                </p>
              )}
            </div>
          )}

          {canVote ? (
            <form onSubmit={handleEstimateSubmit} className="w-full space-y-3">
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  step="any"
                  inputMode="decimal"
                  value={estimateInput}
                  onChange={(e) => setEstimateInput(e.target.value)}
                  placeholder="Typ een getal..."
                  aria-label="Jouw schatting"
                  className="flex-1 px-4 py-3.5 rounded-xl bg-white text-slate-900 font-mono text-2xl font-bold text-center focus:outline-none focus:ring-2 focus:ring-amber-300"
                />
                {unit && <span className="text-lg font-bold">{unit}</span>}
              </div>
              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-amber-400 text-slate-950 font-bold text-base hover:bg-amber-300 transition-colors"
              >
                {submittedVal !== null ? 'Schatting bijwerken' : 'Schatting insturen'}
              </button>
            </form>
          ) : (
            <p className="text-sm flex items-center gap-2 opacity-85">
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>Antwoorden zijn vergrendeld — kijk naar de kaart op het scherm</span>
            </p>
          )}
        </main>

        <footer className="text-center text-xs opacity-75">
          {connectionStatus === 'connected' ? 'Live gesynchroniseerd' : 'Opnieuw verbinden...'}
        </footer>
      </div>
    );
  }

  // CHOICE PILLAR VIEW (Single or Multi-Color)
  const selectedColors =
    player.selectedColors && player.selectedColors.length > 0
      ? player.selectedColors
      : player.currentAnswer
        ? [player.currentAnswer]
        : [];
  const chosenColor = selectedColors[0] ?? null;
  const chosenMeta = chosenColor ? PILLAR_COLOR_META[chosenColor] : null;
  const chosenOption = question?.options.find((o) => o.color === chosenColor);

  if (chosenMeta && !isLobby) {
    const isMulti = selectedColors.length > 1;
    const textClass = isMulti ? 'text-white' : chosenMeta.lightText ? 'text-white' : 'text-slate-950';
    const subtleTextClass = isMulti
      ? 'text-white/85'
      : chosenMeta.lightText
        ? 'text-white/85'
        : 'text-slate-900/80';
    const borderClass = isMulti
      ? 'border-white/25'
      : chosenMeta.lightText
        ? 'border-white/25'
        : 'border-slate-950/20';
    const isCorrectOnReveal = isReveal && !isEliminated;

    const multiGradient = isMulti
      ? `linear-gradient(90deg, ${selectedColors
          .map((c, i) => {
            const start = Math.round((i / selectedColors.length) * 100);
            const end = Math.round(((i + 1) / selectedColors.length) * 100);
            const hex = PILLAR_COLOR_META[c].bgHex;
            return `${hex} ${start}%, ${hex} ${end}%`;
          })
          .join(', ')})`
      : undefined;

    return (
      <div
        data-testid="player-pillar-lit"
        data-pillar-color={selectedColors.join(',')}
        style={isMulti ? { backgroundImage: multiGradient } : { backgroundColor: chosenMeta.bgHex }}
        className={`${containerHeight} flex flex-col justify-between p-5 sm:p-8 transition-colors duration-200 ${textClass}`}
      >
        <header className={`flex items-center justify-between gap-4 border-b pb-4 ${borderClass}`}>
          <div className="min-w-0">
            <p className={`text-xs font-mono tabular-nums ${subtleTextClass}`}>
              Kamer {snapshot.roomCode} · {player.name} · Vraag {snapshot.currentQuestionIndex + 1}
            </p>
            <p className="text-sm font-semibold truncate">{snapshot.quiz.title}</p>
          </div>
          {!isPreview && (
            <button
              type="button"
              onClick={onLeave}
              className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${borderClass} hover:bg-black/10`}
            >
              Verlaten
            </button>
          )}
        </header>

        <main className="flex-1 flex flex-col items-center justify-center text-center py-6">
          <div
            className={`rounded-3xl px-7 py-6 max-w-md w-full ${
              isMulti ? 'bg-slate-950/65 backdrop-blur-md' : ''
            }`}
          >
            {!isMulti && (
              <div
                className={`w-24 h-24 sm:w-32 sm:h-32 mx-auto rounded-3xl flex items-center justify-center border-4 mb-5 shadow-xl ${
                  chosenMeta.lightText
                    ? 'bg-white/15 border-white/60'
                    : 'bg-slate-950/10 border-slate-950/40'
                }`}
              >
                <ColorShapeIcon color={chosenMeta.id} className="w-12 h-12 sm:w-14 sm:h-14" />
              </div>
            )}

            <p className={`text-sm font-semibold tracking-wide ${subtleTextClass}`}>
              Jouw paaltje staat op
            </p>
            <h1 className="font-display text-3xl sm:text-5xl font-extrabold tracking-tight mt-1">
              {selectedColors.map((c) => PILLAR_COLOR_META[c].name).join(' + ')}
            </h1>
            {!isMulti &&
              chosenOption?.label &&
              chosenOption.label.toLowerCase() !== chosenMeta.name.toLowerCase() && (
                <p className="text-xl font-semibold mt-2">{chosenOption.label}</p>
              )}

            <div className="mt-5 flex items-center justify-center gap-2 text-sm font-medium">
              {isWildcardOpportunity && !isReveal ? (
                <>
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                  <span>Wildcard-kans! Goed antwoord brengt je terug in het spel</span>
                </>
              ) : isReveal && player.revivedByWildcard && !player.eliminated ? (
                <>
                  <Sparkles className="w-5 h-5" aria-hidden="true" />
                  <span>Terug in het spel via Wildcard!</span>
                </>
              ) : isReveal && isCorrectOnReveal ? (
                <>
                  <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                  <span>Goed antwoord! Je blijft in het spel.</span>
                </>
              ) : snapshot.answersLocked || isMapCircles ? (
                <>
                  <Lock className="w-4 h-4" aria-hidden="true" />
                  <span>Antwoord vastgelegd — kijk naar de rondjeskaart</span>
                </>
              ) : (
                <>
                  <RotateCcw className="w-4 h-4" aria-hidden="true" />
                  <span>
                    {question?.selectionRule !== 'single'
                      ? 'Tik onderaan om meer kleuren aan of uit te zetten'
                      : 'Je kunt hieronder nog wisselen tot de presentator sluit'}
                  </span>
                </>
              )}
            </div>
          </div>
        </main>

        {canVote && question ? (
          <section aria-label="Kies kleuren" className="max-w-2xl w-full mx-auto">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {question.options.map((opt) => {
                const meta = PILLAR_COLOR_META[opt.color];
                const isSelected = selectedColors.includes(opt.color);
                return (
                  <button
                    key={opt.color}
                    type="button"
                    onClick={() => onAnswer(opt.color)}
                    style={{ backgroundColor: meta.bgHex }}
                    className={`min-h-[50px] px-3 py-2 rounded-xl border-2 flex items-center justify-center gap-2 font-semibold text-sm transition-transform active:scale-[0.98] ${
                      meta.lightText ? 'text-white' : 'text-slate-950'
                    } ${
                      isSelected
                        ? 'border-white ring-2 ring-black/40'
                        : 'border-black/20 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <ColorShapeIcon color={opt.color} className="w-4 h-4 shrink-0" />
                    <span className="truncate">{meta.name}</span>
                  </button>
                );
              })}
            </div>
          </section>
        ) : (
          <footer className={`text-center text-xs ${subtleTextClass}`}>
            {connectionStatus === 'connected' ? 'Live gesynchroniseerd' : 'Opnieuw verbinden...'}
          </footer>
        )}
      </div>
    );
  }

  // Lobby or active Choice Question waiting for first tap
  return (
    <div
      data-testid="player-pillar-waiting"
      className={`${containerHeight} flex flex-col justify-between bg-[#0F172A] text-white p-5 sm:p-8`}
    >
      <header className="flex items-center justify-between gap-4 border-b border-slate-800 pb-4">
        <div className="min-w-0">
          <p className="text-xs font-mono text-slate-400 tabular-nums">
            Kamer {snapshot.roomCode} · {player.name}
          </p>
          <h1 className="text-base sm:text-lg font-semibold truncate">{snapshot.quiz.title}</h1>
        </div>
        {!isPreview && (
          <button
            type="button"
            onClick={onLeave}
            className="min-h-[44px] px-4 py-2 rounded-lg border border-slate-700 text-sm font-medium text-slate-300 hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Verlaten
          </button>
        )}
      </header>

      <main className="flex-1 flex flex-col justify-center max-w-2xl w-full mx-auto py-6">
        {isLobby || !question ? (
          <div className="text-center py-10">
            <div className="w-20 h-36 mx-auto rounded-full bg-slate-800 border-2 border-slate-600 flex items-center justify-center mb-6">
              <div className="w-8 h-8 rounded-full bg-amber-400/90" />
            </div>
            <h2 className="font-display text-3xl sm:text-4xl font-bold tracking-tight">
              Je doet mee, {player.name}!
            </h2>
            <p className="text-slate-300 mt-3 text-base max-w-md mx-auto">
              Zodra de presentator vraag 1 start, verschijnen hier de kleuren voor jouw paaltje.
            </p>
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {isWildcardOpportunity && (
              <div
                data-testid="player-wildcard-banner"
                className="rounded-xl bg-amber-400 text-slate-950 px-4 py-2.5 text-sm font-bold flex items-center justify-center gap-2 shadow"
              >
                <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Wildcard-kans! Kies het goede antwoord om terug te komen</span>
              </div>
            )}
            {player.revivedByWildcard && !player.eliminated && (
              <div
                data-testid="player-revived-badge"
                className="rounded-xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 px-4 py-2 text-xs font-bold flex items-center justify-center gap-2"
              >
                <Sparkles className="w-4 h-4 text-amber-300 shrink-0" aria-hidden="true" />
                <span>Terug in het spel via Wildcard!</span>
              </div>
            )}
            <div className="text-center">
              <p className="text-xs font-mono text-slate-400 tabular-nums">
                Vraag {snapshot.currentQuestionIndex + 1} van {snapshot.quiz.questions.length}
                {question.selectionRule !== 'single' ? ' · Meerdere keuzes mogelijk' : ''}
              </p>
              <h2 className="font-display text-2xl sm:text-3xl font-bold mt-1 leading-snug text-balance">
                {question.prompt}
              </h2>
              {snapshot.answersLocked && (
                <p className="mt-2 text-sm text-amber-300 font-medium">
                  De antwoorden voor deze vraag zijn gesloten.
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              {question.options.map((opt) => {
                const meta = PILLAR_COLOR_META[opt.color];
                return (
                  <button
                    key={opt.color}
                    type="button"
                    disabled={!canVote}
                    onClick={() => onAnswer(opt.color)}
                    style={{ backgroundColor: meta.bgHex }}
                    className={`min-h-[88px] sm:min-h-[108px] p-4 rounded-2xl border-2 border-white/20 flex items-center gap-4 text-left transition-transform active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed shadow-lg ${
                      meta.lightText ? 'text-white' : 'text-slate-950'
                    }`}
                  >
                    <div
                      className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                        meta.lightText ? 'bg-black/20' : 'bg-black/10'
                      }`}
                    >
                      <ColorShapeIcon color={opt.color} className="w-6 h-6" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-mono font-bold opacity-80">
                        {meta.letter} · {meta.name}
                      </p>
                      <p className="text-lg sm:text-xl font-bold leading-tight line-clamp-2 mt-0.5">
                        {opt.label || meta.name}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </main>

      <footer className="text-center text-xs text-slate-400">
        {connectionStatus === 'connected'
          ? 'Tik op een kleur om jouw paaltje aan te zetten'
          : 'Verbinding herstellen...'}
      </footer>
    </div>
  );
}
