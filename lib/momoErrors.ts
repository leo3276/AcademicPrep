/**
 * Translates raw Paystack / Ghana Mobile Money gateway error codes into clear,
 * user-friendly messages and prevents unbreakable UPPER_SNAKE_CASE strings from
 * overflowing mobile modals.
 */

interface ErrorRule {
  patterns: string[];
  message: string;
}

const MOMO_ERROR_RULES: ErrorRule[] = [
  {
    patterns: [
      'LOW_BALANCE_OR_PAYEE_LIMIT_REACHED_OR_NOT_ALLOWED',
      'LOW_BALANCE',
      'INSUFFICIENT_FUNDS',
      'INSUFFICIENT_BALANCE',
      'NOT_ENOUGH_FUNDS',
      'INSUFFICIENT',
    ],
    message:
      'Insufficient Mobile Money balance or wallet limit reached. Please top up your MoMo wallet and try again.',
  },
  {
    patterns: [
      'PAYER_LIMIT_REACHED',
      'PAYEE_LIMIT_REACHED',
      'LIMIT_EXCEEDED',
      'TRANSACTION_LIMIT',
    ],
    message:
      'Your Mobile Money transaction limit has been reached. Please try another MoMo number.',
  },
  {
    patterns: [
      'PAYER_NOT_FOUND',
      'ACCOUNT_NOT_FOUND',
      'INVALID_ACCOUNT',
      'NOT_REGISTERED',
      'UNREGISTERED',
    ],
    message:
      'This number is not registered for Mobile Money on the selected network. Check the number and network.',
  },
  {
    patterns: [
      'APPROVAL_REJECTED',
      'REJECTED',
      'USER_CANCELLED',
      'CANCELLED',
      'CANCELED',
      'DECLINED',
    ],
    message:
      'Payment was declined or cancelled on your phone. Please try again and approve the MoMo prompt.',
  },
  {
    patterns: ['WRONG_PIN', 'INVALID_PIN', 'PIN_LOCKED', 'PIN_ATTEMPTS'],
    message:
      'Incorrect Mobile Money PIN entered or wallet PIN locked. Please check your PIN and try again.',
  },
  {
    patterns: ['EXPIRED', 'TIMEOUT', 'TIMED_OUT'],
    message: 'The Mobile Money prompt timed out before PIN approval. Please try again.',
  },
  {
    patterns: [
      'INTERNAL_PROCESSING_ERROR',
      'SERVICE_UNAVAILABLE',
      'COULD_NOT_PERFORM_TRANSACTION',
    ],
    message:
      'Your Mobile Money network is temporarily busy. Please wait a moment and try again.',
  },
];

export function formatMomoErrorMessage(
  raw?: string | null,
  fallback = 'Mobile Money payment was not completed. Please try again.'
): string {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return fallback;

  const upper = trimmed.toUpperCase();
  for (const rule of MOMO_ERROR_RULES) {
    if (rule.patterns.some((pattern) => upper.includes(pattern))) {
      return rule.message;
    }
  }

  // Safeguard against unbreakable raw gateway error codes (e.g. SOME_RAW_GATEWAY_CODE)
  if (/^[A-Z0-9_]{8,}$/.test(trimmed)) {
    return fallback;
  }

  return trimmed;
}
