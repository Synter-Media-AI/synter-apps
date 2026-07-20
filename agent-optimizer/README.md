# Agent Optimizer

A single, heavily commented TypeScript script that teaches the Synter safety contract for agents that touch live ad money: **confirm, don't assume**.

AI agents fail at advertising in one specific way: they act on a stale or hallucinated entity ID and change the wrong campaign. Synter's answer, in the hosted MCP server and in this example, is a two-part pattern:

1. **Dry run by default.** The script analyzes, ranks, and prints its full plan, but writes nothing unless you pass an explicit `--apply` flag.
2. **Target readback.** Immediately before the write, it re-fetches the target campaign by ID and confirms the platform-resolved name matches the name it scored. A mismatch aborts. This mirrors the `target_readback` and `expected_names` guard on the hosted MCP `execute` tool.

## What it does

```
list enabled campaigns
  -> pull 30-day performance via the execute() escape hatch
  -> compute CPA per campaign (with minimum-volume guardrails)
  -> pick the worst CPA, prepare a 20 percent budget cut
  -> readback: confirm the target ID still resolves to the expected name
  -> apply the change only with --apply
```

It also demonstrates `synter.execute(scriptName, args, platform)`, the SDK escape hatch that runs any of the 140+ backend scripts by name (`pull_google_ads_performance` here) when no typed wrapper exists yet.

## Run it

```bash
npm install
export SYNTER_API_KEY=syn_...        # from https://syntermedia.ai/developer

npx tsx agent-optimizer.ts           # dry run: prints the plan, writes nothing
npx tsx agent-optimizer.ts --apply   # executes the budget change after readback
```

Typecheck without running:

```bash
npm run typecheck
```

## Design choices worth stealing

- **Minimum-data guardrails.** Campaigns with fewer than 3 conversions or under $50 spend in the window are never judged on CPA.
- **One write per run.** Every change is easy to attribute and revert. The budget destination is a recommendation for a human (or the next run), not a second silent mutation.
- **Refuse to guess.** If the platform does not report a current daily budget for the target, the script declines to invent one and exits cleanly.

This example scores Google Ads campaigns end to end. The same pattern applies to every platform Synter can write to.
