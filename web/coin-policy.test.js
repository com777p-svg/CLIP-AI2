import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLUE_COIN,
  YELLOW_COIN,
  SUBSCRIBER_DAILY_BLUE_COINS,
  CREATED_CLIP_MIN_SECONDS,
  CREATED_CLIP_MAX_SECONDS,
  BLUE_COIN_WATERMARK_PRICES,
  getCoinWalletShape,
  getMonthlySubscriberBenefits,
  buildDailyBlueGrant,
  quoteBlueCoinWatermarkRemoval,
  canCreateClip,
  canRemoveWatermark
} from './coin-policy.js';

test('yellow and blue currencies remain separate', () => {
  assert.equal(YELLOW_COIN, 'yellow');
  assert.equal(BLUE_COIN, 'blue');
  assert.deepEqual(getCoinWalletShape({ yellow: 7, blue: 25 }), { yellow: 7, blue: 25 });
  assert.deepEqual(getCoinWalletShape({ yellow: -2, blue: 'not-a-number' }), { yellow: 0, blue: 0 });
});

test('one yellow coin represents one creation operation for non-subscribers', () => {
  assert.deepEqual(canCreateClip({ yellowBalance: 1 }), {
    allowed: true, payment: 'yellow-coin', yellowCoinsToSpend: 1
  });
  assert.equal(canCreateClip({ yellowBalance: 0 }).allowed, false);
  assert.equal(CREATED_CLIP_MIN_SECONDS, 10);
  assert.equal(CREATED_CLIP_MAX_SECONDS, 15);
});

test('active monthly subscriber has unlimited yellow creation and 200 blue coins per day', () => {
  const benefits = getMonthlySubscriberBenefits({ isActiveMonthlySubscriber: true });
  assert.equal(benefits.yellowCreation, 'unlimited');
  assert.equal(benefits.blueDailyGrant, SUBSCRIBER_DAILY_BLUE_COINS);
  assert.equal(benefits.blueCoinsAccumulate, true);
  assert.deepEqual(canCreateClip({ isActiveMonthlySubscriber: true, yellowBalance: 0 }), {
    allowed: true, payment: 'subscriber-unlimited-yellow'
  });
});

test('inactive monthly subscriber receives no future daily grant', () => {
  assert.equal(getMonthlySubscriberBenefits({ isActiveMonthlySubscriber: false }).blueDailyGrant, 0);
  assert.equal(buildDailyBlueGrant({
    subscriptionId: 'sub_123', eligibleDay: '2026-12-06', isActiveMonthlySubscriber: false
  }), null);
});

test('daily blue grant has a stable idempotency key and never expires', () => {
  const input = { subscriptionId: 'sub_123', eligibleDay: '2026-12-06', isActiveMonthlySubscriber: true };
  const first = buildDailyBlueGrant(input);
  const second = buildDailyBlueGrant(input);
  assert.deepEqual(first, second);
  assert.equal(first.currency, BLUE_COIN);
  assert.equal(first.amount, 200);
  assert.equal(first.expiresAt, null);
  assert.equal(first.idempotencyKey, 'subscription-blue-daily:sub_123:2026-12-06');
});

test('invalid subscription IDs and calendar dates cannot create grants', () => {
  assert.equal(buildDailyBlueGrant({ subscriptionId: '', eligibleDay: '2026-12-06', isActiveMonthlySubscriber: true }), null);
  assert.equal(buildDailyBlueGrant({ subscriptionId: 'sub_1', eligibleDay: '2026-02-30', isActiveMonthlySubscriber: true }), null);
});

test('watermark price stays disabled until the owner approves a price table', () => {
  assert.equal(BLUE_COIN_WATERMARK_PRICES, null);
  assert.equal(quoteBlueCoinWatermarkRemoval(10), null);
  assert.deepEqual(canRemoveWatermark({ blueBalance: 1000, durationSeconds: 10 }), {
    allowed: false, cost: null, reason: 'pricing-not-configured'
  });
});
