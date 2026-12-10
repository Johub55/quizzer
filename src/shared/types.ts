export type PillarColorId =
  | 'red'
  | 'blue'
  | 'yellow'
  | 'green'
  | 'orange'
  | 'purple'
  | 'pink'
  | 'cyan';

export interface PillarColorMeta {
  id: PillarColorId;
  name: string;
  letter: string;
  shape: 'circle' | 'square' | 'triangle' | 'diamond' | 'star' | 'hex' | 'ring' | 'plus';
  bgHex: string;
  hoverHex: string;
  ringHex: string;
  darkHex: string;
  lightText: boolean;
}

export const PILLAR_COLORS: readonly PillarColorId[] = [
  'red',
  'blue',
  'yellow',
  'green',
  'orange',
  'purple',
  'pink',
  'cyan',
] as const;

export const PILLAR_COLOR_META: Record<PillarColorId, PillarColorMeta> = {
  red: {
    id: 'red',
    name: 'Rood',
    letter: 'A',
    shape: 'circle',
    bgHex: '#E11D48',
    hoverHex: '#BE123C',
    ringHex: '#FDA4AF',
    darkHex: '#4C0519',
    lightText: true,
  },
  blue: {
    id: 'blue',
    name: 'Blauw',
    letter: 'B',
    shape: 'square',
    bgHex: '#2563EB',
    hoverHex: '#1D4ED8',
    ringHex: '#93C5FD',
    darkHex: '#172554',
    lightText: true,
  },
  yellow: {
    id: 'yellow',
    name: 'Geel',
    letter: 'C',
    shape: 'triangle',
    bgHex: '#EAB308',
    hoverHex: '#CA8A04',
    ringHex: '#FEF08A',
    darkHex: '#422006',
    lightText: false,
  },
  green: {
    id: 'green',
    name: 'Groen',
    letter: 'D',
    shape: 'diamond',
    bgHex: '#16A34A',
    hoverHex: '#15803D',
    ringHex: '#86EFAC',
    darkHex: '#052E16',
    lightText: true,
  },
  orange: {
    id: 'orange',
    name: 'Oranje',
    letter: 'E',
    shape: 'star',
    bgHex: '#EA580C',
    hoverHex: '#C2410C',
    ringHex: '#FDBA74',
    darkHex: '#431407',
    lightText: true,
  },
  purple: {
    id: 'purple',
    name: 'Paars',
    letter: 'F',
    shape: 'hex',
    bgHex: '#9333EA',
    hoverHex: '#7E22CE',
    ringHex: '#D8B4FE',
    darkHex: '#3B0764',
    lightText: true,
  },
  pink: {
    id: 'pink',
    name: 'Roze',
    letter: 'G',
    shape: 'ring',
    bgHex: '#DB2777',
    hoverHex: '#BE185D',
    ringHex: '#F9A8D4',
    darkHex: '#500724',
    lightText: true,
  },
  cyan: {
    id: 'cyan',
    name: 'Cyaan',
    letter: 'H',
    shape: 'plus',
    bgHex: '#0891B2',
    hoverHex: '#0E7490',
    ringHex: '#67E8F9',
    darkHex: '#083344',
    lightText: true,
  },
};

export type MediaType = 'none' | 'video' | 'youtube' | 'image';

export type MediaDisplayTiming = 'question_only' | 'also_after' | 'after_reveal_only';

export interface QuizMedia {
  type: MediaType;
  url: string;
  title?: string;
  showAfterAnswer?: boolean;
  timing?: MediaDisplayTiming;
}

export interface AnswerOption {
  color: PillarColorId;
  label: string;
}

export type QuestionType = 'choice' | 'colormix' | 'estimation';
export type SelectionRule = 'single' | 'multi_any' | 'multi_exact';
export type ColorMixSystem = 'paint' | 'rgb';
export type ColorMixEvalMode = 'min_percent' | 'top_n';

export interface ColorMixConfig {
  system: ColorMixSystem;
  targetHex: string;
  targetName: string;
  evalMode: ColorMixEvalMode;
  minMatchPercent: number;
  topNCount: number;
  hideTargetPreviewOnQuestion: boolean;
}

export interface EstimationConfig {
  targetNumber: number;
  unit: string;
  keepTopCount: number;
}

export interface QuizQuestion {
  id: string;
  questionType: QuestionType;
  prompt: string;
  subtitle?: string;
  media: QuizMedia;
  options: AnswerOption[];
  correctColors: PillarColorId[];
  selectionRule: SelectionRule;
  showLabelsOnBeamer: boolean;
  colorMix?: ColorMixConfig;
  estimation?: EstimationConfig;
  isWildcard?: boolean;
}

export type AutoEstimationTriggerMode = 'fixed' | 'variable' | 'end_if_multiple' | 'off';

export interface AutoEstimationConfig {
  triggerMode: AutoEstimationTriggerMode;
  fixedThreshold: number;
  variableMin: number;
  variableMax: number;
  prompt: string;
  subtitle: string;
  targetNumber: number;
  unit: string;
  keepTopCount: number;
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  createdAt: string;
  updatedAt: string;
  autoEstimation: AutoEstimationConfig;
  questions: QuizQuestion[];
}

export type RoomPhase = 'LOBBY' | 'QUESTION' | 'MAP_CIRCLES' | 'REVEAL_RESULT' | 'PODIUM';

export interface PlayerState {
  id: string;
  name: string;
  connected: boolean;
  eliminated: boolean;
  eliminatedAtQuestion: number | null;
  eliminatedBeforeRound: boolean;
  currentAnswer: PillarColorId | null;
  selectedColors: PillarColorId[];
  mixedHex: string | null;
  estimateValue: number | null;
  lastMatchScore: number | null; // % match for colormix or absolute diff for estimation
  revivedByWildcard?: boolean;
  answeredAt: number | null;
  seed: number;
}

export interface MediaPlaybackState {
  command: 'play' | 'pause' | 'restart';
  nonce: number;
  showDuringResults?: boolean;
  spotlightMedia?: boolean;
}

export type ColorBreakdown = Record<PillarColorId, number> & {
  unanswered: number;
};

export interface RoundEvaluation {
  questionIndex: number;
  questionType: QuestionType;
  effectiveCorrectColors: PillarColorId[];
  effectiveTargetHex: string | null;
  effectiveTargetNumber: number | null;
  survivorsCount: number;
  newlyEliminatedCount: number;
  totalEliminatedCount: number;
  isWildcardRound?: boolean;
  wildcardRevivedCount?: number;
  breakdown: ColorBreakdown;
}

export interface RoomSnapshot {
  roomCode: string;
  quiz: Quiz;
  phase: RoomPhase;
  currentQuestionIndex: number;
  isAutoEstimationActive: boolean;
  autoEstimationReady: boolean;
  sessionEstimationThreshold: number | null;
  answersLocked: boolean;
  wildcardActive: boolean;
  lastWildcardRevivedIds: string[];
  liveCorrectColors: PillarColorId[] | null;
  effectiveCorrectColors: PillarColorId[];
  liveTargetHex: string | null;
  effectiveTargetHex: string | null;
  liveMinMatchPercent: number | null;
  effectiveMinMatchPercent: number;
  liveTargetNumber: number | null;
  effectiveTargetNumber: number | null;
  players: PlayerState[];
  mediaPlayback: MediaPlaybackState;
  roundSummary: RoundEvaluation | null;
}

export interface CircleLayoutNode {
  playerId: string;
  name: string;
  color: PillarColorId | null;
  selectedColors: PillarColorId[];
  mixedHex: string | null;
  estimateValue: number | null;
  lastMatchScore: number | null;
  eliminated: boolean;
  eliminatedBeforeRound: boolean;
  x: number;
  y: number;
  radius: number;
}
