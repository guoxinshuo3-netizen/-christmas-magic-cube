import * as THREE from 'three';
import { createStarburstTexture, createSoftGlowTexture } from './christmas-textures.js?v=20261214-2';

const FIREWORK_SLOTS = 6;
const PARTICLES_PER_FIREWORK = 280;
const TOTAL_FIREWORK_PARTICLES = FIREWORK_SLOTS * PARTICLES_PER_FIREWORK;

const WAND_TRAIL_COUNT = 320;

const WARM_FIREWORK_PALETTE = [
  new THREE.Color('#ffe28a'), // 香槟暖金
  new THREE.Color('#ff3e6c'), // 圣诞红宝石
  new THREE.Color('#fff6e0'), // 星光香槟白
  new THREE.Color('#ff9d3b'), // 暖琥珀余烬
];

const ICE_FIREWORK_PALETTE = [
  new THREE.Color('#5ef2ff'), // 极光冰青
  new THREE.Color('#e6f7ff'), // 冰晶银白
  new THREE.Color('#b68cff'), // 极光紫罗兰
  new THREE.Color('#58f2c2'), // 翡翠极光绿
];

/**
 * 3D 圣诞星尘礼花对象池（支持最多 6 发并发绽放，单次 DrawCall，自动享受 UnrealBloomPass 辉光）
 * 每发礼花包含：
 * - 外层 3D 球形菊花星尘爆发（带物理重力与空气阻尼）
 * - 内层旋转螺旋星环花冠
 * - 真实瞬时 3D 动态点光源，照亮礼盒丝绒漆面与丝绸内壁
 */
export class ChristmasFireworkSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'christmas-fireworks';
    this.scene.add(this.group);

    this.themeMix = 0;
    this.nextSlot = 0;

    // 粒子属性数组（CPU 轻量物理步进 + GPU 锐利星芒着色）
    this.positions = new Float32Array(TOTAL_FIREWORK_PARTICLES * 3);
    this.velocities = new Float32Array(TOTAL_FIREWORK_PARTICLES * 3);
    this.colors = new Float32Array(TOTAL_FIREWORK_PARTICLES * 3);
    this.ages = new Float32Array(TOTAL_FIREWORK_PARTICLES);
    this.lifetimes = new Float32Array(TOTAL_FIREWORK_PARTICLES);
    this.sizes = new Float32Array(TOTAL_FIREWORK_PARTICLES);
    this.seeds = new Float32Array(TOTAL_FIREWORK_PARTICLES);
    this.drags = new Float32Array(TOTAL_FIREWORK_PARTICLES);
    this.gravities = new Float32Array(TOTAL_FIREWORK_PARTICLES);

    // 初始全部处于休眠状态
    for (let i = 0; i < TOTAL_FIREWORK_PARTICLES; i++) {
      this.ages[i] = 999;
      this.lifetimes[i] = 1;
      this.positions[i * 3 + 1] = -999;
    }

    this.slotActive = new Array(FIREWORK_SLOTS).fill(false);
    this.slotElapsed = new Float32Array(FIREWORK_SLOTS);
    this.slotMaxLife = new Float32Array(FIREWORK_SLOTS);

    this.geom = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.lifeAttr = new THREE.BufferAttribute(new Float32Array(TOTAL_FIREWORK_PARTICLES), 1);
    this.lifeAttr.setUsage(THREE.DynamicDrawUsage);
    this.sizeAttr = new THREE.BufferAttribute(this.sizes, 1);
    this.sizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.seedAttr = new THREE.BufferAttribute(this.seeds, 1);
    this.seedAttr.setUsage(THREE.DynamicDrawUsage);

    this.geom.setAttribute('position', this.posAttr);
    this.geom.setAttribute('aColor', this.colAttr);
    this.geom.setAttribute('aLifeRatio', this.lifeAttr);
    this.geom.setAttribute('aSize', this.sizeAttr);
    this.geom.setAttribute('aSeed', this.seedAttr);

    this.uniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aLifeRatio;
        attribute float aSize;
        attribute float aSeed;

        uniform float uTime;
        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vAlpha;
        varying float vTwinkle;

        void main() {
          if (aLifeRatio <= 0.0 || aLifeRatio >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vAlpha = 0.0;
            vColor = vec3(0.0);
            vTwinkle = 0.0;
            return;
          }

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          // 严格满足 edge0 < edge1 的包络衰减
          float fadeIn = smoothstep(0.0, 0.06, aLifeRatio);
          float fadeOut = 1.0 - smoothstep(0.42, 1.0, aLifeRatio);
          float sparkle = 0.55 + 0.45 * sin(uTime * (16.0 + aSeed * 18.0) + aSeed * 42.0);
          float tailSparkle = mix(1.0, sparkle, smoothstep(0.32, 0.85, aLifeRatio));

          vColor = aColor;
          vAlpha = fadeIn * fadeOut * tailSparkle;
          vTwinkle = sparkle;

          float grow = mix(0.65, 1.15, smoothstep(0.0, 0.14, aLifeRatio)) * (1.0 - 0.55 * smoothstep(0.45, 1.0, aLifeRatio));
          float depth = max(-mvPosition.z, 1.2);
          gl_PointSize = clamp((aSize * grow * uPixelRatio) * (6.2 / depth), 2.0, 56.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vTwinkle;

        void main() {
          if (vAlpha <= 0.004) discard;

          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          // 锐利高亮星芯 + 十字星芒 + 柔和光学散晕（严格满足 edge0 < edge1）
          float core = exp(-d * d * 34.0);
          float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.52;
          float rayH = exp(-abs(uv.y) * 28.0) * (1.0 - smoothstep(0.04, 0.48, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 28.0) * (1.0 - smoothstep(0.04, 0.48, abs(uv.y)));
          float star = (rayH + rayV) * (0.42 + 0.35 * vTwinkle);

          float energy = core * 1.45 + halo + star;
          // HDR 色彩微增让 UnrealBloomPass 绽放真实电影级烟花光学光晕
          vec3 hdrColor = vColor * (1.15 + 0.85 * core);
          gl_FragColor = vec4(hdrColor, clamp(energy * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.points = new THREE.Points(this.geom, mat);
    this.points.frustumCulled = false;
    this.group.add(this.points);

    // 2 盏共享的礼花瞬时动态照明点光源（真实打亮礼盒丝绒与金属面）
    this.flashLights = [];
    for (let i = 0; i < 2; i++) {
      const light = new THREE.PointLight(0xffd782, 0, 12, 1.5);
      this.group.add(light);
      this.flashLights.push({ light, life: 0, maxLife: 0.72, peakIntensity: 0 });
    }
    this.nextLightIdx = 0;

    // 瞬时爆炸光核 Sprite（2 个对象池）
    const starTex = createStarburstTexture();
    this.burstSprites = [];
    for (let i = 0; i < 3; i++) {
      const sMat = new THREE.SpriteMaterial({
        map: starTex,
        color: 0xfff0c8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(sMat);
      sprite.visible = false;
      this.group.add(sprite);
      this.burstSprites.push({ sprite, mat: sMat, life: 0, maxLife: 0.55, baseScale: 2.2 });
    }
    this.nextSpriteIdx = 0;

    this._tmpColor = new THREE.Color();
    this._axisA = new THREE.Vector3();
    this._axisB = new THREE.Vector3();
    this._tiltNormal = new THREE.Vector3();
  }

  setPixelRatio(dpr) {
    this.uniforms.uPixelRatio.value = dpr;
  }

  setThemeMix(mix) {
    this.themeMix = mix;
  }

  _pickThemeColor(idx, outColor) {
    const warm = WARM_FIREWORK_PALETTE[idx % WARM_FIREWORK_PALETTE.length];
    const ice = ICE_FIREWORK_PALETTE[idx % ICE_FIREWORK_PALETTE.length];
    outColor.copy(warm).lerp(ice, this.themeMix);
    return outColor;
  }

  /**
   * 在指定 3D 坐标绽放一朵双层（球形 + 旋转螺旋环）圣诞星尘礼花
   */
  trigger(origin = null, intensity = 1.0) {
    const slot = this.nextSlot;
    this.nextSlot = (this.nextSlot + 1) % FIREWORK_SLOTS;

    // 默认在礼盒四周与树冠上方的绝佳构图区域随机绽放
    let ox;
    let oy;
    let oz;
    if (origin) {
      ox = origin.x;
      oy = origin.y;
      oz = origin.z;
    } else {
      const angle = Math.random() * Math.PI * 2;
      const rad = 1.15 + Math.random() * 1.15;
      ox = Math.cos(angle) * rad;
      oy = 0.75 + Math.random() * 1.35;
      oz = Math.sin(angle) * rad * 0.65;
    }

    const startIdx = slot * PARTICLES_PER_FIREWORK;
    const sphereCount = Math.floor(PARTICLES_PER_FIREWORK * 0.66); // 184 颗球形主爆
    const spiralCount = PARTICLES_PER_FIREWORK - sphereCount;      // 96 颗倾斜螺旋花冠

    // 为螺旋花冠生成随机倾斜正交基
    this._tiltNormal.set(
      (Math.random() - 0.5) * 1.2,
      1.0,
      (Math.random() - 0.5) * 1.2
    ).normalize();
    if (Math.abs(this._tiltNormal.x) < 0.8) {
      this._axisA.set(1, 0, 0).cross(this._tiltNormal).normalize();
    } else {
      this._axisA.set(0, 0, 1).cross(this._tiltNormal).normalize();
    }
    this._axisB.crossVectors(this._tiltNormal, this._axisA).normalize();

    const basePaletteOffset = Math.floor(Math.random() * 4);
    let maxLife = 0;

    for (let j = 0; j < PARTICLES_PER_FIREWORK; j++) {
      const idx = startIdx + j;
      const i3 = idx * 3;

      this.positions[i3] = ox;
      this.positions[i3 + 1] = oy;
      this.positions[i3 + 2] = oz;

      let vx;
      let vy;
      let vz;
      let life;
      let size;
      let drag;
      let gravity;

      if (j < sphereCount) {
        // 球形双壳层菊花绽放
        const u = Math.random();
        const v = Math.random();
        const theta = u * Math.PI * 2;
        const phi = Math.acos(2 * v - 1);
        const sinPhi = Math.sin(phi);
        const shellMul = j % 3 === 0 ? 0.62 : 1.0;
        const speed = (2.15 + Math.random() * 2.25) * shellMul * intensity;

        vx = sinPhi * Math.cos(theta) * speed;
        vy = Math.cos(phi) * speed + 0.42 * intensity;
        vz = sinPhi * Math.sin(theta) * speed;

        life = 1.25 + Math.random() * 0.78;
        size = (11.5 + Math.random() * 14.5) * (0.85 + 0.25 * intensity);
        drag = 1.65 + Math.random() * 0.55;
        gravity = 1.38 + Math.random() * 0.35;
      } else {
        // 内外旋转螺旋星环（带一丝螺旋升腾）
        const k = (j - sphereCount) / Math.max(spiralCount, 1);
        const angle = k * Math.PI * 2 * 2.0; // 两圈螺旋
        const ringSpeed = (1.55 + 1.45 * Math.sin(k * Math.PI) + Math.random() * 0.4) * intensity;
        const lift = (Math.cos(k * Math.PI * 4) * 0.35 + 0.35) * intensity;

        const ca = Math.cos(angle);
        const sa = Math.sin(angle);
        vx = (this._axisA.x * ca + this._axisB.x * sa) * ringSpeed + this._tiltNormal.x * lift;
        vy = (this._axisA.y * ca + this._axisB.y * sa) * ringSpeed + this._tiltNormal.y * lift;
        vz = (this._axisA.z * ca + this._axisB.z * sa) * ringSpeed + this._tiltNormal.z * lift;

        life = 1.4 + Math.random() * 0.65;
        size = (13.0 + Math.random() * 12.0) * (0.9 + 0.2 * intensity);
        drag = 1.45 + Math.random() * 0.4;
        gravity = 0.95 + Math.random() * 0.28;
      }

      this.velocities[i3] = vx;
      this.velocities[i3 + 1] = vy;
      this.velocities[i3 + 2] = vz;

      const colorSlot = j < sphereCount ? basePaletteOffset + (j % 4) : basePaletteOffset;
      this._pickThemeColor(colorSlot, this._tmpColor);
      // 微弱随机明暗层次
      const bright = 0.88 + Math.random() * 0.42;
      this.colors[i3] = this._tmpColor.r * bright;
      this.colors[i3 + 1] = this._tmpColor.g * bright;
      this.colors[i3 + 2] = this._tmpColor.b * bright;

      this.ages[idx] = 0;
      this.lifetimes[idx] = life;
      this.sizes[idx] = size;
      this.seeds[idx] = Math.random();
      this.drags[idx] = drag;
      this.gravities[idx] = gravity;
      this.lifeAttr.array[idx] = 0.001;

      if (life > maxLife) maxLife = life;
    }

    this.slotActive[slot] = true;
    this.slotElapsed[slot] = 0;
    this.slotMaxLife[slot] = maxLife;

    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.lifeAttr.needsUpdate = true;
    this.sizeAttr.needsUpdate = true;
    this.seedAttr.needsUpdate = true;

    // 激发礼花瞬时 3D 动态点光源
    const fl = this.flashLights[this.nextLightIdx];
    this.nextLightIdx = (this.nextLightIdx + 1) % this.flashLights.length;
    this._pickThemeColor(basePaletteOffset, this._tmpColor);
    fl.light.color.copy(this._tmpColor);
    fl.light.position.set(ox, oy, oz);
    fl.peakIntensity = 6.5 * intensity;
    fl.light.intensity = fl.peakIntensity;
    fl.life = 0.0001;
    fl.maxLife = 0.68;

    // 激发绽放中心十字光学星芒闪光
    const bs = this.burstSprites[this.nextSpriteIdx];
    this.nextSpriteIdx = (this.nextSpriteIdx + 1) % this.burstSprites.length;
    bs.sprite.position.set(ox, oy, oz);
    bs.mat.color.copy(this._tmpColor).lerp(new THREE.Color('#ffffff'), 0.45);
    bs.baseScale = 1.95 * intensity;
    bs.sprite.scale.setScalar(0.35);
    bs.sprite.visible = true;
    bs.life = 0.0001;
    bs.maxLife = 0.52;
  }

  update(elapsed, dt) {
    this.uniforms.uTime.value = elapsed;

    let anyUpdated = false;
    for (let s = 0; s < FIREWORK_SLOTS; s++) {
      if (!this.slotActive[s]) continue;

      this.slotElapsed[s] += dt;
      const startIdx = s * PARTICLES_PER_FIREWORK;
      let stillAlive = false;

      for (let j = 0; j < PARTICLES_PER_FIREWORK; j++) {
        const idx = startIdx + j;
        const age = this.ages[idx] + dt;
        this.ages[idx] = age;
        const life = this.lifetimes[idx];

        if (age >= life) {
          this.lifeAttr.array[idx] = 0;
          continue;
        }

        stillAlive = true;
        const i3 = idx * 3;
        const damp = Math.exp(-this.drags[idx] * dt);
        this.velocities[i3] *= damp;
        this.velocities[i3 + 1] = this.velocities[i3 + 1] * damp - this.gravities[idx] * dt;
        this.velocities[i3 + 2] *= damp;

        this.positions[i3] += this.velocities[i3] * dt;
        this.positions[i3 + 1] += this.velocities[i3 + 1] * dt;
        this.positions[i3 + 2] += this.velocities[i3 + 2] * dt;

        this.lifeAttr.array[idx] = age / life;
      }

      if (!stillAlive || this.slotElapsed[s] > this.slotMaxLife[s] + 0.1) {
        this.slotActive[s] = false;
      }
      anyUpdated = true;
    }

    if (anyUpdated) {
      this.posAttr.needsUpdate = true;
      this.lifeAttr.needsUpdate = true;
    }

    // 更新礼花动态点光源衰减
    for (const fl of this.flashLights) {
      if (fl.life <= 0) continue;
      fl.life += dt;
      if (fl.life >= fl.maxLife) {
        fl.life = 0;
        fl.light.intensity = 0;
      } else {
        const t = fl.life / fl.maxLife;
        const env = Math.pow(1 - t, 2.2);
        fl.light.intensity = fl.peakIntensity * env;
      }
    }

    // 更新绽放星芒闪光 Sprite
    for (const bs of this.burstSprites) {
      if (bs.life <= 0) continue;
      bs.life += dt;
      if (bs.life >= bs.maxLife) {
        bs.life = 0;
        bs.mat.opacity = 0;
        bs.sprite.visible = false;
      } else {
        const t = bs.life / bs.maxLife;
        const scale = bs.baseScale * (0.28 + 0.92 * Math.sin(t * Math.PI * 0.65));
        bs.sprite.scale.setScalar(scale);
        bs.mat.opacity = Math.pow(1 - t, 1.8) * 0.92;
        bs.mat.rotation = elapsed * 0.8 + t * 1.4;
      }
    }
  }

  dispose() {
    this.geom.dispose();
    this.points.material.dispose();
    for (const bs of this.burstSprites) {
      bs.mat.map?.dispose();
      bs.mat.dispose();
    }
  }
}

/**
 * 3D 食指魔法棒光标 + 丝滑连续星尘尾迹粒子系统
 * - 将食指归一化坐标精准反投影到礼盒前方的 3D 互动平面
 * - 带有真实点光源照亮礼盒表面 + 局部 3D 风场向量输出给飘雪系统
 */
export class MagicWandSystem {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'christmas-magic-wand';
    this.scene.add(this.group);

    this.active = false;
    this.strength = 0;
    this.themeMix = 0;
    this.hasPrevPos = false;

    this.targetPos = new THREE.Vector3(0, 0, 1.6);
    this.currentPos = new THREE.Vector3(0, 0, 1.6);
    this.prevPos = new THREE.Vector3(0, 0, 1.6);
    this.velocity = new THREE.Vector3();

    this._raycaster = new THREE.Raycaster();
    this._ndc = new THREE.Vector2();
    this._plane = new THREE.Plane();
    this._camDir = new THREE.Vector3();
    this._planeAnchor = new THREE.Vector3();
    this._hitPoint = new THREE.Vector3();
    this._tmpColor = new THREE.Color();

    this._buildCursor();
    this._buildTrail();
  }

  _buildCursor() {
    this.cursorGroup = new THREE.Group();
    this.cursorGroup.visible = false;
    this.group.add(this.cursorGroup);

    // 棱晶星核
    this.coreMat = new THREE.MeshStandardMaterial({
      color: 0xfff4cf,
      emissive: 0xffd270,
      emissiveIntensity: 3.2,
      metalness: 0.7,
      roughness: 0.15,
      flatShading: true,
    });
    this.coreMesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.068, 0), this.coreMat);
    this.cursorGroup.add(this.coreMesh);

    // 双层反向旋转细金星环
    this.ringMat = new THREE.MeshBasicMaterial({
      color: 0xffe092,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.ringA = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.008, 8, 36), this.ringMat);
    this.ringB = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.0055, 8, 40), this.ringMat);
    this.ringB.rotation.x = Math.PI / 3;
    this.cursorGroup.add(this.ringA, this.ringB);

    // 十字星芒 + 柔雾光晕 Sprite
    const starTex = createStarburstTexture();
    this.starMat = new THREE.SpriteMaterial({
      map: starTex,
      color: 0xffe8a8,
      transparent: true,
      opacity: 0.92,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.starSprite = new THREE.Sprite(this.starMat);
    this.starSprite.scale.setScalar(0.68);
    this.cursorGroup.add(this.starSprite);

    const glowTex = createSoftGlowTexture();
    this.glowMat = new THREE.SpriteMaterial({
      map: glowTex,
      color: 0xffcf78,
      transparent: true,
      opacity: 0.45,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.glowSprite = new THREE.Sprite(this.glowMat);
    this.glowSprite.scale.setScalar(1.05);
    this.cursorGroup.add(this.glowSprite);

    // 跟随指尖的暖金 / 极光点光源（照亮礼盒丝绒与浮雕）
    this.wandLight = new THREE.PointLight(0xffd278, 0, 5.5, 1.6);
    this.cursorGroup.add(this.wandLight);
  }

  _buildTrail() {
    this.trailPositions = new Float32Array(WAND_TRAIL_COUNT * 3);
    this.trailVelocities = new Float32Array(WAND_TRAIL_COUNT * 3);
    this.trailColors = new Float32Array(WAND_TRAIL_COUNT * 3);
    this.trailAges = new Float32Array(WAND_TRAIL_COUNT);
    this.trailLifetimes = new Float32Array(WAND_TRAIL_COUNT);
    this.trailSizes = new Float32Array(WAND_TRAIL_COUNT);
    this.trailSeeds = new Float32Array(WAND_TRAIL_COUNT);
    this.trailHead = 0;

    for (let i = 0; i < WAND_TRAIL_COUNT; i++) {
      this.trailAges[i] = 999;
      this.trailLifetimes[i] = 1;
      this.trailPositions[i * 3 + 1] = -999;
    }

    this.trailGeom = new THREE.BufferGeometry();
    this.trailPosAttr = new THREE.BufferAttribute(this.trailPositions, 3);
    this.trailPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.trailColAttr = new THREE.BufferAttribute(this.trailColors, 3);
    this.trailColAttr.setUsage(THREE.DynamicDrawUsage);
    this.trailLifeAttr = new THREE.BufferAttribute(new Float32Array(WAND_TRAIL_COUNT), 1);
    this.trailLifeAttr.setUsage(THREE.DynamicDrawUsage);
    this.trailSizeAttr = new THREE.BufferAttribute(this.trailSizes, 1);
    this.trailSizeAttr.setUsage(THREE.DynamicDrawUsage);
    this.trailSeedAttr = new THREE.BufferAttribute(this.trailSeeds, 1);
    this.trailSeedAttr.setUsage(THREE.DynamicDrawUsage);

    this.trailGeom.setAttribute('position', this.trailPosAttr);
    this.trailGeom.setAttribute('aColor', this.trailColAttr);
    this.trailGeom.setAttribute('aLifeRatio', this.trailLifeAttr);
    this.trailGeom.setAttribute('aSize', this.trailSizeAttr);
    this.trailGeom.setAttribute('aSeed', this.trailSeedAttr);

    this.trailUniforms = {
      uTime: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    };

    const trailMat = new THREE.ShaderMaterial({
      uniforms: this.trailUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aLifeRatio;
        attribute float aSize;
        attribute float aSeed;

        uniform float uTime;
        uniform float uPixelRatio;

        varying vec3 vColor;
        varying float vAlpha;
        varying float vTwinkle;

        void main() {
          if (aLifeRatio <= 0.0 || aLifeRatio >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
            gl_PointSize = 0.0;
            vAlpha = 0.0;
            vColor = vec3(0.0);
            vTwinkle = 0.0;
            return;
          }

          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          // 严格保证 edge0 < edge1
          float fadeIn = smoothstep(0.0, 0.08, aLifeRatio);
          float fadeOut = 1.0 - smoothstep(0.28, 1.0, aLifeRatio);
          float twinkle = 0.52 + 0.48 * sin(uTime * (12.0 + aSeed * 14.0) + aSeed * 31.0);

          vColor = aColor;
          vAlpha = fadeIn * fadeOut * (0.55 + 0.45 * twinkle);
          vTwinkle = twinkle;

          float shrink = 1.0 - 0.62 * smoothstep(0.25, 1.0, aLifeRatio);
          float depth = max(-mvPosition.z, 1.0);
          gl_PointSize = clamp((aSize * shrink * uPixelRatio) * (5.4 / depth), 2.0, 44.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        varying float vTwinkle;

        void main() {
          if (vAlpha <= 0.004) discard;

          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          // 严格满足 edge0 < edge1
          float core = exp(-d * d * 30.0);
          float halo = (1.0 - smoothstep(0.0, 0.5, d)) * 0.46;
          float rayH = exp(-abs(uv.y) * 24.0) * (1.0 - smoothstep(0.05, 0.48, abs(uv.x)));
          float rayV = exp(-abs(uv.x) * 24.0) * (1.0 - smoothstep(0.05, 0.48, abs(uv.y)));
          float star = (rayH + rayV) * 0.46 * vTwinkle;

          float energy = core * 1.25 + halo + star;
          vec3 col = vColor * (1.1 + 0.65 * core);
          gl_FragColor = vec4(col, clamp(energy * vAlpha, 0.0, 1.0));
        }
      `,
    });

    this.trailPoints = new THREE.Points(this.trailGeom, trailMat);
    this.trailPoints.frustumCulled = false;
    this.group.add(this.trailPoints);
  }

  setPixelRatio(dpr) {
    this.trailUniforms.uPixelRatio.value = dpr;
  }

  setThemeMix(mix) {
    this.themeMix = mix;
    const warmCore = new THREE.Color('#ffd270');
    const iceCore = new THREE.Color('#70ecff');
    const warmStar = new THREE.Color('#ffe8a8');
    const iceStar = new THREE.Color('#c8f6ff');

    this.coreMat.emissive.copy(warmCore).lerp(iceCore, mix);
    this.ringMat.color.copy(warmStar).lerp(iceStar, mix);
    this.starMat.color.copy(warmStar).lerp(iceStar, mix);
    this.glowMat.color.copy(warmCore).lerp(iceCore, mix);
    this.wandLight.color.copy(warmCore).lerp(iceCore, mix);
  }

  /**
   * 接收归一化屏幕食指坐标 (0..1) 并反投影至礼盒前方的 3D 互动平面
   */
  setTarget(normPos, active, camera) {
    this.active = Boolean(active && normPos);
    if (!this.active || !camera) {
      return;
    }

    this._ndc.set(normPos.x * 2 - 1, -(normPos.y * 2 - 1));
    this._raycaster.setFromCamera(this._ndc, camera);

    // 互动平面位于礼盒前方 1.38 单位、面向相机，确保星芒光标永不穿模进入礼盒中心
    camera.getWorldDirection(this._camDir);
    this._planeAnchor.copy(this._camDir).multiplyScalar(-1.38);
    this._plane.setFromNormalAndCoplanarPoint(this._camDir, this._planeAnchor);

    if (this._raycaster.ray.intersectPlane(this._plane, this._hitPoint)) {
      // 安全边界限制，避免极端角落飞出视野过远
      const len = this._hitPoint.length();
      if (len > 4.2) {
        this._hitPoint.multiplyScalar(4.2 / len);
      }
      this.targetPos.copy(this._hitPoint);
      if (!this.hasPrevPos) {
        this.currentPos.copy(this._hitPoint);
        this.prevPos.copy(this._hitPoint);
        this.hasPrevPos = true;
      }
    }
  }

  _emitParticle(x, y, z, vx, vy, vz) {
    const idx = this.trailHead;
    this.trailHead = (this.trailHead + 1) % WAND_TRAIL_COUNT;
    const i3 = idx * 3;

    const jitter = 0.045;
    this.trailPositions[i3] = x + (Math.random() - 0.5) * jitter;
    this.trailPositions[i3 + 1] = y + (Math.random() - 0.5) * jitter;
    this.trailPositions[i3 + 2] = z + (Math.random() - 0.5) * jitter;

    this.trailVelocities[i3] = vx * 0.22 + (Math.random() - 0.5) * 0.42;
    this.trailVelocities[i3 + 1] = vy * 0.22 + 0.14 + (Math.random() - 0.5) * 0.34;
    this.trailVelocities[i3 + 2] = vz * 0.22 + (Math.random() - 0.5) * 0.42;

    const warmA = WARM_FIREWORK_PALETTE[idx % 3];
    const iceA = ICE_FIREWORK_PALETTE[idx % 3];
    this._tmpColor.copy(warmA).lerp(iceA, this.themeMix);
    const bright = 0.92 + Math.random() * 0.38;
    this.trailColors[i3] = this._tmpColor.r * bright;
    this.trailColors[i3 + 1] = this._tmpColor.g * bright;
    this.trailColors[i3 + 2] = this._tmpColor.b * bright;

    this.trailAges[idx] = 0;
    this.trailLifetimes[idx] = 0.85 + Math.random() * 0.65;
    this.trailSizes[idx] = 7.5 + Math.random() * 11.5;
    this.trailSeeds[idx] = Math.random();
    this.trailLifeAttr.array[idx] = 0.001;
  }

  update(elapsed, dt) {
    this.trailUniforms.uTime.value = elapsed;

    // 强度平滑淡入淡出
    const targetStrength = this.active ? 1 : 0;
    const k = 1 - Math.exp(-11.0 * dt);
    this.strength += (targetStrength - this.strength) * k;
    if (this.strength < 0.004 && !this.active) {
      this.strength = 0;
      this.hasPrevPos = false;
    }

    // 位置顺滑追踪 + 计算实时 3D 速度向量（用于风场与连贯星尘带）
    this.prevPos.copy(this.currentPos);
    if (this.active) {
      const posK = 1 - Math.exp(-18.0 * dt);
      this.currentPos.lerp(this.targetPos, posK);
      this.velocity.copy(this.currentPos).sub(this.prevPos).divideScalar(Math.max(dt, 0.005));
    } else {
      this.velocity.multiplyScalar(Math.exp(-8.0 * dt));
    }

    // 更新 3D 星芒魔法光标
    if (this.strength > 0.01) {
      this.cursorGroup.visible = true;
      this.cursorGroup.position.copy(this.currentPos);

      const pulse = 1 + Math.sin(elapsed * 7.2) * 0.12;
      const sc = (0.3 + 0.7 * this.strength) * pulse;
      this.cursorGroup.scale.setScalar(sc);

      this.coreMesh.rotation.y = elapsed * 2.6;
      this.coreMesh.rotation.x = elapsed * 1.9;
      this.ringA.rotation.z = elapsed * 2.2;
      this.ringA.rotation.x = Math.sin(elapsed * 1.6) * 0.6;
      this.ringB.rotation.y = -elapsed * 2.8;
      this.ringB.rotation.z = Math.cos(elapsed * 1.4) * 0.5;
      this.starMat.rotation = elapsed * 0.9;
      this.starMat.opacity = 0.92 * this.strength;
      this.glowMat.opacity = 0.48 * this.strength;
      this.ringMat.opacity = 0.85 * this.strength;
      this.wandLight.intensity = 3.2 * this.strength * pulse;

      // 沿上一帧到当前帧的路径插值发射连续星尘粒子（挥动越快发射越丰盈）
      const movedDist = this.currentPos.distanceTo(this.prevPos);
      const emitCount = Math.min(10, Math.max(2, Math.floor(2 + movedDist * 26)));
      for (let e = 0; e < emitCount; e++) {
        const t = (e + Math.random()) / emitCount;
        const ex = THREE.MathUtils.lerp(this.prevPos.x, this.currentPos.x, t);
        const ey = THREE.MathUtils.lerp(this.prevPos.y, this.currentPos.y, t);
        const ez = THREE.MathUtils.lerp(this.prevPos.z, this.currentPos.z, t);
        this._emitParticle(ex, ey, ez, this.velocity.x, this.velocity.y, this.velocity.z);
      }
      this.trailColAttr.needsUpdate = true;
      this.trailSizeAttr.needsUpdate = true;
      this.trailSeedAttr.needsUpdate = true;
    } else {
      this.cursorGroup.visible = false;
      this.wandLight.intensity = 0;
    }

    // 步进更新所有存活星尘尾迹粒子
    let anyAlive = false;
    const damp = Math.exp(-1.9 * dt);
    for (let i = 0; i < WAND_TRAIL_COUNT; i++) {
      const life = this.trailLifetimes[i];
      const age = this.trailAges[i];
      if (age >= life) {
        if (this.trailLifeAttr.array[i] !== 0) {
          this.trailLifeAttr.array[i] = 0;
          anyAlive = true;
        }
        continue;
      }

      const nextAge = age + dt;
      this.trailAges[i] = nextAge;
      if (nextAge >= life) {
        this.trailLifeAttr.array[i] = 0;
        anyAlive = true;
        continue;
      }

      anyAlive = true;
      const i3 = i * 3;
      this.trailVelocities[i3] *= damp;
      this.trailVelocities[i3 + 1] = this.trailVelocities[i3 + 1] * damp - 0.16 * dt;
      this.trailVelocities[i3 + 2] *= damp;

      // 柔和空气涡流微飘
      const swirl = Math.sin(elapsed * 3.0 + this.trailSeeds[i] * 12.0) * 0.14 * dt;
      this.trailPositions[i3] += this.trailVelocities[i3] * dt + swirl;
      this.trailPositions[i3 + 1] += this.trailVelocities[i3 + 1] * dt;
      this.trailPositions[i3 + 2] += this.trailVelocities[i3 + 2] * dt;

      this.trailLifeAttr.array[i] = nextAge / life;
    }

    if (anyAlive || this.strength > 0.01) {
      this.trailPosAttr.needsUpdate = true;
      this.trailLifeAttr.needsUpdate = true;
    }
  }

  getWorldPosition() {
    return this.currentPos;
  }

  getStrength() {
    return this.strength;
  }

  dispose() {
    this.coreMesh.geometry.dispose();
    this.coreMat.dispose();
    this.ringA.geometry.dispose();
    this.ringB.geometry.dispose();
    this.ringMat.dispose();
    this.starMat.map?.dispose();
    this.starMat.dispose();
    this.glowMat.map?.dispose();
    this.glowMat.dispose();
    this.trailGeom.dispose();
    this.trailPoints.material.dispose();
  }
}
