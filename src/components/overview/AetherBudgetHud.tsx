import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Check,
  CircleSlash,
  Clock,
  Gauge,
  Pencil,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
} from 'lucide-react';
import { useAppStore } from '../../store/useStore';
import { formatCurrency, formatCurrencyExact } from '../../utils/categoryStyles';
import { computeLedgerState } from '../../utils/splitLedgerEngine';
import type { AppSection } from '../ui/AppShell';
import { ProgressBar } from '../ui/ProgressBar';
import { deriveCapsuleBudgetState } from './capsule/capsuleBudgetState';
import {
  deriveAetherHudModel,
  type AetherHudStateKey,
  type AetherHudTone,
} from './capsule/aetherHudModel';
import {
  deriveAetherIntelligence,
  type AetherIntelligenceTone,
} from './capsule/aetherIntelligence';
import { useAnimatedNumber } from './capsule/useAnimatedNumber';
import type { UpcomingCommitmentsSummary } from '../../utils/pennyEngine';
import {
  formatCycleDayCounter,
  formatSafeDailySubtext,
  formatTrajectoryProjectionTitle,
} from './overviewTextFormatters';

export interface OverviewTopCategory {
  category: string;
  totalSpent: number;
  sharePct: number;
}

interface AetherBudgetHudProps {
  onNavigate?: (section: AppSection, subTab?: string) => void;
  commitmentsSummary?: UpcomingCommitmentsSummary;
  topCategory?: OverviewTopCategory | null;
}

function usePrefersReducedMotion(): boolean {
  const [prefersReduced, setPrefersReduced] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = () => setPrefersReduced(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);

  return prefersReduced;
}

function useStoreHydrated(): boolean {
  const [hydrated, setHydrated] = useState(() => {
    try {
      return useAppStore.persist?.hasHydrated?.() ?? true;
    } catch {
      return true;
    }
  });

  useEffect(() => {
    const persistApi = useAppStore.persist;
    if (!persistApi || persistApi.hasHydrated()) {
      setHydrated(true);
      return;
    }
    const unsub = persistApi.onFinishHydration(() => setHydrated(true));
    return () => unsub();
  }, []);

  return hydrated;
}

function formatAnimatedCurrency(animated: number, target: number): string {
  if (Math.abs(animated - target) < 0.05) {
    return formatCurrencyExact(target);
  }
  const hasTargetDecimals = Math.abs(target % 1) > 0.001;
  return hasTargetDecimals
    ? formatCurrencyExact(animated)
    : formatCurrency(Math.round(animated));
}

const TONE_CLASSES: Record<
  AetherHudTone,
  {
    statusText: string;
    balanceText: string;
    progressTone: 'brand' | 'success' | 'warning' | 'danger';
  }
> = {
  success: {
    statusText: 'text-[var(--accent-success-ink)]',
    balanceText: 'text-[var(--accent-success-ink)]',
    progressTone: 'success',
  },
  warning: {
    statusText: 'text-[var(--accent-warning-ink)]',
    balanceText: 'text-[var(--accent-warning-ink)]',
    progressTone: 'warning',
  },
  danger: {
    statusText: 'text-[var(--accent-danger-ink)]',
    balanceText: 'text-[var(--accent-danger-ink)]',
    progressTone: 'danger',
  },
  neutral: {
    statusText: 'text-[var(--text-secondary)]',
    balanceText: 'text-[var(--text-primary)]',
    progressTone: 'brand',
  },
};

const INTEL_TONE_INK: Record<AetherIntelligenceTone, string> = {
  success: 'text-[var(--accent-success-ink)]',
  warning: 'text-[var(--accent-warning-ink)]',
  danger: 'text-[var(--accent-danger-ink)]',
  neutral: 'text-[var(--text-secondary)]',
};

function StatusIcon({ stateKey }: { stateKey: AetherHudStateKey }) {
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

export function AetherBudgetHud({
  onNavigate,
  commitmentsSummary,
  topCategory,
}: AetherBudgetHudProps = {}) {
  const transactions = useAppStore((s) => s.transactions);
  const totalBudget = useAppStore((s) => s.totalBudget);
  const setTotalBudget = useAppStore((s) => s.setTotalBudget);
  const budgetResetDay = useAppStore((s) => s.budgetResetDay);
  const budgetRolloverEnabled = useAppStore((s) => s.budgetRolloverEnabled);
  const categoryLimits = useAppStore((s) => s.categoryLimits);
  const categoryCaps = useAppStore((s) => s.categoryCaps);
  const people = useAppStore((s) => s.people);
  const sharedExpenses = useAppStore((s) => s.sharedExpenses);
  const settlements = useAppStore((s) => s.settlements);

  const isHydrated = useStoreHydrated();
  const reducedMotion = usePrefersReducedMotion();

  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState(() =>
    totalBudget > 0 ? String(totalBudget) : ''
  );
  const [budgetError, setBudgetError] = useState<string | null>(null);

  const budgetState = useMemo(
    () =>
      deriveCapsuleBudgetState({
        transactions,
        totalBudget,
        budgetResetDay,
        budgetRolloverEnabled,
      }),
    [transactions, totalBudget, budgetResetDay, budgetRolloverEnabled]
  );

  const hud = useMemo(
    () => deriveAetherHudModel(budgetState, { isHydrated }),
    [budgetState, isHydrated]
  );

  const intelligence = useMemo(
    () =>
      deriveAetherIntelligence({
        budgetState,
        transactions,
        categoryLimits,
        categoryCaps,
      }),
    [budgetState, transactions, categoryLimits, categoryCaps]
  );

  const ledgerDashboard = useMemo(
    () => computeLedgerState(people, sharedExpenses, settlements).dashboard,
    [people, sharedExpenses, settlements]
  );

  const animatedPrimary = useAnimatedNumber(hud.primaryAmount, reducedMotion);
  const animatedSpent = useAnimatedNumber(hud.activeSpent, reducedMotion);
  const animatedOverspend = useAnimatedNumber(hud.overspendAmount, reducedMotion);

  const effectiveStatusLabel =
    hud.stateKey === 'healthy' && intelligence.pace?.status === 'ahead'
      ? 'Early pace elevated'
      : hud.statusLabel;
  const effectiveStatusStateKey: AetherHudStateKey =
    hud.stateKey === 'healthy' && intelligence.pace?.status === 'ahead'
      ? 'caution'
      : hud.stateKey;
  const effectiveTone: AetherHudTone =
    hud.stateKey === 'healthy' && intelligence.pace?.status === 'ahead'
      ? 'warning'
      : hud.tone;
  const toneStyle = TONE_CLASSES[effectiveTone];

  const handleOpenEditBudget = () => {
    setBudgetDraft(
      Number.isFinite(totalBudget) && totalBudget > 0 ? String(totalBudget) : ''
    );
    setBudgetError(null);
    setEditingBudget(true);
  };

  const handleSaveBudget = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number(budgetDraft);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      setBudgetError('Enter a valid amount greater than ₹0.');
      return;
    }
    setTotalBudget(Math.round(parsed));
    setBudgetError(null);
    setEditingBudget(false);
  };

  const remainingPctDisplay =
    hud.remainingPct > 0 && hud.remainingPct < 1
      ? '<1'
      : String(Math.round(hud.remainingPct));

  const hasSharedBalances =
    ledgerDashboard.totalSharedCount > 0 &&
    (ledgerDashboard.totalIOwe > 0 || ledgerDashboard.totalOwedToMe > 0);

  const periodCounterLabel = useMemo(
    () =>
      formatCycleDayCounter(
        budgetState.daysElapsed,
        budgetState.daysTotal,
        budgetState.daysRemaining
      ),
    [budgetState.daysElapsed, budgetState.daysTotal, budgetState.daysRemaining]
  );

  const safeDailySubtext = useMemo(() => {
    if (!intelligence.pace) return periodCounterLabel;
    return formatSafeDailySubtext(
      intelligence.pace.remainingFutureDays,
      budgetState.daysElapsed,
      budgetState.daysTotal
    );
  }, [intelligence.pace, periodCounterLabel, budgetState.daysElapsed, budgetState.daysTotal]);

  const netSplitAmount = roundSplitNet(
    ledgerDashboard.totalOwedToMe - ledgerDashboard.totalIOwe
  );

  return (
    <section
      aria-label="Budget overview"
      data-testid="aether-budget-hud"
      data-hud-state={hud.stateKey}
      className="hero-deck p-5 sm:p-7 flex flex-col gap-5 overflow-hidden"
    >
      {/* Subtle atmospheric accent glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full opacity-45 blur-3xl"
        style={{ background: 'var(--accent-primary-soft)' }}
      />

      {/* Top Instrument Bar */}
      <div className="relative flex flex-wrap items-center justify-between gap-2 pb-3.5 border-b border-[var(--border-subtle)]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px]">
          <span className="font-semibold text-[var(--text-primary)] tracking-tight">
            Balance & Limits
          </span>
          {hud.showCycleMetadata && hud.cyclePeriodText && (
            <>
              <span className="text-[var(--text-muted)]" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="overview-cycle-window"
                className="font-mono font-medium text-[var(--text-secondary)] tabular-nums"
              >
                {hud.cyclePeriodText}
              </span>
            </>
          )}
          {hud.showCycleMetadata && hud.rolloverText && (
            <>
              <span className="text-[var(--text-muted)]" aria-hidden="true">
                ·
              </span>
              <span
                data-testid="overview-rollover-badge"
                className={`font-mono font-semibold tabular-nums ${
                  budgetState.rolloverDelta > 0
                    ? 'text-[var(--accent-success-ink)]'
                    : 'text-[var(--accent-warning-ink)]'
                }`}
              >
                {hud.rolloverText}
              </span>
            </>
          )}
        </div>

        <div
          role="status"
          aria-live="polite"
          data-testid="aether-hud-status"
          className={`inline-flex items-center gap-1.5 text-[12.5px] font-semibold transition-colors duration-200 ${toneStyle.statusText}`}
        >
          <StatusIcon stateKey={effectiveStatusStateKey} />
          <span>{effectiveStatusLabel}</span>
        </div>
      </div>

      {/* Main Deck: Primary Liquid Balance (Left) + Core Telemetry Grid & Progress (Right) */}
      <div className="relative grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Primary Balance, Contextual Health & Commitments */}
        <div className="lg:col-span-5 min-w-0 space-y-3">
          {hud.stateKey === 'loading' ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-3.5 w-28 rounded bg-[var(--bg-subtle)]" />
              <div className="h-12 w-52 rounded-lg bg-[var(--bg-subtle)]" />
              <div className="h-4 w-64 rounded bg-[var(--bg-subtle)]" />
            </div>
          ) : hud.stateKey === 'unconfigured' || hud.stateKey === 'invalid' ? (
            <div className="space-y-3">
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {hud.stateKey === 'invalid' ? 'Budget status' : 'Monthly budget setup'}
              </p>
              <h2 className="text-[24px] sm:text-[28px] font-bold font-display tracking-tight text-[var(--text-primary)] leading-tight text-balance">
                {hud.stateKey === 'invalid'
                  ? 'Financial data unavailable'
                  : 'No monthly budget set'}
              </h2>
              <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed max-w-xl">
                {hud.statusDescription}
              </p>

              {!editingBudget ? (
                <div className="pt-1">
                  <button
                    type="button"
                    onClick={handleOpenEditBudget}
                    data-testid="aether-setup-budget-btn"
                    className="btn-primary px-4 py-2.5 text-[13px] min-h-[44px]"
                  >
                    <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>
                      {hud.stateKey === 'invalid'
                        ? 'Restore monthly budget'
                        : 'Set monthly budget'}
                    </span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSaveBudget} className="pt-1 max-w-sm space-y-2">
                  <label
                    htmlFor="aether-setup-budget-input"
                    className="block text-[12px] font-semibold text-[var(--text-secondary)]"
                  >
                    Monthly budget (₹)
                  </label>
                  <div className="flex items-center gap-2">
                    <input
                      id="aether-setup-budget-input"
                      type="number"
                      min="1"
                      step="1"
                      placeholder="e.g. 25000"
                      aria-label="Monthly budget amount"
                      value={budgetDraft}
                      onChange={(e) => setBudgetDraft(e.target.value)}
                      autoFocus
                      className="input-field flex-1 min-w-0 min-h-[44px] px-3 py-2 text-[15px] font-mono font-semibold tabular-nums"
                    />
                    <button
                      type="submit"
                      aria-label="Save budget"
                      className="btn-primary min-h-[44px] px-4 py-2 text-[13px]"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      aria-label="Cancel budget edit"
                      onClick={() => {
                        setEditingBudget(false);
                        setBudgetError(null);
                      }}
                      className="btn-secondary min-h-[44px] px-3 py-2 text-[13px]"
                    >
                      Cancel
                    </button>
                  </div>
                  {budgetError && (
                    <p className="text-[12px] font-medium text-[var(--accent-danger-ink)]">
                      {budgetError}
                    </p>
                  )}
                </form>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {hud.primaryLabel}
              </p>

              <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                <p
                  data-testid="overview-remaining-balance"
                  aria-label={`${hud.primaryLabel}: ₹${formatCurrencyExact(hud.primaryAmount)}`}
                  className={`text-[36px] sm:text-[44px] xl:text-[48px] font-bold font-mono tabular-nums tracking-tight leading-none break-words transition-colors duration-200 ${
                    hud.stateKey === 'overspent' || hud.stateKey === 'depleted'
                      ? 'text-[var(--accent-danger-ink)]'
                      : toneStyle.balanceText
                  }`}
                >
                  ₹{formatAnimatedCurrency(animatedPrimary, hud.primaryAmount)}
                </p>
                <span className="text-[13.5px] font-mono font-semibold tabular-nums text-[var(--text-secondary)]">
                  {remainingPctDisplay}% left
                </span>
              </div>

              {intelligence.isAvailable && intelligence.contextualStatus && (
                <p
                  data-testid="aether-contextual-status"
                  className={`text-[13px] leading-snug max-w-md transition-colors duration-200 ${
                    intelligence.contextualTone === 'danger'
                      ? 'text-[var(--accent-danger-ink)] font-medium'
                      : intelligence.contextualTone === 'warning'
                        ? 'text-[var(--accent-warning-ink)] font-medium'
                        : 'text-[var(--text-tertiary)]'
                  }`}
                >
                  {intelligence.contextualStatus}
                </p>
              )}

              {(commitmentsSummary?.committedUpcoming30d || hasSharedBalances) && (
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  {commitmentsSummary && commitmentsSummary.committedUpcoming30d > 0 && (
                    <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)]/75 border border-[var(--border-subtle)] text-[12px]">
                      <span className="font-medium text-[var(--text-secondary)]">
                        Safe after bills
                      </span>
                      <span className="font-mono font-bold tabular-nums text-[var(--text-primary)]">
                        ₹{formatCurrencyExact(commitmentsSummary.trueSafeToSpend)}
                      </span>
                    </div>
                  )}

                  {hasSharedBalances && (
                    <button
                      type="button"
                      onClick={() => onNavigate?.('expenses', 'splits')}
                      className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5 rounded-lg bg-[var(--bg-subtle)]/75 hover:bg-[var(--bg-hover)] border border-[var(--border-subtle)] text-[12px] transition-colors"
                    >
                      <Users className="w-3.5 h-3.5 text-[var(--accent-ink)] shrink-0" />
                      <span className="font-medium text-[var(--text-secondary)]">
                        Splits
                      </span>
                      {ledgerDashboard.totalIOwe > 0 && (
                        <span className="font-mono font-semibold tabular-nums text-[var(--accent-warning-ink)]">
                          Owe ₹{formatCurrencyExact(ledgerDashboard.totalIOwe)}
                        </span>
                      )}
                      {ledgerDashboard.totalIOwe > 0 && ledgerDashboard.totalOwedToMe > 0 && (
                        <span className="text-[var(--text-muted)]" aria-hidden="true">
                          ·
                        </span>
                      )}
                      {ledgerDashboard.totalOwedToMe > 0 && (
                        <span className="font-mono font-semibold tabular-nums text-[var(--accent-success-ink)]">
                          Owed ₹{formatCurrencyExact(ledgerDashboard.totalOwedToMe)}
                        </span>
                      )}
                      {onNavigate && (
                        <ArrowRight className="w-3 h-3 text-[var(--accent-ink)] shrink-0" />
                      )}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right: Supporting Pillars & Dual Consumption vs. Elapsed Progress Bars */}
        <div className="lg:col-span-7 min-w-0 space-y-4 lg:pl-6 lg:border-l lg:border-[var(--border-subtle)]">
          {hud.stateKey === 'loading' ? (
            <div className="grid grid-cols-3 gap-4">
              <div className="h-14 rounded bg-[var(--bg-subtle)]" />
              <div className="h-14 rounded bg-[var(--bg-subtle)]" />
              <div className="h-14 rounded bg-[var(--bg-subtle)]" />
            </div>
          ) : hud.showFinancialNumbers ? (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-5 gap-y-3.5">
                <div className="min-w-0">
                  <div className="h-5 flex items-center">
                    <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Spent this month
                    </span>
                  </div>
                  <p
                    data-testid="overview-total-spent"
                    className="text-[19px] sm:text-[21px] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1 whitespace-nowrap"
                  >
                    ₹{formatAnimatedCurrency(animatedSpent, hud.activeSpent)}
                  </p>
                  <p className="text-[12px] font-mono text-[var(--text-secondary)] tabular-nums mt-0.5">
                    <span data-testid="overview-utilization">{hud.consumedPct}%</span> used
                  </p>
                </div>

                <div className="min-w-0 sm:pl-4 sm:border-l sm:border-[var(--border-subtle)]">
                  <div className="h-5 flex items-center gap-1.5">
                    <span className="text-[12px] font-medium text-[var(--text-secondary)] whitespace-nowrap">
                      Monthly budget
                    </span>
                    {!editingBudget && (
                      <button
                        type="button"
                        onClick={handleOpenEditBudget}
                        aria-label="Edit total budget"
                        className="inline-flex items-center justify-center w-6 h-6 rounded-md text-[var(--text-secondary)] hover:text-[var(--accent-ink)] hover:bg-[var(--accent-primary-soft)] transition-colors shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  {!editingBudget ? (
                    <>
                      <p
                        data-testid="overview-total-budget"
                        className="text-[19px] sm:text-[21px] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1 whitespace-nowrap"
                      >
                        ₹{formatCurrency(hud.effectiveBudget)}
                      </p>
                      <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 truncate">
                        {budgetState.activeTransactionCount} expense
                        {budgetState.activeTransactionCount === 1 ? '' : 's'}
                      </p>
                    </>
                  ) : (
                    <form onSubmit={handleSaveBudget} className="mt-1 space-y-1.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="1"
                          step="1"
                          aria-label="Monthly budget amount"
                          value={budgetDraft}
                          onChange={(e) => setBudgetDraft(e.target.value)}
                          autoFocus
                          className="input-field w-24 sm:w-28 min-h-[36px] px-2.5 py-1 text-[14px] font-mono font-semibold tabular-nums"
                        />
                        <button
                          type="submit"
                          aria-label="Save budget"
                          className="w-8 h-8 rounded-lg bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white flex items-center justify-center shrink-0 transition-colors"
                        >
                          <Check className="w-4 h-4" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          aria-label="Cancel budget edit"
                          onClick={() => {
                            setEditingBudget(false);
                            setBudgetError(null);
                          }}
                          className="w-8 h-8 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-[var(--text-secondary)] flex items-center justify-center shrink-0 transition-colors"
                        >
                          <X className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                      {budgetError && (
                        <p className="text-[12px] font-medium text-[var(--accent-danger-ink)]">
                          {budgetError}
                        </p>
                      )}
                    </form>
                  )}
                </div>

                <div className="col-span-2 sm:col-span-1 min-w-0 sm:pl-4 sm:border-l sm:border-[var(--border-subtle)]">
                  <div className="h-5 flex items-center">
                    <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                      Daily safe limit
                    </span>
                  </div>
                  <p className="text-[19px] sm:text-[21px] font-bold font-mono tabular-nums text-[var(--text-primary)] mt-1 whitespace-nowrap">
                    {intelligence.pace
                      ? `₹${formatCurrency(intelligence.pace.safeDailyRemaining)}/d`
                      : `${hud.cycleElapsedPct}% elapsed`}
                  </p>
                  <p className="text-[11.5px] font-mono text-[var(--text-secondary)] tabular-nums mt-0.5 whitespace-nowrap truncate">
                    {safeDailySubtext}
                  </p>
                </div>
              </div>

              {/* Dual Progress Gauges */}
              <div
                className="pt-3.5 border-t border-[var(--border-subtle)] grid grid-cols-1 sm:grid-cols-2 gap-4"
                data-testid="overview-budget-progress"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="font-medium text-[var(--text-secondary)]">
                      Budget used
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {hud.consumedPct}%
                    </span>
                  </div>
                  <ProgressBar
                    value={hud.cycleBarPct}
                    tone={toneStyle.progressTone}
                    size="md"
                    label={`Budget used: ${hud.consumedPct}% of monthly budget spent`}
                  />
                </div>

                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[12px]">
                    <span className="font-medium text-[var(--text-secondary)] whitespace-nowrap">
                      Month progress
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-[var(--text-secondary)] whitespace-nowrap">
                      {periodCounterLabel} · {hud.cycleElapsedPct}%
                    </span>
                  </div>
                  <ProgressBar
                    value={hud.cycleElapsedPct}
                    tone="brand"
                    size="md"
                    label={`Month progress: ${hud.cycleElapsedPct}% (${periodCounterLabel})`}
                  />
                </div>
              </div>
            </>
          ) : (
            <div className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              {hud.stateKey === 'unconfigured'
                ? 'Live balance, daily spending limits, category caps, and month-end estimates unlock once your monthly budget is configured.'
                : 'Existing expenses remain preserved in your Expenses ledger.'}
            </div>
          )}
        </div>
      </div>

      {/* Unified Precision Telemetry Strip (Replaces verbose trajectory/calculation panel) */}
      {hud.showFinancialNumbers && intelligence.isAvailable && (
        <dl
          data-testid="overview-telemetry-strip"
          className="relative pt-4 border-t border-[var(--border-subtle)] grid grid-cols-2 lg:grid-cols-4 gap-x-5 gap-y-3.5 lg:gap-y-0 lg:divide-x lg:divide-[var(--border-subtle)]"
        >
          {/* 1. Daily Spend Rate */}
          <div className="min-w-0 lg:pr-4">
            <dt className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Daily spend rate
            </dt>
            <dd className="mt-0.5 flex items-baseline gap-2 flex-wrap">
              <span className="font-mono text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                ₹{formatCurrency(intelligence.pace?.actualDailyAverage ?? 0)}/d
              </span>
              {intelligence.pace && (() => {
                const pace = intelligence.pace;
                let badgeText = pace.metricText;
                let badgeTone = pace.tone;
                if (pace.status === 'final_day' && pace.dailyBudgetAllowance > 0) {
                  const diffPct = Math.round(
                    ((pace.actualDailyAverage - pace.dailyBudgetAllowance) /
                      pace.dailyBudgetAllowance) *
                      100
                  );
                  if (diffPct <= -10) {
                    badgeText = `${Math.abs(diffPct)}% under`;
                    badgeTone = 'success';
                  } else if (diffPct >= 10) {
                    badgeText = `${diffPct}% over`;
                    badgeTone = diffPct >= 25 ? 'danger' : 'warning';
                  } else {
                    badgeText = 'On track';
                    badgeTone = 'neutral';
                  }
                }
                return (
                  <span
                    className={`text-[11.5px] font-mono font-semibold tabular-nums ${INTEL_TONE_INK[badgeTone]}`}
                  >
                    {badgeText}
                  </span>
                );
              })()}
            </dd>
            <dd className="text-[11.5px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5 truncate">
              Limit ₹{formatCurrency(intelligence.pace?.dailyBudgetAllowance ?? 0)}/d
            </dd>
          </div>

          {/* 2. Month-End Estimate OR Upcoming Bills */}
          <div className="min-w-0 lg:px-4">
            {intelligence.projection ? (
              <>
                <dt className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  {formatTrajectoryProjectionTitle(intelligence.projection.outcome)}
                </dt>
                <dd
                  className={`mt-0.5 font-mono text-[15px] font-bold tabular-nums ${
                    INTEL_TONE_INK[intelligence.projection.tone]
                  }`}
                >
                  {intelligence.projection.valueText}
                </dd>
                <dd className="text-[11.5px] text-[var(--text-muted)] font-mono tabular-nums mt-0.5 truncate">
                  At ₹{formatCurrency(intelligence.projection.dailyAverage)}/d avg
                </dd>
              </>
            ) : (
              <>
                <dt className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Upcoming bills (30d)
                </dt>
                <dd className="mt-0.5 font-mono text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                  ₹{formatCurrencyExact(commitmentsSummary?.committedUpcoming30d ?? 0)}
                </dd>
                <dd className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                  {commitmentsSummary && commitmentsSummary.committedUpcoming30d > 0
                    ? `${commitmentsSummary.commitments.length} scheduled item${commitmentsSummary.commitments.length === 1 ? '' : 's'}`
                    : 'No upcoming dues'}
                </dd>
              </>
            )}
          </div>

          {/* 3. Splits Position */}
          <div className="min-w-0 lg:px-4">
            <dt className="text-[11.5px] font-medium text-[var(--text-secondary)]">
              Splits position
            </dt>
            <dd className="mt-0.5">
              {onNavigate ? (
                <button
                  type="button"
                  onClick={() => onNavigate('expenses', 'splits')}
                  className={`font-mono text-[15px] font-bold tabular-nums hover:underline text-left ${
                    netSplitAmount > 0
                      ? 'text-[var(--accent-success-ink)]'
                      : netSplitAmount < 0
                        ? 'text-[var(--accent-warning-ink)]'
                        : 'text-[var(--text-primary)]'
                  }`}
                >
                  {netSplitAmount > 0
                    ? `+₹${formatCurrencyExact(netSplitAmount)}`
                    : netSplitAmount < 0
                      ? `-₹${formatCurrencyExact(Math.abs(netSplitAmount))}`
                      : '₹0'}
                </button>
              ) : (
                <span className="font-mono text-[15px] font-bold tabular-nums text-[var(--text-primary)]">
                  {netSplitAmount > 0
                    ? `+₹${formatCurrencyExact(netSplitAmount)}`
                    : netSplitAmount < 0
                      ? `-₹${formatCurrencyExact(Math.abs(netSplitAmount))}`
                      : '₹0'}
                </span>
              )}
            </dd>
            <dd className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
              {ledgerDashboard.unsettledCount > 0
                ? `${ledgerDashboard.unsettledCount} active split${ledgerDashboard.unsettledCount === 1 ? '' : 's'}`
                : 'All splits settled'}
            </dd>
          </div>

          {/* 4. Category Watch / Top Category */}
          <div className="min-w-0 lg:pl-4">
            {intelligence.categoryAttention ? (
              <>
                <dt className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Category watch
                </dt>
                <dd className="mt-0.5 flex items-baseline gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => onNavigate?.('insights', 'radar')}
                    className={`font-mono text-[15px] font-bold tabular-nums hover:underline text-left ${
                      INTEL_TONE_INK[intelligence.categoryAttention.tone]
                    }`}
                  >
                    {intelligence.categoryAttention.metricText}
                  </button>
                </dd>
                <dd className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                  {intelligence.categoryAttention.category}
                </dd>
              </>
            ) : (
              <>
                <dt className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                  Top spend category
                </dt>
                <dd className="mt-0.5">
                  {topCategory ? (
                    <button
                      type="button"
                      onClick={() => onNavigate?.('insights', 'radar')}
                      className="font-mono text-[15px] font-bold tabular-nums text-[var(--text-primary)] hover:text-[var(--accent-ink)] transition-colors text-left"
                    >
                      ₹{formatCurrency(topCategory.totalSpent)}
                    </button>
                  ) : (
                    <span className="font-mono text-[15px] font-bold tabular-nums text-[var(--text-secondary)]">
                      —
                    </span>
                  )}
                </dd>
                <dd className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                  {topCategory
                    ? `${topCategory.category} · ${Math.round(topCategory.sharePct)}%`
                    : 'No spend logged'}
                </dd>
              </>
            )}
          </div>
        </dl>
      )}

      {/* Overspend Alert Footer */}
      {hud.stateKey === 'overspent' && (
        <div
          role="alert"
          data-testid="aether-overspend-alert"
          className="relative rounded-xl px-4 py-2.5 bg-[var(--accent-danger-soft)] border border-[var(--accent-danger-border)] flex flex-wrap items-center justify-between gap-2 transition-colors duration-200"
        >
          <div className="flex items-center gap-2 text-[var(--accent-danger-ink)] font-semibold text-[13px]">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              Over budget by{' '}
              <span className="font-mono tabular-nums">
                ₹{formatAnimatedCurrency(animatedOverspend, hud.overspendAmount)}
              </span>
            </span>
          </div>
          <span className="text-[12.5px] font-mono font-semibold tabular-nums text-[var(--accent-danger-ink)]">
            Net balance -₹{formatCurrencyExact(hud.overspendAmount)}
          </span>
        </div>
      )}

      <span className="sr-only">{hud.ariaAnnouncement}</span>
    </section>
  );
}

function roundSplitNet(value: number): number {
  return Math.round(value * 100) / 100;
}

export default AetherBudgetHud;
