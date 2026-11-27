// Builds the walkable video store: room, rack lines, cases (one merged mesh + texture atlas per rack face).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  drawFront, drawDivider, drawRented, kanbanCanvas, aisleSignCanvas, statsBoardCanvas, lanternCanvas,
  norenCanvas, popAtlasCanvas, top4PanelCanvas, POP_VARIANTS, woodFill, getImage, requestImage, hash, PAPER, INK, RED, WOOD,
} from './covers.js';
import { groupFilms, stats } from './data.js';
import { bestImage, loadPoster } from './posters.js';

export const CASE_W = 0.15, CASE_H = 0.225, CASE_D = 0.03;
const SPACING = 0.168, COLS = 14, ROWS = 5, PER_FACE = COLS * ROWS;
const SHELF_GAP = 0.34, BOTTOM = 0.2, BOARD_T = 0.025, MARGIN = 0.05;
const FW = COLS * SPACING + MARGIN * 2; // face (unit) width
const RACK_H = BOTTOM + ROWS * SHELF_GAP + 0.08;
const HALF_DEPTH = 0.28; // centre divider → front of cases
const AISLE_W = 2.4, PITCH = AISLE_W + HALF_DEPTH * 2 + 0.04;
const Z0 = 1.8; // walkway behind racks
const FRONT_DEPTH = 7.5;
const WALL_H = 3.3;

const LO = { sw: 24, sh: 36 }, HI = { sw: 120, sh: 180 };
const stripH = (s) => s.sh / 9;
const HIGH_DIST = 7.5, MAX_HIGH = 10, REQUEST_DIST = 13;

// ---------- case geometry template ----------
const tpl = new THREE.BoxGeometry(CASE_W, CASE_H, CASE_D);
const TPL_POS = tpl.attributes.position.array, TPL_NRM = tpl.attributes.normal.array, TPL_UV = tpl.attributes.uv.array, TPL_IDX = tpl.index.array;

function slotLocal(slot) {
  const col = slot % COLS, row = Math.floor(slot / COLS);
  return new THREE.Vector3(
    -FW / 2 + MARGIN + SPACING * (col + 0.5),
    BOTTOM + (ROWS - 1 - row) * SHELF_GAP + BOARD_T + CASE_H / 2,
    -CASE_D / 2 - 0.005,
  );
}

function buildCaseGeometry(slots) {
  const used = [];
  slots.forEach((it, i) => { if (it) used.push(i); });
  const n = used.length;
  const pos = new Float32Array(n * 72), nrm = new Float32Array(n * 72), uv = new Float32Array(n * 48);
  const idx = new Uint32Array(n * 36);
  const H = ROWS + 1 / 9; // atlas height in slot units
  const stripV = (1 / 9) / H / 2;
  used.forEach((slot, b) => {
    const p = slotLocal(slot);
    const col = slot % COLS, row = Math.floor(slot / COLS);
    const u0 = col / COLS, u1 = (col + 1) / COLS;
    const vTop = 1 - row / H, vBot = 1 - (row + 1) / H;
    for (let v = 0; v < 24; v++) {
      pos[b * 72 + v * 3] = TPL_POS[v * 3] + p.x;
      pos[b * 72 + v * 3 + 1] = TPL_POS[v * 3 + 1] + p.y;
      pos[b * 72 + v * 3 + 2] = TPL_POS[v * 3 + 2] + p.z;
      nrm.set(TPL_NRM.subarray(v * 3, v * 3 + 3), b * 72 + v * 3);
      if (v >= 16 && v < 20) { // +z face = the cover
        uv[b * 48 + v * 2] = u0 + TPL_UV[v * 2] * (u1 - u0);
        uv[b * 48 + v * 2 + 1] = vBot + TPL_UV[v * 2 + 1] * (vTop - vBot);
      } else { uv[b * 48 + v * 2] = 0.5; uv[b * 48 + v * 2 + 1] = stripV; }
    }
    for (let k = 0; k < 36; k++) idx[b * 36 + k] = TPL_IDX[k] + b * 24;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return { geometry: g, boxToSlot: used };
}

// ---------- procedural surface textures ----------
function canvasTex(cv, repeat = true) {
  const t = new THREE.CanvasTexture(cv);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

function floorTexture() { // worn wooden planks
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 512;
  const ctx = cv.getContext('2d');
  const tones = ['#9b7048', '#a57a50', '#8f6640', '#a8804f', '#94693f'];
  const pw = 64;
  for (let i = 0; i < 8; i++) {
    const off = (i * 197) % 512;
    for (const y0 of [-off, 512 - off]) {
      woodFill(ctx, i * pw, y0, pw, 512, tones[(i * 3) % tones.length], i * 31 + 7);
      ctx.fillStyle = 'rgba(40,22,10,0.55)'; ctx.fillRect(i * pw, y0 + 511, pw, 2);
    }
    ctx.fillStyle = 'rgba(40,22,10,0.5)'; ctx.fillRect(i * pw, 0, 2, 512);
  }
  return canvasTex(cv);
}

function ceilingTexture() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 256;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#e7dcc4'; ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2500; i++) { ctx.fillStyle = `rgba(80,60,30,${Math.random() * 0.06})`; ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2); }
  ctx.strokeStyle = '#b9a988'; ctx.lineWidth = 4; ctx.strokeRect(0, 0, 256, 256);
  return canvasTex(cv);
}

function wallTexture() { // plaster above, wood wainscot below
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#e9dfc8'; ctx.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 3000; i++) { ctx.fillStyle = `rgba(90,70,40,${Math.random() * 0.05})`; ctx.fillRect(Math.random() * 256, Math.random() * 340, 3, 3); }
  woodFill(ctx, 0, 340, 256, 172, '#7a5232', 11);
  for (let x = 0; x < 256; x += 64) { ctx.fillStyle = 'rgba(30,15,5,0.35)'; ctx.fillRect(x, 340, 2, 172); }
  ctx.fillStyle = '#4a2f1b'; ctx.fillRect(0, 332, 256, 10);
  ctx.fillStyle = RED; ctx.fillRect(0, 300, 256, 6);
  const t = canvasTex(cv); t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

const hdr = (hex, k) => new THREE.Color(hex).multiplyScalar(k);

// ---------- the store ----------
export class Store {
  constructor(scene, data, mode) {
    this.scene = scene;
    this.data = data;
    this.mode = mode;
    this.root = new THREE.Group();
    scene.add(this.root);
    this.faces = [];
    this.colliders = [];
    this.animated = [];
    this.filmLocations = new Map();
    this.highPool = [];
    this.uploadsThisFrame = 0;
    this._lodTimer = 0;
    this.build();
  }

  build() {
    const groups = groupFilms(this.data.films, this.mode);
    // ---- lay out slots: each section starts on a fresh shelf row, led by a divider card
    const items = [];
    for (const g of groups) {
      const pad = (COLS - (items.length % COLS)) % COLS;
      for (let i = 0; i < pad; i++) items.push(null);
      items.push({ type: 'divider', label: g.label, count: g.films.length, group: g });
      for (const f of g.films) items.push({ type: 'film', film: f, group: g });
    }
    const F = Math.max(1, Math.ceil(items.length / PER_FACE));
    let U, R;
    if (F <= 16) { R = 1; U = Math.max(2, Math.min(4, Math.ceil(F / 4))); }
    else { U = 4; R = Math.ceil(F / (2 * U)) - 1; }
    this.U = U; this.R = R;
    const rackLen = U * FW;
    const zEnd = Z0 + rackLen;
    const zFront = zEnd + FRONT_DEPTH;

    // x layout (computed from 0 then centred)
    const leftFace = 0.34;
    const lineCx = (k) => leftFace + AISLE_W + HALF_DEPTH + 0.02 + k * PITCH;
    const rightFace = lineCx(R - 1) + HALF_DEPTH + AISLE_W;
    const width = rightFace + 0.34;
    const off = -width / 2;
    const xL = off, xR = off + width;
    this.bounds = { xL, xR, z0: 0, z1: zFront };

    // ---- rack faces in snake order
    const faceDefs = [];
    for (let a = 0; a <= R; a++) {
      const sideAx = a === 0 ? off + leftFace : off + lineCx(a - 1) + HALF_DEPTH;
      const sideBx = a === R ? off + rightFace : off + lineCx(a) - HALF_DEPTH;
      for (let u = 0; u < U; u++) faceDefs.push({ x: sideAx, z: zEnd - FW * (u + 0.5), rot: Math.PI / 2, aisle: a });
      for (let u = U - 1; u >= 0; u--) faceDefs.push({ x: sideBx, z: zEnd - FW * (u + 0.5), rot: -Math.PI / 2, aisle: a });
    }
    this.aisleCenters = [];
    for (let a = 0; a <= R; a++) {
      const ax = a === 0 ? off + leftFace : off + lineCx(a - 1) + HALF_DEPTH;
      this.aisleCenters.push(ax + AISLE_W / 2);
    }

    const aisleLabels = Array.from({ length: R + 1 }, () => []);
    faceDefs.forEach((def, fi) => {
      const slots = items.slice(fi * PER_FACE, (fi + 1) * PER_FACE);
      while (slots.length < PER_FACE) slots.push(null);
      for (const it of slots) {
        if (it?.type === 'divider') aisleLabels[def.aisle].push(it.label);
      }
      if (slots.some(Boolean)) {
        const face = this.makeFace(def, slots, fi);
        slots.forEach((it, si) => {
          if (it?.type === 'film' && it.group.key !== 'recent') {
            if (!this.filmLocations.has(it.film.id)) this.filmLocations.set(it.film.id, { face, slot: si });
          }
        });
      }
    });
    // an aisle that opens mid-section still gets that section's name on its sign
    for (let a = 1; a <= R; a++) {
      const firstIdx = faceDefs.findIndex((d) => d.aisle === a) * PER_FACE;
      const firstHere = items.slice(firstIdx, firstIdx + 2 * U * PER_FACE).find((it) => it);
      if (!firstHere || firstHere.type === 'divider') continue;
      const lab = firstHere.group.label;
      if (!aisleLabels[a].includes(lab)) aisleLabels[a].unshift(lab);
    }

    this.buildRacks(off, lineCx, leftFace, rightFace, zEnd);
    this.buildRoom(xL, xR, zEnd, zFront, width);
    this.buildSigns(aisleLabels, zEnd, xL, xR, zFront);
    this.buildPops();
    this.zEnd = zEnd; this.xL = xL;
    this.buildShowcase();
    this.spawn = { x: 0, z: zFront - 2.2, yaw: this.showcase ? 0.25 : 0 };
  }

  makeFace(def, slots, index) {
    const { geometry, boxToSlot } = buildCaseGeometry(slots);
    const lowCanvas = document.createElement('canvas');
    lowCanvas.width = COLS * LO.sw; lowCanvas.height = ROWS * LO.sh + stripH(LO);
    const tex = new THREE.CanvasTexture(lowCanvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshLambertMaterial({ map: tex });
    const mesh = new THREE.Mesh(geometry, mat);
    mesh.position.set(def.x, 0, def.z);
    mesh.rotation.y = def.rot;
    mesh.updateMatrixWorld();
    this.root.add(mesh);
    const face = {
      index, mesh, slots, boxToSlot, lowCanvas, lowTex: tex, highCanvas: null, highTex: null,
      lod: 'low', dirty: false, overrides: new Map(), requested: false, aisle: def.aisle,
      center: new THREE.Vector3(def.x, 1, def.z),
    };
    mesh.userData.face = face;
    this.drawAll(face, lowCanvas, LO);
    tex.needsUpdate = true;
    this.faces.push(face);
    return face;
  }

  drawAll(face, canvas, s) {
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#0c0b10';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    face.slots.forEach((it, i) => { if (it) this.drawSlot(face, i, ctx, s); });
  }

  drawSlot(face, i, ctx, s) {
    const it = face.slots[i];
    const x = (i % COLS) * s.sw, y = Math.floor(i / COLS) * s.sh;
    if (face.overrides.get(i) === 'rented') return drawRented(ctx, x, y, s.sw, s.sh);
    if (!it) return;
    if (it.type === 'divider') return drawDivider(ctx, x, y, s.sw, s.sh, it.label, it.count);
    drawFront(ctx, x, y, s.sw, s.sh, it.film, bestImage(it.film));
  }

  redrawSlot(face, i) {
    this.drawSlot(face, i, face.lowCanvas.getContext('2d'), LO);
    if (face.highCanvas) this.drawSlot(face, i, face.highCanvas.getContext('2d'), HI);
    face.dirty = true;
  }

  setOverride(face, slot, value) {
    if (face.isShowcase) { if (face.meshes[slot]) face.meshes[slot].visible = !value; return; }
    if (value) face.overrides.set(slot, value); else face.overrides.delete(slot);
    this.redrawSlot(face, slot);
  }

  // ---------- racks ----------
  buildRacks(off, lineCx, leftFace, rightFace, zEnd) {
    const body = [], lips = [];
    const box = (arr, w, h, d, x, y, z) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); arr.push(g); };
    // cx = rack spine (back), sides = directions (+1/-1 along x) that faces look
    const unitParts = (cx, cz, sides) => {
      const xs = [cx, ...sides.map((sd) => cx + sd * (HALF_DEPTH + 0.02))];
      const x0 = Math.min(...xs), x1 = Math.max(...xs), mx = (x0 + x1) / 2, dx = x1 - x0;
      box(body, dx, RACK_H, 0.035, mx, RACK_H / 2, cz - FW / 2);
      box(body, dx, RACK_H, 0.035, mx, RACK_H / 2, cz + FW / 2);
      box(body, dx, 0.03, FW + 0.035, mx, RACK_H, cz);
      box(body, 0.04, RACK_H, FW, cx, RACK_H / 2, cz);
      for (const sd of sides) {
        const fx = cx + sd * HALF_DEPTH;
        box(body, HALF_DEPTH, BOTTOM, FW, cx + sd * HALF_DEPTH / 2, BOTTOM / 2, cz);
        for (let r = 0; r < ROWS; r++) {
          const y = BOTTOM + r * SHELF_GAP;
          box(body, HALF_DEPTH + 0.02, BOARD_T, FW, cx + sd * (HALF_DEPTH + 0.02) / 2, y + BOARD_T / 2, cz);
          box(lips, 0.012, 0.05, FW, fx + sd * 0.026, y + 0.0, cz);
        }
      }
    };
    const U = this.U, R = this.R;
    const rackLen = U * FW;
    for (let u = 0; u < U; u++) {
      const cz = zEnd - FW * (u + 0.5);
      unitParts(off + leftFace - HALF_DEPTH, cz, [1]);
      unitParts(off + rightFace + HALF_DEPTH, cz, [-1]);
      for (let k = 0; k < R; k++) unitParts(off + lineCx(k), cz, [-1, 1]);
    }
    const woodCv = document.createElement('canvas'); woodCv.width = woodCv.height = 256;
    woodFill(woodCv.getContext('2d'), 0, 0, 256, 256, '#8a5d38', 21);
    const woodTex = canvasTex(woodCv);
    const bodyMat = new THREE.MeshLambertMaterial({ map: woodTex });
    const lipMat = new THREE.MeshLambertMaterial({ color: '#efe4cc' });
    const bm = new THREE.Mesh(mergeGeometries(body), bodyMat);
    const lm = new THREE.Mesh(mergeGeometries(lips), lipMat);
    this.root.add(bm, lm);
    body.forEach((g) => g.dispose()); lips.forEach((g) => g.dispose());
    // colliders
    const zA = zEnd - rackLen - 0.05, zB = zEnd + 0.05;
    this.colliders.push({ x0: off - 1, x1: off + leftFace + 0.05, z0: zA, z1: zB });
    this.colliders.push({ x0: off + rightFace - 0.05, x1: off + rightFace + 2, z0: zA, z1: zB });
    for (let k = 0; k < R; k++) this.colliders.push({ x0: off + lineCx(k) - HALF_DEPTH - 0.05, x1: off + lineCx(k) + HALF_DEPTH + 0.05, z0: zA, z1: zB });
    this.rackRects = this.colliders.slice();
  }

  // ---------- room ----------
  buildRoom(xL, xR, zEnd, zFront, width) {
    const depth = zFront;
    const cx = (xL + xR) / 2, cz = depth / 2;
    const ft = floorTexture(); ft.repeat.set(width / 3, depth / 3);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshLambertMaterial({ map: ft }));
    floor.rotation.x = -Math.PI / 2; floor.position.set(cx, 0, cz);
    const ct = ceilingTexture(); ct.repeat.set(width / 0.9, depth / 0.9);
    const ceil = new THREE.Mesh(new THREE.PlaneGeometry(width, depth), new THREE.MeshLambertMaterial({ map: ct }));
    ceil.rotation.x = Math.PI / 2; ceil.position.set(cx, WALL_H, cz);
    this.root.add(floor, ceil);
    // walls
    const wt = wallTexture();
    const wall = (w, x, z, ry) => {
      const t = wt.clone(); t.needsUpdate = true; t.repeat.set(w / 1.2, 1);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, WALL_H), new THREE.MeshLambertMaterial({ map: t }));
      m.position.set(x, WALL_H / 2, z); m.rotation.y = ry; this.root.add(m);
    };
    wall(width, cx, 0, 0);
    wall(width, cx, depth, Math.PI);
    wall(depth, xL, cz, Math.PI / 2);
    wall(depth, xR, cz, -Math.PI / 2);
    this.colliders.push({ x0: xL - 1, x1: xL + 0.25, z0: -1, z1: depth + 1 });
    this.colliders.push({ x0: xR - 0.25, x1: xR + 1, z0: -1, z1: depth + 1 });
    this.colliders.push({ x0: xL - 1, x1: xR + 1, z0: -1, z1: 0.25 });
    this.colliders.push({ x0: xL - 1, x1: xR + 1, z0: depth - 0.25, z1: depth + 1 });

    // dark wooden ceiling beams + warm lamp panels between them
    const beams = [];
    for (let z = 1.2; z < depth; z += 2.4) { const g = new THREE.BoxGeometry(width, 0.16, 0.14); g.translate(cx, WALL_H - 0.08, z); beams.push(g); }
    const beamMesh = new THREE.Mesh(mergeGeometries(beams), new THREE.MeshLambertMaterial({ color: '#4a2f1b' }));
    this.root.add(beamMesh); beams.forEach((g) => g.dispose());
    const lamps = [];
    for (let z = 2.4; z < depth - 0.6; z += 2.4) for (const x of this.aisleCenters) { const g = new THREE.PlaneGeometry(0.42, 1.1); g.rotateX(Math.PI / 2); g.translate(x, WALL_H - 0.012, z); lamps.push(g); }
    this.root.add(new THREE.Mesh(mergeGeometries(lamps), new THREE.MeshBasicMaterial({ color: hdr('#fff1d6', 0.98) })));
    lamps.forEach((g) => g.dispose());

    // counter (front right): wood with a paper-coloured top
    const counterX = xR - 2.2, counterZ = zFront - 3.6;
    const cvF = document.createElement('canvas'); cvF.width = 1024; cvF.height = 320;
    const fctx = cvF.getContext('2d');
    woodFill(fctx, 0, 0, 1024, 320, '#7a5232', 5);
    fctx.fillStyle = PAPER; fctx.fillRect(300, 70, 424, 180);
    fctx.fillStyle = INK; fctx.textAlign = 'center'; fctx.textBaseline = 'middle';
    fctx.font = '110px Dela'; fctx.fillText('受付', 512, 145);
    fctx.font = '34px DotGothic'; fctx.fillText('RENTAL · RETURNS', 512, 222);
    const counterFront = canvasTex(cvF, false);
    const woodSide = new THREE.MeshLambertMaterial({ color: '#7a5232' });
    const cBody = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 3.2), [new THREE.MeshLambertMaterial({ color: '#6e4a2c' }), new THREE.MeshLambertMaterial({ map: counterFront }), woodSide, woodSide, woodSide, woodSide]);
    cBody.position.set(counterX, 0.5, counterZ);
    cBody.material[1].map.center.set(0.5, 0.5);
    const cTop = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.05, 3.35), new THREE.MeshLambertMaterial({ color: '#e6dcc4' }));
    cTop.position.set(counterX, 1.025, counterZ);
    this.root.add(cBody, cTop);
    this.colliders.push({ x0: counterX - 0.6, x1: counterX + 0.6, z0: counterZ - 1.7, z1: counterZ + 1.7 });
    this.counterRect = this.colliders[this.colliders.length - 1];

    // CRT TV on the counter
    const tv = new THREE.Group();
    const tvBody = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.45), new THREE.MeshLambertMaterial({ color: '#cfc6b4' }));
    const tvCanvas = document.createElement('canvas'); tvCanvas.width = 160; tvCanvas.height = 120;
    const tvTex = canvasTex(tvCanvas, false);
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.3), new THREE.MeshBasicMaterial({ map: tvTex, color: hdr('#ffffff', 0.95) }));
    screen.position.set(0, 0.01, 0.226);
    tv.add(tvBody, screen);
    tv.position.set(counterX, 1.26, counterZ - 0.6);
    tv.rotation.y = -Math.PI / 2 + 0.5;
    this.root.add(tv);
    const name = (this.data.username || 'LB-SHELF').toUpperCase();
    let t = 0;
    this.animated.push((dt) => {
      t += dt;
      if (Math.floor(t * 15) === Math.floor((t - dt) * 15)) return;
      const ctx = tvCanvas.getContext('2d');
      if (Math.floor(t / 4) % 3 === 2) {
        const img = ctx.createImageData(160, 120);
        for (let i = 0; i < img.data.length; i += 4) { const v = 40 + Math.random() * 160; img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255; }
        ctx.putImageData(img, 0, 0);
      } else {
        ctx.fillStyle = '#1f3fa8'; ctx.fillRect(0, 0, 160, 120);
        ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.font = '18px DotGothic';
        ctx.fillText('再生 ▶', 10, 26);
        ctx.font = '13px DotGothic'; ctx.fillText(name.slice(0, 18), 10, 104);
        ctx.fillText(`${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`, 112, 26);
      }
      tvTex.needsUpdate = true;
    });

    // door with noren curtain
    const door = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 2.3), new THREE.MeshBasicMaterial({ color: '#2b3348' }));
    door.position.set(cx, 1.15, depth - 0.02); door.rotation.y = Math.PI;
    const frame = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 2.42), new THREE.MeshLambertMaterial({ color: '#4a2f1b' }));
    frame.position.set(cx, 1.21, depth - 0.015); frame.rotation.y = Math.PI;
    this.root.add(frame, door);
    const norenTex = canvasTex(norenCanvas(), false);
    const strips = 4, sw = 1.8 / strips, nh = 1.0;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.0, 8), new THREE.MeshLambertMaterial({ color: '#3a2414' }));
    rod.rotation.z = Math.PI / 2; rod.position.set(cx, 2.33, depth - 0.12); this.root.add(rod);
    const norenMat = new THREE.MeshLambertMaterial({ map: norenTex, side: THREE.DoubleSide });
    const flaps = [];
    for (let i = 0; i < strips; i++) {
      const g = new THREE.PlaneGeometry(sw - 0.02, nh, 1, 6);
      const uv = g.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (i + uv.getX(k)) / strips);
      g.translate(0, -nh / 2, 0);
      const m = new THREE.Mesh(g, norenMat);
      m.position.set(cx + 0.9 - sw * (i + 0.5), 2.32, depth - 0.14); m.rotation.y = Math.PI;
      this.root.add(m); flaps.push(m);
    }
    let nt = 0;
    this.animated.push((dt) => { nt += dt; flaps.forEach((m, i) => { m.rotation.x = Math.sin(nt * 1.3 + i * 0.9) * 0.025; }); });

    // notice board (front left wall)
    const st = stats(this.data.films);
    const sb = canvasTex(statsBoardCanvas(st, this.data.username, this.data.source), false);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 2.0), new THREE.MeshLambertMaterial({ map: sb }));
    board.position.set(xL + 0.03, 1.6, zEnd + 5.4); board.rotation.y = Math.PI / 2;
    this.root.add(board);

    // warm light
    this.root.add(new THREE.HemisphereLight('#fff7ec', '#5e4a38', 2.0));
    this.root.add(new THREE.AmbientLight('#ffe9cc', 0.35));
    this.lanternSpots = [
      [cx - 1.4, depth - 1.2], [cx + 1.4, depth - 1.2], [counterX - 0.2, counterZ + 1.0], [counterX - 0.2, counterZ - 1.0],
      [xL + 1.2, zEnd + 1.6],
    ];
    const warm = new THREE.PointLight('#ffb070', 4, 7, 1.5); warm.position.set(counterX - 0.6, 2.2, counterZ); this.root.add(warm);
    const warm2 = new THREE.PointLight('#ffb070', 3, 6, 1.5); warm2.position.set(cx, 2.3, depth - 1.4); this.root.add(warm2);
  }

  // ---------- signs, lanterns, POP cards ----------
  buildSigns(aisleLabels, zEnd, xL, xR, zFront) {
    const cx = (xL + xR) / 2;
    const plane = (cv, w, x, y, z, ry, basic = false) => {
      const tex = canvasTex(cv, false);
      const h = w * cv.height / cv.width;
      const mat = basic ? new THREE.MeshBasicMaterial({ map: tex, color: hdr('#ffffff', 0.92) }) : new THREE.MeshLambertMaterial({ map: tex });
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      m.position.set(x, y, z); m.rotation.y = ry; this.root.add(m);
      return m;
    };
    const uname = this.data.username ? `${this.data.username.toUpperCase()} VIDEO` : 'LB-SHELF VIDEO';
    const backW = Math.min(xR - xL - 1.5, 7);
    plane(kanbanCanvas(uname, 'レンタルビデオ · RENTAL VIDEO', { vertical: 'ビデオ' }), backW, cx, 2.35, 0.04, 0);
    plane(kanbanCanvas('LB-SHELF', 'またのご来店をお待ちしております'), 3.6, cx, 2.8, zFront - 0.04, Math.PI);
    plane(kanbanCanvas('営業中', 'OPEN', { w: 900, h: 420, panel: RED, ink: PAPER, subColor: PAPER }), 0.9, cx + 1.55, 1.75, zFront - 0.04, Math.PI);
    const cr = this.counterRect;
    plane(kanbanCanvas('BE KIND, REWIND', '巻き戻してご返却ください', { w: 1600, h: 400 }), 2.2, (cr.x0 + cr.x1) / 2 + 0.55, 2.55, (cr.z0 + cr.z1) / 2, -Math.PI / 2);

    // hanging aisle boards
    const wireG = new THREE.CylinderGeometry(0.005, 0.005, WALL_H - 3.0, 4);
    const wireM = new THREE.MeshBasicMaterial({ color: '#3a2a1c' });
    aisleLabels.forEach((labels, a) => {
      if (!labels.length) return;
      const tex = canvasTex(aisleSignCanvas(a + 1, labels), false);
      const mat = new THREE.MeshLambertMaterial({ map: tex });
      const w = 1.6, h = w * 440 / 1024;
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
      sign.position.set(this.aisleCenters[a], 2.65, zEnd + 0.15);
      const back = sign.clone(); back.rotation.y = Math.PI; back.position.z -= 0.012;
      this.root.add(sign, back);
      for (const dx of [-0.65, 0.65]) { const wr = new THREE.Mesh(wireG, wireM); wr.position.set(this.aisleCenters[a] + dx, (WALL_H + 2.65 + h / 2) / 2, zEnd + 0.15); this.root.add(wr); }
    });
    this.aisleLabels = aisleLabels;

    // paper lanterns
    const prof = [];
    for (let i = 0; i <= 12; i++) { const t = i / 12; prof.push(new THREE.Vector2(0.06 + Math.sin(t * Math.PI) * 0.16, t * 0.5 - 0.25)); }
    const lathe = new THREE.LatheGeometry(prof, 24);
    const lanternMat = new THREE.MeshBasicMaterial({ map: canvasTex(lanternCanvas('ビデオ'), false), color: hdr('#ffd2b0', 1.45) });
    const capG = new THREE.CylinderGeometry(0.065, 0.065, 0.05, 16);
    const capM = new THREE.MeshLambertMaterial({ color: '#1b1210' });
    for (const [x, z] of this.lanternSpots || []) {
      const g = new THREE.Group();
      const body = new THREE.Mesh(lathe, lanternMat);
      const top = new THREE.Mesh(capG, capM); top.position.y = 0.27;
      const bot = new THREE.Mesh(capG, capM); bot.position.y = -0.27;
      const cord = new THREE.Mesh(wireG, wireM); cord.scale.y = 0.6 / (WALL_H - 3.0); cord.position.y = 0.6;
      g.add(body, top, bot, cord);
      g.position.set(x, 2.45, z);
      g.rotation.y = hash(`${x}${z}`) % 6;
      this.root.add(g);
      let ph = (x + z) * 3;
      this.animated.push((dt) => { ph += dt; g.rotation.z = Math.sin(ph * 0.9) * 0.02; });
    }
  }

  // POP cards clipped to the shelf lip under staff-pick films
  buildPops() {
    const geos = [];
    const v = new THREE.Vector3();
    for (const face of this.faces) {
      let last = -9;
      face.slots.forEach((it, slot) => {
        if (it?.type !== 'film' || it.group.key === 'recent') return;
        const f = it.film;
        // staff picks: five stars plus a like or a review; never two side by side
        if (!(f.rating === 5 && (f.liked || f.review))) return;
        if (slot - last < 3 && Math.floor(slot / COLS) === Math.floor(last / COLS)) return;
        last = slot;
        const variant = hash(f.id) % POP_VARIANTS;
        const g = new THREE.PlaneGeometry(0.14, 0.0875);
        const uv = g.attributes.uv;
        const u0 = (variant % 2) / 2, v0 = 1 - (Math.floor(variant / 2) + 1) / 2;
        for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) / 2, v0 + uv.getY(k) / 2);
        g.rotateX(-0.25); g.rotateZ(((hash(f.id + 'r') % 100) / 100 - 0.5) * 0.12);
        const p = slotLocal(slot);
        g.translate(p.x, p.y - CASE_H / 2 - 0.035, 0.04);
        g.applyMatrix4(face.mesh.matrixWorld);
        geos.push(g);
      });
    }
    if (!geos.length) return;
    const tex = canvasTex(popAtlasCanvas(), false);
    const mesh = new THREE.Mesh(mergeGeometries(geos), new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide }));
    this.root.add(mesh);
    geos.forEach((g) => g.dispose());
  }

  // ---------- per-frame ----------
  update(dt, playerPos) {
    for (const fn of this.animated) fn(dt);
    this._lodTimer -= dt;
    if (this._lodTimer <= 0) { this._lodTimer = 0.2; this.updateLod(playerPos); }
    if (this._pendingHigh?.length) this.upgradeFace(this._pendingHigh.shift());
    let uploads = 0;
    for (const f of this.faces) {
      if (!f.dirty) continue;
      if (uploads >= 3) break;
      f.dirty = false; uploads++;
      if (f.highTex && f.lod === 'high') f.highTex.needsUpdate = true;
      f.lowTex.needsUpdate = true;
    }
  }

  updateLod(p) {
    const ds = this.faces.map((f) => ({ f, d: Math.hypot(f.center.x - p.x, f.center.z - p.z) }));
    ds.sort((a, b) => a.d - b.d);
    const want = new Set(ds.filter((e) => e.d < HIGH_DIST).slice(0, MAX_HIGH).map((e) => e.f));
    for (const f of this.faces) if (f.lod === 'high' && !want.has(f)) this.downgradeFace(f);
    this._pendingHigh = ds.filter((e) => want.has(e.f) && e.f.lod !== 'high').map((e) => e.f);
    for (const { f, d } of ds) {
      if (d > REQUEST_DIST) break;
      this.requestPosters(f, d);
    }
  }

  upgradeFace(f) {
    if (!f || f.lod === 'high') return;
    let entry = this.highPool.pop();
    if (!entry) {
      const cv = document.createElement('canvas');
      cv.width = COLS * HI.sw; cv.height = ROWS * HI.sh + stripH(HI);
      entry = { canvas: cv };
    }
    this.drawAll(f, entry.canvas, HI);
    const tex = new THREE.CanvasTexture(entry.canvas);
    tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = this.maxAniso || 8;
    f.highCanvas = entry.canvas; f.highTex = tex;
    f.mesh.material.map = tex; f.mesh.material.needsUpdate = true;
    f.lod = 'high';
  }

  downgradeFace(f) {
    f.mesh.material.map = f.lowTex; f.mesh.material.needsUpdate = true;
    f.highTex.dispose();
    this.highPool.push({ canvas: f.highCanvas });
    f.highCanvas = null; f.highTex = null; f.lod = 'low';
  }

  requestPosters(face, dist) {
    // nearby shelves re-check every 20 s, so a poster that failed earlier gets another go
    const now = performance.now();
    if (face.requested && now - face.requestedAt < 20000) return;
    face.requested = true; face.requestedAt = now;
    face.slots.forEach((it) => {
      if (it?.type !== 'film') return;
      const film = it.film;
      if (bestImage(film)) return;
      loadPoster(film, 'w185', dist).then((img) => { if (img && !this.disposed) this.redrawAllOf(film); });
    });
  }

  // ---------- Top 4 showcase (left wall, by the entrance) ----------
  buildShowcase() {
    if (this.showcase) { this.disposeObject(this.showcase.group); this.root.remove(this.showcase.group); this.showcase = null; }
    const byId = new Map(this.data.films.map((f) => [f.id, f]));
    const top = (this.data.favorites || []).map((id) => byId.get(id)).filter(Boolean).slice(0, 4);
    this.showcase = null;
    if (!top.length) return;
    const group = new THREE.Group();
    group.position.set(this.xL + 0.05, 0, this.zEnd + 2.4);
    group.rotation.y = Math.PI / 2;
    const panelTex = canvasTex(top4PanelCanvas([0, 1, 2, 3].map((i) => top[i]), this.data.username, this.data.films), false);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 2.1), new THREE.MeshLambertMaterial({ map: panelTex }));
    panel.position.set(0, 1.05, 0.005);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.03, 0.2), new THREE.MeshLambertMaterial({ color: '#6b4426' }));
    shelf.position.set(0, 1.035, 0.1);
    const lip = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.05, 0.012), new THREE.MeshLambertMaterial({ color: '#b8322a' }));
    lip.position.set(0, 1.03, 0.205);
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.04, 0.08), new THREE.MeshBasicMaterial({ color: hdr('#fff0d0', 1.08) }));
    lamp.position.set(0, 1.64, 0.12);
    group.add(panel, shelf, lip, lamp);
    const side = new THREE.MeshLambertMaterial({ color: '#0d0c12' });
    const xs = [-0.825, -0.275, 0.275, 0.825];
    const meshes = [], covers = [];
    top.forEach((film, i) => {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 384;
      const tex = canvasTex(cv, false);
      const mat = new THREE.MeshLambertMaterial({ map: tex });
      const m = new THREE.Mesh(new THREE.BoxGeometry(CASE_W, CASE_H, CASE_D), [side, side, side, side, mat, side]);
      m.scale.setScalar(1.55);
      m.position.set(xs[i], 1.05 + (CASE_H * 1.55) / 2, 0.09);
      m.rotation.x = -0.1;
      m.userData.showcase = { index: i };
      group.add(m);
      meshes.push(m); covers.push({ cv, tex, film });
    });
    const spot = new THREE.PointLight('#ffd9a8', 2.5, 3.5, 1.6);
    spot.position.set(0, 1.9, 0.9); group.add(spot);
    this.root.add(group);
    group.updateMatrixWorld(true);
    this.showcase = { isShowcase: true, group, meshes, covers, films: top, center: new THREE.Vector3(this.xL + 0.5, 1, this.zEnd + 2.4) };
    this.colliders = this.colliders.filter((c) => !c.showcase);
    this.colliders.push({ x0: this.xL - 1, x1: this.xL + 0.35, z0: this.zEnd + 1.2, z1: this.zEnd + 3.6, showcase: true });
    const draw = (c) => {
      drawFront(c.cv.getContext('2d'), 0, 0, 256, 384, c.film, bestImage(c.film));
      c.tex.needsUpdate = true;
    };
    covers.forEach((c) => {
      draw(c);
      loadPoster(c.film, 'w342', -2).then((img) => { if (img && !this.disposed) this.redrawAllOf(c.film); });
    });
    this.showcaseDraw = draw;
  }

  setFavorites(ids) {
    this.data.favorites = ids;
    this.buildShowcase();
  }

  disposeObject(obj) {
    obj.traverse((o) => {
      o.geometry?.dispose?.();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => { m.map?.dispose(); m.dispose(); });
    });
  }

  redrawAllOf(film) {
    if (this.disposed) return;
    this.showcase?.covers.forEach((c) => { if (c.film === film) this.showcaseDraw(c); });
    for (const f of this.faces) f.slots.forEach((it, i) => { if (it?.type === 'film' && it.film === film) this.redrawSlot(f, i); });
  }

  // ---------- queries ----------
  pickables(p, radius = 5) {
    const list = this.faces.filter((f) => Math.hypot(f.center.x - p.x, f.center.z - p.z) < radius + FW).map((f) => f.mesh);
    if (this.showcase && Math.hypot(this.showcase.center.x - p.x, this.showcase.center.z - p.z) < radius + 1.5) list.push(...this.showcase.meshes.filter((m) => m.visible));
    return list;
  }

  hitToSlot(hit) {
    const sc = hit.object.userData.showcase;
    if (sc) return { face: this.showcase, slot: sc.index, item: { type: 'film', film: this.showcase.films[sc.index], top: sc.index + 1 } };
    const face = hit.object.userData.face;
    const slot = face.boxToSlot[Math.floor(hit.faceIndex / 12)];
    return { face, slot, item: face.slots[slot] };
  }

  slotWorld(face, slot) {
    if (face.isShowcase) {
      const m = face.meshes[slot];
      const pos = m.getWorldPosition(new THREE.Vector3());
      const quat = m.getWorldQuaternion(new THREE.Quaternion());
      return { pos, quat, normal: new THREE.Vector3(0, 0, 1).applyQuaternion(quat), scale: 1.55 };
    }
    const local = slotLocal(slot);
    const pos = face.mesh.localToWorld(local.clone());
    const quat = face.mesh.getWorldQuaternion(new THREE.Quaternion());
    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(quat);
    return { pos, quat, normal };
  }

  locate(film) { return this.filmLocations.get(film.id) || null; }

  dispose() {
    this.disposed = true;
    this.root.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) {
        const ms = Array.isArray(o.material) ? o.material : [o.material];
        ms.forEach((m) => { m.map?.dispose(); m.dispose(); });
      }
    });
    for (const f of this.faces) { f.lowTex.dispose(); f.highTex?.dispose(); }
    this.scene.remove(this.root);
  }
}
