// sky.js — the arctic night Aurora Rescue Run is flown under.
//
// A gradient dome with a fading star field, three animated aurora curtains
// (shader ribbons whose lower edge waves and whose colour runs green to
// violet), a moon with a halo, drifting cloud puffs, cold fog, and the
// lighting rig: moonlight with a shadow camera that follows the plane, a
// blue hemisphere, and a faint warm bounce so the village side of the
// aeroplane never goes fully black in screenshots.

import * as THREE from 'three';
import { makeGlowTexture, mulberry32 } from './terrain.js';

export const MOON_DIRECTION = new THREE.Vector3(-0.45, 0.62, -0.64).normalize();

const DOME_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const DOME_FRAG = `
  varying vec3 vDir;
  uniform vec3 uMoonDir;
  void main() {
    float h = clamp(vDir.y, -0.08, 1.0);
    vec3 horizon = vec3(0.09, 0.18, 0.33);
    vec3 mid     = vec3(0.035, 0.085, 0.20);
    vec3 zenith  = vec3(0.010, 0.028, 0.085);
    vec3 col = mix(horizon, mid, smoothstep(0.0, 0.28, h));
    col = mix(col, zenith, smoothstep(0.25, 0.85, h));
    // A breath of green near the horizon where the aurora lives.
    col += vec3(0.03, 0.16, 0.07) * pow(1.0 - abs(h - 0.16), 6.0);
    // Moon halo.
    float m = max(dot(normalize(vDir), uMoonDir), 0.0);
    col += vec3(0.55, 0.62, 0.75) * (pow(m, 220.0) * 0.9 + pow(m, 18.0) * 0.16);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const AURORA_VERT = `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uPhase;
  void main() {
    vUv = uv;
    vec3 p = position;
    float wave = sin(uv.x * 9.0 + uTime * 0.22 + uPhase) * 26.0
               + sin(uv.x * 23.0 - uTime * 0.13 + uPhase * 2.0) * 11.0;
    p.y += wave * (0.35 + uv.y);
    p.z += sin(uv.x * 6.0 + uTime * 0.1 + uPhase) * 34.0 * uv.y;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const AURORA_FRAG = `
  varying vec2 vUv;
  uniform float uTime;
  uniform float uPhase;
  uniform float uStrength;
  void main() {
    // Curtain rays: fine vertical striations drifting slowly.
    float rays = 0.60 + 0.40 * sin(vUv.x * 260.0 + sin(vUv.x * 40.0 + uTime * 0.3) * 3.0);
    float body = smoothstep(0.0, 0.13, vUv.y) * pow(1.0 - vUv.y, 1.35);
    float lowerEdge = exp(-abs(vUv.y - 0.05) * 11.0) * 1.15;
    vec3 green = vec3(0.04, 1.0, 0.40);
    vec3 teal  = vec3(0.02, 0.82, 0.78);
    vec3 violet = vec3(0.55, 0.20, 1.0);
    vec3 col = mix(green, teal, smoothstep(0.05, 0.5, vUv.y));
    col = mix(col, violet, smoothstep(0.42, 1.0, vUv.y));
    float a = (body * 1.05 + lowerEdge * 1.05) * rays * uStrength;
    gl_FragColor = vec4(col * a, a);
  }
`;

function buildAuroraCurtain(width, height, phase, strength) {
  const geo = new THREE.PlaneGeometry(width, height, 96, 1);
  const mat = new THREE.ShaderMaterial({
    vertexShader: AURORA_VERT,
    fragmentShader: AURORA_FRAG,
    uniforms: {
      uTime: { value: 0 },
      uPhase: { value: phase },
      uStrength: { value: strength },
    },
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    fog: false,
  });
  return new THREE.Mesh(geo, mat);
}

function buildStars(rand) {
  const COUNT = 2600;
  const pos = new Float32Array(COUNT * 3);
  const sizes = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const theta = rand() * Math.PI * 2;
    const y = 0.06 + Math.pow(rand(), 0.7) * 0.94;
    const r = Math.sqrt(Math.max(0, 1 - y * y)) * 2900;
    pos[i * 3] = Math.cos(theta) * r;
    pos[i * 3 + 1] = y * 2900;
    pos[i * 3 + 2] = Math.sin(theta) * r;
    sizes[i] = 1 + rand() * 2.2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const stars = new THREE.Points(geo, new THREE.PointsMaterial({
    color: 0xdceaff, size: 2.4, sizeAttenuation: false,
    transparent: true, opacity: 0.85, fog: false, depthWrite: false,
  }));
  stars.frustumCulled = false;
  return stars;
}

function buildClouds(rand) {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: 0x27364e, roughness: 1, flatShading: true,
    emissive: 0x0a1626, emissiveIntensity: 0.55,
  });
  const puffGeo = new THREE.SphereGeometry(1, 8, 6);
  const COUNT = 90;
  const puffs = new THREE.InstancedMesh(puffGeo, mat, COUNT);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < COUNT; i++) {
    const cluster = Math.floor(i / 5);
    const cx = Math.sin(cluster * 12.9) * 1500, cz = Math.cos(cluster * 7.7) * 1500;
    const x = cx + (rand() - 0.5) * 190;
    const z = cz + (rand() - 0.5) * 90;
    const y = 330 + rand() * 170;
    e.set(0, rand() * Math.PI, 0); q.setFromEuler(e);
    m.compose(
      new THREE.Vector3(x, y, z), q,
      new THREE.Vector3(55 + rand() * 80, 9 + rand() * 9, 26 + rand() * 30),
    );
    puffs.setMatrixAt(i, m);
  }
  group.add(puffs);
  return group;
}

export function buildSky(scene) {
  const rand = mulberry32(777);
  scene.fog = new THREE.Fog(0x0b1e33, 700, 3800);

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(3000, 32, 18),
    new THREE.ShaderMaterial({
      vertexShader: DOME_VERT,
      fragmentShader: DOME_FRAG,
      uniforms: { uMoonDir: { value: MOON_DIRECTION } },
      side: THREE.BackSide, depthWrite: false, fog: false,
    }),
  );
  dome.frustumCulled = false;
  scene.add(dome);
  scene.add(buildStars(rand));

  // Three curtains at different bearings so the aurora is in frame on the
  // outbound leg, over the village, and on the way home.
  const curtains = [];
  const placements = [
    { pos: [-450, 700, -1250], rotY: 0.35, w: 3400, h: 920, phase: 0.0, s: 2.0 },
    { pos: [850, 710, -950], rotY: -0.7, w: 3000, h: 900, phase: 2.4, s: 1.85 },
    { pos: [-1150, 700, 450], rotY: 1.25, w: 2900, h: 900, phase: 4.6, s: 1.6 },
  ];
  for (const p of placements) {
    const curtain = buildAuroraCurtain(p.w, p.h, p.phase, p.s);
    curtain.position.set(...p.pos);
    curtain.rotation.y = p.rotY;
    curtain.frustumCulled = false;
    scene.add(curtain);
    curtains.push(curtain);
  }

  // Moon disc and halo.
  const moonPos = MOON_DIRECTION.clone().multiplyScalar(2750);
  const moon = new THREE.Mesh(
    new THREE.CircleGeometry(85, 32),
    new THREE.MeshBasicMaterial({ color: 0xf2f6ff, fog: false }),
  );
  moon.position.copy(moonPos);
  moon.lookAt(0, 0, 0);
  scene.add(moon);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(210,228,255,1)'), color: 0xbcd4ff,
    transparent: true, opacity: 0.55, depthWrite: false,
    blending: THREE.AdditiveBlending, fog: false,
  }));
  halo.scale.setScalar(620);
  halo.position.copy(moonPos);
  scene.add(halo);

  const clouds = buildClouds(rand);
  scene.add(clouds);

  // Lighting rig. Moonlight is the key light; its shadow camera rides with
  // the plane so shadows stay crisp wherever the sortie goes.
  const moonlight = new THREE.DirectionalLight(0xcfe0ff, 2.65);
  moonlight.castShadow = true;
  moonlight.shadow.mapSize.set(2048, 2048);
  moonlight.shadow.camera.left = -280;
  moonlight.shadow.camera.right = 280;
  moonlight.shadow.camera.top = 280;
  moonlight.shadow.camera.bottom = -280;
  moonlight.shadow.camera.near = 100;
  moonlight.shadow.camera.far = 2400;
  moonlight.shadow.bias = -0.0006;
  scene.add(moonlight, moonlight.target);

  const hemi = new THREE.HemisphereLight(0x8fb8e8, 0x2c3c55, 0.74);
  scene.add(hemi);
  const auroraGlow = new THREE.DirectionalLight(0x3fe8a0, 0.9);
  auroraGlow.position.set(-300, 900, -800);
  scene.add(auroraGlow);
  const villageBounce = new THREE.DirectionalLight(0xffb98a, 0.55);
  villageBounce.position.set(700, 160, -500);
  scene.add(villageBounce);

  function update(t, focus) {
    for (const c of curtains) c.material.uniforms.uTime.value = t;
    clouds.position.x = Math.sin(t * 0.004) * 60;
    clouds.position.z = t * 1.1 % 240 - 120;
    dome.position.copy(focus);
    moonlight.position.copy(focus).addScaledVector(MOON_DIRECTION, 950);
    moonlight.target.position.copy(focus);
  }
  return { update };
}
