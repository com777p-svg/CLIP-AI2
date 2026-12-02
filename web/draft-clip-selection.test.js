import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDraftClipRanges } from './draft-clip-selection.js';

test('selects strongest non-overlapping suggestions and adds context padding', () => {
  const result = buildDraftClipRanges([
    { start: 20, end: 28, heuristicScore: 62, text: 'medium' },
    { start: 22, end: 29, heuristicScore: 91, text: 'strong' },
    { start: 60, end: 70, heuristicScore: 84, text: 'another' }
  ], 100);
  assert.equal(result.length, 2);
  assert.deepEqual(result.map(item => [item.start, item.end]), [[20.5, 31], [58.5, 72]]);
  assert.deepEqual(result.map(item => item.heuristicScore), [91, 84]);
});

test('clamps ranges to source duration and respects maximum clip count', () => {
  const result = buildDraftClipRanges([
    { start: 0, end: 7, heuristicScore: 99 },
    { start: 25, end: 33, heuristicScore: 90 },
    { start: 55, end: 63, heuristicScore: 80 }
  ], 60, { maxClips: 2 });
  assert.equal(result.length, 2);
  assert.equal(result[0].start, 0);
  assert.equal(result[1].end, 35);
});

test('rejects invalid ranges and low-confidence heuristic suggestions', () => {
  const result = buildDraftClipRanges([
    { start: 10, end: 9, heuristicScore: 100 },
    { start: 10, end: 15, heuristicScore: 20 },
    { start: 20, end: 24, heuristicScore: 99 }
  ], 50);
  assert.deepEqual(result, []);
});

test('validates source duration and suggestions input', () => {
  assert.throws(() => buildDraftClipRanges([], 0), /durationSeconds must be positive/);
  assert.throws(() => buildDraftClipRanges({}, 20), /suggestions must be an array/);
});
