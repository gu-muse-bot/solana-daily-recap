// "Make 60s video": renders a vertical (9:16) 60-second recap video in the
// browser from the same data the page shows. Canvas 2D + MediaRecorder;
// nothing is uploaded anywhere. MP4 is preferred where the browser can
// record it, WebM otherwise. Rendering stops if the tab is hidden, because
// a hidden tab stops producing frames.
'use strict';

(function () {
  const btn = document.getElementById('videoBtn');
  if (!btn) return;
  const status = document.getElementById('videoStatus');

  const W = 1080, H = 1920, DUR = 60, PAD = 84;
  const FONT = '"Be Vietnam Pro", system-ui, -apple-system, "Segoe UI", sans-serif';
  const C = {
    bg: '#05060C', text: '#F4F5FB', soft: '#B9C0D4', dim: '#7A8299',
    purple: '#9945FF', green: '#14F195', red: '#FF4D6D',
  };
  const TAGS = {
    market_context: 'Market context', biggest_gainer: 'Top mover', biggest_loser: 'Top mover',
    sol_vs_ecosystem: 'SOL vs ecosystem', trending_pool: 'On-chain pools', market_breadth: 'Market breadth',
  };
  const TICKER_Y = H - 226, FOOTER_Y = H - 64;

  // ---------- helpers ----------
  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const easeOut = (p) => 1 - Math.pow(1 - clamp(p), 3);
  const easeBack = (p) => { p = clamp(p); const c = 1.4; return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2); };
  const pct = (n, dp = 1) => (n >= 0 ? '+' : '−') + Math.abs(Number(n)).toFixed(dp) + '%';
  const usd = (n) => {
    const a = Math.abs(n);
    if (a >= 1e12) return '$' + (n / 1e12).toFixed(2) + 'T';
    if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    if (a >= 1) return '$' + Number(n).toFixed(2);
    return '$' + Number(n).toPrecision(3);
  };
  const tone = (n) => (n >= 0 ? C.green : C.red);
  const font = (weight, size) => `${weight} ${size}px ${FONT}`;
  const spacing = (ctx, px) => { if ('letterSpacing' in ctx) ctx.letterSpacing = px + 'px'; };
  const dateShort = (d) => new Date(d.generated_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  function wrap(ctx, text, maxW) {
    const words = String(text).split(/\s+/);
    const lines = [];
    let line = '';
    for (const w of words) {
      const test = line ? line + ' ' + w : w;
      if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
    }
    if (line) lines.push(line);
    return lines;
  }

  function clip(lines, maxLines) {
    if (lines.length <= maxLines) return lines;
    const out = lines.slice(0, maxLines);
    out[maxLines - 1] = out[maxLines - 1].replace(/[\s,.;:]*\S*$/, '') + '…';
    return out;
  }

  function textBlock(ctx, text, x, y, maxW, lineH, maxLines) {
    const lines = clip(wrap(ctx, text, maxW), maxLines);
    lines.forEach((ln, i) => ctx.fillText(ln, x, y + i * lineH));
    return y + lines.length * lineH;
  }

  // Headline that reveals word by word (rise + fade, staggered).
  function kinetic(ctx, text, x, y, maxW, lineH, maxLines, local, delay) {
    const lines = clip(wrap(ctx, text, maxW), maxLines);
    let k = 0;
    lines.forEach((ln, li) => {
      let cx = x;
      ln.split(' ').forEach((word) => {
        const p = easeOut((local - delay - k * 0.07) / 0.5);
        if (p > 0) {
          ctx.save();
          ctx.globalAlpha *= p;
          ctx.fillText(word, cx, y + li * lineH + (1 - p) * 46);
          ctx.restore();
        }
        cx += ctx.measureText(word + ' ').width;
        k++;
      });
    });
    return y + lines.length * lineH;
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function gradient(ctx, x0, x1, y0 = 0, y1 = 0) {
    const g = ctx.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, C.purple);
    g.addColorStop(1, C.green);
    return g;
  }

  // Frosted card: translucent fill, light top edge.
  function glass(ctx, x, y, w, h, r) {
    roundRect(ctx, x, y, w, h, r);
    const f = ctx.createLinearGradient(0, y, 0, y + h);
    f.addColorStop(0, 'rgba(255,255,255,0.075)');
    f.addColorStop(1, 'rgba(255,255,255,0.025)');
    ctx.fillStyle = f; ctx.fill();
    const s = ctx.createLinearGradient(0, y, 0, y + h);
    s.addColorStop(0, 'rgba(255,255,255,0.22)');
    s.addColorStop(1, 'rgba(255,255,255,0.04)');
    ctx.strokeStyle = s; ctx.lineWidth = 2; ctx.stroke();
  }

  function enter(ctx, local, delay, fn, dur = 0.55) {
    const p = easeOut((local - delay) / dur);
    if (p <= 0) return;
    ctx.save();
    ctx.globalAlpha *= p;
    ctx.translate(0, (1 - p) * 40);
    fn(p);
    ctx.restore();
  }

  // ---------- coin logos (CoinGecko image CDN allows cross-origin use) ----------
  const logos = {};
  function preloadLogos(d) {
    const jobs = (d.markets || []).filter((c) => c.image).map((c) => new Promise((res) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => { logos[c.id] = img; res(); };
      img.onerror = () => res();
      img.src = c.image;
    }));
    return Promise.race([Promise.all(jobs), new Promise((r) => setTimeout(r, 4000))]);
  }

  function logo(ctx, d, id, x, y, size) {
    const img = logos[id];
    ctx.save();
    ctx.beginPath(); ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2); ctx.closePath();
    if (img) { ctx.clip(); ctx.drawImage(img, x, y, size, size); }
    else {
      ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
      const c = (d.markets || []).find((m) => m.id === id);
      ctx.fillStyle = C.text; ctx.font = font(800, size * 0.42); ctx.textAlign = 'center';
      ctx.fillText(((c && c.symbol) || '?').slice(0, 1).toUpperCase(), x + size / 2, y + size * 0.65);
    }
    ctx.restore();
  }

  // ---------- scene plan ----------
  function buildScenes(d) {
    const scenes = [{ kind: 'title', from: 0, to: 4.5 }];
    const top = (d.insights || []).slice(0, 3);
    const span = 38.5 / Math.max(top.length, 1);
    top.forEach((ins, i) => scenes.push({ kind: 'insight', ins, from: 4.5 + i * span, to: 4.5 + (i + 1) * span }));
    scenes.push({ kind: 'movers', from: 43, to: 52.5 });
    scenes.push({ kind: 'close', from: 52.5, to: DUR });
    return scenes;
  }

  // ---------- background: drifting light, dot grid, grain ----------
  let dotLayer = null, grain = null;
  function layers() {
    if (dotLayer) return;
    dotLayer = document.createElement('canvas'); dotLayer.width = W; dotLayer.height = H + 60;
    const g = dotLayer.getContext('2d');
    g.fillStyle = 'rgba(255,255,255,0.07)';
    for (let y = 0; y < H + 60; y += 60) for (let x = 30; x < W; x += 60) { g.beginPath(); g.arc(x, y, 2, 0, Math.PI * 2); g.fill(); }
    grain = document.createElement('canvas'); grain.width = 256; grain.height = 256;
    const n = grain.getContext('2d'), im = n.createImageData(256, 256);
    for (let i = 0; i < im.data.length; i += 4) { const v = Math.random() * 255; im.data[i] = im.data[i + 1] = im.data[i + 2] = v; im.data[i + 3] = 14; }
    n.putImageData(im, 0, 0);
  }

  function drawBackground(ctx, t) {
    layers();
    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, W, H);
    const glow = (x, y, r, rgb, a) => {
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, `rgba(${rgb},${a})`);
      g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    };
    glow(160 + Math.sin(t * 0.33) * 120, 240 + Math.cos(t * 0.25) * 90, 1000, '153,69,255', 0.34);
    glow(960 + Math.cos(t * 0.28) * 100, 1500 + Math.sin(t * 0.2) * 140, 1000, '20,241,149', 0.17);
    glow(W / 2 + Math.sin(t * 0.17) * 300, 980, 700, '90,120,255', 0.08);
    ctx.globalAlpha = 0.9;
    ctx.drawImage(dotLayer, 0, -((t * 12) % 60));
    ctx.globalAlpha = 1;
    const pat = ctx.createPattern(grain, 'repeat');
    ctx.save(); ctx.translate((t * 97) % 256, (t * 61) % 256); ctx.fillStyle = pat; ctx.fillRect(-256, -256, W + 512, H + 512); ctx.restore();
    // Vignette.
    const v = ctx.createRadialGradient(W / 2, H / 2, H * 0.35, W / 2, H / 2, H * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.55)');
    ctx.fillStyle = v; ctx.fillRect(0, 0, W, H);
  }

  // ---------- persistent chrome: progress, brand, ticker, attribution ----------
  function drawChrome(ctx, d, t, scenes) {
    const gap = 10, top = 54, h = 7;
    const segW = (W - PAD * 2 - gap * (scenes.length - 1)) / scenes.length;
    scenes.forEach((s, i) => {
      const x = PAD + i * (segW + gap);
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      roundRect(ctx, x, top, segW, h, 4); ctx.fill();
      const p = clamp((t - s.from) / (s.to - s.from));
      if (p > 0) { ctx.fillStyle = '#FFFFFF'; roundRect(ctx, x, top, Math.max(h, segW * p), h, 4); ctx.fill(); }
    });
    // Brand row: gradient mark + name, date pill.
    const mx = PAD, my = 108;
    ctx.fillStyle = gradient(ctx, mx, mx + 46, my, my + 46);
    roundRect(ctx, mx, my, 46, 46, 14); ctx.fill();
    ctx.fillStyle = C.bg; ctx.font = font(800, 28); ctx.textAlign = 'center';
    ctx.fillText('S', mx + 23, my + 33);
    ctx.textAlign = 'left'; ctx.fillStyle = C.text; ctx.font = font(700, 32); spacing(ctx, 1);
    ctx.fillText('Solana Daily Recap', mx + 64, my + 34); spacing(ctx, 0);
    ctx.font = font(600, 28);
    const ds = dateShort(d).toUpperCase(), dw = ctx.measureText(ds).width + 44;
    glass(ctx, W - PAD - dw, my - 2, dw, 50, 25);
    ctx.fillStyle = C.soft; ctx.fillText(ds, W - PAD - dw + 22, my + 33);

    drawTicker(ctx, d, t);

    ctx.textAlign = 'center'; ctx.fillStyle = C.dim; ctx.font = font(500, 28);
    ctx.fillText('Powered by CoinGecko API', W / 2, FOOTER_Y);
    ctx.textAlign = 'left';
  }

  function drawTicker(ctx, d, t) {
    const coins = (d.markets || []).filter((c) => typeof c.price_change_percentage_24h === 'number');
    if (!coins.length) return;
    const y = TICKER_Y, h = 84;
    glass(ctx, PAD - 20, y, W - (PAD - 20) * 2, h, h / 2);
    ctx.save();
    roundRect(ctx, PAD - 20, y, W - (PAD - 20) * 2, h, h / 2); ctx.clip();
    ctx.font = font(700, 32);
    const items = coins.map((c) => {
      const sym = c.symbol.toUpperCase(), ch = pct(c.price_change_percentage_24h);
      return { c, sym, ch, w: 48 + ctx.measureText(sym + '  ').width + ctx.measureText(ch).width + 56 };
    });
    const total = items.reduce((s, i) => s + i.w, 0);
    let x = PAD - ((t * 110) % total);
    for (let rep = 0; rep < 3 && x < W; rep++) {
      for (const it of items) {
        if (x > W) break;
        if (x + it.w > 0) {
          logo(ctx, d, it.c.id, x, y + 21, 42);
          ctx.fillStyle = C.text; ctx.font = font(700, 32);
          ctx.fillText(it.sym, x + 56, y + 54);
          const sw = ctx.measureText(it.sym + '  ').width;
          ctx.fillStyle = tone(it.c.price_change_percentage_24h);
          ctx.fillText(it.ch, x + 56 + sw, y + 54);
        }
        x += it.w;
      }
    }
    ctx.restore();
    // Fade edges.
    const fade = (x0, x1) => { const g = ctx.createLinearGradient(x0, 0, x1, 0); g.addColorStop(0, 'rgba(5,6,12,0.9)'); g.addColorStop(1, 'rgba(5,6,12,0)'); ctx.fillStyle = g; ctx.fillRect(Math.min(x0, x1), y, Math.abs(x1 - x0), h); };
    fade(PAD - 20, PAD + 60); fade(W - PAD + 20, W - PAD - 60);
  }

  // ---------- scenes ----------
  function drawTitle(ctx, d, local) {
    const date = new Date(d.generated_at);
    // Glowing orb behind the date.
    const p = easeOut(local / 1.2);
    const orb = ctx.createRadialGradient(330, 900, 0, 330, 900, 520 * p);
    orb.addColorStop(0, 'rgba(153,69,255,0.45)'); orb.addColorStop(1, 'rgba(153,69,255,0)');
    ctx.fillStyle = orb; ctx.fillRect(0, 300, W, 1200);

    enter(ctx, local, 0.1, () => {
      ctx.fillStyle = C.green; ctx.font = font(700, 38); spacing(ctx, 8);
      ctx.fillText('TODAY IN SOLANA', PAD, 600); spacing(ctx, 0);
    });
    enter(ctx, local, 0.25, (q) => {
      ctx.save();
      ctx.translate(PAD - 14, 960); ctx.scale(0.86 + 0.14 * easeBack(q), 0.86 + 0.14 * easeBack(q));
      ctx.fillStyle = gradient(ctx, 0, 620, -300, 0); ctx.font = font(800, 360);
      ctx.shadowColor = 'rgba(153,69,255,0.55)'; ctx.shadowBlur = 60;
      ctx.fillText(String(date.getUTCDate()), 0, 0);
      ctx.restore();
    });
    enter(ctx, local, 0.45, () => {
      ctx.fillStyle = C.text; ctx.font = font(800, 156); spacing(ctx, 4);
      ctx.fillText(date.toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' }).toUpperCase(), PAD, 1135); spacing(ctx, 0);
    });
    ctx.fillStyle = C.soft; ctx.font = font(500, 52);
    kinetic(ctx, 'The Solana market in 60 seconds, from live data.', PAD, 1260, W - PAD * 2, 70, 3, local, 0.8);
    const mc = (d.global || {}).market_cap_change_percentage_24h_usd;
    if (typeof mc === 'number') {
      enter(ctx, local, 1.5, () => {
        glass(ctx, PAD, 1450, W - PAD * 2, 150, 34);
        ctx.fillStyle = C.dim; ctx.font = font(500, 32);
        ctx.fillText('Total crypto market cap, 24h', PAD + 44, 1512);
        ctx.fillStyle = tone(mc); ctx.font = font(800, 56);
        ctx.fillText(pct(mc), PAD + 44, 1572);
      });
    }
  }

  function heroFor(ins, d) {
    const ev = ins.evidence || {};
    const sym = (id) => { const c = (d.markets || []).find((m) => m.id === id); return c ? c.symbol.toUpperCase() : (id || '').toUpperCase(); };
    switch (ins.type) {
      case 'market_context':
        return { value: ev.market_cap_change_24h, fmt: pct, label: 'Total crypto market cap · 24h' };
      case 'biggest_gainer': case 'biggest_loser':
        return { value: ev.change_24h, fmt: pct, label: `${sym(ev.coin)} · 24h · ${usd(ev.price)}`, coin: ev.coin };
      case 'sol_vs_ecosystem':
        return { value: ev.change_24h, fmt: pct, label: 'SOL · 24h', coin: 'solana', compare: [['SOL', ev.change_24h], ['Category avg', ev.ecosystem_avg_24h]] };
      case 'trending_pool':
        return { value: ev.change_24h, fmt: pct, label: `${ev.pool} · 24h` };
      case 'market_breadth':
        return { value: ev.up_count, fmt: (v) => `${Math.round(v)}/${ev.total_count}`, label: 'coins up in 24h', dots: [ev.up_count, ev.total_count], neutral: true };
      default:
        if (ev.volume_ratio) return { value: ev.volume_ratio, fmt: (v) => v.toFixed(1) + '×', label: `${sym(ev.coin)} volume vs 7-day average`, neutral: true, coin: ev.coin };
        return null;
    }
  }

  function drawCompare(ctx, rows, local, y) {
    const maxAbs = Math.max(...rows.map((r) => Math.abs(r[1])), 1);
    rows.forEach(([name, v], i) => {
      enter(ctx, local, 1.2 + i * 0.2, () => {
        const yy = y + i * 96;
        ctx.fillStyle = C.soft; ctx.font = font(600, 36);
        ctx.fillText(name, PAD, yy + 38);
        const x = PAD + 290, wMax = W - PAD - x - 180;
        ctx.fillStyle = 'rgba(255,255,255,0.08)';
        roundRect(ctx, x, yy + 10, wMax, 36, 18); ctx.fill();
        const w = Math.max(36, wMax * Math.abs(v) / maxAbs * easeOut((local - 1.3 - i * 0.2) / 0.9));
        ctx.save(); ctx.shadowColor = tone(v); ctx.shadowBlur = 24;
        ctx.fillStyle = tone(v); roundRect(ctx, x, yy + 10, w, 36, 18); ctx.fill(); ctx.restore();
        ctx.textAlign = 'right'; ctx.fillStyle = tone(v); ctx.font = font(800, 42);
        ctx.fillText(pct(v), W - PAD, yy + 43); ctx.textAlign = 'left';
      });
    });
    return y + rows.length * 96;
  }

  function drawDots(ctx, up, total, local, y) {
    const r = 28, gap = 20, perRow = Math.min(total, 9);
    for (let i = 0; i < total; i++) {
      const p = easeBack((local - 1.0 - i * 0.06) / 0.45);
      if (p <= 0) continue;
      const cx = PAD + r + (i % perRow) * (r * 2 + gap), cy = y + r + Math.floor(i / perRow) * (r * 2 + gap);
      ctx.save();
      ctx.fillStyle = i < up ? C.green : 'rgba(255,77,109,0.8)';
      if (i < up) { ctx.shadowColor = C.green; ctx.shadowBlur = 26; }
      ctx.beginPath(); ctx.arc(cx, cy, r * Math.max(0, p), 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }
    return y + Math.ceil(total / perRow) * (r * 2 + gap);
  }

  function drawSpark(ctx, closes, local, y) {
    if (!closes || closes.length < 2) return y;
    const h = 180, x0 = PAD, x1 = W - PAD;
    const vals = closes.map((c) => c.close);
    const lo = Math.min(...vals), hi = Math.max(...vals);
    const pts = vals.map((v, i) => [x0 + (x1 - x0) * i / (vals.length - 1), y + h - (hi === lo ? h / 2 : (v - lo) / (hi - lo) * h)]);
    const p = easeOut((local - 1.1) / 1.8);
    if (p <= 0) return y + h + 70;
    const col = vals[vals.length - 1] >= vals[0] ? C.green : C.red;
    const rgb = col === C.green ? '20,241,149' : '255,77,109';
    ctx.save();
    ctx.beginPath(); ctx.rect(x0 - 20, y - 30, (x1 - x0 + 40) * p, h + 60); ctx.clip();
    const fill = ctx.createLinearGradient(0, y, 0, y + h);
    fill.addColorStop(0, `rgba(${rgb},0.30)`); fill.addColorStop(1, `rgba(${rgb},0)`);
    ctx.beginPath(); ctx.moveTo(pts[0][0], y + h);
    pts.forEach(([x, yy]) => ctx.lineTo(x, yy));
    ctx.lineTo(pts[pts.length - 1][0], y + h); ctx.closePath();
    ctx.fillStyle = fill; ctx.fill();
    ctx.beginPath(); pts.forEach(([x, yy], i) => (i ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy)));
    ctx.shadowColor = col; ctx.shadowBlur = 22;
    ctx.strokeStyle = col; ctx.lineWidth = 7; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    ctx.restore();
    if (p >= 1) {
      const [ex, ey] = pts[pts.length - 1], pulse = 1 + 0.35 * Math.sin(local * 5);
      ctx.save(); ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 30;
      ctx.beginPath(); ctx.arc(ex, ey, 11 * pulse, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    }
    ctx.fillStyle = C.dim; ctx.font = font(500, 30);
    ctx.fillText(`Last 7 days ${pct((vals[vals.length - 1] / vals[0] - 1) * 100)} · daily closes`, PAD, y + h + 54);
    return y + h + 74;
  }

  function drawInsight(ctx, d, scene, local) {
    const ins = scene.ins;
    const hero = heroFor(ins, d);
    const hasHero = hero && typeof hero.value === 'number' && isFinite(hero.value);
    const ctxItem = hero && hero.coin && ins.type !== 'sol_vs_ecosystem' && (d.coin_context || []).find((c) => c.coin === hero.coin);
    const maxLines = ctxItem ? 3 : 5;
    const spark = hasHero && hero.coin && !hero.compare && d.chart7d && d.chart7d.coin === hero.coin;
    // Measure first so the block sits in the middle of the free area.
    ctx.font = font(800, 80);
    const tl = Math.min(2, wrap(ctx, ins.title, W - PAD * 2).length);
    ctx.font = font(400, 44);
    const sl = Math.min(maxLines, wrap(ctx, ins.text, W - PAD * 2).length);
    let total = 100 + tl * 94 + 40 + sl * 62 + 40;
    if (hasHero) {
      total += 370;
      if (hero.compare) total += hero.compare.length * 96 + 30;
      else if (hero.dots) total += Math.ceil(hero.dots[1] / 9) * 76 + 30;
      else if (spark) total += 270;
    }
    if (ctxItem) total += 270;
    const areaTop = 200, areaBottom = TICKER_Y - 40;
    let y = Math.max(areaTop + 70, Math.round((areaTop + areaBottom) / 2 - total / 2) + 60);

    enter(ctx, local, 0.05, () => {
      const tag = TAGS[ins.type] || 'Insight';
      ctx.font = font(700, 30);
      const tw = ctx.measureText(tag).width + 70;
      glass(ctx, PAD, y - 46, tw, 62, 31);
      ctx.fillStyle = C.green; ctx.beginPath(); ctx.arc(PAD + 28, y - 15, 8, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = C.text; ctx.fillText(tag, PAD + 48, y - 4);
    });
    y += 100;
    ctx.fillStyle = C.text; ctx.font = font(800, 80);
    kinetic(ctx, ins.title, PAD, y, W - PAD * 2, 94, 2, local, 0.15);
    y += tl * 94 + 40;

    if (hasHero) {
      const hy = y;
      enter(ctx, local, 0.5, (q) => {
        const p = easeOut((local - 0.55) / 1.3);
        const showLogo = hero.coin && logos[hero.coin];
        const tx = PAD - 8 + (showLogo ? 0 : 0);
        ctx.save();
        ctx.translate(tx, hy + 210); ctx.scale(0.9 + 0.1 * easeBack(q), 0.9 + 0.1 * easeBack(q));
        ctx.font = font(800, 236);
        ctx.fillStyle = hero.neutral ? gradient(ctx, 0, 700) : tone(hero.value);
        ctx.shadowColor = hero.neutral ? 'rgba(153,69,255,0.5)' : tone(hero.value); ctx.shadowBlur = 50;
        ctx.globalAlpha *= 0.98;
        ctx.fillText(hero.fmt(hero.value * p), 0, 0);
        ctx.restore();
        if (hero.coin) logo(ctx, d, hero.coin, PAD, hy + 250, 64);
        ctx.fillStyle = C.soft; ctx.font = font(600, 40);
        textBlock(ctx, hero.label, PAD + (hero.coin ? 84 : 0), hy + 296, W - PAD * 2, 50, 1);
      });
      y += 370;
      if (hero.compare) y = drawCompare(ctx, hero.compare, local, y) + 30;
      else if (hero.dots) y = drawDots(ctx, hero.dots[0], hero.dots[1], local, y) + 30;
      else if (spark) y = drawSpark(ctx, d.chart7d.closes, local, y + 10) + 10;
    }

    const sy = y;
    enter(ctx, local, 1.7, () => {
      ctx.fillStyle = C.soft; ctx.font = font(400, 44);
      textBlock(ctx, ins.text, PAD, sy + 40, W - PAD * 2, 62, maxLines);
    });
    y += sl * 62 + 40;

    if (ctxItem) {
      const cy = y + 20;
      enter(ctx, local, 2.7, () => {
        glass(ctx, PAD, cy, W - PAD * 2, 230, 32);
        ctx.fillStyle = gradient(ctx, PAD, PAD + 8, cy, cy + 230);
        roundRect(ctx, PAD + 26, cy + 34, 6, 162, 3); ctx.fill();
        ctx.fillStyle = C.dim; ctx.font = font(700, 26); spacing(ctx, 3);
        ctx.fillText('LATEST COINGECKO COIN INSIGHT', PAD + 58, cy + 66); spacing(ctx, 0);
        ctx.fillStyle = C.text; ctx.font = font(600, 38);
        textBlock(ctx, ctxItem.title, PAD + 58, cy + 124, W - PAD * 2 - 100, 50, 2);
      });
    }
  }

  function drawMovers(ctx, d, local) {
    const coins = (d.markets || []).filter((c) => typeof c.price_change_percentage_24h === 'number');
    const ups = coins.filter((c) => c.price_change_percentage_24h > 0).sort((a, b) => b.price_change_percentage_24h - a.price_change_percentage_24h).slice(0, 3);
    const downs = coins.filter((c) => c.price_change_percentage_24h < 0).sort((a, b) => a.price_change_percentage_24h - b.price_change_percentage_24h).slice(0, ups.length >= 3 ? 3 : 5 - ups.length);
    const maxAbs = Math.max(1, ...[...ups, ...downs].map((c) => Math.abs(c.price_change_percentage_24h)));
    const rowH = 132, rowGap = 20;
    const blockH = 150 + 2 * (56 + 40) + (Math.max(ups.length, 1) + Math.max(downs.length, 1)) * (rowH + rowGap);
    let y = Math.max(300, Math.round((200 + TICKER_Y - 40) / 2 - blockH / 2) + 70);

    ctx.fillStyle = C.text; ctx.font = font(800, 86);
    kinetic(ctx, 'Movers of the day', PAD, y, W - PAD * 2, 96, 1, local, 0.05);
    enter(ctx, local, 0.3, () => {
      ctx.fillStyle = C.dim; ctx.font = font(500, 32);
      ctx.fillText(`CoinGecko Solana Ecosystem · ${ups.length} of ${coins.length} up · 24h`, PAD, y + 62);
    });
    y += 150;
    let k = 0;
    const section = (label, color, list) => {
      const yy = y;
      enter(ctx, local, 0.4 + k * 0.08, () => {
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(PAD + 9, yy - 11, 9, 0, Math.PI * 2); ctx.fill();
        ctx.font = font(700, 30); spacing(ctx, 5);
        ctx.fillText(label, PAD + 30, yy); spacing(ctx, 0);
      });
      y += 40;
      if (!list.length) {
        const y2 = y;
        enter(ctx, local, 0.5, () => { ctx.fillStyle = C.dim; ctx.font = font(500, 38); ctx.fillText('No coin in this group today', PAD, y2 + 70); });
        y += rowH + rowGap;
      }
      list.forEach((c) => {
        const ry = y, i = k++;
        enter(ctx, local, 0.55 + i * 0.14, () => {
          glass(ctx, PAD, ry, W - PAD * 2, rowH, 32);
          logo(ctx, d, c.id, PAD + 26, ry + 30, 72);
          ctx.fillStyle = C.text; ctx.font = font(800, 46);
          ctx.fillText(c.symbol.toUpperCase(), PAD + 118, ry + 64);
          ctx.fillStyle = C.dim; ctx.font = font(500, 30);
          ctx.fillText(usd(c.current_price), PAD + 118, ry + 104);
          const v = c.price_change_percentage_24h, bx = PAD + 330, bw = W - PAD * 2 - 330 - 220;
          ctx.fillStyle = 'rgba(255,255,255,0.07)'; roundRect(ctx, bx, ry + 52, bw, 28, 14); ctx.fill();
          ctx.save(); ctx.shadowColor = tone(v); ctx.shadowBlur = 20; ctx.fillStyle = tone(v);
          roundRect(ctx, bx, ry + 52, Math.max(28, bw * Math.abs(v) / maxAbs * easeOut((local - 0.75 - i * 0.14) / 0.9)), 28, 14); ctx.fill(); ctx.restore();
          ctx.textAlign = 'right'; ctx.fillStyle = tone(v); ctx.font = font(800, 48);
          ctx.fillText(pct(v), W - PAD - 30, ry + 84); ctx.textAlign = 'left';
        });
        y += rowH + rowGap;
      });
      y += 36;
    };
    section('UP', C.green, ups);
    section('DOWN', C.red, downs);
  }

  function drawClose(ctx, d, local) {
    ctx.fillStyle = C.text; ctx.font = font(800, 112);
    kinetic(ctx, "That's today in Solana.", PAD, 800, W - PAD * 2, 128, 2, local, 0.1);
    enter(ctx, local, 0.9, () => {
      ctx.fillStyle = C.soft; ctx.font = font(500, 46);
      textBlock(ctx, 'Every number live, plus your own wallet view:', PAD, 1110, W - PAD * 2, 62, 2);
    });
    enter(ctx, local, 1.3, (q) => {
      const y = 1250, h = 132, w = W - PAD * 2;
      ctx.save();
      ctx.shadowColor = 'rgba(153,69,255,0.6)'; ctx.shadowBlur = 40 + 12 * Math.sin(local * 3);
      ctx.fillStyle = gradient(ctx, PAD, W - PAD);
      roundRect(ctx, PAD, y, w * easeOut(q), h, h / 2); ctx.fill();
      ctx.restore();
      ctx.fillStyle = C.bg; ctx.font = font(800, 42); ctx.textAlign = 'center';
      ctx.globalAlpha *= clamp((q - 0.5) * 2);
      ctx.fillText('solana-daily-recap-two.vercel.app', W / 2, y + 82); ctx.textAlign = 'left';
    });
    enter(ctx, local, 1.9, () => {
      ctx.fillStyle = C.dim; ctx.font = font(500, 34);
      textBlock(ctx, 'Written by fixed rules from live CoinGecko data. No hand edits, no guesses.', PAD, 1480, W - PAD * 2, 48, 2);
    });
  }

  function drawFrame(ctx, d, t, scenes) {
    drawBackground(ctx, t);
    const scene = scenes.find((s) => t >= s.from && t < s.to) || scenes[scenes.length - 1];
    const local = t - scene.from;
    const out = scene.kind === 'close' ? 1 : clamp((scene.to - t) / 0.4);
    ctx.save();
    ctx.globalAlpha = out;
    ctx.translate(-(1 - out) * 60, 0); // slide out to the left
    if (scene.kind === 'title') drawTitle(ctx, d, local);
    else if (scene.kind === 'insight') drawInsight(ctx, d, scene, local);
    else if (scene.kind === 'movers') drawMovers(ctx, d, local);
    else drawClose(ctx, d, local);
    ctx.restore();
    drawChrome(ctx, d, t, scenes);
  }

  // For previews/tests: preload logos, then draw one frame at time t (seconds).
  window.__preloadRecapLogos = () => (window.__recapData ? preloadLogos(window.__recapData) : Promise.resolve());
  window.__drawRecapFrame = (canvas, t) => {
    const d = window.__recapData; if (!d) return false;
    canvas.width = W; canvas.height = H;
    drawFrame(canvas.getContext('2d'), d, t, buildScenes(d));
    return true;
  };

  btn.addEventListener('click', async () => {
    const d = window.__recapData;
    if (!d) { status.textContent = 'The recap is still loading. Try again in a moment.'; return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) {
      status.textContent = 'Video export is not supported in this browser. The 60-second script above is ready to copy.';
      return;
    }
    btn.disabled = true;
    status.textContent = 'Preparing fonts and coin logos…';
    try { await document.fonts.load(font(800, 100)); await document.fonts.ready; } catch { /* fallback fonts */ }
    await preloadLogos(d);

    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const scenes = buildScenes(d);
    drawFrame(ctx, d, 0, scenes);
    const mime = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']
      .find((m) => { try { return MediaRecorder.isTypeSupported(m); } catch { return false; } }) || '';
    const stream = canvas.captureStream(30);
    const opts = mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : { videoBitsPerSecond: 6_000_000 };
    let rec;
    try {
      // Warm-up: the first recorder can take seconds to start its encoder, and
      // that wait would show up as a frozen opening. A short throwaway
      // recording starts the encoder; the real one then starts at once.
      status.textContent = 'Starting the video encoder…';
      const warm = new MediaRecorder(stream, opts);
      await new Promise((res) => { warm.onstart = res; warm.start(); setTimeout(res, 8000); });
      await new Promise((res) => { warm.onstop = res; try { warm.stop(); } catch { res(); } });
      rec = new MediaRecorder(stream, opts);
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
    const started = new Promise((r) => { rec.onstart = r; });
    rec.start(1000);
    await started;
    const t0 = performance.now();
    let last = -1;
    await new Promise((resolve) => {
      (function frame() {
        if (aborted) return resolve();
        const el = (performance.now() - t0) / 1000;
        // Hold the closing frame for a short tail so a busy encoder can catch
        // up before stopping; otherwise the last seconds can be cut off.
        if (el >= DUR + 1.5) { rec.stop(); return resolve(); }
        // Draw at most ~30 fps (the capture rate) to leave CPU for the encoder.
        if (el - last >= 1 / 31) {
          last = el;
          drawFrame(ctx, d, Math.min(el, DUR - 0.001), scenes);
          status.textContent = `Rendering video: ${Math.min(100, Math.round(el / DUR * 100))}%. Keep this tab in front.`;
        }
        requestAnimationFrame(frame);
      })();
    });
    await stopped;
    document.removeEventListener('visibilitychange', onVis);
    if (aborted) {
      status.textContent = 'Video stopped: the tab was hidden while rendering. Keep this tab in front and try again.';
      btn.disabled = false;
      return;
    }
    const type = rec.mimeType || mime || 'video/webm';
    const ext = type.includes('mp4') ? 'mp4' : 'webm';
    const blob = new Blob(chunks, { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'solana-daily-recap-' + new Date(d.generated_at).toISOString().slice(0, 10) + '.' + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    status.textContent = `Video downloaded (${ext.toUpperCase()}, ${(blob.size / 1048576).toFixed(1)} MB, silent: add the script as voice-over).`;
    btn.disabled = false;
  });
})();
