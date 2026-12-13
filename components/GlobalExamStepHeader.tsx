'use client';

import React from 'react';
import Link from 'next/link';

interface GlobalExamStepHeaderProps {
  activeStep: 1 | 2 | 3;
  seatCount?: number;
}

const STEPS: Array<{ step: 1 | 2 | 3; label: string; href: string }> = [
  { step: 1, label: 'Prizes & Rules', href: '/global-exams' },
  { step: 2, label: 'Select Subjects', href: '/global-exams/packages' },
  { step: 3, label: 'Your Paid Seats', href: '/global-exams/seats' },
];

export default function GlobalExamStepHeader({
  activeStep,
  seatCount,
}: GlobalExamStepHeaderProps) {
  return (
    <nav
      aria-label="Global Exams steps"
      className="bg-white border border-slate-200 rounded-xl px-3 sm:px-4 py-2.5 sm:py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 sm:gap-4">
        {STEPS.map((item, idx) => {
          const isActive = activeStep === item.step;
          return (
            <React.Fragment key={item.step}>
              <Link
                href={item.href}
                className={`inline-flex items-center gap-2 text-xs transition ${
                  isActive
                    ? 'text-slate-900 font-semibold'
                    : 'text-slate-600 hover:text-slate-900 font-medium'
                }`}
              >
                <span
                  className={`w-5 h-5 rounded-full text-[11px] font-semibold flex items-center justify-center shrink-0 ${
                    isActive
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {item.step}
                </span>
                <span>{item.label}</span>
                {item.step === 3 && seatCount && seatCount > 0 ? (
                  <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold">
                    {seatCount} paid
                  </span>
                ) : null}
              </Link>
              {idx < STEPS.length - 1 && (
                <span className="text-slate-300 hidden sm:inline" aria-hidden="true">
                  /
                </span>
              )}
            </React.Fragment>
          );
        })}
      </div>

      <span className="hidden sm:inline text-[11px] font-mono text-slate-500">
        Step {activeStep} of 3
      </span>
    </nav>
  );
}
