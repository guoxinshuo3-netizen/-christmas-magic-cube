import * as THREE from 'three';

const TEX_SIZE = 1024;
const SERIF_FONT = '"Palatino Linotype", "Book Antiqua", "Georgia", "Times New Roman", serif';

function isMobileViewport() {
  if (typeof window === 'undefined') return false;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return coarse || Math.min(window.innerWidth || 0, window.innerHeight || 0) <= 768;
}

function getPreferredTexSize(requestedSize) {
  if (Number.isFinite(requestedSize) && requestedSize > 0) {
    return Math.max(128, Math.min(TEX_SIZE, Math.round(requestedSize)));
  }
  return isMobileViewport() ? 512 : TEX_SIZE;
}

function makeCanvas(size = TEX_SIZE) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  return { canvas, ctx: canvas.getContext('2d') };
}

function makeScaledCanvas(outputSize = getPreferredTexSize(), logicalSize = TEX_SIZE) {
  const safeOut = Math.max(128, Math.round(outputSize || logicalSize));
  const { canvas, ctx } = makeCanvas(safeOut);
  if (safeOut !== logicalSize) {
    const scale = safeOut / logicalSize;
    ctx.scale(scale, scale);
  }
  return { canvas, ctx };
}

/**
 * 兼容全版本 Safari / iOS / 微信 X5 / 安卓 WebView 的圆角矩形路径绘制（避免旧浏览器缺少 ctx.roundRect 抛错）
 */
function traceRoundedRect(ctx, x, y, w, h, radii = 0) {
  let tl = 0;
  let tr = 0;
  let br = 0;
  let bl = 0;
  if (Array.isArray(radii)) {
    tl = Number(radii[0]) || 0;
    tr = Number(radii[1] ?? radii[0]) || 0;
    br = Number(radii[2] ?? radii[0]) || 0;
    bl = Number(radii[3] ?? radii[1] ?? radii[0]) || 0;
  } else {
    const r = Number(radii) || 0;
    tl = tr = br = bl = r;
  }
  const maxR = Math.min(w, h) * 0.5;
  tl = Math.max(0, Math.min(tl, maxR));
  tr = Math.max(0, Math.min(tr, maxR));
  br = Math.max(0, Math.min(br, maxR));
  bl = Math.max(0, Math.min(bl, maxR));

  ctx.moveTo(x + tl, y);
  ctx.lineTo(x + w - tr, y);
  if (tr > 0) ctx.quadraticCurveTo(x + w, y, x + w, y + tr);
  ctx.lineTo(x + w, y + h - br);
  if (br > 0) ctx.quadraticCurveTo(x + w, y + h, x + w - br, y + h);
  ctx.lineTo(x + bl, y + h);
  if (bl > 0) ctx.quadraticCurveTo(x, y + h, x, y + h - bl);
  ctx.lineTo(x, y + tl);
  if (tl > 0) ctx.quadraticCurveTo(x, y, x + tl, y);
  ctx.closePath();
}

function toTexture(canvas, { srgb = true, repeat = false, anisotropy = 8 } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = isMobileViewport() ? Math.min(anisotropy, 4) : anisotropy;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * 精致六角冰晶雪花矢量绘制工具（支持多层级分支与菱形晶芯）
 */
function drawCrystalSnowflake(ctx, cx, cy, radius, {
  strokeStyle = '#fff5d8',
  fillStyle = '#fff5d8',
  lineWidth = 4,
  detailed = true,
  rotation = 0,
} = {}) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rotation);
  ctx.strokeStyle = strokeStyle;
  ctx.fillStyle = fillStyle;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (let i = 0; i < 6; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 3);

    // 主晶轴
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(0, -radius);
    ctx.stroke();

    // 末端矛状晶尖
    const tipR = radius * 0.14;
    ctx.beginPath();
    ctx.moveTo(0, -radius - tipR * 0.45);
    ctx.lineTo(tipR * 0.48, -radius + tipR * 0.65);
    ctx.lineTo(0, -radius + tipR * 1.15);
    ctx.lineTo(-tipR * 0.48, -radius + tipR * 0.65);
    ctx.closePath();
    ctx.fill();

    // 三层对称分支
    const branches = detailed
      ? [
          { pos: 0.34, len: 0.22, w: 0.78 },
          { pos: 0.60, len: 0.31, w: 0.72 },
          { pos: 0.80, len: 0.18, w: 0.56 },
        ]
      : [
          { pos: 0.48, len: 0.28, w: 0.72 },
          { pos: 0.76, len: 0.17, w: 0.56 },
        ];

    for (const b of branches) {
      const y = -radius * b.pos;
      const dx = Math.sin(Math.PI / 3) * radius * b.len;
      const dy = Math.cos(Math.PI / 3) * radius * b.len;
      ctx.lineWidth = Math.max(1.2, lineWidth * b.w);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(dx, y - dy);
      ctx.moveTo(0, y);
      ctx.lineTo(-dx, y - dy);
      ctx.stroke();

      if (detailed && b.len > 0.25) {
        // 次级微晶枝
        const mx = dx * 0.52;
        const my = y - dy * 0.52;
        const sub = radius * 0.095;
        ctx.lineWidth = Math.max(1.0, lineWidth * 0.48);
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + sub * 0.2, my - sub);
        ctx.moveTo(mx, my);
        ctx.lineTo(mx + sub * 0.92, my - sub * 0.18);
        ctx.moveTo(-mx, my);
        ctx.lineTo(-mx - sub * 0.2, my - sub);
        ctx.moveTo(-mx, my);
        ctx.lineTo(-mx - sub * 0.92, my - sub * 0.18);
        ctx.stroke();
      }
    }

    // 中心六角星桥
    if (detailed) {
      const r1 = radius * 0.22;
      const r2 = radius * 0.34;
      ctx.lineWidth = Math.max(1.2, lineWidth * 0.55);
      ctx.beginPath();
      ctx.moveTo(0, -r1);
      ctx.lineTo(Math.sin(Math.PI / 6) * r2, -Math.cos(Math.PI / 6) * r2);
      ctx.lineTo(Math.sin(Math.PI / 3) * r1, -Math.cos(Math.PI / 3) * r1);
      ctx.stroke();
    }

    ctx.restore();
  }

  // 中心六边形宝石核
  ctx.beginPath();
  const coreR = radius * (detailed ? 0.115 : 0.14);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3 - Math.PI / 6;
    const x = Math.cos(a) * coreR;
    const y = Math.sin(a) * coreR;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

/**
 * 精致四角星芒绘制
 */
function drawFourPointStar(ctx, x, y, rOuter, rInner, fillStyle) {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = fillStyle;
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const r = i % 2 === 0 ? rOuter : rInner;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/**
 * 绘制巴洛克风格角花卷草纹
 */
function drawBaroqueCorner(ctx, cornerX, cornerY, sx, sy, color, lineWidth = 4) {
  ctx.save();
  ctx.translate(cornerX, cornerY);
  ctx.scale(sx, sy);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // 外双线直角转折
  ctx.lineWidth = lineWidth;
  ctx.beginPath();
  ctx.moveTo(0, 142);
  ctx.lineTo(0, 26);
  ctx.quadraticCurveTo(0, 0, 26, 0);
  ctx.lineTo(142, 0);
  ctx.stroke();

  // 内卷草 S 曲线（双对称）
  ctx.lineWidth = lineWidth * 0.85;
  ctx.beginPath();
  ctx.moveTo(20, 118);
  ctx.bezierCurveTo(18, 62, 54, 58, 56, 36);
  ctx.bezierCurveTo(58, 18, 36, 14, 28, 28);
  ctx.bezierCurveTo(22, 38, 34, 48, 44, 40);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(118, 20);
  ctx.bezierCurveTo(62, 18, 58, 54, 36, 56);
  ctx.bezierCurveTo(18, 58, 14, 36, 28, 28);
  ctx.stroke();

  // 对角尖叶饰
  ctx.beginPath();
  ctx.moveTo(22, 22);
  ctx.quadraticCurveTo(56, 38, 78, 78);
  ctx.quadraticCurveTo(38, 56, 22, 22);
  ctx.fill();

  // 缀珠
  const beads = [
    [94, 94, 5.5],
    [136, 16, 4.5],
    [16, 136, 4.5],
    [68, 24, 3.8],
    [24, 68, 3.8],
  ];
  for (const [bx, by, br] of beads) {
    ctx.beginPath();
    ctx.arc(bx, by, br, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

/**
 * 绘制沿圆弧排布的精致衬线文字
 */
function drawArcText(ctx, text, cx, cy, radius, startAngle, endAngle, {
  font = `600 32px ${SERIF_FONT}`,
  fillStyle = '#fff3d0',
  bottom = false,
} = {}) {
  ctx.save();
  ctx.font = font;
  ctx.fillStyle = fillStyle;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const chars = [...text];
  const count = chars.length;
  for (let i = 0; i < count; i++) {
    const t = count === 1 ? 0.5 : i / (count - 1);
    const angle = startAngle + (endAngle - startAngle) * t;
    ctx.save();
    ctx.translate(cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius);
    ctx.rotate(bottom ? angle - Math.PI / 2 : angle + Math.PI / 2);
    ctx.fillText(chars[i], 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * 1) 共享 1024×1024 皇家丝绒暗纹漆面基础 PBR 贴图组
 *    - map: 中性丝绒暗纹亮度图，供 MeshPhysicalMaterial 随主题实时平滑染色（酒红丝绒 <-> 极光冰蓝丝绒）
 *    - bumpMap: 细密丝绒绒毛肌理 + 浮雕雪花暗纹 + 巴洛克边线凹槽
 *    - roughnessMap: 丝绒底面哑光(0.76) vs 暗纹提花丝光(0.42) vs 漆面边沿(0.28)
 */
export function createVelvetDamaskTextures() {
  const outSize = getPreferredTexSize();
  const albedo = makeScaledCanvas(outSize);
  const bump = makeScaledCanvas(outSize);
  const rough = makeScaledCanvas(outSize);

  const actx = albedo.ctx;
  const bctx = bump.ctx;
  const rctx = rough.ctx;

  // 中性微渐变底（保留丰富明暗层次，不冲淡材质主色）
  const bg = actx.createRadialGradient(512, 460, 80, 512, 512, 740);
  bg.addColorStop(0, '#f2f2f2');
  bg.addColorStop(0.55, '#d6d6d6');
  bg.addColorStop(0.86, '#aeaeae');
  bg.addColorStop(1, '#828282');
  actx.fillStyle = bg;
  actx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bctx.fillStyle = '#787878';
  bctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 丝绒整体偏柔和哑光（roughness ~0.78 -> 199）
  rctx.fillStyle = '#c8c8c8';
  rctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 细腻丝绒微纤维织纹（轻量级确定性伪随机，无阻塞）
  actx.save();
  bctx.save();
  let seed = 13379;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  for (let i = 0; i < 4200; i++) {
    const x = rand() * TEX_SIZE;
    const y = rand() * TEX_SIZE;
    const len = 5 + rand() * 14;
    const v = rand() > 0.5 ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.042)';
    actx.fillStyle = v;
    actx.fillRect(x, y, len, 1.4);
    bctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
    bctx.fillRect(x, y, len * 0.7, 1.5);
  }
  actx.restore();
  bctx.restore();

  // 精细提花菱格暗纹底（Damask lattice）
  const step = 128;
  actx.strokeStyle = 'rgba(255, 255, 255, 0.065)';
  actx.lineWidth = 2;
  bctx.strokeStyle = 'rgba(218, 218, 218, 0.45)';
  bctx.lineWidth = 2.5;
  rctx.strokeStyle = '#848484';
  rctx.lineWidth = 3;

  for (let y = -step; y <= TEX_SIZE + step; y += step) {
    for (let x = -step; x <= TEX_SIZE + step; x += step) {
      const cx = x + step * 0.5;
      const cy = y + step * 0.5;
      // 柔和菱形曲线花格
      for (const target of [actx, bctx, rctx]) {
        target.beginPath();
        target.moveTo(cx, y);
        target.quadraticCurveTo(cx + step * 0.28, cy - step * 0.28, x + step, cy);
        target.quadraticCurveTo(cx + step * 0.28, cy + step * 0.28, cx, y + step);
        target.quadraticCurveTo(cx - step * 0.28, cy + step * 0.28, x, cy);
        target.quadraticCurveTo(cx - step * 0.28, cy - step * 0.28, cx, y);
        target.stroke();
      }
      // 菱格中心浮雕微雪花
      drawCrystalSnowflake(actx, cx, cy, 24, {
        strokeStyle: 'rgba(255,255,255,0.085)',
        fillStyle: 'rgba(255,255,255,0.085)',
        lineWidth: 1.8,
        detailed: false,
      });
      drawCrystalSnowflake(bctx, cx, cy, 24, {
        strokeStyle: 'rgba(232,232,232,0.58)',
        fillStyle: 'rgba(232,232,232,0.58)',
        lineWidth: 2.2,
        detailed: false,
      });
      drawCrystalSnowflake(rctx, cx, cy, 24, {
        strokeStyle: '#6d6d6d',
        fillStyle: '#6d6d6d',
        lineWidth: 2.4,
        detailed: false,
      });
    }
  }

  // 外缘压花漆框凹槽（增加边缘光影质感）
  for (const pad of [28, 44, 62]) {
    bctx.strokeStyle = pad === 44 ? '#d8d8d8' : '#555555';
    bctx.lineWidth = pad === 44 ? 5 : 3;
    bctx.strokeRect(pad, pad, TEX_SIZE - pad * 2, TEX_SIZE - pad * 2);

    rctx.strokeStyle = '#5a5a5a';
    rctx.lineWidth = 6;
    rctx.strokeRect(pad, pad, TEX_SIZE - pad * 2, TEX_SIZE - pad * 2);
  }

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
    roughnessMap: toTexture(rough.canvas, { srgb: false }),
  };
}

/**
 * 2) 六面各自专属的 1024×1024 精雕金箔边框 + 独立圣诞徽章贴图组
 *    （独立透明图层，让金属金箔与丝绒漆面拥有各自真实的 PBR metalness / roughness，
 *     并在切换「红金暖夜」与「极光冰雪」主题时无延迟平滑过渡色相！）
 */
export function createFaceEmblemTextures(faceId) {
  const outSize = getPreferredTexSize();
  const albedo = makeScaledCanvas(outSize);
  const bump = makeScaledCanvas(outSize);
  const emissive = makeScaledCanvas(outSize);

  const ctx = albedo.ctx;
  const bctx = bump.ctx;
  const ectx = emissive.ctx;

  // Bump 底色中灰；Emissive 底色纯黑；Albedo 透明底
  bctx.fillStyle = '#404040';
  bctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 辅助：同步向 albedo / bump / emissive 绘制
  const foilBright = '#fff8e2';
  const foilMid = '#eed8a8';
  const foilSoft = 'rgba(255, 245, 214, 0.72)';
  const bumpHigh = '#f5f5f5';
  const bumpMid = '#b8b8b8';

  // ---- A. 外圈精雕巴洛克双线金箔边框（四个象限避开中央 3D 丝带带） ----
  const drawOuterBorder = (target, stroke, lw, fill) => {
    target.save();
    target.strokeStyle = stroke;
    target.fillStyle = fill || stroke;
    target.lineWidth = lw;

    // 完整细外框
    target.strokeRect(32, 32, TEX_SIZE - 64, TEX_SIZE - 64);

    // 精致内框线
    target.lineWidth = lw * 0.6;
    target.strokeRect(50, 50, TEX_SIZE - 100, TEX_SIZE - 100);

    // 四角巴洛克卷草角花
    const inset = 56;
    drawBaroqueCorner(target, inset, inset, 1, 1, stroke, lw * 0.9);
    drawBaroqueCorner(target, TEX_SIZE - inset, inset, -1, 1, stroke, lw * 0.9);
    drawBaroqueCorner(target, TEX_SIZE - inset, TEX_SIZE - inset, -1, -1, stroke, lw * 0.9);
    drawBaroqueCorner(target, inset, TEX_SIZE - inset, 1, -1, stroke, lw * 0.9);

    // 四个象限精巧微型雪花点缀（在丝带与角花之间的空隙）
    const qCoords = [
      [230, 230],
      [TEX_SIZE - 230, 230],
      [TEX_SIZE - 230, TEX_SIZE - 230],
      [230, TEX_SIZE - 230],
    ];
    for (const [qx, qy] of qCoords) {
      drawCrystalSnowflake(target, qx, qy, 34, {
        strokeStyle: stroke,
        fillStyle: stroke,
        lineWidth: lw * 0.55,
        detailed: false,
        rotation: Math.PI / 12,
      });
      drawFourPointStar(target, qx - 56, qy - 12, 9, 2.5, stroke);
      drawFourPointStar(target, qx + 56, qy + 12, 9, 2.5, stroke);
    }

    // 外框微珠饰边
    const beadCount = 28;
    for (let i = 1; i < beadCount; i++) {
      const p = 32 + ((TEX_SIZE - 64) * i) / beadCount;
      // 避开丝带区域
      if (Math.abs(p - 512) < 92) continue;
      for (const [bx, by] of [
        [p, 41],
        [p, TEX_SIZE - 41],
        [41, p],
        [TEX_SIZE - 41, p],
      ]) {
        target.beginPath();
        target.arc(bx, by, 2.4, 0, Math.PI * 2);
        target.fill();
      }
    }

    target.restore();
  };

  drawOuterBorder(ctx, foilBright, 4.5, foilMid);
  drawOuterBorder(bctx, bumpHigh, 5.2, bumpHigh);
  drawOuterBorder(ectx, 'rgba(255, 224, 150, 0.42)', 2.8, 'rgba(255, 224, 150, 0.42)');

  // ---- B. 顶面 (+Y) 专属：华丽十六向星芒放射纹罗盘徽章（承托 3D 蝴蝶结） ----
  if (faceId === 'top') {
    const drawTopStarburst = (target, primary, secondary, lw) => {
      target.save();
      target.translate(512, 512);
      target.strokeStyle = primary;
      target.fillStyle = primary;

      // 放射状 16 向星芒
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8;
        const longRay = i % 2 === 0;
        const outerR = longRay ? 390 : 308;
        const innerR = 135;
        const halfW = longRay ? 13 : 7;

        target.save();
        target.rotate(a);
        target.beginPath();
        target.moveTo(0, -outerR);
        target.lineTo(halfW, -innerR);
        target.lineTo(0, -innerR + 24);
        target.lineTo(-halfW, -innerR);
        target.closePath();
        target.fillStyle = longRay ? primary : secondary;
        target.fill();

        // 射线末端微星点
        if (longRay) {
          drawFourPointStar(target, 0, -outerR - 22, 12, 3.2, primary);
        }
        target.restore();
      }

      // 同心精致双环 + 刻度珠
      target.lineWidth = lw;
      target.beginPath();
      target.arc(0, 0, 246, 0, Math.PI * 2);
      target.stroke();

      target.lineWidth = lw * 0.55;
      target.beginPath();
      target.arc(0, 0, 268, 0, Math.PI * 2);
      target.stroke();

      for (let i = 0; i < 48; i++) {
        const a = (i * Math.PI * 2) / 48;
        target.beginPath();
        target.arc(Math.cos(a) * 257, Math.sin(a) * 257, i % 3 === 0 ? 4.2 : 2.2, 0, Math.PI * 2);
        target.fill();
      }

      target.restore();
    };

    drawTopStarburst(ctx, foilBright, foilMid, 4.5);
    drawTopStarburst(bctx, bumpHigh, bumpMid, 5.0);
    drawTopStarburst(ectx, 'rgba(255, 232, 168, 0.72)', 'rgba(255, 210, 120, 0.32)', 3.0);
  } else {
    // 其余 5 面（+Z/-Z/+X/-X/-Y）绘制精致中心圆徽章内环底饰（与 3D 浮雕金边徽章座严丝合缝）
    const drawMedallionRim = (target, stroke, lw) => {
      target.save();
      target.translate(512, 512);
      target.strokeStyle = stroke;
      target.fillStyle = stroke;

      target.lineWidth = lw;
      target.beginPath();
      target.arc(0, 0, 258, 0, Math.PI * 2);
      target.stroke();

      target.lineWidth = lw * 0.5;
      target.beginPath();
      target.arc(0, 0, 240, 0, Math.PI * 2);
      target.stroke();

      // 环形精致珍珠粒
      for (let i = 0; i < 60; i++) {
        const a = (i * Math.PI * 2) / 60;
        target.beginPath();
        target.arc(Math.cos(a) * 249, Math.sin(a) * 249, i % 5 === 0 ? 4.2 : 2.1, 0, Math.PI * 2);
        target.fill();
      }
      target.restore();
    };

    drawMedallionRim(ctx, foilBright, 4.5);
    drawMedallionRim(bctx, bumpHigh, 5.2);
    drawMedallionRim(ectx, 'rgba(255, 226, 152, 0.62)', 3.0);
  }

  // ---- C. 五面专属高精矢量圣诞艺术徽章 ----
  if (faceId === 'front') {
    // +Z 正面：繁复六角冰晶大雪花 + 优雅衬线体 Merry Christmas 徽章
    const drawFrontArt = (target, primary, secondary, isEmissive = false) => {
      target.save();
      drawCrystalSnowflake(target, 512, 466, 134, {
        strokeStyle: primary,
        fillStyle: primary,
        lineWidth: isEmissive ? 4.2 : 6.2,
        detailed: true,
      });

      // 拱形优雅衬线文字
      drawArcText(target, 'MERRY  CHRISTMAS', 512, 512, 206, Math.PI * 0.78, Math.PI * 0.22, {
        font: `700 30px ${SERIF_FONT}`,
        fillStyle: primary,
        bottom: true,
      });
      drawArcText(target, '✦  NOËL  MAGIC  ✦', 512, 512, 206, -Math.PI * 0.78, -Math.PI * 0.22, {
        font: `600 22px ${SERIF_FONT}`,
        fillStyle: secondary,
        bottom: false,
      });

      // 精致底部横幅字样
      target.textAlign = 'center';
      target.textBaseline = 'middle';
      target.font = `italic 600 32px ${SERIF_FONT}`;
      target.fillStyle = primary;
      target.fillText('Merry Christmas', 512, 646);

      // 左右星芒点缀
      drawFourPointStar(target, 354, 466, 14, 3.8, primary);
      drawFourPointStar(target, 670, 466, 14, 3.8, primary);
      drawFourPointStar(target, 396, 360, 9, 2.5, secondary);
      drawFourPointStar(target, 628, 360, 9, 2.5, secondary);
      target.restore();
    };

    drawFrontArt(ctx, foilBright, foilSoft, false);
    drawFrontArt(bctx, bumpHigh, bumpMid, false);
    drawFrontArt(ectx, 'rgba(255, 236, 178, 0.92)', 'rgba(255, 215, 130, 0.5)', true);
  } else if (faceId === 'back') {
    // -Z 背面：星空弯月下的跃起金色驯鹿剪影
    const drawBackArt = (target, primary, secondary) => {
      target.save();
      target.translate(512, 512);
      target.fillStyle = primary;
      target.strokeStyle = primary;

      // 优雅新月（双圆裁剪轮廓）
      target.save();
      target.beginPath();
      target.arc(-34, -22, 136, -Math.PI * 0.65, Math.PI * 0.62, true);
      target.bezierCurveTo(-132, 82, -142, -98, -14, -148);
      target.closePath();
      target.fill();
      target.restore();

      // 跃起金色驯鹿精雕矢量剪影
      target.save();
      target.translate(22, 36);
      target.scale(1.12, 1.12);
      target.fillStyle = primary;

      // 躯干与修长颈部
      target.beginPath();
      target.moveTo(-78, 12);
      target.bezierCurveTo(-52, -16, 4, -24, 34, -36);
      target.bezierCurveTo(46, -54, 52, -78, 62, -92);
      // 头部与吻部
      target.lineTo(86, -84);
      target.quadraticCurveTo(92, -76, 82, -70);
      target.lineTo(66, -68);
      // 胸腹曲线
      target.bezierCurveTo(56, -42, 46, -12, 28, 4);
      target.bezierCurveTo(-4, 24, -42, 28, -78, 22);
      target.closePath();
      target.fill();

      // 优雅奔跃四肢
      target.lineWidth = 10;
      target.lineCap = 'round';
      target.lineJoin = 'round';
      // 前腿（凌空前伸与微曲）
      target.beginPath();
      target.moveTo(32, -8);
      target.lineTo(64, 18);
      target.lineTo(94, 4);
      target.moveTo(22, 0);
      target.lineTo(44, 38);
      target.lineTo(66, 56);
      // 后腿（矫健蹬跃）
      target.moveTo(-58, 16);
      target.lineTo(-96, 48);
      target.lineTo(-124, 54);
      target.moveTo(-46, 20);
      target.lineTo(-74, 60);
      target.lineTo(-98, 78);
      target.stroke();

      // 短尾
      target.beginPath();
      target.moveTo(-76, 10);
      target.quadraticCurveTo(-94, -4, -92, -14);
      target.lineWidth = 6;
      target.stroke();

      // 繁复分叉金色鹿角
      target.lineWidth = 4.6;
      target.beginPath();
      // 主鹿角 1
      target.moveTo(58, -88);
      target.bezierCurveTo(46, -118, 24, -138, 6, -152);
      target.moveTo(42, -114);
      target.lineTo(54, -138);
      target.moveTo(26, -132);
      target.lineTo(30, -158);
      target.moveTo(18, -140);
      target.lineTo(-4, -146);
      // 副鹿角 2
      target.moveTo(64, -90);
      target.bezierCurveTo(66, -118, 82, -138, 100, -148);
      target.moveTo(74, -120);
      target.lineTo(68, -144);
      target.moveTo(86, -134);
      target.lineTo(98, -156);
      target.stroke();

      // 耳朵
      target.beginPath();
      target.ellipse(50, -86, 9, 4, -0.5, 0, Math.PI * 2);
      target.fill();
      target.restore();

      // 底部远山松林剪影弧
      target.strokeStyle = secondary;
      target.lineWidth = 3;
      target.beginPath();
      target.arc(0, 0, 198, Math.PI * 0.24, Math.PI * 0.76);
      target.stroke();

      // 星辰星座散点
      const stars = [
        [-118, -118, 16],
        [106, -130, 19],
        [146, -42, 13],
        [-32, -162, 11],
        [44, -172, 14],
        [-152, 40, 12],
        [134, 88, 15],
        [-12, 154, 12],
      ];
      for (const [sx, sy, sr] of stars) {
        drawFourPointStar(target, sx, sy, sr, sr * 0.26, primary);
      }

      drawArcText(target, 'STARLIGHT  NIGHT', 512 - 512, 512 - 512, 206, Math.PI * 0.74, Math.PI * 0.26, {
        font: `600 24px ${SERIF_FONT}`,
        fillStyle: secondary,
        bottom: true,
      });

      target.restore();
    };

    drawBackArt(ctx, foilBright, foilSoft);
    drawBackArt(bctx, bumpHigh, bumpMid);
    drawBackArt(ectx, 'rgba(255, 232, 168, 0.85)', 'rgba(255, 212, 132, 0.45)');
  } else if (faceId === 'right') {
    // +X 右面：精雕冬青叶与红果圣诞花环
    const drawHollyLeaf = (target, x, y, angle, scale, stroke, fill) => {
      target.save();
      target.translate(x, y);
      target.rotate(angle);
      target.scale(scale, scale);
      target.fillStyle = fill;
      target.strokeStyle = stroke;
      target.lineWidth = 2.6;

      target.beginPath();
      target.moveTo(0, 0);
      target.quadraticCurveTo(18, -10, 26, -24);
      target.quadraticCurveTo(22, -40, 34, -56);
      target.quadraticCurveTo(20, -68, 22, -88);
      target.quadraticCurveTo(10, -96, 0, -112);
      target.quadraticCurveTo(-10, -96, -22, -88);
      target.quadraticCurveTo(-20, -68, -34, -56);
      target.quadraticCurveTo(-22, -40, -26, -24);
      target.quadraticCurveTo(-18, -10, 0, 0);
      target.closePath();
      target.fill();
      target.stroke();

      // 叶脉中线
      target.beginPath();
      target.moveTo(0, -6);
      target.lineTo(0, -102);
      target.stroke();
      target.restore();
    };

    const drawRightArt = (target, primary, secondary, berryFill) => {
      target.save();
      target.translate(512, 512);

      // 花环基底金枝环
      target.strokeStyle = secondary;
      target.lineWidth = 5;
      target.beginPath();
      target.arc(0, 0, 140, 0, Math.PI * 2);
      target.stroke();

      // 16 片交错冬青叶环绕成繁茂花环
      const leafCount = 16;
      for (let i = 0; i < leafCount; i++) {
        const a = (i * Math.PI * 2) / leafCount;
        const r = 138;
        const lx = Math.cos(a) * r;
        const ly = Math.sin(a) * r;
        drawHollyLeaf(target, lx, ly, a + Math.PI * 0.56, 0.72, primary, secondary);
        drawHollyLeaf(target, lx, ly, a + Math.PI * 0.24, 0.56, primary, secondary);
      }

      // 8 组簇生圣诞冬青浆果
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI * 2) / 8 + Math.PI / 8;
        const bx = Math.cos(a) * 142;
        const by = Math.sin(a) * 142;
        const offsets = [
          [0, 0, 11],
          [11, 8, 9],
          [-10, 9, 9],
        ];
        for (const [ox, oy, br] of offsets) {
          target.fillStyle = berryFill;
          target.beginPath();
          target.arc(bx + ox, by + oy, br, 0, Math.PI * 2);
          target.fill();
          target.strokeStyle = primary;
          target.lineWidth = 2;
          target.stroke();
        }
      }

      // 底部蝴蝶丝带结
      target.fillStyle = primary;
      target.strokeStyle = primary;
      target.lineWidth = 5;
      target.beginPath();
      target.moveTo(0, 146);
      target.bezierCurveTo(-56, 116, -72, 166, -12, 158);
      target.moveTo(0, 146);
      target.bezierCurveTo(56, 116, 72, 166, 12, 158);
      target.stroke();

      target.beginPath();
      target.moveTo(-6, 156);
      target.quadraticCurveTo(-28, 198, -44, 214);
      target.moveTo(6, 156);
      target.quadraticCurveTo(28, 198, 44, 214);
      target.stroke();

      // 中心精致祝福铭文
      target.textAlign = 'center';
      target.textBaseline = 'middle';
      target.fillStyle = primary;
      target.font = `italic 600 42px ${SERIF_FONT}`;
      target.fillText('Joyeux', 0, -18);
      target.font = `700 48px ${SERIF_FONT}`;
      target.fillText('NOËL', 0, 32);

      drawFourPointStar(target, 0, -68, 13, 3.5, primary);
      target.restore();
    };

    drawRightArt(ctx, foilBright, 'rgba(242, 220, 166, 0.56)', '#ffd8c4');
    drawRightArt(bctx, bumpHigh, bumpMid, '#ffffff');
    drawRightArt(ectx, 'rgba(255, 230, 164, 0.78)', 'rgba(255, 200, 120, 0.25)', 'rgba(255, 168, 128, 0.92)');
  } else if (faceId === 'left') {
    // -X 左面：圣诞双铃铛与松枝丝带
    const drawBell = (target, x, y, tilt, primary, secondary) => {
      target.save();
      target.translate(x, y);
      target.rotate(tilt);

      // 铃身钟形轮廓
      target.fillStyle = secondary;
      target.strokeStyle = primary;
      target.lineWidth = 5.5;
      target.beginPath();
      target.moveTo(0, -82);
      target.bezierCurveTo(44, -82, 54, -26, 74, 38);
      target.quadraticCurveTo(82, 62, 64, 70);
      target.quadraticCurveTo(0, 88, -64, 70);
      target.quadraticCurveTo(-82, 62, -74, 38);
      target.bezierCurveTo(-54, -26, -44, -82, 0, -82);
      target.closePath();
      target.fill();
      target.stroke();

      // 铃身雕花装饰带
      target.lineWidth = 3.2;
      target.beginPath();
      target.moveTo(-58, 22);
      target.quadraticCurveTo(0, 38, 58, 22);
      target.moveTo(-66, 44);
      target.quadraticCurveTo(0, 62, 66, 44);
      target.stroke();

      // 高光弧线
      target.strokeStyle = primary;
      target.lineWidth = 4;
      target.beginPath();
      target.moveTo(-26, -54);
      target.quadraticCurveTo(-38, -8, -46, 20);
      target.stroke();

      // 铃舌与铃锤
      target.fillStyle = primary;
      target.beginPath();
      target.arc(0, 86, 17, 0, Math.PI * 2);
      target.fill();

      // 顶部挂环
      target.lineWidth = 5;
      target.beginPath();
      target.arc(0, -92, 13, 0, Math.PI * 2);
      target.stroke();

      target.restore();
    };

    const drawPineSprig = (target, x, y, angle, len, stroke) => {
      target.save();
      target.translate(x, y);
      target.rotate(angle);
      target.strokeStyle = stroke;
      target.lineCap = 'round';
      target.lineWidth = 3.6;
      target.beginPath();
      target.moveTo(0, 0);
      target.lineTo(len, 0);
      target.stroke();

      target.lineWidth = 2.2;
      for (let t = 14; t < len; t += 11) {
        const needleLen = 22 * (1 - (t / len) * 0.45);
        target.beginPath();
        target.moveTo(t, 0);
        target.lineTo(t + needleLen * 0.65, -needleLen);
        target.moveTo(t, 0);
        target.lineTo(t + needleLen * 0.65, needleLen);
        target.stroke();
      }
      target.restore();
    };

    const drawLeftArt = (target, primary, secondary) => {
      target.save();
      target.translate(512, 512);

      // 顶部松枝扇形衬底
      drawPineSprig(target, 0, -98, -Math.PI * 0.84, 152, secondary);
      drawPineSprig(target, 0, -98, -Math.PI * 0.68, 124, secondary);
      drawPineSprig(target, 0, -98, -Math.PI * 0.16, 152, secondary);
      drawPineSprig(target, 0, -98, -Math.PI * 0.32, 124, secondary);

      // 交叉双铃铛
      drawBell(target, -56, 22, 0.36, primary, secondary);
      drawBell(target, 56, 22, -0.36, primary, secondary);

      // 顶部丝带结
      target.strokeStyle = primary;
      target.fillStyle = primary;
      target.lineWidth = 6;
      target.beginPath();
      target.moveTo(0, -92);
      target.bezierCurveTo(-76, -154, -98, -68, -14, -84);
      target.moveTo(0, -92);
      target.bezierCurveTo(76, -154, 98, -68, 14, -84);
      target.stroke();

      target.beginPath();
      target.arc(0, -92, 15, 0, Math.PI * 2);
      target.fill();

      // 悦耳铃音星芒
      drawFourPointStar(target, -148, 86, 16, 4, primary);
      drawFourPointStar(target, 148, 86, 16, 4, primary);
      drawFourPointStar(target, 0, 152, 14, 3.5, primary);

      drawArcText(target, 'JINGLE  BELLS', 0, 0, 206, Math.PI * 0.72, Math.PI * 0.28, {
        font: `600 26px ${SERIF_FONT}`,
        fillStyle: primary,
        bottom: true,
      });

      target.restore();
    };

    drawLeftArt(ctx, foilBright, 'rgba(246, 224, 170, 0.54)');
    drawLeftArt(bctx, bumpHigh, bumpMid);
    drawLeftArt(ectx, 'rgba(255, 232, 166, 0.84)', 'rgba(255, 208, 124, 0.34)');
  } else if (faceId === 'bottom') {
    // -Y 底面：复古火漆印章徽记 NOËL · 2026
    const drawBottomArt = (target, primary, secondary) => {
      target.save();
      target.translate(512, 512);
      target.strokeStyle = primary;
      target.fillStyle = primary;

      // 复古花边火漆印章外缘（24 瓣波浪印章边缘）
      target.lineWidth = 5;
      target.beginPath();
      const petals = 24;
      for (let i = 0; i <= petals * 6; i++) {
        const a = (i / (petals * 6)) * Math.PI * 2;
        const r = 198 + Math.sin(a * petals) * 9;
        const px = Math.cos(a) * r;
        const py = Math.sin(a) * r;
        if (i === 0) target.moveTo(px, py);
        else target.lineTo(px, py);
      }
      target.closePath();
      target.stroke();

      target.lineWidth = 2.6;
      target.beginPath();
      target.arc(0, 0, 174, 0, Math.PI * 2);
      target.stroke();

      // 左右月桂叶环弧
      for (const dir of [-1, 1]) {
        for (let i = 0; i < 7; i++) {
          const a = -0.75 + i * 0.25;
          const x = dir * Math.cos(a) * 144;
          const y = Math.sin(a) * 144;
          target.save();
          target.translate(x, y);
          target.rotate(dir * (a + Math.PI * 0.5));
          target.fillStyle = secondary;
          target.beginPath();
          target.ellipse(0, 0, 14, 6, 0, 0, Math.PI * 2);
          target.fill();
          target.restore();
        }
      }

      // 中心典藏字样 NOËL · 2026
      target.fillStyle = primary;
      target.textAlign = 'center';
      target.textBaseline = 'middle';
      target.font = `700 72px ${SERIF_FONT}`;
      target.fillText('NOËL', 0, -24);

      // 精致星芒分隔线
      target.lineWidth = 2.4;
      target.beginPath();
      target.moveTo(-92, 24);
      target.lineTo(-22, 24);
      target.moveTo(22, 24);
      target.lineTo(92, 24);
      target.stroke();
      drawFourPointStar(target, 0, 24, 14, 3.6, primary);

      target.font = `600 42px ${SERIF_FONT}`;
      target.fillText('2026', 0, 74);

      drawArcText(target, 'ÉDITION  D’HIVER', 0, 0, 146, -Math.PI * 0.78, -Math.PI * 0.22, {
        font: `600 20px ${SERIF_FONT}`,
        fillStyle: secondary,
        bottom: false,
      });

      drawCrystalSnowflake(target, 0, -104, 24, {
        strokeStyle: primary,
        fillStyle: primary,
        lineWidth: 2.2,
        detailed: false,
      });

      target.restore();
    };

    drawBottomArt(ctx, foilBright, foilSoft);
    drawBottomArt(bctx, bumpHigh, bumpMid);
    drawBottomArt(ectx, 'rgba(255, 228, 158, 0.78)', 'rgba(255, 206, 120, 0.36)');
  }

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
    emissiveMap: toTexture(emissive.canvas, { srgb: true, anisotropy: 4 }),
  };
}

/**
 * 3) 1024×1024 香槟金菱格暗纹丝绸内壁贴图组（拆开后每一面内侧皆如高定首饰盒）
 */
export function createInnerSilkTextures() {
  const outSize = getPreferredTexSize();
  const albedo = makeScaledCanvas(outSize);
  const bump = makeScaledCanvas(outSize);
  const rough = makeScaledCanvas(outSize);
  const emissive = makeScaledCanvas(outSize);

  const ctx = albedo.ctx;
  const bctx = bump.ctx;
  const rctx = rough.ctx;
  const ectx = emissive.ctx;

  // 深香槟金暖绸渐变底
  const bg = ctx.createRadialGradient(512, 512, 60, 512, 512, 720);
  bg.addColorStop(0, '#5a4326');
  bg.addColorStop(0.55, '#3b2a17');
  bg.addColorStop(1, '#20150b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  bctx.fillStyle = '#505050';
  bctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  rctx.fillStyle = '#7c7c7c';
  rctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 菱格立体绗缝丝绸（Tufted Diamond Quilting）
  const qStep = 128;
  for (let y = -qStep; y <= TEX_SIZE + qStep; y += qStep) {
    for (let x = -qStep; x <= TEX_SIZE + qStep; x += qStep) {
      const cx = x + qStep * 0.5;
      const cy = y + qStep * 0.5;

      // 菱格枕状高光渐变
      const pGrad = ctx.createRadialGradient(cx - 10, cy - 12, 6, cx, cy, qStep * 0.52);
      pGrad.addColorStop(0, 'rgba(255, 228, 174, 0.24)');
      pGrad.addColorStop(0.65, 'rgba(180, 136, 74, 0.08)');
      pGrad.addColorStop(1, 'rgba(16, 10, 4, 0.36)');
      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.moveTo(cx, y);
      ctx.lineTo(x + qStep, cy);
      ctx.lineTo(cx, y + qStep);
      ctx.lineTo(x, cy);
      ctx.closePath();
      ctx.fill();

      // 绗缝压线（bump 凹槽 + 金线）
      ctx.strokeStyle = 'rgba(246, 206, 126, 0.32)';
      ctx.lineWidth = 2;
      ctx.stroke();

      const bGrad = bctx.createRadialGradient(cx, cy, 4, cx, cy, qStep * 0.5);
      bGrad.addColorStop(0, '#dedede');
      bGrad.addColorStop(0.8, '#969696');
      bGrad.addColorStop(1, '#262626');
      bctx.fillStyle = bGrad;
      bctx.beginPath();
      bctx.moveTo(cx, y);
      bctx.lineTo(x + qStep, cy);
      bctx.lineTo(cx, y + qStep);
      bctx.lineTo(x, cy);
      bctx.closePath();
      bctx.fill();

      // 交点微型金珠扣
      for (const [nx, ny] of [
        [cx, y],
        [x, cy],
      ]) {
        ctx.fillStyle = '#f8dfa4';
        ctx.beginPath();
        ctx.arc(nx, ny, 4.5, 0, Math.PI * 2);
        ctx.fill();

        bctx.fillStyle = '#ffffff';
        bctx.beginPath();
        bctx.arc(nx, ny, 5, 0, Math.PI * 2);
        bctx.fill();

        rctx.fillStyle = '#2e2e2e';
        rctx.beginPath();
        rctx.arc(nx, ny, 6, 0, Math.PI * 2);
        rctx.fill();
      }
    }
  }

  // 内壁精致发光雪花星轨纹（Emissive + Gold inlay）
  const drawOrbitRunes = (target, stroke, lw) => {
    target.save();
    target.translate(512, 512);
    target.strokeStyle = stroke;
    target.fillStyle = stroke;
    target.lineWidth = lw;

    // 外镶框
    target.strokeRect(-456, -456, 912, 912);
    target.lineWidth = lw * 0.6;
    target.strokeRect(-436, -436, 872, 872);

    // 同心星轨圆
    for (const r of [146, 248, 344]) {
      target.beginPath();
      target.arc(0, 0, r, 0, Math.PI * 2);
      target.stroke();
    }

    // 8 向星轨射线
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      target.beginPath();
      target.moveTo(Math.cos(a) * 62, Math.sin(a) * 62);
      target.lineTo(Math.cos(a) * 344, Math.sin(a) * 344);
      target.stroke();
      drawFourPointStar(target, Math.cos(a) * 248, Math.sin(a) * 248, 12, 3.2, stroke);
    }

    // 中心魔法雪花锚点
    drawCrystalSnowflake(target, 0, 0, 88, {
      strokeStyle: stroke,
      fillStyle: stroke,
      lineWidth: lw * 1.15,
      detailed: false,
    });

    target.restore();
  };

  drawOrbitRunes(ctx, 'rgba(255, 224, 152, 0.72)', 3.2);
  drawOrbitRunes(ectx, 'rgba(255, 212, 126, 0.85)', 3.6);

  // 中心柔和流光锚点晕
  const anchorGlow = ectx.createRadialGradient(512, 512, 6, 512, 512, 128);
  anchorGlow.addColorStop(0, 'rgba(255, 244, 206, 0.95)');
  anchorGlow.addColorStop(0.4, 'rgba(255, 198, 102, 0.42)');
  anchorGlow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ectx.fillStyle = anchorGlow;
  ectx.beginPath();
  ectx.arc(512, 512, 128, 0, Math.PI * 2);
  ectx.fill();

  return {
    map: toTexture(albedo.canvas, { srgb: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false }),
    roughnessMap: toTexture(rough.canvas, { srgb: false }),
    emissiveMap: toTexture(emissive.canvas, { srgb: true, anisotropy: 4 }),
  };
}

/**
 * 4) 拉丝香槟金缎带织纹 PBR 贴图（供 3D 十字丝带与顶盖 3D 立体蝴蝶结使用）
 */
export function createRibbonTextures() {
  const size = 512;
  const albedo = makeCanvas(size);
  const bump = makeCanvas(size);
  const rough = makeCanvas(size);

  const actx = albedo.ctx;
  const bctx = bump.ctx;
  const rctx = rough.ctx;

  // 缎带横向优雅光泽渐变（边缘金属滚边 + 中心细腻绸面）
  const grad = actx.createLinearGradient(0, 0, 0, size);
  grad.addColorStop(0.0, '#fff7dc');
  grad.addColorStop(0.07, '#ffe6a8');
  grad.addColorStop(0.11, '#c89d54');
  grad.addColorStop(0.16, '#f6e1ad');
  grad.addColorStop(0.5, '#fff4d4');
  grad.addColorStop(0.84, '#f6e1ad');
  grad.addColorStop(0.89, '#c89d54');
  grad.addColorStop(0.93, '#ffe6a8');
  grad.addColorStop(1.0, '#fff7dc');
  actx.fillStyle = grad;
  actx.fillRect(0, 0, size, size);

  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, size, size);

  rctx.fillStyle = '#565656';
  rctx.fillRect(0, 0, size, size);

  // 细密拉丝丝绸斜纹
  for (let y = 0; y < size; y += 4) {
    const isEdge = y < 44 || y > size - 44;
    actx.fillStyle = y % 8 === 0 ? 'rgba(255,255,255,0.09)' : 'rgba(80,50,10,0.06)';
    actx.fillRect(0, y, size, 2);

    bctx.fillStyle = isEdge ? '#e0e0e0' : y % 8 === 0 ? '#9c9c9c' : '#6c6c6c';
    bctx.fillRect(0, y, size, 2);

    rctx.fillStyle = isEdge ? '#282828' : '#626262';
    rctx.fillRect(0, y, size, 4);
  }

  // 丝带横向极细金丝编织
  for (let x = 0; x < size; x += 6) {
    bctx.fillStyle = 'rgba(255,255,255,0.08)';
    bctx.fillRect(x, 48, 2, size - 96);
  }

  return {
    map: toTexture(albedo.canvas, { srgb: true, repeat: true }),
    bumpMap: toTexture(bump.canvas, { srgb: false, repeat: true }),
    roughnessMap: toTexture(rough.canvas, { srgb: false, repeat: true }),
  };
}

/**
 * 5) 底部霜雪魔法星阵光环 1024×1024 贴图
 */
export function createFrostHaloTexture() {
  const { canvas, ctx } = makeScaledCanvas(getPreferredTexSize());
  const cx = 512;
  const cy = 512;

  ctx.clearRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 柔和底盘雾霜光晕
  const rad = ctx.createRadialGradient(cx, cy, 40, cx, cy, 490);
  rad.addColorStop(0, 'rgba(255, 248, 232, 0.24)');
  rad.addColorStop(0.45, 'rgba(235, 224, 198, 0.14)');
  rad.addColorStop(0.78, 'rgba(220, 230, 255, 0.08)');
  rad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = rad;
  ctx.beginPath();
  ctx.arc(cx, cy, 490, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = 'rgba(255, 248, 234, 0.78)';
  ctx.fillStyle = 'rgba(255, 248, 234, 0.85)';

  // 多层同心精密星阵圆环
  const rings = [
    [468, 2.2],
    [452, 4.0],
    [396, 1.8],
    [336, 2.6],
    [226, 2.0],
    [142, 1.6],
  ];
  for (const [r, lw] of rings) {
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 外圈虚线星轨
  ctx.save();
  ctx.setLineDash([12, 14]);
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.arc(0, 0, 424, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 12 向几何霜花瓣与十二芒星阵
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI * 2) / 12;
    ctx.save();
    ctx.rotate(a);

    ctx.lineWidth = i % 2 === 0 ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(0, -142);
    ctx.lineTo(0, -452);
    ctx.stroke();

    // 几何尖拱花瓣
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(0, -226);
    ctx.quadraticCurveTo(44, -296, 0, -396);
    ctx.quadraticCurveTo(-44, -296, 0, -226);
    ctx.stroke();

    // 外圈小冰晶雪花
    if (i % 2 === 0) {
      drawCrystalSnowflake(ctx, 0, -424, 24, {
        strokeStyle: 'rgba(255, 250, 238, 0.92)',
        fillStyle: 'rgba(255, 250, 238, 0.92)',
        lineWidth: 2.0,
        detailed: false,
      });
    } else {
      drawFourPointStar(ctx, 0, -424, 14, 3.6, 'rgba(255, 248, 234, 0.9)');
    }

    ctx.restore();
  }

  // 双重交错六芒星几何框
  for (const offset of [0, Math.PI / 6]) {
    ctx.beginPath();
    for (let i = 0; i <= 6; i++) {
      const a = offset + (i * Math.PI * 2) / 6;
      const px = Math.cos(a) * 336;
      const py = Math.sin(a) * 336;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.lineWidth = 1.8;
    ctx.stroke();
  }

  // 中心大型晶莹雪花核心
  drawCrystalSnowflake(ctx, 0, 0, 128, {
    strokeStyle: 'rgba(255, 250, 236, 0.72)',
    fillStyle: 'rgba(255, 250, 236, 0.78)',
    lineWidth: 3.0,
    detailed: true,
  });

  ctx.restore();

  return toTexture(canvas, { srgb: true, anisotropy: 8 });
}

/**
 * 6) 树顶伯利恒之星十字光学星芒贴图
 */
export function createStarburstTexture() {
  const size = 512;
  const { canvas, ctx } = makeCanvas(size);
  const cx = size / 2;

  ctx.clearRect(0, 0, size, size);

  // 中心柔和光学晕
  const core = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx * 0.62);
  core.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  core.addColorStop(0.14, 'rgba(255, 244, 210, 0.85)');
  core.addColorStop(0.38, 'rgba(255, 212, 130, 0.30)');
  core.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = core;
  ctx.fillRect(0, 0, size, size);

  // 锐利十字光学星芒 + 45° 副星芒
  const drawSpike = (angle, length, width, alpha) => {
    ctx.save();
    ctx.translate(cx, cx);
    ctx.rotate(angle);
    const g = ctx.createLinearGradient(-length, 0, length, 0);
    g.addColorStop(0.0, 'rgba(255, 240, 200, 0)');
    g.addColorStop(0.42, `rgba(255, 245, 216, ${alpha * 0.55})`);
    g.addColorStop(0.5, `rgba(255, 255, 255, ${alpha})`);
    g.addColorStop(0.58, `rgba(255, 245, 216, ${alpha * 0.55})`);
    g.addColorStop(1.0, 'rgba(255, 240, 200, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(0, 0, length, width, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  drawSpike(0, cx * 0.96, 6.5, 0.95);
  drawSpike(Math.PI / 2, cx * 0.96, 6.5, 0.95);
  drawSpike(Math.PI / 4, cx * 0.58, 3.8, 0.58);
  drawSpike(-Math.PI / 4, cx * 0.58, 3.8, 0.58);

  return toTexture(canvas, { srgb: true, anisotropy: 4 });
}

/**
 * 7) 柔和径向暖光辉光 Sprite 贴图
 */
export function createSoftGlowTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  const cx = size / 2;

  const grad = ctx.createRadialGradient(cx, cx, 0, cx, cx, cx);
  grad.addColorStop(0.0, 'rgba(255, 252, 240, 0.95)');
  grad.addColorStop(0.24, 'rgba(255, 224, 156, 0.52)');
  grad.addColorStop(0.58, 'rgba(255, 186, 98, 0.14)');
  grad.addColorStop(1.0, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  return toTexture(canvas, { srgb: true, anisotropy: 4 });
}

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI'];
const DEFAULT_CARD_META = [
  { id: 'front', num: '01', title: '暖夜雪屋', sub: 'WINTER COTTAGE' },
  { id: 'back', num: '02', title: '星空驯鹿', sub: 'STARLIGHT DEER' },
  { id: 'right', num: '03', title: '金箔雪花', sub: 'GILDED SNOWFLAKE' },
  { id: 'left', num: '04', title: '圣诞花环', sub: 'NOËL WREATH' },
  { id: 'top', num: '05', title: '烛火铃铛', sub: 'JINGLE CANDLE' },
  { id: 'bottom', num: '06', title: '圣夜祝福', sub: 'MERRY CHRISTMAS' },
];
const SANS_SERIF_CN = '"Songti SC", "STSong", "Noto Serif SC", "PingFang SC", "Microsoft YaHei UI", Georgia, serif';

/**
 * 绘制 6 张风格统一、克制雅致的圣诞手绘风默认画廊插画卡（在给定窗口区域内绘制）
 */
function drawDefaultChristmasCard(ctx, x, y, w, h, faceIndex) {
  const idx = ((faceIndex % 6) + 6) % 6;
  const meta = DEFAULT_CARD_META[idx];
  const cx = x + w * 0.5;
  const cy = y + h * 0.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();

  // 确定性点星辅助
  let seed = 7919 + idx * 1031;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  const drawSnowDots = (count, maxYRatio = 0.85, alpha = 0.65) => {
    for (let i = 0; i < count; i++) {
      const sx = x + rand() * w;
      const sy = y + rand() * h * maxYRatio;
      const r = 1.2 + rand() * 3.2;
      ctx.fillStyle = `rgba(255, 248, 232, ${(0.22 + rand() * 0.65) * alpha})`;
      ctx.beginPath();
      ctx.arc(sx, sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  };

  const drawPineSilhouette = (px, baseY, treeW, treeH, color, snowColor) => {
    ctx.save();
    ctx.fillStyle = color;
    for (let tier = 0; tier < 3; tier++) {
      const t0 = tier * 0.27;
      const topY = baseY - treeH * (1 - t0);
      const botY = baseY - treeH * (0.48 - t0 * 0.72);
      const halfW = treeW * (0.28 + tier * 0.16);
      ctx.beginPath();
      ctx.moveTo(px, topY);
      ctx.lineTo(px + halfW, botY);
      ctx.lineTo(px - halfW, botY);
      ctx.closePath();
      ctx.fill();
      if (snowColor) {
        ctx.fillStyle = snowColor;
        ctx.beginPath();
        ctx.moveTo(px, topY);
        ctx.lineTo(px + halfW * 0.48, topY + (botY - topY) * 0.42);
        ctx.quadraticCurveTo(px, topY + (botY - topY) * 0.54, px - halfW * 0.48, topY + (botY - topY) * 0.42);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = color;
      }
    }
    ctx.restore();
  };

  if (idx === 0) {
    // 01 正面：暖夜雪屋
    const sky = ctx.createLinearGradient(0, y, 0, y + h);
    sky.addColorStop(0, '#0f1c30');
    sky.addColorStop(0.55, '#1d2f49');
    sky.addColorStop(1, '#303b52');
    ctx.fillStyle = sky;
    ctx.fillRect(x, y, w, h);

    // 月晕与星光
    const moonGlow = ctx.createRadialGradient(x + w * 0.76, y + h * 0.22, 8, x + w * 0.76, y + h * 0.22, 175);
    moonGlow.addColorStop(0, 'rgba(255, 240, 198, 0.78)');
    moonGlow.addColorStop(0.35, 'rgba(244, 210, 146, 0.22)');
    moonGlow.addColorStop(1, 'rgba(244, 210, 146, 0)');
    ctx.fillStyle = moonGlow;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#fff5d8';
    ctx.beginPath();
    ctx.arc(x + w * 0.76, y + h * 0.22, 34, 0, Math.PI * 2);
    ctx.fill();

    drawSnowDots(58, 0.72, 0.7);
    drawFourPointStar(ctx, x + w * 0.22, y + h * 0.18, 16, 4, '#ffe9b2');
    drawFourPointStar(ctx, x + w * 0.44, y + h * 0.13, 11, 3, '#fff3d2');

    // 远景雪丘与松林
    ctx.fillStyle = '#253c4a';
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.74);
    ctx.quadraticCurveTo(x + w * 0.28, y + h * 0.62, x + w * 0.58, y + h * 0.72);
    ctx.quadraticCurveTo(x + w * 0.82, y + h * 0.65, x + w, y + h * 0.74);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();

    drawPineSilhouette(x + w * 0.16, y + h * 0.76, 130, 215, '#13372c', 'rgba(226,238,248,0.65)');
    drawPineSilhouette(x + w * 0.84, y + h * 0.78, 140, 225, '#13372c', 'rgba(226,238,248,0.65)');
    drawPineSilhouette(x + w * 0.29, y + h * 0.73, 92, 150, '#184436', 'rgba(226,238,248,0.55)');

    // 前景柔和雪坡
    const hill = ctx.createLinearGradient(0, y + h * 0.68, 0, y + h);
    hill.addColorStop(0, '#d8e3ef');
    hill.addColorStop(1, '#9fb2c8');
    ctx.fillStyle = hill;
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.76);
    ctx.quadraticCurveTo(cx, y + h * 0.66, x + w, y + h * 0.78);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();

    // 暖光圣诞木屋
    const hx = cx;
    const hy = y + h * 0.74;
    // 烟囱与袅袅白烟
    ctx.fillStyle = '#5e322b';
    ctx.fillRect(hx + 58, hy - 188, 30, 74);
    ctx.fillStyle = 'rgba(240, 244, 252, 0.32)';
    for (const [ox, oy, sr] of [[76, -214, 16], [96, -244, 22], [116, -278, 28]]) {
      ctx.beginPath();
      ctx.arc(hx + ox, hy + oy, sr, 0, Math.PI * 2);
      ctx.fill();
    }
    // 屋身
    ctx.fillStyle = '#5a2d24';
    ctx.fillRect(hx - 118, hy - 116, 236, 124);
    // 暖窗光晕
    const winGlow = ctx.createRadialGradient(hx, hy - 54, 10, hx, hy - 54, 155);
    winGlow.addColorStop(0, 'rgba(255, 206, 114, 0.42)');
    winGlow.addColorStop(1, 'rgba(255, 190, 90, 0)');
    ctx.fillStyle = winGlow;
    ctx.beginPath();
    ctx.arc(hx, hy - 54, 155, 0, Math.PI * 2);
    ctx.fill();
    // 发光暖窗与拱门
    ctx.fillStyle = '#ffcf74';
    ctx.fillRect(hx - 86, hy - 82, 50, 50);
    ctx.fillRect(hx + 36, hy - 82, 50, 50);
    ctx.fillStyle = '#3c1d17';
    ctx.beginPath();
    traceRoundedRect(ctx, hx - 22, hy - 66, 44, 74, [22, 22, 0, 0]);
    ctx.fill();
    // 窗棂
    ctx.strokeStyle = '#663426';
    ctx.lineWidth = 4;
    for (const wx of [hx - 86, hx + 36]) {
      ctx.strokeRect(wx, hy - 82, 50, 50);
      ctx.beginPath();
      ctx.moveTo(wx + 25, hy - 82);
      ctx.lineTo(wx + 25, hy - 32);
      ctx.moveTo(wx, hy - 57);
      ctx.lineTo(wx + 50, hy - 57);
      ctx.stroke();
    }
    // 厚雪屋顶
    ctx.fillStyle = '#edf3fa';
    ctx.beginPath();
    ctx.moveTo(hx, hy - 208);
    ctx.lineTo(hx + 150, hy - 104);
    ctx.lineTo(hx + 132, hy - 94);
    ctx.lineTo(hx, hy - 178);
    ctx.lineTo(hx - 132, hy - 94);
    ctx.lineTo(hx - 150, hy - 104);
    ctx.closePath();
    ctx.fill();
  } else if (idx === 1) {
    // 02 背面：星空驯鹿
    const bg = ctx.createLinearGradient(0, y, 0, y + h);
    bg.addColorStop(0, '#0d192b');
    bg.addColorStop(0.5, '#17344a');
    bg.addColorStop(1, '#263a47');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 柔美极光缎带
    const aur = ctx.createRadialGradient(cx, y + h * 0.3, 40, cx, y + h * 0.34, w * 0.65);
    aur.addColorStop(0, 'rgba(116, 224, 198, 0.28)');
    aur.addColorStop(0.45, 'rgba(84, 168, 224, 0.14)');
    aur.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = aur;
    ctx.fillRect(x, y, w, h);

    drawSnowDots(52, 0.68, 0.72);
    // 弯月与星芒
    ctx.save();
    ctx.translate(x + w * 0.28, y + h * 0.27);
    ctx.fillStyle = '#fae0a2';
    ctx.beginPath();
    ctx.arc(0, 0, 74, -Math.PI * 0.65, Math.PI * 0.62, true);
    ctx.bezierCurveTo(-56, 48, -60, -52, 10, -72);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    drawFourPointStar(ctx, x + w * 0.74, y + h * 0.2, 20, 5, '#ffe7ad');
    drawFourPointStar(ctx, x + w * 0.56, y + h * 0.14, 12, 3, '#fff2d0');
    drawFourPointStar(ctx, x + w * 0.82, y + h * 0.36, 13, 3.2, '#e2f4ff');

    // 跃起金色驯鹿剪影
    ctx.save();
    ctx.translate(cx + 22, cy + 16);
    ctx.scale(1.42, 1.42);
    ctx.fillStyle = '#f2cf84';
    ctx.strokeStyle = '#f2cf84';
    ctx.beginPath();
    ctx.moveTo(-78, 12);
    ctx.bezierCurveTo(-52, -16, 4, -24, 34, -36);
    ctx.bezierCurveTo(46, -54, 52, -78, 62, -92);
    ctx.lineTo(86, -84);
    ctx.quadraticCurveTo(92, -76, 82, -70);
    ctx.lineTo(66, -68);
    ctx.bezierCurveTo(56, -42, 46, -12, 28, 4);
    ctx.bezierCurveTo(-4, 24, -42, 28, -78, 22);
    ctx.closePath();
    ctx.fill();
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(32, -8); ctx.lineTo(64, 18); ctx.lineTo(94, 4);
    ctx.moveTo(22, 0); ctx.lineTo(44, 38); ctx.lineTo(66, 56);
    ctx.moveTo(-58, 16); ctx.lineTo(-96, 48); ctx.lineTo(-124, 54);
    ctx.moveTo(-46, 20); ctx.lineTo(-74, 60); ctx.lineTo(-98, 78);
    ctx.stroke();
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(58, -88); ctx.bezierCurveTo(46, -118, 24, -138, 6, -152);
    ctx.moveTo(42, -114); ctx.lineTo(54, -138);
    ctx.moveTo(26, -132); ctx.lineTo(30, -158);
    ctx.moveTo(64, -90); ctx.bezierCurveTo(66, -118, 82, -138, 100, -148);
    ctx.moveTo(74, -120); ctx.lineTo(68, -144);
    ctx.stroke();
    ctx.restore();

    // 底部远山雪坡与松林
    ctx.fillStyle = '#c8d9e8';
    ctx.beginPath();
    ctx.moveTo(x, y + h * 0.82);
    ctx.quadraticCurveTo(x + w * 0.35, y + h * 0.72, x + w * 0.72, y + h * 0.8);
    ctx.quadraticCurveTo(x + w * 0.88, y + h * 0.76, x + w, y + h * 0.82);
    ctx.lineTo(x + w, y + h);
    ctx.lineTo(x, y + h);
    ctx.closePath();
    ctx.fill();
    drawPineSilhouette(x + w * 0.14, y + h * 0.86, 98, 160, '#12323a', 'rgba(232,244,252,0.55)');
    drawPineSilhouette(x + w * 0.87, y + h * 0.87, 108, 175, '#12323a', 'rgba(232,244,252,0.55)');
  } else if (idx === 2) {
    // 03 右面：金箔雪花
    const bg = ctx.createRadialGradient(cx, cy, 40, cx, cy, w * 0.72);
    bg.addColorStop(0, '#5a1929');
    bg.addColorStop(0.55, '#32101a');
    bg.addColorStop(1, '#1a0a10');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);

    // 同心细金装饰圆环
    ctx.strokeStyle = 'rgba(244, 212, 142, 0.35)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(cx, cy, 315, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244, 212, 142, 0.18)';
    ctx.setLineDash([8, 12]);
    ctx.beginPath();
    ctx.arc(cx, cy, 286, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    drawSnowDots(42, 1.0, 0.45);
    drawCrystalSnowflake(ctx, cx, cy, 215, {
      strokeStyle: '#f5d48a',
      fillStyle: '#f5d48a',
      lineWidth: 7,
      detailed: true,
    });
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3 + Math.PI / 6;
      drawFourPointStar(ctx, cx + Math.cos(a) * 246, cy + Math.sin(a) * 246, 15, 4, '#ffe9b8');
    }
  } else if (idx === 3) {
    // 04 左面：冬青圣诞花环
    const bg = ctx.createRadialGradient(cx, cy, 30, cx, cy, w * 0.72);
    bg.addColorStop(0, '#183d30');
    bg.addColorStop(0.6, '#0f2720');
    bg.addColorStop(1, '#091713');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    drawSnowDots(38, 1.0, 0.4);

    ctx.save();
    ctx.translate(cx, cy);
    // 花环松叶环
    const leafCount = 24;
    for (let i = 0; i < leafCount; i++) {
      const a = (i * Math.PI * 2) / leafCount;
      const rx = Math.cos(a) * 208;
      const ry = Math.sin(a) * 208;
      ctx.save();
      ctx.translate(rx, ry);
      ctx.rotate(a + Math.PI * 0.56);
      ctx.fillStyle = i % 2 === 0 ? '#1f6a47' : '#2a7f56';
      ctx.strokeStyle = 'rgba(244, 214, 146, 0.48)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, -34, 22, 52, 0.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }
    // 圣诞红果簇
    for (let i = 0; i < 10; i++) {
      const a = (i * Math.PI * 2) / 10 + 0.16;
      const bx = Math.cos(a) * 212;
      const by = Math.sin(a) * 212;
      for (const [ox, oy, br] of [[0, 0, 12], [12, 9, 9.5], [-11, 8, 9.5]]) {
        ctx.fillStyle = '#c8233c';
        ctx.beginPath();
        ctx.arc(bx + ox, by + oy, br, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 226, 200, 0.6)';
        ctx.beginPath();
        ctx.arc(bx + ox - 3, by + oy - 3, br * 0.28, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // 顶结金色丝带蝴蝶结
    ctx.fillStyle = '#e7bd67';
    ctx.strokeStyle = '#fff0c4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, 212); ctx.bezierCurveTo(-86, 168, -96, 250, -14, 226); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 212); ctx.bezierCurveTo(86, 168, 96, 250, 14, 226); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 214, 16, 0, Math.PI * 2); ctx.fill();
    // 中心优雅铭文
    ctx.fillStyle = '#f5d996';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `italic 600 46px ${SERIF_FONT}`;
    ctx.fillText('Joyeux', 0, -24);
    ctx.font = `700 58px ${SERIF_FONT}`;
    ctx.fillText('NOËL', 0, 34);
    drawFourPointStar(ctx, 0, -86, 16, 4, '#ffe8b0');
    ctx.restore();
  } else if (idx === 4) {
    // 05 顶面：烛火与圣诞铃铛
    const bg = ctx.createRadialGradient(cx, cy - 30, 30, cx, cy, w * 0.72);
    bg.addColorStop(0, '#5a2d1b');
    bg.addColorStop(0.55, '#2f1610');
    bg.addColorStop(1, '#180c0a');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    drawSnowDots(34, 1.0, 0.45);

    // 暖烛光晕
    const glow = ctx.createRadialGradient(cx, cy - 110, 10, cx, cy - 110, 250);
    glow.addColorStop(0, 'rgba(255, 220, 138, 0.45)');
    glow.addColorStop(0.5, 'rgba(255, 174, 82, 0.12)');
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(x, y, w, h);

    // 精致香槟双铃铛
    const drawGoldBell = (bx, by, tilt) => {
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(tilt);
      const bellGrad = ctx.createLinearGradient(-80, -80, 80, 80);
      bellGrad.addColorStop(0, '#fff0c4');
      bellGrad.addColorStop(0.45, '#e8bc62');
      bellGrad.addColorStop(1, '#9d6d24');
      ctx.fillStyle = bellGrad;
      ctx.strokeStyle = '#fff2ce';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(0, -104);
      ctx.bezierCurveTo(56, -104, 68, -32, 92, 48);
      ctx.quadraticCurveTo(102, 78, 80, 88);
      ctx.quadraticCurveTo(0, 110, -80, 88);
      ctx.quadraticCurveTo(-102, 78, -92, 48);
      ctx.bezierCurveTo(-68, -32, -56, -104, 0, -104);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f5d27e';
      ctx.beginPath();
      ctx.arc(0, 108, 22, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };
    drawGoldBell(cx - 86, cy + 32, 0.34);
    drawGoldBell(cx + 86, cy + 32, -0.34);
    // 顶部丝带结与红果
    ctx.fillStyle = '#c8233c';
    ctx.beginPath(); ctx.ellipse(cx - 58, cy - 110, 56, 26, -0.32, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(cx + 58, cy - 110, 56, 26, 0.32, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f3cc76';
    ctx.beginPath(); ctx.arc(cx, cy - 102, 22, 0, Math.PI * 2); ctx.fill();
    drawFourPointStar(ctx, cx, cy - 220, 22, 5.5, '#ffeab6');
    drawFourPointStar(ctx, cx - 220, cy + 120, 15, 4, '#ffe2a0');
    drawFourPointStar(ctx, cx + 220, cy + 120, 15, 4, '#ffe2a0');
  } else {
    // 06 底面：圣夜典藏祝福卡
    const bg = ctx.createRadialGradient(cx, cy, 30, cx, cy, w * 0.72);
    bg.addColorStop(0, '#3a1826');
    bg.addColorStop(0.6, '#1f0d16');
    bg.addColorStop(1, '#11070d');
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, w, h);
    drawSnowDots(36, 1.0, 0.42);

    // 巴洛克金箔四角卷草
    const pad = 42;
    drawBaroqueCorner(ctx, x + pad, y + pad, 0.85, 0.85, 'rgba(244, 212, 142, 0.72)', 3.6);
    drawBaroqueCorner(ctx, x + w - pad, y + pad, -0.85, 0.85, 'rgba(244, 212, 142, 0.72)', 3.6);
    drawBaroqueCorner(ctx, x + w - pad, y + h - pad, -0.85, -0.85, 'rgba(244, 212, 142, 0.72)', 3.6);
    drawBaroqueCorner(ctx, x + pad, y + h - pad, 0.85, -0.85, 'rgba(244, 212, 142, 0.72)', 3.6);

    // 中央伯利恒星与典藏祝福字样
    drawFourPointStar(ctx, cx, cy - 150, 48, 12, '#f7d88c');
    drawFourPointStar(ctx, cx, cy - 150, 26, 7, '#fff4d4');
    ctx.fillStyle = '#f7da92';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `italic 600 62px ${SERIF_FONT}`;
    ctx.fillText('Merry Christmas', cx, cy - 10);
    ctx.strokeStyle = 'rgba(244, 210, 138, 0.55)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(cx - 170, cy + 56); ctx.lineTo(cx - 26, cy + 56);
    ctx.moveTo(cx + 26, cy + 56); ctx.lineTo(cx + 170, cy + 56);
    ctx.stroke();
    drawFourPointStar(ctx, cx, cy + 56, 13, 3.5, '#f7da92');
    ctx.fillStyle = 'rgba(248, 228, 184, 0.86)';
    ctx.font = `600 30px ${SANS_SERIF_CN}`;
    ctx.fillText('圣夜奇境 · 岁岁安暖', cx, cy + 118);
    ctx.font = `600 22px ${SERIF_FONT}`;
    ctx.fillStyle = 'rgba(232, 198, 132, 0.68)';
    ctx.fillText('NOËL · 2026', cx, cy + 174);
  }

  // 微妙边缘柔光镀膜，增强冬夜插画的高级质感（无水印文字遮挡）
  const rim = ctx.createLinearGradient(x, y, x + w, y + h);
  rim.addColorStop(0, 'rgba(255, 248, 224, 0.12)');
  rim.addColorStop(0.35, 'rgba(255, 248, 224, 0.0)');
  rim.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = rim;
  ctx.fillRect(x, y, w, h);

  ctx.restore();
}

/**
 * 8) 高定画廊装裱相片渲染器（1024×1024）：
 *    - 外圈奶油香槟画廊卡纸边（Passe-partout）+ 极细内金线 + 底部拍立得式寄语区
 *    - 支持 cover（满框智能裁切，竖图自动偏上防裁头）与 contain（完整留白 + 同色柔焦背景）
 *    - imageOrNull 为 null 时绘制 6 张风格统一的圣诞手绘风默认插画卡
 */
export function renderFramedPhotoCanvas(imageOrNull, {
  faceSpec = null,
  faceIndex = 0,
  fitMode = 'cover',
  caption = '',
  size = TEX_SIZE,
} = {}) {
  const { canvas, ctx } = makeCanvas(size);
  const scale = size / TEX_SIZE;
  ctx.save();
  ctx.scale(scale, scale);

  const idx = ((faceIndex % 6) + 6) % 6;
  const meta = DEFAULT_CARD_META[idx];

  // 1. 雅致温润的香槟米色画廊卡纸底（绝不刺眼发白，突出中心照片主角）
  const matGrad = ctx.createLinearGradient(0, 0, TEX_SIZE, TEX_SIZE);
  matGrad.addColorStop(0, '#e8dfd0');
  matGrad.addColorStop(0.55, '#dfd3be');
  matGrad.addColorStop(1, '#d1c1a4');
  ctx.fillStyle = matGrad;
  ctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  // 极淡微丝绸纸纹
  let paperSeed = 4219 + idx * 97;
  const pRand = () => {
    paperSeed = (paperSeed * 16807) % 2147483647;
    return (paperSeed - 1) / 2147483646;
  };
  for (let i = 0; i < 600; i++) {
    const px = pRand() * TEX_SIZE;
    const py = pRand() * TEX_SIZE;
    ctx.fillStyle = pRand() > 0.5 ? 'rgba(255,255,255,0.14)' : 'rgba(130,104,68,0.025)';
    ctx.fillRect(px, py, 2 + pRand() * 5, 1.5);
  }

  // 2. 超大画幅圆角照片开窗区域（约 93% 宽度，让照片成为绝对主角！）
  const winX = 34;
  const winY = 32;
  const winW = TEX_SIZE - winX * 2; // 956
  const winH = 892;
  const winRadius = 18;

  // 照片开窗内容绘制
  const hasImage = Boolean(
    imageOrNull && ((imageOrNull.naturalWidth || imageOrNull.width || 0) > 0) && ((imageOrNull.naturalHeight || imageOrNull.height || 0) > 0)
  );

  ctx.save();
  ctx.beginPath();
  traceRoundedRect(ctx, winX, winY, winW, winH, winRadius);
  ctx.clip();

  if (hasImage) {
    const imgW = imageOrNull.naturalWidth || imageOrNull.width;
    const imgH = imageOrNull.naturalHeight || imageOrNull.height;
    const srcAspect = imgW / imgH;
    const dstAspect = winW / winH;

    // 深暖底色防止透明 PNG 透出杂色
    ctx.fillStyle = '#181310';
    ctx.fillRect(winX, winY, winW, winH);

    if (fitMode === 'contain') {
      // 完整保留全图不裁切：先铺同图柔焦暗底，再居中绘制清晰全图
      let bgW, bgH;
      if (srcAspect > dstAspect) {
        bgH = winH + 56;
        bgW = bgH * srcAspect;
      } else {
        bgW = winW + 56;
        bgH = bgW / srcAspect;
      }
      ctx.save();
      try {
        ctx.filter = 'blur(26px) brightness(0.76) saturate(0.92)';
      } catch {
        // 忽略旧版移动浏览器不支持 ctx.filter 的情况
      }
      ctx.drawImage(imageOrNull, winX + (winW - bgW) * 0.5, winY + (winH - bgH) * 0.5, bgW, bgH);
      ctx.restore();
      ctx.fillStyle = 'rgba(18, 12, 10, 0.22)';
      ctx.fillRect(winX, winY, winW, winH);

      const padInner = 16;
      const maxW = winW - padInner * 2;
      const maxH = winH - padInner * 2;
      let drawW, drawH;
      if (srcAspect > maxW / maxH) {
        drawW = maxW;
        drawH = drawW / srcAspect;
      } else {
        drawH = maxH;
        drawW = drawH * srcAspect;
      }
      const dx = winX + (winW - drawW) * 0.5;
      const dy = winY + (winH - drawH) * 0.5;
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = 24;
      ctx.shadowOffsetY = 6;
      ctx.drawImage(imageOrNull, dx, dy, drawW, drawH);
      ctx.restore();
      ctx.strokeStyle = 'rgba(248, 232, 196, 0.42)';
      ctx.lineWidth = 2;
      ctx.strokeRect(dx, dy, drawW, drawH);
    } else {
      // 智能居中裁切铺满（竖图略偏上聚焦人像头部，不裁头顶）
      let sx = 0, sy = 0, sw = imgW, sh = imgH;
      if (srcAspect > dstAspect) {
        sw = imgH * dstAspect;
        sx = (imgW - sw) * 0.5;
      } else {
        sh = imgW / dstAspect;
        const yBias = srcAspect < dstAspect * 0.85 ? 0.36 : 0.5;
        sy = (imgH - sh) * yBias;
      }
      ctx.drawImage(imageOrNull, sx, sy, sw, sh, winX, winY, winW, winH);
    }
  } else {
    drawDefaultChristmasCard(ctx, winX, winY, winW, winH, idx);
  }

  // 去掉发白反光遮罩，保持照片原汁原味的锐利对比度
  ctx.restore();
  // 精致香槟金圆角极细内镶边
  ctx.save();
  ctx.strokeStyle = 'rgba(202, 162, 90, 0.58)';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  traceRoundedRect(ctx, winX - 1, winY - 1, winW + 2, winH + 2, winRadius + 1);
  ctx.stroke();
  ctx.restore();

  // 3. 极简精致底部留白寄语区
  const footerY = winY + winH + 50;
  const cleanCaption = typeof caption === 'string' ? caption.trim() : '';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (cleanCaption) {
    const fontSize = cleanCaption.length > 16 ? 28 : 34;
    ctx.fillStyle = '#3d2a16';
    ctx.font = `600 ${fontSize}px ${SANS_SERIF_CN}`;
    ctx.fillText(cleanCaption, 512, footerY, 880);
  } else if (hasImage) {
    const numTag = faceIndex < ROMAN_NUMERALS.length
      ? ROMAN_NUMERALS[faceIndex]
      : `NO.${String(faceIndex + 1).padStart(2, '0')}`;
    ctx.fillStyle = '#8a6f46';
    ctx.font = `600 22px ${SERIF_FONT}`;
    ctx.fillText(`✦   ${numTag}  ·  NOËL 2026   ✦`, 512, footerY);
  } else {
    ctx.fillStyle = '#4e3920';
    ctx.font = `600 28px ${SANS_SERIF_CN}`;
    ctx.fillText(`${meta.title}  ·  ${meta.sub}`, 512, footerY);
  }

  ctx.restore();
  return canvas;
}

export function createFramedPhotoTexture(imageOrNull, {
  faceSpec = null,
  faceIndex = 0,
  fitMode = 'cover',
  caption = '',
  size = null,
} = {}) {
  const safeSize = getPreferredTexSize(size);
  const canvas = renderFramedPhotoCanvas(imageOrNull, {
    faceSpec,
    faceIndex,
    fitMode,
    caption,
    size: safeSize,
  });
  return toTexture(canvas, { srgb: true, anisotropy: safeSize >= 1024 ? 8 : 4 });
}

export function createDefaultCardPreviewUrl(faceIndex = 0, size = 256) {
  const canvas = renderFramedPhotoCanvas(null, { faceIndex, size });
  return canvas.toDataURL('image/jpeg', 0.86);
}

/**
 * 9) 悬浮照片卡背面专属：1024×1024 鎏金雪花星纹与 NOËL · 2026 高定烫金透明箔层
 *    与丝绒底纹分层叠加，36 张卡片全局共享 1 套纹理，零额外显存且随双主题平滑过渡！
 */
export function createPhotoCardBackFoilTextures() {
  const outSize = getPreferredTexSize();
  const albedo = makeScaledCanvas(outSize);
  const bump = makeScaledCanvas(outSize);
  const emissive = makeScaledCanvas(outSize);

  const ctx = albedo.ctx;
  const bctx = bump.ctx;
  const ectx = emissive.ctx;

  bctx.fillStyle = '#404040';
  bctx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, TEX_SIZE, TEX_SIZE);

  const drawBackArt = (target, primary, secondary, lw = 4.2) => {
    target.save();
    target.strokeStyle = primary;
    target.fillStyle = primary;

    // 外圈双层精雕细线框
    target.lineWidth = lw;
    target.strokeRect(42, 42, TEX_SIZE - 84, TEX_SIZE - 84);
    target.lineWidth = lw * 0.55;
    target.strokeRect(64, 64, TEX_SIZE - 128, TEX_SIZE - 128);

    // 四角巴洛克卷草角花
    const inset = 74;
    drawBaroqueCorner(target, inset, inset, 0.92, 0.92, primary, lw * 0.85);
    drawBaroqueCorner(target, TEX_SIZE - inset, inset, -0.92, 0.92, primary, lw * 0.85);
    drawBaroqueCorner(target, TEX_SIZE - inset, TEX_SIZE - inset, -0.92, -0.92, primary, lw * 0.85);
    drawBaroqueCorner(target, inset, TEX_SIZE - inset, 0.92, -0.92, primary, lw * 0.85);

    // 中央星座星轨圆环
    target.translate(512, 468);
    target.lineWidth = lw * 0.8;
    target.beginPath();
    target.arc(0, 0, 268, 0, Math.PI * 2);
    target.stroke();

    target.strokeStyle = secondary;
    target.lineWidth = lw * 0.45;
    target.setLineDash([10, 12]);
    target.beginPath();
    target.arc(0, 0, 244, 0, Math.PI * 2);
    target.stroke();
    target.setLineDash([]);

    // 12 向星轨微点与四角星芒
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI * 2) / 12;
      const rx = Math.cos(a) * 256;
      const ry = Math.sin(a) * 256;
      if (i % 3 === 0) {
        drawFourPointStar(target, rx, ry, 14, 3.6, primary);
      } else {
        target.fillStyle = secondary;
        target.beginPath();
        target.arc(rx, ry, 3.4, 0, Math.PI * 2);
        target.fill();
      }
    }

    // 中央大型繁复六角晶莹雪花
    drawCrystalSnowflake(target, 0, 0, 182, {
      strokeStyle: primary,
      fillStyle: primary,
      lineWidth: lw * 1.45,
      detailed: true,
    });

    // 顶部弧形铭文
    drawArcText(target, '✦  GALERIE  D’ÉTOILES  ✦', 0, 0, 312, -Math.PI * 0.78, -Math.PI * 0.22, {
      font: `600 22px ${SERIF_FONT}`,
      fillStyle: secondary,
      bottom: false,
    });

    // 底部典藏印记 NOËL · 2026
    target.fillStyle = primary;
    target.strokeStyle = secondary;
    target.textAlign = 'center';
    target.textBaseline = 'middle';

    target.lineWidth = 2.4;
    target.beginPath();
    target.moveTo(-210, 344);
    target.lineTo(-42, 344);
    target.moveTo(42, 344);
    target.lineTo(210, 344);
    target.stroke();
    drawFourPointStar(target, 0, 344, 14, 3.6, primary);

    target.font = `700 46px ${SERIF_FONT}`;
    target.fillText('NOËL · 2026', 0, 404);
    target.font = `italic 600 24px ${SERIF_FONT}`;
    target.fillStyle = secondary;
    target.fillText('Édition de Minuit', 0, 450);

    target.restore();
  };

  drawBackArt(ctx, '#fff6dc', 'rgba(244, 218, 152, 0.74)', 4.2);
  drawBackArt(bctx, '#f2f2f2', '#b8b8b8', 4.8);
  drawBackArt(ectx, 'rgba(255, 228, 160, 0.68)', 'rgba(255, 206, 126, 0.34)', 3.0);

  return {
    map: toTexture(albedo.canvas, { srgb: true, anisotropy: 8 }),
    bumpMap: toTexture(bump.canvas, { srgb: false, anisotropy: 4 }),
    emissiveMap: toTexture(emissive.canvas, { srgb: true, anisotropy: 4 }),
  };
}

/**
 * 10) 悬浮照片卡专属柔和圆角辉光光环贴图（贴合卡片轮廓的梦幻流光羽化光晕，取代生硬的悬空直条）
 */
export function createCardHaloTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);
  ctx.clearRect(0, 0, size, size);

  // 多层同心圆角矩形高斯羽化光晕，中心挖空略透、边缘柔光四溢
  const layers = [
    { pad: 14, r: 34, alpha: 0.08, blur: 18 },
    { pad: 22, r: 28, alpha: 0.16, blur: 12 },
    { pad: 30, r: 22, alpha: 0.30, blur: 7 },
    { pad: 35, r: 18, alpha: 0.58, blur: 3 },
  ];

  for (const layer of layers) {
    ctx.save();
    ctx.shadowColor = `rgba(255, 244, 210, ${layer.alpha})`;
    ctx.shadowBlur = layer.blur;
    ctx.strokeStyle = `rgba(255, 248, 224, ${layer.alpha})`;
    ctx.lineWidth = 6;
    ctx.beginPath();
    traceRoundedRect(ctx, layer.pad, layer.pad, size - layer.pad * 2, size - layer.pad * 2, layer.r);
    ctx.stroke();
    ctx.restore();
  }

  // 四个角落点缀极其细腻的星芒微光
  const cPad = 36;
  const corners = [
    [cPad, cPad],
    [size - cPad, cPad],
    [size - cPad, size - cPad],
    [cPad, size - cPad],
  ];
  for (const [cx, cy] of corners) {
    drawFourPointStar(ctx, cx, cy, 18, 3.2, 'rgba(255, 252, 236, 0.72)');
  }

  return toTexture(canvas, { srgb: true, anisotropy: 4 });
}

/**
 * 11) 圣诞冷杉树冠程序化松针织理 PBR 贴图组（512×512 无缝平铺）
 *     - albedo: 中性明暗松针簇（供 firMat.color 平滑染成红金深翠 <-> 极光冰青）
 *     - bumpMap: 层次分明的向下羽状针叶凹凸
 *     - roughnessMap: 松针尖端微哑光与叶隙微润对比
 */
export function createFirNeedleTextures() {
  const size = 512;
  const albedo = makeCanvas(size);
  const bump = makeCanvas(size);
  const rough = makeCanvas(size);

  const actx = albedo.ctx;
  const bctx = bump.ctx;
  const rctx = rough.ctx;

  actx.fillStyle = '#c6c6c6';
  actx.fillRect(0, 0, size, size);
  bctx.fillStyle = '#5c5c5c';
  bctx.fillRect(0, 0, size, size);
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, size, size);

  let seed = 31337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  actx.lineCap = 'round';
  bctx.lineCap = 'round';
  rctx.lineCap = 'round';

  // 绘制约 1800 根向下辐射的羽状松针簇（边界环绕平铺，无缝无接缝）
  for (let i = 0; i < 1800; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 12 + rand() * 24;
    const spread = (rand() - 0.5) * 0.92;
    const angle = Math.PI * 0.5 + spread;
    const dx = Math.cos(angle) * len;
    const dy = Math.sin(angle) * len;
    const lw = 1.4 + rand() * 1.8;

    const shade = 148 + Math.floor(rand() * 98);
    const bumpVal = 120 + Math.floor(rand() * 125);
    const roughVal = 160 + Math.floor(rand() * 68);

    const aStroke = `rgba(${shade}, ${Math.min(255, shade + 10)}, ${shade}, 0.62)`;
    const bStroke = `rgb(${bumpVal}, ${bumpVal}, ${bumpVal})`;
    const rStroke = `rgb(${roughVal}, ${roughVal}, ${roughVal})`;

    for (const ox of [-size, 0, size]) {
      const sx = x + ox;
      if (sx + len < 0 || sx - len > size) continue;
      for (const oy of [-size, 0, size]) {
        const sy = y + oy;
        if (sy + len < 0 || sy - len > size) continue;

        actx.strokeStyle = aStroke;
        actx.lineWidth = lw;
        actx.beginPath();
        actx.moveTo(sx, sy);
        actx.lineTo(sx + dx, sy + dy);
        actx.stroke();

        bctx.strokeStyle = bStroke;
        bctx.lineWidth = lw * 1.1;
        bctx.beginPath();
        bctx.moveTo(sx, sy);
        bctx.lineTo(sx + dx, sy + dy);
        bctx.stroke();

        rctx.strokeStyle = rStroke;
        rctx.lineWidth = lw;
        rctx.beginPath();
        rctx.moveTo(sx, sy);
        rctx.lineTo(sx + dx, sy + dy);
        rctx.stroke();
      }
    }
  }

  const wrapAniso = { srgb: true, repeat: true, anisotropy: 4 };
  const map = toTexture(albedo.canvas, wrapAniso);
  const bumpMap = toTexture(bump.canvas, { srgb: false, repeat: true, anisotropy: 4 });
  const roughnessMap = toTexture(rough.canvas, { srgb: false, repeat: true, anisotropy: 4 });
  map.repeat.set(4, 2);
  bumpMap.repeat.set(4, 2);
  roughnessMap.repeat.set(4, 2);

  return { map, bumpMap, roughnessMap };
}

/**
 * 12) 树下迷你红白金螺旋圣诞糖果拐杖（Candy Cane）贴图（256×256 无缝斜纹）
 */
export function createCandyCaneTexture() {
  const size = 256;
  const { canvas, ctx } = makeCanvas(size);

  ctx.fillStyle = '#ece6da';
  ctx.fillRect(0, 0, size, size);

  ctx.save();
  ctx.translate(size * 0.5, size * 0.5);
  ctx.rotate(-Math.PI / 4);
  const span = size * 2;
  const step = 42;
  for (let x = -span; x < span; x += step) {
    ctx.fillStyle = '#be1e38';
    ctx.fillRect(x, -span, 18, span * 2);
    ctx.fillStyle = '#d9b15e';
    ctx.fillRect(x + 21, -span, 4, span * 2);
  }
  ctx.restore();

  const tex = toTexture(canvas, { srgb: true, repeat: true, anisotropy: 4 });
  tex.repeat.set(2, 4);
  return tex;
}
