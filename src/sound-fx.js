/**
 * 纯前端 Web Audio 圣诞魔法音效引擎（零外部音频文件）
 * 合成空灵清澈的钢片琴 / 音乐盒（Celesta / Music Box）圣诞大九和弦泛音：
 * - 手掌展开或跨过阈值时，触发清脆上行的圣诞竖琴/铃音涟漪（智能节流防刷屏）
 * - 握拳合拢时，触发温暖柔和的低音共鸣收束和弦
 * - 切换圣诞主题时，触发精致双音冰晶泛音
 * 严格遵循浏览器自动播放策略：仅在用户首次点击交互后安全激活 AudioContext。
 */
export class ChristmasSoundFX {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.delayNode = null;
    this.enabled = true;
    this.unlocked = false;

    this.lastOpenness = 0;
    this.lastChimeAt = 0;
    this.lastCloseAt = 0;
    this.lastWandSparkleAt = 0;
    this.lastZone = 0; // 0: closed, 1: mid, 2: open
    this.arpeggioStep = 0;
    this.wandStep = 0;
    this._noiseBuffer = null;

    // 圣诞空灵 Cmaj9 / Lydian 钢片琴音阶频率（Hz）
    this.openScale = [
      523.25, // C5
      659.25, // E5
      783.99, // G5
      987.77, // B5
      1174.66, // D6
      1318.51, // E6
      1567.98, // G6
    ];

    // 魔法棒高音星尘叮咚五声音阶
    this.wandScale = [
      1046.5, // C6
      1174.66, // D6
      1318.51, // E6
      1567.98, // G6
      1760.0, // A6
      2093.0, // C7
      2349.32, // D7
    ];
  }

  _ensureContext() {
    if (this.ctx) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    // 总音量与柔美音乐盒立体声回响链（Dry + Warm Lowpass Feedback Delay）
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = this.enabled ? 0.34 : 0.0;
    this.masterGain.connect(ctx.destination);

    this.dryBus = ctx.createGain();
    this.dryBus.gain.value = 0.85;
    this.dryBus.connect(this.masterGain);

    this.delayNode = ctx.createDelay(1.2);
    this.delayNode.delayTime.value = 0.24;

    const fbFilter = ctx.createBiquadFilter();
    fbFilter.type = 'lowpass';
    fbFilter.frequency.value = 2800;

    const fbGain = ctx.createGain();
    fbGain.gain.value = 0.36;

    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.42;

    this.delayNode.connect(fbFilter);
    fbFilter.connect(fbGain);
    fbGain.connect(this.delayNode);
    fbFilter.connect(wetGain);
    wetGain.connect(this.masterGain);

    return true;
  }

  /**
   * 在用户首次点击/触控手势中调用，安全解锁并恢复 AudioContext
   */
  unlock() {
    if (!this._ensureContext()) return false;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    this.unlocked = true;
    return true;
  }

  setEnabled(flag) {
    this.enabled = Boolean(flag);
    if (this.enabled) {
      this.unlock();
    }
    if (this.masterGain && this.ctx) {
      const now = this.ctx.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(this.enabled ? 0.34 : 0.0, now, 0.04);
    }
  }

  isEnabled() {
    return this.enabled;
  }

  /**
   * 合成单颗清澈钢片琴 / 音乐盒音符（基频 + 2x 泛音 + 3x 亮泛音 + 5.42x 微金属钟铃泛音）
   */
  _playCelestaNote(freq, startTime, {
    duration = 1.65,
    velocity = 0.28,
    warmth = 1.0,
  } = {}) {
    if (!this.ctx || !this.enabled) return;

    const ctx = this.ctx;
    const noteGain = ctx.createGain();
    noteGain.gain.setValueAtTime(0.0001, startTime);
    noteGain.gain.linearRampToValueAtTime(velocity, startTime + 0.012);
    noteGain.gain.exponentialRampToValueAtTime(velocity * 0.26, startTime + duration * 0.35);
    noteGain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

    noteGain.connect(this.dryBus);
    noteGain.connect(this.delayNode);

    const partials = [
      { ratio: 1.0, amp: 1.0, type: 'sine', decay: 1.0 },
      { ratio: 2.0, amp: 0.32 * warmth, type: 'triangle', decay: 0.65 },
      { ratio: 3.0, amp: 0.14 * warmth, type: 'sine', decay: 0.42 },
      { ratio: 5.42, amp: 0.065 * warmth, type: 'sine', decay: 0.18 }, // 晶莹钢片琴敲击泛音
    ];

    for (const p of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = p.type;
      osc.frequency.setValueAtTime(freq * p.ratio, startTime);

      g.gain.setValueAtTime(p.amp, startTime);
      g.gain.exponentialRampToValueAtTime(0.0001, startTime + duration * p.decay);

      osc.connect(g);
      g.connect(noteGain);

      osc.start(startTime);
      osc.stop(startTime + duration + 0.05);
    }
  }

  /**
   * 触发清脆上行的圣诞大九和弦竖琴 / 钢片琴涟漪
   */
  playOpenFlourish(intensity = 1.0) {
    if (!this.enabled || !this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + 0.01;
    const notes = intensity > 0.72
      ? [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98]
      : [659.25, 783.99, 987.77, 1174.66];

    notes.forEach((freq, idx) => {
      this._playCelestaNote(freq, now + idx * 0.068, {
        duration: 1.75 + idx * 0.12,
        velocity: (0.19 + intensity * 0.08) * (1 - idx * 0.06),
        warmth: 1.0,
      });
    });
  }

  /**
   * 触发温暖柔和的低音共鸣收束和弦（握拳合拢礼盒）
   */
  playCloseResonance() {
    if (!this.enabled || !this.unlocked || !this.ctx || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime + 0.01;
    const chord = [
      { freq: 523.25, delay: 0.0, vel: 0.14 },
      { freq: 392.0, delay: 0.055, vel: 0.18 },
      { freq: 329.63, delay: 0.11, vel: 0.16 },
      { freq: 261.63, delay: 0.165, vel: 0.22 },
    ];
    for (const c of chord) {
      this._playCelestaNote(c.freq, now + c.delay, {
        duration: 1.45,
        velocity: c.vel,
        warmth: 0.58,
      });
    }
  }

  /**
   * 懒加载生成白噪声缓冲区（用于礼花星尘爆裂与冬夜暴雪风声）
   */
  _getNoiseBuffer() {
    if (this._noiseBuffer && this.ctx) return this._noiseBuffer;
    if (!this.ctx) return null;
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 1.6);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this._noiseBuffer = buffer;
    return buffer;
  }

  _canPlay() {
    return Boolean(this.enabled && this.unlocked && this.ctx && this.ctx.state === 'running');
  }

  /**
   * 切换圣诞主题时的双音星晶提示音
   */
  playThemeSwitch(themeName) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + 0.01;
    const pair = themeName === 'aurora' ? [880.0, 1318.51] : [783.99, 1046.5];
    this._playCelestaNote(pair[0], now, { duration: 1.1, velocity: 0.17, warmth: 0.9 });
    this._playCelestaNote(pair[1], now + 0.08, { duration: 1.4, velocity: 0.2, warmth: 1.05 });
  }

  /**
   * 点击/轻触悬浮照片拉近聚焦特写或放回星轨时的轻柔音乐盒泛音
   */
  playPhotoFocus(isFocusing = true) {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + 0.01;
    if (isFocusing) {
      this._playCelestaNote(1174.66, now, { duration: 1.05, velocity: 0.13, warmth: 1.05 });
      this._playCelestaNote(1567.98, now + 0.065, { duration: 1.35, velocity: 0.16, warmth: 1.1 });
    } else {
      this._playCelestaNote(1318.51, now, { duration: 0.9, velocity: 0.10, warmth: 0.9 });
      this._playCelestaNote(987.77, now + 0.06, { duration: 1.15, velocity: 0.12, warmth: 0.85 });
    }
  }

  /**
   * 🎆 圣诞星尘礼花音效：清脆星尘爆裂微光 + 上行竖琴闪烁琶音
   */
  playFirework(intensity = 1.0) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.01;

    // 1. 轻柔滤波白噪礼花绽放“噗哧”星尘微光
    const noiseBuf = this._getNoiseBuffer();
    if (noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 1.4;
      filter.frequency.setValueAtTime(2100, now);
      filter.frequency.exponentialRampToValueAtTime(420, now + 0.48);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.18 * intensity, now + 0.018);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.52);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.dryBus);
      gain.connect(this.delayNode);
      src.start(now);
      src.stop(now + 0.56);
    }

    // 2. 晶莹上行圣诞竖琴星尘琶音
    const sparkleNotes = [1046.5, 1318.51, 1567.98, 1975.53, 2349.32];
    sparkleNotes.forEach((freq, idx) => {
      this._playCelestaNote(freq, now + 0.02 + idx * 0.045, {
        duration: 1.05 + idx * 0.1,
        velocity: (0.14 + 0.04 * intensity) * (1 - idx * 0.09),
        warmth: 1.15,
      });
    });
  }

  /**
   * ❄️ 暴雪旋风音效：冬夜雪风拂过 + 轻盈圣诞风铃微响
   */
  playSnowGust(direction = 1) {
    if (!this._canPlay()) return;
    const ctx = this.ctx;
    const now = ctx.currentTime + 0.01;

    // 1. 带通滤波扫频冬夜雪风声
    const noiseBuf = this._getNoiseBuffer();
    if (noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.6;
      filter.frequency.setValueAtTime(direction > 0 ? 320 : 480, now);
      filter.frequency.exponentialRampToValueAtTime(1450, now + 0.34);
      filter.frequency.exponentialRampToValueAtTime(260, now + 1.15);

      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 0.24);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.dryBus);
      gain.connect(this.delayNode);
      src.start(now);
      src.stop(now + 1.25);
    }

    // 2. 轻柔冰晶风铃拂过
    const chimes = direction > 0
      ? [880.0, 987.77, 1318.51, 1567.98]
      : [1567.98, 1318.51, 987.77, 880.0];
    chimes.forEach((freq, idx) => {
      this._playCelestaNote(freq, now + 0.06 + idx * 0.065, {
        duration: 1.15,
        velocity: 0.11 * (1 - idx * 0.1),
        warmth: 1.1,
      });
    });
  }

  /**
   * 🪄 食指魔法棒轻柔星尘叮咚（严格节流，移动时偶发微响，绝不吵闹）
   */
  playWandSparkle() {
    if (!this._canPlay()) return;
    const nowMs = performance.now();
    if (nowMs - this.lastWandSparkleAt < 250) return;
    this.lastWandSparkleAt = nowMs;

    const note = this.wandScale[this.wandStep % this.wandScale.length];
    this.wandStep = (this.wandStep + 1 + Math.floor(Math.random() * 2)) % this.wandScale.length;
    this._playCelestaNote(note, this.ctx.currentTime + 0.01, {
      duration: 0.72,
      velocity: 0.078,
      warmth: 1.05,
    });
  }

  /**
   * 🙌 圣夜盛典爆发音效：华丽圣诞大钟声 + 大九和弦满辉光共鸣 + 星尘烟花涟漪
   */
  playGrandBurst() {
    if (!this._canPlay()) return;
    const now = this.ctx.currentTime + 0.01;

    // 温暖厚实的圣诞管钟基音共鸣
    this._playCelestaNote(261.63, now, { duration: 2.8, velocity: 0.24, warmth: 0.75 });
    this._playCelestaNote(392.0, now + 0.04, { duration: 2.5, velocity: 0.20, warmth: 0.85 });

    // 璀璨大九和弦盛典琶音
    const fanfare = [523.25, 659.25, 783.99, 987.77, 1174.66, 1567.98, 2093.0];
    fanfare.forEach((freq, idx) => {
      this._playCelestaNote(freq, now + 0.05 + idx * 0.058, {
        duration: 2.1 + idx * 0.1,
        velocity: 0.21 * (1 - idx * 0.055),
        warmth: 1.12,
      });
    });

    // 叠加礼花星尘绽放微光
    this.playFirework(1.2);
  }
  /**
   * 根据实时开合度变化自动编排节流后的圣诞魔法铃音
   */
  updateOpenness(openness) {
    const nowMs = performance.now();
    const delta = openness - this.lastOpenness;
    this.lastOpenness = openness;

    if (!this.enabled || !this.unlocked || !this.ctx || this.ctx.state !== 'running') {
      // 静默状态下仍同步区间，避免开启音效瞬间误触发
      this.lastZone = openness < 0.16 ? 0 : openness > 0.72 ? 2 : 1;
      return;
    }

    const prevZone = this.lastZone;
    const nextZone = openness < 0.16 ? 0 : openness > 0.72 ? 2 : 1;

    // 1. 明显跨入全开区域：演奏璀璨上行圣诞和弦涟漪
    if (nextZone === 2 && prevZone < 2 && nowMs - this.lastChimeAt > 950) {
      this.playOpenFlourish(1.0);
      this.lastChimeAt = nowMs;
      this.lastZone = nextZone;
      return;
    }

    // 2. 从合拢开始拉开：演奏轻盈 4 音启封铃音
    if (prevZone === 0 && openness > 0.24 && nowMs - this.lastChimeAt > 700) {
      this.playOpenFlourish(0.58);
      this.lastChimeAt = nowMs;
      this.lastZone = nextZone;
      return;
    }

    // 3. 连续显著向外拉开时，节流点缀单颗晶莹上升星尘音符
    if (delta > 0.045 && openness > 0.2 && openness < 0.92 && nowMs - this.lastChimeAt > 320) {
      const idx = Math.min(
        this.openScale.length - 1,
        Math.max(0, Math.floor(openness * this.openScale.length))
      );
      const noteIdx = (idx + (this.arpeggioStep++ % 2)) % this.openScale.length;
      this._playCelestaNote(this.openScale[noteIdx], this.ctx.currentTime + 0.01, {
        duration: 1.25,
        velocity: 0.16,
        warmth: 0.95,
      });
      this.lastChimeAt = nowMs;
    }

    // 4. 握拳合拢落回闭合区：演奏温暖柔和收束和弦
    if (nextZone === 0 && prevZone > 0 && nowMs - this.lastCloseAt > 850) {
      this.playCloseResonance();
      this.lastCloseAt = nowMs;
    }

    this.lastZone = nextZone;
  }

  dispose() {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
