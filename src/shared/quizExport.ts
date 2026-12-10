import {
  PILLAR_COLORS,
  PILLAR_COLOR_META,
  type AutoEstimationConfig,
  type PillarColorId,
  type QuestionType,
  type Quiz,
  type QuizQuestion,
  type SelectionRule,
} from './types.ts';

interface QuizExportEnvelope {
  version: 1;
  app: 'PaaltjesQuiz';
  exportedAt: string;
  quiz: Quiz;
}

export function buildQuizFilename(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `paaltjesquiz-${slug || 'quiz'}.json`;
}

export function serializeQuizForExport(quiz: Quiz): string {
  const envelope: QuizExportEnvelope = {
    version: 1,
    app: 'PaaltjesQuiz',
    exportedAt: new Date().toISOString(),
    quiz,
  };
  return JSON.stringify(envelope, null, 2);
}

function sanitizeColorId(raw: unknown): PillarColorId | null {
  return typeof raw === 'string' && (PILLAR_COLORS as readonly string[]).includes(raw)
    ? (raw as PillarColorId)
    : null;
}

export function parseImportedQuizJson(rawText: string): Quiz {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('Ongeldig JSON-bestand. Kies een geldig geëxporteerd PaaltjesQuiz-bestand.');
  }

  let candidate: unknown = parsed;
  if (Array.isArray(parsed)) {
    candidate = parsed[0];
  } else if (
    parsed &&
    typeof parsed === 'object' &&
    'quiz' in parsed &&
    (parsed as { quiz: unknown }).quiz &&
    typeof (parsed as { quiz: unknown }).quiz === 'object'
  ) {
    candidate = (parsed as { quiz: unknown }).quiz;
  }

  if (!candidate || typeof candidate !== 'object') {
    throw new Error('Geen geldige quiz gevonden in dit JSON-bestand.');
  }

  const obj = candidate as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!title) {
    throw new Error('De geïmporteerde quiz mist een geldige titel.');
  }

  const rawQuestions = Array.isArray(obj.questions) ? obj.questions : [];
  if (rawQuestions.length === 0) {
    throw new Error('De geïmporteerde quiz bevat geen vragen.');
  }

  const questions: QuizQuestion[] = rawQuestions.slice(0, 50).map((rawQ, idx) => {
    const q = (rawQ && typeof rawQ === 'object' ? rawQ : {}) as Record<string, unknown>;
    const qType: QuestionType =
      q.questionType === 'colormix' || q.questionType === 'estimation'
        ? q.questionType
        : 'choice';

    const rawOptions = Array.isArray(q.options) ? q.options : [];
    const options = rawOptions
      .map((rawOpt) => {
        const opt = (rawOpt && typeof rawOpt === 'object' ? rawOpt : {}) as Record<string, unknown>;
        const color = sanitizeColorId(opt.color);
        if (!color) return null;
        return {
          color,
          label:
            typeof opt.label === 'string' && opt.label.trim()
              ? opt.label.trim()
              : PILLAR_COLOR_META[color].name,
        };
      })
      .filter((o): o is { color: PillarColorId; label: string } => o !== null);

    const finalOptions =
      options.length >= 2
        ? options
        : [
            { color: 'red' as PillarColorId, label: 'Rood' },
            { color: 'blue' as PillarColorId, label: 'Blauw' },
            { color: 'yellow' as PillarColorId, label: 'Geel' },
            { color: 'green' as PillarColorId, label: 'Groen' },
          ];

    const rawCorrect = Array.isArray(q.correctColors) ? q.correctColors : [];
    const correctColors = rawCorrect
      .map(sanitizeColorId)
      .filter((c): c is PillarColorId => c !== null && finalOptions.some((o) => o.color === c));

    const selectionRule: SelectionRule =
      q.selectionRule === 'multi_any' || q.selectionRule === 'multi_exact'
        ? q.selectionRule
        : 'single';

    const mediaRaw = (q.media && typeof q.media === 'object' ? q.media : {}) as Record<string, unknown>;
    const mediaUrl = typeof mediaRaw.url === 'string' ? mediaRaw.url.trim() : '';
    const mediaType =
      mediaUrl &&
      (mediaRaw.type === 'video' || mediaRaw.type === 'youtube' || mediaRaw.type === 'image')
        ? mediaRaw.type
        : 'none';

    const mixRaw = (
      q.colorMix && typeof q.colorMix === 'object' ? q.colorMix : {}
    ) as Record<string, unknown>;
    const estRaw = (
      q.estimation && typeof q.estimation === 'object' ? q.estimation : {}
    ) as Record<string, unknown>;

    return {
      id: `q-${idx + 1}-${Math.random().toString(36).slice(2, 6)}`,
      questionType: qType,
      prompt:
        typeof q.prompt === 'string' && q.prompt.trim()
          ? q.prompt.trim()
          : `Vraag ${idx + 1}`,
      subtitle: typeof q.subtitle === 'string' ? q.subtitle.trim() : '',
      media: {
        type: mediaType,
        url: mediaUrl,
        ...(typeof mediaRaw.title === 'string' && mediaRaw.title.trim()
          ? { title: mediaRaw.title.trim() }
          : {}),
        ...(mediaRaw.showAfterAnswer ? { showAfterAnswer: true } : {}),
        ...(mediaRaw.timing === 'question_only' ||
        mediaRaw.timing === 'also_after' ||
        mediaRaw.timing === 'after_reveal_only'
          ? { timing: mediaRaw.timing }
          : {}),
      },
      options: finalOptions,
      correctColors:
        qType === 'choice'
          ? correctColors.length > 0
            ? correctColors
            : [finalOptions[0].color]
          : [],
      selectionRule,
      showLabelsOnBeamer: typeof q.showLabelsOnBeamer === 'boolean' ? q.showLabelsOnBeamer : true,
      isWildcard: Boolean(q.isWildcard),
      ...(qType === 'colormix'
        ? {
            colorMix: {
              system: mixRaw.system === 'rgb' ? 'rgb' : 'paint',
              targetHex:
                typeof mixRaw.targetHex === 'string' && /^#[0-9A-Fa-f]{6}$/.test(mixRaw.targetHex)
                  ? mixRaw.targetHex.toUpperCase()
                  : '#F47212',
              targetName:
                typeof mixRaw.targetName === 'string' && mixRaw.targetName.trim()
                  ? mixRaw.targetName.trim()
                  : 'Oranje',
              evalMode: mixRaw.evalMode === 'top_n' ? 'top_n' : 'min_percent',
              minMatchPercent:
                typeof mixRaw.minMatchPercent === 'number'
                  ? Math.max(10, Math.min(100, Math.round(mixRaw.minMatchPercent)))
                  : 75,
              topNCount:
                typeof mixRaw.topNCount === 'number'
                  ? Math.max(1, Math.min(30, Math.round(mixRaw.topNCount)))
                  : 3,
              hideTargetPreviewOnQuestion:
                typeof mixRaw.hideTargetPreviewOnQuestion === 'boolean'
                  ? mixRaw.hideTargetPreviewOnQuestion
                  : true,
            },
          }
        : {}),
      ...(qType === 'estimation'
        ? {
            estimation: {
              targetNumber: typeof estRaw.targetNumber === 'number' ? estRaw.targetNumber : 100,
              unit: typeof estRaw.unit === 'string' ? estRaw.unit.trim() : '',
              keepTopCount:
                typeof estRaw.keepTopCount === 'number'
                  ? Math.max(1, Math.min(30, Math.round(estRaw.keepTopCount)))
                  : 1,
            },
          }
        : {}),
    };
  });

  const autoRaw = (
    obj.autoEstimation && typeof obj.autoEstimation === 'object' ? obj.autoEstimation : {}
  ) as Record<string, unknown>;
  const autoEstimation: AutoEstimationConfig = {
    triggerMode:
      autoRaw.triggerMode === 'fixed' ||
      autoRaw.triggerMode === 'end_if_multiple' ||
      autoRaw.triggerMode === 'off'
        ? autoRaw.triggerMode
        : 'variable',
    fixedThreshold:
      typeof autoRaw.fixedThreshold === 'number'
        ? Math.max(2, Math.min(50, Math.round(autoRaw.fixedThreshold)))
        : 4,
    variableMin:
      typeof autoRaw.variableMin === 'number'
        ? Math.max(2, Math.min(50, Math.round(autoRaw.variableMin)))
        : 2,
    variableMax:
      typeof autoRaw.variableMax === 'number'
        ? Math.max(2, Math.min(50, Math.round(autoRaw.variableMax)))
        : 5,
    prompt:
      typeof autoRaw.prompt === 'string' && autoRaw.prompt.trim()
        ? autoRaw.prompt.trim()
        : 'Finale-benadering: Wat is het juiste getal?',
    subtitle: typeof autoRaw.subtitle === 'string' ? autoRaw.subtitle.trim() : '',
    targetNumber: typeof autoRaw.targetNumber === 'number' ? autoRaw.targetNumber : 100,
    unit: typeof autoRaw.unit === 'string' ? autoRaw.unit.trim() : '',
    keepTopCount:
      typeof autoRaw.keepTopCount === 'number'
        ? Math.max(1, Math.min(30, Math.round(autoRaw.keepTopCount)))
        : 1,
  };

  const now = new Date().toISOString();
  return {
    id: `quiz-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    title: `${title} (geïmporteerd)`,
    description: typeof obj.description === 'string' ? obj.description.trim() : '',
    createdAt: now,
    updatedAt: now,
    autoEstimation,
    questions,
  };
}
