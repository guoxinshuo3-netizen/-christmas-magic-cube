import * as THREE from 'three';
import { createFrostHaloTexture } from './christmas-textures.js?v=20261214-4';

/**
 * 使用 PMREMGenerator 构建定制圣诞影棚 PBR 环境反射贴图：
 * 暖金色主柔光箱 + 红宝石氛围反射块 + 极光冷月光顶光条 + 柔和松绿微弱地反
 * 让丝绒漆面、香槟金缎带、镜面挂球与冰晶材质拥有电影级立体高光，彻底告别塑料感！
 */
export function createChristmasStudioEnv(renderer) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();

  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x050914);

  // 影棚穹顶柔光渐变背景球
  const roomMat = new THREE.MeshBasicMaterial({
    color: 0x0b1526,
    side: THREE.BackSide,
  });
  envScene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), roomMat));

  const addLightPanel = (colorHex, intensity, pos, lookAtPos, scale) => {
    const col = new THREE.Color(colorHex).multiplyScalar(intensity);
    const mat = new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
    mesh.position.set(...pos);
    mesh.scale.set(...scale);
    mesh.lookAt(...lookAtPos);
    envScene.add(mesh);
  };

  // 1. 右上前主暖金柔光箱（勾勒丝带、蝴蝶结与金箔高光）
  addLightPanel(0xffe1a8, 4.2, [8.5, 6.2, 7.8], [0, 0, 0], [9.0, 5.5, 1]);

  // 2. 顶部柔和香槟色长条顶灯（给顶面蝴蝶结与 45° 金属斜切边缘拉出丝滑高光条）
  addLightPanel(0xfff1d0, 3.4, [0.5, 11.0, 1.5], [0, 0, 0], [11.0, 3.2, 1]);

  // 3. 左后冷月光 / 极光冷青顶侧光（营造电影级冷暖互补轮廓光）
  addLightPanel(0x7be0ff, 3.0, [-9.5, 5.5, -7.2], [0, 0, 0], [9.5, 5.0, 1]);

  // 4. 左侧暖红宝石氛围灯箱（让丝绒暗部与香槟金金属折射出奢华红金层次）
  addLightPanel(0xe83b5c, 2.2, [-9.8, -0.8, 5.5], [0, 0, 0], [7.5, 5.5, 1]);

  // 5. 右后暖琥珀轮廓光条
  addLightPanel(0xffb45c, 2.8, [7.8, 2.2, -9.2], [0, 0, 0], [6.5, 7.0, 1]);

  // 6. 底部柔和暖金与深松青反射板（避免底面与斜切下沿死黑）
  addLightPanel(0x4b3520, 1.2, [0, -10.5, 0], [0, 0, 0], [14.0, 14.0, 1]);

  // 7. 点缀数枚微型高光星灯球，让镜面挂球反射出璀璨小星点
  const pinGeom = new THREE.SphereGeometry(0.45, 10, 10);
  const pins = [
    { pos: [4.5, 7.5, 5.2], color: 0xfff8e0, intensity: 6.0 },
    { pos: [-5.5, 6.8, 4.2], color: 0x99f0ff, intensity: 4.5 },
    { pos: [5.2, 4.0, -6.5], color: 0xffd088, intensity: 5.0 },
    { pos: [-4.8, 3.5, -6.8], color: 0xff7090, intensity: 3.5 },
  ];
  for (const p of pins) {
    const m = new THREE.Mesh(
      pinGeom,
      new THREE.MeshBasicMaterial({ color: new THREE.Color(p.color).multiplyScalar(p.intensity) })
    );
    m.position.set(...p.pos);
    envScene.add(m);
  }

  const renderTarget = pmrem.fromScene(envScene, 0.032);
  pmrem.dispose();

  // 清理临时影棚场景几何体与材质
  envScene.traverse((obj) => {
    if (obj.isMesh) {
      obj.geometry?.dispose();
      obj.material?.dispose();
    }
  });

  return renderTarget;
}

/**
 * 360° 沉浸式圣诞雪夜氛围系统：
 * 1) 自定义 GLSL 极光雪夜穹顶（双主题动态平滑过渡）
 * 2) 多景深 3D 六瓣晶莹雪花 + 柔和虚化光斑飘雪系统（随开合度轻柔盘旋）
 * 3) 底部悬浮霜雪魔法星阵光环 + 双层旋转金环
 * 4) 远景电影级浅景深暖色/极光虚化圣诞灯火（Holiday Bokeh）
 */
export class ChristmasAtmosphere {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'christmas-atmosphere';
    this.scene.add(this.group);

    this.themeMix = 0;
    this.gustStrength = 0;
    this.gustDir = 1;
    this.gustOffsetX = 0;
    this.auroraSurge = 0;
    this.floorPulseLife = 0;
    this.floorPulseDuration = 1.45;
    this.wandPos = new THREE.Vector3(0, 0, 1.5);
    this.wandStrength = 0;

    this._buildSkyDome();
    this._buildShootingStars();
    this._buildSnowfall();
    this._buildFrostFloorHalo();
    this._buildHolidayBokeh();
  }

  _buildSkyDome() {
    this.skyUniforms = {
      uTime: { value: 0 },
      uThemeMix: { value: 0 },
      uOpenness: { value: 0 },
      uAuroraSurge: { value: 0 },
    };
    const skyGeom = new THREE.SphereGeometry(48, 48, 32);
    const skyMat = new THREE.ShaderMaterial({
      uniforms: this.skyUniforms,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: /* glsl */ `
        varying vec3 vWorldDir;
        void main() {
          vec4 worldPos = modelMatrix * vec4(position, 1.0);
          vWorldDir = normalize(position);
          gl_Position = projectionMatrix * viewMatrix * worldPos;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uThemeMix;
        uniform float uOpenness;
        uniform float uAuroraSurge;

        varying vec3 vWorldDir;
        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        // 平滑价值噪声，用于生成丝滑流动极光帷幕
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float amp = 0.5;
          for (int i = 0; i < 4; i++) {
            v += amp * noise(p);
            p = p * 2.03 + vec2(17.1, 31.7);
            amp *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 dir = normalize(vWorldDir);
          float elev = dir.y; // -1..1

          // 红金暖夜基底夜空：深午夜松林黛绿 -> 幽蓝天顶
          vec3 warmGround = vec3(0.025, 0.014, 0.024);
          vec3 warmHorizon = vec3(0.055, 0.072, 0.115);
          vec3 warmZenith = vec3(0.015, 0.026, 0.062);

          // 极光冰雪基底夜空：深寒极夜青黑 -> 冰蓝天顶
          vec3 iceGround = vec3(0.012, 0.025, 0.045);
          vec3 iceHorizon = vec3(0.032, 0.095, 0.145);
          vec3 iceZenith = vec3(0.010, 0.030, 0.078);

          vec3 cGround = mix(warmGround, iceGround, uThemeMix);
          vec3 cHorizon = mix(warmHorizon, iceHorizon, uThemeMix);
          vec3 cZenith = mix(warmZenith, iceZenith, uThemeMix);

          vec3 sky = mix(cGround, cHorizon, smoothstep(-0.35, 0.04, elev));
          sky = mix(sky, cZenith, smoothstep(0.02, 0.68, elev));

          // 远方地平线暖金微光（暖夜灯火余晖 / 冰原月晕）
          float horizonBand = exp(-abs(elev + 0.03) * 7.5);
          vec3 warmGlow = vec3(0.24, 0.10, 0.06) * (0.48 + 0.25 * uOpenness);
          vec3 iceGlow = vec3(0.05, 0.18, 0.26) * (0.55 + 0.25 * uOpenness);
          sky += mix(warmGlow, iceGlow, uThemeMix) * horizonBand * 0.42;

          // 上半球流动极光丝带（多层柔和丝绸波浪帷幕）
          if (elev > -0.05) {
            float az = atan(dir.z, dir.x);
            vec2 aurUV = vec2(az * 1.45, elev * 3.2);

            float wave1 = sin(az * 2.0 + uTime * 0.16 + fbm(aurUV + vec2(uTime * 0.05, 0.0)) * 3.4);
            float wave2 = sin(az * 3.0 - uTime * 0.12 + fbm(aurUV * 1.4 - vec2(0.0, uTime * 0.06)) * 2.8);

            float d1 = (elev - 0.34 - wave1 * 0.12) * 6.5;
            float d2 = (elev - 0.50 - wave2 * 0.11) * 5.8;
            float curtain1 = exp(-(d1 * d1));
            float curtain2 = exp(-(d2 * d2));

            // 垂直丝缕纹理（严格保证 smoothstep edge0 < edge1）
            float rays = 0.55 + 0.45 * fbm(vec2(az * 9.5 + uTime * (0.08 + uAuroraSurge * 0.12), elev * 2.2 - uTime * 0.04));
            float mask = smoothstep(0.02, 0.24, elev) * (1.0 - smoothstep(0.55, 0.95, elev));

            // 红金暖夜：温润香槟金与微醺玫瑰星云极光
            vec3 warmAur1 = vec3(0.56, 0.34, 0.14);
            vec3 warmAur2 = vec3(0.38, 0.12, 0.22);

            // 极光冰雪：璀璨翡翠青绿 + 冰蓝紫北极光
            vec3 iceAur1 = vec3(0.08, 0.62, 0.52);
            vec3 iceAur2 = vec3(0.24, 0.34, 0.78);

            vec3 aurCol1 = mix(warmAur1, iceAur1, uThemeMix);
            vec3 aurCol2 = mix(warmAur2, iceAur2, uThemeMix);

            float surgeRipple = 1.0 + uAuroraSurge * (0.85 + 0.35 * sin(az * 5.0 - uTime * 4.5));
            float aurPower = mix(0.26, 0.58, uThemeMix) * (0.85 + 0.32 * uOpenness) * surgeRipple;
            sky += (aurCol1 * curtain1 + aurCol2 * curtain2 * 0.85) * rays * mask * aurPower;
          }

          // 精致高空闪烁微星点（程序化网格无锯齿星空，严格满足 smoothstep edge0 < edge1）
          if (elev > 0.04) {
            vec2 starUV = vec2(atan(dir.z, dir.x) * 34.0, asin(clamp(dir.y, -1.0, 1.0)) * 34.0);
            vec2 cell = floor(starUV);
            vec2 local = fract(starUV) - 0.5;
            float rnd = hash21(cell);
            if (rnd > 0.87) {
              vec2 jitter = vec2(hash21(cell + 13.7), hash21(cell + 29.3)) - 0.5;
              float d = length(local - jitter * 0.58);
              float star = 1.0 - smoothstep(0.008, 0.095, d);
              float twinkle = 0.55 + 0.45 * sin(uTime * (1.8 + rnd * 3.5) + rnd * 40.0);
              vec3 starTint = mix(vec3(1.0, 0.93, 0.80), vec3(0.84, 0.95, 1.0), hash21(cell + 7.1));
              sky += starTint * star * twinkle * smoothstep(0.04, 0.26, elev) * (0.72 + uAuroraSurge * 0.35);
            }
          }
          // 北欧冬夜远山雪林剪影与微弱暖色小镇灯火（位于地平线，营造深邃山谷空间感且不抢主体）
          if (elev < 0.15 && elev > -0.22) {
            float az = atan(dir.z, dir.x);
            float farRidge = 0.018 + 0.055 * fbm(vec2(az * 2.6 + 1.4, 1.2)) + 0.022 * sin(az * 4.0);
            float nearRidge = -0.024 + 0.044 * fbm(vec2(az * 4.2 + 5.7, 3.1));
            float pineTeeth = (sin(az * 135.0) * 0.5 + 0.5) * (0.45 + 0.55 * hash21(vec2(floor(az * 22.0), 4.0))) * 0.016;
            float treeLine = nearRidge + pineTeeth;

            float farMask = 1.0 - smoothstep(farRidge - 0.008, farRidge + 0.008, elev);
            float nearMask = 1.0 - smoothstep(treeLine - 0.005, treeLine + 0.005, elev);

            vec3 farMtnCol = mix(vec3(0.032, 0.024, 0.054), vec3(0.020, 0.052, 0.095), uThemeMix);
            vec3 nearMtnCol = mix(vec3(0.014, 0.012, 0.026), vec3(0.010, 0.026, 0.052), uThemeMix);
            // 远山雪脊微弱月光银边
            float ridgeRim = smoothstep(farRidge - 0.012, farRidge, elev) * (1.0 - smoothstep(farRidge, farRidge + 0.007, elev));
            vec3 rimCol = mix(vec3(0.20, 0.16, 0.15), vec3(0.14, 0.28, 0.36), uThemeMix);

            sky = mix(sky, farMtnCol, farMask * 0.72);
            sky += rimCol * ridgeRim * 0.28;
            sky = mix(sky, nearMtnCol, nearMask * 0.88);

            // 山谷远方极细腻的圣诞小镇暖光微点
            float townBand = smoothstep(-0.075, -0.045, elev) * (1.0 - smoothstep(-0.028, -0.005, elev));
            if (townBand > 0.01) {
              vec2 townUV = vec2(az * 42.0, elev * 95.0);
              vec2 tCell = floor(townUV);
              vec2 tLoc = fract(townUV) - 0.5;
              float trnd = hash21(tCell + 19.3);
              if (trnd > 0.86) {
                float td = length(tLoc);
                float lamp = 1.0 - smoothstep(0.04, 0.24, td);
                float flick = 0.72 + 0.28 * sin(uTime * (2.2 + trnd * 3.0) + trnd * 30.0);
                vec3 lampCol = mix(vec3(0.95, 0.68, 0.30), vec3(0.75, 0.88, 1.0), uThemeMix * 0.45);
                sky += lampCol * lamp * flick * townBand * nearMask * 0.55;
              }
            }
          }

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });

    this.skyDome = new THREE.Mesh(skyGeom, skyMat);
    this.group.add(this.skyDome);
  }

  /**
   * 周期性划过圣诞夜空的浪漫银金色流星（2 颗轻量化复用池，每 5.5~9.5 秒自然划落）
   */
  _buildShootingStars() {
    this.shootingStars = [];
    const meteorGeom = new THREE.PlaneGeometry(1.0, 0.11);

    for (let i = 0; i < 2; i++) {
      const uniforms = {
        uOpacity: { value: 0 },
        uColorHead: { value: new THREE.Color('#fff7de') },
        uColorTail: { value: new THREE.Color('#f7c66a') },
      };
      const mat = new THREE.ShaderMaterial({
        uniforms,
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
          uniform float uOpacity;
          uniform vec3 uColorHead;
          uniform vec3 uColorTail;
          varying vec2 vUv;

          void main() {
            if (uOpacity <= 0.003) discard;
            // vUv.x = 1.0 为流星亮头，0.0 为渐隐长尾
            float tail = pow(clamp(vUv.x, 0.0, 1.0), 2.4);
            float halfW = mix(0.06, 0.48, pow(vUv.x, 1.4));
            float coreY = 1.0 - smoothstep(0.0, halfW, abs(vUv.y - 0.5));
            float headGlow = exp(-((vUv.x - 0.94) * (vUv.x - 0.94) * 95.0 + (vUv.y - 0.5) * (vUv.y - 0.5) * 18.0));
            vec3 col = mix(uColorTail, uColorHead, smoothstep(0.55, 0.98, vUv.x));
            float alpha = clamp((tail * coreY * 0.85 + headGlow * 1.1) * uOpacity, 0.0, 1.0);
            if (alpha <= 0.004) discard;
            gl_FragColor = vec4(col * (1.0 + headGlow * 0.6), alpha);
          }
        `,
      });
      const mesh = new THREE.Mesh(meteorGeom, mat);
      mesh.visible = false;
      mesh.frustumCulled = false;
      this.group.add(mesh);

      this.shootingStars.push({
        mesh,
        uniforms,
        active: false,
        age: 0,
        duration: 1.1,
        cooldown: i === 0 ? 2.8 + Math.random() * 2.2 : 7.5 + Math.random() * 4.0,
        startPos: new THREE.Vector3(),
        endPos: new THREE.Vector3(),
        curPos: new THREE.Vector3(),
        dir: new THREE.Vector3(),
        tangent: new THREE.Vector3(),
        up: new THREE.Vector3(),
        basis: new THREE.Matrix4(),
        length: 5.5,
      });
    }
  }

  _spawnShootingStar(m) {
    const az = Math.random() * Math.PI * 2;
    const radius = 34 + Math.random() * 6;
    const startY = 10.5 + Math.random() * 12.5;
    m.startPos.set(Math.cos(az) * radius, startY, Math.sin(az) * radius);

    // 沿穹顶切线斜向下划过
    const sweepSign = Math.random() > 0.5 ? 1 : -1;
    const endAz = az + sweepSign * (0.42 + Math.random() * 0.34);
    const endY = startY - (5.5 + Math.random() * 5.0);
    m.endPos.set(Math.cos(endAz) * radius, endY, Math.sin(endAz) * radius);

    m.dir.subVectors(m.endPos, m.startPos).normalize();
    m.length = 4.6 + Math.random() * 3.4;
    m.duration = 0.88 + Math.random() * 0.48;
    m.age = 0;
    m.active = true;
    m.mesh.visible = true;
  }

  _updateShootingStars(dt) {
    if (!this.shootingStars) return;
    for (const m of this.shootingStars) {
      if (!m.active) {
        m.cooldown -= dt;
        if (m.cooldown <= 0) {
          this._spawnShootingStar(m);
        }
        continue;
      }

      m.age += dt;
      const t = m.age / m.duration;
      if (t >= 1) {
        m.active = false;
        m.mesh.visible = false;
        m.uniforms.uOpacity.value = 0;
        m.cooldown = 5.5 + Math.random() * 5.0;
        continue;
      }

      const easeT = t * (2 - t * 0.65) / 1.35;
      m.curPos.copy(m.startPos).lerp(m.endPos, Math.min(1, easeT));
      m.mesh.position.copy(m.curPos);

      // 让流星片面永远正面朝向原点舞台，X 轴严格沿飞行方向
      m.up.copy(m.curPos).negate().normalize();
      m.tangent.crossVectors(m.up, m.dir).normalize();
      if (m.tangent.lengthSq() < 1e-4) m.tangent.set(0, 1, 0);
      m.up.crossVectors(m.dir, m.tangent).normalize();
      m.basis.makeBasis(m.dir, m.tangent, m.up);
      m.mesh.quaternion.setFromRotationMatrix(m.basis);

      const fade = Math.sin(t * Math.PI);
      const streakScale = m.length * (0.45 + 0.72 * fade);
      m.mesh.scale.set(streakScale, 1.0, 1.0);
      m.uniforms.uOpacity.value = fade * 0.88;
    }
  }

  _buildSnowfall() {
    const isMobile =
      typeof window !== 'undefined' &&
      ((typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches) ||
        Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 768);
    const count = isMobile ? 920 : 1200;

    const basePos = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const speeds = new Float32Array(count);
    const phases = new Float32Array(count);
    const types = new Float32Array(count); // 0 = 繁复六瓣冰晶雪花, 1 = 轻盈六角星芒雪花, 2 = 景深柔焦雪斑
    const alphas = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const tier = Math.random();
      let radius;
      let ySpread = 17.5;

      if (tier < 0.34) {
        // 1. 远中景细密小雪花（漫天飞雪层次）
        radius = 4.5 + Math.random() * 14.5;
        types[i] = Math.random() < 0.55 ? 1.0 : 0.0;
        sizes[i] = 5.5 + Math.random() * 6.5;
        speeds[i] = 0.55 + Math.random() * 0.55;
        alphas[i] = 0.42 + Math.random() * 0.32;
      } else if (tier < 0.70) {
        // 2. 经典中号六瓣晶莹雪花（形态清晰、漫天舒展）
        radius = 2.8 + Math.random() * 11.2;
        types[i] = Math.random() < 0.72 ? 0.0 : 1.0;
        sizes[i] = 14.0 + Math.random() * 14.0;
        speeds[i] = 0.42 + Math.random() * 0.42;
        alphas[i] = 0.56 + Math.random() * 0.30;
      } else if (tier < 0.90) {
        // 3. 华丽大号六瓣冰晶雪花（缓缓旋转飘落，一眼可见大雪花细节）
        radius = 2.6 + Math.random() * 9.2;
        types[i] = 0.0;
        sizes[i] = 30.0 + Math.random() * 24.0;
        speeds[i] = 0.28 + Math.random() * 0.30;
        alphas[i] = 0.58 + Math.random() * 0.28;
      } else {
        // 4. 前景特写超大梦幻雪花 / 柔焦雪团（电影景深氛围，半透明不遮挡主体）
        radius = 3.2 + Math.random() * 7.8;
        types[i] = Math.random() < 0.52 ? 0.0 : 2.0;
        sizes[i] = types[i] > 1.5 ? 44.0 + Math.random() * 28.0 : 42.0 + Math.random() * 22.0;
        speeds[i] = 0.22 + Math.random() * 0.24;
        alphas[i] = types[i] > 1.5 ? 0.20 + Math.random() * 0.16 : 0.40 + Math.random() * 0.24;
      }

      const theta = Math.random() * Math.PI * 2;
      basePos[i * 3] = Math.cos(theta) * radius;
      basePos[i * 3 + 1] = (Math.random() - 0.5) * ySpread;
      basePos[i * 3 + 2] = Math.sin(theta) * radius;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(basePos, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geom.setAttribute('aType', new THREE.BufferAttribute(types, 1));
    geom.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

    this.snowUniforms = {
      uTime: { value: 0 },
      uSwirlAngle: { value: 0 },
      uOpenness: { value: 0 },
      uThemeMix: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
      uGustOffset: { value: 0 },
      uGustStrength: { value: 0 },
      uWandPos: { value: new THREE.Vector3(0, 0, 1.5) },
      uWandStrength: { value: 0 },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.snowUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aSpeed;
        attribute float aPhase;
        attribute float aType;
        attribute float aAlpha;

        uniform float uTime;
        uniform float uSwirlAngle;
        uniform float uOpenness;
        uniform float uPixelRatio;
        uniform float uGustOffset;
        uniform float uGustStrength;
        uniform vec3 uWandPos;
        uniform float uWandStrength;

        varying float vRot;
        varying float vType;
        varying float vAlpha;
        varying float vShimmer;

        void main() {
          vec3 p = position;

          // 自然飘落 + 垂直无缝循环（大雪花更轻缓，小雪花略轻快）
          float heightSpan = 17.5;
          float gustAbs = abs(uGustStrength);
          float fall = uTime * aSpeed * (0.92 + uOpenness * 0.36);
          p.y = mod(p.y - fall + heightSpan * 0.5, heightSpan) - heightSpan * 0.5;

          // 轻盈微风 S 形摇曳 + 挥手暴雪斜向旋流推力
          float swayScale = mix(0.38, 0.78, smoothstep(8.0, 50.0, aSize));
          p.x += sin(uTime * (0.48 + aSpeed * 0.38) + aPhase) * swayScale;
          p.z += cos(uTime * (0.42 + aSpeed * 0.32) + aPhase * 1.37) * swayScale;
          p.x += sin(p.y * 0.35 + uGustOffset * 0.45 + aPhase) * (0.75 * gustAbs);
          p.y += sin(uTime * 3.6 + aPhase) * (0.28 * gustAbs);

          // 手掌张开与暴雪旋风时，雪花随风优雅盘旋加速（严格满足 edge0 < edge1）
          float distXZ = length(p.xz);
          float swirlWeight = 1.0 - smoothstep(2.2, 18.0, distXZ);
          float rotY = uSwirlAngle * (0.32 + 0.68 * swirlWeight) + uGustStrength * (0.45 + 0.55 * swirlWeight) * 0.45;
          float c = cos(rotY);
          float s = sin(rotY);
          p.xz = mat2(c, -s, s, c) * p.xz;

          // 食指魔法棒局部 3D 风场扰动（轻轻搅动礼盒周围的雪花）
          if (uWandStrength > 0.01) {
            vec3 toFlake = p - uWandPos;
            float dWand = length(toFlake);
            float influence = (1.0 - smoothstep(0.35, 3.8, dWand)) * uWandStrength;
            vec3 pushDir = dWand > 0.001 ? (toFlake / dWand) : vec3(0.0, 1.0, 0.0);
            vec3 tangentDir = normalize(vec3(-pushDir.z, 0.35, pushDir.x) + vec3(0.001));
            p += (pushDir * 0.65 + tangentDir * 0.52) * influence;
          }

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float depth = max(-mvPosition.z, 1.0);
          float nearFade = smoothstep(1.5, 3.2, depth);
          float farFade = 1.0 - smoothstep(11.0, 29.0, depth);
          float verticalFade = 1.0 - smoothstep(6.6, 8.75, abs(p.y));

          float spinDir = aPhase > 3.14159 ? 1.0 : -1.0;
          float spinRate = mix(0.65, 0.24, smoothstep(10.0, 54.0, aSize));
          vRot = aPhase + uTime * (spinRate + aSpeed * 0.32 + gustAbs * 0.85) * spinDir;
          vType = aType;
          vShimmer = 0.84 + 0.16 * sin(uTime * (1.8 + aSpeed * 1.4) + aPhase * 2.7);
          vAlpha = aAlpha * nearFade * farFade * verticalFade * (1.0 + gustAbs * 0.18);

          // 景深透视缩放：兼顾手机竖屏远镜距与桌面端，清晰呈现大大小小雪花的视觉层次
          float maxPt = 72.0 * uPixelRatio;
          gl_PointSize = clamp((aSize * uPixelRatio) * (7.2 / depth), 2.2, maxPt);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uThemeMix;

        varying float vRot;
        varying float vType;
        varying float vAlpha;
        varying float vShimmer;

        void main() {
          if (vAlpha <= 0.004) discard;
          vec2 uv = gl_PointCoord - 0.5;
          float dist = length(uv);
          if (dist > 0.5) discard;

          float alpha = 0.0;
          if (vType > 1.5) {
            // 景深柔和虚化大雪斑（Soft Bokeh，严格满足 edge0 < edge1）
            float disc = 1.0 - smoothstep(0.08, 0.5, dist);
            float rim = (1.0 - smoothstep(0.30, 0.46, dist)) * smoothstep(0.16, 0.32, dist) * 0.22;
            alpha = disc * disc * 0.78 + rim;
          } else {
            // 旋转至雪花局部坐标系并折叠至 60° 六重对称扇区
            float c = cos(vRot);
            float s = sin(vRot);
            vec2 p = mat2(c, -s, s, c) * uv;

            float r = length(p);
            float a = atan(p.y, p.x + 1e-6);
            float sector = 3.14159265 / 3.0;
            float fa = abs(mod(a + sector * 0.5, sector) - sector * 0.5);
            vec2 q = vec2(cos(fa), sin(fa)) * r;

            if (vType < 0.5) {
              // 繁复精致六瓣冰晶雪花（主晶轴 + 两层 60° 晶枝 + 中心六角晶环）
              float mainArm = (1.0 - smoothstep(0.010, 0.036, q.y)) * (1.0 - smoothstep(0.37, 0.48, q.x));
              float tipDiamond = (1.0 - smoothstep(0.018, 0.045, abs(q.x - 0.38) + q.y * 1.4)) * step(0.30, q.x);

              float b1 = abs((q.x - 0.16) * 0.866 - q.y * 0.5);
              float branch1 = (1.0 - smoothstep(0.008, 0.028, b1)) * step(0.13, q.x) * (1.0 - smoothstep(0.27, 0.37, r));

              float b2 = abs((q.x - 0.28) * 0.866 - q.y * 0.5);
              float branch2 = (1.0 - smoothstep(0.007, 0.024, b2)) * step(0.25, q.x) * (1.0 - smoothstep(0.36, 0.45, r));

              float coreRing = (1.0 - smoothstep(0.012, 0.030, abs(q.x - 0.095))) * (1.0 - smoothstep(0.055, 0.09, q.y));
              float coreDot = 1.0 - smoothstep(0.018, 0.068, r);
              float softHalo = (1.0 - smoothstep(0.0, 0.48, r)) * 0.14;

              float crystal = max(max(mainArm, tipDiamond), max(branch1, branch2));
              crystal = max(crystal, max(coreRing, coreDot));
              alpha = clamp(crystal + softHalo, 0.0, 1.0);
            } else {
              // 轻盈六角星芒小雪花（细腻晶亮，和小雪点/大冰晶形成丰富对比）
              float starArm = (1.0 - smoothstep(0.012, 0.044, q.y)) * (1.0 - smoothstep(0.26, 0.46, q.x));
              float bMid = abs((q.x - 0.20) * 0.866 - q.y * 0.5);
              float subBranch = (1.0 - smoothstep(0.010, 0.030, bMid)) * step(0.16, q.x) * (1.0 - smoothstep(0.28, 0.38, r));
              float core = 1.0 - smoothstep(0.03, 0.14, r);
              float halo = (1.0 - smoothstep(0.0, 0.46, r)) * 0.18;
              alpha = clamp(max(max(starArm, subBranch), core) + halo, 0.0, 1.0);
            }
          }

          // 克制雪白亮度（< 0.94，严格低于 Bloom 阈值 1.12，大雪花清晰晶莹绝不泛白刺眼）
          vec3 warmSnow = vec3(0.92, 0.90, 0.86);
          vec3 iceSnow = vec3(0.84, 0.93, 0.98);
          vec3 col = mix(warmSnow, iceSnow, uThemeMix) * vShimmer;

          gl_FragColor = vec4(col, clamp(alpha * vAlpha, 0.0, 0.92));
        }
      `,
    });

    this.snowPoints = new THREE.Points(geom, mat);
    this.snowPoints.frustumCulled = false;
    this.group.add(this.snowPoints);
  }

  _buildFrostFloorHalo() {
    this.floorGroup = new THREE.Group();
    this.floorGroup.position.y = -2.28;
    this.group.add(this.floorGroup);

    const frostTex = createFrostHaloTexture();
    this.frostMat = new THREE.MeshBasicMaterial({
      map: frostTex,
      color: 0xe6c484,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const frostPlane = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 6.8), this.frostMat);
    frostPlane.rotation.x = -Math.PI / 2;
    this.floorGroup.add(frostPlane);

    // 双层精致悬浮魔法金环
    this.outerFloorRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd785,
      transparent: true,
      opacity: 0.26,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.outerFloorRing = new THREE.Mesh(new THREE.TorusGeometry(2.65, 0.011, 10, 96), this.outerFloorRingMat);
    this.outerFloorRing.rotation.x = Math.PI / 2;
    this.outerFloorRing.position.y = 0.02;
    this.floorGroup.add(this.outerFloorRing);

    this.innerFloorRingMat = new THREE.MeshBasicMaterial({
      color: 0xffecc0,
      transparent: true,
      opacity: 0.22,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.innerFloorRing = new THREE.Mesh(new THREE.TorusGeometry(1.75, 0.008, 10, 72), this.innerFloorRingMat);
    this.innerFloorRing.rotation.x = Math.PI / 2;
    this.innerFloorRing.position.y = 0.04;
    this.floorGroup.add(this.innerFloorRing);

    // 圣夜盛典爆发时的霜雪地面扩散光环脉冲
    this.pulseRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe8a8,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    this.pulseRing = new THREE.Mesh(new THREE.TorusGeometry(1.2, 0.032, 10, 84), this.pulseRingMat);
    this.pulseRing.rotation.x = Math.PI / 2;
    this.pulseRing.position.y = 0.06;
    this.pulseRing.visible = false;
    this.floorGroup.add(this.pulseRing);
  }

  _buildHolidayBokeh() {
    const count = 84;
    const positions = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const phases = new Float32Array(count);
    const colorIdx = new Float32Array(count);

    for (let i = 0; i < count; i++) {
      const r = 10.5 + Math.random() * 14.5;
      const theta = Math.random() * Math.PI * 2;
      const y = -4.2 + Math.random() * 10.8;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      sizes[i] = 44.0 + Math.random() * 88.0;
      phases[i] = Math.random() * Math.PI * 2;
      colorIdx[i] = Math.random();
    }

    const geom = new THREE.BufferGeometry();
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geom.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geom.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geom.setAttribute('aColorIdx', new THREE.BufferAttribute(colorIdx, 1));

    this.bokehUniforms = {
      uTime: { value: 0 },
      uThemeMix: { value: 0 },
      uOpenness: { value: 0 },
      uPixelRatio: { value: Math.min(window.devicePixelRatio || 1, 2) },
    };

    const mat = new THREE.ShaderMaterial({
      uniforms: this.bokehUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        attribute float aSize;
        attribute float aPhase;
        attribute float aColorIdx;

        uniform float uTime;
        uniform float uPixelRatio;

        varying float vColorIdx;
        varying float vAlpha;

        void main() {
          vec3 p = position;
          p.y += sin(uTime * 0.35 + aPhase) * 0.35;

          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;

          float breathe = 0.58 + 0.42 * sin(uTime * (0.75 + aColorIdx * 0.65) + aPhase * 2.0);
          float farFade = smoothstep(10.5, 16.5, -mvPosition.z);
          vColorIdx = aColorIdx;
          vAlpha = breathe * 0.18 * farFade;

          gl_PointSize = clamp((aSize * uPixelRatio) * (7.0 / max(-mvPosition.z, 4.0)), 6.0, 56.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uThemeMix;
        uniform float uOpenness;

        varying float vColorIdx;
        varying float vAlpha;

        void main() {
          vec2 uv = gl_PointCoord - 0.5;
          float d = length(uv);
          if (d > 0.5) discard;

          // 电影大光圈镜头散景光斑（中心柔和 + 边缘微亮光圈，严格满足 edge0 < edge1）
          float body = (1.0 - smoothstep(0.24, 0.5, d)) * 0.65;
          float lensRing = (1.0 - smoothstep(0.40, 0.5, d)) * smoothstep(0.24, 0.39, d) * 0.55;
          float shape = body + lensRing;
          vec3 warmCol = vColorIdx < 0.45
            ? vec3(1.0, 0.78, 0.38)
            : (vColorIdx < 0.78 ? vec3(0.95, 0.48, 0.24) : vec3(0.92, 0.24, 0.36));

          // 极光冰雪灯火色板：极光冰青 / 霜月银白 / 淡极光紫
          vec3 iceCol = vColorIdx < 0.45
            ? vec3(0.42, 0.88, 1.0)
            : (vColorIdx < 0.78 ? vec3(0.84, 0.94, 1.0) : vec3(0.64, 0.56, 1.0));

          vec3 col = mix(warmCol, iceCol, uThemeMix);
          float boost = 0.85 + 0.42 * uOpenness;
          gl_FragColor = vec4(col, shape * vAlpha * boost);
        }
      `,
    });

    this.bokehPoints = new THREE.Points(geom, mat);
    this.bokehPoints.frustumCulled = false;
    this.group.add(this.bokehPoints);
  }

  setPixelRatio(dpr) {
    this.snowUniforms.uPixelRatio.value = dpr;
    this.bokehUniforms.uPixelRatio.value = dpr;
  }

  setThemeMix(mix) {
    this.themeMix = mix;
    this.skyUniforms.uThemeMix.value = mix;
    this.snowUniforms.uThemeMix.value = mix;
    this.bokehUniforms.uThemeMix.value = mix;

    const warmFrost = new THREE.Color('#ffdca0');
    const iceFrost = new THREE.Color('#8beeff');
    this.frostMat.color.copy(warmFrost).lerp(iceFrost, mix);
    this.outerFloorRingMat.color.copy(warmFrost).lerp(iceFrost, mix);
    this.innerFloorRingMat.color.set('#fff0cc').lerp(new THREE.Color('#c8f6ff'), mix);
    this.pulseRingMat.color.set('#ffe8a8').lerp(new THREE.Color('#7cf6ff'), mix);
    if (this.shootingStars) {
      for (const m of this.shootingStars) {
        m.uniforms.uColorHead.value.set('#fff7de').lerp(new THREE.Color('#e8faff'), mix);
        m.uniforms.uColorTail.value.set('#f7c66a').lerp(new THREE.Color('#6eeeff'), mix);
      }
    }
  }

  /**
   * 触发挥手暴雪旋风与极光闪烁波纹
   */
  triggerGust(direction = 1, strength = 1.0) {
    const dir = direction >= 0 ? 1 : -1;
    this.gustDir = dir;
    this.gustStrength = THREE.MathUtils.clamp(this.gustStrength + dir * 2.1 * strength, -3.4, 3.4);
    this.auroraSurge = Math.min(1.6, Math.max(this.auroraSurge, 0.85 * strength));
  }

  /**
   * 触发双掌圣诞盛典爆发：极光暴涨 + 霜雪星阵脉冲光环扩散
   */
  triggerGrandBurst() {
    this.auroraSurge = 1.65;
    this.floorPulseLife = 0.0001;
    this.pulseRing.visible = true;
    this.pulseRing.scale.setScalar(0.55);
    this.pulseRingMat.opacity = 0.92;
  }

  /**
   * 更新食指魔法棒局部 3D 风场位置与强度
   */
  setMagicWandField(worldPos, strength) {
    if (worldPos) {
      this.wandPos.copy(worldPos);
    }
    this.wandStrength = THREE.MathUtils.clamp(strength || 0, 0, 1);
  }

  update(elapsed, dt, openness) {
    // 暴雪旋风与极光暴涨自然指数衰减
    this.gustStrength *= Math.exp(-1.55 * dt);
    if (Math.abs(this.gustStrength) < 0.005) this.gustStrength = 0;
    this.gustOffsetX += this.gustStrength * 2.2 * dt;

    this.auroraSurge *= Math.exp(-1.15 * dt);
    if (this.auroraSurge < 0.004) this.auroraSurge = 0;

    this.skyUniforms.uTime.value = elapsed;
    this.skyUniforms.uOpenness.value = openness;
    this.skyUniforms.uAuroraSurge.value = this.auroraSurge;

    // 雪花随开合度轻柔加速盘旋 + 暴雪旋风强力卷动 + 魔法棒局部 3D 风场
    this.snowUniforms.uTime.value = elapsed;
    this.snowUniforms.uOpenness.value = openness;
    this.snowUniforms.uSwirlAngle.value += (0.045 + openness * 0.24 + this.gustStrength * 0.95) * dt;
    this.snowUniforms.uGustOffset.value = this.gustOffsetX;
    this.snowUniforms.uGustStrength.value = this.gustStrength;
    this.snowUniforms.uWandPos.value.copy(this.wandPos);
    this.snowUniforms.uWandStrength.value = this.wandStrength;

    this.bokehUniforms.uTime.value = elapsed;
    this.bokehUniforms.uOpenness.value = openness;
    this.bokehPoints.rotation.y += (0.012 + this.gustStrength * 0.045) * dt;

    // 底部霜雪星阵光环随开合度优雅下沉与舒展，托举 2.08x 巨型圣诞树与悬浮照片星轨
    const ease = THREE.MathUtils.smoothstep(openness, 0.0, 1.0);
    const floorScale = THREE.MathUtils.lerp(0.86, 1.32, ease);
    this.floorGroup.position.y = THREE.MathUtils.lerp(-2.18, -2.38, ease);
    this.floorGroup.scale.setScalar(floorScale);
    this.floorGroup.rotation.y -= (0.045 + ease * 0.06 + Math.abs(this.gustStrength) * 0.14) * dt;
    this.outerFloorRing.rotation.z += (0.14 + Math.abs(this.gustStrength) * 0.25) * dt;
    this.innerFloorRing.rotation.z -= (0.2 + Math.abs(this.gustStrength) * 0.35) * dt;

    const surgeBoost = this.auroraSurge * 0.22;
    this.frostMat.opacity = Math.min(0.95, 0.28 + ease * 0.36 + surgeBoost + Math.sin(elapsed * 2.0) * 0.03);
    this.outerFloorRingMat.opacity = Math.min(0.9, 0.20 + ease * 0.32 + surgeBoost);
    this.innerFloorRingMat.opacity = Math.min(0.85, 0.16 + ease * 0.28 + surgeBoost);

    // 盛典爆发扩散光环脉冲动画
    if (this.floorPulseLife > 0) {
      this.floorPulseLife += dt;
      if (this.floorPulseLife >= this.floorPulseDuration) {
        this.floorPulseLife = 0;
        this.pulseRing.visible = false;
        this.pulseRingMat.opacity = 0;
      } else {
        const t = this.floorPulseLife / this.floorPulseDuration;
        const spread = 0.55 + Math.pow(t, 0.68) * 3.15;
        this.pulseRing.scale.setScalar(spread);
        this.pulseRingMat.opacity = Math.pow(1 - t, 1.65) * 0.9;
      }
    }

    this._updateShootingStars(dt);
  }
}
