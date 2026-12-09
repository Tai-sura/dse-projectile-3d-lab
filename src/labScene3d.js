import * as THREE from 'three';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const clamp01 = (v) => clamp(v, 0, 1);
const lerp = (a, b, t) => a + (b - a) * t;

export function computeMetrics(params) {
  const { u, theta, h0, g, wall, wallX, wallH, t } = params;
  const rad = (theta * Math.PI) / 180;
  const cosT = Math.cos(rad);
  const sinT = Math.sin(rad);
  const vx0 = Math.max(0.05, u * cosT);
  const vy0 = u * sinT;

  // y = a*x^2 + b*x + c
  const a = -g / (2 * vx0 * vx0);
  const b = Math.tan(rad);
  const c = h0;
  const h = -b / (2 * a);
  const k = a * h * h + b * h + c;

  const discFlight = Math.max(0, vy0 * vy0 + 2 * g * h0);
  const tFlight = (vy0 + Math.sqrt(discFlight)) / g;
  const tPeak = Math.max(0, vy0 / g);
  const range = vx0 * tFlight;

  const yAtWall = a * wallX * wallX + b * wallX + c;
  const delta = b * b - 4 * a * (c - wallH);
  const clearedWall = !wall || yAtWall >= wallH;

  // Compute physical time impact if wall collision occurs!
  const tWall = wall ? wallX / vx0 : Infinity;
  let tStop = tFlight;
  let hitWall = false;
  if (wall && tWall <= tFlight && yAtWall < wallH) {
    tStop = tWall;
    hitWall = true;
  }

  const tc = clamp(t, 0, tStop);
  const cx = vx0 * tc;
  const cy = Math.max(0, h0 + vy0 * tc - 0.5 * g * tc * tc);
  const vy = vy0 - g * tc;
  const speed = Math.hypot(vx0, vy);
  const mass = 1.0;
  const ke = 0.5 * mass * speed * speed;
  const pe = mass * g * cy;
  const totalE = 0.5 * mass * u * u + mass * g * h0;

  return {
    u,
    theta,
    h0,
    g,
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
    hitWall,
    range,
    wall,
    wallX,
    wallH,
    yAtWall,
    delta,
    clearedWall,
    cur: { t: tc, x: cx, y: cy, vx: vx0, vy, speed, ke, pe, totalE },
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

function makeSpriteLabel(text, color = '#ffe59e') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 72;
  const ctx = c.getContext('2d');
  ctx.font = '700 30px "Noto Sans HK", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.shadowColor = color;
  ctx.shadowBlur = 10;
  ctx.fillStyle = color;
  ctx.fillText(text, 128, 36);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sp = new THREE.Sprite(mat);
  sp.scale.set(4.6, 1.3, 1);
  return sp;
}

export function createLabScene3D(canvasEl, onSelectPin) {
  const renderer = new THREE.WebGLRenderer({
    canvas: canvasEl,
    antialias: true,
    powerPreference: 'high-performance',
    preserveDrawingBuffer: true,
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#040711');
  scene.fog = new THREE.FogExp2('#040711', 0.0055);

  const camera = new THREE.PerspectiveCamera(42, 16 / 9, 0.2, 400);

  // Smooth Spherical Orbit State
  const camState = {
    view: '3d',
    yaw: -0.34,
    pitch: 0.22,
    dist: 42,
    target: new THREE.Vector3(20, 9.5, 0),
    curPos: new THREE.Vector3(8, 18, 42),
    curLook: new THREE.Vector3(20, 9.5, 0),
  };

  // Ambient Stars & Bokeh Cosmos
  const goldBokeh = makeGlowTex('rgba(255,220,145,0.85)', 'rgba(245,175,55,0.18)');
  const cyanBokeh = makeGlowTex('rgba(140,215,255,0.75)', 'rgba(56,189,248,0.14)');
  const stars = new THREE.Group();
  for (let i = 0; i < 110; i++) {
    const sp = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: i % 3 === 0 ? cyanBokeh : goldBokeh,
        transparent: true,
        opacity: 0.25 + (i % 4) * 0.08,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    sp.position.set((((i * 271) % 1000) / 1000 - 0.35) * 140, (((i * 499) % 1000) / 1000 - 0.1) * 65, (((i * 733) % 1000) / 1000 - 0.5) * 80 - 14);
    const sc = 0.65 + (i % 5) * 0.35;
    sp.scale.set(sc, sc, 1);
    stars.add(sp);
  }
  scene.add(stars);

  // Floor Grid + Subtle Glow Plane
  const grid = new THREE.GridHelper(140, 28, 0x38bdf8, 0x132744);
  grid.position.set(45, -0.02, 0);
  grid.material.transparent = true;
  grid.material.opacity = 0.35;
  scene.add(grid);

  // Coordinate Axes (Ice-Blue 3D tubes + ticks)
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

  addSeg(axesGroup, new THREE.Vector3(-4, 0, 0), new THREE.Vector3(105, 0, 0), 0.11, axisBlueMat);
  addSeg(axesGroup, new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 42, 0), 0.11, axisBlueMat);
  const xCone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.0, 12), axisBlueMat);
  xCone.position.set(105.5, 0, 0);
  xCone.rotation.z = -Math.PI * 0.5;
  axesGroup.add(xCone);
  const yCone = new THREE.Mesh(new THREE.ConeGeometry(0.35, 1.0, 12), axisBlueMat);
  yCone.position.set(0, 42.5, 0);
  axesGroup.add(yCone);

  for (let x = 10; x <= 100; x += 10) {
    addSeg(axesGroup, new THREE.Vector3(x, -0.35, 0), new THREE.Vector3(x, 0.35, 0), 0.06, axisTickMat);
    const lbl = makeSpriteLabel(`${x}m`, '#8ac2ff');
    lbl.position.set(x, -1.35, 0);
    axesGroup.add(lbl);
  }
  for (let y = 5; y <= 40; y += 5) {
    addSeg(axesGroup, new THREE.Vector3(-0.35, y, 0), new THREE.Vector3(0.35, y, 0), 0.06, axisTickMat);
    const lbl = makeSpriteLabel(`${y}m`, '#8ac2ff');
    lbl.position.set(-2.1, y, 0);
    axesGroup.add(lbl);
  }

  // Dynamic Scene Objects
  const mathsGroup = new THREE.Group();
  const physicsGroup = new THREE.Group();
  scene.add(mathsGroup);
  scene.add(physicsGroup);

  // Main Trajectory Glow Tube (core + soft outer halo)
  const MAX_SEG = 100;
  const trajCoreMat = new THREE.MeshBasicMaterial({ color: '#ffd978' });
  const trajHaloMat = new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.28, blending: THREE.AdditiveBlending, depthWrite: false });
  let trajCoreMesh = null;
  let trajHaloMesh = null;
  let ghostTrailMesh = null;

  // Companion trajectories (30/60 deg or Moon curve or vertical free-fall sphere)
  const compGroup = new THREE.Group();
  scene.add(compGroup);

  // Projectile Glowing Sphere + Halo + Launcher Platform
  const ballMat = new THREE.MeshBasicMaterial({ color: '#fff4cf' });
  const ballMesh = new THREE.Mesh(new THREE.SphereGeometry(0.62, 24, 24), ballMat);
  scene.add(ballMesh);
  const ballHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: goldBokeh, color: '#fbbf24', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false })
  );
  ballHalo.scale.set(3.6, 3.6, 1);
  scene.add(ballHalo);

  // Cliff Pedestal when h0 > 0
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

  // Maths Features: Vertex Diamond, Symmetry Dashed Line, Tangent Slope Bar
  const vertexMarker = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.58, 0),
    new THREE.MeshBasicMaterial({ color: '#38bdf8' })
  );
  mathsGroup.add(vertexMarker);
  const symLineMat = new THREE.LineDashedMaterial({ color: '#38bdf8', dashSize: 0.7, gapSize: 0.45, transparent: true, opacity: 0.72 });
  const symGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 20, 0)]);
  const symLine = new THREE.Line(symGeo, symLineMat);
  mathsGroup.add(symLine);

  const tangentGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(-2, 0, 0), new THREE.Vector3(2, 0, 0)]);
  const tangentLine = new THREE.Line(tangentGeo, new THREE.LineBasicMaterial({ color: '#facc15' }));
  mathsGroup.add(tangentLine);

  // Physics Features: Arrow Helpers (vx cyan, vy orange, net v gold, gravity red)
  const arrowVx = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 4, 0x38bdf8, 0.85, 0.48);
  const arrowVy = new THREE.ArrowHelper(new THREE.Vector3(0, 1, 0), new THREE.Vector3(), 4, 0xf97316, 0.85, 0.48);
  const arrowVnet = new THREE.ArrowHelper(new THREE.Vector3(1, 1, 0), new THREE.Vector3(), 5, 0xfbbf24, 0.95, 0.55);
  const arrowG = new THREE.ArrowHelper(new THREE.Vector3(0, -1, 0), new THREE.Vector3(), 3.2, 0xf43f5e, 0.8, 0.45);
  physicsGroup.add(arrowVx, arrowVy, arrowVnet, arrowG);

  // Obstacle Wall for wallDelta preset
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
    new THREE.TorusGeometry(0.95, 0.09, 10, 32),
    new THREE.MeshBasicMaterial({ color: '#34d399' })
  );
  wallGroup.add(wallTargetRing);

  // Landing Target Ring
  const landingRing = new THREE.Mesh(
    new THREE.TorusGeometry(1.15, 0.11, 10, 32),
    new THREE.MeshBasicMaterial({ color: '#fbbf24' })
  );
  landingRing.rotation.x = Math.PI * 0.5;
  scene.add(landingRing);

  // Pointer/Touch Orbit Interaction
  let dragging = false;
  let lastX = 0;
  let lastY = 0;
  canvasEl.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    camState.view = 'custom';
  });
  window.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    const dx = e.clientX - lastX;
    const dy = e.clientY - lastY;
    lastX = e.clientX;
    lastY = e.clientY;
    camState.yaw -= dx * 0.0065;
    camState.pitch = clamp(camState.pitch + dy * 0.0055, -0.15, 1.35);
  });
  window.addEventListener('pointerup', () => { dragging = false; });
  canvasEl.addEventListener('wheel', (e) => {
    e.preventDefault();
    camState.dist = clamp(camState.dist + e.deltaY * 0.035, 16, 120);
  }, { passive: false });

  let lastCurveKey = '';
  let lastWallState = '';

  function rebuildCurves(state, metrics) {
    const curveKey = `${state.u.toFixed(2)}_${state.theta.toFixed(1)}_${state.h0.toFixed(1)}_${state.g.toFixed(2)}_${state.compareAngles}_${state.compareMoon}_${state.wall}_${state.wallX}_${state.wallH}`;
    if (curveKey === lastCurveKey) return;
    lastCurveKey = curveKey;

    if (trajCoreMesh) { scene.remove(trajCoreMesh); trajCoreMesh.geometry.dispose(); }
    if (trajHaloMesh) { scene.remove(trajHaloMesh); trajHaloMesh.geometry.dispose(); }
    if (ghostTrailMesh) { scene.remove(ghostTrailMesh); ghostTrailMesh.geometry.dispose(); }

    while (compGroup.children.length > 0) {
      const ch = compGroup.children[0];
      compGroup.remove(ch);
      if (ch.geometry) ch.geometry.dispose();
    }

    const fullPts = [];
    for (let i = 0; i <= MAX_SEG; i++) {
      const tt = lerp(0, Math.max(0.05, metrics.tStop), i / MAX_SEG);
      const px = metrics.vx0 * tt;
      const py = Math.max(0, metrics.h0 + metrics.vy0 * tt - 0.5 * metrics.g * tt * tt);
      fullPts.push(new THREE.Vector3(px, py, 0));
    }
    const curve = new THREE.CatmullRomCurve3(fullPts);
    const ghostGeo = new THREE.TubeGeometry(curve, MAX_SEG, 0.08, 6, false);
    ghostTrailMesh = new THREE.Mesh(
      ghostGeo,
      new THREE.MeshBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.25 })
    );
    scene.add(ghostTrailMesh);

    const coreGeo = new THREE.TubeGeometry(curve, MAX_SEG, 0.16, 8, false);
    trajCoreMesh = new THREE.Mesh(coreGeo, trajCoreMat);
    scene.add(trajCoreMesh);

    const haloGeo = new THREE.TubeGeometry(curve, MAX_SEG, 0.42, 8, false);
    trajHaloMesh = new THREE.Mesh(haloGeo, trajHaloMat);
    scene.add(trajHaloMesh);

    // Companion Curves: 30° & 60° (in range45)
    if (state.compareAngles) {
      [
        { deg: 30, col: '#38bdf8' },
        { deg: 60, col: '#34d399' },
      ].forEach((alt) => {
        const altM = computeMetrics({ ...state, theta: alt.deg, wall: false, t: 0 });
        const pts = [];
        for (let i = 0; i <= 70; i++) {
          const tt = lerp(0, altM.tFlight, i / 70);
          pts.push(new THREE.Vector3(altM.vx0 * tt, Math.max(0, altM.h0 + altM.vy0 * tt - 0.5 * altM.g * tt * tt), 0));
        }
        const m = new THREE.Mesh(
          new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, 0.12, 8, false),
          new THREE.MeshBasicMaterial({ color: alt.col, transparent: true, opacity: 0.78 })
        );
        compGroup.add(m);
        const lbl = makeSpriteLabel(`${alt.deg}°`, alt.col);
        lbl.position.set(altM.h, altM.k + 1.4, 0.2);
        compGroup.add(lbl);
      });
    }

    // Companion Moon Trajectory (compareMoon)
    if (state.compareMoon) {
      const moonM = computeMetrics({ ...state, g: 1.62, wall: false, t: 0 });
      const pts = [];
      for (let i = 0; i <= 80; i++) {
        const tt = lerp(0, moonM.tFlight, i / 80);
        pts.push(new THREE.Vector3(moonM.vx0 * tt, Math.max(0, moonM.h0 + moonM.vy0 * tt - 0.5 * 1.62 * tt * tt), -0.4));
      }
      const m = new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.14, 8, false),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.85 })
      );
      compGroup.add(m);
      const lbl = makeSpriteLabel(`Moon g=1.62`, '#7dd3fc');
      lbl.position.set(Math.min(92, moonM.h), Math.min(39, moonM.k + 1.5), -0.3);
      compGroup.add(lbl);
    }

    // Companion Vertical Free-Fall Sphere Marker (dropSphere)
    if (state.dropSphere) {
      const dropBall = new THREE.Mesh(new THREE.SphereGeometry(0.52, 18, 18), new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
      dropBall.name = 'dropBall';
      compGroup.add(dropBall);
      addSeg(compGroup, new THREE.Vector3(0, 0, -0.1), new THREE.Vector3(0, state.h0, -0.1), 0.08, axisTickMat);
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
    else if (v === '3d') { camState.yaw = -0.34; camState.pitch = 0.22; }
    else if (v === 'top') { camState.yaw = 0; camState.pitch = 1.28; }
  }

  function setCustomOrbit(yaw, pitch) {
    camState.view = 'autoOrbit';
    camState.yaw = yaw;
    camState.pitch = clamp(pitch, -0.1, 1.32);
  }

  function render(state, pinsList, instantCam = false) {
    const m = computeMetrics(state);
    rebuildCurves(state, m);

    // Draw progress along trajectory up to current time
    const frac = clamp01(m.cur.t / Math.max(0.05, m.tStop));
    if (trajCoreMesh && trajHaloMesh) {
      const idxTotalCore = trajCoreMesh.geometry.index ? trajCoreMesh.geometry.index.count : trajCoreMesh.geometry.attributes.position.count;
      const idxTotalHalo = trajHaloMesh.geometry.index ? trajHaloMesh.geometry.index.count : trajHaloMesh.geometry.attributes.position.count;
      trajCoreMesh.geometry.setDrawRange(0, Math.floor(idxTotalCore * frac));
      trajHaloMesh.geometry.setDrawRange(0, Math.floor(idxTotalHalo * frac));
    }

    // Companion Balls update (30°/60°, Moon, Free-Fall)
    compGroup.children.forEach((ch) => {
      if (ch.name === 'dropBall') {
        ch.position.set(0, Math.max(0, state.h0 - 0.5 * state.g * m.cur.t * m.cur.t), -0.1);
      }
    });

    // Update projectile ball
    ballMesh.position.set(m.cur.x, m.cur.y, 0);
    ballHalo.position.set(m.cur.x, m.cur.y, 0);

    // Update cliff pedestal
    cliffMesh.visible = state.h0 > 0.2;
    cliffWire.visible = cliffMesh.visible;
    if (cliffMesh.visible) {
      cliffMesh.scale.set(1, state.h0, 1);
      cliffMesh.position.set(-1.1, state.h0 * 0.5, 0);
      cliffWire.scale.set(1, state.h0, 1);
      cliffWire.position.set(-1.1, state.h0 * 0.5, 0);
    }

    // Maths Layer visibility & transforms
    const showMaths = state.lens === 'maths' || state.lens === 'fusion';
    const showPhys = state.lens === 'physics' || state.lens === 'fusion';
    mathsGroup.visible = showMaths;
    physicsGroup.visible = showPhys;

    if (showMaths) {
      const vxClamped = clamp(m.h, 0, 95);
      const vyClamped = clamp(m.k, 0.2, 42);
      vertexMarker.position.set(vxClamped, vyClamped, 0.05);
      symGeo.setFromPoints([new THREE.Vector3(vxClamped, 0, -0.05), new THREE.Vector3(vxClamped, vyClamped + 2.5, -0.05)]);
      symLine.computeLineDistances();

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

    if (showPhys) {
      const vScale = 0.22;
      const origin = new THREE.Vector3(m.cur.x, m.cur.y, 0.12);

      arrowVx.position.copy(origin);
      arrowVx.setDirection(new THREE.Vector3(1, 0, 0));
      arrowVx.setLength(Math.max(0.8, m.cur.vx * vScale), 0.7, 0.4);

      const vyAbs = Math.abs(m.cur.vy);
      arrowVy.visible = vyAbs > 0.35;
      if (arrowVy.visible) {
        arrowVy.position.copy(origin);
        arrowVy.setDirection(new THREE.Vector3(0, m.cur.vy >= 0 ? 1 : -1, 0));
        arrowVy.setLength(Math.max(0.8, vyAbs * vScale), 0.7, 0.4);
      }

      arrowVnet.position.copy(origin);
      const netDir = new THREE.Vector3(m.cur.vx, m.cur.vy, 0).normalize();
      arrowVnet.setDirection(netDir);
      arrowVnet.setLength(Math.max(1.0, m.cur.speed * vScale), 0.8, 0.45);

      arrowG.position.copy(origin);
      arrowG.setLength(clamp(state.g * 0.32, 1.5, 4.5), 0.65, 0.38);
    }

    // Wall visibility & collision tint
    wallGroup.visible = state.wall;
    if (state.wall) {
      wallBox.scale.set(1, state.wallH, 1);
      wallBox.position.set(state.wallX, state.wallH * 0.5, 0);
      wallEdges.scale.set(1, state.wallH, 1);
      wallEdges.position.set(state.wallX, state.wallH * 0.5, 0);
      const wKey = String(m.clearedWall);
      if (wKey !== lastWallState) {
        lastWallState = wKey;
        const col = m.clearedWall ? '#34d399' : '#fb7185';
        wallBox.material.color.set(col);
        wallEdges.material.color.set(col);
        wallTargetRing.material.color.set(col);
      }
      wallTargetRing.position.set(state.wallX, Math.max(0.8, m.yAtWall), 0.05);
      wallTargetRing.visible = m.yAtWall > 0;
    }

    landingRing.position.set(clamp(m.range, 1, 102), 0.04, 0);
    landingRing.visible = !state.wall || m.clearedWall;

    // Auto framing camera unless user orbited manually
    const spanX = clamp(Math.max(m.range, state.wall ? state.wallX + 8 : 34), 24, 96);
    const spanY = clamp(Math.max(m.k, state.wall ? state.wallH + 6 : 16), 12, 42);
    const asp = Math.max(0.5, camera.aspect);

    if (camState.view === 'follow') {
      camState.target.set(m.cur.x + 2.5, Math.max(5.5, m.cur.y), 0);
      camState.dist = 24;
    } else if (camState.view !== 'custom') {
      camState.target.set(spanX * 0.47, spanY * 0.56, 0);
      const fitW = spanX * 1.18 / (2 * Math.tan(THREE.MathUtils.degToRad(21)) * asp);
      const fitH = spanY * 1.50 / (2 * Math.tan(THREE.MathUtils.degToRad(21)));
      camState.dist = clamp(Math.max(fitW, fitH, 26), 24, 120);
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

    renderer.render(scene, camera);

    // Project 3D Pins into Canvas CSS pixels
    const rectW = canvasEl.clientWidth || renderer.domElement.width;
    const rectH = canvasEl.clientHeight || renderer.domElement.height;
    const pinsProjected = pinsList.map((p) => {
      const [px, py, pz] = p.getPos(m);
      const vec = new THREE.Vector3(px, py, pz).project(camera);
      const visible = vec.z < 1 && vec.x > -0.92 && vec.x < 0.92 && vec.y > -0.88 && vec.y < 0.88;
      return {
        id: p.id,
        x: (vec.x * 0.5 + 0.5) * rectW,
        y: (-vec.y * 0.5 + 0.5) * rectH,
        visible,
      };
    });

    return { metrics: m, pinsProjected };
  }

  return { resize, setCameraView, setCustomOrbit, render, computeMetrics };
}
