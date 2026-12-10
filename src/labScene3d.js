import * as THREE from 'three';
import { EARTH_G, MOON_G, fmtSig } from './labData.js';
import { createEarthGroup, createMoonGroup } from './planetModels.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => clamp(v, 0, 1);

const CART_SCALE = 10;
const CART_LEVEL_Y = 4.5;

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

  const tAnimMax = !cartMode && compareMoon ? Math.max(tStop, moonTFlight) : tStop;
  const moonSpeed = Math.hypot(vx0, moonVy);

  return {
    u: effU,
    theta: effTheta,
    h0: effH0,
    g,
    mass,
    isVertical,
    cartMode: Boolean(cartMode),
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

function makeSpriteLabel(text, color = '#ffe59e', scaleW = 5.2, fontSize = 28) {
  const c = document.createElement('canvas');
  c.width = 360;
  c.height = 84;
  const ctx = c.getContext('2d');
  ctx.font = `700 ${fontSize}px "Noto Sans HK", "PingFang HK", "Microsoft JhengHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.fillText(text, 180, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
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

  // Floor Grid
  const grid = new THREE.GridHelper(320, 32, 0x38bdf8, 0x132744);
  grid.position.set(110, -0.02, 0);
  grid.material.transparent = true;
  grid.material.opacity = 0.30;
  scene.add(grid);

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
  function buildAxes(isMoonScale) {
    const axisKey = `${isMoonScale}`;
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

    addSeg(axesGroup, new THREE.Vector3(-4, 0, 0), new THREE.Vector3(maxX, 0, 0), rMain, axisBlueMat);
    addSeg(axesGroup, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, maxY, 0), rMain, axisBlueMat);

    const xCone = new THREE.Mesh(new THREE.ConeGeometry(rMain * 3.2, rMain * 9.0, 12), axisBlueMat);
    xCone.position.set(maxX + rMain * 4.5, 0, 0);
    xCone.rotation.z = -Math.PI * 0.5;
    axesGroup.add(xCone);
    const xTitle = makeSpriteLabel('x / m', '#93c5fd', lblW * 1.15, 30);
    xTitle.position.set(maxX + lblW * 0.6, 1.4, 0);
    axesGroup.add(xTitle);

    const yCone = new THREE.Mesh(new THREE.ConeGeometry(rMain * 3.2, rMain * 9.0, 12), axisBlueMat);
    yCone.position.set(0, maxY + rMain * 4.5, 0);
    axesGroup.add(yCone);
    const yTitle = makeSpriteLabel('y / m', '#93c5fd', lblW * 1.15, 30);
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

  // --- 2025 DSE Q.2 Cannon Cart 3D Scene Group ---
  const cartGroup = new THREE.Group();
  cartGroup.visible = false;
  scene.add(cartGroup);

  // Static Track & Scale Ticks (0..6 m at CART_SCALE = 10 -> 0..60 units)
  const trackMesh = new THREE.Mesh(
    new THREE.BoxGeometry(68, 0.36, 4.4),
    new THREE.MeshStandardMaterial({ color: '#0f172a', roughness: 0.45, metalness: 0.55 })
  );
  trackMesh.position.set(28, -0.18, 0);
  cartGroup.add(trackMesh);
  addSeg(cartGroup, new THREE.Vector3(-6, 0.04, 1.9), new THREE.Vector3(62, 0.04, 1.9), 0.07, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  addSeg(cartGroup, new THREE.Vector3(-6, 0.04, -1.9), new THREE.Vector3(62, 0.04, -1.9), 0.07, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  for (let xm = 0; xm <= 5.5; xm += 0.5) {
    const x3 = xm * CART_SCALE;
    addSeg(cartGroup, new THREE.Vector3(x3, 0.06, -2.0), new THREE.Vector3(x3, 0.06, 2.0), 0.04, axisTickMat);
    const tl = makeSpriteLabel(`${xm.toFixed(1)}m`, '#93c5fd', 4.6, 22);
    tl.position.set(x3, -2.9, 0);
    cartGroup.add(tl);
  }

  // Level of Projection Dashed Horizontal Line (y = CART_LEVEL_Y)
  const projLvlPts = [new THREE.Vector3(-5, CART_LEVEL_Y, -0.15), new THREE.Vector3(62, CART_LEVEL_Y, -0.15)];
  const projLvlLine = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints(projLvlPts),
    new THREE.LineDashedMaterial({ color: '#60a5fa', dashSize: 0.9, gapSize: 0.55, transparent: true, opacity: 0.72 })
  );
  projLvlLine.computeLineDistances();
  cartGroup.add(projLvlLine);
  const projLbl = makeSpriteLabel('發射水平線 Level of projection', '#7dd3fc', 12.5, 22);
  projLbl.position.set(7.5, CART_LEVEL_Y + 1.0, -0.15);
  cartGroup.add(projLbl);

  // 3D Trolley + Launcher P
  const trolleyObj = new THREE.Group();
  cartGroup.add(trolleyObj);

  const chassis = new THREE.Mesh(
    new THREE.BoxGeometry(5.0, 1.65, 3.0),
    new THREE.MeshStandardMaterial({ color: '#1e3a5f', roughness: 0.35, metalness: 0.65 })
  );
  chassis.position.set(0, 1.65, 0);
  trolleyObj.add(chassis);
  const chassisEdges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(5.02, 1.67, 3.02)),
    new THREE.LineBasicMaterial({ color: '#38bdf8' })
  );
  chassisEdges.position.copy(chassis.position);
  trolleyObj.add(chassisEdges);

  const launcherBarrel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.46, 0.58, 2.0, 16),
    new THREE.MeshStandardMaterial({ color: '#fbbf24', roughness: 0.3, metalness: 0.7 })
  );
  launcherBarrel.position.set(0, 3.5, 0);
  trolleyObj.add(launcherBarrel);
  const pRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.75, 0.09, 10, 24),
    new THREE.MeshBasicMaterial({ color: '#34d399' })
  );
  pRing.rotation.x = Math.PI * 0.5;
  pRing.position.set(0, CART_LEVEL_Y, 0);
  trolleyObj.add(pRing);
  const pLbl = makeSpriteLabel('裝置 P', '#fde68a', 5.2, 24);
  pLbl.position.set(0, 2.75, 1.8);
  trolleyObj.add(pLbl);

  const cartWheels = [];
  const wheelGeo = new THREE.CylinderGeometry(0.68, 0.68, 0.42, 20);
  const spokeGeo = new THREE.BoxGeometry(1.15, 0.14, 0.46);
  const wheelMat = new THREE.MeshStandardMaterial({ color: '#334155', roughness: 0.5, metalness: 0.5 });
  const spokeMat = new THREE.MeshBasicMaterial({ color: '#38bdf8' });
  [
    [-1.65, 0.68, 1.48],
    [1.65, 0.68, 1.48],
    [-1.65, 0.68, -1.48],
    [1.65, 0.68, -1.48],
  ].forEach(([wx, wy, wz]) => {
    const wg = new THREE.Group();
    const wMesh = new THREE.Mesh(wheelGeo, wheelMat);
    wMesh.rotation.x = Math.PI * 0.5;
    wg.add(wMesh);
    const spMesh = new THREE.Mesh(spokeGeo, spokeMat);
    wg.add(spMesh);
    wg.position.set(wx, wy, wz);
    trolleyObj.add(wg);
    cartWheels.push(wg);
  });

  // Dynamic Cart Curve & Plumb Line & Sync Displacement Bars
  let cartTrajGhost = null;
  let cartTrajLive = null;
  let lastCartCurveKey = '';

  const cartBeadMesh = new THREE.Mesh(new THREE.SphereGeometry(0.58, 20, 20), new THREE.MeshBasicMaterial({ color: '#fff4cf' }));
  cartGroup.add(cartBeadMesh);
  const cartBeadHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: goldBokeh, color: '#fbbf24', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  cartBeadHalo.scale.set(3.4, 3.4, 1);
  cartGroup.add(cartBeadHalo);

  const plumbGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, CART_LEVEL_Y, 0), new THREE.Vector3(0, CART_LEVEL_Y + 5, 0)]);
  const plumbMat = new THREE.LineDashedMaterial({ color: '#34d399', dashSize: 0.45, gapSize: 0.25 });
  const plumbLine = new THREE.Line(plumbGeo, plumbMat);
  cartGroup.add(plumbLine);

  const syncBarsGroup = new THREE.Group();
  cartGroup.add(syncBarsGroup);

  const cartLandRing = new THREE.Mesh(
    new THREE.TorusGeometry(0.9, 0.11, 10, 24),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' })
  );
  cartLandRing.rotation.x = Math.PI * 0.5;
  cartGroup.add(cartLandRing);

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
  const earthTitle = makeSpriteLabel('🌍 地球 g=9.81 m s⁻²', '#fde68a', 18, 28);
  earthTitle.position.set(0, 14.5, 0);
  earthObj.group.add(earthTitle);
  planetsGroup.add(earthObj.group);

  const moonObj = createMoonGroup(15.0);
  const moonTitle = makeSpriteLabel('🌕 月球 g=1.62 m s⁻²', '#93c5fd', 20, 28);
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
    camState.dist = clamp(camState.dist + e.deltaY * 0.045, 14, 340);
    onInteract?.();
  }, { passive: false });

  let lastCurveKey = '';

  function rebuildCurves(state, m) {
    if (state.cartMode) {
      const ck = `${m.cart.vx0.toFixed(2)}_${m.cart.vy0.toFixed(2)}`;
      if (ck !== lastCartCurveKey) {
        lastCartCurveKey = ck;
        if (cartTrajGhost) { cartGroup.remove(cartTrajGhost); cartTrajGhost.geometry.dispose(); }
        if (cartTrajLive) { cartGroup.remove(cartTrajLive); cartTrajLive.geometry.dispose(); }
        const cartCurve = new ExactProjectileCurve(m.vx0, m.vy0, 0, EARTH_G, m.tFlight, 0, CART_SCALE, CART_LEVEL_Y);
        cartTrajGhost = new THREE.Mesh(
          new THREE.TubeGeometry(cartCurve, 84, 0.09, 8, false),
          new THREE.MeshBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.30 })
        );
        cartGroup.add(cartTrajGhost);
        cartTrajLive = new THREE.Mesh(
          new THREE.TubeGeometry(cartCurve, 84, 0.18, 8, false),
          trajCoreMat
        );
        cartGroup.add(cartTrajLive);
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
    const inCart = m.cartMode;

    axesGroup.visible = !inCart;
    compGroup.visible = !inCart;
    cartGroup.visible = inCart;
    if (trajCoreMesh) trajCoreMesh.visible = !inCart;
    if (trajHaloMesh) trajHaloMesh.visible = !inCart;
    if (ghostTrailMesh) ghostTrailMesh.visible = !inCart;
    ballMesh.visible = !inCart;
    ballHalo.visible = !inCart;
    cliffMesh.visible = !inCart && state.h0 > 0.2;
    cliffWire.visible = cliffMesh.visible;
    wallGroup.visible = !inCart && Boolean(state.wall);
    landingRing.visible = !inCart && !m.hitWallAtWall && !m.isVertical;
    planetsGroup.visible = !inCart && Boolean(state.compareMoon);

    if (!inCart) {
      buildAxes(Boolean(state.compareMoon));
    }
    rebuildCurves(state, m);

    const showMaths = !inCart && (state.lens === 'maths' || state.lens === 'fusion');
    const showPhys = inCart || state.lens === 'physics' || state.lens === 'fusion';
    mathsGroup.visible = showMaths;
    physicsGroup.visible = showPhys;

    if (inCart) {
      // Update 2025 DSE Q.2 Cannon Cart 3D visual
      const frac = clamp01(m.cur.t / Math.max(0.05, m.tStop));
      if (cartTrajLive) {
        const idxTotal = cartTrajLive.geometry.index ? cartTrajLive.geometry.index.count : cartTrajLive.geometry.attributes.position.count;
        cartTrajLive.geometry.setDrawRange(0, Math.floor(idxTotal * frac));
      }
      const bx3 = m.cur.x * CART_SCALE;
      const by3 = CART_LEVEL_Y + m.cur.y * CART_SCALE;
      const cx3 = m.cart.x * CART_SCALE;

      trolleyObj.position.set(cx3, 0, 0);
      cartWheels.forEach((w) => {
        w.rotation.z = -cx3 / 0.68;
      });
      cartBeadMesh.position.set(bx3, by3, 0);
      cartBeadHalo.position.set(bx3, by3, 0);

      // Live vertical alignment plumb line between airborne bead & level of projection
      plumbGeo.setFromPoints([new THREE.Vector3(bx3, CART_LEVEL_Y, 0.14), new THREE.Vector3(bx3, Math.max(CART_LEVEL_Y + 0.15, by3), 0.14)]);
      plumbLine.computeLineDistances();
      const isAligned = Math.abs(m.cart.dxCur) < 0.03;
      plumbMat.color.set(isAligned ? '#34d399' : '#fb7185');
      pRing.material.color.set(isAligned ? '#34d399' : '#fbbf24');

      // Dual Live Horizontal Displacement Bars (Bead sx vs Cart P sx)
      while (syncBarsGroup.children.length > 0) {
        const ch = syncBarsGroup.children[0];
        syncBarsGroup.remove(ch);
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      if (bx3 > 0.2) {
        addSeg(syncBarsGroup, new THREE.Vector3(0, -0.85, 0.2), new THREE.Vector3(bx3, -0.85, 0.2), 0.11, new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
      }
      if (cx3 > 0.2) {
        addSeg(syncBarsGroup, new THREE.Vector3(0, -1.65, 0.2), new THREE.Vector3(cx3, -1.65, 0.2), 0.11, new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
      }
      if (!isAligned && Math.abs(bx3 - cx3) > 0.2) {
        addSeg(syncBarsGroup, new THREE.Vector3(cx3, CART_LEVEL_Y - 0.35, 0.2), new THREE.Vector3(bx3, CART_LEVEL_Y - 0.35, 0.2), 0.12, new THREE.MeshBasicMaterial({ color: '#fb7185' }));
      }

      cartLandRing.position.set(m.range * CART_SCALE, CART_LEVEL_Y + 0.05, 0);

      // Physics Vector Arrows on Bead (scaled nicely for CART_SCALE=10 scene)
      const vScale = 0.85;
      const origin = new THREE.Vector3(bx3, by3, 0.15);
      arrowVx.visible = m.cur.vx > 0.05;
      if (arrowVx.visible) {
        arrowVx.position.copy(origin);
        arrowVx.setDirection(new THREE.Vector3(1, 0, 0));
        arrowVx.setLength(Math.max(1.0, m.cur.vx * vScale), 0.65, 0.38);
      }
      const vyAbs = Math.abs(m.cur.vy);
      arrowVy.visible = vyAbs > 0.1;
      if (arrowVy.visible) {
        arrowVy.position.copy(origin);
        arrowVy.setDirection(new THREE.Vector3(0, m.cur.vy >= 0 ? 1 : -1, 0));
        arrowVy.setLength(Math.max(0.8, vyAbs * vScale), 0.65, 0.38);
      }
      arrowVnet.visible = m.cur.speed > 0.1;
      if (arrowVnet.visible) {
        arrowVnet.position.copy(origin);
        arrowVnet.setDirection(new THREE.Vector3(m.cur.vx, m.cur.vy, 0).normalize());
        arrowVnet.setLength(Math.max(1.0, m.cur.speed * vScale), 0.75, 0.42);
      }
      arrowG.position.copy(origin);
      arrowG.setLength(2.6, 0.58, 0.35);

      // Dual Reference Frame Camera
      if (state.cartFrame === 'trolley') {
        camState.target.set(cx3, CART_LEVEL_Y + m.k * CART_SCALE * 0.48, 0);
        const asp = Math.max(0.45, camera.aspect);
        const fitH = (Math.max(20, m.k * CART_SCALE + 10) * 1.38) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        const fitW = 24 / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        camState.dist = clamp(Math.max(fitH, fitW, 24), 22, 60);
        camState.yaw = 0;
        camState.pitch = 0.05;
      } else if (camState.view !== 'custom') {
        const maxX3 = Math.max(26, Math.max(m.range, m.cart.endX) * CART_SCALE + 6);
        const maxY3 = Math.max(20, CART_LEVEL_Y + m.k * CART_SCALE + 4);
        const asp = Math.max(0.45, camera.aspect);
        camState.target.set(maxX3 * 0.48, maxY3 * 0.50, 0);
        const fitW = (maxX3 * 1.15) / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
        const fitH = (maxY3 * 1.48) / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
        camState.dist = clamp(Math.max(fitW, fitH, 28), 24, 140);
      }
    } else {
      // Standard Projectile Mode
      const frac = clamp01(m.cur.t / Math.max(0.05, m.tStop));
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

      if (wallGroup.visible) {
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
        camState.target.set(m.cur.x + 2.5, Math.max(5.5, m.cur.y), 0);
        camState.dist = 24;
      } else if (camState.view === 'landing') {
        camState.target.set(state.wall ? state.wallX : m.stopX, state.wall ? state.wallH * 0.5 : 2.5, 0);
        camState.dist = 28;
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
    camera.position.copy(camState.curPos);
    camera.lookAt(camState.curLook);

    const camSettled =
      camState.curPos.distanceToSquared(tgtPos) < 1e-4 &&
      camState.curLook.distanceToSquared(camState.target) < 1e-4;

    renderer.render(scene, camera);

    const rectW = canvasEl.clientWidth || renderer.domElement.width;
    const rectH = canvasEl.clientHeight || renderer.domElement.height;
    const pinsProjected = pinsList.map((p) => {
      const contextHidden =
        (p.id === 'cart_c' && !inCart) ||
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
