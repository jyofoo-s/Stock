function calcSMA(arr, period) {
  const res = new Array(arr.length).fill(null);
  let sum = 0;
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i];
    if (i >= period) sum -= arr[i - period];
    if (i >= period - 1) res[i] = sum / period;
  }
  return res;
}

function calcEMA(arr, period) {
  const res = new Array(arr.length).fill(null);
  const k = 2 / (period + 1);
  let ema = null;
  for (let i = 0; i < arr.length; i++) {
    if (i < period - 1) continue;
    if (i === period - 1) {
      let s = 0;
      for (let j = 0; j < period; j++) s += arr[j];
      ema = s / period;
    } else {
      ema = arr[i] * k + ema * (1 - k);
    }
    res[i] = ema;
  }
  return res;
}

function calcRSI(arr, period = 14) {
  const res = new Array(arr.length).fill(null);
  if (arr.length <= period) return res;
  let gainSum = 0, lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = arr[i] - arr[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }
  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  res[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < arr.length; i++) {
    const diff = arr[i] - arr[i - 1];
    const g = diff > 0 ? diff : 0;
    const l = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + g) / period;
    avgLoss = (avgLoss * (period - 1) + l) / period;
    res[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return res;
}

function calcBB(arr, period = 20, mult = 2) {
  const sma = calcSMA(arr, period);
  const upper = new Array(arr.length).fill(null);
  const lower = new Array(arr.length).fill(null);
  for (let i = period - 1; i < arr.length; i++) {
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = arr[j] - sma[i];
      sq += d * d;
    }
    const sd = Math.sqrt(sq / period);
    upper[i] = sma[i] + mult * sd;
    lower[i] = sma[i] - mult * sd;
  }
  return { upper, lower };
}

function calcMACD(arr) {
  const ema12 = calcEMA(arr, 12);
  const ema26 = calcEMA(arr, 26);
  const macd = new Array(arr.length).fill(null);
  const validMacd = [];
  const validIdx = [];
  for (let i = 0; i < arr.length; i++) {
    if (ema12[i] !== null && ema26[i] !== null) {
      macd[i] = ema12[i] - ema26[i];
      validMacd.push(macd[i]);
      validIdx.push(i);
    }
  }
  const sigSub = calcEMA(validMacd, 9);
  const signal = new Array(arr.length).fill(null);
  const hist = new Array(arr.length).fill(null);
  for (let k = 0; k < validIdx.length; k++) {
    const idx = validIdx[k];
    signal[idx] = sigSub[k];
    if (sigSub[k] !== null) hist[idx] = macd[idx] - sigSub[k];
  }
  return { macd, signal, hist };
}

function calcMaxDrawdown(arr) {
  let peak = arr[0] || 1;
  let mdd = 0;
  for (let i = 1; i < arr.length; i++) {
    if (arr[i] > peak) peak = arr[i];
    const dd = ((arr[i] - peak) / peak) * 100;
    if (dd < mdd) mdd = dd;
  }
  return mdd;
}

function calcAnnVol(arr) {
  if (arr.length < 2) return 0;
  const rets = [];
  for (let i = 1; i < arr.length; i++) {
    rets.push((arr[i] - arr[i - 1]) / arr[i - 1]);
  }
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length;
  return Math.sqrt(variance) * Math.sqrt(252) * 100;
}

function detectPatterns(dates, closes, ma20, ma50, ma200, rsi, macdObj) {
  const n = closes.length;
  const patterns = [];
  const last = closes[n - 1];

  // 1. Golden Cross / Death Cross (within last 30 trading days)
  let crossFound = false;
  for (let i = Math.max(1, n - 30); i < n; i++) {
    if (ma50[i] !== null && ma200[i] !== null && ma50[i - 1] !== null && ma200[i - 1] !== null) {
      if (ma50[i - 1] <= ma200[i - 1] && ma50[i] > ma200[i]) {
        patterns.push({
          id: 'golden_cross',
          name: 'Golden Cross (MA50 ตัดขึ้น MA200)',
          bias: 'bullish',
          date: dates[i],
          desc: `เส้นค่าเฉลี่ยระยะกลาง MA50 (${ma50[i].toFixed(2)}) ตัดขึ้นเหนือ MA200 (${ma200[i].toFixed(2)}) บ่งชี้แนวโน้มขาขึ้นระยะกลาง-ยาว`
        });
        crossFound = true;
        break;
      } else if (ma50[i - 1] >= ma200[i - 1] && ma50[i] < ma200[i]) {
        patterns.push({
          id: 'death_cross',
          name: 'Death Cross (MA50 ตัดลง MA200)',
          bias: 'bearish',
          date: dates[i],
          desc: `เส้นค่าเฉลี่ยระยะกลาง MA50 (${ma50[i].toFixed(2)}) ตัดลงใต้ MA200 (${ma200[i].toFixed(2)}) เตือนความเสี่ยงขาลงระยะกลาง-ยาว`
        });
        crossFound = true;
        break;
      }
    }
  }
  if (!crossFound && ma50[n - 1] !== null && ma200[n - 1] !== null) {
    if (ma50[n - 1] > ma200[n - 1] && last > ma50[n - 1]) {
      patterns.push({
        id: 'uptrend_ma',
        name: 'Bullish Alignment (ราคา > MA50 > MA200)',
        bias: 'bullish',
        date: dates[n - 1],
        desc: `ราคา (${last.toFixed(2)}) ยืนเหนือ MA50 (${ma50[n - 1].toFixed(2)}) และ MA200 (${ma200[n - 1].toFixed(2)}) โครงสร้างขาขึ้นแข็งแกร่ง`
      });
    } else if (ma50[n - 1] < ma200[n - 1] && last < ma50[n - 1]) {
      patterns.push({
        id: 'downtrend_ma',
        name: 'Bearish Alignment (ราคา < MA50 < MA200)',
        bias: 'bearish',
        date: dates[n - 1],
        desc: `ราคา (${last.toFixed(2)}) อยู่ใต้ MA50 (${ma50[n - 1].toFixed(2)}) และ MA200 (${ma200[n - 1].toFixed(2)}) ยังอยู่ในโครงสร้างขาลง`
      });
    }
  }

  // 2. Local Extrema in last 120 trading days for Double Top / Double Bottom / Triangle
  const win = Math.min(120, n);
  const startIdx = n - win;
  const highs = [], lows = [];
  for (let i = startIdx + 3; i < n - 3; i++) {
    const slice = closes.slice(i - 3, i + 4);
    if (closes[i] === Math.max(...slice)) highs.push({ idx: i, val: closes[i], date: dates[i] });
    if (closes[i] === Math.min(...slice)) lows.push({ idx: i, val: closes[i], date: dates[i] });
  }

  if (lows.length >= 2) {
    const l1 = lows[lows.length - 2], l2 = lows[lows.length - 1];
    if (l2.idx - l1.idx >= 10 && Math.abs(l2.val - l1.val) / l1.val <= 0.035 && last > l2.val * 1.02) {
      patterns.push({
        id: 'double_bottom',
        name: 'Double Bottom (ฐานคู่ W-Shape)',
        bias: 'bullish',
        date: `${l1.date} – ${l2.date}`,
        desc: `เกิดฐานรับคู่บริเวณ ${l1.val.toFixed(2)} และ ${l2.val.toFixed(2)} บาท ก่อนราคาฟื้นตัวขึ้นมายืนที่ ${last.toFixed(2)} บาท`
      });
    }
  }
  if (highs.length >= 2) {
    const h1 = highs[highs.length - 2], h2 = highs[highs.length - 1];
    if (h2.idx - h1.idx >= 10 && Math.abs(h2.val - h1.val) / h1.val <= 0.035 && last < h2.val * 0.98) {
      patterns.push({
        id: 'double_top',
        name: 'Double Top (ยอดคู่ M-Shape)',
        bias: 'bearish',
        date: `${h1.date} – ${h2.date}`,
        desc: `เกิดยอดต้านคู่บริเวณ ${h1.val.toFixed(2)} และ ${h2.val.toFixed(2)} บาท แล้วย่อตัวลงมาที่ ${last.toFixed(2)} บาท`
      });
    }
  }

  // 3. Triangle check (Ascending / Descending)
  if (highs.length >= 2 && lows.length >= 2) {
    const h1 = highs[highs.length - 2], h2 = highs[highs.length - 1];
    const l1 = lows[lows.length - 2], l2 = lows[lows.length - 1];
    const highFlat = Math.abs(h2.val - h1.val) / h1.val <= 0.025;
    const lowFlat = Math.abs(l2.val - l1.val) / l1.val <= 0.025;
    if (highFlat && l2.val > l1.val * 1.02) {
      patterns.push({
        id: 'asc_triangle',
        name: 'Ascending Triangle (สามเหลี่ยมขาขึ้น)',
        bias: 'bullish',
        date: `${Math.min(h1.idx, l1.idx) >= 0 ? dates[Math.min(h1.idx, l1.idx)] : ''} – ล่าสุด`,
        desc: `แนวต้านคงที่แถว ${((h1.val + h2.val)/2).toFixed(2)} บาท แต่จุดต่ำสุดยกสูงขึ้น (${l1.val.toFixed(2)} → ${l2.val.toFixed(2)}) สะสมแรงเบรกขึ้น`
      });
    } else if (lowFlat && h2.val < h1.val * 0.98) {
      patterns.push({
        id: 'desc_triangle',
        name: 'Descending Triangle (สามเหลี่ยมขาลง)',
        bias: 'bearish',
        date: `${dates[Math.min(h1.idx, l1.idx)]} – ล่าสุด`,
        desc: `แนวรับคงที่แถว ${((l1.val + l2.val)/2).toFixed(2)} บาท แต่ยอดสูงลดต่ำลง (${h1.val.toFixed(2)} → ${h2.val.toFixed(2)}) ระวังหลุดแนวรับ`
      });
    }
  }

  // 4. 60-day Support / Resistance Breakout
  const s60 = closes.slice(Math.max(0, n - 61), n - 1);
  if (s60.length >= 20) {
    const res60 = Math.max(...s60);
    const sup60 = Math.min(...s60);
    if (last >= res60 * 0.995) {
      patterns.push({
        id: 'breakout_res',
        name: '60-Day Resistance Breakout / Test',
        bias: 'bullish',
        date: dates[n - 1],
        desc: `ราคาปัจจุบัน (${last.toFixed(2)}) กำลังทดสอบ/ทะลุแนวต้านสูงสุดในรอบ 60 วัน (${res60.toFixed(2)} บาท)`
      });
    } else if (last <= sup60 * 1.005) {
      patterns.push({
        id: 'breakout_sup',
        name: '60-Day Support Breakdown / Test',
        bias: 'bearish',
        date: dates[n - 1],
        desc: `ราคาปัจจุบัน (${last.toFixed(2)}) กำลังทดสอบ/หลุดแนวรับต่ำสุดในรอบ 60 วัน (${sup60.toFixed(2)} บาท)`
      });
    }
  }

  // 5. RSI & MACD Signals
  const lastRsi = rsi[n - 1];
  if (lastRsi !== null) {
    if (lastRsi >= 70) {
      patterns.push({
        id: 'rsi_ob',
        name: `RSI Overbought (${lastRsi.toFixed(1)})`,
        bias: 'neutral',
        date: dates[n - 1],
        desc: `ค่า RSI(14) อยู่ที่ ${lastRsi.toFixed(1)} เข้าเขตซื้อมากเกินไป (>70) ระวังแรงขายทำกำไรระยะสั้น`
      });
    } else if (lastRsi <= 30) {
      patterns.push({
        id: 'rsi_os',
        name: `RSI Oversold (${lastRsi.toFixed(1)})`,
        bias: 'bullish',
        date: dates[n - 1],
        desc: `ค่า RSI(14) อยู่ที่ ${lastRsi.toFixed(1)} เข้าเขตขายมากเกินไป (<30) มีโอกาสเกิด Technical Rebound`
      });
    }
  }

  if (macdObj.macd[n - 1] !== null && macdObj.signal[n - 1] !== null && macdObj.macd[n - 2] !== null && macdObj.signal[n - 2] !== null) {
    const m0 = macdObj.macd[n - 2], s0 = macdObj.signal[n - 2];
    const m1 = macdObj.macd[n - 1], s1 = macdObj.signal[n - 1];
    if (m0 <= s0 && m1 > s1) {
      patterns.push({
        id: 'macd_bull',
        name: 'MACD Bullish Crossover',
        bias: 'bullish',
        date: dates[n - 1],
        desc: 'เส้น MACD ตัดขึ้นเหนือ Signal Line ในวันล่าสุด เป็นสัญญาณบวกของโมเมนตัมระยะสั้น'
      });
    } else if (m0 >= s0 && m1 < s1) {
      patterns.push({
        id: 'macd_bear',
        name: 'MACD Bearish Crossover',
        bias: 'bearish',
        date: dates[n - 1],
        desc: 'เส้น MACD ตัดลงใต้ Signal Line ในวันล่าสุด เตือนโมเมนตัมชะลอตัว'
      });
    }
  }

  if (patterns.length === 0) {
    patterns.push({
      id: 'sideways',
      name: 'Sideways Consolidation (แกว่งตัวออกข้าง)',
      bias: 'neutral',
      date: dates[n - 1],
      desc: 'ยังไม่พบการตัดกันของเส้นค่าเฉลี่ยหรือรูปแบบกลับตัวชัดเจน ราคาเคลื่อนไหวในกรอบสะสมพลัง'
    });
  }
  return patterns;
}
const POS_NEWS_WORDS = ['กำไร', 'พุ่ง', 'โต', 'เติบโต', 'ปันผล', 'ซื้อ', 'ขยาย', 'บวก', 'หนุน', 'แข็งแกร่ง', 'นิวไฮ', 'ฟื้น', 'ดีขึ้น', 'ชนะ', 'profit', 'surge', 'growth', 'gain', 'upgrade', 'beat', 'rally', 'record', 'dividend', 'buy'];
const NEG_NEWS_WORDS = ['ขาดทุน', 'ร่วง', 'ลดลง', 'ชะลอ', 'กดดัน', 'ความเสี่ยง', 'ดิ่ง', 'ขาย', 'หนี้', 'หดตัว', 'ต่ำสุด', 'ลบ', 'เตือน', 'loss', 'drop', 'fall', 'decline', 'cut', 'downgrade', 'risk', 'slump', 'miss', 'sell'];

function scoreHeadline(title) {
  const t = (title || '').toLowerCase();
  let sc = 0;
  for (const w of POS_NEWS_WORDS) if (t.includes(w)) sc++;
  for (const w of NEG_NEWS_WORDS) if (t.includes(w)) sc--;
  return sc;
}
function score5DaySurge(s) {
  const n = s.closes.length;
  const last = s.latestClose;
  const ma20 = s.ma20[n - 1], ma50 = s.ma50[n - 1], ma200 = s.ma200[n - 1];
  const rsi = s.latestRsi;
  const macd = s.macd.macd[n - 1], sig = s.macd.signal[n - 1];
  const h1 = s.macd.hist[n - 1], h0 = s.macd.hist[n - 2];

  let score = 0;
  const tags = [];

  if (ma20 !== null && last > ma20) { score += 2.0; tags.push('เหนือ MA20'); }
  if (ma20 !== null && ma50 !== null && ma20 > ma50) { score += 1.5; tags.push('MA20 > MA50'); }
  if (ma50 !== null && ma200 !== null && ma50 > ma200) { score += 1.0; tags.push('ขาขึ้นระยะยาว'); }

  if (rsi !== null) {
    if (rsi >= 50 && rsi <= 68) { score += 2.0; tags.push(`RSI สวย (${rsi.toFixed(1)})`); }
    else if (rsi <= 32) { score += 1.5; tags.push(`RSI Oversold ลุ้นเด้ง (${rsi.toFixed(1)})`); }
    else if (rsi >= 75) { score -= 1.0; tags.push(`RSI สูง (${rsi.toFixed(1)})`); }
  }

  if (macd !== null && sig !== null && macd > sig) {
    score += 1.5;
    tags.push('MACD > Signal');
  }
  if (h1 !== null && h0 !== null && h1 > h0 && h1 > 0) {
    score += 1.0;
    tags.push('โมเมนตัมเร่งตัว');
  }

  const ret5d = ((last - s.closes[Math.max(0, n - 6)]) / s.closes[Math.max(0, n - 6)]) * 100;
  if (ret5d > 0) { score += 1.0; }

  const s20 = s.closes.slice(Math.max(0, n - 20));
  const sup20 = Math.min(...s20);
  const res20 = Math.max(...s20);
  if (last >= res20 * 0.97) {
    score += 1.5;
    tags.push('จ่อเบรกต้าน 20 วัน');
  }

  const bullPat = s.patterns.find(p => ['golden_cross', 'double_bottom', 'asc_triangle', 'breakout_res', 'macd_bull'].includes(p.id));
  if (bullPat) {
    score += 1.5;
    tags.push(bullPat.name.split('(')[0].trim());
  }

  // 5-day statistical volatility from 20-day daily returns
  const rets20 = [];
  for (let i = Math.max(1, n - 20); i < n; i++) {
    rets20.push((s.closes[i] - s.closes[i - 1]) / s.closes[i - 1]);
  }
  const mean20 = rets20.reduce((a, b) => a + b, 0) / rets20.length;
  const sd20 = Math.sqrt(rets20.reduce((a, b) => a + (b - mean20) ** 2, 0) / rets20.length) || 0.01;
  const sd5d = sd20 * Math.sqrt(5);

  const entryLow = Math.max(sup20, last * (1 - 0.5 * sd5d));
  const entryHigh = last;
  const targetLow = last * (1 + 0.5 * sd5d);
  const targetHigh = last * (1 + 1.2 * sd5d);
  const stopPrice = last * (1 - sd5d);

  return {
    symbol: s.symbol,
    name: s.name,
    sector_th: s.sector_th,
    last,
    ret5d,
    rsi,
    score,
    tags,
    entryLow,
    entryHigh,
    targetLow,
    targetHigh,
    targetLowPct: ((targetLow - last) / last) * 100,
    targetHighPct: ((targetHigh - last) / last) * 100,
    stopPrice,
    stopPct: ((stopPrice - last) / last) * 100
  };
}
function runDailyBacktestForStock(s, windowDays) {
  const closes = s.closes;
  const dates = s.dates;
  const n = closes.length;
  const startMin = 55;
  const startIdx = windowDays === 'ALL' ? startMin : Math.max(startMin, n - 1 - Number(windowDays));
  const rows = [];

  for (let i = startIdx; i < n - 1; i++) {
    const last = closes[i];
    const ma20v = s.ma20[i], ma50v = s.ma50[i];
    const rsiV = s.rsi[i];
    const h1 = s.macd.hist[i], h0 = s.macd.hist[i - 1];

    let score = 0;
    if (ma20v !== null && ma50v !== null) {
      if (last > ma20v && ma20v > ma50v) score += 2;
      else if (last < ma20v && ma20v < ma50v) score -= 2;
    }
    if (rsiV !== null) {
      if (rsiV <= 30) score += 1;
      else if (rsiV >= 70) score -= 1;
      else if (rsiV >= 52) score += 1;
      else if (rsiV <= 45) score -= 1;
    }
    if (h1 !== null && h0 !== null) {
      if (h1 > 0 && h1 >= h0) score += 1;
      else if (h1 < 0 && h1 <= h0) score -= 1;
    }
    const ret3d = ((last - closes[Math.max(0, i - 3)]) / closes[Math.max(0, i - 3)]) * 100;
    if (ret3d > 1.0) score += 1;
    else if (ret3d < -1.0) score -= 1;

    // 20-day daily return SD up to day i
    let sum = 0;
    const rets = [];
    for (let k = Math.max(1, i - 19); k <= i; k++) {
      const r = (closes[k] - closes[k - 1]) / closes[k - 1];
      rets.push(r);
      sum += r;
    }
    const mean = sum / rets.length;
    const sd = Math.sqrt(rets.reduce((a, b) => a + (b - mean) ** 2, 0) / rets.length) || 0.01;
    const low1 = last * (1 - sd);
    const high1 = last * (1 + sd);

    const call = score >= 2 ? 'UP' : score <= -2 ? 'DOWN' : 'SIDEWAYS';
    const nextClose = closes[i + 1];
    const nextPct = ((nextClose - last) / last) * 100;
    const inRange = nextClose >= low1 && nextClose <= high1;

    let accurate = false;
    if (call === 'UP') accurate = nextClose > last;
    else if (call === 'DOWN') accurate = nextClose < last;
    else accurate = inRange;

    rows.push({
      dateFrom: dates[i],
      dateTo: dates[i + 1],
      basePrice: last,
      low1,
      high1,
      call,
      nextClose,
      nextPct,
      inRange,
      accurate
    });
  }
  return rows;
}

function buildOriginal(raw) {
  const RAW_STOCKS = raw;
  const STOCKS = {};
  const SYMBOLS = Object.keys(RAW_STOCKS);
  for (const sym of SYMBOLS) {
    const s = RAW_STOCKS[sym];
    const dates = s.prices.map(p => p[0]);
    const closes = s.prices.map(p => p[1]);
    const n = closes.length;
    const ma20 = calcSMA(closes, 20);
    const ma50 = calcSMA(closes, 50);
    const ma200 = calcSMA(closes, 200);
    const bb = calcBB(closes, 20, 2);
    const rsi = calcRSI(closes, 14);
    const macd = calcMACD(closes);

    const ret = (days) => {
      const idx = Math.max(0, n - 1 - days);
      return ((closes[n - 1] - closes[idx]) / closes[idx]) * 100;
    };
    let upDays = 0, downDays = 0;
    const dailyRows = [];
    for (let i = 0; i < n; i++) {
      const prev = i > 0 ? closes[i - 1] : closes[i];
      const chg = i > 0 ? closes[i] - prev : 0;
      const pct = i > 0 ? (chg / prev) * 100 : 0;
      if (i > 0) {
        if (chg > 0) upDays++;
        else if (chg < 0) downDays++;
      }
      dailyRows.push({
        date: dates[i],
        close: closes[i],
        chg,
        pct,
        dir: chg > 0 ? 'UP' : chg < 0 ? 'DOWN' : 'FLAT',
        ma20: ma20[i],
        rsi: rsi[i]
      });
    }

    const patterns = detectPatterns(dates, closes, ma20, ma50, ma200, rsi, macd);

    STOCKS[sym] = {
      ...s,
      dates,
      closes,
      ma20,
      ma50,
      ma200,
      bb,
      rsi,
      macd,
      dailyRows,
      patterns,
      latestClose: closes[n - 1],
      prevClose: closes[n - 2],
      chg1d: closes[n - 1] - closes[n - 2],
      pct1d: ((closes[n - 1] - closes[n - 2]) / closes[n - 2]) * 100,
      ret1m: ret(21),
      ret3m: ret(63),
      ret6m: ret(126),
      ret1y: ret(252),
      ret3y: ((closes[n - 1] - closes[0]) / closes[0]) * 100,
      mdd: calcMaxDrawdown(closes),
      annVol: calcAnnVol(closes),
      upDays,
      downDays,
      latestRsi: rsi[n - 1]
    };
  }
  return STOCKS;
}

