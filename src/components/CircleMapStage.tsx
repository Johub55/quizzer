import { useMemo } from 'react';
import { isColorLight } from '../shared/colorMix';
import { computeCircleMapLayout } from '../shared/quizLogic';
import {
  PILLAR_COLOR_META,
  type PillarColorId,
  type PlayerState,
  type QuestionType,
  type RoomPhase,
} from '../shared/types';

interface CircleMapStageProps {
  players: readonly PlayerState[];
  phase: RoomPhase;
  questionType?: QuestionType;
  effectiveCorrectColors: readonly PillarColorId[];
  compact?: boolean;
}

export function CircleMapStage({
  players,
  phase,
  questionType = 'choice',
  effectiveCorrectColors,
  compact = false,
}: CircleMapStageProps) {
  const includePreviouslyEliminated = phase === 'LOBBY' || phase === 'PODIUM';

  const nodes = useMemo(
    () =>
      computeCircleMapLayout(players, {
        width: 1000,
        height: 540,
        includePreviouslyEliminated,
      }),
    [players, includePreviouslyEliminated]
  );

  const correctSet = useMemo(
    () => new Set<PillarColorId>(effectiveCorrectColors),
    [effectiveCorrectColors]
  );

  if (nodes.length === 0) {
    return (
      <div
        data-testid="circle-map-empty"
        className="flex flex-col items-center justify-center w-full h-full min-h-[320px] rounded-2xl border border-slate-800 bg-slate-900/50 text-slate-400 p-8 text-center"
      >
        <p className="text-lg font-medium text-slate-300">Nog geen actieve spelers op de kaart</p>
        <p className="text-sm text-slate-400 mt-1">
          Zodra deelnemers de groepscode invoeren, verschijnen hun rondjes hier.
        </p>
      </div>
    );
  }

  return (
    <div
      data-testid="circle-map-stage"
      className={`relative w-full overflow-hidden rounded-2xl border border-slate-800 bg-[#0F172A] ${
        compact ? 'aspect-[16/9]' : 'h-full min-h-[380px]'
      }`}
    >
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'radial-gradient(ellipse at 50% 48%, rgba(51, 65, 85, 0.35) 0%, rgba(15, 23, 42, 0.92) 72%)',
        }}
      />

      <svg
        viewBox="0 0 1000 540"
        className="relative z-10 w-full h-full select-none"
        role="img"
        aria-label={`Kaart met ${nodes.length} speler-rondjes`}
      >
        <defs>
          {nodes.map((node) => (
            <clipPath key={`clip-${node.playerId}`} id={`circle-clip-${node.playerId}`}>
              <circle cx={0} cy={0} r={node.radius} />
            </clipPath>
          ))}
        </defs>

        {nodes.map((node) => {
          const isReveal = phase === 'REVEAL_RESULT';
          const isLobby = phase === 'LOBBY';
          const isPodium = phase === 'PODIUM';

          const isColorMix = questionType === 'colormix';
          const isEstimation = questionType === 'estimation';

          const picks = node.selectedColors.length > 0
            ? node.selectedColors
            : node.color
              ? [node.color]
              : [];

          const primaryColor = picks[0] ?? null;
          const colorMeta = primaryColor ? PILLAR_COLOR_META[primaryColor] : null;
          const isSurvivorOnReveal = isReveal && !node.eliminated;

          let fill = '#334155';
          let stroke = '#64748B';
          let strokeWidth = 2;
          let opacity = 1;
          let scale = 1;
          let textColor = '#F8FAFC';

          if (isLobby) {
            fill = '#1E293B';
            stroke = '#94A3B8';
            strokeWidth = 2.5;
          } else if (isPodium) {
            if (node.eliminated) {
              fill = '#1E293B';
              stroke = '#334155';
              opacity = 0.25;
              scale = 0.78;
              textColor = '#64748B';
            } else {
              fill = '#16A34A';
              stroke = '#FEF08A';
              strokeWidth = 4;
              textColor = '#FFFFFF';
            }
          } else if (isColorMix) {
            if (node.mixedHex) {
              fill = node.mixedHex;
              stroke = isReveal
                ? isSurvivorOnReveal
                  ? '#FFFFFF'
                  : '#475569'
                : '#E2E8F0';
              strokeWidth = isSurvivorOnReveal ? 4 : 2.5;
              textColor = isColorLight(node.mixedHex) ? '#0F172A' : '#FFFFFF';
            } else {
              fill = '#1E293B';
              stroke = '#475569';
              opacity = 0.6;
            }
            if (isReveal && node.eliminated) {
              opacity = 0.32;
              scale = 0.76;
            } else if (isReveal && isSurvivorOnReveal) {
              scale = 1.08;
            }
          } else if (isEstimation) {
            const hasGuess = node.estimateValue !== null;
            if (isReveal) {
              if (isSurvivorOnReveal) {
                fill = '#16A34A';
                stroke = '#FEF08A';
                strokeWidth = 4;
                scale = 1.1;
                textColor = '#FFFFFF';
              } else {
                fill = '#1E293B';
                stroke = '#475569';
                opacity = 0.3;
                scale = 0.76;
                textColor = '#94A3B8';
              }
            } else {
              fill = hasGuess ? '#2563EB' : '#1E293B';
              stroke = hasGuess ? '#93C5FD' : '#475569';
              strokeWidth = hasGuess ? 3 : 2;
              opacity = hasGuess ? 1 : 0.6;
              textColor = '#FFFFFF';
            }
          } else if (isReveal) {
            const isCorrectChoice =
              !node.eliminated || (primaryColor !== null && correctSet.has(primaryColor) && picks.length === 1);
            if (isCorrectChoice && !node.eliminated) {
              fill = colorMeta ? colorMeta.bgHex : '#16A34A';
              stroke = '#FFFFFF';
              strokeWidth = 4;
              scale = 1.08;
              textColor = colorMeta && !colorMeta.lightText ? '#0F172A' : '#FFFFFF';
            } else {
              fill = colorMeta ? colorMeta.darkHex : '#1E293B';
              stroke = '#475569';
              strokeWidth = 1.5;
              opacity = 0.24;
              scale = 0.72;
              textColor = '#94A3B8';
            }
          } else {
            if (colorMeta) {
              fill = colorMeta.bgHex;
              stroke = colorMeta.ringHex;
              strokeWidth = 3;
              textColor = colorMeta.lightText ? '#FFFFFF' : '#0F172A';
            } else {
              fill = '#1E293B';
              stroke = '#475569';
              strokeWidth = 2;
              opacity = 0.65;
              textColor = '#CBD5E1';
            }
          }

          const showFullName = nodes.length <= 32 && node.radius >= 24;
          const shortName = showFullName
            ? node.name.length > 9
              ? `${node.name.slice(0, 8)}…`
              : node.name
            : node.name.slice(0, 2).toUpperCase();

          let primaryLine = shortName;
          let secondaryLine: string | null = null;

          if (isEstimation && node.estimateValue !== null && !isLobby && !isPodium) {
            primaryLine = String(node.estimateValue);
            secondaryLine = shortName;
          } else if (isColorMix && isReveal && node.lastMatchScore !== null) {
            primaryLine = `${node.lastMatchScore}%`;
            secondaryLine = shortName;
          }

          const isMultiColorChoice = !isColorMix && !isEstimation && !isLobby && !isPodium && picks.length > 1;

          return (
            <g
              key={node.playerId}
              data-testid="player-circle"
              data-color={node.color ?? 'none'}
              data-mixed-hex={node.mixedHex ?? ''}
              data-estimate={node.estimateValue ?? ''}
              data-eliminated={String(node.eliminated)}
              style={{
                transform: `translate(${node.x}px, ${node.y}px) scale(${scale})`,
                opacity,
                transition: 'transform 320ms cubic-bezier(0.16, 1, 0.3, 1), opacity 280ms ease',
              }}
            >
              {isMultiColorChoice ? (
                <g clipPath={`url(#circle-clip-${node.playerId})`}>
                  {picks.map((c, sliceIdx) => {
                    const w = (node.radius * 2) / picks.length;
                    const xStart = -node.radius + sliceIdx * w;
                    return (
                      <rect
                        key={c}
                        x={xStart}
                        y={-node.radius}
                        width={w + 0.5}
                        height={node.radius * 2}
                        fill={PILLAR_COLOR_META[c].bgHex}
                      />
                    );
                  })}
                  <rect
                    x={-node.radius}
                    y={-11}
                    width={node.radius * 2}
                    height={22}
                    fill="rgba(15, 23, 42, 0.65)"
                  />
                </g>
              ) : null}

              <circle
                cx={0}
                cy={0}
                r={node.radius}
                fill={isMultiColorChoice ? 'transparent' : fill}
                stroke={stroke}
                strokeWidth={strokeWidth}
              />

              {node.radius >= 16 && (
                <>
                  <text
                    x={0}
                    y={secondaryLine ? -5 : 1}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fill={isMultiColorChoice ? '#FFFFFF' : textColor}
                    fontSize={
                      secondaryLine
                        ? Math.max(10, Math.round(node.radius * 0.38))
                        : showFullName
                          ? Math.max(10, Math.round(node.radius * 0.34))
                          : Math.max(10, Math.round(node.radius * 0.48))
                    }
                    fontWeight={700}
                    fontFamily={secondaryLine ? 'JetBrains Mono, monospace' : 'Plus Jakarta Sans, sans-serif'}
                  >
                    {primaryLine}
                  </text>
                  {secondaryLine && node.radius >= 24 && (
                    <text
                      x={0}
                      y={Math.round(node.radius * 0.38)}
                      textAnchor="middle"
                      dominantBaseline="central"
                      fill={isMultiColorChoice ? '#FFFFFF' : textColor}
                      opacity={0.9}
                      fontSize={Math.max(8, Math.round(node.radius * 0.26))}
                      fontWeight={600}
                      fontFamily="Plus Jakarta Sans, sans-serif"
                    >
                      {secondaryLine}
                    </text>
                  )}
                </>
              )}

              {isReveal && node.eliminated && (
                <line
                  x1={-node.radius * 0.55}
                  y1={-node.radius * 0.55}
                  x2={node.radius * 0.55}
                  y2={node.radius * 0.55}
                  stroke="#F8FAFC"
                  strokeOpacity={0.5}
                  strokeWidth={2.5}
                  strokeLinecap="round"
                />
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
