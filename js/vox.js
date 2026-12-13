// VoxShield in-browser detector: same preprocessing as backend/audio_preprocess.py + the CNN.
const VOX = (() => {
  const SR = 16000, SEG = 64000, NFFT = 512, HOP = 160, NMELS = 64, NF = 401, TOPDB = 30;
  // ---- silence split (librosa.effects.split, top_db=30, frame 2048, hop 512) ----
  function split(y) {
    const FL = 2048, H = 512, pad = FL / 2, n = 1 + Math.floor(y.length / H);
    const rms = new Float64Array(n); let mx = 0;
    for (let f = 0; f < n; f++) {
      let s = 0; const st = f * H - pad;
      for (let i = 0; i < FL; i++) { const j = st + i; if (j >= 0 && j < y.length) s += y[j] * y[j]; }
      rms[f] = Math.sqrt(s / FL); if (rms[f] > mx) mx = rms[f];
    }
    const ref = 20 * Math.log10(Math.max(1e-5, mx));
    const ns = Array.from(rms, r => 20 * Math.log10(Math.max(1e-5, r)) - ref > -TOPDB);
    const edges = [];
    if (ns[0]) edges.push(0);
    for (let i = 1; i < n; i++) if (ns[i] !== ns[i - 1]) edges.push(i);
    if (ns[n - 1]) edges.push(n);
    const parts = []; let total = 0;
    for (let k = 0; k + 1 < edges.length; k += 2) {
      const s = Math.min(edges[k] * H, y.length), e = Math.min(edges[k + 1] * H, y.length);
      parts.push([s, e]); total += e - s;
    }
    if (!parts.length) return y;
    const out = new Float32Array(total); let o = 0;
    for (const [s, e] of parts) { out.set(y.subarray(s, e), o); o += e - s; }
    return out;
  }
  function prepare(y) { // after resampling to 16 kHz mono
    let mx = 0; for (const v of y) mx = Math.max(mx, Math.abs(v));
    if (mx < 1e-4) throw new Error('Audio is silent.');
    y = split(y); mx = 0; for (const v of y) mx = Math.max(mx, Math.abs(v));
    if (mx > 0) { const g = 0.95 / mx; y = Float32Array.from(y, v => v * g); }
    return y;
  }
  function segments(y) {
    if (y.length < SEG) { const o = new Float32Array(SEG); for (let i = 0; i < SEG; i++) o[i] = y[i % y.length]; return [o]; }
    const out = []; for (let s = 0; s + SEG <= y.length; s += SEG / 2) out.push(y.subarray(s, s + SEG)); return out;
  }
  // ---- mel filterbank (librosa.filters.mel, slaney scale + norm) ----
  const hz2mel = f => { const fs = 200 / 3, minL = 1000, minM = minL / fs, ls = Math.log(6.4) / 27; return f >= minL ? minM + Math.log(f / minL) / ls : f / fs; };
  const mel2hz = m => { const fs = 200 / 3, minL = 1000, minM = minL / fs, ls = Math.log(6.4) / 27; return m >= minM ? minL * Math.exp(ls * (m - minM)) : fs * m; };
  const NB = NFFT / 2 + 1, FB = (() => {
    const fft = Array.from({ length: NB }, (_, i) => i * SR / NFFT);
    const lo = hz2mel(0), hi = hz2mel(SR / 2), pts = [];
    for (let i = 0; i < NMELS + 2; i++) pts.push(mel2hz(lo + (hi - lo) * i / (NMELS + 1)));
    const w = [];
    for (let m = 0; m < NMELS; m++) {
      const r = new Float64Array(NB), d0 = pts[m + 1] - pts[m], d1 = pts[m + 2] - pts[m + 1], en = 2 / (pts[m + 2] - pts[m]);
      for (let k = 0; k < NB; k++) { const a = (fft[k] - pts[m]) / d0, b = (pts[m + 2] - fft[k]) / d1; r[k] = Math.max(0, Math.min(a, b)) * en; }
      w.push(r);
    }
    return w;
  })();
  const WIN = Float64Array.from({ length: NFFT }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / NFFT));
  // radix-2 FFT
  const REV = new Uint32Array(NFFT); for (let i = 0, b = Math.log2(NFFT); i < NFFT; i++) { let r = 0; for (let j = 0; j < b; j++) r |= ((i >> j) & 1) << (b - 1 - j); REV[i] = r; }
  const COS = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.cos(-2 * Math.PI * i / NFFT)), SIN = Float64Array.from({ length: NFFT / 2 }, (_, i) => Math.sin(-2 * Math.PI * i / NFFT));
  function fft(re, im) {
    for (let i = 0; i < NFFT; i++) { const j = REV[i]; if (j > i) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
    for (let size = 2; size <= NFFT; size <<= 1) {
      const half = size >> 1, step = NFFT / size;
      for (let s = 0; s < NFFT; s += size) for (let k = 0; k < half; k++) {
        const c = COS[k * step], sn = SIN[k * step], a = s + k, b = a + half;
        const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
      }
    }
  }
  function logMel(seg) { // -> Float32Array(64*401), row-major [mel][frame]
    const S = new Float64Array(NMELS * NF), re = new Float64Array(NFFT), im = new Float64Array(NFFT), pw = new Float64Array(NB), pad = NFFT / 2;
    for (let f = 0; f < NF; f++) {
      const st = f * HOP - pad;
      for (let i = 0; i < NFFT; i++) { const j = st + i; re[i] = (j >= 0 && j < seg.length ? seg[j] : 0) * WIN[i]; im[i] = 0; }
      fft(re, im);
      for (let k = 0; k < NB; k++) pw[k] = re[k] * re[k] + im[k] * im[k];
      for (let m = 0; m < NMELS; m++) { const w = FB[m]; let s = 0; for (let k = 0; k < NB; k++) s += w[k] * pw[k]; S[m * NF + f] = s; }
    }
    let mx = 0; for (const v of S) if (v > mx) mx = v;
    const ref = 10 * Math.log10(Math.max(1e-10, mx)); let top = -Infinity;
    for (let i = 0; i < S.length; i++) { S[i] = 10 * Math.log10(Math.max(1e-10, S[i])) - ref; if (S[i] > top) top = S[i]; }
    let mean = 0; for (let i = 0; i < S.length; i++) { S[i] = Math.max(S[i], top - 80); mean += S[i]; } mean /= S.length;
    let v = 0; for (const x of S) v += (x - mean) ** 2; const sd = Math.sqrt(v / S.length) + 1e-6;
    return Float32Array.from(S, x => (x - mean) / sd);
  }
  // ---- CNN (BatchNorm folded into conv) ----
  let W = null;
  function setWeights(w) { W = w; }
  function conv3(x, C, H, Wd, w, b, O) { // padding 1, then ReLU
    const y = new Float32Array(O * H * Wd);
    for (let o = 0; o < O; o++) {
      const yo = o * H * Wd; y.fill(b[o], yo, yo + H * Wd);
      for (let c = 0; c < C; c++) {
        const xc = c * H * Wd, wb = (o * C + c) * 9;
        for (let ky = 0; ky < 3; ky++) for (let kx = 0; kx < 3; kx++) {
          const wv = w[wb + ky * 3 + kx]; if (wv === 0) continue;
          const dy = ky - 1, dx = kx - 1, y0 = Math.max(0, -dy), y1 = Math.min(H, H - dy), x0 = Math.max(0, -dx), x1 = Math.min(Wd, Wd - dx);
          for (let r = y0; r < y1; r++) { const yr = yo + r * Wd, xr = xc + (r + dy) * Wd + dx; for (let q = x0; q < x1; q++) y[yr + q] += wv * x[xr + q]; }
        }
      }
      for (let i = yo; i < yo + H * Wd; i++) if (y[i] < 0) y[i] = 0;
    }
    return y;
  }
  function pool2(x, C, H, Wd) {
    const h = H >> 1, w = Wd >> 1, y = new Float32Array(C * h * w);
    for (let c = 0; c < C; c++) for (let r = 0; r < h; r++) for (let q = 0; q < w; q++) {
      const i = c * H * Wd + 2 * r * Wd + 2 * q;
      y[c * h * w + r * w + q] = Math.max(x[i], x[i + 1], x[i + Wd], x[i + Wd + 1]);
    }
    return [y, h, w];
  }
  function forward(feat) { // returns P(fake)
    let x = feat, C = 1, H = 64, Wd = 401;
    for (const L of W.blocks) {
      x = conv3(x, C, H, Wd, L[0].w, L[0].b, L[0].o); C = L[0].o;
      x = conv3(x, C, H, Wd, L[1].w, L[1].b, L[1].o);
      [x, H, Wd] = pool2(x, C, H, Wd);
    }
    const g = new Float64Array(C); for (let c = 0; c < C; c++) { let s = 0; for (let i = 0; i < H * Wd; i++) s += x[c * H * Wd + i]; g[c] = s / (H * Wd); }
    const l = [0, 1].map(k => { let s = W.hb[k]; for (let c = 0; c < C; c++) s += W.hw[k * C + c] * g[c]; return s; });
    const m = Math.max(...l), e0 = Math.exp(l[0] - m), e1 = Math.exp(l[1] - m);
    return e1 / (e0 + e1);
  }
  function score(y16k) {
    const y = prepare(y16k), segs = segments(y);
    let s = 0; for (const g of segs) s += forward(logMel(g));
    return { score: s / segs.length, voiced: y.length / SR };
  }
  return { SR, prepare, segments, logMel, forward, score, setWeights };
})();
if (typeof module !== 'undefined') module.exports = VOX;
