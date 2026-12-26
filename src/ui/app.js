/* app.js — image-to-CAD workspace (spec-driven). Everything shown comes from a JSON design spec: see docs/SPEC.md */
(function () {
'use strict';
const T = THREE, CAD = window.CAD;
const $ = (s, r) => (r || document).querySelector(s), $$ = (s, r) => [...(r || document).querySelectorAll(s)];
const V = (x, y, z) => new T.Vector3(x, y, z);
const fmt = (n, d) => (+n).toLocaleString('en-US', { maximumFractionDigits: d === undefined ? 0 : d, minimumFractionDigits: d || 0 });
const inch = v => CAD.fmtInch(v), thick = v => CAD.fmtThick(v), inch3 = a => CAD.fmtInch3(a), blank = (T, W, L) => CAD.fmtBlank(T, W, L), lb = v => CAD.fmtLb(v), note = s => CAD.inchifyText(s);
const outVal = (v, unit) => (!unit || unit === 'mm' || unit === 'in' || unit === '"') ? inch(v) : (v + (unit ? ' ' + unit : ''));
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const gname = id => (CAD.GROUPS.find(g => g.id === id) || { name: id }).name;
const WHATS_NEW_REVISION = '2026-12-19-scan';
const WHATS_NEW_KEY = 'image-to-cad.whats-new';
const S = { M: null, spec: null, ov: {}, instanceTransforms: {}, R: [], kin: {}, sel: new Set(), hiddenDef: new Set(), hiddenGrp: new Set(), iso: null, mode: 'real', exF: 1, stepCur: 0, stepping: false,
  sec: { on: false, axis: 'y', off: 0, inv: false }, edges: true, meas: { on: false, pts: [], objs: [] }, q: '', need: true, hov: null, collapsed: new Set(), mv: {},
  ex: { scale: 5, bed: [220, 220, 250], split: true }, lastErrors: [], lastWarnings: [], ai: { img: null, busy: false, log: [], abort: null, reasoning: '', inventory: null, refOpen: true }, examples: {}, nav: 'orbit', movePlane: 'xy', leftOn: true, rightOn: true,
  docs: {}, docId: null, annotations: [], noteMode: false, aiMode: 'photo', aiPanel: 'create', aiQuality: 'balanced',
  shopScreen: null, /* null | intake | readback | progress | review — shop-grade Create */
  feedback: { rating: null, tags: [], note: '', pending: false }, lastRun: null, target: null, connectionConstraints: [] };
function parseShopLength(raw) { return CAD.measurement.parseLengthMm(raw); }
function shopStepFromLog(msg) {
  const m = String(msg || '').toLowerCase();
  if (/inventor|reading|photo|inventory/.test(m)) return 'read';
  if (/build|generat|spec|round\s*1|compiling|geometry/.test(m)) return 'build';
  if (/check|critic|iou|silhouette|likeness|photo match/.test(m)) return 'check';
  if (/adjust|fix|revise|round\s*[2-9]|repair/.test(m)) return 'adjust';
  if (/list|cut list|material|bom/.test(m)) return 'lists';
  return null;
}
function syncShopProgress(msg) {
  if (!CAD.shop || CAD.shop.state.mode !== 'shop') return;
  const step = shopStepFromLog(msg);
  if (step) CAD.shop.state.stepId = step;
  if (msg) CAD.shop.state.statusLine = String(msg).slice(0, 160);
  const rm = /round\s*(\d+)/i.exec(String(msg || ''));
  if (rm) CAD.shop.state.round = +rm[1];
  if (S.shopScreen === 'progress') {
    const line = $('#shopStatusLine');
    if (line) line.innerHTML = '<b>Now:</b> ' + esc(CAD.shop.state.statusLine || 'Working…');
    const box = $('#p-ai .shopProgress');
    if (box && CAD.shop.progressHtml) {
      /* light refresh of step list without full re-bind */
      const ol = box.querySelector('.shopSteps');
      if (ol) {
        ol.innerHTML = CAD.shop.STEPS.map(s => {
          const on = s.id === CAD.shop.state.stepId;
          const done = CAD.shop.STEPS.findIndex(x => x.id === CAD.shop.state.stepId) > CAD.shop.STEPS.findIndex(x => x.id === s.id);
          return `<li class="${done ? 'done' : ''}${on ? ' on' : ''}">${esc(s.label)}</li>`;
        }).join('');
      }
    }
  }
}
const isDemo = () => !!(CAD.editions && CAD.editions.isDemo);
const upgradeHint = feature => { toast(feature + ' is included in the £40 Nexoron Full Edition.'); openUpgradePanel(); };
const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
function blankSpec(name) {
  return {
    name: name || 'Untitled', units: 'mm',
    description: 'Empty design — generate from a picture or edit the Spec tab to build something.',
    assumptions: [], params: {}, groups: [], steps: [], parts: []
  };
}
function wsPayload() {
  const docs = {};
  Object.values(S.docs).forEach(d => { docs[d.id] = { id: d.id, name: d.name, source: d.source || null, updated: d.updated || 0, spec: d.spec, ov: d.ov || {}, instanceTransforms: d.instanceTransforms || {}, connectionConstraints: CAD.connectionConstraints.normalize(d.connectionConstraints || []), annotations: Array.isArray(d.annotations) ? d.annotations : [] }; });
  return { activeId: S.docId, docs, version: 1, updated: Date.now() };
}
function writeWS() {
  const payload = wsPayload();
  if (isDemo()) { try { localStorage.setItem('nexoron.demo.workspace', JSON.stringify(payload)); } catch (_) {} return; }
  if (CAD.store && CAD.store.write) CAD.store.write(payload).catch(() => {});
  else {
    try { localStorage.setItem((CAD.store && CAD.store.LS_KEY) || 'image-to-cad.workspace', JSON.stringify(payload)); } catch (e) { /* quota */ }
  }
}
async function readWS() {
  if (isDemo()) { try { return JSON.parse(localStorage.getItem('nexoron.demo.workspace') || 'null'); } catch (_) { return null; } }
  if (CAD.store && CAD.store.read) return CAD.store.read();
  try { return JSON.parse(localStorage.getItem('image-to-cad.workspace')); } catch (e) { return null; }
}
function refreshDocSel() {
  const sel = $('#docsel'); if (!sel) return;
  const docs = Object.values(S.docs).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  sel.innerHTML = docs.map(d => `<option value="${esc(d.id)}">${esc(d.name || 'Untitled')}</option>`).join('');
  if (S.docId && S.docs[S.docId]) sel.value = S.docId;
}
function persistActive() {
  if (!S.docId || !S.docs[S.docId] || !S.spec) return;
  const d = S.docs[S.docId], clone = JSON.parse(JSON.stringify(S.spec));
  d.spec = clone; d.ov = Object.assign({}, S.ov); d.instanceTransforms = CAD.instanceTransforms.normalize(S.instanceTransforms); d.connectionConstraints = CAD.connectionConstraints.normalize(S.connectionConstraints); d.annotations = JSON.parse(JSON.stringify(S.annotations || [])); d.name = clone.name || d.name || 'Untitled'; d.updated = Date.now();
  writeWS(); refreshDocSel();
}
function addDoc(spec, opts) {
  opts = opts || {}; const id = uid(), s = JSON.parse(JSON.stringify(spec)), name = opts.name || s.name || 'Untitled';
  s.name = name; S.docs[id] = { id, name, source: opts.source || null, spec: s, ov: Object.assign({}, opts.ov || {}), instanceTransforms: CAD.instanceTransforms.normalize(opts.instanceTransforms || {}), connectionConstraints: CAD.connectionConstraints.normalize(opts.connectionConstraints || []), annotations: JSON.parse(JSON.stringify(opts.annotations || [])), updated: Date.now() };
  return id;
}
function openDoc(id, opts) {
  opts = opts || {}; const d = S.docs[id]; if (!d) return false;
  if (S.docId && S.docId !== id && S.spec) persistActive();
  const prev = S.docId; S.docId = id;
  S.instanceTransforms = CAD.instanceTransforms.normalize(d.instanceTransforms || {}); S.connectionConstraints = CAD.connectionConstraints.normalize(d.connectionConstraints || []); S.annotations = JSON.parse(JSON.stringify(d.annotations || [])); const ok = loadSpec(JSON.parse(JSON.stringify(d.spec)), Object.assign({}, d.ov || {}), !!opts.quiet);
  if (ok) { setSpecText(); renderAnnotations(); if (opts.view !== false) viewNow('iso'); writeWS(); refreshDocSel(); }
  else { S.docId = prev; refreshDocSel(); }
  return ok;
}
function nextUntitled() {
  const names = new Set(Object.values(S.docs).map(d => d.name)); let i = 1; while (names.has('Untitled ' + i)) i++; return 'Untitled ' + i;
}
function newDesign() {
  if (isDemo() && Object.keys(S.docs).length >= 1) return upgradeHint('Additional projects');
  if (CAD.shop) {
    CAD.shop.state.photos = [];
    CAD.shop.state.knownSize = null;
    CAD.shop.state.noSize = false;
    CAD.shop.state.materialsBrief = '';
    CAD.shop.state.referenceNotes = '';
    CAD.shop.state.designOptions = {
      caseThicknessLabel: '', overhangLabel: '', drawers: '', shelves: '', bays: '',
      legStance: 'reference', edgeProfile: 'reference'
    };
    CAD.shop.state.inspectionStatus = '';
    CAD.shop.state.reviewInventory = null;
    CAD.shop.state.assumptions = [];
    CAD.shop.state.previews = [];
    CAD.shop.state.round = 0;
    if (CAD.shop.state.mode === 'shop') S.shopScreen = 'intake';
  }
  const name = nextUntitled(), id = addDoc(blankSpec(name), { name });
  openDoc(id);
  S.ai.img = null; S.ai.inventory = null; S.ai.reasoning = ''; S.ai.log = [];
  S.feedback = { rating: null, tags: [], note: '', pending: false }; S.lastRun = null;
  S.aiPanel = 'create';
  openAI('create');
  toast('New design — upload a photo or drawing to generate');
}
function duplicateDesign() {
  if (isDemo()) return upgradeHint('Multiple projects');
  if (!S.docId || !S.spec) return; persistActive();
  const base = (S.docs[S.docId].name || 'Design').replace(/ copy( \d+)?$/, ''), names = new Set(Object.values(S.docs).map(d => d.name));
  let name = base + ' copy', i = 2; while (names.has(name)) name = base + ' copy ' + i++;
  const id = addDoc(S.spec, { name, ov: S.ov, instanceTransforms: S.instanceTransforms, connectionConstraints: S.connectionConstraints }); openDoc(id); toast('Duplicated as ' + name);
}
function renameDesign() {
  if (!S.docId || !S.docs[S.docId]) return;
  const cur = S.docs[S.docId], name = prompt('Rename design', cur.name || '');
  if (name == null) return; const n = name.trim(); if (!n) return;
  cur.name = n; if (S.spec) S.spec.name = n; persistActive(); refreshAll(); toast('Renamed');
}
function deleteDesign() {
  if (!S.docId || !S.docs[S.docId]) return;
  if (Object.keys(S.docs).length <= 1) { toast('Keep at least one design'); return; }
  const cur = S.docs[S.docId];
  if (!confirm('Delete "' + (cur.name || 'Untitled') + '"? Your other designs stay.')) return;
  delete S.docs[S.docId]; S.docId = null;
  const next = Object.values(S.docs).sort((a, b) => (b.updated || 0) - (a.updated || 0))[0];
  openDoc(next.id); toast('Deleted');
}


/* ---------------- renderer / scene ---------------- */
const cv = $('#cv'), wrap = $('#vpwrap');
const renderer = new T.WebGLRenderer({ canvas: cv, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2)); renderer.outputEncoding = T.sRGBEncoding; renderer.toneMapping = T.ACESFilmicToneMapping; renderer.toneMappingExposure = .88; renderer.shadowMap.enabled = true; renderer.shadowMap.type = T.PCFSoftShadowMap;
const scene = new T.Scene(), camera = new T.PerspectiveCamera(30, 1, 5, 40000); camera.up.set(0, 0, 1);
const controls = new T.OrbitControls(camera, cv); controls.enableDamping = true; controls.dampingFactor = .12; controls.screenSpacePanning = true; controls.enablePan = true; controls.panSpeed = 1.1; controls.mouseButtons = { LEFT: T.MOUSE.ROTATE, MIDDLE: T.MOUSE.PAN, RIGHT: T.MOUSE.PAN }; controls.touches = { ONE: T.TOUCH.ROTATE, TWO: T.TOUCH.DOLLY_PAN }; controls.addEventListener('change', () => { S.need = true; });
const root = new T.Group(); scene.add(root);
scene.add(new T.HemisphereLight(0xffffff, 0x8a8478, .55));
const sun = new T.DirectionalLight(0xfff4e6, .95); sun.position.set(-1400, -2200, 2600); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); const sc_ = sun.shadow.camera; sc_.left = -1400; sc_.right = 1400; sc_.top = 1400; sc_.bottom = -1400; sc_.near = 500; sc_.far = 7000; sun.shadow.bias = -.0004; sun.shadow.normalBias = 1.5; scene.add(sun);
const fill = new T.DirectionalLight(0xdbe6ff, .35); fill.position.set(2000, 1200, 900); scene.add(fill);
const floor = new T.Mesh(new T.PlaneGeometry(9000, 9000), new T.MeshStandardMaterial({ color: 0xc9c5be, roughness: .95, metalness: 0 })); floor.position.z = -.5; floor.receiveShadow = true; scene.add(floor);
const grid = new T.GridHelper(6000, 60, 0x77716a, 0x77716a); grid.rotation.x = Math.PI / 2; grid.position.z = 0; grid.material.transparent = true; grid.material.opacity = .13; scene.add(grid);
function makeEnv() {
  const sc = new T.Scene(), g = new T.SphereGeometry(60, 32, 16), p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) { const t = Math.max(-1, Math.min(1, p.getZ(i) / 60)); const c = t > 0 ? [.78 + .35 * t, .8 + .32 * t, .84 + .28 * t] : [.55 + .2 * t, .52 + .2 * t, .5 + .2 * t]; col.push(...c); }
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); sc.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
  [[-30, -25, 30, 26, 12], [35, -10, 22, 12, 18]].forEach(([x, y, z, w, h]) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(4, 3.8, 3.4), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); });
  const pm = new T.PMREMGenerator(renderer); scene.environment = pm.fromScene(sc, .03).texture; pm.dispose();
}
makeEnv();

/* ---------------- procedural textures ---------------- */
function rng(seed) { let s = seed; return () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296; }
function woodTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const x = c.getContext('2d'), r = rng(7);
  const g = x.createLinearGradient(0, 0, 0, 1024); g.addColorStop(0, '#a47652'); g.addColorStop(.5, '#9a6e4b'); g.addColorStop(1, '#a67955'); x.fillStyle = g; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 520; i++) { const y = r() * 1024, a = .05 + r() * .22, dark = r() > .45, w = .5 + r() * 2.4, amp = 1 + r() * 7, f = .004 + r() * .012, ph = r() * 6;
    x.strokeStyle = dark ? `rgba(70,40,22,${a * .8})` : `rgba(225,180,135,${a * .7})`; x.lineWidth = w; x.beginPath();
    for (let u = 0; u <= 1024; u += 16) { const yy = y + Math.sin(u * f + ph) * amp + Math.sin(u * f * 2.7 + ph * 2) * amp * .35; u ? x.lineTo(u, yy) : x.moveTo(u, yy); } x.stroke(); }
  for (let i = 0; i < 6; i++) { const y = r() * 1024, h = 30 + r() * 80; const gg = x.createLinearGradient(0, y - h, 0, y + h); gg.addColorStop(0, 'rgba(30,15,8,0)'); gg.addColorStop(.5, `rgba(60,34,18,${.05 + r() * .06})`); gg.addColorStop(1, 'rgba(30,15,8,0)'); x.fillStyle = gg; x.fillRect(0, y - h, 1024, h * 2); }
  for (let i = 0; i < 1400; i++) { x.fillStyle = `rgba(25,12,6,${.06 + r() * .14})`; x.fillRect(r() * 1024, r() * 1024, 2 + r() * 9, .8); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 8; return t;
}
function marbleTexture() {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 1024; const x = c.getContext('2d'), r = rng(31);
  x.fillStyle = '#e4e1da'; x.fillRect(0, 0, 1024, 1024);
  for (let i = 0; i < 90; i++) { x.fillStyle = `rgba(190,185,175,${.02 + r() * .05})`; x.beginPath(); x.ellipse(r() * 1024, r() * 1024, 40 + r() * 160, 20 + r() * 90, r() * 3, 0, 7); x.fill(); }
  for (let v = 0; v < 34; v++) { let px = r() * 1024, py = r() * 1024, ang = r() * 6.28; const w = .8 + r() * 4, a = .22 + r() * .4; x.strokeStyle = `rgba(${95 + r() * 40},${92 + r() * 35},${88 + r() * 30},${a})`; x.lineWidth = w; x.beginPath(); x.moveTo(px, py);
    for (let k = 0; k < 90; k++) { ang += (r() - .5) * .55; px += Math.cos(ang) * 14; py += Math.sin(ang) * 14; x.lineTo(px, py); if (r() < .04) { x.stroke(); x.beginPath(); x.moveTo(px, py); x.lineWidth = w * .6; } } x.stroke(); }
  const t = new T.CanvasTexture(c); t.wrapS = t.wrapT = T.RepeatWrapping; t.encoding = T.sRGBEncoding; t.anisotropy = 8; return t;
}
const TEX = { wood: woodTexture(), marble: marbleTexture() };
Object.assign(CAD.DEFAULT_MATS, {
  matte_black: { name: 'Matte black', color: 0x222428, metal: 0, rough: .94, rho: 1200 },
  matte_white: { name: 'Matte white', color: 0xe9e9e5, metal: 0, rough: .92, rho: 1200 },
  gloss_black: { name: 'Gloss black', color: 0x17191d, metal: .08, rough: .1, rho: 1200 },
  gloss_red: { name: 'Gloss red', color: 0xb51f2b, metal: .06, rough: .12, rho: 1200 },
  metallic_chrome: { name: 'Metallic chrome', color: 0xc8d0d8, metal: .98, rough: .16, rho: 7800 },
  brushed_aluminium: { name: 'Brushed aluminium', color: 0xb8c1c9, metal: .88, rough: .48, rho: 2700 }
});

/* ---------------- materials ---------------- */
const mc = {};
function getMat(kind, key, extra) {
  const k = kind + ':' + key; if (mc[k]) return mc[k]; const spec = CAD.MATS[key] || CAD.MATS.wood; let m;
  const base = () => new T.MeshStandardMaterial({ color: spec.color, roughness: spec.rough, metalness: spec.metal, map: TEX[spec.tex] || null, envMapIntensity: .4 });
  if (kind === 'real') { m = base(); if (spec.tex === 'wood') m.color.set(spec.tint !== undefined ? spec.tint : 0xffffff); else if (spec.tex === 'marble') m.color.set(0xf2efe9); }
  else if (kind === 'flat') m = new T.MeshStandardMaterial({ color: extra, roughness: .6, metalness: 0 });
  else if (kind === 'xray') m = new T.MeshStandardMaterial({ color: 0xd6a36a, transparent: true, opacity: .18, depthWrite: false, roughness: .6 });
  else if (kind === 'ghost') m = new T.MeshStandardMaterial({ color: 0xb09070, transparent: true, opacity: .07, depthWrite: false });
  else if (kind === 'sel') { m = base(); m.emissive = new T.Color(0x1f5fff); m.emissiveIntensity = .55; if (spec.tex === 'wood') m.color.set(0xffffff); }
  else if (kind === 'hov') { m = base(); m.emissive = new T.Color(0x4a7bd8); m.emissiveIntensity = .28; }
  else if (kind === 'new') { m = base(); m.emissive = new T.Color(0xff7a00); m.emissiveIntensity = .42; if (spec.tex === 'wood') m.color.set(0xffffff); }
  m.side = S.sec.on ? T.DoubleSide : T.FrontSide; mc[k] = m; return m;
}
const edgeMat = new T.LineBasicMaterial({ color: 0x24160d, transparent: true, opacity: .42 }), edgeSel = new T.LineBasicMaterial({ color: 0x7fb0ff, transparent: true, opacity: .95 });
function geomOf(d) {
  if (d.geom) return d.geom; const m = d.mesh || (d.mesh = d.solid.mesh()); const g = new T.BufferGeometry();
  g.setAttribute('position', new T.BufferAttribute(m.pos, 3)); g.setAttribute('normal', new T.BufferAttribute(m.nor, 3)); g.setAttribute('uv', new T.BufferAttribute(m.uv, 2)); g.computeBoundingBox(); g.computeBoundingSphere();
  d.geom = g; d.edgeGeom = new T.EdgesGeometry(g, 25); return g;
}
function targetPartIds() {
  const t = S.target; if (!t) return null;
  if (t.kind === 'joint' || t.kind === 'contact') return new Set([t.cutId || t.a, t.addId || t.b].filter(Boolean));
  if (t.kind === 'part' && t.partId) return new Set([t.partId]);
  return null;
}
function matFor(R) {
  const key = R.def.solid.mat;
  if (S.sel.has(R)) return getMat('sel', key); if (S.hov === R) return getMat('hov', key);
  if (S.iso && !S.iso.has(R)) return getMat('ghost', 'wood');
  const tp = targetPartIds();
  if (tp && !tp.has(R.def.id)) return getMat('ghost', 'wood');
  if (S.mode === 'xray') return getMat('xray', 'x');
  if (S.mode === 'group') return getMat('flat', CAD.GROUPS.find(g => g.id === R.def.grp).color, R.def.grp);
  return getMat('real', key);
}


/* ---------------- spec → scene ---------------- */
let prevM = null, fillRows = null; const fillFor = () => fillRows || (fillRows = CAD.jointFill(S.M));
let targetOverlay = null;
function clearTargetOverlay() {
  if (targetOverlay) { root.remove(targetOverlay); targetOverlay = null; }
}
function disposeScene() { clearTargetOverlay(); while (root.children.length) root.remove(root.children[0]); S.R = []; S.sel.clear(); S.iso = null; S.hov = null; S.target = null; clearMeasure(); }
/* returns true when the scene was replaced */
const hist = { stack: [], i: -1, max: 50, lock: false, sig: '' };
function histSig() { try { return JSON.stringify({ s: S.spec, o: S.ov, it: S.instanceTransforms, cc: S.connectionConstraints }); } catch (e) { return String(Date.now()); } }
function pushHist() {
  if (hist.lock || !S.spec) return;
  const sig = histSig(); if (sig === hist.sig) return;
  hist.stack = hist.stack.slice(0, hist.i + 1);
  hist.stack.push({ spec: JSON.parse(JSON.stringify(S.spec)), ov: Object.assign({}, S.ov), instanceTransforms: CAD.instanceTransforms.normalize(S.instanceTransforms), connectionConstraints: CAD.connectionConstraints.normalize(S.connectionConstraints) });
  if (hist.stack.length > hist.max) hist.stack.shift();
  hist.i = hist.stack.length - 1; hist.sig = sig;
}
function restoreHist() {
  const h = hist.stack[hist.i]; if (!h) return;
  hist.lock = true;
  S.instanceTransforms = CAD.instanceTransforms.normalize(h.instanceTransforms || {}); S.connectionConstraints = CAD.connectionConstraints.normalize(h.connectionConstraints || []); loadSpec(JSON.parse(JSON.stringify(h.spec)), Object.assign({}, h.ov), true);
  setSpecText(); hist.lock = false; hist.sig = histSig();
}
function undo() { if (hist.i <= 0) return toast('Nothing to undo'); hist.i--; restoreHist(); toast('Undo'); }
function redo() { if (hist.i >= hist.stack.length - 1) return toast('Nothing to redo'); hist.i++; restoreHist(); toast('Redo'); }
function loadSpec(spec, ov, quiet) {
  const M = CAD.buildSpec(spec, ov || {});
  if (M.errors.length) {
    if (prevM) { CAD.GROUPS = prevM.groups; CAD.STEPS = prevM.steps.map(s => s.title); CAD.MATS = prevM.materials; }
    S.lastErrors = M.errors; S.lastWarnings = M.warnings; renderSpecErrors();
    if (!quiet) toast('The spec has errors: see the Spec tab');
    return false;
  }
  S.spec = spec; S.ov = ov || {}; S.instanceTransforms = CAD.instanceTransforms.normalize(S.instanceTransforms); build(M); if (!hist.lock) pushHist(); persistActive(); return true;
}
function build(M) {
  disposeScene(); Object.keys(mc).forEach(k => delete mc[k]); prevM = S.M = M; S.lastErrors = M.errors; S.lastWarnings = M.warnings; fillRows = null; S.mv = {}; S.hiddenDef.clear(); S.hiddenGrp.clear(); root.position.set(0, 0, 0);
  S.kin = { world: root }; Object.entries(M.kinematics).forEach(([k]) => { const g = new T.Group(); root.add(g); S.kin[k] = g; S.mv[k] = 0; });
  M.insts.forEach(inst => {
    const d = M.defs.get(inst.def), g = geomOf(d), mesh = new T.Mesh(g, getMat('real', d.solid.mat)), R = { inst, def: d, mesh, obj: mesh, home: inst.m.clone(), ex: V(...(inst.ex || [0, 0, 0])), anim: 1 };
    R.instanceKey = CAD.instanceTransforms.keyFor(inst); const kc = inst.kin && M.kinematics[inst.kin]; if (kc && kc.pivot) R.home.premultiply(new T.Matrix4().makeTranslation(-kc.pivot[0], -kc.pivot[1], -kc.pivot[2]));
    mesh.matrixAutoUpdate = false; mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.R = R; const ln = new T.LineSegments(d.edgeGeom, edgeMat); ln.matrixAutoUpdate = false; ln.raycast = () => { }; R.line = ln;
    const parent = S.kin[inst.kin] || root; parent.add(mesh); parent.add(ln); inst.R = R; S.R.push(R);
  });
  S.stepCur = M.steps.length - 1; S.stepping = false; stopPlay(); applyMotion(); refreshAll(); renderSpecErrors();
}
function applyTransforms() {
  const tmp = new T.Matrix4(), ev = V(0, 0, 0);
  S.R.forEach(R => { ev.copy(R.ex).multiplyScalar(S.exF); if (R.anim < 1) { const e = 1 - Math.pow(1 - R.anim, 3), dir = R.ex.lengthSq() > 1 ? R.ex.clone().normalize() : V(0, 0, 1); ev.addScaledVector(dir, 300 * (1 - e)); }
    tmp.makeTranslation(ev.x, ev.y, ev.z).multiply(R.home); const adjusted = CAD.instanceTransforms.compose(tmp, S.instanceTransforms[R.instanceKey], T); R.mesh.matrix.copy(adjusted); R.line.matrix.copy(adjusted); R.mesh.matrixWorldNeedsUpdate = true; R.line.matrixWorldNeedsUpdate = true; });
  root.updateMatrixWorld(true); if (CAD.connectionSolver) CAD.connectionSolver.solve(S.connectionConstraints, S.R, T, 6); root.updateMatrixWorld(true); S.need = true;
}
function applyMotion() {
  Object.entries(S.M.kinematics).forEach(([k, kc]) => { const g = S.kin[k], v = S.mv[k] || 0, ax = V(...kc.axis).normalize();
    if (kc.unit === 'deg') { g.position.set(...(kc.pivot || [0, 0, 0])); g.setRotationFromAxisAngle(ax, v * Math.PI / 180); } else g.position.copy(ax.multiplyScalar(v)); });
  applyTransforms();
}
const isVis = R => !(S.hiddenDef.has(R.def.id) || S.hiddenGrp.has(R.def.grp) || R.inst.step > S.stepCur);
function featOverlayBox(worldBox, kind) {
  const w = [worldBox[3] - worldBox[0], worldBox[4] - worldBox[1], worldBox[5] - worldBox[2]];
  const g = new T.BoxGeometry(Math.max(w[0], 1), Math.max(w[1], 1), Math.max(w[2], 1));
  const col = kind === 'cut' ? 0xff7a00 : (kind === 'contact' ? 0x2563eb : 0x16a34a);
  const m = new T.Mesh(g, new T.MeshBasicMaterial({ color: col, transparent: true, opacity: kind === 'contact' ? .28 : .55, depthWrite: false }));
  m.position.set((worldBox[0] + worldBox[3]) / 2, (worldBox[1] + worldBox[4]) / 2, (worldBox[2] + worldBox[5]) / 2);
  m.raycast = () => { };
  const e = new T.LineSegments(new T.EdgesGeometry(g), new T.LineBasicMaterial({ color: col })); e.raycast = () => { };
  const grp = new T.Group(); grp.add(m, e); return grp;
}
function rebuildTargetOverlay() {
  clearTargetOverlay();
  const t = S.target; if (!t || !S.M) return;
  targetOverlay = new T.Group(); targetOverlay.name = 'targetOverlay';
  if (t.kind === 'joint') {
    if (t.cutWorld) targetOverlay.add(featOverlayBox(t.cutWorld, 'cut'));
    if (t.addWorld) targetOverlay.add(featOverlayBox(t.addWorld, 'add'));
  } else if (t.kind === 'contact') {
    const c = t.center || [0, 0, 0];
    const band = [c[0] - 8, c[1] - 8, c[2] - 8, c[0] + 8, c[1] + 8, c[2] + 8];
    targetOverlay.add(featOverlayBox(band, 'contact'));
  }
  root.add(targetOverlay); S.need = true;
}
function updateVisuals() {
  S.R.forEach(R => { const v = isVis(R); R.mesh.visible = v; R.line.visible = v && S.edges && S.mode !== 'xray' && !(S.iso && !S.iso.has(R)); const mat = matFor(R); if (R.mesh.material !== mat) R.mesh.material = mat; R.line.material = S.sel.has(R) ? edgeSel : edgeMat; });
  rebuildTargetOverlay();
  S.need = true;
}
function refreshAll() { applyTransforms(); updateVisuals(); buildTree(); renderInspect(); buildSteps(); renderMotion(); renderParam(); renderLists(); renderExport(); renderReview(); }


/* ---------------- section ---------------- */
const plane = new T.Plane(new T.Vector3(0, -1, 0), 0);
function applySection() {
  const s = S.sec, n = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1] }[s.axis], sg = s.inv ? 1 : -1;
  plane.normal.set(n[0] * sg, n[1] * sg, n[2] * sg); plane.constant = -sg * s.off * (n[0] + n[1] + n[2]);
  renderer.clippingPlanes = s.on ? [plane] : []; Object.values(mc).forEach(m => { m.side = s.on ? T.DoubleSide : T.FrontSide; m.needsUpdate = true; }); S.need = true; renderMotionSection();
}

/* ---------------- picking / measure ---------------- */
const ray = new T.Raycaster(), mouse = new T.Vector2();
function pickAt(cx, cy) {
  const r = cv.getBoundingClientRect(); mouse.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, camera);
  for (const h of ray.intersectObject(root, true)) { const R = h.object.userData.R; if (!R || !R.mesh.visible) continue; if (S.iso && !S.iso.has(R)) continue; if (S.sec.on && plane.distanceToPoint(h.point) < 0) continue; return h; }
  return null;
}
function snap(h) {
  const a = h.object.geometry.attributes.position, f = h.face, p = h.point.clone(); let best = null, bd = 1e9;
  [f.a, f.b, f.c].forEach(i => { const v = V(a.getX(i), a.getY(i), a.getZ(i)).applyMatrix4(h.object.matrixWorld), dd = v.distanceTo(p); if (dd < bd) { bd = dd; best = v; } });
  return bd < Math.max(camera.position.distanceTo(p) * .012, 3) ? { p: best, snapped: true } : { p, snapped: false };
}
function hitMovePlane(cx, cy) {
  const r = cv.getBoundingClientRect(); mouse.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, camera);
  const n = { xy: [0, 0, 1], xz: [0, 1, 0], yz: [1, 0, 0] }[S.movePlane] || [0, 0, 1], pl = new T.Plane(V(...n), 0), p = V(0, 0, 0);
  pl.constant = -(n[0] * root.position.x + n[1] * root.position.y + n[2] * root.position.z);
  return ray.ray.intersectPlane(pl, p) ? p : null;
}
function applyNavMode() {
  const m = S.nav; $$('#navMode button').forEach(b => b.classList.toggle('on', b.dataset.nav === m));
  $$('#movePlane button').forEach(b => b.classList.toggle('on', b.dataset.plane === S.movePlane));
  $('#movePlane').style.display = m === 'move' ? 'inline-flex' : 'none';
  controls.enableRotate = m === 'orbit'; controls.enablePan = m !== 'move' && m !== 'part' && m !== 'rotate';
  controls.mouseButtons.LEFT = m === 'pan' ? T.MOUSE.PAN : T.MOUSE.ROTATE;
  cv.style.cursor = S.meas.on ? 'crosshair' : (m === 'pan' ? 'grab' : (m === 'move' || m === 'part') ? 'move' : m === 'rotate' ? 'grab' : '');
  const planeHint = { xy: 'floor (XY)', xz: 'front (XZ)', yz: 'side (YZ)' }[S.movePlane];
  const bl = $('#hudBL'); if (bl) bl.textContent = m === 'pan' ? 'Drag to slide the view · scroll to zoom' : m === 'move' ? 'Drag to slide the model on the ' + planeHint : m === 'part' ? 'Drag a component to reposition only that piece' : m === 'rotate' ? 'Drag left/right for Z rotation and up/down for X rotation · use Inspect for exact angles' : 'Drag to orbit · Shift-click to multi-select · Shift-drag to box-select · right-drag to pan';
}
let down = null, draggingModel = null, draggingPart = null, draggingRotate = null, marquee = null;
function hitPartPlane(cx, cy, plane) {
  const r = cv.getBoundingClientRect(); mouse.set(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1); ray.setFromCamera(mouse, camera);
  const p = V(0, 0, 0); return ray.ray.intersectPlane(plane, p) ? p : null;
}
(function () { const m = document.createElement('div'); m.id = 'marquee'; wrap.appendChild(m); })();
function partsInRect(x0, y0, x1, y1) {
  const r = cv.getBoundingClientRect(), L = Math.min(x0, x1) - r.left, Rgt = Math.max(x0, x1) - r.left, T_ = Math.min(y0, y1) - r.top, B = Math.max(y0, y1) - r.top, hit = [];
  S.R.forEach(R => { if (!R.mesh.visible) return; const c = new T.Box3().setFromObject(R.mesh).getCenter(V(0, 0, 0)).project(camera); const sx = (c.x * .5 + .5) * r.width, sy = (-c.y * .5 + .5) * r.height; if (c.z <= 1 && sx >= L && sx <= Rgt && sy >= T_ && sy <= B) hit.push(R); });
  return hit;
}
cv.addEventListener('pointerdown', e => {
  cv.focus(); down = { x: e.clientX, y: e.clientY, shift: e.shiftKey, button: e.button };
  if (e.shiftKey && S.nav === 'orbit' && e.button === 0 && !S.meas.on) { controls.enabled = false; marquee = { x0: e.clientX, y0: e.clientY }; cv.setPointerCapture(e.pointerId); return; }
  if (S.nav === 'rotate' && e.button === 0 && !S.meas.on) {
    const h = pickAt(e.clientX, e.clientY);
    if (h) {
      const R = h.object.userData.R; setSel([R]);
      const current = S.instanceTransforms[R.instanceKey] || { translation: [0,0,0], rotation: [0,0,0] };
      draggingRotate = { R, x: e.clientX, y: e.clientY, rotation0: current.rotation.slice() };
      controls.enabled = false; cv.setPointerCapture(e.pointerId);
    }
    return;
  }
  if (S.nav === 'part' && e.button === 0 && !S.meas.on) {
    const h = pickAt(e.clientX, e.clientY);
    if (h) {
      const R = h.object.userData.R; setSel([R]);
      const center = new T.Box3().setFromObject(R.mesh).getCenter(V(0, 0, 0));
      const normal = V(0, 0, 0); camera.getWorldDirection(normal);
      const plane = new T.Plane().setFromNormalAndCoplanarPoint(normal, center);
      const p = hitPartPlane(e.clientX, e.clientY, plane);
      if (p) {
        const current = S.instanceTransforms[R.instanceKey] || { translation: [0,0,0], rotation: [0,0,0] };
        draggingPart = { R, plane, p0: p.clone(), translation0: current.translation.slice() };
        controls.enabled = false; cv.setPointerCapture(e.pointerId);
      }
    }
    return;
  }
  if (S.nav === 'move' && e.button === 0 && !S.meas.on) {
    const p = hitMovePlane(e.clientX, e.clientY); if (p) {
      draggingModel = { p0: p.clone(), pos0: root.position.clone() }; controls.enabled = false; cv.setPointerCapture(e.pointerId);
    }
  }
}, true);
cv.addEventListener('pointermove', e => {
  if (marquee) {
    const box = $('#marquee'), r = wrap.getBoundingClientRect(), x = Math.min(marquee.x0, e.clientX) - r.left, y = Math.min(marquee.y0, e.clientY) - r.top;
    box.style.display = 'block'; box.style.left = x + 'px'; box.style.top = y + 'px'; box.style.width = Math.abs(e.clientX - marquee.x0) + 'px'; box.style.height = Math.abs(e.clientY - marquee.y0) + 'px'; return;
  }
  if (draggingRotate) {
    const dx = e.clientX - draggingRotate.x, dy = e.clientY - draggingRotate.y, base = draggingRotate.rotation0, step = e.shiftKey ? 15 : 1;
    const snapAngle = value => Math.round(value / step) * step;
    S.instanceTransforms = CAD.instanceTransforms.set(S.instanceTransforms, draggingRotate.R.instanceKey, 'rotation', [snapAngle(base[0] - dy * 0.8), base[1], snapAngle(base[2] + dx * 0.8)]);
    applyTransforms(); return;
  }
  if (draggingPart) {
    const p = hitPartPlane(e.clientX, e.clientY, draggingPart.plane); if (!p) return;
    const d = p.clone().sub(draggingPart.p0), base = draggingPart.translation0;
    S.instanceTransforms = CAD.instanceTransforms.set(S.instanceTransforms, draggingPart.R.instanceKey, 'translation', [base[0] + d.x, base[1] + d.y, base[2] + d.z]);
    applyTransforms(); return;
  }
  if (!draggingModel) return; const p = hitMovePlane(e.clientX, e.clientY); if (!p) return;
  const d = p.clone().sub(draggingModel.p0); root.position.copy(draggingModel.pos0).add(d); S.need = true;
});
cv.addEventListener('pointerup', e => {
  if (marquee) {
    const hits = partsInRect(marquee.x0, marquee.y0, e.clientX, e.clientY); $('#marquee').style.display = 'none';
    const moved = Math.hypot(e.clientX - marquee.x0, e.clientY - marquee.y0) > 6; marquee = null; controls.enabled = true; down = null;
    if (moved) { const n = new Set(S.sel); hits.forEach(R => n.add(R)); setSel([...n]); } return;
  }
  if (draggingRotate) {
    draggingRotate = null; controls.enabled = true; pushHist(); persistActive(); renderInspect(); S.need = true;
  }
  if (draggingPart) {
    draggingPart = null; controls.enabled = true; pushHist(); persistActive(); renderInspect(); S.need = true;
  }
  if (draggingModel) { draggingModel = null; controls.enabled = true; }
  if (!down) return; const mv = Math.hypot(e.clientX - down.x, e.clientY - down.y), add = down.shift || e.ctrlKey || e.metaKey; down = null; if (mv > 4) return;
  if (S.noteMode) { S.noteMode = false; const text = prompt('Write a caption or design note:'); if (text && text.trim()) { const r = wrap.getBoundingClientRect(), p = CAD.annotations.fromPixel(e.clientX-r.left,e.clientY-r.top,r.width,r.height), item = CAD.annotations.create(text,p.x,p.y,uid()); if(item){ S.annotations = CAD.annotations.normalize([...(S.annotations||[]),item]); renderAnnotations(); persistActive(); toast('Caption added'); } } return; }
  const h = pickAt(e.clientX, e.clientY);
  if (S.meas.on) { if (h) addMeasurePoint(snap(h).p); return; } if (S.nav === 'move' || S.nav === 'pan') return; if (!h) { if (!add) { clearTarget(); setSel([]); } return; }
  const R = h.object.userData.R;
  if (!add && S.M && typeof CAD.resolveJointTarget === 'function') {
    const jt = CAD.resolveJointTarget(S.M, h.point, 12);
    if (jt) { setTarget(jt); return; }
  }
  clearTarget(true); if (add) { const n = new Set(S.sel); n.has(R) ? n.delete(R) : n.add(R); setSel([...n]); } else setSel([R]);
});
let hovT = 0, hovJoint = null;
cv.addEventListener('pointermove', e => {
  if (e.buttons || marquee || draggingModel) { hideTip(); return; } const now = performance.now(); if (now - hovT < 40) return; hovT = now;
  const h = pickAt(e.clientX, e.clientY), R = h ? h.object.userData.R : null; if (R !== S.hov) { S.hov = R; updateVisuals(); }
  hovJoint = (h && S.M && CAD.resolveJointTarget) ? CAD.resolveJointTarget(S.M, h.point, 12) : null;
  const tip = $('#tip'), r = wrap.getBoundingClientRect();
  if (S.meas.on && h) { const s = snap(h); tip.style.display = 'block'; tip.style.left = (e.clientX - r.left + 14) + 'px'; tip.style.top = (e.clientY - r.top + 14) + 'px'; tip.textContent = (s.snapped ? 'Vertex ' : 'Surface ') + s.p.toArray().map(inch).join(', '); }
  else if (hovJoint && !S.meas.on) {
    tip.style.display = 'block'; tip.style.left = Math.min(r.width - 320, e.clientX - r.left + 14) + 'px'; tip.style.top = (e.clientY - r.top + 14) + 'px';
    const a = esc(hovJoint.cutName || hovJoint.aName || hovJoint.cutId), b = esc(hovJoint.addName || hovJoint.bName || hovJoint.addId);
    tip.innerHTML = hovJoint.kind === 'contact'
      ? `<b>Unlabeled contact</b><br><span style="color:var(--dim)">${a} ↔ ${b} · click to target</span>`
      : `<b>${esc(CAD.jointMethodLabel(hovJoint.method))}</b><br><span style="color:var(--dim)">${a} ↔ ${b}${hovJoint.label ? ' · ' + esc(note(hovJoint.label)) : ''}</span>`;
  }
  else if (R && !S.meas.on) { tip.style.display = 'block'; tip.style.left = Math.min(r.width - 290, e.clientX - r.left + 14) + 'px'; tip.style.top = (e.clientY - r.top + 14) + 'px'; tip.innerHTML = `<b>${esc(R.def.name)}</b><br><span style="color:var(--dim)">${esc(gname(R.def.grp))}${R.def.qty > 1 ? ' · #' + R.inst.qtyIdx + ' of ' + R.def.qty : ''}</span>`; }
  else hideTip();
});
cv.addEventListener('pointerleave', () => { hideTip(); hovJoint = null; if (S.hov) { S.hov = null; updateVisuals(); } });

/* Two-finger touch gestures: empty canvas pans/rotates/zooms the camera; selected part twists in place. */
const touchPoints = new Map(); let touchGesture = null;
function touchPair() { const a=[...touchPoints.values()]; if(a.length<2)return null; return {x:(a[0].x+a[1].x)/2,y:(a[0].y+a[1].y)/2,dist:Math.hypot(a[1].x-a[0].x,a[1].y-a[0].y),angle:Math.atan2(a[1].y-a[0].y,a[1].x-a[0].x)}; }
cv.addEventListener('pointerdown',e=>{
  if(e.pointerType!=='touch')return;
  touchPoints.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(touchPoints.size===2){
    down=null;
    const p=touchPair(); touchGesture={...p, target: S.sel.size===1?[...S.sel][0]:null, rotation: S.sel.size===1?(S.instanceTransforms[[...S.sel][0].instanceKey]?.rotation||[0,0,0]).slice():null};
    controls.enabled=false; e.preventDefault(); e.stopImmediatePropagation();
  }
},true);
cv.addEventListener('pointermove',e=>{
  if(e.pointerType!=='touch'||!touchPoints.has(e.pointerId))return;
  touchPoints.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(touchPoints.size<2||!touchGesture)return;
  const p=touchPair(),g=touchGesture,dx=p.x-g.x,dy=p.y-g.y,scale=Math.max(.001,p.dist/(g.dist||1)),turn=p.angle-g.angle;
  if(g.target){
    const current=(S.instanceTransforms[g.target.instanceKey]?.rotation||[0,0,0]).slice(),deg=turn*180/Math.PI;
    S.instanceTransforms=CAD.instanceTransforms.set(S.instanceTransforms,g.target.instanceKey,'rotation',[current[0]+dy*.55,current[1]+dx*.55,current[2]+deg]);
    applyTransforms();
  } else {
    const right=V(1,0,0).applyQuaternion(camera.quaternion),up=V(0,1,0).applyQuaternion(camera.quaternion);
    const panScale=Math.max(camera.position.distanceTo(controls.target),1)*.0018;
    const shift=right.multiplyScalar(-dx*panScale).add(up.multiplyScalar(dy*panScale));
    camera.position.add(shift); controls.target.add(shift);
    const offset=camera.position.clone().sub(controls.target).applyAxisAngle(camera.getWorldDirection(V(0,0,0)), -turn);
    offset.multiplyScalar(1/scale); camera.position.copy(controls.target).add(offset); camera.lookAt(controls.target);
    controls.update();
  }
  touchGesture={...p,target:g.target,rotation:g.rotation}; S.need=true;
  e.preventDefault(); e.stopImmediatePropagation();
},true);
function endTouchGesture(e){
  if(e.pointerType!=='touch')return;
  touchPoints.delete(e.pointerId);
  if(touchGesture) down=null;
  if(touchGesture && touchPoints.size<2){
    if(touchGesture.target){pushHist();persistActive();renderInspect();}
    touchGesture=null;controls.enabled=true;S.need=true;
  }
}
cv.addEventListener('pointerup',endTouchGesture,true);
cv.addEventListener('pointercancel',endTouchGesture,true);

function hideTip() { $('#tip').style.display = 'none'; }
function clearTarget(skipSel) {
  if (!S.target) return;
  S.target = null; clearTargetOverlay();
  if (!skipSel) updateVisuals();
  else { /* selection will refresh visuals */ }
  if ($('#aiBox').classList.contains('open')) syncAIFocus();
}
function setTarget(t) {
  S.target = t;
  const ids = [t.cutId || t.a, t.addId || t.b].filter(Boolean);
  const list = S.R.filter(R => ids.indexOf(R.def.id) >= 0);
  S.sel = new Set(list.length ? list : S.sel);
  updateVisuals(); syncTreeSel(); renderInspect();
  if ($('#aiBox').classList.contains('open')) syncAIFocus();
  if (CAD.analytics) CAD.analytics.capture('joint_targeted', {
    kind: t.kind, method: t.method || null,
    runId: (S.lastRun && S.lastRun.runId) || null
  });
  toast(t.kind === 'contact' ? 'Targeted unlabeled contact — pick a joinery type' : 'Targeted joint: ' + CAD.jointMethodLabel(t.method));
}
function setSel(list) { if (!list.length) clearTarget(true); else if (S.target && S.target.kind !== 'part') { /* keep joint target if mates still selected */ const ids = new Set(list.map(R => R.def.id)); const need = targetPartIds(); if (need && [...need].some(id => !ids.has(id))) S.target = null; }
  S.sel = new Set(list); updateVisuals(); syncTreeSel(); renderInspect(); if ($('#aiBox').classList.contains('open')) syncAIFocus(); }
function selectDef(id, add) { clearTarget(true); const l = S.R.filter(R => R.def.id === id); if (add) { const n = new Set(S.sel); l.forEach(R => n.add(R)); setSel([...n]); } else setSel(l); }
function selectedPartIds() { return [...new Set([...S.sel].map(R => R.def.id))]; }
function focusJointPayload() {
  const t = S.target; if (!t || (t.kind !== 'joint' && t.kind !== 'contact')) return null;
  return {
    kind: t.kind,
    cutId: t.cutId || t.a, addId: t.addId || t.b,
    cutName: t.cutName || t.aName, addName: t.addName || t.bName,
    cutTag: t.cutTag || null, addTag: t.addTag || null,
    label: t.label || null, method: t.method || null,
    requestedMethod: t.requestedMethod || null,
    size: t.size || null
  };
}
function applyMaterial(matKey) {
  const ids = selectedPartIds(); if (!ids.length) return toast('Select one or more parts first');
  if (!S.spec.materials) S.spec.materials = {};
  const base = CAD.DEFAULT_MATS[matKey];
  if (!S.spec.materials[matKey]) S.spec.materials[matKey] = base ? Object.assign({ base: matKey }, { name: base.name }) : { base: matKey };
  (S.spec.parts || []).forEach(p => { if (ids.includes(p.id)) p.material = matKey; });
  const keep = new Set(ids); loadSpec(S.spec, S.ov, true); setSpecText(); setSel(S.R.filter(R => keep.has(R.def.id))); toast('Material set on ' + ids.length + ' part type(s): ' + ((CAD.DEFAULT_MATS[matKey] || {}).name || matKey));
}
function applyCustomColor(hex) {
  const ids = selectedPartIds(); if (!ids.length) return toast('Select one or more parts first');
  const value = String(hex || '').replace('#', '').slice(0, 6);
  if (!/^[0-9a-f]{6}$/i.test(value)) return toast('Choose a valid colour');
  const key = 'custom_' + value.toLowerCase();
  S.spec.materials = S.spec.materials || {};
  S.spec.materials[key] = { base: 'paint', name: 'Custom #' + value.toUpperCase(), color: parseInt(value, 16), metal: 0, rough: .55 };
  (S.spec.parts || []).forEach(p => { if (ids.includes(p.id)) p.material = key; });
  const keep = new Set(ids); loadSpec(S.spec, S.ov, true); setSpecText(); setSel(S.R.filter(R => keep.has(R.def.id)));
  toast('Custom colour applied');
}
function bindCustomColor() { const input = $('#p-insp [data-custom-color]'); if (input) input.onchange = () => applyCustomColor(input.value); }
const NX_ELECTRICAL_VECTOR_PATHS = {
 battery:'<path d="M3 12H15M15 5V19M21 8V16M21 12H45"/>',
 cell:'<path d="M3 12H19M19 7V17M27 4V20M27 12H45"/>',
 'ac-source':'<path d="M3 12H13M35 12H45"/><circle cx="24" cy="12" r="11"/><path d="M15 12Q19 3 24 12T33 12"/>',
 'dc-source':'<path d="M3 12H13M35 12H45"/><circle cx="24" cy="12" r="11"/><path d="M17 9H31M17 15H31"/>',
 earth:'<path d="M24 2V11M12 11H36M16 16H32M20 21H28"/>',
 ground:'<path d="M24 2V11M12 11H36M16 16H32M20 21H28"/>',
 chassis:'<path d="M24 2V11M8 11H40M12 16H36M16 21H32"/>',
 switch:'<path d="M2 12H14M34 12H46M14 12L31 3"/><circle cx="14" cy="12" r="2"/><circle cx="34" cy="12" r="2"/>',
 'closed-switch':'<path d="M2 12H14M34 12H46M14 12H34"/><circle cx="14" cy="12" r="2"/><circle cx="34" cy="12" r="2"/>',
 fuse:'<path d="M2 12H12M36 12H46"/><rect x="12" y="6" width="24" height="12"/>',
 resistor:'<path d="M2 12H9L13 6L19 18L25 6L31 18L35 12H46"/>',
 'variable-resistor':'<path d="M2 12H9L13 6L19 18L25 6L31 18L35 12H46M15 22L31 2"/>',
 capacitor:'<path d="M2 12H20M20 3V21M28 3V21M28 12H46"/>',
 'polar-capacitor':'<path d="M2 12H20M20 3V21M29 3Q37 12 29 21M29 12H46"/>',
 inductor:'<path d="M2 12H7C7 2 17 2 17 12C17 2 27 2 27 12C27 2 37 2 37 12H46"/>',
 diode:'<path d="M2 12H15M33 12H46M15 4L33 12L15 20Z M33 3V21"/>',
 led:'<path d="M2 12H15M33 12H46M15 4L33 12L15 20Z M33 3V21M25 5L32 0M29 0H32V4"/>',
 lamp:'<path d="M2 12H12M36 12H46"/><circle cx="24" cy="12" r="12"/><path d="M16 4L32 20M32 4L16 20"/>',
 motor:'<path d="M2 12H12M36 12H46"/><circle cx="24" cy="12" r="12"/><text x="24" y="16" text-anchor="middle" font-size="12" fill="currentColor" stroke="none">M</text>',
 junction:'<path d="M24 1V23M2 12H46"/><circle cx="24" cy="12" r="3" fill="currentColor"/>',
 crossing:'<path d="M2 3L46 21M2 21L46 3"/>',
 'no-connect':'<path d="M2 12H46M17 5L31 19M31 5L17 19"/>',
 antenna:'<path d="M24 22V10M12 2Q24 -3 36 2M17 7Q24 3 31 7"/>',
 voltmeter:'<path d="M2 12H12M36 12H46"/><circle cx="24" cy="12" r="12"/><text x="24" y="16" text-anchor="middle" font-size="12" fill="currentColor" stroke="none">V</text>',
 ammeter:'<path d="M2 12H12M36 12H46"/><circle cx="24" cy="12" r="12"/><text x="24" y="16" text-anchor="middle" font-size="12" fill="currentColor" stroke="none">A</text>'
};
function electricalSymbolSvg(id){
 const drawing=NX_ELECTRICAL_VECTOR_PATHS[id]||'<rect x="8" y="3" width="32" height="18" rx="2"/><text x="24" y="16" text-anchor="middle" font-size="10" fill="currentColor" stroke="none">SYM</text>';
 return '<svg class="nxElecVector" viewBox="0 0 48 24" role="img" aria-label="Electrical schematic symbol" xmlns="http://www.w3.org/2000/svg">'+drawing+'</svg>';
}
function renderAnnotations() {
  const layer = $('#annotationLayer'); if (!layer) return;
  S.annotations = CAD.annotations.normalize(S.annotations || []);
  const materialRows=S.annotations.filter(n=>n.type==='material'&&n.x2!=null&&n.y2!=null);
  layer.innerHTML = '<svg class="nxMaterialArrows" viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none"><defs><marker id="nxArrowHead" markerWidth="5" markerHeight="5" refX="4" refY="2.5" orient="auto"><path d="M0,0 L5,2.5 L0,5 z" fill="#e0a52b"/></marker></defs>'+materialRows.map(n=>'<line x1="'+n.x+'" y1="'+n.y+'" x2="'+n.x2+'" y2="'+n.y2+'" stroke="#e0a52b" stroke-width=".45" vector-effect="non-scaling-stroke" marker-end="url(#nxArrowHead)"/>').join('')+'</svg>'+
  S.annotations.filter(n=>n.type==='electrical').map(n=>'<div class="nxCaption nxElectricalLabel" data-note-id="'+esc(n.id)+'" style="left:'+n.x+'%;top:'+n.y+'%">'<span class="nxElecRotWrap" style="transform:rotate('+((Number(n.rotation)||0)%360)+'deg)">'+electricalSymbolSvg(n.symbolId||'')+'</span><span>'+esc(n.text)+'</span><button type="button" aria-label="Rotate symbol" title="Rotate 45 degrees" data-note-rotate="'+esc(n.id)+'">↻</button><button type="button" aria-label="Delete symbol" data-note-delete="'+esc(n.id)+'">×</button></div>').join('')+
  S.annotations.filter(n=>n.type==='material'&&n.x2!=null&&n.y2!=null).map(n=>'<div class="nxCaption nxMaterialLabel" data-note-id="'+esc(n.id)+'" style="left:'+n.x+'%;top:'+n.y+'%"><span>'+esc(n.text)+'</span><button type="button" aria-label="Delete note" data-note-delete="'+esc(n.id)+'">×</button></div>').join('')+
  S.annotations.filter(n=>n.type!=='electrical'&&(n.type!=='material'||n.x2==null||n.y2==null)).map(n=>'<div class="nxCaption" data-note-id="'+esc(n.id)+'" style="left:'+n.x+'%;top:'+n.y+'%"><span>'+esc(n.text)+'</span><button type="button" aria-label="Delete note" data-note-delete="'+esc(n.id)+'">×</button></div>').join('');
  layer.querySelectorAll('.nxMaterialLabel').forEach(el=>{el.style.position='absolute';el.style.transform='translate(-50%,-50%)';el.style.pointerEvents='auto';el.title='Tap then drag to change the arrow endpoint';el.addEventListener('click',e=>{if(e.target.closest('[data-note-delete]'))return;e.stopPropagation();startMaterialArrow(el.dataset.noteId);});});
  layer.querySelectorAll('.nxElectricalLabel').forEach(el=>{
    el.title='Drag to reposition. Use ↻ to rotate the symbol.';
    el.addEventListener('pointerdown',e=>{
      if(e.target.closest('button'))return;
      e.preventDefault();e.stopPropagation();
      const r=layer.getBoundingClientRect(),startX=e.clientX,startY=e.clientY,baseX=parseFloat(el.style.left)||0,baseY=parseFloat(el.style.top)||0;
      const move=ev=>{const x=baseX+(ev.clientX-startX)/r.width*100,y=baseY+(ev.clientY-startY)/r.height*100;el.style.left=Math.max(0,Math.min(100,x))+'%';el.style.top=Math.max(0,Math.min(100,y))+'%';};
      const up=ev=>{move(ev);document.removeEventListener('pointermove',move);document.removeEventListener('pointerup',up);const n=S.annotations.find(x=>x.id===el.dataset.noteId);if(n){n.x=Math.max(0,Math.min(100,parseFloat(el.style.left)));n.y=Math.max(0,Math.min(100,parseFloat(el.style.top)));persistActive();}};
      document.addEventListener('pointermove',move);document.addEventListener('pointerup',up,{once:true});
    });
  });
  layer.querySelectorAll('[data-note-rotate]').forEach(b=>b.onclick=e=>{
    e.stopPropagation();const n=S.annotations.find(x=>x.id===b.dataset.noteRotate);if(!n)return;n.rotation=((Number(n.rotation)||0)+45)%360;renderAnnotations();persistActive();
  });
  layer.querySelectorAll('[data-note-delete]').forEach(b => b.onclick = e => {
    e.stopPropagation(); S.annotations = CAD.annotations.remove(S.annotations, b.dataset.noteDelete);
    renderAnnotations(); persistActive();
  });
}
function applyDotCalibration(measuredMm, enteredMm) {
  const factor = CAD.measurement.calibrationFactor(measuredMm, enteredMm);
  if (factor === null) return toast('That calibration scale is outside the supported range');
  const scaled = CAD.scaleSpec(S.spec, factor, factor, factor);
  (scaled.parts || []).forEach(p => (p.instances || []).forEach(inst => {
    if (Array.isArray(inst.ex) && inst.ex.length >= 3) inst.ex = inst.ex.slice(0, 3).map(v => typeof v === 'number' ? v * factor : v);
  }));
  Object.keys(scaled.params || {}).forEach(k => { if (typeof scaled.params[k] === 'number') scaled.params[k] *= factor; });
  const transforms = CAD.instanceTransforms.normalize(S.instanceTransforms);
  Object.keys(transforms).forEach(k => { transforms[k].translation = transforms[k].translation.map(v => v * factor); });
  const constraints = CAD.connectionConstraints.normalize(S.connectionConstraints).map(row => {
    ['anchorA', 'anchorB'].forEach(k => { if (Array.isArray(row[k])) row[k] = row[k].map(v => v * factor); });
    return row;
  });
  const overrides = Object.assign({}, S.ov);
  Object.keys(overrides).forEach(k => { if (typeof overrides[k] === 'number') overrides[k] *= factor; });
  pushHist();
  const oldTransforms = S.instanceTransforms, oldConstraints = S.connectionConstraints;
  S.instanceTransforms = transforms; S.connectionConstraints = constraints;
  if (!loadSpec(scaled, overrides, true)) { S.instanceTransforms = oldTransforms; S.connectionConstraints = oldConstraints; return toast('Calibration could not be applied. The original model is unchanged.'); }
  setSpecText(); persistActive(); clearMeasure(); viewNow('iso');
  toast('Model calibrated ×' + factor.toFixed(4) + '. Dimensions have been rescaled.');
}
function clearMeasure() { S.meas.objs.forEach(o => scene.remove(o)); S.meas.objs = []; S.meas.pts = []; const l = $('#mlabel'); if (l) l.style.display = 'none'; }
function addMeasurePoint(p) {
  if (S.meas.pts.length >= 2) clearMeasure(); S.meas.pts.push(p.clone());
  const m = new T.Mesh(new T.SphereGeometry(Math.max(2.5, camera.position.distanceTo(p) * .005), 12, 10), new T.MeshBasicMaterial({ color: 0xffd400, depthTest: false })); m.position.copy(p); m.renderOrder = 10; scene.add(m); S.meas.objs.push(m);
  if (S.meas.pts.length === 2) { const [a, b] = S.meas.pts, ln = new T.Line(new T.BufferGeometry().setFromPoints([a, b]), new T.LineBasicMaterial({ color: 0xffd400, depthTest: false })); ln.renderOrder = 10; scene.add(ln); S.meas.objs.push(ln);
    const d = b.clone().sub(a); S.meas.txt = `${inch(d.length())}   ΔX ${inch(d.x)}  ΔY ${inch(d.y)}  ΔZ ${inch(d.z)}`; S.meas.mid = a.clone().add(b).multiplyScalar(.5); placeMeasureLabel();
    if (CAD.editions && CAD.editions.has('dimensionGenerator')) { const raw = prompt('Enter the real-world distance between these points (for example 250 mm or 9 7/8 in):'); if (raw !== null && String(raw).trim()) { const actual = parseShopLength(raw); if (Number.isFinite(actual) && actual > 0) applyDotCalibration(d.length(), actual); else toast('Enter a valid measurement, such as 250 mm or 9 7/8 in'); } } }
  S.need = true;
}
function placeMeasureLabel() {
  const l = $('#mlabel'); if (S.meas.pts.length < 2) { l.style.display = 'none'; return; } const v = S.meas.mid.clone().project(camera), r = wrap.getBoundingClientRect(); if (v.z > 1) { l.style.display = 'none'; return; }
  l.style.display = 'block'; l.textContent = S.meas.txt; l.style.left = ((v.x * .5 + .5) * r.width - l.offsetWidth / 2) + 'px'; l.style.top = ((-v.y * .5 + .5) * r.height - 30) + 'px';
}

/* ---------------- camera ---------------- */
let tween = null;
function tweenCam(pos, tgt, ms) { tween = { p0: camera.position.clone(), t0: controls.target.clone(), p1: pos, t1: tgt, t: performance.now(), d: ms || 450 }; S.need = true; }
function sceneBox() { const b = new T.Box3(); S.R.forEach(R => { if (R.mesh.visible) b.union(new T.Box3().setFromObject(R.mesh)); }); return b.isEmpty() ? new T.Box3(V(-700, -200, 0), V(700, 200, 850)) : b; }
function viewTo(name) {
  if (name === 'iso') root.position.set(0, 0, 0);
  const b = sceneBox(), c = b.getCenter(V(0, 0, 0)), r = b.getSize(V(0, 0, 0)).length() / 2, d = r / Math.tan(camera.fov * Math.PI / 360) * .98 * (camera.aspect < 1 ? 1.5 : 1);
  const dirs = { iso: [.7, -1, .52], front: [0, -1, .1], right: [1, 0, .1], top: [0, -.001, 1], back: [0, 1, .1], left: [-1, 0, .1] }, v = V(...dirs[name]).normalize(); tweenCam(c.clone().addScaledVector(v, d), c, 520);
}
function fitView() {
  if (S.sel.size) return focusSel();
  const b = sceneBox(), c = b.getCenter(V(0, 0, 0)), r = Math.max(40, b.getSize(V(0, 0, 0)).length() / 2);
  const d = r / Math.tan(camera.fov * Math.PI / 360) * 1.08 * (camera.aspect < 1 ? 1.5 : 1);
  let dir = camera.position.clone().sub(controls.target); if (dir.lengthSq() < 1e-6) return viewTo('iso');
  tweenCam(c.clone().addScaledVector(dir.normalize(), d), c, 450);
}
function focusSel() {
  if (!S.sel.size) return fitView(); const b = new T.Box3(); S.sel.forEach(R => b.union(new T.Box3().setFromObject(R.mesh)));
  const c = b.getCenter(V(0, 0, 0)), r = Math.max(50, b.getSize(V(0, 0, 0)).length() / 2), d = r / Math.tan(camera.fov * Math.PI / 360) * 1.6, dir = camera.position.clone().sub(controls.target).normalize(); tweenCam(c.clone().addScaledVector(dir, d), c, 450);
}

/* ---------------- tree ---------------- */
function buildTree() {
  const tree = $('#tree'); tree.innerHTML = ''; const q = S.q.toLowerCase();
  CAD.GROUPS.forEach(g => {
    const defs = [...S.M.defs.values()].filter(d => d.grp === g.id && d.qty > 0 && (!q || (d.name + ' ' + d.id + ' ' + (d.spec || '')).toLowerCase().includes(q))).sort((a, b) => a.name.localeCompare(b.name)); if (!defs.length) return;
    const n = defs.reduce((s, d) => s + d.qty, 0), col = S.collapsed.has(g.id) && !q, wg = document.createElement('div'); wg.className = 'g';
    const h = document.createElement('div'); h.className = 'gh';
    h.innerHTML = `<span class="eye ${S.hiddenGrp.has(g.id) ? 'off' : ''}" data-g="${g.id}">●</span><span class="dot" style="background:#${g.color.toString(16).padStart(6, '0')}"></span><span>${col ? '▸' : '▾'} ${esc(g.name)}</span><span class="cnt">${defs.length} · ${n}×</span>`;
    h.addEventListener('click', e => {
      if (e.target.classList.contains('eye')) { S.hiddenGrp.has(g.id) ? S.hiddenGrp.delete(g.id) : S.hiddenGrp.add(g.id); updateVisuals(); buildTree(); return; }
      const parts = S.R.filter(R => R.def.grp === g.id);
      if (e.shiftKey || e.metaKey || e.ctrlKey) {
        const n = new Set(S.sel); parts.forEach(R => n.add(R)); setSel([...n]);
        return;
      }
      if (e.detail === 2) { setSel(parts); return; }
      col ? S.collapsed.delete(g.id) : S.collapsed.add(g.id); buildTree();
    });
    wg.appendChild(h);
    if (!col) defs.forEach(d => { const r = document.createElement('div'); r.className = 'pr'; r.dataset.id = d.id;
      r.innerHTML = `<span class="eye ${S.hiddenDef.has(d.id) ? 'off' : ''}">●</span><span class="nm" title="${esc(d.name)}">${esc(d.name)}</span><span class="q">${d.qty}×</span>`;
      r.addEventListener('click', e => { if (e.target.classList.contains('eye')) { S.hiddenDef.has(d.id) ? S.hiddenDef.delete(d.id) : S.hiddenDef.add(d.id); updateVisuals(); e.target.classList.toggle('off'); return; } selectDef(d.id, e.ctrlKey || e.metaKey || e.shiftKey); });
      r.addEventListener('dblclick', focusSel); wg.appendChild(r); });
    tree.appendChild(wg);
  });
  if (!tree.children.length) {
    const empty = document.createElement('div'); empty.className = 'card'; empty.style.margin = '8px';
    empty.textContent = 'Empty design — generate from a picture or edit the Spec tab.';
    tree.appendChild(empty);
  }
  syncTreeSel();
}
function syncTreeSel() { const ids = new Set([...S.sel].map(R => R.def.id)); $$('.pr').forEach(r => r.classList.toggle('sel', ids.has(r.dataset.id))); }


/* ---------------- inspector ---------------- */
function renderInspect() {
  const el = $('#p-insp'), M = S.M; if (!M) return;
  if (!S.sel.size) {
    if (!M.insts.length) {
      el.innerHTML = `<h3>${esc(M.meta.name)}</h3>
        <div class="card"><b>First run</b> ${esc(M.meta.description || 'Start with an inspiration image and make it buildable.')} Choose the size you want to build so the cut list matches your project.</div>
        <div class="grid2" style="margin-top:8px">
          <button type="button" class="btn pri" id="inspCreate">Upload image…</button>
          <button type="button" class="btn" id="inspDrawing">Drawing + dims…</button>
        </div>
        <div class="card" style="margin-top:8px;font-size:12px;color:var(--dim)">Shop-grade is the default Create path. Switch to Classic under Run mode if you only need a fast shape. Paste an image anytime, or open an example from the design menu.</div>`;
      const goCreate = (mode) => { S.aiMode = mode; S.aiPanel = 'create'; openAI('create'); };
      const c = $('#inspCreate'); if (c) c.onclick = () => goCreate('photo');
      const d = $('#inspDrawing'); if (d) d.onclick = () => goCreate('drawing');
      return;
    }
    let mass = 0; const byMat = {}; M.insts.forEach(i => { const d = M.defs.get(i.def); mass += d.mass; const k = (CAD.MATS[d.solid.mat] || {}).name || d.solid.mat; byMat[k] = (byMat[k] || 0) + d.mass; });
    const scope = CAD.shop ? CAD.shop.scopeBannerHtml() : '';
    el.innerHTML = `<h3>${esc(M.meta.name)}</h3>${scope}${M.meta.description ? `<div class="card">${esc(M.meta.description)}</div>` : ''}<div class="kv"><span>Overall size</span><span>${inch3(M.size)}</span><span>Part types / pieces</span><span>${M.defs.size} / ${M.insts.length}</span><span>Weight (est.)</span><span>${lb(mass)}</span>${Object.entries(byMat).map(([k, v]) => `<span>${esc(k)}</span><span>${lb(v)}</span>`).join('')}</div>
      ${feedbackCardHtml()}
      ${S.ai.inventory ? `<h3>Picture inventory</h3><div class="card">${esc(CAD.vision.summarizeInventory(S.ai.inventory) || 'Captured')}${S.ai.inventory.notes ? '<br>' + esc(S.ai.inventory.notes) : ''}</div>` : ''}
      ${S.ai.reasoning ? `<h3>AI thought process</h3><div class="card">${esc(S.ai.reasoning)}</div>` : ''}
      ${M.meta.assumptions.length ? `<h3>Assumptions</h3><div class="card">${M.meta.assumptions.map(a => '• ' + esc(a)).join('<br>')}</div>` : ''}${S.lastWarnings.length ? `<div class="card warn"><b>Warnings</b>${S.lastWarnings.slice(0, 6).map(esc).join('<br>')}</div>` : ''}
      <div class="card"><b>How to use</b>Click a part — or a <b>connection</b> (joint) — to inspect. Joint targets open joinery-type chips for Revise. Ship tab exports STL and the build guide.</div>`;
    bindFeedbackCard();
    return;
  }
  if (S.target && (S.target.kind === 'joint' || S.target.kind === 'contact')) {
    const t = S.target, method = t.method || 'joint';
    const a = esc(t.cutName || t.aName || t.cutId), b = esc(t.addName || t.bName || t.addId);
    const chips = (CAD.JOINT_METHODS || []).map(m =>
      `<button type="button" class="btn sm jchip${m.id === method ? ' on' : ''}" data-jm="${esc(m.id)}" title="${esc(m.label)}">${esc(m.label)}</button>`
    ).join('');
    const pair = [t.cutId || t.a, t.addId || t.b].sort().join('|');
    const saved = S.connectionConstraints.find(c => t.aKey && t.bKey ? c.aKey===t.aKey && c.bKey===t.bKey : [c.a,c.b].sort().join('|') === pair);
    const types = CAD.connectionConstraints.TYPES.map(type => '<option value="' + type + '"' + ((saved ? saved.type : 'fixed') === type ? ' selected' : '') + '>' + ({fixed:'Fixed / rigid',hinge:'Hinge / rotation',slider:'Slider / linear',clearance:'Clearance / floating'})[type] + '</option>').join('');
    el.innerHTML = `<h3>${t.kind === 'contact' ? 'Unlabeled contact' : esc(CAD.jointMethodLabel(method))}</h3>
      <div class="kv"><span>Parts</span><span>${a} ↔ ${b}</span>
      ${t.label ? `<span>Feature</span><span>${esc(note(t.label))}</span>` : ''}
      ${t.size ? `<span>Size</span><span>${esc(t.size)}</span>` : ''}
      <span>Tags</span><span>${esc([t.cutTag, t.addTag].filter(Boolean).join(' · ') || '—')}</span></div>
      <div class="card">${t.kind === 'contact'
        ? 'Geometry suggests these parts are close. Review the relationship below before recording an assembly constraint.'
        : 'Review the physical relationship below. The record is design intent and does not yet drive a motion solver.'}</div>
      <h3>Assembly constraint</h3>
      <label class="transform-field">Relationship<select id="connectionType">${types}</select></label>
      <div class="caption">${saved ? 'Saved relationship: ' + esc(saved.type) + '. Change the type and save to update it.' : 'Choose the intended relationship. This is a reviewed design constraint, not an automatically inferred joint.'}</div>
      <div class="grid2" style="margin-top:8px">
        ${['X','Y','Z'].map((axis,i)=>'<label class="transform-field">Axis '+axis+' (local)<input id="connectionAxis'+i+'" type="number" step="0.01" value="'+Number((saved&&saved.axisA||[1,0,0])[i]).toFixed(2)+'"></label>').join('')}
      </div>
      ${saved ? '<div class="grid2" style="margin-top:6px"><button type="button" class="btn sm" data-a="save-axis">Save connection axis</button><button type="button" class="btn sm danger" data-a="remove-connection">Remove relationship</button></div>' : ''}
      <button type="button" class="btn sm pri" data-a="confirm-contact" style="width:100%;margin-top:8px">${saved ? 'Update connection constraint' : 'Confirm connection relationship'}</button>
      <h3>Change joinery to</h3><div class="matrow jchips" style="display:grid;grid-template-columns:1fr 1fr;gap:6px">${chips}</div>
      <h3>Actions</h3><div class="grid2">
        <button class="btn sm" data-a="focus">Focus</button>
        <button class="btn sm" data-a="iso">Isolate</button>
        <button class="btn sm pri" data-a="aij" style="grid-column:1/3">Revise this joint…</button>
        <button class="btn sm" data-a="cleart" style="grid-column:1/3">Clear joint target</button>
      </div>`;
    bindActs();
    $$('#p-insp .jchip').forEach(b => b.onclick = () => startJointRevise(b.dataset.jm));
    return;
  }
  const first = [...S.sel][0], d = first.def, many = new Set([...S.sel].map(R => R.def.id)).size > 1;
  const matPicker = () => {
    const cur = [...new Set([...S.sel].map(R => R.def.solid.mat))];
    const btn = (k, label) => `<button type="button" class="btn sm matbtn${cur.length === 1 && cur[0] === k ? ' on' : ''}" data-mat="${esc(k)}">${esc(label)}</button>`;
    const woods = CAD.WOOD_KEYS.map(k => btn(k, (CAD.DEFAULT_MATS[k] || { name: k }).name)).join('');
    return `<h3>Material &amp; finish</h3><div class="matrow">${woods}${btn('marble', 'Marble')}${btn('paint', 'Painted')}${btn('steel', 'Steel')}${btn('aluminium', 'Aluminium')}${btn('brass', 'Brass')}${btn('plastic', 'Plastic')}${btn('rubber', 'Rubber')}${btn('matte_black', 'Matte black')}${btn('matte_white', 'Matte white')}${btn('gloss_black', 'Gloss black')}${btn('gloss_red', 'Gloss red')}${btn('metallic_chrome', 'Chrome')}${btn('brushed_aluminium', 'Brushed aluminium')}</div><label class="transform-field">Custom colour <input type="color" data-custom-color value="#c9a43a"></label>
      <div class="card">Applies to all <b>${selectedPartIds().length}</b> selected part type(s)${S.sel.size > selectedPartIds().length ? ' (' + S.sel.size + ' pieces)' : ''}. Shift-click a group or part in the tree to add more.</div>`;
  };
  if (many) { const m = {}; S.sel.forEach(R => m[R.def.id] = (m[R.def.id] || 0) + 1); el.innerHTML = `<h3>${S.sel.size} pieces selected</h3><div class="kv">${Object.entries(m).map(([id, n]) => `<span>${esc(S.M.defs.get(id).name)}</span><span>${n}×</span>`).join('')}</div>${matPicker()}${acts()}`; bindActs(); bindCustomColor(); return; }
  const sz = d.size, rows = d.solid.exact ? fillFor().filter(r => r.part === d.id + '#' + first.inst.qtyIdx) : [], by = {};
  rows.forEach(r => { const k = r.tag; (by[k] = by[k] || { n: 0, by: new Set(), ok: true }).n++; r.by.split('+').filter(Boolean).forEach(x => by[k].by.add(x)); if (r.ratio < .999) by[k].ok = false; });
  const lab = {}; (d.solid.feat || []).forEach(f => { if (f.label && !lab[f.tag]) lab[f.tag] = f.label; });
  const badge = (CAD.uiTerms && CAD.uiTerms.statusBadge) ? CAD.uiTerms.statusBadge : (k => k);
  const scaleBadge = CAD.shop && CAD.shop.state.knownSize && !CAD.shop.state.noSize ? badge('measured') : badge('estimated');
  el.innerHTML = `<div class="partCard"><h3>${esc(d.name)} ${scaleBadge}</h3>
    <div class="kv"><span>Group</span><span>${esc(gname(d.grp))}</span><span>Quantity</span><span>${d.qty}${d.qty > 1 ? ' (this is #' + first.inst.qtyIdx + ')' : ''}</span><span>Size (T×W×L)</span><span>${inch3(sz)}</span>
    <span>Material</span><span>${esc((CAD.MATS[d.solid.mat] || {}).name || d.solid.mat)}</span><span>Kind</span><span>${d.solid.exact ? 'solid (exact boolean)' : 'mesh primitives'}</span><span>Volume / mass</span><span>${fmt(d.vol / 1000, 1)} cm³ · ${lb(d.mass)}</span><span>Step</span><span>${first.inst.step + 1}. ${esc((S.M.steps[first.inst.step] || {}).title || '')}</span></div>
    <div class="row" style="margin-top:8px;gap:6px;flex-wrap:wrap">
      <button class="btn sm" data-a="adjust">Adjust size…</button>
      <button class="btn sm pri" data-a="ask">Ask for a change…</button>
    </div></div>
    <h3>Move this instance</h3>
    <div class="card instance-transform" data-instance-key="${esc(first.instanceKey)}">
      <div class="grid2">
        ${['X','Y','Z'].map((axis,i) => `<label class="transform-field">${axis} position (mm)<input type="number" step="0.1" data-transform="translation" data-axis="${i}" value="${(S.instanceTransforms[first.instanceKey]?.translation || [0,0,0])[i]}"></label>`).join('')}
        ${['X','Y','Z'].map((axis,i) => `<label class="transform-field">${axis} rotation (°)<input type="number" step="1" data-transform="rotation" data-axis="${i}" value="${(S.instanceTransforms[first.instanceKey]?.rotation || [0,0,0])[i]}"></label>`).join('')}
      </div>
      <div class="grid2" style="margin-top:8px">
        <button type="button" class="btn sm" data-snap-centre>Align centre to nearest part</button>
        <button type="button" class="btn sm" data-reset-instance>Reset instance position</button>
      </div>
      <div class="caption">Only this physical piece moves. Centre alignment is a positioning aid, not proof of a real mechanical connection.</div>
    </div>
    ${matPicker()}
    ${d.spec || d.notes.length ? `<div class="card"><b>Spec</b>${esc(note(d.spec))}${d.notes.length ? '<br>' + d.notes.map(n => esc(note(n))).join('<br>') : ''}</div>` : ''}
    ${Object.keys(by).length ? `<h3>Joinery on this part</h3><table>${Object.entries(by).map(([tag, v]) => `<tr><td>${esc(note(lab[tag] || tag))}</td><td class="n">${v.n}×</td><td class="${v.ok ? 'pass' : 'fail'}">${v.ok ? '✓ ' + esc([...v.by].join(', ')) : '✗ not filled'}</td></tr>`).join('')}</table>` : ''}${acts()}`; bindActs(); bindCustomColor(); bindInstanceTransform(first);
}
function bindInstanceTransform(R) {
  const card = $('#p-insp .instance-transform'); if (!card) return;
  card.querySelectorAll('[data-transform]').forEach(input => {
    input.addEventListener('change', () => {
      const field = input.dataset.transform, axis = Number(input.dataset.axis), current = S.instanceTransforms[R.instanceKey] || { translation: [0,0,0], rotation: [0,0,0] };
      const values = current[field].slice(); values[axis] = Number(input.value);
      if (!Number.isFinite(values[axis])) { input.value = current[field][axis]; return; }
      S.instanceTransforms = CAD.instanceTransforms.set(S.instanceTransforms, R.instanceKey, field, values);
      applyTransforms(); pushHist(); persistActive();
    });
  });
  const reset = card.querySelector('[data-reset-instance]');
  if (reset) reset.onclick = () => {
    delete S.instanceTransforms[R.instanceKey]; applyTransforms(); pushHist(); persistActive(); renderInspect();
  };
  const snap = card.querySelector('[data-snap-centre]');
  if (snap) snap.onclick = () => {
    scene.updateMatrixWorld(true);
    const source = new T.Box3().setFromObject(R.mesh);
    if (source.isEmpty()) return toast('Cannot calculate this part position');
    const from = source.getCenter(new T.Vector3());
    let nearest = null, best = Infinity;
    S.R.forEach(other => {
      if (other === R || !other.mesh.visible) return;
      const box = new T.Box3().setFromObject(other.mesh);
      if (box.isEmpty()) return;
      const centre = box.getCenter(new T.Vector3()), distance = from.distanceTo(centre);
      if (distance < best) { best = distance; nearest = centre; }
    });
    if (!nearest) return toast('No other visible part to align with');
    const current = S.instanceTransforms[R.instanceKey] || { translation: [0,0,0], rotation: [0,0,0] };
    const delta = nearest.clone().sub(from);
    S.instanceTransforms = CAD.instanceTransforms.set(S.instanceTransforms, R.instanceKey, 'translation', [
      current.translation[0] + delta.x, current.translation[1] + delta.y, current.translation[2] + delta.z
    ]);
    applyTransforms(); pushHist(); persistActive(); renderInspect();
    toast('Centres aligned · check the fit before treating it as a connection');
  };
}
const acts = () => `<h3>Actions</h3><div class="grid2"><button class="btn sm" data-a="focus">Focus</button><button class="btn sm" data-a="iso">Isolate</button><button class="btn sm" data-a="hide">Hide</button><button class="btn sm" data-a="showall">Show all</button><button class="btn sm" data-a="del" style="grid-column:1/3;color:var(--bad)">Delete from design</button><button class="btn sm" data-a="ai" style="grid-column:1/3">Revise selected with AI…</button><button class="btn sm" data-a="stlp" style="grid-column:1/3">STL · print-ready (${S.ex.scale === 1 ? '1:1' : '1:' + S.ex.scale})</button></div>`;
function deleteSelected() {
  const ids = selectedPartIds(); if (!ids.length) return toast('Select one or more parts to delete');
  const names = ids.map(id => (S.M.defs.get(id) || {}).name || id);
  if (!confirm('Delete from the design?\n\n' + names.join('\n'))) return;
  const drop = new Set(ids);
  S.spec.parts = (S.spec.parts || []).filter(p => !drop.has(p.id));
  if (loadSpec(S.spec, S.ov, true)) { setSpecText(); setSel([]); toast(ids.length === 1 ? 'Deleted part' : 'Deleted ' + ids.length + ' part type(s)'); }
}
function startJointRevise(requestedMethod) {
  if (!S.target) return;
  if (requestedMethod) S.target.requestedMethod = requestedMethod;
  const text = CAD.reviseJointPrompt(S.target, requestedMethod || S.target.method || 'mortise_and_tenon');
  openAI('revise');
  const sync = () => {
    const ta = $('#aiRevise'); if (ta) { ta.value = text; ta.focus(); }
    const fo = $('#aiFocusOnly'); if (fo) fo.checked = true;
    const q = $('#aiQuality'); if (q && CAD.jointMethodInfo(requestedMethod) && CAD.jointMethodInfo(requestedMethod).interlocking) {
      q.value = 'careful'; S.aiQuality = 'careful';
    }
    syncAIFocus();
  };
  setTimeout(sync, 0);
}
function bindActs() {
  $$('#p-insp [data-a]').forEach(b => b.onclick = () => {
    const a = b.dataset.a;
    if (a === 'focus') focusSel();
    else if (a === 'iso') { S.iso = new Set(S.sel); updateVisuals(); }
    else if (a === 'hide') { S.sel.forEach(R => S.hiddenDef.add(R.def.id)); clearTarget(); setSel([]); updateVisuals(); buildTree(); }
    else if (a === 'showall') showAll();
    else if (a === 'del') deleteSelected();
    else if (a === 'stlp') exportSelected();
    else if (a === 'ai' || a === 'ask') {
      openAI('revise');
      const t = $('#aiRevise');
      if (t) {
        const names = selectedPartIds().map(id => (S.M.defs.get(id) || {}).name || id);
        if (!t.value && names.length) t.value = 'Change ' + names.join(', ') + ': ';
        t.focus();
      }
    }
    else if (a === 'adjust') setTab('param');
    else if (a === 'aij') startJointRevise(S.target && S.target.method);
    else if (a === 'remove-connection') {
      const t=S.target;if(!t)return;
      const record=S.connectionConstraints.find(c=>c.aKey===t.aKey&&c.bKey===t.bKey);
      if(!record)return toast('No saved relationship for this pair');
      S.connectionConstraints=CAD.connectionConstraints.remove(S.connectionConstraints,record.id);
      pushHist();persistActive();applyTransforms();renderInspect();toast('Connection relationship removed');
    }
    else if (a === 'save-axis') {
      const t=S.target;if(!t)return;
      const pair=[t.cutId||t.a,t.addId||t.b].sort().join('|');
      const record=S.connectionConstraints.find(c=>c.aKey===t.aKey&&c.bKey===t.bKey);
      if(!record)return toast('Confirm the connection first');
      const axis=[0,1,2].map(i=>Number($('#connectionAxis'+i).value));
      const length=Math.hypot(...axis);if(!Number.isFinite(length)||length<1e-6)return toast('Enter a valid non-zero axis');
      record.axisA=axis.map(v=>v/length);const ra=S.R.find(r=>r.instanceKey===record.aKey),rb=S.R.find(r=>r.instanceKey===record.bKey);if(!ra||!rb)return toast('Connection instances are unavailable');scene.updateMatrixWorld(true);const worldAxis=new T.Vector3(...record.axisA).transformDirection(ra.mesh.matrixWorld);record.axisB=worldAxis.transformDirection(rb.mesh.matrixWorld.clone().invert()).toArray();
      S.connectionConstraints=CAD.connectionConstraints.normalize(S.connectionConstraints);pushHist();persistActive();renderInspect();toast('Connection axis saved');
    }
    else if (a === 'confirm-contact') {
      const t = S.target; if (!t) return;
      const aId = t.cutId || t.a, bId = t.addId || t.b, type = $('#connectionType') ? $('#connectionType').value : 'fixed';
      if (!aId || !bId || aId === bId) return toast('Select two different parts');
      const ra=S.R.find(r=>r.instanceKey===t.aKey), rb=S.R.find(r=>r.instanceKey===t.bKey);
      if(!ra||!rb)return toast('The selected physical instances are no longer available');
      scene.updateMatrixWorld(true);
      const centre=new T.Vector3(...(t.center||[0,0,0]));
      const worldAxis=new T.Vector3(...(t.axis||[1,0,0])).normalize();
      const localAxisA=worldAxis.clone().transformDirection(ra.mesh.matrixWorld.clone().invert());
      const localAxisB=worldAxis.clone().transformDirection(rb.mesh.matrixWorld.clone().invert());
      const record={
        id:'conn-' + [ra.instanceKey,rb.instanceKey].sort().join('-'), a:aId, b:bId,
        aKey:ra.instanceKey,bKey:rb.instanceKey,type,label:t.label||'',status:'reviewed',createdAt:Date.now(),
        anchorA:ra.mesh.worldToLocal(centre.clone()).toArray(),anchorB:rb.mesh.worldToLocal(centre.clone()).toArray(),
        axisA:localAxisA.toArray(),axisB:localAxisB.toArray()
      };
      S.connectionConstraints = CAD.connectionConstraints.upsert(S.connectionConstraints, record);
      pushHist(); persistActive(); renderInspect(); toast('Connection constraint saved');
    }
    else if (a === 'cleart') { clearTarget(); setSel([]); }
  });
  $$('#p-insp .matbtn').forEach(b => b.onclick = () => applyMaterial(b.dataset.mat));
}
function showAll() { S.hiddenDef.clear(); S.hiddenGrp.clear(); S.iso = null; S.stepCur = S.M.steps.length - 1; S.stepping = false; stopPlay(); S.R.forEach(R => R.anim = 1); updateVisuals(); applyTransforms(); buildTree(); buildSteps(); }


/* ---------------- assembly steps ---------------- */
let playT = null;
function buildSteps() {
  const el = $('#steps'); el.innerHTML = '';
  CAD.STEPS.forEach((s, i) => { const t = document.createElement('i'); t.title = (i + 1) + '. ' + s; t.className = (i <= S.stepCur ? 'on ' : '') + (S.stepping && i === S.stepCur ? 'cur' : ''); t.onclick = () => { stopPlay(); gotoStep(i); }; el.appendChild(t); });
  $('#stepTxt').textContent = S.stepping ? `Step ${S.stepCur + 1}/${CAD.STEPS.length}: ${CAD.STEPS[S.stepCur]}` : 'Click a segment to step through the assembly sequence';
}
function gotoStep(i) { S.stepCur = i; S.stepping = true; S.R.forEach(R => R.anim = R.inst.step === i ? 0 : 1); updateVisuals(); buildSteps(); S.need = true; }
function startPlay() { stopPlay(); S.stepping = true; let i = -1; $('#bPlay').textContent = '■ Stop'; const tick = () => { i++; if (i >= CAD.STEPS.length) { stopPlay(); return; } gotoStep(i); playT = setTimeout(tick, 1600); }; tick(); }
function stopPlay() { if (playT) clearTimeout(playT); playT = null; $('#bPlay').textContent = '▶ Assemble'; }
$('#bPlay').onclick = () => playT ? stopPlay() : startPlay(); $('#bStepAll').onclick = showAll;


/* ---------------- panes ---------------- */
const slider = (id, label, min, max, step, val, shown) => `<div class="row"><label for="${id}">${label}</label><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"><output id="${id}o">${shown}</output></div>`;
function renderMotion() {
  const el = $('#p-motion'), M = S.M, ks = Object.entries(M.kinematics), shown = (kc, v) => kc.unit === 'deg' ? v + '°' : inch(v);
  el.innerHTML = (ks.length ? '<h3>Moving parts</h3>' + ks.map(([k, kc], i) => slider('mk' + i, esc(kc.label), kc.range[0], kc.range[1], Math.max(.1, +((kc.range[1] - kc.range[0]) / 300).toFixed(2)), S.mv[k] || 0, shown(kc, S.mv[k] || 0))).join('') + '<div class="grid2"><button class="btn sm" id="mOpen">Open all</button><button class="btn sm" id="mClose">Close all</button></div>'
    : '<div class="card"><b>No moving parts</b>Add a <code>kinematics</code> entry to the spec (and <code>"kin"</code> on instances) to get sliders here.</div>') +
    `<h3>Section plane</h3><div class="row"><label>Axis</label><div class="seg" id="secAx">${['x', 'y', 'z'].map(a => `<button class="btn sm ${S.sec.axis === a ? 'on' : ''}" data-a="${a}">${a.toUpperCase()}</button>`).join('')}</div><button class="btn sm" id="secInv">Flip</button></div><div id="secSl"></div>`;
  ks.forEach(([k, kc], i) => { const e = $('#mk' + i); e.oninput = () => { S.mv[k] = +e.value; $('#mk' + i + 'o').textContent = shown(kc, +e.value); applyMotion(); }; });
  const setAll = open => { ks.forEach(([k, kc]) => S.mv[k] = open ? kc.range[1] : kc.range[0]); applyMotion(); renderMotion(); };
  if (ks.length) { $('#mOpen').onclick = () => setAll(true); $('#mClose').onclick = () => setAll(false); }
  $$('#secAx button').forEach(b => b.onclick = () => { S.sec.axis = b.dataset.a; S.sec.off = Math.round(sceneBox().getCenter(V(0, 0, 0))[S.sec.axis]); applySection(); renderMotion(); }); $('#secInv').onclick = () => { S.sec.inv = !S.sec.inv; applySection(); }; renderMotionSection();
}
function renderMotionSection() {
  const el = $('#secSl'); if (!el) return; const b = sceneBox(), a = S.sec.axis, lo = Math.floor(b.min[a]), hi = Math.ceil(b.max[a]);
  el.innerHTML = slider('so', 'Offset', lo, hi, 1, S.sec.off, inch(S.sec.off)) + `<div class="chk"><input type="checkbox" id="secOn" ${S.sec.on ? 'checked' : ''}><label for="secOn">Section active</label></div>`;
  $('#so').oninput = e => { S.sec.off = +e.target.value; $('#soo').textContent = inch(+e.target.value); if (S.sec.on) applySection(); }; $('#secOn').onchange = e => { S.sec.on = e.target.checked; $('#bSec').classList.toggle('on', S.sec.on); applySection(); };
}
function parseInchInput(s) {
  s = String(s || '').trim().replace(/["″']/g, '');
  if (!s) return NaN;
  const mixed = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return (+mixed[1] + (+mixed[2] / +mixed[3])) * CAD.MM_PER_IN;
  const frac = s.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) return (+frac[1] / +frac[2]) * CAD.MM_PER_IN;
  const n = parseFloat(s);
  return isFinite(n) ? n * CAD.MM_PER_IN : NaN;
}
function applyOverallSize() {
  const tw = parseInchInput($('#ovW').value), td = parseInchInput($('#ovD').value), th = parseInchInput($('#ovH').value);
  if (![tw, td, th].every(v => v > 1 && isFinite(v))) return toast('Enter overall width, depth, and height in inches');
  const [cw, cd, ch] = S.M.size; if (!(cw > 0 && cd > 0 && ch > 0)) return;
  const pd = S.M.paramDefs, by = Object.fromEntries(pd.map(p => [p.key.toLowerCase(), p]));
  const wKey = by.w || by.width, dKey = by.d || by.depth || by.depthmm, hKey = by.h || by.height;
  if (wKey && dKey && hKey) {
    const ov = {}; pd.forEach(p => { ov[p.key] = p.value; });
    ov[wKey.key] = tw; ov[dKey.key] = td; ov[hKey.key] = th;
    toast('Rebuilding to ' + inch3([tw, td, th]) + '…');
    setTimeout(() => { if (loadSpec(S.spec, ov, true)) toast('Resized: ' + inch3(S.M.size)); }, 20);
    return;
  }
  const sx = tw / cw, sy = td / cd, sz = th / ch;
  if ([sx, sy, sz].some(v => v < .05 || v > 40)) return toast('That size change is too extreme');
  toast('Scaling model to ' + inch3([tw, td, th]) + '…');
  setTimeout(() => {
    const scaled = CAD.scaleSpec(S.spec, sx, sy, sz);
    if (loadSpec(scaled, {}, true)) { setSpecText(); toast('Resized: ' + inch3(S.M.size)); }
  }, 20);
}
function renderParam() {
  const el = $('#p-param'), M = S.M, pd = M.paramDefs;
  const [cw, cd, ch] = M.size;
  const sel = S.sel.size === 1 ? [...S.sel][0].def : null;
  const overall = `<h3>Overall size</h3><div class="card">Current: <b>${inch3(M.size)}</b>. Set target overall size in inches — the model rebuilds to fill that box.</div>
    <div class="row"><label>Width</label><input id="ovW" type="text" value="${esc(CAD.fmtInch(cw).replace(/"$/, ''))}" style="flex:1" placeholder='e.g. 55'></div>
    <div class="row"><label>Depth</label><input id="ovD" type="text" value="${esc(CAD.fmtInch(cd).replace(/"$/, ''))}" style="flex:1" placeholder='e.g. 16'></div>
    <div class="row"><label>Height</label><input id="ovH" type="text" value="${esc(CAD.fmtInch(ch).replace(/"$/, ''))}" style="flex:1" placeholder='e.g. 33 1/2'></div>
    <button class="btn pri sm" id="ovApply" style="width:100%;margin:4px 0 10px">Apply overall size</button>`;
  const partBlock = sel ? `<h3>Selected · ${esc(sel.name)}</h3>
    <div class="card">Blank size ${inch3(sel.size)}. Edit overall size above, or use named parameters. Ask for a change opens Revise focused on this part.</div>
    <button class="btn sm" id="pAsk" style="width:100%;margin-bottom:10px">Ask for a change…</button>` : '';
  el.innerHTML = overall + partBlock + (pd.length ? '<h3>Named dimensions</h3>' + pd.map((p, i) => slider('pp' + i, esc(p.label), p.min, p.max, p.step, p.value, outVal(p.value, p.unit))).join('') + '<div class="grid2"><button class="btn sm" id="pReset">Reset to spec defaults</button><button class="btn sm" id="pSpec">Edit in spec</button></div>'
    : '<div class="card"><b>No named parameters</b>This design uses fixed numbers. Overall size still works by scaling the whole model.</div>') +
    `<h3>Assembly sequence</h3><ol style="margin:0;padding-left:18px">${M.steps.map(s => `<li>${esc(s.title)}</li>`).join('')}</ol>`;
  $('#ovApply').onclick = applyOverallSize;
  const ask = $('#pAsk');
  if (ask) ask.onclick = () => {
    openAI('revise');
    const t = $('#aiRevise');
    if (t) { t.value = 'Change ' + sel.name + ': '; t.focus(); }
  };
  pd.forEach((p, i) => { const e = $('#pp' + i); e.oninput = () => $('#pp' + i + 'o').textContent = outVal(+e.value, p.unit); e.onchange = () => { const ov = {}; pd.forEach((q, j) => ov[q.key] = +$('#pp' + j).value); toast('Re-cutting joinery…'); setTimeout(() => { loadSpec(S.spec, ov, true); toast('Rebuilt: ' + inch3(S.M.size)); renderLists(); }, 20); }; });
  if (pd.length) { $('#pReset').onclick = () => loadSpec(S.spec, {}, true); $('#pSpec').onclick = () => setTab('spec'); }
}

/* ---------------- delivery (downloads) ---------------- */
const safe = n => CAD.exporter.safe(n);
let dlCap; async function getDL() { if (dlCap !== undefined) return dlCap; try { dlCap = (window.claude && window.claude.use) ? await window.claude.use('downloads') : null; } catch (e) { dlCap = null; } return dlCap; }
function anchorSave(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 4000); }
async function deliver(base, files) {
  if (isDemo()) { upgradeHint('Export and downloads'); return null; }
  if (!files.length) { toast('Nothing to export'); return null; } const dl = await getDL(), many = files.length > 1, zipIt = () => new Blob([CAD.zip(files.map(f => ({ name: f.name, data: f.data })))], { type: 'application/zip' });
  const info = { files: files.map(f => f.name), tris: files.reduce((s, f) => s + (f.tris || 0), 0) }; window.__lastExport = info;
  const plain = !many && /\\.(csv|html|txt|json)$/.test(files[0].name), direct3d = !many && /\\.(stl|obj|glb|3mf)$/i.test(files[0].name), stl = !many && /\\.stl$/i.test(files[0].name);
  const hasStl = files.some(f => /\.stl$/i.test(f.name));
  try { if (dl) { if (plain || direct3d) { await dl.save({ filename: files[0].name, data: new Blob([files[0].data]) }); toast(files[0].name + ' saved'); } else { await dl.save({ filename: safe(base) + '.zip', data: zipIt() }); toast((many ? files.length + ' files' : files[0].name) + ' saved inside ' + safe(base) + '.zip'); } }
    else if (plain || direct3d) { anchorSave(files[0].name, new Blob([files[0].data], { type: 'application/octet-stream' })); toast('Downloaded ' + files[0].name); } else { anchorSave(safe(base) + '.zip', zipIt()); toast('Downloaded ' + safe(base) + '.zip'); }
    if (hasStl && CAD.analytics) CAD.analytics.capture('export_stl', { base: String(base || '').slice(0, 80), files: files.length, runId: (S.lastRun && S.lastRun.runId) || null });
  } catch (e) { toast(e && e.code === 'declined' ? 'Save cancelled' : 'Save failed: ' + (e && e.message || e)); } return info;
}
const cutCSV = () => CAD.exporter.cutCSV(S.M);
/* ---------------- export ---------------- */
const mult = () => 1 / S.ex.scale, scTag = () => S.ex.scale === 1 ? '1-1' : '1-' + S.ex.scale, jsonOf = spec => JSON.stringify(spec, (k, v) => k.startsWith('__') ? undefined : v, 1);
const expOpts = () => ({ mult: mult(), bed: S.ex.bed, split: S.ex.split, qty: true });
function exportSelected() { if (isDemo()) return upgradeHint('STL export'); const rs = [...S.sel]; if (!rs.length) return toast('Select a part first'); return deliver('selected_' + scTag(), CAD.exporter.stlFiles(S.M, [...new Set(rs.map(R => R.def))], expOpts())); }
function exportGroup(gid) { if (isDemo()) return upgradeHint('STL export'); return deliver(safe(S.M.meta.name) + '_' + gid + '_' + scTag(), CAD.exporter.stlFiles(S.M, [...S.M.defs.values()].filter(d => d.grp === gid), expOpts())); }
function exportAll() { if (isDemo()) return upgradeHint('STL export'); const f = CAD.exporter.stlFiles(S.M, [...S.M.defs.values()], expOpts()); f.push({ name: 'CUT_LIST.csv', data: cutCSV() }); f.push({ name: 'spec.json', data: jsonOf(S.spec) }); f.push({ name: 'README.txt', data: `${S.M.meta.name}: print-ready parts, scale 1:${S.ex.scale}, bed ${S.ex.bed.join('×')} mm.\nEach part is oriented flat (longest axis X, thinnest Z). Parts too big for the bed are split with a rectangular alignment key (0.2 mm clearance at print scale); _pXYZ = piece index. _xN = quantity needed.\nMesh parts (round / turned) are exported whole. Units mm, Z-up.\n` }); return deliver(safe(S.M.meta.name) + '_all_parts_' + scTag(), f); }
function exportAssembly() { if (isDemo()) return upgradeHint('3D model export'); const f = CAD.exporter.assemblyFile(S.M, mult(), safe(S.M.meta.name) + '_assembled_' + scTag()); return deliver(safe(S.M.meta.name) + '_assembled', [f]); }
async function exportExchange(format) {
  if (isDemo()) return upgradeHint('3D model export');
  const base=safe(S.M.meta.name)+'_assembled_'+scTag();
  try {
    let file;
    if(format==='obj') file=CAD.exporter.objFile(S.M,mult(),base);
    else if(format==='glb') file=await CAD.exporter.glbFile(S.M,mult(),base);
    else if(format==='3mf') file=CAD.exporter.threeMFFile(S.M,mult(),base);
    else throw new Error('Unsupported export format');
    return deliver(base,[file]);
  } catch(e) { toast(format.toUpperCase()+' export failed: '+(e&&e.message||e)); }
}
function exportPlates() { if (isDemo()) return upgradeHint('Print preparation and export'); const r = CAD.exporter.plateFiles(S.M, mult(), S.ex.bed, S.ex.split); return deliver(safe(S.M.meta.name) + '_print_plates_' + scTag(), r.files).then(i => { toast(r.plates.length + ' plate(s)' + (r.over.length ? ', ' + r.over.length + ' oversize' : '')); return i; }); }
function renderExport() {
  const e = S.ex, el = $('#p-export');
  el.innerHTML = `<h3>Print scale &amp; printer bed</h3><div class="row"><label>Scale</label><select id="exs2" class="btn" style="flex:1">${[1, 2, 4, 5, 8, 10, 20].map(s => `<option value="${s}" ${s === e.scale ? 'selected' : ''}>${s === 1 ? '1:1 (full size)' : '1:' + s + ' model'}</option>`).join('')}</select></div>
  <div class="row"><label>Bed X·Y·Z</label><input id="bx" type="number" value="${e.bed[0]}" style="width:60px"><input id="by" type="number" value="${e.bed[1]}" style="width:60px"><input id="bz" type="number" value="${e.bed[2]}" style="width:60px"></div>
  <div class="chk"><input type="checkbox" id="exsp" ${e.split ? 'checked' : ''}><label for="exsp">Split parts that exceed the bed (keyed, 0.2 mm clearance)</label></div><div id="exInfo"></div>
  <h3>Export</h3><div class="grid2"><button class="btn sm" id="eSel">Selected part(s)</button><button class="btn sm" id="eGrp">Group of selection</button><button class="btn sm" id="eAsm">Whole object · 1 STL</button><button class="btn sm" id="eAll">All parts · ZIP</button></div>
  <div class="grid2" style="margin-top:8px"><button class="btn sm" id="eOBJ">Whole object · OBJ</button><button class="btn sm" id="eGLB">Whole object · GLB</button><button class="btn sm" id="e3MF">Whole object · 3MF</button></div>
  <div class="card" style="font-size:11px">OBJ for broad CAD compatibility · GLB for 3D viewing · 3MF for modern 3D printing.</div>
  <button class="btn pri sm" id="ePl" style="width:100%;margin-top:8px">Nest everything onto bed plates (STL per plate)</button>
  <div class="grid2" style="margin-top:8px"><button class="btn sm" id="eCsv">Cut list · CSV</button><button class="btn sm" id="eLists">Open Lists tab</button><button class="btn sm" id="eGuide">Build guide · HTML</button><button class="btn sm" id="eSpecDl">Design spec · JSON</button></div>
  <div class="grid2" style="margin-top:8px"><button class="btn sm" id="eStep" ${CAD.shop && CAD.shop.state.jobId ? '' : 'disabled title="Run shop-grade Create for STEP"'} >STEP · shop worker</button><button class="btn sm" id="eSheet">Shop sheet</button></div>
  <details class="card" style="margin-top:10px"><summary><b>Advanced</b> · raw Spec JSON</summary>
    <p style="font-size:12px;color:var(--dim);margin:6px 0">Shop-grade runs use the worker key. Spec editing stays for Classic / power users.</p>
    <button class="btn sm" id="eSpecTab" style="width:100%">Open Spec editor</button>
  </details>
  <h3>Training / feedback</h3>
  <button class="btn sm" id="eDataset" style="width:100%">Download HITL dataset (JSON + JSONL)</button>
  <div class="card" style="margin-top:6px;font-size:12px;color:var(--dim)">Exports Match/Close/Wrong ratings and “Mark correct” examples from this browser (no photos). Use for few-shot review or future model fine-tune.</div>
  <div class="card"><b>Notes</b>Binary STL, millimetres at the chosen scale, Z-up. Parts lie flat (longest axis on X). Exact (solid) parts split on straight planes with keys; round mesh parts are exported whole and flagged if they exceed the bed. Inside Claude the viewer only saves certain file types, so STLs arrive in a .zip.</div>`;
  const upd = () => { e.scale = +$('#exs2').value; e.bed = [+$('#bx').value || 220, +$('#by').value || 220, +$('#bz').value || 250]; e.split = $('#exsp').checked; info(); renderInspect(); };
  ['exs2', 'bx', 'by', 'bz', 'exsp'].forEach(id => $('#' + id).onchange = upd);
  $('#eSel').onclick = exportSelected; $('#eGrp').onclick = () => { const f = [...S.sel][0]; f ? exportGroup(f.def.grp) : toast('Select a part to pick its group'); }; $('#eAsm').onclick = exportAssembly; $('#eAll').onclick = exportAll; $('#ePl').onclick = exportPlates; $('#eOBJ').onclick = () => exportExchange('obj'); $('#eGLB').onclick = () => exportExchange('glb'); $('#e3MF').onclick = () => exportExchange('3mf');
  $('#eCsv').onclick = () => deliver('cut_list', [{ name: safe(S.M.meta.name) + '_cut_list.csv', data: cutCSV() }]); $('#eLists').onclick = () => setTab('lists'); $('#eGuide').onclick = () => window.__guide && window.__guide.save(); $('#eSpecDl').onclick = () => deliver('spec', [{ name: safe(S.M.meta.name) + '.spec.json', data: jsonOf(S.spec) }]);
  $('#eSpecTab').onclick = () => { setTab('spec'); renderSpecPane(); };
  $('#eDataset').onclick = () => exportHitlDataset();
  $('#eSheet').onclick = () => openSheetView();
  $('#eStep').onclick = async () => {
    const arts = (CAD.shop && CAD.shop.state.artifacts) || [];
    const step = arts.find(a => /\.(step|stp)$/i.test(a.name || ''));
    if (!step) return toast('No STEP from this shop job yet — run shop-grade Create with the worker');
    await downloadShopArtifact(step.name);
  };
  info();
}
async function exportHitlDataset() {
  if (isDemo()) return upgradeHint('Data export');
  try {
    const out = await CAD.store.datasetExportFiles();
    const n = out.pack.stats.feedbackCount + out.pack.stats.exampleCount;
    if (!n) return toast('No feedback or examples saved yet — rate a generate first');
    await deliver('hitl_dataset', out.files);
    if (CAD.analytics) CAD.analytics.capture('dataset_exported', {
      feedback: out.pack.stats.feedbackCount, examples: out.pack.stats.exampleCount
    });
    toast('Dataset exported · ' + out.pack.stats.feedbackCount + ' feedback · ' + out.pack.stats.exampleCount + ' examples');
  } catch (e) { toast('Dataset export failed: ' + e.message); }
}
function info() { try { let np = 0, ns = 0, mesh = 0; S.M.defs.forEach(d => { const ps = CAD.exporter.printPieces(d, mult(), S.ex.bed, S.ex.split); np += ps.length * d.qty; if (ps.length > 1) ns++; if (ps.some(p => p.over)) mesh++; }); const { plates, over } = CAD.exporter.nest(S.M, mult(), S.ex.bed, S.ex.split); $('#exInfo').innerHTML = `<div class="card">${np} printed pieces · ${ns} part types split · ${plates.length} plate(s)${over.length ? ' · <span class="fail">' + over.length + ' oversize (round parts or too tall)</span>' : ''}</div>`; } catch (e) { $('#exInfo').textContent = ''; } }

/* ---------------- Lists tab (primary) + legacy cut modal ---------------- */
function shopListsHtml() {
  const lists = CAD.shop && CAD.shop.state.lists;
  const partsDoc = CAD.shop && CAD.shop.state.parts;
  if (!lists && !(partsDoc && partsDoc.parts)) return null;
  const cuts = (lists && (lists.cut_list || lists.cuts || lists.parts)) || (partsDoc && partsDoc.parts) || [];
  const mats = (lists && (lists.materials || lists.buy || lists.summary)) || [];
  const badge = (CAD.uiTerms && CAD.uiTerms.statusBadge) ? CAD.uiTerms.statusBadge : () => '';
  const buyHtml = mats.length
    ? `<table><tr><th>Buy</th><th>Detail</th></tr>${mats.map(m => {
      if (typeof m === 'string') return `<tr><td colspan="2">${esc(m)}</td></tr>`;
      return `<tr><td><b>${esc(m.buyLine || m.label || m.nom || m.mat || 'Stock')}</b></td><td>${esc(m.note || m.mat || JSON.stringify(m))}</td></tr>`;
    }).join('')}</table>`
    : `<div class="card">Open the worker lists.json buy section after a shop run, or use Classic lists from the model.</div>`;
  let i = 0;
  const partsHtml = `<p class="card">${badge('estimated')} Worker cut list · blanks in mm</p>
    <table><tr><th class="n">#</th><th>Part</th><th class="n">Qty</th><th>Blank T×W×L</th><th>Material</th><th>Notes</th></tr>
    ${cuts.map(r => {
      const blank = r.blank_mm || [r.thickness_mm, r.width_mm, r.length_mm];
      const blankStr = Array.isArray(blank) ? blank.map(n => inch(+n)).join(' × ') : esc(String(blank || '—'));
      return `<tr><td class="n">${++i}</td><td>${esc(r.name || r.id)}</td><td class="n">${r.qty || 1}</td><td>${blankStr}</td><td>${esc(r.material || '')}</td><td>${esc(r.notes || (r.curved ? 'shaped blank' : ''))}</td></tr>`;
    }).join('')}</table>`;
  return { buyHtml, partsHtml, summary: cuts.length + ' parts · shop worker', shop: true };
}
function listsHtml() {
  const shop = shopListsHtml();
  if (shop && (!S.M || !S.M.defs || !S.M.defs.size)) return shop;
  if (!S.M || !S.M.defs || !S.M.defs.size) {
    return `<div class="card"><b>Lists</b>Cut and material lists appear here after you build a model. Open a photo design, or pick an example.</div>
      <div class="card" style="font-size:12px;color:var(--dim)">Blank = stock you cut from. ${esc((CAD.uiTerms && CAD.uiTerms.TERMS.estimate) || 'Estimate = scaled from proportions.')}</div>`;
  }
  const plan = CAD.lumberPlan(S.M), rows = CAD.cutList(S.M).sort((a, b) => CAD.GROUPS.findIndex(g => g.id === a.grp) - CAD.GROUPS.findIndex(g => g.id === b.grp));
  let tw = 0; rows.forEach(r => tw += r.mass * r.qty);
  const boardFrom = {};
  plan.boards.forEach(b => b.cuts.forEach(c => { (boardFrom[c.id] = boardFrom[c.id] || new Set()).add(b.label); }));
  const badge = (CAD.uiTerms && CAD.uiTerms.statusBadge) ? CAD.uiTerms.statusBadge : () => '';
  const buyHtml = `<p class="card" style="margin-top:8px">Parts nest onto the fewest boards (8′ / 10′ / 12′, ⅛″ kerf). Buy the shopping list, then cut blanks from each board.</p>
    <h3>Materials · buy</h3>
    <table><tr><th>Buy</th><th>Material</th><th class="n">Blanks</th></tr>${plan.summary.map(s => `<tr><td><b>${esc(s.buyLine)}</b></td><td>${esc(s.mat)}</td><td class="n">${s.pieces}</td></tr>`).join('')}</table>
    <h3>Cut list per board</h3>
    ${plan.boards.map(b => `<div class="card" style="margin:10px 0"><b>Board ${b.id}: ${esc(b.label)}</b> · ${esc(b.mat)}${b.note ? ' · ' + esc(b.note) : ''}
      <table style="margin-top:6px"><tr><th>Part blank</th><th>Finished T×W×L</th><th class="n">Cut length</th></tr>
      ${b.cuts.map(c => `<tr><td>${esc(c.name)}</td><td>${esc(c.finished)}</td><td class="n">${esc(c.len)}</td></tr>`).join('')}
      </table></div>`).join('')}`;
  let last = '', i = 0;
  const partsHtml = `<p class="card" style="margin-top:8px"><b>T</b> thickness (lumber quarters); <b>W</b>/<b>L</b> nearest 1/16″. Finished size is the part; blank is what you cut from stock ${badge('shaped') || ''}.</p>
    <table><tr><th class="n">#</th><th>Part</th><th class="n">Qty</th><th class="n">T</th><th class="n">W</th><th class="n">L</th><th>From board</th><th>Material</th><th>Notes</th></tr>${rows.map(r => {
    let h = ''; if (r.grp !== last) { last = r.grp; h = `<tr><td colspan="9" style="background:var(--panel2);font-weight:600">${esc(gname(r.grp))}</td></tr>`; }
    const from = boardFrom[r.id] ? [...boardFrom[r.id]].join('; ') : '—';
    return h + `<tr><td class="n">${++i}</td><td>${esc(r.name)}</td><td class="n">${r.qty}</td><td class="n">${thick(r.T)}</td><td class="n">${inch(r.W)}</td><td class="n">${inch(r.L)}</td><td>${esc(from)}</td><td>${esc(r.mat)}</td><td>${esc(note(r.spec))}</td></tr>`;
  }).join('')}</table>`;
  const summary = `${plan.boards.length} boards · ${rows.length} part types · ${lb(tw)}`;
  return { buyHtml, partsHtml, summary };
}
function renderLists() {
  const el = $('#p-lists'); if (!el) return;
  const data = listsHtml();
  if (typeof data === 'string') { el.innerHTML = data; return; }
  const shop = CAD.shop && CAD.shop.state;
  const arts = (shop && shop.artifacts) || [];
  const artBtns = arts.filter(a => /\.(step|stp|stl|json)$/i.test(a.name || '')).slice(0, 6).map(a =>
    `<button type="button" class="btn sm" data-art="${esc(a.name)}">${esc(a.name)}</button>`).join('');
  el.innerHTML = `<div class="row" style="gap:8px;align-items:center;flex-wrap:wrap"><h3 style="margin:0;flex:1">Lists</h3><span style="font-size:12px;color:var(--dim)">${esc(data.summary)}</span>
    <button class="btn sm" id="lCsv">CSV</button><button class="btn sm" id="lSheet">Sheet</button><button class="btn sm" id="lPrint">Print</button><button class="btn sm" id="lWide">Full width</button></div>
    ${artBtns ? `<div class="row" style="flex-wrap:wrap;gap:6px;margin:8px 0">${artBtns}</div>` : ''}
    <div class="mtabs"><button type="button" class="btn sm on" data-ltab="buy">1 · Buy</button><button type="button" class="btn sm" data-ltab="parts">2 · Cut list</button></div>
    <div class="ltab on" id="ltab-buy">${data.buyHtml}</div><div class="ltab" id="ltab-parts" hidden>${data.partsHtml}</div>`;
  $$('#p-lists [data-ltab]').forEach(b => b.onclick = () => {
    $$('#p-lists [data-ltab]').forEach(x => x.classList.toggle('on', x === b));
    const buy = $('#ltab-buy'), parts = $('#ltab-parts');
    if (buy) buy.hidden = b.dataset.ltab !== 'buy';
    if (parts) parts.hidden = b.dataset.ltab !== 'parts';
  });
  $('#lCsv').onclick = () => {
    if (S.M && S.M.defs && S.M.defs.size) deliver('cut_list', [{ name: safe(S.M.meta.name) + '_cut_list.csv', data: cutCSV() }]);
    else if (shop && shop.lists) deliver('cut_list', [{ name: 'shop_lists.json', data: JSON.stringify(shop.lists, null, 2) }]);
    else toast('No cut list yet');
  };
  $('#lPrint').onclick = () => { document.body.classList.add('lists-print'); window.print(); setTimeout(() => document.body.classList.remove('lists-print'), 500); };
  $('#lSheet').onclick = () => openSheetView();
  $('#lWide').onclick = () => { document.body.classList.toggle('lists-wide'); $('#lWide').textContent = document.body.classList.contains('lists-wide') ? 'Dock panel' : 'Full width'; };
  $$('#p-lists [data-art]').forEach(b => b.onclick = () => downloadShopArtifact(b.dataset.art));
}
async function downloadShopArtifact(name) {
  if (isDemo()) return upgradeHint('File downloads');
  if (!CAD.shop || !CAD.shop.state.jobId) return toast('No shop job');
  try {
    const url = CAD.shop.artifactUrl(CAD.shop.state.jobId, name);
    const r = await fetch(url);
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const blob = await r.blob();
    anchorSave(name, blob);
    toast('Downloaded ' + name);
  } catch (e) { toast('Download failed: ' + e.message); }
}
function openSheetView() {
  const data = listsHtml();
  let host = $('#sheetView');
  if (!host) {
    host = document.createElement('div');
    host.id = 'sheetView';
    document.body.appendChild(host);
  }
  const title = (S.M && S.M.meta && S.M.meta.name) || 'Cut & buy sheet';
  const body = typeof data === 'string' ? data : `<section><h2>Buy</h2>${data.buyHtml}</section><section><h2>Cut list</h2>${data.partsHtml}</section>`;
  host.innerHTML = `<div class="sheetInner"><header class="sheetHead"><div><b>${esc(title)}</b><div class="dim">${esc((data && data.summary) || '')} · ${new Date().toLocaleDateString()}</div></div>
    <div><button class="btn sm" id="sheetPrint">Print / PDF</button><button class="btn sm" id="sheetClose">Close</button></div></header>
    <div class="sheetBody">${body}</div></div>`;
  host.style.display = 'flex';
  $('#sheetPrint').onclick = () => window.print();
  $('#sheetClose').onclick = () => { host.style.display = 'none'; };
}
function showCut() {
  /* Legacy modal for tests / shortcuts — primary UX is the Lists tab. */
  setTab('lists');
  renderLists();
  const data = listsHtml();
  if (typeof data === 'string') return;
  $('#mtitle').textContent = 'Lumber & cut list'; $('#mextra').textContent = data.summary;
  $('#mbody').innerHTML = `<div class="mtabs"><button type="button" class="btn sm on" data-mtab="buy">1 · Buy list</button><button type="button" class="btn sm" data-mtab="parts">2 · Parts</button></div>
    <div class="mtab on" id="mtab-buy">${data.buyHtml}</div><div class="mtab" id="mtab-parts">${data.partsHtml}</div>`;
  $$('#mbody [data-mtab]').forEach(b => b.onclick = () => {
    $$('#mbody [data-mtab]').forEach(x => x.classList.toggle('on', x === b));
    $$('#mbody .mtab').forEach(p => p.classList.toggle('on', p.id === 'mtab-' + b.dataset.mtab));
  });
  $('#modal').style.display = 'block'; $('#mcsv').onclick = () => deliver('cut_list', [{ name: safe(S.M.meta.name) + '_cut_list.csv', data: cutCSV() }]);
}
function hasSeenWhatsNew() {
  try { return localStorage.getItem(WHATS_NEW_KEY) === WHATS_NEW_REVISION; }
  catch (e) { return !!S.whatsNewSeen; }
}
function showWhatsNew() {
  $('#mtitle').textContent = 'What’s new in Image → CAD';
  $('#mextra').textContent = 'December 2026';
  $('#mcsv').style.display = 'none';
  $('#mbody').innerHTML = `<div class="whatsNew">
    <p class="whatsNewLead">Start with an online inspiration image, then adapt it for your own shop.</p>
    <article><b>Bring reference views</b><span>Upload up to four labeled images. You don’t need access to the pictured object.</span></article>
    <article><b>Start a guided phone scan</b><span>Capture overlapping low, middle, and high views, add one known measurement, and process a reviewable surface scan. The first CAD draft still needs part and dimension review before cutting.</span></article>
    <article><b>Set your build</b><span>Enter the size you want, materials, board thickness, layout counts, leg stance, and edge treatment.</span></article>
    <article><b>Review the image read</b><span>Correct visible parts and counts. Evidence and confidence show what the image supports and what the model inferred. Image boxes are visual pointers, not measurements.</span></article>
    <article><b>Check the shop outputs</b><span>Review the generated cut and buying lists before building. The browser preview still uses approximate blank boxes; it is not linked to the worker’s STEP solids yet.</span></article>
    <button type="button" class="whatsNewScanCta" id="whatsNewScan">Start guided capture</button>
    <p class="whatsNewFoot">You can reopen this guide any time with the <b>NEW</b> button in the top toolbar.</p>
  </div>`;
  $('#mclose').textContent = 'Got it';
  const dismissWhatsNew = () => {
    try { localStorage.setItem(WHATS_NEW_KEY, WHATS_NEW_REVISION); } catch (e) { S.whatsNewSeen = true; }
    S.whatsNewSeen = true;
    $('#modal').style.display = 'none';
    $('#mcsv').style.display = '';
    $('#mclose').textContent = 'Close';
    $('#mclose').onclick = () => { $('#modal').style.display = 'none'; };
  };
  $('#mclose').onclick = dismissWhatsNew;
  $('#whatsNewScan').onclick = () => {
    dismissWhatsNew();
    if (CAD.mobileScan) CAD.mobileScan.open();
  };
  $('#modal').setAttribute('role', 'dialog');
  $('#modal').setAttribute('aria-modal', 'true');
  $('#modal').style.display = 'block';
  $('#mclose').focus();
}
$('#mclose').onclick = () => $('#modal').style.display = 'none';
$('#bWhatsNew').onclick = showWhatsNew;

/* ---------------- review ---------------- */
function renderReview() {
  const timeline = CAD.shop ? CAD.shop.timelineHtml(S.ai.log) : '';
  const banner = CAD.shop ? CAD.shop.scopeBannerHtml() : '';
  let worker = '';
  if (CAD.shop) {
    const on = CAD.shop.state.workerOnline;
    const detail = CAD.shop.state.workerDetail ? ' · ' + esc(CAD.shop.state.workerDetail) : '';
    const label = on === true ? 'online' : on === false ? 'offline — Classic Create still available' : 'checking…';
    worker = `<div class="card" style="margin-bottom:8px" id="shopWorkerStatus"><b>Worker</b> ${label}${detail}</div>`;
  }
  $('#p-review').innerHTML = `${banner}${worker}<h3>Design checks</h3><button class="btn pri sm" id="rRun" style="width:100%">Run all checks</button>
    <h3>Connection finder</h3><div class="card">Uses world-space mesh triangles to measure actual surface clearance after a fast bounds pre-filter. Surface proximity is still not proof of a bolt, hole or mechanical joint.</div>
    <div class="row"><label class="transform-field">Gap tolerance (mm)<input id="rContactTol" type="number" min="0" max="25" step="0.5" value="2"></label><button class="btn sm" id="rFindContacts">Find likely contacts</button></div><div id="rContacts"></div>
    <div id="rOut"></div>
    ${timeline}
    <h3>AI loop log</h3><div class="log" id="rLog">${S.ai.log.length ? S.ai.log.map(esc).join('<br>') : 'No AI run yet.'}</div>`;
  $('#rRun').onclick = runChecks;
  $('#rFindContacts').onclick = findLikelyContacts;
  const copy = $('#shopCopyLog');
  if (copy) copy.onclick = () => { navigator.clipboard.writeText(S.ai.log.join('\n')).then(() => toast('Log copied'), () => toast('Could not copy')); };
  if (CAD.shop) {
    CAD.shop.pingWorker().then(() => {
      const el = $('#shopWorkerStatus');
      if (!el) return;
      const on = CAD.shop.state.workerOnline;
      const detail = CAD.shop.state.workerDetail ? ' · ' + esc(CAD.shop.state.workerDetail) : '';
      el.innerHTML = '<b>Worker</b> ' + (on ? 'online' : 'offline — Classic Create still available') + detail;
    });
  }
}
function findLikelyContacts() {
  const out = $('#rContacts'); if (!out) return;
  const raw = Number($('#rContactTol').value), tolerance = Number.isFinite(raw) ? Math.max(0, Math.min(25, raw)) : 2;
  scene.updateMatrixWorld(true);
  const parts = S.R.filter(R => R.mesh.visible).map(R => {
    const box = new T.Box3().setFromObject(R.mesh);
    const meshes = [];
    R.mesh.traverse(o => { if (o.isMesh && o.geometry && o.geometry.getAttribute('position')) meshes.push(o); });
    return box.isEmpty() || !meshes.length ? null : { R, box, meshes, centre: box.getCenter(new T.Vector3()) };
  }).filter(Boolean);
  const candidates = [], axes = ['X','Y','Z'];
  for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
    const A = parts[i], B = parts[j];
    if (A.R === B.R) continue;
    const amin = [A.box.min.x,A.box.min.y,A.box.min.z], amax = [A.box.max.x,A.box.max.y,A.box.max.z];
    const bmin = [B.box.min.x,B.box.min.y,B.box.min.z], bmax = [B.box.max.x,B.box.max.y,B.box.max.z];
    const gaps = [0,1,2].map(axis => Math.max(bmin[axis] - amax[axis], amin[axis] - bmax[axis], 0));
    const boundsDistance = Math.hypot(gaps[0], gaps[1], gaps[2]);
    if (boundsDistance > tolerance) continue;
    const axis = gaps.indexOf(Math.max(...gaps));
    const faceAxes = [0,1,2].filter(k => k !== axis);
    const overlap = Math.max(0, Math.min(amax[faceAxes[0]],bmax[faceAxes[0]]) - Math.max(amin[faceAxes[0]],bmin[faceAxes[0]])) *
      Math.max(0, Math.min(amax[faceAxes[1]],bmax[faceAxes[1]]) - Math.max(amin[faceAxes[1]],bmin[faceAxes[1]]));
    const broad = { axis, gap: boundsDistance, overlap };
    let surface = { minDistance: Infinity, nearSamples: 0, samples: 0, nodePairs: 0, approximate: false };
    for (const ma of A.meshes) for (const mb of B.meshes) {
      const result = CAD.meshContact.analyze(ma, mb, T, tolerance, { maxTriangles: 300 });
      surface.minDistance = Math.min(surface.minDistance, result.minDistance);
      surface.nearSamples += result.nearSamples || 0; surface.samples += result.samples || 0; surface.nodePairs += result.nodePairs || 0;
      surface.approximate = surface.approximate || !!result.approximate;
    }
    if (surface.minDistance <= tolerance) candidates.push({ A, B, ...broad, ...surface });
  }
  candidates.sort((a,b) => a.minDistance - b.minDistance || b.overlap - a.overlap);
  const shown = candidates.slice(0,40);
  if (!shown.length) { out.innerHTML = '<div class="card">No mesh-surface contacts found at this tolerance. Bounds alone are not counted as a contact.</div>'; return; }
  out.innerHTML = '<div class="card"><b>' + candidates.length + ' mesh-surface candidate pair(s)</b> · showing up to 40, closest surface distance first. ' +
    'Triangle sampling' + (shown.some(p => p.approximate) ? ' is capped for large meshes.' : ' used all sampled triangles.') + '</div>' +
    '<div class="log">' + shown.map((p,i) => '<button type="button" class="btn sm" data-contact-index="' + i + '" style="display:block;width:100%;text-align:left;margin:4px 0">' +
      esc(p.A.R.def.name) + ' ↔ ' + esc(p.B.R.def.name) + ' · ' + (p.minDistance <= 1e-5 ? 'surface crossing/touch' : p.minDistance.toFixed(2) + ' mm surface clearance') +
      ' · ' + p.samples + ' triangle pairs / ' + p.nodePairs + ' BVH groups checked' + (p.approximate ? ' · mesh sample capped' : '') + '</button>').join('') + '</div>';
  out.querySelectorAll('[data-contact-index]').forEach(button => button.onclick = () => {
    const p = shown[Number(button.dataset.contactIndex)]; if (!p) return;
    const centre = p.A.centre.clone().add(p.B.centre).multiplyScalar(.5);
    setTarget({ kind:'contact', a:p.A.R.def.id, b:p.B.R.def.id, aKey:p.A.R.instanceKey, bKey:p.B.R.instanceKey, aName:p.A.R.def.name, bName:p.B.R.def.name,
      axis:[p.B.centre.x-p.A.centre.x,p.B.centre.y-p.A.centre.y,p.B.centre.z-p.A.centre.z], center:[centre.x,centre.y,centre.z], label:'mesh surface candidate · ' + p.minDistance.toFixed(2) + ' mm clearance' });
  });
}
function runChecks() {
  const out = $('#rOut'); out.innerHTML = '<div class="card">Running…</div>';
  setTimeout(() => { const M = S.M, t0 = performance.now(), man = CAD.manifoldReport(M).filter(r => r.bad), it = CAD.interference(M), fl = CAD.jointFill(M), bad = fl.filter(r => r.ratio < .999); fillRows = fl;
    const { plates, over } = CAD.exporter.nest(M, mult(), S.ex.bed, S.ex.split); let rtBad = 0, n = 0; [...M.defs.values()].slice(0, 8).forEach(d => CAD.exporter.printPieces(d, 1, [99999, 99999, 99999], false).forEach(p => { const back = CAD.stlParse(CAD.stlBinary([p.pos])); const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(back, 3)); n++; if (Math.abs(CAD.volume(g) - d.vol) / Math.max(1, d.vol) > .001) rtBad++; }));
    const row = (ok, t, d) => `<tr><td class="${ok ? 'pass' : 'fail'}">${ok ? '✓' : '✗'}</td><td>${t}</td><td>${d}</td></tr>`, exact = [...M.defs.values()].filter(d => d.solid.exact).length;
    out.innerHTML = `<table>${row(!S.lastErrors.length, 'Spec', S.lastErrors.length ? esc(S.lastErrors.slice(0, 3).join('; ')) : 'valid' + (S.lastWarnings.length ? ' · ' + S.lastWarnings.length + ' warning(s)' : ''))}
      ${row(!man.length, 'Watertight meshes', man.length ? esc(man.map(r => r.id).join(', ')) : 'all ' + M.defs.size + ' part meshes closed &amp; manifold')}
      ${row(!it.length, 'Part-to-part interference', it.length ? it.length + ' pairs: ' + esc(it.slice(0, 3).map(x => x.a + '×' + x.b).join('; ')) : 'exact solid test on ' + exact + ' solid part types: no overlap')}
      ${row(!bad.length, 'Joint fill (' + fl.length + ' mortises, dados, grooves…)', bad.length ? bad.length + ' not filled: ' + esc(bad.slice(0, 3).map(r => r.part + '/' + r.tag).join('; ')) : fl.length ? 'every cut that should hold a mating part is filled 100 %' : 'no "fill" joints declared')}
      ${row(!over.length, 'Fits ' + S.ex.bed.join('×') + ' bed at 1:' + S.ex.scale, over.length ? over.length + ' oversize pieces (round parts are not split)' : plates.length + ' plate(s) hold every piece')}
      ${row(!rtBad, 'STL round-trip', n + ' parts exported and re-read; volume matches within 0.1 %')}${row(true, 'Elapsed', fmt(performance.now() - t0) + ' ms')}</table>`; }, 20);
}

/* ---------------- Spec editor ---------------- */
function renderSpecPane() {
  $('#p-spec').innerHTML = `<div class="row"><button class="btn pri sm" id="spApply">Apply</button><button class="btn sm" id="spFmt">Format</button><button class="btn sm" id="spDl">Download</button><label class="btn sm" style="margin:0">Upload<input type="file" id="spUp" accept=".json,application/json" hidden></label></div>
  <textarea id="specTxt" spellcheck="false" style="width:100%;height:46vh;font:12px/1.35 ui-monospace,Menlo,Consolas,monospace;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:8px;resize:vertical"></textarea><div id="specErr"></div>
  <div class="card"><b>Edit &amp; apply</b>This JSON is the whole model. Change a number or add a part and press Apply. See <code>docs/SPEC.md</code>.</div>`;
  $('#spApply').onclick = () => { let spec; try { spec = JSON.parse($('#specTxt').value); } catch (e) { S.lastErrors = ['JSON: ' + e.message]; S.lastWarnings = []; return renderSpecErrors(); } if (loadSpec(spec, {})) toast('Applied'); };
  $('#spFmt').onclick = () => { try { $('#specTxt').value = JSON.stringify(JSON.parse($('#specTxt').value), null, 1); } catch (e) { toast('Not valid JSON: ' + e.message); } };
  $('#spDl').onclick = () => deliver('spec', [{ name: safe(S.M.meta.name) + '.spec.json', data: $('#specTxt').value }]);
  $('#spUp').onchange = e => { if (isDemo()) return upgradeHint('Project import'); const f = e.target.files[0]; if (!f) return; f.text().then(t => { $('#specTxt').value = t; $('#spApply').click(); }); };
}
function setSpecText() { const t = $('#specTxt'); if (t && S.spec) t.value = jsonOf(S.spec); }
function renderSpecErrors() { const el = $('#specErr'); if (!el) return; el.innerHTML = (S.lastErrors.length ? `<div class="card fail"><b>Errors</b>${S.lastErrors.slice(0, 12).map(esc).join('<br>')}</div>` : '') + (S.lastWarnings.length ? `<div class="card warn"><b>Warnings</b>${S.lastWarnings.slice(0, 8).map(esc).join('<br>')}</div>` : ''); }

/* ---------------- AI: picture → design (builder ⇄ critic loop) ---------------- */
const AI_MODELS = [
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5', hint: 'Recommended' },
  { id: 'claude-sonnet-4-5', label: 'Claude Sonnet 4.5', hint: 'Previous Sonnet' },
  { id: 'claude-opus-4-6', label: 'Claude Opus 4.6', hint: 'Highest quality' },
  { id: 'claude-opus-4-5', label: 'Claude Opus 4.5', hint: 'High quality' },
  { id: 'claude-haiku-4-5', label: 'Claude Haiku 4.5', hint: 'Faster / cheaper' }
];
function aiLog(m) {
  S.ai.log.push(m);
  const el = $('#aiLog'); if (el) { el.innerHTML = S.ai.log.map(esc).join('<br>'); el.scrollTop = 1e9; }
  const r = $('#rLog'); if (r) r.innerHTML = S.ai.log.map(esc).join('<br>');
  syncShopProgress(m);
}
function downscale(file, max) { return new Promise((res, rej) => { const img = new Image(), url = URL.createObjectURL(file); img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url); res(c.toDataURL('image/jpeg', .86)); }; img.onerror = () => rej(new Error('could not read the image')); img.src = url; }); }
async function setImage(file) {
  if (!file || !/^image\//.test(file.type)) return toast('Please choose an image file');
  if (isDemo()) { try { if (localStorage.getItem('nexoron.demo.image-used') === '1') return upgradeHint('Additional image uploads'); } catch (_) {} }
  try {
    const u = await downscale(file, 1568);
    S.ai.img = u; S.ai.inventory = null;
    if (isDemo()) { try { localStorage.setItem('nexoron.demo.image-used', '1'); localStorage.setItem('nexoron.demo.image', u); } catch (_) {} }
    if (CAD.shop) {
      if (!CAD.shop.state.photos.length) CAD.shop.state.photos.push({ url: u, role: 'front' });
      else CAD.shop.state.photos[0] = { url: u, role: CAD.shop.state.photos[0].role || 'front' };
    }
    const prev = $('#aiPrev'); if (prev) { prev.src = u; prev.style.display = 'block'; }
    const t = $('#aiDropT'); if (t) t.textContent = file.name || 'pasted image';
    syncRefPane();
    if (S.shopScreen === 'intake') renderAI();
  } catch (e) { toast(e.message); }
}
function syncRefPane() {
  const pane = $('#refPane'), img = $('#refImg'), show = $('#refShow'), inv = $('#refInv'), cmp = $('#refCompare');
  if (!pane || !img) return;
  if (!S.ai.img) { pane.hidden = true; if (show) show.hidden = true; return; }
  img.src = S.ai.img;
  if (inv) inv.textContent = S.ai.inventory ? (CAD.vision.summarizeInventory(S.ai.inventory) || '') : '';
  if (cmp && CAD.shop) {
    cmp.innerHTML = CAD.shop.compareHtml(S.ai.img);
    $$('#refCompare [data-cmp]').forEach(b => b.onclick = () => {
      CAD.shop.state.compare = b.dataset.cmp;
      syncRefPane();
    });
    const ov = $('#shopOverlay');
    if (ov) ov.oninput = () => {
      CAD.shop.state.overlayT = +ov.value / 100;
      img.style.opacity = String(0.25 + CAD.shop.state.overlayT * 0.75);
    };
    if (CAD.shop.state.compare === 'overlay') img.style.opacity = String(0.25 + CAD.shop.state.overlayT * 0.75);
    else img.style.opacity = '1';
    if (CAD.shop.state.compare === 'silhouette') img.style.filter = 'grayscale(1) contrast(2)';
    else img.style.filter = '';
  }
  const open = S.ai.refOpen !== false;
  pane.hidden = !open;
  if (show) show.hidden = open;
}
function silhouetteMaskFromDataUrl(dataUrl, size) {
  size = size || 96;
  return new Promise((resolve, reject) => {
    const im = new Image();
    im.onload = () => {
      const c = document.createElement('canvas'); c.width = size; c.height = size;
      const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, size, size);
      const k = Math.min(size / im.width, size / im.height), w = Math.max(1, Math.round(im.width * k)), h = Math.max(1, Math.round(im.height * k));
      x.drawImage(im, (size - w) / 2, (size - h) / 2, w, h);
      const data = x.getImageData(0, 0, size, size).data, mask = new Uint8Array(size * size);
      for (let i = 0, p = 0; i < data.length; i += 4, p++) {
        const a = data[i + 3], lum = 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
        mask[p] = (a > 20 && lum < 245) ? 1 : 0;
      }
      resolve(mask);
    };
    im.onerror = () => reject(new Error('silhouette image failed'));
    im.src = typeof dataUrl === 'string' ? dataUrl : ('data:' + dataUrl.mediaType + ';base64,' + dataUrl.base64);
  });
}
async function silhouetteIoU(refImg, modelImg) {
  const a = await silhouetteMaskFromDataUrl(refImg, 96), b = await silhouetteMaskFromDataUrl(modelImg, 96);
  return CAD.vision.maskIoU(a, b);
}
const frames = n => new Promise(r => { const f = () => --n <= 0 ? r() : requestAnimationFrame(f); requestAnimationFrame(f); });
function setAIConn(text, ok) { const el = $('#aiConn'); if (!el) return; el.textContent = text; el.className = 'aiConn' + (ok === true ? ' ok' : ok === false ? ' bad' : ''); }
async function checkConnection() {
  const kind = $('#aiProv') && $('#aiProv').value, model = $('#aiModel') && $('#aiModel').value;
  if (!kind) return; setAIConn('Checking ' + model + '…');
  try {
    if (kind === 'proxy') {
      const r = await fetch('/api/status'); const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error('proxy not reachable');
      if (!j.hasKey) throw new Error('server is up but ANTHROPIC_API_KEY is not set');
      setAIConn('Connected · ' + model + ' via server proxy', true);
    } else if (kind === 'anthropic') {
      const key = $('#aiKey').value.trim(); if (!key) throw new Error('paste an Anthropic API key');
      const r = await fetch('https://api.anthropic.com/v1/models', { headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' } });
      if (!r.ok) throw new Error('Anthropic rejected the key (' + r.status + ')');
      setAIConn('Connected · API key valid · ' + model, true);
    } else setAIConn('Using Claude on this page · ' + (model || 'account default'), true);
  } catch (e) { setAIConn('Not connected: ' + e.message, false); }
}
function hasDesignParts() { return !!(S.M && S.M.insts && S.M.insts.length); }
function openAI(panel) {
  if (panel === 'create' || panel === 'revise') S.aiPanel = panel;
  else if (!hasDesignParts()) S.aiPanel = 'create';
  $('#aiBox').classList.add('open'); $('#bAI').classList.add('on');
  renderAI(); checkConnection();
}
function closeAI() { $('#aiBox').classList.remove('open'); $('#bAI').classList.remove('on'); }
function syncAIFocus() {
  const el = $('#aiFocus'); if (!el) return;
  const jt = focusJointPayload();
  if (jt) {
    const a = esc(jt.cutName || jt.cutId), b = esc(jt.addName || jt.addId);
    const meth = esc(CAD.jointMethodLabel(jt.method || 'joint'));
    const req = jt.requestedMethod ? ' → ' + esc(CAD.jointMethodLabel(jt.requestedMethod)) : '';
    el.innerHTML = `<div class="card"><b>Focus joint</b> ${meth}${req}<br><span style="color:var(--dim)">${a} ↔ ${b}${jt.label ? ' · ' + esc(note(jt.label)) : ''}</span>
      <div class="chk" style="margin-top:6px"><input type="checkbox" id="aiFocusOnly" checked><label for="aiFocusOnly">Limit revise to these mating parts</label></div></div>`;
    return;
  }
  const ids = selectedPartIds();
  if (!ids.length) { el.innerHTML = '<div class="card">No parts selected — changes apply to the <b>whole design</b>. Click a part or <b>joint</b> in the viewer to focus a revise.</div>'; return; }
  const names = ids.map(id => (S.M.defs.get(id) || {}).name || id);
  el.innerHTML = `<div class="card"><b>Focus</b>${esc(names.join(', '))}<div class="chk" style="margin-top:6px"><input type="checkbox" id="aiFocusOnly" checked><label for="aiFocusOnly">Limit revise to these parts</label></div></div>`;
}
function qualityFromUI() {
  const id = ($('#aiQuality') && $('#aiQuality').value) || S.aiQuality || 'balanced';
  S.aiQuality = id;
  return CAD.store.qualityPreset(id);
}
function bindShopIntake() {
  const drop = $('#shopDrop'); if (!drop) return;
  const addFiles = async (files, preferredRole) => {
    const incoming = [...files || []].filter(f => f && /^image\//.test(f.type));
    const room = Math.max(0, 4 - CAD.shop.state.photos.length);
    if (incoming.length > room) toast('You can add up to four reference images');
    for (const f of incoming.slice(0, room)) {
      const u = await downscale(f, 1568);
      const i = CAD.shop.state.photos.length;
      CAD.shop.state.photos.push({ url: u, role: preferredRole || (i === 0 ? 'front' : 'detail') });
      if (!S.ai.img) { S.ai.img = u; syncRefPane(); }
    }
    renderAI();
  };
  drop.onclick = () => $('#shopFile').click();
  $('#shopFile').onchange = e => { const files = e.target.files; e.target.value = ''; addFiles(files); };
  const cameraInput = $('#shopCamera');
  if ($('#shopCapture') && cameraInput) {
    $('#shopCapture').onclick = () => cameraInput.click();
    cameraInput.onchange = e => {
      const files = e.target.files, role = ($('#shopCaptureRole') && $('#shopCaptureRole').value) || 'front';
      e.target.value = '';
      addFiles(files, role);
    };
  }
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('on'); };
  drop.ondragleave = () => drop.classList.remove('on');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('on'); addFiles(e.dataTransfer.files); };
  $$('#p-ai [data-rm]').forEach(b => b.onclick = () => { CAD.shop.state.photos.splice(+b.dataset.rm, 1); S.ai.img = CAD.shop.state.photos[0] ? CAD.shop.state.photos[0].url : null; renderAI(); });
  $$('#p-ai [data-role]').forEach(el => el.onchange = () => { const p = CAD.shop.state.photos[+el.dataset.role]; if (p) p.role = el.value; });
  $$('#p-ai input[name=shopMode]').forEach(r => r.onchange = () => { CAD.shop.state.mode = r.value; renderAI(); });
  if ($('#shopDomain')) $('#shopDomain').onchange = () => { CAD.shop.state.domain = $('#shopDomain').value; };
  const go = $('#shopContinue');
  const readDesignOptions = () => {
    const state = CAD.shop.state.designOptions || (CAD.shop.state.designOptions = {});
    state.caseThicknessLabel = ($('#shopCaseThickness') && $('#shopCaseThickness').value || '').trim();
    state.overhangLabel = ($('#shopOverhang') && $('#shopOverhang').value || '').trim();
    state.legStance = ($('#shopLegStance') && $('#shopLegStance').value) || 'reference';
    state.edgeProfile = ($('#shopEdgeProfile') && $('#shopEdgeProfile').value) || 'reference';
    ['drawers', 'shelves', 'bays'].forEach(key => {
      const input = $('#shop' + key[0].toUpperCase() + key.slice(1));
      state[key] = input && input.value.trim() !== '' ? input.value.trim() : '';
    });
    const thickness = state.caseThicknessLabel ? parseShopLength(state.caseThicknessLabel) : NaN;
    const overhang = state.overhangLabel ? parseShopLength(state.overhangLabel) : NaN;
    state.caseThicknessMm = Number.isFinite(thickness) && thickness > 0 ? thickness : null;
    state.overhangMm = Number.isFinite(overhang) && overhang >= 0 ? overhang : null;
    return state;
  };
  const syncGo = () => {
    const hasSizeInput = ['shopWidth', 'shopDepth', 'shopHeight'].some(id => (($('#' + id) && $('#' + id).value) || '').trim());
    if (hasSizeInput && $('#shopNoSize')) $('#shopNoSize').checked = false;
    CAD.shop.state.noSize = !!($('#shopNoSize') && $('#shopNoSize').checked);
    CAD.shop.state.materialsBrief = ($('#shopMats') && $('#shopMats').value) || '';
    CAD.shop.state.referenceNotes = ($('#shopReferenceNotes') && $('#shopReferenceNotes').value) || '';
    readDesignOptions();
    if ($('#shopDomain')) CAD.shop.state.domain = $('#shopDomain').value;
    const hasPhoto = CAD.shop.state.photos.length || S.ai.img;
    if (go) go.disabled = !hasPhoto;
  };
  ['shopNoSize', 'shopMats', 'shopReferenceNotes', 'shopWidth', 'shopDepth', 'shopHeight', 'shopDomain', 'shopCaseThickness', 'shopOverhang', 'shopDrawers', 'shopShelves', 'shopBays', 'shopLegStance', 'shopEdgeProfile'].forEach(id => { const el = $('#' + id); if (el) el.oninput = syncGo; el && (el.onchange = syncGo); });
  syncGo();
  if (go) go.onclick = async () => {
    CAD.shop.state.noSize = !!($('#shopNoSize') && $('#shopNoSize').checked);
    const sizeFields = [
      ['wMm', 'wLabel', 'shopWidth', 'width'],
      ['dMm', 'dLabel', 'shopDepth', 'depth'],
      ['hMm', 'hLabel', 'shopHeight', 'height']
    ];
    const targetSize = {};
    sizeFields.forEach(([mmKey, labelKey, id]) => {
      const raw = ($('#' + id) && $('#' + id).value || '').trim();
      if (!raw) return;
      const mm = parseShopLength(raw);
      if (!(mm > 0)) targetSize[labelKey] = '__invalid__';
      else { targetSize[mmKey] = mm; targetSize[labelKey] = raw; }
    });
    const invalid = sizeFields.find(([, labelKey]) => targetSize[labelKey] === '__invalid__');
    if (invalid) return toast('Could not parse the target ' + invalid[3] + ' — try e.g. 32 in or 813 mm');
    const hasTargetSize = sizeFields.some(([mmKey]) => targetSize[mmKey] > 0);
    if (!CAD.shop.state.noSize && !hasTargetSize) return toast('Enter at least one target build dimension, or choose “I haven’t chosen a size yet”');
    CAD.shop.state.knownSize = hasTargetSize ? targetSize : null;
    CAD.shop.state.materialsBrief = ($('#shopMats') && $('#shopMats').value) || '';
    CAD.shop.state.referenceNotes = ($('#shopReferenceNotes') && $('#shopReferenceNotes').value) || '';
    const designOptions = readDesignOptions();
    if (designOptions.caseThicknessLabel && !(designOptions.caseThicknessMm > 0)) return toast('Could not parse board thickness — try e.g. 3/4 in or 19 mm');
    if (designOptions.overhangLabel && !(designOptions.overhangMm >= 0)) return toast('Could not parse top overhang — try e.g. 1 in or 25 mm');
    const countLimits = { drawers: 40, shelves: 40, bays: 20 };
    for (const [key, max] of Object.entries(countLimits)) {
      const value = designOptions[key];
      if (value !== '' && (!/^\d+$/.test(value) || Number(value) > max)) return toast(key[0].toUpperCase() + key.slice(1) + ' must be a whole number from 0 to ' + max);
      if (value !== '') designOptions[key] = Number(value);
    }
    if (CAD.shop.state.mode === 'classic') {
      S.shopScreen = null;
      /* fall through to classic create with photo already set */
      if (CAD.shop.state.photos[0]) S.ai.img = CAD.shop.state.photos[0].url;
      renderAI();
      return;
    }
    const refImages = CAD.shop.state.photos.length
      ? CAD.shop.state.photos.slice(0, 4)
      : (S.ai.img ? [{ url: S.ai.img, role: 'front' }] : []);
    const providerKind = ($('#aiProv') && $('#aiProv').value) || (location.protocol !== 'file:' ? 'proxy' : 'anthropic');
    const apiKey = ($('#aiKey') && $('#aiKey').value.trim()) || (() => { try { return localStorage.getItem('image-to-cad.key') || ''; } catch (e) { return ''; } })();
    const metrics = {};
    if (targetSize.wMm) metrics.wMm = targetSize.wMm;
    if (targetSize.dMm) metrics.dMm = targetSize.dMm;
    if (targetSize.hMm) metrics.hMm = targetSize.hMm;
    const inspectionHints = [CAD.shop.state.referenceNotes, CAD.shop.state.materialsBrief, ...CAD.shop.designOptionLines()].filter(Boolean).join('\n');
    const selectedModel = ($('#aiModel') && $('#aiModel').value) || AI_MODELS[0].id;
    const runId = CAD.store.newRunId ? CAD.store.newRunId() : ('inspect-' + Date.now().toString(36));
    CAD.shop.state.inspectionStatus = 'analyzing';
    CAD.shop.state.reviewInventory = null;
    S.ai.inventory = null;
    S.shopScreen = 'readback';
    renderAI();
    try {
      const inventory = await CAD.vision.inspect({
        images: refImages.map(p => p.url),
        views: refImages.map(p => p.role || 'detail'),
        hints: inspectionHints,
        metrics,
        provider: { kind: providerKind, apiKey, model: selectedModel },
        runId,
        quality: (CAD.store.qualityPreset(S.aiQuality || 'balanced') || {}).id
      });
      const allowedRoles = ['leg', 'top', 'side', 'drawer', 'door', 'shelf', 'rail', 'panel', 'stretcher', 'arm', 'seat', 'back', 'frame', 'cushion', 'other'];
      (inventory.parts || []).forEach(p => {
        p.name = p.name || p.role || 'Part';
        if (!allowedRoles.includes(p.role)) p.role = 'other';
        if (p.count == null) p.count = 1;
        p.provenance = ({ measured: 'image-visible', assumed: 'inferred' })[p.provenance] || p.provenance;
        if (!['image-visible', 'inferred', 'unknown'].includes(p.provenance)) p.provenance = 'unknown';
        const confidence = Number(p.confidence);
        p.confidence = Number.isFinite(confidence) ? Math.max(0, Math.min(1, confidence)) : (p.provenance === 'unknown' ? 0.25 : 0.5);
      });
      CAD.shop.state.reviewInventory = JSON.parse(JSON.stringify(inventory));
      CAD.shop.state.inspectionStatus = 'ready';
      S.ai.inventory = inventory;
    } catch (e) {
      CAD.shop.state.inspectionStatus = 'failed';
      CAD.shop.state.inspectionError = e.message;
      toast('Image read failed; you can still add parts manually. ' + e.message);
    }
    renderAI();
  };
}
function bindShopReadback() {
  $('#shopBackIntake') && ($('#shopBackIntake').onclick = () => { S.shopScreen = 'intake'; renderAI(); });
  $$('#p-ai [data-as]').forEach(el => el.oninput = () => { CAD.shop.state.assumptions[+el.dataset.as] = el.value; });
  const parts = (CAD.shop.state.reviewInventory && CAD.shop.state.reviewInventory.parts) || [];
  const updatePart = (el, key, convert) => {
    const p = parts[+el.dataset[key]];
    if (p) p[key === 'invCount' ? 'count' : key === 'invRole' ? 'role' : key === 'invProvenance' ? 'provenance' : key === 'invConfidence' ? 'confidence' : 'name'] = convert ? convert(el.value) : el.value;
  };
  $$('#p-ai [data-inv-role]').forEach(el => el.onchange = () => updatePart(el, 'invRole'));
  $$('#p-ai [data-inv-name]').forEach(el => el.oninput = () => updatePart(el, 'invName'));
  $$('#p-ai [data-inv-count]').forEach(el => el.oninput = () => updatePart(el, 'invCount', v => Math.min(100, Math.max(0, Math.round(Number(v) || 0)))));
  $$('#p-ai [data-inv-provenance]').forEach(el => el.onchange = () => updatePart(el, 'invProvenance'));
  $$('#p-ai [data-inv-confidence]').forEach(el => el.oninput = () => {
    updatePart(el, 'invConfidence', v => Math.max(0, Math.min(1, Number(v) / 100)));
    const label = $('#shopConfidence-' + el.dataset.invConfidence);
    if (label) label.textContent = Math.round(Number(el.value)) + '%';
  });
  const focusInventoryRow = index => {
    $$('#p-ai [data-inv-row]').forEach(row => row.classList.toggle('selected', +row.dataset.invRow === index));
    const row = $('#shopInvRow-' + index);
    if (row) row.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  $$('#p-ai [data-shop-box]').forEach(el => el.onclick = () => focusInventoryRow(+el.dataset.shopBox));
  $$('#p-ai [data-inv-row]').forEach(el => el.onclick = e => { if (!e.target.closest('input,select,button')) focusInventoryRow(+el.dataset.invRow); });
  $$('#p-ai [data-inv-remove]').forEach(el => el.onclick = () => { parts.splice(+el.dataset.invRemove, 1); renderAI(); });
  $('#shopAddPart') && ($('#shopAddPart').onclick = () => { CAD.shop.state.reviewInventory = CAD.shop.state.reviewInventory || { object: 'Furniture design', parts: [] }; CAD.shop.state.reviewInventory.parts = CAD.shop.state.reviewInventory.parts || []; CAD.shop.state.reviewInventory.parts.push({ role: 'other', name: 'New part', count: 1, shape: 'unknown', provenance: 'user-specified', confidence: 1 }); renderAI(); });
  $('#shopStartBuild') && ($('#shopStartBuild').onclick = () => startShopBuild());
}
function stopShopPoll() {
  if (CAD.shop && CAD.shop.state.pollTimer) {
    clearInterval(CAD.shop.state.pollTimer);
    CAD.shop.state.pollTimer = null;
  }
}
async function adoptShopJobSuccess(job) {
  const st = CAD.shop.state;
  st.statusLine = 'Loading lists and model…';
  S.ai.busy = false;
  renderAI();
  const products = await CAD.shop.loadJobProducts(job.id);
  if (products.parts) {
    const spec = CAD.shop.partsToSpec(products.parts, { name: (S.docs[S.docId] && S.docs[S.docId].name) || 'Shop build', designBrief: products.designBrief });
    persistActive();
    const id = addDoc(spec, { name: spec.name });
    openDoc(id);
    st.bestSpec = spec;
    if (S.docs[id]) CAD.shop.persistJob(S.docs[id]);
  }
  S.ai.log = S.ai.log.concat(['Shop job ' + job.id + ' succeeded',
    products.parts ? ((products.parts.parts || []).length + ' part types') : 'no parts.json',
    products.lists ? 'lists.json loaded' : 'no lists.json']);
  S.shopScreen = 'review';
  S.lastRun = {
    runId: job.id, task: 'design', at: Date.now(), shop: true,
    geometryOk: !!(job.result && job.result.ok),
    photoScore: null, inventory: S.ai.inventory
  };
  renderAI();
  setTab('lists');
  renderLists();
  toast('Shop build ready — review Lists and downloads');
}
function failShopPoll(msg) {
  stopShopPoll();
  S.ai.busy = false;
  CAD.shop.state.statusLine = msg;
  toast(msg);
  if (S.shopScreen === 'progress') renderAI();
}
async function pollShopJobOnce() {
  if (!CAD.shop || !CAD.shop.state.jobId || CAD.shop.state.cancelRequested) return;
  try {
    const job = await CAD.shop.pollJob(CAD.shop.state.jobId);
    if (!job || !job.status) {
      failShopPoll('Job lost on worker (restarted?) — try Create again');
      return;
    }
    const lines = CAD.shop.applyJobSnapshot(job);
    if (lines && lines.length) {
      S.ai.log = lines.slice();
      const el = $('#aiLog'); if (el) el.innerHTML = S.ai.log.map(esc).join('<br>');
    }
    if (S.shopScreen === 'progress') renderAI();
    if (job.status === 'succeeded') {
      stopShopPoll();
      await adoptShopJobSuccess(job);
    } else if (job.status === 'failed') {
      failShopPoll('Worker job failed — try Classic Create');
      CAD.shop.state.statusLine = 'Failed: ' + (job.error || 'unknown');
      renderAI();
    } else if (job.status === 'needs_user') {
      /* stay on progress; ask UI shown */
      renderAI();
    } else if (CAD.shop.state.startedAt && Date.now() - CAD.shop.state.startedAt > 6 * 60 * 1000
               && (job.status === 'running' || job.status === 'queued')) {
      /* Fly trial force-stops machines at ~5 min; warn once we pass that */
      CAD.shop.state.statusLine = 'Still running past 5 min — if Fly trial has no card, the machine may stop soon';
      if (S.shopScreen === 'progress') renderAI();
    }
  } catch (e) {
    if (e && (e.status === 404 || /not found/i.test(String(e.message || '')))) {
      failShopPoll('Job gone (worker restarted or Fly trial timed out) — add a Fly payment method for runs >5 min, then Create again');
      return;
    }
    CAD.shop.state.statusLine = 'Poll error: ' + e.message;
    if (S.shopScreen === 'progress') renderAI();
  }
}
async function startShopBuild() {
  S.shopScreen = 'progress';
  CAD.shop.state.startedAt = Date.now();
  CAD.shop.state.round = 0;
  CAD.shop.state.stepId = 'read';
  CAD.shop.state.statusLine = 'Connecting to worker…';
  CAD.shop.state.previews = [];
  CAD.shop.state.pendingQuestion = null;
  CAD.shop.state.cancelRequested = false;
  CAD.shop.state.bestSpec = S.spec ? JSON.parse(JSON.stringify(S.spec)) : null;
  if (CAD.shop.state.photos[0]) S.ai.img = CAD.shop.state.photos[0].url;
  renderAI();
  const online = await CAD.shop.pingWorker();
  if (!online) {
    CAD.shop.state.statusLine = 'Worker offline — Shop-grade unavailable';
    CAD.shop.state.mode = 'shop';
    renderAI();
    toast('Worker offline. Start the local/hosted worker, or switch to Classic Create manually.');
    S.shopScreen = 'intake';
    renderAI();
    return;
  }
  try {
    CAD.shop.state.statusLine = 'Starting worker job…';
    renderAI();
    const job = await CAD.shop.createAndRunJob();
    if (S.docId && S.docs[S.docId]) CAD.shop.persistJob(S.docs[S.docId]);
    S.ai.busy = true;
    S.ai.log = ['Shop job ' + job.id + ' started on worker'];
    stopShopPoll();
    CAD.shop.state.pollTimer = setInterval(() => { pollShopJobOnce(); }, 2000);
    await pollShopJobOnce();
  } catch (e) {
    toast('Worker start failed: ' + e.message + ' — staying on Shop-grade (no silent Classic).');
    CAD.shop.state.mode = 'shop';
    CAD.shop.state.statusLine = 'Start failed: ' + e.message;
    S.shopScreen = 'intake';
    S.ai.busy = false;
    renderAI();
  }
}
function bindShopProgress() {
  $('#shopStopKeep') && ($('#shopStopKeep').onclick = () => {
    CAD.shop.state.cancelRequested = true;
    stopShopPoll();
    if (S.ai.abort) S.ai.abort.abort();
    S.ai.busy = false;
    toast('Stopped — keeping best result so far');
    S.shopScreen = 'review';
    renderAI();
    setTab('lists');
  });
  $('#shopBg') && ($('#shopBg').onclick = () => { closeAI(); toast('Running in background — reopen Create to check progress'); });
  $('#shopCancel') && ($('#shopCancel').onclick = () => {
    if (!confirm('Cancel with no result?')) return;
    CAD.shop.state.cancelRequested = true;
    stopShopPoll();
    if (S.ai.abort) S.ai.abort.abort();
    S.ai.busy = false;
    S.shopScreen = 'intake';
    toast('Cancelled');
    renderAI();
  });
  $('#shopPrevPrev') && ($('#shopPrevPrev').onclick = () => {
    const p = CAD.shop.state.previews;
    if (p.length > 1) { p.pop(); renderAI(); }
  });
  const sendAsk = async (answer) => {
    if (!answer || !CAD.shop.state.jobId) return toast('Enter an answer');
    try {
      CAD.shop.state.statusLine = 'Sending answer…';
      CAD.shop.state.pendingQuestion = null;
      renderAI();
      await CAD.shop.resumeJob(CAD.shop.state.jobId, answer);
      CAD.shop.state.stepId = 'build';
      if (!CAD.shop.state.pollTimer) CAD.shop.state.pollTimer = setInterval(() => { pollShopJobOnce(); }, 2000);
      await pollShopJobOnce();
    } catch (e) { toast('Resume failed: ' + e.message); }
  };
  $('#shopAskSend') && ($('#shopAskSend').onclick = () => sendAsk((($('#shopAskAns') && $('#shopAskAns').value) || '').trim()));
  $$('#p-ai [data-shop-ans]').forEach(b => b.onclick = () => sendAsk(b.dataset.shopAns));
}
function bindShopReview() {
  $('#shopAccept') && ($('#shopAccept').onclick = () => {
    if (!CAD.shop.state.knownSize || CAD.shop.state.noSize) {
      S.shopScreen = 'intake';
      renderAI();
      toast('Choose at least one target build dimension before using the cut and buying lists');
      return;
    }
    S.shopScreen = null;
    closeAI();
    setTab('lists');
    toast('Accepted — review Buy and Cut lists');
  });
  $('#shopFix') && ($('#shopFix').onclick = () => {
    S.shopScreen = null;
    S.aiPanel = 'revise';
    renderAI();
    toast('Describe what to fix');
  });
  $('#shopRetry') && ($('#shopRetry').onclick = () => {
    S.shopScreen = 'intake';
    renderAI();
  });
  $$('#p-ai [data-photo]').forEach(b => b.onclick = () => {
    const p = CAD.shop.state.photos[+b.dataset.photo];
    if (p) { S.ai.img = p.url; syncRefPane(); toast('Showing ' + (p.role || 'photo')); }
  });
}
function renderAI() {
  const inClaude = !!window.claude, remembered = (() => { try { return localStorage.getItem('image-to-cad.key') || ''; } catch (e) { return ''; } })();
  const hosted = location.protocol !== 'file:';
  const drawing = S.aiMode === 'drawing';
  const canRevise = hasDesignParts();
  if (S.aiPanel === 'revise' && !canRevise) S.aiPanel = 'create';
  const createOn = S.aiPanel !== 'revise';
  const q = CAD.store.qualityPreset(S.aiQuality || 'balanced');
  const title = $('#aiTitle'); if (title) title.textContent = createOn ? 'Create from image' : 'Revise design';
  if (createOn && CAD.shop && CAD.shop.state.mode === 'shop' && !S.shopScreen) S.shopScreen = 'intake';
  if (createOn && CAD.shop && CAD.shop.state.mode === 'classic') S.shopScreen = null;
  if (S.ai.busy && CAD.shop && CAD.shop.state.mode === 'shop') S.shopScreen = 'progress';
  const shopOn = !!(createOn && CAD.shop && CAD.shop.state.mode === 'shop' && S.shopScreen);
  const connBlock = `
  <details style="margin-top:14px" id="aiAdvancedConn"><summary style="cursor:pointer;color:var(--dim);font-size:11px;letter-spacing:.06em;text-transform:uppercase">Advanced · Classic connection &amp; model</summary>
  <div class="card" style="margin-top:8px"><b>Classic Create</b> = browser SPEC loop (Vercel <code>/api/messages</code>). <b>Shop-grade</b> = worker jobs only (reference image + target build size → tools). Shop does not silently fall back to Classic. Set <code>WORKER_JOBS_URL</code> on the server; local Worker URL optional.</div>
  <div class="row"><label>Worker URL</label><input id="shopWorker" type="text" placeholder="(empty = Vercel /api/jobs)" value="${esc(CAD.shop ? CAD.shop.workerBase() : '')}" style="flex:1;background:var(--panel2);border:1px solid var(--line);border-radius:6px;padding:4px 6px"></div>
  <div class="row"><label>Provider</label><select id="aiProv" class="btn" style="flex:1"><option value="proxy"${hosted && !inClaude ? ' selected' : ''}>Classic (server proxy)</option><option value="anthropic"${!hosted && !inClaude ? ' selected' : ''}>Classic · browser API key</option>${inClaude ? '<option value="artifact" selected>Claude (this page, your account)</option>' : ''}</select></div>
  <div class="row" id="aiKeyRow"><label>API key</label><input id="aiKey" type="password" placeholder="sk-ant-… (browser only)" value="${esc(remembered)}" style="flex:1;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:4px 6px"></div>
  <div class="row"><label>Model</label><select id="aiModel" class="btn" style="flex:1">${AI_MODELS.map((m, i) => `<option value="${esc(m.id)}"${i === 0 ? ' selected' : ''}>${esc(m.label)} — ${esc(m.hint)}</option>`).join('')}</select></div>
  <div class="chk" id="aiRemRow"><input type="checkbox" id="aiRem"><label for="aiRem">remember browser key in localStorage</label></div>
  <button class="btn sm" id="aiPing" style="width:100%">Check connection</button></details>`;
  const createBody = `
  <div class="row" style="margin-bottom:8px"><label>Source</label>
    <select id="aiMode" class="btn" style="flex:1"><option value="photo"${!drawing ? ' selected' : ''}>Photo</option><option value="drawing"${drawing ? ' selected' : ''}>Drawing + dimensions</option></select>
  </div>
  <div id="aiDrop" style="border:2px dashed var(--line);border-radius:10px;padding:18px;text-align:center;cursor:pointer;background:var(--panel2)"><div id="aiDropT" style="font-weight:600">${drawing ? 'Drop, paste or click to upload a drawing' : 'Drop, paste or click to upload a photo'}</div><div id="aiDropSub" style="color:var(--dim);margin-top:4px">${drawing ? 'Reads dimensions and callouts from the sketch' : 'Generates a new design from the photo'}</div><input type="file" id="aiFile" accept="image/*" hidden><img id="aiPrev" style="display:none;max-width:100%;max-height:200px;margin:8px auto 0;border-radius:6px"></div>
  <div class="row" id="aiDims" style="margin-top:8px;flex-wrap:wrap;gap:6px">
    <label style="width:100%;margin:0;color:var(--dim);font-size:11px;letter-spacing:.04em;text-transform:uppercase">Overall size (inches)${drawing ? ' — recommended' : ' — optional'}</label>
    <input id="aiW" type="text" placeholder="W" title="Width" style="flex:1;min-width:4em;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:4px 6px">
    <input id="aiD" type="text" placeholder="D" title="Depth" style="flex:1;min-width:4em;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:4px 6px">
    <input id="aiH" type="text" placeholder="H" title="Height" style="flex:1;min-width:4em;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:4px 6px">
  </div>
  <textarea id="aiHints" rows="2" placeholder="${drawing ? 'Optional notes, e.g. oak, two drawers' : 'Optional brief: e.g. solid oak, match the proportions you see'}" style="width:100%;margin-top:8px;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:6px"></textarea>
  <div class="row" style="margin-top:8px"><label>Quality</label>
    <select id="aiQuality" class="btn" style="flex:1">
      <option value="fast"${q.id === 'fast' ? ' selected' : ''}>Fast — 1 pass, geometry only</option>
      <option value="balanced"${q.id === 'balanced' ? ' selected' : ''}>Balanced — 2 passes + photo match</option>
      <option value="careful"${q.id === 'careful' ? ' selected' : ''}>Careful — 4 passes + photo match</option>
    </select>
  </div>
  <div class="card" id="aiQualityHint" style="margin-top:6px;font-size:12px;color:var(--dim)">Photo match compares a render of the model to your image after geometry checks pass. Fast skips it.</div>
  <div class="chk" style="margin-top:6px"><input type="checkbox" id="aiVis"${q.visual ? ' checked' : ''}><label for="aiVis">Photo match (visual critic)</label></div>
  <div id="aiStatus" class="card" style="margin-top:8px;display:none"></div>
  <div class="grid2" style="margin-top:8px"><button class="btn pri" id="aiGo">${drawing ? 'Generate from drawing' : 'Generate from picture'}</button><button class="btn" id="aiStop" disabled>Stop</button></div>`;
  const reviseBody = `
  <div id="aiFocus"></div>
  <textarea id="aiRevise" rows="4" placeholder="e.g. make it 4&quot; taller, add a third drawer, change the selected legs to 1 1/2&quot; square maple" style="width:100%;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:6px"></textarea>
  <div class="row" style="margin-top:8px"><label>Quality</label>
    <select id="aiQuality" class="btn" style="flex:1">
      <option value="fast"${q.id === 'fast' ? ' selected' : ''}>Fast</option>
      <option value="balanced"${q.id === 'balanced' ? ' selected' : ''}>Balanced</option>
      <option value="careful"${q.id === 'careful' ? ' selected' : ''}>Careful</option>
    </select>
  </div>
  <div class="chk" style="margin-top:6px"><input type="checkbox" id="aiVis"${q.visual ? ' checked' : ''}><label for="aiVis">Photo match (if a reference image is set)</label></div>
  <div id="aiStatus" class="card" style="margin-top:8px;display:none"></div>
  <button class="btn pri" id="aiRev" style="width:100%;margin-top:8px">Apply changes</button>
  <button class="btn" id="aiStop" disabled style="width:100%;margin-top:6px">Stop</button>`;
  let shopBody = '';
  if (shopOn) {
    const scr = S.shopScreen;
    if (scr === 'intake') shopBody = CAD.shop.intakeHtml();
    else if (scr === 'readback') shopBody = CAD.shop.readbackHtml(S.ai.inventory);
    else if (scr === 'progress') shopBody = CAD.shop.progressHtml();
    else if (scr === 'review') {
      const ps = S.lastRun && S.lastRun.photoScore;
      shopBody = (CAD.shop.multiPhotoReviewHtml() || '') + CAD.shop.reviewSummaryHtml({
        matchLabel: (ps && ps.rating) || (S.lastRun && S.lastRun.shop ? 'Good' : 'Close'),
        knownSize: !!(CAD.shop.state.knownSize && !CAD.shop.state.noSize),
        partCount: S.M && S.M.defs ? S.M.defs.size : ((CAD.shop.state.parts && CAD.shop.state.parts.parts) || []).length || '—',
        sizeNote: (() => {
          const s = CAD.shop.state.knownSize || {};
          const d = [['wLabel', 'W'], ['dLabel', 'D'], ['hLabel', 'H']].filter(([k]) => s[k]).map(([k, n]) => n + ' ' + s[k]);
          return d.length ? 'Target build size: ' + d.join(' × ') : '';
        })()
      });
    } else shopBody = CAD.shop.intakeHtml();
  }
  const resumeHint = (() => {
    if (!CAD.shop) return '';
    const h = CAD.shop.restoreJobHint();
    if (!h || !h.jobId || S.ai.busy) return '';
    return `<div class="card" style="margin-bottom:8px"><b>Previous shop run</b> job ${esc(h.jobId).slice(0, 12)}… · <button type="button" class="btn sm" id="shopResumeHint">Dismiss</button></div>`;
  })();
  $('#p-ai').innerHTML = `
  <div class="aiTabs" role="tablist">
    <button type="button" class="aiTab${createOn ? ' on' : ''}" data-panel="create">Create</button>
    <button type="button" class="aiTab${!createOn ? ' on' : ''}" data-panel="revise"${canRevise ? '' : ' disabled title="Generate a design first"'}>Revise</button>
  </div>
  ${resumeHint}
  ${shopOn ? shopBody : (createOn ? createBody : reviseBody)}
  ${(!shopOn || S.shopScreen === 'intake' || (CAD.shop && CAD.shop.state.mode === 'classic')) ? connBlock : ''}
  <div class="log" id="aiLog" style="max-height:180px;overflow:auto;margin-top:8px">${S.ai.log.map(esc).join('<br>')}</div>`;
  $$('.aiTab').forEach(b => b.onclick = () => { if (b.disabled) return; S.aiPanel = b.dataset.panel; if (b.dataset.panel === 'create' && CAD.shop && CAD.shop.state.mode === 'shop') S.shopScreen = S.shopScreen || 'intake'; renderAI(); });
  $('#shopResumeHint') && ($('#shopResumeHint').onclick = () => { try { localStorage.removeItem('image-to-cad.shopRun'); } catch (e) { /* ignore */ } renderAI(); });
  const wEl = $('#shopWorker');
  if (wEl) wEl.onchange = () => { if (CAD.shop) CAD.shop.setWorkerBase(wEl.value.trim()); };
  if (shopOn) {
    if (S.shopScreen === 'intake') bindShopIntake();
    else if (S.shopScreen === 'readback') bindShopReadback();
    else if (S.shopScreen === 'progress') bindShopProgress();
    else if (S.shopScreen === 'review') bindShopReview();
  } else if (createOn) {
    if (S.ai.img) { const prev = $('#aiPrev'); if (prev) { prev.src = S.ai.img; prev.style.display = 'block'; } const t = $('#aiDropT'); if (t) t.textContent = drawing ? 'Drawing ready' : 'Picture ready'; }
    const drop = $('#aiDrop');
    if (drop) {
      drop.onclick = () => $('#aiFile').click(); $('#aiFile').onchange = e => setImage(e.target.files[0]);
      drop.ondragover = e => { e.preventDefault(); drop.style.borderColor = 'var(--acc)'; }; drop.ondragleave = () => drop.style.borderColor = ''; drop.ondrop = e => { e.preventDefault(); drop.style.borderColor = ''; setImage(e.dataTransfer.files[0]); };
    }
    const syncMode = () => {
      if (!$('#aiMode')) return;
      S.aiMode = $('#aiMode').value === 'drawing' ? 'drawing' : 'photo';
      const d = S.aiMode === 'drawing';
      $('#aiDropT').textContent = S.ai.img ? (d ? 'Drawing ready' : 'Picture ready') : (d ? 'Drop, paste or click to upload a drawing' : 'Drop, paste or click to upload a photo');
      $('#aiDropSub').textContent = d ? 'Reads dimensions and callouts from the sketch' : 'Generates a new design from the photo';
      if ($('#aiGo')) $('#aiGo').textContent = d ? 'Generate from drawing' : 'Generate from picture';
    };
    if ($('#aiMode')) { $('#aiMode').onchange = syncMode; syncMode(); }
    if ($('#aiGo')) $('#aiGo').onclick = () => runAI('design');
  } else {
    syncAIFocus();
    if ($('#aiRev')) $('#aiRev').onclick = () => runAI('revise');
  }
  const syncQ = () => {
    const preset = qualityFromUI();
    const hint = $('#aiQualityHint'); if (hint) hint.textContent = preset.id === 'fast' ? 'Fast runs one geometry pass and skips photo match unless you check the box below.' : 'After geometry passes, photo match compares a render to your image and may request fixes.';
  };
  if ($('#aiQuality')) {
    $('#aiQuality').onchange = () => {
      const preset = qualityFromUI();
      const vis = $('#aiVis'); if (vis) vis.checked = preset.visual;
      syncQ();
    };
    syncQ();
  }
  const syncProv = () => {
    if (!$('#aiProv')) return;
    const browser = $('#aiProv').value === 'anthropic';
    if ($('#aiKeyRow')) $('#aiKeyRow').style.display = browser ? 'flex' : 'none';
    const rem = $('#aiRemRow'); if (rem) rem.style.display = browser ? '' : 'none';
    checkConnection();
  };
  if ($('#aiProv')) { $('#aiProv').onchange = syncProv; $('#aiModel').onchange = checkConnection; $('#aiKey').onchange = checkConnection; $('#aiPing').onclick = checkConnection; syncProv(); }
  if ($('#aiStop')) $('#aiStop').onclick = () => S.ai.abort && S.ai.abort.abort();
}
function setAIStatus(html, show) {
  const el = $('#aiStatus'); if (!el) return;
  el.style.display = show === false ? 'none' : 'block';
  if (html != null) el.innerHTML = html;
}
function noteReasoning(spec) {
  const r = spec && spec.reasoning; if (!r) return;
  S.ai.reasoning = String(r).trim();
}
addEventListener('paste', e => { const f = [...(e.clipboardData ? e.clipboardData.files : [])].find(f => /^image\//.test(f.type)); if (f) { S.aiPanel = 'create'; openAI('create'); setImage(f); } });
function viewNow(name) { viewTo(name); if (tween) { camera.position.copy(tween.p1); controls.target.copy(tween.t1); tween = null; controls.update(); S.need = true; } }
function visualStatusHtml(vc, photoScore) {
  const bits = [];
  if (photoScore && (photoScore.iou != null || photoScore.rating)) {
    bits.push('<b>Silhouette score:</b> ' + esc(photoScore.rating || '—') +
      (photoScore.iou != null ? ' · IoU ' + Number(photoScore.iou).toFixed(2) : ' · IoU not measured'));
  }
  if (!vc) return bits.join('<br>');
  if (!vc.requested) bits.push('<b>LLM visual critic:</b> off for this Quality setting.');
  else if (vc.ran) bits.push('<b>LLM visual critic:</b> ran' + (vc.iou != null && !photoScore ? ' · IoU ' + vc.iou.toFixed(2) : '') + '.');
  else {
    const why = vc.skippedReason === 'no-renderer' ? 'no renderer available' : 'not enough rounds or geometry never passed — try Careful';
    bits.push('<b>LLM visual critic:</b> <span class="fail">could not run</span> (' + esc(why) + ').');
  }
  return bits.join('<br>');
}
async function runAI(task) {
  if (S.ai.busy) return; task = task || 'design';
  const kind = ($('#aiProv') && $('#aiProv').value) || (location.protocol !== 'file:' ? 'proxy' : 'anthropic');
  const key = ($('#aiKey') && $('#aiKey').value.trim()) || (() => { try { return localStorage.getItem('image-to-cad.key') || ''; } catch (e) { return ''; } })();
  const model = ($('#aiModel') && $('#aiModel').value) || AI_MODELS[0].id;
  if (kind === 'anthropic' && !key) return toast('Paste your Anthropic API key in Advanced');
  if (task === 'design' && !S.ai.img) return toast(S.aiMode === 'drawing' ? 'Choose a drawing first' : 'Choose a picture first');
  if (task === 'revise' && !S.spec) return toast('Load a design first');
  if (CAD.shop && CAD.shop.state.mode === 'shop' && task === 'design') {
    S.shopScreen = 'progress';
    CAD.shop.state.startedAt = CAD.shop.state.startedAt || Date.now();
    CAD.shop.state.stepId = 'read';
    CAD.shop.state.statusLine = 'Reading your photo…';
  }
  let hints = task === 'revise' ? ($('#aiRevise') && $('#aiRevise').value.trim()) : ($('#aiHints') && $('#aiHints').value.trim()) || '';
  if (task === 'revise' && !hints) return toast('Describe the changes you want');
  if (task === 'design' && CAD.shop && CAD.shop.state.mode === 'shop') {
    const bits = [];
    if (CAD.shop.state.materialsBrief) bits.push(CAD.shop.state.materialsBrief);
    if (CAD.shop.state.referenceNotes) bits.push('User-provided reference/listing details and design changes (not independently verified): ' + CAD.shop.state.referenceNotes);
    if (CAD.shop.state.knownSize && !CAD.shop.state.noSize) {
      const ks = CAD.shop.state.knownSize;
      [['wLabel', 'target width'], ['dLabel', 'target depth'], ['hLabel', 'target height']].forEach(([key, label]) => {
        if (ks[key]) bits.push(label + ': ' + ks[key]);
      });
    } else if (CAD.shop.state.noSize) bits.push('No target build size chosen — preserve image proportions and keep dimensions provisional');
    (CAD.shop.state.assumptions || []).forEach(a => bits.push(a));
    if (bits.length) hints = (hints ? hints + '. ' : '') + bits.join('. ');
  }
  const inputMode = (task === 'design' && $('#aiMode') && $('#aiMode').value === 'drawing') ? 'drawing' : 'photo';
  S.aiMode = inputMode;
  const preset = qualityFromUI();
  const visual = $('#aiVis') ? $('#aiVis').checked : preset.visual;
  const maxRounds = preset.rounds;
  let dimFields = task === 'design' ? { w: ($('#aiW') || {}).value, d: ($('#aiD') || {}).value, h: ($('#aiH') || {}).value } : {};
  if (task === 'design' && CAD.shop && CAD.shop.state.knownSize && !CAD.shop.state.noSize) {
    const ks = CAD.shop.state.knownSize;
    if (ks.wMm) dimFields.w = dimFields.w || (ks.wMm / 25.4).toFixed(3);
    if (ks.dMm) dimFields.d = dimFields.d || (ks.dMm / 25.4).toFixed(3);
    if (ks.hMm) dimFields.h = dimFields.h || (ks.hMm / 25.4).toFixed(3);
  }
  const metrics = CAD.vision.parseDims(hints, dimFields);
  const focusJoint = task === 'revise' ? focusJointPayload() : null;
  if (focusJoint && !focusJoint.requestedMethod) {
    const m = /method id:\s*([a-z0-9_]+)/i.exec(hints);
    if (m) focusJoint.requestedMethod = m[1];
  }
  let focusIds = (task === 'revise' && $('#aiFocusOnly') && $('#aiFocusOnly').checked) ? selectedPartIds() : [];
  if (focusJoint && $('#aiFocusOnly') && $('#aiFocusOnly').checked) {
    focusIds = [focusJoint.cutId, focusJoint.addId].filter(Boolean);
  }
  const focusParts = focusIds.map(id => ({ id, name: (S.M.defs.get(id) || {}).name || id }));
  if ($('#aiRem') && $('#aiRem').checked) { try { localStorage.setItem('image-to-cad.key', key); } catch (e) { } }
  let pastExamples = [];
  let chairFewShot = null;
  try {
    const bank = await CAD.store.readExamples();
    pastExamples = CAD.store.pickExamples(bank, { n: 1, object: hints });
  } catch (e) { /* optional */ }
  try {
    const ex = window.EXAMPLES || {};
    const kind = CAD.store.pickChairFewShotKind ? CAD.store.pickChairFewShotKind(null, hints) : 'dining';
    const src = (kind === 'lakin' && ex['lakin-chair']) || ex['dining-chair'] || ex['lakin-chair'] || null;
    if (src && CAD.store.chairFewShotFromExample) {
      chairFewShot = CAD.store.chairFewShotFromExample(src, (kind === 'lakin' && ex['lakin-chair']) ? 'lakin' : 'dining');
    }
    if (chairFewShot && task === 'design' && (CAD.store.looksLikeSeating(hints) || !pastExamples.length)) {
      pastExamples = [chairFewShot].concat(pastExamples).slice(0, 2);
    }
  } catch (e) { /* optional */ }
  let aiDocId = null;
  if (task === 'design') {
    if (isDemo()) { if (!S.docId || !S.docs[S.docId]) return toast('The demo project is not ready'); aiDocId = S.docId; }
    else { persistActive(); aiDocId = addDoc(blankSpec('AI design'), { name: 'AI design' }); refreshDocSel(); }
  }
  const adoptAIDoc = () => { if (aiDocId) { S.docId = aiDocId; aiDocId = null; refreshDocSel(); } };
  S.ai.busy = true; S.ai.log = []; S.ai.reasoning = ''; if (task === 'design') S.ai.inventory = null;
  const runId = CAD.store.newRunId ? CAD.store.newRunId() : ('r' + Date.now().toString(36));
  const go = $('#aiGo'), rev = $('#aiRev'), stop = $('#aiStop');
  if (go) go.disabled = true; if (rev) rev.disabled = true; if (stop) stop.disabled = false;
  const ac = new AbortController(); S.ai.abort = ac;
  const t0 = Date.now();
  setAIStatus('<b>Status:</b> starting…', true);
  aiLog('Run ' + runId + ' · ' + model + ' · Quality ' + preset.label + ' (' + maxRounds + ' round' + (maxRounds === 1 ? '' : 's') + (visual ? ', photo match on' : ', photo match off') + ')' + (inputMode === 'drawing' ? ' · drawing' : '') +
    (focusJoint ? ' · joint ' + (focusJoint.cutName || focusJoint.cutId) + '↔' + (focusJoint.addName || focusJoint.addId) + (focusJoint.requestedMethod ? ' → ' + focusJoint.requestedMethod : '') :
      (focusParts.length ? ' · focused on ' + focusParts.map(p => p.name).join(', ') : '')));
  if (CAD.store.trackEvent) {
    CAD.store.trackEvent({
      type: 'run_started', runId, domain: 'furniture', task, inputMode, quality: preset.id, model,
      staged: task === 'design', visual: !!visual
    });
  }
  if (CAD.analytics) {
    CAD.analytics.capture(task === 'revise' ? 'revise_started' : 'create_started', {
      runId, quality: preset.id, model, inputMode, visual: !!visual
    });
  }
  try {
    const res = await CAD.vision.run({
      image: S.ai.img, hints, metrics, dimFields, inputMode, task, focusParts, focusJoint, pastExamples, chairFewShot, runId,
      quality: preset.id, domain: 'furniture',
      prevSpec: task === 'revise' ? S.spec : null, provider: { kind, apiKey: key, model },
      maxRounds, visual, signal: ac.signal, onLog: (m) => { aiLog(m); setAIStatus('<b>Status:</b> ' + esc(m), true); },
      onInventory: (inv) => {
        S.ai.inventory = inv; S.ai.refOpen = true; syncRefPane();
        setAIStatus('<b>Status:</b> inventory captured', true);
        if (CAD.shop) {
          CAD.shop.state.stepId = 'build';
          CAD.shop.state.statusLine = 'Building the model…';
          const notes = ((inv && inv.notes) || '') + ' ' + ((inv && inv.object) || '');
          if (/organic|sculpt|carved|irregular|live.?edge/i.test(notes)) CAD.shop.state.scopeTier = 'blank';
          else if (/unclear|ambiguous|need more|cannot tell/i.test(notes)) CAD.shop.state.scopeTier = 'ask';
          else CAD.shop.state.scopeTier = 'full';
        }
      },
      onSpec: (spec) => {
        noteReasoning(spec); adoptAIDoc();
        if (loadSpec(spec, {}, true)) {
          viewNow('iso'); setSpecText(); renderInspect(); syncRefPane();
          if (CAD.shop) { CAD.shop.state.bestSpec = JSON.parse(JSON.stringify(spec)); CAD.shop.state.stepId = 'check'; }
        }
      },
      silhouetteIoU, render: async (spec) => {
        adoptAIDoc(); loadSpec(spec, {}, true); viewNow('iso'); await frames(4);
        const url = renderer.domElement.toDataURL('image/jpeg', .85);
        if (CAD.shop && CAD.shop.state.mode === 'shop') {
          CAD.shop.state.previews.push(url);
          if (CAD.shop.state.previews.length > 6) CAD.shop.state.previews.shift();
          CAD.shop.state.round = (CAD.shop.state.round || 0) + 1;
          CAD.shop.state.stepId = 'adjust';
          if (S.shopScreen === 'progress') renderAI();
        }
        return url;
      }
    });
    res.spec.__ai = true; if (res.inventory) S.ai.inventory = res.inventory; noteReasoning(res.spec); adoptAIDoc(); loadSpec(res.spec, {}, true); viewNow('iso'); setSpecText();
    S.ai.refOpen = true; syncRefPane();
    const unlabeled = (res.rep && res.rep.unlabeledContacts && res.rep.unlabeledContacts.length) || 0;
    S.lastRun = {
      runId, task, visualCritic: res.visualCritic || null, photoScore: res.photoScore || null, at: Date.now(), hints, metrics,
      inventory: res.inventory || null, model, quality: preset.id,
      geometryOk: !!(res.rep && res.rep.ok),
      likenessPenalty: res.rep && res.rep.likeness ? res.rep.likeness.penalty : null,
      round: res.round || null
    };
    if (CAD.shop && CAD.shop.state.mode === 'shop' && task === 'design') {
      CAD.shop.state.stepId = 'lists';
      CAD.shop.state.statusLine = 'Making your lists…';
      CAD.shop.state.bestSpec = JSON.parse(JSON.stringify(res.spec));
      if (S.docId && S.docs[S.docId]) CAD.shop.persistJob(S.docs[S.docId]);
    }
    if (CAD.store.trackEvent) {
      CAD.store.trackEvent({
        type: 'run_finished', runId, domain: 'furniture',
        geometryOk: !!(res.rep && res.rep.ok),
        rounds: res.round || null,
        likenessPenalty: S.lastRun.likenessPenalty,
        iou: res.photoScore && res.photoScore.iou != null ? res.photoScore.iou : (res.visualCritic && res.visualCritic.iou != null ? res.visualCritic.iou : null),
        photoRating: res.photoScore && res.photoScore.rating ? res.photoScore.rating : null,
        unlabeledContacts: unlabeled,
        durationMs: Date.now() - t0
      });
    }
    if (CAD.analytics) {
      const props = {
        runId, geometryOk: !!(res.rep && res.rep.ok), rounds: res.round || null,
        likenessPenalty: S.lastRun.likenessPenalty, unlabeledContacts: unlabeled,
        durationMs: Date.now() - t0, quality: preset.id,
        iou: res.photoScore && res.photoScore.iou != null ? res.photoScore.iou : null,
        photoRating: res.photoScore && res.photoScore.rating ? res.photoScore.rating : null
      };
      if (task === 'revise') CAD.analytics.capture('revise_applied', props);
      else CAD.analytics.capture('create_finished', props);
    }
    S.feedback = { rating: null, tags: [], note: '', pending: true };
    const vcMsg = visualStatusHtml(res.visualCritic, res.photoScore);
    setAIStatus('<b>Status:</b> ' + (res.rep.ok ? 'geometry checks passed' : 'loaded with remaining issues') + (vcMsg ? '<br>' + vcMsg : '') + '<br>Rate the match in Inspect.', true);
    if (CAD.shop && CAD.shop.state.mode === 'shop' && task === 'design') {
      S.shopScreen = 'review';
      renderAI();
      setTab('insp');
      renderInspect();
      toast(res.rep.ok ? 'Review the match — then plan the build' : 'Loaded with issues — fix or accept and check Lists');
    } else {
      toast(res.rep.ok ? 'Design ready — rate how well it matches in Inspect' : 'Design loaded with issues — see Check / log');
      closeAI(); setTab('insp'); renderInspect();
    }
  } catch (e) {
    aiLog('Error: ' + (e.name === 'AbortError' ? 'stopped' : e.message));
    setAIStatus('<b>Status:</b> <span class="fail">' + esc(e.name === 'AbortError' ? 'stopped' : e.message) + '</span>', true);
    toast('AI run failed: see the log');
    if (CAD.store.trackEvent) {
      CAD.store.trackEvent({
        type: 'run_finished', runId, domain: 'furniture',
        geometryOk: false, durationMs: Date.now() - t0,
        error: e.name === 'AbortError' ? 'aborted' : String(e.message || e).slice(0, 500)
      });
    }
    if (aiDocId) { delete S.docs[aiDocId]; writeWS(); refreshDocSel(); }
    if (CAD.shop && CAD.shop.state.mode === 'shop' && e.name !== 'AbortError') {
      S.shopScreen = 'intake';
      renderAI();
    }
  }
  finally { S.ai.busy = false; if (go) go.disabled = false; if (rev) rev.disabled = false; if (stop) stop.disabled = true; }
}
async function submitFeedback(rating) {
  S.feedback.rating = rating;
  const tags = S.feedback.tags || [];
  const note = S.feedback.note || '';
  try {
    const row = await CAD.store.addFeedback({
      rating, failureTags: tags, note,
      runId: (S.lastRun && S.lastRun.runId) || null,
      inventory: S.ai.inventory || (S.lastRun && S.lastRun.inventory) || null,
      hints: (S.lastRun && S.lastRun.hints) || '',
      metrics: (S.lastRun && S.lastRun.metrics) || null,
      visualCritic: (S.lastRun && S.lastRun.visualCritic) || null,
      model: (S.lastRun && S.lastRun.model) || ($('#aiModel') && $('#aiModel').value) || '',
      quality: (S.lastRun && S.lastRun.quality) || S.aiQuality || null,
      geometryOk: S.lastRun ? S.lastRun.geometryOk : null,
      likenessPenalty: S.lastRun ? S.lastRun.likenessPenalty : null,
      docId: S.docId,
      object: (S.ai.inventory && S.ai.inventory.object) || (S.spec && S.spec.name) || ''
    });
    if (CAD.store.mirrorFeedback) CAD.store.mirrorFeedback(row);
    if (CAD.analytics) CAD.analytics.capture('feedback_submitted', {
      runId: row.runId || null, rating: row.rating,
      failureTags: row.failureTags || [], quality: row.quality || null
    });
  } catch (e) { /* persist best-effort */ }
  S.feedback.pending = false;
  toast(rating === 'match' ? 'Thanks — marked as a match' : 'Thanks — feedback saved');
  renderInspect();
}
async function markExampleCorrect() {
  if (!S.spec) return toast('No design to save');
  try {
    const ex = await CAD.store.addExample({
      object: (S.ai.inventory && S.ai.inventory.object) || S.spec.name || '',
      runId: (S.lastRun && S.lastRun.runId) || null,
      inventory: S.ai.inventory || null,
      specSummary: CAD.store.summarizeSpec(S.spec),
      hints: (S.lastRun && S.lastRun.hints) || '',
      metrics: (S.lastRun && S.lastRun.metrics) || null,
      model: (S.lastRun && S.lastRun.model) || null,
      quality: (S.lastRun && S.lastRun.quality) || null
    });
    if (CAD.store.mirrorExample) CAD.store.mirrorExample(ex);
    if (!S.feedback.rating) await submitFeedback('match');
    else toast('Saved as a success example for future generates');
    S.feedback.pending = false;
    renderInspect();
  } catch (e) { toast('Could not save example: ' + e.message); }
}
function stanceFixAvailable() {
  if (!S.spec || !CAD.vision.stanceReviseHints) return false;
  const inv = (S.lastRun && S.lastRun.inventory) || S.ai.inventory;
  const hints = CAD.vision.stanceReviseHints(inv, S.spec);
  if (hints) return true;
  const r = S.lastRun && S.lastRun.photoScore && S.lastRun.photoScore.rating;
  return r === 'Close' || r === 'Close+';
}
function startStanceRevise() {
  const inv = (S.lastRun && S.lastRun.inventory) || S.ai.inventory;
  let text = CAD.vision.stanceReviseHints ? CAD.vision.stanceReviseHints(inv, S.spec) : '';
  if (!text) {
    text = 'Improve likeness to the reference photo: fix front leg lean, backrest rake, and put the rake break near seat height Hs. Keep overall size and parts that already match.';
  }
  if (S.feedback && S.feedback.note) text += ' User note: ' + S.feedback.note.trim();
  openAI('revise');
  const ta = $('#aiRevise'); if (ta) { ta.value = text; ta.focus(); }
  const q = $('#aiQuality'); if (q) { q.value = 'careful'; S.aiQuality = 'careful'; }
  toast('Revise prefilled for stance — review and Apply changes');
}
function feedbackCardHtml() {
  if (!S.feedback.pending && !S.lastRun) return '';
  const tags = CAD.store.FAILURE_TAGS || [];
  const selected = new Set(S.feedback.tags || []);
  const rate = S.feedback.rating;
  const showStance = stanceFixAvailable();
  return `<h3>Does this match your image?</h3>
    <div class="grid2" id="fbRates">
      <button type="button" class="btn sm${rate === 'match' ? ' on' : ''}" data-rate="match">Match</button>
      <button type="button" class="btn sm${rate === 'close' ? ' on' : ''}" data-rate="close">Close</button>
      <button type="button" class="btn sm${rate === 'wrong' ? ' on' : ''}" data-rate="wrong" style="grid-column:1/3">Wrong</button>
    </div>
    <div class="card" style="margin-top:8px"><b>What was off?</b> (optional)
      <div class="matrow" id="fbTags" style="margin-top:6px">${tags.map(t => `<button type="button" class="btn sm matbtn${selected.has(t) ? ' on' : ''}" data-tag="${esc(t)}">${esc(t)}</button>`).join('')}</div>
      <textarea id="fbNote" rows="2" placeholder="Optional note for next try" style="width:100%;margin-top:6px;background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:6px;padding:6px">${esc(S.feedback.note || '')}</textarea>
    </div>
    <div class="grid2" style="margin-top:8px">
      <button type="button" class="btn sm" id="fbSave">Save feedback</button>
      <button type="button" class="btn sm pri" id="fbCorrect">Mark correct for training</button>
    </div>
    ${showStance ? `<button type="button" class="btn sm pri" id="fbFixStance" style="width:100%;margin-top:8px">Fix stance with Revise…</button>` : ''}
    <div class="card" style="margin-top:6px;font-size:12px;color:var(--dim)">“Mark correct” stores a compact example used as few-shot guidance on later generates (stays in this browser). It does not fine-tune the cloud model.</div>
    ${S.lastRun && (S.lastRun.visualCritic || S.lastRun.photoScore) ? `<div class="card" style="margin-top:6px">${visualStatusHtml(S.lastRun.visualCritic, S.lastRun.photoScore)}</div>` : ''}`;
}
function bindFeedbackCard() {
  $$('#fbRates [data-rate]').forEach(b => b.onclick = () => { S.feedback.rating = b.dataset.rate; renderInspect(); });
  $$('#fbTags [data-tag]').forEach(b => b.onclick = () => {
    const t = b.dataset.tag, set = new Set(S.feedback.tags || []);
    if (set.has(t)) set.delete(t); else set.add(t);
    S.feedback.tags = [...set];
    b.classList.toggle('on');
  });
  const note = $('#fbNote'); if (note) note.oninput = () => { S.feedback.note = note.value; };
  const save = $('#fbSave'); if (save) save.onclick = () => { if (!S.feedback.rating) return toast('Pick Match, Close, or Wrong first'); submitFeedback(S.feedback.rating); };
  const ok = $('#fbCorrect'); if (ok) ok.onclick = () => markExampleCorrect();
  const fix = $('#fbFixStance'); if (fix) fix.onclick = () => startStanceRevise();
}



/* ---------------- automatic dimension drawing ---------------- */
function openDimensionDrawing() {
  if (!S.R.length) return toast('Add parts to the project before generating a drawing');
  const visible = S.R.filter(R => R.mesh && R.mesh.visible);
  if (!visible.length) return toast('Show at least one component before generating dimensions');
  const bounds = visible.map(R => {
    const b = new T.Box3().setFromObject(R.mesh), z = b.getSize(V(0,0,0)), c = b.getCenter(V(0,0,0));
    return { name: R.def.name || R.def.id || 'Component', x:z.x, y:z.y, z:z.z, cx:c.x, cy:c.y, cz:c.z };
  });
  const overall = visible.reduce((b,R) => b.union(new T.Box3().setFromObject(R.mesh)), new T.Box3());
  const size = overall.getSize(V(0,0,0));
  const fmt = n => (Math.round(n*100)/100).toLocaleString(undefined,{maximumFractionDigits:2});
  const escText = v => String(v).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const rows = bounds.map((p,i)=>'<tr><td>'+(i+1)+'</td><td>'+escText(p.name)+'</td><td>'+fmt(p.x)+'</td><td>'+fmt(p.y)+'</td><td>'+fmt(p.z)+'</td></tr>').join('');
  const callouts = (S.annotations || []).filter(n => n.type === 'material');
  const electricalSymbols = (S.annotations || []).filter(n => n.type === 'electrical');
  const allCallouts = [...callouts.map(n=>({...n,kind:'Material'})),...electricalSymbols.map(n=>({...n,kind:'Electrical symbol'}))];
  const calloutRows = allCallouts.map((n,i)=>'<tr><td>'+(i+1)+'</td><td>'+n.kind+'</td><td>'+escText(n.glyph||'')+' '+escText(n.text)+'</td><td>'+fmt(n.x)+'%, '+fmt(n.y)+'%</td><td>'+(n.x2==null?'—':fmt(n.x2)+'%, '+fmt(n.y2)+'%')+'</td></tr>').join('');
  const calloutMap = callouts.map((n,i)=>{
    const x=80+(Math.max(0,Math.min(100,Number(n.x)||0))/100)*840;
    const y=455+(Math.max(0,Math.min(100,Number(n.y)||0))/100)*145;
    const hasEnd=n.x2!=null&&n.y2!=null;
    const x2=80+(Math.max(0,Math.min(100,Number(n.x2)||0))/100)*840;
    const y2=455+(Math.max(0,Math.min(100,Number(n.y2)||0))/100)*145;
    return (hasEnd?'<line x1="'+x+'" y1="'+y+'" x2="'+x2+'" y2="'+y2+'" stroke="#d18b16" stroke-width="2" marker-end="url(#calloutArrow)"/>':'')+'<circle cx="'+x+'" cy="'+y+'" r="4" fill="#d18b16"/><text x="'+(x+7)+'" y="'+(y-7)+'" font-size="10" fill="#7c4a03">'+(i+1)+'. '+escText(n.text)+'</text>';
  }).join('');
  const title = escText(S.M && S.M.meta && S.M.meta.name || 'Untitled project');
  const rect = (x,y,w,h,label,sub) => '<g><rect x="'+x+'" y="'+y+'" width="'+w+'" height="'+h+'" rx="5" fill="#f7f9fc" stroke="#52647a" stroke-width="1.5"/><text x="'+(x+w/2)+'" y="'+(y+h/2-2)+'" text-anchor="middle" font-size="13" fill="#243247">'+label+'</text><text x="'+(x+w/2)+'" y="'+(y+h/2+17)+'" text-anchor="middle" font-size="11" fill="#52647a">'+sub+'</text></g>';
  const calloutSection = allCallouts.length
    ? '<text x="48" y="650" font-size="16" font-weight="700" fill="#172338">MATERIAL & ELECTRICAL CALLOUTS</text><text x="48" y="674" font-size="11" fill="#64748b">Material labels and electrical symbols are mapped from the viewport annotation layer, not projected onto orthographic views.</text><rect x="48" y="688" width="1004" height="165" rx="5" fill="#fbfcfe" stroke="#cbd5e1"/><defs><marker id="calloutArrow" markerWidth="6" markerHeight="6" refX="5" refY="3" orient="auto"><path d="M0,0 L6,3 L0,6 z" fill="#d18b16"/></marker></defs>'+calloutMap+'<foreignObject x="48" y="865" width="1004" height="'+Math.max(70,callouts.length*30+38)+'"><div xmlns="http://www.w3.org/1999/xhtml" style="font:12px Arial;color:#172338"><table style="border-collapse:collapse;width:100%"><thead><tr style="background:#fff3d6"><th style="padding:7px;text-align:left">#</th><th style="padding:7px;text-align:left">Type</th><th style="padding:7px;text-align:left">Label / symbol</th><th style="padding:7px">Position</th><th style="padding:7px">Arrow endpoint</th></tr></thead><tbody>'+calloutRows+'</tbody></table></div></foreignObject>'
    : '<text x="48" y="650" font-size="16" font-weight="700" fill="#172338">MATERIAL CALLOUTS</text><text x="48" y="676" font-size="12" fill="#64748b">No material callouts or electrical symbols have been added to this project.</text>';
  const height=allCallouts.length?Math.max(960,865+allCallouts.length*30+90):720;
  const footerY=height-24;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="1100" height="'+height+'" viewBox="0 0 1100 '+height+'"><rect width="1100" height="'+height+'" fill="white"/><text x="48" y="48" font-size="25" font-weight="700" fill="#172338">'+title+' | DIMENSION SHEET</text><text x="48" y="76" font-size="12" fill="#64748b">Generated from visible component geometry · units: mm · axis-aligned bounding dimensions</text><line x1="48" y1="95" x2="1052" y2="95" stroke="#ccd5df"/><text x="48" y="132" font-size="16" font-weight="700" fill="#172338">OVERALL ENVELOPE</text>'+rect(48,155,300,150,'TOP VIEW','X '+fmt(size.x)+' × Y '+fmt(size.y)+' mm')+rect(400,155,300,150,'FRONT VIEW','X '+fmt(size.x)+' × Z '+fmt(size.z)+' mm')+rect(752,155,300,150,'SIDE VIEW','Y '+fmt(size.y)+' × Z '+fmt(size.z)+' mm')+'<text x="48" y="350" font-size="16" font-weight="700" fill="#172338">COMPONENT DIMENSIONS</text><text x="48" y="374" font-size="11" fill="#64748b">Bounding-box size for each visible component, in world X, Y and Z directions.</text><foreignObject x="48" y="392" width="1004" height="220"><div xmlns="http://www.w3.org/1999/xhtml" style="font:12px Arial;color:#172338"><table style="border-collapse:collapse;width:100%"><thead><tr style="background:#edf2f7"><th style="padding:8px;text-align:left">#</th><th style="padding:8px;text-align:left">Component</th><th style="padding:8px">X (mm)</th><th style="padding:8px">Y (mm)</th><th style="padding:8px">Z (mm)</th></tr></thead><tbody>'+rows+'</tbody></table></div></foreignObject>'+calloutSection+'<text x="48" y="'+footerY+'" font-size="10" fill="#9a3412">Preliminary CAD dimensions only. Verify critical sizes, hole centres, tolerances and manufacturing datums before fabrication.</text></svg>';
  let panel=document.getElementById('nxDimensionSheet');
  if(!panel){panel=document.createElement('div');panel.id='nxDimensionSheet';panel.style.cssText='position:fixed;inset:0;z-index:10020;background:rgba(5,12,24,.82);display:none;overflow:auto;padding:18px;';document.body.appendChild(panel);}
  panel.innerHTML='<div style="max-width:1120px;margin:2vh auto;background:#fff;color:#172338;border-radius:14px;padding:16px;box-shadow:0 18px 60px #0008"><div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px"><b style="font-size:18px">Automatic dimension drawing</b><span style="flex:1"></span><button type="button" class="btn" id="nxDimSvg">Download SVG</button><button type="button" class="btn pri" id="nxDimPrint">Print / Save PDF</button><button type="button" class="btn" id="nxDimClose">Close</button></div><div style="overflow:auto;border:1px solid #dbe3ec">'+svg+'</div><p style="font-size:12px;color:#64748b">Includes material labels, leader arrows and a callout schedule. The callout map represents annotation positions in the viewport, not exact projected component geometry. This drawing does not infer hole centres, thread callouts, tolerances or hidden internal features.</p></div>';
  panel.style.display='block';
  panel.querySelector('#nxDimClose').onclick=()=>panel.style.display='none';
  panel.querySelector('#nxDimSvg').onclick=()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}));a.download='nexoron-dimension-sheet.svg';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);};
  panel.querySelector('#nxDimPrint').onclick=()=>{const w=window.open('','_blank');if(!w)return toast('Allow pop-ups to print the drawing');w.document.write('<!doctype html><html><head><title>Dimension sheet</title><style>@page{size:A4 landscape;margin:8mm}body{margin:0}svg{width:100%;height:auto}*{box-sizing:border-box}</style></head><body>'+svg+'<script>window.onload=()=>window.print()<\\/script></body></html>');w.document.close();};
}


/* ---------------- material callout picker and arrows ---------------- */
const NX_MATERIALS = {
  'Metals':['Aluminium','Mild steel','Stainless steel 304','Stainless steel 316','Carbon steel','Tool steel','Titanium','Copper','Brass','Bronze','Cast iron','Galvanised steel','Zinc','Nickel','Tin'],
  'Plastics':['ABS','PLA','PETG','Polycarbonate (PC)','Nylon (PA)','Acetal (POM)','HDPE','LDPE','PVC','Acrylic (PMMA)','Polypropylene (PP)','PEEK','PTFE','UHMWPE','Fibreglass (GFRP)','Carbon-fibre composite'],
  'Rubber & elastomers':['Natural rubber','EPDM','Nitrile (NBR)','Silicone rubber','Neoprene','Polyurethane (PU)','Viton / FKM','Butyl rubber','SBR'],
  'Wood & composites':['Plywood','MDF','Birch plywood','Oak','Beech','Pine','Hardwood','Softwood','MDF laminate','HPL laminate'],
  'Other':['Glass','Ceramic','Concrete','Foam','Leather','Cork','Adhesive','Paint / coating']
};
let nxMaterialDrag=null;
function ensureMaterialPicker(){
  if(document.getElementById('nxMaterialPicker'))return;
  const style=document.createElement('style');style.textContent='#nxMaterialPicker{position:absolute;z-index:40;left:12px;top:12px;width:min(280px,calc(100% - 24px));background:#111b2b;color:#f4f7fb;border:1px solid #34445a;border-radius:12px;padding:10px;box-shadow:0 8px 28px #0006}#nxMaterialPicker select{width:100%;max-height:38px;padding:9px;background:#202e42;color:white;border:1px solid #52647a;border-radius:7px}#nxMaterialPicker .nxMatHint{font-size:11px;color:#b7c4d5;margin:7px 0 2px}.nxCaption.nxElectricalLabel{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;display:flex;align-items:center;gap:5px;background:#102b3b;color:#e8f7ff;border:1px solid #46b8d4;border-radius:7px;padding:5px 7px;white-space:nowrap;z-index:4;font:12px Arial;box-shadow:0 2px 8px #0005}.nxElectricalLabel{touch-action:none;cursor:move}.nxElectricalLabel .nxElecRotWrap{display:inline-flex;transform-origin:center;align-items:center;justify-content:center;width:54px;height:28px;flex:0 0 54px}.nxElectricalLabel .nxElecVector{width:54px;height:28px;flex:0 0 54px;color:#72e0ff;overflow:visible}.nxElectricalLabel .nxElecVector path,.nxElectricalLabel .nxElecVector circle,.nxElectricalLabel .nxElecVector rect{fill:none;stroke:currentColor;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round}.nxCaption.nxMaterialLabel{position:absolute;transform:translate(-50%,-50%);pointer-events:auto;background:#17283b;color:#fff;border:1px solid #e0a52b;border-radius:7px;padding:6px 9px;box-shadow:0 2px 8px #0005;white-space:nowrap;z-index:3;touch-action:none}.nxCaption.nxMaterialLabel button{margin-left:8px}#nxMaterialPicker button{margin-top:7px;width:100%}';
  document.head.appendChild(style);
  const panel=document.createElement('div');panel.id='nxMaterialPicker';panel.innerHTML='<b>Material callouts</b><select id="nxMaterialSelect" size="1"><option value="">Choose a material…</option></select><div class="nxMatHint">Choose a material, then tap the drawing to place its label. Tap the label and drag to draw its arrow.</div><button type="button" class="btn sm" id="nxMaterialClose">Close</button>';
  const wrap=document.getElementById('vpwrap');wrap.appendChild(panel);
  const select=panel.querySelector('select');
  Object.entries(NX_MATERIALS).forEach(([group,items])=>{const opt=document.createElement('optgroup');opt.label=group;items.forEach(name=>{const o=document.createElement('option');o.value=name;o.textContent=name;opt.appendChild(o);});select.appendChild(opt);});
  select.onchange=()=>{if(!select.value)return;nxElectricalPending=null;const ep=document.getElementById('nxElectricalSelect');if(ep)ep.value='';nxMaterialDrag=select.value;select.value='';panel.querySelector('.nxMatHint').textContent='Tap the drawing where the material label should sit.';};
  panel.querySelector('#nxMaterialClose').onclick=()=>panel.remove();
  const toggle=document.createElement('button');toggle.type='button';toggle.id='nxMaterialToggle';toggle.className='btn sm';toggle.textContent='＋ Material callout';toggle.style.cssText='position:absolute;z-index:35;left:12px;top:12px';toggle.onclick=()=>{ensureMaterialPicker();const p=document.getElementById('nxMaterialPicker');if(p)p.style.display=p.style.display==='none'?'block':'none';};wrap.appendChild(toggle);
  panel.style.top='54px';
  const layer=document.getElementById('annotationLayer');
  layer.style.pointerEvents='auto';
  layer.addEventListener('pointerup',e=>{
    if(!nxMaterialDrag)return;
    const r=layer.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*100,y=(e.clientY-r.top)/r.height*100;
    const n=CAD.annotations.create(nxMaterialDrag,x,y,uid());if(n){n.type='material';S.annotations.push(n);renderAnnotations();persistActive();toast(nxMaterialDrag+' callout placed. Tap it and drag to add an arrow.');}
    nxMaterialDrag=null;
  });
}
function startMaterialArrow(id){
  const n=S.annotations.find(x=>x.id===id);if(!n)return;
  const layer=document.getElementById('annotationLayer');toast('Drag your finger to the feature and release to finish the arrow');
  const move=e=>{const r=layer.getBoundingClientRect();const x=(e.clientX-r.left)/r.width*100,y=(e.clientY-r.top)/r.height*100;n.x2=Math.max(0,Math.min(100,x));n.y2=Math.max(0,Math.min(100,y));};
  const up=e=>{move(e);layer.removeEventListener('pointerup',up);layer.removeEventListener('pointermove',move);renderAnnotations();persistActive();};
  layer.addEventListener('pointermove',move);layer.addEventListener('pointerup',up,{once:true});
}

/* ---------------- electrical schematic symbol picker ---------------- */
const NX_ELECTRICAL_SYMBOLS = {
  'Power & supply':[
    ['battery','Battery / DC supply','+ ┃┃ −'],['cell','Single cell','+ ┃│ −'],['ac-source','AC supply','(~)'],['dc-source','DC supply','⎓'],['earth','Protective earth','⏚'],['ground','Signal ground','⏚'],['chassis','Chassis ground','⏚']
  ],
  'Switching & protection':[
    ['switch','Open switch','—o/ o—'],['closed-switch','Closed switch','—o—o—'],['push-switch','Push button','—o▾o—'],['fuse','Fuse','—[ F ]—'],['breaker','Circuit breaker','—[ CB ]—'],['relay','Relay coil','[ K ]']
  ],
  'Passive components':[
    ['resistor','Resistor','—[ ]—'],['variable-resistor','Variable resistor','—[↗]—'],['potentiometer','Potentiometer','[↗]'],['capacitor','Capacitor','—┃ ┃—'],['polar-capacitor','Polarised capacitor','—┃) —'],['inductor','Inductor / coil','—∿∿—'],['transformer','Transformer',')))‖(((']
  ],
  'Semiconductors':[
    ['diode','Diode','—▷|—'],['led','LED','—▷| ⇗'],['zener','Zener diode','—▷┤—'],['npn','NPN transistor','NPN'],['pnp','PNP transistor','PNP'],['mosfet','MOSFET','MOS'],['bridge','Bridge rectifier','BR']
  ],
  'Loads & machines':[
    ['lamp','Lamp / indicator','⊗'],['motor','Motor','Ⓜ'],['generator','Generator','Ⓖ'],['buzzer','Buzzer','BZ'],['speaker','Speaker','SP'],['heater','Heating element','R']
  ],
  'Connections & signals':[
    ['connector','Connector / plug','○'],['terminal','Terminal','●'],['junction','Wire junction','●'],['crossing','Crossing wires (no join)','╳'],['no-connect','No connection','╳'],['antenna','Antenna','⋔'],['sensor','Sensor','S'],['voltmeter','Voltmeter','Ⓥ'],['ammeter','Ammeter','Ⓐ'],['fuse-link','Link','—▭—']
  ]
};
function ensureElectricalPicker(){
  if(document.getElementById('nxElectricalPicker'))return;
  const style=document.createElement('style');style.textContent='#nxElectricalPicker{position:absolute;z-index:41;left:12px;top:100px;width:min(300px,calc(100% - 24px));max-height:min(65vh,520px);overflow:auto;background:#111b2b;color:#f4f7fb;border:1px solid #34445a;border-radius:12px;padding:10px;box-shadow:0 8px 28px #0006}#nxElectricalPicker select{width:100%;padding:9px;background:#202e42;color:white;border:1px solid #52647a;border-radius:7px}.nxElecHint{font-size:11px;color:#b7c4d5;margin:7px 0}.nxElecPreview{display:flex;gap:9px;align-items:center;padding:8px;background:#1a2a3d;border-radius:7px;margin-top:7px}.nxElecPreview b{font-size:22px;color:#72e0ff;min-width:44px;text-align:center}#nxElectricalPicker button{margin-top:7px;width:100%}';
  document.head.appendChild(style);
  const panel=document.createElement('div');panel.id='nxElectricalPicker';
  panel.innerHTML='<b>Electrical drawing symbols</b><select id="nxElectricalSelect"><option value="">Choose a symbol…</option></select><div class="nxElecPreview"><b id="nxElecGlyphPreview">⌁</b><span id="nxElecNamePreview">Select a symbol</span></div><div class="nxElecHint">Choose a symbol, then tap the drawing to place it. Symbols are saved with this project and can be deleted using ×.</div><button type="button" class="btn sm" id="nxElectricalClose">Close</button>';
  const wrap=document.getElementById('vpwrap');wrap.appendChild(panel);
  const select=panel.querySelector('select'),lookup={};
  Object.entries(NX_ELECTRICAL_SYMBOLS).forEach(([group,items])=>{const opt=document.createElement('optgroup');opt.label=group;items.forEach(([id,name,glyph])=>{lookup[id]={id,name,glyph};const o=document.createElement('option');o.value=id;o.textContent=name;opt.appendChild(o);});select.appendChild(opt);});
  select.onchange=()=>{const item=lookup[select.value];if(!item){nxElectricalPending=null;return;}nxMaterialDrag=null;const mp=document.getElementById('nxMaterialSelect');if(mp)mp.value='';nxElectricalPending=item;panel.querySelector('#nxElecGlyphPreview').textContent=item.glyph;panel.querySelector('#nxElecNamePreview').textContent=item.name;};
  panel.querySelector('#nxElectricalClose').onclick=()=>{panel.style.display='none';nxElectricalPending=null;select.value='';};
  const toggle=document.createElement('button');toggle.type='button';toggle.id='nxElectricalToggle';toggle.className='btn sm';toggle.textContent='＋ Electrical symbols';toggle.style.cssText='position:absolute;z-index:35;left:150px;top:12px';toggle.onclick=()=>{const p=document.getElementById('nxElectricalPicker');if(p)p.style.display=p.style.display==='none'?'block':'none';};
  wrap.appendChild(toggle);
  const layer=document.getElementById('annotationLayer');
  layer.addEventListener('pointerup',e=>{
    if(!nxElectricalPending)return;
    if(e.target.closest('.nxElectricalLabel'))return;
    const r=layer.getBoundingClientRect(),x=(e.clientX-r.left)/r.width*100,y=(e.clientY-r.top)/r.height*100;
    const item=nxElectricalPending;
    const n=CAD.annotations.create(item.name,x,y,uid());
    if(n){n.type='electrical';n.symbolId=item.id;n.glyph=item.glyph;S.annotations.push(n);renderAnnotations();persistActive();toast(item.name+' symbol placed');}
    nxElectricalPending=null;select.value='';panel.querySelector('#nxElecGlyphPreview').textContent='⌁';panel.querySelector('#nxElecNamePreview').textContent='Select a symbol';
  });
}
let nxElectricalPending=null;

/* ---------------- UI wiring ---------------- */
function toast(t) { const e = $('#toast'); e.textContent = t; e.style.display = 'block'; clearTimeout(toast.t); toast.t = setTimeout(() => e.style.display = 'none', 2600); }
$$('#views button[data-v]').forEach(b => b.onclick = () => viewTo(b.dataset.v)); $('#bFit').onclick = () => fitView(); $('#exs').oninput = e => { S.exF = +e.target.value; applyTransforms(); };
$('#cmode').onchange = e => { S.mode = e.target.value; updateVisuals(); };
$('#bEdge').classList.add('on');
$('#bEdge').onclick = e => { const btn = e.currentTarget; S.edges = !S.edges; btn.classList.toggle('on', S.edges); updateVisuals(); };
$('#bSec').onclick = e => { const btn = e.currentTarget; S.sec.on = !S.sec.on; btn.classList.toggle('on', S.sec.on); if (S.sec.on && !S.sec.off) S.sec.off = Math.round(sceneBox().getCenter(V(0, 0, 0))[S.sec.axis]); applySection(); setTab('motion'); };
const dimBtn=document.createElement('button'); dimBtn.type='button'; dimBtn.id='bDimDrawing'; dimBtn.className='btn sm'; dimBtn.textContent='Dimension drawing'; dimBtn.title='Generate an automatic dimension sheet for the current assembly'; $('#bMeas').insertAdjacentElement('afterend',dimBtn); dimBtn.onclick=openDimensionDrawing;
ensureMaterialPicker();
ensureElectricalPicker();
$('#bMeas').title = isDemo() ? 'Measurement generator · Full Edition' : 'Dot-to-dot measure and model calibration';
$('#bNote').onclick = () => { S.noteMode = true; toast('Tap the model to place a caption box'); };
$('#bMeas').onclick = e => { if (isDemo()) return upgradeHint('Measurement generator'); const btn = e.currentTarget; S.meas.on = !S.meas.on; btn.classList.toggle('on', S.meas.on); applyNavMode(); if (!S.meas.on) clearMeasure(); toast(S.meas.on ? 'Measure: click two points (snaps to vertices)' : 'Measure off'); };
$('#bBom').onclick = () => { setTab('lists'); renderLists(); }; $('#bExp').onclick = () => setTab('export'); $('#tq').oninput = e => { S.q = e.target.value; buildTree(); }; $('#bShowAll').onclick = showAll;
$('#bNew').onclick = newDesign; $('#bDup').onclick = duplicateDesign; $('#bRename').onclick = renameDesign; $('#bDel').onclick = deleteDesign;
$('#docsel').onchange = e => { if (e.target.value && e.target.value !== S.docId) openDoc(e.target.value); };
function setPanels() {
  const m = $('main'); m.classList.toggle('left-off', !S.leftOn); m.classList.toggle('right-off', !S.rightOn);
  $('#edgeL').textContent = S.leftOn ? '‹' : '›'; $('#edgeR').textContent = S.rightOn ? '›' : '‹';
  $('#left').classList.toggle('open', S.leftOn); $('#right').classList.toggle('open', S.rightOn); S.need = true;
}
$('#edgeL').onclick = () => { S.leftOn = !S.leftOn; setPanels(); };
$('#edgeR').onclick = () => { S.rightOn = !S.rightOn; setPanels(); };
$('#bLeft').onclick = () => { S.leftOn = !S.leftOn; setPanels(); };
$('#bRight').onclick = () => { S.rightOn = !S.rightOn; setPanels(); };
$$('#navMode button').forEach(b => b.onclick = () => { S.nav = b.dataset.nav; applyNavMode(); });
$$('#movePlane button').forEach(b => b.onclick = () => { S.movePlane = b.dataset.plane; applyNavMode(); });
$('#bAI').onclick = () => { $('#aiBox').classList.contains('open') ? closeAI() : openAI(hasDesignParts() ? S.aiPanel || 'revise' : 'create'); };
$('#aiClose').onclick = closeAI;
$('#refHide').onclick = () => { S.ai.refOpen = false; syncRefPane(); };
$('#refShow').onclick = () => { S.ai.refOpen = true; syncRefPane(); };
syncRefPane();
function setTab(t) {
  if (t === 'ai') { openAI(); return; }
  S.rightOn = true; setPanels();
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t)); $('#right').classList.add('open');
  if (t === 'lists') renderLists();
  if (t === 'spec') renderSpecPane();
  if (t === 'export') renderExport();
  if (t === 'review') renderReview();
  if (t === 'insp') renderInspect();
  if (t === 'param') renderParam();
  if (t === 'motion') renderMotion();
}
$$('.tabs button').forEach(b => b.onclick = () => setTab(b.dataset.t));
const mobileHome = $('#mobileHome');
const mobileHomeMarkup = mobileHome ? mobileHome.innerHTML : '';
let mobileRouteName = 'home';
function mobileSetActive(route) {
  $$('.mobileNav [data-mobile-nav]').forEach(b => {
    const on = b.dataset.mobileNav === route;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
}
function mobileShowEditor() {
  document.body.classList.remove('mobile-home-open', 'mobile-scans-open', 'mobile-designs-open');
  mobileSetActive('');
  S.need = true;
}
function mobileDesignListHtml() {
  const docs = Object.values(S.docs || {}).sort((a, b) => (b.updated || 0) - (a.updated || 0));
  if (!docs.length) return `<div class="mobileListEmpty"><div class="mobileEmptyIcon">▱</div><b>No designs yet</b><p>Your saved CAD designs will appear here.</p><button type="button" class="mobileListAction" data-mobile-action="reference">Design from an image</button></div>`;
  return `<div class="mobileDesignList">${docs.map(d => `<button type="button" class="mobileDesignCard" data-open-doc="${esc(d.id)}"><b>${esc(d.name || 'Untitled design')}</b><span>${d.updated ? new Date(d.updated).toLocaleDateString() : 'Saved design'} →</span></button>`).join('')}</div>`;
}
async function mobileRenderRoute(route) {
  mobileRouteName = route;
  if (!mobileHome) return;
  if (route === 'editor') return mobileShowEditor();
  if (route === 'shop') {
    mobileShowEditor();
    if (!S.docId && Object.keys(S.docs || {}).length) openDoc(Object.keys(S.docs)[0]);
    mobileSetActive('shop');
    openPartCatalogue();
    return;
  }
  document.body.classList.add('mobile-home-open');
  document.body.classList.toggle('mobile-scans-open', route === 'scans');
  document.body.classList.toggle('mobile-designs-open', route === 'designs');
  mobileSetActive(route);
  if (route === 'home') {
    mobileHome.dataset.route = 'home';
    mobileHome.innerHTML = mobileHomeMarkup;
    const recent = $('#mobileRecentDesigns');
    if (recent) {
      const docs = Object.values(S.docs || {}).sort((a, b) => (b.updated || 0) - (a.updated || 0)).slice(0, 3);
      recent.innerHTML = docs.length ? `<div class="mobileDesignList">${docs.map(d => `<button type="button" class="mobileDesignCard" data-open-doc="${esc(d.id)}"><b>${esc(d.name || 'Untitled design')}</b><span>Open →</span></button>`).join('')}</div>` : '<div class="mobileEmptyIcon" aria-hidden="true">▱</div><p>Your saved designs will show up here.</p>';
    }
    return;
  }
  if (route === 'scans') {
    mobileHome.dataset.route = 'scans';
    mobileHome.innerHTML = `<div class="mobileHomeScroll"><p class="mobileEyebrow">YOUR WORKSHOP LIBRARY</p><h1>Your <em>scans</em></h1><p class="mobileIntro">Phone captures, reconstructed surfaces, and imported meshes saved on this device.</p><div id="mobileRouteList"></div></div>`;
    const list = await CAD.mobileScan.listHtml(); if ($('#mobileRouteList')) $('#mobileRouteList').innerHTML = list;
    return;
  }
  mobileHome.dataset.route = 'designs';
  mobileHome.innerHTML = `<div class="mobileHomeScroll"><p class="mobileEyebrow">YOUR WORKSHOP LIBRARY</p><h1>Your <em>designs</em></h1><p class="mobileIntro">Open a saved model to review dimensions, parts, and shop lists.</p>${mobileDesignListHtml()}</div>`;
}
function startDesignFromScan(scan) {
  const frames = scan && scan.frames || [];
  const chosen = ['low', 'middle', 'high'].map(phase => frames.find(f => f.phase === phase)).filter(Boolean);
  if (frames.length && chosen.length < 4) chosen.push(frames[Math.floor(frames.length * .72)] || frames[frames.length - 1]);
  newDesign();
  const st = CAD.shop.state;
  st.photos = chosen.slice(0, 4).map((f, i) => ({ url: f.dataUrl, role: ['front', 'side', 'rear', 'detail'][i] }));
  // A scan's PCA principal span is not guaranteed to mean furniture width,
  // depth, or height. Preserve the scale as evidence without assigning an axis.
  st.noSize = !scan.scaleDimension;
  if (scan.scaleDimension === 'w') st.knownSize = { wMm: scan.scaleMm, wLabel: `${scan.scaleValue} ${scan.scaleUnit}` };
  else if (scan.scaleDimension === 'd') st.knownSize = { dMm: scan.scaleMm, dLabel: `${scan.scaleValue} ${scan.scaleUnit}` };
  else if (scan.scaleDimension === 'h') st.knownSize = { hMm: scan.scaleMm, hLabel: `${scan.scaleValue} ${scan.scaleUnit}` };
  const report = scan.result || {};
  st.referenceNotes = [
    `Source: user-created phone photogrammetry scan “${scan.name}” (${frames.length} captured views).`,
    `User scale reference: ${scan.scaleValue} ${scan.scaleUnit} assigned to the ${scan.scaleSpan} principal span in the scan. This is a PCA mesh span, not a confirmed furniture width, depth, or height.`,
    report.approximate_bounds_mm ? `Approximate reconstructed spans: ${report.approximate_bounds_mm.map(n => Math.round(n) + ' mm').join(' × ')}.` : '',
    'Use the scan views and scale as evidence. Confirm overall dimensions and hidden construction. This first CAD draft uses the selected source views and scan measurements; the mesh is not yet automatically segmented into woodworking parts.'
  ].filter(Boolean).join('\n');
  S.ai.img = st.photos[0] && st.photos[0].url || null;
  S.aiPanel = 'create'; S.shopScreen = 'intake';
  renderAI();
  openAI('create');
  mobileShowEditor();
  toast('Scan views added — confirm dimensions before making the CAD draft');
}

/* ---------------- touch-first parts catalogue ---------------- */
const PART_CATALOGUE = [
  { id:'bar-magnet', name:'Bar magnet', category:'Magnets', dims:'40 × 10 × 5 mm', drawing:'<rect x="15" y="27" width="90" height="26" rx="5"/><path d="M60 27v26" stroke="#fff" stroke-width="2"/><text x="32" y="44">N</text><text x="82" y="44">S</text>', make:() => ({ id:'magnet_bar_'+Date.now().toString(36), name:'Bar magnet', group:'hardware', material:'steel', kind:'mesh', spec:'40 × 10 × 5 mm · catalogue part', prims:[{type:'box',min:[-20,-5,-2.5],max:[0,5,2.5]},{type:'box',min:[0,-5,-2.5],max:[20,5,2.5]}], instances:[{pos:[0,0,0]}] }) },
  { id:'disc-magnet', name:'Disc magnet', category:'Magnets', dims:'Ø20 × 5 mm', drawing:'<ellipse cx="60" cy="40" rx="34" ry="20"/><path d="M26 40v12c0 11 68 11 68 0V40" /><ellipse cx="60" cy="40" rx="34" ry="20"/>', make:() => ({ id:'magnet_disc_'+Date.now().toString(36), name:'Disc magnet', group:'hardware', material:'steel', kind:'mesh', spec:'Ø20 × 5 mm · catalogue part', prims:[{type:'cylinder',base:[0,0,-2.5],axis:'+z',length:5,r:10,seg:48}], instances:[{pos:[0,0,0]}] }) },
  { id:'ring-magnet', name:'Ring magnet', category:'Magnets', dims:'Ø25 × Ø10 × 5 mm', drawing:'<ellipse cx="60" cy="40" rx="38" ry="24"/><ellipse cx="60" cy="40" rx="14" ry="9"/><path d="M22 40v12c0 13 76 13 76 0V40M46 40v12c0 5 28 5 28 0V40"/>', make:() => ({ id:'magnet_ring_'+Date.now().toString(36), name:'Ring magnet', group:'hardware', material:'steel', kind:'mesh', spec:'Ø25 × Ø10 × 5 mm · catalogue part', prims:[{type:'tube',base:[0,0,-2.5],axis:'+z',length:5,ro:12.5,ri:5,seg:48}], instances:[{pos:[0,0,0]}] }) },
  { id:'horseshoe-magnet', name:'Horseshoe magnet', category:'Magnets', dims:'40 × 30 × 5 mm', drawing:'<path d="M28 55V35a32 24 0 0 1 64 0v20h-13V35a19 14 0 0 0-38 0v20z"/><path d="M28 55h13M79 55h13"/>', make:() => ({ id:'magnet_horseshoe_'+Date.now().toString(36), name:'Horseshoe magnet', group:'hardware', material:'steel', kind:'mesh', spec:'40 × 30 × 5 mm · simplified catalogue geometry', prims:[{type:'box',min:[-20,-15,-2.5],max:[-15,12,2.5]},{type:'box',min:[15,-15,-2.5],max:[20,12,2.5]},{type:'box',min:[-20,10,-2.5],max:[20,15,2.5]}], instances:[{pos:[0,0,0]}] }) }
  ,{ id:'hex-bolt', name:'Hex-head bolt', category:'Fasteners', dims:'M8 × 40 mm', drawing:'<path d="M38 25h44l8 10-8 10H38l-8-10z"/><path d="M60 45v28" stroke-width="8"/>', make:() => ({id:'fastener_bolt_'+Date.now().toString(36),name:'Hex-head bolt M8 × 40',group:'hardware',material:'steel',kind:'mesh',spec:'M8 × 40 mm · simplified catalogue geometry',prims:[{type:'cylinder',base:[0,0,-20],axis:'+z',length:40,r:4,seg:24},{type:'cylinder',base:[0,0,20],axis:'+z',length:5,r:6.5,seg:6}],instances:[{pos:[0,0,0]}]})},
  { id:'washer', name:'Flat washer', category:'Fasteners', dims:'M8 · Ø16 × 1.5 mm', drawing:'<ellipse cx="60" cy="40" rx="39" ry="25"/><ellipse cx="60" cy="40" rx="17" ry="11"/>', make:() => ({id:'fastener_washer_'+Date.now().toString(36),name:'Flat washer M8',group:'hardware',material:'steel',kind:'mesh',spec:'M8 · Ø16 × 1.5 mm',prims:[{type:'tube',base:[0,0,-.75],axis:'+z',length:1.5,ro:8,ri:4.2,seg:40}],instances:[{pos:[0,0,0]}]})},
  { id:'hex-nut', name:'Hex nut', category:'Fasteners', dims:'M8 · 13 mm AF × 6.5 mm', drawing:'<path d="M60 12 94 30v20L60 68 26 50V30z"/><circle cx="60" cy="40" r="12"/>', make:() => ({id:'fastener_nut_'+Date.now().toString(36),name:'Hex nut M8',group:'hardware',material:'steel',kind:'mesh',spec:'M8 · 13 mm AF × 6.5 mm · simplified hole',prims:[{type:'extrude',plane:'xy',profile:[[7.5,0],[3.75,6.5],[-3.75,6.5],[-7.5,0],[-3.75,-6.5],[3.75,-6.5]],range:[-3.25,3.25],holes:[{c:[0,0],r:4.2}]}],instances:[{pos:[0,0,0]}]})},
  { id:'ball-bearing', name:'Radial ball bearing', category:'Bearings', dims:'Ø30 × Ø10 × 9 mm', drawing:'<circle cx="60" cy="40" r="34"/><circle cx="60" cy="40" r="12"/><circle cx="60" cy="40" r="23" fill="none" stroke-dasharray="3 4"/>', make:() => ({id:'bearing_radial_'+Date.now().toString(36),name:'Radial ball bearing',group:'hardware',material:'steel',kind:'mesh',spec:'Ø30 × Ø10 × 9 mm · simplified race geometry',prims:[{type:'tube',base:[0,0,-4.5],axis:'+z',length:9,ro:15,ri:12,seg:48},{type:'tube',base:[0,0,-4.5],axis:'+z',length:9,ro:7.5,ri:5,seg:48}],instances:[{pos:[0,0,0]}]})},
  { id:'angle-bracket', name:'L angle bracket', category:'Brackets', dims:'40 × 40 × 3 mm', drawing:'<path d="M30 15h18v38h48v18H30z"/><circle cx="39" cy="34" r="4"/><circle cx="78" cy="62" r="4"/>', make:() => ({id:'bracket_angle_'+Date.now().toString(36),name:'L angle bracket',group:'hardware',material:'steel',kind:'mesh',spec:'40 × 40 × 3 mm · simplified bracket',prims:[{type:'box',min:[-20,-1.5,-20],max:[20,1.5,20]},{type:'box',min:[-20,-20,-1.5],max:[20,20,1.5]}],instances:[{pos:[0,0,0]}]})}
];
/* Expanded Full Edition catalogue. Geometry is native, editable Three.js mesh geometry in mm. */
function catalogueMeshPart(id,name,category,dims,material,prims,note) {
  return { id,name,category,dims,drawing:'<rect x="20" y="18" width="80" height="44" rx="7"/><path d="M28 40h64" stroke-width="2"/>',
    make:() => ({ id:'catalogue_'+id+'_'+Date.now().toString(36), name, group:'hardware', material, kind:'mesh',
      spec:dims+' · '+(note||'simplified parametric catalogue geometry; verify before manufacture'),
      prims:JSON.parse(JSON.stringify(prims)), instances:[{pos:[0,0,0]}] }) };
}
const EXTRA_PARTS = [
  catalogueMeshPart('wire-1c','Insulated wire, straight','Electrical','Ø4 × 100 mm','rubber',[{type:'cylinder',base:[0,0,-50],axis:'+z',length:100,r:2,seg:16}]),
  catalogueMeshPart('cable-2c','Two-core cable','Electrical','8 × 4 × 100 mm','rubber',[{type:'box',min:[-4,-2,-50],max:[4,2,50]},{type:'cylinder',base:[-1.5,0,-50],axis:'+z',length:100,r:.8,seg:12},{type:'cylinder',base:[1.5,0,-50],axis:'+z',length:100,r:.8,seg:12}]),
  catalogueMeshPart('terminal-block','2-way terminal block','Electrical','18 × 14 × 10 mm','printed',[{type:'box',min:[-9,-7,-5],max:[9,7,5]},{type:'cylinder',base:[-4,0,5],axis:'+z',length:2,r:2,seg:16},{type:'cylinder',base:[4,0,5],axis:'+z',length:2,r:2,seg:16}]),
  catalogueMeshPart('toggle-switch','Toggle switch','Electrical','12 × 12 × 28 mm','steel',[{type:'box',min:[-6,-6,-6],max:[6,6,6]},{type:'cylinder',base:[0,0,6],axis:'+z',length:16,r:2,seg:16},{type:'sphere',center:[0,0,22],r:3,seg:20}]),
  catalogueMeshPart('push-button','Panel push button','Electrical','Ø16 × 22 mm','steel',[{type:'cylinder',base:[0,0,-11],axis:'+z',length:22,r:8,seg:32},{type:'cylinder',base:[0,0,11],axis:'+z',length:3,r:6,seg:32}]),
  catalogueMeshPart('led-5mm','5 mm LED','Lighting','Ø5 × 8 mm','ledG',[{type:'cylinder',base:[0,0,-8],axis:'+z',length:6,r:2.5,seg:24},{type:'sphere',center:[0,0,0],r:2.5,seg:24}]),
  catalogueMeshPart('bulb-a60','A60 light bulb','Lighting','Ø60 × 105 mm','glass',[{type:'sphere',center:[0,0,24],r:30,seg:32},{type:'cylinder',base:[0,0,-16],axis:'+z',length:18,r:12,seg:32},{type:'cylinder',base:[0,0,-22],axis:'+z',length:6,r:10,seg:32}]),
  catalogueMeshPart('led-strip','LED strip segment','Lighting','10 × 2 × 100 mm','pcb',[{type:'box',min:[-5,-1,-50],max:[5,1,50]},{type:'box',min:[-2,-1.5,-42],max:[2,1.5,-38]},{type:'box',min:[-2,-1.5,-12],max:[2,1.5,-8]},{type:'box',min:[-2,-1.5,18],max:[2,1.5,22]}]),
  catalogueMeshPart('lamp-holder','Lamp holder body','Lighting','Ø28 × 35 mm','plastic',[{type:'cylinder',base:[0,0,-17.5],axis:'+z',length:35,r:14,seg:32},{type:'cylinder',base:[0,0,17.5],axis:'+z',length:5,r:9,seg:32}]),
  catalogueMeshPart('microphone-capsule','Microphone capsule','Audio','Ø20 × 35 mm','steel',[{type:'cylinder',base:[0,0,-17.5],axis:'+z',length:35,r:10,seg:32},{type:'sphere',center:[0,0,17.5],r:10,seg:24}]),
  catalogueMeshPart('mic-body','Handheld microphone body','Audio','Ø32 × 180 mm','steel',[{type:'cylinder',base:[0,0,-90],axis:'+z',length:150,r:16,seg:32},{type:'tube',base:[0,0,60],axis:'+z',length:30,ro:16,ri:13,seg:32}]),
  catalogueMeshPart('speaker-driver','Speaker driver','Audio','Ø100 × 35 mm','steel',[{type:'tube',base:[0,0,-17.5],axis:'+z',length:35,ro:50,ri:42,seg:48},{type:'cone',base:[0,0,-10],axis:'+z',length:25,r0:42,r1:7,seg:48},{type:'cylinder',base:[0,0,15],axis:'+z',length:5,r:7,seg:24}]),
  catalogueMeshPart('tweeter','Tweeter driver','Audio','Ø40 × 18 mm','steel',[{type:'cylinder',base:[0,0,-9],axis:'+z',length:18,r:20,seg:40},{type:'sphere',center:[0,0,7],r:9,seg:24}]),
  catalogueMeshPart('speaker-enclosure','Speaker enclosure block','Audio','120 × 80 × 180 mm','printed',[{type:'box',min:[-60,-40,-90],max:[60,40,90]}],'solid outer envelope only; internal cavity not modelled'),
  catalogueMeshPart('block-magnet','Block magnet','Magnets','30 × 15 × 8 mm','steel',[{type:'box',min:[-15,-7.5,-4],max:[15,7.5,4]}]),
  catalogueMeshPart('pot-magnet','Countersunk pot magnet','Magnets','Ø25 × 8 mm','steel',[{type:'cylinder',base:[0,0,-4],axis:'+z',length:8,r:12.5,seg:40},{type:'cone',base:[0,0,4],axis:'+z',length:2,r0:5,r1:2,seg:24}]),
  catalogueMeshPart('battery-aa','AA battery','Power','Ø14.5 × 50.5 mm','steel',[{type:'cylinder',base:[0,0,-25.25],axis:'+z',length:50.5,r:7.25,seg:32},{type:'cylinder',base:[0,0,25.25],axis:'+z',length:1,r:2.5,seg:24}]),
  catalogueMeshPart('battery-18650','18650 cell','Power','Ø18 × 65 mm','steel',[{type:'cylinder',base:[0,0,-32.5],axis:'+z',length:65,r:9,seg:32},{type:'cylinder',base:[0,0,32.5],axis:'+z',length:1,r:3,seg:20}]),
  catalogueMeshPart('battery-holder-2','2-cell battery holder','Power','34 × 20 × 55 mm','plastic',[{type:'box',min:[-17,-10,-27.5],max:[17,10,27.5]},{type:'cylinder',base:[-8,0,-22],axis:'+z',length:44,r:6.5,seg:24},{type:'cylinder',base:[8,0,-22],axis:'+z',length:44,r:6.5,seg:24}]),
  catalogueMeshPart('pcb-small','Small circuit board','Electronics','50 × 30 × 1.6 mm','pcb',[{type:'box',min:[-25,-15,-.8],max:[25,15,.8]},{type:'cylinder',base:[-21,-11,.8],axis:'+z',length:1,r:1.5},{type:'cylinder',base:[21,-11,.8],axis:'+z',length:1,r:1.5},{type:'cylinder',base:[-21,11,.8],axis:'+z',length:1,r:1.5},{type:'cylinder',base:[21,11,.8],axis:'+z',length:1,r:1.5}]),
  catalogueMeshPart('usb-c-port','USB-C receptacle envelope','Electronics','9 × 7 × 3 mm','steel',[{type:'box',min:[-4.5,-3.5,-1.5],max:[4.5,3.5,1.5]}]),
  catalogueMeshPart('flange-flat','Flat pipe flange','Flanges','Ø100 × Ø25 × 10 mm','steel',[{type:'tube',base:[0,0,-5],axis:'+z',length:10,ro:50,ri:12.5,seg:64},{type:'cylinder',base:[-35,-35,-5],axis:'+z',length:10,r:4,seg:20},{type:'cylinder',base:[35,-35,-5],axis:'+z',length:10,r:4,seg:20},{type:'cylinder',base:[-35,35,-5],axis:'+z',length:10,r:4,seg:20},{type:'cylinder',base:[35,35,-5],axis:'+z',length:10,r:4,seg:20}]),
  catalogueMeshPart('flange-slip-on','Slip-on flange','Flanges','Ø90 × Ø32 × 12 mm','steel',[{type:'tube',base:[0,0,-6],axis:'+z',length:12,ro:45,ri:16,seg:56},{type:'tube',base:[0,0,6],axis:'+z',length:20,ro:16,ri:13,seg:40}]),
  catalogueMeshPart('pipe-coupler','Straight pipe coupler','Plumbing','Ø32 × 45 mm','steel',[{type:'tube',base:[0,0,-22.5],axis:'+z',length:45,ro:16,ri:13,seg:40}]),
  catalogueMeshPart('pipe-elbow','90 degree pipe elbow envelope','Plumbing','Ø32 mm bore','steel',[{type:'cylinder',base:[0,0,-16],axis:'+z',length:32,r:16,seg:32},{type:'cylinder',base:[0,0,0],axis:'+x',length:32,r:16,seg:32}],'two intersecting cylindrical envelopes; not a swept pressure fitting'),
  catalogueMeshPart('o-ring','O-ring seal','Seals','Ø30 × 3 mm section','rubber',[{type:'tube',base:[0,0,-1.5],axis:'+z',length:3,ro:15,ri:12,seg:64}]),
  catalogueMeshPart('flat-gasket','Flat ring gasket','Seals','Ø60 × Ø30 × 2 mm','rubber',[{type:'tube',base:[0,0,-1],axis:'+z',length:2,ro:30,ri:15,seg:64}]),
  catalogueMeshPart('shaft-seal','Radial shaft seal envelope','Seals','Ø40 × Ø20 × 7 mm','rubber',[{type:'tube',base:[0,0,-3.5],axis:'+z',length:7,ro:20,ri:10,seg:56},{type:'tube',base:[0,0,-2],axis:'+z',length:4,ro:17,ri:15,seg:56}]),
  catalogueMeshPart('circlip','External circlip','Fasteners','Ø20 mm nominal','steel',[{type:'tube',base:[0,0,-1],axis:'+z',length:2,ro:10,ri:8.5,seg:48}],'closed ring envelope; split gap not modelled'),
  catalogueMeshPart('socket-screw','Socket head cap screw','Fasteners','M6 × 30 mm','steel',[{type:'cylinder',base:[0,0,-15],axis:'+z',length:30,r:3,seg:24},{type:'cylinder',base:[0,0,15],axis:'+z',length:6,r:5,seg:32}]),
  catalogueMeshPart('stud','Threadless stud envelope','Fasteners','M10 × 40 mm','steel',[{type:'cylinder',base:[0,0,-20],axis:'+z',length:40,r:5,seg:24}],'thread profile omitted'),
  catalogueMeshPart('spring','Compression spring envelope','Mechanical','Ø20 × 35 mm','steel',[{type:'tube',base:[0,0,-17.5],axis:'+z',length:35,ro:10,ri:8,seg:40}],'plain cylindrical envelope; coil wire not modelled'),
  catalogueMeshPart('shaft','Round shaft','Mechanical','Ø12 × 100 mm','steel',[{type:'cylinder',base:[0,0,-50],axis:'+z',length:100,r:6,seg:32}]),
  catalogueMeshPart('pulley','Single groove pulley envelope','Mechanical','Ø50 × 12 mm','steel',[{type:'cylinder',base:[0,0,-6],axis:'+z',length:12,r:25,seg:48},{type:'tube',base:[0,0,-6],axis:'+z',length:12,ro:8,ri:4,seg:32}]),
  catalogueMeshPart('spacer','Round spacer sleeve','Mechanical','Ø16 × Ø8 × 10 mm','steel',[{type:'tube',base:[0,0,-5],axis:'+z',length:10,ro:8,ri:4,seg:40}]),
  catalogueMeshPart('hinge-barrel','Hinge barrel','Hardware','Ø10 × 30 mm','steel',[{type:'tube',base:[0,0,-15],axis:'+z',length:30,ro:5,ri:2,seg:32}]),
  catalogueMeshPart('rubber-foot','Rubber equipment foot','Hardware','Ø25 × 12 mm','rubber',[{type:'cylinder',base:[0,0,-6],axis:'+z',length:12,r:12.5,seg:32},{type:'cylinder',base:[0,0,6],axis:'+z',length:2,r:5,seg:24}]),
  catalogueMeshPart('mounting-plate','Mounting plate with envelope holes','Brackets','80 × 50 × 4 mm','steel',[{type:'box',min:[-40,-25,-2],max:[40,25,2]},{type:'cylinder',base:[-30,-15,-2],axis:'+z',length:4,r:3.5},{type:'cylinder',base:[30,-15,-2],axis:'+z',length:4,r:3.5},{type:'cylinder',base:[-30,15,-2],axis:'+z',length:4,r:3.5},{type:'cylinder',base:[30,15,-2],axis:'+z',length:4,r:3.5}],'hole cylinders are separate visual markers, not cut through the plate'),
  catalogueMeshPart('u-bracket','U mounting bracket envelope','Brackets','40 × 30 × 25 mm','steel',[{type:'box',min:[-20,-2,-12.5],max:[20,2,12.5]},{type:'box',min:[-20,-15,-2],max:[-16,15,2]},{type:'box',min:[16,-15,-2],max:[20,15,2]}])
];
PART_CATALOGUE.push(...EXTRA_PARTS);

/* Electrical category expansion: 125 additional editable component envelopes. */
function electricalPart(id,name,dims,prims,note) {
  return catalogueMeshPart('electrical-'+id,name,'Electrical',dims,'rubber',prims,note||'simplified editable external geometry; electrical ratings and internal construction are not represented');
}
const ELECTRICAL_COMPONENTS=[];
const wireGauges=[
 ['0p5',.5],['0p75',.75],['1p0',1],['1p5',1.5],['2p5',2.5],
 ['4',4],['6',6],['10',10],['16',16],['25',25],
 ['35',35],['50',50],['1p0-flex',1],['1p5-flex',1.5],['2p5-flex',2.5],
 ['4-flex',4],['6-flex',6],['10-flex',10],['16-flex',16],['25-flex',25]
];
wireGauges.forEach(([code,area])=>{
 const r=Math.max(.7,Math.sqrt(area/Math.PI));
 ELECTRICAL_COMPONENTS.push(electricalPart('copper-wire-'+code,'Insulated copper wire '+code+' mm²','Ø'+(r*2+1.5).toFixed(1)+' × 100 mm',[
  {type:'cylinder',base:[0,0,-50],axis:'+z',length:100,r:r+0.75,seg:16},
  {type:'cylinder',base:[0,0,-50],axis:'+z',length:100,r:r*.55,seg:16}
 ]));
});
const cableTypes=[
 ['2-core-round-3mm',2,3],['2-core-round-5mm',2,5],['2-core-round-7mm',2,7],
 ['3-core-round-5mm',3,5],['3-core-round-7mm',3,7],['3-core-round-9mm',3,9],
 ['4-core-round-7mm',4,7],['4-core-round-9mm',4,9],['5-core-round-9mm',5,9],
 ['5-core-round-12mm',5,12],['flat-twin-earth-6mm',2,6],['flat-twin-earth-8mm',2,8],
 ['coaxial-5mm',1,5],['screened-2core-6mm',2,6],['data-cat6-6mm',4,6]
];
cableTypes.forEach(([code,cores,d])=>{
 const prims=[{type:'cylinder',base:[0,0,-50],axis:'+z',length:100,r:d/2,seg:20}];
 for(let i=0;i<cores;i++) prims.push({type:'cylinder',base:[(i-(cores-1)/2)*Math.min(1.5,d/Math.max(cores,2)),0,-50],axis:'+z',length:100,r:Math.max(.45,d*.11),seg:12});
 ELECTRICAL_COMPONENTS.push(electricalPart('cable-'+code,'Electrical cable '+code,d+' mm × 100 mm',prims));
});
const conduit=[
 ['20mm-light',20,100],['20mm-heavy',20,100],['25mm-light',25,100],['25mm-heavy',25,100],
 ['32mm-medium',32,100],['32mm-heavy',32,100],['40mm-heavy',40,100],['50mm-heavy',50,100],
 ['flexible-20mm',20,100],['flexible-25mm',25,100]
];
conduit.forEach(([code,d,l])=>ELECTRICAL_COMPONENTS.push(electricalPart('conduit-'+code,'Electrical conduit '+code,d+' × '+l+' mm',[
 {type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:d/2,inner:d/2-2,seg:32}
])));
const glands=[
 ['M12',12,6],['M16',16,8],['M20',20,10],['M25',25,13],['M32',32,18],
 ['M40',40,24],['M50',50,30],['PG7',12.5,6],['PG9',15.2,8],['PG11',18.6,10]
];
glands.forEach(([code,d,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('cable-gland-'+code,'Cable gland '+code,'Ø'+d+' × '+h+' mm',[
 {type:'cylinder',base:[0,0,-h/2],axis:'+z',length:h,r:d/2,seg:24},
 {type:'cylinder',base:[0,0,h/2],axis:'+z',length:4,r:d*.38,seg:24},
 {type:'tube',base:[0,0,-h/2],axis:'+z',length:h,outer:d/2,inner:d*.3,seg:24}
])));
const breakers=[
 ['1P-6A',18,80],['1P-10A',18,80],['1P-16A',18,80],['1P-20A',18,80],['1P-32A',18,80],
 ['1P-40A',18,80],['2P-16A',36,80],['2P-32A',36,80],['3P-32A',54,80],['3P-63A',54,80]
];
breakers.forEach(([code,w,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('mcb-'+code.toLowerCase(),'Miniature circuit breaker '+code,w+' × 70 × '+h+' mm',[
 {type:'box',min:[-w/2,-35,-h/2],max:[w/2,35,h/2]},
 {type:'box',min:[-w*.22,-36,-h*.25],max:[w*.22,-30,h*.2]},
 {type:'box',min:[-w*.18,35,-h*.3],max:[w*.18,40,h*.3]}
])));
const fuseHolders=[
 ['5x20-panel',12,30],['6x30-panel',14,35],['5x20-inline',12,45],['blade-mini',16,32],
 ['blade-standard',20,38],['blade-maxi',30,45],['rail-10x38-1P',18,90],
 ['rail-10x38-2P',36,90],['rail-14x51-1P',26,105],['rail-14x51-3P',78,105]
];
fuseHolders.forEach(([code,w,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('fuse-holder-'+code,'Fuse holder '+code,w+' × 32 × '+h+' mm',[
 {type:'box',min:[-w/2,-16,-h/2],max:[w/2,16,h/2]},
 {type:'cylinder',base:[0,0,h/2],axis:'+z',length:3,r:Math.min(w,16)*.3,seg:20}
])));
const plugs=[
 ['UK-13A-plug',50,50,70],['EU-Schuko-plug',44,44,55],['US-type-B-plug',35,35,50],
 ['IEC-C13',26,32,30],['IEC-C14',26,32,30],['IEC-C7',18,8,28],
 ['IEC-C8',18,8,28],['IEC-C19',36,40,35],['IEC-C20',36,40,35],['industrial-16A-3pin',65,65,85]
];
plugs.forEach(([code,w,d,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('plug-'+code.toLowerCase(),'Power connector '+code,w+' × '+d+' × '+h+' mm',[
 {type:'box',min:[-w/2,-d/2,-h/2],max:[w/2,d/2,h/2]},
 {type:'cylinder',base:[-w*.22,0,h/2],axis:'+z',length:12,r:2,seg:12},
 {type:'cylinder',base:[w*.22,0,h/2],axis:'+z',length:12,r:2,seg:12}
])));
const switches=[
 ['1-way-rocker',25,30,20],['2-way-rocker',25,30,20],['double-pole-rocker',30,35,22],
 ['key-isolator-20A',45,45,65],['rotary-isolator-32A',70,70,90],
 ['emergency-stop-22mm',40,40,55],['foot-switch',80,60,35],['door-interlock',30,25,70],
 ['pull-cord-switch',85,55,35],['weatherproof-switch',75,75,55]
];
switches.forEach(([code,w,d,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('switchgear-'+code,'Electrical switchgear '+code,w+' × '+d+' × '+h+' mm',[
 {type:'box',min:[-w/2,-d/2,-h/2],max:[w/2,d/2,h/2]},
 {type:'cylinder',base:[0,0,h/2],axis:'+z',length:Math.max(4,h*.25),r:Math.min(w,d)*.22,seg:24}
])));
const contactors=[
 ['modular-1P-20A',18,65],['modular-2P-25A',36,70],['modular-3P-25A',54,75],
 ['3P-40A',55,85],['3P-63A',70,95],['3P-100A',90,110],
 ['thermal-overload-small',45,75],['thermal-overload-large',60,90],
 ['DIN-relay-1changeover',18,60],['DIN-relay-2changeover',36,60]
];
contactors.forEach(([code,w,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('contactor-'+code.toLowerCase(),'Contactor / control relay '+code,w+' × 65 × '+h+' mm',[
 {type:'box',min:[-w/2,-32,-h/2],max:[w/2,32,h/2]},
 {type:'box',min:[-w*.3,-34,-h*.2],max:[w*.3,-28,h*.2]}
])));
const enclosures=[
 ['junction-75',75,75,40],['junction-100',100,100,50],['junction-150',150,110,70],
 ['junction-200',200,150,80],['weatherproof-100',100,100,70],['weatherproof-150',150,110,90],
 ['weatherproof-200',200,150,100],['adaptable-300',300,200,120],
 ['consumer-unit-4way',160,220,90],['consumer-unit-8way',250,220,90]
];
enclosures.forEach(([code,w,d,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('enclosure-'+code,'Electrical enclosure '+code,w+' × '+d+' × '+h+' mm',[
 {type:'box',min:[-w/2,-d/2,-h/2],max:[w/2,d/2,h/2]},
 {type:'box',min:[-w*.46,-d*.46,h/2],max:[w*.46,d*.46,h/2+3]}
])));
const dinRails=[
 ['35mm-100',100],['35mm-200',200],['35mm-300',300],['mini-15mm-100',100],['mini-15mm-200',200]
];
dinRails.forEach(([code,l])=>ELECTRICAL_COMPONENTS.push(electricalPart('din-rail-'+code,'DIN mounting rail '+code,l+' × 35 × 7.5 mm',[
 {type:'box',min:[-l/2,-17.5,-3.75],max:[l/2,17.5,3.75]},
 {type:'box',min:[-l/2,-5,-6],max:[l/2,5,-3.75]}
])));
const isolators=[
 ['2P-20A',36,85],['2P-40A',45,90],['2P-63A',54,95],['4P-40A',72,100],['4P-63A',90,105]
];
isolators.forEach(([code,w,h])=>ELECTRICAL_COMPONENTS.push(electricalPart('isolator-'+code.toLowerCase(),'Electrical isolator '+code,w+' × 75 × '+h+' mm',[
 {type:'box',min:[-w/2,-37.5,-h/2],max:[w/2,37.5,h/2]},
 {type:'cylinder',base:[0,0,h/2],axis:'+z',length:12,r:Math.min(w,30)*.28,seg:24}
])));
PART_CATALOGUE.push(...ELECTRICAL_COMPONENTS);

/* Mechanical category expansion: 166 additional editable component models. */
function mechanicalPart(id,name,dims,prims,note) {
 return catalogueMeshPart('mechanical-'+id,name,'Mechanical',dims,'steel',prims,note||'simplified parametric mechanical geometry; check tolerances, material and load rating before manufacture');
}
const MECHANICAL_COMPONENTS=[];
const shaftSizes=[
 ['3x25',3,25],['4x40',4,40],['5x50',5,50],['6x60',6,60],['8x80',8,80],
 ['10x100',10,100],['12x120',12,120],['15x150',15,150],['16x160',16,160],['20x200',20,200],
 ['25x250',25,250],['30x300',30,300],['35x350',35,350],['40x400',40,400],
 ['keyed-10x100',10,100],['keyed-12x120',12,120],['keyed-16x160',16,160],
 ['hollow-12x100',12,100],['hollow-20x150',20,150],['hollow-25x200',25,200]
];
shaftSizes.forEach(([code,d,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('shaft-'+code,'Drive shaft '+code,d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:32},
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d*.38,seg:32}
])));
const springs=[
 ['compression-4x15',4,15],['compression-5x20',5,20],['compression-6x25',6,25],
 ['compression-8x30',8,30],['compression-10x40',10,40],['compression-12x50',12,50],
 ['compression-15x60',15,60],['compression-18x70',18,70],['compression-20x80',20,80],
 ['compression-25x100',25,100],['extension-6x30',6,30],['extension-8x40',8,40],
 ['extension-10x50',10,50],['extension-12x60',12,60]
];
springs.forEach(([code,d,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('spring-'+code,'Spring '+code,d+' × '+l+' mm',[
 {type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:d/2,inner:d*.28,seg:24}
])));
const pulleys=[
 ['20mm-single',20,6],['25mm-single',25,8],['30mm-single',30,8],['40mm-single',40,10],
 ['50mm-single',50,12],['60mm-single',60,12],['75mm-single',75,15],['100mm-single',100,18],
 ['30mm-double',30,10],['40mm-double',40,12],['50mm-double',50,14],['60mm-double',60,16],
 ['80mm-double',80,18],['100mm-double',100,20]
];
pulleys.forEach(([code,d,w])=>MECHANICAL_COMPONENTS.push(mechanicalPart('pulley-'+code,'Belt pulley '+code,'Ø'+d+' × '+w+' mm',[
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:d/2,seg:40},
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:d*.16,seg:24}
])));
const gears=[
 ['spur-20T',20,2],['spur-30T',30,2],['spur-40T',40,2],['spur-50T',50,2],
 ['spur-60T',60,2],['spur-80T',80,2],['spur-100T',100,2],['spur-120T',120,2],
 ['bevel-20T',20,2],['bevel-30T',30,2],['bevel-40T',40,2],['helical-30T',30,2],
 ['helical-40T',40,2],['helical-50T',50,2],['worm-wheel-30T',30,2],['worm-wheel-40T',40,2],
 ['planetary-ring-40T',40,2],['planetary-sun-20T',20,2],['ratchet-24T',24,2],['ratchet-36T',36,2]
];
gears.forEach(([code,teeth,module])=>{
 const d=teeth*module;
 MECHANICAL_COMPONENTS.push(mechanicalPart('gear-'+code,'Gear '+code,'Ø'+d+' × 8 mm, '+teeth+' teeth',[
  {type:'cylinder',base:[0,0,-4],axis:'+z',length:8,r:d/2,seg:Math.max(24,teeth*2)},
  {type:'cylinder',base:[0,0,-4],axis:'+z',length:8,r:d*.16,seg:24}
 ],'tooth count and pitch are labels; envelope is simplified and not a generated involute tooth profile'));
});
const couplings=[
 ['rigid-6mm',6,20],['rigid-8mm',8,25],['rigid-10mm',10,30],['rigid-12mm',12,35],
 ['rigid-16mm',16,40],['jaw-6mm',6,25],['jaw-8mm',8,30],['jaw-10mm',10,35],
 ['jaw-12mm',12,40],['beam-8mm',8,25],['beam-10mm',10,30],['beam-12mm',12,35]
];
couplings.forEach(([code,bore,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('coupling-'+code,'Shaft coupling '+code,'Ø'+(bore*2+10)+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:bore+5,seg:32},
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:bore,seg:24}
])));
const levers=[
 ['straight-50',50],['straight-75',75],['straight-100',100],['straight-150',150],
 ['offset-75',75],['offset-100',100],['offset-125',125],['crank-50',50],
 ['crank-75',75],['crank-100',100],['handle-100',100],['handle-150',150]
];
levers.forEach(([code,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('lever-'+code,'Operating lever '+code,l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:3,seg:20},
 {type:'cylinder',base:[0,0,l/2-8],axis:'+z',length:16,r:7,seg:24}
])));
const cams=[
 ['eccentric-20',20,4],['eccentric-30',30,5],['eccentric-40',40,6],['eccentric-50',50,8],
 ['disc-25',25,5],['disc-40',40,6],['disc-60',60,8],['barrel-20',20,30],
 ['barrel-30',30,40],['barrel-40',40,50]
];
cams.forEach(([code,d,w])=>MECHANICAL_COMPONENTS.push(mechanicalPart('cam-'+code,'Cam '+code,'Ø'+d+' × '+w+' mm',[
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:d/2,seg:32},
 {type:'cylinder',base:[d*.12,0,-w/2],axis:'+z',length:w,r:d*.12,seg:20}
])));
const rollers=[
 ['20x30',20,30],['25x40',25,40],['30x50',30,50],['40x60',40,60],
 ['50x80',50,80],['60x100',60,100],['70x120',70,120],['80x150',80,150],
 ['rubber-30x50',30,50],['rubber-40x60',40,60],['rubber-50x80',50,80],['rubber-60x100',60,100]
];
rollers.forEach(([code,d,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('roller-'+code,'Industrial roller '+code,'Ø'+d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:32},
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d*.18,seg:24}
])));
const rods=[
 ['threaded-6x100',6,100],['threaded-8x150',8,150],['threaded-10x200',10,200],
 ['threaded-12x250',12,250],['threaded-16x300',16,300],['threaded-20x400',20,400],
 ['square-10x100',10,100],['square-15x150',15,150],['square-20x200',20,200],
 ['flat-20x3x100',20,100],['flat-30x5x150',30,150],['flat-40x6x200',40,200]
];
rods.forEach(([code,d,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('rod-'+code,'Mechanical rod '+code,d+' mm × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:24}
])));
const hinges=[
 ['butt-50',50,30],['butt-75',75,35],['butt-100',100,40],['butt-150',150,45],
 ['continuous-100',100,25],['continuous-200',200,25],['barrel-40',40,12],['barrel-60',60,16]
];
hinges.forEach(([code,l,w])=>MECHANICAL_COMPONENTS.push(mechanicalPart('hinge-'+code,'Mechanical hinge '+code,l+' × '+w+' mm',[
 {type:'box',min:[-l/2,-w/2,-3],max:[l/2,w/2,3]},
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:4,seg:24}
])));
const flywheels=[
 ['50mm',50,8],['75mm',75,10],['100mm',100,12],['125mm',125,15],
 ['150mm',150,18],['200mm',200,20],['250mm',250,25],['300mm',300,30]
];
flywheels.forEach(([code,d,w])=>MECHANICAL_COMPONENTS.push(mechanicalPart('flywheel-'+code,'Flywheel '+code,'Ø'+d+' × '+w+' mm',[
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:d/2,seg:48},
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:d*.12,seg:24}
])));
const racks=[
 ['module-1-100',100],['module-1-150',150],['module-1-200',200],['module-1-300',300],
 ['module-2-100',100],['module-2-150',150],['module-2-200',200],['module-2-300',300]
];
racks.forEach(([code,l])=>MECHANICAL_COMPONENTS.push(mechanicalPart('rack-'+code,'Gear rack '+code,l+' × 12 × 10 mm',[
 {type:'box',min:[-l/2,-6,-5],max:[l/2,6,5]},
 {type:'box',min:[-l/2,-6,5],max:[l/2,6,8]}
 ],'rack tooth pitch is represented by a continuous simplified top rail')));
const handles=[
 ['knob-20',20],['knob-30',30],['knob-40',40],['star-30',30],
 ['star-40',40],['folding-60',60],['ball-25',25],['grip-100',100]
];
handles.forEach(([code,d])=>MECHANICAL_COMPONENTS.push(mechanicalPart('handle-'+code,'Machine handle '+code,'Ø'+d+' mm',[
 {type:'cylinder',base:[0,0,-d/2],axis:'+z',length:d,r:d*.22,seg:24},
 {type:'sphere',center:[0,0,d/2],r:d*.35,seg:24}
])));
const extraParts=[
 ['thrust-collar-10','Shaft thrust collar 10 mm bore',10,18,8],
 ['thrust-collar-12','Shaft thrust collar 12 mm bore',12,20,8]
];
extraParts.forEach(([code,name,bore,d,w])=>MECHANICAL_COMPONENTS.push(mechanicalPart(code,name,'Ø'+d+' × '+w+' mm',[
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:d/2,seg:24},
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:bore/2,seg:20}
])));

[
 ['spider-flex-6','Flexible spider coupling 6 mm',6,24],
 ['spider-flex-8','Flexible spider coupling 8 mm',8,28],
 ['spider-flex-10','Flexible spider coupling 10 mm',10,32],
 ['spider-flex-12','Flexible spider coupling 12 mm',12,36],
 ['spider-flex-16','Flexible spider coupling 16 mm',16,40],
 ['spider-flex-20','Flexible spider coupling 20 mm',20,45]
].forEach(([id,name,bore,d])=>MECHANICAL_COMPONENTS.push(mechanicalPart(id,name,'Ø'+d+' × 24 mm',[
 {type:'cylinder',base:[0,0,-12],axis:'+z',length:24,r:d/2,seg:24},
 {type:'cylinder',base:[0,0,-12],axis:'+z',length:24,r:bore/2,seg:20}
])));
PART_CATALOGUE.push(...MECHANICAL_COMPONENTS);

/* Motors and actuators category expansion: 84 additional editable component models. */
function motorPart(id,name,dims,prims,note) {
 return catalogueMeshPart('motor-'+id,name,'Motors and actuators',dims,'steel',prims,note||'simplified external motor or actuator envelope; winding, torque, speed and duty ratings are not represented');
}
const MOTOR_ACTUATOR_PARTS=[];
const dcMotors=[
 ['180',20,25],['260',24,30],['370',24,30],['550',36,57],['775-long',42,70],
 ['895',42,80],['895-long',42,90],['micro-6mm',6,15],['micro-8mm',8,16],
 ['micro-10mm',10,20],['micro-12mm',12,24],['micro-16mm',16,25],['micro-20mm',20,30],['micro-24mm',24,30]
];
dcMotors.forEach(([code,d,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('brushed-dc-'+code,'Brushed DC motor '+code,'Ø'+d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:32},
 {type:'cylinder',base:[0,0,l/2],axis:'+z',length:8,r:d*.22,seg:20},
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:2,r:d*.54,seg:32}
])));
const gearMotors=[
 ['N20-100rpm',12,26],['N20-300rpm',12,26],['N20-1000rpm',12,26],
 ['25GA-30rpm',25,55],['25GA-100rpm',25,55],['25GA-300rpm',25,55],
 ['37GB-30rpm',37,70],['37GB-100rpm',37,70],['37GB-300rpm',37,70],
 ['JGA25-370',25,60],['JGA37-520',37,72],['worm-40mm',40,80]
];
gearMotors.forEach(([code,d,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('gearmotor-'+code.toLowerCase(),'Geared DC motor '+code,'Ø'+d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l*.58,r:d*.34,seg:32},
 {type:'cylinder',base:[0,0,l*.08],axis:'+z',length:l*.42,r:d/2,seg:32},
 {type:'cylinder',base:[0,0,l/2],axis:'+z',length:10,r:d*.14,seg:20}
])));
const steppers=[
 ['NEMA8',20,20,30],['NEMA11',28,28,32],['NEMA14',35,35,36],
 ['NEMA17-long',42,42,60],['NEMA23',56,56,76],['NEMA24',60,60,80],
 ['NEMA34',86,86,98],['NEMA42',110,110,125]
];
steppers.forEach(([code,w,h,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('stepper-'+code.toLowerCase(),'Stepper motor '+code,w+' × '+h+' × '+l+' mm',[
 {type:'box',min:[-w/2,-h/2,-l/2],max:[w/2,h/2,l/2]},
 {type:'cylinder',base:[0,0,l/2],axis:'+z',length:20,r:5,seg:24},
 {type:'box',min:[-w*.35,-h*.35,-l/2-2],max:[w*.35,h*.35,-l/2]}
])));
const servos=[
 ['micro-9g',23,12,29],['mini-12g',27,13,30],['standard-20kg',40,20,40],
 ['standard-metal-gear',41,20,41],['large-35kg',55,20,60],['winch-25kg',40,20,45],
 ['continuous-rotation',40,20,40],['linear-servo-30mm',40,20,55]
];
servos.forEach(([code,w,h,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('servo-'+code,'Servo actuator '+code,w+' × '+h+' × '+l+' mm',[
 {type:'box',min:[-w/2,-h/2,-l/2],max:[w/2,h/2,l/2]},
 {type:'cylinder',base:[0,0,l/2],axis:'+z',length:8,r:5,seg:20},
 {type:'box',min:[-w*.7,-2,-l*.2],max:[w*.7,2,l*.2]}
])));
const brushless=[
 ['2204',28,30],['2205',28,32],['2207',28,34],['2306',29,33],
 ['2408',31,35],['2806',35,40],['2814',35,45],['3508',44,50],
 ['4114',50,55],['5010',60,65]
];
brushless.forEach(([code,d,h])=>MOTOR_ACTUATOR_PARTS.push(motorPart('brushless-'+code,'Brushless outrunner motor '+code,'Ø'+d+' × '+h+' mm',[
 {type:'cylinder',base:[0,0,-h/2],axis:'+z',length:h,r:d/2,seg:40},
 {type:'cylinder',base:[0,0,h/2],axis:'+z',length:8,r:d*.18,seg:24},
 {type:'cylinder',base:[0,0,-h/2],axis:'+z',length:4,r:d*.56,seg:40}
])));
const linear=[
 ['mini-10mm',10,35],['mini-25mm',25,50],['mini-50mm',50,75],['mini-100mm',100,125],
 ['12V-50mm',50,110],['12V-100mm',100,160],['12V-150mm',150,210],['12V-200mm',200,260],
 ['heavy-100mm',100,190],['heavy-200mm',200,290]
];
linear.forEach(([code,stroke,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('linear-actuator-'+code,'Linear actuator '+code,'stroke '+stroke+' mm, body '+l+' mm',[
 {type:'box',min:[-18,-18,-l/2],max:[18,18,l/2]},
 {type:'cylinder',base:[0,0,l/2-5],axis:'+z',length:stroke*.45,r:5,seg:20},
 {type:'cylinder',base:[0,0,l/2+stroke*.45-5],axis:'+z',length:10,r:7,seg:20}
])));
const solenoids=[
 ['push-6mm',12,20],['push-10mm',16,25],['push-15mm',20,32],['push-20mm',25,40],
 ['pull-10mm',16,25],['pull-20mm',25,40],['latching-12mm',20,35],['tubular-25mm',25,50]
];
solenoids.forEach(([code,d,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('solenoid-'+code,'Solenoid actuator '+code,'Ø'+d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:32},
 {type:'cylinder',base:[0,0,l/2],axis:'+z',length:12,r:d*.18,seg:20}
])));
const pumps=[
 ['micro-diaphragm-12V',30,45],['mini-peristaltic',35,55],['gear-pump-12V',40,60],
 ['centrifugal-12V',50,65],['submersible-DC',35,70],['air-pump-mini',25,40]
];
pumps.forEach(([code,d,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('pump-motor-'+code,'Small electric pump '+code,'Ø'+d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:32},
 {type:'cylinder',base:[0,0,l/2],axis:'+z',length:12,r:d*.25,seg:20},
 {type:'box',min:[-d*.65,-d*.65,-l/2],max:[d*.65,d*.65,-l/2+8]}
])));
const actuators=[
 ['rotary-12V-90deg',30,45],['rotary-12V-180deg',35,50],
 ['damper-24V',40,70],['valve-9g-servo',35,45],
 ['vibration-10mm',10,20],['vibration-coin-12mm',12,3]
];
actuators.forEach(([code,d,l])=>MOTOR_ACTUATOR_PARTS.push(motorPart('actuator-'+code,'Electromechanical actuator '+code,'Ø'+d+' × '+l+' mm',[
 {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:28},
 {type:'box',min:[-d*.7,-d*.7,l*.15],max:[d*.7,d*.7,l*.15+5]}
])));
PART_CATALOGUE.push(...MOTOR_ACTUATOR_PARTS);

/* Bearings and bushes category expansion: 70 editable component models. */
function bearingPart(id,name,dims,prims,note) {
 return catalogueMeshPart('bearing-'+id,name,'Bearings and bushes',dims,'steel',prims,note||'simplified bearing envelope; internal raceway, seals and load ratings are not manufacturing specifications');
}
const BEARING_BUSH_PARTS=[];
const deepGroove=[
 ['608',8,22,7],['6000',10,26,8],['6001',12,28,8],['6002',15,32,9],
 ['6003',17,35,10],['6004',20,42,12],['6005',25,47,12],['6006',30,55,13],
 ['6007',35,62,14],['6008',40,68,15],['6009',45,75,16],['6010',50,80,16],
 ['6200',10,30,9],['6201',12,32,10],['6202',15,35,11],['6203',17,40,12],
 ['6204',20,47,14],['6205',25,52,15],['6206',30,62,16],['6207',35,72,17],
 ['6208',40,80,18],['6209',45,85,19],['6210',50,90,20],['6304',20,52,15],
 ['6305',25,62,17],['6306',30,72,19],['6307',35,80,21],['6308',40,90,23]
];
deepGroove.forEach(([code,bore,od,w])=>BEARING_BUSH_PARTS.push(bearingPart('deep-groove-'+code,'Deep-groove ball bearing '+code,'Ø'+od+' × Ø'+bore+' × '+w+' mm',[
 {type:'tube',base:[0,0,-w/2],axis:'+z',length:w,outer:od/2,inner:bore/2,seg:40},
 {type:'tube',base:[0,0,-w/2],axis:'+z',length:w,outer:od*.39,inner:bore*.34,seg:40}
])));
const flanged=[
 ['F608',8,22,7],['F6000',10,26,8],['F6001',12,28,8],['F6002',15,32,9],
 ['F6200',10,30,9],['F6201',12,32,10],['F6202',15,35,11],['F6203',17,40,12]
];
flanged.forEach(([code,bore,od,w])=>BEARING_BUSH_PARTS.push(bearingPart('flanged-'+code,'Flanged ball bearing '+code,'Ø'+od+' × Ø'+bore+' × '+w+' mm',[
 {type:'tube',base:[0,0,-w/2],axis:'+z',length:w,outer:od/2,inner:bore/2,seg:36},
 {type:'cylinder',base:[0,0,-w/2-1],axis:'+z',length:2,r:od*.58,seg:36},
 {type:'cylinder',base:[0,0,-w/2-1],axis:'+z',length:2,r:od*.36,seg:36}
])));
const thrust=[
 ['51100',10,24,9],['51101',12,26,9],['51102',15,28,9],['51103',17,30,9],
 ['51104',20,35,10],['51105',25,42,11]
];
thrust.forEach(([code,bore,od,w])=>BEARING_BUSH_PARTS.push(bearingPart('thrust-'+code,'Thrust ball bearing '+code,'Ø'+od+' × Ø'+bore+' × '+w+' mm',[
 {type:'tube',base:[0,0,-w/2],axis:'+z',length:w,outer:od/2,inner:bore/2,seg:36},
 {type:'tube',base:[0,0,-w/2],axis:'+z',length:w,outer:od*.38,inner:od*.28,seg:36}
])));
const bushes=[
 ['sleeve-6x8x10',6,8,10],['sleeve-8x10x12',8,10,12],['sleeve-10x12x15',10,12,15],
 ['sleeve-12x14x15',12,14,15],['sleeve-15x17x20',15,17,20],['sleeve-20x23x25',20,23,25],
 ['sleeve-25x28x30',25,28,30],['sleeve-30x34x35',30,34,35],
 ['flanged-6x8x10',6,8,10],['flanged-8x10x12',8,10,12],
 ['flanged-10x12x15',10,12,15],['flanged-12x14x15',12,14,15],
 ['flanged-15x17x20',15,17,20],['flanged-20x23x25',20,23,25],
 ['polymer-8x10x12',8,10,12],['polymer-10x12x15',10,12,15],
 ['polymer-12x14x15',12,14,15],['polymer-20x23x25',20,23,25],
 ['bronze-10x12x15',10,12,15],['bronze-20x23x25',20,23,25]
];
bushes.forEach(([code,bore,od,l])=>BEARING_BUSH_PARTS.push(bearingPart('bush-'+code,'Sleeve bush '+code,'Ø'+od+' × Ø'+bore+' × '+l+' mm',[
 {type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:od/2,inner:bore/2,seg:32}
])));
const linearGuides=[
 ['LM6UU',6,12,19],['LM8UU',8,15,24],['LM10UU',10,19,29],
 ['LM12UU',12,21,30],['LM16UU',16,28,37],['LM20UU',20,32,42],
 ['LM25UU',25,40,59],['LM30UU',30,45,64]
];
linearGuides.forEach(([code,bore,od,l])=>BEARING_BUSH_PARTS.push(bearingPart('linear-'+code,'Linear ball bushing '+code,'Ø'+od+' × Ø'+bore+' × '+l+' mm',[
 {type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:od/2,inner:bore/2,seg:36},
 {type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:od*.36,inner:od*.28,seg:36}
])));
const rollers=[
 ['needle-8x12x10',8,12,10],['needle-10x14x12',10,14,12],
 ['needle-12x16x12',12,16,12],['needle-15x21x15',15,21,15],
 ['cam-follower-16',6,16,12],['cam-follower-19',8,19,12]
];
rollers.forEach(([code,bore,od,w])=>BEARING_BUSH_PARTS.push(bearingPart('roller-'+code,'Needle roller / cam follower '+code,'Ø'+od+' × Ø'+bore+' × '+w+' mm',[
 {type:'tube',base:[0,0,-w/2],axis:'+z',length:w,outer:od/2,inner:bore/2,seg:32},
 {type:'cylinder',base:[0,0,-w/2],axis:'+z',length:w,r:od*.16,seg:24}
])));
BEARING_BUSH_PARTS.splice(BEARING_BUSH_PARTS.length-6,6);
PART_CATALOGUE.push(...BEARING_BUSH_PARTS);

/* Brackets, mounts and supports: 70 editable catalogue parts including legacy entries. */
function bracketPart(id,name,dims,prims,note) {
 return catalogueMeshPart('bracket-'+id,name,'Brackets, mounts and supports',dims,'steel',prims,note||'simplified editable bracket envelope; hole positions and load capacity require engineering validation');
}
const BRACKET_MOUNT_PARTS=[];
const bracketSizes=[
 [20,20,2,20],[25,25,2,25],[30,30,3,30],[35,35,3,35],[40,40,3,40],
 [50,50,4,50],[60,60,4,60],[75,75,5,75],[90,90,5,90],[100,100,6,100],
 [120,120,6,120],[150,150,6,150],[200,200,8,200],[250,250,8,250],
 [300,300,10,300],[40,60,4,50],[50,80,5,60]
];
bracketSizes.forEach(([w,h,t,d],i)=>{
 const n=i+1;
 BRACKET_MOUNT_PARTS.push(
  bracketPart('angle-'+n,'Equal-leg angle bracket '+w+' mm',' '+w+' × '+h+' × '+t+' mm',[
   {type:'box',pos:[0,t/2,0],size:[w,t,d]},
   {type:'box',pos:[-w/2+t/2,h/2,0],size:[t,h,d]}
  ]),
  bracketPart('corner-brace-'+n,'Corner brace plate '+w+' mm',w+' × '+h+' × '+t+' mm',[
   {type:'box',pos:[0,t/2,0],size:[w,t,d]},
   {type:'box',pos:[-w/2+t/2,h/2,0],size:[t,h,d]},
   {type:'box',pos:[-w/4,h/2,t/2],size:[w/2,t,t]}
  ]),
  bracketPart('shelf-support-'+n,'Shelf support bracket '+w+' mm',w+' × '+h+' × '+t+' mm',[
   {type:'box',pos:[0,t/2,0],size:[w,t,d]},
   {type:'box',pos:[-w/2+t/2,h/2,0],size:[t,h,d]},
   {type:'box',pos:[-w/4,h/3,0],size:[w/2,t,t]}
  ]),
  bracketPart('mounting-foot-'+n,'Equipment mounting foot '+w+' mm',w+' × '+h+' × '+t+' mm',[
   {type:'box',pos:[0,t/2,0],size:[w,t,d]},
   {type:'box',pos:[0,h/2,-d/2+t/2],size:[w,t,h]},
   {type:'cylinder',base:[0,t,0],axis:'+y',length:t*2,r:t*1.5,seg:20}
  ])
 );
});
PART_CATALOGUE.push(...BRACKET_MOUNT_PARTS);

/* Plumbing components: 90 editable parametric models across valves, fittings and water-control hardware. */
function plumbingPart(id,name,dims,prims,note) {
 return catalogueMeshPart('plumbing-'+id,name,'Plumbing components',dims,'steel',prims,note||'simplified external plumbing geometry; pressure class, material compatibility and sealing details require specification');
}
const PLUMBING_COMPONENT_PARTS=[];
const valveSeries=[
 ['ball',15,28],['ball',20,34],['ball',25,42],['ball',32,50],['ball',40,60],
 ['gate',15,32],['gate',20,38],['gate',25,44],['gate',32,52],['gate',40,62],
 ['globe',15,36],['globe',20,42],['globe',25,48],['globe',32,58],['globe',40,68],
 ['check',15,30],['check',20,36],['check',25,42],['check',32,50],['check',40,60],
 ['butterfly',40,70],['butterfly',50,80],['butterfly',65,95],['butterfly',80,110],['butterfly',100,130],
 ['solenoid',15,42],['solenoid',20,48],['solenoid',25,56],['pressure-reducing',20,52],['pressure-reducing',25,60]
];
valveSeries.forEach(([kind,bore,body])=>{
 const r=bore/2, h=body/2;
 PLUMBING_COMPONENT_PARTS.push(plumbingPart('valve-'+kind+'-'+bore,kind.replace(/-/g,' ')+' valve DN'+bore,'DN'+bore+' · body '+body+' mm',[
  {type:'cylinder',base:[0,0,-body/2],axis:'+z',length:body, r:r*1.65,seg:32},
  {type:'tube',base:[0,0,-body/2-7],axis:'+z',length:body+14,outer:r*1.25,inner:r,seg:32},
  {type:'cylinder',base:[0,body*.62,0],axis:'+z',length:10,r:Math.max(5,r*.65),seg:24},
  {type:'box',min:[-3,body*.62,-3],max:[3,body*.62+24,3]}
 ]));
});
const controlSeries=[
 ['bib-tap',15,80],['garden-tap',20,95],['pillar-tap',15,160],['basin-mixer',15,140],
 ['kitchen-mixer',15,210],['bath-mixer',20,180],['shower-mixer',15,125],['thermostatic-mixer',15,150],
 ['stopcock',15,65],['service-valve',15,55],['double-check',15,90],['hose-union',20,45],
 ['hose-tail',12,40],['hose-tail',19,48],['water-hammer-arrestor',15,110],
 ['air-vent',15,70],['float-valve',15,125],['flush-valve',32,105],['cistern-inlet',15,90],
 ['manifold-2way',20,100],['manifold-3way',20,125],['manifold-4way',25,150],
 ['manifold-5way',25,175],['manifold-6way',25,200],['filter-housing',20,180],
 ['y-strainer',20,100],['pressure-gauge-connection',15,60],['drain-cock',15,55],
 ['radiator-valve',15,75],['thermostatic-radiator-valve',15,95]
];
controlSeries.forEach(([kind,bore,len],i)=>{
 const r=bore/2;
 PLUMBING_COMPONENT_PARTS.push(plumbingPart('control-'+kind,kind.replace(/-/g,' ')+' DN'+bore,'DN'+bore+' · '+len+' mm',[
  {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len, r:r*1.35,seg:28},
  {type:'tube',base:[0,0,-len/2-5],axis:'+z',length:len+10,outer:r*1.15,inner:r,seg:28},
  {type:'box',min:[-r*1.1,r*1.4,-len*.12],max:[r*1.1,r*1.4+Math.max(12,len*.22),len*.12]},
  {type:'cylinder',base:[0,r*1.4+Math.max(12,len*.22),0],axis:'+z',length:5,r:Math.max(3,r*.55),seg:20}
 ]));
});
const drainageSeries=[
 ['p-trap-32',32,75],['p-trap-40',40,90],['p-trap-50',50,105],
 ['bottle-trap-32',32,85],['bottle-trap-40',40,95],['bottle-trap-50',50,110],
 ['floor-drain-50',50,100],['floor-drain-75',75,130],['floor-drain-100',100,160],
 ['gully-75',75,120],['gully-100',100,150],['rodding-eye-75',75,95],
 ['rodding-eye-100',100,120],['inspection-cap-50',50,70],['inspection-cap-100',100,120],
 ['rainwater-outlet-75',75,130],['rainwater-outlet-100',100,160],['overflow-pipe-21',21,100],
 ['waste-32',32,150],['waste-40',40,150],['waste-50',50,180],
 ['soil-pipe-82',82,200],['soil-pipe-110',110,220],['vent-cowl-110',110,100],
 ['reducer-40-32',40,75],['reducer-50-40',50,85],['reducer-75-50',75,110],
 ['socket-40',40,60],['socket-50',50,70],['socket-110',110,100]
];
drainageSeries.forEach(([kind,dia,len])=>{
 const r=dia/2;
 PLUMBING_COMPONENT_PARTS.push(plumbingPart('drainage-'+kind,kind.replace(/-/g,' ')+' fitting','Ø'+dia+' × '+len+' mm',[
  {type:'tube',base:[0,0,-len/2],axis:'+z',length:len,outer:r*1.25,inner:r,seg:32},
  {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:Math.max(5,dia*.12),r:r*1.5,seg:32}
 ]));
});
PART_CATALOGUE.push(...PLUMBING_COMPONENT_PARTS);

/* Pipe fittings and flanges: 70 editable component models. */
function pipeFittingPart(id,name,dims,prims,note) {
 return catalogueMeshPart('pipefit-'+id,name,'Pipe fittings and flanges',dims,'steel',prims,note||'simplified pipe-fitting envelope; confirm standard, pressure class, wall schedule and connection details before manufacture');
}
const PIPE_FITTING_PARTS=[];
const pipeSizes=[15,20,25,32,40,50,65,80,100,150];
pipeSizes.forEach((dn)=>{
 const r=dn/2, wall=Math.max(2,dn*.06), len=dn*1.5;
 const tube=(l)=>({type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:r,inner:r-wall,seg:32});
 const collar=(l)=>({type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:r*1.25,seg:32});
 PIPE_FITTING_PARTS.push(
  pipeFittingPart('straight-socket-'+dn,'Straight socket DN'+dn,'DN'+dn+' × '+len+' mm',[tube(len),collar(len*.18)]),
  pipeFittingPart('reducing-socket-'+dn,'Reducing socket DN'+dn,'DN'+dn+' × '+len+' mm',[tube(len),{type:'tube',base:[0,0,0],axis:'+z',length:len*.45,outer:r*.78,inner:(r-wall)*.78,seg:32}]),
  pipeFittingPart('threaded-nipple-'+dn,'Threaded pipe nipple DN'+dn,'DN'+dn+' × '+len+' mm',[tube(len),collar(len*.12)]),
  pipeFittingPart('end-cap-'+dn,'Pipe end cap DN'+dn,'DN'+dn+' × '+wall*3+' mm',[{type:'tube',base:[0,0,-wall*1.5],axis:'+z',length:wall*3,outer:r,inner:r-wall,seg:32},{type:'cylinder',base:[0,0,wall*1.5],axis:'+z',length:wall, r:r,seg:32}]),
  pipeFittingPart('blind-flange-'+dn,'Blind flange DN'+dn,'DN'+dn+' × '+wall*2+' mm',[{type:'cylinder',base:[0,0,-wall],axis:'+z',length:wall*2,r:r*1.8,seg:40},{type:'cylinder',base:[0,0,wall],axis:'+z',length:wall,r:r*.65,seg:32}]),
  pipeFittingPart('slip-flange-'+dn,'Slip-on flange DN'+dn,'DN'+dn+' × '+wall*2+' mm',[{type:'tube',base:[0,0,-wall],axis:'+z',length:wall*2,outer:r*1.8,inner:r,seg:40},{type:'cylinder',base:[0,0,wall],axis:'+z',length:wall*.5,r:r*1.5,seg:40}]),
  pipeFittingPart('weld-neck-flange-'+dn,'Weld-neck flange DN'+dn,'DN'+dn+' × '+len*.55+' mm',[{type:'tube',base:[0,0,-len*.28],axis:'+z',length:len*.56,outer:r*1.8,inner:r,seg:40},{type:'tube',base:[0,0,-len*.28],axis:'+z',length:len*.56,outer:r*1.15,inner:r,seg:32}])
 );
});
PART_CATALOGUE.push(...PIPE_FITTING_PARTS);

/* Sensors and measurement devices: 120 editable models, 12 families × 10 sizes. */
function sensorPart(id,name,dims,prims,note) {
 return catalogueMeshPart('sensor-'+id,name,'Sensors and measurement devices',dims,'steel',prims,note||'simplified external sensor envelope; sensing range, accuracy, electrical interface and certification are not represented');
}
const SENSOR_MEASUREMENT_PARTS=[];
const sensorSizes=[8,10,12,16,18,20,22,25,30,40];
sensorSizes.forEach((d,i)=>{
 const r=d/2, len=d*2;
 const cyl=(radius,length,z=0)=>({type:'cylinder',base:[0,0,z-length/2],axis:'+z',length,r:radius,seg:24});
 const tube=(outer,inner,length,z=0)=>({type:'tube',base:[0,0,z-length/2],axis:'+z',length,outer,inner,seg:24});
 const box=(x,y,z)=>({type:'box',min:[-x/2,-y/2,-z/2],max:[x/2,y/2,z/2]});
 const families=[
  ['temperature-probe','Temperature probe',[
   tube(r*.72,r*.48,len),cyl(r*.95,d*.35,len*.58),box(d*.8,d*.8,d*.45)
  ]],
  ['rtd-probe','RTD temperature sensor',[
   tube(r*.68,r*.4,len*1.15),cyl(r,d*.3,len*.68),box(d,d*.85,d*.45)
  ]],
  ['thermocouple','Thermocouple probe',[
   tube(r*.55,r*.3,len*1.3),cyl(r*.9,d*.3,len*.68),box(d*.9,d*.9,d*.4)
  ]],
  ['pressure-transducer','Pressure transducer',[
   cyl(r,len*.45),cyl(r*.72,d*.55,len*.5),box(d*1.25,d*.7,d*.65)
  ]],
  ['pressure-gauge','Pressure gauge',[
   cyl(r*1.8,d*.35),cyl(r*1.55,d*.18,len*.28),tube(r*.48,r*.25,len*.65)
  ]],
  ['flow-meter','Inline flow meter',[
   tube(r*1.5,r,len*1.1),cyl(r*1.8,d*.45),box(d*1.4,d*.65,d*.5)
  ]],
  ['ultrasonic-level','Ultrasonic level sensor',[
   cyl(r,len*.55),cyl(r*.8,d*.3,len*.42),box(d*1.35,d*.8,d*.5)
  ]],
  ['float-level','Float level switch',[
   tube(r*.38,r*.22,len),cyl(r*1.35,d*1.8,-len*.42),box(d*.8,d*.8,d*.4)
  ]],
  ['inductive-proximity','Inductive proximity sensor',[
   tube(r,r*.72,len),cyl(r*1.1,d*.3,len*.48),box(d*.9,d*.9,d*.5)
  ]],
  ['capacitive-proximity','Capacitive proximity sensor',[
   tube(r,r*.7,len),cyl(r*1.08,d*.3,len*.48),box(d*.95,d*.95,d*.5)
  ]],
  ['photoelectric','Photoelectric sensor',[
   box(d*1.25,d*.9,d*.75),cyl(r*.65,d*.25,len*.45),cyl(r*.45,d*.12,len*.62)
  ]],
  ['limit-switch','Mechanical limit switch',[
   box(d*1.3,d,d*.75),cyl(r*.35,len*.7,len*.55),cyl(r*.65,d*.25,len*.95)
  ]]
 ];
 families.forEach(([kind,label,prims])=>{
  SENSOR_MEASUREMENT_PARTS.push(sensorPart(kind+'-'+d,label+' '+d+' mm size',d+' mm body · '+Math.round(len)+' mm nominal length',prims));
 });
});
PART_CATALOGUE.push(...SENSOR_MEASUREMENT_PARTS);

/* Connectors and cable fittings: 108 new models plus 2 existing connector entries = 110. */
function connectorPart(id,name,dims,prims,note) {
 return catalogueMeshPart('connector-'+id,name,'Connectors and cable fittings',dims,'printed',prims,note||'simplified editable connector shell; pin geometry, current rating, sealing and mating compatibility require datasheet verification');
}
const CONNECTOR_CABLE_PARTS=[];
const connectorFamilies=[
 ['usb-a','USB Type-A connector',12,5,18],
 ['usb-c','USB Type-C connector',9,3,14],
 ['micro-usb','Micro-USB connector',7,3,12],
 ['hdmi','HDMI connector',14,5,20],
 ['displayport','DisplayPort connector',16,6,22],
 ['rj45','RJ45 Ethernet plug',12,8,22],
 ['rj11','RJ11 telephone plug',10,6,18],
 ['dc-barrel','DC barrel power plug',8,8,24],
 ['xlr','XLR audio connector',24,24,55],
 ['din-5','5-pin DIN connector',13,13,35],
 ['m12','M12 circular connector',12,12,32],
 ['m8','M8 circular connector',8,8,28]
];
connectorFamilies.forEach(([kind,label,w,h,l])=>{
 for(let variant=1;variant<=9;variant++){
  const scale=0.75+variant*.07, W=w*scale,H=h*scale,L=l*scale;
  const prims=[
   {type:'box',min:[-W/2,-H/2,-L/2],max:[W/2,H/2,L*.22]},
   {type:'box',min:[-W*.38,-H*.38,L*.18],max:[W*.38,H*.38,L*.52]},
   {type:'cylinder',base:[0,0,L*.48],axis:'+z',length:L*.18,r:Math.min(W,H)*.32,seg:20}
  ];
  if(kind==='xlr'||kind==='din-5'||kind==='m12'||kind==='m8') prims.push({type:'tube',base:[0,0,-L*.48],axis:'+z',length:L*.28,outer:Math.min(W,H)*.48,inner:Math.min(W,H)*.28,seg:24});
  CONNECTOR_CABLE_PARTS.push(connectorPart(kind+'-variant-'+variant,label+' connector variant '+variant,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(L)+' mm',prims));
 }
});
const cableFittings=[
 ['pg7',12,20],['pg9',16,22],['pg11',20,25],['pg13-5',21,27],['pg16',22,30],
 ['pg21',28,34],['pg29',37,40],['m12-gland',12,24],['m16-gland',16,27],
 ['m20-gland',20,30],['m25-gland',25,34],['m32-gland',32,38],
 ['m40-gland',40,42],['m50-gland',50,48],['m63-gland',63,55],
 ['strain-relief-6',6,25],['strain-relief-8',8,28],['strain-relief-10',10,32],
 ['strain-relief-12',12,36],['strain-relief-16',16,40],['strain-relief-20',20,45],
 ['cable-cleat-8',8,24],['cable-cleat-12',12,30],['cable-cleat-20',20,38]
];
cableFittings.forEach(([kind,d,l])=>{
 const r=d/2;
 CONNECTOR_CABLE_PARTS.push(connectorPart('fitting-'+kind,kind.replace(/-/g,' ')+' cable fitting','Ø'+d+' × '+l+' mm',[
  {type:'tube',base:[0,0,-l/2],axis:'+z',length:l,outer:r*1.65,inner:r,seg:28},
  {type:'cylinder',base:[0,0,-l*.28],axis:'+z',length:l*.18,r:r*1.9,seg:28},
  {type:'cylinder',base:[0,0,l*.25],axis:'+z',length:l*.16,r:r*1.35,seg:28}
 ]));
});
PART_CATALOGUE.push(...CONNECTOR_CABLE_PARTS);

/* Batteries and power components: 70 editable parametric models. */
function powerPart(id,name,dims,prims,note) {
 return catalogueMeshPart('power-'+id,name,'Batteries and power components',dims,'steel',prims,note||'simplified external power-component envelope; chemistry, voltage, capacity, current and protection ratings are not implied');
}
const BATTERY_POWER_PARTS=[];
const batteryCells=[
 ['aa',14.5,50.5],['aaa',10.5,44.5],['c',26.2,50],['d',34.2,61.5],
 ['18650',18,65],['21700',21,70],['26650',26,65],['cr2032',20,3.2],
 ['9v',26.5,48.5],['prismatic-small',30,50]
];
batteryCells.forEach(([kind,w,h])=>{
 for(let variant=1;variant<=4;variant++){
  const scale=1+(variant-2.5)*.06,W=w*scale,H=h*scale;
  BATTERY_POWER_PARTS.push(powerPart('cell-'+kind+'-'+variant,kind.toUpperCase()+' cell format '+variant,W.toFixed(1)+' × '+H.toFixed(1)+' mm',[
   {type:'cylinder',base:[0,0,-H/2],axis:'+z',length:H,r:W/2,seg:28},
   {type:'cylinder',base:[0,0,H/2],axis:'+z',length:1.5,r:W*.28,seg:20}
  ]));
 }
});
const powerModules=[
 ['buck-converter',35,22,12],['boost-converter',35,22,12],
 ['buck-boost-module',45,25,14],['linear-regulator',25,15,8],
 ['dc-dc-isolated',50,30,15],['inverter-module',70,45,22],
 ['battery-management-board',60,35,8],['solar-charge-controller',85,55,25],
 ['bench-supply-module',100,60,35],['power-distribution-board',75,50,10],
 ['fuse-distribution-block',55,30,22],['dc-power-jack-panel',40,25,18],
 ['usb-power-module',30,20,10],['wireless-power-coil',45,45,5],
 ['supercapacitor-module',40,25,25],['power-relay-module',35,25,18],
 ['contactor-module',60,40,35],['battery-isolator',55,35,30],
 ['solar-panel-small',100,70,5],['solar-panel-medium',150,100,6],['portable-power-station',180,120,100],['battery-charger-module',70,45,25],['inverter-housing',100,65,45],['power-supply-enclosure',90,55,35],['terminal-power-block',50,30,22],['dc-ups-module',80,50,30],['energy-meter-module',65,40,28],['battery-holder-4cell',70,35,18],['battery-holder-8cell',100,45,22]
];
powerModules.forEach(([kind,w,h,d])=>{
 BATTERY_POWER_PARTS.push(powerPart('module-'+kind,kind.replace(/-/g,' ')+' module',w+' × '+h+' × '+d+' mm',[
  {type:'box',min:[-w/2,-h/2,-d/2],max:[w/2,h/2,d/2]},
  {type:'box',min:[-w*.38,-h*.38,d/2],max:[w*.38,h*.38,d/2+2]},
  {type:'cylinder',base:[-w*.32,-h*.32,d/2],axis:'+z',length:3,r:2,seg:16},
  {type:'cylinder',base:[w*.32,-h*.32,d/2],axis:'+z',length:3,r:2,seg:16}
 ]));
});
PART_CATALOGUE.push(...BATTERY_POWER_PARTS);

/* Lighting components: 56 new models plus 4 existing entries = 60. */
function lightingPart(id,name,dims,prims,note) {
 return catalogueMeshPart('lighting-'+id,name,'Lighting',dims,'printed',prims,note||'simplified editable lighting-component envelope; luminous output, thermal limits, electrical ratings and optical performance are not specified');
}
const LIGHTING_COMPONENT_PARTS=[];
const lightingFamilies=[
 ['led-panel','LED panel',50,50,8],
 ['downlight','Recessed LED downlight',75,75,35],
 ['spotlight','Adjustable spotlight',45,45,70],
 ['floodlight','LED floodlight',100,80,35],
 ['streetlight','Streetlight head',180,90,55],
 ['emergency-light','Emergency light unit',160,55,35],
 ['indicator-beacon','Indicator beacon',60,60,90]
];
lightingFamilies.forEach(([kind,label,w,h,d])=>{
 for(let variant=1;variant<=8;variant++){
  const scale=.65+variant*.1,W=w*scale,H=h*scale,D=d*scale;
  const prims=[
   {type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]},
   {type:'box',min:[-W*.42,-H*.42,D/2],max:[W*.42,H*.42,D/2+Math.max(2,D*.08)]}
  ];
  if(kind==='spotlight'||kind==='downlight'||kind==='floodlight'){
   prims.push({type:'cylinder',base:[0,0,D*.42],axis:'+z',length:D*.18,r:Math.min(W,H)*.38,seg:28});
  } else if(kind==='indicator-beacon'){
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:D*.7,r:Math.min(W,H)*.42,seg:28});
  } else {
   prims.push({type:'box',min:[-W*.34,-H*.34,D/2],max:[W*.34,H*.34,D/2+2]});
  }
  LIGHTING_COMPONENT_PARTS.push(lightingPart(kind+'-'+variant,label+' size variant '+variant,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...LIGHTING_COMPONENT_PARTS);

/* Audio components: 45 new models plus 5 existing entries = 50. */
function audioPart(id,name,dims,prims,note) {
 return catalogueMeshPart('audio-'+id,name,'Audio',dims,'printed',prims,note||'simplified editable audio-component envelope; acoustic response, impedance, power handling and connector wiring are not specified');
}
const AUDIO_COMPONENT_PARTS=[];
const audioFamilies=[
 ['dynamic-driver','Dynamic speaker driver',45,45,22],
 ['full-range-driver','Full-range speaker driver',65,65,28],
 ['subwoofer-driver','Subwoofer driver',180,180,90],
 ['compression-driver','Compression driver',90,90,75],
 ['horn-waveguide','Horn waveguide',130,130,100],
 ['headphone-driver','Headphone driver',40,40,12],
 ['ceiling-speaker','Ceiling speaker assembly',200,200,75],
 ['panel-speaker','Panel speaker assembly',150,100,35],
 ['audio-jack','Audio jack socket',12,12,18]
];
audioFamilies.forEach(([kind,label,w,h,d],i)=>{
 const variants=i===8?5:5;
 for(let v=1;v<=variants;v++){
  const scale=.7+v*.12,W=w*scale,H=h*scale,D=d*scale;
  const prims=[];
  if(kind.includes('driver')){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.48,seg:32});
   prims.push({type:'tube',base:[0,0,-D*.15],axis:'+z',length:D*.7,outer:Math.min(W,H)*.52,inner:Math.min(W,H)*.42,seg:32});
   prims.push({type:'cylinder',base:[0,0,D*.3],axis:'+z',length:D*.18,r:Math.min(W,H)*.38,seg:32});
  } else if(kind==='horn-waveguide'){
   prims.push({type:'cone',base:[0,0,-D/2],axis:'+z',length:D,r1:Math.min(W,H)*.12,r2:Math.min(W,H)*.5,seg:32});
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer:Math.min(W,H)*.5,inner:Math.min(W,H)*.43,seg:32});
  } else if(kind==='audio-jack'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:D*.8,r:Math.min(W,H)*.25,seg:24});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:Math.max(2,D*.08),r:Math.min(W,H)*.4,seg:28});
  }
  AUDIO_COMPONENT_PARTS.push(audioPart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...AUDIO_COMPONENT_PARTS);

/* Computer components: 100 editable envelope models across 10 families. */
function computerPart(id,name,dims,prims,note) {
 return catalogueMeshPart('computer-'+id,name,'Computer components',dims,'printed',prims,note||'simplified editable external-envelope geometry; check board layout, interfaces, thermal limits and electrical compatibility against the chosen product');
}
const COMPUTER_COMPONENT_PARTS=[];
const computerFamilies=[
 ['motherboard','ATX motherboard',305,244,18,'board'],
 ['mini-itx-board','Mini-ITX motherboard',170,170,18,'board'],
 ['cpu-package','CPU package',40,40,7,'chip'],
 ['memory-dimm','Desktop memory DIMM',133,31,5,'memory'],
 ['memory-sodimm','Laptop memory SO-DIMM',69,30,5,'memory'],
 ['graphics-card','Graphics card assembly',270,120,42,'card'],
 ['nvme-ssd','M.2 NVMe SSD',80,22,4,'stick'],
 ['hard-drive','3.5-inch hard drive',147,102,26,'drive'],
 ['cpu-cooler','Tower CPU cooler',125,80,155,'cooler'],
 ['case-fan','Computer case fan',120,120,25,'fan']
];
computerFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=10;v++){
  const scale=.72+v*.065,W=w*scale,H=h*scale,D=d*scale;
  let prims=[];
  if(shape==='board'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   for(let k=0;k<4;k++){
    const x=(k%2?1:-1)*W*.43,y=(k<2?1:-1)*H*.43;
    prims.push({type:'cylinder',base:[x,y,D/2],axis:'+z',length:1.5,r:2.2,seg:12});
   }
   prims.push({type:'box',min:[-W*.22,-H*.18,D/2],max:[W*.22,H*.18,D/2+3]});
  } else if(shape==='chip'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.36,-H*.36,D/2],max:[W*.36,H*.36,D/2+1.5]});
  } else if(shape==='memory'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   for(let k=0;k<6;k++)prims.push({type:'box',min:[-W*.38+k*W*.13,-H*.3,D/2],max:[-W*.3+k*W*.13,H*.3,D/2+2]});
  } else if(shape==='card'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.42,-H*.35,D/2],max:[W*.42,H*.35,D/2+5]});
   prims.push({type:'box',min:[W*.42,-H*.45,-D/2],max:[W*.48,H*.45,D/2]});
  } else if(shape==='stick'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   for(let k=0;k<4;k++)prims.push({type:'box',min:[-W*.35+k*W*.22,-H*.28,D/2],max:[-W*.2+k*W*.22,H*.28,D/2+2]});
  } else if(shape==='drive'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:1.2,r:Math.min(W,H)*.31,seg:32});
  } else if(shape==='cooler'){
   prims.push({type:'box',min:[-W*.38,-H*.38,-D/2],max:[W*.38,H*.38,D/2]});
   for(let k=0;k<5;k++)prims.push({type:'box',min:[-W*.46+k*W*.23,-H*.44,-D*.42],max:[-W*.42+k*W*.23,H*.44,D*.42]});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:2,r:Math.min(W,H)*.39,seg:32});
  }
  COMPUTER_COMPONENT_PARTS.push(computerPart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...COMPUTER_COMPONENT_PARTS);

/* Phone and tablet components: 70 editable envelope models. */
function mobilePart(id,name,dims,prims,note) {
 return catalogueMeshPart('mobile-'+id,name,'Phone and tablet components',dims,'printed',prims,note||'simplified editable external-envelope geometry; not a service manual or a verified fit for a specific device');
}
const MOBILE_COMPONENT_PARTS=[];
const mobileFamilies=[
 ['phone-chassis','Smartphone chassis',150,72,8,'slab'],
 ['tablet-chassis','Tablet chassis',250,170,7,'slab'],
 ['display-module','Display module',145,68,3,'display'],
 ['tablet-display','Tablet display module',240,160,3,'display'],
 ['battery-pack','Mobile battery pack',70,55,5,'battery'],
 ['camera-module','Rear camera module',16,16,8,'camera'],
 ['camera-island','Multi-camera island',38,32,7,'camera'],
 ['usb-c-port','USB-C port assembly',10,8,5,'port'],
 ['speaker-module','Earpiece and speaker module',25,12,5,'speaker'],
 ['wireless-coil','Wireless charging coil',45,45,2,'coil'],
 ['sim-tray','SIM tray assembly',16,7,2,'tray'],
 ['button-flex','Side button assembly',22,5,3,'button'],
 ['vibration-motor','Haptic motor module',10,10,4,'motor'],
 ['fingerprint-module','Fingerprint sensor module',12,8,3,'sensor']
];
mobileFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=5;v++){
  const scale=.76+v*.12,W=w*scale,H=h*scale,D=d*scale;
  const prims=[];
  if(shape==='slab'||shape==='display'||shape==='battery'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   if(shape==='display')prims.push({type:'box',min:[-W*.46,-H*.46,D/2],max:[W*.46,H*.46,D/2+.6]});
  } else if(shape==='camera'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   for(let k=0;k<(kind==='camera-island'?3:1);k++){
    const x=kind==='camera-island'?(k-1)*W*.28:0;
    prims.push({type:'cylinder',base:[x,0,D/2],axis:'+z',length:D*.2,r:Math.min(W,H)*.22,seg:24});
   }
  } else if(shape==='port'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.32,-H*.22,D/2],max:[W*.32,H*.22,D/2+1.5]});
  } else if(shape==='speaker'||shape==='coil'||shape==='motor'||shape==='sensor'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.46,seg:28});
   if(shape==='coil')prims.push({type:'tube',base:[0,0,D/2],axis:'+z',length:1,outer:Math.min(W,H)*.42,inner:Math.min(W,H)*.3,seg:32});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.35,-H*.2,D/2],max:[W*.35,H*.2,D/2+1]});
  }
  MOBILE_COMPONENT_PARTS.push(mobilePart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...MOBILE_COMPONENT_PARTS);

/* Automotive components: 100 simplified editable component envelopes. */
function automotivePart(id,name,dims,prims,note) {
 return catalogueMeshPart('auto-'+id,name,'Automotive components',dims,'printed',prims,note||'simplified editable automotive envelope; not a road-approved, safety-critical or vehicle-specific replacement part');
}
const AUTOMOTIVE_COMPONENT_PARTS=[];
const automotiveFamilies=[
 ['wheel-rim','Road wheel rim',430,430,180,'wheel'],
 ['brake-disc','Brake disc',280,280,25,'disc'],
 ['brake-caliper','Brake caliper housing',150,90,65,'housing'],
 ['suspension-spring','Suspension coil spring',150,150,240,'spring'],
 ['shock-absorber','Shock absorber envelope',65,65,320,'shaft'],
 ['air-filter','Air filter housing',220,160,100,'housing'],
 ['oil-filter','Oil filter canister',80,80,110,'can'],
 ['radiator','Radiator core assembly',600,400,32,'radiator'],
 ['headlamp','Headlamp housing',300,160,130,'lamp'],
 ['tail-lamp','Rear lamp housing',220,100,85,'lamp'],
 ['mirror-housing','Door mirror housing',180,130,110,'housing'],
 ['wiper-blade','Wiper blade assembly',550,28,18,'blade'],
 ['alternator','Alternator envelope',160,160,180,'motor'],
 ['starter-motor','Starter motor envelope',120,120,220,'motor'],
 ['engine-cover','Engine cover panel',420,300,65,'panel'],
 ['intake-manifold','Intake manifold envelope',300,220,150,'manifold'],
 ['fuel-pump-module','Fuel pump module envelope',120,120,260,'module'],
 ['exhaust-muffler','Exhaust muffler envelope',420,180,160,'can'],
 ['catalytic-canister','Catalytic converter envelope',300,150,140,'can'],
 ['battery-case','Automotive battery case',280,175,190,'battery']
];
automotiveFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=5;v++){
  const scale=.78+v*.11,W=w*scale,H=h*scale,D=d*scale;
  const prims=[];
  if(shape==='wheel'||shape==='disc'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.49,seg:40});
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer:Math.min(W,H)*.49,inner:Math.min(W,H)*(shape==='wheel'?.31:.12),seg:40});
   if(shape==='wheel')prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:4,r:Math.min(W,H)*.17,seg:32});
  } else if(shape==='spring'){
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer:Math.min(W,H)*.48,inner:Math.min(W,H)*.34,seg:32});
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:5,r:Math.min(W,H)*.48,seg:32});
   prims.push({type:'cylinder',base:[0,0,D/2-5],axis:'+z',length:5,r:Math.min(W,H)*.48,seg:32});
  } else if(shape==='shaft'||shape==='motor'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.42,seg:32});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:Math.max(5,D*.12),r:Math.min(W,H)*.2,seg:24});
  } else if(shape==='can'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.48,seg:32});
  } else if(shape==='radiator'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   for(let k=0;k<7;k++)prims.push({type:'box',min:[-W*.45+k*W*.15,-H*.46,D/2],max:[-W*.42+k*W*.15,H*.46,D/2+2]});
  } else if(shape==='lamp'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.43,-H*.4,D/2],max:[W*.43,H*.4,D/2+2]});
  } else if(shape==='blade'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.42,-H*.18,D/2],max:[W*.42,H*.18,D/2+2]});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   if(shape==='housing'||shape==='module'||shape==='manifold'||shape==='panel'){
    prims.push({type:'box',min:[-W*.32,-H*.32,D/2],max:[W*.32,H*.32,D/2+Math.max(3,D*.08)]});
   }
  }
  AUTOMOTIVE_COMPONENT_PARTS.push(automotivePart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...AUTOMOTIVE_COMPONENT_PARTS);

/* Household and furniture components: 70 editable models. */
function householdPart(id,name,dims,prims,note) {
 return catalogueMeshPart('home-'+id,name,'Household and furniture components',dims,'printed',prims,note||'simplified editable furniture or household envelope; verify load ratings, fixings and material suitability before use');
}
const HOUSEHOLD_COMPONENT_PARTS=[];
const householdFamilies=[
 ['chair-leg','Furniture chair leg',40,40,450,'leg'],
 ['table-leg','Furniture table leg',60,60,720,'leg'],
 ['shelf-bracket','Shelf support bracket',180,30,140,'bracket'],
 ['shelf-board','Shelf board',600,250,22,'panel'],
 ['cabinet-hinge','Cabinet hinge body',70,35,25,'hinge'],
 ['drawer-runner','Drawer runner assembly',400,35,15,'rail'],
 ['drawer-pull','Drawer handle',140,25,28,'handle'],
 ['door-handle','Interior door handle',130,25,55,'handle'],
 ['door-hinge','Door hinge leaf',100,75,3,'plate'],
 ['caster-wheel','Furniture caster wheel',50,50,65,'wheel'],
 ['tabletop','Table top panel',1200,700,30,'panel'],
 ['desk-grommet','Desk cable grommet',60,60,18,'ring'],
 ['bed-slat','Bed frame slat',900,65,18,'panel'],
 ['wardrobe-rail','Wardrobe hanging rail',900,28,28,'rail'],
 ['curtain-bracket','Curtain rail bracket',90,35,75,'bracket'],
 ['blind-roller','Window blind roller',1000,35,35,'rail'],
 ['lamp-base','Table lamp base',160,160,30,'base'],
 ['appliance-foot','Appliance adjustable foot',35,35,45,'foot'],
 ['door-stop','Door stop',45,35,25,'stop'],
 ['wall-hook','Wall hook',65,35,55,'hook']
];
householdFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=3;v++){
  const scale=.8+v*.2,W=w*scale,H=h*scale,D=d*scale;
  const prims=[];
  if(shape==='leg'||shape==='foot'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   if(shape==='foot')prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:Math.max(3,D*.2),r:Math.min(W,H)*.55,seg:24});
  } else if(shape==='bracket'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W/2,-H/2,D/2],max:[W/2,-H/2+D*.22,D/2+H*.65]});
  } else if(shape==='panel'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
  } else if(shape==='rail'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.45,seg:24});
  } else if(shape==='ring'||shape==='wheel'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.48,seg:28});
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer:Math.min(W,H)*.49,inner:Math.min(W,H)*.25,seg:28});
  } else if(shape==='base'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.48,seg:32});
  } else if(shape==='hook'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:D*.8,r:Math.min(W,H)*.3,seg:20});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   if(shape==='hinge'||shape==='plate'||shape==='handle'||shape==='stop'){
    prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:Math.max(2,D*.18),r:Math.min(W,H)*.22,seg:20});
   }
  }
  HOUSEHOLD_COMPONENT_PARTS.push(householdPart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});

const householdExtras=[
 ['cabinet-knob','Cabinet knob',32,32,28],
 ['furniture-cross-dowel','Furniture cross dowel',25,12,12],
 ['table-apron','Table apron rail',500,80,22],
 ['bed-rail-connector','Bed rail connector',65,35,45],
 ['sofa-foot','Sofa foot',55,55,90],
 ['picture-hook','Picture hanging hook',35,20,30],
 ['coat-peg','Coat peg',45,30,65],
 ['shelf-pin','Shelf support pin',6,6,18],
 ['door-bumper','Door bumper',22,22,15],
 ['furniture-corner-block','Furniture corner block',55,55,35]
];
householdExtras.forEach(([id,name,w,h,d])=>{
 const prims=[{type:'box',min:[-w/2,-h/2,-d/2],max:[w/2,h/2,d/2]}];
 HOUSEHOLD_COMPONENT_PARTS.push(householdPart(id,name,w+' × '+h+' × '+d+' mm',prims));
});

PART_CATALOGUE.push(...HOUSEHOLD_COMPONENT_PARTS);

/* Seals, gaskets and O-rings: 40 editable models across 8 profiles. */
function sealPart(id,name,dims,prims,note) {
 return catalogueMeshPart('seal-'+id,name,'Seals, gaskets and O-rings',dims,'rubber',prims,note||'simplified editable seal profile; material grade, compression, temperature and fluid compatibility require validation');
}
const SEAL_COMPONENT_PARTS=[];
const sealFamilies=[
 ['o-ring','Circular O-ring',40,40,4,'oring'],
 ['square-ring','Square-section ring',45,45,5,'square'],
 ['flat-gasket','Flat flange gasket',80,80,3,'gasket'],
 ['spiral-gasket','Spiral-wound gasket envelope',90,90,5,'gasket'],
 ['lip-seal','Radial lip seal',55,55,8,'lip'],
 ['wiper-seal','Rod wiper seal',35,35,7,'lip'],
 ['u-cup-seal','U-cup hydraulic seal',42,42,8,'u'],
 ['diaphragm','Flexible diaphragm',70,70,2,'diaphragm']
];
sealFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=5;v++){
  const scale=.75+v*.13,W=w*scale,H=h*scale,D=d*scale;
  const outer=Math.min(W,H)*.5;
  const inner=outer-Math.max(1,D*.45);
  const prims=[];
  if(shape==='oring'||shape==='square'||shape==='gasket'||shape==='lip'||shape==='u'){
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer,inner:Math.max(1,inner),seg:40});
   if(shape==='lip')prims.push({type:'cone',base:[0,0,D/2],axis:'+z',length:D*.35,r1:outer*.8,r2:outer*.45,seg:32});
   if(shape==='u')prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D*.7,outer:outer*.78,inner:outer*.48,seg:32});
  } else if(shape==='diaphragm'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:outer,seg:40});
   prims.push({type:'tube',base:[0,0,D/2],axis:'+z',length:Math.max(1,D*.3),outer:outer*.95,inner:outer*.7,seg:40});
  } else {
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer,inner:Math.max(1,inner),seg:40});
  }
  SEAL_COMPONENT_PARTS.push(sealPart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...SEAL_COMPONENT_PARTS);

/* Magnets: 28 new editable models plus 2 existing entries = 30. */
function magnetPart(id,name,dims,prims,note) {
 return catalogueMeshPart('magnet-'+id,name,'Magnets',dims,'magnetic material',prims,note||'simplified magnet body geometry; polarity, grade, coating and pull force are not represented');
}
const MAGNET_COMPONENT_PARTS=[];
const magnetFamilies=[
 ['disc','Disc magnet',25,25,5,'disc'],
 ['ring','Ring magnet',30,30,8,'ring'],
 ['cylinder','Cylindrical magnet',12,12,25,'cylinder'],
 ['arc','Arc segment magnet',35,20,8,'arc'],
 ['bar','Bar magnet',50,12,8,'bar'],
 ['flexible-strip','Flexible magnetic strip',100,20,2,'strip'],
 ['magnetic-catch','Magnetic cabinet catch',35,18,12,'catch']
];
magnetFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=4;v++){
  const scale=.7+v*.2,W=w*scale,H=h*scale,D=d*scale;
  const r=Math.min(W,H)*.5;
  const prims=[];
  if(shape==='ring'){
   prims.push({type:'tube',base:[0,0,-D/2],axis:'+z',length:D,outer:r,inner:r*.48,seg:36});
  } else if(shape==='disc'||shape==='cylinder'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r,seg:36});
  } else if(shape==='arc'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.35,seg:28});
  } else if(shape==='strip'||shape==='bar'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:D*.25,r:Math.min(W,H)*.2,seg:20});
  }
  MAGNET_COMPONENT_PARTS.push(magnetPart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...MAGNET_COMPONENT_PARTS);

/* 3D-printing and fabrication: 36 new editable models to close the 2,000 running target. */
function fabricationPart(id,name,dims,prims,note) {
 return catalogueMeshPart('fab-'+id,name,'3D-printing and fabrication components',dims,'printed polymer',prims,note||'simplified editable fabrication accessory envelope; check printer, material, tolerance and process compatibility before use');
}
const FABRICATION_COMPONENT_PARTS=[];
const fabricationFamilies=[
 ['print-bed','Printer build plate',220,220,5,'plate'],
 ['spool-holder','Filament spool holder',65,65,120,'roller'],
 ['filament-guide','Filament guide',24,18,30,'guide'],
 ['nozzle-block','Hotend heater block envelope',20,20,12,'block'],
 ['extruder-body','Filament extruder body',45,40,35,'block'],
 ['linear-rail-carriage','Linear rail carriage block',45,35,25,'block'],
 ['lead-screw-nut','Lead screw nut housing',30,30,22,'block'],
 ['workholding-clamp','Fabrication workholding clamp',100,35,65,'clamp'],
 ['honeycomb-panel','Laser-cut honeycomb support panel',180,180,12,'panel']
];
fabricationFamilies.forEach(([kind,label,w,h,d,shape])=>{
 for(let v=1;v<=4;v++){
  const scale=.75+v*.17,W=w*scale,H=h*scale,D=d*scale;
  const prims=[];
  if(shape==='plate'||shape==='panel'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   if(shape==='panel'){
    for(let k=0;k<4;k++){
     const x=-W*.3+k*W*.2;
     prims.push({type:'box',min:[x,-H*.38,D/2],max:[x+W*.08,H*.38,D/2+1]});
    }
   }
  } else if(shape==='roller'){
   prims.push({type:'cylinder',base:[0,0,-D/2],axis:'+z',length:D,r:Math.min(W,H)*.46,seg:32});
   prims.push({type:'cylinder',base:[0,0,-D/2-4],axis:'+z',length:4,r:Math.min(W,H)*.2,seg:24});
  } else if(shape==='guide'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'tube',base:[0,0,D/2],axis:'+z',length:Math.max(2,D*.25),outer:Math.min(W,H)*.42,inner:Math.min(W,H)*.24,seg:24});
  } else if(shape==='clamp'){
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   prims.push({type:'box',min:[-W*.35,H*.25,-D/2],max:[W*.35,H*.48,D/2]});
  } else {
   prims.push({type:'box',min:[-W/2,-H/2,-D/2],max:[W/2,H/2,D/2]});
   if(shape==='block')prims.push({type:'cylinder',base:[0,0,D/2],axis:'+z',length:Math.max(2,D*.12),r:Math.min(W,H)*.2,seg:24});
  }
  FABRICATION_COMPONENT_PARTS.push(fabricationPart(kind+'-'+v,label+' size variant '+v,Math.round(W)+' × '+Math.round(H)+' × '+Math.round(D)+' mm',prims));
 }
});
PART_CATALOGUE.push(...FABRICATION_COMPONENT_PARTS);




















/* Motors, compute boards, IC packages and charging connectors. Simplified external geometry only. */
const ELECTRONICS_PARTS = [
  catalogueMeshPart('dc-motor-130','130-size brushed DC motor','Motors','Ø24 × 30 mm','steel',[{type:'cylinder',base:[0,0,-15],axis:'+z',length:30,r:12,seg:40},{type:'cylinder',base:[0,0,15],axis:'+z',length:12,r:2,seg:24},{type:'box',min:[-12,-3,-13],max:[12,3,-8]}],'external motor envelope; shaft and terminals simplified'),
  catalogueMeshPart('dc-motor-775','775 brushed DC motor','Motors','Ø42 × 66 mm','steel',[{type:'cylinder',base:[0,0,-33],axis:'+z',length:66,r:21,seg:48},{type:'cylinder',base:[0,0,33],axis:'+z',length:15,r:3.17,seg:24},{type:'cylinder',base:[0,0,-42],axis:'+z',length:9,r:17,seg:40}],'external envelope; mounting and cooling details omitted'),
  catalogueMeshPart('gear-motor','Compact DC gear motor','Motors','37 × 37 × 54 mm','steel',[{type:'box',min:[-18.5,-18.5,-27],max:[18.5,18.5,9]},{type:'cylinder',base:[0,0,9],axis:'+z',length:18,r:18,seg:40},{type:'cylinder',base:[0,0,27],axis:'+z',length:15,r:3,seg:24}],'gearbox and motor represented as simplified envelopes'),
  catalogueMeshPart('stepper-nema17','NEMA 17 stepper motor','Motors','42 × 42 × 40 mm','steel',[{type:'box',min:[-21,-21,-20],max:[21,21,20]},{type:'cylinder',base:[0,0,20],axis:'+z',length:24,r:2.5,seg:24},{type:'cylinder',base:[0,0,20],axis:'+z',length:2,r:11,seg:32}],'standard external envelope; confirm exact motor variant'),
  catalogueMeshPart('servo-micro','Micro servo motor','Motors','23 × 12 × 24 mm','plastic',[{type:'box',min:[-11.5,-6,-12],max:[11.5,6,12]},{type:'cylinder',base:[0,0,12],axis:'+z',length:3,r:3,seg:20},{type:'box',min:[-16,-2,9],max:[16,2,12]}],'servo horn shown as a simple envelope'),
  catalogueMeshPart('brushless-motor','Brushless outrunner motor envelope','Motors','Ø28 × 20 mm','steel',[{type:'cylinder',base:[0,0,-10],axis:'+z',length:20,r:14,seg:40},{type:'cylinder',base:[0,0,10],axis:'+z',length:12,r:2,seg:24}],'stator, rotor and winding details not modelled'),
  catalogueMeshPart('motherboard-atx','ATX motherboard','Motherboards','305 × 244 × 1.6 mm','pcb',[{type:'box',min:[-152.5,-122,-.8],max:[152.5,122,.8]},{type:'box',min:[-45,-35,.8],max:[45,35,5]},{type:'box',min:[-135,-105,.8],max:[-80,-55,4]},{type:'box',min:[75,-105,.8],max:[135,-55,4]},{type:'box',min:[-145,70,.8],max:[-95,110,7]}],'board outline and representative component envelopes; not a board layout'),
  catalogueMeshPart('motherboard-mini-itx','Mini-ITX motherboard','Motherboards','170 × 170 × 1.6 mm','pcb',[{type:'box',min:[-85,-85,-.8],max:[85,85,.8]},{type:'box',min:[-30,-30,.8],max:[30,30,5]},{type:'box',min:[-75,45,.8],max:[-25,75,4]},{type:'box',min:[35,-70,.8],max:[75,-35,4]}],'board outline and representative component envelopes'),
  catalogueMeshPart('raspberry-pi-size-board','Single-board computer envelope','Motherboards','85 × 56 × 1.6 mm','pcb',[{type:'box',min:[-42.5,-28,-.8],max:[42.5,28,.8]},{type:'box',min:[-15,-13,.8],max:[15,13,5]},{type:'box',min:[20,-20,.8],max:[39,-8,4]},{type:'box',min:[20,8,.8],max:[39,20,4]}],'generic single-board computer; not a specific manufacturer layout'),
  catalogueMeshPart('cpu-package','Desktop CPU package','Chips','40 × 40 × 5 mm','steel',[{type:'box',min:[-20,-20,-2.5],max:[20,20,2.5]},{type:'box',min:[-17,-17,2.5],max:[17,17,3.5]}],'external package only; contact array omitted'),
  catalogueMeshPart('gpu-package','GPU chip package','Chips','40 × 40 × 3 mm','steel',[{type:'box',min:[-20,-20,-1.5],max:[20,20,1.5]},{type:'box',min:[-15,-15,1.5],max:[15,15,2.5]}],'external package only; substrate details omitted'),
  catalogueMeshPart('ic-soic8','SOIC-8 integrated circuit','Chips','5 × 4 × 1.5 mm','plastic',[{type:'box',min:[-2.5,-2,-.75],max:[2.5,2,.75]},{type:'box',min:[-3.5,-1.5,-.25],max:[-2.5,-1,.25]},{type:'box',min:[2.5,-1.5,-.25],max:[3.5,-1,.25]}],'body and representative lead markers'),
  catalogueMeshPart('ic-dip16','DIP-16 integrated circuit','Chips','20 × 7.5 × 3.5 mm','plastic',[{type:'box',min:[-10,-3.75,-1.75],max:[10,3.75,1.75]}],'body envelope; pin rows not individually modelled'),
  catalogueMeshPart('microcontroller-module','Microcontroller module','Electronics','25 × 18 × 3 mm','pcb',[{type:'box',min:[-12.5,-9,-.8],max:[12.5,9,.8]},{type:'box',min:[-5,-5,.8],max:[5,5,3]},{type:'box',min:[-11,-8,.8],max:[-7,8,2]}],'generic module, not a specific board pinout'),
  catalogueMeshPart('ram-module','Desktop memory module','Memory','133 × 31 × 1.2 mm','pcb',[{type:'box',min:[-66.5,-15.5,-.6],max:[66.5,15.5,.6]},{type:'box',min:[-52,-12,.6],max:[-36,12,3]},{type:'box',min:[-30,-12,.6],max:[-14,12,3]},{type:'box',min:[-8,-12,.6],max:[8,12,3]},{type:'box',min:[14,-12,.6],max:[30,12,3]},{type:'box',min:[36,-12,.6],max:[52,12,3]}],'generic DIMM outline and chip blocks; notch and contacts simplified'),
  catalogueMeshPart('micro-sd-card','MicroSD card','Memory','15 × 11 × 1 mm','plastic',[{type:'box',min:[-7.5,-5.5,-.5],max:[7.5,5.5,.5]}],'outer envelope only'),
  catalogueMeshPart('usb-c-receptacle','USB-C charging receptacle','Charging Ports','9 × 7.5 × 3.2 mm','steel',[{type:'box',min:[-4.5,-3.75,-1.6],max:[4.5,3.75,1.6]},{type:'box',min:[-3.5,-2.2,1.6],max:[3.5,2.2,2.2]}],'connector envelope only; internal contacts and pinout omitted'),
  catalogueMeshPart('usb-a-receptacle','USB-A receptacle','Charging Ports','14 × 7 × 6 mm','steel',[{type:'box',min:[-7,-3.5,-3],max:[7,3.5,3]}],'connector envelope only; internal contacts omitted'),
  catalogueMeshPart('micro-usb-receptacle','Micro-USB receptacle','Charging Ports','7.5 × 5.5 × 3 mm','steel',[{type:'box',min:[-3.75,-2.75,-1.5],max:[3.75,2.75,1.5]}],'connector envelope only; internal contacts omitted'),
  catalogueMeshPart('barrel-jack','DC barrel charging jack','Charging Ports','Ø8 × 14 mm','steel',[{type:'cylinder',base:[0,0,-7],axis:'+z',length:14,r:4,seg:32},{type:'cylinder',base:[0,0,7],axis:'+z',length:3,r:2,seg:20}],'generic panel jack envelope; check polarity and dimensions'),
  catalogueMeshPart('terminal-header','Pin header, 1×8','Connectors','2.54 mm pitch','steel',[{type:'box',min:[-10.16,-1.27,-1],max:[10.16,1.27,1]}],'header body envelope; individual pins omitted'),
  catalogueMeshPart('jst-2pin','2-pin wire connector','Connectors','10 × 5 × 4 mm','plastic',[{type:'box',min:[-5,-2.5,-2],max:[5,2.5,2]}],'generic two-pin housing; exact series varies'),
  catalogueMeshPart('heatsink-small','Small electronics heatsink','Cooling','40 × 40 × 12 mm','aluminium',[{type:'box',min:[-20,-20,-2],max:[20,20,2]},{type:'box',min:[-18,-2,2],max:[18,2,10]},{type:'box',min:[-18,-10,2],max:[18,-6,10]},{type:'box',min:[-18,6,2],max:[18,10,10]}],'simplified fin geometry'),
  catalogueMeshPart('cooling-fan-40','40 mm electronics fan envelope','Cooling','40 × 40 × 10 mm','plastic',[{type:'box',min:[-20,-20,-5],max:[20,20,5]},{type:'cylinder',base:[0,0,5],axis:'+z',length:2,r:8,seg:32}],'frame and hub only; blades not modelled'),
  catalogueMeshPart('relay-module','PCB relay module','Electronics','25 × 18 × 18 mm','pcb',[{type:'box',min:[-12.5,-9,-.8],max:[12.5,9,.8]},{type:'box',min:[-7,-6,.8],max:[7,6,17]},{type:'box',min:[8,-5,.8],max:[11,5,4]}],'generic relay board envelope; electrical ratings not represented')
];
PART_CATALOGUE.push(...ELECTRONICS_PARTS);

/* Fasteners category expansion: 214 additional selectable, editable parametric parts. */
function fastenerPart(id,name,dims,prims,note) {
  return catalogueMeshPart('fastener-'+id,name,'Fasteners',dims,'steel',prims,note||'simplified external geometry; thread profiles omitted');
}
const FASTENER_PARTS = [];
const FASTENER_SIZES = [3,4,5,6,8,10,12,16];
const FASTENER_LENGTHS = [12,16,20,25,30];
FASTENER_SIZES.forEach(mm => FASTENER_LENGTHS.forEach(len => {
  const r=mm/2, headR=mm*.9, headH=Math.max(2,mm*.65);
  FASTENER_PARTS.push(fastenerPart('hex-bolt-m'+mm+'-'+len,'Hex-head bolt M'+mm+' × '+len+' mm','M'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r,seg:24},
    {type:'extrude',plane:'xy',profile:[[headR,0],[headR/2,headR*.866],[-headR/2,headR*.866],[-headR,0],[-headR/2,-headR*.866],[headR/2,-headR*.866]],range:[len/2,len/2+headH]}
  ]));
}));
/* Thin, flange and nylon-insert nut variants across eight common metric sizes. */
FASTENER_SIZES.forEach(mm => ['thin','flange','nyloc'].forEach(kind => {
  const across=mm*1.7, hole=mm/2+.25, thick=kind==='thin'?mm*.45:mm*.8;
  const profile=[[across,0],[across/2,across*.866],[-across/2,across*.866],[-across,0],[-across/2,-across*.866],[across/2,-across*.866]];
  const prims=[{type:'extrude',plane:'xy',profile,range:[-thick/2,thick/2],holes:[{c:[0,0],r:hole}]}];
  if(kind==='flange') prims.push({type:'cylinder',base:[0,0,-thick/2],axis:'+z',length:1.2,r:across*.72,seg:40});
  if(kind==='nyloc') prims.push({type:'cylinder',base:[0,0,thick/2],axis:'+z',length:2,r:across*.34,seg:32});
  FASTENER_PARTS.push(fastenerPart(kind+'-nut-m'+mm,kind==='nyloc'?'Nylon-insert lock nut M'+mm:kind==='flange'?'Flange nut M'+mm:'Thin hex nut M'+mm,'M'+mm+' · '+kind+' nut',prims));
}));
/* Spring, fender and sealing washer families. */
FASTENER_SIZES.forEach(mm => ['spring','fender','sealing'].forEach(kind => {
  const inner=mm/2+.3, outer=kind==='fender'?mm*1.55:mm*1.05, thick=kind==='spring'?1.4:kind==='sealing'?2:1.8;
  const prims=[{type:'tube',base:[0,0,-thick/2],axis:'+z',length:thick,ro:outer,ri:inner,seg:40}];
  if(kind==='sealing') prims.push({type:'tube',base:[0,0,-.5],axis:'+z',length:1,ro:outer*.82,ri:inner,seg:40});
  FASTENER_PARTS.push(fastenerPart(kind+'-washer-m'+mm,kind==='spring'?'Spring lock washer M'+mm:kind==='fender'?'Fender washer M'+mm:'Sealing washer M'+mm,'M'+mm+' · '+kind+' washer',prims));
}));
/* Socket-head cap screws: three lengths for each size, excluding existing M6 × 30. */
FASTENER_SIZES.forEach(mm => [8,12,16].forEach(len => {
  const r=mm/2, headR=mm*.8, headH=mm*.65;
  FASTENER_PARTS.push(fastenerPart('socket-screw-m'+mm+'-'+len,'Socket-head cap screw M'+mm+' × '+len+' mm','M'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r,seg:24},
    {type:'cylinder',base:[0,0,len/2],axis:'+z',length:headH,r:headR,seg:32},
    {type:'cylinder',base:[0,0,len/2+headH-.8],axis:'+z',length:.8,r:headR*.28,seg:6}
  ]));
}));
/* Countersunk machine screws: five diameters, four lengths each. */
[3,4,5,6,8].forEach(mm => [10,16,20,25].forEach(len => {
  const r=mm/2, headR=mm*1.05;
  FASTENER_PARTS.push(fastenerPart('csk-screw-m'+mm+'-'+len,'Countersunk machine screw M'+mm+' × '+len+' mm','M'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r,seg:24},
    {type:'cone',base:[0,0,len/2],axis:'+z',length:mm*.55,r0:headR,r1:r,seg:32}
  ]));
}));
/* Wood screws: five nominal diameters and four lengths. */
[3,4,5,6,8].forEach(mm => [20,30,40,50].forEach(len => {
  const r=mm/2;
  FASTENER_PARTS.push(fastenerPart('wood-screw-'+mm+'-'+len,'Countersunk wood screw '+mm+' × '+len+' mm',mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len*.88,r,seg:20},
    {type:'cone',base:[0,0,-len/2+len*.88],axis:'+z',length:len*.12,r0:r,r1:.15,seg:20},
    {type:'cone',base:[0,0,len/2],axis:'+z',length:mm*.6,r0:mm*1.05,r1:r,seg:24}
  ],'head and tapered point represented; wood thread profile omitted'));
}));
/* Threaded rod cut lengths. */
[4,6,8,10].forEach(mm => [50,100,150].forEach(len => FASTENER_PARTS.push(
  fastenerPart('threaded-rod-m'+mm+'-'+len,'Threaded rod M'+mm+' × '+len+' mm','M'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r:mm/2,seg:24}
  ],'thread profile omitted; nominal diameter envelope')
)));
/* Dowel and locating pins. */
[4,6,8,10].forEach(mm => [16,25,40].forEach(len => FASTENER_PARTS.push(
  fastenerPart('dowel-pin-'+mm+'-'+len,'Hardened dowel pin Ø'+mm+' × '+len+' mm','Ø'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r:mm/2,seg:24}
  ])
)));
/* Blind rivets with broad, large-flange and countersunk heads. */
[3.2,4,4.8,6.4].forEach(mm => [8,12,16].forEach(len => {
  const head=mm*1.7;
  FASTENER_PARTS.push(fastenerPart('blind-rivet-'+String(mm).replace('.','p')+'-'+len,'Blind pop rivet Ø'+mm+' × '+len+' mm','Ø'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r:mm/2,seg:20},
    {type:'cylinder',base:[0,0,len/2],axis:'+z',length:1.5,r:head/2,seg:28},
    {type:'cylinder',base:[0,0,len/2+1.5],axis:'+z',length:len*.45,r:.7,seg:16}
  ],'rivet mandrel and head simplified'));
}));
/* Expansion anchors and sleeve anchors. */
[6,8,10,12,16].forEach(mm => [40,60].forEach(len => FASTENER_PARTS.push(
  fastenerPart('sleeve-anchor-'+mm+'-'+len,'Sleeve expansion anchor M'+mm+' × '+len+' mm','M'+mm+' × '+len+' mm',[
    {type:'cylinder',base:[0,0,-len/2],axis:'+z',length:len,r:mm*.48,seg:28},
    {type:'cylinder',base:[0,0,len/2],axis:'+z',length:4,r:mm*.9,seg:28},
    {type:'cone',base:[0,0,-len/2],axis:'+z',length:7,r0:mm*.55,r1:mm*.25,seg:24}
  ],'sleeve anchor envelope; expansion slots and threads omitted')
)));
/* External and internal retaining ring envelopes. */
[10,15,20,25].forEach(mm => ['external','internal'].forEach(kind => {
  const r=mm/2;
  FASTENER_PARTS.push(fastenerPart(kind+'-retaining-ring-'+mm,kind==='external'?'External retaining ring Ø'+mm:'Internal retaining ring Ø'+mm,'Nominal Ø'+mm,[
    {type:'tube',base:[0,0,-1],axis:'+z',length:2,ro:kind==='external'?r+1.5:r,ri:kind==='external'?r-1:r+1.5,seg:48},
    {type:'cylinder',base:[-r*.85,-r*.65,-1],axis:'+z',length:2,r:1.2,seg:16},
    {type:'cylinder',base:[r*.85,-r*.65,-1],axis:'+z',length:2,r:1.2,seg:16}
  ],'ring and plier-lug envelope; split geometry simplified'));
}));
/* Precision sleeve spacers. */
[6,8,10,12].forEach(mm => [10,20].forEach(len => FASTENER_PARTS.push(
  fastenerPart('sleeve-spacer-'+mm+'-'+len,'Precision sleeve spacer Ø'+(mm+6)+' × Ø'+mm+' × '+len+' mm','Ø'+(mm+6)+' × Ø'+mm+' × '+len+' mm',[
    {type:'tube',base:[0,0,-len/2],axis:'+z',length:len,ro:(mm+6)/2,ri:mm/2,seg:40}
  ])
)));
PART_CATALOGUE.push(...FASTENER_PARTS);

/* Electronics category expansion: 168 additional editable component models. */
function electronicsPart(id,name,dims,prims,note) {
  return catalogueMeshPart('electronics-'+id,name,'Electronics',dims,'pcb',prims,note||'simplified external component geometry; verify exact manufacturer footprint before PCB manufacture');
}
const ELECTRONIC_COMPONENTS=[];
const axialSizes=[
  {code:'0204',l:3.5,r:.9},{code:'0309',l:9,r:1.5},{code:'0411',l:11,r:2},
  {code:'0613',l:13,r:3},{code:'0817',l:17,r:4},{code:'0922',l:22,r:4.5},
  {code:'1130',l:30,r:5.5}
];
axialSizes.forEach((v,i)=>{
  ELECTRONIC_COMPONENTS.push(electronicsPart('resistor-axial-'+v.code,'Axial resistor package '+v.code,v.l+' × Ø'+(v.r*2)+' mm',[
    {type:'cylinder',base:[0,0,-v.l/2],axis:'+z',length:v.l,r:v.r,seg:24},
    {type:'cylinder',base:[0,0,-v.l/2-5],axis:'+z',length:5,r:.3,seg:12},
    {type:'cylinder',base:[0,0,v.l/2],axis:'+z',length:5,r:.3,seg:12}
  ]));
});
const smdPackages=[
  ['0201',.6,.3,.25],['0402',1,.5,.35],['0603',1.6,.8,.45],['0805',2,.1,.55],
  ['1206',3.2,1.6,.6],['1210',3.2,2.5,.65],['1812',4.5,3.2,.7],
  ['2010',5,2.5,.7],['2512',6.3,3.2,.8],['3216',3.2,1.6,.9],
  ['3528',3.5,2.8,1],['6032',6,3.2,1],['7343',7.3,4.3,1.2],['1050',10,5,1.5]
];
smdPackages.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('smd-resistor-'+code,'SMD resistor package '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'box',min:[-l/2,-w/2,-h/2],max:[-l/2+Math.min(.35,l/4),w/2,h/2]},
  {type:'box',min:[l/2-Math.min(.35,l/4),-w/2,-h/2],max:[l/2,w/2,h/2]}
])));
const capacitorSizes=[
  ['radial-3x5',3,5],['radial-4x7',4,7],['radial-5x7',5,7],['radial-6x11',6,11],
  ['radial-8x12',8,12],['radial-10x16',10,16],['radial-12x20',12,20],
  ['radial-16x25',16,25],['radial-18x31',18,31],['radial-22x35',22,35],
  ['radial-25x40',25,40],['radial-30x45',30,45],['radial-35x50',35,50],['radial-40x55',40,55]
];
capacitorSizes.forEach(([code,d,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('electrolytic-cap-'+code,'Radial electrolytic capacitor Ø'+d+' × '+h+' mm','Ø'+d+' × '+h+' mm',[
  {type:'cylinder',base:[0,0,-h/2],axis:'+z',length:h,r:d/2,seg:32},
  {type:'cylinder',base:[0,0,h/2],axis:'+z',length:1.2,r:d*.18,seg:20}
])));
const ceramicSizes=[
  ['C0G-0402',1,.5,.5],['X7R-0603',1.6,.8,.8],['X7R-0805',2,1.25,1],
  ['X7R-1206',3.2,1.6,1.2],['X7R-1210',3.2,2.5,1.5],['X7R-1812',4.5,3.2,1.8],
  ['disc-5mm',5,5,3],['disc-7mm',7,7,4],['disc-10mm',10,10,5],
  ['disc-12mm',12,12,6],['disc-15mm',15,15,7],['disc-20mm',20,20,8],
  ['safety-10mm',10,10,6],['safety-15mm',15,15,8]
];
ceramicSizes.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('ceramic-cap-'+code,'Ceramic capacitor '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'cylinder',base:[-l*.22,0,-h/2-2],axis:'+z',length:2,r:.25,seg:12},
  {type:'cylinder',base:[l*.22,0,-h/2-2],axis:'+z',length:2,r:.25,seg:12}
])));
const inductors=[
  ['radial-4x4',4,4,2],['radial-6x6',6,6,3],['radial-8x8',8,8,4],
  ['radial-10x10',10,10,5],['radial-12x12',12,12,6],['radial-15x15',15,15,7],
  ['shielded-4x4',4,4,2],['shielded-5x5',5,5,3],['shielded-6x6',6,6,3],
  ['shielded-7x7',7,7,4],['shielded-8x8',8,8,4],['shielded-10x10',10,10,5],
  ['toroid-12',12,12,5],['toroid-18',18,18,7]
];
inductors.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('inductor-'+code,'Power inductor '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'cylinder',base:[0,0,-h/2],axis:'+z',length:h,r:Math.min(l,w)*.28,seg:24}
])));
const diodes=[
  ['LL4148',1.6,3.5],['1N4148',2.2,5],['1N4001',2.7,5],['1N4007',2.7,5],
  ['1N5408',5.2,9],['FR107',2.7,5],['UF4007',2.7,5],['Schottky-SS14',2,4.5],
  ['Schottky-SS34',3,5],['TVS-SMA',2.5,4.5],['TVS-SMB',3.5,5.5],['TVS-SMC',5,7],
  ['Zener-DO35',2,4.5],['bridge-DB107',8,6]
];
diodes.forEach(([code,d,l])=>ELECTRONIC_COMPONENTS.push(electronicsPart('diode-'+code.toLowerCase(),'Diode '+code,'Ø'+d+' × '+l+' mm',[
  {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:24},
  {type:'cylinder',base:[0,0,l/2-1],axis:'+z',length:1,r:d*.55,seg:24}
])));
const transistorPackages=[
  ['TO92',5,5,5],['TO126',7,10,3],['TO220',10,15,4],['TO247',16,20,5],
  ['SOT23',3,1.3,1.1],['SOT223',6.5,3.5,1.8],['SOT89',4.5,2.5,1.5],
  ['DPAK',6.5,6.5,2.3],['D2PAK',10,9,4],['DFN-8',3,3,.8],
  ['QFN-16',4,4,.9],['QFN-32',5,5,1],['TSSOP-8',3,3,.9],['SOIC-16',10,4,1.5]
];
transistorPackages.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('transistor-package-'+code.toLowerCase(),'Transistor / semiconductor package '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'box',min:[-l*.35,-w/2-1,-h/2],max:[-l*.2,-w/2,h/2]},
  {type:'box',min:[l*.2,-w/2-1,-h/2],max:[l*.35,-w/2,h/2]}
])));
const fuses=[
  ['5x20-glass',5,20],['6x30-glass',6,30],['5x20-ceramic',5,20],['6x32-ceramic',6,32],
  ['mini-blade',11,16],['standard-blade',19,19],['maxi-blade',29,34],
  ['resettable-1812',3.2,4.5],['resettable-2920',5,7.4],['SMD-1206',3.2,1.6],
  ['SMD-2410',6.1,2.5],['SMD-4512',11.5,3.2],['automotive-low-profile',11,15],['thermal-cutoff',4,15]
];
fuses.forEach(([code,d,l])=>ELECTRONIC_COMPONENTS.push(electronicsPart('fuse-'+code,'Fuse '+code,d+' × '+l+' mm',[
  {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:l,r:d/2,seg:24},
  {type:'cylinder',base:[0,0,-l/2],axis:'+z',length:1,r:d*.58,seg:24},
  {type:'cylinder',base:[0,0,l/2-1],axis:'+z',length:1,r:d*.58,seg:24}
])));
const crystals=[
  ['HC49-U',11.5,4.5,4],['HC49-S',11.5,4.5,3.5],['SMD-3225',3.2,2.5,1],
  ['SMD-2520',2.5,2,0.8],['SMD-2016',2,1.6,.7],['SMD-1612',1.6,1.2,.6],
  ['SMD-5032',5,3.2,1.2],['SMD-7050',7,5,1.5],['cylinder-2x6',2,6,2],
  ['cylinder-3x8',3,8,3],['watch-1.5x5',1.5,5,1.5],['watch-2x6',2,6,2],
  ['ceramic-resonator-3pin',7,3,2.5],['TCXO-7050',7,5,2]
];
crystals.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('crystal-'+code.toLowerCase(),'Crystal / resonator '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'cylinder',base:[-l*.25,0,-h/2-2],axis:'+z',length:2,r:.25,seg:12},
  {type:'cylinder',base:[l*.25,0,-h/2-2],axis:'+z',length:2,r:.25,seg:12}
])));
const optos=[
  ['DIP4',7,6,3],['DIP6',10,6,3],['DIP8',10,7,3],['SOP4',4,4,1.5],
  ['SOIC4',5,4,1.5],['SOP6',6,4,1.5],['phototransistor-5mm',5,8,5],
  ['photodiode-3mm',3,5,3],['IR-emitter-5mm',5,8,5],['IR-receiver-5mm',5,8,5],
  ['slot-sensor',10,6,8],['reflective-sensor',7,6,4],['laser-diode-5mm',5,8,5],['ambient-light-3x3',3,3,1]
];
optos.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('opto-'+code.toLowerCase(),'Optoelectronic component '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'cylinder',base:[0,0,h/2],axis:'+z',length:1,r:Math.min(l,w)*.22,seg:20}
])));
const headers=[
  ['1x2',2,2.54],['1x3',3,2.54],['1x4',4,2.54],['1x5',5,2.54],
  ['1x6',6,2.54],['1x10',10,2.54],['1x12',12,2.54],['1x20',20,2.54],
  ['2x2',4,2.54],['2x3',6,2.54],['2x4',8,2.54],['2x5',10,2.54],
  ['2x8',16,2.54],['2x10',20,2.54]
];
headers.forEach(([code,pins,pitch])=>{
  const rows=code.startsWith('2x')?2:1, cols=pins/rows, l=cols*pitch;
  const prims=[{type:'box',min:[-l/2-1,-rows*pitch/2-1,-1],max:[l/2+1,rows*pitch/2+1,2]}];
  for(let r=0;r<rows;r++)for(let c=0;c<cols;c++)prims.push({type:'cylinder',base:[(c-(cols-1)/2)*pitch,(r-(rows-1)/2)*pitch,2],axis:'+z',length:6,r:.5,seg:12});
  ELECTRONIC_COMPONENTS.push(electronicsPart('pin-header-'+code,'Pin header '+code+' way, 2.54 mm pitch',l+' × '+(rows*pitch)+' mm',prims));
});
const terminalBlocks=[
  ['2way-3p5',2,3.5],['3way-3p5',3,3.5],['4way-3p5',4,3.5],['5way-3p5',5,3.5],
  ['2way-5p08',2,5.08],['3way-5p08',3,5.08],['4way-5p08',4,5.08],['5way-5p08',5,5.08],
  ['6way-5p08',6,5.08],['8way-5p08',8,5.08],['10way-5p08',10,5.08],['12way-5p08',12,5.08],
  ['2way-7p62',2,7.62],['4way-7p62',4,7.62]
];
terminalBlocks.forEach(([code,n,pitch])=>{
  const l=n*pitch;
  const prims=[{type:'box',min:[-l/2,-4,-4],max:[l/2,4,4]}];
  for(let i=0;i<n;i++)prims.push({type:'cylinder',base:[(i-(n-1)/2)*pitch,0,4],axis:'+z',length:2,r:1.5,seg:16});
  ELECTRONIC_COMPONENTS.push(electronicsPart('terminal-block-'+code,'PCB screw terminal block '+code,l+' × 8 × 8 mm',prims));
});
const switches=[
  ['tact-6x6',6,6,5],['tact-12x12',12,12,7],['tact-4x4',4,4,3],
  ['slide-8mm',8,3,4],['slide-12mm',12,4,5],['DIP-2way',14,7,5],
  ['DIP-4way',28,7,5],['DIP-6way',42,7,5],['DIP-8way',56,7,5],
  ['DIP-10way',70,7,5],['DIP-12way',84,7,5],['DIP-16way',112,7,5],
  ['rotary-12mm',12,12,18],['encoder-12mm',12,12,20]
];
switches.forEach(([code,l,w,h])=>ELECTRONIC_COMPONENTS.push(electronicsPart('switch-'+code.toLowerCase(),'PCB switch '+code,l+' × '+w+' × '+h+' mm',[
  {type:'box',min:[-l/2,-w/2,-h/2],max:[l/2,w/2,h/2]},
  {type:'cylinder',base:[0,0,h/2],axis:'+z',length:Math.max(1,h*.45),r:Math.min(l,w)*.22,seg:20}
])));
/* Keep the planned Electronics allocation exact: 168 additions plus 2 existing parts. */
ELECTRONIC_COMPONENTS.splice(ELECTRONIC_COMPONENTS.length-7,7);
PART_CATALOGUE.push(...ELECTRONIC_COMPONENTS);





const PROJECT_BUILDER_STATE = { selected: new Set(), category: 'All', query: '' };
function openProjectBuilder() {
  let panel=$('#projectPartsBuilder');
  if(!panel){
    panel=document.createElement('section');panel.id='projectPartsBuilder';panel.className='partLibraryChoice';panel.setAttribute('aria-label','Build a new project from library parts');document.body.appendChild(panel);
  }
  const categories=['All',...new Set(PART_CATALOGUE.map(p=>p.category))];
  panel.innerHTML='<div class="ppCard" style="max-width:980px;width:min(980px,94vw)"><button type="button" class="ppClose" aria-label="Close">×</button><small>NEXORON WORKSHOP</small><h2>Build a new project</h2><p>Choose as many parts as you need from the component library. Nexoron will place them in a tidy starter layout. You can then move, rotate and connect each part in the editor.</p><div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,2fr);gap:10px"><label>Category<select id="builderCategory" style="width:100%">'+categories.map(c=>'<option value="'+esc(c)+'"'+(c===PROJECT_BUILDER_STATE.category?' selected':'')+'>'+esc(c)+'</option>').join('')+'</select></label><label>Search library<input id="builderSearch" type="search" value="'+esc(PROJECT_BUILDER_STATE.query)+'" placeholder="Search components…" style="width:100%"></label></div><div style="display:flex;justify-content:space-between;gap:8px;align-items:center;margin:12px 0"><b id="builderCount">0 parts selected</b><button type="button" class="btn sm" id="builderClear">Clear selection</button></div><div id="builderPartList" style="max-height:42vh;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:7px"></div><div style="position:sticky;bottom:0;background:var(--panel,#fff);padding-top:12px;margin-top:12px"><button type="button" class="btn pri" id="builderCreate" style="width:100%">Create new project from selected parts</button><p class="ppHint">Your new project is saved with your other projects on this device. Use My Assemblies to save a reusable copy and import it into another project.</p></div></div>';
  panel.classList.add('open');
  const render=()=>{
    const q=PROJECT_BUILDER_STATE.query.trim().toLowerCase(),cat=PROJECT_BUILDER_STATE.category;
    const rows=PART_CATALOGUE.filter(p=>(cat==='All'||p.category===cat)&&(!q||(p.name+' '+p.category+' '+p.dims).toLowerCase().includes(q)));
    const shown=rows.slice(0,120);
    panel.querySelector('#builderPartList').innerHTML=shown.map(p=>'<label style="display:flex;gap:8px;align-items:flex-start;padding:9px;border:1px solid var(--line,#ddd);border-radius:9px"><input type="checkbox" data-builder-part="'+esc(p.id)+'" '+(PROJECT_BUILDER_STATE.selected.has(p.id)?'checked':'')+'><span><b>'+esc(p.name)+'</b><small style="display:block;opacity:.7">'+esc(p.category)+' · '+esc(p.dims)+'</small></span></label>').join('')||'<p>No matching parts.</p>';
    panel.querySelector('#builderCount').textContent=PROJECT_BUILDER_STATE.selected.size+' parts selected';
    panel.querySelector('#builderCreate').disabled=!PROJECT_BUILDER_STATE.selected.size;
    if(rows.length>shown.length)panel.querySelector('#builderPartList').insertAdjacentHTML('beforeend','<p class="ppHint">Showing first 120 matches. Narrow the search to find more.</p>');
    panel.querySelectorAll('[data-builder-part]').forEach(input=>input.onchange=()=>{
      if(input.checked)PROJECT_BUILDER_STATE.selected.add(input.dataset.builderPart);
      else PROJECT_BUILDER_STATE.selected.delete(input.dataset.builderPart);
      panel.querySelector('#builderCount').textContent=PROJECT_BUILDER_STATE.selected.size+' parts selected';
      panel.querySelector('#builderCreate').disabled=!PROJECT_BUILDER_STATE.selected.size;
    });
  };
  panel.querySelector('.ppClose').onclick=()=>panel.classList.remove('open');
  panel.querySelector('#builderCategory').onchange=e=>{PROJECT_BUILDER_STATE.category=e.target.value;render();};
  panel.querySelector('#builderSearch').oninput=e=>{PROJECT_BUILDER_STATE.query=e.target.value;render();};
  panel.querySelector('#builderClear').onclick=()=>{PROJECT_BUILDER_STATE.selected.clear();render();};
  panel.querySelector('#builderCreate').onclick=()=>{
    const chosen=PART_CATALOGUE.filter(p=>PROJECT_BUILDER_STATE.selected.has(p.id));
    if(!chosen.length)return toast('Choose at least one library part');
    try{
      const name=prompt('Name your new project','New parts project');
      if(name===null)return;
      const clean=name.trim()||'New parts project';
      const spec=blankSpec(clean);spec.description='New project assembled from selected Nexoron library components. Starter positions are approximate; arrange and connect parts in the editor.';
      spec.groups=[{id:'hardware',name:'Hardware',color:'#a9b4c0'}];spec.parts=[];
      const cols=Math.max(1,Math.ceil(Math.sqrt(chosen.length)));
      chosen.forEach((item,index)=>{
        const part=item.make();
        const dims=String(item.dims||'').match(/[\d.]+/g)||[];
        const width=Number(dims[0])||40,depth=Number(dims[1])||40;
        const col=index%cols,row=Math.floor(index/cols);
        const pitchX=Math.max(60,width+25),pitchY=Math.max(60,depth+25);
        const inst=part.instances&&part.instances[0];
        if(inst)inst.pos=[(col-(cols-1)/2)*pitchX,(row-(Math.ceil(chosen.length/cols)-1)/2)*pitchY,0];
        part.group=part.group||'hardware';spec.parts.push(part);
      });
      const id=addDoc(spec,{name:clean});
      if(!openDoc(id)){delete S.docs[id];return toast('Could not open the new parts project');}
      PROJECT_BUILDER_STATE.selected.clear();PROJECT_BUILDER_STATE.category='All';PROJECT_BUILDER_STATE.query='';
      panel.classList.remove('open');persistActive();setSpecText();viewNow('iso');
      toast(clean+' created with '+chosen.length+' selected parts');
      openPartCatalogue();
    }catch(e){toast('Could not create project: '+e.message);}
  };
  render();
}

function openPartCatalogue() {
  let pane = $('#partCatalogue');
  if (!pane) {
    pane = document.createElement('section'); pane.id = 'partCatalogue'; pane.setAttribute('aria-label','Parts catalogue');
    pane.innerHTML = '<div class="pcHead"><div><small>NEXORON WORKSHOP</small><h2>Parts catalogue</h2><p>Choose a 2D part drawing to create an editable 3D component.</p></div><button type="button" class="pcClose" aria-label="Close catalogue">×</button></div><button type="button" class="pcPhotoCta" id="pcPrivateLibrary">My Private Library</button><button type="button" class="pcPhotoCta" id="pcAssemblyLibrary">My Assemblies</button><button type="button" class="pcPhotoCta" id="pcBuildProject">＋ Build a new project from parts</button><div class="pcCategories" id="pcCategories"></div><input class="pcSearch" type="search" placeholder="Search parts…" aria-label="Search parts"><div class="pcGrid"></div><button type="button" class="pcPhotoCta" id="pcOpenPhotoPanel">＋ Add a missing part from photos</button><p class="pcNote">Catalogue dimensions are starter values. Check the real part size before using it in a manufactured design.</p>';
    document.body.appendChild(pane);
    const categoryNames = ['All', ...new Set(PART_CATALOGUE.map(p => p.category))];
    pane.querySelector('#pcCategories').innerHTML = categoryNames.map((name,i) => '<button '+(i===0?'class="active" ':'')+'data-pcat="'+esc(name)+'">'+esc(name)+'</button>').join('');
    pane.querySelector('.pcClose').onclick = () => pane.classList.remove('open');
    pane.querySelector('#pcPrivateLibrary').onclick = openPartLibrary;
    pane.querySelector('#pcAssemblyLibrary').onclick = openAssemblyLibrary;
    pane.querySelector('#pcBuildProject').onclick = openProjectBuilder;
    pane.querySelectorAll('[data-pcat]').forEach(b => b.onclick = () => { pane.querySelectorAll('[data-pcat]').forEach(x => x.classList.toggle('active',x===b)); drawCatalogue(b.dataset.pcat); });
    pane.querySelector('.pcSearch').oninput = () => drawCatalogue(pane.querySelector('[data-pcat].active')?.dataset.pcat || 'All');
    pane.querySelector('#pcOpenPhotoPanel').onclick = () => { if (CAD.editions && !CAD.editions.has('photoPartGeneration')) return toast('Photo-based part generation is a Pro feature'); openPartPhotoPanel(); };
  }
  const firstCategory = $('#partCatalogue [data-pcat]:not([data-pcat=All])')?.dataset.pcat || 'All';
  $('#partCatalogue [data-pcat]').forEach(b => b.classList.toggle('active', b.dataset.pcat === firstCategory));
  drawCatalogue(firstCategory); pane.classList.add('open');
}
function openUpgradePanel() {
  let panel = $('#nexoronUpgrade');
  if (!panel) {
    panel = document.createElement('section');
    panel.id = 'nexoronUpgrade';
    panel.setAttribute('role','dialog');
    panel.setAttribute('aria-modal','true');
    panel.setAttribute('aria-labelledby','nexUpgradeTitle');
    panel.innerHTML = '<div class="nxUpgradeCard"><button type="button" class="nxUpgradeClose" aria-label="Close upgrade panel">×</button><small>NEXORON 3D STUDIO</small><h2 id="nexUpgradeTitle">Unlock Full Edition</h2><p class="nxUpgradeLead">One payment of £40. Lifetime access on one device. No subscription.</p><div class="nxUpgradeFeatures"><div><b>Full parts library</b><span>Search and add a much wider range of components.</span></div><div><b>Photo-based part creation</b><span>Use multiple reference photos to add missing parts to a design.</span></div><div><b>Advanced assembly tools</b><span>More control over component relationships and motion.</span></div><div><b>Expanded exports</b><span>Additional preparation and batch workflows.</span></div></div><div class="nxUpgradePrice"><b>£40 · one-off device licence</b><span>Unlock the complete parts library, measurement tools, unlimited projects and supported exports. Payment activation is not connected in this prototype.</span></div><button type="button" class="btn pri nxUpgradeCloseAction">Back to editor</button><p class="nxUpgradeFoot">This prototype does not take payments or activate licences.</p></div>';
    document.body.appendChild(panel);
    panel.querySelectorAll('.nxUpgradeClose,.nxUpgradeCloseAction').forEach(b => b.onclick = () => panel.classList.remove('open'));
    panel.addEventListener('click', e => { if (e.target === panel) panel.classList.remove('open'); });
    panel.addEventListener('keydown', e => {
      if (e.key === 'Escape') { panel.classList.remove('open'); $('#pcUpgradePro')?.focus(); }
      if (e.key === 'Tab') {
        const controls = [...panel.querySelectorAll('button:not([disabled])')];
        if (!controls.length) return;
        const first = controls[0], last = controls[controls.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    });
  }
  panel.classList.add('open');
  panel.querySelector('.nxUpgradeClose').focus();
}
function drawCatalogue(category) {
  const grid = $('#partCatalogue .pcGrid'); if (!grid) return;
  const editions = CAD.editions;
  const visible = editions ? editions.visibleParts(PART_CATALOGUE) : PART_CATALOGUE;
  const availableCategories = new Set(visible.map(p => p.category));
  $('#partCatalogue [data-pcat]').forEach(button => { button.hidden = button.dataset.pcat !== 'All' && !availableCategories.has(button.dataset.pcat); });
  grid.innerHTML = visible.filter(p => category === 'All' || p.category === category).map(p => '<button class="pcPart" data-part-id="'+p.id+'"><svg viewBox="0 0 120 80" role="img" aria-label="'+p.name+' drawing">'+p.drawing+'</svg><b>'+esc(p.name)+'</b><span>'+esc(p.dims)+'</span><small>'+(isDemo()?'Preview component':'Tap to add 3D part →')+'</small></button>').join('');
  grid.querySelectorAll('[data-part-id]').forEach(b => b.onclick = () => addCataloguePart(b.dataset.partId));
  const proOnly = editions && !editions.has('fullPartsLibrary');
  if (isDemo()) { const note = $('#partCatalogue .pcNote'); if (note) note.textContent = 'Demo preview: browse the component catalogue, but adding parts is unlocked in the £40 Full Edition.'; }
  const note = $('#partCatalogue .pcNote');
  if (note) note.textContent = proOnly ? 'Basic includes a starter set. The full searchable parts library is available in Pro. Dimensions are provisional; verify the real part before manufacture.' : 'Catalogue dimensions are starter values. Check the real part size before using it in a manufactured design.';
  let upgradeButton = $('#partCatalogue #pcUpgradePro');
  if (proOnly && !upgradeButton) {
    upgradeButton = document.createElement('button');
    upgradeButton.type = 'button'; upgradeButton.id = 'pcUpgradePro'; upgradeButton.className = 'pcPhotoCta';
    upgradeButton.textContent = 'Unlock Full Edition · £40';
    upgradeButton.onclick = openUpgradePanel;
    note && note.parentNode.insertBefore(upgradeButton, note);
  } else if (!proOnly && upgradeButton) upgradeButton.remove();
  const photo = $('#partCatalogue #pcOpenPhotoPanel');
  if (photo) { photo.hidden = !!(editions && !editions.has('photoPartGeneration')); }
}
async function addPartFromPhotos() {
  if (CAD.editions && !CAD.editions.has('photoPartGeneration')) return toast('Photo-based part generation is a Pro feature');
  if (!S.spec) return toast('Open a design first');
  const files = (S.partPhotoFiles || []).filter(f => /^image\//.test(f.type)).slice(0, 6);
  if (!files || !files.length) return toast('Choose at least one part photo');
  const description = ($('#pcPartDescription')?.value || '').trim();
  if (!description) return toast('Describe the missing part and where it belongs');
  if (S.ai.busy) return toast('AI is already working');
  const kind = ($('#aiProv') && $('#aiProv').value) || (location.protocol !== 'file:' ? 'proxy' : 'anthropic');
  const apiKey = ($('#aiKey') && $('#aiKey').value.trim()) || (() => { try { return localStorage.getItem('image-to-cad.key') || ''; } catch (e) { return ''; } })();
  const model = ($('#aiModel') && $('#aiModel').value) || AI_MODELS[0].id;
  if (kind === 'anthropic' && !apiKey) return toast('Add your Anthropic API key in AI settings first');
  const button = $('#pcAddFromPhotos'); if (button) { button.disabled = true; button.textContent = 'Reading photos…'; }
  S.ai.busy = true;
  try {
    const images = await Promise.all(files.map(async file => downscale(file, 1568)));
    const ac = new AbortController(); S.ai.abort = ac;
    const original = JSON.parse(JSON.stringify(S.spec));
    const result = await CAD.vision.run({
      images, task:'revise', prevSpec:original, domain:'furniture', inputMode:'photo',
      hints:'ADD ONE NEW PHYSICAL PART TYPE to the existing design using ALL supplied reference photos as different views of the SAME part unless the user says otherwise. Cross-check front, side, rear, top and close-up views together; reconcile the same edges, holes, bends and proportions across views instead of treating each photo as a separate component. Prefer features visible consistently in multiple views, and mark any view-dependent or hidden geometry as an assumption. User description: '+description+'. Preserve every existing part, id, geometry, material, placement, instance transform, group, parameter and relationship unchanged. Do not redesign, remove, rename, resize, or reposition existing parts. Add the new part as a new entry in parts with a unique id, sensible editable mesh/solid geometry, material, approximate dimensions clearly marked as provisional, and one instance positioned near the intended assembly location only if the photos and description support that placement. If placement is unclear, put it beside the assembly and state the assumption. Treat photos as references, not dimensionally accurate measurements. Do not claim hidden details are known.',
      provider:{kind,apiKey,model}, maxRounds:2, quality:'balanced', visual:false, signal:ac.signal,
      onLog:m=>{if(button)button.textContent=String(m).slice(0,48);}
    });
    const beforeIds = new Set((original.parts||[]).map(p=>p.id));
    const added = (result.spec.parts||[]).filter(p=>!beforeIds.has(p.id));
    if (!added.length) throw new Error('The model did not return a distinct new part. Try clearer photos and a more specific description.');
    // Treat the AI output as a source for new geometry only. Preserve the user's existing
    // definitions, placements, dimensions, materials and assembly metadata byte-for-byte.
    const merged = JSON.parse(JSON.stringify(original));
    merged.parts = (merged.parts || []).concat(added.map(p => JSON.parse(JSON.stringify(p))));
    merged.groups = merged.groups || [];
    (result.spec.groups || []).forEach(g => { if (g && g.id && !merged.groups.some(x => x.id === g.id)) merged.groups.push(g); });
    if (!loadSpec(merged, Object.assign({},S.ov), true)) throw new Error('The updated design failed to load. Your original design remains available in history.');
    setSpecText(); renderInspect(); viewNow('iso'); setSel(S.R.filter(r=>added.some(p=>p.id===r.def.id)));
    $('#partPhotoPanel').classList.remove('open'); $('#partCatalogue').classList.remove('open'); mobileShowEditor();
    toast(added.length+' new part type'+(added.length===1?'':'s')+' added. Check dimensions and placement.');
    S.partPhotoFiles = []; renderPartPhotoPreviews();
    openPartLibraryChoice(added);
  } catch(e) { toast('Could not add part: '+e.message); }
  finally { S.ai.busy=false; S.ai.abort=null; if(button){button.disabled=false;button.textContent='Add part to current design';} }
}
function readPrivateParts() {
  try { const rows=JSON.parse(localStorage.getItem('nexoron.private-parts.v1')||'[]'); return Array.isArray(rows)?rows:[]; } catch (_) { return []; }
}
function savePrivatePart(part) {
  if (!part || !part.id) throw new Error('Invalid part');
  const rows=readPrivateParts();
  const copy=JSON.parse(JSON.stringify(part));
  const entry={id:'private_'+String(part.id),name:String(part.name||'Custom part').slice(0,100),category:String(part.group||'Custom').slice(0,40),savedAt:new Date().toISOString(),part:copy};
  const next=rows.filter(x=>x.id!==entry.id); next.unshift(entry);
  localStorage.setItem('nexoron.private-parts.v1',JSON.stringify(next.slice(0,500)));
  return entry;
}
function ensurePartLibraryPanel() { let panel=$('#partLibraryChoice'); if(!panel){panel=document.createElement('section');panel.id='partLibraryChoice';panel.setAttribute('aria-label','Part libraries');document.body.appendChild(panel);} return panel; }
function openPartLibraryChoice(parts) {
  const panel=ensurePartLibraryPanel();
  const list=Array.isArray(parts)?parts:[parts];
  panel.innerHTML='<div class="ppCard"><button type="button" class="ppClose" aria-label="Close">×</button><small>NEXORON PART LIBRARIES</small><h2>Where should this part go?</h2><p>Choose separately for each custom part. Private saves stay in this browser and are not uploaded.</p><button type="button" id="savePrivateParts" class="btn pri" style="width:100%">Save to My Private Library</button><button type="button" id="shareCommunityParts" class="btn" style="width:100%;margin-top:8px">Submit to Nexoron Community Library</button><p class="ppHint" id="libraryChoiceNote">Community publishing will become available when accounts, contributor permissions and moderation are active. Nothing is uploaded by this button yet.</p></div>';
  document.body.appendChild(panel); panel.classList.add('open');
  panel.querySelector('.ppClose').onclick=()=>panel.classList.remove('open');
  panel.querySelector('#savePrivateParts').onclick=()=>{try{list.forEach(savePrivatePart);panel.classList.remove('open');toast(list.length+' part'+(list.length===1?'':'s')+' saved to My Private Library on this device');}catch(e){toast('Private save failed: '+e.message);}};
  panel.querySelector('#shareCommunityParts').onclick=()=>{const note=panel.querySelector('#libraryChoiceNote');note.textContent='Not uploaded. Community sharing is opt-in, but server publishing is waiting for secure accounts and moderation. Your part remains in this design.';};
}
function saveCurrentAssembly() {
  if(!S.spec)return toast('Open a design first');
  const suggested=(S.spec.name||'Assembly')+' assembly';
  const name=prompt('Name this reusable assembly',suggested);
  if(name==null)return;
  try{const rows=CAD.assemblyLibrary.read(),same=rows.filter(x=>String(x.name||'').toLowerCase()===name.trim().toLowerCase()).sort((x,y)=>(y.version||1)-(x.version||1));
    const parent=same[0]||null,version=parent?(parent.version||1)+1:1;
    const record=CAD.assemblyLibrary.create(S.spec,{name,version,parentId:parent&&parent.id,ov:S.ov,instanceTransforms:S.instanceTransforms,connectionConstraints:S.connectionConstraints});
    rows.unshift(record);CAD.assemblyLibrary.write(rows);
    toast(record.name+' v'+version+' saved. Earlier versions and imported copies are unchanged.');
    openAssemblyLibrary();
  }catch(e){toast('Could not save assembly: '+e.message);}
}
function transformImportedAssembly(assemblyId, field, axis, amount) {
  const parts=(S.spec&&S.spec.parts||[]).filter(p=>p.assemblyId===assemblyId);
  if(!parts.length)return toast('Assembly group not found');
  const value=Number(amount);if(!Number.isFinite(value))return toast('Enter a valid number');
  if(field!=='translation')return toast('Group rotation is being developed separately');
  const index={x:0,y:1,z:2}[axis];if(index===undefined)return;
  const next=CAD.instanceTransforms.normalize(S.instanceTransforms);
  parts.forEach(p=>(p.instances||[]).forEach((inst,i)=>{
    const qty=Number.isInteger(inst.qtyIdx)&&inst.qtyIdx>0?inst.qtyIdx:i+1,key=p.id+'#'+qty;
    const current=next[key]||{translation:[0,0,0],rotation:[0,0,0]};
    current[field][index]+=value;next[key]=current;
  }));
  pushHist();S.instanceTransforms=next;applyTransforms();persistActive();renderInspect();
  toast('Assembly '+(field==='translation'?'moved':'rotated')+' as one unit');
}
function openImportedAssemblyTools(assemblyId, name) {
  let panel=$('#importedAssemblyTools');if(!panel){panel=document.createElement('section');panel.id='importedAssemblyTools';panel.className='partLibraryChoice';document.body.appendChild(panel);}
  const axes=['x','y','z'];
  panel.innerHTML='<div class="ppCard"><button type="button" class="ppClose" aria-label="Close">×</button><small>NEXORON ASSEMBLY</small><h2>'+esc(name)+'</h2><p>Move the complete assembly along an axis. All component positions and connections stay together.</p><div class="assemblyToolGroup"><b>Move (mm)</b>'+axes.map(a=>'<button class="btn sm" data-move-axis="'+a+'">Move '+a.toUpperCase()+'</button>').join('')+'</div><button class="btn pri" id="assemblySelectGroup" style="width:100%;margin-top:12px">Select all assembly parts</button></div>';
  panel.classList.add('open');panel.querySelector('.ppClose').onclick=()=>panel.classList.remove('open');
  panel.querySelectorAll('[data-move-axis]').forEach(b=>b.onclick=()=>{const v=prompt('Move '+b.dataset.moveAxis.toUpperCase()+' by how many millimetres?','10');if(v!==null)transformImportedAssembly(assemblyId,'translation',b.dataset.moveAxis,v);});
  panel.querySelector('#assemblySelectGroup').onclick=()=>{const ids=new Set((S.spec.parts||[]).filter(p=>p.assemblyId===assemblyId).map(p=>p.id));setSel(S.R.filter(r=>ids.has(r.def.id)));panel.classList.remove('open');};
}
function openAssemblyLibrary() {
  let panel=$('#assemblyLibraryPanel');
  if(!panel){panel=document.createElement('section');panel.id='assemblyLibraryPanel';panel.setAttribute('aria-label','Reusable assemblies');panel.className='partLibraryChoice';document.body.appendChild(panel);}
  const rows=CAD.assemblyLibrary.read();
  panel.innerHTML='<div class="ppCard"><button type="button" class="ppClose" aria-label="Close">×</button><small>NEXORON WORKSHOP</small><h2>My Assemblies</h2><p>Complete editable assemblies saved privately in this browser. They are not uploaded or synced.</p><button type="button" class="btn pri" id="saveCurrentAssembly" style="width:100%">Save current design as assembly</button><div id="assemblyRows">'+(rows.length?rows.map(x=>'<div class="card" style="margin:8px 0"><b>'+esc(x.name)+'</b><div class="caption">'+(x.spec.parts||[]).length+' part types · '+(x.connectionConstraints||[]).length+' connections</div><button type="button" class="btn sm" data-import-assembly="'+esc(x.id)+'">Import into current design</button><button type="button" class="btn sm" data-delete-assembly="'+esc(x.id)+'">Delete</button></div>').join(''):'<p>No assemblies saved yet.</p>')+'</div></div>';
  document.body.appendChild(panel);panel.classList.add('open');
  panel.querySelector('.ppClose').onclick=()=>panel.classList.remove('open');
  panel.querySelector('#saveCurrentAssembly').onclick=saveCurrentAssembly;
  panel.querySelectorAll('[data-import-assembly]').forEach(b=>b.onclick=()=>{
    if(!S.spec)return toast('Open a destination design first');
    const record=CAD.assemblyLibrary.read().find(x=>x.id===b.dataset.importAssembly);if(!record)return;
    try{const merged=CAD.assemblyLibrary.importInto(Object.assign({},S.spec,{instanceTransforms:S.instanceTransforms,connectionConstraints:S.connectionConstraints}),record);
      S.instanceTransforms=merged.instanceTransforms;S.connectionConstraints=merged.connectionConstraints;
      if(!loadSpec(merged.spec,Object.assign({},S.ov),false)){toast('Assembly import was rejected. The destination is unchanged.');return;}
      setSpecText();panel.classList.remove('open');viewNow('iso');
      setSel(S.R.filter(r=>Object.values(merged.partMap).includes(r.def.id)));
      toast(record.name+' imported as editable components');openImportedAssemblyTools(merged.assemblyId,record.name);
    }catch(e){toast('Assembly import failed: '+e.message);}
  });
  panel.querySelectorAll('[data-delete-assembly]').forEach(b=>b.onclick=()=>{CAD.assemblyLibrary.write(CAD.assemblyLibrary.read().filter(x=>x.id!==b.dataset.deleteAssembly));openAssemblyLibrary();});
}
function openPartLibrary() {
  const rows=readPrivateParts();
  const panel=ensurePartLibraryPanel();
  panel.innerHTML='<div class="ppCard"><button type="button" class="ppClose" aria-label="Close">×</button><small>NEXORON WORKSHOP</small><h2>My Private Library</h2><p>Parts saved on this device only.</p><div id="privatePartRows">'+(rows.length?rows.map(x=>'<div class="card" style="margin:8px 0"><b>'+esc(x.name)+'</b><div class="caption">'+esc(x.category||'Custom part')+'</div><button type="button" class="btn sm" data-private-part="'+esc(x.id)+'">Add to current design</button><button type="button" class="btn sm" data-private-delete="'+esc(x.id)+'">Delete</button></div>').join(''):'<p>No private parts saved yet.</p>')+'</div></div>';
  document.body.appendChild(panel);panel.classList.add('open');
  panel.querySelector('.ppClose').onclick=()=>panel.classList.remove('open');
  panel.querySelectorAll('[data-private-part]').forEach(b=>b.onclick=()=>{if(!S.spec)return toast('Open a design first');const row=readPrivateParts().find(x=>x.id===b.dataset.privatePart);if(!row)return;const spec=JSON.parse(JSON.stringify(S.spec));spec.parts=spec.parts||[];const part=JSON.parse(JSON.stringify(row.part));part.id=part.id+'_'+Date.now().toString(36);spec.parts.push(part);if(loadSpec(spec,Object.assign({},S.ov),false)){setSpecText();panel.classList.remove('open');toast(row.name+' added to design');}});
  panel.querySelectorAll('[data-private-delete]').forEach(b=>b.onclick=()=>{localStorage.setItem('nexoron.private-parts.v1',JSON.stringify(readPrivateParts().filter(x=>x.id!==b.dataset.privateDelete)));openPartLibrary();});
}
function renderPartPhotoPreviews() {
  const host=$('#pcPhotoPreview'), count=$('#pcPhotoCount');
  if(!host) return;
  (S.partPhotoUrls||[]).forEach(url=>URL.revokeObjectURL(url));
  S.partPhotoUrls=[];
  const files=S.partPhotoFiles||[];
  if(count) count.textContent=files.length+' of 6 photos selected';
  host.innerHTML=files.map((file,i)=>{
    const url=URL.createObjectURL(file); S.partPhotoUrls.push(url);
    return '<div class="pcPhotoThumb"><img src="'+url+'" alt="Reference view '+(i+1)+'"><div><b>View '+(i+1)+'</b><span>'+esc(file.name)+'</span><button type="button" data-remove-photo="'+i+'" aria-label="Remove '+esc(file.name)+'">Remove</button></div></div>';
  }).join('') || '<p class="ppHint">No photos selected yet. Add front, side, rear, top or close-up views.</p>';
  host.querySelectorAll('[data-remove-photo]').forEach(button=>button.onclick=()=>{
    (S.partPhotoFiles||[]).splice(+button.dataset.removePhoto,1);
    renderPartPhotoPreviews();
  });
}
function openPartPhotoPanel() {
  const panel=$('#partPhotoPanel'); if(!panel) return;
  renderPartPhotoPreviews();
  panel.classList.add('open');
}
function addCataloguePart(id) {
  if (isDemo()) { const item = PART_CATALOGUE.find(p => p.id === id); return toast((item ? item.name : 'Part') + ' · preview only. Unlock the £40 Full Edition to add parts.'); }
  if (CAD.editions && !CAD.editions.canUsePart(id)) return toast('That component is in the Pro parts library');
  const item = PART_CATALOGUE.find(p => p.id === id); if (!item || !S.spec) return toast('Open a design first');
  const part = item.make(), spec = JSON.parse(JSON.stringify(S.spec));
  spec.groups = spec.groups || [];
  if (!spec.groups.some(g => g.id === 'hardware')) spec.groups.push({id:'hardware',name:'Hardware',color:'#a9b4c0'});
  spec.parts = spec.parts || []; spec.parts.push(part);
  if (!loadSpec(spec, Object.assign({},S.ov), false)) return;
  const added = S.R.filter(r => r.def.id === part.id);
  if (added.length) setSel([added[0]]);
  $('#partCatalogue').classList.remove('open'); mobileShowEditor();
  toast(part.name+' added to your design');
}

const partPhotoPanel = document.createElement('section');
partPhotoPanel.id='partPhotoPanel'; partPhotoPanel.setAttribute('aria-label','Add a missing part from photos');
partPhotoPanel.innerHTML='<div class="ppCard"><button type="button" class="ppClose" aria-label="Close">×</button><small>NEXORON WORKSHOP</small><h2>Add a missing part</h2><p>Build a clearer reference set with up to six photos. Add front, side, rear, top and close-up views. You can choose more photos later without losing the ones already selected.</p><label for="pcPhotoFiles">Add part photos</label><input id="pcPhotoFiles" type="file" accept="image/*" multiple><div id="pcPhotoCount" class="ppPhotoCount">0 of 6 photos selected</div><div id="pcPhotoPreview" class="pcPhotoPreview"></div><label for="pcPartDescription">What is it, and where does it fit?</label><textarea id="pcPartDescription" rows="3" placeholder="Example: M8 mounting bracket that attaches the motor to the base plate."></textarea><p class="ppHint">Photos are compared together to understand shape and visible features. They do not establish exact dimensions. Confirm measurements, material and fit before manufacturing.</p><button type="button" id="pcAddFromPhotos">Add part to current design</button></div>';
document.body.appendChild(partPhotoPanel);
partPhotoPanel.querySelector('.ppClose').onclick=()=>partPhotoPanel.classList.remove('open');
partPhotoPanel.querySelector('#pcPhotoFiles').onchange=e=>{
  const incoming=[...(e.target.files||[])].filter(file=>/^image\//.test(file.type));
  const current=S.partPhotoFiles||(S.partPhotoFiles=[]);
  const room=Math.max(0,6-current.length);
  if(incoming.length>room) toast('You can add up to six reference photos in total.');
  current.push(...incoming.slice(0,room));
  e.target.value='';
  renderPartPhotoPreviews();
};
partPhotoPanel.querySelector('#pcAddFromPhotos').onclick=addPartFromPhotos;
if (CAD.mobileScan) CAD.mobileScan.init({ route: mobileShowEditor, use: startDesignFromScan });
$$('.mobileNav [data-mobile-nav]').forEach(b => b.onclick = () => mobileRenderRoute(b.dataset.mobileNav));
function showReferencePrepGuide() {
  const prompt = `I want to recreate the object in my uploaded photograph in a 3D modelling application.

Create a technical visual reference pack for this exact object:

1. A 360-degree reference sheet showing the same object from eight angles: 0°, 45°, 90°, 135°, 180°, 225°, 270° and 315°. Keep its proportions, details, orientation and design consistent in every view.
2. A rough exploded technical illustration showing the identifiable individual components separated along the main assembly direction, preserving their relative positions and orientations.
3. Close-up detail views of important features, joints, connections, fasteners and surface details.
4. Labels for visible components where possible.

Use a clean technical CAD presentation style, neutral background and clear lighting. Do not invent hidden internal components. Mark estimated details clearly. These are visual references, not verified engineering drawings.`;
  $('#mtitle').textContent = 'Prepare your reference images';
  $('#mextra').textContent = 'AI-assisted 3D preparation';
  $('#mcsv').style.display = 'none';
  $('#mbody').innerHTML = `<div class="whatsNew">
    <p class="whatsNewLead">Better reference images can give Nexoron a much stronger starting point.</p>
    <article><b>1. Choose your object</b><span>Upload a clear photograph of the item you want to recreate to an AI chatbot.</span></article>
    <article><b>2. Generate a 360° sheet</b><span>Ask for eight consistent views at 45-degree intervals. Every view must show the same object.</span></article>
    <article><b>3. Generate an exploded view</b><span>Ask for a rough technical illustration with visible components separated and labelled. Use the flashlight example as a guide to the type of output, not as the object to copy.</span></article>
    <article><b>4. Add detail views</b><span>Request close-ups of joints, fasteners, connections and distinctive features.</span></article>
    <div class="card" style="margin-top:14px;padding:12px"><b>Copy this prompt into your AI chatbot</b><pre id="referencePrepPrompt" style="white-space:pre-wrap;overflow-wrap:anywhere;font:12px/1.5 var(--font-mono);max-height:240px;overflow:auto;margin:10px 0"></pre><button type="button" class="btn pri" id="copyReferencePrepPrompt">Copy AI prompt</button></div>
    <p class="whatsNewFoot">Upload the resulting images into Nexoron together. AI-generated references may contain errors, especially in hidden internal details. Check dimensions and geometry before relying on a model for manufacture.</p>
  </div>`;
  $('#referencePrepPrompt').textContent = prompt;
  $('#copyReferencePrepPrompt').onclick = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      toast('AI prompt copied');
    } catch (_) {
      const area = document.createElement('textarea');
      area.value = prompt; document.body.appendChild(area); area.select();
      const copied = document.execCommand('copy'); area.remove();
      toast(copied ? 'AI prompt copied' : 'Select and copy the prompt');
    }
  };
  $('#mclose').textContent = 'Close';
  $('#mclose').onclick = () => { $('#modal').style.display = 'none'; $('#mcsv').style.display = ''; };
  $('#modal').setAttribute('role', 'dialog');
  $('#modal').setAttribute('aria-modal', 'true');
  $('#modal').style.display = 'block';
}
document.addEventListener('click', e => {
  const action = e.target.closest('[data-mobile-action]')?.dataset.mobileAction;
  if (action === 'reference-guide') { showReferencePrepGuide(); return; }
  if (action === 'start-capture') { if (isDemo()) return toast('The free demo uses one photo upload. Unlock Full Edition for guided multi-view capture.'); if (CAD.mobileScan) CAD.mobileScan.open(); }
  else if (action === 'reference') { mobileShowEditor(); if (isDemo()) { S.aiPanel='create'; openAI('create'); } else newDesign(); }
  if (e.target.closest('[data-mobile-nav=shop]')) { openPartCatalogue(); }
  const docButton = e.target.closest('[data-open-doc]');
  if (docButton) { openDoc(docButton.dataset.openDoc); mobileShowEditor(); }
});
if (window.matchMedia && matchMedia('(max-width: 820px)').matches) mobileRenderRoute('home');
applyNavMode();
let exAnim = null;
addEventListener('keydown', e => {
  if ($('#aiBox').classList.contains('open') && e.key === 'Escape') { e.preventDefault(); closeAI(); return; }
  const mod = e.metaKey || e.ctrlKey, k = e.key.toLowerCase();
  if (mod && k === 'z' && !e.shiftKey) { if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); undo(); } return; }
  if (mod && (k === 'y' || (k === 'z' && e.shiftKey))) { if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) { e.preventDefault(); redo(); } return; }
  if (/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName) && document.activeElement.type !== 'range') return; if ($('#guide').style.display === 'flex') return;
  if (k === 'f') focusSel(); else if (k === 'e') { const to = S.exF > .5 ? 0 : 1, from = S.exF, t0 = performance.now(); cancelAnimationFrame(exAnim); const st = () => { const t = Math.min(1, (performance.now() - t0) / 700); S.exF = from + (to - from) * (t * t * (3 - 2 * t)); $('#exs').value = S.exF; applyTransforms(); if (t < 1) exAnim = requestAnimationFrame(st); }; st(); }
  else if (k === 's') $('#bSec').click(); else if (k === 'm') $('#bMeas').click(); else if (k === 'escape') { clearTarget(); setSel([]); clearMeasure(); S.iso = null; updateVisuals(); } else if (k === 'h') { if (e.altKey) showAll(); else { S.sel.forEach(R => S.hiddenDef.add(R.def.id)); clearTarget(); setSel([]); updateVisuals(); buildTree(); } }
  else if (k === 'i') { if (S.sel.size) { S.iso = new Set(S.sel); updateVisuals(); } } else if (k === ' ') { e.preventDefault(); playT ? stopPlay() : startPlay(); } else if ('12345'.includes(k) && k) viewTo(['iso', 'front', 'right', 'top', 'back'][+k - 1]);
  else if (k === 'delete' || k === 'backspace') { if (S.sel.size) { e.preventDefault(); deleteSelected(); } }
  else if (k === '[') { S.leftOn = !S.leftOn; setPanels(); } else if (k === ']') { S.rightOn = !S.rightOn; setPanels(); }
});


/* ---------------- gizmo + loop ---------------- */
const gz = new T.Scene(), gcam = new T.OrthographicCamera(-1.6, 1.6, 1.6, -1.6, .1, 10); gcam.up.set(0, 0, 1);
[['x', 0xe5484d, [1, 0, 0]], ['y', 0x30a46c, [0, 1, 0]], ['z', 0x3e63dd, [0, 0, 1]]].forEach(([n, c, d]) => { gz.add(new T.Line(new T.BufferGeometry().setFromPoints([V(0, 0, 0), V(...d)]), new T.LineBasicMaterial({ color: c })));
  const cvs = document.createElement('canvas'); cvs.width = cvs.height = 64; const x = cvs.getContext('2d'); x.fillStyle = '#' + c.toString(16); x.font = 'bold 44px sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(n.toUpperCase(), 32, 34);
  const sp = new T.Sprite(new T.SpriteMaterial({ map: new T.CanvasTexture(cvs), depthTest: false })); sp.position.set(d[0] * 1.25, d[1] * 1.25, d[2] * 1.25); sp.scale.set(.5, .5, .5); gz.add(sp); });
function resize() { const r = wrap.getBoundingClientRect(); renderer.setSize(r.width, r.height, false); camera.aspect = r.width / Math.max(1, r.height); camera.updateProjectionMatrix(); S.need = true; } new ResizeObserver(resize).observe(wrap);
function frame(now) {
  requestAnimationFrame(frame);
  if (tween) { const t = Math.min(1, (now - tween.t) / tween.d), e = t * t * (3 - 2 * t); camera.position.lerpVectors(tween.p0, tween.p1, e); controls.target.lerpVectors(tween.t0, tween.t1, e); if (t >= 1) tween = null; S.need = true; }
  let an = false; S.R.forEach(R => { if (R.anim < 1) { R.anim = Math.min(1, R.anim + .035); an = true; } }); if (an) applyTransforms();
  controls.update(); if (S.meas.pts.length === 2) placeMeasureLabel(); if (!S.need || window.__pause) return; S.need = false;
  renderer.setScissorTest(false); renderer.setViewport(0, 0, wrap.clientWidth, wrap.clientHeight); renderer.autoClear = true; renderer.render(scene, camera);
  const g = 96; renderer.autoClear = false; renderer.clearDepth(); renderer.setScissorTest(true); renderer.setScissor(8, 8, g, g); renderer.setViewport(8, 8, g, g); gcam.position.copy(camera.position).sub(controls.target).setLength(4); gcam.lookAt(0, 0, 0);
  renderer.clippingPlanes = []; renderer.render(gz, gcam); renderer.clippingPlanes = S.sec.on ? [plane] : []; renderer.setScissorTest(false);
  const h = $('#hudTL'); if (h) h.textContent = `${S.R.filter(R => R.mesh.visible).length}/${S.R.length} pieces shown · ${S.sel.size ? S.sel.size + ' selected' : 'nothing selected'}`; const hr = $('#hudTR'); if (hr) hr.textContent = S.sec.on ? `Section ${S.sec.axis.toUpperCase()} = ${inch(S.sec.off)}` : '';
}
requestAnimationFrame(frame);


/* ---------------- boot ---------------- */
async function loadExamples() {
  if (window.EXAMPLES) { S.examples = window.EXAMPLES; return; }
  try { const idx = await (await fetch('examples/index.json')).json(); for (const e of idx) S.examples[e.id] = await (await fetch('examples/' + e.file)).json(); } catch (e) { /* file:// or offline: fall back to the built-in example */ }
  if (!Object.keys(S.examples).length) S.examples = { 'plant-stand': CAD.vision.EXAMPLE };
}
function loadExample(id) {
  const ex = S.examples[id]; if (!ex) return false;
  if (isDemo()) { const current = S.docId && S.docs[S.docId]; if (!current) return false; current.spec = JSON.parse(JSON.stringify(ex)); current.spec.__trusted = true; current.name = current.spec.name || id; current.ov = {}; current.updated = Date.now(); return openDoc(current.id); }
  const source = 'example:' + id;
  let doc = Object.values(S.docs).find(d => d.source === source);
  const spec = JSON.parse(JSON.stringify(ex)); spec.__trusted = true;
  if (doc) { doc.spec = spec; doc.name = spec.name || id; doc.ov = {}; doc.updated = Date.now(); }
  else doc = S.docs[addDoc(spec, { name: spec.name || id, source })];
  return openDoc(doc.id);
}
function seedWorkspace() {
  if (isDemo()) { const id = addDoc(blankSpec('My demo project'), { name: 'My demo project' }); return id; }
  Object.entries(S.examples).forEach(([id, ex]) => {
    const spec = JSON.parse(JSON.stringify(ex)); spec.__trusted = true;
    addDoc(spec, { name: spec.name || id, source: 'example:' + id });
  });
}
async function exportWorkspace() {
  if (isDemo()) return upgradeHint('Project export');
  persistActive();
  const pack = CAD.store.pack(S.docs, S.docId);
  const name = 'image-to-cad-workspace.json';
  const data = JSON.stringify(pack, null, 2);
  await deliver('workspace', [{ name, data }]);
  toast('Downloaded ' + Object.keys(pack.docs).length + ' design' + (Object.keys(pack.docs).length === 1 ? '' : 's') + ' to a .json file');
}
async function importWorkspaceFile(file) {
  if (isDemo()) return upgradeHint('Project import');
  if (!file) return;
  let text; try { text = await file.text(); } catch (e) { return toast('Could not read file'); }
  let pack; try { pack = CAD.store.unpack(text); } catch (e) { return toast(e.message || 'Invalid designs file'); }
  const n = Object.keys(pack.docs).length;
  if (!confirm('Restore ' + n + ' design' + (n === 1 ? '' : 's') + ' from this file?\n\nThis replaces every design currently in this browser.')) return;
  persistActive();
  S.docs = pack.docs;
  Object.values(S.docs).forEach(d => { if (!d.id) d.id = uid(); });
  S.docId = null;
  writeWS(); refreshDocSel();
  const prefer = (pack.activeId && S.docs[pack.activeId]) ? pack.activeId : Object.keys(S.docs)[0];
  if (prefer) openDoc(prefer);
  toast('Restored ' + n + ' design' + (n === 1 ? '' : 's'));
}
async function resumeShopJobIfAny() {
  if (!CAD.shop) return;
  const hint = CAD.shop.restoreJobHint();
  if (!hint || !hint.jobId) return;
  const online = await CAD.shop.pingWorker();
  if (!online) return;
  try {
    const job = await CAD.shop.pollJob(hint.jobId);
    CAD.shop.applyJobSnapshot(job);
    if (job.status === 'running' || job.status === 'queued' || job.status === 'needs_user') {
      CAD.shop.state.jobId = job.id;
      CAD.shop.state.startedAt = CAD.shop.state.startedAt || Date.now();
      S.shopScreen = 'progress';
      S.ai.busy = true;
      S.aiPanel = 'create';
      CAD.shop.state.mode = 'shop';
      if (!CAD.shop.state.pollTimer) CAD.shop.state.pollTimer = setInterval(() => { pollShopJobOnce(); }, 2000);
      openAI('create');
      toast('Resumed shop job ' + job.id.slice(0, 12) + '…');
    } else if (job.status === 'succeeded') {
      await adoptShopJobSuccess(job);
    }
  } catch (e) { /* stale hint */ }
}
function boot() {
  const lb = $('#lbar'); lb.style.width = '35%';
  setTimeout(async () => {
    if (CAD.analytics && CAD.analytics.init) CAD.analytics.init().catch(function () {});
    await loadExamples();
    const ws = await readWS();
    if (ws && ws.docs && Object.keys(ws.docs).length) {
      S.docs = ws.docs;
      Object.values(S.docs).forEach(d => { if (!d.id) d.id = uid(); });
      if (isDemo()) { const keep = S.docs[ws.activeId] || Object.values(S.docs)[0]; S.docs = keep ? { [keep.id]: keep } : {}; }
    } else seedWorkspace();
    if (isDemo()) { try { S.ai.img = localStorage.getItem('nexoron.demo.image') || null; } catch (_) {} }
    renderSpecPane(); renderAI();
    const want = new URLSearchParams(location.search).get('example');
    lb.style.width = '70%'; resize();
    if (want && S.examples[want]) loadExample(want);
    else {
      const prefer = (ws && ws.activeId && S.docs[ws.activeId]) ? ws.activeId
        : (Object.values(S.docs).find(d => d.source === 'example:sideboard') || Object.values(S.docs)[0] || {}).id;
      if (prefer) openDoc(prefer); else { seedWorkspace(); openDoc(Object.keys(S.docs)[0]); }
    }
    if (CAD.makeGuide) window.__guide = CAD.makeGuide({ T, S, CAD, renderer, scene, camera, getMat, geomOf, TEX, toast, deliver, safe });
    await resumeShopJobIfAny();
    if (window.matchMedia && matchMedia('(max-width: 820px)').matches && mobileRouteName !== 'editor') await mobileRenderRoute(mobileRouteName);
    lb.style.width = '100%'; setTimeout(() => {
      $('#loading').style.display = 'none'; S.need = true;
      if (!hasSeenWhatsNew()) showWhatsNew();
    }, 150);
  }, 30);
}
$('#bGuide').onclick = () => window.__guide && window.__guide.open();
$('#bWsExport').onclick = () => exportWorkspace();
$('#bWsImport').onclick = () => $('#wsFile').click();
$('#wsFile').onchange = e => { const f = e.target.files && e.target.files[0]; e.target.value = ''; importWorkspaceFile(f); };
window.__cad = { S, T, CAD, loadSpec, loadExample, newDesign, duplicateDesign, renameDesign, deleteDesign, openDoc, viewTo, viewNow, fitView, undo, redo, applyMotion, applySection, setSel, selectDef, exportSelected, exportAll, exportAssembly, exportPlates, exportGroup, runChecks, gotoStep, showAll, camera, controls, renderer, scene, root, sceneBox, updateVisuals, showCut, showWhatsNew, setTab, deliver, runAI, setImage, aiLog, syncRefPane, silhouetteIoU, exportWorkspace, importWorkspaceFile };
boot();
})();
