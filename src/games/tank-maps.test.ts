import { describe, it, expect } from 'vitest';
import type { TankMap } from '../core/types.js';
import {
  GRID_SIZE,
  MIN_DUEL_LANE,
  TANK_MAPS,
  getTankMap,
  tankMapForLevel,
  parseTiles,
  inBounds,
  isTankPassable,
  isShellPassable,
  isBaseBarrier,
  tileAt,
  orthogonalNeighbors,
  sameRowOrCol,
  findBase,
  bfsEmptyRegion,
  hasShellLos,
  validateTankMap,
} from './tank-maps.js';

// ── 辅助：快速构建最小可用地图（用于校验器负面测试）──────────────────────

/** 用图例字符串构建一张简易地图（仅测试辅助，不导出） */
function buildTestMap(
  overrides?: Partial<Pick<TankMap, 'playerSpawn' | 'enemySpawns'>>,
  rows?: string[]
): TankMap {
  const defaultRows = [
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.....WWW.....',
    '.....WBW.....',
  ];
  const tileRows = rows ?? defaultRows;
  return {
    id: 'test',
    name: 'Test',
    tiles: parseTiles(tileRows),
    playerSpawn: overrides?.playerSpawn ?? { row: 12, col: 3 },
    enemySpawns: overrides?.enemySpawns ?? [
      { row: 0, col: 0 },
      { row: 0, col: 6 },
      { row: 0, col: 12 },
    ],
  };
}

// ── parseTiles ─────────────────────────────────────────────────────────────

describe('parseTiles', () => {
  it('正确解析 13×13 全空地图', () => {
    const rows = Array(13).fill('.............');
    // 基地行需要 B
    rows[11] = '.....WWW.....';
    rows[12] = '.....WBW.....';
    const tiles = parseTiles(rows);
    expect(tiles).toHaveLength(GRID_SIZE);
    expect(tiles[0]).toHaveLength(GRID_SIZE);
    expect(tiles[0][0]).toBe('empty');
    expect(tiles[11][5]).toBe('baseWall');
    expect(tiles[12][6]).toBe('base');
  });

  it('解析所有图例字符', () => {
    const rows = Array(13).fill('.............');
    rows[0] = '.#@~B.......W';
    // 需要13字符
    rows[0] = '.#@~BW.......';
    rows[11] = '.....WWW.....';
    rows[12] = '.....WBW.....';
    const tiles = parseTiles(rows);
    expect(tiles[0][0]).toBe('empty');
    expect(tiles[0][1]).toBe('brick');
    expect(tiles[0][2]).toBe('steel');
    expect(tiles[0][3]).toBe('water');
    expect(tiles[0][4]).toBe('base');
    expect(tiles[0][5]).toBe('baseWall');
    expect(tiles[0][6]).toBe('empty');
  });

  it('行数不为 13 时抛错', () => {
    expect(() => parseTiles(['.....'])).toThrow(/must have 13 rows/);
  });

  it('行长不为 13 时抛错', () => {
    const rows = Array(13).fill('.............');
    rows[5] = '..short';
    expect(() => parseTiles(rows)).toThrow(/row 5.*must have 13 chars/);
  });

  it('未知字符时抛错', () => {
    const rows = Array(13).fill('.............');
    rows[3] = '....X........';
    expect(() => parseTiles(rows)).toThrow(/unknown tile char 'X'/);
  });
});

// ── 网格工具函数 ────────────────────────────────────────────────────────────

describe('inBounds', () => {
  it('界内坐标返回 true', () => {
    expect(inBounds({ row: 0, col: 0 })).toBe(true);
    expect(inBounds({ row: 12, col: 12 })).toBe(true);
    expect(inBounds({ row: 6, col: 6 })).toBe(true);
  });
  it('越界坐标返回 false', () => {
    expect(inBounds({ row: -1, col: 0 })).toBe(false);
    expect(inBounds({ row: 13, col: 0 })).toBe(false);
    expect(inBounds({ row: 0, col: -1 })).toBe(false);
    expect(inBounds({ row: 0, col: 13 })).toBe(false);
  });
});

describe('isTankPassable / isShellPassable / isBaseBarrier', () => {
  it('仅 empty 可坦克通行', () => {
    expect(isTankPassable('empty')).toBe(true);
    expect(isTankPassable('brick')).toBe(false);
    expect(isTankPassable('steel')).toBe(false);
    expect(isTankPassable('water')).toBe(false);
    expect(isTankPassable('base')).toBe(false);
    expect(isTankPassable('baseWall')).toBe(false);
  });
  it('empty 和 water 可炮弹飞越', () => {
    expect(isShellPassable('empty')).toBe(true);
    expect(isShellPassable('water')).toBe(true);
    expect(isShellPassable('brick')).toBe(false);
    expect(isShellPassable('steel')).toBe(false);
    expect(isShellPassable('base')).toBe(false);
    expect(isShellPassable('baseWall')).toBe(false);
  });
  it('brick 和 baseWall 可作基地围墙', () => {
    expect(isBaseBarrier('brick')).toBe(true);
    expect(isBaseBarrier('baseWall')).toBe(true);
    expect(isBaseBarrier('empty')).toBe(false);
    expect(isBaseBarrier('steel')).toBe(false);
  });
});

describe('tileAt', () => {
  const tiles = parseTiles([
    '.............',
    '..#..........',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.............',
    '.....WWW.....',
    '.....WBW.....',
  ]);
  it('返回正确瓦片', () => {
    expect(tileAt(tiles, { row: 1, col: 2 })).toBe('brick');
    expect(tileAt(tiles, { row: 12, col: 6 })).toBe('base');
  });
  it('越界返回 null', () => {
    expect(tileAt(tiles, { row: -1, col: 0 })).toBeNull();
    expect(tileAt(tiles, { row: 0, col: 13 })).toBeNull();
  });
});

describe('orthogonalNeighbors', () => {
  it('中间格返回 4 个邻居', () => {
    const nbs = orthogonalNeighbors({ row: 6, col: 6 });
    expect(nbs).toHaveLength(4);
    expect(nbs).toContainEqual({ row: 5, col: 6 });
    expect(nbs).toContainEqual({ row: 7, col: 6 });
    expect(nbs).toContainEqual({ row: 6, col: 5 });
    expect(nbs).toContainEqual({ row: 6, col: 7 });
  });
  it('角落格返回 2 个邻居', () => {
    expect(orthogonalNeighbors({ row: 0, col: 0 })).toHaveLength(2);
    expect(orthogonalNeighbors({ row: 12, col: 12 })).toHaveLength(2);
  });
  it('边缘格返回 3 个邻居', () => {
    expect(orthogonalNeighbors({ row: 0, col: 6 })).toHaveLength(3);
    expect(orthogonalNeighbors({ row: 12, col: 6 })).toHaveLength(3);
  });
});

describe('sameRowOrCol', () => {
  it('同行', () => {
    expect(sameRowOrCol({ row: 3, col: 0 }, { row: 3, col: 12 })).toBe(true);
  });
  it('同列', () => {
    expect(sameRowOrCol({ row: 0, col: 5 }, { row: 12, col: 5 })).toBe(true);
  });
  it('不同行不同列', () => {
    expect(sameRowOrCol({ row: 0, col: 0 }, { row: 1, col: 1 })).toBe(false);
  });
});

describe('findBase', () => {
  it('找到基地坐标', () => {
    const map = buildTestMap();
    expect(findBase(map.tiles)).toEqual({ row: 12, col: 6 });
  });
  it('无基地返回 null', () => {
    const tiles = parseTiles(Array(13).fill('.............'));
    expect(findBase(tiles)).toBeNull();
  });
});

describe('bfsEmptyRegion', () => {
  it('从空地起点 BFS 返回连通空地', () => {
    const map = TANK_MAPS[0]; // 中央关口
    const region = bfsEmptyRegion(map.tiles, map.playerSpawn);
    expect(region.size).toBeGreaterThan(10);
    expect(region.has(`${map.playerSpawn.row},${map.playerSpawn.col}`)).toBe(true);
    // 敌出生点也在同一连通区
    for (const spawn of map.enemySpawns) {
      expect(region.has(`${spawn.row},${spawn.col}`)).toBe(true);
    }
  });
  it('非空地起点返回空集', () => {
    const map = TANK_MAPS[0];
    const region = bfsEmptyRegion(map.tiles, { row: 6, col: 0 }); // brick
    expect(region.size).toBe(0);
  });
});

describe('hasShellLos', () => {
  it('同行且中间全空 → true', () => {
    const tiles = parseTiles([
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.............',
      '.....WWW.....',
      '.....WBW.....',
    ]);
    expect(hasShellLos(tiles, { row: 0, col: 0 }, { row: 0, col: 5 })).toBe(true);
  });
  it('中间有砖墙 → false', () => {
    const map = TANK_MAPS[0]; // 中央关口，row6 是砖墙
    expect(hasShellLos(map.tiles, { row: 5, col: 0 }, { row: 7, col: 0 })).toBe(false);
  });
  it('水面可飞越 → true', () => {
    const map = TANK_MAPS[2]; // 水域护城，row5 大部分水面
    // 从 (4,0) 到 (6,0)：中间 (5,0) 是水面
    expect(hasShellLos(map.tiles, { row: 4, col: 0 }, { row: 6, col: 0 })).toBe(true);
  });
  it('不同行不同列 → false', () => {
    const map = TANK_MAPS[0];
    expect(hasShellLos(map.tiles, { row: 0, col: 0 }, { row: 12, col: 6 })).toBe(false);
  });
  it('同格 → false', () => {
    const map = TANK_MAPS[0];
    expect(hasShellLos(map.tiles, { row: 0, col: 0 }, { row: 0, col: 0 })).toBe(false);
  });
});

// ── validateTankMap：正面（全部地图通过）────────────────────────────────────

describe('validateTankMap — 全部手写地图', () => {
  it('TANK_MAPS 有 5 张地图', () => {
    expect(TANK_MAPS).toHaveLength(5);
  });

  for (const map of TANK_MAPS) {
    it(`地图「${map.name}」(${map.id}) 通过六项校验`, () => {
      const result = validateTankMap(map);
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });
  }

  it('每张地图恰好一个 base 瓦片', () => {
    for (const map of TANK_MAPS) {
      const bases = map.tiles.flat().filter((t) => t === 'base');
      expect(bases).toHaveLength(1);
    }
  });

  it('基地围墙（baseWall）环绕基地四正交邻格', () => {
    for (const map of TANK_MAPS) {
      const base = findBase(map.tiles)!;
      for (const nb of orthogonalNeighbors(base)) {
        expect(['brick', 'baseWall']).toContain(map.tiles[nb.row][nb.col]);
      }
    }
  });
});

// ── validateTankMap：负面（各项校验能捕获错误）──────────────────────────────

describe('validateTankMap — 负面测试', () => {
  it('check 1：基地围墙未封闭 → 报错', () => {
    // 把 (11,6) 改为 empty（去掉基地上方围墙）
    const rows = Array(13).fill('.............');
    rows[11] = '..............'.slice(0, 13); // 13 dots
    rows[12] = '.....WBW.....';
    const map = buildTestMap(undefined, rows);
    const result = validateTankMap(map);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('围墙未封闭'))).toBe(true);
  });

  it('check 1：无基地 → 报错', () => {
    const rows = Array(13).fill('.............');
    const map = buildTestMap(undefined, rows);
    const result = validateTankMap(map);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('缺少基地'))).toBe(true);
  });

  it('check 2：玩家出生点非空地 → 报错', () => {
    const map = buildTestMap({ playerSpawn: { row: 12, col: 5 } }); // baseWall
    const result = validateTankMap(map);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('玩家出生点') && e.includes('非空地'))).toBe(true);
  });

  it('check 3：敌出生点直达基地 → 报错', () => {
    // 构造一张地图：围墙不完整，col6 从 row0 到 row12 全通（baseWall 改 empty）
    const rows = Array(13).fill('.............');
    rows[12] = '.....B.......'; // base at (12,4)? no...
    // 简化：用全空地图 + base 在 (12,6) 无围墙
    rows[11] = '.............';
    rows[12] = '......B......';
    const map = buildTestMap(undefined, rows);
    // 敌出生点 (0,6) 和 base (12,6) 同列，中间全 empty → LOS 成立
    const result = validateTankMap(map);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('射击视线') || e.includes('偷家'))).toBe(true);
  });

  it('check 4：出生点被封死（四周无空地）→ 报错', () => {
    // 把玩家出生点周围全部设为砖墙
    const rows = Array(13).fill('.............');
    rows[11] = '.....WWW.....';
    rows[12] = '.....WBW.....';
    // 把 (12,3) 的邻居 (11,3) 和 (12,2),(12,4) 设为 brick
    rows[11] = '...#..WWW....'.slice(0, 13);
    rows[12] = '..#.BW......'.padEnd(13, '.').slice(0, 13);
    // 手动设置：让 (12,3) 四周非空
    const tiles = parseTiles(rows);
    // 直接修改 tiles（绕过 parseTiles 字符串限制）
    tiles[11][3] = 'brick';
    tiles[12][2] = 'brick';
    tiles[12][4] = 'brick';
    // 但 (12,3) 本身必须是 empty
    tiles[12][3] = 'empty';
    const map: TankMap = {
      id: 'boxed',
      name: 'Boxed',
      tiles,
      playerSpawn: { row: 12, col: 3 },
      enemySpawns: [
        { row: 0, col: 0 },
        { row: 0, col: 6 },
        { row: 0, col: 12 },
      ],
    };
    const result = validateTankMap(map);
    expect(result.valid).toBe(false);
    expect(result.errors.some((e) => e.includes('关口宽度为 0') || e.includes('封死'))).toBe(true);
  });

  it('check 6：敌出生点不连通（死图）→ 报错', () => {
    // 在 row1 建一道完整墙把敌人封在上方
    const rows = Array(13).fill('.............');
    rows[1] = '#############'; // 完全隔断
    rows[11] = '.....WWW.....';
    rows[12] = '.....WBW.....';
    const map = buildTestMap(undefined, rows);
    const result = validateTankMap(map);
    expect(result.valid).toBe(false);
    expect(
      result.errors.some((e) => e.includes('死图') || e.includes('不存在坦克可通行路径'))
    ).toBe(true);
  });
});

// ── getTankMap / tankMapForLevel ────────────────────────────────────────────

describe('getTankMap', () => {
  it('按 id 找到地图', () => {
    expect(getTankMap('moat').id).toBe('moat');
    expect(getTankMap('gate').name).toBe('中央关口');
  });
  it('未知 id 回落第一张', () => {
    expect(getTankMap('unknown').id).toBe(TANK_MAPS[0].id);
  });
});

describe('tankMapForLevel', () => {
  it('循环取地图', () => {
    expect(tankMapForLevel(1).id).toBe(TANK_MAPS[0].id);
    expect(tankMapForLevel(5).id).toBe(TANK_MAPS[4].id);
    expect(tankMapForLevel(6).id).toBe(TANK_MAPS[0].id);
    expect(tankMapForLevel(10).id).toBe(TANK_MAPS[4].id);
  });
  it('level < 1 回落到第一张', () => {
    expect(tankMapForLevel(0).id).toBe(TANK_MAPS[0].id);
    expect(tankMapForLevel(-1).id).toBe(TANK_MAPS[0].id);
  });
});

// ── 常量一致性 ─────────────────────────────────────────────────────────────

describe('常量', () => {
  it('GRID_SIZE = 13', () => {
    expect(GRID_SIZE).toBe(13);
  });
  it('MIN_DUEL_LANE ≥ 2', () => {
    expect(MIN_DUEL_LANE).toBeGreaterThanOrEqual(2);
  });
  it('每张地图 tiles 尺寸一致', () => {
    for (const map of TANK_MAPS) {
      expect(map.tiles).toHaveLength(GRID_SIZE);
      for (const row of map.tiles) {
        expect(row).toHaveLength(GRID_SIZE);
      }
    }
  });
});
