import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GITHUB_PAGES_URL,
  buildBackendApiUrl,
  buildBackendWsUrl,
  buildGithubBeamerUrl,
  buildGithubJoinUrl,
  resolveBackendOrigin,
} from './links.ts';

test('buildGithubJoinUrl always targets johub55.github.io/quizzer/ and encodes room', () => {
  const localUrl = buildGithubJoinUrl('k7mp', 'http://localhost:3000', '');
  assert.equal(localUrl, `${GITHUB_PAGES_URL}?room=K7MP`);

  const hostedUrl = buildGithubJoinUrl(
    'ab12',
    'https://ais-pre-demo.europe-west2.run.app',
    ''
  );
  assert.equal(hostedUrl, `${GITHUB_PAGES_URL}?room=AB12`);
});

test('buildGithubBeamerUrl builds GitHub Pages beamer URL cleanly', () => {
  const url = buildGithubBeamerUrl('x9yz', 'http://localhost:3000', '');
  assert.equal(url, `${GITHUB_PAGES_URL}?mode=beamer&room=X9YZ`);
});

test('resolveBackendOrigin detects static GitHub Pages vs explicit ?server= vs own server', () => {
  assert.equal(resolveBackendOrigin('', 'https://johub55.github.io', ''), null);
  assert.equal(
    resolveBackendOrigin('?server=https://my-quiz-server.run.app', 'https://johub55.github.io', ''),
    'https://my-quiz-server.run.app'
  );
  assert.equal(
    resolveBackendOrigin('', 'http://localhost:3000', ''),
    'http://localhost:3000'
  );
});

test('buildBackendApiUrl and buildBackendWsUrl build valid API and WebSocket URLs', () => {
  assert.equal(buildBackendApiUrl('/api/quizzes', null), './api/quizzes');
  assert.equal(
    buildBackendApiUrl('/api/rooms/ABCD', 'https://example.run.app'),
    'https://example.run.app/api/rooms/ABCD'
  );
  assert.equal(buildBackendWsUrl(null), null);
  assert.equal(buildBackendWsUrl('https://example.run.app'), 'wss://example.run.app/ws');
  assert.equal(buildBackendWsUrl('http://localhost:3000'), 'ws://localhost:3000/ws');
});
