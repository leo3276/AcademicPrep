'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Receipt,
  Share2,
  Ticket,
} from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { getSessionToken } from '@/lib/apiClient';
import {
  DEFAULT_GLOBAL_EXAM_SETTINGS,
  GLOBAL_EXAM_SEAT_CAPACITY,
  GLOBAL_EXAM_START_ISO,
  GLOBAL_EXAM_SUBJECTS,
  GlobalExamSettings,
  formatGlobalExamStartUtc,
  getGlobalExamCountdownParts,
  normalizeGlobalExamSettings,
} from '@/lib/globalExamsConfig';
import {
  downloadSeatPassPng,
  maskPhoneForPass,
  shareSeatPassPng,
} from '@/lib/seatPassCanvas';
import GlobalExamStepHeader from '@/components/GlobalExamStepHeader';

interface PaidRegistrationSummary {
  id: string;
  reference: string;
  packageLabel: string;
  amountPesewas: number;
  network: string;
  momoPhone: string;
  subjectIds: string[];
  seatAssignments: Record<string, number>;
  status: string;
  paidAt?: string | null;
  createdAt: string;
}

interface SeatStatsResponse {
  capacity: number;
  examStartIso: string;
  settings: GlobalExamSettings;
  mySeats: Record<string, { seatNumber: number; reference: string; paidAt: string }>;
  myRegistrations: PaidRegistrationSummary[];
}

function formatNetworkName(network: string) {
  const lower = String(network || '').toLowerCase();
  if (lower === 'mtn') return 'MTN MoMo';
  if (lower === 'vod') return 'Telecel Cash';
  if (lower === 'atl') return 'AirtelTigo Money';
  return network || 'Mobile Money';
}

export default function GlobalExamsSeatsPage() {
  const { student, isLoading: authLoading } = useAuth();

  const [seatStats, setSeatStats] = useState<SeatStatsResponse | null>(null);
  const [loadingSeats, setLoadingSeats] = useState(true);
  const [hasToken, setHasToken] = useState(false);
  const [nowMs, setNowMs] = useState<number | null>(null);
  const [highlightRef, setHighlightRef] = useState<string | null>(null);
  const [passStatusMsg, setPassStatusMsg] = useState<string | null>(null);
  const [generatingPassId, setGeneratingPassId] = useState<string | null>(null);

  useEffect(() => {
    setHasToken(Boolean(getSessionToken()));
  }, [student?.phoneNumber]);

  const hasActiveSession = Boolean(student && hasToken);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      const refParam = new URLSearchParams(window.location.search).get('ref');
      if (refParam) setHighlightRef(refParam);
    }
  }, []);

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
          mySeats: data.mySeats || {},
          myRegistrations: Array.isArray(data.myRegistrations) ? data.myRegistrations : [],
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

  useEffect(() => {
    setNowMs(Date.now());
    const tick = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  const settings = seatStats?.settings || DEFAULT_GLOBAL_EXAM_SETTINGS;
  const examStartIso = seatStats?.examStartIso || settings.examStartIso || GLOBAL_EXAM_START_ISO;
  const examStartLabel = useMemo(() => formatGlobalExamStartUtc(examStartIso), [examStartIso]);
  const countdown = useMemo(
    () => (nowMs !== null ? getGlobalExamCountdownParts(examStartIso, nowMs) : null),
    [examStartIso, nowMs]
  );

  const capacity = seatStats?.capacity || settings.seatCapacity || GLOBAL_EXAM_SEAT_CAPACITY;
  const mySeatEntries = Object.entries(seatStats?.mySeats || {});
  const paidRegistrations = useMemo(
    () => (seatStats?.myRegistrations || []).filter((r) => r.status === 'paid'),
    [seatStats?.myRegistrations]
  );

  const confirmedRefRegistration = useMemo(
    () => (highlightRef ? paidRegistrations.find((r) => r.reference === highlightRef) : null),
    [highlightRef, paidRegistrations]
  );

  const allPassSeats = useMemo(
    () =>
      mySeatEntries.map(([subjId, seat]) => {
        const subj = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId);
        return {
          subjectName: subj?.name || subjId,
          subjectCode: subj?.code || subjId.toUpperCase(),
          seatNumber: seat.seatNumber,
          reference: seat.reference,
        };
      }),
    [mySeatEntries]
  );

  const handleDownloadAllPass = async () => {
    if (!student || allPassSeats.length === 0) return;
    setGeneratingPassId('all-download');
    try {
      await downloadSeatPassPng(
        {
          studentName: student.fullName,
          maskedPhone: maskPhoneForPass(student.phoneNumber),
          examStartIso,
          durationMinutes: settings.durationMinutes,
          capacity,
          seats: allPassSeats,
        },
        'academicprep-global-exam-seat-pass.png'
      );
      setPassStatusMsg('Pass Downloaded!');
      setTimeout(() => setPassStatusMsg(null), 2500);
    } finally {
      setGeneratingPassId(null);
    }
  };

  const handleShareAllPass = async () => {
    if (!student || allPassSeats.length === 0) return;
    setGeneratingPassId('all-share');
    try {
      const mode = await shareSeatPassPng(
        {
          studentName: student.fullName,
          maskedPhone: maskPhoneForPass(student.phoneNumber),
          examStartIso,
          durationMinutes: settings.durationMinutes,
          capacity,
          seats: allPassSeats,
        },
        'academicprep-global-exam-seat-pass.png'
      );
      setPassStatusMsg(mode === 'shared' ? 'Ready to Share!' : 'Pass Downloaded!');
      setTimeout(() => setPassStatusMsg(null), 2500);
    } finally {
      setGeneratingPassId(null);
    }
  };

  const handleDownloadSinglePass = async (subjId: string) => {
    if (!student) return;
    const seat = seatStats?.mySeats?.[subjId];
    if (!seat) return;
    const subj = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId);
    setGeneratingPassId(subjId);
    try {
      await downloadSeatPassPng(
        {
          studentName: student.fullName,
          maskedPhone: maskPhoneForPass(student.phoneNumber),
          examStartIso,
          durationMinutes: settings.durationMinutes,
          capacity,
          seats: [
            {
              subjectName: subj?.name || subjId,
              subjectCode: subj?.code || subjId.toUpperCase(),
              seatNumber: seat.seatNumber,
              reference: seat.reference,
            },
          ],
        },
        `academicprep-seat-${subjId}-${String(seat.seatNumber).padStart(4, '0')}.png`
      );
      setPassStatusMsg(`${subj?.name || subjId} pass downloaded!`);
      setTimeout(() => setPassStatusMsg(null), 2500);
    } finally {
      setGeneratingPassId(null);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        <GlobalExamStepHeader activeStep={3} seatCount={mySeatEntries.length} />

        {/* Live Exam Countdown Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 shadow-2xs flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-1.5 max-w-2xl">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900">
              Your Paid Global Exam Seats
            </h1>
            <p className="text-sm text-slate-600 leading-relaxed">
              Review every subject you paid for, download your official WhatsApp Status seat pass out of{' '}
              <strong className="text-slate-900">{capacity.toLocaleString()}</strong>, and track the live countdown to exam start.
            </p>
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 sm:p-5 shrink-0 w-full lg:w-auto">
            <div className="flex flex-wrap items-center justify-between gap-1.5 sm:gap-4 text-xs text-slate-500 mb-2.5">
              <span className="inline-flex items-center gap-1.5 font-medium text-slate-700">
                <Clock className="w-3.5 h-3.5 text-slate-600" />
                Exam Starts
              </span>
              <span className="font-mono font-medium text-slate-700">
                {examStartLabel}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1.5 sm:gap-2 text-center">
              {[
                { label: 'Days', value: countdown?.days },
                { label: 'Hours', value: countdown?.hours },
                { label: 'Mins', value: countdown?.minutes },
                { label: 'Secs', value: countdown?.seconds },
              ].map((unit) => (
                <div
                  key={unit.label}
                  className="bg-white border border-slate-200 rounded-lg px-1.5 sm:px-3 py-2 min-w-0"
                >
                  <div className="font-mono text-base sm:text-xl font-bold text-slate-900 tabular-nums">
                    {unit.value !== undefined ? String(unit.value).padStart(2, '0') : '--'}
                  </div>
                  <div className="text-[10px] uppercase tracking-wider text-slate-500 font-medium">
                    {unit.label}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Highlight Banner for Just-Completed Checkout */}
        {confirmedRefRegistration && (
          <section className="bg-white border border-emerald-200 rounded-2xl p-4 sm:p-5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
              <CheckCircle2 className="w-5 h-5 text-emerald-700" />
            </div>
            <div className="text-xs sm:text-sm">
              <span className="font-semibold text-slate-900">Payment confirmed</span>
              <span className="text-slate-600">
                {' '}
                &bull; {confirmedRefRegistration.packageLabel} &bull; Reference:{' '}
                <span className="font-mono text-slate-800">{confirmedRefRegistration.reference}</span>
              </span>
            </div>
          </section>
        )}

        {/* State 1: Loading */}
        {(authLoading || loadingSeats) && mySeatEntries.length === 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
            Loading your seat records...
          </section>
        )}

        {/* State 2: Not Signed In or Session Expired */}
        {!authLoading && !hasActiveSession && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs space-y-4">
            <div className="space-y-1.5 max-w-xl">
              <h2 className="text-base font-semibold text-slate-900">
                Sign in to view your paid seats
              </h2>
              <p className="text-xs text-slate-600 leading-relaxed">
                Paid seat numbers and Mobile Money receipts are saved under your AcademicPrep student phone number.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Link
                href="/login"
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
              >
                Sign In to View Paid Seats
              </Link>
              <Link
                href="/global-exams/packages"
                className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-semibold transition"
              >
                Select Subjects
              </Link>
            </div>
          </section>
        )}

        {/* State 3: Signed In With No Seats Yet */}
        {!authLoading && hasActiveSession && student && !loadingSeats && mySeatEntries.length === 0 && (
          <section className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 shadow-2xs space-y-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-slate-900">
                You haven&apos;t paid for any Global Exam seats yet.
              </h2>
              <p className="text-xs text-slate-600">
                Signed in as <strong className="text-slate-900">{student.fullName}</strong> ({student.phoneNumber}). Choose your subjects to reserve your exam seats.
              </p>
            </div>
            <Link
              href="/global-exams/packages"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition"
            >
              <span>Select Subjects</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </section>
        )}

        {/* State 4: Confirmed Paid Seats & Payment Summary */}
        {hasActiveSession && student && mySeatEntries.length > 0 && (
          <div className="space-y-8">
            {/* Section A: Your Confirmed Subject Seats */}
            <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-5">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Your Confirmed Subject Seats ({mySeatEntries.length})
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Candidate: {student.fullName} ({student.phoneNumber})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {passStatusMsg && (
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-medium">
                      <Check className="w-3.5 h-3.5" />
                      {passStatusMsg}
                    </span>
                  )}

                  <button
                    type="button"
                    disabled={generatingPassId !== null}
                    onClick={handleDownloadAllPass}
                    className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>
                      {generatingPassId === 'all-download'
                        ? 'Preparing Pass...'
                        : 'Download Seat Pass'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={generatingPassId !== null}
                    onClick={handleShareAllPass}
                    className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 disabled:opacity-60 text-slate-800 text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>
                      {generatingPassId === 'all-share' ? 'Opening...' : 'Share Pass'}
                    </span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {mySeatEntries.map(([subjId, seat]) => {
                  const subj = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId);
                  return (
                    <div
                      key={subjId}
                      className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 flex flex-col justify-between gap-3"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-900">
                            {subj?.name || subjId}
                          </div>
                          <div className="text-[10px] uppercase tracking-wider text-slate-500 font-medium mt-0.5">
                            {subj?.category === 'core' ? 'Core' : 'Elective'} &bull;{' '}
                            {subj?.code || subjId.toUpperCase()}
                          </div>
                        </div>

                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-mono text-xs font-semibold text-slate-900 shrink-0">
                          <Ticket className="w-3.5 h-3.5 text-blue-600" />
                          Seat #{String(seat.seatNumber).padStart(4, '0')} / {capacity.toLocaleString()}
                        </span>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-200/70">
                        <span className="text-[11px] text-slate-500 font-mono truncate">
                          Ref: {seat.reference}
                        </span>
                        <button
                          type="button"
                          disabled={generatingPassId !== null}
                          onClick={() => handleDownloadSinglePass(subjId)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-[11px] font-medium transition cursor-pointer shrink-0"
                        >
                          <Download className="w-3 h-3" />
                          <span>{generatingPassId === subjId ? '...' : 'Pass'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Section B: What You Paid For (Payment Summary) */}
            {paidRegistrations.length > 0 && (
              <section className="bg-white border border-slate-200 rounded-2xl p-6 shadow-2xs space-y-4">
                <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
                  <Receipt className="w-4 h-4 text-slate-700" />
                  <h2 className="text-base font-semibold text-slate-900">
                    What You Paid For ({paidRegistrations.length}{' '}
                    {paidRegistrations.length === 1 ? 'Receipt' : 'Receipts'})
                  </h2>
                </div>

                <div className="divide-y divide-slate-100">
                  {paidRegistrations.map((reg) => {
                    const paidDate = new Date(reg.paidAt || reg.createdAt).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'UTC',
                    });

                    return (
                      <div key={reg.reference} className="py-4 first:pt-1 last:pb-1 space-y-2.5">
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <div className="text-sm font-semibold text-slate-900">
                              {reg.packageLabel}
                            </div>
                            <div className="text-xs text-slate-500 mt-0.5">
                              {formatNetworkName(reg.network)} ({reg.momoPhone}) &bull; {paidDate} GMT &bull;{' '}
                              <span className="font-mono">{reg.reference}</span>
                            </div>
                          </div>
                          <div className="text-sm font-bold font-mono text-slate-900 shrink-0">
                            GH₵ {(Number(reg.amountPesewas || 0) / 100).toFixed(2)}
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2">
                          {(reg.subjectIds || []).map((subjId) => {
                            const subjName =
                              GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId)?.name || subjId;
                            const seatNum = reg.seatAssignments?.[subjId];
                            return (
                              <span
                                key={subjId}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700"
                              >
                                <span className="font-medium">{subjName}</span>
                                {seatNum ? (
                                  <span className="font-mono font-semibold text-slate-900">
                                    #{String(seatNum).padStart(4, '0')}
                                  </span>
                                ) : null}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Footer Actions */}
            <section className="flex flex-wrap items-center justify-between gap-3">
              <Link
                href="/global-exams"
                className="px-5 py-2.5 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-semibold transition"
              >
                View Prizes &amp; Rules
              </Link>
              <Link
                href="/global-exams/packages"
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition inline-flex items-center gap-1.5"
              >
                <span>Add More Subjects</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
