// missions.js — the rescue sortie, stage by stage.
//
// Take off from Fjord Field, thread three guide rings down the fjord, make a
// low pass over the distress flare to spot the survivors, drop the supply
// crate on them, land on the Glacier Camp ice to refuel, repair and pick a
// survivor up, slalom four rings home through the narrows, and land. Every
// stage can be re-flown if it is missed — a spare crate is re-armed, the
// spotting pass simply waits for another circuit — so the sortie can be
// flown badly but never soft-locked. Scoring rewards centre-ring flying,
// gentle touchdowns and a close crate drop; fuel and airframe turn the
// whole route into one long decision.

import * as THREE from 'three';
import { HOME, CAMP, FLARE_SITE, groundHeight, makeGlowTexture } from './terrain.js';

export const OUTBOUND_RINGS = [
  { x: 330, y: 98, z: -270 },
  { x: 505, y: 88, z: -455 },
  { x: 215, y: 102, z: -700 },
];
export const SLALOM_RINGS = [
  { x: -610, y: 74, z: -965 },
  { x: -375, y: 64, z: -745 },
  { x: -115, y: 70, z: -505 },
  { x: 95, y: 88, z: -235 },
];
const RING_RADIUS = 17;

const STAGES = [
  { id: 'takeoff', title: 'Rescue sortie', objective: 'Take off from Fjord Field, heading east' },
  { id: 'rings', title: 'Down the fjord', objective: 'Thread the glowing guide rings' },
  { id: 'spot', title: 'Find them', objective: 'Low pass over the flare — below 130 m to spot survivors' },
  { id: 'drop', title: 'Supply drop', objective: 'Drop the crate on the flare site (Space)' },
  { id: 'camp', title: 'Glacier Camp', objective: 'Land on the ice strip and stop — it is slippery' },
  { id: 'slalom', title: 'Bring them home', objective: 'Slalom the narrows rings back to Fjord Field' },
  { id: 'land', title: 'Final approach', objective: 'Land at Fjord Field and stop' },
];

function buildRing(pos, normal) {
  const group = new THREE.Group();
  const torus = new THREE.Mesh(
    new THREE.TorusGeometry(RING_RADIUS, 0.95, 12, 44),
    new THREE.MeshBasicMaterial({ color: 0x2ad4ff }),
  );
  group.add(torus);
  const inner = new THREE.Mesh(
    new THREE.TorusGeometry(RING_RADIUS - 2.2, 0.32, 8, 44),
    new THREE.MeshBasicMaterial({ color: 0xbdf3ff, transparent: true, opacity: 0.75 }),
  );
  group.add(inner);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: makeGlowTexture('rgba(120,230,255,1)'), color: 0x54d8ff,
    transparent: true, opacity: 0.32, depthWrite: false,
    blending: THREE.AdditiveBlending,
  }));
  glow.scale.setScalar(RING_RADIUS * 2.15);
  group.add(glow);
  // A faint pillar of light so the next objective reads across the fjord.
  const pillar = new THREE.Mesh(
    new THREE.CylinderGeometry(1.6, 3.2, 190, 10, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0x54d8ff, transparent: true, opacity: 0.1,
      blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }),
  );
  pillar.position.y = -95;
  group.add(pillar);
  group.position.set(pos.x, pos.y, pos.z);
  group.lookAt(pos.x + normal.x, pos.y + normal.y, pos.z + normal.z);
  group.userData = { torus, inner, glow, pillar, pos, normal };
  return group;
}

function ringNormals(points, from) {
  return points.map((p, i) => {
    const prev = i === 0 ? from : points[i - 1];
    const next = i === points.length - 1 ? p : points[i + 1];
    const v = new THREE.Vector3(next.x - prev.x, (next.y - prev.y) * 0.4, next.z - prev.z);
    return v.normalize();
  });
}

export function createMissions(scene, hooks) {
  const outbound = OUTBOUND_RINGS.map((p, i) =>
    buildRing(p, ringNormals(OUTBOUND_RINGS, { x: HOME.x, y: 40, z: HOME.z })[i]));
  const slalom = SLALOM_RINGS.map((p, i) =>
    buildRing(p, ringNormals(SLALOM_RINGS, { x: CAMP.x, y: 60, z: CAMP.z })[i]));
  const allRings = [...outbound, ...slalom];
  for (const r of allRings) scene.add(r);

  // The supply crate under its parachute.
  const crate = new THREE.Group();
  const crateBox = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5),
    new THREE.MeshStandardMaterial({ color: 0xe86a2a, roughness: 0.8 }));
  crateBox.castShadow = true;
  crate.add(crateBox);
  const canopy = new THREE.Mesh(new THREE.ConeGeometry(2.6, 1.3, 12, 1, true),
    new THREE.MeshStandardMaterial({
      color: 0xf2e8d5, roughness: 0.9, side: THREE.DoubleSide,
    }));
  canopy.position.y = 2.6;
  crate.add(canopy);
  const lineMat = new THREE.LineBasicMaterial({ color: 0xdfeaf6 });
  for (const [lx, lz] of [[-0.7, -0.7], [0.7, -0.7], [-0.7, 0.7], [0.7, 0.7]]) {
    const geo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(lx, 0.55, lz), new THREE.Vector3(lx * 2.6, 2.15, lz * 2.6),
    ]);
    crate.add(new THREE.Line(geo, lineMat));
  }
  crate.visible = false;
  scene.add(crate);

  const state = {
    stage: 0, ringIndex: 0, score: 0, elapsed: 0, started: false,
    crateAboard: true, crateFalling: null, survivorAboard: false,
    finished: false, landingAwarded: false, breakdown: [],
  };
  let prevPos = null;

  const toast = (text, sticky = false) => hooks.toast(text, sticky);
  const award = (points, label) => {
    state.score += points;
    state.breakdown.push({ label, points });
    toast(`${label} +${points}`);
  };

  function refreshRings() {
    const active = state.stage === 1 ? outbound : state.stage === 5 ? slalom : [];
    for (const ring of allRings) ring.visible = active.includes(ring);
    active.forEach((ring, i) => {
      const { torus, inner, glow, pillar } = ring.userData;
      if (i < state.ringIndex) {
        torus.material.color.set(0x2aff8a);
        glow.material.opacity = 0.12;
        pillar.visible = false;
      } else if (i === state.ringIndex) {
        torus.material.color.set(0xffc93a);
        inner.material.color.set(0xfff0b8);
        glow.material.color.set(0xffc93a);
        glow.material.opacity = 0.65;
        pillar.visible = true;
        pillar.material.color.set(0xffc93a);
      } else {
        torus.material.color.set(0x2ad4ff);
        inner.material.color.set(0xbdf3ff);
        glow.material.color.set(0x54d8ff);
        glow.material.opacity = 0.4;
        pillar.visible = false;
      }
    });
  }

  function advance() {
    state.stage++;
    state.ringIndex = 0;
    if (STAGES[state.stage]?.id === 'drop' && !state.crateAboard && !state.crateFalling) {
      state.crateAboard = true;
      toast('A spare supply crate is aboard');
    }
    refreshRings();
  }

  function checkRing(s, rings) {
    const ring = rings[state.ringIndex];
    if (!ring || !prevPos) return;
    const { pos, normal } = ring.userData;
    const prevSide = (prevPos.x - pos.x) * normal.x + (prevPos.y - pos.y) * normal.y
      + (prevPos.z - pos.z) * normal.z;
    const side = (s.x - pos.x) * normal.x + (s.y - pos.y) * normal.y
      + (s.z - pos.z) * normal.z;
    if (prevSide === 0 || Math.sign(prevSide) === Math.sign(side)) return;
    // Interpolate the crossing point and measure how central it was.
    const t = Math.abs(prevSide) / (Math.abs(prevSide) + Math.abs(side));
    const cx = prevPos.x + (s.x - prevPos.x) * t;
    const cy = prevPos.y + (s.y - prevPos.y) * t;
    const cz = prevPos.z + (s.z - prevPos.z) * t;
    const offset = Math.hypot(cx - pos.x, cy - pos.y, cz - pos.z);
    if (offset <= 6) award(220, 'Dead centre');
    else if (offset <= RING_RADIUS - 2.5) award(150, 'Ring');
    else if (offset <= RING_RADIUS + 2.5) {
      s.airframe = Math.max(0, s.airframe - 4);
      award(60, 'Clipped the ring');
      hooks.shake?.(0.35);
    } else return;
    hooks.ringPassed?.(pos);
    state.ringIndex++;
    if (state.ringIndex >= rings.length) advance();
    else refreshRings();
  }

  function dropCrate(s) {
    if (!state.crateAboard || s.onGround || state.finished) return false;
    state.crateAboard = false;
    state.crateFalling = {
      x: s.x, y: s.y - 2, z: s.z,
      vx: Math.sin(s.heading) * s.speed * 0.82,
      vz: -Math.cos(s.heading) * s.speed * 0.82,
      vy: Math.min(s.vy, 0),
    };
    crate.visible = true;
    toast('Crate away');
    return true;
  }

  function updateCrate(dt) {
    const c = state.crateFalling;
    if (!c) return;
    c.vy = Math.max(c.vy - 9.81 * dt, -7.5); // parachute terminal sink
    c.vx *= (1 - dt * 0.55);
    c.vz *= (1 - dt * 0.55);
    c.x += c.vx * dt; c.z += c.vz * dt; c.y += c.vy * dt;
    crate.position.set(c.x, c.y, c.z);
    crate.rotation.z = Math.sin(state.elapsed * 1.7) * 0.14;
    crate.rotation.x = Math.cos(state.elapsed * 1.3) * 0.11;
    const ground = Math.max(groundHeight(c.x, c.z), 0);
    if (c.y <= ground + 0.6) {
      crate.position.y = ground + 0.55;
      crate.rotation.set(0.12, 0.7, 0.08);
      state.crateFalling = null;
      const dist = Math.hypot(c.x - FLARE_SITE.x, c.z - FLARE_SITE.z);
      if (STAGES[state.stage].id === 'drop') {
        if (dist < 18) award(400, 'Crate on the flare');
        else if (dist < 40) award(300, 'Crate delivered');
        else if (dist < 75) award(180, 'Crate close by');
        else if (dist < 130) award(80, 'Crate in reach');
        if (dist < 130) {
          toast('Survivors have the supplies');
          advance();
          return;
        }
        toast('Too far — a spare crate is ready, go around');
        state.crateAboard = true;
      } else {
        toast('Crate down');
        if (!state.crateAboard) state.crateAboard = true;
      }
    }
  }

  function update(s, dt, events) {
    if (state.finished) return;
    if (state.started) state.elapsed += dt;
    if (!state.started && s.throttle > 0.25) state.started = true;

    // Landing-quality bonus, once per airborne period, on a real strip.
    if (events.liftoff) state.landingAwarded = false;
    if (events.touchdown && !s.crashed && !state.landingAwarded
        && (events.touchdown.surface === 'runway' || events.touchdown.surface === 'ice')) {
      const q = events.touchdown.quality;
      award(q === 'smooth' ? 200 : q === 'firm' ? 110 : 40,
        q === 'smooth' ? 'Smooth landing' : q === 'firm' ? 'Firm landing' : 'Hard landing');
      state.landingAwarded = true;
    }

    const stage = STAGES[state.stage];
    if (!stage) return;
    switch (stage.id) {
      case 'takeoff':
        if (!s.onGround && s.y > HOME.elev + 20) {
          award(100, 'Airborne');
          advance();
        }
        break;
      case 'rings':
        checkRing(s, outbound);
        break;
      case 'spot': {
        const dist = Math.hypot(s.x - FLARE_SITE.x, s.z - FLARE_SITE.z);
        if (!s.onGround && dist < 270 && s.y < FLARE_SITE.elev + 132) {
          award(250, 'Survivors spotted');
          toast('Two survivors by the wrecked tent');
          advance();
        }
        break;
      }
      case 'drop':
        break; // resolved when the crate lands
      case 'camp':
        if (s.onGround && s.speed < 1.6 && s.surface === 'ice'
            && Math.hypot(s.x - CAMP.x, s.z - CAMP.z) < 150) {
          award(300, 'Glacier Camp reached');
          s.fuel = 100;
          s.airframe = Math.min(100, s.airframe + 55);
          state.survivorAboard = true;
          toast('Refuelled, repaired, survivor aboard');
          advance();
        }
        break;
      case 'slalom':
        checkRing(s, slalom);
        break;
      case 'land':
        if (s.onGround && s.speed < 1.6 && s.surface === 'runway'
            && Math.hypot(s.x - HOME.x, s.z - HOME.z) < 170) {
          const timeBonus = Math.max(0, Math.round(950 - state.elapsed * 1.15));
          if (timeBonus > 0) award(timeBonus, 'Time bonus');
          state.finished = true;
          const grade = state.score >= 2750 ? 'S'
            : state.score >= 2250 ? 'A'
            : state.score >= 1800 ? 'B'
            : state.score >= 1350 ? 'C' : 'D';
          hooks.finished?.({ score: state.score, grade, elapsed: state.elapsed });
        }
        break;
    }
    updateCrate(dt);
    // Pulse the next ring so the eye finds it first.
    const active = state.stage === 1 ? outbound : state.stage === 5 ? slalom : [];
    const next = active[state.ringIndex];
    if (next) {
      const pulse = 1 + Math.sin(state.elapsed * 4.2) * 0.045;
      next.scale.setScalar(pulse);
    }
    prevPos = { x: s.x, y: s.y, z: s.z };
  }

  function objective() {
    const stage = STAGES[state.stage];
    if (!stage) return null;
    switch (stage.id) {
      case 'takeoff': return { x: HOME.x + 420, y: HOME.elev + 60, z: HOME.z, label: 'Climb east' };
      case 'rings': {
        const p = OUTBOUND_RINGS[state.ringIndex];
        return { ...p, label: `Ring ${state.ringIndex + 1}/3` };
      }
      case 'spot': return { x: FLARE_SITE.x, y: FLARE_SITE.elev + 26, z: FLARE_SITE.z, label: 'Distress flare' };
      case 'drop': return { x: FLARE_SITE.x, y: FLARE_SITE.elev + 10, z: FLARE_SITE.z, label: 'Drop zone' };
      case 'camp': return { x: CAMP.x, y: CAMP.elev + 24, z: CAMP.z, label: 'Glacier Camp' };
      case 'slalom': {
        const p = SLALOM_RINGS[state.ringIndex];
        return { ...p, label: `Ring ${state.ringIndex + 1}/4` };
      }
      case 'land': return { x: HOME.x, y: HOME.elev + 22, z: HOME.z, label: 'Fjord Field' };
      default: return null;
    }
  }

  function current() {
    const stage = STAGES[Math.min(state.stage, STAGES.length - 1)];
    return { ...stage, index: state.stage, total: STAGES.length };
  }

  // Screenshot poses set the stage directly so the mission card, rings and
  // objective marker all tell the same story as the frozen frame.
  function setStageForPose(stageIndex, ringIndex, score, elapsed) {
    state.stage = stageIndex;
    state.ringIndex = ringIndex;
    state.score = score;
    state.elapsed = elapsed;
    state.started = true;
    refreshRings();
  }

  refreshRings();
  return {
    state, update, dropCrate, objective, current, setStageForPose,
    get score() { return state.score; },
    get elapsed() { return state.elapsed; },
  };
}
