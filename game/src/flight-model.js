// flight-model.js — the arcade flight model for Aurora Rescue Run.
//
// Pure maths, no rendering: the game feeds it stick, throttle and rudder each
// frame plus a terrain sampler, and reads back position, attitude, speed,
// fuel and airframe. The same module is flown headlessly by physics-test.mjs,
// so every number the pilot feels is checked outside the browser too.
//
// Conventions: metres, seconds. x east, z south, y up. Heading 0 is north
// (-z) and grows clockwise, so east is PI/2. Pitch is nose-up positive, bank
// is right-wing-down positive. The stick asks for an attitude, not a rate:
// full pull asks for 0.44 rad of pitch (more when slow, for the flare), full
// roll asks for 1.02 rad of bank, and the aeroplane flies there at a rate
// scaled by airflow. That one choice is what makes the plane feel like a
// bush plane instead of a looping toy, while stall, drag and ground friction
// keep throttle and turn discipline honest.

export const STALL_SPEED = 23;      // m/s: below this the wing gives up
export const ROTATE_SPEED = 27;     // m/s: skis leave the snow
export const CRUISE_THROTTLE = 0.65;
export const FULL_FUEL_SECONDS = 77; // full throttle burns ~16% in this long

const PITCH_ASK = 0.44;             // rad of pitch at full pull
const FLARE_BOOST = 1.3;            // extra pitch authority when slow
const BANK_ASK = 1.02;              // rad of bank at full roll
const PITCH_RATE = 0.95;            // rad/s toward the asked pitch
const BANK_RATE = 1.7;              // rad/s toward the asked bank
const THRUST = 11.0;                // m/s^2 at a standstill, tapering with speed
const THRUST_TAPER = 78;            // m/s where thrust would reach zero
const DRAG_K = 0.0011;              // quadratic drag: vmax ~55 m/s full throttle
const OVERDRAG_K = 0.004;           // extra drag past 62 m/s (a dive, not cruise)
const GRAVITY = 9.81;
const FUEL_BURN = 16 / FULL_FUEL_SECONDS; // percent per second at full throttle

// Ground behaviour per surface: rolling friction, brake strength, and how
// much speed the surface forgives before it starts tearing at the airframe.
// The glacier ice strip brakes at half the home strip's strength — the whole
// reason the camp landing is briefed as "come in slow, touch down early".
export const SURFACES = {
  runway: { friction: 0.55, brake: 5.5, roughAbove: Infinity, roughDamage: 0 },
  ice:    { friction: 0.22, brake: 2.8, roughAbove: Infinity, roughDamage: 0 },
  snow:   { friction: 2.1,  brake: 3.4, roughAbove: 24, roughDamage: 1.6 },
  rock:   { friction: 2.6,  brake: 3.0, roughAbove: 14, roughDamage: 3.2 },
  water:  { friction: 3.2,  brake: 3.2, roughAbove: 0,  roughDamage: 0 },
};

export function createFlightState(start) {
  return {
    x: start.x, y: start.y, z: start.z,
    heading: start.heading ?? Math.PI / 2, // parked facing east on Fjord Field
    pitch: 0, bank: 0,
    speed: 0, vy: 0,
    throttle: 0,
    fuel: 100, airframe: 100,
    onGround: true, stalled: false, engineOut: false,
    groundSpeed: 0, surface: 'runway',
    crashed: null,            // string reason once the sortie is over
    lastTouchdown: null,      // { quality, sink, surface, speed }
  };
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const approach = (v, target, maxStep) =>
  v + clamp(target - v, -maxStep, maxStep);

// One physics step. `env` samples the world: groundHeight(x, z) in metres and
// surfaceAt(x, z) naming the SURFACES entry under a point. Returns the events
// that happened this step so missions, sound and particles can react.
export function stepFlight(s, controls, dt, env) {
  const events = { liftoff: false, touchdown: null, crash: null, stallHorn: false };
  if (s.crashed) return events;
  dt = Math.min(dt, 0.05);

  // --- engine -------------------------------------------------------------
  s.throttle = clamp(s.throttle + (controls.throttle ?? 0) * dt * 0.85, 0, 1);
  if (controls.throttleSet !== undefined) s.throttle = clamp(controls.throttleSet, 0, 1);
  s.engineOut = s.fuel <= 0;
  const power = s.engineOut ? 0 : s.throttle;
  s.fuel = Math.max(0, s.fuel - (0.015 + power * FUEL_BURN) * dt);

  // --- attitude -----------------------------------------------------------
  const authority = clamp(s.speed / 40, 0.22, 1);
  s.stalled = !s.onGround && s.speed < STALL_SPEED;
  events.stallHorn = s.stalled;
  let pitchAsk = (controls.pitch ?? 0) * PITCH_ASK;
  if (s.speed < 34) pitchAsk *= FLARE_BOOST;
  if (s.stalled) pitchAsk = -0.31; // the nose drops whether you ask or not
  if (s.onGround) {
    // On skis the nose only rises once there is speed to fly with.
    pitchAsk = s.speed > ROTATE_SPEED - 4 && (controls.pitch ?? 0) > 0.15 ? 0.17 : 0;
  }
  const mush = s.stalled ? 0.55 : 1;
  s.pitch = approach(s.pitch, pitchAsk, PITCH_RATE * authority * mush * dt);
  const bankAsk = s.onGround ? 0 : (controls.roll ?? 0) * BANK_ASK;
  s.bank = approach(s.bank, bankAsk, BANK_RATE * authority * mush * dt);

  // --- heading ------------------------------------------------------------
  if (s.onGround) {
    const steer = clamp(s.speed / 22, 0, 1);
    s.heading += ((controls.rudder ?? 0) * 0.55 + (controls.roll ?? 0) * 0.18) * steer * dt;
  } else {
    const turn = GRAVITY * Math.tan(clamp(s.bank, -1.2, 1.2)) / Math.max(s.speed, 18);
    s.heading += (turn + (controls.rudder ?? 0) * 0.14 * authority) * dt;
  }
  s.heading = Math.atan2(Math.sin(s.heading), Math.cos(s.heading));

  // --- speed --------------------------------------------------------------
  const thrust = power * THRUST * Math.max(0, 1 - s.speed / THRUST_TAPER);
  let drag = DRAG_K * s.speed * s.speed;
  if (s.speed > 62) drag += OVERDRAG_K * (s.speed - 62) * (s.speed - 62);
  let accel = thrust - drag - GRAVITY * Math.sin(s.pitch) * 0.85;

  const groundY = env.groundHeight(s.x, s.z);
  s.surface = env.surfaceAt(s.x, s.z);
  const surf = SURFACES[s.surface] ?? SURFACES.snow;

  if (s.onGround) {
    accel -= surf.friction + (controls.brake ? surf.brake : 0);
    if (s.speed <= 0 && accel < 0) accel = 0;
    // Rough ground at speed chews the airframe: snowfields and rock are
    // survivable at a crawl, destructive at flying speed.
    if (s.speed > surf.roughAbove) {
      s.airframe -= surf.roughDamage * (s.speed - surf.roughAbove) * dt * 0.14;
    }
  }
  s.speed = clamp(s.speed + accel * dt, 0, 78);

  // --- vertical -----------------------------------------------------------
  let vy = s.speed * Math.sin(s.pitch);
  if (!s.onGround) {
    if (s.speed < STALL_SPEED) vy -= (STALL_SPEED - s.speed) * 0.55; // mush sink
    vy -= (1 - Math.cos(s.bank)) * s.speed * 0.055;                  // bank sink
    vy -= 0.35;                                                       // trim sink
  }
  s.vy = vy;

  // --- move ---------------------------------------------------------------
  const dx = Math.sin(s.heading), dz = -Math.cos(s.heading);
  const horizontal = s.speed * Math.cos(s.pitch);
  s.x += dx * horizontal * dt;
  s.z += dz * horizontal * dt;
  s.y += vy * dt;
  s.groundSpeed = horizontal;

  const newGroundY = env.groundHeight(s.x, s.z);
  const newSurface = env.surfaceAt(s.x, s.z);

  if (s.onGround) {
    s.y = newGroundY;
    if (s.speed >= ROTATE_SPEED && s.pitch > 0.09) {
      s.onGround = false;
      s.vy = Math.max(s.vy, 1.2);
      events.liftoff = true;
    }
  } else if (s.y <= newGroundY) {
    // Touchdown: judge it by sink rate, attitude and what is underneath.
    const sink = -vy;
    s.y = newGroundY;
    const quality = sink < 1.4 ? 'smooth' : sink < 3.0 ? 'firm' : 'hard';
    const touchdown = { quality, sink, surface: newSurface, speed: s.speed };
    s.lastTouchdown = touchdown;
    events.touchdown = touchdown;

    if (newSurface === 'water') {
      s.crashed = 'ditched in the fjord';
    } else if (Math.abs(s.bank) > 0.52) {
      s.crashed = 'caught a wingtip';
    } else if (s.pitch < -0.26) {
      s.crashed = 'nosed into the ground';
    } else if (sink > 7.5) {
      s.crashed = 'hit far too hard';
    } else {
      if (quality === 'hard') s.airframe -= 16;
      else if (quality === 'firm') s.airframe -= 5;
      const rough = SURFACES[newSurface] ?? SURFACES.snow;
      if (s.speed > rough.roughAbove) s.airframe -= 9;
      s.onGround = true;
      s.pitch = Math.min(s.pitch, 0.04);
      s.bank = 0;
      s.vy = 0;
    }
    if (s.crashed) events.crash = s.crashed;
  }

  if (s.airframe <= 0 && !s.crashed) {
    s.airframe = 0;
    s.crashed = 'the airframe gave up';
    events.crash = s.crashed;
  }
  return events;
}

// Distance to stop from a touchdown speed on a surface, brakes on. The camp
// briefing quotes this: ice needs roughly twice the room of the home strip.
export function stoppingDistance(speed, surfaceName) {
  const surf = SURFACES[surfaceName] ?? SURFACES.snow;
  const decel = surf.friction + surf.brake;
  return (speed * speed) / (2 * decel);
}

export const knots = (ms) => ms * 1.94384;
export const feet = (m) => m * 3.28084;
export const headingDegrees = (heading) =>
  ((heading * 180 / Math.PI) % 360 + 360) % 360;
