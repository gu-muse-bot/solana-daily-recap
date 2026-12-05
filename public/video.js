// "Make 60s video": renders a vertical 60-second recap video in the
// browser from the same data the page shows. Canvas 2D + MediaRecorder;
// nothing is uploaded anywhere. MP4 is preferred where the browser can
// record it (Safari, newer Chrome), WebM otherwise. Rendering stops if
// the tab loses focus, because a hidden tab stops producing frames.
'use strict';

(function () {
  const btn = document.getElementById('videoBtn');
  if (!btn) return;
  const status = document.getElementById('videoStatus');
  const W = 1080, H = 1920, DUR = 60;
  const pct = (n) => (n >= 0 ? '+' : '') + Number(n).toFixed(1) + '%';
  const usd = (n) => {
    const a = Math.abs(n);
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + Math.round(n).toLocaleString('en-US');
    return '$' + Number(n).toFixed(2);
  };

  function wrap(ctx, text, maxW) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; }
      else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  function drawWrapped(ctx, text, x, y, maxW, lineH, maxLines) {
    const lines = wrap(ctx, text, maxW).slice(0, maxLines);
    lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lineH));
    return y + lines.length * lineH;
  }

  function buildScenes(d) {
    const scenes = [{ kind: 'title', from: 0, to: 5 }];
    const top = (d.insights || []).slice(0, 3);
    const span = 42 / Math.max(top.length, 1);
    top.forEach((ins, i) => scenes.push({ kind: 'insight', ins, from: 5 + i * span, to: 5 + (i + 1) * span }));
    scenes.push({ kind: 'movers', from: 47, to: 54 });
    scenes.push({ kind: 'close', from: 54, to: 60 });
    return scenes;
  }

  function drawFrame(ctx, d, t, scenes) {
    // Background: dark with the Solana gradient as a top bar.
    ctx.fillStyle = '#0B0E17';
    ctx.fillRect(0, 0, W, H);
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, '#9945FF');
    grad.addColorStop(1, '#14F195');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 16);

    const scene = scenes.find((s) => t >= s.from && t < s.to) || scenes[scenes.length - 1];
    const local = t - scene.from;
    ctx.globalAlpha = Math.min(1, local / 0.4);
    ctx.textAlign = 'left';

    if (scene.kind === 'title') {
      ctx.fillStyle = '#14F195';
      ctx.font = '600 40px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('SOLANA DAILY RECAP', 80, 700);
      ctx.fillStyle = '#E8EAF2';
      ctx.font = '700 96px "Be Vietnam Pro", system-ui, sans-serif';
      drawWrapped(ctx, "Today's Solana market, in 60 seconds", 80, 830, W - 160, 118, 3);
      ctx.fillStyle = '#9AA3B8';
      ctx.font = '400 44px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText(new Date(d.generated_at).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), 80, 1150);
    } else if (scene.kind === 'insight') {
      const ins = scene.ins;
      ctx.fillStyle = '#9945FF';
      ctx.font = '600 38px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('INSIGHT', 80, 420);
      ctx.fillStyle = '#E8EAF2';
      ctx.font = '700 72px "Be Vietnam Pro", system-ui, sans-serif';
      const after = drawWrapped(ctx, ins.title, 80, 540, W - 160, 92, 4);
      ctx.font = '400 46px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillStyle = '#C9CEDE';
      drawWrapped(ctx, ins.text, 80, after + 70, W - 160, 66, 9);
    } else if (scene.kind === 'movers') {
      ctx.fillStyle = '#14F195';
      ctx.font = '600 38px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('THE TABLES', 80, 420);
      ctx.fillStyle = '#E8EAF2';
      ctx.font = '700 64px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('Movers of the day', 80, 530);
      const sorted = [...(d.markets || [])].sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h);
      const rows = [...sorted.slice(0, 3), ...sorted.slice(-2)];
      ctx.font = '500 46px "Be Vietnam Pro", system-ui, sans-serif';
      rows.forEach((c, i) => {
        const y = 700 + i * 110;
        ctx.fillStyle = '#E8EAF2';
        ctx.fillText(`${c.symbol.toUpperCase()}  ${usd(c.current_price)}`, 80, y);
        ctx.fillStyle = c.price_change_percentage_24h >= 0 ? '#14F195' : '#FF6B7A';
        const label = pct(c.price_change_percentage_24h);
        ctx.fillText(label, W - 80 - ctx.measureText(label).width, y);
      });
    } else {
      const pool = (d.pools || [])[0];
      ctx.fillStyle = '#E8EAF2';
      ctx.font = '700 80px "Be Vietnam Pro", system-ui, sans-serif';
      drawWrapped(ctx, "That's today in Solana.", 80, 700, W - 160, 100, 2);
      if (pool && pool.attributes) {
        ctx.font = '400 44px "Be Vietnam Pro", system-ui, sans-serif';
        ctx.fillStyle = '#C9CEDE';
        const chg = Number(pool.attributes.price_change_percentage && pool.attributes.price_change_percentage.h24);
        drawWrapped(ctx, `Top trending pool: ${pool.attributes.name}${Number.isFinite(chg) ? ' (' + pct(chg) + ' in 24h)' : ''}`, 80, 950, W - 160, 62, 3);
      }
      ctx.fillStyle = '#9AA3B8';
      ctx.font = '400 40px "Be Vietnam Pro", system-ui, sans-serif';
      ctx.fillText('Full recap: solana-daily-recap-two.vercel.app', 80, 1120);
    }

    ctx.globalAlpha = 1;
    ctx.fillStyle = '#9AA3B8';
    ctx.font = '400 30px "Be Vietnam Pro", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Powered by CoinGecko API', W / 2, H - 60);
    ctx.textAlign = 'left';
  }

  btn.addEventListener('click', async () => {
    const d = window.__recapData;
    if (!d) { status.textContent = 'The recap is still loading. Try again in a moment.'; return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      status.textContent = 'Video export is not supported in this browser. The 60-second script above is ready to copy.';
      return;
    }
    btn.disabled = true;
    status.textContent = 'Preparing fonts…';
    try { await document.fonts.ready; } catch { /* draw with fallback fonts */ }

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const mime = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
      .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
    const stream = canvas.captureStream(30);
    let rec;
    try {
      rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 8_000_000 } : { videoBitsPerSecond: 8_000_000 });
    } catch {
      status.textContent = 'Video export is not supported in this browser. The 60-second script above is ready to copy.';
      btn.disabled = false;
      return;
    }
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    let aborted = false;
    const onVis = () => { if (document.hidden && rec.state === 'recording') { aborted = true; rec.stop(); } };
    document.addEventListener('visibilitychange', onVis);
    const stopped = new Promise((r) => { rec.onstop = r; });
    const scenes = buildScenes(d);
    rec.start(1000);
    const t0 = performance.now();
    await new Promise((resolve) => {
      (function frame() {
        if (aborted) return resolve();
        const el = (performance.now() - t0) / 1000;
        if (el >= DUR) { rec.stop(); return resolve(); }
        drawFrame(ctx, d, el, scenes);
        status.textContent = `Rendering video: ${Math.round(el / DUR * 100)}%. Keep this tab in front.`;
        requestAnimationFrame(frame);
      })();
    });
    await stopped;
    document.removeEventListener('visibilitychange', onVis);
    if (aborted) {
      status.textContent = 'Video stopped: the tab lost focus while rendering. Keep this tab in front and try again.';
      btn.disabled = false;
      return;
    }
    const type = rec.mimeType || mime || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'solana-daily-recap-' + new Date().toISOString().slice(0, 10) + '.' + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    status.textContent = `Video downloaded (${ext.toUpperCase()}, ${(blob.size / 1048576).toFixed(1)} MB, silent: add the script as voice-over).`;
    btn.disabled = false;
  });
})();
