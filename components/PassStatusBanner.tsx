'use client';

import React, { useEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';
import { Clock, X } from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import {
  evaluatePassStatus,
  formatGraceCountdown,
  GRACE_MONTHLY_PRICE_GHS,
  GRACE_MONTHLY_DISCOUNT_GHS,
  NORMAL_MONTHLY_PRICE_GHS,
} from '@/lib/passStatus';
import PaystackPaymentModal from './PaystackPaymentModal';

const EXPIRED_DISMISSED_SESSION_KEY = 'academicprep_expired_banner_dismissed';

export default function PassStatusBanner() {
  const pathname = usePathname();
  const { student, isLoading, refreshStudent } = useAuth();
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [modalOpen, setModalOpen] = useState(false);
  const [gracePopupOpen, setGracePopupOpen] = useState(false);
  const [expiredDismissed, setExpiredDismissed] = useState(false);
  const prevStateRef = useRef<string | null>(null);

  const liveStatus = evaluatePassStatus({
    hasFullAccessFlag: student?.hasFullAccess,
    accessExpiresAt: student?.accessExpiresAt || null,
    accessType: student?.accessType || null,
    nowMs,
  });

  // Live countdown ticker while in grace window or expiring soon
  useEffect(() => {
    if (!student?.accessExpiresAt) return;
    if (!liveStatus.isGracePeriod && !liveStatus.isExpiringSoon) return;

    const intervalMs = liveStatus.isGracePeriod ? 1000 : 60000;
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, intervalMs);

    return () => clearInterval(timer);
  }, [student?.accessExpiresAt, liveStatus.isGracePeriod, liveStatus.isExpiringSoon]);

  // Refresh authoritative account state the moment the grace timer hits 0
  useEffect(() => {
    if (prevStateRef.current === 'grace' && liveStatus.state === 'expired') {
      void refreshStudent();
    }
    prevStateRef.current = liveStatus.state;
  }, [liveStatus.state, refreshStudent]);

  // Load session dismissal for expired banner
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      setExpiredDismissed(window.sessionStorage.getItem(EXPIRED_DISMISSED_SESSION_KEY) === '1');
    } catch {}
  }, []);

  // Clean once-per-day notice popup while in 3-day grace window
  useEffect(() => {
    if (isLoading || !student) {
      setGracePopupOpen(false);
      return;
    }
    if (
      pathname?.startsWith('/admin') ||
      pathname?.startsWith('/login') ||
      pathname?.startsWith('/register')
    ) {
      return;
    }
    if (liveStatus.state !== 'grace') {
      setGracePopupOpen(false);
      return;
    }

    const todayKey = new Date().toISOString().slice(0, 10);
    const storageKey = `academicprep_grace_popup_${student.phoneNumber}_${todayKey}`;
    try {
      if (window.localStorage.getItem(storageKey) === '1') {
        return;
      }
    } catch {}

    const timer = setTimeout(() => {
      setGracePopupOpen(true);
    }, 800);

    return () => clearTimeout(timer);
  }, [isLoading, student, pathname, liveStatus.state]);

  const dismissGracePopupToday = () => {
    setGracePopupOpen(false);
    if (typeof window !== 'undefined' && student?.phoneNumber) {
      const todayKey = new Date().toISOString().slice(0, 10);
      const storageKey = `academicprep_grace_popup_${student.phoneNumber}_${todayKey}`;
      try {
        window.localStorage.setItem(storageKey, '1');
      } catch {}
    }
  };

  if (
    isLoading ||
    !student ||
    pathname?.startsWith('/admin') ||
    pathname?.startsWith('/login') ||
    pathname?.startsWith('/register')
  ) {
    return null;
  }

  const showBanner =
    liveStatus.state === 'grace' ||
    liveStatus.state === 'expiring_soon' ||
    (liveStatus.state === 'expired' && !expiredDismissed);

  if (!showBanner && !gracePopupOpen && !modalOpen) {
    return null;
  }

  const expiryDateLabel = liveStatus.accessExpiresAt
    ? new Date(liveStatus.accessExpiresAt).toLocaleDateString('en-GH', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      })
    : '';

  return (
    <>
      {liveStatus.state === 'grace' && (
        <div className="w-full bg-amber-50 border-b border-amber-200/80 text-neutral-900">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-neutral-950">
                <Clock className="w-3.5 h-3.5 text-amber-700 shrink-0" />
                <span>3-Day Grace Access</span>
              </span>
              <span className="text-neutral-700">
                Renew Monthly for{' '}
                <strong className="font-semibold text-neutral-950">
                  GH₵ {GRACE_MONTHLY_PRICE_GHS}
                </strong>{' '}
                (GH₵ {GRACE_MONTHLY_DISCOUNT_GHS} off) before it returns to GH₵ {NORMAL_MONTHLY_PRICE_GHS}.
              </span>
            </div>

            <div className="flex items-center gap-2.5 ml-auto">
              <span className="font-mono tabular-nums text-[11px] font-semibold px-2 py-0.5 rounded-md bg-white border border-amber-200 text-neutral-900">
                {formatGraceCountdown(liveStatus.msUntilGraceEnds, true)} left
              </span>
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white font-medium text-[11px] transition cursor-pointer shrink-0"
              >
                Renew GH₵ {GRACE_MONTHLY_PRICE_GHS}
              </button>
            </div>
          </div>
        </div>
      )}

      {liveStatus.state === 'expiring_soon' && (
        <div className="w-full bg-neutral-50 border-b border-neutral-200 text-neutral-800">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-neutral-600 shrink-0" />
              <span>
                Your Full Pass expires in{' '}
                <strong className="font-semibold text-neutral-950">
                  {liveStatus.daysUntilExpiry} {liveStatus.daysUntilExpiry === 1 ? 'day' : 'days'}
                </strong>
                {expiryDateLabel ? ` (${expiryDateLabel})` : ''}. Renew early to stay uninterrupted.
              </span>
            </div>

            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white font-medium text-[11px] transition cursor-pointer ml-auto shrink-0"
            >
              Renew Pass
            </button>
          </div>
        </div>
      )}

      {liveStatus.state === 'expired' && !expiredDismissed && (
        <div className="w-full bg-neutral-100 border-b border-neutral-200 text-neutral-800">
          <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span>
              Your Full Pass expired{expiryDateLabel ? ` on ${expiryDateLabel}` : ''}. Renew for GH₵{' '}
              {NORMAL_MONTHLY_PRICE_GHS} to restore full access.
            </span>
            <div className="flex items-center gap-2 ml-auto">
              <button
                type="button"
                onClick={() => setModalOpen(true)}
                className="px-3 py-1 rounded-lg bg-neutral-950 hover:bg-neutral-800 text-white font-medium text-[11px] transition cursor-pointer shrink-0"
              >
                Renew Pass
              </button>
              <button
                type="button"
                onClick={() => {
                  setExpiredDismissed(true);
                  try {
                    window.sessionStorage.setItem(EXPIRED_DISMISSED_SESSION_KEY, '1');
                  } catch {}
                }}
                className="p-1 rounded-md text-neutral-500 hover:text-neutral-800 hover:bg-neutral-200/70 transition cursor-pointer"
                aria-label="Dismiss notice"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clean once-per-day grace renewal popup */}
      {gracePopupOpen && liveStatus.state === 'grace' && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-xs"
          onClick={dismissGracePopupToday}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white border border-neutral-200 p-5 shadow-xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-400">
                  Pass Renewal Notice
                </p>
                <h2 className="text-base font-semibold text-neutral-950 tracking-tight mt-0.5">
                  3-Day Grace Access Active
                </h2>
              </div>
              <button
                type="button"
                onClick={dismissGracePopupToday}
                className="w-7 h-7 rounded-full bg-neutral-100 hover:bg-neutral-200 flex items-center justify-center text-neutral-500 hover:text-neutral-900 transition cursor-pointer shrink-0"
                aria-label="Close"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <p className="text-xs text-neutral-600 leading-relaxed">
              Your Full Pass expired, so we have kept your access unlocked for 3 extra days. Renew
              your Monthly Pass before the timer ends for{' '}
              <strong className="font-semibold text-neutral-950">
                GH₵ {GRACE_MONTHLY_PRICE_GHS}
              </strong>{' '}
              (GH₵ {GRACE_MONTHLY_DISCOUNT_GHS} off). After 3 days, access locks and the price
              returns to GH₵ {NORMAL_MONTHLY_PRICE_GHS}.
            </p>

            <div className="bg-neutral-50 border border-neutral-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between text-xs">
              <span className="text-neutral-500 font-medium">Discount ends in</span>
              <span className="font-mono tabular-nums font-semibold text-neutral-950">
                {formatGraceCountdown(liveStatus.msUntilGraceEnds, true)}
              </span>
            </div>

            <div className="space-y-2 pt-0.5">
              <button
                type="button"
                onClick={() => {
                  dismissGracePopupToday();
                  setModalOpen(true);
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-neutral-950 hover:bg-neutral-800 text-white font-medium text-xs transition cursor-pointer"
              >
                Renew Now — GH₵ {GRACE_MONTHLY_PRICE_GHS}
              </button>
              <button
                type="button"
                onClick={dismissGracePopupToday}
                className="w-full py-2 px-4 rounded-xl text-neutral-500 hover:text-neutral-900 hover:bg-neutral-100 font-medium text-xs transition cursor-pointer"
              >
                Continue Studying
              </button>
            </div>
          </div>
        </div>
      )}

      <PaystackPaymentModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        featureName="Renew Full Pass"
      />
    </>
  );
}
