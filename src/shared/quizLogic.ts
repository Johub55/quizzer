import { computeColorMatchPercent } from './colorMix.ts';
import {
  PILLAR_COLORS,
  type AutoEstimationConfig,
  type CircleLayoutNode,
  type ColorBreakdown,
  type MediaType,
  type PillarColorId,
  type PlayerState,
  type QuizQuestion,
  type RoundEvaluation,
  type SelectionRule,
} from './types.ts';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function generateRoomCode(length = 4): string {
  let code = '';
  for (let i = 0; i < length; i++) {
    const idx = Math.floor(Math.random() * ROOM_ALPHABET.length);
    code += ROOM_ALPHABET[idx];
  }
  return code;
}

export function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967296;
}

export interface ParsedMedia {
  kind: MediaType;
  embedUrl: string;
  rawUrl: string;
}

export function parseMediaUrl(rawUrl: string, preferredType?: MediaType): ParsedMedia {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { kind: 'none', embedUrl: '', rawUrl: '' };
  }

  const ytMatch = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{6,15})/
  );
  if (ytMatch && ytMatch[1]) {
    const videoId = ytMatch[1];
    return {
      kind: 'youtube',
      embedUrl: `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1`,
      rawUrl: trimmed,
    };
  }

  if (preferredType === 'image' || /\.(png|jpe?g|gif|webp|avif|svg)(\?.*)?$/i.test(trimmed)) {
    return {
      kind: 'image',
      embedUrl: trimmed,
      rawUrl: trimmed,
    };
  }

  if (
    preferredType === 'video' ||
    /\.(mp4|webm|mov|m4v|ogg)(\?.*)?$/i.test(trimmed) ||
    trimmed.startsWith('/uploads/')
  ) {
    return {
      kind: 'video',
      embedUrl: trimmed,
      rawUrl: trimmed,
    };
  }

  if (preferredType && preferredType !== 'none') {
    return {
      kind: preferredType,
      embedUrl: trimmed,
      rawUrl: trimmed,
    };
  }

  return {
    kind: 'video',
    embedUrl: trimmed,
    rawUrl: trimmed,
  };
}

export function getEffectiveCorrectColors(
  question: Pick<QuizQuestion, 'correctColors'> | undefined,
  liveOverride: PillarColorId[] | null
): PillarColorId[] {
  if (liveOverride !== null) {
    return Array.from(new Set(liveOverride));
  }
  if (!question) return [];
  return Array.from(new Set(question.correctColors));
}

export function countAnswersByColor(players: readonly PlayerState[]): ColorBreakdown {
  const breakdown: ColorBreakdown = {
    red: 0,
    blue: 0,
    yellow: 0,
    green: 0,
    orange: 0,
    purple: 0,
    pink: 0,
    cyan: 0,
    unanswered: 0,
  };

  for (const player of players) {
    if (player.eliminatedBeforeRound) continue;
    const picks =
      player.selectedColors && player.selectedColors.length > 0
        ? player.selectedColors
        : player.currentAnswer
          ? [player.currentAnswer]
          : [];

    if (picks.length === 0) {
      breakdown.unanswered += 1;
    } else {
      for (const c of picks) {
        if (PILLAR_COLORS.includes(c)) {
          breakdown[c] += 1;
        }
      }
    }
  }
  return breakdown;
}

export function isChoiceSelectionCorrect(
  selectedColors: readonly PillarColorId[],
  correctColors: readonly PillarColorId[],
  rule: SelectionRule
): boolean {
  if (selectedColors.length === 0 || correctColors.length === 0) return false;
  const correctSet = new Set<PillarColorId>(correctColors);
  const uniqueSelected = Array.from(new Set(selectedColors));

  if (rule === 'multi_exact') {
    if (uniqueSelected.length !== correctSet.size) return false;
    return uniqueSelected.every((c) => correctSet.has(c));
  }

  // 'single' or 'multi_any': every selected color must be valid and at least one selected
  if (rule === 'multi_any') {
    return uniqueSelected.every((c) => correctSet.has(c));
  }

  return correctSet.has(uniqueSelected[0]);
}

export interface EvaluateRoundOptions {
  question: QuizQuestion;
  questionIndex: number;
  effectiveCorrectColors: readonly PillarColorId[];
  effectiveTargetHex: string | null;
  effectiveMinMatchPercent: number;
  effectiveTargetNumber: number | null;
  isWildcardRound?: boolean;
}

export function pickWildcardLotteryWinners(
  players: readonly PlayerState[],
  count = 1,
  randomFn: () => number = Math.random
): string[] {
  const pool = players.filter((p) => p.eliminated);
  if (pool.length === 0 || count <= 0) return [];
  const shuffled = [...pool];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(randomFn() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled.slice(0, Math.min(count, shuffled.length)).map((p) => p.id);
}

export function evaluateRoundElimination(
  players: readonly PlayerState[],
  optionsOrColors: EvaluateRoundOptions | readonly PillarColorId[],
  legacyQuestionIndex = 0
): { updatedPlayers: PlayerState[]; evaluation: RoundEvaluation } {
  const opts: EvaluateRoundOptions = Array.isArray(optionsOrColors)
    ? {
        question: {
          id: 'legacy',
          questionType: 'choice',
          prompt: '',
          media: { type: 'none', url: '' },
          options: [],
          correctColors: [...optionsOrColors],
          selectionRule: 'single',
          showLabelsOnBeamer: true,
        },
        questionIndex: legacyQuestionIndex,
        effectiveCorrectColors: optionsOrColors,
        effectiveTargetHex: null,
        effectiveMinMatchPercent: 75,
        effectiveTargetNumber: null,
        isWildcardRound: false,
      }
    : (optionsOrColors as EvaluateRoundOptions);

  const {
    question,
    questionIndex,
    effectiveCorrectColors,
    effectiveTargetHex,
    effectiveMinMatchPercent,
    effectiveTargetNumber,
    isWildcardRound = Boolean(question.isWildcard),
  } = opts;

  const qType = question.questionType || 'choice';
  const breakdown = countAnswersByColor(players);

  // Wildcard round lets previously eliminated players play to return while active players stay safe
  const eligiblePlayers = isWildcardRound
    ? players.filter((p) => p.eliminatedBeforeRound)
    : players.filter((p) => !p.eliminatedBeforeRound);

  let passingPlayerIds = new Set<string>();
  const scoreByPlayerId = new Map<string, number | null>();

  if (qType === 'colormix') {
    const targetHex = effectiveTargetHex || question.colorMix?.targetHex || '#EA580C';
    const evalMode = question.colorMix?.evalMode || 'min_percent';
    const topN = Math.max(1, question.colorMix?.topNCount ?? 3);

    const scored = eligiblePlayers.map((p) => {
      const match = p.mixedHex ? computeColorMatchPercent(p.mixedHex, targetHex) : null;
      scoreByPlayerId.set(p.id, match);
      return { id: p.id, match };
    });

    if (evalMode === 'top_n') {
      const valid = scored
        .filter((s): s is { id: string; match: number } => s.match !== null)
        .sort((a, b) => b.match - a.match);
      const cutoffScore = valid.length >= topN ? valid[topN - 1].match : 0;
      for (const s of valid) {
        if (s.match >= cutoffScore && (valid.indexOf(s) < topN || s.match === cutoffScore)) {
          passingPlayerIds.add(s.id);
        }
      }
    } else {
      for (const s of scored) {
        if (s.match !== null && s.match >= effectiveMinMatchPercent) {
          passingPlayerIds.add(s.id);
        }
      }
    }
  } else if (qType === 'estimation') {
    const targetNum = effectiveTargetNumber ?? question.estimation?.targetNumber ?? 0;
    const keepTop = Math.max(1, question.estimation?.keepTopCount ?? 1);

    const diffs = eligiblePlayers
      .map((p) => {
        const diff =
          p.estimateValue !== null && Number.isFinite(p.estimateValue)
            ? Math.abs(p.estimateValue - targetNum)
            : null;
        scoreByPlayerId.set(p.id, diff);
        return { id: p.id, diff };
      })
      .filter((d): d is { id: string; diff: number } => d.diff !== null)
      .sort((a, b) => a.diff - b.diff);

    if (diffs.length > 0) {
      const cutoffDiff = diffs[Math.min(keepTop, diffs.length) - 1].diff;
      for (const d of diffs) {
        if (d.diff <= cutoffDiff) {
          passingPlayerIds.add(d.id);
        }
      }
    }
  } else {
    // choice
    const rule = question.selectionRule || 'single';
    for (const p of eligiblePlayers) {
      const picks =
        p.selectedColors && p.selectedColors.length > 0
          ? p.selectedColors
          : p.currentAnswer
            ? [p.currentAnswer]
            : [];
      if (isChoiceSelectionCorrect(picks, effectiveCorrectColors, rule)) {
        passingPlayerIds.add(p.id);
      }
    }
  }

  let survivorsCount = 0;
  let newlyEliminatedCount = 0;
  let totalEliminatedCount = 0;
  let wildcardRevivedCount = 0;

  const updatedPlayers: PlayerState[] = players.map((player) => {
    const score = scoreByPlayerId.has(player.id)
      ? scoreByPlayerId.get(player.id) ?? null
      : null;

    if (isWildcardRound) {
      if (!player.eliminatedBeforeRound) {
        survivorsCount += 1;
        return {
          ...player,
          eliminated: false,
          revivedByWildcard: false,
        };
      }
      if (passingPlayerIds.has(player.id)) {
        survivorsCount += 1;
        wildcardRevivedCount += 1;
        return {
          ...player,
          eliminated: false,
          eliminatedAtQuestion: null,
          lastMatchScore: score,
          revivedByWildcard: true,
        };
      }
      totalEliminatedCount += 1;
      return {
        ...player,
        eliminated: true,
        lastMatchScore: score,
        revivedByWildcard: false,
      };
    }

    if (player.eliminatedBeforeRound) {
      totalEliminatedCount += 1;
      return {
        ...player,
        eliminated: true,
        revivedByWildcard: false,
      };
    }

    if (passingPlayerIds.has(player.id)) {
      survivorsCount += 1;
      return {
        ...player,
        eliminated: false,
        eliminatedAtQuestion: null,
        lastMatchScore: score,
        revivedByWildcard: false,
      };
    } else {
      newlyEliminatedCount += 1;
      totalEliminatedCount += 1;
      return {
        ...player,
        eliminated: true,
        eliminatedAtQuestion: questionIndex,
        lastMatchScore: score,
        revivedByWildcard: false,
      };
    }
  });

  return {
    updatedPlayers,
    evaluation: {
      questionIndex,
      questionType: qType,
      effectiveCorrectColors: Array.from(new Set(effectiveCorrectColors)),
      effectiveTargetHex: qType === 'colormix' ? effectiveTargetHex : null,
      effectiveTargetNumber: qType === 'estimation' ? effectiveTargetNumber : null,
      survivorsCount,
      newlyEliminatedCount,
      totalEliminatedCount,
      isWildcardRound,
      wildcardRevivedCount,
      breakdown,
    },
  };
}

export function resolveSessionEstimationThreshold(
  config: AutoEstimationConfig | undefined,
  randomFn: () => number = Math.random
): number | null {
  if (!config || config.triggerMode === 'off') return null;
  if (config.triggerMode === 'fixed') {
    return Math.max(2, Math.round(config.fixedThreshold));
  }
  if (config.triggerMode === 'variable') {
    const low = Math.max(2, Math.min(config.variableMin, config.variableMax));
    const high = Math.max(low, Math.max(config.variableMin, config.variableMax));
    return low + Math.floor(randomFn() * (high - low + 1));
  }
  return null;
}

export function shouldTriggerAutoEstimation(params: {
  config: AutoEstimationConfig | undefined;
  sessionThreshold: number | null;
  activePlayersCount: number;
  currentQuestionIndex: number;
  totalQuestionsCount: number;
  alreadyRanAutoEstimation: boolean;
  currentQuestionType: QuizQuestion['questionType'];
}): boolean {
  const {
    config,
    sessionThreshold,
    activePlayersCount,
    currentQuestionIndex,
    totalQuestionsCount,
    alreadyRanAutoEstimation,
    currentQuestionType,
  } = params;

  if (!config || config.triggerMode === 'off') return false;
  if (alreadyRanAutoEstimation) return false;
  if (currentQuestionType === 'estimation') return false;
  if (activePlayersCount <= 1) return false;

  if (config.triggerMode === 'fixed' || config.triggerMode === 'variable') {
    const threshold = sessionThreshold ?? config.fixedThreshold;
    return activePlayersCount <= threshold;
  }

  if (config.triggerMode === 'end_if_multiple') {
    return currentQuestionIndex >= totalQuestionsCount - 1 && activePlayersCount > 1;
  }

  return false;
}

export interface CircleMapOptions {
  width?: number;
  height?: number;
  includePreviouslyEliminated?: boolean;
}

export function computeCircleMapLayout(
  players: readonly PlayerState[],
  options: CircleMapOptions = {}
): CircleLayoutNode[] {
  const width = options.width ?? 1000;
  const height = options.height ?? 600;
  const includePrev = options.includePreviouslyEliminated ?? false;

  const visiblePlayers = includePrev
    ? [...players]
    : players.filter((p) => !p.eliminatedBeforeRound);

  if (visiblePlayers.length === 0) return [];

  const count = visiblePlayers.length;
  const radius = Math.max(16, Math.min(46, Math.round(190 / Math.sqrt(count + 2))));
  const minDistance = radius * 2.28;

  const centerX = width / 2;
  const centerY = height / 2;
  const goldenAngle = Math.PI * (3 - Math.sqrt(5));

  const nodes: CircleLayoutNode[] = visiblePlayers.map((player, index) => {
    const s1 = player.seed || hashSeed(player.id);
    const s2 = hashSeed(`${player.id}-y`);
    const angle = index * goldenAngle + (s1 - 0.5) * 0.55;
    const radialStep = minDistance * 0.62 * Math.sqrt(index + 0.35);
    const jitterX = (s1 - 0.5) * radius * 0.65;
    const jitterY = (s2 - 0.5) * radius * 0.65;

    const x = centerX + Math.cos(angle) * radialStep * 1.26 + jitterX;
    const y = centerY + Math.sin(angle) * radialStep * 0.9 + jitterY;

    return {
      playerId: player.id,
      name: player.name,
      color: player.currentAnswer,
      selectedColors: player.selectedColors || (player.currentAnswer ? [player.currentAnswer] : []),
      mixedHex: player.mixedHex,
      estimateValue: player.estimateValue,
      lastMatchScore: player.lastMatchScore,
      eliminated: player.eliminated,
      eliminatedBeforeRound: player.eliminatedBeforeRound,
      x,
      y,
      radius,
    };
  });

  const margin = radius + 24;
  for (let pass = 0; pass < 40; pass++) {
    if (pass < 28) {
      for (let i = 0; i < nodes.length; i++) {
        nodes[i].x += (centerX - nodes[i].x) * 0.025;
        nodes[i].y += (centerY - nodes[i].y) * 0.025;
      }
    }

    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const a = nodes[i];
        const b = nodes[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.001) {
          dx = 1;
          dy = 0;
          dist = 1;
        }
        if (dist < minDistance) {
          const push = (minDistance - dist) * 0.55;
          const ux = dx / dist;
          const uy = dy / dist;
          a.x -= ux * push;
          a.y -= uy * push;
          b.x += ux * push;
          b.y += uy * push;
        }
      }

      nodes[i].x = Math.max(margin, Math.min(width - margin, nodes[i].x));
      nodes[i].y = Math.max(margin, Math.min(height - margin, nodes[i].y));
    }
  }

  return nodes;
}
