#!/usr/bin/env python3
"""Daily ad spend digest, powered by the Synter Python SDK.

Pulls last-7-days campaign performance and the daily spend series from the
Synter API and prints a tidy terminal digest. Pass --json for raw
machine-readable output instead.

Usage:
    export SYNTER_API_KEY=syn_...   # from https://syntermedia.ai/developer
    python digest.py
    python digest.py --days 14
    python digest.py --json
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from typing import Any, Optional

from synter import Synter, SynterError

DATE_RANGES = {7: "LAST_7_DAYS", 30: "LAST_30_DAYS"}


def _rows(payload: Any) -> list[dict[str, Any]]:
    """Find the first plausible list of row dicts in an untyped payload.

    The SDK intentionally returns untyped payloads (shapes vary by backend
    script), so look at the payload itself, well-known top-level keys, and
    one level of nesting.
    """
    keys = ("campaigns", "results", "rows", "data", "items", "performance", "daily_spend")

    def as_rows(value: Any) -> Optional[list[dict[str, Any]]]:
        if isinstance(value, list) and all(isinstance(item, dict) for item in value):
            return value
        return None

    direct = as_rows(payload)
    if direct is not None:
        return direct
    if not isinstance(payload, dict):
        return []
    for key in keys:
        found = as_rows(payload.get(key))
        if found is not None:
            return found
    for value in payload.values():
        if isinstance(value, dict):
            for key in keys:
                found = as_rows(value.get(key))
                if found is not None:
                    return found
    return []


def _num(row: dict[str, Any], *keys: str) -> Optional[float]:
    for key in keys:
        value = row.get(key)
        if isinstance(value, (int, float)):
            return float(value)
        if isinstance(value, str):
            try:
                return float(value)
            except ValueError:
                continue
    return None


def _text(row: dict[str, Any], *keys: str) -> Optional[str]:
    for key in keys:
        value = row.get(key)
        if isinstance(value, str) and value.strip():
            return value
        if isinstance(value, (int, float)):
            return str(value)
    return None


def fetch_digest(client: Synter, days: int) -> dict[str, Any]:
    """Pull performance rows and the daily spend series for the window."""
    date_range = DATE_RANGES.get(days, "LAST_7_DAYS")
    performance = client.analytics.get_performance(date_range=date_range)
    daily_spend = client.analytics.get_daily_spend(days=days)

    campaigns = []
    for raw in _rows(performance):
        spend = _num(raw, "spend", "cost", "cost_usd", "spend_usd")
        conversions = _num(raw, "conversions")
        campaigns.append(
            {
                "name": _text(raw, "campaign_name", "name", "campaign") or "(unnamed campaign)",
                "platform": _text(raw, "platform") or "google",
                "impressions": _num(raw, "impressions"),
                "clicks": _num(raw, "clicks"),
                "spend": spend,
                "conversions": conversions,
                "cpa": (spend / conversions) if spend is not None and conversions else None,
            }
        )

    series = []
    for raw in _rows(daily_spend):
        date = _text(raw, "date", "day", "segments_date")
        spend = _num(raw, "spend", "cost", "total_spend", "spend_usd")
        if date is not None and spend is not None:
            series.append({"date": date, "spend": spend})
    series.sort(key=lambda point: point["date"])

    return {
        "window_days": days,
        "campaigns": campaigns,
        "daily_spend": series,
        "totals": {
            "spend": sum(c["spend"] or 0.0 for c in campaigns),
            "clicks": sum(c["clicks"] or 0.0 for c in campaigns),
            "impressions": sum(c["impressions"] or 0.0 for c in campaigns),
            "conversions": sum(c["conversions"] or 0.0 for c in campaigns),
        },
    }


def _fmt_usd(value: Optional[float]) -> str:
    return "-" if value is None else f"${value:,.2f}"


def _fmt_int(value: Optional[float]) -> str:
    return "-" if value is None else f"{int(value):,}"


def _spend_bar(spend: float, max_spend: float, width: int = 30) -> str:
    if max_spend <= 0:
        return ""
    return "#" * max(1, round(width * spend / max_spend))


def print_digest(digest: dict[str, Any]) -> None:
    totals = digest["totals"]
    days = digest["window_days"]

    print(f"Synter daily digest - last {days} days")
    print("=" * 46)
    print(f"Spend:       {_fmt_usd(totals['spend'])}")
    print(f"Impressions: {_fmt_int(totals['impressions'])}")
    print(f"Clicks:      {_fmt_int(totals['clicks'])}")
    print(f"Conversions: {_fmt_int(totals['conversions'])}")

    series = digest["daily_spend"]
    if series:
        print()
        print("Daily spend")
        print("-" * 46)
        max_spend = max(point["spend"] for point in series)
        for point in series:
            bar = _spend_bar(point["spend"], max_spend)
            print(f"{point['date']:<12} {_fmt_usd(point['spend']):>12}  {bar}")

    campaigns = digest["campaigns"]
    print()
    print("Campaigns")
    print("-" * 46)
    if not campaigns:
        print("No campaign rows returned. Connect an ad account at syntermedia.ai.")
        return
    name_width = min(40, max(len(c["name"]) for c in campaigns))
    header = f"{'Campaign':<{name_width}}  {'Platform':<9} {'Spend':>12} {'Clicks':>8} {'Conv':>6} {'CPA':>10}"
    print(header)
    for c in sorted(campaigns, key=lambda row: row["spend"] or 0.0, reverse=True):
        print(
            f"{c['name'][:name_width]:<{name_width}}  {c['platform']:<9}"
            f" {_fmt_usd(c['spend']):>12} {_fmt_int(c['clicks']):>8}"
            f" {_fmt_int(c['conversions']):>6} {_fmt_usd(c['cpa']):>10}"
        )


def main() -> int:
    parser = argparse.ArgumentParser(description="Print a Synter ad performance digest.")
    parser.add_argument("--days", type=int, default=7, choices=(7, 30), help="lookback window (default: 7)")
    parser.add_argument("--json", action="store_true", help="print raw JSON instead of the formatted digest")
    args = parser.parse_args()

    api_key = os.environ.get("SYNTER_API_KEY", "").strip()
    if not api_key:
        print(
            "SYNTER_API_KEY is not set.\n"
            "Get an API key at https://syntermedia.ai/developer, then run:\n"
            "  export SYNTER_API_KEY=syn_...\n"
            "  python digest.py",
            file=sys.stderr,
        )
        return 1

    try:
        with Synter(api_key=api_key) as client:
            digest = fetch_digest(client, days=args.days)
    except SynterError as error:
        print(f"Synter API error: {error}", file=sys.stderr)
        return 1

    if args.json:
        print(json.dumps(digest, indent=2))
    else:
        print_digest(digest)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
