import { useEffect } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CircleSlash,
  Clock,
  Gauge,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { formatCurrency, formatCurrencyExact } from '../../utils/categoryStyles';
import type { UpcomingCommitmentsSummary } from '../../utils/pennyEngine';
import { ConnectedBudgetCapsule } from './ConnectedBudgetCapsule';
import type { CapsuleBudgetState } from './capsule/capsuleBudgetState';
import type { AetherHudModel, AetherHudStateKey, AetherHudTone } from './capsule/aetherHudModel';
import type { AetherContextualIntelligence } from './capsule/aetherIntelligence';

interface AetherCapsuleModalProps {
  isOpen: boolean;
  onClose: () => void;
  budgetState: CapsuleBudgetState;
  hud: AetherHudModel;
  intelligence: AetherContextualIntelligence;
  commitmentsSummary?: UpcomingCommitmentsSummary;
  effectiveStatusLabel: string;
  effectiveStatusStateKey: AetherHudStateKey;
  effectiveTone: AetherHudTone;
}

const TONE_INK: Record<AetherHudTone, string> = {
  success: 'text-[var(--accent-success-ink)]',
  warning: 'text-[var(--accent-warning-ink)]',
  danger: 'text-[var(--accent-danger-ink)]',
  neutral: 'text-[var(--text-secondary)]',
};

function ModalStatusIcon({ stateKey }: { stateKey: AetherHudStateKey }) {
  switch (stateKey) {
    case 'healthy':
      return <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'caution':
      return <Gauge className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'critical':
    case 'overspent':
      return <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'depleted':
      return <CircleSlash className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'unconfigured':
      return <SlidersHorizontal className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'loading':
      return <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />;
    case 'invalid':
    default:
      return <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />;
  }
}

export function AetherCapsuleModal({
  isOpen,
  onClose,
  budgetState,
  hud,
  intelligence,
  commitmentsSummary,
  effectiveStatusLabel,
  effectiveStatusStateKey,
  effectiveTone,
}: AetherCapsuleModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const remainingPctDisplay =
    hud.remainingPct > 0 && hud.remainingPct < 1
      ? '<1'
      : String(Math.round(hud.remainingPct));

  const aetherStatusLine =
    hud.stateKey === 'unconfigured'
      ? 'No monthly budget set'
      : hud.stateKey === 'invalid'
        ? 'Financial data unavailable'
        : hud.stateKey === 'loading'
          ? 'Synchronizing balance…'
          : effectiveStatusLabel;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/55 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="aether-modal-title"
        data-testid="aether-modal"
        className="w-full max-w-4xl aether-stage-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch shadow-2xl"
      >
        {/* Optical 3D Reserve Chamber */}
        <div className="lg:col-span-7 p-3 sm:p-5 bg-[var(--bg-well)]/45 flex items-center justify-center relative">
          <ConnectedBudgetCapsule
            embedded
            showStageHeader={false}
            budgetState={budgetState}
            className="w-full h-[290px] sm:h-[360px] lg:h-[400px]"
          />
        </div>

        {/* Precision Readout Panel */}
        <div className="lg:col-span-5 border-t lg:border-t-0 lg:border-l border-[var(--border-subtle)] p-5 sm:p-6 flex flex-col justify-between gap-5 bg-[var(--bg-surface)]">
          <div className="space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2
                  id="aether-modal-title"
                  className="text-[18px] font-bold font-display tracking-tight text-[var(--text-primary)]"
                >
                  AETHER Core
                </h2>
                <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                  Interactive 3D reserve chamber
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                data-testid="aether-modal-close-btn"
                aria-label="Close AETHER 3D view"
                className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center justify-center transition-colors shrink-0"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div
              className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold ${TONE_INK[effectiveTone]}`}
            >
              <ModalStatusIcon stateKey={effectiveStatusStateKey} />
              <span>{aetherStatusLine}</span>
            </div>

            <div className="space-y-3 py-3.5 border-y border-[var(--border-subtle)]">
              <div className="flex items-baseline justify-between gap-2">
                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-[34px] sm:text-[38px] font-bold font-mono tabular-nums leading-none tracking-tight ${
                      hud.stateKey === 'unconfigured' || hud.stateKey === 'invalid'
                        ? 'text-[var(--text-secondary)]'
                        : TONE_INK[effectiveTone]
                    }`}
                  >
                    {hud.stateKey === 'unconfigured' || hud.stateKey === 'invalid'
                      ? 'Standby'
                      : hud.stateKey === 'loading'
                        ? 'Syncing'
                        : `${remainingPctDisplay}%`}
                  </span>
                  {hud.showFinancialNumbers && (
                    <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                      remaining
                    </span>
                  )}
                </div>
                {hud.showFinancialNumbers && (
                  <span className="text-[12px] font-mono tabular-nums text-[var(--text-secondary)]">
                    Budget ₹{formatCurrency(hud.effectiveBudget)}
                  </span>
                )}
              </div>

              {hud.showFinancialNumbers ? (
                <dl className="divide-y divide-[var(--border-subtle)] text-[12.5px]">
                  <div className="py-2 flex items-center justify-between gap-3">
                    <dt className="text-[var(--text-secondary)]">Available balance</dt>
                    <dd className="font-mono font-bold tabular-nums text-[var(--text-primary)]">
                      ₹{formatCurrencyExact(hud.primaryAmount)}
                    </dd>
                  </div>

                  {commitmentsSummary && commitmentsSummary.committedUpcoming30d > 0 && (
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-[var(--text-secondary)]">Safe after bills & splits</dt>
                      <dd className="font-mono font-bold tabular-nums text-[var(--text-primary)]">
                        ₹{formatCurrencyExact(commitmentsSummary.trueSafeToSpend)}
                      </dd>
                    </div>
                  )}

                  {intelligence.pace && (
                    <div className="py-2 flex items-center justify-between gap-3">
                      <dt className="text-[var(--text-secondary)]">Daily spend vs. limit</dt>
                      <dd className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                        ₹{formatCurrency(intelligence.pace.actualDailyAverage)}/d{' '}
                        <span className="text-[var(--text-muted)] font-normal">
                          / ₹{formatCurrency(intelligence.pace.dailyBudgetAllowance)}/d
                        </span>
                      </dd>
                    </div>
                  )}

                  {hud.cyclePeriodText && (
                    <div className="pt-2 flex items-center justify-between gap-3">
                      <dt className="text-[var(--text-secondary)]">Billing window</dt>
                      <dd className="font-mono font-medium tabular-nums text-[var(--text-secondary)]">
                        {hud.cyclePeriodText}
                      </dd>
                    </div>
                  )}
                </dl>
              ) : (
                <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                  {hud.statusDescription}
                </p>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
            <span className="truncate">Drag or arrow keys to orbit</span>
            <span className="font-mono shrink-0">R / double-click reset</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default AetherCapsuleModal;
