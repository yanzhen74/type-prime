import { describe, it, expect } from 'vitest';
import {
  oppositeDir,
  tankCenter,
  halfToCell,
  cellToHalf,
  hasLineOfSight,
  isShellReachable,
  findMissilePath,
  isMissileReachable,
  isReachable,
  isDuelWindow,
  selectActiveTarget,
  computeEnemyDirection,
  shouldEnemyFire,
  spawnQueueForLevel,
  TANK_KIND_STATS,
  MISSILE_TURN_BUDGET,
  ENEMY_BIAS_PROBABILITY,
} from './tank-ai.js';
import type { EnemyTank, PlayerTank, TankDirection, TankTile } from '../core/types.js';

// ── 测试工具 ────────────────────────────────────────────────────────────────

/** 全空 13×13 瓦片矩阵 */
function emptyTiles(): TankTile[][] {
  return Array.from({ length: 13 }, () => Array(13).fill('empty') as TankTile[]);
}

/** 造玩家坦克（半格坐标 = cell*2） */
function player(row: number, col: number, direction: TankDirection): PlayerTank {
  return { halfRow: row * 2, halfCol: col * 2, direction, fireLevel: 1 };
}

/** 造敌坦克（半格坐标 = cell*2），只需少量字段用于纯函数 */
function enemy(id: number, row: number, col: number, direction: TankDirection): EnemyTank {
  const stats = TANK_KIND_STATS.basic;
  return {
    id,
    kind: 'basic',
    halfRow: row * 2,
    halfCol: col * 2,
    direction,
    word: '',
    typedCount: 0,
    shownChars: 0,
    segments: stats.segments,
    segmentsRemaining: stats.segments,
    speed: stats.speed,
    shellSpeed: stats.shellSpeed,
    hasItem: false,
    lastFireAt: 0,
    lastTurnAt: 0,
  };
}

/** 固定 rng：按序返回给定值，用尽后返回最后一个 */
function seqRng(values: number[]): () => number {
  let i = 0;
  return () => {
    const v = values[Math.min(i, values.length - 1)];
    i += 1;
    return v;
  };
}

// ── 方向 / 坐标工具 ─────────────────────────────────────────────────────────

describe('oppositeDir', () => {
  it('返回反方向', () => {
    expect(oppositeDir('up')).toBe('down');
    expect(oppositeDir('down')).toBe('up');
    expect(oppositeDir('left')).toBe('right');
    expect(oppositeDir('right')).toBe('left');
  });
});

describe('坐标换算', () => {
  it('tankCenter：半格左上角 → 中心格坐标', () => {
    expect(tankCenter(0, 0)).toEqual({ row: 0.5, col: 0.5 });
    expect(tankCenter(4, 6)).toEqual({ row: 2.5, col: 3.5 });
  });
  it('halfToCell：半格 → 所在格', () => {
    expect(halfToCell(0, 0)).toEqual({ row: 0, col: 0 });
    expect(halfToCell(5, 7)).toEqual({ row: 2, col: 3 });
  });
  it('cellToHalf：格 → 半格左上角', () => {
    expect(cellToHalf(3, 4)).toEqual({ halfRow: 6, halfCol: 8 });
  });
});

// ── 视线 ────────────────────────────────────────────────────────────────────

describe('hasLineOfSight', () => {
  it('同行且中间通畅 → true', () => {
    expect(hasLineOfSight(emptyTiles(), { row: 3, col: 1 }, { row: 3, col: 5 })).toBe(true);
  });
  it('同行中间有砖 → false', () => {
    const tiles = emptyTiles();
    tiles[3][3] = 'brick';
    expect(hasLineOfSight(tiles, { row: 3, col: 1 }, { row: 3, col: 5 })).toBe(false);
  });
  it('水面可飞越 → true', () => {
    const tiles = emptyTiles();
    tiles[3][3] = 'water';
    expect(hasLineOfSight(tiles, { row: 3, col: 1 }, { row: 3, col: 5 })).toBe(true);
  });
  it('同列通畅 → true', () => {
    expect(hasLineOfSight(emptyTiles(), { row: 1, col: 4 }, { row: 6, col: 4 })).toBe(true);
  });
  it('非同行同列 → false', () => {
    expect(hasLineOfSight(emptyTiles(), { row: 1, col: 1 }, { row: 3, col: 4 })).toBe(false);
  });
  it('同格 → true', () => {
    expect(hasLineOfSight(emptyTiles(), { row: 2, col: 2 }, { row: 2, col: 2 })).toBe(true);
  });
});

// ── 炮弹可达 ────────────────────────────────────────────────────────────────

describe('isShellReachable', () => {
  it('敌在炮口正前方且共线无遮挡 → true', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 8, 'left');
    expect(isShellReachable(emptyTiles(), p, e)).toBe(true);
  });
  it('敌在炮口后方 → false', () => {
    const p = player(6, 8, 'right');
    const e = enemy(1, 6, 2, 'left'); // 在玩家左侧，炮口朝右
    expect(isShellReachable(emptyTiles(), p, e)).toBe(false);
  });
  it('不共线（偏离炮口轴）→ false', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 4, 8, 'left'); // 不同行
    expect(isShellReachable(emptyTiles(), p, e)).toBe(false);
  });
  it('共线但中间有砖遮挡 → false', () => {
    const tiles = emptyTiles();
    tiles[6][5] = 'brick';
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 8, 'left');
    expect(isShellReachable(tiles, p, e)).toBe(false);
  });
});

// ── 导弹 BFS 寻路 ───────────────────────────────────────────────────────────

describe('findMissilePath', () => {
  it('开阔地直线：返回起终点（无中间拐点）', () => {
    const path = findMissilePath(emptyTiles(), { row: 6, col: 2 }, { row: 6, col: 8 }, 3);
    expect(path).not.toBeNull();
    expect(path![0]).toEqual({ row: 6, col: 2 });
    expect(path![path!.length - 1]).toEqual({ row: 6, col: 8 });
    expect(path!.length).toBe(2); // 直线无拐点
  });

  it('L 形拐弯：1 次转弯，含拐点', () => {
    // 从 (6,2) 到 (2,6)，中间用墙逼迫拐弯（其实开阔地直接 1 拐即可）
    const path = findMissilePath(emptyTiles(), { row: 6, col: 2 }, { row: 2, col: 6 }, 3);
    expect(path).not.toBeNull();
    expect(path!.length).toBe(3); // 起点 + 拐点 + 终点
  });

  it('超过转弯预算 → null', () => {
    // 造一个需要多次拐弯的迷宫
    const tiles = emptyTiles();
    // 竖向墙逼迫绕行
    for (let r = 0; r < 13; r++) {
      tiles[r][4] = 'steel';
    }
    // 只留最上一行开口 → 需要 up→right→down 至少 2 拐
    tiles[0][4] = 'empty';
    // 预算 0 转弯：从 (6,2) 到 (6,6) 必须拐弯 → null
    expect(findMissilePath(tiles, { row: 6, col: 2 }, { row: 6, col: 6 }, 0)).toBeNull();
  });

  it('预算充足时可绕过墙', () => {
    const tiles = emptyTiles();
    for (let r = 2; r < 11; r++) tiles[r][4] = 'steel';
    // (6,2) → (6,6)：可从 r=1 或 r=11 绕行
    const path = findMissilePath(
      tiles,
      { row: 6, col: 2 },
      { row: 6, col: 6 },
      MISSILE_TURN_BUDGET
    );
    expect(path).not.toBeNull();
  });

  it('完全封死 → null', () => {
    const tiles = emptyTiles();
    // 用钢墙把 (6,6) 完全围住
    tiles[5][5] = 'steel';
    tiles[5][6] = 'steel';
    tiles[5][7] = 'steel';
    tiles[6][5] = 'steel';
    tiles[6][7] = 'steel';
    tiles[7][5] = 'steel';
    tiles[7][6] = 'steel';
    tiles[7][7] = 'steel';
    expect(findMissilePath(tiles, { row: 6, col: 2 }, { row: 6, col: 6 }, 20)).toBeNull();
  });

  it('起终点相同 → 返回两点', () => {
    const path = findMissilePath(emptyTiles(), { row: 3, col: 3 }, { row: 3, col: 3 }, 3);
    expect(path).toEqual([
      { row: 3, col: 3 },
      { row: 3, col: 3 },
    ]);
  });
});

describe('isMissileReachable / isReachable', () => {
  it('不在炮口线但可拐弯到达 → 导弹可达', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 2, 8, 'down'); // 不同行，炮弹不可达
    expect(isShellReachable(emptyTiles(), p, e)).toBe(false);
    expect(isMissileReachable(emptyTiles(), p, e)).toBe(true);
    expect(isReachable(emptyTiles(), p, e)).toBe(true);
  });
  it('被封死 → 不可达', () => {
    const tiles = emptyTiles();
    tiles[5][5] = 'steel';
    tiles[5][6] = 'steel';
    tiles[5][7] = 'steel';
    tiles[6][5] = 'steel';
    tiles[6][7] = 'steel';
    tiles[7][5] = 'steel';
    tiles[7][6] = 'steel';
    tiles[7][7] = 'steel';
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 6, 'down');
    expect(isReachable(tiles, p, e)).toBe(false);
  });
});

// ── 对轰窗口 ────────────────────────────────────────────────────────────────

describe('isDuelWindow', () => {
  it('共线 + LOS + 敌正面朝向玩家 → true', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 8, 'left'); // 面朝玩家（向左）
    expect(isDuelWindow(emptyTiles(), p, e)).toBe(true);
  });
  it('敌背对玩家 → false', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 8, 'right'); // 背对
    expect(isDuelWindow(emptyTiles(), p, e)).toBe(false);
  });
  it('不共线 → false', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 4, 8, 'left');
    expect(isDuelWindow(emptyTiles(), p, e)).toBe(false);
  });
  it('共线但视线被挡 → false', () => {
    const tiles = emptyTiles();
    tiles[6][5] = 'brick';
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 8, 'left');
    expect(isDuelWindow(tiles, p, e)).toBe(false);
  });
  it('纵向：敌在上方且朝下 → true', () => {
    const p = player(8, 6, 'up');
    const e = enemy(1, 2, 6, 'down');
    expect(isDuelWindow(emptyTiles(), p, e)).toBe(true);
  });
});

// ── selectActiveTarget ──────────────────────────────────────────────────────

describe('selectActiveTarget', () => {
  it('无敌坦克 → null', () => {
    expect(selectActiveTarget(emptyTiles(), player(6, 2, 'right'), [], null)).toBeNull();
  });

  it('后方敌不入候选', () => {
    const p = player(6, 2, 'right');
    const behind = enemy(1, 6, 0, 'right'); // 在玩家左后方
    expect(selectActiveTarget(emptyTiles(), p, [behind], null)).toBeNull();
  });

  it('前方唯一可达敌被选中', () => {
    const p = player(6, 2, 'right');
    const e = enemy(1, 6, 8, 'left');
    const sel = selectActiveTarget(emptyTiles(), p, [e], null);
    expect(sel?.id).toBe(1);
  });

  it('多候选：垂直距离更小者优先', () => {
    const p = player(6, 6, 'up'); // 炮口朝上
    // 正上方（col 6，perp=0）vs 偏右（col 8，perp=1 格）
    const straight = enemy(1, 2, 6, 'down'); // perpDist 0
    const offset = enemy(2, 2, 8, 'down'); // perpDist 较大
    const sel = selectActiveTarget(emptyTiles(), p, [offset, straight], null);
    expect(sel?.id).toBe(1);
  });

  it('垂直距离相同：射线更近者优先', () => {
    const p = player(10, 6, 'up');
    const near = enemy(1, 4, 6, 'down'); // rayDist 3
    const far = enemy(2, 1, 6, 'down'); // rayDist 4.5
    const sel = selectActiveTarget(emptyTiles(), p, [far, near], null);
    expect(sel?.id).toBe(1);
  });

  it('滞回：当前目标仍有效且差距不足门槛则保持', () => {
    const p = player(6, 6, 'up');
    // 两个候选 perpDist 差距 < HYSTERESIS_THRESHOLD(2 半格=1格)
    const current = enemy(1, 2, 7, 'down'); // perp 0.5 格
    const slightlyBetter = enemy(2, 2, 6, 'down'); // perp 0
    // 首次选中更优的 id=2
    const first = selectActiveTarget(emptyTiles(), p, [current, slightlyBetter], null);
    expect(first?.id).toBe(2);
    // 已锁定 id=2 后，id=1 差距不足门槛 → 保持 id=2
    const held = selectActiveTarget(emptyTiles(), p, [current, slightlyBetter], 2);
    expect(held?.id).toBe(2);
  });

  it('滞回：当前目标变不可达则切换', () => {
    const tiles = emptyTiles();
    const p = player(6, 2, 'right');
    const e1 = enemy(1, 6, 8, 'left');
    // 用钢墙把 e1 (6,8) 八邻域完全封死 → 导弹也绕不过 → 不可达
    for (const [r, c] of [
      [5, 7],
      [5, 8],
      [5, 9],
      [6, 7],
      [6, 9],
      [7, 7],
      [7, 8],
      [7, 9],
    ]) {
      tiles[r][c] = 'steel';
    }
    expect(isReachable(tiles, p, e1, 20)).toBe(false);
    const e2 = enemy(2, 6, 4, 'left'); // 另一可达敌
    const sel = selectActiveTarget(tiles, p, [e1, e2], 1);
    expect(sel?.id).toBe(2);
  });
});

// ── 敌方 AI 决策 ────────────────────────────────────────────────────────────

describe('computeEnemyDirection', () => {
  const playerCell = { row: 6, col: 2 };
  const baseCell = { row: 12, col: 6 };

  it('碰墙 → 返回非反方向', () => {
    const e = enemy(1, 6, 6, 'up');
    for (const r of [0, 0.3, 0.6, 0.99]) {
      const dir = computeEnemyDirection(e, seqRng([r]), playerCell, baseCell, true);
      expect(dir).not.toBe('down'); // 非反方向
      expect(['up', 'left', 'right']).toContain(dir);
    }
  });

  it('高 rng（不触发偏向/随机）→ 保持当前方向', () => {
    const e = enemy(1, 6, 6, 'left');
    // rng=0.99：> 偏向阈值、> 随机阈值 → 保持
    const dir = computeEnemyDirection(e, () => 0.99, playerCell, baseCell, false);
    expect(dir).toBe('left');
  });

  it('触发偏向 → 朝玩家或基地', () => {
    const e = enemy(1, 6, 6, 'left');
    // rng 第一个 < ENEMY_BIAS_PROBABILITY 触发偏向；第二个 < 0.5 选玩家
    const dir = computeEnemyDirection(e, seqRng([0.1, 0.1]), playerCell, baseCell, false);
    // 敌在 (6,6)，玩家在 (6,2)：dCol=-4 → left
    expect(dir).toBe('left');
  });

  it('偏向选择基地（第二个 rng ≥ 0.5）', () => {
    const e = enemy(1, 6, 6, 'left');
    // 触发偏向，选基地 (12,6)：dRow=6 > dCol=0 → down
    const dir = computeEnemyDirection(e, seqRng([0.1, 0.9]), playerCell, baseCell, false);
    expect(dir).toBe('down');
  });

  it('ENEMY_BIAS_PROBABILITY 边界常量合理', () => {
    expect(ENEMY_BIAS_PROBABILITY).toBeGreaterThan(0);
    expect(ENEMY_BIAS_PROBABILITY).toBeLessThan(1);
  });
});

describe('shouldEnemyFire', () => {
  it('间隔不足 → false', () => {
    const e = enemy(1, 6, 6, 'down');
    e.lastFireAt = 1000;
    expect(shouldEnemyFire(e, 1200, () => 0, 533)).toBe(false);
  });
  it('间隔足够且 rng 命中 → true', () => {
    const e = enemy(1, 6, 6, 'down');
    e.lastFireAt = 0;
    // 1/32 ≈ 0.031；rng=0.01 < 0.031
    expect(shouldEnemyFire(e, 1000, () => 0.01, 533)).toBe(true);
  });
  it('间隔足够但 rng 未命中 → false', () => {
    const e = enemy(1, 6, 6, 'down');
    e.lastFireAt = 0;
    expect(shouldEnemyFire(e, 1000, () => 0.9, 533)).toBe(false);
  });
});

// ── 关卡出场队列 ────────────────────────────────────────────────────────────

describe('spawnQueueForLevel', () => {
  it('每关总量恒为 20', () => {
    for (let lvl = 1; lvl <= 10; lvl++) {
      expect(spawnQueueForLevel(lvl).length).toBe(20);
    }
  });
  it('第 1 关全为 basic', () => {
    const q = spawnQueueForLevel(1);
    expect(q.every((k) => k === 'basic')).toBe(true);
  });
  it('高关卡出现 armor / power / fast', () => {
    const q = spawnQueueForLevel(8);
    expect(q).toContain('armor');
    expect(q).toContain('power');
    expect(q).toContain('fast');
  });
  it('难度随关卡递增（非 basic 数量单调不减）', () => {
    const nonBasic = (lvl: number) => spawnQueueForLevel(lvl).filter((k) => k !== 'basic').length;
    expect(nonBasic(1)).toBeLessThanOrEqual(nonBasic(3));
    expect(nonBasic(3)).toBeLessThanOrEqual(nonBasic(6));
    expect(nonBasic(6)).toBeLessThanOrEqual(nonBasic(10));
  });
});
