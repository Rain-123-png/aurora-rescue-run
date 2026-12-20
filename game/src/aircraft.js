// aircraft.js — the rescue bush plane and its cockpit.
//
// Built from primitives like everything else in the game: a lathed fuselage
// in red-and-cream rescue livery, an extruded high wing on struts, skis
// instead of wheels, a belly cargo pod, moving ailerons, elevator and
// rudder, nav lights and a blinking beacon, and a searchlight under the
// left wing for spotting survivors. The cockpit is a separate interior with
// a live canvas six-pack panel, warning lamps, a yoke that turns with the
// ailerons and a throttle lever that follows the quadrant — the panel is
// drawn large and high so the cockpit screenshot reads at a glance.

import * as THREE from 'three';
import { makeGlowTexture } from './terrain.js';
import { knots, feet, headingDegrees } from './flight-model.js';

const RED = new THREE.MeshStandardMaterial({ color: 0xd8452e, roughness: 0.42, metalness: 0.12 });
const CREAM = new THREE.MeshStandardMaterial({ color: 0xf2e8d5, roughness: 0.5, metalness: 0.08 });
const DARK = new THREE.MeshStandardMaterial({ color: 0x232a33, roughness: 0.6, metalness: 0.4 });
const GLASS = new THREE.MeshStandardMaterial({
  color: 0x8fd4ff, roughness: 0.08, metalness: 0.3, transparent: true, opacity: 0.5,
  emissive: 0x1a3a55, emissiveIntensity: 0.7,
});

function liveryTexture() {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#d8452e'; g.fillRect(0, 0, 512, 256);
  g.fillStyle = '#f2e8d5'; g.fillRect(0, 96, 512, 44);   // cheatline
  g.fillStyle = '#8a2618'; g.fillRect(0, 196, 512, 60);  // belly shadow band
  g.fillStyle = '#f2e8d5'; g.fillRect(0, 0, 512, 26);    // pale spine
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function registrationTexture() {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 96);
  g.fillStyle = '#ffffff';
  g.font = 'bold 58px Arial';
  g.textAlign = 'center';
  g.fillText('LN-ARR', 128, 66);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function taperedWing(span, rootChord, tipChord, thickness, mat) {
  const shape = new THREE.Shape();
  shape.moveTo(-span / 2, -tipChord / 2);
  shape.lineTo(-span / 2, tipChord / 2);
  shape.lineTo(span / 2, tipChord / 2);
  shape.lineTo(span / 2, -tipChord / 2);
  shape.closePath();
  // Rebuild as a true trapezoid: leading edge straight, trailing edge swept.
  const s2 = new THREE.Shape();
  s2.moveTo(-span / 2, -rootChord / 2 + (rootChord - tipChord) * 0.4);
  s2.lineTo(-span / 2, rootChord / 2 - (rootChord - tipChord) * 0.6);
  s2.lineTo(span / 2, rootChord / 2 - (rootChord - tipChord) * 0.6);
  s2.lineTo(span / 2, -rootChord / 2 + (rootChord - tipChord) * 0.4);
  s2.closePath();
  const geo = new THREE.ExtrudeGeometry(s2, { depth: thickness, bevelEnabled: false });
  geo.rotateX(Math.PI / 2); // shape plane becomes the plan view, depth is up
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = true;
  return mesh;
}

function strut(from, to, radius, mat = DARK) {
  const dir = new THREE.Vector3().subVectors(to, from);
  const len = dir.length();
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, 6), mat);
  mesh.position.copy(from).addScaledVector(dir, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  mesh.castShadow = true;
  return mesh;
}

const V3 = (x, y, z) => new THREE.Vector3(x, y, z);

// --- instrument panel -------------------------------------------------------

function gaugeFace(g, cx, cy, r, label) {
  g.beginPath(); g.arc(cx, cy, r + 7, 0, Math.PI * 2);
  g.fillStyle = '#2c3644'; g.fill();
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = '#0b1119'; g.fill();
  g.strokeStyle = 'rgba(150,200,240,0.5)'; g.lineWidth = 2; g.stroke();
  g.fillStyle = '#9fc6e8';
  g.font = `bold ${Math.round(r * 0.24)}px Arial`;
  g.textAlign = 'center';
  g.fillText(label, cx, cy + r * 0.82);
}

function needle(g, cx, cy, r, angle, color = '#ffd98a') {
  g.save();
  g.translate(cx, cy); g.rotate(angle);
  g.beginPath();
  g.moveTo(-r * 0.16, 0); g.lineTo(r * 0.82, -r * 0.045); g.lineTo(r * 0.82, r * 0.045);
  g.closePath();
  g.fillStyle = color; g.fill();
  g.restore();
  g.beginPath(); g.arc(cx, cy, r * 0.1, 0, Math.PI * 2);
  g.fillStyle = '#dfeaf6'; g.fill();
}

function ticks(g, cx, cy, r, count, start, sweep, labels, labelEvery = 1) {
  g.fillStyle = '#dfeaf6';
  g.strokeStyle = '#dfeaf6';
  g.font = `bold ${Math.round(r * 0.26)}px Arial`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  for (let i = 0; i <= count; i++) {
    const a = start + (i / count) * sweep;
    const x1 = cx + Math.cos(a) * r * 0.86, y1 = cy + Math.sin(a) * r * 0.86;
    const x2 = cx + Math.cos(a) * r * 0.97, y2 = cy + Math.sin(a) * r * 0.97;
    g.lineWidth = i % labelEvery === 0 ? 3.4 : 1.6;
    g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
    if (labels && i % labelEvery === 0 && labels[i / labelEvery] !== undefined) {
      g.fillText(String(labels[i / labelEvery]),
        cx + Math.cos(a) * r * 0.66, cy + Math.sin(a) * r * 0.66);
    }
  }
  g.textBaseline = 'alphabetic';
}

// Draws the whole six-pack. Called every other frame while flying; the
// canvas texture is the cockpit's face, so it is kept bold and legible.
export function drawPanel(g, W, H, s, opts) {
  g.fillStyle = '#131c28'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#0d141f'; g.fillRect(0, 0, W, 64);
  // Warning lamps.
  const lamps = [
    ['STALL', s.stalled, '#ff4a3a'],
    ['FUEL', s.fuel < 22, '#ffb03a'],
    ['ENGINE', s.engineOut, '#ff4a3a'],
    ['SKIS', s.onGround, '#3fe89b'],
    ['LIGHT', opts.searchlight, '#6ad4ff'],
  ];
  lamps.forEach(([label, on, color], i) => {
    const x = 92 + i * 150;
    g.fillStyle = on ? color : '#22303f';
    g.beginPath(); g.roundRect(x - 62, 12, 124, 40, 8); g.fill();
    g.fillStyle = on ? '#10161f' : '#5a728c';
    g.font = 'bold 21px Arial'; g.textAlign = 'center';
    g.fillText(label, x, 40);
  });
  g.fillStyle = '#8fb4d8'; g.font = 'bold 24px Arial'; g.textAlign = 'right';
  g.fillText('LN-ARR', W - 26, 42);

  const cols = [W * 0.185, W * 0.5, W * 0.815];
  const rows = [H * 0.36, H * 0.76];
  const R = Math.min(W, H) * 0.155;

  // Airspeed (knots).
  let [cx, cy] = [cols[0], rows[0]];
  gaugeFace(g, cx, cy, R, 'KNOTS');
  ticks(g, cx, cy, R, 14, Math.PI * 0.75, Math.PI * 1.5,
    [0, '', 40, '', 80, '', 120, '', 160], 2);
  // Stall arc in red, cruise arc in green.
  g.lineWidth = 7;
  g.strokeStyle = '#ff4a3a';
  g.beginPath(); g.arc(cx, cy, R * 0.9, Math.PI * 0.75, Math.PI * 0.75 + (45 / 160) * Math.PI * 1.5); g.stroke();
  g.strokeStyle = '#3fe89b';
  g.beginPath(); g.arc(cx, cy, R * 0.9, Math.PI * 0.75 + (60 / 160) * Math.PI * 1.5,
    Math.PI * 0.75 + (125 / 160) * Math.PI * 1.5); g.stroke();
  needle(g, cx, cy, R, Math.PI * 0.75 + clamp01(knots(s.speed) / 160) * Math.PI * 1.5);

  // Attitude.
  [cx, cy] = [cols[1], rows[0]];
  gaugeFace(g, cx, cy, R, 'ATTITUDE');
  g.save();
  g.beginPath(); g.arc(cx, cy, R * 0.96, 0, Math.PI * 2); g.clip();
  g.translate(cx, cy); g.rotate(-s.bank);
  const pitchPx = clamp(s.pitch, -0.6, 0.6) * R * 1.15;
  g.fillStyle = '#2a5a8f'; g.fillRect(-R, -R * 1.4 + pitchPx, R * 2, R * 1.4);
  g.fillStyle = '#5a4632'; g.fillRect(-R, pitchPx, R * 2, R * 1.4);
  g.fillStyle = '#ffffff'; g.fillRect(-R, pitchPx - 2, R * 2, 4);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (const d of [-0.35, -0.18, 0.18, 0.35]) g.fillRect(-R * 0.32, pitchPx + d * R * 1.15, R * 0.64, 3);
  g.restore();
  g.strokeStyle = '#ffd98a'; g.lineWidth = 5;
  g.beginPath();
  g.moveTo(cx - R * 0.62, cy); g.lineTo(cx - R * 0.2, cy); g.lineTo(cx, cy + R * 0.12);
  g.lineTo(cx + R * 0.2, cy); g.lineTo(cx + R * 0.62, cy);
  g.stroke();
  g.fillStyle = '#ffd98a';
  g.beginPath(); g.arc(cx, cy, 5, 0, Math.PI * 2); g.fill();

  // Altimeter (feet, hundreds needle + thousands drum).
  [cx, cy] = [cols[2], rows[0]];
  gaugeFace(g, cx, cy, R, 'FEET');
  ticks(g, cx, cy, R, 10, -Math.PI / 2, Math.PI * 2, [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const altFt = Math.max(0, feet(s.y));
  needle(g, cx, cy, R, -Math.PI / 2 + ((altFt % 1000) / 1000) * Math.PI * 2);
  g.fillStyle = '#dfeaf6'; g.font = `bold ${Math.round(R * 0.34)}px Arial`; g.textAlign = 'center';
  g.fillText(String(Math.floor(altFt / 1000)), cx, cy - R * 0.34);

  // Turn coordinator.
  [cx, cy] = [cols[0], rows[1]];
  gaugeFace(g, cx, cy, R, 'TURN');
  ticks(g, cx, cy, R, 6, Math.PI * 0.85, Math.PI * 1.3, null);
  g.save(); g.translate(cx, cy); g.rotate(clamp(s.bank, -0.7, 0.7) * 0.85);
  g.strokeStyle = '#ffd98a'; g.lineWidth = 6;
  g.beginPath(); g.moveTo(-R * 0.66, 0); g.lineTo(R * 0.66, 0); g.stroke();
  g.beginPath(); g.moveTo(0, -R * 0.3); g.lineTo(0, R * 0.3); g.stroke();
  g.restore();

  // Heading.
  [cx, cy] = [cols[1], rows[1]];
  gaugeFace(g, cx, cy, R, 'HEADING');
  const hdg = headingDegrees(s.heading);
  g.save(); g.translate(cx, cy); g.rotate(-hdg * Math.PI / 180);
  const cardinals = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'];
  g.fillStyle = '#dfeaf6'; g.font = `bold ${Math.round(R * 0.3)}px Arial`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  cardinals.forEach((label, i) => {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    g.fillText(label, Math.cos(a) * R * 0.7, Math.sin(a) * R * 0.7);
  });
  g.restore();
  g.fillStyle = '#ffd98a';
  g.beginPath();
  g.moveTo(cx, cy - R * 0.98); g.lineTo(cx - 9, cy - R * 0.8); g.lineTo(cx + 9, cy - R * 0.8);
  g.closePath(); g.fill();
  g.fillStyle = '#dfeaf6'; g.font = `bold ${Math.round(R * 0.3)}px Arial`; g.textAlign = 'center';
  g.fillText(String(Math.round(hdg)).padStart(3, '0') + '°', cx, cy + R * 0.3);

  // Vertical speed (100 ft/min).
  [cx, cy] = [cols[2], rows[1]];
  gaugeFace(g, cx, cy, R, 'VSI');
  ticks(g, cx, cy, R, 10, Math.PI * 0.75, Math.PI * 1.5, [10, '', 5, '', 0, '', 5, '', 10], 2);
  const vsi = clamp(s.vy * 196.85 / 100, -10, 10); // hundreds of ft/min
  needle(g, cx, cy, R, Math.PI * 0.75 + ((10 - vsi) / 20) * Math.PI * 1.5);
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const clamp01 = (v) => clamp(v, 0, 1);

// --- the aeroplane ----------------------------------------------------------

export function buildAircraft() {
  const group = new THREE.Group();
  group.rotation.order = 'YXZ';

  // Fuselage: lathe profile, tail at +z, nose at -z.
  const profile = [
    [0.05, -4.3], [0.3, -3.5], [0.52, -2.3], [0.76, -0.9], [0.92, 0.35],
    [0.9, 1.55], [0.82, 2.55], [0.71, 3.55], [0.54, 4.12], [0.16, 4.34],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const fuselage = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 22),
    new THREE.MeshStandardMaterial({ map: liveryTexture(), roughness: 0.42, metalness: 0.12 }),
  );
  fuselage.geometry.rotateX(-Math.PI / 2);
  fuselage.name = 'fuselage';
  fuselage.scale.set(0.94, 1.1, 1);
  fuselage.castShadow = true;
  group.add(fuselage);

  // Cabin glass (hidden from inside, where it would tint the whole view).
  const canopy = new THREE.Mesh(new THREE.SphereGeometry(0.86, 18, 12), GLASS);
  canopy.name = 'canopyGlass';
  canopy.scale.set(0.88, 0.78, 1.7);
  canopy.position.set(0, 0.62, -0.55);
  group.add(canopy);
  const windshield = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 0.95), GLASS);
  windshield.name = 'canopyGlass';
  windshield.position.set(0, 0.72, -1.72);
  windshield.rotation.x = -0.42;
  group.add(windshield);

  // High wing with red tips and struts.
  const wing = taperedWing(11.4, 1.85, 1.25, 0.17, CREAM);
  wing.name = 'fuselage'; // hidden from the cockpit, where it would fill the view
  wing.position.set(0, 1.3, -0.45);
  group.add(wing);
  for (const side of [-1, 1]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.19, 1.3), RED);
    tip.name = 'fuselage';
    tip.position.set(side * 5.0, 1.31, -0.42);
    tip.castShadow = true;
    group.add(tip);
    group.add(strut(V3(side * 0.72, -0.55, -0.9), V3(side * 2.9, 1.22, -0.85), 0.055));
    group.add(strut(V3(side * 0.72, -0.55, 0.15), V3(side * 2.9, 1.22, -0.05), 0.055));
  }
  // Ailerons.
  const ailerons = [];
  for (const side of [-1, 1]) {
    const geo = new THREE.BoxGeometry(2.6, 0.09, 0.55);
    geo.translate(side * 1.3, 0, 0.28);
    const aileron = new THREE.Mesh(geo, RED);
    aileron.name = 'fuselage';
    aileron.position.set(side * 2.9, 1.28, 0.32);
    aileron.castShadow = true;
    group.add(aileron);
    ailerons.push({ mesh: aileron, side });
  }

  // Tail: stabiliser, elevator, fin, rudder, registration.
  const stab = taperedWing(3.7, 1.15, 0.8, 0.12, CREAM);
  stab.position.set(0, 0.32, 3.95);
  group.add(stab);
  const elevatorGeo = new THREE.BoxGeometry(3.4, 0.08, 0.5);
  elevatorGeo.translate(0, 0, 0.25);
  const elevator = new THREE.Mesh(elevatorGeo, RED);
  elevator.position.set(0, 0.32, 4.42);
  group.add(elevator);
  const finShape = new THREE.Shape();
  finShape.moveTo(0, 0); finShape.lineTo(1.5, 0.15); finShape.lineTo(1.15, 1.75);
  finShape.lineTo(0.25, 1.9); finShape.lineTo(-0.35, 0.5); finShape.closePath();
  const fin = new THREE.Mesh(
    new THREE.ExtrudeGeometry(finShape, { depth: 0.14, bevelEnabled: false }), RED);
  fin.rotation.y = Math.PI / 2;
  fin.position.set(0.07, 0.3, 4.55);
  fin.castShadow = true;
  group.add(fin);
  const rudderGeo = new THREE.BoxGeometry(0.09, 1.55, 0.62);
  rudderGeo.translate(0, 0, 0.31);
  const rudder = new THREE.Mesh(rudderGeo, CREAM);
  rudder.position.set(0, 1.12, 4.62);
  group.add(rudder);
  const regTex = registrationTexture();
  for (const side of [-1, 1]) {
    const reg = new THREE.Mesh(
      new THREE.PlaneGeometry(1.7, 0.64),
      new THREE.MeshBasicMaterial({ map: regTex, transparent: true }),
    );
    reg.position.set(side * 0.16, 1.25, 3.95);
    reg.rotation.y = side * Math.PI / 2;
    group.add(reg);
  }

  // Propeller: spinner, two blades, translucent blur disc.
  const prop = new THREE.Group();
  const spinner = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.75, 12), RED);
  spinner.rotation.x = -Math.PI / 2;
  prop.add(spinner);
  const bladeMat = new THREE.MeshStandardMaterial({ color: 0x1d232c, roughness: 0.45 });
  for (const a of [0, Math.PI]) {
    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.55, 0.07), bladeMat);
    blade.geometry.translate(0, 0.85, 0);
    blade.rotation.z = a;
    blade.rotation.y = 0.35;
    prop.add(blade);
  }
  const blurDisc = new THREE.Mesh(
    new THREE.CircleGeometry(1.72, 36),
    new THREE.MeshBasicMaterial({
      color: 0xcfe0f2, transparent: true, opacity: 0.13,
      side: THREE.DoubleSide, depthWrite: false,
    }),
  );
  prop.add(blurDisc);
  prop.position.set(0, 0.05, -4.5);
  group.add(prop);
  // Exhaust stub.
  group.add(strut(V3(0.55, -0.5, -3.3), V3(0.78, -0.78, -2.9), 0.09));

  // Skis on sprung legs, plus a tail ski.
  for (const side of [-1, 1]) {
    const ski = new THREE.Group();
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 3.5), RED);
    board.castShadow = true;
    ski.add(board);
    const tipUp = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.09, 0.85), RED);
    tipUp.position.set(0, 0.22, -1.95);
    tipUp.rotation.x = 0.62;
    ski.add(tipUp);
    ski.position.set(side * 1.05, -1.62, -0.7);
    group.add(ski);
    group.add(strut(V3(side * 0.6, -0.6, -1.5), V3(side * 1.05, -1.55, -1.35), 0.07));
    group.add(strut(V3(side * 0.6, -0.6, 0.25), V3(side * 1.05, -1.55, -0.1), 0.07));
    group.add(strut(V3(side * 0.35, -0.85, -0.6), V3(side * 1.05, -1.55, -0.7), 0.05));
  }
  const tailSki = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.08, 1.1), RED);
  tailSki.position.set(0, -0.72, 4.15);
  group.add(tailSki);
  group.add(strut(V3(0, -0.25, 3.9), V3(0, -0.68, 4.1), 0.05));

  // Belly cargo pod with a rescue cross.
  const pod = new THREE.Mesh(new THREE.CapsuleGeometry(0.52, 2.4, 6, 12), CREAM);
  pod.name = 'fuselage';
  pod.rotation.x = Math.PI / 2;
  pod.position.set(0, -1.12, -0.35);
  pod.castShadow = true;
  group.add(pod);
  const crossMat = new THREE.MeshBasicMaterial({ color: 0xd83a28 });
  for (const side of [-1, 1]) {
    const vBar = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.72), crossMat);
    vBar.position.set(side * 0.53, -1.12, -0.35);
    vBar.rotation.y = side * Math.PI / 2;
    group.add(vBar);
    const hBar = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.22), crossMat);
    hBar.position.copy(vBar.position);
    hBar.rotation.y = side * Math.PI / 2;
    group.add(hBar);
  }

  // Nav lights and beacon.
  const glowTex = makeGlowTexture('rgba(255,255,255,1)');
  const navLights = [];
  const addLight = (x, y, z, color, scale) => {
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6),
      new THREE.MeshBasicMaterial({ color }));
    bulb.position.set(x, y, z);
    group.add(bulb);
    const glow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color, transparent: true, opacity: 0.85,
      depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    glow.scale.setScalar(scale);
    glow.position.set(x, y, z);
    group.add(glow);
    navLights.push(glow);
    return glow;
  };
  addLight(-5.72, 1.31, -0.45, 0xff3a2a, 1.7);  // port red
  addLight(5.72, 1.31, -0.45, 0x2aff7a, 1.7);   // starboard green
  addLight(0, 0.35, 4.75, 0xffffff, 1.3);        // tail white
  const beacon = addLight(0, 2.32, 4.05, 0xff2a1a, 2.4);

  // Searchlight under the left wing: housing, spotlight, visible cone.
  const lampHousing = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.3, 0.5, 10), DARK);
  lampHousing.rotation.x = Math.PI / 2 - 0.24;
  lampHousing.position.set(-1.7, 0.92, -1.15);
  group.add(lampHousing);
  const searchlight = new THREE.SpotLight(0xfff3d0, 0, 520, 0.3, 0.55, 1.35);
  searchlight.position.set(-1.7, 0.9, -1.35);
  searchlight.target.position.set(-1.7, -34, -190);
  group.add(searchlight, searchlight.target);
  const coneGeo = new THREE.ConeGeometry(13, 150, 24, 1, true);
  coneGeo.translate(0, -75, 0);
  const beamCone = new THREE.Mesh(coneGeo, new THREE.MeshBasicMaterial({
    color: 0xffedb8, transparent: true, opacity: 0.022,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  }));
  beamCone.position.copy(searchlight.position);
  beamCone.rotation.x = -Math.PI / 2 + Math.atan2(34.9, 188.65);
  beamCone.visible = false;
  group.add(beamCone);
  const lampGlow = new THREE.Sprite(new THREE.SpriteMaterial({
    map: glowTex, color: 0xfff3d0, transparent: true, opacity: 0,
    depthWrite: false, blending: THREE.AdditiveBlending,
  }));
  lampGlow.scale.setScalar(3.2);
  lampGlow.position.set(-1.7, 0.88, -1.5);
  group.add(lampGlow);

  // --- cockpit interior -----------------------------------------------------
  const cockpit = new THREE.Group();
  const panelCanvas = document.createElement('canvas');
  panelCanvas.width = 1024; panelCanvas.height = 560;
  const panelCtx = panelCanvas.getContext('2d');
  const panelTex = new THREE.CanvasTexture(panelCanvas);
  panelTex.colorSpace = THREE.SRGBColorSpace;
  panelTex.anisotropy = 4;
  const panel = new THREE.Mesh(
    new THREE.BoxGeometry(1.92, 0.94, 0.14),
    [
      DARK, DARK, DARK, DARK,
      new THREE.MeshBasicMaterial({ map: panelTex }),
      DARK,
    ],
  );
  panel.position.set(0, 0.66, -1.92);
  panel.rotation.x = 0.1;
  cockpit.add(panel);
  const glareshield = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.07, 0.5),
    new THREE.MeshStandardMaterial({ color: 0x10151d, roughness: 0.95 }));
  glareshield.position.set(0, 1.06, -2.28);
  glareshield.rotation.x = 0.16;
  cockpit.add(glareshield);
  // Pillars, roof and floor frame the view without closing it in.
  for (const side of [-1, 1]) {
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 1.5, 0.07), DARK);
    pillar.position.set(side * 1.2, 0.98, -1.9);
    pillar.rotation.x = 0.32;
    cockpit.add(pillar);
    const sidePanel = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.85, 2.1), DARK);
    sidePanel.position.set(side * 1.02, 0.05, -0.6);
    cockpit.add(sidePanel);
  }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.1, 1.6), RED);
  roof.position.set(0, 1.8, 0.18);
  cockpit.add(roof);
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.08, 2.4), DARK);
  floor.position.set(0, -0.42, -0.55);
  cockpit.add(floor);
  const console_ = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.55, 1.15), DARK);
  console_.position.set(0, -0.05, -0.95);
  cockpit.add(console_);
  // Yoke and throttle lever.
  const yoke = new THREE.Group();
  const column = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.62, 8), DARK);
  column.rotation.x = Math.PI / 2 - 0.35;
  column.position.z = 0.28;
  yoke.add(column);
  const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.34, 0.045, 8, 24), DARK);
  yoke.add(wheel);
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.07, 0.05), DARK);
  yoke.add(spoke);
  yoke.position.set(-0.48, 0.28, -1.18);
  cockpit.add(yoke);
  const throttleLever = new THREE.Group();
  const leverArm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.5, 6), DARK);
  leverArm.geometry.translate(0, 0.25, 0);
  throttleLever.add(leverArm);
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.09, 10, 8),
    new THREE.MeshStandardMaterial({ color: 0xd83a28, roughness: 0.4 }));
  knob.position.y = 0.52;
  throttleLever.add(knob);
  throttleLever.position.set(0, 0.24, -0.85);
  cockpit.add(throttleLever);
  cockpit.visible = false;
  group.add(cockpit);

  let propAngle = 0;
  let frame = 0;
  function update(s, controls, dt, t, opts) {
    const rpm = 4 + s.throttle * 46 + s.speed * 0.22;
    propAngle += rpm * dt;
    prop.rotation.z = propAngle;
    blurDisc.material.opacity = clamp(0.05 + s.throttle * 0.13, 0.05, 0.2);
    blurDisc.visible = !opts.cockpit;
    canopy.visible = windshield.visible = !opts.cockpit;
    fuselage.visible = pod.visible = wing.visible = !opts.cockpit;
    group.traverse((o) => { if (o.name === 'fuselage') o.visible = !opts.cockpit; });
    for (const a of ailerons) a.mesh.rotation.x = -a.side * (controls.roll ?? 0) * 0.42;
    elevator.rotation.x = -(controls.pitch ?? 0) * 0.4;
    rudder.rotation.y = (controls.rudder ?? 0) * 0.45;
    beacon.material.opacity = (Math.sin(t * 6.5) > 0.55) ? 0.95 : 0.06;
    const lightOn = opts.searchlight && !s.crashed;
    searchlight.intensity = lightOn ? 13000 : 0;
    beamCone.visible = lightOn;
    lampGlow.material.opacity = lightOn ? 0.95 : 0;
    if (opts.cockpit) {
      yoke.rotation.z = -(controls.roll ?? 0) * 0.75;
      yoke.position.z = -1.18 - (controls.pitch ?? 0) * 0.14;
      throttleLever.rotation.x = 0.55 - s.throttle * 0.95;
      if (frame++ % 2 === 0) {
        drawPanel(panelCtx, panelCanvas.width, panelCanvas.height, s, opts);
        panelTex.needsUpdate = true;
      }
    }
  }

  return { group, cockpit, update, drawPanelOnce: (s, opts) => {
    drawPanel(panelCtx, panelCanvas.width, panelCanvas.height, s, opts);
    panelTex.needsUpdate = true;
  } };
}
