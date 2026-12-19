// Driver View: the window. Drawing, input, sound and the menus.
// The driving rules live in sim.js so they can be tested without a screen.
import * as THREE from "./vendor/three.module.min.js";
import { Car, Timing, makeTrack, EVENTS, CAR, CONE_PENALTY } from "./sim.js";
import { builtinCar, teamCar, readCarFile } from "./cars.js";

const $ = (q) => document.querySelector(q);
const TOKEN = window.TOKEN;
async function api(path, body) {
  const opt = { headers: { "X-Token": TOKEN } };
  if (body !== undefined) { opt.method = "POST"; opt.headers["Content-Type"] = "application/json"; opt.body = JSON.stringify(body); }
  const r = await fetch(path, opt);
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || r.statusText);
  return j;
}
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const fmt = (t) => (t == null || !isFinite(t) ? "--" : t >= 60 ? Math.floor(t / 60) + ":" + (t % 60).toFixed(2).padStart(5, "0") : t.toFixed(2));
let toastTimer;
function toast(text) { const t = $("#toast"); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3200); }

const S = {
  mode: "menu",                // menu | drive | paused | done
  event: "autocross", carKind: "builtin", cam: "chase", sound: true,
  best: {}, teamInfo: { available: false }, teamData: null, teamStamp: 0,
  track: null, timing: null, car: new Car(), clock: 0, model: null, cones: [],
};

// ------------------------------------------------------------------ scene
const renderer = new THREE.WebGLRenderer({ canvas: $("#view"), antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
const scene = new THREE.Scene();
{ // a soft sky: deeper blue overhead, pale at the horizon
  const c = document.createElement("canvas"); c.width = 4; c.height = 256; const g = c.getContext("2d"), gr = g.createLinearGradient(0, 0, 0, 256);
  gr.addColorStop(0, "#4d8fd0"); gr.addColorStop(0.42, "#cfe2f3"); gr.addColorStop(1, "#cfe2f3"); g.fillStyle = gr; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; scene.background = t;
}
scene.fog = new THREE.Fog(0xcfe2f3, 110, 520);
const camera = new THREE.PerspectiveCamera(62, 1, 0.12, 900);
scene.add(new THREE.HemisphereLight(0xdcecff, 0x4a4f48, 1.15));
const sun = new THREE.DirectionalLight(0xfff2dc, 2.6);
sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -26, right: 26, top: 26, bottom: -26, near: 1, far: 160 });
scene.add(sun, sun.target);

function canvasTexture(size, draw) { const c = document.createElement("canvas"); c.width = c.height = size; draw(c.getContext("2d"), size); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; }
// a paved lot: speckled asphalt with faint seams
const asphalt = canvasTexture(512, (g, n) => {
  g.fillStyle = "#3b3e42"; g.fillRect(0, 0, n, n);
  for (let i = 0; i < 9000; i++) { const v = 40 + Math.random() * 50 | 0; g.fillStyle = "rgba(" + v + "," + v + "," + (v + 3) + "," + (0.25 + Math.random() * 0.4) + ")"; g.fillRect(Math.random() * n, Math.random() * n, 1 + Math.random() * 2, 1 + Math.random() * 2); }
  g.strokeStyle = "rgba(20,22,24,.55)"; g.lineWidth = 2; g.strokeRect(0, 0, n, n);
});
asphalt.wrapS = asphalt.wrapT = THREE.RepeatWrapping; asphalt.repeat.set(110, 110);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(1100, 1100), new THREE.MeshStandardMaterial({ map: asphalt, roughness: 0.95, metalness: 0 }));
ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; scene.add(ground);
const grass = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: 0x5d7d4a, roughness: 1 }));
grass.rotation.x = -Math.PI / 2; grass.position.y = -0.03; scene.add(grass);
const world = new THREE.Group(); scene.add(world);          // everything that belongs to one event

// cones
const CONE_COLOURS = { left: 0x1f7bff, right: 0xffd21f, plain: 0xff7a1a, big: 0xff5a14 };
function coneGeometry(h, r) {
  const g = new THREE.CylinderGeometry(r * 0.16, r, h, 14, 1); g.translate(0, h / 2 + 0.02, 0);
  return g;
}
const coneGeo = coneGeometry(0.45, 0.14), bigGeo = coneGeometry(0.7, 0.2);
const baseGeo = new THREE.BoxGeometry(0.36, 0.03, 0.36); baseGeo.translate(0, 0.015, 0);
const stripeGeo = new THREE.CylinderGeometry(0.075, 0.1, 0.1, 14, 1, true); stripeGeo.translate(0, 0.28, 0);

function buildWorld(track) {
  while (world.children.length) { const c = world.children.pop(); c.traverse((n) => { if (n.geometry && !n.userData.keep) n.geometry.dispose(); if (n.material && n.material.dispose) n.material.dispose(); }); }
  S.cones = [];
  for (const c of track.cones) {
    const big = c.kind === "big";
    const m = new THREE.Mesh(big ? bigGeo : coneGeo, new THREE.MeshStandardMaterial({ color: CONE_COLOURS[c.kind], roughness: 0.55 }));
    m.userData.keep = true; m.castShadow = true;
    const base = new THREE.Mesh(baseGeo, m.material); base.userData.keep = true; if (big) base.scale.set(1.4, 1, 1.4); m.add(base);
    if (!big) { const st = new THREE.Mesh(stripeGeo, new THREE.MeshStandardMaterial({ color: 0xf4f4f4, roughness: 0.6 })); st.userData.keep = true; m.add(st); }
    m.position.set(c.x, 0, c.z); world.add(m);
    S.cones.push({ x: c.x, z: c.z, r: big ? 0.2 : 0.15, mesh: m, hit: false, vx: 0, vz: 0, vy: 0, spin: 0, ax: 0, az: 0 });
  }
  // painted start and finish
  const g = track.gate, chk = canvasTexture(64, (c, n) => { for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { c.fillStyle = (i + j) % 2 ? "#f2f2f2" : "#111"; c.fillRect(i * n / 8, j * n / 2, n / 8, n / 2); } });
  const paint = (z0, label) => {
    const line = new THREE.Mesh(new THREE.PlaneGeometry(g.half * 2, 0.5), new THREE.MeshBasicMaterial({ map: chk, transparent: true, opacity: 0.9 }));
    line.rotation.x = -Math.PI / 2; line.rotation.z = -Math.atan2(g.tx, g.tz);
    line.position.set(g.x + g.tx * z0, 0.012, g.z + g.tz * z0); world.add(line);
  };
  paint(0); if (track.id === "acceleration") paint(track.distance);
  // a gate over the line so it can be seen from far off
  const post = new THREE.CylinderGeometry(0.05, 0.05, 2.6, 8), bannerTex = canvasTexture(256, (c, n) => { c.fillStyle = "#0b2a55"; c.fillRect(0, 0, n, n); c.fillStyle = "#fff"; c.font = "bold 74px Segoe UI, sans-serif"; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(track.id === "acceleration" ? "START" : "TIMING", n / 2, n / 2); });
  const arch = new THREE.Group(), w = g.half + 0.9;
  for (const s of [-1, 1]) { const p = new THREE.Mesh(post, new THREE.MeshStandardMaterial({ color: 0xd8dde3, metalness: 0.6, roughness: 0.4 })); p.position.set(s * w, 1.3, 0); p.castShadow = true; arch.add(p); }
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(w * 2, 0.55), new THREE.MeshStandardMaterial({ map: bannerTex, side: THREE.DoubleSide, roughness: 0.8 }));
  bannerTex.repeat.set(1, 0.36); bannerTex.offset.set(0, 0.32);
  banner.position.y = 2.4; banner.rotation.y = Math.PI; arch.add(banner);
  arch.position.set(g.x, 0, g.z); arch.rotation.y = Math.atan2(g.tx, g.tz); world.add(arch);
  if (track.id === "acceleration") { const fin = arch.clone(); fin.position.set(g.x, 0, track.distance); world.add(fin); }
}

function knock(c, car) {
  c.hit = true;
  const dx = c.x - car.x, dz = c.z - car.z, d = Math.hypot(dx, dz) || 1, sp = Math.max(2, Math.abs(car.v));
  c.vx = Math.sin(car.psi) * car.v * 0.75 + dx / d * sp * 0.35; c.vz = Math.cos(car.psi) * car.v * 0.75 + dz / d * sp * 0.35;
  c.vy = 1.5 + sp * 0.12; c.spin = (Math.random() - 0.5) * 14;
  c.ax = Math.random() - 0.5; c.az = Math.random() - 0.5;
}
function moveCones(dt) {
  for (const c of S.cones) {
    if (!c.hit || c.rest) continue;
    const m = c.mesh;
    c.vy -= 9.8 * dt; m.position.x += c.vx * dt; m.position.z += c.vz * dt; m.position.y += c.vy * dt;
    m.rotation.x += c.ax * c.spin * dt; m.rotation.z += c.az * c.spin * dt;
    if (m.position.y <= 0.07) {
      m.position.y = 0.07; c.vy = c.vy < -1.5 ? -c.vy * 0.3 : 0;
      const f = Math.max(0, 1 - 5 * dt); c.vx *= f; c.vz *= f; c.spin *= f;
      if (Math.hypot(c.vx, c.vz) < 0.15 && c.vy === 0) { c.rest = true; m.rotation.set(Math.PI / 2, 0, m.rotation.z); m.position.y = 0.14; }
    }
  }
}

// ------------------------------------------------------------------ car
async function loadModel() {
  if (S.model) { scene.remove(S.model.group); S.model.dispose(); S.model = null; }
  let model = null;
  if (S.carKind === "team" && S.teamInfo.available) {
    try {
      if (!S.teamData || S.teamStamp !== S.teamInfo.time) {
        $("#loadNote").textContent = "Loading the team car";
        const r = await fetch("/car/mesh?t=" + encodeURIComponent(TOKEN));
        if (!r.ok) throw new Error("The team car file is gone.");
        S.teamData = readCarFile(await r.arrayBuffer()); S.teamStamp = S.teamInfo.time;
      }
      model = teamCar(THREE, S.teamData);
    } catch (e) { toast("Could not load the team car, using the built in one. " + (e.message || e)); }
    $("#loadNote").textContent = "";
  }
  if (!model) model = builtinCar(THREE);
  S.model = model; scene.add(model.group);
}

function placeModel(dt) {
  const car = S.car, m = S.model; if (!m) return;
  m.group.position.set(car.x, 0, car.z); m.group.rotation.y = car.psi;
  // the body leans a little; the wheels stay on the ground
  const roll = THREE.MathUtils.clamp(car.ay * 0.0022, -0.045, 0.045), pitch = THREE.MathUtils.clamp(-car.ax * 0.0016, -0.03, 0.03);
  const k = Math.min(1, dt * 8);
  m.body.rotation.z += (-roll - m.body.rotation.z) * k; m.body.rotation.x += (pitch - m.body.rotation.x) * k;
  for (const w of m.wheels) { if (w.front) w.steer.rotation.y = -car.delta; w.spin.rotation.x = car.wheelSpin; }
}

// ------------------------------------------------------------------ camera
const camState = { psi: 0, pos: new THREE.Vector3(0, 3, -8), look: new THREE.Vector3() };
function placeCamera(dt, snap) {
  const car = S.car, m = S.model;
  if (S.mode === "menu") {                       // slow orbit behind the menu
    const t = performance.now() / 9000, c = S.track ? S.track.start : { x: 0, z: 0 };
    camera.position.set(c.x + Math.sin(t) * 7.5, 2.6, c.z + Math.cos(t) * 7.5); camera.lookAt(c.x, 0.45, c.z); camera.fov = 46; sun.position.set(c.x + 30, 55, c.z + 22); sun.target.position.set(c.x, 0, c.z); camera.updateProjectionMatrix();
    return;
  }
  const fx = Math.sin(car.psi), fz = Math.cos(car.psi);
  if (S.cam === "cockpit" && m) {
    const e = m.eye;
    camera.position.set(car.x + fx * e.z, e.y, car.z + fz * e.z);
    const yaw = car.psi - car.delta * 0.35;
    camera.lookAt(camera.position.x + Math.sin(yaw) * 10, e.y - 0.6, camera.position.z + Math.cos(yaw) * 10);
    camera.rotateZ(m.body.rotation.z * 0.6);
    camera.fov = 78;
  } else {
    let d = car.psi - camState.psi; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
    camState.psi += snap ? d : d * Math.min(1, dt * 4.5);
    const back = 5.6 + Math.abs(car.v) * 0.04, cx = Math.sin(camState.psi), cz = Math.cos(camState.psi);
    const want = new THREE.Vector3(car.x - cx * back, 2.25, car.z - cz * back);
    if (snap) camState.pos.copy(want); else camState.pos.lerp(want, Math.min(1, dt * 9));
    camera.position.copy(camState.pos);
    camera.lookAt(car.x + fx * 3, 0.7, car.z + fz * 3);
    camera.fov = 60 + Math.min(14, Math.abs(car.v) * 0.4);
  }
  camera.updateProjectionMatrix();
  if (m) m.setCockpit(S.cam === "cockpit");
  sun.position.set(car.x + 30, 55, car.z + 22); sun.target.position.set(car.x, 0, car.z);
}

// ------------------------------------------------------------------ input
const keys = new Set();
window.addEventListener("keydown", (e) => {
  if (e.repeat) return;
  keys.add(e.code);
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(e.code)) e.preventDefault();
  if (e.code === "Escape") { if (!$("#ask").hidden) $("#askNo").click(); else if (S.mode === "drive") pause(); else if (S.mode === "paused") resume(); else if (S.mode === "done") toMenu(); }
  if (S.mode === "drive" || S.mode === "done") {
    if (e.code === "KeyR") restart();
    if (e.code === "KeyC") { S.cam = S.cam === "chase" ? "cockpit" : "chase"; api("/api/options", { camera: S.cam }).catch(() => {}); placeCamera(0, true); }
    if (e.code === "KeyM") { S.sound = !S.sound; api("/api/options", { sound: S.sound }).catch(() => {}); toast(S.sound ? "Sound on" : "Sound off"); }
  }
  if (S.mode === "done" && (e.code === "Enter" || e.code === "Space")) restart();
});
window.addEventListener("keyup", (e) => keys.delete(e.code));
window.addEventListener("blur", () => { keys.clear(); if (S.mode === "drive") pause(); });
function readInput() {
  const k = (...c) => c.some((x) => keys.has(x));
  const inp = { throttle: k("KeyW", "ArrowUp") ? 1 : 0, brake: k("KeyS", "ArrowDown", "Space") ? 1 : 0, steer: (k("KeyD", "ArrowRight") ? 1 : 0) - (k("KeyA", "ArrowLeft") ? 1 : 0), analog: false };
  const pad = (navigator.getGamepads ? [...navigator.getGamepads()] : []).find((p) => p && p.connected);
  if (pad) {
    const ax = pad.axes[0] || 0, rt = pad.buttons[7] ? pad.buttons[7].value : 0, lt = pad.buttons[6] ? pad.buttons[6].value : 0;
    if (Math.abs(ax) > 0.08 || rt > 0.03 || lt > 0.03) { inp.analog = true; inp.steer = Math.abs(ax) > 0.08 ? Math.sign(ax) * Math.pow((Math.abs(ax) - 0.08) / 0.92, 1.4) : 0; inp.throttle = Math.max(inp.throttle, rt); inp.brake = Math.max(inp.brake, lt); }
  }
  return inp;
}

// ------------------------------------------------------------------ sound
let audio = null;
function startAudio() {
  if (audio) return;
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const osc = ctx.createOscillator(), osc2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), gain = ctx.createGain();
    osc.type = "sawtooth"; osc2.type = "square"; lp.type = "lowpass"; lp.frequency.value = 900; gain.gain.value = 0;
    osc.connect(lp); osc2.connect(lp); lp.connect(gain); gain.connect(ctx.destination); osc.start(); osc2.start();
    const len = ctx.sampleRate, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(), bp = ctx.createBiquadFilter(), ng = ctx.createGain(); noise.buffer = buf; noise.loop = true; bp.type = "bandpass"; bp.frequency.value = 1400; bp.Q.value = 2.5; ng.gain.value = 0;
    noise.connect(bp); bp.connect(ng); ng.connect(ctx.destination); noise.start();
    audio = { ctx, osc, osc2, lp, gain, ng };
  } catch (_) { audio = null; }
}
const GEARS = [13, 20, 27, 34, 45];
function gearOf(v) { const s = Math.abs(v); let g = 0; while (g < GEARS.length - 1 && s > GEARS[g] * 0.93) g++; return g; }
function updateAudio(inp) {
  if (!audio) return;
  const on = S.sound && S.mode === "drive", car = S.car, g = gearOf(car.v), lo = g ? GEARS[g - 1] * 0.62 : 0;
  const rev = Math.min(1, Math.max(0.08, (Math.abs(car.v) - lo) / (GEARS[g] - lo))), t = audio.ctx.currentTime, f = 62 + rev * 235;
  audio.osc.frequency.setTargetAtTime(f, t, 0.04); audio.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.04);
  audio.lp.frequency.setTargetAtTime(500 + rev * 1500 + inp.throttle * 900, t, 0.06);
  audio.gain.gain.setTargetAtTime(on ? 0.028 + inp.throttle * 0.04 : 0, t, 0.08);
  audio.ng.gain.setTargetAtTime(on ? car.slide * 0.09 : 0, t, 0.05);
}

// ------------------------------------------------------------------ HUD
let msgTimer;
function message(text, cls, sub, hold) {
  const m = $("#hMsg"); m.className = "hud-msg on " + (cls || ""); m.innerHTML = esc(text) + (sub ? "<small>" + esc(sub) + "</small>" : "");
  clearTimeout(msgTimer); if (!hold) msgTimer = setTimeout(() => { m.className = "hud-msg"; }, 2600);
}
function bestOf(ev) { const b = S.best[ev]; return b ? b.time : null; }
function drawMap() {
  const c = $("#map"), g = c.getContext("2d"), tr = S.track, b = tr.bounds, n = c.width;
  const sc = (n - 20) / Math.max(b.maxX - b.minX, b.maxZ - b.minZ);
  // north up with +Z up the screen; +X is the driver's left when heading up, so it is drawn to the left
  const px = (x) => n / 2 - (x - (b.minX + b.maxX) / 2) * sc, pz = (z) => n / 2 - (z - (b.minZ + b.maxZ) / 2) * sc;
  g.clearRect(0, 0, n, n);
  for (const k of S.cones) { g.fillStyle = k.hit ? "rgba(255,255,255,.18)" : "rgba(255,255,255,.55)"; g.fillRect(px(k.x) - 1, pz(k.z) - 1, 2, 2); }
  const car = S.car; g.save(); g.translate(px(car.x), pz(car.z)); g.rotate(car.psi + Math.PI);          // psi 0 points up the map
  g.fillStyle = "#0096ff"; g.beginPath(); g.moveTo(0, 7); g.lineTo(4.5, -5); g.lineTo(-4.5, -5); g.closePath(); g.fill(); g.restore();
}
function drawHud() {
  const tm = S.timing, car = S.car, id = S.track.id;
  let t = 0, sub = "";
  if (id === "autocross") { t = tm.lapTime(S.clock); sub = tm.running ? "Lap " + (tm.laps.length + 1) + (tm.lapCones ? "   +" + tm.lapCones * CONE_PENALTY + " s cones" : "") : "Cross the line to start the clock"; }
  else if (id === "acceleration") { t = tm.done ? tm.result.time : tm.running ? S.clock - tm.t0 : 0; sub = tm.running ? Math.max(0, tm.track.distance - (car.z + CAR.length / 2)).toFixed(0) + " m to go" : tm.done ? "" : "Go when you are ready"; }
  else { t = tm.done && tm.result ? tm.result.time : tm.lapTime(S.clock); sub = tm.done ? "" : !tm.running ? "Drive through the middle to start" : ["", "Right circle, warm up lap", "Right circle, timed lap", "Left circle, warm up lap", "Left circle, timed lap"][tm.crossings] || ""; }
  $("#hTime").textContent = fmt(t); $("#hSub").textContent = sub;
  $("#hBest").textContent = fmt(bestOf(id)); $("#hLast").textContent = fmt(tm.last ? tm.last.time : tm.result ? tm.result.time : null);
  $("#hCones").textContent = tm.cones;
  $("#hSpeed").textContent = Math.round(Math.abs(car.v) * 2.23694); $("#hGear").textContent = car.v < -0.1 ? "R" : gearOf(car.v) + 1;
  drawMap();
}

async function saveTime(time, cones) {
  try { const r = await api("/api/time", { event: S.track.id, time, car: S.carKind === "team" && S.model && S.model.team ? "Team car" : "Built in car", cones }); S.best = r.all; return r.best; } catch (_) { return false; }
}
function handle(ev) {
  if (ev.type === "start") message(ev.text || "Go", "", "", false);
  else if (ev.type === "cone") message("Cone  +" + ev.penalty + " s", "bad");
  else if (ev.type === "wrong") message(ev.text, "bad", "", !!ev.fatal);
  else if (ev.type === "lap") {
    if (S.track.id === "autocross") saveTime(ev.time, ev.cones).then((best) => message("Lap " + ev.lap + "   " + fmt(ev.time), best ? "gold" : "", best ? "New best" : ev.cones ? ev.cones + " cones, " + fmt(ev.raw) + " before penalties" : ""));
    else message(ev.text || "", "", fmt(ev.raw) + " s");
  } else if (ev.type === "finish") {
    saveTime(ev.time, ev.cones).then((best) => {
      S.mode = "done";
      $("#pTitle").textContent = S.track.name + " finished";
      $("#pBody").innerHTML = '<div class="result' + (best ? " best" : "") + '">' + fmt(ev.time) + '</div><div class="rsub">' + (best ? "New best. " : "Best " + fmt(bestOf(S.track.id)) + ". ") +
        (ev.cones ? ev.cones + " cones, " + fmt(ev.raw) + " before penalties." : "No cones.") + "</div>";
      $("#pResume").textContent = "Again"; $("#pRestart").hidden = true; $("#pause").hidden = false;
    });
  }
}

// ------------------------------------------------------------------ flow
function restart() {
  S.track = makeTrack(S.event); buildWorld(S.track);
  S.timing = new Timing(S.track); S.car.reset(S.track.start); S.clock = 0;
  S.mode = "drive"; $("#pause").hidden = true; $("#hMsg").className = "hud-msg";
  if (S.model) { S.model.body.rotation.set(0, 0, 0); }
  placeModel(1); camState.psi = S.car.psi; placeCamera(0, true);
}
async function drive() {
  $("#drive").disabled = true;
  startAudio(); if (audio && audio.ctx.state === "suspended") audio.ctx.resume();
  await loadModel();
  $("#drive").disabled = false;
  $("#menu").hidden = true; $("#hud").hidden = false;
  $("#hEvent").textContent = makeTrack(S.event).name; $("#hCar").textContent = S.model.team ? "Team car" : "Built in car";
  restart();
  $("#hKeys").style.opacity = 1; setTimeout(() => { $("#hKeys").style.opacity = 0.0; }, 9000);
  api("/api/options", { event: S.event, car: S.carKind, camera: S.cam }).catch(() => {});
}
function pause() { if (S.mode !== "drive") return; S.mode = "paused"; $("#pTitle").textContent = "Paused"; $("#pBody").innerHTML = ""; $("#pResume").textContent = "Resume"; $("#pRestart").hidden = false; $("#pause").hidden = false; }
function resume() { if (S.mode === "done") return restart(); S.mode = "drive"; $("#pause").hidden = true; last = performance.now(); }
function toMenu() { S.mode = "menu"; $("#pause").hidden = true; $("#hud").hidden = true; $("#menu").hidden = false; refresh(); }
$("#pResume").onclick = resume; $("#pRestart").onclick = restart; $("#pMenu").onclick = toMenu; $("#drive").onclick = drive;

// ------------------------------------------------------------------ menu
function drawPreview(canvas, id) {
  const tr = makeTrack(id), g = canvas.getContext("2d"), w = canvas.width = 520, h = canvas.height = 236, b = tr.bounds;
  const sc = Math.min((w - 30) / (b.maxZ - b.minZ), (h - 30) / (b.maxX - b.minX)) * (id === "autocross" ? 1.25 : id === "skidpad" ? 1.3 : 1.0);
  // drawn lying on its side: +Z runs to the right
  const px = (z) => w / 2 + (z - (b.minZ + b.maxZ) / 2) * sc, py = (x) => h / 2 + (x - (b.minX + b.maxX) / 2) * sc;
  g.clearRect(0, 0, w, h);
  if (tr.line) { g.strokeStyle = "rgba(0,150,255,.28)"; g.lineWidth = 3.8 * sc; g.lineJoin = "round"; g.beginPath(); tr.line.forEach((p, i) => (i ? g.lineTo(px(p[1]), py(p[0])) : g.moveTo(px(p[1]), py(p[0])))); g.closePath(); g.stroke(); }
  for (const c of tr.cones) { g.fillStyle = "#" + CONE_COLOURS[c.kind].toString(16).padStart(6, "0"); g.beginPath(); g.arc(px(c.z), py(c.x), c.kind === "big" ? 4 : 2.6, 0, 7); g.fill(); }
}
function renderMenu() {
  $("#events").innerHTML = EVENTS.map((id) => { const t = makeTrack(id), b = S.best[id];
    return '<button class="ev' + (S.event === id ? " on" : "") + '" data-ev="' + id + '"><canvas></canvas><b>' + t.name + "</b><span>" + t.blurb + "</span><i>Best " + (b ? "<em>" + fmt(b.time) + "</em>  " + esc(b.car) : "none yet") + "</i></button>"; }).join("");
  document.querySelectorAll(".ev").forEach((el) => { drawPreview(el.querySelector("canvas"), el.dataset.ev); el.onclick = () => { S.event = el.dataset.ev; S.track = makeTrack(S.event); buildWorld(S.track); renderMenu(); }; });
  const have = S.teamInfo.available;
  if (!have && S.carKind === "team") S.carKind = "builtin";
  $("#cars").innerHTML = '<button data-car="builtin" class="' + (S.carKind === "builtin" ? "on" : "") + '">Built in car</button><button data-car="team" class="' + (S.carKind === "team" ? "on" : "") + '"' + (have ? "" : " disabled") + ">Team car</button>";
  $("#carNote").textContent = have ? "The team car is the one Pose Assistant last sent over (" + (S.teamInfo.bytes / 1048576).toFixed(1) + " MB)." : "No team car yet. In Pose Assistant, capture the geometry and press Send to Driver View.";
  document.querySelectorAll("#cars button").forEach((b) => { b.onclick = () => { S.carKind = b.dataset.car; renderMenu(); }; });
  document.querySelectorAll("#cams button").forEach((b) => { b.className = b.dataset.cam === S.cam ? "on" : ""; b.onclick = () => { S.cam = b.dataset.cam; renderMenu(); }; });
}
let first = true;
async function refresh() {
  try {
    const st = await api("/api/state");
    S.best = st.best; S.teamInfo = st.car; $("#ver").textContent = "Driver View " + st.version; $("#rmSelf").hidden = !st.installed;
    if (first) { first = false; const o = st.options || {}; if (EVENTS.includes(o.event)) S.event = o.event; if (o.camera === "cockpit") S.cam = "cockpit"; if (o.car === "team" && st.car.available) S.carKind = "team"; if (o.sound === false) S.sound = false; S.track = makeTrack(S.event); buildWorld(S.track); }
  } catch (_) { /* keep what is on screen */ }
  renderMenu();
}
$("#clearTimes").onclick = async () => { await api("/api/times/clear", {}); toast("Best times cleared."); refresh(); };

// updates and uninstall, the same way as the other programs
async function checkUpdates(manual) {
  let info; try { info = await api("/api/update/check", { force: !!manual }); } catch (e) { if (manual) toast("Could not check for updates."); return; }
  if (!info.available) { if (manual) toast(info.ok ? "Driver View is up to date (" + info.current + ")." : (info.error || "Could not check for updates.")); return; }
  const bar = $("#updateBar"); bar.hidden = false;
  bar.innerHTML = '<div class="ut">Driver View ' + esc(info.latest) + ' is ready</div><div class="us">You have ' + esc(info.current) + '. Your best times stay.</div><div class="ub"><button class="primary" id="updNow">Update now</button><button id="updLater">Later</button></div>';
  $("#updLater").onclick = () => { bar.hidden = true; };
  $("#updNow").onclick = async () => {
    bar.innerHTML = '<div class="ut">Downloading update</div><div class="us" id="updProg">Starting</div>';
    await api("/api/update/install", {});
    const timer = setInterval(async () => {
      let st; try { st = await api("/api/update/status"); } catch (_) { return; }
      const p = $("#updProg"); if (!p) return;
      if (st.state === "downloading") p.textContent = st.total ? Math.round(100 * st.done / st.total) + "%" : "";
      else if (st.state === "installing") p.textContent = "Installing. Driver View will close and open again by itself.";
      else if (st.state === "error") { clearInterval(timer); bar.innerHTML = '<div class="ut">Update failed</div><div class="us">' + esc(st.error) + '</div><div class="ub"><button id="updClose">Close</button></div>'; $("#updClose").onclick = () => { bar.hidden = true; }; }
    }, 600);
  };
}
$("#checkUpd").onclick = () => checkUpdates(true);
$("#rmSelf").onclick = () => {
  $("#askTitle").textContent = "Uninstall Driver View?";
  $("#askBody").textContent = "This removes the game and its best times. Your shared workspace folder and the team car file are not touched. This cannot be undone.";
  $("#ask").hidden = false;
  $("#askNo").onclick = () => { $("#ask").hidden = true; };
  $("#askYes").onclick = async () => {
    $("#ask").hidden = true;
    let r; try { r = await api("/api/uninstall", {}); } catch (e) { r = { ok: false, error: String(e.message || e) }; }
    if (!r.ok) { toast(r.error || "Could not uninstall."); return; }
    document.body.innerHTML = '<div class="screen"><div class="small-box"><h1>Removing Driver View</h1><div class="note">This window closes by itself in a moment.</div></div></div>';
    setTimeout(() => { try { window.close(); } catch (_) { /* the cleanup closes it */ } }, 1200);
  };
};

// ------------------------------------------------------------------ loop
const STEP = 1 / 120;
let last = performance.now(), acc = 0, hudAt = 0;
function resize() { const w = window.innerWidth, h = window.innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
window.addEventListener("resize", resize); resize();
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  const inp = S.mode === "drive" ? readInput() : { throttle: 0, brake: 0, steer: 0 };
  if (S.mode === "drive") {
    acc += dt;
    while (acc >= STEP) {
      acc -= STEP; S.clock += STEP;
      S.car.step(STEP, inp);
      for (const c of S.cones) if (!c.hit && S.car.touches(c.x, c.z, c.r)) { knock(c, S.car); if (S.timing.running) handle(S.timing.cone()); }
      for (const ev of S.timing.update(S.car, S.clock)) handle(ev);
    }
    const b = S.track.bounds, car = S.car;
    if (car.x < b.minX - 70 || car.x > b.maxX + 70 || car.z < b.minZ - 70 || car.z > b.maxZ + 70) message("Press R to go back to the start", "", "", true);
  } else if (S.mode === "done") { S.car.step(STEP * Math.round(dt / STEP || 1), { throttle: 0, brake: 0.5, steer: 0 }); }
  if (S.mode !== "paused") moveCones(dt);
  if (S.mode === "menu" && S.model) { S.car.reset(S.track.start); placeModel(1); S.model.setCockpit(false); }
  if (S.mode !== "menu") { placeModel(dt); if (now - hudAt > 50) { hudAt = now; drawHud(); } }
  updateAudio(inp);
  placeCamera(dt, false);
  renderer.render(scene, camera);
}
setInterval(() => api("/api/ping").catch(() => {}), 3000); api("/api/ping").catch(() => {});
S.track = makeTrack(S.event); buildWorld(S.track);
refresh().then(async () => { await loadModel(); S.car.reset(S.track.start); requestAnimationFrame(frame); setTimeout(() => checkUpdates(false), 3000); });
window.__game = { S, drive, restart };      // for the automated screen test
