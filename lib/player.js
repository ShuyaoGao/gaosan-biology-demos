/* ==========================================================================
 * 播放器：互动版（播放 / 逐句 / 沙盒）与渲染模式（#render）
 * ========================================================================== */
'use strict';
(function () {
  const EP = window.EPISODE;
  const film = makeFilm(EP);
  window.__film = film;
  const RENDER = /render/.test(location.hash);
  const cv = document.getElementById('cv');
  const ctx = cv.getContext('2d');

  /* ---------------- 渲染模式：给 Playwright 用 ---------------- */
  if (RENDER) {
    document.body.classList.add('render');
    cv.width = W; cv.height = H; cv.style.width = W + 'px'; cv.style.height = H + 'px';
    window.__meta = {
      id: EP.id, title: EP.title, duration: film.duration, fps: FPS,
      events: film.events, caps: film.caps.map(c => ({ t0: c.t0, t1: c.t1, text: capPlain(c.text) })),
      music: EP.music || { seed: 7, mood: 'calm' },
    };
    window.__renderFrame = T => { ctx.setTransform(1, 0, 0, 1, 0, 0); film.drawFrame(ctx, T); };
    window.__ready = fontsReady().then(() => { window.__renderFrame(0); return true; });
    return;
  }

  /* ---------------- 互动版 ---------------- */
  document.title = `${EP.id} ${EP.title}`;
  const $ = s => document.querySelector(s);
  const st = { T: 0, playing: false, rate: 1, step: /step/.test(location.hash), stopAt: null, sandbox: false, sfx: true, music: false };
  let dpr = 1, scale = 1;

  function fit() {
    const wrap = $('#stage');
    const bw = wrap.clientWidth, bh = wrap.clientHeight;
    const s = Math.min(bw / W, bh / H);
    const cw = Math.floor(W * s), ch = Math.floor(H * s);
    dpr = window.devicePixelRatio || 1;
    cv.style.width = cw + 'px'; cv.style.height = ch + 'px';
    cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    scale = cw / W;
    draw();
  }
  function baseTransform() { ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0); }

  /* 段落刻度 */
  const tl = $('#tl'), marks = $('#marks');
  tl.max = film.duration; tl.step = 0.01;
  EP.scenes.forEach(s => {
    const m = document.createElement('div'); m.className = 'mark';
    m.style.left = (100 * s.t0 / film.duration) + '%'; m.title = s.name;
    m.onclick = () => seek(s.t0 + 0.001);
    marks.appendChild(m);
  });
  const sel = $('#scenes');
  EP.scenes.forEach((s, i) => { const o = document.createElement('option'); o.value = i; o.textContent = `${i + 1}. ${s.name}`; sel.appendChild(o); });
  sel.onchange = () => { const s = EP.scenes[+sel.value]; seek(s.t0 + 0.001); };

  function seek(T) { st.T = clamp(T, 0, film.duration - 0.001); st.stopAt = null; draw(); }
  function fmtT(x) { const m = Math.floor(x / 60), s = Math.floor(x % 60); return `${m}:${String(s).padStart(2, '0')}`; }

  /* 逐句：每按一次，从上一句结束播到这一句结束 */
  function capIndexAt(T) {
    let k = -1;
    film.caps.forEach((c, i) => { if (c.t1 <= T + 0.02) k = i; });
    return k; // 已经讲完的最后一句
  }
  function stepNext() {
    if (st.sandbox) return;
    const k = capIndexAt(st.T);
    const next = film.caps[k + 1];
    st.stopAt = next ? next.t1 : film.duration - 0.001;
    if (next && st.T < next.t0 - 6) st.T = next.t0 - 0.3; // 跳过过长的空白
    st.playing = true; ui();
  }
  function stepPrev() {
    const k = capIndexAt(st.T - 0.05);
    const prev = film.caps[k - 1];
    st.T = prev ? prev.t1 : 0; st.playing = false; st.stopAt = null; draw(); ui();
  }

  /* 音效 */
  let lastT = 0;
  function fireEvents(a, b) {
    if (!st.sfx || b <= a || b - a > 0.5) return;
    for (const e of film.events) if (e.t >= a && e.t < b) SFX.play(e.name, e.vol);
  }

  let prevNow = performance.now();
  function loop(now) {
    const dt = Math.min(0.1, (now - prevNow) / 1000); prevNow = now;
    if (st.sandbox) { sandboxTick(dt); }
    else if (st.playing) {
      const a = st.T;
      st.T += dt * st.rate;
      if (st.stopAt != null && st.T >= st.stopAt) { st.T = st.stopAt; st.playing = false; st.stopAt = null; }
      if (st.T >= film.duration - 0.001) { st.T = film.duration - 0.001; st.playing = false; }
      fireEvents(a, st.T);
      draw(); ui();
    }
    requestAnimationFrame(loop);
  }

  function draw() {
    if (st.sandbox) return sandboxDraw();
    baseTransform();
    film.drawFrame(ctx, st.T, { safe: true });
  }
  function ui() {
    tl.value = st.T;
    $('#time').textContent = `${fmtT(st.T)} / ${fmtT(film.duration)}`;
    $('#play').textContent = st.playing ? '❚❚ 暂停' : '▶ 播放';
    $('#stepMode').classList.toggle('on', st.step);
    $('#next').style.display = st.step ? '' : 'none';
    $('#prev').style.display = st.step ? '' : 'none';
    $('#play').style.display = st.step ? 'none' : '';
    const s = film.sceneAt(st.T); if (+sel.value !== s.idx) sel.value = s.idx;
    const k = capIndexAt(st.T); $('#capno').textContent = st.step ? `第 ${k + 1} / ${film.caps.length} 句` : '';
  }

  $('#play').onclick = () => { if (st.T >= film.duration - 0.01) st.T = 0; st.playing = !st.playing; st.stopAt = null; Music.toggle(st.music && st.playing); ui(); };
  $('#stepMode').onclick = () => { st.step = !st.step; st.playing = false; st.stopAt = null; ui(); };
  $('#next').onclick = stepNext;
  $('#prev').onclick = stepPrev;
  tl.oninput = () => { st.playing = false; seek(+tl.value); ui(); };
  $('#rate').onchange = e => { st.rate = +e.target.value; };
  $('#sfx').onclick = e => { st.sfx = !st.sfx; e.target.classList.toggle('on', st.sfx); SFX.unlock(); };
  $('#music').onclick = e => { st.music = !st.music; e.target.classList.toggle('on', st.music); SFX.unlock(); Music.toggle(st.music); };
  $('#full').onclick = () => { const el = document.documentElement; if (!document.fullscreenElement) el.requestFullscreen?.(); else document.exitFullscreen?.(); };
  $('#sfx').classList.toggle('on', st.sfx);
  cv.addEventListener('click', () => { if (st.sandbox) return; SFX.unlock(); if (st.step) stepNext(); else $('#play').click(); });
  window.addEventListener('keydown', e => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    if (e.code === 'Space') { e.preventDefault(); if (st.step) stepNext(); else $('#play').click(); }
    else if (e.code === 'ArrowRight' || e.code === 'PageDown') { e.preventDefault(); if (st.step) stepNext(); else seek(st.T + 5), ui(); }
    else if (e.code === 'ArrowLeft' || e.code === 'PageUp') { e.preventDefault(); if (st.step) stepPrev(); else seek(st.T - 5), ui(); }
    else if (e.key === 's' || e.key === 'S') $('#stepMode').click();
    else if (e.key === 'f' || e.key === 'F') $('#full').click();
  });
  window.addEventListener('resize', fit);

  /* ---------------- 沙盒 ---------------- */
  const SB = EP.sandbox;
  const P = {}; let S = null, drag = null;
  if (!SB) $('#sbBtn').style.display = 'none';
  else {
    $('#sbTitle').textContent = SB.title || '沙盒';
    $('#sbHint').textContent = SB.hint || '';
    const box = $('#sbControls');
    (SB.controls || []).forEach(c => {
      P[c.key] = c.value;
      const row = document.createElement('label'); row.className = 'ctl';
      if (c.type === 'select') {
        row.innerHTML = `<span>${c.label}</span><select></select>`;
        const s = row.querySelector('select');
        c.options.forEach(o => { const op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; s.appendChild(op); });
        s.value = c.value; s.onchange = () => { P[c.key] = isNaN(+s.value) ? s.value : +s.value; if (c.reset && SB.init) S = SB.init(P); };
      } else if (c.type === 'toggle') {
        row.innerHTML = `<span>${c.label}</span><input type="checkbox">`;
        const i = row.querySelector('input'); i.checked = !!c.value; i.onchange = () => { P[c.key] = i.checked; if (c.reset && SB.init) S = SB.init(P); };
      } else {
        row.innerHTML = `<span>${c.label}</span><input type="range" min="${c.min}" max="${c.max}" step="${c.step || 0.01}" value="${c.value}"><b></b>`;
        const i = row.querySelector('input'), b = row.querySelector('b');
        const show = () => b.textContent = (c.fmt ? c.fmt(P[c.key]) : fmt(P[c.key], 2)) + (c.unit ? ' ' + c.unit : '');
        i.oninput = () => { P[c.key] = +i.value; show(); if (c.reset && SB.init) S = SB.init(P); };
        show();
      }
      box.appendChild(row);
    });
    (SB.buttons || []).forEach(bt => {
      const b = document.createElement('button'); b.textContent = bt.label; b.className = 'sbb';
      b.onclick = () => { const r = bt.action(P, S); if (r) S = r; };
      if (bt.hidden != null) b.__hid = bt.hidden;
      box.appendChild(b);
    });
    (SB.handles || []).forEach(h => { P[h.key] = [h.x, h.y]; });
    const reset = document.createElement('button'); reset.textContent = '复位'; reset.className = 'sbb';
    reset.onclick = () => {
      (SB.controls || []).forEach(c => { P[c.key] = c.value; });
      (SB.handles || []).forEach(h => { P[h.key] = [h.x, h.y]; });
      box.querySelectorAll('label.ctl').forEach((row, i) => {
        const c = SB.controls[i], inp = row.querySelector('input,select');
        if (inp.type === 'checkbox') inp.checked = !!c.value; else inp.value = c.value;
        inp.dispatchEvent(new Event('input')); inp.dispatchEvent(new Event('change'));
      });
      S = SB.init ? SB.init(P) : {};
    };
    box.appendChild(reset);
    S = SB.init ? SB.init(P) : {};
    $('#sbBtn').onclick = () => {
      st.sandbox = !st.sandbox; st.playing = false;
      document.body.classList.toggle('sb', st.sandbox);
      $('#sbBtn').classList.toggle('on', st.sandbox);
      fit(); ui();
    };
    const toLogical = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
    cv.addEventListener('pointerdown', e => {
      if (!st.sandbox) return;
      const [x, y] = toLogical(e);
      let best = null, bd = 1e9;
      (SB.handles || []).forEach(h => { if (hid(h)) return; const p = P[h.key]; const d = Math.hypot(p[0] - x, p[1] - y); if (d < (h.r || 40) && d < bd) { bd = d; best = h; } });
      if (best) { drag = best; cv.setPointerCapture(e.pointerId); }
      if (SB.onPointer) { const r = SB.onPointer('down', x, y, P, S); if (r) S = r; }
    });
    cv.addEventListener('pointermove', e => {
      if (!st.sandbox) return;
      const [x, y] = toLogical(e);
      if (drag) {
        let p = [clamp(x, 0, W), clamp(y, 80, 900)];
        if (drag.constrain) p = drag.constrain(p[0], p[1], P) || p;
        P[drag.key] = p;
      }
      cv.style.cursor = drag || (SB.handles || []).some(h => !hid(h) && Math.hypot(P[h.key][0] - x, P[h.key][1] - y) < (h.r || 40)) ? 'grab' : 'default';
      if (SB.onPointer) { const r = SB.onPointer('move', x, y, P, S); if (r) S = r; }
    });
    cv.addEventListener('pointerup', e => { drag = null; if (st.sandbox && SB.onPointer) { const [x, y] = toLogical(e); const r = SB.onPointer('up', x, y, P, S); if (r) S = r; } });
  }
  /* 沙盒代码或拖动点改了 P 里的值时，把控件同步过来 */
  function syncControls() {
    const rows = document.querySelectorAll('#sbControls label.ctl');
    document.querySelectorAll('#sbControls button.sbb').forEach(b => { if (b.__hid == null) return; const h = typeof b.__hid === 'function' ? !!b.__hid(P) : !!b.__hid; const d = h ? 'none' : ''; if (b.style.display !== d) b.style.display = d; });
    (SB.controls || []).forEach((c, i) => {
      if (rows[i] && c.hidden != null) { const h = typeof c.hidden === 'function' ? !!c.hidden(P) : !!c.hidden; const d = h ? 'none' : ''; if (rows[i].style.display !== d) rows[i].style.display = d; }
      const inp = rows[i] && rows[i].querySelector('input,select'); if (!inp || document.activeElement === inp) return;
      if (inp.type === 'checkbox') { if (inp.checked !== !!P[c.key]) inp.checked = !!P[c.key]; return; }
      if (String(inp.value) !== String(P[c.key]) && +inp.value !== +P[c.key]) {
        inp.value = P[c.key];
        const b = rows[i].querySelector('b'); if (b) b.textContent = (c.fmt ? c.fmt(P[c.key]) : fmt(P[c.key], 2)) + (c.unit ? ' ' + c.unit : '');
      }
    });
  }
  function sandboxTick(dt) {
    if (SB.update) { const r = SB.update(P, S, dt); if (r) S = r; }
    syncControls();
    sandboxDraw();
  }
  function hid(h) { return typeof h.hidden === 'function' ? !!h.hidden(P) : !!h.hidden; }
  function sandboxDraw() {
    baseTransform();
    ctx.save();
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, W, H); resetStyle(ctx);
    try { SB.draw(ctx, P, S); } catch (err) { resetStyle(ctx); ctx.fillStyle = C.red; ctx.font = `30px ${FONT_SANS}`; ctx.fillText('沙盒出错：' + err.message, 960, 500); }
    resetStyle(ctx);
    // 沙盒中的拖动点
    (SB.handles || []).forEach(h => {
      if (hid(h)) return;
      const p = P[h.key];
      ctx.beginPath(); ctx.arc(p[0], p[1], 16, 0, 7); ctx.fillStyle = 'rgba(11,95,176,0.18)'; ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = C.blue; ctx.setLineDash([5, 5]); ctx.beginPath(); ctx.arc(p[0], p[1], 24, 0, 7); ctx.stroke(); ctx.setLineDash([]);
    });
    ctx.restore();
  }

  fontsReady().then(() => { fit(); ui(); });
  fit(); ui();
  requestAnimationFrame(loop);
})();
