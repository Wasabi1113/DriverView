// The cars: a simple open wheel car that ships with the game, and the team
// car handed over by Pose Assistant as a car_mesh.bin file.
// Car frame, the same for both: Y up from the ground, +Z towards the nose,
// origin on the ground under the middle of the car, metres.
import { CAR } from "./sim.js";

function wheelSet(THREE, parent, spots, radius, make) {
  const wheels = [];
  for (const s of spots) {
    const steer = new THREE.Group(), spin = new THREE.Group();
    steer.position.set(s.x, s.y === undefined ? radius : s.y, s.z); steer.add(spin); parent.add(steer);
    make(spin, s);
    wheels.push({ steer, spin, front: s.z > 0 });
  }
  return wheels;
}
function disposer(group) { return () => group.traverse((n) => { if (n.geometry) n.geometry.dispose(); if (n.material) n.material.dispose(); }); }

export function builtinCar(THREE) {
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.45, metalness: 0.25 }, o));
  const blue = mat(0x0a78d6), navy = mat(0x0d1f3d), white = mat(0xeef3f8), black = mat(0x15181c, { roughness: 0.8, metalness: 0 }), steel = mat(0xaab4c0, { metalness: 0.8, roughness: 0.35 });
  const add = (geo, m, x, y, z, parent = body) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  // tub, nose, engine cover
  add(box(0.56, 0.36, 1.5), blue, 0, 0.3, 0.05);
  const nose = new THREE.CylinderGeometry(0.07, 0.3, 0.75, 4, 1); nose.rotateY(Math.PI / 4); nose.rotateX(Math.PI / 2); nose.scale(0.93, 0.6, 1);
  add(nose, white, 0, 0.3, 1.17);
  add(box(0.5, 0.3, 0.62), navy, 0, 0.36, -0.98);
  add(box(0.34, 0.12, 0.7), black, 0, 0.47, -0.02);                                   // cockpit opening
  for (const s of [-1, 1]) add(box(0.26, 0.26, 0.85), white, s * 0.42, 0.25, -0.3);  // sidepods
  // main hoop and front hoop
  const hoop = new THREE.TorusGeometry(0.27, 0.022, 8, 20, Math.PI); add(hoop, steel, 0, 0.72, -0.52);
  for (const s of [-1, 1]) { add(new THREE.CylinderGeometry(0.022, 0.022, 0.44, 8), steel, s * 0.27, 0.5, -0.52); const br = add(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 8), steel, s * 0.22, 0.6, -0.82); br.rotation.x = -0.75; }
  add(new THREE.TorusGeometry(0.2, 0.018, 8, 16, Math.PI), steel, 0, 0.43, 0.42);
  const helmet = add(new THREE.SphereGeometry(0.15, 18, 14), mat(0xf6c21a, { roughness: 0.3 }), 0, 0.78, -0.32);
  const visor = add(box(0.22, 0.06, 0.1), black, 0, 0.79, -0.2);
  const wheelRim = add(new THREE.TorusGeometry(0.12, 0.015, 8, 18), black, 0, 0.56, 0.2); wheelRim.rotation.x = 0.35;
  // wings
  const plate = (x, y, z, h, d) => add(box(0.02, h, d), navy, x, y, z);
  add(box(1.36, 0.035, 0.36), white, 0, 0.1, 1.42); const f2 = add(box(1.3, 0.03, 0.2), blue, 0, 0.2, 1.3); f2.rotation.x = -0.35;
  for (const s of [-1, 1]) plate(s * 0.69, 0.17, 1.38, 0.24, 0.5);
  const r1 = add(box(0.92, 0.04, 0.42), white, 0, 0.98, -1.3); r1.rotation.x = -0.16;
  const r2 = add(box(0.92, 0.03, 0.24), blue, 0, 1.12, -1.5); r2.rotation.x = -0.55;
  for (const s of [-1, 1]) { plate(s * 0.47, 0.98, -1.36, 0.5, 0.66); const st = add(new THREE.CylinderGeometry(0.015, 0.015, 0.6, 6), steel, s * 0.2, 0.7, -1.2); st.rotation.x = 0.2; }
  // wheels and wishbones
  const r = 0.23, half = CAR.track / 2 + 0.08, wb = CAR.wheelbase / 2;
  const tyre = new THREE.CylinderGeometry(r, r, 0.2, 26); tyre.rotateZ(Math.PI / 2);
  const rim = new THREE.CylinderGeometry(0.13, 0.13, 0.205, 6); rim.rotateZ(Math.PI / 2);
  const wheels = wheelSet(THREE, group, [{ x: half, z: wb }, { x: -half, z: wb }, { x: half, z: -wb }, { x: -half, z: -wb }], r, (spin) => {
    const t = new THREE.Mesh(tyre, black); t.castShadow = true; spin.add(t); spin.add(new THREE.Mesh(rim, steel));
  });
  for (const sx of [-1, 1]) for (const z of [wb, -wb]) for (const dz of [-0.16, 0.16]) for (const y of [0.16, 0.34]) {
    const a = new THREE.Vector3(sx * 0.26, y + 0.04, z + dz * 1.3), b = new THREE.Vector3(sx * (half - 0.1), y, z);
    const arm = add(new THREE.CylinderGeometry(0.011, 0.011, a.distanceTo(b), 6), steel, 0, 0, 0);
    arm.position.copy(a).add(b).multiplyScalar(0.5); arm.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  }
  return { group, body, wheels, team: false, eye: { x: 0, y: 0.86, z: -0.28 }, setCockpit(on) { helmet.visible = visor.visible = !on; }, dispose: disposer(group) };
}

// car_mesh.bin: "OCAR", version (u32), header length (u32), header JSON,
// padding to 4 bytes, then for every part its positions (float32 xyz) and
// its triangle indices (uint32). Written by Pose Assistant.
export function readCarFile(buffer) {
  const dv = new DataView(buffer);
  if (buffer.byteLength < 16 || String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== "OCAR") throw new Error("That is not a car file.");
  if (dv.getUint32(4, true) !== 1) throw new Error("The car file is from a newer Pose Assistant. Update Driver View.");
  const hl = dv.getUint32(8, true);
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, hl)));
  let at = 12 + hl; at += (4 - at % 4) % 4;
  const parts = [];
  for (const p of header.parts) {
    const pos = new Float32Array(buffer, at, p.vcount * 3); at += p.vcount * 12;
    const idx = new Uint32Array(buffer, at, p.icount); at += p.icount * 4;
    if (at > buffer.byteLength) throw new Error("The car file is cut short. Send it again from Pose Assistant.");
    parts.push(Object.assign({}, p, { positions: pos, index: idx }));
  }
  return { header, parts };
}

export function teamCar(THREE, data) {
  const group = new THREE.Group(), body = new THREE.Group(); group.add(body);
  const corners = {};
  for (const p of data.parts) if (p.wheel && p.centre) { const k = (p.centre[0] > 0 ? "L" : "R") + (p.centre[2] > 0 ? "F" : "B"); (corners[k] = corners[k] || []).push(p); }
  const full = ["LF", "RF", "LB", "RB"].every((k) => corners[k]);
  const mesh = (p, shift) => {
    const geo = new THREE.BufferGeometry();
    const pos = shift ? Float32Array.from(p.positions, (v, i) => v - shift[i % 3]) : p.positions;
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(p.index, 1)); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: p.colour || "#b4bfcc", roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide }));
    m.castShadow = true; return m;
  };
  let wheels = [];
  if (full) {
    const spots = Object.keys(corners).map((k) => {
      const c = [0, 0, 0]; for (const p of corners[k]) for (let i = 0; i < 3; i++) c[i] += p.centre[i] / corners[k].length;
      return { x: c[0], y: c[1], z: c[2], parts: corners[k], c };
    });
    wheels = wheelSet(THREE, group, spots, 0, (spin, s) => { for (const p of s.parts) spin.add(mesh(p, s.c)); });
  }
  for (const p of data.parts) if (!(full && p.wheel && p.centre)) body.add(mesh(p));
  const h = data.header;
  return { group, body, wheels, team: true, eye: { x: 0, y: (h.eye && h.eye[1]) || 0.8, z: (h.eye && h.eye[2]) || -0.2 }, setCockpit() {}, dispose: disposer(group) };
}
