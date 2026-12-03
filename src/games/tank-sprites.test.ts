import { describe, it, expect } from 'vitest';
import {
  BC,
  PLAYER_SKIN,
  ENEMY_SKIN,
  CARRIER_SKIN,
  armorSkin,
  skinForEnemy,
  drawBrickTile,
  drawSteelTile,
  drawWaterBase,
  drawWaterWaves,
  drawBaseTile,
  drawTank,
  drawBullet,
  drawMissile,
  drawSpawnStar,
  drawExplosion,
  drawItemIcon,
} from './tank-sprites.js';

// ── 录制 ctx：捕获绘制操作 / 矩形 / 颜色 / 圆弧 / 旋转角 ──────────────────────

function recordingCtx() {
  const ops: string[] = [];
  const rects: [number, number, number, number][] = [];
  const styles: string[] = [];
  const arcs: [number, number, number][] = [];
  const rotates: number[] = [];
  const base: Record<string, unknown> = {
    measureText: (t: string) => ({ width: String(t).length * 10 }),
  };
  const ctx = new Proxy(base, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (prop === 'fillRect')
        return (x: number, y: number, w: number, h: number) => {
          rects.push([x, y, w, h]);
          ops.push('fillRect');
        };
      if (prop === 'arc')
        return (x: number, y: number, r: number) => {
          arcs.push([x, y, r]);
          ops.push('arc');
        };
      if (prop === 'rotate')
        return (a: number) => {
          rotates.push(a);
          ops.push('rotate');
        };
      return () => {
        ops.push(String(prop));
      };
    },
    set(target, prop, value) {
      if (prop === 'fillStyle') styles.push(String(value));
      if (prop === 'globalAlpha') ops.push(`alpha:${String(value)}`);
      target[prop as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  return { ctx, ops, rects, styles, arcs, rotates };
}

const BOARD = '#020617';

// ── 皮肤取色 ─────────────────────────────────────────────────────────────────

describe('armorSkin / skinForEnemy', () => {
  it('装甲按剩余段变色：3 绿 / 2 黄 / 1 红', () => {
    expect(armorSkin(3).hull).toBe(BC.armorGreen);
    expect(armorSkin(2).hull).toBe(BC.armorYellow);
    expect(armorSkin(1).hull).toBe(BC.armorRed);
  });

  it('skinForEnemy：装甲走段色，其余银灰', () => {
    expect(skinForEnemy('armor', 3).hull).toBe(BC.armorGreen);
    expect(skinForEnemy('basic', 1)).toBe(ENEMY_SKIN);
    expect(skinForEnemy('fast', 1)).toBe(ENEMY_SKIN);
    expect(skinForEnemy('power', 1)).toBe(ENEMY_SKIN);
  });

  it('玩家金黄 / 敌军银灰 / 携道具红 三套皮肤互异', () => {
    expect(PLAYER_SKIN.hull).toBe(BC.playerHull);
    expect(ENEMY_SKIN.hull).toBe(BC.enemyHull);
    expect(CARRIER_SKIN.hull).toBe(BC.boomRed);
    expect(PLAYER_SKIN.hull).not.toBe(ENEMY_SKIN.hull);
  });
});

// ── 地形瓦片 ─────────────────────────────────────────────────────────────────

describe('drawBrickTile', () => {
  it('绘制砖缝底 + 多块砖面 + 顶高光（fillRect 多次）', () => {
    const r = recordingCtx();
    drawBrickTile(r.ctx, 0, 0, 40, undefined, BOARD);
    expect(r.rects.length).toBeGreaterThan(8);
    expect(r.styles).toContain(BC.brickMortar);
    expect(r.styles).toContain(BC.brickFace);
    expect(r.styles).toContain(BC.brickHi);
    expect(r.ops).toContain('clip'); // 裁剪到瓦片内保证无缝
  });

  it('已破坏象限用版面色（空地底）覆盖', () => {
    const r = recordingCtx();
    drawBrickTile(r.ctx, 0, 0, 40, [true, false, false, true], BOARD);
    expect(r.styles).toContain(BOARD);
    // 左上 + 右下两象限被覆盖：存在 20×20 的 board 矩形
    const masks = r.rects.filter(([, , w, h]) => w === 20 && h === 20);
    expect(masks.length).toBeGreaterThanOrEqual(2);
  });

  it('相邻瓦片砖缝按绝对像素对齐（x=40 与 x=0 图案连续）', () => {
    const a = recordingCtx();
    const b = recordingCtx();
    drawBrickTile(a.ctx, 0, 0, 40, undefined, BOARD);
    drawBrickTile(b.ctx, 40, 0, 40, undefined, BOARD);
    // 第二块首砖 x 应承接第一块末砖（错缝半砖 = 20 的倍数偏移）
    expect(b.rects.some(([x]) => x >= 40)).toBe(true);
  });
});

describe('drawSteelTile', () => {
  it('四瓣倒角钢板 + 铆钉（arc ≥ 4）', () => {
    const r = recordingCtx();
    drawSteelTile(r.ctx, 0, 0, 40);
    expect(r.arcs.length).toBeGreaterThanOrEqual(4);
    expect(r.styles).toContain(BC.steelHi);
    expect(r.styles).toContain(BC.steelFace);
    expect(r.styles).toContain(BC.steelLo);
  });
});

describe('drawWaterBase / drawWaterWaves', () => {
  it('水底：深蓝 + 浅蓝横带', () => {
    const r = recordingCtx();
    drawWaterBase(r.ctx, 0, 0, 40);
    expect(r.styles).toContain(BC.waterDeep);
    expect(r.styles).toContain(BC.waterMid);
  });

  it('浪尖两帧动画：frame 0 与 1 的横纹位置不同', () => {
    const a = recordingCtx();
    const b = recordingCtx();
    drawWaterWaves(a.ctx, 0, 0, 40, 0);
    drawWaterWaves(b.ctx, 0, 0, 40, 1);
    expect(a.styles).toContain(BC.waterFoam);
    const ax = a.rects.map(([x]) => x).sort((p, q) => p - q);
    const bx = b.rects.map(([x]) => x).sort((p, q) => p - q);
    expect(ax).not.toEqual(bx);
  });
});

describe('drawBaseTile', () => {
  it('完整鹰徽：黑龛 + 白羽 + 金喙 + 底座', () => {
    const r = recordingCtx();
    drawBaseTile(r.ctx, 0, 0, 40, false);
    expect(r.styles).toContain(BC.eagleNiche);
    expect(r.styles).toContain(BC.eagleHi);
    expect(r.styles).toContain(BC.eagleBeak);
    expect(r.ops).toContain('fill'); // 多边形翅膀
    expect(r.arcs.length).toBeGreaterThan(0); // 头/眼圆盘
  });

  it('沦陷基地绘制残破旗标，与完整鹰徽不同', () => {
    const intact = recordingCtx();
    const broken = recordingCtx();
    drawBaseTile(intact.ctx, 0, 0, 40, false);
    drawBaseTile(broken.ctx, 0, 0, 40, true);
    expect(broken.styles).not.toContain(BC.eagleBeak); // 无金喙
    expect(broken.ops.join()).not.toEqual(intact.ops.join());
  });
});

// ── 坦克 ─────────────────────────────────────────────────────────────────────

describe('drawTank', () => {
  it('按朝向旋转：up=0 / right=π/2 / down=π / left=-π/2', () => {
    const cases: [Parameters<typeof drawTank>[4], number][] = [
      ['up', 0],
      ['right', Math.PI / 2],
      ['down', Math.PI],
      ['left', -Math.PI / 2],
    ];
    for (const [dir, angle] of cases) {
      const r = recordingCtx();
      drawTank(r.ctx, 20, 20, 40, dir, PLAYER_SKIN, 0, false);
      expect(r.rotates[0]).toBeCloseTo(angle, 5);
      expect(r.ops).toContain('translate');
    }
  });

  it('绘制履带 + 车体 + 炮塔（fillRect 多次 + 舱盖 arc）', () => {
    const r = recordingCtx();
    drawTank(r.ctx, 20, 20, 40, 'up', PLAYER_SKIN, 0, false);
    expect(r.rects.length).toBeGreaterThan(15);
    expect(r.arcs.length).toBeGreaterThanOrEqual(2); // 舱盖 + 高光
    expect(r.styles).toContain(BC.playerHull);
    expect(r.styles).toContain(BC.playerTread);
  });

  it('受击白闪：车体改用弹芯白', () => {
    const r = recordingCtx();
    // 用玩家皮（车体色 #e8a020 与白闪色不撞），验证原车体色被弹芯白取代
    drawTank(r.ctx, 20, 20, 40, 'up', PLAYER_SKIN, 0, true);
    expect(r.styles).toContain(BC.bulletCore);
    expect(r.styles).not.toContain(BC.playerHull);
  });

  it('履带滚动：treadOffset 改变履带板位置', () => {
    const a = recordingCtx();
    const b = recordingCtx();
    drawTank(a.ctx, 20, 20, 40, 'up', PLAYER_SKIN, 0, false);
    drawTank(b.ctx, 20, 20, 40, 'up', PLAYER_SKIN, 5, false);
    const ay = a.rects.map(([, y]) => y);
    const by = b.rects.map(([, y]) => y);
    expect(ay).not.toEqual(by);
  });
});

// ── 弹丸 ─────────────────────────────────────────────────────────────────────

describe('drawBullet', () => {
  it('玩家弹金白边 / 敌弹银白边 / 哑弹灰', () => {
    const p = recordingCtx();
    const e = recordingCtx();
    const d = recordingCtx();
    drawBullet(p.ctx, 20, 20, 40, 'up', 'player', false);
    drawBullet(e.ctx, 20, 20, 40, 'up', 'enemy', false);
    drawBullet(d.ctx, 20, 20, 40, 'up', 'player', true);
    expect(p.styles).toContain(BC.playerHi);
    expect(e.styles).toContain(BC.bulletEdge);
    expect(d.styles).toContain(BC.dud);
    expect(p.styles).toContain(BC.bulletCore);
  });
});

describe('drawMissile', () => {
  it('导弹含尾翼 + 尾焰 + 弹体（fill 多边形）', () => {
    const r = recordingCtx();
    drawMissile(r.ctx, 20, 20, 40, 'right', false, 0);
    expect(r.ops).toContain('fill');
    expect(r.styles).toContain(BC.missileBody);
    expect(r.styles).toContain(BC.missileFin);
    expect(r.rotates[0]).toBeCloseTo(Math.PI / 2, 5);
  });

  it('终结导弹更大更亮（绘制范围 > 普通导弹）', () => {
    const normal = recordingCtx();
    const finisher = recordingCtx();
    drawMissile(normal.ctx, 0, 0, 40, 'up', false, 0);
    drawMissile(finisher.ctx, 0, 0, 40, 'up', true, 0);
    const span = (r: ReturnType<typeof recordingCtx>): number =>
      Math.max(...r.rects.map(([x, , w]) => Math.abs(x) + w), 0);
    expect(span(finisher)).toBeGreaterThan(span(normal));
    expect(finisher.styles).toContain(BC.boomWhite); // 必杀亮芯
  });
});

// ── 动画特效 ─────────────────────────────────────────────────────────────────

describe('drawSpawnStar', () => {
  it('t=0.5 星芒最大（扩张顶点），t=0 与 t=1 收缩', () => {
    const mid = recordingCtx();
    const edge = recordingCtx();
    drawSpawnStar(mid.ctx, 20, 20, 40, 0.5);
    drawSpawnStar(edge.ctx, 20, 20, 40, 0);
    expect(mid.ops).toContain('fill');
    expect(mid.styles).toContain(BC.spawnStar);
    // 星芒顶点半径：mid 的 fill 路径跨度更大（用 arc 中心盘半径间接比较）
    expect(mid.arcs.length).toBeGreaterThan(0);
    expect(edge.arcs.length).toBeGreaterThan(0);
    const midR = Math.max(...mid.arcs.map(([, , r]) => r));
    const edgeR = Math.max(...edge.arcs.map(([, , r]) => r));
    expect(midR).toBeGreaterThan(edgeR);
  });
});

describe('drawExplosion', () => {
  it('三阶段（小爆 / 大爆 / 消散）绘制日志互异', () => {
    const a = recordingCtx();
    const b = recordingCtx();
    const c = recordingCtx();
    drawExplosion(a.ctx, 20, 20, 40, 0.1);
    drawExplosion(b.ctx, 20, 20, 40, 0.5);
    drawExplosion(c.ctx, 20, 20, 40, 0.9);
    expect(a.styles).toContain(BC.boomWhite);
    expect(b.styles).toContain(BC.boomOrange);
    expect(c.ops.some((o) => o.startsWith('alpha:'))).toBe(true); // 消散淡出
    expect(b.arcs.length).toBeGreaterThan(a.arcs.length); // 大爆瓣更多
  });
});

// ── 道具图标 ─────────────────────────────────────────────────────────────────

describe('drawItemIcon', () => {
  it('灭相位（visible=false）不绘制', () => {
    const r = recordingCtx();
    drawItemIcon(r.ctx, 20, 20, 40, 'star', false);
    expect(r.ops.length).toBe(0);
    expect(r.rects.length).toBe(0);
  });

  it('亮相位绘制闪烁盒（红框 + 白底）', () => {
    const r = recordingCtx();
    drawItemIcon(r.ctx, 20, 20, 40, 'star', true);
    expect(r.styles).toContain(BC.itemBoxEdge);
    expect(r.styles).toContain(BC.itemBox);
  });

  it('四类道具图标互异（星/头盔/铲子/坦克）', () => {
    const logs = (['star', 'helmet', 'shovel', 'tank'] as const).map((kind) => {
      const r = recordingCtx();
      drawItemIcon(r.ctx, 20, 20, 40, kind, true);
      return r.styles.join('|');
    });
    expect(new Set(logs).size).toBe(4);
    expect(logs[0]).toContain(BC.itemStar);
    expect(logs[1]).toContain(BC.itemHelmet);
    expect(logs[2]).toContain(BC.itemShovel);
    expect(logs[3]).toContain(BC.itemTank);
  });
});
