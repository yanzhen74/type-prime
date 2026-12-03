import type { GridPos, TankMap, TankTile } from '../core/types.js';

/**
 * 坦克大战地图数据与可行性校验器（PLAN §14.2 / §14.3 / §14.4）。
 *
 * 数据与校验器同属一个模块，避免二者漂移：任何新增或修改的手写地图都必须通过
 * `validateTankMap` 的六项不变量（单测逐张断言）。地图为 13×13 瓦片矩阵，
 * 坦克只能在 `empty` 上通行（半格对齐在运行时细化），炮弹可飞越 `water`。
 *
 * 关卡难度靠敌坦克数量 / 速度 / 类型构成递增（PLAN §14.2），5 张地图 10 关循环使用；
 * 前几张地形收窄成有限窄关口（守关口即可「遥遥对轰」通关），后续逐步开放。
 */

/** 战场边长（原版口径 13×13） */
export const GRID_SIZE = 13;

/** 关口对射视线最小长度：证明存在「遥遥对轰」的射线空间（PLAN §14.3 / §14.4-5） */
export const MIN_DUEL_LANE = 3;

/** 手写地图图例：单字符 → 瓦片 */
const TILE_LEGEND = {
  '.': 'empty',
  '#': 'brick',
  '@': 'steel',
  '~': 'water',
  B: 'base',
  W: 'baseWall',
} as const satisfies Record<string, TankTile>;

/**
 * 把 13 行图例字符串解析为瓦片矩阵。
 * 行数 / 行长不符或出现未知字符直接抛错，让手写地图的排版错误在导入期即暴露。
 */
export function parseTiles(rows: readonly string[]): TankTile[][] {
  if (rows.length !== GRID_SIZE) {
    throw new Error(`tank map must have ${GRID_SIZE} rows, got ${rows.length}`);
  }
  return rows.map((row, r) => {
    if (row.length !== GRID_SIZE) {
      throw new Error(`tank map row ${r} must have ${GRID_SIZE} chars, got ${row.length}`);
    }
    return [...row].map((ch, c) => {
      const tile = (TILE_LEGEND as Record<string, TankTile | undefined>)[ch];
      if (tile === undefined) {
        throw new Error(`unknown tile char '${ch}' at row ${r} col ${c}`);
      }
      return tile;
    });
  });
}

/** 敌方 3 个出生点（顶部左 / 中 / 右），全部地图共用 */
const ENEMY_SPAWNS: [GridPos, GridPos, GridPos] = [
  { row: 0, col: 0 },
  { row: 0, col: 6 },
  { row: 0, col: 12 },
];

/** 玩家出生点（底部、基地左侧），全部地图共用 */
const PLAYER_SPAWN: GridPos = { row: 12, col: 3 };

/**
 * 由图例行组装一张地图。基地固定在底部中央（row 12, col 6），
 * 围墙为 row 11 的 col 5-7 与 row 12 的 col 5 / 7（见各图 rows）。
 */
function makeMap(id: string, name: string, rows: readonly string[]): TankMap {
  return {
    id,
    name,
    tiles: parseTiles(rows),
    playerSpawn: { ...PLAYER_SPAWN },
    enemySpawns: ENEMY_SPAWNS.map((p) => ({ ...p })) as [GridPos, GridPos, GridPos],
  };
}

/** 地图 1「中央关口」：单一中央关口，守口即可对轰（新手关） */
const MAP_GATE: readonly string[] = [
  '.............',
  '..#.......#..',
  '..#.......#..',
  '.###.....###.',
  '.............',
  '.............',
  '######.######',
  '.............',
  '..##.....##..',
  '..##.....##..',
  '.............',
  '.....WWW.....',
  '.....WBW.....',
];

/** 地图 2「双关口」：两道关口，需要兼顾左右 */
const MAP_TWO_GATES: readonly string[] = [
  '.............',
  '.#........#..',
  '.#........#..',
  '.............',
  '.............',
  '.............',
  '###.#####.###',
  '.............',
  '.............',
  '..##.....##..',
  '..##.....##..',
  '.....WWW.....',
  '.....WBW.....',
];

/** 地图 3「水域护城」：护城河仅一处渡口，炮弹可飞越水面 */
const MAP_MOAT: readonly string[] = [
  '.............',
  '.............',
  '..##.....##..',
  '..##.....##..',
  '.............',
  '~~~~~.~~~~~~~',
  '.............',
  '.............',
  '.##......##..',
  '.##......##..',
  '.............',
  '.....WWW.....',
  '.....WBW.....',
];

/** 地图 4「钢墙要塞」：钢墙掩体（仅火力 ≥4 级可破）夹出中央通道 */
const MAP_STEEL: readonly string[] = [
  '.............',
  '.@@......@@..',
  '.@@......@@..',
  '.............',
  '.@@......@@..',
  '.@@......@@..',
  '######.######',
  '.............',
  '..@@.....@@..',
  '..@@.....@@..',
  '.............',
  '.....WWW.....',
  '.....WBW.....',
];

/** 地图 5「开阔战场」：地形开放、多路线，需要走位与守家兼顾（最难） */
const MAP_OPEN: readonly string[] = [
  '.............',
  '.............',
  '..#.......#..',
  '.....#.#.....',
  '.............',
  '.#.........#.',
  '....#...#....',
  '.............',
  '.~~......~~..',
  '.............',
  '.............',
  '.....WWW.....',
  '.....WBW.....',
];

/** 首批 5 张手写地图（10 关循环使用） */
export const TANK_MAPS: TankMap[] = [
  makeMap('gate', '中央关口', MAP_GATE),
  makeMap('two-gates', '双关口', MAP_TWO_GATES),
  makeMap('moat', '水域护城', MAP_MOAT),
  makeMap('steel', '钢墙要塞', MAP_STEEL),
  makeMap('open', '开阔战场', MAP_OPEN),
];

/** 按 id 取地图（缺省回落第一张） */
export function getTankMap(id: string): TankMap {
  return TANK_MAPS.find((m) => m.id === id) ?? TANK_MAPS[0];
}

/** 按关卡序号（1 起）循环取地图 */
export function tankMapForLevel(level: number): TankMap {
  const idx = (((Math.max(1, level) - 1) % TANK_MAPS.length) + TANK_MAPS.length) % TANK_MAPS.length;
  return TANK_MAPS[idx];
}

// ── 网格工具（纯函数，供校验器与后续运行时复用）─────────────────────────

/** 坐标是否在战场内 */
export function inBounds(pos: GridPos): boolean {
  return pos.row >= 0 && pos.row < GRID_SIZE && pos.col >= 0 && pos.col < GRID_SIZE;
}

/** 坦克可通行：仅空地（砖 / 钢 / 水 / 基地 / 围墙均阻挡坦克） */
export function isTankPassable(tile: TankTile): boolean {
  return tile === 'empty';
}

/** 炮弹可飞越：空地与水面（砖 / 钢 / 基地 / 围墙会挡弹） */
export function isShellPassable(tile: TankTile): boolean {
  return tile === 'empty' || tile === 'water';
}

/** 可作为基地围墙的瓦片（封闭判定用） */
export function isBaseBarrier(tile: TankTile): boolean {
  return tile === 'brick' || tile === 'baseWall';
}

/** 取瓦片（越界返回 null） */
export function tileAt(tiles: TankTile[][], pos: GridPos): TankTile | null {
  return inBounds(pos) ? tiles[pos.row][pos.col] : null;
}

/** 四正交邻居（仅返回在界内的） */
export function orthogonalNeighbors(pos: GridPos): GridPos[] {
  return [
    { row: pos.row - 1, col: pos.col },
    { row: pos.row + 1, col: pos.col },
    { row: pos.row, col: pos.col - 1 },
    { row: pos.row, col: pos.col + 1 },
  ].filter(inBounds);
}

/** 是否同行或同列（炮弹只能直线飞行的前提） */
export function sameRowOrCol(a: GridPos, b: GridPos): boolean {
  return a.row === b.row || a.col === b.col;
}

/** 定位唯一的基地瓦片（无则 null） */
export function findBase(tiles: TankTile[][]): GridPos | null {
  for (let row = 0; row < tiles.length; row++) {
    for (let col = 0; col < tiles[row].length; col++) {
      if (tiles[row][col] === 'base') return { row, col };
    }
  }
  return null;
}

/**
 * 从起点做 4-连通 BFS，返回所有可达空地（含起点，前提起点本身为空地）。
 * 用于「玩家 / 敌出生点是否同一连通区」「基地区域是否可达」判定。
 */
export function bfsEmptyRegion(tiles: TankTile[][], start: GridPos): Set<string> {
  const region = new Set<string>();
  if (tileAt(tiles, start) !== 'empty') return region;
  const queue: GridPos[] = [start];
  region.add(`${start.row},${start.col}`);
  while (queue.length > 0) {
    const cur = queue.shift() as GridPos;
    for (const next of orthogonalNeighbors(cur)) {
      const key = `${next.row},${next.col}`;
      if (region.has(key)) continue;
      if (tileAt(tiles, next) === 'empty') {
        region.add(key);
        queue.push(next);
      }
    }
  }
  return region;
}

/**
 * 从 `from` 到 `to` 是否存在直线射击视线：须同行 / 同列，且**二者之间**（不含端点）
 * 全部为炮弹可飞越瓦片。用于「开局偷家」与「对射视线」判定。
 */
export function hasShellLos(tiles: TankTile[][], from: GridPos, to: GridPos): boolean {
  if (from.row === to.row && from.col === to.col) return false;
  if (from.row === to.row) {
    const [lo, hi] = [from.col, to.col].sort((a, b) => a - b);
    for (let col = lo + 1; col < hi; col++) {
      if (!isShellPassable(tiles[from.row][col])) return false;
    }
    return true;
  }
  if (from.col === to.col) {
    const [lo, hi] = [from.row, to.row].sort((a, b) => a - b);
    for (let row = lo + 1; row < hi; row++) {
      if (!isShellPassable(tiles[row][from.col])) return false;
    }
    return true;
  }
  return false;
}

/** 从某格沿某方向数连续炮弹可飞越瓦片数（不含起点），用于对射视线长度判定 */
function rayLength(tiles: TankTile[][], from: GridPos, dr: number, dc: number): number {
  let len = 0;
  let row = from.row + dr;
  let col = from.col + dc;
  while (inBounds({ row, col }) && isShellPassable(tiles[row][col])) {
    len += 1;
    row += dr;
    col += dc;
  }
  return len;
}

/** 校验结果：`valid` 为真表示六项全过，`errors` 收集所有未通过项的原因 */
export interface TankMapValidation {
  valid: boolean;
  errors: string[];
}

/**
 * 地图可行性校验（PLAN §14.4 六项不变量）。任何新增 / 修改地图必须通过。
 *
 * 1. 基地围墙初始完整封闭（`base` 四正交邻格为 `brick` / `baseWall`）。
 * 2. 玩家出生点为空地，且与基地区域（围墙外的邻接空地）连通。
 * 3. 敌方 3 出生点为空地，且初始不存在直达基地的射击视线（防开局偷家）。
 * 4. 每个出生点至少有一个正交相邻空地（关口宽度 ≥ 坦克通行宽度，不被封死）。
 * 5. 玩家连通区内存在 ≥ `MIN_DUEL_LANE` 的直线对射视线（保证「遥遥对轰」成立）。
 * 6. 敌方出生点与玩家处于同一空地连通区（存在坦克可通行路径，无死图）。
 */
export function validateTankMap(map: TankMap): TankMapValidation {
  const errors: string[] = [];
  const { tiles } = map;

  // 尺寸防御性校验
  if (tiles.length !== GRID_SIZE || tiles.some((row) => row.length !== GRID_SIZE)) {
    errors.push(`地图尺寸必须为 ${GRID_SIZE}×${GRID_SIZE}`);
    return { valid: false, errors };
  }

  const base = findBase(tiles);

  // 1. 基地围墙封闭
  if (base === null) {
    errors.push('缺少基地瓦片 base');
  } else {
    for (const nb of orthogonalNeighbors(base)) {
      const tile = tiles[nb.row][nb.col];
      if (!isBaseBarrier(tile)) {
        errors.push(`基地围墙未封闭：(${nb.row},${nb.col}) 为 ${tile}，须为 brick/baseWall`);
      }
    }
  }

  // 玩家连通区（多处校验复用）
  const playerTile = tileAt(tiles, map.playerSpawn);
  const playerRegion = bfsEmptyRegion(tiles, map.playerSpawn);

  // 2. 玩家出生点为空地 + 与基地区域连通
  if (playerTile !== 'empty') {
    errors.push(`玩家出生点 (${map.playerSpawn.row},${map.playerSpawn.col}) 非空地：${playerTile}`);
  } else {
    const reachesBase = orthogonalNeighbors(base ?? { row: -1, col: -1 }).some((nb) => {
      if (tiles[nb.row][nb.col] !== 'baseWall') return false;
      // 围墙外的邻接空地须落在玩家连通区内
      return orthogonalNeighbors(nb).some(
        (outer) =>
          tiles[outer.row][outer.col] === 'empty' && playerRegion.has(`${outer.row},${outer.col}`)
      );
    });
    if (!reachesBase) {
      errors.push('玩家出生点与基地区域不连通');
    }
  }

  // 3 + 4 + 6：敌出生点
  for (const spawn of map.enemySpawns) {
    const tile = tileAt(tiles, spawn);
    const label = `敌出生点 (${spawn.row},${spawn.col})`;
    if (tile !== 'empty') {
      errors.push(`${label} 非空地：${tile}`);
      continue;
    }
    // 3. 不存在直达基地的射击视线
    if (base !== null && hasShellLos(tiles, spawn, base)) {
      errors.push(`${label} 初始存在直达基地的射击视线（开局偷家）`);
    }
    // 6. 与玩家同一连通区（无死图）
    if (!playerRegion.has(`${spawn.row},${spawn.col}`)) {
      errors.push(`${label} 与玩家 / 基地区域不存在坦克可通行路径（死图）`);
    }
  }

  // 4. 关口宽度：每个出生点至少一个正交相邻空地
  const allSpawns: GridPos[] = [map.playerSpawn, ...map.enemySpawns];
  for (const spawn of allSpawns) {
    if (tileAt(tiles, spawn) !== 'empty') continue; // 非空地的错误已在 2/3 记录
    const hasExit = orthogonalNeighbors(spawn).some((nb) => tiles[nb.row][nb.col] === 'empty');
    if (!hasExit) {
      errors.push(`出生点 (${spawn.row},${spawn.col}) 四周无空地，关口宽度为 0（坦克被封死）`);
    }
  }

  // 5. 对射视线：玩家连通区内存在 ≥ MIN_DUEL_LANE 的直线射线
  const dirs: [number, number][] = [
    [-1, 0],
    [1, 0],
    [0, -1],
    [0, 1],
  ];
  let duelLane = false;
  for (const key of playerRegion) {
    const [row, col] = key.split(',').map(Number);
    for (const [dr, dc] of dirs) {
      if (rayLength(tiles, { row, col }, dr, dc) >= MIN_DUEL_LANE) {
        duelLane = true;
        break;
      }
    }
    if (duelLane) break;
  }
  if (!duelLane) {
    errors.push(`玩家区域内不存在 ≥${MIN_DUEL_LANE} 格的直线对射视线（无法「遥遥对轰」）`);
  }

  return { valid: errors.length === 0, errors };
}
