import { EARTH_G, I18N, PRESETS, EXAM_PINS, MC_QUESTIONS } from './labData.js';
import { createLabScene3D, computeMetrics } from './labScene3d.js';

const stageWrap = document.getElementById('stage-wrap');
const canvas = document.getElementById('gl-canvas');
const pinsLayer = document.getElementById('pins-layer');
const hudGrid = document.getElementById('hud-grid');

const state = {
  lang: 'zh',
  lens: 'fusion',
  preset: 'range45',
  view: '3d',
  u: 22,
  theta: 45,
  h0: 0,
  wall: false,
  wallX: 24,
  wallH: 9.5,
  compareAngles: true,
  compareMoon: false,
  dropSphere: false,
  showRoots: false,
  showLine: false,
  lineM: 0.28,
  lineD: 4.0,
  showCts: false,
  t: 1.4,
  playing: true,
  speedMult: 0.5,
  showPins: true,
  mobHudTab: 'maths',
  activePinId: null,
  quizOpen: false,
  quizIdx: 0,
  quizPicked: null,
};

const scene3d = createLabScene3D(canvas);
let pinEls = {};

function syncResize() {
  const rect = stageWrap.getBoundingClientRect();
  scene3d.resize(Math.max(260, Math.floor(rect.width)), Math.max(220, Math.floor(rect.height)));
}
window.addEventListener('resize', syncResize);
syncResize();

function buildStaticControls() {
  const txt = I18N[state.lang];
  document.getElementById('lbl-brand').textContent = txt.brand;
  document.getElementById('btn-lens-maths').textContent = txt.lensMaths;
  document.getElementById('btn-lens-physics').textContent = txt.lensPhysics;
  document.getElementById('btn-lens-fusion').textContent = txt.lensFusion;
  document.getElementById('btn-lang').textContent = txt.langBtn;
  document.getElementById('btn-quiz').textContent = txt.quizBtn;
  document.getElementById('btn-pins').textContent = txt.pinsToggle;
  document.getElementById('lbl-assumptions').textContent = txt.assumptions;
  document.getElementById('lbl-hud-maths').textContent = txt.hudMaths;
  document.getElementById('lbl-hud-physics').textContent = txt.hudPhysics;
  document.getElementById('lbl-energy-title').textContent = txt.energyTitle;
  document.getElementById('lbl-ke').textContent = txt.keLbl;
  document.getElementById('lbl-pe').textContent = txt.peLbl;
  document.getElementById('lbl-u').textContent = txt.sliders.u;
  document.getElementById('lbl-theta').textContent = txt.sliders.theta;
  document.getElementById('lbl-h0').textContent = txt.sliders.h0;
  document.getElementById('lbl-wallX').textContent = txt.sliders.wallX;
  document.getElementById('lbl-wallH').textContent = txt.sliders.wallH;
  document.getElementById('lbl-lineM').textContent = txt.sliders.lineM;
  document.getElementById('lbl-lineD').textContent = txt.sliders.lineD;
  document.getElementById('btn-cts').textContent = txt.ctsBtn;
  document.getElementById('btn-cts').classList.toggle('active', state.showCts);
  document.getElementById('btn-snap-tan').textContent = txt.snapTanBtn;

  const pStrip = document.getElementById('preset-strip');
  pStrip.innerHTML = '';
  Object.keys(PRESETS).forEach((key) => {
    const b = document.createElement('button');
    b.className = `preset-btn ${state.preset === key ? 'active' : ''}`;
    b.textContent = txt.presets[key];
    b.onclick = () => applyPreset(key);
    pStrip.appendChild(b);
  });

  const cStrip = document.getElementById('cam-strip');
  cStrip.innerHTML = '';
  Object.entries(txt.views).forEach(([vk, label]) => {
    const b = document.createElement('button');
    b.className = `cam-btn ${state.view === vk ? 'active' : ''}`;
    b.textContent = label;
    b.onclick = () => {
      state.view = vk;
      scene3d.setCameraView(vk);
      buildStaticControls();
      stepFrame(true);
    };
    cStrip.appendChild(b);
  });

  // Independent Toggles (30/60 compare, Wall, Roots, Line, Moon, Free-fall)
  const tStrip = document.getElementById('toggle-strip');
  tStrip.innerHTML = '';
  ['compareAngles', 'wall', 'showRoots', 'showLine', 'compareMoon', 'dropSphere'].forEach((tk) => {
    const b = document.createElement('button');
    b.className = `toggle-btn ${state[tk] ? 'active' : ''}`;
    b.textContent = txt.toggles[tk];
    b.onclick = () => {
      state[tk] = !state[tk];
      syncSlidersDOM();
      buildStaticControls();
      stepFrame(true);
    };
    tStrip.appendChild(b);
  });

  pinsLayer.innerHTML = '';
  pinEls = {};
  EXAM_PINS.forEach((p) => {
    const el = document.createElement('button');
    el.className = `pin-chip ${state.activePinId === p.id ? 'active' : ''}`;
    el.style.borderColor = p.color;
    el.innerHTML = `<span class="dot" style="background:${p.color}"></span><span>${state.lang === 'zh' ? p.shortZh : p.shortEn}</span>`;
    el.onclick = () => openPin(state.activePinId === p.id ? null : p.id);
    pinsLayer.appendChild(el);
    pinEls[p.id] = el;
  });

  document.getElementById('btn-play').textContent = state.playing ? txt.controls.pause : txt.controls.play;
  updateSpeedBtn();
  document.getElementById('btn-reset').textContent = txt.controls.reset;

  if (state.activePinId) openPin(state.activePinId);
  if (state.quizOpen) renderQuiz();
}

function applyPreset(key, overrideTime = null) {
  const p = PRESETS[key];
  if (!p) return;
  state.preset = key;
  state.u = p.u;
  state.theta = p.theta;
  state.h0 = p.h0;
  state.wall = p.wall;
  state.wallX = p.wallX;
  state.wallH = p.wallH;
  state.compareAngles = p.compareAngles;
  state.compareMoon = p.compareMoon;
  state.dropSphere = p.dropSphere;
  state.showRoots = Boolean(p.showRoots);
  state.showLine = Boolean(p.showLine);
  state.lineM = p.lineM ?? 0.28;
  state.lineD = p.lineD ?? 4.0;

  const m = computeMetrics({ ...state, t: 0 });
  if (overrideTime !== null) {
    state.t = overrideTime === 'peak' ? m.tPeak : m.tAnimMax * overrideTime;
    state.playing = false;
  } else if (p.pauseFraction === 'peak') {
    state.t = m.tPeak;
    state.playing = false;
  } else {
    state.t = m.tAnimMax * 0.14;
    state.playing = true;
  }
  syncSlidersDOM();
  buildStaticControls();
}

function syncSlidersDOM() {
  document.getElementById('sl-u').value = state.u;
  document.getElementById('sl-theta').value = state.theta;
  document.getElementById('sl-h0').value = state.h0;
  document.getElementById('sl-wallX').value = state.wallX;
  document.getElementById('sl-wallH').value = state.wallH;
  document.getElementById('sl-lineM').value = state.lineM;
  document.getElementById('sl-lineD').value = state.lineD;

  document.getElementById('num-u').textContent = `${state.u.toFixed(1)} m s⁻¹`;
  document.getElementById('num-theta').textContent = `${state.theta}°`;
  document.getElementById('num-h0').textContent = `${state.h0.toFixed(1)} m`;
  document.getElementById('num-wallX').textContent = `${state.wallX.toFixed(1)} m`;
  document.getElementById('num-wallH').textContent = `${state.wallH.toFixed(1)} m`;
  document.getElementById('num-lineM').textContent = state.lineM.toFixed(2);
  document.getElementById('num-lineD').textContent = `${state.lineD.toFixed(1)} m`;

  document.getElementById('item-wall-x').style.display = state.wall ? 'block' : 'none';
  document.getElementById('item-wall-h').style.display = state.wall ? 'block' : 'none';
  document.getElementById('item-line-m').style.display = state.showLine ? 'block' : 'none';
  document.getElementById('item-line-d').style.display = state.showLine ? 'block' : 'none';
  document.getElementById('btn-snap-tan').style.display = state.showLine ? 'inline-block' : 'none';
}

function openPin(pinId) {
  state.activePinId = pinId;
  const drawer = document.getElementById('pin-drawer');
  if (!pinId) {
    drawer.classList.remove('open');
    Object.values(pinEls).forEach((el) => el.classList.remove('active'));
    return;
  }
  const pin = EXAM_PINS.find((p) => p.id === pinId);
  if (!pin) return;
  const txt = I18N[state.lang];
  const info = pin[state.lang];
  document.getElementById('pin-d-title').textContent = info.title;
  document.getElementById('pin-d-formula').textContent = info.formula;
  document.getElementById('pin-d-mark-lbl').textContent = txt.markTag;
  document.getElementById('pin-d-mark').textContent = info.mark;
  document.getElementById('pin-d-trap-lbl').textContent = txt.trapTag;
  document.getElementById('pin-d-trap').textContent = info.trap;
  drawer.classList.add('open');
  Object.entries(pinEls).forEach(([k, el]) => el.classList.toggle('active', k === pinId));
}

function renderQuiz() {
  const txt = I18N[state.lang];
  const qObj = MC_QUESTIONS[state.quizIdx];
  const content = qObj[state.lang];
  document.getElementById('quiz-title').textContent = `${txt.quizTitle} (${state.quizIdx + 1}/${MC_QUESTIONS.length})`;
  document.getElementById('quiz-q').textContent = content.q;
  document.getElementById('quiz-next').textContent = state.quizIdx < MC_QUESTIONS.length - 1 ? txt.quizNext : txt.quizReplay;
  document.getElementById('quiz-close').textContent = txt.quizClose;

  const optsEl = document.getElementById('quiz-opts');
  optsEl.innerHTML = '';
  content.opts.forEach((opt, idx) => {
    const btn = document.createElement('button');
    btn.className = 'quiz-opt';
    if (state.quizPicked !== null) {
      if (idx === content.ans) btn.classList.add('correct');
      else if (idx === state.quizPicked) btn.classList.add('wrong');
    }
    btn.textContent = opt;
    btn.onclick = () => {
      state.quizPicked = idx;
      renderQuiz();
    };
    optsEl.appendChild(btn);
  });

  const expEl = document.getElementById('quiz-exp');
  if (state.quizPicked !== null) {
    const prefix = state.quizPicked === content.ans ? txt.correctMsg : txt.wrongMsg;
    expEl.textContent = `${prefix} ${content.exp}`;
    expEl.classList.add('show');
  } else {
    expEl.classList.remove('show');
  }
}

function updateHUD(m) {
  const txt = I18N[state.lang];
  document.getElementById('card-maths').classList.toggle('dimmed', state.lens === 'physics');
  document.getElementById('card-physics').classList.toggle('dimmed', state.lens === 'maths');

  // Maths Card + Completing the Square Steps + Sign Chips + Roots/Vieta + Wall/Line Badges
  const ctsBox = document.getElementById('cts-box');
  const signChips = document.getElementById('sign-chips');
  const vietaEl = document.getElementById('val-roots-vieta');
  const lineBadge = document.getElementById('val-line-badge');

  if (m.isVertical) {
    document.getElementById('val-quad-std').textContent = txt.verticalMathNote;
    document.getElementById('val-quad-vtx').textContent = txt.verticalMathSub;
    document.getElementById('val-vertex').textContent = `(0, ${m.k.toFixed(1)})`;
    ctsBox.classList.remove('open');
    ctsBox.innerHTML = '';
    signChips.innerHTML = '';
    vietaEl.classList.remove('show');
    vietaEl.textContent = '';
  } else {
    const signB = m.b >= 0 ? '+' : '−';
    const signC = m.c >= 0 ? '+' : '−';
    document.getElementById('val-quad-std').textContent =
      `y = ${m.a.toFixed(4)}x² ${signB} ${Math.abs(m.b).toFixed(2)}x ${signC} ${Math.abs(m.c).toFixed(1)}`;
    document.getElementById('val-quad-vtx').textContent =
      `y = ${m.a.toFixed(4)}(x − ${m.h.toFixed(1)})² + ${m.k.toFixed(1)}`;
    document.getElementById('val-vertex').textContent = `(${m.h.toFixed(1)}, ${m.k.toFixed(1)})`;

    // 3-Step Completing the Square Live Derivation
    ctsBox.classList.toggle('open', Boolean(state.showCts));
    if (state.showCts) {
      const midCoef = (m.b / m.a).toFixed(2);
      const halfCoef = (-m.h).toFixed(1);
      ctsBox.innerHTML =
        `① y = ${m.a.toFixed(4)}[x² ${m.b / m.a >= 0 ? '+' : '−'} ${Math.abs(Number(midCoef)).toFixed(2)}x] + ${m.c.toFixed(1)}<br>` +
        `② = ${m.a.toFixed(4)}[(x − ${Math.abs(Number(halfCoef)).toFixed(1)})² − (${m.h.toFixed(1)})²] + ${m.c.toFixed(1)}<br>` +
        `③ = <b>${m.a.toFixed(4)}(x − ${m.h.toFixed(1)})² + ${m.k.toFixed(1)}</b>`;
    }

    // (a, b, c, Δ₀) Sign Chips for HKDSE MC
    const bCls = Math.abs(m.b) < 1e-4 ? 'zero' : '';
    const cCls = m.c < 1e-4 ? 'zero' : '';
    const bTxt = Math.abs(m.b) < 1e-4 ? 'b = 0 (θ=0°)' : `b = ${m.b.toFixed(2)} > 0`;
    const cTxt = m.c < 1e-4 ? 'c = 0' : `c = ${m.c.toFixed(1)} > 0`;
    signChips.innerHTML =
      `<span class="sign-chip neg">a < 0 (向下)</span>` +
      `<span class="sign-chip ${bCls}">${bTxt}</span>` +
      `<span class="sign-chip ${cCls}">${cTxt}</span>` +
      `<span class="sign-chip">Δ₀=${m.delta0.toFixed(2)} ≥ 0</span>`;

    // Real Roots & Vieta Formula
    if (state.showRoots) {
      vietaEl.classList.add('show');
      vietaEl.textContent =
        state.lang === 'zh'
          ? `實根 α=${m.rootAlpha.toFixed(1)}m (${m.rootAlpha < -0.1 ? '負根捨去' : '原點'}), β=${m.rootBeta.toFixed(1)}m | 韋達 α+β=${m.vietaSum.toFixed(1)} = 2h`
          : `Roots α=${m.rootAlpha.toFixed(1)}m, β=${m.rootBeta.toFixed(1)}m | Vieta α+β=${m.vietaSum.toFixed(1)} = 2h`;
    } else {
      vietaEl.classList.remove('show');
      vietaEl.textContent = '';
    }
  }

  // Rigorous 4-State Wall / Δ Badge + Safe Quadratic Inequality Interval
  const dBadge = document.getElementById('val-delta-badge');
  if (!state.wall || m.isVertical) {
    dBadge.style.display = 'none';
    dBadge.textContent = '';
  } else {
    dBadge.style.display = 'block';
    const intTxt =
      m.delta >= 0
        ? `, xw∈[${Math.max(0, m.wallRoot1).toFixed(1)}, ${m.wallRoot2.toFixed(1)}]`
        : '';
    const yStr = `y(${state.wallX.toFixed(1)})=${m.yAtWall.toFixed(2)}m, Δ=${m.delta.toFixed(2)}${intTxt}`;
    if (m.wallStatus === 'cleared') {
      dBadge.className = 'delta-badge ok';
      dBadge.textContent = `${txt.deltaCleared} (${yStr})`;
    } else if (m.wallStatus === 'grazing') {
      dBadge.className = 'delta-badge graze';
      dBadge.textContent = `${txt.deltaGrazing} (${yStr})`;
    } else if (m.wallStatus === 'hit_low_peak') {
      dBadge.className = 'delta-badge bad';
      dBadge.textContent = `${txt.deltaHitLow} (${yStr})`;
    } else {
      dBadge.className = 'delta-badge bad';
      dBadge.textContent = `${txt.deltaHitWrong} (${yStr})`;
    }
  }

  // Simultaneous Line Status Badge
  if (!state.showLine || m.isVertical) {
    lineBadge.style.display = 'none';
    lineBadge.textContent = '';
  } else {
    lineBadge.style.display = 'block';
    const ptsStr = m.lineIntersections.map((p) => `(${p.x.toFixed(1)}, ${p.y.toFixed(1)})`).join(' · ');
    if (m.lineStatus === 'tangent') {
      lineBadge.className = 'delta-badge line-badge tan';
      lineBadge.textContent = `${txt.lineTan} ΔL=${m.deltaLine.toFixed(3)} · ${ptsStr}`;
    } else if (m.lineStatus === 'two_points') {
      lineBadge.className = 'delta-badge line-badge';
      lineBadge.textContent = `${txt.lineTwoPts} ΔL=${m.deltaLine.toFixed(2)} · ${ptsStr}`;
    } else {
      lineBadge.className = 'delta-badge line-badge none';
      lineBadge.textContent = `${txt.lineNoInter} (ΔL=${m.deltaLine.toFixed(2)})`;
    }
  }

  // h0 > 0 Complementary Angle Warning
  const h0Warn = document.getElementById('warn-h0-angles');
  const showH0Warn = state.compareAngles && state.h0 > 0.05 && !m.isVertical;
  h0Warn.classList.toggle('show', showH0Warn);
  h0Warn.textContent = showH0Warn ? txt.h0AngleWarn : '';

  // Physics Card
  if (m.hitWallAtWall) {
    document.getElementById('val-range-top').textContent =
      state.lang === 'zh'
        ? `停牆 x=${m.stopX.toFixed(1)}m (無牆 R=${m.range.toFixed(1)}m)`
        : `Wall x=${m.stopX.toFixed(1)}m (Free R=${m.range.toFixed(1)}m)`;
  } else if (m.hitWall && !m.hitWallAtWall) {
    document.getElementById('val-range-top').textContent =
      state.lang === 'zh'
        ? `未及牆 R=${m.range.toFixed(1)}m (<${state.wallX.toFixed(0)}m)`
        : `Short R=${m.range.toFixed(1)}m (<${state.wallX.toFixed(0)}m)`;
  } else {
    document.getElementById('val-range-top').textContent = `R = ${m.range.toFixed(1)} m`;
  }

  document.getElementById('lbl-t-h').textContent = state.lang === 'zh' ? '總時間 T  |  最高點 Hmax' : 'Flight T  |  Max Height';
  document.getElementById('val-t-h').textContent = `${m.tFlight.toFixed(2)} s  |  ${m.k.toFixed(1)} m`;
  document.getElementById('val-vxy').textContent = `${m.cur.vx.toFixed(1)}  |  ${m.cur.vy.toFixed(1)} m s⁻¹`;
  document.getElementById('lbl-speed-phi').textContent = state.lang === 'zh' ? '合速率 |v| · 方向 φ | a' : 'Speed |v| · Dir φ | a';
  document.getElementById('val-speed-phi').textContent = `${m.cur.speed.toFixed(1)} m s⁻¹ (${m.cur.phiDeg.toFixed(0)}°) | −${EARTH_G}`;

  // Mobile single-card visibility & labels
  document.getElementById('mtab-maths').textContent = state.lang === 'zh' ? '📐 數學讀數' : '📐 Maths';
  document.getElementById('mtab-physics').textContent = state.lang === 'zh' ? '⚡ 物理讀數' : '⚡ Physics';
  document.getElementById('mtab-hide').textContent = state.lang === 'zh' ? '收起面版' : 'Hide HUD';
  document.getElementById('card-maths').classList.toggle('mob-hide', state.mobHudTab !== 'maths');
  document.getElementById('card-physics').classList.toggle('mob-hide', state.mobHudTab !== 'physics');
  document.querySelectorAll('.mob-tab').forEach((b) => b.classList.toggle('active', b.dataset.mtab === state.mobHudTab));

  const eTot = Math.max(1, m.cur.totalE);
  document.getElementById('bar-ke').style.width = `${Math.min(100, (m.cur.ke / eTot) * 100).toFixed(1)}%`;
  document.getElementById('bar-pe').style.width = `${Math.min(100, (m.cur.pe / eTot) * 100).toFixed(1)}%`;
  document.getElementById('val-ke').textContent = `${m.cur.ke.toFixed(0)} J`;
  document.getElementById('val-pe').textContent = `${m.cur.pe.toFixed(0)} J`;

  const wImpact = document.getElementById('warn-wall-impact');
  wImpact.classList.toggle('show', m.atWallImpact);
  wImpact.textContent = m.atWallImpact ? txt.wallImpactNote : '';

  const mcBadge = document.getElementById('moon-compare-badge');
  if (state.compareMoon) {
    const ratio = m.range > 0.1 ? (m.moonRange / m.range).toFixed(1) : '6.1';
    mcBadge.style.display = 'block';
    mcBadge.textContent =
      state.lang === 'zh'
        ? `🌍 地球 R=${m.range.toFixed(1)}m (${m.tFlight.toFixed(2)}s) vs 🌕 月球 R=${m.moonRange.toFixed(1)}m (${m.moonTFlight.toFixed(2)}s · ${ratio}×)`
        : `🌍 Earth R=${m.range.toFixed(1)}m (${m.tFlight.toFixed(2)}s) vs 🌕 Moon R=${m.moonRange.toFixed(1)}m (${m.moonTFlight.toFixed(2)}s · ${ratio}×)`;
  } else {
    mcBadge.style.display = 'none';
    mcBadge.textContent = '';
  }

  document.getElementById('sl-time').value = m.tAnimMax > 0 ? Math.max(0, Math.min(1, state.t / m.tAnimMax)) : 0;
  document.getElementById('num-time').textContent = `t = ${Math.min(state.t, m.tAnimMax).toFixed(2)} s`;
}

// 2D Pin De-Collision Solver (respects HUD top zone & separates overlapping pin chips!)
function layoutPinsDeCollided(pinsProjected) {
  const stageRect = stageWrap.getBoundingClientRect();
  const hudRect = hudGrid.getBoundingClientRect();
  const minY = Math.max(36, hudRect.bottom - stageRect.top + 22);
  const maxY = Math.max(minY + 40, stageRect.height - 22);
  const minX = 56;
  const maxX = Math.max(minX + 40, stageRect.width - 56);

  const visibleItems = [];
  pinsProjected.forEach((pp) => {
    const el = pinEls[pp.id];
    if (!el) return;
    if (!state.showPins || !pp.visible) {
      el.style.display = 'none';
      return;
    }
    el.style.display = 'flex';
    const w = el.offsetWidth || 86;
    const h = el.offsetHeight || 24;
    visibleItems.push({
      id: pp.id,
      el,
      x: Math.max(minX, Math.min(maxX, pp.x)),
      y: Math.max(minY, Math.min(maxY, pp.y)),
      hw: w * 0.5 + 5,
      hh: h * 0.5 + 5,
    });
  });

  // Relaxation passes to eliminate bounding-box overlaps
  for (let pass = 0; pass < 14; pass++) {
    for (let i = 0; i < visibleItems.length; i++) {
      for (let j = i + 1; j < visibleItems.length; j++) {
        const a = visibleItems[i];
        const b = visibleItems[j];
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const ox = a.hw + b.hw - Math.abs(dx);
        const oy = a.hh + b.hh - Math.abs(dy);
        if (ox > 0 && oy > 0) {
          if (oy <= ox) {
            const sy = dy >= 0 ? 1 : -1;
            a.y -= sy * (oy * 0.52);
            b.y += sy * (oy * 0.52);
          } else {
            const sx = dx >= 0 ? 1 : -1;
            a.x -= sx * (ox * 0.52);
            b.x += sx * (ox * 0.52);
          }
          a.x = Math.max(minX, Math.min(maxX, a.x));
          b.x = Math.max(minX, Math.min(maxX, b.x));
          a.y = Math.max(minY, Math.min(maxY, a.y));
          b.y = Math.max(minY, Math.min(maxY, b.y));
        }
      }
    }
  }

  visibleItems.forEach((it) => {
    it.el.style.left = `${it.x.toFixed(1)}px`;
    it.el.style.top = `${it.y.toFixed(1)}px`;
  });
}

function stepFrame(instantCam = false) {
  const { metrics, pinsProjected } = scene3d.render(state, EXAM_PINS, instantCam);
  updateHUD(metrics);
  pinsLayer.style.display = state.showPins ? 'block' : 'none';
  layoutPinsDeCollided(pinsProjected);
}

// Event Wiring
document.querySelectorAll('.mob-tab').forEach((b) => {
  b.onclick = () => {
    state.mobHudTab = b.dataset.mtab;
    stepFrame(false);
  };
});

['maths', 'physics', 'fusion'].forEach((lens) => {
  document.getElementById(`btn-lens-${lens}`).onclick = () => {
    state.lens = lens;
    if (lens === 'maths') state.mobHudTab = 'maths';
    else if (lens === 'physics') state.mobHudTab = 'physics';
    document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === lens));
    stepFrame(false);
  };
});

document.getElementById('btn-lang').onclick = () => {
  state.lang = state.lang === 'zh' ? 'en' : 'zh';
  buildStaticControls();
  syncSlidersDOM();
  stepFrame(false);
};

document.getElementById('btn-pins').onclick = () => {
  state.showPins = !state.showPins;
  document.getElementById('btn-pins').classList.toggle('active', state.showPins);
  stepFrame(false);
};

document.getElementById('pin-d-close').onclick = () => openPin(null);

const openQuizIdx = (idx) => {
  state.quizOpen = true;
  state.quizIdx = idx;
  state.quizPicked = null;
  const q = MC_QUESTIONS[idx];
  applyPreset(q.setup.preset, q.setup.timeFrac);
  if (q.setup.u !== undefined) state.u = q.setup.u;
  if (q.setup.wallX !== undefined) state.wallX = q.setup.wallX;
  if (q.setup.wallH !== undefined) state.wallH = q.setup.wallH;
  state.lens = q.setup.lens;
  document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === state.lens));
  syncSlidersDOM();
  document.getElementById('quiz-overlay').classList.add('open');
  renderQuiz();
  stepFrame(true);
};

document.getElementById('btn-quiz').onclick = () => openQuizIdx(state.quizIdx);
document.getElementById('quiz-close').onclick = () => {
  state.quizOpen = false;
  document.getElementById('quiz-overlay').classList.remove('open');
};
document.getElementById('quiz-next').onclick = () => openQuizIdx((state.quizIdx + 1) % MC_QUESTIONS.length);

['u', 'theta', 'h0', 'wallX', 'wallH', 'lineM', 'lineD'].forEach((k) => {
  document.getElementById(`sl-${k}`).oninput = (e) => {
    state[k] = Number(e.target.value);
    syncSlidersDOM();
    stepFrame(false);
  };
});

document.getElementById('btn-cts').onclick = () => {
  state.showCts = !state.showCts;
  buildStaticControls();
  stepFrame(false);
};

document.getElementById('btn-snap-tan').onclick = () => {
  const m = computeMetrics(state);
  if (m.tangentD !== null) {
    state.lineD = Math.max(-10, Math.min(35, m.tangentD));
    syncSlidersDOM();
    stepFrame(true);
  }
};

const SPEED_CYCLE = [0.5, 0.25, 1.0];
function updateSpeedBtn() {
  const txt = I18N[state.lang].controls;
  const btn = document.getElementById('btn-slow');
  if (state.speedMult === 0.5) btn.textContent = txt.speed05;
  else if (state.speedMult === 0.25) btn.textContent = txt.speed025;
  else btn.textContent = txt.speed10;
  btn.classList.toggle('active', state.speedMult !== 1.0);
}

document.getElementById('btn-play').onclick = () => {
  state.playing = !state.playing;
  document.getElementById('btn-play').textContent = state.playing ? I18N[state.lang].controls.pause : I18N[state.lang].controls.play;
};
document.getElementById('btn-slow').onclick = () => {
  const idx = SPEED_CYCLE.indexOf(state.speedMult);
  state.speedMult = SPEED_CYCLE[(idx + 1) % SPEED_CYCLE.length];
  updateSpeedBtn();
};
document.getElementById('btn-reset').onclick = () => {
  state.t = 0;
  state.playing = true;
  buildStaticControls();
};
document.getElementById('sl-time').oninput = (e) => {
  const m = computeMetrics(state);
  state.playing = false;
  state.t = Number(e.target.value) * m.tAnimMax;
  buildStaticControls();
  stepFrame(false);
};

// Deterministic Verification & Control API
window.__labApi = {
  setState(patch) {
    if (patch.preset && patch.preset !== state.preset) {
      applyPreset(patch.preset, patch.timeFrac ?? null);
    }
    Object.assign(state, patch);
    if (patch.view) scene3d.setCameraView(patch.view);
    if (patch.orbitYaw !== undefined || patch.orbitPitch !== undefined) {
      scene3d.setCustomOrbit(patch.orbitYaw ?? -0.32, patch.orbitPitch ?? 0.21);
    }
    if (patch.lens) {
      document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === state.lens));
    }
    const m = computeMetrics(state);
    if (patch.timeFrac !== undefined && patch.timeFrac !== null) {
      state.t = patch.timeFrac === 'peak' ? m.tPeak : m.tAnimMax * patch.timeFrac;
    }
    if (patch.activePinId !== undefined) openPin(patch.activePinId);
    if (patch.quizOpen !== undefined) {
      document.getElementById('quiz-overlay').classList.toggle('open', Boolean(patch.quizOpen));
      if (patch.quizOpen) renderQuiz();
    }
    syncSlidersDOM();
    buildStaticControls();
    stepFrame(true);
    return computeMetrics(state);
  },
  getMetrics: () => computeMetrics(state),
  getPlanetState: () => scene3d.getPlanetState(),
  getPinRects: () =>
    Object.entries(pinEls)
      .filter(([, el]) => el.style.display !== 'none')
      .map(([id, el]) => {
        const r = el.getBoundingClientRect();
        return { id, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }),
  renderNow: () => stepFrame(true),
};

// Init & Animation Loop
applyPreset('range45', 0.48);
state.playing = !new URLSearchParams(window.location.search).has('paused');
buildStaticControls();

let prevTs = performance.now();
function loop(now) {
  const dt = Math.min(0.05, (now - prevTs) / 1000);
  prevTs = now;
  if (state.playing) {
    const m = computeMetrics(state);
    const baseSpd = state.compareMoon ? 2.2 : 1.0;
    const spd = baseSpd * state.speedMult;
    state.t += dt * spd;
    if (state.t >= m.tAnimMax + 0.65) state.t = 0;
  }
  stepFrame(false);
  requestAnimationFrame(loop);
}

document.fonts.ready.then(() => {
  syncResize();
  stepFrame(true);
  window.__ready = true;
  requestAnimationFrame(loop);
});
