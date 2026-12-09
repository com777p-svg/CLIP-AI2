export const FREE_EXPORT_MAX_SECONDS = 15;
export const FREE_EXPORT_MAX_VIDEOS = 1;

// Redemption price intentionally remains unset until the product owner approves it.
export const WATERMARK_AD_REDEMPTION_COST = null;

// No trusted wallet API is connected yet. Never treat browser storage as a coin ledger.
export function getCoinBalance() {
  return 0;
}

export function getFreeExportPlan({ isSubscriber = false, coinBalance = 0, clips = [], selectedClipId = null, betaMode = false } = {}) {
  if (isSubscriber) {
    return { allowed: clips.length > 0, tier: 'subscriber', clips: clips.filter(Boolean), maxSeconds: Infinity, watermark: false, adRequired: false, reason: clips.length ? null : 'أضف فيديو أولاً.' };
  }

  const chosen = clips.find(clip => clip?.id === selectedClipId) || clips[0];
  if (!chosen) {
    return { allowed: false, tier: 'free', clips: [], maxSeconds: FREE_EXPORT_MAX_SECONDS, watermark: true, adRequired: true, reason: 'أضف فيديو أولاً.' };
  }
  const start = Math.max(0, Number(chosen.start) || 0);
  const end = Math.min(Number(chosen.end) || start, start + FREE_EXPORT_MAX_SECONDS);
  if (!Number.isFinite(end) || end <= start) {
    return { allowed: false, tier: 'free', clips: [], maxSeconds: FREE_EXPORT_MAX_SECONDS, watermark: true, adRequired: true, reason: 'حدد جزءًا صالحًا من الفيديو.' };
  }

  return {
    allowed: true,
    tier: 'free',
    clips: [{ ...chosen, start, end }],
    maxSeconds: FREE_EXPORT_MAX_SECONDS,
    watermark: true,
    adRequired: !betaMode,
    adProviderReady: Boolean(betaMode),
    betaMode: Boolean(betaMode),
    coinBalance: Math.max(0, Number(coinBalance) || 0),
    reason: null
  };
}
