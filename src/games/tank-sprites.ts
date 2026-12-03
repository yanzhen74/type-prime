/**
 * 坦克大战精灵库（视觉复刻 FC/NES《Battle City》）。
 *
 * 全部为纯 Canvas2D 绘制函数（注入 ctx + 几何 + 动画相位），不持状态、不读主题，
 * 便于脱离游戏单测。配色属「游戏世界标识色」（沿用僵尸 ZOMBIE_PALETTE 先例），
 * 三主题下恒定——砖的橙红、钢的银白、水的蓝、玩家的金黄、敌军的银灰、鹰徽的白
 * 都是《Battle City》的标志性世界色，不随版面色（pal.board/ink）变化。
 *
 * 设计网格：坦克与基地按 16×16 归一化网格绘制（u = size/16），再缩放到单元格像素，
 * 保证任意 cellSize 下比例一致、像素锐利。地形砖缝按绝对像素对齐，相邻瓦片无缝拼接。
 */

import type { TankDirection, TankItemKind, TankKind } from '../core/types.js';

/** 《Battle City》世界色板（NES 调色板近似值，恒定不随主题） */
export const BC = {
  // 砖墙：橙红砖面 + 暗红砖缝 + 浅橙顶高光（running-bond 错缝砌法）
  brickFace: '#c84c0c',
  brickHi: '#f8a848',
  brickMortar: '#5c1c00',
  // 钢墙：银白四瓣倒角钢板 + 铆钉
  steelHi: '#fcfcfc',
  steelFace: '#bcbcbc',
  steelLo: '#636363',
  steelRivet: '#8c8c8c',
  // 水域：深蓝底 + 浅蓝波 + 白色浪尖
  waterDeep: '#0058f8',
  waterMid: '#3cbcfc',
  waterFoam: '#fcfcfc',
  // 基地鹰徽：白羽 + 银灰阴影 + 黑龛
  eagleHi: '#fcfcfc',
  eagleMid: '#bcbcbc',
  eagleLo: '#636363',
  eagleNiche: '#101010',
  eagleBeak: '#f8b800',
  // 玩家坦克（1P 金黄）
  playerHull: '#e8a020',
  playerHi: '#f8e0a0',
  playerLo: '#985800',
  playerTread: '#5c3600',
  playerPad: '#c87820',
  playerTurret: '#f8c848',
  // 敌军坦克（银灰）
  enemyHull: '#bcbcbc',
  enemyHi: '#fcfcfc',
  enemyLo: '#636363',
  enemyTread: '#3a3a3a',
  enemyPad: '#8c8c8c',
  enemyTurret: '#d8d8d8',
  // 装甲坦克按剩余段变色（绿→黄→红，原版受击变色）
  armorGreen: '#00a800',
  armorGreenHi: '#58f898',
  armorGreenLo: '#005800',
  armorYellow: '#f8b800',
  armorYellowHi: '#fce4a0',
  armorYellowLo: '#a86800',
  armorRed: '#e45c10',
  armorRedHi: '#fc9838',
  armorRedLo: '#881400',
  // 弹丸 / 导弹 / 爆炸
  bulletCore: '#fcfcfc',
  bulletEdge: '#bcbcbc',
  missileBody: '#f8b800',
  missileHi: '#fce4a0',
  missileFin: '#e45c10',
  missileFlame: '#fc7460',
  dud: '#7c7c7c',
  boomWhite: '#fcfcfc',
  boomYellow: '#f8d878',
  boomOrange: '#f87858',
  boomRed: '#d82800',
  spawnStar: '#fcfcfc',
  spawnStarCore: '#f8d878',
  // 道具
  itemBox: '#fcfcfc',
  itemBoxEdge: '#d82800',
  itemStar: '#f8b800',
  itemHelmet: '#3cbcfc',
  itemShovel: '#bcbcbc',
  itemTank: '#00a800',
  itemInk: '#101010',
} as const;

/** 坦克履带/车体配色组 */
export interface TankSkin {
  hull: string;
  hi: string;
  lo: string;
  tread: string;
  pad: string;
  turret: string;
}

/** 玩家金黄履带坦克 */
export const PLAYER_SKIN: TankSkin = {
  hull: BC.playerHull,
  hi: BC.playerHi,
  lo: BC.playerLo,
  tread: BC.playerTread,
  pad: BC.playerPad,
  turret: BC.playerTurret,
};

/** 敌军银灰履带坦克 */
export const ENEMY_SKIN: TankSkin = {
  hull: BC.enemyHull,
  hi: BC.enemyHi,
  lo: BC.enemyLo,
  tread: BC.enemyTread,
  pad: BC.enemyPad,
  turret: BC.enemyTurret,
};

/** 装甲坦克按剩余段取色（绿 3 → 黄 2 → 红 1，受击降级一目了然） */
export function armorSkin(segmentsRemaining: number): TankSkin {
  if (segmentsRemaining >= 3) {
    return {
      hull: BC.armorGreen,
      hi: BC.armorGreenHi,
      lo: BC.armorGreenLo,
      tread: BC.enemyTread,
      pad: BC.enemyPad,
      turret: BC.armorGreenHi,
    };
  }
  if (segmentsRemaining === 2) {
    return {
      hull: BC.armorYellow,
      hi: BC.armorYellowHi,
      lo: BC.armorYellowLo,
      tread: BC.enemyTread,
      pad: BC.enemyPad,
      turret: BC.armorYellowHi,
    };
  }
  return {
    hull: BC.armorRed,
    hi: BC.armorRedHi,
    lo: BC.armorRedLo,
    tread: BC.enemyTread,
    pad: BC.enemyPad,
    turret: BC.armorRedHi,
  };
}

/** 携道具敌坦克的红色闪烁皮肤（原版携道具坦克红白交替闪烁） */
export const CARRIER_SKIN: TankSkin = {
  hull: BC.boomRed,
  hi: BC.boomOrange,
  lo: '#7c0000',
  tread: BC.enemyTread,
  pad: BC.enemyPad,
  turret: BC.boomOrange,
};

/** 方向 → 旋转角（默认朝上绘制，旋转到目标朝向） */
const DIR_ANGLE: Record<TankDirection, number> = {
  up: 0,
  right: Math.PI / 2,
  down: Math.PI,
  left: -Math.PI / 2,
};

// ── 绘制助手 ─────────────────────────────────────────────────────────────────

/** 实心矩形（像素锐利，调用方保证整数坐标） */
function rect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, w, h);
}

/** 多边形填充 */
function poly(ctx: CanvasRenderingContext2D, pts: [number, number][], color: string): void {
  if (pts.length < 3) return;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.fill();
}

/** 实心圆 */
function disc(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.max(0.1, r), 0, Math.PI * 2);
  ctx.fill();
}

/**
 * 倒角钢板：左上亮边 + 右下暗边 + 中央铆钉，营造金属立体感。
 * 用于钢墙四瓣与基地龛边框。
 */
function bevelPlate(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  s: number,
  hi: string,
  face: string,
  lo: string,
  rivet?: string
): void {
  const e = Math.max(1, s * 0.16);
  rect(ctx, x, y, s, s, face);
  rect(ctx, x, y, s, e, hi); // 顶亮边
  rect(ctx, x, y, e, s, hi); // 左亮边
  rect(ctx, x, y + s - e, s, e, lo); // 底暗边
  rect(ctx, x + s - e, y, e, s, lo); // 右暗边
  if (rivet) {
    const r = Math.max(0.6, s * 0.09);
    disc(ctx, x + s / 2, y + s / 2, r, rivet);
  }
}

// ── 地形瓦片 ─────────────────────────────────────────────────────────────────

/**
 * 砖墙：running-bond 错缝砌法（砖宽 size/2、砖高 size/4，隔行错半砖）。
 * 砖缝按绝对像素对齐 → 相邻砖瓦片无缝拼接。已破坏象限用版面色（空地底）覆盖。
 * @param damage 四象限破坏标记 [左上, 右上, 左下, 右下]
 * @param boardColor 空地底色（破坏缺口填充，随主题）
 */
export function drawBrickTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  damage: [boolean, boolean, boolean, boolean] | undefined,
  boardColor: string
): void {
  const bw = size / 2;
  const bh = size / 4;
  const gap = Math.max(0.5, size / 40);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  rect(ctx, x, y, size, size, BC.brickMortar);
  const row0 = Math.floor(y / bh);
  for (let ri = row0; ri * bh < y + size; ri++) {
    const ry = ri * bh;
    const off = (((ri % 2) + 2) % 2) * (bw / 2);
    const col0 = Math.floor((x - off) / bw);
    for (let ci = col0; ci * bw + off < x + size; ci++) {
      const rx = ci * bw + off;
      rect(ctx, rx + gap, ry + gap, bw - gap * 2, bh - gap * 2, BC.brickFace);
      rect(ctx, rx + gap, ry + gap, bw - gap * 2, gap, BC.brickHi); // 砖顶高光
    }
  }
  ctx.restore();
  if (damage) {
    const hs = size / 2;
    if (damage[0]) rect(ctx, x, y, hs, hs, boardColor);
    if (damage[1]) rect(ctx, x + hs, y, hs, hs, boardColor);
    if (damage[2]) rect(ctx, x, y + hs, hs, hs, boardColor);
    if (damage[3]) rect(ctx, x + hs, y + hs, hs, hs, boardColor);
  }
}

/** 钢墙：四瓣倒角钢板 + 铆钉（仅火力 ≥4 可破的坚硬掩体） */
export function drawSteelTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  const hs = size / 2;
  const pad = Math.max(0.5, size / 64);
  bevelPlate(
    ctx,
    x + pad,
    y + pad,
    hs - pad * 2,
    BC.steelHi,
    BC.steelFace,
    BC.steelLo,
    BC.steelRivet
  );
  bevelPlate(
    ctx,
    x + hs + pad,
    y + pad,
    hs - pad * 2,
    BC.steelHi,
    BC.steelFace,
    BC.steelLo,
    BC.steelRivet
  );
  bevelPlate(
    ctx,
    x + pad,
    y + hs + pad,
    hs - pad * 2,
    BC.steelHi,
    BC.steelFace,
    BC.steelLo,
    BC.steelRivet
  );
  bevelPlate(
    ctx,
    x + hs + pad,
    y + hs + pad,
    hs - pad * 2,
    BC.steelHi,
    BC.steelFace,
    BC.steelLo,
    BC.steelRivet
  );
}

/** 水域底色（静态层）：深蓝 + 浅蓝横带 */
export function drawWaterBase(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number
): void {
  rect(ctx, x, y, size, size, BC.waterDeep);
  const band = size / 4;
  for (let i = 0; i < 4; i += 2) {
    rect(ctx, x, y + i * band, size, band, BC.waterMid);
  }
}

/**
 * 水面浪尖（动态层，两帧动画）：白色波形横纹随 frame 左右错位，
 * 复刻原版水面闪烁。frame 由 frameNow 周期取 0/1。
 */
export function drawWaterWaves(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  frame: 0 | 1
): void {
  const u = size / 16;
  const shift = frame === 0 ? 0 : u * 2;
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, size, size);
  ctx.clip();
  ctx.fillStyle = BC.waterFoam;
  for (let row = 0; row < 4; row++) {
    const wy = y + row * (size / 4) + u;
    for (let cx = x - shift; cx < x + size; cx += u * 4) {
      // 一段波浪：两个小峰
      ctx.fillRect(cx + u, wy, u * 1.5, u * 0.8);
      ctx.fillRect(cx + u * 2.5, wy + u * 0.6, u * 1.2, u * 0.8);
    }
  }
  ctx.restore();
}

/**
 * 基地鹰徽（《Battle City》大本营）：黑龛内白色展翅雄鹰 + 底座。
 * destroyed=true 时绘制残破旗标（基地沦陷）。按 16×16 归一化网格。
 */
export function drawBaseTile(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  destroyed: boolean
): void {
  const u = size / 16;
  const px = (gx: number): number => x + gx * u;
  const py = (gy: number): number => y + gy * u;
  // 黑龛 + 银灰倒角边框
  rect(ctx, x, y, size, size, BC.eagleNiche);
  const e = Math.max(1, u);
  rect(ctx, x, y, size, e, BC.eagleLo);
  rect(ctx, x, y + size - e, size, e, BC.eagleLo);
  rect(ctx, x, y, e, size, BC.eagleLo);
  rect(ctx, x + size - e, y, e, size, BC.eagleLo);

  if (destroyed) {
    // 残破旗标：倾斜旗杆 + 破旗 + 瓦砾
    rect(ctx, px(7), py(3), u, u * 11, BC.eagleMid); // 旗杆
    poly(
      ctx,
      [
        [px(8), py(3)],
        [px(13), py(4.5)],
        [px(11), py(6)],
        [px(13), py(7.5)],
        [px(8), py(7)],
      ],
      BC.eagleLo
    ); // 破旗
    poly(
      ctx,
      [
        [px(3), py(14)],
        [px(6), py(11)],
        [px(8), py(14)],
        [px(10), py(12)],
        [px(13), py(14)],
      ],
      BC.eagleLo
    ); // 瓦砾
    return;
  }

  // 展翅雄鹰（白羽 + 银灰阴影），对称
  // 左翼
  poly(
    ctx,
    [
      [px(7), py(6)],
      [px(1.5), py(2.5)],
      [px(2.5), py(6)],
      [px(4), py(5)],
      [px(5), py(8)],
      [px(7), py(8.5)],
    ],
    BC.eagleMid
  );
  // 右翼（镜像）
  poly(
    ctx,
    [
      [px(9), py(6)],
      [px(14.5), py(2.5)],
      [px(13.5), py(6)],
      [px(12), py(5)],
      [px(11), py(8)],
      [px(9), py(8.5)],
    ],
    BC.eagleMid
  );
  // 翼尖白羽高光
  poly(
    ctx,
    [
      [px(7), py(6)],
      [px(2), py(3)],
      [px(3), py(5.5)],
      [px(6), py(7.5)],
    ],
    BC.eagleHi
  );
  poly(
    ctx,
    [
      [px(9), py(6)],
      [px(14), py(3)],
      [px(13), py(5.5)],
      [px(10), py(7.5)],
    ],
    BC.eagleHi
  );
  // 躯干
  poly(
    ctx,
    [
      [px(6.5), py(5)],
      [px(9.5), py(5)],
      [px(9), py(11)],
      [px(7), py(11)],
    ],
    BC.eagleHi
  );
  rect(ctx, px(7.4), py(6), u * 1.2, u * 4, BC.eagleMid); // 胸羽阴影
  // 头 + 喙
  disc(ctx, px(8), py(3.6), u * 1.5, BC.eagleHi);
  poly(
    ctx,
    [
      [px(8), py(4.2)],
      [px(9.4), py(4.8)],
      [px(8), py(5.4)],
    ],
    BC.eagleBeak
  );
  disc(ctx, px(7.4), py(3.3), u * 0.35, BC.eagleNiche); // 眼
  // 尾羽
  poly(
    ctx,
    [
      [px(7), py(11)],
      [px(5), py(14)],
      [px(8), py(12.6)],
      [px(11), py(14)],
      [px(9), py(11)],
    ],
    BC.eagleMid
  );
  // 底座
  rect(ctx, px(4), py(14), u * 8, u * 1.6, BC.eagleLo);
  rect(ctx, px(4), py(14), u * 8, u * 0.5, BC.eagleMid);
}

// ── 坦克 ─────────────────────────────────────────────────────────────────────

/**
 * 履带坦克（《Battle City》造型）：两侧履带 + 中央车体 + 炮塔 + 炮管。
 * 默认朝上绘制，按 dir 旋转。treadOffset 驱动履带滚动动画（移动时递增）。
 * flashWhite 受击白闪；携道具闪烁由调用方换 CARRIER_SKIN 实现。
 * @param cx,cy 坦克中心像素坐标
 */
export function drawTank(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: TankDirection,
  skin: TankSkin,
  treadOffset: number,
  flashWhite: boolean
): void {
  const u = size / 16;
  const hull = flashWhite ? BC.bulletCore : skin.hull;
  const hi = flashWhite ? BC.bulletCore : skin.hi;
  const lo = flashWhite ? BC.bulletEdge : skin.lo;
  const turret = flashWhite ? BC.bulletCore : skin.turret;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(DIR_ANGLE[dir]);
  // 局部坐标：中心原点， spanning -8u..8u，朝上（-y）为炮口

  // ── 履带（左右两条，含滚动履带板）──
  const treadW = u * 3.4;
  const treadTop = -u * 7;
  const treadH = u * 14;
  for (const side of [-1, 1]) {
    const tx = side === -1 ? -u * 8 : u * 8 - treadW;
    rect(ctx, tx, treadTop, treadW, treadH, skin.tread);
    // 履带板：横向亮条，随 treadOffset 滚动
    const padH = u * 1.1;
    const spacing = u * 2.2;
    const off = ((treadOffset % spacing) + spacing) % spacing;
    ctx.save();
    ctx.beginPath();
    ctx.rect(tx, treadTop, treadW, treadH);
    ctx.clip();
    for (let py = treadTop - spacing + off; py < treadTop + treadH; py += spacing) {
      rect(ctx, tx + u * 0.3, py, treadW - u * 0.6, padH, flashWhite ? BC.bulletEdge : skin.pad);
    }
    ctx.restore();
    // 履带内外侧暗边
    rect(ctx, side === -1 ? tx + treadW - u * 0.4 : tx, treadTop, u * 0.4, treadH, skin.lo);
  }

  // ── 车体（中央，倒角立体）──
  const hx = -u * 4.6;
  const hy = -u * 6;
  const hw = u * 9.2;
  const hh = u * 12;
  rect(ctx, hx, hy, hw, hh, hull);
  rect(ctx, hx, hy, hw, u * 0.9, hi); // 顶高光
  rect(ctx, hx, hy, u * 0.9, hh, hi); // 左高光
  rect(ctx, hx, hy + hh - u * 0.9, hw, u * 0.9, lo); // 底阴影
  rect(ctx, hx + hw - u * 0.9, hy, u * 0.9, hh, lo); // 右阴影

  // ── 炮管（朝上，含炮口制退器）──
  const barrelW = u * 1.8;
  rect(ctx, -barrelW / 2, -u * 8, barrelW, u * 6.5, turret);
  rect(ctx, -barrelW / 2, -u * 8, barrelW * 0.4, u * 6.5, hi); // 炮管高光
  rect(ctx, -u * 1.4, -u * 8, u * 2.8, u * 1.4, lo); // 炮口制退器
  rect(ctx, -u * 1.4, -u * 8, u * 2.8, u * 0.5, hi);

  // ── 炮塔（圆角方块 + 圆形舱盖）──
  const ts = u * 5.2;
  const tx0 = -ts / 2;
  const ty0 = -ts / 2 + u * 0.6;
  rect(ctx, tx0, ty0, ts, ts, turret);
  rect(ctx, tx0, ty0, ts, u * 0.8, hi);
  rect(ctx, tx0, ty0, u * 0.8, ts, hi);
  rect(ctx, tx0, ty0 + ts - u * 0.8, ts, u * 0.8, lo);
  rect(ctx, tx0 + ts - u * 0.8, ty0, u * 0.8, ts, lo);
  disc(ctx, 0, ty0 + ts / 2, u * 1.5, lo); // 舱盖
  disc(ctx, -u * 0.3, ty0 + ts / 2 - u * 0.3, u * 0.7, hi); // 舱盖高光

  ctx.restore();
}

/**
 * 无敌护盾（《Battle City》出生保护 / Helmet 道具）：绕坦克旋转的双弧光环，
 * 随 now 转动并闪烁，区别于携道具的红色闪烁（语义不撞）。
 */
export function drawShield(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  now: number
): void {
  const r = size * 0.6;
  const rot = (now / 240) % (Math.PI * 2);
  const flick = Math.floor(now / 90) % 2 === 0;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot);
  ctx.strokeStyle = flick ? BC.spawnStar : BC.waterMid;
  ctx.lineWidth = Math.max(1.5, size * 0.055);
  for (let i = 0; i < 2; i++) {
    ctx.beginPath();
    ctx.arc(0, 0, r, i * Math.PI, i * Math.PI + Math.PI * 0.72);
    ctx.stroke();
  }
  ctx.restore();
}

// ── 弹丸 ─────────────────────────────────────────────────────────────────────

/**
 * 直线炮弹（《Battle City》小子弹）：沿飞行方向的亮芯胶囊 + 暗边 + 微光尾迹。
 * 玩家弹金白、敌弹银白；哑弹灰。
 */
export function drawBullet(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: TankDirection,
  owner: 'player' | 'enemy',
  miss: boolean
): void {
  const u = size / 16;
  const core = miss ? BC.dud : BC.bulletCore;
  const edge = miss ? '#4a4a4a' : owner === 'player' ? BC.playerHi : BC.bulletEdge;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(DIR_ANGLE[dir]);
  // 尾迹（向后淡出）
  ctx.fillStyle = miss ? 'rgba(124,124,124,0.25)' : 'rgba(252,252,252,0.22)';
  ctx.fillRect(-u * 0.7, u * 0.5, u * 1.4, u * 3);
  // 弹体（朝上飞，-y 为前）
  rect(ctx, -u * 1.1, -u * 2, u * 2.2, u * 3.4, edge);
  rect(ctx, -u * 0.7, -u * 2.2, u * 1.4, u * 2.6, core);
  disc(ctx, 0, -u * 1.8, u * 0.7, core); // 亮尖
  ctx.restore();
}

/**
 * 拐弯导弹（玩家独有）：弹体 + 尾翼 + 尾焰，沿当前航向绘制。
 * 终结导弹（isFinisher）更大更亮、尾焰更长，预示必杀。
 */
export function drawMissile(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  dir: TankDirection,
  isFinisher: boolean,
  now: number
): void {
  const u = (size / 16) * (isFinisher ? 1.25 : 1);
  const flick = Math.floor(now / 60) % 2 === 0;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(DIR_ANGLE[dir]);
  // 尾焰（向后，-y 为前 → 尾焰在 +y）
  const flameLen = (isFinisher ? 6 : 4) * u * (flick ? 1 : 0.7);
  poly(
    ctx,
    [
      [-u * 0.9, u * 2],
      [0, u * 2 + flameLen],
      [u * 0.9, u * 2],
    ],
    flick ? BC.boomYellow : BC.missileFlame
  );
  poly(
    ctx,
    [
      [-u * 0.45, u * 2],
      [0, u * 2 + flameLen * 0.6],
      [u * 0.45, u * 2],
    ],
    BC.boomWhite
  );
  // 尾翼
  poly(
    ctx,
    [
      [-u * 0.8, u * 1.2],
      [-u * 2, u * 2.4],
      [-u * 0.8, u * 2.2],
    ],
    BC.missileFin
  );
  poly(
    ctx,
    [
      [u * 0.8, u * 1.2],
      [u * 2, u * 2.4],
      [u * 0.8, u * 2.2],
    ],
    BC.missileFin
  );
  // 弹体
  rect(ctx, -u * 0.9, -u * 2.4, u * 1.8, u * 4.4, BC.missileBody);
  rect(ctx, -u * 0.9, -u * 2.4, u * 0.6, u * 4.4, BC.missileHi);
  // 弹头（三角）
  poly(
    ctx,
    [
      [-u * 0.9, -u * 2.4],
      [0, -u * 4],
      [u * 0.9, -u * 2.4],
    ],
    BC.missileHi
  );
  if (isFinisher) disc(ctx, 0, -u * 1, u * 0.5, BC.boomWhite); // 必杀亮芯
  ctx.restore();
}

// ── 动画特效 ─────────────────────────────────────────────────────────────────

/**
 * 出生星（《Battle City》敌坦克出场闪烁星）：四角星芒随 t 扩张收缩。
 * t∈[0,1]：0→0.5 扩张、0.5→1 收缩，复刻原版三帧出生动画。
 */
export function drawSpawnStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  t: number
): void {
  const phase = t < 0.5 ? t / 0.5 : (1 - t) / 0.5; // 0→1→0
  const r = size * (0.18 + 0.42 * phase);
  const inner = r * 0.34;
  ctx.save();
  ctx.translate(cx, cy);
  // 四角星芒（上下左右 + 对角）
  const star = (rad: number, inn: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI / 4) * i - Math.PI / 2;
      const rr = i % 2 === 0 ? rad : inn;
      const xx = Math.cos(ang) * rr;
      const yy = Math.sin(ang) * rr;
      if (i === 0) ctx.moveTo(xx, yy);
      else ctx.lineTo(xx, yy);
    }
    ctx.closePath();
    ctx.fill();
  };
  star(r, inner, BC.spawnStar);
  star(r * 0.6, inner * 0.6, BC.spawnStarCore);
  disc(ctx, 0, 0, inner * 0.7, BC.boomWhite);
  ctx.restore();
}

/**
 * 爆炸（《Battle City》两帧爆炸）：t∈[0,1]，先小白爆 → 大黄橙爆 → 红散。
 * 用于击毁 / 玩家被击 / 基地沦陷。
 */
export function drawExplosion(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  t: number
): void {
  const r = size * (0.2 + 0.55 * Math.sin(Math.min(1, t) * Math.PI));
  ctx.save();
  ctx.translate(cx, cy);
  if (t < 0.34) {
    // 第一帧：小爆（白芯 + 黄瓣）
    disc(ctx, 0, 0, r * 0.7, BC.boomYellow);
    disc(ctx, 0, 0, r * 0.4, BC.boomWhite);
  } else if (t < 0.72) {
    // 第二帧：大爆（橙红瓣 + 黄芯）
    for (let i = 0; i < 8; i++) {
      const ang = (Math.PI / 4) * i;
      disc(ctx, Math.cos(ang) * r * 0.6, Math.sin(ang) * r * 0.6, r * 0.42, BC.boomOrange);
    }
    disc(ctx, 0, 0, r * 0.72, BC.boomYellow);
    disc(ctx, 0, 0, r * 0.4, BC.boomWhite);
  } else {
    // 消散：红环 + 残焰
    const fade = 1 - (t - 0.72) / 0.28;
    ctx.globalAlpha = Math.max(0, fade);
    for (let i = 0; i < 6; i++) {
      const ang = (Math.PI / 3) * i + t;
      disc(ctx, Math.cos(ang) * r * 0.8, Math.sin(ang) * r * 0.8, r * 0.3, BC.boomRed);
    }
    disc(ctx, 0, 0, r * 0.4, BC.boomOrange);
    ctx.globalAlpha = 1;
  }
  ctx.restore();
}

// ── 道具图标 ─────────────────────────────────────────────────────────────────

/**
 * 道具（《Battle City》闪烁拾取物）：白底红框闪烁盒 + 像素图标。
 * visible=false 时整盒不画（灭相位）。四类：星/头盔/铲子/坦克。
 */
export function drawItemIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  kind: TankItemKind,
  visible: boolean
): void {
  if (!visible) return;
  const s = size * 0.78;
  const u = s / 16;
  const x = cx - s / 2;
  const y = cy - s / 2;
  const px = (gx: number): number => x + gx * u;
  const py = (gy: number): number => y + gy * u;
  // 闪烁盒：红框 + 白底
  rect(ctx, x, y, s, s, BC.itemBoxEdge);
  rect(ctx, x + u, y + u, s - u * 2, s - u * 2, BC.itemBox);
  switch (kind) {
    case 'star': {
      // 五角星
      ctx.fillStyle = BC.itemStar;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI / 5) * i - Math.PI / 2;
        const rr = i % 2 === 0 ? u * 6 : u * 2.6;
        const xx = cx + Math.cos(ang) * rr;
        const yy = cy + Math.sin(ang) * rr;
        if (i === 0) ctx.moveTo(xx, yy);
        else ctx.lineTo(xx, yy);
      }
      ctx.closePath();
      ctx.fill();
      break;
    }
    case 'helmet': {
      // 头盔：圆顶 + 护耳
      disc(ctx, cx, cy - u, u * 5, BC.itemHelmet);
      rect(ctx, px(3), py(8), u * 10, u * 3, BC.itemHelmet);
      rect(ctx, px(3), py(8), u * 10, u, BC.eagleHi);
      rect(ctx, px(6.5), py(3), u * 3, u * 2, BC.eagleHi); // 顶高光
      break;
    }
    case 'shovel': {
      // 铲子：柄 + 铲头
      rect(ctx, px(7), py(2), u * 2, u * 8, BC.itemShovel);
      rect(ctx, px(6), py(2), u * 4, u * 1.5, BC.eagleLo); // 柄把
      poly(
        ctx,
        [
          [px(4), py(10)],
          [px(12), py(10)],
          [px(11), py(14)],
          [px(5), py(14)],
        ],
        BC.itemShovel
      );
      rect(ctx, px(4), py(10), u * 8, u, BC.eagleHi);
      break;
    }
    case 'tank': {
      // 额外命：小坦克图标
      rect(ctx, px(3), py(5), u * 2.5, u * 8, BC.itemTank); // 左履带
      rect(ctx, px(10.5), py(5), u * 2.5, u * 8, BC.itemTank); // 右履带
      rect(ctx, px(5.5), py(6), u * 5, u * 6, BC.itemTank); // 车体
      rect(ctx, px(7), py(2), u * 2, u * 5, BC.itemTank); // 炮管
      rect(ctx, px(6), py(7), u * 4, u * 3, BC.armorGreenHi); // 炮塔
      break;
    }
  }
}

/** 敌坦克种类 → 基础皮肤（装甲按段变色，其余银灰；携道具闪烁由调用方处理） */
export function skinForEnemy(kind: TankKind, segmentsRemaining: number): TankSkin {
  return kind === 'armor' ? armorSkin(segmentsRemaining) : ENEMY_SKIN;
}
