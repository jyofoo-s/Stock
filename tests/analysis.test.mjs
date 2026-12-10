import assert from 'node:assert/strict';

function same(actual, expected, label) {
  const walk = (a, b, path) => {
    if (Object.is(a, b)) return;
    if (typeof a === 'number' && typeof b === 'number' && a === b) return;
    if (Array.isArray(a) && Array.isArray(b)) {
      assert.equal(a.length, b.length, path + ' length');
      for (let i = 0; i < a.length; i++) walk(a[i], b[i], `${path}[${i}]`);
      return;
    }
    if (a && b && typeof a === 'object' && typeof b === 'object') {
      const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
      for (const key of keys) walk(a[key], b[key], `${path}.${key}`);
      return;
    }
    assert.equal(a, b, path);
  };
  walk(actual, expected, label);
}
import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import {
  buildOne,
  score5DaySurge,
  runDailyBacktest,
  scoreHeadline,
  escHtml,
  safeHttpUrl,
  formatLocalDateTime,
  buildCsv,
  csvEscape
} from '../www/analysis.js';

const originalSource = fs.readFileSync(new URL('./original-criteria.js', import.meta.url), 'utf8');
const context = { Math, Number, Object, Array, console };
vm.createContext(context);
vm.runInContext(originalSource, context);

function series(n = 420) {
  const dates = [];
  const closes = [];
  let px = 100;
  const start = new Date(Date.UTC(2024, 0, 2));
  for (let i = 0; i < n; i++) {
    const d = new Date(start.getTime() + i * 86400000);
    dates.push(d.toISOString().slice(0, 10));
    const wave = Math.sin(i / 9) * 1.4 + Math.sin(i / 28) * 3;
    px = Math.max(5, px * (1 + 0.0008) + wave * 0.15);
    closes.push(Math.round(px * 100) / 100);
  }
  return { dates, closes };
}

function rawFrom(dates, closes) {
  return {
    TEST: {
      name: 'TEST CO',
      sector: 'BANK',
      sector_th: 'ธนาคาร',
      symbol: 'TEST',
      last: closes.at(-1),
      open: closes.at(-1),
      high: closes.at(-1),
      low: closes.at(-1),
      vol: 1,
      h52: 1,
      l52: 1,
      mcap: 1,
      url: 'https://example.com/TEST',
      prices: dates.map((d, i) => [d, closes[i]])
    }
  };
}

test('ported indicators, patterns, returns and 5-day score match the original HTML', () => {
  const { dates, closes } = series();
  const original = context.buildOriginal(rawFrom(dates, closes)).TEST;
  const ported = buildOne(
    { symbol: 'TEST', name: 'TEST CO', sector: 'BANK', sector_th: 'ธนาคาร' },
    dates,
    { c: closes }
  );
  for (const key of ['ret1m', 'ret3m', 'ret6m', 'ret1y', 'ret3y', 'mdd', 'annVol', 'upDays', 'downDays', 'pct1d', 'chg1d', 'latestClose', 'latestRsi']) {
    assert.equal(ported[key], original[key], key);
  }
  same(ported.ma20, original.ma20, 'ma20');
  same(ported.ma50, original.ma50, 'ma50');
  same(ported.ma200, original.ma200, 'ma200');
  same(ported.rsi, original.rsi, 'rsi');
  same(ported.bb.upper, original.bb.upper, 'bb.upper');
  same(ported.bb.lower, original.bb.lower, 'bb.lower');
  same(ported.macd, original.macd, 'macd');
  same(ported.patterns, original.patterns, 'patterns');
  same(ported.dailyRows, original.dailyRows, 'dailyRows');

  const fields = ['score', 'ret5d', 'entryLow', 'entryHigh', 'targetLow', 'targetHigh', 'stopPrice', 'tags'];
  const a = context.score5DaySurge(original);
  const b = score5DaySurge(ported);
  for (const key of fields) same(b[key], a[key], key);
});

test('backtest judges SIDEWAYS by the ±1σ band, same as the original', () => {
  const { dates, closes } = series(180);
  const original = context.buildOriginal(rawFrom(dates, closes)).TEST;
  const ported = buildOne(
    { symbol: 'TEST', name: 'TEST CO', sector: 'BANK', sector_th: 'ธนาคาร' },
    dates,
    { c: closes }
  );
  const oldRows = context.runDailyBacktestForStock(original, 'ALL');
  const newRows = runDailyBacktest(ported, 'ALL');
  assert.equal(newRows.length, oldRows.length);
  assert.ok(newRows.length > 0);
  same(newRows, oldRows, 'backtest');
  const sideways = newRows.filter((r) => r.call === 'SIDEWAYS');
  assert.ok(sideways.length > 0);
  for (const row of sideways) {
    const inBand = row.nextClose >= row.low1 && row.nextClose <= row.high1;
    assert.equal(row.accurate, inBand);
  }
});

test('headline sentiment word lists match', () => {
  const title = 'หุ้นพุ่งทำกำไร แต่มีแรงขายและความเสี่ยง';
  assert.equal(scoreHeadline(title), context.scoreHeadline(title));
  assert.equal(scoreHeadline('Profit surge and upgrade'), context.scoreHeadline('Profit surge and upgrade'));
});

test('local timestamps are not UTC ISO strings', () => {
  const d = new Date(2026, 0, 2, 3, 4);
  assert.equal(formatLocalDateTime(d), '2026-01-02 03:04');
});

test('csv has a UTF-8 BOM and neutralizes formula text', () => {
  const csv = buildCsv([
    ['Note', 'Change'],
    ['=cmd|calc', -1.25],
    ['+ok', '2'],
    ['safe', 'hello']
  ]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes("'=cmd|calc"));
  assert.ok(csv.includes('-1.25'));
  assert.equal(csvEscape('+ok'), "'+ok");
  assert.equal(csvEscape('-1.25'), '-1.25');
});

test('only http(s) URLs survive and text is escaped', () => {
  assert.equal(safeHttpUrl('javascript:alert(1)'), null);
  assert.equal(safeHttpUrl('data:text/html,hi'), null);
  assert.equal(safeHttpUrl('https://news.example/a?q=1'), 'https://news.example/a?q=1');
  assert.equal(escHtml(`<img src=x onerror="alert(1)">`), '&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
});
