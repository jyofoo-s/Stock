"""Merge rules for the daily price file: never wipe a series when a fetch fails."""

import importlib.util
import unittest
from datetime import datetime, timedelta
from pathlib import Path


def days(n, start="2022-01-03"):
    base = datetime.strptime(start, "%Y-%m-%d")
    return [(base + timedelta(days=i)).strftime("%Y-%m-%d") for i in range(n)]


def load_fetch():
    path = Path(__file__).resolve().parents[1] / "scripts" / "fetch_prices.py"
    spec = importlib.util.spec_from_file_location("fetch_prices", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


fetch = load_fetch()


def bars(dates, start=10):
    return [
        {"date": day, "o": start + i, "h": start + i + 1, "l": start + i - 1, "c": start + i, "v": 1000 + i}
        for i, day in enumerate(dates)
    ]


class AssembleTests(unittest.TestCase):
    def test_failed_symbol_keeps_previous_bars(self):
        dates = days(45)
        old = bars(dates, 50)
        previous = {
            "calendar": dates,
            "symbols": {"KBANK": fetch.align(dates, old), "PTT": fetch.align(dates, bars(dates, 30))},
        }
        stocks = [{"symbol": "KBANK"}, {"symbol": "PTT"}]
        # KBANK fails. PTT returns a full new series.
        new_ptt = bars(dates, 40)
        payload = fetch.assemble(
            stocks,
            previous,
            {"KBANK": None, "PTT": new_ptt},
            "2026-12-10T18:00:00+07:00",
        )
        kbank_closes = [c for c in payload["symbols"]["KBANK"]["c"] if c is not None]
        self.assertEqual(kbank_closes, [b["c"] for b in old])
        self.assertIn("KBANK", payload["stats"]["keptPrevious"])
        ptt_closes = [c for c in payload["symbols"]["PTT"]["c"] if c is not None]
        self.assertEqual(ptt_closes, [b["c"] for b in new_ptt])

    def test_short_replacement_is_rejected(self):
        dates = days(45, "2023-06-01")
        old = bars(dates, 10)
        previous = {"calendar": dates, "symbols": {"ADVANC": fetch.align(dates, old)}}
        tiny = bars(dates[:5], 99)
        payload = fetch.assemble(
            [{"symbol": "ADVANC"}],
            previous,
            {"ADVANC": tiny},
            "2026-12-10T18:00:00+07:00",
        )
        closes = [c for c in payload["symbols"]["ADVANC"]["c"] if c is not None]
        self.assertEqual(closes, [b["c"] for b in old])
        self.assertIn("ADVANC", payload["stats"]["failed"])

    def test_removed_constituent_is_dropped(self):
        dates = days(45, "2024-03-01")
        previous = {
            "calendar": dates,
            "symbols": {
                "KBANK": fetch.align(dates, bars(dates)),
                "OLD": fetch.align(dates, bars(dates, 5)),
            },
        }
        payload = fetch.assemble(
            [{"symbol": "KBANK"}],
            previous,
            {"KBANK": bars(dates, 12)},
            "2026-12-10T18:00:00+07:00",
        )
        self.assertNotIn("OLD", payload["symbols"])
        self.assertIn("KBANK", payload["symbols"])

    def test_total_failure_does_not_build_empty_file(self):
        with self.assertRaises(RuntimeError):
            fetch.assemble(
                [{"symbol": "KBANK"}],
                None,
                {"KBANK": None},
                "2026-12-10T18:00:00+07:00",
            )

    def test_shared_calendar_uses_null_for_missing_sessions(self):
        a_dates = ["2024-01-02", "2024-01-03", "2024-01-04"]
        b_dates = ["2024-01-03", "2024-01-04", "2024-01-05"]
        # Pad to MIN_BARS by repeating the idea with long lists.
        a_dates = days(40, "2022-01-03")
        b_dates = a_dates[3:] + ["2024-02-01", "2024-02-02", "2024-02-03"]
        payload = fetch.assemble(
            [{"symbol": "AAA"}, {"symbol": "BBB"}],
            None,
            {"AAA": bars(a_dates, 1), "BBB": bars(b_dates, 2)},
            "2026-12-10T18:00:00+07:00",
        )
        calendar = payload["calendar"]
        self.assertEqual(calendar, sorted(set(a_dates + b_dates)))
        aaa = payload["symbols"]["AAA"]["c"]
        self.assertEqual(len(aaa), len(calendar))
        self.assertIsNone(aaa[calendar.index("2024-02-01")])
        self.assertIsNotNone(aaa[calendar.index(a_dates[0])])


if __name__ == "__main__":
    unittest.main()
