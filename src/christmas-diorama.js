import * as THREE from 'three';
import {
  createSoftGlowTexture,
  createStarburstTexture,
  createFirNeedleTextures,
  createCandyCaneTexture,
} from './christmas-textures.js?v=20261214-4';

const MAX_FILAMENTS = 10;

/**
 * 构建带有自然波浪枝叶棱角的多层冷杉树冠几何体
 */
function createFlutedFirTierGeometry({
  topRadius = 0.06,
  bottomRadius = 0.42,
  height = 0.34,
  lobes = 10,
  radialSegments = 60,
  heightSegments = 9,
  lobeDepth = 0.19,
  flare = 0.09,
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
    const secondaryWave = Math.cos(angle * lobes * 2 + phase * 1.7) * 0.26;
    const scallop = 1 + (primaryWave * 0.8 + secondaryWave) * lobeDepth * Math.pow(t, 0.85);
    const bellCurve = 1 + flare * Math.sin(t * Math.PI * 0.85) * t;

    const scale = scallop * bellCurve;
    const droop = -0.028 * Math.pow(t, 2.2) * (0.55 + 0.45 * primaryWave);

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
  lobes = 10,
  radialSegments = 60,
  lobeDepth = 0.19,
  flare = 0.09,
  phase = 0,
}) {
  // 仅在树冠下缘波浪枝尖轻覆一圈细腻蓬松雪檐（占每层高度 24%），充分露出深翠冷杉松针本色
  const snowRatio = 0.24;
  const snowStart = 1 - snowRatio;
  const snowHeight = height * snowRatio;
  const geom = new THREE.CylinderGeometry(
    THREE.MathUtils.lerp(topRadius, bottomRadius, snowStart) * 1.015,
    bottomRadius * 1.028,
    snowHeight,
    radialSegments,
    4,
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
    const globalT = snowStart + localT * snowRatio;
    const angle = Math.atan2(z, x);

    const primaryWave = Math.cos(angle * lobes + phase);
    const secondaryWave = Math.cos(angle * lobes * 2 + phase * 1.7) * 0.26;
    const scallop = 1 + (primaryWave * 0.82 + secondaryWave) * lobeDepth * Math.pow(globalT, 0.85);
    const bellCurve = 1 + flare * Math.sin(globalT * Math.PI * 0.85) * globalT;

    // 雪沿枝尖轻盈垂坠成精致薄雪檐
    const snowEdgeBump = 1 + 0.020 * Math.sin(localT * Math.PI);
    const scale = scallop * bellCurve * snowEdgeBump;
    const waveTop = (1 - localT) * 0.014 * Math.sin(angle * lobes + phase + 0.4);
    const droop = -0.025 * Math.pow(globalT, 2.2) * (0.55 + 0.45 * primaryWave);

    pos.setXYZ(i, x * scale, y + droop + waveTop - (height - snowHeight) * 0.5 + 0.004, z * scale);
  }
  geom.computeVertexNormals();
  return geom;
}

/**
 * 构建 3D 精密多面体八角伯利恒立体金星（4 主芒 + 4 副芒，双面立体棱晶）
 */
function createBethlehemStarGeometry(longR = 0.17, shortR = 0.098, innerR = 0.04, depth = 0.042) {
  const vertices = [];
  const frontApex = [0, 0, depth];
  const backApex = [0, 0, -depth];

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
    vertices.push(...frontApex, ...p1, ...p2);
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
    roughness: 0.30,
    metalness: 0.24,
  });
  const body = new THREE.Mesh(new THREE.BoxGeometry(sizeX, sizeY, sizeZ), bodyMat);
  group.add(body);

  const r1 = new THREE.Mesh(new THREE.BoxGeometry(sizeX + 0.006, sizeY + 0.006, sizeZ * 0.22), ribbonMat);
  const r2 = new THREE.Mesh(new THREE.BoxGeometry(sizeX * 0.22, sizeY + 0.006, sizeZ + 0.006), ribbonMat);
  group.add(r1, r2);

  // 微型双环顶结
  const bowA = new THREE.Mesh(new THREE.TorusGeometry(sizeX * 0.16, 0.0065, 6, 12), ribbonMat);
  bowA.position.y = sizeY * 0.5 + 0.01;
  bowA.rotation.set(Math.PI / 3, 0.4, 0);
  const bowB = new THREE.Mesh(new THREE.TorusGeometry(sizeX * 0.15, 0.006, 6, 12), ribbonMat);
  bowB.position.y = sizeY * 0.5 + 0.01;
  bowB.rotation.set(-Math.PI / 3, -0.4, 0);
  group.add(bowA, bowB);

  return group;
}

/**
 * 宏伟主角圣诞树奇境（Diorama）+ 双螺旋金色流光星带 + 星尘漩涡 + 动态牵引引力丝
 * - 合拢时（openness = 0）精密微缩至 0.54× 封存于 45° 斜切礼盒内部，零穿模零漏光
 * - 张开时（openness -> 1）华丽成长放大至 ~2.08× 成为绝对震撼的舞台 C 位巨型圣诞树
 */
export class ChristmasDiorama {
  constructor() {
    this.group = new THREE.Group();
    this.group.name = 'christmas-diorama';

    // 独立承载世界级星尘漩涡与牵引照片的金色引力丝（位于礼盒旋转坐标系中）
    this.fxGroup = new THREE.Group();
    this.fxGroup.name = 'christmas-magic-fx';

    this.fairyMaterials = [];
    this.baubleMaterials = [];
    this.filaments = [];
    this.themeMix = 0; // 0 = 红金暖夜, 1 = 极光冰雪
    this.magicPulse = 0;
    this.currentScale = 0.54;

    this._cWarmGold = new THREE.Color('#ffd37a');
    this._cIceGold = new THREE.Color('#b6ecff');
    this._cWarmPlatinum = new THREE.Color('#dceeff');
    this._cWarmFir = new THREE.Color('#0f633a');
    this._cIceFir = new THREE.Color('#16687d');
    this._cWarmFirEmissive = new THREE.Color('#052414');
    this._cIceFirEmissive = new THREE.Color('#07222b');
    this._cWarmLight = new THREE.Color('#ffbd5c');
    this._cIceLight = new THREE.Color('#80e8ff');
    this._cWarmGlow = new THREE.Color('#ffd082');
    this._cIceGlow = new THREE.Color('#92f2ff');
    this._tmpColor = new THREE.Color();
    this._tmpDir = new THREE.Vector3();

    this._buildPedestal();
    this._buildChristmasTree();
    this._buildBethlehemTopper();
    this._buildHelixRibbons();
    this._buildCoreLights();
    this._buildStardustVortex();
    this._buildMagicFilaments();
  }

  _buildPedestal() {
    this.pedestalGroup = new THREE.Group();
    this.pedestalGroup.position.y = -0.58;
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
      new THREE.Vector2(0.0, 0.135),
      new THREE.Vector2(0.18, 0.126),
      new THREE.Vector2(0.35, 0.098),
      new THREE.Vector2(0.49, 0.052),
      new THREE.Vector2(0.53, 0.014),
      new THREE.Vector2(0.505, -0.01),
      new THREE.Vector2(0.0, -0.01),
    ];
    const snowGeom = new THREE.LatheGeometry(snowProfile, 56);
    this.snowMat = new THREE.MeshPhysicalMaterial({
      color: 0xcbd6e4,
      roughness: 0.86,
      metalness: 0.02,
      clearcoat: 0.06,
      clearcoatRoughness: 0.55,
      emissive: 0x0a1320,
      emissiveIntensity: 0.0,
    });
    const snowMound = new THREE.Mesh(snowGeom, this.snowMat);
    this.pedestalGroup.add(snowMound);

    // 3. 阶梯式香槟金金属托盘
    const baseProfile = [
      new THREE.Vector2(0.0, -0.115),
      new THREE.Vector2(0.15, -0.105),
      new THREE.Vector2(0.30, -0.072),
      new THREE.Vector2(0.48, -0.050),
      new THREE.Vector2(0.555, -0.016),
      new THREE.Vector2(0.555, 0.018),
      new THREE.Vector2(0.525, 0.024),
      new THREE.Vector2(0.495, -0.005),
    ];
    const baseGeom = new THREE.LatheGeometry(baseProfile, 56);
    const baseMesh = new THREE.Mesh(baseGeom, this.goldMat);
    this.pedestalGroup.add(baseMesh);

    // 4. 双层优雅反向旋转的镂空香槟金星环底座
    this.starRingGroup = new THREE.Group();
    this.starRingGroup.position.y = -0.018;
    this.pedestalGroup.add(this.starRingGroup);

    const outerRing = new THREE.Mesh(new THREE.TorusGeometry(0.67, 0.013, 12, 84), this.goldMat);
    outerRing.rotation.x = Math.PI / 2;
    this.starRingGroup.add(outerRing);

    const midRing = new THREE.Mesh(new THREE.TorusGeometry(0.612, 0.007, 10, 72), this.goldMat);
    midRing.rotation.x = Math.PI / 2;
    this.starRingGroup.add(midRing);

    const pearlGeom = new THREE.OctahedronGeometry(0.022, 0);
    const spokeGeom = new THREE.BoxGeometry(0.008, 0.008, 0.058);
    this.ringGemMat = new THREE.MeshStandardMaterial({
      color: 0xfff2c6,
      emissive: 0xffc864,
      emissiveIntensity: 0.85,
      roughness: 0.15,
      metalness: 0.4,
    });
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const spoke = new THREE.Mesh(spokeGeom, this.goldMat);
      spoke.position.set(Math.sin(a) * 0.641, 0, Math.cos(a) * 0.641);
      spoke.rotation.y = a;
      this.starRingGroup.add(spoke);

      if (i % 2 === 0) {
        const gem = new THREE.Mesh(pearlGeom, this.ringGemMat);
        gem.position.set(Math.sin(a) * 0.67, 0.005, Math.cos(a) * 0.67);
        this.starRingGroup.add(gem);
      }
    }

    // 下层反向旋转的精细内镂空星环
    this.innerStarRingGroup = new THREE.Group();
    this.innerStarRingGroup.position.y = -0.072;
    this.pedestalGroup.add(this.innerStarRingGroup);

    const lowerRing = new THREE.Mesh(new THREE.TorusGeometry(0.565, 0.009, 10, 72), this.goldMat);
    lowerRing.rotation.x = Math.PI / 2;
    this.innerStarRingGroup.add(lowerRing);

    const lowerSubRing = new THREE.Mesh(new THREE.TorusGeometry(0.515, 0.0055, 8, 64), this.goldMat);
    lowerSubRing.rotation.x = Math.PI / 2;
    this.innerStarRingGroup.add(lowerSubRing);

    const lowerSpokeGeom = new THREE.BoxGeometry(0.006, 0.006, 0.050);
    const lowerStudGeom = new THREE.OctahedronGeometry(0.015, 0);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI * 2) / 8 + Math.PI / 8;
      const s = new THREE.Mesh(lowerSpokeGeom, this.goldMat);
      s.position.set(Math.sin(a) * 0.54, 0, Math.cos(a) * 0.54);
      s.rotation.y = a;
      this.innerStarRingGroup.add(s);

      const stud = new THREE.Mesh(lowerStudGeom, this.ringGemMat);
      stud.position.set(Math.sin(a) * 0.565, 0.003, Math.cos(a) * 0.565);
      this.innerStarRingGroup.add(stud);
    }

    // 5. 底座 5 个精致高低错落的迷你圣诞礼物盒
    const miniGifts = [
      { pos: [0.25, 0.132, 0.22], rotY: 0.48, size: [0.115, 0.10, 0.115], color: 0xb91c3c },
      { pos: [-0.26, 0.125, 0.18], rotY: -0.62, size: [0.098, 0.086, 0.122], color: 0x116b4c },
      { pos: [0.04, 0.116, -0.30], rotY: 0.28, size: [0.12, 0.076, 0.096], color: 0x1d4f8a },
      { pos: [-0.14, 0.138, -0.22], rotY: 1.05, size: [0.082, 0.112, 0.082], color: 0x8f1d42 },
      { pos: [0.29, 0.106, -0.11], rotY: -0.35, size: [0.092, 0.068, 0.105], color: 0xd9a441 },
    ];
    for (const g of miniGifts) {
      const box = createMiniGiftBox(g.size[0], g.size[1], g.size[2], g.color, this.goldMat);
      box.position.set(...g.pos);
      box.rotation.y = g.rotY;
      this.pedestalGroup.add(box);
    }

    // 6. 树下 3 根经典红白金螺旋圣诞糖果拐杖（Candy Cane）+ 4 颗雪落小松果
    const caneCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0.13, 0),
      new THREE.Vector3(0.012, 0.165, 0),
      new THREE.Vector3(0.036, 0.172, 0),
      new THREE.Vector3(0.052, 0.152, 0),
      new THREE.Vector3(0.054, 0.128, 0),
    ]);
    const caneGeom = new THREE.TubeGeometry(caneCurve, 28, 0.0115, 8, false);
    const caneTex = createCandyCaneTexture();
    const caneMat = new THREE.MeshPhysicalMaterial({
      map: caneTex,
      roughness: 0.24,
      metalness: 0.06,
      clearcoat: 0.72,
      clearcoatRoughness: 0.14,
    });
    const caneSpecs = [
      { pos: [0.11, 0.085, 0.34], rot: [0.16, 0.45, -0.26] },
      { pos: [-0.33, 0.072, -0.02], rot: [-0.14, -1.2, 0.24] },
      { pos: [0.22, 0.075, -0.27], rot: [0.18, 2.35, -0.22] },
    ];
    for (const cs of caneSpecs) {
      const cane = new THREE.Mesh(caneGeom, caneMat);
      cane.position.set(...cs.pos);
      cane.rotation.set(...cs.rot);
      this.pedestalGroup.add(cane);
    }

    const coneGeom = new THREE.IcosahedronGeometry(0.026, 1);
    coneGeom.scale(0.86, 1.32, 0.86);
    const coneMat = new THREE.MeshStandardMaterial({
      color: 0x5c361e,
      roughness: 0.84,
      metalness: 0.08,
      flatShading: true,
    });
    const conePositions = [
      [-0.12, 0.11, 0.31, 0.4, 0.3, 0.2],
      [0.35, 0.08, 0.09, -0.3, 0.9, 0.5],
      [-0.24, 0.09, -0.25, 0.5, -0.4, -0.3],
      [0.06, 0.09, 0.37, 0.2, 1.1, -0.4],
    ];
    for (const [cx, cy, cz, rx, ry, rz] of conePositions) {
      const pineCone = new THREE.Mesh(coneGeom, coneMat);
      pineCone.position.set(cx, cy, cz);
      pineCone.rotation.set(rx, ry, rz);
      this.pedestalGroup.add(pineCone);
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
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.062, 0.102, 0.34, 18), trunkMat);
    trunk.position.y = -0.40;
    this.treeGroup.add(trunk);

    // 深翠冷杉松针材质（程序化松针纹路 + 凹凸立体针叶质感，平滑支持红金暖夜 <-> 极光冰雪）
    const firNeedleTex = createFirNeedleTextures();
    this.firMat = new THREE.MeshStandardMaterial({
      color: 0x116b3f,
      map: firNeedleTex.map,
      bumpMap: firNeedleTex.bumpMap,
      bumpScale: 0.022,
      roughnessMap: firNeedleTex.roughnessMap,
      roughness: 0.72,
      metalness: 0.05,
      emissive: 0x052414,
      emissiveIntensity: 0.13,
    });

    // 6 层丰茂雕琢波浪冷杉树冠 + 细腻哑光积雪裙边
    const tiers = [
      { y: -0.24, topR: 0.19, botR: 0.52, h: 0.34, lobes: 12, phase: 0.0 },
      { y: -0.04, topR: 0.16, botR: 0.445, h: 0.32, lobes: 11, phase: 0.32 },
      { y: 0.15, topR: 0.13, botR: 0.37, h: 0.30, lobes: 10, phase: 0.68 },
      { y: 0.33, topR: 0.095, botR: 0.295, h: 0.28, lobes: 9, phase: 1.05 },
      { y: 0.50, topR: 0.06, botR: 0.22, h: 0.25, lobes: 8, phase: 1.42 },
      { y: 0.65, topR: 0.008, botR: 0.148, h: 0.23, lobes: 7, phase: 1.80 },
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

    // 流畅细腻的螺旋缠绕金色细灯带丝线（Garland）
    const spiralPoints = [];
    const spiralTurns = 4.25;
    const spiralSamples = 128;
    for (let i = 0; i <= spiralSamples; i++) {
      const u = i / spiralSamples;
      const y = THREE.MathUtils.lerp(-0.36, 0.72, u);
      const r = THREE.MathUtils.lerp(0.535, 0.075, Math.pow(u, 0.94));
      const theta = u * Math.PI * 2 * spiralTurns;
      spiralPoints.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
    }
    const spiralCurve = new THREE.CatmullRomCurve3(spiralPoints);
    const garlandGeom = new THREE.TubeGeometry(spiralCurve, 168, 0.0056, 7, false);
    const garlandMesh = new THREE.Mesh(garlandGeom, this.goldMat);
    this.treeGroup.add(garlandMesh);

    // 64 颗沿螺旋排布的精细珠宝小灯珠（克制不过曝，高光微触发 Bloom 星点）
    const lightPalette = [
      { warm: new THREE.Color('#ffe08c'), ice: new THREE.Color('#a6f2ff') },
      { warm: new THREE.Color('#ff5e78'), ice: new THREE.Color('#c4b5fd') },
      { warm: new THREE.Color('#fff5d6'), ice: new THREE.Color('#ffffff') },
      { warm: new THREE.Color('#ffaa48'), ice: new THREE.Color('#5ef2d6') },
    ];

    // 16 组错峰呼吸材质（4 色 × 4 相位）
    for (let c = 0; c < lightPalette.length; c++) {
      for (let p = 0; p < 4; p++) {
        const mat = new THREE.MeshStandardMaterial({
          color: lightPalette[c].warm.clone(),
          emissive: lightPalette[c].warm.clone(),
          emissiveIntensity: 1.15,
          roughness: 0.18,
          metalness: 0.1,
        });
        this.fairyMaterials.push({
          mat,
          warm: lightPalette[c].warm,
          ice: lightPalette[c].ice,
          phase: c * 1.45 + p * 1.57,
          speed: 2.35 + (p % 3) * 0.62,
        });
      }
    }

    const bulbGeom = new THREE.SphereGeometry(0.0135, 10, 10);
    const bulbCount = 64;
    for (let i = 0; i < bulbCount; i++) {
      const u = 0.025 + (i / (bulbCount - 1)) * 0.935;
      const pt = spiralCurve.getPointAt(u);
      const radialDir = new THREE.Vector3(pt.x, 0, pt.z).normalize();
      const matEntry = this.fairyMaterials[i % this.fairyMaterials.length];
      const bulb = new THREE.Mesh(bulbGeom, matEntry.mat);
      bulb.position.copy(pt).addScaledVector(radialDir, 0.011);
      bulb.position.y -= 0.005;
      this.treeGroup.add(bulb);
    }

    // 32 颗高反光镜面宝石挂球（反射 PMREM 影棚环境）
    const baubleSpecs = [
      { warm: new THREE.Color('#d91e3a'), ice: new THREE.Color('#38bdf8'), metal: 0.88, rough: 0.11 },
      { warm: new THREE.Color('#f6d27a'), ice: new THREE.Color('#e2f1ff'), metal: 0.96, rough: 0.09 },
      { warm: new THREE.Color('#ffe8c2'), ice: new THREE.Color('#a78bfa'), metal: 0.78, rough: 0.15 },
      { warm: new THREE.Color('#b82848'), ice: new THREE.Color('#5eead4'), metal: 0.90, rough: 0.12 },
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

    const baubleGeom = new THREE.SphereGeometry(0.032, 16, 16);
    const capGeom = new THREE.CylinderGeometry(0.010, 0.012, 0.013, 8);
    const baubleCount = 32;
    for (let i = 0; i < baubleCount; i++) {
      const u = 0.055 + (i / (baubleCount - 1)) * 0.84;
      const y = THREE.MathUtils.lerp(-0.33, 0.65, u);
      const r = THREE.MathUtils.lerp(0.515, 0.125, Math.pow(u, 0.94));
      const theta = i * 2.399963 + 0.5;

      const holder = new THREE.Group();
      holder.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
      const scale = THREE.MathUtils.lerp(1.06, 0.68, u);
      holder.scale.setScalar(scale);

      const sphere = new THREE.Mesh(baubleGeom, this.baubleMaterials[i % this.baubleMaterials.length].mat);
      const cap = new THREE.Mesh(capGeom, this.goldMat);
      cap.position.y = 0.032;
      holder.add(sphere, cap);
      this.treeGroup.add(holder);
    }

    // 高定圣诞树精致 3D 挂饰组合：10 枚立体蝴蝶结 + 8 枚金色圣诞小铃铛 + 6 枚八角星吊坠
    const bowLoopGeom = new THREE.TorusGeometry(0.024, 0.0085, 8, 16);
    const bowKnotGeom = new THREE.SphereGeometry(0.012, 10, 10);
    const bowTailGeom = new THREE.BoxGeometry(0.011, 0.042, 0.005);
    this.bowOrnamentMat = new THREE.MeshPhysicalMaterial({
      color: 0xc91d3b,
      roughness: 0.36,
      metalness: 0.25,
      clearcoat: 0.55,
      clearcoatRoughness: 0.22,
    });
    for (let i = 0; i < 10; i++) {
      const u = 0.10 + (i / 9) * 0.72;
      const y = THREE.MathUtils.lerp(-0.29, 0.56, u);
      const r = THREE.MathUtils.lerp(0.51, 0.175, Math.pow(u, 0.94));
      const theta = i * 2.399963 + 1.65;

      const bow = new THREE.Group();
      bow.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
      bow.lookAt(Math.cos(theta) * (r + 1), y + 0.08, Math.sin(theta) * (r + 1));
      const mat = i % 2 === 0 ? this.bowOrnamentMat : this.goldMat;

      const leftLoop = new THREE.Mesh(bowLoopGeom, mat);
      leftLoop.position.set(-0.020, 0.004, 0);
      leftLoop.scale.set(1.15, 0.78, 0.65);
      const rightLoop = new THREE.Mesh(bowLoopGeom, mat);
      rightLoop.position.set(0.020, 0.004, 0);
      rightLoop.scale.set(1.15, 0.78, 0.65);
      const knot = new THREE.Mesh(bowKnotGeom, this.goldMat);
      const tailL = new THREE.Mesh(bowTailGeom, mat);
      tailL.position.set(-0.013, -0.026, -0.002);
      tailL.rotation.z = 0.28;
      const tailR = new THREE.Mesh(bowTailGeom, mat);
      tailR.position.set(0.013, -0.026, -0.002);
      tailR.rotation.z = -0.28;
      bow.add(leftLoop, rightLoop, knot, tailL, tailR);
      bow.scale.setScalar(THREE.MathUtils.lerp(1.08, 0.76, u));
      this.treeGroup.add(bow);
    }

    // 8 枚金色圣诞小铃铛（钟身 + 细环底沿 + 铃锤）
    const bellProfile = [
      new THREE.Vector2(0.0, 0.026),
      new THREE.Vector2(0.011, 0.024),
      new THREE.Vector2(0.016, 0.012),
      new THREE.Vector2(0.024, -0.012),
      new THREE.Vector2(0.029, -0.020),
      new THREE.Vector2(0.025, -0.022),
      new THREE.Vector2(0.018, -0.012),
    ];
    const bellGeom = new THREE.LatheGeometry(bellProfile, 16);
    const clapperGeom = new THREE.SphereGeometry(0.0075, 8, 8);
    for (let i = 0; i < 8; i++) {
      const u = 0.08 + (i / 7) * 0.56;
      const y = THREE.MathUtils.lerp(-0.31, 0.36, u);
      const r = THREE.MathUtils.lerp(0.515, 0.265, Math.pow(u, 0.94));
      const theta = i * 2.399963 + 2.85;

      const bellHolder = new THREE.Group();
      bellHolder.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
      bellHolder.rotation.z = (i % 2 === 0 ? 1 : -1) * 0.16;
      const bellMesh = new THREE.Mesh(bellGeom, this.goldMat);
      const clapper = new THREE.Mesh(clapperGeom, this.goldMat);
      clapper.position.y = -0.023;
      bellHolder.add(bellMesh, clapper);
      bellHolder.scale.setScalar(THREE.MathUtils.lerp(1.05, 0.82, u));
      this.treeGroup.add(bellHolder);
    }

    // 6 枚微雕金色八角星吊坠（点缀中上层树冠）
    const miniStarGeom = createBethlehemStarGeometry(0.036, 0.020, 0.009, 0.010);
    for (let i = 0; i < 6; i++) {
      const u = 0.32 + (i / 5) * 0.52;
      const y = THREE.MathUtils.lerp(-0.06, 0.60, u);
      const r = THREE.MathUtils.lerp(0.39, 0.155, Math.pow(u, 0.94));
      const theta = i * 2.399963 + 4.15;

      const charm = new THREE.Mesh(miniStarGeom, this.goldMat);
      charm.position.set(Math.cos(theta) * r, y, Math.sin(theta) * r);
      charm.lookAt(Math.cos(theta) * (r + 1), y, Math.sin(theta) * (r + 1));
      charm.scale.setScalar(THREE.MathUtils.lerp(1.0, 0.72, (u - 0.32) / 0.52));
      this.treeGroup.add(charm);
    }
  }

  _buildBethlehemTopper() {
    this.starGroup = new THREE.Group();
    this.starGroup.position.y = 0.855;
    this.group.add(this.starGroup);

    // 3D 多面体八角伯利恒金星
    const starGeom = createBethlehemStarGeometry(0.165, 0.094, 0.038, 0.040);
    this.starMat = new THREE.MeshStandardMaterial({
      color: 0xfff1bf,
      emissive: 0xffc75c,
      emissiveIntensity: 1.12,
      metalness: 0.86,
      roughness: 0.18,
      flatShading: true,
    });
    this.starMesh = new THREE.Mesh(starGeom, this.starMat);
    this.starGroup.add(this.starMesh);

    // 树顶星底座细金柱
    const finial = new THREE.Mesh(new THREE.ConeGeometry(0.022, 0.088, 10), this.goldMat);
    finial.position.y = -0.098;
    finial.rotation.x = Math.PI;
    this.starGroup.add(finial);

    // 十字光学星芒 Sprite
    const starburstTex = createStarburstTexture();
    this.starburstMat = new THREE.SpriteMaterial({
      map: starburstTex,
      color: 0xffe9b0,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starburstSprite = new THREE.Sprite(this.starburstMat);
    this.starburstSprite.scale.set(0.40, 0.40, 1);
    this.starGroup.add(this.starburstSprite);

    // 极克制的树心微晕（绝不泛白遮挡冷杉枝叶）
    const glowTex = createSoftGlowTexture();
    this.coreGlowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffd082,
      transparent: true,
      opacity: 0.04,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.coreGlowSprite = new THREE.Sprite(this.coreGlowMat);
    this.coreGlowSprite.position.set(0, 0.02, 0);
    this.coreGlowSprite.scale.set(0.80, 0.95, 1);
    this.group.add(this.coreGlowSprite);
  }

  /**
   * 2 条优雅盘绕大圣诞树缓缓上升的「螺旋金色流光星带」+ 伴生上升星尘微粒
   */
  _buildHelixRibbons() {
    this.helixGroup = new THREE.Group();
    this.helixGroup.name = 'christmas-helix-ribbons';
    this.group.add(this.helixGroup);

    this.helixRibbonUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uColorA: { value: new THREE.Color('#ffd97a') },
      uColorB: { value: new THREE.Color('#fff5d4') },
    };

    const ribbonMat = new THREE.ShaderMaterial({
      uniforms: this.helixRibbonUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uOpacity;
        uniform vec3 uColorA;
        uniform vec3 uColorB;

        varying vec2 vUv;

        void main() {
          // 沿螺旋向上流动的细密流光脉冲（严格满足 smoothstep edge0 < edge1）
          float endFade = smoothstep(0.0, 0.14, vUv.x) * (1.0 - smoothstep(0.82, 1.0, vUv.x));
          float flow1 = 0.5 + 0.5 * sin(vUv.x * 26.0 - uTime * 3.2);
          float flow2 = 0.5 + 0.5 * sin(vUv.x * 52.0 - uTime * 5.1 + 1.4);
          float core = 1.0 - abs(vUv.y - 0.5) * 2.0;
          float sheen = 0.34 + 0.46 * (flow1 * flow1) + 0.26 * (flow2 * flow2);

          vec3 col = mix(uColorA, uColorB, 0.35 + 0.45 * flow1 * core);
          float alpha = endFade * sheen * (0.45 + 0.55 * core) * uOpacity;
          if (alpha <= 0.004) discard;
          gl_FragColor = vec4(col, clamp(alpha, 0.0, 0.85));
        }
      `,
    });

    for (let h = 0; h < 2; h++) {
      const pts = [];
      const phaseOffset = h * Math.PI;
      const samples = 96;
      const turns = 2.65;
      for (let i = 0; i <= samples; i++) {
        const u = i / samples;
        const y = THREE.MathUtils.lerp(-0.46, 0.80, u);
        const r = THREE.MathUtils.lerp(0.66, 0.16, Math.pow(u, 0.88)) + Math.sin(u * Math.PI * 3.0) * 0.025;
        const theta = u * Math.PI * 2 * turns + phaseOffset;
        pts.push(new THREE.Vector3(Math.cos(theta) * r, y, Math.sin(theta) * r));
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      const tubeGeom = new THREE.TubeGeometry(curve, 140, 0.0095, 6, false);
      const mesh = new THREE.Mesh(tubeGeom, ribbonMat);
      this.helixGroup.add(mesh);
    }

    // 伴生沿双螺旋缓缓上升的 140 颗流光金尘
    const count = 140;
    const uSeeds = new Float32Array(count);
    const strand = new Float32Array(count);
    const jitterR = new Float32Array(count);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const dummyPos = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      uSeeds[i] = Math.random();
      strand[i] = i % 2 === 0 ? 0.0 : Math.PI;
      jitterR[i] = (Math.random() - 0.5) * 0.11;
      sizes[i] = 4.0 + Math.random() * 6.8;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const pGeom = new THREE.BufferGeometry();
    pGeom.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    pGeom.setAttribute('aU', new THREE.BufferAttribute(uSeeds, 1));
    pGeom.setAttribute('aStrand', new THREE.BufferAttribute(strand, 1));
    pGeom.setAttribute('aJitter', new THREE.BufferAttribute(jitterR, 1));
    pGeom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    pGeom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    this.helixParticleUniforms = {
      uTime: { value: 0 },
      uOpacity: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uColorA: { value: new THREE.Color('#ffe28a') },
      uColorB: { value: new THREE.Color('#fff8e0') },
    };

    const pMat = new THREE.ShaderMaterial({
      uniforms: this.helixParticleUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aU;
        attribute float aStrand;
        attribute float aJitter;
        attribute float aSize;
        attribute float aPhase;

        uniform float uTime;
        uniform float uOpacity;
        uniform float uPixelRatio;

        varying float vAlpha;
        varying float vMix;
        varying float vTwinkle;

        void main() {
          float u = fract(aU + uTime * 0.085);
          float y = mix(-0.46, 0.82, u);
          float r = mix(0.66, 0.16, pow(max(u, 0.0), 0.88)) + aJitter;
          float theta = u * 6.2831853 * 2.65 + aStrand;

          vec3 pos = vec3(cos(theta) * r, y + sin(uTime * 2.1 + aPhase) * 0.02, sin(theta) * r);
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float endFade = smoothstep(0.0, 0.14, u) * (1.0 - smoothstep(0.84, 1.0, u));
          float twinkle = 0.55 + 0.45 * sin(uTime * 4.2 + aPhase * 3.0);
          vTwinkle = twinkle;
          vMix = fract(aPhase * 1.37);
          vAlpha = endFade * twinkle * uOpacity * 0.72;

          float depth = max(-mvPosition.z, 1.0);
          gl_PointSize = clamp((aSize * (0.7 + 0.4 * twinkle) * uPixelRatio) * (4.5 / depth), 1.5, 12.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;

        varying float vAlpha;
        varying float vMix;
        varying float vTwinkle;

        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          float core = exp(-d * d * 38.0);
          float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.28;
          float rayH = exp(-abs(uv.y) * 28.0) * (1.0 - smoothstep(0.04, 0.46, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 28.0) * (1.0 - smoothstep(0.04, 0.46, abs(uv.y)));
          float energy = core + halo + (rayH + rayV) * 0.45 * vTwinkle;
          vec3 col = mix(uColorA, uColorB, vMix) * (1.0 + 0.45 * core);
          gl_FragColor = vec4(col, clamp(energy * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.helixPoints = new THREE.Points(pGeom, pMat);
    this.helixPoints.frustumCulled = false;
    this.helixGroup.add(this.helixPoints);
  }

  _buildCoreLights() {
    // 核心主暖金点光源（克制强度，确保大圣诞树每一层枝叶与雪裙清晰立体、绝不过曝）
    this.coreLight = new THREE.PointLight(0xffbd5c, 0.16, 10.5, 1.55);
    this.coreLight.position.set(0, 0.16, 0);
    this.group.add(this.coreLight);

    // 树顶伯利恒星微点光源
    this.starLight = new THREE.PointLight(0xffe4a0, 0.10, 5.2, 1.8);
    this.starLight.position.set(0, 0.90, 0);
    this.group.add(this.starLight);
  }

  _buildStardustVortex() {
    const count = 380;
    const angles = new Float32Array(count);
    const radii = new Float32Array(count);
    const heights = new Float32Array(count);
    const speeds = new Float32Array(count);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const positions = new Float32Array(count * 3);

    for (let i = 0; i < count; i++) {
      angles[i] = Math.random() * Math.PI * 2;
      radii[i] = 0.42 + Math.pow(Math.random(), 0.72) * 2.85;
      heights[i] = (Math.random() - 0.46) * 2.95;
      speeds[i] = 0.28 + Math.random() * 0.68;
      sizes[i] = 4.4 + Math.random() * 9.2;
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
          float swirl = aAngle + uTime * aSpeed * (0.42 + openEase * 0.65) + openEase * 2.25;
          float r = mix(0.14 + aRadius * 0.12, 0.55 + aRadius * 1.05, openEase);
          float y = mix(aHeight * 0.18, aHeight * (0.72 + openEase * 0.42) + sin(uTime * 1.05 + aPhase) * 0.18, openEase);

          vec3 pos = vec3(cos(swirl) * r, y, sin(swirl) * r);
          vec4 mvPosition = modelViewMatrix * vec4(pos, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float twinkle = 0.52 + 0.48 * sin(uTime * (2.5 + aSpeed * 2.1) + aPhase * 3.1);
          vTwinkle = twinkle;
          vMix = fract(aPhase * 1.37);
          vAlpha = smoothstep(0.03, 0.24, uOpenness) * (0.36 + 0.58 * twinkle) * 0.72;

          float sizeScale = mix(0.55, 1.12, openEase) * (0.75 + 0.40 * twinkle);
          gl_PointSize = clamp((aSize * sizeScale * uPixelRatio) * (4.6 / max(-mvPosition.z, 1.0)), 1.5, 16.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColorA;
        uniform vec3 uColorB;

        varying float vTwinkle;
        varying float vAlpha;
        varying float vMix;

        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          float core = exp(-d * d * 38.0);
          float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.28;
          float rayH = exp(-abs(uv.y) * 28.0) * (1.0 - smoothstep(0.04, 0.48, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 28.0) * (1.0 - smoothstep(0.04, 0.48, abs(uv.y)));
          float star = (rayH + rayV) * 0.48 * vTwinkle;

          float intensity = core + halo + star;
          vec3 col = mix(uColorA, uColorB, vMix) * (1.02 + 0.50 * core);
          gl_FragColor = vec4(col, clamp(intensity * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.stardustPoints = new THREE.Points(geom, mat);
    this.stardustPoints.frustumCulled = false;
    this.fxGroup.add(this.stardustPoints);
  }

  _buildMagicFilaments() {
    const segments = 24;
    const beadGeom = new THREE.SphereGeometry(0.024, 8, 8);

    for (let i = 0; i < MAX_FILAMENTS; i++) {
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
      line.visible = false;
      this.fxGroup.add(line);

      // 每条牵引引力丝上 2 颗流动能量光珠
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
        line,
        lineMat,
        beads,
        curve: new THREE.QuadraticBezierCurve3(new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()),
        tangent: new THREE.Vector3(),
        bitangent: new THREE.Vector3(),
        phase: i * 0.92,
      });
    }
  }

  setPixelRatio(dpr) {
    this.stardustUniforms.uPixelRatio.value = dpr;
    this.helixParticleUniforms.uPixelRatio.value = dpr;
  }

  /**
   * 实时平滑过渡主题色系（0 = 红金暖夜, 1 = 极光冰雪）
   */
  setThemeMix(mix) {
    this.themeMix = mix;

    this.firMat.color.copy(this._cWarmFir).lerp(this._cIceFir, mix);
    this.firMat.emissive.copy(this._cWarmFirEmissive).lerp(this._cIceFirEmissive, mix);
    this.goldMat.color.copy(this._cWarmGold).lerp(this._cWarmPlatinum, mix * 0.72);
    this.starMat.emissive.copy(this._cWarmLight).lerp(this._cIceLight, mix * 0.75);
    this.ringGemMat.emissive.copy(this._cWarmLight).lerp(this._cIceLight, mix);

    this.coreLight.color.copy(this._cWarmLight).lerp(this._cIceLight, mix);
    this.starLight.color.copy(this._cWarmGold).lerp(this._cIceGold, mix);
    this.starburstMat.color.copy(this._cWarmGold).lerp(this._cIceGold, mix);
    this.coreGlowMat.color.copy(this._cWarmGlow).lerp(this._cIceGlow, mix);

    for (const item of this.fairyMaterials) {
      item.mat.color.copy(item.warm).lerp(item.ice, mix);
      item.mat.emissive.copy(item.warm).lerp(item.ice, mix);
    }
    for (const b of this.baubleMaterials) {
      b.mat.color.copy(b.warm).lerp(b.ice, mix);
    }
    if (this.bowOrnamentMat) {
      this.bowOrnamentMat.color.set('#c91d3b').lerp(new THREE.Color('#6366f1'), mix);
    }
    // 螺旋流光星带、星尘与引力丝色调
    this.helixRibbonUniforms.uColorA.value.set('#ffd97a').lerp(new THREE.Color('#6eeeff'), mix);
    this.helixRibbonUniforms.uColorB.value.set('#fff5d4').lerp(new THREE.Color('#e8faff'), mix);
    this.helixParticleUniforms.uColorA.value.set('#ffe28a').lerp(new THREE.Color('#7ceeff'), mix);
    this.helixParticleUniforms.uColorB.value.set('#fff8e0').lerp(new THREE.Color('#f0fbff'), mix);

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
   * 每帧更新巨型圣诞树成长绽放、双层星环、双螺旋流光星带、彩灯呼吸与悬浮照片引力丝
   * @param {Array<{ pos: THREE.Vector3, weight: number }>} photoAnchors
   */
  update(elapsed, dt, openness, photoAnchors = []) {
    this.magicPulse *= Math.exp(-2.35 * dt);
    if (this.magicPulse < 0.004) this.magicPulse = 0;
    const pulseBoost = this.magicPulse;

    // 1. 巨型圣诞树成长绽放曲线：合拢 0.54× 严丝合缝藏于礼盒，张开华丽放大至 2.08× 成为 C 位主角
    const bloomEase = THREE.MathUtils.smoothstep(openness, 0.0, 1.0);
    const dioramaScale = THREE.MathUtils.lerp(0.54, 2.08, bloomEase);
    this.currentScale = dioramaScale;
    this.group.scale.setScalar(dioramaScale);
    this.group.position.y =
      THREE.MathUtils.lerp(0.0, -0.22, bloomEase) + Math.sin(elapsed * 1.45) * 0.032 * bloomEase;

    // 树冠、双层底座星环与螺旋流光星带优雅相向旋转
    this.treeGroup.rotation.y += (0.18 + bloomEase * 0.16 + pulseBoost * 0.28) * dt;
    this.starRingGroup.rotation.y -= (0.32 + bloomEase * 0.28 + pulseBoost * 0.42) * dt;
    this.innerStarRingGroup.rotation.y += (0.24 + bloomEase * 0.24 + pulseBoost * 0.36) * dt;
    this.helixGroup.rotation.y -= (0.28 + bloomEase * 0.26 + pulseBoost * 0.4) * dt;

    // 2. 双螺旋金色流光星带随树成长同步舒展环绕（合拢时彻底隐藏，零漏光）
    const helixVis = THREE.MathUtils.smoothstep(openness, 0.08, 0.45);
    this.helixGroup.visible = helixVis > 0.004;
    if (this.helixGroup.visible) {
      this.helixRibbonUniforms.uTime.value = elapsed;
      this.helixRibbonUniforms.uOpacity.value = helixVis * (0.52 + pulseBoost * 0.18);
      this.helixParticleUniforms.uTime.value = elapsed;
      this.helixParticleUniforms.uOpacity.value = helixVis * (0.85 + pulseBoost * 0.22);
    }

    // 3. 树顶伯利恒立体金星自转与十字星芒呼吸（合拢时淡隐避免微缝漏光）
    this.starMesh.rotation.y += (0.82 + bloomEase * 0.58 + pulseBoost * 1.0) * dt;
    const starBreath = 1 + Math.sin(elapsed * 3.2) * 0.06;
    const starPulse = 1 + Math.sin(elapsed * 3.2) * 0.08 + pulseBoost * 0.20;
    const openVis = THREE.MathUtils.smoothstep(openness, 0.01, 0.14);
    this.starMat.emissiveIntensity = (0.65 + bloomEase * 0.82) * starBreath + pulseBoost * 0.78;
    this.starburstSprite.scale.setScalar((0.18 + bloomEase * 0.28) * starPulse);
    this.starburstMat.opacity = Math.min(0.28, openVis * (0.06 + bloomEase * 0.18 + pulseBoost * 0.06));
    this.starburstMat.rotation = elapsed * 0.22;

    this.coreGlowMat.opacity = Math.min(0.04, openVis * (0.01 + bloomEase * 0.025 + pulseBoost * 0.01));
    this.coreGlowSprite.scale.set(0.65 + bloomEase * 0.24, 0.78 + bloomEase * 0.28, 1);

    // 核心暖金灯光克制照明，保留深翠冷杉与积雪裙边的锐利层次
    this.coreLight.intensity =
      (0.06 + Math.pow(bloomEase, 0.85) * 0.72 + Math.sin(elapsed * 2.8) * 0.03 * bloomEase) + pulseBoost * 0.85;
    this.starLight.intensity = (0.04 + bloomEase * 0.34 * starBreath) + pulseBoost * 0.42;
    this.ringGemMat.emissiveIntensity = 0.28 + bloomEase * 0.72 + pulseBoost * 0.55;

    // 4. 64 颗珠宝小灯珠错峰呼吸闪烁（高亮峰值略高于 1.12 阈值，在深绿松枝上闪耀精致星点）
    for (const item of this.fairyMaterials) {
      const wave = 0.5 + 0.5 * Math.sin(elapsed * item.speed + item.phase);
      const baseGlow = (0.34 + bloomEase * 1.15) * (0.55 + 0.55 * wave * wave);
      item.mat.emissiveIntensity = baseGlow + pulseBoost * (0.65 + 0.35 * wave);
    }
    this.stardustUniforms.uTime.value = elapsed;
    this.stardustUniforms.uOpenness.value = openness;

    // 5. 更新从圣诞树树身牵引向悬浮照片卡的金色星尘引力丝（最多 10 条均匀分布，绝不杂乱）
    const filamentVis = THREE.MathUtils.smoothstep(openness, 0.20, 0.56);
    const totalAnchors = Array.isArray(photoAnchors) ? photoAnchors.length : 0;
    const activeCount = filamentVis > 0.005 ? Math.min(MAX_FILAMENTS, totalAnchors) : 0;

    for (let i = 0; i < this.filaments.length; i++) {
      const fil = this.filaments[i];
      if (i >= activeCount) {
        fil.line.visible = false;
        fil.lineMat.opacity = 0;
        for (const b of fil.beads) b.mesh.visible = false;
        continue;
      }

      const anchorIdx = totalAnchors <= MAX_FILAMENTS
        ? i
        : Math.floor((i * totalAnchors) / MAX_FILAMENTS);
      const anchor = photoAnchors[anchorIdx];
      const weight = anchor && typeof anchor.weight === 'number' ? anchor.weight : 0;
      const effVis = filamentVis * weight;

      if (!anchor || !anchor.pos || effVis <= 0.01) {
        fil.line.visible = false;
        fil.lineMat.opacity = 0;
        for (const b of fil.beads) b.mesh.visible = false;
        continue;
      }

      // 起点位于大圣诞树核心至树身对应高度，终点连至悬浮照片中心
      const end = fil.curve.v2.copy(anchor.pos);
      const treeAttachY = THREE.MathUtils.clamp(end.y * 0.58 + this.group.position.y, -0.95, 1.05);
      const horizLen = Math.hypot(end.x, end.z);
      const startR = 0.28 * dioramaScale;
      const startX = horizLen > 1e-4 ? (end.x / horizLen) * startR : startR;
      const startZ = horizLen > 1e-4 ? (end.z / horizLen) * startR : 0;
      const start = fil.curve.v0.set(startX, treeAttachY, startZ);

      this._tmpDir.subVectors(end, start);
      const segLen = this._tmpDir.length();
      if (segLen < 0.08) {
        fil.line.visible = false;
        for (const b of fil.beads) b.mesh.visible = false;
        continue;
      }
      this._tmpDir.divideScalar(segLen);

      if (Math.abs(this._tmpDir.y) < 0.9) {
        fil.tangent.set(0, 1, 0).cross(this._tmpDir).normalize();
      } else {
        fil.tangent.set(1, 0, 0).cross(this._tmpDir).normalize();
      }
      fil.bitangent.copy(this._tmpDir).cross(fil.tangent).normalize();

      const mid = fil.curve.v1.copy(start).lerp(end, 0.5);
      const bendAmp = Math.min(0.32, segLen * 0.16) * bloomEase;
      mid.addScaledVector(fil.tangent, Math.sin(elapsed * 1.25 + fil.phase) * bendAmp);
      mid.addScaledVector(fil.bitangent, Math.cos(elapsed * 1.05 + fil.phase) * bendAmp);

      const posAttr = fil.geom.attributes.position;
      for (let s = 0; s <= fil.segments; s++) {
        const pt = fil.curve.getPoint(s / fil.segments);
        posAttr.setXYZ(s, pt.x, pt.y, pt.z);
      }
      posAttr.needsUpdate = true;
      fil.line.visible = true;
      fil.lineMat.opacity = effVis * (0.11 + 0.16 * bloomEase);

      for (const b of fil.beads) {
        const t = ((elapsed * 0.46 + fil.phase * 0.19 + b.offset) % 1 + 1) % 1;
        const pt = fil.curve.getPoint(t);
        b.mesh.position.copy(pt);
        b.mesh.visible = true;
        const fade = Math.sin(t * Math.PI);
        b.mesh.scale.setScalar(0.55 + fade * 0.65);
        b.mat.opacity = effVis * fade * 0.85;
      }
    }
  }
}
