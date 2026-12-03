// The eraser: wherever the brush passes, the helmet is cut away and the bare
// face (an earlier frame, aligned to the helmet frame) shows through. The brush
// leaves one smooth tapering ribbon; when nobody is erasing, it paints itself.

type Point = { x: number; y: number; r: number; born: number; life: number; stroke: number };
type Burst = { x: number; y: number; r: number; born: number };
// Alignment of the face frame to the helmet frames, in cropped source pixels
// (1100 wide). The camera pushes in slightly between the two.
const CROP_W = 1100;
const FACE_CENTRE = 554;
const HELMET_CENTRE = 549.5;

/** Maps a helmet-frame uv to the face frame: (uv - offset) / scale. */
export function faceAlignment(frame: number) {
  const scale = 1.038 + (Math.max(0, frame - 250) / 50) * 0.009;
  return { x: (HELMET_CENTRE - FACE_CENTRE * scale) / CROP_W, y: 1 - scale, scale };
}

const TRAIL_MS = 800;
const AUTO_TRAIL_MS = 750;
const BURST_MS = 1400;
const MASK_SCALE = 0.2; // the mask is drawn small: cheap, and soft when scaled up
const IDLE_MS = 1600; // without input for this long, the auto eraser takes over
const SWEEP_MS = 1500; // one automatic Z
const REST_MS = 2600; // the helmet closes before the next one

// The three strokes of the Z: x is an offset from the centre, y a height, both
// in frame heights. `end` is the share of the sweep at which the stroke is done.
type Leg = { end: number; from: [number, number]; to: [number, number]; bow: number };
const Z: Leg[] = [
  { end: 0.32, from: [-0.15, 0.4], to: [0.15, 0.385], bow: -0.014 },
  { end: 0.38, from: [0.15, 0.385], to: [0.15, 0.385], bow: 0 },
  { end: 0.64, from: [0.15, 0.385], to: [-0.13, 0.53], bow: 0.01 },
  { end: 0.7, from: [-0.13, 0.53], to: [-0.13, 0.53], bow: 0 },
  { end: 1, from: [-0.13, 0.53], to: [0.14, 0.515], bow: 0.016 },
];

export function createReveal() {
  const mask = document.createElement("canvas");
  let points: Point[] = [];
  let bursts: Burst[] = [];
  let held = false;
  let settle = false; // one last clean redraw after the trail dies
  let lastInput = 0;
  let autoStart = 0;
  let stroke = 0;
  let down = false; // a user stroke is in progress

  const add = (x: number, y: number, r: number, now: number, life = TRAIL_MS) => {
    points.push({ x, y, r, born: now, life, stroke });
    if (points.length > 90) points = points.slice(-90);
  };

  // Wipes a "Z" across the visor the way a hand would: quick strokes that ease
  // in and out, a beat at each corner, slightly bowed and never twice the same.
  // The brush stays narrow, so the whole face is never open at once.
  const auto = (now: number, width: number, height: number) => {
    if (held || now - lastInput < IDLE_MS) {
      autoStart = 0;
      return;
    }
    if (!autoStart) {
      autoStart = now;
      down = false;
    }
    const since = now - autoStart;
    const pass = Math.floor(since / (SWEEP_MS + REST_MS));
    const t = (since % (SWEEP_MS + REST_MS)) / SWEEP_MS;
    if (t > 1) return;
    const k = Z.findIndex((leg) => t <= leg.end);
    const leg = Z[k];
    const begin = k ? Z[k - 1].end : 0;
    const u = (t - begin) / (leg.end - begin);
    const e = u < 0.5 ? 4 * u ** 3 : 1 - (-2 * u + 2) ** 3 / 2;
    const bow = Math.sin(e * Math.PI) * leg.bow;
    const wobble = Math.sin(pass * 2.4 + k) * 0.008;
    const x = width * 0.5 + (leg.from[0] + (leg.to[0] - leg.from[0]) * e) * height;
    const y = (leg.from[1] + (leg.to[1] - leg.from[1]) * e + bow + wobble) * height;
    const last = points[points.length - 1];
    if (!last || now - last.born > 200) stroke++;
    // Pressure: lands light, lifts light.
    const pressure = Math.min(1, t * 7, (1 - t) * 7 + 0.25);
    add(x, y, height * 0.058 * (0.35 + 0.65 * pressure), now, AUTO_TRAIL_MS);
  };

  const paintMask = (m: CanvasRenderingContext2D, width: number, height: number, now: number) => {
    m.setTransform(MASK_SCALE, 0, 0, MASK_SCALE, 0, 0);
    m.clearRect(0, 0, width, height);
    m.fillStyle = m.strokeStyle = "#000";
    if (held) return m.fillRect(0, 0, width, height);
    m.lineCap = "round";
    const left = (p: Point) => Math.max(0, 1 - (now - p.born) / p.life);
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const q = points[i - 1];
      const radius = p.r * Math.sin((left(p) * Math.PI) / 2);
      if (radius < 0.5) continue;
      m.beginPath();
      if (q && q.stroke === p.stroke) {
        m.lineWidth = radius * 2;
        m.moveTo(q.x, q.y);
        m.lineTo(p.x, p.y);
        m.stroke();
      } else {
        m.arc(p.x, p.y, radius, 0, Math.PI * 2);
        m.fill();
      }
    }
    for (const b of bursts) {
      const t = (now - b.born) / BURST_MS;
      const grow = 1 - (1 - Math.min(1, t * 2)) ** 3;
      m.globalAlpha = Math.min(1, (1 - t) * 2);
      m.beginPath();
      m.arc(b.x, b.y, b.r * grow, 0, Math.PI * 2);
      m.fill();
    }
    m.globalAlpha = 1;
  };

  return {
    move(x: number, y: number, now: number, height: number) {
      const last = points[points.length - 1];
      if (!down || !last || now - last.born > 200) {
        stroke++;
        down = true;
      }
      const base = height * 0.085;
      const from = last && last.stroke === stroke ? last : { x, y };
      // Faster strokes cut wider.
      const r = base * (1 + Math.min(0.5, Math.hypot(x - from.x, y - from.y) / (height * 0.15)));
      lastInput = now;
      add(x, y, r, now);
    },
    burst(x: number, y: number, now: number, height: number) {
      lastInput = now;
      bursts.push({ x, y, r: height * 0.45, born: now });
    },
    // Called when the helmet seats: the first automatic wipe follows shortly.
    arm(now: number) {
      lastInput = now - IDLE_MS + 350;
      autoStart = 0;
    },
    leave() {
      down = false;
    },
    hold(on: boolean) {
      held = on;
      settle = true;
    },
    reset() {
      points = [];
      bursts = [];
      held = false;
      down = false;
    },
    /** Advances the brush; true while the picture needs repainting. */
    update(now: number, width: number, height: number) {
      auto(now, width, height);
      points = points.filter((p) => now - p.born < p.life);
      bursts = bursts.filter((b) => now - b.born < BURST_MS);
      const on = held || points.length > 0 || bursts.length > 0;
      const out = on || settle;
      settle = on;
      return out;
    },
    /** The current brush as a small alpha mask for a frame of this size. */
    mask(width: number, height: number, now: number) {
      const w = Math.round(width * MASK_SCALE);
      const h = Math.round(height * MASK_SCALE);
      if (mask.width !== w || mask.height !== h) {
        mask.width = w;
        mask.height = h;
      }
      paintMask(mask.getContext("2d")!, width, height, now);
      return mask;
    },
  };
}
