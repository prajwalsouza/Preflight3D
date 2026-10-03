// Preflight3D — a blueprint you step through: pick or upload a part, mark how it
// is held and loaded, choose checks (and optionally a parametric study), watch
// each check solve on the drawing, then read every result on the part itself.
const $ = id => document.getElementById(id);
const el = Object.fromEntries(['gl', 'overlay', 'stageMessage', 'rail', 'solverPill', 'left', 'right', 'dock', 'scaleWrap', 'scale', 'scaleValue',
  'wire', 'layersBtn', 'resetView', 'tbPart', 'tbMat', 'tbAxis', 'tbTemp', 'tbSheet', 'tbDate', 'probe', 'hint', 'fileInput', 'dropVeil'].map(id => [id, $(id)]));

const KIND = {fixed: {label: 'Fixed', color: '#5ee0b0', code: 1, help: 'Faces held still: clamps, glue, a hand.'},
  bolt: {label: 'Bolt', color: '#ffcb4d', code: 2, help: 'Screw or bolt holes: held in place.'},
  load: {label: 'Load', color: '#ff8a5b', code: 3, help: 'Faces where a force pushes or pulls.'}};
const ANALYSES = {load: {title: 'Load & stiffness', why: 'Stress, flex and stiffness under your marked forces.'},
  layer: {title: 'Tension across layers', why: 'Peak stress pulling layers apart, against the weaker bond strength.'},
  heat: {title: 'Heat expansion', why: 'How far it moves at the service temperature, with mounts held.'}};
const solverOf = r => r?.solver;
const engineName = () => 'CalculiX';
const engineReady = () => state.catalog?.engines?.find(e => e.id === state.engine)?.available;
function updateEnginePill() {
  el.solverPill.textContent = `${engineName(state.engine)} · local`;
  el.solverPill.className = `solver-pill ${engineReady() ? 'ok' : 'off'}`;
}
const RAMPS = {heat: ['#eef2f6', '#f3dc9a', '#f0a35c', '#d95a37', '#9e2342'], cool: ['#eef2f6', '#a8d8cd', '#4fb0a9', '#2a7f97', '#2c4f8c'],
  thin: ['#c8283f', '#f08a4b', '#f6d38a', '#d5e6f2', '#eef2f6'], div: ['#2f6fd0', '#8fc1f0', '#eef2f6', '#f5a27a', '#c8283f']};
// One stroke icon set (24px grid, 1.8 stroke) so every control speaks the same visual language.
const ICONS = {
  right: 'M5 12h14M13 6l6 6-6 6', left: 'M19 12H5M11 6l-6 6 6 6', up: 'M12 19V5M6 11l6-6 6 6', down: 'M12 5v14M6 13l6 6 6-6',
  upRight: 'M7 17 17 7M8 7h9v9', downLeft: 'M17 7 7 17M16 17H7V8', x: 'M6 6l12 12M18 6 6 18',
  reset: 'M3 12a9 9 0 1 0 3-6.7M3 4v5h5', upload: 'M12 15V4M7 9l5-5 5 5M5 15v3a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3',
  mesh: 'M4 4h16v16H4zM4 12h16M12 4v16M4 4l16 16M12 4l8 8M4 12l8 8', layers: 'M12 3 21 8l-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5',
  fixed: 'M12 3v11M7 9l5 5 5-5M3 17h18M5 17l-2 4M9.5 17l-2 4M14 17l-2 4M18.5 17l-2 4',
  bolt: 'M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  load: 'M12 2v12M7 9l5 5 5-5M4 19h16', erase: 'M20 20H9l-5-5a1.4 1.4 0 0 1 0-2l9-9a1.4 1.4 0 0 1 2 0l5 5a1.4 1.4 0 0 1 0 2l-8 8M7 11l6 6',
  normal: 'M12 3v10M8 9l4 4 4-4M5 17l7 4 7-4', external: 'M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5',
  play: 'M8 5.5v13l10.5-6.5z', tap: 'M9 11V5.5a1.5 1.5 0 0 1 3 0V11M12 10V9a1.5 1.5 0 0 1 3 0v2M15 10.5a1.5 1.5 0 0 1 3 0V14a6 6 0 0 1-6 6h-1a6 6 0 0 1-5-2.7L4 14a1.5 1.5 0 0 1 2.5-1.6L9 15', voice: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11', mute: 'M4 9.5h3.5L12 5.5v13l-4.5-4H4zM16 9.5l5 5M21 9.5l-5 5', pause: 'M7 5h3.5v14H7zM13.5 5H17v14h-3.5z', prev: 'M18 6v12L9 12zM6 6v12', next: 'M6 6v12l9-6zM18 6v12', alert: 'M12 3.5 2.5 20h19zM12 10v4.5M12 17.2v.1', check: 'M5 12.5l4.5 4.5L19 7.5', chev: 'M6 9l6 6 6-6',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z',
};
const icon = (name, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true"><path d="${ICONS[name]}"/></svg>`;
const KIND_ICON = {fixed: 'fixed', bolt: 'bolt', load: 'load'};
// Display preferences live in this browser only; everything still works if storage is blocked.
const PREFS_KEY = 'formcheck-prefs';
const THEMES = {blueprint: {grid: [.75, .88, 1], label: 'rgba(6,28,62,.88)', ink: [.04, .13, .3, .85]},
  dark: {grid: [.62, .65, .7], label: 'rgba(22,24,28,.92)', ink: [.02, .03, .05, .9]}};
const prefs = (() => {
  const base = {theme: 'blueprint', labels: true, contours: true, titleblock: true, narrate: false, open: {}};
  try { return {...base, ...JSON.parse(localStorage.getItem(PREFS_KEY) || '{}')}; } catch { return base; }
})();
function savePrefs() { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} }
// A collapsible panel section that remembers whether it was left open.
function sect(key, title, note, body, openByDefault = true, flush = false) {
  const open = prefs.open[key] ?? openByDefault;
  return `<details class="section${flush ? ' flush' : ''}" data-key="${key}" ${open ? 'open' : ''}><summary><h3>${title}${note ? ` <small>${note}</small>` : ''}</h3>${icon('chev', 'chev')}</summary><div class="sbody">${body}</div></details>`;
}
const DIRS = [['down', [0, 0, -1], 'Down (−Z)'], ['up', [0, 0, 1], 'Up (+Z)'], ['right', [1, 0, 0], 'Along +X'], ['left', [-1, 0, 0], 'Along −X'],
  ['upRight', [0, 1, 0], 'Along +Y'], ['downLeft', [0, -1, 0], 'Along −Y'], ['normal', 'normal', 'Into the face']];

const state = {
  step: 1, catalog: null, openscad: false, engine: 'calculix',
  partId: null, info: null, mesh: null, model: null, fieldsModel: null,
  marks: [], active: -1, tool: 'fixed', setup: null,
  checks: new Set(['watertight', 'walls', 'leak', 'overhang', 'bedfit', 'adhesion', 'softening', 'cost']), analyses: new Set(),
  parametric: false, sweepParam: null, sweepValues: [], job: null, result: null, fields: null, sweep: null, view: null,
  yaw: -2.25, pitch: .42, dist: 220, target: [0, 0, 30], vel: [0, 0], pointer: null, mouse: null, hover: null,
  demo: {on: false},
  wire: false, layers: false, scaleT: .5, dirty: true, anim: {reveal: 1, revealStart: 0}, hits: [], uploading: false,
};

/* ── utils ────────────────────────────────────────────────────────────── */
const fmt = (v, d = 3) => Number.isFinite(v) ? new Intl.NumberFormat('en', {maximumSignificantDigits: d}).format(v) : '—';
const fx = (v, d = 1) => Number.isFinite(v) ? v.toFixed(d) : '—';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const b64 = (s, Type) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new Type(u.buffer); };
const bits = (s, n) => { const u = b64(s, Uint8Array), o = new Uint8Array(n); for (let i = 0; i < n; i++) o[i] = (u[i >> 3] >> (7 - (i & 7))) & 1; return o; };
const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const ramp = (name, t) => { const s = RAMPS[name].map(hex), x = Math.min(1, Math.max(0, t)) * (s.length - 1), i = Math.min(s.length - 2, Math.floor(x)), f = x - i; return s[i].map((c, k) => c + (s[i + 1][k] - c) * f); };
async function api(path, opts = {}) {
  const r = await fetch(path, {cache: 'no-store', ...opts});
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || `Request failed (${r.status})`);
  return body;
}
const post = (path, body) => api(path, {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)});
function hint(text) { el.hint.textContent = text || ''; }
const LEGACY_PRINTERS = {bambu: 'bambu-x1', prusa: 'prusa-mk4', ender: 'ender3', voron: 'voron24'};
function printerOf(setup) {
  const id = LEGACY_PRINTERS[setup?.printer] || setup?.printer, pr = state.catalog.printers[id] || state.catalog.printers[state.catalog.default_printer];
  return id === 'custom' && setup.bed ? {...pr, bed: setup.bed} : pr;
}
// layer heights that make sense for a nozzle: 25–75% of its diameter
const layerChoices = n => [.08, .12, .16, .2, .24, .28, .32, .4, .48, .6].filter(v => v >= n * .2 - 1e-9 && v <= n * .75 + 1e-9).slice(0, 6);

/* ── math ─────────────────────────────────────────────────────────────── */
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mulv = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
function layoutOffset(w) {
  if (innerWidth <= 820) return 0;
  if (state.demo.on) return .16;   // leave room for the caption on the left
  const L = el.left.innerHTML ? el.left.getBoundingClientRect().right : 0;
  const R = el.right.innerHTML ? el.right.getBoundingClientRect().left : w;
  return (L - (w - R)) / w;
}
function camera(w, h) {
  const cp = Math.cos(state.pitch), eye = [state.target[0] + state.dist * cp * Math.cos(state.yaw), state.target[1] + state.dist * cp * Math.sin(state.yaw), state.target[2] + state.dist * Math.sin(state.pitch)];
  const f = norm(sub(state.target, eye)), r = norm(cross(f, [0, 0, 1])), u = cross(r, f);
  const view = [r[0], u[0], -f[0], 0, r[1], u[1], -f[1], 0, r[2], u[2], -f[2], 0, -dot(r, eye), -dot(u, eye), dot(f, eye), 1];
  const t = 1 / Math.tan(15 * Math.PI / 180), aspect = w / h, n = 2, fa = 5000, ox = layoutOffset(w);
  const proj = [t / aspect, 0, 0, 0, 0, t, 0, 0, -ox, 0, (fa + n) / (n - fa), -1, 0, 0, 2 * fa * n / (n - fa), 0];
  const m = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let rr = 0; rr < 4; rr++) for (let k = 0; k < 4; k++) m[c * 4 + rr] += proj[k * 4 + rr] * view[c * 4 + k];
  return {eye, f, r, u, view, proj, mvp: m, tan: 1 / t, aspect, ox, w, h};
}
function project(cam, p) {
  const m = cam.mvp, x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13], w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15];
  return {x: (x / w * .5 + .5) * cam.w, y: (1 - (y / w * .5 + .5)) * cam.h, ok: w > 0};
}
function ray(cam, px, py) {
  const x = (px / cam.w * 2 - 1) - cam.ox, y = 1 - py / cam.h * 2;
  return norm(cam.f.map((f, k) => f + cam.r[k] * x * cam.tan * cam.aspect + cam.u[k] * y * cam.tan));
}

/* ── WebGL ────────────────────────────────────────────────────────────── */
const gl = el.gl.getContext('webgl2', {antialias: true, alpha: true, premultipliedAlpha: true});
const FILL_VS = `#version 300 es
precision highp float; precision highp int;
in vec3 a_pos; in float a_face; in float a_flag; in float a_val; in vec3 a_disp;
uniform mat4 uView, uProj; uniform float uDisp;
out vec3 vView; out vec3 vWorld; out float vVal; out float vFace; out float vFlag;
void main(){ vec3 p = a_pos + a_disp*uDisp; vWorld = a_pos; vVal = a_val; vFace = a_face; vFlag = a_flag;
  vec4 v = uView*vec4(p,1.); vView = v.xyz; gl_Position = uProj*v; }`;
const FILL_FS = `#version 300 es
precision highp float; precision highp int;
in vec3 vView; in vec3 vWorld; in float vVal; in float vFace; in float vFlag;
uniform int uMode; uniform sampler2D uRamp; uniform vec2 uRange; uniform sampler2D uFaces; uniform int uFaceW; uniform float uHover;
uniform vec3 uFlagColor; uniform vec3 uAxis; uniform float uReveal; uniform float uRevealOn; uniform float uTime;
uniform float uLayers; uniform float uHeat; uniform int uGhost; uniform int uContours; uniform float uHiLayer; uniform float uHiOn; uniform float uDiscard;
out vec4 o;
vec3 kindColor(int k){ return k==1? vec3(.3,.82,.62) : k==2? vec3(.98,.74,.2) : vec3(.97,.45,.25); }
void main(){
  float h = dot(vWorld, uAxis);
  if(uRevealOn>.5 && h>uReveal) discard;
  if(uDiscard>.5 && vFlag>.5) discard;
  vec3 n = normalize(cross(dFdx(vView), dFdy(vView))); vec3 v = normalize(-vView); if(dot(n,v)<0.) n=-n;
  float fres = pow(1.-max(dot(n,v),0.), 2.);
  if(uGhost==1){ float a = .04 + .32*fres; o = vec4(vec3(.85,.95,1.)*a, a); return; }
  vec3 key = normalize(vec3(-.35,.55,.75)), fill = normalize(vec3(.7,-.25,.45));
  float d = max(dot(n,key),0.), f = max(dot(n,fill),0.);
  float sky = .5 + .5*n.y;
  float spec = pow(max(dot(n, normalize(key+v)),0.), 40.);
  vec3 base = vec3(.9,.94,.98);
  float hatch = step(.5, fract((gl_FragCoord.x + gl_FragCoord.y)/8.));
  float tval = clamp((vVal-uRange.x)/(uRange.y-uRange.x), 0., 1.);
  if(uMode==1) base = texture(uRamp, vec2(tval,.5)).rgb;
  else if(uMode==2 && vFlag>.5) base = mix(base, uFlagColor, .55 + .3*hatch);
  if(vFace>=0.){
    int fi = int(vFace+.5); vec4 st = texelFetch(uFaces, ivec2(fi % uFaceW, fi / uFaceW), 0);
    int k = int(st.r*255.+.5);
    if(k>0) base = mix(base, kindColor(k), (st.g>.5? .72:.55) + .2*hatch);
    if(abs(vFace-uHover)<.5) base = mix(base, vec3(1.,1.,.85), .35);
  }
  vec3 amb = mix(vec3(.16,.22,.34), vec3(.42,.5,.62), sky);
  vec3 col = base*(amb + vec3(1.,.97,.92)*d*.72 + vec3(.55,.7,.9)*f*.22) + vec3(.22)*spec + vec3(.45,.75,1.)*fres*.22;
  if(uMode==2 && vFlag>.5) col = mix(col, uFlagColor*(.8 + .3*hatch), .6);   // self-lit so undersides still read
  if(uMode==1 && uContours==1){
    float s = tval*10., g = fwidth(s), line = 1.-smoothstep(0., g*1.3, min(fract(s),1.-fract(s)));
    col = mix(col, col*.6, line*.55*step(tval,.999));
  }
  if(uHiOn>.5){ float e = 1.-smoothstep(.85,1.,abs(h-uHiLayer)); col = mix(col, vec3(.55,.88,1.), e*.75); }
  if(uLayers>0.){ float lp = abs(fract(h/2. - uTime*.15)-.5); col = mix(col, col*.72, (1.-smoothstep(.0,.07,lp))*.6*uLayers); }
  if(uHeat>0.){ col = mix(col, vec3(1.,.5,.2), uHeat*(.18+.14*sin(h*.25 - uTime*3.))); }
  if(uRevealOn>.5){ float e = 1.-smoothstep(0., 1.8, uReveal-h); col = mix(col, vec3(.55,.9,1.), e*.9); }
  o = vec4(col,1.);
}`;
const LINE_VS = `#version 300 es
precision highp float;
in vec3 a_pos; in vec3 a_disp; uniform mat4 uView, uProj; uniform float uDisp; out vec3 vWorld;
void main(){ vWorld = a_pos; gl_Position = uProj*uView*vec4(a_pos + a_disp*uDisp, 1.); }`;
const LINE_FS = `#version 300 es
precision highp float;
in vec3 vWorld; uniform vec4 uColor; uniform vec3 uAxis; uniform float uReveal; uniform float uRevealOn; uniform float uScan; uniform float uScanOn; out vec4 o;
void main(){ float h = dot(vWorld,uAxis); if(uRevealOn>.5 && h>uReveal) discard;
  vec4 c = uColor; if(uScanOn>.5){ float g = exp(-abs(h-uScan)*.45); c = mix(c, vec4(.5,.95,1.,1.), g); }
  o = vec4(c.rgb*c.a, c.a); }`;
const FLOOR_VS = `#version 300 es
in vec2 a_xy; uniform mat4 uView, uProj; uniform float uR; out vec2 vXY;
void main(){ vXY = a_xy*uR; gl_Position = uProj*uView*vec4(vXY,0.,1.); }`;
const FLOOR_FS = `#version 300 es
precision highp float; in vec2 vXY; uniform float uR; uniform vec4 uFoot; uniform vec3 uGrid; out vec4 o;
float grid(vec2 p, float s){ vec2 g = abs(fract(p/s-.5)-.5)/fwidth(p/s); return 1.-min(min(g.x,g.y),1.); }
void main(){ float r = length(vXY)/uR, fade = 1.-smoothstep(.2,1.,r);
  float g = grid(vXY,10.)*.10 + grid(vXY,50.)*.16; float axis = (1.-min(abs(vXY.x)/fwidth(vXY.x),1.)) + (1.-min(abs(vXY.y)/fwidth(vXY.y),1.));
  float a = (g + axis*.12)*fade; vec2 q = (vXY-uFoot.xy)/uFoot.zw; float sh = exp(-dot(q,q)*1.8)*.45;
  o = vec4(uGrid*a, a) + vec4(0.,0.,0.,sh)*(1.-a); }`;

function program(vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  return {p, u: new Proxy({}, {get: (c, k) => c[k] ??= gl.getUniformLocation(p, k)}), a: n => gl.getAttribLocation(p, n)};
}
let FILL, LINE, FLOOR, floorVao, rampTex = {}, emptyFaces;
function texture(w, h, data) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, data);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  return t;
}
function initGL() {
  FILL = program(FILL_VS, FILL_FS); LINE = program(LINE_VS, LINE_FS); FLOOR = program(FLOOR_VS, FLOOR_FS);
  for (const name of Object.keys(RAMPS)) {
    const d = new Uint8Array(256 * 4); for (let i = 0; i < 256; i++) d.set([...ramp(name, i / 255).map(v => v * 255), 255], i * 4);
    rampTex[name] = texture(256, 1, d); gl.bindTexture(gl.TEXTURE_2D, rampTex[name]);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  emptyFaces = texture(1, 1, new Uint8Array(4));
  floorVao = gl.createVertexArray(); gl.bindVertexArray(floorVao);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(FLOOR.a('a_xy')); gl.vertexAttribPointer(FLOOR.a('a_xy'), 2, gl.FLOAT, false, 0, 0);
  gl.bindVertexArray(null);
}

/* ── models: expanded triangles for fills, shared vertices for lines ─── */
function makeModel(pos, tris, faceOf, faceCount = 0) {
  const n = pos.length / 3, T = tris.length / 3;
  const M = {pos, tris, faceOf, n, T, faceCount, disp: null, buffers: {}};
  const tn = new Float32Array(T * 3), area = new Float32Array(T), cen = new Float32Array(T * 3);
  for (let t = 0; t < T; t++) {
    const a = tris[t * 3] * 3, b = tris[t * 3 + 1] * 3, c = tris[t * 3 + 2] * 3;
    const e1 = [pos[b] - pos[a], pos[b + 1] - pos[a + 1], pos[b + 2] - pos[a + 2]], e2 = [pos[c] - pos[a], pos[c + 1] - pos[a + 1], pos[c + 2] - pos[a + 2]];
    const cr = cross(e1, e2), l = Math.hypot(...cr) || 1;
    tn.set([cr[0] / l, cr[1] / l, cr[2] / l], t * 3); area[t] = l / 2;
    for (let k = 0; k < 3; k++) cen[t * 3 + k] = (pos[a + k] + pos[b + k] + pos[c + k]) / 3;
  }
  Object.assign(M, {tn, area, cen});
  const vn = new Float32Array(n * 3);
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { const v = tris[t * 3 + k]; for (let j = 0; j < 3; j++) vn[v * 3 + j] += tn[t * 3 + j] * area[t]; }
  for (let v = 0; v < n; v++) { const l = Math.hypot(vn[v * 3], vn[v * 3 + 1], vn[v * 3 + 2]) || 1; vn[v * 3] /= l; vn[v * 3 + 1] /= l; vn[v * 3 + 2] /= l; }
  M.vn = vn;
  const edges = new Map();
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) {
    const a = tris[t * 3 + k], b = tris[t * 3 + (k + 1) % 3], key = a < b ? a * n + b : b * n + a;
    const e = edges.get(key); if (e) e.push(t); else edges.set(key, [t]);
  }
  const all = [], edgeTris = [], feature = [];
  for (const [key, ts] of edges) {
    const a = Math.floor(key / n), b = key - a * n; all.push(a, b); edgeTris.push(ts[0], ts[1] ?? -1);
    if (ts.length !== 2) feature.push(a, b);
    else { const c = tn[ts[0] * 3] * tn[ts[1] * 3] + tn[ts[0] * 3 + 1] * tn[ts[1] * 3 + 1] + tn[ts[0] * 3 + 2] * tn[ts[1] * 3 + 2]; if (c < .88) feature.push(a, b); }
  }
  M.edges = new Uint32Array(all); M.edgeTris = new Int32Array(edgeTris); M.feature = new Uint32Array(feature);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < n; v++) for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], pos[v * 3 + k]); hi[k] = Math.max(hi[k], pos[v * 3 + k]); }
  Object.assign(M, {lo, hi, center: lo.map((v, k) => (v + hi[k]) / 2), size: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2])});
  const ePos = new Float32Array(T * 9), eFace = new Float32Array(T * 3);
  for (let t = 0; t < T; t++) for (let k = 0; k < 3; k++) { const v = tris[t * 3 + k]; ePos.set(pos.subarray(v * 3, v * 3 + 3), (t * 3 + k) * 3); eFace[t * 3 + k] = faceOf ? faceOf[t] : -1; }
  M.fillVao = gl.createVertexArray(); gl.bindVertexArray(M.fillVao);
  const attr = (prog, name, data, sz, usage = gl.STATIC_DRAW) => {
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, usage);
    const loc = prog.a(name); if (loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, sz, gl.FLOAT, false, 0, 0); }
    return b;
  };
  attr(FILL, 'a_pos', ePos, 3); attr(FILL, 'a_face', eFace, 1);
  M.buffers.flag = attr(FILL, 'a_flag', new Float32Array(T * 3), 1, gl.DYNAMIC_DRAW);
  M.buffers.val = attr(FILL, 'a_val', new Float32Array(T * 3), 1, gl.DYNAMIC_DRAW);
  M.buffers.edisp = attr(FILL, 'a_disp', new Float32Array(T * 9), 3, gl.DYNAMIC_DRAW);
  M.lineVao = gl.createVertexArray(); gl.bindVertexArray(M.lineVao);
  attr(LINE, 'a_pos', pos, 3); M.buffers.vdisp = attr(LINE, 'a_disp', new Float32Array(n * 3), 3, gl.DYNAMIC_DRAW);
  M.allIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.allIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.edges, gl.STATIC_DRAW);
  M.outIdx = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.outIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, M.edges.byteLength + M.feature.byteLength, gl.DYNAMIC_DRAW);
  gl.bindVertexArray(null);
  M.faceTex = null; M.faceW = 1;
  return M;
}
function freeModel(M) { if (!M) return; gl.deleteVertexArray(M.fillVao); gl.deleteVertexArray(M.lineVao); if (M.faceTex) gl.deleteTexture(M.faceTex); }
function setFlags(M, triMask) {
  const e = new Float32Array(M.T * 3); if (triMask) for (let t = 0; t < M.T; t++) e[t * 3] = e[t * 3 + 1] = e[t * 3 + 2] = triMask[t];
  gl.bindBuffer(gl.ARRAY_BUFFER, M.buffers.flag); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e); M.flagged = !!triMask; state.dirty = true;
}
function setValues(M, vert) {
  const e = new Float32Array(M.T * 3); if (vert) for (let i = 0; i < M.T * 3; i++) e[i] = vert[M.tris[i]];
  gl.bindBuffer(gl.ARRAY_BUFFER, M.buffers.val); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e); M.values = vert; state.dirty = true;
}
function setDisp(M, vec) {
  const e = new Float32Array(M.T * 9); if (vec) for (let i = 0; i < M.T * 3; i++) { const v = M.tris[i]; e[i * 3] = vec[v * 3]; e[i * 3 + 1] = vec[v * 3 + 1]; e[i * 3 + 2] = vec[v * 3 + 2]; }
  gl.bindBuffer(gl.ARRAY_BUFFER, M.buffers.edisp); gl.bufferSubData(gl.ARRAY_BUFFER, 0, e);
  gl.bindBuffer(gl.ARRAY_BUFFER, M.buffers.vdisp); gl.bufferSubData(gl.ARRAY_BUFFER, 0, vec || new Float32Array(M.n * 3)); M.disp = vec; state.dirty = true;
}
function setFaceStates(M, states) {
  if (!M.faceCount) return;
  const W = Math.min(M.faceCount, 4096), H = Math.ceil(M.faceCount / W), d = new Uint8Array(W * H * 4);
  states.forEach((s, i) => { d[i * 4] = s.kind; d[i * 4 + 1] = s.active ? 255 : 0; });
  if (M.faceTex) gl.deleteTexture(M.faceTex);
  M.faceTex = texture(W, H, d); M.faceW = W; state.dirty = true;
}
function updateSilhouette(M, cam) {
  const out = [], e = M.edges, et = M.edgeTris, tn = M.tn, cen = M.cen, eye = cam.eye;
  const facing = t => (tn[t * 3] * (cen[t * 3] - eye[0]) + tn[t * 3 + 1] * (cen[t * 3 + 1] - eye[1]) + tn[t * 3 + 2] * (cen[t * 3 + 2] - eye[2])) < 0;
  for (let i = 0; i < e.length; i += 2) {
    const a = et[i], b = et[i + 1];
    if (b < 0 || facing(a) !== facing(b)) out.push(e[i], e[i + 1]);
  }
  for (let i = 0; i < M.feature.length; i++) out.push(M.feature[i]);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.outIdx); gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, new Uint32Array(out)); M.outCount = out.length;
}

/* ── frame ────────────────────────────────────────────────────────────── */
let size = {w: 1, h: 1, dpr: 1}, lastCamKey = '';
function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2), r = el.gl.getBoundingClientRect();
  size = {w: r.width, h: r.height, dpr};
  for (const c of [el.gl, el.overlay]) { c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr); }
  state.dirty = true;
}
const activeModel = () => state.demo.on ? state.demo.model : (state.step === 4 && isFieldView(state.view) && state.fieldsModel) ? state.fieldsModel : state.model;
const displaySetup = () => (state.step === 4 ? (state.view === 'sweep' ? state.sweep?.setup : state.result?.setup) : state.step === 3 ? state.job?.setup : null) || state.setup;
const axisVec = () => ({z: [0, 0, 1], y: [0, 1, 0], x: [1, 0, 0]})[(state.demo.on ? state.demo.axis : displaySetup()?.axis) || 'z'];
function dispScale(final = false) {
  if (state.demo.on) return final ? Math.round(state.demo.dispTarget || 0) : (state.demo.disp || 0);
  const M = activeModel(); if (!M || M !== state.fieldsModel || !M.disp) return 0;
  const f = fieldFor(state.view); if (!f?.deform) return 0;
  const max = state.fields.fields[f.deform]?.max || 1, auto = .07 * M.size / max;
  const p = 10 ** Math.floor(Math.log10(auto)), nice = [1, 2, 2.5, 5, 10].map(m => m * p).reduce((a, b) => Math.abs(b - auto) < Math.abs(a - auto) ? b : a);
  const target = Math.round(nice * 2 * state.scaleT);
  if (final) return target;
  const k = Math.min(1, (performance.now() - (state.anim.deformStart || 0)) / 1300);
  return target * (1 - (1 - k) ** 3);
}
function frame(now) {
  requestAnimationFrame(frame);
  if (state.demo.on) demoTick(now);
  const moving = Math.abs(state.vel[0]) + Math.abs(state.vel[1]) > 1e-4;
  if (moving && !state.pointer) { state.yaw += state.vel[0]; state.pitch = clampPitch(state.pitch + state.vel[1]); state.vel = state.vel.map(v => v * .9); }
  const animating = state.anim.reveal < 1 || (state.step === 3 && state.job?.state === 'running') || state.layers
    || (state.step === 4 && ['cost', 'softening'].includes(state.view))
    || (performance.now() - (state.anim.deformStart || 0) < 1400) || state.demo.on;
  if (!(state.dirty || moving || animating)) return;
  state.dirty = false;
  const M = activeModel(), cam = camera(size.w, size.h), {dpr} = size, t = now / 1000;
  if (state.anim.reveal < 1) state.anim.reveal = Math.min(1, (now - state.anim.revealStart) / 1700);
  gl.viewport(0, 0, size.w * dpr, size.h * dpr); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.disable(gl.DEPTH_TEST);
  gl.useProgram(FLOOR.p); gl.uniformMatrix4fv(FLOOR.u.uView, false, cam.view); gl.uniformMatrix4fv(FLOOR.u.uProj, false, cam.proj);
  gl.uniform1f(FLOOR.u.uR, Math.max(150, (M?.size || 100) * 2.2)); gl.uniform3fv(FLOOR.u.uGrid, THEMES[prefs.theme].grid);
  gl.uniform4f(FLOOR.u.uFoot, M ? M.center[0] : 0, M ? M.center[1] : 0, M ? Math.max(8, (M.hi[0] - M.lo[0]) * .62) : 1, M ? Math.max(8, (M.hi[1] - M.lo[1]) * .62) : 1);
  gl.bindVertexArray(floorVao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  if (!M) return drawOverlay(cam, now);
  const axis = axisVec(), hmin = dot(M.lo, axis), hmax = dot(M.hi, axis);
  const D = state.demo.on ? state.demo : {};
  const solving = !D.on && state.step === 3 && state.job?.state === 'running', stage = solving ? state.job.current : null;
  let revealOn = state.anim.reveal < 1, reveal = hmin + (hmax - hmin + 2) * easeOut(state.anim.reveal);
  if (solving && (['read', 'cad', 'cost'].includes(stage) || /^v\d/.test(stage || ''))) { revealOn = true; reveal = hmin + (hmax - hmin + 2) * ((t * .45) % 1.15); }
  const ds = dispScale();
  gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
  gl.useProgram(FILL.p); const u = FILL.u;
  gl.uniformMatrix4fv(u.uView, false, cam.view); gl.uniformMatrix4fv(u.uProj, false, cam.proj); gl.uniform1f(u.uDisp, ds);
  const look = viewLook();
  gl.uniform1i(u.uMode, look.mode); gl.uniform2f(u.uRange, look.range[0], look.range[1]); gl.uniform3fv(u.uFlagColor, look.flag || [1, .42, .42]);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, rampTex[look.ramp || 'heat']); gl.uniform1i(u.uRamp, 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, (D.on ? D.marks : state.step <= 3) && M.faceTex ? M.faceTex : emptyFaces); gl.uniform1i(u.uFaces, 1);
  gl.uniform1i(u.uFaceW, M.faceW || 1); gl.uniform1f(u.uHover, state.step === 2 && state.hover?.face != null ? state.hover.face : -9);
  gl.uniform3fv(u.uAxis, axis); gl.uniform1f(u.uReveal, reveal); gl.uniform1f(u.uRevealOn, revealOn ? 1 : 0); gl.uniform1f(u.uTime, t);
  const rv = !D.on && state.step === 4 ? state.view : null;
  gl.uniform1f(u.uLayers, (D.on ? D.layers : state.layers) || stage === 'layer' || rv === 'cost' ? 1 : 0);
  gl.uniform1f(u.uHeat, D.on ? (D.heat || 0) : stage === 'heat' || stage === 'softening' || (rv === 'softening' && state.result?.checks?.softening?.status !== 'pass') ? 1 : 0);
  gl.uniform1f(u.uHiOn, D.on && D.hiLayer != null ? 1 : 0); gl.uniform1f(u.uHiLayer, D.hiLayer ?? 0); gl.uniform1f(u.uDiscard, D.on && D.hole ? 1 : 0); gl.uniform1i(u.uContours, prefs.contours ? 1 : 0); gl.uniform1i(u.uGhost, 0);
  gl.bindVertexArray(M.fillVao); gl.drawArrays(gl.TRIANGLES, 0, M.T * 3);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  if (ds) {   // the undeformed part as a glassy ghost, visible only where the deformed part is not
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); gl.depthFunc(gl.LESS);
    gl.uniform1f(u.uDisp, 0); gl.uniform1i(u.uGhost, 1); gl.drawArrays(gl.TRIANGLES, 0, M.T * 3);
    gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.BLEND);
  }
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
  gl.useProgram(LINE.p); const L = LINE.u;
  gl.uniformMatrix4fv(L.uView, false, cam.view); gl.uniformMatrix4fv(L.uProj, false, cam.proj); gl.uniform1f(L.uDisp, ds);
  gl.uniform3fv(L.uAxis, axis); gl.uniform1f(L.uReveal, reveal); gl.uniform1f(L.uRevealOn, revealOn ? 1 : 0);
  const scan = (solving && ['watertight', 'mesh', 'fields'].includes(stage)) || !!D.scan;
  gl.uniform1f(L.uScanOn, scan ? 1 : 0); gl.uniform1f(L.uScan, hmin + (hmax - hmin) * ((t * .5) % 1));
  gl.bindVertexArray(M.lineVao);
  if ((D.on ? D.wire : state.wire) || scan) { gl.uniform4f(L.uColor, .1, .22, .42, look.mode === 1 ? .16 : .22); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.allIdx); gl.drawElements(gl.LINES, M.edges.length, gl.UNSIGNED_INT, 0); }
  const camKey = cam.eye.map(v => v.toFixed(2)).join() + M.T + ds;
  if (camKey !== lastCamKey) { updateSilhouette(M, cam); lastCamKey = camKey; }
  gl.uniform4f(L.uColor, ...THEMES[prefs.theme].ink); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.outIdx); gl.drawElements(gl.LINES, M.outCount, gl.UNSIGNED_INT, 0);
  gl.depthMask(true); gl.bindVertexArray(null);
  drawOverlay(cam, now);
}
const easeOut = x => 1 - (1 - x) ** 3;
const clampPitch = p => Math.max(-.2, Math.min(1.45, p));
function draft() { state.anim.reveal = 0; state.anim.revealStart = performance.now(); state.dirty = true; }
function frameModel(M) {
  state.target = [...M.center]; state.target[2] = M.center[2] * .9;
  state.dist = Math.max(110, M.size * 3.5); state.dirty = true;
}

/* ── overlay: marks, dimensions, annotations, solve effects ──────────── */
function drawOverlay(cam, now) {
  const {w, h, dpr} = size, ctx = el.overlay.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, w, h);
  state.hits = [];
  const M = activeModel(); if (!M) return;
  const P = p => project(cam, p);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  const t = now / 1000, stage = state.step === 3 && state.job?.state === 'running' ? state.job.current : null;
  if (state.demo.on) return drawDemo(ctx, P, cam, now);
  if (prefs.labels && M === state.model && state.step <= 3 && state.anim.reveal >= 1) drawMarks(ctx, P, t, stage);
  if (M === state.model && state.step === 2 && state.info?.dims && (prefs.labels || state.parametric)) drawDims(ctx, P);
  if (stage === 'walls' || stage === 'leak') drawRays(ctx, P, t);
  if (stage === 'bedfit' || (state.step === 4 && state.view === 'bedfit')) drawBed(ctx, P);
  if (state.step === 4) drawResultMarks(ctx, P);
  if (state.hover?.point) {
    const p = P(state.hover.point);
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(p.x, p.y, 7, 0, 7); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(p.x - 12, p.y); ctx.lineTo(p.x - 4, p.y); ctx.moveTo(p.x + 4, p.y); ctx.lineTo(p.x + 12, p.y);
    ctx.moveTo(p.x, p.y - 12); ctx.lineTo(p.x, p.y - 4); ctx.moveTo(p.x, p.y + 4); ctx.lineTo(p.x, p.y + 12); ctx.stroke();
  }
}
function label(ctx, x, y, text, color = '#eaf4ff', align = 'left', boxed = true) {
  ctx.font = '13px "Architects Daughter", cursive'; ctx.textBaseline = 'middle';
  const tw = ctx.measureText(text).width, bx = align === 'right' ? x - tw - 12 : align === 'center' ? x - tw / 2 - 6 : x;
  if (boxed) {
    ctx.fillStyle = THEMES[prefs.theme].label; ctx.strokeStyle = color; ctx.globalAlpha = 1; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(bx, y - 11, tw + 16, 22, 7); ctx.fill(); ctx.globalAlpha = .55; ctx.stroke(); ctx.globalAlpha = 1;
  }
  ctx.fillStyle = color; ctx.textAlign = 'left'; ctx.fillText(text, bx + 8, y + 1);
  return {x: bx, y: y - 11, w: tw + 16, h: 22};
}
function markGeometry(m) {
  const M = state.model; if (!M) return null;
  const faces = markFaces(m); let A = 0; const c = [0, 0, 0], nrm = [0, 0, 0];
  for (let tr = 0; tr < M.T; tr++) if (faces.has(M.faceOf[tr])) {
    const a = M.area[tr]; A += a; for (let k = 0; k < 3; k++) { c[k] += M.cen[tr * 3 + k] * a; nrm[k] += M.tn[tr * 3 + k] * a; }
  }
  return A ? {center: mulv(c, 1 / A), normal: norm(nrm), area: A, faces} : null;
}
function drawMarks(ctx, P, t, stage, bare = false) {
  const tag = bare ? () => {} : label;
  const S = state.model.size;
  state.marks.forEach((m, i) => {
    const g = markGeometry(m); if (!g) return;
    const color = KIND[m.kind].color, c = P(g.center);
    if (m.kind === 'load') {
      const dir = m.dir === 'normal' ? mulv(g.normal, -1) : norm(m.dir), L = S * .28;
      const pulse = stage === 'load' || stage === 'layer' ? (Math.sin(t * 6) * .5 + .5) * .15 : 0;
      for (const off of [[0, 0, 0], ...spread(g, dir)]) {
        const tip = add(g.center, add(off, mulv(dir, -L * pulse))), tail = sub(tip, mulv(dir, L));
        arrow(ctx, P(tail), P(tip), color);
      }
      const tail = P(sub(g.center, mulv(dir, L * 1.15)));
      tag(ctx, tail.x + 8, tail.y - 14, `${fmt(m.force_n, 3)} N · ${m.label}`, color);
    } else if (m.kind === 'fixed') {
      const n = g.normal, base = P(add(g.center, mulv(n, S * .02))), out = P(add(g.center, mulv(n, S * .12)));
      const ang = Math.atan2(out.y - base.y, out.x - base.x) + Math.PI / 2;
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath();
      ctx.moveTo(out.x - Math.cos(ang) * 16, out.y - Math.sin(ang) * 16); ctx.lineTo(out.x + Math.cos(ang) * 16, out.y + Math.sin(ang) * 16);
      for (let k = -2; k <= 2; k++) { const x = out.x + Math.cos(ang) * k * 7, y = out.y + Math.sin(ang) * k * 7; ctx.moveTo(x, y); ctx.lineTo(x + (out.x - base.x) * .35 + Math.cos(ang) * 5, y + (out.y - base.y) * .35 + Math.sin(ang) * 5); }
      ctx.stroke(); tag(ctx, out.x + 14, out.y + 14, `fixed · ${m.label}`, color);
    } else {
      ctx.strokeStyle = color; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(c.x, c.y, 9, 0, 7); ctx.moveTo(c.x - 13, c.y); ctx.lineTo(c.x + 13, c.y); ctx.moveTo(c.x, c.y - 13); ctx.lineTo(c.x, c.y + 13); ctx.stroke();
      tag(ctx, c.x + 16, c.y - 14, `bolt · ${m.label}`, color);
    }
    if (i === state.active && state.step === 2) { ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.setLineDash([3, 4]); ctx.beginPath(); ctx.arc(c.x, c.y, 22, 0, 7); ctx.stroke(); ctx.setLineDash([]); }
  });
}
function spread(g, dir) {
  const s = Math.sqrt(g.area) * .35, a = norm(cross(dir, Math.abs(dir[2]) > .9 ? [1, 0, 0] : [0, 0, 1])), b = norm(cross(dir, a));
  return [mulv(a, s), mulv(a, -s), mulv(b, s), mulv(b, -s)];
}
function arrow(ctx, a, b, color) {
  const ang = Math.atan2(b.y - a.y, b.x - a.x);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 1.6;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x - Math.cos(ang) * 7, b.y - Math.sin(ang) * 7); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(b.x, b.y); ctx.lineTo(b.x - Math.cos(ang - .4) * 10, b.y - Math.sin(ang - .4) * 10); ctx.lineTo(b.x - Math.cos(ang + .4) * 10, b.y - Math.sin(ang + .4) * 10); ctx.closePath(); ctx.fill();
}
function drawDims(ctx, P) {
  const vals = state.paramValues || {};
  for (const q of state.info.params || []) {
    const d = state.info.dims[q.key]; if (!d) continue;
    const a = P(d[0]), b = P(d[1]), picked = state.sweepParam === q.key, color = picked ? '#7fd3ff' : state.parametric ? '#eaf4ff' : 'rgba(234,244,255,.55)';
    const ang = Math.atan2(b.y - a.y, b.x - a.x), nx = -Math.sin(ang) * 6, ny = Math.cos(ang) * 6;
    ctx.strokeStyle = color; ctx.lineWidth = picked ? 1.8 : 1.1; ctx.beginPath();
    ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y);
    ctx.moveTo(a.x - nx, a.y - ny); ctx.lineTo(a.x + nx, a.y + ny); ctx.moveTo(b.x - nx, b.y - ny); ctx.lineTo(b.x + nx, b.y + ny); ctx.stroke();
    for (const [p, s] of [[a, 1], [b, -1]]) { ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x + Math.cos(ang - .35) * 8 * s, p.y + Math.sin(ang - .35) * 8 * s); ctx.lineTo(p.x + Math.cos(ang + .35) * 8 * s, p.y + Math.sin(ang + .35) * 8 * s); ctx.closePath(); ctx.fillStyle = color; ctx.fill(); }
    const r = label(ctx, (a.x + b.x) / 2 + 10, (a.y + b.y) / 2 - 12, `${q.label.toLowerCase()} ${fx(vals[q.key] ?? q.default, 1)}`, color);
    if (state.parametric) state.hits.push({...r, param: q.key});
  }
}
function drawRays(ctx, P, t) {
  const M = state.model, n = 70, step = Math.max(1, Math.floor(M.n / n));
  ctx.lineWidth = 1;
  for (let i = 0, k = 0; i < M.n && k < n; i += step, k++) {
    const p = [M.pos[i * 3], M.pos[i * 3 + 1], M.pos[i * 3 + 2]], d = [-M.vn[i * 3], -M.vn[i * 3 + 1], -M.vn[i * 3 + 2]];
    const ph = ((t * .9 + k * .137) % 1), L = M.size * .05;
    const a = P(p), b = P(add(p, mulv(d, L * ph)));
    ctx.strokeStyle = `rgba(127,211,255,${.9 - ph * .7})`; ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    ctx.fillStyle = '#7fd3ff'; ctx.beginPath(); ctx.arc(a.x, a.y, 1.5, 0, 7); ctx.fill();
  }
}
function drawBed(ctx, P) {
  const pr = printerOf(displaySetup()), [bx, by] = pr.bed, c = state.model.center;
  const pts = [[-bx / 2, -by / 2], [bx / 2, -by / 2], [bx / 2, by / 2], [-bx / 2, by / 2]].map(([x, y]) => P([c[0] + x, c[1] + y, 0]));
  ctx.strokeStyle = 'rgba(127,211,255,.85)'; ctx.setLineDash([6, 5]); ctx.lineWidth = 1.2; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
  const near = pts.reduce((a, b) => b.y > a.y ? b : a);
  label(ctx, near.x + 8, near.y + 14, `${pr.name} bed ${bx} × ${by} mm`, '#7fd3ff');
}
function drawResultMarks(ctx, P) {
  const v = state.view, r = state.result?.checks?.[v];
  if (v === 'watertight' && r?.edges) {
    const e = b64(r.edges, Uint32Array), M = state.model; ctx.strokeStyle = '#ff6b6b'; ctx.lineWidth = 2.5; ctx.beginPath();
    for (let i = 0; i < Math.min(e.length, 6000); i += 2) { const a = P([M.pos[e[i] * 3], M.pos[e[i] * 3 + 1], M.pos[e[i] * 3 + 2]]), b = P([M.pos[e[i + 1] * 3], M.pos[e[i + 1] * 3 + 1], M.pos[e[i + 1] * 3 + 2]]); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
  }
  const f = fieldFor(v);
  if (f && state.fieldsModel && activeModel() === state.fieldsModel) {
    const M = state.fieldsModel, vals = M.values; if (!vals) return;
    let mi = 0; for (let i = 1; i < vals.length; i++) if (Math.abs(vals[i]) > Math.abs(vals[mi])) mi = i;
    const s = dispScale(), dv = M.disp, p = [0, 1, 2].map(k => M.pos[mi * 3 + k] + (dv ? dv[mi * 3 + k] * s : 0)), q = P(p);
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(q.x, q.y, 4, 0, 7); ctx.fill();
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(q.x, q.y); ctx.lineTo(q.x + 34, q.y - 30); ctx.stroke();
    label(ctx, q.x + 36, q.y - 30, `surface peak ${fmt(vals[mi], 3)} ${f.unit}`, '#fff');
  }
}

/* ── picking ──────────────────────────────────────────────────────────── */
function pick(px, py) {
  const M = activeModel(); if (!M) return null;
  const cam = camera(size.w, size.h), o = cam.eye, d = ray(cam, px, py), s = dispScale(), P = M.pos, D = M.disp, T = M.tris;
  let best = null;
  const at = (v, k) => P[v * 3 + k] + (D && s ? D[v * 3 + k] * s : 0);
  for (let t = 0; t < M.T; t++) {
    const a = T[t * 3], b = T[t * 3 + 1], c = T[t * 3 + 2];
    const v0 = [at(a, 0), at(a, 1), at(a, 2)], e1 = sub([at(b, 0), at(b, 1), at(b, 2)], v0), e2 = sub([at(c, 0), at(c, 1), at(c, 2)], v0);
    const p = cross(d, e2), det = dot(e1, p); if (Math.abs(det) < 1e-12) continue;
    const inv = 1 / det, tv = sub(o, v0), u = dot(tv, p) * inv; if (u < 0 || u > 1) continue;
    const q = cross(tv, e1), v = dot(d, q) * inv; if (v < 0 || u + v > 1) continue;
    const dist = dot(e2, q) * inv; if (dist > 0 && (!best || dist < best.dist)) best = {dist, t, u, v};
  }
  if (!best) return null;
  const ids = [T[best.t * 3], T[best.t * 3 + 1], T[best.t * 3 + 2]], w = [1 - best.u - best.v, best.u, best.v];
  const point = add(o, mulv(d, best.dist)), rest = [0, 1, 2].map(k => ids.reduce((acc, id, j) => acc + P[id * 3 + k] * w[j], 0));
  const value = M.values ? ids.reduce((acc, id, j) => acc + M.values[id] * w[j], 0) : null;
  return {tri: best.t, face: M.faceOf ? M.faceOf[best.t] : null, point, rest, ids, w, value};
}

/* ── marks ────────────────────────────────────────────────────────────── */
const insideBox = (f, b) => f[0] >= b[0] && f[1] >= b[1] && f[2] >= b[2] && f[3] <= b[3] && f[4] <= b[4] && f[5] <= b[5];
function markFaces(m) {
  if (m.faceSet) return m.faceSet;
  if (!m._faces) { m._faces = new Set(); state.mesh.faces.forEach((f, i) => { if (insideBox(f.bbox, m.bbox)) m._faces.add(i); }); }
  return m._faces;
}
function syncFaceTex() {
  if (!state.model) return;
  const st = Array.from({length: state.mesh.faces.length}, () => ({kind: 0, active: false}));
  state.marks.forEach((m, i) => markFaces(m).forEach(f => { st[f] = {kind: KIND[m.kind].code, active: i === state.active}; }));
  setFaceStates(state.model, st);
}
function toggleFace(face) {
  if (face == null || state.tool == null) return;
  const owner = state.marks.findIndex(m => markFaces(m).has(face));
  if (owner >= 0) {   // clicking a marked face clears it
    const m = state.marks[owner]; m.faceSet = new Set(markFaces(m)); m.faceSet.delete(face);
    if (!m.faceSet.size) state.marks.splice(owner, 1);
    state.active = -1; syncFaceTex(); renderStep(); return;
  }
  if (state.tool === 'erase') return;
  let m = state.marks[state.active];
  if (!m || m.kind !== state.tool) {
    m = {kind: state.tool, label: state.tool === 'load' ? 'Push' : state.tool === 'bolt' ? 'Screw hole' : 'Held here', faceSet: new Set(), force_n: 10, dir: 'normal'};
    state.marks.push(m); state.active = state.marks.length - 1;
  }
  m.faceSet = new Set(markFaces(m)); m.faceSet.add(face);
  syncFaceTex(); renderStep();
}
function marksForServer() {
  const out = [], faces = state.mesh.faces, pad = .35;
  for (const m of state.marks) {
    const g = markGeometry(m); if (!g) continue;
    const base = {kind: m.kind, label: m.label};
    const dir = m.kind === 'load' ? (m.dir === 'normal' ? mulv(g.normal, -1) : m.dir) : undefined;
    if (!m.faceSet) { out.push({...base, bbox: m.bbox, force_n: m.force_n, dir}); continue; }
    const ids = [...m.faceSet], total = ids.reduce((s, i) => s + faces[i].area, 0) || 1;
    for (const i of ids) {   // one region per picked face so a box never swallows its neighbours
      const b = faces[i].bbox;
      out.push({...base, bbox: [b[0] - pad, b[1] - pad, b[2] - pad, b[3] + pad, b[4] + pad, b[5] + pad],
        force_n: m.kind === 'load' ? m.force_n * faces[i].area / total : undefined, dir});
    }
  }
  return out;
}

/* ── loading parts ───────────────────────────────────────────────────── */
function decodeMesh(m) {
  const I = m.index_type === 'uint32' ? Uint32Array : Uint16Array, F = m.face_index_type === 'uint32' ? Uint32Array : Uint16Array;
  return {...m, pos: b64(m.positions, Float32Array), tris: Uint32Array.from(b64(m.triangles, I)), faceOf: Uint32Array.from(b64(m.face_of, F))};
}
async function selectPart(pid, values) {
  hint('Drafting the part…');
  const q = values ? `&params=${encodeURIComponent(JSON.stringify(values))}` : '';
  const {info, mesh, ranked} = await api(`/api/fc/part?id=${encodeURIComponent(pid)}${q}`);
  const fresh = pid !== state.partId;
  state.partId = pid; state.info = {...info, dims: mesh.dims || info.dims, marks: mesh.marks || info.marks, ranked};
  state.mesh = decodeMesh(mesh);
  freeModel(state.model); state.model = makeModel(state.mesh.pos, state.mesh.tris, state.mesh.faceOf, state.mesh.faces.length);
  if (fresh) {
    const keep = state.setup ? Object.fromEntries(['printer', 'bed', ...Object.keys(state.catalog.slicer_defaults)].filter(k => k in state.setup).map(k => [k, state.setup[k]])) : {};
    state.setup = {printer: state.catalog.default_printer, ...state.catalog.slicer_defaults, ...keep, ...info.defaults};
    state.marks = (state.info.marks || []).map(m => ({...m, dir: m.dir || [0, 0, -1]})); state.active = -1;
    state.paramValues = Object.fromEntries((info.params || []).map(p => [p.key, p.default]));
    state.sweepParam = null; state.result = null; state.fields = null; state.sweep = null; state.view = null;
    freeModel(state.fieldsModel); state.fieldsModel = null; state.framedFields = false;
    state.yaw = info.defaults?.yaw ?? -2.25; state.pitch = .42; frameModel(state.model);
    loadExisting(pid);
  } else {
    state.marks = state.marks.map((m, i) => m.faceSet ? m : {...m, bbox: (state.info.marks[i] || m).bbox, _faces: null});
  }
  syncFaceTex(); draft(); updateTitle(); hint('');
}
async function loadExisting(pid) {
  try { state.result = await api(`/api/fc/result?id=${encodeURIComponent(pid)}`); } catch { state.result = null; }
  try { state.sweep = await api(`/api/fc/result?id=${encodeURIComponent(pid)}&sweep=1`); } catch { state.sweep = null; }
  if (solverOf(state.result)?.fields) await loadFields(pid);
  renderRail(); if (state.step === 1) renderPartInfo();
}
async function loadFields(pid) {
  try {
    const f = await api(`/api/fc/fields?id=${encodeURIComponent(pid)}${state.result?.engine ? `&engine=${state.result.engine}` : ''}`);
    state.fields = f; freeModel(state.fieldsModel);
    const I = f.index_type === 'uint32' ? Uint32Array : Uint16Array;
    state.fieldsModel = makeModel(b64(f.positions, Float32Array), Uint32Array.from(b64(f.triangles, I)), null, 0);
  } catch { state.fields = null; state.fieldsModel = null; }
}
async function upload(file) {
  if (state.uploading) return;
  state.uploading = true; state.uploadError = null; renderStep(); hint(`Reading ${file.name}…`);
  try {
    const r = await fetch(`/api/fc/upload?name=${encodeURIComponent(file.name)}`, {method: 'POST', body: file});
    const body = await r.json(); if (!r.ok) throw new Error(body.error || 'Upload failed');
    state.catalog.uploads = [body, ...state.catalog.uploads.filter(u => u.id !== body.id)];
    await selectPart(body.id);
  } catch (e) { state.uploadError = e.message; hint(''); }
  state.uploading = false; renderStep();
}

/* ── steps ────────────────────────────────────────────────────────────── */
function go(step) {
  if (step > 1 && !state.partId) return;
  state.step = step; state.hover = null; el.probe.hidden = true;
  if (step === 4) { if (!state.view) state.view = defaultView(); applyView(); }
  else if (state.model) { setValues(state.model, null); if (step !== 3) setFlags(state.model, null); }
  if (step === 1 || step === 2) syncFaceTex();
  renderRail(); renderStep(); updateTitle();
  for (const p of [el.left, el.right]) { p.classList.add('enter'); setTimeout(() => p.classList.remove('enter'), 450); }
  lastCamKey = '';
}
function renderRail() {
  for (const b of el.rail.querySelectorAll('button')) {
    const s = +b.dataset.step;
    if (s === state.step) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    b.disabled = (s > 1 && !state.partId) || (s === 3 && !state.job) || (s === 4 && !state.result && !state.sweep);
    b.classList.toggle('done', s < state.step);
  }
}
function renderStep() {
  ({1: stepPart, 2: stepSetup, 3: stepSolve, 4: stepResults})[state.step]();
  document.querySelectorAll('details[data-key]').forEach(d => d.ontoggle = () => { prefs.open[d.dataset.key] = d.open; savePrefs(); });
  el.dock.style.display = state.partId ? '' : 'none';
  el.scaleWrap.hidden = !(state.step === 4 && fieldFor(state.view)?.deform);
  el.scaleValue.textContent = `×${dispScale(true)}`;
  state.dirty = true; lastCamKey = '';
}
function updateTitle() {
  const s = displaySetup();
  el.tbPart.textContent = state.info?.name || '—'; el.tbMat.textContent = s?.material || '—';
  el.tbAxis.textContent = s ? `${s.axis.toUpperCase()} up` : '—'; el.tbTemp.textContent = s ? `${s.temperature_c} °C` : '—';
  el.tbSheet.textContent = `${state.step} / 4`; el.tbDate.textContent = s && state.catalog ? printerOf(s).name : '—';
}

// STEP 1 ────────────────────────────────────────────────────────────────
function partTags(p) {
  return ({finger: ['STEP', '5 N grip', '40 °C'], cup: ['watertight', '85 °C', 'handle'], dash: ['80 °C', 'overhang', 'car'], hook: ['bolts', '3 kg', 'layers']})[p.id] || [p.format || 'upload'];
}
function stepPart() {
  const c = state.catalog, parts = c.parts.map((p, i) => `
    <button class="card" data-part="${p.id}" aria-pressed="${p.id === state.partId}"><span class="num">${String(i + 1).padStart(2, '0')}</span>
      <b>${esc(p.name)}</b><span>${esc(p.blurb)}</span><span class="tags">${partTags(p).map(t => `<i class="tag">${t}</i>`).join('')}</span></button>`).join('');
  const ups = c.uploads.slice(0, 4).map(u => `
    <button class="card" data-part="${u.id}" aria-pressed="${u.id === state.partId}"><span class="num">UP</span><b>${esc(u.name)}</b>
      <span>${esc(u.file || '')}</span><span class="tags"><i class="tag">${esc(u.format)}</i>${u.params?.length ? '<i class="tag">parametric</i>' : ''}</span></button>`).join('');
  el.left.innerHTML = `
    <p class="kicker">Step 01 · the part</p>
    <h1 class="title">What are we <em>printing?</em></h1>
    <div class="cards">${parts}</div>
    <button class="drop" id="drop" type="button" ${state.uploading ? 'disabled' : ''}>${icon('upload', 'big')}<b>${state.uploading ? 'Reading the file…' : 'Upload your own part'}</b>
      <small>STEP, STL, 3MF, OBJ or GLB${state.openscad ? ', or OpenSCAD source' : ''}. Click or drop anywhere.</small></button>
    ${state.uploadError ? `<p class="errorbox">${esc(state.uploadError)}</p>` : ''}
    ${ups ? sect('uploads', 'Your uploads', `${Math.min(c.uploads.length, 4)} recent`, `<div class="cards">${ups}</div>`, false) : ''}
    <div class="section">
      <label class="check-row"><input type="checkbox" id="paramToggle" ${state.parametric ? 'checked' : ''}>
        <span><b>Parametric study</b><small>Pick a dimension on the drawing and compare grams, cost and strength across its values.</small></span></label>
    </div>
    <button class="primary" id="next1" ${state.partId ? '' : 'disabled'}><span>Set it up</span>${icon('right')}</button>`;
  el.left.querySelectorAll('[data-part]').forEach(b => b.onclick = () => selectPart(b.dataset.part).then(renderStep));
  $('drop').onclick = () => el.fileInput.click();
  $('paramToggle').onchange = e => { state.parametric = e.target.checked; };
  $('next1').onclick = () => go(2);
  renderPartInfo();
  hint('');
}
function renderPartInfo() {
  if (state.step !== 1) return;
  if (!state.info) { el.right.innerHTML = ''; return; }
  const m = state.mesh, b = m.bbox, dims = [b[3] - b[0], b[4] - b[1], b[5] - b[2]], r = state.result;
  el.right.innerHTML = `
    <p class="kicker">${esc(state.info.format || state.info.source)}</p>
    <h2 class="title">${esc(state.info.name)}</h2>
    <p class="lede">${esc(state.info.story || 'Your uploaded part. Default marks hold the bed-side face and push the top; edit them in setup.')}</p>
    <dl class="stats">
      <dt>size</dt><dd>${dims.map(v => fx(v, 1)).join(' × ')} mm</dd>
      <dt>volume</dt><dd>${fmt((m.volume_mm3 || 0) / 1000, 3)} cm³</dd>
      <dt>faces</dt><dd>${m.faces.length} ${m.kind === 'step' ? 'CAD faces' : 'surface patches'}</dd>
      <dt>triangles</dt><dd>${m.triangle_count.toLocaleString()}</dd>
      ${state.info.params?.length ? `<dt>parameters</dt><dd>${state.info.params.map(p => p.label.toLowerCase()).join(', ')}</dd>` : ''}
    </dl>
    ${r || state.sweep ? `<div class="section"><h3>Last run <small>${new Date((r || state.sweep).completed_utc).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}</small></h3>
      <button class="secondary" id="openLast">Open its results ${icon('right')}</button></div>` : ''}`;
  $('openLast')?.addEventListener('click', () => go(4));
}

// STEP 2 ────────────────────────────────────────────────────────────────
function stepSetup() {
  const s = state.setup, mats = state.catalog.materials, hdt = mats[s.material].hdt_c;
  const marks = state.marks.map((m, i) => {
    const g = markGeometry(m), count = g ? g.faces.size : 0;
    return `<li class="mark ${i === state.active ? 'active' : ''}" data-i="${i}" style="--k:${KIND[m.kind].color}"><span class="mk">${icon(KIND_ICON[m.kind])}</span>
      <input type="text" value="${esc(m.label)}" data-label="${i}" aria-label="Mark name"><button class="x" data-del="${i}" aria-label="Remove mark">${icon('x')}</button>
      <span class="faces">${KIND[m.kind].label} · ${count} face${count === 1 ? '' : 's'}${g ? ` · ${fmt(g.area, 3)} mm²` : ' · selects nothing'}</span>
      ${m.kind === 'load' ? `<div class="load-ctl"><input class="num-in" type="number" min="0.1" max="5000" step="0.1" value="${+m.force_n.toFixed(2)}" data-force="${i}" aria-label="Force in newtons">
        <div class="seg icons">${DIRS.map(([ic, d, name]) => `<button data-dir="${i}" data-v='${JSON.stringify(d)}' aria-pressed="${JSON.stringify(m.dir) === JSON.stringify(d)}" title="${name}" aria-label="${name}">${icon(ic)}</button>`).join('')}</div>
        <span class="dir-name">N · ${esc((DIRS.find(([, d]) => JSON.stringify(d) === JSON.stringify(m.dir)) || [, , 'custom direction'])[2])}</span></div>` : ''}
    </li>`;
  }).join('');
  el.left.innerHTML = `
    <p class="kicker">Step 02 · setup</p>
    <h1 class="title">How is it <em>held and used?</em></h1>
    ${sect('marks', 'Supports & loads', `${state.marks.length} marked`, `
      <div class="tools">${Object.entries(KIND).map(([k, v]) => `<button data-tool="${k}" aria-pressed="${state.tool === k}" title="${v.help}" style="--k:${v.color}">${icon(KIND_ICON[k])}${v.label}</button>`).join('')}
        <button data-tool="erase" aria-pressed="${state.tool === 'erase'}" title="Click a marked face to clear it" style="--k:#c3d8f2">${icon('erase')}Erase</button></div>
      <ul class="marks">${marks || '<li class="muted small">No marks yet. Choose a tool and click faces on the part.</li>'}</ul>`, true, true)}
    ${sect('print', 'Material & use', `${s.material} · ${s.axis.toUpperCase()} up · ${s.temperature_c} °C`, `
      <div class="seg">${Object.entries(mats).map(([k, m]) => `<button data-mat="${k}" aria-pressed="${s.material === k}">${k}<small>${m.hdt_c} °C · $${m.price_kg}</small></button>`).join('')}</div>
      <p class="small muted" style="margin:8px 0 0">${esc(mats[s.material].note)}</p>
      <div class="field-row"><span>Build direction</span><output>${s.axis.toUpperCase()} up</output></div>
      <div class="seg">${['z', 'y', 'x'].map(a => `<button data-axis="${a}" aria-pressed="${s.axis === a}">${a.toUpperCase()} up</button>`).join('')}</div>
      <div class="field-row"><span>Service temperature</span><output id="tempOut">${s.temperature_c} °C</output></div>
      <input type="range" id="temp" min="15" max="130" step="1" value="${s.temperature_c}" aria-label="Service temperature">`)}
    ${printerSection()}
    ${state.parametric ? paramSection() : ''}`;
  el.left.querySelectorAll('[data-tool]').forEach(b => b.onclick = () => { state.tool = state.tool === b.dataset.tool ? null : b.dataset.tool; renderStep(); });
  el.left.querySelectorAll('[data-del]').forEach(b => b.onclick = e => { e.stopPropagation(); state.marks.splice(+b.dataset.del, 1); state.active = -1; syncFaceTex(); renderStep(); });
  el.left.querySelectorAll('[data-label]').forEach(i => i.oninput = () => { state.marks[+i.dataset.label].label = i.value; state.dirty = true; });
  el.left.querySelectorAll('[data-force]').forEach(i => i.onchange = () => { state.marks[+i.dataset.force].force_n = Math.max(.1, +i.value || 1); state.dirty = true; });
  el.left.querySelectorAll('[data-dir]').forEach(b => b.onclick = () => { state.marks[+b.dataset.dir].dir = JSON.parse(b.dataset.v); renderStep(); });
  el.left.querySelectorAll('.mark').forEach(li => li.onclick = e => { if (e.target.closest('input,button')) return; state.active = +li.dataset.i; syncFaceTex(); renderStep(); });
  el.left.querySelectorAll('[data-mat]').forEach(b => b.onclick = () => { s.material = b.dataset.mat; updateTitle(); renderStep(); });
  el.left.querySelectorAll('[data-axis]').forEach(b => b.onclick = () => { s.axis = b.dataset.axis; state.layers = true; el.layersBtn.setAttribute('aria-pressed', 'true'); updateTitle(); renderStep(); });
  $('temp').oninput = e => { s.temperature_c = +e.target.value; $('tempOut').textContent = `${s.temperature_c} °C`; updateTitle(); renderChecksPanel(); };
  wirePrinter();
  el.left.querySelectorAll('[data-param]').forEach(b => b.onclick = () => pickParam(b.dataset.param));
  el.left.querySelectorAll('[data-sv]').forEach(i => i.onchange = () => { state.sweepValues[+i.dataset.sv] = +i.value; });
  const local = Object.entries(state.catalog.checks).map(([k, c]) => `
    <label class="check-row"><input type="checkbox" data-check="${k}" ${state.checks.has(k) ? 'checked' : ''}><span><b>${esc(c.title)}</b><small>${esc(c.why)}</small></span></label>`).join('');
  const analyses = Object.entries(ANALYSES).map(([k, c]) => `
    <label class="check-row"><input type="checkbox" data-analysis="${k}" ${state.analyses.has(k) ? 'checked' : ''}><span><b>${c.title}</b><small>${c.why}</small></span></label>`).join('');
  el.right.innerHTML = `
    <p class="kicker">Checks to run</p>
    <h2 class="title">What should we <em>check?</em></h2>
    <div id="checkWarn"></div>
    ${sect('local', 'Print checks', `${state.checks.size} of ${Object.keys(state.catalog.checks).length} on · seconds`, local, false, true)}
    ${sect('analyses', 'Simulations', `${state.analyses.size} of 3 on`, `
      ${analyses}
      <p class="small muted solver-scope">Solid approximation with weaker layer bonds. Infill and individual print paths are not meshed.</p>`, true)}
    <button class="primary" id="runBtn"><span>${state.parametric && state.sweepParam ? 'Run the study' : 'Run the checks'}</span>${icon('play', 'fill')}</button>
    <p class="small muted" id="runNote" style="margin:8px 0 0"></p>`;
  el.right.querySelectorAll('[data-check]').forEach(i => i.onchange = () => { i.checked ? state.checks.add(i.dataset.check) : state.checks.delete(i.dataset.check); });
  el.right.querySelectorAll('[data-analysis]').forEach(i => i.onchange = () => { i.checked ? state.analyses.add(i.dataset.analysis) : state.analyses.delete(i.dataset.analysis); renderChecksPanel(); });
  $('runBtn').onclick = runJob;
  renderChecksPanel();
  hint(state.tool ? `${state.tool === 'erase' ? 'Erase' : KIND[state.tool].label}: click faces on the part` : 'Pick a tool, then click faces to mark them');
}
function printerSection() {
  const s = state.setup, pr = printerOf(s), brands = {};
  for (const [k, p] of Object.entries(state.catalog.printers)) (brands[p.brand] ||= []).push([k, p]);
  const sel = LEGACY_PRINTERS[s.printer] || s.printer;
  const segs = (key, list, fmtv) => `<div class="seg">${list.map(v => `<button data-slicer="${key}" data-v="${v}" aria-pressed="${+s[key] === v}">${fmtv(v)}</button>`).join('')}</div>`;
  return sect('printer', 'Printer & slicer', `${pr.name.replace(/^(Bambu Lab|Creality|Prusa) /, '')} · ${s.nozzle_mm} mm · ${s.layer_mm} mm`, `
    <select id="printer" aria-label="Printer">${Object.entries(brands).map(([b, list]) => `<optgroup label="${esc(b)}">${list.map(([k, p]) =>
      `<option value="${k}" ${sel === k ? 'selected' : ''}>${esc(p.name)}${k === 'custom' ? '' : ` · ${p.bed.join(' × ')}`}</option>`).join('')}</optgroup>`).join('')}</select>
    ${sel === 'custom' ? `<div class="field-row"><span>Build volume</span><output>mm</output></div>
      <div class="bed-in">${['X', 'Y', 'Z'].map((a, i) => `<label><span>${a}</span><input class="num-in" type="number" min="30" max="3000" step="1" value="${pr.bed[i]}" data-bed="${i}" aria-label="Bed ${a} in mm"></label>`).join('')}</div>`
      : `<p class="small muted" style="margin:8px 0 0">Build volume ${pr.bed.join(' × ')} mm.</p>`}
    <div class="field-row"><span>Nozzle</span><output>${s.nozzle_mm} mm · lines ${(s.nozzle_mm * 1.125).toFixed(2)} mm</output></div>
    ${segs('nozzle_mm', [.2, .4, .6, .8], v => v)}
    <div class="field-row"><span>Layer height</span><output>${s.layer_mm} mm</output></div>
    ${segs('layer_mm', layerChoices(s.nozzle_mm), v => v)}
    <div class="field-row"><span>Walls (perimeters)</span><output>${s.walls} · ${(s.walls * s.nozzle_mm * 1.125).toFixed(2)} mm</output></div>
    ${segs('walls', [2, 3, 4, 5, 6], v => v)}
    <div class="field-row"><span>Infill</span><output id="infillOut">${s.infill_pct}%</output></div>
    <input type="range" id="infill" min="0" max="100" step="5" value="${s.infill_pct}" aria-label="Infill percent">
    <div class="field-row"><span>Steepest unsupported overhang</span><output>${s.overhang_deg}°</output></div>
    ${segs('overhang_deg', [35, 40, 45, 50, 55, 60], v => `${v}°`)}`, true);
}
function wirePrinter() {
  const s = state.setup;
  $('printer').onchange = e => { s.printer = e.target.value; if (s.printer === 'custom') s.bed = [...printerOf({printer: 'custom'}).bed]; else delete s.bed; updateTitle(); renderStep(); };
  el.left.querySelectorAll('[data-bed]').forEach(i => i.onchange = () => { s.bed[+i.dataset.bed] = Math.max(30, Math.min(3000, +i.value || 200)); updateTitle(); state.dirty = true; });
  el.left.querySelectorAll('[data-slicer]').forEach(b => b.onclick = () => {
    const k = b.dataset.slicer; s[k] = +b.dataset.v;
    if (k === 'nozzle_mm') { const ok = layerChoices(s.nozzle_mm); if (!ok.includes(s.layer_mm)) s.layer_mm = ok.reduce((a, v) => Math.abs(v - s.nozzle_mm / 2) < Math.abs(a - s.nozzle_mm / 2) ? v : a, ok[0]); }
    renderStep();
  });
  const inf = $('infill'); if (inf) inf.oninput = () => { s.infill_pct = +inf.value; $('infillOut').textContent = `${s.infill_pct}%`; };
}
function renderChecksPanel() {
  const warn = $('checkWarn'); if (!warn) return;
  const s = state.setup, hdt = state.catalog.materials[s.material].hdt_c, msgs = [];
  if (s.temperature_c >= hdt) msgs.push(['warn', `${s.material} softens near ${hdt} °C. At ${s.temperature_c} °C the solver’s stiff-material numbers no longer hold.`]);
  if (state.analyses.size && !engineReady()) msgs.push(['warn', 'CalculiX is not installed. Run scripts/install_calculix.py on the server.']);
  if (state.analyses.size && !state.marks.some(m => m.kind !== 'load')) msgs.push(['warn', 'Simulations need at least one fixed face or bolt.']);
  if ((state.analyses.has('load') || state.analyses.has('layer')) && !state.marks.some(m => m.kind === 'load')) msgs.push(['warn', 'The load and layer cases need a load mark.']);
  if (state.runError) msgs.push(['err', state.runError]);
  warn.innerHTML = msgs.map(([kind, m]) => `<p class="notice ${kind}" role="${kind === 'err' ? 'alert' : 'status'}">${icon('alert')}<span>${esc(m)}</span></p>`).join('');
  const note = $('runNote'); if (note) note.textContent = state.analyses.size ? 'Runs locally on this computer.' : 'Geometry checks only: a few seconds.';
  if ($('runBtn')) $('runBtn').disabled = Boolean(state.analyses.size && !engineReady());
}
function paramSection() {
  const ranked = state.info.ranked || [];
  if (!ranked.length) return sect('param', 'Parametric study', '', `<p class="small muted" style="margin:0">This part has no editable dimensions, so the study compares materials instead (in the results). Built-in parts have dimensions you can sweep.</p>`);
  const q = ranked.find(r => r.key === state.sweepParam);
  return sect('param', 'Parametric study', q ? esc(q.label) : 'pick a dimension', `
    <div class="params">${ranked.map((r, i) => `<button class="param" data-param="${r.key}" aria-pressed="${r.key === state.sweepParam}"><b>${esc(r.label)}</b><span class="score">${i === 0 ? 'MOST IMPORTANT' : `rank ${i + 1}`}</span><small>${esc(r.why)} · ${r.lo}–${r.hi} ${r.unit}</small></button>`).join('')}</div>
    ${q ? `<div class="field-row"><span>Values to compare</span><output>${q.unit}</output></div>
      <div class="values">${state.sweepValues.map((v, i) => `<input class="num-in" type="number" step="0.1" value="${v}" data-sv="${i}" aria-label="Sweep value ${i + 1}">`).join('')}</div>` : ''}`);
}
function pickParam(key) {
  const q = (state.info.ranked || []).find(r => r.key === key); if (!q) return;
  state.sweepParam = key;
  const {lo, hi, default: d} = q;
  state.sweepValues = [...new Set([lo, (lo + d) / 2, d, (d + hi) / 2, hi].map(v => +v.toFixed(2)))].slice(0, 5);
  renderStep();
}
async function runJob() {
  const sweep = state.parametric && state.sweepParam;
  const body = {part: state.partId, setup: state.setup, marks: marksForServer(), checks: [...state.checks], analyses: [...state.analyses], engine: state.engine};
  if (sweep) body.sweep = {param: state.sweepParam, values: state.sweepValues};
  try {
    state.runError = null; state.job = await post('/api/fc/run', body); lastStage = null;
    go(3); poll();
  } catch (e) { state.runError = e.message; renderChecksPanel(); }
}

// STEP 3 ────────────────────────────────────────────────────────────────
function stepSolve() {
  const j = state.job; if (!j) return;
  const running = j.state === 'running', cur = j.stages.find(s => s.state === 'running');
  el.left.innerHTML = `
    <p class="kicker">Step 03 · solving</p>
    <h1 class="title">${running ? 'Working through <em>the drawing.</em>' : j.state === 'error' ? 'Stopped <em>partway.</em>' : 'All checks <em>done.</em>'}</h1>
    <p class="big-status">${esc(cur ? cur.label + '…' : j.state === 'complete' ? 'Opening the results…' : '')}</p>
    <ol class="timeline">${j.stages.map(s => `<li class="${s.state}"><b>${esc(s.label)}</b>${s.message ? `<small>${esc(s.message)}</small>` : ''}</li>`).join('')}</ol>
    ${j.state === 'error' ? `<p class="errorbox">${esc(j.message)}</p>` : ''}
    ${!running ? `<button class="primary" id="toResults" ${state.result || state.sweep ? '' : 'disabled'}><span>See the results</span>${icon('right')}</button>` : ''}`;
  $('toResults')?.addEventListener('click', () => go(4));
  el.right.innerHTML = running && j.current ? `<p class="kicker">What you are seeing</p><h2 class="title">${esc(stageStory(j.current))}</h2>
    <p class="lede">${esc(stageExplain(j.current))}</p>` : '';
  hint('');
}
const STORY = {
  read: ['Drafting the geometry', 'The part is drawn layer by layer along the build direction, the way the printer will lay it down.'],
  watertight: ['Walking every edge', 'Each edge must be shared by exactly two faces. Open or tangled edges would show up red.'],
  walls: ['Measuring wall thickness', 'Rays go inward from the surface until they exit the other side: that distance is the wall.'],
  leak: ['Looking for leak paths', 'Liquids need a closed surface and at least three perimeters of wall everywhere.'],
  overhang: ['Finding overhangs', 'Downward faces steeper than 45° from vertical print into thin air and need support.'],
  bedfit: ['Fitting it on the bed', 'The dashed outline is the printer’s build plate at full size.'],
  adhesion: ['Checking the first layer', 'A small first layer or a tall, narrow part can peel or tip over mid-print.'],
  softening: ['Comparing heat limits', 'Near its heat deflection temperature a printed part sags under its own load.'],
  cost: ['Estimating filament and time', 'Three walls and 20% infill, from the solid volume and surface area.'],
  cad: ['Preparing the geometry', 'The local CAD solid is prepared for the solver.'],
  mesh: ['Meshing locally', 'Gmsh fills the solid with quadratic tetrahedra for the finite-element solve.'],
  load: ['Solving the load case', 'Your loads push on the marked faces while fixed faces and bolts hold it.'],
  layer: ['Tension across layers', 'FDM parts split between layers. This solve measures the stress pulling them apart.'],
  heat: ['Solving the heat case', 'The whole part warms from 20 °C to the service temperature with its mounts held.'],
  fields: ['Downloading the fields', 'Stress and motion at every surface node come back for the 3D view.'],
};
const LOCAL_STORY = {cad: ['Preparing the geometry', 'The selected solid and face marks stay on this computer.'],
  mesh: ['Meshing locally', 'Gmsh fills the part with quadratic tetrahedra for CalculiX.'],
  fields: ['Preparing the fields', 'Local stress and motion are mapped to the 3D surface.']};
const stageStory = id => ((state.job?.engine === 'calculix' && LOCAL_STORY[id]) || STORY[id] || ['Sweeping a dimension'])[0];
const stageExplain = id => ((state.job?.engine === 'calculix' && LOCAL_STORY[id]) || STORY[id] || [, 'Each value gets its own geometry and checks.'])[1];
let pollTimer = null, lastStage = null;
async function poll() {
  clearTimeout(pollTimer);
  try {
    const s = await api('/api/fc/status'); state.job = s;
    if (s.current && s.current !== lastStage && s.state === 'running') { lastStage = s.current; onStage(s.current); }
    if (s.state === 'running') { if (state.step === 3) stepSolve(); pollTimer = setTimeout(poll, 700); return; }
    if (s.sweep) { try { state.sweep = await api(`/api/fc/result?id=${encodeURIComponent(state.partId)}&sweep=1`); } catch {} }
    else { try { state.result = await api(`/api/fc/result?id=${encodeURIComponent(state.partId)}`); } catch {} }
    if (solverOf(state.result)?.fields) await loadFields(state.partId);
    if (state.model) setFlags(state.model, null);
    if (s.sweep && state.paramValues) { state.paramValues = Object.fromEntries((state.info.params || []).map(p => [p.key, p.default])); await selectPart(state.partId, state.paramValues); }
    state.view = defaultView(); renderRail();
    if (state.step === 3) stepSolve();
    if (s.state === 'complete' && state.step === 3) setTimeout(() => { if (state.step === 3) go(4); }, 1100);
  } catch { pollTimer = setTimeout(poll, 1500); }
}
function onStage(id) {
  const M = state.model; if (!M) return;
  setFlags(M, null);
  if (id === 'overhang' || id === 'adhesion') {
    const b = axisVec(); let base = Infinity;
    for (let i = 0; i < M.n; i++) base = Math.min(base, M.pos[i * 3] * b[0] + M.pos[i * 3 + 1] * b[1] + M.pos[i * 3 + 2] * b[2]);
    const mask = new Uint8Array(M.T);
    for (let t = 0; t < M.T; t++) {
      const d = -(M.tn[t * 3] * b[0] + M.tn[t * 3 + 1] * b[1] + M.tn[t * 3 + 2] * b[2]), h = M.cen[t * 3] * b[0] + M.cen[t * 3 + 1] * b[1] + M.cen[t * 3 + 2] * b[2];
      mask[t] = id === 'overhang' ? (d > .707 && h > base + .4 ? 1 : 0) : (d > .98 && h < base + .3 ? 1 : 0);
    }
    setFlags(M, mask);
  }
  const m = /^v(\d+)$/.exec(id);
  if (m && state.sweepParam && state.info?.builtin) {
    const v = state.sweepValues[+m[1]];
    if (Number.isFinite(v)) { state.paramValues = {...state.paramValues, [state.sweepParam]: v}; selectPart(state.partId, state.paramValues); }
  }
  state.dirty = true;
}

// STEP 4 ────────────────────────────────────────────────────────────────
function solverFields() {
  const f = state.fields?.fields || {}, out = {};
  if (f.stress) out.stress = {title: 'Von Mises stress', unit: 'MPa', field: 'stress', deform: 'load', ramp: 'heat', range: [0, f.stress.p99]};
  if (f.load) out.flex = {title: 'Flex under load', unit: 'mm', field: 'load', vector: true, deform: 'load', ramp: 'cool', range: [0, f.load.max]};
  if (f.layer) { const m = Math.max(Math.abs(f.layer.min), Math.abs(f.layer.max)) || 1; out.layer = {title: 'Stress across layers', unit: 'MPa', field: 'layer', deform: 'load', ramp: 'div', range: [-m, m]}; }
  if (f.heat) out.heat = {title: 'Thermal motion', unit: 'mm', field: 'heat', vector: true, deform: 'heat', ramp: 'cool', range: [0, f.heat.max]};
  return out;
}
const fieldFor = v => solverFields()[v];
// which check result drives the picture: the leak verdict is shown on the wall-thickness map
const visualFor = v => { const c = state.result?.checks; return v === 'leak' && c?.walls ? c.walls : c?.[v]; };
const isFieldView = v => !!fieldFor(v);
function defaultView() {
  const r = state.result?.checks || {};
  if (state.sweep && state.parametric) return 'sweep';
  for (const s of ['fail', 'warn']) { const hit = Object.values(r).find(c => c.status === s); if (hit) return hit.id; }
  return Object.keys(solverFields())[0] || Object.keys(r)[0] || (state.sweep ? 'sweep' : null);
}
function applyView() {
  const M = state.model, v = state.view, r = visualFor(v);
  if (M) { setValues(M, null); setFlags(M, null); }
  if (isFieldView(v) && state.fieldsModel) {
    const f = fieldFor(v), raw = b64(state.fields.fields[f.field].data, Float32Array), FM = state.fieldsModel;
    let vals = raw;
    if (f.vector) { vals = new Float32Array(FM.n); for (let i = 0; i < FM.n; i++) vals[i] = Math.hypot(raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]); }
    setValues(FM, vals); setDisp(FM, b64(state.fields.fields[f.deform].data, Float32Array)); state.anim.deformStart = performance.now();
    if (!state.framedFields) { frameModel(FM); state.framedFields = true; }
  } else if (M && r) {
    if (r.field) setValues(M, b64(r.field, Float32Array));
    if (r.triangles) setFlags(M, bits(r.triangles, M.T));
  }
  lastCamKey = ''; state.dirty = true;
}
function viewLook() {
  if (state.demo.on) return state.demo.look || {mode: 0, range: [0, 1]};
  if (state.step === 4) {
    const v = state.view, f = fieldFor(v), r = visualFor(v);
    if (f && activeModel() === state.fieldsModel) return {mode: 1, ramp: f.ramp, range: f.range};
    if (r?.field) return {mode: 1, ramp: 'thin', range: [0, 3.2]};
    if (r?.triangles) return {mode: 2, flag: v === 'adhesion' ? [.25, .78, .58] : [.9, .25, .3], range: [0, 1]};
  }
  if (state.step === 3 && state.model?.flagged) return {mode: 2, flag: state.job?.current === 'adhesion' ? [.25, .78, .58] : [.9, .25, .3], range: [0, 1]};
  return {mode: 0, range: [0, 1]};
}
function stepResults() {
  const r = state.result, checks = r ? Object.values(r.checks) : [], analyses = solverOf(r);
  const resRow = (id, stamp, title, val, sub2) => `<li><button class="res" data-view="${id}" aria-pressed="${state.view === id}"><span class="stamp ${stamp}">${stamp === 'analyses' ? 'SOLVED' : stamp.toUpperCase()}</span><b>${esc(title)}</b><span class="val">${esc(val)}</span>${sub2 ? `<small>${esc(sub2)}</small>` : ''}</button></li>`;
  const solverRows = [];
  if (analyses?.load) {
    solverRows.push(resRow('stress', 'analyses', 'Peak stress', `${fmt(analyses.load.max_von_mises_pa / 1e6, 3)} MPa`, `under ${fmt(analyses.load.applied_force_n, 3)} N`));
    solverRows.push(resRow('flex', 'analyses', 'Flex', `${fmt(analyses.load.max_displacement_m * 1000, 3)} mm`, analyses.load.stiffness_n_per_mm ? `${fmt(analyses.load.stiffness_n_per_mm, 3)} N/mm stiffness` : ''));
  }
  if (analyses?.layer?.max_tension_pa != null) {
    const sf = analyses.layer.safety_factor;
    solverRows.push(resRow('layer', sf == null ? 'info' : sf < 1.5 ? 'fail' : sf < 3 ? 'warn' : 'pass', 'Tension across layers', `${fmt(analyses.layer.max_tension_pa / 1e6, 3)} MPa`, sf == null ? 'No tensile layer stress in this case' : `safety factor ${fmt(sf, 2)} against the layer bond`));
  }
  if (analyses?.heat) solverRows.push(resRow('heat', 'analyses', 'Heat motion', `${fmt(analyses.heat.max_displacement_m * 1000, 3)} mm`, `at ${analyses.heat.temperature_c} °C`));
  el.left.innerHTML = `
    <p class="kicker">Step 04 · results</p>
    <h1 class="title">${esc(state.info?.name || 'Results')} <em>on paper.</em></h1>
    ${r ? `<p class="small muted" style="margin:-6px 0 12px">${r.setup.material} · build ${r.setup.axis.toUpperCase()} · ${r.setup.temperature_c} °C · ${new Date(r.completed_utc).toLocaleString([], {dateStyle: 'medium', timeStyle: 'short'})}</p>` : ''}
    ${state.sweep ? `<ul class="results">${resRow('sweep', 'info', `Study: ${state.sweep.param.label}`, `${state.sweep.rows.length} values`, state.sweep.recommendation ? `recommended ${fmt(state.sweep.recommendation.value, 3)} ${state.sweep.param.unit}` : '')}</ul>` : ''}
    ${solverRows.length ? sect('rsolver', engineName(r.engine), 'local solve', `<ul class="results">${solverRows.join('')}</ul>`, true, !state.sweep) : ''}
    ${checks.length ? sect('rchecks', 'Print checks', `${checks.filter(c => c.status === 'fail' || c.status === 'warn').length} to look at`, `<ul class="results">${checks.map(c => resRow(c.id, c.status, c.title, `${fmt(c.value, 3)} ${c.unit.split(' ')[0]}`, '')).join('')}</ul>`, true, !state.sweep && !solverRows.length) : ''}
    ${r && !analyses && !state.sweep ? `<p class="note">No simulation in this run. Select simulations in setup to add stress, flex, layer tension and heat.</p>` : ''}
    <button class="secondary wide" id="again">${icon('left')}Change the setup and run again</button>`;
  el.left.querySelectorAll('[data-view]').forEach(b => b.onclick = () => {
    state.view = b.dataset.view;
    if (state.view === 'overhang') state.pitch = -.15;          // overhangs live underneath: look up at them
    else if (state.pitch < .1) state.pitch = .42;
    applyView(); renderStep();
  });
  $('again').onclick = () => go(2);
  renderDetail();
  hint(isFieldView(state.view) ? 'Hover the part to read the solver values' : visualFor(state.view)?.field ? 'Hover the part to read wall thickness' : '');
}
function renderDetail() {
  const v = state.view, r = state.result, c = r?.checks?.[v], f = fieldFor(v), analyses = solverOf(r);
  if (v === 'sweep' && state.sweep) return renderSweep();
  if (f && analyses) {
    const val = v === 'stress' ? analyses.load.max_von_mises_pa / 1e6 : v === 'flex' ? analyses.load.max_displacement_m * 1000 : v === 'layer' ? analyses.layer.max_tension_pa / 1e6 : analyses.heat.max_displacement_m * 1000;
    const mat = state.catalog.materials[r.setup.material];
    const extra = v === 'stress' ? `Mesh-sensitive peak sampled inside the elements. Surface stresses are extrapolated and averaged; their peaks can differ. Refine the mesh before strength decisions. Assumed strength ${mat.strength_plane / 1e6} MPa in-plane, ${mat.strength_build / 1e6} MPa across layers. Linear model, not a failure verdict.`
      : v === 'flex' ? `${fmt(analyses.load.applied_force_n, 3)} N total on the load faces with fixed faces and bolts held. Shape exaggerated ×${dispScale(true)}.`
      : v === 'layer' ? `Red pulls layers apart, blue presses them together. Interlayer strength assumed ${mat.strength_build / 1e6} MPa.`
      : `Uniform ${r.setup.temperature_c} °C from a 20 °C reference, mounts held. ${r.setup.temperature_c >= mat.hdt_c ? `Above ${mat.hdt_c} °C ${r.setup.material} softens, so real motion will be larger.` : ''}`;
    el.right.innerHTML = `<p class="kicker">${engineName(r.engine)} field</p><h2 class="title">${f.title}</h2>
      <p class="detail-value">${fmt(val, 3)}<small>${f.unit}</small></p><p class="lede">${esc(extra)}</p>
      <div class="legend"><canvas id="legendCanvas" height="46"></canvas><div class="scale-row"><span>${fmt(f.range[0], 3)}</span><span>${f.unit}</span><span>${fmt(f.range[1], 3)}</span></div></div>
      <dl class="stats" style="margin-top:14px">${provenance(v)}</dl>`;
    state.legendRange = f.range; drawLegend(f.ramp);
    return;
  }
  if (!c) { el.right.innerHTML = ''; return; }
  let more = '';
  if (v === 'cost') {
    const T = r.setup.temperature_c;
    more = `<table class="cmp"><tr><th>material</th><th>g</th><th>$</th><th>h</th><th>°C margin</th></tr>${Object.entries(c.table).map(([k, e]) => {
      const m = state.catalog.materials[k].hdt_c - T;
      return `<tr class="${k === r.setup.material ? 'sel' : ''}"><td>${k}</td><td>${fx(e.grams, 1)}</td><td>${fx(e.cost, 2)}</td><td>${fx(e.hours, 1)}</td><td class="${m < 0 ? 'bad' : m >= 15 ? 'ok' : ''}">${m > 0 ? '+' : ''}${m}</td></tr>`;
    }).join('')}</table><p class="note">Heat margin is how far the service temperature sits below each material’s softening point.</p>`;
  }
  if (visualFor(v)?.field) more += `<div class="legend"><canvas id="legendCanvas" height="46"></canvas><div class="scale-row"><span>0 mm</span><span>thin ← wall → thick</span><span>3.2+ mm</span></div></div>`;
  el.right.innerHTML = `<p class="kicker">${esc(c.title)}</p><h2 class="title"><span class="stamp ${c.status}" style="display:inline-block;vertical-align:4px">${c.status.toUpperCase()}</span></h2>
    <p class="detail-value">${fmt(c.value, 3)}<small>${esc(c.unit)}</small></p>
    <p class="lede">${esc(c.detail)}</p><p class="note">${esc(c.why)}</p>${more}`;
  if (visualFor(v)?.field) { state.legendRange = [0, 3.2]; drawLegend('thin'); }
}
function provenance(v) {
  const cl = solverOf(state.result), s = v === 'heat' ? cl.heat : v === 'layer' ? cl.layer : cl.load;
  return [['simulation', s?.simulation_id], ['mesh', cl.mesh_id], ['tetrahedra', s?.tetrahedra?.toLocaleString()], ['unknowns', s?.dofs?.toLocaleString()], ['process time', s?.solver_time_s ? `${fx(s.solver_time_s, 2)} s` : null]]
    .filter(([, x]) => x).map(([k, x]) => `<dt>${k}</dt><dd title="${esc(x)}">${esc(x)}</dd>`).join('');
}
function drawLegend(name) {
  const c = $('legendCanvas'); if (!c) return;
  const dpr = Math.min(devicePixelRatio || 1, 2), w = c.clientWidth || 290; c.width = w * dpr; c.height = 46 * dpr;
  const ctx = c.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const g = ctx.createLinearGradient(0, 0, w, 0); RAMPS[name].forEach((s, i, a) => g.addColorStop(i / (a.length - 1), s));
  ctx.fillStyle = g; ctx.fillRect(0, 18, w, 12); ctx.strokeStyle = 'rgba(234,244,255,.6)'; ctx.lineWidth = 1; ctx.strokeRect(.5, 18.5, w - 1, 11);
  for (let i = 0; i <= 10; i++) { ctx.beginPath(); ctx.moveTo(i * w / 10, 30); ctx.lineTo(i * w / 10, i % 5 ? 34 : 38); ctx.stroke(); }
  if (state.hover?.value != null && state.legendRange) {
    const [a, b] = state.legendRange, x = Math.max(0, Math.min(w, (state.hover.value - a) / (b - a) * w));
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x - 5, 6); ctx.lineTo(x + 5, 6); ctx.lineTo(x, 15); ctx.fill();
  }
}
function renderSweep() {
  const s = state.sweep, rows = s.rows, q = s.param, analyses = s.analyses;
  const W = 290, H = 170, pad = 30, xs = rows.map(r => r.value), x0 = Math.min(...xs), x1 = Math.max(...xs);
  const X = v => pad + (v - x0) / ((x1 - x0) || 1) * (W - pad * 1.6);
  const gmax = Math.max(...rows.map(r => r.grams)), Yg = g => H - pad - g / gmax * (H - pad * 1.8);
  const stiff = !analyses && rows.some(r => r.est_stiffness_rel != null);
  const metric = analyses ? 'peak_stress_mpa' : stiff ? 'est_stiffness_rel' : 'min_wall_mm', mname = analyses ? 'peak stress MPa' : stiff ? 'stiffness vs today' : 'thinnest wall mm', mmax = Math.max(...rows.map(r => r[metric] || 0)) || 1, Ym = m => H - pad - (m || 0) / mmax * (H - pad * 1.8);
  const line = (fn, key) => rows.map((r, i) => `${i ? 'L' : 'M'}${X(r.value).toFixed(1)},${fn(r[key]).toFixed(1)}`).join('');
  const reco = s.recommendation?.value;
  const svg = `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Grams and ${mname} for each ${esc(q.label)} value">
    <g stroke="rgba(200,228,255,.25)" stroke-dasharray="2 4">${[0, .5, 1].map(f => `<line x1="${pad}" x2="${W - pad * .6}" y1="${H - pad - f * (H - pad * 1.8)}" y2="${H - pad - f * (H - pad * 1.8)}"/>`).join('')}</g>
    ${reco != null ? `<line x1="${X(reco)}" x2="${X(reco)}" y1="18" y2="${H - pad}" stroke="#7ef0b5" stroke-dasharray="4 3"/>` : ''}
    <path d="${line(Yg, 'grams')}" fill="none" stroke="#eaf4ff" stroke-width="1.6"/>
    <path d="${line(Ym, metric)}" fill="none" stroke="#ff8a5b" stroke-width="1.6" stroke-dasharray="5 3"/>
    ${rows.map(r => `<circle cx="${X(r.value)}" cy="${Yg(r.grams)}" r="3" fill="#eaf4ff"/><circle cx="${X(r.value)}" cy="${Ym(r[metric])}" r="3" fill="#ff8a5b"/>
      <text x="${X(r.value)}" y="${H - 10}" fill="#86a9d3" font-size="9.5" font-family="IBM Plex Mono" text-anchor="middle">${fmt(r.value, 3)}</text>`).join('')}
    <text x="${pad}" y="11" fill="#eaf4ff" font-size="10" font-family="IBM Plex Mono">— grams</text>
    <text x="${pad + 70}" y="11" fill="#ff8a5b" font-size="10" font-family="IBM Plex Mono">-- ${mname}</text></svg>`;
  el.right.innerHTML = `<p class="kicker">Parametric study · ${esc(s.setup.material)}</p><h2 class="title">${esc(q.label)} <em>vs cost${analyses ? ' & strength' : ''}</em></h2>
    ${svg}
    <table class="cmp"><tr><th>${esc(q.unit)}</th><th>g</th><th>$</th><th>wall</th>${analyses ? '<th>MPa</th><th>mm</th><th>SF</th>' : `${stiff ? '<th>stiff</th>' : ''}<th>leak</th>`}</tr>
      ${rows.map(r => `<tr class="${r.value === reco ? 'sel' : ''}"><td>${fmt(r.value, 3)}</td><td>${fx(r.grams, 1)}</td><td>${fx(r.cost, 2)}</td><td>${fx(r.min_wall_mm, 2)}</td>
        ${analyses ? `<td>${fx(r.peak_stress_mpa, 2)}</td><td>${fx(r.flex_mm, 3)}</td><td class="${(r.safety_factor || 0) < 2 ? 'bad' : 'ok'}">${fx(r.safety_factor, 1)}</td>` : `${stiff ? `<td class="${r.est_stiffness_rel < .999 ? 'bad' : 'ok'}">×${fx(r.est_stiffness_rel, 2)}</td>` : ''}<td class="${r.leak === 'fail' ? 'bad' : r.leak === 'pass' ? 'ok' : ''}">${r.leak}</td>`}</tr>`).join('')}</table>
    ${s.recommendation ? `<p class="reco">Pick ${fmt(reco, 3)} ${esc(q.unit)}. ${esc(s.recommendation.why)}</p>` : `<p class="note">No value passed${analyses ? ' a safety factor of 2' : stiff ? ' the stiffness bar' : ''} without a leak or wall failure.</p>`}
    <p class="note">${esc(q.role || '')}${q.exponent ? ` · beam theory: stiffness ∝ ${esc(q.label.toLowerCase())}^${q.exponent}` : ''}</p>`;
}

/* ── hover probe ──────────────────────────────────────────────────────── */
let probeQueued = false;
function queueProbe() { if (probeQueued) return; probeQueued = true; requestAnimationFrame(() => { probeQueued = false; probe(); }); }
function probe() {
  if (state.demo.on) return demoProbe(state.mouse && !state.pointer?.moved ? pick(state.mouse.x, state.mouse.y) : null);
  if (!state.mouse || state.pointer?.moved || !state.model) return hideProbe();
  const hit = state.hits.find(r => state.mouse.x >= r.x && state.mouse.x <= r.x + r.w && state.mouse.y >= r.y && state.mouse.y <= r.y + r.h);
  if (hit) { el.gl.className = 'pointer'; el.probe.hidden = true; return; }
  const p = pick(state.mouse.x, state.mouse.y);
  if (!p) return hideProbe();
  state.hover = p; state.dirty = true;
  el.gl.className = state.step === 2 && state.tool ? 'picking' : '';
  let html = '';
  if (state.step === 2 || state.step === 1) {
    const f = state.mesh.faces[p.face], owner = state.marks.find(m => markFaces(m).has(p.face));
    html = `<span class="pl">${state.mesh.kind === 'step' ? 'CAD face' : 'surface patch'} ${p.face + 1}</span><div class="pv">${owner ? esc(owner.label) : state.step === 2 && state.tool && state.tool !== 'erase' ? `click: ${KIND[state.tool].label.toLowerCase()}` : 'unmarked'}</div>
      <dl><dt>area</dt><dd>${fmt(f.area, 3)} mm²</dd><dt>at</dt><dd>${p.rest.map(v => fx(v, 1)).join(', ')}</dd></dl>`;
  } else if (state.step === 4) {
    const f = fieldFor(state.view), c = visualFor(state.view);
    if (f && activeModel() === state.fieldsModel) {
      const others = Object.entries(solverFields()).filter(([k]) => k !== state.view).map(([, g]) => {
        const raw = b64(state.fields.fields[g.field].data, Float32Array), val = p.ids.reduce((acc, id, j) => acc + (g.vector ? Math.hypot(raw[id * 3], raw[id * 3 + 1], raw[id * 3 + 2]) : raw[id]) * p.w[j], 0);
        return `<dt>${g.title.toLowerCase()}</dt><dd>${fmt(val, 3)} ${g.unit}</dd>`;
      }).join('');
      html = `<span class="pl">${f.title}</span><div class="pv">${fmt(p.value, 3)} ${f.unit}</div><dl>${others}<dt>at</dt><dd>${p.rest.map(v => fx(v, 1)).join(', ')}</dd></dl>`;
      drawLegend(f.ramp);
    } else if (c?.field) {
      html = `<span class="pl">wall thickness</span><div class="pv">${fmt(p.value, 3)} mm</div><dl><dt>perimeters</dt><dd>${fx(p.value / .4, 1)} × 0.4 mm</dd><dt>at</dt><dd>${p.rest.map(v => fx(v, 1)).join(', ')}</dd></dl>`;
      drawLegend('thin');
    } else { el.probe.hidden = true; return; }
  } else { el.probe.hidden = true; return; }
  el.probe.innerHTML = html; el.probe.hidden = false;
  const r = el.gl.getBoundingClientRect(), pw = el.probe.offsetWidth, ph = el.probe.offsetHeight;
  let x = r.left + state.mouse.x + 18, y = r.top + state.mouse.y + 18;
  if (x + pw > innerWidth - 8) x -= pw + 36;
  if (y + ph > innerHeight - 8) y -= ph + 36;
  el.probe.style.transform = `translate(${x}px,${y}px)`;
}
function hideProbe() {
  if (state.demo.on) { $('demoHover').hidden = true; state.demo.hov = null; state.demo.hiLayer = null; }
  el.probe.hidden = true; if (state.hover) { state.hover = null; state.dirty = true; }
  el.gl.className = '';
}

/* ── input ────────────────────────────────────────────────────────────── */
function wire() {
  const c = el.gl;
  c.addEventListener('contextmenu', e => e.preventDefault());
  c.addEventListener('pointerdown', e => {
    try { c.setPointerCapture(e.pointerId); } catch {}
    c.classList.add('dragging');
    state.pointer = {x: e.clientX, y: e.clientY, lx: e.clientX, ly: e.clientY, pan: e.button === 2 || e.shiftKey, moved: false}; state.vel = [0, 0];
  });
  c.addEventListener('pointermove', e => {
    const r = c.getBoundingClientRect(); state.mouse = {x: e.clientX - r.left, y: e.clientY - r.top};
    const p = state.pointer; if (!p) return queueProbe();
    const dx = e.clientX - p.lx, dy = e.clientY - p.ly; p.lx = e.clientX; p.ly = e.clientY;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 4) { p.moved = true; hideProbe(); state.demo.userCam = true; }
    if (p.pan) { const cam = camera(size.w, size.h), k = state.dist * cam.tan * 2 / size.h; state.target = state.target.map((t, i) => t - cam.r[i] * dx * k + cam.u[i] * dy * k); }
    else { state.vel = [-dx * .0075, dy * .006]; state.yaw += state.vel[0]; state.pitch = clampPitch(state.pitch + state.vel[1]); }
    state.dirty = true;
  });
  const end = e => {
    const p = state.pointer; state.pointer = null; c.classList.remove('dragging');
    if (e?.clientX != null) { const r = c.getBoundingClientRect(); state.mouse = {x: e.clientX - r.left, y: e.clientY - r.top}; }
    if (p && !p.moved && state.demo.on) { demoTap(); return; }
    if (p && !p.moved) {
      state.vel = [0, 0];
      const hit = state.mouse && state.hits.find(r => state.mouse.x >= r.x && state.mouse.x <= r.x + r.w && state.mouse.y >= r.y && state.mouse.y <= r.y + r.h);
      if (hit?.param) { pickParam(hit.param); return; }
      if (state.step === 2 && state.tool && state.mouse) { const k = pick(state.mouse.x, state.mouse.y); if (k) toggleFace(k.face); }
      queueProbe();
    }
  };
  c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
  c.addEventListener('pointerleave', () => { if (!state.pointer) { state.mouse = null; hideProbe(); } });
  c.addEventListener('wheel', e => { e.preventDefault(); state.dist = Math.max(30, Math.min(2000, state.dist * Math.exp(e.deltaY * .0012))); state.dirty = true; hideProbe(); }, {passive: false});
  el.rail.querySelectorAll('button').forEach(b => b.onclick = () => go(+b.dataset.step));
  el.wire.onclick = () => { state.wire = !state.wire; el.wire.setAttribute('aria-pressed', String(state.wire)); state.dirty = true; };
  el.layersBtn.onclick = () => { state.layers = !state.layers; el.layersBtn.setAttribute('aria-pressed', String(state.layers)); state.dirty = true; };
  el.resetView.onclick = () => { if (activeModel()) frameModel(activeModel()); state.yaw = state.info?.defaults?.yaw ?? -2.25; state.pitch = .42; draft(); };
  el.scale.oninput = () => { state.scaleT = +el.scale.value; el.scaleValue.textContent = `×${dispScale(true)}`; state.dirty = true; lastCamKey = ''; };
  el.fileInput.onchange = () => { const f = el.fileInput.files[0]; if (f) upload(f); el.fileInput.value = ''; };
  let depth = 0;
  addEventListener('dragenter', e => { if (e.dataTransfer?.types?.includes('Files')) { depth++; el.dropVeil.hidden = false; } });
  addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; el.dropVeil.hidden = true; } });
  addEventListener('dragover', e => e.preventDefault());
  addEventListener('drop', e => { e.preventDefault(); depth = 0; el.dropVeil.hidden = true; const f = e.dataTransfer.files[0]; if (f) { if (state.step !== 1) go(1); upload(f); } });
  new ResizeObserver(resize).observe(el.gl);
}

/* ── Preflight3D explainer ──────────────────────────────────────────────── */
// One idea per slide: a headline, one line, a number pinned to the part. Slides
// change like a keynote (text lifts away, the scene dissolves, the camera glides
// in), and the part itself is the interface: tap it to reveal the problem.
const TONE = {ink: '#eef3fb', bad: '#ff8f7d', good: '#7ee8b0', info: '#8ccfff'};
const bbPt = (M, fx, fy, fz) => [0, 1, 2].map((k, i) => M.lo[k] + (M.hi[k] - M.lo[k]) * [fx, fy, fz][i]);
function nearestVertex(M, p) {
  let best = 0, bd = Infinity;
  for (let i = 0; i < M.n; i++) { const d = (M.pos[i * 3] - p[0]) ** 2 + (M.pos[i * 3 + 1] - p[1]) ** 2 + (M.pos[i * 3 + 2] - p[2]) ** 2; if (d < bd) { bd = d; best = i; } }
  return best;
}
const vertexAt = (M, i, disp = 0) => [0, 1, 2].map(k => M.pos[i * 3 + k] + (M.disp && disp ? M.disp[i * 3 + k] * disp : 0));
const surfacePt = (M, p) => vertexAt(M, nearestVertex(M, p));
function maskStats(M, mask) {
  let A = 0; const c = [0, 0, 0];
  for (let t = 0; t < M.T; t++) if (mask[t]) { A += M.area[t]; for (let k = 0; k < 3; k++) c[k] += M.cen[t * 3 + k] * M.area[t]; }
  return {area: A, center: A ? c.map(v => v / A) : M.center};
}
function faceMask(M, kind) {
  const mask = new Uint8Array(M.T); let base = Infinity;
  for (let i = 0; i < M.n; i++) base = Math.min(base, M.pos[i * 3 + 2]);
  for (let t = 0; t < M.T; t++) {
    const d = -M.tn[t * 3 + 2], h = M.cen[t * 3 + 2];
    mask[t] = kind === 'overhang' ? (d > .707 && h > base + .4 ? 1 : 0) : (d > .98 && h < base + .3 ? 1 : 0);
  }
  return mask;
}
const peakVertex = vals => { let m = 0; for (let i = 1; i < vals.length; i++) if (vals[i] > vals[m]) m = i; return m; };
const nf = (v, d = 0) => new Intl.NumberFormat('en', {maximumFractionDigits: d, minimumFractionDigits: d}).format(v);
const hitPoint = p => () => [0, 1, 2].map(k => p.ids.reduce((a, id, j) => a + vertexAt(state.demo.model, id, state.demo.disp)[k] * p.w[j], 0));
const LINE_W = .45;
function wallSvg(mm) {
  const n = Math.max(1, Math.round(mm / LINE_W)), r = 6, gap = n < 3, w = n * 13 + 10;
  return `<svg class="pf-section" viewBox="0 0 ${w} 22" width="${w}" height="22" aria-hidden="true">${Array.from({length: n}, (_, i) =>
    `<circle cx="${11 + i * 13}" cy="11" r="${r}" fill="${gap ? 'rgba(255,143,125,.22)' : 'rgba(126,232,176,.2)'}" stroke="${gap ? TONE.bad : TONE.good}" stroke-width="1.2"/>`).join('')}</svg>`;
}
const MATS = ['PLA', 'PETG', 'ABS', 'ASA', 'PC'];

const BEATS = [
  {id: 'intro', part: 'finger', dur: 6, kick: 'Preflight3D', head: 'Why prints *fail.*', sub: 'Seven checks, on real parts.', hint: 'Tap the part',
   notes: [],
   tap: (p, D) => demoPin(p, {stat: '65 mm', text: 'a real robot finger'})},
  {id: 'layers', part: 'hook', dur: 9, yaw: .55, kick: '01 · Layers', head: 'Layers are the *weak* direction.', sub: 'Load along them, not across.', hint: 'Tap a layer',
   notes: [{at: 2.4, anchor: P => surfacePt(P.model, [15, 2.5, 40]), stat: '0.2 mm', text: 'per layer'}],
   setup: D => { D.layers = true; D.marks = true; D.pulse = true; },
   hover: (p, D) => { D.hiLayer = Math.floor(p.rest[2] / 2) * 2 + 1; return `Layer ${nf(Math.floor(p.rest[2] / .2) + 1)}`; },
   tap: (p, D) => { D.tapLayer = Math.floor(p.rest[2] / 2) * 2 + 1; demoPin(p, {stat: `Layer ${nf(Math.floor(p.rest[2] / .2) + 1)}`, text: 'splits here first', tone: 'bad'}, 'layer'); }},
  {id: 'overhang', part: 'dash', dur: 9, yaw: .75, pitch: -.14, kick: '02 · Overhangs', head: 'Overhangs print into *thin air.*', sub: 'Past 45°, it needs support.', hint: 'Tap an underside',
   notes: [{at: 2.4, anchor: (P, D) => D.ov.center, stat: D => `${nf(D.ov.area)} mm²`, text: 'unsupported', tone: 'bad'}],
   setup: (D, P) => { D.look = {mode: 2, flag: [.95, .36, .34], range: [0, 1]}; D.mask = faceMask(P.model, 'overhang'); setFlags(P.model, D.mask); D.ov = maskStats(P.model, D.mask); },
   hover: (p, D) => D.mask[p.tri] ? 'Tap to see the supports' : 'Self-supporting',
   tap: (p, D, P) => {
     if (!D.mask[p.tri]) return demoPin(p, {stat: 'Prints fine', text: 'steep enough to stand', tone: 'good'}, 'ov');
     const M = P.model, pts = [], c = p.rest;
     for (let t = 0; t < M.T; t += 1) if (D.mask[t] && (M.cen[t * 3] - c[0]) ** 2 + (M.cen[t * 3 + 1] - c[1]) ** 2 < 40 ** 2) pts.push([M.cen[t * 3], M.cen[t * 3 + 1], M.cen[t * 3 + 2]]);
     const grid = new Map(); for (const q of pts) grid.set(`${Math.round(q[0] / 6)},${Math.round(q[1] / 6)}`, q);
     D.supports = [...grid.values()];
     demoPin(p, {stat: `${D.supports.length} supports`, text: 'to hold this up', tone: 'bad'}, 'ov');
   }},
  {id: 'adhesion', part: 'dash', dur: 9, yaw: 1.3, pitch: -.18, kick: '03 · First layer', head: 'It all rests on the *first layer.*', sub: 'Small footprints peel and tip.', hint: 'Tap the base to add a brim',
   notes: [{at: 2.4, anchor: (P, D) => D.contact.center, stat: D => `${nf(D.contact.area)} mm²`, text: 'holding it down'}],
   setup: (D, P) => { D.look = {mode: 2, flag: [.3, .82, .62], range: [0, 1]}; const m = faceMask(P.model, 'contact'); setFlags(P.model, m); D.contact = maskStats(P.model, m); },
   hover: () => 'Tap to add a brim',
   tap: (p, D) => { D.brim = !D.brim; D.pins = D.pins.filter(x => x.key !== 'brim'); demoPinsSync(); }},
  {id: 'walls', part: 'cup', dur: 9, kick: '04 · Thin walls', head: 'Thin walls *leak.*', sub: 'Three lines of wall, at least.', hint: 'Tap a wall to measure it',
   notes: [{at: 2.4, anchor: P => surfacePt(P.model, [-36, 0, 50]), stat: '1.0 mm', text: 'two lines: water seeps through', tone: 'bad', svg: () => wallSvg(1)}],
   setup: (D, P) => { D.look = {mode: 1, ramp: 'thin', range: [0, 3.2]}; if (P.walls) setValues(P.model, P.walls); },
   hover: p => p.value != null ? `${nf(p.value, 1)} mm` : null,
   tap: p => { if (p.value == null) return; const v = p.value, n = Math.round(v / LINE_W);
     demoPin(p, {stat: `${nf(v, 1)} mm`, text: n < 3 ? `${n} line${n === 1 ? '' : 's'}: it leaks` : `${n} lines: watertight`, tone: n < 3 ? 'bad' : 'good', svg: wallSvg(v)}); }},
  {id: 'heat', part: 'dash', dur: 9, yaw: .75, kick: '05 · Heat', head: 'Heat *softens* plastic.', sub: 'A dashboard in summer reaches 80 °C.', hint: 'Tap to try another plastic',
   notes: [],
   setup: D => { D.mat = 0; demoHeat(D); },
   hover: (p, D) => `${MATS[D.mat]} · tap for ${MATS[(D.mat + 1) % MATS.length]}`,
   tap: (p, D) => { D.mat = (D.mat + 1) % MATS.length; demoHeat(D); const m = state.catalog.materials[MATS[D.mat]], margin = m.hdt_c - 80;
     demoPin(p, {stat: `${MATS[D.mat]} · ${m.hdt_c} °C`, text: margin <= 0 ? 'sags at 80 °C' : margin < 15 ? 'only just holds' : 'keeps its shape', tone: margin < 15 ? 'bad' : 'good'}, 'heat'); }},
  {id: 'mesh', part: 'finger', dur: 9, kick: '06 · Meshes', head: 'Slicers need a *closed* surface.', sub: 'One hole, and the slice fails.', hint: 'Tap to punch a hole',
   notes: [],
   setup: D => { D.wire = true; D.holes = []; },
   hover: () => 'Tap to punch a hole',
   tap: (p, D, P) => { D.holes = [...D.holes.slice(-3), p.rest]; demoHoles(D, P); demoPin(p, {stat: `${nf(D.open)} open edges`, text: 'the slicer can’t close it', tone: 'bad'}, 'mesh'); }},
  {id: 'stress', part: 'finger', fields: true, dur: 9.5, kick: '07 · Strain', head: 'See where it *strains.*', sub: 'Simulated stress on a printed part.', hint: 'Tap to read the stress',
   notes: [{at: 2.6, anchor: (P, D) => vertexAt(D.model, D.peak, D.disp), stat: (D, P) => `${nf(P.fields.fields.stress.max, 2)} MPa`, text: 'peak', tone: 'bad'}],
   setup: (D, P) => demoField(D, P),
   tick: (t, D) => { const k = Math.min(1, Math.max(0, (t - 1) / 2.6)); D.disp = D.dispTarget * k * k * (3 - 2 * k); },
   hover: (p, D) => `${nf(p.value, 2)} MPa`,
   tap: (p, D, P) => demoPin(p, {stat: `${nf(p.value, 2)} MPa`, text: p.value > P.fields.fields.stress.p99 * .6 ? 'high' : 'low', tone: p.value > P.fields.fields.stress.p99 * .6 ? 'bad' : 'good'})},
  {id: 'outro', part: 'cup', dur: 6, kick: 'Preflight3D', head: 'Check it *before* you print.', sub: 'Upload a part to start.', notes: [], end: true},
];
const demoTotal = () => BEATS.reduce((a, b) => a + b.dur, 0);
const cleanHead = b => b.head.replace(/\*/g, '');
const demoCache = {};
async function demoPart(pid, needFields) {
  const c = demoCache[pid] ||= {};
  if (!c.model) {
    const {info, mesh} = await api(`/api/fc/part?id=${pid}`);
    c.info = info; c.mesh = decodeMesh(mesh);
    c.model = makeModel(c.mesh.pos, c.mesh.tris, c.mesh.faceOf, c.mesh.faces.length);
    if (pid === 'cup') {
      const r = await post('/api/fc/check', {part: 'cup', checks: ['walls']}).catch(() => null);
      if (r?.checks?.walls?.field) c.walls = b64(r.checks.walls.field, Float32Array);
    }
  }
  if (needFields && !c.fmodel) {
    c.fields = await api(`/api/fc/fields?id=${pid}`);
    const I = c.fields.index_type === 'uint32' ? Uint32Array : Uint16Array;
    c.fmodel = makeModel(b64(c.fields.positions, Float32Array), Uint32Array.from(b64(c.fields.triangles, I)), null, 0);
  }
  return c;
}
function demoHeat(D) { const margin = state.catalog.materials[MATS[D.mat]].hdt_c - 80; D.heat = margin <= 0 ? 1 : margin < 15 ? .5 : 0; }
function demoHoles(D, P) {
  const M = P.model, mask = new Uint8Array(M.T), r2 = 5.5 ** 2;
  for (const c of D.holes) for (let t = 0; t < M.T; t++) if ((M.cen[t * 3] - c[0]) ** 2 + (M.cen[t * 3 + 1] - c[1]) ** 2 + (M.cen[t * 3 + 2] - c[2]) ** 2 < r2) mask[t] = 1;
  setFlags(M, mask); D.hole = true;
  const open = []; for (let i = 0; i < M.edges.length; i += 2) { const a = M.edgeTris[i], b = M.edgeTris[i + 1]; if (b >= 0 && mask[a] !== mask[b]) open.push(M.edges[i], M.edges[i + 1]); }
  D.openEdges = open; D.open = open.length / 2;
}
function demoField(D, P) {
  const f = P.fields.fields, FM = P.fmodel;
  D.look = {mode: 1, ramp: 'heat', range: [0, f.stress.p99]};
  setValues(FM, b64(f.stress.data, Float32Array)); setDisp(FM, b64(f.load.data, Float32Array)); D.peak = peakVertex(FM.values);
  const auto = .07 * FM.size / (f.load.max || 1), q = 10 ** Math.floor(Math.log10(auto));
  D.dispTarget = [1, 2, 2.5, 5, 10].map(m => m * q).reduce((a, v) => Math.abs(v - auto) < Math.abs(a - auto) ? v : a);
}

/* pins: what a tap leaves behind */
function demoPin(p, {stat, text, tone = 'ink', svg = ''}, key) {
  const D = state.demo;
  if (key) D.pins = D.pins.filter(x => x.key !== key);
  D.pins = [...D.pins.slice(-2), {anchor: hitPoint(p), stat, text, tone, svg, key, born: performance.now()}];
  demoPinsSync(); demoHold();
}
function demoPinsSync() {
  const D = state.demo, box = $('demoPins');
  box.innerHTML = D.pins.map((q, i) => `<div class="pf-note pin" data-i="${i}" style="--tone:${TONE[q.tone]}"><b>${esc(q.stat)}</b>${q.svg || ''}<span>${esc(q.text)}</span></div>`).join('');
  D.pinEls = [...box.children]; requestAnimationFrame(() => D.pinEls.forEach(e => e.classList.add('on')));
}

/* slides */
async function demoBeat(i) {
  const D = state.demo, b = BEATS[i], P = await demoPart(b.part, b.fields);
  speechStop();
  Object.assign(D, {beat: i, P, look: null, layers: false, heat: 0, wire: false, marks: false, pulse: false, hole: false, holes: [], openEdges: null,
                    brim: false, supports: null, disp: 0, dispTarget: 0, userCam: false, hiLayer: null, tapLayer: null, pins: [], pinEls: [],
                    elapsed: 0, offset: 0, since: performance.now()});
  setFlags(P.model, null); setValues(P.model, null);
  state.model = P.model; state.mesh = P.mesh; state.info = P.info;
  state.marks = (P.info.marks || []).map(m => ({...m, dir: m.dir || [0, 0, -1]})); state.active = -1;
  D.model = b.fields ? P.fmodel : P.model;
  b.setup?.(D, P);
  if (D.marks) syncFaceTex();
  // the camera glides in from a slightly wider, rotated shot
  frameModel(D.model); state.dist *= .9;
  const to = {yaw: b.yaw ?? -2.25, pitch: b.pitch ?? .4, dist: state.dist, target: [...state.target]};
  D.cam = {from: {yaw: to.yaw - .35, pitch: to.pitch + .12, dist: to.dist * 1.25, target: to.target}, to, t0: performance.now(), dur: 1400};
  D.baseYaw = to.yaw; state.yaw = D.cam.from.yaw; state.pitch = D.cam.from.pitch; state.dist = D.cam.from.dist;
  state.anim.reveal = 1; lastCamKey = '';
  $('demoPins').innerHTML = '';
  demoHeadline(); demoNotesBuild(); demoBar();
}
function demoHeadline() {
  const D = state.demo, b = BEATS[D.beat], words = b.head.split(' ');
  $('demoKick').textContent = b.kick;
  $('demoTitle').innerHTML = words.map((w, i) => `<span class="${/\*/.test(w) ? 'em' : ''}" style="--i:${i}">${esc(w.replace(/\*/g, ''))}</span>`).join(' ');
  $('demoSub').textContent = b.sub; $('demoSub').style.setProperty('--i', words.length + 1);
  $('demoHint').innerHTML = b.hint ? `${icon('tap')}<span>${esc(b.hint)}</span>` : '';
  const head = $('demoHead'); head.classList.remove('on', 'out'); void head.offsetWidth;
  const narrow = size.w < 820, W = Math.min(460, size.w - 48);
  D.head = {x: narrow ? 24 : Math.max(48, size.w * .06), y: narrow ? 92 : Math.max(110, size.h * .2), w: W};
  head.style.transform = `translate(${D.head.x}px,${D.head.y}px)`; head.style.width = `${W}px`;
  requestAnimationFrame(() => head.classList.add('on'));
  $('demoCaption').textContent = `${b.kick}. ${cleanHead(b)} ${b.sub}`;
}
const resolve = (v, D, P) => typeof v === 'function' ? v(D, P) : v;
function demoNotesBuild() {
  const D = state.demo, b = BEATS[D.beat];
  $('demoNotes').innerHTML = b.notes.map((n, i) => {
    const tone = resolve(n.tone, D, D.P) || 'ink';
    return `<div class="pf-note" data-i="${i}" style="--tone:${TONE[tone]}"><b>${esc(resolve(n.stat, D, D.P) ?? '')}</b>${n.svg ? n.svg() : ''}<span>${esc(resolve(n.text, D, D.P))}</span></div>`;
  }).join('');
  D.noteEls = [...$('demoNotes').children];
}
// Lay out notes and pins in one column on the right of the part, ordered like
// their anchors, with thin leaders back to the feature.
function demoLayout(cam, t) {
  const D = state.demo, b = BEATS[D.beat]; if (!D.noteEls) return [];
  const M = D.model, corners = [];
  for (const fx of [0, 1]) for (const fy of [0, 1]) for (const fz of [0, 1]) corners.push(project(cam, bbPt(M, fx, fy, fz)));
  const bx1 = Math.max(...corners.map(q => q.x));
  const items = [];
  b.notes.forEach((n, i) => {
    const e = D.noteEls[i]; if (!e) return;
    if (t < n.at) { e.classList.remove('on'); return; }
    const a = project(cam, n.anchor(D.P, D)); if (!a.ok) return;
    items.push({e, a, prog: Math.min(1, (t - n.at) / .6)});
  });
  D.pins.forEach((q, i) => { const e = D.pinEls[i]; if (!e) return; const a = project(cam, q.anchor()); if (a.ok) items.push({e, a, prog: Math.min(1, (performance.now() - q.born) / 500)}); });
  for (const o of items) { o.ew = o.e._w ||= o.e.offsetWidth; o.eh = o.e.offsetHeight; }
  const maxW = Math.max(0, ...items.map(o => o.ew)), colX = Math.min(size.w - 32 - maxW, bx1 + 64);
  items.sort((p, q) => p.a.y - q.a.y);
  let y = -Infinity;
  for (const o of items) { o.y = Math.max(o.a.y - o.eh / 2, y + 22); y = o.y + o.eh; }
  if (y > size.h - 130) { const s = y - (size.h - 130); for (const o of items) o.y -= s; }
  for (const o of items) {
    o.y = Math.max(90, o.y); o.x = colX;
    o.e.style.transform = `translate(${o.x}px,${o.y}px)`;
    if (o.prog > .5) o.e.classList.add('on');
  }
  return items;
}
function drawDemo(ctx, P, cam, now) {
  const D = state.demo, t = D.elapsed || 0;
  if (D.marks) drawMarks(ctx, P, now / 1000, D.pulse ? 'load' : null, true);
  if (D.openEdges?.length) {
    const M = state.model; ctx.strokeStyle = TONE.bad; ctx.lineWidth = 1.6; ctx.beginPath();
    for (let i = 0; i < D.openEdges.length; i += 2) { const a = P(vertexAt(M, D.openEdges[i])), b = P(vertexAt(M, D.openEdges[i + 1])); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
  }
  if (D.supports) {   // support pillars down to the bed, grown in
    const k = Math.min(1, (performance.now() - (D.pins.find(x => x.key === 'ov')?.born || 0)) / 700);
    ctx.strokeStyle = 'rgba(255,143,125,.75)'; ctx.lineWidth = 1.2; ctx.beginPath();
    for (const q of D.supports) { const top = P(q), bot = P([q[0], q[1], q[2] * (1 - k)]); ctx.moveTo(top.x, top.y); ctx.lineTo(bot.x, bot.y); }
    ctx.stroke();
  }
  if (D.brim && D.contact) {
    const M = state.model; let lo = [Infinity, Infinity], hi = [-Infinity, -Infinity];
    for (let tr = 0; tr < M.T; tr++) if (M.cen[tr * 3 + 2] < .3 && -M.tn[tr * 3 + 2] > .98) { lo = [Math.min(lo[0], M.cen[tr * 3]), Math.min(lo[1], M.cen[tr * 3 + 1])]; hi = [Math.max(hi[0], M.cen[tr * 3]), Math.max(hi[1], M.cen[tr * 3 + 1])]; }
    const r = [[lo[0] - 5, lo[1] - 5], [hi[0] + 5, lo[1] - 5], [hi[0] + 5, hi[1] + 5], [lo[0] - 5, hi[1] + 5]].map(([x, y]) => P([x, y, 0]));
    ctx.fillStyle = 'rgba(126,232,176,.18)'; ctx.strokeStyle = TONE.good; ctx.lineWidth = 1.2;
    ctx.beginPath(); r.forEach((q, k) => k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)); ctx.closePath(); ctx.fill(); ctx.stroke();
    const area = (hi[0] - lo[0] + 10) * (hi[1] - lo[1] + 10), near = r.reduce((a, b) => b.y > a.y ? b : a);
    const bn = $('demoBrim'); bn.hidden = false; bn.innerHTML = `<b>${nf(area / D.contact.area, 1)}×</b><span>more grip with a 5 mm brim</span>`; bn.style.transform = `translate(${near.x + 14}px,${near.y + 8}px)`;
  } else $('demoBrim').hidden = true;
  for (const o of demoLayout(cam, t)) {
    const tone = getComputedStyle(o.e).getPropertyValue('--tone').trim() || TONE.ink, k = 1 - (1 - o.prog) ** 3;
    const ex = o.x - 10, ey = o.y + 14;
    ctx.strokeStyle = tone; ctx.globalAlpha = .75; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(o.a.x, o.a.y); ctx.lineTo(o.a.x + (ex - o.a.x) * k, o.a.y + (ey - o.a.y) * k); ctx.stroke(); ctx.globalAlpha = 1;
    ctx.fillStyle = tone; ctx.beginPath(); ctx.arc(o.a.x, o.a.y, 3.5, 0, 7); ctx.fill();
  }
  if (state.hover?.point && D.hov) {
    const p = P(state.hover.point); ctx.strokeStyle = '#fff'; ctx.globalAlpha = .9; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.arc(p.x, p.y, 9, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
  }
}
function demoProbe(p) {
  const D = state.demo, b = BEATS[D.beat], hv = $('demoHover');
  if (!b || D.loading || !p || !b.hover) { hv.hidden = true; D.hov = null; if (D.on && b?.id === 'layers') D.hiLayer = D.tapLayer; state.hover = null; el.gl.className = ''; state.dirty = true; return; }
  const text = b.hover(p, D, D.P);
  state.hover = p; D.hov = text; el.gl.className = b.tap ? 'pointer' : '';
  if (!text) { hv.hidden = true; return; }
  hv.textContent = text; hv.hidden = false;
  const R = el.gl.getBoundingClientRect(); let x = R.left + state.mouse.x + 18, y = R.top + state.mouse.y - 14;
  if (x + hv.offsetWidth > innerWidth - 16) x -= hv.offsetWidth + 36;
  hv.style.transform = `translate(${x}px,${y}px)`;
}
function demoTap() {
  const D = state.demo, b = BEATS[D.beat]; if (!b?.tap || !state.mouse || D.loading) return;
  const p = pick(state.mouse.x, state.mouse.y); if (!p) return;
  b.tap(p, D, D.P); state.dirty = true;
}
function demoBar() {
  const D = state.demo;
  $('demoBeats').innerHTML = BEATS.map((b, i) => `<button class="beat ${i < D.beat ? 'done' : ''}" data-beat="${i}" style="flex:${b.dur}" aria-label="Chapter ${i + 1}: ${esc(cleanHead(b))}"><span></span></button>`).join('');
  $('demoBeats').querySelectorAll('[data-beat]').forEach(x => {
    x.onclick = () => demoJump(+x.dataset.beat);
    x.onmouseenter = () => { const tip = $('beatTip'), r = x.getBoundingClientRect(); tip.textContent = cleanHead(BEATS[+x.dataset.beat]); tip.hidden = false; tip.style.transform = `translate(${r.left + r.width / 2}px,${r.top - 10}px) translate(-50%,-100%)`; };
    x.onmouseleave = () => { $('beatTip').hidden = true; };
  });
  $('demoPlay').innerHTML = icon(D.playing ? 'pause' : 'play', 'fill'); $('demoPlay').setAttribute('aria-label', D.playing ? 'Pause' : 'Play');
  const vb = $('demoVoice'); vb.hidden = !speech; vb.innerHTML = icon(narrating() ? 'voice' : 'mute');
  vb.setAttribute('aria-pressed', String(narrating())); vb.setAttribute('aria-label', narrating() ? 'Turn narration off' : 'Turn narration on'); vb.title = vb.getAttribute('aria-label');
}
const ease = x => x < .5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
function demoTick(now) {
  const D = state.demo; if (D.beat == null || D.loading) return;
  const b = BEATS[D.beat];
  if (D.playing) D.elapsed = D.offset + (now - D.since) / 1000;
  b.tick?.(D.elapsed, D, b, D.P);
  if (b.id === 'layers' && !D.hov) D.hiLayer = D.tapLayer;
  if (!D.userCam && !state.pointer) {
    const c = D.cam, k = c ? ease(Math.min(1, (now - c.t0) / c.dur)) : 1;
    if (c) { state.pitch = c.from.pitch + (c.to.pitch - c.from.pitch) * k; state.dist = c.from.dist + (c.to.dist - c.from.dist) * k; }
    state.yaw = (c ? c.from.yaw + (c.to.yaw - c.from.yaw) * k : D.baseYaw) + D.elapsed * .05;
  }
  const fill = $('demoBeats').children[D.beat]?.firstElementChild; if (fill) fill.style.width = `${Math.min(100, D.elapsed / b.dur * 100)}%`;
  const done = BEATS.slice(0, D.beat).reduce((a, x) => a + x.dur, 0) + Math.min(D.elapsed, b.dur), mmss = v => `${Math.floor(v / 60)}:${String(Math.floor(v % 60)).padStart(2, '0')}`;
  $('demoTime').textContent = `${mmss(done)} / ${mmss(demoTotal())}`;
  $('demoHint').classList.toggle('on', D.elapsed > 1.8 && !D.pins.length && !!b.hint);
  if (D.playing && D.elapsed >= b.dur) {
    if (D.beat < BEATS.length - 1) demoJump(D.beat + 1, true);
    else { D.playing = false; D.elapsed = b.dur; demoBar(); $('demoEnd').hidden = false; }
  }
}
function demoHold() { const D = state.demo; speechStop(); if (D.playing) { D.playing = false; D.offset = D.elapsed; demoBar(); } }
// keynote-style change: text lifts away, the scene dissolves, then the next slide builds in
async function demoJump(i, keepPlaying = state.demo.playing) {
  const D = state.demo; if (D.loading) return; D.loading = true;
  i = Math.max(0, Math.min(BEATS.length - 1, i));
  $('demoHover').hidden = true; D.hov = null;
  const first = D.beat == null || !$('demoCard').hidden;
  if (!first) {
    $('demoHead').classList.add('out'); $('demoNotes').classList.add('out'); $('demoPins').classList.add('out'); $('demoHint').classList.remove('on');
    document.body.classList.add('demo-swap');
    await new Promise(r => setTimeout(r, 420));
  }
  try { await demoBeat(i); } finally { D.loading = false; }
  $('demoNotes').classList.remove('out'); $('demoPins').classList.remove('out');
  requestAnimationFrame(() => document.body.classList.remove('demo-swap'));
  D.playing = keepPlaying; D.since = performance.now(); D.offset = 0; $('demoEnd').hidden = true; $('demoCard').hidden = true; demoBar();
  if (D.playing && narrating()) speak(`${cleanHead(BEATS[i])}. ${BEATS[i].sub}`);
}
function demoToggle() {
  const D = state.demo; if (!D.on) return;
  if (!$('demoCard').hidden) return demoStart();
  if (!D.playing && D.beat === BEATS.length - 1 && D.elapsed >= BEATS[D.beat].dur) return demoJump(0, true);
  D.playing = !D.playing;
  if (D.playing) { D.since = performance.now(); D.offset = D.elapsed; } else { D.offset = D.elapsed; speechStop(); }
  demoBar();
}
function demoStart() { $('demoCard').hidden = true; demoJump(0, true); }

/* narration: off unless asked for; reads only the headline and its line */
const speech = 'speechSynthesis' in window ? speechSynthesis : null;
let voice = null;
const pickVoice = () => (speech?.getVoices() || []).filter(v => /^en/i.test(v.lang)).sort((a, b) => (/natural|neural|google/i.test(b.name) ? 1 : 0) - (/natural|neural|google/i.test(a.name) ? 1 : 0))[0] || null;
if (speech) speech.onvoiceschanged = () => { voice = pickVoice(); };
const narrating = () => !!speech && prefs.narrate === true;
function speak(text) { if (!speech) return; speech.cancel(); const u = new SpeechSynthesisUtterance(text); voice ||= pickVoice(); if (voice) u.voice = voice; speech.speak(u); }
function speechStop() { speech?.cancel(); }

async function demoOpen() {
  const D = state.demo; if (D.on) return;
  toggleSettings(false);
  D.saved = {model: state.model, mesh: state.mesh, info: state.info, marks: state.marks, active: state.active,
             yaw: state.yaw, pitch: state.pitch, dist: state.dist, target: state.target};
  Object.assign(D, {on: true, playing: false, beat: null, noteEls: null, pins: [], pinEls: []});
  document.body.classList.add('demo-on'); $('demo').hidden = false; $('demoCard').hidden = false; $('demoEnd').hidden = true;
  const go = $('demoCard').querySelector('.demo-go'), note = $('demoCard').querySelector('small');
  go.disabled = true; note.textContent = 'Preparing…'; el.probe.hidden = true; hint('');
  try {
    await Promise.all([...new Set(BEATS.map(b => b.part))].map(pid => demoPart(pid, BEATS.some(b => b.part === pid && b.fields))));
    await demoBeat(0); $('demoHead').classList.remove('on');
    note.textContent = 'About a minute. Tap the part as you go.'; go.disabled = false; go.focus();
  } catch (e) { note.textContent = `Could not load the scenes: ${e.message}`; }
}
function demoClose(next) {
  const D = state.demo; if (!D.on) return;
  speechStop(); D.on = false; D.playing = false; document.body.classList.remove('demo-on', 'demo-swap'); $('demo').hidden = true; $('beatTip').hidden = true;
  const s = D.saved; Object.assign(state, {model: s.model, mesh: s.mesh, info: s.info, marks: s.marks, active: s.active,
                                           yaw: s.yaw, pitch: s.pitch, dist: s.dist, target: s.target, hover: null});
  if (state.model) syncFaceTex();
  el.gl.className = ''; lastCamKey = ''; state.dirty = true;
  if (next === 'try') go(1); else renderStep();
}
function wireDemo() {
  $('demoBtn').onclick = demoOpen;
  $('demoCard').querySelector('.demo-go').onclick = demoStart;
  $('demoPlay').onclick = demoToggle;
  $('demoPrev').onclick = () => demoJump(state.demo.beat - 1);
  $('demoNext').onclick = () => demoJump(state.demo.beat + 1);
  $('demoClose').onclick = () => demoClose();
  $('demoTry').onclick = () => demoClose('try');
  $('demoAgain').onclick = () => demoJump(0, true);
  $('demoVoice').onclick = () => { prefs.narrate = !narrating(); savePrefs(); if (!narrating()) speechStop(); demoBar(); };
  addEventListener('keydown', e => {
    if (!state.demo.on || e.target.closest?.('input,select,textarea')) return;
    if (e.key === ' ' || e.key === 'k') { e.preventDefault(); demoToggle(); }
    else if (e.key === 'ArrowRight') demoJump(state.demo.beat + 1);
    else if (e.key === 'ArrowLeft') demoJump(state.demo.beat - 1);
    else if (e.key === 'Escape') demoClose();
  });
}

/* ── settings ─────────────────────────────────────────────────────────── */
function applyTheme() {
  document.body.classList.toggle('dark', prefs.theme === 'dark');
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', prefs.theme === 'dark' ? '#131518' : '#0a2f5f');
  $('titleblock').hidden = !prefs.titleblock; state.dirty = true;
}
function renderSettings() {
  const box = $('settings'), toggle = (key, title, note, on) => `
    <label class="check-row"><input type="checkbox" data-pref="${key}" ${on ? 'checked' : ''}><span><b>${title}</b><small>${note}</small></span></label>`;
  box.innerHTML = `
    <div class="settings-head"><p class="kicker">Settings</p><button class="icon-btn" id="closeSettings" aria-label="Close settings">${icon('x')}</button></div>
    <h2 class="title">How it <em>looks</em></h2>
    <div class="seg theme">${[['blueprint', 'Blueprint'], ['dark', 'Matte dark']].map(([k, n]) => `<button data-theme="${k}" aria-pressed="${prefs.theme === k}"><i class="sw sw-${k}"></i>${n}</button>`).join('')}</div>
    <div class="section">
      ${toggle('labels', 'Annotations', 'Load arrows, mount symbols and dimension callouts on the part.', prefs.labels)}
      ${toggle('contours', 'Contour lines', 'Iso-lines every 10% on stress and thickness maps.', prefs.contours)}
      ${toggle('wire', 'Mesh lines', 'The triangle mesh behind every result.', state.wire)}
      ${toggle('layers', 'Print layers', 'Animated bands along the build direction.', state.layers)}
      ${toggle('titleblock', 'Title block', 'The drawing’s part, material and sheet box.', prefs.titleblock)}
    </div>
    ${sect('connections', 'Connections', '', `<dl class="stats">
      <dt>CalculiX</dt><dd>${engineReady() ? 'ready locally' : 'not installed'}</dd>
      <dt>OpenSCAD</dt><dd>${state.openscad ? 'installed' : 'not installed'}</dd>
      <dt>MCP server</dt><dd>app/formcheck_mcp.py (preflight)</dd></dl>
      <p class="note">OpenSCAD is only needed for <b>.scad</b> uploads: those files are parametric source code, so OpenSCAD has to render them into a shape. STEP, STL, 3MF, OBJ and GLB need nothing extra.</p>`, false)}`;
  box.querySelectorAll('[data-theme]').forEach(b => b.onclick = () => { prefs.theme = b.dataset.theme; savePrefs(); applyTheme(); renderSettings(); });
  box.querySelectorAll('[data-pref]').forEach(i => i.onchange = () => {
    const k = i.dataset.pref;
    if (k === 'wire' || k === 'layers') { state[k] = i.checked; (k === 'wire' ? el.wire : el.layersBtn).setAttribute('aria-pressed', String(i.checked)); }
    else { prefs[k] = i.checked; savePrefs(); applyTheme(); }
    state.dirty = true;
  });
  box.querySelectorAll('details[data-key]').forEach(d => d.ontoggle = () => { prefs.open[d.dataset.key] = d.open; savePrefs(); });
  $('closeSettings').onclick = () => toggleSettings(false);
}
function toggleSettings(open = $('settings').hidden) {
  $('settings').hidden = !open; $('settingsBtn').setAttribute('aria-expanded', String(open));
  if (open) renderSettings();
}

/* ── boot ─────────────────────────────────────────────────────────────── */
async function boot() {
  if (!gl) { el.stageMessage.hidden = false; el.stageMessage.textContent = 'This browser cannot start WebGL 2, so the blueprint cannot be drawn.'; return; }
  applyTheme(); initGL(); wire(); resize(); requestAnimationFrame(frame);
  $('settingsBtn').onclick = () => toggleSettings();
  addEventListener('keydown', e => { if (e.key === 'Escape' && !state.demo.on && !$('settings').hidden) toggleSettings(false); });
  wireDemo();
  try {
    const [cat, st] = await Promise.all([api('/api/fc/catalog'), api('/api/fc/status')]);
    state.catalog = cat; state.openscad = st.openscad;
    state.engine = cat.default_engine || 'calculix'; updateEnginePill();
    state.analyses = new Set(['load', 'layer', 'heat']);
    if (st.state === 'running') { state.engine = st.engine || 'calculix'; updateEnginePill(); state.job = st; await selectPart(st.part); go(3); poll(); return; }
    await selectPart(new URLSearchParams(location.search).get('part') || 'cup');
    renderRail(); renderStep(); updateTitle();
  } catch (e) { el.stageMessage.hidden = false; el.stageMessage.textContent = `Cannot reach the Preflight3D server: ${e.message}`; }
}
boot();
