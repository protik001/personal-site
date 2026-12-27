{
const everyone = window.everyone = {}; // handles for testing from the console
const $ = id => document.getElementById(id), M = Model();
const cv = $('gl'), mk = $('marks'), ctx = mk.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const YEAR = 31556952, clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// The person born nearest to number n who stands in a given direction from the centre. Direction carries no meaning.
function toward(n, angle) {
  const r = Math.max(1, Math.sqrt(n) / 2), q = M.toSquare(r * Math.cos(angle), r * Math.sin(angle));
  return M.personAt(Math.round(q[0]), Math.round(q[1]));
}
PEOPLE.forEach((p, i) => { p.n = toward(M.born(p.y), i * 2.39996 + 1.1); p.pos = M.place(p.n); p.kind = 'named'; M.fixed[p.n] = p.life; });

/* ---------- time ---------- */
const load = Date.now();
const decimalYear = ms => { const d = new Date(ms), y = d.getFullYear(), a = +new Date(y, 0, 1); return y + (ms - a) / (+new Date(y + 1, 0, 1) - a); };
const NOW = clamp(decimalYear(load), 2026, M.END - .6), OVER = decimalYear(load) > M.END; // OVER: later than the figures reach
const REF = Math.floor(M.born(NOW)), RATE = (M.born(NOW + .5) - M.born(NOW - .5)) / YEAR; // births a second
const DEATHS = RATE - (M.population(NOW + .5) - M.population(NOW - .5)) / YEAR; // deaths a second: births less growth
const countNow = () => OVER ? REF : REF + (Date.now() - load) / 1000 * RATE;
let T = NOW, live = true;
const R = Math.sqrt(REF) / 2; // radius of the whole disc; one person takes one unit of the square
const radiusAt = t => Math.sqrt(M.born(t)) / 2;
const setTime = t => { T = clamp(t, -190000, NOW); live = T >= NOW - 1e-6; haze.stale = true; };

/* ---------- words for numbers ---------- */
const comma = n => Math.floor(n).toLocaleString('en-US');
function about(n) {
  if (n >= 1e11) return (n / 1e9).toFixed(1) + ' billion';
  if (n >= 9.95e8) return +(n / 1e9).toFixed(n < 1e10 ? 1 : 0) + ' billion';
  if (n >= 9.95e5) return +(n / 1e6).toPrecision(n < 1e8 ? 2 : 3) + ' million';
  return n < 10 ? '' + Math.round(n) : (+n.toPrecision(2)).toLocaleString('en-US');
}
function yearName(y) {
  if (y < -10000) return comma(Math.round(-y / 1000) * 1000) + ' BCE';
  if (y < -1000) return comma(Math.round(-y / 50) * 50) + ' BCE';
  if (y < 0) return Math.max(1, Math.round(-y / 10) * 10) + ' BCE';
  if (y < 1000) return Math.max(1, Math.round(y / 10) * 10) + ' CE';
  if (y < 1950) return '' + Math.round(y / 10) * 10;
  return '' + Math.floor(y);
}
function gap(y) {
  const s = YEAR / (M.born(y + .5) - M.born(y - .5));
  if (s < 0.8) return 'about ' + Math.round(1 / s) + ' babies were born every second';
  if (s < 90) return 'a baby was born about every ' + (s < 1.5 ? 'second' : (s < 10 ? +s.toFixed(1) : Math.round(s)) + ' seconds');
  if (s < 5400) return 'a baby was born about every ' + Math.round(s / 60) + ' minutes';
  return 'a baby was born about every ' + Math.round(s / 3600) + ' hours';
}

/* ---------- drawing ---------- */
// Ask for the graphics card, then ask again for less. Where the browser still says no, soft.js draws the same picture without it.
let gl = null, refusal = '', soft = null, grain = 1;
cv.addEventListener('webglcontextcreationerror', e => { refusal = e.statusMessage || refusal; });
// A browser that sees its graphics process crash a few times turns the graphics card off for every page. So count the
// times it has been lost here in the last day, and after the second don't touch it. This page must never be the cause.
const DAY = 864e5, losses = () => { try { return JSON.parse(localStorage.getItem('everyone.lost') || '[]').filter(t => Math.abs(Date.now() - t) < DAY); } catch (e) { return []; } };
let lostHere = 0;
const lose = () => { const l = [...losses(), Date.now()]; try { localStorage.setItem('everyone.lost', JSON.stringify(l.slice(-5))); } catch (e) {} return Math.max(l.length, ++lostHere); };
const TWICE = 'It lost the graphics card twice in a day while this page was open. This page will not ask for it again until tomorrow, in case it was the cause.';
if (losses().length > 1) refusal = TWICE;
else for (const [kind, want] of [['webgl', { antialias: false, alpha: false, powerPreference: 'high-performance' }], ['webgl', { antialias: false, alpha: false }], ['webgl2'], ['experimental-webgl']]) {
  try { gl = gl || cv.getContext(kind, want); } catch (e) { refusal = refusal || e.message; }
}
let W = 1, H = 1, dpr = 1;
const cam = { x: 0, y: 0, p: 1, rot: 0.5, sx: 0, sy: 0 }; // p: css pixels per unit; sx, sy: shift of the centre
const MAXP = 80;
const fit = r => Math.min(W * .47, H * (W < H ? .4 : .52)) / r;
const tilt = () => { const far = clamp(1 - Math.log(cam.p / fit(R)) / Math.log(60), 0, 1); return (W < H ? .64 : .98) * far * far * (3 - 2 * far); };

const SHARED = `
precision highp float;
uniform vec2 uRot,uTilt,uHalf,uShift;uniform float uF,uP;
vec4 project(vec2 u,float z){
 vec2 d=u*uP;d=vec2(d.x*uRot.x-d.y*uRot.y,d.x*uRot.y+d.y*uRot.x);
 float y=d.y*uTilt.x-z*uTilt.y,e=d.y*uTilt.y+z*uTilt.x,s=uF/max(uF+e,uF*.05);
 return vec4((vec2(d.x,y)*s+uShift)/uHalf,0.,s);}
`;
const VS = SHARED + `
attribute vec4 a;attribute vec3 b; // a: place, then the person's number as (n / 65536, n % 65536); b: year of death, died a child, seed
uniform vec2 uOff;uniform vec2 uCut;uniform float uT,uAlpha,uSize,uThick,uKids,uTime,uAll,uLive,uDpr;
varying vec3 c;varying float big;
void main(){
 float s1=fract(b.z*917.31),s2=fract(b.z*53.77);
 vec4 q=project(uOff+a.xy,(s1-.5)*uThick);
 float since=(uCut.x-a.z)*65536.+(uCut.y-a.w),born=a.z<uCut.x||(a.z==uCut.x&&a.w<=uCut.y)?1.:0.,alive=step(uT,b.x)*born,f=clamp(a.z*65536./uAll,0.,1.);
 vec3 dead=mix(vec3(.74,.27,.17),vec3(.74,.38,.36),smoothstep(0.,.5,f));
 dead=mix(dead,vec3(.58,.46,.60),smoothstep(.45,.95,f))*(.62+.42*s2);
 vec3 lit=mix(vec3(1.,.74,.42),vec3(1.,.95,.84),s2)*(1.25+.14*sin(uTime*(1.+s1*2.)+s2*40.));
 vec3 k=mix(dead,lit,alive);
 vec3 kid=vec3(.50,.80,1.);
 k=mix(k,mix(k*.22,kid,b.y*(1.-alive)),uKids);
 float fresh=uLive*exp(-max(since,0.)*.45)*born;
 k+=fresh*vec3(1.,.9,.7)*1.2;
 c=k*uAlpha*born;
 float w=uSize*(1.+fresh*1.1)*mix(1.,q.w,.7);
 big=smoothstep(5.*uDpr,16.*uDpr,w);
 gl_PointSize=born>0.?w:0.;gl_Position=vec4(q.xy,0.,1.);
}`;
const FS = `
precision mediump float;varying vec3 c;varying float big;
void main(){float r=length(gl_PointCoord-.5)*2.;if(r>1.)discard;
 float dot_=pow(1.-r,1.3),e=1.-r;
 float flame=exp(-r*r*46.)*1.25+exp(-r*r*9.)*.34*e+.10*e*e;
 float v=mix(dot_,flame,big);gl_FragColor=vec4(c*v+vec3(1.,.95,.88)*pow(dot(c,vec3(.36)),2.2)*exp(-r*r*60.)*big,1.);}`;
const VQ = SHARED + `attribute vec2 v;uniform vec2 uCam;uniform float uSpan;varying vec2 w;
void main(){w=v*uSpan;gl_Position=vec4(project(w-uCam,0.).xy,0.,1.);
 vec4 q=project(w-uCam,0.);gl_Position=vec4(q.xy/q.w,0.,1./q.w);}`;
const FQ = `precision highp float;varying vec2 w;uniform float uR,uAllR,uPx,uFade,uKids;uniform sampler2D uTex;
void main(){float r=length(w),f=r/uAllR;vec3 o=vec3(0.);
 vec3 d=mix(vec3(.30,.085,.07),vec3(.28,.095,.13),smoothstep(0.,.7,f));d=mix(d,vec3(.19,.12,.25),smoothstep(.65,1.,f));
 float in_=1.-smoothstep(uR-uPx,uR+uPx,r),a=texture2D(uTex,vec2(clamp(r/uR,0.,1.),.5)).r;
 o+=in_*(d*.40*(1.-uKids*.6)+vec3(.85,.50,.22)*a*.36*(1.-uKids*.7));
 float x=(r-uR)/uAllR;
 float edge=exp(-abs(r-uR)/(uPx*1.4));o+=vec3(1.,.82,.55)*edge*.34*(1.-uKids*.6);
 o+=vec3(.95,.50,.30)*step(0.,x)*(exp(-x*26.)*.20+exp(-x*7.)*.10)*(1.-uKids*.6)*smoothstep(.0,.08,uR/uAllR);
 gl_FragColor=vec4(o*uFade,1.);}`;
let P, B, quad;
function program(vs, fs) {
  const p = gl.createProgram(); let log = '';
  for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o);
    if (!gl.getShaderParameter(o, gl.COMPILE_STATUS) && !gl.isContextLost()) log += gl.getShaderInfoLog(o) || 'a shader did not compile. ';
    gl.attachShader(p, o);
  }
  gl.linkProgram(p);
  if (!gl.isContextLost() && (log || !gl.getProgramParameter(p, gl.LINK_STATUS))) throw new Error((log + (gl.getProgramInfoLog(p) || '')).trim() || 'a program did not link');
  const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
  for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i); u[a.name] = gl.getUniformLocation(p, a.name); }
  return { p, u };
}
const haze = { stale: true, made: 0, px: new Uint8Array(512 * 4) };
function setup() {
  P = program(VS, FS); B = program(VQ, FQ);
  P.a = gl.getAttribLocation(P.p, 'a'); P.b = gl.getAttribLocation(P.p, 'b'); B.v = gl.getAttribLocation(B.p, 'v');
  quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  haze.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, haze.tex);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); gl.disable(gl.DEPTH_TEST);
  haze.stale = true;
}
// Share of each ring still alive at T, for the soft glow under the points.
function updateHaze() {
  const n = M.born(T);
  for (let i = 0; i < 512; i++) {
    const m = Math.max(1, (i / 511) ** 2 * n), y = M.yearOf(m), age = T - y;
    let s = 0;
    if (age < 105) { for (let k = 0; k < 24; k++) if (M.lifespan(Math.floor(m) + k * 7919, y) > age) s++; }
    haze.px[i * 4] = s / 24 * 255; haze.px[i * 4 + 3] = 255;
  }
  haze.stale = false; haze.made++;
  if (soft) return;
  gl.bindTexture(gl.TEXTURE_2D, haze.tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, haze.px);
}

/* ---------- tiles, made in a worker where there is one ---------- */
const tiles = new Map();
let waiting = 0, worker = null, frame = 0;
try {
  worker = new Worker(URL.createObjectURL(new Blob([`const M=(${Model})();Object.assign(M.fixed,${JSON.stringify(M.fixed)});onmessage=e=>{const [k,L,x,y,r]=e.data,t=M.tile(L,x,y,r);postMessage([k,t],[t.data.buffer])}`], { type: 'text/javascript' })));
  worker.onmessage = e => { waiting--; keep(e.data[0], e.data[1]); };
  worker.onerror = () => { worker = null; waiting = 0; for (const [k, t] of tiles) if (!t.buf) tiles.delete(k); };
} catch (e) { worker = null; }
function keep(k, t) {
  const o = tiles.get(k); if (!o) return;
  o.count = t.count; o.cx = t.cx; o.cy = t.cy; o.since = performance.now();
  if (soft) { o.buf = soft.take(t, REF); return; }
  o.buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, o.buf); gl.bufferData(gl.ARRAY_BUFFER, t.data, gl.STATIC_DRAW);
}
function unproject(px, py) {
  const a = tilt(), c = Math.cos(a), s = Math.sin(a), F = 1.7 * Math.max(W, H);
  const X = px - W / 2 - cam.sx, Y = H / 2 - py - cam.sy, den = Math.max(F * c - Y * s, F * .08), y = Y * F / den, x = X * (F + y * s) / F;
  const cr = Math.cos(cam.rot), sr = Math.sin(cam.rot);
  return [cam.x + (x * cr + y * sr) / cam.p, cam.y + (-x * sr + y * cr) / cam.p];
}
function toScreen(x, y) {
  const a = tilt(), c = Math.cos(a), s = Math.sin(a), F = 1.7 * Math.max(W, H);
  const dx = (x - cam.x) * cam.p, dy = (y - cam.y) * cam.p, cr = Math.cos(cam.rot), sr = Math.sin(cam.rot);
  const u = dx * cr - dy * sr, v = dx * sr + dy * cr, k = F / Math.max(F + v * s, F * .05);
  return [W / 2 + cam.sx + u * k, H / 2 - cam.sy - v * c * k];
}
const DENSE = (devicePixelRatio || 1) > 1.5 ? 1.75 : 2.3;
let sparse = DENSE, finest = 0; // smallest spacing, in css pixels, at which a level starts to show
function visibleTiles() {
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const p = unproject(W * i / 8, H * j / 8), q = M.toSquare(p[0], p[1]);
    x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
  }
  const mx = (x1 - x0) * .08 + 2, my = (y1 - y0) * .08 + 2, k = Math.ceil(R) + 40;
  x0 = clamp(x0 - mx, -k, k); x1 = clamp(x1 + mx, -k, k); y0 = clamp(y0 - my, -k, k); y1 = clamp(y1 + my, -k, k);
  finest = clamp(Math.floor(Math.log2(sparse / cam.p)) + 1, 0, M.TOP);
  const list = [];
  for (let L = M.TOP; L >= finest; L--) {
    const span = M.SIZE * 2 ** L, a = L === M.TOP ? 1 : clamp(Math.log2(2 ** L * cam.p / sparse), 0, 1);
    for (let tx = Math.floor((x0 + M.OFF) / span); tx <= Math.floor((x1 + M.OFF) / span); tx++)
      for (let ty = Math.floor((y0 + M.OFF) / span); ty <= Math.floor((y1 + M.OFF) / span); ty++) list.push([L, tx, ty, a]);
  }
  return list;
}
function ask(list) {
  const t0 = performance.now();
  for (const [L, x, y] of list) {
    const k = L + '/' + x + '/' + y, t = tiles.get(k);
    if (t) { t.used = frame; continue; }
    if (worker) { if (waiting >= 16) continue; waiting++; tiles.set(k, { used: frame }); worker.postMessage([k, L, x, y, REF]); }
    else if (performance.now() - t0 < 6) { tiles.set(k, { used: frame }); keep(k, M.tile(L, x, y, REF)); }
  }
  const most = soft ? 240 : 420;
  if (tiles.size > most) for (const [k, t] of tiles) if (t.buf && t.used < frame - 60) { if (!soft) gl.deleteBuffer(t.buf); tiles.delete(k); if (tiles.size < most * .75) break; }
}
let kids = 0, kidsTo = 0;
function draw(now) {
  frame++;
  const a = tilt(), F = 1.7 * Math.max(W, H) * dpr, list = visibleTiles();
  ask(list);
  const fade = 1 - clamp(Math.log(cam.p / fit(R)) / Math.log(500), 0, 1);
  if (fade > 0 && haze.stale) updateHaze();
  if (soft) {
    const ready = []; for (const [L, x, y, al] of list) { const t = tiles.get(L + '/' + x + '/' + y); if (t && t.buf && t.count) ready.push([t, al * Math.min(1, (now - t.since) / 350 + .02)]); }
    return soft.draw({ cam, tilt: a, R, R1: live ? R : radiusAt(T), T: live ? NOW : T, cut: live ? countNow() : M.born(T), live, kids, fade, haze, tiles: ready, time: calm ? 0 : now / 1000 % 1000, size: clamp(cam.p * 1.15, grain * dpr > 1.5 ? 1.85 : 2.2, 74) });
  }
  gl.viewport(0, 0, cv.width, cv.height); gl.clearColor(.082, .039, .098, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  const common = q => {
    gl.useProgram(q.p);
    gl.uniform2f(q.u.uRot, Math.cos(cam.rot), Math.sin(cam.rot)); gl.uniform2f(q.u.uTilt, Math.cos(a), Math.sin(a));
    gl.uniform2f(q.u.uHalf, W * dpr / 2, H * dpr / 2); gl.uniform2f(q.u.uShift, cam.sx * dpr, cam.sy * dpr);
    gl.uniform1f(q.u.uF, F); gl.uniform1f(q.u.uP, cam.p * dpr); gl.uniform1f(q.u.uKids, kids);
  };
  if (fade > 0) {
    common(B); gl.bindTexture(gl.TEXTURE_2D, haze.tex);
    gl.uniform2f(B.u.uCam, cam.x, cam.y); gl.uniform1f(B.u.uSpan, R * 1.55); gl.uniform1f(B.u.uAllR, R);
    gl.uniform1f(B.u.uR, live ? R : radiusAt(T)); gl.uniform1f(B.u.uPx, 1.1 / cam.p); gl.uniform1f(B.u.uFade, fade);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(B.v); gl.vertexAttribPointer(B.v, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disableVertexAttribArray(B.v);
  }
  common(P);
  const far = Math.sin(a);
  gl.uniform1f(P.u.uT, live ? NOW : T); { const n = live ? countNow() : M.born(T), h = Math.floor(n / 65536); gl.uniform2f(P.u.uCut, h, n - h * 65536); } gl.uniform1f(P.u.uAll, REF);
  gl.uniform1f(P.u.uSize, clamp(cam.p * 1.15, dpr > 1.5 ? 1.85 : 2.2, 74) * dpr); gl.uniform1f(P.u.uThick, R * cam.p * dpr * .10 * far);
  gl.uniform1f(P.u.uTime, calm ? 0 : now / 1000 % 1000); gl.uniform1f(P.u.uLive, live ? 1 : 0); gl.uniform1f(P.u.uDpr, dpr);
  gl.enableVertexAttribArray(P.a); gl.enableVertexAttribArray(P.b);
  for (const [L, x, y, al] of list) {
    const t = tiles.get(L + '/' + x + '/' + y); if (!t || !t.buf || !t.count) continue;
    gl.uniform2f(P.u.uOff, t.cx - cam.x, t.cy - cam.y);
    gl.uniform1f(P.u.uAlpha, al * Math.min(1, (now - t.since) / 350 + .02));
    gl.bindBuffer(gl.ARRAY_BUFFER, t.buf);
    gl.vertexAttribPointer(P.a, 4, gl.FLOAT, false, 28, 0); gl.vertexAttribPointer(P.b, 3, gl.FLOAT, false, 28, 16);
    gl.drawArrays(gl.POINTS, 0, t.count);
  }
  gl.disableVertexAttribArray(P.a); gl.disableVertexAttribArray(P.b);
}

/* ---------- named lights ---------- */
let mine = [];
const saveMine = () => { try { localStorage.setItem('everyone.mine', JSON.stringify(mine.map(({ name, y, n }) => ({ name, y, n })))); } catch (e) {} };
try { mine = (JSON.parse(localStorage.getItem('everyone.mine')) || []).filter(m => m && Number.isFinite(m.n) && m.n > 0 && m.n <= REF && Number.isFinite(m.y)).map(m => ({ name: String(m.name), y: m.y, n: m.n, kind: 'mine', pos: M.place(m.n) })); } catch (e) {}
let picked = null, marksOn = false, hover = null, hits = [];
function drawMarks() {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H); hits = [];
  const on = n => n <= (live ? countNow() : M.born(T));
  ctx.lineWidth = 1.5; ctx.font = '500 16px "Alegreya Sans",sans-serif'; ctx.textBaseline = 'middle';
  const all = [...(marksOn ? mine : []), ...(marksOn ? PEOPLE : [])].filter(m => on(m.n));
  if (picked && !all.includes(picked)) all.unshift(picked);
  const kin = marksOn ? mine.filter(m => on(m.n)).sort((a, b) => a.y - b.y) : [];
  if (kin.length > 1) {
    ctx.strokeStyle = 'rgba(255,212,138,.6)'; ctx.beginPath();
    kin.forEach((m, i) => { const s = toScreen(...m.pos); i ? ctx.lineTo(...s) : ctx.moveTo(...s); }); ctx.stroke();
  }
  const boxes = [], far = cam.p < fit(R) * 3, most = far ? (W < 820 ? 9 : 18) : 99;
  all.sort((a, b) => (b === picked) - (a === picked) || (b === hover) - (a === hover) || (b.kind === 'mine') - (a.kind === 'mine'));
  const seen = all.map(m => [...toScreen(...m.pos), m]).filter(s => s[0] > -40 && s[0] < W + 40 && s[1] > -40 && s[1] < H + 40);
  for (const [x, y, m] of seen) {
    const r = m === picked ? clamp(cam.p * .42, 9, 30) : clamp(cam.p * .4, far && m.kind !== 'mine' ? 3.5 : 5, 26);
    ctx.strokeStyle = m.kind === 'mine' ? '#ffd48a' : m === picked || m === hover ? '#fff' : far ? 'rgba(251,240,226,.6)' : 'rgba(251,240,226,.8)';
    if (m.kind === 'mine') { // The lights you add are always lit. The odds don't get a say about your own family.
      const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, '#fffaf0'); g.addColorStop(.22, 'rgba(255,232,180,.95)'); g.addColorStop(.5, 'rgba(255,190,90,.3)'); g.addColorStop(1, 'rgba(255,170,70,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
    }
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.stroke();
    if (m.name) hits.push([x, y, m]);
    if (!m.name) continue;
    const w = ctx.measureText(m.name).width, left = x + r + 8 + w > W - 8, bx = left ? x - r - 6 - w : x + r + 6;
    const box = [bx - 4, y - 11, bx + w + 4, y + 11];
    if (m !== picked && m !== hover && (boxes.length >= most || boxes.some(b => b[0] < box[2] && b[2] > box[0] && b[1] < box[3] && b[3] > box[1]) || seen.some(s => s[2] !== m && s[0] > box[0] - 6 && s[0] < box[2] + 6 && s[1] > box[1] - 3 && s[1] < box[3] + 3))) continue;
    boxes.push(box);
    ctx.lineJoin = 'round'; ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(21,10,25,.85)'; ctx.strokeText(m.name, bx, y); ctx.lineWidth = 1.5;
    ctx.fillStyle = m.kind === 'mine' ? '#ffd48a' : '#fbf0e2'; ctx.fillText(m.name, bx, y);
  }
}

/* ---------- moving about ---------- */
let chasing = false, flight = null, sweep = null, shiftTo = [0, 0], idle = 0;
const ease = t => t < .5 ? 4 * t * t * t : 1 - (2 - 2 * t) ** 3 / 2;
// Smooth zooming and panning after van Wijk and Nuij.
function fly(x, y, p, then) {
  const S = Math.min(W, H), w0 = S / cam.p, w1 = S / p, ux = x - cam.x, uy = y - cam.y, u1 = Math.hypot(ux, uy), rho = 1.3, r2 = rho * rho;
  let at, len; chasing = false; sweep = null;
  if (u1 < w0 * 1e-3 && u1 < w1 * .5) { const k = Math.sign(w1 - w0) || 1; len = Math.abs(Math.log(w1 / w0)) / rho; at = s => [s / (len || 1), w0 * Math.exp(k * rho * s)]; }
  else {
    const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * u1 * u1) / (2 * w0 * r2 * u1), b1 = (w1 * w1 - w0 * w0 - r2 * r2 * u1 * u1) / (2 * w1 * r2 * u1);
    const g = b => b > 0 ? -Math.log(Math.sqrt(b * b + 1) + b) : Math.log(Math.sqrt(b * b + 1) - b), r0 = g(b0), r1 = g(b1);
    len = (r1 - r0) / rho;
    at = s => [w0 / (r2 * u1) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)), w0 * Math.cosh(r0) / Math.cosh(rho * s + r0)];
  }
  const x0 = cam.x, y0 = cam.y, ms = calm || everyone.hold ? 1 : clamp(len * 620, 900, 8500);
  flight = { t0: performance.now(), ms, step(k) { const [u, w] = at(ease(k) * len); cam.p = S / w; cam.x = x0 + ux * u; cam.y = y0 + uy * u; if (k >= 1) { cam.x = x; cam.y = y; cam.p = p; } }, then };
}
const flyTo = (pos, p, then) => fly(pos[0], pos[1], p, then);
const home = (r = R) => fly(0, 0, fit(r));
// Move time so that the edge of the disc travels at an even pace.
function sweepTo(t, ms, follow, then, wait = 0) {
  const a = radiusAt(T), b = radiusAt(t); flight = null; chasing = false;
  if (calm) { setTime(t); if (follow) { cam.x = cam.y = 0; cam.p = follow(b); } if (then) then(); return; }
  const p0 = cam.p, x0 = cam.x, y0 = cam.y;
  sweep = { t0: performance.now() + wait, ms: everyone.hold ? 1 : ms, step(k) {
    const e = ease(k), r = a + (b - a) * e, n = (2 * r) ** 2;
    setTime(k >= 1 ? t : Math.min(t > T ? t : NOW, M.yearOf(Math.max(2, n))));
    if (follow) { const s = Math.min(1, k * 4); cam.x = x0 * (1 - s); cam.y = y0 * (1 - s); cam.p = p0 * (follow(b) / p0) ** e; }
  }, then };
}
const stop = () => { flight = sweep = null; chasing = false; };
// Go to the newest light and keep up with it as more arrive.
function chase(p) {
  const at = s => M.place(Math.floor(countNow() + s * RATE));
  flyTo(at(0), p); flyTo(at(flight.ms / 1000), p, () => { chasing = true; });
}

// Whether the visitor may steer: always, except while the walk itself is moving through time.
function free() { if (mode === 'intro') explore(); $('hint').hidden = true; return !(mode === 'walk' && sweep); }
const fingers = new Map();
let grab = null, moved = 0, pinch = 0, vel = null, stirred = 0;
const zoomAt = (px, py, k) => { const a = unproject(px, py); stirred = performance.now(); cam.p = clamp(cam.p * k, fit(R) * .7, MAXP); const b = unproject(px, py); cam.x += a[0] - b[0]; cam.y += a[1] - b[1]; keepIn(); };
function keepIn() { const r = Math.hypot(cam.x, cam.y), m = R * 1.02; if (r > m) { cam.x *= m / r; cam.y *= m / r; } }
const middle = () => { const f = [...fingers.values()]; return [(f[0][0] + f[f.length - 1][0]) / 2, (f[0][1] + f[f.length - 1][1]) / 2]; };
cv.addEventListener('pointerdown', e => {
  cv.setPointerCapture(e.pointerId); fingers.set(e.pointerId, [e.clientX, e.clientY]); flight = null; chasing = false; vel = null;
  if (fingers.size === 1) moved = 0;
  if (fingers.size === 2) { const f = [...fingers.values()]; pinch = Math.hypot(f[0][0] - f[1][0], f[0][1] - f[1][1]); moved = 99; }
  grab = unproject(...middle()); cv.classList.add('drag');
});
cv.addEventListener('pointermove', e => {
  const f = fingers.get(e.pointerId);
  if (!f) { if (marksOn) { const h = hitAt(e.clientX, e.clientY, 14); hover = h; cv.style.cursor = h ? 'pointer' : ''; } return; }
  moved += Math.hypot(e.clientX - f[0], e.clientY - f[1]); fingers.set(e.pointerId, [e.clientX, e.clientY]);
  if (moved < 6 || !free()) return;
  const c = middle();
  if (fingers.size === 2) { const g = [...fingers.values()], d = Math.hypot(g[0][0] - g[1][0], g[0][1] - g[1][1]); cam.p = clamp(cam.p * d / (pinch || d), fit(R) * .7, MAXP); pinch = d; }
  const p = unproject(...c), x0 = cam.x, y0 = cam.y;
  cam.x += grab[0] - p[0]; cam.y += grab[1] - p[1]; keepIn();
  if (fingers.size === 1) vel = [(cam.x - x0) * cam.p, (cam.y - y0) * cam.p, performance.now()];
});
const lift = e => {
  if (!fingers.delete(e.pointerId)) return;
  if (fingers.size) { grab = unproject(...middle()); vel = null; return; }
  cv.classList.remove('drag');
  if (e.type === 'pointerup' && moved < 8) tap(e.clientX, e.clientY);
  else if (!vel || performance.now() - vel[2] > 60 || calm) vel = null;
};
cv.addEventListener('pointerup', lift); cv.addEventListener('pointercancel', lift);
cv.addEventListener('wheel', e => { e.preventDefault(); if (!free()) return; flight = null; chasing = false; zoomAt(e.clientX, e.clientY, Math.exp(-clamp(e.deltaY * (e.deltaMode ? 20 : 1), -120, 120) * (e.ctrlKey ? .01 : .0028))); }, { passive: false });
// Safari on a Mac tells a page about a pinch on the trackpad in its own way.
let spread = 1;
cv.addEventListener('gesturestart', e => { e.preventDefault(); spread = 1; });
cv.addEventListener('gesturechange', e => { e.preventDefault(); if (fingers.size || !free()) return; flight = null; chasing = false; zoomAt(e.clientX, e.clientY, e.scale / spread); spread = e.scale; });
const hitAt = (x, y, r) => { let best = null, d = r; for (const h of hits) { const q = Math.hypot(h[0] - x, h[1] - y); if (q < d) { d = q; best = h[2]; } } return best; };
function tap(x, y) {
  if (mode !== 'explore') return;
  $('hint').hidden = true;
  const h = hitAt(x, y, 22); if (h) return open(h);
  const p = unproject(x, y);
  if (cam.p < 7) { if (Math.hypot(...p) < R * 1.05) { const s = sweep; fly(p[0], p[1], Math.min(cam.p * 14, 46)); sweep = s; } return; }
  const q = M.toSquare(p[0], p[1]), X = Math.round(q[0]), Y = Math.round(q[1]), last = live ? countNow() : M.born(T);
  let best = null, d = 1.6;
  for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) {
    const n = M.personAt(X + i, Y + j); if (n > last) continue;
    const s = M.placeCell(X + i, Y + j), e = Math.hypot(s[0] - p[0], s[1] - p[1]); if (e < d) { d = e; best = n; }
  }
  if (best) open(known(best));
}
const known = n => PEOPLE.find(p => p.n === n) || mine.find(m => m.n === n) || { n, pos: M.place(n), kind: 'anyone' };
// Keys. They work wherever the focus is, except in a field, and leave Enter and the space bar to buttons.
function steer(e) {
  const d = { ArrowLeft: [-90, 0], ArrowRight: [90, 0], ArrowUp: [0, -90], ArrowDown: [0, 90] }[e.key], onDisc = document.activeElement === cv, open = panels.some(p => !$(p).hidden);
  if (d && open && !onDisc) { // reading a card: left and right turn the page, up and down scroll it
    const b = d[0] && !$('card').hidden && $(d[0] < 0 ? 'earlier' : 'later'); if (!b) return; b.click();
  } else if (d) { flight = null; chasing = false; stirred = performance.now(); const p = unproject(W / 2 + cam.sx + d[0], H / 2 - cam.sy + d[1]); cam.x = p[0]; cam.y = p[1]; keepIn(); }
  else if (e.key === '+' || e.key === '=') zoomBy(2.4); else if (e.key === '-' || e.key === '_') zoomBy(1 / 2.4);
  else if (e.key === 'Enter' && onDisc) tap(W / 2 + cam.sx, H / 2 - cam.sy); else return;
  e.preventDefault();
}
addEventListener('keydown', e => {
  if (e.defaultPrevented) return;
  if (e.key === 'Escape') { if (panels.some(p => !$(p).hidden)) close(); else if (mode === 'walk') leave(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
  if (mode === 'explore') steer(e);
  else if (mode === 'walk' && !$('story').hidden && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { $(e.key === 'ArrowRight' ? 'next' : 'back').click(); e.preventDefault(); }
});
const zoomBy = k => { const s = sweep; fly(cam.x, cam.y, clamp(cam.p * k, fit(R), MAXP)); sweep = s; };
$('zin').onclick = () => zoomBy(4); $('zout').onclick = () => zoomBy(1 / 4);

/* ---------- panels ---------- */
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text != null) e.textContent = text; if (cls) e.className = cls; return e; };
const panels = ['card', 'you', 'about'];
let returnTo = null, mode = 'intro', arrived = false;
function show(id) {
  if (id && !panels.some(p => !$(p).hidden)) returnTo = document.activeElement;
  for (const p of panels) $(p).hidden = p !== id;
  $('intro').hidden = mode !== 'intro' || !!id; $('story').hidden = mode !== 'walk' || !!id;
  if (id) { $(id).scrollTop = 0; const h = $(id).querySelector('h2'); h.tabIndex = -1; h.focus({ preventScroll: true }); }
  aim();
}
function close() {
  picked = null; chasing = false; arrived = false; show(null); setHash('');
  if (returnTo && returnTo.isConnected && returnTo.offsetParent) returnTo.focus({ preventScroll: true }); returnTo = null;
}
let hash = '';
const setHash = h => { if (h === hash) return; hash = h; try { location.replace('#' + h); } catch (e) {} };
const WIDE = matchMedia('(min-width:820px) and (min-height:601px)'), LAND = matchMedia('(orientation:landscape) and (max-height:600px)');
// The opening screen: how much room there is above the title, and the size at which the whole disc fits in it.
const room = () => $('intro').querySelector('h1').getBoundingClientRect().top;
const opening = () => fit(R) * (W < H ? 1 : LAND.matches ? .88 : clamp((room() / 2 - 8) / (fit(R) * R * .6), .5, .88));
// Keep the light you are looking at clear of whatever panel is open.
function aim() {
  const p = ['story', ...panels].map($).find(e => !e.hidden);
  if (!$('intro').hidden) shiftTo = LAND.matches ? [W * .22, 0] : [0, H / 2 - (W < H ? (room() + 62) / 2 : room() / 2 + 6)];
  else if (!p) shiftTo = [0, LAND.matches ? H * .16 : W < 820 ? H * .05 : H * .06];
  else if (LAND.matches || (WIDE.matches && p.id !== 'story')) shiftTo = [p.offsetWidth / 2, 0];
  else shiftTo = [0, Math.min(p.offsetHeight, H * .62) / 2];
}
for (const x of document.querySelectorAll('.x')) x.onclick = close;

function open(m, stay) {
  const c = $('card'), y = m.kind === 'named' ? m.y : M.yearOf(m.n); picked = m;
  if (y > T) setTime(NOW);
  c.replaceChildren();
  const x = el('button', '×', 'x'); x.setAttribute('aria-label', 'Close'); x.onclick = close; c.append(x);
  if (m.kind !== 'mine') { const s = el('button', null, 'x send'); s.setAttribute('aria-label', 'Share'); s.innerHTML = SEND; s.onclick = () => share(m, s); c.append(s); }
  const row = el('div', null, 'row'), act = (t, f, main) => { const b = el('button', t, main ? 'main' : ''); b.onclick = f; row.append(b); return b; };
  if (m.kind === 'named') {
    c.append(el('h2', m.name), el('p', m.at + '. ' + m.when + '.', 'date'), el('p', m.text));
    if (m.quote) { const q = el('blockquote', '“' + m.quote.replace(/“/g, '‘').replace(/”/g, '’') + '”'); q.append(el('cite', m.by)); c.append(q); }
    c.append(el('p', m.doubt, 'small'));
    const s = el('p', 'Sources: ', 'small'); m.src.forEach((l, i) => { const a = el('a', l[0]); a.href = l[1]; a.rel = 'noopener'; a.target = '_blank'; s.append(i ? ', ' : '', a); }); c.append(s);
    if (where && m.region !== where) where = '';
    const some = among(), i = some.indexOf(m), n = some.length; last = m;
    act('Earlier', () => open(some[(i + n - 1) % n])).id = 'earlier'; act('Later', () => open(some[(i + 1) % n]), 1).id = 'later'; act('All of them', list);
    setHash(m.id);
  } else if (m.kind === 'mine') {
    const before = m.n - 1, since = countNow() - m.n, share = before / countNow() * 100;
    c.append(el('h2', m.name), el('p', 'Born in ' + m.y, 'date'));
    c.append(el('p', 'Somewhere near number ' + comma(Math.round(m.n / 1e6) * 1e6) + '.'));
    c.append(el('p', 'About ' + about(before) + ' people came first. That is ' + share.toFixed(1) + '% of everyone. ' + (since > 1e6 ? 'About ' + about(since) + ' more have been born since.' : 'Hardly anyone has been born since.')));
    c.append(el('p', 'There were about ' + about(M.population(m.y + .5)) + ' people alive that year, and ' + gap(m.y + .5) + '.'));
    c.append(el('p', 'The ring is right for the year, give or take the uncertainty in the count. The exact spot is arbitrary.', 'small'));
    { const b = el('button', 'Make a picture to share', 'wide'); b.onclick = () => picture(m); c.append(b); }
    act('Add someone', you, 1); act(mine.length > 1 ? 'See us together' : 'See it from outside', () => {
      picked = null; show(null); if (mine.length < 2) return home();
      const X = mine.map(o => o.pos[0]), Y = mine.map(o => o.pos[1]), a = Math.min(...X), b = Math.max(...X), c = Math.min(...Y), d = Math.max(...Y);
      fly((a + b) / 2, (c + d) / 2, clamp(Math.min(W, H * .6) * .62 / Math.max(b - a, d - c, 1), fit(R), 40));
    }); setHash('');
  } else {
    const life = M.lifespan(m.n, y), died = y + life, alive = died > NOW;
    c.append(el('h2', 'Number ' + comma(m.n)), el('p', (m.n > 2 ? 'Born around ' : '') + yearName(y), 'date'));
    if (m.n <= 2) c.append(el('p', 'The count starts with two people because arithmetic has to start with something. There was no first person. There was a long, slow change, and nobody in it would have noticed.'));
    else {
    c.append(el('p', y < -150000 ? 'How many people were alive then is anyone’s guess.' : 'About ' + about(M.population(y)) + ' people were alive' + (y > -7990 ? ', and ' + gap(y) : '') + '.'));
    c.append(el('p', alive ? 'In this picture they are alive now.' : life < 1 ? 'In this picture they died before their first birthday.' : life < 15 ? 'In this picture they died as a child, aged ' + Math.floor(life) + '.' : 'In this picture they lived to about ' + Math.round(life) + '.'));
    c.append(el('p', y > 1950 ? 'That is a draw from the odds of the time. This page doesn’t know who they are.' : 'That is a draw from the odds of the time. Who they really were is not known.', 'small'));
    }
    act('Someone else', anyone, 1); setHash('light-' + m.n);
  }
  if (arrived) { act('What is this?', () => { arrived = false; show('about'); }); arrived = false; }
  c.append(row); show('card');
  if (!stay) flyTo(m.pos, W < 820 ? 40 : 46);
  chime(m.n);
}
/* ---------- sharing ---------- */
const SITE = 'https://protik.info/everyone';
const SEND = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V3M7.5 7L12 3l4.5 4M5 12v7a2 2 0 002 2h10a2 2 0 002-2v-7"/></svg>';
async function share(m, b) {
  const url = SITE + (m.kind === 'named' ? '/' + m.id : '#light-' + m.n), title = m.kind === 'named' ? m.name : 'Number ' + comma(m.n);
  try { if (navigator.share) { await navigator.share({ title: title + ' | Everyone', url }); return; } } catch (e) { if (e.name === 'AbortError') return; }
  let t = 'Link copied'; try { await navigator.clipboard.writeText(url); } catch (e) { t = url; }
  $('card').querySelectorAll('.said').forEach(e => e.remove()); const p = el('p', t, 'said small'); p.setAttribute('role', 'status'); b.parentNode.querySelector('.date').after(p);
}
// A picture of the whole disc with one light marked. It is drawn here and goes nowhere unless the visitor sends it.
function paint(m) {
  const c = el('canvas'), g = c.getContext('2d'), X = 540, Y = 505, r = 425; c.width = 1080; c.height = 1350;
  g.fillStyle = '#150a19'; g.fillRect(0, 0, 1080, 1350);
  const glow = (r0, r1, stops) => { const f = g.createRadialGradient(X, Y, r0, X, Y, r1); stops.forEach(([k, s]) => f.addColorStop(k, s)); g.fillStyle = f; g.beginPath(); g.arc(X, Y, r1, 0, 7); g.fill(); };
  glow(r * .97, r * 1.25, [[0, 'rgba(242,128,76,.42)'], [.25, 'rgba(242,128,76,.13)'], [1, 'rgba(242,128,76,0)']]);
  glow(0, r, [[0, '#32161c'], [.65, '#2f1726'], [.96, '#241a36'], [1, '#6a4034']]);
  g.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 60000; i++) {
    const n = 1 + Math.floor((i + Math.random()) / 60000 * (REF - 1)), y = M.yearOf(n), p = M.place(n), f = n / REF;
    g.fillStyle = y + M.lifespan(n, y) > NOW ? 'rgba(255,214,150,.9)' : f < .6 ? 'rgba(190,80,62,.5)' : f < .85 ? 'rgba(168,92,104,.5)' : 'rgba(146,118,156,.5)';
    g.fillRect(X + p[0] / R * r, Y - p[1] / R * r, 1.7, 1.7);
  }
  g.globalCompositeOperation = 'source-over';
  const x = X + m.pos[0] / R * r, y = Y - m.pos[1] / R * r, f = g.createRadialGradient(x, y, 0, x, y, 30);
  [[0, '#fffaf0'], [.2, 'rgba(255,240,205,.95)'], [.45, 'rgba(255,196,100,.45)'], [1, 'rgba(255,170,70,0)']].forEach(([k, s]) => f.addColorStop(k, s));
  g.fillStyle = 'rgba(21,10,25,.55)'; g.beginPath(); g.arc(x, y, 24, 0, 7); g.fill(); g.fillStyle = f; g.beginPath(); g.arc(x, y, 30, 0, 7); g.fill();
  g.strokeStyle = '#ffd48a'; g.lineWidth = 3.5; g.beginPath(); g.arc(x, y, 25, 0, 7); g.stroke();
  g.textAlign = 'center';
  const line = (t, font, size, at, ink) => { g.fillStyle = ink; do g.font = font.replace('*', size); while (g.measureText(t).width > 960 && (size -= 2) > 20); g.fillText(t, X, at); };
  line('About ' + about(m.n - 1) + ' people', '600 *px Alegreya,serif', 76, 1080, '#fbf0e2');
  line('came before ' + (/^me$/i.test(m.name) ? 'me' : m.name) + '.', '600 *px Alegreya,serif', 76, 1162, '#fbf0e2');
  line('One light for every person ever born', '500 *px "Alegreya Sans",sans-serif', 34, 1240, '#cdb9c9');
  line('protik.info/everyone', '500 *px "Alegreya Sans",sans-serif', 34, 1290, '#ffd48a');
  return c;
}
function picture(m) {
  const c = $('card'), art = paint(m), x = el('button', '×', 'x'), img = el('img'), row = el('div', null, 'row');
  x.setAttribute('aria-label', 'Close'); x.onclick = close; img.src = art.toDataURL('image/jpeg', .9); img.alt = 'The whole disc with one light marked. About ' + about(m.n - 1) + ' people came before ' + m.name + '.';
  c.replaceChildren(x, el('h2', 'Your picture'), el('p', 'It was made on this device. Nobody has it unless you send it.', 'small'), img, row);
  art.toBlob(b => {
    const file = new File([b], 'everyone.jpg', { type: 'image/jpeg' }), act = (t, f, main) => { const k = el('button', t, main ? 'main' : ''); k.onclick = f; row.append(k); };
    let can = false; try { can = navigator.canShare && navigator.canShare({ files: [file] }); } catch (e) {}
    if (can) act('Send it', () => navigator.share({ files: [file], text: SITE }).catch(() => {}), 1);
    if (self === top) act('Save it', () => { const a = el('a'); a.href = img.src; a.download = 'everyone.jpg'; a.click(); }, !can);
    act('Back', () => open(m, true));
  }, 'image/jpeg', .92);
  show('card');
}
function anyone() { open(known(1 + Math.floor(Math.random() * (live ? REF : M.born(T))))); }
// The list, in order of birth, for the whole world or one part of it.
let where = '', last = null;
const among = () => where ? PEOPLE.filter(p => p.region === where) : PEOPLE;
const ERAS = [[-3000, 'Before 3000 BCE'], [0, '3000 BCE to 1 BCE'], [1000, '1 to 1000'], [1500, '1000 to 1500'], [1800, '1500 to 1800'], [9999, 'After 1800']];
function list() {
  const c = $('card'); c.replaceChildren(); picked = null;
  const x = el('button', '×', 'x'); x.setAttribute('aria-label', 'Close'); x.onclick = close;
  const u = el('div'), pick = el('select'), tag = el('label', 'From ', 'from');
  for (const r of ['', ...new Set(PEOPLE.map(p => p.region).sort())]) { const o = el('option', r || 'everywhere'); o.value = r; pick.append(o); }
  pick.value = where; tag.append(pick);
  const fill = () => {
    let era = null, ul; u.replaceChildren();
    for (const p of among()) {
      const t = ERAS.find(e => p.y < e[0])[1]; if (t !== era) { era = t; u.append(el('h3', t), ul = el('ul')); }
      const li = el('li'), b = el('button', p.name); b.append(el('span', p.place)); b.onclick = () => open(p); if (p === last) b.id = 'last'; li.append(b); ul.append(li);
    }
  };
  pick.onchange = () => { where = pick.value; fill(); }; fill();
  c.append(x, el('h2', 'People who left a trace'), el('p', 'About a hundred people, most of them ordinary. Something of theirs happened to reach us.'), tag, u); show('card'); setHash('');
  const b = $('last'); if (b) { b.scrollIntoView({ block: 'center' }); b.focus({ preventScroll: true }); }
}
function you() { picked = null; mineList(); show('you'); setHash(''); }
function mineList() {
  $('mine').replaceChildren(...mine.map(m => {
    const li = el('li'), b = el('button', m.name), d = el('button', '×', 'del'); b.append(el('span', m.y)); b.onclick = () => open(m);
    d.setAttribute('aria-label', 'Remove ' + m.name); d.onclick = () => { mine = mine.filter(o => o !== m); saveMine(); mineList(); };
    li.append(b, d); return li;
  }));
}
$('find').addEventListener('submit', e => {
  e.preventDefault();
  const y = parseInt($('f-year').value, 10), name = $('f-name').value.trim() || 'Me', err = $('err');
  if (!(y >= 1 && y <= Math.floor(NOW))) { err.textContent = 'Enter a year between 1 and ' + Math.floor(NOW) + '.'; err.hidden = false; $('f-year').focus(); return; }
  err.hidden = true;
  // Family sit near each other, since direction is ours to choose.
  const near = mine[0] ? Math.atan2(mine[0].pos[1], mine[0].pos[0]) + (Math.random() - .5) * .05 : Math.random() * 6.283;
  const n = Math.min(REF, toward(Math.min(M.born(y + .5), REF - 1e6), near)), m = { name, y, n, pos: M.place(n), kind: 'mine' };
  mine.push(m); saveMine(); $('find').reset(); document.activeElement.blur(); setTime(NOW); open(m);
});

/* ---------- the walk ---------- */
const onfim = PEOPLE.find(p => p.id === 'onfim');
const NUMBER = { 2: 'two', 3: 'three', 4: 'four', 5: 'five', 11: 'eleven', 12: 'twelve', 13: 'thirteen', 14: 'fourteen', 15: 'fifteen' };
const WALK = [
  ['About 190,000 BCE', 'The count has to start somewhere. Demographers start it here, with two people. That is an assumption, and nobody knows the real number.',
    () => { kidsTo = 0; stop(); setTime(-190000); cam.x = cam.y = 0; cam.p = 46; sweepTo(-180000, 9000, r => fit(r) * .8, null, 1800); }],
  ['50,000 BCE', 'After 140,000 years, nearly 8 billion people have been born. That is close to the number alive today. Not one of their names survives.',
    () => { kidsTo = 0; sweepTo(-50000, 7000, () => fit(R) * 1.7); }],
  ['8000 BCE', 'People are starting to farm. Nine billion have been born, and about 5 million are alive. From here the numbers climb.',
    () => { kidsTo = 0; sweepTo(-8000, 2500, () => fit(R) * 1.7); }],
  ['The year 1', '55 billion. Almost half of everyone who has ever lived has already been born. The living are at the rim. Drawn to scale they would be thinner than that line. Everyone inside it has died.',
    () => { kidsTo = 0; sweepTo(1, 7000, () => fit(R) * 1.2); }],
  ['Half died as children', 'For most of history around half of all children died before they grew up. These blue lights are the ones who had died by 1800, drawn from those odds. There is no reason to think it hurt their parents less than it would now.',
    () => { sweepTo(1800, 5000, () => fit(R), () => { kidsTo = 1; }); }],
  ['Then the edge widens', 'In 1950 about one child in four still died. Now it is about one in twenty-five. More people live, and they live longer, and the thin bright line becomes a band.',
    () => { kidsTo = 0; sweepTo(NOW, 6000, () => fit(R)); }],
  ['Today', about(M.population(NOW)) + ' people are alive. They are about one in ' + NUMBER[Math.round(REF / M.population(NOW))] + ' of everyone ever born.' + (NOW > 2028 ? ' Figures after 2023 are the UN’s projection from 2024.' : ''),
    () => { kidsTo = 0; stop(); setTime(NOW); const a = -cam.rot + 1.9; fly(R * .9 * Math.cos(a), R * .9 * Math.sin(a), fit(R) * 3.2); }],
  ['Come closer', 'Each point is one person, and they are all the same size. For nearly all of them there is no name, no grave and no story. All that is left is the count.',
    () => { kidsTo = 0; setTime(NOW); flyTo(M.place(toward(M.born(1240), Math.atan2(onfim.pos[1], onfim.pos[0]) + .004)), 34); }],
  ['Once in a while, something is left', 'Around 1250, in Novgorod, a boy of about seven was meant to be practising his letters on birch bark. He drew himself as a horseman instead, and wrote his name beside it. This is Onfim.',
    () => { kidsTo = 0; setTime(NOW); picked = onfim; flyTo(onfim.pos, 44); }],
  ['The edge', OVER ? 'This is where the figures behind the picture stop, at the end of 2100. If you are reading this later, there are more of you than this page could know about.' : 'This is where the picture stops, for now. Each new light marks the average pace: about ' + NUMBER[Math.round(RATE)] + ' births every second, somewhere in the world.',
    () => { kidsTo = 0; setTime(NOW); picked = null; chase(30); }],
  ['You are in here too', 'So is everyone you have ever met.',
    () => { kidsTo = 0; setTime(NOW); home(); }],
];
let step = -1;
function walk(i) {
  step = i; picked = null; const s = $('story');
  s.querySelector('h2').textContent = WALK[i][0]; s.querySelector('p').textContent = WALK[i][1]; s.querySelector('span').textContent = (i + 1) + ' of ' + WALK.length;
  $('back').textContent = i ? 'Back' : 'Leave'; $('next').textContent = i === WALK.length - 1 ? 'Find my light' : 'Next';
  mode = 'walk'; show(null); marksOn = false; $('dock').hidden = $('zoom').hidden = true; aim(); WALK[i][2]();
}
function explore() {
  mode = 'explore'; step = -1; stop(); setTime(NOW); show(null); $('dock').hidden = $('zoom').hidden = false; marksOn = true; kidsTo = 0; picked = null; $('kids').setAttribute('aria-pressed', false);
}
const daily = PEOPLE[Math.floor((load / 6e4 - new Date(load).getTimezoneOffset()) / 1440) * 37 % PEOPLE.length]; // everyone once before anyone twice
$('daily').lastElementChild.textContent = daily.name; $('daily').onclick = () => { explore(); open(daily); };
$('begin').onclick = () => { walk(0); $('next').focus({ preventScroll: true }); };
$('skip').onclick = () => { explore(); home(); };
$('again').onclick = () => { picked = null; setHash(''); walk(0); $('next').focus({ preventScroll: true }); };
$('next').onclick = () => { if (step === WALK.length - 1) { explore(); you(); } else walk(step + 1); };
const leave = () => { explore(); home(); };
$('back').onclick = () => { if (step) walk(step - 1); else leave(); };
$('leave').onclick = leave;

/* ---------- the dock ---------- */
$('year').addEventListener('input', e => { stop(); clearInterval(stills); stills = 0; const v = e.target.value / 1000; setTime(v >= 1 ? NOW : M.yearOf(Math.max(2, v * v * REF))); });
let stills = 0;
const playing = () => !!(sweep && mode === 'explore') || !!stills;
$('play').onclick = () => {
  if (playing()) { sweep = null; clearInterval(stills); stills = 0; return; }
  close();
  if (calm) { // no sweeping: show a few dates, one after another
    const at = [-190000, -50000, -8000, 1, 1000, 1500, 1800, 1900, 1950, NOW]; setTime(at.shift());
    stills = setInterval(() => { if (mode !== 'explore' || !at.length) { clearInterval(stills); stills = 0; } else setTime(at.shift()); }, 1600); return;
  }
  setTime(-190000); sweepTo(NOW, 26000); if (cam.p > fit(R) * 3) { cam.x = cam.y = 0; cam.p = fit(R); }
};
$('kids').onclick = e => { kidsTo = kidsTo ? 0 : 1; e.currentTarget.setAttribute('aria-pressed', !!kidsTo); };
$('g-people').onclick = list; $('g-you').onclick = you; $('g-any').onclick = anyone;
$('g-edge').onclick = () => {
  setTime(NOW); picked = null; chase(W < 820 ? 24 : 30); setHash('');
  const c = $('card'); c.replaceChildren(); const x = el('button', '×', 'x'); x.setAttribute('aria-label', 'Close'); x.onclick = close;
  const n = el('p', '', 'date'); n.id = 'tally'; n.setAttribute('aria-live', 'off');
  const s = el('p', ''); s.id = 'since';
  c.append(x, el('h2', 'The edge'), n, ...(OVER ? [] : [s]), el('p', 'New lights appear here at the average pace of births, about ' + RATE.toFixed(1) + ' a second. About ' + NUMBER[Math.round(DEATHS)] + ' people die in the same second.'), el('p', 'It is a rhythm worked out from yearly figures. Nobody is reporting these births live.', 'small')); show('card');
};
$('abt').onclick = () => { $('again').textContent = mode === 'walk' ? 'Go back to the beginning' : 'Start at the beginning'; show('about'); };

/* ---------- sound: a low chord, and a note for each light ---------- */
let au = null, bus = null, lastBirth = 0;
$('snd').onclick = e => {
  const on = e.currentTarget.getAttribute('aria-pressed') !== 'true';
  try {
    if (!au) {
      au = new (window.AudioContext || window.webkitAudioContext)(); bus = au.createGain(); bus.gain.value = 0; bus.connect(au.destination);
      const lp = au.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.connect(bus);
      [73.42, 110, 146.83, 220.4, 164.81].forEach((f, i) => {
        const o = au.createOscillator(), g = au.createGain(), l = au.createOscillator(), lg = au.createGain();
        o.type = i > 2 ? 'sine' : 'triangle'; o.frequency.value = f; g.gain.value = .05; l.frequency.value = .03 + i * .017; lg.gain.value = .03;
        l.connect(lg).connect(g.gain); o.connect(g).connect(lp); o.start(); l.start();
      });
    }
    au.resume(); bus.gain.setTargetAtTime(on ? .8 : 0, au.currentTime, .6); e.currentTarget.setAttribute('aria-pressed', on);
  } catch (x) {}
};
document.addEventListener('visibilitychange', () => { if (au) document.hidden ? au.suspend() : $('snd').getAttribute('aria-pressed') === 'true' && au.resume(); });
const SCALE = [293.66, 329.63, 440, 493.88, 587.33, 659.26, 880];
function chime(n, v = .09) {
  if (!au || $('snd').getAttribute('aria-pressed') !== 'true') return;
  const o = au.createOscillator(), g = au.createGain(), t = au.currentTime; o.frequency.value = SCALE[M.mix(n % 65536, 1, 1) % SCALE.length];
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .02); g.gain.exponentialRampToValueAtTime(.0001, t + 2.2); o.connect(g).connect(bus); o.start(t); o.stop(t + 2.3);
}

/* ---------- each frame ---------- */
let prev = 0, slow = 0, said = '';
function words() {
  const n = live ? countNow() : M.born(T), b = $('when').firstElementChild, s = $('when').lastElementChild;
  b.textContent = live ? (OVER ? 'The year 2100' : 'Today') : yearName(T); s.textContent = kidsTo ? 'The blue lights died as children' : about(n) + ' born, ' + about(M.population(T)) + ' alive';
  { const v = Math.sqrt(n / REF) * 1000; if (document.activeElement !== $('year') || sweep) $('year').value = v; }
  $('year').setAttribute('aria-valuetext', b.textContent + ', ' + s.textContent);
  const pl = $('play'), on = playing(); if (pl.dataset.on !== '' + on) { pl.dataset.on = on; pl.setAttribute('aria-label', on ? 'Pause' : 'Play time from the beginning'); pl.querySelector('path').setAttribute('d', on ? 'M3 1h4v14H3zM9 1h4v14H9z' : 'M3 1l12 7-12 7z'); }
  const per = 4 ** finest, t = !$('intro').hidden ? '' : finest ? 'One point here stands for about ' + about(per) + ' people' : 'Every point here is one person';
  if (t !== said) $('scale').textContent = said = t;
  const z = $('since'), k = Math.floor(countNow() - REF); if (z) z.textContent = 'Since you opened this page, about ' + comma(k) + ' people have been born and ' + comma(k * DEATHS / RATE) + ' have died.';
  const y = $('tally'); if (y) y.textContent = comma(countNow()) + ' by this page’s count';
}
let coarse = 1; // without the graphics card: how far a slow computer has had to cut the detail
function size() {
  dpr = Math.min(devicePixelRatio || 1, 2); W = cv.clientWidth || 1; H = cv.clientHeight || 1;
  const far = cam.p <= fit(R) * 1.3;
  for (const c of soft ? [mk] : [cv, mk]) { c.width = Math.round(W * dpr); c.height = Math.round(H * dpr); }
  if (soft) { const s = Math.min(dpr, Math.sqrt(1.3e6 / (W * H))); grain = s / dpr; soft.size(W, H, s * coarse); }
  if (far && !flight && !sweep && step < 0) cam.p = $('intro').hidden ? fit(R) : opening(); aim();
}
function tick(now) {
  requestAnimationFrame(tick);
  if (!soft && gl.isContextLost()) return;
  if (soft && !flight && !sweep && !vel && !chasing && !fingers.size && now - stirred > 500 && now - prev < 48) return; // nothing much is moving, so spare the processor
  const dt = Math.min(100, now - prev || 16); prev = now;
  for (const m of [flight, sweep]) if (m) { const k = clamp((now - m.t0) / m.ms, 0, 1); m.step(k); if (k >= 1) { if (flight === m) flight = null; if (sweep === m) sweep = null; if (m.then) m.then(); } }
  if (vel && !fingers.size) { cam.x += vel[0] / cam.p; cam.y += vel[1] / cam.p; const k = Math.exp(-dt / 220); vel[0] *= k; vel[1] *= k; keepIn(); if (Math.hypot(vel[0], vel[1]) < .2) vel = null; }
  if (chasing) { const c = M.place(Math.floor(countNow())), k = 1 - Math.exp(-dt / 900); if (!calm || Math.hypot(c[0] - cam.x, c[1] - cam.y) * cam.p > W * .4) { cam.x += (c[0] - cam.x) * (calm ? 1 : k); cam.y += (c[1] - cam.y) * (calm ? 1 : k); } }
  const e = calm ? 1 : 1 - Math.exp(-dt / 260);
  cam.sx += (shiftTo[0] - cam.sx) * e; cam.sy += (shiftTo[1] - cam.sy) * e; kids += (kidsTo - kids) * (calm ? 1 : 1 - Math.exp(-dt / 500));
  if (!calm && !fingers.size && !flight) cam.rot += dt * 1.6e-5 * clamp(1 - Math.log(cam.p / fit(R)) / 2, 0, 1);
  // Draw fewer points if this device is struggling, and without the graphics card, coarser ones after that.
  if (soft) { const t = performance.now(); draw(now); slow = slow * .9 + (performance.now() - t) * .1; if (frame > 20 && frame % 20 === 0 && !everyone.hold && slow > 26) { if (sparse < 3.4) sparse += .4; else if (coarse > .5) { coarse *= .85; size(); } } }
  else slow = slow * .95 + dt * .05;
  if (!soft && frame > 60 && frame % 40 === 0 && !everyone.hold) { if (slow > 26 && sparse < 5) sparse += .4; else if (slow < 17.5 && sparse > DENSE) sparse -= .1; }
  if (!soft) draw(now);
  drawMarks(); words();
  if (live && cam.p > 12) { const c = Math.floor(countNow()); if (c !== lastBirth) { lastBirth = c; const s = toScreen(...M.place(c)); if (s[0] > 0 && s[0] < W && s[1] > 0 && s[1] < H) chime(c, .03); } }
}
function route() {
  const h = location.hash.slice(1); if (h === hash) return false;
  const p = PEOPLE.find(p => p.id === h), m = /^light-(\d{1,12})$/.exec(h), n = m && +m[1];
  if (!p && !(n && n <= REF)) return false;
  explore(); arrived = true; open(p || known(n));
  return true;
}
// Draw without the graphics card from now on. why: what the browser said, for the small print.
function goSoft(why) {
  if (soft) return;
  const c = el('canvas'); c.id = 'soft'; cv.after(c); soft = Soft(c); tiles.clear(); sparse = Math.max(sparse, 2.3); haze.stale = true;
  const y = el('span', why || 'none given'), again = el('button', 'Try the graphics card again'); y.id = 'why'; again.id = 'retry'; again.hidden = losses().length < 2;
  again.onclick = () => { try { localStorage.removeItem('everyone.lost'); } catch (e) {} location.reload(); };
  $('plain').replaceChildren('Drawn without 3D graphics. ', el('span', 'Why?')); // written here and not in the page, so that nobody reading the page's source is told it when it isn't so
  $('soft-note').replaceChildren('Your processor is drawing this picture, without the graphics card and with fewer points. If that is a surprise, try quitting the browser completely and opening it again. The reason: ', y, ' ', again); $('soft-note').hidden = $('plain').hidden = false; size();
}
$('plain').onclick = () => { show('about'); $('soft-note').scrollIntoView({ block: 'center' }); };
if (gl) {
  let lost = 0;
  cv.addEventListener('webglcontextlost', e => {
    clearTimeout(lost); if (soft) return;
    if (lose() > 1) return goSoft(TWICE); // without preventDefault the browser does not try to give it back
    e.preventDefault(); lost = setTimeout(() => goSoft('It took the graphics card away while the page was open. ' + (e.statusMessage || '')), 2500);
  });
  cv.addEventListener('webglcontextrestored', () => { clearTimeout(lost); if (soft) return; tiles.clear(); try { setup(); } catch (e) { goSoft(e.message); } });
  try { setup(); } catch (e) { goSoft(e.message); }
} else goSoft(refusal);
size(); cam.p = opening(); cam.sx = shiftTo[0]; cam.sy = shiftTo[1]; new ResizeObserver(size).observe(cv);
if (document.fonts) document.fonts.ready.then(size);
if (matchMedia('(hover:hover) and (pointer:fine)').matches) $('hint').textContent = 'Each ring is someone who left a trace. Click one to meet them. Drag to move, scroll to go closer.';
addEventListener('hashchange', route); route(); requestAnimationFrame(tick);
Object.assign(everyone, { cam, M, walk, explore, open, setTime, goSoft, PEOPLE, WALK, state: () => ({ tiles: tiles.size, waiting, slow, sparse, finest, T, soft: !!soft, coarse, busy: !!(flight || sweep) }) });
}
