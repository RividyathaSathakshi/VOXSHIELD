// VoxShield UI. Detection runs in js/vox.js; nothing is uploaded.
(() => {
  const $ = id => document.getElementById(id);
  const AI_T = 0.65, HUMAN_T = 0.35, MIN_S = 1.0, MAX_S = 120, REC_S = 10;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const DPR = Math.min(2, window.devicePixelRatio || 1);

  const b64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  const f32 = s => new Float32Array(b64(s));
  const W = window.WEIGHTS;
  VOX.setWeights({ blocks: W.blocks.map(bl => bl.map(l => ({ o: l.o, w: f32(l.w), b: f32(l.b) }))), hw: f32(W.hw), hb: f32(W.hb) });
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  function fitCanvas(c) {
    const r = c.getBoundingClientRect();
    c.width = Math.max(1, Math.round(r.width * DPR)); c.height = Math.max(1, Math.round(r.height * DPR));
    const g = c.getContext('2d'); g.setTransform(DPR, 0, 0, DPR, 0, 0); return [g, r.width, r.height];
  }

  // ---------- hero waveform ----------
  (function hero() {
    const c = $('heroWave'); let g, w, h, t = 0;
    const resize = () => { [g, w, h] = fitCanvas(c); };
    resize(); addEventListener('resize', resize);
    function frame() {
      g.clearRect(0, 0, w, h);
      const n = Math.floor(w / 6), mid = h * .5;
      for (let i = 0; i < n; i++) {
        const x = i * 6 + 2, p = i / n;
        const env = Math.sin(p * Math.PI) ** 1.5;
        const a = (Math.sin(p * 18 + t) * .5 + Math.sin(p * 41 - t * 1.7) * .3 + Math.sin(p * 7 + t * .6) * .4) * env;
        const bh = Math.max(2, Math.abs(a) * h * .9);
        const grad = p < .5 ? `rgba(94,234,212,${.25 + env * .5})` : `rgba(56,189,248,${.25 + env * .5})`;
        g.fillStyle = grad; g.beginPath(); g.roundRect(x, mid - bh / 2, 3, bh, 1.5); g.fill();
      }
      t += .018;
      if (!reduceMotion) requestAnimationFrame(frame);
    }
    frame();
  })();

  // ---------- registry ----------
  $('orgs').innerHTML = REGISTRY.map(e => `<option value="${esc(e.name)}">`).join('');
  const digits = p => (p || '').replace(/\D/g, '').slice(-10);
  function lookup(phone, org) {
    if (!phone && !org) return { status: 'not_checked', org: null };
    const want = phone ? digits(phone) : null, o = (org || '').trim().toLowerCase();
    for (const e of REGISTRY) {
      if (want && e.phones.some(p => digits(p) === want)) return { status: 'verified', org: e.name };
      if (o && o === e.name.toLowerCase()) return want ? { status: 'number_mismatch', org: e.name } : { status: 'organisation_listed', org: e.name };
    }
    return { status: 'not_verified', org: null };
  }
  const REG = {
    verified: ['ok', 'Number verified'], organisation_listed: ['ok', 'Organisation listed'],
    number_mismatch: ['warn', 'Number mismatch'], not_verified: ['mid', 'Not in registry'], not_checked: ['', 'Not checked'],
  };
  const ICON = {
    human: '<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>',
    ai: '<svg viewBox="0 0 24 24"><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/></svg>',
    mid: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 8v4M12 16h.01"/></svg>',
  };
  const VERDICT = {
    likely_human: ['human', 'Likely human', 'This voice sounds like a real person'],
    potentially_ai_generated: ['ai', 'Possible AI clone', 'This voice shows signs of AI generation'],
    unable_to_determine: ['mid', 'Inconclusive', "We can't tell for sure"],
  };
  function message(voice, reg, org) {
    if (voice === 'potentially_ai_generated') return 'Treat this call as suspicious, even if the caller sounds familiar.';
    if (voice === 'unable_to_determine') return 'The clip may be too short, noisy or borderline. Try a longer, clearer recording and verify the caller another way.';
    if (reg === 'verified') return `The number belongs to ${org} in the demo registry. Still verify before sharing anything sensitive.`;
    if (reg === 'number_mismatch') return `But this number isn't one of ${org}'s registered numbers. Call them back on their official number.`;
    if (reg === 'not_verified') return "But the caller isn't in the registry. Unknown doesn't automatically mean fraud.";
    return 'Add the caller number to also check it against the registry.';
  }

  // ---------- tabs ----------
  const tabs = ['demo', 'upload', 'record'], thumb = document.querySelector('.seg-thumb');
  function selectTab(name, focus) {
    tabs.forEach((t, i) => {
      const on = t === name, b = $('tab-' + t);
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('pane-' + t).hidden = !on;
      if (on) { thumb.style.transform = `translateX(${i * 100}%)`; if (focus) b.focus(); }
    });
  }
  tabs.forEach((t, i) => {
    const b = $('tab-' + t);
    b.onclick = () => selectTab(t);
    b.onkeydown = e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
    };
  });

  // ---------- decode + resample ----------
  async function to16k(src) {
    let ch, sr, len;
    if (src.kind === 'pcm') { ch = [src.data]; sr = src.sr; len = src.data.length; }
    else {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      let buf; try { buf = await ctx.decodeAudioData(src.data.slice(0)); } catch { throw new Error("We couldn't read this audio file. Try a WAV or MP3."); } finally { ctx.close(); }
      ch = []; for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c)); sr = buf.sampleRate; len = buf.length;
    }
    const mono = new Float32Array(len); for (const c of ch) for (let i = 0; i < len; i++) mono[i] += c[i] / ch.length;
    if (len / sr > MAX_S) throw new Error(`This clip is longer than ${MAX_S} seconds. Trim it and try again.`);
    if (sr === VOX.SR) return mono;
    const outLen = Math.round(len * VOX.SR / sr), off = new OfflineAudioContext(1, outLen, VOX.SR);
    const b = off.createBuffer(1, len, sr); b.copyToChannel(mono, 0);
    const s = off.createBufferSource(); s.buffer = b; s.connect(off.destination); s.start();
    return (await off.startRendering()).getChannelData(0);
  }

  // ---------- waveform ----------
  let source = null, pcm16 = null, previewUrl = null;
  function drawWave(y, progress = 0) {
    const [g, w, h] = fitCanvas($('wave'));
    const bars = Math.floor(w / 4), step = Math.max(1, Math.floor(y.length / bars));
    let peak = 1e-6; for (let i = 0; i < y.length; i += 8) peak = Math.max(peak, Math.abs(y[i]));
    for (let b = 0; b < bars; b++) {
      let m = 0; for (let i = b * step, e = Math.min(y.length, i + step); i < e; i += 4) m = Math.max(m, Math.abs(y[i]));
      const bh = Math.max(2, (m / peak) * (h - 6));
      g.fillStyle = b / bars < progress ? '#eef1f8' : 'rgba(94,234,212,.75)';
      g.beginPath(); g.roundRect(b * 4, (h - bh) / 2, 2.5, bh, 1.25); g.fill();
    }
  }
  async function setSource(src, label, blob) {
    source = src; pcm16 = null;
    document.querySelectorAll('.clip').forEach(c => c.setAttribute('aria-pressed', c.dataset.kind === src.demo));
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = blob ? URL.createObjectURL(blob) : null;
    stopPlay(); $('preview').src = previewUrl || '';
    $('chosen').textContent = label; $('chosenLen').textContent = 'Reading audio…';
    $('waveBox').hidden = false; $('goHint').textContent = ''; go.querySelector('.go-label').textContent = 'Scan voice';
    $('go').disabled = true;
    try {
      pcm16 = await to16k(src);
      $('chosenLen').textContent = `${(pcm16.length / VOX.SR).toFixed(1)} s · ready to scan`;
      drawWave(pcm16); $('go').disabled = false;
    } catch (e) { $('chosenLen').textContent = e.message; }
  }
  addEventListener('resize', () => { if (pcm16 && !$('waveBox').hidden) drawWave(pcm16, playProgress()); });

  // playback
  const audio = $('preview'); let raf = 0;
  const playProgress = () => audio.duration ? audio.currentTime / audio.duration : 0;
  function tick() {
    const p = playProgress(); $('playhead').style.left = (p * 100) + '%';
    if (pcm16) drawWave(pcm16, p);
    if (!audio.paused) raf = requestAnimationFrame(tick);
  }
  function stopPlay() { audio.pause(); cancelAnimationFrame(raf); $('play').classList.remove('playing'); $('waveWrap').classList.remove('playing-wave'); }
  $('play').onclick = () => {
    if (!previewUrl) return;
    if (audio.paused) { audio.play(); $('play').classList.add('playing'); $('play').setAttribute('aria-label', 'Pause clip'); $('waveWrap').classList.add('playing-wave'); tick(); }
    else { stopPlay(); $('play').setAttribute('aria-label', 'Play clip'); }
  };
  audio.onended = () => { stopPlay(); audio.currentTime = 0; if (pcm16) drawWave(pcm16, 0); };
  $('waveWrap').onclick = e => {
    if (!audio.duration) return;
    const r = e.currentTarget.getBoundingClientRect(); audio.currentTime = ((e.clientX - r.left) / r.width) * audio.duration; tick();
  };

  // demo clips
  for (const kind of ['real', 'fake']) {
    $(kind === 'real' ? 'demoReal' : 'demoFake').onclick = () => {
      const buf = b64(DEMO[kind]); $('file').value = '';
      setSource({ kind: 'buffer', data: buf, demo: kind }, kind === 'real' ? 'Human speaker (demo)' : 'AI-cloned voice (demo)', new Blob([buf], { type: 'audio/wav' }));
    };
  }
  // upload
  async function useFile(f) {
    if (!f) return;
    if (f.type && !/^(audio|video)\//.test(f.type)) { $('goHint').textContent = "That file isn't audio. Try a WAV or MP3."; return; }
    setSource({ kind: 'buffer', data: await f.arrayBuffer() }, f.name, f);
  }
  $('file').onchange = () => useFile($('file').files[0]);
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => useFile(e.dataTransfer.files[0]));

  // ---------- recording ----------
  let rec = null; const CIRC = 339.3;
  function wavBlob(pcm, sr) {
    const n = pcm.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new Blob([buf], { type: 'audio/wav' });
  }
  const levels = [];
  function drawLive() {
    const [g, w, h] = fitCanvas($('live')); const n = Math.floor(w / 4);
    const L = levels.slice(-n);
    L.forEach((l, i) => { const bh = Math.max(2, Math.min(1, l * 6) * h); g.fillStyle = 'rgba(251,113,133,.85)'; g.beginPath(); g.roundRect(w - (L.length - i) * 4, (h - bh) / 2, 2.5, bh, 1.25); g.fill(); });
  }
  function stopRec() {
    if (!rec) return;
    const r = rec; rec = null;
    clearInterval(r.timer); clearTimeout(r.end);
    r.proc.disconnect(); r.src.disconnect(); r.stream.getTracks().forEach(x => x.stop());
    const n = r.chunks.reduce((a, c) => a + c.length, 0), pcm = new Float32Array(n); let o = 0;
    for (const c of r.chunks) { pcm.set(c, o); o += c.length; }
    const sr = r.ctx.sampleRate; r.ctx.close();
    $('rec').classList.remove('on'); $('rec').setAttribute('aria-label', 'Start recording');
    $('recProg').style.strokeDashoffset = CIRC;
    const secs = n / sr;
    $('recTitle').textContent = 'Tap to record again';
    $('recstate').textContent = `Got ${secs.toFixed(1)} s of audio.`;
    $('file').value = '';
    setSource({ kind: 'pcm', data: pcm, sr }, 'Your recording', wavBlob(pcm, sr));
  }
  $('rec').onclick = async () => {
    if (rec) return stopRec();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { $('recTitle').textContent = 'Microphone blocked'; $('recstate').textContent = 'Allow microphone access in your browser settings, or upload a file instead.'; return; }
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(2048, 1, 1), chunks = [];
    levels.length = 0;
    proc.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0); chunks.push(new Float32Array(d));
      let s = 0; for (const x of d) s += x * x; levels.push(Math.sqrt(s / d.length)); drawLive();
    };
    src.connect(proc); proc.connect(ctx.destination);
    const t0 = performance.now();
    rec = { ctx, src, proc, stream, chunks };
    $('rec').classList.add('on'); $('rec').setAttribute('aria-label', 'Stop recording');
    $('recTitle').textContent = 'Recording…';
    rec.timer = setInterval(() => {
      const el = (performance.now() - t0) / 1000;
      $('recProg').style.strokeDashoffset = CIRC * (1 - Math.min(1, el / REC_S));
      $('recstate').textContent = `${Math.max(0, Math.ceil(REC_S - el))} s left. Tap to stop early.`;
    }, 100);
    rec.end = setTimeout(stopRec, REC_S * 1000);
  };

  // ---------- spectrogram ----------
  const STOPS = [[0, [8, 10, 22]], [.3, [32, 40, 110]], [.55, [56, 140, 200]], [.78, [94, 234, 212]], [1, [240, 255, 250]]];
  const cmap = v => {
    v = Math.max(0, Math.min(1, v));
    for (let i = 1; i < STOPS.length; i++) if (v <= STOPS[i][0]) {
      const [a, ca] = STOPS[i - 1], [b, cb] = STOPS[i], t = (v - a) / (b - a);
      return ca.map((x, k) => Math.round(x + (cb[k] - x) * t));
    }
    return STOPS[STOPS.length - 1][1];
  };
  function drawSpec(y) {
    const seg = VOX.segments(VOX.prepare(y))[0], S = VOX.logMel(seg), M = 64, F = 401;
    let lo = Infinity, hi = -Infinity; for (const v of S) { if (v < lo) lo = v; if (v > hi) hi = v; }
    const off = document.createElement('canvas'); off.width = F; off.height = M;
    const og = off.getContext('2d'), img = og.createImageData(F, M);
    for (let m = 0; m < M; m++) for (let f = 0; f < F; f++) {
      const [r, g, b] = cmap((S[m * F + f] - lo) / (hi - lo)), i = ((M - 1 - m) * F + f) * 4;
      img.data[i] = r; img.data[i + 1] = g; img.data[i + 2] = b; img.data[i + 3] = 255;
    }
    og.putImageData(img, 0, 0);
    const [g, w, h] = fitCanvas($('spec')); g.imageSmoothingEnabled = true; g.drawImage(off, 0, 0, w, h);
  }

  // ---------- gauge ----------
  const ARC = 527.8, out = $('out');
  // Shown as a 0.01-0.99 score, never "100%": it is a model score, not a certainty.
  const shown = v => Math.min(.99, Math.max(.01, v));
  function countTo(el, to) {
    const fmt = v => v.toFixed(2);
    if (reduceMotion) { el.textContent = fmt(to); return; }
    const t0 = performance.now(), d = 900;
    const step = t => { const p = Math.min(1, (t - t0) / d), e = 1 - Math.pow(1 - p, 3); el.textContent = fmt(to * e); if (p < 1) requestAnimationFrame(step); };
    requestAnimationFrame(step);
  }

  // ---------- analyse ----------
  const go = $('go');
  go.onclick = async () => {
    if (!source) return;
    go.disabled = true; go.classList.add('busy'); go.querySelector('.go-label').textContent = 'Scanning…';
    out.dataset.state = 'busy'; $('gNum').textContent = '…'; $('vChip').hidden = true;
    $('vTitle').textContent = 'Listening closely'; $('vText').textContent = 'Cleaning the audio and running the model on your device.';
    const wrap = $('waveWrap'); wrap.style.setProperty('--w', wrap.clientWidth + 'px'); wrap.classList.add('scanning');
    if (matchMedia('(max-width: 900px)').matches) out.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
    await sleep(reduceMotion ? 30 : 650);
    const t0 = performance.now();
    try {
      const y = pcm16 || await to16k(source);
      let voice, score = null;
      const secs = VOX.prepare(y).length / VOX.SR;
      if (secs < MIN_S) voice = 'unable_to_determine';
      else {
        score = VOX.score(y).score;
        voice = score >= AI_T ? 'potentially_ai_generated' : score <= HUMAN_T ? 'likely_human' : 'unable_to_determine';
      }
      const ms = performance.now() - t0;
      const reg = lookup($('phone').value, $('org').value);
      const [state, chip, title] = VERDICT[voice];
      out.dataset.state = state;
      $('gArc').style.strokeDashoffset = score === null ? ARC : ARC * (1 - shown(score));
      if (score === null) $('gNum').textContent = 'n/a'; else countTo($('gNum'), shown(score));
      $('vChip').innerHTML = ICON[state] + chip; $('vChip').hidden = false;
      $('vTitle').textContent = title; $('vText').textContent = message(voice, reg.status, reg.org);
      const [rc, rl] = REG[reg.status];
      $('fReg').className = rc; $('fReg').textContent = rl + (reg.org ? ` · ${reg.org}` : '');
      $('fSecs').textContent = `${secs.toFixed(1)} s`;
      $('fScore').textContent = score === null ? 'n/a' : (score >= AI_T ? 'Above' : score <= HUMAN_T ? 'Below' : 'Between') + (score >= AI_T ? ' 0.65' : score <= HUMAN_T ? ' 0.35' : ' 0.35 and 0.65');
      $('fTime').textContent = `${(ms / 1000).toFixed(2)} s`;
      $('details').hidden = false;
      try { drawSpec(y); } catch { /* clip too quiet for a spectrogram */ }
    } catch (e) {
      out.dataset.state = 'ai'; $('gNum').textContent = '!';
      $('vChip').hidden = true; $('vTitle').textContent = 'Something went wrong'; $('vText').textContent = e.message || String(e);
      $('details').hidden = true;
    } finally {
      wrap.classList.remove('scanning');
      go.disabled = false; go.classList.remove('busy'); go.querySelector('.go-label').textContent = 'Scan again';
    }
  };
})();
