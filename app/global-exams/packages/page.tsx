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
  CORE_SUBJECT_IDS,
  DEFAULT_GLOBAL_EXAM_SETTINGS,
  ELECTIVE_SUBJECT_IDS,
  GLOBAL_EXAM_SEAT_CAPACITY,
  GLOBAL_EXAM_START_ISO,
  GLOBAL_EXAM_SUBJECTS,
  GlobalExamPackageId,
  GlobalExamSettings,
  normalizeGlobalExamSettings,
  resolveGlobalExamSelection,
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

  const [selectedPackage, setSelectedPackage] = useState<GlobalExamPackageId>('single');
  const [singleSubjectId, setSingleSubjectId] = useState<string>('math');
  const [bundleType, setBundleType] = useState<'core' | 'electives'>('core');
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
  const disabledSet = useMemo(
    () => new Set(settings.disabledSubjectIds || []),
    [settings.disabledSubjectIds]
  );

  const examStartIso = seatStats?.examStartIso || settings.examStartIso || GLOBAL_EXAM_START_ISO;

  const effectivePackageId: GlobalExamPackageId =
    selectedPackage === 'core' || selectedPackage === 'electives'
      ? bundleType
      : selectedPackage;

  const currentSelection = useMemo(
    () => resolveGlobalExamSelection(effectivePackageId, singleSubjectId, prices),
    [effectivePackageId, singleSubjectId, prices]
  );

  const mySeatEntries = Object.entries(seatStats?.mySeats || {});
  const capacity = seatStats?.capacity || settings.seatCapacity || GLOBAL_EXAM_SEAT_CAPACITY;

  const isSelectionFullyOwned = Boolean(
    currentSelection &&
      currentSelection.subjectIds.every((id) => Boolean(seatStats?.mySeats?.[id]))
  );

  const isSelectionFull = Boolean(
    currentSelection &&
      currentSelection.subjectIds.some(
        (id) => (seatStats?.seatCounts?.[id] || 0) >= capacity && !seatStats?.mySeats?.[id]
      )
  );

  const hasDisabledSelectedSubject = Boolean(
    currentSelection && currentSelection.subjectIds.some((id) => disabledSet.has(id))
  );

  const coreSavings = Math.max(0, 4 * prices.single - prices.core);
  const electivesSavings = Math.max(0, 5 * prices.single - prices.electives);
  const allSavings = Math.max(0, 9 * prices.single - prices.all);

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
              Select Your Package &amp; Subjects
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 mt-1">
              No login needed to browse. You only sign in or create an account when paying.
            </p>
          </div>
        </section>

        {/* 3 Package Cards */}
        <section className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Package 1: Single Subject */}
            <div
              onClick={() => setSelectedPackage('single')}
              className={`bg-white rounded-2xl p-5 border transition cursor-pointer flex flex-col justify-between ${
                selectedPackage === 'single'
                  ? 'border-blue-600 ring-1 ring-blue-600 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 shadow-2xs'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Package 1
                  </span>
                  <span className="text-xl font-bold text-slate-900 font-mono">
                    GH₵ {prices.single}
                  </span>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Single Subject</h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Register and compete in any 1 JHS subject of your choice.
                  </p>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs font-medium text-slate-700 flex items-center justify-between">
                <span>1 subject seat</span>
                <span>{selectedPackage === 'single' ? 'Selected' : 'Select'}</span>
              </div>
            </div>

            {/* Package 2: Core or Electives */}
            <div
              onClick={() => setSelectedPackage(bundleType)}
              className={`bg-white rounded-2xl p-5 border transition cursor-pointer flex flex-col justify-between ${
                selectedPackage === 'core' || selectedPackage === 'electives'
                  ? 'border-blue-600 ring-1 ring-blue-600 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 shadow-2xs'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Package 2
                  </span>
                  <span className="text-xl font-bold text-slate-900 font-mono">
                    GH₵ {bundleType === 'core' ? prices.core : prices.electives}
                  </span>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    All Core or Electives
                  </h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Bundle all 4 Core subjects or all 5 Elective subjects at once.
                  </p>
                </div>

                {/* Inline Segmented Toggle */}
                <div
                  className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200 text-xs"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setBundleType('core');
                      setSelectedPackage('core');
                    }}
                    className={`py-1.5 rounded-md font-medium transition cursor-pointer ${
                      bundleType === 'core'
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    4 Core Subjects
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBundleType('electives');
                      setSelectedPackage('electives');
                    }}
                    className={`py-1.5 rounded-md font-medium transition cursor-pointer ${
                      bundleType === 'electives'
                        ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    5 Electives
                  </button>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs font-medium text-slate-700 flex items-center justify-between">
                <span>
                  {bundleType === 'core'
                    ? coreSavings > 0
                      ? `Save GH₵ ${coreSavings}`
                      : '4 Core subjects'
                    : electivesSavings > 0
                    ? `Save GH₵ ${electivesSavings}`
                    : '5 Elective subjects'}
                </span>
                <span>
                  {selectedPackage === 'core' || selectedPackage === 'electives'
                    ? 'Selected'
                    : 'Select'}
                </span>
              </div>
            </div>

            {/* Package 3: All 9 Subjects */}
            <div
              onClick={() => setSelectedPackage('all')}
              className={`bg-white rounded-2xl p-5 border transition cursor-pointer flex flex-col justify-between ${
                selectedPackage === 'all'
                  ? 'border-blue-600 ring-1 ring-blue-600 shadow-xs'
                  : 'border-slate-200 hover:border-slate-300 shadow-2xs'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-blue-600">
                    Package 3 &bull; Best Value
                  </span>
                  <span className="text-xl font-bold text-slate-900 font-mono">
                    GH₵ {prices.all}
                  </span>
                </div>
                <div>
                  <h2 className="text-base font-semibold text-slate-900">All 9 JHS Subjects</h2>
                  <p className="text-xs text-slate-600 mt-1">
                    Full seat entry in all 4 Core + all 5 Elective championship exams.
                  </p>
                </div>
              </div>
              <div className="mt-4 pt-3 border-t border-slate-100 text-xs font-medium text-slate-700 flex items-center justify-between">
                <span>{allSavings > 0 ? `Save GH₵ ${allSavings}` : 'All 9 subjects'}</span>
                <span>{selectedPackage === 'all' ? 'Selected' : 'Select'}</span>
              </div>
            </div>
          </div>

          {/* Live Subject Seat Grid */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  {selectedPackage === 'single'
                    ? `Pick Your Subject (GH₵ ${prices.single})`
                    : effectivePackageId === 'core'
                    ? `Included Core Subjects (GH₵ ${prices.core})`
                    : effectivePackageId === 'electives'
                    ? `Included Elective Subjects (GH₵ ${prices.electives})`
                    : `All 9 Included Subjects (GH₵ ${prices.all})`}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Live capacity: {capacity.toLocaleString()} seats maximum per subject.
                </p>
              </div>
              <span className="text-xs font-mono text-slate-500">
                4 Core &bull; 5 Electives
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {GLOBAL_EXAM_SUBJECTS.map((subj) => {
                const booked = seatStats?.seatCounts?.[subj.id] || 0;
                const remaining = Math.max(0, capacity - booked);
                const pct = Math.min(100, Math.round((booked / capacity) * 100));
                const ownedSeat = seatStats?.mySeats?.[subj.id];
                const isClosed = disabledSet.has(subj.id);

                const isIncluded =
                  selectedPackage === 'single'
                    ? singleSubjectId === subj.id
                    : effectivePackageId === 'core'
                    ? CORE_SUBJECT_IDS.includes(subj.id)
                    : effectivePackageId === 'electives'
                    ? ELECTIVE_SUBJECT_IDS.includes(subj.id)
                    : true;

                return (
                  <button
                    key={subj.id}
                    type="button"
                    disabled={isClosed && selectedPackage === 'single'}
                    onClick={() => {
                      if (isClosed) return;
                      if (selectedPackage === 'single') {
                        setSingleSubjectId(subj.id);
                      } else {
                        setSelectedPackage('single');
                        setSingleSubjectId(subj.id);
                      }
                    }}
                    className={`p-3.5 rounded-xl border text-left transition space-y-2.5 ${
                      isClosed
                        ? 'border-slate-200 bg-slate-50 opacity-60 cursor-not-allowed'
                        : isIncluded
                        ? 'border-blue-600 bg-blue-50/40 cursor-pointer'
                        : 'border-slate-200 bg-white hover:border-slate-300 cursor-pointer'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-semibold text-slate-900">
                            {subj.name}
                          </span>
                        </div>
                        <span className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">
                          {subj.category === 'core' ? 'Core' : 'Elective'} &bull; {subj.code}
                        </span>
                      </div>

                      {isClosed ? (
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                          Closed
                        </span>
                      ) : ownedSeat ? (
                        <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Seat #{String(ownedSeat.seatNumber).padStart(4, '0')}
                        </span>
                      ) : isIncluded ? (
                        <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      ) : null}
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

            {/* Bottom Action Bar */}
            <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-center gap-2 text-xs text-slate-600">
                <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0" />
                <span>
                  {currentSelection
                    ? `${currentSelection.label} — ${currentSelection.subjectIds.length} ${
                        currentSelection.subjectIds.length === 1 ? 'subject' : 'subjects'
                      }`
                    : 'Select a package above'}
                </span>
              </div>

              <button
                type="button"
                disabled={
                  !settings.registrationOpen ||
                  !currentSelection ||
                  isSelectionFullyOwned ||
                  isSelectionFull ||
                  hasDisabledSelectedSubject
                }
                onClick={() => setCheckoutOpen(true)}
                className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs sm:text-sm font-semibold transition cursor-pointer shrink-0"
              >
                {!settings.registrationOpen
                  ? 'Registration Currently Paused'
                  : isSelectionFullyOwned
                  ? 'Already Registered for This Selection'
                  : hasDisabledSelectedSubject
                  ? 'Selected Subject Closed'
                  : isSelectionFull
                  ? 'Selected Subject Seat Limit Reached'
                  : `Reserve Seat & Pay GH₵ ${currentSelection?.amountGhs || prices.single}`}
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
