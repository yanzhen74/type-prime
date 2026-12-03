import { GameEngine, type GameEngineOptions } from './game-engine.js';
import { TankControls } from './tank-controls.js';
import { GRID_SIZE, findBase, tankMapForLevel } from './tank-maps.js';
import {
  ENEMY_TURN_INTERVAL_MIN,
  FINISHER_TURN_BUDGET,
  MISSILE_TURN_BUDGET,
  TANK_KIND_STATS,
  cellToHalf,
  computeEnemyDirection,
  findMissilePath,
  halfToCell,
  isDuelWindow,
  oppositeDir,
  selectActiveTarget,
  shouldEnemyFire,
  spawnQueueForLevel,
} from './tank-ai.js';
import { alpha, type CanvasPalette } from '../render/theme.js';
import {
  BC,
  PLAYER_SKIN,
  CARRIER_SKIN,
  skinForEnemy,
  drawBrickTile,
  drawSteelTile,
  drawWaterBase,
  drawWaterWaves,
  drawBaseTile,
  drawTank,
  drawShield,
  drawBullet,
  drawMissile,
  drawSpawnStar,
  drawExplosion,
  drawItemIcon,
} from './tank-sprites.js';
import type {
  EnemyTank,
  GridPos,
  TankDirection,
  TankItemEntity,
  TankItemKind,
  TankKind,
  TankShell,
  TankState,
  TankTile,
} from '../core/types.js';

// ── 常量 ─────────────────────────────────────────────────────────────────────

/** 玩家移动速度（半格/秒）；原版约 1.5 cell/s = 3 half-cell/s */
export const PLAYER_SPEED = 3;
/** dt 上限（ms），防止暂停/卡顿后巨大 dt 导致穿墙 */
const MAX_DT = 50;
/** 每关需要的总击毁数（原版口径） */
export const ENEMIES_PER_LEVEL = 20;
/** 同时在场最大敌坦克数 */
export const MAX_ACTIVE_ENEMIES = 3;
/** 通关所需关数 */
export const LEVELS_TO_WIN = 10;
/** 玩家初始命数 */
export const INITIAL_LIVES = 3;
/** 重生后无敌时间（ms） */
export const RESPAWN_INVINCIBLE_MS = 3000;
/** 敌方生成间隔（ms） */
export const SPAWN_INTERVAL_MS = 2500;
/** 弹丸寿命（ms），超时移除防堆积 */
export const SHELL_TTL_MS = 5000;
/** 出膛偏移（半格）：炮弹从坦克中心前伸此距离生成 */
const SHELL_MUZZLE_OFFSET = 1;
/** 弹丸碰撞半径（半格）：垂直于运动方向的对消容差 */
const SHELL_RADIUS = 0.6;
/** 对消判定的沿运动方向基础半径（半格），叠加相对速度扫过量 */
const INTERCEPT_BASE_RADIUS = 0.6;
/** 坦克命中半径（半格）：坦克中心到边缘，弹丸进入即命中 */
const TANK_HIT_RADIUS = 1;
/** TANK_KIND_STATS 速度单位为 cell/s，内部换算成 half-cell/s */
const CELL_TO_HALF = 2;
/** 浮动提示存活时长（ms） */
const EFFECT_TTL_MS = 600;
/** 玩家炮弹基础速度（半格/秒），火力每级 +1 */
const PLAYER_SHELL_SPEED = 9;
/** 火力等级上限（五星口径，§14.9） */
export const MAX_FIRE_LEVEL = 5;
/** 道具载体间隔：每第 N 辆敌坦克携带道具（击毁后掉落，闪烁红光） */
export const ITEM_CARRIER_EVERY = 4;
/** 道具存活时长（ms），超时消失 */
export const ITEM_TTL_MS = 12000;
/** 道具拾取半径（半格，玩家中心到道具中心） */
const ITEM_PICKUP_RADIUS = 1.5;
/** Helmet 临时无敌时长（ms，§14.9） */
export const HELMET_INVINCIBLE_MS = 6000;
/** Shovel 基地围墙钢化时长（ms，§14.9） */
export const SHOVEL_MS = 12000;

/** 坦克大战使用的音效名（GameSfx 子集） */
export type TankSfx =
  | 'shoot'
  | 'hit'
  | 'kill'
  | 'miss'
  | 'destroy'
  | 'hurt'
  | 'heal'
  | 'levelup'
  | 'gameover'
  | 'start';

/** 坦克大战游戏选项 */
export interface TankBattleOptions extends GameEngineOptions {
  rng?: () => number;
  onSfx?: (name: TankSfx) => void;
  /** 注入 TankControls（由 main.ts 创建并管理生命周期） */
  controls?: TankControls;
  /** 初始地图 id（缺省按关卡循环） */
  mapId?: string;
}

// ── 纯函数（导出供测试）─────────────────────────────────────────────────────

/** 方向 → 半格偏移量 (dRow, dCol) */
const DIR_DELTA: Record<TankDirection, [number, number]> = {
  up: [-1, 0],
  down: [1, 0],
  left: [0, -1],
  right: [0, 1],
};

/** 判断方向是否为垂直（up/down） */
export function isVertical(dir: TankDirection): boolean {
  return dir === 'up' || dir === 'down';
}

/**
 * 检查坦克能否占据以 (halfRow, halfCol) 为左上角的 2×2 半格区域。
 * 坦克物理范围为 [halfRow, halfRow+2) 半格（=1 完整单元格），故覆盖格为
 * floor(halfRow/2) .. floor((halfRow+2-ε)/2)。ε 保证「贴墙齐平」的整数位仍合法，
 * 而小数（移动中）位置的前缘一旦探入墙格即判挡——修复旧 +1 口径在浮点位置
 * 少算前缘半格、导致坦克陷进砖墙半格的问题。
 * 所有被覆盖的完整单元格都必须是 `empty`。
 */
export function canTankOccupy(tiles: TankTile[][], halfRow: number, halfCol: number): boolean {
  const minRow = Math.floor(halfRow / 2);
  const maxRow = Math.floor((halfRow + 2 - 1e-6) / 2);
  const minCol = Math.floor(halfCol / 2);
  const maxCol = Math.floor((halfCol + 2 - 1e-6) / 2);
  for (let r = minRow; r <= maxRow; r++) {
    for (let c = minCol; c <= maxCol; c++) {
      if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) return false;
      if (tiles[r][c] !== 'empty') return false;
    }
  }
  return true;
}

/**
 * 转向时对齐：把垂直于新方向的坐标轴吸附到最近的整数半格。
 * 例：从 up（垂直）转为 left（水平），则 halfRow 吸附到最近整数。
 */
export function snapToAlignment(
  halfRow: number,
  halfCol: number,
  oldDir: TankDirection,
  newDir: TankDirection
): { halfRow: number; halfCol: number } {
  const wasVertical = isVertical(oldDir);
  const nowVertical = isVertical(newDir);
  if (wasVertical === nowVertical) return { halfRow, halfCol };
  // 垂直→水平：吸附 row；水平→垂直：吸附 col
  if (nowVertical) {
    return { halfRow, halfCol: Math.round(halfCol) };
  }
  return { halfRow: Math.round(halfRow), halfCol };
}

/**
 * 砖墙破坏：按来袭方向损坏 2 个象限。
 * 象限索引：[0]=左上, [1]=右上, [2]=左下, [3]=右下。
 * 返回新的 quarters；全 true 表示砖墙完全摧毁。
 */
export function damageQuadrants(
  quarters: [boolean, boolean, boolean, boolean],
  shellDir: TankDirection
): [boolean, boolean, boolean, boolean] {
  const next = [...quarters] as [boolean, boolean, boolean, boolean];
  switch (shellDir) {
    case 'up': // 炮弹向上飞 → 击中砖块底部 → 损坏下方两象限
      next[2] = true;
      next[3] = true;
      break;
    case 'down': // 炮弹向下飞 → 击中砖块顶部 → 损坏上方两象限
      next[0] = true;
      next[1] = true;
      break;
    case 'left': // 炮弹向左飞 → 击中砖块右侧 → 损坏右方两象限
      next[1] = true;
      next[3] = true;
      break;
    case 'right': // 炮弹向右飞 → 击中砖块左侧 → 损坏左方两象限
      next[0] = true;
      next[2] = true;
      break;
  }
  return next;
}

/** 计算玩家移动速度（半格/秒），可随选项倍率调整 */
export function computePlayerSpeed(speedMultiplier: number): number {
  return PLAYER_SPEED * speedMultiplier;
}

/**
 * 分档词表（PLAN §14.13）：短词配普通坦克、长词配装甲（词长即每段难度）。
 * 沿用项目分档口径，词长整体下移补偿指法负担（§14.17：Basic 3–4 / Armor 6–8）。
 */
export const TANK_CONTENT: Record<'short' | 'long', string[]> = {
  short: ['cat', 'dog', 'sun', 'run', 'key', 'map', 'pen', 'box', 'cup', 'hat', 'fox', 'jet'],
  long: [
    'target',
    'battle',
    'strike',
    'cannon',
    'shield',
    'rocket',
    'hammer',
    'patrol',
    'breach',
    'sniper',
  ],
};

/** 敌坦克类型 → 词：装甲用长词、其余用短词（§14.7） */
export function pickWordForKind(kind: TankKind, rng: () => number): string {
  const pool = kind === 'armor' ? TANK_CONTENT.long : TANK_CONTENT.short;
  return pool[Math.floor(rng() * pool.length) % pool.length];
}

/**
 * 火力等级 → 终结导弹一发穿透段数 N（§14.7 / §14.9）。
 * Lv1-2 → 1；Lv3-4 → 2；Lv5 满级 → 3（一遍打穿装甲 3 段）。
 */
export function firePenetration(fireLevel: number): number {
  if (fireLevel >= 5) return 3;
  if (fireLevel >= 3) return 2;
  return 1;
}

/** 击毁道具载体后随机掉落的道具种类（§14.9 四道具） */
export function rollItemKind(rng: () => number): TankItemKind {
  const kinds: TankItemKind[] = ['star', 'helmet', 'shovel', 'tank'];
  return kinds[Math.floor(rng() * kinds.length) % kinds.length];
}

/**
 * 对消判定（PLAN §14.8）：仅两发**直线炮弹**、**相向而行**、且在
 * 「本帧线段扫过」距离内接触时才对消。
 *
 * 高速相向单帧点距检测会穿透漏判，故沿运动方向的容差按相对速度
 * （两者 speed 之和 × dt）放大，垂直方向保持小半径（须近似共线）。
 * 做成纯函数便于用合成时间单测锁定。
 *
 * 注意：shell.halfRow/halfCol 为弹丸**中心**（半格单位，允许浮点）。
 */
export function shellPairIntercepts(a: TankShell, b: TankShell, dt: number): boolean {
  if (a.kind !== 'shell' || b.kind !== 'shell') return false;
  if (a.owner === b.owner) return false;
  // 必须相向（方向相反）
  if (oppositeDir(a.direction) !== b.direction) return false;
  const approach = ((a.speed + b.speed) * dt) / 1000; // 本帧相对接近量（半格）
  const along = approach / 2 + INTERCEPT_BASE_RADIUS; // 沿运动方向容差
  const perp = SHELL_RADIUS; // 垂直方向容差
  const dRow = Math.abs(a.halfRow - b.halfRow);
  const dCol = Math.abs(a.halfCol - b.halfCol);
  return isVertical(a.direction) ? dCol <= perp && dRow <= along : dRow <= perp && dCol <= along;
}

/** 由 from→to 的主方向（waypoint 轴对齐，取位移更大的一轴） */
function dirBetween(
  from: { halfRow: number; halfCol: number },
  to: { halfRow: number; halfCol: number }
): TankDirection {
  const dRow = to.halfRow - from.halfRow;
  const dCol = to.halfCol - from.halfCol;
  if (Math.abs(dRow) >= Math.abs(dCol)) return dRow >= 0 ? 'down' : 'up';
  return dCol >= 0 ? 'right' : 'left';
}

/**
 * 纯表现层视觉爆发（爆炸 / 出生星 / 基地大爆）。不进 TankState：
 * 不参与逻辑与统计，避免类型与测试改动；坐标为半格中心，size 为 cellSize 倍率。
 */
interface TankBurst {
  x: number;
  y: number;
  at: number;
  kind: 'explosion' | 'spawn' | 'base';
  size: number;
}

/** 爆炸存活时长（ms） */
const BURST_TTL_MS = 480;
/** 出生星存活时长（ms） */
const SPAWN_STAR_TTL_MS = 600;

// ── 游戏主类 ────────────────────────────────────────────────────────────────

/**
 * 坦克大战（PLAN §14，extra 面板首个扩展游戏）。
 *
 * 复刻 FC 坦克大战灵魂：可破坏地形、大本营防守、双弹种（直线炮弹 / 拐弯导弹）、
 * 面向选词打字开火、方向键移动。循环 / 状态 / 暂停恢复 / 输入门控复用 GameEngine 基类。
 *
 * Phase 2 实现：玩家移动 + 地形碰撞 + 砖墙破坏机制 + 基础渲染。
 * Phase 3–5 将补充：敌坦克 AI / 双弹种 / 打字开火 / 道具 / 关卡推进。
 */
export class TankBattleGame extends GameEngine<TankState> {
  private readonly rng: () => number;
  private readonly sfx?: (name: TankSfx) => void;
  private readonly controls: TankControls | null;

  /** 运行时可变瓦片（地图副本，砖墙破坏直接修改此矩阵） */
  private tiles: TankTile[][] = [];
  /** 砖墙破坏记录：key = "row,col" → 四象限 */
  private brickDamage = new Map<string, [boolean, boolean, boolean, boolean]>();
  /** 帧内时间戳缓存 */
  private frameNow = 0;
  private lastUpdateAt = -1;
  /** 敌坦克 id 计数器 */
  private nextEnemyId = 1;
  /** 弹丸 id 计数器 */
  private nextShellId = 1;
  /** 上次敌方生成时间戳 */
  private lastSpawnAt = 0;
  /** 敌方出生点（initLevel 从地图加载） */
  private enemySpawns: GridPos[] = [];
  /** 基地格坐标（敌 AI 偏向转向目标） */
  private baseCell: GridPos = { row: GRID_SIZE - 1, col: Math.floor(GRID_SIZE / 2) };
  /** 当前激活目标敌坦克 id（面向选词，每帧重算，含滞回） */
  private activeTargetId: number | null = null;
  /** 道具 id 计数器 */
  private nextItemId = 1;
  /** Shovel 道具基地围墙钢化截止时间戳（null = 未激活，§14.9） */
  private shovelUntil: number | null = null;
  /** 纯表现层视觉爆发队列（爆炸/出生星，随帧 pruning） */
  private bursts: TankBurst[] = [];

  constructor(
    canvasId: string,
    onUpdate: (state: TankState) => void,
    onGameOver: (score: number) => void,
    options: TankBattleOptions = {}
  ) {
    super(canvasId, { onUpdate, onGameOver }, options);
    this.rng = options.rng ?? Math.random;
    this.sfx = options.onSfx;
    this.controls = options.controls ?? null;
    // 字段初始化器在 super() 之后运行，此处才能安全赋值 tiles/brickDamage
    this.initLevel();
  }

  // ── 生命周期 ─────────────────────────────────────────────────────────────

  protected createState(): TankState {
    // 注意：createState 由 super() 调用，此时子类字段初始化器尚未运行，
    // 因此不可在此访问 this.tiles / this.brickDamage（它们由 initLevel 设置）。
    const map = tankMapForLevel(this.startingLevel);
    const spawn = map.playerSpawn;
    return {
      ...this.createBaseState(),
      lives: INITIAL_LIVES,
      mapId: map.id,
      player: {
        halfRow: spawn.row * 2,
        halfCol: spawn.col * 2,
        direction: 'up',
        fireLevel: 1,
      },
      playerLives: INITIAL_LIVES,
      kills: 0,
      interceptions: 0,
      correctChars: 0,
      levelsCleared: 0,
      victory: false,
      baseDestroyed: false,
      enemies: [],
      spawnQueue: spawnQueueForLevel(this.startingLevel) as TankKind[],
      shells: [],
      items: [],
      effects: [],
    };
  }

  /** 加载当前关卡地图的可变副本 + 清空运行时实体与计数器 */
  private initLevel(): void {
    const map = tankMapForLevel(this.state.level);
    this.tiles = map.tiles.map((row) => [...row]);
    this.brickDamage = new Map();
    this.lastUpdateAt = -1;
    this.enemySpawns = [...map.enemySpawns];
    this.baseCell = findBase(this.tiles) ?? this.baseCell;
    this.nextEnemyId = 1;
    this.nextShellId = 1;
    this.nextItemId = 1;
    this.activeTargetId = null;
    this.shovelUntil = null;
    this.bursts = [];
    // 负值偏移：保证首个符合条件的帧即出场（不用白等一个完整间隔）
    this.lastSpawnAt = -SPAWN_INTERVAL_MS;
  }

  protected onStart(): void {
    this.initLevel();
  }

  protected onResume(): void {
    this.lastUpdateAt = -1;
  }

  /** 结束音效统一入口：胜利/失败两条路径都经基类 gameOver（项目不变量） */
  protected gameOver(): void {
    this.sfx?.('gameover');
    super.gameOver();
  }

  protected onReset(): void {
    this.initLevel();
  }

  // ── 输入 ─────────────────────────────────────────────────────────────────

  // ── 输入：面向选词 + 每字符一发炮弹 ──────────────────────────────────────

  protected onChar(char: string): void {
    const target = this.activeTarget();
    if (!target) {
      // 无激活目标：沿炮口发直线弹轰砖/削钢，不计错、不充能（§14.9 / §14.18）
      this.fireBarrelShell();
      this.emitUpdate();
      return;
    }
    const expected = target.word[target.typedCount];
    if (char === expected) {
      // 正确字符：抽象伤害必定累积（与弹道命运无关，§14.5）
      target.typedCount += 1;
      this.state.correctChars += 1;
      const isLast = target.typedCount >= target.word.length;
      this.fireAtTarget(target, isLast);
    } else {
      // 打错：灰色哑弹，零伤害、不降级、不回退已充能，仅计失误（§14.5）
      this.recordError(char);
      this.fireDud(char);
    }
    this.emitUpdate();
  }

  expectedChar(): string | null {
    const target = this.activeTarget();
    if (!target) return null;
    return target.typedCount < target.word.length ? target.word[target.typedCount] : null;
  }

  /** 当前激活目标实体（面向选词结果） */
  private activeTarget(): EnemyTank | null {
    if (this.activeTargetId === null) return null;
    return this.state.enemies.find((e) => e.id === this.activeTargetId) ?? null;
  }

  /** 每帧重算激活目标（前方扇区 ∩ 可达，含滞回，§14.6） */
  private updateActiveTarget(): void {
    const target = selectActiveTarget(
      this.tiles,
      this.state.player,
      this.state.enemies,
      this.activeTargetId,
      MISSILE_TURN_BUDGET
    );
    this.activeTargetId = target ? target.id : null;
  }

  // ── 玩家开火 ─────────────────────────────────────────────────────────────

  /** 玩家炮弹速度（半格/秒）：火力提升弹速（§14.9 防御轴） */
  private playerShellSpeed(): number {
    return PLAYER_SHELL_SPEED + (this.state.player.fireLevel - 1);
  }

  /** 无激活目标：沿炮口发直线弹改造地形 */
  private fireBarrelShell(): void {
    this.state.shells.push(this.makePlayerShell('shell', this.state.player.direction, {}));
    this.sfx?.('shoot');
  }

  /** 打错字符：灰色哑弹（零伤害） */
  private fireDud(char: string): void {
    this.state.shells.push(
      this.makePlayerShell('shell', this.state.player.direction, { miss: true, char })
    );
    this.sfx?.('miss');
  }

  /**
   * 朝激活目标开火：弹种由态势决定（§14.16）。
   * 最后一字符 → 终结导弹；对轰窗口 → 直线炮弹；其余可达 → 拐弯导弹。
   */
  private fireAtTarget(target: EnemyTank, isLast: boolean): void {
    if (isLast) {
      this.fireMissileAt(target, true);
      return;
    }
    if (isDuelWindow(this.tiles, this.state.player, target)) {
      this.state.shells.push(
        this.makePlayerShell('shell', this.state.player.direction, { targetId: target.id })
      );
    } else {
      this.fireMissileAt(target, false);
    }
    this.sfx?.('shoot');
  }

  /** 发射拐弯导弹（普通 M / 终结 M′），沿 BFS 路径追踪目标 */
  private fireMissileAt(target: EnemyTank, isFinisher: boolean): void {
    const budget = isFinisher ? FINISHER_TURN_BUDGET : MISSILE_TURN_BUDGET;
    const from = halfToCell(this.state.player.halfRow, this.state.player.halfCol);
    const to = halfToCell(target.halfRow, target.halfCol);
    const path = findMissilePath(this.tiles, from, to, budget);
    const waypoints = path
      ? this.pathToWaypoints(path, target)
      : [{ halfRow: target.halfRow + 1, halfCol: target.halfCol + 1 }];
    this.state.shells.push(
      this.makePlayerShell('missile', this.state.player.direction, {
        targetId: target.id,
        isFinisher,
        waypoints,
        waypointIndex: 0,
      })
    );
    this.sfx?.('shoot');
  }

  /** 构造一枚玩家弹丸（炮口前伸，携带火力等级） */
  private makePlayerShell(
    kind: 'shell' | 'missile',
    direction: TankDirection,
    extra: Partial<TankShell>
  ): TankShell {
    const p = this.state.player;
    const [dr, dc] = DIR_DELTA[direction];
    return {
      id: this.nextShellId++,
      kind,
      owner: 'player',
      halfRow: p.halfRow + 1 + dr * SHELL_MUZZLE_OFFSET,
      halfCol: p.halfCol + 1 + dc * SHELL_MUZZLE_OFFSET,
      direction,
      speed: this.playerShellSpeed(),
      createdAt: this.frameNow,
      fireLevel: p.fireLevel,
      ...extra,
    };
  }

  /** BFS 格路径 → 半格中心 waypoints，末点对齐目标中心 */
  private pathToWaypoints(
    path: GridPos[],
    target: EnemyTank
  ): { halfRow: number; halfCol: number }[] {
    const wps = path.slice(1).map((c) => {
      const h = cellToHalf(c.row, c.col);
      return { halfRow: h.halfRow + 1, halfCol: h.halfCol + 1 };
    });
    if (wps.length === 0) wps.push({ halfRow: target.halfRow + 1, halfCol: target.halfCol + 1 });
    wps[wps.length - 1] = { halfRow: target.halfRow + 1, halfCol: target.halfCol + 1 };
    return wps;
  }

  // ── 伤害结算 ─────────────────────────────────────────────────────────────

  /** 中途直接命中：血条释放到已充能位置（不掉段，仅视觉，§14.5） */
  private releaseDamage(enemy: EnemyTank, now: number): void {
    enemy.shownChars = enemy.typedCount;
    enemy.flashUntil = now + 120;
    this.sfx?.('hit');
  }

  /** 终结导弹命中：按火力穿透 N 段（§14.7） */
  private applyFinisher(target: EnemyTank, now: number): void {
    const n = firePenetration(this.state.player.fireLevel);
    target.segmentsRemaining = Math.max(0, target.segmentsRemaining - n);
    target.typedCount = 0;
    target.shownChars = 0;
    if (target.segmentsRemaining <= 0) {
      this.killEnemy(target);
      return;
    }
    // 装甲未穿完：换下一遍词续打
    target.word = pickWordForKind(target.kind, this.rng);
    target.flashUntil = now + 150;
    this.spawnEffect(target.halfCol + 1, target.halfRow + 1, '装甲!');
    this.sfx?.('hit');
  }

  private killEnemy(enemy: EnemyTank): void {
    this.state.enemies = this.state.enemies.filter((e) => e.id !== enemy.id);
    if (this.activeTargetId === enemy.id) this.activeTargetId = null;
    this.state.kills += 1;
    this.state.score += 100;
    this.spawnEffect(enemy.halfCol + 1, enemy.halfRow + 1, '击毁!');
    this.spawnBurst(enemy.halfCol + 1, enemy.halfRow + 1, 'explosion', 1.35);
    this.sfx?.('kill');
    if (enemy.hasItem) this.dropItem(enemy); // 道具载体 → 击毁掉落
  }

  // ── 更新 ─────────────────────────────────────────────────────────────────

  protected update(now: number): void {
    this.frameNow = now;
    const dt = this.lastUpdateAt < 0 ? 0 : Math.min(now - this.lastUpdateAt, MAX_DT);
    this.lastUpdateAt = now;

    this.updatePlayerMovement(dt);
    this.updateEnemySpawning(now);
    this.updateEnemies(dt, now);
    this.updateActiveTarget();
    this.updateShells(dt, now);
    this.updateItems(now);
    this.updateShovel(now);
    this.pruneEffects(now);
    this.pruneBursts(now);
    this.checkBaseDestroyed();
    this.checkLevelProgress();
  }

  /** 读取方向键状态，推进玩家坦克（含碰撞与转向对齐） */
  private updatePlayerMovement(dt: number): void {
    if (!this.controls || dt === 0) return;
    const dir = this.controls.getDirection();
    if (dir === null) return;

    const player = this.state.player;
    const oldDir = player.direction;

    // 转向：炮口朝向 = 移动朝向
    if (dir !== oldDir) {
      const snapped = snapToAlignment(player.halfRow, player.halfCol, oldDir, dir);
      // 吸附后须仍能占据（不穿墙），否则不吸附
      if (canTankOccupy(this.tiles, snapped.halfRow, snapped.halfCol)) {
        player.halfRow = snapped.halfRow;
        player.halfCol = snapped.halfCol;
      }
      player.direction = dir;
    }

    // 前进
    const speed = computePlayerSpeed(this.speedMultiplier);
    const displacement = (speed * dt) / 1000;
    const [dr, dc] = DIR_DELTA[dir];
    const newRow = player.halfRow + dr * displacement;
    const newCol = player.halfCol + dc * displacement;

    // 边界限制
    const clampedRow = Math.max(0, Math.min((GRID_SIZE - 1) * 2, newRow));
    const clampedCol = Math.max(0, Math.min((GRID_SIZE - 1) * 2, newCol));

    if (canTankOccupy(this.tiles, clampedRow, clampedCol)) {
      player.halfRow = clampedRow;
      player.halfCol = clampedCol;
    } else {
      // 尝试滑动到墙边（对齐到最近的合法整数半格位置）
      const snapRow = dr !== 0 ? Math[dr > 0 ? 'floor' : 'ceil'](newRow) : player.halfRow;
      const snapCol = dc !== 0 ? Math[dc > 0 ? 'floor' : 'ceil'](newCol) : player.halfCol;
      const boundedRow = Math.max(0, Math.min((GRID_SIZE - 1) * 2, snapRow));
      const boundedCol = Math.max(0, Math.min((GRID_SIZE - 1) * 2, snapCol));
      if (canTankOccupy(this.tiles, boundedRow, boundedCol)) {
        player.halfRow = boundedRow;
        player.halfCol = boundedCol;
      }
      // 否则完全停下
    }
  }

  // ── 敌方生成 ─────────────────────────────────────────────────────────────

  /** 按间隔从出场队列生成敌坦克（同时在场 ≤ MAX_ACTIVE_ENEMIES） */
  private updateEnemySpawning(now: number): void {
    if (this.state.enemies.length >= MAX_ACTIVE_ENEMIES) return;
    if (this.state.spawnQueue.length === 0) return;
    if (now - this.lastSpawnAt < SPAWN_INTERVAL_MS) return;
    const spawn = this.findFreeSpawn();
    if (spawn === null) return; // 出生点都被占，等下一帧
    const kind = this.state.spawnQueue.shift() as TankKind;
    this.spawnEnemy(kind, spawn, now);
    this.lastSpawnAt = now;
  }

  /** 找一个空闲出生点（空地且无坦克重叠） */
  private findFreeSpawn(): GridPos | null {
    for (const sp of this.enemySpawns) {
      const { halfRow, halfCol } = cellToHalf(sp.row, sp.col);
      if (!canTankOccupy(this.tiles, halfRow, halfCol)) continue;
      if (this.state.enemies.some((e) => e.halfRow === halfRow && e.halfCol === halfCol)) continue;
      return sp;
    }
    return null;
  }

  /** 生成一辆敌坦克（初始朝下；转向计时抖动避免多敌同步转向） */
  private spawnEnemy(kind: TankKind, spawn: GridPos, now: number): void {
    const stats = TANK_KIND_STATS[kind] ?? TANK_KIND_STATS.basic;
    const { halfRow, halfCol } = cellToHalf(spawn.row, spawn.col);
    const id = this.nextEnemyId++;
    const enemy: EnemyTank = {
      id,
      kind,
      halfRow,
      halfCol,
      direction: 'down',
      word: pickWordForKind(kind, this.rng),
      typedCount: 0,
      shownChars: 0,
      segments: stats.segments,
      segmentsRemaining: stats.segments,
      speed: stats.speed * CELL_TO_HALF,
      shellSpeed: stats.shellSpeed * CELL_TO_HALF,
      hasItem: id % ITEM_CARRIER_EVERY === 0, // 每第 N 辆为道具载体（闪烁红光）
      lastFireAt: now,
      lastTurnAt: now - Math.floor(this.rng() * ENEMY_TURN_INTERVAL_MIN),
    };
    this.state.enemies.push(enemy);
    this.spawnBurst(halfCol + 1, halfRow + 1, 'spawn', 1); // 出生星动画
  }

  // ── 敌方 AI 移动与开火 ───────────────────────────────────────────────────

  private updateEnemies(dt: number, now: number): void {
    const playerCell = halfToCell(this.state.player.halfRow, this.state.player.halfCol);
    for (const enemy of this.state.enemies) {
      this.moveEnemy(enemy, dt, now, playerCell);
      if (shouldEnemyFire(enemy, now, this.rng)) {
        this.fireEnemyShell(enemy, now);
      }
    }
  }

  /** 随机游走 + 偏向转向 + 地形阻挡（不做寻路，原版口径 §14.7） */
  private moveEnemy(enemy: EnemyTank, dt: number, now: number, playerCell: GridPos): void {
    const step = (enemy.speed * dt) / 1000;
    if (step === 0) return;
    let blocked = this.isTankBlocked(enemy.halfRow, enemy.halfCol, enemy.direction, step);

    // 碰墙立即转向；否则到转向周期采样一次（含偏向/随机）
    if (blocked || now - enemy.lastTurnAt >= ENEMY_TURN_INTERVAL_MIN) {
      const newDir = computeEnemyDirection(enemy, this.rng, playerCell, this.baseCell, blocked);
      enemy.lastTurnAt = now;
      if (newDir !== enemy.direction) {
        const snapped = snapToAlignment(enemy.halfRow, enemy.halfCol, enemy.direction, newDir);
        if (canTankOccupy(this.tiles, snapped.halfRow, snapped.halfCol)) {
          enemy.halfRow = snapped.halfRow;
          enemy.halfCol = snapped.halfCol;
        }
        enemy.direction = newDir;
        blocked = this.isTankBlocked(enemy.halfRow, enemy.halfCol, newDir, step);
      }
    }

    if (blocked) return;
    const [dr, dc] = DIR_DELTA[enemy.direction];
    enemy.halfRow += dr * step;
    enemy.halfCol += dc * step;
  }

  /** 沿 dir 前进 step 是否被地形/边界阻挡 */
  private isTankBlocked(
    halfRow: number,
    halfCol: number,
    dir: TankDirection,
    step: number
  ): boolean {
    const [dr, dc] = DIR_DELTA[dir];
    const targetRow = halfRow + dr * step;
    const targetCol = halfCol + dc * step;
    const nr = this.clampHalf(targetRow);
    const nc = this.clampHalf(targetCol);
    // 撞到边界（clamp 后与目标不一致）也算阻挡
    if (nr !== targetRow || nc !== targetCol) return true;
    return !canTankOccupy(this.tiles, nr, nc);
  }

  private clampHalf(v: number): number {
    return Math.max(0, Math.min((GRID_SIZE - 1) * 2, v));
  }

  /** 敌方开火：只发直线炮弹（敌方无导弹，§14.7） */
  private fireEnemyShell(enemy: EnemyTank, now: number): void {
    enemy.lastFireAt = now;
    const [dr, dc] = DIR_DELTA[enemy.direction];
    // 坦克中心（半格）= halfRow + 1
    this.state.shells.push({
      id: this.nextShellId++,
      kind: 'shell',
      owner: 'enemy',
      halfRow: enemy.halfRow + 1 + dr * SHELL_MUZZLE_OFFSET,
      halfCol: enemy.halfCol + 1 + dc * SHELL_MUZZLE_OFFSET,
      direction: enemy.direction,
      speed: enemy.shellSpeed,
      createdAt: now,
    });
    this.sfx?.('shoot');
  }

  // ── 弹丸飞行、碰撞、对消 ─────────────────────────────────────────────────

  private updateShells(dt: number, now: number): void {
    const dropped = this.resolveInterceptions(dt);
    const survivors: TankShell[] = [];
    for (const shell of this.state.shells) {
      if (dropped.has(shell.id)) continue; // 已对消
      if (now - shell.createdAt > SHELL_TTL_MS) continue; // 超时
      if (shell.isFinisher) {
        // 终结导弹：每帧 re-seek 直取目标、无视地形/其他坦克/对消，必然命中（§14.5 #3）
        if (this.updateFinisher(shell, dt, now)) continue;
        survivors.push(shell);
        continue;
      }
      if (shell.kind === 'missile' && shell.owner === 'player') this.reseekMissile(shell);
      this.advanceShell(shell, dt);
      if (this.resolveShellCollision(shell, now)) continue; // 碰撞后移除
      survivors.push(shell);
    }
    this.state.shells = survivors;
  }

  /** 终结导弹追踪：返回 true 表示本帧应移除（命中或目标消失） */
  private updateFinisher(shell: TankShell, dt: number, now: number): boolean {
    const target = this.state.enemies.find((e) => e.id === shell.targetId);
    if (!target) return true; // 目标已亡 → 消失
    const tRow = target.halfRow + 1;
    const tCol = target.halfCol + 1;
    const from = halfToCell(shell.halfRow, shell.halfCol);
    const to = halfToCell(target.halfRow, target.halfCol);
    const path = findMissilePath(this.tiles, from, to, FINISHER_TURN_BUDGET);
    shell.waypoints = path
      ? this.pathToWaypoints(path, target)
      : [{ halfRow: tRow, halfCol: tCol }];
    shell.waypointIndex = 0;
    this.advanceMissile(shell, (shell.speed * dt) / 1000);
    if (
      Math.abs(shell.halfRow - tRow) <= TANK_HIT_RADIUS &&
      Math.abs(shell.halfCol - tCol) <= TANK_HIT_RADIUS
    ) {
      this.applyFinisher(target, now);
      return true;
    }
    return false;
  }

  /** 普通玩家导弹每帧 re-seek 追踪移动目标（§14.16） */
  private reseekMissile(shell: TankShell): void {
    const target = this.state.enemies.find((e) => e.id === shell.targetId);
    if (!target) return; // 目标已亡：沿现有 waypoints 飞完
    const from = halfToCell(shell.halfRow, shell.halfCol);
    const to = halfToCell(target.halfRow, target.halfCol);
    const path = findMissilePath(this.tiles, from, to, MISSILE_TURN_BUDGET);
    if (path && path.length > 1) {
      shell.waypoints = this.pathToWaypoints(path, target);
      shell.waypointIndex = 0;
    }
  }

  /** 玩家直线弹 vs 敌方直线弹对消（仅直线弹，导弹不参与，§14.8） */
  private resolveInterceptions(dt: number): Set<number> {
    const dropped = new Set<number>();
    const shells = this.state.shells;
    for (let i = 0; i < shells.length; i++) {
      const a = shells[i];
      if (a.owner !== 'player' || a.kind !== 'shell' || dropped.has(a.id)) continue;
      for (let j = i + 1; j < shells.length; j++) {
        const b = shells[j];
        if (b.owner !== 'enemy' || b.kind !== 'shell' || dropped.has(b.id)) continue;
        if (!shellPairIntercepts(a, b, dt)) continue;
        dropped.add(a.id);
        dropped.add(b.id);
        this.state.interceptions += 1;
        this.state.score += 10;
        this.spawnEffect(a.halfCol, a.halfRow, '对消!');
        this.sfx?.('hit');
        break;
      }
    }
    return dropped;
  }

  /** 推进弹丸（直线弹沿方向；导弹沿 waypoints） */
  private advanceShell(shell: TankShell, dt: number): void {
    const step = (shell.speed * dt) / 1000;
    if (shell.kind === 'missile') {
      this.advanceMissile(shell, step);
      return;
    }
    const [dr, dc] = DIR_DELTA[shell.direction];
    shell.halfRow += dr * step;
    shell.halfCol += dc * step;
  }

  /** 导弹沿 BFS waypoints 追踪（每帧由发射方 re-seek 更新 waypoints） */
  private advanceMissile(shell: TankShell, step: number): void {
    const wps = shell.waypoints;
    if (!wps || wps.length === 0) {
      const [dr, dc] = DIR_DELTA[shell.direction];
      shell.halfRow += dr * step;
      shell.halfCol += dc * step;
      return;
    }
    let idx = shell.waypointIndex ?? 0;
    let remaining = step;
    while (remaining > 0 && idx < wps.length) {
      const wp = wps[idx];
      const dRow = wp.halfRow - shell.halfRow;
      const dCol = wp.halfCol - shell.halfCol;
      const dist = Math.hypot(dRow, dCol);
      if (dist <= remaining || dist === 0) {
        shell.halfRow = wp.halfRow;
        shell.halfCol = wp.halfCol;
        remaining -= dist;
        idx += 1;
        if (idx < wps.length) shell.direction = dirBetween(wp, wps[idx]);
      } else {
        shell.halfRow += (dRow / dist) * remaining;
        shell.halfCol += (dCol / dist) * remaining;
        shell.direction = dirBetween(shell, wp);
        remaining = 0;
      }
    }
    shell.waypointIndex = idx;
  }

  /** 弹丸碰撞归属；返回 true 表示应移除。伤害模型（玩家弹→敌）属 Phase 4。 */
  private resolveShellCollision(shell: TankShell, now: number): boolean {
    // 出界
    if (
      shell.halfRow < 0 ||
      shell.halfRow > GRID_SIZE * 2 ||
      shell.halfCol < 0 ||
      shell.halfCol > GRID_SIZE * 2
    ) {
      return true;
    }
    const cellRow = Math.floor(shell.halfRow / 2);
    const cellCol = Math.floor(shell.halfCol / 2);
    if (cellRow < 0 || cellRow >= GRID_SIZE || cellCol < 0 || cellCol >= GRID_SIZE) return true;

    const tile = this.tiles[cellRow][cellCol];
    if (tile !== 'empty' && tile !== 'water') {
      return this.resolveShellTerrain(shell, tile, cellRow, cellCol);
    }

    // 击中玩家（敌弹）
    if (shell.owner === 'enemy' && this.shellHitsTank(shell, this.state.player)) {
      this.onPlayerHit(now);
      return true;
    }
    // 击中敌方（玩家弹、非哑弹）
    if (shell.owner === 'player' && !shell.miss) {
      const hit = this.state.enemies.find((e) => this.shellHitsTank(shell, e));
      if (hit !== undefined) {
        const isOwnTarget = hit.id === shell.targetId;
        const isActive = hit.id === this.activeTargetId;
        // 导弹穿过非自身目标的敌坦克，直奔激活目标（§14.5 规则④）
        if (shell.kind === 'missile' && !isOwnTarget) return false;
        if (isActive || isOwnTarget) {
          this.releaseDamage(hit, now); // 中途直接命中 → 血条释放
        } else {
          hit.flashUntil = now + 120;
          this.sfx?.('hit');
        }
        return true;
      }
    }
    return false;
  }

  /** 弹丸与地形交互 */
  private resolveShellTerrain(shell: TankShell, tile: TankTile, row: number, col: number): boolean {
    const isPlayer = shell.owner === 'player';
    // 自家 base/baseWall 对玩家弹免疫（吸收不破坏，§14.2）
    if ((tile === 'base' || tile === 'baseWall') && isPlayer) return true;
    if (tile === 'base') {
      // 敌弹击中大本营 → 基地沦陷
      this.state.baseDestroyed = true;
      this.spawnEffect(shell.halfCol, shell.halfRow, '基地沦陷');
      this.spawnBurst(this.baseCell.col * 2 + 1, this.baseCell.row * 2 + 1, 'base', 2.2);
      this.layers.invalidate(); // 静态层重绘为残破旗标
      this.sfx?.('destroy');
      return true;
    }
    if (tile === 'steel') {
      // 火力 ≥4 可破钢墙（仅玩家弹；敌弹恒不可破，§14.9）
      if (isPlayer && (shell.fireLevel ?? 1) >= 4) {
        this.destroyBrickCell(row, col);
        this.spawnEffect(shell.halfCol, shell.halfRow, '破钢!');
      }
      this.sfx?.('hit');
      return true;
    }
    // baseWall 在 Shovel 期间钢化：吸收敌弹不破坏（§14.9）
    if (tile === 'baseWall' && this.isShovelActive()) {
      this.sfx?.('hit');
      return true;
    }
    // brick / baseWall（敌弹）：按火力破坏
    this.damageBrick(row, col, shell.direction, isPlayer ? (shell.fireLevel ?? 1) : 1);
    this.sfx?.('hit');
    return true;
  }

  /** 弹丸中心是否落入坦克 2×2 半格范围 */
  private shellHitsTank(shell: TankShell, tank: { halfRow: number; halfCol: number }): boolean {
    const centerRow = tank.halfRow + 1;
    const centerCol = tank.halfCol + 1;
    return (
      Math.abs(shell.halfRow - centerRow) <= TANK_HIT_RADIUS &&
      Math.abs(shell.halfCol - centerCol) <= TANK_HIT_RADIUS
    );
  }

  /** 玩家被击中：无敌期免疫，否则 -1 命并重生降级；命尽即 GAME OVER */
  private onPlayerHit(now: number): void {
    const p = this.state.player;
    if (p.invincibleUntil !== undefined && now < p.invincibleUntil) return;
    this.state.playerLives -= 1;
    this.state.lives = this.state.playerLives;
    this.spawnBurst(p.halfCol + 1, p.halfRow + 1, 'explosion', 1.5);
    this.sfx?.('hurt');
    if (this.state.playerLives <= 0) {
      this.gameOver();
      return;
    }
    this.respawnPlayer(now);
  }

  private respawnPlayer(now: number): void {
    const map = tankMapForLevel(this.state.level);
    const spawn = map.playerSpawn;
    const p = this.state.player;
    p.halfRow = spawn.row * 2;
    p.halfCol = spawn.col * 2;
    p.direction = 'up';
    p.fireLevel = 1; // 重生降级（§14.5）
    p.invincibleUntil = now + RESPAWN_INVINCIBLE_MS;
  }

  /** 基地被毁 → GAME OVER（原版一击即毁，§14.10） */
  private checkBaseDestroyed(): void {
    if (this.state.baseDestroyed && this.state.isRunning) {
      this.gameOver();
    }
  }

  /** 浮动提示（击毁/对消/拾取），半格坐标，渲染时换算像素 */
  private spawnEffect(halfCol: number, halfRow: number, text: string): void {
    this.state.effects.push({ x: halfCol, y: halfRow, at: this.frameNow, text });
  }

  private pruneEffects(now: number): void {
    if (this.state.effects.length === 0) return;
    this.state.effects = this.state.effects.filter((e) => now - e.at < EFFECT_TTL_MS);
  }

  /** 视觉爆发（爆炸/出生星/基地大爆），半格中心坐标，size 为 cellSize 倍率 */
  private spawnBurst(x: number, y: number, kind: TankBurst['kind'], size: number): void {
    this.bursts.push({ x, y, at: this.frameNow, kind, size });
  }

  private pruneBursts(now: number): void {
    if (this.bursts.length === 0) return;
    this.bursts = this.bursts.filter((b) => {
      const ttl = b.kind === 'spawn' ? SPAWN_STAR_TTL_MS : BURST_TTL_MS;
      return now - b.at < ttl;
    });
  }

  // ── 道具与关卡推进（Phase 5）────────────────────────────────

  /** 击毁道具载体 → 在其位置掉落随机道具（中心半格坐标） */
  private dropItem(enemy: EnemyTank): void {
    this.state.items.push({
      id: this.nextItemId++,
      kind: rollItemKind(this.rng),
      halfRow: enemy.halfRow + 1,
      halfCol: enemy.halfCol + 1,
      createdAt: this.frameNow,
      expiresAt: this.frameNow + ITEM_TTL_MS,
    });
  }

  /** 道具超时消失 + 玩家拾取判定 */
  private updateItems(now: number): void {
    if (this.state.items.length === 0) return;
    const p = this.state.player;
    const pcRow = p.halfRow + 1;
    const pcCol = p.halfCol + 1;
    const kept: TankItemEntity[] = [];
    for (const item of this.state.items) {
      if (now >= item.expiresAt) continue; // 超时消失
      if (
        Math.abs(item.halfRow - pcRow) <= ITEM_PICKUP_RADIUS &&
        Math.abs(item.halfCol - pcCol) <= ITEM_PICKUP_RADIUS
      ) {
        this.applyItem(item, now); // 拾取
        continue;
      }
      kept.push(item);
    }
    this.state.items = kept;
  }

  /** 应用道具效果（§14.9 四道具：Star/Helmet/Shovel/Tank） */
  private applyItem(item: TankItemEntity, now: number): void {
    const p = this.state.player;
    switch (item.kind) {
      case 'star':
        p.fireLevel = Math.min(MAX_FIRE_LEVEL, p.fireLevel + 1);
        this.spawnEffect(item.halfCol, item.halfRow, `火力 Lv${p.fireLevel}`);
        this.sfx?.('levelup');
        break;
      case 'helmet':
        p.invincibleUntil = now + HELMET_INVINCIBLE_MS;
        this.spawnEffect(item.halfCol, item.halfRow, '无敌!');
        this.sfx?.('heal');
        break;
      case 'shovel':
        this.shovelUntil = now + SHOVEL_MS;
        this.layers.invalidate(); // 静态层重绘为钢墙
        this.spawnEffect(item.halfCol, item.halfRow, '围墙钢化');
        this.sfx?.('heal');
        break;
      case 'tank':
        this.state.playerLives += 1;
        this.state.lives = this.state.playerLives;
        this.spawnEffect(item.halfCol, item.halfRow, '+1 命');
        this.sfx?.('heal');
        break;
    }
  }

  /** Shovel 是否生效中（基地围墙临时钢化） */
  private isShovelActive(): boolean {
    return this.shovelUntil !== null && this.frameNow < this.shovelUntil;
  }

  /** Shovel 到期 → 基地围墙还原（静态层重绘） */
  private updateShovel(now: number): void {
    if (this.shovelUntil !== null && now >= this.shovelUntil) {
      this.shovelUntil = null;
      this.layers.invalidate();
    }
  }

  /**
   * 关卡推进判定（§14.10）：出场队列耗尽且在场敌坦克清空即过关。
   * 挂在 update() 每帧末尾（而非单一击毁路径），杜绝「静默死锁」。
   */
  private checkLevelProgress(): void {
    const s = this.state;
    if (!s.isRunning || s.victory || s.baseDestroyed) return;
    if (s.spawnQueue.length > 0 || s.enemies.length > 0) return;
    s.levelsCleared += 1;
    s.score += 200; // 过关奖励
    this.sfx?.('levelup');
    if (s.levelsCleared >= LEVELS_TO_WIN) {
      s.victory = true;
      this.gameOver(); // 统一结束入口（发 gameover 音效 + 停循环 + onGameOver）
      return;
    }
    this.advanceLevel();
  }

  /** 进入下一关：换地图、重建出场队列、清空实体，玩家回出生点（保留火力与命数） */
  private advanceLevel(): void {
    const s = this.state;
    s.level += 1;
    s.spawnQueue = spawnQueueForLevel(s.level) as TankKind[];
    s.enemies = [];
    s.shells = [];
    s.items = [];
    s.effects = [];
    this.initLevel(); // 载入新地图 tiles + 重置计数器（依赖 s.level）
    const spawn = tankMapForLevel(s.level).playerSpawn;
    s.player.halfRow = spawn.row * 2;
    s.player.halfCol = spawn.col * 2;
    s.player.direction = 'up';
    s.player.invincibleUntil = this.frameNow + RESPAWN_INVINCIBLE_MS; // 过关短暂无敌
    this.spawnEffect(s.player.halfCol + 1, s.player.halfRow + 1, `第 ${s.level} 关`);
  }

  // ── 砖墙破坏（供炮弹碰撞调用）──────────────────────────────────────────

  /**
   * 对砖墙格子施加破坏。shellDir 为炮弹飞行方向。
   * fireLevel ≥5（满级）一次破多格（本格 + 沿飞行方向下一格砖）。
   * 返回 true 表示本格被完全摧毁（变为 empty）。
   */
  protected damageBrick(row: number, col: number, shellDir: TankDirection, fireLevel = 1): boolean {
    if (fireLevel >= 5) {
      this.destroyBrickCell(row, col);
      const [dr, dc] = DIR_DELTA[shellDir];
      const nr = row + dr;
      const nc = col + dc;
      // 满级溅射仅破 brick，不误伤自家 baseWall/base（玩家弹对其免疫）
      if (
        nr >= 0 &&
        nr < GRID_SIZE &&
        nc >= 0 &&
        nc < GRID_SIZE &&
        this.tiles[nr][nc] === 'brick'
      ) {
        this.destroyBrickCell(nr, nc);
      }
      return true;
    }
    const key = `${row},${col}`;
    const current = this.brickDamage.get(key) ?? [false, false, false, false];
    const next = damageQuadrants(current as [boolean, boolean, boolean, boolean], shellDir);
    if (next.every(Boolean)) {
      this.destroyBrickCell(row, col);
      return true;
    }
    this.brickDamage.set(key, next);
    this.layers.invalidate();
    return false;
  }

  /** 彻底清空一个砖/钢格（变 empty）+ 静态层失效 */
  private destroyBrickCell(row: number, col: number): void {
    this.tiles[row][col] = 'empty';
    this.brickDamage.delete(`${row},${col}`);
    this.layers.invalidate(); // 静态层失效 → 下帧重绘地形
  }

  // ── 渲染 ─────────────────────────────────────────────────────────────────

  /** 单元格像素尺寸（正方形格子，居中于 canvas） */
  private cellSize(): number {
    return Math.min(this.canvas.width, this.canvas.height) / GRID_SIZE;
  }

  /** 战场左上角偏移（居中） */
  private offsetX(): number {
    return (this.canvas.width - this.cellSize() * GRID_SIZE) / 2;
  }
  private offsetY(): number {
    return (this.canvas.height - this.cellSize() * GRID_SIZE) / 2;
  }

  /** 静态层：地形瓦片（《Battle City》像素美术，世界色恒定不随主题） */
  private drawTerrain(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    const board = pal.board;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        const tile = this.tiles[r][c];
        const x = ox + c * cs;
        const y = oy + r * cs;
        switch (tile) {
          case 'brick':
            drawBrickTile(ctx, x, y, cs, this.brickDamage.get(`${r},${c}`), board);
            break;
          case 'baseWall':
            // Shovel 期间基地围墙临时钢化（§14.9），否则砖墙
            if (this.isShovelActive()) drawSteelTile(ctx, x, y, cs);
            else drawBrickTile(ctx, x, y, cs, this.brickDamage.get(`${r},${c}`), board);
            break;
          case 'steel':
            drawSteelTile(ctx, x, y, cs);
            break;
          case 'water':
            drawWaterBase(ctx, x, y, cs); // 浪尖在动态层叠加两帧动画
            break;
          case 'base':
            drawBaseTile(ctx, x, y, cs, this.state.baseDestroyed === true);
            break;
          case 'empty':
          default:
            break; // 背景色即空地
        }
      }
    }
    // 战场银灰屏幕框（《Battle City》边框）
    ctx.strokeStyle = BC.steelLo;
    ctx.lineWidth = 2;
    ctx.strokeRect(ox + 1, oy + 1, cs * GRID_SIZE - 2, cs * GRID_SIZE - 2);
  }

  /** 动态层：玩家坦克（金黄履带坦克 + 无敌护盾光环，世界色恒定） */
  private drawPlayer(ctx: CanvasRenderingContext2D): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    const p = this.state.player;
    const cx = ox + (p.halfCol / 2) * cs + cs / 2;
    const cy = oy + (p.halfRow / 2) * cs + cs / 2;
    // 履带相位由位移驱动（无需额外状态）
    const tread = (p.halfRow + p.halfCol) * cs * 0.5;
    drawTank(ctx, cx, cy, cs, p.direction, PLAYER_SKIN, tread, false);
    if (p.invincibleUntil !== undefined && this.frameNow < p.invincibleUntil) {
      drawShield(ctx, cx, cy, cs, this.frameNow);
    }
  }

  /** 动态层：敌方坦克（银灰履带坦克，装甲按剩余段变色 §14.7；受击白闪；携道具红闪） */
  private drawEnemies(ctx: CanvasRenderingContext2D): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    for (const e of this.state.enemies) {
      const cx = ox + (e.halfCol / 2) * cs + cs / 2;
      const cy = oy + (e.halfRow / 2) * cs + cs / 2;
      const tread = (e.halfRow + e.halfCol) * cs * 0.5;
      const flashing = e.flashUntil !== undefined && this.frameNow < e.flashUntil;
      // 携道具闪烁相位换红色载体皮（§14.18：闪烁语义独占）
      const carrier = e.hasItem && Math.floor(this.frameNow / 200) % 2 === 0;
      const skin = carrier ? CARRIER_SKIN : skinForEnemy(e.kind, e.segmentsRemaining);
      drawTank(ctx, cx, cy, cs, e.direction, skin, tread, flashing);
    }
  }

  /** 动态层：弹丸（精美炮弹 / 拐弯导弹，敌我异形；哑弹灰） */
  private drawShells(ctx: CanvasRenderingContext2D): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    for (const s of this.state.shells) {
      const cx = ox + (s.halfCol / 2) * cs;
      const cy = oy + (s.halfRow / 2) * cs;
      if (s.kind === 'missile') {
        drawMissile(ctx, cx, cy, cs, s.direction, s.isFinisher ?? false, this.frameNow);
      } else {
        drawBullet(ctx, cx, cy, cs, s.direction, s.owner, s.miss ?? false);
      }
    }
  }

  /** 动态层：浮动提示（上升 + 淡出） */
  private drawEffects(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    if (this.state.effects.length === 0) return;
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = 'bold 14px sans-serif';
    for (const e of this.state.effects) {
      const t = (this.frameNow - e.at) / EFFECT_TTL_MS;
      const x = ox + (e.x / 2) * cs;
      const y = oy + (e.y / 2) * cs - t * cs * 0.8;
      ctx.fillStyle = alpha(pal.warn, Math.max(0, 1 - t));
      ctx.fillText(e.text, x, y);
    }
  }

  /** 动态层：道具（精美图标，闪烁拾取物，临近过期快闪；§14.18 闪烁语义独占给道具） */
  private drawItems(ctx: CanvasRenderingContext2D): void {
    if (this.state.items.length === 0) return;
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    for (const it of this.state.items) {
      const remain = it.expiresAt - this.frameNow;
      const period = remain < 2000 ? 100 : 250; // 临近过期快闪
      const visible = Math.floor(this.frameNow / period) % 2 === 0;
      const cx = ox + (it.halfCol / 2) * cs;
      const cy = oy + (it.halfRow / 2) * cs;
      drawItemIcon(ctx, cx, cy, cs, it.kind, visible);
    }
  }

  /** 动态层：水面浪尖两帧动画（深蓝底色在静态层） */
  private drawWater(ctx: CanvasRenderingContext2D): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    const frame: 0 | 1 = Math.floor(this.frameNow / 400) % 2 === 0 ? 0 : 1;
    for (let r = 0; r < GRID_SIZE; r++) {
      for (let c = 0; c < GRID_SIZE; c++) {
        if (this.tiles[r][c] !== 'water') continue;
        drawWaterWaves(ctx, ox + c * cs, oy + r * cs, cs, frame);
      }
    }
  }

  /** 动态层：视觉爆发（出生星 / 爆炸 / 基地大爆），坐标为半格中心 */
  private drawBursts(ctx: CanvasRenderingContext2D): void {
    if (this.bursts.length === 0) return;
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    for (const b of this.bursts) {
      const cx = ox + (b.x / 2) * cs;
      const cy = oy + (b.y / 2) * cs;
      const size = cs * b.size;
      if (b.kind === 'spawn') {
        const t = (this.frameNow - b.at) / SPAWN_STAR_TTL_MS;
        drawSpawnStar(ctx, cx, cy, size, Math.min(1, Math.max(0, t)));
      } else {
        const t = (this.frameNow - b.at) / BURST_TTL_MS;
        drawExplosion(ctx, cx, cy, size, Math.min(1, Math.max(0, t)));
      }
    }
  }

  /**
   * 动态层：激活标识（§14.18）。
   * 锁定线（弹种预告）→ 全词常驻 + 血条 → 四角取景框，全部稳态、不闪烁
   * （闪烁语义独占给「携道具」，粗红语义独占给「激活目标」）。
   */
  private drawTargetMarkers(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    if (this.state.enemies.length === 0) return;
    const target = this.activeTarget();
    // 锁定线：仅激活目标，实时预告下一字符弹种
    if (target) this.drawLockLine(ctx, pal, target);
    // 全词常驻 + 血条（激活目标粗红，其余浅灰；无激活目标则全浅灰）
    const boxes: { x: number; y: number; w: number; h: number }[] = [];
    for (const e of this.state.enemies) {
      this.drawEnemyLabel(ctx, pal, e, target !== null && target.id === e.id, boxes);
    }
    // 四角取景框：仅激活目标（色弱非颜色 cue）
    if (target) this.drawCornerFrame(ctx, pal, target);
  }

  /**
   * 锁定线：从玩家炮口拉向激活目标。
   * 实线 = 对轰窗口直线炮弹（可对消）；虚线拐弯 = 导弹（沿 BFS 预测路径，普通 M / 终结 M′）。
   * 弹种在开火瞬间锁定，故这里以「下一字符」的态势预告（§14.16）。
   */
  private drawLockLine(ctx: CanvasRenderingContext2D, pal: CanvasPalette, target: EnemyTank): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    const p = this.state.player;
    const px = ox + ((p.halfCol + 1) / 2) * cs;
    const py = oy + ((p.halfRow + 1) / 2) * cs;
    const tx = ox + ((target.halfCol + 1) / 2) * cs;
    const ty = oy + ((target.halfRow + 1) / 2) * cs;

    const isLast = target.typedCount + 1 >= target.word.length;
    const duel = !isLast && isDuelWindow(this.tiles, p, target);

    ctx.save();
    ctx.lineWidth = 2;
    ctx.strokeStyle = alpha(pal.danger, 0.75);
    ctx.beginPath();
    ctx.moveTo(px, py);
    if (duel) {
      ctx.setLineDash([]);
      ctx.lineTo(tx, ty);
    } else {
      const budget = isLast ? FINISHER_TURN_BUDGET : MISSILE_TURN_BUDGET;
      const from = halfToCell(p.halfRow, p.halfCol);
      const to = halfToCell(target.halfRow, target.halfCol);
      const path = findMissilePath(this.tiles, from, to, budget);
      ctx.setLineDash([6, 4]);
      if (path) {
        for (let i = 1; i < path.length; i++) {
          ctx.lineTo(ox + (path[i].col + 0.5) * cs, oy + (path[i].row + 0.5) * cs);
        }
      }
      ctx.lineTo(tx, ty);
    }
    ctx.stroke();
    ctx.restore();
  }

  /**
   * 单辆敌坦克的头顶标签：血条 + 常驻词。
   * 血条：暗槽=已释放伤害，绿=剩余血量，强调色高亮=已攒未释放（§14.5 可读性兜底）。
   * 词：激活目标粗红（已打字符降透明），其余浅灰常规字重；半透明深色底板 + 相交时错行防叠字。
   */
  private drawEnemyLabel(
    ctx: CanvasRenderingContext2D,
    pal: CanvasPalette,
    e: EnemyTank,
    isActive: boolean,
    boxes: { x: number; y: number; w: number; h: number }[]
  ): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    const x = ox + (e.halfCol / 2) * cs;
    const y = oy + (e.halfRow / 2) * cs;
    const centerX = x + cs / 2;
    const word = e.word;
    const len = word.length;

    const fontSize = Math.max(11, Math.round(cs * 0.32));
    const barH = Math.max(3, Math.round(cs * 0.12));
    const gap = 2;
    const padX = 4;
    const padY = 2;

    // 顶部空间不足（如出生行）则整体挪到坦克下方
    const above = y - oy >= barH + gap + fontSize + padY * 2 + 4;
    const barY = above ? y - gap - barH : y + cs + gap;

    // ── 血条 ──
    const barW = cs;
    ctx.fillStyle = alpha(pal.board, 0.8);
    ctx.fillRect(x, barY, barW, barH);
    if (len > 0) {
      const shown = Math.min(len, e.shownChars) / len;
      const typed = Math.min(len, e.typedCount) / len;
      // 剩余血量（typed → 1）：绿色（红色语义留给激活词）
      if (typed < 1) {
        ctx.fillStyle = pal.success;
        ctx.fillRect(x + typed * barW, barY, (1 - typed) * barW, barH);
      }
      // 已攒未释放（shown → typed）：强调色高亮，释放瞬间转空
      if (typed > shown) {
        ctx.fillStyle = alpha(pal.accent, 0.95);
        ctx.fillRect(x + shown * barW, barY, (typed - shown) * barW, barH);
      }
    }

    // ── 词 ──
    ctx.font = isActive ? `bold ${fontSize}px sans-serif` : `${fontSize}px sans-serif`;
    ctx.textBaseline = 'middle';
    const textW = ctx.measureText(word).width;
    const boxW = textW + padX * 2;
    const boxH = fontSize + padY * 2;
    const boxX = centerX - boxW / 2;
    let boxY = above ? barY - gap - boxH : barY + barH + gap;
    // 防叠字：与已绘词框相交则沿远离坦克方向错开一行
    const shift = above ? -1 : 1;
    let guard = 0;
    while (
      guard < 8 &&
      boxes.some(
        (b) => boxX < b.x + b.w && boxX + boxW > b.x && boxY < b.y + b.h && boxY + boxH > b.y
      )
    ) {
      boxY += shift * (boxH + 2);
      guard += 1;
    }
    boxes.push({ x: boxX, y: boxY, w: boxW, h: boxH });
    const wordCenterY = boxY + boxH / 2;

    // 半透明深色底板（压在砖/钢/水上仍清晰）
    ctx.fillStyle = alpha(pal.board, 0.68);
    ctx.fillRect(boxX, boxY, boxW, boxH);

    if (isActive) {
      this.drawWordProgress(ctx, word, e.typedCount, centerX, wordCenterY, pal);
    } else {
      ctx.fillStyle = pal.muted;
      ctx.textAlign = 'center';
      ctx.fillText(word, centerX, wordCenterY);
    }
  }

  /** 激活词逐字符绘制：已打字符降透明度，未打字符饱满粗红（一眼看出还差几个字符） */
  private drawWordProgress(
    ctx: CanvasRenderingContext2D,
    word: string,
    typedCount: number,
    centerX: number,
    centerY: number,
    pal: CanvasPalette
  ): void {
    ctx.textAlign = 'left';
    const chars = [...word];
    const widths = chars.map((ch) => ctx.measureText(ch).width);
    const total = widths.reduce((a, b) => a + b, 0);
    let cx = centerX - total / 2;
    for (let i = 0; i < chars.length; i++) {
      ctx.fillStyle = i < typedCount ? alpha(pal.danger, 0.32) : pal.danger;
      ctx.fillText(chars[i], cx, centerY);
      cx += widths[i];
    }
    ctx.textAlign = 'center';
  }

  /** 四角取景框套激活坦克（稳态粗红，非颜色冗余 cue；不得闪烁，§14.18） */
  private drawCornerFrame(ctx: CanvasRenderingContext2D, pal: CanvasPalette, e: EnemyTank): void {
    const cs = this.cellSize();
    const ox = this.offsetX();
    const oy = this.offsetY();
    const x = ox + (e.halfCol / 2) * cs;
    const y = oy + (e.halfRow / 2) * cs;
    const arm = cs * 0.3;
    ctx.save();
    ctx.strokeStyle = pal.danger;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(x, y + arm);
    ctx.lineTo(x, y);
    ctx.lineTo(x + arm, y);
    ctx.moveTo(x + cs - arm, y);
    ctx.lineTo(x + cs, y);
    ctx.lineTo(x + cs, y + arm);
    ctx.moveTo(x + cs, y + cs - arm);
    ctx.lineTo(x + cs, y + cs);
    ctx.lineTo(x + cs - arm, y + cs);
    ctx.moveTo(x + arm, y + cs);
    ctx.lineTo(x, y + cs);
    ctx.lineTo(x, y + cs - arm);
    ctx.stroke();
    ctx.restore();
  }

  protected draw(): void {
    const pal = this.getPalette();
    const ctx = this.beginFrame((c) => this.drawTerrain(c, pal));

    // 动态层：水面浪尖 → 实体 → 视觉爆发 → 激活标识
    this.drawWater(ctx);
    this.drawPlayer(ctx);
    this.drawEnemies(ctx);
    this.drawShells(ctx);
    this.drawItems(ctx);
    this.drawBursts(ctx);
    this.drawEffects(ctx, pal);
    this.drawTargetMarkers(ctx, pal);

    // HUD
    this.drawHUD(ctx, pal);

    // 倒计时
    if (this.state.isRunning && this.state.countdown > 0) {
      ctx.fillStyle = pal.scrim;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = pal.accent;
      ctx.font = 'bold 80px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(this.state.countdown), this.canvas.width / 2, this.canvas.height / 2);
    }

    // 暂停遮罩
    if (this.state.isPaused) {
      ctx.fillStyle = pal.scrim;
      ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.fillStyle = pal.warn;
      ctx.font = 'bold 48px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('PAUSED', this.canvas.width / 2, this.canvas.height / 2);
    }

    // 结算页
    if (
      this.state.victory ||
      this.state.baseDestroyed ||
      (!this.state.isRunning && this.state.playerLives <= 0)
    ) {
      this.drawSettlement(ctx, pal);
    }
  }

  private drawHUD(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    ctx.fillStyle = pal.ink;
    ctx.font = '14px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    const s = this.state;
    const remaining = s.enemies.length + s.spawnQueue.length;
    ctx.fillText(
      `命: ${s.playerLives}  火力: Lv${s.player.fireLevel}  关: ${s.level}  剩余: ${remaining}  击毁: ${s.kills}  对消: ${s.interceptions}`,
      8,
      8
    );
  }

  private drawSettlement(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const s = this.state;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.fillStyle = pal.scrimHeavy;
    ctx.fillRect(0, 0, w, h);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    let title: string;
    let color: string;
    if (s.victory) {
      title = '通关胜利！';
      color = pal.success;
    } else if (s.baseDestroyed) {
      title = '基地沦陷';
      color = pal.danger;
    } else {
      title = 'GAME OVER';
      color = pal.danger;
    }
    ctx.fillStyle = color;
    ctx.font = 'bold 42px sans-serif';
    ctx.fillText(title, w / 2, h / 2 - 60);
    ctx.fillStyle = pal.ink;
    ctx.font = '22px sans-serif';
    const total = s.correctChars + s.mistakes;
    const acc = total > 0 ? Math.round((s.correctChars / total) * 100) : 100;
    ctx.fillText(`得分: ${s.score}`, w / 2, h / 2 - 10);
    ctx.fillText(`击毁: ${s.kills}    对消: ${s.interceptions}`, w / 2, h / 2 + 22);
    ctx.fillText(`通关: ${s.levelsCleared}/${LEVELS_TO_WIN}    准确率: ${acc}%`, w / 2, h / 2 + 54);
    ctx.fillText(`基地: ${s.baseDestroyed ? '失守' : '守住'}`, w / 2, h / 2 + 86);
  }
}
