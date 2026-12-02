import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCreatorContentPackage, CONTENT_LANGUAGES } from './content-package.js';

const selectedClips = [{ id: 'clip-1', start: 12.5, end: 38, editorialScore: 92.4 }];
const localizedCopy = {
  'clip-1': {
    ar: {
      title: 'لحظة لا تُصدق',
      description: 'ملخص قصير للمقطع.',
      hookVariants: ['انتظر ما سيحدث!', 'لم يتوقع أحد هذه النتيجة'],
      hashtags: ['#ألعاب', '#مقاطع']
    },
    en: {
      title: 'An unbelievable moment',
      description: 'A short summary of the clip.',
      hookVariants: ['Wait for what happens next!', 'Nobody expected this result'],
      hashtags: ['#gaming', '#shorts']
    }
  }
};

test('content package contains exactly Arabic and English versions', () => {
  const result = buildCreatorContentPackage({
    projectTitle: 'Creator project',
    selectedClips,
    localizedCopy,
    platformRecommendations: [
      { platform: 'tiktok', aspectRatio: '9:16', rationale: 'Vertical short-form format.' },
      { platform: 'youtube', aspectRatio: '16:9', rationale: 'Horizontal full-length version.' }
    ]
  });
  assert.deepEqual(result.supportedLanguages, ['ar', 'en']);
  assert.deepEqual(CONTENT_LANGUAGES, ['ar', 'en']);
  assert.equal(result.clips[0].languageVersions.ar.title, 'لحظة لا تُصدق');
  assert.equal(result.clips[0].languageVersions.en.title, 'An unbelievable moment');
  assert.equal(result.clips[0].languageVersions.ar.audio, 'original');
  assert.equal(result.clips[0].languageVersions.en.audio, 'original');
  assert.equal(result.audioPolicy.dubbing, false);
  assert.equal(result.platformRecommendations.length, 2);
});

test('rejects any third language instead of silently adding it', () => {
  const copyWithExtraLanguage = {
    'clip-1': { ...localizedCopy['clip-1'], fr: { title: 'Bonjour' } }
  };
  assert.throws(() => buildCreatorContentPackage({
    projectTitle: 'Creator project', selectedClips, localizedCopy: copyWithExtraLanguage
  }), /exactly the supported languages/);
});

test('rejects missing Arabic or English output', () => {
  assert.throws(() => buildCreatorContentPackage({
    projectTitle: 'Creator project',
    selectedClips,
    localizedCopy: { 'clip-1': { ar: localizedCopy['clip-1'].ar } }
  }), /exactly the supported languages/);
});

test('rejects duplicate clips and invalid time ranges', () => {
  assert.throws(() => buildCreatorContentPackage({
    projectTitle: 'Creator project',
    selectedClips: [...selectedClips, ...selectedClips],
    localizedCopy
  }), /Duplicate clip id/);
  assert.throws(() => buildCreatorContentPackage({
    projectTitle: 'Creator project',
    selectedClips: [{ id: 'clip-1', start: 40, end: 38 }],
    localizedCopy
  }), /Invalid time range/);
});

test('rejects dubbing and unsupported publishing platforms', () => {
  assert.throws(() => buildCreatorContentPackage({
    projectTitle: 'Creator project', selectedClips, localizedCopy, sourceAudio: 'dubbed'
  }), /preserves the original audio/);
  assert.throws(() => buildCreatorContentPackage({
    projectTitle: 'Creator project', selectedClips, localizedCopy,
    platformRecommendations: [{ platform: 'unknown', aspectRatio: '9:16', rationale: 'test' }]
  }), /Unsupported platform/);
});
