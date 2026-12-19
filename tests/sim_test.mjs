import { Car, Timing, makeTrack, CAR } from '../driver_view/web/sim.js';
const assert = (c, m) => { if (!c) { console.error('FAIL', m); process.exit(1); } };
const dt = 1 / 120;
// acceleration run
{ const tr = makeTrack('acceleration'), car = new Car(), tm = new Timing(tr); car.reset(tr.start); let t = 0, res;
  while (t < 20 && !res) { car.step(dt, { throttle: 1 }); t += dt; for (const e of tm.update(car, t)) if (e.type === 'finish') res = e; }
  assert(res && res.time > 3.6 && res.time < 5.2, 'accel time ' + (res && res.time)); console.log('accel 75 m', res.time.toFixed(2), 's, speed', (car.v * 2.237).toFixed(0), 'mph');
  let top = new Car(); for (let i = 0; i < 120 * 40; i++) top.step(dt, { throttle: 1 }); console.log('top speed', (top.v * 2.237).toFixed(0), 'mph'); assert(top.v > 30 && top.v < 42, 'top');
  let b = 0; while (top.v > 0 && b < 10) { top.step(dt, { brake: 1 }); b += dt; } assert(top.v === 0 && b < 4, 'brakes to a stop, no reverse bounce ' + top.v);
  for (let i = 0; i < 240; i++) top.step(dt, { brake: 1 }); assert(top.v === 0, 'still stopped while the brake is held'); top.step(dt, {}); for (let i = 0; i < 240; i++) top.step(dt, { brake: 1 }); assert(top.v < -1, 'brake again backs up'); }
// a robot drives the autocross by aiming at the line ahead
function robot(tr, car, look, vmax) {
  let best = 0, bd = 1e9; for (let i = 0; i < tr.line.length; i++) { const d = Math.hypot(tr.line[i][0] - car.x, tr.line[i][1] - car.z); if (d < bd) { bd = d; best = i; } }
  const aim = tr.line[(best + look) % tr.line.length];
  const dx = aim[0] - car.x, dz = aim[1] - car.z; let err = Math.atan2(dx, dz) - car.psi; while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
  return { steer: Math.max(-1, Math.min(1, -err * 2.2)), throttle: car.v < vmax ? 1 : 0, brake: car.v > vmax + 1 ? 0.6 : 0, off: bd };
}
{ const tr = makeTrack('autocross'), car = new Car(), tm = new Timing(tr); car.reset(tr.start); let t = 0, laps = [], maxOff = 0, hits = 0;
  assert(tr.line.length > 300 && tr.line.length < 520, 'length ' + tr.line.length);
  // no two parts of the course run into each other
  for (let i = 0; i < tr.line.length; i += 3) for (let j = i + 25; j < tr.line.length - 25 + i && j < tr.line.length; j += 3) { if ((j - i) > tr.line.length - 25) continue; assert(Math.hypot(tr.line[i][0] - tr.line[j][0], tr.line[i][1] - tr.line[j][1]) > 7, 'course overlaps at ' + i + ',' + j); }
  while (t < 200 && laps.length < 2) { const inp = robot(tr, car, 5, 9.5); maxOff = Math.max(maxOff, inp.off); car.step(dt, inp); t += dt;
    for (const c of tr.cones) if (!c.hit && car.touches(c.x, c.z, 0.12)) { c.hit = true; hits++; tm.cone(); }
    for (const e of tm.update(car, t)) if (e.type === 'lap') laps.push(e.time); else if (e.type === 'wrong') assert(false, e.text); }
  console.log('maxOff', maxOff.toFixed(2), 'hits', hits, tr.cones.filter((c)=>c.hit).map((c)=>c.x.toFixed(0)+','+c.z.toFixed(0)).join(' ')); assert(laps.length === 2, 'two laps done'); assert(hits === 0, 'robot hit ' + hits + ' cones'); assert(maxOff < 1.2, 'stayed on line ' + maxOff);
  console.log('autocross', tr.line.length, 'm, cones', tr.cones.length, 'robot laps', laps.map((x) => x.toFixed(1)).join(' / '));
  // cutting the course does not count
  const c2 = new Car(), t2 = new Timing(tr); c2.reset(tr.start); let tt = 0, ev = [];
  for (let i = 0; i < 120 * 3; i++) { c2.step(dt, { throttle: 1 }); tt += dt; ev.push(...t2.update(c2, tt)); }
  c2.reset(tr.start); t2.prevD = null; for (let i = 0; i < 120 * 3; i++) { c2.step(dt, { throttle: 1 }); tt += dt; ev.push(...t2.update(c2, tt)); }
  assert(ev.filter((e) => e.type === 'wrong').length === 1 && !ev.some((e) => e.type === 'lap'), 'cut lap refused'); }
function circle(car, side) { const R = 9.125, cx = side * R; const th = Math.atan2(car.z, car.x - cx) + (side < 0 ? 0.5 : -0.5);
  const ax = cx + Math.cos(th) * R, az = Math.sin(th) * R; let err = Math.atan2(ax - car.x, az - car.z) - car.psi; while (err > Math.PI) err -= 2 * Math.PI; while (err < -Math.PI) err += 2 * Math.PI;
  return { steer: Math.max(-1, Math.min(1, -err * 2.5)), throttle: car.v < 10 ? 1 : 0 }; }
// skidpad: robot follows circle of radius 9.125 right twice then left twice
{ const tr = makeTrack('skidpad'), car = new Car(), tm = new Timing(tr); car.reset(tr.start); let t = 0, res, hits = 0, ev = [];
  const R = 9.125;
  while (t < 120 && !res) {
    let inp;
    const phase = tm.crossings;                       // 0 approach, 1-2 right, 3-4 left, 5 done
    if (phase === 0) inp = { steer: Math.max(-1, Math.min(1, car.x * 0.8 + car.psi * 2)), throttle: car.v < 9 ? 1 : 0 };
    else inp = circle(car, phase <= 2 ? -1 : 1);
    car.step(dt, inp); t += dt;
    for (const c of tr.cones) if (!c.hit && car.touches(c.x, c.z, 0.12)) { c.hit = true; hits++; }
    for (const e of tm.update(car, t)) { ev.push(e); if (e.type === 'finish') res = e; if (e.fatal) assert(false, e.text + ' farX'); } }
  assert(res, 'skidpad finished, crossings ' + tm.crossings + ' x ' + car.x.toFixed(1) + ' z ' + car.z.toFixed(1)); assert(hits === 0, 'skidpad robot hit ' + hits);
  console.log('skidpad', res.time.toFixed(2), 's avg of timed laps, splits', tm.splits.map((x) => x.toFixed(1)).join(' '));
  // wrong way first is caught
  const c2 = new Car(), t2 = new Timing(tr); c2.reset(tr.start); let tt = 0, bad;
  while (tt < 60 && !bad) { const ph = t2.crossings; const inp = ph === 0 ? { steer: 0, throttle: c2.v < 9 ? 1 : 0 } : circle(c2, 1);
    c2.step(dt, inp); tt += dt; for (const e of t2.update(c2, tt)) if (e.fatal) bad = e; }
  assert(bad, 'wrong way caught'); }
console.log('sim ok');
