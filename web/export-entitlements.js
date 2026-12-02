export const FREE_EXPORT_MAX_SECONDS = 15;
export const FREE_EXPORT_MAX_VIDEOS = 1;

// Redemption price intentionally remains unset until the product owner approves it.
export const WATERMARK_AD_REDEMPTION_COST = null;

export function getCoinBalance(storage = globalThis.localStorage) {
  try {
    const value = Number.parseInt(storage?.getItem('clipai-points-v1') ?? '0', 10);
    return Number.isFinite(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

export function getFreeExportPlan({ isSubscriber = false, coinBalance = 0, clips = [], selectedClipId = null } = {}) {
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
    adRequired: true,
    adProviderReady: false,
    coinBalance: Math.max(0, Number(coinBalance) || 0),
    reason: null
  };
}
