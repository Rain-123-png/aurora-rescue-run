// main.js — boot, cameras, particles and game flow for Aurora Rescue Run.
//
// Wires the pieces together: terrain and sky build the night fjord, the
// aircraft and missions run the sortie, the flight model decides what the
// plane does, input and audio serve the pilot, and the HUD draws the lit
// instruments over it all. Screenshot poses (?pose=cover|cockpit|fjord|
// landing) freeze composed real gameplay — same renderer, same HUD — so the
// entry's screenshots are honest renders of the game itself.

import * as THREE from 'three';
import { buildTerrain, groundHeight, surfaceAt, HOME, CAMP, FLARE_SITE, makeGlowTexture } from './terrain.js';
import { buildSky } from './sky.js';
import { buildAircraft } from './aircraft.js';
import { createMissions } from './missions.js';
import { createFlightState, stepFlight } from './flight-model.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';
import { drawHud } from './hud.js';

const SKI_OFFSET = 1.7; // fuselage centre height above the snow on skis
const env = {
  groundHeight: (x, z) => groundHeight(x, z) + SKI_OFFSET,
  surfaceAt,
};

const sceneCanvas = document.getElementById('scene');
const hudCanvas = document.getElementById('hud');
const hudCtx = hudCanvas.getContext('2d');
const renderer = new THREE.WebGLRenderer({ canvas: sceneCanvas, antialias: true });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.14;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 7000);

const terrain = buildTerrain(scene);
const sky = buildSky(scene);
const aircraft = buildAircraft();
scene.add(aircraft.group);
const audio = createAudio();

// --- toasts -----------------------------------------------------------------
let toastText = null, toastUntil = 0, toastSticky = false;
const toastQueue = [];
function toast(text, sticky = false) {
  if (sticky) { toastText = text; toastSticky = true; toastUntil = Infinity; return; }
  toastQueue.push(text);
}
function updateToast(now) {
  if (toastSticky) return 1;
  if (toastText && now > toastUntil) toastText = null;
  if (!toastText && toastQueue.length) {
    toastText = toastQueue.shift();
    toastUntil = now + 2.6;
  }
  if (!toastText) return 0;
  const remain = toastUntil - now;
  return Math.min(1, remain / 0.45, (2.6 - remain) / 0.18 + 0.2);
}

// --- particles ---------------------------------------------------------------
class BurstPool {
  constructor(scene, count, color, size) {
    this.count = count;
    this.pos = new Float32Array(count * 3);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.cursor = 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.points = new THREE.Points(geo, new THREE.PointsMaterial({
      color, size, transparent: true, opacity: 0.85,
      map: makeGlowTexture('rgba(255,255,255,1)'),
      depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true,
    }));
    this.points.frustumCulled = false;
    scene.add(this.points);
    for (let i = 0; i < count; i++) this.pos[i * 3 + 1] = -500;
  }
  spawn(x, y, z, n, spread, up, life) {
    for (let k = 0; k < n; k++) {
      const i = this.cursor = (this.cursor + 1) % this.count;
      this.pos.set([x, y, z], i * 3);
      this.vel.set([
        (Math.random() - 0.5) * spread,
        Math.random() * up,
        (Math.random() - 0.5) * spread,
      ], i * 3);
      this.life[i] = life * (0.5 + Math.random() * 0.8);
    }
  }
  update(dt, gravity = -3.5) {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      this.vel[i * 3 + 1] += gravity * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      if (this.life[i] <= 0) this.pos[i * 3 + 1] = -500;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}
const snowSpray = new BurstPool(scene, 420, 0xdcecfc, 1.5);
const sparkles = new BurstPool(scene, 260, 0xffd98a, 2.0);

// Falling snow around the camera: the night feels cold even in a still.
const SNOW_COUNT = 1500;
const snowPos = new Float32Array(SNOW_COUNT * 3);
for (let i = 0; i < SNOW_COUNT; i++) {
  snowPos.set([(Math.random() - 0.5) * 300, Math.random() * 150, (Math.random() - 0.5) * 300], i * 3);
}
const snowGeo = new THREE.BufferGeometry();
snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
const snowfall = new THREE.Points(snowGeo, new THREE.PointsMaterial({
  color: 0xeaf3ff, size: 1.35, transparent: true, opacity: 0.7,
  map: makeGlowTexture('rgba(255,255,255,1)'), depthWrite: false, sizeAttenuation: true,
}));
snowfall.frustumCulled = false;
scene.add(snowfall);

// --- game state ---------------------------------------------------------------
let mode = 'title'; // title | flying | paused | finished | crashed
let cameraMode = 'chase';
let searchlightOn = false;
let shake = 0;
let endTimer = 0;
let stallHornTimer = 0;

const state = createFlightState({
  x: -95, y: HOME.elev + SKI_OFFSET, z: 0, heading: Math.PI / 2,
});

const missions = createMissions(scene, {
  toast,
  shake: (amount) => { shake = Math.max(shake, amount); },
  ringPassed: (pos) => {
    sparkles.spawn(pos.x, pos.y, pos.z, 46, 15, 5, 1.1);
    audio.ring(true);
  },
  finished: ({ score, grade, elapsed }) => {
    mode = 'finished';
    audio.fanfare();
    showEnd('SORTIE COMPLETE', 'Everyone home',
      'The survivor is warm, the crate is with the others, and the aurora is still dancing.',
      score, grade, elapsed);
  },
});

const titleCard = document.getElementById('title-card');
const pauseCard = document.getElementById('pause-card');
const endCard = document.getElementById('end-card');

function showEnd(eyebrow, title, detail, score, grade, elapsed) {
  document.getElementById('end-eyebrow').textContent = eyebrow;
  document.getElementById('end-title').textContent = title;
  document.getElementById('end-detail').textContent = detail;
  const mins = Math.floor(elapsed / 60), secs = Math.floor(elapsed % 60);
  document.getElementById('end-stats').innerHTML =
    `<div><b>${score}</b>score</div>` +
    `<div><b>${grade}</b>grade</div>` +
    `<div><b>${mins}:${String(secs).padStart(2, '0')}</b>sortie time</div>` +
    `<div><b>${Math.round(state.fuel)}%</b>fuel left</div>`;
  endCard.classList.remove('hidden');
}

function startSortie() {
  if (mode !== 'title') return;
  mode = 'flying';
  titleCard.classList.add('hidden');
  audio.start();
  toast('Throttle up with W — rotate at 52 knots');
}

const input = createInput(sceneCanvas, (event) => {
  if (pose) return;
  switch (event) {
    case 'start':
      startSortie();
      break;
    case 'drop':
      if (mode === 'flying' && missions.dropCrate(state)) audio.dropWhistle();
      break;
    case 'searchlight':
      searchlightOn = !searchlightOn;
      audio.click();
      toast(searchlightOn ? 'Searchlight on' : 'Searchlight off');
      break;
    case 'camera':
      cameraMode = cameraMode === 'chase' ? 'cockpit' : 'chase';
      aircraft.cockpit.visible = cameraMode === 'cockpit';
      audio.click();
      break;
    case 'pause':
      if (mode === 'flying') { mode = 'paused'; pauseCard.classList.remove('hidden'); }
      else if (mode === 'paused') { mode = 'flying'; pauseCard.classList.add('hidden'); }
      break;
    case 'mute':
      toast(audio.toggleMute() ? 'Sound off' : 'Sound on');
      break;
    case 'restart':
      location.reload();
      break;
  }
});
document.getElementById('start-btn').addEventListener('click', startSortie);
document.getElementById('again-btn').addEventListener('click', () => location.reload());

// --- screenshot poses ---------------------------------------------------------
const poseName = new URLSearchParams(location.search).get('pose');
const POSES = {
  cover: {
    stage: 1, ring: 0, score: 320, elapsed: 96,
    pos: [262, 104, -158], heading: 0.58, pitch: 0.03, bank: 0.42,
    speed: 48, throttle: 0.82, vy: 2.4, fuel: 88, airframe: 100,
    camera: 'chase', dist: 21, height: 0.2, side: -9, lookSide: -3,
    lookUp: 6.5, searchlight: false,
  },
  cockpit: {
    stage: 6, ring: 0, score: 2140, elapsed: 588,
    pos: [-198, 33, 0], heading: Math.PI / 2, pitch: -0.035, bank: 0.03,
    speed: 34, throttle: 0.38, vy: -1.9, fuel: 36, airframe: 92,
    camera: 'cockpit', searchlight: true, crateAboard: false, survivorAboard: true,
  },
  fjord: {
    stage: 3, ring: 0, score: 1180, elapsed: 318,
    pos: [338, 148, -292], heading: 1.13, pitch: 0.01, bank: 0.52,
    speed: 47, throttle: 0.74, vy: 0.8, fuel: 63, airframe: 96,
    camera: 'chase', dist: 24, height: 2.6, side: 9, lookSide: 13, searchlight: true,
  },
  landing: {
    stage: 6, ring: 0, score: 2380, elapsed: 641,
    pos: [-42, HOME.elev + SKI_OFFSET + 0.4, 0], heading: Math.PI / 2,
    pitch: 0.1, bank: 0.02, speed: 31, throttle: 0.12, vy: -0.7,
    fuel: 34, airframe: 88,
    camera: 'chase', dist: 22, height: 3.2, side: 10, lookSide: 6, searchlight: true,
    stickyToast: 'Smooth landing +200', crateAboard: false, survivorAboard: true,
  },
};
const pose = POSES[poseName] ?? null;
if (pose) {
  mode = 'flying';
  titleCard.classList.add('hidden');
  Object.assign(state, {
    x: pose.pos[0], y: pose.pos[1], z: pose.pos[2],
    heading: pose.heading, pitch: pose.pitch, bank: pose.bank,
    speed: pose.speed, throttle: pose.throttle, vy: pose.vy,
    fuel: pose.fuel, airframe: pose.airframe, onGround: false,
  });
  missions.setStageForPose(pose.stage, pose.ring, pose.score, pose.elapsed);
  if (pose.crateAboard === false) missions.state.crateAboard = false;
  if (pose.survivorAboard) missions.state.survivorAboard = true;
  cameraMode = pose.camera;
  aircraft.cockpit.visible = cameraMode === 'cockpit';
  searchlightOn = !!pose.searchlight;
  if (pose.stickyToast) toast(pose.stickyToast, true);
}

// --- cameras ------------------------------------------------------------------
const camPos = new THREE.Vector3(-130, 26, 60);
const camTarget = new THREE.Vector3();
let camInit = false;

function updateCamera(dt, t) {
  const planePos = new THREE.Vector3(state.x, state.y, state.z);
  if (mode === 'title') {
    const a = t * 0.11;
    camera.position.set(
      state.x + Math.cos(a) * 27, state.y + 6.5 + Math.sin(t * 0.23) * 1.6,
      state.z + Math.sin(a) * 27);
    camera.lookAt(planePos.x, planePos.y + 1, planePos.z);
    return;
  }
  if (cameraMode === 'cockpit') {
    aircraft.group.updateMatrixWorld();
    camera.position.copy(aircraft.group.localToWorld(new THREE.Vector3(0, 1.34, 0.3)));
    camTarget.copy(aircraft.group.localToWorld(new THREE.Vector3(0, 1.06, -14)));
    camera.lookAt(camTarget);
    return;
  }
  const dist = pose?.dist ?? 19;
  const height = pose?.height ?? 5.4;
  const side = pose?.side ?? 0;
  const dir = new THREE.Vector3(Math.sin(state.heading), 0, -Math.cos(state.heading));
  const right = new THREE.Vector3(Math.cos(state.heading), 0, Math.sin(state.heading));
  const desired = planePos.clone()
    .addScaledVector(dir, -dist)
    .addScaledVector(right, side)
    .add(new THREE.Vector3(0, height, 0));
  if (!camInit || pose) { camPos.copy(desired); camInit = true; }
  else camPos.lerp(desired, 1 - Math.exp(-dt * 3.4));
  camera.position.copy(camPos);
  if (shake > 0.003) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
    shake *= Math.exp(-dt * 5);
  }
  camTarget.copy(planePos).addScaledVector(dir, 15)
    .addScaledVector(right, pose?.lookSide ?? 0)
    .add(new THREE.Vector3(0, 1.6 + (pose?.lookUp ?? 0), 0));
  camera.lookAt(camTarget);
}

// --- HUD wiring -----------------------------------------------------------------
const objectiveVec = new THREE.Vector3();
function hudView(now) {
  const objective = missions.objective();
  let objectiveScreen = null, objectiveBearing = null;
  if (objective) {
    objectiveVec.set(objective.x, objective.y, objective.z);
    const dist = Math.hypot(objective.x - state.x, objective.z - state.z);
    objectiveBearing = (Math.atan2(objective.x - state.x, -(objective.z - state.z))
      * 180 / Math.PI + 360) % 360;
    const projected = objectiveVec.clone().project(camera);
    objectiveScreen = {
      x: (projected.x * 0.5 + 0.5) * hudCanvas.clientWidth,
      y: (-projected.y * 0.5 + 0.5) * hudCanvas.clientHeight,
      dist, label: objective.label, behind: projected.z > 1,
    };
  }
  let hint = null;
  const stageId = missions.current().id;
  if (mode === 'flying' && !pose) {
    if (state.onGround && state.throttle < 0.15 && stageId === 'takeoff') {
      hint = 'W throttle · arrows fly · pull back at 52 knots';
    } else if (stageId === 'spot' && !searchlightOn) {
      hint = 'L searchlight — sweep the shore for the flare';
    } else if (stageId === 'drop' && missions.state.crateAboard) {
      hint = 'Space drops the crate — release early, it drifts forward';
    } else if (stageId === 'camp' && !state.onGround) {
      hint = 'Ice strip: touch down slow and early, B brakes';
    } else if (state.fuel < 25 && stageId !== 'camp') {
      hint = 'Fuel is low — Glacier Camp refuels you';
    }
  }
  if (poseName === 'cockpit') hint = 'Searchlight on — Fjord Field ahead, survivor aboard';
  if (poseName === 'cover') hint = 'Guide ring ahead — centre it for +220';
  if (poseName === 'fjord') hint = 'Village below — flare site up the fjord';
  return {
    s: state,
    mission: missions.current(),
    score: missions.score,
    elapsed: missions.elapsed,
    objectiveScreen, objectiveBearing,
    hint,
    toast: toastText,
    toastAlpha: updateToast(now),
    searchlight: searchlightOn,
    cockpit: cameraMode === 'cockpit',
    crateAboard: missions.state.crateAboard,
    survivorAboard: missions.state.survivorAboard,
  };
}

// --- main loop ------------------------------------------------------------------
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setSize(w, h, false);
  renderer.setPixelRatio(dpr);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  hudCanvas.width = w * dpr;
  hudCanvas.height = h * dpr;
  hudCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
window.addEventListener('resize', resize);
resize();

let lastTime = performance.now();
let simTime = pose ? 42 : 0;
let framesRendered = 0;

function frame(nowMs) {
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  let dt = Math.min((nowMs - lastTime) / 1000, 0.1);
  lastTime = nowMs;
  if (mode === 'paused') dt = 0;
  if (pose) dt = 0;
  simTime += dt;

  const controls = mode === 'flying' && !pose
    ? input.controls()
    : { pitch: 0, roll: 0, rudder: 0, throttle: 0, brake: false };

  if ((mode === 'flying' || mode === 'crashed' || mode === 'finished') && dt > 0) {
    const steps = Math.max(1, Math.round(dt / (1 / 120)));
    const subDt = dt / steps;
    let events = { liftoff: false, touchdown: null, crash: null, stallHorn: false };
    for (let i = 0; i < steps; i++) {
      const ev = stepFlight(state, controls, subDt, env);
      if (ev.liftoff) events.liftoff = true;
      if (ev.touchdown) events.touchdown = ev.touchdown;
      if (ev.crash) events.crash = ev.crash;
      events.stallHorn = ev.stallHorn;
    }
    if (mode === 'flying') missions.update(state, dt, events);
    if (events.touchdown && !state.crashed) {
      audio.touchdown(events.touchdown.quality);
      snowSpray.spawn(state.x, state.y - 1.4, state.z, 60, 13, 6, 1.2);
      if (events.touchdown.quality === 'hard') shake = Math.max(shake, 0.5);
    }
    if (state.onGround && state.speed > 16) {
      snowSpray.spawn(state.x, state.y - 1.6, state.z, 2, 7, 3.5, 0.8);
    }
    if (events.crash && mode === 'flying') {
      mode = 'crashed';
      endTimer = 1.4;
      if (state.crashed.includes('ditched')) audio.splash();
      else audio.crash();
      snowSpray.spawn(state.x, state.y, state.z, 130, 20, 11, 1.8);
      shake = Math.max(shake, 0.9);
    }
    stallHornTimer -= dt;
    if (events.stallHorn && stallHornTimer <= 0) {
      audio.stallHorn(true);
      stallHornTimer = 0.55;
    }
  }
  if (mode === 'crashed' && endTimer > 0) {
    endTimer -= dt;
    if (endTimer <= 0) {
      showEnd('SORTIE LOST', 'Down in the snow',
        `The plane ${state.crashed}. The survivors are still waiting — fly it again.`,
        missions.score, '—', missions.elapsed);
    }
  }

  // Pose the aircraft and world.
  aircraft.group.position.set(state.x, state.y, state.z);
  aircraft.group.rotation.y = -state.heading;
  aircraft.group.rotation.x = state.pitch;
  aircraft.group.rotation.z = -state.bank;
  aircraft.update(state, pose
    ? { pitch: pose.pitch * 1.6, roll: pose.bank * 0.8, rudder: 0 }
    : controls, pose ? 0.016 : dt, simTime,
    { cockpit: cameraMode === 'cockpit', searchlight: searchlightOn || mode === 'title' });
  if (pose && cameraMode === 'cockpit') {
    aircraft.drawPanelOnce(state, { searchlight: searchlightOn });
  }
  terrain.update(simTime);
  sky.update(simTime, aircraft.group.position);
  snowSpray.update(Math.max(dt, pose ? 0.016 : 0));
  sparkles.update(Math.max(dt, pose ? 0.016 : 0));

  // Snowfall drifts around the camera.
  const snowCentre = camera.position;
  for (let i = 0; i < SNOW_COUNT; i++) {
    let y = snowPos[i * 3 + 1] - (pose ? 0 : dt * (3.2 + (i % 7) * 0.4));
    let x = snowPos[i * 3] + (pose ? 0 : dt * 2.2);
    if (y < snowCentre.y - 40) y += 150;
    if (x - snowCentre.x > 160) x -= 320;
    snowPos[i * 3] = x;
    snowPos[i * 3 + 1] = y;
  }
  snowfall.position.set(snowCentre.x * 0.92, 0, snowCentre.z * 0.92);
  snowGeo.attributes.position.needsUpdate = true;

  updateCamera(Math.max(dt, 0.016), simTime);
  audio.update(state, dt, mode === 'flying');

  renderer.render(scene, camera);
  drawHud(hudCtx, hudCanvas.clientWidth, hudCanvas.clientHeight, hudView(now));

  framesRendered++;
  if (pose && framesRendered >= 4) window.__poseReady = true;
}
requestAnimationFrame(frame);

window.__flight = state;
window.__missions = missions;
