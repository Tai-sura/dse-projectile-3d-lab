import { I18N, PRESETS, EXAM_PINS, MC_QUESTIONS } from './labData.js';
import { createLabScene3D, computeMetrics } from './labScene3d.js';

const stageWrap = document.getElementById('stage-wrap');
const canvas = document.getElementById('gl-canvas');
const pinsLayer = document.getElementById('pins-layer');

const state = {
  lang: 'zh',
  lens: 'fusion',
  preset: 'range45',
  view: '3d',
  u: 22,
  theta: 45,
  h0: 0,
  g: 9.81,
  wall: false,
  wallX: 24,
  wallH: 9.5,
  compareAngles: true,
  compareMoon: false,
  dropSphere: false,
  t: 1.4,
  playing: true,
  slowMo: false,
  showPins: true,
  activePinId: null,
  quizOpen: false,
  quizIdx: 0,
  quizPicked: null,
};

const scene3d = createLabScene3D(canvas, (pinId) => openPin(pinId));
let pinEls = {};

function syncResize() {
  const rect = stageWrap.getBoundingClientRect();
  scene3d.resize(Math.max(300, Math.floor(rect.width)), Math.max(240, Math.floor(rect.height)));
}
window.addEventListener('resize', syncResize);
syncResize();

function buildStaticControls() {
  const t = I18N[state.lang];
  document.getElementById('lbl-brand').textContent = t.brand;
  document.getElementById('btn-lens-maths').textContent = t.lensMaths;
  document.getElementById('btn-lens-physics').textContent = t.lensPhysics;
  document.getElementById('btn-lens-fusion').textContent = t.lensFusion;
  document.getElementById('btn-lang').textContent = t.langBtn;
  document.getElementById('btn-quiz').textContent = t.quizBtn;
  document.getElementById('btn-pins').textContent = t.pinsToggle;
  document.getElementById('lbl-hud-maths').textContent = t.hudMaths;
  document.getElementById('lbl-hud-physics').textContent = t.hudPhysics;
  document.getElementById('lbl-ke').textContent = t.keLbl;
  document.getElementById('lbl-pe').textContent = t.peLbl;
  document.getElementById('lbl-u').textContent = t.sliders.u;
  document.getElementById('lbl-theta').textContent = t.sliders.theta;
  document.getElementById('lbl-h0').textContent = t.sliders.h0;
  document.getElementById('lbl-g').textContent = t.sliders.g;

  const pStrip = document.getElementById('preset-strip');
  pStrip.innerHTML = '';
  Object.entries(PRESETS).forEach(([key]) => {
    const b = document.createElement('button');
    b.className = `preset-btn ${state.preset === key ? 'active' : ''}`;
    b.textContent = t.presets[key];
    b.onclick = () => applyPreset(key);
    pStrip.appendChild(b);
  });

  const cStrip = document.getElementById('cam-strip');
  cStrip.innerHTML = '';
  Object.entries(t.views).forEach(([vk, label]) => {
    const b = document.createElement('button');
    b.className = `cam-btn ${state.view === vk ? 'active' : ''}`;
    b.textContent = label;
    b.onclick = () => {
      state.view = vk;
      scene3d.setCameraView(vk);
      buildStaticControls();
    };
    cStrip.appendChild(b);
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

  document.getElementById('btn-play').textContent = state.playing ? t.controls.pause : t.controls.play;
  document.getElementById('btn-slow').textContent = state.slowMo ? t.controls.slow : t.controls.normal;
  document.getElementById('btn-reset').textContent = t.controls.reset;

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
  state.g = p.g;
  state.wall = p.wall;
  state.wallX = p.wallX;
  state.wallH = p.wallH;
  state.compareAngles = p.compareAngles;
  state.compareMoon = p.compareMoon;
  state.dropSphere = p.dropSphere;

  const m = computeMetrics({ ...state, t: 0 });
  if (overrideTime !== null) {
    state.t = overrideTime === 'peak' ? m.tPeak : m.tStop * overrideTime;
    state.playing = false;
  } else if (p.pauseFraction === 'peak') {
    state.t = m.tPeak;
    state.playing = false;
  } else {
    state.t = 0.05;
    state.playing = true;
  }
  syncSlidersDOM();
  buildStaticControls();
}

function syncSlidersDOM() {
  document.getElementById('sl-u').value = state.u;
  document.getElementById('sl-theta').value = state.theta;
  document.getElementById('sl-h0').value = state.h0;
  document.getElementById('sl-g').value = state.g;
  document.getElementById('num-u').textContent = `${state.u.toFixed(1)} m/s`;
  document.getElementById('num-theta').textContent = `${state.theta}°`;
  document.getElementById('num-h0').textContent = `${state.h0.toFixed(1)} m`;
  document.getElementById('num-g').textContent = `${state.g.toFixed(2)} m/s²`;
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

  const signB = m.b >= 0 ? '+' : '−';
  const signC = m.c >= 0 ? '+' : '−';
  document.getElementById('val-quad-std').textContent =
    `y = ${m.a.toFixed(4)}x² ${signB} ${Math.abs(m.b).toFixed(2)}x ${signC} ${Math.abs(m.c).toFixed(1)}`;
  document.getElementById('val-quad-vtx').textContent =
    `y = ${m.a.toFixed(4)}(x − ${m.h.toFixed(1)})² + ${m.k.toFixed(1)}`;
  document.getElementById('val-vertex').textContent = `(${m.h.toFixed(1)}, ${m.k.toFixed(1)})`;

  const dBadge = document.getElementById('val-delta-badge');
  if (state.wall) {
    dBadge.style.display = 'block';
    const clear = m.clearedWall;
    dBadge.className = `delta-badge ${clear ? 'ok' : 'bad'}`;
    dBadge.textContent = clear ? `${txt.deltaClear} (y=${m.yAtWall.toFixed(1)}m)` : `${txt.deltaHit} (Δ=${m.delta.toFixed(2)})`;
  } else {
    dBadge.style.display = 'none';
  }

  document.getElementById('val-range-top').textContent = `R = ${m.range.toFixed(1)} m`;
  document.getElementById('val-vx').textContent = `${m.cur.vx.toFixed(1)} m/s`;
  document.getElementById('val-vy').textContent = `${m.cur.vy.toFixed(1)} m/s`;
  const eTot = Math.max(1, m.cur.totalE);
  document.getElementById('bar-ke').style.width = `${Math.min(100, (m.cur.ke / eTot) * 100).toFixed(1)}%`;
  document.getElementById('bar-pe').style.width = `${Math.min(100, (m.cur.pe / eTot) * 100).toFixed(1)}%`;
  document.getElementById('val-ke').textContent = `${m.cur.ke.toFixed(0)} J`;
  document.getElementById('val-pe').textContent = `${m.cur.pe.toFixed(0)} J`;

  document.getElementById('sl-time').value = m.tStop > 0 ? m.cur.t / m.tStop : 0;
  document.getElementById('num-time').textContent = `t = ${m.cur.t.toFixed(2)} s`;
}

function stepFrame(instantCam = false) {
  const { metrics, pinsProjected } = scene3d.render(state, EXAM_PINS, instantCam);
  updateHUD(metrics);
  pinsLayer.style.display = state.showPins ? 'block' : 'none';
  if (state.showPins) {
    pinsProjected.forEach((pp) => {
      const el = pinEls[pp.id];
      if (!el) return;
      el.style.display = pp.visible ? 'flex' : 'none';
      if (pp.visible) {
        el.style.left = `${pp.x}px`;
        el.style.top = `${pp.y}px`;
      }
    });
  }
}

// Event Wiring
['maths', 'physics', 'fusion'].forEach((lens) => {
  document.getElementById(`btn-lens-${lens}`).onclick = () => {
    state.lens = lens;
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

document.getElementById('btn-quiz').onclick = () => {
  state.quizOpen = true;
  state.quizPicked = null;
  const q = MC_QUESTIONS[state.quizIdx];
  applyPreset(q.setup.preset, q.setup.timeMode);
  state.lens = q.setup.lens;
  document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === state.lens));
  document.getElementById('quiz-overlay').classList.add('open');
  renderQuiz();
  stepFrame(true);
};
document.getElementById('quiz-close').onclick = () => {
  state.quizOpen = false;
  document.getElementById('quiz-overlay').classList.remove('open');
};
document.getElementById('quiz-next').onclick = () => {
  state.quizIdx = (state.quizIdx + 1) % MC_QUESTIONS.length;
  state.quizPicked = null;
  const q = MC_QUESTIONS[state.quizIdx];
  applyPreset(q.setup.preset, q.setup.timeMode);
  state.lens = q.setup.lens;
  document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === state.lens));
  renderQuiz();
  stepFrame(true);
};

['u', 'theta', 'h0', 'g'].forEach((k) => {
  document.getElementById(`sl-${k}`).oninput = (e) => {
    state[k] = Number(e.target.value);
    syncSlidersDOM();
    stepFrame(false);
  };
});

document.getElementById('btn-play').onclick = () => {
  state.playing = !state.playing;
  document.getElementById('btn-play').textContent = state.playing ? I18N[state.lang].controls.pause : I18N[state.lang].controls.play;
};
document.getElementById('btn-slow').onclick = () => {
  state.slowMo = !state.slowMo;
  document.getElementById('btn-slow').textContent = state.slowMo ? I18N[state.lang].controls.slow : I18N[state.lang].controls.normal;
};
document.getElementById('btn-reset').onclick = () => {
  state.t = 0;
  state.playing = true;
  buildStaticControls();
};
document.getElementById('sl-time').oninput = (e) => {
  const m = computeMetrics(state);
  state.playing = false;
  state.t = Number(e.target.value) * m.tStop;
  buildStaticControls();
  stepFrame(false);
};

// Deterministic API for headless verification & real clip capture
window.__labApi = {
  setState(patch) {
    if (patch.preset && patch.preset !== state.preset) {
      applyPreset(patch.preset, patch.timeFrac ?? null);
    }
    Object.assign(state, patch);
    if (patch.view) scene3d.setCameraView(patch.view);
    if (patch.orbitYaw !== undefined || patch.orbitPitch !== undefined) {
      scene3d.setCustomOrbit(patch.orbitYaw ?? -0.34, patch.orbitPitch ?? 0.22);
    }
    if (patch.lens) {
      document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === state.lens));
    }
    const m = computeMetrics(state);
    if (patch.timeFrac !== undefined && patch.timeFrac !== null) {
      state.t = patch.timeFrac === 'peak' ? m.tPeak : m.tStop * patch.timeFrac;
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
    const spd = state.slowMo ? 0.25 : 1.0;
    state.t += dt * spd;
    if (state.t >= m.tStop + 0.45) state.t = 0;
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
