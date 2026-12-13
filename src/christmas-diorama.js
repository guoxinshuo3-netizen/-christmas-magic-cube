import * as THREE from 'three';
import { createSoftGlowTexture, createStarburstTexture } from './christmas-textures.js';

/**
 * 构建带有自然波浪枝叶棱角的多层冷杉树冠几何体
 */
function createFlutedFirTierGeometry({
  topRadius = 0.06,
  bottomRadius = 0.42,
  height = 0.34,
  lobes = 9,
  radialSegments = 54,
  heightSegments = 8,
  lobeDepth = 0.18,
  flare = 0.08,
  phase = 0,
}) {
  const geom = new THREE.CylinderGeometry(
    topRadius,
    bottomRadius,
    height,
    radialSegments,
    heightSegments,
    false
  );

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);

    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;

    // t = 0 顶部 -> 1 底部裙边
    const t = THREE.MathUtils.clamp((height * 0.5 - y) / height, 0, 1);
    const angle = Math.atan2(z, x);

    // 枝叶波瓣起伏 + 底部轻微外翘与自然下垂
    const primaryWave = Math.cos(angle * lobes + phase);
    const secondaryWave = Math.cos(angle * lobes * 2 + phase * 1.7) * 0.25;
    const scallop = 1 + (primaryWave * 0.8 + secondaryWave) * lobeDepth * Math.pow(t, 0.85);
    const bellCurve = 1 + flare * Math.sin(t * Math.PI * 0.85) * t;

    const scale = scallop * bellCurve;
    const droop = -0.026 * Math.pow(t, 2.2) * (0.55 + 0.45 * primaryWave);

    pos.setXYZ(i, x * scale, y + droop, z * scale);
  }

  geom.computeVertexNormals();
  return geom;
}

/**
 * 构建紧贴树冠下缘与枝叶起伏的洁白覆雪裙边几何体
 */
function createSnowSkirtGeometry({
  topRadius = 0.06,
  bottomRadius = 0.42,
  height = 0.34,
  lobes = 9,
  radialSegments = 54,
  lobeDepth = 0.18,
  flare = 0.08,
  phase = 0,
}) {
  // 仅在树冠中下段覆雪，边缘呈自然雪浪弧度
  const snowHeight = height * 0.54;
  const geom = new THREE.CylinderGeometry(
    THREE.MathUtils.lerp(topRadius, bottomRadius, 0.46) * 1.015,
    bottomRadius * 1.028,
    snowHeight,
    radialSegments,
    5,
    true
  );

  const pos = geom.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-4) continue;

    const localT = THREE.MathUtils.clamp((snowHeight * 0.5 - y) / snowHeight, 0, 1);
    const globalT = 0.46 + localT * 0.54;
    const angle = Math.atan2(z, x);

    const primaryWave = Math.cos(angle * lobes + phase);
    const secondaryWave = Math.cos(angle * lobes * 2 + phase * 1.7) * 0.25;
    const scallop = 1 + (primaryWave * 0.82 + secondaryWave) * lobeDepth * Math.pow(globalT, 0.85);
    const bellCurve = 1 + flare * Math.sin(globalT * Math.PI * 0.85) * globalT;

    // 雪沿枝尖稍微垂坠成厚雪檐
    const snowEdgeBump = 1 + 0.022 * Math.sin(localT * Math.PI);
    const scale = scallop * bellCurve * snowEdgeBump;
    const waveTop = (1 - localT) * 0.024 * Math.sin(angle * lobes + phase + 0.4);
    const droop = -0.024 * Math.pow(globalT, 2.2) * (0.55 + 0.45 * primaryWave);

    pos.setXYZ(i, x * scale, y + droop + waveTop - (height - snowHeight) * 0.5 + 0.008, z * scale);
  }

  geom.computeVertexNormals();
  return geom;
}

/**
 * 构建 3D 精密多面体八角伯利恒立体金星（4 主芒 + 4 副芒，双面立体棱晶）
 */
function createBethlehemStarGeometry(longR = 0.175, shortR = 0.102, innerR = 0.042, depth = 0.044) {
  const vertices = [];
  const frontApex = [0, 0, depth];
  const backApex = [0, 0, -depth];

  // 16 个轮廓点：主芒/谷/副芒/谷交替
  const ring = [];
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8 + Math.PI / 2;
    let r;
    if (i % 4 === 0) r = longR;
    else if (i % 4 === 2) r = shortR;
    else r = innerR;
    ring.push([Math.cos(a) * r, Math.sin(a) * r, 0]);
  }

  for (let i = 0; i < 16; i++) {
    const p1 = ring[i];
    const p2 = ring[(i + 1) % 16];
    // 正面棱面
    vertices.push(...frontApex, ...p1, ...p2);
    // 背面棱面
    vertices.push(...backApex, ...p2, ...p1);
  }

  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geom.computeVertexNormals();
  return geom;
}

/**
 * 创建微缩迷你圣诞礼物盒（装饰于圣诞树底座雪坡上）
 */
function createMiniGiftBox(sizeX, sizeY, sizeZ, boxColor, ribbonMat) {
  const group = new THREE.Group();

  const bodyMat = new THREE.MeshStandardMaterial({
    color: boxColor,
    roughness: 0.32,
    metalness: 0.25,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(sizeX, sizeY, sizeZ), bodyMat);
  group.add(body);

  const r1 = new THREE.Mesh(new THREE.BoxGeometry(sizeX + 0.006, sizeY + 0.006, sizeZ * 0.22), ribbonMat);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(sizeX * 0.22, sizeY + 0.006, sizeZ + 0.006), ribbonMat);
  group.add(r1, r2);

  // 微型顶结
  const bow = new THREE.Mesh(new THREE.TorusGeometry(sizeX * 0.16, 0.007, 6, 12), ribbonMat);
  bow.position.y = sizeY * 0.5 + 0.01;
  bow.rotation.x = Math.PI / 3;
  group.add(bow);

  return group;
}

/**
 * 内部悬浮微型圣诞奇境（Diorama）+ 6 条金色魔法流光丝 + 星尘漩涡粒子爆发
 */
export class ChristmasDiorama {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'christmas-diorama';

    // 独立承载星尘粒子与流光丝（位于礼盒坐标系中，随拆开自然向外舒展）
    this.fxGroup = new THREE.Group();
    this.fxGroup.name = 'christmas-magic-fx';

    this.fairyMaterials = [];
    this.baubleMaterials = [];
    this.filaments = [];
    this.themeMix = 0; // 0 = 红金暖夜, 1 = 极光冰雪
    this.magicPulse = 0;
    this._cWarmGold = new THREE.Color('#ffd37a');
    this._cIceGold = new THREE.Color('#b6ecff');
    this._cWarmFir = new THREE.Color('#105c38');
    this._cIceFir = new THREE.Color('#185d72');
    this._cWarmLight = new THREE.Color('#ffbd5c');
    this._cIceLight = new THREE.Color('#80e8ff');
    this._cWarmGlow = new THREE.Color('#ffd082');
    this._cIceGlow = new THREE.Color('#92f2ff');
    this._tmpColor = new THREE.Color();

    this._buildPedestal();
    this._buildChristmasTree();
    this._buildBethlehemTopper();
    this._buildCoreLights();
    this._buildStardustVortex();
    this._buildMagicFilaments();
  }

  _buildPedestal() {
    this.pedestalGroup = new THREE.Group();
    this.pedestalGroup.position.y = -0.56;
    this.group.add(this.pedestalGroup);

    // 1. 香槟金底座材质
    this.goldMat = new THREE.MeshStandardMaterial({
      color: 0xf4cf7c,
      metalness: 0.92,
      roughness: 0.2,
      emissive: 0x3b2406,
      emissiveIntensity: 0.12,
    });

    // 2. 底座雕琢雪丘（LatheGeometry）
    const snowProfile = [
      new THREE.Vector2(0.0, 0.13),
      new THREE.Vector2(0.18, 0.122),
      new THREE.Vector2(0.34, 0.095),
      new THREE.Vector2(0.47, 0.052),
      new THREE.Vector2(0.51, 0.015),
      new THREE.Vector2(0.49, -0.01),
      new THREE.Vector2(0.0, -0.01),
    ];
    const snowGeom = new THREE.LatheGeometry(snowProfile, 48);
    this.snowMat = new THREE.MeshPhysicalMaterial({
      color: 0xe2eaf5,
      roughness: 0.80,
      metalness: 0.02,
      clearcoat: 0.12,
      clearcoatRoughness: 0.48,
      emissive: 0x101c2c,
      emissiveIntensity: 0.02,
    });
    const snowMound = new THREE.Mesh(snowGeom, this.snowMat);
    this.pedestalGroup.add(snowMound);

    // 3. 阶梯式香槟金金属托盘
    const baseProfile = [
      new THREE.Vector2(0.0, -0.11),
      new THREE.Vector2(0.14, -0.10),
      new THREE.Vector2(0.28, -0.068),
      new THREE.Vector2(0.46, -0.048),
      new THREE.Vector2(0.535, -0.015),
      new THREE.Vector2(0.535, 0.018),
      new THREE.Vector2(0.505, 0.022),
      new THREE.Vector2(0.48, -0.005),
    ];
    const baseGeom = new THREE.LatheGeometry(baseProfile, 48);
    const baseMesh = new THREE.Mesh(baseGeom, this.goldMat);
    this.pedestalGroup.add(baseMesh);

    // 4. 外圈缓慢旋转的镂空星环
    this.starRingGroup = new THREE.Group();
    this.starRingGroup.position.y = -0.02;
    this.pedestalGroup.add(this.starRingGroup);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.64, 0.013, 12, 72), this.goldMat);
    outerRing.rotation.x = Math.PI / 2;
    this.starRingGroup.add(outerRing);

    const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.585, 0.007, 10, 64), this.goldMat);
    innerRing.rotation.x = Math.PI / 2;
    this.starRingGroup.add(innerRing);

    // 镂空星环上的 12 颗微雕金珠与 6 枚星晶钉
    const pearlGeom = new THREE.OctahedronGeometry(0.022, 0);
    const spokeGeom = new THREE.BoxGeometry(0.008, 0.008, 0.056);
    this.ringGemMat = new THREE.MeshStandardMaterial({
      color: 0xfff2c6,
      emissive: 0xffc864,
      emissiveIntensity: 0.9,
      roughness: 0.15,
      metalness: 0.4,
    });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const spoke = new THREE.Mesh(spokeGeom, this.goldMat);
      spoke.position.set(Math.sin(a) * 0.612, 0, Math.cos(a) * 0.612);
      spoke.rotation.y = a;
      this.starRingGroup.add(spoke);

      if (i % 2 === 0) {
        const gem = new THREE.Mesh(pearlGeom, this.ringGemMat);
        gem.position.set(Math.sin(a) * 0.64, 0.005, Math.cos(a) * 0.64);
        this.starRingGroup.add(gem);
      }
    }

    // 5. 树下 3 个精巧迷你圣诞礼物盒
    const miniGifts = [
      { pos: [0.24, 0.125, 0.21], rotY: 0.45, size: [0.11, 0.095, 0.11], color: 0xb91c3c },
      { pos: [-0.25, 0.118, 0.17], rotY: -0.62, size: [0.095, 0.082, 0.12], color: 0x116b4c },
      { pos: [0.04, 0.112, -0.28], rotY: 0.28, size: [0.115, 0.075, 0.095], color: 0x1d4f8a },
    ];
    for (const g of miniGifts) {
      const box = createMiniGiftBox(g.size[0], g.size[1], g.size[2], g.color, this.goldMat);
      box.position.set(...g.pos);
      box.rotation.y = g.rotY;
      this.pedestalGroup.add(box);
    }
  }

  _buildChristmasTree() {
    this.treeGroup = new THREE.Group();
    this.group.add(this.treeGroup);

    // 树干
    const trunkMat = new THREE.MeshStandardMaterial({
      color: 0x4b2e1e,
      roughness: 0.85,
      metalness: 0.05,
    });
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.095, 0.32, 16), trunkMat);
    trunk.position.y = -0.37;
    this.treeGroup.add(trunk);

    // 深翠冷杉材质（平滑支持红金暖夜 <-> 极光冰雪微调）
    this.firMat = new THREE.MeshStandardMaterial({
      color: 0x105c38,
      roughness: 0.74,
      metalness: 0.04,
      emissive: 0x03180c,
      emissiveIntensity: 0.08,
    });

    // 5 层逐级雕琢的覆雪冷杉树冠
    const tiers = [
      { y: -0.18, topR: 0.16, botR: 0.50, h: 0.34, lobes: 11, phase: 0.0 },
      { y: 0.04, topR: 0.13, botR: 0.41, h: 0.32, lobes: 10, phase: 0.35 },
      { y: 0.24, topR: 0.095, botR: 0.33, h: 0.30, lobes: 9, phase: 0.72 },
      { y: 0.43, topR: 0.06, botR: 0.245, h: 0.27, lobes: 8, phase: 1.1 },
      { y: 0.59, topR: 0.008, botR: 0.16, h: 0.24, lobes: 7, phase: 1.5 },
    ];

    for (const t of tiers) {
      const firGeom = createFlutedFirTierGeometry({
        topRadius: t.topR,
        bottomRadius: t.botR,
        height: t.h,
        lobes: t.lobes,
        phase: t.phase,
      });
      const firMesh = new THREE.Mesh(firGeom, this.firMat);
      firMesh.position.y = t.y;
      this.treeGroup.add(firMesh);

      const snowGeom = createSnowSkirtGeometry({
        topRadius: t.topR,
        bottomRadius: t.botR,
        height: t.h,
        lobes: t.lobes,
        phase: t.phase,
      });
      const snowMesh = new THREE.Mesh(snowGeom, this.snowMat);
      snowMesh.position.y = t.y;
      this.treeGroup.add(snowMesh);
    }

    // 螺旋缠绕金色细灯带丝线（Garland）
    const spiralPoints = [];
    const spiralTurns = 3.6;
    const spiralSamples = 96;
    for (let i = 0; i <= spiralSamples; i++) {
      const u = i / spiralSamples; // 0 树底 -> 1 树顶
      const y = THREE.MathUtils.lerp(-0.30, 0.64, u);
      const r = THREE.MathUtils.lerp(0.51, 0.085, Math.pow(u, 0.94));
      const theta = u * Math.PI * 2 * spiralTurns;
      spiralPoints.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
    }
    const spiralCurve = new THREE.CatmullRomCurve3(spiralPoints);
    const garlandGeom = new THREE.TubeGeometry(spiralCurve, 128, 0.0065, 6, false);
    const garlandMesh = new THREE.Mesh(garlandGeom, this.goldMat);
    this.treeGroup.add(garlandMesh);

    // 44 颗沿螺旋排布的闪烁微型圣诞彩灯（触发真实 UnrealBloomPass 辉光）
    const lightPalette = [
      { warm: new THREE.Color('#ffe08c'), ice: new THREE.Color('#a6f2ff') }, // 暖金 <-> 冰青
      { warm: new THREE.Color('#ff5e78'), ice: new THREE.Color('#c4b5fd') }, // 宝石红 <-> 极光紫
      { warm: new THREE.Color('#fff5d6'), ice: new THREE.Color('#ffffff') }, // 暖白 <-> 霜白
      { warm: new THREE.Color('#ffaa48'), ice: new THREE.Color('#5ef2d6') }, // 琥珀 <-> 极光翠
    ];

    // 16 组错峰呼吸材质（4 色 × 4 相位）
    for (let c = 0; c < lightPalette.length; c++) {
      for (let p = 0; p < 4; p++) {
        const mat = new THREE.MeshStandardMaterial({
          color: lightPalette[c].warm.clone(),
          emissive: lightPalette[c].warm.clone(),
          emissiveIntensity: 1.2,
          roughness: 0.18,
          metalness: 0.1,
        });
        this.fairyMaterials.push({
          mat,
          warm: lightPalette[c].warm,
          ice: lightPalette[c].ice,
          phase: c * 1.45 + p * 1.57,
          speed: 2.4 + (p % 3) * 0.65,
        });
      }
    }

    const bulbGeom = new THREE.SphereGeometry(0.016, 10, 10);
    const bulbCount = 44;
    for (let i = 0; i < bulbCount; i++) {
      const u = 0.03 + (i / (bulbCount - 1)) * 0.92;
      const pt = spiralCurve.getPointAt(u);
      const radialDir = new THREE.Vector3(pt.x, 0, pt.z).normalize();
      const matEntry = this.fairyMaterials[i % this.fairyMaterials.length];
      const bulb = new THREE.Mesh(bulbGeom, matEntry.mat);
      bulb.position.copy(pt).addScaledVector(radialDir, 0.012);
      bulb.position.y -= 0.006;
      this.treeGroup.add(bulb);
    }

    // 24 颗高反光金属与宝石挂球（反射 PMREM 影棚环境）
    const baubleSpecs = [
      { warm: new THREE.Color('#d91e3a'), ice: new THREE.Color('#38bdf8'), metal: 0.88, rough: 0.12 },
      { warm: new THREE.Color('#f6d27a'), ice: new THREE.Color('#e2f1ff'), metal: 0.96, rough: 0.10 },
      { warm: new THREE.Color('#ffe8c2'), ice: new THREE.Color('#a78bfa'), metal: 0.78, rough: 0.16 },
    ];
    for (const bs of baubleSpecs) {
      const mat = new THREE.MeshPhysicalMaterial({
        color: bs.warm.clone(),
        metalness: bs.metal,
        roughness: bs.rough,
        clearcoat: 1.0,
        clearcoatRoughness: 0.08,
      });
      this.baubleMaterials.push({ mat, warm: bs.warm, ice: bs.ice });
    }

    const baubleGeom = new THREE.SphereGeometry(0.036, 16, 16);
    const capGeom = new THREE.CylinderGeometry(0.011, 0.013, 0.014, 8);
    const baubleCount = 24;
    for (let i = 0; i < baubleCount; i++) {
      const u = 0.07 + (i / (baubleCount - 1)) * 0.82;
      const y = THREE.MathUtils.lerp(-0.27, 0.56, u);
      const r = THREE.MathUtils.lerp(0.495, 0.135, Math.pow(u, 0.94));
      const theta = i * 2.399963 + 0.5; // 黄金角均匀错落分布

      const holder = new THREE.Group();
      holder.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
      const scale = THREE.MathUtils.lerp(1.06, 0.72, u);
      holder.scale.setScalar(scale);

      const sphere = new THREE.Mesh(baubleGeom, this.baubleMaterials[i % this.baubleMaterials.length].mat);
      const cap = new THREE.Mesh(capGeom, this.goldMat);
      cap.position.y = 0.036;
      holder.add(sphere, cap);
      this.treeGroup.add(holder);
    }
  }

  _buildBethlehemTopper() {
    this.starGroup = new THREE.Group();
    this.starGroup.position.y = 0.77;
    this.group.add(this.starGroup);

    // 3D 多面体八角伯利恒金星
    const starGeom = createBethlehemStarGeometry(0.165, 0.095, 0.038, 0.042);
    this.starMat = new THREE.MeshStandardMaterial({
      color: 0xfff1bf,
      emissive: 0xffc75c,
      emissiveIntensity: 1.15,
      metalness: 0.86,
      roughness: 0.18,
      flatShading: true,
    });
    this.starMesh = new THREE.Mesh(starGeom, this.starMat);
    this.starGroup.add(this.starMesh);

    // 树顶星底座细金柱
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.024, 0.085, 10), this.goldMat);
    finial.position.y = -0.095;
    finial.rotation.x = Math.PI;
    this.starGroup.add(finial);

    // 十字光学星芒 Sprite
    const starburstTex = createStarburstTexture();
    this.starburstMat = new THREE.SpriteMaterial({
      map: starburstTex,
      color: 0xffe9b0,
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starburstSprite = new THREE.Sprite(this.starburstMat);
    this.starburstSprite.scale.set(0.42, 0.42, 1);
    this.starGroup.add(this.starburstSprite);

    // 极克制的树底中心暖意微晕（压低尺寸与不透明度，绝不遮挡冷杉枝叶轮廓）
    const glowTex = createSoftGlowTexture();
    this.coreGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffd082,
      transparent: true,
      opacity: 0.05,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coreGlowSprite = new THREE.Sprite(this.coreGlowMat);
    this.coreGlowSprite.position.set(0, -0.04, 0);
    this.coreGlowSprite.scale.set(0.82, 0.92, 1);
    this.group.add(this.coreGlowSprite);
  }

  _buildCoreLights() {
    // 核心主暖金点光源（克制强度，保留冷杉枝叶受光面与深绿阴影面的立体层次）
    this.coreLight = new THREE.PointLight(0xffbd5c, 0.18, 7.6, 1.55);
    this.coreLight.position.set(0, 0.18, 0);
    this.group.add(this.coreLight);

    // 树顶伯利恒星微点光源（轻柔勾勒树顶，不把上两层树冠照成惨白）
    this.starLight = new THREE.PointLight(0xffe4a0, 0.12, 4.2, 1.8);
    this.starLight.position.set(0, 0.82, 0);
    this.group.add(this.starLight);
  }

  _buildStardustVortex() {
    const count = 360;
    const angles = new Float32Array(count);
    const radii = new Float32Array(count);
    const heights = new Float32Array(count);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      angles[i] = Math.random() * Math.PI * 2;
      radii[i] = 0.28 + Math.pow(Math.random(), 0.72) * 1.95;
      heights[i] = (Math.random() - 0.46) * 2.25;
      speeds[i] = 0.32 + Math.random() * 0.75;
      sizes[i] = 8.0 + Math.random() * 18.0;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aAngle', new THREE.BufferAttribute(angles, 1));
    geom.setAttribute('aRadius', new THREE.BufferAttribute(radii, 1));
    geom.setAttribute('aHeight', new THREE.BufferAttribute(heights, 1));
    geom.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.stardustUniforms = {
      uTime: { value: 0 },
      uOpenness: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uColorA: { value: new THREE.Color('#ffdf88') },
      uColorB: { value: new THREE.Color('#fff7de') },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.stardustUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aAngle;
        attribute float aRadius;
        attribute float aHeight;
        attribute float aSpeed;
        attribute float aSize;
        attribute float aPhase;

        uniform float uTime;
        uniform float uOpenness;
        uniform float uPixelRatio;

        varying float vTwinkle;
        varying float vAlpha;
        varying float vMix;

        void main() {
          float openEase = smoothstep(0.0, 1.0, uOpenness);
          // 握拳时星尘温柔收拢于礼盒核心内；张掌时螺旋涌出环绕奇境与六面之间
          float swirl = aAngle + uTime * aSpeed * (0.45 + openEase * 0.75) + openEase * 2.15;
          float r = mix(0.16 + aRadius * 0.16, 0.36 + aRadius * 0.96, openEase);
          float y = mix(aHeight * 0.24, aHeight * (0.68 + openEase * 0.45) + sin(uTime * 1.1 + aPhase) * 0.16, openEase);

          vec3 pos = vec3(cos(swirl) * r, y, sin(swirl) * r);
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float twinkle = 0.52 + 0.48 * sin(uTime * (2.6 + aSpeed * 2.2) + aPhase * 3.1);
          vTwinkle = twinkle;
          vMix = fract(aPhase * 1.37);
          vAlpha = smoothstep(0.02, 0.22, uOpenness) * (0.38 + 0.62 * twinkle);

          float sizeScale = mix(0.55, 1.15, openEase) * (0.75 + 0.45 * twinkle);
          gl_PointSize = clamp((aSize * sizeScale * uPixelRatio) * (4.6 / max(-mvPosition.z, 1.0)), 2.0, 46.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;

        varying float vTwinkle;
        varying float vAlpha;
        varying float vMix;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          // 锐利精致四角星芒 + 柔和光学星尘晕（严格满足 smoothstep edge0 < edge1）
          float core = exp(-d * d * 28.0);
          float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.45;
          float rayH = exp(-abs(uv.y) * 26.0) * (1.0 - smoothstep(0.04, 0.5, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 26.0) * (1.0 - smoothstep(0.04, 0.5, abs(uv.y)));
          float star = (rayH + rayV) * 0.52 * vTwinkle;

          float intensity = core + halo + star;
          vec3 col = mix(uColorA, uColorB, vMix) * (1.05 + 0.55 * core);
          gl_FragColor = vec4(col, clamp(intensity * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.stardustPoints = new THREE.Points(geom, mat);
    this.stardustPoints.frustumCulled = false;
    this.fxGroup.add(this.stardustPoints);
  }

  _buildMagicFilaments() {
    const segments = 28;
    const beadGeom = new THREE.SphereGeometry(0.026, 8, 8);

    for (let i = 0; i < 6; i++) {
      const positions = new Float32Array((segments + 1) * 3);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));

      const lineMat = new THREE.LineBasicMaterial({
        color: 0xffd782,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const line = new THREE.Line(geom, lineMat);
      line.frustumCulled = false;
      this.fxGroup.add(line);

      // 每条金色流光丝上 2 颗流动能量光珠
      const beads = [];
      for (let b = 0; b < 2; b++) {
        const beadMat = new THREE.MeshBasicMaterial({
          color: 0xfff0c2,
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        });
        const bead = new THREE.Mesh(beadGeom, beadMat);
        bead.visible = false;
        this.fxGroup.add(bead);
        beads.push({ mesh: bead, mat: beadMat, offset: b * 0.5 });
      }

      this.filaments.push({
        segments,
        geom,
        lineMat,
        beads,
        curve: new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()),
        tangent: new THREE.Vector3(),
        bitangent: new THREE.Vector3(),
        phase: i * 1.0472,
      });
    }
  }

  setPixelRatio(dpr) {
    this.stardustUniforms.uPixelRatio.value = dpr;
  }

  /**
   * 实时平滑过渡主题色系（0 = 红金暖夜, 1 = 极光冰雪）
   */
  setThemeMix(mix) {
    this.themeMix = mix;

    // 树冠冷杉色彩微调（暖夜翠绿 <-> 极光冰杉蓝绿）
    this.firMat.color.copy(this._cWarmFir).lerp(this._cIceFir, mix);

    // 金属底座与伯利恒星从暖香槟金过渡至冰霜白金
    this.goldMat.color.copy(this._cWarmGold).lerp(new THREE.Color('#dceeff'), mix * 0.72);
    this.starMat.emissive.copy(this._cWarmLight).lerp(this._cIceLight, mix * 0.75);
    this.ringGemMat.emissive.copy(this._cWarmLight).lerp(this._cIceLight, mix);

    // 核心灯光与光晕色温
    this.coreLight.color.copy(this._cWarmLight).lerp(this._cIceLight, mix);
    this.starLight.color.copy(this._cWarmGold).lerp(this._cIceGold, mix);
    this.starburstMat.color.copy(this._cWarmGold).lerp(this._cIceGold, mix);
    this.coreGlowMat.color.copy(this._cWarmGlow).lerp(this._cIceGlow, mix);

    // 彩灯与挂球色系过渡
    for (const item of this.fairyMaterials) {
      item.mat.color.copy(item.warm).lerp(item.ice, mix);
      item.mat.emissive.copy(item.warm).lerp(item.ice, mix);
    }
    for (const b of this.baubleMaterials) {
      b.mat.color.copy(b.warm).lerp(b.ice, mix);
    }

    // 星尘与魔法流光丝色调
    this.stardustUniforms.uColorA.value.set('#ffdf88').lerp(new THREE.Color('#7ceeff'), mix);
    this.stardustUniforms.uColorB.value.set('#fff7de').lerp(new THREE.Color('#e8f6ff'), mix);

    this._tmpColor.set('#ffd782').lerp(new THREE.Color('#8beeff'), mix);
    for (const f of this.filaments) {
      f.lineMat.color.copy(this._tmpColor);
      for (const b of f.beads) {
        b.mat.color.copy(this._tmpColor).lerp(new THREE.Color('#ffffff'), 0.45);
      }
    }
  }

  /**
   * 礼花 / 盛典爆发时激发圣诞树彩灯、伯利恒金星与核心点光源的短暂闪耀脉动
   */
  pulseMagic(intensity = 1.0) {
    this.magicPulse = Math.min(1.6, Math.max(this.magicPulse, intensity));
  }

  /**
   * 每帧更新微型圣诞树奇境、彩灯呼吸、星尘漩涡与 6 条弯曲金色流光丝
   */
  update(elapsed, dt, openness, faceAnchors) {
    this.magicPulse *= Math.exp(-2.35 * dt);
    if (this.magicPulse < 0.004) this.magicPulse = 0;
    const pulseBoost = this.magicPulse;

    // 1. 整体奇境随开合度舒展（合拢时严丝合缝藏于 45° 斜切礼盒内部，绝不穿模）
    const bloomEase = THREE.MathUtils.smoothstep(openness, 0.0, 1.0);
    const dioramaScale = THREE.MathUtils.lerp(0.54, 1.12, bloomEase);
    this.group.scale.setScalar(dioramaScale);
    this.group.position.y = Math.sin(elapsed * 1.45) * 0.035 * bloomEase + bloomEase * 0.03;

    // 树冠与星环柔和相向旋转
    this.treeGroup.rotation.y += (0.22 + bloomEase * 0.25 + pulseBoost * 0.35) * dt;
    this.starRingGroup.rotation.y -= (0.35 + bloomEase * 0.35 + pulseBoost * 0.5) * dt;

    // 2. 树顶伯利恒立体金星自转与十字星芒呼吸（合拢时淡隐归零避免微缝漏光）
    this.starMesh.rotation.y += (0.85 + bloomEase * 0.65 + pulseBoost * 1.1) * dt;
    const starBreath = 1 + Math.sin(elapsed * 3.2) * 0.06;
    const starPulse = 1 + Math.sin(elapsed * 3.2) * 0.08 + pulseBoost * 0.22;
    const openVis = THREE.MathUtils.smoothstep(openness, 0.01, 0.12);
    this.starMat.emissiveIntensity = (0.55 + bloomEase * 0.80) * starBreath + pulseBoost * 0.85;
    this.starburstSprite.scale.setScalar((0.22 + bloomEase * 0.34) * starPulse);
    this.starburstMat.opacity = Math.min(0.36, openVis * (0.08 + bloomEase * 0.24 + pulseBoost * 0.08));
    this.starburstMat.rotation = elapsed * 0.22;

    this.coreGlowMat.opacity = Math.min(0.08, openVis * (0.015 + bloomEase * 0.05 + pulseBoost * 0.015));
    this.coreGlowSprite.scale.set(0.72 + bloomEase * 0.34, 0.84 + bloomEase * 0.38, 1);

    // 核心暖金灯光保持克制立体层次，让树冠轮廓与雪裙清晰锐利
    this.coreLight.intensity = (0.08 + Math.pow(bloomEase, 0.85) * 1.12 + Math.sin(elapsed * 2.8) * 0.05 * bloomEase) + pulseBoost * 1.2;
    this.starLight.intensity = (0.05 + bloomEase * 0.53 * starBreath) + pulseBoost * 0.6;
    this.ringGemMat.emissiveIntensity = 0.32 + bloomEase * 0.92 + pulseBoost * 0.72;

    // 3. 44 颗精致微型圣诞彩灯错峰呼吸闪烁（如宝石星点，不抢走树形轮廓）
    for (const item of this.fairyMaterials) {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * item.speed + item.phase);
      const baseGlow = (0.30 + bloomEase * 1.15) * (0.55 + 0.58 * wave * wave);
      item.mat.emissiveIntensity = baseGlow + pulseBoost * (0.72 + 0.38 * wave);
    }
    this.stardustUniforms.uTime.value = elapsed;
    this.stardustUniforms.uOpenness.value = openness;

    // 5. 更新 6 条连接核心与 6 个漂浮礼盒内壁的弯曲金色流光丝
    const filamentVis = THREE.MathUtils.smoothstep(openness, 0.06, 0.28);
    for (let i = 0; i < this.filaments.length && i < faceAnchors.length; i++) {
      const fil = this.filaments[i];
      const anchor = faceAnchors[i]; // { normal, endPoint }

      if (filamentVis <= 0.005) {
        fil.lineMat.opacity = 0;
        for (const b of fil.beads) b.mesh.visible = false;
        continue;
      }

      // 构建垂直于法线的正交基，使金色魔法丝线自然优雅弯曲并随时间轻柔摇曳
      const n = anchor.normal;
      if (Math.abs(n.y) < 0.9) {
        fil.tangent.set(0, 1, 0).cross(n).normalize();
      } else {
        fil.tangent.set(1, 0, 0).cross(n).normalize();
      }
      fil.bitangent.copy(n).cross(fil.tangent).normalize();

      const start = fil.curve.v0.copy(n).multiplyScalar(0.32);
      const end = fil.curve.v2.copy(anchor.endPoint);

      const mid = fil.curve.v1.copy(start).lerp(end, 0.5);
      const bendAmp = 0.24 * bloomEase;
      mid.addScaledVector(fil.tangent, Math.sin(elapsed * 1.4 + fil.phase) * bendAmp);
      mid.addScaledVector(fil.bitangent, Math.cos(elapsed * 1.15 + fil.phase) * bendAmp);

      const posAttr = fil.geom.attributes.position;
      for (let s = 0; s <= fil.segments; s++) {
        const pt = fil.curve.getPoint(s / fil.segments);
        posAttr.setXYZ(s, pt.x, pt.y, pt.z);
      }
      posAttr.needsUpdate = true;
      fil.lineMat.opacity = filamentVis * (0.14 + 0.24 * bloomEase);

      // 更新沿曲线流动的 2 颗发光微光粒子
      for (const b of fil.beads) {
        const t = ((elapsed * 0.52 + fil.phase * 0.17 + b.offset) % 1 + 1) % 1;
        const pt = fil.curve.getPoint(t);
        b.mesh.position.copy(pt);
        b.mesh.visible = true;
        const fade = Math.sin(t * Math.PI);
        b.mesh.scale.setScalar(0.65 + fade * 0.65);
        b.mat.opacity = filamentVis * fade * 0.92;
      }
    }
  }
}
