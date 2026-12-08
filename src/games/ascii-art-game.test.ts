import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  AsciiArtGame,
  ARTWORKS_TO_WIN,
  INITIAL_INK,
  INK_PER_ERROR,
  INK_PER_LINE,
  CHAR_SCORE,
  LINE_SCORE,
  ART_SCORE,
  COMBO_MILESTONE,
  MILESTONE_SCORE,
  REVEAL_MS,
  type AsciiSfx,
} from './ascii-art-game.js';
import { ASCII_ARTWORKS } from './ascii-art.js';
import type { AsciiArtwork, AsciiState } from '../core/types.js';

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
class TestAsciiArt extends AsciiArtGame {
  get s(): AsciiState {
    return this.state;
  }
  art(): AsciiArtwork {
    return (this as unknown as { artwork: AsciiArtwork }).artwork;
  }
  forceRunning(): void {
    this.state.isRunning = true;
    this.state.countdown = 0;
  }
  tick(now: number): void {
    this.update(now);
  }
  char(c: string): void {
    (this as unknown as { onChar: (c: string) => void }).onChar(c);
  }
  backspace(): void {
    (this as unknown as { onBackspace: () => void }).onBackspace();
  }
}

function makeGame(startingLevel = 1, onSfx?: (n: AsciiSfx) => void): TestAsciiArt {
  document.body.innerHTML = '<canvas id="ascii-canvas" width="520" height="520"></canvas>';
  const canvas = document.getElementById('ascii-canvas') as HTMLCanvasElement;
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
  const g = new TestAsciiArt('ascii-canvas', vi.fn(), vi.fn(), {
    startingLevel,
    rng: () => 0.5,
    onSfx,
  });
  g.forceRunning();
  g.tick(0);
  return g;
}

/** 逐字符敲完当前行（全部正确） */
function typeLine(g: TestAsciiArt): void {
  const line = g.art().lines[g.s.lineIndex];
  for (const ch of line) g.char(ch);
}

/** 敲完当前画作剩余行（从当前 lineIndex 起） */
function typeArtwork(g: TestAsciiArt): void {
  while (g.s.lineIndex < g.art().lines.length) typeLine(g);
}

// ── 初始状态 ────────────────────────────────────────────────────────────────

describe('AsciiArtGame 初始状态', () => {
  it('按起始关卡选画并初始化字段', () => {
    const g = makeGame(3);
    expect(g.s.artworkId).toBe(ASCII_ARTWORKS[2].id);
    expect(g.s.totalLines).toBe(ASCII_ARTWORKS[2].lines.length);
    expect(g.s.lineIndex).toBe(0);
    expect(g.s.charIndex).toBe(0);
    expect(g.s.ink).toBe(INITIAL_INK);
    expect(g.s.lives).toBe(INITIAL_INK);
    expect(g.s.score).toBe(0);
    expect(g.s.combo).toBe(0);
    expect(g.s.levelsCleared).toBe(0);
    expect(g.s.level).toBe(3);
  });

  it('expectedChar 返回首行首字符', () => {
    const g = makeGame(1);
    expect(g.expectedChar()).toBe(g.art().lines[0][0]);
  });
});

// ── 逐字符判定 ──────────────────────────────────────────────────────────────

describe('AsciiArtGame 逐字符判定', () => {
  let g: TestAsciiArt;
  beforeEach(() => {
    g = makeGame(1);
  });

  it('正确字符：点亮 + 计分 + 连击 + 推进', () => {
    const first = g.art().lines[0][0];
    g.char(first);
    expect(g.s.charIndex).toBe(1);
    expect(g.s.litChars).toBe(1);
    expect(g.s.correctChars).toBe(1);
    expect(g.s.combo).toBe(1);
    expect(g.s.score).toBe(CHAR_SCORE);
    expect(g.s.mistakes).toBe(0);
  });

  it('错误字符：不推进 + 扣墨 + 连击清零 + 记失误', () => {
    const first = g.art().lines[0][0];
    g.char(first); // combo 1
    const wrong = first === 'x' ? 'y' : 'x';
    g.char(wrong);
    expect(g.s.charIndex).toBe(1); // 未推进
    expect(g.s.mistakes).toBe(1);
    expect(g.s.combo).toBe(0);
    expect(g.s.ink).toBe(INITIAL_INK - INK_PER_ERROR);
    expect(g.s.lives).toBe(g.s.ink);
    expect(g.s.correctChars).toBe(1);
  });

  it('空格作为真实字符输入并推进', () => {
    // 首幅首行 '        |' 前 8 个为空格
    expect(g.art().lines[0][0]).toBe(' ');
    expect(g.expectedChar()).toBe(' ');
    g.char(' ');
    expect(g.s.charIndex).toBe(1);
    expect(g.s.correctChars).toBe(1);
    expect(g.s.mistakes).toBe(0);
  });

  it('行尾自动换行（无需 Enter）', () => {
    typeLine(g);
    expect(g.s.lineIndex).toBe(1);
    expect(g.s.charIndex).toBe(0);
    expect(g.s.linesDone).toBe(1);
  });

  it('行完成：加分 + 回墨', () => {
    g.char('x'); // 先错一次扣墨（首字符是空格，x 必错）
    const inkAfterError = g.s.ink;
    typeLine(g);
    expect(g.s.score).toBeGreaterThanOrEqual(LINE_SCORE);
    expect(g.s.ink).toBe(Math.min(INITIAL_INK, inkAfterError + INK_PER_LINE));
  });
});

// ── 退格 ────────────────────────────────────────────────────────────────────

describe('AsciiArtGame 退格', () => {
  it('撤销最近点亮字符并扣回得分', () => {
    const g = makeGame(1);
    const line = g.art().lines[0];
    g.char(line[0]);
    g.char(line[1]);
    expect(g.s.charIndex).toBe(2);
    expect(g.s.score).toBe(2 * CHAR_SCORE);
    g.backspace();
    expect(g.s.charIndex).toBe(1);
    expect(g.s.litChars).toBe(1);
    expect(g.s.correctChars).toBe(1);
    expect(g.s.score).toBe(CHAR_SCORE);
    expect(g.s.combo).toBe(1);
  });

  it('行首退格不跨行（已完成行锁定）', () => {
    const g = makeGame(1);
    typeLine(g);
    expect(g.s.lineIndex).toBe(1);
    g.backspace();
    expect(g.s.lineIndex).toBe(1); // 不回退到上一行
    expect(g.s.charIndex).toBe(0);
  });

  it('退格再敲净零分（防刷分）', () => {
    const g = makeGame(1);
    const ch = g.art().lines[0][0];
    g.char(ch);
    const scoreAfter = g.s.score;
    g.backspace();
    g.char(ch);
    expect(g.s.score).toBe(scoreAfter);
  });
});

// ── 连击里程碑 ──────────────────────────────────────────────────────────────

describe('AsciiArtGame 连击里程碑', () => {
  it('每 25 连击发放一次奖励', () => {
    const sfx: AsciiSfx[] = [];
    const g = makeGame(1, (n) => sfx.push(n));
    // 敲足够多正确字符跨越 25 连击（首幅总字符 > 25）
    const total = g.art().lines.join('').length;
    expect(total).toBeGreaterThan(COMBO_MILESTONE);
    typeArtwork(g);
    const milestoneHits = sfx.filter((n) => n === 'heal').length;
    expect(milestoneHits).toBeGreaterThanOrEqual(1);
    expect(g.s.maxCombo).toBeGreaterThanOrEqual(COMBO_MILESTONE);
  });

  it('退格回落再涨回同一里程碑不重复发放', () => {
    const sfx: AsciiSfx[] = [];
    const g = makeGame(1, (n) => sfx.push(n));
    const typeCorrect = (): void => {
      const c = g.expectedChar();
      if (c !== null) g.char(c);
    };
    // 逐正确字符驱动到 24 连击（跨行也不报错，不依赖某行宽度）
    while (g.s.combo < COMBO_MILESTONE - 1) typeCorrect();
    expect(sfx.filter((n) => n === 'heal').length).toBe(0);
    const before = g.s.score;
    const lineBefore = g.s.lineIndex;
    typeCorrect(); // 第 25 连击 → 里程碑
    const lineBonus = g.s.lineIndex !== lineBefore ? LINE_SCORE : 0;
    expect(g.s.combo).toBe(COMBO_MILESTONE);
    expect(sfx.filter((n) => n === 'heal').length).toBe(1);
    expect(g.s.score - before).toBe(CHAR_SCORE + MILESTONE_SCORE + lineBonus);
    // 退格一格（combo 24）再敲回（combo 25）→ 不应再发
    g.backspace();
    expect(g.s.combo).toBe(COMBO_MILESTONE - 1);
    typeCorrect();
    expect(g.s.combo).toBe(COMBO_MILESTONE);
    expect(sfx.filter((n) => n === 'heal').length).toBe(1);
  });
});

// ── 画作完成与装裱间奏 ──────────────────────────────────────────────────────

describe('AsciiArtGame 画作完成与装裱间奏', () => {
  it('整幅完成：levelsCleared+1 + 加分 + 回满墨 + 进入间奏', () => {
    const g = makeGame(1);
    typeArtwork(g);
    expect(g.s.levelsCleared).toBe(1);
    expect(g.s.ink).toBe(INITIAL_INK);
    expect(g.s.artRevealUntil).toBeDefined();
    expect(g.s.artRevealUntil).toBe(REVEAL_MS); // frameNow=0 + 装裱时长
    expect(g.s.score).toBeGreaterThanOrEqual(ART_SCORE);
  });

  it('间奏期间不接受输入（expectedChar 返回 null）', () => {
    const g = makeGame(1);
    typeArtwork(g);
    expect(g.expectedChar()).toBeNull();
  });

  it('间奏到点自动加载下一幅（循环画廊）', () => {
    const g = makeGame(1);
    typeArtwork(g);
    const revealUntil = g.s.artRevealUntil as number;
    g.tick(revealUntil + 1);
    expect(g.s.artRevealUntil).toBeUndefined();
    expect(g.s.artworkId).toBe(ASCII_ARTWORKS[1].id);
    expect(g.s.lineIndex).toBe(0);
    expect(g.s.litChars).toBe(0);
    expect(g.s.level).toBe(2);
    expect(g.s.levelsCleared).toBe(1); // 累计保留
  });

  it('起始关卡 10 完成后回绕到第 1 幅', () => {
    const g = makeGame(10);
    typeArtwork(g);
    g.tick((g.s.artRevealUntil as number) + 1);
    expect(g.s.artworkId).toBe(ASCII_ARTWORKS[0].id);
  });
});

// ── 胜利与失败 ──────────────────────────────────────────────────────────────

describe('AsciiArtGame 胜利与失败', () => {
  it('累计完成 10 幅判定胜利', () => {
    const g = makeGame(1);
    for (let i = 0; i < ARTWORKS_TO_WIN; i++) {
      typeArtwork(g);
      if (g.s.artRevealUntil !== undefined) {
        g.tick((g.s.artRevealUntil as number) + 1);
      }
    }
    expect(g.s.levelsCleared).toBe(ARTWORKS_TO_WIN);
    expect(g.s.victory).toBe(true);
    expect(g.s.isRunning).toBe(false);
  });

  it('墨水归零判定失败', () => {
    const g = makeGame(1);
    const errorsToKill = Math.ceil(INITIAL_INK / INK_PER_ERROR);
    for (let i = 0; i < errorsToKill; i++) {
      g.char('x'); // 首字符为空格，x 必错
    }
    expect(g.s.ink).toBe(0);
    expect(g.s.isRunning).toBe(false);
    expect(g.s.victory).toBeFalsy();
  });

  it('失败结算发 gameover 音效', () => {
    const sfx: AsciiSfx[] = [];
    const g = makeGame(1, (n) => sfx.push(n));
    for (let i = 0; i < Math.ceil(INITIAL_INK / INK_PER_ERROR); i++) g.char('x');
    expect(sfx).toContain('gameover');
  });
});

// ── 音效钩子 ────────────────────────────────────────────────────────────────

describe('AsciiArtGame 音效钩子', () => {
  it('正确→key，错误→error，行完成→line，画作完成→levelup', () => {
    const sfx: AsciiSfx[] = [];
    const g = makeGame(1, (n) => sfx.push(n));
    g.char('x'); // 错
    expect(sfx).toContain('error');
    typeLine(g); // 行完成
    expect(sfx).toContain('line');
    expect(sfx).toContain('key');
    typeArtwork(g);
    expect(sfx).toContain('levelup');
  });
});

// ── 门控与帧内计时 ──────────────────────────────────────────────────────────

describe('AsciiArtGame 门控与帧内计时', () => {
  it('暂停时 expectedChar 返回 null', () => {
    const g = makeGame(1);
    g.s.isPaused = true;
    expect(g.expectedChar()).toBeNull();
  });

  it('倒计时未结束 expectedChar 返回 null', () => {
    const g = makeGame(1);
    g.s.countdown = 2;
    expect(g.expectedChar()).toBeNull();
  });

  it('update 用注入 now 推进间奏（合成时间）', () => {
    const g = makeGame(1);
    typeArtwork(g);
    const until = g.s.artRevealUntil as number;
    g.tick(until - 1);
    expect(g.s.artRevealUntil).toBeDefined(); // 未到点不加载
    g.tick(until);
    expect(g.s.artRevealUntil).toBeUndefined(); // 到点加载
  });

  it('浮动提示按注入 now 过期清理', () => {
    const g = makeGame(1);
    typeArtwork(g); // 产生装裱飘字
    expect(g.s.effects.length).toBeGreaterThan(0);
    g.tick(5000);
    expect(g.s.effects.length).toBe(0);
  });
});

// ── 创作工坊：自定义画廊 + cellSize 自适应（PLAN §16）─────────────────────

function makeCustomGame(artworks: AsciiArtwork[], toWin: number): TestAsciiArt {
  document.body.innerHTML = '<canvas id="ascii-canvas" width="520" height="520"></canvas>';
  const canvas = document.getElementById('ascii-canvas') as HTMLCanvasElement;
  vi.spyOn(canvas, 'getContext').mockReturnValue(createMockCtx());
  const g = new TestAsciiArt('ascii-canvas', vi.fn(), vi.fn(), {
    rng: () => 0.5,
    artworks,
    artworksToWin: toWin,
  });
  g.forceRunning();
  g.tick(0);
  return g;
}

const cellOf = (g: TestAsciiArt): { w: number; h: number } => {
  const o = g as unknown as { cellW: number; cellH: number };
  return { w: o.cellW, h: o.cellH };
};

describe('AsciiArtGame 自定义画廊与自适应布局', () => {
  const custom = (id: string, lines: string[], cellSize?: number): AsciiArtwork => ({
    id,
    name: id,
    lines,
    difficulty: 0,
    ...(cellSize ? { cellSize } : {}),
  });

  it('单幅自定义画廊完成即胜利（artworksToWin=1）', () => {
    const g = makeCustomGame([custom('c1', ['ab', 'cd'])], 1);
    expect(g.s.artworkId).toBe('c1');
    expect(g.s.totalLines).toBe(2);
    typeArtwork(g);
    expect(g.s.levelsCleared).toBe(1);
    expect(g.s.victory).toBe(true);
  });

  it('多幅自定义画廊循环加载，达 toWin 才胜利', () => {
    const g = makeCustomGame([custom('c1', ['ab']), custom('c2', ['cd'])], 2);
    typeArtwork(g);
    expect(g.s.victory).toBeFalsy();
    const until = g.s.artRevealUntil as number;
    g.tick(until);
    expect(g.s.artworkId).toBe('c2');
    typeArtwork(g);
    expect(g.s.victory).toBe(true);
  });

  it('大格子大行列等比缩放到画布内', () => {
    const lines = Array.from({ length: 24 }, () => 'x'.repeat(40));
    const g = makeCustomGame([custom('big', lines, 24)], 1);
    const { w, h } = cellOf(g);
    expect(w).toBeLessThan(24);
    expect(w).toBeGreaterThan(0);
    expect(40 * w).toBeLessThanOrEqual(496);
    expect(24 * h).toBeLessThanOrEqual(394);
  });

  it('内置画作默认布局保持 12×18 不变', () => {
    const g = makeGame(1);
    const { w, h } = cellOf(g);
    expect(w).toBe(12);
    expect(h).toBe(18);
  });
});
