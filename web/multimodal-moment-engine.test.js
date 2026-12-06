import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeMomentCandidates } from './multimodal-moment-engine.js';

const segments = [
  { start: 0, end: 5, text: 'Wait, wait! This is amazing and unbelievable!' },
  { start: 5, end: 12, text: 'I cannot believe we actually won the final round!' },
  { start: 40, end: 47, text: 'Here is the secret trick that nobody noticed.' },
  { start: 47, end: 55, text: 'That was an incredible result.' }
];

test('ranks transcript candidates and records nearby visual evidence', () => {
  const result = analyzeMomentCandidates(segments, [
    { time: 8, visualChangeScore: 0.42 },
    { time: 52, visualChangeScore: 0.31 }
  ]);
  assert.equal(result.status, 'multi-signal-heuristic');
  assert.equal(result.sceneSignals, 2);
  assert.ok(result.moments.length > 0);
  assert.ok(result.moments.every(item => item.score >= 0 && item.score <= 100));
  assert.ok(result.moments.some(item => item.visualSupportCount > 0));
});

test('does not claim visual analysis when no scene scan is supplied', () => {
  const result = analyzeMomentCandidates(segments);
  assert.equal(result.status, 'transcript-only-heuristic');
  assert.equal(result.sceneSignals, 0);
  assert.ok(result.moments.every(item => item.visualSupportCount === 0));
});

test('rejects missing transcript data', () => {
  assert.throws(() => analyzeMomentCandidates([]), /Transcript segments/);
});
