import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQuizFilename,
  parseImportedQuizJson,
  serializeQuizForExport,
} from './quizExport.ts';
import type { Quiz } from './types.ts';

function makeSampleQuiz(): Quiz {
  const now = new Date().toISOString();
  return {
    id: 'quiz-sample',
    title: 'Aardrijkskunde & Kleurmengen 3B',
    description: 'Voorbeeldquiz met Wildcard',
    createdAt: now,
    updatedAt: now,
    autoEstimation: {
      triggerMode: 'variable',
      fixedThreshold: 4,
      variableMin: 2,
      variableMax: 5,
      prompt: 'Hoeveel km?',
      subtitle: '',
      targetNumber: 120,
      unit: 'km',
      keepTopCount: 1,
    },
    questions: [
      {
        id: 'q1',
        questionType: 'choice',
        prompt: 'Welke kleur hoort bij Noord?',
        subtitle: '',
        media: { type: 'none', url: '' },
        options: [
          { color: 'red', label: 'Rood' },
          { color: 'blue', label: 'Blauw' },
        ],
        correctColors: ['blue'],
        selectionRule: 'single',
        showLabelsOnBeamer: true,
        isWildcard: true,
      },
    ],
  };
}

test('buildQuizFilename creates clean .json filenames', () => {
  assert.equal(
    buildQuizFilename('Aardrijkskunde & Kleurmengen 3B'),
    'paaltjesquiz-aardrijkskunde-kleurmengen-3b.json'
  );
  assert.equal(buildQuizFilename('   '), 'paaltjesquiz-quiz.json');
});

test('serializeQuizForExport and parseImportedQuizJson round-trip quizzes with Wildcard flag', () => {
  const original = makeSampleQuiz();
  const json = serializeQuizForExport(original);
  const imported = parseImportedQuizJson(json);

  assert.notEqual(imported.id, original.id);
  assert.match(imported.title, /Aardrijkskunde & Kleurmengen 3B \(geïmporteerd\)/);
  assert.equal(imported.questions.length, 1);
  assert.equal(imported.questions[0].isWildcard, true);
  assert.deepEqual(imported.questions[0].correctColors, ['blue']);
});

test('parseImportedQuizJson rejects malformed JSON or missing titles', () => {
  assert.throws(() => parseImportedQuizJson('{broken json'), /Ongeldig JSON-bestand/);
  assert.throws(
    () => parseImportedQuizJson(JSON.stringify({ title: '', questions: [{}] })),
    /mist een geldige titel/
  );
  assert.throws(
    () => parseImportedQuizJson(JSON.stringify({ title: 'Leeg', questions: [] })),
    /bevat geen vragen/
  );
});
