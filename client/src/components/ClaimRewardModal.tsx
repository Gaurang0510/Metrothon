import { useEffect, useState } from 'react';
import { Award, X, CheckCircle2 } from 'lucide-react';
import type { RewardClaim } from '../../../shared/types';

function formatClockTime(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(timestamp));
  } catch {
    return new Date(timestamp).toLocaleTimeString();
  }
}

interface ClaimRewardModalProps {
  open: boolean;
  rewardAmount: number;
  existingClaim: RewardClaim | null;
  onClose: () => void;
  onSubmitClaim: (phone: string, operator: string) => void;
}

const OPERATORS = ['Jio', 'Airtel', 'Vi', 'BSNL'];

export function ClaimRewardModal({
  open,
  rewardAmount,
  existingClaim,
  onClose,
  onSubmitClaim,
}: ClaimRewardModalProps) {
  const [phone, setPhone] = useState(existingClaim?.phone ?? '');
  const [operator, setOperator] = useState(existingClaim?.operator ?? 'Jio');
  const [error, setError] = useState('');

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    if (open) {
      document.addEventListener('keydown', handleKey);
    }
    return () => document.removeEventListener('keydown', handleKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const digits = phone.replace(/\D/g, '');
    if (digits.length !== 10) {
      setError('Enter a valid 10-digit mobile number.');
      return;
    }
    setError('');
    onSubmitClaim(digits, operator);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-light-on-surface/40 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-light-surface-container-lowest border border-light-outline-variant rounded-lg p-6 flex flex-col gap-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Award className="w-6 h-6 text-status-free shrink-0" aria-hidden="true" />
            <h2 id="claim-modal-title" className="text-title-lg text-light-on-surface">
              ₹{rewardAmount} Mobile Recharge Reward
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="p-1 rounded-sm text-light-on-surface-variant hover:text-light-on-surface hover:bg-light-surface-container-low"
          >
            <X className="w-5 h-5" aria-hidden="true" />
          </button>
        </div>

        {existingClaim ? (
          <div className="flex flex-col gap-4">
            <div className="bg-status-free-container text-on-status-free-container rounded-md p-4 flex items-start gap-3">
              <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="flex flex-col gap-1">
                <p className="text-label-md">Recharge request saved for this week</p>
                <p className="text-body-md tabular-nums">
                  ₹{existingClaim.amount} · {existingClaim.operator} · +91 {existingClaim.phone}
                </p>
                <p className="text-label-sm opacity-85">
                  Submitted at {formatClockTime(existingClaim.claimedAt)}
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-sm bg-light-secondary text-light-on-secondary text-label-md hover:opacity-95"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <p className="text-body-md text-light-on-surface-variant">
              Enter your prepaid number to queue this week&apos;s ₹{rewardAmount} mobile recharge
              credit.
            </p>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="recharge-phone" className="text-label-md text-light-on-surface">
                Mobile number / मोबाईल क्रमांक
              </label>
              <div className="flex items-center border border-light-outline-variant rounded-sm overflow-hidden bg-light-surface-container-low focus-within:outline focus-within:outline-2 focus-within:outline-light-secondary">
                <span className="px-3 py-2 text-label-md text-light-on-surface-variant border-r border-light-outline-variant">
                  +91
                </span>
                <input
                  id="recharge-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                    if (error) setError('');
                  }}
                  placeholder="98XXXXXXXX"
                  className="flex-1 bg-transparent px-3 py-2 text-body-md text-light-on-surface tabular-nums outline-none"
                />
              </div>
              {error && <p className="text-label-sm text-status-full">{error}</p>}
            </div>

            <div className="flex flex-col gap-1.5">
              <span className="text-label-md text-light-on-surface">Operator</span>
              <div className="grid grid-cols-4 gap-2">
                {OPERATORS.map((op) => {
                  const selected = operator === op;
                  return (
                    <button
                      key={op}
                      type="button"
                      onClick={() => setOperator(op)}
                      className={`py-2 rounded-sm text-label-sm border transition-colors ${
                        selected
                          ? 'bg-status-legal-container border-status-legal text-on-status-legal-container'
                          : 'bg-light-surface-container-low border-light-outline-variant text-light-on-surface hover:bg-light-surface-container'
                      }`}
                    >
                      {op}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-sm text-label-md text-light-on-surface-variant hover:bg-light-surface-container-low"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="px-4 py-2 rounded-sm bg-status-free text-on-status-free text-label-md hover:bg-light-primary transition-colors"
              >
                Confirm claim
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
