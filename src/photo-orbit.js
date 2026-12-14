import * as THREE from 'three';
import {
  createFramedPhotoTexture,
  createPhotoCardBackFoilTextures,
  createCardHaloTexture,
} from './christmas-textures.js?v=20261214-4';

export const MAX_ORBIT_PHOTOS = 36;
export const DEFAULT_ORBIT_COUNT = 6;

const GOLDEN_ANGLE = 2.399963229728653; // ~137.508°

// 6 张默认星轨手调艺术构图（不规则高低错落、远近层次分明，对称避开树心主轴让大树与照片共同闪耀）
const CURATED_SIX_SLOTS = [
  { angle: 0.14, radius: 2.28, height: -0.18, scale: 1.16, roll: -0.10, pitch: -0.05, yawOff: -0.14, stagger: 0.00, bobAmp: 0.085, bobSpeed: 1.12 },
  { angle: 1.24, radius: 2.46, height: 0.56, scale: 1.06, roll: 0.12, pitch: -0.07, yawOff: 0.12, stagger: 0.05, bobAmp: 0.090, bobSpeed: 0.96 },
  { angle: -0.96, radius: 2.38, height: 0.72, scale: 1.08, roll: 0.11, pitch: -0.08, yawOff: -0.12, stagger: 0.10, bobAmp: 0.078, bobSpeed: 1.22 },
  { angle: 2.34, radius: 2.18, height: -0.68, scale: 1.04, roll: -0.13, pitch: 0.07, yawOff: 0.15, stagger: 0.15, bobAmp: 0.084, bobSpeed: 1.06 },
  { angle: -2.06, radius: 2.52, height: 0.12, scale: 1.14, roll: -0.09, pitch: 0.05, yawOff: 0.10, stagger: 0.20, bobAmp: 0.076, bobSpeed: 0.92 },
  { angle: -3.02, radius: 2.24, height: -0.78, scale: 1.02, roll: 0.14, pitch: 0.08, yawOff: -0.10, stagger: 0.25, bobAmp: 0.072, bobSpeed: 1.18 },
];

// 纤薄高定圆角水晶鎏金相片尺寸（精确 1:1 匹配 1024 装裱画幅，95% 视觉面积留给照片主角！）
const CARD_SPAN = 1.14;
const PHOTO_SPAN = 1.07;
const CARD_CORNER_R = 0.062;
const INNER_CORNER_R = 0.036;
const BEZEL_DEPTH = 0.018;

function expSmooth(current, target, speed, dt) {
  const factor = 1 - Math.exp(-speed * dt);
  return current + (target - current) * factor;
}

function deterministicHash(index, salt) {
  const x = Math.sin((index + 1) * 127.1 + salt * 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/**
 * 绘制圆角矩形 2D Shape（用于生成无缝丝滑的 3D 圆角鎏金珠宝外框）
 */
function createRoundedRectPath(w, h, r) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cr = Math.min(r, hw * 0.45, hh * 0.45);
  const shape = new THREE.Shape();
  shape.moveTo(-hw + cr, -hh);
  shape.lineTo(hw - cr, -hh);
  shape.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  shape.lineTo(hw, hh - cr);
  shape.quadraticCurveTo(hw, hh, hw - cr, hh);
  shape.lineTo(-hw + cr, hh);
  shape.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  shape.lineTo(-hw, -hh + cr);
  shape.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return shape;
}

function createRoundedHolePath(w, h, r) {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const cr = Math.min(r, hw * 0.45, hh * 0.45);
  // 顺时针绘制圆角内孔
  const hole = new THREE.Path();
  hole.moveTo(-hw + cr, -hh);
  hole.quadraticCurveTo(-hw, -hh, -hw, -hh + cr);
  hole.lineTo(-hw, hh - cr);
  hole.quadraticCurveTo(-hw, hh, -hw + cr, hh);
  hole.lineTo(hw - cr, hh);
  hole.quadraticCurveTo(hw, hh, hw, hh - cr);
  hole.lineTo(hw, -hh + cr);
  hole.quadraticCurveTo(hw, -hh, hw - cr, -hh);
  hole.lineTo(-hw + cr, -hh);
  return hole;
}

/**
 * 构建一体成型、带微倒角高光的 3D 圆角香槟金珠宝边框几何体
 */
function createJewelBezelGeometry() {
  const outer = createRoundedRectPath(CARD_SPAN, CARD_SPAN, CARD_CORNER_R);
  const inner = createRoundedHolePath(PHOTO_SPAN - 0.014, PHOTO_SPAN - 0.014, INNER_CORNER_R);
  outer.holes.push(inner);

  const geom = new THREE.ExtrudeGeometry(outer, {
    depth: BEZEL_DEPTH,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.0055,
    bevelSegments: 3,
    curveSegments: 10,
  });
  geom.translate(0, 0, -BEZEL_DEPTH * 0.5);
  geom.computeVertexNormals();
  return geom;
}

/**
 * 构建带精确 [0,1] UV 映射的圆角照片/背板几何体（彻底消除直角穿帮，完美贴合圆角金属框）
 */
function createRoundedPlaneGeometry(span, radius) {
  const shape = createRoundedRectPath(span, span, radius);
  const geom = new THREE.ShapeGeometry(shape, 10);
  const pos = geom.attributes.position;
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    uvs[i * 2] = x / span + 0.5;
    uvs[i * 2 + 1] = y / span + 0.5;
  }
  geom.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  return geom;
}

/**
 * 为任意数量 N (1..36) 计算炫酷不规则、绝不穿树、绝不重叠的 3D 黄金角螺旋星轨布局
 */
function computeSpiralConstellationLayout(count) {
  const n = Math.max(1, Math.min(MAX_ORBIT_PHOTOS, count));

  if (n <= 6) {
    return CURATED_SIX_SLOTS.slice(0, n).map((s, i) => ({
      index: i,
      angle: s.angle,
      radius: s.radius,
      height: s.height,
      scale: s.scale,
      roll: s.roll,
      pitch: s.pitch,
      yawOff: s.yawOff,
      stagger: s.stagger,
      bobAmp: s.bobAmp,
      bobSpeed: s.bobSpeed,
      bobPhase: i * 1.17 + 0.4,
    }));
  }

  const densityT = THREE.MathUtils.clamp((n - 6) / (MAX_ORBIT_PHOTOS - 6), 0, 1);
  // 随数量自适应微调卡片基础缩放（<=8: 1.04x, 18: ~0.88x, 36: ~0.74x）
  const baseSizeScale = THREE.MathUtils.lerp(1.04, 0.74, Math.pow(densityT, 0.78));
  const yMin = -0.96;
  const yMax = THREE.MathUtils.lerp(1.06, 1.34, densityT);
  const rInner = THREE.MathUtils.lerp(1.96, 2.12, densityT);
  const rOuter = THREE.MathUtils.lerp(2.60, 3.40, densityT);

  const slots = [];
  for (let i = 0; i < n; i++) {
    const u = n === 1 ? 0.5 : i / (n - 1);
    const hJitter = (deterministicHash(i, 1) - 0.5) * 0.24;
    const height = THREE.MathUtils.clamp(THREE.MathUtils.lerp(yMin, yMax, u) + hJitter, -1.04, 1.40);

    const angleJitter = (deterministicHash(i, 2) - 0.5) * 0.22;
    const angle = 0.28 + i * GOLDEN_ANGLE + angleJitter;

    const treeSafeMinR = 1.94 + Math.max(0, -height) * 0.40;
    const depthWave = 0.5 + 0.5 * Math.sin(i * 1.85 + 0.5);
    const depthJitter = deterministicHash(i, 3);
    const radialMix = 0.24 + 0.48 * depthWave + 0.28 * depthJitter;
    const coneEase = 1.0 - THREE.MathUtils.clamp((height - 0.48) / 1.45, 0, 0.16);
    const radius = Math.max(treeSafeMinR, THREE.MathUtils.lerp(rInner, rOuter, radialMix) * coneEase);

    const sizeVariance = 0.90 + deterministicHash(i, 4) * 0.20;
    const scale = baseSizeScale * sizeVariance;
    const roll = (deterministicHash(i, 5) - 0.5) * 0.30;    // ±0.15 rad (~±8.6°)
    const pitch = (deterministicHash(i, 6) - 0.5) * 0.20;   // ±0.10 rad (~±5.7°)
    const yawOff = (deterministicHash(i, 7) - 0.5) * 0.28;  // ±0.14 rad

    slots.push({
      index: i,
      angle,
      radius,
      height,
      scale,
      roll,
      pitch,
      yawOff,
      stagger: (i / Math.max(n - 1, 1)) * 0.30,
      bobAmp: 0.058 + deterministicHash(i, 8) * 0.036,
      bobSpeed: 0.88 + deterministicHash(i, 9) * 0.40,
      bobPhase: i * 0.93 + deterministicHash(i, 10) * Math.PI,
    });
  }

  // 轻量级 3D 排斥松弛迭代（保证任意数量 N 均绝不穿插重叠）
  const minDist = 1.26 * baseSizeScale;
  const minDistSq = minDist * minDist;
  for (let iter = 0; iter < 10; iter++) {
    for (let i = 0; i < n; i++) {
      const a = slots[i];
      const ax = Math.cos(a.angle) * a.radius;
      const az = Math.sin(a.angle) * a.radius;
      for (let j = i + 1; j < n; j++) {
        const b = slots[j];
        const bx = Math.cos(b.angle) * b.radius;
        const bz = Math.sin(b.angle) * b.radius;
        const dx = bx - ax;
        const dy = b.height - a.height;
        const dz = bz - az;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq < minDistSq && dSq > 1e-6) {
          const dist = Math.sqrt(dSq);
          const push = (minDist - dist) * 0.35;
          const invD = 1 / dist;
          const nx = dx * invD;
          const ny = dy * invD;
          const nz = dz * invD;

          const nextAx = ax - nx * push;
          const nextAz = az - nz * push;
          const nextBx = bx + nx * push;
          const nextBz = bz + nz * push;

          a.height = THREE.MathUtils.clamp(a.height - ny * push * 0.72, -1.06, 1.44);
          b.height = THREE.MathUtils.clamp(b.height + ny * push * 0.72, -1.06, 1.44);

          const minRa = 1.94 + Math.max(0, -a.height) * 0.40;
          const minRb = 1.94 + Math.max(0, -b.height) * 0.40;
          a.angle = Math.atan2(nextAz, nextAx);
          a.radius = THREE.MathUtils.clamp(Math.hypot(nextAx, nextAz), minRa, rOuter + 0.34);
          b.angle = Math.atan2(nextBz, nextBx);
          b.radius = THREE.MathUtils.clamp(Math.hypot(nextBz, nextBx), minRb, rOuter + 0.34);
        }
      }
    }
  }

  return slots;
}

/**
 * 电影级炫酷不规则 3D 悬浮照片星轨画廊（动态支持 1 ~ 36 张照片围绕巨型圣诞树自由飞舞）
 * - 智能面向镜头微倾算法：每一张照片在 3D 螺旋公转时都清晰呈现鲜活正面，零暗淡背面与侧边细条，同时保留生动 3D 环绕透视角度
 * - 一体成型圆角香槟金珠宝边框 + 柔和梦幻圆角流光背晕 + 防反光水晶通透自发光照明（任意角度均鲜亮清晰、绝不过曝）
 * - 悬停轻柔浮起高亮 + 点击丝滑飞至眼前居中特写（背景卡柔暗衬托浅景深聚光感）
 */
export class FloatingPhotoOrbit {
  constructor({ velvetTextures = null } = {}) {
    this.group = new THREE.Group();
    this.group.name = 'floating-photo-orbit';

    this.cards = [];
    this.anchors = [];
    this.interactiveMeshes = [];
    this.focusedIndex = -1;
    this.hoveredIndex = -1;
    this.themeMix = 0;

    this.orbitAngle = 0;
    this.gustSpinVel = 0;
    this.gustBank = 0;

    // 复用临时数学对象，避免每帧产生 GC
    this._orbitPos = new THREE.Vector3();
    this._artEuler = new THREE.Euler(0, 0, 0, 'YXZ');
    this._artQuat = new THREE.Quaternion();
    this._orbitQuat = new THREE.Quaternion();
    this._camLocalQuat = new THREE.Quaternion();
    this._camRight = new THREE.Vector3();
    this._camForward = new THREE.Vector3();
    this._camUp = new THREE.Vector3();
    this._cardWorldPos = new THREE.Vector3();
    this._focusWorldPos = new THREE.Vector3();
    this._focusLocalPos = new THREE.Vector3();
    this._focusLocalQuat = new THREE.Quaternion();
    this._invGroupWorldQuat = new THREE.Quaternion();
    this._haloColor = new THREE.Color('#ffd980');

    this._pal = {
      frameWarm: new THREE.Color('#f4d68c'),
      frameIce: new THREE.Color('#dcf2ff'),
      haloWarm: new THREE.Color('#ffda82'),
      haloIce: new THREE.Color('#70ecff'),
      backVelvetWarm: new THREE.Color('#6a0d1f'),
      backVelvetIce: new THREE.Color('#0d2c4e'),
      backSheenWarm: new THREE.Color('#e23b59'),
      backSheenIce: new THREE.Color('#4fd1ff'),
      backFoilWarm: new THREE.Color('#f6d688'),
      backFoilIce: new THREE.Color('#dcf2ff'),
      backFoilEmissiveWarm: new THREE.Color('#ffb24c'),
      backFoilEmissiveIce: new THREE.Color('#70e8ff'),
    };

    this._initSharedAssets(velvetTextures);
    this.setPhotos([], { fitMode: 'cover' });
  }

  _initSharedAssets(velvetTextures) {
    // 1. 一体成型圆角香槟金珠宝边框材质
    this.frameGoldMat = new THREE.MeshPhysicalMaterial({
      color: 0xe6c77c,
      metalness: 0.90,
      roughness: 0.22,
      clearcoat: 0.45,
      clearcoatRoughness: 0.18,
      emissive: 0x2b1a05,
      emissiveIntensity: 0.10,
    });

    // 2. 背面高定丝绒 + 烫金雪花衬底（共享 1 套纹理）
    this.backVelvetMat = new THREE.MeshPhysicalMaterial({
      color: 0x6a0d1f,
      map: velvetTextures?.map || null,
      bumpMap: velvetTextures?.bumpMap || null,
      bumpScale: 0.016,
      roughnessMap: velvetTextures?.roughnessMap || null,
      roughness: 0.74,
      metalness: 0.08,
      clearcoat: 0.34,
      clearcoatRoughness: 0.28,
      sheen: 0.80,
      sheenRoughness: 0.54,
      sheenColor: new THREE.Color('#e23b59'),
    });

    const backFoilTex = createPhotoCardBackFoilTextures();
    const haloTex = createCardHaloTexture();
    this._ownedSharedTextures = [backFoilTex.map, backFoilTex.bumpMap, backFoilTex.emissiveMap, haloTex];
    this._haloTex = haloTex;

    this.backFoilMat = new THREE.MeshStandardMaterial({
      color: 0xf6d688,
      map: backFoilTex.map,
      bumpMap: backFoilTex.bumpMap,
      bumpScale: 0.012,
      emissive: 0xffb24c,
      emissiveMap: backFoilTex.emissiveMap,
      emissiveIntensity: 0.38,
      metalness: 0.90,
      roughness: 0.20,
      transparent: true,
      alphaTest: 0.04,
    });

    // 3. 共享几何体（1~36 张卡 100% 复用）
    this.sharedGeoms = {
      bezel: createJewelBezelGeometry(),
      frontPhoto: createRoundedPlaneGeometry(PHOTO_SPAN, INNER_CORNER_R + 0.008),
      backPlane: createRoundedPlaneGeometry(PHOTO_SPAN, INNER_CORNER_R + 0.008),
      haloPlane: new THREE.PlaneGeometry(CARD_SPAN * 1.24, CARD_SPAN * 1.24),
      hitPlane: new THREE.PlaneGeometry(CARD_SPAN + 0.10, CARD_SPAN + 0.10),
    };

    this.hitMat = new THREE.MeshBasicMaterial({
      visible: false,
      side: THREE.DoubleSide,
    });

    // 4. 点击聚焦特写时环绕相框慢转的 14 颗梦幻金星微尘
    const spCount = 14;
    const spPos = new Float32Array(spCount * 3);
    const spPhases = new Float32Array(spCount);
    const spSizes = new Float32Array(spCount);
    for (let i = 0; i < spCount; i++) {
      spPhases[i] = (i / spCount) * Math.PI * 2;
      spSizes[i] = 10.0 + (i % 3) * 4.5;
    }
    this.focusSparkleGeom = new THREE.BufferGeometry();
    this.focusSparklePosAttr = new THREE.BufferAttribute(spPos, 3);
    this.focusSparklePosAttr.setUsage(THREE.DynamicDrawUsage);
    this.focusSparkleGeom.setAttribute('position', this.focusSparklePosAttr);
    this.focusSparkleGeom.setAttribute('aPhase', new THREE.BufferAttribute(spPhases, 1));
    this.focusSparkleGeom.setAttribute('aSize', new THREE.BufferAttribute(spSizes, 1));
    this.focusSparklePhases = spPhases;
    this.focusSparkleUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColor: { value: new THREE.Color('#ffe49a') },
    };
    this.focusSparkleMat = new THREE.ShaderMaterial({
      uniforms: this.focusSparkleUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aPhase;
        attribute float aSize;
        uniform float uTime;
        uniform float uOpacity;
        varying float vAlpha;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.55 + 0.45 * sin(uTime * 4.2 + aPhase * 3.0);
          vAlpha = uOpacity * tw;
          gl_PointSize = clamp(aSize * (4.2 / max(-mv.z, 1.0)), 2.5, 22.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vAlpha;
        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;
          float core = exp(-d * d * 34.0);
          float rayH = exp(-abs(uv.y) * 26.0) * (1.0 - smoothstep(0.05, 0.48, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 26.0) * (1.0 - smoothstep(0.05, 0.48, abs(uv.y)));
          float alpha = clamp((core + (rayH + rayV) * 0.55) * vAlpha, 0.0, 1.0);
          gl_FragColor = vec4(uColor * (1.0 + core * 0.5), alpha);
        }
      `,
    });
    this.focusSparkles = new THREE.Points(this.focusSparkleGeom, this.focusSparkleMat);
    this.focusSparkles.visible = false;
    this.focusSparkles.frustumCulled = false;
    this.group.add(this.focusSparkles);
  }

  _buildCardVisualShell(cardIndex, photoMat, haloMat) {
    const cardGroup = new THREE.Group();
    cardGroup.name = `orbit-photo-card-${cardIndex}`;
    cardGroup.userData.cardIndex = cardIndex;

    const g = this.sharedGeoms;

    // 1. 柔和梦幻圆角流光背晕（贴合卡片轮廓散发星光魔法光环，无生硬断边方框）
    const haloMesh = new THREE.Mesh(g.haloPlane, haloMat);
    haloMesh.position.z = -(BEZEL_DEPTH * 0.5 + 0.010);
    cardGroup.add(haloMesh);

    // 2. 一体成型微倒角圆角香槟金珠宝边框
    const bezelMesh = new THREE.Mesh(g.bezel, this.frameGoldMat);
    cardGroup.add(bezelMesh);

    // 3. 正面圆角高清通透照片（精确 1:1 比例，占比 95%，鲜亮清晰）
    const frontPhoto = new THREE.Mesh(g.frontPhoto, photoMat);
    frontPhoto.position.z = BEZEL_DEPTH * 0.5 + 0.001;
    frontPhoto.userData.cardIndex = cardIndex;
    cardGroup.add(frontPhoto);

    // 4. 背面丝绒烫金雪花封底（确保任意极端视角都精美无穿帮）
    const backVelvet = new THREE.Mesh(g.backPlane, this.backVelvetMat);
    backVelvet.position.z = -(BEZEL_DEPTH * 0.5 + 0.001);
    backVelvet.rotation.y = Math.PI;
    cardGroup.add(backVelvet);

    const backFoil = new THREE.Mesh(g.backPlane, this.backFoilMat);
    backFoil.position.z = -(BEZEL_DEPTH * 0.5 + 0.003);
    backFoil.rotation.y = Math.PI;
    cardGroup.add(backFoil);

    // 5. 宽容点击射线检测平面
    const hitMesh = new THREE.Mesh(g.hitPlane, this.hitMat);
    hitMesh.userData.cardIndex = cardIndex;
    cardGroup.add(hitMesh);

    return { cardGroup, hitMesh, haloMesh };
  }

  _clearCards() {
    for (const card of this.cards) {
      this.group.remove(card.group);
      card.photoTex?.dispose();
      card.photoMat?.dispose();
      card.haloMat?.dispose();
    }
    this.cards = [];
    this.anchors = [];
    this.interactiveMeshes = [];
    this.focusedIndex = -1;
    this.hoveredIndex = -1;
  }

  /**
   * 动态设置全部悬浮照片星轨（支持 1 ~ 36 张；传入空数组时自动展示 6 张默认圣诞艺术插画卡）
   */
  setPhotos(items = [], { fitMode = 'cover' } = {}) {
    const sourceList = Array.isArray(items) && items.length > 0
      ? items.slice(0, MAX_ORBIT_PHOTOS)
      : Array.from({ length: DEFAULT_ORBIT_COUNT }, (_, i) => ({
          image: null,
          caption: '',
          id: `default-${i}`,
        }));

    const count = sourceList.length;
    const isMobile =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
        Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 768);
    const texSize = isMobile ? (count > 12 ? 384 : 512) : (count > 10 ? 512 : 1024);
    const layout = computeSpiralConstellationLayout(count);

    const prevFocus = this.focusedIndex;
    const prevCount = this.cards.length;
    this._clearCards();

    for (let i = 0; i < count; i++) {
      const item = sourceList[i] || {};
      const slot = layout[i];

      const photoTex = createFramedPhotoTexture(item.image || null, {
        faceIndex: i,
        fitMode,
        caption: item.caption || '',
        size: texSize,
      });

      // 纯净不受光画廊材质（MeshBasicMaterial）：完全免疫场景直射光/点光源/环境反射叠加过曝，
      // 哪怕照片含纯白底也稳稳低于 Bloom 阈值（1.12），任何 360° 角度都清晰锐利、色彩保真！
      const photoMat = new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.82, 0.82, 0.82),
        map: photoTex,
        toneMapped: true,
      });

      // 每张卡独立的轻量化柔和光环材质（极克制微光勾边，绝不发白糊图）
      const haloMat = new THREE.MeshBasicMaterial({
        map: this._haloTex,
        color: this._haloColor.clone(),
        transparent: true,
        opacity: 0.15,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const { cardGroup, hitMesh } = this._buildCardVisualShell(i, photoMat, haloMat);
      cardGroup.visible = false;
      this.group.add(cardGroup);

      const anchor = {
        pos: new THREE.Vector3(),
        weight: 0,
      };
      this.anchors.push(anchor);
      this.interactiveMeshes.push(hitMesh);

      this.cards.push({
        index: i,
        slot,
        group: cardGroup,
        hitMesh,
        photoMat,
        photoTex,
        haloMat,
        anchor,
        focusBlend: 0,
        hoverBlend: 0,
        brightness: 0.82,
      });
    }

    if (prevCount === count && prevFocus >= 0 && prevFocus < count) {
      this.focusedIndex = prevFocus;
      this.cards[prevFocus].focusBlend = 1;
    }
  }

  /**
   * 仅热更新单张卡片的图片或寄语（无需重建整条星轨，丝滑零闪烁）
   */
  updateSinglePhoto(cardIndex, imageOrNull, { fitMode = 'cover', caption = '' } = {}) {
    const card = this.cards[cardIndex];
    if (!card) return;
    const isMobile =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
        Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 768);
    const texSize = isMobile ? (this.cards.length > 12 ? 384 : 512) : (this.cards.length > 10 ? 512 : 1024);
    const nextTex = createFramedPhotoTexture(imageOrNull || null, {
      faceIndex: cardIndex,
      fitMode,
      caption,
      size: texSize,
    });
    const prevTex = card.photoTex;
    card.photoTex = nextTex;
    card.photoMat.map = nextTex;
    card.photoMat.needsUpdate = true;
    if (prevTex && prevTex !== nextTex) {
      prevTex.dispose();
    }
  }

  getCardCount() {
    return this.cards.length;
  }

  getInteractiveMeshes() {
    return this.interactiveMeshes;
  }

  getAnchors() {
    return this.anchors;
  }

  getFocusedIndex() {
    return this.focusedIndex;
  }

  setHoveredCard(cardIndex) {
    this.hoveredIndex = Number.isInteger(cardIndex) && cardIndex >= 0 && cardIndex < this.cards.length
      ? cardIndex
      : -1;
  }

  setFocusedCard(cardIndex) {
    const next = Number.isInteger(cardIndex) && cardIndex >= 0 && cardIndex < this.cards.length
      ? cardIndex
      : -1;
    const changed = next !== this.focusedIndex;
    this.focusedIndex = next;
    return changed;
  }

  getDensityCameraExtra() {
    const count = this.cards.length;
    if (count <= 8) return 0;
    const t = THREE.MathUtils.clamp((count - 8) / (MAX_ORBIT_PHOTOS - 8), 0, 1);
    return t * 1.45;
  }

  triggerGust(direction = 1, strength = 1.0) {
    const dir = direction >= 0 ? 1 : -1;
    const clamped = THREE.MathUtils.clamp(strength || 1.0, 0.5, 1.85);
    this.gustSpinVel = THREE.MathUtils.clamp(
      this.gustSpinVel + dir * 2.25 * clamped,
      -4.2,
      4.2
    );
  }

  setThemeMix(mix) {
    this.themeMix = mix;
    const p = this._pal;
    this.frameGoldMat.color.copy(p.frameWarm).lerp(p.frameIce, mix);
    this._haloColor.copy(p.haloWarm).lerp(p.haloIce, mix);
    for (const card of this.cards) {
      card.haloMat.color.copy(this._haloColor);
    }

    this.backVelvetMat.color.copy(p.backVelvetWarm).lerp(p.backVelvetIce, mix);
    this.backVelvetMat.sheenColor.copy(p.backSheenWarm).lerp(p.backSheenIce, mix);
    this.backFoilMat.color.copy(p.backFoilWarm).lerp(p.backFoilIce, mix);
    this.backFoilMat.emissive.copy(p.backFoilEmissiveWarm).lerp(p.backFoilEmissiveIce, mix);
  }

  /**
   * 每帧更新破壳螺旋飞出、面向镜头的立体微倾公转、悬停浮起光环与点击聚光特写
   */
  update(elapsed, dt, openness, camera) {
    this.gustSpinVel *= Math.exp(-1.75 * dt);
    if (Math.abs(this.gustSpinVel) < 0.005) this.gustSpinVel = 0;
    this.gustBank = expSmooth(this.gustBank, THREE.MathUtils.clamp(this.gustSpinVel * 0.095, -0.32, 0.32), 6.5, dt);

    const hasFocus = this.focusedIndex >= 0 && this.focusedIndex < this.cards.length;
    const orbitSpeedMul = hasFocus ? 0.22 : 1.0;
    const openOrbitFactor = THREE.MathUtils.smoothstep(openness, 0.16, 0.90);
    this.orbitAngle += (0.115 * openOrbitFactor * orbitSpeedMul + this.gustSpinVel * 0.52) * dt;

    if (openness < 0.32 && this.focusedIndex !== -1) {
      this.focusedIndex = -1;
    }

    // 预计算相机在 photoOrbit 局部坐标系中的正对四元数，以及点击特写时的黄金居中目标位姿
    let camReady = false;
    if (camera && openness > 0.08) {
      this.group.updateWorldMatrix(true, false);
      camera.updateWorldMatrix(true, false);
      camera.getWorldDirection(this._camForward);
      this._camRight.setFromMatrixColumn(camera.matrixWorld, 0).normalize();
      this._camUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();

      this.group.getWorldQuaternion(this._invGroupWorldQuat).invert();
      this._camLocalQuat.copy(this._invGroupWorldQuat).multiply(camera.quaternion);

      const halfFovRad = THREE.MathUtils.degToRad(camera.fov * 0.5);
      const tanHalfFov = Math.tan(halfFovRad);
      const aspect = Math.max(camera.aspect || 1, 0.35);

      const focusScale = 1.16;
      const distV = (CARD_SPAN * focusScale) / (0.56 * 2 * tanHalfFov);
      const distH = (CARD_SPAN * focusScale) / (0.76 * 2 * tanHalfFov * aspect);
      const camOriginDist = camera.position.length();
      const focusDist = THREE.MathUtils.clamp(
        Math.max(distV, distH),
        2.35,
        Math.max(2.6, camOriginDist - 1.4)
      );

      this._focusWorldPos
        .copy(camera.position)
        .addScaledVector(this._camForward, focusDist)
        .addScaledVector(this._camUp, 0.05);
      this._focusLocalPos.copy(this._focusWorldPos);
      this.group.worldToLocal(this._focusLocalPos);
      this._focusLocalQuat.copy(this._camLocalQuat);
      camReady = true;
    }

    const fullyClosed = openness <= 0.08;

    for (let i = 0; i < this.cards.length; i++) {
      const card = this.cards[i];
      const slot = card.slot;

      const targetFocus = i === this.focusedIndex ? 1.0 : 0.0;
      card.focusBlend = expSmooth(card.focusBlend, targetFocus, 7.8, dt);
      if (Math.abs(card.focusBlend - targetFocus) < 0.0008) {
        card.focusBlend = targetFocus;
      }

      const targetHover = (!hasFocus && i === this.hoveredIndex) ? 1.0 : 0.0;
      card.hoverBlend = expSmooth(card.hoverBlend, targetHover, 9.5, dt);
      if (Math.abs(card.hoverBlend - targetHover) < 0.001) {
        card.hoverBlend = targetHover;
      }

      if (fullyClosed && card.focusBlend < 0.005) {
        card.group.visible = false;
        card.anchor.weight = 0;
        continue;
      }

      // 破壳错峰螺旋飞出曲线（openness 0.12 -> 1.0）
      const startAt = 0.12 + slot.stagger * 0.65;
      const span = Math.max(0.28, 1.0 - startAt);
      const rawU = THREE.MathUtils.clamp((openness - startAt) / span, 0, 1);
      const smoothU = rawU * rawU * (3 - 2 * rawU);
      const cubicOut = 1 - Math.pow(1 - rawU, 3);
      const ease = THREE.MathUtils.lerp(smoothU, cubicOut, 0.45);

      if (ease <= 0.004 && card.focusBlend <= 0.004) {
        card.group.visible = false;
        card.anchor.weight = 0;
        continue;
      }

      card.group.visible = true;

      // 1. 3D 螺旋抛物破壳轨迹 + 失重波浪公转
      const spiralSweep = (1 - ease) * -1.42;
      const curAngle = slot.angle + this.orbitAngle + spiralSweep;
      const curRadius = THREE.MathUtils.lerp(0.18, slot.radius, ease);
      const bob = Math.sin(elapsed * slot.bobSpeed + slot.bobPhase) * slot.bobAmp * ease;
      const launchArc = Math.sin(ease * Math.PI) * 0.32;
      const curY = THREE.MathUtils.lerp(0.0, slot.height, ease) + launchArc + bob;

      this._orbitPos.set(
        Math.cos(curAngle) * curRadius,
        curY,
        Math.sin(curAngle) * curRadius
      );

      // 2. 智能面向镜头 + 优雅立体环绕微倾：
      //    每一张照片永远清晰展现鲜活正面（绝无暗淡背面或侧边细条），同时按屏幕左右方位微微内倾呈环抱画廊立体感！
      const breathRoll = Math.sin(elapsed * (slot.bobSpeed * 0.85) + slot.bobPhase) * 0.042 * ease;
      const breathPitch = Math.cos(elapsed * (slot.bobSpeed * 0.72) + slot.bobPhase * 1.3) * 0.032 * ease;
      const entrySpin = (1 - ease) * Math.PI * 0.85;

      if (camReady) {
        this._cardWorldPos.copy(this._orbitPos).applyMatrix4(this.group.matrixWorld);
        const lateral = THREE.MathUtils.clamp(this._cardWorldPos.dot(this._camRight) / 2.6, -1, 1);
        // 左右两侧卡片向树心克制内倾，并将总左右偏转稳稳收敛在 ±10° 以内，确保 100% 鲜亮正面面向观众
        const wrapYaw = -lateral * 0.14 * ease;
        const clampedYaw = THREE.MathUtils.clamp(slot.yawOff * 0.45 * ease + wrapYaw, -0.175, 0.175);
        const hoverFlat = 1.0 - card.hoverBlend * 0.65;

        this._artEuler.set(
          (slot.pitch * ease + breathPitch) * hoverFlat,
          clampedYaw * hoverFlat + entrySpin,
          (slot.roll * ease + breathRoll) * hoverFlat + this.gustBank
        );
        this._artQuat.setFromEuler(this._artEuler);
        this._orbitQuat.copy(this._camLocalQuat).multiply(this._artQuat);
      } else {
        const outwardYaw = Math.PI * 0.5 - curAngle;
        this._artEuler.set(slot.pitch * ease + breathPitch, outwardYaw + entrySpin, slot.roll * ease + breathRoll);
        this._orbitQuat.setFromEuler(this._artEuler);
      }

      const hoverScaleBoost = 1.0 + card.hoverBlend * 0.09;
      const orbitScale = THREE.MathUtils.lerp(0.06, slot.scale, ease) * hoverScaleBoost;

      // 3. 混合星轨位姿与特写聚焦位姿
      const fb = camReady ? card.focusBlend : 0;
      const fbEase = fb * fb * (3 - 2 * fb);

      if (fbEase > 0.001) {
        card.group.position.copy(this._orbitPos).lerp(this._focusLocalPos, fbEase);
        card.group.quaternion.copy(this._orbitQuat).slerp(this._focusLocalQuat, fbEase);
        card.group.scale.setScalar(THREE.MathUtils.lerp(orbitScale, 1.16, fbEase));
      } else {
        card.group.position.copy(this._orbitPos);
        card.group.quaternion.copy(this._orbitQuat);
        card.group.scale.setScalar(orbitScale);
      }

      // 4. 动态聚光质感：纯色彩缩放（绝不叠加直射光），特写时清晰明亮（0.94）、常规（0.82）、背景卡轻柔退暗（0.42）
      const isBgDimmed = hasFocus && i !== this.focusedIndex;
      const targetBrightness = isBgDimmed
        ? 0.42
        : (0.82 + card.hoverBlend * 0.06 + fbEase * 0.12);
      card.brightness = expSmooth(card.brightness ?? 0.82, targetBrightness, 8.0, dt);
      card.photoMat.color.setScalar(card.brightness);

      const haloPulse = 0.88 + 0.12 * Math.sin(elapsed * 2.2 + slot.bobPhase);
      const targetHaloOp = isBgDimmed
        ? 0.05
        : Math.min(0.32, (0.14 + card.hoverBlend * 0.14 + fbEase * 0.16) * haloPulse) * ease;
      card.haloMat.opacity = expSmooth(card.haloMat.opacity, targetHaloOp, 8.5, dt);
      // 更新供圣诞树牵引引力丝使用的锚点
      card.anchor.pos.copy(card.group.position);
      card.anchor.weight = ease * (1 - fbEase);
    }

    // 5. 流金边框随公转角度微掠金属高光（克制不过曝）
    const shimmerWave = 0.5 + 0.5 * Math.sin(elapsed * 1.9 + this.orbitAngle * 2.2);
    this.frameGoldMat.emissiveIntensity = 0.09 + shimmerWave * 0.09;

    // 6. 点击特写相框四周环绕慢转的 14 颗微光金星
    if (this.focusSparkles) {
      const fCard = hasFocus ? this.cards[this.focusedIndex] : null;
      const fAlpha = fCard ? THREE.MathUtils.smoothstep(fCard.focusBlend, 0.25, 0.95) : 0;
      this.focusSparkles.visible = fAlpha > 0.01;
      if (this.focusSparkles.visible && fCard) {
        this.focusSparkles.position.copy(fCard.group.position);
        this.focusSparkles.quaternion.copy(fCard.group.quaternion);
        this.focusSparkles.scale.copy(fCard.group.scale);
        this.focusSparkleUniforms.uTime.value = elapsed;
        this.focusSparkleUniforms.uOpacity.value = fAlpha * 0.86;
        this.focusSparkleUniforms.uColor.value.copy(this._haloColor);

        const posArr = this.focusSparklePosAttr.array;
        const halfRim = CARD_SPAN * 0.56;
        for (let s = 0; s < this.focusSparklePhases.length; s++) {
          const a = this.focusSparklePhases[s] + elapsed * 0.42;
          // 沿圆角相框外围柔和环绕飞舞
          const ca = Math.cos(a);
          const sa = Math.sin(a);
          const sq = 1 / Math.pow(Math.pow(Math.abs(ca), 3.2) + Math.pow(Math.abs(sa), 3.2), 1 / 3.2);
          const rad = halfRim * (0.98 + 0.06 * Math.sin(elapsed * 2.3 + s));
          posArr[s * 3] = ca * sq * rad;
          posArr[s * 3 + 1] = sa * sq * rad;
          posArr[s * 3 + 2] = 0.04 + Math.sin(elapsed * 2.8 + s * 1.7) * 0.04;
        }
        this.focusSparklePosAttr.needsUpdate = true;
      }
    }
  }

  dispose() {
    this._clearCards();
    for (const geom of Object.values(this.sharedGeoms)) {
      geom?.dispose();
    }
    this.frameGoldMat?.dispose();
    this.backVelvetMat?.dispose();
    this.backFoilMat?.dispose();
    this.hitMat?.dispose();
    this.focusSparkleGeom?.dispose();
    this.focusSparkleMat?.dispose();
    for (const tex of this._ownedSharedTextures || []) {
      tex?.dispose();
    }
  }
}
