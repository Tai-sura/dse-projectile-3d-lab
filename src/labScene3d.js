import * as THREE from 'three';
import { EARTH_G, MOON_G, fmtSig } from './labData.js';
import { createEarthGroup, createMoonGroup } from './planetModels.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;

class ExactProjectileCurve extends THREE.Curve {
  constructor(vx0, vy0, h0, g, tSpan, z = 0) {
    super();
    this.vx0 = vx0;
    this.vy0 = vy0;
    this.h0 = h0;
    this.g = g;
    this.tSpan = Math.max(0.05, tSpan);
    this.z = z;
  }

  getPoint(u, target = new THREE.Vector3()) {
    const t = clamp01(u) * this.tSpan;
    const x = this.vx0 * t;
    const y = Math.max(0, this.h0 + this.vy0 * t - 0.5 * this.g * t * t);
    return target.set(x, y, this.z);
  }
}

export function computeMetrics(params) {
  const { u, theta, h0, wall, wallX, wallH, compareMoon, showLine, lineM = 0.28, lineD = 4.0, t } = params;
  const g = EARTH_G; // Unified HKDSE Earth gravity = 9.81 m s^-2
  const isVertical = Math.abs(theta - 90) < 0.05;

  let vx0, vy0, a, b, c, h, k, tPeak, tFlight, range;
  let yAtWall = null;
  let delta = null;
  let delta0 = null;
  let rootAlpha = 0;
  let rootBeta = 0;
  let vietaSum = 0;
  let vietaProd = 0;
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

  if (isVertical) {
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

    // Ground roots (y = 0), negative mathematical root alpha <= 0, & Vieta formulas
    delta0 = b * b - 4 * a * c;
    const sq0 = Math.sqrt(Math.max(0, delta0));
    rootAlpha = (-b + sq0) / (2 * a); // a < 0 => smaller magnitude / negative when h0 > 0
    rootBeta = (-b - sq0) / (2 * a);  // physical landing range >= 0
    vietaSum = -b / a;                // = 2h
    vietaProd = c / a;

    // Simultaneous straight line y = lineM * x + lineD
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
        if (Math.abs(yAtWall - wallH) <= 0.18) {
          wallStatus = 'grazing';
          clearedWall = true;
          hitWall = false;
        } else if (yAtWall > wallH + 0.18) {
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
        // Wall is beyond landing range: ball lands at x = range before reaching wall.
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
  const cy = Math.max(0, h0 + vy0 * tc - 0.5 * g * tc * tc);
  const vy = vy0 - g * tc;
  const speed = Math.hypot(vx0, vy);
  const phiDeg = isVertical ? (vy >= 0 ? 90 : -90) : (Math.atan2(vy, vx0) * 180) / Math.PI;

  const mass = 1.0;
  const ke = 0.5 * mass * speed * speed;
  const pe = mass * g * cy;
  const totalE = 0.5 * mass * u * u + mass * g * h0;

  // Moon comparison extent & synchronized dual-planet ball clock
  let moonRange = 0;
  let moonK = 0;
  let moonTFlight = 0;
  let moonX = 0;
  let moonY = h0;
  let moonVy = vy0;
  let tMoon = 0;
  if (compareMoon && !isVertical) {
    moonTFlight = (vy0 + Math.sqrt(Math.max(0, vy0 * vy0 + 2 * MOON_G * h0))) / MOON_G;
    moonRange = vx0 * moonTFlight;
    moonK = h0 + (vy0 * vy0) / (2 * MOON_G);
    tMoon = clamp(t, 0, moonTFlight);
    moonX = vx0 * tMoon;
    moonY = Math.max(0, h0 + vy0 * tMoon - 0.5 * MOON_G * tMoon * tMoon);
    moonVy = vy0 - MOON_G * tMoon;
  } else if (compareMoon && isVertical) {
    moonTFlight = (u + Math.sqrt(u * u + 2 * MOON_G * h0)) / MOON_G;
    moonK = h0 + (u * u) / (2 * MOON_G);
    tMoon = clamp(t, 0, moonTFlight);
    moonX = 0;
    moonY = Math.max(0, h0 + u * tMoon - 0.5 * MOON_G * tMoon * tMoon);
    moonVy = u - MOON_G * tMoon;
  }

  const tAnimMax = compareMoon ? Math.max(tStop, moonTFlight) : tStop;
  const moonSpeed = Math.hypot(vx0, moonVy);

  return {
    u,
    theta,
    h0,
    g,
    isVertical,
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
    wall,
    wallX,
    wallH,
    yAtWall,
    delta,
    delta0,
    rootAlpha,
    rootBeta,
    vietaSum,
    vietaProd,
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
    atWallImpact: hitWallAtWall && tc >= tStop - 2e-3,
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

function makeSpriteLabel(text, color = '#ffe59e', scaleW = 5.2, fontSize = 28) {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 80;
  const ctx = c.getContext('2d');
  ctx.font = `700 ${fontSize}px "Noto Sans HK", "PingFang HK", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.fillText(text, 160, 40);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(scaleW, scaleW * 0.25, 1);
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

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.2, 950);

  const camState = {
    view: '3d',
    yaw: -0.32,
    pitch: 0.21,
    dist: 42,
    target: new THREE.Vector3(20, 9.5, 0),
    curPos: new THREE.Vector3(8, 18, 42),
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

  // Floor Grid (wide enough for 200 m Moon range!)
  const grid = new THREE.GridHelper(320, 32, 0x38bdf8, 0x132744);
  grid.position.set(110, -0.02, 0);
  grid.material.transparent = true;
  grid.material.opacity = 0.30;
  scene.add(grid);

  // Axes Group (rebuilt dynamically for normal ~110 m vs Moon ~230 m scale)
  const axesGroup = new THREE.Group();
  scene.add(axesGroup);
  const axisBlueMat = new THREE.MeshBasicMaterial({ color: '#60b8ff' });
  const axisTickMat = new THREE.MeshBasicMaterial({ color: '#3b82f6', transparent: true, opacity: 0.72 });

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

  let builtAxisKey = '';
  function buildAxes(isMoonScale, negXExtent = -4) {
    const minX = negXExtent < -5 ? Math.max(-48, Math.floor(negXExtent - 3)) : -4;
    const axisKey = `${isMoonScale}_${minX}`;
    if (builtAxisKey === axisKey) return;
    builtAxisKey = axisKey;
    while (axesGroup.children.length > 0) {
      const ch = axesGroup.children[0];
      axesGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }

    const maxX = isMoonScale ? 235 : 105;
    const maxY = isMoonScale ? 72 : 42;
    const stepX = isMoonScale ? 25 : 10;
    const stepY = isMoonScale ? 15 : 5;
    const rMain = isMoonScale ? 0.20 : 0.11;
    const lblW = isMoonScale ? 9.5 : 5.2;

    addSeg(axesGroup, new THREE.Vector3(minX, 0, 0), new THREE.Vector3(maxX, 0, 0), rMain, axisBlueMat);
    addSeg(axesGroup, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, maxY, 0), rMain, axisBlueMat);

    if (minX <= -10) {
      for (let nx = -stepX; nx >= minX + 2; nx -= stepX) {
        addSeg(axesGroup, new THREE.Vector3(nx, -0.45, 0), new THREE.Vector3(nx, 0.45, 0), rMain * 0.55, axisTickMat);
        const lbl = makeSpriteLabel(`${nx}`, '#a78bfa', lblW * 0.78, 26);
        lbl.position.set(nx, isMoonScale ? -2.4 : -1.35, 0);
        axesGroup.add(lbl);
      }
    }

    const xCone = new THREE.Mesh(new THREE.ConeGeometry(rMain * 3.2, rMain * 9.0, 12), axisBlueMat);
    xCone.position.set(maxX + rMain * 4.5, 0, 0);
    xCone.rotation.z = -Math.PI * 0.5;
    axesGroup.add(xCone);
    const xTitle = makeSpriteLabel('x / m', '#93c5fd', lblW * 1.15, 32);
    xTitle.position.set(maxX + lblW * 0.6, 1.4, 0);
    axesGroup.add(xTitle);

    const yCone = new THREE.Mesh(new THREE.ConeGeometry(rMain * 3.2, rMain * 9.0, 12), axisBlueMat);
    yCone.position.set(0, maxY + rMain * 4.5, 0);
    axesGroup.add(yCone);
    const yTitle = makeSpriteLabel('y / m', '#93c5fd', lblW * 1.15, 32);
    yTitle.position.set(0, maxY + lblW * 0.42, 0);
    axesGroup.add(yTitle);

    for (let x = stepX; x <= maxX - 5; x += stepX) {
      addSeg(axesGroup, new THREE.Vector3(x, -0.45, 0), new THREE.Vector3(x, 0.45, 0), rMain * 0.55, axisTickMat);
      const lbl = makeSpriteLabel(`${x}`, '#8ac2ff', lblW * 0.78, 26);
      lbl.position.set(x, isMoonScale ? -2.4 : -1.35, 0);
      axesGroup.add(lbl);
    }
    for (let y = stepY; y <= maxY - 5; y += stepY) {
      addSeg(axesGroup, new THREE.Vector3(-0.45, y, 0), new THREE.Vector3(0.45, y, 0), rMain * 0.55, axisTickMat);
      const lbl = makeSpriteLabel(`${y}`, '#8ac2ff', lblW * 0.78, 26);
      lbl.position.set(isMoonScale ? -4.2 : -2.1, y, 0);
      axesGroup.add(lbl);
    }
  }

  // Layers
  const mathsGroup = new THREE.Group();
  const physicsGroup = new THREE.Group();
  const topicGroup = new THREE.Group();
  scene.add(mathsGroup);
  scene.add(physicsGroup);
  scene.add(topicGroup);

  let lastTopicKey = '';
  function clearTopicGroup() {
    while (topicGroup.children.length > 0) {
      const ch = topicGroup.children[0];
      topicGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
      if (ch.material) {
        if (ch.material.map) ch.material.map.dispose();
        ch.material.dispose();
      }
    }
  }

  function rebuildTopicOverlay(state, m) {
    const ov = state.topicOverlay;
    if (!ov) {
      if (lastTopicKey !== '') {
        clearTopicGroup();
        lastTopicKey = '';
      }
      return;
    }
    const key =
      ov.type === 'trig3d'
        ? `trig3d_${ov.azimDeg}_${m.cur.x.toFixed(2)}_${m.cur.y.toFixed(2)}_${m.cur.vy.toFixed(2)}`
        : JSON.stringify(ov);
    if (key === lastTopicKey) return;
    lastTopicKey = key;
    clearTopicGroup();

    if (ov.type === 'transform' && ov.refParams) {
      const refM = computeMetrics({ ...ov.refParams, t: 0 });
      if (!refM.isVertical) {
        const pts = [];
        for (let i = 0; i <= 50; i++) {
          const tt = (i / 50) * refM.tFlight;
          pts.push(new THREE.Vector3(refM.vx0 * tt, Math.max(0, refM.h0 + refM.vy0 * tt - 0.5 * EARTH_G * tt * tt), -0.18));
        }
        const refLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineDashedMaterial({ color: '#f59e0b', dashSize: 0.75, gapSize: 0.45 })
        );
        refLine.computeLineDistances();
        topicGroup.add(refLine);
        const vDot = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 14), new THREE.MeshBasicMaterial({ color: '#f59e0b' }));
        vDot.position.set(refM.h, refM.k, -0.18);
        topicGroup.add(vDot);
        const lbl = makeSpriteLabel('基準 f(x)', '#fbbf24', 7.4, 22);
        lbl.position.set(refM.h, refM.k + 2.0, -0.18);
        topicGroup.add(lbl);
      }
    } else if (ov.type === 'circle') {
      const { xc = 24, yc = 14, r = 6, lineM = 0.4, lineD = 6 } = ov;
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.16, 10, 72),
        new THREE.MeshBasicMaterial({ color: '#38bdf8' })
      );
      ring.position.set(xc, yc, 0.14);
      topicGroup.add(ring);
      const centerDot = new THREE.Mesh(new THREE.SphereGeometry(0.36, 12, 12), new THREE.MeshBasicMaterial({ color: '#7dd3fc' }));
      centerDot.position.set(xc, yc, 0.14);
      topicGroup.add(centerDot);

      const xMin = Math.min(-2, xc - r - 6);
      const xMax = Math.max(46, xc + r + 8);
      addSeg(
        topicGroup,
        new THREE.Vector3(xMin, lineM * xMin + lineD, 0.14),
        new THREE.Vector3(xMax, lineM * xMax + lineD, 0.14),
        0.11,
        new THREE.MeshBasicMaterial({ color: '#e879f9' })
      );

      const A = 1 + lineM * lineM;
      const B = 2 * (lineM * (lineD - yc) - xc);
      const C = xc * xc + (lineD - yc) * (lineD - yc) - r * r;
      const disc = B * B - 4 * A * C;
      if (Math.abs(disc) <= 1e-4) {
        const tx = -B / (2 * A);
        const ty = lineM * tx + lineD;
        const tDot = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 14), new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
        tDot.position.set(tx, ty, 0.16);
        topicGroup.add(tDot);
        addSeg(
          topicGroup,
          new THREE.Vector3(xc, yc, 0.15),
          new THREE.Vector3(tx, ty, 0.15),
          0.11,
          new THREE.MeshBasicMaterial({ color: '#34d399' })
        );
        // Right-angle marker at tangent point
        const uRad = new THREE.Vector2(xc - tx, yc - ty).normalize().multiplyScalar(1.2);
        const uTan = new THREE.Vector2(1, lineM).normalize().multiplyScalar(1.2);
        const pA = new THREE.Vector3(tx + uRad.x, ty + uRad.y, 0.16);
        const pB = new THREE.Vector3(tx + uRad.x + uTan.x, ty + uRad.y + uTan.y, 0.16);
        const pC = new THREE.Vector3(tx + uTan.x, ty + uTan.y, 0.16);
        const raLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([pA, pB, pC]),
          new THREE.LineBasicMaterial({ color: '#34d399' })
        );
        topicGroup.add(raLine);
        const lbl = makeSpriteLabel('切線 ⊥ 半徑', '#6ee7b7', 8.4, 22);
        lbl.position.set((xc + tx) * 0.5, (yc + ty) * 0.5 + 1.8, 0.16);
        topicGroup.add(lbl);
      } else if (disc > 1e-4) {
        const sq = Math.sqrt(disc);
        [(-B + sq) / (2 * A), (-B - sq) / (2 * A)].forEach((px) => {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.44, 12, 12), new THREE.MeshBasicMaterial({ color: '#e879f9' }));
          dot.position.set(px, lineM * px + lineD, 0.16);
          topicGroup.add(dot);
        });
      }
    } else if (ov.type === 'trig3d') {
      const psi = THREE.MathUtils.degToRad(ov.azimDeg ?? 30);
      const sc = 0.3;
      const ox = m.cur.x;
      const oy = m.cur.y;
      const vx3 = m.cur.vx * sc * Math.cos(psi);
      const vz3 = m.cur.vx * sc * Math.sin(psi);
      const vy3 = m.cur.vy * sc;
      const p0 = new THREE.Vector3(ox, oy, 0.12);
      const pProj = new THREE.Vector3(ox + vx3, oy, 0.12 + vz3);
      const pTip = new THREE.Vector3(ox + vx3, oy + vy3, 0.12 + vz3);
      addSeg(topicGroup, p0, pTip, 0.13, new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
      addSeg(topicGroup, p0, pProj, 0.12, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
      if (Math.abs(vy3) > 0.1) {
        const dropLine = new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([pProj, pTip]),
          new THREE.LineDashedMaterial({ color: '#fb7185', dashSize: 0.4, gapSize: 0.25 })
        );
        dropLine.computeLineDistances();
        topicGroup.add(dropLine);
      }
      const lbl = makeSpriteLabel('水平投影 / 傾角 φ', '#7dd3fc', 9.0, 22);
      lbl.position.set(pProj.x, Math.max(1.5, pProj.y - 1.6), pProj.z);
      topicGroup.add(lbl);
    } else if (ov.type === 'mission') {
      const minR = ov.minR ?? 50;
      const maxR = ov.maxR ?? 55;
      const pad = new THREE.Mesh(
        new THREE.PlaneGeometry(maxR - minR, 4.8),
        new THREE.MeshBasicMaterial({ color: '#34d399', transparent: true, opacity: 0.34, side: THREE.DoubleSide })
      );
      pad.rotation.x = -Math.PI * 0.5;
      pad.position.set((minR + maxR) * 0.5, 0.05, 0);
      topicGroup.add(pad);
      addSeg(topicGroup, new THREE.Vector3(minR, 0.08, -2.4), new THREE.Vector3(minR, 0.08, 2.4), 0.12, new THREE.MeshBasicMaterial({ color: '#34d399' }));
      addSeg(topicGroup, new THREE.Vector3(maxR, 0.08, -2.4), new THREE.Vector3(maxR, 0.08, 2.4), 0.12, new THREE.MeshBasicMaterial({ color: '#34d399' }));
      const lbl = makeSpriteLabel('🎯 目標區 50–55 m', '#6ee7b7', 9.2, 22);
      lbl.position.set((minR + maxR) * 0.5, 2.4, 0);
      topicGroup.add(lbl);
    } else if (ov.type === 'lesson304560') {
      const lu = ov.u ?? 28;
      const scIdx = ov.sceneIdx ?? 0;
      const lh0 = scIdx === 5 ? (ov.h0Val ?? 6) : 0;
      const stretchS = clamp(ov.stretchS ?? 1.0, 1.0, 3.0);
      const m30 = computeMetrics({ u: lu, theta: 30, h0: lh0, wall: false, compareMoon: false, t: 0 });
      const m45 = computeMetrics({ u: lu, theta: 45, h0: lh0, wall: false, compareMoon: false, t: 0 });
      const m60 = computeMetrics({ u: lu, theta: 60, h0: lh0, wall: false, compareMoon: false, t: 0 });

      const drawLessonCurve = (cm, col, opacity = 0.9, rad = 0.22, yMult = 1.0, dashed = false, z = 0.05) => {
        if (dashed) {
          const pts = [];
          for (let i = 0; i <= 60; i++) {
            const tt = (i / 60) * cm.tFlight;
            const py = Math.max(0, yMult * (cm.h0 + cm.vy0 * tt - 0.5 * EARTH_G * tt * tt));
            pts.push(new THREE.Vector3(cm.vx0 * tt, py, z));
          }
          const line = new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineDashedMaterial({ color: col, dashSize: 1.1, gapSize: 0.55, transparent: true, opacity })
          );
          line.computeLineDistances();
          topicGroup.add(line);
          return;
        }
        class ScaledCurve extends THREE.Curve {
          getPoint(u01, tgt = new THREE.Vector3()) {
            const tt = clamp01(u01) * cm.tFlight;
            const px = cm.vx0 * tt;
            const py = Math.max(0, yMult * (cm.h0 + cm.vy0 * tt - 0.5 * EARTH_G * tt * tt));
            return tgt.set(px, py, z);
          }
        }
        const mesh = new THREE.Mesh(
          new THREE.TubeGeometry(new ScaledCurve(), 90, rad, 8, false),
          new THREE.MeshBasicMaterial({ color: col, transparent: opacity < 0.99, opacity })
        );
        topicGroup.add(mesh);
      };

      const addPin = (px, py, col, text, yOff = 2.0, z = 0.14) => {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.1, 0.15, 10, 28), new THREE.MeshBasicMaterial({ color: col }));
        ring.rotation.x = Math.PI * 0.5;
        ring.position.set(px, Math.max(0.08, py), z);
        topicGroup.add(ring);
        if (text) {
          const sp = makeSpriteLabel(text, col, 9.6, 22);
          sp.position.set(px, py + yOff, z);
          topicGroup.add(sp);
        }
      };

      if (scIdx === 0) {
        drawLessonCurve(m30, '#38bdf8', 0.92, 0.22);
        drawLessonCurve(m45, '#fbbf24', 0.92, 0.22);
        drawLessonCurve(m60, '#34d399', 0.92, 0.22);
        [
          { deg: 30, cm: m30, col: '#38bdf8' },
          { deg: 45, cm: m45, col: '#fbbf24' },
          { deg: 60, cm: m60, col: '#34d399' },
        ].forEach((it) => {
          const lbl = makeSpriteLabel(`${it.deg}°: a=${fmtSig(it.cm.a)}`, it.col, 8.6, 22);
          lbl.position.set(it.cm.h, it.cm.k + 2.2, 0.15);
          topicGroup.add(lbl);
        });
      } else if (scIdx === 1) {
        drawLessonCurve(m30, '#38bdf8', 0.86, 0.2);
        drawLessonCurve(m45, '#fbbf24', 0.86, 0.2);
        drawLessonCurve(m60, '#34d399', 0.86, 0.2);
        addPin(0, 0.08, '#f8fafc', '(0, 0)', 2.4);
        addPin(m30.range, 0.08, '#fb7185', `30° & 60° 共根 (${fmtSig(m30.range)}, 0)`, 3.2);
        addPin(m45.range, 0.08, '#fbbf24', `45° (${fmtSig(m45.range)}, 0)`, 2.2);
      } else if (scIdx === 2) {
        drawLessonCurve(m30, '#38bdf8', 0.85, 0.2);
        drawLessonCurve(m45, '#fbbf24', 0.85, 0.2);
        drawLessonCurve(m60, '#34d399', 0.85, 0.2);
        [
          { mult: '1×', cm: m30, col: '#38bdf8' },
          { mult: '2×', cm: m45, col: '#fbbf24' },
          { mult: '3×', cm: m60, col: '#34d399' },
        ].forEach((it) => {
          const vDot = new THREE.Mesh(new THREE.OctahedronGeometry(0.75, 0), new THREE.MeshBasicMaterial({ color: it.col }));
          vDot.position.set(it.cm.h, it.cm.k, 0.14);
          topicGroup.add(vDot);
          const symPts = [new THREE.Vector3(it.cm.h, 0, 0.05), new THREE.Vector3(it.cm.h, it.cm.k, 0.05)];
          const sym = new THREE.Line(new THREE.BufferGeometry().setFromPoints(symPts), new THREE.LineDashedMaterial({ color: it.col, dashSize: 0.7, gapSize: 0.45 }));
          sym.computeLineDistances();
          topicGroup.add(sym);
          const hPts = [new THREE.Vector3(0, it.cm.k, 0.05), new THREE.Vector3(it.cm.h, it.cm.k, 0.05)];
          const hLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(hPts), new THREE.LineDashedMaterial({ color: it.col, dashSize: 0.8, gapSize: 0.5, transparent: true, opacity: 0.55 }));
          hLine.computeLineDistances();
          topicGroup.add(hLine);
          const lbl = makeSpriteLabel(`${it.mult} V(${fmtSig(it.cm.h)}, ${fmtSig(it.cm.k)})`, it.col, 9.6, 22);
          lbl.position.set(it.cm.h, it.cm.k + 2.1, 0.16);
          topicGroup.add(lbl);
        });
      } else if (scIdx === 3) {
        drawLessonCurve(m45, '#fbbf24', 0.16, 0.13);
        drawLessonCurve(m30, '#38bdf8', 0.92, 0.23);
        drawLessonCurve(m60, '#34d399', 0.95, 0.24);
        addSeg(topicGroup, new THREE.Vector3(m30.h, m30.k, 0.14), new THREE.Vector3(m60.h, m60.k, 0.14), 0.14, new THREE.MeshBasicMaterial({ color: '#fb7185' }));
        addPin(m30.range, 0.08, '#fb7185', `同根 x=${fmtSig(m30.range)}m`, 2.6);
        const ratioLbl = makeSpriteLabel(`y₆₀° = 3 × y₃₀° (${fmtSig(m30.k)} → ${fmtSig(m60.k)})`, '#fda4af', 11.4, 22);
        ratioLbl.position.set(m30.h, (m30.k + m60.k) * 0.55, 0.2);
        topicGroup.add(ratioLbl);
      } else if (scIdx === 4) {
        drawLessonCurve(m30, '#38bdf8', 0.72, 0.16, 1.0, true, 0.02);
        drawLessonCurve(m60, '#34d399', 0.65, 0.16, 1.0, true, 0.02);
        drawLessonCurve(m30, '#fbbf24', 1.0, 0.28, stretchS, false, 0.1);
        [0.25, 0.5, 0.75].forEach((fracX) => {
          const tt = fracX * m30.tFlight;
          const px = m30.vx0 * tt;
          const yBase = m30.vy0 * tt - 0.5 * EARTH_G * tt * tt;
          const yTop = stretchS * yBase;
          if (yTop > yBase + 0.3) {
            addSeg(topicGroup, new THREE.Vector3(px, yBase, 0.12), new THREE.Vector3(px, yTop, 0.12), 0.11, new THREE.MeshBasicMaterial({ color: '#34d399' }));
          }
        });
        addPin(0, 0.08, '#fb7185', '釘死 (0, 0)', 2.4);
        addPin(m30.range, 0.08, '#fb7185', `釘死 (${fmtSig(m30.range)}, 0)`, 2.8);
        const kCur = m30.k * stretchS;
        const stLbl = makeSpriteLabel(`s = ${stretchS.toFixed(2)}× · 頂點高 ${fmtSig(kCur)}m`, '#fde68a', 10.6, 22);
        stLbl.position.set(m30.h, kCur + 2.4, 0.18);
        topicGroup.add(stLbl);
      } else if (scIdx === 5) {
        if (lh0 > 0.2) {
          const plat = new THREE.Mesh(new THREE.BoxGeometry(3.2, lh0, 3.2), new THREE.MeshBasicMaterial({ color: '#1e3a5f', transparent: true, opacity: 0.65 }));
          plat.position.set(-1.1, lh0 * 0.5, 0);
          topicGroup.add(plat);
        }
        drawLessonCurve(m30, '#38bdf8', 0.92, 0.22);
        drawLessonCurve(m60, '#34d399', 0.92, 0.22);
        addPin(m30.range, 0.08, '#38bdf8', `30°: ${fmtSig(m30.range)}m`, 2.8);
        addPin(m60.range, 0.08, '#34d399', `60°: ${fmtSig(m60.range)}m`, 2.2);
        const deltaR = Math.abs(m30.range - m60.range);
        if (deltaR > 0.3) {
          addSeg(topicGroup, new THREE.Vector3(m60.range, 0.12, 0.14), new THREE.Vector3(m30.range, 0.12, 0.14), 0.15, new THREE.MeshBasicMaterial({ color: '#fb7185' }));
          const spLbl = makeSpriteLabel(`落點分裂！ΔR = ${fmtSig(deltaR)} m`, '#fda4af', 10.4, 22);
          spLbl.position.set((m30.range + m60.range) * 0.5, 5.2, 0.2);
          topicGroup.add(spLbl);
        }
      }
    }
  }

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

  // Maths overlays
  const vertexMarker = new THREE.Mesh(new THREE.OctahedronGeometry(0.60, 0), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  mathsGroup.add(vertexMarker);
  const symLineMat = new THREE.LineDashedMaterial({ color: '#38bdf8', dashSize: 0.7, gapSize: 0.45, transparent: true, opacity: 0.72 });
  const symGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 20, 0)]);
  const symLine = new THREE.Line(symGeo, symLineMat);
  mathsGroup.add(symLine);

  const tangentGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-2, 0, 0), new THREE.Vector3(2, 0, 0)]);
  const tangentLine = new THREE.Line(tangentGeo, new THREE.LineBasicMaterial({ color: '#facc15' }));
  mathsGroup.add(tangentLine);

  // Physics vector arrows
  const arrowVx = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 4, 0x38bdf8, 0.85, 0.48);
  const arrowVy = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 4, 0xf97316, 0.85, 0.48);
  const arrowVnet = new THREE.ArrowHelper(new THREE.Vector3(1, 1, 0), new THREE.Vector3(), 5, 0xfbbf24, 0.95, 0.55);
  const arrowG = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 3.2, 0xf43f5e, 0.8, 0.45);
  physicsGroup.add(arrowVx, arrowVy, arrowVnet, arrowG);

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

  // Realistic 3D Planetary Lighting & Earth/Moon Comparison Models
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
  const earthTitle = makeSpriteLabel('🌍 地球 g=9.81 m s⁻²', '#fde68a', 18, 28);
  earthTitle.position.set(0, 14.5, 0);
  earthObj.group.add(earthTitle);
  planetsGroup.add(earthObj.group);

  const moonObj = createMoonGroup(15.0);
  const moonTitle = makeSpriteLabel('🌕 月球 g=1.62 m s⁻²', '#93c5fd', 20, 28);
  moonTitle.position.set(0, 18.5, 0);
  moonObj.group.add(moonTitle);
  planetsGroup.add(moonObj.group);

  // Live Moon Sphere + Glow Halo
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
    camState.dist = clamp(camState.dist + e.deltaY * 0.045, 14, 340);
    onInteract?.();
  }, { passive: false });

  let lastCurveKey = '';

  function rebuildCurves(state, m) {
    const curveKey = `${state.u.toFixed(2)}_${state.theta.toFixed(1)}_${state.h0.toFixed(1)}_${state.compareAngles}_${state.compareMoon}_${state.dropSphere}_${state.wall}_${state.wallX}_${state.wallH}_${state.showRoots}_${state.showLine}_${(state.lineM ?? 0).toFixed(4)}_${(state.lineD ?? 0).toFixed(5)}`;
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

    // Exact Analytical Curve (zero Catmull-Rom interpolation drift!)
    const tubeR = state.compareMoon ? 0.24 : 0.16;
    const exactCurve = m.isVertical
      ? new THREE.LineCurve3(new THREE.Vector3(0, m.h0, 0), new THREE.Vector3(0, Math.max(m.h0 + 0.2, m.k), 0))
      : new ExactProjectileCurve(m.vx0, m.vy0, m.h0, EARTH_G, m.tStop, 0);

    ghostTrailMesh = new THREE.Mesh(
      new THREE.TubeGeometry(exactCurve, MAX_SEG, tubeR * 0.52, 6, false),
      new THREE.MeshBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.25 })
    );
    scene.add(ghostTrailMesh);

    trajCoreMesh = new THREE.Mesh(new THREE.TubeGeometry(exactCurve, MAX_SEG, tubeR, 8, false), trajCoreMat);
    scene.add(trajCoreMesh);

    trajHaloMesh = new THREE.Mesh(new THREE.TubeGeometry(exactCurve, MAX_SEG, tubeR * 2.5, 8, false), trajHaloMat);
    scene.add(trajHaloMesh);

    // 30° & 60° Exact Analytical Curves + Core Maths Labels
    if (state.compareAngles && !m.isVertical && state.topicOverlay?.type !== 'lesson304560') {
      [
        { deg: 30, col: '#38bdf8' },
        { deg: 60, col: '#34d399' },
      ].forEach((alt) => {
        const altM = computeMetrics({ ...state, theta: alt.deg, wall: false, compareMoon: false, t: 0 });
        const altCurve = new ExactProjectileCurve(altM.vx0, altM.vy0, altM.h0, EARTH_G, altM.tFlight, 0);
        const mesh = new THREE.Mesh(
          new THREE.TubeGeometry(altCurve, 84, tubeR * 0.78, 8, false),
          new THREE.MeshBasicMaterial({ color: alt.col, transparent: true, opacity: 0.80 })
        );
        compGroup.add(mesh);

        const lbl = makeSpriteLabel(`${alt.deg}° V(${fmtSig(altM.h)}, ${fmtSig(altM.k)}) · R=${fmtSig(altM.range)}m`, alt.col, 9.6, 22);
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

    // Moon g = 1.62 Exact Analytical Trajectory (~200 m full arc!)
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

    // Roots & Negative-Root Dashed Extension (x < 0) + Wall Inequality Safe Interval
    if (state.showRoots && !m.isVertical) {
      if (m.rootAlpha < -0.25) {
        const negPts = [];
        for (let i = 0; i <= 40; i++) {
          const rx = lerp(m.rootAlpha, 0, i / 40);
          const ry = Math.max(0, m.a * rx * rx + m.b * rx + m.c);
          negPts.push(new THREE.Vector3(rx, ry, 0.02));
        }
        const negGeo = new THREE.BufferGeometry().setFromPoints(negPts);
        const negLine = new THREE.Line(
          negGeo,
          new THREE.LineDashedMaterial({ color: '#c084fc', dashSize: 0.75, gapSize: 0.45 })
        );
        negLine.computeLineDistances();
        compGroup.add(negLine);

        const alphaDot = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 16), new THREE.MeshBasicMaterial({ color: '#c084fc' }));
        alphaDot.position.set(m.rootAlpha, 0, 0.05);
        compGroup.add(alphaDot);
        const alphaLbl = makeSpriteLabel(`α=${fmtSig(m.rootAlpha)}m (物理捨去)`, '#d8b4fe', 9.2, 23);
        alphaLbl.position.set(m.rootAlpha, 2.2, 0.1);
        compGroup.add(alphaLbl);
      }

      const betaDot = new THREE.Mesh(new THREE.SphereGeometry(0.45, 16, 16), new THREE.MeshBasicMaterial({ color: '#34d399' }));
      betaDot.position.set(m.rootBeta, 0, 0.05);
      compGroup.add(betaDot);
      const betaLbl = makeSpriteLabel(`β=${fmtSig(m.rootBeta)}m`, '#6ee7b7', 6.4, 24);
      betaLbl.position.set(m.rootBeta, -1.8, 0.1);
      compGroup.add(betaLbl);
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

    // Simultaneous Straight Line y = mx + d + Intersection Markers
    if (state.showLine && !m.isVertical) {
      const mL = state.lineM ?? 0.28;
      const dL = state.lineD ?? 4.0;
      const xMin = state.showRoots && m.rootAlpha < -0.5 ? m.rootAlpha - 2 : -4;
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
      const labelX = clamp(Math.min(xMax - 5, m.h + 10), 4, Math.max(12, xMax - 5));
      const labelY = clamp(mL * labelX + dL + 2.0, 2.2, Math.max(11, m.k + 4));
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
    else if (v === '3d') { camState.yaw = -0.32; camState.pitch = 0.21; }
    else if (v === 'landing') { camState.yaw = -0.52; camState.pitch = 0.28; }
  }

  function setCustomOrbit(yaw, pitch) {
    camState.view = 'autoOrbit';
    camState.yaw = yaw;
    camState.pitch = clamp(pitch, -0.1, 1.32);
  }

  function render(state, pinsList, instantCam = false) {
    const m = computeMetrics(state);
    const negXExt = state.showRoots && !m.isVertical && m.rootAlpha < -0.5 ? m.rootAlpha : -4;
    buildAxes(Boolean(state.compareMoon), negXExt);
    rebuildCurves(state, m);

    const frac = clamp01(m.cur.t / Math.max(0.05, m.tStop));
    if (trajCoreMesh && trajHaloMesh) {
      if (m.isVertical) {
        const maxH = Math.max(0.1, m.k - m.h0);
        const hFrac = clamp01((m.cur.y - m.h0) / maxH);
        const idxTotalCore = trajCoreMesh.geometry.index ? trajCoreMesh.geometry.index.count : trajCoreMesh.geometry.attributes.position.count;
        const idxTotalHalo = trajHaloMesh.geometry.index ? trajHaloMesh.geometry.index.count : trajHaloMesh.geometry.attributes.position.count;
        const drawFrac = Math.max(0.02, Math.max(hFrac, frac > 0.5 ? hFrac : hFrac));
        trajCoreMesh.geometry.setDrawRange(0, Math.floor(idxTotalCore * (frac > 0.01 ? Math.max(drawFrac, 0.02) : 0)));
        trajHaloMesh.geometry.setDrawRange(0, Math.floor(idxTotalHalo * (frac > 0.01 ? Math.max(drawFrac, 0.02) : 0)));
      } else {
        const idxTotalCore = trajCoreMesh.geometry.index ? trajCoreMesh.geometry.index.count : trajCoreMesh.geometry.attributes.position.count;
        const idxTotalHalo = trajHaloMesh.geometry.index ? trajHaloMesh.geometry.index.count : trajHaloMesh.geometry.attributes.position.count;
        trajCoreMesh.geometry.setDrawRange(0, Math.floor(idxTotalCore * frac));
        trajHaloMesh.geometry.setDrawRange(0, Math.floor(idxTotalHalo * frac));
      }
    }

    compGroup.children.forEach((ch) => {
      if (ch.name === 'dropBall') {
        ch.position.set(0, Math.max(0, state.h0 - 0.5 * EARTH_G * m.cur.t * m.cur.t), -0.1);
      }
    });

    // Update 3D Earth & Moon globes and live dual-launch Moon sphere
    planetsGroup.visible = Boolean(state.compareMoon);
    if (planetsGroup.visible) {
      earthObj.group.position.set(Math.max(28, m.range * 0.72), Math.max(32, m.k + 22), -26);
      moonObj.group.position.set(
        m.isVertical ? 54 : clamp(m.moonRange * 0.68, 95, 195),
        clamp(m.moonK * 1.15, 48, 86),
        -34
      );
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

    ballMesh.position.set(m.cur.x, m.cur.y, 0);
    ballHalo.position.set(m.cur.x, m.cur.y, 0);
    const ballSc = state.compareMoon ? 1.85 : 1.0;
    ballMesh.scale.setScalar(ballSc);
    ballHalo.scale.set(3.8 * ballSc, 3.8 * ballSc, 1);

    const ov = state.topicOverlay;
    const inLesson = ov?.type === 'lesson304560';

    compGroup.visible = !inLesson;
    if (trajCoreMesh) trajCoreMesh.visible = !inLesson;
    if (trajHaloMesh) trajHaloMesh.visible = !inLesson;
    if (ghostTrailMesh) ghostTrailMesh.visible = !inLesson;
    ballMesh.visible = !inLesson;
    ballHalo.visible = !inLesson;

    cliffMesh.visible = !inLesson && state.h0 > 0.2;
    cliffWire.visible = cliffMesh.visible;
    if (cliffMesh.visible) {
      cliffMesh.scale.set(1, state.h0, 1);
      cliffMesh.position.set(-1.1, state.h0 * 0.5, 0);
      cliffWire.scale.set(1, state.h0, 1);
      cliffWire.position.set(-1.1, state.h0 * 0.5, 0);
    }

    const showMaths = !inLesson && (state.lens === 'maths' || state.lens === 'fusion');
    const showPhys = !inLesson && (state.lens === 'physics' || state.lens === 'fusion');
    mathsGroup.visible = showMaths;
    physicsGroup.visible = showPhys;

    if (showMaths) {
      const vxClamped = clamp(m.h, 0, 220);
      const vyClamped = clamp(m.k, 0.2, 65);
      vertexMarker.position.set(vxClamped, vyClamped, 0.05);
      symGeo.setFromPoints([new THREE.Vector3(vxClamped, 0, -0.05), new THREE.Vector3(vxClamped, vyClamped + 2.5, -0.05)]);
      symLine.computeLineDistances();

      if (m.isVertical) {
        tangentGeo.setFromPoints([
          new THREE.Vector3(0, Math.max(0, m.cur.y - 2.5), 0.1),
          new THREE.Vector3(0, m.cur.y + 2.5, 0.1),
        ]);
      } else {
        const slope = 2 * m.a * m.cur.x + m.b;
        const tanLen = 3.2;
        const norm = Math.hypot(1, slope);
        const tx = (1 / norm) * tanLen;
        const ty = (slope / norm) * tanLen;
        tangentGeo.setFromPoints([
          new THREE.Vector3(m.cur.x - tx, m.cur.y - ty, 0.1),
          new THREE.Vector3(m.cur.x + tx, m.cur.y + ty, 0.1),
        ]);
      }
    }

    if (showPhys) {
      const vScale = state.compareMoon ? 0.34 : 0.22;
      const origin = new THREE.Vector3(m.cur.x, m.cur.y, 0.12);

      arrowVx.visible = m.cur.vx > 0.2;
      if (arrowVx.visible) {
        arrowVx.position.copy(origin);
        arrowVx.setDirection(new THREE.Vector3(1, 0, 0));
        arrowVx.setLength(Math.max(0.8, m.cur.vx * vScale), 0.7, 0.4);
      }

      const vyAbs = Math.abs(m.cur.vy);
      arrowVy.visible = vyAbs > 0.35;
      if (arrowVy.visible) {
        arrowVy.position.copy(origin);
        arrowVy.setDirection(new THREE.Vector3(0, m.cur.vy >= 0 ? 1 : -1, 0));
        arrowVy.setLength(Math.max(0.8, vyAbs * vScale), 0.7, 0.4);
      }

      arrowVnet.visible = m.cur.speed > 0.35;
      if (arrowVnet.visible) {
        arrowVnet.position.copy(origin);
        arrowVnet.setDirection(new THREE.Vector3(m.cur.vx, m.cur.vy, 0).normalize());
        arrowVnet.setLength(Math.max(1.0, m.cur.speed * vScale), 0.8, 0.45);
      }

      arrowG.position.copy(origin);
      arrowG.setLength(state.compareMoon ? 4.8 : 3.2, 0.65, 0.38);
    }

    // Wall visibility & 4-state tint
    wallGroup.visible = Boolean(state.wall);
    if (state.wall) {
      wallBox.scale.set(1, state.wallH, 1);
      wallBox.position.set(state.wallX, state.wallH * 0.5, 0);
      wallEdges.scale.set(1, state.wallH, 1);
      wallEdges.position.set(state.wallX, state.wallH * 0.5, 0);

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

    landingRing.visible = !inLesson && !m.hitWallAtWall && !m.isVertical;
    landingRing.position.set(clamp(m.range, 1, 230), 0.04, 0);

    // Dynamic Camera Framing (supports negative roots x < 0, 200 m Moon arc, topic/lesson overlays)
    const lu = ov?.u ?? 28;
    const minSpanX = state.showRoots && !m.isVertical && m.rootAlpha < -1.0 ? Math.max(-44, m.rootAlpha - 4) : 0;
    const maxSpanX = Math.max(
      m.isVertical ? 14 : m.range,
      state.wall ? state.wallX + 8 : 30,
      state.compareMoon ? m.moonRange + 8 : 0,
      ov?.type === 'circle' ? (ov.xc ?? 24) + (ov.r ?? 6) + 6 : 0,
      ov?.type === 'mission' ? 58 : 0,
      inLesson ? Math.max(84, (lu * lu) / EARTH_G + 8) : 0,
      26
    );
    const spanW = maxSpanX - minSpanX;
    const maxSpanY = Math.max(
      m.k,
      state.wall ? state.wallH + 6 : 14,
      state.compareMoon ? m.moonK + 8 : 0,
      ov?.type === 'circle' ? (ov.yc ?? 14) + (ov.r ?? 6) + 4 : 0,
      inLesson ? Math.max(34, (lu * lu * 3) / (8 * EARTH_G) + 7) : 0,
      14
    );
    const asp = Math.max(0.45, camera.aspect);

    if (camState.view === 'follow') {
      camState.target.set(m.cur.x + 2.5, Math.max(5.5, m.cur.y), 0);
      camState.dist = 24;
    } else if (camState.view === 'landing') {
      camState.target.set(state.wall ? state.wallX : m.stopX, state.wall ? state.wallH * 0.5 : 2.5, 0);
      camState.dist = 28;
    } else if (camState.view !== 'custom') {
      const targetShift = inLesson && asp > 1.25 ? spanW * 0.16 : 0;
      camState.target.set((minSpanX + maxSpanX) * 0.48 + targetShift, maxSpanY * 0.54, 0);
      const fitW = (spanW * (inLesson && asp > 1.25 ? 1.38 : 1.15)) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
      const fitH = (maxSpanY * 1.52) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
      camState.dist = clamp(Math.max(fitW, fitH, 26), 24, 340);
    }

    const tgtPos = new THREE.Vector3(
      camState.target.x + camState.dist * Math.cos(camState.pitch) * Math.sin(camState.yaw),
      camState.target.y + camState.dist * Math.sin(camState.pitch),
      camState.target.z + camState.dist * Math.cos(camState.pitch) * Math.cos(camState.yaw)
    );
    const blend = instantCam ? 1.0 : 0.16;
    camState.curPos.lerp(tgtPos, blend);
    camState.curLook.lerp(camState.target, blend);
    camera.position.copy(camState.curPos);
    camera.lookAt(camState.curLook);

    const camSettled =
      camState.curPos.distanceToSquared(tgtPos) < 1e-4 &&
      camState.curLook.distanceToSquared(camState.target) < 1e-4;

    rebuildTopicOverlay(state, m);
    renderer.render(scene, camera);

    const rectW = canvasEl.clientWidth || renderer.domElement.width;
    const rectH = canvasEl.clientHeight || renderer.domElement.height;
    const pinsProjected = pinsList.map((p) => {
      const contextHidden =
        (p.id === 'delta' && (!state.wall || m.isVertical)) ||
        ((p.id === 'range' || p.id === 'symmetry' || p.id === 'tangent') && m.isVertical);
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

    return { metrics: m, pinsProjected, camSettled };
  }

  function getPlanetState() {
    return {
      earthVisible: planetsGroup.visible && earthObj.group.visible,
      moonVisible: planetsGroup.visible && moonObj.group.visible,
      moonBallX: moonBallMesh.position.x,
      moonBallY: moonBallMesh.position.y,
    };
  }

  return { resize, setCameraView, setCustomOrbit, render, computeMetrics, getPlanetState };
}
