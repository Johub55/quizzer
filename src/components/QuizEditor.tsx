import { useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Cloud,
  Copy,
  Download,
  Eye,
  FileUp,
  Film,
  LogIn,
  LogOut,
  Monitor,
  Palette,
  Play,
  Plus,
  Ruler,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { buildBackendApiUrl, getActiveBackendOrigin } from '../shared/links';
import {
  buildQuizFilename,
  parseImportedQuizJson,
  serializeQuizForExport,
} from '../shared/quizExport';
import { parseMediaUrl } from '../shared/quizLogic';
import {
  PILLAR_COLORS,
  PILLAR_COLOR_META,
  type AutoEstimationTriggerMode,
  type MediaDisplayTiming,
  type PillarColorId,
  type PlayerState,
  type QuestionType,
  type Quiz,
  type QuizQuestion,
  type RoomPhase,
  type RoomSnapshot,
  type SelectionRule,
} from '../shared/types';
import { BeamerView } from './BeamerView';
import { ColorShapeIcon } from './ColorShapeIcon';
import { PlayerPillarView } from './PlayerPillarView';

interface QuizEditorProps {
  quizzes: Quiz[];
  user?: User | null;
  onSignInGoogle?: () => void;
  onSignOutGoogle?: () => void;
  onSaveQuiz: (quiz: Quiz) => Promise<Quiz | null>;
  onDeleteQuiz: (id: string) => Promise<void>;
  onStartLiveQuiz: (quizId: string, quizOverride?: Quiz) => void;
}

function createEmptyQuestion(index: number, type: QuestionType = 'choice'): QuizQuestion {
  return {
    id: `q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    questionType: type,
    prompt:
      type === 'colormix'
        ? 'Meng op jouw scherm precies de doelkleur!'
        : type === 'estimation'
          ? 'Benadering: Wat is het juiste getal?'
          : `Vraag ${index + 1}`,
    subtitle: '',
    media: { type: 'none', url: '' },
    options: [
      { color: 'red', label: 'Optie Rood' },
      { color: 'blue', label: 'Optie Blauw' },
      { color: 'yellow', label: 'Optie Geel' },
      { color: 'green', label: 'Optie Groen' },
    ],
    correctColors: ['blue'],
    selectionRule: 'single',
    showLabelsOnBeamer: true,
    ...(type === 'colormix'
      ? {
          colorMix: {
            system: 'paint',
            targetHex: '#F47212',
            targetName: 'Oranje',
            evalMode: 'min_percent',
            minMatchPercent: 65,
            topNCount: 3,
            hideTargetPreviewOnQuestion: true,
          },
        }
      : {}),
    ...(type === 'estimation'
      ? {
          estimation: {
            targetNumber: 100,
            unit: '',
            keepTopCount: 1,
          },
        }
      : {}),
  };
}

function createEmptyQuiz(): Quiz {
  const now = new Date().toISOString();
  return {
    id: `quiz-${Date.now().toString(36)}`,
    title: 'Nieuwe Klasquiz',
    description: '',
    createdAt: now,
    updatedAt: now,
    autoEstimation: {
      triggerMode: 'variable',
      fixedThreshold: 4,
      variableMin: 2,
      variableMax: 5,
      prompt: 'Finale-benadering: Hoeveel meter hoog is de Domtoren?',
      subtitle: 'Wie er het dichtst bij zit wint!',
      targetNumber: 112,
      unit: 'meter',
      keepTopCount: 1,
    },
    questions: [createEmptyQuestion(0, 'choice')],
  };
}

const COLOR_MIX_PRESETS = [
  { name: 'Oranje', hex: '#F47212' },
  { name: 'Smaragdgroen', hex: '#16A84C' },
  { name: 'Lavendelpaars', hex: '#8E2ECE' },
  { name: 'Zachtroze', hex: '#F472B6' },
  { name: 'Turquoise', hex: '#0891B2' },
  { name: 'Okergeel', hex: '#CA8A04' },
];

export function QuizEditor({
  quizzes,
  user,
  onSignInGoogle,
  onSignOutGoogle,
  onSaveQuiz,
  onDeleteQuiz,
  onStartLiveQuiz,
}: QuizEditorProps) {
  const [selectedQuizId, setSelectedQuizId] = useState<string>(quizzes[0]?.id || '');
  const [draft, setDraft] = useState<Quiz>(() =>
    quizzes[0] ? structuredClone(quizzes[0]) : createEmptyQuiz()
  );
  const [activeQIndex, setActiveQIndex] = useState<number>(0);
  const [showAutoConfig, setShowAutoConfig] = useState(false);

  // Interactive Question Preview state
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'beamer' | 'player'>('beamer');
  const [previewBeamerPhase, setPreviewBeamerPhase] = useState<RoomPhase>('QUESTION');
  const [previewPlayerPicks, setPreviewPlayerPicks] = useState<PillarColorId[]>([]);
  const [previewPlayerMix, setPreviewPlayerMix] = useState<string | null>(null);
  const [previewPlayerEstimate, setPreviewPlayerEstimate] = useState<number | null>(null);

  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const resetPreviewInteraction = () => {
    setPreviewPlayerPicks([]);
    setPreviewPlayerMix(null);
    setPreviewPlayerEstimate(null);
  };

  const selectQuiz = (quiz: Quiz) => {
    setSelectedQuizId(quiz.id);
    setDraft(structuredClone(quiz));
    setActiveQIndex(0);
    setFeedback(null);
    resetPreviewInteraction();
  };

  const handleCreateNew = () => {
    const fresh = createEmptyQuiz();
    setSelectedQuizId('');
    setDraft(fresh);
    setActiveQIndex(0);
    setFeedback(null);
    resetPreviewInteraction();
  };

  const handleDuplicate = (quiz: Quiz) => {
    const now = new Date().toISOString();
    const copy: Quiz = {
      ...structuredClone(quiz),
      id: `quiz-${Date.now().toString(36)}`,
      title: `${quiz.title} (kopie)`,
      createdAt: now,
      updatedAt: now,
    };
    setSelectedQuizId('');
    setDraft(copy);
    setActiveQIndex(0);
    setFeedback({ kind: 'ok', text: 'Kopie klaargezet. Klik op Opslaan om te bewaren.' });
  };

  const currentQuestion = draft.questions[activeQIndex] || draft.questions[0];

  const updateQuestion = (updater: (q: QuizQuestion) => QuizQuestion) => {
    setDraft((prev) => ({
      ...prev,
      questions: prev.questions.map((q, idx) => (idx === activeQIndex ? updater(q) : q)),
    }));
  };

  const changeQuestionType = (nextType: QuestionType) => {
    updateQuestion((q) => {
      const base: QuizQuestion = { ...q, questionType: nextType };
      if (nextType === 'choice' && base.options.length < 2) {
        base.options = [
          { color: 'red', label: 'Rood' },
          { color: 'blue', label: 'Blauw' },
          { color: 'yellow', label: 'Geel' },
          { color: 'green', label: 'Groen' },
        ];
        base.correctColors = ['blue'];
      }
      if (nextType === 'colormix' && !base.colorMix) {
        base.colorMix = {
          system: 'paint',
          targetHex: '#F47212',
          targetName: 'Oranje',
          evalMode: 'min_percent',
          minMatchPercent: 65,
          topNCount: 3,
          hideTargetPreviewOnQuestion: true,
        };
      }
      if (nextType === 'estimation' && !base.estimation) {
        base.estimation = {
          targetNumber: 100,
          unit: '',
          keepTopCount: 1,
        };
      }
      return base;
    });
    resetPreviewInteraction();
  };

  const toggleOptionColor = (color: PillarColorId) => {
    updateQuestion((q) => {
      const exists = q.options.some((o) => o.color === color);
      if (exists) {
        if (q.options.length <= 2) return q;
        const nextOptions = q.options.filter((o) => o.color !== color);
        const nextCorrect = q.correctColors.filter((c) => c !== color);
        return {
          ...q,
          options: nextOptions,
          correctColors: nextCorrect.length > 0 ? nextCorrect : [nextOptions[0].color],
        };
      } else {
        const meta = PILLAR_COLOR_META[color];
        const nextOptions = [...q.options, { color, label: meta.name }].sort(
          (a, b) => PILLAR_COLORS.indexOf(a.color) - PILLAR_COLORS.indexOf(b.color)
        );
        return { ...q, options: nextOptions };
      }
    });
  };

  const toggleCorrectColor = (color: PillarColorId) => {
    updateQuestion((q) => {
      const isAlready = q.correctColors.includes(color);
      if (isAlready && q.correctColors.length === 1) return q;
      const next = isAlready
        ? q.correctColors.filter((c) => c !== color)
        : [...q.correctColors, color];
      return { ...q, correctColors: next };
    });
  };

  const handleAddQuestion = (type: QuestionType = 'choice') => {
    const nextIdx = draft.questions.length;
    setDraft((prev) => ({
      ...prev,
      questions: [...prev.questions, createEmptyQuestion(nextIdx, type)],
    }));
    setActiveQIndex(nextIdx);
    resetPreviewInteraction();
  };

  const handleRemoveQuestion = (index: number) => {
    if (draft.questions.length <= 1) return;
    setDraft((prev) => ({
      ...prev,
      questions: prev.questions.filter((_, i) => i !== index),
    }));
    setActiveQIndex((prev) => Math.max(0, prev >= index ? prev - 1 : prev));
    resetPreviewInteraction();
  };

  const handleMoveQuestion = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    if (target < 0 || target >= draft.questions.length) return;
    setDraft((prev) => {
      const list = [...prev.questions];
      const [item] = list.splice(index, 1);
      list.splice(target, 0, item);
      return { ...prev, questions: list };
    });
    setActiveQIndex(target);
  };

  const handleFileUpload = async (file: File) => {
    setUploading(true);
    setFeedback(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const backendOrigin = getActiveBackendOrigin();
      const res = await fetch(buildBackendApiUrl('/api/upload', backendOrigin), {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload mislukt');
      const mediaUrl =
        backendOrigin &&
        typeof data.url === 'string' &&
        data.url.startsWith('/') &&
        backendOrigin !== window.location.origin
          ? `${backendOrigin}${data.url}`
          : data.url;
      updateQuestion((q) => ({
        ...q,
        media: {
          ...q.media,
          type: data.mediaType,
          url: mediaUrl,
          title: data.title,
        },
      }));
      setFeedback({ kind: 'ok', text: `Bestand "${data.title}" geüpload en gekoppeld.` });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Bestand uploaden mislukt.',
      });
    } finally {
      setUploading(false);
    }
  };

  const handleSave = async (): Promise<Quiz | null> => {
    if (!draft.title.trim()) {
      setFeedback({ kind: 'err', text: 'Geef de quiz eerst een titel.' });
      return null;
    }
    setSaving(true);
    setFeedback(null);
    const saved = await onSaveQuiz(draft);
    setSaving(false);
    if (saved) {
      setSelectedQuizId(saved.id);
      setDraft(structuredClone(saved));
      setFeedback({ kind: 'ok', text: 'Quiz opgeslagen en direct klaar om te spelen.' });
      return saved;
    } else {
      setFeedback({ kind: 'err', text: 'Opslaan mislukt. Controleer de velden.' });
      return null;
    }
  };

  const handleSaveAndStartLive = async () => {
    const saved = await handleSave();
    if (saved) {
      onStartLiveQuiz(saved.id, saved);
    }
  };

  const handleExportJson = () => {
    const json = serializeQuizForExport(draft);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildQuizFilename(draft.title || 'quiz');
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFeedback({ kind: 'ok', text: `Quiz "${draft.title}" gedownload als .json-bestand.` });
  };

  const handleImportJsonFile = async (file: File) => {
    setFeedback(null);
    try {
      const text = await file.text();
      const imported = parseImportedQuizJson(text);
      const saved = (await onSaveQuiz(imported)) || imported;
      setSelectedQuizId(saved.id);
      setDraft(structuredClone(saved));
      setActiveQIndex(0);
      resetPreviewInteraction();
      setFeedback({
        kind: 'ok',
        text: `Quiz "${saved.title}" geïmporteerd (${saved.questions.length} vragen).`,
      });
    } catch (err) {
      setFeedback({
        kind: 'err',
        text: err instanceof Error ? err.message : 'Importeren van JSON-bestand is mislukt.',
      });
    }
  };

  const parsedPreview = currentQuestion
    ? parseMediaUrl(currentQuestion.media.url, currentQuestion.media.type)
    : { kind: 'none' as const, embedUrl: '', rawUrl: '' };

  // Build synthetic RoomSnapshot for WYSIWYG Question Preview
  const previewSnapshot: RoomSnapshot | null = useMemo(() => {
    if (!currentQuestion) return null;
    const isReveal = previewBeamerPhase === 'REVEAL_RESULT';
    const samplePlayers: PlayerState[] = [
      {
        id: 'prev-1',
        name: 'Jij (Preview)',
        connected: true,
        eliminated: false,
        eliminatedAtQuestion: null,
        eliminatedBeforeRound: false,
        currentAnswer:
          previewPlayerPicks[0] ?? currentQuestion.correctColors[0] ?? 'blue',
        selectedColors:
          previewPlayerPicks.length > 0
            ? previewPlayerPicks
            : currentQuestion.correctColors.length > 0
              ? [currentQuestion.correctColors[0]]
              : ['blue'],
        mixedHex: previewPlayerMix || currentQuestion.colorMix?.targetHex || '#F47212',
        estimateValue:
          previewPlayerEstimate ?? currentQuestion.estimation?.targetNumber ?? 100,
        lastMatchScore: 94,
        answeredAt: Date.now(),
        seed: 0.15,
      },
      {
        id: 'prev-2',
        name: 'Sanne',
        connected: true,
        eliminated: isReveal ? false : false,
        eliminatedAtQuestion: null,
        eliminatedBeforeRound: false,
        currentAnswer: currentQuestion.options[0]?.color || 'red',
        selectedColors: [currentQuestion.options[0]?.color || 'red'],
        mixedHex: '#F47212',
        estimateValue: (currentQuestion.estimation?.targetNumber ?? 100) + 4,
        lastMatchScore: 88,
        answeredAt: Date.now(),
        seed: 0.42,
      },
      {
        id: 'prev-3',
        name: 'Daan',
        connected: true,
        eliminated: isReveal,
        eliminatedAtQuestion: isReveal ? activeQIndex : null,
        eliminatedBeforeRound: false,
        currentAnswer: currentQuestion.options[1]?.color || 'yellow',
        selectedColors: [currentQuestion.options[1]?.color || 'yellow'],
        mixedHex: '#2563EB',
        estimateValue: (currentQuestion.estimation?.targetNumber ?? 100) - 35,
        lastMatchScore: 41,
        answeredAt: Date.now(),
        seed: 0.77,
      },
      {
        id: 'prev-4',
        name: 'Lotte',
        connected: true,
        eliminated: isReveal,
        eliminatedAtQuestion: isReveal ? activeQIndex : null,
        eliminatedBeforeRound: false,
        currentAnswer: currentQuestion.options[2]?.color || 'green',
        selectedColors: [currentQuestion.options[2]?.color || 'green'],
        mixedHex: '#16A84C',
        estimateValue: (currentQuestion.estimation?.targetNumber ?? 100) + 27,
        lastMatchScore: 52,
        answeredAt: Date.now(),
        seed: 0.91,
      },
    ];

    return {
      roomCode: 'DEMO',
      quiz: draft,
      phase: previewBeamerPhase,
      currentQuestionIndex: activeQIndex,
      isAutoEstimationActive: false,
      autoEstimationReady: false,
      sessionEstimationThreshold: draft.autoEstimation.fixedThreshold,
      answersLocked: false,
      wildcardActive: Boolean(currentQuestion.isWildcard),
      lastWildcardRevivedIds: [],
      liveCorrectColors: null,
      effectiveCorrectColors: currentQuestion.correctColors,
      liveTargetHex: null,
      effectiveTargetHex: currentQuestion.colorMix?.targetHex || null,
      liveMinMatchPercent: null,
      effectiveMinMatchPercent: currentQuestion.colorMix?.minMatchPercent ?? 75,
      liveTargetNumber: null,
      effectiveTargetNumber: currentQuestion.estimation?.targetNumber ?? null,
      players: samplePlayers,
      mediaPlayback: {
        command: 'pause',
        nonce: 0,
        showDuringResults:
          (currentQuestion.media.timing ??
            (currentQuestion.media.showAfterAnswer ? 'also_after' : 'question_only')) !==
          'question_only',
        spotlightMedia: false,
      },
      roundSummary: isReveal
        ? {
            questionIndex: activeQIndex,
            questionType: currentQuestion.questionType,
            effectiveCorrectColors: currentQuestion.correctColors,
            effectiveTargetHex: currentQuestion.colorMix?.targetHex || null,
            effectiveTargetNumber: currentQuestion.estimation?.targetNumber ?? null,
            survivorsCount: 2,
            newlyEliminatedCount: 2,
            totalEliminatedCount: 2,
            breakdown: {
              red: 1,
              blue: 1,
              yellow: 1,
              green: 1,
              orange: 0,
              purple: 0,
              pink: 0,
              cyan: 0,
              unanswered: 0,
            },
          }
        : null,
    };
  }, [
    currentQuestion,
    previewBeamerPhase,
    previewPlayerPicks,
    previewPlayerMix,
    previewPlayerEstimate,
    draft,
    activeQIndex,
  ]);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left column: Saved quizzes */}
        <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-slate-900">Jouw Quizzen</h2>
            <div className="flex items-center gap-1.5 shrink-0">
              <label
                data-testid="btn-import-quiz"
                className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer transition-colors whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Importeer</span>
                <input
                  data-testid="input-import-quiz"
                  type="file"
                  accept="application/json,.json"
                  className="sr-only"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleImportJsonFile(file);
                    e.target.value = '';
                  }}
                />
              </label>
              <button
                type="button"
                onClick={handleCreateNew}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
                <span>Nieuwe quiz</span>
              </button>
            </div>
          </div>

          {onSignInGoogle && (
            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-800 flex items-center gap-1.5">
                  <Cloud className="w-3.5 h-3.5 text-blue-600 shrink-0" aria-hidden="true" />
                  <span className="truncate">
                    {user ? `Cloud-sync: ${user.email || 'Ingelogd'}` : 'Opslaan in je eigen cloud'}
                  </span>
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {user
                    ? 'Quizzen worden bewaard op je account'
                    : 'Optioneel voor meerdere apparaten'}
                </p>
              </div>
              {user ? (
                <button
                  type="button"
                  onClick={onSignOutGoogle}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-100 shrink-0"
                >
                  <LogOut className="w-3 h-3" aria-hidden="true" />
                  <span>Uitloggen</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onSignInGoogle}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-300 text-[11px] font-semibold text-slate-800 hover:bg-slate-100 shrink-0"
                >
                  <LogIn className="w-3 h-3" aria-hidden="true" />
                  <span>Google login</span>
                </button>
              )}
            </div>
          )}

          <p className="text-[11px] text-slate-500 leading-relaxed bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
            Quizzen die je opslaat blijven automatisch bewaard in deze browser (vergelijkbaar met cookies). Gebruik <strong className="text-slate-700">Exporteer (.json)</strong> om een back-up te bewaren of op een andere computer te openen.
          </p>

          <ul className="divide-y divide-slate-100">
            {quizzes.map((q) => {
              const isSelected = q.id === selectedQuizId;
              return (
                <li key={q.id} className="py-3 first:pt-1 last:pb-1">
                  <div
                    className={`rounded-xl p-3 transition-colors ${
                      isSelected ? 'bg-slate-100' : 'hover:bg-slate-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => selectQuiz(q)}
                      className="w-full text-left"
                    >
                      <p className="font-semibold text-sm text-slate-900 truncate">{q.title}</p>
                      <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                        {q.questions.length} {q.questions.length === 1 ? 'vraag' : 'vragen'} ·{' '}
                        {q.autoEstimation?.triggerMode === 'off'
                          ? 'Geen auto-benadering'
                          : 'Auto-benadering aan'}
                      </p>
                    </button>

                    <div className="flex items-center gap-2 mt-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          if (q.id === draft.id) {
                            void handleSaveAndStartLive();
                          } else {
                            onStartLiveQuiz(q.id);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 transition-colors whitespace-nowrap"
                      >
                        <Play className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Start live</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDuplicate(q)}
                        aria-label={`Dupliceer ${q.title}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-700 hover:bg-white transition-colors whitespace-nowrap"
                      >
                        <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Kopieer</span>
                      </button>
                      {quizzes.length > 1 && (
                        <button
                          type="button"
                          onClick={() => onDeleteQuiz(q.id)}
                          aria-label={`Verwijder ${q.title}`}
                          className="ml-auto p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Right column: Quiz & Question programmer */}
        <section className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 p-6 space-y-6">
          {/* Quiz Header Fields */}
          <div className="flex flex-col gap-4 border-b border-slate-100 pb-5">
            <div className="space-y-3">
              <div>
                <label htmlFor="quiz-title" className="block text-xs font-semibold text-slate-600 mb-1">
                  Titel van de quiz
                </label>
                <input
                  id="quiz-title"
                  type="text"
                  value={draft.title}
                  onChange={(e) => setDraft((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="Bijv. Aardrijkskunde Hoofdstuk 4"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-display text-lg font-bold focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div>
                <label htmlFor="quiz-desc" className="block text-xs font-semibold text-slate-600 mb-1">
                  Korte toelichting (optioneel)
                </label>
                <input
                  id="quiz-desc"
                  type="text"
                  value={draft.description}
                  onChange={(e) => setDraft((prev) => ({ ...prev, description: e.target.value }))}
                  placeholder="Bijv. Klas 3B · Ronde met videofragmenten en kleurmengen"
                  className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                data-testid="btn-export-quiz"
                onClick={handleExportJson}
                className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                <span>Exporteer (.json)</span>
              </button>
              <button
                type="button"
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 text-white text-sm font-semibold hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Save className="w-4 h-4" aria-hidden="true" />
                <span>{saving ? 'Opslaan...' : 'Quiz opslaan'}</span>
              </button>
              <button
                type="button"
                onClick={() => void handleSaveAndStartLive()}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 transition-colors whitespace-nowrap"
              >
                <Play className="w-4 h-4" aria-hidden="true" />
                <span>Start live</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role="status"
              className={`px-4 py-3 rounded-xl text-sm font-medium ${
                feedback.kind === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Automatische Benadering instellingen */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Ruler className="w-4 h-4 text-slate-700" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">
                    Automatische Benadering (Finale-regel)
                  </h3>
                  <p className="text-xs text-slate-500">
                    {draft.autoEstimation.triggerMode === 'fixed'
                      ? `Start automatisch zodra er ${draft.autoEstimation.fixedThreshold} of minder spelers over zijn`
                      : draft.autoEstimation.triggerMode === 'variable'
                        ? `Wisselend moment: start automatisch tussen ${draft.autoEstimation.variableMin} en ${draft.autoEstimation.variableMax} overgebleven spelers`
                        : draft.autoEstimation.triggerMode === 'end_if_multiple'
                          ? 'Start automatisch na de laatste vraag als er meerdere winnaars over zijn'
                          : 'Uitgeschakeld (gebruik handmatige benaderingsvragen)'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAutoConfig((v) => !v)}
                aria-expanded={showAutoConfig}
                className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50"
              >
                {showAutoConfig ? 'Verberg instellingen' : 'Instellen'}
              </button>
            </div>

            {showAutoConfig && (
              <div className="border-t border-slate-200 pt-3 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'variable', label: 'Wisselend bereik' },
                      { id: 'fixed', label: 'Vast aantal of minder' },
                      { id: 'end_if_multiple', label: 'Aan het eind' },
                      { id: 'off', label: 'Uit' },
                    ] as { id: AutoEstimationTriggerMode; label: string }[]
                  ).map((mode) => (
                    <button
                      key={mode.id}
                      type="button"
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          autoEstimation: { ...prev.autoEstimation, triggerMode: mode.id },
                        }))
                      }
                      className={`px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
                        draft.autoEstimation.triggerMode === mode.id
                          ? 'bg-slate-900 border-slate-900 text-white'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>

                {draft.autoEstimation.triggerMode === 'fixed' && (
                  <div className="max-w-xs">
                    <label htmlFor="auto-fixed-threshold" className="block text-xs font-semibold text-slate-700 mb-1">
                      Start benadering bij dit aantal spelers of minder:
                    </label>
                    <input
                      id="auto-fixed-threshold"
                      type="number"
                      min={2}
                      max={30}
                      value={draft.autoEstimation.fixedThreshold}
                      onChange={(e) =>
                        setDraft((prev) => ({
                          ...prev,
                          autoEstimation: {
                            ...prev.autoEstimation,
                            fixedThreshold: Math.max(2, Number(e.target.value) || 2),
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono font-bold"
                    />
                  </div>
                )}

                {draft.autoEstimation.triggerMode === 'variable' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-w-md">
                    <div>
                      <label htmlFor="auto-var-min" className="block text-xs font-semibold text-slate-700 mb-1">
                        Minimaal aantal over
                      </label>
                      <input
                        id="auto-var-min"
                        type="number"
                        min={2}
                        max={25}
                        value={draft.autoEstimation.variableMin}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            autoEstimation: {
                              ...prev.autoEstimation,
                              variableMin: Math.max(2, Number(e.target.value) || 2),
                            },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono font-bold"
                      />
                    </div>
                    <div>
                      <label htmlFor="auto-var-max" className="block text-xs font-semibold text-slate-700 mb-1">
                        Maximaal aantal over
                      </label>
                      <input
                        id="auto-var-max"
                        type="number"
                        min={2}
                        max={30}
                        value={draft.autoEstimation.variableMax}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            autoEstimation: {
                              ...prev.autoEstimation,
                              variableMax: Math.max(
                                prev.autoEstimation.variableMin,
                                Number(e.target.value) || 2
                              ),
                            },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono font-bold"
                      />
                    </div>
                  </div>
                )}

                {draft.autoEstimation.triggerMode !== 'off' && (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                    <div className="sm:col-span-6">
                      <label htmlFor="auto-est-prompt" className="block text-xs font-semibold text-slate-700 mb-1">
                        Automatische benaderingsvraag
                      </label>
                      <input
                        id="auto-est-prompt"
                        type="text"
                        value={draft.autoEstimation.prompt}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            autoEstimation: { ...prev.autoEstimation, prompt: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="auto-est-target" className="block text-xs font-semibold text-slate-700 mb-1">
                        Juiste getal
                      </label>
                      <input
                        id="auto-est-target"
                        type="number"
                        step="any"
                        value={draft.autoEstimation.targetNumber}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            autoEstimation: {
                              ...prev.autoEstimation,
                              targetNumber: Number(e.target.value) || 0,
                            },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm font-mono font-bold"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="auto-est-unit" className="block text-xs font-semibold text-slate-700 mb-1">
                        Eenheid (optioneel)
                      </label>
                      <input
                        id="auto-est-unit"
                        type="text"
                        value={draft.autoEstimation.unit}
                        onChange={(e) =>
                          setDraft((prev) => ({
                            ...prev,
                            autoEstimation: { ...prev.autoEstimation, unit: e.target.value },
                          }))
                        }
                        placeholder="meter / km"
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-sm"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Question Tabs */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-700">
                Vragen ({draft.questions.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleAddQuestion('choice')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>+ Kleurvraag</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('colormix')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Palette className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>+ Kleurmengen</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion('estimation')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
                >
                  <Ruler className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>+ Benadering</span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {draft.questions.map((q, idx) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => {
                    setActiveQIndex(idx);
                    resetPreviewInteraction();
                  }}
                  className={`px-3.5 py-2 rounded-lg text-xs font-semibold tabular-nums transition-colors whitespace-nowrap ${
                    idx === activeQIndex
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  Vraag {idx + 1}
                  {q.questionType === 'colormix'
                    ? ' (Mengen)'
                    : q.questionType === 'estimation'
                      ? ' (Benadering)'
                      : ''}
                </button>
              ))}
            </div>
          </div>

          {/* Active Question Editor */}
          {currentQuestion && (
            <div className="border-t border-slate-100 pt-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono text-slate-500">
                    Vraag {activeQIndex + 1} van {draft.questions.length}
                  </span>
                  <button
                    type="button"
                    data-testid="btn-toggle-question-preview"
                    onClick={() => setPreviewOpen((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                      previewOpen
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-blue-50 border-blue-200 text-blue-700 hover:bg-blue-100'
                    }`}
                  >
                    <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{previewOpen ? 'Preview sluiten' : 'Vraag previewen'}</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={activeQIndex === 0}
                    onClick={() => handleMoveQuestion(activeQIndex, -1)}
                    aria-label="Verplaats vraag omhoog"
                    className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ArrowUp className="w-4 h-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    disabled={activeQIndex === draft.questions.length - 1}
                    onClick={() => handleMoveQuestion(activeQIndex, 1)}
                    aria-label="Verplaats vraag omlaag"
                    className="p-2 rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ArrowDown className="w-4 h-4" aria-hidden="true" />
                  </button>
                  {draft.questions.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveQuestion(activeQIndex)}
                      aria-label="Verwijder huidige vraag"
                      className="p-2 rounded-lg border border-rose-200 text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>

              {/* WYSIWYG Question Preview Panel */}
              {previewOpen && previewSnapshot && (
                <div
                  data-testid="question-preview-panel"
                  className="rounded-2xl border border-slate-300 bg-slate-100 p-4 space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5 bg-white p-1 rounded-lg border border-slate-200">
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('beamer')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                          previewDevice === 'beamer'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Monitor className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Presentatiescherm</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPreviewDevice('player')}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                          previewDevice === 'player'
                            ? 'bg-slate-900 text-white'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Speler Paaltje (test zelf)</span>
                      </button>
                    </div>

                    {previewDevice === 'beamer' && (
                      <div className="flex items-center gap-1 bg-white p-1 rounded-lg border border-slate-200">
                        {(
                          [
                            { id: 'QUESTION', label: 'Vraag' },
                            { id: 'MAP_CIRCLES', label: 'Rondjeskaart' },
                            { id: 'REVEAL_RESULT', label: 'Uitslag' },
                          ] as { id: RoomPhase; label: string }[]
                        ).map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => setPreviewBeamerPhase(p.id)}
                            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                              previewBeamerPhase === p.id
                                ? 'bg-blue-600 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {p.label}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {previewDevice === 'beamer' ? (
                    <BeamerView roomCode="DEMO" previewSnapshot={previewSnapshot} />
                  ) : (
                    <div className="max-w-sm mx-auto">
                      <PlayerPillarView
                        snapshot={{ ...previewSnapshot, phase: 'QUESTION' }}
                        player={{
                          ...previewSnapshot.players[0],
                          currentAnswer: previewPlayerPicks[0] ?? null,
                          selectedColors: previewPlayerPicks,
                          mixedHex: previewPlayerMix,
                          estimateValue: previewPlayerEstimate,
                        }}
                        connectionStatus="connected"
                        isPreview
                        onAnswer={(c) => {
                          if (currentQuestion.selectionRule === 'single') {
                            setPreviewPlayerPicks([c]);
                          } else {
                            setPreviewPlayerPicks((prev) =>
                              prev.includes(c) ? prev.filter((x) => x !== c) : [...prev, c]
                            );
                          }
                        }}
                        onColorMix={(hex) => setPreviewPlayerMix(hex)}
                        onEstimate={(val) => setPreviewPlayerEstimate(val)}
                        onLeave={() => {}}
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Question Type Selector */}
              <div className="space-y-2">
                <span className="block text-xs font-semibold text-slate-600">Type vraag</span>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      {
                        id: 'choice',
                        label: 'Kleurenkeuze',
                        sub: 'Tot 8 kleuren, 1 of meerdere keuzes',
                      },
                      {
                        id: 'colormix',
                        label: 'Kleur mengen',
                        sub: 'Scherm wordt mengpalet (verf of RGB)',
                      },
                      {
                        id: 'estimation',
                        label: 'Benadering',
                        sub: 'Getal schatten, dichtstbij blijft over',
                      },
                    ] as { id: QuestionType; label: string; sub: string }[]
                  ).map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => changeQuestionType(t.id)}
                      className={`p-3 rounded-xl border text-left transition-colors ${
                        currentQuestion.questionType === t.id
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <p className="text-sm font-bold">{t.label}</p>
                      <p
                        className={`text-xs mt-0.5 ${
                          currentQuestion.questionType === t.id ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        {t.sub}
                      </p>
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label htmlFor="q-prompt" className="block text-xs font-semibold text-slate-600 mb-1">
                    Vraagtekst (verschijnt groot op het presentatiescherm)
                  </label>
                  <textarea
                    id="q-prompt"
                    rows={2}
                    value={currentQuestion.prompt}
                    onChange={(e) =>
                      updateQuestion((q) => ({ ...q, prompt: e.target.value }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-slate-900 font-medium focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <div>
                  <label htmlFor="q-subtitle" className="block text-xs font-semibold text-slate-600 mb-1">
                    Ondertitel / instructie (optioneel)
                  </label>
                  <input
                    id="q-subtitle"
                    type="text"
                    value={currentQuestion.subtitle || ''}
                    onChange={(e) =>
                      updateQuestion((q) => ({ ...q, subtitle: e.target.value }))
                    }
                    placeholder="Bijv. Bekijk eerst het filmpje en kies daarna je kleur."
                    className="w-full px-3.5 py-2 rounded-xl border border-slate-200 text-sm text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>

                <label className="flex items-start gap-2.5 rounded-xl border border-amber-200 bg-amber-50/60 px-3.5 py-2.5 cursor-pointer">
                  <input
                    data-testid="toggle-question-wildcard"
                    type="checkbox"
                    checked={Boolean(currentQuestion.isWildcard)}
                    onChange={(e) =>
                      updateQuestion((q) => ({ ...q, isWildcard: e.target.checked }))
                    }
                    className="mt-0.5 w-4 h-4 rounded border-amber-300 text-amber-600 focus:ring-amber-500"
                  />
                  <span className="text-xs text-slate-800">
                    <strong className="font-semibold">Wildcard-vraag (optioneel):</strong>{' '}
                    Afgevallen spelers kunnen tijdens deze vraag meedoen om terug in het spel te
                    komen; huidige overlevers blijven veilig.
                  </span>
                </label>
              </div>

              {/* Media / Video attachment */}
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                    <Film className="w-4 h-4 text-slate-600" aria-hidden="true" />
                    <span>Filmpje of afbeelding toevoegen</span>
                  </div>
                  {currentQuestion.media.url && (
                    <button
                      type="button"
                      onClick={() =>
                        updateQuestion((q) => ({
                          ...q,
                          media: { type: 'none', url: '' },
                        }))
                      }
                      className="text-xs font-semibold text-rose-600 hover:underline"
                    >
                      Media verwijderen
                    </button>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-center">
                  <div className="sm:col-span-8">
                    <label htmlFor="q-media-url" className="sr-only">
                      YouTube-link of video-URL
                    </label>
                    <input
                      id="q-media-url"
                      type="text"
                      value={currentQuestion.media.url}
                      onChange={(e) => {
                        const url = e.target.value;
                        const parsed = parseMediaUrl(url);
                        updateQuestion((q) => ({
                          ...q,
                          media: { ...q.media, type: parsed.kind, url },
                        }));
                      }}
                      placeholder="Plak een YouTube-link, video-URL (.mp4) of upload hiernaast"
                      className="w-full px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-600"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="w-full min-h-[40px] px-3 py-2 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-800 flex items-center justify-center gap-2 cursor-pointer transition-colors">
                      <Upload className="w-4 h-4" aria-hidden="true" />
                      <span>{uploading ? 'Uploaden...' : 'Video / foto uploaden'}</span>
                      <input
                        type="file"
                        accept="video/*,image/*"
                        className="sr-only"
                        disabled={uploading}
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleFileUpload(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                {parsedPreview.kind !== 'none' && (
                  <div className="space-y-3">
                    <div className="aspect-video max-w-md rounded-xl overflow-hidden bg-black border border-slate-200">
                      {parsedPreview.kind === 'video' && (
                        <video src={parsedPreview.embedUrl} controls className="w-full h-full object-contain" />
                      )}
                      {parsedPreview.kind === 'youtube' && (
                        <iframe
                          src={parsedPreview.embedUrl}
                          title="Video voorbeeld"
                          className="w-full h-full border-0"
                        />
                      )}
                      {parsedPreview.kind === 'image' && (
                        <img
                          src={parsedPreview.embedUrl}
                          alt="Voorbeeld"
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain"
                        />
                      )}
                    </div>

                    {(() => {
                      const currentTiming: MediaDisplayTiming =
                        currentQuestion.media.timing ??
                        (currentQuestion.media.showAfterAnswer ? 'also_after' : 'question_only');
                      const timingOptions: {
                        id: MediaDisplayTiming;
                        label: string;
                        hint: string;
                      }[] = [
                        {
                          id: 'question_only',
                          label: 'Alleen bij vraag',
                          hint: 'Verdwijnt zodra de rondjeskaart komt',
                        },
                        {
                          id: 'also_after',
                          label: 'Vraag & uitslag',
                          hint: 'Blijft ook tijdens rondjes en uitslag zichtbaar',
                        },
                        {
                          id: 'after_reveal_only',
                          label: 'Pas na uitslag (geen spoilers)',
                          hint: 'Verborgen bij vraag & rondjes; verschijnt pas bij de uitslag',
                        },
                      ];
                      return (
                        <div className="space-y-2 max-w-2xl">
                          <span className="block text-xs font-semibold text-slate-700">
                            Wanneer is dit filmpje / deze afbeelding zichtbaar op het presentatiescherm?
                          </span>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {timingOptions.map((opt) => {
                              const active = currentTiming === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  data-testid={`media-timing-${opt.id}`}
                                  onClick={() =>
                                    updateQuestion((q) => ({
                                      ...q,
                                      media: {
                                        ...q.media,
                                        timing: opt.id,
                                        showAfterAnswer: opt.id !== 'question_only',
                                      },
                                    }))
                                  }
                                  className={`p-2.5 rounded-xl border text-left transition-colors ${
                                    active
                                      ? 'bg-slate-900 border-slate-900 text-white'
                                      : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-100'
                                  }`}
                                >
                                  <p className="text-xs font-bold">{opt.label}</p>
                                  <p
                                    className={`text-[11px] mt-0.5 leading-snug ${
                                      active ? 'text-slate-300' : 'text-slate-500'
                                    }`}
                                  >
                                    {opt.hint}
                                  </p>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })()}
                  </div>
                )}
              </div>

              {/* TYPE-SPECIFIC CONFIG: CHOICE (up to 8 colors + multi-select) */}
              {currentQuestion.questionType === 'choice' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-800">
                        Antwoordkleuren (2 tot 8 kleuren) & goede antwoord(en)
                      </h4>
                      <p className="text-xs text-slate-500">
                        Kies welke kleuren meedoen en vink één of meerdere goede antwoorden aan.
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {PILLAR_COLORS.map((c) => {
                        const active = currentQuestion.options.some((o) => o.color === c);
                        const meta = PILLAR_COLOR_META[c];
                        return (
                          <button
                            key={c}
                            type="button"
                            onClick={() => toggleOptionColor(c)}
                            className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                              active
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                            }`}
                          >
                            {meta.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Selection rule */}
                  <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <span className="text-xs font-semibold text-slate-700">
                      Antwoordkeuze voor leerlingen:
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          { id: 'single', label: '1 kleur kiezen' },
                          { id: 'multi_any', label: 'Meerdere keuzes (geen foute)' },
                          { id: 'multi_exact', label: 'Alle goede kleuren kiezen' },
                        ] as { id: SelectionRule; label: string }[]
                      ).map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() =>
                            updateQuestion((q) => ({ ...q, selectionRule: r.id }))
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            currentQuestion.selectionRule === r.id
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {r.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {currentQuestion.options.map((opt) => {
                      const meta = PILLAR_COLOR_META[opt.color];
                      const isCorrect = currentQuestion.correctColors.includes(opt.color);
                      return (
                        <div
                          key={opt.color}
                          className={`rounded-xl border p-3.5 flex flex-col gap-2.5 transition-colors ${
                            isCorrect
                              ? 'border-emerald-500 bg-emerald-50/40'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span
                                className="w-7 h-7 rounded-lg flex items-center justify-center shrink-0"
                                style={{
                                  backgroundColor: meta.bgHex,
                                  color: meta.lightText ? '#FFFFFF' : '#0F172A',
                                }}
                              >
                                <ColorShapeIcon color={opt.color} className="w-4 h-4" />
                              </span>
                              <span className="text-sm font-bold text-slate-900">
                                {meta.letter} · {meta.name}
                              </span>
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleCorrectColor(opt.color)}
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                                isCorrect
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                              }`}
                            >
                              <Check className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{isCorrect ? 'Goed antwoord' : 'Markeer als goed'}</span>
                            </button>
                          </div>

                          <input
                            type="text"
                            value={opt.label}
                            aria-label={`Antwoordtekst voor ${meta.name}`}
                            onChange={(e) =>
                              updateQuestion((q) => ({
                                ...q,
                                options: q.options.map((o) =>
                                  o.color === opt.color ? { ...o, label: e.target.value } : o
                                ),
                              }))
                            }
                            placeholder={`Tekst voor ${meta.name}`}
                            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                          />
                        </div>
                      );
                    })}
                  </div>

                  <label className="inline-flex items-center gap-2.5 pt-1 text-sm text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentQuestion.showLabelsOnBeamer}
                      onChange={(e) =>
                        updateQuestion((q) => ({
                          ...q,
                          showLabelsOnBeamer: e.target.checked,
                        }))
                      }
                      className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                    />
                    <span>Toon de antwoordkleuren en teksten op het presentatievenster</span>
                  </label>
                </div>
              )}

              {/* TYPE-SPECIFIC CONFIG: COLOR MIX */}
              {currentQuestion.questionType === 'colormix' && currentQuestion.colorMix && (
                <div className="rounded-xl border border-slate-200 p-4 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h4 className="text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Sparkles className="w-4 h-4 text-blue-600" aria-hidden="true" />
                      <span>Kleurmeng-instellingen</span>
                    </h4>

                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'paint', label: 'Verf (Rood/Geel/Blauw/Wit/Zwart)' },
                          { id: 'rgb', label: 'Licht (RGB)' },
                        ] as const
                      ).map((sys) => (
                        <button
                          key={sys.id}
                          type="button"
                          onClick={() =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: { ...q.colorMix!, system: sys.id },
                            }))
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                            currentQuestion.colorMix!.system === sys.id
                              ? 'bg-slate-900 border-slate-900 text-white'
                              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {sys.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-5">
                      <label htmlFor="mix-target-name" className="block text-xs font-semibold text-slate-600 mb-1">
                        Naam van de doelkleur
                      </label>
                      <input
                        id="mix-target-name"
                        type="text"
                        value={currentQuestion.colorMix.targetName}
                        onChange={(e) =>
                          updateQuestion((q) => ({
                            ...q,
                            colorMix: { ...q.colorMix!, targetName: e.target.value },
                          }))
                        }
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-semibold"
                      />
                    </div>
                    <div className="sm:col-span-3">
                      <label htmlFor="mix-target-hex" className="block text-xs font-semibold text-slate-600 mb-1">
                        Kies doelkleur
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          id="mix-target-hex"
                          type="color"
                          value={currentQuestion.colorMix.targetHex}
                          onChange={(e) =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: {
                                ...q.colorMix!,
                                targetHex: e.target.value.toUpperCase(),
                              },
                            }))
                          }
                          className="w-11 h-10 rounded-lg border border-slate-300 cursor-pointer"
                        />
                        <span className="font-mono text-xs text-slate-600">
                          {currentQuestion.colorMix.targetHex}
                        </span>
                      </div>
                    </div>
                    <div className="sm:col-span-4 flex flex-wrap gap-1.5">
                      {COLOR_MIX_PRESETS.map((preset) => (
                        <button
                          key={preset.hex}
                          type="button"
                          onClick={() =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: {
                                ...q.colorMix!,
                                targetHex: preset.hex,
                                targetName: preset.name,
                              },
                            }))
                          }
                          title={preset.name}
                          className="w-7 h-7 rounded-full border border-black/20 transition-transform hover:scale-110"
                          style={{ backgroundColor: preset.hex }}
                          aria-label={`Kies voorbeeld ${preset.name}`}
                        />
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                    <div className="space-y-2">
                      <span className="block text-xs font-semibold text-slate-700">
                        Wanneer blijft een speler over?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: { ...q.colorMix!, evalMode: 'min_percent' },
                            }))
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                            currentQuestion.colorMix.evalMode === 'min_percent'
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          Minimaal % match
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: { ...q.colorMix!, evalMode: 'top_n' },
                            }))
                          }
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border ${
                            currentQuestion.colorMix.evalMode === 'top_n'
                              ? 'bg-blue-600 border-blue-600 text-white'
                              : 'bg-white border-slate-200 text-slate-700'
                          }`}
                        >
                          Beste N mengers
                        </button>
                      </div>
                    </div>

                    {currentQuestion.colorMix.evalMode === 'min_percent' ? (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label htmlFor="mix-min-pct" className="text-xs font-semibold text-slate-700">
                            Hoe precies moet de kleur lijken? ({currentQuestion.colorMix.minMatchPercent}%)
                          </label>
                          <div className="flex items-center gap-1">
                            {[
                              { label: 'Soepel (55%)', val: 55 },
                              { label: 'Normaal (65%)', val: 65 },
                              { label: 'Streng (80%)', val: 80 },
                            ].map((preset) => (
                              <button
                                key={preset.val}
                                type="button"
                                onClick={() =>
                                  updateQuestion((q) => ({
                                    ...q,
                                    colorMix: {
                                      ...q.colorMix!,
                                      minMatchPercent: preset.val,
                                    },
                                  }))
                                }
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border ${
                                  currentQuestion.colorMix?.minMatchPercent === preset.val
                                    ? 'bg-slate-900 border-slate-900 text-white'
                                    : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                                }`}
                              >
                                {preset.label}
                              </button>
                            ))}
                          </div>
                        </div>
                        <input
                          id="mix-min-pct"
                          type="range"
                          min={35}
                          max={95}
                          value={currentQuestion.colorMix.minMatchPercent}
                          onChange={(e) =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: {
                                ...q.colorMix!,
                                minMatchPercent: Number(e.target.value),
                              },
                            }))
                          }
                          className="w-full accent-blue-600"
                        />
                      </div>
                    ) : (
                      <div>
                        <label htmlFor="mix-top-n" className="block text-xs font-semibold text-slate-700 mb-1">
                          Aantal beste mengers dat doorgaat
                        </label>
                        <input
                          id="mix-top-n"
                          type="number"
                          min={1}
                          max={30}
                          value={currentQuestion.colorMix.topNCount}
                          onChange={(e) =>
                            updateQuestion((q) => ({
                              ...q,
                              colorMix: {
                                ...q.colorMix!,
                                topNCount: Math.max(1, Number(e.target.value) || 1),
                              },
                            }))
                          }
                          className="w-32 px-3 py-1.5 rounded-lg border border-slate-300 font-mono text-sm font-bold"
                        />
                      </div>
                    )}
                  </div>

                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={currentQuestion.colorMix.hideTargetPreviewOnQuestion}
                      onChange={(e) =>
                        updateQuestion((q) => ({
                          ...q,
                          colorMix: {
                            ...q.colorMix!,
                            hideTargetPreviewOnQuestion: e.target.checked,
                          },
                        }))
                      }
                      className="w-4 h-4 rounded border-slate-300 text-blue-600"
                    />
                    <span>Verberg het exacte kleurvoorbeeld tijdens het mengen (mengen op gevoel)</span>
                  </label>
                </div>
              )}

              {/* TYPE-SPECIFIC CONFIG: ESTIMATION */}
              {currentQuestion.questionType === 'estimation' && currentQuestion.estimation && (
                <div className="rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label htmlFor="est-target" className="block text-xs font-semibold text-slate-700 mb-1">
                      Juiste getal
                    </label>
                    <input
                      id="est-target"
                      type="number"
                      step="any"
                      value={currentQuestion.estimation.targetNumber}
                      onChange={(e) =>
                        updateQuestion((q) => ({
                          ...q,
                          estimation: {
                            ...q.estimation!,
                            targetNumber: Number(e.target.value) || 0,
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm font-bold"
                    />
                  </div>
                  <div>
                    <label htmlFor="est-unit" className="block text-xs font-semibold text-slate-700 mb-1">
                      Eenheid (optioneel)
                    </label>
                    <input
                      id="est-unit"
                      type="text"
                      value={currentQuestion.estimation.unit}
                      onChange={(e) =>
                        updateQuestion((q) => ({
                          ...q,
                          estimation: { ...q.estimation!, unit: e.target.value },
                        }))
                      }
                      placeholder="km / jaar / %"
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                    />
                  </div>
                  <div>
                    <label htmlFor="est-keep" className="block text-xs font-semibold text-slate-700 mb-1">
                      Aantal overlevers (dichtstbij)
                    </label>
                    <input
                      id="est-keep"
                      type="number"
                      min={1}
                      max={30}
                      value={currentQuestion.estimation.keepTopCount}
                      onChange={(e) =>
                        updateQuestion((q) => ({
                          ...q,
                          estimation: {
                            ...q.estimation!,
                            keepTopCount: Math.max(1, Number(e.target.value) || 1),
                          },
                        }))
                      }
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-sm font-bold"
                    />
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
