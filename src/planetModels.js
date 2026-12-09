import * as THREE from 'three';

// Deterministic pseudo-random helper for repeatable procedural continents & craters
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function makeEarthTextures() {
  const W = 1024;
  const H = 512;

  const colCan = document.createElement('canvas');
  colCan.width = W;
  colCan.height = H;
  const cg = colCan.getContext('2d');

  const bumpCan = document.createElement('canvas');
  bumpCan.width = W;
  bumpCan.height = H;
  const bg = bumpCan.getContext('2d');

  // Ocean base gradient (deep polar navy -> rich equatorial cerulean)
  const ocGrad = cg.createLinearGradient(0, 0, 0, H);
  ocGrad.addColorStop(0, '#092248');
  ocGrad.addColorStop(0.5, '#0b3d7a');
  ocGrad.addColorStop(1, '#092248');
  cg.fillStyle = ocGrad;
  cg.fillRect(0, 0, W, H);

  bg.fillStyle = '#181818';
  bg.fillRect(0, 0, W, H);

  const rng = mulberry32(196907);

  // Stylized recognizable macro continents (lonDeg -> x, latDeg -> y)
  const mapXY = (lon, lat) => [((lon + 180) / 360) * W, ((90 - lat) / 180) * H];
  const LAND_CLUSTERS = [
    // North America
    { lon: -102, lat: 46, rx: 115, ry: 68, desert: false },
    { lon: -115, lat: 58, rx: 75, ry: 40, desert: false },
    { lon: -96, lat: 24, rx: 45, ry: 32, desert: true },
    // South America
    { lon: -60, lat: -14, rx: 64, ry: 78, desert: false },
    { lon: -66, lat: -36, rx: 32, ry: 48, desert: true },
    // Europe & Africa
    { lon: 16, lat: 50, rx: 72, ry: 38, desert: false },
    { lon: 18, lat: 18, rx: 86, ry: 52, desert: true },
    { lon: 24, lat: -12, rx: 56, ry: 54, desert: false },
    // Asia & India & SE Asia
    { lon: 88, lat: 54, rx: 145, ry: 58, desert: false },
    { lon: 102, lat: 34, rx: 110, ry: 48, desert: true },
    { lon: 78, lat: 21, rx: 38, ry: 34, desert: false },
    { lon: 112, lat: 12, rx: 52, ry: 30, desert: false },
    // Australia & Greenland
    { lon: 134, lat: -24, rx: 62, ry: 38, desert: true },
    { lon: -42, lat: 72, rx: 58, ry: 26, ice: true },
  ];

  // Coastal shelf turquoise halo first
  for (const c of LAND_CLUSTERS) {
    const [cx, cy] = mapXY(c.lon, c.lat);
    for (let k = 0; k < 22; k++) {
      const lx = cx + (rng() - 0.5) * c.rx * 1.45;
      const ly = cy + (rng() - 0.5) * c.ry * 1.35;
      const r = 16 + rng() * 34;
      const g = cg.createRadialGradient(lx, ly, r * 0.25, lx, ly, r * 1.35);
      g.addColorStop(0, 'rgba(20, 118, 168, 0.52)');
      g.addColorStop(1, 'rgba(11, 61, 122, 0)');
      cg.fillStyle = g;
      cg.beginPath();
      cg.arc(lx, ly, r * 1.35, 0, Math.PI * 2);
      cg.fill();
    }
  }

  // Continental terrain blobs + elevation bump
  for (const c of LAND_CLUSTERS) {
    const [cx, cy] = mapXY(c.lon, c.lat);
    for (let k = 0; k < 34; k++) {
      const lx = cx + (rng() - 0.5) * c.rx * 1.35;
      const ly = cy + (rng() - 0.5) * c.ry * 1.25;
      const r = 12 + rng() * 32;
      const tone = c.ice
        ? '#e2effa'
        : c.desert && rng() > 0.35
          ? (rng() > 0.5 ? '#c49b5e' : '#9c8652')
          : (rng() > 0.45 ? '#2f7a4d' : '#1f5c3a');

      cg.fillStyle = tone;
      cg.beginPath();
      cg.arc(lx, ly, r, 0, Math.PI * 2);
      cg.fill();

      // Mountain highland specks inside continents
      if (!c.ice && rng() > 0.65) {
        cg.fillStyle = 'rgba(168, 152, 126, 0.55)';
        cg.beginPath();
        cg.arc(lx + (rng() - 0.5) * 10, ly + (rng() - 0.5) * 10, r * 0.42, 0, Math.PI * 2);
        cg.fill();
      }

      const bGrad = bg.createRadialGradient(lx, ly, 2, lx, ly, r * 1.05);
      bGrad.addColorStop(0, 'rgba(220,220,220,0.85)');
      bGrad.addColorStop(0.7, 'rgba(130,130,130,0.5)');
      bGrad.addColorStop(1, 'rgba(24,24,24,0)');
      bg.fillStyle = bGrad;
      bg.beginPath();
      bg.arc(lx, ly, r * 1.05, 0, Math.PI * 2);
      bg.fill();
    }
  }

  // Polar ice caps
  const iceTop = cg.createLinearGradient(0, 0, 0, 56);
  iceTop.addColorStop(0, '#f0f7ff');
  iceTop.addColorStop(0.7, '#d4e8fa');
  iceTop.addColorStop(1, 'rgba(212,232,250,0)');
  cg.fillStyle = iceTop;
  cg.fillRect(0, 0, W, 56);

  const iceBot = cg.createLinearGradient(0, H - 56, 0, H);
  iceBot.addColorStop(0, 'rgba(212,232,250,0)');
  iceBot.addColorStop(0.3, '#d4e8fa');
  iceBot.addColorStop(1, '#f0f7ff');
  cg.fillStyle = iceBot;
  cg.fillRect(0, H - 56, W, 56);

  // Cloud layer canvas
  const cloudCan = document.createElement('canvas');
  cloudCan.width = W;
  cloudCan.height = H;
  const clg = cloudCan.getContext('2d');
  clg.clearRect(0, 0, W, H);
  for (let i = 0; i < 190; i++) {
    const cx = rng() * W;
    const cy = 44 + rng() * (H - 88);
    const rx = 24 + rng() * 68;
    const ry = 7 + rng() * 16;
    const cgGrad = clg.createRadialGradient(cx, cy, 2, cx, cy, rx);
    cgGrad.addColorStop(0, 'rgba(255, 255, 255, 0.56)');
    cgGrad.addColorStop(0.55, 'rgba(240, 248, 255, 0.24)');
    cgGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    clg.save();
    clg.translate(cx, cy);
    clg.scale(1, ry / rx);
    clg.fillStyle = cgGrad;
    clg.beginPath();
    clg.arc(0, 0, rx, 0, Math.PI * 2);
    clg.fill();
    clg.restore();
  }

  const mapTex = new THREE.CanvasTexture(colCan);
  mapTex.colorSpace = THREE.SRGBColorSpace;
  const bumpTex = new THREE.CanvasTexture(bumpCan);
  const cloudTex = new THREE.CanvasTexture(cloudCan);
  cloudTex.colorSpace = THREE.SRGBColorSpace;
  return { mapTex, bumpTex, cloudTex };
}

function makeMoonTextures() {
  const W = 1024;
  const H = 512;

  const colCan = document.createElement('canvas');
  colCan.width = W;
  colCan.height = H;
  const cg = colCan.getContext('2d');

  const bumpCan = document.createElement('canvas');
  bumpCan.width = W;
  bumpCan.height = H;
  const bg = bumpCan.getContext('2d');

  // Highlands regolith base
  cg.fillStyle = '#aeb4be';
  cg.fillRect(0, 0, W, H);
  bg.fillStyle = '#828282';
  bg.fillRect(0, 0, W, H);

  const rng = mulberry32(384400);

  // Basaltic Maria (dark lunar seas)
  for (let i = 0; i < 24; i++) {
    const mx = 140 + rng() * (W - 280);
    const my = 80 + rng() * (H - 160);
    const mr = 38 + rng() * 95;
    const g = cg.createRadialGradient(mx, my, mr * 0.15, mx, my, mr);
    g.addColorStop(0, 'rgba(72, 78, 90, 0.72)');
    g.addColorStop(0.65, 'rgba(92, 98, 110, 0.45)');
    g.addColorStop(1, 'rgba(174, 180, 190, 0)');
    cg.fillStyle = g;
    cg.beginPath();
    cg.arc(mx, my, mr, 0, Math.PI * 2);
    cg.fill();

    bg.fillStyle = 'rgba(65, 65, 65, 0.35)';
    bg.beginPath();
    bg.arc(mx, my, mr * 0.85, 0, Math.PI * 2);
    bg.fill();
  }

  // Fine regolith mottling
  for (let i = 0; i < 240; i++) {
    const sx = rng() * W;
    const sy = rng() * H;
    const sr = 4 + rng() * 18;
    cg.fillStyle = rng() > 0.5 ? 'rgba(225, 230, 238, 0.14)' : 'rgba(65, 70, 82, 0.14)';
    cg.beginPath();
    cg.arc(sx, sy, sr, 0, Math.PI * 2);
    cg.fill();
  }

  // Impact craters with depressed center + bright sunlit outer rim + occasional ejecta rays
  for (let i = 0; i < 95; i++) {
    const cx = 20 + rng() * (W - 40);
    const cy = 24 + rng() * (H - 48);
    const r = i < 12 ? 18 + rng() * 24 : 4 + rng() * 12;

    if (i < 6) {
      for (let k = 0; k < 7; k++) {
        const ang = rng() * Math.PI * 2;
        const rayLen = r * (2.2 + rng() * 2.5);
        cg.strokeStyle = 'rgba(235, 240, 248, 0.18)';
        cg.lineWidth = 1.5;
        cg.beginPath();
        cg.moveTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
        cg.lineTo(cx + Math.cos(ang) * rayLen, cy + Math.sin(ang) * rayLen);
        cg.stroke();
      }
    }

    // Rim highlight + shadow
    cg.fillStyle = 'rgba(72, 76, 86, 0.65)';
    cg.beginPath();
    cg.arc(cx, cy, r, 0, Math.PI * 2);
    cg.fill();

    cg.strokeStyle = 'rgba(232, 238, 246, 0.62)';
    cg.lineWidth = Math.max(1.2, r * 0.15);
    cg.beginPath();
    cg.arc(cx - r * 0.08, cy - r * 0.08, r * 0.96, 0, Math.PI * 2);
    cg.stroke();

    // Bump depth: dark bowl surrounded by bright raised lip
    const bGrad = bg.createRadialGradient(cx, cy, r * 0.15, cx, cy, r * 1.15);
    bGrad.addColorStop(0, 'rgba(30, 30, 30, 0.92)');
    bGrad.addColorStop(0.75, 'rgba(55, 55, 55, 0.72)');
    bGrad.addColorStop(0.92, 'rgba(230, 230, 230, 0.85)');
    bGrad.addColorStop(1, 'rgba(130, 130, 130, 0)');
    bg.fillStyle = bGrad;
    bg.beginPath();
    bg.arc(cx, cy, r * 1.15, 0, Math.PI * 2);
    bg.fill();
  }

  const mapTex = new THREE.CanvasTexture(colCan);
  mapTex.colorSpace = THREE.SRGBColorSpace;
  const bumpTex = new THREE.CanvasTexture(bumpCan);
  return { mapTex, bumpTex };
}

export function createEarthGroup(radius = 12) {
  const group = new THREE.Group();
  const tilt = new THREE.Group();
  tilt.rotation.z = THREE.MathUtils.degToRad(23.4);
  group.add(tilt);

  const { mapTex, bumpTex, cloudTex } = makeEarthTextures();

  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 36),
    new THREE.MeshStandardMaterial({
      map: mapTex,
      bumpMap: bumpTex,
      bumpScale: 0.35,
      roughness: 0.68,
      metalness: 0.08,
    })
  );
  tilt.add(surface);

  const clouds = new THREE.Mesh(
    new THREE.SphereGeometry(radius * 1.018, 40, 30),
    new THREE.MeshStandardMaterial({
      map: cloudTex,
      transparent: true,
      opacity: 0.78,
      roughness: 0.92,
      depthWrite: false,
    })
  );
  tilt.add(clouds);

  // Atmospheric Fresnel Blue Rim Halo (compatible across WebGL & SwiftShader)
  const atmosMat = new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color('#38bdf8') },
    },
    vertexShader: `
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform vec3 uColor;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float fresnel = pow(clamp(1.0 - max(0.0, dot(n, v)), 0.0, 1.0), 2.6);
        gl_FragColor = vec4(uColor * 1.35, fresnel * 0.72);
      }
    `,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const atmos = new THREE.Mesh(new THREE.SphereGeometry(radius * 1.065, 40, 30), atmosMat);
  tilt.add(atmos);

  return { group, surface, clouds };
}

export function createMoonGroup(radius = 16) {
  const group = new THREE.Group();
  const { mapTex, bumpTex } = makeMoonTextures();

  const surface = new THREE.Mesh(
    new THREE.SphereGeometry(radius, 48, 36),
    new THREE.MeshStandardMaterial({
      map: mapTex,
      bumpMap: bumpTex,
      bumpScale: 0.65,
      roughness: 0.94,
      metalness: 0.02,
    })
  );
  group.add(surface);

  return { group, surface };
}
