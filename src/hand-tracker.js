const WASM_ROOT = './vendor/mediapipe/wasm';
const MODEL_PATH = './models/hand_landmarker.task';

// MediaPipe 21 点标准手部骨骼连线
const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],        // 拇指
  [0, 5], [5, 6], [6, 7], [7, 8],        // 食指
  [0, 9], [9, 10], [10, 11], [11, 12],   // 中指
  [0, 13], [13, 14], [14, 15], [15, 16], // 无名指
  [0, 17], [17, 18], [18, 19], [19, 20], // 小指
  [5, 9], [9, 13], [13, 17],             // 掌骨横连
];

const FINGERTIP_INDICES = new Set([4, 8, 12, 16, 20]);
const PALM_ANCHOR_INDICES = [0, 5, 9, 13, 17];
// 四指骨骼索引与真实人体解剖学参考腕指比（tipToWrist / palmScale，自然全直）
const FOUR_FINGERS = [
  { key: 'index', mcp: 5, pip: 6, tip: 8, wristTipRef: 1.82 },
  { key: 'middle', mcp: 9, pip: 10, tip: 12, wristTipRef: 1.94 },
  { key: 'ring', mcp: 13, pip: 14, tip: 16, wristTipRef: 1.84 },
  { key: 'pinky', mcp: 17, pip: 18, tip: 20, wristTipRef: 1.58 },
];

// 状态机防抖与冷却参数（毫秒）
const LOSS_DEBOUNCE_MS = 500;
const WAND_CONFIRM_MS = 90;
const WAND_RELEASE_MS = 200;
const TWO_FINGER_CONFIRM_MS = 100;
const TWO_FINGER_RELEASE_MS = 140;
const PINCH_HOLD_MS = 220;
const PINCH_COOLDOWN_MS = 1100;
const THUMBS_UP_HOLD_MS = 380;
const THUMBS_UP_COOLDOWN_MS = 1800;
const SWIPE_WINDOW_MS = 280;
const SWIPE_MIN_DT_MS = 55;
const SWIPE_COOLDOWN_MS = 780;
const SWIPE_REBOUND_COOLDOWN_MS = 1100;
const SWIPE_ENTRY_GRACE_MS = 240;
const SWIPE_TELEPORT_DX = 0.28;
const GRAND_BURST_HOLD_MS = 380;
const GRAND_BURST_COOLDOWN_MS = 2200;

function clamp(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

function dist3(a, b, xScale = 1) {
  const dx = (a.x - b.x) * xScale;
  const dy = a.y - b.y;
  const dz = (a.z || 0) - (b.z || 0);
  return Math.hypot(dx, dy, dz);
}

/**
 * 计算三点折线 a -> b -> c 在节点 b 处的 3D 伸直余弦：
 * dot(normalize(b - a), normalize(c - b))
 * 完全伸直 = 1.0，弯曲 90° = 0.0，折返 > 90° < 0.0
 */
function straightCosine(a, b, c, xScale = 1) {
  const v1x = (b.x - a.x) * xScale;
  const v1y = b.y - a.y;
  const v1z = (b.z || 0) - (a.z || 0);
  const v2x = (c.x - b.x) * xScale;
  const v2y = c.y - b.y;
  const v2z = (c.z || 0) - (b.z || 0);
  const len1 = Math.hypot(v1x, v1y, v1z);
  const len2 = Math.hypot(v2x, v2y, v2z);
  if (len1 < 1e-5 || len2 < 1e-5) return 0;
  return clamp((v1x * v2x + v1y * v2y + v1z * v2z) / (len1 * len2), -1, 1);
}

function lerp(a, b, t) {
  return a + (b - a) * t;
}

/**
 * 圣诞高定骨骼色彩随开合度平滑渐变：
 * 0.0 握拳 -> 暖红宝石 (#e12d54)
 * 0.5 半开 -> 拉丝香槟金 (#f5c872)
 * 1.0 全开 -> 极光金白 (#fff6da)
 */
function opennessToColor(openness, alpha = 1) {
  const t = clamp(openness, 0, 1);
  let r;
  let g;
  let b;
  if (t < 0.5) {
    const k = t * 2;
    r = Math.round(lerp(225, 245, k));
    g = Math.round(lerp(45, 200, k));
    b = Math.round(lerp(84, 114, k));
  } else {
    const k = (t - 0.5) * 2;
    r = Math.round(lerp(245, 255, k));
    g = Math.round(lerp(200, 246, k));
    b = Math.round(lerp(114, 218, k));
  }
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawStarPolygon(ctx, x, y, points, rOuter, rInner, rotation, fillStyle) {
  ctx.beginPath();
  const total = points * 2;
  for (let i = 0; i < total; i++) {
    const a = rotation + (i * Math.PI) / points;
    const r = i % 2 === 0 ? rOuter : rInner;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();
}

/**
 * 提取镜像后的手掌中心坐标 (0..1) 与倾斜角（弧度）
 */
function computeMirroredPalmPose(landmarks2D) {
  let sx = 0;
  let sy = 0;
  for (const idx of PALM_ANCHOR_INDICES) {
    sx += landmarks2D[idx].x;
    sy += landmarks2D[idx].y;
  }
  const rawX = sx / PALM_ANCHOR_INDICES.length;
  const rawY = sy / PALM_ANCHOR_INDICES.length;

  // 镜像 X，符合前置摄像头自拍直觉
  const mirroredX = 1 - rawX;

  // 使用手腕(0)到中指根(9)的掌轴向量计算倾斜角，确保左手与右手倾斜方向一致
  const p0x = 1 - landmarks2D[0].x;
  const p0y = landmarks2D[0].y;
  const p9x = 1 - landmarks2D[9].x;
  const p9y = landmarks2D[9].y;
  const roll = Math.atan2(p9x - p0x, -(p9y - p0y));

  return {
    x: mirroredX,
    y: rawY,
    roll: clamp(roll, -0.8, 0.8),
  };
}

/**
 * 提取单只手的完整生物力学特征：
 * - 整体开合度 openness (0..1)
 * - 五指独立伸展度 fingers.{thumb, index, middle, ring, pinky} (0..1)
 * - 拇指尖(4)与食指尖(8)归一化捏合距离 pinchDist
 * - 各互斥魔法手势原始匹配标志（OK捏合 / 双指控转 / 食指魔法棒 / 竖大拇指）
 */
export function analyzeHand(landmarks2D, worldLandmarks, aspect) {
  const useWorld = Boolean(worldLandmarks && worldLandmarks.length === 21);
  const lm = useWorld ? worldLandmarks : landmarks2D;
  const xScale = useWorld ? 1 : aspect;

  const wrist = lm[0];
  const indexMcp = lm[5];
  const middleMcp = lm[9];
  const pinkyMcp = lm[17];

  const palmLength = dist3(wrist, middleMcp, xScale);
  const palmWidth = dist3(indexMcp, pinkyMcp, xScale);
  const palmScale = Math.max(0.65 * palmLength + 0.35 * palmWidth, 1e-4);

  // 四指独立伸展度（基于真实人体解剖学比例的三指标融合，天然兼容任意远近与手掌大小）
  const fingers = { thumb: 0, index: 0, middle: 0, ring: 0, pinky: 0 };
  let fourFingerExtSum = 0;

  for (const f of FOUR_FINGERS) {
    const mcp = lm[f.mcp];
    const pip = lm[f.pip];
    const tip = lm[f.tip];

    const tipToWrist = dist3(tip, wrist, xScale);
    const pipToWrist = Math.max(dist3(pip, wrist, xScale), 1e-4);

    // 指标 A：每指 tipToWrist / pipToWrist 伸展比（握拳 <= 0.90，自然伸直 1.22 ~ 1.30）
    const ratio = tipToWrist / pipToWrist;
    const ratioScore = clamp((ratio - 0.90) / (1.22 - 0.90), 0, 1);

    // 指标 B：每指 tipToWrist / palmScale 腕指比（按各指解剖长度系数归一）
    const wristTipFactor = tipToWrist / palmScale / f.wristTipRef;
    const wristTipScore = clamp((wristTipFactor - 0.58) / (0.94 - 0.58), 0, 1);

    // 指标 C：PIP 指节 3D 伸直余弦（握拳弯曲 <= 0.25，自然伸直 >= 0.88）
    const straightCos = straightCosine(mcp, pip, tip, xScale);
    const straightScore = clamp((straightCos - 0.25) / (0.88 - 0.25), 0, 1);

    const fingerExt = 0.45 * ratioScore + 0.30 * wristTipScore + 0.25 * straightScore;
    fingers[f.key] = fingerExt;
    fourFingerExtSum += fingerExt;
  }

  const fourFingerMean = fourFingerExtSum / FOUR_FINGERS.length;

  // 拇指伸展度（拇指尖4到小指根17 / 掌宽 + 拇指尖4到食指根5 / palmScale）
  const thumbSpread = dist3(lm[4], pinkyMcp, xScale) / Math.max(palmWidth, 1e-4);
  const thumbScore = clamp((thumbSpread - 0.95) / (1.52 - 0.95), 0, 1);
  const thumbFromIndex = dist3(lm[4], indexMcp, xScale) / palmScale;
  const thumbOutScore = clamp((thumbFromIndex - 0.38) / (0.80 - 0.38), 0, 1);
  fingers.thumb = 0.55 * thumbScore + 0.45 * thumbOutScore;

  // 整体开合度：四指均值 (0.86) + 拇指 (0.14)，两端轻量死区吸附（自然握拳=0%，自然张掌=100%）
  const rawOpenness = 0.86 * fourFingerMean + 0.14 * fingers.thumb;
  const openness = clamp((rawOpenness - 0.06) / 0.84, 0, 1);
  // 拇指尖(4)与食指尖(8)归一化捏合距离
  const pinchDist = dist3(lm[4], lm[8], xScale) / palmScale;

  // 2D 镜像坐标信息
  const palm = computeMirroredPalmPose(landmarks2D);
  const indexTip = {
    x: 1 - landmarks2D[8].x,
    y: landmarks2D[8].y,
  };
  const middleTip = {
    x: 1 - landmarks2D[12].x,
    y: landmarks2D[12].y,
  };
  const twoFingerMid = {
    x: (indexTip.x + middleTip.x) * 0.5,
    y: (indexTip.y + middleTip.y) * 0.5,
  };

  // 👍 竖大拇指空间朝向几何判定（2D 图像坐标系 Y 向下，拇指尖4需明显高于关节2与食指根5）
  const palmScale2D = Math.max(
    Math.hypot((landmarks2D[0].x - landmarks2D[9].x) * aspect, landmarks2D[0].y - landmarks2D[9].y),
    0.04
  );
  const thumbUpOverMcp = (landmarks2D[2].y - landmarks2D[4].y) / palmScale2D;
  const thumbUpOverIndex = (landmarks2D[5].y - landmarks2D[4].y) / palmScale2D;
  const thumbHoriz = Math.abs((landmarks2D[4].x - landmarks2D[2].x) * aspect) / palmScale2D;

  // 严格物理互斥的 4 大静态单手魔法姿态判定
  const isOkPinchPose =
    pinchDist < 0.38 &&
    fingers.middle > 0.54 &&
    fingers.ring > 0.50 &&
    fingers.pinky > 0.46;

  const isTwoFingerPose =
    fingers.index > 0.68 &&
    fingers.middle > 0.68 &&
    fingers.ring < 0.40 &&
    fingers.pinky < 0.40 &&
    pinchDist > 0.38;

  // ☝️ 食指魔法棒：仅食指自然伸直，中/无名/小指自然收拢（不必死捏成拳），与双指/OK/竖拇指严格互斥
  const isWandPose =
    fingers.index > 0.58 &&
    fingers.middle < 0.48 &&
    fingers.ring < 0.48 &&
    fingers.pinky < 0.48 &&
    fingers.index - fingers.middle > 0.20 &&
    pinchDist > 0.34;

  // 已进入魔法棒绘画态后的宽容滞回保持（画大圆/斜指时不断笔）
  const isWandHoldPose =
    fingers.index > 0.48 &&
    fingers.middle < 0.56 &&
    fingers.ring < 0.54 &&
    fingers.pinky < 0.54 &&
    fingers.index - fingers.middle > 0.14 &&
    pinchDist > 0.30;
  const isThumbsUpPose =
    fingers.thumb > 0.54 &&
    fingers.index < 0.40 &&
    fingers.middle < 0.38 &&
    fingers.ring < 0.38 &&
    fingers.pinky < 0.38 &&
    thumbUpOverMcp > 0.38 &&
    thumbUpOverIndex > 0.20 &&
    thumbHoriz < thumbUpOverMcp * 1.25;

  // 👋 自然挥手姿态：手掌自然舒展且至少 3 根主手指张开（排除握拳抖动与单指/双指切换残留）
  let extendedMainFingers = 0;
  if (fingers.index > 0.42) extendedMainFingers += 1;
  if (fingers.middle > 0.42) extendedMainFingers += 1;
  if (fingers.ring > 0.42) extendedMainFingers += 1;
  if (fingers.pinky > 0.42) extendedMainFingers += 1;
  const isWaveHandPose = openness > 0.34 && extendedMainFingers >= 3;

  return {
    landmarks2D,
    openness,
    fingers,
    pinchDist,
    palm,
    palmScale2D,
    indexTip,
    middleTip,
    twoFingerMid,
    isOkPinchPose,
    isTwoFingerPose,
    isWandPose,
    isWandHoldPose,
    isThumbsUpPose,
    isWaveHandPose,
  };
}

/**
 * 精准横向挥手轨迹判定（子窗口扫描 + 掌幅距离自适应 + 单向单调性 + 峰值速度 + 水平主轴过滤）
 * - 支持停顿后突挥、手机低帧率（15~24 FPS）与远近不同距离
 * - 严格过滤斜向抬手、来回抖动、缓慢掌心跟随与单帧跳变
 */
export function evaluateSwipeTrajectory(history) {
  if (!Array.isArray(history) || history.length < 3) return null;
  const endIdx = history.length - 1;
  const newest = history[endIdx];

  for (let i = endIdx - 2; i >= 0; i--) {
    const start = history[i];
    const dtMs = newest.t - start.t;
    if (dtMs < SWIPE_MIN_DT_MS) continue;
    if (dtMs > SWIPE_WINDOW_MS) break;

    const dx = newest.x - start.x;
    const dy = newest.y - start.y;
    const absDx = Math.abs(dx);
    const absDy = Math.abs(dy);
    if (absDx < 0.14 || absDx < absDy * 1.95) continue;

    const dir = dx > 0 ? 1 : -1;
    let scaleSum = 0;
    let pathX = 0;
    let pathY = 0;
    let alignedX = 0;
    let peakSpeedX = 0;
    let maxReverseStep = 0;

    for (let k = i; k <= endIdx; k++) {
      scaleSum += history[k].palmScale2D || 0.18;
      if (k > i) {
        const stepDx = history[k].x - history[k - 1].x;
        const stepDy = history[k].y - history[k - 1].y;
        const stepDt = Math.max((history[k].t - history[k - 1].t) / 1000, 0.008);
        pathX += Math.abs(stepDx);
        pathY += Math.abs(stepDy);
        const forward = stepDx * dir;
        if (forward > 0) {
          alignedX += forward;
          const stepSpeed = forward / stepDt;
          if (stepSpeed > peakSpeedX) peakSpeedX = stepSpeed;
        } else {
          const rev = -forward;
          if (rev > maxReverseStep) maxReverseStep = rev;
        }
      }
    }

    const sampleCount = endIdx - i + 1;
    const avgScale = scaleSum / sampleCount;
    const minDx = clamp(avgScale * 1.12, 0.145, 0.25);
    const minSpeedX = clamp(avgScale * 6.0, 0.92, 1.48);
    const speedX = absDx / (dtMs / 1000);

    if (absDx < minDx || speedX < minSpeedX) continue;
    if (peakSpeedX < minSpeedX * 1.15) continue;
    if (pathX < 1e-4) continue;

    const straightness = absDx / pathX;
    const directionalPurity = alignedX / pathX;
    if (straightness < 0.82 || directionalPurity < 0.86) continue;
    if (maxReverseStep > absDx * 0.14) continue;
    if (pathX < pathY * 1.65) continue;

    return {
      direction: dir,
      speed: clamp(speedX / 1.45, 0.85, 1.85),
      dx,
      speedX,
      peakSpeedX,
    };
  }

  return null;
}

export class HandTracker {
  constructor({ videoEl, canvasEl, onUpdate, onDelegate }) {
    this.videoEl = videoEl;
    this.canvasEl = canvasEl;
    this.ctx = canvasEl.getContext('2d');
    this.onUpdate = onUpdate;
    this.onDelegate = onDelegate;

    this.handLandmarker = null;
    this.activeDelegate = null;
    this.stream = null;
    this.running = false;
    this.rafId = 0;
    this.lastVideoTime = -1;
    this.lastTimestampMs = 0;

    this._resetTrackingState();
  }

  _resetTrackingState() {
    this.smoothedOpenness = 0;
    this.lastPalm = { x: 0.5, y: 0.5, roll: 0 };
    this.lastDetectedAt = 0;
    this.hasEverDetected = false;
    this.lastHands = [];
    this.lastFrameSummary = null;

    // ☝️ 食指魔法棒状态
    this.wandCandidateSince = 0;
    this.wandActive = false;
    this.wandLostSince = 0;
    this.smoothedWandPos = { x: 0.5, y: 0.5 };

    // ✌️ 双指上下左右 360° 自由控转状态
    this.twoFingerCandidateSince = 0;
    this.twoFingerActive = false;
    this.twoFingerLostSince = 0;
    this.smoothedTwoFingerPos = null;

    // 👌 OK 捏合礼花蓄力与冷却
    this.pinchHoldSince = 0;
    this.pinchTriggeredThisHold = false;
    this.lastFireworkAt = 0;

    // 👍 竖大拇指切换主题蓄力与冷却
    this.thumbsUpHoldSince = 0;
    this.thumbsUpTriggeredThisHold = false;
    this.lastThemeToggleAt = 0;

    // 👋 快速横向挥手追踪队列（含防回弹与进出画面宽限期）
    this.palmHistory = [];
    this.lastSwipeAt = 0;
    this.lastSwipeDir = 0;
    this.swipeBlockUntil = 0;
    // 🙌 双手全息缩放与双掌盛典爆发
    this.twoHandActive = false;
    this.smoothedTwoHandZoom = 1.0;
    this.grandBurstHoldSince = 0;
    this.grandBurstTriggeredThisHold = false;
    this.lastGrandBurstAt = 0;
  }

  _resetSingleHandStates() {
    this.wandCandidateSince = 0;
    this.wandActive = false;
    this.wandLostSince = 0;

    this.twoFingerCandidateSince = 0;
    this.twoFingerActive = false;
    this.twoFingerLostSince = 0;
    this.smoothedTwoFingerPos = null;

    this.pinchHoldSince = 0;
    this.pinchTriggeredThisHold = false;

    this.thumbsUpHoldSince = 0;
    this.thumbsUpTriggeredThisHold = false;

    this.palmHistory = [];
  }

  async _ensureModelLoaded() {
    if (this.handLandmarker) return;
    const { FilesetResolver, HandLandmarker } = await import('../vendor/mediapipe/vision_bundle.js');
    const vision = await FilesetResolver.forVisionTasks(WASM_ROOT);
    const commonOptions = {
      runningMode: 'VIDEO',
      numHands: 2,
      minHandDetectionConfidence: 0.55,
      minHandPresenceConfidence: 0.5,
      minTrackingConfidence: 0.5,
    };

    try {
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        ...commonOptions,
        baseOptions: {
          modelAssetPath: MODEL_PATH,
          delegate: 'GPU',
        },
      });
      this.activeDelegate = 'GPU';
    } catch (gpuErr) {
      console.warn('[HandTracker] GPU delegate 初始化失败，自动降级为 CPU delegate：', gpuErr);
      this.handLandmarker = await HandLandmarker.createFromOptions(vision, {
        ...commonOptions,
        baseOptions: {
          modelAssetPath: MODEL_PATH,
          delegate: 'CPU',
        },
      });
      this.activeDelegate = 'CPU';
    }

    this.onDelegate?.(this.activeDelegate);
  }

  async start() {
    if (this.running) return;

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      const err = new Error('当前浏览器不支持摄像头接口，或未通过 localhost / HTTPS 访问。');
      err.code = 'UNSUPPORTED_MEDIA';
      throw err;
    }

    // 并行申请摄像头与加载模型，任一失败都干净释放已获取的媒体流
    const [streamResult, modelResult] = await Promise.allSettled([
      navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: 'user',
        },
        audio: false,
      }),
      this._ensureModelLoaded(),
    ]);

    if (streamResult.status === 'rejected') {
      throw streamResult.reason;
    }

    const stream = streamResult.value;
    if (modelResult.status === 'rejected') {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      throw modelResult.reason;
    }

    try {
      this.stream = stream;
      this.videoEl.srcObject = stream;
      await this.videoEl.play();
    } catch (err) {
      for (const track of stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
      throw err;
    }

    this.running = true;
    this.lastVideoTime = -1;
    this._resetTrackingState();
    this._syncCanvasResolution();
    this._loop();
  }

  stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }

    if (this.stream) {
      for (const track of this.stream.getTracks()) {
        track.stop();
      }
      this.stream = null;
    }

    if (this.videoEl) {
      this.videoEl.pause();
      this.videoEl.srcObject = null;
    }

    this._resetTrackingState();
    this._clearOverlay();
  }

  _syncCanvasResolution() {
    const rect = this.canvasEl.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const targetW = Math.max(Math.round(rect.width * dpr), 240);
    const targetH = Math.max(Math.round(rect.height * dpr), 180);
    if (this.canvasEl.width !== targetW || this.canvasEl.height !== targetH) {
      this.canvasEl.width = targetW;
      this.canvasEl.height = targetH;
    }
  }

  _clearOverlay() {
    if (!this.ctx) return;
    this.ctx.clearRect(0, 0, this.canvasEl.width, this.canvasEl.height);
  }

  _drawOverlay(hands, frameInfo, now, faded = false) {
    this._syncCanvasResolution();
    const ctx = this.ctx;
    const w = this.canvasEl.width;
    const h = this.canvasEl.height;
    ctx.clearRect(0, 0, w, h);

    if (!hands || hands.length === 0) return;

    // 计算 object-fit: cover 下的镜像坐标映射
    const vw = this.videoEl.videoWidth || w;
    const vh = this.videoEl.videoHeight || h;
    const videoAspect = vw / vh;
    const canvasAspect = w / h;
    let drawW = w;
    let drawH = h;
    let offsetX = 0;
    let offsetY = 0;
    if (videoAspect > canvasAspect) {
      drawH = h;
      drawW = h * videoAspect;
      offsetX = (w - drawW) * 0.5;
    } else {
      drawW = w;
      drawH = w / videoAspect;
      offsetY = (h - drawH) * 0.5;
    }

    const projectX = (nx) => offsetX + (1 - nx) * drawW;
    const projectY = (ny) => offsetY + ny * drawH;
    const projectMirroredX = (mx) => offsetX + mx * drawW;

    const alphaScale = faded ? 0.34 : 1.0;
    const timeSec = now * 0.001;

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. 双手入镜时，在两手掌心之间绘制柔和发光的金色魔法能量连线与中心缩放脉冲圈
    if (hands.length >= 2) {
      const p1x = projectMirroredX(hands[0].palm.x);
      const p1y = projectY(hands[0].palm.y);
      const p2x = projectMirroredX(hands[1].palm.x);
      const p2y = projectY(hands[1].palm.y);
      const midX = (p1x + p2x) * 0.5;
      const midY = (p1y + p2y) * 0.5;

      const beamGrad = ctx.createLinearGradient(p1x, p1y, p2x, p2y);
      beamGrad.addColorStop(0, `rgba(255, 224, 146, ${0.78 * alphaScale})`);
      beamGrad.addColorStop(0.5, `rgba(255, 250, 228, ${0.96 * alphaScale})`);
      beamGrad.addColorStop(1, `rgba(255, 224, 146, ${0.78 * alphaScale})`);

      ctx.save();
      ctx.shadowColor = `rgba(255, 214, 120, ${0.85 * alphaScale})`;
      ctx.shadowBlur = 16;
      ctx.strokeStyle = beamGrad;
      ctx.lineWidth = Math.max(2.2, w * 0.007);
      ctx.beginPath();
      ctx.moveTo(p1x, p1y);
      ctx.lineTo(p2x, p2y);
      ctx.stroke();

      // 能量连线中点缩放脉冲圈
      const pulse = 1 + Math.sin(timeSec * 6.0) * 0.14;
      const ringR = Math.max(12, w * 0.036) * pulse;
      ctx.beginPath();
      ctx.arc(midX, midY, ringR, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(255, 240, 196, ${0.82 * alphaScale})`;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.beginPath();
      ctx.arc(midX, midY, ringR * 0.56, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(255, 232, 168, ${0.22 * alphaScale})`;
      ctx.fill();

      // 缩放倍率精致微标
      const zoomLabel = `${(frameInfo.twoHandZoom || 1).toFixed(2)}×`;
      ctx.font = `600 ${Math.max(10, Math.round(w * 0.028))}px Consolas, monospace`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = `rgba(255, 248, 226, ${0.95 * alphaScale})`;
      ctx.fillText(zoomLabel, midX, midY - ringR - 10);

      // 双掌大张盛典爆发蓄力金环
      if (frameInfo.chargeType === 'grand_burst' && frameInfo.chargeProgress > 0.04) {
        this._drawChargeRing(ctx, midX, midY, ringR + 7, frameInfo.chargeProgress, alphaScale);
      }
      ctx.restore();
    }

    // 2. 逐手绘制 21 点圣诞高定丝金骨骼
    for (let hIdx = 0; hIdx < hands.length; hIdx++) {
      const hand = hands[hIdx];
      const landmarks = hand.landmarks2D;
      const strokeColor = opennessToColor(hand.openness, 0.94 * alphaScale);
      const glowColor = opennessToColor(hand.openness, 0.62 * alphaScale);
      const tipSparkColor = `rgba(255, 248, 224, ${0.96 * alphaScale})`;

      ctx.shadowColor = glowColor;
      ctx.shadowBlur = 12;
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = Math.max(2, w * 0.0072);

      ctx.beginPath();
      for (const [startIdx, endIdx] of HAND_CONNECTIONS) {
        const a = landmarks[startIdx];
        const b = landmarks[endIdx];
        ctx.moveTo(projectX(a.x), projectY(a.y));
        ctx.lineTo(projectX(b.x), projectY(b.y));
      }
      ctx.stroke();

      // 21 个关键点（指尖四角星芒发光）
      ctx.shadowBlur = 10;
      for (let i = 0; i < landmarks.length; i++) {
        const lm = landmarks[i];
        const px = projectX(lm.x);
        const py = projectY(lm.y);
        const isTip = FINGERTIP_INDICES.has(i);
        const radius = isTip ? Math.max(4.0, w * 0.0125) : Math.max(2.4, w * 0.008);

        if (isTip) {
          ctx.beginPath();
          ctx.arc(px, py, radius + 3.0, 0, Math.PI * 2);
          ctx.strokeStyle = strokeColor;
          ctx.lineWidth = 1.2;
          ctx.stroke();

          drawStarPolygon(ctx, px, py, 4, radius * 1.9, radius * 0.5, 0, tipSparkColor);
        } else {
          ctx.beginPath();
          ctx.arc(px, py, radius, 0, Math.PI * 2);
          ctx.fillStyle = strokeColor;
          ctx.fill();
        }
      }

      // 掌心星盘准星
      const palmX = projectMirroredX(hand.palm.x);
      const palmY = projectY(hand.palm.y);
      ctx.shadowBlur = 6;
      ctx.shadowColor = glowColor;
      ctx.strokeStyle = `rgba(255, 236, 184, ${0.76 * alphaScale})`;
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.arc(palmX, palmY, 7.2, 0, Math.PI * 2);
      ctx.moveTo(palmX - 11.5, palmY);
      ctx.lineTo(palmX - 4.2, palmY);
      ctx.moveTo(palmX + 4.2, palmY);
      ctx.lineTo(palmX + 11.5, palmY);
      ctx.moveTo(palmX, palmY - 11.5);
      ctx.lineTo(palmX, palmY - 4.2);
      ctx.moveTo(palmX, palmY + 4.2);
      ctx.lineTo(palmX, palmY + 11.5);
      ctx.stroke();

      // 单手蓄力进度金环（OK 捏合礼花 / 👍 竖大拇指切主题）
      if (hands.length === 1 && hIdx === 0 && frameInfo.chargeProgress > 0.04 && frameInfo.chargeType !== 'grand_burst') {
        const ringRadius = Math.max(18, w * 0.048);
        this._drawChargeRing(ctx, palmX, palmY, ringRadius, frameInfo.chargeProgress, alphaScale);
      }

      // ☝️ 食指魔法棒模式：食指尖(8)绘制耀眼金色八角星芒光环
      if (hands.length === 1 && hIdx === 0 && frameInfo.wandActive) {
        const tx = projectX(landmarks[8].x);
        const ty = projectY(landmarks[8].y);
        const haloR = Math.max(13, w * 0.036);
        ctx.save();
        ctx.shadowColor = `rgba(255, 218, 120, ${0.95 * alphaScale})`;
        ctx.shadowBlur = 18;
        ctx.strokeStyle = `rgba(255, 236, 166, ${0.92 * alphaScale})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(tx, ty, haloR, 0, Math.PI * 2);
        ctx.stroke();

        drawStarPolygon(
          ctx,
          tx,
          ty,
          8,
          haloR * 1.15,
          haloR * 0.36,
          timeSec * 1.8,
          `rgba(255, 250, 224, ${0.96 * alphaScale})`
        );
        ctx.restore();
      }

      // ✌️ 双指上下左右控转模式：食指尖(8)与中指尖(12)双星高亮 + 中点四向流光方向提示
      if (hands.length === 1 && hIdx === 0 && frameInfo.twoFingerActive) {
        const x1 = projectX(landmarks[8].x);
        const y1 = projectY(landmarks[8].y);
        const x2 = projectX(landmarks[12].x);
        const y2 = projectY(landmarks[12].y);
        const mx = (x1 + x2) * 0.5;
        const my = (y1 + y2) * 0.5;
        const starR = Math.max(9.5, w * 0.026);

        ctx.save();
        ctx.shadowColor = `rgba(255, 220, 128, ${0.92 * alphaScale})`;
        ctx.shadowBlur = 15;

        // 双指流光连桥
        ctx.strokeStyle = `rgba(255, 238, 178, ${0.86 * alphaScale})`;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        // 双指尖高亮星芒
        drawStarPolygon(ctx, x1, y1, 4, starR, starR * 0.34, timeSec * 1.2, `rgba(255, 248, 220, ${0.98 * alphaScale})`);
        drawStarPolygon(ctx, x2, y2, 4, starR, starR * 0.34, -timeSec * 1.2, `rgba(255, 248, 220, ${0.98 * alphaScale})`);

        // 中点轻柔四向转动光环与方向微箭（↑ ↓ ← →）
        const orbitR = Math.max(15, w * 0.044);
        ctx.strokeStyle = `rgba(255, 234, 174, ${0.72 * alphaScale})`;
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.arc(mx, my, orbitR, 0, Math.PI * 2);
        ctx.stroke();

        const arrowOffset = orbitR + 5;
        const arrowLen = 4.2;
        const dirs = [
          [0, -1],
          [0, 1],
          [-1, 0],
          [1, 0],
        ];
        ctx.beginPath();
        for (const [dx, dy] of dirs) {
          const ax = mx + dx * arrowOffset;
          const ay = my + dy * arrowOffset;
          const px = -dy;
          const py = dx;
          ctx.moveTo(ax - dx * arrowLen + px * 3, ay - dy * arrowLen + py * 3);
          ctx.lineTo(ax, ay);
          ctx.lineTo(ax - dx * arrowLen - px * 3, ay - dy * arrowLen - py * 3);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    ctx.restore();
  }

  _drawChargeRing(ctx, cx, cy, radius, progress, alphaScale) {
    ctx.save();
    ctx.shadowColor = `rgba(255, 222, 130, ${0.9 * alphaScale})`;
    ctx.shadowBlur = 12;

    // 淡金底轨
    ctx.beginPath();
    ctx.arc(cx, cy, radius, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255, 232, 176, ${0.24 * alphaScale})`;
    ctx.lineWidth = 2.4;
    ctx.stroke();

    // 亮金蓄力弧
    const startAngle = -Math.PI / 2;
    const endAngle = startAngle + Math.PI * 2 * clamp(progress, 0, 1);
    ctx.beginPath();
    ctx.arc(cx, cy, radius, startAngle, endAngle);
    ctx.strokeStyle = `rgba(255, 244, 200, ${0.98 * alphaScale})`;
    ctx.lineWidth = 3.0;
    ctx.stroke();
    ctx.restore();
  }

  _loop = () => {
    if (!this.running) return;
    this.rafId = requestAnimationFrame(this._loop);

    const video = this.videoEl;
    if (!this.handLandmarker || video.readyState < 2 || video.videoWidth === 0) {
      return;
    }

    // 仅在新视频帧到达时推理，避免重复计算同一帧
    if (video.currentTime === this.lastVideoTime) {
      return;
    }
    this.lastVideoTime = video.currentTime;

    const now = performance.now();
    const ts = Math.max(Math.round(now), this.lastTimestampMs + 1);
    this.lastTimestampMs = ts;

    let result;
    try {
      result = this.handLandmarker.detectForVideo(video, ts);
    } catch (err) {
      console.warn('[HandTracker] 单帧检测异常：', err);
      return;
    }

    const rawLandmarksList = result?.landmarks || [];
    const rawWorldList = result?.worldLandmarks || [];
    const aspect = video.videoWidth / Math.max(video.videoHeight, 1);

    const hands = [];
    for (let i = 0; i < rawLandmarksList.length && hands.length < 2; i++) {
      const lm2D = rawLandmarksList[i];
      if (lm2D && lm2D.length === 21) {
        hands.push(analyzeHand(lm2D, rawWorldList[i], aspect));
      }
    }

    if (hands.length === 0) {
      const elapsedLost = now - this.lastDetectedAt;
      if (this.hasEverDetected && elapsedLost < LOSS_DEBOUNCE_MS && this.lastHands.length > 0) {
        this.smoothedTwoFingerPos = null;
        const holdInfo = {
          state: 'holding',
          handCount: this.lastHands.length,
          gesture: this.lastFrameSummary?.gesture || 'open_close',
          openness: this.smoothedOpenness,
          palm: this.lastPalm,
          wandActive: false,
          wandPos: null,
          twoFingerActive: false,
          twoFingerDelta: null,
          twoHandActive: this.twoHandActive,
          twoHandZoom: this.smoothedTwoHandZoom,
          chargeType: null,
          chargeProgress: 0,
          events: [],
        };
        this._drawOverlay(this.lastHands, holdInfo, now, true);
        this.onUpdate?.(holdInfo);
      } else {
        this._resetSingleHandStates();
        this.twoHandActive = false;
        this.grandBurstHoldSince = 0;
        this.grandBurstTriggeredThisHold = false;
        this._clearOverlay();
        this.onUpdate?.({
          state: 'lost',
          handCount: 0,
          gesture: 'idle',
          openness: this.smoothedOpenness,
          palm: null,
          wandActive: false,
          wandPos: null,
          twoFingerActive: false,
          twoFingerDelta: null,
          twoHandActive: false,
          twoHandZoom: 1.0,
          chargeType: null,
          chargeProgress: 0,
          events: [],
        });
      }
      return;
    }

    // 统一按镜像 X 从左到右排序，确保双手渲染与缩放计算稳定不跳变
    if (hands.length === 2 && hands[0].palm.x > hands[1].palm.x) {
      const tmp = hands[0];
      hands[0] = hands[1];
      hands[1] = tmp;
    }

    const wasLostLong = !this.hasEverDetected || now - this.lastDetectedAt > LOSS_DEBOUNCE_MS;
    const events = [];
    let gesture = 'open_close';
    let chargeType = null;
    let chargeProgress = 0;
    let twoFingerDelta = null;

    if (hands.length >= 2) {
      // ================== 🙌 双手魔法模式 ==================
      this._resetSingleHandStates();
      this.swipeBlockUntil = Math.max(this.swipeBlockUntil, now + SWIPE_ENTRY_GRACE_MS);
      gesture = 'two_hand';
      this.twoHandActive = true;
      const h1 = hands[0];
      const h2 = hands[1];

      // 双手掌心屏幕距离 -> 平滑全息缩放倍率 (0.62 ~ 1.55)
      const palmDist = Math.hypot(h1.palm.x - h2.palm.x, h1.palm.y - h2.palm.y);
      const rawZoom = clamp(lerp(0.62, 1.55, clamp((palmDist - 0.14) / (0.76 - 0.14), 0, 1)), 0.62, 1.55);
      this.smoothedTwoHandZoom = wasLostLong
        ? rawZoom
        : lerp(this.smoothedTwoHandZoom, rawZoom, 0.24);

      // 双手平均开合度同步控制礼盒启封
      const avgOpen = (h1.openness + h2.openness) * 0.5;
      this.smoothedOpenness = wasLostLong ? avgOpen : lerp(this.smoothedOpenness, avgOpen, 0.34);

      // 双手中点柔和带动视角旋转
      this.lastPalm = {
        x: (h1.palm.x + h2.palm.x) * 0.5,
        y: (h1.palm.y + h2.palm.y) * 0.5,
        roll: clamp((h1.palm.roll + h2.palm.roll) * 0.5, -0.8, 0.8),
      };

      // 双掌同时大张 (> 0.80 持续 >= 380ms) -> 触发圣诞盛典爆发
      if (h1.openness > 0.80 && h2.openness > 0.80) {
        if (!this.grandBurstHoldSince) {
          this.grandBurstHoldSince = now;
          this.grandBurstTriggeredThisHold = false;
        }
        const heldMs = now - this.grandBurstHoldSince;
        const cooldownReady = now - this.lastGrandBurstAt >= GRAND_BURST_COOLDOWN_MS;
        if (cooldownReady && !this.grandBurstTriggeredThisHold) {
          chargeType = 'grand_burst';
          chargeProgress = clamp(heldMs / GRAND_BURST_HOLD_MS, 0, 1);
          if (heldMs >= GRAND_BURST_HOLD_MS) {
            events.push({ type: 'grand_burst' });
            this.lastGrandBurstAt = now;
            this.grandBurstTriggeredThisHold = true;
            chargeProgress = 1;
          }
        }
      } else {
        this.grandBurstHoldSince = 0;
        this.grandBurstTriggeredThisHold = false;
      }
    } else {
      // ================== 单手 6 大魔法手势状态机 ==================
      this.twoHandActive = false;
      this.grandBurstHoldSince = 0;
      this.grandBurstTriggeredThisHold = false;

      const hand = hands[0];
      this.lastPalm = hand.palm;

      let lockOpenness = false;

      // 1) 👌 OK 捏合放礼花（拇指+食指捏合且其余三指自然伸展）
      if (hand.isOkPinchPose) {
        lockOpenness = true;
        gesture = 'pinch_firework';
        if (!this.pinchHoldSince) {
          this.pinchHoldSince = now;
          this.pinchTriggeredThisHold = false;
        }
        const heldMs = now - this.pinchHoldSince;
        const cooldownReady = now - this.lastFireworkAt >= PINCH_COOLDOWN_MS;
        if (cooldownReady && !this.pinchTriggeredThisHold) {
          chargeType = 'pinch_firework';
          chargeProgress = clamp(heldMs / PINCH_HOLD_MS, 0, 1);
          if (heldMs >= PINCH_HOLD_MS) {
            events.push({
              type: 'firework',
              origin: { x: hand.indexTip.x, y: hand.indexTip.y },
            });
            this.lastFireworkAt = now;
            this.pinchTriggeredThisHold = true;
            chargeProgress = 1;
          }
        }
      } else {
        this.pinchHoldSince = 0;
        this.pinchTriggeredThisHold = false;
      }

      // 2) 👍 竖大拇指切换红金 / 极光主题（四指紧握 + 拇指明显朝上伸直）
      if (!hand.isOkPinchPose && hand.isThumbsUpPose) {
        lockOpenness = true;
        gesture = 'thumbs_up_theme';
        if (!this.thumbsUpHoldSince) {
          this.thumbsUpHoldSince = now;
          this.thumbsUpTriggeredThisHold = false;
        }
        const heldMs = now - this.thumbsUpHoldSince;
        const cooldownReady = now - this.lastThemeToggleAt >= THUMBS_UP_COOLDOWN_MS;
        if (cooldownReady && !this.thumbsUpTriggeredThisHold) {
          chargeType = 'thumbs_up_theme';
          chargeProgress = clamp(heldMs / THUMBS_UP_HOLD_MS, 0, 1);
          if (heldMs >= THUMBS_UP_HOLD_MS) {
            events.push({ type: 'toggle_theme' });
            this.lastThemeToggleAt = now;
            this.thumbsUpTriggeredThisHold = true;
            chargeProgress = 1;
          }
        }
      } else {
        this.thumbsUpHoldSince = 0;
        this.thumbsUpTriggeredThisHold = false;
      }

      // 3) ✌️ 双指上下左右 360° 自由控转（食指+中指伸直，无名指+小指弯曲）
      const twoFingerBlocked = hand.isOkPinchPose || hand.isThumbsUpPose;
      if (!twoFingerBlocked && hand.isTwoFingerPose) {
        lockOpenness = true;
        this.twoFingerLostSince = 0;
        if (!this.twoFingerCandidateSince) {
          this.twoFingerCandidateSince = now;
        }
        if (this.twoFingerActive || now - this.twoFingerCandidateSince >= TWO_FINGER_CONFIRM_MS) {
          if (!this.twoFingerActive || !this.smoothedTwoFingerPos) {
            this.twoFingerActive = true;
            this.smoothedTwoFingerPos = { ...hand.twoFingerMid };
            twoFingerDelta = { x: 0, y: 0 };
          } else {
            const prevX = this.smoothedTwoFingerPos.x;
            const prevY = this.smoothedTwoFingerPos.y;
            const nextX = lerp(prevX, hand.twoFingerMid.x, 0.58);
            const nextY = lerp(prevY, hand.twoFingerMid.y, 0.58);
            this.smoothedTwoFingerPos = { x: nextX, y: nextY };
            const rawDx = nextX - prevX;
            const rawDy = nextY - prevY;
            twoFingerDelta = {
              x: Math.abs(rawDx) > 0.0012 ? rawDx : 0,
              y: Math.abs(rawDy) > 0.0012 ? rawDy : 0,
            };
          }
          gesture = 'two_finger_rotate';
        }
      } else if (twoFingerBlocked) {
        this.twoFingerCandidateSince = 0;
        this.twoFingerActive = false;
        this.twoFingerLostSince = 0;
        this.smoothedTwoFingerPos = null;
      } else {
        this.twoFingerCandidateSince = 0;
        if (this.twoFingerActive) {
          if (!this.twoFingerLostSince) this.twoFingerLostSince = now;
          if (now - this.twoFingerLostSince < TWO_FINGER_RELEASE_MS) {
            lockOpenness = true;
            gesture = 'two_finger_rotate';
            twoFingerDelta = { x: 0, y: 0 };
          } else {
            this.twoFingerActive = false;
            this.twoFingerLostSince = 0;
            this.smoothedTwoFingerPos = null;
          }
        }
      }

      // 4) ☝️ 食指魔法棒（仅食指自然伸直，中/无名/小指自然弯曲且未捏合；绘画中支持防断笔滞回）
      const wandBlocked = twoFingerBlocked || hand.isTwoFingerPose || this.twoFingerActive;
      const wandMatched = this.wandActive ? (hand.isWandPose || hand.isWandHoldPose) : hand.isWandPose;
      if (!wandBlocked && wandMatched) {
        lockOpenness = true;
        this.wandLostSince = 0;
        if (!this.wandCandidateSince) {
          this.wandCandidateSince = now;
        }
        if (this.wandActive || now - this.wandCandidateSince >= WAND_CONFIRM_MS) {
          if (!this.wandActive || !this.smoothedWandPos) {
            this.wandActive = true;
            this.smoothedWandPos = { ...hand.indexTip };
          } else {
            this.smoothedWandPos = {
              x: lerp(this.smoothedWandPos.x, hand.indexTip.x, 0.52),
              y: lerp(this.smoothedWandPos.y, hand.indexTip.y, 0.52),
            };
          }
          gesture = 'wand';
        }
      } else if (wandBlocked) {
        this.wandCandidateSince = 0;
        this.wandActive = false;
        this.wandLostSince = 0;
      } else {
        this.wandCandidateSince = 0;
        if (this.wandActive) {
          if (!this.wandLostSince) this.wandLostSince = now;
          if (now - this.wandLostSince < WAND_RELEASE_MS) {
            lockOpenness = true;
            gesture = 'wand';
          } else {
            this.wandActive = false;
            this.wandLostSince = 0;
          }
        }
      }

      // 5) 👋 左右快速挥手（子窗口精准轨迹 + 掌幅自适应 + 单向单调性 + 防回弹与手势切换宽限）
      if (wasLostLong) {
        this.swipeBlockUntil = Math.max(this.swipeBlockUntil, now + SWIPE_ENTRY_GRACE_MS);
        this.palmHistory = [];
      }

      if (lockOpenness) {
        this.swipeBlockUntil = Math.max(this.swipeBlockUntil, now + SWIPE_ENTRY_GRACE_MS);
        this.palmHistory = [];
      } else if (hand.isWaveHandPose && now >= this.swipeBlockUntil) {
        const prevSample = this.palmHistory.length > 0
          ? this.palmHistory[this.palmHistory.length - 1]
          : null;
        // 过滤单帧追踪跳变/换手瞬移（<60ms 内水平跳变 > 28% 屏宽直接重置轨迹）
        if (
          prevSample &&
          now - prevSample.t < 60 &&
          Math.abs(hand.palm.x - prevSample.x) > SWIPE_TELEPORT_DX
        ) {
          this.palmHistory = [];
        }

        this.palmHistory.push({
          t: now,
          x: hand.palm.x,
          y: hand.palm.y,
          palmScale2D: hand.palmScale2D,
        });
        while (this.palmHistory.length > 0 && now - this.palmHistory[0].t > SWIPE_WINDOW_MS) {
          this.palmHistory.shift();
        }

        const swipeMatch = evaluateSwipeTrajectory(this.palmHistory);
        if (swipeMatch) {
          const isReboundDir = this.lastSwipeDir !== 0 && swipeMatch.direction === -this.lastSwipeDir;
          const requiredCooldown = isReboundDir ? SWIPE_REBOUND_COOLDOWN_MS : SWIPE_COOLDOWN_MS;
          if (now - this.lastSwipeAt >= requiredCooldown) {
            events.push({
              type: 'swipe',
              direction: swipeMatch.direction,
              speed: swipeMatch.speed,
            });
            this.lastSwipeAt = now;
            this.lastSwipeDir = swipeMatch.direction;
            this.palmHistory = [];
          }
        }
      } else {
        this.palmHistory = [];
      }
      // 6) ✊ / 🖐️ 默认连续开合（特殊手势期间严格锁定当前开合度，杜绝半开半合抖动）
      if (!lockOpenness) {
        if (wasLostLong) {
          this.smoothedOpenness = hand.openness;
        } else {
          this.smoothedOpenness = lerp(this.smoothedOpenness, hand.openness, 0.38);
        }
      }
    }

    this.lastDetectedAt = now;
    this.hasEverDetected = true;
    this.lastHands = hands;

    const frameInfo = {
      state: 'detected',
      handCount: hands.length,
      gesture,
      openness: this.smoothedOpenness,
      palm: this.lastPalm,
      wandActive: this.wandActive,
      wandPos: this.wandActive ? { ...this.smoothedWandPos } : null,
      twoFingerActive: this.twoFingerActive,
      twoFingerDelta,
      twoHandActive: this.twoHandActive,
      twoHandZoom: this.smoothedTwoHandZoom,
      chargeType,
      chargeProgress,
      events,
    };

    this.lastFrameSummary = frameInfo;
    this._drawOverlay(hands, frameInfo, now, false);
    this.onUpdate?.(frameInfo);
  };
}
