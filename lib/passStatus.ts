// Client- and server-safe pass status evaluation and grace-period pricing helpers.

export const LEGACY_PASS_EXPIRY_CUTOFF_ISO = '2026-12-10T06:50:00.000Z';
export const LEGACY_PASS_EXPIRY_CUTOFF_MS = new Date(LEGACY_PASS_EXPIRY_CUTOFF_ISO).getTime();

export const GRACE_PERIOD_DAYS = 3;
export const GRACE_PERIOD_MS = GRACE_PERIOD_DAYS * 24 * 60 * 60 * 1000;

export const EXPIRING_SOON_DAYS = 3;
export const EXPIRING_SOON_MS = EXPIRING_SOON_DAYS * 24 * 60 * 60 * 1000;

export const NORMAL_MONTHLY_PRICE_GHS = 30;
export const GRACE_MONTHLY_DISCOUNT_GHS = 5;
export const GRACE_MONTHLY_PRICE_GHS = NORMAL_MONTHLY_PRICE_GHS - GRACE_MONTHLY_DISCOUNT_GHS;

export type PassState = 'free' | 'active' | 'expiring_soon' | 'grace' | 'expired';

export interface PassStatusInfo {
  state: PassState;
  hasFullAccess: boolean;
  isGracePeriod: boolean;
  isExpiringSoon: boolean;
  isExpired: boolean;
  accessExpiresAt: string | null;
  graceEndsAt: string | null;
  msUntilExpiry: number;
  msUntilGraceEnds: number;
  daysUntilExpiry: number;
  monthlyPriceGhs: number;
  discountGhs: number;
}

export function evaluatePassStatus(params: {
  hasFullAccessFlag?: boolean;
  accessExpiresAt?: string | null;
  accessType?: string | null;
  nowMs?: number;
}): PassStatusInfo {
  const rawExpiresAt = params.accessExpiresAt || null;
  const expiryMs = rawExpiresAt ? new Date(rawExpiresAt).getTime() : NaN;

  if (
    !rawExpiresAt ||
    Number.isNaN(expiryMs) ||
    expiryMs < LEGACY_PASS_EXPIRY_CUTOFF_MS ||
    params.accessType === 'Revoked'
  ) {
    return {
      state: 'free',
      hasFullAccess: false,
      isGracePeriod: false,
      isExpiringSoon: false,
      isExpired: false,
      accessExpiresAt: null,
      graceEndsAt: null,
      msUntilExpiry: 0,
      msUntilGraceEnds: 0,
      daysUntilExpiry: 0,
      monthlyPriceGhs: NORMAL_MONTHLY_PRICE_GHS,
      discountGhs: 0,
    };
  }

  const now = params.nowMs ?? Date.now();
  const graceEndMs = expiryMs + GRACE_PERIOD_MS;
  const normalizedExpiresAt = new Date(expiryMs).toISOString();
  const graceEndsAt = new Date(graceEndMs).toISOString();

  if (now < expiryMs) {
    if (params.hasFullAccessFlag === false) {
      return {
        state: 'free',
        hasFullAccess: false,
        isGracePeriod: false,
        isExpiringSoon: false,
        isExpired: false,
        accessExpiresAt: normalizedExpiresAt,
        graceEndsAt,
        msUntilExpiry: 0,
        msUntilGraceEnds: 0,
        daysUntilExpiry: 0,
        monthlyPriceGhs: NORMAL_MONTHLY_PRICE_GHS,
        discountGhs: 0,
      };
    }

    const msUntilExpiry = expiryMs - now;
    const daysUntilExpiry = Math.max(1, Math.ceil(msUntilExpiry / (24 * 60 * 60 * 1000)));
    const state: PassState = msUntilExpiry <= EXPIRING_SOON_MS ? 'expiring_soon' : 'active';

    return {
      state,
      hasFullAccess: true,
      isGracePeriod: false,
      isExpiringSoon: state === 'expiring_soon',
      isExpired: false,
      accessExpiresAt: normalizedExpiresAt,
      graceEndsAt,
      msUntilExpiry,
      msUntilGraceEnds: graceEndMs - now,
      daysUntilExpiry,
      monthlyPriceGhs: NORMAL_MONTHLY_PRICE_GHS,
      discountGhs: 0,
    };
  }

  if (now >= expiryMs && now < graceEndMs) {
    return {
      state: 'grace',
      hasFullAccess: true,
      isGracePeriod: true,
      isExpiringSoon: false,
      isExpired: false,
      accessExpiresAt: normalizedExpiresAt,
      graceEndsAt,
      msUntilExpiry: 0,
      msUntilGraceEnds: graceEndMs - now,
      daysUntilExpiry: 0,
      monthlyPriceGhs: GRACE_MONTHLY_PRICE_GHS,
      discountGhs: GRACE_MONTHLY_DISCOUNT_GHS,
    };
  }

  return {
    state: 'expired',
    hasFullAccess: false,
    isGracePeriod: false,
    isExpiringSoon: false,
    isExpired: true,
    accessExpiresAt: normalizedExpiresAt,
    graceEndsAt,
    msUntilExpiry: 0,
    msUntilGraceEnds: 0,
    daysUntilExpiry: 0,
    monthlyPriceGhs: NORMAL_MONTHLY_PRICE_GHS,
    discountGhs: 0,
  };
}

export function formatGraceCountdown(ms: number, includeSeconds = false): string {
  const safeMs = Math.max(0, ms);
  const totalSeconds = Math.floor(safeMs / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');

  if (days > 0 && !includeSeconds) {
    return `${days}d ${pad(hours)}h ${pad(minutes)}m`;
  }
  if (days > 0 && includeSeconds) {
    return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  if (includeSeconds || days === 0) {
    return `${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
  }
  return `${pad(hours)}h ${pad(minutes)}m`;
}

export function getEffectivePlanPriceGhs(
  planId: 'monthly' | 'term' | 'annual',
  isGracePeriod: boolean
): number {
  if (planId === 'monthly' && isGracePeriod) {
    return GRACE_MONTHLY_PRICE_GHS;
  }
  if (planId === 'term') return 60;
  if (planId === 'annual') return 120;
  return NORMAL_MONTHLY_PRICE_GHS;
}
