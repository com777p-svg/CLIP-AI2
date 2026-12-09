import test from 'node:test';
import assert from 'node:assert/strict';
import { FREE_EXPORT_MAX_SECONDS, WATERMARK_AD_REDEMPTION_COST, getFreeExportPlan, getCoinBalance } from './export-entitlements.js';

const clips = [
  { id: 'a', start: 4, end: 44, duration: 60 },
  { id: 'b', start: 0, end: 8, duration: 8 }
];

test('free export selects only the chosen clip and caps it at 15 seconds', () => {
  const plan = getFreeExportPlan({ clips, selectedClipId: 'a' });
  assert.equal(plan.allowed, true);
  assert.equal(plan.clips.length, 1);
  assert.equal(plan.clips[0].start, 4);
  assert.equal(plan.clips[0].end, 19);
  assert.equal(plan.maxSeconds, FREE_EXPORT_MAX_SECONDS);
});

test('free export includes watermark and declares ad requirement without pretending an ad provider exists', () => {
  const plan = getFreeExportPlan({ clips, selectedClipId: 'b' });
  assert.equal(plan.watermark, true);
  assert.equal(plan.adRequired, true);
  assert.equal(plan.adProviderReady, false);
});

test('empty or invalid selections cannot export', () => {
  assert.equal(getFreeExportPlan({ clips: [] }).allowed, false);
  assert.equal(getFreeExportPlan({ clips: [{ id: 'bad', start: 8, end: 8 }], selectedClipId: 'bad' }).allowed, false);
});

test('subscriber plan is not subject to free watermark or duration cap', () => {
  const plan = getFreeExportPlan({ isSubscriber: true, clips, selectedClipId: 'a' });
  assert.equal(plan.tier, 'subscriber');
  assert.equal(plan.watermark, false);
  assert.equal(plan.adRequired, false);
  assert.equal(plan.clips.length, 2);
});

test('coin redemption remains undefined until pricing is approved', () => {
  assert.equal(WATERMARK_AD_REDEMPTION_COST, null);
});

test('coin balance is never trusted from browser storage before server wallet integration', () => {
  const fakeStorage = { getItem: () => '999999' };
  assert.equal(getCoinBalance(fakeStorage), 0);
});


test('closed beta allows one watermarked 15-second export without an ad provider', () => {
  const plan = getFreeExportPlan({ clips, selectedClipId: 'a', betaMode: true });
  assert.equal(plan.allowed, true);
  assert.equal(plan.betaMode, true);
  assert.equal(plan.adRequired, false);
  assert.equal(plan.adProviderReady, true);
  assert.equal(plan.watermark, true);
  assert.equal(plan.clips.length, 1);
  assert.equal(plan.clips[0].end - plan.clips[0].start, 15);
});

test('normal free tier still requires an ad outside closed beta', () => {
  const plan = getFreeExportPlan({ clips, selectedClipId: 'a', betaMode: false });
  assert.equal(plan.adRequired, true);
  assert.equal(plan.adProviderReady, false);
});
