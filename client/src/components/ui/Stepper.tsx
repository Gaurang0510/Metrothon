import { Check } from 'lucide-react';

export interface StepItem {
  id: string;
  label: string;
  description?: string;
}

interface StepperProps {
  steps: StepItem[];
  activeIndex: number;
  onStepClick?: (index: number) => void;
  compact?: boolean;
}

export function Stepper({ steps, activeIndex, onStepClick, compact = false }: StepperProps) {
  return (
    <ol
      className="flex items-start w-full gap-1"
      aria-label="Progress steps"
    >
      {steps.map((step, idx) => {
        const done = idx < activeIndex;
        const active = idx === activeIndex;
        const clickable = Boolean(onStepClick) && done;

        const circleContent = done ? (
          <Check className="w-3.5 h-3.5" aria-hidden="true" />
        ) : (
          <span className="tabular-nums">{idx + 1}</span>
        );

        const circleClass = done
          ? 'bg-[#10b981] text-[#062118] border-[#10b981]'
          : active
            ? 'bg-[var(--pe-cta-bg)] text-[var(--pe-cta-ink)] border-[var(--pe-cta-bg)] ring-4 ring-[#10b981]/20'
            : 'glass-inset text-[var(--pe-ink-muted)] border-[var(--pe-border)]';

        return (
          <li
            key={step.id}
            className="flex items-start flex-1 min-w-0"
            aria-current={active ? 'step' : undefined}
          >
            <div className="flex items-center gap-2 min-w-0 w-full">
              {clickable ? (
                <button
                  type="button"
                  onClick={() => onStepClick?.(idx)}
                  className={`w-7 h-7 rounded-full border text-[12px] font-bold flex items-center justify-center shrink-0 transition-all hover:opacity-90 ${circleClass}`}
                  aria-label={`Go back to ${step.label}`}
                >
                  {circleContent}
                </button>
              ) : (
                <span
                  className={`w-7 h-7 rounded-full border text-[12px] font-bold flex items-center justify-center shrink-0 transition-all ${circleClass}`}
                >
                  {circleContent}
                </span>
              )}

              {!compact && (
                <div className="flex flex-col min-w-0 flex-1 pr-1">
                  <span
                    className={`text-[12px] font-semibold truncate ${
                      active || done ? 'text-[var(--pe-ink)]' : 'text-[var(--pe-ink-muted)]'
                    }`}
                  >
                    {step.label}
                  </span>
                  {step.description && (
                    <span className="text-[10px] text-[var(--pe-ink-muted)] truncate hidden sm:block">
                      {step.description}
                    </span>
                  )}
                </div>
              )}

              {idx < steps.length - 1 && (
                <span
                  className={`h-0.5 flex-1 min-w-[12px] rounded-full transition-colors ${
                    done ? 'bg-[#10b981]' : 'bg-[var(--pe-border)]'
                  }`}
                  aria-hidden="true"
                />
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
