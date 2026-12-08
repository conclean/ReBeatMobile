/* Lakeside Fishing — first-person Canvas2D view (Playing) */
(function (root) {
  'use strict';

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function easeOut(t) { return 1 - (1 - t) * (1 - t); }

  function ensureState(session) {
    if (session.view2d) return session.view2d;
    session.view2d = {
      leanX: 0,
      grip: 0,
      shake: 0,
      bobPhase: 0,
      waterPhase: 0,
      cloudPhase: 0,
      sparkPhase: 0,
      lastWall: 0,
      prevBob: 0,
      splashCool: 0,
      reeds: null,
      clouds: null,
      sparks: null,
      rocks: null,
      fish: null,
      ripples: [],
      splashes: [],
    };
    return session.view2d;
  }

  function seedDecor(v) {
    if (!v.clouds) {
      v.clouds = [];
      for (let i = 0; i < 7; i++) {
        v.clouds.push({
          x: (i * 0.17 + 0.08) % 1,
          y: 0.12 + (i % 3) * 0.07,
          s: 0.55 + (i % 4) * 0.18,
          speed: 0.008 + (i % 3) * 0.004,
        });
      }
    }
    if (!v.reeds) {
      v.reeds = [];
      for (let i = 0; i < 18; i++) {
        v.reeds.push({
          side: i < 9 ? -1 : 1,
          t: (i % 9) / 9,
          h: 0.08 + (i % 5) * 0.018,
          bend: (i % 3) * 0.15,
        });
      }
    }
    if (!v.sparks) {
      v.sparks = [];
      for (let i = 0; i < 24; i++) {
        v.sparks.push({
          x: Math.random(),
          y: 0.35 + Math.random() * 0.45,
          r: 0.6 + Math.random() * 1.8,
          ph: Math.random() * Math.PI * 2,
          sp: 0.6 + Math.random() * 1.4,
        });
      }
    }
    if (!v.rocks) {
      v.rocks = [];
      for (let i = 0; i < 14; i++) {
        v.rocks.push({
          x: 0.08 + (i * 0.071) % 0.84,
          d: 0.35 + (i % 5) * 0.12,
          s: 0.55 + (i % 4) * 0.25,
          skew: (i % 3) * 0.2 - 0.2,
          tone: i % 3,
        });
      }
    }
    if (!v.fish) {
      v.fish = [];
      for (let i = 0; i < 9; i++) {
        v.fish.push({
          x: Math.random(),
          d: 0.42 + (i % 4) * 0.12,
          speed: 0.035 + (i % 5) * 0.012,
          size: 0.55 + (i % 4) * 0.2,
          ph: Math.random() * Math.PI * 2,
          dir: i % 2 === 0 ? 1 : -1,
          kind: i % 3,
        });
      }
    }
    if (!v.ripples) v.ripples = [];
    if (!v.splashes) v.splashes = [];
  }

  function spawnRipple(v, strength) {
    v.ripples.push({
      life: 0,
      max: 0.9 + strength * 0.7,
      strength: strength,
    });
    if (v.ripples.length > 10) v.ripples.shift();
  }

  function spawnSplash(v, count, power) {
    for (let i = 0; i < count; i++) {
      const ang = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
      const spd = (40 + Math.random() * 90) * (0.45 + power);
      v.splashes.push({
        x: (Math.random() - 0.5) * 10,
        y: 0,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0,
        max: 0.35 + Math.random() * 0.45,
        r: 1.2 + Math.random() * 2.4 * power,
      });
    }
    if (v.splashes.length > 48) v.splashes.splice(0, v.splashes.length - 48);
  }

  function updateState(session, dt) {
    const v = ensureState(session);
    const thetaOut = (session.dcfg.thetaOutDeg || 60) * Math.PI / 180;
    const dRoll = session.lastDRoll || 0;
    const targetLean = clamp(dRoll / Math.max(1e-3, thetaOut), -1.35, 1.35);
    const forces = session.lastForces || [0, 0, 0, 0, 0];
    const peak = Math.max.apply(null, forces.slice(0, 5));
    const fMin = session.dcfg.fMin || 0.3;
    const targetGrip = session.force === 'FG'
      ? 1
      : clamp(peak / Math.max(0.05, fMin) * 0.55, 0, 0.85);
    const out = session.arm !== 'AG';
    // Center+FS: 轻抖；偏角+FS: 大抖；偏角+FG: 稳住（比 Too light 轻）
    let targetShake = 0;
    if (out) targetShake = session.force === 'FG' ? 0.22 : 1;
    else if (session.force === 'FS') targetShake = 0.22;

    const k = 1 - Math.exp(-dt * 10);
    v.leanX = lerp(v.leanX, targetLean, k);
    v.grip = lerp(v.grip, targetGrip, k);
    v.shake = lerp(v.shake, targetShake, 1 - Math.exp(-dt * 6));
    v.bobPhase += dt * (1.15 + v.grip * 2.6);
    v.waterPhase += dt * 0.65;
    v.cloudPhase += dt;
    v.sparkPhase += dt;
    v.splashCool = Math.max(0, (v.splashCool || 0) - dt);

    const bob = Math.sin(v.bobPhase);
    const bobVel = bob - (v.prevBob || 0);
    v.prevBob = bob;
    // Continuous soft ripples + splash on dips / grip / shake
    if (v.grip > 0.15 && Math.random() < dt * (1.2 + v.grip * 3)) {
      spawnRipple(v, 0.35 + v.grip * 0.65);
    }
    if (v.splashCool <= 0 && (bobVel < -0.08 || v.shake > 0.55 || (v.grip > 0.7 && Math.random() < dt * 2.2))) {
      const power = clamp(0.35 + v.grip * 0.7 + v.shake * 0.5 + Math.max(0, -bobVel) * 2, 0.3, 1.4);
      spawnRipple(v, power);
      spawnSplash(v, 4 + Math.floor(power * 6), power);
      v.splashCool = 0.12 + (1.2 - Math.min(1, power)) * 0.18;
    }

    for (let i = v.ripples.length - 1; i >= 0; i--) {
      v.ripples[i].life += dt;
      if (v.ripples[i].life >= v.ripples[i].max) v.ripples.splice(i, 1);
    }
    for (let i = v.splashes.length - 1; i >= 0; i--) {
      const p = v.splashes[i];
      p.life += dt;
      p.vy += 420 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 0.98;
      if (p.life >= p.max || p.y > 40) v.splashes.splice(i, 1);
    }

    if (v.fish) {
      for (let i = 0; i < v.fish.length; i++) {
        const f = v.fish[i];
        f.x += f.dir * f.speed * dt * (0.7 + 0.3 * Math.sin(v.waterPhase + f.ph));
        f.ph += dt * (2.2 + f.speed * 8);
        if (f.x > 1.15) { f.x = -0.12; f.dir = 1; }
        if (f.x < -0.15) { f.x = 1.12; f.dir = -1; }
      }
    }
    return v;
  }

  function resizeCanvas(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = canvas.clientWidth || canvas.parentElement.clientWidth || 1;
    const h = canvas.clientHeight || canvas.parentElement.clientHeight || 1;
    const bw = Math.round(w * dpr);
    const bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    return { w: canvas.width, h: canvas.height, dpr: dpr };
  }

  function sunPos(w, horizon, leanX) {
    return {
      x: w * (0.78 - leanX * 0.03),
      y: horizon * 0.38,
    };
  }

  function drawSky(ctx, w, h, horizon, leanX, cloudPhase, clouds) {
    const g = ctx.createLinearGradient(0, 0, 0, horizon);
    g.addColorStop(0, '#4f8fbe');
    g.addColorStop(0.35, '#7eb7d8');
    g.addColorStop(0.72, '#c9e4ef');
    g.addColorStop(1, '#e9f3e8');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, horizon);

    // Soft sun disc + bloom (late afternoon warmth)
    const sun = sunPos(w, horizon, leanX);
    const sunX = sun.x;
    const sunY = sun.y;
    const sunR = Math.min(w, h) * 0.055;
    const bloom = ctx.createRadialGradient(sunX, sunY, sunR * 0.2, sunX, sunY, sunR * 4.5);
    bloom.addColorStop(0, 'rgba(255,236,180,0.55)');
    bloom.addColorStop(0.35, 'rgba(255,210,140,0.18)');
    bloom.addColorStop(1, 'rgba(255,200,120,0)');
    ctx.fillStyle = bloom;
    ctx.fillRect(0, 0, w, horizon);
    const core = ctx.createRadialGradient(sunX, sunY, 0, sunX, sunY, sunR);
    core.addColorStop(0, '#fff8e7');
    core.addColorStop(0.55, '#ffd48a');
    core.addColorStop(1, 'rgba(255,180,90,0)');
    ctx.fillStyle = core;
    ctx.beginPath();
    ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
    ctx.fill();

    // Soft clouds with parallax
    for (let i = 0; i < clouds.length; i++) {
      const c = clouds[i];
      const cx = ((c.x + cloudPhase * c.speed) % 1.35) * w - w * 0.15 - leanX * w * 0.02;
      const cy = c.y * horizon;
      const sc = c.s * Math.min(w, h) * 0.045;
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, sc * 2.2, sc * 0.7, 0, 0, Math.PI * 2);
      ctx.ellipse(cx - sc * 0.9, cy + sc * 0.15, sc * 1.3, sc * 0.55, 0, 0, Math.PI * 2);
      ctx.ellipse(cx + sc * 1.1, cy + sc * 0.1, sc * 1.4, sc * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.ellipse(cx - sc * 0.2, cy - sc * 0.25, sc * 1.1, sc * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function mountainPath(ctx, w, horizon, pts, yScale) {
    ctx.beginPath();
    ctx.moveTo(-20, horizon + 2);
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      ctx.lineTo(p[0] * w, horizon - p[1] * yScale);
    }
    ctx.lineTo(w + 20, horizon + 2);
    ctx.closePath();
  }

  function drawMountains(ctx, w, h, horizon, leanX) {
    const yScale = h * 0.28;
    const shift = leanX * w * 0.04;

    ctx.save();
    ctx.translate(shift * 0.35, 0);
    mountainPath(ctx, w, horizon, [
      [0, 0.15], [0.12, 0.42], [0.22, 0.28], [0.35, 0.62], [0.48, 0.34],
      [0.58, 0.55], [0.72, 0.3], [0.85, 0.48], [1, 0.22],
    ], yScale);
    const far = ctx.createLinearGradient(0, horizon - yScale, 0, horizon);
    far.addColorStop(0, '#8aa9b8');
    far.addColorStop(1, '#a8c4c2');
    ctx.fillStyle = far;
    ctx.fill();
    // Haze
    ctx.fillStyle = 'rgba(200,220,230,0.35)';
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.translate(shift * 0.7, 0);
    mountainPath(ctx, w, horizon, [
      [0, 0.08], [0.1, 0.32], [0.2, 0.18], [0.32, 0.5], [0.45, 0.22],
      [0.55, 0.4], [0.68, 0.16], [0.8, 0.36], [0.92, 0.14], [1, 0.2],
    ], yScale * 0.78);
    const mid = ctx.createLinearGradient(0, horizon - yScale * 0.78, 0, horizon);
    mid.addColorStop(0, '#5f8f78');
    mid.addColorStop(0.55, '#4d7a66');
    mid.addColorStop(1, '#3f6a5c');
    ctx.fillStyle = mid;
    ctx.fill();
    // Soft snow / light tips
    ctx.strokeStyle = 'rgba(230,240,245,0.25)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(w * 0.32, horizon - 0.5 * yScale * 0.78);
    ctx.lineTo(w * 0.34, horizon - 0.35 * yScale * 0.78);
    ctx.moveTo(w * 0.55, horizon - 0.4 * yScale * 0.78);
    ctx.lineTo(w * 0.57, horizon - 0.25 * yScale * 0.78);
    ctx.stroke();
    ctx.restore();

    // Near tree silhouettes
    ctx.save();
    ctx.translate(leanX * w * 0.1, 0);
    drawTreeLine(ctx, w, horizon, h, -1);
    drawTreeLine(ctx, w, horizon, h, 1);
    ctx.restore();
  }

  function drawTreeLine(ctx, w, horizon, h, side) {
    const baseX = side < 0 ? w * 0.02 : w * 0.78;
    for (let i = 0; i < 6; i++) {
      const x = baseX + side * (i * w * 0.035);
      const th = h * (0.06 + (i % 3) * 0.015);
      const tw = th * 0.45;
      ctx.fillStyle = i % 2 ? '#2f5648' : '#376352';
      ctx.beginPath();
      ctx.moveTo(x, horizon);
      ctx.lineTo(x + tw * 0.5, horizon - th);
      ctx.lineTo(x + tw, horizon);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#2a4034';
      ctx.fillRect(x + tw * 0.42, horizon - th * 0.15, tw * 0.12, th * 0.18);
    }
  }

  function waveY(phase, leanX, x, row, depthT) {
    const amp = (2.5 + depthT * 14) * (0.55 + depthT * 0.6);
    return Math.sin(phase * 1.55 + x * 0.012 + row * 0.55 + leanX * 0.8) * amp
      + Math.sin(phase * 0.85 + x * 0.028 + row * 1.1) * amp * 0.4
      + Math.sin(phase * 2.4 + x * 0.007 + row) * amp * 0.18;
  }

  function drawWater(ctx, w, h, horizon, phase, leanX) {
    const depth = h - horizon;
    const g = ctx.createLinearGradient(0, horizon, 0, h);
    g.addColorStop(0, '#9ec9c8');
    g.addColorStop(0.18, '#5fa9b4');
    g.addColorStop(0.55, '#2f7f92');
    g.addColorStop(1, '#163f52');
    ctx.fillStyle = g;
    ctx.fillRect(0, horizon, w, depth);

    const refl = ctx.createLinearGradient(0, horizon, 0, horizon + depth * 0.35);
    refl.addColorStop(0, 'rgba(200,230,240,0.35)');
    refl.addColorStop(1, 'rgba(200,230,240,0)');
    ctx.fillStyle = refl;
    ctx.fillRect(0, horizon, w, depth * 0.35);

    const sun = sunPos(w, horizon, leanX);
    const sunBand = ctx.createLinearGradient(sun.x, horizon, sun.x - w * 0.08, h);
    sunBand.addColorStop(0, 'rgba(255,230,160,0.2)');
    sunBand.addColorStop(0.45, 'rgba(255,210,120,0.07)');
    sunBand.addColorStop(1, 'rgba(255,200,100,0)');
    ctx.fillStyle = sunBand;
    ctx.beginPath();
    ctx.moveTo(sun.x - w * 0.06, horizon);
    ctx.lineTo(sun.x + w * 0.08, horizon);
    ctx.lineTo(sun.x - w * 0.02, h);
    ctx.lineTo(sun.x - w * 0.18, h);
    ctx.closePath();
    ctx.fill();

    // Perspective 3D-ish wave mesh (rows denser near camera)
    const rows = 16;
    const cols = Math.max(18, Math.floor(w / 55));
    for (let r = 0; r < rows - 1; r++) {
      const t0 = r / (rows - 1);
      const t1 = (r + 1) / (rows - 1);
      // Ease toward camera for foreshortening
      const d0 = t0 * t0;
      const d1 = t1 * t1;
      const yBase0 = horizon + depth * (0.06 + d0 * 0.92);
      const yBase1 = horizon + depth * (0.06 + d1 * 0.92);
      const alpha = 0.04 + (1 - t0) * 0.07;

      ctx.beginPath();
      for (let c = 0; c <= cols; c++) {
        const u = c / cols;
        const x = u * w;
        const y = yBase0 + waveY(phase, leanX, x, r, d0);
        if (c === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let c = cols; c >= 0; c--) {
        const u = c / cols;
        const x = u * w;
        const y = yBase1 + waveY(phase, leanX, x, r + 1, d1);
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      const shade = 0.5 + 0.5 * Math.sin(phase * 1.2 + r * 0.4 + leanX);
      ctx.fillStyle = 'rgba('
        + Math.floor(120 + shade * 40) + ','
        + Math.floor(180 + shade * 30) + ','
        + Math.floor(190 + shade * 25) + ','
        + (0.035 + alpha * 0.55) + ')';
      ctx.fill();
      ctx.strokeStyle = 'rgba(235,248,252,' + (0.05 + (1 - t0) * 0.12) + ')';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Specular crest lines
    for (let i = 0; i < 8; i++) {
      const t = (i + 0.5) / 8;
      const d = t * t;
      const y0 = horizon + depth * (0.08 + d * 0.88);
      ctx.strokeStyle = 'rgba(255,255,255,' + (0.05 + (1 - t) * 0.14) + ')';
      ctx.lineWidth = 1 + (1 - t);
      ctx.beginPath();
      const step = Math.max(8, Math.floor(w / 100));
      for (let x = 0; x <= w; x += step) {
        const yy = y0 + waveY(phase, leanX, x, i + 3, d);
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }

    const shore = ctx.createLinearGradient(0, h - depth * 0.22, 0, h);
    shore.addColorStop(0, 'rgba(10,40,55,0)');
    shore.addColorStop(1, 'rgba(8,28,40,0.35)');
    ctx.fillStyle = shore;
    ctx.fillRect(0, h - depth * 0.22, w, depth * 0.22);
  }

  function drawUnderwater(ctx, w, h, horizon, v) {
    const depth = h - horizon;
    const leanPx = v.leanX * w * 0.08;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, horizon + depth * 0.12, w, depth * 0.88);
    ctx.clip();

    // Rocks / reef clusters (sorted far → near)
    const rocks = (v.rocks || []).slice().sort((a, b) => a.d - b.d);
    for (let i = 0; i < rocks.length; i++) {
      const r = rocks[i];
      const px = r.x * w + leanPx * (0.4 + r.d * 0.8);
      const py = horizon + depth * (0.28 + r.d * 0.62);
      const sc = (10 + r.s * 28) * (0.55 + r.d * 0.7);
      const a = 0.25 + r.d * 0.45;
      const tones = [
        ['#3a4a48', '#2a3836', '#5a6a62'],
        ['#4a4338', '#322c24', '#6a6254'],
        ['#355055', '#243840', '#587078'],
      ][r.tone];
      ctx.globalAlpha = a;
      ctx.fillStyle = tones[0];
      ctx.beginPath();
      ctx.moveTo(px - sc, py);
      ctx.quadraticCurveTo(px - sc * 0.7, py - sc * (0.7 + r.skew), px, py - sc * 0.85);
      ctx.quadraticCurveTo(px + sc * 0.8, py - sc * (0.55 - r.skew), px + sc * 1.05, py);
      ctx.quadraticCurveTo(px, py + sc * 0.25, px - sc, py);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = tones[2];
      ctx.globalAlpha = a * 0.45;
      ctx.beginPath();
      ctx.ellipse(px - sc * 0.2, py - sc * 0.35, sc * 0.25, sc * 0.18, -0.3, 0, Math.PI * 2);
      ctx.fill();
      // small satellite stones
      ctx.globalAlpha = a * 0.8;
      ctx.fillStyle = tones[1];
      ctx.beginPath();
      ctx.ellipse(px + sc * 0.55, py + sc * 0.05, sc * 0.28, sc * 0.16, 0.2, 0, Math.PI * 2);
      ctx.ellipse(px - sc * 0.55, py + sc * 0.08, sc * 0.22, sc * 0.12, -0.15, 0, Math.PI * 2);
      ctx.fill();
    }

    // Swimming fish
    const fish = v.fish || [];
    for (let i = 0; i < fish.length; i++) {
      const f = fish[i];
      const px = f.x * w + leanPx * (0.3 + f.d * 0.5);
      const py = horizon + depth * (0.3 + f.d * 0.55) + Math.sin(f.ph) * (4 + f.size * 3);
      const len = (12 + f.size * 16) * (0.65 + f.d * 0.45);
      const bodyH = len * 0.32;
      const a = 0.2 + f.d * 0.4;
      const colors = ['#1d4a52', '#245a48', '#3a5060'];
      ctx.globalAlpha = a;
      ctx.save();
      ctx.translate(px, py);
      ctx.scale(f.dir, 1);
      ctx.rotate(Math.sin(f.ph * 0.5) * 0.12);
      ctx.fillStyle = colors[f.kind];
      ctx.beginPath();
      ctx.ellipse(0, 0, len * 0.5, bodyH, 0, 0, Math.PI * 2);
      ctx.moveTo(len * 0.35, 0);
      ctx.lineTo(len * 0.75, -bodyH * 0.9);
      ctx.lineTo(len * 0.75, bodyH * 0.9);
      ctx.closePath();
      ctx.fill();
      // fin flutter
      ctx.globalAlpha = a * 0.7;
      ctx.beginPath();
      ctx.moveTo(-len * 0.05, 0);
      ctx.lineTo(-len * 0.05 - Math.sin(f.ph * 3) * 4, -bodyH * 1.1);
      ctx.lineTo(len * 0.1, 0);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgba(220,240,245,0.35)';
      ctx.beginPath();
      ctx.arc(-len * 0.2, -bodyH * 0.15, Math.max(1.2, len * 0.05), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Soft caustic streaks over underwater
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const y = horizon + depth * (0.35 + i * 0.1);
      ctx.strokeStyle = 'rgba(180,230,240,0.045)';
      ctx.lineWidth = 6;
      ctx.beginPath();
      for (let x = 0; x <= w; x += 20) {
        const yy = y + Math.sin(v.waterPhase * 1.8 + x * 0.02 + i) * 8;
        if (x === 0) ctx.moveTo(x, yy);
        else ctx.lineTo(x, yy);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  function drawReeds(ctx, w, h, horizon, leanX, phase, reeds) {
    const waterTop = horizon + (h - horizon) * 0.55;
    for (let i = 0; i < reeds.length; i++) {
      const r = reeds[i];
      const edge = r.side < 0 ? w * 0.02 : w * 0.98;
      const x = edge + r.side * (r.t * w * 0.16 + leanX * w * 0.04);
      const baseY = h - (h - waterTop) * (0.05 + r.t * 0.25);
      const hh = h * r.h;
      const sway = Math.sin(phase * 1.4 + i) * 6 + leanX * 8;
      ctx.strokeStyle = i % 2 ? '#3d6b45' : '#2f5538';
      ctx.lineWidth = 2.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, baseY);
      ctx.quadraticCurveTo(x + sway * 0.4, baseY - hh * 0.5, x + sway, baseY - hh);
      ctx.stroke();
      ctx.fillStyle = '#4a7a4e';
      ctx.beginPath();
      ctx.ellipse(x + sway, baseY - hh, 3, 7, sway * 0.05, 0, Math.PI * 2);
      ctx.fill();
    }

    // Soft bank stones
    ctx.fillStyle = 'rgba(90,100,95,0.55)';
    for (let i = 0; i < 8; i++) {
      const side = i < 4 ? -1 : 1;
      const x = (side < 0 ? w * 0.04 : w * 0.9) + side * (i % 4) * w * 0.03 + leanX * w * 0.05;
      const y = h - h * 0.04 - (i % 3) * 4;
      ctx.beginPath();
      ctx.ellipse(x, y, 14 + (i % 3) * 4, 7 + (i % 2) * 2, 0.1, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawSparks(ctx, w, h, horizon, sparks, phase, grip) {
    for (let i = 0; i < sparks.length; i++) {
      const s = sparks[i];
      const tw = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(phase * s.sp + s.ph));
      const a = (0.15 + grip * 0.25) * tw;
      const x = s.x * w;
      const y = horizon + s.y * (h - horizon);
      ctx.fillStyle = 'rgba(255,245,210,' + a + ')';
      ctx.beginPath();
      ctx.arc(x, y, s.r * tw, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  function drawZones(ctx, w, h, horizon, leanX, arm) {
    const cx = w * 0.5;
    const safeHalf = w * 0.16;
    ctx.fillStyle = 'rgba(120, 200, 170, 0.06)';
    ctx.fillRect(cx - safeHalf, horizon * 0.62, safeHalf * 2, h - horizon * 0.62);

    ctx.strokeStyle = 'rgba(236,248,245,0.28)';
    ctx.setLineDash([6, 12]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx - safeHalf, horizon * 0.58);
    ctx.lineTo(cx - safeHalf, h * 0.9);
    ctx.moveTo(cx + safeHalf, horizon * 0.58);
    ctx.lineTo(cx + safeHalf, h * 0.9);
    ctx.stroke();
    ctx.setLineDash([]);

    if (arm === 'AL' || leanX < -0.85) {
      const wash = ctx.createLinearGradient(0, 0, w * 0.4, 0);
      wash.addColorStop(0, 'rgba(255, 150, 70, 0.28)');
      wash.addColorStop(1, 'rgba(255, 150, 70, 0)');
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w * 0.42, h);
    }
    if (arm === 'AR' || leanX > 0.85) {
      const wash = ctx.createLinearGradient(w, 0, w * 0.6, 0);
      wash.addColorStop(0, 'rgba(255, 150, 70, 0.28)');
      wash.addColorStop(1, 'rgba(255, 150, 70, 0)');
      ctx.fillStyle = wash;
      ctx.fillRect(w * 0.58, 0, w * 0.42, h);
    }
  }

  function drawFloatWaterFX(ctx, floatX, floatY, v) {
    const baseY = floatY + 6;

    // Persistent expanding ripples at bobber
    const rings = v.ripples || [];
    for (let i = 0; i < rings.length; i++) {
      const r = rings[i];
      const t = clamp(r.life / r.max, 0, 1);
      const rad = 8 + t * (28 + r.strength * 55);
      const a = (1 - t) * (0.18 + r.strength * 0.28);
      ctx.strokeStyle = 'rgba(245,252,255,' + a + ')';
      ctx.lineWidth = 1.2 + (1 - t) * 1.8;
      ctx.beginPath();
      ctx.ellipse(floatX, baseY, rad, rad * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(180,220,230,' + a * 0.55 + ')';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(floatX, baseY, rad * 0.72, rad * 0.24, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Always-on local swell under float
    const local = 0.12 + v.grip * 0.35 + v.shake * 0.2;
    for (let i = 0; i < 4; i++) {
      const rr = 6 + i * (7 + v.grip * 4) + Math.sin(v.bobPhase * 2.2 + i) * 2;
      ctx.strokeStyle = 'rgba(255,255,255,' + (local * (0.55 - i * 0.1)) + ')';
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.ellipse(floatX, baseY, rr, rr * 0.33, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Splash droplets / water spray
    const drops = v.splashes || [];
    for (let i = 0; i < drops.length; i++) {
      const p = drops[i];
      const t = clamp(p.life / p.max, 0, 1);
      const a = (1 - t) * 0.85;
      const x = floatX + p.x;
      const y = floatY + p.y;
      ctx.fillStyle = 'rgba(235,248,255,' + a + ')';
      ctx.beginPath();
      ctx.ellipse(x, y, p.r * (1 - t * 0.3), p.r * 1.35, 0, 0, Math.PI * 2);
      ctx.fill();
      // tiny sparkle trail
      if (t < 0.5) {
        ctx.fillStyle = 'rgba(255,255,255,' + a * 0.5 + ')';
        ctx.beginPath();
        ctx.arc(x - p.vx * 0.01, y - p.vy * 0.01, Math.max(0.6, p.r * 0.4), 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Foam crown when heavily bobbing / gripping
    if (v.grip > 0.35 || v.shake > 0.4) {
      const foam = 0.15 + v.grip * 0.35 + v.shake * 0.25;
      ctx.fillStyle = 'rgba(240,250,255,' + foam * 0.45 + ')';
      for (let i = 0; i < 5; i++) {
        const ang = v.bobPhase * 2 + i * 1.1;
        const fx = floatX + Math.cos(ang) * (6 + v.grip * 8);
        const fy = baseY + Math.sin(ang * 1.3) * 2;
        ctx.beginPath();
        ctx.ellipse(fx, fy, 3 + v.grip * 2, 1.6, ang, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  function drawRodLineFloat(ctx, w, h, horizon, v, arm) {
    const shakeX = Math.sin(v.bobPhase * 18) * v.shake * w * 0.012;
    const shakeY = Math.cos(v.bobPhase * 21) * v.shake * h * 0.006;
    const leanPx = v.leanX * w * 0.22 + shakeX;

    const gripX = w * 0.54 + leanPx * 0.12;
    const gripY = h * 1.02;
    const tipX = w * 0.5 + leanPx;
    const tipY = horizon + h * 0.015 + Math.abs(v.leanX) * h * 0.018 + shakeY;

    const waterY = horizon + (h - horizon) * 0.3;
    const sink = v.grip * (h - horizon) * 0.085;
    const bob = Math.sin(v.bobPhase) * (2.5 + v.grip * 5.5);
    const floatX = tipX + leanPx * 0.1;
    const floatY = waterY + sink + bob + shakeY;

    // Float shadow on water
    ctx.fillStyle = 'rgba(8,30,40,0.28)';
    ctx.beginPath();
    ctx.ellipse(floatX + 2, floatY + 10, 12 + v.grip * 6, 4, 0, 0, Math.PI * 2);
    ctx.fill();

    drawFloatWaterFX(ctx, floatX, floatY, v);

    // Fishing line
    ctx.strokeStyle = 'rgba(235,245,250,' + (0.55 + v.grip * 0.35) + ')';
    ctx.lineWidth = Math.max(1.1, 0.9 + v.grip * 2.1);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(tipX, tipY);
    ctx.bezierCurveTo(
      lerp(tipX, floatX, 0.35) + Math.sin(v.waterPhase * 1.2) * 8,
      lerp(tipY, floatY, 0.35),
      lerp(tipX, floatX, 0.7) + Math.cos(v.waterPhase) * 5,
      lerp(tipY, floatY, 0.72),
      floatX,
      floatY - 12,
    );
    ctx.stroke();

    // Classic bobber
    const tilt = v.leanX * 0.28;
    ctx.save();
    ctx.translate(floatX, floatY);
    ctx.rotate(tilt);
    // bottom red
    const bobGrad = ctx.createLinearGradient(0, -16, 0, 16);
    bobGrad.addColorStop(0, '#f8fafc');
    bobGrad.addColorStop(0.42, '#f1f5f9');
    bobGrad.addColorStop(0.43, '#ef4444');
    bobGrad.addColorStop(1, '#b91c1c');
    ctx.fillStyle = bobGrad;
    ctx.beginPath();
    ctx.ellipse(0, 0, 8, 15, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(-2, -6, 2.2, 3.5, -0.3, 0, Math.PI * 2);
    ctx.stroke();
    // tip
    ctx.fillStyle = '#e2e8f0';
    ctx.beginPath();
    ctx.ellipse(0, -14, 2.2, 3, 0, 0, Math.PI * 2);
    ctx.fill();
    // antenna
    ctx.strokeStyle = '#94a3b8';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(0, -16);
    ctx.lineTo(0, -24);
    ctx.stroke();
    ctx.restore();

    // Out-of-zone tint on float
    if (arm !== 'AG') {
      ctx.fillStyle = 'rgba(251, 146, 60, 0.25)';
      ctx.beginPath();
      ctx.ellipse(floatX, floatY, 10, 17, tilt, 0, Math.PI * 2);
      ctx.fill();
    }

    // Continuous 3-piece rod along one centerline (butt → mid → tip)
    const ctrlX = lerp(gripX, tipX, 0.42) + leanPx * 0.05;
    const ctrlY = lerp(gripY, tipY, 0.36);
    function rodPoint(t) {
      const u = 1 - t;
      return {
        x: u * u * gripX + 2 * u * t * ctrlX + t * t * tipX,
        y: u * u * gripY + 2 * u * t * ctrlY + t * t * tipY,
      };
    }
    function rodWidth(t) {
      // butt thick → tip thin, continuous taper
      return Math.max(1.6, w * (0.0135 * (1 - t) + 0.0022));
    }
    function buildRodRibbon(t0, t1, steps) {
      const left = [];
      const right = [];
      for (let i = 0; i <= steps; i++) {
        const t = t0 + (t1 - t0) * (i / steps);
        const p = rodPoint(t);
        const p2 = rodPoint(Math.min(0.999, t + 0.01));
        let dx = p2.x - p.x;
        let dy = p2.y - p.y;
        const len = Math.sqrt(dx * dx + dy * dy) || 1;
        dx /= len; dy /= len;
        const nx = -dy;
        const ny = dx;
        const hw = rodWidth(t) * 0.5;
        left.push({ x: p.x + nx * hw, y: p.y + ny * hw });
        right.push({ x: p.x - nx * hw, y: p.y - ny * hw });
      }
      return { left: left, right: right };
    }
    function fillRodSection(t0, t1, colorA, colorB) {
      const ribbon = buildRodRibbon(t0, t1, 14);
      const a = rodPoint(t0);
      const b = rodPoint(t1);
      const grad = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
      grad.addColorStop(0, colorA);
      grad.addColorStop(1, colorB);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(ribbon.left[0].x, ribbon.left[0].y);
      for (let i = 1; i < ribbon.left.length; i++) ctx.lineTo(ribbon.left[i].x, ribbon.left[i].y);
      for (let i = ribbon.right.length - 1; i >= 0; i--) ctx.lineTo(ribbon.right[i].x, ribbon.right[i].y);
      ctx.closePath();
      ctx.fill();
    }
    // Three continuous sections sharing joints (no gaps)
    fillRodSection(0.00, 0.34, '#6b4a2e', '#8f6840'); // butt
    fillRodSection(0.34, 0.67, '#8f6840', '#c4a35a'); // mid
    fillRodSection(0.67, 1.00, '#c4a35a', '#f2e0b0'); // tip

    // Specular edge along whole blank
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 1.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    for (let i = 0; i <= 24; i++) {
      const t = i / 24;
      const p = rodPoint(t);
      const p2 = rodPoint(Math.min(0.999, t + 0.01));
      let dx = p2.x - p.x;
      let dy = p2.y - p.y;
      const len = Math.sqrt(dx * dx + dy * dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const hw = rodWidth(t) * 0.28;
      const x = p.x + nx * hw;
      const y = p.y + ny * hw;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    // Ferrules at section joints
    function drawFerrule(t) {
      const p = rodPoint(t);
      const p2 = rodPoint(Math.min(0.999, t + 0.01));
      const ang = Math.atan2(p2.y - p.y, p2.x - p.x);
      const hw = rodWidth(t) * 0.72;
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(ang);
      ctx.fillStyle = '#9aa3ad';
      ctx.fillRect(-3, -hw, 6, hw * 2);
      ctx.fillStyle = 'rgba(240,245,250,0.55)';
      ctx.fillRect(-3, -hw, 6, hw * 0.35);
      ctx.restore();
    }
    drawFerrule(0.34);
    drawFerrule(0.67);

    // Line guides on mid + tip sections
    function drawGuide(t, r) {
      const p = rodPoint(t);
      ctx.strokeStyle = 'rgba(220,230,240,0.85)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    drawGuide(0.5, 3.2);
    drawGuide(0.78, 2.8);

    // Cork grip on butt
    const g0 = rodPoint(0.02);
    const g1 = rodPoint(0.16);
    ctx.strokeStyle = '#c4a574';
    ctx.lineWidth = Math.max(8, rodWidth(0.05) * 1.55);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(g0.x, g0.y);
    ctx.lineTo(g1.x, g1.y);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(90,60,30,0.4)';
    ctx.lineWidth = 1.1;
    for (let i = 0; i < 6; i++) {
      const gp = rodPoint(0.03 + i * 0.02);
      const gp2 = rodPoint(0.04 + i * 0.02);
      const ang = Math.atan2(gp2.y - gp.y, gp2.x - gp.x) + Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(gp.x + Math.cos(ang) * 5, gp.y + Math.sin(ang) * 5);
      ctx.lineTo(gp.x - Math.cos(ang) * 5, gp.y - Math.sin(ang) * 5);
      ctx.stroke();
    }

    // Reel seated on butt section
    const rp = rodPoint(0.11);
    const rx = rp.x - w * 0.02;
    const ry = rp.y + h * 0.01;
    const reelG = ctx.createRadialGradient(rx - 2, ry - 2, 1, rx, ry, w * 0.022);
    reelG.addColorStop(0, '#8a9aaa');
    reelG.addColorStop(0.6, '#4a5a68');
    reelG.addColorStop(1, '#2a3540');
    ctx.fillStyle = reelG;
    ctx.beginPath();
    ctx.ellipse(rx, ry, w * 0.02, h * 0.018, -0.25, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,230,240,0.45)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.fillStyle = '#1e293b';
    ctx.beginPath();
    ctx.arc(rx + w * 0.012, ry - h * 0.005, 3, 0, Math.PI * 2);
    ctx.fill();

    // Tip-top guide
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(tipX, tipY, 4.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.beginPath();
    ctx.arc(tipX - 1, tipY - 1, 1.5, 0, Math.PI * 2);
    ctx.fill();

    // Hand / forearm suggestion at bottom
    const hand = ctx.createLinearGradient(gripX - w * 0.08, h, gripX + w * 0.05, h - h * 0.12);
    hand.addColorStop(0, 'rgba(40,28,22,0)');
    hand.addColorStop(0.4, 'rgba(70,48,36,0.55)');
    hand.addColorStop(1, 'rgba(90,62,48,0.75)');
    ctx.fillStyle = hand;
    ctx.beginPath();
    ctx.moveTo(gripX - w * 0.1, h);
    ctx.quadraticCurveTo(gripX - w * 0.02, h - h * 0.08, gripX + w * 0.04, h);
    ctx.closePath();
    ctx.fill();
  }

  function drawLightShafts(ctx, w, h, horizon, leanX) {
    const sun = sunPos(w, horizon, leanX);
    const sunR = Math.min(w, h) * 0.055;
    // Start at 2/3 sun radius from center, then cast onto the lake
    const rim = sunR * (2 / 3);
    const targetX = w * 0.42;
    const targetY = h * 0.78;
    const baseAng = Math.atan2(targetY - sun.y, targetX - sun.x);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const spread = (i - 2) * 0.055;
      const ang = baseAng + spread;
      const len = h * (0.62 + Math.abs(i - 2) * 0.04) - rim;
      const half = 7 + i * 2;
      const ox = sun.x + Math.cos(ang) * rim;
      const oy = sun.y + Math.sin(ang) * rim;
      ctx.save();
      ctx.translate(ox, oy);
      ctx.rotate(ang);
      const g = ctx.createLinearGradient(0, 0, len, 0);
      g.addColorStop(0, 'rgba(255,236,190,0.14)');
      g.addColorStop(0.35, 'rgba(255,230,170,0.06)');
      g.addColorStop(1, 'rgba(255,230,170,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(0, -2);
      ctx.lineTo(len, -half);
      ctx.lineTo(len, half);
      ctx.lineTo(0, 2);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  function paint(canvas, session) {
    if (!canvas || !session) return;
    const v = ensureState(session);
    const now = performance.now();
    let dt = 1 / 60;
    if (v.lastWall) dt = clamp((now - v.lastWall) / 1000, 0.008, 0.05);
    v.lastWall = now;
    if (session.phase === 'playing') updateState(session, dt);
    else updateState(session, dt * 0.35);

    const { w, h } = resizeCanvas(canvas);
    seedDecor(v);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    const horizon = h * 0.4;
    drawSky(ctx, w, h, horizon, v.leanX, v.cloudPhase, v.clouds);
    drawMountains(ctx, w, h, horizon, v.leanX);
    drawWater(ctx, w, h, horizon, v.waterPhase, v.leanX);
    drawUnderwater(ctx, w, h, horizon, v);
    drawLightShafts(ctx, w, h, horizon, v.leanX);
    drawSparks(ctx, w, h, horizon, v.sparks, v.sparkPhase, v.grip);
    drawReeds(ctx, w, h, horizon, v.leanX, v.waterPhase, v.reeds);
    drawZones(ctx, w, h, horizon, v.leanX, session.arm);
    drawRodLineFloat(ctx, w, h, horizon, v, session.arm);

    // Soft vignette + warm grade
    const vig = ctx.createRadialGradient(w * 0.5, h * 0.42, h * 0.15, w * 0.5, h * 0.5, h * 0.9);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(0.7, 'rgba(10,25,35,0.08)');
    vig.addColorStop(1, 'rgba(5,18,28,0.42)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, w, h);
  }

  function setActive(canvas, on) {
    if (!canvas) return;
    canvas.classList.toggle('is-active', !!on);
  }

  root.RebeatLakeView2D = {
    ensureState: ensureState,
    updateState: updateState,
    paint: paint,
    setActive: setActive,
  };
})(window);
