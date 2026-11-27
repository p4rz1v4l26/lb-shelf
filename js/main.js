import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { loadFromUsername, loadFromFiles, serverConfig, saveStore, saveServerKey } from './data.js';
import { bestImage, loadPoster } from './posters.js';
import { demoData } from './demo.js';
import { Store, CASE_W, CASE_H, CASE_D } from './store.js';
import { drawFront, drawBack, drawDivider, getImage, requestImage, starsText } from './covers.js';

const $ = (id) => document.getElementById(id);
const EYE = 1.62, RADIUS = 0.28, WALK = 2.6, RUN = 5.2;

// ---------- renderer ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#1a130d');
scene.fog = new THREE.Fog('#2a1f16', 18, 46);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.03, 90);
camera.rotation.order = 'YXZ';
scene.add(camera);

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.35, 0.6, 1.0);
composer.addPass(bloom);
composer.addPass(new OutputPass());

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
});

// ---------- state ----------
let state = 'lobby'; // lobby | loading | walk | inspect | paused | search
let store = null, data = null;
const player = { x: 0, z: 0, yaw: 0, pitch: 0, vx: 0, vz: 0, bob: 0 };
const keys = new Set();
let hovered = null;
let flash = null; // {face, slot, until}

// ---------- UI wiring ----------
const show = (id, on = true) => $(id).classList.toggle('hidden', !on);
function setStatus(msg, err = false) { const s = $('status'); s.textContent = msg; s.classList.toggle('err', err); }

const tmdbInput = $('tmdbKey'), proxyInput = $('proxyUrl');
try { tmdbInput.value = localStorage.getItem('sl_tmdb') || ''; proxyInput.value = localStorage.getItem('sl_proxy') || ''; } catch {}
tmdbInput.addEventListener('input', () => { try { localStorage.setItem('sl_tmdb', tmdbInput.value.trim()); } catch {} });
proxyInput.addEventListener('input', () => { try { localStorage.setItem('sl_proxy', proxyInput.value.trim()); } catch {} });

$('userForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const u = $('username').value.trim();
  if (!u) return $('username').focus();
  setStatus('Calling Letterboxd…');
  try {
    const d = await loadFromUsername(u);
    history.replaceState(null, '', `?u=${encodeURIComponent(d.username)}`);
    enterStore(d);
  } catch (err) { setStatus(err.message, true); }
});

const drop = $('drop');
async function handleFiles(files) {
  setStatus('Unpacking your export…');
  try {
    const d = await loadFromFiles([...files]);
    if (d.username) {
      d.shared = $('shareBox').checked;
      const ok = await saveStore(d.username, d.films, 'export', d.favorites, { share: d.shared });
      d.saveState = ok ? (d.shared ? 'shared' : 'local') : d.shared ? 'share-failed' : 'unsaved';
      if (ok || d.shared) history.replaceState(null, '', `?u=${encodeURIComponent(d.username)}`);
    }
    enterStore(d);
  } catch (err) { setStatus(err.message, true); }
}
$('fileInput').addEventListener('change', (e) => e.target.files.length && handleFiles(e.target.files));
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => e.dataTransfer.files.length && handleFiles(e.dataTransfer.files));
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (state === 'lobby' && e.dataTransfer.files.length) handleFiles(e.dataTransfer.files); });

$('demoBtn').addEventListener('click', () => enterStore(demoData()));
$('resumeBtn').addEventListener('click', () => lock());
$('leaveBtn').addEventListener('click', leaveStore);
$('findBtn').addEventListener('click', openSearch);
$('groupBy').addEventListener('change', (e) => rebuild(e.target.value));

async function fontsReady() {
  const fams = ['Anton', 'Dela', 'Yomogi', 'DotGothic', 'Caveat', 'Inter'];
  await Promise.race([
    Promise.all(fams.map((f) => document.fonts.load(`40px ${f}`))),
    new Promise((r) => setTimeout(r, 2500)),
  ]);
}

async function enterStore(d) {
  data = d;
  state = 'loading';
  show('lobby', false); show('loading');
  $('loadMsg').textContent = `Stocking ${d.films.length.toLocaleString()} tape${d.films.length === 1 ? '' : 's'}…`;
  await fontsReady();
  await serverConfig();
  await new Promise((r) => setTimeout(r, 30));
  rebuild($('groupBy').value, true);
  show('loading', false);
  show('hud');
  const src = {
    rss: 'recent diary only · upload your export for everything',
    saved: `full history${d.added ? ` · ${d.added} new from your diary` : ''}${d.shared ? ' · shared' : ' · in this browser'}`,
    export: {
      shared: 'full history · shared, so your username opens it for anyone',
      local: 'full history · kept in this browser only',
      'share-failed': `full history · couldn't share: ${saveStore.lastError || 'unknown error'} (kept in this browser)`,
      unsaved: 'full history · too big to keep, re-drop next time',
    }[d.saveState] || 'full history',
    demo: 'demo store',
  }[d.source] || '';
  $('storeTag').innerHTML = `${esc(d.username ? `@${d.username}` : 'Your store')}<small>${d.films.length.toLocaleString()} tapes · ${esc(src)}</small>`;
  pause('Walk in');
}

function rebuild(mode, fresh = false) {
  if (store) store.dispose();
  store = new Store(scene, data, mode);
  store.maxAniso = renderer.capabilities.getMaxAnisotropy();
  player.x = store.spawn.x; player.z = store.spawn.z; player.yaw = store.spawn.yaw; player.pitch = -0.05;
  player.vx = player.vz = 0;
  if (!fresh) $('resumeBtn').textContent = 'Back to the aisles';
}

function leaveStore() {
  if (store) { store.dispose(); store = null; }
  dropHeld(true);
  state = 'lobby';
  show('pause', false); show('hud', false); show('lobby');
  setStatus('');
  history.replaceState(null, '', location.pathname);
}

// ---------- pointer lock ----------
function lock() {
  show('pause', false);
  canvas.requestPointerLock?.();
}
function pause(label = 'Back to the aisles') {
  if (held) dropHeld(true);
  state = 'paused';
  $('resumeBtn').textContent = label;
  show('pause');
  setHover(null);
}
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  if (locked) {
    if (state === 'paused' || state === 'search' || state === 'loading') state = 'walk';
    show('pause', false); show('search', false);
  } else if (state === 'walk' || state === 'inspect') {
    pause();
  }
});
canvas.addEventListener('click', () => { if (state === 'paused') lock(); });

// ---------- input ----------
addEventListener('keydown', (e) => {
  if (state === 'search') return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
  keys.add(e.code);
  if ((state === 'walk' || state === 'paused') && (e.key === '/' || e.code === 'KeyF' && state === 'walk')) { e.preventDefault(); openSearch(); }
  if (state === 'inspect') {
    if (e.code === 'KeyE' || e.code === 'KeyQ' || e.code === 'Backspace') putBack();
    if (e.code === 'Space') flip();
    if (e.code === 'KeyL' && held?.film) openLetterboxd(held.film);
    if (e.code === 'KeyT' && held?.film) toggleTop4(held.film);
  }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (state === 'walk') {
    player.yaw -= e.movementX * 0.0022;
    player.pitch = Math.max(-1.35, Math.min(1.35, player.pitch - e.movementY * 0.0022));
  } else if (state === 'inspect' && held) {
    held.yaw += e.movementX * 0.006;
    held.pitch = Math.max(-0.9, Math.min(0.9, held.pitch + e.movementY * 0.006));
  }
});
addEventListener('mousedown', (e) => {
  if (document.pointerLockElement !== canvas) return;
  if (state === 'walk' && e.button === 0 && hovered?.item?.type === 'film') pickUp(hovered);
  else if (state === 'inspect') { if (e.button === 0) flip(); else if (e.button === 2) putBack(); }
});
addEventListener('contextmenu', (e) => { if (state !== 'lobby') e.preventDefault(); });

// T while holding a tape: add it to (or remove it from) the Top 4 showcase
function toggleTop4(film) {
  let favs = [...(data.favorites || [])];
  const had = favs.includes(film.id);
  favs = had ? favs.filter((id) => id !== film.id) : [...favs, film.id].slice(-4);
  data.favorites = favs;
  const keepHeld = held && held.face?.isShowcase ? null : held;
  store.setFavorites(favs);
  if (held && !keepHeld) { held.face = null; } // its showcase was rebuilt
  toast(had ? `Removed from your Top 4` : `Added to your Top 4 (${favs.length}/4)`);
  if (data.username && data.source !== 'demo') saveStore(data.username, data.films, data.source === 'saved' || data.source === 'export' ? 'export' : 'rss', favs, { share: !!data.shared });
}

let toastTimer = null;
function toast(msg) {
  const el = $('toast');
  el.textContent = msg; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
}

function openLetterboxd(film) {
  let url = film.uri;
  if (!url) url = `https://letterboxd.com/search/films/${encodeURIComponent(film.title)}/`;
  document.exitPointerLock?.();
  window.open(url, '_blank', 'noopener');
}

// ---------- hover ----------
const ray = new THREE.Raycaster();
ray.far = 3.2;
const outline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(CASE_W + 0.012, CASE_H + 0.012, CASE_D + 0.012)),
  new THREE.LineBasicMaterial({ color: new THREE.Color('#fff4dc') }),
);
outline.visible = false;
scene.add(outline);

function setHover(h) {
  hovered = h;
  const label = $('hoverLabel');
  $('crosshair').classList.toggle('on', !!h);
  if (!h) { label.innerHTML = ''; if (!flash) outline.visible = false; return; }
  const { pos, quat, scale = 1 } = store.slotWorld(h.face, h.slot);
  outline.position.copy(pos); outline.quaternion.copy(quat); outline.scale.setScalar(scale); outline.visible = true;
  outline.material.color.set('#fff4dc');
  if (h.item.type === 'film') {
    const f = h.item.film;
    label.innerHTML = `${h.item.top ? `<span class="stars">No.${h.item.top}</span> · ` : ''}${esc(f.title)}${f.year ? ` <span class="sub" style="display:inline">(${f.year})</span>` : ''}<span class="sub">click to pick up</span>`;
  } else {
    const l = h.item.label;
    label.innerHTML = `${l.kind === 'stars' ? `<span class="stars">${starsText(l.value)}</span>` : esc(l.text)} section<span class="sub">${h.item.count} films</span>`;
  }
}

function updateHover() {
  ray.setFromCamera({ x: 0, y: 0 }, camera);
  const hits = ray.intersectObjects(store.pickables(player), false);
  if (!hits.length) { if (hovered) setHover(null); return; }
  const h = store.hitToSlot(hits[0]);
  if (!h.item) { if (hovered) setHover(null); return; }
  if (!hovered || hovered.face !== h.face || hovered.slot !== h.slot) setHover(h);
}

// ---------- inspect ----------
let held = null;
const HOLD = new THREE.Vector3(0, -0.005, -0.33);
const sideMat = new THREE.MeshLambertMaterial({ color: '#0d0c12' });
const inspectGeo = new THREE.BoxGeometry(CASE_W, CASE_H, CASE_D);

function pickUp(h) {
  const film = h.item.film;
  const frontCv = document.createElement('canvas'); frontCv.width = 512; frontCv.height = 768;
  const drawF = () => drawFront(frontCv.getContext('2d'), 0, 0, 512, 768, film, bestImage(film));
  drawF();
  const frontTex = new THREE.CanvasTexture(frontCv); frontTex.colorSpace = THREE.SRGBColorSpace; frontTex.anisotropy = 8;
  // load the big poster; the shelf reuses it too, so the tape keeps its cover when it goes back
  loadPoster(film, 'w500', -1).then((img) => {
    if (!img) return;
    if (held?.film === film) { drawF(); frontTex.needsUpdate = true; }
    store?.redrawAllOf(film);
  });
  const backTex = new THREE.CanvasTexture(drawBack(film, data.username)); backTex.colorSpace = THREE.SRGBColorSpace; backTex.anisotropy = 8;
  const front = new THREE.MeshBasicMaterial({ map: frontTex, color: '#e8e8e8' });
  const back = new THREE.MeshBasicMaterial({ map: backTex, color: '#ececec' });
  const mesh = new THREE.Mesh(inspectGeo, [sideMat, sideMat, sideMat, sideMat, front, back]);
  mesh.renderOrder = 10;
  camera.updateMatrixWorld();
  const { pos, quat, scale = 1 } = store.slotWorld(h.face, h.slot);
  mesh.scale.setScalar(scale);
  const startPos = camera.worldToLocal(pos.clone());
  const startQuat = camera.quaternion.clone().invert().multiply(quat);
  mesh.position.copy(startPos); mesh.quaternion.copy(startQuat);
  camera.add(mesh);
  held = { film, face: h.face, slot: h.slot, mesh, startPos, startQuat, startScale: scale, t: 0, dir: 1, yaw: 0, pitch: 0, flipped: false, textures: [frontTex, backTex], mats: [front, back] };
  store.setOverride(h.face, h.slot, 'rented');
  state = 'inspect';
  setHover(null);
  outline.visible = false;
  show('inspectHelp');
  document.body.classList.add('inspecting');
}

function flip() { if (held && held.dir === 1) { held.flipped = !held.flipped; } }

function putBack() {
  if (!held || held.dir === -1) return;
  if (!held.face) { dropHeld(); return; }
  camera.updateMatrixWorld();
  const { pos, quat, scale = 1 } = store.slotWorld(held.face, held.slot);
  held.endScale = scale;
  held.endPos = camera.worldToLocal(pos.clone());
  held.endQuat = camera.quaternion.clone().invert().multiply(quat);
  held.fromPos = held.mesh.position.clone();
  held.fromQuat = held.mesh.quaternion.clone();
  held.dir = -1; held.t = 0;
  show('inspectHelp', false);
  document.body.classList.remove('inspecting');
}

function dropHeld(immediate = false) {
  if (!held) return;
  camera.remove(held.mesh);
  held.textures.forEach((t) => t.dispose()); held.mats.forEach((m) => m.dispose());
  if (store && !store.disposed && held.face) store.setOverride(held.face, held.slot, null);
  held = null;
  show('inspectHelp', false);
  document.body.classList.remove('inspecting');
  if (!immediate && state === 'inspect') state = 'walk';
}

const ease = (t) => 1 - Math.pow(1 - t, 3);
const tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
function updateHeld(dt) {
  if (!held) return;
  held.t = Math.min(1, held.t + dt / 0.42);
  const k = ease(held.t);
  tmpE.set(held.pitch, held.yaw + (held.flipped ? Math.PI : 0), 0);
  tmpQ.setFromEuler(tmpE);
  if (held.dir === 1) {
    held.mesh.position.lerpVectors(held.startPos, HOLD, k);
    held.mesh.scale.setScalar(held.startScale + (1 - held.startScale) * k);
    if (held.t < 1) held.mesh.quaternion.slerpQuaternions(held.startQuat, tmpQ, k);
    else held.mesh.quaternion.slerp(tmpQ, 1 - Math.exp(-dt * 12));
  } else {
    held.mesh.position.lerpVectors(held.fromPos, held.endPos, k);
    held.mesh.scale.setScalar(1 + (held.endScale - 1) * k);
    held.mesh.quaternion.slerpQuaternions(held.fromQuat, held.endQuat, k);
    if (held.t >= 1) dropHeld();
  }
}

// ---------- movement ----------
function collide() {
  for (const c of store.colliders) {
    const nx = Math.max(c.x0, Math.min(player.x, c.x1));
    const nz = Math.max(c.z0, Math.min(player.z, c.z1));
    const dx = player.x - nx, dz = player.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 < RADIUS * RADIUS) {
      if (d2 > 1e-8) { const d = Math.sqrt(d2), push = RADIUS - d; player.x += (dx / d) * push; player.z += (dz / d) * push; }
      else { // inside: push out along smallest axis
        const opts = [[c.x0 - RADIUS - player.x, 0], [c.x1 + RADIUS - player.x, 0], [0, c.z0 - RADIUS - player.z], [0, c.z1 + RADIUS - player.z]];
        opts.sort((a, b) => Math.abs(a[0] + a[1]) - Math.abs(b[0] + b[1]));
        player.x += opts[0][0]; player.z += opts[0][1];
      }
    }
  }
}

function updateMove(dt) {
  let f = 0, s = 0;
  if (state === 'walk') {
    if (keys.has('KeyW') || keys.has('ArrowUp')) f += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) f -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) s += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) s -= 1;
  }
  const len = Math.hypot(f, s) || 1;
  const speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? RUN : WALK;
  const sin = Math.sin(player.yaw), cos = Math.cos(player.yaw);
  const tx = ((-sin * f + cos * s) / len) * speed, tz = ((-cos * f - sin * s) / len) * speed;
  const a = 1 - Math.exp(-dt * 10);
  player.vx += (tx - player.vx) * a; player.vz += (tz - player.vz) * a;
  player.x += player.vx * dt; player.z += player.vz * dt;
  collide();
  const sp = Math.hypot(player.vx, player.vz);
  player.bob += sp * dt * 2.2;
  camera.position.set(player.x, EYE + Math.sin(player.bob * 2) * 0.012 * Math.min(1, sp / WALK), player.z);
  camera.rotation.set(player.pitch, player.yaw, 0);
}

// ---------- search ----------
const sInput = $('searchInput'), sList = $('searchResults');
let sResults = [], sActive = 0;
const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

function openSearch() {
  if (!store) return;
  if (held) dropHeld(true);
  state = 'search';
  show('pause', false); show('search');
  document.exitPointerLock?.();
  sInput.value = ''; renderSearch(); setTimeout(() => sInput.focus(), 0);
}
function closeSearch(resume) {
  show('search', false);
  if (resume) lock(); else pause();
}
function renderSearch() {
  const q = norm(sInput.value.trim());
  const films = data.films;
  sResults = (q ? films.filter((f) => norm(f.title).includes(q)) : [...films].sort((a, b) => (b.watchedDate || '').localeCompare(a.watchedDate || '')))
    .sort((a, b) => q ? (norm(a.title).startsWith(q) ? 0 : 1) - (norm(b.title).startsWith(q) ? 0 : 1) : 0)
    .slice(0, 40);
  sActive = 0;
  sList.innerHTML = sResults.length
    ? sResults.map((f, i) => `<li data-i="${i}" class="${i === 0 ? 'active' : ''}"><span>${esc(f.title)}</span><span class="meta">${f.year || ''} <b>${starsText(f.rating)}</b></span></li>`).join('')
    : '<li class="empty">Nothing on the shelves by that name.</li>';
}
sInput.addEventListener('input', renderSearch);
sInput.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { e.preventDefault(); closeSearch(false); return; }
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    sActive = (sActive + (e.key === 'ArrowDown' ? 1 : -1) + sResults.length) % Math.max(1, sResults.length);
    [...sList.children].forEach((li, i) => li.classList.toggle('active', i === sActive));
    sList.children[sActive]?.scrollIntoView({ block: 'nearest' });
  }
  if (e.key === 'Enter' && sResults[sActive]) goTo(sResults[sActive]);
});
sList.addEventListener('click', (e) => { const li = e.target.closest('li[data-i]'); if (li) goTo(sResults[+li.dataset.i]); });
$('search').addEventListener('mousedown', (e) => { if (e.target.id === 'search') closeSearch(false); });

function goTo(film) {
  const loc = store.locate(film);
  if (!loc) return;
  const { pos, normal } = store.slotWorld(loc.face, loc.slot);
  player.x = pos.x + normal.x * 1.15; player.z = pos.z + normal.z * 1.15;
  player.yaw = Math.atan2(normal.x, normal.z);
  player.pitch = Math.atan2(pos.y - EYE, 1.15);
  player.vx = player.vz = 0;
  store.updateLod(player);
  flash = { face: loc.face, slot: loc.slot, until: performance.now() + 3500 };
  closeSearch(true);
}

function updateFlash(now) {
  if (!flash) return;
  if (now > flash.until) { flash = null; if (!hovered) outline.visible = false; return; }
  const { pos, quat } = store.slotWorld(flash.face, flash.slot);
  outline.scale.setScalar(1);
  outline.position.copy(pos); outline.quaternion.copy(quat); outline.visible = true;
  const on = Math.floor(now / 220) % 2 === 0;
  outline.material.color.set(on ? '#ff5a3c' : '#fff4dc').multiplyScalar(on ? 1.6 : 1);
}

// ---------- minimap ----------
const mm = $('minimap'), mctx = mm.getContext('2d');
function drawMinimap() {
  const dpr = Math.min(devicePixelRatio, 2);
  const W = mm.clientWidth * dpr, H = mm.clientHeight * dpr;
  if (mm.width !== W) { mm.width = W; mm.height = H; }
  const b = store.bounds;
  const pad = 12 * dpr;
  const sc = Math.min((W - pad * 2) / (b.xR - b.xL), (H - pad * 2) / (b.z1 - b.z0));
  const ox = W / 2 - ((b.xL + b.xR) / 2) * sc, oz = H / 2 - ((b.z0 + b.z1) / 2) * sc;
  const X = (x) => ox + x * sc, Z = (z) => oz + z * sc;
  mctx.clearRect(0, 0, W, H);
  mctx.strokeStyle = 'rgba(42,36,32,0.5)'; mctx.lineWidth = 1.5 * dpr;
  mctx.strokeRect(X(b.xL), Z(b.z0), (b.xR - b.xL) * sc, (b.z1 - b.z0) * sc);
  mctx.fillStyle = '#8a5d38';
  for (const r of store.rackRects) {
    const x0 = Math.max(r.x0, b.xL), x1 = Math.min(r.x1, b.xR);
    mctx.fillRect(X(x0), Z(r.z0), Math.max(2, (x1 - x0) * sc), (r.z1 - r.z0) * sc);
  }
  const c = store.counterRect;
  mctx.fillStyle = '#b8322a'; mctx.fillRect(X(c.x0), Z(c.z0), (c.x1 - c.x0) * sc, (c.z1 - c.z0) * sc);
  mctx.fillStyle = '#2a2420'; mctx.font = `${11 * dpr}px DotGothic`; mctx.textAlign = 'center'; mctx.textBaseline = 'middle';
  const zt = store.rackRects[0].z1 + 0.5;
  store.aisleCenters.forEach((x, i) => { if (store.aisleLabels[i]?.length || i === 0) mctx.fillText(String(i + 1), X(x), Z(zt)); });
  // player
  mctx.save();
  mctx.translate(X(player.x), Z(player.z));
  mctx.rotate(-player.yaw);
  mctx.fillStyle = '#b8322a';
  mctx.beginPath(); mctx.moveTo(0, -7 * dpr); mctx.lineTo(5 * dpr, 5 * dpr); mctx.lineTo(-5 * dpr, 5 * dpr); mctx.closePath(); mctx.fill();
  mctx.restore();
}

// ---------- loop ----------
const clock = new THREE.Clock();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!store) { renderer.clear(); return; }
  updateMove(dt);
  store.update(dt, player);
  if (state === 'walk') updateHover();
  else if (hovered) setHover(null);
  updateHeld(dt);
  updateFlash(performance.now());
  drawMinimap();
  composer.render(dt);
}
frame();

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

// poster source badge in the lobby
const TMDB_MSG = {
  ok: ['Posters: TMDB ✓', 'ok'],
  bad_key: ['TMDB says that key isn\'t valid. Paste a fresh one:', 'err'],
  unreachable: ['Your key is saved, but TMDB can\'t be reached from this network. Some Indian ISPs (Jio, Airtel, BSNL) block TMDB: set your DNS to 1.1.1.1 or 8.8.8.8, or turn on a VPN, then restart server.js. Until then, tapes get generated covers.', 'warn'],
  none: ['Add a free TMDB key for poster art (themoviedb.org → Settings → API):', ''],
};
function showPosterStatus(cfg) {
  const el = $('posterBadge');
  el.className = 'badge';
  $('tmdbRow').classList.toggle('hidden', cfg.proxy);
  if (!cfg.proxy) { el.textContent = 'Running without server.js, so username search and saved stores are off'; $('posterSetup').classList.add('hidden'); return; }
  if (cfg.hosted && !cfg.tmdb) { el.textContent = 'Posters are off on this site. Owner: add TMDB_API_KEY in your hosting settings and redeploy.'; $('posterSetup').classList.add('hidden'); return; }
  const [msg, cls] = TMDB_MSG[cfg.tmdbStatus || (cfg.tmdb ? 'ok' : 'none')] || TMDB_MSG.none;
  el.textContent = msg; if (cls) el.classList.add(cls);
  $('posterSetup').classList.toggle('hidden', cfg.tmdbStatus === 'ok' || cfg.tmdbStatus === 'unreachable');
}
serverConfig().then(showPosterStatus);
$('saveKey').addEventListener('click', async () => {
  const key = $('serverKey').value.trim();
  if (!key) return $('serverKey').focus();
  $('posterBadge').textContent = 'Checking that key with TMDB…'; $('posterBadge').className = 'badge';
  try { await saveServerKey(key); $('serverKey').value = ''; } catch {}
  showPosterStatus(await serverConfig());
});

// deep link: ?u=username, ?demo
const params = new URLSearchParams(location.search);
if (params.has('demo')) enterStore(demoData());
else if (params.get('u')) { $('username').value = params.get('u'); $('userForm').requestSubmit(); }

// expose for debugging / tests
window.__shelf = { get store() { return store; }, get hovered() { return hovered; }, get held() { return held; }, player, camera, get state() { return state; }, enterStore, demoData, pickUp, flip, putBack, goTo, setState: (s) => { state = s; } };
