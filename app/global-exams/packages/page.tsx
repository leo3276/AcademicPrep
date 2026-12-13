'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  Info,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { getSessionToken } from '@/lib/apiClient';
import {
  DEFAULT_GLOBAL_EXAM_SETTINGS,
  GLOBAL_EXAM_SEAT_CAPACITY,
  GLOBAL_EXAM_START_ISO,
  GLOBAL_EXAM_SUBJECTS,
  GlobalExamSettings,
  normalizeGlobalExamSettings,
  resolveGlobalExamSubjectsSelection,
} from '@/lib/globalExamsConfig';
import GlobalExamCheckoutModal from '@/components/GlobalExamCheckoutModal';
import GlobalExamStepHeader from '@/components/GlobalExamStepHeader';

interface SeatStatsResponse {
  capacity: number;
  examStartIso: string;
  settings: GlobalExamSettings;
  seatCounts: Record<string, number>;
  totalBookedSeats: number;
  mySeats: Record<string, { seatNumber: number; reference: string; paidAt: string }>;
}

export default function GlobalExamsPackagesPage() {
  const router = useRouter();
  const { student } = useAuth();

  const [seatStats, setSeatStats] = useState<SeatStatsResponse | null>(null);
  const [loadingSeats, setLoadingSeats] = useState(true);

  const [selectedSubjectIds, setSelectedSubjectIds] = useState<string[]>([]);
  const [checkoutOpen, setCheckoutOpen] = useState(false);

  const loadSeatStats = useCallback(async () => {
    try {
      const token = getSessionToken();
      const res = await fetch('/api/global-exams/seats', {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (data?.success) {
        const normalizedSettings = normalizeGlobalExamSettings(data.settings);
        setSeatStats({
          capacity: data.capacity || normalizedSettings.seatCapacity || GLOBAL_EXAM_SEAT_CAPACITY,
          examStartIso: data.examStartIso || normalizedSettings.examStartIso || GLOBAL_EXAM_START_ISO,
          settings: normalizedSettings,
          seatCounts: data.seatCounts || {},
          totalBookedSeats: Number(data.totalBookedSeats || 0),
          mySeats: data.mySeats || {},
        });
      }
    } catch {
      // Keep current snapshot on transient error
    } finally {
      setLoadingSeats(false);
    }
  }, []);

  useEffect(() => {
    loadSeatStats();
    const poller = setInterval(loadSeatStats, 15000);
    return () => clearInterval(poller);
  }, [loadSeatStats, student?.phoneNumber]);

  const settings = seatStats?.settings || DEFAULT_GLOBAL_EXAM_SETTINGS;
  const prices = settings.pricesGhs;
  const capacity = seatStats?.capacity || settings.seatCapacity || GLOBAL_EXAM_SEAT_CAPACITY;
  const examStartIso = seatStats?.examStartIso || settings.examStartIso || GLOBAL_EXAM_START_ISO;

  const minDiscount = settings.bulkDiscountMinSubjects || DEFAULT_GLOBAL_EXAM_SETTINGS.bulkDiscountMinSubjects;
  const discountGhs = settings.bulkDiscountGhs ?? DEFAULT_GLOBAL_EXAM_SETTINGS.bulkDiscountGhs;

  const disabledSet = useMemo(
    () => new Set(settings.disabledSubjectIds || []),
    [settings.disabledSubjectIds]
  );

  // Clean out any selected subjects that became owned, disabled, or full when seatStats updates
  useEffect(() => {
    if (!seatStats) return;
    setSelectedSubjectIds((prev) => {
      const next = prev.filter((id) => {
        if (disabledSet.has(id)) return false;
        if (seatStats.mySeats?.[id]) return false;
        if ((seatStats.seatCounts?.[id] || 0) >= capacity) return false;
        return true;
      });
      return next.length === prev.length ? prev : next;
    });
  }, [seatStats, disabledSet, capacity]);

  const availableSubjects = useMemo(
    () =>
      GLOBAL_EXAM_SUBJECTS.filter((subj) => {
        if (disabledSet.has(subj.id)) return false;
        if (seatStats?.mySeats?.[subj.id]) return false;
        if ((seatStats?.seatCounts?.[subj.id] || 0) >= capacity) return false;
        return true;
      }),
    [disabledSet, seatStats?.mySeats, seatStats?.seatCounts, capacity]
  );

  const currentSelection = useMemo(
    () => resolveGlobalExamSubjectsSelection(selectedSubjectIds, settings),
    [selectedSubjectIds, settings]
  );

  const mySeatEntries = Object.entries(seatStats?.mySeats || {});
  const selectedCount = currentSelection?.subjectIds.length || 0;
  const remainingForDiscount = Math.max(0, minDiscount - selectedCount);

  const toggleSubject = (subjId: string) => {
    setSelectedSubjectIds((prev) =>
      prev.includes(subjId) ? prev.filter((id) => id !== subjId) : [...prev, subjId]
    );
  };

  const handleSelectAllAvailable = () => {
    setSelectedSubjectIds(availableSubjects.map((s) => s.id));
  };

  const handleClearSelection = () => {
    setSelectedSubjectIds([]);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        <GlobalExamStepHeader activeStep={2} seatCount={mySeatEntries.length} />

        {settings.announcementNote && (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700 shadow-2xs">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <span>{settings.announcementNote}</span>
          </div>
        )}

        {!settings.registrationOpen && (
          <div className="bg-white border border-rose-200 rounded-xl px-4 py-3 flex items-center gap-2.5 text-xs text-rose-700 font-medium shadow-2xs">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>Registration is currently paused by AcademicPrep.</span>
          </div>
        )}

        {/* Back Link & Title */}
        <section className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <Link
              href="/global-exams"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 transition self-start"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Prizes &amp; Rules</span>
            </Link>

            <div className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-600 bg-white border border-slate-200 px-3 py-1.5 rounded-lg self-start sm:self-auto">
              <Users className="w-3.5 h-3.5 text-slate-500" />
              <span>
                {loadingSeats
                  ? 'Updating live seats...'
                  : `${seatStats?.totalBookedSeats || 0} total seats booked`}
              </span>
            </div>
          </div>

          <div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              Select Your Subjects
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              GH₵ {prices.single} per subject. Select more than {minDiscount - 1} subjects ({minDiscount} or 9) to automatically get GH₵ {discountGhs} off. No login needed until checkout.
            </p>
          </div>
        </section>

        {/* Live Subject Picker Card */}
        <section>
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-5">
            {/* Toolbar above Grid */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
              <div className="flex flex-wrap items-center gap-2">
                {selectedCount === 0 ? (
                  <span className="text-xs font-medium text-slate-600">
                    Pick any subjects below (GH₵ {prices.single} each)
                  </span>
                ) : discountGhs > 0 && selectedCount >= minDiscount ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-semibold">
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {selectedCount} selected &bull; GH₵ {discountGhs} discount applied!
                    </span>
                  </span>
                ) : (
                  <span className="text-xs font-medium text-slate-700">
                    <strong className="text-slate-900">{selectedCount} selected</strong>
                    {discountGhs > 0
                      ? ` • Select ${remainingForDiscount} more to save GH₵ ${discountGhs}`
                      : ''}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <button
                  type="button"
                  disabled={
                    availableSubjects.length === 0 ||
                    selectedCount === availableSubjects.length
                  }
                  onClick={handleSelectAllAvailable}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed text-slate-800 text-xs font-medium transition cursor-pointer"
                >
                  Select All Available
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={handleClearSelection}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 disabled:opacity-50 disabled:cursor-not-allowed text-slate-600 text-xs font-medium transition cursor-pointer"
                >
                  Clear
                </button>
              </div>
            </div>

            {/* 9-Subject Responsive Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {GLOBAL_EXAM_SUBJECTS.map((subj) => {
                const booked = seatStats?.seatCounts?.[subj.id] || 0;
                const remaining = Math.max(0, capacity - booked);
                const pct = Math.min(100, Math.round((booked / capacity) * 100));
                const ownedSeat = seatStats?.mySeats?.[subj.id];
                const isClosed = disabledSet.has(subj.id);
                const isFull = booked >= capacity && !ownedSeat;
                const isDisabled = isClosed || isFull || Boolean(ownedSeat);
                const isSelected = !isDisabled && selectedSubjectIds.includes(subj.id);

                return (
                  <button
                    key={subj.id}
                    type="button"
                    disabled={isDisabled}
                    onClick={() => {
                      if (!isDisabled) toggleSubject(subj.id);
                    }}
                    className={`p-3.5 rounded-xl border text-left transition space-y-2.5 ${
                      isDisabled
                        ? 'border-slate-200 bg-slate-50 opacity-75 cursor-not-allowed'
                        : isSelected
                        ? 'border-blue-600 bg-blue-50/40 ring-1 ring-blue-600 cursor-pointer'
                        : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 truncate">
                          {subj.name}
                        </div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500 font-medium mt-0.5">
                          {subj.category === 'core' ? 'Core' : 'Elective'} &bull; {subj.code} &bull; GH₵ {prices.single}
                        </div>
                      </div>

                      {isClosed ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700 shrink-0">
                          Closed
                        </span>
                      ) : ownedSeat ? (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                          Seat #{String(ownedSeat.seatNumber).padStart(4, '0')}
                        </span>
                      ) : isFull ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                          Full
                        </span>
                      ) : isSelected ? (
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      ) : (
                        <span className="w-5 h-5 rounded-full border border-slate-300 bg-white shrink-0" />
                      )}
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="text-slate-700 font-medium">
                          {booked.toLocaleString()} / {capacity.toLocaleString()} booked
                        </span>
                        <span className="text-slate-500">{remaining.toLocaleString()} left</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Bottom Summary & Pay Bar */}
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-2.5 text-xs text-slate-600">
                <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0" />
                {currentSelection ? (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-medium text-slate-800">
                      {currentSelection.subjectIds.length}{' '}
                      {currentSelection.subjectIds.length === 1 ? 'subject' : 'subjects'} selected
                    </span>
                    <span className="text-slate-300">&bull;</span>
                    {currentSelection.discountGhs && currentSelection.discountGhs > 0 ? (
                      <span className="inline-flex items-center gap-1.5 font-mono">
                        <span className="line-through text-slate-400">
                          GH₵ {currentSelection.subtotalGhs}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-semibold">
                          -GH₵ {currentSelection.discountGhs} off
                        </span>
                        <strong className="text-slate-900 text-sm">
                          GH₵ {currentSelection.amountGhs}
                        </strong>
                      </span>
                    ) : (
                      <span className="font-mono text-slate-700">
                        {currentSelection.subjectIds.length} &times; GH₵ {prices.single} ={' '}
                        <strong className="text-slate-900 text-sm">
                          GH₵ {currentSelection.amountGhs}
                        </strong>
                      </span>
                    )}
                  </div>
                ) : (
                  <span>
                    Select at least 1 subject above (GH₵ {prices.single} each
                    {discountGhs > 0
                      ? `, save GH₵ ${discountGhs} on ${minDiscount}+ subjects`
                      : ''}
                    )
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={!settings.registrationOpen || !currentSelection}
                onClick={() => setCheckoutOpen(true)}
                className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition cursor-pointer shrink-0"
              >
                {!settings.registrationOpen
                  ? 'Registration Currently Paused'
                  : !currentSelection
                  ? 'Select at Least 1 Subject'
                  : `Reserve ${selectedCount === 1 ? 'Seat' : 'Seats'} & Pay GH₵ ${
                      currentSelection.amountGhs
                    }`}
              </button>
            </div>
          </div>
        </section>
      </main>

      <GlobalExamCheckoutModal
        isOpen={checkoutOpen}
        onClose={() => setCheckoutOpen(false)}
        selection={currentSelection}
        examStartIso={examStartIso}
        seatCapacity={capacity}
        onSuccess={() => {
          loadSeatStats();
        }}
        onViewSeats={(ref) => {
          setCheckoutOpen(false);
          router.push(`/global-exams/seats?ref=${encodeURIComponent(ref)}`);
        }}
      />
    </div>
  );
}
