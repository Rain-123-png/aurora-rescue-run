// input.js — keyboard and mouse stick for Aurora Rescue Run.
//
// Arrows fly the plane (pull back to climb, as a stick should), W/S work the
// throttle, A/D the rudder, B the brakes. Dragging the mouse is the same
// stick for pilots who prefer it: pull down to climb, push sideways to bank.
// One-shot keys (drop, searchlight, camera, pause, mute, restart, start)
// are reported as events so main.js owns what they mean.

export function createInput(canvas, onEvent) {
  const keys = new Set();
  let mouseStick = null; // { pitch, roll } while dragging

  const EVENT_KEYS = {
    ' ': 'drop',
    l: 'searchlight',
    c: 'camera',
    p: 'pause',
    m: 'mute',
    r: 'restart',
    Enter: 'start',
  };

  window.addEventListener('keydown', (ev) => {
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(ev.key)) {
      ev.preventDefault();
    }
    if (ev.repeat) return;
    keys.add(key);
    const event = EVENT_KEYS[key];
    if (event) onEvent(event);
  });
  window.addEventListener('keyup', (ev) => {
    const key = ev.key.length === 1 ? ev.key.toLowerCase() : ev.key;
    keys.delete(key);
  });
  window.addEventListener('blur', () => { keys.clear(); mouseStick = null; });

  let dragStart = null;
  canvas.addEventListener('pointerdown', (ev) => {
    dragStart = { x: ev.clientX, y: ev.clientY };
    mouseStick = { pitch: 0, roll: 0 };
    canvas.setPointerCapture(ev.pointerId);
  });
  canvas.addEventListener('pointermove', (ev) => {
    if (!dragStart) return;
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    mouseStick = {
      roll: clamp((ev.clientX - dragStart.x) / 170),
      pitch: clamp((ev.clientY - dragStart.y) / 150), // pull down = climb
    };
  });
  const endDrag = () => { dragStart = null; mouseStick = null; };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);

  // The control state the flight model consumes each step. Keyboard and
  // mouse add, clamped to the stick's travel.
  function controls() {
    const clamp = (v) => Math.max(-1, Math.min(1, v));
    let pitch = 0, roll = 0, rudder = 0, throttle = 0;
    if (keys.has('ArrowDown')) pitch += 1;
    if (keys.has('ArrowUp')) pitch -= 1;
    if (keys.has('ArrowRight')) roll += 1;
    if (keys.has('ArrowLeft')) roll -= 1;
    if (keys.has('d')) rudder += 1;
    if (keys.has('a')) rudder -= 1;
    if (keys.has('w')) throttle += 1;
    if (keys.has('s')) throttle -= 1;
    if (mouseStick) {
      pitch += mouseStick.pitch;
      roll += mouseStick.roll;
    }
    return {
      pitch: clamp(pitch),
      roll: clamp(roll),
      rudder: clamp(rudder),
      throttle,
      brake: keys.has('b'),
    };
  }

  return { controls };
}
