import test from 'node:test';
import assert from 'node:assert/strict';
import { buildBrainReview, buildEditableCreatorDraft, buildCreatorPackageDraft } from './brain-workflow.js';

test('brain review marks transcript results as heuristic and preserves timestamps', () => {
  const result = buildBrainReview({ segments: [
    { start: 1, end: 4, text: 'Wait for it, this is amazing!' },
    { start: 5, end: 8, text: 'The result was incredible and unexpected.' },
    { start: 9, end: 12, text: 'That was the best moment of the entire game!' }
  ] });
  assert.equal(result.status, 'transcript-only-heuristic');
  assert.ok(result.sourceSegments === 3);
  assert.ok(Array.isArray(result.moments));
  assert.equal(result.sceneSignals, 0);
  assert.ok(result.moments.every(moment => Number.isFinite(moment.score)));
  assert.match(result.warning, /قابلة للمراجعة/);
});

test('creator draft includes Arabic and English editable copy and original audio policy', () => {
  const draft = buildEditableCreatorDraft({
    projectTitle: 'Gaming',
    moment: { id: 'm1', start: 10, end: 25, excerpt: 'A surprising final move' }
  });
  assert.equal(draft.arabic.title, 'لحظة من Gaming');
  assert.equal(draft.english.title, 'A moment from Gaming');
  assert.equal(draft.aspectRatio, '9:16');
  assert.equal(draft.status, 'editable-template');
});

test('package requires moments and preserves source audio', () => {
  const pack = buildCreatorPackageDraft({
    projectTitle: 'Test',
    moments: [{ id: 'm1', start: 2, end: 12, excerpt: 'test' }]
  });
  assert.equal(pack.audio, 'original');
  assert.deepEqual(pack.languages, ['ar', 'en']);
  assert.throws(() => buildCreatorPackageDraft({ moments: [] }), /At least one/);
});
