import { EARTH_G, I18N, fmtSig } from './labData.js';
import { computeMetrics } from './labScene3d.js';

export const LESSON_SCENES = [
  { id: 'formulas', zh: '1. 公式與特殊角', en: '1. Equations' },
  { id: 'intercepts', zh: '2. x-截距求解', en: '2. x-Intercepts' },
  { id: 'vertices', zh: '3. 頂點 1:2:3', en: '3. Vertices' },
  { id: 'factor3', zh: '4. 核心證明 ×3', en: '4. Proof ×3' },
  { id: 'stretch', zh: '5. 垂直拉長變換', en: '5. Stretch ×s' },
  { id: 'trapH0', zh: '6. h₀>0 陷阱', en: '6. h₀>0 Trap' },
];

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function createLessonController({ panelEl, state, onOverlayChange, onApplySimPatch, getLang }) {
  const stepperEl = panelEl.querySelector('#lesson-stepper');
  const progressFillEl = panelEl.querySelector('#lesson-progress-fill');
  const stageEl = panelEl.querySelector('#lesson-stage');
  const uNoteEl = panelEl.querySelector('#lesson-u-badge');
  const prevBtn = panelEl.querySelector('#ls-prev');
  const autoBtn = panelEl.querySelector('#ls-auto');
  const replayBtn = panelEl.querySelector('#ls-replay');
  const nextBtn = panelEl.querySelector('#ls-next');

  let sceneIdx = 0;
  let stretchS = 1.0;
  let h0Trap = 6.0;
  let autoPlay = false;
  let autoTimer = null;
  let stretchRaf = null;
  let animEpoch = 0;

  function stopTimers() {
    autoPlay = false;
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    if (stretchRaf) {
      cancelAnimationFrame(stretchRaf);
      stretchRaf = null;
    }
  }

  function emitOverlay() {
    if (!state.lessonOpen) {
      onOverlayChange(null);
      return;
    }
    onOverlayChange({
      type: 'lesson304560',
      sceneIdx,
      u: state.u,
      stretchS,
      h0Val: h0Trap,
    });
  }

  function scheduleNextAuto() {
    if (!autoPlay || !state.lessonOpen) return;
    if (autoTimer) clearTimeout(autoTimer);
    autoTimer = setTimeout(() => {
      if (!autoPlay || !state.lessonOpen) return;
      if (sceneIdx < LESSON_SCENES.length - 1) {
        goScene(sceneIdx + 1, false);
      } else {
        autoPlay = false;
        renderChrome();
      }
    }, 5200);
  }

  function playStretchTween() {
    if (stretchRaf) cancelAnimationFrame(stretchRaf);
    stretchS = 1.0;
    const t0 = performance.now();
    const dur = 1800;
    const tick = (now) => {
      if (!state.lessonOpen || sceneIdx !== 4) return;
      const p = clamp((now - t0) / dur, 0, 1);
      // Cubic ease in-out
      const ease = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
      stretchS = 1.0 + 2.0 * ease;
      const sl = stageEl.querySelector('#ls-stretch');
      if (sl) sl.value = stretchS.toFixed(2);
      updateScene5DynamicOnly();
      emitOverlay();
      if (p < 1) {
        stretchRaf = requestAnimationFrame(tick);
      } else {
        stretchS = 3.0;
        stretchRaf = null;
        updateScene5DynamicOnly();
        emitOverlay();
      }
    };
    stretchRaf = requestAnimationFrame(tick);
  }

  function updateScene5DynamicOnly() {
    const lu = state.u;
    const m30 = computeMetrics({ u: lu, theta: 30, h0: 0, wall: false, compareMoon: false, t: 0 });
    const readout = stageEl.querySelector('#ls-stretch-readout');
    if (readout) {
      const kCur = m30.k * stretchS;
      readout.innerHTML =
        `倍數 <b>s = ${stretchS.toFixed(2)}×</b> ｜ 頂點高度 <b>k(s) = ${fmtSig(kCur)} m</b>（${fmtSig(m30.k)} → ${fmtSig(m30.k * 3)} m）<br>` +
        `正 x-截距 <span class="cfac">x = ${fmtSig(m30.range)} m</span>（釘死完全不變！）`;
    }
    const morphPath = stageEl.querySelector('#ls-svg-morph');
    if (morphPath) {
      const w = 360;
      const h = 118;
      const mapX = (x) => 22 + (x / (m30.range * 1.08)) * (w - 36);
      const yMax = Math.max(10, m30.k * 3.15);
      const mapY = (y) => h - 18 - (y / yMax) * (h - 28);
      let pts = '';
      for (let i = 0; i <= 40; i++) {
        const tt = (i / 40) * m30.tFlight;
        const px = m30.vx0 * tt;
        const py = stretchS * Math.max(0, m30.vy0 * tt - 0.5 * EARTH_G * tt * tt);
        pts += `${mapX(px).toFixed(1)},${mapY(py).toFixed(1)} `;
      }
      morphPath.setAttribute('points', pts.trim());
    }
  }

  function renderChrome() {
    const lang = getLang();
    const zh = lang === 'zh';
    const txt = I18N[lang];
    uNoteEl.textContent = `u = ${state.u.toFixed(1)} m s⁻¹ | g = ${EARTH_G}`;
    stepperEl.innerHTML = '';
    LESSON_SCENES.forEach((sc, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `ls-step-btn ${sceneIdx === idx ? 'active' : ''}`;
      b.textContent = sc[lang];
      b.setAttribute('aria-pressed', String(sceneIdx === idx));
      b.onclick = () => {
        autoPlay = false;
        goScene(idx, false);
      };
      stepperEl.appendChild(b);
    });

    progressFillEl.style.width = `${((sceneIdx + 1) / LESSON_SCENES.length) * 100}%`;
    prevBtn.textContent = txt.lessonPrev;
    prevBtn.disabled = sceneIdx === 0;
    nextBtn.textContent = txt.lessonNext;
    nextBtn.disabled = sceneIdx === LESSON_SCENES.length - 1;
    autoBtn.textContent = autoPlay ? txt.lessonAutoPause : txt.lessonAutoPlay;
    autoBtn.classList.toggle('active', autoPlay);
    replayBtn.textContent = txt.lessonReplay;

    const uBtn28 = panelEl.querySelector('#ls-u28');
    const uBtn22 = panelEl.querySelector('#ls-u22');
    if (uBtn28 && uBtn22) {
      uBtn28.textContent = zh ? '🎯 u=28.0 (整數 10/20/30)' : '🎯 u=28.0 (Clean 10/20/30)';
      uBtn22.textContent = zh ? 'u=22.0 (原預設)' : 'u=22.0 (Orig)';
      uBtn28.classList.toggle('active', Math.abs(state.u - 28.0) < 0.15);
      uBtn22.classList.toggle('active', Math.abs(state.u - 22.0) < 0.15);
    }
  }

  function renderStage() {
    const lang = getLang();
    const zh = lang === 'zh';
    const lu = state.u;
    const isClean28 = Math.abs(lu - 28.0) < 0.15;
    const m30 = computeMetrics({ u: lu, theta: 30, h0: 0, wall: false, compareMoon: false, t: 0 });
    const m45 = computeMetrics({ u: lu, theta: 45, h0: 0, wall: false, compareMoon: false, t: 0 });
    const m60 = computeMetrics({ u: lu, theta: 60, h0: 0, wall: false, compareMoon: false, t: 0 });
    animEpoch++;

    if (sceneIdx === 0) {
      const frac30 = isClean28 ? `<span class="mn-frac">≈ −(1/120)x² + (1/√3)x</span>` : '';
      const frac45 = isClean28 ? `<span class="mn-frac">≈ −(1/80)x² + x</span>` : '';
      const frac60 = isClean28 ? `<span class="mn-frac">≈ −(1/40)x² + √3x</span>` : '';
      stageEl.innerHTML = `
        <div class="mn-card mn-step" style="--d:0" data-ep="${animEpoch}">
          <div class="mn-heading">${zh ? '第 1 幕 · 二次公式與特殊角係數（Core LO 14.1）' : 'Scene 1 · Quadratic Formulas & Special Angles'}</div>
          <div class="mn-eq">拋物線通式 (h₀ = 0)：<br>y = ax² + bx，其中 <span class="c45">a = −g / (2u² cos²θ)</span>，<b>b = tan θ</b></div>
        </div>
        <div class="mn-card mn-step" style="--d:1">
          <div class="mn-row-tag"><span class="c30">● 30°</span> cos²30° = <b>3/4</b>，tan 30° = <b>1/√3</b></div>
          <div class="mn-eq c30">y₃₀°(x) ≈ ${fmtSig(m30.a)}x² + ${fmtSig(m30.b)}x ${frac30}</div>
        </div>
        <div class="mn-card mn-step" style="--d:2">
          <div class="mn-row-tag"><span class="c45">● 45°</span> cos²45° = <b>1/2</b>，tan 45° = <b>1</b></div>
          <div class="mn-eq c45">y₄₅°(x) ≈ ${fmtSig(m45.a)}x² + ${fmtSig(m45.b)}x ${frac45}</div>
        </div>
        <div class="mn-card mn-step" style="--d:3">
          <div class="mn-row-tag"><span class="c60">● 60°</span> cos²60° = <b>1/4</b>，tan 60° = <b>√3</b></div>
          <div class="mn-eq c60">y₆₀°(x) ≈ ${fmtSig(m60.a)}x² + ${fmtSig(m60.b)}x ${frac60}</div>
        </div>
      `;
    } else if (sceneIdx === 1) {
      const surdNote = isClean28 ? ' (≈ 40√3)' : '';
      const surd45 = isClean28 ? ' (≈ 80)' : '';
      stageEl.innerHTML = `
        <div class="mn-card mn-step" style="--d:0" data-ep="${animEpoch}">
          <div class="mn-heading">${zh ? '第 2 幕 · 因式分解求 x-截距（Core LO 1.2 / 1.3）' : 'Scene 2 · Factoring for x-Intercepts'}</div>
          <div class="mn-eq">設 <b>y = 0</b>：<br>ax² + bx = 0 ⇒ <b>x(ax + b) = 0</b> ⇒ x = 0 或 <b>x = −b / a</b></div>
        </div>
        <div class="mn-card mn-step" style="--d:1">
          <div class="mn-eq c30">● 30° 截距：x = 0 或 −${fmtSig(m30.b)} / (${fmtSig(m30.a)}) = <b>${fmtSig(m30.range)} m${surdNote}</b></div>
          <div class="mn-eq c45">● 45° 截距：x = 0 或 −${fmtSig(m45.b)} / (${fmtSig(m45.a)}) = <b>${fmtSig(m45.range)} m${surd45}</b></div>
          <div class="mn-eq c60">● 60° 截距：x = 0 或 −${fmtSig(m60.b)} / (${fmtSig(m60.a)}) = <b>${fmtSig(m60.range)} m${surdNote}</b></div>
        </div>
        <div class="mn-focus-box mn-step" style="--d:2">
          ${zh ? `✨ 核心發現：<span class="c30">30°</span> 與 <span class="c60">60°</span> 的 −b/a 比值竟完全相同（同為 <span class="cfac">${fmtSig(m30.range)} m</span>），所以落於同一點！` : `Key Insight: 30° & 60° share the EXACT same x-intercept (${fmtSig(m30.range)} m)!`}
        </div>
      `;
    } else if (sceneIdx === 2) {
      const w = 360;
      const h = 92;
      const maxK = Math.max(5, m60.k * 1.15);
      const mapY = (k) => h - 14 - (k / maxK) * (h - 26);
      stageEl.innerHTML = `
        <div class="mn-card mn-step" style="--d:0" data-ep="${animEpoch}">
          <div class="mn-heading">${zh ? '第 3 幕 · 對稱軸中點法與配方法求頂點（Core LO 2.1 / 2.4）' : 'Scene 3 · Vertices & 1:2:3 Height Ratio'}</div>
          <div class="mn-eq">對稱軸 <b>h = (0 + β)/2 = −b/(2a)</b>；極大值 <b>k = −b²/(4a)</b>（配方法頂點式 y = a(x − h)² + k）</div>
        </div>
        <div class="mn-card mn-step" style="--d:1">
          <div class="mn-eq c30">● 30° 頂點：V = (<b>${fmtSig(m30.h)}</b>, <b>${fmtSig(m30.k)} m</b>) ｜ <span class="mn-tag">1 倍高度</span></div>
          <div class="mn-eq c45">● 45° 頂點：V = (<b>${fmtSig(m45.h)}</b>, <b>${fmtSig(m45.k)} m</b>) ｜ <span class="mn-tag">2 倍高度</span></div>
          <div class="mn-eq c60">● 60° 頂點：V = (<b>${fmtSig(m60.h)}</b>, <b>${fmtSig(m60.k)} m</b>) ｜ <span class="mn-tag">3 倍高度</span></div>
        </div>
        <div class="mn-card mn-step" style="--d:2">
          <svg class="tp-svg" viewBox="0 0 ${w} ${h}" aria-label="1:2:3 height comparison">
            <line x1="20" y1="${h - 14}" x2="${w - 14}" y2="${h - 14}" stroke="#60a5fa" stroke-width="1.2"/>
            <rect x="60" y="${mapY(m30.k).toFixed(1)}" width="52" height="${(h - 14 - mapY(m30.k)).toFixed(1)}" fill="rgba(56,189,248,0.45)" stroke="#38bdf8" rx="3"/>
            <rect x="154" y="${mapY(m45.k).toFixed(1)}" width="52" height="${(h - 14 - mapY(m45.k)).toFixed(1)}" fill="rgba(251,191,36,0.45)" stroke="#fbbf24" rx="3"/>
            <rect x="248" y="${mapY(m60.k).toFixed(1)}" width="52" height="${(h - 14 - mapY(m60.k)).toFixed(1)}" fill="rgba(52,211,153,0.45)" stroke="#34d399" rx="3"/>
            <text x="86" y="${(mapY(m30.k) - 3).toFixed(1)}" fill="#7dd3fc" font-size="9.5" text-anchor="middle">1× (${fmtSig(m30.k)})</text>
            <text x="180" y="${(mapY(m45.k) - 3).toFixed(1)}" fill="#fde68a" font-size="9.5" text-anchor="middle">2× (${fmtSig(m45.k)})</text>
            <text x="274" y="${(mapY(m60.k) - 3).toFixed(1)}" fill="#6ee7b7" font-size="9.5" text-anchor="middle">3× (${fmtSig(m60.k)})</text>
          </svg>
        </div>
      `;
    } else if (sceneIdx === 3) {
      stageEl.innerHTML = `
        <div class="mn-card mn-step" style="--d:0" data-ep="${animEpoch}">
          <div class="mn-heading">${zh ? '第 4 幕 · 核心證明：為何同 x-截距但頂點差 3 倍？' : 'Scene 4 · Algebraic Proof: y₆₀°(x) = 3·y₃₀°(x)'}</div>
          <div class="mn-eq">
            比較係數比率（無須微分，純 Core 代數）：<br>
            ① a₆₀° / a₃₀° = (1 / cos²60°) ÷ (1 / cos²30°) = 4 ÷ (4/3) = <span class="cfac">3</span><br>
            ② b₆₀° / b₃₀° = tan 60° ÷ tan 30° = √3 ÷ (1/√3) = <span class="cfac">3</span>
          </div>
        </div>
        <div class="mn-focus-box mn-step" style="--d:1">
          <div class="mn-eq" style="font-size:13px">
            抽出公因數 <span class="cfac">3</span>：<br>
            <span class="c60">y₆₀°(x)</span> = (<span class="cfac">3</span>a₃₀°)x² + (<span class="cfac">3</span>b₃₀°)x = <span class="cfac">3</span> · <span class="c30">y₃₀°(x)</span>
          </div>
        </div>
        <div class="mn-card mn-step" style="--d:2">
          <div class="mn-eq">
            <b>兩大推論：</b><br>
            1️⃣ 設 y = 0：<span class="cfac">3</span> · y₃₀°(x) = 0 ⇔ y₃₀°(x) = 0 ⇒ <b>x-截距不變</b>（${fmtSig(m30.range)} m）！<br>
            2️⃣ 對稱軸：h = −(<span class="cfac">3</span>b) / (2·<span class="cfac">3</span>a) = −b / (2a) ⇒ <b>同頂點橫坐標</b>（${fmtSig(m30.h)} m），但極大值 <b>k 乘 <span class="cfac">3</span></b>（${fmtSig(m30.k)} → ${fmtSig(m60.k)} m）！
          </div>
        </div>
      `;
    } else if (sceneIdx === 4) {
      const w = 360;
      const h = 118;
      const mapX = (x) => 22 + (x / (m30.range * 1.08)) * (w - 36);
      const yMax = Math.max(10, m30.k * 3.15);
      const mapY = (y) => h - 18 - (y / yMax) * (h - 28);
      const makePts = (mult) => {
        let s = '';
        for (let i = 0; i <= 40; i++) {
          const tt = (i / 40) * m30.tFlight;
          const px = m30.vx0 * tt;
          const py = mult * Math.max(0, m30.vy0 * tt - 0.5 * EARTH_G * tt * tt);
          s += `${mapX(px).toFixed(1)},${mapY(py).toFixed(1)} `;
        }
        return s.trim();
      };
      stageEl.innerHTML = `
        <div class="mn-card mn-step" style="--d:0" data-ep="${animEpoch}">
          <div class="mn-heading">${zh ? '第 5 幕 · 函數變換：沿 y 軸拉長 3 倍（Core LO 9.4）' : 'Scene 5 · Vertical Stretch y = s·f(x) (LO 9.4)'}</div>
          <div class="mn-eq">幾何意義：由 <span class="c30">y₃₀°(x)</span> 變成 <b>y = s · y₃₀°(x)</b>，即是保持水平距離不動，把每點高度同步乘以 <b>s</b>！</div>
        </div>
        <div class="mn-card mn-step" style="--d:1">
          <svg class="tp-svg" viewBox="0 0 ${w} ${h}" aria-label="Vertical stretch animation">
            <line x1="16" y1="${mapY(0).toFixed(1)}" x2="${w - 10}" y2="${mapY(0).toFixed(1)}" stroke="#60a5fa" stroke-width="1.2"/>
            <polyline fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-dasharray="4 3" points="${makePts(1)}"/>
            <polyline fill="none" stroke="#34d399" stroke-width="1.8" stroke-dasharray="4 3" points="${makePts(3)}"/>
            <polyline id="ls-svg-morph" fill="none" stroke="#fbbf24" stroke-width="2.6" points="${makePts(stretchS)}"/>
            <circle cx="${mapX(0).toFixed(1)}" cy="${mapY(0).toFixed(1)}" r="4.5" fill="#fb7185"/>
            <circle cx="${mapX(m30.range).toFixed(1)}" cy="${mapY(0).toFixed(1)}" r="4.5" fill="#fb7185"/>
            <text x="${mapX(m30.range).toFixed(1)}" y="${h - 4}" fill="#fda4af" font-size="9.5" text-anchor="middle">釘死 ${fmtSig(m30.range)} m</text>
          </svg>
          <div class="tp-row">
            <label for="ls-stretch">${zh ? '倍數滑桿 s：' : 'Stretch factor s:'}</label>
            <input type="range" id="ls-stretch" min="1.0" max="3.0" step="0.02" value="${stretchS.toFixed(2)}" style="flex:1"/>
            <button type="button" class="pill-btn quiz" id="ls-play-stretch">${zh ? '▶ 播放 1× → 3× 拉升' : '▶ Animate 1× → 3×'}</button>
          </div>
          <div class="tp-result" id="ls-stretch-readout" style="margin-top:6px"></div>
        </div>
      `;
      updateScene5DynamicOnly();
      stageEl.querySelector('#ls-stretch').oninput = (e) => {
        if (stretchRaf) {
          cancelAnimationFrame(stretchRaf);
          stretchRaf = null;
        }
        stretchS = Number(e.target.value);
        updateScene5DynamicOnly();
        emitOverlay();
      };
      stageEl.querySelector('#ls-play-stretch').onclick = playStretchTween;
    } else if (sceneIdx === 5) {
      const m30h = computeMetrics({ u: lu, theta: 30, h0: h0Trap, wall: false, compareMoon: false, t: 0 });
      const m60h = computeMetrics({ u: lu, theta: 60, h0: h0Trap, wall: false, compareMoon: false, t: 0 });
      const dR = Math.abs(m30h.range - m60h.range);
      stageEl.innerHTML = `
        <div class="mn-card mn-step" style="--d:0" data-ep="${animEpoch}">
          <div class="mn-heading">${zh ? '第 6 幕 · DSE 必考陷阱：h₀ > 0 時為何不再共根？' : 'Scene 6 · Exam Trap: Why h₀ > 0 Breaks Equal Range'}</div>
          <div class="mn-eq">
            當有發射高度 <b>h₀ &gt; 0</b>：<br>
            <span class="c60">y₆₀°(x)</span> = 3a₃₀°x² + 3b₃₀°x + <span class="cfac">h₀</span> ≠ 3(a₃₀°x² + b₃₀°x + h₀)
          </div>
        </div>
        <div class="mn-card mn-step" style="--d:1">
          <div class="tp-row">
            <label for="ls-h0">${zh ? '高台高度 h₀：' : 'Cliff h₀:'} <b>${h0Trap.toFixed(1)} m</b></label>
            <input type="range" id="ls-h0" min="0" max="14" step="0.5" value="${h0Trap}" style="flex:1"/>
          </div>
          <div class="tp-mono" style="margin-top:6px">
            ● 30° 落地正 x-截距：<span class="c30"><b>${fmtSig(m30h.range)} m</b></span><br>
            ● 60° 落地正 x-截距：<span class="c60"><b>${fmtSig(m60h.range)} m</b></span><br>
            ● 兩者分裂距離：<b>ΔR = ${fmtSig(dR)} m</b> ${dR < 0.1 ? '（平地重合！）' : '（常數項 h₀ 沒乘 3，不再等於 3y₃₀°！）'}
          </div>
        </div>
        <div class="mn-focus-box mn-step" style="--d:2">
          ${zh ? '✅ 總結：只有平地 h₀ = 0 時，y₆₀°(x) = 3y₃₀°(x) 成立 ⇒ 同 x-截距、頂點高 3 倍！' : 'Summary: Only when h₀ = 0 does y₆₀°(x) = 3y₃₀°(x) hold exact!'}
        </div>
      `;
      stageEl.querySelector('#ls-h0').oninput = (e) => {
        h0Trap = Number(e.target.value);
        renderStage();
        emitOverlay();
      };
    }
  }

  function goScene(idx, keepAuto = true) {
    sceneIdx = clamp(idx, 0, LESSON_SCENES.length - 1);
    if (!keepAuto && autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
    if (sceneIdx === 4 && stretchS === 3.0) stretchS = 1.0;
    renderChrome();
    renderStage();
    emitOverlay();
    if (autoPlay) scheduleNextAuto();
  }

  prevBtn.onclick = () => {
    autoPlay = false;
    goScene(sceneIdx - 1, false);
  };
  nextBtn.onclick = () => {
    autoPlay = false;
    goScene(sceneIdx + 1, false);
  };
  replayBtn.onclick = () => {
    renderStage();
    emitOverlay();
    if (sceneIdx === 4) playStretchTween();
  };
  autoBtn.onclick = () => {
    autoPlay = !autoPlay;
    renderChrome();
    if (autoPlay) {
      if (sceneIdx === 4) playStretchTween();
      scheduleNextAuto();
    } else if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  };
  const u28Btn = panelEl.querySelector('#ls-u28');
  const u22Btn = panelEl.querySelector('#ls-u22');
  if (u28Btn) {
    u28Btn.onclick = () => onApplySimPatch({ u: 28.0 });
  }
  if (u22Btn) {
    u22Btn.onclick = () => onApplySimPatch({ u: 22.0 });
  }

  return {
    open(idx = 0) {
      state.lessonOpen = true;
      stretchS = 1.0;
      panelEl.classList.add('open');
      goScene(idx, false);
    },
    close() {
      stopTimers();
      state.lessonOpen = false;
      panelEl.classList.remove('open');
      onOverlayChange(null);
    },
    setStretch(sVal) {
      stretchS = clamp(sVal, 1.0, 3.0);
      if (sceneIdx === 4 && state.lessonOpen) {
        const sl = stageEl.querySelector('#ls-stretch');
        if (sl) sl.value = stretchS.toFixed(2);
        updateScene5DynamicOnly();
        emitOverlay();
      }
    },
    setH0Trap(val) {
      h0Trap = clamp(val, 0, 14);
      if (sceneIdx === 5 && state.lessonOpen) {
        renderStage();
        emitOverlay();
      }
    },
    refresh() {
      if (!state.lessonOpen) return;
      renderChrome();
      renderStage();
      emitOverlay();
    },
  };
}
