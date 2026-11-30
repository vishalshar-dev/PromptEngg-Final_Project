import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMarketTrendContext,
  buildMarketTrendsPrompt,
  extractGroundingMetadata,
  normalizeMarketTrendsPayload,
  sanitizeHttpUrl,
  sanitizeMarketContextInput,
} from './marketTrendsEngine';
import type { CartItem, PriceObservation, Transaction } from '../types/models';

const NOW = new Date('2026-11-30T10:00:00Z');

const SAMPLE_TRANSACTIONS: Transaction[] = [
  {
    id: 'tx-1',
    name: 'Blinkit Morning Basket',
    amount: 1450,
    category: 'Groceries',
    timestamp: '2026-11-28T09:00:00Z',
    status: 'completed',
  },
  {
    id: 'tx-2',
    name: 'HPCL Fuel',
    amount: 900,
    category: 'Fuel & Transportation',
    timestamp: '2026-11-24T14:00:00Z',
    status: 'completed',
  },
  {
    id: 'tx-3',
    name: 'Amul Milk & Bread',
    amount: 320,
    category: 'Dairy & Bakery',
    timestamp: '2026-11-27T08:00:00Z',
    status: 'completed',
  },
  {
    id: 'tx-cancelled',
    name: 'Cancelled Order',
    amount: 5000,
    category: 'Electronics',
    timestamp: '2026-11-29T10:00:00Z',
    status: 'cancelled',
  },
];

const SAMPLE_ITEMS: CartItem[] = [
  {
    id: 'item-1',
    name: 'Amul Taaza Toned Milk',
    price: 54,
    category: 'Dairy & Bakery',
    unit: '1 L',
    quantity: 0,
  },
  {
    id: 'item-2',
    name: 'Fortune Sunflower Oil',
    price: 155,
    category: 'Groceries',
    unit: '1 L',
    quantity: 0,
  },
];

const SAMPLE_OBSERVATIONS: PriceObservation[] = [
  {
    id: 'obs-1',
    productId: 'item-1',
    productName: 'Amul Taaza Toned Milk',
    category: 'Dairy & Bakery',
    quantity: 1,
    packageSize: '1 L',
    unitOfMeasurement: 'L',
    totalPrice: 52,
    normalizedQuantity: 1,
    unitPrice: 52,
    purchaseDate: '2026-10-10',
    purchaseSource: 'manual_entry',
    entryKind: 'actual_purchase',
    status: 'active',
  },
  {
    id: 'obs-2',
    productId: 'item-1',
    productName: 'Amul Taaza Toned Milk',
    category: 'Dairy & Bakery',
    quantity: 1,
    packageSize: '1 L',
    unitOfMeasurement: 'L',
    totalPrice: 58,
    normalizedQuantity: 1,
    unitPrice: 58,
    purchaseDate: '2026-11-26',
    purchaseSource: 'manual_entry',
    entryKind: 'actual_purchase',
    status: 'active',
  },
];

test('buildMarketTrendContext ranks categories excluding cancelled tx and identifies rising tracked items', () => {
  const ctx = buildMarketTrendContext({
    transactions: SAMPLE_TRANSACTIONS,
    items: SAMPLE_ITEMS,
    priceObservations: SAMPLE_OBSERVATIONS,
    totalBudget: 12000,
    focusTopic: 'my_spend',
    now: NOW,
  });

  assert.equal(ctx.monthlySpent, 2670);
  assert.equal(ctx.topCategories[0].category, 'Groceries');
  assert.equal(ctx.topCategories[1].category, 'Fuel & Transportation');
  assert.equal(ctx.topCategories.some((c) => c.category === 'Electronics'), false);
  assert.ok(ctx.risingItems.includes('Amul Taaza Toned Milk'));
});

test('sanitizeHttpUrl strictly permits http and https schemes only', () => {
  assert.equal(
    sanitizeHttpUrl('https://economictimes.indiatimes.com/news/economy'),
    'https://economictimes.indiatimes.com/news/economy'
  );
  assert.equal(sanitizeHttpUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeHttpUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeHttpUrl('not a url'), null);
});

test('extractGroundingMetadata deduplicates valid sources, drops unsafe URLs, and extracts search queries', () => {
  const extracted = extractGroundingMetadata({
    webSearchQueries: ['India food inflation November 2026', 'India food inflation November 2026', 'Blinkit platform fee news'],
    groundingChunks: [
      { web: { uri: 'https://www.livemint.com/market/food-inflation', title: 'LiveMint Food CPI' } },
      { web: { uri: 'https://www.livemint.com/market/food-inflation', title: 'Duplicate' } },
      { web: { uri: 'javascript:alert(1)', title: 'Bad Link' } },
      { web: { uri: 'https://pib.gov.in/PressReleasePage.aspx?PRID=123', title: '' } },
    ],
  });

  assert.equal(extracted.sources.length, 2);
  assert.equal(extracted.sources[0].domain, 'livemint.com');
  assert.equal(extracted.sources[1].title, 'pib.gov.in');
  assert.deepEqual(extracted.searchQueries, [
    'India food inflation November 2026',
    'Blinkit platform fee news',
  ]);
});

test('normalizeMarketTrendsPayload parses fenced JSON cleanly and attaches verified sources', () => {
  const ctx = sanitizeMarketContextInput({
    focusTopic: 'quick_commerce',
    topCategories: [{ category: 'Groceries', amount: 2400, sharePct: 48 }],
  });

  const normalized = normalizeMarketTrendsPayload({
    rawText:
      '```json\n' +
      JSON.stringify({
        headline: 'Quick-Commerce Handling Fees Edge Up Ahead of Winter',
        executiveBrief: 'Major 10-minute delivery apps adjusted small-cart and handling charges while vegetable prices eased.',
        trends: [
          {
            title: 'Platform & Handling Fees',
            category: 'Quick Commerce',
            direction: 'rising',
            summary: 'Handling fees rose by Rs 2-4 per checkout across metro zones.',
            personalImpact: 'Batching orders above free-delivery thresholds saves fees on your Groceries spend.',
          },
          {
            title: 'Fresh Tomato Supply',
            category: 'Fruits & Vegetables',
            direction: 'easing',
            summary: 'Wholesale mandi arrivals improved, softening retail tomato rates.',
            personalImpact: 'Lower produce basket cost this week.',
          },
        ],
        actionTip: 'Consolidate small top-ups into one weekly basket to avoid repeated handling fees.',
      }) +
      '\n```',
    groundingMetadata: {
      webSearchQueries: ['quick commerce handling fee India news'],
      groundingChunks: [
        { web: { uri: 'https://www.moneycontrol.com/news/business', title: 'Moneycontrol Quick Commerce' } },
      ],
    },
    context: ctx,
    model: 'gemini-4-hydrogen',
    fetchedAt: '2026-11-30T10:00:00.000Z',
  });

  assert.equal(normalized.headline, 'Quick-Commerce Handling Fees Edge Up Ahead of Winter');
  assert.equal(normalized.trends.length, 2);
  assert.equal(normalized.trends[0].direction, 'rising');
  assert.equal(normalized.trends[1].direction, 'easing');
  assert.equal(normalized.sources.length, 1);
  assert.equal(normalized.sources[0].domain, 'moneycontrol.com');
  assert.equal(normalized.searchQueries[0], 'quick commerce handling fee India news');
});

test('normalizeMarketTrendsPayload falls back gracefully when grounded model returns prose markdown', () => {
  const ctx = sanitizeMarketContextInput({ focusTopic: 'custom', customQuery: 'edible oil price India' });
  const prompt = buildMarketTrendsPrompt(ctx, '2026-11-30');
  assert.ok(prompt.includes('edible oil price India'));

  const normalized = normalizeMarketTrendsPayload({
    rawText:
      'Edible oil retail prices across India climbed modestly following import duty adjustments this month.\n\n' +
      '- Sunflower and palm oil packs saw a 4-6% uptick in urban supermarkets and quick-commerce apps.\n' +
      '- Dairy prices remained mostly steady across major cooperatives while seasonal vegetables cooled.',
    groundingMetadata: {
      webSearchQueries: ['edible oil price India'],
      groundingChunks: [
        { web: { uri: 'https://www.business-standard.com/economy', title: 'Business Standard' } },
      ],
    },
    context: ctx,
    model: 'gemini-4-hydrogen',
  });

  assert.ok(normalized.executiveBrief.includes('Edible oil retail prices'));
  assert.equal(normalized.sources.length, 1);
  assert.ok(normalized.trends.length >= 1);
});

test('chooseGroqSearchModelCandidates prioritizes compound models when present and falls back to gpt-oss browser_search', async () => {
  const { chooseGroqSearchModelCandidates } = await import('./marketTrendsEngine');
  const withCompound = chooseGroqSearchModelCandidates([
    'llama-3.3-70b-versatile',
    'groq/compound-mini',
    'openai/gpt-oss-120b',
  ]);
  assert.deepEqual(withCompound[0], { model: 'groq/compound-mini', mode: 'compound' });
  assert.deepEqual(withCompound[1], { model: 'openai/gpt-oss-120b', mode: 'browser_search' });

  const onlyOss = chooseGroqSearchModelCandidates(['llama-3.3-70b-versatile', 'openai/gpt-oss-20b']);
  assert.deepEqual(onlyOss, [{ model: 'openai/gpt-oss-20b', mode: 'browser_search' }]);
});

test('extractGroqGroundingFromResponse safely extracts executed_tools results and filters unsafe URLs', async () => {
  const { extractGroqGroundingFromResponse, normalizeMarketTrendsPayload, sanitizeMarketContextInput } =
    await import('./marketTrendsEngine');

  const extracted = extractGroqGroundingFromResponse({
    content: 'Check [Economic Times Retail](https://economictimes.indiatimes.com/industry) and [Bad](javascript:alert(1)).',
    executedTools: [
      {
        type: 'search',
        arguments: JSON.stringify({ query: 'India food CPI November 2026' }),
        search_results: {
          results: [
            { url: 'https://www.livemint.com/news/india-cpi', title: 'LiveMint CPI Report' },
            { url: 'javascript:evil()', title: 'Blocked' },
          ],
        },
      },
    ],
  });

  assert.equal(extracted.groundingChunks.length, 2);
  assert.equal(extracted.groundingChunks[0].web.uri, 'https://www.livemint.com/news/india-cpi');
  assert.equal(extracted.groundingChunks[1].web.uri, 'https://economictimes.indiatimes.com/industry');
  assert.deepEqual(extracted.webSearchQueries, ['India food CPI November 2026']);

  const ctx = sanitizeMarketContextInput({ focusTopic: 'my_spend' });
  const normalized = normalizeMarketTrendsPayload({
    rawText: JSON.stringify({
      headline: 'Groceries Steady',
      executiveBrief: 'Retail grocery inflation remained contained this week【5†L21-L25】.',
      trends: [],
    }),
    groundingMetadata: extracted,
    context: ctx,
    provider: 'groq',
    model: 'groq/compound',
  });
  assert.equal(normalized.provider, 'groq');
  assert.equal(normalized.executiveBrief, 'Retail grocery inflation remained contained this week.');
  assert.equal(normalized.sources.length, 2);
});

test('buildProductLivePriceQuery formats clean bounded query with package size and user paid baseline', async () => {
  const { buildProductLivePriceQuery } = await import('./marketTrendsEngine');
  const q = buildProductLivePriceQuery({
    productName: 'Amul Taaza Toned Milk',
    packageSize: '1 L',
    unitOfMeasurement: 'L',
    latestPrice: 58,
  });
  assert.ok(q.includes('Amul Taaza Toned Milk 1 L'));
  assert.ok(q.includes('Blinkit Zepto BigBasket'));
  assert.ok(q.includes('Rs 58/L'));
  assert.ok(q.length <= 140);
});
