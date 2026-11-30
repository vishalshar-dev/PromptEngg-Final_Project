import type { CartItem, PriceObservation, Transaction } from '../types/models';
import { getEffectiveTransactionAmount } from './martEngine';
import { buildProductPriceSummaries } from './priceTrackerEngine';

export type MarketTrendFocusTopic =
  | 'my_spend'
  | 'groceries_staples'
  | 'fuel_utilities'
  | 'quick_commerce'
  | 'custom';

export type TrendDirection = 'rising' | 'easing' | 'mixed' | 'stable';

export interface MarketContextCategory {
  category: string;
  amount: number;
  sharePct: number;
}

export interface MarketContextTrackedItem {
  name: string;
  category: string;
  changePct: number | null;
  trendDirection: 'increasing' | 'decreasing' | 'stable' | 'single';
}

export interface MarketTrendContext {
  region: 'India';
  currency: 'INR';
  focusTopic: MarketTrendFocusTopic;
  customQuery: string;
  monthlySpent: number;
  monthlyBudget: number;
  topCategories: MarketContextCategory[];
  trackedItems: MarketContextTrackedItem[];
  risingItems: string[];
  contextKey: string;
}

export interface GroundedSourceLink {
  title: string;
  uri: string;
  domain: string;
}

export interface MarketTrendHighlight {
  title: string;
  category: string;
  direction: TrendDirection;
  summary: string;
  personalImpact: string;
}

export interface NormalizedMarketTrendsResponse {
  headline: string;
  executiveBrief: string;
  trends: MarketTrendHighlight[];
  actionTip: string;
  sources: GroundedSourceLink[];
  searchQueries: string[];
  fetchedAt: string;
  focusTopic: MarketTrendFocusTopic;
  customQuery: string;
  provider: 'groq' | 'gemini';
  model: string;
}

export const MARKET_FOCUS_LABELS: Record<MarketTrendFocusTopic, string> = {
  my_spend: 'Your Top Spend',
  groceries_staples: 'Groceries & Staples',
  fuel_utilities: 'Fuel & Utilities',
  quick_commerce: 'Quick Commerce',
  custom: 'Custom Topic',
};

function cleanLabel(input: unknown, maxLen: number): string {
  if (typeof input !== 'string') return '';
  return input
    .replace(/【[^】]*】/g, '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/\s+([.,;!?])/g, '$1')
    .trim()
    .slice(0, maxLen);
}

export function sanitizeHttpUrl(rawUri: unknown): string | null {
  if (typeof rawUri !== 'string') return null;
  const trimmed = rawUri.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function extractHostnameLabel(validUrl: string): string {
  try {
    const parsed = new URL(validUrl);
    return parsed.hostname.replace(/^www\./i, '');
  } catch {
    return 'web';
  }
}

export function buildMarketTrendContext(params: {
  transactions: Transaction[];
  items: CartItem[];
  priceObservations: PriceObservation[];
  totalBudget: number;
  focusTopic?: MarketTrendFocusTopic;
  customQuery?: string;
  now?: Date;
}): MarketTrendContext {
  const focusTopic: MarketTrendFocusTopic = params.focusTopic ?? 'my_spend';
  const customQuery = cleanLabel(params.customQuery ?? '', 140);
  const now = params.now ?? new Date();
  const cutoffMs = now.getTime() - 45 * 24 * 60 * 60 * 1000;

  const recentTx = params.transactions.filter((tx) => {
    if (tx.status === 'cancelled') return false;
    const t = new Date(tx.timestamp).getTime();
    return Number.isFinite(t) && t >= cutoffMs;
  });

  const activeTx = recentTx.length > 0 ? recentTx : params.transactions.filter((t) => t.status !== 'cancelled');
  const categoryTotals = new Map<string, number>();
  let totalSpent = 0;

  for (const tx of activeTx) {
    const amt = getEffectiveTransactionAmount(tx);
    if (!Number.isFinite(amt) || amt <= 0) continue;
    const cat = cleanLabel(tx.category, 48) || 'Other Expenses';
    categoryTotals.set(cat, (categoryTotals.get(cat) ?? 0) + amt);
    totalSpent += amt;
  }

  const topCategories: MarketContextCategory[] = Array.from(categoryTotals.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount),
      sharePct: totalSpent > 0 ? Math.round((amount / totalSpent) * 100) : 0,
    }));

  const priceSummaries = buildProductPriceSummaries(params.priceObservations, params.items);
  const trackedItems: MarketContextTrackedItem[] = priceSummaries
    .slice()
    .sort((a, b) => {
      const aInc = a.trendDirection === 'increasing' ? 1 : 0;
      const bInc = b.trendDirection === 'increasing' ? 1 : 0;
      if (aInc !== bInc) return bInc - aInc;
      return b.totalSpend - a.totalSpend;
    })
    .slice(0, 5)
    .map((s) => ({
      name: cleanLabel(s.productName, 48),
      category: cleanLabel(s.category, 40) || 'Groceries',
      changePct: s.overallChangePct,
      trendDirection: s.trendDirection,
    }))
    .filter((item) => item.name.length > 0);

  const risingItems = trackedItems
    .filter((item) => item.trendDirection === 'increasing')
    .map((item) => item.name)
    .slice(0, 3);

  const catSig = topCategories.map((c) => `${c.category}:${c.sharePct}`).join('|') || 'default';
  const itemSig = trackedItems.map((i) => i.name).join(',') || 'none';
  const contextKey = `${focusTopic}::${customQuery.toLowerCase()}::${catSig}::${itemSig}`;

  return {
    region: 'India',
    currency: 'INR',
    focusTopic,
    customQuery,
    monthlySpent: Math.round(totalSpent),
    monthlyBudget: Math.max(0, Math.round(params.totalBudget || 0)),
    topCategories,
    trackedItems,
    risingItems,
    contextKey,
  };
}

export function sanitizeMarketContextInput(raw: unknown): MarketTrendContext {
  const obj = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<
    string,
    unknown
  >;

  const validTopics = new Set<MarketTrendFocusTopic>([
    'my_spend',
    'groceries_staples',
    'fuel_utilities',
    'quick_commerce',
    'custom',
  ]);
  const focusTopic = validTopics.has(obj.focusTopic as MarketTrendFocusTopic)
    ? (obj.focusTopic as MarketTrendFocusTopic)
    : 'my_spend';
  const customQuery = cleanLabel(obj.customQuery, 140);

  const topCategories: MarketContextCategory[] = Array.isArray(obj.topCategories)
    ? obj.topCategories
        .filter(
          (c): c is Record<string, unknown> =>
            Boolean(c) && typeof c === 'object' && !Array.isArray(c)
        )
        .slice(0, 5)
        .map((c) => ({
          category: cleanLabel(c.category, 48) || 'Groceries',
          amount: Math.max(0, Math.round(Number(c.amount) || 0)),
          sharePct: Math.min(100, Math.max(0, Math.round(Number(c.sharePct) || 0))),
        }))
    : [];

  const trackedItems: MarketContextTrackedItem[] = Array.isArray(obj.trackedItems)
    ? obj.trackedItems
        .filter(
          (i): i is Record<string, unknown> =>
            Boolean(i) && typeof i === 'object' && !Array.isArray(i)
        )
        .slice(0, 6)
        .map((i): MarketContextTrackedItem => {
          const dir: MarketContextTrackedItem['trendDirection'] =
            i.trendDirection === 'increasing' ||
            i.trendDirection === 'decreasing' ||
            i.trendDirection === 'stable'
              ? i.trendDirection
              : 'single';
          return {
            name: cleanLabel(i.name, 48),
            category: cleanLabel(i.category, 40) || 'Groceries',
            changePct:
              typeof i.changePct === 'number' && Number.isFinite(i.changePct) ? i.changePct : null,
            trendDirection: dir,
          };
        })
        .filter((i) => i.name.length > 0)
    : [];

  const risingItems = Array.isArray(obj.risingItems)
    ? obj.risingItems
        .map((r) => cleanLabel(r, 48))
        .filter((r) => r.length > 0)
        .slice(0, 4)
    : [];

  const monthlySpent = Math.max(0, Math.round(Number(obj.monthlySpent) || 0));
  const monthlyBudget = Math.max(0, Math.round(Number(obj.monthlyBudget) || 0));

  return {
    region: 'India',
    currency: 'INR',
    focusTopic,
    customQuery,
    monthlySpent,
    monthlyBudget,
    topCategories,
    trackedItems,
    risingItems,
    contextKey: `${focusTopic}::${customQuery.toLowerCase()}`,
  };
}

export function buildProductLivePriceQuery(params: {
  productName: string;
  packageSize?: string;
  unitOfMeasurement?: string;
  latestPrice?: number;
}): string {
  const name = cleanLabel(params.productName, 64);
  const size = cleanLabel(params.packageSize ?? params.unitOfMeasurement ?? '', 24);
  const priceNote =
    typeof params.latestPrice === 'number' && Number.isFinite(params.latestPrice) && params.latestPrice > 0
      ? ` (user latest paid Rs ${Math.round(params.latestPrice)}/${cleanLabel(params.unitOfMeasurement ?? 'unit', 12)})`
      : '';
  return cleanLabel(
    `${name}${size ? ` ${size}` : ''} current retail price India Blinkit Zepto BigBasket${priceNote}`,
    140
  );
}

export function buildMarketTrendsPrompt(context: MarketTrendContext, todayIso: string): string {
  const categoriesSummary =
    context.topCategories.length > 0
      ? context.topCategories
          .map((c) => `${c.category} (${c.sharePct}% share, INR ${c.amount})`)
          .join('; ')
      : 'Groceries, Dairy & Bakery, Fuel & Transportation, Snacks & Beverages';

  const itemsSummary =
    context.trackedItems.length > 0
      ? context.trackedItems
          .map(
            (i) =>
              `${i.name} [${i.category}${i.changePct !== null ? `, local delta ${i.changePct > 0 ? '+' : ''}${i.changePct}%` : ''}]`
          )
          .join('; ')
      : 'Milk, Atta, Cooking Oil, Tomatoes, LPG/Fuel';

  const risingSummary =
    context.risingItems.length > 0
      ? `Items rising in user history: ${context.risingItems.join(', ')}.`
      : '';

  let topicDirective = '';
  switch (context.focusTopic) {
    case 'groceries_staples':
      topicDirective =
        'Focus specifically on latest Indian retail food, vegetable, dairy, grain/edible oil, and FMCG consumer price inflation & supply news.';
      break;
    case 'fuel_utilities':
      topicDirective =
        'Focus specifically on latest Indian petrol/diesel/CNG, domestic LPG cylinder rates, electricity tariffs, and telecom/broadband consumer pricing news.';
      break;
    case 'quick_commerce':
      topicDirective =
        'Focus specifically on latest Indian quick-commerce and e-grocery news (Blinkit, Zepto, Swiggy Instamart, BigBasket, Amazon Fresh): platform fees, handling/surge fees, discounts, and retail basket inflation.';
      break;
    case 'custom':
      topicDirective = `Focus specifically on the user query: "${context.customQuery || 'India retail consumer price inflation'}". Connect it back to Indian retail consumer prices and household budgets.`;
      break;
    case 'my_spend':
    default:
      topicDirective =
        'Tailor the latest Indian retail and consumer CPI / grocery / household price trend search directly around the user’s top spending categories and tracked essentials.';
      break;
  }

  return (
    `Today is ${todayIso}. Use Google Search to find the latest verified Indian retail & consumer price trend news, CPI food/fuel inflation updates, FMCG/quick-commerce pricing shifts, or staple commodity moves relevant to this household budget.\n\n` +
    `USER CONTEXT (privacy-safe summary, INR):\n` +
    `- Top spend categories: ${categoriesSummary}\n` +
    `- Tracked basket items: ${itemsSummary}\n` +
    (risingSummary ? `- ${risingSummary}\n` : '') +
    (context.monthlyBudget > 0
      ? `- Budget context: INR ${context.monthlySpent} spent against INR ${context.monthlyBudget} budget\n`
      : '') +
    `\nTASK:\n${topicDirective}\n\n` +
    `RULES:\n` +
    `1. Ground every trend in current Google Search results. Never invent fake news headlines, statistics, or URLs.\n` +
    `2. Tie each insight directly to what it means for the user's tracked categories/items.\n` +
    `3. Respond with a valid JSON object (no extra prose outside the JSON) matching this exact structure:\n` +
    `{\n` +
    `  "headline": "Short 6-11 word live market headline",\n` +
    `  "executiveBrief": "2-3 concise sentences summarizing current retail & consumer price trends for this user.",\n` +
    `  "trends": [\n` +
    `    {\n` +
    `      "title": "Specific commodity, retail segment, or platform trend",\n` +
    `      "category": "Matching budget category (e.g. Groceries, Fuel & Transportation, Quick Commerce)",\n` +
    `      "direction": "rising | easing | mixed | stable",\n` +
    `      "summary": "1-2 sentences citing the real price/inflation/market movement found via search.",\n` +
    `      "personalImpact": "1 short sentence explaining how this affects the user's spending or basket."\n` +
    `    }\n` +
    `  ],\n` +
    `  "actionTip": "1 concrete money-saving or timing tip based on these live market conditions."\n` +
    `}\n` +
    `Provide 3 to 4 trends in the "trends" array.`
  );
}

export function extractGroundingMetadata(groundingMetadata: unknown): {
  sources: GroundedSourceLink[];
  searchQueries: string[];
} {
  const meta = (groundingMetadata && typeof groundingMetadata === 'object'
    ? groundingMetadata
    : {}) as {
    groundingChunks?: unknown[];
    webSearchQueries?: unknown[];
  };

  const seenUrls = new Set<string>();
  const sources: GroundedSourceLink[] = [];

  if (Array.isArray(meta.groundingChunks)) {
    for (const chunk of meta.groundingChunks) {
      if (!chunk || typeof chunk !== 'object') continue;
      const web = (chunk as { web?: { uri?: unknown; title?: unknown } }).web;
      if (!web) continue;
      const safeUri = sanitizeHttpUrl(web.uri);
      if (!safeUri || seenUrls.has(safeUri)) continue;
      seenUrls.add(safeUri);
      const domain = extractHostnameLabel(safeUri);
      const rawTitle = cleanLabel(web.title, 110);
      sources.push({
        title: rawTitle || domain,
        uri: safeUri,
        domain,
      });
      if (sources.length >= 10) break;
    }
  }

  const searchQueries = Array.isArray(meta.webSearchQueries)
    ? Array.from(
        new Set(
          meta.webSearchQueries
            .map((q) => cleanLabel(q, 100))
            .filter((q) => q.length > 0)
        )
      ).slice(0, 6)
    : [];

  return { sources, searchQueries };
}

export interface GroqSearchModelSpec {
  model: string;
  mode: 'compound' | 'browser_search';
}

export function chooseGroqSearchModelCandidates(
  discoveredModelIds: string[]
): GroqSearchModelSpec[] {
  const compoundModels = [
    'groq/compound',
    'groq/compound-mini',
    'compound-beta',
    'compound-beta-mini',
  ];
  const browserSearchModels = ['openai/gpt-oss-120b', 'openai/gpt-oss-20b'];

  if (discoveredModelIds.length === 0) {
    return [
      ...compoundModels.slice(0, 2).map((model) => ({ model, mode: 'compound' as const })),
      ...browserSearchModels.map((model) => ({ model, mode: 'browser_search' as const })),
    ];
  }

  const available = new Set(discoveredModelIds);
  const chosen: GroqSearchModelSpec[] = [];

  for (const model of compoundModels) {
    if (available.has(model)) {
      chosen.push({ model, mode: 'compound' });
    }
  }
  for (const model of browserSearchModels) {
    if (available.has(model)) {
      chosen.push({ model, mode: 'browser_search' });
    }
  }

  return chosen.length > 0
    ? chosen
    : browserSearchModels.map((model) => ({ model, mode: 'browser_search' as const }));
}

export function extractGroqGroundingFromResponse(params: {
  content: string;
  executedTools?: unknown;
}): {
  groundingChunks: Array<{ web: { uri: string; title: string } }>;
  webSearchQueries: string[];
} {
  const seenUrls = new Set<string>();
  const groundingChunks: Array<{ web: { uri: string; title: string } }> = [];
  const queries = new Set<string>();

  const pushUrl = (rawUrl: unknown, rawTitle: unknown) => {
    const safe = sanitizeHttpUrl(rawUrl);
    if (!safe || seenUrls.has(safe)) return;
    seenUrls.add(safe);
    const domain = extractHostnameLabel(safe);
    const title = cleanLabel(rawTitle, 110) || domain;
    groundingChunks.push({ web: { uri: safe, title } });
  };

  if (Array.isArray(params.executedTools)) {
    for (const tool of params.executedTools) {
      if (!tool || typeof tool !== 'object') continue;
      const t = tool as Record<string, unknown>;

      if (typeof t.arguments === 'string') {
        try {
          const parsedArgs = JSON.parse(t.arguments) as { query?: unknown; q?: unknown };
          const q = cleanLabel(parsedArgs.query ?? parsedArgs.q, 100);
          if (q) queries.add(q);
        } catch {
          // Ignore non-JSON arguments
        }
      }

      const searchResults = (t.search_results as { results?: unknown } | undefined)?.results;
      if (Array.isArray(searchResults)) {
        for (const item of searchResults) {
          if (!item || typeof item !== 'object') continue;
          const r = item as { url?: unknown; link?: unknown; uri?: unknown; title?: unknown };
          pushUrl(r.url ?? r.link ?? r.uri, r.title);
        }
      }

      if (typeof t.output === 'string' && t.output.trim().startsWith('{')) {
        try {
          const parsedOut = JSON.parse(t.output) as { results?: unknown };
          if (Array.isArray(parsedOut.results)) {
            for (const item of parsedOut.results) {
              if (!item || typeof item !== 'object') continue;
              const r = item as { url?: unknown; link?: unknown; title?: unknown };
              pushUrl(r.url ?? r.link, r.title);
            }
          }
        } catch {
          // Ignore non-JSON output
        }
      }
    }
  }

  // Also extract valid markdown links [Title](https://...) from response text
  const mdLinkRegex = /\[([^\]]{2,100})\]\((https?:\/\/[^\s)]+)\)/gi;
  let match: RegExpExecArray | null;
  while ((match = mdLinkRegex.exec(params.content)) !== null) {
    pushUrl(match[2], match[1]);
    if (groundingChunks.length >= 10) break;
  }

  return {
    groundingChunks: groundingChunks.slice(0, 10),
    webSearchQueries: Array.from(queries).slice(0, 6),
  };
}

function normalizeDirection(value: unknown): TrendDirection {
  const lower = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (lower === 'rising' || lower === 'up' || lower === 'increasing') return 'rising';
  if (lower === 'easing' || lower === 'falling' || lower === 'down' || lower === 'cooling') {
    return 'easing';
  }
  if (lower === 'mixed' || lower === 'volatile') return 'mixed';
  return 'stable';
}

function tryParseJsonFromText(rawText: string): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;

  const fencedMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fencedMatch ? fencedMatch[1].trim() : trimmed;

  try {
    const parsed = JSON.parse(candidate);
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall through to brace scan
  }

  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const sliced = JSON.parse(candidate.slice(start, end + 1));
      if (sliced && typeof sliced === 'object' && !Array.isArray(sliced)) {
        return sliced as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }

  return null;
}

function stripMarkdownFormatting(line: string): string {
  return line
    .replace(/^#+\s*/, '')
    .replace(/^[-*•]\s*/, '')
    .replace(/\*\*/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

export function normalizeMarketTrendsPayload(params: {
  rawText: string;
  groundingMetadata: unknown;
  context: MarketTrendContext;
  provider?: 'groq' | 'gemini';
  model: string;
  fetchedAt?: string;
}): NormalizedMarketTrendsResponse {
  const { sources, searchQueries } = extractGroundingMetadata(params.groundingMetadata);
  const parsed = tryParseJsonFromText(params.rawText);
  const fetchedAt = params.fetchedAt ?? new Date().toISOString();
  const provider: 'groq' | 'gemini' = params.provider ?? 'gemini';

  if (parsed) {
    const headline =
      cleanLabel(parsed.headline, 120) ||
      `${MARKET_FOCUS_LABELS[params.context.focusTopic]} Market Pulse`;
    const executiveBrief = cleanLabel(parsed.executiveBrief ?? parsed.summary, 600);
    const actionTip = cleanLabel(parsed.actionTip ?? parsed.recommendation, 260);
    const rawTrends = Array.isArray(parsed.trends) ? parsed.trends : [];
    const trends: MarketTrendHighlight[] = rawTrends
      .filter(
        (t): t is Record<string, unknown> =>
          Boolean(t) && typeof t === 'object' && !Array.isArray(t)
      )
      .slice(0, 5)
      .map((t) => ({
        title: cleanLabel(t.title, 90) || 'Retail Price Update',
        category: cleanLabel(t.category, 48) || params.context.topCategories[0]?.category || 'Retail',
        direction: normalizeDirection(t.direction),
        summary: cleanLabel(t.summary, 320),
        personalImpact: cleanLabel(t.personalImpact ?? t.impact, 220),
      }))
      .filter((t) => t.summary.length > 0);

    if (executiveBrief || trends.length > 0) {
      return {
        headline,
        executiveBrief:
          executiveBrief ||
          trends
            .slice(0, 2)
            .map((t) => t.summary)
            .join(' '),
        trends,
        actionTip,
        sources,
        searchQueries,
        fetchedAt,
        focusTopic: params.context.focusTopic,
        customQuery: params.context.customQuery,
        provider,
        model: params.model,
      };
    }
  }

  // Fallback parser if grounded response is plain markdown/prose
  const lines = params.rawText
    .split('\n')
    .map(stripMarkdownFormatting)
    .filter((l) => l.length > 20);

  const fallbackBrief = lines.slice(0, 2).join(' ').slice(0, 520);
  const fallbackTrends: MarketTrendHighlight[] = lines.slice(2, 6).map((line, idx) => ({
    title: line.split(/[:.—-]/)[0]?.trim().slice(0, 72) || `Market Signal ${idx + 1}`,
    category: params.context.topCategories[idx % Math.max(1, params.context.topCategories.length)]?.category || 'Retail',
    direction: /fall|ease|cool|drop|decline|lower/i.test(line)
      ? 'easing'
      : /rise|surge|hike|increas|high|up/i.test(line)
        ? 'rising'
        : 'mixed',
    summary: line.slice(0, 300),
    personalImpact: '',
  }));

  return {
    headline: `${MARKET_FOCUS_LABELS[params.context.focusTopic]} Market Pulse`,
    executiveBrief:
      fallbackBrief ||
      cleanLabel(params.rawText, 500) ||
      'Live retail price briefing retrieved.',
    trends: fallbackTrends,
    actionTip: '',
    sources,
    searchQueries,
    fetchedAt,
    focusTopic: params.context.focusTopic,
    customQuery: params.context.customQuery,
    provider,
    model: params.model,
  };
}
