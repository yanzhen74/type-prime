import type { EnemyTank, GridPos, PlayerTank, TankDirection, TankTile } from '../core/types.js';
import { GRID_SIZE } from './tank-maps.js';

/**
 * 坦克大战 AI 与弹道纯函数集（PLAN §14.6 / §14.7 / §14.16）。
 *
 * 全部做成纯函数（注入 rng 保证确定性），便于脱离 Canvas 单测。
 * 涵盖：面向选词 selectActiveTarget、可达性判定、对轰窗口、
 * 导弹 BFS 寻路、敌方随机游走与开火决策。
 */

// ── 常量 ─────────────────────────────────────────────────────────────────────

/** 普通导弹转弯预算 */
export const MISSILE_TURN_BUDGET = 3;
/** 终结导弹转弯预算（近乎无限） */
export const FINISHER_TURN_BUDGET = 20;
/** 滞回门槛（半格单位）：另一候选的垂直距离须比当前小此值才切换 */
export const HYSTERESIS_THRESHOLD = 2;
/** 敌方开火间隔基准（ms），原版标定 1/32 帧 ≈ 每 533ms 一次机会 */
export const ENEMY_FIRE_INTERVAL = 533;
/** 敌方随机转向最小间隔（ms） */
export const ENEMY_TURN_INTERVAL_MIN = 800;
/** 敌方随机转向最大间隔（ms） */
export const ENEMY_TURN_INTERVAL_MAX = 2500;
/** 敌方偏向转向概率（朝玩家或基地） */
export const ENEMY_BIAS_PROBABILITY = 0.3;

// ── 方向工具 ────────────────────────────────────────────────────────────────

/** 方向 → (dRow, dCol) */
export const DIR_DELTA: Readonly<Record<TankDirection, [number, number]>> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
};

/** 反方向 */
export function oppositeDir(dir: TankDirection): TankDirection {
  switch (dir) {
    case 'up':
      return 'down';
    case 'down':
      return 'up';
    case 'left':
      return 'right';
    case 'right':
      return 'left';
  }
}

/** 所有四方向 */
export const ALL_DIRS: TankDirection[] = ['up', 'down', 'left', 'right'];

// ── 坐标工具 ────────────────────────────────────────────────────────────────

/** 坦克中心（半格坐标 → 格坐标浮点） */
export function tankCenter(halfRow: number, halfCol: number): { row: number; col: number } {
  return { row: (halfRow + 1) / 2, col: (halfCol + 1) / 2 };
}

/** 半格坐标 → 所在格坐标 */
export function halfToCell(halfRow: number, halfCol: number): GridPos {
  return { row: Math.floor(halfRow / 2), col: Math.floor(halfCol / 2) };
}

/** 格坐标 → 半格坐标（左上角） */
export function cellToHalf(row: number, col: number): { halfRow: number; halfCol: number } {
  return { halfRow: row * 2, halfCol: col * 2 };
}

// ── 视线与可达性 ────────────────────────────────────────────────────────────

/** 炮弹可飞越：空地 + 水面 */
function isShellPassable(tile: TankTile): boolean {
  return tile === 'empty' || tile === 'water';
}

/**
 * 从格 from 到格 to 的直线视线是否通畅（同行/列，中间全 shell-passable）。
 * 不含端点。
 */
export function hasLineOfSight(tiles: TankTile[][], from: GridPos, to: GridPos): boolean {
  if (from.row === to.row && from.col === to.col) return true;
  if (from.row === to.row) {
    const [lo, hi] = [from.col, to.col].sort((a, b) => a - b);
    for (let c = lo + 1; c < hi; c++) {
      if (!isShellPassable(tiles[from.row][c])) return false;
    }
    return true;
  }
  if (from.col === to.col) {
    const [lo, hi] = [from.row, to.row].sort((a, b) => a - b);
    for (let r = lo + 1; r < hi; r++) {
      if (!isShellPassable(tiles[r][from.col])) return false;
    }
    return true;
  }
  return false;
}

/**
 * 炮弹可达（直线）：敌坦克中心与玩家中心共线（同行或同列，容差 ±0.5 格），
 * 且敌在玩家炮口正方向，且 LOS 通畅。
 */
export function isShellReachable(
  tiles: TankTile[][],
  player: PlayerTank,
  enemy: EnemyTank
): boolean {
  const pc = tankCenter(player.halfRow, player.halfCol);
  const ec = tankCenter(enemy.halfRow, enemy.halfCol);
  const [dr, dc] = DIR_DELTA[player.direction];

  // 敌须在炮口正方向
  const diffRow = ec.row - pc.row;
  const diffCol = ec.col - pc.col;
  if (dr !== 0 && (diffRow * dr <= 0 || Math.abs(diffCol) > 0.6)) return false;
  if (dc !== 0 && (diffCol * dc <= 0 || Math.abs(diffRow) > 0.6)) return false;

  // 共线且 LOS 通畅
  const pCell = halfToCell(player.halfRow, player.halfCol);
  const eCell = halfToCell(enemy.halfRow, enemy.halfCol);
  return hasLineOfSight(tiles, pCell, eCell);
}

/**
 * 导弹 BFS 寻路：在 cell 网格上搜索从 from 到 to 的拐弯路径。
 * 状态 = (row, col, direction, turns)；每步可直行或转弯（turns+1）。
 * 只经过 shell-passable 格子。返回转弯节点路径（含起终点），或 null。
 */
export function findMissilePath(
  tiles: TankTile[][],
  from: GridPos,
  to: GridPos,
  maxTurns: number
): GridPos[] | null {
  if (from.row === to.row && from.col === to.col) return [from, to];

  interface State {
    row: number;
    col: number;
    dir: TankDirection;
    turns: number;
    parent: State | null;
  }

  // visited: min turns to reach (row, col, dir)
  const visited = new Map<string, number>();
  const queue: State[] = [];

  // 初始：从 from 向 4 个方向出发
  for (const dir of ALL_DIRS) {
    const [dr, dc] = DIR_DELTA[dir];
    const nr = from.row + dr;
    const nc = from.col + dc;
    if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
    if (!isShellPassable(tiles[nr][nc])) continue;
    const key = `${nr},${nc},${dir}`;
    visited.set(key, 0);
    queue.push({ row: nr, col: nc, dir, turns: 0, parent: null });
  }

  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    if (cur.row === to.row && cur.col === to.col) {
      // 回溯路径（提取转弯点）
      return extractWaypoints(from, cur);
    }
    for (const dir of ALL_DIRS) {
      const newTurns = dir === cur.dir ? cur.turns : cur.turns + 1;
      if (newTurns > maxTurns) continue;
      const [dr, dc] = DIR_DELTA[dir];
      const nr = cur.row + dr;
      const nc = cur.col + dc;
      if (nr < 0 || nr >= GRID_SIZE || nc < 0 || nc >= GRID_SIZE) continue;
      if (!isShellPassable(tiles[nr][nc])) continue;
      const key = `${nr},${nc},${dir}`;
      const prev = visited.get(key);
      if (prev !== undefined && prev <= newTurns) continue;
      visited.set(key, newTurns);
      queue.push({ row: nr, col: nc, dir, turns: newTurns, parent: cur });
    }
  }
  return null;
}

/** 从 BFS 终点回溯，提取转弯节点（方向变化处）作为 waypoints */
function extractWaypoints(
  from: GridPos,
  end: { row: number; col: number; parent: unknown }
): GridPos[] {
  // 重建完整路径
  const path: GridPos[] = [];
  let node: { row: number; col: number; parent: unknown } | null = end as {
    row: number;
    col: number;
    parent: unknown;
  };
  while (node !== null) {
    path.unshift({ row: node.row, col: node.col });
    node = node.parent as { row: number; col: number; parent: unknown } | null;
  }
  path.unshift(from);

  // 提取转弯点：方向变化的位置
  const waypoints: GridPos[] = [path[0]];
  for (let i = 1; i < path.length - 1; i++) {
    const prevDir = getStepDir(path[i - 1], path[i]);
    const nextDir = getStepDir(path[i], path[i + 1]);
    if (prevDir !== nextDir) {
      waypoints.push(path[i]);
    }
  }
  waypoints.push(path[path.length - 1]);
  return waypoints;
}

function getStepDir(a: GridPos, b: GridPos): TankDirection {
  if (b.row < a.row) return 'up';
  if (b.row > a.row) return 'down';
  if (b.col < a.col) return 'left';
  return 'right';
}

/**
 * 导弹可达：存在 maxTurns 内从玩家到敌的 BFS 路径。
 */
export function isMissileReachable(
  tiles: TankTile[][],
  player: PlayerTank,
  enemy: EnemyTank,
  maxTurns: number = MISSILE_TURN_BUDGET
): boolean {
  const pCell = halfToCell(player.halfRow, player.halfCol);
  const eCell = halfToCell(enemy.halfRow, enemy.halfCol);
  return findMissilePath(tiles, pCell, eCell, maxTurns) !== null;
}

/**
 * 可达性判定（PLAN §14.5）：炮弹可达 OR 导弹可达。
 */
export function isReachable(
  tiles: TankTile[][],
  player: PlayerTank,
  enemy: EnemyTank,
  missileBudget: number = MISSILE_TURN_BUDGET
): boolean {
  return (
    isShellReachable(tiles, player, enemy) ||
    isMissileReachable(tiles, player, enemy, missileBudget)
  );
}

// ── 对轰窗口（弹种判定）────────────────────────────────────────────────────

/**
 * 对轰窗口（PLAN §14.16）：三条件同时成立才发直线炮弹。
 * 1. 与激活目标共线（同行/列，容差 ±0.5 格）
 * 2. 直线视线无遮挡
 * 3. 敌炮口正面朝向玩家
 */
export function isDuelWindow(tiles: TankTile[][], player: PlayerTank, enemy: EnemyTank): boolean {
  const pc = tankCenter(player.halfRow, player.halfCol);
  const ec = tankCenter(enemy.halfRow, enemy.halfCol);

  // 共线判定
  const sameRow = Math.abs(pc.row - ec.row) <= 0.6;
  const sameCol = Math.abs(pc.col - ec.col) <= 0.6;
  if (!sameRow && !sameCol) return false;

  // LOS
  const pCell = halfToCell(player.halfRow, player.halfCol);
  const eCell = halfToCell(enemy.halfRow, enemy.halfCol);
  if (!hasLineOfSight(tiles, pCell, eCell)) return false;

  // 敌炮口正面朝向玩家
  if (sameRow) {
    // 敌在玩家左/右，须面朝玩家
    if (ec.col < pc.col && enemy.direction !== 'right') return false;
    if (ec.col > pc.col && enemy.direction !== 'left') return false;
  }
  if (sameCol) {
    // 敌在玩家上/下，须面朝玩家
    if (ec.row < pc.row && enemy.direction !== 'down') return false;
    if (ec.row > pc.row && enemy.direction !== 'up') return false;
  }
  return true;
}

// ── selectActiveTarget ──────────────────────────────────────────────────────

/** 候选评分 */
interface CandidateScore {
  enemy: EnemyTank;
  /** 到炮口中心线的垂直距离（越小越正对） */
  perpDist: number;
  /** 沿射线到玩家的距离（越近越优先） */
  rayDist: number;
}

/**
 * 面向选词（PLAN §14.6）：从所有可达敌坦克中选出唯一激活目标。
 *
 * 候选 = 前方半平面 ∩ 可达；排序先比垂直距离再比射线距离。
 * 滞回：若 currentTarget 仍有效（在候选中），除非另一候选垂直距离
 * 比它小 HYSTERESIS_THRESHOLD 才切换。
 *
 * @param currentTargetId 当前激活目标 id（首次传 null）
 * @returns 激活目标，或 null（无可达敌）
 */
export function selectActiveTarget(
  tiles: TankTile[][],
  player: PlayerTank,
  enemies: EnemyTank[],
  currentTargetId: number | null,
  missileBudget: number = MISSILE_TURN_BUDGET
): EnemyTank | null {
  if (enemies.length === 0) return null;

  const pc = tankCenter(player.halfRow, player.halfCol);
  const [dr, dc] = DIR_DELTA[player.direction];

  // 筛选前方半平面 + 可达
  const candidates: CandidateScore[] = [];
  for (const enemy of enemies) {
    const ec = tankCenter(enemy.halfRow, enemy.halfCol);
    // 前方半平面：dot product > 0
    const dotRow = (ec.row - pc.row) * dr;
    const dotCol = (ec.col - pc.col) * dc;
    const dot = dotRow + dotCol;
    if (dot <= 0) continue;

    if (!isReachable(tiles, player, enemy, missileBudget)) continue;

    // 垂直距离 = 与炮口中心线的偏差
    const perpDist = dr !== 0 ? Math.abs(ec.col - pc.col) : Math.abs(ec.row - pc.row);
    // 射线距离
    const rayDist = dr !== 0 ? Math.abs(ec.row - pc.row) : Math.abs(ec.col - pc.col);
    candidates.push({ enemy, perpDist, rayDist });
  }

  if (candidates.length === 0) return null;

  // 排序
  candidates.sort((a, b) => a.perpDist - b.perpDist || a.rayDist - b.rayDist);

  // 滞回
  if (currentTargetId !== null) {
    const currentIdx = candidates.findIndex((c) => c.enemy.id === currentTargetId);
    if (currentIdx !== -1) {
      const current = candidates[currentIdx];
      const best = candidates[0];
      // 只有最优候选比当前好一个门槛才切换
      if (
        current.enemy.id === best.enemy.id ||
        current.perpDist - best.perpDist < HYSTERESIS_THRESHOLD
      ) {
        return current.enemy;
      }
    }
  }

  return candidates[0].enemy;
}

// ── 敌方 AI ─────────────────────────────────────────────────────────────────

/**
 * 敌方随机游走决策（PLAN §14.7）。
 * 默认保持当前方向；按概率偏向转向（朝玩家或基地）或随机转向。
 * 碰墙/碰地形时强制随机方向。
 *
 * @returns 新方向
 */
export function computeEnemyDirection(
  enemy: EnemyTank,
  rng: () => number,
  playerCell: GridPos,
  baseCell: GridPos,
  blocked: boolean
): TankDirection {
  if (blocked) {
    // 碰墙：随机选一个非反方向（避免原地来回）
    const options = ALL_DIRS.filter((d) => d !== oppositeDir(enemy.direction));
    return options[Math.floor(rng() * options.length)];
  }

  // 偏向转向概率
  if (rng() < ENEMY_BIAS_PROBABILITY) {
    const ec = halfToCell(enemy.halfRow, enemy.halfCol);
    // 50% 朝玩家，50% 朝基地
    const target = rng() < 0.5 ? playerCell : baseCell;
    const dRow = target.row - ec.row;
    const dCol = target.col - ec.col;
    if (Math.abs(dRow) > Math.abs(dCol)) {
      return dRow > 0 ? 'down' : 'up';
    }
    return dCol > 0 ? 'right' : 'left';
  }

  // 小概率随机转向
  if (rng() < 0.1) {
    return ALL_DIRS[Math.floor(rng() * ALL_DIRS.length)];
  }

  return enemy.direction;
}

/**
 * 敌方开火判定（PLAN §14.7：原版 1/32 帧/槽 ≈ 每 ~533ms 一次 3% 概率）。
 */
export function shouldEnemyFire(
  enemy: EnemyTank,
  now: number,
  rng: () => number,
  fireIntervalMs: number = ENEMY_FIRE_INTERVAL
): boolean {
  if (now - enemy.lastFireAt < fireIntervalMs) return false;
  // 1/32 概率每次检查
  return rng() < 1 / 32;
}

// ── 关卡组成 ────────────────────────────────────────────────────────────────

/** 各类型基础属性 */
export const TANK_KIND_STATS: Record<
  string,
  { segments: number; speed: number; shellSpeed: number }
> = {
  basic: { segments: 1, speed: 1.5, shellSpeed: 4 },
  fast: { segments: 1, speed: 3, shellSpeed: 4 },
  power: { segments: 1, speed: 1.5, shellSpeed: 7 },
  armor: { segments: 3, speed: 1, shellSpeed: 4 },
};

/**
 * 关卡出场队列（PLAN §14.7：每关 20 辆，只调类型配比）。
 * 前几关以 basic 为主，后续加入 fast/power/armor。
 */
export function spawnQueueForLevel(level: number): string[] {
  const total = 20;
  const armor = level >= 4 ? Math.min(Math.floor((level - 2) / 2), 5) : 0;
  const power = level >= 3 ? Math.min(Math.floor(level / 2), 4) : 0;
  const fast = level >= 2 ? Math.min(level - 1, 6) : 0;
  const basic = Math.max(1, total - armor - power - fast);
  const queue: string[] = [];
  for (let i = 0; i < basic; i++) queue.push('basic');
  for (let i = 0; i < fast; i++) queue.push('fast');
  for (let i = 0; i < power; i++) queue.push('power');
  for (let i = 0; i < armor; i++) queue.push('armor');
  return queue;
}
