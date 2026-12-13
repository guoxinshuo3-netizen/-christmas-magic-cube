import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  createVelvetDamaskTextures,
  createFaceEmblemTextures,
  createInnerSilkTextures,
  createRibbonTextures,
  createFramedPhotoTexture,
} from './christmas-textures.js';
import { ChristmasDiorama } from './christmas-diorama.js';
import { ChristmasAtmosphere, createChristmasStudioEnv } from './christmas-atmosphere.js';
import { ChristmasFireworkSystem, MagicWandSystem } from './christmas-magic-fx.js';
const FACE_SPECS = [
  { id: 'front', axis: '+Z', normal: [0, 0, 1], rotation: [0, 0, 0], phase: 0.0, speedMul: 1.04, distMul: 1.0, role: 'side' },
  { id: 'back', axis: '-Z', normal: [0, 0, -1], rotation: [0, Math.PI, 0], phase: 1.15, speedMul: 0.96, distMul: 1.0, role: 'side' },
  { id: 'right', axis: '+X', normal: [1, 0, 0], rotation: [0, Math.PI / 2, 0], phase: 2.2, speedMul: 1.0, distMul: 1.0, role: 'side' },
  { id: 'left', axis: '-X', normal: [-1, 0, 0], rotation: [0, -Math.PI / 2, 0], phase: 3.3, speedMul: 0.98, distMul: 1.0, role: 'side' },
  { id: 'top', axis: '+Y', normal: [0, 1, 0], rotation: [-Math.PI / 2, 0, 0], phase: 4.3, speedMul: 1.18, distMul: 1.24, role: 'top' },
  { id: 'bottom', axis: '-Y', normal: [0, -1, 0], rotation: [Math.PI / 2, 0, 0], phase: 5.4, speedMul: 0.9, distMul: 0.86, role: 'bottom' },
];

const OUTER_Z = 1.0;
const PLATE_THICKNESS = 0.14;
const INNER_Z = OUTER_Z - PLATE_THICKNESS;
const PANEL_SPAN = 1.94;
const MAX_EXPLODE_DISTANCE = 1.56;

function expSmooth(current, target, speed, dt) {
  const factor = 1 - Math.exp(-speed * dt);
  return current + (target - current) * factor;
}

/**
 * 构建 45° 精密斜切六面礼盒金属底壳几何体（合拢时零穿插、零 Z-fighting）
 */
function createMiteredFaceGeometry(outerHalf = 0.996, outerZ = OUTER_Z, thickness = PLATE_THICKNESS) {
  const innerZ = outerZ - thickness;
  const innerHalf = outerHalf - thickness;

  const positions = [
    -outerHalf, -outerHalf, outerZ,
     outerHalf, -outerHalf, outerZ,
     outerHalf,  outerHalf, outerZ,
    -outerHalf,  outerHalf, outerZ,
    -innerHalf, -innerHalf, innerZ,
     innerHalf, -innerHalf, innerZ,
     innerHalf,  innerHalf, innerZ,
    -innerHalf,  innerHalf, innerZ,
  ];

  const indices = [
    0, 1, 2, 0, 2, 3, // 外面
    4, 7, 6, 4, 6, 5, // 内面
    4, 5, 1, 4, 1, 0, // 下斜切面
    5, 6, 2, 5, 2, 1, // 右斜切面
    6, 7, 3, 6, 3, 2, // 上斜切面
    7, 4, 0, 7, 0, 3, // 左斜切面
  ];

  const indexed = new THREE.BufferGeometry();
  indexed.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  indexed.setIndex(indices);

  const flatGeom = indexed.toNonIndexed();
  indexed.dispose();
  flatGeom.computeVertexNormals();
  return flatGeom;
}

/**
 * 创建将 UV 精准映射到 1024×1024 面板贴图中央圆区域的圆形徽章几何体
 */
function createMappedMedallionDiscGeometry(radius = 0.495, panelSpan = PANEL_SPAN, segments = 64) {
  const geom = new THREE.CircleGeometry(radius, segments);
  const pos = geom.attributes.position;
  const uv = geom.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uv.setXY(i, 0.5 + x / panelSpan, 0.5 + y / panelSpan);
  }
  uv.needsUpdate = true;
  return geom;
}

/**
 * 参数化曲面放样：沿 3D 曲线构建带饱满绸缎厚度与收腰宽度的立体丝带几何体
 * （用于顶面专属 3D 豪华圣诞蝴蝶结与飘逸燕尾缎带尾）
 */
function createSculptedRibbonStrip(curve, {
  segments = 56,
  halfWidthFn = () => 0.11,
  halfThick = 0.011,
  refUp = new THREE.Vector3(0, 0, 1),
  swallowtailEnd = false,
} = {}) {
  const positions = [];
  const uvs = [];
  const indices = [];

  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const normal = new THREE.Vector3();

  // 截面为 6 顶点柔和凸面扁带（上弧面 + 左右斜边 + 底面），立体反光极佳
  const profile = [
    [-1.0, 0.0],
    [-0.62, 1.0],
    [0.62, 1.0],
    [1.0, 0.0],
    [0.62, -0.85],
    [-0.62, -0.85],
  ];
  const ringVerts = profile.length;

  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const pt = curve.getPointAt(t);
    curve.getTangentAt(t, tangent).normalize();

    // 稳定参考系，避免 Frenet 翻转
    side.crossVectors(tangent, refUp);
    if (side.lengthSq() < 1e-4) {
      side.crossVectors(tangent, new THREE.Vector3(1, 0, 0));
    }
    side.normalize();
    normal.crossVectors(side, tangent).normalize();

    const hw = halfWidthFn(t);
    const ht = halfThick * (0.7 + 0.3 * Math.sin(t * Math.PI));

    for (let j = 0; j < ringVerts; j++) {
      const [px, py] = profile[j];
      let localPt = pt.clone()
        .addScaledVector(side, px * hw)
        .addScaledVector(normal, py * ht);

      // 缎带尾部优雅 V 形燕尾缺口
      if (swallowtailEnd && i === segments && Math.abs(px) < 0.7) {
        localPt.addScaledVector(tangent, -hw * 0.85);
      }

      positions.push(localPt.x, localPt.y, localPt.z);
      uvs.push(t * 2.5, (px + 1) * 0.5);
    }
  }

  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < ringVerts; j++) {
      const nextJ = (j + 1) % ringVerts;
      const a = i * ringVerts + j;
      const b = i * ringVerts + nextJ;
      const c = (i + 1) * ringVerts + nextJ;
      const d = (i + 1) * ringVerts + j;
      indices.push(a, b, c, a, c, d);
    }
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geom.setIndex(indices);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 构建顶面（+Y）专属 3D 立体圣诞金色蝴蝶结 + 飘逸燕尾缎带尾
 * 坐标系：面局部空间（XY 为顶面平面，+Z 指向礼盒外侧上方）
 */
function createLuxuryTopBow(ribbonMat, goldTrimMat) {
  const bowGroup = new THREE.Group();
  bowGroup.name = 'luxury-3d-bow';

  // 4 片饱满分层立体丝带环（2 片宽大主翼 + 2 片微扬错角副翼）
  const loopSpecs = [
    { angle: 0.14, reach: 0.54, height: 0.34, width: 0.125, tilt: 0.18 },
    { angle: Math.PI + 0.14, reach: 0.54, height: 0.34, width: 0.125, tilt: 0.18 },
    { angle: Math.PI * 0.5 - 0.22, reach: 0.44, height: 0.38, width: 0.108, tilt: -0.14 },
    { angle: -Math.PI * 0.5 - 0.22, reach: 0.44, height: 0.38, width: 0.108, tilt: -0.14 },
  ];

  for (const spec of loopSpecs) {
    const loopHolder = new THREE.Group();
    loopHolder.rotation.z = spec.angle;

    // 饱满丝带环曲线（中心收紧 -> 优雅拱起 -> 外弧饱满下坠 -> 回到中心结下）
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.02, 0, 0.04),
      new THREE.Vector3(spec.reach * 0.36, spec.tilt * 0.28, spec.height * 0.94),
      new THREE.Vector3(spec.reach * 0.86, spec.tilt * 0.42, spec.height * 0.98),
      new THREE.Vector3(spec.reach, spec.tilt * 0.12, spec.height * 0.48),
      new THREE.Vector3(spec.reach * 0.72, -spec.tilt * 0.22, 0.06),
      new THREE.Vector3(0.02, 0, 0.03),
    ]);

    const geom = createSculptedRibbonStrip(curve, {
      segments: 52,
      halfWidthFn: (t) => {
        const pinch = Math.sin(t * Math.PI);
        return spec.width * (0.34 + 0.66 * Math.pow(pinch, 0.55));
      },
      halfThick: 0.011,
      refUp: new THREE.Vector3(0, 1, 0),
    });

    const mesh = new THREE.Mesh(geom, ribbonMat);
    loopHolder.add(mesh);
    bowGroup.add(loopHolder);
  }

  // 2 条飘逸 S 形燕尾缎带尾（自然垂落在顶面斜角方向）
  const tailSpecs = [
    { angle: -Math.PI * 0.27, mirror: 1 },
    { angle: Math.PI * 0.73, mirror: -1 },
  ];
  for (const ts of tailSpecs) {
    const tailHolder = new THREE.Group();
    tailHolder.rotation.z = ts.angle;

    const tailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.03, 0, 0.05),
      new THREE.Vector3(0.24, 0.07 * ts.mirror, 0.14),
      new THREE.Vector3(0.49, -0.05 * ts.mirror, 0.06),
      new THREE.Vector3(0.72, 0.05 * ts.mirror, 0.028),
      new THREE.Vector3(0.86, 0.01 * ts.mirror, 0.018),
    ]);

    const tailGeom = createSculptedRibbonStrip(tailCurve, {
      segments: 40,
      halfWidthFn: (t) => 0.046 + 0.068 * Math.pow(t, 0.65),
      halfThick: 0.009,
      refUp: new THREE.Vector3(0, 0, 1),
      swallowtailEnd: true,
    });

    tailHolder.add(new THREE.Mesh(tailGeom, ribbonMat));
    bowGroup.add(tailHolder);
  }

  // 中央丰盈丝带裹结（Pinched Ribbon Center Knot）
  const knotGeom = new THREE.SphereGeometry(0.115, 24, 18);
  knotGeom.scale(1.18, 0.92, 0.92);
  const knotMesh = new THREE.Mesh(knotGeom, ribbonMat);
  knotMesh.position.z = 0.105;
  bowGroup.add(knotMesh);

  // 蝴蝶结中央精致鎏金束环
  const collarGeom = new THREE.TorusGeometry(0.118, 0.014, 12, 32);
  const collarMesh = new THREE.Mesh(collarGeom, goldTrimMat);
  collarMesh.position.z = 0.095;
  collarMesh.rotation.y = Math.PI / 2;
  collarMesh.scale.set(0.82, 1.0, 1.15);
  bowGroup.add(collarMesh);

  return bowGroup;
}

/**
 * 为单个面构建真实 3D 立体十字香槟金缎带（含金属斜边滚边）
 * - top 面：完整贯通十字丝带（中心承托 3D 蝴蝶结）
 * - 其他 5 面：4 段独立丝带臂从礼盒外边缘严丝合缝延伸并嵌入中央 3D 金边圆徽章座下方
 */
function buildFaceRibbons(isTopFace, ribbonMat, goldTrimMat) {
  const group = new THREE.Group();
  const ribbonW = 0.21;
  const ribbonH = 0.018;
  const trimW = 0.014;
  const trimH = 0.022;
  const zRibbon = OUTER_Z + ribbonH * 0.5 + 0.003;
  const zTrim = OUTER_Z + trimH * 0.5 + 0.0025;
  const edgeSpan = 0.996;

  const addRibbonBar = (length, centerX, centerY, horizontal) => {
    const bodyGeom = horizontal
      ? new THREE.BoxGeometry(length, ribbonW, ribbonH)
      : new THREE.BoxGeometry(ribbonW, length, ribbonH);
    const body = new THREE.Mesh(bodyGeom, ribbonMat);
    body.position.set(centerX, centerY, zRibbon);
    group.add(body);

    // 两侧精致隆起金属镶边
    const trimOffset = ribbonW * 0.5 + trimW * 0.35;
    for (const dir of [-1, 1]) {
      const trimGeom = horizontal
        ? new THREE.BoxGeometry(length, trimW, trimH)
        : new THREE.BoxGeometry(trimW, length, trimH);
      const trim = new THREE.Mesh(trimGeom, goldTrimMat);
      trim.position.set(
        horizontal ? centerX : centerX + dir * trimOffset,
        horizontal ? centerY + dir * trimOffset : centerY,
        zTrim
      );
      group.add(trim);
    }
  };

  if (isTopFace) {
    // 顶面完整十字贯通（略微错开 Z 避免交叉处 Z-fighting）
    addRibbonBar(edgeSpan * 2, 0, 0, true);
    const vertWrap = new THREE.Group();
    vertWrap.position.z = 0.0012;
    const vBody = new THREE.Mesh(new THREE.BoxGeometry(ribbonW, edgeSpan * 2, ribbonH), ribbonMat);
    vBody.position.z = zRibbon;
    vertWrap.add(vBody);
    const trimOffset = ribbonW * 0.5 + trimW * 0.35;
    for (const dir of [-1, 1]) {
      const vTrim = new THREE.Mesh(new THREE.BoxGeometry(trimW, edgeSpan * 2, trimH), goldTrimMat);
      vTrim.position.set(dir * trimOffset, 0, zTrim);
      vertWrap.add(vTrim);
    }
    group.add(vertWrap);
  } else {
    // 4 段丝带臂从边缘严丝合缝延伸至中央 3D 徽章金环下方（radius 0.49 .. 0.996）
    const innerStart = 0.485;
    const armLen = edgeSpan - innerStart;
    const mid = innerStart + armLen * 0.5;
    addRibbonBar(armLen, mid, 0, true);
    addRibbonBar(armLen, -mid, 0, true);
    addRibbonBar(armLen, 0, mid, false);
    addRibbonBar(armLen, 0, -mid, false);
  }

  return group;
}

export class CubeScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.targetOpenness = 0;
    this.currentOpenness = 0;

    // 主题状态：'crimson' (0) 红金暖夜 | 'aurora' (1) 极光冰雪
    this.themeName = 'crimson';
    this.targetThemeMix = 0;
    this.currentThemeMix = 0;

    // 视角轨道参数（精致展示视角：略微俯视 3/4 展现顶面立体蝴蝶结与正面雪花徽章）
    this.defaultYaw = 0.56;
    this.defaultPitch = 0.34;
    this.baseDesktopDistance = 5.95;
    this.minDistance = 3.6;
    this.defaultDistance = this._computeResponsiveDefaultDistance(window.innerWidth, window.innerHeight);
    this.maxDistance = this._computeMaxDistance(this.defaultDistance);

    this.targetYaw = this.defaultYaw;
    this.currentYaw = this.defaultYaw;
    this.targetPitch = this.defaultPitch;
    this.currentPitch = this.defaultPitch;
    this.targetDistance = this.defaultDistance;
    this.currentDistance = this.defaultDistance;
    this.baseZoomDistance = this.defaultDistance;
    // 手势跟随旋转与双手全息缩放参数
    this.handFollowEnabled = true;
    this.handTrackingActive = false;
    this.targetHandYaw = 0;
    this.currentHandYaw = 0;
    this.targetHandPitch = 0;
    this.currentHandPitch = 0;

    // 双手全息缩放状态
    this.handZoomActive = false;
    this.handZoomScale = 1.0;

    // 挥手暴雪旋风角动量
    this.swipeYawVel = 0;

    // ✌️ 双指上下左右 360° 自由转动（四元数无万向锁 + 丝滑残余惯性 + 保持停稳角度）
    this.twoFingerRotateActive = false;
    this.targetSpinQuat = new THREE.Quaternion();
    this.currentSpinQuat = new THREE.Quaternion();
    this.spinVelX = 0; // 左右旋转角速度（绕屏幕上方轴）
    this.spinVelY = 0; // 上下翻转角速度（绕屏幕右方轴）

    // 食指魔法棒致意微倾与礼花 Bloom 脉动
    this.wandActive = false;
    this.targetWandTiltYaw = 0;
    this.targetWandTiltPitch = 0;
    this.currentWandTiltYaw = 0;
    this.currentWandTiltPitch = 0;
    this.bloomPulse = 0;

    // 临时数学复用对象（零每帧 GC）
    this._camRight = new THREE.Vector3();
    this._camUp = new THREE.Vector3();
    this._camForward = new THREE.Vector3();
    this._localAxisX = new THREE.Vector3();
    this._localAxisY = new THREE.Vector3();
    this._invRootQuat = new THREE.Quaternion();
    this._qStepX = new THREE.Quaternion();
    this._qStepY = new THREE.Quaternion();
    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._fwPlane = new THREE.Plane();
    this._fwAnchor = new THREE.Vector3();
    this._fwHit = new THREE.Vector3();
    this._burstTimers = [];

    // 指针拖拽与双指捏合缩放状态
    this.activePointers = new Map();
    this.isDragging = false;
    this.isPinching = false;
    this.lastPinchDistance = 0;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this.idlePauseUntil = 0;
    this.elapsed = 0;
    this.faces = [];
    this.faceAnchors = [];
    // 主题平滑插值调色板
    this._pal = {
      velvetWarm: new THREE.Color('#7c0d20'),
      velvetIce: new THREE.Color('#0e2f52'),
      sheenWarm: new THREE.Color('#e8405c'),
      sheenIce: new THREE.Color('#4fd1ff'),
      chassisWarm: new THREE.Color('#4a2c14'),
      chassisIce: new THREE.Color('#1d3550'),
      foilWarm: new THREE.Color('#f7d584'),
      foilIce: new THREE.Color('#dcf0ff'),
      foilEmissiveWarm: new THREE.Color('#ffae42'),
      foilEmissiveIce: new THREE.Color('#70e8ff'),
      ribbonWarm: new THREE.Color('#f4cc76'),
      ribbonIce: new THREE.Color('#d2ebff'),
      trimWarm: new THREE.Color('#ffdc8a'),
      trimIce: new THREE.Color('#e4f5ff'),
      innerTintWarm: new THREE.Color('#fff0d4'),
      innerTintIce: new THREE.Color('#c8ecff'),
      innerEmissiveWarm: new THREE.Color('#ffba52'),
      innerEmissiveIce: new THREE.Color('#72e6ff'),
      keyWarm: new THREE.Color('#fff0d4'),
      keyIce: new THREE.Color('#e4f6ff'),
      rimWarm: new THREE.Color('#66d8ff'),
      rimIce: new THREE.Color('#4bf2d0'),
      fillWarm: new THREE.Color('#d83454'),
      fillIce: new THREE.Color('#5a78ff'),
      fogWarm: new THREE.Color('#060914'),
      fogIce: new THREE.Color('#05101d'),
    };

    this._initRendererAndComposer();
    this._initLighting();
    this._initAtmosphere();
    this._initGiftBoxAssembly();
    const initDpr = this._getRenderPixelRatio();
    this.diorama.setPixelRatio(initDpr);
    this.atmosphere.setPixelRatio(initDpr);
    this.fireworks.setPixelRatio(initDpr);
    this.magicWand.setPixelRatio(initDpr);
    this._initInteraction();
    this._applyThemeVisuals(0);
  }

  _isMobileDevice() {
    const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    return coarse || Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 768;
  }

  _getRenderPixelRatio() {
    const maxDpr = this._isMobileDevice() ? 1.5 : 2;
    return Math.min(window.devicePixelRatio || 1, maxDpr);
  }

  _computeResponsiveDefaultDistance(w = window.innerWidth, h = window.innerHeight) {
    const safeW = Math.max(w || 1, 1);
    const safeH = Math.max(h || 1, 1);
    const aspect = safeW / safeH;
    if (aspect >= 1) {
      return this.baseDesktopDistance;
    }
    // 竖屏下按视口宽高比适度拉远镜头，确保拆开 6 个面时依然完整优雅地留在视野内
    const portraitBoost = 1 + (1 / Math.max(aspect, 0.45) - 1) * 0.82;
    return THREE.MathUtils.clamp(this.baseDesktopDistance * portraitBoost, this.baseDesktopDistance, 12.2);
  }

  _computeMaxDistance(defaultDistance = this.defaultDistance) {
    return Math.max(10.6, defaultDistance * 1.45);
  }

  _getPinchDistance() {
    if (this.activePointers.size < 2) return 0;
    const iter = this.activePointers.values();
    const p1 = iter.next().value;
    const p2 = iter.next().value;
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }

  _initRendererAndComposer() {
    const w = Math.max(window.innerWidth || 1, 1);
    const h = Math.max(window.innerHeight || 1, 1);
    const isMobile = this._isMobileDevice();
    const dpr = this._getRenderPixelRatio();

    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      alpha: false,
      powerPreference: isMobile ? 'default' : 'high-performance',
    });
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050811);
    this.scene.fog = new THREE.FogExp2(0x060914, 0.022);

    // 定制圣诞暖金 + 冷月光影棚 PBR 环境反射贴图（PMREMGenerator，异常时自动降级跳过）
    this.envRenderTarget = null;
    try {
      this.envRenderTarget = createChristmasStudioEnv(this.renderer);
      this.scene.environment = this.envRenderTarget.texture;
      this.scene.environmentIntensity = 0.92;
    } catch (envErr) {
      console.warn('[CubeScene] 环境反射贴图初始化失败，已降级为直接光照渲染：', envErr);
    }

    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this._updateCameraPosition();

    // 电影级后处理管线：移动端自动收敛 samples: 0 与 dpr <= 1.5；异常或不支持时自动降级为直接渲染
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.usePostProcessing = false;

    let renderTarget = null;
    try {
      const isWebGL2 = this.renderer.capabilities.isWebGL2;
      const rtSamples = !isMobile && isWebGL2 ? 4 : 0;
      const supportsHalfFloatRT = isWebGL2
        ? this.renderer.extensions.has('EXT_color_buffer_float') ||
          this.renderer.extensions.has('EXT_color_buffer_half_float')
        : this.renderer.extensions.has('EXT_color_buffer_half_float');
      const rtType = supportsHalfFloatRT ? THREE.HalfFloatType : THREE.UnsignedByteType;

      renderTarget = new THREE.WebGLRenderTarget(
        Math.max(1, Math.floor(w * dpr)),
        Math.max(1, Math.floor(h * dpr)),
        {
          type: rtType,
          samples: rtSamples,
        }
      );

      const composer = new EffectComposer(this.renderer, renderTarget);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);

      const renderPass = new RenderPass(this.scene, this.camera);
      composer.addPass(renderPass);

      // 精选 Bloom 参数：阈值 0.96 确保圣诞树身、雪裙、金属丝带与六面照片绝不泛白糊光，仅高亮星心与礼花绽放精致辉光
      const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.30, 0.46, 0.96);
      composer.addPass(bloomPass);

      const outputPass = new OutputPass();
      composer.addPass(outputPass);

      this.composer = composer;
      this.renderPass = renderPass;
      this.bloomPass = bloomPass;
      this.outputPass = outputPass;
      this.usePostProcessing = true;
    } catch (postErr) {
      console.warn('[CubeScene] 后处理管线初始化失败，已自动降级为原生直接渲染：', postErr);
      renderTarget?.dispose();
      this.composer?.dispose();
      this.composer = null;
      this.renderPass = null;
      this.bloomPass = null;
      this.outputPass = null;
      this.usePostProcessing = false;
    }
  }

  _initLighting() {
    this.ambientLight = new THREE.AmbientLight(0xd8c8b8, 0.35);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xffe6c2, 0x10182a, 0.58);
    this.scene.add(this.hemiLight);

    // 主暖金光（勾勒蝴蝶结丝带纹理与浮雕雪花）
    this.keyLight = new THREE.DirectionalLight(0xfff0d4, 2.25);
    this.keyLight.position.set(5.4, 7.2, 6.0);
    this.scene.add(this.keyLight);

    // 冷月光/极光轮廓背光（形成电影级冷暖分离）
    this.rimLight = new THREE.DirectionalLight(0x66d8ff, 1.55);
    this.rimLight.position.set(-6.2, 3.8, -5.8);
    this.scene.add(this.rimLight);

    // 底部与侧方氛围补光（酒红暖光 <-> 蓝紫冰光）
    this.fillLight = new THREE.DirectionalLight(0xd83454, 0.85);
    this.fillLight.position.set(-3.2, -4.6, 3.8);
    this.scene.add(this.fillLight);
  }

  _initAtmosphere() {
    this.atmosphere = new ChristmasAtmosphere(this.scene);
    this.fireworks = new ChristmasFireworkSystem(this.scene);
    this.magicWand = new MagicWandSystem(this.scene);
  }

  _initGiftBoxAssembly() {
    this.cubeRoot = new THREE.Group();
    this.scene.add(this.cubeRoot);

    // 专用于双指上下左右 360° 自由旋转的内层容器（与外层掌心轻柔跟随互不干扰）
    this.boxSpinGroup = new THREE.Group();
    this.boxSpinGroup.name = 'gift-box-spin-group';
    this.cubeRoot.add(this.boxSpinGroup);

    // 1. 内部悬浮微型圣诞树奇境（Diorama + 魔法流光丝 + 星尘漩涡）
    this.diorama = new ChristmasDiorama();
    this.boxSpinGroup.add(this.diorama.group);
    this.boxSpinGroup.add(this.diorama.fxGroup);
    const velvetTex = createVelvetDamaskTextures();
    const innerSilkTex = createInnerSilkTextures();
    const ribbonTex = createRibbonTextures();

    this.sharedChassisMat = new THREE.MeshStandardMaterial({
      color: 0x4a2c14,
      metalness: 0.88,
      roughness: 0.24,
      emissive: 0x1d0f04,
      emissiveIntensity: 0.2,
    });

    this.sharedVelvetMat = new THREE.MeshPhysicalMaterial({
      color: 0x7c0d20,
      map: velvetTex.map,
      bumpMap: velvetTex.bumpMap,
      bumpScale: 0.024,
      roughnessMap: velvetTex.roughnessMap,
      roughness: 0.78,
      metalness: 0.08,
      clearcoat: 0.42,
      clearcoatRoughness: 0.26,
      sheen: 0.88,
      sheenRoughness: 0.52,
      sheenColor: new THREE.Color('#e8405c'),
    });

    this.sharedRibbonMat = new THREE.MeshPhysicalMaterial({
      color: 0xf4cc76,
      map: ribbonTex.map,
      bumpMap: ribbonTex.bumpMap,
      bumpScale: 0.016,
      roughnessMap: ribbonTex.roughnessMap,
      roughness: 0.30,
      metalness: 0.72,
      clearcoat: 0.38,
      clearcoatRoughness: 0.22,
    });

    this.sharedGoldTrimMat = new THREE.MeshStandardMaterial({
      color: 0xffdc8a,
      metalness: 0.94,
      roughness: 0.16,
      emissive: 0x382406,
      emissiveIntensity: 0.2,
    });

    this.sharedInnerSilkMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d4,
      map: innerSilkTex.map,
      bumpMap: innerSilkTex.bumpMap,
      bumpScale: 0.022,
      roughnessMap: innerSilkTex.roughnessMap,
      roughness: 0.48,
      metalness: 0.28,
      emissive: 0xffba52,
      emissiveMap: innerSilkTex.emissiveMap,
      emissiveIntensity: 0.10,
    });

    // 3D 拉丝香槟金内壁相框材质（随主题平滑切换香槟金 <-> 冰霜白金）
    this.sharedFrameGoldMat = new THREE.MeshStandardMaterial({
      color: 0xeecf84,
      metalness: 0.90,
      roughness: 0.24,
      emissive: 0x2a1a05,
      emissiveIntensity: 0.10,
    });

    this.cornerBulbMat = new THREE.MeshStandardMaterial({
      color: 0xfff8e2,
      emissive: 0xffd782,
      emissiveIntensity: 0.75,
      roughness: 0.14,
      metalness: 0.1,
    });

    // 3. 共享几何体
    const chassisGeom = createMiteredFaceGeometry(0.996, OUTER_Z, PLATE_THICKNESS);
    const outerVelvetGeom = new THREE.PlaneGeometry(PANEL_SPAN, PANEL_SPAN);
    const outerFoilGeom = new THREE.PlaneGeometry(PANEL_SPAN, PANEL_SPAN);
    const medallionDiscGeom = createMappedMedallionDiscGeometry(0.495, PANEL_SPAN, 64);
    const medallionBezelGeom = new THREE.TorusGeometry(0.504, 0.022, 14, 64);
    const innerMedallionRingGeom = new THREE.TorusGeometry(0.482, 0.008, 10, 64);
    const innerSilkGeom = new THREE.PlaneGeometry(1.64, 1.64);
    const innerPhotoGeom = new THREE.PlaneGeometry(1.24, 1.24);
    const frameHBarGeom = new THREE.BoxGeometry(1.34, 0.055, 0.024);
    const frameVBarGeom = new THREE.BoxGeometry(0.055, 1.23, 0.024);
    const filletHGeom = new THREE.BoxGeometry(1.24, 0.012, 0.010);
    const filletVGeom = new THREE.BoxGeometry(0.012, 1.216, 0.010);
    const frameStudGeom = new THREE.OctahedronGeometry(0.024, 0);
    const cornerBezelGeom = new THREE.TorusGeometry(0.026, 0.007, 8, 18);
    const cornerBulbGeom = new THREE.SphereGeometry(0.018, 12, 12);
    const edgeWireGeom = new THREE.EdgesGeometry(chassisGeom, 16);

    this.sharedEdgeMat = new THREE.LineBasicMaterial({
      color: 0xffdf94,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
    });

    // 4. 构建六个独立奢华圣诞礼盒面（内壁集成 3D 鎏金圣诞相框画廊）
    for (let faceIndex = 0; faceIndex < FACE_SPECS.length; faceIndex++) {
      const spec = FACE_SPECS[faceIndex];
      const faceGroup = new THREE.Group();
      faceGroup.name = `gift-face-${spec.id}`;
      faceGroup.rotation.order = 'YXZ';
      faceGroup.rotation.set(spec.rotation[0], spec.rotation[1], spec.rotation[2]);

      // (a) 45° 精密斜切金属壳体
      const chassisMesh = new THREE.Mesh(chassisGeom, this.sharedChassisMat);
      faceGroup.add(chassisMesh);

      // (b) 细微鎏金斜切棱线高光
      const edgeWire = new THREE.LineSegments(edgeWireGeom, this.sharedEdgeMat);
      edgeWire.scale.setScalar(1.0012);
      faceGroup.add(edgeWire);

      // (c) 外表面皇家丝绒暗纹漆面
      const velvetMesh = new THREE.Mesh(outerVelvetGeom, this.sharedVelvetMat);
      velvetMesh.position.z = OUTER_Z + 0.002;
      faceGroup.add(velvetMesh);

      // (d) 1024×1024 该面专属金箔边框与徽章图层
      const emblemTex = createFaceEmblemTextures(spec.id);
      const foilMat = new THREE.MeshStandardMaterial({
        color: 0xf7d584,
        map: emblemTex.map,
        bumpMap: emblemTex.bumpMap,
        bumpScale: 0.015,
        emissive: 0xffae42,
        emissiveMap: emblemTex.emissiveMap,
        emissiveIntensity: 0.35,
        metalness: 0.92,
        roughness: 0.2,
        transparent: true,
        alphaTest: 0.04,
      });

      const foilMesh = new THREE.Mesh(outerFoilGeom, foilMat);
      foilMesh.position.z = OUTER_Z + 0.0045;
      faceGroup.add(foilMesh);

      // (e) 真实 3D 立体十字香槟金缎带（含金属滚边）
      const ribbons = buildFaceRibbons(spec.role === 'top', this.sharedRibbonMat, this.sharedGoldTrimMat);
      faceGroup.add(ribbons);

      // (f) 顶面专属 3D 立体蝴蝶结 vs 其余五面 3D 鎏金浮雕圆徽章座
      if (spec.role === 'top') {
        const bow = createLuxuryTopBow(this.sharedRibbonMat, this.sharedGoldTrimMat);
        bow.position.z = OUTER_Z + 0.016;
        faceGroup.add(bow);
      } else {
        // 微微隆起的丝绒圆徽章衬底 + 1024×1024 精雕金箔徽章 + 3D 鎏金双圆环表圈
        const medBase = new THREE.Mesh(medallionDiscGeom, this.sharedVelvetMat);
        medBase.position.z = OUTER_Z + 0.022;
        faceGroup.add(medBase);

        const medArt = new THREE.Mesh(medallionDiscGeom, foilMat);
        medArt.position.z = OUTER_Z + 0.0245;
        faceGroup.add(medArt);

        const bezel = new THREE.Mesh(medallionBezelGeom, this.sharedGoldTrimMat);
        bezel.position.z = OUTER_Z + 0.017;
        faceGroup.add(bezel);

        const innerBezel = new THREE.Mesh(innerMedallionRingGeom, this.sharedGoldTrimMat);
        innerBezel.position.z = OUTER_Z + 0.025;
        faceGroup.add(innerBezel);
      }

      // (g) 精致香槟金菱格暗纹丝绸内壁（拆开后清晰展现）
      const innerSilkMesh = new THREE.Mesh(innerSilkGeom, this.sharedInnerSilkMat);
      innerSilkMesh.position.z = INNER_Z - 0.003;
      innerSilkMesh.rotation.y = Math.PI;
      faceGroup.add(innerSilkMesh);

      // (h) 3D 立体拉丝金相框 + 内嵌高清装裱照片面板（外框 1.34×1.34，内嵌 1.24×1.24，零 Z-fighting）
      const frameZ = INNER_Z - 0.016;
      const filletZ = INNER_Z - 0.012;
      const barOffset = 0.6425; // 1.34 / 2 - 0.055 / 2
      const filletOffset = 0.614;

      const topBar = new THREE.Mesh(frameHBarGeom, this.sharedFrameGoldMat);
      topBar.position.set(0, barOffset, frameZ);
      const botBar = new THREE.Mesh(frameHBarGeom, this.sharedFrameGoldMat);
      botBar.position.set(0, -barOffset, frameZ);
      const leftBar = new THREE.Mesh(frameVBarGeom, this.sharedFrameGoldMat);
      leftBar.position.set(-barOffset, 0, frameZ);
      const rightBar = new THREE.Mesh(frameVBarGeom, this.sharedFrameGoldMat);
      rightBar.position.set(barOffset, 0, frameZ);
      faceGroup.add(topBar, botBar, leftBar, rightBar);

      // 内圈精致阶梯金线镶口
      const topFillet = new THREE.Mesh(filletHGeom, this.sharedGoldTrimMat);
      topFillet.position.set(0, filletOffset, filletZ);
      const botFillet = new THREE.Mesh(filletHGeom, this.sharedGoldTrimMat);
      botFillet.position.set(0, -filletOffset, filletZ);
      const leftFillet = new THREE.Mesh(filletVGeom, this.sharedGoldTrimMat);
      leftFillet.position.set(-filletOffset, 0, filletZ);
      const rightFillet = new THREE.Mesh(filletVGeom, this.sharedGoldTrimMat);
      rightFillet.position.set(filletOffset, 0, filletZ);
      faceGroup.add(topFillet, botFillet, leftFillet, rightFillet);

      // 相框四角立体金饰角钉
      const studCoords = [
        [-barOffset, -barOffset],
        [barOffset, -barOffset],
        [barOffset, barOffset],
        [-barOffset, barOffset],
      ];
      for (const [sx, sy] of studCoords) {
        const stud = new THREE.Mesh(frameStudGeom, this.sharedGoldTrimMat);
        stud.position.set(sx, sy, INNER_Z - 0.028);
        stud.scale.set(1, 1, 0.55);
        faceGroup.add(stud);
      }

      // 内嵌高清照片画板（色彩保真、背光通透且稳稳低于 Bloom 阈值 0.96）
      const photoTex = createFramedPhotoTexture(null, { faceSpec: spec, faceIndex });
      const photoMat = new THREE.MeshStandardMaterial({
        map: photoTex,
        roughness: 0.62,
        metalness: 0.02,
        emissive: new THREE.Color(0xffffff),
        emissiveMap: photoTex,
        emissiveIntensity: 0.24,
      });
      const photoMesh = new THREE.Mesh(innerPhotoGeom, photoMat);
      photoMesh.position.z = INNER_Z - 0.010;
      // 纯刚体 3D 旋转保证 6 个面的照片方向完全正向且左右绝不镜像
      photoMesh.rotation.set(0, Math.PI, spec.role === 'top' || spec.role === 'bottom' ? Math.PI : 0);
      faceGroup.add(photoMesh);

      // (i) 内壁四角柔和微型星灯（外移至 ±0.74 避开 3D 相框外缘，调柔避免冲淡照片）
      const cornerCoords = [
        [-0.74, -0.74],
        [0.74, -0.74],
        [0.74, 0.74],
        [-0.74, 0.74],
      ];
      for (const [cx, cy] of cornerCoords) {
        const holder = new THREE.Mesh(cornerBezelGeom, this.sharedGoldTrimMat);
        holder.position.set(cx, cy, INNER_Z - 0.006);
        faceGroup.add(holder);

        const bulb = new THREE.Mesh(cornerBulbGeom, this.cornerBulbMat);
        bulb.position.set(cx, cy, INNER_Z - 0.012);
        faceGroup.add(bulb);
      }

      this.boxSpinGroup.add(faceGroup);
      const normalVec = new THREE.Vector3(...spec.normal);
      const anchor = {
        normal: normalVec.clone(),
        endPoint: normalVec.clone().multiplyScalar(INNER_Z),
      };
      this.faceAnchors.push(anchor);

      this.faces.push({
        faceIndex,
        spec,
        group: faceGroup,
        normal: normalVec,
        baseRot: new THREE.Euler(...spec.rotation),
        foilMat,
        photoMat,
        photoTex,
        progress: 0,
        anchor,
      });
    }
  }

  _initInteraction() {
    this._onPointerDown = (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      try {
        this.canvas.setPointerCapture?.(e.pointerId);
      } catch {
        // 忽略部分移动浏览器对合成事件捕获抛出的异常
      }

      if (this.activePointers.size === 1) {
        this.isDragging = true;
        this.isPinching = false;
        this.lastPinchDistance = 0;
        this.lastPointerX = e.clientX;
        this.lastPointerY = e.clientY;
        this.canvas.classList.add('dragging');
      } else if (this.activePointers.size >= 2) {
        this.isPinching = true;
        this.isDragging = false;
        this.canvas.classList.remove('dragging');
        this.lastPinchDistance = this._getPinchDistance();
      }
    };

    this._onPointerMove = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (this.activePointers.size >= 2) {
        const nextDist = this._getPinchDistance();
        if (this.lastPinchDistance > 0 && nextDist > 0) {
          const rawScale = this.lastPinchDistance / nextDist;
          const safeScale = THREE.MathUtils.clamp(rawScale, 0.82, 1.22);
          this.targetDistance = THREE.MathUtils.clamp(
            this.targetDistance * safeScale,
            this.minDistance,
            this.maxDistance
          );
          this.baseZoomDistance = this.targetDistance;
          this.idlePauseUntil = performance.now() + 2600;
        }
        this.lastPinchDistance = nextDist;
        this.isPinching = true;
        this.isDragging = false;
        return;
      }

      if (!this.isDragging) return;
      const dx = e.clientX - this.lastPointerX;
      const dy = e.clientY - this.lastPointerY;
      this.lastPointerX = e.clientX;
      this.lastPointerY = e.clientY;

      this.targetYaw -= dx * 0.0072;
      this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.0068, -1.28, 1.28);
      this.idlePauseUntil = performance.now() + 2600;
    };

    this._onPointerUp = (e) => {
      if (!this.activePointers.has(e.pointerId)) return;
      this.activePointers.delete(e.pointerId);
      try {
        this.canvas.releasePointerCapture?.(e.pointerId);
      } catch {
        // 忽略已自动释放的指针捕获
      }

      if (this.activePointers.size >= 2) {
        this.isPinching = true;
        this.isDragging = false;
        this.lastPinchDistance = this._getPinchDistance();
      } else if (this.activePointers.size === 1) {
        const remaining = this.activePointers.values().next().value;
        this.isPinching = false;
        this.lastPinchDistance = 0;
        this.isDragging = true;
        this.lastPointerX = remaining.x;
        this.lastPointerY = remaining.y;
        this.canvas.classList.add('dragging');
      } else {
        this.isPinching = false;
        this.lastPinchDistance = 0;
        this.isDragging = false;
        this.canvas.classList.remove('dragging');
      }
    };

    this._onWheel = (e) => {
      e.preventDefault();
      const delta = Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 120) * 0.0046;
      this.targetDistance = THREE.MathUtils.clamp(this.targetDistance + delta, this.minDistance, this.maxDistance);
      this.baseZoomDistance = this.targetDistance;
    };

    this._onDoubleClick = () => {
      this.resetView();
    };

    this._onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      if (w < 1 || h < 1) return;
      const dpr = this._getRenderPixelRatio();
      const prevDefault = this.defaultDistance || this.baseDesktopDistance;
      const nextDefault = this._computeResponsiveDefaultDistance(w, h);
      this.defaultDistance = nextDefault;
      this.maxDistance = this._computeMaxDistance(nextDefault);
      if (Math.abs(nextDefault - prevDefault) > 0.01) {
        const ratio = nextDefault / prevDefault;
        this.baseZoomDistance = THREE.MathUtils.clamp(this.baseZoomDistance * ratio, this.minDistance, this.maxDistance);
        this.targetDistance = THREE.MathUtils.clamp(this.targetDistance * ratio, this.minDistance, this.maxDistance);
      }

      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setPixelRatio(dpr);
      this.renderer.setSize(w, h, false);
      if (this.usePostProcessing && this.composer) {
        this.composer.setPixelRatio(dpr);
        this.composer.setSize(w, h);
        this.bloomPass?.resolution.set(w, h);
      }
      this.diorama.setPixelRatio(dpr);
      this.atmosphere.setPixelRatio(dpr);
      this.fireworks.setPixelRatio(dpr);
      this.magicWand.setPixelRatio(dpr);
    };
    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this._onDoubleClick);
    window.addEventListener('resize', this._onResize);
  }

  /**
   * 切换圣诞主题：'crimson'（红金暖夜）| 'aurora'（极光冰雪）
   */
  setTheme(themeName) {
    this.themeName = themeName === 'aurora' ? 'aurora' : 'crimson';
    this.targetThemeMix = this.themeName === 'aurora' ? 1 : 0;
  }

  getTheme() {
    return this.themeName;
  }

  _applyThemeVisuals(mix) {
    const p = this._pal;

    this.sharedVelvetMat.color.copy(p.velvetWarm).lerp(p.velvetIce, mix);
    this.sharedVelvetMat.sheenColor.copy(p.sheenWarm).lerp(p.sheenIce, mix);
    this.sharedChassisMat.color.copy(p.chassisWarm).lerp(p.chassisIce, mix);

    this.sharedRibbonMat.color.copy(p.ribbonWarm).lerp(p.ribbonIce, mix);
    this.sharedGoldTrimMat.color.copy(p.trimWarm).lerp(p.trimIce, mix);
    this.sharedEdgeMat.color.copy(p.trimWarm).lerp(p.trimIce, mix);

    this.sharedInnerSilkMat.color.copy(p.innerTintWarm).lerp(p.innerTintIce, mix);
    this.sharedInnerSilkMat.emissive.copy(p.innerEmissiveWarm).lerp(p.innerEmissiveIce, mix);
    this.sharedFrameGoldMat.color.copy(p.ribbonWarm).lerp(p.trimIce, mix);
    this.cornerBulbMat.emissive.copy(p.innerEmissiveWarm).lerp(p.innerEmissiveIce, mix);
    for (const face of this.faces) {
      face.foilMat.color.copy(p.foilWarm).lerp(p.foilIce, mix);
      face.foilMat.emissive.copy(p.foilEmissiveWarm).lerp(p.foilEmissiveIce, mix);
    }

    this.keyLight.color.copy(p.keyWarm).lerp(p.keyIce, mix);
    this.rimLight.color.copy(p.rimWarm).lerp(p.rimIce, mix);
    this.fillLight.color.copy(p.fillWarm).lerp(p.fillIce, mix);
    this.scene.fog.color.copy(p.fogWarm).lerp(p.fogIce, mix);

    this.diorama.setThemeMix(mix);
    this.atmosphere.setThemeMix(mix);
    this.fireworks.setThemeMix(mix);
    this.magicWand.setThemeMix(mix);
  }

  resetView() {
    this.defaultDistance = this._computeResponsiveDefaultDistance(window.innerWidth, window.innerHeight);
    this.maxDistance = this._computeMaxDistance(this.defaultDistance);
    this.targetYaw = this.defaultYaw;
    this.targetPitch = this.defaultPitch;
    this.targetDistance = this.defaultDistance;
    this.baseZoomDistance = this.defaultDistance;
    this.targetHandYaw = 0;
    this.targetHandPitch = 0;
    this.swipeYawVel = 0;
    this.spinVelX = 0;
    this.spinVelY = 0;
    this.targetSpinQuat.identity();
  }

  setTargetOpenness(value) {
    this.targetOpenness = THREE.MathUtils.clamp(value, 0, 1);
  }

  /**
   * 热更新任意一面（0..5）内壁 3D 鎏金相框的照片纹理，并安全释放旧纹理防止显存泄漏
   */
  setFacePhoto(faceIndex, imageSourceOrNull, options = {}) {
    const face = this.faces[faceIndex];
    if (!face) return;
    const nextTex = createFramedPhotoTexture(imageSourceOrNull || null, {
      faceSpec: face.spec,
      faceIndex,
      fitMode: options.fitMode || 'cover',
      caption: options.caption || '',
    });
    const prevTex = face.photoTex;
    face.photoTex = nextTex;
    face.photoMat.map = nextTex;
    face.photoMat.emissiveMap = nextTex;
    face.photoMat.needsUpdate = true;
    if (prevTex && prevTex !== nextTex) {
      prevTex.dispose();
    }
  }

  getCurrentOpenness() {
    return this.currentOpenness;
  }

  setHandFollowEnabled(enabled) {
    this.handFollowEnabled = Boolean(enabled);
    if (!this.handFollowEnabled) {
      this.targetHandYaw = 0;
      this.targetHandPitch = 0;
    }
  }

  setHandPose(palm, active) {
    this.handTrackingActive = Boolean(active);
    if (this.twoFingerRotateActive) {
      return;
    }
    if (!this.handFollowEnabled || !active || !palm || this.wandActive) {
      this.targetHandYaw = 0;
      this.targetHandPitch = 0;
      return;
    }

    const dx = THREE.MathUtils.clamp(palm.x - 0.5, -0.5, 0.5);
    const dy = THREE.MathUtils.clamp(palm.y - 0.5, -0.5, 0.5);
    const tilt = THREE.MathUtils.clamp(palm.roll || 0, -0.8, 0.8);

    this.targetHandYaw = dx * 2.1 + tilt * 0.36;
    this.targetHandPitch = dy * 1.4;
  }

  /**
   * ✌️ 双指上下左右 360° 自由转动控制：
   * deltaX / deltaY 为镜像后的归一化帧间位移增量（向右为 +X，向下为 +Y）
   */
  setTwoFingerRotate(deltaX, deltaY, active) {
    const isActive = Boolean(active);
    this.twoFingerRotateActive = isActive;
    if (!isActive) return;

    this.idlePauseUntil = performance.now() + 2800;

    const dx = THREE.MathUtils.clamp(deltaX || 0, -0.14, 0.14);
    const dy = THREE.MathUtils.clamp(deltaY || 0, -0.14, 0.14);
    if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) {
      this.spinVelX *= 0.65;
      this.spinVelY *= 0.65;
      if (Math.abs(this.spinVelX) < 0.02) this.spinVelX = 0;
      if (Math.abs(this.spinVelY) < 0.02) this.spinVelY = 0;
      return;
    }

    // 充沛跟手的上下左右旋转灵敏度（滑动约半屏即可翻转一圈以上）
    const yawAngle = dx * 7.6;
    const pitchAngle = dy * 7.8;

    this._applyScreenSpaceSpin(yawAngle, pitchAngle);

    // 记录顺滑残余角速度，退出双指模式后优雅缓停在当前新角度
    this.spinVelX = THREE.MathUtils.lerp(this.spinVelX, yawAngle * 22, 0.35);
    this.spinVelY = THREE.MathUtils.lerp(this.spinVelY, pitchAngle * 22, 0.35);
  }

  _applyScreenSpaceSpin(yawAngle, pitchAngle) {
    this.camera.updateMatrixWorld();
    this.cubeRoot.updateMatrixWorld();

    // 提取相机屏幕右轴与上轴，并转换到 cubeRoot 局部坐标系中，实现零万向锁且永远贴合视角的 360° 自由翻转
    this._camRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    this._camUp.setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();

    this._invRootQuat.copy(this.cubeRoot.quaternion).invert();
    this._localAxisX.copy(this._camRight).applyQuaternion(this._invRootQuat).normalize();
    this._localAxisY.copy(this._camUp).applyQuaternion(this._invRootQuat).normalize();

    if (Math.abs(yawAngle) > 1e-5) {
      this._qStepY.setFromAxisAngle(this._localAxisY, yawAngle);
      this.targetSpinQuat.premultiply(this._qStepY);
    }
    if (Math.abs(pitchAngle) > 1e-5) {
      this._qStepX.setFromAxisAngle(this._localAxisX, pitchAngle);
      this.targetSpinQuat.premultiply(this._qStepX);
    }
    this.targetSpinQuat.normalize();
  }

  /**
   * 🪄 食指魔法棒：反投影指尖 3D 位置、发射星尘尾迹、扰动飘雪风场并让礼盒微微致意倾斜
   */
  setMagicWand(normPos, active) {
    this.wandActive = Boolean(active && normPos);
    this.magicWand.setTarget(normPos, this.wandActive, this.camera);
    if (this.wandActive) {
      const dx = THREE.MathUtils.clamp(normPos.x - 0.5, -0.5, 0.5);
      const dy = THREE.MathUtils.clamp(normPos.y - 0.5, -0.5, 0.5);
      this.targetWandTiltYaw = dx * 0.42;
      this.targetWandTiltPitch = dy * 0.32;
      this.idlePauseUntil = performance.now() + 1800;
    } else {
      this.targetWandTiltYaw = 0;
      this.targetWandTiltPitch = 0;
    }
  }

  /**
   * 🎆 在 3D 舞台中绽放一朵圣诞星尘礼花（origin 可选：THREE.Vector3、屏幕归一化 {x, y} 或 null 自动绝佳构图位）
   */
  triggerFirework(origin = null, intensity = 1.0) {
    let worldOrigin = null;
    if (origin && typeof origin.z === 'number') {
      worldOrigin = origin;
    } else if (origin && typeof origin.x === 'number' && typeof origin.y === 'number') {
      this._ndc.set(origin.x * 2 - 1, -(origin.y * 2 - 1));
      this._raycaster.setFromCamera(this._ndc, this.camera);
      this.camera.getWorldDirection(this._camForward);
      this._fwAnchor.copy(this._camForward).multiplyScalar(-0.4);
      this._fwPlane.setFromNormalAndCoplanarPoint(this._camForward, this._fwAnchor);
      if (this._raycaster.ray.intersectPlane(this._fwPlane, this._fwHit)) {
        const len = this._fwHit.length();
        if (len > 3.2) this._fwHit.multiplyScalar(3.2 / len);
        this._fwHit.y = Math.max(this._fwHit.y, 0.25);
        worldOrigin = this._fwHit.clone();
      }
    }

    this.fireworks.trigger(worldOrigin, intensity);
    this.diorama.pulseMagic(Math.min(1.2, 0.85 * intensity));
    this.bloomPulse = Math.min(0.14, Math.max(this.bloomPulse, 0.09 * intensity));
  }

  /**
   * ❄️ 挥手暴雪旋风 & 礼盒优雅陀螺旋转动量
   */
  triggerSwipeGust(direction = 1, strength = 1.0) {
    const dir = direction >= 0 ? 1 : -1;
    const clampedStrength = THREE.MathUtils.clamp(strength || 1.0, 0.65, 1.85);
    // 相机轨道角 targetYaw 减小对应礼盒正面顺应视觉向右旋转（与鼠标向右拖拽方向一致）
    this.swipeYawVel = THREE.MathUtils.clamp(
      this.swipeYawVel - dir * 11.8 * clampedStrength,
      -20,
      20
    );
    this.idlePauseUntil = performance.now() + 2200;
    this.atmosphere.triggerGust(dir, clampedStrength);
    this.diorama.pulseMagic(0.45 * clampedStrength);
  }

  /**
   * 🙌 双手全息缩放：平滑映射双手间距至安全相机距离，松手后优雅缓回基准距离
   */
  setHandZoom(zoomScale, active) {
    const isActive = Boolean(active);
    if (isActive) {
      this.handZoomActive = true;
      this.handZoomScale = THREE.MathUtils.clamp(zoomScale || 1.0, 0.62, 1.55);
      this.targetDistance = THREE.MathUtils.clamp(
        this.baseZoomDistance / this.handZoomScale,
        this.minDistance,
        this.maxDistance
      );
    } else if (this.handZoomActive) {
      this.handZoomActive = false;
      this.handZoomScale = 1.0;
      this.targetDistance = THREE.MathUtils.clamp(this.baseZoomDistance, this.minDistance, this.maxDistance);
    }
  }

  /**
   * 🙌 双掌圣诞盛典爆发：错峰三连发圣诞魔法大礼花 + 极光暴涨 + 霜雪星阵脉冲光环 + 圣诞树满辉光
   */
  triggerGrandBurst() {
    this.atmosphere.triggerGrandBurst();
    this.diorama.pulseMagic(1.55);
    this.bloomPulse = 0.17;

    // 清理未执行的旧错峰定时器
    for (const tid of this._burstTimers) clearTimeout(tid);
    this._burstTimers = [];

    const cameraRight = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const leftPos = cameraRight.clone().multiplyScalar(-1.85).add(new THREE.Vector3(0, 0.95, 0.25));
    const rightPos = cameraRight.clone().multiplyScalar(1.85).add(new THREE.Vector3(0, 1.05, -0.15));
    const apexPos = new THREE.Vector3(0, 1.75, 0.1);

    this.fireworks.trigger(leftPos, 1.28);
    this._burstTimers.push(
      window.setTimeout(() => {
        this.fireworks.trigger(rightPos, 1.28);
        this.diorama.pulseMagic(1.25);
      }, 170)
    );
    this._burstTimers.push(
      window.setTimeout(() => {
        this.fireworks.trigger(apexPos, 1.45);
        this.diorama.pulseMagic(1.55);
        this.bloomPulse = Math.max(this.bloomPulse, 0.16);
      }, 350)
    );
  }

  _updateCameraPosition() {
    const cosPitch = Math.cos(this.currentPitch);
    const x = this.currentDistance * cosPitch * Math.sin(this.currentYaw);
    const y = this.currentDistance * Math.sin(this.currentPitch);
    const z = this.currentDistance * cosPitch * Math.cos(this.currentYaw);
    this.camera.position.set(x, y, z);
    this.camera.lookAt(0, 0.04, 0);
  }

  update(rawDt) {
    const dt = Math.min(Math.max(rawDt, 0.0005), 0.05);
    this.elapsed += dt;

    // 1. 平滑过渡双圣诞主题（红金暖夜 <-> 极光冰雪）
    if (Math.abs(this.currentThemeMix - this.targetThemeMix) > 0.0005) {
      this.currentThemeMix = expSmooth(this.currentThemeMix, this.targetThemeMix, 5.2, dt);
      if (Math.abs(this.currentThemeMix - this.targetThemeMix) <= 0.0005) {
        this.currentThemeMix = this.targetThemeMix;
      }
      this._applyThemeVisuals(this.currentThemeMix);
    }

    // 2. 帧率无关指数平滑：整体开合度
    this.currentOpenness = expSmooth(this.currentOpenness, this.targetOpenness, 10.5, dt);
    if (Math.abs(this.currentOpenness - this.targetOpenness) < 0.0004) {
      this.currentOpenness = this.targetOpenness;
    }
    const open = this.currentOpenness;

    // 3. 挥手旋风角动量积分与空闲优雅慢速展陈旋转
    if (Math.abs(this.swipeYawVel) > 0.008) {
      this.targetYaw += this.swipeYawVel * dt;
      this.swipeYawVel *= Math.exp(-2.15 * dt);
    } else {
      this.swipeYawVel = 0;
    }

    const now = performance.now();
    const anyHandOrbit =
      (this.handFollowEnabled && this.handTrackingActive) ||
      this.twoFingerRotateActive ||
      this.wandActive;
    if (!this.isDragging && !this.isPinching && !anyHandOrbit && Math.abs(this.swipeYawVel) < 0.05 && now > this.idlePauseUntil) {
      this.targetYaw += 0.14 * dt;
    }

    // 4. 相机轨道、手势跟随与双指 360° 自由翻转平滑插值
    this.currentYaw = expSmooth(this.currentYaw, this.targetYaw, 9.5, dt);
    this.currentPitch = expSmooth(this.currentPitch, this.targetPitch, 9.5, dt);
    this.currentDistance = expSmooth(this.currentDistance, this.targetDistance, this.handZoomActive ? 8.5 : 6.2, dt);
    this._updateCameraPosition();

    this.currentHandYaw = expSmooth(this.currentHandYaw, this.targetHandYaw, 6.2, dt);
    this.currentHandPitch = expSmooth(this.currentHandPitch, this.targetHandPitch, 6.2, dt);
    this.currentWandTiltYaw = expSmooth(this.currentWandTiltYaw, this.targetWandTiltYaw, 7.5, dt);
    this.currentWandTiltPitch = expSmooth(this.currentWandTiltPitch, this.targetWandTiltPitch, 7.5, dt);

    this.cubeRoot.rotation.y = this.currentHandYaw + this.currentWandTiltYaw;
    this.cubeRoot.rotation.x = this.currentHandPitch + this.currentWandTiltPitch;

    // 退出双指模式后的丝滑微小残余惯性阻尼（随后优雅停稳在旋转后的新角度）
    if (!this.twoFingerRotateActive && (Math.abs(this.spinVelX) > 0.015 || Math.abs(this.spinVelY) > 0.015)) {
      this._applyScreenSpaceSpin(this.spinVelX * dt, this.spinVelY * dt);
      const coastDamp = Math.exp(-6.8 * dt);
      this.spinVelX *= coastDamp;
      this.spinVelY *= coastDamp;
    } else if (!this.twoFingerRotateActive) {
      this.spinVelX = 0;
      this.spinVelY = 0;
    }

    const quatFactor = 1 - Math.exp(-13.5 * dt);
    this.currentSpinQuat.slerp(this.targetSpinQuat, quatFactor);
    this.boxSpinGroup.quaternion.copy(this.currentSpinQuat);

    // 5. 编排感六面拆解动效（带微弱错峰 stagger、弹性张力与角色化优雅微倾）
    for (let i = 0; i < this.faces.length; i++) {
      const face = this.faces[i];
      const { spec, group, normal, baseRot } = face;

      // 错峰跟随（顶盖率先轻盈升起，四侧面错落舒展，底托稳健下沉）
      const followSpeed = 9.2 * spec.speedMul;
      face.progress = expSmooth(face.progress, this.targetOpenness, followSpeed, dt);
      if (Math.abs(face.progress - this.targetOpenness) < 0.0004) {
        face.progress = this.targetOpenness;
      }
      const p = face.progress;

      // 柔和的张开弹性曲线：避免僵硬匀速平移
      const eased = p * p * (3 - 2 * p);
      const liftArc = Math.sin(p * Math.PI) * 0.065; // 中途微微带一丝漂浮张力
      const dist = (eased * MAX_EXPLODE_DISTANCE * spec.distMul) + liftArc * spec.distMul;

      // 拆开时有机失重呼吸悬浮；合拢时振幅归零，保证 45° 严丝合缝
      const floatAmp = spec.role === 'top' ? 0.058 : spec.role === 'bottom' ? 0.025 : 0.044;
      const floatOffset = Math.sin(this.elapsed * 1.65 + spec.phase) * floatAmp * p;

      group.position.copy(normal).multiplyScalar(dist + floatOffset);

      // 角色化微倾（顶盖优雅微仰展示蝴蝶结，四侧面微倾微悬，底面稳健水平）
      if (spec.role === 'top') {
        group.rotation.set(
          baseRot.x - 0.14 * eased + Math.sin(this.elapsed * 1.2 + spec.phase) * 0.032 * p,
          baseRot.y + Math.cos(this.elapsed * 0.95 + spec.phase) * 0.032 * p,
          baseRot.z + Math.sin(this.elapsed * 0.8) * 0.04 * p
        );
      } else if (spec.role === 'bottom') {
        group.rotation.set(
          baseRot.x + Math.sin(this.elapsed * 1.0 + spec.phase) * 0.015 * p,
          baseRot.y + Math.cos(this.elapsed * 0.9 + spec.phase) * 0.015 * p,
          baseRot.z
        );
      } else {
        const breath = 0.036 * p;
        const flareOut = 0.075 * eased; // 略微向外绽放仰角，更好展示内壁丝绸与圣诞树
        group.rotation.set(
          baseRot.x + flareOut + Math.sin(this.elapsed * 1.28 + spec.phase) * breath,
          baseRot.y + Math.cos(this.elapsed * 1.08 + spec.phase) * breath,
          baseRot.z + Math.sin(this.elapsed * 0.9 + spec.phase) * 0.024 * p
        );
      }

      // 金箔徽章自发光随开合柔和呼吸
      face.foilMat.emissiveIntensity = 0.24 + p * 0.68 + Math.sin(this.elapsed * 2.1 + spec.phase) * 0.06 * p;

      // 更新该面内壁中心锚点，供 6 条金色魔法流光丝连接
      face.anchor.endPoint.copy(normal).multiplyScalar(INNER_Z + dist + floatOffset - 0.012);
    }

    // 内壁丝绸暗纹克制微亮（<= 0.16），四角星灯柔和点缀，将视觉焦点聚于相框照片与中央圣诞树
    this.sharedInnerSilkMat.emissiveIntensity = 0.06 + open * 0.10;
    this.cornerBulbMat.emissiveIntensity = 0.25 + open * 0.85 + Math.sin(this.elapsed * 3.4) * 0.10 * open;
    this.sharedEdgeMat.opacity = 0.18 + open * 0.36;

    // 6. 更新内部悬浮微型圣诞奇境（Diorama + 彩灯 + 伯利恒金星 + 星尘漩涡 + 6 条流光丝）
    this.diorama.update(this.elapsed, dt, open, this.faceAnchors);

    // 7. 更新 3D 圣诞星尘礼花与食指魔法棒，并将魔法棒局部风场传递给飘雪氛围系统
    this.fireworks.update(this.elapsed, dt);
    this.magicWand.update(this.elapsed, dt);
    this.atmosphere.setMagicWandField(this.magicWand.getWorldPosition(), this.magicWand.getStrength());

    // 8. 更新 360° 极光雪夜氛围（穹顶极光、3D 六瓣雪花、霜雪星阵、远景 Bokeh）
    this.atmosphere.update(this.elapsed, dt, open);

    // 动态微调 Bloom 强度（基础 0.28~0.34，盛典爆发峰值 <= 0.52，精致克制不泛白）
    this.bloomPulse *= Math.exp(-2.8 * dt);
    if (this.bloomPulse < 0.002) this.bloomPulse = 0;
    if (this.usePostProcessing && this.composer) {
      if (this.bloomPass) {
        this.bloomPass.strength = 0.28 + open * 0.06 + this.bloomPulse;
      }
      try {
        this.composer.render();
      } catch (renderErr) {
        console.warn('[CubeScene] 后处理渲染异常，已自动降级为原生直接渲染：', renderErr);
        this.usePostProcessing = false;
        this.composer?.dispose();
        this.composer = null;
        this.bloomPass = null;
        this.renderer.render(this.scene, this.camera);
      }
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  dispose() {
    for (const tid of this._burstTimers) clearTimeout(tid);
    this._burstTimers = [];
    this.activePointers.clear();

    this.canvas.removeEventListener('pointerdown', this._onPointerDown);
    window.removeEventListener('pointermove', this._onPointerMove);
    window.removeEventListener('pointerup', this._onPointerUp);
    window.removeEventListener('pointercancel', this._onPointerUp);
    this.canvas.removeEventListener('wheel', this._onWheel);
    this.canvas.removeEventListener('dblclick', this._onDoubleClick);
    window.removeEventListener('resize', this._onResize);

    for (const face of this.faces) {
      face.photoTex?.dispose();
      face.photoMat?.dispose();
    }
    this.fireworks?.dispose();
    this.magicWand?.dispose();
    this.envRenderTarget?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
