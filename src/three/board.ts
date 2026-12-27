import {
  BackSide, BoxGeometry, type BufferGeometry, CanvasTexture, CylinderGeometry, DoubleSide, ExtrudeGeometry, FrontSide, Group, InstancedMesh, type Material, Matrix4, Mesh,
  MeshPhysicalMaterial, MeshStandardMaterial, Path, PlaneGeometry, Quaternion, RingGeometry, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, type Texture, Vector3,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { defOf } from '@/model/catalog';
import { SPOKE_R } from '@/model/fill';
import { footprintOf, padsOf, type PadSpot, pegHoles } from '@/model/footprint';
import { localBox, type Point } from '@/model/geometry';
import { edgeLine, footprintBox, HOLE, type Layer, mountingHoles, offBoard, PAD_R, type Pcb, placedParts, readBoard, silkscreen, trackR, VIA_R } from '@/model/pcb';
import { LIFT, liftsOf as stackLifts, raised, SIDES, tallOf, TOP } from '@/model/stack';
import { type Circuit, MM, type Part } from '@/model/types';
import { artTexture } from './art';

/** Everything here is in millimetres, with the middle of the board's top face at the origin and y pointing up. */
const THICK = 1.6;
const MASK = '#23272f', TRACE = '#414957', GOLD = '#e0a83e', SILVER = '#c9ccd1', BLACK = '#141518';

const materials = new Map<string, MeshStandardMaterial>();
/** Kept for good: every board uses the same few. */
function look(color: string, metalness = 0, roughness = 0.6): MeshStandardMaterial {
  const key = `${color}${metalness}${roughness}`;
  if (!materials.has(key)) materials.set(key, new MeshStandardMaterial({ color, metalness, roughness }));
  return materials.get(key)!;
}
const gold = () => look(GOLD, 1, 0.3), silver = () => look(SILVER, 1, 0.32), plastic = (color = BLACK) => look(color, 0, 0.5);

export type Built = { group: Group; parts: Group; size: { w: number; h: number; tall: number; /** How far it goes below the origin. */ deep?: number }; /** What lifts off to show the inside. */ lid?: Group; dispose: () => void };

export async function buildBoard(pcb: Pcb, circuit: Circuit): Promise<Built> {
  const o = pcb.outline, w = o.w / MM, h = o.h / MM;
  const place = (p: Point) => ({ x: (p.x - o.x) / MM - w / 2, z: (p.y - o.y) / MM - h / 2 });
  const placed = placedParts(pcb, circuit);
  const pads = placed.flatMap((part) => padsOf(part).map((pad) => ({ part, pad })));
  const pins = pads.filter((p) => !footprintOf(p.part)).map(({ part, pad }) => ({ part, at: place(pad) }));

  // The board itself: its edge, with every hole drilled through.
  const flat = (p: Point): [number, number] => { const q = place(p); return [q.x, -q.z]; };
  const shape = new Shape();
  edgeLine(o).forEach((p, i) => (i ? shape.lineTo(...flat(p)) : shape.moveTo(...flat(p))));
  const drill = (x: number, z: number, r: number, steps: number) => {
    const path = new Path();
    for (let i = 0; i <= steps; i++) { const a = (-i / steps) * Math.PI * 2, at = [x + r * Math.cos(a), -z + r * Math.sin(a)] as const; if (i) path.lineTo(...at); else path.moveTo(...at); }
    shape.holes.push(path);
  };
  pins.forEach(({ at }) => drill(at.x, at.z, 0.5, 14));
  // A chip's own holes. A slot is cut as a row of them would be: the drill can't overlap itself here, so it's one long hole.
  for (const { part, pad } of pads) if (pad.hole && footprintOf(part)) {
    const { x, z } = place(pad), r = pad.hole.r / MM, dx = Math.abs(pad.hole.b.x - pad.hole.a.x) / MM / 2, dz = Math.abs(pad.hole.b.y - pad.hole.a.y) / MM / 2, path = new Path();
    for (let i = 0; i <= 16; i++) { const a = (-i / 16) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), at = [x + r * c + Math.sign(Math.round(c * 1e6)) * dx, -z + r * s + Math.sign(Math.round(s * 1e6)) * dz] as const; if (i) path.lineTo(...at); else path.moveTo(...at); }
    shape.holes.push(path);
  }
  placed.flatMap(pegHoles).forEach((p) => { const q = place(p); drill(q.x, q.z, p.r / MM, 14); });
  const screws = mountingHoles(pcb).map(place);
  screws.forEach((p) => drill(p.x, p.z, HOLE.r / MM, 32));

  const group = new Group(), parts = new Group();
  const own: { dispose: () => void }[] = [];
  const body = new Mesh(new ExtrudeGeometry(shape, { depth: THICK, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, -THICK, 0), look('#1a1d22', 0, 0.7));
  const face = new ShapeGeometry(shape), at = face.getAttribute('position'), uv = face.getAttribute('uv');
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) / w + 0.5, at.getY(i) / h + 0.5);
  face.rotateX(-Math.PI / 2);
  group.add(body, parts);
  for (const layer of ['top', 'bottom'] as const) {
    const map = printed(pcb, circuit, layer), material = new MeshPhysicalMaterial({ map, roughness: 0.7, specularIntensity: 0.3, clearcoat: 0.12, clearcoatRoughness: 0.35, side: layer === 'top' ? FrontSide : BackSide });
    const mesh = new Mesh(face, material);
    mesh.position.y = layer === 'top' ? 0.01 : -THICK - 0.01;
    group.add(mesh);
    own.push(map, material);
  }

  // Repeated bits are drawn in one go each.
  const many = (geometry: BufferGeometry, material: Material, spots: { x: number; y: number; z: number; flip?: boolean; tall?: number }[], into: Group) => {
    const mesh = new InstancedMesh(geometry, material, spots.length), m = new Matrix4(), q = new Quaternion(), side = new Vector3(1, 0, 0);
    spots.forEach((s, i) => mesh.setMatrixAt(i, m.compose(new Vector3(s.x, s.y, s.z), q.setFromAxisAngle(side, s.flip ? Math.PI : 0), new Vector3(1, s.tall ?? 1, 1))));
    into.add(mesh);
    own.push(mesh);
  };
  const both = (list: { x: number; z: number }[]) => list.flatMap((p) => [{ ...p, y: 0.03 }, { ...p, y: -THICK - 0.03, flip: true }]);
  const ring = (inner: number, outer: number) => new RingGeometry(inner, outer, 28).rotateX(-Math.PI / 2);
  many(ring(0.5, PAD_R / MM), gold(), both(pins.map((p) => p.at)), group);
  many(ring(0.16, VIA_R / MM - 0.08), gold(), both(pcb.vias.map(place)), group);
  many(ring(HOLE.r / MM, HOLE.r / MM + 1.1), gold(), both(screws), group);
  const legs = pins.map((p) => ({ ...p.at, y: 0 }));
  many(new BoxGeometry(0.6, 0.6, 0.6), silver(), legs.map((p) => ({ ...p, y: -0.2 })), parts);
  many(new SphereGeometry(0.78, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.1, 1).rotateX(Math.PI), silver(), legs.map((p) => ({ ...p, y: -THICK - 0.02 })), parts);
  const lifts = liftsOf(placed);
  const headers = pins.filter((p) => raised(p.part)).map((p) => ({ ...p.at, lift: lifts.get(p.part.id) ?? 0 }));
  many(new BoxGeometry(2.5, 1, 2.5), plastic(), headers.map((p) => ({ ...p, y: (LIFT + p.lift) / 2, tall: LIFT + p.lift })), parts);
  many(new BoxGeometry(0.64, 4.6, 0.64), gold(), headers.map((p) => ({ ...p, y: 2.6 + p.lift })), parts);

  const models = await Promise.all(placed.map(async (part) => {
    const g = new Group();
    await model(g, part);
    const spot = place(part);
    g.position.set(spot.x, lifts.get(part.id) ?? 0, spot.z);
    g.rotation.y = -part.rot * (Math.PI / 2);
    return g;
  }));
  if (models.length) parts.add(...models);
  group.traverse((node) => { if (node instanceof Mesh) { node.castShadow = true; node.receiveShadow = true; own.push(node.geometry); } });
  return { group, parts, size: { w, h, tall: Math.max(2, ...placed.map((p) => (lifts.get(p.id) ?? 0) + (raised(p) ? defOf(p.type).size.tall ?? 3 : tallOf(p, offBoard(p))))) }, dispose: () => own.forEach((x) => x.dispose()) };
}

/** What's printed and etched on one face, seen from above. */
function printed(pcb: Pcb, circuit: Circuit, layer: Layer): Texture {
  const o = pcb.outline, k = Math.min(4, 4096 / Math.max(o.w, o.h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(o.w * k);
  canvas.height = Math.round(o.h * k);
  const c = canvas.getContext('2d')!;
  c.fillStyle = MASK;
  c.fillRect(0, 0, canvas.width, canvas.height);
  c.setTransform(k, 0, 0, k, -o.x * k, -o.y * k);
  c.lineCap = c.lineJoin = 'round';
  const stroke = (paths: Point[][], width: number, color: string) => {
    c.strokeStyle = color;
    c.lineWidth = width;
    c.beginPath();
    for (const path of paths) path.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.stroke();
  };
  const fill = pcb.fill ? readBoard(pcb, circuit).fill : undefined;
  if (fill) {
    c.fillStyle = '#333a46';
    c.beginPath();
    for (const { points } of fill.loops[layer]) points.forEach((p, i) => (i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y)));
    c.fill('evenodd');
    stroke(fill.spokes.filter((s) => s.layer === layer).map((s) => [s.a, s.b]), SPOKE_R * 2, '#333a46');
  }
  const tracks = pcb.tracks.filter((t) => t.layer === layer);
  for (const [r, list] of Map.groupBy(tracks, trackR)) { stroke(list.map((t) => t.points), r * 2 + 1.2, '#14171c'); stroke(list.map((t) => t.points), r * 2, TRACE); }
  const pads: PadSpot[] = placedParts(pcb, circuit).filter(footprintOf).flatMap(padsOf);
  for (const p of pads) if (p.layer === 'both' || p.layer === layer) stroke([[p.a, { x: p.b.x + 0.001, y: p.b.y }]], p.r * 2, GOLD);
  if (layer === 'top') stroke(silkscreen(pcb, circuit), 0.17 * MM, '#f2f2ee');
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// ---------------------------------------------------------------- Parts

/** Modules laid over something else stand on taller headers, above it. */
export const liftsOf = (parts: Part[]) => stackLifts(parts, footprintBox, offBoard);
const LED: Record<string, string> = { red: '#d3121b', yellow: '#e59a00', green: '#0f9d3c', blue: '#1b5fe0', white: '#f4f6ff' };

/** One part by itself, its underside at 0 and its middle at the origin. */
export async function drawPart(part: Part): Promise<Group> {
  const g = new Group(), b = localBox(defOf(part.type));
  await model(g, { ...part, x: 0, y: 0, rot: 0 });
  if (!footprintOf(part)) for (const c of g.children) { c.position.x -= (b.x + b.w / 2) / MM; c.position.z -= (b.y + b.h / 2) / MM; if (raised(part)) c.position.y -= LIFT; }
  g.traverse((node) => { if (node instanceof Mesh) node.castShadow = node.receiveShadow = true; });
  return g;
}

async function model(g: Group, part: Part) {
  const def = defOf(part.type), b = localBox(def), u = (v: number) => v / MM;
  const [bx, bz, bw, bh] = [u(b.x), u(b.y), u(b.w), u(b.h)], cx = bx + bw / 2, cz = bz + bh / 2;
  const add = (geometry: BufferGeometry, material: Material, x: number, y: number, z: number) => { const m = new Mesh(geometry, material); m.position.set(x, y, z); g.add(m); return m; };
  /** A block standing at a height. x and z are its middle. */
  const block = (w: number, h: number, d: number, material: Material, x: number, y: number, z: number, r = 0.25) => add(new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1)), material, x, y + h / 2, z);
  const rod = (r: number, h: number, material: Material, x: number, y: number, z: number) => add(new CylinderGeometry(r, r, h, 40), material, x, y + h / 2, z);
  const picture = await artTexture(part.type, part.options);
  /** Lays a piece of the part's drawing on top of something. Corners in mm, as on the drawing. */
  const print = (x: number, z: number, w: number, d: number, y: number, extra: Partial<{ roughness: number; emissive: boolean }> = {}) => {
    const plane = new PlaneGeometry(w, d), uv = plane.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (x - bx + uv.getX(i) * w) / bw, 1 - (z - bz + (1 - uv.getY(i)) * d) / bh);
    const key = `${picture.uuid}${extra.emissive}`;
    if (!materials.has(key)) materials.set(key, new MeshStandardMaterial({ map: picture, roughness: extra.roughness ?? 0.55, alphaTest: 0.5, ...(extra.emissive && { emissive: '#ffffff', emissiveMap: picture, emissiveIntensity: 0.9 }) }));
    return add(plane.rotateX(-Math.PI / 2), materials.get(key)!, x + w / 2, y, z + d / 2);
  };
  const label = (text: string, long: number, x: number, y: number, z: number, color: string, upright = false) => {
    const key = `label${text}${color}`;
    if (!materials.has(key)) {
      const canvas = document.createElement('canvas'), c = canvas.getContext('2d')!;
      canvas.width = 512; canvas.height = 128;
      c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = '600 80px "Helvetica Neue", Arial, sans-serif';
      c.fillText(text, 256, 64, 500);
      const map = new CanvasTexture(canvas);
      map.colorSpace = SRGBColorSpace; map.anisotropy = 8;
      materials.set(key, new MeshStandardMaterial({ map, transparent: true, alphaTest: 0.3, roughness: 0.6 }));
    }
    const plane = new PlaneGeometry(long, long / 4).rotateX(-Math.PI / 2);
    add(upright ? plane.rotateY(Math.PI / 2) : plane, materials.get(key)!, x, y, z);
  };
  const chip = (x: number, z: number, w: number, d: number, h = 1) => { block(w, h, d, plastic(), x + w / 2, TOP, z + d / 2, 0.12); print(x, z, w, d, TOP + h + 0.01); };

  if (def.screen) { // A round screen: glass on top, the board under it, and between them what holds the two together.
    rod(23, 1.6, look(def.color!, 0, 0.6), cx, LIFT, cz);
    rod(20.5, 4.3, plastic('#2b2d32'), cx, TOP, cz);
    rod(bw / 2, 1.1, plastic('#0c0d10'), cx, TOP + 4.3, cz);
    print(bx, bz, bw, bh, TOP + 5.42, { roughness: 0.12, emissive: true });
    return;
  }
  const fp = footprintOf(part);
  if (fp) {
    const { x, y, w, h } = fp.body, mx = x + w / 2, mz = y + h / 2, ends = def.pins.length === 2;
    const color = part.type === 'led' ? (LED[part.options?.color ?? 'red'] ?? LED.red!) : part.type === 'resistor' ? '#191a1d' : part.type === 'capacitor' ? '#b08d62' : def.color ?? BLACK;
    if (ends && w <= 3) { for (const s of [-1, 1]) block(w * 0.22, fp.tall, h, silver(), mx + s * w * 0.39, 0, mz, 0.05); block(w * 0.58, fp.tall * 0.96, h * 0.96, plastic(color), mx, 0, mz, 0.05); return; }
    for (const p of padsOf({ ...part, x: 0, y: 0, rot: 0 })) if (!p.hole) block(Math.max(0.3, (Math.abs(p.b.x - p.a.x) + p.r * 1.4) / MM), 0.18, Math.max(0.3, (Math.abs(p.b.y - p.a.y) + p.r * 1.4) / MM), silver(), p.x / MM, 0, p.y / MM, 0.05);
    const shape3d = def.look ?? (part.type === 'button' ? 'button' : undefined), can = shape3d === 'can';
    if (can) { // A module: a small board, with a metal lid over all but its antenna.
      const top = fp.keep ? fp.keep.y + fp.keep.h : y;
      block(w, 0.8, h, plastic('#1b1d22'), mx, 0.05, mz, 0.1);
      block(w - 1.4, fp.tall - 0.8, y + h - top - 1.2, silver(), mx, 0.85, (top + y + h) / 2, 0.3);
      if (fp.keep) for (let i = 0; i < 4; i++) block(0.5, 0.04, fp.keep.h - 2, gold(), mx - w * 0.3 + i * w * 0.2, 0.85, fp.keep.y + fp.keep.h / 2, 0.02);
      return void label(def.name, w - 4, mx, fp.tall + 0.07, (top + y + h) / 2, '#4a4d55');
    }
    block(w, fp.tall, h, shape3d === 'metal' ? silver() : plastic(color), mx, 0.05, mz, shape3d === 'metal' ? 1.2 : 0.12);
    if (shape3d === 'button') rod(Math.min(w, h) * 0.3, fp.tall + 0.7, plastic('#d9dbe0'), mx, 0, mz);
    if (!shape3d) label(def.name.split(' ')[0]!, Math.max(w, h) * 0.8, mx, fp.tall + 0.07, mz, '#a9acb4', h > w);
    return;
  }
  if (raised(part)) {
    const base = look(SIDES[part.type] ?? def.color!, 0, 0.6);
    if (def.round && def.blocks?.[0]?.round) rod(bw / 2, 1.6, base, cx, LIFT, cz); else block(bw, 1.6, bh, base, cx, LIFT, cz, 0.5);
    print(bx, bz, bw, bh, TOP + 0.01);
  }
  const off = offBoard(part);
  for (const o of off ? [] : def.blocks ?? []) {
    const x = bx + o.x, z = bz + o.y, mx = x + o.w / 2, mz = z + o.h / 2;
    const skin = o.color ? plastic(o.color) : { metal: silver(), chip: plastic(), button: silver(), light: plastic('#f4f4f5'), antenna: plastic('#c8553d') }[o.look];
    if (o.round) rod(o.w / 2, o.tall, skin, mx, TOP, mz); else block(o.w, o.tall, o.h, skin, mx, TOP, mz, o.label ? 0.15 : o.h > 7 ? 0.8 : 0.2);
    // Its top looks as it's drawn. What hangs over the edge isn't on the drawing.
    const left = Math.max(x, bx), top = Math.max(z, bz), right = Math.min(x + o.w, bx + bw), low = Math.min(z + o.h, bz + bh);
    if (o.look !== 'button' && right > left && low > top) print(left, top, right - left, low - top, TOP + o.tall + 0.01);
    if (o.look === 'button') rod(Math.min(o.w, o.h) * 0.3, o.tall + 0.5, plastic(), mx, TOP, mz);
  }
  if (def.blocks && !off) return;
  switch (off ? 'cable' : part.type) {
    case 'esp32-devkit':
      block(16, 3.1, 18, silver(), cx, TOP, bz + 15.5, 0.4);
      block(8, 3, 6, silver(), cx, TOP, bz + bh - 2.4, 0.8);
      chip(cx - u(18), bz + 30, u(36), u(36));
      for (const s of [-1, 1]) { block(u(18), 1.4, u(14), silver(), cx + s * 7, TOP, bz + 44 + u(7), 0.2); rod(u(4), 2, plastic(), cx + s * 7, TOP, bz + 44 + u(7)); }
      for (let i = 0; i < 5; i++) block(1.6, 0.6, 0.8, look('#8a6242'), cx + 4 + (i % 2) * 2.6, TOP, bz + 31 + i * 1.7, 0.1);
      break;
    case 'pico': case 'pico-w':
      if (part.type === 'pico-w') { block(10, 2.2, 10, silver(), cx, TOP, cz + 11, 0.3); print(cx - 5, cz + 6, 10, 10, TOP + 2.21); }
      block(8, 2.7, 5.6, silver(), cx, TOP, bz + 1.5, 0.8);
      chip(cx - 3.5, cz - 3.5, 7, 7, 0.9);
      block(4, 1.6, 3.4, plastic('#f4f4f5'), cx, TOP, bz + 11.7, 0.3);
      break;
    case 'arduino-uno':
      block(16, 10.8, 12, silver(), bx + 2, TOP, bz + 15.5, 0.5);
      block(13.5, 11, 9, plastic(), bx + 4.95, TOP, bz + 45.5, 0.6);
      chip(bx + 29, bz + 32, 35, 7, 3.6);
      block(6, 1.6, 5, silver(), bx + 8, TOP, bz + 4.9, 0.2);
      rod(1.6, 2.6, plastic('#d13b3b'), bx + 8, TOP, bz + 4.9);
      for (const p of def.pins) block(2.54, 8.5, 2.5, plastic(), u(p.x * 20), TOP, u(p.y * 20), 0.05);
      break;
    case 'bme280': block(2.5, 0.95, 2.5, silver(), cx + u(4) + 1.25, TOP, bz + u(9) + 1.25, 0.15); break;
    case 'mpu6050': chip(cx - 2, bz + 4, 4, 4, 0.9); break;
    case 'oled': {
      const [x, z, w, d] = [bx + u(3), bz + 6.2, bw - u(6), 16];
      block(w, 1.4, d, plastic('#0c0d10'), x + w / 2, TOP, z + d / 2, 0.15);
      print(x, z, w, d, TOP + 1.42, { roughness: 0.15, emissive: true });
      break;
    }
    case 'hc-sr04':
      for (const s of [-1, 1]) {
        const x = cx + s * 13;
        rod(8, 12, silver(), x, TOP, cz);
        add(new RingGeometry(6.6, 7.9, 40).rotateX(-Math.PI / 2), silver(), x, TOP + 12.02, cz);
        add(new CylinderGeometry(6.6, 6.6, 0.1, 40), plastic('#2b2d32'), x, TOP + 12.03, cz);
        for (const r of [1.6, 3.2, 4.8]) add(new RingGeometry(r, r + 0.35, 32).rotateX(-Math.PI / 2), look('#7b7e86', 0.8, 0.4), x, TOP + 12.1, cz);
      }
      break;
    case 'pir': {
      block(19.4, 3, 19.4, plastic('#eef0f2'), cx, TOP, cz - 1.8, 0.6);
      const dome = add(new SphereGeometry(9.2, 20, 9, 0, Math.PI * 2, 0, Math.PI / 2), domeLook(), cx, TOP + 3, cz - 1.8);
      dome.scale.y = 1.05;
      break;
    }
    case 'dht22': {
      block(bw, 7.7, bh, plastic('#eceef1'), cx, 0.8, cz, 0.7);
      print(bx + 0.5, bz + 0.5, bw - 1, bh - 1, 8.52);
      for (const p of def.pins) { block(0.6, 3, 0.4, silver(), u(p.x * 20), 0, 0, 0.05); block(0.6, 0.4, Math.abs(bz + bh), silver(), u(p.x * 20), 2.8, (bz + bh) / 2, 0.05); }
      break;
    }
    case 'led': {
      const glass = ledLook(LED[part.options?.color ?? 'red'] ?? LED.red!), x = 1.27;
      for (const p of def.pins) block(0.5, 2.4, 0.5, silver(), u(p.x * 20), 0, 0, 0.05);
      rod(2.9, 1, glass, x, 2, 0);
      rod(2.5, 4.2, glass, x, 3, 0);
      add(new SphereGeometry(2.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2), glass, x, 7.2, 0);
      break;
    }
    case 'resistor': {
      const ohms = part.options?.ohms ?? '220', BANDS = ['#1d1e22', '#7a4a24', '#d13b3b', '#ee7d27', '#e9c22e', '#3f9a56', '#3a6fd0', '#8453b8', '#8b8d92', '#f5f5f5'];
      const tube = (r: number, length: number, material: Material, x: number) => add(new CylinderGeometry(r, r, length, 28).rotateZ(Math.PI / 2), material, x, 1.45, 0);
      const mid = 5.08, beige = plastic('#e3c795');
      tube(0.28, 10.16, silver(), mid);
      for (const x of [0, 10.16]) block(0.56, 1.7, 0.56, silver(), x, 0, 0, 0.2);
      tube(1.05, 5, beige, mid);
      for (const s of [-1, 1]) add(new SphereGeometry(1.25, 24, 14), beige, mid + s * 2.1, 1.45, 0);
      [BANDS[Number(ohms[0])]!, BANDS[Number(ohms[1])]!, BANDS[ohms.length - 2]!].forEach((c, i) => tube(1.09, 0.5, plastic(c), mid - 1 + i * 0.85));
      tube(1.27, 0.45, gold(), mid + 2.1);
      break;
    }
    case 'capacitor':
      for (const x of [0, 2.54]) block(0.5, 1.6, 0.5, silver(), x, 0, 0, 0.05);
      if ((part.options?.farads ?? '100n') === '100n') { const disc = add(new SphereGeometry(2.6, 28, 18), plastic('#d9903b'), 1.27, 3.7, 0); disc.scale.set(1, 1, 0.5); } else {
        rod(2.5, 0.8, plastic('#1b2440'), 1.27, 1, 0);
        rod(2.4, 6, plastic('#2b3a63'), 1.27, 1.6, 0);
        rod(2.1, 0.1, silver(), 1.27, 7.6, 0);
      }
      break;
    case 'button':
      block(6, 3.4, 6, plastic('#26272c'), cx, 0.1, cz, 0.2);
      block(5.6, 0.3, 5.6, silver(), cx, 3.45, cz, 0.1);
      rod(1.75, 1.5, plastic('#101114'), cx, 3.7, cz);
      for (const p of def.pins) block(1.2, 0.3, 0.7, silver(), u(p.x * 20) + (p.x ? -0.3 : 0.3), 0.9, u(p.y * 20), 0.05);
      break;
    case 'potentiometer':
      block(bw, 5, bh, plastic('#2d62b8'), cx, 0.8, cz, 0.4);
      rod(3.4, 1.4, silver(), cx, 5.8, cz);
      rod(3, 8, plastic('#e9ebee'), cx, 7.2, cz);
      block(0.6, 0.2, 3, plastic('#55575e'), cx, 15.2, cz - 1.2, 0.05);
      for (const p of def.pins) block(0.8, 2, 0.6, silver(), u(p.x * 20), 0, 0, 0.05);
      break;
    default: { // On a cable: a white connector takes its place.
      const xs = def.pins.map((p) => u(p.x * 20)), zs = def.pins.map((p) => u(p.y * 20));
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, z = (Math.min(...zs) + Math.max(...zs)) / 2;
      const w = Math.max(...xs) - Math.min(...xs) + 4.6, d = Math.max(...zs) - Math.min(...zs) + 4.6, white = plastic('#f1f2f3'), t = 0.8, tall = 6;
      block(w, 1.4, d, white, x, 0, z, 0.1);
      for (const s of [-1, 1]) { block(w, tall, t, white, x + 0, 0, z + s * (d / 2 - t / 2), 0.1); block(t, s > 0 ? tall : tall * 0.55, d, white, x + s * (w / 2 - t / 2), 0, z, 0.1); }
      xs.forEach((px, i) => block(0.64, 4.4, 0.64, gold(), px, 1, zs[i]!, 0.05));
    }
  }
}
function domeLook() {
  const key = 'dome';
  if (!materials.has(key)) materials.set(key, new MeshStandardMaterial({ color: '#f5f6f7', roughness: 0.4, flatShading: true, side: DoubleSide }));
  return materials.get(key)!;
}
function ledLook(color: string) {
  const key = `led${color}`;
  if (!materials.has(key)) materials.set(key, new MeshPhysicalMaterial({ color, roughness: 0.12, clearcoat: 1, transparent: true, opacity: 0.86, emissive: color, emissiveIntensity: 0.18 }));
  return materials.get(key)!;
}
