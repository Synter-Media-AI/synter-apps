/**
 * Server-side data layer for Campaign Pulse.
 *
 * Everything in this file runs on the server only. The Synter API key is a
 * secret: it is read from process.env.SYNTER_API_KEY here and never shipped
 * to the browser. Do not import this module from a client component.
 */
import { Synter } from '@synterai/sdk-js';

export interface CampaignRow {
  id: string;
  name: string;
  platform: string;
  status: string;
  impressions: number | null;
  clicks: number | null;
  spend: number | null;
  conversions: number | null;
}

export interface DailySpendPoint {
  date: string;
  spend: number;
}

export interface PulseData {
  configured: boolean;
  campaigns: CampaignRow[];
  dailySpend: DailySpendPoint[];
  totals: { spend: number; clicks: number; impressions: number; conversions: number };
  errors: string[];
}

const EMPTY: PulseData = {
  configured: false,
  campaigns: [],
  dailySpend: [],
  totals: { spend: 0, clicks: 0, impressions: 0, conversions: 0 },
  errors: [],
};

/** Pull a numeric value out of an untyped API row, trying several field names. */
function num(row: Record<string, unknown>, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string' && value.trim() !== '' && Number.isFinite(Number(value))) {
      return Number(value);
    }
  }
  return null;
}

/** Pull a string value out of an untyped API row, trying several field names. */
function str(row: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
    if (typeof value === 'number') return String(value);
  }
  return null;
}

/**
 * The SDK returns Promise<Record<string, unknown>> (payload shapes vary by
 * backend script), so find the first plausible array of row objects: the
 * payload itself, a well-known top-level key, or one level of nesting.
 */
function rows(payload: unknown): Record<string, unknown>[] {
  const candidates = ['campaigns', 'results', 'rows', 'data', 'items', 'performance', 'daily_spend'];
  const asRows = (value: unknown): Record<string, unknown>[] | null =>
    Array.isArray(value) && value.every((item) => item !== null && typeof item === 'object')
      ? (value as Record<string, unknown>[])
      : null;

  const direct = asRows(payload);
  if (direct) return direct;
  if (payload === null || typeof payload !== 'object') return [];

  const record = payload as Record<string, unknown>;
  for (const key of candidates) {
    const found = asRows(record[key]);
    if (found) return found;
  }
  // One more level (e.g. { result: { campaigns: [...] } }).
  for (const value of Object.values(record)) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      const inner = value as Record<string, unknown>;
      for (const key of candidates) {
        const found = asRows(inner[key]);
        if (found) return found;
      }
    }
  }
  return [];
}

function toCampaignRow(raw: Record<string, unknown>): CampaignRow {
  return {
    id: str(raw, 'campaign_id', 'id') ?? 'unknown',
    name: str(raw, 'campaign_name', 'name', 'campaign') ?? '(unnamed campaign)',
    platform: str(raw, 'platform') ?? 'google',
    status: str(raw, 'status', 'campaign_status') ?? 'UNKNOWN',
    impressions: num(raw, 'impressions'),
    clicks: num(raw, 'clicks'),
    spend: num(raw, 'spend', 'cost', 'cost_usd', 'spend_usd'),
    conversions: num(raw, 'conversions'),
  };
}

function toDailySpendPoint(raw: Record<string, unknown>): DailySpendPoint | null {
  const date = str(raw, 'date', 'day', 'segments_date');
  const spend = num(raw, 'spend', 'cost', 'total_spend', 'spend_usd');
  if (date === null || spend === null) return null;
  return { date, spend };
}

/**
 * Fetch everything the dashboard needs in one server-side pass:
 * enabled campaigns, last-7-days performance, and the daily spend series.
 * Partial failures degrade gracefully instead of blanking the page.
 */
export async function getPulseData(): Promise<PulseData> {
  const apiKey = process.env.SYNTER_API_KEY;
  if (!apiKey) return EMPTY;

  const synter = new Synter(apiKey);
  const [campaignsResult, performanceResult, spendResult] = await Promise.allSettled([
    synter.campaigns.list({ status: 'ENABLED' }),
    synter.analytics.getPerformance({ date_range: 'LAST_7_DAYS' }),
    synter.analytics.getDailySpend({ days: 7 }),
  ]);

  const errors: string[] = [];
  const reason = (result: PromiseRejectedResult, label: string) => {
    const message = result.reason instanceof Error ? result.reason.message : String(result.reason);
    errors.push(`${label}: ${message}`);
  };

  const campaignRows =
    campaignsResult.status === 'fulfilled' ? rows(campaignsResult.value).map(toCampaignRow) : [];
  if (campaignsResult.status === 'rejected') reason(campaignsResult, 'campaigns.list');

  // Merge 7-day performance metrics onto the campaign rows by id, falling
  // back to name matching when the backend keys rows differently.
  if (performanceResult.status === 'fulfilled') {
    const perfRows = rows(performanceResult.value);
    for (const perf of perfRows) {
      const perfId = str(perf, 'campaign_id', 'id');
      const perfName = str(perf, 'campaign_name', 'name', 'campaign');
      const target = campaignRows.find(
        (row) => (perfId !== null && row.id === perfId) || (perfName !== null && row.name === perfName),
      );
      const metrics = toCampaignRow(perf);
      if (target) {
        target.impressions = target.impressions ?? metrics.impressions;
        target.clicks = target.clicks ?? metrics.clicks;
        target.spend = target.spend ?? metrics.spend;
        target.conversions = target.conversions ?? metrics.conversions;
      } else if (campaignRows.length === 0) {
        campaignRows.push(metrics);
      }
    }
  } else {
    reason(performanceResult, 'analytics.getPerformance');
  }

  const dailySpend =
    spendResult.status === 'fulfilled'
      ? rows(spendResult.value)
          .map(toDailySpendPoint)
          .filter((point): point is DailySpendPoint => point !== null)
          .sort((a, b) => a.date.localeCompare(b.date))
      : [];
  if (spendResult.status === 'rejected') reason(spendResult, 'analytics.getDailySpend');

  const totals = campaignRows.reduce(
    (acc, row) => ({
      spend: acc.spend + (row.spend ?? 0),
      clicks: acc.clicks + (row.clicks ?? 0),
      impressions: acc.impressions + (row.impressions ?? 0),
      conversions: acc.conversions + (row.conversions ?? 0),
    }),
    { spend: 0, clicks: 0, impressions: 0, conversions: 0 },
  );

  return { configured: true, campaigns: campaignRows, dailySpend, totals, errors };
}
