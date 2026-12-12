'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock,
  Loader2,
  RotateCcw,
  X,
} from 'lucide-react';
import type { UniversityObjectiveQuestion } from '@/lib/aiExplainerService';

export interface ObjectivePageInput {
  pageNumber: number;
  text: string;
}

interface UniversityObjectivesExamProps {
  title: string;
  pages: ObjectivePageInput[];
  customApiKey?: string;
  autoStart?: boolean;
  onBack?: () => void;
  onJumpToSlide?: (pageNumber: number) => void;
}

type ExamStage = 'setup' | 'loading' | 'active' | 'graded' | 'error';

const OPTION_LETTERS = ['A', 'B', 'C', 'D'] as const;

function getLegonLetterGrade(pct: number): string {
  if (pct >= 80) return 'A';
  if (pct >= 75) return 'B+';
  if (pct >= 70) return 'B';
  if (pct >= 65) return 'C+';
  if (pct >= 60) return 'C';
  if (pct >= 55) return 'D+';
  if (pct >= 50) return 'D';
  if (pct >= 45) return 'E';
  return 'F';
}

function formatTimerClock(totalSeconds: number): string {
  const safe = Math.max(0, totalSeconds);
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function UniversityObjectivesExam({
  title,
  pages,
  customApiKey,
  autoStart = false,
  onBack,
  onJumpToSlide,
}: UniversityObjectivesExamProps) {
  const [questionCount, setQuestionCount] = useState<number>(20);
  const [timeLimitMins, setTimeLimitMins] = useState<number>(20);
  const [stage, setStage] = useState<ExamStage>(autoStart ? 'loading' : 'setup');
  const [errorMsg, setErrorMsg] = useState<string>('');

  const [questions, setQuestions] = useState<UniversityObjectiveQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<number, number>>({});
  const [secondsLeft, setSecondsLeft] = useState<number>(20 * 60);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState<boolean>(false);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'missed'>('all');

  const autoStartedRef = useRef(false);

  const startAssessment = useCallback(
    async (countOverride?: number, minsOverride?: number) => {
      const targetCount = countOverride ?? questionCount;
      const targetMins = minsOverride ?? timeLimitMins;

      setStage('loading');
      setErrorMsg('');
      setConfirmSubmitOpen(false);

      try {
        const res = await fetch('/api/university/objectives', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(customApiKey ? { 'x-gemini-api-key': customApiKey } : {}),
          },
          body: JSON.stringify({
            title,
            pages,
            questionCount: targetCount,
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success || !Array.isArray(data.questions) || data.questions.length === 0) {
          setErrorMsg(
            data?.error || 'Could not generate objective questions from this material.'
          );
          setStage('error');
          return;
        }

        const totalSecs = targetMins * 60;
        setQuestions(data.questions);
        setAnswers({});
        setCurrentIdx(0);
        setReviewFilter('all');
        setSecondsLeft(totalSecs);
        setElapsedSeconds(0);
        setStage('active');
      } catch {
        setErrorMsg('Network error while generating questions. Please try again.');
        setStage('error');
      }
    },
    [title, pages, customApiKey, questionCount, timeLimitMins]
  );

  useEffect(() => {
    if (autoStart && !autoStartedRef.current) {
      autoStartedRef.current = true;
      startAssessment(questionCount, timeLimitMins);
    }
  }, [autoStart, startAssessment, questionCount, timeLimitMins]);

  // Live exam countdown timer
  useEffect(() => {
    if (stage !== 'active') return;

    const tick = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          clearInterval(tick);
          setConfirmSubmitOpen(false);
          setStage('graded');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(tick);
  }, [stage]);

  // Keyboard shortcuts during active exam (1-4 or A-D to pick option, Left/Right arrows)
  useEffect(() => {
    if (stage !== 'active' || questions.length === 0) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) {
        return;
      }
      const key = e.key.toLowerCase();
      if (key === 'arrowright') {
        e.preventDefault();
        setCurrentIdx((prev) => Math.min(questions.length - 1, prev + 1));
      } else if (key === 'arrowleft') {
        e.preventDefault();
        setCurrentIdx((prev) => Math.max(0, prev - 1));
      } else if (key === '1' || key === 'a') {
        setAnswers((prev) => ({ ...prev, [currentIdx]: 0 }));
      } else if (key === '2' || key === 'b') {
        setAnswers((prev) => ({ ...prev, [currentIdx]: 1 }));
      } else if (key === '3' || key === 'c') {
        setAnswers((prev) => ({ ...prev, [currentIdx]: 2 }));
      } else if (key === '4' || key === 'd') {
        setAnswers((prev) => ({ ...prev, [currentIdx]: 3 }));
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [stage, questions.length, currentIdx]);

  const answeredCount = useMemo(() => Object.keys(answers).length, [answers]);
  const unansweredCount = Math.max(0, questions.length - answeredCount);

  const scoreStats = useMemo(() => {
    const total = questions.length;
    if (total === 0) return { correct: 0, total: 0, pct: 0, grade: 'F' };
    const correct = questions.reduce((acc, q, idx) => {
      return acc + (answers[idx] === q.correctOptionIndex ? 1 : 0);
    }, 0);
    const pct = Math.round((correct / total) * 100);
    return { correct, total, pct, grade: getLegonLetterGrade(pct) };
  }, [questions, answers]);

  const handleRequestSubmit = () => {
    if (unansweredCount > 0) {
      setConfirmSubmitOpen(true);
      return;
    }
    setConfirmSubmitOpen(false);
    setStage('graded');
  };

  const handleRetakeSameSet = () => {
    setAnswers({});
    setCurrentIdx(0);
    setReviewFilter('all');
    setConfirmSubmitOpen(false);
    setSecondsLeft(timeLimitMins * 60);
    setElapsedSeconds(0);
    setStage('active');
  };

  // 1. SETUP VIEW
  if (stage === 'setup') {
    return (
      <div className="max-w-xl mx-auto space-y-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="text-xs text-slate-600 hover:text-slate-900 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>
        )}

        <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-base sm:text-lg font-semibold text-slate-900">
              Objectives Assessment
            </h2>
            <p className="text-xs text-slate-500">
              {title} &bull; {pages.length} {pages.length === 1 ? 'page' : 'pages'} loaded
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
              <label className="block font-medium text-slate-600">Number of Questions</label>
              <select
                value={questionCount}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setQuestionCount(val);
                  setTimeLimitMins(val);
                }}
                className="w-full font-semibold text-slate-900 bg-transparent focus:outline-none cursor-pointer"
              >
                <option value={10}>10 Questions</option>
                <option value={15}>15 Questions</option>
                <option value={20}>20 Questions</option>
                <option value={30}>30 Questions</option>
              </select>
            </div>

            <div className="p-3 rounded-xl border border-slate-200 bg-slate-50/50 space-y-1">
              <label className="block font-medium text-slate-600">Time Limit</label>
              <select
                value={timeLimitMins}
                onChange={(e) => setTimeLimitMins(Number(e.target.value))}
                className="w-full font-semibold text-slate-900 bg-transparent focus:outline-none cursor-pointer"
              >
                <option value={10}>10 Minutes</option>
                <option value={15}>15 Minutes</option>
                <option value={20}>20 Minutes</option>
                <option value={30}>30 Minutes</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => startAssessment(questionCount, timeLimitMins)}
            className="w-full py-2.5 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold transition cursor-pointer"
          >
            Start Objectives
          </button>
        </div>
      </div>
    );
  }

  // 2. LOADING VIEW
  if (stage === 'loading') {
    return (
      <div className="max-w-xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-2xl p-8 sm:p-10 text-center space-y-3">
          <Loader2 className="w-6 h-6 text-slate-700 animate-spin mx-auto" />
          <div className="text-sm font-semibold text-slate-900">
            Preparing your objective questions...
          </div>
          <p className="text-xs text-slate-500">
            Generating {questionCount} four-option questions from {title}.
          </p>
        </div>
      </div>
    );
  }

  // 3. ERROR VIEW
  if (stage === 'error') {
    return (
      <div className="max-w-xl mx-auto">
        <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-4">
          <div className="flex items-start gap-2.5 text-xs text-rose-700">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onBack && (
              <button
                type="button"
                onClick={onBack}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-semibold transition cursor-pointer"
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => startAssessment(questionCount, timeLimitMins)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              Try Again
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. ACTIVE SAKAI-STYLE EXAM VIEW
  if (stage === 'active') {
    const q = questions[currentIdx];
    const picked = answers[currentIdx];
    const lowTime = secondsLeft <= 120;

    return (
      <div className="max-w-3xl mx-auto space-y-4">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            className="text-xs text-slate-600 hover:text-slate-900 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Upload a different file</span>
          </button>
        )}

        {/* Top Bar: Title, Countdown Timer, Submit */}
        <div className="bg-white border border-slate-200 rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs sm:text-sm font-semibold text-slate-900 truncate">
              {title}
            </div>
            <div className="text-[11px] font-mono text-slate-500 mt-0.5">
              Question {currentIdx + 1} of {questions.length} &bull; {answeredCount} answered
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border font-mono text-xs font-semibold tabular-nums ${
                lowTime
                  ? 'bg-rose-50 border-rose-200 text-rose-700'
                  : 'bg-slate-50 border-slate-200 text-slate-900'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{formatTimerClock(secondsLeft)}</span>
            </div>

            <button
              type="button"
              onClick={handleRequestSubmit}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              Submit Assessment
            </button>
          </div>
        </div>

        {/* Unanswered Confirmation Strip */}
        {confirmSubmitOpen && (
          <div className="bg-white border border-slate-300 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
            <span className="text-slate-700 font-medium">
              {unansweredCount} {unansweredCount === 1 ? 'question is' : 'questions are'} unanswered. Submit for grading anyway?
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setConfirmSubmitOpen(false)}
                className="px-3 py-1.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-medium cursor-pointer"
              >
                Continue Answering
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmSubmitOpen(false);
                  setStage('graded');
                }}
                className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white font-semibold cursor-pointer"
              >
                Confirm Submit
              </button>
            </div>
          </div>
        )}

        {/* Question Card */}
        {q && (
          <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3 text-xs font-mono text-slate-500">
              <span className="font-semibold text-slate-900">
                Question {currentIdx + 1} &bull; 1 Point
              </span>
              {q.sourcePage ? <span>Page {q.sourcePage}</span> : null}
            </div>

            <p className="text-sm sm:text-base font-medium text-slate-900 leading-relaxed">
              {q.question}
            </p>

            {/* 4 Radio Options (A-D) */}
            <div className="space-y-2.5">
              {q.options.map((optText, optIdx) => {
                const isSelected = picked === optIdx;
                return (
                  <button
                    key={optIdx}
                    type="button"
                    onClick={() =>
                      setAnswers((prev) => ({
                        ...prev,
                        [currentIdx]: optIdx,
                      }))
                    }
                    className={`w-full p-3.5 rounded-xl border text-left transition flex items-start gap-3 cursor-pointer ${
                      isSelected
                        ? 'border-slate-900 bg-slate-50'
                        : 'border-slate-200 bg-white hover:border-slate-300'
                    }`}
                  >
                    <span
                      className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        isSelected ? 'border-slate-900' : 'border-slate-300'
                      }`}
                    >
                      {isSelected && <span className="w-2 h-2 rounded-full bg-slate-900" />}
                    </span>

                    <div className="flex items-start gap-2 text-xs sm:text-sm leading-relaxed">
                      <span className="font-mono font-semibold text-slate-500 shrink-0">
                        {OPTION_LETTERS[optIdx]}.
                      </span>
                      <span className={isSelected ? 'text-slate-900 font-medium' : 'text-slate-800'}>
                        {optText}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Previous / Next Footer */}
            <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={currentIdx === 0}
                onClick={() => setCurrentIdx((prev) => Math.max(0, prev - 1))}
                className="px-4 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 disabled:opacity-40 disabled:cursor-not-allowed text-slate-800 text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Previous</span>
              </button>

              {currentIdx < questions.length - 1 ? (
                <button
                  type="button"
                  onClick={() =>
                    setCurrentIdx((prev) => Math.min(questions.length - 1, prev + 1))
                  }
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition inline-flex items-center gap-1 cursor-pointer"
                >
                  <span>Next</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestSubmit}
                  className="px-5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
                >
                  Submit &amp; Grade
                </button>
              )}
            </div>
          </div>
        )}

        {/* Compact Question Number Navigator */}
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center justify-between text-[11px] font-mono text-slate-500">
            <span>Question Navigator</span>
            <span>
              {answeredCount} of {questions.length} answered
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {questions.map((_, idx) => {
              const isCurrent = idx === currentIdx;
              const isAnswered = answers[idx] !== undefined;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setCurrentIdx(idx)}
                  className={`w-8 h-8 rounded-lg text-xs font-mono font-semibold border transition cursor-pointer ${
                    isCurrent
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : isAnswered
                      ? 'bg-slate-100 border-slate-300 text-slate-900'
                      : 'bg-white border-slate-200 text-slate-500 hover:border-slate-300'
                  }`}
                >
                  {idx + 1}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // 5. GRADED RESULTS VIEW
  const visibleReviewItems = questions
    .map((q, idx) => ({ q, idx }))
    .filter(({ q, idx }) =>
      reviewFilter === 'all' ? true : answers[idx] !== q.correctOptionIndex
    );

  const timeTakenMins = Math.floor(elapsedSeconds / 60);
  const timeTakenSecs = elapsedSeconds % 60;

  return (
    <div className="max-w-3xl mx-auto space-y-5">
      {onBack && (
        <button
          type="button"
          onClick={onBack}
          className="text-xs text-slate-600 hover:text-slate-900 transition inline-flex items-center gap-1.5 cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Upload a different file</span>
        </button>
      )}

      {/* Score Summary Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div className="w-14 h-14 rounded-2xl bg-slate-900 text-white flex flex-col items-center justify-center shrink-0">
              <span className="font-mono text-lg font-bold leading-none">
                {scoreStats.grade}
              </span>
              <span className="font-mono text-[10px] text-slate-300 mt-1">
                {scoreStats.pct}%
              </span>
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Score: {scoreStats.correct} / {scoreStats.total} ({scoreStats.pct}%)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {title} &bull; Time taken: {timeTakenMins}m {String(timeTakenSecs).padStart(2, '0')}s
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleRetakeSameSet}
              className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 hover:border-slate-300 text-slate-800 text-xs font-semibold transition inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Retake</span>
            </button>

            <select
              value={questionCount}
              onChange={(e) => {
                const count = Number(e.target.value);
                setQuestionCount(count);
                setTimeLimitMins(count);
              }}
              aria-label="Question count for new set"
              className="px-2.5 py-2 rounded-xl border border-slate-200 bg-white text-slate-800 text-xs font-semibold focus:outline-none cursor-pointer"
            >
              <option value={10}>10 Qs</option>
              <option value={15}>15 Qs</option>
              <option value={20}>20 Qs</option>
              <option value={30}>30 Qs</option>
            </select>

            <button
              type="button"
              onClick={() => startAssessment(questionCount, timeLimitMins)}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold transition cursor-pointer"
            >
              New Questions
            </button>
          </div>
        </div>

        {/* All vs Missed Filter */}
        <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 border border-slate-200">
            <button
              type="button"
              onClick={() => setReviewFilter('all')}
              className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
                reviewFilter === 'all'
                  ? 'bg-white text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              All ({scoreStats.total})
            </button>
            <button
              type="button"
              onClick={() => setReviewFilter('missed')}
              className={`px-3 py-1 rounded-md font-medium transition cursor-pointer ${
                reviewFilter === 'missed'
                  ? 'bg-white text-slate-900 font-semibold'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Missed ({scoreStats.total - scoreStats.correct})
            </button>
          </div>

          <span className="text-slate-500">
            UG Grading: A (80%+) &bull; B+ (75%) &bull; B (70%) &bull; C+ (65%) &bull; C (60%)
          </span>
        </div>
      </div>

      {/* Review List */}
      {visibleReviewItems.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-600">
          All questions answered correctly.
        </div>
      ) : (
        <div className="space-y-4">
          {visibleReviewItems.map(({ q, idx }) => {
            const picked = answers[idx];
            const isCorrect = picked === q.correctOptionIndex;

            return (
              <div
                key={q.id}
                className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-mono">
                    <span className="font-semibold text-slate-900">Q{idx + 1}</span>
                    {isCorrect ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-700 font-sans font-semibold text-[11px]">
                        <Check className="w-3 h-3" />
                        Correct
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-rose-50 border border-rose-200 text-rose-700 font-sans font-semibold text-[11px]">
                        <X className="w-3 h-3" />
                        {picked === undefined ? 'Unanswered' : 'Incorrect'}
                      </span>
                    )}
                  </div>

                  {q.sourcePage && onJumpToSlide ? (
                    <button
                      type="button"
                      onClick={() => onJumpToSlide(q.sourcePage!)}
                      className="text-xs font-medium text-blue-600 hover:underline cursor-pointer"
                    >
                      View Slide {q.sourcePage}
                    </button>
                  ) : q.sourcePage ? (
                    <span className="text-[11px] font-mono text-slate-500">
                      Page {q.sourcePage}
                    </span>
                  ) : null}
                </div>

                <p className="text-sm font-medium text-slate-900 leading-relaxed">
                  {q.question}
                </p>

                <div className="space-y-1.5 text-xs">
                  {q.options.map((optText, optIdx) => {
                    const isRightOpt = optIdx === q.correctOptionIndex;
                    const isPickedWrong = picked === optIdx && !isRightOpt;
                    return (
                      <div
                        key={optIdx}
                        className={`px-3 py-2 rounded-lg border flex items-start gap-2 ${
                          isRightOpt
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-900 font-medium'
                            : isPickedWrong
                            ? 'bg-rose-50 border-rose-200 text-rose-800'
                            : 'bg-slate-50/50 border-slate-100 text-slate-600'
                        }`}
                      >
                        <span className="font-mono font-semibold shrink-0">
                          {OPTION_LETTERS[optIdx]}.
                        </span>
                        <span>{optText}</span>
                      </div>
                    );
                  })}
                </div>

                {q.explanation && (
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700 leading-relaxed">
                    <span className="font-semibold text-slate-900">Explanation: </span>
                    {q.explanation}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
