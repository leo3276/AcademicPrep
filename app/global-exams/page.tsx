'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  Info,
} from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { getSessionToken } from '@/lib/apiClient';
import {
  DEFAULT_GLOBAL_EXAM_SETTINGS,
  GLOBAL_EXAM_SEAT_CAPACITY,
  GLOBAL_EXAM_START_ISO,
  GlobalExamSettings,
  formatGlobalExamStartUtc,
  getGlobalExamCountdownParts,
  normalizeGlobalExamSettings,
} from '@/lib/globalExamsConfig';
import GlobalExamStepHeader from '@/components/GlobalExamStepHeader';

interface SeatStatsResponse {
  capacity: number;
  examStartIso: string;
  settings: GlobalExamSettings;
  mySeats: Record<string, { seatNumber: number; reference: string; paidAt: string }>;
}

export default function GlobalExamsPage() {
  const { student } = useAuth();

  const [seatStats, setSeatStats] = useState<SeatStatsResponse | null>(null);
  const [nowMs, setNowMs] = useState<number | null>(null);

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
        });
      }
    } catch {
      // Keep current snapshot on transient error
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 pb-24">
      <main className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12 space-y-8">
        <GlobalExamStepHeader activeStep={1} seatCount={mySeatEntries.length} />

        {settings.announcementNote && (
          <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex items-start gap-2.5 text-xs text-slate-700 shadow-2xs">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <span>{settings.announcementNote}</span>
          </div>
        )}

        {/* 1. Header & Live Countdown */}
        <section className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-8 shadow-2xs space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-2.5 max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-slate-100 text-slate-700 text-xs font-medium">
                  <Award className="w-3.5 h-3.5 text-blue-600" />
                  <span>National JHS Examination Championship</span>
                </div>
                {!settings.registrationOpen && (
                  <span className="inline-flex items-center px-2.5 py-1 rounded-full bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                    Registration Paused
                  </span>
                )}
              </div>
              <h1 className="text-2xl sm:text-4xl font-bold tracking-tight text-slate-900">
                Join AcademicPrep Global Exams
              </h1>
              <p className="text-sm text-slate-600 leading-relaxed">
                Compete individually across any of the 9 JHS subjects in a {settings.durationMinutes}-minute BECE-standard exam. Score {settings.passMarkPercent}%+ to win a brand-new laptop, cash prizes via Mobile Money, or past question booklets. Limited to{' '}
                <strong className="text-slate-900">
                  {capacity.toLocaleString()} seats per subject
                </strong>
                .
              </p>
            </div>

            {/* Countdown Timer */}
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
          </div>

          {student && mySeatEntries.length > 0 && (
            <div className="pt-4 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 text-xs text-slate-700">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                <span>
                  You already hold{' '}
                  <strong className="text-slate-900">
                    {mySeatEntries.length} confirmed{' '}
                    {mySeatEntries.length === 1 ? 'seat' : 'seats'}
                  </strong>{' '}
                  under {student.phoneNumber}.
                </span>
              </div>
              <Link
                href="/global-exams/seats"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 hover:text-blue-700 transition"
              >
                <span>
                  View Your {mySeatEntries.length} Paid{' '}
                  {mySeatEntries.length === 1 ? 'Seat' : 'Seats'}
                </span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          )}
        </section>

        {/* 2. Winning Prizes Showcase & How to Win */}
        <section className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-tight">
                Winning Prizes &amp; How to Win
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 mt-1">
                Every one of the 9 subjects has its own full prize pool and leaderboard.
              </p>
            </div>
            <span className="text-xs font-medium text-slate-500">
              {settings.passMarkPercent}% pass mark for Laptop &amp; cash prizes &bull; All other participants get a free 30-day trial
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {settings.prizes.map((prize, idx) => (
              <div
                key={`${prize.rank}-${idx}`}
                className="bg-white border border-slate-200 rounded-2xl overflow-hidden shadow-2xs flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-100 overflow-hidden border-b border-slate-100">
                  <img
                    src={
                      prize.image.startsWith('/global-exams/prize-') && !prize.image.includes('?')
                        ? `${prize.image}?v=2`
                        : prize.image
                    }
                    alt={prize.title}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 space-y-1.5 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-blue-600">
                      {prize.rank}
                    </div>
                    <h3 className="text-sm font-semibold text-slate-900 leading-snug">
                      {prize.title}
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      {prize.detail}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-100 text-[11px] font-medium text-slate-500">
                    {prize.qualification}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {/* Concise Rules Card */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-2xs grid grid-cols-1 md:grid-cols-3 gap-5 text-xs">
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">
                1. Exam Format ({settings.durationMinutes} Minutes)
              </div>
              <p className="text-slate-600 leading-relaxed">
                Covers all JHS 1–3 topics in your subject: Section A (objective MCQs) and Section B (multi-step problem solving) within a strict {settings.durationMinutes}-minute window.
              </p>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">2. Pass Mark &amp; Tie-Breaker</div>
              <p className="text-slate-600 leading-relaxed">
                Score <strong>{settings.passMarkPercent}% or higher</strong> to qualify for 1st–3rd Laptops, 4th–10th GH₵ 200 + 2 Past Questions, and 11th–50th GH₵ 50 prizes. All other participants receive a free 30-day AcademicPrep trial pass.
              </p>
            </div>
            <div className="space-y-1">
              <div className="font-semibold text-slate-900">3. Awards &amp; MoMo Verification</div>
              <p className="text-slate-600 leading-relaxed">
                Top 10 winners per subject verify their JHS identity and receive awards at our filmed ceremony; 11th–50th receive GH₵ 50 directly on MoMo within 48 hours.
              </p>
            </div>
          </div>
        </section>

        {/* 3. Simple Next Page Action */}
        <div className="flex justify-end">
          <Link
            href="/global-exams/packages"
            className="px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition inline-flex items-center gap-2"
          >
            <span>Next Page</span>
            <ArrowRight className="w-4 h-4" />
          </Link>
        </div>
      </main>
    </div>
  );
}
