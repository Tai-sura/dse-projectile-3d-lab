import * as THREE from 'three';
import { EARTH_G, MOON_G, fmtSig } from './labData.js';
import { createEarthGroup, createMoonGroup } from './planetModels.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => clamp(v, 0, 1);

const Z_CART_SPLIT = 0.42;
const Z_OBLIQUE = -0.42;

class ExactProjectileCurve extends THREE.Curve {
  constructor(vx0, vy0, h0, g, tSpan, z = 0, scale = 1, yOffset = 0) {
    super();
    this.vx0 = vx0;
    this.vy0 = vy0;
    this.h0 = h0;
    this.g = g;
    this.tSpan = Math.max(0.05, tSpan);
    this.z = z;
    this.scale = scale;
    this.yOffset = yOffset;
  }

  getPoint(u, target = new THREE.Vector3()) {
    const t = clamp01(u) * this.tSpan;
    const x = this.vx0 * t * this.scale;
    const y = Math.max(0, this.h0 + this.vy0 * t - 0.5 * this.g * t * t) * this.scale + this.yOffset;
    return target.set(x, y, this.z);
  }
}

export function computeMetrics(params) {
  const {
    u,
    theta,
    h0,
    wall,
    wallX,
    wallH,
    compareMoon,
    showLine,
    lineM = 0.28,
    lineD = 4.0,
    cartMode = false,
    cartVx = 2.0,
    cartVy = 5.0,
    cartAccel = 0,
    summaryMode = false,
    summaryFarG = MOON_G,
    t,
  } = params;
  const g = EARTH_G; // Unified HKDSE Earth gravity = 9.81 m s^-2
  const isVertical = !cartMode && Math.abs(theta - 90) < 0.05;

  let effU = u;
  let effTheta = theta;
  let effH0 = h0;
  let vx0, vy0, a, b, c, h, k, tPeak, tFlight, range;
  let yAtWall = null;
  let delta = null;
  let wallRoot1 = null;
  let wallRoot2 = null;
  let lineStatus = 'none';
  let deltaLine = null;
  let tangentD = null;
  let lineIntersections = [];
  let wallStatus = 'none';
  let clearedWall = !wall;
  let hitWall = false;
  let hitWallAtWall = false;
  let tStop = 0;
  let stopX = 0;
  let cartInfo = null;
  const mass = cartMode ? 0.01 : 1.0;

  if (cartMode) {
    vx0 = Math.max(0.2, cartVx);
    vy0 = Math.max(0.5, cartVy);
    effU = Math.hypot(vx0, vy0);
    effTheta = (Math.atan2(vy0, vx0) * 180) / Math.PI;
    effH0 = 0;

    a = -g / (2 * vx0 * vx0);
    b = vy0 / vx0;
    c = 0;
    h = -b / (2 * a);
    k = (vy0 * vy0) / (2 * g);
    tPeak = vy0 / g;
    tFlight = (2 * vy0) / g;
    range = vx0 * tFlight;
    tStop = tFlight;
    stopX = range;
  } else if (isVertical) {
    vx0 = 0;
    vy0 = u;
    a = null;
    b = null;
    c = h0;
    h = 0;
    k = h0 + (u * u) / (2 * g);
    tPeak = u / g;
    tFlight = (u + Math.sqrt(u * u + 2 * g * h0)) / g;
    range = 0;
    tStop = tFlight;
    stopX = 0;
    if (wall) {
      wallStatus = 'vertical_never_reaches';
      clearedWall = true;
    }
  } else {
    const rad = (theta * Math.PI) / 180;
    vx0 = Math.max(1e-4, u * Math.cos(rad));
    vy0 = u * Math.sin(rad);

    a = -g / (2 * vx0 * vx0);
    b = Math.tan(rad);
    c = h0;
    h = -b / (2 * a);
    k = a * h * h + b * h + c;

    tPeak = Math.max(0, vy0 / g);
    const discFlight = Math.max(0, vy0 * vy0 + 2 * g * h0);
    tFlight = (vy0 + Math.sqrt(discFlight)) / g;
    range = vx0 * tFlight;

    // Simultaneous straight line y = lineM * x + lineD (discriminant Δ_ℓ)
    if (showLine) {
      const BL = b - lineM;
      const CL = c - lineD;
      deltaLine = BL * BL - 4 * a * CL;
      tangentD = c - (BL * BL) / (4 * a);
      if (Math.abs(deltaLine) <= 1e-4) {
        deltaLine = 0;
        lineStatus = 'tangent';
        const xT = -BL / (2 * a);
        lineIntersections = [{ x: xT, y: lineM * xT + lineD }];
      } else if (Math.abs(deltaLine) <= 0.015) {
        lineStatus = 'near_tangent';
        const xT = -BL / (2 * a);
        lineIntersections = [{ x: xT, y: lineM * xT + lineD }];
      } else if (deltaLine > 0.015) {
        lineStatus = 'two_points';
        const sqL = Math.sqrt(deltaLine);
        const xL1 = (-BL + sqL) / (2 * a);
        const xL2 = (-BL - sqL) / (2 * a);
        lineIntersections = [
          { x: xL1, y: lineM * xL1 + lineD },
          { x: xL2, y: lineM * xL2 + lineD },
        ];
      } else {
        lineStatus = 'no_inter';
        lineIntersections = [];
      }
    }

    tStop = tFlight;
    stopX = range;

    // Wall obstacle discriminant Δ_w & safe interval
    if (wall) {
      yAtWall = a * wallX * wallX + b * wallX + c;
      delta = b * b - 4 * a * (c - wallH);
      if (delta >= 0) {
        const sqW = Math.sqrt(delta);
        wallRoot1 = (-b + sqW) / (2 * a);
        wallRoot2 = (-b - sqW) / (2 * a);
      }
      const tWall = wallX / vx0;

      if (wallX <= range + 0.05) {
        if (Math.abs(yAtWall - wallH) <= 0.06) {
          wallStatus = 'grazing';
          clearedWall = true;
          hitWall = false;
        } else if (yAtWall > wallH + 0.06) {
          wallStatus = 'cleared';
          clearedWall = true;
          hitWall = false;
        } else if (delta < -1e-4) {
          wallStatus = 'hit_low_peak';
          clearedWall = false;
          hitWall = true;
          hitWallAtWall = true;
          tStop = tWall;
          stopX = wallX;
        } else {
          wallStatus = 'hit_wrong_dist';
          clearedWall = false;
          hitWall = true;
          hitWallAtWall = true;
          tStop = tWall;
          stopX = wallX;
        }
      } else {
        wallStatus = 'beyond_range';
        clearedWall = false;
        hitWall = false;
        hitWallAtWall = false;
        tStop = tFlight;
        stopX = range;
      }
    }
  }

  const tc = clamp(t, 0, Math.max(0.01, tStop));
  const cx = vx0 * tc;
  const cy = Math.max(0, effH0 + vy0 * tc - 0.5 * g * tc * tc);
  const vy = vy0 - g * tc;
  const speed = Math.hypot(vx0, vy);
  const phiDeg = isVertical ? (vy >= 0 ? 90 : -90) : (Math.atan2(vy, vx0) * 180) / Math.PI;

  const ke = 0.5 * mass * speed * speed;
  const pe = mass * g * cy;
  const totalE = 0.5 * mass * effU * effU + mass * g * effH0;

  if (cartMode) {
    const evalCart = (tt) => {
      if (cartAccel < -1e-4) {
        const tBrake = -vx0 / cartAccel;
        const tb = Math.min(tt, tBrake);
        return { x: vx0 * tb + 0.5 * cartAccel * tb * tb, vx: Math.max(0, vx0 + cartAccel * tb) };
      }
      return { x: vx0 * tt + 0.5 * cartAccel * tt * tt, vx: vx0 + cartAccel * tt };
    };
    const cartCur = evalCart(tc);
    const cartEnd = evalCart(tFlight);
    cartInfo = {
      vx0,
      vy0,
      accel: cartAccel,
      x: cartCur.x,
      vx: cartCur.vx,
      endX: cartEnd.x,
      dxCur: cx - cartCur.x,
      dxEnd: range - cartEnd.x,
      kePeak: 0.5 * mass * vx0 * vx0,
    };
  }

  // Moon comparison
  let moonRange = 0;
  let moonK = 0;
  let moonTFlight = 0;
  let moonX = 0;
  let moonY = effH0;
  let moonVy = vy0;
  let tMoon = 0;
  if (!cartMode && compareMoon && !isVertical) {
    moonTFlight = (vy0 + Math.sqrt(Math.max(0, vy0 * vy0 + 2 * MOON_G * effH0))) / MOON_G;
    moonRange = vx0 * moonTFlight;
    moonK = effH0 + (vy0 * vy0) / (2 * MOON_G);
    tMoon = clamp(t, 0, moonTFlight);
    moonX = vx0 * tMoon;
    moonY = Math.max(0, effH0 + vy0 * tMoon - 0.5 * MOON_G * tMoon * tMoon);
    moonVy = vy0 - MOON_G * tMoon;
  } else if (!cartMode && compareMoon && isVertical) {
    moonTFlight = (effU + Math.sqrt(effU * effU + 2 * MOON_G * effH0)) / MOON_G;
    moonK = effH0 + (effU * effU) / (2 * MOON_G);
    tMoon = clamp(t, 0, moonTFlight);
    moonX = 0;
    moonY = Math.max(0, effH0 + effU * tMoon - 0.5 * MOON_G * tMoon * tMoon);
    moonVy = effU - MOON_G * tMoon;
  }

  const farG = clamp(Number(summaryFarG ?? MOON_G), MOON_G, EARTH_G);
  const vSumFar = 18 * Math.SQRT1_2;
  const tSumFar = (2 * vSumFar) / farG;
  const summaryFarRange = vSumFar * tSumFar;
  const tAnimMax = summaryMode ? tSumFar : !cartMode && compareMoon ? Math.max(tStop, moonTFlight) : tStop;
  const moonSpeed = Math.hypot(vx0, moonVy);

  return {
    u: effU,
    theta: effTheta,
    h0: effH0,
    g,
    mass,
    isVertical,
    cartMode: Boolean(cartMode),
    summaryMode: Boolean(summaryMode),
    summaryFarG: farG,
    summaryFarRange,
    cart: cartInfo,
    vx0,
    vy0,
    a,
    b,
    c,
    h,
    k,
    tPeak,
    tFlight,
    tStop,
    tAnimMax,
    range,
    stopX,
    wall: !cartMode && wall,
    wallX,
    wallH,
    yAtWall,
    delta,
    wallRoot1,
    wallRoot2,
    lineStatus,
    deltaLine,
    tangentD,
    lineIntersections,
    wallStatus,
    clearedWall,
    hitWall,
    hitWallAtWall,
    atWallImpact: !cartMode && hitWallAtWall && tc >= tStop - 2e-3,
    moonRange,
    moonK,
    moonTFlight,
    moonCur: { t: tMoon, x: moonX, y: moonY, vx: vx0, vy: moonVy, speed: moonSpeed },
    cur: { t: tc, x: cx, y: cy, vx: vx0, vy, speed, phiDeg, ke, pe, totalE },
  };
}

function makeGlowTex(inner, mid) {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d');
  const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, mid);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSpriteLabel(text, color = '#ffe59e', scaleW = 5.2, fontSize = 28, bgPill = false) {
  const c = document.createElement('canvas');
  c.width = 720;
  c.height = 168;
  const ctx = c.getContext('2d');
  ctx.scale(2, 2);
  ctx.font = `700 ${fontSize}px "Noto Sans HK", "PingFang HK", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  if (bgPill) {
    const m = ctx.measureText(text);
    const pw = Math.min(340, m.width + 26);
    const ph = fontSize + 14;
    ctx.fillStyle = 'rgba(4, 7, 17, 0.84)';
    ctx.beginPath();
    ctx.roundRect(180 - pw * 0.5, 42 - ph * 0.5, pw, ph, 10);
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
  ctx.shadowColor = bgPill ? 'rgba(0,0,0,0.9)' : color;
  ctx.shadowBlur = bgPill ? 4 : 10;
  ctx.fillStyle = color;
  ctx.fillText(text, 180, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scaleW, scaleW * 0.233, 1);
  return sp;
}

export function createLabScene3D(canvasEl, { onInteract } = {}) {
  const preserveBuf = new URLSearchParams(window.location.search).has('capture');
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: preserveBuf,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040711');
  scene.fog = new THREE.FogExp2('#040711', 0.0022);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.05, 1200);

  const camState = {
    view: '3d',
    yaw: 0.03,
    pitch: 0.17,
    dist: 42,
    target: new THREE.Vector3(20, 9.5, 0),
    curPos: new THREE.Vector3(21.2, 16.6, 42),
    curLook: new THREE.Vector3(20, 9.5, 0),
  };

  // Ambient Stars
  const goldBokeh = makeGlowTex('rgba(255,220,145,0.85)', 'rgba(245,175,55,0.18)');
  const cyanBokeh = makeGlowTex('rgba(140,215,255,0.75)', 'rgba(56,189,248,0.14)');
  const stars = new THREE.Group();
  for (let i = 0; i < 120; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: i % 3 === 0 ? cyanBokeh : goldBokeh,
        transparent: true,
        opacity: 0.24 + (i % 4) * 0.07,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sp.position.set((((i * 271) % 1000) / 1000 - 0.15) * 280, (((i * 499) % 1000) / 1000 - 0.05) * 110, (((i * 733) % 1000) / 1000 - 0.5) * 140 - 20);
    const sc = 0.8 + (i % 5) * 0.45;
    sp.scale.set(sc, sc, 1);
    stars.add(sp);
  }
  scene.add(stars);

  // Floor Grid + Fine 0.5 m Micro Grid
  const grid = new THREE.GridHelper(320, 32, 0x38bdf8, 0x132744);
  grid.position.set(110, -0.02, 0);
  grid.material.transparent = true;
  grid.material.opacity = 0.30;
  scene.add(grid);

  const fineGrid = new THREE.GridHelper(14, 28, 0x38bdf8, 0x132744);
  fineGrid.position.set(3.5, -0.015, 0);
  fineGrid.material.transparent = true;
  fineGrid.material.opacity = 0.30;
  scene.add(fineGrid);

  const axesGroup = new THREE.Group();
  scene.add(axesGroup);
  const axisBlueMat = new THREE.MeshBasicMaterial({ color: '#60b8ff' });
  const axisTickMat = new THREE.MeshBasicMaterial({ color: '#3b82f6', transparent: true, opacity: 0.72 });

  const disposeGroupChildren = (grp, keepMats = new Set()) => {
    while (grp.children.length > 0) {
      const ch = grp.children[0];
      grp.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (ch.material.map && !keepMats.has(ch.material)) ch.material.map.dispose();
        if (!keepMats.has(ch.material)) ch.material.dispose();
      }
    }
  };
  const sharedAxisMats = new Set([axisBlueMat, axisTickMat]);

  const addSeg = (parent, p0, p1, r, mat) => {
    const d = new THREE.Vector3().subVectors(p1, p0);
    const len = d.length();
    if (len < 1e-4) return null;
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 8), mat);
    m.position.copy(p0).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
    parent.add(m);
    return m;
  };

  let builtAxisTier = '';
  function buildAxes(scaleTier) {
    if (builtAxisTier === scaleTier) return;
    builtAxisTier = scaleTier;
    disposeGroupChildren(axesGroup, sharedAxisMats);

    const isNear = scaleTier === 'near';
    const isFar = scaleTier === 'far';
    const maxX = isNear ? 6.5 : isFar ? 235 : 105;
    const maxY = isNear ? 3.0 : isFar ? 72 : 42;
    const stepX = isNear ? 0.5 : isFar ? 25 : 10;
    const stepY = isNear ? 0.5 : isFar ? 15 : 5;
    const rMain = isNear ? 0.014 : isFar ? 0.20 : 0.11;
    const lblW = isNear ? 0.58 : isFar ? 9.5 : 5.2;
    const tickHalf = isNear ? 0.05 : 0.45;
    const negSpanX = isNear ? -0.45 : -4;
    const negSpanY = isNear ? -0.45 : -1;

    addSeg(axesGroup, new THREE.Vector3(negSpanX, 0, 0), new THREE.Vector3(maxX, 0, 0), rMain, axisBlueMat);
    addSeg(axesGroup, new THREE.Vector3(0, negSpanY, 0), new THREE.Vector3(0, maxY, 0), rMain, axisBlueMat);

    const xCone = new THREE.Mesh(new THREE.ConeGeometry(rMain * 3.2, rMain * 9.0, 12), axisBlueMat);
    xCone.position.set(maxX + rMain * 4.5, 0, 0);
    xCone.rotation.z = -Math.PI * 0.5;
    axesGroup.add(xCone);
    const xTitle = makeSpriteLabel('x / m', '#93c5fd', lblW * 1.15, 30);
    xTitle.position.set(maxX + lblW * 0.55, isNear ? 0.16 : 1.4, 0);
    axesGroup.add(xTitle);

    const yCone = new THREE.Mesh(new THREE.ConeGeometry(rMain * 3.2, rMain * 9.0, 12), axisBlueMat);
    yCone.position.set(0, maxY + rMain * 4.5, 0);
    axesGroup.add(yCone);
    const yTitle = makeSpriteLabel('y / m', '#93c5fd', lblW * 1.15, 30);
    yTitle.position.set(0, maxY + lblW * 0.42, 0);
    axesGroup.add(yTitle);

    const endX = isNear ? maxX - 0.3 : maxX - 5;
    for (let x = stepX; x <= endX + 1e-4; x += stepX) {
      addSeg(axesGroup, new THREE.Vector3(x, -tickHalf, 0), new THREE.Vector3(x, tickHalf, 0), rMain * 0.55, axisTickMat);
      const lbl = makeSpriteLabel(isNear ? x.toFixed(1) : `${Math.round(x)}`, '#8ac2ff', lblW * 0.78, 26);
      lbl.position.set(x, isNear ? -0.18 : isFar ? -2.4 : -1.35, 0);
      axesGroup.add(lbl);
    }
    const endY = isNear ? maxY - 0.3 : maxY - 5;
    for (let y = stepY; y <= endY + 1e-4; y += stepY) {
      addSeg(axesGroup, new THREE.Vector3(-tickHalf, y, 0), new THREE.Vector3(tickHalf, y, 0), rMain * 0.55, axisTickMat);
      const lbl = makeSpriteLabel(isNear ? y.toFixed(1) : `${Math.round(y)}`, '#8ac2ff', lblW * 0.78, 26);
      lbl.position.set(isNear ? -0.28 : isFar ? -4.2 : -2.1, y, 0);
      axesGroup.add(lbl);
    }
  }

  // Layers
  const mathsGroup = new THREE.Group();
  const physicsGroup = new THREE.Group();
  scene.add(mathsGroup);
  scene.add(physicsGroup);

  const MAX_SEG = 120;
  const trajCoreMat = new THREE.MeshBasicMaterial({ color: '#ffd978' });
  const trajHaloMat = new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
  let trajCoreMesh = null;
  let trajHaloMesh = null;
  let ghostTrailMesh = null;

  const compGroup = new THREE.Group();
  scene.add(compGroup);

  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.65, 24, 24), new THREE.MeshBasicMaterial({ color: '#fff4cf' }));
  scene.add(ballMesh);
  const ballHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: goldBokeh, color: '#fbbf24', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ballHalo.scale.set(3.8, 3.8, 1);
  scene.add(ballHalo);

  const cliffMesh = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 1, 3.2),
    new THREE.MeshBasicMaterial({ color: '#1e3a5f', transparent: true, opacity: 0.55 })
  );
  scene.add(cliffMesh);
  const cliffWire = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(3.2, 1, 3.2)),
    new THREE.LineBasicMaterial({ color: '#60a5fa' })
  );
  scene.add(cliffWire);

  // Wall Discriminant Visuals (inside mathsGroup)
  const vertexMarker = new THREE.Mesh(new THREE.OctahedronGeometry(0.60, 0), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  mathsGroup.add(vertexMarker);
  const symLineMat = new THREE.LineDashedMaterial({ color: '#38bdf8', dashSize: 0.7, gapSize: 0.45, transparent: true, opacity: 0.72 });
  const symGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 20, 0)]);
  const symLine = new THREE.Line(symGeo, symLineMat);
  mathsGroup.add(symLine);

  // Reusable 3D Vector + θ Arc + Live Value Label Rig (Style A, Behavior A)
  const ARC_SEGS = 24;
  function makeDynamicVecLabel(color, borderCol) {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 64;
    const ctx = c.getContext('2d');
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false });
    const sp = new THREE.Sprite(mat);
    sp.renderOrder = 10;
    const state = { sp, lastTxt: '' };
    state.set = (txt, uS) => {
      sp.scale.set(uS * 2.5, uS * 0.625, 1);
      if (txt === state.lastTxt) return;
      state.lastTxt = txt;
      ctx.clearRect(0, 0, 256, 64);
      ctx.font = 'bold 26px "Segoe UI", "PingFang HK", "Noto Sans TC", sans-serif';
      const w = Math.min(238, Math.max(76, ctx.measureText(txt).width + 26));
      const h = 44;
      ctx.fillStyle = 'rgba(4, 7, 17, 0.86)';
      ctx.beginPath();
      ctx.roundRect(128 - w * 0.5, 32 - h * 0.5, w, h, 10);
      ctx.fill();
      ctx.strokeStyle = borderCol;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, 128, 33);
      tex.needsUpdate = true;
    };
    return state;
  }

  function createVectorRig() {
    const group = new THREE.Group();
    group.visible = false;
    const arrowVx = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 4, 0x38bdf8, 0.85, 0.48);
    const arrowVy = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 4, 0xf97316, 0.85, 0.48);
    const arrowVnet = new THREE.ArrowHelper(new THREE.Vector3(1, 1, 0), new THREE.Vector3(), 5, 0xfbbf24, 0.95, 0.55);
    const arrowG = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 3.2, 0xf43f5e, 0.8, 0.45);
    const arcPositions = new Float32Array((ARC_SEGS + 1) * 3);
    const arcGeo = new THREE.BufferGeometry();
    arcGeo.setAttribute('position', new THREE.BufferAttribute(arcPositions, 3));
    const arcLine = new THREE.Line(arcGeo, new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.92 }));
    arcLine.frustumCulled = false;

    const lblVx = makeDynamicVecLabel('#7dd3fc', 'rgba(56, 189, 248, 0.65)');
    const lblVy = makeDynamicVecLabel('#fdba74', 'rgba(249, 115, 22, 0.65)');
    const lblVnet = makeDynamicVecLabel('#fde68a', 'rgba(251, 191, 36, 0.7)');
    const lblTheta = makeDynamicVecLabel('#fef08a', 'rgba(253, 224, 71, 0.65)');
    const lblG = makeDynamicVecLabel('#fda4af', 'rgba(244, 63, 94, 0.65)');
    group.add(arrowVx, arrowVy, arrowVnet, arrowG, arcLine, lblVx.sp, lblVy.sp, lblVnet.sp, lblTheta.sp, lblG.sp);
    scene.add(group);
    const rig = { group, lblG, lastOriginZ: 0 };

    rig.update = function update(origin, vx, vy, gVal, opts) {
      const { vScale, gLen, headLen, headW, uS, minV } = opts;
      const showLabels = opts.showLabels !== false;
      rig.lastOriginZ = origin.z;
      group.visible = true;
      const speed = Math.hypot(vx, vy);
      const phiRad = Math.atan2(vy, vx);
      const phiDeg = (phiRad * 180) / Math.PI;
      const hasVx = Math.abs(vx) > minV;
      const hasVy = Math.abs(vy) > minV;
      const showAngle = hasVx && Math.abs(phiDeg) >= 2;
      const lenVx = Math.max(uS * 0.95, Math.abs(vx) * vScale);
      const lenVy = Math.max(uS * 0.9, Math.abs(vy) * vScale);
      const lenVnet = Math.max(uS * 1.15, speed * vScale);

      arrowVx.visible = hasVx;
      if (hasVx) {
        arrowVx.position.copy(origin);
        arrowVx.setDirection(new THREE.Vector3(vx >= 0 ? 1 : -1, 0, 0));
        arrowVx.setLength(lenVx, headLen, headW);
      }

      arrowVy.visible = hasVy;
      if (hasVy) {
        arrowVy.position.copy(origin);
        arrowVy.setDirection(new THREE.Vector3(0, vy >= 0 ? 1 : -1, 0));
        arrowVy.setLength(lenVy, headLen, headW);
      }

      arrowVnet.visible = showAngle;
      if (showAngle) {
        arrowVnet.position.copy(origin);
        arrowVnet.setDirection(new THREE.Vector3(vx, vy, 0).normalize());
        arrowVnet.setLength(lenVnet, headLen * 1.12, headW * 1.12);
      }

      arrowG.visible = true;
      arrowG.position.copy(origin);
      arrowG.setLength(gLen, headLen * 0.95, headW * 0.95);

      arcLine.visible = showAngle;
      const arcR = Math.max(uS * 0.85, Math.min(lenVx, lenVnet) * 0.48);
      if (showAngle) {
        for (let i = 0; i <= ARC_SEGS; i++) {
          const ang = (phiRad * i) / ARC_SEGS;
          arcPositions[i * 3] = origin.x + arcR * Math.cos(ang);
          arcPositions[i * 3 + 1] = origin.y + arcR * Math.sin(ang);
          arcPositions[i * 3 + 2] = origin.z + 0.02;
        }
        arcGeo.attributes.position.needsUpdate = true;
        arcGeo.computeBoundingSphere();
      }

      const shallowAngle = Math.abs(phiDeg) < 22;
      lblVx.sp.visible = showLabels && hasVx;
      if (lblVx.sp.visible) {
        const vxTxt = hasVy ? `vₓ = ${fmtSig(vx)}` : `vₓ = v = ${fmtSig(vx)}`;
        lblVx.set(vxTxt, uS);
        const yOff = hasVy ? (vy < 0 ? uS * (shallowAngle ? 0.68 : 0.46) : -uS * (shallowAngle ? 0.68 : 0.46)) : uS * 0.42;
        lblVx.sp.position.set(origin.x + lenVx + uS * 1.38, origin.y + yOff, origin.z + 0.04);
      }

      lblVy.sp.visible = showLabels && (hasVy || hasVx);
      if (hasVy && showLabels) {
        lblVy.set(`vᵧ = ${vy < 0 ? '−' : ''}${fmtSig(Math.abs(vy))}`, uS);
        const yVy = vy >= 0 ? Math.max(uS * 0.85, lenVy * 0.72) : -Math.max(uS * 0.85, lenVy * 0.72);
        lblVy.sp.position.set(origin.x - uS * 1.75, origin.y + yVy, origin.z + 0.04);
      } else if (hasVx && showLabels) {
        lblVy.set('vᵧ = 0', uS);
        lblVy.sp.position.set(origin.x, origin.y + uS * 0.92, origin.z + 0.04);
      }

      lblVnet.sp.visible = showLabels && showAngle;
      if (lblVnet.sp.visible) {
        lblVnet.set(`v = ${fmtSig(speed)}`, uS);
        const cx = Math.cos(phiRad);
        const sy = Math.sin(phiRad);
        const vySpread = shallowAngle ? (vy >= 0 ? Math.max(uS * 0.45, sy * (lenVnet + uS * 0.95)) : Math.min(-uS * 0.45, sy * (lenVnet + uS * 0.95))) : sy * (lenVnet + uS * 0.92);
        const vxDist = lenVnet + uS * (shallowAngle ? 1.85 : 1.2);
        lblVnet.sp.position.set(origin.x + cx * vxDist, origin.y + vySpread, origin.z + 0.04);
      }

      lblTheta.sp.visible = showLabels && showAngle;
      if (lblTheta.sp.visible) {
        lblTheta.set(`θ = ${Math.round(Math.abs(phiDeg))}°`, uS);
        if (shallowAngle) {
          lblTheta.sp.position.set(origin.x + uS * 1.15, origin.y + (phiRad >= 0 ? uS * 0.95 : -uS * 0.95), origin.z + 0.04);
        } else {
          const midAng = phiRad * 0.5;
          const tR = arcR + uS * 1.15;
          lblTheta.sp.position.set(origin.x + tR * Math.cos(midAng), origin.y + tR * Math.sin(midAng), origin.z + 0.04);
        }
      }

      lblG.sp.visible = showLabels;
      if (showLabels) {
        lblG.set(`g = ${gVal.toFixed(2)}`, uS);
        lblG.sp.position.set(origin.x, origin.y - gLen - uS * 0.68, origin.z + 0.04);
      }
    };

    rig.getLabels = function getLabels() {
      return {
        vx: lblVx.sp.visible ? lblVx.lastTxt : '',
        vy: lblVy.sp.visible ? lblVy.lastTxt : '',
        v: lblVnet.sp.visible ? lblVnet.lastTxt : '',
        theta: lblTheta.sp.visible ? lblTheta.lastTxt : '',
        g: lblG.sp.visible ? lblG.lastTxt : '',
      };
    };

    return rig;
  }

  const mainVecRig = createVectorRig();
  const auxVecRig = createVectorRig();
  const moonVecRig = createVectorRig();
  const dropVecRig = createVectorRig();

  // Wall + Landing Target
  const wallGroup = new THREE.Group();
  scene.add(wallGroup);
  const wallBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.85, 1, 5.0),
    new THREE.MeshBasicMaterial({ color: '#fb7185', transparent: true, opacity: 0.30 })
  );
  wallGroup.add(wallBox);
  const wallEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.85, 1, 5.0)),
    new THREE.LineBasicMaterial({ color: '#fb7185' })
  );
  wallGroup.add(wallEdges);
  const wallTargetRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.95, 0.10, 10, 32),
    new THREE.MeshBasicMaterial({ color: '#34d399' })
  );
  wallGroup.add(wallTargetRing);

  const landingRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.12, 10, 32),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  landingRing.rotation.x = Math.PI * 0.5;
  scene.add(landingRing);

  // Shared 1:1 Realistic Proportional Trolley + Launcher P Factory (mouth flush at y = 0)
  function createTrolleyAssembly() {
    const group = new THREE.Group();
    const chassis = new THREE.Mesh(
      new THREE.BoxGeometry(0.66, 0.20, 0.34),
      new THREE.MeshStandardMaterial({ color: '#2b4f82', emissive: '#0c2344', emissiveIntensity: 0.65, roughness: 0.35, metalness: 0.45 })
    );
    chassis.position.set(0, -0.30, 0);
    group.add(chassis);
    const chassisEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(0.666, 0.206, 0.346)),
      new THREE.LineBasicMaterial({ color: '#38bdf8' })
    );
    chassisEdges.position.copy(chassis.position);
    group.add(chassisEdges);

    const launcherBarrel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.056, 0.068, 0.20, 16),
      new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.3, metalness: 0.7 })
    );
    launcherBarrel.position.set(0, -0.10, 0);
    group.add(launcherBarrel);
    const ringMesh = new THREE.Mesh(
      new THREE.TorusGeometry(0.086, 0.011, 10, 24),
      new THREE.MeshBasicMaterial({ color: '#34d399' })
    );
    ringMesh.rotation.x = Math.PI * 0.5;
    ringMesh.position.set(0, 0, 0);
    group.add(ringMesh);
    const lbl = makeSpriteLabel('裝置 P', '#fde68a', 0.56, 24, true);
    lbl.position.set(0, -0.15, 0.24);
    group.add(lbl);

    const wheels = [];
    const wheelGeo = new THREE.CylinderGeometry(0.085, 0.085, 0.052, 20);
    const spokeGeoH = new THREE.BoxGeometry(0.145, 0.018, 0.056);
    const spokeGeoV = new THREE.BoxGeometry(0.018, 0.145, 0.057);
    const wheelMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5, metalness: 0.5 });
    const spokeMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
    [
      [-0.22, -0.415, 0.185],
      [0.22, -0.415, 0.185],
      [-0.22, -0.415, -0.185],
      [0.22, -0.415, -0.185],
    ].forEach(([wx, wy, wz]) => {
      const wg = new THREE.Group();
      const wMesh = new THREE.Mesh(wheelGeo, wheelMat);
      wMesh.rotation.x = Math.PI * 0.5;
      wg.add(wMesh);
      wg.add(new THREE.Mesh(spokeGeoH, spokeMat));
      wg.add(new THREE.Mesh(spokeGeoV, spokeMat));
      wg.position.set(wx, wy, wz);
      group.add(wg);
      wheels.push(wg);
    });

    return { group, wheels, pRing: ringMesh };
  }

  // --- 2025 DSE Q.2 Cannon Cart 1:1 Metre 3D Scene Group (y = 0 = Level of Projection) ---
  const cartGroup = new THREE.Group();
  cartGroup.visible = false;
  scene.add(cartGroup);

  // Level of Projection Dashed Horizontal Line (y = 0)
  const projLvlPts = [new THREE.Vector3(-0.5, 0, 0), new THREE.Vector3(6.2, 0, 0)];
  const projLvlLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(projLvlPts),
    new THREE.LineDashedMaterial({ color: '#60a5fa', dashSize: 0.12, gapSize: 0.07, transparent: true, opacity: 0.75 })
  );
  projLvlLine.computeLineDistances();
  cartGroup.add(projLvlLine);
  const projLbl = makeSpriteLabel('發射水平線 y=0 (P)', '#7dd3fc', 1.12, 22, true);
  projLbl.position.set(1.22, -0.14, 0.02);
  cartGroup.add(projLbl);

  // Moving Trolley Lane Group (shifted to z = +0.42 when comparing oblique, or z = 0 solo)
  const cartLaneGroup = new THREE.Group();
  cartLaneGroup.position.z = Z_CART_SPLIT;
  cartGroup.add(cartLaneGroup);

  const trackMesh = new THREE.Mesh(
    new THREE.BoxGeometry(6.8, 0.04, 0.44),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.55 })
  );
  trackMesh.position.set(2.8, -0.52, 0);
  cartLaneGroup.add(trackMesh);
  addSeg(cartLaneGroup, new THREE.Vector3(-0.6, -0.495, 0.19), new THREE.Vector3(6.2, -0.495, 0.19), 0.007, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  addSeg(cartLaneGroup, new THREE.Vector3(-0.6, -0.495, -0.19), new THREE.Vector3(6.2, -0.495, -0.19), 0.007, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  for (let xm = 0; xm <= 5.5; xm += 0.5) {
    addSeg(cartLaneGroup, new THREE.Vector3(xm, -0.49, -0.20), new THREE.Vector3(xm, -0.49, 0.20), 0.004, axisTickMat);
  }

  // 3D Trolley + Launcher P (shared 1:1 proportional assembly)
  const cartTrolley = createTrolleyAssembly();
  const trolleyObj = cartTrolley.group;
  const pRing = cartTrolley.pRing;
  const cartWheels = cartTrolley.wheels;
  cartLaneGroup.add(trolleyObj);

  // Dynamic Cart Curve & Plumb Line & Sync Displacement Bars
  let cartTrajGhost = null;
  let cartTrajLive = null;
  let obliqueTrajGhost = null;
  let obliqueTrajLive = null;
  let lastCartCurveKey = '';

  const cartBeadMesh = new THREE.Mesh(new THREE.SphereGeometry(0.058, 20, 20), new THREE.MeshBasicMaterial({ color: '#fff4cf' }));
  cartLaneGroup.add(cartBeadMesh);
  const cartBeadHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: goldBokeh, color: '#fbbf24', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  cartBeadHalo.scale.set(0.34, 0.34, 1);
  cartLaneGroup.add(cartBeadHalo);

  const plumbGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.015), new THREE.Vector3(0, 0.5, 0.015)]);
  const plumbMat = new THREE.LineDashedMaterial({ color: '#34d399', dashSize: 0.05, gapSize: 0.03 });
  const plumbLine = new THREE.Line(plumbGeo, plumbMat);
  cartLaneGroup.add(plumbLine);

  const syncBarsGroup = new THREE.Group();
  cartLaneGroup.add(syncBarsGroup);

  const cartLandRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.085, 0.011, 10, 24),
    new THREE.MeshBasicMaterial({ color: '#34d399' })
  );
  cartLandRing.rotation.x = Math.PI * 0.5;
  cartLaneGroup.add(cartLandRing);

  // Side-by-side Stationary Oblique Platform (z = Z_OBLIQUE = -0.42, level y = 0)
  const obliqueGroup = new THREE.Group();
  obliqueGroup.position.z = Z_OBLIQUE;
  cartGroup.add(obliqueGroup);

  const obPedestal = new THREE.Mesh(
    new THREE.BoxGeometry(0.38, 0.48, 0.28),
    new THREE.MeshStandardMaterial({ color: '#1a426e', emissive: '#0b223d', emissiveIntensity: 0.6, roughness: 0.38, metalness: 0.45 })
  );
  obPedestal.position.set(0, -0.26, 0);
  obliqueGroup.add(obPedestal);
  const obPedEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(0.384, 0.484, 0.284)),
    new THREE.LineBasicMaterial({ color: '#38bdf8' })
  );
  obPedEdges.position.copy(obPedestal.position);
  obliqueGroup.add(obPedEdges);

  const obBarrelPivot = new THREE.Group();
  obliqueGroup.add(obBarrelPivot);
  const obBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.042, 0.056, 0.26, 16),
    new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.3, metalness: 0.7 })
  );
  obBarrel.position.set(0, 0.06, 0);
  obBarrelPivot.add(obBarrel);

  let obLbl = null;
  let lastObLblKey = '';

  const obliqueBeadMesh = new THREE.Mesh(new THREE.SphereGeometry(0.056, 20, 20), new THREE.MeshBasicMaterial({ color: '#bae6fd' }));
  obliqueGroup.add(obliqueBeadMesh);
  const obliqueBeadHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: cyanBokeh, color: '#38bdf8', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  obliqueBeadHalo.scale.set(0.34, 0.34, 1);
  obliqueGroup.add(obliqueBeadHalo);

  const obliqueLandRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.085, 0.011, 10, 24),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' })
  );
  obliqueLandRing.rotation.x = Math.PI * 0.5;
  obliqueGroup.add(obliqueLandRing);

  const syncBeamMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.008, 0.008, Z_CART_SPLIT - Z_OBLIQUE, 8),
    new THREE.MeshBasicMaterial({ color: '#6ee7b7', transparent: true, opacity: 0.85 })
  );
  syncBeamMesh.rotation.x = Math.PI * 0.5;
  cartGroup.add(syncBeamMesh);

  // 0.25s Stroboscopic Afterimages Group
  const strobeGroup = new THREE.Group();
  cartGroup.add(strobeGroup);
  let lastStrobeKey = '';
  let currentStrobeCount = 0;

  // --- 🔭 Unified 1:1 Global 3-Scale Summary Scene Group ---
  const summaryGroup = new THREE.Group();
  summaryGroup.visible = false;
  scene.add(summaryGroup);

  const sumNearGrp = new THREE.Group();
  const sumMidGrp = new THREE.Group();
  const sumFarGrp = new THREE.Group();
  summaryGroup.add(sumNearGrp, sumMidGrp, sumFarGrp);
  const sumMidMats = [];
  const sumFarMats = [];
  const sumFarDynGrp = new THREE.Group();
  const sumFarDynMats = [];
  let lastSummaryFarG = -1;

  let sumTrolley = null;
  let sumCartBead = null;
  let sumCartHalo = null;
  let sumObBead = null;
  let sumObHalo = null;
  let sumSyncBeam = null;
  let sumPlumbGeo = null;
  let sumPlumbLine = null;
  const sumStrobeItems = [];
  let sumHorizBall = null;
  let sumHorizDrop = null;
  let sumWallBall = null;
  let sumWall = null;
  let sumWallEdge = null;
  let sumWallPassRing = null;
  let sumWallCurveMesh = null;
  let lastSummaryWallX = 44.5;
  let lastSummaryWallBlocked = true;
  let sumMoonBall = null;
  let sumMoonHalo = null;
  let summaryBuilt = false;

  function trackFadeMat(list, mat, baseOp = 1.0) {
    mat.transparent = true;
    mat.userData.baseOpacity = baseOp;
    list.push(mat);
    return mat;
  }

  function buildSummaryScene() {
    if (summaryBuilt) return;
    summaryBuilt = true;

    // 1. Near (0 - 2.04 m): Full Identical 1:1 Moving Cannon Cart + Side-by-Side Oblique Launcher
    const tCart = (2 * 5.0) / EARTH_G;
    const sumCartLane = new THREE.Group();
    sumCartLane.position.z = Z_CART_SPLIT;
    sumNearGrp.add(sumCartLane);

    const sumTrack = new THREE.Mesh(
      new THREE.BoxGeometry(3.8, 0.04, 0.44),
      new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.55 })
    );
    sumTrack.position.set(1.3, -0.52, 0);
    sumCartLane.add(sumTrack);
    addSeg(sumCartLane, new THREE.Vector3(-0.5, -0.495, 0.19), new THREE.Vector3(3.2, -0.495, 0.19), 0.007, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
    addSeg(sumCartLane, new THREE.Vector3(-0.5, -0.495, -0.19), new THREE.Vector3(3.2, -0.495, -0.19), 0.007, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));

    sumTrolley = createTrolleyAssembly();
    sumCartLane.add(sumTrolley.group);

    const cCurve = new ExactProjectileCurve(2.0, 5.0, 0, EARTH_G, tCart, 0, 1, 0);
    sumCartLane.add(new THREE.Mesh(new THREE.TubeGeometry(cCurve, 64, 0.017, 8, false), new THREE.MeshBasicMaterial({ color: '#ffd978' })));

    sumCartBead = new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 18), new THREE.MeshBasicMaterial({ color: '#fff4cf' }));
    sumCartLane.add(sumCartBead);
    sumCartHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: goldBokeh, color: '#fbbf24', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sumCartHalo.scale.set(0.36, 0.36, 1);
    sumCartLane.add(sumCartHalo);

    sumPlumbGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.015), new THREE.Vector3(0, 0.5, 0.015)]);
    sumPlumbLine = new THREE.Line(sumPlumbGeo, new THREE.LineDashedMaterial({ color: '#34d399', dashSize: 0.05, gapSize: 0.03 }));
    sumCartLane.add(sumPlumbLine);

    const sumLandRing = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.011, 10, 24), new THREE.MeshBasicMaterial({ color: '#34d399' }));
    sumLandRing.rotation.x = Math.PI * 0.5;
    sumLandRing.position.set(2.0 * tCart, 0.005, 0);
    sumCartLane.add(sumLandRing);

    // Side-by-side Stationary Oblique Launcher (z = Z_OBLIQUE = -0.42)
    const sumObGrp = new THREE.Group();
    sumObGrp.position.z = Z_OBLIQUE;
    sumNearGrp.add(sumObGrp);
    const sumObPed = new THREE.Mesh(
      new THREE.BoxGeometry(0.38, 0.48, 0.28),
      new THREE.MeshStandardMaterial({ color: '#1a426e', emissive: '#0b223d', emissiveIntensity: 0.6, roughness: 0.38, metalness: 0.45 })
    );
    sumObPed.position.set(0, -0.26, 0);
    sumObGrp.add(sumObPed);
    const sumObPedEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.384, 0.484, 0.284)), new THREE.LineBasicMaterial({ color: '#38bdf8' }));
    sumObPedEdge.position.copy(sumObPed.position);
    sumObGrp.add(sumObPedEdge);
    const sumObPivot = new THREE.Group();
    sumObPivot.rotation.z = Math.atan2(5.0, 2.0) - Math.PI * 0.5;
    const sumObBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.056, 0.26, 16), new THREE.MeshStandardMaterial({ color: '#38bdf8', roughness: 0.3, metalness: 0.7 }));
    sumObBarrel.position.set(0, 0.06, 0);
    sumObPivot.add(sumObBarrel);
    sumObGrp.add(sumObPivot);
    const sumObCurve = new ExactProjectileCurve(2.0, 5.0, 0, EARTH_G, tCart, 0, 1, 0);
    sumObGrp.add(new THREE.Mesh(new THREE.TubeGeometry(sumObCurve, 64, 0.015, 8, false), new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.82 })));
    sumObBead = new THREE.Mesh(new THREE.SphereGeometry(0.058, 16, 16), new THREE.MeshBasicMaterial({ color: '#bae6fd' }));
    sumObGrp.add(sumObBead);
    sumObHalo = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: cyanBokeh, color: '#38bdf8', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
    );
    sumObHalo.scale.set(0.36, 0.36, 1);
    sumObGrp.add(sumObHalo);

    sumSyncBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.008, 0.008, Z_CART_SPLIT - Z_OBLIQUE, 8),
      new THREE.MeshBasicMaterial({ color: '#6ee7b7', transparent: true, opacity: 0.85 })
    );
    sumSyncBeam.rotation.x = Math.PI * 0.5;
    sumNearGrp.add(sumSyncBeam);

    for (let ts = 0.25; ts <= 1.01; ts += 0.25) {
      const gx = 2.0 * ts;
      const gy = Math.max(0, 5.0 * ts - 0.5 * EARTH_G * ts * ts);
      const grpT = new THREE.Group();
      const sd = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 14), new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.55 }));
      sd.position.set(gx, gy, Z_CART_SPLIT);
      grpT.add(sd);
      if (gy > 0.02) {
        addSeg(grpT, new THREE.Vector3(gx, 0, Z_CART_SPLIT), new THREE.Vector3(gx, gy, Z_CART_SPLIT), 0.005, new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.36 }));
      }
      const tLbl = makeSpriteLabel(`${ts.toFixed(2)}s`, '#fde68a', 0.44, 22, true);
      tLbl.position.set(gx, gy + 0.17, Z_CART_SPLIT);
      grpT.add(tLbl);
      const obSd = new THREE.Mesh(new THREE.SphereGeometry(0.044, 12, 12), new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.48 }));
      obSd.position.set(gx, gy, Z_OBLIQUE);
      grpT.add(obSd);
      sumNearGrp.add(grpT);
      sumStrobeItems.push({ ts, group: grpT });
    }

    const lblCart = makeSpriteLabel('🚗 炮彈飛車 R=2.04m', '#fde68a', 1.25, 22, true);
    lblCart.position.set(1.95, 0.96, Z_CART_SPLIT);
    sumNearGrp.add(lblCart);

    // 2. Mid-Upper (0 - 30.4 m): Cliff Horizontal (u=18, theta=0, h0=14)
    const sumCliff = new THREE.Mesh(
      new THREE.BoxGeometry(2.8, 14, 2.8),
      trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#1e3a5f', opacity: 0.55 }), 0.55)
    );
    sumCliff.position.set(-1.6, 7.0, 0);
    sumMidGrp.add(sumCliff);
    const sumCliffWire = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(2.8, 14, 2.8)),
      trackFadeMat(sumMidMats, new THREE.LineBasicMaterial({ color: '#60a5fa', opacity: 1.0 }), 1.0)
    );
    sumCliffWire.position.copy(sumCliff.position);
    sumMidGrp.add(sumCliffWire);

    const tHoriz = Math.sqrt((2 * 14) / EARTH_G);
    const hCurve = new ExactProjectileCurve(18, 0, 14, EARTH_G, tHoriz, 0, 1, 0);
    sumMidGrp.add(new THREE.Mesh(new THREE.TubeGeometry(hCurve, 84, 0.15, 8, false), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#38bdf8' }), 1.0)));
    sumHorizBall = new THREE.Mesh(new THREE.SphereGeometry(0.58, 18, 18), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#bae6fd' }), 1.0));
    sumMidGrp.add(sumHorizBall);
    sumHorizDrop = new THREE.Mesh(new THREE.SphereGeometry(0.48, 16, 16), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#38bdf8' }), 1.0));
    sumMidGrp.add(sumHorizDrop);
    const hRing = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.11, 10, 28), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#38bdf8' }), 1.0));
    hRing.rotation.x = Math.PI * 0.5;
    hRing.position.set(18 * tHoriz, 0.05, 0);
    sumMidGrp.add(hRing);
    const lblHoriz = makeSpriteLabel('🏔️ 高台平拋 R=30.4m', '#7dd3fc', 12.5, 24, true);
    lblHoriz.material.userData.baseOpacity = 1.0;
    sumMidMats.push(lblHoriz.material);
    lblHoriz.position.set(14.5, 13.8, 0.3);
    sumMidGrp.add(lblHoriz);

    // 3. Mid-Lower (0 - 56.3 m): Wall Check (wall defaults to x = 44.5 m on descending branch, syncs with wallX/wallH sliders)
    const vW = 23.5 * Math.SQRT1_2;
    const tWall = (2 * vW) / EARTH_G;
    const wCurve = new ExactProjectileCurve(vW, vW, 0, EARTH_G, tWall, 0, 1, 0);
    sumMidGrp.add(new THREE.Mesh(new THREE.TubeGeometry(wCurve, 96, 0.11, 8, false), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#ffd978', opacity: 0.24 }), 0.24)));
    sumWallCurveMesh = new THREE.Mesh(new THREE.TubeGeometry(wCurve, 96, 0.17, 8, false), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#ffd978' }), 1.0));
    sumMidGrp.add(sumWallCurveMesh);
    sumWall = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1, 4.8), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#fb7185', opacity: 0.28 }), 0.28));
    sumWall.scale.set(1, 9.5, 1);
    sumWall.position.set(44.5 + 0.425, 4.75, 0);
    sumMidGrp.add(sumWall);
    sumWallEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(0.85, 1, 4.8)), trackFadeMat(sumMidMats, new THREE.LineBasicMaterial({ color: '#fb7185' }), 1.0));
    sumWallEdge.scale.set(1, 9.5, 1);
    sumWallEdge.position.copy(sumWall.position);
    sumMidGrp.add(sumWallEdge);
    sumWallPassRing = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.10, 10, 32), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#fb7185' }), 1.0));
    sumWallPassRing.position.set(44.5, 9.32, 0.05);
    sumMidGrp.add(sumWallPassRing);
    sumWallBall = new THREE.Mesh(new THREE.SphereGeometry(0.65, 20, 20), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#fff4cf' }), 1.0));
    sumMidGrp.add(sumWallBall);
    const wRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.12, 10, 28), trackFadeMat(sumMidMats, new THREE.MeshBasicMaterial({ color: '#fbbf24' }), 1.0));
    wRing.rotation.x = Math.PI * 0.5;
    wRing.position.set(vW * tWall, 0.05, 0);
    sumMidGrp.add(wRing);
    const lblWall = makeSpriteLabel('🧱 牆位判定 R=56.3m', '#fde68a', 13.5, 24, true);
    lblWall.material.userData.baseOpacity = 1.0;
    sumMidMats.push(lblWall.material);
    lblWall.position.set(29.5, 17.5, 0.3);
    sumMidGrp.add(lblWall);

    // 4. Far (0 - 200 m): Dynamic Far Gravity (Moon 1.62 -> Earth 9.81)
    sumFarGrp.add(sumFarDynGrp);
    sumMoonBall = new THREE.Mesh(new THREE.SphereGeometry(1.15, 20, 20), trackFadeMat(sumFarMats, new THREE.MeshBasicMaterial({ color: '#dbeafe' }), 1.0));
    sumFarGrp.add(sumMoonBall);
    sumMoonHalo = new THREE.Sprite(
      trackFadeMat(sumFarMats, new THREE.SpriteMaterial({ map: cyanBokeh, color: '#38bdf8', opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }), 0.9)
    );
    sumMoonHalo.scale.set(5.2, 5.2, 1);
    sumFarGrp.add(sumMoonHalo);
  }

  function rebuildSummaryFarCurve(farG) {
    if (Math.abs(farG - lastSummaryFarG) < 1e-4) return;
    lastSummaryFarG = farG;
    disposeGroupChildren(sumFarDynGrp);
    sumFarDynMats.length = 0;

    const vM = 18 * Math.SQRT1_2;
    const tMoon = (2 * vM) / farG;
    const farRange = vM * tMoon;
    const farPeak = (vM * vM) / (2 * farG);
    const mCurve = new ExactProjectileCurve(vM, vM, 0, farG, tMoon, -0.4, 1, 0);
    sumFarDynGrp.add(new THREE.Mesh(new THREE.TubeGeometry(mCurve, 120, 0.26, 8, false), trackFadeMat(sumFarDynMats, new THREE.MeshBasicMaterial({ color: '#60d5ff' }), 1.0)));
    const mRing = new THREE.Mesh(new THREE.TorusGeometry(2.4, 0.24, 10, 32), trackFadeMat(sumFarDynMats, new THREE.MeshBasicMaterial({ color: '#38bdf8' }), 1.0));
    mRing.rotation.x = Math.PI * 0.5;
    mRing.position.set(farRange, 0.06, -0.4);
    sumFarDynGrp.add(mRing);
    const icon = farG < 2.2 ? '🌙 月球' : farG > 9.0 ? '🌍 地球' : '🪐 遠景';
    const lblMoon = makeSpriteLabel(`${icon} g=${farG.toFixed(2)} · R=${fmtSig(farRange)}m`, '#7dd3fc', 26.0, 24, true);
    lblMoon.material.userData.baseOpacity = 1.0;
    sumFarDynMats.push(lblMoon.material);
    lblMoon.position.set(Math.max(42, farRange * 0.42), Math.max(11, farPeak * 0.36), 6.0);
    sumFarDynGrp.add(lblMoon);
  }

  // Realistic 3D Planetary Lighting & Earth/Moon
  const sunLight = new THREE.DirectionalLight(0xfff5e4, 2.75);
  sunLight.position.set(-70, 95, 130);
  scene.add(sunLight);
  scene.add(new THREE.HemisphereLight(0x6bb8ff, 0x0b1224, 0.55));
  const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.72);
  rimLight.position.set(140, -25, -80);
  scene.add(rimLight);

  const planetsGroup = new THREE.Group();
  planetsGroup.visible = false;
  scene.add(planetsGroup);

  const earthObj = createEarthGroup(11.5);
  const earthTitle = makeSpriteLabel('🌍 地球 g=9.81 m s⁻²', '#fde68a', 26, 28, true);
  earthTitle.position.set(0, 14.5, 0);
  earthObj.group.add(earthTitle);
  planetsGroup.add(earthObj.group);

  const moonObj = createMoonGroup(15.0);
  const moonTitle = makeSpriteLabel('🌕 月球 g=1.62 m s⁻²', '#93c5fd', 28, 28, true);
  moonTitle.position.set(0, 18.5, 0);
  moonObj.group.add(moonTitle);
  planetsGroup.add(moonObj.group);

  const moonBallMesh = new THREE.Mesh(
    new THREE.SphereGeometry(0.65, 22, 22),
    new THREE.MeshBasicMaterial({ color: '#dbeafe' })
  );
  planetsGroup.add(moonBallMesh);
  const moonBallHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: cyanBokeh, color: '#38bdf8', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  moonBallHalo.scale.set(7.0, 7.0, 1);
  planetsGroup.add(moonBallHalo);
  let moonLiveMesh = null;

  // Pointer Orbit with Pointer Capture
  let dragging = false;
  let activePointerId = null;
  let lastX = 0;
  let lastY = 0;
  canvasEl.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    activePointerId = e.pointerId;
    if (canvasEl.setPointerCapture) {
      try { canvasEl.setPointerCapture(e.pointerId); } catch (_) {}
    }
    lastX = e.clientX;
    lastY = e.clientY;
    camState.view = 'custom';
    onInteract?.();
  });
  canvasEl.addEventListener('pointermove', (e) => {
    if (!dragging || e.pointerId !== activePointerId) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    camState.yaw -= dx * 0.0065;
    camState.pitch = clamp(camState.pitch + dy * 0.0055, -0.15, 1.35);
    onInteract?.();
  });
  const endDrag = (e) => {
    if (e.pointerId !== activePointerId) return;
    dragging = false;
    activePointerId = null;
    if (canvasEl.releasePointerCapture) {
      try { canvasEl.releasePointerCapture(e.pointerId); } catch (_) {}
    }
  };
  canvasEl.addEventListener('pointerup', endDrag);
  canvasEl.addEventListener('pointercancel', endDrag);
  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    camState.dist = clamp(camState.dist + e.deltaY * Math.max(0.004, camState.dist * 0.0012), 2.2, 340);
    onInteract?.();
  }, { passive: false });

  let lastCurveKey = '';

  function rebuildCurves(state, m) {
    if (state.summaryMode) {
      buildSummaryScene();
      return;
    }
    if (state.cartMode) {
      const ck = `${m.cart.vx0.toFixed(2)}_${m.cart.vy0.toFixed(2)}`;
      if (ck !== lastCartCurveKey) {
        lastCartCurveKey = ck;
        if (cartTrajGhost) { cartLaneGroup.remove(cartTrajGhost); cartTrajGhost.geometry.dispose(); }
        if (cartTrajLive) { cartLaneGroup.remove(cartTrajLive); cartTrajLive.geometry.dispose(); }
        if (obliqueTrajGhost) { obliqueGroup.remove(obliqueTrajGhost); obliqueTrajGhost.geometry.dispose(); }
        if (obliqueTrajLive) { obliqueGroup.remove(obliqueTrajLive); obliqueTrajLive.geometry.dispose(); }

        const cartCurve = new ExactProjectileCurve(m.vx0, m.vy0, 0, EARTH_G, m.tFlight, 0, 1, 0);
        cartTrajGhost = new THREE.Mesh(
          new THREE.TubeGeometry(cartCurve, 84, 0.009, 8, false),
          new THREE.MeshBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.30 })
        );
        cartLaneGroup.add(cartTrajGhost);
        cartTrajLive = new THREE.Mesh(
          new THREE.TubeGeometry(cartCurve, 84, 0.017, 8, false),
          trajCoreMat
        );
        cartLaneGroup.add(cartTrajLive);

        const obCurve = new ExactProjectileCurve(m.vx0, m.vy0, 0, EARTH_G, m.tFlight, 0, 1, 0);
        obliqueTrajGhost = new THREE.Mesh(
          new THREE.TubeGeometry(obCurve, 84, 0.009, 8, false),
          new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.28 })
        );
        obliqueGroup.add(obliqueTrajGhost);
        obliqueTrajLive = new THREE.Mesh(
          new THREE.TubeGeometry(obCurve, 84, 0.016, 8, false),
          new THREE.MeshBasicMaterial({ color: '#38bdf8' })
        );
        obliqueGroup.add(obliqueTrajLive);
      }
      return;
    }

    const curveKey = `${state.u.toFixed(2)}_${state.theta.toFixed(1)}_${state.h0.toFixed(1)}_${state.compareAngles}_${state.compareMoon}_${state.dropSphere}_${state.wall}_${state.wallX}_${state.wallH}_${state.showLine}_${(state.lineM ?? 0).toFixed(4)}_${(state.lineD ?? 0).toFixed(5)}`;
    if (curveKey === lastCurveKey) return;
    lastCurveKey = curveKey;

    if (trajCoreMesh) { scene.remove(trajCoreMesh); trajCoreMesh.geometry.dispose(); }
    if (trajHaloMesh) { scene.remove(trajHaloMesh); trajHaloMesh.geometry.dispose(); }
    if (ghostTrailMesh) { scene.remove(ghostTrailMesh); ghostTrailMesh.geometry.dispose(); }
    if (moonLiveMesh) { compGroup.remove(moonLiveMesh); moonLiveMesh.geometry.dispose(); moonLiveMesh = null; }

    while (compGroup.children.length > 0) {
      const ch = compGroup.children[0];
      compGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }

    const tubeR = state.compareMoon ? 0.24 : 0.16;
    const visTSpan = m.hitWallAtWall ? Math.max(0.05, Math.max(0.2, state.wallX - 0.65) / Math.max(1e-4, m.vx0)) : m.tStop;
    const exactCurve = m.isVertical
      ? new THREE.LineCurve3(new THREE.Vector3(0, m.h0, 0), new THREE.Vector3(0, Math.max(m.h0 + 0.2, m.k), 0))
      : new ExactProjectileCurve(m.vx0, m.vy0, m.h0, EARTH_G, visTSpan, 0);

    ghostTrailMesh = new THREE.Mesh(
      new THREE.TubeGeometry(exactCurve, MAX_SEG, tubeR * 0.52, 6, false),
      new THREE.MeshBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.25 })
    );
    scene.add(ghostTrailMesh);

    trajCoreMesh = new THREE.Mesh(new THREE.TubeGeometry(exactCurve, MAX_SEG, tubeR, 8, false), trajCoreMat);
    scene.add(trajCoreMesh);

    trajHaloMesh = new THREE.Mesh(new THREE.TubeGeometry(exactCurve, MAX_SEG, tubeR * 2.5, 8, false), trajHaloMat);
    scene.add(trajHaloMesh);

    // 30° & 60° Exact Analytical Curves
    if (state.compareAngles && !m.isVertical) {
      [
        { deg: 30, col: '#38bdf8' },
        { deg: 60, col: '#34d399' },
      ].forEach((alt) => {
        const altM = computeMetrics({ ...state, theta: alt.deg, wall: false, compareMoon: false, cartMode: false, t: 0 });
        const altCurve = new ExactProjectileCurve(altM.vx0, altM.vy0, altM.h0, EARTH_G, altM.tFlight, 0);
        const mesh = new THREE.Mesh(
          new THREE.TubeGeometry(altCurve, 84, tubeR * 0.78, 8, false),
          new THREE.MeshBasicMaterial({ color: alt.col, transparent: true, opacity: 0.80 })
        );
        compGroup.add(mesh);

        const lbl = makeSpriteLabel(`${alt.deg}° (R=${fmtSig(altM.range)}m)`, alt.col, 7.0, 22);
        lbl.position.set(altM.h, altM.k + 1.8, 0.25);
        compGroup.add(lbl);

        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(alt.deg === 30 ? 1.45 : 0.85, 0.11, 10, 28),
          new THREE.MeshBasicMaterial({ color: alt.col })
        );
        ring.rotation.x = Math.PI * 0.5;
        ring.position.set(altM.range, 0.05, 0);
        compGroup.add(ring);
      });
    }

    // Moon g = 1.62 Comparison
    if (state.compareMoon) {
      const moonCurve = m.isVertical
        ? new THREE.LineCurve3(new THREE.Vector3(0, m.h0, -0.4), new THREE.Vector3(0, Math.max(m.h0 + 0.2, m.moonK), -0.4))
        : new ExactProjectileCurve(m.vx0, m.vy0, m.h0, MOON_G, m.moonTFlight, -0.4);
      const previewMesh = new THREE.Mesh(
        new THREE.TubeGeometry(moonCurve, 120, tubeR * 0.55, 8, false),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.28 })
      );
      compGroup.add(previewMesh);

      moonLiveMesh = new THREE.Mesh(
        new THREE.TubeGeometry(moonCurve, 120, tubeR * 1.05, 8, false),
        new THREE.MeshBasicMaterial({ color: '#60d5ff' })
      );
      compGroup.add(moonLiveMesh);

      const peakX = m.isVertical ? 8.0 : m.moonRange * 0.5;
      const lbl = makeSpriteLabel(`R=${m.moonRange.toFixed(0)}m  H=${m.moonK.toFixed(0)}m`, '#7dd3fc', 16.0, 26);
      lbl.position.set(peakX, m.moonK + 4.8, -0.3);
      compGroup.add(lbl);

      if (!m.isVertical) {
        const ring = new THREE.Mesh(
          new THREE.TorusGeometry(2.4, 0.24, 10, 32),
          new THREE.MeshBasicMaterial({ color: '#38bdf8' })
        );
        ring.rotation.x = Math.PI * 0.5;
        ring.position.set(m.moonRange, 0.06, -0.4);
        compGroup.add(ring);
      }
    }

    // Companion Vertical Free-Fall Sphere
    if (state.dropSphere) {
      const dropBall = new THREE.Mesh(new THREE.SphereGeometry(0.55, 18, 18), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
      dropBall.name = 'dropBall';
      compGroup.add(dropBall);
      addSeg(compGroup, new THREE.Vector3(0, 0, -0.1), new THREE.Vector3(0, state.h0, -0.1), 0.08, axisTickMat);
    }

    // Wall Quadratic Inequality Safe (green) vs Danger (rose) Intervals at y = wallH
    if (state.wall && !m.isVertical && m.delta !== null && m.delta >= 0) {
      const x1 = Math.max(0, m.wallRoot1);
      const x2 = m.wallRoot2;
      const maxXLine = Math.max(m.range + 2, state.wallX + 4);
      const hPts = [new THREE.Vector3(0, state.wallH, 0.02), new THREE.Vector3(maxXLine, state.wallH, 0.02)];
      const hLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(hPts),
        new THREE.LineDashedMaterial({ color: '#34d399', dashSize: 0.6, gapSize: 0.4, transparent: true, opacity: 0.4 })
      );
      hLine.computeLineDistances();
      compGroup.add(hLine);

      if (x1 > 0.25) {
        addSeg(
          compGroup,
          new THREE.Vector3(0, state.wallH, 0.05),
          new THREE.Vector3(x1, state.wallH, 0.05),
          0.09,
          new THREE.MeshBasicMaterial({ color: '#fb7185', transparent: true, opacity: 0.72 })
        );
      }
      if (x2 > x1 + 0.1) {
        addSeg(
          compGroup,
          new THREE.Vector3(x1, state.wallH, 0.06),
          new THREE.Vector3(x2, state.wallH, 0.06),
          0.14,
          new THREE.MeshBasicMaterial({ color: '#34d399' })
        );
        [x1, x2].forEach((rx) => {
          const rd = new THREE.Mesh(new THREE.SphereGeometry(0.38, 14, 14), new THREE.MeshBasicMaterial({ color: '#34d399' }));
          rd.position.set(rx, state.wallH, 0.08);
          compGroup.add(rd);
        });
      }
      if (maxXLine > x2 + 0.35) {
        addSeg(
          compGroup,
          new THREE.Vector3(x2, state.wallH, 0.05),
          new THREE.Vector3(maxXLine, state.wallH, 0.05),
          0.09,
          new THREE.MeshBasicMaterial({ color: '#fb7185', transparent: true, opacity: 0.72 })
        );
      }
    }

    // Simultaneous Straight Line y = mx + d + Intersection Markers (Δ_ℓ)
    if (state.showLine && !m.isVertical) {
      const mL = state.lineM ?? 0.28;
      const dL = state.lineD ?? 4.0;
      const xMin = -4;
      const xMax = Math.max(m.range + 6, state.wall ? state.wallX + 8 : 44);
      const yMin = mL * xMin + dL;
      const yMax = mL * xMax + dL;
      addSeg(
        compGroup,
        new THREE.Vector3(xMin, yMin, 0.08),
        new THREE.Vector3(xMax, yMax, 0.08),
        tubeR * 0.72,
        new THREE.MeshBasicMaterial({ color: '#e879f9' })
      );
      const lSign = dL >= 0 ? '+' : '−';
      const labelX = clamp(m.h * 0.62, 7, 22);
      const labelY = clamp(mL * labelX + dL - 2.0, 1.8, Math.max(11, m.k + 2));
      const lLbl = makeSpriteLabel(`y = ${fmtSig(mL)}x ${lSign} ${fmtSig(Math.abs(dL))}`, '#f0abfc', 10.5, 24);
      lLbl.position.set(labelX, labelY, 0.12);
      compGroup.add(lLbl);

      m.lineIntersections.forEach((pt, idx) => {
        const isTan = m.lineStatus === 'tangent' || m.lineStatus === 'near_tangent';
        const col = isTan ? '#fbbf24' : '#e879f9';
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.54, 16, 16), new THREE.MeshBasicMaterial({ color: col }));
        dot.position.set(pt.x, pt.y, 0.12);
        compGroup.add(dot);
        const iLbl = makeSpriteLabel(
          `${isTan ? '切點 ' : `P${idx + 1} `}(${fmtSig(pt.x)}, ${fmtSig(pt.y)})`,
          col,
          8.2,
          22
        );
        iLbl.position.set(pt.x, pt.y + 2.1 + (idx % 2) * 1.4, 0.15);
        compGroup.add(iLbl);
      });
    }
  }

  function resize(w, h) {
    renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  function setCameraView(v) {
    camState.view = v;
    if (v === '2d') { camState.yaw = 0; camState.pitch = 0.02; }
    else if (v === '3d' || v === 'horizHero') { camState.yaw = 0.03; camState.pitch = 0.17; }
    else if (v === 'cartHero') { camState.yaw = 0.42; camState.pitch = 0.26; }
    else if (v === 'follow') { camState.yaw = 0.08; camState.pitch = 0.18; }
    else if (v === 'landing') { camState.yaw = -0.52; camState.pitch = 0.28; }
  }

  function setCustomOrbit(yaw, pitch) {
    camState.view = 'autoOrbit';
    camState.yaw = yaw;
    camState.pitch = clamp(pitch, -0.1, 1.32);
  }

  const SMOOTH = (x) => {
    const t = clamp01(x);
    return t * t * (3 - 2 * t);
  };

  function lerpPose(a, b, u) {
    const t = clamp01(u);
    return {
      tx: THREE.MathUtils.lerp(a.tx, b.tx, t),
      ty: THREE.MathUtils.lerp(a.ty, b.ty, t),
      dist: a.dist * Math.pow(b.dist / a.dist, t),
      yaw: THREE.MathUtils.lerp(a.yaw, b.yaw, t),
      pitch: THREE.MathUtils.lerp(a.pitch, b.pitch, t),
    };
  }

  function evalSummaryPose(phase, focus) {
    const kNear = { tx: 0.95, ty: 0.86, dist: 4.65, yaw: 0.42, pitch: 0.24 };
    const kMidOblique = { tx: 22.0, ty: 10.5, dist: 56.0, yaw: -0.78, pitch: 0.24 };
    const kMid = { tx: 28.0, ty: 14.0, dist: 64.0, yaw: 0.03, pitch: 0.17 };
    const kFar = { tx: 78.0, ty: 49.0, dist: 196.0, yaw: -0.78, pitch: 0.21 };

    if (focus === 'near') return kNear;
    if (focus === 'midOblique') return kMidOblique;
    if (focus === 'mid') return kMid;
    if (focus === 'far') return kFar;

    if (phase <= 0.14) return kNear;
    if (phase <= 0.34) return lerpPose(kNear, kMidOblique, SMOOTH((phase - 0.14) / 0.20));
    if (phase <= 0.41) return kMidOblique;
    if (phase <= 0.50) return lerpPose(kMidOblique, kMid, SMOOTH((phase - 0.41) / 0.09));
    if (phase <= 0.58) return kMid;
    if (phase <= 0.82) return lerpPose(kMid, kFar, SMOOTH((phase - 0.58) / 0.24));
    return kFar;
  }

  function render(state, pinsList, instantCam = false) {
    const m = computeMetrics(state);
    const inSummary = m.summaryMode;
    const inCart = !inSummary && m.cartMode;

    axesGroup.visible = true;
    mainVecRig.group.visible = false;
    auxVecRig.group.visible = false;
    moonVecRig.group.visible = false;
    dropVecRig.group.visible = false;
    compGroup.visible = !inCart && !inSummary;
    cartGroup.visible = inCart;
    summaryGroup.visible = inSummary;
    if (trajCoreMesh) trajCoreMesh.visible = !inCart && !inSummary;
    if (trajHaloMesh) trajHaloMesh.visible = !inCart && !inSummary;
    if (ghostTrailMesh) ghostTrailMesh.visible = !inCart && !inSummary;
    ballMesh.visible = !inCart && !inSummary;
    ballHalo.visible = !inCart && !inSummary;
    cliffMesh.visible = !inCart && !inSummary && state.h0 > 0.2;
    cliffWire.visible = cliffMesh.visible;
    wallGroup.visible = !inCart && !inSummary && Boolean(state.wall);
    landingRing.visible = !inCart && !inSummary && !m.hitWallAtWall && !m.isVertical;
    planetsGroup.visible = (!inCart && !inSummary && Boolean(state.compareMoon)) || inSummary;
    moonBallMesh.visible = !inCart && !inSummary && Boolean(state.compareMoon);
    moonBallHalo.visible = moonBallMesh.visible;

    const showMaths = !inCart && !inSummary && (state.lens === 'maths' || state.lens === 'fusion');
    const showPhys = !inSummary && (inCart || state.lens === 'physics' || state.lens === 'fusion');
    mathsGroup.visible = showMaths;
    physicsGroup.visible = showPhys;

    rebuildCurves(state, m);

    if (inSummary) {
      const sumT = Math.max(0, state.t);
      const tC = Math.min(sumT % 1.6, (2 * 5.0) / EARTH_G);
      const cbx = 2.0 * tC;
      const cby = Math.max(0, 5.0 * tC - 0.5 * EARTH_G * tC * tC);
      if (sumTrolley) {
        sumTrolley.group.position.set(cbx, 0, 0);
        sumTrolley.wheels.forEach((w) => {
          w.rotation.z = -cbx / 0.085;
        });
      }
      if (sumCartBead) sumCartBead.position.set(cbx, cby, 0);
      if (sumCartHalo) sumCartHalo.position.set(cbx, cby, 0);
      if (sumObBead) sumObBead.position.set(cbx, cby, 0);
      if (sumObHalo) sumObHalo.position.set(cbx, cby, 0);
      if (sumSyncBeam) sumSyncBeam.position.set(cbx, cby, (Z_CART_SPLIT + Z_OBLIQUE) * 0.5);
      if (sumPlumbGeo && sumPlumbLine) {
        sumPlumbGeo.setFromPoints([new THREE.Vector3(cbx, 0, 0.015), new THREE.Vector3(cbx, Math.max(0.02, cby), 0.015)]);
        sumPlumbLine.computeLineDistances();
      }
      sumStrobeItems.forEach((it) => {
        it.group.visible = tC >= it.ts - 1e-3;
      });

      const tH = Math.min(sumT % 2.4, Math.sqrt((2 * 14) / EARTH_G));
      if (sumHorizBall) sumHorizBall.position.set(18 * tH, Math.max(0, 14 - 0.5 * EARTH_G * tH * tH), 0);
      if (sumHorizDrop) {
        sumHorizDrop.visible = Boolean(state.dropSphere);
        sumHorizDrop.position.set(0, Math.max(0, 14 - 0.5 * EARTH_G * tH * tH), -0.1);
      }
      const vW = 23.5 * Math.SQRT1_2;
      const tFlightW = (2 * vW) / EARTH_G;
      const rangeW = vW * tFlightW;
      const aW = -EARTH_G / (2 * vW * vW);
      const sWallX = clamp(Number(state.wallX ?? 44.5), 6, 85);
      const sWallH = clamp(Number(state.wallH ?? 9.5), 2, 22);
      const yAtWall = aW * sWallX * sWallX + sWallX;
      const isBeyond = sWallX > rangeW + 0.05;
      const isGrazing = !isBeyond && Math.abs(yAtWall - sWallH) <= 0.06;
      const hitsWall = !isBeyond && yAtWall < sWallH - 0.06;
      const tStopW = hitsWall ? clamp(sWallX / vW, 0, tFlightW) : tFlightW;
      const wallCol = isBeyond ? '#94a3b8' : isGrazing ? '#fbbf24' : hitsWall ? '#fb7185' : '#34d399';
      lastSummaryWallX = sWallX;
      lastSummaryWallBlocked = hitsWall;

      if (sumWall && sumWallEdge) {
        sumWall.scale.set(1, sWallH, 1);
        sumWall.position.set(sWallX + 0.425, sWallH * 0.5, 0);
        sumWall.material.color.set(wallCol);
        sumWallEdge.scale.set(1, sWallH, 1);
        sumWallEdge.position.copy(sumWall.position);
        sumWallEdge.material.color.set(wallCol);
      }
      if (sumWallPassRing) {
        sumWallPassRing.visible = !isBeyond && yAtWall > 0;
        if (sumWallPassRing.visible) {
          sumWallPassRing.position.set(sWallX, yAtWall, 0.05);
          sumWallPassRing.material.color.set(wallCol);
        }
      }
      if (sumWallCurveMesh) {
        const idxTotW = sumWallCurveMesh.geometry.index ? sumWallCurveMesh.geometry.index.count : sumWallCurveMesh.geometry.attributes.position.count;
        const stopFracW = clamp01(tStopW / Math.max(0.05, tFlightW));
        sumWallCurveMesh.geometry.setDrawRange(0, Math.floor(idxTotW * stopFracW));
      }

      const tW = Math.min(sumT % 4.2, tStopW);
      if (sumWallBall) sumWallBall.position.set(vW * tW, Math.max(0, vW * tW - 0.5 * EARTH_G * tW * tW), 0);
      const farG = clamp(Number(state.summaryFarG ?? MOON_G), MOON_G, EARTH_G);
      rebuildSummaryFarCurve(farG);
      const vM = 18 * Math.SQRT1_2;
      const tFlightM = (2 * vM) / farG;
      const farRange = vM * tFlightM;
      const tM = clamp(sumT, 0, tFlightM);
      if (sumMoonBall) sumMoonBall.position.set(vM * tM, Math.max(0, vM * tM - 0.5 * farG * tM * tM), -0.4);
      if (sumMoonHalo && sumMoonBall) sumMoonHalo.position.copy(sumMoonBall.position);

      earthObj.group.position.set(26, 26, -12);
      moonObj.group.position.set(132, 26, -20);
      moonTitle.position.set(0, -18.5, 0);
      earthObj.surface.rotation.y = 0.5 + state.t * 0.10;
      earthObj.clouds.rotation.y = 0.7 + state.t * 0.14;
      moonObj.surface.rotation.y = 1.2 + state.t * 0.05;

      if (camState.view === 'landing') {
        if (state.moonCamTarget === 'moon') {
          camState.target.set(farRange, 4.0, -0.4);
          camState.dist = 34;
          camState.yaw = -0.52;
          camState.pitch = 0.28;
        } else if (state.moonCamTarget === 'cart') {
          camState.target.set(2.04, 0.25, 0);
          camState.dist = 3.6;
          camState.yaw = 0.42;
          camState.pitch = 0.24;
        } else {
          camState.target.set(hitsWall ? sWallX : rangeW, hitsWall ? Math.max(4.5, sWallH * 0.5) : 3.5, 0);
          camState.dist = 28;
          camState.yaw = -0.52;
          camState.pitch = 0.28;
        }
      } else if (camState.view === 'follow') {
        if (state.moonCamTarget === 'moon') {
          const mp = sumMoonBall ? sumMoonBall.position : new THREE.Vector3(60, 25, -0.4);
          camState.target.set(mp.x + 3.5, Math.max(8.5, mp.y), -0.4);
          camState.dist = 38;
        } else if (state.moonCamTarget === 'cart') {
          camState.target.set(cbx, Math.max(0.45, cby), Z_CART_SPLIT * 0.5);
          camState.dist = 3.2;
        } else {
          const wp = sumWallBall ? sumWallBall.position : new THREE.Vector3(24, 9, 0);
          camState.target.set(wp.x + 2.5, Math.max(5.5, wp.y), 0);
          camState.dist = 24;
        }
      } else if (camState.view !== 'custom') {
        const pose = evalSummaryPose(state.summaryPhase ?? 0, state.summaryFocus || 'auto');
        const aspScale = Math.max(1, 1.35 / Math.max(0.55, camera.aspect));
        camState.target.set(pose.tx, pose.ty, 0);
        camState.dist = clamp(pose.dist * aspScale, 2.8, 340);
        if (camState.view === '2d') {
          camState.yaw = 0;
          camState.pitch = 0.02;
        } else {
          camState.yaw = pose.yaw;
          camState.pitch = pose.pitch;
        }
      }
    } else if (inCart) {
      // Update 2025 DSE Q.2 Cannon Cart 1:1 Metre Visual + Oblique Equivalence + 0.25s Afterimages
      const frac = clamp01(m.cur.t / Math.max(0.05, m.tStop));
      const activeCartZ = state.cartCompareOblique ? Z_CART_SPLIT : 0;
      cartLaneGroup.position.z = activeCartZ;

      if (cartTrajLive) {
        const idxTotal = cartTrajLive.geometry.index ? cartTrajLive.geometry.index.count : cartTrajLive.geometry.attributes.position.count;
        cartTrajLive.geometry.setDrawRange(0, Math.floor(idxTotal * frac));
      }

      const bx = m.cur.x;
      const by = m.cur.y;
      const cx = m.cart.x;

      trolleyObj.position.set(cx, 0, 0);
      cartWheels.forEach((w) => {
        w.rotation.z = -cx / 0.085;
      });
      cartBeadMesh.position.set(bx, by, 0);
      cartBeadHalo.position.set(bx, by, 0);

      // Live vertical alignment plumb line between airborne bead & y = 0 Level of Projection
      plumbGeo.setFromPoints([new THREE.Vector3(bx, 0, 0.015), new THREE.Vector3(bx, Math.max(0.02, by), 0.015)]);
      plumbLine.computeLineDistances();
      const isAligned = Math.abs(m.cart.dxCur) < 0.025;
      plumbMat.color.set(isAligned ? '#34d399' : '#fb7185');
      pRing.material.color.set(isAligned ? '#34d399' : '#fbbf24');

      // Dual Live Horizontal Displacement Bars (Bead sx vs Cart P sx)
      disposeGroupChildren(syncBarsGroup);
      if (bx > 0.02) {
        addSeg(syncBarsGroup, new THREE.Vector3(0, -0.60, 0.02), new THREE.Vector3(bx, -0.60, 0.02), 0.011, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
      }
      if (cx > 0.02) {
        addSeg(syncBarsGroup, new THREE.Vector3(0, -0.68, 0.02), new THREE.Vector3(cx, -0.68, 0.02), 0.011, new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
      }
      if (!isAligned && Math.abs(bx - cx) > 0.02) {
        addSeg(syncBarsGroup, new THREE.Vector3(cx, -0.04, 0.02), new THREE.Vector3(bx, -0.04, 0.02), 0.012, new THREE.MeshBasicMaterial({ color: '#fb7185' }));
      }
      cartLandRing.position.set(m.range, 0.005, 0);

      // Side-by-side Stationary Oblique Platform Visuals
      obliqueGroup.visible = Boolean(state.cartCompareOblique);
      syncBeamMesh.visible = Boolean(state.cartCompareOblique);
      if (state.cartCompareOblique) {
        obBarrelPivot.rotation.z = Math.atan2(m.vy0, m.vx0) - Math.PI * 0.5;
        const obKey = `${m.u.toFixed(2)}_${Math.round(m.theta)}`;
        if (obKey !== lastObLblKey) {
          lastObLblKey = obKey;
          if (obLbl) {
            obliqueGroup.remove(obLbl);
            if (obLbl.material?.map) obLbl.material.map.dispose();
            if (obLbl.material) obLbl.material.dispose();
          }
          obLbl = makeSpriteLabel(`高台 u=${fmtSig(m.u)}, θ=${Math.round(m.theta)}°`, '#7dd3fc', 1.05, 22, true);
          obLbl.position.set(0.05, -0.34, 0.24);
          obliqueGroup.add(obLbl);
        }
        if (obliqueTrajLive) {
          const idxOb = obliqueTrajLive.geometry.index ? obliqueTrajLive.geometry.index.count : obliqueTrajLive.geometry.attributes.position.count;
          obliqueTrajLive.geometry.setDrawRange(0, Math.floor(idxOb * frac));
        }
        obliqueBeadMesh.position.set(bx, by, 0);
        obliqueBeadHalo.position.set(bx, by, 0);
        obliqueLandRing.position.set(m.range, 0.005, 0);
        syncBeamMesh.position.set(bx, by, (Z_CART_SPLIT + Z_OBLIQUE) * 0.5);
      }

      // 0.25s Stroboscopic Afterimages
      const strobeCount = state.cartStrobe ? Math.floor((Math.min(m.cur.t, m.tFlight) + 1e-4) / 0.25) : 0;
      currentStrobeCount = strobeCount;
      const strobeKey = `${Boolean(state.cartStrobe)}_${Boolean(state.cartCompareOblique)}_${strobeCount}_${m.vx0.toFixed(2)}_${m.vy0.toFixed(2)}_${m.cart.accel.toFixed(1)}`;
      if (strobeKey !== lastStrobeKey) {
        lastStrobeKey = strobeKey;
        disposeGroupChildren(strobeGroup);
        const evalCartXAt = (tt) => {
          if (m.cart.accel < -1e-4) {
            const tb = Math.min(tt, -m.vx0 / m.cart.accel);
            return m.vx0 * tb + 0.5 * m.cart.accel * tb * tb;
          }
          return m.vx0 * tt + 0.5 * m.cart.accel * tt * tt;
        };
        for (let i = 1; i <= strobeCount; i++) {
          const ts = i * 0.25;
          const gx = m.vx0 * ts;
          const gy = Math.max(0, m.vy0 * ts - 0.5 * EARTH_G * ts * ts);
          const ghostMat = new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.52 });
          const ghostSphere = new THREE.Mesh(new THREE.SphereGeometry(0.046, 14, 14), ghostMat);
          ghostSphere.position.set(gx, gy, activeCartZ);
          strobeGroup.add(ghostSphere);

          if (gy > 0.02) {
            addSeg(strobeGroup, new THREE.Vector3(gx, 0, activeCartZ), new THREE.Vector3(gx, gy, activeCartZ), 0.005, new THREE.MeshBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.36 }));
          }
          const baseDot = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 10), new THREE.MeshBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.72 }));
          baseDot.position.set(gx, 0, activeCartZ);
          strobeGroup.add(baseDot);

          const tLbl = makeSpriteLabel(`${ts.toFixed(2)}s`, '#fde68a', 0.44, 22, true);
          tLbl.position.set(gx, gy + 0.17, activeCartZ);
          strobeGroup.add(tLbl);

          const cGhost = new THREE.LineSegments(
            new THREE.EdgesGeometry(new THREE.BoxGeometry(0.64, 0.18, 0.32)),
            new THREE.LineBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.34 })
          );
          cGhost.position.set(evalCartXAt(ts), -0.30, activeCartZ);
          strobeGroup.add(cGhost);

          if (state.cartCompareOblique) {
            const obGhost = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 14), new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.48 }));
            obGhost.position.set(gx, gy, Z_OBLIQUE);
            strobeGroup.add(obGhost);
            addSeg(strobeGroup, new THREE.Vector3(gx, gy, activeCartZ), new THREE.Vector3(gx, gy, Z_OBLIQUE), 0.004, new THREE.MeshBasicMaterial({ color: '#6ee7b7', transparent: true, opacity: 0.34 }));
          }
        }
      }

      if (state.showVectors) {
        const vxEff = state.cartFrame === 'trolley' ? m.cur.vx - m.cart.vx : m.cur.vx;
        mainVecRig.update(new THREE.Vector3(bx, by, activeCartZ + 0.03), vxEff, m.cur.vy, EARTH_G, {
          vScale: 0.09,
          gLen: 0.28,
          headLen: 0.065,
          headW: 0.038,
          uS: 0.145,
          minV: 0.1,
        });
        if (state.cartCompareOblique) {
          auxVecRig.update(new THREE.Vector3(bx, by, Z_OBLIQUE - 0.03), m.cur.vx, m.cur.vy, EARTH_G, {
            vScale: 0.09,
            gLen: 0.28,
            headLen: 0.065,
            headW: 0.038,
            uS: 0.145,
            minV: 0.1,
            showLabels: false,
          });
        }
      }

      // Dual Reference Frame Camera (1:1 real metres)
      if (state.cartFrame === 'trolley') {
        camState.target.set(cx, m.k * 0.48, activeCartZ * 0.5);
        const asp = Math.max(0.45, camera.aspect);
        const fitH = (Math.max(1.8, m.k + 0.9) * 1.48) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        const fitW = 2.4 / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        camState.dist = clamp(Math.max(fitH, fitW, 2.5), 2.4, 7.5);
        camState.yaw = 0;
        camState.pitch = 0.06;
      } else if (camState.view === 'follow') {
        camState.target.set(bx, Math.max(0.45, by), 0);
        camState.dist = 2.6;
      } else if (camState.view !== 'custom') {
        const maxX = Math.max(2.35, Math.max(m.range, m.cart.endX) + 0.35);
        const maxY = Math.max(1.5, m.k + 1.25);
        const asp = Math.max(0.45, camera.aspect);
        const shiftX = asp >= 1.15 ? 0.68 : 0.46;
        camState.target.set(maxX * shiftX, (m.k - 0.72) * 0.50, 0);
        const fitW = (maxX * 1.12) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        const fitH = (maxY * 1.20) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        camState.dist = clamp(Math.max(fitW, fitH, 3.4), 3.2, 8.5);
      }
    } else {
      currentStrobeCount = 0;
      // Standard Projectile Mode (flush ball contact at front face of wall without piercing)
      const visTMax = m.hitWallAtWall ? Math.max(0.05, Math.max(0.2, state.wallX - 0.65) / Math.max(1e-4, m.vx0)) : m.tStop;
      const visT = Math.min(m.cur.t, visTMax);
      const visX = m.isVertical ? 0 : m.vx0 * visT;
      const visY = Math.max(0, m.h0 + m.vy0 * visT - 0.5 * EARTH_G * visT * visT);
      const frac = clamp01(visT / Math.max(0.05, visTMax));
      if (trajCoreMesh && trajHaloMesh) {
        const idxTotalCore = trajCoreMesh.geometry.index ? trajCoreMesh.geometry.index.count : trajCoreMesh.geometry.attributes.position.count;
        const idxTotalHalo = trajHaloMesh.geometry.index ? trajHaloMesh.geometry.index.count : trajHaloMesh.geometry.attributes.position.count;
        if (m.isVertical) {
          const maxH = Math.max(0.1, m.k - m.h0);
          const hFrac = clamp01((m.cur.y - m.h0) / maxH);
          const drawFrac = frac > 0.01 ? Math.max(hFrac, 0.02) : 0;
          trajCoreMesh.geometry.setDrawRange(0, Math.floor(idxTotalCore * drawFrac));
          trajHaloMesh.geometry.setDrawRange(0, Math.floor(idxTotalHalo * drawFrac));
        } else {
          trajCoreMesh.geometry.setDrawRange(0, Math.floor(idxTotalCore * frac));
          trajHaloMesh.geometry.setDrawRange(0, Math.floor(idxTotalHalo * frac));
        }
      }

      compGroup.children.forEach((ch) => {
        if (ch.name === 'dropBall') {
          ch.position.set(0, Math.max(0, state.h0 - 0.5 * EARTH_G * m.cur.t * m.cur.t), -0.1);
        }
      });

      if (planetsGroup.visible) {
        earthObj.group.position.set(Math.max(28, m.range * 0.72), Math.max(32, m.k + 22), -26);
        moonObj.group.position.set(
          m.isVertical ? 54 : clamp(m.moonRange * 0.68, 95, 195),
          clamp(m.moonK * 1.15, 48, 86),
          -34
        );
        moonTitle.position.set(0, 18.5, 0);
        earthObj.surface.rotation.y = 0.5 + state.t * 0.10;
        earthObj.clouds.rotation.y = 0.7 + state.t * 0.14;
        moonObj.surface.rotation.y = 1.2 + state.t * 0.05;

        moonBallMesh.position.set(m.moonCur.x, m.moonCur.y, -0.4);
        moonBallMesh.scale.setScalar(1.85);
        moonBallHalo.position.set(m.moonCur.x, m.moonCur.y, -0.4);

        if (moonLiveMesh) {
          const moonFrac = clamp01(m.moonCur.t / Math.max(0.05, m.moonTFlight));
          const idxM = moonLiveMesh.geometry.index ? moonLiveMesh.geometry.index.count : moonLiveMesh.geometry.attributes.position.count;
          moonLiveMesh.geometry.setDrawRange(0, Math.floor(idxM * moonFrac));
        }
      }

      ballMesh.position.set(visX, visY, 0);
      ballHalo.position.set(visX, visY, 0);
      const ballSc = state.compareMoon ? 1.85 : 1.0;
      ballMesh.scale.setScalar(ballSc);
      ballHalo.scale.set(3.8 * ballSc, 3.8 * ballSc, 1);

      if (cliffMesh.visible) {
        cliffMesh.scale.set(1, state.h0, 1);
        cliffMesh.position.set(-1.1, state.h0 * 0.5, 0);
        cliffWire.scale.set(1, state.h0, 1);
        cliffWire.position.set(-1.1, state.h0 * 0.5, 0);
      }

      if (showMaths) {
        const vxClamped = clamp(m.h, 0, 220);
        const vyClamped = clamp(m.k, 0.2, 65);
        vertexMarker.position.set(vxClamped, vyClamped, 0.05);
        symGeo.setFromPoints([new THREE.Vector3(vxClamped, 0, -0.05), new THREE.Vector3(vxClamped, vyClamped + 2.5, -0.05)]);
        symLine.computeLineDistances();
      }

      if (state.showVectors) {
        if (state.compareMoon) {
          const zoomF = clamp(camState.curPos.distanceTo(camState.curLook) / 135, 0.45, 1.15);
          mainVecRig.update(new THREE.Vector3(visX, visY, 0.14), m.cur.vx, m.cur.vy, EARTH_G, {
            vScale: 0.44 * zoomF,
            gLen: 9.5 * zoomF,
            headLen: 1.5 * zoomF,
            headW: 0.85 * zoomF,
            uS: 4.2 * zoomF,
            minV: 0.35,
          });
          moonVecRig.update(new THREE.Vector3(m.moonCur.x, m.moonCur.y, -0.25), m.moonCur.vx, m.moonCur.vy, MOON_G, {
            vScale: 0.44 * zoomF,
            gLen: 3.2 * zoomF,
            headLen: 1.4 * zoomF,
            headW: 0.8 * zoomF,
            uS: 4.2 * zoomF,
            minV: 0.35,
          });
        } else {
          mainVecRig.update(new THREE.Vector3(visX, visY, 0.14), m.cur.vx, m.cur.vy, EARTH_G, {
            vScale: 0.24,
            gLen: 3.6,
            headLen: 0.72,
            headW: 0.42,
            uS: 1.85,
            minV: 0.35,
          });
          if (state.dropSphere && !m.isVertical) {
            const dropY = Math.max(0, state.h0 - 0.5 * EARTH_G * m.cur.t * m.cur.t);
            dropVecRig.update(new THREE.Vector3(0, dropY, -0.1), 0, -EARTH_G * m.cur.t, EARTH_G, {
              vScale: 0.24,
              gLen: 3.4,
              headLen: 0.72,
              headW: 0.42,
              uS: 1.75,
              minV: 0.35,
            });
          }
        }
      }

      if (wallGroup.visible) {
        wallBox.scale.set(1, state.wallH, 1);
        wallBox.position.set(state.wallX + 0.425, state.wallH * 0.5, 0);
        wallEdges.scale.set(1, state.wallH, 1);
        wallEdges.position.set(state.wallX + 0.425, state.wallH * 0.5, 0);

        const wallColor =
          m.wallStatus === 'beyond_range'
            ? '#94a3b8'
            : m.wallStatus === 'grazing'
              ? '#fbbf24'
              : m.clearedWall
                ? '#34d399'
                : '#fb7185';
        wallBox.material.color.set(wallColor);
        wallEdges.material.color.set(wallColor);
        wallTargetRing.material.color.set(wallColor);
        wallTargetRing.visible = m.wallStatus !== 'beyond_range' && m.yAtWall !== null && m.yAtWall > 0;
        if (wallTargetRing.visible) wallTargetRing.position.set(state.wallX, m.yAtWall, 0.05);
      }

      landingRing.position.set(clamp(m.range, 1, 230), 0.04, 0);

      const maxSpanX = Math.max(
        m.isVertical ? 14 : m.range,
        state.wall ? state.wallX + 8 : 30,
        state.compareMoon ? m.moonRange + 8 : 0,
        26
      );
      const maxSpanY = Math.max(
        m.k,
        state.wall ? state.wallH + 6 : 14,
        state.compareMoon ? m.moonK + 8 : 0,
        14
      );
      const asp = Math.max(0.45, camera.aspect);

      if (camState.view === 'follow') {
        if (state.compareMoon && state.moonCamTarget === 'moon') {
          camState.target.set(m.moonCur.x + 3.5, Math.max(8.5, m.moonCur.y), -0.4);
          camState.dist = 36;
        } else {
          camState.target.set(m.cur.x + 2.5, Math.max(5.5, m.cur.y), 0);
          camState.dist = 24;
        }
      } else if (camState.view === 'landing') {
        if (state.compareMoon && !state.wall && state.moonCamTarget === 'moon') {
          camState.target.set(m.moonRange, 4.0, -0.4);
          camState.dist = 34;
        } else {
          camState.target.set(state.wall ? state.wallX : m.stopX, state.wall ? state.wallH * 0.5 : 2.5, 0);
          camState.dist = 28;
        }
      } else if ((camState.view === 'horizHero' || (state.preset === 'horiz' && camState.view === '3d')) && asp >= 1.0) {
        camState.target.set(maxSpanX * 0.56, maxSpanY * 0.58, 0);
        const fitW = (maxSpanX * 1.62) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        const fitH = (maxSpanY * 2.15) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        camState.dist = clamp(Math.max(fitW, fitH, 36), 28, 340);
      } else if (state.wall && camState.view !== 'custom' && asp >= 1.15) {
        camState.target.set(maxSpanX * 0.68, maxSpanY * 0.72, 0);
        const fitW = (maxSpanX * 1.48) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        const fitH = (maxSpanY * 1.95) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        camState.dist = clamp(Math.max(fitW, fitH, 28), 24, 340);
      } else if (camState.view !== 'custom') {
        camState.target.set(maxSpanX * 0.48, maxSpanY * 0.54, 0);
        const fitW = (maxSpanX * 1.15) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        const fitH = (maxSpanY * 1.52) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        camState.dist = clamp(Math.max(fitW, fitH, 26), 24, 340);
      }
    }

    const tgtPos = new THREE.Vector3(
      camState.target.x + camState.dist * Math.cos(camState.pitch) * Math.sin(camState.yaw),
      camState.target.y + camState.dist * Math.sin(camState.pitch),
      camState.target.z + camState.dist * Math.cos(camState.pitch) * Math.cos(camState.yaw)
    );
    const blend = instantCam || (inCart && state.cartFrame === 'trolley') ? 1.0 : 0.16;
    camState.curPos.lerp(tgtPos, blend);
    camState.curLook.lerp(camState.target, blend);
    const liveDist = camState.curPos.distanceTo(camState.curLook);
    const aspScale = inSummary ? Math.max(1, 1.35 / Math.max(0.55, camera.aspect)) : 1;
    const refDist = liveDist / aspScale;

    if (inSummary) {
      const midFade = clamp((refDist - 8) / 14, 0, 1);
      sumMidGrp.visible = midFade > 0.02;
      sumMidMats.forEach((mt) => { mt.opacity = (mt.userData.baseOpacity ?? 1) * midFade; });

      const trackingMoon = (camState.view === 'landing' || camState.view === 'follow') && state.moonCamTarget === 'moon';
      const farFade = trackingMoon ? 1.0 : clamp((refDist - 72) / 36, 0, 1);
      sumFarGrp.visible = farFade > 0.02;
      planetsGroup.visible = farFade > 0.02;
      sumFarMats.forEach((mt) => { mt.opacity = (mt.userData.baseOpacity ?? 1) * farFade; });
      sumFarDynMats.forEach((mt) => { mt.opacity = (mt.userData.baseOpacity ?? 1) * farFade; });

      if (state.showVectors) {
        const sumT = Math.max(0, state.t);
        const focusCartOnly =
          (camState.view === 'landing' || camState.view === 'follow')
            ? state.moonCamTarget === 'cart'
            : refDist < 16;

        if (focusCartOnly) {
          const tC = Math.min(sumT % 1.6, (2 * 5.0) / EARTH_G);
          const cbx = 2.0 * tC;
          const cby = Math.max(0, 5.0 * tC - 0.5 * EARTH_G * tC * tC);
          mainVecRig.update(new THREE.Vector3(cbx, cby, Z_CART_SPLIT + 0.03), 2.0, 5.0 - EARTH_G * tC, EARTH_G, {
            vScale: 0.09,
            gLen: 0.28,
            headLen: 0.065,
            headW: 0.038,
            uS: 0.145,
            minV: 0.1,
          });
          auxVecRig.update(new THREE.Vector3(cbx, cby, Z_OBLIQUE - 0.03), 2.0, 5.0 - EARTH_G * tC, EARTH_G, {
            vScale: 0.09,
            gLen: 0.28,
            headLen: 0.065,
            headW: 0.038,
            uS: 0.145,
            minV: 0.1,
            showLabels: false,
          });
        } else {
          if (midFade > 0.15) {
            const midInFar = farFade > 0.15;
            const mScale = midInFar ? 2.05 : 1.85;
            const mVScale = 0.24;
            const mGLen = 3.6;
            const mHLen = 0.72;
            const mHW = 0.42;

            const vW = 23.5 * Math.SQRT1_2;
            const tFlightW = (2 * vW) / EARTH_G;
            const rangeW = vW * tFlightW;
            const aW = -EARTH_G / (2 * vW * vW);
            const sWallX = clamp(Number(state.wallX ?? 44.5), 6, 85);
            const sWallH = clamp(Number(state.wallH ?? 9.5), 2, 22);
            const yAtWall = aW * sWallX * sWallX + sWallX;
            const hitsWall = sWallX <= rangeW + 0.05 && yAtWall < sWallH - 0.06;
            const tStopW = hitsWall ? clamp(sWallX / vW, 0, tFlightW) : tFlightW;
            const tW = Math.min(sumT % 4.2, tStopW);
            mainVecRig.update(new THREE.Vector3(vW * tW, Math.max(0, vW * tW - 0.5 * EARTH_G * tW * tW), 0.14), vW, vW - EARTH_G * tW, EARTH_G, {
              vScale: mVScale,
              gLen: mGLen,
              headLen: mHLen,
              headW: mHW,
              uS: mScale,
              minV: 0.35,
            });

            const tH = Math.min(sumT % 2.4, Math.sqrt((2 * 14) / EARTH_G));
            const hy = Math.max(0, 14 - 0.5 * EARTH_G * tH * tH);
            auxVecRig.update(new THREE.Vector3(18 * tH, hy, 0.14), 18, -EARTH_G * tH, EARTH_G, {
              vScale: mVScale,
              gLen: mGLen,
              headLen: mHLen,
              headW: mHW,
              uS: mScale,
              minV: 0.35,
            });

            if (state.dropSphere && !midInFar) {
              dropVecRig.update(new THREE.Vector3(0, hy, -0.1), 0, -EARTH_G * tH, EARTH_G, {
                vScale: 0.24,
                gLen: 3.4,
                headLen: 0.72,
                headW: 0.42,
                uS: 1.75,
                minV: 0.35,
              });
            }
          }

          if (farFade > 0.15) {
            const farG = clamp(Number(state.summaryFarG ?? MOON_G), MOON_G, EARTH_G);
            const vM = 18 * Math.SQRT1_2;
            const tFlightM = (2 * vM) / farG;
            const tM = clamp(sumT, 0, tFlightM);
            const mx = vM * tM;
            const my = Math.max(0, vM * tM - 0.5 * farG * tM * tM);
            const zoomF = clamp(liveDist / 135, 0.45, 1.15);
            const gRatio = (farG - MOON_G) / (EARTH_G - MOON_G);
            moonVecRig.update(new THREE.Vector3(mx, my, -0.25), vM, vM - farG * tM, farG, {
              vScale: 0.44 * zoomF,
              gLen: (3.2 + gRatio * 6.3) * zoomF,
              headLen: 1.45 * zoomF,
              headW: 0.82 * zoomF,
              uS: 4.2 * zoomF,
              minV: 0.35,
            });
          }
        }
      }
    }

    const scaleTier = inSummary
      ? refDist < 16
        ? 'near'
        : refDist < 110
          ? 'mid'
          : 'far'
      : inCart
        ? liveDist < 16
          ? 'near'
          : 'mid'
        : state.compareMoon || liveDist >= 110
          ? 'far'
          : 'mid';
    buildAxes(scaleTier);

    const fineOp = clamp(0.30 * (1 - (liveDist - 12) / 16), 0, 0.30);
    fineGrid.material.opacity = fineOp;
    fineGrid.visible = fineOp > 0.01;

    const nextNear = clamp(liveDist * 0.005, 0.05, 2.0);
    if (Math.abs(camera.near - nextNear) > 0.01) {
      camera.near = nextNear;
      camera.updateProjectionMatrix();
    }

    camera.position.copy(camState.curPos);
    camera.lookAt(camState.curLook);

    const camSettled =
      camState.curPos.distanceToSquared(tgtPos) < 1e-4 &&
      camState.curLook.distanceToSquared(camState.target) < 1e-4;

    renderer.render(scene, camera);

    const rectW = canvasEl.clientWidth || renderer.domElement.width;
    const rectH = canvasEl.clientHeight || renderer.domElement.height;
    const pinsProjected = pinsList.map((p) => {
      const isPhyPin = p.tags?.length && p.tags.every((t) => t.cat === 'phy');
      const contextHidden =
        inSummary ||
        (state.lens === 'maths' && isPhyPin) ||
        (p.id === 'cart_c' && !inCart) ||
        (p.id === 'line_delta' && (!state.showLine || inCart || m.isVertical)) ||
        (p.id === 'delta' && (inCart || !state.wall || m.isVertical)) ||
        (p.id === 'range' && (inCart || m.isVertical)) ||
        (p.id === 'tangent' && m.isVertical);
      if (contextHidden) return { id: p.id, x: 0, y: 0, visible: false };
      const [px, py, pz] = p.getPos(m);
      const vec = new THREE.Vector3(px, py, pz).project(camera);
      const visible = vec.z < 1 && vec.x > -0.96 && vec.x < 0.96 && vec.y > -0.94 && vec.y < 0.94;
      return {
        id: p.id,
        x: (vec.x * 0.5 + 0.5) * rectW,
        y: (-vec.y * 0.5 + 0.5) * rectH,
        visible,
      };
    });

    return {
      metrics: m,
      pinsProjected,
      camSettled,
      debug: {
        axisTier: scaleTier,
        camDist: liveDist,
        strobeCount: currentStrobeCount,
        obliqueVisible: Boolean(inCart && obliqueGroup.visible),
        summaryVisible: summaryGroup.visible,
        axesVisible: axesGroup.visible,
      },
    };
  }

  function getSceneDebug() {
    const liveDist = camState.curPos.distanceTo(camState.curLook);
    const curFarG = clamp(Number(lastSummaryFarG > 0 ? lastSummaryFarG : MOON_G), MOON_G, EARTH_G);
    const curFarV = 18 * Math.SQRT1_2;
    return {
      axisTier: builtAxisTier,
      camDist: liveDist,
      camTargetX: camState.curLook.x,
      camYaw: camState.yaw,
      camPitch: camState.pitch,
      camView: camState.view,
      strobeCount: currentStrobeCount,
      obliqueVisible: cartGroup.visible && obliqueGroup.visible,
      summaryVisible: summaryGroup.visible,
      summaryWallX: lastSummaryWallX,
      summaryWallBlocked: lastSummaryWallBlocked,
      summaryFarG: curFarG,
      summaryFarRange: (2 * curFarV * curFarV) / curFarG,
      sumTrolleyX: sumTrolley ? sumTrolley.group.position.x : 0,
      axesVisible: axesGroup.visible,
      vectorsVisible: mainVecRig.group.visible,
      auxVectorsVisible: auxVecRig.group.visible,
      moonVectorsVisible: moonVecRig.group.visible,
      dropVectorsVisible: dropVecRig.group.visible,
      mainVecZ: mainVecRig.lastOriginZ,
      vecLabels: mainVecRig.getLabels(),
      auxVecLabels: auxVecRig.getLabels(),
      moonVecG: moonVecRig.group.visible ? moonVecRig.lblG.lastTxt : '',
    };
  }

  function getPlanetState() {
    return {
      earthVisible: planetsGroup.visible && earthObj.group.visible,
      moonVisible: planetsGroup.visible && moonObj.group.visible,
      moonBallX: moonBallMesh.position.x,
      moonBallY: moonBallMesh.position.y,
    };
  }

  return { resize, setCameraView, setCustomOrbit, render, computeMetrics, getPlanetState, getSceneDebug };
}
