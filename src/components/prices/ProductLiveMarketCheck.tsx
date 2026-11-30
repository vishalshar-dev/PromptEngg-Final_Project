import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  Globe,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { enqueueAiPost } from '../../utils/aiClient';
import { formatCurrencyExact } from '../../utils/categoryStyles';
import {
  buildProductLivePriceQuery,
  sanitizeMarketContextInput,
  type NormalizedMarketTrendsResponse,
} from '../../utils/marketTrendsEngine';
import type { ProductPriceSummary } from '../../utils/priceTrackerEngine';

interface ProductLiveMarketCheckProps {
  summary: ProductPriceSummary;
}

const productPriceCheckCache = new Map<string, NormalizedMarketTrendsResponse>();

export function ProductLiveMarketCheck({ summary }: ProductLiveMarketCheckProps) {
  const [result, setResult] = useState<NormalizedMarketTrendsResponse | null>(
    () => productPriceCheckCache.get(summary.productId) ?? null
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setResult(productPriceCheckCache.get(summary.productId) ?? null);
    setErrorMsg(null);
    setLoading(false);
  }, [summary.productId]);

  const handleCheckLivePrice = async () => {
    const customQuery = buildProductLivePriceQuery({
      productName: summary.productName,
      packageSize: summary.packageSizes[0],
      unitOfMeasurement: summary.unitOfMeasurement,
      latestPrice: summary.latestPrice,
    });

    const context = sanitizeMarketContextInput({
      focusTopic: 'custom',
      customQuery,
      topCategories: [
        {
          category: summary.category,
          amount: Math.round(summary.totalSpend),
          sharePct: 100,
        },
      ],
      trackedItems: [
        {
          name: summary.productName,
          category: summary.category,
          changePct: summary.overallChangePct,
          trendDirection: summary.trendDirection,
        },
      ],
    });

    setLoading(true);
    setErrorMsg(null);

    const res = await enqueueAiPost<NormalizedMarketTrendsResponse>(
      '/api/market-trends',
      { context },
      { timeoutMs: 32_000, bypassCooldown: true }
    );

    if (res.ok) {
      productPriceCheckCache.set(summary.productId, res.data);
      setResult(res.data);
      setErrorMsg(null);
    } else {
      setErrorMsg(res.error);
    }
    setLoading(false);
  };

  return (
    <section
      aria-label="Live Google Search price benchmark"
      className="surface-card p-4 sm:p-5 space-y-3"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Globe className="w-4 h-4 text-[var(--accent-ink)] shrink-0" />
            <h4 className="text-[14px] font-bold text-[var(--text-primary)]">
              Live Web Price Check
            </h4>
          </div>
          <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-relaxed">
            Compare your latest{' '}
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              ₹{formatCurrencyExact(summary.latestPrice)}/{summary.unitOfMeasurement}
            </span>{' '}
            against live retail &amp; quick-commerce listings via Google Search.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleCheckLivePrice()}
          disabled={loading}
          className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-primary-soft)] hover:bg-[var(--accent-primary-soft-hover)] text-[var(--accent-ink)] text-xs font-semibold transition-colors disabled:opacity-60 self-start sm:self-auto shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{loading ? 'Searching web…' : result ? 'Refresh Web Check' : 'Check Live Price'}</span>
        </button>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)]/50 px-3.5 py-2.5 flex items-start gap-2.5 text-[12px]"
        >
          <AlertTriangle className="w-4 h-4 text-[var(--accent-warning-ink)] shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="font-semibold text-[var(--text-primary)]">
              Live price lookup unavailable right now
            </p>
            <p className="text-[var(--text-secondary)] mt-0.5">{errorMsg}</p>
          </div>
        </div>
      )}

      {loading && !result && (
        <div className="space-y-2 animate-pulse pt-1" aria-busy="true">
          <div className="h-4 w-2/3 rounded bg-[var(--bg-subtle)]" />
          <div className="h-3 w-full rounded bg-[var(--bg-subtle)]" />
          <div className="h-3 w-4/5 rounded bg-[var(--bg-subtle)]" />
        </div>
      )}

      {result && (
        <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--text-muted)]">
            <span className="inline-flex items-center gap-1 font-semibold text-[var(--accent-ink)] uppercase tracking-wider">
              <Sparkles className="w-3 h-3" />
              {result.provider === 'gemini' ? 'Google Search Grounded' : 'Live Web Search · Groq'}
            </span>
            <span>{result.model}</span>
          </div>

          <p className="text-[13.5px] font-bold text-[var(--text-primary)] leading-snug">
            {result.headline}
          </p>
          <p className="text-[12.5px] text-[var(--text-secondary)] leading-relaxed">
            {result.executiveBrief}
          </p>

          {result.actionTip && (
            <p className="text-[12px] text-[var(--text-primary)] rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-subtle)]/60 px-3 py-2">
              <span className="font-semibold text-[var(--accent-ink)]">Takeaway: </span>
              {result.actionTip}
            </p>
          )}

          {result.sources.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {result.sources.slice(0, 4).map((src) => (
                <a
                  key={src.uri}
                  href={src.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:border-[var(--accent-border)] text-[11.5px] text-[var(--text-primary)] hover:text-[var(--accent-ink)] transition-colors max-w-full"
                >
                  <span className="truncate max-w-[200px]">{src.title}</span>
                  <span className="text-[var(--text-muted)] text-[10.5px]">({src.domain})</span>
                  <ExternalLink className="w-3 h-3 shrink-0" />
                </a>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
