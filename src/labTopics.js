import { EARTH_G, MOON_G, fmtSig, fmtAbsSig } from './labData.js';
import { computeMetrics } from './labScene3d.js';

export const TOPIC_TABS = [
  { id: 'intercept', zh: '🔍 讀圖截距與變換', en: '🔍 Roots & Transform' },
  { id: 'twoPt', zh: '📏 兩點求直線', en: '📏 Line from 2 Pts' },
  { id: 'circle', zh: '⭕ 直線與圓切線', en: '⭕ Circle Tangent' },
  { id: 'varSeq', zh: '📈 變分與數列', en: '📈 Variation & AS' },
  { id: 'trig3d', zh: '🧭 三維三角投影', en: '🧭 3D Trig Proj.' },
  { id: 'prob', zh: '🎲 概率與離差', en: '🎲 Prob. & Dispersion' },
  { id: 'logDrag', zh: '📉 離散阻力對數', en: '📉 Log Decay' },
  { id: 'mission', zh: '🏆 探究任務批改', en: '🏆 Design Mission' },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function gcd(a, b) {
  let x = Math.abs(Math.round(a));
  let y = Math.abs(Math.round(b));
  while (y > 0) {
    const t = y;
    y = x % y;
    x = t;
  }
  return Math.max(1, x);
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function calcQuartiles(sorted) {
  const n = sorted.length;
  const medianOf = (arr) => {
    const m = arr.length;
    if (!m) return 0;
    const mid = Math.floor(m / 2);
    return m % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
  };
  const med = medianOf(sorted);
  const lower = sorted.slice(0, Math.floor(n / 2));
  const upper = sorted.slice(Math.ceil(n / 2));
  return {
    min: sorted[0],
    q1: medianOf(lower),
    med,
    q3: medianOf(upper),
    max: sorted[n - 1],
  };
}

export function createTopicsController({ panelEl, state, getMetrics, onApplySimPatch, onOverlayChange, getLang }) {
  const tabsEl = panelEl.querySelector('#topics-tabs');
  const bodyEl = panelEl.querySelector('#topics-body');

  const ts = {
    xRead: null,
    interceptCompared: false,
    refParams: null,
    twoPt: { x1: 2, y1: 5, x2: 22, y2: 11 },
    circle: { xc: 24, yc: 14, r: 6, lineM: 0.4, lineD: 6.0 },
    azimDeg: 30,
    prob: { seed: 42, jitterDeg: 3.0, targetR: 48, shiftAdd: 0, scaleMult: 1.0, samples: [] },
    logDrag: { lossPct: 10, targetPct: 50 },
  };

  function regenProbSamples() {
    const rng = mulberry32(ts.prob.seed);
    const arr = [];
    for (let i = 0; i < 60; i++) {
      // Box-Muller normal variate
      const u1 = Math.max(1e-6, rng());
      const u2 = rng();
      const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
      const th = clamp(state.theta + z * ts.prob.jitterDeg, 5, 85);
      const mSample = computeMetrics({ ...state, theta: th, wall: false, compareMoon: false, t: 0 });
      arr.push(mSample.range);
    }
    ts.prob.samples = arr;
  }
  regenProbSamples();

  function renderTabs() {
    const lang = getLang();
    tabsEl.innerHTML = '';
    TOPIC_TABS.forEach((tab) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = `topic-tab ${state.activeTopic === tab.id ? 'active' : ''}`;
      btn.textContent = tab[lang];
      btn.setAttribute('aria-pressed', String(state.activeTopic === tab.id));
      btn.onclick = () => selectTab(tab.id);
      tabsEl.appendChild(btn);
    });
  }

  function syncTabOverlay(tabId) {
    if (!state.topicsOpen) {
      onOverlayChange(null);
      return;
    }
    if (tabId === 'intercept' && ts.refParams) {
      onOverlayChange({ type: 'transform', refParams: ts.refParams });
    } else if (tabId === 'circle') {
      onOverlayChange({ type: 'circle', ...ts.circle });
    } else if (tabId === 'trig3d') {
      onOverlayChange({ type: 'trig3d', azimDeg: ts.azimDeg });
    } else if (tabId === 'mission') {
      onOverlayChange({ type: 'mission', minR: 50, maxR: 55 });
    } else {
      onOverlayChange(null);
    }
  }

  function selectTab(tabId) {
    state.activeTopic = tabId;
    ts.interceptCompared = false;
    if (tabId === 'intercept') {
      const m = getMetrics();
      ts.xRead = Number(Math.max(0, m.range - 0.6).toFixed(1));
    }
    syncTabOverlay(tabId);
    renderTabs();
    renderBody();
  }

  function renderBody() {
    if (!state.topicsOpen) return;
    const m = getMetrics();
    const lang = getLang();
    const zh = lang === 'zh';
    const tab = state.activeTopic;

    if (tab === 'intercept') {
      if (m.isVertical) {
        bodyEl.innerHTML = `<div class="tp-card">${zh ? '純豎直上拋（θ = 90°）沒有 x-y 拋物線圖像。請調整仰角至 80° 以下再試。' : 'Vertical throw has no x-y parabola. Lower angle θ first.'}</div>`;
        return;
      }
      const xLo = Math.max(0, Math.floor((m.range - 4) * 10) / 10);
      const xHi = Math.ceil((m.range + 4) * 10) / 10;
      if (ts.xRead === null || ts.xRead < xLo || ts.xRead > xHi) {
        ts.xRead = Number(clamp(m.range - 0.6, xLo, xHi).toFixed(1));
      }
      // Build zoomed SVG curve around positive x-intercept beta
      const w = 360;
      const h = 118;
      const padL = 28;
      const padR = 14;
      const padT = 12;
      const padB = 22;
      const mapX = (x) => padL + ((x - xLo) / Math.max(0.1, xHi - xLo)) * (w - padL - padR);
      const yMaxVis = Math.max(2, m.a * xLo * xLo + m.b * xLo + m.c);
      const yMinVis = Math.min(-2, m.a * xHi * xHi + m.b * xHi + m.c);
      const mapY = (y) => padT + ((yMaxVis - y) / Math.max(0.1, yMaxVis - yMinVis)) * (h - padT - padB);
      let pts = '';
      for (let i = 0; i <= 40; i++) {
        const px = xLo + ((xHi - xLo) * i) / 40;
        const py = m.a * px * px + m.b * px + m.c;
        pts += `${mapX(px).toFixed(1)},${mapY(py).toFixed(1)} `;
      }
      const axisY = mapY(0).toFixed(1);
      const readX = mapX(ts.xRead).toFixed(1);
      const exactX = mapX(m.range).toFixed(1);

      let refHtml = '';
      if (ts.refParams) {
        const refM = computeMetrics({ ...ts.refParams, t: 0 });
        const curStd = `y ≈ ${fmtSig(m.a)}x² + ${fmtSig(m.b)}x + ${fmtSig(m.c)}`;
        const refStd = `f(x) ≈ ${fmtSig(refM.a)}x² + ${fmtSig(refM.b)}x + ${fmtSig(refM.c)}`;
        refHtml = `<div class="tp-mono" style="margin-top:5px">基準：${refStd}<br>現時：${curStd}</div>`;
      }

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 1.3</span><span class="lo-tag core">🟢 Core LO 9.4</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '① 作圖讀取 x 截距解方程 y(x) = 0（LO 1.3）' : '① Graphical Reading of x-Intercept (LO 1.3)'}</div>
          <svg class="tp-svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="Parabola x-intercept zoom chart">
            <line x1="${padL}" y1="${axisY}" x2="${w - padR}" y2="${axisY}" stroke="#60a5fa" stroke-width="1.4"/>
            <polyline fill="none" stroke="#ffd978" stroke-width="2.4" points="${pts.trim()}"/>
            <line x1="${readX}" y1="${padT}" x2="${readX}" y2="${h - padB}" stroke="#34d399" stroke-width="1.8" stroke-dasharray="4 3"/>
            <circle cx="${readX}" cy="${axisY}" r="4.5" fill="#34d399"/>
            ${ts.interceptCompared ? `<circle cx="${exactX}" cy="${axisY}" r="4.5" fill="#fb7185"/>` : ''}
            <text x="${readX}" y="${h - 6}" fill="#6ee7b7" font-size="10" text-anchor="middle">${ts.xRead.toFixed(1)} m</text>
          </svg>
          <div class="tp-row">
            <label for="tp-xread">${zh ? '拖曳綠線讀圖：' : 'Drag green cursor:'} <b>${ts.xRead.toFixed(1)} m</b></label>
            <input type="range" id="tp-xread" min="${xLo}" max="${xHi}" step="0.1" value="${ts.xRead}" style="flex:1"/>
          </div>
          <div class="tp-btn-row">
            <button type="button" class="pill-btn quiz" id="tp-btn-compare">${zh ? '🔍 比對代數解' : '🔍 Compare Algebraic Root'}</button>
          </div>
          ${
            ts.interceptCompared
              ? `<div class="tp-result" id="tp-intercept-res">${zh ? `讀圖估計：x ≈ ${fmtSig(ts.xRead)} m ｜ 代數解 β = ${fmtSig(m.range)} m ｜ 誤差 |Δx| = ${fmtSig(Math.abs(ts.xRead - m.range))} m` : `Graphical: ${fmtSig(ts.xRead)} m | Algebraic β = ${fmtSig(m.range)} m | Error = ${fmtSig(Math.abs(ts.xRead - m.range))} m`}</div>`
              : ''
          }
        </div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '② 函數變換對照實驗（LO 9.4：f(x)+k、拉闊）' : '② Function Transformation Lab (LO 9.4)'}</div>
          <div class="tp-btn-row">
            <button type="button" class="pill-btn" id="tp-btn-lockref">${zh ? '📌 鎖定現時軌跡為 f(x)' : '📌 Lock Baseline f(x)'}</button>
            <button type="button" class="pill-btn" id="tp-btn-shift6">+6 m (f(x)+6)</button>
            <button type="button" class="pill-btn" id="tp-btn-stretch">u × 1.25</button>
          </div>
          ${refHtml || `<div class="tp-hint">${zh ? '先按「鎖定基準」，再比較 3D 畫面上的橙色虛線基準與新拋物線。' : 'Lock baseline f(x) to compare live dashed reference curve in 3D.'}</div>`}
        </div>
      `;

      bodyEl.querySelector('#tp-xread').oninput = (e) => {
        ts.xRead = Number(e.target.value);
        renderBody();
      };
      bodyEl.querySelector('#tp-btn-compare').onclick = () => {
        ts.interceptCompared = true;
        renderBody();
      };
      bodyEl.querySelector('#tp-btn-lockref').onclick = () => {
        ts.refParams = { u: state.u, theta: state.theta, h0: state.h0 };
        onOverlayChange({ type: 'transform', refParams: ts.refParams });
        renderBody();
      };
      bodyEl.querySelector('#tp-btn-shift6').onclick = () => {
        if (!ts.refParams) ts.refParams = { u: state.u, theta: state.theta, h0: state.h0 };
        onOverlayChange({ type: 'transform', refParams: ts.refParams });
        onApplySimPatch({ h0: clamp(Math.round((state.h0 + 6) * 2) / 2, 0, 20) });
      };
      bodyEl.querySelector('#tp-btn-stretch').onclick = () => {
        if (!ts.refParams) ts.refParams = { u: state.u, theta: state.theta, h0: state.h0 };
        onOverlayChange({ type: 'transform', refParams: ts.refParams });
        onApplySimPatch({ u: clamp(Math.round(state.u * 1.25 * 2) / 2, 6, 34) });
      };
      return;
    }

    if (tab === 'twoPt') {
      const { x1, y1, x2, y2 } = ts.twoPt;
      const dx = x2 - x1;
      const isVertLine = Math.abs(dx) < 1e-6;
      const slope = isVertLine ? Infinity : (y2 - y1) / dx;
      const intercept = isVertLine ? null : y1 - slope * x1;
      const incl = isVertLine ? 90 : (Math.atan(slope) * 180) / Math.PI;
      let genStr = '';
      if (!isVertLine) {
        const Araw = Math.round(slope * 100);
        const Braw = -100;
        const Craw = Math.round(intercept * 100);
        const gDiv = gcd(gcd(Araw, Braw), Craw);
        let A = Araw / gDiv;
        let B = Braw / gDiv;
        let C = Craw / gDiv;
        if (A < 0) { A = -A; B = -B; C = -C; }
        genStr = `${A}x ${B >= 0 ? '+' : '−'} ${Math.abs(B)}y ${C >= 0 ? '+' : '−'} ${Math.abs(C)} = 0`;
      }

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 10.1</span><span class="lo-tag core">🟢 Core LO 10.2</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '由兩點坐標求直線方程與傾角（LO 10.1 / 10.2）' : 'Find Straight Line & Inclination from 2 Points'}</div>
          <div class="tp-grid-2">
            <label>A x₁: <input type="number" step="0.5" id="tp-x1" value="${x1}"/></label>
            <label>A y₁: <input type="number" step="0.5" id="tp-y1" value="${y1}"/></label>
            <label>B x₂: <input type="number" step="0.5" id="tp-x2" value="${x2}"/></label>
            <label>B y₂: <input type="number" step="0.5" id="tp-y2" value="${y2}"/></label>
          </div>
          <div class="tp-btn-row" style="margin-top:6px">
            <button type="button" class="pill-btn" id="tp-btn-vtxpts">${zh ? '📍 取發射點與頂點' : '📍 Use Start & Vertex'}</button>
            <button type="button" class="pill-btn quiz" id="tp-btn-applyline" ${isVertLine ? 'disabled' : ''}>${zh ? '🚀 套用至 3D 聯立直線' : '🚀 Apply to 3D Line'}</button>
          </div>
          <div class="tp-mono" id="tp-twopt-steps">
            ${
              isVertLine
                ? `x₁ = x₂ ⇒ 垂直線 x = ${fmtSig(x1)}（斜率未定義）`
                : `① 斜率 m = (${fmtSig(y2)} − ${fmtSig(y1)}) / (${fmtSig(x2)} − ${fmtSig(x1)}) = <b>${fmtSig(slope)}</b><br>` +
                  `② 傾角 φ = arctan(m) = <b>${fmtSig(incl)}°</b>（m = tan φ）<br>` +
                  `③ 點斜式：y − ${fmtSig(y1)} = ${fmtSig(slope)}(x − ${fmtSig(x1)})<br>` +
                  `④ 斜截式：<b>y ≈ ${fmtSig(slope)}x ${intercept >= 0 ? '+' : '−'} ${fmtAbsSig(intercept)}</b><br>` +
                  `⑤ 一般式：<b>${genStr}</b>`
            }
          </div>
        </div>
      `;
      ['x1', 'y1', 'x2', 'y2'].forEach((k) => {
        bodyEl.querySelector(`#tp-${k}`).onchange = (e) => {
          ts.twoPt[k] = Number(e.target.value);
          renderBody();
        };
      });
      bodyEl.querySelector('#tp-btn-vtxpts').onclick = () => {
        ts.twoPt = {
          x1: 0,
          y1: Number(state.h0.toFixed(1)),
          x2: Number(m.h.toFixed(1)),
          y2: Number(m.k.toFixed(1)),
        };
        renderBody();
      };
      bodyEl.querySelector('#tp-btn-applyline').onclick = () => {
        if (isVertLine) return;
        onApplySimPatch({
          showLine: true,
          lineM: clamp(Number(slope.toFixed(2)), -0.6, 1.2),
          lineD: clamp(Number(intercept.toFixed(1)), -10, 35),
        });
      };
      return;
    }

    if (tab === 'circle') {
      const { xc, yc, r, lineM, lineD } = ts.circle;
      const A = 1 + lineM * lineM;
      const B = 2 * (lineM * (lineD - yc) - xc);
      const C = xc * xc + (lineD - yc) * (lineD - yc) - r * r;
      let disc = B * B - 4 * A * C;
      const isExactTan = Math.abs(disc) <= 1e-4;
      if (isExactTan) disc = 0;

      let statusHtml = '';
      if (isExactTan) {
        const tx = -B / (2 * A);
        const ty = lineM * tx + lineD;
        const mRad = Math.abs(tx - xc) > 1e-6 ? (ty - yc) / (tx - xc) : Infinity;
        const prodCheck = Number.isFinite(mRad) ? `m_tan · m_rad = ${fmtSig(lineM)} × ${fmtSig(mRad)} = −1.00` : '垂直半徑 ⊥ 水平切線';
        statusHtml = `<div class="tp-result" id="tp-circle-res">Δ_c = 0 · 剛好相切於 (${fmtSig(tx)}, ${fmtSig(ty)})！<br>驗證：<b>${prodCheck}</b>（切線 ⊥ 半徑）</div>`;
      } else if (disc > 0) {
        const sq = Math.sqrt(disc);
        const px1 = (-B + sq) / (2 * A);
        const px2 = (-B - sq) / (2 * A);
        statusHtml = `<div class="tp-result" id="tp-circle-res">Δ_c = ${fmtSig(disc)} > 0 · 相交 2 點：(${fmtSig(px1)}, ${fmtSig(lineM * px1 + lineD)}) 與 (${fmtSig(px2)}, ${fmtSig(lineM * px2 + lineD)})</div>`;
      } else {
        statusHtml = `<div class="tp-result bad" id="tp-circle-res">Δ_c = ${fmtSig(disc)} < 0（無實根／兩個非實根）· 直線與圓相離</div>`;
      }

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 13.1/13.2</span><span class="lo-tag core">🟢 Core LO 11.5</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '直線與圓交點及切線垂直條件' : 'Line-Circle Intersection & Tangent ⊥ Radius'}</div>
          <div class="tp-mono">圓方程：(x − ${xc})² + (y − ${yc})² = ${r}² ｜ 直線：y = ${lineM.toFixed(2)}x ${lineD >= 0 ? '+' : '−'} ${Math.abs(lineD).toFixed(2)}</div>
          <div class="tp-sliders">
            <label>xc=${xc} <input type="range" id="tp-c-xc" min="10" max="40" step="1" value="${xc}"/></label>
            <label>yc=${yc} <input type="range" id="tp-c-yc" min="6" max="24" step="1" value="${yc}"/></label>
            <label>r=${r} <input type="range" id="tp-c-r" min="2" max="12" step="1" value="${r}"/></label>
            <label>m=${lineM.toFixed(2)} <input type="range" id="tp-c-m" min="-0.8" max="1.2" step="0.05" value="${lineM}"/></label>
            <label>d=${lineD.toFixed(2)} <input type="range" id="tp-c-d" min="-5" max="30" step="0.1" value="${lineD}"/></label>
          </div>
          <div class="tp-btn-row" style="margin-top:6px">
            <button type="button" class="pill-btn quiz" id="tp-btn-ctan">${zh ? '✨ 一鍵求上切線 (Δ_c = 0)' : '✨ Snap Upper Tangent (Δ_c = 0)'}</button>
          </div>
          ${statusHtml}
        </div>
      `;
      [
        ['xc', 'xc'],
        ['yc', 'yc'],
        ['r', 'r'],
        ['m', 'lineM'],
        ['d', 'lineD'],
      ].forEach(([domKey, objKey]) => {
        bodyEl.querySelector(`#tp-c-${domKey}`).oninput = (e) => {
          ts.circle[objKey] = Number(e.target.value);
          onOverlayChange({ type: 'circle', ...ts.circle });
          renderBody();
        };
      });
      bodyEl.querySelector('#tp-btn-ctan').onclick = () => {
        ts.circle.lineD = ts.circle.yc - ts.circle.lineM * ts.circle.xc + ts.circle.r * Math.sqrt(1 + ts.circle.lineM * ts.circle.lineM);
        onOverlayChange({ type: 'circle', ...ts.circle });
        renderBody();
      };
      return;
    }

    if (tab === 'varSeq') {
      // Direct variation R prop u^2 and R prop 1/g (h0 = 0)
      const rad = (Math.max(10, Math.min(80, state.theta)) * Math.PI) / 180;
      const sin2 = Math.sin(2 * rad);
      const slopeU2 = sin2 / EARTH_G;
      const curU2 = state.u * state.u;
      const curR0 = curU2 * slopeU2;

      const u2Max = 34 * 34;
      const rU2Max = u2Max * slopeU2;
      const w = 172;
      const h = 95;
      const mapUX = (v) => 22 + (v / u2Max) * (w - 32);
      const mapUY = (v) => h - 18 - (v / Math.max(1, rU2Max)) * (h - 30);

      const invMoon = 1 / MOON_G;
      const invEarth = 1 / EARTH_G;
      const rMoonMax = curU2 * sin2 * invMoon;
      const mapGX = (invg) => 22 + (invg / invMoon) * (w - 34);
      const mapGY = (v) => h - 18 - (v / Math.max(1, rMoonMax)) * (h - 30);

      // Arithmetic sequence in each dt = 0.2s step
      const dt = 0.2;
      const stepX = m.isVertical ? 0 : m.vx0 * dt;
      const a1Y = m.vy0 * dt - 0.5 * EARTH_G * dt * dt;
      const dY = -EARTH_G * dt * dt;
      const nTerms = 6;
      const rowsHtml = Array.from({ length: nTerms }, (_, idx) => {
        const n = idx + 1;
        const xn = stepX * n;
        const dyN = a1Y + (n - 1) * dY;
        const sumY = (n / 2) * (2 * a1Y + (n - 1) * dY);
        return `<tr><td>${n}</td><td>${fmtSig(xn)}</td><td>${fmtSig(dyN)}</td><td>${fmtSig(m.h0 + sumY)}</td></tr>`;
      }).join('');

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 6.1/6.2</span><span class="lo-tag core">🟢 Core LO 7.1–7.5</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '① 正變關係圖像（h₀ = 0 時 R ∝ u² 與 R ∝ 1/g）' : '① Direct Variation Graphs (R ∝ u² & R ∝ 1/g)'}</div>
          <div class="tp-grid-2">
            <svg class="tp-svg" viewBox="0 0 ${w} ${h}" aria-label="R vs u squared chart">
              <line x1="22" y1="${h - 18}" x2="${w - 8}" y2="${h - 18}" stroke="#60a5fa" stroke-width="1.2"/>
              <line x1="22" y1="10" x2="22" y2="${h - 18}" stroke="#60a5fa" stroke-width="1.2"/>
              <line x1="22" y1="${h - 18}" x2="${mapUX(u2Max).toFixed(1)}" y2="${mapUY(rU2Max).toFixed(1)}" stroke="#ffd978" stroke-width="2"/>
              <circle cx="${mapUX(curU2).toFixed(1)}" cy="${mapUY(curR0).toFixed(1)}" r="4" fill="#34d399"/>
              <text x="${w * 0.54}" y="${h - 5}" fill="#93c5fd" font-size="9" text-anchor="middle">u² (R ∝ u²)</text>
            </svg>
            <svg class="tp-svg" viewBox="0 0 ${w} ${h}" aria-label="R vs 1 over g chart">
              <line x1="22" y1="${h - 18}" x2="${w - 8}" y2="${h - 18}" stroke="#60a5fa" stroke-width="1.2"/>
              <line x1="22" y1="10" x2="22" y2="${h - 18}" stroke="#60a5fa" stroke-width="1.2"/>
              <line x1="22" y1="${h - 18}" x2="${mapGX(invMoon).toFixed(1)}" y2="${mapGY(rMoonMax).toFixed(1)}" stroke="#38bdf8" stroke-width="2"/>
              <circle cx="${mapGX(invEarth).toFixed(1)}" cy="${mapGY(curR0).toFixed(1)}" r="3.5" fill="#ffd978"/>
              <circle cx="${mapGX(invMoon).toFixed(1)}" cy="${mapGY(rMoonMax).toFixed(1)}" r="3.5" fill="#7dd3fc"/>
              <text x="${w * 0.54}" y="${h - 5}" fill="#93c5fd" font-size="9" text-anchor="middle">1/g (R ∝ 1/g)</text>
            </svg>
          </div>
        </div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '② 等差數列與有限項求和（每 Δt = 0.2 s）' : '② Arithmetic Sequence & Finite Sum (Δt = 0.2 s)'}</div>
          <div class="tp-mono">x_n 公差 d_x = ${fmtSig(stepX)} m ｜ Δy_n 首項 a₁ = ${fmtSig(a1Y)} m, 公差 d_y = ${fmtSig(dY)} m<br>S(6) = 6/2 · [2a₁ + 5d_y] = <b>${fmtSig(3 * (2 * a1Y + 5 * dY))} m</b>（總垂直位移）</div>
          <table class="tp-table">
            <thead><tr><th>n</th><th>x_n (m)</th><th>Δy_n (m)</th><th>h₀+S_y(n)</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>
      `;
      return;
    }

    if (tab === 'trig3d') {
      const psi = (ts.azimDeg * Math.PI) / 180;
      const vMag = Math.max(1e-6, m.cur.speed);
      const phiIncl = (Math.asin(clamp(m.cur.vy / vMag, -1, 1)) * 180) / Math.PI;
      const theta360 = ((Math.atan2(m.cur.vy, m.cur.vx) * 180) / Math.PI + 360) % 360;

      // R(theta) curve over 0..90 deg
      const w = 360;
      const h = 104;
      let pts = '';
      let maxR = 1;
      const vals = [];
      for (let deg = 0; deg <= 90; deg += 3) {
        const tm = computeMetrics({ ...state, theta: deg, wall: false, compareMoon: false, t: 0 });
        vals.push({ deg, r: tm.range });
        if (tm.range > maxR) maxR = tm.range;
      }
      const mapX = (d) => 26 + (d / 90) * (w - 40);
      const mapY = (r) => h - 18 - (r / maxR) * (h - 30);
      pts = vals.map((p) => `${mapX(p.deg).toFixed(1)},${mapY(p.r).toFixed(1)}`).join(' ');
      const curM = computeMetrics({ ...state, wall: false, compareMoon: false, t: 0 });

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 14.1/14.2</span><span class="lo-tag core">🟢 Core LO 14.6/14.7</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '① 三維速度向量、水平面投影與傾角 φ（LO 14.6 / 14.7）' : '① 3D Velocity Projection & Plane Inclination φ'}</div>
          <div class="tp-row">
            <label for="tp-azim">${zh ? '方位角 ψ：' : 'Azimuth ψ:'} <b>${ts.azimDeg}°</b></label>
            <input type="range" id="tp-azim" min="0" max="60" step="2" value="${ts.azimDeg}" style="flex:1"/>
          </div>
          <div class="tp-mono">
            水平投影長度 v_proj = vx = <b>${fmtSig(m.cur.vx)} m s⁻¹</b><br>
            與水平面傾角 φ = arcsin(vy / |v|) = <b>${fmtSig(phiIncl)}°</b><br>
            反求標準方向角 θ ∈ [0°, 360°)：<b>${fmtSig(theta360)}°</b>
          </div>
        </div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '② 射程函數 R(θ) 圖像（LO 14.1 · 平地極值在 45°）' : '② Range Function R(θ) Graph (Max at 45° for h₀=0)'}</div>
          <svg class="tp-svg" viewBox="0 0 ${w} ${h}" aria-label="Range vs Launch Angle">
            <line x1="26" y1="${h - 18}" x2="${w - 12}" y2="${h - 18}" stroke="#60a5fa" stroke-width="1.2"/>
            <polyline fill="none" stroke="#34d399" stroke-width="2.2" points="${pts}"/>
            <line x1="${mapX(45).toFixed(1)}" y1="10" x2="${mapX(45).toFixed(1)}" y2="${h - 18}" stroke="#fbbf24" stroke-dasharray="4 3"/>
            <circle cx="${mapX(state.theta).toFixed(1)}" cy="${mapY(curM.range).toFixed(1)}" r="4.5" fill="#fb7185"/>
            <text x="${mapX(45).toFixed(1)}" y="${h - 5}" fill="#fde68a" font-size="9.5" text-anchor="middle">45°</text>
          </svg>
        </div>
      `;
      bodyEl.querySelector('#tp-azim').oninput = (e) => {
        ts.azimDeg = Number(e.target.value);
        onOverlayChange({ type: 'trig3d', azimDeg: ts.azimDeg });
        renderBody();
      };
      return;
    }

    if (tab === 'prob') {
      const { shiftAdd, scaleMult, targetR, jitterDeg, samples } = ts.prob;
      const trans = samples.map((r) => r * scaleMult + shiftAdd);
      const sorted = [...trans].sort((a, b) => a - b);
      const qs = calcQuartiles(sorted);
      const iqr = qs.q3 - qs.q1;
      const mean = sorted.reduce((a, b) => a + b, 0) / sorted.length;
      const variance = sorted.reduce((a, b) => a + (b - mean) * (b - mean), 0) / sorted.length;
      const stdDev = Math.sqrt(variance);
      const pHit = sorted.filter((r) => r > targetR).length / sorted.length;

      // Box-and-Whisker SVG
      const w = 360;
      const h = 76;
      const spanMin = Math.max(0, qs.min - 4);
      const spanMax = qs.max + 4;
      const mx = (v) => 20 + ((v - spanMin) / Math.max(0.1, spanMax - spanMin)) * (w - 40);

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 16.1–16.5</span><span class="lo-tag core">🟢 Core LO 17.1–17.7</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '發射 60 次角度擾動之離差框線圖與數據變換陷阱' : '60-Trial Jitter Box-Plot & Dispersion Transform (LO 17.7)'}</div>
          <div class="tp-btn-row">
            <button type="button" class="pill-btn" id="tp-btn-resample">${zh ? '🎲 重新模擬 60 次' : '🎲 Resample (N=60)'}</button>
            <button type="button" class="pill-btn ${shiftAdd !== 0 ? 'active' : ''}" id="tp-btn-shift5">+5 m 平移</button>
            <button type="button" class="pill-btn ${scaleMult !== 1 ? 'active' : ''}" id="tp-btn-scale15">×1.5 縮放</button>
          </div>
          <svg class="tp-svg" viewBox="0 0 ${w} ${h}" style="margin-top:6px" aria-label="Box and Whisker plot">
            <line x1="${mx(qs.min).toFixed(1)}" y1="34" x2="${mx(qs.q1).toFixed(1)}" y2="34" stroke="#94a3b8" stroke-width="2"/>
            <line x1="${mx(qs.q3).toFixed(1)}" y1="34" x2="${mx(qs.max).toFixed(1)}" y2="34" stroke="#94a3b8" stroke-width="2"/>
            <line x1="${mx(qs.min).toFixed(1)}" y1="22" x2="${mx(qs.min).toFixed(1)}" y2="46" stroke="#94a3b8" stroke-width="2"/>
            <line x1="${mx(qs.max).toFixed(1)}" y1="22" x2="${mx(qs.max).toFixed(1)}" y2="46" stroke="#94a3b8" stroke-width="2"/>
            <rect x="${mx(qs.q1).toFixed(1)}" y="16" width="${Math.max(2, mx(qs.q3) - mx(qs.q1)).toFixed(1)}" height="36" fill="rgba(56,189,248,0.24)" stroke="#38bdf8" stroke-width="2"/>
            <line x1="${mx(qs.med).toFixed(1)}" y1="16" x2="${mx(qs.med).toFixed(1)}" y2="52" stroke="#fbbf24" stroke-width="2.6"/>
            <text x="${mx(qs.min).toFixed(1)}" y="66" fill="#cbd5e1" font-size="9.5" text-anchor="middle">${fmtSig(qs.min)}</text>
            <text x="${mx(qs.med).toFixed(1)}" y="11" fill="#fde68a" font-size="9.5" text-anchor="middle">Med ${fmtSig(qs.med)}</text>
            <text x="${mx(qs.max).toFixed(1)}" y="66" fill="#cbd5e1" font-size="9.5" text-anchor="middle">${fmtSig(qs.max)}</text>
          </svg>
          <div class="tp-mono" id="tp-prob-stats">
            σ_θ = ±${jitterDeg.toFixed(1)}° ｜ Q₁ = ${fmtSig(qs.q1)}, 中位數 = <b id="tp-prob-med">${qs.med.toFixed(2)}</b>, Q₃ = ${fmtSig(qs.q3)}<br>
            四分位數間距 IQR = ${fmtSig(iqr)} m ｜ 標準差 σ = <b id="tp-prob-sd">${stdDev.toFixed(4)}</b> m ｜ 方差 σ² = ${fmtSig(variance)}<br>
            實驗概率 P(R > ${targetR} m) = <b>${fmtSig(pHit * 100)}%</b>（LO 17.7：加常數不改 σ；乘 k 令 σ 變 k 倍！）
          </div>
        </div>
      `;
      bodyEl.querySelector('#tp-btn-resample').onclick = () => {
        ts.prob.seed += 17;
        regenProbSamples();
        renderBody();
      };
      bodyEl.querySelector('#tp-btn-shift5').onclick = () => {
        ts.prob.shiftAdd = ts.prob.shiftAdd === 0 ? 5 : 0;
        renderBody();
      };
      bodyEl.querySelector('#tp-btn-scale15').onclick = () => {
        ts.prob.scaleMult = ts.prob.scaleMult === 1 ? 1.5 : 1;
        renderBody();
      };
      return;
    }

    if (tab === 'logDrag') {
      const { lossPct, targetPct } = ts.logDrag;
      const r = 1 - lossPct / 100;
      const f = targetPct / 100;
      const nExact = Math.log10(f) / Math.log10(r);
      const nReq = Math.ceil(nExact - 1e-12);

      // Bar chart
      const nBars = Math.max(10, Math.min(18, nReq + 4));
      const w = 360;
      const h = 92;
      const bw = (w - 30) / nBars;
      const bars = Array.from({ length: nBars }, (_, n) => {
        const val = Math.pow(r, n);
        const bh = val * (h - 28);
        const fill = n >= nReq ? '#34d399' : '#38bdf8';
        return `<rect x="${(18 + n * bw).toFixed(1)}" y="${(h - 16 - bh).toFixed(1)}" width="${Math.max(4, bw - 3).toFixed(1)}" height="${bh.toFixed(1)}" fill="${fill}" rx="2"/>`;
      }).join('');
      const threshY = (h - 16 - f * (h - 28)).toFixed(1);

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 3.x / 7.3 / 7.4</span><span class="lo-tag phy">🔵 連續阻力屬物理/M2</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '離散空氣阻力指數衰減：求降至目標比例所需步數' : 'Discrete Drag Exponential Decay via Common Log'}</div>
          <div class="tp-row">
            <label>每步損耗 k = <b>${lossPct}%</b> <input type="range" id="tp-log-k" min="2" max="25" step="1" value="${lossPct}"/></label>
            <label>目標餘下 <b>${targetPct}%</b> <input type="range" id="tp-log-f" min="10" max="80" step="5" value="${targetPct}"/></label>
          </div>
          <svg class="tp-svg" viewBox="0 0 ${w} ${h}" style="margin-top:6px" aria-label="Geometric drag decay bar chart">
            ${bars}
            <line x1="16" y1="${threshY}" x2="${w - 10}" y2="${threshY}" stroke="#fbbf24" stroke-dasharray="4 3" stroke-width="1.5"/>
          </svg>
          <div class="tp-mono" id="tp-log-steps">
            方程：(1 − ${r.toFixed(2) === '1.00' ? '0' : (lossPct / 100).toFixed(2)})ⁿ ≤ ${f.toFixed(2)} ⇒ ${r.toFixed(2)}ⁿ ≤ ${f.toFixed(2)}<br>
            取對數（注意 log ${r.toFixed(2)} < 0，<b>不等號須轉向</b>）：<br>
            n ≥ log(${f.toFixed(2)}) / log(${r.toFixed(2)}) ≈ ${fmtSig(nExact)} ⇒ 最少需要整數 <b>n* = ${nReq}</b> 步！
          </div>
        </div>
      `;
      bodyEl.querySelector('#tp-log-k').oninput = (e) => {
        ts.logDrag.lossPct = Number(e.target.value);
        renderBody();
      };
      bodyEl.querySelector('#tp-log-f').oninput = (e) => {
        ts.logDrag.targetPct = Number(e.target.value);
        renderBody();
      };
      return;
    }

    if (tab === 'mission') {
      const c1 = state.h0 === 0 && state.wall && Math.abs(state.wallX - 46) < 0.25 && Math.abs(state.wallH - 9.5) < 0.25;
      const c2 = c1 && !m.isVertical && m.delta !== null && m.delta > 0;
      const c3 = c2 && m.clearedWall;
      const c4 = c3 && m.range >= 50 && m.range <= 55;
      const marks = (c1 ? 1 : 0) + (c2 ? 1 : 0) + (c3 ? 1 : 0) + (c4 ? 1 : 0);

      bodyEl.innerHTML = `
        <div class="tp-badge-row"><span class="lo-tag core">🟢 Core LO 19 / 20 探究</span></div>
        <div class="tp-card">
          <div class="tp-sec-title">${zh ? '🎯 工程設計任務：過高牆兼命中 50–55 m 靶區' : '🎯 Design Mission: Clear Wall & Hit 50–55 m Zone'}</div>
          <div class="tp-hint">${zh ? '條件：於平地 (h₀ = 0) 發射，必須跨越位於 xw = 46 m、高 Hw = 9.5 m 之高牆，且最終落點 R ∈ [50, 55] m。' : 'Launch from h₀ = 0, clear wall at xw = 46 m (Hw = 9.5 m), and land inside R ∈ [50, 55] m.'}</div>
          <div class="tp-btn-row" style="margin-top:6px">
            <button type="button" class="pill-btn" id="tp-btn-loadm">${zh ? '⚡ 載入任務場景' : '⚡ Load Mission Scene'}</button>
            <button type="button" class="pill-btn quiz" id="tp-btn-solvem">${zh ? '💡 套用參考解 (u=24.0, θ=56°)' : '💡 Apply Solution (u=24.0, θ=56°)'}</button>
          </div>
          <div class="tp-result ${marks === 4 ? '' : 'warn'}" id="tp-mission-score" style="margin-top:7px">
            ${zh ? `即時給分判定：<b>${marks} / 4 分</b>` : `Live Rubric Score: <b>${marks} / 4</b>`}
          </div>
          <div class="tp-mono">
            ${c1 ? '✅' : '⬜'} (1M) 設定平地 h₀ = 0 及高牆 (xw=46 m, Hw=9.5 m)<br>
            ${c2 ? '✅' : '⬜'} (1M) 牆位判別式 Δ_w > 0（頂點高於 9.5 m）<br>
            ${c3 ? '✅' : '⬜'} (1A) 滿足不等式 y(46) ≥ 9.5 m（現時 ${c1 && !m.isVertical ? fmtSig(m.yAtWall) + ' m' : '—'}）<br>
            ${c4 ? '✅' : '⬜'} (1A) 平地射程 R ∈ [50, 55] m（現時 ${fmtSig(m.range)} m）
          </div>
        </div>
      `;
      bodyEl.querySelector('#tp-btn-loadm').onclick = () => {
        onOverlayChange({ type: 'mission', minR: 50, maxR: 55 });
        onApplySimPatch({
          preset: 'wallDelta',
          u: 22,
          theta: 45,
          h0: 0,
          wall: true,
          wallX: 46,
          wallH: 9.5,
          compareAngles: false,
          compareMoon: false,
          showRoots: true,
          showLine: false,
        });
      };
      bodyEl.querySelector('#tp-btn-solvem').onclick = () => {
        onOverlayChange({ type: 'mission', minR: 50, maxR: 55 });
        onApplySimPatch({
          preset: 'wallDelta',
          u: 24.0,
          theta: 56,
          h0: 0,
          wall: true,
          wallX: 46,
          wallH: 9.5,
          compareAngles: false,
          compareMoon: false,
          showRoots: true,
          showLine: false,
          timeFrac: 0.78,
        });
      };
    }
  }

  return {
    open(tabId = state.activeTopic) {
      state.topicsOpen = true;
      state.activeTopic = tabId;
      panelEl.classList.add('open');
      selectTab(tabId);
    },
    close() {
      state.topicsOpen = false;
      panelEl.classList.remove('open');
      onOverlayChange(null);
    },
    refresh() {
      if (state.topicsOpen) {
        renderTabs();
        renderBody();
      }
    },
  };
}
