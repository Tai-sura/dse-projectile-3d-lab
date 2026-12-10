import {
  EARTH_G,
  I18N,
  PRESETS,
  EXAM_PINS,
  MC_QUESTIONS,
  CURRICULUM_TAGS,
  fmtSig,
  fmtAbsSig,
} from './labData.js';
import { createLabScene3D, computeMetrics } from './labScene3d.js';
import { createTopicsController } from './labTopics.js';
import { createLessonController } from './labLesson.js';

const stageWrap = document.getElementById('stage-wrap');
const canvas = document.getElementById('gl-canvas');
const pinsLayer = document.getElementById('pins-layer');

const state = {
  lang: 'zh',
  lens: 'fusion',
  preset: 'range45',
  view: '3d',
  u: 28,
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
  ctsTab: 'cts',
  t: 1.4,
  playing: true,
  speedMult: 0.5,
  showPins: true,
  mobHudTab: 'maths',
  activePinId: null,
  quizOpen: false,
  quizIdx: 0,
  quizAnswers: Array(MC_QUESTIONS.length).fill(null),
  quizDone: false,
  savedSimState: null,
  lastFocusEl: null,
  topicsOpen: false,
  activeTopic: 'intercept',
  topicOverlay: null,
  lessonOpen: false,
  savedSimStateBeforeLesson: null,
};

let needsRender = true;
let topicNeedsRefresh = false;
let lessonNeedsRefresh = false;
let lastCamSettled = false;
function markDirty(refreshTopics = false) {
  needsRender = true;
  if (refreshTopics) {
    topicNeedsRefresh = true;
    lessonNeedsRefresh = true;
  }
}

const scene3d = createLabScene3D(canvas, { onInteract: () => markDirty(false) });
const topicsCtrl = createTopicsController({
  panelEl: document.getElementById('topics-panel'),
  state,
  getMetrics: () => computeMetrics(state),
  getLang: () => state.lang,
  onOverlayChange: (ov) => {
    state.topicOverlay = ov;
    markDirty(false);
    stepFrame(true);
  },
  onApplySimPatch: (patch) => {
    window.__labApi.setState(patch);
    topicNeedsRefresh = true;
    topicsCtrl.refresh();
  },
});
const lessonCtrl = createLessonController({
  panelEl: document.getElementById('lesson-panel'),
  state,
  getLang: () => state.lang,
  onOverlayChange: (ov) => {
    state.topicOverlay = ov;
    markDirty(false);
    stepFrame(true);
  },
  onApplySimPatch: (patch) => {
    window.__labApi.setState(patch);
    lessonNeedsRefresh = true;
    lessonCtrl.refresh();
  },
});
let pinEls = {};

let lastStageW = 0;
let lastStageH = 0;
function syncResize() {
  const rect = stageWrap.getBoundingClientRect();
  const rw = Math.max(260, Math.floor(rect.width));
  const rh = Math.max(120, Math.floor(rect.height));
  if (rw !== lastStageW || rh !== lastStageH) {
    lastStageW = rw;
    lastStageH = rh;
    scene3d.resize(rw, rh);
    markDirty();
  }
}
window.addEventListener('resize', syncResize);
const stageResizeObserver = window.ResizeObserver
  ? new ResizeObserver(() => {
      syncResize();
      stepFrame(true);
    })
  : null;
if (stageResizeObserver) stageResizeObserver.observe(stageWrap);
syncResize();

function renderTagPills(containerEl, tags) {
  if (!containerEl) return;
  containerEl.innerHTML = '';
  (tags || []).forEach((t) => {
    const meta = CURRICULUM_TAGS[t.cat] || CURRICULUM_TAGS.core;
    const span = document.createElement('span');
    span.className = `lo-tag ${meta.cls}`;
    span.textContent = t.loZh ? `${meta[state.lang]} · ${t.loZh}` : meta[state.lang];
    containerEl.appendChild(span);
  });
}

function buildStaticControls() {
  const txt = I18N[state.lang];
  document.documentElement.lang = state.lang === 'zh' ? 'zh-HK' : 'en';

  document.getElementById('lbl-brand').textContent = txt.brand;
  document.getElementById('btn-lens-maths').textContent = txt.lensMaths;
  document.getElementById('btn-lens-physics').textContent = txt.lensPhysics;
  document.getElementById('btn-lens-fusion').textContent = txt.lensFusion;
  ['maths', 'physics', 'fusion'].forEach((l) => {
    document.getElementById(`btn-lens-${l}`).setAttribute('aria-pressed', String(state.lens === l));
  });

  document.getElementById('btn-lang').textContent = txt.langBtn;
  const btnLesson = document.getElementById('btn-lesson');
  btnLesson.textContent = txt.lessonBtn;
  btnLesson.classList.toggle('active', state.lessonOpen);
  btnLesson.setAttribute('aria-expanded', String(Boolean(state.lessonOpen)));
  document.getElementById('lesson-title').textContent = txt.lessonTitle;
  const btnTopics = document.getElementById('btn-topics');
  btnTopics.textContent = txt.topicsBtn;
  btnTopics.classList.toggle('active', state.topicsOpen);
  btnTopics.setAttribute('aria-expanded', String(Boolean(state.topicsOpen)));
  document.getElementById('topics-title').textContent = txt.topicsTitle;
  document.getElementById('btn-quiz').textContent = txt.quizBtn;
  const btnPins = document.getElementById('btn-pins');
  btnPins.textContent = txt.pinsToggle;
  btnPins.classList.toggle('active', state.showPins);
  btnPins.setAttribute('aria-pressed', String(state.showPins));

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

  const btnCts = document.getElementById('btn-cts');
  btnCts.textContent = txt.ctsBtn;
  btnCts.classList.toggle('active', state.showCts);
  btnCts.setAttribute('aria-expanded', String(Boolean(state.showCts)));
  document.getElementById('cts-tab-cts').textContent = txt.ctsTabCts;
  document.getElementById('cts-tab-locus').textContent = txt.ctsTabLocus;
  document.getElementById('cts-tab-cts').classList.toggle('active', state.ctsTab === 'cts');
  document.getElementById('cts-tab-locus').classList.toggle('active', state.ctsTab === 'locus');

  document.getElementById('btn-snap-tan').textContent = txt.snapTanBtn;

  const pStrip = document.getElementById('preset-strip');
  pStrip.innerHTML = '';
  Object.keys(PRESETS).forEach((key) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `preset-btn ${state.preset === key ? 'active' : ''}`;
    b.textContent = txt.presets[key];
    b.setAttribute('aria-pressed', String(state.preset === key));
    b.onclick = () => {
      applyPreset(key);
      stepFrame(true);
    };
    pStrip.appendChild(b);
  });

  const cStrip = document.getElementById('cam-strip');
  cStrip.innerHTML = '';
  Object.entries(txt.views).forEach(([vk, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `cam-btn ${state.view === vk ? 'active' : ''}`;
    b.textContent = label;
    b.setAttribute('aria-pressed', String(state.view === vk));
    b.onclick = () => {
      state.view = vk;
      scene3d.setCameraView(vk);
      buildStaticControls();
      stepFrame(true);
    };
    cStrip.appendChild(b);
  });

  // Independent Toggles
  const tStrip = document.getElementById('toggle-strip');
  tStrip.innerHTML = '';
  ['compareAngles', 'wall', 'showRoots', 'showLine', 'compareMoon', 'dropSphere'].forEach((tk) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `toggle-btn ${state[tk] ? 'active' : ''}`;
    b.textContent = txt.toggles[tk];
    b.setAttribute('aria-pressed', String(Boolean(state[tk])));
    b.onclick = () => {
      state[tk] = !state[tk];
      topicNeedsRefresh = true;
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
    el.type = 'button';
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
  markDirty();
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
  markDirty(true);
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
  renderTagPills(document.getElementById('pin-d-tags'), pin.tags);
  document.getElementById('pin-d-formula').textContent = info.formula;
  document.getElementById('pin-d-mark-lbl').textContent = txt.markTag;
  document.getElementById('pin-d-mark').textContent = info.mark;
  document.getElementById('pin-d-trap-lbl').textContent = txt.trapTag;
  document.getElementById('pin-d-trap').textContent = info.trap;
  drawer.classList.add('open');
  Object.entries(pinEls).forEach(([k, el]) => el.classList.toggle('active', k === pinId));
}

function computeQuizScore() {
  return state.quizAnswers.reduce((acc, picked, idx) => {
    if (picked === null) return acc;
    return picked === MC_QUESTIONS[idx][state.lang].ans ? acc + 1 : acc;
  }, 0);
}

function renderQuiz() {
  const txt = I18N[state.lang];
  const score = computeQuizScore();
  const scoreEl = document.getElementById('quiz-score');
  scoreEl.textContent = `${txt.quizScoreLbl}: ${score}/${MC_QUESTIONS.length}`;

  const bodyEl = document.getElementById('quiz-body');
  const summaryEl = document.getElementById('quiz-summary');
  const tagsEl = document.getElementById('quiz-tags');
  const nextBtn = document.getElementById('quiz-next');

  document.getElementById('quiz-close').textContent = txt.quizClose;

  if (state.quizDone) {
    document.getElementById('quiz-title').textContent = txt.quizSummaryTitle;
    tagsEl.innerHTML = '';
    bodyEl.style.display = 'none';
    summaryEl.style.display = 'block';
    const pct = Math.round((score / MC_QUESTIONS.length) * 100);
    const itemsHtml = MC_QUESTIONS.map((qObj, idx) => {
      const ok = state.quizAnswers[idx] === qObj[state.lang].ans;
      const lo = qObj.tags?.map((t) => t.loZh).join(' / ') || '';
      return `<div class="quiz-summary-item"><span>${ok ? '✅' : '❌'} Q${idx + 1} · ${lo}</span><b style="color:${ok ? '#6ee7b7' : '#fda4af'}">${ok ? '+1' : '0'}</b></div>`;
    }).join('');
    summaryEl.innerHTML =
      `<div style="font-size:15px;font-weight:800;color:#fde68a;margin-bottom:4px">${score} / ${MC_QUESTIONS.length} (${pct}%)</div>` +
      `<div style="font-size:12.5px;color:#cbd5e1;margin-bottom:6px">${score >= 4 ? txt.quizSummaryPass : txt.quizSummaryRetry}</div>` +
      `<div class="quiz-summary-list">${itemsHtml}</div>`;
    nextBtn.textContent = txt.quizReplay;
    return;
  }

  bodyEl.style.display = 'block';
  summaryEl.style.display = 'none';

  const qObj = MC_QUESTIONS[state.quizIdx];
  const content = qObj[state.lang];
  const picked = state.quizAnswers[state.quizIdx];
  document.getElementById('quiz-title').textContent = `${txt.quizTitle} (${state.quizIdx + 1}/${MC_QUESTIONS.length})`;
  renderTagPills(tagsEl, qObj.tags);
  document.getElementById('quiz-q').textContent = content.q;
  nextBtn.textContent = state.quizIdx < MC_QUESTIONS.length - 1 ? txt.quizNext : txt.quizFinish;

  const optsEl = document.getElementById('quiz-opts');
  optsEl.innerHTML = '';
  content.opts.forEach((opt, idx) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'quiz-opt';
    btn.disabled = picked !== null;
    if (picked !== null) {
      if (idx === content.ans) btn.classList.add('correct');
      else if (idx === picked) btn.classList.add('wrong');
    }
    btn.textContent = opt;
    btn.onclick = () => {
      if (state.quizAnswers[state.quizIdx] !== null) return;
      state.quizAnswers[state.quizIdx] = idx;
      renderQuiz();
    };
    optsEl.appendChild(btn);
  });

  const expEl = document.getElementById('quiz-exp');
  if (picked !== null) {
    const prefix = picked === content.ans ? txt.correctMsg : txt.wrongMsg;
    expEl.textContent = `${prefix} ${content.exp}`;
    expEl.classList.add('show');
  } else {
    expEl.classList.remove('show');
  }
}

function saveUserSimState() {
  if (state.savedSimState) return;
  state.savedSimState = {
    preset: state.preset,
    u: state.u,
    theta: state.theta,
    h0: state.h0,
    wall: state.wall,
    wallX: state.wallX,
    wallH: state.wallH,
    compareAngles: state.compareAngles,
    compareMoon: state.compareMoon,
    dropSphere: state.dropSphere,
    showRoots: state.showRoots,
    showLine: state.showLine,
    lineM: state.lineM,
    lineD: state.lineD,
    lens: state.lens,
    view: state.view,
    t: state.t,
    playing: state.playing,
    mobHudTab: state.mobHudTab,
  };
}

function restoreUserSimState() {
  if (!state.savedSimState) return;
  Object.assign(state, state.savedSimState);
  state.savedSimState = null;
  scene3d.setCameraView(state.view);
  document.querySelectorAll('.lens-btn').forEach((b) => b.classList.toggle('active', b.dataset.lens === state.lens));
  syncSlidersDOM();
  buildStaticControls();
  stepFrame(true);
}

function closeQuiz() {
  state.quizOpen = false;
  document.getElementById('quiz-overlay').classList.remove('open');
  restoreUserSimState();
  const focusTgt = state.lastFocusEl || document.getElementById('btn-quiz');
  state.lastFocusEl = null;
  if (focusTgt && focusTgt.focus) focusTgt.focus();
}

function updateHUD(m) {
  const txt = I18N[state.lang];
  document.getElementById('card-maths').classList.toggle('dimmed', state.lens === 'physics');
  document.getElementById('card-physics').classList.toggle('dimmed', state.lens === 'maths');

  const ctsBox = document.getElementById('cts-box');
  const ctsContent = document.getElementById('cts-content');
  const signChips = document.getElementById('sign-chips');
  const domainEl = document.getElementById('val-domain-range');
  const vietaEl = document.getElementById('val-roots-vieta');
  const lineBadge = document.getElementById('val-line-badge');

  if (m.isVertical) {
    document.getElementById('val-quad-std').textContent = txt.verticalMathNote;
    document.getElementById('val-quad-vtx').textContent = txt.verticalMathSub;
    document.getElementById('val-vertex').textContent = `(0, ${fmtSig(m.k)})`;
    ctsBox.classList.remove('open');
    ctsContent.innerHTML = '';
    signChips.innerHTML = '';
    domainEl.textContent =
      state.lang === 'zh'
        ? `定義域 x = 0 · 值域 ${fmtSig(m.h0)} ≤ y ≤ ${fmtSig(m.k)} m`
        : `Domain x = 0 · Range ${fmtSig(m.h0)} ≤ y ≤ ${fmtSig(m.k)} m`;
    vietaEl.classList.remove('show');
    vietaEl.textContent = '';
  } else {
    const signB = m.b >= 0 ? '+' : '−';
    const signC = m.c >= 0 ? '+' : '−';
    document.getElementById('val-quad-std').textContent =
      `y ≈ ${fmtSig(m.a)}x² ${signB} ${fmtAbsSig(m.b)}x ${signC} ${fmtAbsSig(m.c)}`;
    document.getElementById('val-quad-vtx').textContent =
      `y ≈ ${fmtSig(m.a)}(x − ${fmtSig(m.h)})² + ${fmtSig(m.k)}`;
    document.getElementById('val-vertex').textContent = `(${fmtSig(m.h)}, ${fmtSig(m.k)})`;

    // Collapsible 2-tab derivation drawer (LO 2.4 CTS / LO 12.3 Locus + LO 9.4 Transform)
    ctsBox.classList.toggle('open', Boolean(state.showCts));
    if (state.showCts) {
      if (state.ctsTab === 'cts') {
        if (Math.abs(m.b) < 1e-6) {
          ctsContent.innerHTML =
            state.lang === 'zh'
              ? `因 θ = 0° 令 b = 0，對稱軸 h = 0：<br>頂點式 y ≈ <b>${fmtSig(m.a)}(x − 0)² + ${fmtSig(m.c)}</b>`
              : `Since θ = 0° gives b = 0, symmetry axis h = 0:<br>Vertex form y ≈ <b>${fmtSig(m.a)}(x − 0)² + ${fmtSig(m.c)}</b>`;
        } else {
          const midVal = Number(Math.abs(m.b / m.a).toPrecision(4));
          const halfExact = midVal / 2;
          const midSign = m.b / m.a >= 0 ? '+' : '−';
          ctsContent.innerHTML =
            `① y ≈ ${fmtSig(m.a)}[x² ${midSign} ${midVal}x] + ${fmtSig(m.c)}<br>` +
            `② ≈ ${fmtSig(m.a)}[(x ${midSign} ${halfExact})² − (${halfExact})²] + ${fmtSig(m.c)}<br>` +
            `③ ≈ <b>${fmtSig(m.a)}(x − ${fmtSig(m.h)})² + ${fmtSig(m.k)}</b>`;
        }
      } else {
        ctsContent.innerHTML =
          state.lang === 'zh'
            ? `參數式：x = (${fmtSig(m.vx0)})t，y = ${fmtSig(m.h0)} + (${fmtSig(m.vy0)})t − 4.91t²<br>` +
              `消去 t（LO 12.3 軌跡）：y ≈ <b>${fmtSig(m.a)}x² + ${fmtSig(m.b)}x + ${fmtSig(m.c)}</b><br>` +
              `函數變換（LO 9.4）：改 h₀ ⇒ f(x) + k 垂直平移`
            : `Parametric: x = (${fmtSig(m.vx0)})t, y = ${fmtSig(m.h0)} + (${fmtSig(m.vy0)})t − 4.91t²<br>` +
              `Eliminate t (LO 12.3 Locus): y ≈ <b>${fmtSig(m.a)}x² + ${fmtSig(m.b)}x + ${fmtSig(m.c)}</b><br>` +
              `Transform (LO 9.4): h₀ ⇒ f(x) + k vertical shift`;
      }
    } else {
      ctsContent.innerHTML = '';
    }

    // (a, b, c, Δ) Sign Chips with meaningful ground discriminant message
    const bCls = Math.abs(m.b) < 1e-4 ? 'zero' : '';
    const cCls = m.c < 1e-4 ? 'zero' : '';
    const bTxt = Math.abs(m.b) < 1e-4 ? 'b = 0 (θ=0°)' : `b = ${fmtSig(m.b)} > 0`;
    const cTxt = m.c < 1e-4 ? 'c = 0' : `c = ${fmtSig(m.c)} > 0`;
    const discTxt =
      state.lang === 'zh'
        ? `落地 Δ = ${fmtSig(m.delta0)} ≥ 0（a<0, c≥0 ⇒ 必落地）`
        : `Ground Δ = ${fmtSig(m.delta0)} ≥ 0 (a<0, c≥0 ⇒ lands)`;
    signChips.innerHTML =
      `<span class="sign-chip neg">${state.lang === 'zh' ? 'a < 0 (向下)' : 'a < 0 (Down)'}</span>` +
      `<span class="sign-chip ${bCls}">${bTxt}</span>` +
      `<span class="sign-chip ${cCls}">${cTxt}</span>` +
      `<span class="sign-chip">${discTxt}</span>`;

    // Domain & Range + Graphical Max Value (LO 2.1 / 2.3)
    domainEl.textContent =
      state.lang === 'zh'
        ? `定義域 0 ≤ x ≤ ${fmtSig(m.range)} m · 值域 0 ≤ y ≤ ${fmtSig(m.k)} m（圖像極大值 = ${fmtSig(m.k)}）`
        : `Domain 0 ≤ x ≤ ${fmtSig(m.range)} m · Range 0 ≤ y ≤ ${fmtSig(m.k)} m (Graphical max = ${fmtSig(m.k)})`;

    // Real Roots & Complete Vieta (sum & product)
    if (state.showRoots) {
      vietaEl.classList.add('show');
      const alphaNote = m.rootAlpha < -0.1 ? (state.lang === 'zh' ? '負根捨去' : 'reject α<0') : (state.lang === 'zh' ? '原點' : 'origin');
      const prodNote = m.rootAlpha < -0.1 ? (state.lang === 'zh' ? ' (<0 ⇒ 一正一負)' : ' (<0)') : '';
      vietaEl.textContent =
        state.lang === 'zh'
          ? `實根 α=${fmtSig(m.rootAlpha)}m (${alphaNote}), β=${fmtSig(m.rootBeta)}m | 韋達 α+β=${fmtSig(m.vietaSum)}=2h, αβ=${fmtSig(m.vietaProd)}${prodNote}`
          : `Roots α=${fmtSig(m.rootAlpha)}m (${alphaNote}), β=${fmtSig(m.rootBeta)}m | Vieta α+β=${fmtSig(m.vietaSum)}=2h, αβ=${fmtSig(m.vietaProd)}${prodNote}`;
    } else {
      vietaEl.classList.remove('show');
      vietaEl.textContent = '';
    }
  }

  // Rigorous Wall / Δ_w Badge + Explicit Quadratic Inequality Interval
  const dBadge = document.getElementById('val-delta-badge');
  if (!state.wall || m.isVertical) {
    dBadge.style.display = 'none';
    dBadge.textContent = '';
  } else {
    dBadge.style.display = 'block';
    if (m.wallStatus === 'beyond_range') {
      dBadge.className = 'delta-badge beyond';
      dBadge.textContent = `${txt.deltaBeyondRange} (R = ${fmtSig(m.range)} m < xw = ${fmtSig(state.wallX)} m, Δ_w = ${fmtSig(m.delta)})`;
    } else {
      const intTxt =
        m.delta >= 0
          ? `, y − Hw ≥ 0 ⇒ x ∈ [${fmtSig(Math.max(0, m.wallRoot1))}, ${fmtSig(m.wallRoot2)}]`
          : '';
      const yStr = `y(${fmtSig(state.wallX)})=${fmtSig(m.yAtWall)} m, Δ_w=${fmtSig(m.delta)}${intTxt}`;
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
  }

  // Simultaneous Line Status Badge (Exact Tangent Δ_ℓ = 0 vs Near Tangent)
  if (!state.showLine || m.isVertical) {
    lineBadge.style.display = 'none';
    lineBadge.textContent = '';
  } else {
    lineBadge.style.display = 'block';
    const ptsStr = m.lineIntersections.map((p) => `(${fmtSig(p.x)}, ${fmtSig(p.y)})`).join(' · ');
    if (m.lineStatus === 'tangent') {
      lineBadge.className = 'delta-badge line-badge tan';
      lineBadge.textContent = `${txt.lineTanExact} Δ_ℓ = 0 · ${ptsStr}`;
    } else if (m.lineStatus === 'near_tangent') {
      lineBadge.className = 'delta-badge line-badge tan';
      lineBadge.textContent = `${txt.lineTanNear} Δ_ℓ = ${fmtSig(m.deltaLine)} · ${ptsStr}`;
    } else if (m.lineStatus === 'two_points') {
      lineBadge.className = 'delta-badge line-badge';
      lineBadge.textContent = `${txt.lineTwoPts} Δ_ℓ = ${fmtSig(m.deltaLine)} · ${ptsStr}`;
    } else {
      lineBadge.className = 'delta-badge line-badge none';
      lineBadge.textContent = `${txt.lineNoInter} (Δ_ℓ = ${fmtSig(m.deltaLine)})`;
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
        ? `停牆 x=${fmtSig(m.stopX)}m (無牆 R=${fmtSig(m.range)}m)`
        : `Wall x=${fmtSig(m.stopX)}m (Free R=${fmtSig(m.range)}m)`;
  } else if (m.wallStatus === 'beyond_range') {
    document.getElementById('val-range-top').textContent =
      state.lang === 'zh'
        ? `未及牆 R=${fmtSig(m.range)}m (<${fmtSig(state.wallX)}m)`
        : `Short R=${fmtSig(m.range)}m (<${fmtSig(state.wallX)}m)`;
  } else {
    document.getElementById('val-range-top').textContent = `R = ${fmtSig(m.range)} m`;
  }

  document.getElementById('lbl-t-h').textContent = state.lang === 'zh' ? '總時間 T  |  最高點 Hmax' : 'Flight T  |  Max Height';
  document.getElementById('val-t-h').textContent = `${fmtSig(m.tFlight)} s  |  ${fmtSig(m.k)} m`;
  document.getElementById('val-vxy').textContent = `${fmtSig(m.cur.vx)}  |  ${fmtSig(m.cur.vy)} m s⁻¹`;
  document.getElementById('lbl-speed-phi').textContent = state.lang === 'zh' ? '合速率 |v| · 傾角 φ | a' : 'Speed |v| · Dir φ | a';
  document.getElementById('val-speed-phi').textContent = `${fmtSig(m.cur.speed)} m s⁻¹ (${Math.round(m.cur.phiDeg)}°) | −${EARTH_G}`;

  // Mobile / Compact-Height single-card visibility & labels
  document.getElementById('mtab-maths').textContent = state.lang === 'zh' ? '📐 數學讀數' : '📐 Maths';
  document.getElementById('mtab-physics').textContent = state.lang === 'zh' ? '⚡ 物理讀數' : '⚡ Physics';
  document.getElementById('mtab-hide').textContent = state.lang === 'zh' ? '收起面板' : 'Hide HUD';
  document.getElementById('card-maths').classList.toggle('mob-hide', state.mobHudTab !== 'maths');
  document.getElementById('card-physics').classList.toggle('mob-hide', state.mobHudTab !== 'physics');
  document.querySelectorAll('.mob-tab').forEach((b) => {
    const active = b.dataset.mtab === state.mobHudTab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  const eTot = Math.max(1, m.cur.totalE);
  document.getElementById('bar-ke').style.width = `${Math.min(100, (m.cur.ke / eTot) * 100).toFixed(1)}%`;
  document.getElementById('bar-pe').style.width = `${Math.min(100, (m.cur.pe / eTot) * 100).toFixed(1)}%`;
  document.getElementById('val-ke').textContent = `${fmtSig(m.cur.ke)} J`;
  document.getElementById('val-pe').textContent = `${fmtSig(m.cur.pe)} J`;

  const wImpact = document.getElementById('warn-wall-impact');
  wImpact.classList.toggle('show', m.atWallImpact);
  wImpact.textContent = m.atWallImpact ? txt.wallImpactNote : '';

  const mcBadge = document.getElementById('moon-compare-badge');
  if (state.compareMoon) {
    const ratio = m.range > 0.1 ? fmtSig(m.moonRange / m.range) : '6.06';
    mcBadge.style.display = 'block';
    mcBadge.textContent =
      state.lang === 'zh'
        ? `🔵 物理：🌍 地球 R=${fmtSig(m.range)}m (${fmtSig(m.tFlight)}s) vs 🌕 月球 R=${fmtSig(m.moonRange)}m (${fmtSig(m.moonTFlight)}s · ${ratio}×)`
        : `🔵 Physics: 🌍 Earth R=${fmtSig(m.range)}m (${fmtSig(m.tFlight)}s) vs 🌕 Moon R=${fmtSig(m.moonRange)}m (${fmtSig(m.moonTFlight)}s · ${ratio}×)`;
  } else {
    mcBadge.style.display = 'none';
    mcBadge.textContent = '';
  }

  document.getElementById('sl-time').value = m.tAnimMax > 0 ? Math.max(0, Math.min(1, state.t / m.tAnimMax)) : 0;
  document.getElementById('num-time').textContent = `t = ${Math.min(state.t, m.tAnimMax).toFixed(2)} s`;
}

// 2D Pin De-Collision & Strict Bounds Clamping
function layoutPinsDeCollided(pinsProjected) {
  const stageRect = stageWrap.getBoundingClientRect();
  const visibleHudBottoms = [document.getElementById('card-maths'), document.getElementById('card-physics')]
    .filter((el) => el && getComputedStyle(el).display !== 'none')
    .map((el) => el.getBoundingClientRect().bottom);
  const tabsEl = document.getElementById('mob-hud-tabs');
  const fallbackTop = tabsEl && getComputedStyle(tabsEl).display !== 'none'
    ? tabsEl.getBoundingClientRect().bottom + 8
    : stageRect.top + 14;
  const hudBottom = visibleHudBottoms.length ? Math.max(...visibleHudBottoms) + 12 : fallbackTop;
  const baseMinY = Math.max(20, hudBottom - stageRect.top);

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
    const hw = w * 0.5 + 6;
    const hh = h * 0.5 + 6;
    const minX = hw;
    const maxX = Math.max(minX, stageRect.width - hw);
    const maxY = Math.max(hh + 12, stageRect.height - hh);
    const minY = Math.min(maxY, baseMinY + hh);
    visibleItems.push({
      id: pp.id,
      el,
      hw,
      hh,
      minX,
      maxX,
      minY,
      maxY,
      x: Math.max(minX, Math.min(maxX, pp.x)),
      y: Math.max(minY, Math.min(maxY, pp.y)),
    });
  });

  // Relaxation passes keeping every pin strictly inside stage bounds
  for (let pass = 0; pass < 16; pass++) {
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
          a.x = Math.max(a.minX, Math.min(a.maxX, a.x));
          b.x = Math.max(b.minX, Math.min(b.maxX, b.x));
          a.y = Math.max(a.minY, Math.min(a.maxY, a.y));
          b.y = Math.max(b.minY, Math.min(b.maxY, b.y));
        }
      }
    }
  }

  const placed = [];
  visibleItems.forEach((it) => {
    const overlapsExisting = placed.some(
      (p) => Math.abs(p.x - it.x) < p.hw + it.hw - 3 && Math.abs(p.y - it.y) < p.hh + it.hh - 3
    );
    if (overlapsExisting && it.maxY - it.minY < 75) {
      it.el.style.display = 'none';
      return;
    }
    placed.push(it);
    it.el.style.left = `${it.x.toFixed(1)}px`;
    it.el.style.top = `${it.y.toFixed(1)}px`;
  });
}

function stepFrame(instantCam = false) {
  syncResize();
  const { metrics, pinsProjected, camSettled } = scene3d.render(state, EXAM_PINS, instantCam);
  updateHUD(metrics);
  pinsLayer.style.display = state.showPins ? 'block' : 'none';
  layoutPinsDeCollided(pinsProjected);
  if (state.topicsOpen && topicNeedsRefresh) {
    topicNeedsRefresh = false;
    topicsCtrl.refresh();
  }
  if (state.lessonOpen && lessonNeedsRefresh) {
    lessonNeedsRefresh = false;
    lessonCtrl.refresh();
  }
  lastCamSettled = Boolean(camSettled);
  needsRender = false;
}

// Event Wiring
document.querySelectorAll('.mob-tab').forEach((b) => {
  b.onclick = () => {
    state.mobHudTab = b.dataset.mtab;
    markDirty();
    stepFrame(false);
  };
});

['maths', 'physics', 'fusion'].forEach((lens) => {
  document.getElementById(`btn-lens-${lens}`).onclick = () => {
    state.lens = lens;
    if (lens === 'maths') state.mobHudTab = 'maths';
    else if (lens === 'physics') state.mobHudTab = 'physics';
    document.querySelectorAll('.lens-btn').forEach((b) => {
      const act = b.dataset.lens === lens;
      b.classList.toggle('active', act);
      b.setAttribute('aria-pressed', String(act));
    });
    markDirty();
    stepFrame(false);
  };
});

document.getElementById('btn-lang').onclick = () => {
  state.lang = state.lang === 'zh' ? 'en' : 'zh';
  buildStaticControls();
  syncSlidersDOM();
  topicNeedsRefresh = true;
  stepFrame(false);
};

function closeTopicsPanel() {
  topicsCtrl.close();
  buildStaticControls();
  stepFrame(true);
}

function saveLessonSimState() {
  if (state.savedSimStateBeforeLesson) return;
  state.savedSimStateBeforeLesson = {
    preset: state.preset,
    u: state.u,
    theta: state.theta,
    h0: state.h0,
    wall: state.wall,
    wallX: state.wallX,
    wallH: state.wallH,
    compareAngles: state.compareAngles,
    compareMoon: state.compareMoon,
    dropSphere: state.dropSphere,
    showRoots: state.showRoots,
    showLine: state.showLine,
    showPins: state.showPins,
    view: state.view,
    playing: state.playing,
    mobHudTab: state.mobHudTab,
  };
}

function openLessonPanel(sceneIdx = 0) {
  if (state.topicsOpen) topicsCtrl.close();
  if (state.quizOpen) closeQuiz();
  saveLessonSimState();
  stageWrap.classList.add('lesson-active');
  window.__labApi.setState({
    preset: 'range45',
    u: 28,
    theta: 45,
    h0: 0,
    wall: false,
    compareAngles: true,
    compareMoon: false,
    showLine: false,
    showPins: false,
    view: '2d',
    playing: false,
  });
  lessonCtrl.open(sceneIdx);
  buildStaticControls();
  stepFrame(true);
}

function closeLessonPanel() {
  lessonCtrl.close();
  stageWrap.classList.remove('lesson-active');
  if (state.savedSimStateBeforeLesson) {
    Object.assign(state, state.savedSimStateBeforeLesson);
    state.savedSimStateBeforeLesson = null;
    scene3d.setCameraView(state.view);
    syncSlidersDOM();
  }
  buildStaticControls();
  stepFrame(true);
}

document.getElementById('btn-lesson').onclick = () => {
  if (state.lessonOpen) closeLessonPanel();
  else openLessonPanel(0);
};
document.getElementById('lesson-close').onclick = closeLessonPanel;

document.getElementById('btn-topics').onclick = () => {
  if (state.lessonOpen) closeLessonPanel();
  if (state.topicsOpen) {
    closeTopicsPanel();
  } else {
    topicsCtrl.open(state.activeTopic);
    buildStaticControls();
    stepFrame(true);
  }
};
document.getElementById('topics-close').onclick = closeTopicsPanel;

document.getElementById('btn-pins').onclick = () => {
  state.showPins = !state.showPins;
  const btn = document.getElementById('btn-pins');
  btn.classList.toggle('active', state.showPins);
  btn.setAttribute('aria-pressed', String(state.showPins));
  markDirty();
  stepFrame(false);
};

document.getElementById('pin-d-close').onclick = () => openPin(null);

const openQuizIdx = (idx) => {
  if (!state.quizOpen) {
    state.lastFocusEl = document.activeElement;
    saveUserSimState();
  }
  state.quizOpen = true;
  state.quizDone = false;
  state.quizIdx = idx;
  const q = MC_QUESTIONS[idx];
  applyPreset(q.setup.preset, q.setup.timeFrac);
  if (q.setup.u !== undefined) state.u = q.setup.u;
  if (q.setup.wallX !== undefined) state.wallX = q.setup.wallX;
  if (q.setup.wallH !== undefined) state.wallH = q.setup.wallH;
  state.lens = q.setup.lens;
  document.querySelectorAll('.lens-btn').forEach((b) => {
    const act = b.dataset.lens === state.lens;
    b.classList.toggle('active', act);
    b.setAttribute('aria-pressed', String(act));
  });
  syncSlidersDOM();
  document.getElementById('quiz-overlay').classList.add('open');
  renderQuiz();
  stepFrame(true);
};

document.getElementById('btn-quiz').onclick = () => {
  openQuizIdx(state.quizIdx);
  document.getElementById('quiz-close').focus();
};
document.getElementById('quiz-close').onclick = closeQuiz;
document.getElementById('quiz-next').onclick = () => {
  if (state.quizDone) {
    state.quizAnswers = Array(MC_QUESTIONS.length).fill(null);
    state.quizDone = false;
    openQuizIdx(0);
    return;
  }
  if (state.quizIdx < MC_QUESTIONS.length - 1) {
    openQuizIdx(state.quizIdx + 1);
  } else {
    state.quizDone = true;
    renderQuiz();
  }
};

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (state.quizOpen) {
      closeQuiz();
    } else if (state.lessonOpen) {
      closeLessonPanel();
      document.getElementById('btn-lesson').focus();
    } else if (state.topicsOpen) {
      closeTopicsPanel();
      document.getElementById('btn-topics').focus();
    } else if (state.activePinId) {
      openPin(null);
    }
  }
});

['u', 'theta', 'h0', 'wallX', 'wallH', 'lineM', 'lineD'].forEach((k) => {
  document.getElementById(`sl-${k}`).oninput = (e) => {
    state[k] = Number(e.target.value);
    syncSlidersDOM();
    markDirty(true);
    stepFrame(false);
  };
});

document.getElementById('btn-cts').onclick = () => {
  state.showCts = !state.showCts;
  buildStaticControls();
  stepFrame(false);
};
document.getElementById('cts-tab-cts').onclick = () => {
  state.ctsTab = 'cts';
  buildStaticControls();
  stepFrame(false);
};
document.getElementById('cts-tab-locus').onclick = () => {
  state.ctsTab = 'locus';
  buildStaticControls();
  stepFrame(false);
};

document.getElementById('btn-snap-tan').onclick = () => {
  const m = computeMetrics(state);
  if (m.tangentD !== null) {
    state.lineD = Math.max(-10, Math.min(35, m.tangentD));
    syncSlidersDOM();
    markDirty();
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
  markDirty();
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
  stepFrame(false);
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
      document.querySelectorAll('.lens-btn').forEach((b) => {
        const act = b.dataset.lens === state.lens;
        b.classList.toggle('active', act);
        b.setAttribute('aria-pressed', String(act));
      });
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
  getState: () => ({ ...state }),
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
  openTopic: (tabId) => {
    topicsCtrl.open(tabId || state.activeTopic);
    buildStaticControls();
    stepFrame(true);
  },
  closeTopics: () => closeTopicsPanel(),
  openLesson: (sceneIdx = 0) => openLessonPanel(sceneIdx),
  closeLesson: () => closeLessonPanel(),
  setLessonStretch: (s) => lessonCtrl.setStretch(s),
  setLessonH0: (h0Val) => lessonCtrl.setH0Trap(h0Val),
};

// Non-Blocking Boot & Idle-Friendly Loop
const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
applyPreset('range45', 0.48);
state.playing = !new URLSearchParams(window.location.search).has('paused') && !prefersReduced;
buildStaticControls();

let prevTs = performance.now();
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) prevTs = performance.now();
});

function loop(now) {
  if (!document.hidden) {
    const dt = Math.min(0.05, (now - prevTs) / 1000);
    prevTs = now;
    if (state.playing) {
      const m = computeMetrics(state);
      const baseSpd = state.compareMoon ? 2.2 : 1.0;
      const spd = baseSpd * state.speedMult;
      state.t += dt * spd;
      if (state.t >= m.tAnimMax + 0.65) state.t = 0;
    }
    if (state.playing || needsRender || !lastCamSettled) {
      stepFrame(false);
    }
  }
  requestAnimationFrame(loop);
}

syncResize();
stepFrame(true);
window.__ready = true;
requestAnimationFrame(loop);
document.fonts?.ready?.then(() => {
  markDirty();
  stepFrame(true);
});
