/* The same picture for browsers that will not give the page the graphics card. The processor works out every pixel
   itself, with the arithmetic of the shaders in app.js, so change the two together. */
function Soft(canvas) {
  const g = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  const BG = [20.9, 9.95, 25], INK = 0xff190a15; // the page's background; INK is the same as one little-endian pixel
  const mix = (a, b, t) => a + (b - a) * t, step = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  let w = 1, h = 1, S = 1, img, px, p32, sky, key = '', kernels = new Map();

  // scale: pixels drawn per css pixel. The browser stretches the result to fit.
  function size(W, H, scale) {
    S = scale; w = canvas.width = Math.max(1, Math.round(W * S)); h = canvas.height = Math.max(1, Math.round(H * S));
    img = g.createImageData(w, h); px = img.data; p32 = new Uint32Array(px.buffer); sky = new Uint32Array(w * h); key = ''; kernels.clear();
  }

  // Work out once whatever stays the same about each person in a tile.
  const N = 13;
  function take(t, all) {
    const a = t.data, q = new Float32Array(t.count * N), n = new Float64Array(t.count);
    for (let i = 0, j = 0, k = 0; i < t.count; i++, j += 7, k += N) {
      const s = a[j + 6], s1 = s * 917.31 % 1, s2 = s * 53.77 % 1, f = Math.min(1, a[j + 2] * 65536 / all), u = step(0, .5, f), v = step(.45, .95, f), d = .62 + .42 * s2;
      n[i] = a[j + 2] * 65536 + a[j + 3];
      q[k] = a[j]; q[k + 1] = a[j + 1]; q[k + 2] = s1 - .5; q[k + 3] = a[j + 4]; q[k + 4] = a[j + 5];
      q[k + 5] = mix(.74, .58, v) * d; q[k + 6] = mix(mix(.27, .38, u), .46, v) * d; q[k + 7] = mix(mix(.17, .36, u), .60, v) * d;
      q[k + 8] = 1; q[k + 9] = mix(.74, .95, s2); q[k + 10] = mix(.42, .84, s2); q[k + 11] = 1 + s1 * 2; q[k + 12] = s2 * 40;
    }
    return { q, n };
  }

  // The disc's own glow. It depends only on the distance from the centre, so that is worked out first and then looked up.
  const LUT = new Uint32Array(4097);
  function glow(o, a) {
    const { cam, R, R1, kids, fade, haze } = o, cr = Math.cos(cam.rot), sr = Math.sin(cam.rot), c = Math.cos(a), sn = Math.sin(a);
    const ax = cam.x * cr - cam.y * sr, ay = cam.x * sr + cam.y * cr, P = cam.p * S, F = 1.7 * Math.max(w, h), sx = cam.sx * S, sy = cam.sy * S;
    const now = [ax, ay, P, sx, sy, a, R1, kids.toFixed(3), haze.made].join();
    if (now === key) return; key = now;
    const row = j => { const Y = h / 2 - j - .5 - sy, y = Y * F / Math.max(F * c - Y * sn, F * .08); return [ay + y / P, (F + y * sn) / F / P]; };
    let near = 1e18, far = 0, gapx = 0;
    for (let i = 0; i <= 16; i++) { const [y, k] = row(h * i / 16), y2 = row(Math.min(h, h * (i + 1) / 16))[0]; for (let j = 0; j <= 16; j++) { const r = Math.hypot(ax + (w * j / 16 - w / 2 - sx) * k, y); near = Math.min(near, r); far = Math.max(far, r); gapx = Math.max(gapx, w / 16 * k, Math.abs(y2 - y)); } }
    near = Math.max(0, near - gapx); far += gapx * .1;
    const wide = 1.1 / cam.p, less = 1 - kids * .6, k7 = 1 - kids * .7, rim = step(0, .08, R1 / R), scale = 4096 / (far - near);
    for (let i = 0; i <= 4096; i++) {
      const r = near + i / scale, f = r / R, x = (r - R1) / R, inside = 1 - step(R1 - wide, R1 + wide, r), u = step(0, .7, f), v = step(.65, 1, f);
      const t = Math.min(510.999, Math.min(1, r / R1) * 511), m = t | 0, al = mix(haze.px[m * 4], haze.px[m * 4 + 4], t - m) / 255 * .36 * k7 * inside, d = .4 * less * inside;
      const e = Math.exp(-Math.abs(r - R1) / (wide * 1.4)) * .34 * less, b = x < 0 ? 0 : (Math.exp(-x * 26) * .2 + Math.exp(-x * 7) * .1) * less * rim, z = fade * 255;
      const cr_ = BG[0] + z * (mix(mix(.30, .28, u), .19, v) * d + .85 * al + e + .95 * b), cg = BG[1] + z * (mix(mix(.085, .095, u), .12, v) * d + .5 * al + .82 * e + .5 * b), cb = BG[2] + z * (mix(mix(.07, .13, u), .25, v) * d + .22 * al + .55 * e + .3 * b);
      LUT[i] = 0xff000000 | Math.min(255, cb + .5) << 16 | Math.min(255, cg + .5) << 8 | Math.min(255, cr_ + .5);
    }
    for (let j = 0, at = 0; j < h; j++) {
      const [y, k] = row(j), y2 = y * y; let x = ax + (.5 - w / 2 - sx) * k;
      for (let i = 0; i < w; i++, x += k) sky[at++] = LUT[(Math.sqrt(x * x + y2) - near) * scale | 0];
    }
  }

  // The shape of one light of a given width, as a list of pixels. Drawn on a quarter-pixel grid so that slow movement is smooth.
  function kernel(size, fx, fy) {
    const big = step(5 * S, 16 * S, size), r0 = size / 2, D = Math.ceil(r0) + 1, dx = [], dy = [], at = [], v = [], hot = [];
    for (let j = -D; j <= D; j++) for (let i = -D; i <= D; i++) {
      const r = Math.hypot(i + .5 - fx, j + .5 - fy) / r0; if (r >= 1) continue;
      const e = 1 - r, flame = Math.exp(-r * r * 46) * 1.25 + Math.exp(-r * r * 9) * .34 * e + .1 * e * e;
      dx.push(i); dy.push(j); at.push((j * w + i) * 4); v.push(mix(e ** 1.3, flame, big) * 255); hot.push(Math.exp(-r * r * 60) * big * 255);
    }
    return { D, big, len: v.length, dx: Int16Array.from(dx), dy: Int16Array.from(dy), at: Int32Array.from(at), v: Float32Array.from(v), hot: Float32Array.from(hot) };
  }
  function shape(size, fx, fy) {
    const s = size < 6 ? Math.round(size * 8) / 8 : size < 14 ? Math.round(size * 2) / 2 : Math.round(size), i = fx * 4 | 0, j = fy * 4 | 0, k = s * 128 + i * 4 + j;
    let o = kernels.get(k); if (o) return o;
    if (kernels.size > 1500) kernels.clear();
    kernels.set(k, o = kernel(s, (i + .5) / 4, (j + .5) / 4)); return o;
  }

  function draw(o) {
    const { cam, tilt: a, T, cut, live, R, kids, time, fade } = o, base = o.size * S, thick = R * cam.p * S * .1 * Math.sin(a);
    if (fade > 0) { glow(o, a); p32.set(sky); } else p32.fill(INK);
    const cr = Math.cos(cam.rot), sr = Math.sin(cam.rot), ct = Math.cos(a), st = Math.sin(a), P = cam.p * S, F = 1.7 * Math.max(w, h), mx = w / 2 + cam.sx * S, my = h / 2 - cam.sy * S, edge = base * 1.2 + 2;
    for (const [t, al] of o.tiles) {
      const { q, n } = t.buf, ox = t.cx - cam.x, oy = t.cy - cam.y;
      for (let i = 0, k = 0; i < n.length; i++, k += N) {
        if (n[i] > cut) continue;
        const dx = (ox + q[k]) * P, dy = (oy + q[k + 1]) * P, v = dx * sr + dy * cr, z = q[k + 2] * thick, s = F / Math.max(F + v * st + z * ct, F * .05);
        const X = mx + (dx * cr - dy * sr) * s, Y = my - (v * ct - z * st) * s;
        if (X < -edge || X > w + edge || Y < -edge || Y > h + edge) continue;
        const alive = q[k + 3] >= T, since = cut - n[i], fresh = live && since < 16 ? Math.exp(-since * .45) : 0;
        let r, gr, b;
        if (alive) { const m = 1.25 + .14 * Math.sin(time * q[k + 11] + q[k + 12]); r = q[k + 8] * m; gr = q[k + 9] * m; b = q[k + 10] * m; } else { r = q[k + 5]; gr = q[k + 6]; b = q[k + 7]; }
        if (kids > .002) { const y = alive ? 0 : q[k + 4]; r = mix(r, mix(r * .22, .5, y), kids); gr = mix(gr, mix(gr * .22, .8, y), kids); b = mix(b, mix(b * .22, 1, y), kids); }
        if (fresh) { r += fresh * 1.2; gr += fresh * 1.08; b += fresh * .84; }
        r *= al; gr *= al; b *= al;
        const fx = Math.floor(X), fy = Math.floor(Y), K = shape(base * (1 + fresh * 1.1) * (.3 + .7 * s), X - fx, Y - fy), at = (fy * w + fx) * 4, hot = K.big ? ((r + gr + b) * .36) ** 2.2 : 0, D = K.D;
        const whole = fx >= D && fx < w - D && fy >= D && fy < h - D;
        for (let m = 0; m < K.len; m++) {
          if (!whole) { const u = fx + K.dx[m], y = fy + K.dy[m]; if (u < 0 || u >= w || y < 0 || y >= h) continue; }
          const e = at + K.at[m], f = K.v[m], c = hot * K.hot[m];
          px[e] += r * f + c; px[e + 1] += gr * f + c * .95; px[e + 2] += b * f + c * .88;
        }
      }
    }
    g.putImageData(img, 0, 0);
  }
  return { size, take, draw };
}
