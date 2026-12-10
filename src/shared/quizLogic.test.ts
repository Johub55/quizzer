import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EMPTY_PAINT_MIX,
  EMPTY_RGB_MIX,
  addPaintScoop,
  addRgbScoop,
  computeColorMatchPercent,
  isColorLight,
  mixPaintColors,
  mixRgbColors,
  removePaintScoop,
  removeRgbScoop,
} from './colorMix.ts';
import {
  computeCircleMapLayout,
  countAnswersByColor,
  evaluateRoundElimination,
  generateRoomCode,
  getEffectiveCorrectColors,
  isChoiceSelectionCorrect,
  parseMediaUrl,
  pickWildcardLotteryWinners,
  resolveSessionEstimationThreshold,
  shouldTriggerAutoEstimation,
} from './quizLogic.ts';
import type { AutoEstimationConfig, PlayerState, QuizQuestion } from './types.ts';

function makePlayer(
  id: string,
  name: string,
  overrides: Partial<PlayerState> = {}
): PlayerState {
  return {
    id,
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
    seed: (id.charCodeAt(0) % 10) / 10,
    ...overrides,
  };
}

test('generateRoomCode returns readable 4-character codes without ambiguous chars', () => {
  for (let i = 0; i < 20; i++) {
    const code = generateRoomCode();
    assert.equal(code.length, 4);
    assert.equal(/[O0I1]/.test(code), false);
  }
});

test('parseMediaUrl handles YouTube, uploaded videos, and images', () => {
  const yt = parseMediaUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  assert.equal(yt.kind, 'youtube');
  assert.match(yt.embedUrl, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);

  const upload = parseMediaUrl('/uploads/clip-123.mp4');
  assert.equal(upload.kind, 'video');
  assert.equal(upload.embedUrl, '/uploads/clip-123.mp4');

  const img = parseMediaUrl('https://example.com/foto.webp');
  assert.equal(img.kind, 'image');
});

test('getEffectiveCorrectColors respects live override over programmed answer', () => {
  const question = { correctColors: ['blue'] as const };
  assert.deepEqual(getEffectiveCorrectColors({ correctColors: [...question.correctColors] }, null), ['blue']);
  assert.deepEqual(getEffectiveCorrectColors({ correctColors: [...question.correctColors] }, ['orange', 'purple']), [
    'orange',
    'purple',
  ]);
});

test('isChoiceSelectionCorrect supports single, multi_any, and multi_exact rules', () => {
  assert.equal(isChoiceSelectionCorrect(['orange'], ['orange', 'cyan'], 'single'), true);
  assert.equal(isChoiceSelectionCorrect(['orange', 'cyan'], ['orange', 'cyan'], 'multi_exact'), true);
  assert.equal(isChoiceSelectionCorrect(['orange'], ['orange', 'cyan'], 'multi_exact'), false);
  assert.equal(isChoiceSelectionCorrect(['orange'], ['orange', 'cyan'], 'multi_any'), true);
  assert.equal(isChoiceSelectionCorrect(['orange', 'red'], ['orange', 'cyan'], 'multi_any'), false);
});

test('paint mixing creates expected secondary hues and color match scoring works', () => {
  const pureRed = mixPaintColors({ red: 100, yellow: 0, blue: 0, white: 0, black: 0 });
  const orange = mixPaintColors({ red: 50, yellow: 50, blue: 0, white: 0, black: 0 });
  const green = mixPaintColors({ red: 0, yellow: 50, blue: 50, white: 0, black: 0 });
  const rgbBlue = mixRgbColors({ r: 37, g: 99, b: 235 });

  assert.equal(computeColorMatchPercent(orange, '#F47212'), 100);
  assert.ok(computeColorMatchPercent(green, '#16A84C') >= 98);
  assert.ok(computeColorMatchPercent(pureRed, green) < 45);
  assert.equal(rgbBlue, '#2563EB');
  assert.equal(isColorLight('#FEF08A'), true);
  assert.equal(isColorLight('#172554'), false);
});

test('tap-to-mix scoop helpers create intuitive primary/secondary mixes with forgiving tolerance', () => {
  // 1x Blauw + 1x Geel -> exact Groen (#16A84C)
  let paint = addPaintScoop(EMPTY_PAINT_MIX, 'blue');
  paint = addPaintScoop(paint, 'yellow');
  const greenHex = mixPaintColors(paint);
  assert.equal(greenHex, '#16A84C');
  assert.equal(computeColorMatchPercent(greenHex, '#16A84C'), 100);

  // Imprecise 2x Blauw + 1x Geel still easily passes the 65% threshold
  const unevenGreen = mixPaintColors(addPaintScoop(paint, 'blue'));
  assert.ok(computeColorMatchPercent(unevenGreen, '#16A84C') >= 65);

  // Removing the extra scoop restores exact Groen
  const restored = mixPaintColors(removePaintScoop(addPaintScoop(paint, 'blue'), 'blue'));
  assert.equal(restored, '#16A84C');

  // 1x Rood + 1x Geel -> exact Oranje (#F47212), 1x Rood + 1x Blauw -> exact Paars (#8E2ECE)
  const orangeHex = mixPaintColors(addPaintScoop(addPaintScoop(EMPTY_PAINT_MIX, 'red'), 'yellow'));
  const purpleHex = mixPaintColors(addPaintScoop(addPaintScoop(EMPTY_PAINT_MIX, 'red'), 'blue'));
  assert.equal(orangeHex, '#F47212');
  assert.equal(purpleHex, '#8E2ECE');

  // Pure wrong colors remain below the 65% threshold against Groen
  const pureBlueHex = mixPaintColors(addPaintScoop(EMPTY_PAINT_MIX, 'blue'));
  const pureRedHex = mixPaintColors(addPaintScoop(EMPTY_PAINT_MIX, 'red'));
  assert.ok(computeColorMatchPercent(pureBlueHex, '#16A84C') < 65);
  assert.ok(computeColorMatchPercent(pureRedHex, '#16A84C') < 65);

  // RGB scoop helpers clamp cleanly between 0 and 255
  let rgb = addRgbScoop(EMPTY_RGB_MIX, 'g');
  rgb = addRgbScoop(rgb, 'b');
  assert.deepEqual(rgb, { r: 0, g: 85, b: 85 });
  rgb = removeRgbScoop(rgb, 'b');
  assert.deepEqual(rgb, { r: 0, g: 85, b: 0 });
});

test('evaluateRoundElimination evaluates color-mix and estimation rounds accurately', () => {
  const mixQuestion: QuizQuestion = {
    id: 'q-mix',
    questionType: 'colormix',
    prompt: 'Meng oranje',
    media: { type: 'none', url: '' },
    options: [],
    correctColors: [],
    selectionRule: 'single',
    showLabelsOnBeamer: true,
    colorMix: {
      system: 'paint',
      targetHex: '#F47212',
      targetName: 'Oranje',
      evalMode: 'min_percent',
      minMatchPercent: 80,
      topNCount: 1,
      hideTargetPreviewOnQuestion: true,
    },
  };

  const mixPlayers = [
    makePlayer('p1', 'Sanne', { mixedHex: '#F47212' }), // 100%
    makePlayer('p2', 'Daan', { mixedHex: '#2563EB' }), // far off
  ];

  const mixResult = evaluateRoundElimination(mixPlayers, {
    question: mixQuestion,
    questionIndex: 0,
    effectiveCorrectColors: [],
    effectiveTargetHex: '#F47212',
    effectiveMinMatchPercent: 80,
    effectiveTargetNumber: null,
  });

  assert.equal(mixResult.evaluation.survivorsCount, 1);
  assert.equal(mixResult.updatedPlayers[0].eliminated, false);
  assert.equal(mixResult.updatedPlayers[1].eliminated, true);

  const estQuestion: QuizQuestion = {
    id: 'q-est',
    questionType: 'estimation',
    prompt: 'Hoe hoog is de Domtoren in meter?',
    media: { type: 'none', url: '' },
    options: [],
    correctColors: [],
    selectionRule: 'single',
    showLabelsOnBeamer: true,
    estimation: {
      targetNumber: 112,
      unit: 'm',
      keepTopCount: 1,
    },
  };

  const estPlayers = [
    makePlayer('e1', 'Lotte', { estimateValue: 110 }), // diff 2 (closest!)
    makePlayer('e2', 'Bram', { estimateValue: 95 }), // diff 17
    makePlayer('e3', 'Mees', { estimateValue: null }), // no guess
  ];

  const estResult = evaluateRoundElimination(estPlayers, {
    question: estQuestion,
    questionIndex: 1,
    effectiveCorrectColors: [],
    effectiveTargetHex: null,
    effectiveMinMatchPercent: 75,
    effectiveTargetNumber: 112,
  });

  assert.equal(estResult.evaluation.survivorsCount, 1);
  assert.equal(estResult.updatedPlayers[0].eliminated, false);
  assert.equal(estResult.updatedPlayers[0].lastMatchScore, 2);
  assert.equal(estResult.updatedPlayers[1].eliminated, true);
  assert.equal(estResult.updatedPlayers[2].eliminated, true);
});

test('auto-estimation threshold resolves fixed & variable ranges and triggers cleanly', () => {
  const fixedCfg: AutoEstimationConfig = {
    triggerMode: 'fixed',
    fixedThreshold: 4,
    variableMin: 2,
    variableMax: 6,
    prompt: 'Schat het aantal',
    subtitle: '',
    targetNumber: 500,
    unit: '',
    keepTopCount: 1,
  };

  assert.equal(resolveSessionEstimationThreshold(fixedCfg), 4);
  assert.equal(
    shouldTriggerAutoEstimation({
      config: fixedCfg,
      sessionThreshold: 4,
      activePlayersCount: 4,
      currentQuestionIndex: 1,
      totalQuestionsCount: 5,
      alreadyRanAutoEstimation: false,
      currentQuestionType: 'choice',
    }),
    true
  );

  const varCfg: AutoEstimationConfig = { ...fixedCfg, triggerMode: 'variable' };
  const t0 = resolveSessionEstimationThreshold(varCfg, () => 0);
  const t1 = resolveSessionEstimationThreshold(varCfg, () => 0.99);
  assert.equal(t0, 2);
  assert.equal(t1, 6);
});

test('countAnswersByColor counts multi-color picks and ignores previously eliminated players', () => {
  const players = [
    makePlayer('1', 'A', { currentAnswer: 'orange', selectedColors: ['orange', 'purple'] }),
    makePlayer('2', 'B', { currentAnswer: 'pink', selectedColors: ['pink'], eliminatedBeforeRound: true }),
    makePlayer('3', 'C'),
  ];
  const counts = countAnswersByColor(players);
  assert.equal(counts.orange, 1);
  assert.equal(counts.purple, 1);
  assert.equal(counts.pink, 0);
  assert.equal(counts.unanswered, 1);
});

test('computeCircleMapLayout places circles neatly clustered without overlaps', () => {
  const players = Array.from({ length: 24 }, (_, idx) =>
    makePlayer(`player-${idx}`, `Leerling ${idx + 1}`, {
      currentAnswer: (['red', 'blue', 'yellow', 'green', 'orange', 'purple'] as const)[idx % 6],
    })
  );

  const nodes = computeCircleMapLayout(players, { width: 1000, height: 600 });
  assert.equal(nodes.length, 24);
  for (let i = 0; i < nodes.length; i++) {
    for (let j = i + 1; j < nodes.length; j++) {
      const dist = Math.hypot(nodes[i].x - nodes[j].x, nodes[i].y - nodes[j].y);
      assert.ok(dist >= nodes[i].radius * 1.95);
    }
  }
});

test('Wildcard comeback round keeps active players safe and revives eliminated players who answer right', () => {
  const question: QuizQuestion = {
    id: 'q-wc',
    questionType: 'choice',
    prompt: 'Wildcard vraag',
    media: { type: 'none', url: '' },
    options: [
      { color: 'red', label: 'Rood' },
      { color: 'blue', label: 'Blauw' },
    ],
    correctColors: ['blue'],
    selectionRule: 'single',
    showLabelsOnBeamer: true,
    isWildcard: true,
  };

  const players = [
    makePlayer('p1', 'ActiefFout', { eliminated: false, eliminatedBeforeRound: false, selectedColors: ['red'], currentAnswer: 'red' }),
    makePlayer('p2', 'AfvallerGoed', { eliminated: true, eliminatedBeforeRound: true, eliminatedAtQuestion: 0, selectedColors: ['blue'], currentAnswer: 'blue' }),
    makePlayer('p3', 'AfvallerFout', { eliminated: true, eliminatedBeforeRound: true, eliminatedAtQuestion: 0, selectedColors: ['red'], currentAnswer: 'red' }),
  ];

  const res = evaluateRoundElimination(players, {
    question,
    questionIndex: 1,
    effectiveCorrectColors: ['blue'],
    effectiveTargetHex: null,
    effectiveMinMatchPercent: 75,
    effectiveTargetNumber: null,
    isWildcardRound: true,
  });

  // Active player stays safe even with wrong answer
  assert.equal(res.updatedPlayers[0].eliminated, false);
  // Eliminated player who answered right revives
  assert.equal(res.updatedPlayers[1].eliminated, false);
  assert.equal(res.updatedPlayers[1].revivedByWildcard, true);
  assert.equal(res.updatedPlayers[1].eliminatedAtQuestion, null);
  // Eliminated player who answered wrong remains eliminated
  assert.equal(res.updatedPlayers[2].eliminated, true);
  assert.equal(res.evaluation.isWildcardRound, true);
  assert.equal(res.evaluation.wildcardRevivedCount, 1);
  assert.equal(res.evaluation.survivorsCount, 2);
});

test('pickWildcardLotteryWinners picks only from eliminated players deterministically with custom rng', () => {
  const players = [
    makePlayer('a', 'Alive', { eliminated: false }),
    makePlayer('b', 'Elim1', { eliminated: true }),
    makePlayer('c', 'Elim2', { eliminated: true }),
  ];
  const pickedZero = pickWildcardLotteryWinners(players, 1, () => 0);
  assert.deepEqual(pickedZero, ['c']);
  const pickedHigh = pickWildcardLotteryWinners(players, 1, () => 0.99);
  assert.deepEqual(pickedHigh, ['b']);
  const pickedAll = pickWildcardLotteryWinners(players, 5, () => 0.5);
  assert.equal(pickedAll.length, 2);
  assert.ok(!pickedAll.includes('a'));
});

