// VoxShield demo UI. Detection runs in js/vox.js; nothing is uploaded.
(() => {
  const $ = id => document.getElementById(id);
  const AI_T = 0.65, HUMAN_T = 0.35, MIN_S = 1.0, MAX_S = 120, REC_S = 10;
  const ADVICE = "Do not share OTPs, passwords or banking details. Hang up and call the organisation back on its official number.";

  const b64 = s => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  const f32 = s => new Float32Array(b64(s));
  const W = window.WEIGHTS;
  VOX.setWeights({ blocks: W.blocks.map(bl => bl.map(l => ({ o: l.o, w: f32(l.w), b: f32(l.b) }))), hw: f32(W.hw), hb: f32(W.hb) });

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const icon = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const I = {
    ok: icon('<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>'),
    warn: icon('<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>'),
    mid: icon('<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/>'),
    phone: icon('<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'),
    info: icon('<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>'),
  };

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
    verified: ['ok', 'Number is in the registry'],
    organisation_listed: ['ok', 'Organisation is in the registry'],
    number_mismatch: ['warn', "Number doesn't match this organisation"],
    not_verified: ['mid', 'Caller not found in the registry'],
    not_checked: ['none', 'Registry not checked'],
  };
  const VERDICT = {
    likely_human: ['v-ok', I.ok, 'Likely a human voice'],
    potentially_ai_generated: ['v-warn', I.warn, 'Possibly AI-generated'],
    unable_to_determine: ['v-mid', I.mid, "Can't tell for sure"],
  };
  function message(voice, reg, org) {
    if (voice === 'potentially_ai_generated') return 'This voice shows signs of AI generation. Treat the call as suspicious, even if the caller sounds familiar.';
    if (voice === 'unable_to_determine') return 'The sample may be too short, noisy or borderline. Try a longer, clearer clip and verify the caller independently.';
    if (reg === 'verified') return `The voice sounds human and the number belongs to ${org} in the demo registry. Still verify before sharing anything sensitive.`;
    if (reg === 'number_mismatch') return `The voice sounds human, but this number is not one of ${org}'s registered numbers. Call them back on their official number.`;
    if (reg === 'not_verified') return "The voice sounds human, but the caller isn't in the registry. Unknown doesn't automatically mean fraud.";
    return 'The voice sounds human. Add the caller number to also check it against the registry.';
  }

  // ---------- tabs ----------
  const tabs = ['demo', 'upload', 'record'];
  function selectTab(name, focus) {
    for (const t of tabs) {
      const on = t === name, b = $('tab-' + t);
      b.setAttribute('aria-selected', on); b.tabIndex = on ? 0 : -1; $('pane-' + t).hidden = !on;
      if (on && focus) b.focus();
    }
  }
  tabs.forEach((t, i) => {
    const b = $('tab-' + t);
    b.onclick = () => selectTab(t);
    b.onkeydown = e => {
      const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
      if (d) { e.preventDefault(); selectTab(tabs[(i + d + tabs.length) % tabs.length], true); }
    };
  });

  // ---------- source selection ----------
  let source = null, previewUrl = null;
  function setSource(src, label, blob) {
    source = src;
    document.querySelectorAll('.choice').forEach(c => c.setAttribute('aria-pressed', c.dataset.kind === src.demo));
    $('chosen').textContent = label;
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    previewUrl = blob ? URL.createObjectURL(blob) : null;
    $('preview').src = previewUrl || ''; $('preview').hidden = !previewUrl;
    $('selected').hidden = false;
    $('go').disabled = false; $('goHint').textContent = '';
  }
  for (const kind of ['real', 'fake']) {
    $(kind === 'real' ? 'demoReal' : 'demoFake').onclick = () => {
      const buf = b64(DEMO[kind]);
      $('file').value = '';
      setSource({ kind: 'buffer', data: buf, demo: kind }, kind === 'real' ? 'Demo clip: human voice' : 'Demo clip: AI-generated voice', new Blob([buf], { type: 'audio/wav' }));
    };
  }
  async function useFile(f) {
    if (!f) return;
    if (f.type && !f.type.startsWith('audio/') && !f.type.startsWith('video/')) { $('goHint').textContent = 'That file is not audio. Try a WAV or MP3.'; return; }
    setSource({ kind: 'buffer', data: await f.arrayBuffer() }, f.name, f);
  }
  $('file').onchange = () => useFile($('file').files[0]);
  const drop = $('drop');
  ['dragenter', 'dragover'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(ev => drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => useFile(e.dataTransfer.files[0]));

  // ---------- recording ----------
  let rec = null;
  const CIRC = 289;
  function wavBlob(pcm, sr) {
    const n = pcm.length, buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt '); v.setUint32(16, 16, true);
    v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, sr, true); v.setUint32(28, sr * 2, true);
    v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
    return new Blob([buf], { type: 'audio/wav' });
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
    $('recProg').style.strokeDashoffset = CIRC; $('level').style.width = '0';
    $('recTitle').textContent = 'Record up to 10 seconds';
    const secs = n / sr;
    $('recstate').textContent = `Recorded ${secs.toFixed(1)} s. Tap the mic to record again.`;
    $('file').value = '';
    setSource({ kind: 'pcm', data: pcm, sr }, `Your recording (${secs.toFixed(1)} s)`, wavBlob(pcm, sr));
  }
  $('rec').onclick = async () => {
    if (rec) return stopRec();
    let stream;
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch { $('recstate').textContent = 'Microphone access was blocked. Allow it in your browser settings, or upload a file instead.'; return; }
    const ctx = new AudioContext(), src = ctx.createMediaStreamSource(stream), proc = ctx.createScriptProcessor(4096, 1, 1), chunks = [];
    proc.onaudioprocess = e => {
      const d = e.inputBuffer.getChannelData(0); chunks.push(new Float32Array(d));
      let s = 0; for (const x of d) s += x * x; $('level').style.width = Math.min(100, Math.sqrt(s / d.length) * 400) + '%';
    };
    src.connect(proc); proc.connect(ctx.destination);
    const t0 = performance.now();
    rec = { ctx, src, proc, stream, chunks };
    $('rec').classList.add('on'); $('rec').setAttribute('aria-label', 'Stop recording');
    $('recTitle').textContent = 'Recording…';
    rec.timer = setInterval(() => {
      const el = (performance.now() - t0) / 1000;
      $('recProg').style.strokeDashoffset = CIRC * (1 - Math.min(1, el / REC_S));
      $('recstate').textContent = `${Math.max(0, REC_S - el).toFixed(0)} s left. Tap to stop early.`;
    }, 200);
    rec.end = setTimeout(stopRec, REC_S * 1000);
  };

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

  // ---------- analyse ----------
  const go = $('go'), body = $('resultBody');
  function show(html) {
    $('empty').hidden = true; body.hidden = false;
    body.innerHTML = html; body.classList.remove('reveal'); void body.offsetWidth; body.classList.add('reveal');
    if (window.matchMedia('(max-width: 860px)').matches) $('out').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  go.onclick = async () => {
    if (!source) return;
    go.disabled = true; go.classList.add('busy'); go.querySelector('.go-label').textContent = 'Analysing…';
    await new Promise(r => setTimeout(r, 30));
    const t0 = performance.now();
    try {
      const y = await to16k(source);
      await new Promise(r => setTimeout(r, 0));
      let voice, score = null;
      const secs = VOX.prepare(y).length / VOX.SR;
      if (secs < MIN_S) voice = 'unable_to_determine';
      else {
        score = VOX.score(y).score;
        voice = score >= AI_T ? 'potentially_ai_generated' : score <= HUMAN_T ? 'likely_human' : 'unable_to_determine';
      }
      const reg = lookup($('phone').value, $('org').value);
      const [vc, vi, vl] = VERDICT[voice], [rc, rl] = REG[reg.status];
      const pct = score === null ? null : Math.round(score * 100);
      const ms = performance.now() - t0;
      show(`
        <div class="verdict ${vc}">${vi}<div><strong>${vl}</strong><small>${secs < MIN_S ? 'Less than 1 s of voiced audio found' : 'Based on ' + secs.toFixed(1) + ' s of voiced audio'}</small></div></div>
        ${pct === null ? '' : `
        <div class="scale-head"><span>AI likelihood</span><b>${pct}%</b></div>
        <div class="scale" role="img" aria-label="AI score ${score.toFixed(3)} on a scale from 0 to 1"><span class="mark" style="left:${Math.max(1, Math.min(99, pct))}%"></span></div>
        <div class="scale-legend"><span>Human</span><span>Unsure</span><span>AI</span></div>`}
        <div class="reg">${I.phone}<div><b class="${rc}">${rl}${reg.org ? ': ' + esc(reg.org) : ''}</b></div></div>
        <p class="msg">${esc(message(voice, reg.status, reg.org))}</p>
        <div class="advice">${I.info}<span>${ADVICE}</span></div>
        <p class="meta">AI score ${score === null ? 'n/a' : score.toFixed(3)} · analysed in ${(ms / 1000).toFixed(1)} s on this device</p>`);
    } catch (e) {
      show(`<div class="verdict v-warn">${I.warn}<div><strong>Something went wrong</strong><small class="err">${esc(e.message || e)}</small></div></div>`);
    } finally {
      go.disabled = false; go.classList.remove('busy'); go.querySelector('.go-label').textContent = 'Check this voice';
    }
  };
})();
