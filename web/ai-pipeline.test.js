import test from 'node:test';
import assert from 'node:assert/strict';
import { createBilingualSubtitleTracks, rankAndSelectClips, buildBilingualProjectManifest } from './ai-pipeline.js';

test('creates Arabic and English subtitle tracks from one Arabic transcript', () => {
  const tracks = createBilingualSubtitleTracks([
    { start: 0, end: 2, originalText: 'مرحبا كيف حالكم', translatedText: 'Hello, how are you?' }
  ], 'ar');
  assert.equal(tracks.sourceTrack.language, 'ar');
  assert.equal(tracks.sourceTrack.segments[0].text, 'مرحبا كيف حالكم');
  assert.equal(tracks.translatedTrack.language, 'en');
  assert.equal(tracks.translatedTrack.segments[0].text, 'Hello, how are you?');
  assert.equal(tracks.audio.dubbing, false);
  assert.equal(tracks.audio.mode, 'preserve-original');
});

test('ranks candidates and avoids nearby duplicate moments', () => {
  const metrics = { hookStrength: .95, storyClarity: .9, curiosity: .9, emotionalImpact: .8,
    standaloneContext: .95, audioClarity: .9, visualQuality: .9 };
  const result = rankAndSelectClips([
    { id: 'a', start: 10, end: 35, metrics },
    { id: 'b', start: 20, end: 42, metrics },
    { id: 'c', start: 300, end: 330, metrics: { ...metrics, hookStrength: .7 } }
  ], { maxClips: 5, minScore: 55, minGapSeconds: 20 });
  assert.equal(result.selected[0].id, 'a');
  assert.equal(result.selected.some((clip) => clip.id === 'b'), false);
  assert.equal(result.selected.some((clip) => clip.id === 'c'), true);
});

test('builds two outputs from one analysis and preserves original audio', () => {
  const manifest = buildBilingualProjectManifest({
    sourceLanguage: 'en',
    transcript: [{ start: 1, end: 3, originalText: 'Good morning', translatedText: 'صباح الخير' }],
    selectedClips: [{ id: 'clip-1', start: 1, end: 3, editorialScore: 91 }]
  });
  assert.equal(manifest.analysisPasses, 1);
  assert.equal(manifest.outputs.length, 2);
  assert.equal(manifest.outputs[0].audio, 'original');
  assert.equal(manifest.outputs[1].audio, 'original');
  assert.equal(manifest.audioPolicy.dubbing, false);
});
test('skips malformed candidates instead of aborting the whole ranking', () => {
  const metrics = { hookStrength: .9, storyClarity: .8 };
  const result = rankAndSelectClips([
    { id: 'valid', start: 0, end: 20, metrics },
    { id: 'bad-range', start: 12, end: 10, metrics },
    { id: 'bad-metrics', start: 30, end: 50, metrics: {} }
  ], { minScore: 0, minGapSeconds: 0 });
  assert.equal(result.selected.length, 1);
  assert.equal(result.selected[0].id, 'valid');
  assert.equal(result.rejectedInvalid, 2);
});

test('honors zero minScore and zero minGap options', () => {
  const metrics = { hookStrength: .1 };
  const result = rankAndSelectClips([
    { id: 'first', start: 0, end: 10, metrics },
    { id: 'second', start: 10, end: 20, metrics }
  ], { minScore: 0, minGapSeconds: 0, maxClips: 2 });
  assert.equal(result.selected.length, 2);
});


import { fuseBrainAnalyses } from './ai-pipeline.js';

test('fuses provider moments with our local transcript and scene signals', () => {
  const result = fuseBrainAnalyses({
    localMoments: [
      { id: 'local-1', start: 10, end: 30, score: 80, excerpt: 'local transcript excerpt', reason: 'transcript cue + scene change' },
      { id: 'local-2', start: 90, end: 110, score: 90, excerpt: 'another local moment', reason: 'local cue' }
    ],
    providerMoments: [
      { id: 'provider-1', start: 12, end: 28, confidence: 0.8, summary: 'provider summary', reason: 'semantic text analysis' }
    ],
    minGapSeconds: 5
  });
  assert.equal(result.corroboratedMoments, 1);
  assert.equal(result.localOnlyMoments, 1);
  assert.equal(result.moments[0].fusion, 'provider-plus-local');
  assert.equal(result.moments[0].localSignalScore, 80);
  assert.ok(result.moments.some(item => item.fusion === 'local-only'));
});

test('provider-only result remains clearly marked when local engine has no matching moment', () => {
  const result = fuseBrainAnalyses({
    localMoments: [],
    providerMoments: [{ start: 1, end: 8, confidence: 0.7, summary: 'AI summary' }]
  });
  assert.equal(result.moments[0].fusion, 'provider-only');
  assert.equal(result.moments[0].score, 70);
});


import { createEditorialExample, applyEditorialLearning, summarizeEditorialExperience } from './editorial-learning.js';

test('learns from a successful exported edit and boosts similar future moments', () => {
  const example = createEditorialExample({
    rating: 'strong',
    moments: [{ start: 10, end: 28, excerpt: 'final dramatic victory and celebration', score: 82 }],
    edit: { aspectRatio: '9:16', quality: 720, framing: 'cover', fps: 30, brightness: 0.05, contrast: 1.1, saturation: 1.15, hasMusic: true, musicVolume: 0.2, clipCount: 1, totalDuration: 18 }
  });
  const ranked = applyEditorialLearning([
    { start: 30, end: 48, excerpt: 'dramatic victory and celebration at the end', score: 60 },
    { start: 50, end: 68, excerpt: 'quiet introduction and explanation', score: 60 }
  ], [example]);
  assert.ok(ranked[0].score > 60);
  assert.equal(ranked[0].editorialLearning.strongestExample, 'strong');
  assert.equal(summarizeEditorialExperience([example]).preferredAspectRatio, '9:16');
});

test('weak exported edits become negative learning examples', () => {
  const example = createEditorialExample({
    rating: 'weak',
    moments: [{ start: 0, end: 20, excerpt: 'slow introduction with no payoff' }],
    edit: { aspectRatio: '16:9', framing: 'contain', quality: 720, fps: 30 }
  });
  const ranked = applyEditorialLearning([{ start: 2, end: 22, excerpt: 'slow introduction without a payoff', score: 75 }], [example]);
  assert.ok(ranked[0].score < 75);
});
