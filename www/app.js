import {
  buildAll,
  mergePriceFiles,
  calcMaxDrawdown,
  calcAnnVol,
  score5DaySurge,
  runDailyBacktest as runDailyBacktestForStock,
  scoreHeadline,
  escHtml,
  safeHttpUrl,
  formatLocalDateTime,
  buildCsv
} from './analysis.js';

const Chart = globalThis.Chart;
const REMOTE_ROOT = 'https://raw.githubusercontent.com/jyofoo-s/Stock/main/data';
let STOCKS = {};
let SYMBOLS = [];
let SECTORS = [];

    // App State
    let state = {
      tab: 'detail',
      selected: 'KBANK',
      sectorFilter: 'ALL',
      search: '',
      onlyWatchlist: false,
      outlookOpen: false,
      predictions: [],
      journalFilter: 'ALL',
      lastOutlookMeta: null,
      autoDailySave: true,
      autoBtSymbol: 'KBANK',
      autoBtWindow: '252',
      watchlist: [],
      range: 'ALL',
      subIndicator: 'rsi',
      tableDateFilter: '',
      tableDirFilter: 'ALL',
      tableSortDesc: true,
      tablePage: 1,
      overviewSector: 'ALL',
      overviewSearch: '',
      overviewSort: 'ret3y_desc',
      compareSymbols: ['KBANK', 'DELTA', 'ADVANC', 'GULF'],
      compareRange: 'ALL'
    };

    try {
      const saved = localStorage.getItem('set100_watchlist_v1');
      if (saved) state.watchlist = JSON.parse(saved);
    } catch (e) {}

    try {
      const savedPred = localStorage.getItem('set100_predictions_v1');
      if (savedPred) state.predictions = JSON.parse(savedPred);
    } catch (e) {}

    function savePredictions() {
      try {
        localStorage.setItem('set100_predictions_v1', JSON.stringify(state.predictions));
      } catch (e) {}
      document.getElementById('nav-journal-count').textContent = state.predictions.length;
    }

    function saveWatchlist() {
      try {
        localStorage.setItem('set100_watchlist_v1', JSON.stringify(state.watchlist));
      } catch (e) {}
    }

    function showToast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.remove('hidden');
      clearTimeout(window._toastTimer);
      window._toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
    }

    function fmtNum(v, dec = 2) {
      if (v === null || v === undefined || isNaN(v)) return '-';
      return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
    }

    function fmtMcap(v) {
      if (!v) return '-';
      if (v >= 1e12) return (v / 1e12).toFixed(2) + ' ล้านล้าน';
      if (v >= 1e9) return (v / 1e9).toFixed(1) + ' พันล้าน';
      return (v / 1e6).toFixed(0) + ' ล้าน';
    }

    function fmtPct(v) {
      if (v === null || v === undefined || isNaN(v)) return '-';
      const sign = v > 0 ? '+' : '';
      return `${sign}${v.toFixed(2)}%`;
    }

    function colorCls(v) {
      if (v > 0) return 'text-emerald-600';
      if (v < 0) return 'text-rose-600';
      return 'text-slate-500';
    }

    // Charts
    let mainChartInst = null;
    let subChartInst = null;
    let compareChartInst = null;

    function switchTab(tabName) {
      state.tab = tabName;
      document.querySelectorAll('.tab-view').forEach(el => el.classList.add('hidden'));
      document.getElementById(`view-${tabName}`).classList.remove('hidden');
      document.querySelectorAll('.nav-tab').forEach(btn => {
        if (btn.dataset.tab === tabName) {
          btn.classList.add('bg-indigo-600', 'text-white');
          btn.classList.remove('text-slate-300');
        } else {
          btn.classList.remove('bg-indigo-600', 'text-white');
          btn.classList.add('text-slate-300');
        }
      });
      if (tabName === 'overview') renderOverview();
      if (tabName === 'compare') renderCompare();
      if (tabName === 'patterns') renderPatternsGuide();
      if (tabName === 'journal') { renderAutoBacktest(); renderJournal(); }
      if (tabName === 'detail') renderDetail();
    }

    function selectStock(sym) {
      state.selected = sym;
      state.tablePage = 1;
      if (state.tab !== 'detail') switchTab('detail');
      else renderDetail();
    }

    function renderSidebar() {
      document.getElementById('watchlist-count').textContent = state.watchlist.length;
      const wlBtn = document.getElementById('btn-watchlist-filter');
      wlBtn.classList.toggle('bg-amber-50', state.onlyWatchlist);
      wlBtn.classList.toggle('border-amber-300', state.onlyWatchlist);
      wlBtn.classList.toggle('text-amber-700', state.onlyWatchlist);

      const listEl = document.getElementById('stock-list');
      const q = state.search.trim().toLowerCase();
      const filtered = SYMBOLS.filter(sym => {
        const s = STOCKS[sym];
        if (state.sectorFilter !== 'ALL' && s.sector !== state.sectorFilter) return false;
        if (state.onlyWatchlist && !state.watchlist.includes(sym)) return false;
        if (q && !sym.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q) && !s.sector_th.toLowerCase().includes(q)) return false;
        return true;
      });

      if (filtered.length === 0) {
        listEl.innerHTML = `<div class="p-4 text-center text-xs text-slate-400">ไม่พบหุ้นที่ตรงกับเงื่อนไข</div>`;
        return;
      }

      listEl.innerHTML = filtered.map(sym => {
        const s = STOCKS[sym];
        const active = sym === state.selected;
        const starred = state.watchlist.includes(sym);
        return `
          <button data-sym="${sym}" class="stock-item w-full text-left px-3 py-2.5 rounded-xl flex items-center justify-between transition ${active ? 'bg-indigo-50 border border-indigo-200' : 'hover:bg-slate-50'}">
            <div class="min-w-0 pr-2">
              <div class="flex items-center gap-1.5">
                <span class="font-bold text-sm ${active ? 'text-indigo-700' : 'text-slate-900'}">${sym}</span>
                ${starred ? '<span class="text-amber-500 text-xs">★</span>' : ''}
                <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-100 text-slate-500">${s.sector}</span>
              </div>
              <div class="text-[11px] text-slate-400 truncate">${s.name}</div>
            </div>
            <div class="text-right tabular-nums shrink-0">
              <div class="text-sm font-bold text-slate-900">${fmtNum(s.latestClose)}</div>
              <div class="text-[11px] font-semibold ${colorCls(s.pct1d)}">${fmtPct(s.pct1d)}</div>
            </div>
          </button>
        `;
      }).join('');
    }

    function renderDetail() {
      renderSidebar();
      const s = STOCKS[state.selected];
      document.getElementById('detail-symbol').textContent = s.symbol;
      document.getElementById('detail-sector-badge').textContent = `${s.sector_th} (${s.sector})`;
      document.getElementById('detail-name').textContent = s.name;
      const link = document.getElementById('detail-gfinance-link');
      link.href = s.url;

      const starBtn = document.getElementById('btn-toggle-star');
      const isStarred = state.watchlist.includes(s.symbol);
      starBtn.textContent = isStarred ? '★ กำลังติดตาม' : '☆ ติดตาม';
      starBtn.classList.toggle('bg-amber-50', isStarred);
      starBtn.classList.toggle('text-amber-700', isStarred);
      starBtn.classList.toggle('border-amber-300', isStarred);

      document.getElementById('detail-price').textContent = fmtNum(s.latestClose);
      const asof = document.getElementById('detail-asof');
      if (asof) asof.textContent = s.lastDate ? `ราคาปิดล่าสุด ณ ${s.lastDate}` : 'ราคาปิดล่าสุด';
      const chgSign = s.chg1d > 0 ? '+' : '';
      const chgEl = document.getElementById('detail-change-badge');
      chgEl.className = `text-sm font-semibold tabular-nums mt-0.5 ${colorCls(s.chg1d)}`;
      chgEl.textContent = `${chgSign}${fmtNum(s.chg1d)} (${fmtPct(s.pct1d)}) จากวันก่อนหน้า`;

      document.getElementById('stat-open').textContent = fmtNum(s.open);
      document.getElementById('stat-hl').textContent = `${fmtNum(s.high)} / ${fmtNum(s.low)}`;
      document.getElementById('stat-vol').textContent = Number(s.vol).toLocaleString('en-US');
      document.getElementById('stat-52w').textContent = `${fmtNum(s.l52)} – ${fmtNum(s.h52)}`;
      document.getElementById('stat-mcap').textContent = fmtMcap(s.mcap);

      const s3y = document.getElementById('stat-3y');
      s3y.textContent = fmtPct(s.ret3y);
      s3y.className = `font-bold text-sm tabular-nums mt-0.5 ${colorCls(s.ret3y)}`;

      const setPerf = (id, val) => {
        const el = document.getElementById(id);
        el.textContent = fmtPct(val);
        el.className = `font-bold tabular-nums ${colorCls(val)}`;
      };
      setPerf('perf-1m', s.ret1m);
      setPerf('perf-3m', s.ret3m);
      setPerf('perf-6m', s.ret6m);
      setPerf('perf-1y', s.ret1y);
      document.getElementById('perf-mdd').textContent = fmtPct(s.mdd);
      document.getElementById('perf-winloss').textContent = `${s.upDays} / ${s.downDays}`;

      renderCharts(s);
      document.getElementById('news-symbol-label').textContent = s.symbol;
      const gNewsLink = document.getElementById('news-fallback-link');
      if (gNewsLink) {
        gNewsLink.href = `https://news.google.com/search?q=${encodeURIComponent(s.symbol + ' หุ้น')}&hl=th&gl=TH&ceid=TH:th`;
      }
      renderDetectedPatterns(s);
      renderDailyTable(s);
      if (state.outlookOpen) renderNextDayOutlook(s);
    }

    function renderNextDayOutlook(s) {
      if (!s || !s.hasData) return;
      const card = document.getElementById('next-day-outlook-card');
      card.classList.remove('hidden');
      document.getElementById('outlook-symbol').textContent = s.symbol;

      const closes = s.closes;
      const n = closes.length;
      const last = closes[n - 1];

      // 20-day and 60-day daily return stats
      const rets20 = [];
      for (let i = Math.max(1, n - 20); i < n; i++) {
        rets20.push((closes[i] - closes[i - 1]) / closes[i - 1]);
      }
      const mean20 = rets20.reduce((a, b) => a + b, 0) / rets20.length;
      const sd20 = Math.sqrt(rets20.reduce((a, b) => a + (b - mean20) ** 2, 0) / rets20.length) || 0.01;

      const rets60 = [];
      let up60 = 0, upSum = 0, down60 = 0, downSum = 0;
      for (let i = Math.max(1, n - 60); i < n; i++) {
        const r = (closes[i] - closes[i - 1]) / closes[i - 1];
        rets60.push(r);
        if (r > 0) { up60++; upSum += r; }
        else if (r < 0) { down60++; downSum += r; }
      }
      const winRate = rets60.length ? (up60 / rets60.length) * 100 : 50;
      const avgUp = up60 ? (upSum / up60) * 100 : 0;
      const avgDown = down60 ? (downSum / down60) * 100 : 0;

      // 20-day Support & Resistance
      const s20 = closes.slice(Math.max(0, n - 20));
      const sup20 = Math.min(...s20);
      const res20 = Math.max(...s20);

      // Expected 1SD and 2SD ranges around last close
      const low1 = last * (1 - sd20);
      const high1 = last * (1 + sd20);
      const low2 = last * (1 - 2 * sd20);
      const high2 = last * (1 + 2 * sd20);

      document.getElementById('outlook-range-1sd').textContent = `${fmtNum(low1)} – ${fmtNum(high1)} บาท`;
      document.getElementById('outlook-range-1sd-pct').textContent = `กรอบ ±${(sd20 * 100).toFixed(2)}% จากราคาปิดล่าสุด (${fmtNum(last)})`;
      document.getElementById('outlook-range-2sd').textContent = `${fmtNum(low2)} – ${fmtNum(high2)} บาท`;
      document.getElementById('outlook-range-2sd-pct').textContent = `กรอบผันผวน ±${(sd20 * 200).toFixed(2)}% (กรณีมีแรงซื้อ/ขายแรง)`;
      document.getElementById('outlook-sr-20d').textContent = `รับ ${fmtNum(sup20)} / ต้าน ${fmtNum(res20)} บาท`;
      document.getElementById('outlook-winrate-60d').textContent = `60 วันล่าสุด: ปิดบวก ${winRate.toFixed(0)}% (เฉลี่ย +${avgUp.toFixed(2)}% / ${avgDown.toFixed(2)}%)`;

      // Technical momentum scoring for Next-Day Bias
      let score = 0;
      const reasons = [];
      const ma20v = s.ma20[n - 1], ma50v = s.ma50[n - 1];
      if (ma20v !== null && ma50v !== null) {
        if (last > ma20v && ma20v > ma50v) {
          score += 2;
          reasons.push({ ok: true, text: `ราคา (${fmtNum(last)}) ยืนเหนือ MA20 (${fmtNum(ma20v)}) และ MA50 (${fmtNum(ma50v)}) โครงสร้างขาขึ้น` });
        } else if (last < ma20v && ma20v < ma50v) {
          score -= 2;
          reasons.push({ ok: false, text: `ราคา (${fmtNum(last)}) อยู่ใต้ MA20 (${fmtNum(ma20v)}) และ MA50 (${fmtNum(ma50v)}) แนวโน้มอ่อนแรง` });
        } else {
          reasons.push({ ok: null, text: `ราคาเคลื่อนไหวก้ำกึ่งระหว่างเส้น MA20 (${fmtNum(ma20v)}) และ MA50 (${fmtNum(ma50v)})` });
        }
      }

      const rsiV = s.latestRsi;
      if (rsiV !== null) {
        if (rsiV <= 30) {
          score += 1;
          reasons.push({ ok: true, text: `RSI(14) = ${rsiV.toFixed(1)} เข้าเขต Oversold มีลุ้นเด้งรีบาวด์ระยะสั้น` });
        } else if (rsiV >= 70) {
          score -= 1;
          reasons.push({ ok: false, text: `RSI(14) = ${rsiV.toFixed(1)} เข้าเขต Overbought ระวังแรงขายทำกำไร` });
        } else if (rsiV >= 52) {
          score += 1;
          reasons.push({ ok: true, text: `RSI(14) = ${rsiV.toFixed(1)} อยู่ในโซนโมเมนตัมเชิงบวก (>50)` });
        } else if (rsiV <= 45) {
          score -= 1;
          reasons.push({ ok: false, text: `RSI(14) = ${rsiV.toFixed(1)} โมเมนตัมฝั่งขายยังได้เปรียบ (<45)` });
        } else {
          reasons.push({ ok: null, text: `RSI(14) = ${rsiV.toFixed(1)} อยู่ในโซนสมดุล (45–52)` });
        }
      }

      const h1 = s.macd.hist[n - 1], h0 = s.macd.hist[n - 2];
      if (h1 !== null && h0 !== null) {
        if (h1 > 0 && h1 >= h0) {
          score += 1;
          reasons.push({ ok: true, text: `MACD Histogram เป็นบวกและเพิ่มขึ้น (${h1.toFixed(3)}) แรงส่งขาขึ้นต่อเนื่อง` });
        } else if (h1 < 0 && h1 <= h0) {
          score -= 1;
          reasons.push({ ok: false, text: `MACD Histogram ติดลบและลดลง (${h1.toFixed(3)}) แรงกดดันฝั่งขาย` });
        } else {
          reasons.push({ ok: null, text: `MACD Histogram (${h1.toFixed(3)}) เริ่มชะลอตัว/เปลี่ยนทิศ` });
        }
      }

      const ret3d = ((last - closes[Math.max(0, n - 4)]) / closes[Math.max(0, n - 4)]) * 100;
      if (ret3d > 1.0) {
        score += 1;
        reasons.push({ ok: true, text: `โมเมนตัม 3 วันล่าสุดปรับขึ้น ${fmtPct(ret3d)}` });
      } else if (ret3d < -1.0) {
        score -= 1;
        reasons.push({ ok: false, text: `โมเมนตัม 3 วันล่าสุดอ่อนตัว ${fmtPct(ret3d)}` });
      } else {
        reasons.push({ ok: null, text: `โมเมนตัม 3 วันล่าสุดแกว่งตัวแคบ (${fmtPct(ret3d)})` });
      }

      const sysBias = score >= 2 ? 'UP' : score <= -2 ? 'DOWN' : 'SIDEWAYS';
      state.lastOutlookMeta = {
        symbol: s.symbol,
        basePrice: last,
        low1: Number(low1.toFixed(2)),
        high1: Number(high1.toFixed(2)),
        sysBias,
        score,
        baseDate: s.dates[n - 1]
      };
      document.getElementById('predict-call-select').value = sysBias;

      const badge = document.getElementById('outlook-bias-badge');
      if (score >= 2) {
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700 border border-emerald-200';
        badge.textContent = `▲ แนวโน้มพรุ่งนี้: มีโอกาสขึ้น/แข็งแกร่ง (คะแนน +${score})`;
      } else if (score <= -2) {
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700 border border-rose-200';
        badge.textContent = `▼ แนวโน้มพรุ่งนี้: ระวังอ่อนตัว/ลง (คะแนน ${score})`;
      } else {
        badge.className = 'px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 border border-amber-200';
        badge.textContent = `● แนวโน้มพรุ่งนี้: แกว่งตัวออกข้าง Sideways (คะแนน ${score >= 0 ? '+' + score : score})`;
      }

      document.getElementById('outlook-reasons').innerHTML = reasons.map(r => {
        const cls = r.ok === true ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : r.ok === false ? 'bg-rose-50 border-rose-200 text-rose-800' : 'bg-slate-50 border-slate-200 text-slate-700';
        const icon = r.ok === true ? '▲' : r.ok === false ? '▼' : '●';
        return `<div class="px-3 py-2 rounded-lg border ${cls}">${icon} ${r.text}</div>`;
      }).join('');
    }

    function renderCharts(s) {
      const total = s.dates.length;
      const count = state.range === 'ALL' ? total : Math.min(total, Number(state.range));
      const sliceStart = total - count;

      const labels = s.dates.slice(sliceStart);
      const closes = s.closes.slice(sliceStart);
      const showMa20 = document.getElementById('chk-ma20').checked;
      const showMa50 = document.getElementById('chk-ma50').checked;
      const showMa200 = document.getElementById('chk-ma200').checked;
      const showBB = document.getElementById('chk-bb').checked;
      const showSR = document.getElementById('chk-sr').checked;

      const datasets = [
        {
          label: `${s.symbol} ราคาปิด`,
          data: closes,
          borderColor: '#4f46e5',
          backgroundColor: 'rgba(79, 70, 229, 0.08)',
          borderWidth: 2,
          pointRadius: count <= 70 ? 2 : 0,
          pointHoverRadius: 4,
          fill: true,
          tension: 0.1
        }
      ];

      if (showMa20) datasets.push({ label: 'MA20', data: s.ma20.slice(sliceStart), borderColor: '#f59e0b', borderWidth: 1.5, pointRadius: 0, fill: false });
      if (showMa50) datasets.push({ label: 'MA50', data: s.ma50.slice(sliceStart), borderColor: '#0284c7', borderWidth: 1.5, pointRadius: 0, fill: false });
      if (showMa200) datasets.push({ label: 'MA200', data: s.ma200.slice(sliceStart), borderColor: '#9333ea', borderWidth: 1.5, pointRadius: 0, fill: false });
      if (showBB) {
        datasets.push({ label: 'BB Upper', data: s.bb.upper.slice(sliceStart), borderColor: 'rgba(100,116,139,0.55)', borderDash: [4,4], borderWidth: 1, pointRadius: 0, fill: false });
        datasets.push({ label: 'BB Lower', data: s.bb.lower.slice(sliceStart), borderColor: 'rgba(100,116,139,0.55)', borderDash: [4,4], borderWidth: 1, pointRadius: 0, fill: false });
      }
      if (showSR) {
        const resVal = Math.max(...closes);
        const supVal = Math.min(...closes);
        datasets.push({ label: `แนวต้าน (${fmtNum(resVal)})`, data: new Array(closes.length).fill(resVal), borderColor: 'rgba(225, 29, 72, 0.5)', borderDash: [6, 4], borderWidth: 1.2, pointRadius: 0, fill: false });
        datasets.push({ label: `แนวรับ (${fmtNum(supVal)})`, data: new Array(closes.length).fill(supVal), borderColor: 'rgba(5, 150, 105, 0.5)', borderDash: [6, 4], borderWidth: 1.2, pointRadius: 0, fill: false });
      }

      if (mainChartInst) mainChartInst.destroy();
      mainChartInst = new Chart(document.getElementById('mainChart'), {
        type: 'line',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 12, font: { size: 11 } } },
            tooltip: {
              callbacks: {
                label: (ctx) => `${ctx.dataset.label}: ${fmtNum(ctx.parsed.y)} THB`
              }
            }
          },
          scales: {
            x: { ticks: { maxTicksLimit: 10, font: { size: 10 } }, grid: { display: false } },
            y: { ticks: { font: { size: 11 } }, grid: { color: '#f1f5f9' } }
          }
        }
      });

      // Sub Chart (RSI or MACD)
      if (subChartInst) subChartInst.destroy();
      const subValEl = document.getElementById('sub-latest-val');
      if (state.subIndicator === 'rsi') {
        const rsiData = s.rsi.slice(sliceStart);
        const latestR = rsiData[rsiData.length - 1];
        subValEl.textContent = `RSI(14) ล่าสุด: ${latestR ? latestR.toFixed(2) : '-'}`;
        subChartInst = new Chart(document.getElementById('subChart'), {
          type: 'line',
          data: {
            labels,
            datasets: [
              { label: 'RSI(14)', data: rsiData, borderColor: '#6366f1', borderWidth: 1.8, pointRadius: 0, fill: false },
              { label: 'Overbought (70)', data: new Array(labels.length).fill(70), borderColor: 'rgba(225,29,72,0.45)', borderDash: [4,4], borderWidth: 1, pointRadius: 0 },
              { label: 'Oversold (30)', data: new Array(labels.length).fill(30), borderColor: 'rgba(5,150,105,0.45)', borderDash: [4,4], borderWidth: 1, pointRadius: 0 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { display: false } },
            scales: {
              x: { ticks: { maxTicksLimit: 10, font: { size: 10 } }, grid: { display: false } },
              y: { min: 0, max: 100, ticks: { stepSize: 20, font: { size: 10 } }, grid: { color: '#f1f5f9' } }
            }
          }
        });
      } else {
        const mLine = s.macd.macd.slice(sliceStart);
        const sLine = s.macd.signal.slice(sliceStart);
        const hLine = s.macd.hist.slice(sliceStart);
        const lm = mLine[mLine.length - 1], ls = sLine[sLine.length - 1];
        subValEl.textContent = `MACD: ${lm !== null ? lm.toFixed(3) : '-'} | Signal: ${ls !== null ? ls.toFixed(3) : '-'}`;
        subChartInst = new Chart(document.getElementById('subChart'), {
          data: {
            labels,
            datasets: [
              { type: 'bar', label: 'Histogram', data: hLine, backgroundColor: hLine.map(v => (v >= 0 ? 'rgba(16,185,129,0.5)' : 'rgba(244,63,94,0.5)')) },
              { type: 'line', label: 'MACD', data: mLine, borderColor: '#2563eb', borderWidth: 1.5, pointRadius: 0 },
              { type: 'line', label: 'Signal', data: sLine, borderColor: '#f97316', borderWidth: 1.5, pointRadius: 0 }
            ]
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            interaction: { mode: 'index', intersect: false },
            plugins: { legend: { position: 'top', labels: { boxWidth: 10, font: { size: 10 } } } },
            scales: {
              x: { ticks: { maxTicksLimit: 10, font: { size: 10 } }, grid: { display: false } },
              y: { ticks: { font: { size: 10 } }, grid: { color: '#f1f5f9' } }
            }
          }
        });
      }
    }

    function renderDetectedPatterns(s) {
      const bullCount = s.patterns.filter(p => p.bias === 'bullish').length;
      const bearCount = s.patterns.filter(p => p.bias === 'bearish').length;
      const overallEl = document.getElementById('overall-signal-badge');
      if (bullCount > bearCount) {
        overallEl.className = 'px-3 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-700';
        overallEl.textContent = `ภาพรวม: เชิงบวก (${bullCount} สัญญาณขาขึ้น)`;
      } else if (bearCount > bullCount) {
        overallEl.className = 'px-3 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-700';
        overallEl.textContent = `ภาพรวม: ระมัดระวัง (${bearCount} สัญญาณขาลง)`;
      } else {
        overallEl.className = 'px-3 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700';
        overallEl.textContent = 'ภาพรวม: เป็นกลาง (Neutral)';
      }

      const grid = document.getElementById('detected-patterns-grid');
      grid.innerHTML = s.patterns.map(p => {
        const badge = p.bias === 'bullish'
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
          : p.bias === 'bearish'
          ? 'bg-rose-50 text-rose-700 border-rose-200'
          : 'bg-amber-50 text-amber-700 border-amber-200';
        const tagText = p.bias === 'bullish' ? 'Bullish (ขาขึ้น)' : p.bias === 'bearish' ? 'Bearish (ขาลง)' : 'Neutral (ระวัง)';
        return `
          <div class="p-3.5 rounded-xl border ${badge}">
            <div class="flex items-center justify-between gap-2">
              <span class="font-bold text-sm">${p.name}</span>
              <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-white/80">${tagText}</span>
            </div>
            <p class="text-xs mt-1.5 opacity-90 leading-relaxed">${p.desc}</p>
            <div class="text-[11px] mt-1.5 opacity-75">ช่วงอ้างอิง: ${p.date}</div>
          </div>
        `;
      }).join('');
    }

    function getFilteredTableRows(s) {
      let rows = s.dailyRows.slice();
      if (state.tableDateFilter.trim()) {
        const q = state.tableDateFilter.trim();
        rows = rows.filter(r => r.date.includes(q));
      }
      if (state.tableDirFilter !== 'ALL') {
        rows = rows.filter(r => r.dir === state.tableDirFilter);
      }
      if (state.tableSortDesc) rows.reverse();
      return rows;
    }

    function renderDailyTable(s) {
      const rows = getFilteredTableRows(s);
      const pageSize = 50;
      const totalPages = Math.max(1, Math.ceil(rows.length / pageSize));
      if (state.tablePage > totalPages) state.tablePage = totalPages;
      const start = (state.tablePage - 1) * pageSize;
      const pageRows = rows.slice(start, start + pageSize);

      document.getElementById('table-count-info').textContent = `แสดง ${rows.length} วันทำการ จากทั้งหมด ${s.dailyRows.length} วัน`;
      document.getElementById('pagination-info').textContent = `หน้า ${state.tablePage} จาก ${totalPages} (${rows.length} รายการ)`;
      document.getElementById('btn-prev-page').disabled = state.tablePage <= 1;
      document.getElementById('btn-next-page').disabled = state.tablePage >= totalPages;

      const tbody = document.getElementById('daily-table-body');
      if (pageRows.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-6 text-center text-slate-400">ไม่พบข้อมูลตามตัวกรอง</td></tr>`;
        return;
      }

      tbody.innerHTML = pageRows.map(r => {
        const sign = r.chg > 0 ? '+' : '';
        const badge = r.dir === 'UP'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">▲ ขึ้น</span>'
          : r.dir === 'DOWN'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-50 text-rose-700">▼ ลง</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-slate-100 text-slate-500">● คงที่</span>';
        return `
          <tr class="hover:bg-slate-50/80">
            <td class="py-2 px-3 font-medium text-slate-700">${r.date}</td>
            <td class="py-2 px-3 text-right font-bold text-slate-900">${fmtNum(r.close)}</td>
            <td class="py-2 px-3 text-right font-medium ${colorCls(r.chg)}">${sign}${fmtNum(r.chg)}</td>
            <td class="py-2 px-3 text-right font-medium ${colorCls(r.pct)}">${fmtPct(r.pct)}</td>
            <td class="py-2 px-3 text-center">${badge}</td>
            <td class="py-2 px-3 text-right text-slate-600">${r.ma20 !== null ? fmtNum(r.ma20) : '-'}</td>
            <td class="py-2 px-3 text-right text-slate-600">${r.rsi !== null ? r.rsi.toFixed(1) : '-'}</td>
          </tr>
        `;
      }).join('');
    }

    function exportCSV() {
      const s = STOCKS[state.selected];
      const rows = getFilteredTableRows(s);
      const csv = buildCsv([
        ['Symbol','Date','Close_THB','Change_THB','Change_Pct','Status','MA20','RSI14'],
        ...rows.map(r => [s.symbol, r.date, r.close, r.chg.toFixed(4), r.pct.toFixed(4), r.dir, r.ma20 !== null ? r.ma20.toFixed(4) : '', r.rsi !== null ? r.rsi.toFixed(2) : ''])
      ]);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${s.symbol}_3y_daily.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`ดาวน์โหลดข้อมูล ${s.symbol} (${rows.length} วัน) เรียบร้อย`);
    }

    function renderOverview() {
      const pillsEl = document.getElementById('overview-sector-pills');
      pillsEl.innerHTML = SECTORS.map(sec => {
        const active = state.overviewSector === sec.id;
        return `<button data-osec="${sec.id}" class="osec-pill px-3 py-1 rounded-full text-xs font-semibold transition ${active ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'}">${sec.label}</button>`;
      }).join('');

      const q = state.overviewSearch.trim().toLowerCase();
      let list = SYMBOLS.map(sym => STOCKS[sym]).filter(s => {
        if (state.overviewSector !== 'ALL' && s.sector !== state.overviewSector) return false;
        if (q && !s.symbol.toLowerCase().includes(q) && !s.name.toLowerCase().includes(q)) return false;
        return true;
      });

      const sortBy = state.overviewSort;
      list.sort((a, b) => {
        if (sortBy === 'ret3y_desc') return b.ret3y - a.ret3y;
        if (sortBy === 'ret3y_asc') return a.ret3y - b.ret3y;
        if (sortBy === 'chg1d_desc') return b.pct1d - a.pct1d;
        if (sortBy === 'rsi_asc') return (a.latestRsi || 50) - (b.latestRsi || 50);
        if (sortBy === 'rsi_desc') return (b.latestRsi || 50) - (a.latestRsi || 50);
        if (sortBy === 'mcap_desc') return b.mcap - a.mcap;
        return 0;
      });

      const tbody = document.getElementById('overview-table-body');
      tbody.innerHTML = list.map(s => {
        const p0 = s.patterns[0] || { bias: 'neutral', name: 'ไม่มีข้อมูล' };
        const pBadge = p0.bias === 'bullish' ? 'bg-emerald-50 text-emerald-700' : p0.bias === 'bearish' ? 'bg-rose-50 text-rose-700' : 'bg-slate-100 text-slate-600';
        return `
          <tr data-sym="${s.symbol}" class="overview-row cursor-pointer hover:bg-indigo-50/40 transition">
            <td class="py-2.5 px-3">
              <div class="font-bold text-indigo-700">${s.symbol}</div>
              <div class="text-[11px] text-slate-400 truncate max-w-[160px]">${s.name}</div>
            </td>
            <td class="py-2.5 px-3 text-xs text-slate-600">${s.sector_th}</td>
            <td class="py-2.5 px-3 text-right font-bold text-slate-900">${fmtNum(s.latestClose)}</td>
            <td class="py-2.5 px-3 text-right font-semibold ${colorCls(s.pct1d)}">${fmtPct(s.pct1d)}</td>
            <td class="py-2.5 px-3 text-right font-semibold ${colorCls(s.ret1y)}">${fmtPct(s.ret1y)}</td>
            <td class="py-2.5 px-3 text-right font-bold ${colorCls(s.ret3y)}">${fmtPct(s.ret3y)}</td>
            <td class="py-2.5 px-3 text-right font-medium ${s.latestRsi >= 70 ? 'text-rose-600 font-bold' : s.latestRsi <= 30 ? 'text-emerald-600 font-bold' : 'text-slate-700'}">${s.latestRsi ? s.latestRsi.toFixed(1) : '-'}</td>
            <td class="py-2.5 px-3 text-right text-xs text-slate-500">${fmtNum(s.l52)}–${fmtNum(s.h52)}</td>
            <td class="py-2.5 px-3"><span class="px-2 py-0.5 rounded-full text-[11px] font-medium ${pBadge}">${p0.name.split('(')[0].trim()}</span></td>
          </tr>
        `;
      }).join('');
    }

    function initCompareSelects() {
      const ids = ['cmp-1', 'cmp-2', 'cmp-3', 'cmp-4'];
      ids.forEach((id, idx) => {
        const sel = document.getElementById(id);
        sel.innerHTML = SYMBOLS.map(sym => `<option value="${sym}" ${state.compareSymbols[idx] === sym ? 'selected' : ''}>${sym} — ${STOCKS[sym].sector_th}</option>`).join('');
      });
    }

    function renderCompare() {
      const colors = ['#4f46e5', '#059669', '#d97706', '#e11d48'];
      const syms = ['cmp-1', 'cmp-2', 'cmp-3', 'cmp-4'].map(id => document.getElementById(id).value);
      state.compareSymbols = syms;

      // Use KBANK dates as reference calendar
      const refDates = STOCKS['KBANK'].dates;
      const count = state.compareRange === 'ALL' ? refDates.length : Math.min(refDates.length, Number(state.compareRange));
      const labels = refDates.slice(refDates.length - count);

      const datasets = [];
      const tableRows = [];

      syms.forEach((sym, i) => {
        const s = STOCKS[sym];
        const map = {};
        for (let k = 0; k < s.dates.length; k++) map[s.dates[k]] = s.closes[k];
        // align to labels carrying forward if missing (e.g. CPAXT/GULF)
        const aligned = [];
        let lastVal = null;
        for (const d of labels) {
          if (map[d] !== undefined) lastVal = map[d];
          aligned.push(lastVal);
        }
        const firstValid = aligned.find(v => v !== null) || s.closes[0];
        const norm = aligned.map(v => v !== null ? ((v - firstValid) / firstValid) * 100 : null);
        const validPrices = aligned.filter(v => v !== null);
        const periodRet = norm[norm.length - 1] || 0;
        const mdd = calcMaxDrawdown(validPrices);
        const vol = calcAnnVol(validPrices);

        datasets.push({
          label: `${sym} (${fmtPct(periodRet)})`,
          data: norm,
          borderColor: colors[i],
          borderWidth: 2,
          pointRadius: 0,
          fill: false,
          tension: 0.1
        });

        tableRows.push({ sym, startP: firstValid, endP: s.latestClose, periodRet, mdd, vol, rsi: s.latestRsi, color: colors[i] });
      });

      if (compareChartInst) compareChartInst.destroy();
      compareChartInst = new Chart(document.getElementById('compareChart'), {
        type: 'line',
        data: { labels, datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          interaction: { mode: 'index', intersect: false },
          plugins: {
            legend: { position: 'top', labels: { boxWidth: 12, font: { size: 12 } } },
            tooltip: { callbacks: { label: (ctx) => `${ctx.dataset.label.split(' ')[0]}: ${fmtPct(ctx.parsed.y)}` } }
          },
          scales: {
            x: { ticks: { maxTicksLimit: 10, font: { size: 10 } }, grid: { display: false } },
            y: { ticks: { callback: v => v + '%', font: { size: 11 } }, grid: { color: '#f1f5f9' } }
          }
        }
      });

      document.getElementById('compare-table-body').innerHTML = tableRows.map(r => `
        <tr>
          <td class="py-2.5 px-3 font-bold" style="color:${r.color}">${r.sym}</td>
          <td class="py-2.5 px-3 text-right">${fmtNum(r.startP)}</td>
          <td class="py-2.5 px-3 text-right font-bold">${fmtNum(r.endP)}</td>
          <td class="py-2.5 px-3 text-right font-bold ${colorCls(r.periodRet)}">${fmtPct(r.periodRet)}</td>
          <td class="py-2.5 px-3 text-right text-rose-600">${fmtPct(r.mdd)}</td>
          <td class="py-2.5 px-3 text-right text-slate-600">${r.vol.toFixed(1)}%</td>
          <td class="py-2.5 px-3 text-right text-slate-700">${r.rsi ? r.rsi.toFixed(1) : '-'}</td>
        </tr>
      `).join('');
    }

    function renderPatternsGuide() {
      const guideItems = [
        {
          id: 'golden_cross',
          matchIds: ['golden_cross', 'uptrend_ma'],
          title: 'Golden Cross & Bullish Alignment',
          bias: 'ขาขึ้น (Bullish)',
          desc: 'เกิดเมื่อเส้นค่าเฉลี่ยระยะกลาง (MA50) ตัดขึ้นเหนือเส้นระยะยาว (MA200) หรือราคายืนเหนือทั้ง MA50 และ MA200 สะท้อนแรงซื้อต่อเนื่องระยะยาว',
          svg: `<svg viewBox="0 0 220 90" class="w-full h-24 bg-slate-50 rounded-lg border border-slate-100"><path d="M10,70 Q80,65 140,45 T210,25" fill="none" stroke="#9333ea" stroke-width="2" stroke-dasharray="4 3"/><path d="M10,80 Q75,75 115,48 T210,12" fill="none" stroke="#0284c7" stroke-width="2.5"/><circle cx="118" cy="48" r="5" fill="#10b981"/><text x="126" y="45" font-size="9" fill="#059669" font-weight="bold">Golden Cross</text></svg>`
        },
        {
          id: 'death_cross',
          matchIds: ['death_cross', 'downtrend_ma'],
          title: 'Death Cross & Bearish Alignment',
          bias: 'ขาลง (Bearish)',
          desc: 'เกิดเมื่อเส้น MA50 ตัดลงใต้ MA200 หรือราคาอยู่ใต้เส้นค่าเฉลี่ยหลักทั้งสองเส้น บ่งชี้แรงขายครอบงำและแนวโน้มอ่อนแอ',
          svg: `<svg viewBox="0 0 220 90" class="w-full h-24 bg-slate-50 rounded-lg border border-slate-100"><path d="M10,25 Q80,30 140,48 T210,65" fill="none" stroke="#9333ea" stroke-width="2" stroke-dasharray="4 3"/><path d="M10,15 Q75,20 115,46 T210,80" fill="none" stroke="#0284c7" stroke-width="2.5"/><circle cx="112" cy="44" r="5" fill="#e11d48"/><text x="122" y="42" font-size="9" fill="#e11d48" font-weight="bold">Death Cross</text></svg>`
        },
        {
          id: 'double_bottom',
          matchIds: ['double_bottom'],
          title: 'Double Bottom (ฐานคู่ W-Shape)',
          bias: 'กลับตัวขึ้น (Bullish Reversal)',
          desc: 'ราคาลงมาทดสอบแนวรับสำคัญ 2 ครั้งใกล้ระดับเดิมแล้วไม่หลุด ก่อนดีดตัวทะลุยอดกลาง (Neckline) เป็นสัญญาณกลับตัวขึ้น',
          svg: `<svg viewBox="0 0 220 90" class="w-full h-24 bg-slate-50 rounded-lg border border-slate-100"><line x1="15" y1="72" x2="205" y2="72" stroke="#10b981" stroke-width="1.5" stroke-dasharray="4 3"/><polyline points="15,25 55,70 105,40 150,70 205,20" fill="none" stroke="#4f46e5" stroke-width="2.5"/><text x="85" y="84" font-size="9" fill="#059669" font-weight="bold">Support Zone</text></svg>`
        },
        {
          id: 'double_top',
          matchIds: ['double_top'],
          title: 'Double Top (ยอดคู่ M-Shape)',
          bias: 'กลับตัวลง (Bearish Reversal)',
          desc: 'ราคาขึ้นไปทดสอบแนวต้านสำคัญ 2 ครั้งแล้วไม่ผ่าน เกิดแรงขายกดดันให้หลุดฐานกลาง (Neckline) เตือนการกลับตัวลง',
          svg: `<svg viewBox="0 0 220 90" class="w-full h-24 bg-slate-50 rounded-lg border border-slate-100"><line x1="15" y1="18" x2="205" y2="18" stroke="#e11d48" stroke-width="1.5" stroke-dasharray="4 3"/><polyline points="15,72 55,20 105,52 150,20 205,75" fill="none" stroke="#4f46e5" stroke-width="2.5"/><text x="80" y="13" font-size="9" fill="#e11d48" font-weight="bold">Resistance Zone</text></svg>`
        },
        {
          id: 'asc_triangle',
          matchIds: ['asc_triangle', 'breakout_res'],
          title: 'Ascending Triangle / Breakout แนวต้าน',
          bias: 'ขาขึ้น (Bullish Continuation)',
          desc: 'แนวต้านด้านบนราบเรียบแต่จุดต่ำสุดยกสูงขึ้นเรื่อยๆ สะท้อนแรงซื้อที่พร้อมดันราคาทะลุแนวต้าน (Breakout)',
          svg: `<svg viewBox="0 0 220 90" class="w-full h-24 bg-slate-50 rounded-lg border border-slate-100"><line x1="20" y1="26" x2="180" y2="26" stroke="#e11d48" stroke-width="1.5" stroke-dasharray="4 3"/><line x1="20" y1="78" x2="170" y2="28" stroke="#10b981" stroke-width="1.5" stroke-dasharray="4 3"/><polyline points="20,75 50,28 80,58 115,28 140,40 165,26 205,12" fill="none" stroke="#4f46e5" stroke-width="2.5"/></svg>`
        },
        {
          id: 'rsi_signals',
          matchIds: ['rsi_os', 'rsi_ob', 'macd_bull', 'macd_bear'],
          title: 'สัญญาณโมเมนตัม (RSI Extreme & MACD Crossover)',
          bias: 'จังหวะเข้า/ออกระยะสั้น',
          desc: 'RSI < 30 (Oversold) มักเกิดจังหวะเด้งกลับ ส่วน RSI > 70 (Overbought) ระวังแรงขายทำกำไร รวมถึง MACD ตัดขึ้น/ลง Signal Line',
          svg: `<svg viewBox="0 0 220 90" class="w-full h-24 bg-slate-50 rounded-lg border border-slate-100"><line x1="10" y1="25" x2="210" y2="25" stroke="#e11d48" stroke-width="1" stroke-dasharray="3 3"/><line x1="10" y1="65" x2="210" y2="65" stroke="#10b981" stroke-width="1" stroke-dasharray="3 3"/><path d="M10,45 Q45,15 80,45 T145,75 T210,30" fill="none" stroke="#6366f1" stroke-width="2.5"/><text x="14" y="21" font-size="8" fill="#e11d48">OB (70)</text><text x="14" y="76" font-size="8" fill="#059669">OS (30)</text></svg>`
        }
      ];

      const grid = document.getElementById('patterns-guide-grid');
      grid.innerHTML = guideItems.map(g => {
        const matched = SYMBOLS.filter(sym => STOCKS[sym].patterns.some(p => g.matchIds.includes(p.id)));
        const chips = matched.length
          ? matched.map(sym => `<button data-sym="${sym}" class="pattern-stock-chip px-2 py-0.5 text-xs font-semibold rounded-md bg-indigo-50 text-indigo-700 hover:bg-indigo-100 transition">${sym}</button>`).join(' ')
          : '<span class="text-xs text-slate-400">ไม่มีหุ้นที่เข้าเกณฑ์นี้ ณ วันล่าสุด</span>';
        return `
          <div class="p-4 rounded-2xl border border-slate-200 bg-white space-y-2.5">
            <div class="flex items-center justify-between gap-2">
              <h3 class="font-bold text-sm text-slate-900">${g.title}</h3>
              <span class="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">${g.bias}</span>
            </div>
            ${g.svg}
            <p class="text-xs text-slate-600 leading-relaxed">${g.desc}</p>
            <div class="pt-2 border-t border-slate-100">
              <div class="text-[11px] font-semibold text-slate-500 mb-1.5">หุ้นที่ตรวจพบล่าสุด (${matched.length}):</div>
              <div class="flex flex-wrap gap-1.5">${chips}</div>
            </div>
          </div>
        `;
      }).join('');
    }

    // Event Listeners
    document.querySelectorAll('.nav-tab').forEach(btn => {
      btn.addEventListener('click', () => switchTab(btn.dataset.tab));
    });

    document.getElementById('sidebar-search').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderSidebar();
    });

    document.getElementById('sidebar-sector').addEventListener('change', (e) => {
      state.sectorFilter = e.target.value;
      renderSidebar();
    });

    document.getElementById('btn-watchlist-filter').addEventListener('click', () => {
      state.onlyWatchlist = !state.onlyWatchlist;
      renderSidebar();
    });

    document.getElementById('stock-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.stock-item');
      if (btn) selectStock(btn.dataset.sym);
    });

    document.getElementById('btn-next-day-outlook').addEventListener('click', () => {
      state.outlookOpen = !state.outlookOpen;
      const card = document.getElementById('next-day-outlook-card');
      if (state.outlookOpen) {
        renderNextDayOutlook(STOCKS[state.selected]);
        card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      } else {
        card.classList.add('hidden');
      }
    });

    document.getElementById('btn-close-outlook').addEventListener('click', () => {
      state.outlookOpen = false;
      document.getElementById('next-day-outlook-card').classList.add('hidden');
    });

    document.getElementById('btn-toggle-star').addEventListener('click', () => {
      const sym = state.selected;
      const idx = state.watchlist.indexOf(sym);
      if (idx >= 0) {
        state.watchlist.splice(idx, 1);
        showToast(`นำ ${sym} ออกจากรายการโปรดแล้ว`);
      } else {
        state.watchlist.push(sym);
        showToast(`เพิ่ม ${sym} ในรายการโปรดแล้ว`);
      }
      saveWatchlist();
      renderDetail();
    });

    document.querySelectorAll('.range-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.range = btn.dataset.range;
        document.querySelectorAll('.range-btn').forEach(b => {
          b.classList.remove('bg-white', 'text-indigo-600', 'shadow-sm');
          b.classList.add('text-slate-600');
        });
        btn.classList.add('bg-white', 'text-indigo-600', 'shadow-sm');
        btn.classList.remove('text-slate-600');
        renderCharts(STOCKS[state.selected]);
      });
    });

    ['chk-ma20', 'chk-ma50', 'chk-ma200', 'chk-bb', 'chk-sr'].forEach(id => {
      document.getElementById(id).addEventListener('change', () => renderCharts(STOCKS[state.selected]));
    });

    document.querySelectorAll('.sub-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.subIndicator = btn.dataset.sub;
        document.querySelectorAll('.sub-btn').forEach(b => {
          b.classList.remove('bg-indigo-50', 'text-indigo-700');
          b.classList.add('text-slate-500');
        });
        btn.classList.add('bg-indigo-50', 'text-indigo-700');
        btn.classList.remove('text-slate-500');
        renderCharts(STOCKS[state.selected]);
      });
    });

    document.getElementById('table-date-filter').addEventListener('input', (e) => {
      state.tableDateFilter = e.target.value;
      state.tablePage = 1;
      renderDailyTable(STOCKS[state.selected]);
    });

    document.getElementById('table-dir-filter').addEventListener('change', (e) => {
      state.tableDirFilter = e.target.value;
      state.tablePage = 1;
      renderDailyTable(STOCKS[state.selected]);
    });

    document.getElementById('btn-sort-table').addEventListener('click', (e) => {
      state.tableSortDesc = !state.tableSortDesc;
      e.target.textContent = state.tableSortDesc ? 'เรียง: ล่าสุดก่อน ↓' : 'เรียง: เก่าสุดก่อน ↑';
      state.tablePage = 1;
      renderDailyTable(STOCKS[state.selected]);
    });

    document.getElementById('btn-prev-page').addEventListener('click', () => {
      if (state.tablePage > 1) {
        state.tablePage--;
        renderDailyTable(STOCKS[state.selected]);
      }
    });

    document.getElementById('btn-next-page').addEventListener('click', () => {
      state.tablePage++;
      renderDailyTable(STOCKS[state.selected]);
    });

    document.getElementById('btn-export-csv').addEventListener('click', exportCSV);

    document.getElementById('overview-search').addEventListener('input', (e) => {
      state.overviewSearch = e.target.value;
      renderOverview();
    });

    document.getElementById('overview-sort').addEventListener('change', (e) => {
      state.overviewSort = e.target.value;
      renderOverview();
    });

    document.getElementById('overview-sector-pills').addEventListener('click', (e) => {
      const btn = e.target.closest('.osec-pill');
      if (btn) {
        state.overviewSector = btn.dataset.osec;
        renderOverview();
      }
    });

    document.getElementById('overview-table-body').addEventListener('click', (e) => {
      const row = e.target.closest('.overview-row');
      if (row) selectStock(row.dataset.sym);
    });

    document.querySelectorAll('.cmp-select').forEach(sel => {
      sel.addEventListener('change', renderCompare);
    });

    document.querySelectorAll('.crange-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        state.compareRange = btn.dataset.crange;
        document.querySelectorAll('.crange-btn').forEach(b => {
          b.classList.remove('bg-white', 'text-indigo-600', 'shadow-sm');
          b.classList.add('text-slate-600');
        });
        btn.classList.add('bg-white', 'text-indigo-600', 'shadow-sm');
        btn.classList.remove('text-slate-600');
        renderCompare();
      });
    });

    document.getElementById('patterns-guide-grid').addEventListener('click', (e) => {
      const chip = e.target.closest('.pattern-stock-chip');
      if (chip) selectStock(chip.dataset.sym);
    });

    function saveCurrentPrediction() {
      const s = STOCKS[state.selected];
      if (!state.lastOutlookMeta || state.lastOutlookMeta.symbol !== s.symbol) {
        renderNextDayOutlook(s);
      }
      const m = state.lastOutlookMeta;
      const userCall = document.getElementById('predict-call-select').value;
      const targetVal = document.getElementById('predict-target-input').value.trim();
      const noteVal = document.getElementById('predict-note-input').value.trim();
      const nowStr = formatLocalDateTime();

      const entry = {
        id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
        symbol: s.symbol,
        savedAt: nowStr,
        baseDate: m.baseDate,
        basePrice: m.basePrice,
        low1: m.low1,
        high1: m.high1,
        sysBias: m.sysBias,
        userCall,
        targetPrice: targetVal ? Number(targetVal) : null,
        note: noteVal,
        actualPrice: null,
        status: 'PENDING'
      };
      state.predictions.unshift(entry);
      savePredictions();
      document.getElementById('predict-target-input').value = '';
      document.getElementById('predict-note-input').value = '';
      showToast(`บันทึกการเก็ง ${s.symbol} (${userCall === 'UP' ? 'ขึ้น' : userCall === 'DOWN' ? 'ลง' : 'แกว่งตัว'}) แล้ว`);
    }

    function renderJournal() {
      const total = state.predictions.length;
      const wins = state.predictions.filter(p => p.status === 'WIN').length;
      const losses = state.predictions.filter(p => p.status === 'LOSS').length;
      const decided = wins + losses;
      document.getElementById('j-stat-total').textContent = total;
      document.getElementById('j-stat-wins').textContent = wins;
      document.getElementById('j-stat-losses').textContent = losses;
      document.getElementById('j-stat-winrate').textContent = decided > 0 ? ((wins / decided) * 100).toFixed(1) + '%' : '-';

      const filtered = state.predictions.filter(p => state.journalFilter === 'ALL' || p.status === state.journalFilter);
      const tbody = document.getElementById('journal-table-body');
      if (filtered.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" class="py-8 text-center text-slate-400">ยังไม่มีรายการบันทึกผลการเก็ง — กดปุ่ม "🔮 แนวโน้มพรุ่งนี้ & กรอบราคา" ในหน้าวิเคราะห์รายตัวเพื่อบันทึกได้เลย</td></tr>`;
        return;
      }

      tbody.innerHTML = filtered.map(p => {
        const callBadge = p.userCall === 'UP'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700">▲ เก็งขึ้น</span>'
          : p.userCall === 'DOWN'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700">▼ เก็งลง</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700">● แกว่งตัว</span>';

        const statusBadge = p.status === 'WIN'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800">🎯 แม่น</span>'
          : p.status === 'LOSS'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-100 text-rose-800">🤡 มั่ว</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-600">⏳ รอผล</span>';

        const actualDiff = p.actualPrice !== null ? ((p.actualPrice - p.basePrice) / p.basePrice) * 100 : null;
        return `
          <tr class="hover:bg-slate-50/70">
            <td class="py-2.5 px-3">
              <button data-sym="${p.symbol}" class="j-open-sym font-bold text-indigo-700 hover:underline">${p.symbol}</button>
              <div class="text-[11px] text-slate-400">${p.savedAt}</div>
            </td>
            <td class="py-2.5 px-3 text-right font-bold">${fmtNum(p.basePrice)}</td>
            <td class="py-2.5 px-3 text-right text-xs text-slate-600">${fmtNum(p.low1)}–${fmtNum(p.high1)}</td>
            <td class="py-2.5 px-3">
              ${callBadge}
              ${p.targetPrice ? `<div class="text-[11px] text-slate-500 mt-0.5">เป้า: ${fmtNum(p.targetPrice)}</div>` : ''}
            </td>
            <td class="py-2.5 px-3 text-xs text-slate-600 max-w-[180px]">${escHtml(p.note || '-')}</td>
            <td class="py-2.5 px-3">
              <div class="flex items-center gap-1.5 flex-wrap">
                ${statusBadge}
                ${actualDiff !== null ? `<span class="text-xs font-bold ${colorCls(actualDiff)}">${fmtNum(p.actualPrice)} (${fmtPct(actualDiff)})</span>` : ''}
              </div>
              <div class="flex items-center gap-1 mt-1.5">
                <input data-id="${p.id}" type="number" step="0.01" value="${p.actualPrice !== null ? p.actualPrice : ''}" placeholder="ราคาปิดจริง" class="j-actual-input w-24 px-2 py-1 text-[11px] bg-slate-50 border border-slate-200 rounded" />
                <button data-id="${p.id}" data-st="WIN" class="j-set-status px-1.5 py-1 text-[11px] rounded bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-semibold">🎯 แม่น</button>
                <button data-id="${p.id}" data-st="LOSS" class="j-set-status px-1.5 py-1 text-[11px] rounded bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold">🤡 มั่ว</button>
              </div>
            </td>
            <td class="py-2.5 px-3 text-center">
              <button data-id="${p.id}" class="j-del-btn px-2 py-1 text-[11px] rounded bg-slate-100 hover:bg-rose-100 text-slate-600 hover:text-rose-700">ลบ</button>
            </td>
          </tr>
        `;
      }).join('');
    }

    function exportJournalCSV() {
      if (state.predictions.length === 0) {
        showToast('ยังไม่มีรายการบันทึกให้ส่งออก');
        return;
      }
      const csv = buildCsv([
        ['ID','Symbol','SavedAt','BaseDate','BasePrice','Range1SD_Low','Range1SD_High','SystemBias','UserCall','TargetPrice','ActualPrice','Status','Note'],
        ...state.predictions.map(p => [
          p.id, p.symbol, p.savedAt, p.baseDate, p.basePrice, p.low1, p.high1,
          p.sysBias, p.userCall, p.targetPrice ?? '', p.actualPrice ?? '', p.status,
          p.note || ''
        ])
      ]);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'set100_prediction_journal.csv';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('ส่งออกสมุดบันทึกผลการเก็ง (CSV) แล้ว');
    }

    document.getElementById('btn-save-prediction').addEventListener('click', saveCurrentPrediction);
    document.getElementById('journal-status-filter').addEventListener('change', (e) => {
      state.journalFilter = e.target.value;
      renderJournal();
    });
    document.getElementById('btn-export-journal').addEventListener('click', exportJournalCSV);

    document.getElementById('journal-table-body').addEventListener('click', (e) => {
      const openBtn = e.target.closest('.j-open-sym');
      if (openBtn) { selectStock(openBtn.dataset.sym); return; }

      const stBtn = e.target.closest('.j-set-status');
      if (stBtn) {
        const item = state.predictions.find(x => x.id === stBtn.dataset.id);
        if (item) {
          item.status = stBtn.dataset.st;
          savePredictions();
          renderJournal();
          showToast(`อัปเดตสถานะ ${item.symbol} เรียบร้อย`);
        }
        return;
      }

      const delBtn = e.target.closest('.j-del-btn');
      if (delBtn) {
        state.predictions = state.predictions.filter(x => x.id !== delBtn.dataset.id);
        savePredictions();
        renderJournal();
        showToast('ลบรายการบันทึกแล้ว');
      }
    });

    document.getElementById('journal-table-body').addEventListener('change', (e) => {
      const inp = e.target.closest('.j-actual-input');
      if (!inp) return;
      const item = state.predictions.find(x => x.id === inp.dataset.id);
      if (!item) return;
      const val = parseFloat(inp.value);
      if (isNaN(val)) {
        item.actualPrice = null;
        item.status = 'PENDING';
      } else {
        item.actualPrice = val;
        if (item.userCall === 'UP') item.status = val > item.basePrice ? 'WIN' : 'LOSS';
        else if (item.userCall === 'DOWN') item.status = val < item.basePrice ? 'WIN' : 'LOSS';
        else item.status = (val >= item.low1 && val <= item.high1) ? 'WIN' : 'LOSS';
      }
      savePredictions();
      renderJournal();
    });



    async function fetchViaRss2Json(query) {
      try {
        const rssUrl = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=th&gl=TH&ceid=TH:th`;
        const apiUrl = `https://api.rss2json.com/v1/api.json?rss_url=${encodeURIComponent(rssUrl)}`;
        const res = await fetch(apiUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (data.status !== 'ok' || !Array.isArray(data.items)) throw new Error('RSS2JSON error');
        return data.items.slice(0, 10).map(item => ({
          title: item.title || '',
          url: item.link || '#',
          source: item.author || 'Google News',
          date: (item.pubDate || '').slice(0, 16)
        }));
      } catch (err) {
        throw err;
      }
    }

    async function fetchViaGdelt(query) {
      try {
        const apiUrl = `https://api.gdeltproject.org/api/v2/doc/doc?query=${encodeURIComponent(query)}&mode=ArtList&maxrecords=10&format=json&sort=DateDesc`;
        const res = await fetch(apiUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!data || !Array.isArray(data.articles)) return [];
        return data.articles.slice(0, 10).map(a => ({
          title: a.title || '',
          url: a.url || '#',
          source: a.domain || 'GDELT',
          date: a.seendate ? `${a.seendate.slice(0,4)}-${a.seendate.slice(4,6)}-${a.seendate.slice(6,8)}` : ''
        }));
      } catch (err) {
        return [];
      }
    }

    async function fetchFreeNews() {
      const btn = document.getElementById('btn-fetch-news');
      const statusBar = document.getElementById('news-status-bar');
      const statusText = document.getElementById('news-status-text');
      const sentBadge = document.getElementById('news-sentiment-badge');
      const listEl = document.getElementById('news-list');

      const s = STOCKS[state.selected];
      const scope = document.getElementById('news-scope-select').value;
      const sourcePref = document.getElementById('news-source-select').value;

      const rssQuery = scope === 'SET' ? 'ตลาดหุ้นไทย SET หุ้น' : `${s.symbol} หุ้น OR ${s.name.split(' ')[0]}`;
      const gdeltQuery = scope === 'SET' ? '("SET Index" OR "Thai stock" OR "ตลาดหลักทรัพย์")' : `("${s.symbol}" OR "${s.name.split(' ')[0]}") AND (Thailand OR SET OR stock OR หุ้น)`;

      btn.disabled = true;
      btn.textContent = '⏳ กำลังดึงข่าว...';
      statusBar.classList.remove('hidden');
      statusText.textContent = 'กำลังเชื่อมต่อแหล่งข่าวฟรี...';
      sentBadge.textContent = '';
      sentBadge.className = 'px-2.5 py-0.5 rounded-full font-bold';

      let articles = [];
      let usedSource = '';
      let errMsg = '';

      try {
        if (sourcePref === 'RSS2JSON' || sourcePref === 'AUTO') {
          try {
            articles = await fetchViaRss2Json(rssQuery);
            usedSource = 'Google News (ไทย)';
          } catch (e) {
            errMsg = e.message;
            if (sourcePref === 'AUTO') {
              articles = await fetchViaGdelt(gdeltQuery);
              usedSource = 'GDELT Global News (สำรอง)';
            } else {
              throw e;
            }
          }
        } else {
          articles = await fetchViaGdelt(gdeltQuery);
          usedSource = 'GDELT Global News';
        }
      } catch (e) {
        errMsg = e.message || 'ไม่สามารถเชื่อมต่อแหล่งข่าวได้';
      }

      btn.disabled = false;
      btn.textContent = '🔄 ดึงข่าวล่าสุดฟรี';

      const fallbackUrl = `https://news.google.com/search?q=${encodeURIComponent(rssQuery)}&hl=th&gl=TH&ceid=TH:th`;

      if (!articles || articles.length === 0) {
        statusText.textContent = errMsg ? `ดึงข่าวไม่สำเร็จ (${errMsg})` : 'ไม่พบข่าวล่าสุดในช่วงนี้';
        sentBadge.textContent = 'ไม่มีข้อมูล';
        sentBadge.className = 'px-2.5 py-0.5 rounded-full font-bold bg-slate-200 text-slate-600';
        listEl.innerHTML = `
          <div class="col-span-full py-5 text-center text-xs text-slate-500 space-y-2">
            <div>${errMsg ? 'แหล่งข่าวฟรีอาจถูกจำกัดความถี่ชั่วคราว ลองกดใหม่อีกครั้งหรือเปิดดูข่าวโดยตรง:' : 'ไม่พบพาดหัวข่าวในช่วงนี้ คุณสามารถเปิดค้นหาข่าวโดยตรงได้ที่:'}</div>
            <a href="${escHtml(safeHttpUrl(fallbackUrl) || 'https://news.google.com/')}" target="_blank" rel="noopener noreferrer" class="inline-block px-3 py-1.5 rounded-lg bg-indigo-50 text-indigo-700 font-semibold hover:bg-indigo-100">เปิด Google News (${scope === 'SET' ? 'ตลาดหุ้นไทย' : escHtml(s.symbol)}) ↗</a>
          </div>
        `;
        return;
      }

      let totalTone = 0;
      articles.forEach(a => { a.tone = scoreHeadline(a.title); totalTone += a.tone; });

      statusText.textContent = `พบ ${articles.length} ข่าวล่าสุด จาก ${usedSource}`;
      if (totalTone > 0) {
        sentBadge.textContent = `โทนข่าว: เชิงบวก (+${totalTone})`;
        sentBadge.className = 'px-2.5 py-0.5 rounded-full font-bold bg-emerald-100 text-emerald-700';
      } else if (totalTone < 0) {
        sentBadge.textContent = `โทนข่าว: เชิงลบ (${totalTone})`;
        sentBadge.className = 'px-2.5 py-0.5 rounded-full font-bold bg-rose-100 text-rose-700';
      } else {
        sentBadge.textContent = 'โทนข่าว: เป็นกลาง (0)';
        sentBadge.className = 'px-2.5 py-0.5 rounded-full font-bold bg-slate-200 text-slate-700';
      }

      listEl.innerHTML = articles.map(a => {
        const tBadge = a.tone > 0
          ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-emerald-50 text-emerald-700">บวก</span>'
          : a.tone < 0
          ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-rose-50 text-rose-700">ลบ</span>'
          : '<span class="px-1.5 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-500">กลาง</span>';
        const href = safeHttpUrl(a.url);
        const title = escHtml(a.title);
        const source = escHtml(a.source);
        const date = escHtml(a.date);
        if (!href) {
          return `
          <div class="block p-3 rounded-xl border border-slate-200 space-y-1">
            <div class="flex items-start justify-between gap-2">
              <span class="text-xs font-bold text-slate-800 leading-snug line-clamp-2">${title}</span>
              ${tBadge}
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-400">
              <span class="truncate max-w-[180px]">${source}</span>
              <span>${date}</span>
            </div>
          </div>`;
        }
        return `
          <a href="${escHtml(href)}" target="_blank" rel="noopener noreferrer" class="block p-3 rounded-xl border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50/30 transition space-y-1">
            <div class="flex items-start justify-between gap-2">
              <span class="text-xs font-bold text-slate-800 leading-snug line-clamp-2">${title}</span>
              ${tBadge}
            </div>
            <div class="flex items-center justify-between text-[11px] text-slate-400">
              <span class="truncate max-w-[180px]">${source}</span>
              <span>${date}</span>
            </div>
          </a>
        `;
      }).join('');
    }

    document.getElementById('btn-fetch-news').addEventListener('click', fetchFreeNews);

    let showAll5d = false;


    function render5dScanner() {
      const ranked = SYMBOLS.filter(sym => STOCKS[sym].hasData).map(sym => score5DaySurge(STOCKS[sym])).sort((a, b) => {
        if (b.score !== a.score) return b.score - a.score;
        return b.ret5d - a.ret5d;
      });

      const shown = showAll5d ? ranked : ranked.slice(0, 6);
      const strongCount = ranked.filter(r => r.score >= 7).length;
      document.getElementById('scanner-summary-text').textContent = `พบหุ้นโมเมนตัมเด่น (คะแนน ≥ 7/13) จำนวน ${strongCount} ตัว จากทั้งหมด ${SYMBOLS.length} ตัว — แสดง Top ${shown.length} อันดับ`;
      document.getElementById('btn-toggle-all-5d').textContent = showAll5d ? 'แสดงเฉพาะ Top 6' : `แสดงทั้งหมด ${SYMBOLS.length} ตัว`;

      const listEl = document.getElementById('scanner-results-list');
      listEl.innerHTML = shown.map((r, idx) => {
        const rankBadge = idx < 3
          ? 'bg-emerald-600 text-white'
          : r.score >= 7
          ? 'bg-indigo-600 text-white'
          : 'bg-slate-200 text-slate-700';
        const tagHtml = r.tags.slice(0, 5).map(t => `<span class="px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-700 border border-indigo-100">${t}</span>`).join('');
        return `
          <div class="p-4 rounded-2xl border ${idx < 3 ? 'border-emerald-200 bg-emerald-50/20' : 'border-slate-200 bg-white'} space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex items-center gap-2.5 flex-wrap">
                <span class="w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold ${rankBadge}">#${idx + 1}</span>
                <div>
                  <div class="flex items-center gap-2">
                    <span class="text-base font-extrabold text-slate-900">${r.symbol}</span>
                    <span class="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">${r.sector_th}</span>
                    <span class="text-xs font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-full">คะแนน ${r.score.toFixed(1)} / 13</span>
                  </div>
                  <div class="text-[11px] text-slate-500">${r.name} • 5 วันล่าสุด ${fmtPct(r.ret5d)}</div>
                </div>
              </div>
              <div class="flex items-center gap-2">
                <button data-sym="${r.symbol}" class="scn-view-btn px-3 py-1.5 text-xs font-bold rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white transition">📈 ดูกราฟ</button>
                <button data-sym="${r.symbol}" data-t="${r.targetHigh.toFixed(2)}" class="scn-save-btn px-3 py-1.5 text-xs font-bold rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white transition">💾 เก็ง 5 วัน</button>
              </div>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <div class="bg-white rounded-xl border border-slate-200 p-2.5">
                <div class="text-slate-400">ราคาปิดล่าสุด</div>
                <div class="text-sm font-extrabold text-slate-900 tabular-nums mt-0.5">${fmtNum(r.last)} บาท</div>
              </div>
              <div class="bg-white rounded-xl border border-sky-200 p-2.5">
                <div class="text-sky-700 font-medium">กรอบทยอยรับ (Entry)</div>
                <div class="text-sm font-bold text-sky-800 tabular-nums mt-0.5">${fmtNum(r.entryLow)} – ${fmtNum(r.entryHigh)}</div>
              </div>
              <div class="bg-white rounded-xl border border-emerald-200 p-2.5">
                <div class="text-emerald-700 font-medium">กรอบเป้าหมาย 5 วัน</div>
                <div class="text-sm font-extrabold text-emerald-700 tabular-nums mt-0.5">${fmtNum(r.targetLow)} – ${fmtNum(r.targetHigh)}</div>
                <div class="text-[10px] text-emerald-600 tabular-nums">(${fmtPct(r.targetLowPct)} ถึง ${fmtPct(r.targetHighPct)})</div>
              </div>
              <div class="bg-white rounded-xl border border-rose-200 p-2.5">
                <div class="text-rose-700 font-medium">จุดระวัง / Stop</div>
                <div class="text-sm font-bold text-rose-700 tabular-nums mt-0.5">${fmtNum(r.stopPrice)} บาท</div>
                <div class="text-[10px] text-rose-500 tabular-nums">(${fmtPct(r.stopPct)})</div>
              </div>
            </div>

            <div class="flex flex-wrap gap-1.5">${tagHtml}</div>
          </div>
        `;
      }).join('');
    }

    document.getElementById('btn-5d-scanner').addEventListener('click', () => {
      render5dScanner();
      document.getElementById('modal-5d-scanner').classList.remove('hidden');
    });

    document.getElementById('btn-close-5d-modal').addEventListener('click', () => {
      document.getElementById('modal-5d-scanner').classList.add('hidden');
    });

    document.getElementById('btn-toggle-all-5d').addEventListener('click', () => {
      showAll5d = !showAll5d;
      render5dScanner();
    });

    document.getElementById('scanner-results-list').addEventListener('click', (e) => {
      const viewBtn = e.target.closest('.scn-view-btn');
      if (viewBtn) {
        document.getElementById('modal-5d-scanner').classList.add('hidden');
        selectStock(viewBtn.dataset.sym);
        return;
      }
      const saveBtn = e.target.closest('.scn-save-btn');
      if (saveBtn) {
        const sym = saveBtn.dataset.sym;
        const s = STOCKS[sym];
        const r = score5DaySurge(s);
        const nowStr = formatLocalDateTime();
        state.predictions.unshift({
          id: 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6),
          symbol: sym,
          savedAt: nowStr,
          baseDate: s.dates[s.dates.length - 1],
          basePrice: s.latestClose,
          low1: Number(r.entryLow.toFixed(2)),
          high1: Number(r.targetHigh.toFixed(2)),
          sysBias: 'UP',
          userCall: 'UP',
          targetPrice: Number(r.targetHigh.toFixed(2)),
          note: `เก็ง 5 วัน (คะแนน ${r.score.toFixed(1)}/13): ${r.tags.slice(0, 3).join(', ')}`,
          actualPrice: null,
          status: 'PENDING'
        });
        savePredictions();
        showToast(`บันทึกเก็ง 5 วัน ${sym} (เป้า ${fmtNum(r.targetHigh)} บาท) ลงสมุดบันทึกแล้ว`);
      }
    });


    function initAutoBtSelect() {
      const sel = document.getElementById('auto-bt-symbol');
      sel.innerHTML = SYMBOLS.map(sym => `<option value="${sym}" ${state.autoBtSymbol === sym ? 'selected' : ''}>${sym} — ${STOCKS[sym].sector_th}</option>`).join('');
    }

    function renderAutoBacktest() {
      const sym = state.autoBtSymbol;
      const win = state.autoBtWindow;
      const s = STOCKS[sym];
      const rows = runDailyBacktestForStock(s, win);
      const total = rows.length;
      const acc = rows.filter(r => r.accurate).length;
      const wrong = total - acc;
      const inR = rows.filter(r => r.inRange).length;

      document.getElementById('abt-total').textContent = total;
      document.getElementById('abt-accurate').textContent = acc;
      document.getElementById('abt-wrong').textContent = wrong;
      document.getElementById('abt-rate').textContent = total ? ((acc / total) * 100).toFixed(1) + '%' : '-';
      document.getElementById('abt-inrange').textContent = total ? ((inR / total) * 100).toFixed(1) + '%' : '-';

      // Leaderboard across all 26 stocks
      const lb = SYMBOLS.filter(k => STOCKS[k].hasData).map(k => {
        const rs = runDailyBacktestForStock(STOCKS[k], win);
        const a = rs.filter(x => x.accurate).length;
        return { sym: k, rate: rs.length ? (a / rs.length) * 100 : 0 };
      }).sort((a, b) => b.rate - a.rate);

      const avgRate = lb.reduce((s0, x) => s0 + x.rate, 0) / lb.length;
      document.getElementById('abt-global-avg').textContent = `ค่าเฉลี่ย ${SYMBOLS.length} หุ้น: ${avgRate.toFixed(1)}%`;

      document.getElementById('abt-leaderboard').innerHTML = lb.map(x => {
        const active = x.sym === sym;
        const cls = active
          ? 'bg-indigo-600 text-white border-indigo-600'
          : x.rate >= 55
          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
          : x.rate < 50
          ? 'bg-rose-50 text-rose-700 border-rose-200 hover:bg-rose-100'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100';
        return `<button data-sym="${x.sym}" class="abt-lb-btn px-2.5 py-1 rounded-lg border text-[11px] font-bold transition">${x.sym} ${x.rate.toFixed(0)}%</button>`;
      }).join('');

      const tbody = document.getElementById('autobt-table-body');
      const rev = rows.slice().reverse();
      tbody.innerHTML = rev.map(r => {
        const callHtml = r.call === 'UP'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700">▲ ขึ้น</span>'
          : r.call === 'DOWN'
          ? '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700">▼ ลง</span>'
          : '<span class="px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-50 text-amber-700">● แกว่งตัว</span>';
        const rangeBadge = r.inRange
          ? '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-sky-50 text-sky-700">ในกรอบ ✓</span>'
          : '<span class="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-500">ทะลุกรอบ</span>';
        const verdictBadge = r.accurate
          ? '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-emerald-100 text-emerald-800">🎯 แม่น</span>'
          : '<span class="px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-rose-100 text-rose-800">🤡 มั่ว</span>';
        return `
          <tr class="hover:bg-slate-50/70">
            <td class="py-2 px-3 font-medium text-slate-700">${r.dateFrom} → ${r.dateTo}</td>
            <td class="py-2 px-3 text-right font-semibold">${fmtNum(r.basePrice)}</td>
            <td class="py-2 px-3 text-right text-slate-500">${fmtNum(r.low1)}–${fmtNum(r.high1)}</td>
            <td class="py-2 px-3">${callHtml}</td>
            <td class="py-2 px-3 text-right font-bold ${colorCls(r.nextPct)}">${fmtNum(r.nextClose)} (${fmtPct(r.nextPct)})</td>
            <td class="py-2 px-3 text-center">${rangeBadge}</td>
            <td class="py-2 px-3 text-center">${verdictBadge}</td>
          </tr>
        `;
      }).join('');
    }

    function exportAutoBtCSV() {
      const s = STOCKS[state.autoBtSymbol];
      const rows = runDailyBacktestForStock(s, state.autoBtWindow).reverse();
      const csv = buildCsv([
        ['Symbol','DateFrom','DateTo','BasePrice','Range1SD_Low','Range1SD_High','SystemCall','ActualClose','ActualPct','InRange','Verdict'],
        ...rows.map(r => [
          s.symbol, r.dateFrom, r.dateTo, r.basePrice, r.low1.toFixed(2), r.high1.toFixed(2),
          r.call, r.nextClose, r.nextPct.toFixed(2), r.inRange ? 'IN_RANGE' : 'OUT', r.accurate ? 'ACCURATE' : 'WRONG'
        ])
      ]);
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${s.symbol}_auto_daily_backtest.csv`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast(`ส่งออกผลเก็งอัตโนมัติรายวัน ${s.symbol} (${rows.length} วัน) แล้ว`);
    }

    function autoRecordTodayPicks() {
      try {
        const pref = localStorage.getItem('set100_auto_daily_save_v1');
        if (pref !== null) state.autoDailySave = JSON.parse(pref);
      } catch (e) {}
      document.getElementById('chk-auto-daily-save').checked = state.autoDailySave;
      if (!state.autoDailySave) return;

      const latestDate = STOCKS['KBANK'].dates[STOCKS['KBANK'].dates.length - 1];
      const markerKey = 'set100_last_auto_date_v1';
      let lastAuto = '';
      try { lastAuto = localStorage.getItem(markerKey) || ''; } catch (e) {}
      if (lastAuto === latestDate) return;

      // Auto-record Top 3 5-day surge picks for the latest trading day
      const top3 = SYMBOLS.filter(sym => STOCKS[sym].hasData).map(sym => score5DaySurge(STOCKS[sym])).sort((a, b) => b.score - a.score).slice(0, 3);
      const nowStr = formatLocalDateTime();
      top3.forEach(r => {
        const exists = state.predictions.some(p => p.symbol === r.symbol && p.baseDate === latestDate && p.note && p.note.startsWith('[Auto]'));
        if (!exists) {
          state.predictions.unshift({
            id: 'auto_' + r.symbol + '_' + latestDate,
            symbol: r.symbol,
            savedAt: nowStr,
            baseDate: latestDate,
            basePrice: r.last,
            low1: Number(r.entryLow.toFixed(2)),
            high1: Number(r.targetHigh.toFixed(2)),
            sysBias: 'UP',
            userCall: 'UP',
            targetPrice: Number(r.targetHigh.toFixed(2)),
            note: `[Auto] เก็งอัตโนมัติประจำวัน (คะแนน ${r.score.toFixed(1)}/13)`,
            actualPrice: null,
            status: 'PENDING'
          });
        }
      });
      savePredictions();
      try { localStorage.setItem(markerKey, latestDate); } catch (e) {}
    }

    document.getElementById('auto-bt-symbol').addEventListener('change', (e) => {
      state.autoBtSymbol = e.target.value;
      renderAutoBacktest();
    });
    document.getElementById('auto-bt-window').addEventListener('change', (e) => {
      state.autoBtWindow = e.target.value;
      renderAutoBacktest();
    });
    document.getElementById('abt-leaderboard').addEventListener('click', (e) => {
      const btn = e.target.closest('.abt-lb-btn');
      if (btn) {
        state.autoBtSymbol = btn.dataset.sym;
        document.getElementById('auto-bt-symbol').value = btn.dataset.sym;
        renderAutoBacktest();
      }
    });
    document.getElementById('btn-export-autobt').addEventListener('click', exportAutoBtCSV);
    document.getElementById('chk-auto-daily-save').addEventListener('change', (e) => {
      state.autoDailySave = e.target.checked;
      try { localStorage.setItem('set100_auto_daily_save_v1', JSON.stringify(state.autoDailySave)); } catch (err) {}
      if (state.autoDailySave) {
        autoRecordTodayPicks();
        renderJournal();
        showToast('เปิดบันทึกเก็งวันล่าสุดอัตโนมัติแล้ว');
      } else {
        showToast('ปิดบันทึกเก็งวันล่าสุดอัตโนมัติแล้ว');
      }
    });

    // Init runs from boot() after prices load.

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('set100-analyzer', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function idbGet(key) {
  try {
    const db = await openDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readonly');
      const rq = tx.objectStore('kv').get(key);
      rq.onsuccess = () => resolve(rq.result);
      rq.onerror = () => reject(rq.error);
    });
  } catch (e) { return undefined; }
}
async function idbSet(key, value) {
  try {
    const db = await openDb();
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv', 'readwrite');
      tx.objectStore('kv').put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (e) {}
}
async function sha256Text(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
async function fetchText(url) {
  const res = await fetch(url, { cache: 'no-store' });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return await res.text();
}
async function loadJsonPrefer(remoteUrl, cacheKey, bundledUrl) {
  try {
    const text = await fetchText(remoteUrl);
    const data = JSON.parse(text);
    await idbSet(cacheKey, text);
    return { data, source: 'remote' };
  } catch (e) {
    const cached = await idbGet(cacheKey);
    if (cached) {
      try { return { data: JSON.parse(cached), source: 'cache' }; } catch (err) {}
    }
    const res = await fetch(bundledUrl);
    if (!res.ok) throw e;
    return { data: await res.json(), source: 'bundled' };
  }
}
async function loadMonth(meta) {
  const key = 'month:' + meta.sha256;
  const cached = await idbGet(key);
  if (cached && meta.frozen) return { payload: cached, source: 'cache' };
  const remote = REMOTE_ROOT + '/prices/' + meta.path.split('/').pop();
  const bundled = './data/prices/' + meta.path.split('/').pop();
  try {
    const text = await fetchText(remote);
    const digest = await sha256Text(text);
    const payload = JSON.parse(text);
    if (!meta.sha256 || digest === meta.sha256 || !meta.frozen) {
      await idbSet('month:' + (meta.sha256 || digest), payload);
    }
    return { payload, source: 'remote' };
  } catch (e) {
    if (cached) return { payload: cached, source: 'cache' };
    const any = await idbGet('month-latest:' + meta.path);
    if (any) return { payload: any, source: 'cache' };
    const res = await fetch(bundled);
    if (!res.ok) throw e;
    return { payload: await res.json(), source: 'bundled' };
  }
}
function setBoot(msg) {
  const el = document.getElementById('boot-screen');
  if (el) {
    el.classList.remove('hidden');
    const t = document.getElementById('boot-text');
    if (t) t.textContent = msg;
  }
}
function hideBoot() {
  const el = document.getElementById('boot-screen');
  if (el) el.classList.add('hidden');
}
async function boot() {
  setBoot('กำลังโหลดรายชื่อ SET100…');
  let universe, manifest;
  let uniSource = 'bundled';
  let manSource = 'bundled';
  try {
    const u = await loadJsonPrefer(REMOTE_ROOT + '/set100.json', 'set100-universe', './data/set100.json');
    universe = u.data; uniSource = u.source;
  } catch (e) {
    setBoot('โหลดรายชื่อหุ้นไม่สำเร็จ');
    return;
  }
  setBoot('กำลังโหลดดัชนีราคา…');
  try {
    const m = await loadJsonPrefer(REMOTE_ROOT + '/prices/manifest.json', 'set100-manifest', './data/prices/manifest.json');
    manifest = m.data; manSource = m.source;
  } catch (e) {
    setBoot('โหลดข้อมูลราคาไม่สำเร็จ');
    return;
  }
  const monthPayloads = {};
  const months = manifest.months || [];
  for (let i = 0; i < months.length; i++) {
    const id = months[i];
    const meta = (manifest.files && manifest.files[id]) || { path: 'data/prices/' + id + '.json', frozen: id !== manifest.currentMonth, sha256: '' };
    setBoot(`กำลังโหลดราคา ${id} (${i + 1}/${months.length})…`);
    try {
      const loaded = await loadMonth(meta);
      monthPayloads[id] = loaded.payload;
      if (loaded.payload) await idbSet('month-latest:' + meta.path, loaded.payload);
    } catch (err) {
      console.warn('missing month', id, err);
    }
  }
  const prices = mergePriceFiles(manifest, monthPayloads);
  const built = buildAll(universe, prices);
  STOCKS = built.stocks;
  SYMBOLS = built.order;
  SECTORS = built.sectors;
  if (!STOCKS[state.selected] || !STOCKS[state.selected].hasData) {
    state.selected = SYMBOLS.find(sym => STOCKS[sym].hasData) || SYMBOLS[0];
  }
  state.compareSymbols = state.compareSymbols.map((sym, idx) => (STOCKS[sym] && STOCKS[sym].hasData ? sym : SYMBOLS.filter(s => STOCKS[s].hasData)[idx] || sym));
  if (!STOCKS[state.autoBtSymbol]) state.autoBtSymbol = state.selected;
  const sectorSel = document.getElementById('sidebar-sector');
  if (sectorSel) {
    sectorSel.innerHTML = SECTORS.map(sec => `<option value="${escHtml(sec.id)}">${escHtml(sec.label)}</option>`).join('');
  }
  const count = SYMBOLS.length;
  const title = document.getElementById('app-title');
  if (title) title.textContent = `SET100 วิเคราะห์หุ้นไทย — ${count} ตัว`;
  const sub = document.getElementById('app-subtitle');
  const last = prices.stats && prices.stats.historyTo ? prices.stats.historyTo : '';
  const srcLabel = manSource === 'remote' ? 'GitHub' : manSource === 'cache' ? 'แคชในเครื่อง' : 'ข้อมูลในแอป';
  if (sub) sub.textContent = `ราคาถึง ${last || '-'} • แหล่ง: Yahoo Finance ผ่าน ${srcLabel} • อัปเดตวันทำการ 18:00 น.`;
  const banner = document.getElementById('data-banner');
  if (banner) {
    const failed = (prices.stats && prices.stats.failed) || [];
    banner.textContent = failed.length ? `ไม่มีราคาจาก Yahoo: ${failed.join(', ')}` : '';
    banner.classList.toggle('hidden', failed.length === 0);
  }
  initAutoBtSelect();
  autoRecordTodayPicks();
  document.getElementById('nav-journal-count').textContent = state.predictions.length;
  initCompareSelects();
  renderDetail();
  hideBoot();
}

boot();
