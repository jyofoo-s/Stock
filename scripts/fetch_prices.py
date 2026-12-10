#!/usr/bin/env python3
"""Fetch daily OHLCV for every symbol in data/set100.json from Yahoo Finance.

The chart API is free and needs no key. Output is one shared date calendar
plus per-symbol OHLC/volume arrays (null where that symbol did not trade).

A failed symbol never erases a series already on disk. If every fetch fails,
the existing file is left untouched and the process exits non-zero.
"""

from __future__ import annotations

import hashlib
import json
import sys
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[1]
UNIVERSE_PATH = ROOT / "data" / "set100.json"
PRICES_DIR = ROOT / "data" / "prices"
MANIFEST_PATH = PRICES_DIR / "manifest.json"
# Legacy single-file path. Never the source of truth and never committed.
PRICES_PATH = ROOT / "data" / "prices.json"
BKK = ZoneInfo("Asia/Bangkok")
UA = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/128.0.0.0 Safari/537.36"
)
HOSTS = (
    "https://query1.finance.yahoo.com/v8/finance/chart/{ticker}",
    "https://query2.finance.yahoo.com/v8/finance/chart/{ticker}",
)
MIN_BARS = 40
# Reject a new series that is much shorter than one we already trust.
SHORT_RATIO = 0.5
YEARS = 5

_pace_lock = threading.Lock()
_next_request = 0.0


def pace() -> None:
    """Keep a small gap between Yahoo calls so a full SET100 run is less likely to 429."""
    global _next_request
    with _pace_lock:
        now = time.time()
        if now < _next_request:
            time.sleep(_next_request - now)
        _next_request = time.time() + 0.12


def http_json(url: str, attempts: int = 4) -> dict:
    last = None
    for i in range(attempts):
        pace()
        try:
            req = urllib.request.Request(
                url,
                headers={"User-Agent": UA, "Accept": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as exc:  # noqa: BLE001 - retry any transport or parse error
            last = exc
            delay = min(20, 2 ** i)
            print(f"  retry {i + 1}/{attempts} in {delay}s: {exc}", flush=True)
            time.sleep(delay)
    raise last if last else RuntimeError("fetch failed")


def _round_px(value):
    if value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if number <= 0:
        return None
    return round(number, 4)


def _round_vol(value):
    if value is None:
        return None
    try:
        return int(round(float(value)))
    except (TypeError, ValueError):
        return None


def parse_chart(payload: dict) -> list[dict]:
    chart = payload.get("chart") or {}
    if chart.get("error"):
        raise RuntimeError(chart["error"])
    result = chart.get("result") or []
    if not result:
        raise RuntimeError("empty chart result")
    block = result[0]
    timestamps = block.get("timestamp") or []
    quote = ((block.get("indicators") or {}).get("quote") or [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []
    by_date = {}
    for i, ts in enumerate(timestamps):
        close = _round_px(closes[i] if i < len(closes) else None)
        if close is None:
            continue
        day = datetime.fromtimestamp(int(ts), BKK).strftime("%Y-%m-%d")
        by_date[day] = {
            "date": day,
            "o": _round_px(opens[i] if i < len(opens) else None) or close,
            "h": _round_px(highs[i] if i < len(highs) else None) or close,
            "l": _round_px(lows[i] if i < len(lows) else None) or close,
            "c": close,
            "v": _round_vol(volumes[i] if i < len(volumes) else None),
        }
    return [by_date[d] for d in sorted(by_date)]


def fetch_symbol(ticker: str) -> list[dict]:
    now = int(time.time())
    start = now - int(YEARS * 366 * 24 * 3600)
    query = (
        f"?period1={start}&period2={now}&interval=1d"
        "&includePrePost=false&events=div%7Csplit"
    )
    last = None
    for template in HOSTS:
        url = template.format(ticker=urllib.request.quote(ticker)) + query
        try:
            payload = http_json(url)
            bars = parse_chart(payload)
            if bars:
                return bars
            last = RuntimeError("no bars")
        except Exception as exc:  # noqa: BLE001
            last = exc
            print(f"  host failed for {ticker}: {exc}", flush=True)
    raise last if last else RuntimeError("no data")


def load_json(path: Path):
    if not path.exists():
        return None
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        print(f"Ignoring unreadable {path}: {exc}", flush=True)
        return None


def bars_from_stored(calendar, series) -> list[dict]:
    if not calendar or not series or not isinstance(series.get("c"), list):
        return []
    bars = []
    closes = series.get("c") or []
    opens = series.get("o") or []
    highs = series.get("h") or []
    lows = series.get("l") or []
    vols = series.get("v") or []
    for i, day in enumerate(calendar):
        if i >= len(closes) or closes[i] is None:
            continue
        bars.append(
            {
                "date": day,
                "o": opens[i] if i < len(opens) and opens[i] is not None else closes[i],
                "h": highs[i] if i < len(highs) and highs[i] is not None else closes[i],
                "l": lows[i] if i < len(lows) and lows[i] is not None else closes[i],
                "c": closes[i],
                "v": vols[i] if i < len(vols) else None,
            }
        )
    return bars


def accept_new(new_bars, old_bars) -> bool:
    if not new_bars or len(new_bars) < MIN_BARS:
        return False
    if old_bars and len(new_bars) < max(MIN_BARS, int(len(old_bars) * SHORT_RATIO)):
        return False
    return True


def align(calendar, bars) -> dict:
    by_date = {bar["date"]: bar for bar in bars}
    out = {"o": [], "h": [], "l": [], "c": [], "v": []}
    for day in calendar:
        bar = by_date.get(day)
        if bar is None:
            out["o"].append(None)
            out["h"].append(None)
            out["l"].append(None)
            out["c"].append(None)
            out["v"].append(None)
        else:
            out["o"].append(bar["o"])
            out["h"].append(bar["h"])
            out["l"].append(bar["l"])
            out["c"].append(bar["c"])
            out["v"].append(bar["v"])
    return out


def assemble(stocks, previous, fetched, now_iso: str) -> dict:
    """Merge a fetch into the previous file.

    `fetched[symbol]` is a list of bars, or None when that symbol failed.
    Symbols that fail keep their previous bars. Symbols removed from the
    constituent list are dropped. The result is never empty of symbols if
    `previous` still has any of the requested symbols.
    """
    prev_cal = (previous or {}).get("calendar") or []
    prev_syms = (previous or {}).get("symbols") or {}
    kept = {}
    failed = []
    kept_previous = []
    fresh = []
    for row in stocks:
        symbol = row["symbol"]
        old_bars = bars_from_stored(prev_cal, prev_syms.get(symbol))
        new_bars = fetched.get(symbol)
        if accept_new(new_bars, old_bars):
            kept[symbol] = new_bars
            fresh.append(symbol)
        elif old_bars:
            kept[symbol] = old_bars
            kept_previous.append(symbol)
            failed.append(symbol)
        else:
            failed.append(symbol)

    if not kept:
        raise RuntimeError("no symbol has usable prices; refusing to write an empty file")

    calendar = sorted({bar["date"] for bars in kept.values() for bar in bars})
    symbols = {symbol: align(calendar, bars) for symbol, bars in sorted(kept.items())}

    three_years_ago = (datetime.now(BKK) - timedelta(days=365 * 3 + 5)).strftime("%Y-%m-%d")
    short = []
    for symbol, bars in sorted(kept.items()):
        if bars and bars[0]["date"] > three_years_ago:
            short.append(
                {
                    "symbol": symbol,
                    "bars": len(bars),
                    "first": bars[0]["date"],
                    "last": bars[-1]["date"],
                }
            )

    return {
        "version": 1,
        "updatedAt": now_iso,
        "source": "yahoo-finance-chart",
        "timezone": "Asia/Bangkok",
        "calendar": calendar,
        "symbols": symbols,
        "stats": {
            "constituents": len(stocks),
            "withPrices": len(symbols),
            "fetchedOk": len(fresh),
            "failed": failed,
            "keptPrevious": kept_previous,
            "shortHistory": short,
            "historyFrom": calendar[0],
            "historyTo": calendar[-1],
        },
    }


def full_bars_from_store(store, symbol) -> list:
    bars = []
    for month in sorted(store):
        bars.extend(store[month].get(symbol, []))
    return bars


def plan_month_writes(stocks, store, fetched, current_month):
    """Decide which month files may be written.

    Past months that already exist are never returned. The current month is
    append-only: an existing session is kept when a later fetch omits it.
    A brand-new store (no months yet) is the one-time backfill and may create
    every month.
    """
    symbols = [row["symbol"] if isinstance(row, dict) else row for row in stocks]
    failed = []
    if not store:
        kept = {}
        for symbol in symbols:
            bars = fetched.get(symbol)
            if accept_new(bars, []):
                kept[symbol] = bars
            else:
                failed.append(symbol)
        if not kept:
            raise RuntimeError("no symbol has usable prices; refusing to write an empty file")
        writes = {}
        for symbol, bars in kept.items():
            for bar in bars:
                month = bar["date"][:7]
                writes.setdefault(month, {}).setdefault(symbol, []).append(bar)
        for bucket in writes.values():
            for symbol, bars in list(bucket.items()):
                bucket[symbol] = sorted(bars, key=lambda b: b["date"])
        return writes, failed

    bucket = {}
    for symbol in symbols:
        old_full = full_bars_from_store(store, symbol)
        old_cur = list(store.get(current_month, {}).get(symbol, []))
        new = fetched.get(symbol)
        if new is not None and accept_new(new, old_full):
            by_date = {bar["date"]: bar for bar in old_cur}
            for bar in new:
                if bar["date"][:7] == current_month:
                    by_date[bar["date"]] = bar
            if by_date:
                bucket[symbol] = [by_date[day] for day in sorted(by_date)]
        elif old_cur:
            bucket[symbol] = sorted(old_cur, key=lambda b: b["date"])
            failed.append(symbol)
        else:
            failed.append(symbol)
    if not bucket:
        return {}, failed
    return {current_month: bucket}, failed


def encode_month(month, symbol_bars) -> dict:
    calendar = sorted({bar["date"] for bars in symbol_bars.values() for bar in bars})
    symbols = {symbol: align(calendar, bars) for symbol, bars in sorted(symbol_bars.items())}
    return {"month": month, "calendar": calendar, "symbols": symbols}


def dumps(payload) -> str:
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"), sort_keys=True)


def load_month_store():
    """Read existing month files. Reading does not rewrite them."""
    store = {}
    if not PRICES_DIR.exists():
        return store
    for path in sorted(PRICES_DIR.glob("????-??.json")):
        payload = load_json(path)
        if not payload:
            continue
        month = payload.get("month") or path.stem
        calendar = payload.get("calendar") or []
        store[month] = {}
        for symbol, series in (payload.get("symbols") or {}).items():
            store[month][symbol] = bars_from_stored(calendar, series)
    return store


def bars_from_monolith(payload) -> dict:
    calendar = payload.get("calendar") or []
    fetched = {}
    for symbol, series in (payload.get("symbols") or {}).items():
        bars = bars_from_stored(calendar, series)
        fetched[symbol] = bars or None
    return fetched


def sha256_text(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def apply_month_plan(stocks, store, writes, failed, now_iso, current_month):
    """Write only the months in `writes`. Return the list of paths written."""
    written = []
    for month, bucket in sorted(writes.items()):
        if store and month != current_month:
            raise RuntimeError(f"refusing to rewrite past month {month}")
        text = dumps(encode_month(month, bucket))
        path = PRICES_DIR / f"{month}.json"
        if path.exists() and path.read_text(encoding="utf-8") == text:
            continue
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".json.tmp")
        tmp.write_text(text, encoding="utf-8")
        json.loads(tmp.read_text(encoding="utf-8"))
        tmp.replace(path)
        written.append(path)

    # Rebuild the manifest from disk. Past month files are only read.
    months = sorted(p.stem for p in PRICES_DIR.glob("????-??.json"))
    files = {}
    disk_store = load_month_store()
    for month in months:
        path = PRICES_DIR / f"{month}.json"
        raw = path.read_text(encoding="utf-8")
        payload = json.loads(raw)
        files[month] = {
            "bytes": len(raw.encode("utf-8")),
            "days": len(payload.get("calendar") or []),
            "frozen": month != current_month,
            "path": f"data/prices/{month}.json",
            "sha256": sha256_text(raw),
        }
    symbol_order = [row["symbol"] for row in stocks]
    history_bars = {symbol: full_bars_from_store(disk_store, symbol) for symbol in symbol_order}
    three_years_ago = (datetime.now(BKK) - timedelta(days=365 * 3 + 5)).strftime("%Y-%m-%d")
    short = []
    with_prices = 0
    for symbol, bars in history_bars.items():
        if not bars:
            continue
        with_prices += 1
        if bars[0]["date"] > three_years_ago:
            short.append({"symbol": symbol, "bars": len(bars), "first": bars[0]["date"], "last": bars[-1]["date"]})
    all_dates = [bar["date"] for bars in history_bars.values() for bar in bars]
    latest_month = months[-1] if months else None
    manifest = {
        "currentMonth": latest_month,
        "files": files,
        "months": months,
        "source": "yahoo-finance-chart",
        "stats": {
            "constituents": len(stocks),
            "failed": failed,
            "historyFrom": min(all_dates) if all_dates else None,
            "historyTo": max(all_dates) if all_dates else None,
            "shortHistory": short,
            "withPrices": with_prices,
        },
        "symbols": symbol_order,
        "timezone": "Asia/Bangkok",
        "updatedAt": now_iso,
        "version": 1,
    }
    manifest_text = dumps(manifest)
    if not MANIFEST_PATH.exists() or MANIFEST_PATH.read_text(encoding="utf-8") != manifest_text:
        MANIFEST_PATH.parent.mkdir(parents=True, exist_ok=True)
        tmp = MANIFEST_PATH.with_suffix(".json.tmp")
        tmp.write_text(manifest_text, encoding="utf-8")
        json.loads(tmp.read_text(encoding="utf-8"))
        tmp.replace(MANIFEST_PATH)
        written.append(MANIFEST_PATH)
    return written, manifest


def write_atomic(path: Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    text = json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
    tmp.write_text(text, encoding="utf-8")
    # Refuse to replace a good file with something that does not parse.
    json.loads(tmp.read_text(encoding="utf-8"))
    tmp.replace(path)


def fetch_all(stocks) -> dict:
    from concurrent.futures import ThreadPoolExecutor, as_completed

    fetched = {}

    def _one(row):
        symbol = row["symbol"]
        ticker = row.get("yahoo") or f"{symbol}.BK"
        try:
            bars = fetch_symbol(ticker)
            print(f"OK   {symbol:8} {len(bars):4} bars  {bars[0]['date']} → {bars[-1]['date']}", flush=True)
            return symbol, bars
        except Exception as exc:  # noqa: BLE001
            print(f"FAIL {symbol:8} {exc}", flush=True)
            return symbol, None

    with ThreadPoolExecutor(max_workers=5) as pool:
        futures = [pool.submit(_one, row) for row in stocks]
        for fut in as_completed(futures):
            symbol, bars = fut.result()
            fetched[symbol] = bars
    return fetched


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    from_json = None
    if "--from-json" in argv:
        idx = argv.index("--from-json")
        from_json = Path(argv[idx + 1])
    universe = load_json(UNIVERSE_PATH)
    if not universe or not universe.get("stocks"):
        print(f"Missing constituent list: {UNIVERSE_PATH}", file=sys.stderr)
        return 1
    stocks = universe["stocks"]
    store = load_month_store()
    print(
        f"Price store: {len(store)} month file(s). Constituents: {len(stocks)}.",
        flush=True,
    )
    if from_json:
        monolith = load_json(from_json)
        if not monolith:
            print(f"Cannot read {from_json}", file=sys.stderr)
            return 1
        fetched = bars_from_monolith(monolith)
        for row in stocks:
            fetched.setdefault(row["symbol"], None)
        print(f"Loaded bars from {from_json}", flush=True)
    else:
        print("Fetching Yahoo Finance chart data…", flush=True)
        fetched = fetch_all(stocks)

    now = datetime.now(BKK)
    now_iso = now.isoformat(timespec="seconds")
    current_month = now.strftime("%Y-%m")
    try:
        writes, failed = plan_month_writes(stocks, store, fetched, current_month)
    except RuntimeError as exc:
        print(f"ERROR {exc}", file=sys.stderr)
        print("Existing month files were not modified.", file=sys.stderr)
        return 1

    written, manifest = apply_month_plan(stocks, store, writes, failed, now_iso, current_month)
    for path in written:
        print(f"WROTE\t{path.relative_to(ROOT)}", flush=True)
    stats = manifest["stats"]
    print(
        f"Manifest {stats['withPrices']}/{stats['constituents']} symbols  "
        f"{stats['historyFrom']} → {stats['historyTo']}  months={len(manifest['months'])}",
        flush=True,
    )
    if failed:
        print("Symbols without a fresh series: " + ", ".join(failed), flush=True)
    if stats["shortHistory"]:
        brief = ", ".join(
            f"{item['symbol']}({item['bars']} จาก {item['first']})" for item in stats["shortHistory"]
        )
        print("Shorter than 3 years: " + brief, flush=True)
    if not written:
        print("No file changes.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
