/* The arithmetic behind the picture. Runs in the page, and again in a worker that places the lights.
   Counts: Population Reference Bureau (Kaneda & Haub, 2022). Yearly births since 1950: UN World
   Population Prospects 2024. Years before 1 CE are negative. */
function Model() {
  // [year, population, births since the previous row]
  const PRB = [
    [-190000, 2, 0], [-50000, 2e6, 7856100002], [-8000, 5e6, 1137789769], [1, 3e8, 46025332354],
    [1200, 4.5e8, 26591343000], [1650, 5e8, 12782002453], [1750, 7.95e8, 3171931513],
    [1850, 1.265e9, 4046240009], [1900, 1.656e9, 2900237856], [1950.5, 2.499e9, 3390198215],
  ];
  // Births per year, in millions, at five-year steps, and PRB's own totals to match over each stretch.
  const WPP = [[1950.5, 91.82], [1955.5, 101.75], [1960.5, 102.38], [1965.5, 117.84], [1970.5, 124.14],
    [1975.5, 121.03], [1980.5, 127.45], [1985.5, 136.37], [1990.5, 143.46], [1995.5, 134.85], [2000.5, 135.76],
    [2005.5, 137.17], [2010.5, 143.35], [2015.5, 144.33], [2020.5, 134.72], [2022.5, 132.48], [2026.5, 132.50],
    [2041.5, 135.7], [2101, 109.8]]; // from here on, the UN's medium projection: a slight rise to about 2041, then down to 110 million by 2100
  const FIT = [[1950.5, 2000.5, 6064994884], [2000.5, 2010.5, 1364003405], [2010.5, 2022.5, 1690275115]];
  const POP = [[1950.5, 2.499e9], [1960.5, 3.02e9], [1974.5, 4e9], [1987.5, 5e9], [2000.5, 6.149e9], [2010.5, 6.986e9],
    [2022.5, 7.9635e9], [2025.5, 8.2316e9], [2026.5, 8.3007e9], [2027.5, 8.3691e9],
    [2030.5, 8.5691e9], [2035.5, 8.8852e9], [2040.5, 9.1772e9], [2045.5, 9.4396e9], [2050.5, 9.6644e9], [2060.5, 9.9892e9],
    [2070.5, 10.1892e9], [2080.5, 10.2831e9], [2084.5, 10.2893e9], [2090.5, 10.2716e9], [2101, 10.1757e9]];
  const END = 2101; // the first moment these figures know nothing about

  /* The first stretch. The Bureau's births before 50,000 BCE fit its own birth rate (80 per 1,000 a year) if
     numbers grew slowly from two people and then levelled off near two million, so that is the curve used. */
  const K = 2e6, A = K / 2 - 1, CBR = 0.08, S0 = -190000;
  let lo = 1e-5, hi = 1e-2;
  const early = (dt, g) => CBR * K / g * Math.log1p(Math.expm1(g * dt) / (A + 1));
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (early(140000, m) < PRB[1][2] - 2) lo = m; else hi = m; }
  const G = (lo + hi) / 2;

  const segs = [];
  let total = PRB[1][2];
  for (let i = 2; i < PRB.length; i++) {
    const [t0, p0] = PRB[i - 1], [t1, p1, b] = PRB[i];
    const r = Math.log(p1 / p0) / (t1 - t0);
    segs.push({ t0, t1, n0: total, n1: total + b, r, k: Math.exp(r * (t1 - t0)) - 1, b });
    total += b;
  }
  const lerp = (tab, t) => {
    if (t <= tab[0][0]) return tab[0][1];
    for (let i = 1; i < tab.length; i++) if (t <= tab[i][0]) {
      const [a, x] = tab[i - 1], [b, y] = tab[i];
      return x + (y - x) * (t - a) / (b - a);
    }
    return tab[tab.length - 1][1];
  };
  // From 1950 on: a table in tenths of a year.
  const T0 = 1950.5, STEP = 0.1, cum = [total];
  const scale = t => { for (const f of FIT) if (t < f[1]) return f[3] || 1; return 1; };
  for (const f of FIT) {
    let s = 0;
    for (let t = f[0] + STEP / 2; t < f[1]; t += STEP) s += lerp(WPP, t) * 1e6 * STEP;
    f[3] = f[2] / s;
  }
  for (let i = 0; T0 + i * STEP < END; i++) {
    const t = T0 + (i + 0.5) * STEP;
    cum.push(cum[i] + lerp(WPP, t) * 1e6 * STEP * scale(t));
  }

  // How many people had been born by year t, and the year in which person n was born.
  function born(t) {
    if (t <= S0) return 2;
    if (t <= -50000) return 2 + early(t - S0, G);
    if (t >= T0) {
      const x = Math.min((t - T0) / STEP, cum.length - 1.001), i = Math.floor(x);
      return cum[i] + (cum[i + 1] - cum[i]) * (x - i);
    }
    for (const s of segs) if (t <= s.t1) return s.n0 + s.b * (Math.exp(s.r * (t - s.t0)) - 1) / s.k;
  }
  function yearOf(n) {
    if (n <= 2) return S0;
    if (n <= PRB[1][2]) return S0 + Math.log1p((A + 1) * Math.expm1((n - 2) * G / (CBR * K))) / G;
    if (n >= cum[0]) {
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= n) lo = m; else hi = m; }
      return T0 + STEP * (lo + (n - cum[lo]) / (cum[lo + 1] - cum[lo]));
    }
    for (const s of segs) if (n <= s.n1) return s.t0 + Math.log(1 + s.k * (n - s.n0) / s.b) / s.r;
  }
  function population(t) {
    if (t >= T0) return lerp(POP, t);
    if (t <= -50000) return K / (1 + A * Math.exp(-G * Math.max(0, t - S0)));
    for (let i = 2; i < PRB.length; i++) if (t <= PRB[i][0]) {
      const [a, x] = PRB[i - 1], [b, y] = PRB[i];
      return x * Math.pow(y / x, (Math.max(t, a) - a) / (b - a));
    }
  }

  // Integer hashes: the same person always gets the same draw.
  function mix(a, b, c) {
    let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b ^ 0x7f4a7c15, 0xc2b2ae35) ^ Math.imul(c ^ 0x165667b1, 0x27d4eb2f);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
    return (h ^ (h >>> 15)) >>> 0;
  }
  const unit = h => (h + 0.5) / 4294967296;

  // Chance of dying before fifteen, by year of birth, and a simple curve for everyone who got past it.
  const CHILD = [[1800, 0.48], [1850, 0.45], [1900, 0.40], [1950, 0.27], [1970, 0.165], [1990, 0.105], [2000, 0.085], [2010, 0.06], [2026, 0.045]];
  const LNA = [[1800, Math.log(0.0075)], [1900, Math.log(0.0015)], [1950, Math.log(0.00033)], [2000, Math.log(0.00012)]];
  const GB = [[1800, 0.05], [1900, 0.074], [1950, 0.085], [2000, 0.09]];
  const childRisk = y => lerp(CHILD, y);
  // Age at death drawn for person n, born in year y. A picture of the odds, not a record of anybody.
  const fixed = {}; // people whose ages are known, or who must not be given a random one
  function lifespan(n, y) {
    if (fixed[n]) return fixed[n];
    const lo = n % 4294967296 | 0, hi = Math.floor(n / 4294967296);
    const u = unit(mix(lo, hi, 11)), v = unit(mix(lo, hi, 23)), p = childRisk(y);
    if (u < p) return v < 0.57 ? v / 0.57 * v / 0.57 : 1 + 14 * Math.pow((v - 0.57) / 0.43, 2.2);
    const a = Math.exp(lerp(LNA, y)), b = lerp(GB, y);
    return Math.min(116, 15 + Math.log(1 - (b / a) * Math.log(v)) / b);
  }

  /* Where each person stands. People are laid round a square spiral, one per cell, in order of birth;
     the square is then rounded into a disc without changing any areas (Shirley & Chiu's map). So the
     centre is the beginning, every ring is a moment, and equal areas hold equal numbers of people. */
  function cellOf(n) {
    const m = n - 1;
    if (m <= 0) return [0, 0];
    let k = Math.ceil((Math.sqrt(m + 1) - 1) / 2);
    while ((2 * k + 1) * (2 * k + 1) <= m) k++;
    while ((2 * k - 1) * (2 * k - 1) > m) k--;
    const p = m - (2 * k - 1) * (2 * k - 1), s = Math.floor(p / (2 * k)), q = p - s * 2 * k;
    return s === 0 ? [k, -k + 1 + q] : s === 1 ? [k - 1 - q, k] : s === 2 ? [-k, k - 1 - q] : [-k + 1 + q, -k];
  }
  function personAt(x, y) {
    const k = Math.max(Math.abs(x), Math.abs(y));
    if (k === 0) return 1;
    const base = (2 * k - 1) * (2 * k - 1);
    let p;
    if (x === k && y > -k) p = y + k - 1;
    else if (y === k) p = 2 * k + (k - 1 - x);
    else if (x === -k) p = 4 * k + (k - 1 - y);
    else p = 6 * k + (x + k - 1);
    return base + p + 1;
  }
  const Q = Math.PI / 4;
  function toDisc(a, b) {
    if (a === 0 && b === 0) return [0, 0];
    if (Math.abs(a) > Math.abs(b)) { const f = Q * b / a; return [a * Math.cos(f), a * Math.sin(f)]; }
    const f = Q * a / b; return [b * Math.sin(f), b * Math.cos(f)];
  }
  function toSquare(x, y) {
    const r = Math.hypot(x, y);
    if (r === 0) return [0, 0];
    if (Math.abs(x) > Math.abs(y)) { const s = x < 0 ? -r : r; return [s, s * Math.atan(y / x) / Q]; }
    const s = y < 0 ? -r : r; return [s * Math.atan(x / y) / Q, s];
  }
  // Each light sits a little off-centre in its cell so no grid shows.
  function jitter(x, y) { return [(unit(mix(x, y, 5)) - 0.5) * 0.8, (unit(mix(x, y, 7)) - 0.5) * 0.8]; }
  function placeCell(x, y) { const j = jitter(x, y); return toDisc(x + j[0], y + j[1]); }
  function place(n) { const c = cellOf(n); return placeCell(c[0], c[1]); }

  /* Zooming. The cells form a quadtree; each block of cells is stood for by one real person in it, chosen
     by hash so that a block's person is always also the person of one of its quarters. Tiles at level L hold
     only the people who first appear at that level, so levels add up and nobody is drawn twice. */
  const OFF = 262144, SIZE = 64, TOP = 13, F = 7;
  function tile(L, tx, ty, nRef) {
    const out = new Float32Array(SIZE * SIZE * F), span = SIZE * Math.pow(2, L);
    const [cx, cy] = toDisc((tx + 0.5) * span - OFF, (ty + 0.5) * span - OFF);
    let c = 0;
    for (let j = 0; j < SIZE; j++) for (let i = 0; i < SIZE; i++) {
      let X = tx * SIZE + i, Y = ty * SIZE + j;
      if (L < TOP) {
        const h = mix(X >> 1, Y >> 1, L + 101) & 3;
        if ((X & 1) === (h & 1) && (Y & 1) === (h >> 1)) continue;
      }
      for (let l = L - 1; l >= 0; l--) { const h = mix(X, Y, l + 101) & 3; X = X * 2 + (h & 1); Y = Y * 2 + (h >> 1); }
      const x = X - OFF, y = Y - OFF, n = personAt(x, y);
      if (n > nRef + 3e6) continue;
      const p = placeCell(x, y), t = yearOf(n), life = lifespan(n, t);
      out[c++] = p[0] - cx; out[c++] = p[1] - cy; out[c++] = Math.floor(n / 65536); out[c++] = n % 65536; out[c++] = t + life;
      out[c++] = life < 15 ? 1 : 0; out[c++] = unit(mix(x, y, 3));
    }
    return { data: out.slice(0, c), count: c / F, cx, cy };
  }
  return { fixed, END, born, yearOf, population, childRisk, lifespan, cellOf, personAt, toDisc, toSquare, place, placeCell, tile, mix, unit, OFF, SIZE, TOP, F };
}
