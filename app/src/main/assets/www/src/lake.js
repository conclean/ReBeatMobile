/* Lakeside Fishing — video intro/catch + realtime first-person Canvas2D playing */
(function (root) {
  'use strict';

  /** Playing 用实时 2D；Intro / Catch / Result 仍用视频 */
  const USE_CANVAS2D = true;

  const VIDEO = {
    ready: 'assets/lake/video/01_Ready_Idle_Loop.mp4',
    cast: 'assets/lake/video/02_Cast_to_Waiting.mp4',
    hooked: 'assets/lake/video/Hooked.mp4',
    centerLoop: 'assets/lake/video/Center_Loop.mp4',
    centerToLeft: 'assets/lake/video/Center_to_Left.mp4',
    leftToCenter: 'assets/lake/video/Left_to_Center.mp4',
    centerToRight: 'assets/lake/video/Center_to_Right.mp4',
    rightToCenter: 'assets/lake/video/Right_to_Center.mp4',
    gripLowToGood: 'assets/lake/video/Grip_Low_to_Good.mp4',
    gripGoodToLow: 'assets/lake/video/Grip_Good_to_Low.mp4', // 你稍后放入同名文件
    gripGoodLoop: 'assets/lake/video/Grip_Good_Loop.mp4',
    catchLift: 'assets/lake/video/06_Catch_Rod_Lift.mp4',
  };

  const DIFF = {
    Easy: { k: 1, fMin: 0.10, thetaOutDeg: 40, thetaInDeg: 32 },
    Medium: { k: 2, fMin: 0.30, thetaOutDeg: 30, thetaInDeg: 24 },
    Hard: { k: 3, fMin: 0.50, thetaOutDeg: 20, thetaInDeg: 16 },
  };

  const V = 0.125; // rate=1 时 8s 填满
  const RATE_GOOD = 1;
  const RATE_LIGHT = -1 / 16;
  const W_STABLE = 0.35;
  const RAD = Math.PI / 180;
  const SWAP_LR = false;
  const W_PITCH = 0.45;
  const W_ROLL = 1.0;
  const G_NOM = 9.8;
  const STILL_GYRO = 0.08;
  const STILL_HOLD = 0.35;
  const HOLD_SHAKE_SEC = 1.0;
  const INTRO = ['ready', 'cast', 'hooked'];

  const DIR_CLIP = {
    'C>L': { src: VIDEO.centerToLeft, from: 'C', to: 'L' },
    'L>C': { src: VIDEO.leftToCenter, from: 'L', to: 'C' },
    'C>R': { src: VIDEO.centerToRight, from: 'C', to: 'R' },
    'R>C': { src: VIDEO.rightToCenter, from: 'R', to: 'C' },
  };

  // 握力与左右同一套：正放过渡片，不倒放
  const GRIP_CLIP = {
    'low>good': { src: VIDEO.gripLowToGood, from: 'low', to: 'good' },
    'good>low': { src: VIDEO.gripGoodToLow, from: 'good', to: 'low' },
  };

  function clamp(n, a, b) { return Math.max(a, Math.min(b, n)); }
  function wrapPi(a) {
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }
  function fmtTime(sec) {
    const s = Math.max(0, Math.floor(sec));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return m + ':' + String(r).padStart(2, '0');
  }
  function catchRailHtml(caught, target) {
    const n = Math.max(1, target | 0);
    const c = clamp(caught | 0, 0, n);
    let html = '';
    for (let i = 0; i < n; i++) {
      const src = i < c ? 'assets/lake/ui/colorfish.png' : 'assets/lake/ui/whitefish.png';
      html += `<img class="lake-catch-fish" src="${src}" alt="" draggable="false">`;
    }
    return html;
  }

  function ringSvg(pct, color) {
    const p = clamp(pct, 0, 100);
    const r = 28;
    const c = 2 * Math.PI * r;
    const dash = (p / 100) * c;
    return `<svg viewBox="0 0 72 72" aria-hidden="true">
      <circle cx="36" cy="36" r="${r}" fill="none" stroke="#dbe4e8" stroke-width="7"/>
      <circle cx="36" cy="36" r="${r}" fill="none" stroke="${color}" stroke-width="7"
        stroke-linecap="round" stroke-dasharray="${dash} ${c}"
        transform="rotate(-90 36 36)"/>
      <text x="36" y="40" text-anchor="middle" font-size="14" font-weight="700" fill="#0f172a">${Math.round(p)}%</text>
    </svg>`;
  }

  function pathClips(from, to) {
    if (from === to) return [];
    if (from === 'C' && to === 'L') return [DIR_CLIP['C>L']];
    if (from === 'L' && to === 'C') return [DIR_CLIP['L>C']];
    if (from === 'C' && to === 'R') return [DIR_CLIP['C>R']];
    if (from === 'R' && to === 'C') return [DIR_CLIP['R>C']];
    if (from === 'L' && to === 'R') return [DIR_CLIP['L>C'], DIR_CLIP['C>R']];
    if (from === 'R' && to === 'L') return [DIR_CLIP['R>C'], DIR_CLIP['C>L']];
    return [];
  }

  function createSession(opts) {
    const difficulty = opts.difficulty || 'Medium';
    const dcfg = DIFF[difficulty] || DIFF.Medium;
    const fishTarget = opts.fishTarget || 8;
    const load = opts.load || 'Moderate';
    const stats = {
      frames: 0,
      armOkFrames: 0,
      forceOkFrames: 0,
      bothOkFrames: 0,
      stableFrames: 0,
      pitchBandFrames: 0,
      fingerPeak: [0, 0, 0, 0, 0],
      fingerAboveMinFrames: [0, 0, 0, 0, 0],
      startedAt: Date.now(),
    };
    return {
      phase: 'intro', // intro | playing | paused | catch | result
      difficulty, dcfg, fishTarget, load,
      p: 0,
      caught: 0,
      force: 'FS',
      arm: 'AG',
      armCentered: true,
      yaw: 0, pitch: 0, roll: 0,
      yaw0: 0, pitch0: 0, roll0: 0,
      calibrated: false,
      stillSec: 0,
      lastTMs: -1,
      trainSec: 0,
      resultTab: 0,
      resultValues: null,
      analysis: ['', ''],
      swapLR: SWAP_LR,
      stats,
      lastForces: [0, 0, 0, 0, 0],
      lastGyro: [0, 0, 0],
      lastAccel: [0, 0, 9.8],
      lastLean: 0,
      lastDPitch: 0,
      lastDRoll: 0,
      hudVisible: false,
      // video fsm
      introIdx: 0,
      visualDir: 'C',
      wantDir: 'C',
      visualGrip: 'low', // 开局默认未握紧
      wantGrip: 'low',
      clipQueue: [],
      gripQueue: [],
      playingDirClip: null,  // 正在播的方向过渡（已出队但 visualDir 尚未更新）
      playingGripClip: null,
      clipPlaying: false,
      videoMode: 'intro', // intro|loop|trans|hold|shake|grip_trans|grip_hold|grip_shake|catch|result
      holdSec: 0,
    };
  }

  function classifyForce(forces, dcfg) {
    const arr = forces.slice(0, 5);
    const sorted = arr.slice().sort((a, b) => b - a);
    let ok = 0;
    for (let i = 0; i < dcfg.k; i++) if (sorted[i] >= dcfg.fMin) ok++;
    return ok >= dcfg.k ? 'FG' : 'FS';
  }

  function classifyArm(session, dPitch, dRoll) {
    const dcfg = session.dcfg;
    const lean = Math.sqrt(
      (W_PITCH * dPitch) * (W_PITCH * dPitch) +
      (W_ROLL * dRoll) * (W_ROLL * dRoll),
    );
    session.lastLean = lean;
    const thetaIn = dcfg.thetaInDeg * RAD;
    const thetaOut = dcfg.thetaOutDeg * RAD;
    let centered = session.armCentered;
    if (centered) {
      if (lean > thetaOut) centered = false;
    } else if (lean < thetaIn) {
      centered = true;
    }
    session.armCentered = centered;
    if (centered) return 'AG';
    let x = dRoll;
    if (session.swapLR) x = -x;
    return x < 0 ? 'AL' : 'AR';
  }

  function snapToCastBaseline(session) {
    session.pitch = session.pitch0;
    session.roll = session.roll0;
    session.yaw = session.yaw0;
    session.arm = 'AG';
    session.armCentered = true;
    session.stillSec = 0;
    session.lastLean = 0;
    session.wantDir = 'C';
    session.visualDir = 'C';
    session.holdSec = 0;
  }

  function lockCalibration(session) {
    session.yaw0 = session.yaw;
    session.pitch0 = session.pitch;
    session.roll0 = session.roll;
    session.calibrated = true;
    session.armCentered = true;
    session.arm = 'AG';
    session.wantDir = 'C';
    session.visualDir = 'C';
  }

  function integrate(session, sample) {
    const tMs = sample.tMs != null ? sample.tMs : Date.now();
    let dt = 0.02;
    if (session.lastTMs >= 0) {
      dt = clamp((tMs - session.lastTMs) / 1000, 0.005, 0.05);
    }
    session.lastTMs = tMs;

    const gx = sample.gx || 0;
    const gy = sample.gy || 0;
    const gz = sample.gz || 0;
    const ax = sample.ax || 0;
    const ay = sample.ay || 0;
    const az = sample.az != null ? sample.az : G_NOM;

    const aNorm = Math.sqrt(ax * ax + ay * ay + az * az) || 1e-3;
    const pitchAcc = Math.atan2(-ax / aNorm, Math.sqrt((ay * ay + az * az) / (aNorm * aNorm)));
    const rollAcc = Math.atan2(ay / aNorm, az / aNorm);

    const w = Math.abs(gx) + Math.abs(gy) + Math.abs(gz);
    const aNearG = Math.abs(aNorm - G_NOM) < 1.8;
    const quasiStill = w < STILL_GYRO && aNearG;
    if (quasiStill) session.stillSec = Math.min(2, session.stillSec + dt);
    else session.stillSec = 0;

    let beta = 0.98;
    if (quasiStill && session.stillSec >= STILL_HOLD) beta = 0.85;
    else if (quasiStill) beta = 0.92;

    // 左右主轴：gy（Y）；前后次轴：gx（X）；yaw 仍用 gz、不进 lean
    session.pitch = beta * (session.pitch + gx * dt) + (1 - beta) * pitchAcc;
    session.roll = beta * (session.roll + gy * dt) + (1 - beta) * rollAcc;
    session.yaw = wrapPi(session.yaw + gz * dt);

    session.lastForces = (sample.forces || session.lastForces).slice(0, 5);
    session.lastGyro = [gx, gy, gz];
    session.lastAccel = [ax, ay, az];
    return dt;
  }

  /**
   * 进度条（视频过渡期间仍跟传感）：
   * 左右偏 → 0；居中+FG → +1（8s满）；居中+FS → −1/16
   * 捕鱼动画 / 开场 / 结算不计分
   */
  function tickPlaying(session, dt) {
    const forces = session.lastForces;
    const dcfg = session.dcfg;
    session.force = classifyForce(forces, dcfg);
    const dPitch = wrapPi(session.pitch - session.pitch0);
    const dRoll = wrapPi(session.roll - session.roll0);
    session.lastDPitch = dPitch;
    session.lastDRoll = dRoll;
    session.arm = classifyArm(session, dPitch, dRoll);

    session.wantDir = session.arm === 'AL' ? 'L' : session.arm === 'AR' ? 'R' : 'C';
    session.wantGrip = session.force === 'FG' ? 'good' : 'low';

    const forceOk = session.force === 'FG';
    const armOk = session.arm === 'AG';
    let rate = 0;
    if (!armOk) rate = 0;
    else if (forceOk) rate = RATE_GOOD;
    else rate = RATE_LIGHT;
    session.p = clamp(session.p + rate * V * dt, 0, 1);

    const st = session.stats;
    st.frames++;
    if (armOk) st.armOkFrames++;
    if (forceOk) st.forceOkFrames++;
    if (forceOk && armOk) st.bothOkFrames++;
    const w = Math.abs(session.lastGyro[0]) + Math.abs(session.lastGyro[1]) + Math.abs(session.lastGyro[2]);
    if (w < W_STABLE) st.stableFrames++;
    const absPitch = Math.abs(dPitch) / RAD;
    if (absPitch >= 8 && absPitch <= 50) st.pitchBandFrames++;
    for (let i = 0; i < 5; i++) {
      st.fingerPeak[i] = Math.max(st.fingerPeak[i], forces[i] || 0);
      if ((forces[i] || 0) >= dcfg.fMin) st.fingerAboveMinFrames[i]++;
    }

    session.trainSec += dt;

    if (session.p >= 1) {
      session.caught++;
      session.p = 0;
      return 'catch';
    }
    return null;
  }

  function buildResult(session) {
    const st = session.stats;
    const f = Math.max(1, st.frames);
    const pct = (n) => Math.round(clamp(100 * n / f, 0, 100));
    const dirAcc = pct(st.armOkFrames);
    const armLift = pct(st.pitchBandFrames);
    const moveStab = pct(st.stableFrames);
    const gripTarget = pct(st.forceOkFrames);
    const gripStab = gripTarget;
    const timelyRel = pct(st.bothOkFrames);
    const onTime = pct(st.bothOkFrames);
    const correctSeq = Math.round(clamp(100 * session.caught / Math.max(1, session.fishTarget), 0, 100));
    const values = [
      [dirAcc, armLift, moveStab],
      [gripTarget, gripStab, timelyRel],
      [onTime, correctSeq, gripTarget],
    ];
    let analysis = 'Keep practicing at a comfortable pace.';
    let next = 'Hold center angle and steady grip together.';
    if (dirAcc < 60) { analysis = 'Good effort; direction control needs attention.'; next = 'Keep the rod within the center zone.'; }
    else if (gripTarget < 60) { analysis = 'Angle is improving; squeeze a bit more firmly.'; next = 'Use more fingers above the target force.'; }
    else if (moveStab < 60) { analysis = 'Targets are close; settling needs attention.'; next = 'Reduce shaking after you lift.'; }
    else { analysis = 'Good direction control; keep this rhythm.'; next = 'Reel in: steady your arm after lifting.'; }
    session.resultValues = values;
    session.analysis = [analysis, next];
    session.phase = 'result';
    return values;
  }

  const api = {
    session: null,
    root: null,
    video: null,
    canvas: null,
    activeSlot: 0,
    raf: 0,
    onComplete: null,
    onAbort: null,
    _playToken: 0,
    _canvasPlaying: false,

    mount(container, opts) {
      this.destroy({ restorePortrait: false });
      this.onComplete = opts.onComplete || null;
      this.onAbort = opts.onAbort || null;
      this.session = createSession(opts);
      container.innerHTML = `<div class="lake-root" id="lake-root-el"></div>`;
      this.root = container.querySelector('#lake-root-el');
      const phone = document.querySelector('.phone');
      if (phone) phone.classList.add('lake-play-active');
      document.documentElement.classList.add('lake-landscape');
      try { window.RebeatNative && window.RebeatNative.setSampleStreaming(true); } catch (_) {}
      try { window.RebeatNative && window.RebeatNative.tare(); } catch (_) {}
      this.render();
      const loop = () => {
        this.raf = requestAnimationFrame(loop);
        this.frame();
      };
      this.raf = requestAnimationFrame(loop);
      this._onSample = (s) => this.onSample(s);
      window.RebeatLakeOnSample = this._onSample;
      setTimeout(() => {
        try { window.RebeatNative && window.RebeatNative.setLandscape(true); } catch (_) {}
      }, 50);
    },

    destroy(opts) {
      const restorePortrait = !opts || opts.restorePortrait !== false;
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      try { window.RebeatNative && window.RebeatNative.setSampleStreaming(false); } catch (_) {}
      if (restorePortrait) {
        try { window.RebeatNative && window.RebeatNative.setLandscape(false); } catch (_) {}
        document.documentElement.classList.remove('lake-landscape');
      }
      if (window.RebeatLakeOnSample === this._onSample) window.RebeatLakeOnSample = null;
      const phone = document.querySelector('.phone');
      if (phone) phone.classList.remove('lake-play-active');
      this.session = null;
      this.root = null;
      this.video = null;
      this.canvas = null;
      this.activeSlot = 0;
      this._canvasPlaying = false;
    },

    elCanvas() {
      return this.canvas || (this.root && this.root.querySelector('.lake-canvas'));
    },

    elVideoWrap() {
      return this.root && this.root.querySelector('.lake-video-wrap');
    },

    setCanvasPlaying(on) {
      this._canvasPlaying = !!on && USE_CANVAS2D;
      const canvas = this.elCanvas();
      const wrap = this.elVideoWrap();
      if (root.RebeatLakeView2D) root.RebeatLakeView2D.setActive(canvas, this._canvasPlaying);
      if (wrap) wrap.classList.toggle('is-hidden', this._canvasPlaying);
      if (!this._canvasPlaying) this.setShake(false);
    },

    enterCanvasPlaying() {
      const s = this.session;
      if (!s) return;
      s.videoMode = 'canvas';
      s.clipPlaying = false;
      s.clipQueue = [];
      s.gripQueue = [];
      s.holdSec = 0;
      s.visualDir = 'C';
      if (root.RebeatLakeView2D) root.RebeatLakeView2D.ensureState(s);
      // 停掉 Playing 相关视频，交给 canvas
      const v = this.elVideo();
      if (v) {
        v.pause();
        v.onended = null;
      }
      this.setShake(false);
      this.setCanvasPlaying(true);
      this.paintCanvas();
    },

    elVideo() {
      if (!this.root) return null;
      return this.root.querySelector(`.lake-video[data-slot="${this.activeSlot}"]`)
        || this.root.querySelector('.lake-video.is-active');
    },

    elOtherVideo() {
      if (!this.root) return null;
      const other = this.activeSlot === 0 ? 1 : 0;
      return this.root.querySelector(`.lake-video[data-slot="${other}"]`);
    },

    prepVideoEl(v) {
      if (!v) return;
      v.controls = false;
      v.removeAttribute('controls');
      v.muted = true;
      v.defaultMuted = true;
      v.autoplay = false;
      v.playsInline = true;
      v.setAttribute('playsinline', '');
      v.setAttribute('webkit-playsinline', '');
      v.setAttribute('muted', '');
      try { v.disablePictureInPicture = true; } catch (_) {}
    },

    /**
     * 双缓冲切源：新片在隐藏层 ready 后再亮起，避免 WebView 灰底+播放键闪一下。
     */
    playSrc(src, opts) {
      const cur = this.elVideo();
      const other = this.elOtherVideo();
      if (!cur && !other) return;
      const loop = !!(opts && opts.loop);
      const onEnded = opts && opts.onEnded;
      const token = ++this._playToken;

      // 同源且已在播：不换层，只 seek/重播
      if (cur && cur.dataset.src === src && !(opts && opts.forceReload)) {
        this.prepVideoEl(cur);
        cur.loop = loop;
        if (cur._lakeEndTimer) {
          clearTimeout(cur._lakeEndTimer);
          cur._lakeEndTimer = 0;
        }
        if (opts && opts.atEnd) {
          cur.onended = null;
          try { cur.currentTime = Math.max(0, (cur.duration || 0) - 0.05); } catch (_) {}
          cur.pause();
          return;
        }
        if (opts && opts.seek === 0) {
          try { cur.currentTime = 0; } catch (_) {}
        }
        let done = false;
        const fire = () => {
          if (done || token !== this._playToken) return;
          done = true;
          cur.onended = null;
          if (cur._lakeEndTimer) {
            clearTimeout(cur._lakeEndTimer);
            cur._lakeEndTimer = 0;
          }
          if (onEnded) onEnded();
        };
        cur.onended = fire;
        const dur = cur.duration;
        if (dur && isFinite(dur) && !loop) {
          cur._lakeEndTimer = setTimeout(fire, Math.max(50, (dur - (cur.currentTime || 0)) * 1000 + 80));
        }
        const p = cur.play();
        if (p && p.catch) p.catch(() => {});
        return;
      }

      const v = other || cur;
      const prev = (other && cur) ? cur : null;
      this.prepVideoEl(v);
      v.loop = loop;
      v.onended = null;
      v.onloadeddata = null;
      v.oncanplay = null;
      v.onplaying = null;

      const applySeek = () => {
        if (opts && opts.atEnd) {
          try { v.currentTime = Math.max(0, (v.duration || 0) - 0.05); } catch (_) {}
        } else if (opts && typeof opts.seek === 'number') {
          try { v.currentTime = opts.seek; } catch (_) {}
        }
      };

      const armEnded = () => {
        let done = false;
        const fire = () => {
          if (done || token !== this._playToken) return;
          done = true;
          v.onended = null;
          if (v._lakeEndTimer) {
            clearTimeout(v._lakeEndTimer);
            v._lakeEndTimer = 0;
          }
          if (onEnded) onEnded();
        };
        v.onended = fire;
        // WebView 有时不派发 ended：用时长兜底
        const armTimer = () => {
          const dur = v.duration;
          if (!dur || !isFinite(dur) || dur < 0.05) return;
          if (v._lakeEndTimer) clearTimeout(v._lakeEndTimer);
          const left = Math.max(0.05, (dur - (v.currentTime || 0)) * 1000 + 80);
          v._lakeEndTimer = setTimeout(fire, left);
        };
        v.addEventListener('durationchange', armTimer, { once: true });
        armTimer();
      };

      const reveal = () => {
        if (token !== this._playToken) return;
        applySeek();
        const go = () => {
          if (token !== this._playToken) return;
          v.classList.add('is-active');
          if (prev && prev !== v) {
            prev.classList.remove('is-active');
            prev.pause();
            prev.onended = null;
            if (prev._lakeEndTimer) {
              clearTimeout(prev._lakeEndTimer);
              prev._lakeEndTimer = 0;
            }
          }
          if (v.dataset.slot != null) this.activeSlot = +v.dataset.slot;
          this.video = v;
          if (opts && opts.atEnd) {
            v.pause();
          } else {
            armEnded();
            const p = v.play();
            if (p && p.catch) p.catch(() => {});
          }
        };
        if (opts && opts.atEnd) go();
        else {
          const p = v.play();
          if (p && p.then) p.then(go).catch(go);
          else go();
        }
      };

      v.dataset.src = src;
      v.src = src;
      let readyOnce = false;
      const onReady = () => {
        if (readyOnce || token !== this._playToken) return;
        readyOnce = true;
        v.onloadeddata = null;
        v.oncanplay = null;
        reveal();
      };
      v.onloadeddata = onReady;
      v.oncanplay = onReady;
      try { v.load(); } catch (_) {}
      // 部分 WebView 不回调 loadeddata：短延迟兜底
      setTimeout(onReady, 400);
    },

    freezeAtEnd() {
      const v = this.elVideo();
      if (!v) return;
      v.pause();
      try {
        if (v.duration && isFinite(v.duration)) v.currentTime = Math.max(0, v.duration - 0.04);
      } catch (_) {}
    },

    freezeAtStart() {
      const v = this.elVideo();
      if (!v) return;
      v.pause();
      try { v.currentTime = 0; } catch (_) {}
    },

    setShake(on) {
      const wrap = this.root && this.root.querySelector('.lake-video-wrap');
      if (wrap) wrap.classList.toggle('shake-half', !!on);
    },

    beginIntro() {
      const s = this.session;
      s.phase = 'intro';
      s.introIdx = 0;
      s.hudVisible = false;
      s.videoMode = 'intro';
      this.setShake(false);
      this.playIntroStep();
    },

    playIntroStep() {
      const s = this.session;
      if (!s) return;
      const key = INTRO[s.introIdx];
      if (!key) {
        this.finishIntro();
        return;
      }
      this.playSrc(VIDEO[key], {
        loop: false,
        seek: 0,
        onEnded: () => {
          s.introIdx++;
          this.playIntroStep();
        },
      });
    },

    finishIntro() {
      const s = this.session;
      if (!s) return;
      lockCalibration(s);
      s.phase = 'playing';
      s.hudVisible = true;
      s.clipQueue = [];
      s.clipPlaying = false;
      s.visualGrip = 'low';
      s.wantGrip = 'low';
      this.setShake(false);
      this.renderHudOnly();
      if (USE_CANVAS2D) {
        this.enterCanvasPlaying();
        return;
      }
      // 未握紧：停在 Low_to_Good 的 Low 端，等握住再正放
      this.enterGripHold();
    },

    paintCanvas() {
      if (!USE_CANVAS2D || !this._canvasPlaying || !this.session) return;
      const canvas = this.elCanvas();
      if (canvas && root.RebeatLakeView2D) root.RebeatLakeView2D.paint(canvas, this.session);
    },

    /** 居中 + 握力正常：Grip_Good_Loop */
    playGoodLoop() {
      const s = this.session;
      if (!s) return;
      s.videoMode = 'loop';
      s.clipPlaying = false;
      s.holdSec = 0;
      s.visualGrip = 'good';
      this.setShake(false);
      this.playSrc(VIDEO.gripGoodLoop, { loop: true, seek: 0 });
    },

    playCenterLoop() {
      // 兼容旧调用：居中空闲改为 Good_Loop（握力主表现）
      this.playGoodLoop();
    },

    enqueueDirPath(from, to) {
      const s = this.session;
      const clips = pathClips(from, to);
      clips.forEach((c) => s.clipQueue.push(c));
    },

    /** 队列末尾方向（含正在播放、尚未写入 visualDir 的那一段） */
    queueEndDir() {
      const s = this.session;
      if (s.clipQueue.length) return s.clipQueue[s.clipQueue.length - 1].to;
      if (s.playingDirClip) return s.playingDirClip.to;
      return s.visualDir;
    },

    ensureDirQueue() {
      const s = this.session;
      const end = this.queueEndDir();
      if (end === s.wantDir) return;
      this.enqueueDirPath(end, s.wantDir);
      if (!s.clipPlaying && (s.videoMode === 'loop' || s.videoMode === 'hold' || s.videoMode === 'shake'
        || s.videoMode === 'grip_hold' || s.videoMode === 'grip_shake' || s.videoMode === 'grip_trans')) {
        this.playNextDirClip();
      }
    },

    interruptGripForDir() {
      const s = this.session;
      if (!s) return;
      if (s.videoMode !== 'grip_trans' && s.videoMode !== 'grip_hold' && s.videoMode !== 'grip_shake') return;
      s.gripQueue = [];
      s.clipPlaying = false;
      this.setShake(false);
      // visualGrip 保持，回中后再补握力过渡
    },

    afterDirSettledAtCenter() {
      const s = this.session;
      this.ensureGripQueue();
      if (s.gripQueue.length) this.playNextGripClip();
      else if (s.visualGrip === 'low') this.enterGripHold();
      else this.playGoodLoop();
    },

    queueEndGrip() {
      const s = this.session;
      if (s.gripQueue.length) return s.gripQueue[s.gripQueue.length - 1].to;
      if (s.playingGripClip) return s.playingGripClip.to;
      return s.visualGrip;
    },

    ensureGripQueue() {
      const s = this.session;
      const end = this.queueEndGrip();
      if (end === s.wantGrip) return;
      if (end === 'low' && s.wantGrip === 'good') s.gripQueue.push(GRIP_CLIP['low>good']);
      else if (end === 'good' && s.wantGrip === 'low') s.gripQueue.push(GRIP_CLIP['good>low']);
    },

    playNextGripClip() {
      const s = this.session;
      if (!s) return;
      if (!s.gripQueue.length) {
        s.clipPlaying = false;
        s.playingGripClip = null;
        if (s.wantGrip === s.visualGrip) {
          if (s.visualGrip === 'good') this.playGoodLoop();
          else this.enterGripHold();
        } else {
          this.ensureGripQueue();
          if (s.gripQueue.length) this.playNextGripClip();
          else if (s.visualGrip === 'good') this.playGoodLoop();
          else this.enterGripHold();
        }
        return;
      }
      const clip = s.gripQueue.shift();
      s.playingGripClip = clip;
      s.clipPlaying = true;
      s.videoMode = 'grip_trans';
      s.holdSec = 0;
      this.setShake(false);
      this.playSrc(clip.src, {
        loop: false,
        seek: 0,
        forceReload: true,
        onEnded: () => {
          s.visualGrip = clip.to;
          s.playingGripClip = null;
          s.clipPlaying = false;
          this.playNextGripClip();
        },
      });
    },

    playNextDirClip() {
      const s = this.session;
      if (!s || !s.clipQueue.length) {
        s.clipPlaying = false;
        s.playingDirClip = null;
        // 以 wantDir 为准；visualDir 应已在上一片 onEnded 更新
        if (s.wantDir === s.visualDir) {
          if (s.visualDir === 'C') this.afterDirSettledAtCenter();
          else this.enterHold(); // 只停末帧，不再重播过渡片
        } else {
          this.enqueueDirPath(s.visualDir, s.wantDir);
          if (s.clipQueue.length) this.playNextDirClip();
          else this.afterDirSettledAtCenter();
        }
        return;
      }
      const clip = s.clipQueue.shift();
      s.playingDirClip = clip;
      s.clipPlaying = true;
      s.videoMode = 'trans';
      s.holdSec = 0;
      this.setShake(false);
      this.playSrc(clip.src, {
        loop: false,
        seek: 0,
        onEnded: () => {
          s.visualDir = clip.to;
          s.playingDirClip = null;
          s.clipPlaying = false;
          this.playNextDirClip();
        },
      });
    },

    enterHold() {
      const s = this.session;
      s.videoMode = 'hold';
      s.holdSec = 0;
      s.clipPlaying = false;
      s.playingDirClip = null;
      this.setShake(false);
      // 过渡片已播完停在末帧：只 pause，不要再 load/play 同一条
      const v = this.elVideo();
      if (v) {
        v.pause();
        try {
          if (v.duration && isFinite(v.duration)) v.currentTime = Math.max(0, v.duration - 0.04);
        } catch (_) {}
      }
    },

    enterShake() {
      const s = this.session;
      s.videoMode = 'shake';
      const v = this.elVideo();
      if (v) {
        v.pause();
        try {
          if (v.duration && isFinite(v.duration)) v.currentTime = Math.max(0, v.duration - 0.04);
        } catch (_) {}
      }
      this.setShake(true);
    },

    enterGripHold() {
      const s = this.session;
      s.videoMode = 'grip_hold';
      s.holdSec = 0;
      s.clipPlaying = false;
      s.visualGrip = 'low';
      this.setShake(false);
      const v = this.elVideo();
      // Good→Low 播完后 Low 在片尾；否则用 Low→Good 片头当 Low
      if (v && v.dataset.src === VIDEO.gripGoodToLow) {
        this.freezeAtEnd();
        return;
      }
      if (v && v.dataset.src === VIDEO.gripLowToGood) {
        this.freezeAtStart();
        return;
      }
      this.playSrc(VIDEO.gripLowToGood, {
        loop: false,
        seek: 0,
        forceReload: true,
        onEnded: () => {},
      });
      setTimeout(() => {
        const vid = this.elVideo();
        if (!vid) return;
        vid.pause();
        try { vid.currentTime = 0; } catch (_) {}
      }, 120);
    },

    enterGripShake() {
      const s = this.session;
      s.videoMode = 'grip_shake';
      s.visualGrip = 'low';
      const v = this.elVideo();
      if (v && v.dataset.src === VIDEO.gripGoodToLow) this.freezeAtEnd();
      else this.freezeAtStart();
      this.setShake(true);
    },

    beginCatch() {
      const s = this.session;
      s.phase = 'catch';
      s.clipQueue = [];
      s.gripQueue = [];
      s.clipPlaying = true;
      s.videoMode = 'catch';
      this.setShake(false);
      this.setCanvasPlaying(false);
      this.playSrc(VIDEO.catchLift, {
        loop: false,
        seek: 0,
        onEnded: () => {
          s.clipPlaying = false;
          if (s.caught >= s.fishTarget) {
            buildResult(s);
            this.render();
          } else {
            // 下一条：以当前持杆姿态重新锁 0° 基准
            lockCalibration(s);
            s.phase = 'playing';
            s.visualDir = 'C';
            s.wantDir = 'C';
            if (s.view2d) {
              s.view2d.leanX = 0;
              s.view2d.shake = 0;
            }
            this.renderHudOnly();
            if (USE_CANVAS2D) {
              this.enterCanvasPlaying();
              return;
            }
            if (s.wantGrip === 'good') {
              s.visualGrip = 'good';
              this.playGoodLoop();
            } else {
              s.visualGrip = 'low';
              this.enterGripHold();
            }
          }
        },
      });
    },

    syncVideoDesire() {
      const s = this.session;
      if (!s || s.phase !== 'playing') return;
      if (USE_CANVAS2D && this._canvasPlaying) return;

      // 角度优先：目标偏 / 过渡中 / 停在偏侧 hold·shake
      const dirActive = s.wantDir !== 'C' || s.visualDir !== 'C'
        || s.clipQueue.length > 0 || s.videoMode === 'trans'
        || s.videoMode === 'hold' || s.videoMode === 'shake';
      if (dirActive) {
        if (s.videoMode === 'grip_trans' || s.videoMode === 'grip_hold' || s.videoMode === 'grip_shake') {
          this.interruptGripForDir();
        }
        this.ensureDirQueue();
        if (!s.clipPlaying && s.clipQueue.length) this.playNextDirClip();
        return;
      }

      // 居中：握力与左右同一套队列逻辑
      this.ensureGripQueue();
      if (s.gripQueue.length) {
        if (!s.clipPlaying || s.videoMode === 'loop' || s.videoMode === 'grip_hold' || s.videoMode === 'grip_shake') {
          this.playNextGripClip();
        }
        return;
      }
      if (s.wantGrip === 'low' && s.visualGrip === 'low') {
        if (s.videoMode !== 'grip_hold' && s.videoMode !== 'grip_shake' && s.videoMode !== 'grip_trans') {
          this.enterGripHold();
        }
        return;
      }
      if (s.wantGrip === 'good' && s.visualGrip === 'good') {
        if (s.videoMode !== 'loop' && s.videoMode !== 'grip_trans') {
          this.playGoodLoop();
        }
      }
    },

    tickHold(dt) {
      const s = this.session;
      if (!s || s.phase !== 'playing') return;
      if (USE_CANVAS2D && this._canvasPlaying) return;
      if (s.videoMode === 'hold') {
        if (s.wantDir !== s.visualDir) {
          this.ensureDirQueue();
          this.playNextDirClip();
          return;
        }
        s.holdSec += dt;
        if (s.holdSec >= HOLD_SHAKE_SEC) this.enterShake();
      } else if (s.videoMode === 'shake') {
        if (s.wantDir !== s.visualDir) {
          this.setShake(false);
          this.ensureDirQueue();
          this.playNextDirClip();
        }
      } else if (s.videoMode === 'grip_hold') {
        if (s.wantDir !== 'C') {
          this.interruptGripForDir();
          this.ensureDirQueue();
          this.playNextDirClip();
          return;
        }
        // 正放改由 syncVideoDesire 统一触发，这里只计时抖动
        if (s.wantGrip === 'good') return;
        s.holdSec += dt;
        if (s.holdSec >= HOLD_SHAKE_SEC) this.enterGripShake();
      } else if (s.videoMode === 'grip_shake') {
        if (s.wantDir !== 'C') {
          this.interruptGripForDir();
          this.ensureDirQueue();
          this.playNextDirClip();
          return;
        }
      }
    },

    statusLabel() {
      const s = this.session;
      if (!s) return '';
      const grip = s.force === 'FG' ? 'Good grip' : 'Too light';
      const dir = s.arm === 'AL' ? 'Left' : s.arm === 'AR' ? 'Right' : 'Center';
      return grip + ' · ' + dir;
    },

    onSample(sample) {
      const s = this.session;
      if (!s || !sample) return;
      const dt = integrate(s, sample);
      if (s.phase === 'playing') {
        const ev = tickPlaying(s, dt);
        this.syncVideoDesire();
        this.tickHold(dt);
        if (ev === 'catch') this.beginCatch();
      }
    },

    syncCatchRail() {
      const s = this.session;
      if (!s || !this.root) return;
      const rail = this.root.querySelector('[data-catch-rail]');
      if (!rail) return;
      const key = s.caught + '/' + s.fishTarget;
      if (rail.dataset.key === key) return;
      rail.dataset.key = key;
      rail.innerHTML = catchRailHtml(s.caught, s.fishTarget);
    },

    frame() {
      const s = this.session;
      if (!s || !this.root) return;
      if (s.phase === 'playing' || s.phase === 'paused') {
        const pct = clamp(s.p, 0, 1) * 100;
        const fill = this.root.querySelector('.lake-catch-bar-fill');
        if (fill) fill.style.width = pct + '%';
        const fish = this.root.querySelector('.lake-catch-bar-fish');
        if (fish) fish.style.left = pct + '%';
        const bar = this.root.querySelector('.lake-catch-bar');
        if (bar) bar.setAttribute('aria-valuenow', String(Math.round(pct)));
        const timeEl = this.root.querySelector('[data-train-time]');
        if (timeEl) timeEl.textContent = fmtTime(s.trainSec);
        this.syncCatchRail();
        const hud = this.root.querySelector('.lake-hud');
        if (hud) hud.classList.toggle('lake-hud-on', !!s.hudVisible);
        const dot = this.root.querySelector('.lake-dot');
        if (dot) dot.className = 'lake-dot ' + s.force.toLowerCase();
        const fl = this.root.querySelector('[data-force-label]');
        if (fl) fl.textContent = this.statusLabel();
        if (this._canvasPlaying) this.paintCanvas();
      }
      // 无 BLE 时用墙钟推进 hold
      if (s.phase === 'playing' && (!s.lastTMs || Date.now() - s.stats.startedAt > 0)) {
        // hold 已在 onSample 推进；桌面无传感器时轻推
        if (!window.RebeatNative && !(USE_CANVAS2D && this._canvasPlaying)) this.tickHold(1 / 60);
      }
    },

    renderHudOnly() {
      const s = this.session;
      if (!s || !this.root) return;
      const hud = this.root.querySelector('.lake-hud');
      if (hud) {
        hud.classList.toggle('lake-hud-on', !!s.hudVisible);
        hud.style.display = s.phase === 'result' ? 'none' : '';
      }
      const pauseLayer = this.root.querySelector('.lake-pause-layer');
      if (s.phase === 'paused' && !pauseLayer) {
        this.root.insertAdjacentHTML('beforeend', this.pauseHtml());
        this.bind();
      } else if (s.phase !== 'paused' && pauseLayer) {
        pauseLayer.remove();
      }
    },

    render() {
      const s = this.session;
      if (!s || !this.root) return;
      if (s.phase === 'result') {
        this.renderResult();
        return;
      }
      this.activeSlot = 0;
      this.root.innerHTML = `
        <div class="lake-video-wrap">
          <video class="lake-video is-active" data-slot="0" muted playsinline webkit-playsinline preload="auto"></video>
          <video class="lake-video" data-slot="1" muted playsinline webkit-playsinline preload="auto"></video>
        </div>
        <canvas class="lake-canvas" aria-hidden="true"></canvas>
        <div class="lake-hud ${s.hudVisible ? 'lake-hud-on' : ''}">
          <div class="lake-top">
            <button type="button" class="lake-pause-btn" data-lake="pause" aria-label="Pause">❚❚</button>
            <div class="lake-catch-rail" data-catch-rail data-key="${s.caught}/${s.fishTarget}">${catchRailHtml(s.caught, s.fishTarget)}</div>
          </div>
          <div class="lake-bottom">
            <div class="lake-bottom-main">
              <div class="lake-chip lake-time-chip">Training time<b data-train-time>${fmtTime(s.trainSec)}</b></div>
              <div class="lake-progress-block">
                <div class="lake-force-row"><i class="lake-dot ${s.force.toLowerCase()}"></i><span data-force-label>${this.statusLabel()}</span></div>
                <div class="lake-catch-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${Math.round(s.p * 100)}">
                  <div class="lake-catch-bar-track">
                    <i class="lake-catch-bar-fill" style="width:${s.p * 100}%"></i>
                  </div>
                  <img class="lake-catch-bar-fish" src="assets/lake/ui/colorfish.png" alt="" draggable="false" style="left:${s.p * 100}%">
                </div>
              </div>
            </div>
          </div>
        </div>
        ${s.phase === 'paused' ? this.pauseHtml() : ''}
      `;
      this.root.querySelectorAll('.lake-video').forEach((v) => this.prepVideoEl(v));
      this.video = this.elVideo();
      this.canvas = this.root.querySelector('.lake-canvas');
      this.bind();
      if (s.phase === 'intro' && !s._introStarted) {
        s._introStarted = true;
        this.setCanvasPlaying(false);
        this.beginIntro();
      } else if (s.phase === 'playing') {
        if (USE_CANVAS2D) this.enterCanvasPlaying();
        else if (!s.clipPlaying && s.videoMode === 'loop') this.playGoodLoop();
      }
    },

    pauseHtml() {
      return `<div class="lake-pause-layer">
        <div class="lake-pause-dim" data-lake="resume"></div>
        <div class="lake-pause-panel">
          <button type="button" class="x" data-lake="resume" aria-label="Close">×</button>
          <div class="lake-pause-icon">■</div>
          <p>Every bit of practice counts. Take a break. Resume when ready. Keep going at your own pace.</p>
          <button type="button" class="primary" data-lake="resume">▶ Resume training</button>
          <button type="button" class="text-exit" data-lake="exit">Confirm exit</button>
        </div>
      </div>`;
    },

    renderResult() {
      const s = this.session;
      const values = s.resultValues || buildResult(s);
      const tab = s.resultTab;
      const labels = [
        ['Direction', 'Arm lift', 'Steadiness'],
        ['Grip target', 'Grip stability', 'Timely release'],
        ['On-time move', 'Correct sequence', 'Grip target'],
      ][tab];
      const colors = ['#3b82f6', '#14b8a6', '#64748b'];
      this.activeSlot = 0;
      this.root.innerHTML = `
        <div class="lake-video-wrap">
          <video class="lake-video is-active" data-slot="0" muted playsinline webkit-playsinline preload="auto"></video>
          <video class="lake-video" data-slot="1" muted playsinline webkit-playsinline preload="auto"></video>
        </div>
        <div class="lake-result-layer">
          <div class="lake-result-card">
            <div class="lake-tabs">
              <button type="button" class="${tab === 0 ? 'on' : ''}" data-lake="tab" data-i="0">Arm control</button>
              <button type="button" class="${tab === 1 ? 'on' : ''}" data-lake="tab" data-i="1">Grip control</button>
              <button type="button" class="${tab === 2 ? 'on' : ''}" data-lake="tab" data-i="2">Coordination</button>
            </div>
            <p class="muted">Movement targets met — this session</p>
            <div class="lake-gauges">
              ${labels.map((lab, i) => `<div class="lake-gauge">${ringSvg(values[tab][i], colors[i])}<span>${lab}</span></div>`).join('')}
            </div>
            <h3>Analysis</h3>
            <p class="muted">${s.analysis[0]}</p>
            <h3>Next focus</h3>
            <p class="muted">${s.analysis[1]}</p>
            <div class="lake-dots">${[0, 1, 2].map((i) => `<i class="${i === tab ? 'on' : ''}"></i>`).join('')}</div>
            <button type="button" class="primary" data-lake="done">Done</button>
          </div>
        </div>`;
      this.root.querySelectorAll('.lake-video').forEach((v) => this.prepVideoEl(v));
      this.bind();
      this.playSrc(VIDEO.cast, { loop: true, seek: 0 });
    },

    bind() {
      if (!this.root) return;
      this.root.querySelectorAll('[data-lake]').forEach((el) => {
        el.addEventListener('click', (e) => {
          const act = el.getAttribute('data-lake');
          if (act === 'pause' && this.session.phase === 'playing') {
            this.session.phase = 'paused';
            const v = this.elVideo();
            if (v) v.pause();
            this.session.gripQueue = [];
            this.renderHudOnly();
            if (!this.root.querySelector('.lake-pause-layer')) {
              this.root.insertAdjacentHTML('beforeend', this.pauseHtml());
              this.bind();
            }
          } else if (act === 'resume') {
            snapToCastBaseline(this.session);
            this.session.phase = 'playing';
            this.session.clipQueue = [];
            this.session.gripQueue = [];
            this.session.visualDir = 'C';
            this.setShake(false);
            this.renderHudOnly();
            const layer = this.root.querySelector('.lake-pause-layer');
            if (layer) layer.remove();
            if (USE_CANVAS2D) {
              if (this.session.view2d) {
                this.session.view2d.leanX = 0;
                this.session.view2d.shake = 0;
              }
              this.enterCanvasPlaying();
            } else if (this.session.wantGrip === 'good') {
              // Resume 后按当前握力：松开→Low 帧；握住→Good_Loop
              this.session.visualGrip = 'good';
              this.playGoodLoop();
            } else {
              this.session.visualGrip = 'low';
              this.enterGripHold();
            }
          } else if (act === 'exit') {
            this.destroy();
            this.onAbort && this.onAbort();
          } else if (act === 'tab') {
            this.session.resultTab = +el.getAttribute('data-i') || 0;
            this.renderResult();
          } else if (act === 'done') {
            const payload = {
              values: this.session.resultValues,
              progress: Math.round(100 * this.session.caught / Math.max(1, this.session.fishTarget)),
              caught: this.session.caught,
              fishTarget: this.session.fishTarget,
              load: this.session.load,
              difficulty: this.session.difficulty,
              durationSec: Math.round(this.session.trainSec),
            };
            this.destroy();
            this.onComplete && this.onComplete(payload);
          }
          e.stopPropagation();
        });
      });
    },
  };

  root.RebeatLake = api;
})(window);
