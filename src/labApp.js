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

const stageWrap = document.getElementById('stage-wrap');
const canvas = document.getElementById('gl-canvas');
const pinsLayer = document.getElementById('pins-layer');

const state = {
  lang: 'zh',
  lens: 'fusion',
  preset: 'horiz',
  view: '3d',
  u: 18,
  theta: 0,
  h0: 14,
  wall: false,
  wallX: 24,
  wallH: 9.5,
  compareAngles: false,
  compareMoon: false,
  dropSphere: true,
  showLine: false,
  lineM: 0.28,
  lineD: 4.0,
  cartMode: false,
  cartVx: 2.0,
  cartVy: 5.0,
  cartAccel: 0,
  cartFrame: 'ground',
  cartCompareOblique: true,
  cartStrobe: true,
  summaryMode: false,
  summaryFocus: 'auto',
  summaryPhase: 0,
  summaryFarG: 1.62,
  summaryCollapsed: false,
  moonCamTarget: 'earth',
  t: 1.4,
  playing: true,
  speedMult: 0.5,
  showVectors: false,
  showPins: false,
  showPhyCard: false,
  showMathCard: false,
  hudPos: { physics: null, maths: null },
  mobHudTab: 'hide',
  activePinId: null,
  quizOpen: false,
  quizIdx: 0,
  quizAnswers: Array(MC_QUESTIONS.length).fill(null),
  quizDone: false,
  savedSimState: null,
  lastFocusEl: null,
};

let needsRender = true;
let lastCamSettled = false;
function markDirty() {
  needsRender = true;
}

const scene3d = createLabScene3D(canvas, { onInteract: markDirty });
let pinEls = {};

let lastStageW = 0;
let lastStageH = 0;
let topHudZ = 20;
const HUD_CARDS = {
  physics: () => document.getElementById('card-physics'),
  maths: () => document.getElementById('card-maths'),
};

function isCompactViewport() {
  return window.innerWidth <= 640 || window.innerHeight <= 540;
}

function isSummaryWallBlocked(st) {
  const vW = 23.5 * Math.SQRT1_2;
  const rangeW = (2 * vW * vW) / EARTH_G;
  const aW = -EARTH_G / (2 * vW * vW);
  const wx = Math.max(6, Math.min(85, Number(st.wallX ?? 44.5)));
  const wh = Math.max(2, Math.min(22, Number(st.wallH ?? 9.5)));
  return wx <= rangeW + 0.05 && aW * wx * wx + wx < wh - 0.06;
}

function applyHudCardPosition(key) {
  const card = HUD_CARDS[key]?.();
  if (!card) return;
  const compact = isCompactViewport();
  const pos = state.hudPos[key];
  const stRect = stageWrap.getBoundingClientRect();
  if (!pos || compact || state.summaryMode) {
    card.classList.remove('is-dragged');
    card.style.left = '';
    card.style.top = '';
    card.style.zIndex = '';
    if (compact || state.summaryMode) {
      card.style.maxHeight = '';
    } else if (getComputedStyle(card).display !== 'none') {
      const cTop = card.getBoundingClientRect().top;
      card.style.maxHeight = `${Math.max(150, Math.floor(stRect.bottom - cTop - 10))}px`;
    }
    return;
  }
  const hudRect = document.getElementById('hud-grid').getBoundingClientRect();
  const cardW = card.offsetWidth || 320;
  const cardH = card.offsetHeight || 120;
  const maxX = Math.max(8, stRect.width - cardW - 8);
  const maxY = Math.max(8, stRect.height - cardH - 8);
  const cx = Math.max(8, Math.min(maxX, pos.x));
  const cy = Math.max(8, Math.min(maxY, pos.y));
  pos.x = cx;
  pos.y = cy;
  card.classList.add('is-dragged');
  card.style.left = `${(cx - (hudRect.left - stRect.left)).toFixed(1)}px`;
  card.style.top = `${(cy - (hudRect.top - stRect.top)).toFixed(1)}px`;
  card.style.maxHeight = `${Math.max(150, Math.floor(stRect.height - cy - 10))}px`;
  if (!card.style.zIndex) card.style.zIndex = String(++topHudZ);
}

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
  applyHudCardPosition('maths');
  applyHudCardPosition('physics');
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
    const meta = CURRICULUM_TAGS[t.cat] || CURRICULUM_TAGS.phy;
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
  document.getElementById('btn-lens-physics').textContent = txt.lensPhysics;
  document.getElementById('btn-lens-maths').textContent = txt.lensMaths;
  document.getElementById('btn-lens-fusion').textContent = txt.lensFusion;
  ['physics', 'maths', 'fusion'].forEach((l) => {
    document.getElementById(`btn-lens-${l}`).setAttribute('aria-pressed', String(state.lens === l));
  });

  document.getElementById('btn-lang').textContent = txt.langBtn;
  document.getElementById('btn-quiz').textContent = txt.quizBtn;

  document.getElementById('lbl-assumptions').textContent = txt.assumptions;
  document.getElementById('lbl-hud-maths').textContent = txt.hudMaths;
  document.getElementById('lbl-hud-physics').textContent = txt.hudPhysics;
  const btnTogPhy = document.getElementById('btn-toggle-phy');
  const btnTogMath = document.getElementById('btn-toggle-math');
  const btnResetPos = document.getElementById('btn-reset-hud-pos');
  const btnHidePhy = document.getElementById('btn-hide-physics');
  const btnHideMath = document.getElementById('btn-hide-maths');
  btnTogPhy.textContent = txt.hudCtrl.togglePhy;
  btnTogMath.textContent = txt.hudCtrl.toggleMath;
  btnResetPos.textContent = txt.hudCtrl.resetPos;
  btnHidePhy.setAttribute('aria-label', txt.hudCtrl.hidePhyAria);
  btnHideMath.setAttribute('aria-label', txt.hudCtrl.hideMathAria);
  document.getElementById('title-physics').title = txt.hudCtrl.dragTip;
  document.getElementById('title-maths').title = txt.hudCtrl.dragTip;
  document.getElementById('lbl-ke').textContent = txt.keLbl;
  document.getElementById('lbl-pe').textContent = txt.peLbl;
  document.getElementById('lbl-u').textContent = txt.sliders.u;
  document.getElementById('lbl-theta').textContent = txt.sliders.theta;
  document.getElementById('lbl-h0').textContent = txt.sliders.h0;
  document.getElementById('lbl-wallX').textContent = txt.sliders.wallX;
  document.getElementById('lbl-wallH').textContent = txt.sliders.wallH;
  document.getElementById('lbl-lineM').textContent = txt.sliders.lineM;
  document.getElementById('lbl-lineD').textContent = txt.sliders.lineD;
  document.getElementById('lbl-cartVx').textContent = txt.sliders.cartVx;
  document.getElementById('lbl-cartVy').textContent = txt.sliders.cartVy;
  document.getElementById('lbl-sum-phase').textContent = txt.sliders.sumPhase;
  document.getElementById('lbl-sum-g').textContent = txt.sliders.sumG;

  // Cannon Cart HUD title (pure info display; interactive controls live in dock rows)
  document.getElementById('lbl-cart-title').textContent = txt.cart.title;

  // 3-Scale Global Summary Panel Controls & Cards
  document.getElementById('lbl-summary-title').textContent = txt.summary.title;
  const footEl = document.getElementById('lbl-summary-foot');
  footEl.textContent = '';
  const footTag = document.createElement('span');
  footTag.className = 'sum-foot-tag';
  footTag.textContent = txt.summary.footTag;
  const footEq1 = document.createElement('span');
  footEq1.textContent = txt.summary.footEq1;
  const footSep = document.createElement('span');
  footSep.className = 'sum-foot-sep';
  footSep.setAttribute('aria-hidden', 'true');
  footSep.textContent = '·';
  const footEq2 = document.createElement('span');
  footEq2.textContent = txt.summary.footEq2;
  footEl.append(footTag, footEq1, footSep, footEq2);
  ['auto', 'near', 'mid', 'far'].forEach((fk) => {
    const btn = document.getElementById(`btn-sum-${fk}`);
    btn.textContent = txt.summary[`${fk}Btn`];
    btn.classList.toggle('active', state.summaryFocus === fk);
    btn.setAttribute('aria-pressed', String(state.summaryFocus === fk));
  });
  const sumCardsEl = document.getElementById('summary-cards');
  sumCardsEl.innerHTML = '';
  txt.summary.cards.forEach((c) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'sum-card';
    card.dataset.focus = c.focus;
    card.dataset.accent = c.accent;
    const topEl = document.createElement('div');
    topEl.className = 'sum-top';
    const tEl = document.createElement('span');
    tEl.className = 'sum-t';
    tEl.textContent = c.t;
    const kEl = document.createElement('span');
    kEl.className = 'sum-k';
    kEl.textContent = c.k;
    topEl.append(tEl, kEl);
    const dEl = document.createElement('div');
    dEl.className = 'sum-d';
    dEl.textContent = c.d;
    card.append(topEl, dEl);
    card.onclick = () => document.getElementById(`btn-sum-${c.focus}`)?.click();
    sumCardsEl.appendChild(card);
  });
  syncSummaryCollapseDOM();

  const setIndexedBtn = (btn, idxLbl, label) => {
    btn.textContent = '';
    const idxEl = document.createElement('span');
    idxEl.className = 'btn-idx';
    idxEl.setAttribute('aria-hidden', 'true');
    idxEl.textContent = idxLbl;
    const lblEl = document.createElement('span');
    lblEl.textContent = label;
    btn.append(idxEl, lblEl);
  };

  const pStrip = document.getElementById('preset-strip');
  pStrip.innerHTML = '';
  let presetSeq = 0;
  Object.keys(PRESETS).forEach((key) => {
    if (key === 'lineTan' && state.lens === 'physics') return;
    if (key !== 'lineTan' && state.lens === 'maths') return;
    presetSeq += 1;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `preset-btn ${state.preset === key ? 'active' : ''}`;
    setIndexedBtn(b, String(presetSeq), txt.presets[key]);
    b.setAttribute('aria-pressed', String(state.preset === key));
    b.onclick = () => {
      if (state.lens !== 'maths') savedFusionPreset = null;
      applyPreset(key);
      stepFrame(false);
    };
    pStrip.appendChild(b);
  });

  const makeStripSep = () => {
    const s = document.createElement('span');
    s.className = 'strip-sep';
    s.setAttribute('aria-hidden', 'true');
    return s;
  };
  const cStrip = document.getElementById('cam-strip');
  cStrip.innerHTML = '';
  const camLetters = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
  let camSeq = 0;
  const appendVectorsBtn = () => {
    const bv = document.createElement('button');
    bv.type = 'button';
    bv.id = 'btn-vectors';
    bv.className = `cam-btn vec-btn ${state.showVectors ? 'active' : ''}`;
    setIndexedBtn(bv, camLetters[camSeq++] || '', txt.vecToggle);
    bv.title = txt.hudCtrl.toggleVec;
    bv.setAttribute('aria-label', txt.hudCtrl.toggleVec);
    bv.setAttribute('aria-pressed', String(Boolean(state.showVectors)));
    bv.onclick = () => {
      state.showVectors = !state.showVectors;
      bv.classList.toggle('active', Boolean(state.showVectors));
      bv.setAttribute('aria-pressed', String(Boolean(state.showVectors)));
      markDirty();
      stepFrame(false);
    };
    cStrip.appendChild(bv);
  };
  const appendPinsBtn = () => {
    const bp = document.createElement('button');
    bp.type = 'button';
    bp.id = 'btn-pins';
    bp.className = `cam-btn pins-btn ${state.showPins ? 'active' : ''}`;
    setIndexedBtn(bp, camLetters[camSeq++] || '', txt.pinsToggle);
    bp.setAttribute('aria-pressed', String(state.showPins));
    bp.onclick = () => {
      state.showPins = !state.showPins;
      bp.classList.toggle('active', state.showPins);
      bp.setAttribute('aria-pressed', String(state.showPins));
      markDirty();
      stepFrame(false);
    };
    cStrip.appendChild(bp);
  };
  Object.entries(txt.views).forEach(([vk, label]) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.view = vk;
    b.className = `cam-btn ${state.view === vk && (!state.cartMode || state.cartFrame !== 'trolley') ? 'active' : ''}`;
    let btnLabel = label;
    if ((state.compareMoon || state.summaryMode) && state.view === vk && (vk === 'landing' || vk === 'follow')) {
      const targetMap =
        state.lang === 'zh'
          ? { earth: '🌍地球', moon: '🌙月球', cart: '🚗飛車' }
          : { earth: '🌍Earth', moon: '🌙Moon', cart: '🚗Cart' };
      const targetTxt = targetMap[state.moonCamTarget] || targetMap.earth;
      if (vk === 'landing') {
        const isWallTarget = state.summaryMode && state.moonCamTarget === 'earth' && isSummaryWallBlocked(state);
        btnLabel = isWallTarget
          ? state.lang === 'zh'
            ? `牆位特寫 · ${targetTxt}`
            : `Wall Focus · ${targetTxt}`
          : state.lang === 'zh'
            ? `落點特寫 · ${targetTxt}`
            : `Landing · ${targetTxt}`;
      } else {
        btnLabel = state.lang === 'zh' ? `追蹤砲彈 · ${targetTxt}` : `Follow · ${targetTxt}`;
      }
    }
    setIndexedBtn(b, camLetters[camSeq++] || '', btnLabel);
    b.setAttribute('aria-pressed', String(state.view === vk));
    b.onclick = () => {
      if ((state.compareMoon || state.summaryMode) && (vk === 'landing' || vk === 'follow')) {
        const cycle = state.summaryMode ? ['earth', 'moon', 'cart'] : ['earth', 'moon'];
        if (state.view === vk) {
          const curIdx = cycle.indexOf(state.moonCamTarget);
          state.moonCamTarget = cycle[(curIdx + 1) % cycle.length];
        } else {
          state.view = vk;
          state.moonCamTarget = 'earth';
        }
      } else {
        state.view = vk;
        state.moonCamTarget = 'earth';
      }
      state.cartFrame = 'ground';
      const targetView = vk === '3d' ? (state.cartMode ? 'cartHero' : '3d') : vk;
      scene3d.setCameraView(targetView);
      buildStaticControls();
      stepFrame(true);
    };
    cStrip.appendChild(b);
    if (vk === '3d') {
      cStrip.appendChild(makeStripSep());
      appendVectorsBtn();
      appendPinsBtn();
      cStrip.appendChild(makeStripSep());
    }
  });

  if (state.cartMode) {
    const fg = document.createElement('button');
    fg.type = 'button';
    fg.id = 'btn-cart-ground';
    fg.className = `cam-btn ${state.cartFrame === 'ground' ? 'active' : ''}`;
    setIndexedBtn(fg, camLetters[camSeq++] || '', txt.cart.frameGround);
    fg.setAttribute('aria-pressed', String(state.cartFrame === 'ground'));
    fg.onclick = () => {
      state.cartFrame = 'ground';
      state.view = '3d';
      scene3d.setCameraView('cartHero');
      buildStaticControls();
      stepFrame(true);
    };
    const ft = document.createElement('button');
    ft.type = 'button';
    ft.id = 'btn-cart-trolley';
    ft.className = `cam-btn ${state.cartFrame === 'trolley' ? 'active' : ''}`;
    setIndexedBtn(ft, camLetters[camSeq++] || '', txt.cart.frameTrolley);
    ft.setAttribute('aria-pressed', String(state.cartFrame === 'trolley'));
    ft.onclick = () => {
      state.cartFrame = 'trolley';
      buildStaticControls();
      stepFrame(true);
    };
    cStrip.append(makeStripSep(), fg, ft);
  }

  const tStrip = document.getElementById('toggle-strip');
  tStrip.innerHTML = '';
  const romanNums = ['i', 'ii', 'iii', 'iv', 'v', 'vi'];
  if (state.cartMode) {
    const is345 = Math.abs(state.cartVx - 3) < 0.05 && Math.abs(state.cartVy - 4) < 0.05;
    const setCartAccel = (acc) => {
      state.cartAccel = acc;
      buildStaticControls();
      stepFrame(true);
    };
    const cartControls = [
      { id: 'btn-cart-a0', label: txt.cart.acc0, active: Math.abs(state.cartAccel) < 0.1, onClick: () => setCartAccel(0) },
      { id: 'btn-cart-apos', label: txt.cart.accPos, active: state.cartAccel > 0.1, onClick: () => setCartAccel(2) },
      { id: 'btn-cart-aneg', label: txt.cart.accNeg, active: state.cartAccel < -0.1, onClick: () => setCartAccel(-2) },
      {
        id: 'btn-cart-oblique',
        label: txt.cart.obliqueBtn,
        active: Boolean(state.cartCompareOblique),
        onClick: () => {
          state.cartCompareOblique = !state.cartCompareOblique;
          buildStaticControls();
          stepFrame(true);
        },
      },
      {
        id: 'btn-cart-strobe',
        label: txt.cart.strobeBtn,
        active: Boolean(state.cartStrobe),
        onClick: () => {
          state.cartStrobe = !state.cartStrobe;
          buildStaticControls();
          stepFrame(true);
        },
      },
      {
        id: 'btn-cart-345',
        label: is345 ? txt.cart.btnDse : txt.cart.btn345,
        active: is345,
        onClick: () => {
          state.cartVx = is345 ? 2.0 : 3.0;
          state.cartVy = is345 ? 5.0 : 4.0;
          syncSlidersDOM();
          buildStaticControls();
          stepFrame(true);
        },
      },
    ];
    cartControls.forEach((cc, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.id = cc.id;
      b.className = `toggle-btn ${cc.active ? 'active' : ''}`;
      setIndexedBtn(b, romanNums[idx] || String(idx + 1), cc.label);
      b.setAttribute('aria-pressed', String(cc.active));
      b.onclick = cc.onClick;
      if (idx === 3) tStrip.appendChild(makeStripSep());
      tStrip.appendChild(b);
    });
  } else {
    const visibleToggles = state.lens === 'maths'
      ? []
      : state.summaryMode
        ? ['dropSphere']
        : state.preset === 'horiz'
          ? ['compareAngles', 'wall', 'dropSphere']
          : ['compareAngles', 'wall'];
    visibleToggles.forEach((tk, idx) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `toggle-btn ${state[tk] ? 'active' : ''}`;
      setIndexedBtn(b, romanNums[idx] || String(idx + 1), txt.toggles[tk]);
      b.setAttribute('aria-pressed', String(Boolean(state[tk])));
      b.onclick = () => {
        if (tk === 'wall') {
          state.wall = !state.wall;
          if (state.wall) {
            const mCur = computeMetrics(state);
            const p2 = state.showLine && mCur.lineIntersections.length === 2 ? mCur.lineIntersections[1] : null;
            if (p2 && p2.x > mCur.h && p2.x >= 6 && p2.x <= 85 && p2.y >= 2 && p2.y <= 21.8) {
              state.wallX = Math.round(p2.x * 10) / 10;
              const yAt = mCur.a * state.wallX * state.wallX + mCur.b * state.wallX + mCur.c;
              state.wallH = Math.min(22, Math.ceil((yAt + 0.08) * 10) / 10);
            } else {
              state.wallX = computeDescendingWallX(state);
            }
            const mW = computeMetrics(state);
            state.t = Math.min(state.t, mW.tStop);
          }
        } else {
          state[tk] = !state[tk];
        }
        syncSlidersDOM();
        buildStaticControls();
        stepFrame(true);
      };
      tStrip.appendChild(b);
    });
    if (!state.summaryMode && !state.cartMode && state.showLine) {
      const mTanInit = computeMetrics(state);
      const isTanInit = !mTanInit.isVertical && mTanInit.lineStatus === 'tangent';
      const bTan = document.createElement('button');
      bTan.type = 'button';
      bTan.id = 'btn-snap-tan';
      bTan.className = `toggle-btn snap-tan-btn ${isTanInit ? 'active' : ''}`;
      setIndexedBtn(bTan, romanNums[visibleToggles.length] || 'iii', txt.snapTanBtn);
      bTan.setAttribute('aria-pressed', String(isTanInit));
      bTan.onclick = () => {
        const m = computeMetrics(state);
        if (m.tangentD !== null) {
          state.lineD = Math.max(-10, Math.min(35, m.tangentD));
          syncSlidersDOM();
          markDirty();
          stepFrame(true);
        }
      };
      tStrip.appendChild(bTan);
    }
  }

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
  else openPin(null);
  if (state.quizOpen) renderQuiz();
  markDirty();
}

function computeDescendingWallX(st) {
  const m = computeMetrics({ ...st, wall: true });
  if (m.isVertical || m.range < 6.5) return 6;
  const maxBlockX = Math.min(85, Math.max(6, Math.floor((m.range - 0.5) * 2) / 2));
  if (m.delta !== null && m.delta >= 0 && m.wallRoot2 !== null) {
    let x = Math.ceil((m.wallRoot2 + 0.2) * 2) / 2;
    const yAt = m.a * x * x + m.b * x + m.c;
    if (yAt >= st.wallH - 0.08) x += 0.5;
    return Math.max(6, Math.min(maxBlockX, x));
  }
  const fallback = Math.round(Math.max(m.h + 1, m.range * 0.72) * 2) / 2;
  return Math.max(6, Math.min(maxBlockX, fallback));
}

function applyPreset(key, overrideTime = null) {
  const p = PRESETS[key];
  if (!p) return;
  const wasSlowMode = state.cartMode || state.summaryMode;
  state.preset = key;
  state.u = p.u;
  state.theta = p.theta;
  state.h0 = p.h0;
  state.wall = state.lens === 'maths' ? false : p.wall;
  state.wallX = p.wallX;
  state.wallH = p.wallH;
  state.compareAngles = p.compareAngles;
  state.compareMoon = p.compareMoon;
  state.dropSphere = p.dropSphere;
  state.showLine = Boolean(p.showLine);
  state.lineM = p.lineM ?? 0.28;
  state.lineD = p.lineD ?? 4.0;
  state.cartMode = Boolean(p.cartMode);
  state.cartVx = p.cartVx ?? 2.0;
  state.cartVy = p.cartVy ?? 5.0;
  state.cartAccel = p.cartAccel ?? 0;
  state.cartFrame = p.cartFrame ?? 'ground';
  state.cartCompareOblique = p.cartCompareOblique ?? true;
  state.cartStrobe = p.cartStrobe ?? true;
  state.summaryMode = Boolean(p.summaryMode);
  state.summaryFocus = p.summaryFocus ?? 'auto';
  state.summaryPhase = 0;
  state.summaryFarG = 1.62;
  if (key === 'peakTrap') {
    state.showPins = true;
    state.activePinId = 'peak';
  } else {
    state.showPins = false;
    state.activePinId = null;
  }
  if (state.cartMode || state.summaryMode) {
    state.speedMult = 0.25;
  } else if (wasSlowMode) {
    state.speedMult = 0.5;
  }
  state.view = '3d';
  state.moonCamTarget = 'earth';
  scene3d.setCameraView(state.cartMode ? 'cartHero' : '3d');

  const m = computeMetrics({ ...state, t: 0 });
  if (overrideTime !== null) {
    state.t = overrideTime === 'peak' ? m.tPeak : m.tAnimMax * overrideTime;
    state.playing = false;
  } else if (p.pauseFraction === 'peak') {
    state.t = m.tPeak;
    state.playing = false;
  } else if (state.summaryMode) {
    state.t = 0;
    state.playing = true;
  } else {
    state.t = m.tAnimMax * 0.14;
    state.playing = true;
  }
  syncSlidersDOM();
  buildStaticControls();
  markDirty();
}

function syncSlidersDOM() {
  document.getElementById('sl-u').value = state.u;
  document.getElementById('sl-theta').value = state.theta;
  document.getElementById('sl-h0').value = state.h0;
  document.getElementById('sl-wallX').value = state.wallX;
  document.getElementById('sl-wallH').value = state.wallH;
  document.getElementById('sl-lineM').value = state.lineM;
  document.getElementById('sl-lineD').value = state.lineD;
  document.getElementById('sl-cartVx').value = state.cartVx;
  document.getElementById('sl-cartVy').value = state.cartVy;
  document.getElementById('sl-sum-phase').value = state.summaryPhase;
  document.getElementById('sl-sum-g').value = state.summaryFarG;

  document.getElementById('num-u').textContent = `${state.u.toFixed(1)} m s⁻¹`;
  document.getElementById('num-theta').textContent = `${Math.round(state.theta)}°`;
  document.getElementById('num-h0').textContent = `${state.h0.toFixed(1)} m`;
  document.getElementById('num-wallX').textContent = `${state.wallX.toFixed(1)} m`;
  document.getElementById('num-wallH').textContent = `${state.wallH.toFixed(1)} m`;
  document.getElementById('num-lineM').textContent = state.lineM.toFixed(2);
  document.getElementById('num-lineD').textContent = `${state.lineD.toFixed(1)} m`;
  document.getElementById('num-cartVx').textContent = `${state.cartVx.toFixed(1)} m s⁻¹`;
  document.getElementById('num-cartVy').textContent = `${state.cartVy.toFixed(1)} m s⁻¹`;
  syncSummarySlidersReadout();

  const hideAllSliders = state.summaryMode;
  document.getElementById('item-u').style.display = hideAllSliders || state.cartMode ? 'none' : 'block';
  document.getElementById('item-theta').style.display = hideAllSliders || state.cartMode ? 'none' : 'block';
  document.getElementById('item-h0').style.display = hideAllSliders || state.cartMode ? 'none' : 'block';
  document.getElementById('item-cart-vx').style.display = !hideAllSliders && state.cartMode ? 'block' : 'none';
  document.getElementById('item-cart-vy').style.display = !hideAllSliders && state.cartMode ? 'block' : 'none';
  document.getElementById('item-wall-x').style.display = (!hideAllSliders && !state.cartMode && state.wall) || state.summaryMode ? 'block' : 'none';
  document.getElementById('item-wall-h').style.display = (!hideAllSliders && !state.cartMode && state.wall) || state.summaryMode ? 'block' : 'none';
  document.getElementById('item-line-m').style.display = !hideAllSliders && !state.cartMode && state.showLine ? 'block' : 'none';
  document.getElementById('item-line-d').style.display = !hideAllSliders && !state.cartMode && state.showLine ? 'block' : 'none';
  document.getElementById('item-sum-phase').style.display = state.summaryMode ? 'block' : 'none';
  document.getElementById('item-sum-g').style.display = state.summaryMode ? 'block' : 'none';
}

function syncSummarySlidersReadout() {
  const pct = Math.round((state.summaryPhase ?? 0) * 100);
  const farG = Math.max(1.62, Math.min(EARTH_G, state.summaryFarG ?? 1.62));
  const farR = (18 * 18) / farG;
  const zLbl =
    state.summaryPhase < 0.25
      ? state.lang === 'zh'
        ? `🔍 近景 (${pct}%)`
        : `🔍 Near (${pct}%)`
      : state.summaryPhase < 0.72
        ? state.lang === 'zh'
          ? `📐 中景 (${pct}%)`
          : `📐 Mid (${pct}%)`
        : state.lang === 'zh'
          ? `🌍 遠景 (${pct}%)`
          : `🌍 Far (${pct}%)`;
  document.getElementById('num-sum-phase').textContent = zLbl;
  document.getElementById('num-sum-g').textContent = isCompactViewport()
    ? `${farG.toFixed(2)} (${fmtSig(farR)}m)`
    : `${farG.toFixed(2)} m s⁻² · R=${fmtSig(farR)}m`;
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

function formatPinMath(str) {
  return escapeHtml(str)
    .replace(/\bKEmin\b/g, 'KE<sub>min</sub>')
    .replace(/\b([vuas])([xy])₀/g, '$1<sub>$20</sub>')
    .replace(/\b([vuas])([xy])\b/g, '$1<sub>$2</sub>')
    .replace(/\bxw\b/g, 'x<sub>w</sub>')
    .replace(/\bHw\b/g, 'H<sub>w</sub>')
    .replace(/Δ_w/g, 'Δ<sub>w</sub>')
    .replace(/Δ_ℓ/g, 'Δ<sub>ℓ</sub>')
    .replace(/h₀/g, 'h<sub>0</sub>')
    .replace(/r₁/g, 'r<sub>1</sub>')
    .replace(/r₂/g, 'r<sub>2</sub>');
}

function renderPinEyebrow(el, tags) {
  if (!el) return;
  el.textContent = (tags || [])
    .map((t) => {
      const meta = CURRICULUM_TAGS[t.cat] || CURRICULUM_TAGS.phy;
      const catLbl = meta[state.lang].replace(/^[^\w\u4e00-\u9fff]+/u, '');
      return t.loZh ? `${catLbl} · ${t.loZh}` : catLbl;
    })
    .join('  |  ');
}

function renderPinFormula(el, formulaStr) {
  const parts = String(formulaStr || '')
    .split(/\s*[|｜]\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  el.innerHTML = `<ul class="pin-formula-list">${parts.map((p) => `<li><span>${formatPinMath(p)}</span></li>`).join('')}</ul>`;
}

function renderPinMarks(el, markStr) {
  const chunks = String(markStr || '')
    .split(/(?=\b(?:1M|1A|2M|2A)[：:])/)
    .map((s) => s.trim())
    .filter(Boolean);
  el.innerHTML = chunks
    .map((chunk) => {
      const m = chunk.match(/^(\d+[MA])[：:]\s*([\s\S]+)$/);
      if (!m) return `<div class="pin-mark-main">${formatPinMath(chunk)}</div>`;
      const badge = m[1];
      const badgeCls = badge.endsWith('M') ? 'pin-badge-m' : 'pin-badge-a';
      const body = m[2].replace(/[；;。.]\s*$/, '');
      const subMatch = body.match(/^(.+?)\s*(?:（([\s\S]+)）|\(([\s\S]*(?:DSE|Q\.|=)[\s\S]*)\))$/);
      const mainTxt = subMatch ? subMatch[1].trim() : body;
      const subTxt = subMatch ? (subMatch[2] || subMatch[3]).replace(/\s+得\s+/, '：').trim() : '';
      return `<div class="pin-mark-row"><span class="pin-badge ${badgeCls}">${badge}</span><div><div class="pin-mark-main">${formatPinMath(mainTxt)}</div>${subTxt ? `<div class="pin-mark-sub">${formatPinMath(subTxt)}</div>` : ''}</div></div>`;
    })
    .join('');
}

function renderPinTrap(el, trapStr) {
  let html = formatPinMath(trapStr);
  if (/(誤|切忌|勿)/.test(trapStr)) {
    html = html.replace(/「([^」]+)」/g, '「<del class="trap-del">$1</del>」');
  }
  el.innerHTML = html;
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
  document.getElementById('pin-d-title').innerHTML = formatPinMath(info.title);
  renderPinEyebrow(document.getElementById('pin-d-tags'), pin.tags);
  renderPinFormula(document.getElementById('pin-d-formula'), info.formula);
  document.getElementById('pin-d-mark-lbl').textContent = txt.markTag;
  renderPinMarks(document.getElementById('pin-d-mark'), info.mark);
  document.getElementById('pin-d-trap-lbl').textContent = txt.trapTag;
  renderPinTrap(document.getElementById('pin-d-trap'), info.trap);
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
  document.getElementById('quiz-score').textContent = `${txt.quizScoreLbl}: ${score}/${MC_QUESTIONS.length}`;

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
    showLine: state.showLine,
    lineM: state.lineM,
    lineD: state.lineD,
    cartMode: state.cartMode,
    cartVx: state.cartVx,
    cartVy: state.cartVy,
    cartAccel: state.cartAccel,
    cartFrame: state.cartFrame,
    cartCompareOblique: state.cartCompareOblique,
    cartStrobe: state.cartStrobe,
    summaryMode: state.summaryMode,
    summaryFocus: state.summaryFocus,
    summaryPhase: state.summaryPhase,
    summaryFarG: state.summaryFarG,
    lens: state.lens,
    view: state.view,
    t: state.t,
    playing: state.playing,
    speedMult: state.speedMult,
    mobHudTab: state.mobHudTab,
    showVectors: state.showVectors,
    showPhyCard: state.showPhyCard,
    showMathCard: state.showMathCard,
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

function updateHUD(m, sceneDebug) {
  const txt = I18N[state.lang];
  const sumPanel = document.getElementById('summary-panel');
  const cardPhy = document.getElementById('card-physics');
  const cardMat = document.getElementById('card-maths');
  const hudToggles = document.getElementById('hud-card-toggles');
  const btnTogPhy = document.getElementById('btn-toggle-phy');
  const btnTogMath = document.getElementById('btn-toggle-math');
  const btnResetPos = document.getElementById('btn-reset-hud-pos');

  const isMathsOnly = state.lens === 'maths' && !m.summaryMode;
  sumPanel.classList.toggle('show', Boolean(m.summaryMode));
  document.getElementById('hud-right-col').style.display = m.summaryMode ? 'none' : '';
  hudToggles.style.display = m.summaryMode ? 'none' : '';
  cardPhy.style.display = m.summaryMode || isMathsOnly ? 'none' : '';
  cardMat.style.display = m.summaryMode ? 'none' : '';
  btnTogPhy.style.display = isMathsOnly ? 'none' : '';
  cardPhy.classList.toggle('compact-cart', Boolean(m.cartMode));
  cardPhy.classList.toggle('user-hidden', !state.showPhyCard);
  cardMat.classList.toggle('user-hidden', !state.showMathCard);
  btnTogPhy.classList.toggle('active', Boolean(state.showPhyCard));
  btnTogPhy.setAttribute('aria-pressed', String(Boolean(state.showPhyCard)));
  btnTogMath.classList.toggle('active', Boolean(state.showMathCard));
  btnTogMath.setAttribute('aria-pressed', String(Boolean(state.showMathCard)));
  const vecBtn = document.getElementById('btn-vectors');
  if (vecBtn) {
    vecBtn.classList.toggle('active', Boolean(state.showVectors));
    vecBtn.setAttribute('aria-pressed', String(Boolean(state.showVectors)));
  }
  const hasDraggedVisible = isMathsOnly ? Boolean(state.hudPos.maths) : Boolean(state.hudPos.physics || state.hudPos.maths);
  btnResetPos.style.display = !m.summaryMode && hasDraggedVisible ? '' : 'none';

  const tier = sceneDebug?.axisTier || 'mid';
  const scalePill = document.getElementById('scale-bar-pill');
  scalePill.textContent = txt.scaleBar[tier] || txt.scaleBar.mid;

  cardMat.classList.toggle('dimmed', state.lens === 'physics' || m.cartMode);
  cardPhy.classList.toggle('dimmed', state.lens === 'maths' && !m.cartMode);

  // Streamlined Maths Card (Standard equation + Discriminants Δ_w & Δ_ℓ ONLY)
  if (m.isVertical) {
    document.getElementById('val-quad-std').textContent = txt.verticalMathNote;
    document.getElementById('val-vertex').textContent = `(0, ${fmtSig(m.k)})`;
  } else {
    const signB = m.b >= 0 ? '+' : '−';
    const signC = m.c >= 0 ? '+' : '−';
    document.getElementById('val-quad-std').textContent =
      `y ≈ ${fmtSig(m.a)}x² ${signB} ${fmtAbsSig(m.b)}x ${signC} ${fmtAbsSig(m.c)}`;
    document.getElementById('val-vertex').textContent = `${state.lang === 'zh' ? '頂點' : 'Vertex'} (${fmtSig(m.h)}, ${fmtSig(m.k)})`;
  }

  // Wall Discriminant Δ_w
  const dBadge = document.getElementById('val-delta-badge');
  if (m.cartMode || !state.wall || m.isVertical) {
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

  // Simultaneous Line Discriminant Δ_ℓ
  const lineBadge = document.getElementById('val-line-badge');
  if (m.cartMode || !state.showLine || m.isVertical) {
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
  const btnSnapTan = document.getElementById('btn-snap-tan');
  if (btnSnapTan) {
    const isTan = !m.cartMode && state.showLine && !m.isVertical && m.lineStatus === 'tangent';
    btnSnapTan.classList.toggle('active', isTan);
    btnSnapTan.setAttribute('aria-pressed', String(isTan));
  }

  const h0Warn = document.getElementById('warn-h0-angles');
  const showH0Warn = !m.cartMode && state.compareAngles && state.h0 > 0.05 && !m.isVertical;
  h0Warn.classList.toggle('show', showH0Warn);
  h0Warn.textContent = showH0Warn ? txt.h0AngleWarn : '';

  // Physics Hero Card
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
  document.getElementById('val-speed-phi').textContent = `${fmtSig(m.cur.speed)} m s⁻¹ (${Math.round(m.cur.phiDeg)}°) | −${EARTH_G} m s⁻²`;

  document.getElementById('lbl-energy-title').textContent =
    state.lang === 'zh'
      ? `🔵 物理 · 機械能分佈（質量 m = ${m.mass} kg）`
      : `🔵 Physics · Mechanical Energy (m = ${m.mass} kg)`;
  const eTot = Math.max(1e-6, m.cur.totalE);
  document.getElementById('bar-ke').style.width = `${Math.min(100, (m.cur.ke / eTot) * 100).toFixed(1)}%`;
  document.getElementById('bar-pe').style.width = `${Math.min(100, (m.cur.pe / eTot) * 100).toFixed(1)}%`;
  document.getElementById('val-ke').textContent = `${fmtSig(m.cur.ke)} J`;
  document.getElementById('val-pe').textContent = `${fmtSig(m.cur.pe)} J`;

  // 2025 DSE Q.2 Cannon Cart HUD Box
  const cartBox = document.getElementById('cart-box');
  cartBox.classList.toggle('show', Boolean(m.cartMode));
  if (m.cartMode && m.cart) {
    const eqTxt = state.lang === 'zh'
      ? `⚖️ 並排高台仰角：u = ${fmtSig(m.u)} m s⁻¹ · θ = ${fmtSig(m.theta)}°  |  ✨ 每 0.25s 水平等距 Δx = ${fmtSig(m.vx0 * 0.25)} m`
      : `⚖️ Parallel Oblique: u = ${fmtSig(m.u)} m s⁻¹ · θ = ${fmtSig(m.theta)}°  |  ✨ 0.25s strobe Δx = ${fmtSig(m.vx0 * 0.25)} m`;
    document.getElementById('val-cart-equiv').textContent = eqTxt;
    document.getElementById('val-cart-sync').textContent =
      state.lang === 'zh'
        ? `小珠 sx = ${fmtSig(m.cur.x)} m ｜ 飛車 P s_P = ${fmtSig(m.cart.x)} m ｜ Δx = ${fmtSig(m.cart.dxCur)} m`
        : `Bead sx = ${fmtSig(m.cur.x)} m | Cart P = ${fmtSig(m.cart.x)} m | Δx = ${fmtSig(m.cart.dxCur)} m`;

    const cStatus = document.getElementById('val-cart-status');
    if (Math.abs(m.cart.accel) < 0.1) {
      cStatus.className = 'delta-badge ok';
      cStatus.textContent = txt.cart.statusEqual;
    } else if (m.cart.accel > 0.1) {
      cStatus.className = 'delta-badge bad';
      cStatus.textContent = txt.cart.statusBehind;
    } else {
      cStatus.className = 'delta-badge graze';
      cStatus.textContent = txt.cart.statusBeyond;
    }

    const partCRes =
      Math.abs(m.cart.dxEnd) < 1e-3
        ? state.lang === 'zh'
          ? '相等 ⇒ 落回 P 正上方'
          : 'Equal ⇒ Right above P'
        : m.cart.dxEnd < 0
          ? state.lang === 'zh'
            ? '小珠落於 P 後方'
            : 'Bead falls behind P'
          : state.lang === 'zh'
            ? '小珠落於 P 前方'
            : 'Bead lands beyond P';

    document.getElementById('val-cart-abc').innerHTML =
      state.lang === 'zh'
        ? `<b>(a)</b> 返原高時間 t = 2uy/g = <b>${fmtSig(m.tFlight)} s</b>（2 分）<br>` +
          `<b>(b)</b> 最高點 vy = 0，KE = ½m(vx)² = <b>${fmtSig(m.cart.kePeak)} J</b>（2 分）<br>` +
          `<b>(c)</b> 總水平位移：珠 ${fmtSig(m.range)} m vs 車 ${fmtSig(m.cart.endX)} m（<b>${partCRes}</b>，2 分）`
        : `<b>(a)</b> Return time t = 2uy/g = <b>${fmtSig(m.tFlight)} s</b> (2 marks)<br>` +
          `<b>(b)</b> Peak KE = ½m(vx)² = <b>${fmtSig(m.cart.kePeak)} J</b> (2 marks)<br>` +
          `<b>(c)</b> Total Δsx: Bead ${fmtSig(m.range)} m vs Cart ${fmtSig(m.cart.endX)} m (<b>${partCRes}</b>, 2 marks)`;
  }

  // Mobile / Compact-Height single-card visibility & labels
  document.getElementById('mtab-physics').textContent = m.summaryMode
    ? (state.lang === 'zh' ? '🔭 總覽卡片' : '🔭 Summary')
    : (state.lang === 'zh' ? '⚡ 物理讀數' : '⚡ Physics');
  document.getElementById('mtab-physics').style.display = isMathsOnly ? 'none' : '';
  if (isMathsOnly && state.mobHudTab === 'physics') state.mobHudTab = 'maths';
  document.getElementById('mtab-maths').style.display = m.summaryMode ? 'none' : '';
  document.getElementById('mtab-maths').textContent = state.lang === 'zh' ? '📐 判別式 Δ' : '📐 Maths Δ';
  document.getElementById('mtab-hide').textContent = state.lang === 'zh' ? '收起面板' : 'Hide HUD';

  const tStripEl = document.getElementById('toggle-strip');
  tStripEl.parentElement.style.display = tStripEl.children.length === 0 ? 'none' : '';
  document.getElementById('cam-strip').style.display = '';
  document.getElementById('card-physics').classList.toggle('mob-hide', state.mobHudTab !== 'physics');
  document.getElementById('card-maths').classList.toggle('mob-hide', state.mobHudTab !== 'maths');
  document.getElementById('summary-panel').classList.toggle('mob-hide', state.mobHudTab === 'hide');
  document.querySelectorAll('.mob-tab[data-mtab]').forEach((b) => {
    const active = b.dataset.mtab === state.mobHudTab;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });

  const wImpact = document.getElementById('warn-wall-impact');
  wImpact.classList.toggle('show', m.atWallImpact);
  wImpact.textContent = m.atWallImpact ? txt.wallImpactNote : '';

  applyHudCardPosition('maths');
  applyHudCardPosition('physics');

  const mcBadge = document.getElementById('moon-compare-badge');
  if (!m.cartMode && state.compareMoon) {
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

  if (m.summaryMode) {
    document.getElementById('sl-sum-phase').value = state.summaryPhase;
    document.getElementById('sl-sum-g').value = state.summaryFarG;
    syncSummarySlidersReadout();
    const farCard = document.querySelector('#summary-cards .sum-card:last-child');
    if (farCard) {
      const ratio = EARTH_G / Math.max(1.62, m.summaryFarG);
      const isZh = state.lang === 'zh';
      farCard.querySelector('.sum-k').textContent = `${fmtSig(m.summaryFarRange)} m`;
      farCard.querySelector('.sum-d').textContent = isZh
        ? `g=${m.summaryFarG.toFixed(2)} · ${fmtSig(ratio)}× 射程`
        : `g=${m.summaryFarG.toFixed(2)} · ${fmtSig(ratio)}× range`;
    }
    document.querySelectorAll('#summary-cards .sum-card').forEach((card) => {
      card.classList.toggle('is-active', card.dataset.focus === tier);
    });
  }
}

// 2D Pin De-Collision & Card-Rect Avoidance
function layoutPinsDeCollided(pinsProjected) {
  const stageRect = stageWrap.getBoundingClientRect();
  const isCompactStage = stageRect.width <= 640 || stageRect.height < 250;
  const tabsEl = document.getElementById('mob-hud-tabs');
  const tabsVisible = tabsEl && getComputedStyle(tabsEl).display !== 'none';
  const baseMinY = isCompactStage && tabsVisible
    ? Math.max(20, tabsEl.getBoundingClientRect().bottom - stageRect.top + 8)
    : 14;

  const hudRects = [
    document.getElementById('hud-card-toggles'),
    document.getElementById('card-maths'),
    document.getElementById('card-physics'),
    document.getElementById('pin-drawer'),
  ]
    .filter((el) => el && getComputedStyle(el).display !== 'none')
    .map((el) => {
      const r = el.getBoundingClientRect();
      return {
        left: r.left - stageRect.left - 8,
        right: r.right - stageRect.left + 8,
        top: r.top - stageRect.top - 8,
        bottom: r.bottom - stageRect.top + 8,
      };
    });

  const pushOutOfHudRects = (it) => {
    for (let k = 0; k < hudRects.length; k++) {
      const hr = hudRects[k];
      if (it.x + it.hw > hr.left && it.x - it.hw < hr.right && it.y + it.hh > hr.top && it.y - it.hh < hr.bottom) {
        const candidates = [
          { x: hr.left - it.hw, y: it.y },
          { x: it.x, y: hr.bottom + it.hh },
          { x: it.x, y: hr.top - it.hh },
          { x: hr.right + it.hw, y: it.y },
        ].filter((c) => c.x >= it.minX && c.x <= it.maxX && c.y >= it.minY && c.y <= it.maxY);
        if (candidates.length) {
          candidates.sort(
            (a, b) =>
              Math.hypot(a.x - it.x, a.y - it.y) - Math.hypot(b.x - it.x, b.y - it.y)
          );
          it.x = candidates[0].x;
          it.y = candidates[0].y;
        }
      }
    }
    it.x = Math.max(it.minX, Math.min(it.maxX, it.x));
    it.y = Math.max(it.minY, Math.min(it.maxY, it.y));
  };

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
    const item = {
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
    };
    pushOutOfHudRects(item);
    visibleItems.push(item);
  });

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
          pushOutOfHudRects(a);
          pushOutOfHudRects(b);
        }
      }
    }
  }

  const maxVisiblePins = isCompactStage ? 2 : visibleItems.length;
  const placed = [];
  visibleItems.forEach((it) => {
    const overlapsCard = hudRects.some(
      (hr) => it.x + it.hw - 4 > hr.left && it.x - it.hw + 4 < hr.right && it.y + it.hh - 4 > hr.top && it.y - it.hh + 4 < hr.bottom
    );
    const overlapsExisting = placed.some(
      (p) => Math.abs(p.x - it.x) < p.hw + it.hw - 3 && Math.abs(p.y - it.y) < p.hh + it.hh - 3
    );
    if (overlapsCard || (overlapsExisting && it.maxY - it.minY < 75) || placed.length >= maxVisiblePins) {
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
  const { metrics, pinsProjected, camSettled, debug } = scene3d.render(state, EXAM_PINS, instantCam);
  updateHUD(metrics, debug);
  pinsLayer.style.display = state.showPins && !metrics.summaryMode ? 'block' : 'none';
  layoutPinsDeCollided(pinsProjected);
  lastCamSettled = Boolean(camSettled);
  needsRender = false;
}

// Event Wiring
document.querySelectorAll('.mob-tab[data-mtab]').forEach((b) => {
  b.onclick = () => {
    state.mobHudTab = b.dataset.mtab;
    markDirty();
    stepFrame(false);
  };
});

let savedFusionPreset = null;

['physics', 'maths', 'fusion'].forEach((lens) => {
  document.getElementById(`btn-lens-${lens}`).onclick = () => {
    const prevLens = state.lens;
    if (prevLens === 'fusion' && lens !== 'fusion') {
      savedFusionPreset = state.preset;
    }
    state.lens = lens;
    if (lens === 'maths') {
      state.mobHudTab = 'maths';
      state.showMathCard = true;
      if (state.preset !== 'lineTan') {
        applyPreset('lineTan');
      } else {
        state.showLine = true;
        state.wall = false;
        state.compareAngles = false;
        state.compareMoon = false;
        state.dropSphere = false;
        state.cartMode = false;
        state.summaryMode = false;
      }
      syncSlidersDOM();
    } else if (lens === 'physics') {
      state.mobHudTab = 'physics';
      state.showPhyCard = true;
      if (state.preset === 'lineTan') {
        applyPreset('horiz');
      } else if (state.showLine) {
        state.showLine = false;
        syncSlidersDOM();
      }
    } else if (lens === 'fusion') {
      if (savedFusionPreset && savedFusionPreset !== state.preset) {
        applyPreset(savedFusionPreset);
      }
      savedFusionPreset = null;
    }
    document.querySelectorAll('.lens-btn').forEach((b) => {
      const act = b.dataset.lens === lens;
      b.classList.toggle('active', act);
      b.setAttribute('aria-pressed', String(act));
    });
    buildStaticControls();
    markDirty();
    stepFrame(true);
  };
});

document.getElementById('btn-lang').onclick = () => {
  state.lang = state.lang === 'zh' ? 'en' : 'zh';
  buildStaticControls();
  syncSlidersDOM();
  stepFrame(false);
};

document.getElementById('pin-d-close').onclick = () => openPin(null);

// HUD Card Show / Hide & Free Drag-and-Drop
function initDraggableHudCard(cardEl, key) {
  const titleEl = cardEl?.querySelector('.hud-title');
  if (!cardEl || !titleEl) return;
  let drag = null;

  titleEl.addEventListener('pointerdown', (e) => {
    if (isCompactViewport() || e.button !== 0 || e.target.closest('button')) return;
    e.stopPropagation();
    e.preventDefault();
    const stRect = stageWrap.getBoundingClientRect();
    const cRect = cardEl.getBoundingClientRect();
    const startX = cRect.left - stRect.left;
    const startY = cRect.top - stRect.top;
    drag = { id: e.pointerId, px: e.clientX, py: e.clientY, startX, startY };
    cardEl.classList.add('is-dragging');
    cardEl.style.zIndex = String(++topHudZ);
    state.hudPos[key] = { x: startX, y: startY };
    applyHudCardPosition(key);
    try { titleEl.setPointerCapture(e.pointerId); } catch (_) {}
  });

  titleEl.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopPropagation();
    state.hudPos[key] = {
      x: drag.startX + (e.clientX - drag.px),
      y: drag.startY + (e.clientY - drag.py),
    };
    applyHudCardPosition(key);
    markDirty();
    if (!state.playing) stepFrame(false);
  });

  const endDrag = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopPropagation();
    cardEl.classList.remove('is-dragging');
    try { titleEl.releasePointerCapture(e.pointerId); } catch (_) {}
    drag = null;
    markDirty();
    stepFrame(false);
  };
  titleEl.addEventListener('pointerup', endDrag);
  titleEl.addEventListener('pointercancel', endDrag);

  titleEl.addEventListener('dblclick', (e) => {
    if (isCompactViewport() || e.target.closest('button')) return;
    state.hudPos[key] = null;
    applyHudCardPosition(key);
    markDirty();
    stepFrame(false);
  });
}

initDraggableHudCard(document.getElementById('card-physics'), 'physics');
initDraggableHudCard(document.getElementById('card-maths'), 'maths');

document.getElementById('btn-hide-physics').onclick = () => {
  state.showPhyCard = false;
  markDirty();
  stepFrame(false);
};
document.getElementById('btn-hide-maths').onclick = () => {
  state.showMathCard = false;
  markDirty();
  stepFrame(false);
};
document.getElementById('btn-toggle-phy').onclick = () => {
  state.showPhyCard = !state.showPhyCard;
  markDirty();
  stepFrame(false);
};
document.getElementById('btn-toggle-math').onclick = () => {
  state.showMathCard = !state.showMathCard;
  markDirty();
  stepFrame(false);
};
document.getElementById('btn-reset-hud-pos').onclick = () => {
  state.hudPos.physics = null;
  state.hudPos.maths = null;
  applyHudCardPosition('maths');
  applyHudCardPosition('physics');
  markDirty();
  stepFrame(false);
};

function syncSummaryCollapseDOM() {
  const txt = I18N[state.lang];
  const sumPanel = document.getElementById('summary-panel');
  const colBtn = document.getElementById('btn-sum-collapse');
  sumPanel.classList.toggle('is-collapsed', Boolean(state.summaryCollapsed));
  colBtn.textContent = state.summaryCollapsed ? '▾' : '▴';
  colBtn.setAttribute('aria-expanded', String(!state.summaryCollapsed));
  colBtn.title = state.summaryCollapsed ? txt.summary.expandTip : txt.summary.collapseTip;
  colBtn.setAttribute('aria-label', colBtn.title);
}

document.getElementById('btn-sum-collapse').onclick = () => {
  state.summaryCollapsed = !state.summaryCollapsed;
  syncSummaryCollapseDOM();
};

['auto', 'near', 'mid', 'far'].forEach((fk) => {
  document.getElementById(`btn-sum-${fk}`).onclick = () => {
    state.summaryFocus = fk;
    state.view = '3d';
    scene3d.setCameraView('3d');
    if (fk === 'auto') {
      state.summaryPhase = 0;
      state.playing = true;
    } else if (fk === 'near') {
      state.summaryPhase = 0.0;
    } else if (fk === 'mid') {
      state.summaryPhase = 0.54;
    } else if (fk === 'far') {
      state.summaryPhase = 1.0;
    }
    syncSlidersDOM();
    buildStaticControls();
    stepFrame(false);
  };
});

document.getElementById('sl-sum-phase').oninput = (e) => {
  state.summaryPhase = Number(e.target.value);
  state.summaryFocus = 'manual';
  state.view = '3d';
  scene3d.setCameraView('3d');
  syncSlidersDOM();
  ['auto', 'near', 'mid', 'far'].forEach((fk) => {
    const b = document.getElementById(`btn-sum-${fk}`);
    b.classList.remove('active');
    b.setAttribute('aria-pressed', 'false');
  });
  markDirty();
  stepFrame(true);
};

document.getElementById('sl-sum-g').oninput = (e) => {
  state.summaryFarG = Number(e.target.value);
  syncSlidersDOM();
  markDirty();
  stepFrame(true);
};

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
  openPin(null);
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
    } else if (state.activePinId) {
      openPin(null);
    }
  }
});

['u', 'theta', 'h0', 'wallX', 'wallH', 'lineM', 'lineD', 'cartVx', 'cartVy'].forEach((k) => {
  document.getElementById(`sl-${k}`).oninput = (e) => {
    state[k] = Number(e.target.value);
    syncSlidersDOM();
    if ((k === 'wallX' || k === 'wallH') && state.summaryMode && state.view === 'landing') {
      buildStaticControls();
    }
    markDirty();
    stepFrame(false);
  };
});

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
    if (patch.summaryFocus && patch.summaryPhase === undefined) {
      if (patch.summaryFocus === 'near') state.summaryPhase = 0.0;
      else if (patch.summaryFocus === 'midOblique') state.summaryPhase = 0.38;
      else if (patch.summaryFocus === 'mid') state.summaryPhase = 0.54;
      else if (patch.summaryFocus === 'far') state.summaryPhase = 1.0;
    }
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
  getSceneDebug: () => scene3d.getSceneDebug(),
  getPinRects: () =>
    Object.entries(pinEls)
      .filter(([, el]) => el.style.display !== 'none')
      .map(([id, el]) => {
        const r = el.getBoundingClientRect();
        return { id, left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }),
  renderNow: () => stepFrame(true),
  resetHudPositions: () => {
    state.hudPos.physics = null;
    state.hudPos.maths = null;
    applyHudCardPosition('maths');
    applyHudCardPosition('physics');
    stepFrame(true);
  },
};

// Non-Blocking Boot & Idle-Friendly Loop
const prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
applyPreset('horiz', 0.61);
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
      const baseSpd = state.summaryMode ? 1.0 : state.compareMoon ? 2.2 : 1.0;
      const spd = baseSpd * state.speedMult;
      state.t += dt * spd;
      if (state.t >= m.tAnimMax + 0.65) state.t = 0;
      if (state.summaryMode && state.summaryFocus === 'auto') {
        state.summaryPhase = (state.summaryPhase + dt * 0.0625 * (state.speedMult / 0.25)) % 1.0;
      }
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
