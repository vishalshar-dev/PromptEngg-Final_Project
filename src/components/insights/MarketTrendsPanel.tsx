import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  ExternalLink,
  Globe,
  Minus,
  RefreshCw,
  Search,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useAppStore } from '../../store/useStore';
import { enqueueAiPost } from '../../utils/aiClient';
import { formatCurrency } from '../../utils/categoryStyles';
import {
  buildMarketTrendContext,
  MARKET_FOCUS_LABELS,
  type MarketTrendFocusTopic,
  type NormalizedMarketTrendsResponse,
  type TrendDirection,
} from '../../utils/marketTrendsEngine';
import type { InsightsTab } from './InsightsDashboard';

interface MarketTrendsPanelProps {
  onSwitchInsightsTab?: (tab: InsightsTab) => void;
}

const SESSION_CACHE_PREFIX = 'cartaudit:market-trends:v1:';
const CACHE_TTL_MS = 15 * 60 * 1000;
const memoryCache = new Map<string, { cachedAt: number; payload: NormalizedMarketTrendsResponse }>();

const FOCUS_TABS: Array<{ id: Exclude<MarketTrendFocusTopic, 'custom'>; label: string }> = [
  { id: 'my_spend', label: MARKET_FOCUS_LABELS.my_spend },
  { id: 'groceries_staples', label: MARKET_FOCUS_LABELS.groceries_staples },
  { id: 'fuel_utilities', label: MARKET_FOCUS_LABELS.fuel_utilities },
  { id: 'quick_commerce', label: MARKET_FOCUS_LABELS.quick_commerce },
];

const SUGGESTED_QUERIES = [
  'Vegetables & edible oil prices India',
  'Blinkit Zepto handling fees news',
  'LPG cylinder & fuel price update India',
];

function readCachedTrends(key: string): NormalizedMarketTrendsResponse | null {
  const now = Date.now();
  const inMem = memoryCache.get(key);
  if (inMem && now - inMem.cachedAt < CACHE_TTL_MS) {
    return inMem.payload;
  }
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      const raw = window.sessionStorage.getItem(`${SESSION_CACHE_PREFIX}${key}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { cachedAt?: number; payload?: NormalizedMarketTrendsResponse };
      if (
        typeof parsed?.cachedAt === 'number' &&
        now - parsed.cachedAt < CACHE_TTL_MS &&
        parsed.payload &&
        typeof parsed.payload.executiveBrief === 'string'
      ) {
        memoryCache.set(key, { cachedAt: parsed.cachedAt, payload: parsed.payload });
        return parsed.payload;
      }
    }
  } catch {
    // Ignore storage access failures
  }
  return null;
}

function writeCachedTrends(key: string, payload: NormalizedMarketTrendsResponse): void {
  const entry = { cachedAt: Date.now(), payload };
  memoryCache.set(key, entry);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(`${SESSION_CACHE_PREFIX}${key}`, JSON.stringify(entry));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function getDirectionMeta(direction: TrendDirection): {
  label: string;
  badgeStyle: string;
  Icon: typeof ArrowUpRight;
} {
  switch (direction) {
    case 'rising':
      return {
        label: 'Rising',
        badgeStyle:
          'text-[var(--accent-danger-ink)] bg-[var(--accent-danger-soft)] border-[var(--accent-danger-border)]',
        Icon: ArrowUpRight,
      };
    case 'easing':
      return {
        label: 'Easing',
        badgeStyle:
          'text-[var(--accent-success-ink)] bg-[var(--accent-success-soft)] border-[var(--accent-success-border)]',
        Icon: ArrowDownRight,
      };
    case 'mixed':
      return {
        label: 'Mixed',
        badgeStyle:
          'text-[var(--accent-warning-ink)] bg-[var(--accent-warning-soft)] border-[var(--accent-warning-border)]',
        Icon: TrendingUp,
      };
    case 'stable':
    default:
      return {
        label: 'Steady',
        badgeStyle:
          'text-[var(--text-secondary)] bg-[var(--bg-subtle)] border-[var(--border-subtle)]',
        Icon: Minus,
      };
  }
}

function formatFetchedTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Just now';
  return date.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export function MarketTrendsPanel({ onSwitchInsightsTab }: MarketTrendsPanelProps) {
  const transactions = useAppStore((s) => s.transactions);
  const items = useAppStore((s) => s.items);
  const priceObservations = useAppStore((s) => s.priceObservations);
  const totalBudget = useAppStore((s) => s.totalBudget);

  const [focusTopic, setFocusTopic] = useState<MarketTrendFocusTopic>('my_spend');
  const [customQueryInput, setCustomQueryInput] = useState('');
  const [submittedCustomQuery, setSubmittedCustomQuery] = useState('');

  const [data, setData] = useState<NormalizedMarketTrendsResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const requestSeqRef = useRef(0);

  const marketContext = useMemo(
    () =>
      buildMarketTrendContext({
        transactions,
        items,
        priceObservations,
        totalBudget,
        focusTopic,
        customQuery: focusTopic === 'custom' ? submittedCustomQuery : '',
      }),
    [transactions, items, priceObservations, totalBudget, focusTopic, submittedCustomQuery]
  );

  const fetchGroundedTrends = useCallback(
    async (options?: { forceRefresh?: boolean }) => {
      const forceRefresh = Boolean(options?.forceRefresh);
      const cacheKey = marketContext.contextKey;

      if (!forceRefresh) {
        const cached = readCachedTrends(cacheKey);
        if (cached) {
          setData(cached);
          setErrorMsg(null);
          setLoading(false);
          return;
        }
      }

      const seq = ++requestSeqRef.current;
      setLoading(true);
      setErrorMsg(null);

      const res = await enqueueAiPost<NormalizedMarketTrendsResponse>(
        '/api/market-trends',
        { context: marketContext },
        {
          timeoutMs: 32_000,
          bypassCooldown: forceRefresh,
        }
      );

      if (seq !== requestSeqRef.current) return;

      if (res.ok) {
        writeCachedTrends(cacheKey, res.data);
        setData(res.data);
        setErrorMsg(null);
      } else {
        setErrorMsg(res.error);
      }
      setLoading(false);
    },
    [marketContext]
  );

  useEffect(() => {
    if (focusTopic === 'custom' && !submittedCustomQuery.trim()) return;
    void fetchGroundedTrends({ forceRefresh: false });
  }, [fetchGroundedTrends, focusTopic, submittedCustomQuery]);

  const handleSelectFocus = (nextTopic: Exclude<MarketTrendFocusTopic, 'custom'>) => {
    setFocusTopic(nextTopic);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = customQueryInput.trim();
    if (!cleaned) return;
    setSubmittedCustomQuery(cleaned);
    setFocusTopic('custom');
  };

  const handleSuggestedQuery = (q: string) => {
    setCustomQueryInput(q);
    setSubmittedCustomQuery(q);
    setFocusTopic('custom');
  };

  return (
    <div className="space-y-5">
      {/* Control & Context Bar */}
      <section aria-label="Market trend controls" className="surface-card p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Globe className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
              <h2 className="text-[15px] font-bold text-[var(--text-primary)]">
                Live Retail &amp; Consumer Price Pulse
              </h2>
            </div>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-1 leading-relaxed">
              Live web-grounded briefing matching current Indian inflation, grocery, quick-commerce, and fuel news against your spending.
            </p>
          </div>

          <button
            type="button"
            onClick={() => void fetchGroundedTrends({ forceRefresh: true })}
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)] hover:bg-[var(--bg-hover)] text-xs font-semibold text-[var(--text-primary)] transition-colors disabled:opacity-60 self-start lg:self-auto shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>{loading ? 'Searching…' : 'Refresh Live Brief'}</span>
          </button>
        </div>

        {/* Context strip tied to user's actual spending */}
        <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/65 px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px]">
          <span className="font-semibold text-[var(--text-primary)]">
            Active Spend Context:
          </span>
          {marketContext.topCategories.length > 0 ? (
            <span className="text-[var(--text-secondary)] tabular-nums">
              {marketContext.topCategories
                .slice(0, 3)
                .map((c) => `${c.category} (${c.sharePct}% · ₹${formatCurrency(c.amount)})`)
                .join(' · ')}
            </span>
          ) : (
            <span className="text-[var(--text-secondary)]">
              Essential Indian retail basket (Groceries, Dairy, Fuel &amp; Quick Commerce)
            </span>
          )}
          {marketContext.risingItems.length > 0 && (
            <span className="text-[var(--accent-warning-ink)] font-semibold">
              Rising in your history: {marketContext.risingItems.join(', ')}
            </span>
          )}
        </div>

        {/* Focus selector + custom Google Search query */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-1">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Market focus topics">
            {FOCUS_TABS.map((tab) => {
              const active = focusTopic === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectFocus(tab.id)}
                  aria-pressed={active}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                    active
                      ? 'bg-[var(--accent-primary-soft)] text-[var(--accent-ink)] border-[var(--accent-border)]'
                      : 'bg-[var(--bg-surface)] text-[var(--text-secondary)] border-[var(--border-subtle)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-hover)]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full md:w-auto md:min-w-[320px]">
            <label htmlFor="market-trend-query" className="sr-only">
              Search retail or consumer price trend
            </label>
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="market-trend-query"
                type="text"
                value={customQueryInput}
                onChange={(e) => setCustomQueryInput(e.target.value)}
                placeholder="e.g. tomato rates, Blinkit fees..."
                maxLength={140}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-primary)]"
              />
            </div>
            <button
              type="submit"
              disabled={!customQueryInput.trim() || loading}
              className="px-3 py-1.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors disabled:opacity-50 shrink-0"
            >
              Search
            </button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
          <span>Quick topics:</span>
          {SUGGESTED_QUERIES.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => handleSuggestedQuery(q)}
              className="underline decoration-[var(--border-strong)] underline-offset-2 hover:text-[var(--accent-ink)] transition-colors"
            >
              {q}
            </button>
          ))}
        </div>
      </section>

      {/* Error State (Honest — never shows fake news) */}
      {errorMsg && (
        <section
          role="alert"
          className="surface-card p-5 border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)]/50 space-y-3"
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-[var(--accent-warning-ink)] shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0 flex-1">
              <h3 className="text-[13.5px] font-bold text-[var(--text-primary)]">
                Live market brief unavailable right now
              </h3>
              <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                {errorMsg}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 pl-7">
            <button
              type="button"
              onClick={() => void fetchGroundedTrends({ forceRefresh: true })}
              disabled={loading}
              className="px-3 py-1.5 rounded-xl bg-[var(--accent-primary)] hover:bg-[var(--accent-primary-hover)] text-white text-xs font-semibold transition-colors disabled:opacity-50"
            >
              Try again
            </button>
            {onSwitchInsightsTab && (
              <button
                type="button"
                onClick={() => onSwitchInsightsTab('prices')}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-hover)] transition-colors"
              >
                <span>Open Price Intelligence</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </section>
      )}

      {/* Loading Skeleton */}
      {loading && !data && (
        <section aria-busy="true" aria-label="Loading live market trends" className="space-y-4">
          <div className="surface-card p-5 space-y-3 animate-pulse">
            <div className="h-4 w-48 rounded bg-[var(--bg-subtle)]" />
            <div className="h-6 w-3/4 rounded bg-[var(--bg-subtle)]" />
            <div className="h-3.5 w-full rounded bg-[var(--bg-subtle)]" />
            <div className="h-3.5 w-5/6 rounded bg-[var(--bg-subtle)]" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {[0, 1, 2, 3].map((idx) => (
              <div key={idx} className="surface-card p-4 space-y-2.5 animate-pulse">
                <div className="h-3.5 w-28 rounded bg-[var(--bg-subtle)]" />
                <div className="h-4 w-2/3 rounded bg-[var(--bg-subtle)]" />
                <div className="h-3 w-full rounded bg-[var(--bg-subtle)]" />
                <div className="h-3 w-4/5 rounded bg-[var(--bg-subtle)]" />
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Grounded Results */}
      {data && (
        <div className={`space-y-4 ${loading ? 'opacity-70 transition-opacity' : ''}`}>
          {/* Executive Brief Card */}
          <section aria-label="Grounded market summary" className="surface-card p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-wider text-[var(--accent-ink)]">
                <Sparkles className="w-3.5 h-3.5" />
                {MARKET_FOCUS_LABELS[data.focusTopic]}
                {data.focusTopic === 'custom' && data.customQuery ? ` · ${data.customQuery}` : ''}
              </span>
              <span className="text-[11.5px] text-[var(--text-muted)] tabular-nums">
                Updated {formatFetchedTime(data.fetchedAt)} ·{' '}
                {data.provider === 'groq' ? 'Live Web Search · Groq' : 'Google Search Grounded'}
              </span>
            </div>

            <h3 className="font-display text-[18px] sm:text-[20px] font-bold text-[var(--text-primary)] leading-snug">
              {data.headline}
            </h3>

            <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
              {data.executiveBrief}
            </p>

            {data.actionTip && (
              <div className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-primary-soft)]/55 px-3.5 py-2.5 text-[12.5px] text-[var(--text-primary)]">
                <span className="font-bold text-[var(--accent-ink)]">Budget Move: </span>
                <span>{data.actionTip}</span>
              </div>
            )}
          </section>

          {/* Individual Grounded Trend Highlights */}
          {data.trends.length > 0 && (
            <section aria-label="Category and price trend signals" className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {data.trends.map((trend, idx) => {
                const { label, badgeStyle, Icon } = getDirectionMeta(trend.direction);
                return (
                  <article
                    key={`${trend.title}-${idx}`}
                    className="surface-card p-4 flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11.5px] font-semibold text-[var(--text-muted)] truncate">
                          {trend.category}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold shrink-0 ${badgeStyle}`}
                        >
                          <Icon className="w-3 h-3" />
                          {label}
                        </span>
                      </div>

                      <h4 className="text-[14px] font-bold text-[var(--text-primary)] leading-snug">
                        {trend.title}
                      </h4>

                      <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
                        {trend.summary}
                      </p>
                    </div>

                    {trend.personalImpact && (
                      <p className="pt-2.5 border-t border-[var(--border-subtle)] text-[12px] text-[var(--text-primary)] leading-relaxed">
                        <span className="font-semibold text-[var(--accent-ink)]">Your impact: </span>
                        {trend.personalImpact}
                      </p>
                    )}
                  </article>
                );
              })}
            </section>
          )}

          {/* Grounding Citations & Search Queries Attribution */}
          <section
            aria-label="Verified web sources and search queries"
            className="surface-card p-4 space-y-3"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-[13px] font-bold text-[var(--text-primary)] flex items-center gap-1.5">
                <Globe className="w-3.5 h-3.5 text-[var(--accent-ink)]" />
                Verified Web Sources ({data.sources.length})
              </h4>
              {data.searchQueries.length > 0 && (
                <span className="text-[11.5px] text-[var(--text-muted)]">
                  {data.provider === 'groq' ? 'Grounded via Groq Web Search' : 'Grounded via Google Search'}
                </span>
              )}
            </div>

            {data.sources.length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {data.sources.map((src) => (
                  <a
                    key={src.uri}
                    href={src.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="group rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/50 hover:bg-[var(--bg-hover)] hover:border-[var(--accent-border)] px-3 py-2.5 flex items-start justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[12px] font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-ink)] truncate">
                        {src.title}
                      </p>
                      <p className="text-[11px] text-[var(--text-muted)] truncate mt-0.5">
                        {src.domain}
                      </p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent-ink)] shrink-0 mt-0.5" />
                  </a>
                ))}
              </div>
            ) : (
              <p className="text-[12px] text-[var(--text-secondary)]">
                No external article citations were attached for this query. Try refreshing or picking a broader retail topic.
              </p>
            )}

            {data.searchQueries.length > 0 && (
              <div className="pt-2 border-t border-[var(--border-subtle)] flex flex-wrap items-center gap-2 text-[11.5px] text-[var(--text-secondary)]">
                <span className="font-semibold text-[var(--text-muted)]">Search queries:</span>
                {data.searchQueries.map((q) => (
                  <span
                    key={q}
                    className="px-2 py-0.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[11px]"
                  >
                    {q}
                  </span>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
