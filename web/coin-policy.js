/**
 * CLIP AI coin policy.
 *
 * Pure domain rules only: this module does not store balances, grant coins,
 * authenticate subscriptions, or authorize exports. Production grants and
 * redemptions must be executed by a trusted server-side ledger.
 */

export const YELLOW_COIN = 'yellow';
export const BLUE_COIN = 'blue';

export const SUBSCRIBER_DAILY_BLUE_COINS = 200;
export const SUBSCRIBER_YELLOW_CREATION = 'unlimited';
export const CREATED_CLIP_MIN_SECONDS = 10;
export const CREATED_CLIP_MAX_SECONDS = 15;

// Pricing deliberately remains unset until the product owner approves a table.
export const BLUE_COIN_WATERMARK_PRICES = null;

export function getCoinWalletShape({ yellow = 0, blue = 0 } = {}) {
  return {
    yellow: normalizeBalance(yellow),
    blue: normalizeBalance(blue)
  };
}

function normalizeBalance(value) {
  const amount = Number(value);
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : 0;
}

export function getMonthlySubscriberBenefits({ isActiveMonthlySubscriber = false } = {}) {
  if (!isActiveMonthlySubscriber) {
    return {
      yellowCreation: 'wallet-balance',
      blueDailyGrant: 0,
      blueCoinsAccumulate: true
    };
  }

  return {
    yellowCreation: SUBSCRIBER_YELLOW_CREATION,
    blueDailyGrant: SUBSCRIBER_DAILY_BLUE_COINS,
    blueCoinsAccumulate: true
  };
}

/**
 * Builds the immutable identity for one subscription-day blue-coin credit.
 * The server must insert this grant under a UNIQUE idempotency key in its
 * transaction ledger; calling this function alone never credits a wallet.
 */
export function buildDailyBlueGrant({ subscriptionId, eligibleDay, isActiveMonthlySubscriber = false } = {}) {
  if (!isActiveMonthlySubscriber || typeof subscriptionId !== 'string' || !subscriptionId.trim()) return null;
  if (typeof eligibleDay !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(eligibleDay)) return null;

  const date = new Date(eligibleDay + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== eligibleDay) return null;

  return {
    currency: BLUE_COIN,
    amount: SUBSCRIBER_DAILY_BLUE_COINS,
    reason: 'monthly_subscription_daily_allowance',
    subscriptionId: subscriptionId.trim(),
    eligibleDay,
    idempotencyKey: 'subscription-blue-daily:' + subscriptionId.trim() + ':' + eligibleDay,
    expiresAt: null
  };
}

/**
 * Returns null while the owner-approved duration price table is not configured.
 * Never guess a cost or debit a wallet from an estimate.
 */
export function quoteBlueCoinWatermarkRemoval(durationSeconds) {
  const duration = Number(durationSeconds);
  if (!Number.isFinite(duration) || duration <= 0 || !BLUE_COIN_WATERMARK_PRICES) return null;

  const tier = Object.keys(BLUE_COIN_WATERMARK_PRICES)
    .map(Number)
    .sort((a, b) => a - b)
    .find(maxSeconds => duration <= maxSeconds);

  return tier === undefined ? null : BLUE_COIN_WATERMARK_PRICES[tier];
}

export function canCreateClip({ isActiveMonthlySubscriber = false, yellowBalance = 0 } = {}) {
  if (isActiveMonthlySubscriber) return { allowed: true, payment: 'subscriber-unlimited-yellow' };
  const balance = normalizeBalance(yellowBalance);
  return balance > 0
    ? { allowed: true, payment: 'yellow-coin', yellowCoinsToSpend: 1 }
    : { allowed: false, payment: null, reason: 'insufficient-yellow-coins' };
}

export function canRemoveWatermark({ blueBalance = 0, durationSeconds } = {}) {
  const cost = quoteBlueCoinWatermarkRemoval(durationSeconds);
  if (cost === null) return { allowed: false, cost: null, reason: 'pricing-not-configured' };
  const balance = normalizeBalance(blueBalance);
  return balance >= cost
    ? { allowed: true, cost, blueCoinsToSpend: cost }
    : { allowed: false, cost, reason: 'insufficient-blue-coins' };
}
