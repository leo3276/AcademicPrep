'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Award,
  Check,
  CheckCircle2,
  Clock,
  Download,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Ticket,
  Trash2,
  Unlock,
  Users,
  X,
} from 'lucide-react';
import {
  ALL_SUBJECT_IDS,
  DEFAULT_GLOBAL_EXAM_SETTINGS,
  GLOBAL_EXAM_SUBJECTS,
  GlobalExamPackageId,
  GlobalExamPrizeTier,
  GlobalExamSettings,
  formatGlobalExamStartUtc,
  normalizeGlobalExamSettings,
  resolveGlobalExamSubjectsSelection,
} from '@/lib/globalExamsConfig';
import type {
  AdminGlobalExamDashboard,
  GlobalExamRegistration,
} from '@/lib/globalExamsStore';

type SubTab = 'overview' | 'candidates' | 'schedule' | 'prizes';

function isoToUtcDatetimeLocal(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '2027-02-24T16:00';
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `${y}-${m}-${day}T${hh}:${mm}`;
}

function utcDatetimeLocalToIso(localStr: string, fallbackIso: string): string {
  const clean = String(localStr || '').trim();
  if (!clean) return fallbackIso;
  const candidate = new Date(`${clean}:00.000Z`);
  if (Number.isNaN(candidate.getTime())) return fallbackIso;
  return candidate.toISOString();
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (/[",\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export default function AdminGlobalExamsControl() {
  const [dashboard, setDashboard] = useState<AdminGlobalExamDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('overview');

  // Filters on Candidates & Seats
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'paid' | 'pending' | 'failed' | 'expired'>('all');
  const [subjectFilter, setSubjectFilter] = useState<string>('all');

  // Draft Settings Form (Schedule, Pricing & Rules + Prizes)
  const [draftSettings, setDraftSettings] = useState<GlobalExamSettings>(DEFAULT_GLOBAL_EXAM_SETTINGS);
  const [examDatetimeUtcInput, setExamDatetimeUtcInput] = useState(() =>
    isoToUtcDatetimeLocal(DEFAULT_GLOBAL_EXAM_SETTINGS.examStartIso)
  );

  // Manual Grant Modal
  const [grantModalOpen, setGrantModalOpen] = useState(false);
  const [grantName, setGrantName] = useState('');
  const [grantPhone, setGrantPhone] = useState('');
  const [grantMode, setGrantMode] = useState<GlobalExamPackageId>('custom');
  const [grantSingleSubject, setGrantSingleSubject] = useState('math');
  const [grantCustomSubjects, setGrantCustomSubjects] = useState<string[]>(['math']);
  const [grantAmountGhs, setGrantAmountGhs] = useState('10');
  const [grantNote, setGrantNote] = useState('');

  const syncDraftFromSettings = useCallback((settings: GlobalExamSettings) => {
    const normalized = normalizeGlobalExamSettings(settings);
    setDraftSettings(normalized);
    setExamDatetimeUtcInput(isoToUtcDatetimeLocal(normalized.examStartIso));
  }, []);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/global-exams', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setFeedback({
          type: 'err',
          text: data?.error || 'Could not load Global Exams admin data.',
        });
        return;
      }
      setDashboard({
        settings: data.settings,
        summary: data.summary,
        subjectStats: data.subjectStats,
        registrations: data.registrations,
      });
      syncDraftFromSettings(data.settings);
    } catch {
      setFeedback({ type: 'err', text: 'Network error loading Global Exams dashboard.' });
    } finally {
      setLoading(false);
    }
  }, [syncDraftFromSettings]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const showToast = (type: 'ok' | 'err', text: string) => {
    setFeedback({ type, text });
    setTimeout(() => {
      setFeedback((curr) => (curr?.text === text ? null : curr));
    }, 4500);
  };

  const runAdminAction = async (
    actionKey: string,
    body: Record<string, any>,
    successMsg: string
  ) => {
    setBusyAction(actionKey);
    try {
      const res = await fetch('/api/admin/global-exams', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        showToast('err', data?.error || 'Admin action failed.');
        return null;
      }
      if (data.dashboard) {
        setDashboard(data.dashboard);
        syncDraftFromSettings(data.dashboard.settings);
      } else {
        await loadDashboard();
      }
      showToast('ok', successMsg);
      return data;
    } catch {
      showToast('err', 'Network error while saving admin change.');
      return null;
    } finally {
      setBusyAction(null);
    }
  };

  const handleToggleMasterRegistration = async () => {
    if (!dashboard) return;
    const nextOpen = !dashboard.settings.registrationOpen;
    await runAdminAction(
      'toggle_registration',
      {
        action: 'update_settings',
        settings: { registrationOpen: nextOpen },
      },
      nextOpen ? 'Global Exams registration is now OPEN.' : 'Global Exams registration PAUSED.'
    );
  };

  const handleToggleSubject = async (subjectId: string, subjName: string, currentlyDisabled: boolean) => {
    await runAdminAction(
      `toggle_subject_${subjectId}`,
      { action: 'toggle_subject', subjectId },
      currentlyDisabled ? `${subjName} registration reopened.` : `${subjName} registration closed.`
    );
  };

  const handleSaveScheduleSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedIso = utcDatetimeLocalToIso(examDatetimeUtcInput, draftSettings.examStartIso);
    await runAdminAction(
      'save_settings',
      {
        action: 'update_settings',
        settings: {
          registrationOpen: draftSettings.registrationOpen,
          examStartIso: resolvedIso,
          seatCapacity: Number(draftSettings.seatCapacity),
          passMarkPercent: Number(draftSettings.passMarkPercent),
          durationMinutes: Number(draftSettings.durationMinutes),
          announcementNote: draftSettings.announcementNote,
          pricesGhs: draftSettings.pricesGhs,
          bulkDiscountMinSubjects: Number(draftSettings.bulkDiscountMinSubjects),
          bulkDiscountGhs: Number(draftSettings.bulkDiscountGhs),
        },
      },
      'Schedule, pricing & rules updated cleanly.'
    );
  };

  const handleSavePrizes = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAdminAction(
      'save_prizes',
      {
        action: 'update_settings',
        settings: {
          prizes: draftSettings.prizes,
        },
      },
      'Prize showcase updated cleanly.'
    );
  };

  const handleUpdatePrizeField = (
    idx: number,
    field: keyof GlobalExamPrizeTier,
    value: string
  ) => {
    setDraftSettings((prev) => {
      const nextPrizes = prev.prizes.map((p, i) =>
        i === idx ? { ...p, [field]: value } : p
      );
      return { ...prev, prizes: nextPrizes };
    });
  };

  const handleGrantModeChange = (mode: GlobalExamPackageId) => {
    setGrantMode(mode);
    const currentSettings = dashboard?.settings || DEFAULT_GLOBAL_EXAM_SETTINGS;
    const prices = currentSettings.pricesGhs;
    if (mode === 'single') setGrantAmountGhs(String(prices.single));
    else if (mode === 'core') setGrantAmountGhs(String(prices.core));
    else if (mode === 'electives') setGrantAmountGhs(String(prices.electives));
    else if (mode === 'all') setGrantAmountGhs(String(prices.all));
    else {
      const resolved = resolveGlobalExamSubjectsSelection(grantCustomSubjects, currentSettings);
      setGrantAmountGhs(String(resolved?.amountGhs ?? 0));
    }
  };

  const handleManualGrantSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await runAdminAction(
      'manual_grant',
      {
        action: 'manual_grant',
        studentName: grantName,
        studentPhone: grantPhone,
        packageId: grantMode === 'custom' ? 'single' : grantMode,
        singleSubjectId: grantMode === 'single' ? grantSingleSubject : undefined,
        customSubjectIds: grantMode === 'custom' ? grantCustomSubjects : undefined,
        amountGhs: Number(grantAmountGhs),
        note: grantNote,
      },
      'Candidate seat granted & assigned.'
    );
    if (res) {
      setGrantModalOpen(false);
      setGrantName('');
      setGrantPhone('');
      setGrantNote('');
    }
  };

  const filteredRegistrations = useMemo(() => {
    const list = dashboard?.registrations || [];
    const q = searchQuery.trim().toLowerCase();

    return list.filter((reg) => {
      if (statusFilter !== 'all' && reg.status !== statusFilter) return false;
      if (subjectFilter !== 'all' && !(reg.subjectIds || []).includes(subjectFilter)) return false;
      if (!q) return true;

      const seatStrings = Object.values(reg.seatAssignments || {}).map(
        (n) => `#${String(n).padStart(4, '0')}`
      );
      const haystack = [
        reg.studentName,
        reg.studentPhone,
        reg.momoPhone,
        reg.reference,
        reg.packageLabel,
        ...seatStrings,
      ]
        .join(' ')
        .toLowerCase();

      return haystack.includes(q);
    });
  }, [dashboard?.registrations, searchQuery, statusFilter, subjectFilter]);

  const handleExportCsv = () => {
    const rows = filteredRegistrations;
    const header = [
      'Reference',
      'Status',
      'Student Name',
      'Student Phone',
      'MoMo Phone',
      'Network',
      'Package',
      'Amount (GHS)',
      'Subjects & Seats',
      'Paid At (UTC)',
      'Created At (UTC)',
    ];

    const lines = [header.map(csvEscape).join(',')];
    for (const r of rows) {
      const seatSummary = (r.subjectIds || [])
        .map((id) => {
          const name = GLOBAL_EXAM_SUBJECTS.find((s) => s.id === id)?.code || id;
          const seat = r.seatAssignments?.[id];
          return seat ? `${name}:#${String(seat).padStart(4, '0')}` : name;
        })
        .join(' | ');

      lines.push(
        [
          r.reference,
          r.status,
          r.studentName,
          r.studentPhone,
          r.momoPhone,
          r.network,
          r.packageLabel,
          (Number(r.amountPesewas || 0) / 100).toFixed(2),
          seatSummary,
          r.paidAt || '',
          r.createdAt || '',
        ]
          .map(csvEscape)
          .join(',')
      );
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `global-exams-registrations-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const summary = dashboard?.summary;
  const settings = dashboard?.settings || DEFAULT_GLOBAL_EXAM_SETTINGS;

  return (
    <div className="space-y-6">
      {/* Top Header Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-4 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2.5 flex-wrap">
            <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-800 border border-slate-200 flex items-center justify-center">
              <Award className="w-4 h-4" />
            </div>
            <h2 className="text-base font-bold text-slate-900">
              Global Exams Control Center
            </h2>
            <span
              className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                settings.registrationOpen
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  settings.registrationOpen ? 'bg-emerald-600' : 'bg-rose-600'
                }`}
              />
              {settings.registrationOpen ? 'REGISTRATION OPEN' : 'REGISTRATION PAUSED'}
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-1">
            Exam Start: <span className="font-mono text-slate-700">{formatGlobalExamStartUtc(settings.examStartIso)}</span> &bull;{' '}
            {settings.seatCapacity.toLocaleString()} seats/subject &bull; Pass Mark {settings.passMarkPercent}%
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busyAction !== null}
            onClick={handleToggleMasterRegistration}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 border cursor-pointer ${
              settings.registrationOpen
                ? 'bg-white border-rose-200 text-rose-700 hover:bg-rose-50'
                : 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700'
            }`}
          >
            {settings.registrationOpen ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
            <span>{settings.registrationOpen ? 'Pause Registration' : 'Open Registration'}</span>
          </button>

          <button
            type="button"
            onClick={() => {
              handleGrantModeChange('custom');
              setGrantModalOpen(true);
            }}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Manual Grant Seat</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-semibold transition flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export CSV</span>
          </button>

          <button
            type="button"
            disabled={loading}
            onClick={loadDashboard}
            className="px-3 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-700 text-xs font-medium transition flex items-center gap-1.5 cursor-pointer"
            title="Refresh data"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
        </div>
      </div>

      {/* Inline Feedback Toast */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs flex items-center gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-700'
          }`}
        >
          {feedback.type === 'ok' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0" />
          )}
          <span className="font-medium">{feedback.text}</span>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
            Total Revenue
          </div>
          <div className="text-lg sm:text-2xl font-bold font-mono text-slate-900 break-words">
            GH₵ {(summary?.totalRevenueGhs || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] text-slate-500">
            From {summary?.totalPaidRegistrations || 0} paid orders
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
            Paid Candidates
          </div>
          <div className="text-lg sm:text-2xl font-bold font-mono text-slate-900 break-words">
            {summary?.uniqueCandidates || 0}
          </div>
          <div className="text-[11px] text-slate-500">
            Unique student accounts
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
            Total Booked Seats
          </div>
          <div className="text-lg sm:text-2xl font-bold font-mono text-slate-900 break-words">
            {(summary?.totalBookedSeats || 0).toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-500">
            of {(summary?.totalCapacity || settings.seatCapacity * 9).toLocaleString()} across 9 subjects
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="text-[11px] font-medium text-slate-500 uppercase tracking-wider">
            Pending / Failed
          </div>
          <div className="text-lg sm:text-2xl font-bold font-mono text-slate-900 break-words">
            {summary?.totalPendingRegistrations || 0}{' '}
            <span className="text-sm font-normal text-slate-400">
              / {summary?.totalFailedRegistrations || 0}
            </span>
          </div>
          <div className="text-[11px] text-slate-500">
            Awaiting PIN / Declined or expired
          </div>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        {[
          { id: 'overview', label: 'Overview & Subjects' },
          { id: 'candidates', label: `Candidates & Seats (${dashboard?.registrations.length || 0})` },
          { id: 'schedule', label: 'Schedule, Pricing & Rules' },
          { id: 'prizes', label: 'Prizes Editor' },
        ].map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setSubTab(tab.id as SubTab)}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold transition cursor-pointer ${
              subTab === tab.id
                ? 'bg-slate-900 text-white'
                : 'bg-white border border-slate-200 text-slate-600 hover:text-slate-900'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: OVERVIEW & SUBJECTS */}
      {subTab === 'overview' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Live Seat Occupancy by Subject ({settings.seatCapacity.toLocaleString()} capacity)
                </h3>
                <p className="text-xs text-slate-500">
                  Toggle any individual subject Open or Closed without pausing the whole exam.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {(dashboard?.subjectStats || []).map((subj) => {
                const pct = subj.capacity > 0 ? Math.min(100, Math.round((subj.booked / subj.capacity) * 100)) : 0;
                return (
                  <div
                    key={subj.id}
                    className={`border rounded-xl p-4 space-y-3 ${
                      subj.disabled
                        ? 'border-slate-200 bg-slate-50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-xs font-semibold text-slate-900">{subj.name}</div>
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          {subj.category} &bull; {subj.code}
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busyAction === `toggle_subject_${subj.id}`}
                        onClick={() => handleToggleSubject(subj.id, subj.name, subj.disabled)}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition cursor-pointer ${
                          subj.disabled
                            ? 'bg-rose-50 border-rose-200 text-rose-700 hover:bg-rose-100'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700 hover:bg-emerald-100'
                        }`}
                      >
                        {subj.disabled ? 'Closed' : 'Open'}
                      </button>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[11px] font-mono">
                        <span className="font-semibold text-slate-900">
                          {subj.booked.toLocaleString()} / {subj.capacity.toLocaleString()} booked
                        </span>
                        <span className="text-slate-500">{subj.remaining.toLocaleString()} left</span>
                      </div>
                      <div className="w-full h-1.5 rounded-full bg-slate-100 overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded-full"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Package Revenue Breakdown */}
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">Registration Sales Breakdown</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              {(
                [
                  { id: 'single', label: 'Single Subject', priceLabel: `GH₵ ${settings.pricesGhs.single}` },
                  { id: 'custom', label: 'Multi-Subject', priceLabel: `GH₵ ${settings.pricesGhs.single}/subj` },
                  { id: 'all', label: 'All 9 Subjects', priceLabel: `GH₵ ${settings.pricesGhs.single}/subj` },
                  { id: 'core', label: 'All 4 Core (Legacy)', priceLabel: `GH₵ ${settings.pricesGhs.core}` },
                  { id: 'electives', label: 'All 5 Electives (Legacy)', priceLabel: `GH₵ ${settings.pricesGhs.electives}` },
                ] as const
              ).map((pkg) => {
                const stats = summary?.revenueByPackage?.[pkg.id] || { count: 0, revenueGhs: 0 };
                return (
                  <div
                    key={pkg.id}
                    className="border border-slate-200 rounded-xl p-4 bg-slate-50/50 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 truncate">{pkg.label}</span>
                      <span className="font-mono text-slate-500 shrink-0">{pkg.priceLabel}</span>
                    </div>
                    <div className="text-lg font-bold font-mono text-slate-900">
                      GH₵ {stats.revenueGhs.toFixed(2)}
                    </div>
                    <div className="text-[11px] text-slate-500">{stats.count} paid orders</div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: CANDIDATES & SEATS */}
      {subTab === 'candidates' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search by student name, phone, reference, or #seat (e.g. #0012)..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div className="grid grid-cols-2 sm:flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as any)}
                className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:border-slate-900"
              >
                <option value="all">All Statuses</option>
                <option value="paid">Paid</option>
                <option value="pending">Pending</option>
                <option value="failed">Failed / Revoked</option>
                <option value="expired">Expired</option>
              </select>

              <select
                value={subjectFilter}
                onChange={(e) => setSubjectFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 rounded-xl border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:border-slate-900"
              >
                <option value="all">All 9 Subjects</option>
                {GLOBAL_EXAM_SUBJECTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredRegistrations.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No registrations match your filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 text-[11px] uppercase tracking-wider text-slate-500">
                    <th className="py-2.5 pr-3 font-semibold">Candidate</th>
                    <th className="py-2.5 pr-3 font-semibold">Package &amp; Amount</th>
                    <th className="py-2.5 pr-3 font-semibold">Subjects &amp; Seats</th>
                    <th className="py-2.5 pr-3 font-semibold">Status</th>
                    <th className="py-2.5 pr-3 font-semibold">Reference &amp; Date</th>
                    <th className="py-2.5 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredRegistrations.map((reg: GlobalExamRegistration) => {
                    const statusBadge =
                      reg.status === 'paid'
                        ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                        : reg.status === 'pending'
                        ? 'bg-amber-50 text-amber-700 border-amber-200'
                        : 'bg-rose-50 text-rose-700 border-rose-200';

                    const dateStr = new Date(reg.paidAt || reg.createdAt).toLocaleString('en-GB', {
                      day: '2-digit',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                      timeZone: 'UTC',
                    });

                    return (
                      <tr key={reg.reference} className="align-top">
                        <td className="py-3 pr-3">
                          <div className="font-semibold text-slate-900">{reg.studentName}</div>
                          <div className="font-mono text-[11px] text-slate-500">{reg.studentPhone}</div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900">{reg.packageLabel}</div>
                          <div className="font-mono text-[11px] text-slate-600">
                            GH₵ {(Number(reg.amountPesewas || 0) / 100).toFixed(2)}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="flex flex-wrap gap-1.5 max-w-xs">
                            {(reg.subjectIds || []).map((subjId) => {
                              const code =
                                GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId)?.code || subjId;
                              const seatNum = reg.seatAssignments?.[subjId];
                              return (
                                <span
                                  key={subjId}
                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-50 border border-slate-200 font-mono text-[10px] text-slate-700"
                                >
                                  <span>{code}</span>
                                  {seatNum ? (
                                    <span className="font-bold text-slate-900">
                                      #{String(seatNum).padStart(4, '0')}
                                    </span>
                                  ) : null}
                                </span>
                              );
                            })}
                          </div>
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase border ${statusBadge}`}
                          >
                            {reg.revokedByAdmin ? 'revoked' : reg.status}
                          </span>
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-mono text-[11px] text-slate-700">{reg.reference}</div>
                          <div className="text-[11px] text-slate-500">{dateStr} GMT</div>
                        </td>
                        <td className="py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            {reg.status === 'pending' && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  runAdminAction(
                                    `approve_${reg.reference}`,
                                    { action: 'approve_pending', reference: reg.reference },
                                    `Approved ${reg.reference} and assigned seat numbers.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold cursor-pointer"
                              >
                                Approve
                              </button>
                            )}

                            {reg.status === 'paid' && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  runAdminAction(
                                    `revoke_${reg.reference}`,
                                    {
                                      action: 'revoke_registration',
                                      reference: reg.reference,
                                      reason: 'Revoked by administrator',
                                    },
                                    `Revoked registration ${reg.reference}.`
                                  )
                                }
                                className="px-2.5 py-1 rounded-lg bg-white border border-rose-200 hover:bg-rose-50 text-rose-700 text-[11px] font-semibold cursor-pointer"
                              >
                                Revoke
                              </button>
                            )}

                            {reg.status !== 'paid' && (
                              <button
                                type="button"
                                disabled={busyAction !== null}
                                onClick={() =>
                                  runAdminAction(
                                    `delete_${reg.reference}`,
                                    { action: 'delete_registration', reference: reg.reference },
                                    `Deleted ${reg.reference}.`
                                  )
                                }
                                className="p-1.5 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-500 hover:text-rose-600 cursor-pointer"
                                title="Delete entry"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: SCHEDULE, PRICING & RULES */}
      {subTab === 'schedule' && (
        <form
          onSubmit={handleSaveScheduleSettings}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6"
        >
          <div className="flex items-center gap-2 pb-3 border-b border-slate-100">
            <Settings className="w-4 h-4 text-slate-700" />
            <h3 className="text-sm font-semibold text-slate-900">
              Schedule, Capacity, Package Pricing &amp; Rules
            </h3>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Exam Start Date &amp; Time (GMT / UTC)
              </label>
              <input
                type="datetime-local"
                value={examDatetimeUtcInput}
                onChange={(e) => setExamDatetimeUtcInput(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Seat Capacity Per Subject
              </label>
              <input
                type="number"
                min={50}
                max={100000}
                value={draftSettings.seatCapacity}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    seatCapacity: Number(e.target.value || 5000),
                  }))
                }
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Pass Mark (%) &amp; Exam Duration (mins)
              </label>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  min={1}
                  max={100}
                  value={draftSettings.passMarkPercent}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      passMarkPercent: Number(e.target.value || 80),
                    }))
                  }
                  placeholder="80%"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
                />
                <input
                  type="number"
                  min={15}
                  max={300}
                  value={draftSettings.durationMinutes}
                  onChange={(e) =>
                    setDraftSettings((prev) => ({
                      ...prev,
                      durationMinutes: Number(e.target.value || 90),
                    }))
                  }
                  placeholder="90 mins"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Price Per Subject (GH₵)
              </label>
              <input
                type="number"
                min={1}
                max={5000}
                value={draftSettings.pricesGhs.single}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    pricesGhs: {
                      ...prev.pricesGhs,
                      single: Number(e.target.value || 1),
                    },
                  }))
                }
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Bulk Discount (GH₵)
              </label>
              <input
                type="number"
                min={0}
                max={500}
                value={draftSettings.bulkDiscountGhs}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    bulkDiscountGhs: Number(e.target.value || 0),
                  }))
                }
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>

            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Min Subjects for Discount
              </label>
              <input
                type="number"
                min={2}
                max={9}
                value={draftSettings.bulkDiscountMinSubjects}
                onChange={(e) =>
                  setDraftSettings((prev) => ({
                    ...prev,
                    bulkDiscountMinSubjects: Number(e.target.value || 8),
                  }))
                }
                required
                className="w-full px-3 py-2 rounded-xl border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Default 8 = more than 7 subjects
              </p>
            </div>
          </div>

          <div className="text-xs">
            <label className="block font-medium text-slate-700 mb-1">
              Public Announcement Note (optional — shown on Global Exams pages)
            </label>
            <input
              type="text"
              value={draftSettings.announcementNote}
              onChange={(e) =>
                setDraftSettings((prev) => ({ ...prev, announcementNote: e.target.value }))
              }
              placeholder="e.g. Mock practice papers unlock 7 days before the exam."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 text-slate-900 focus:outline-none focus:border-slate-900"
            />
          </div>

          <div className="flex items-center justify-between pt-3 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={draftSettings.registrationOpen}
                onChange={(e) =>
                  setDraftSettings((prev) => ({ ...prev, registrationOpen: e.target.checked }))
                }
                className="rounded border-slate-300"
              />
              <span>Accepting new candidate seat registrations</span>
            </label>

            <button
              type="submit"
              disabled={busyAction === 'save_settings'}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition flex items-center gap-2 cursor-pointer"
            >
              {busyAction === 'save_settings' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Schedule, Pricing &amp; Rules</span>
            </button>
          </div>
        </form>
      )}

      {/* SUB-TAB 4: PRIZES EDITOR */}
      {subTab === 'prizes' && (
        <form
          onSubmit={handleSavePrizes}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5"
        >
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
            <div>
              <h3 className="text-sm font-semibold text-slate-900">
                Edit Winning Prize Cards
              </h3>
              <p className="text-xs text-slate-500">
                Changes update `/global-exams` immediately for all students and parents.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {draftSettings.prizes.map((tier, idx) => (
              <div
                key={idx}
                className="border border-slate-200 rounded-xl p-4 space-y-3 bg-slate-50/40 text-xs"
              >
                <div className="font-semibold text-slate-900">Prize Card #{idx + 1}</div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Rank Label</label>
                  <input
                    type="text"
                    value={tier.rank}
                    onChange={(e) => handleUpdatePrizeField(idx, 'rank', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    value={tier.title}
                    onChange={(e) => handleUpdatePrizeField(idx, 'title', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={tier.detail}
                    onChange={(e) => handleUpdatePrizeField(idx, 'detail', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Qualification Line</label>
                  <input
                    type="text"
                    value={tier.qualification}
                    onChange={(e) => handleUpdatePrizeField(idx, 'qualification', e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>
            ))}
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={busyAction === 'save_prizes'}
              className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition flex items-center gap-2 cursor-pointer"
            >
              {busyAction === 'save_prizes' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>Save Prizes</span>
            </button>
          </div>
        </form>
      )}

      {/* MANUAL GRANT SEAT MODAL */}
      {grantModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/40 backdrop-blur-xs overflow-y-auto">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full shadow-lg overflow-hidden my-auto">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Manually Grant Global Exam Seat
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Assign official seat numbers for cash/bank payments or scholarships.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrantModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleManualGrantSubmit} className="p-5 space-y-3.5 text-xs">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Student Full Name</label>
                <input
                  type="text"
                  value={grantName}
                  onChange={(e) => setGrantName(e.target.value)}
                  placeholder="e.g. Ama Boateng"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">
                  Student Phone Number (10 digits)
                </label>
                <input
                  type="tel"
                  value={grantPhone}
                  onChange={(e) => setGrantPhone(e.target.value)}
                  placeholder="024 123 4567"
                  required
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">Package</label>
                <select
                  value={grantMode}
                  onChange={(e) => handleGrantModeChange(e.target.value as GlobalExamPackageId)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-900"
                >
                  <option value="custom">Custom Subjects Selection (GH₵ {settings.pricesGhs.single}/subj)</option>
                  <option value="single">Single Subject (GH₵ {settings.pricesGhs.single})</option>
                  <option value="all">All 9 Subjects (GH₵ {settings.pricesGhs.all})</option>
                  <option value="core">All 4 Core Subjects (GH₵ {settings.pricesGhs.core})</option>
                  <option value="electives">All 5 Elective Subjects (GH₵ {settings.pricesGhs.electives})</option>
                </select>
              </div>

              {grantMode === 'single' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Subject</label>
                  <select
                    value={grantSingleSubject}
                    onChange={(e) => setGrantSingleSubject(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:outline-none focus:border-slate-900"
                  >
                    {GLOBAL_EXAM_SUBJECTS.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {grantMode === 'custom' && (
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Pick Subjects</label>
                  <div className="grid grid-cols-2 gap-1.5 p-2.5 rounded-lg border border-slate-200 bg-slate-50">
                    {GLOBAL_EXAM_SUBJECTS.map((s) => {
                      const checked = grantCustomSubjects.includes(s.id);
                      return (
                        <label key={s.id} className="inline-flex items-center gap-1.5 text-[11px] text-slate-800 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => {
                              const nextSubjects = grantCustomSubjects.includes(s.id)
                                ? grantCustomSubjects.filter((id) => id !== s.id)
                                : [...grantCustomSubjects, s.id];
                              setGrantCustomSubjects(nextSubjects);
                              const resolved = resolveGlobalExamSubjectsSelection(
                                nextSubjects,
                                dashboard?.settings || DEFAULT_GLOBAL_EXAM_SETTINGS
                              );
                              setGrantAmountGhs(String(resolved?.amountGhs ?? 0));
                            }}
                          />
                          <span>{s.name}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Amount Recorded (GH₵)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={5000}
                    value={grantAmountGhs}
                    onChange={(e) => setGrantAmountGhs(e.target.value)}
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 font-mono text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">
                    Note (optional)
                  </label>
                  <input
                    type="text"
                    value={grantNote}
                    onChange={(e) => setGrantNote(e.target.value)}
                    placeholder="Cash / Scholarship"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setGrantModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={
                    busyAction === 'manual_grant' ||
                    (grantMode === 'custom' && grantCustomSubjects.length === 0)
                  }
                  className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {busyAction === 'manual_grant' && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Grant Seat Now</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
