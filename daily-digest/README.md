# Daily Digest

A small Python script that prints a terminal digest of your ad performance using the [Synter Python SDK](https://pypi.org/project/synter/): totals, a daily spend bar chart, and a per-campaign table sorted by spend, for the last 7 (or 30) days.

```
Synter daily digest - last 7 days
==============================================
Spend:       $4,812.55
Impressions: 912,304
Clicks:      18,441
Conversions: 312

Daily spend
----------------------------------------------
2026-07-13      $633.10  ##################
...
```

## Setup

```bash
python3 -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
export SYNTER_API_KEY=syn_...   # from https://syntermedia.ai/developer
```

## Run

```bash
python digest.py           # formatted digest, last 7 days
python digest.py --days 30 # last 30 days
python digest.py --json    # raw JSON for piping into jq or another tool
```

If `SYNTER_API_KEY` is missing, the script prints a clear setup message and exits nonzero, so a misconfigured cron job fails loudly instead of silently.

## Run it every morning (cron)

```cron
# Every weekday at 7:30 AM, append the digest to a log
30 7 * * 1-5 cd /path/to/synter-apps/daily-digest && SYNTER_API_KEY=syn_... ./.venv/bin/python digest.py >> digest.log 2>&1
```

Prefer loading the key from a secrets manager or an environment file readable only by your user; avoid committing it anywhere.

## What it calls

```python
from synter import Synter

with Synter(api_key=api_key) as client:
    performance = client.analytics.get_performance(date_range="LAST_7_DAYS")
    daily_spend = client.analytics.get_daily_spend(days=7)
```

Payload shapes vary by backend script, so the script normalizes rows defensively before printing. Requires Python 3.9+.
