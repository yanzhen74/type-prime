import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  TankBattleGame,
  canTankOccupy,
  snapToAlignment,
  damageQuadrants,
  isVertical,
  computePlayerSpeed,
  shellPairIntercepts,
  pickWordForKind,
  firePenetration,
  TANK_CONTENT,
  PLAYER_SPEED,
  INITIAL_LIVES,
  MAX_ACTIVE_ENEMIES,
  SPAWN_INTERVAL_MS,
  SHELL_TTL_MS,
  rollItemKind,
  MAX_FIRE_LEVEL,
  HELMET_INVINCIBLE_MS,
  LEVELS_TO_WIN,
  ITEM_CARRIER_EVERY,
} from './tank-battle-game.js';
import { TankControls } from './tank-controls.js';
import { TANK_MAPS } from './tank-maps.js';
import { TANK_KIND_STATS } from './tank-ai.js';
import type {
  EnemyTank,
  TankItemEntity,
  TankItemKind,
  TankShell,
  TankState,
  TankTile,
} from '../core/types.js';

// ── 测试工具 ────────────────────────────────────────────────────────────────

function createMockCtx(): CanvasRenderingContext2D {
  const base = { measureText: (t: string) => ({ width: String(t).length * 10 }) };
  return new Proxy(base, {
    get(target, prop) {
      if (prop in target) return (target as Record<string | symbol, unknown>)[prop];
      return () => {};
    },
    set() {
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
}

/** 测试子类：暴露受保护方法与状态 */
class TestTankBattle extends TankBattleGame {
  get s(): TankState {
    return this.state;
  }
  forceRunning(): void {
    this.state.isRunning = true;
    this.state.countdown = 0;
  }
  tick(now: number): void {
    this.update(now);
  }
  getTiles(): TankTile[][] {
    return (this as unknown as { tiles: TankTile[][] }).tiles;
  }
  callDamageBrick(
    row: number,
    col: number,
    dir: 'up' | 'down' | 'left' | 'right',
    fireLevel = 1
  ): boolean {
    return (
      this as unknown as {
        damageBrick: (
          r: number,
          c: number,
          d: 'up' | 'down' | 'left' | 'right',
          fl?: number
        ) => boolean;
      }
    ).damageBrick(row, col, dir, fireLevel);
  }
  /** 直接驱动打字输入（绕过 acceptsInput 门控，单测 onChar 逻辑） */
  char(c: string): void {
    (this as unknown as { onChar: (c: string) => void }).onChar(c);
  }
  /** 写入/读取当前激活目标 id（面向选词结果） */
  setActive(id: number | null): void {
    (this as unknown as { activeTargetId: number | null }).activeTargetId = id;
  }
  activeId(): number | null {
    return (this as unknown as { activeTargetId: number | null }).activeTargetId;
  }
  /** 直接触发击毁（测道具掉落） */
  kill(enemy: EnemyTank): void {
    (this as unknown as { killEnemy: (e: EnemyTank) => void }).killEnemy(enemy);
  }
  /** Shovel 是否生效中（基地围墙钢化） */
  shovelActive(): boolean {
    return (this as unknown as { isShovelActive: () => boolean }).isShovelActive();
  }
}

/** 全空 13×13 瓦片矩阵 */
function emptyTiles(): TankTile[][] {
  return Array.from({ length: 13 }, () => Array(13).fill('empty') as TankTile[]);
}

// ── 纯函数测试 ──────────────────────────────────────────────────────────────

describe('isVertical', () => {
  it('up/down → true', () => {
    expect(isVertical('up')).toBe(true);
    expect(isVertical('down')).toBe(true);
  });
  it('left/right → false', () => {
    expect(isVertical('left')).toBe(false);
    expect(isVertical('right')).toBe(false);
  });
});

describe('canTankOccupy', () => {
  it('全空地图任意位置均可占据', () => {
    const tiles = emptyTiles();
    expect(canTankOccupy(tiles, 0, 0)).toBe(true);
    expect(canTankOccupy(tiles, 12, 12)).toBe(true);
    expect(canTankOccupy(tiles, 24, 24)).toBe(true);
  });

  it('超出边界不可占据', () => {
    const tiles = emptyTiles();
    expect(canTankOccupy(tiles, -1, 0)).toBe(false);
    expect(canTankOccupy(tiles, 0, -1)).toBe(false);
    expect(canTankOccupy(tiles, 25, 0)).toBe(false); // 25+1=26 → cell 13 → OOB
    expect(canTankOccupy(tiles, 0, 25)).toBe(false);
  });

  it('砖墙位置不可占据', () => {
    const tiles = emptyTiles();
    tiles[3][4] = 'brick';
    // 坦克左上角 (6,8) 占 cell (3,4)
    expect(canTankOccupy(tiles, 6, 8)).toBe(false);
    // 坦克左上角 (6,7) 占 cell (3,3)-(3,4) → 仍碰砖
    expect(canTankOccupy(tiles, 6, 7)).toBe(false);
    // 坦克左上角 (6,6) 占 cell (3,3) → 不碰砖
    expect(canTankOccupy(tiles, 6, 6)).toBe(true);
  });

  it('水面不可占据', () => {
    const tiles = emptyTiles();
    tiles[5][5] = 'water';
    expect(canTankOccupy(tiles, 10, 10)).toBe(false);
  });

  it('半格偏移时跨两格检测', () => {
    const tiles = emptyTiles();
    tiles[2][3] = 'brick';
    // halfRow=3 → cells 1-2; halfCol=6 → cell 3 → 碰砖
    expect(canTankOccupy(tiles, 3, 6)).toBe(false);
    // halfRow=2 → cell 1 only; halfCol=6 → cell 3 → 不碰 (2,3)
    expect(canTankOccupy(tiles, 2, 6)).toBe(true);
  });

  it('小数位置前缘探入墙格即判挡（防坦克陷墙半格）', () => {
    const tiles = emptyTiles();
    tiles[3][4] = 'brick'; // cell row3 = 半格 [6,8)
    // 贴墙齐平（整数位，前缘恰在 6）合法
    expect(canTankOccupy(tiles, 4, 8)).toBe(true);
    // 移动中浮点位置前缘探入 cell3 → 必须判挡（旧 +1 口径会漏判）
    expect(canTankOccupy(tiles, 4.5, 8)).toBe(false);
    expect(canTankOccupy(tiles, 4.99, 8)).toBe(false);
    // 水平方向同理：col4 = 半格 [8,10)
    expect(canTankOccupy(tiles, 6, 6)).toBe(true);
    expect(canTankOccupy(tiles, 6, 7.5)).toBe(false);
  });
});

describe('snapToAlignment', () => {
  it('垂直→水平：吸附 row', () => {
    const result = snapToAlignment(5.3, 8.0, 'up', 'left');
    expect(result.halfRow).toBe(5);
    expect(result.halfCol).toBe(8);
  });

  it('水平→垂直：吸附 col', () => {
    const result = snapToAlignment(6.0, 7.6, 'left', 'down');
    expect(result.halfRow).toBe(6);
    expect(result.halfCol).toBe(8);
  });

  it('同轴转向不吸附', () => {
    const result = snapToAlignment(5.3, 8.7, 'up', 'down');
    expect(result.halfRow).toBe(5.3);
    expect(result.halfCol).toBe(8.7);
  });

  it('已在整数位则不变', () => {
    const result = snapToAlignment(6.0, 8.0, 'up', 'right');
    expect(result.halfRow).toBe(6);
    expect(result.halfCol).toBe(8);
  });
});

describe('damageQuadrants', () => {
  const fresh: [boolean, boolean, boolean, boolean] = [false, false, false, false];

  it('向上飞 → 损坏下方两象限', () => {
    expect(damageQuadrants(fresh, 'up')).toEqual([false, false, true, true]);
  });
  it('向下飞 → 损坏上方两象限', () => {
    expect(damageQuadrants(fresh, 'down')).toEqual([true, true, false, false]);
  });
  it('向左飞 → 损坏右方两象限', () => {
    expect(damageQuadrants(fresh, 'left')).toEqual([false, true, false, true]);
  });
  it('向右飞 → 损坏左方两象限', () => {
    expect(damageQuadrants(fresh, 'right')).toEqual([true, false, true, false]);
  });

  it('两次不同方向可完全摧毁', () => {
    const first = damageQuadrants(fresh, 'up');
    const second = damageQuadrants(first, 'down');
    expect(second).toEqual([true, true, true, true]);
  });

  it('同方向重复不叠加', () => {
    const first = damageQuadrants(fresh, 'up');
    const second = damageQuadrants(first, 'up');
    expect(second).toEqual([false, false, true, true]);
  });
});

describe('computePlayerSpeed', () => {
  it('默认倍率返回 PLAYER_SPEED', () => {
    expect(computePlayerSpeed(1)).toBe(PLAYER_SPEED);
  });
  it('倍率放大', () => {
    expect(computePlayerSpeed(2)).toBe(PLAYER_SPEED * 2);
  });
});

// ── 游戏类测试 ──────────────────────────────────────────────────────────────

describe('TankBattleGame', () => {
  let canvas: HTMLCanvasElement;
  let controls: TankControls;
  let game: TestTankBattle;

  beforeEach(() => {
    document.body.innerHTML = '<canvas id="tank-canvas" width="520" height="520"></canvas>';
    canvas = document.getElementById('tank-canvas') as HTMLCanvasElement;
    // jsdom 没有真实 canvas，用 mock ctx
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
    controls = new TankControls({ isActive: () => true });
    controls.attach();
    game = new TestTankBattle('tank-canvas', vi.fn(), vi.fn(), {
      controls,
      rng: () => 0.5,
      startingLevel: 1,
    });
  });

  it('createState 初始化正确', () => {
    const s = game.s;
    expect(s.mapId).toBe(TANK_MAPS[0].id);
    expect(s.playerLives).toBe(INITIAL_LIVES);
    expect(s.player.direction).toBe('up');
    expect(s.player.fireLevel).toBe(1);
    expect(s.kills).toBe(0);
    expect(s.victory).toBe(false);
  });

  it('玩家出生点为地图 playerSpawn 的半格坐标', () => {
    const map = TANK_MAPS[0];
    const s = game.s;
    expect(s.player.halfRow).toBe(map.playerSpawn.row * 2);
    expect(s.player.halfCol).toBe(map.playerSpawn.col * 2);
  });

  it('按住方向键后 tick 推进玩家位置', () => {
    game.forceRunning();
    // 玩家初始朝 up，出生点在底部；向上移动
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }));
    const startRow = game.s.player.halfRow;
    game.tick(0);
    game.tick(100); // dt=100ms → displacement = 3 * 0.1 = 0.3 半格
    expect(game.s.player.halfRow).toBeLessThan(startRow);
  });

  it('碰墙后停下', () => {
    game.forceRunning();
    // 把玩家放到靠近砖墙的位置，朝墙移动
    const s = game.s;
    // 地图 1 row6 全是砖墙（col6 为关口），把玩家放到 (10, 0) 即 row7 上方
    // 让玩家朝 up 移动直到碰 row6 砖墙
    s.player.halfRow = 14; // row7
    s.player.halfCol = 0; // col0
    s.player.direction = 'up';
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }));
    // 多次 tick 让玩家撞到 row6 的砖墙
    for (let t = 0; t < 5000; t += 16) {
      game.tick(t);
    }
    // 应该停在 row6 下方（halfRow >= 12，因为 cell row6 的半格起点是 12）
    expect(game.s.player.halfRow).toBeGreaterThanOrEqual(12);
  });

  it('转向时执行半格对齐', () => {
    game.forceRunning();
    const s = game.s;
    // 手动设置一个非整数位置
    s.player.halfRow = 10;
    s.player.halfCol = 7.3;
    s.player.direction = 'left'; // 水平移动中
    // 转向 up（垂直）→ 应吸附 col 到最近整数
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ArrowUp' }));
    game.tick(0);
    game.tick(16);
    expect(Number.isInteger(game.s.player.halfCol)).toBe(true);
  });

  it('damageBrick 两次不同方向完全摧毁砖墙', () => {
    const tiles = game.getTiles();
    // 找一个砖墙格
    let brickRow = -1,
      brickCol = -1;
    for (let r = 0; r < 13 && brickRow < 0; r++) {
      for (let c = 0; c < 13; c++) {
        if (tiles[r][c] === 'brick') {
          brickRow = r;
          brickCol = c;
          break;
        }
      }
    }
    expect(brickRow).toBeGreaterThanOrEqual(0);
    // 第一次：从下方击中（炮弹向上飞）
    const first = game.callDamageBrick(brickRow, brickCol, 'up');
    expect(first).toBe(false); // 未完全摧毁
    expect(tiles[brickRow][brickCol]).toBe('brick');
    // 第二次：从上方击中（炮弹向下飞）
    const second = game.callDamageBrick(brickRow, brickCol, 'down');
    expect(second).toBe(true); // 完全摧毁
    expect(tiles[brickRow][brickCol]).toBe('empty');
  });

  it('不移动时位置不变', () => {
    game.forceRunning();
    const startRow = game.s.player.halfRow;
    const startCol = game.s.player.halfCol;
    game.tick(0);
    game.tick(100);
    expect(game.s.player.halfRow).toBe(startRow);
    expect(game.s.player.halfCol).toBe(startCol);
  });
});

// ── Phase 3：对消纯函数（合成时间单测，§14.8）──────────────────────────────

function makeShell(overrides: Partial<TankShell> = {}): TankShell {
  return {
    id: 1,
    kind: 'shell',
    owner: 'enemy',
    halfRow: 0,
    halfCol: 0,
    direction: 'down',
    speed: 8,
    createdAt: 0,
    ...overrides,
  };
}

function makeEnemy(overrides: Partial<EnemyTank> = {}): EnemyTank {
  const stats = TANK_KIND_STATS.basic;
  return {
    id: 1,
    kind: 'basic',
    halfRow: 0,
    halfCol: 0,
    direction: 'down',
    word: '',
    typedCount: 0,
    shownChars: 0,
    segments: stats.segments,
    segmentsRemaining: stats.segments,
    speed: stats.speed * 2,
    shellSpeed: stats.shellSpeed * 2,
    hasItem: false,
    lastFireAt: 0,
    lastTurnAt: 0,
    ...overrides,
  };
}

describe('shellPairIntercepts（对消判定）', () => {
  it('相向直线弹在扫过距离内 → 对消', () => {
    const a = makeShell({ owner: 'player', direction: 'up', halfRow: 5, halfCol: 4 });
    const b = makeShell({ owner: 'enemy', direction: 'down', halfRow: 5.4, halfCol: 4 });
    expect(shellPairIntercepts(a, b, 16)).toBe(true);
  });

  it('高速相向：单帧点距漏判，扫过半径捕获', () => {
    const a = makeShell({ owner: 'player', direction: 'down', halfRow: 0, halfCol: 4, speed: 8 });
    const b = makeShell({ owner: 'enemy', direction: 'up', halfRow: 3, halfCol: 4, speed: 8 });
    expect(shellPairIntercepts(a, b, 0)).toBe(false); // dt=0：相距 3 > 0.6
    expect(shellPairIntercepts(a, b, 1000)).toBe(true); // 大 dt：相对扫过 16 覆盖
  });

  it('同向不对消', () => {
    const a = makeShell({ owner: 'player', direction: 'up', halfRow: 5, halfCol: 4 });
    const b = makeShell({ owner: 'enemy', direction: 'up', halfRow: 5.2, halfCol: 4 });
    expect(shellPairIntercepts(a, b, 100)).toBe(false);
  });

  it('同阵营不对消', () => {
    const a = makeShell({ owner: 'enemy', direction: 'up', halfRow: 5, halfCol: 4 });
    const b = makeShell({ owner: 'enemy', direction: 'down', halfRow: 5.2, halfCol: 4 });
    expect(shellPairIntercepts(a, b, 100)).toBe(false);
  });

  it('导弹不参与对消', () => {
    const a = makeShell({
      owner: 'player',
      kind: 'missile',
      direction: 'up',
      halfRow: 5,
      halfCol: 4,
    });
    const b = makeShell({ owner: 'enemy', direction: 'down', halfRow: 5.2, halfCol: 4 });
    expect(shellPairIntercepts(a, b, 100)).toBe(false);
  });

  it('垂直偏差过大不对消', () => {
    const a = makeShell({ owner: 'player', direction: 'up', halfRow: 5, halfCol: 4 });
    const b = makeShell({ owner: 'enemy', direction: 'down', halfRow: 5.2, halfCol: 8 });
    expect(shellPairIntercepts(a, b, 100)).toBe(false);
  });
});

// ── Phase 3：敌方与弹丸游戏循环 ─────────────────────────────────────────────

describe('TankBattleGame 敌方与弹丸（Phase 3）', () => {
  function makeGame(rng: () => number = () => 0.5): TestTankBattle {
    document.body.innerHTML = '<canvas id="tank-canvas" width="520" height="520"></canvas>';
    const canvas = document.getElementById('tank-canvas') as HTMLCanvasElement;
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
    const controls = new TankControls({ isActive: () => true });
    controls.attach();
    const g = new TestTankBattle('tank-canvas', vi.fn(), vi.fn(), {
      controls,
      rng,
      startingLevel: 1,
    });
    g.forceRunning();
    return g;
  }

  it('首个符合帧即生成敌坦克，出场队列 -1', () => {
    const g = makeGame();
    const q0 = g.s.spawnQueue.length;
    g.tick(0);
    expect(g.s.enemies.length).toBe(1);
    expect(g.s.spawnQueue.length).toBe(q0 - 1);
  });

  it('同时在场敌坦克不超过 MAX_ACTIVE_ENEMIES', () => {
    const g = makeGame();
    for (let t = 0; t < SPAWN_INTERVAL_MS * 6; t += 500) g.tick(t);
    expect(g.s.enemies.length).toBe(MAX_ACTIVE_ENEMIES);
  });

  it('敌坦克朝下移动（rng=0.5 不触发偏向/随机转向）', () => {
    const g = makeGame();
    g.s.enemies.push(makeEnemy({ halfRow: 0, halfCol: 0, direction: 'down' }));
    const start = g.s.enemies[0].halfRow;
    g.tick(0);
    g.tick(200);
    expect(g.s.enemies[0].halfRow).toBeGreaterThan(start);
    expect(g.s.enemies[0].direction).toBe('down');
  });

  it('敌坦克到间隔后开火产生直线炮弹', () => {
    const g = makeGame(() => 0.01); // rng 命中 1/32 开火
    g.s.enemies.push(makeEnemy({ halfRow: 0, halfCol: 0, direction: 'down', lastFireAt: 0 }));
    g.tick(0);
    g.tick(1000);
    expect(g.s.shells.some((s) => s.owner === 'enemy' && s.kind === 'shell')).toBe(true);
  });

  it('敌弹击中大本营 → baseDestroyed + GAME OVER', () => {
    const g = makeGame();
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'down', halfRow: 24, halfCol: 12, createdAt: 0 })
    );
    g.tick(0);
    expect(g.s.baseDestroyed).toBe(true);
    expect(g.s.isRunning).toBe(false);
  });

  it('玩家弹对自家基地免疫（吸收不破坏）', () => {
    const g = makeGame();
    g.s.shells.push(
      makeShell({ owner: 'player', direction: 'down', halfRow: 24, halfCol: 12, createdAt: 0 })
    );
    g.tick(0);
    expect(g.s.baseDestroyed).toBe(false);
    expect(g.s.isRunning).toBe(true);
    expect(g.s.shells.length).toBe(0);
  });

  it('敌弹击中玩家 → 命数 -1 + 重生无敌', () => {
    const g = makeGame();
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'down', halfRow: 25, halfCol: 7, createdAt: 0 })
    );
    g.tick(0);
    expect(g.s.playerLives).toBe(INITIAL_LIVES - 1);
    expect(g.s.player.invincibleUntil).toBeGreaterThan(0);
  });

  it('玩家弹与敌弹对消 → interceptions +1，双双移除', () => {
    const g = makeGame();
    g.s.shells.push(
      makeShell({ id: 1, owner: 'player', direction: 'up', halfRow: 8, halfCol: 8, createdAt: 0 })
    );
    g.s.shells.push(
      makeShell({
        id: 2,
        owner: 'enemy',
        direction: 'down',
        halfRow: 8.4,
        halfCol: 8,
        createdAt: 0,
      })
    );
    g.tick(0);
    expect(g.s.interceptions).toBe(1);
    expect(g.s.shells.length).toBe(0);
  });

  it('弹丸超时（TTL）后移除', () => {
    const g = makeGame();
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'down', halfRow: 0, halfCol: 0, createdAt: 0 })
    );
    g.tick(0);
    expect(g.s.shells.length).toBe(1);
    g.tick(SHELL_TTL_MS + 1);
    expect(g.s.shells.length).toBe(0);
  });

  it('导弹沿 waypoints 追踪并转向', () => {
    const g = makeGame();
    g.s.shells.push(
      makeShell({
        owner: 'player',
        kind: 'missile',
        halfRow: 8,
        halfCol: 0,
        direction: 'right',
        speed: 8,
        createdAt: 0,
        waypoints: [{ halfRow: 8, halfCol: 10 }],
        waypointIndex: 0,
      })
    );
    g.tick(0);
    g.tick(50);
    const m = g.s.shells[0];
    expect(m.halfCol).toBeGreaterThan(0);
    expect(m.direction).toBe('right');
  });

  it('敌弹破砖：击中砖墙触发四分之一格破坏', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    // MAP_GATE row3 col1 为砖墙（.###.....###. → col1='#'）
    expect(tiles[3][1]).toBe('brick');
    // 弹丸置于砖墙格中心，方向 down
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'down', halfRow: 7, halfCol: 3, createdAt: 0 })
    );
    g.tick(0);
    expect(g.s.shells.length).toBe(0); // 被砖墙吸收
  });
});

// ── Phase 4：打字与火力 ─────────────────────────────────────────────────────

describe('pickWordForKind / firePenetration（纯函数）', () => {
  it('装甲 → 长词池；其余 → 短词池', () => {
    expect(TANK_CONTENT.long).toContain(pickWordForKind('armor', () => 0));
    for (const kind of ['basic', 'fast', 'power'] as const) {
      expect(TANK_CONTENT.short).toContain(pickWordForKind(kind, () => 0));
    }
  });

  it('rng 决定词池内选词', () => {
    expect(pickWordForKind('basic', () => 0)).toBe(TANK_CONTENT.short[0]);
    expect(pickWordForKind('basic', () => 0.999)).toBe(
      TANK_CONTENT.short[TANK_CONTENT.short.length - 1]
    );
  });

  it('火力穿透：Lv1-2→1、Lv3-4→2、Lv5→3', () => {
    expect(firePenetration(1)).toBe(1);
    expect(firePenetration(2)).toBe(1);
    expect(firePenetration(3)).toBe(2);
    expect(firePenetration(4)).toBe(2);
    expect(firePenetration(5)).toBe(3);
  });
});

describe('TankBattleGame 打字与火力（Phase 4）', () => {
  function makeGame(rng: () => number = () => 0.5): TestTankBattle {
    document.body.innerHTML = '<canvas id="tank-canvas" width="520" height="520"></canvas>';
    const canvas = document.getElementById('tank-canvas') as HTMLCanvasElement;
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
    const controls = new TankControls({ isActive: () => true });
    controls.attach();
    const g = new TestTankBattle('tank-canvas', vi.fn(), vi.fn(), {
      controls,
      rng,
      startingLevel: 1,
    });
    g.forceRunning();
    g.s.spawnQueue.length = 0; // 关闭自动生成，隔离打字测试
    return g;
  }

  it('正确字符 → typedCount+1、correctChars+1、发射弹丸', () => {
    const g = makeGame();
    const e = makeEnemy({ id: 7, word: 'cat', typedCount: 0, shownChars: 0 });
    g.s.enemies.push(e);
    g.setActive(7);
    const c0 = g.s.correctChars;
    g.char('c');
    expect(e.typedCount).toBe(1);
    expect(g.s.correctChars).toBe(c0 + 1);
    expect(g.s.shells.length).toBe(1);
    expect(g.s.shells[0].owner).toBe('player');
  });

  it('expectedChar 返回激活目标下一字符；切换不重置各自进度', () => {
    const g = makeGame();
    const e1 = makeEnemy({ id: 7, word: 'cat', typedCount: 1 });
    const e2 = makeEnemy({ id: 8, word: 'dog', typedCount: 0 });
    g.s.enemies.push(e1, e2);
    g.setActive(7);
    expect(g.expectedChar()).toBe('a');
    g.setActive(8);
    expect(g.expectedChar()).toBe('d');
    expect(e1.typedCount).toBe(1); // 逐敌可恢复进度
    e2.typedCount = 3;
    expect(g.expectedChar()).toBeNull(); // 打完 → 无下一字符
  });

  it('错误字符 → 灰色哑弹（miss）、typedCount 不变、计入 mistakes', () => {
    const g = makeGame();
    const e = makeEnemy({ id: 7, word: 'cat', typedCount: 0 });
    g.s.enemies.push(e);
    g.setActive(7);
    const m0 = g.s.mistakes;
    g.char('z'); // 期望 'c'
    expect(e.typedCount).toBe(0);
    expect(g.s.mistakes).toBe(m0 + 1);
    expect(g.s.shells.length).toBe(1);
    expect(g.s.shells[0].miss).toBe(true);
    expect(g.s.shells[0].char).toBe('z');
  });

  it('激活下输入最后字符 → 终结导弹（isFinisher + targetId）', () => {
    const g = makeGame();
    const e = makeEnemy({ id: 7, word: 'cat', typedCount: 2 });
    g.s.enemies.push(e);
    g.setActive(7);
    g.char('t'); // word[2] → typedCount 3 >= 3 → 最后一击
    const fin = g.s.shells.find((s) => s.isFinisher);
    expect(fin).toBeDefined();
    expect(fin?.kind).toBe('missile');
    expect(fin?.targetId).toBe(7);
  });

  it('无激活目标输入 → 沿炮口直线弹轰砖、不计错不充能', () => {
    const g = makeGame();
    g.setActive(null);
    const m0 = g.s.mistakes;
    const c0 = g.s.correctChars;
    g.char('x');
    expect(g.s.shells.length).toBe(1);
    expect(g.s.shells[0].kind).toBe('shell');
    expect(g.s.shells[0].miss).toBeUndefined();
    expect(g.s.mistakes).toBe(m0);
    expect(g.s.correctChars).toBe(c0);
  });

  it('玩家弹中途命中激活目标 → shownChars 追平 typedCount（血条释放）', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    for (let r = 3; r <= 5; r++) for (let c = 2; c <= 4; c++) tiles[r][c] = 'empty';
    const e = makeEnemy({
      id: 7,
      word: 'abcd',
      typedCount: 2,
      shownChars: 0,
      halfRow: 8,
      halfCol: 6,
    });
    g.s.enemies.push(e);
    g.setActive(7);
    g.s.shells.push(
      makeShell({
        owner: 'player',
        kind: 'shell',
        targetId: 7,
        halfRow: 9,
        halfCol: 7,
        direction: 'up',
        createdAt: 0,
      })
    );
    g.tick(0);
    expect(e.shownChars).toBe(2);
  });

  it('终结导弹命中装甲：Lv1 穿 1 段（未毁 → 归零换词续打）', () => {
    const g = makeGame();
    const e = makeEnemy({
      id: 7,
      kind: 'armor',
      word: 'abc',
      typedCount: 0,
      segments: 3,
      segmentsRemaining: 3,
      halfRow: 8,
      halfCol: 6,
    });
    g.s.enemies.push(e);
    g.s.player.fireLevel = 1;
    g.s.shells.push(
      makeShell({
        owner: 'player',
        kind: 'missile',
        isFinisher: true,
        targetId: 7,
        halfRow: 9,
        halfCol: 7,
        createdAt: 0,
      })
    );
    g.tick(0);
    expect(e.segmentsRemaining).toBe(2);
    expect(e.typedCount).toBe(0);
    expect(e.word).not.toBe('abc'); // 换下一遍词
    expect(g.s.enemies.some((x) => x.id === 7)).toBe(true);
  });

  it('终结导弹满级火力 → 穿透 3 段直接击毁装甲', () => {
    const g = makeGame();
    const e = makeEnemy({
      id: 7,
      kind: 'armor',
      word: 'abc',
      segments: 3,
      segmentsRemaining: 3,
      halfRow: 8,
      halfCol: 6,
    });
    g.s.enemies.push(e);
    g.s.player.fireLevel = 5;
    g.s.shells.push(
      makeShell({
        owner: 'player',
        kind: 'missile',
        isFinisher: true,
        targetId: 7,
        halfRow: 9,
        halfCol: 7,
        createdAt: 0,
      })
    );
    const k0 = g.s.kills;
    g.tick(0);
    expect(g.s.enemies.some((x) => x.id === 7)).toBe(false);
    expect(g.s.kills).toBe(k0 + 1);
  });

  it('面向选词：正前方共线可达敌坦克成为激活目标', () => {
    const g = makeGame();
    const p = g.s.player;
    const tiles = g.getTiles();
    const pRow = Math.floor(p.halfRow / 2);
    const pCol = Math.floor(p.halfCol / 2);
    for (let r = 0; r <= pRow; r++) tiles[r][pCol] = 'empty';
    g.s.enemies.push(
      makeEnemy({ id: 7, halfRow: (pRow - 3) * 2, halfCol: p.halfCol, direction: 'down' })
    );
    g.tick(0);
    expect(g.activeId()).toBe(7);
  });

  it('火力 ≥4 玩家弹可破钢墙', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    tiles[6][6] = 'steel';
    g.s.player.fireLevel = 4;
    g.s.shells.push(
      makeShell({
        owner: 'player',
        kind: 'shell',
        direction: 'down',
        halfRow: 13,
        halfCol: 13,
        fireLevel: 4,
        createdAt: 0,
      })
    );
    g.tick(0);
    expect(tiles[6][6]).toBe('empty');
  });

  it('火力 <4 玩家弹不可破钢墙（吸收消失）', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    tiles[6][6] = 'steel';
    g.s.shells.push(
      makeShell({
        owner: 'player',
        kind: 'shell',
        direction: 'down',
        halfRow: 13,
        halfCol: 13,
        fireLevel: 1,
        createdAt: 0,
      })
    );
    g.tick(0);
    expect(tiles[6][6]).toBe('steel');
    expect(g.s.shells.length).toBe(0);
  });

  it('Lv5 破砖：本格 + 沿方向下一格砖一并摧毁', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    tiles[6][6] = 'brick';
    tiles[7][6] = 'brick';
    expect(g.callDamageBrick(6, 6, 'down', 5)).toBe(true);
    expect(tiles[6][6]).toBe('empty');
    expect(tiles[7][6]).toBe('empty'); // 满级溅射
  });

  it('Lv<5 破砖：四分之一格渐进破坏，不溅射下一格', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    tiles[6][6] = 'brick';
    tiles[7][6] = 'brick';
    expect(g.callDamageBrick(6, 6, 'down', 1)).toBe(false);
    expect(tiles[6][6]).toBe('brick');
    expect(tiles[7][6]).toBe('brick');
  });
});

// ── Phase 5：道具与关卡（§14.9 四道具 / §14.10 关卡推进）────────────────────

function makeItem(overrides: Partial<TankItemEntity> = {}): TankItemEntity {
  return {
    id: 1,
    kind: 'star',
    halfRow: 0,
    halfCol: 0,
    createdAt: 0,
    expiresAt: 1e9,
    ...overrides,
  };
}

describe('rollItemKind（纯函数）', () => {
  it('rng 均匀映射到四道具', () => {
    expect(rollItemKind(() => 0)).toBe('star');
    expect(rollItemKind(() => 0.25)).toBe('helmet');
    expect(rollItemKind(() => 0.5)).toBe('shovel');
    expect(rollItemKind(() => 0.75)).toBe('tank');
    expect(rollItemKind(() => 0.999)).toBe('tank');
  });
});

describe('TankBattleGame 道具与关卡（Phase 5）', () => {
  // running 缺省 false：隔离关卡推进（checkLevelProgress 需 isRunning），
  // 让道具拾取/弹丸碰撞等 update 子步骤单独可测。
  function makeGame(rng: () => number = () => 0.5, running = false): TestTankBattle {
    document.body.innerHTML = '<canvas id="tank-canvas" width="520" height="520"></canvas>';
    const canvas = document.getElementById('tank-canvas') as HTMLCanvasElement;
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
    const controls = new TankControls({ isActive: () => true });
    controls.attach();
    const g = new TestTankBattle('tank-canvas', vi.fn(), vi.fn(), {
      controls,
      rng,
      startingLevel: 1,
    });
    g.s.spawnQueue.length = 0;
    if (running) g.forceRunning();
    return g;
  }

  /** 把道具放到玩家中心（必定进入拾取半径） */
  function giveItem(g: TestTankBattle, kind: TankItemKind): void {
    const p = g.s.player;
    g.s.items.push(makeItem({ kind, halfRow: p.halfRow + 1, halfCol: p.halfCol + 1 }));
  }

  /** 找到地图中第一个 baseWall 瓦片（基地围墙） */
  function findBaseWall(g: TestTankBattle): { row: number; col: number } {
    const tiles = g.getTiles();
    for (let r = 0; r < 13; r++) {
      for (let c = 0; c < 13; c++) {
        if (tiles[r][c] === 'baseWall') return { row: r, col: c };
      }
    }
    throw new Error('地图无 baseWall');
  }

  it('拾取 Star → 火力 +1', () => {
    const g = makeGame();
    g.s.player.fireLevel = 1;
    giveItem(g, 'star');
    g.tick(0);
    expect(g.s.player.fireLevel).toBe(2);
    expect(g.s.items.length).toBe(0);
  });

  it('Star 火力封顶 MAX_FIRE_LEVEL', () => {
    const g = makeGame();
    g.s.player.fireLevel = MAX_FIRE_LEVEL;
    giveItem(g, 'star');
    g.tick(0);
    expect(g.s.player.fireLevel).toBe(MAX_FIRE_LEVEL);
  });

  it('拾取 Helmet → 临时无敌 HELMET_INVINCIBLE_MS', () => {
    const g = makeGame();
    giveItem(g, 'helmet');
    g.tick(1000);
    expect(g.s.player.invincibleUntil).toBe(1000 + HELMET_INVINCIBLE_MS);
  });

  it('拾取 Shovel → 基地围墙钢化生效', () => {
    const g = makeGame();
    giveItem(g, 'shovel');
    g.tick(1000);
    expect(g.shovelActive()).toBe(true);
  });

  it('拾取 Tank → 命数 +1（playerLives 与 lives 同步）', () => {
    const g = makeGame();
    const l0 = g.s.playerLives;
    giveItem(g, 'tank');
    g.tick(0);
    expect(g.s.playerLives).toBe(l0 + 1);
    expect(g.s.lives).toBe(l0 + 1);
  });

  it('道具超时（TTL）后消失，不被拾取', () => {
    const g = makeGame();
    g.s.items.push(makeItem({ kind: 'star', halfRow: 0, halfCol: 0, expiresAt: 500 }));
    g.tick(1000);
    expect(g.s.items.length).toBe(0);
    expect(g.s.player.fireLevel).toBe(1);
  });

  it('道具远离玩家 → 不拾取、不消失', () => {
    const g = makeGame();
    g.s.items.push(makeItem({ kind: 'star', halfRow: 0, halfCol: 0, expiresAt: 1e9 }));
    g.tick(0);
    expect(g.s.items.length).toBe(1);
    expect(g.s.player.fireLevel).toBe(1);
  });

  it('击毁道具载体 → 在敌坦克中心掉落道具', () => {
    const g = makeGame();
    const e = makeEnemy({ id: 4, hasItem: true, halfRow: 6, halfCol: 8 });
    g.s.enemies.push(e);
    g.kill(e);
    expect(g.s.items.length).toBe(1);
    expect(g.s.items[0].halfRow).toBe(7);
    expect(g.s.items[0].halfCol).toBe(9);
  });

  it('击毁非载体敌坦克 → 不掉落道具', () => {
    const g = makeGame();
    const e = makeEnemy({ id: 3, hasItem: false, halfRow: 6, halfCol: 8 });
    g.s.enemies.push(e);
    g.kill(e);
    expect(g.s.items.length).toBe(0);
  });

  it('每第 ITEM_CARRIER_EVERY 辆敌坦克为道具载体（id 倍数）', () => {
    const g = makeGame(() => 0.5, true);
    g.s.spawnQueue.push('basic', 'basic', 'basic', 'basic');
    const flags: boolean[] = [];
    let t = 0;
    for (let i = 0; i < ITEM_CARRIER_EVERY; i++) {
      g.tick(t);
      const e = g.s.enemies[g.s.enemies.length - 1];
      flags.push(e.hasItem);
      g.s.enemies.length = 0; // 放行下一次生成（id 不回退）
      t += SPAWN_INTERVAL_MS;
    }
    expect(flags).toEqual([false, false, false, true]);
  });

  it('出场队列耗尽 + 在场清空 → 过关并进入下一关', () => {
    const g = makeGame(() => 0.5, true);
    g.s.enemies.length = 0;
    const lvl0 = g.s.level;
    g.tick(0);
    expect(g.s.levelsCleared).toBe(1);
    expect(g.s.level).toBe(lvl0 + 1);
    expect(g.s.spawnQueue.length).toBeGreaterThan(0);
    expect(g.s.score).toBeGreaterThanOrEqual(200);
  });

  it('通关 LEVELS_TO_WIN 关 → victory + GAME OVER', () => {
    const g = makeGame(() => 0.5, true);
    g.s.enemies.length = 0;
    g.s.levelsCleared = LEVELS_TO_WIN - 1;
    g.tick(0);
    expect(g.s.levelsCleared).toBe(LEVELS_TO_WIN);
    expect(g.s.victory).toBe(true);
    expect(g.s.isRunning).toBe(false);
  });

  it('Shovel 生效期间：敌弹被基地围墙吸收，围墙不破', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    const { row: wr, col: wc } = findBaseWall(g);
    giveItem(g, 'shovel');
    g.tick(1000);
    expect(g.shovelActive()).toBe(true);
    const hr = wr * 2 + 1;
    const hc = wc * 2 + 1;
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'down', halfRow: hr, halfCol: hc, createdAt: 1000 })
    );
    g.tick(1000);
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'up', halfRow: hr, halfCol: hc, createdAt: 1000 })
    );
    g.tick(1000);
    expect(tiles[wr][wc]).toBe('baseWall');
    expect(g.s.baseDestroyed).toBe(false);
  });

  it('无 Shovel：敌弹两次反向命中可破坏基地围墙（对照）', () => {
    const g = makeGame();
    const tiles = g.getTiles();
    const { row: wr, col: wc } = findBaseWall(g);
    expect(g.shovelActive()).toBe(false);
    const hr = wr * 2 + 1;
    const hc = wc * 2 + 1;
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'down', halfRow: hr, halfCol: hc, createdAt: 0 })
    );
    g.tick(0);
    g.s.shells.push(
      makeShell({ owner: 'enemy', direction: 'up', halfRow: hr, halfCol: hc, createdAt: 0 })
    );
    g.tick(0);
    expect(tiles[wr][wc]).toBe('empty');
    expect(g.s.baseDestroyed).toBe(false);
  });
});

// ── Phase 5：平衡保证模拟（§14.17 真实引擎蒙特卡洛）────────────────────────

/**
 * §14.17 平衡保证：「同屏 ≤3、敌 1/32 开火、玩家打字 burst 期间不移动」前提下，
 * 玩家对 2 Basic / 1 Basic+1 Armor 必须有正期望生存。
 *
 * 采用**最坏情形**建模：burst 期间玩家静止不躲（右手往返，无法边打边躲），
 * N 辆敌坦克在**清空走廊**（无掩体）中持续开火整段 burst 时长，且**不模拟玩家
 * 反击击杀**（压力被高估）。若此情形仍正期望生存，则真实 burst（有掩体 + 边打边减敌）
 * 必更安全。另设长暴露对照组证明敌火**确实致命**（非空验证，杜绝「敌人打不中」的假平衡）。
 *
 * 全程注入确定性 mulberry32 PRNG（按 run 序号播种），结果逐次可复现、不依赖 Math.random。
 */
describe('平衡保证模拟（§14.17）', () => {
  let controls: TankControls;

  beforeEach(() => {
    document.body.innerHTML = '<canvas id="tank-canvas" width="520" height="520"></canvas>';
    const canvas = document.getElementById('tank-canvas') as HTMLCanvasElement;
    vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
    controls = new TankControls({ isActive: () => true });
    controls.attach();
  });

  /** 确定性 PRNG（mulberry32）：同种子同序列，使蒙特卡洛可复现 */
  function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  interface BurstOutcome {
    livesLost: number;
    died: boolean;
    enemyShellSeen: boolean;
  }

  /** 跑一次 burst 暴露：返回掉命数 / 是否阵亡 / 是否观测到敌弹 */
  function simulateBurst(seed: number, enemyCount: number, durationMs: number): BurstOutcome {
    const rng = mulberry32(seed);
    const g = new TestTankBattle('tank-canvas', vi.fn(), vi.fn(), {
      controls,
      rng,
      startingLevel: 1,
    });
    g.forceRunning();
    g.s.spawnQueue.length = 0; // 无增援，隔离单段 burst

    // 清空玩家所在列 → 无掩体射击走廊（最坏情形，敌弹必达）
    const tiles = g.getTiles();
    const pCol = Math.floor(g.s.player.halfCol / 2);
    for (let r = 0; r < 13; r++) tiles[r][pCol] = 'empty';

    // 走廊上方布置 N 辆敌坦克，朝下直奔玩家（不移动的玩家）
    g.s.enemies.length = 0;
    for (let i = 0; i < enemyCount; i++) {
      g.s.enemies.push(
        makeEnemy({
          id: i + 1,
          kind: 'basic',
          halfRow: (3 + i * 2) * 2,
          halfCol: pCol * 2,
          direction: 'down',
          lastFireAt: 0,
          lastTurnAt: 0,
        })
      );
    }

    const lives0 = g.s.playerLives;
    let enemyShellSeen = false;
    const DT = 16;
    for (let t = 0; t < durationMs && g.s.isRunning; t += DT) {
      g.tick(t);
      if (!enemyShellSeen && g.s.shells.some((s) => s.owner === 'enemy')) enemyShellSeen = true;
    }
    return {
      livesLost: Math.max(0, lives0 - g.s.playerLives),
      died: g.s.playerLives <= 0,
      enemyShellSeen,
    };
  }

  it('2 Basic burst（≈6 字符暴露）：静止最坏情形下正期望生存', () => {
    const RUNS = 200;
    let survived = 0;
    let totalLivesLost = 0;
    for (let i = 0; i < RUNS; i++) {
      const r = simulateBurst(1000 + i, 2, 2400);
      if (!r.died) survived++;
      totalLivesLost += r.livesLost;
    }
    // 平衡保证：单段短 burst 内几乎必定生存，平均掉命远低于 3 命预算
    expect(survived / RUNS).toBeGreaterThanOrEqual(0.99);
    expect(totalLivesLost / RUNS).toBeLessThan(1);
  });

  it('1 Basic + 1 Armor burst（≈9 字符暴露）：更长暴露仍正期望生存', () => {
    const RUNS = 200;
    let survived = 0;
    let totalLivesLost = 0;
    for (let i = 0; i < RUNS; i++) {
      const r = simulateBurst(50000 + i, 2, 3600);
      if (!r.died) survived++;
      totalLivesLost += r.livesLost;
    }
    expect(survived / RUNS).toBeGreaterThanOrEqual(0.95);
    expect(totalLivesLost / RUNS).toBeLessThan(1.5);
  });

  it('非空验证：长时间静止暴露会被敌火击杀（证明压力真实非侥幸）', () => {
    const RUNS = 25;
    let died = 0;
    let sawShell = 0;
    for (let i = 0; i < RUNS; i++) {
      const r = simulateBurst(900000 + i, 3, 20000);
      if (r.died) died++;
      if (r.enemyShellSeen) sawShell++;
    }
    // 敌坦克确实开火（非空），且长暴露下玩家确实会被打死 → burst 生存源于低压而非敌人打不中
    expect(sawShell).toBe(RUNS);
    expect(died / RUNS).toBeGreaterThanOrEqual(0.5);
  });
});
