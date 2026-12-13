'use client';

import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  Clock,
  Loader2,
  RefreshCw,
  Smartphone,
  Ticket,
  X,
} from 'lucide-react';
import { useAuth } from '@/lib/authContext';
import { getSessionToken } from '@/lib/apiClient';
import { formatMomoErrorMessage } from '@/lib/momoErrors';
import { EducationLevel } from '@/lib/types';
import {
  GLOBAL_EXAM_SEAT_CAPACITY,
  GLOBAL_EXAM_SUBJECTS,
  ResolvedGlobalExamSelection,
} from '@/lib/globalExamsConfig';

interface GlobalExamCheckoutModalProps {
  isOpen: boolean;
  onClose: () => void;
  selection: ResolvedGlobalExamSelection | null;
  examStartIso: string;
  seatCapacity?: number;
  onSuccess?: (seatAssignments: Record<string, number>, reference: string) => void;
  onViewSeats?: (reference: string) => void;
}

type MomoNetworkOption = {
  id: 'mtn' | 'vod' | 'atl';
  label: string;
  sub: string;
};

const NETWORKS: MomoNetworkOption[] = [
  { id: 'mtn', label: 'MTN MoMo', sub: '024 / 054 / 055 / 059' },
  { id: 'vod', label: 'Telecel', sub: '020 / 050' },
  { id: 'atl', label: 'AirtelTigo', sub: '027 / 057 / 026' },
];

function normalizeGhanaPhoneInput(raw: string): string {
  let digits = String(raw || '').replace(/\D/g, '');
  if (digits.startsWith('233') && digits.length >= 12) {
    digits = '0' + digits.slice(3);
  }
  return digits.slice(0, 10);
}

function detectNetworkFromPhone(phone: string): 'mtn' | 'vod' | 'atl' {
  const digits = normalizeGhanaPhoneInput(phone);
  if (/^0(20|50)/.test(digits)) return 'vod';
  if (/^0(26|56|27|57)/.test(digits)) return 'atl';
  return 'mtn';
}

const POLL_INTERVAL_MS = 3000;
const TIMEOUT_SECONDS = 150;

export default function GlobalExamCheckoutModal({
  isOpen,
  onClose,
  selection,
  examStartIso,
  seatCapacity = GLOBAL_EXAM_SEAT_CAPACITY,
  onSuccess,
  onViewSeats,
}: GlobalExamCheckoutModalProps) {
  const { student, signInStudent, registerStudent, logoutStudent } = useAuth();

  const [hasToken, setHasToken] = useState(false);
  const [network, setNetwork] = useState<'mtn' | 'vod' | 'atl'>('mtn');
  const [momoPhone, setMomoPhone] = useState('');

  // Inline auth when student clicks pay without an active session
  const [authMode, setAuthMode] = useState<'signin' | 'register'>('signin');
  const [authPhone, setAuthPhone] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authName, setAuthName] = useState('');
  const [authLevel, setAuthLevel] = useState<EducationLevel>('JHS 3');
  const [isAuthenticating, setIsAuthenticating] = useState(false);

  // Payment flow state
  const [stage, setStage] = useState<'form' | 'send_otp' | 'waiting_pin' | 'success' | 'failed'>('form');
  const [reference, setReference] = useState('');
  const [promptMessage, setPromptMessage] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(TIMEOUT_SECONDS);
  const [error, setError] = useState('');
  const [assignedSeats, setAssignedSeats] = useState<Record<string, number>>({});

  // Sync token & prefill phones cleanly ONLY when modal opens or student changes
  useEffect(() => {
    if (!isOpen) return;
    const tokenPresent = Boolean(getSessionToken());
    setHasToken(tokenPresent);
    setStage('form');
    setReference('');
    setPromptMessage('');
    setOtpInput('');
    setError('');
    setSecondsLeft(TIMEOUT_SECONDS);
    setAssignedSeats({});

    if (student?.phoneNumber) {
      const normalized = normalizeGhanaPhoneInput(student.phoneNumber);
      setMomoPhone(normalized);
      setNetwork(detectNetworkFromPhone(normalized));
      if (!tokenPresent) {
        setAuthPhone(normalized);
        setAuthMode('signin');
      }
    } else {
      setMomoPhone('');
    }
  }, [isOpen, student?.phoneNumber]);

  const hasActiveSession = Boolean(student && hasToken);

  // Countdown + status polling while waiting for MoMo PIN approval
  useEffect(() => {
    if (!isOpen || stage !== 'waiting_pin' || !reference) return;

    const timer = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    const poller = setInterval(async () => {
      try {
        const token = getSessionToken();
        const res = await fetch(
          `/api/global-exams/status?reference=${encodeURIComponent(reference)}`,
          {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
            cache: 'no-store',
          }
        );
        if (res.status === 401) {
          clearInterval(poller);
          clearInterval(timer);
          await logoutStudent();
          setHasToken(false);
          setStage('form');
          setError('Session expired. Please sign in again.');
          return;
        }
        const data = await res.json().catch(() => null);
        if (!data?.success) return;

        if (data.status === 'paid') {
          clearInterval(poller);
          clearInterval(timer);
          const seats = (data.seatAssignments || {}) as Record<string, number>;
          setAssignedSeats(seats);
          setStage('success');
          if (onSuccess) onSuccess(seats, reference);
        } else if (data.status === 'failed' || data.status === 'expired') {
          clearInterval(poller);
          clearInterval(timer);
          setError(
            formatMomoErrorMessage(
              data.failureReason,
              'Mobile Money payment was not completed.'
            )
          );
          setStage('failed');
        }
      } catch {
        // Keep polling on transient network blip
      }
    }, POLL_INTERVAL_MS);

    return () => {
      clearInterval(timer);
      clearInterval(poller);
    };
  }, [isOpen, stage, reference, onSuccess, logoutStudent]);

  useEffect(() => {
    if (stage === 'waiting_pin' && secondsLeft === 0 && reference) {
      const token = getSessionToken();
      fetch(
        `/api/global-exams/status?reference=${encodeURIComponent(reference)}&timeout=1`,
        { headers: token ? { Authorization: `Bearer ${token}` } : {}, cache: 'no-store' }
      )
        .then((r) => r.json())
        .then((data) => {
          if (data?.status === 'paid') {
            const seats = (data.seatAssignments || {}) as Record<string, number>;
            setAssignedSeats(seats);
            setStage('success');
            if (onSuccess) onSuccess(seats, reference);
          } else {
            setError('Payment confirmation timed out. Please try again.');
            setStage('failed');
          }
        })
        .catch(() => {
          setError('Payment confirmation timed out. Please try again.');
          setStage('failed');
        });
    }
  }, [stage, secondsLeft, reference, onSuccess]);

  if (!isOpen || !selection) return null;

  const subjectNames = selection.subjectIds.map(
    (id) => GLOBAL_EXAM_SUBJECTS.find((s) => s.id === id)?.name || id
  );

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanPhone = normalizeGhanaPhoneInput(authPhone);
    if (!/^0[2356]\d{8}$/.test(cleanPhone)) {
      setError('Enter a valid 10-digit Ghana phone number (e.g. 0241234567).');
      return;
    }
    if (!authPassword.trim() || authPassword.trim().length < 4) {
      setError('Enter your password or 4-digit PIN.');
      return;
    }

    setIsAuthenticating(true);
    try {
      if (authMode === 'signin') {
        const res = await signInStudent(cleanPhone, authPassword.trim());
        if (!res.success) {
          setError(res.error || 'Incorrect phone number or password.');
          return;
        }
      } else {
        if (!authName.trim()) {
          setError('Please enter your full name.');
          return;
        }
        const res = await registerStudent({
          phoneNumber: cleanPhone,
          fullName: authName.trim(),
          currentLevel: authLevel,
          password: authPassword.trim(),
        });
        if (!res.success) {
          setError(res.error || 'Could not create account.');
          return;
        }
      }
      setHasToken(Boolean(getSessionToken()));
      setMomoPhone(cleanPhone);
      setNetwork(detectNetworkFromPhone(cleanPhone));
    } finally {
      setIsAuthenticating(false);
    }
  };

  const handleStartCharge = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    const cleanMomo = normalizeGhanaPhoneInput(momoPhone);
    if (!/^0[235]\d{8}$/.test(cleanMomo)) {
      setError('Enter a valid 10-digit Ghana Mobile Money number (e.g. 0241234567).');
      return;
    }

    const token = getSessionToken();
    if (!student || !token) {
      setHasToken(false);
      setError('Please sign in or create an account first.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/global-exams/charge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          phone: cleanMomo,
          network,
          packageId: selection.packageId,
          subjectIds: selection.subjectIds,
          singleSubjectId:
            selection.packageId === 'single' ? selection.subjectIds[0] : undefined,
        }),
      });

      if (res.status === 401) {
        await logoutStudent();
        setHasToken(false);
        setStage('form');
        setError('Session expired. Please sign in again to pay.');
        return;
      }

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setError(
          formatMomoErrorMessage(
            data?.message,
            'Could not initiate Mobile Money prompt. Please try again.'
          )
        );
        return;
      }

      const ref = data.reference;
      setReference(ref);

      if (data.status === 'paid') {
        const seats = (data.seatAssignments || {}) as Record<string, number>;
        setAssignedSeats(seats);
        setStage('success');
        if (onSuccess) onSuccess(seats, ref);
        return;
      }

      setPromptMessage(
        data.message || 'Check your phone and enter your MoMo PIN to confirm payment.'
      );
      setSecondsLeft(TIMEOUT_SECONDS);
      setStage(data.status === 'send_otp' ? 'send_otp' : 'waiting_pin');
    } catch {
      setError('Network error while connecting to Mobile Money. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmitOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!otpInput.trim()) {
      setError('Enter the OTP sent to your phone.');
      return;
    }

    const token = getSessionToken();
    if (!token) {
      await logoutStudent();
      setHasToken(false);
      setStage('form');
      setError('Session expired. Please sign in again to pay.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/global-exams/submit-otp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ reference, otp: otpInput.trim() }),
      });

      if (res.status === 401) {
        await logoutStudent();
        setHasToken(false);
        setStage('form');
        setError('Session expired. Please sign in again to pay.');
        return;
      }

      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success) {
        setError(
          formatMomoErrorMessage(
            data?.message,
            'Invalid OTP. Please check and try again.'
          )
        );
        return;
      }

      if (data.status === 'paid') {
        const seats = (data.seatAssignments || {}) as Record<string, number>;
        setAssignedSeats(seats);
        setStage('success');
        if (onSuccess) onSuccess(seats, reference);
        return;
      }

      setPromptMessage(
        data.message || 'OTP accepted. Check your phone and enter your MoMo PIN.'
      );
      setStage('waiting_pin');
    } catch {
      setError('Network error submitting OTP.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const formattedMins = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const formattedSecs = String(secondsLeft % 60).padStart(2, '0');
  const examDateText = new Date(examStartIso).toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
    hour12: true,
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/40 backdrop-blur-xs overflow-y-auto overflow-x-hidden">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-md w-full max-h-[92vh] overflow-y-auto overflow-x-hidden shadow-lg my-auto">
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between sticky top-0 bg-white z-10">
          <div className="min-w-0 pr-2">
            <h3 className="text-sm sm:text-base font-semibold text-slate-900 tracking-tight truncate">
              Reserve Global Exam Seat
            </h3>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {selection.label} &bull; GH₵ {selection.amountGhs}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              if (stage === 'success' && onViewSeats) {
                onViewSeats(reference);
              } else {
                onClose();
              }
            }}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition cursor-pointer shrink-0"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4">
          {/* Selected Package Summary */}
          {stage !== 'success' && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">{selection.label}</span>
                {selection.discountGhs && selection.discountGhs > 0 ? (
                  <span className="font-semibold text-slate-900 font-mono shrink-0">
                    GH₵ {selection.amountGhs}.00
                  </span>
                ) : (
                  <span className="font-semibold text-slate-900 font-mono shrink-0">
                    GH₵ {selection.amountGhs}.00
                  </span>
                )}
              </div>

              {selection.discountGhs && selection.discountGhs > 0 ? (
                <div className="pt-1.5 border-t border-slate-200/80 space-y-1 text-[11px] font-mono">
                  <div className="flex items-center justify-between text-slate-500">
                    <span>Subtotal ({selection.subjectIds.length} subjects)</span>
                    <span>GH₵ {selection.subtotalGhs}.00</span>
                  </div>
                  <div className="flex items-center justify-between text-emerald-700 font-medium">
                    <span>Bulk Discount (&gt;7 subjects)</span>
                    <span>-GH₵ {selection.discountGhs}.00</span>
                  </div>
                  <div className="flex items-center justify-between text-slate-900 font-semibold pt-0.5 border-t border-slate-200/60">
                    <span>Total Payable</span>
                    <span>GH₵ {selection.amountGhs}.00</span>
                  </div>
                </div>
              ) : null}

              <p className="text-[11px] text-slate-500 leading-relaxed">
                Subjects ({subjectNames.length}): {subjectNames.join(', ')}
              </p>
            </div>
          )}

          {student && !hasToken && stage === 'form' && !error && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>Your session expired — please sign in to continue to payment.</span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start gap-2 overflow-hidden">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span className="min-w-0 flex-1 break-words leading-relaxed">{error}</span>
            </div>
          )}

          {/* STEP 1: Pay-Time Account Sign In / Create Account (only shown when no active session) */}
          {!hasActiveSession && stage === 'form' && (
            <div className="space-y-4">
              <div className="flex border-b border-slate-200 text-xs font-medium">
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('signin');
                    setError('');
                  }}
                  className={`flex-1 pb-2.5 border-b-2 transition cursor-pointer ${
                    authMode === 'signin'
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAuthMode('register');
                    setError('');
                  }}
                  className={`flex-1 pb-2.5 border-b-2 transition cursor-pointer ${
                    authMode === 'register'
                      ? 'border-slate-900 text-slate-900 font-semibold'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <form onSubmit={handleAuthSubmit} className="space-y-3">
                {authMode === 'register' && (
                  <>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Full Name
                      </label>
                      <input
                        type="text"
                        value={authName}
                        onChange={(e) => setAuthName(e.target.value)}
                        placeholder="e.g. Kwame Mensah"
                        required
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-slate-900"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Current Level
                      </label>
                      <select
                        value={authLevel}
                        onChange={(e) => setAuthLevel(e.target.value as EducationLevel)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 bg-white focus:outline-none focus:border-slate-900"
                      >
                        <option value="JHS 1">JHS 1</option>
                        <option value="JHS 2">JHS 2</option>
                        <option value="JHS 3">JHS 3</option>
                      </select>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={authPhone}
                    onChange={(e) => setAuthPhone(e.target.value)}
                    placeholder="024 123 4567"
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 font-mono focus:outline-none focus:border-slate-900"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Password / 4-Digit PIN
                  </label>
                  <input
                    type="password"
                    value={authPassword}
                    onChange={(e) => setAuthPassword(e.target.value)}
                    placeholder="Enter password or PIN"
                    required
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm text-slate-900 focus:outline-none focus:border-slate-900"
                  />
                </div>

                <button
                  type="submit"
                  disabled={isAuthenticating}
                  className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {isAuthenticating && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {authMode === 'signin'
                      ? 'Sign In & Continue to Payment'
                      : 'Create Account & Continue to Payment'}
                  </span>
                </button>
              </form>
            </div>
          )}

          {/* STEP 2: Mobile Money Checkout Form */}
          {hasActiveSession && student && stage === 'form' && (
            <form onSubmit={handleStartCharge} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-1 text-xs bg-slate-50 border border-slate-200 rounded-lg px-3 py-2">
                <span className="text-slate-600 truncate">
                  Continuing as{' '}
                  <strong className="text-slate-900">{student.fullName}</strong>
                </span>
                <span className="font-mono text-slate-500">{student.phoneNumber}</span>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1.5">
                  Select Mobile Money Network
                </label>
                <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                  {NETWORKS.map((net) => {
                    const active = network === net.id;
                    return (
                      <button
                        key={net.id}
                        type="button"
                        onClick={() => setNetwork(net.id)}
                        className={`p-2 sm:p-2.5 rounded-xl border text-left transition cursor-pointer ${
                          active
                            ? 'border-blue-600 bg-blue-50/50 text-slate-900'
                            : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300'
                        }`}
                      >
                        <div className="text-[11px] sm:text-xs font-semibold">{net.label}</div>
                        <div className="text-[9px] sm:text-[10px] text-slate-500 mt-0.5 leading-tight">
                          {net.sub}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Mobile Money Number
                </label>
                <input
                  type="tel"
                  value={momoPhone}
                  onChange={(e) => {
                    setMomoPhone(e.target.value);
                    setNetwork(detectNetworkFromPhone(e.target.value));
                  }}
                  placeholder="024 123 4567"
                  required
                  className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 font-mono focus:outline-none focus:border-slate-900"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-3 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Sending MoMo Prompt...</span>
                  </>
                ) : (
                  <span>
                    Pay GH₵ {selection.amountGhs} &amp; Get{' '}
                    {selection.subjectIds.length === 1 ? 'Seat Number' : 'Seat Numbers'}
                  </span>
                )}
              </button>
            </form>
          )}

          {/* OTP Verification Step */}
          {stage === 'send_otp' && (
            <form onSubmit={handleSubmitOtp} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1">
                <p className="font-semibold text-slate-900">Enter Verification OTP</p>
                <p>{promptMessage}</p>
              </div>
              <input
                type="text"
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value)}
                placeholder="Enter OTP code"
                className="w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm text-slate-900 font-mono tracking-widest text-center focus:outline-none focus:border-slate-900"
              />
              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                {isSubmitting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>Submit OTP</span>
              </button>
            </form>
          )}

          {/* Waiting for MoMo PIN */}
          {stage === 'waiting_pin' && (
            <div className="py-4 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-center mx-auto">
                <Smartphone className="w-6 h-6 text-slate-800" />
              </div>
              <div className="space-y-1.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  Approve Payment on Your Phone
                </h4>
                <p className="text-xs text-slate-600 max-w-xs mx-auto leading-relaxed">
                  {promptMessage}
                </p>
              </div>
              <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 text-slate-800 font-mono text-xs">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-slate-600" />
                <span>
                  Checking confirmation &bull; {formattedMins}:{formattedSecs}
                </span>
              </div>
            </div>
          )}

          {/* Failed / Expired */}
          {stage === 'failed' && (
            <div className="py-3 text-center space-y-4">
              <p className="text-xs text-slate-600">
                No seat was charged. You can retry with the same or another Mobile Money number.
              </p>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setStage('form');
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Try Again</span>
              </button>
            </div>
          )}

          {/* Success: Seat Number(s) + Countdown Notice */}
          {stage === 'success' && (
            <div className="py-2 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-center shrink-0">
                  <Check className="w-5 h-5 text-emerald-700" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-semibold text-slate-900">
                    Seat Reserved Successfully
                  </h4>
                  <p className="text-xs text-slate-500 break-all">
                    Reference: <span className="font-mono">{reference}</span>
                  </p>
                </div>
              </div>

              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-56 overflow-y-auto">
                {Object.entries(assignedSeats).map(([subjId, seatNum]) => {
                  const subjName =
                    GLOBAL_EXAM_SUBJECTS.find((s) => s.id === subjId)?.name || subjId;
                  return (
                    <div
                      key={subjId}
                      className="px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs"
                    >
                      <span className="font-medium text-slate-800 truncate">{subjName}</span>
                      <span className="inline-flex items-center gap-1.5 font-mono font-semibold text-slate-900 bg-slate-100 px-2.5 py-1 rounded-md shrink-0">
                        <Ticket className="w-3.5 h-3.5 text-blue-600" />
                        Seat #{String(seatNum).padStart(4, '0')} / {seatCapacity.toLocaleString()}
                      </span>
                    </div>
                  );
                })}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 flex items-center gap-2.5 text-xs text-slate-600">
                <Clock className="w-4 h-4 text-slate-700 shrink-0" />
                <span>
                  Exam starts <strong className="text-slate-900">{examDateText} GMT</strong>. Your live countdown is active on the Global Exams page.
                </span>
              </div>

              <button
                type="button"
                onClick={() => {
                  if (onViewSeats) {
                    onViewSeats(reference);
                  } else {
                    onClose();
                  }
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
              >
                View Your Paid Seats &amp; Countdown
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
