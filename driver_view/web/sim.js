// The driving itself, with no drawing in it: the car, the three events and
// their timing. Metres, seconds, radians. Y is up; the car's heading psi is
// measured from +Z, so forward is (sin psi, cos psi) in (x, z).
// Looking along +Z the driver's right hand side is -X, and steering to the
// right makes psi go down.

export const CAR = { length: 2.9, width: 1.42, wheelbase: 1.55, track: 1.2 };
export const CONE_PENALTY = 2.0;

export class Car {
  constructor() { this.reset({ x: 0, z: 0, psi: 0 }); }
  reset(at) {
    this.x = at.x; this.z = at.z; this.psi = at.psi;
    this.v = 0; this.revArmed = true; this.steer = 0; this.ax = 0; this.ay = 0; this.slide = 0; this.wheelSpin = 0; this.delta = 0;
  }
  // input: throttle 0..1, brake 0..1, steer -1 (left) .. +1 (right), analog: true for a stick or wheel
  step(dt, input) {
    const v0 = this.v;
    const speed = Math.abs(this.v);
    // steering eases in and out so the keyboard is not twitchy
    const target = Math.max(-1, Math.min(1, input.steer || 0));
    const rate = input.analog ? 12 : (Math.abs(target) < Math.abs(this.steer) || target * this.steer < 0 ? 7.5 : 3.6 + 2.2 / (1 + speed * 0.12));
    const ds = target - this.steer;
    this.steer += Math.sign(ds) * Math.min(Math.abs(ds), rate * dt);

    // straight line
    const thr = Math.max(0, Math.min(1, input.throttle || 0)), brk = Math.max(0, Math.min(1, input.brake || 0));
    // Reverse only after the brake was let go at a standstill, so braking
    // hard to a stop never rolls straight into reverse.
    if (speed < 0.3 && !brk) this.revArmed = true;
    if (this.v > 1) this.revArmed = false;
    let a = 0;
    if (this.v > 0.05 || thr > 0 && this.v >= -0.05) {
      a = thr * Math.min(8.6, 240 / Math.max(speed, 1)) - brk * 16;
    } else if (this.v < -0.05) {
      a = thr * 14 - (brk && this.v > -6 ? brk * 4.5 : 0);      // throttle is the brake when rolling backwards
    } else if (brk && this.revArmed) a = -brk * 4.5;
    const drag = 0.0045 * this.v * speed + (speed > 0.05 ? Math.sign(this.v) * 0.32 : 0);
    this.v += (a - drag) * dt;
    if (v0 > 0 && this.v < 0) this.v = 0;                       // came to a stop
    if (v0 < 0 && this.v > 0 && !thr) this.v = 0;
    if (!thr && !brk && Math.abs(this.v) < 0.12) this.v = 0;
    this.v = Math.max(-6.5, this.v);

    // cornering: as much steering lock as the grip can use, a bit more makes it scrub
    const grip = 15.5 + 0.012 * this.v * this.v;
    const sp = Math.max(Math.abs(this.v), 0.01);
    const lock = Math.min(0.5, Math.atan(CAR.wheelbase * grip * 1.18 / (sp * sp)));
    this.delta = this.steer * lock;
    let r = this.v * Math.tan(this.delta) / CAR.wheelbase;      // yaw rate, + is to the right
    const rMax = grip / Math.max(sp, 1.5);
    let over = 0;
    if (Math.abs(r) > rMax) { over = Math.abs(r) / rMax - 1; r = Math.sign(r) * rMax; }
    this.slide += ((over > 0.02 ? Math.min(1, over * 6) : 0) - this.slide) * Math.min(1, dt * 8);
    if (over > 0) this.v -= Math.sign(this.v) * Math.min(Math.abs(this.v), over * 9 * dt);
    this.psi -= r * dt;
    this.x += Math.sin(this.psi) * this.v * dt;
    this.z += Math.cos(this.psi) * this.v * dt;
    this.ax = (this.v - v0) / dt; this.ay = this.v * r;
    this.wheelSpin += this.v * dt / 0.23;
    return this;
  }
  corners(grow = 0) {
    const f = [Math.sin(this.psi), Math.cos(this.psi)], s = [-f[1], f[0]];
    const hl = CAR.length / 2 + grow, hw = CAR.width / 2 + grow;
    return [[hl, hw], [hl, -hw], [-hl, -hw], [-hl, hw]].map(([a, b]) => [this.x + f[0] * a + s[0] * b, this.z + f[1] * a + s[1] * b]);
  }
  touches(px, pz, radius) {
    const dx = px - this.x, dz = pz - this.z;
    const along = dx * Math.sin(this.psi) + dz * Math.cos(this.psi);
    const side = -dx * Math.cos(this.psi) + dz * Math.sin(this.psi);
    return Math.abs(along) < CAR.length / 2 + radius && Math.abs(side) < CAR.width / 2 + radius;
  }
}

// ------------------------------------------------------------------ tracks
function catmull(p0, p1, p2, p3, t) {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3);
}
function loopLine(points, step) {
  const dense = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const a = points[(i + n - 1) % n], b = points[i], c = points[(i + 1) % n], d = points[(i + 2) % n];
    for (let k = 0; k < 24; k++) dense.push([catmull(a[0], b[0], c[0], d[0], k / 24), catmull(a[1], b[1], c[1], d[1], k / 24)]);
  }
  // walk it at an even pace
  const out = [dense[0]]; let carry = 0;
  for (let i = 0; i < dense.length; i++) {
    const p = dense[i], q = dense[(i + 1) % dense.length];
    let seg = Math.hypot(q[0] - p[0], q[1] - p[1]), at = step - carry;
    while (at < seg) { out.push([p[0] + (q[0] - p[0]) * at / seg, p[1] + (q[1] - p[1]) * at / seg]); at += step; }
    carry = seg - (at - step);
  }
  if (Math.hypot(out[out.length - 1][0] - out[0][0], out[out.length - 1][1] - out[0][1]) < step * 0.5) out.pop();
  return out;
}

const AUTOX = [[0, 0], [0, 30], [4, 50], [18, 62], [34, 58], [40, 42], [34, 28], [38, 12], [52, 4], [60, -12], [54, -30], [40, -36], [27, -28], [15, -36], [2, -46], [-12, -40], [-16, -24], [-9, -11]];

function autocross() {
  const line = loopLine(AUTOX, 1), n = line.length, half = 1.9;
  const tangent = (i) => { const a = line[(i + n - 1) % n], b = line[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const cones = [];
  for (let i = 0; i < n; i += 4) {
    const t = tangent(i), p = line[i];
    const big = i === 0;
    // left of travel is +X when heading +Z: left = (t.z, -t.x)
    cones.push({ x: p[0] + t[1] * half, z: p[1] - t[0] * half, kind: big ? "big" : "left" });
    cones.push({ x: p[0] - t[1] * half, z: p[1] + t[0] * half, kind: big ? "big" : "right" });
  }
  const checks = []; for (let i = 15; i < n - 8; i += 15) checks.push(line[i]);
  const t0 = tangent(0);
  return {
    id: "autocross", name: "Autocross", line, cones, checks, length: n,
    blurb: "One flying lap after another around the cone course.",
    start: { x: line[0][0] - t0[0] * 4, z: line[0][1] - t0[1] * 4, psi: Math.atan2(t0[0], t0[1]) },
    gate: { x: line[0][0], z: line[0][1], tx: t0[0], tz: t0[1], half: 3.2 },
    bounds: boundsOf(line, 14),
  };
}

function skidpad() {
  // Two circles 18.25 m apart, 15.25 m inner diameter, 3 m wide lane.
  const cx = 9.125, rin = 7.625, rout = 10.625, cones = [];
  for (const side of [1, -1]) {
    for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; cones.push({ x: side * cx + Math.cos(a) * rin, z: Math.sin(a) * rin, kind: side > 0 ? "left" : "right" }); }
    for (let k = 0; k < 28; k++) {
      const a = k / 28 * Math.PI * 2, x = side * cx + Math.cos(a) * rout, z = Math.sin(a) * rout;
      if (Math.hypot(x + side * cx, z) < rout + 0.4) continue;     // would sit in the other circle's lane
      if (Math.abs(x) < 2.2) continue;                               // the way in and out stays open
      cones.push({ x, z, kind: "plain" });
    }
  }
  for (const z of [-15, -19, -23, 15, 19, 23]) { cones.push({ x: 1.6, z, kind: "plain" }); cones.push({ x: -1.6, z, kind: "plain" }); }
  cones.push({ x: 1.5, z: 0, kind: "big" }, { x: -1.5, z: 0, kind: "big" });
  return {
    id: "skidpad", name: "Skidpad", cones, cx,
    blurb: "Two laps of the right circle, then two of the left. The second lap of each one counts.",
    start: { x: 0, z: -18, psi: 0 }, gate: { x: 0, z: 0, tx: 0, tz: 1, half: 1.5 },
    bounds: { minX: -24, maxX: 24, minZ: -30, maxZ: 30 },
  };
}

function acceleration() {
  const cones = [];
  for (let z = 0; z <= 75; z += 5) { const kind = z === 0 || z === 75 ? "big" : "plain"; cones.push({ x: 2, z, kind }, { x: -2, z, kind }); }
  for (let z = 85; z <= 135; z += 10) cones.push({ x: 2.6, z, kind: "plain" }, { x: -2.6, z, kind: "plain" });
  for (let x = -2; x <= 2; x += 1) cones.push({ x, z: 140, kind: "plain" });
  return {
    id: "acceleration", name: "Acceleration", cones, distance: 75,
    blurb: "75 metres from a standing start.",
    start: { x: 0, z: -0.3 - CAR.length / 2, psi: 0 }, gate: { x: 0, z: 0, tx: 0, tz: 1, half: 2 },
    bounds: { minX: -14, maxX: 14, minZ: -14, maxZ: 150 },
  };
}

function boundsOf(line, pad) {
  let minX = 1e9, maxX = -1e9, minZ = 1e9, maxZ = -1e9;
  for (const p of line) { minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]); minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]); }
  return { minX: minX - pad, maxX: maxX + pad, minZ: minZ - pad, maxZ: maxZ + pad };
}

export const EVENTS = ["autocross", "skidpad", "acceleration"];
export function makeTrack(id) { return id === "skidpad" ? skidpad() : id === "acceleration" ? acceleration() : autocross(); }

// ------------------------------------------------------------------ timing
// Feed it the car every step. It answers with things that just happened:
// { type: "start" | "lap" | "finish" | "cone" | "wrong", ... }
export class Timing {
  constructor(track) { this.track = track; this.reset(); }
  reset() {
    this.running = false; this.done = false; this.t0 = 0; this.lapStart = 0; this.laps = []; this.cones = 0; this.lapCones = 0;
    this.next = 0; this.crossings = 0; this.farX = 0; this.splits = []; this.last = null; this.result = null; this.prevD = null;
  }
  lapTime(now) { return this.running ? now - this.lapStart : 0; }
  cone() { this.cones++; this.lapCones++; return { type: "cone", penalty: CONE_PENALTY }; }

  update(car, now) {
    const out = [], g = this.track.gate;
    // the nose trips the beam, like the real timing gear
    const nx = car.x + Math.sin(car.psi) * CAR.length / 2, nz = car.z + Math.cos(car.psi) * CAR.length / 2;
    const d = (nx - g.x) * g.tx + (nz - g.z) * g.tz;
    const side = Math.abs(-(nx - g.x) * g.tz + (nz - g.z) * g.tx);
    const crossed = this.prevD !== null && this.prevD < 0 && d >= 0 && side <= g.half && car.v > 0;
    this.prevD = d;
    if (this.done) return out;
    const id = this.track.id;

    if (id === "acceleration") {
      if (!this.running && crossed) { this.running = true; this.t0 = this.lapStart = now; out.push({ type: "start" }); }
      else if (this.running && nz >= this.track.distance) {
        const raw = now - this.t0;
        this.finish(out, raw, raw + this.cones * CONE_PENALTY);
      }
      return out;
    }

    if (id === "autocross") {
      const c = this.track.checks[this.next];
      if (this.running && c && Math.hypot(car.x - c[0], car.z - c[1]) < 6) this.next++;
      if (crossed) {
        if (!this.running) { this.running = true; this.t0 = this.lapStart = now; this.next = 0; this.lapCones = 0; out.push({ type: "start" }); }
        else if (this.next >= this.track.checks.length) {
          const raw = now - this.lapStart, time = raw + this.lapCones * CONE_PENALTY;
          this.laps.push(time); this.last = { raw, time, cones: this.lapCones };
          out.push({ type: "lap", raw, time, cones: this.lapCones, lap: this.laps.length });
          this.lapStart = now; this.next = 0; this.lapCones = 0;
        } else out.push({ type: "wrong", text: "Lap not counted, part of the course was skipped" });
      }
      return out;
    }

    // skidpad: beam, right lap, beam, right lap (timed), beam, left lap, beam, left lap (timed), beam
    if (this.running && Math.abs(car.x) > Math.abs(this.farX)) this.farX = car.x;
    if (crossed) {
      if (!this.running) { this.running = true; this.t0 = this.lapStart = now; this.crossings = 1; this.farX = 0; out.push({ type: "start", text: "Two laps to the right" }); return out; }
      const wantRight = this.crossings <= 2;                 // right hand circle sits at -X
      const went = this.farX < -4 ? "right" : this.farX > 4 ? "left" : "";
      if (went !== (wantRight ? "right" : "left")) {
        this.done = true; this.running = false;
        out.push({ type: "wrong", text: "Wrong way. It is two laps right, then two laps left. Press R to try again", fatal: true });
        return out;
      }
      const raw = now - this.lapStart;
      this.splits.push(raw); this.crossings++; this.lapStart = now; this.farX = 0;
      if (this.crossings === 5) {
        const avg = (this.splits[1] + this.splits[3]) / 2;
        this.finish(out, avg, avg + this.cones * CONE_PENALTY);
      } else out.push({ type: "lap", raw, time: raw, lap: this.crossings - 1, text: this.crossings === 3 ? "Now two laps to the left" : this.crossings === 2 ? "Right again, this one is timed" : "Left again, this one is timed" });
    }
    return out;
  }
  finish(out, raw, time) {
    this.done = true; this.running = false; this.result = { raw, time, cones: this.cones };
    out.push({ type: "finish", raw, time, cones: this.cones });
  }
}
