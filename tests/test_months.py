"""Append-only monthly price files: past months are never rewritten."""

import importlib.util
import unittest
from datetime import datetime, timedelta
from pathlib import Path


def load_fetch():
    path = Path(__file__).resolve().parents[1] / "scripts" / "fetch_prices.py"
    spec = importlib.util.spec_from_file_location("fetch_prices_months", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


fetch = load_fetch()


def days(n, start):
    base = datetime.strptime(start, "%Y-%m-%d")
    return [(base + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(n)]


def bars(dates, start=10):
    return [
        {"date": day, "o": start + i, "h": start + i + 1, "l": max(0.1, start + i - 1), "c": start + i, "v": 1000 + i}
        for i, day in enumerate(dates)
    ]


class MonthPlanTests(unittest.TestCase):
    def test_backfill_writes_every_month_once(self):
        jan = days(20, "2024-01-01")
        feb = days(25, "2024-02-01")
        series = bars(jan + feb, 10)
        self.assertGreaterEqual(len(series), 40)
        writes, failed = fetch.plan_month_writes(
            [{"symbol": "KBANK"}],
            {},
            {"KBANK": series},
            "2024-02",
        )
        self.assertEqual(failed, [])
        self.assertIn("2024-01", writes)
        self.assertIn("2024-02", writes)
        self.assertTrue(all(b["date"].startswith("2024-01") for b in writes["2024-01"]["KBANK"]))

    def test_later_run_does_not_touch_past_months(self):
        jan = days(45, "2023-01-01")
        store = {"2023-01": {"KBANK": bars(jan, 10)}}
        feb = days(10, "2023-02-01")
        new = bars(jan + feb, 10)
        writes, failed = fetch.plan_month_writes(
            [{"symbol": "KBANK"}],
            store,
            {"KBANK": new},
            "2023-02",
        )
        self.assertEqual(list(writes), ["2023-02"])
        self.assertTrue(all(b["date"].startswith("2023-02") for b in writes["2023-02"]["KBANK"]))
        self.assertNotIn("2023-01", writes)

    def test_failed_fetch_keeps_current_month_days(self):
        cur = days(45, "2026-12-01")
        # December 2026 doesn't have 45 days; dates can still be unique strings past month end for the test.
        store = {"2026-12": {"KBANK": bars(cur, 20)}}
        writes, failed = fetch.plan_month_writes(
            [{"symbol": "KBANK"}],
            store,
            {"KBANK": None},
            "2026-12",
        )
        self.assertEqual(writes["2026-12"]["KBANK"], store["2026-12"]["KBANK"])
        self.assertIn("KBANK", failed)

    def test_current_month_keeps_a_day_missing_from_a_later_fetch(self):
        old_dates = days(50, "2026-11-01")
        store = {"2026-12": {"PTT": bars(["2026-12-01"] + days(5, "2026-12-03"), 30)}}
        # Full history long enough, but December 1 is absent from the new fetch.
        new_dates = days(40, "2026-10-01") + days(5, "2026-12-03")
        writes, _failed = fetch.plan_month_writes(
            [{"symbol": "PTT"}],
            store,
            {"PTT": bars(new_dates, 15)},
            "2026-12",
        )
        kept = [b["date"] for b in writes["2026-12"]["PTT"]]
        self.assertIn("2026-12-01", kept)
        self.assertIn("2026-12-03", kept)


if __name__ == "__main__":
    unittest.main()
