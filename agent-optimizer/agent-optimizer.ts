/**
 * agent-optimizer.ts
 *
 * An agent-native example of the Synter safety contract: confirm, don't assume.
 *
 * AI agents that touch live ad budgets fail in a very specific way: they act
 * on a stale or hallucinated entity ID and change the wrong thing. Synter's
 * answer, in both the hosted MCP server and the SDKs, is a two-part pattern:
 *
 *   1. DRY RUN BY DEFAULT. Analysis and the proposed mutation are printed,
 *      but nothing is written unless the caller passes an explicit --apply.
 *   2. TARGET READBACK. Before any write, re-fetch the target entity by ID
 *      from the platform and compare its resolved, human-readable name
 *      against the name you expect (the MCP `execute` tool calls these
 *      `target_readback` and `expected_names`). A mismatch aborts the write.
 *
 * What this script does:
 *
 *   list enabled campaigns
 *     -> pull 30-day performance (via the `execute()` escape hatch)
 *     -> compute CPA per campaign and pick the worst qualified one
 *     -> prepare a budget-cut recommendation (shift spend toward the best CPA)
 *     -> READBACK: confirm the target ID still resolves to the expected name
 *     -> apply the budget change ONLY when --apply was passed
 *
 * Run it:
 *
 *   export SYNTER_API_KEY=syn_...        # from https://syntermedia.ai/developer
 *   npx tsx agent-optimizer.ts           # dry run: prints the plan, writes nothing
 *   npx tsx agent-optimizer.ts --apply   # executes the budget change after readback
 */
import { Synter, SynterError } from '@synterai/sdk-js';

// ---------------------------------------------------------------------------
// Tunables. Deliberately conservative: an optimizer that acts on two data
// points is not an optimizer, it is a random number generator with API access.
// ---------------------------------------------------------------------------
const LOOKBACK_DAYS = 30;
const MIN_CONVERSIONS = 3; // do not judge CPA on fewer conversions than this
const MIN_SPEND_USD = 50; // ignore campaigns that barely spent
const BUDGET_CUT_PERCENT = 20; // how much daily budget to move off the worst CPA
const MIN_DAILY_BUDGET_USD = 1;

interface CampaignPerf {
  id: string;
  name: string;
  status: string;
  spend: number;
  conversions: number;
  cpa: number;
  dailyBudget: number | null;
}

// ---------------------------------------------------------------------------
// Payload helpers. SDK methods return Promise<Record<string, unknown>>
// (payload shapes vary by backend script), so extract rows defensively.
// ---------------------------------------------------------------------------
function rows(payload: unknown): Record<string, unknown>[] {
  const keys = ['campaigns', 'results', 'rows', 'data', 'items', 'performance'];
  const asRows = (value: unknown): Record<string, unknown>[] | null =>
    Array.isArray(value) && value.every((item) => item !== null && typeof item === 'object')
      ? (value as Record<string, unknown>[])
      : null;

  const direct = asRows(payload);
  if (direct) return direct;
  if (payload === null || typeof payload !== 'object') return [];
  const record = payload as Record<string, unknown>;
  for (const key of keys) {
    const found = asRows(record[key]);
    if (found) return found;
  }
  for (const value of Object.values(record)) {
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      for (const key of keys) {
        const found = asRows((value as Record<string, unknown>)[key]);
        if (found) return found;
      }
    }
  }
  return [];
}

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

function str(row: Record<string, unknown>, ...keys: string[]): string | null {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === 'string' && value.trim() !== '') return value;
    if (typeof value === 'number') return String(value);
  }
  return null;
}

const usd = (value: number) => `$${value.toFixed(2)}`;

async function main(): Promise<number> {
  const apply = process.argv.includes('--apply');
  const apiKey = process.env.SYNTER_API_KEY;
  if (!apiKey) {
    console.error('SYNTER_API_KEY is not set. Get a key at https://syntermedia.ai/developer');
    return 1;
  }
  const synter = new Synter(apiKey);

  // -------------------------------------------------------------------------
  // Step 1: list enabled campaigns. This is our source of truth for what
  // exists right now: IDs, resolved names, and current budgets.
  // -------------------------------------------------------------------------
  console.log('Step 1: listing enabled campaigns...');
  const campaignPayload = await synter.campaigns.list({ status: 'ENABLED' });
  const campaignRows = rows(campaignPayload);
  if (campaignRows.length === 0) {
    console.log('No enabled campaigns found. Nothing to optimize.');
    return 0;
  }
  console.log(`  found ${campaignRows.length} enabled campaign(s)`);

  // -------------------------------------------------------------------------
  // Step 2: pull 30-day performance.
  //
  // This uses the SDK's universal escape hatch, `execute()`, which runs any
  // of the 140+ backend scripts by name (`pull_google_ads_performance` here).
  // The typed equivalent is:
  //
  //   synter.analytics.getPerformance({ date_range: 'LAST_30_DAYS' })
  //
  // Reach for `execute()` when you need a script that has no typed wrapper
  // yet; prefer the typed methods when one exists.
  // -------------------------------------------------------------------------
  console.log(`Step 2: pulling ${LOOKBACK_DAYS}-day performance via execute()...`);
  const perfPayload = await synter.execute(
    'pull_google_ads_performance',
    { days: LOOKBACK_DAYS },
    'google',
  );
  const perfRows = rows(perfPayload);
  console.log(`  got ${perfRows.length} performance row(s)`);

  // -------------------------------------------------------------------------
  // Step 3: compute CPA per campaign and rank. Join performance onto the
  // campaign list by ID (falling back to name), and only judge campaigns
  // with enough volume to mean anything.
  // -------------------------------------------------------------------------
  console.log('Step 3: computing CPA per campaign...');
  const scored: CampaignPerf[] = [];
  for (const campaign of campaignRows) {
    const id = str(campaign, 'campaign_id', 'id');
    const name = str(campaign, 'campaign_name', 'name');
    if (id === null || name === null) continue;

    const perf = perfRows.find(
      (row) => str(row, 'campaign_id', 'id') === id || str(row, 'campaign_name', 'name') === name,
    );
    const source = perf ?? campaign;
    const spend = num(source, 'spend', 'cost', 'cost_usd') ?? 0;
    const conversions = num(source, 'conversions') ?? 0;
    if (conversions < MIN_CONVERSIONS || spend < MIN_SPEND_USD) continue;

    scored.push({
      id,
      name,
      status: str(campaign, 'status') ?? 'ENABLED',
      spend,
      conversions,
      cpa: spend / conversions,
      dailyBudget: num(campaign, 'daily_budget', 'budget', 'daily_budget_usd'),
    });
  }

  if (scored.length < 2) {
    console.log(
      `Fewer than 2 campaigns cleared the volume bar (>= ${MIN_CONVERSIONS} conversions and ` +
        `>= ${usd(MIN_SPEND_USD)} spend in ${LOOKBACK_DAYS} days). Not enough signal to shift budget.`,
    );
    return 0;
  }

  scored.sort((a, b) => b.cpa - a.cpa);
  const worst = scored[0];
  const best = scored[scored.length - 1];
  for (const row of scored) {
    console.log(
      `  ${row.name} [${row.id}]: ${usd(row.spend)} spend, ${row.conversions} conv, CPA ${usd(row.cpa)}`,
    );
  }

  // -------------------------------------------------------------------------
  // Step 4: prepare the recommendation. One conservative, reversible write:
  // cut the worst campaign's daily budget by a fixed percentage, and tell
  // the human where that budget should go instead.
  // -------------------------------------------------------------------------
  if (worst.dailyBudget === null) {
    console.log(
      `Worst CPA campaign "${worst.name}" did not report a daily budget; refusing to guess one. ` +
        'No write will be prepared.',
    );
    return 0;
  }
  const newBudget = Math.max(
    MIN_DAILY_BUDGET_USD,
    Math.round(worst.dailyBudget * (1 - BUDGET_CUT_PERCENT / 100) * 100) / 100,
  );
  const freed = worst.dailyBudget - newBudget;

  console.log('\nRecommendation');
  console.log('--------------');
  console.log(`  Worst CPA:  "${worst.name}" [${worst.id}] at ${usd(worst.cpa)}/conversion`);
  console.log(`  Best CPA:   "${best.name}" [${best.id}] at ${usd(best.cpa)}/conversion`);
  console.log(
    `  Action:     cut "${worst.name}" daily budget ${usd(worst.dailyBudget)} -> ${usd(newBudget)} ` +
      `(-${BUDGET_CUT_PERCENT}%)`,
  );
  console.log(`  Freed:      ${usd(freed)}/day, recommended destination: "${best.name}"`);

  // -------------------------------------------------------------------------
  // Step 5: TARGET READBACK. Never trust an ID you computed a while ago.
  // Re-fetch the campaign list and confirm the target ID still resolves to
  // the exact name we scored. This is the same guard the hosted MCP server
  // enforces on its `execute` tool via `target_readback` + `expected_names`:
  // the write only proceeds if the platform's resolved entity names match
  // what the caller says it is targeting.
  // -------------------------------------------------------------------------
  console.log('\nStep 5: readback check (confirm, do not assume)...');
  const readbackPayload = await synter.campaigns.list({ status: 'ENABLED' });
  const readback = rows(readbackPayload).find((row) => str(row, 'campaign_id', 'id') === worst.id);
  const resolvedName = readback === undefined ? null : str(readback, 'campaign_name', 'name');

  if (resolvedName === null) {
    console.error(
      `ABORT: campaign id ${worst.id} no longer resolves to an enabled campaign. ` +
        'The account changed underneath us; re-run the analysis.',
    );
    return 1;
  }
  if (resolvedName !== worst.name) {
    console.error(
      `ABORT: readback mismatch. Expected id ${worst.id} to resolve to "${worst.name}" ` +
        `but the platform says "${resolvedName}". Refusing to write to an entity we cannot confirm.`,
    );
    return 1;
  }
  console.log(`  readback OK: id ${worst.id} resolves to "${resolvedName}" (matches expected name)`);

  // -------------------------------------------------------------------------
  // Step 6: apply, but only with explicit consent. Dry run is the default.
  // -------------------------------------------------------------------------
  if (!apply) {
    console.log('\nDRY RUN: no changes made. Re-run with --apply to execute the budget change:');
    console.log('  npx tsx agent-optimizer.ts --apply');
    return 0;
  }

  console.log('\nStep 6: applying budget change...');
  const result = await synter.campaigns.updateBudget({
    campaign_id: worst.id,
    platform: 'google', // this example scores Google Ads campaigns end to end
    daily_budget: newBudget,
  });
  console.log(`  done: "${worst.name}" daily budget is now ${usd(newBudget)}`);
  console.log(`  api response: ${JSON.stringify(result)}`);
  console.log(
    `\nNext: consider raising "${best.name}" by ${usd(freed)}/day. This script deliberately ` +
      'makes one write per run so every change is easy to attribute and revert.',
  );
  return 0;
}

main()
  .then((code) => process.exit(code))
  .catch((error: unknown) => {
    if (error instanceof SynterError) {
      console.error(`Synter API error (${error.status}${error.code ? `, ${error.code}` : ''}): ${error.message}`);
    } else {
      console.error(error);
    }
    process.exit(1);
  });
