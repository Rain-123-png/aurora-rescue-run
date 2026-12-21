// terrain.js — the night fjord Aurora Rescue Run is flown over.
//
// One analytic heightfield drives everything: the mesh the pilot sees, the
// ground the physics model lands on, and where trees, houses and ice floes
// are allowed to stand. A winding fjord channel is carved through seeded
// gaussian peaks, then flat pads are blended in for the two strips, the
// village, the lighthouse point and the flare site, so groundHeight(x, z)
// is exact everywhere — no raycasts, no surprises at touchdown.
//
// Layout (metres, x east, z south): Fjord Field home strip at the origin
// heading east, the lit village on its bay at (520, -420), the lighthouse
// point east of it, the distress flare on the far shore at (-80, -860), and
// the Glacier Camp ice strip at (-900, -1100) heading north.

import * as THREE from 'three';

export const HOME = { x: 0, z: 0, heading: Math.PI / 2, length: 260, width: 22, elev: 6, name: 'Fjord Field' };
export const CAMP = { x: -900, z: -1100, heading: 0, length: 220, width: 20, elev: 14, name: 'Glacier Camp' };
export const VILLAGE = { x: 520, z: -420, elev: 4 };
export const LIGHTHOUSE = { x: 648, z: -318, elev: 7 };
export const FLARE_SITE = { x: -80, z: -860, elev: 3 };
export const LAKE = { x: -350, z: -420, r: 165, elev: 2 };

// The fjord spine: the channel the water follows from the open sea in the
// south, past the home strip and the village bay, up to the glacier inlet.
const SPINE = [
  [320, 1150], [190, 580], [115, 210], [235, -140], [435, -350],
  [300, -620], [-60, -830], [-420, -980], [-820, -1080], [-1180, -1260],
];

const PADS = [
  { x: HOME.x, z: HOME.z, r: 225, elev: HOME.elev },
  { x: CAMP.x, z: CAMP.z, r: 205, elev: CAMP.elev },
  { x: VILLAGE.x, z: VILLAGE.z, r: 165, elev: VILLAGE.elev },
  { x: LIGHTHOUSE.x, z: LIGHTHOUSE.z, r: 75, elev: LIGHTHOUSE.elev },
  { x: FLARE_SITE.x, z: FLARE_SITE.z, r: 85, elev: FLARE_SITE.elev },
  { x: LAKE.x, z: LAKE.z, r: LAKE.r + 40, elev: LAKE.elev },
];

// Deterministic random: the same fjord every sortie, and in every screenshot.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const PEAKS = (() => {
  const rand = mulberry32(20261220);
  const peaks = [];
  for (let i = 0; i < 64; i++) {
    peaks.push({
      x: (rand() * 2 - 1) * 1750,
      z: (rand() * 2 - 1) * 1750,
      amp: 45 + rand() * 150,
      sigma: 270 + rand() * 350,
    });
  }
  return peaks;
})();

const clamp01 = (v) => Math.min(1, Math.max(0, v));
const smoothstep = (a, b, v) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function distanceToSpine(x, z) {
  let best = Infinity;
  for (let i = 0; i < SPINE.length - 1; i++) {
    const [ax, az] = SPINE[i], [bx, bz] = SPINE[i + 1];
    const abx = bx - ax, abz = bz - az;
    const t = clamp01(((x - ax) * abx + (z - az) * abz) / (abx * abx + abz * abz));
    const dx = x - (ax + abx * t), dz = z - (az + abz * t);
    best = Math.min(best, Math.hypot(dx, dz));
  }
  return best;
}

// The heightfield itself. Pure and cheap enough to sample per physics step
// and per terrain vertex.
export function groundHeight(x, z) {
  let h = 14
    + 9 * Math.sin(x * 0.004 + 1.7) * Math.cos(z * 0.0034)
    + 6 * Math.sin((x + z) * 0.009);
  for (const p of PEAKS) {
    const dx = x - p.x, dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < p.sigma * p.sigma * 9) h += p.amp * Math.exp(-d2 / (2 * p.sigma * p.sigma));
  }
  // Carve the fjord: below sea level on the spine, walls rising either side.
  const d = distanceToSpine(x, z);
  const channel = -16 + 10 * smoothstep(0, 160, d);
  h = channel + (h - channel) * smoothstep(105, 580, d);
  // Flatten the pads the sortie depends on.
  for (const pad of PADS) {
    const dist = Math.hypot(x - pad.x, z - pad.z);
    if (dist < pad.r) {
      const t = smoothstep(pad.r, pad.r * 0.42, dist);
      h = h * (1 - t) + pad.elev * t;
    }
  }
  return h;
}

function inRect(x, z, cx, cz, halfLen, halfWid, heading) {
  const dx = x - cx, dz = z - cz;
  const along = dx * Math.sin(heading) - dz * Math.cos(heading);
  const across = dx * Math.cos(heading) + dz * Math.sin(heading);
  return Math.abs(along) <= halfLen && Math.abs(across) <= halfWid;
}

// What the skis are on. Physics reads friction and braking from this name.
export function surfaceAt(x, z) {
  if (inRect(x, z, HOME.x, HOME.z, HOME.length / 2 + 4, HOME.width / 2 + 2, HOME.heading)) return 'runway';
  if (inRect(x, z, CAMP.x, CAMP.z, CAMP.length / 2 + 4, CAMP.width / 2 + 2, CAMP.heading)) return 'ice';
  if (Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) return 'ice';
  const h = groundHeight(x, z);
  if (h < 0.4) return 'water';
  if (h < 30) return 'snow';
  return 'rock';
}

// --- shared canvas textures -------------------------------------------------

export function makeGlowTexture(inner = 'rgba(255,255,255,1)', outer = 'rgba(255,255,255,0)') {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 2, 64, 64, 64);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.35, inner.replace(/[\d.]+\)$/, '0.45)'));
  grad.addColorStop(1, outer);
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function runwayTexture(kind, numbers) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 1024;
  const g = c.getContext('2d');
  if (kind === 'ice') {
    g.fillStyle = '#a9c8de'; g.fillRect(0, 0, 256, 1024);
    const rand = mulberry32(7);
    for (let i = 0; i < 260; i++) {
      g.fillStyle = `rgba(255,255,255,${0.05 + rand() * 0.16})`;
      g.fillRect(rand() * 256, rand() * 1024, 8 + rand() * 42, 2 + rand() * 5);
    }
    g.strokeStyle = 'rgba(70,110,140,0.5)';
  } else {
    g.fillStyle = '#232a33'; g.fillRect(0, 0, 256, 1024);
    const rand = mulberry32(11);
    for (let i = 0; i < 500; i++) {
      g.fillStyle = `rgba(255,255,255,${rand() * 0.05})`;
      g.fillRect(rand() * 256, rand() * 1024, 3, 3);
    }
    g.strokeStyle = 'rgba(200,220,240,0.35)';
  }
  // Edge lines, centreline dashes, threshold bars, designator numbers.
  g.lineWidth = 5;
  g.beginPath(); g.moveTo(10, 0); g.lineTo(10, 1024); g.moveTo(246, 0); g.lineTo(246, 1024); g.stroke();
  g.fillStyle = kind === 'ice' ? 'rgba(30,70,110,0.85)' : 'rgba(240,248,255,0.92)';
  for (let y = 90; y < 960; y += 92) g.fillRect(122, y, 12, 52);
  for (const y0 of [18, 1024 - 74]) {
    for (let i = 0; i < 6; i++) g.fillRect(26 + i * 36, y0, 20, 56);
  }
  g.font = 'bold 64px Arial';
  g.textAlign = 'center';
  g.save(); g.translate(128, 190); g.fillText(numbers[0], 0, 0); g.restore();
  g.save(); g.translate(128, 1024 - 150); g.rotate(Math.PI); g.fillText(numbers[1], 0, 0); g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function houseTexture(rand, wall) {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = wall; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(0,0,0,${rand() * 0.08})`;
    g.fillRect(rand() * 128, rand() * 128, 4, 2);
  }
  // Warm lit windows: the village reads as inhabited from the air.
  for (let row = 0; row < 2; row++) {
    for (let col = 0; col < 3; col++) {
      const lit = rand() > 0.28;
      g.fillStyle = lit ? '#ffd98a' : '#16283e';
      g.fillRect(16 + col * 38, 26 + row * 52, 22, 30);
      g.strokeStyle = 'rgba(20,16,12,0.8)'; g.lineWidth = 3;
      g.strokeRect(16 + col * 38, 26 + row * 52, 22, 30);
      g.beginPath();
      g.moveTo(27 + col * 38, 26 + row * 52); g.lineTo(27 + col * 38, 56 + row * 52);
      g.stroke();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function lighthouseTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const g = c.getContext('2d');
  for (let i = 0; i < 6; i++) {
    g.fillStyle = i % 2 ? '#c33b2e' : '#f2ede2';
    g.fillRect(0, i * 43, 128, 43);
  }
  g.fillStyle = '#1c2733';
  g.fillRect(54, 196, 20, 34); // door
  g.fillRect(56, 60, 16, 22);  // window
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// --- builders ---------------------------------------------------------------

const MAT = {
  trunk: new THREE.MeshStandardMaterial({ color: 0x3a2a1e, roughness: 1 }),
  pine: new THREE.MeshStandardMaterial({ color: 0x1e4a38, roughness: 1, flatShading: true }),
  rock: new THREE.MeshStandardMaterial({ color: 0x565d6a, roughness: 1, flatShading: true }),
  snow: new THREE.MeshStandardMaterial({ color: 0xe9f2fc, roughness: 0.92 }),
  crate: new THREE.MeshStandardMaterial({ color: 0x8a6a42, roughness: 0.95 }),
  drumRed: new THREE.MeshStandardMaterial({ color: 0xb03a2a, roughness: 0.6, metalness: 0.25 }),
  drumBlue: new THREE.MeshStandardMaterial({ color: 0x2a5a8a, roughness: 0.6, metalness: 0.25 }),
  darkMetal: new THREE.MeshStandardMaterial({ color: 0x2c343e, roughness: 0.55, metalness: 0.5 }),
};

function box(w, h, d, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

function buildGroundMesh() {
  const SIZE = 3900, SEG = 244;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const cSnow = new THREE.Color(0xbdd2ec), cSnowShadow = new THREE.Color(0x7e9cc4);
  const cRock = new THREE.Color(0x4a5262), cPine = new THREE.Color(0x1d4232);
  const cShore = new THREE.Color(0xa9c8e2), cBed = new THREE.Color(0x14334e);
  const tmp = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const h = groundHeight(x, z);
    pos.setY(i, h);
    const slope = Math.abs(groundHeight(x + 9, z) - h) + Math.abs(groundHeight(x, z + 9) - h);
    if (h < 0.2) tmp.copy(cBed).lerp(cShore, clamp01((h + 9) / 9));
    else if (h < 1.6) tmp.copy(cShore);
    else {
      tmp.copy(cSnow).lerp(cSnowShadow, clamp01(h / 260));
      const pineBand = smoothstep(46, 18, h) * (0.5 + 0.5 * Math.sin(x * 0.021 + z * 0.017));
      tmp.lerp(cPine, clamp01(pineBand) * 0.55);
      tmp.lerp(cRock, smoothstep(11, 25, slope) * 0.8);
      tmp.lerp(cRock, smoothstep(190, 320, h) * 0.35);
    }
    const jitter = 0.96 + 0.07 * Math.sin(x * 12.9898 + z * 78.233);
    colors[i * 3] = tmp.r * jitter;
    colors[i * 3 + 1] = tmp.g * jitter;
    colors[i * 3 + 2] = tmp.b * jitter;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.96, flatShading: true,
  }));
  mesh.receiveShadow = true;
  return mesh;
}

function buildSeaAndIce(rand) {
  const group = new THREE.Group();
  const sea = new THREE.Mesh(
    new THREE.CircleGeometry(3200, 48),
    new THREE.MeshStandardMaterial({
      color: 0x0f3a63, roughness: 0.3, metalness: 0.15,
      emissive: 0x082a48, emissiveIntensity: 0.85,
    }),
  );
  sea.rotation.x = -Math.PI / 2;
  sea.position.y = 0;
  sea.receiveShadow = true;
  group.add(sea);

  const lake = new THREE.Mesh(
    new THREE.CircleGeometry(LAKE.r, 40),
    new THREE.MeshStandardMaterial({ color: 0xb9d7ea, roughness: 0.22, metalness: 0.05 }),
  );
  lake.rotation.x = -Math.PI / 2;
  lake.position.set(LAKE.x, LAKE.elev + 0.15, LAKE.z);
  lake.receiveShadow = true;
  group.add(lake);

  // Ice floes drifting on the fjord.
  const floeGeo = new THREE.CylinderGeometry(1, 1.15, 0.7, 7);
  const floeMat = new THREE.MeshStandardMaterial({ color: 0xd7e9f6, roughness: 0.85, flatShading: true });
  const floes = new THREE.InstancedMesh(floeGeo, floeMat, 150);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  let placed = 0, guard = 0;
  while (placed < 150 && guard++ < 4000) {
    const x = (rand() * 2 - 1) * 1500, z = (rand() * 2 - 1) * 1500;
    if (groundHeight(x, z) > -1.5) continue;
    const s = 3 + rand() * 13;
    e.set(0, rand() * Math.PI, 0); q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, 0.1, z), q, new THREE.Vector3(s, 1, s * (0.6 + rand() * 0.7)));
    floes.setMatrixAt(placed++, m);
  }
  floes.count = placed;
  group.add(floes);
  return group;
}

function buildForestAndRocks(rand) {
  const group = new THREE.Group();
  const COUNT = 1150;
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 2.4, 5);
  const coneGeo = new THREE.ConeGeometry(2.1, 6.4, 7);
  const cone2Geo = new THREE.ConeGeometry(1.35, 4.2, 7);
  const trunks = new THREE.InstancedMesh(trunkGeo, MAT.trunk, COUNT);
  const cones = new THREE.InstancedMesh(coneGeo, MAT.pine, COUNT);
  const cones2 = new THREE.InstancedMesh(cone2Geo, MAT.pine, COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const v = new THREE.Vector3(), sc = new THREE.Vector3();
  let placed = 0, guard = 0;
  while (placed < COUNT && guard++ < 30000) {
    const x = (rand() * 2 - 1) * 1650, z = (rand() * 2 - 1) * 1650;
    const h = groundHeight(x, z);
    if (h < 2 || h > 62) continue;
    if (Math.abs(groundHeight(x + 8, z) - h) > 4.5) continue;
    if (distanceToSpine(x, z) < 78) continue;
    let nearPad = false;
    for (const pad of PADS) if (Math.hypot(x - pad.x, z - pad.z) < pad.r * 0.92) nearPad = true;
    if (nearPad) continue;
    const s = 0.75 + rand() * 0.95;
    e.set(0, rand() * Math.PI * 2, 0); q.setFromEuler(e);
    sc.set(s, s, s);
    v.set(x, h + 1.1 * s, z); m.compose(v, q, sc); trunks.setMatrixAt(placed, m);
    v.set(x, h + (2.2 + 3.2) * s, z); m.compose(v, q, sc); cones.setMatrixAt(placed, m);
    v.set(x, h + (2.2 + 6.0) * s, z); m.compose(v, q, sc); cones2.setMatrixAt(placed, m);
    placed++;
  }
  trunks.count = cones.count = cones2.count = placed;
  cones.castShadow = cones2.castShadow = true;
  group.add(trunks, cones, cones2);

  const rocks = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), MAT.rock, 240);
  placed = 0; guard = 0;
  while (placed < 240 && guard++ < 6000) {
    const x = (rand() * 2 - 1) * 1650, z = (rand() * 2 - 1) * 1650;
    const h = groundHeight(x, z);
    if (h < 0.5 || h > 240) continue;
    const s = 0.8 + rand() * 3.4;
    e.set(rand() * 3, rand() * 3, rand() * 3); q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, h + s * 0.3, z), q, new THREE.Vector3(s, s * 0.75, s));
    rocks.setMatrixAt(placed++, m);
  }
  rocks.count = placed;
  rocks.castShadow = true;
  group.add(rocks);
  return group;
}

function buildRunway(strip, kind, numbers, lightColor) {
  const group = new THREE.Group();
  const surf = new THREE.Mesh(
    new THREE.PlaneGeometry(strip.width, strip.length),
    new THREE.MeshStandardMaterial({ map: runwayTexture(kind, numbers), roughness: kind === 'ice' ? 0.3 : 0.9 }),
  );
  surf.rotation.x = -Math.PI / 2;
  surf.rotation.z = strip.heading; // plane's +y (texture up) toward heading
  surf.position.set(strip.x, strip.elev + 0.12, strip.z);
  surf.receiveShadow = true;
  group.add(surf);

  // Edge lights: the strip reads from a mile out on a dark night.
  const lightGeo = new THREE.SphereGeometry(0.32, 8, 6);
  const lightMat = new THREE.MeshBasicMaterial({ color: lightColor });
  const glowTex = makeGlowTexture('rgba(255,210,140,1)');
  const steps = Math.floor(strip.length / 26);
  const lights = new THREE.InstancedMesh(lightGeo, lightMat, (steps + 1) * 2);
  const m = new THREE.Matrix4();
  let idx = 0;
  for (let i = 0; i <= steps; i++) {
    const along = -strip.length / 2 + (i / steps) * strip.length;
    for (const side of [-1, 1]) {
      const across = side * (strip.width / 2 + 1.6);
      const x = strip.x + Math.sin(strip.heading) * along + Math.cos(strip.heading) * across;
      const z = strip.z - Math.cos(strip.heading) * along + Math.sin(strip.heading) * across;
      m.makeTranslation(x, strip.elev + 0.55, z);
      lights.setMatrixAt(idx++, m);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, color: lightColor, transparent: true, opacity: 0.5,
        depthWrite: false, blending: THREE.AdditiveBlending,
      }));
      glow.scale.setScalar(4.2);
      glow.position.set(x, strip.elev + 0.55, z);
      group.add(glow);
    }
  }
  group.add(lights);
  return group;
}

function windsock(x, z, elev) {
  const group = new THREE.Group();
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 6, 6), MAT.darkMetal);
  pole.position.set(x, elev + 3, z);
  group.add(pole);
  const sock = new THREE.Mesh(
    new THREE.ConeGeometry(0.55, 3.4, 8, 1, true),
    new THREE.MeshStandardMaterial({ color: 0xe86a2a, roughness: 0.8, side: THREE.DoubleSide }),
  );
  sock.rotation.z = Math.PI / 2 - 0.18;
  sock.position.set(x + 1.7, elev + 5.8, z);
  group.add(sock);
  group.userData.sock = sock;
  return group;
}

function buildHomeBase() {
  const group = new THREE.Group();
  const y = HOME.elev;
  // Hangar: half-cylinder shell, dark door, snow on the roof line.
  const hangar = new THREE.Group();
  const shell = new THREE.Mesh(
    new THREE.CylinderGeometry(9, 9, 20, 18, 1, true, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x7a3b2e, roughness: 0.75, side: THREE.DoubleSide }),
  );
  shell.rotation.z = Math.PI / 2;
  shell.rotation.y = Math.PI / 2;
  shell.castShadow = true;
  hangar.add(shell);
  const door = new THREE.Mesh(
    new THREE.CircleGeometry(9, 18, 0, Math.PI),
    new THREE.MeshStandardMaterial({ color: 0x222b36, roughness: 0.9, side: THREE.DoubleSide }),
  );
  door.position.z = 10;
  hangar.add(door);
  const back = door.clone(); back.position.z = -10; back.rotation.y = Math.PI;
  hangar.add(back);
  hangar.position.set(-38, y, 52);
  group.add(hangar);

  for (let i = 0; i < 7; i++) {
    const drum = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.62, 1.7, 10),
      i % 2 ? MAT.drumRed : MAT.drumBlue,
    );
    drum.position.set(-14 + (i % 4) * 1.6, y + 0.85, 34 + Math.floor(i / 4) * 1.7);
    drum.castShadow = true;
    group.add(drum);
  }
  for (let i = 0; i < 5; i++) {
    const crate = box(1.5, 1.5, 1.5, MAT.crate, 16 + (i % 3) * 1.7, y + 0.75 + Math.floor(i / 3) * 1.5, 30);
    crate.rotation.y = i * 0.4;
    group.add(crate);
  }
  // Rescue hut with a lit window beside the apron.
  const hut = box(7, 3.6, 5, new THREE.MeshStandardMaterial({
    map: houseTexture(mulberry32(31), '#5a4632'), roughness: 0.9,
  }), 30, y + 1.8, 42);
  group.add(hut);
  const hutRoof = new THREE.Mesh(new THREE.ConeGeometry(5.4, 2.4, 4), MAT.snow);
  hutRoof.rotation.y = Math.PI / 4;
  hutRoof.scale.set(1.25, 1, 0.9);
  hutRoof.position.set(30, y + 4.8, 42);
  hutRoof.castShadow = true;
  group.add(hutRoof);
  return group;
}

function buildVillage(rand) {
  const group = new THREE.Group();
  const walls = ['#7a4a38', '#5d6b7a', '#8a6a4a', '#6b4a5a', '#4a6b5e', '#97785a'];
  const roofMats = [0x3c4654, 0x5e3428, 0x2e3a46].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.95, flatShading: true }));
  const glowTex = makeGlowTexture('rgba(255,196,110,1)');

  for (let i = 0; i < 27; i++) {
    const ang = rand() * Math.PI * 2;
    const dist = 18 + rand() * 105;
    const x = VILLAGE.x + Math.cos(ang) * dist;
    const z = VILLAGE.z + Math.sin(ang) * dist * 0.8;
    if (groundHeight(x, z) < 1.2) continue;
    const w = 6 + rand() * 5, d = 5 + rand() * 4, h = 3.6 + rand() * 2.6;
    const y = groundHeight(x, z);
    const house = box(w, h, d, new THREE.MeshStandardMaterial({
      map: houseTexture(rand, walls[i % walls.length]), roughness: 0.92,
    }), x, y + h / 2, z);
    house.rotation.y = rand() * Math.PI;
    group.add(house);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.78, 2.6 + rand(), 4),
      roofMats[i % roofMats.length]);
    roof.rotation.y = house.rotation.y + Math.PI / 4;
    roof.scale.set(w / Math.max(w, d), 1, d / Math.max(w, d));
    roof.position.set(x, y + h + 1.3, z);
    roof.castShadow = true;
    group.add(roof);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.5, 1.5, 4), MAT.snow);
    cap.rotation.copy(roof.rotation);
    cap.scale.copy(roof.scale);
    cap.position.set(x, y + h + 2.5, z);
    group.add(cap);
  }

  // Church with a spire and one tall lit window.
  const churchY = groundHeight(VILLAGE.x - 30, VILLAGE.z - 46);
  const church = box(9, 7, 14, new THREE.MeshStandardMaterial({
    map: houseTexture(mulberry32(99), '#e8e2d4'), roughness: 0.9,
  }), VILLAGE.x - 30, churchY + 3.5, VILLAGE.z - 46);
  group.add(church);
  const spire = new THREE.Mesh(new THREE.ConeGeometry(3.4, 9, 4),
    new THREE.MeshStandardMaterial({ color: 0x2e3a46, roughness: 0.9, flatShading: true }));
  spire.rotation.y = Math.PI / 4;
  spire.position.set(VILLAGE.x - 30, churchY + 11.5, VILLAGE.z - 52);
  spire.castShadow = true;
  group.add(spire);

  // Harbour dock and boats on the bay side.
  const dock = box(4, 0.5, 34, MAT.crate, VILLAGE.x - 88, 1.1, VILLAGE.z + 26);
  dock.rotation.y = 0.5;
  group.add(dock);
  for (let i = 0; i < 4; i++) {
    const boat = new THREE.Group();
    const hull = box(2.2, 1.1, 7, i % 2 ? MAT.drumRed : MAT.drumBlue, 0, 0.4, 0);
    boat.add(hull);
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 7, 5), MAT.trunk);
    mast.position.y = 4;
    boat.add(mast);
    const sail = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshStandardMaterial({ color: 0xe8eef4, side: THREE.DoubleSide, roughness: 0.9 }),
    );
    sail.geometry.setAttribute('position', new THREE.BufferAttribute(
      new Float32Array([0, 1, 0, 0, 7.2, 0, 0, 1.2, 3.4]), 3));
    sail.geometry.computeVertexNormals();
    boat.add(sail);
    boat.position.set(VILLAGE.x - 96 - rand() * 26, 0.1, VILLAGE.z + 6 + i * 15);
    boat.rotation.y = rand() * Math.PI;
    group.add(boat);
  }

  // Shore road lamps with warm glows.
  for (let i = 0; i < 9; i++) {
    const x = VILLAGE.x - 92 + i * 24, z = VILLAGE.z + 58 - Math.sin(i * 0.7) * 12;
    const y = Math.max(groundHeight(x, z), 1.5);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 5, 5), MAT.darkMetal);
    pole.position.set(x, y + 2.5, z);
    group.add(pole);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xffc46e }));
    bulb.position.set(x, y + 5.1, z);
    group.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xffbe6a, transparent: true, opacity: 0.65,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(7);
    glow.position.copy(bulb.position);
    group.add(glow);
  }
  return group;
}

function buildLighthouse() {
  const group = new THREE.Group();
  const y = LIGHTHOUSE.elev;
  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(2.6, 3.6, 21, 14),
    new THREE.MeshStandardMaterial({ map: lighthouseTexture(), roughness: 0.8 }),
  );
  tower.position.set(LIGHTHOUSE.x, y + 10.5, LIGHTHOUSE.z);
  tower.castShadow = true;
  group.add(tower);
  const gallery = new THREE.Mesh(new THREE.CylinderGeometry(3.3, 3.3, 0.7, 14), MAT.darkMetal);
  gallery.position.set(LIGHTHOUSE.x, y + 21.3, LIGHTHOUSE.z);
  group.add(gallery);
  const lamp = new THREE.Mesh(
    new THREE.CylinderGeometry(1.7, 1.7, 2.6, 10),
    new THREE.MeshBasicMaterial({ color: 0xfff2c4 }),
  );
  lamp.position.set(LIGHTHOUSE.x, y + 22.9, LIGHTHOUSE.z);
  group.add(lamp);
  const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 2.2, 10),
    new THREE.MeshStandardMaterial({ color: 0x8a2f24, roughness: 0.8 }));
  cap.position.set(LIGHTHOUSE.x, y + 25.3, LIGHTHOUSE.z);
  group.add(cap);

  // Rotating beams: two additive cones sweeping the fjord.
  const beams = new THREE.Group();
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0xffe9b0, transparent: true, opacity: 0.13,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  });
  for (const dir of [1, -1]) {
    const beam = new THREE.Mesh(new THREE.ConeGeometry(17, 330, 18, 1, true), beamMat);
    beam.rotation.z = dir * Math.PI / 2;
    beam.position.x = dir * 165;
    beams.add(beam);
  }
  beams.position.set(LIGHTHOUSE.x, y + 22.9, LIGHTHOUSE.z);
  beams.rotation.z = 0.045;
  group.add(beams);

  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(255,240,190,1)'), color: 0xffedb5,
    transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  glow.scale.setScalar(26);
  glow.position.copy(lamp.position);
  group.add(glow);
  group.userData.beams = beams;
  return group;
}

function buildCamp(rand) {
  const group = new THREE.Group();
  const y = CAMP.elev;
  const tentMats = [0xe86a2a, 0xd84a30, 0xe8a02a].map(
    (c) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true }));
  for (let i = 0; i < 4; i++) {
    const x = CAMP.x + 34 + (i % 2) * 13, z = CAMP.z - 30 + Math.floor(i / 2) * 16;
    const tent = new THREE.Mesh(new THREE.ConeGeometry(4.6, 3.6, 4), tentMats[i % 3]);
    tent.rotation.y = Math.PI / 4 + rand() * 0.5;
    tent.position.set(x, y + 1.8, z);
    tent.castShadow = true;
    group.add(tent);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: makeGlowTexture('rgba(255,190,110,1)'), color: 0xffbe6a,
      transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(6);
    glow.position.set(x, y + 1.6, z);
    group.add(glow);
  }
  // Rescue sled, crates, drums, marker flags along the strip.
  const sled = new THREE.Group();
  sled.add(box(1.6, 0.35, 4.6, MAT.drumRed, 0, 0.55, 0));
  sled.add(box(0.16, 0.16, 5.2, MAT.darkMetal, -0.7, 0.12, 0));
  sled.add(box(0.16, 0.16, 5.2, MAT.darkMetal, 0.7, 0.12, 0));
  sled.add(box(1.3, 0.7, 2.2, MAT.crate, 0, 1.1, -0.6));
  sled.position.set(CAMP.x + 22, y, CAMP.z + 26);
  sled.rotation.y = 0.4;
  group.add(sled);
  for (let i = 0; i < 6; i++) {
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.62, 1.7, 10),
      i % 2 ? MAT.drumBlue : MAT.drumRed);
    drum.position.set(CAMP.x + 26 + (i % 3) * 1.6, y + 0.85, CAMP.z + 44 + Math.floor(i / 3) * 1.7);
    drum.castShadow = true;
    group.add(drum);
  }
  const flagMat = new THREE.MeshBasicMaterial({ color: 0xff7a2a, side: THREE.DoubleSide });
  for (let i = 0; i < 8; i++) {
    const along = -CAMP.length / 2 + i * (CAMP.length / 7);
    for (const side of [-1, 1]) {
      const x = CAMP.x + side * (CAMP.width / 2 + 3.4), z = CAMP.z + along;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 2.2, 4), MAT.darkMetal);
      pole.position.set(x, y + 1.1, z);
      group.add(pole);
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.7), flagMat);
      flag.position.set(x + 0.55, y + 1.95, z);
      group.add(flag);
    }
  }
  return group;
}

function buildFlareSite() {
  const group = new THREE.Group();
  const y = FLARE_SITE.elev;
  // Wrecked tent and two survivors in orange parkas waving at the sky.
  const wreck = new THREE.Mesh(new THREE.ConeGeometry(4.2, 2.6, 4),
    new THREE.MeshStandardMaterial({ color: 0xb84a28, roughness: 1, flatShading: true }));
  wreck.rotation.set(0.24, 0.6, 0.18);
  wreck.position.set(FLARE_SITE.x + 5, y + 1.1, FLARE_SITE.z + 3);
  wreck.castShadow = true;
  group.add(wreck);
  const parka = new THREE.MeshStandardMaterial({ color: 0xe86a1e, roughness: 0.9 });
  const arms = [];
  for (let i = 0; i < 2; i++) {
    const person = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.55, 1.5, 8), parka);
    body.position.y = 0.95;
    person.add(body);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xe8b48f, roughness: 0.8 }));
    head.position.y = 2.0;
    person.add(head);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.15, 6), parka);
    arm.geometry.translate(0, 0.55, 0);
    arm.position.set(0.5, 1.55, 0);
    person.add(arm);
    arms.push(arm);
    person.position.set(FLARE_SITE.x - 3 + i * 4.5, y, FLARE_SITE.z - 2 + i * 2);
    group.add(person);
  }
  // The distress flare itself: bright core, big glow, orange smoke column.
  const flare = new THREE.Mesh(new THREE.SphereGeometry(0.5, 10, 8),
    new THREE.MeshBasicMaterial({ color: 0xffd9a0 }));
  flare.position.set(FLARE_SITE.x, y + 0.7, FLARE_SITE.z);
  group.add(flare);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(255,150,60,1)'), color: 0xff8a3a,
    transparent: true, opacity: 0.95, depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  glow.scale.setScalar(30);
  glow.position.copy(flare.position);
  group.add(glow);
  const light = new THREE.PointLight(0xff8a3a, 900, 190, 1.9);
  light.position.set(FLARE_SITE.x, y + 6, FLARE_SITE.z);
  group.add(light);

  const SMOKE = 90;
  const smokePos = new Float32Array(SMOKE * 3);
  const smokeSeed = new Float32Array(SMOKE);
  for (let i = 0; i < SMOKE; i++) smokeSeed[i] = Math.random();
  const smokeGeo = new THREE.BufferGeometry();
  smokeGeo.setAttribute('position', new THREE.BufferAttribute(smokePos, 3));
  const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({
    color: 0xff9a55, size: 5.5, transparent: true, opacity: 0.4,
    map: makeGlowTexture('rgba(255,160,90,1)'), depthWrite: false,
    blending: THREE.AdditiveBlending, sizeAttenuation: true,
  }));
  smoke.frustumCulled = false;
  group.add(smoke);
  group.userData = { arms, glow, smoke, smokeSeed };
  return group;
}

// Builds the whole world and returns its animation hook.
export function buildTerrain(scene) {
  const rand = mulberry32(424242);
  const world = new THREE.Group();
  world.add(buildGroundMesh());
  world.add(buildSeaAndIce(rand));
  world.add(buildForestAndRocks(rand));
  world.add(buildRunway(HOME, 'asphalt', ['09', '27'], 0xffc46e));
  world.add(buildRunway(CAMP, 'ice', ['36', '18'], 0x7ad4ff));
  world.add(buildHomeBase());
  world.add(buildVillage(rand));
  const lighthouse = buildLighthouse();
  world.add(lighthouse);
  world.add(buildCamp(rand));
  const flareSite = buildFlareSite();
  world.add(flareSite);
  const sockHome = windsock(52, -26, HOME.elev);
  const sockCamp = windsock(CAMP.x - 24, CAMP.z + 70, CAMP.elev);
  world.add(sockHome, sockCamp);
  scene.add(world);

  const smokePos = flareSite.userData.smoke.geometry.attributes.position;
  function update(t) {
    lighthouse.userData.beams.rotation.y = t * 0.32;
    for (const sock of [sockHome.userData.sock, sockCamp.userData.sock]) {
      sock.rotation.y = Math.sin(t * 0.7) * 0.35;
      sock.rotation.z = Math.PI / 2 - 0.18 + Math.sin(t * 2.3) * 0.07;
    }
    flareSite.userData.arms.forEach((arm, i) => {
      arm.rotation.z = -2.4 + Math.sin(t * 5.2 + i * 1.7) * 0.65;
    });
    flareSite.userData.glow.material.opacity = 0.82 + Math.sin(t * 9) * 0.14;
    const seeds = flareSite.userData.smokeSeed;
    for (let i = 0; i < seeds.length; i++) {
      const life = (seeds[i] + t * 0.055) % 1;
      smokePos.setXYZ(i,
        FLARE_SITE.x + Math.sin(seeds[i] * 40 + life * 5) * (1 + life * 5) + life * 16,
        FLARE_SITE.elev + 1 + life * 58,
        FLARE_SITE.z + Math.cos(seeds[i] * 31 + life * 4) * (1 + life * 5));
    }
    smokePos.needsUpdate = true;
  }
  return { update };
}
