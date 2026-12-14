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
  createSoftGlowTexture,
} from './christmas-textures.js?v=20261214-4';
import { ChristmasDiorama } from './christmas-diorama.js?v=20261214-4';
import { FloatingPhotoOrbit } from './photo-orbit.js?v=20261214-4';
import { ChristmasAtmosphere, createChristmasStudioEnv } from './christmas-atmosphere.js?v=20261214-4';
import { ChristmasFireworkSystem, MagicWandSystem } from './christmas-magic-fx.js?v=20261214-4';

const FACE_SPECS = [
  { id: 'front', axis: '+Z', normal: [0, 0, 1], rotation: [0, 0, 0], phase: 0.0, speedMul: 1.04, distMul: 1.0, role: 'side' },
  { id: 'back', axis: '-Z', normal: [0, 0, -1], rotation: [0, Math.PI, 0], phase: 1.15, speedMul: 0.96, distMul: 1.0, role: 'side' },
  { id: 'right', axis: '+X', normal: [1, 0, 0], rotation: [0, Math.PI / 2, 0], phase: 2.2, speedMul: 1.0, distMul: 1.0, role: 'side' },
  { id: 'left', axis: '-X', normal: [-1, 0, 0], rotation: [0, -Math.PI / 2, 0], phase: 3.3, speedMul: 0.98, distMul: 1.0, role: 'side' },
  { id: 'top', axis: '+Y', normal: [0, 1, 0], rotation: [-Math.PI / 2, 0, 0], phase: 4.3, speedMul: 1.18, distMul: 1.24, role: 'top' },
  { id: 'bottom', axis: '-Y', normal: [0, -1, 0], rotation: [Math.PI / 2, 0, 0], phase: 5.4, speedMul: 0.9, distMul: 0.88, role: 'bottom' },
];

const OUTER_Z = 1.0;
const PLATE_THICKNESS = 0.14;
const INNER_Z = OUTER_Z - PLATE_THICKNESS;
const PANEL_SPAN = 1.94;
const SHELL_DISSOLVE_START = 0.02;
const SHELL_DISSOLVE_END = 0.52;
const SHELL_HIDE_THRESHOLD = 0.54;
const MAX_SHELL_BURST_DIST = 2.05;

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

    // 指针拖拽、双指捏合缩放与短点击照片特写状态
    this.activePointers = new Map();
    this.isDragging = false;
    this.isPinching = false;
    this.lastPinchDistance = 0;
    this.lastPointerX = 0;
    this.lastPointerY = 0;
    this._tapPointerId = null;
    this._tapStartX = 0;
    this._tapStartY = 0;
    this._tapStartTime = 0;
    this._tapMaxMove = 0;
    this._tapMultiTouch = false;
    this._lastHoverCheckAt = 0;
    this.onPhotoFocusChange = null;
    this.onContextLost = null;
    this.onContextRestored = null;
    this._contextLost = false;
    this.idlePauseUntil = 0;
    this.elapsed = 0;
    this.faces = [];
    this.shellOpaqueMaterials = [];
    this._shellTransparent = false;
    this._prevOpenness = 0;
    this._dissolveVelocityEnergy = 0;
    this._lookAtY = 0.04;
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
    this._initShellDissolveSparks();
    this._initUnboxRevealFx();
    const initDpr = this._getRenderPixelRatio();
    this.diorama.setPixelRatio(initDpr);
    this.atmosphere.setPixelRatio(initDpr);
    this.fireworks.setPixelRatio(initDpr);
    this.magicWand.setPixelRatio(initDpr);
    this.dissolveUniforms.uPixelRatio.value = initDpr;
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
    return Math.max(13.5, defaultDistance * 1.75);
  }

  _computeOpenDistanceBoost(w = window.innerWidth, h = window.innerHeight) {
    const safeW = Math.max(w || 1, 1);
    const safeH = Math.max(h || 1, 1);
    const aspect = safeW / safeH;
    const densityExtra = this.photoOrbit ? this.photoOrbit.getDensityCameraExtra() : 0;
    const baseExtra = 1.68 + densityExtra;
    if (aspect >= 1) {
      return baseExtra;
    }
    // 竖屏下叠加更充沛的边距拉远补偿，确保巨型圣诞树与全部环绕悬浮照片完整留在视野内
    const portraitScale = THREE.MathUtils.clamp(
      1 + (1 / Math.max(aspect, 0.45) - 1) * 0.86,
      1.0,
      2.28
    );
    return baseExtra * portraitScale;
  }
  _getPinchDistance() {
    if (this.activePointers.size < 2) return 0;
    const iter = this.activePointers.values();
    const p1 = iter.next().value;
    const p2 = iter.next().value;
    return Math.hypot(p2.x - p1.x, p2.y - p1.y);
  }

  _initRendererAndComposer() {
    const w = Math.max(this.canvas?.clientWidth || window.innerWidth || 1, 1);
    const h = Math.max(this.canvas?.clientHeight || window.innerHeight || 1, 1);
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
    this.renderer.toneMappingExposure = 0.94;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x050811);
    this.scene.fog = new THREE.FogExp2(0x060914, 0.022);

    // 定制圣诞暖金 + 冷月光影棚 PBR 环境反射贴图（PMREMGenerator，异常时自动降级跳过）
    this.envRenderTarget = null;
    try {
      this.envRenderTarget = createChristmasStudioEnv(this.renderer);
      this.scene.environment = this.envRenderTarget.texture;
      this.scene.environmentIntensity = 0.76;
    } catch (envErr) {
      console.warn('[CubeScene] 环境反射贴图初始化失败，已降级为直接光照渲染：', envErr);
    }
    this.camera = new THREE.PerspectiveCamera(42, w / h, 0.1, 100);
    this._updateCameraPosition();

    // 电影级后处理管线：严格校验 HalfFloat FBO 渲染与线性采样能力 + 实测 Framebuffer 完整性，不完整时立即降级原生直接渲染（杜绝移动端黑屏）
    this.composer = null;
    this.renderPass = null;
    this.bloomPass = null;
    this.outputPass = null;
    this.usePostProcessing = false;

    let renderTarget = null;
    let candidateComposer = null;
    try {
      const gl = this.renderer.getContext();
      const isWebGL2 = this.renderer.capabilities.isWebGL2;
      const rtSamples = !isMobile && isWebGL2 ? 4 : 0;
      const supportsHalfFloatRT = isWebGL2
        ? this.renderer.extensions.has('EXT_color_buffer_float') ||
          this.renderer.extensions.has('EXT_color_buffer_half_float')
        : this.renderer.extensions.has('EXT_color_buffer_half_float');
      const supportsHalfFloatLinear = isWebGL2
        ? true
        : this.renderer.extensions.has('OES_texture_half_float_linear');

      // UnrealBloomPass 内部固定使用 HalfFloatType + LinearFilter，若 GPU 不支持必须直接降级原生渲染，否则会静默输出纯黑画面
      if (supportsHalfFloatRT && supportsHalfFloatLinear) {
        renderTarget = new THREE.WebGLRenderTarget(
          Math.max(1, Math.floor(w * dpr)),
          Math.max(1, Math.floor(h * dpr)),
          {
            type: THREE.HalfFloatType,
            samples: rtSamples,
          }
        );

        candidateComposer = new EffectComposer(this.renderer, renderTarget);
        candidateComposer.setPixelRatio(dpr);
        candidateComposer.setSize(w, h);

        const renderPass = new RenderPass(this.scene, this.camera);
        candidateComposer.addPass(renderPass);

        // 精选 Bloom 参数：阈值 1.12 严格高于漫反射白雪/照片卡片，仅真正高亮的彩灯、伯利恒星与礼花绽放细腻辉光
        const bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.22, 0.40, 1.12);
        candidateComposer.addPass(bloomPass);
        const outputPass = new OutputPass();
        candidateComposer.addPass(outputPass);

        // 在当前设备 GPU 上实测主渲染目标与 Bloom 高光渲染目标的帧缓冲完整性
        this.renderer.setRenderTarget(renderTarget);
        const mainFboStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        this.renderer.setRenderTarget(bloomPass.renderTargetBright);
        const bloomFboStatus = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
        this.renderer.setRenderTarget(null);

        if (mainFboStatus !== gl.FRAMEBUFFER_COMPLETE || bloomFboStatus !== gl.FRAMEBUFFER_COMPLETE) {
          throw new Error(
            `Post-processing FBO incomplete (main=0x${mainFboStatus.toString(16)}, bloom=0x${bloomFboStatus.toString(16)})`
          );
        }

        this.composer = candidateComposer;
        this.renderPass = renderPass;
        this.bloomPass = bloomPass;
        this.outputPass = outputPass;
        this.usePostProcessing = true;
      } else {
        console.warn('[CubeScene] 当前移动 GPU 不支持半浮点后处理 FBO，已自动启用原生直接渲染保障清晰显示。');
      }
    } catch (postErr) {
      console.warn('[CubeScene] 后处理管线初始化失败，已自动降级为原生直接渲染：', postErr);
      try {
        this.renderer.setRenderTarget(null);
      } catch {
        // ignore
      }
      renderTarget?.dispose();
      candidateComposer?.dispose();
      this.composer = null;
      this.renderPass = null;
      this.bloomPass = null;
      this.outputPass = null;
      this.usePostProcessing = false;
    }
  }

  _initLighting() {
    this.ambientLight = new THREE.AmbientLight(0xd8c8b8, 0.28);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xffe6c2, 0x10182a, 0.45);
    this.scene.add(this.hemiLight);

    // 主暖金光（勾勒蝴蝶结丝带纹理与冷杉枝叶层次，克制不过曝）
    this.keyLight = new THREE.DirectionalLight(0xfff0d4, 1.75);
    this.keyLight.position.set(5.4, 7.2, 6.0);
    this.scene.add(this.keyLight);

    // 冷月光/极光轮廓背光（形成电影级冷暖分离）
    this.rimLight = new THREE.DirectionalLight(0x66d8ff, 1.20);
    this.rimLight.position.set(-6.2, 3.8, -5.8);
    this.scene.add(this.rimLight);

    // 底部与侧方氛围补光（酒红暖光 <-> 蓝紫冰光）
    this.fillLight = new THREE.DirectionalLight(0xd83454, 0.68);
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

    // 1. 中央宏伟圣诞树奇境（Diorama + 双螺旋流光星带 + 星尘漩涡 + 照片引力丝）
    this.diorama = new ChristmasDiorama();
    this.boxSpinGroup.add(this.diorama.group);
    this.boxSpinGroup.add(this.diorama.fxGroup);

    const velvetTex = createVelvetDamaskTextures();
    const innerSilkTex = createInnerSilkTextures();
    const ribbonTex = createRibbonTextures();

    // 2. 炫酷不规则 3D 悬浮照片星轨画廊（动态支持 1~36 张照片围绕巨型圣诞树飞舞）
    this.photoOrbit = new FloatingPhotoOrbit({ velvetTextures: velvetTex });
    this.boxSpinGroup.add(this.photoOrbit.group);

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

    // 统一纳管外壳所有实体材质，便于在张掌时严谨切换透明状态与渐隐归零
    this.shellOpaqueMaterials = [
      this.sharedChassisMat,
      this.sharedVelvetMat,
      this.sharedRibbonMat,
      this.sharedGoldTrimMat,
      this.sharedInnerSilkMat,
    ];

    // 3. 共享几何体
    const chassisGeom = createMiteredFaceGeometry(0.996, OUTER_Z, PLATE_THICKNESS);
    const outerVelvetGeom = new THREE.PlaneGeometry(PANEL_SPAN, PANEL_SPAN);
    const outerFoilGeom = new THREE.PlaneGeometry(PANEL_SPAN, PANEL_SPAN);
    const medallionDiscGeom = createMappedMedallionDiscGeometry(0.495, PANEL_SPAN, 64);
    const medallionBezelGeom = new THREE.TorusGeometry(0.504, 0.022, 14, 64);
    const innerMedallionRingGeom = new THREE.TorusGeometry(0.482, 0.008, 10, 64);
    const innerSilkGeom = new THREE.PlaneGeometry(1.64, 1.64);
    const edgeWireGeom = new THREE.EdgesGeometry(chassisGeom, 16);

    this.sharedEdgeMat = new THREE.LineBasicMaterial({
      color: 0xffdf94,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    // 4. 构建六个独立奢华圣诞礼盒外壳面（握拳时严丝合缝，张掌时化作璀璨星光彻底消散）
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

      // (g) 精致香槟金菱格暗纹丝绸内壁（外壳初启化光瞬间呈现精致内衬）
      const innerSilkMesh = new THREE.Mesh(innerSilkGeom, this.sharedInnerSilkMat);
      innerSilkMesh.position.z = INNER_Z - 0.003;
      innerSilkMesh.rotation.y = Math.PI;
      faceGroup.add(innerSilkMesh);

      this.boxSpinGroup.add(faceGroup);
      const normalVec = new THREE.Vector3(...spec.normal);

      this.faces.push({
        faceIndex,
        spec,
        group: faceGroup,
        normal: normalVec,
        baseRot: new THREE.Euler(...spec.rotation),
        foilMat,
        spinDir: faceIndex % 2 === 0 ? 1 : -1,
      });
    }
  }

  /**
   * 礼盒外壳化光消散 / 凝聚归位时的璀璨金色解构星尘火花系统
   */
  _initShellDissolveSparks() {
    const count = 280;
    const basePos = new Float32Array(count * 3);
    const dirs = new Float32Array(count * 3);
    const seeds = new Float32Array(count);
    const sizes = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      // 均匀分布于礼盒 6 个外表面与 12 条金棱上
      const faceIdx = i % 6;
      const spec = FACE_SPECS[faceIdx];
      const u = (Math.random() - 0.5) * 1.92;
      const v = (Math.random() - 0.5) * 1.92;
      let px = 0;
      let py = 0;
      let pz = 0;
      if (spec.axis === '+Z' || spec.axis === '-Z') {
        px = u;
        py = v;
        pz = spec.normal[2] * 1.02;
      } else if (spec.axis === '+X' || spec.axis === '-X') {
        px = spec.normal[0] * 1.02;
        py = v;
        pz = u;
      } else {
        px = u;
        py = spec.normal[1] * 1.02;
        pz = v;
      }

      basePos[i * 3] = px;
      basePos[i * 3 + 1] = py;
      basePos[i * 3 + 2] = pz;

      // 向外喷散方向（法线 + 随机切向扰动）
      const dir = new THREE.Vector3(
        spec.normal[0] + (Math.random() - 0.5) * 0.85,
        spec.normal[1] + (Math.random() - 0.5) * 0.85 + 0.16,
        spec.normal[2] + (Math.random() - 0.5) * 0.85
      ).normalize();
      dirs[i * 3] = dir.x;
      dirs[i * 3 + 1] = dir.y;
      dirs[i * 3 + 2] = dir.z;

      seeds[i] = Math.random();
      sizes[i] = 10.0 + Math.random() * 19.0;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geom.setAttribute('aDir', new THREE.BufferAttribute(dirs, 3));
    geom.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));

    this.dissolveUniforms = {
      uTime: { value: 0 },
      uDissolve: { value: 0 },
      uEnergy: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uColorA: { value: new THREE.Color('#ffdf86') },
      uColorB: { value: new THREE.Color('#fff7dc') },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.dissolveUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aDir;
        attribute float aSeed;
        attribute float aSize;

        uniform float uTime;
        uniform float uDissolve;
        uniform float uEnergy;
        uniform float uPixelRatio;

        varying float vAlpha;
        varying float vTwinkle;
        varying float vMix;

        void main() {
          float t = clamp(uDissolve, 0.0, 1.0);
          // 沿外壳表面向外解构螺旋飞散
          float spread = pow(max(t, 0.0), 0.82) * (1.25 + aSeed * 1.45);
          vec3 p = position * mix(1.0, 1.18, t) + aDir * spread;

          float swirlAng = t * (1.35 + aSeed * 1.4) + uTime * 0.35 * t;
          float c = cos(swirlAng);
          float s = sin(swirlAng);
          p.xz = mat2(c, -s, s, c) * p.xz;
          p.y += sin(uTime * 3.0 + aSeed * 24.0) * 0.12 * t;

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float twinkle = 0.52 + 0.48 * sin(uTime * (8.0 + aSeed * 10.0) + aSeed * 37.0);
          vTwinkle = twinkle;
          vMix = fract(aSeed * 3.17);
          vAlpha = uEnergy * (0.45 + 0.55 * twinkle);

          float depth = max(-mvPosition.z, 1.0);
          float grow = mix(0.6, 1.25, sin(t * 3.14159265));
          gl_PointSize = clamp((aSize * grow * uPixelRatio) * (5.8 / depth), 2.0, 48.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;

        varying float vAlpha;
        varying float vTwinkle;
        varying float vMix;

        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          float core = exp(-d * d * 32.0);
          float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.48;
          float rayH = exp(-abs(uv.y) * 28.0) * (1.0 - smoothstep(0.04, 0.48, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 28.0) * (1.0 - smoothstep(0.04, 0.48, abs(uv.y)));
          float energy = core * 1.35 + halo + (rayH + rayV) * (0.45 + 0.35 * vTwinkle);

          vec3 col = mix(uColorA, uColorB, vMix) * (1.1 + 0.65 * core);
          gl_FragColor = vec4(col, clamp(energy * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.dissolveSparks = new THREE.Points(geom, mat);
    this.dissolveSparks.frustumCulled = false;
    this.dissolveSparks.visible = false;
    this.boxSpinGroup.add(this.dissolveSparks);
  }

  /**
   * 开箱破壳瞬间的「高潮演出」：礼盒缝隙透出的暖金光潮 + 水平扩张双层星尘冲击波纹
   */
  _initUnboxRevealFx() {
    this._unboxWaveTriggered = false;
    this._unboxWaveLife = 0;
    this._unboxWaveDuration = 1.15;

    const glowTex = createSoftGlowTexture();
    this.unboxGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffd782,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.unboxGlowSprite = new THREE.Sprite(this.unboxGlowMat);
    this.unboxGlowSprite.visible = false;
    this.boxSpinGroup.add(this.unboxGlowSprite);

    this.unboxWaveGroup = new THREE.Group();
    this.unboxWaveGroup.visible = false;
    this.boxSpinGroup.add(this.unboxWaveGroup);

    this.unboxWaveMatA = new THREE.MeshBasicMaterial({
      color: 0xffe4a0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.unboxWaveRingA = new THREE.Mesh(new THREE.TorusGeometry(0.95, 0.022, 10, 84), this.unboxWaveMatA);
    this.unboxWaveRingA.rotation.x = Math.PI / 2;
    this.unboxWaveGroup.add(this.unboxWaveRingA);

    this.unboxWaveMatB = new THREE.MeshBasicMaterial({
      color: 0xffc664,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.unboxWaveRingB = new THREE.Mesh(new THREE.TorusGeometry(0.76, 0.014, 10, 72), this.unboxWaveMatB);
    this.unboxWaveRingB.rotation.set(Math.PI / 2 + 0.24, 0.18, 0);
    this.unboxWaveGroup.add(this.unboxWaveRingB);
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
        this._tapPointerId = e.pointerId;
        this._tapStartX = e.clientX;
        this._tapStartY = e.clientY;
        this._tapStartTime = performance.now();
        this._tapMaxMove = 0;
        this._tapMultiTouch = false;
        this.canvas.classList.add('dragging');
      } else if (this.activePointers.size >= 2) {
        this.isPinching = true;
        this.isDragging = false;
        this._tapMultiTouch = true;
        this.canvas.classList.remove('dragging');
        this.lastPinchDistance = this._getPinchDistance();
      }
    };

    this._onPointerMove = (e) => {
      // 桌面悬停在展开态悬浮照片上时，轻柔切换 pointer 手型提示可点击聚焦
      if (!this.activePointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse' && this.photoOrbit) {
          if (this.currentOpenness >= 0.45) {
            const now = performance.now();
            if (now - this._lastHoverCheckAt > 65) {
              this._lastHoverCheckAt = now;
              const hit = this._pickOrbitPhotoAtClient(e.clientX, e.clientY);
              this.photoOrbit.setHoveredCard(hit);
              this.canvas.style.cursor = hit >= 0 ? 'pointer' : '';
            }
          } else {
            this.photoOrbit.setHoveredCard(-1);
            if (this.canvas.style.cursor) this.canvas.style.cursor = '';
          }
        }
        return;
      }

      this.activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

      if (e.pointerId === this._tapPointerId) {
        const moveDist = Math.hypot(e.clientX - this._tapStartX, e.clientY - this._tapStartY);
        if (moveDist > this._tapMaxMove) this._tapMaxMove = moveDist;
      }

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

      // 短点击（位移 < 6px 且时长 < 300ms）触发悬浮照片拉近聚焦特写 / 再次点击或点空白丝滑归位
      if (
        e.type === 'pointerup' &&
        e.pointerId === this._tapPointerId &&
        !this._tapMultiTouch &&
        this.activePointers.size === 0 &&
        this._tapMaxMove < 6 &&
        performance.now() - this._tapStartTime < 300 &&
        this.currentOpenness >= 0.45
      ) {
        this._handlePhotoTap(e.clientX, e.clientY);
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
        this._tapPointerId = null;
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
      const w = Math.max(this.canvas?.clientWidth || window.innerWidth || 0, 0);
      const h = Math.max(this.canvas?.clientHeight || window.innerHeight || 0, 0);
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
      if (this.dissolveUniforms) {
        this.dissolveUniforms.uPixelRatio.value = dpr;
      }
    };

    this._onContextLost = (e) => {
      e.preventDefault();
      this._contextLost = true;
      console.warn('[CubeScene] WebGL 渲染上下文丢失（webglcontextlost）');
      this.onContextLost?.();
    };

    this._onContextRestored = () => {
      this._contextLost = false;
      console.info('[CubeScene] WebGL 渲染上下文已恢复（webglcontextrestored）');
      this._onResize();
      this.onContextRestored?.();
    };

    this.canvas.addEventListener('pointerdown', this._onPointerDown);
    window.addEventListener('pointermove', this._onPointerMove);
    window.addEventListener('pointerup', this._onPointerUp);
    window.addEventListener('pointercancel', this._onPointerUp);
    this.canvas.addEventListener('wheel', this._onWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this._onDoubleClick);
    this.canvas.addEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.addEventListener('webglcontextrestored', this._onContextRestored, false);
    window.addEventListener('resize', this._onResize);
    window.addEventListener('orientationchange', this._onResize);
    window.visualViewport?.addEventListener('resize', this._onResize);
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
    for (const face of this.faces) {
      face.foilMat.color.copy(p.foilWarm).lerp(p.foilIce, mix);
      face.foilMat.emissive.copy(p.foilEmissiveWarm).lerp(p.foilEmissiveIce, mix);
    }

    if (this.dissolveUniforms) {
      this.dissolveUniforms.uColorA.value.set('#ffdf86').lerp(new THREE.Color('#74eeff'), mix);
      this.dissolveUniforms.uColorB.value.set('#fff7dc').lerp(new THREE.Color('#edfaff'), mix);
    }
    if (this.unboxGlowMat) {
      this.unboxGlowMat.color.set('#ffd782').lerp(new THREE.Color('#7ceeff'), mix);
      this.unboxWaveMatA.color.set('#ffe4a0').lerp(new THREE.Color('#bdf6ff'), mix);
      this.unboxWaveMatB.color.set('#ffc664').lerp(new THREE.Color('#66d8ff'), mix);
    }
    this.keyLight.color.copy(p.keyWarm).lerp(p.keyIce, mix);
    this.rimLight.color.copy(p.rimWarm).lerp(p.rimIce, mix);
    this.fillLight.color.copy(p.fillWarm).lerp(p.fillIce, mix);
    this.scene.fog.color.copy(p.fogWarm).lerp(p.fogIce, mix);

    this.diorama.setThemeMix(mix);
    this.photoOrbit?.setThemeMix(mix);
    this.atmosphere.setThemeMix(mix);
    this.fireworks.setThemeMix(mix);
    this.magicWand.setThemeMix(mix);
  }

  _pickOrbitPhotoAtClient(clientX, clientY) {
    if (!this.photoOrbit || this.currentOpenness < 0.45) return -1;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return -1;
    this._ndc.set(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this._raycaster.setFromCamera(this._ndc, this.camera);
    const hits = this._raycaster.intersectObjects(this.photoOrbit.getInteractiveMeshes(), false);
    if (!hits || hits.length === 0) return -1;
    const idx = hits[0].object?.userData?.cardIndex;
    return Number.isInteger(idx) ? idx : -1;
  }

  _handlePhotoTap(clientX, clientY) {
    if (!this.photoOrbit) return;
    const hitIndex = this._pickOrbitPhotoAtClient(clientX, clientY);
    const currentFocus = this.photoOrbit.getFocusedIndex();

    if (hitIndex >= 0) {
      if (hitIndex === currentFocus) {
        this.photoOrbit.setFocusedCard(-1);
        this.onPhotoFocusChange?.(-1, false);
      } else {
        this.photoOrbit.setFocusedCard(hitIndex);
        this.idlePauseUntil = performance.now() + 2600;
        this.onPhotoFocusChange?.(hitIndex, true);
      }
    } else if (currentFocus >= 0) {
      this.photoOrbit.setFocusedCard(-1);
      this.onPhotoFocusChange?.(-1, false);
    }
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
    if (this.photoOrbit && this.photoOrbit.getFocusedIndex() >= 0) {
      this.photoOrbit.setFocusedCard(-1);
      this.onPhotoFocusChange?.(-1, false);
    }
  }

  setTargetOpenness(value) {
    const next = THREE.MathUtils.clamp(value, 0, 1);
    if (next < 0.35 && this.photoOrbit && this.photoOrbit.getFocusedIndex() >= 0) {
      this.photoOrbit.setFocusedCard(-1);
      this.onPhotoFocusChange?.(-1, false);
    }
    this.targetOpenness = next;
  }

  /**
   * 动态设置整条 3D 悬浮照片星轨（支持 1 ~ 36 张；传空数组则展示 6 张默认圣诞艺术插画）
   */
  setOrbitPhotos(items, options = {}) {
    this.photoOrbit?.setPhotos(items, options);
  }

  /**
   * 仅热更新单张星轨卡片的图像或寄语
   */
  updateOrbitPhoto(cardIndex, imageSourceOrNull, options = {}) {
    this.photoOrbit?.updateSinglePhoto(cardIndex, imageSourceOrNull, options);
  }

  /**
   * 兼容旧接口别名
   */
  setFacePhoto(faceIndex, imageSourceOrNull, options = {}) {
    this.updateOrbitPhoto(faceIndex, imageSourceOrNull, options);
  }

  focusOrbitPhoto(cardIndex) {
    if (!this.photoOrbit) return false;
    const changed = this.photoOrbit.setFocusedCard(cardIndex);
    if (changed) {
      const next = this.photoOrbit.getFocusedIndex();
      this.onPhotoFocusChange?.(next, next >= 0);
    }
    return changed;
  }

  getFocusedPhotoIndex() {
    return this.photoOrbit ? this.photoOrbit.getFocusedIndex() : -1;
  }

  getPhotoCount() {
    return this.photoOrbit ? this.photoOrbit.getCardCount() : 0;
  }

  getVisibleShellCount() {
    let count = 0;
    for (const face of this.faces) {
      if (face.group.visible) count += 1;
    }
    return count;
  }

  getDioramaScale() {
    return this.diorama ? this.diorama.currentScale : 0;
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

    this.fireworks.trigger(worldOrigin, intensity, this.camera);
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
    this.photoOrbit?.triggerGust(dir, clampedStrength);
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

    this.fireworks.trigger(leftPos, 1.28, this.camera);
    this._burstTimers.push(
      window.setTimeout(() => {
        this.fireworks.trigger(rightPos, 1.28, this.camera);
        this.diorama.pulseMagic(1.25);
      }, 170)
    );
    this._burstTimers.push(
      window.setTimeout(() => {
        this.fireworks.trigger(apexPos, 1.45, this.camera);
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
    this.camera.lookAt(0, this._lookAtY, 0);
  }
  update(rawDt) {
    if (this._contextLost) return;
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

    // 4. 镜头自适应呼吸拉远：随圣诞树成长放大与多照片星轨舒展自动拉远镜头，确保完整框住大树与全部悬浮照片
    const openEase = THREE.MathUtils.smoothstep(open, 0.0, 1.0);
    const openDistBoost = this._computeOpenDistanceBoost(window.innerWidth, window.innerHeight) * openEase;
    const effectiveTargetDistance = this.targetDistance + openDistBoost;
    this._lookAtY = THREE.MathUtils.lerp(0.04, 0.09, openEase);

    this.currentYaw = expSmooth(this.currentYaw, this.targetYaw, 9.5, dt);
    this.currentPitch = expSmooth(this.currentPitch, this.targetPitch, 9.5, dt);
    this.currentDistance = expSmooth(
      this.currentDistance,
      effectiveTargetDistance,
      this.handZoomActive ? 8.5 : 5.8,
      dt
    );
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

    // 5. 核心外壳化光消散演出：
    //    - open < 0.02：严丝合缝纯不透明深酒红丝绒礼盒（transparent=false, depthWrite=true）
    //    - 0.02 <= open < 0.54：六面外壳优雅加速弹开、轻盈自旋微缩（1.0 -> 0.72）并平滑渐隐化光（opacity 1 -> 0）
    //    - open >= 0.54：直接设置全部 6 个外壳 visible = false 彻底隐身，舞台零遮挡零残留！
    const wantTransparent = open >= SHELL_DISSOLVE_START;
    if (wantTransparent !== this._shellTransparent) {
      this._shellTransparent = wantTransparent;
      for (const mat of this.shellOpaqueMaterials) {
        mat.transparent = wantTransparent;
        mat.depthWrite = !wantTransparent;
        mat.needsUpdate = true;
      }
      for (const face of this.faces) {
        face.foilMat.depthWrite = !wantTransparent;
        face.foilMat.alphaTest = wantTransparent ? 0.004 : 0.04;
        face.foilMat.needsUpdate = true;
      }
    }

    const shellHidden = open >= SHELL_HIDE_THRESHOLD;
    if (shellHidden) {
      for (let i = 0; i < this.faces.length; i++) {
        this.faces[i].group.visible = false;
      }
    } else if (!wantTransparent) {
      // 完全合拢状态：重置全部材质与刚体位姿，确保 45° 斜切礼盒严丝合缝
      for (const mat of this.shellOpaqueMaterials) {
        mat.opacity = 1.0;
      }
      this.sharedInnerSilkMat.emissiveIntensity = 0.06;
      this.sharedEdgeMat.opacity = 0.20;
      for (let i = 0; i < this.faces.length; i++) {
        const face = this.faces[i];
        face.group.visible = true;
        face.group.position.set(0, 0, 0);
        face.group.rotation.copy(face.baseRot);
        face.group.scale.setScalar(1.0);
        face.foilMat.opacity = 1.0;
        face.foilMat.emissiveIntensity = 0.28;
      }
    } else {
      // 化光消散过渡期（openness: 0.02 -> 0.54）
      const shellFade = THREE.MathUtils.smoothstep(open, SHELL_DISSOLVE_START, SHELL_DISSOLVE_END);
      const shellOpacity = Math.max(0, 1.0 - Math.pow(shellFade, 1.12));
      const shellScale = THREE.MathUtils.lerp(1.0, 0.72, shellFade);

      for (const mat of this.shellOpaqueMaterials) {
        mat.opacity = shellOpacity;
      }
      this.sharedInnerSilkMat.emissiveIntensity = (0.08 + shellFade * 0.28) * shellOpacity;
      this.sharedEdgeMat.opacity = (0.24 + shellFade * 0.62) * shellOpacity;

      for (let i = 0; i < this.faces.length; i++) {
        const face = this.faces[i];
        const { spec, group, normal, baseRot, spinDir } = face;
        group.visible = true;

        // 带着轻盈张力向外加速弹开 + 微缩 + 优雅自旋
        const burstDist = Math.pow(shellFade, 0.78) * MAX_SHELL_BURST_DIST * spec.distMul;
        const arcFloat = Math.sin(shellFade * Math.PI) * 0.08;
        group.position.copy(normal).multiplyScalar(burstDist + arcFloat);
        group.scale.setScalar(shellScale);

        const spinAmt = shellFade * 0.42 * spinDir;
        if (spec.role === 'top') {
          group.rotation.set(baseRot.x - 0.22 * shellFade, baseRot.y + spinAmt * 0.85, baseRot.z + spinAmt * 0.45);
        } else if (spec.role === 'bottom') {
          group.rotation.set(baseRot.x + 0.12 * shellFade, baseRot.y - spinAmt * 0.6, baseRot.z);
        } else {
          group.rotation.set(baseRot.x + 0.20 * shellFade, baseRot.y + spinAmt * 0.55, baseRot.z + spinAmt * 0.35);
        }

        face.foilMat.opacity = shellOpacity;
        face.foilMat.emissiveIntensity = (0.30 + shellFade * 0.85) * shellOpacity;
      }
    }

    // 5b. 外壳解构星尘火花（在化光消散与重新凝聚瞬间璀璨绽放）
    const openSpeed = Math.abs(open - this._prevOpenness) / dt;
    this._prevOpenness = open;
    this._dissolveVelocityEnergy = expSmooth(
      this._dissolveVelocityEnergy,
      Math.min(1.0, openSpeed * 0.45),
      6.5,
      dt
    );
    const sparkBand = THREE.MathUtils.smoothstep(open, 0.015, 0.16) * (1.0 - THREE.MathUtils.smoothstep(open, 0.42, 0.68));
    const sparkEnergy = Math.min(1.25, sparkBand * (0.82 + this._dissolveVelocityEnergy * 0.65));
    this.dissolveSparks.visible = sparkEnergy > 0.005;
    if (this.dissolveSparks.visible) {
      this.dissolveUniforms.uTime.value = this.elapsed;
      this.dissolveUniforms.uDissolve.value = THREE.MathUtils.smoothstep(open, 0.02, 0.62);
      this.dissolveUniforms.uEnergy.value = sparkEnergy;
    }
    // 5c. 开箱破壳瞬间金色缝隙光潮与星尘扩散波纹（在 open 跨过 0.14 时触发一次，完全合拢后复位）
    if (open < 0.05) {
      this._unboxWaveTriggered = false;
    } else if (!this._unboxWaveTriggered && open >= 0.14) {
      this._unboxWaveTriggered = true;
      this._unboxWaveLife = 0.0001;
      this.unboxWaveGroup.visible = true;
      this.diorama.pulseMagic(0.68);
      this.bloomPulse = Math.max(this.bloomPulse, 0.08);
    }

    if (this.unboxGlowSprite) {
      const seamGlow =
        THREE.MathUtils.smoothstep(open, 0.015, 0.22) *
        (1.0 - THREE.MathUtils.smoothstep(open, 0.26, 0.54));
      this.unboxGlowSprite.visible = seamGlow > 0.005;
      if (this.unboxGlowSprite.visible) {
        this.unboxGlowMat.opacity = seamGlow * 0.52;
        const gScale = 1.65 + open * 3.1;
        this.unboxGlowSprite.scale.set(gScale, gScale, 1);
      }
    }

    if (this._unboxWaveLife > 0 && this.unboxWaveGroup) {
      this._unboxWaveLife += dt;
      if (this._unboxWaveLife >= this._unboxWaveDuration) {
        this._unboxWaveLife = 0;
        this.unboxWaveGroup.visible = false;
        this.unboxWaveMatA.opacity = 0;
        this.unboxWaveMatB.opacity = 0;
      } else {
        const wt = this._unboxWaveLife / this._unboxWaveDuration;
        const easeW = 1 - Math.pow(1 - wt, 2.6);
        const fadeW = Math.pow(1 - wt, 1.55);
        this.unboxWaveRingA.scale.setScalar(0.85 + easeW * 3.15);
        this.unboxWaveRingB.scale.setScalar(0.75 + easeW * 2.55);
        this.unboxWaveRingB.rotation.z = wt * 1.4;
        this.unboxWaveGroup.position.y = easeW * 0.36;
        this.unboxWaveMatA.opacity = fadeW * 0.72;
        this.unboxWaveMatB.opacity = fadeW * 0.55;
      }
    }

    // 6. 更新炫酷不规则 3D 悬浮照片星轨（破壳螺旋飞出 + 公转波浪悬浮 + 点击特写飞行）
    this.photoOrbit.update(this.elapsed, dt, open, this.camera);

    // 7. 更新巨型圣诞树奇境（2.08× 成长绽放 + 双螺旋流光星带 + 引力丝连接悬浮照片）
    this.diorama.update(this.elapsed, dt, open, this.photoOrbit.getAnchors());

    // 8. 更新 3D 圣诞星尘礼花与食指魔法棒（传入相机供 3D 连续丝带光轨面向视角），并将风场传递给飘雪氛围系统
    this.fireworks.update(this.elapsed, dt);
    this.magicWand.update(this.elapsed, dt, this.camera);
    this.atmosphere.setMagicWandField(this.magicWand.getWorldPosition(), this.magicWand.getStrength());
    // 9. 更新 360° 极光雪夜氛围（穹顶极光、3D 六瓣雪花、霜雪星阵、远景 Bokeh）
    this.atmosphere.update(this.elapsed, dt, open);

    // 动态微调 Bloom 强度（阈值 1.12，基础 0.18~0.22，盛典爆发峰值 <= 0.38，星空深邃、树身与照片始终清晰锐利）
    this.bloomPulse *= Math.exp(-2.8 * dt);
    if (this.bloomPulse < 0.002) this.bloomPulse = 0;
    if (this.usePostProcessing && this.composer) {
      if (this.bloomPass) {
        this.bloomPass.strength = 0.18 + open * 0.04 + this.bloomPulse;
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
    this.canvas.removeEventListener('webglcontextlost', this._onContextLost, false);
    this.canvas.removeEventListener('webglcontextrestored', this._onContextRestored, false);
    window.removeEventListener('resize', this._onResize);
    window.removeEventListener('orientationchange', this._onResize);
    window.visualViewport?.removeEventListener('resize', this._onResize);
    for (const face of this.faces) {
      face.foilMat?.dispose();
    }
    this.dissolveSparks?.geometry?.dispose();
    this.dissolveSparks?.material?.dispose();
    this.photoOrbit?.dispose();
    this.fireworks?.dispose();
    this.magicWand?.dispose();
    this.envRenderTarget?.dispose();
    this.composer?.dispose();
    this.renderer.dispose();
  }
}
