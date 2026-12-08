/**
 * 字符艺术画（扩展游戏第二模式，规格见 PLAN.md §15）。
 *
 * 创作向打字玩法：背景是一幅常驻的「蓝图稿」字符艺术画，玩家逐字符输入把当前行
 * 「点亮」成饱和色；行尾自动换行（同文章练习语义，无需 Enter），整幅完成进入短暂
 * 「装裱」间奏后自动加载下一幅，累计完成 10 幅胜利。失误消耗「墨水」，归零即失败。
 *
 * 沿用家族全部不变量：
 * - expectedChar() 覆写 → main.ts 空格双语义路由（空格真实输入，含行首缩进）；
 * - 帧内计时统一注入 now（frameNow），dt 哨兵 −1，onResume 重置 lastUpdateAt；
 * - 分层渲染：蓝图稿归静态层（palette 引用作缓存指纹），换画作须 layers.invalidate()；
 * - 音效经 onSfx 钩子上报（AsciiSfx 子集），不持有 SoundManager 引用；
 * - gameOver 覆写先发音效再 super（结算统一入口）。
 */

import { GameEngine, type GameEngineOptions } from './game-engine.js';
import { ParticleSystem } from '../render/particle-system.js';
import { alpha, type CanvasPalette } from '../render/theme.js';
import { ASCII_ARTWORKS } from './ascii-art.js';
import type { AsciiArtwork, AsciiState } from '../core/types.js';

// ── 常量（导出供测试标定）─────────────────────────────────────────────────────

/** 通关所需完成画作数 */
export const ARTWORKS_TO_WIN = 10;
/** 初始墨水（百分比） */
export const INITIAL_INK = 100;
/** 每次失误消耗墨水 */
export const INK_PER_ERROR = 2;
/** 每完成一行回补墨水 */
export const INK_PER_LINE = 3;
/** 单字符得分 */
export const CHAR_SCORE = 10;
/** 行完成得分 */
export const LINE_SCORE = 50;
/** 画作完成得分 */
export const ART_SCORE = 200;
/** 连击里程碑间隔 */
export const COMBO_MILESTONE = 25;
/** 里程碑奖励分 */
export const MILESTONE_SCORE = 100;
/** 装裱间奏时长（ms） */
export const REVEAL_MS = 1400;
/** 新点亮字符白闪时长（ms） */
const LIT_FLASH_MS = 220;
/** 浮动提示存活时长（ms） */
const EFFECT_TTL_MS = 800;
/** dt 上限（ms），吸收切标签页后的巨大 dt */
const MAX_DT = 50;

/** 画布与布局（与坦克共用 520×520） */
const CANVAS_W = 520;
const CANVAS_H = 520;
const TITLE_H = 40;
const STRIP_H = 70;
const ART_TOP = TITLE_H + 8;
const ART_BOTTOM = CANVAS_H - STRIP_H - 8;
const CELL_W = 12;
const CELL_H = 18;
const ART_FONT = '14px "Courier New", monospace';

/** 字符艺术画使用的音效名（GameSfx 子集） */
export type AsciiSfx = 'key' | 'error' | 'line' | 'levelup' | 'heal' | 'start' | 'gameover';

/** 字符艺术画游戏选项 */
export interface AsciiArtOptions extends GameEngineOptions {
  rng?: () => number;
  onSfx?: (name: AsciiSfx) => void;
  /** 自定义画廊（创作工坊试玩/玩他人作品）；缺省用内置 10 幅 */
  artworks?: AsciiArtwork[];
  /** 通关所需完成幅数（自定义单幅试玩传 1）；缺省 ARTWORKS_TO_WIN */
  artworksToWin?: number;
}

/** 从画廊按关卡序号循环取画（level 为 1-based） */
function pickArtwork(list: AsciiArtwork[], level: number): AsciiArtwork {
  const n = list.length;
  const idx = (((level - 1) % n) + n) % n;
  return list[idx];
}

export class AsciiArtGame extends GameEngine<AsciiState> {
  private readonly rng: () => number;
  private readonly sfx?: (name: AsciiSfx) => void;
  private readonly particles: ParticleSystem;
  private artwork!: AsciiArtwork;
  /** 最近点亮时间戳表（row*100+col → frameNow），纯表现层不进 state */
  private readonly litAt = new Map<number, number>();
  /** 已发放的最大连击里程碑（防退格回落再涨回重复刷分） */
  private milestoneAwarded = 0;
  private lastUpdateAt = -1;
  private frameNow = 0;
  private originX = 0;
  private originY = 0;
  /** 实际格子宽/高与字号（computeLayout 按 cellSize 与画布自适应缩放） */
  private cellW = CELL_W;
  private cellH = CELL_H;
  private artFont = ART_FONT;
  private readonly gallery: AsciiArtwork[];
  private readonly toWin: number;

  constructor(
    canvasId: string,
    onUpdate: (state: AsciiState) => void,
    onGameOver: (score: number) => void,
    options: AsciiArtOptions = {}
  ) {
    super(canvasId, { onUpdate, onGameOver }, options);
    this.rng = options.rng ?? Math.random;
    this.sfx = options.onSfx;
    this.particles = new ParticleSystem({ rng: this.rng });
    this.gallery = options.artworks ?? ASCII_ARTWORKS;
    this.toWin = options.artworksToWin ?? ARTWORKS_TO_WIN;
    // createState 已由 super() 选好默认画作；此处按实际画廊同步表现层与状态
    this.applyArtwork(pickArtwork(this.gallery, this.startingLevel));
  }

  // ── 生命周期 ─────────────────────────────────────────────────────────────

  protected createState(): AsciiState {
    const art = pickArtwork(ASCII_ARTWORKS, this.startingLevel);
    return {
      ...this.createBaseState(),
      lives: INITIAL_INK,
      artworkId: art.id,
      artworkName: art.name,
      lineIndex: 0,
      charIndex: 0,
      linesDone: 0,
      totalLines: art.lines.length,
      litChars: 0,
      correctChars: 0,
      combo: 0,
      maxCombo: 0,
      ink: INITIAL_INK,
      levelsCleared: 0,
      effects: [],
    };
  }

  protected onStart(): void {
    this.litAt.clear();
    this.milestoneAwarded = 0;
    this.lastUpdateAt = -1;
    this.sfx?.('start');
  }

  protected onResume(): void {
    this.lastUpdateAt = -1;
  }

  protected onReset(): void {
    this.particles.clear();
    this.litAt.clear();
    this.milestoneAwarded = 0;
    this.lastUpdateAt = -1;
    this.applyArtwork(pickArtwork(this.gallery, this.startingLevel));
  }

  /** 装裱间奏期间不接受输入（门控不依赖真实时钟，仅看 state 标志） */
  protected acceptsInput(): boolean {
    return super.acceptsInput() && this.state.artRevealUntil === undefined;
  }

  /** 当前行下一期望字符（供 main.ts 空格双语义路由） */
  expectedChar(): string | null {
    if (!this.acceptsInput()) return null;
    const line = this.artwork.lines[this.state.lineIndex];
    if (line === undefined) return null;
    return line[this.state.charIndex] ?? null;
  }

  // ── 输入判定 ─────────────────────────────────────────────────────────────

  protected onChar(char: string): void {
    const s = this.state;
    const line = this.artwork.lines[s.lineIndex];
    if (line === undefined) return;
    const expected = line[s.charIndex];
    if (expected === undefined) return;

    if (char !== expected) {
      this.recordError(char);
      s.combo = 0;
      s.ink = Math.max(0, s.ink - INK_PER_ERROR);
      s.lives = s.ink;
      this.sfx?.('error');
      if (s.ink <= 0) {
        this.gameOver();
        return;
      }
      this.emitUpdate();
      return;
    }

    // 正确：点亮 + 计分 + 连击
    this.litAt.set(s.lineIndex * 100 + s.charIndex, this.frameNow);
    s.charIndex += 1;
    s.litChars += 1;
    s.correctChars += 1;
    s.combo += 1;
    s.maxCombo = Math.max(s.maxCombo, s.combo);
    s.score += CHAR_SCORE;
    this.sfx?.('key');
    const c = this.cellCenter(s.lineIndex, s.charIndex - 1);
    this.particles.burst(c.x, c.y, 'hit', 0.5);

    // 连击里程碑（按已发放最大值去重，防退格刷分）
    if (s.combo % COMBO_MILESTONE === 0 && s.combo > this.milestoneAwarded) {
      this.milestoneAwarded = s.combo;
      s.score += MILESTONE_SCORE;
      this.sfx?.('heal');
      this.addEffect(CANVAS_W / 2, ART_TOP + 20, `连击 x${s.combo}  +${MILESTONE_SCORE}`);
    }

    if (s.charIndex >= line.length) {
      this.completeLine();
    }
    this.emitUpdate();
  }

  /** 退格：仅当前行内回退，撤销点亮与对应得分（已完成行锁定） */
  protected onBackspace(): void {
    const s = this.state;
    if (s.charIndex <= 0) return;
    s.charIndex -= 1;
    s.litChars = Math.max(0, s.litChars - 1);
    s.correctChars = Math.max(0, s.correctChars - 1);
    s.combo = Math.max(0, s.combo - 1);
    s.score = Math.max(0, s.score - CHAR_SCORE);
    this.litAt.delete(s.lineIndex * 100 + s.charIndex);
    this.emitUpdate();
  }

  /** 行完成：加分回墨 + 自动换行；末行触发整幅完成 */
  private completeLine(): void {
    const s = this.state;
    s.linesDone += 1;
    s.lineIndex += 1;
    s.charIndex = 0;
    s.score += LINE_SCORE;
    s.ink = Math.min(INITIAL_INK, s.ink + INK_PER_LINE);
    s.lives = s.ink;
    s.lineFlashAt = this.frameNow;
    this.sfx?.('line');
    const y = this.originY + (s.lineIndex - 1) * this.cellH + this.cellH / 2;
    this.particles.ring(CANVAS_W / 2, y, this.getPalette().accent, 30, 360);
    if (s.lineIndex >= this.artwork.lines.length) {
      this.completeArtwork();
    }
  }

  /** 整幅完成：装裱间奏或胜利 */
  private completeArtwork(): void {
    const s = this.state;
    s.levelsCleared += 1;
    s.score += ART_SCORE;
    s.ink = INITIAL_INK;
    s.lives = INITIAL_INK;
    this.sfx?.('levelup');
    this.particles.burst(CANVAS_W / 2, CANVAS_H / 2 - 30, 'levelup', 1.6);
    this.addEffect(CANVAS_W / 2, ART_TOP + 40, `装裱完成  +${ART_SCORE}`);
    if (s.levelsCleared >= this.toWin) {
      s.victory = true;
      this.gameOver();
      return;
    }
    s.artRevealUntil = this.frameNow + REVEAL_MS;
  }

  /** 装裱间奏结束：加载下一幅（循环画廊） */
  private loadNextArtwork(): void {
    const s = this.state;
    const ordinal = this.startingLevel + s.levelsCleared;
    this.applyArtwork(pickArtwork(this.gallery, ordinal));
    this.litAt.clear();
    s.level = ordinal;
    this.emitUpdate();
  }

  /** 切换画作：同步状态进度字段 + 表现层布局 + 分层缓存失效 */
  private applyArtwork(art: AsciiArtwork): void {
    this.artwork = art;
    const s = this.state;
    s.artworkId = art.id;
    s.artworkName = art.name;
    s.totalLines = art.lines.length;
    s.lineIndex = 0;
    s.charIndex = 0;
    s.linesDone = 0;
    s.litChars = 0;
    this.computeLayout();
    this.layers.invalidate();
  }

  protected gameOver(): void {
    this.sfx?.('gameover');
    if (!this.state.victory) {
      this.particles.burst(CANVAS_W / 2, CANVAS_H / 2 - 30, 'splat', 2.2);
    }
    super.gameOver();
  }

  // ── 每帧更新 ─────────────────────────────────────────────────────────────

  protected update(now: number): void {
    this.frameNow = now;
    const dt = this.lastUpdateAt < 0 ? 0 : Math.min(now - this.lastUpdateAt, MAX_DT);
    this.lastUpdateAt = now;
    this.particles.update(dt);
    const s = this.state;
    if (s.effects.length > 0) {
      s.effects = s.effects.filter((e) => now - e.at < EFFECT_TTL_MS);
    }
    if (s.artRevealUntil !== undefined && now >= s.artRevealUntil) {
      s.artRevealUntil = undefined;
      this.loadNextArtwork();
    }
  }

  // ── 绘制 ─────────────────────────────────────────────────────────────────

  protected draw(): void {
    const pal = this.getPalette();
    const ctx = this.beginFrame((c) => this.paintStatic(c, pal));
    ctx.font = this.artFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    this.drawLit(ctx, pal);
    this.drawCurrentLine(ctx, pal);
    this.particles.draw(ctx);
    this.drawEffects(ctx, pal);
    this.drawTitleBar(ctx, pal);
    this.drawTypingStrip(ctx, pal);
    this.drawOverlays(ctx, pal);
  }

  /** 静态层：稿纸底 + 点阵 + 双线画框 + 整幅蓝图稿（常驻全量预览） */
  private paintStatic(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    ctx.fillStyle = pal.board;
    ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
    // 稿纸点阵
    ctx.fillStyle = alpha(pal.grid, 0.5);
    for (let y = 16; y < CANVAS_H; y += 24) {
      for (let x = 16; x < CANVAS_W; x += 24) {
        ctx.fillRect(x, y, 1.5, 1.5);
      }
    }
    // 双线画框
    ctx.strokeStyle = alpha(pal.muted, 0.5);
    ctx.lineWidth = 2;
    ctx.strokeRect(6, 6, CANVAS_W - 12, CANVAS_H - 12);
    ctx.strokeStyle = alpha(pal.muted, 0.25);
    ctx.lineWidth = 1;
    ctx.strokeRect(11, 11, CANVAS_W - 22, CANVAS_H - 22);
    // 蓝图稿：全部字符极淡常驻（余光可预读后续行）
    ctx.font = this.artFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = alpha(pal.muted, 0.16);
    this.artwork.lines.forEach((line, row) => {
      for (let col = 0; col < line.length; col++) {
        const ch = line[col];
        if (ch === ' ') continue;
        const c = this.cellCenter(row, col);
        ctx.fillText(ch, c.x, c.y);
      }
    });
  }

  /** 已点亮字符（success 饱和；新点亮短暂白闪渐隐） */
  private drawLit(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const s = this.state;
    const rows = this.artwork.lines.length;
    for (let row = 0; row < rows; row++) {
      const line = this.artwork.lines[row];
      const litCols = row < s.lineIndex ? line.length : row === s.lineIndex ? s.charIndex : 0;
      for (let col = 0; col < litCols; col++) {
        const ch = line[col];
        if (ch === ' ') continue;
        const c = this.cellCenter(row, col);
        ctx.fillStyle = pal.success;
        ctx.fillText(ch, c.x, c.y);
        const at = this.litAt.get(row * 100 + col);
        if (at !== undefined) {
          const t = (this.frameNow - at) / LIT_FLASH_MS;
          if (t >= 0 && t < 1) {
            ctx.fillStyle = alpha(pal.ink, 1 - t);
            ctx.fillText(ch, c.x, c.y);
          }
        }
      }
    }
  }

  /** 当前行底衬 + 待输入字符 + 闪烁光标（期望空格显示 ␣） */
  private drawCurrentLine(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const s = this.state;
    if (s.lineIndex >= this.artwork.lines.length) return; // 装裱间奏无当前行
    const line = this.artwork.lines[s.lineIndex];
    const rowY = this.originY + s.lineIndex * this.cellH;
    const artW = line.length * this.cellW;
    // 行底衬
    ctx.fillStyle = alpha(pal.accentSoft, 0.1);
    ctx.fillRect(this.originX - 6, rowY, artW + 12, this.cellH);
    // 行首标记
    ctx.fillStyle = pal.accent;
    ctx.fillText('▶', this.originX - 16, rowY + this.cellH / 2);
    // 待输入字符（中亮，比蓝图亮一档）
    ctx.fillStyle = alpha(pal.ink, 0.85);
    for (let col = s.charIndex; col < line.length; col++) {
      const ch = line[col];
      if (ch === ' ') continue;
      const c = this.cellCenter(s.lineIndex, col);
      ctx.fillText(ch, c.x, c.y);
    }
    // 闪烁光标块
    if (Math.floor(this.frameNow / 400) % 2 === 0) {
      const c = this.cellCenter(s.lineIndex, s.charIndex);
      ctx.fillStyle = alpha(pal.accent, 0.3);
      ctx.fillRect(c.x - this.cellW / 2, c.y - this.cellH / 2, this.cellW, this.cellH);
      const expected = line[s.charIndex];
      ctx.fillStyle = pal.accent;
      ctx.fillText(expected === ' ' ? '␣' : expected, c.x, c.y);
    }
  }

  /** 顶部标题栏：画作名 + 进度 + 墨水条 */
  private drawTitleBar(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const s = this.state;
    ctx.textAlign = 'left';
    ctx.font = 'bold 16px "Courier New", monospace';
    ctx.fillStyle = pal.ink;
    ctx.fillText(s.artworkName, 20, 24);
    ctx.font = '12px "Courier New", monospace';
    ctx.fillStyle = pal.muted;
    const lineNo = Math.min(s.lineIndex + 1, s.totalLines);
    ctx.fillText(`第 ${s.level}/${this.toWin} 幅 · 行 ${lineNo}/${s.totalLines}`, 130, 24);
    // 墨水条
    const barX = 360;
    const barW = 120;
    const inkColor = s.ink > 50 ? pal.success : s.ink > 25 ? pal.warn : pal.danger;
    ctx.fillStyle = alpha(pal.muted, 0.25);
    ctx.fillRect(barX, 16, barW, 12);
    ctx.fillStyle = inkColor;
    ctx.fillRect(barX, 16, (barW * s.ink) / INITIAL_INK, 12);
    ctx.fillStyle = pal.ink;
    ctx.textAlign = 'left';
    ctx.fillText(`墨水 ${s.ink}%`, barX + barW + 8, 22);
    ctx.textAlign = 'center';
  }

  /** 底部打字条：当前行逐字符对照（已输入 / 光标 / 未输入） */
  private drawTypingStrip(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const s = this.state;
    const top = CANVAS_H - STRIP_H;
    ctx.fillStyle = alpha(pal.ink, 0.04);
    ctx.fillRect(12, top, CANVAS_W - 24, STRIP_H - 12);
    ctx.strokeStyle = alpha(pal.muted, 0.3);
    ctx.lineWidth = 1;
    ctx.strokeRect(12, top, CANVAS_W - 24, STRIP_H - 12);
    ctx.font = this.artFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cy = top + (STRIP_H - 12) / 2;
    if (s.lineIndex >= this.artwork.lines.length) {
      ctx.fillStyle = pal.warn;
      ctx.fillText('装裱完成 · 即将展示下一幅…', CANVAS_W / 2, cy);
      return;
    }
    const line = this.artwork.lines[s.lineIndex];
    const stripW = line.length * this.cellW;
    const startX = (CANVAS_W - stripW) / 2 + this.cellW / 2;
    for (let col = 0; col < line.length; col++) {
      const ch = line[col];
      const x = startX + col * this.cellW;
      if (col < s.charIndex) {
        ctx.fillStyle = pal.success;
        ctx.fillText(ch === ' ' ? '·' : ch, x, cy);
      } else if (col === s.charIndex) {
        if (Math.floor(this.frameNow / 400) % 2 === 0) {
          ctx.fillStyle = alpha(pal.accent, 0.3);
          ctx.fillRect(x - this.cellW / 2, cy - this.cellH / 2, this.cellW, this.cellH);
        }
        ctx.fillStyle = pal.accent;
        ctx.fillText(ch === ' ' ? '␣' : ch, x, cy);
      } else {
        ctx.fillStyle = alpha(pal.ink, 0.5);
        ctx.fillText(ch === ' ' ? '·' : ch, x, cy);
      }
    }
  }

  /** 浮动提示（上浮淡出） */
  private drawEffects(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    ctx.font = 'bold 14px "Courier New", monospace';
    ctx.textAlign = 'center';
    for (const e of this.state.effects) {
      const t = Math.min(1, (this.frameNow - e.at) / EFFECT_TTL_MS);
      ctx.fillStyle = alpha(pal.warn, 1 - t);
      ctx.fillText(e.text, e.x, e.y - t * 24);
    }
  }

  /** 倒计时 / 暂停 / 结算 / 待机遮罩 */
  private drawOverlays(ctx: CanvasRenderingContext2D, pal: CanvasPalette): void {
    const s = this.state;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (s.countdown > 0) {
      ctx.fillStyle = pal.scrim;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.fillStyle = pal.accent;
      ctx.font = 'bold 72px "Courier New", monospace';
      ctx.fillText(String(s.countdown), CANVAS_W / 2, CANVAS_H / 2 - 20);
      ctx.font = '16px "Courier New", monospace';
      ctx.fillStyle = pal.muted;
      ctx.fillText('准备作画…', CANVAS_W / 2, CANVAS_H / 2 + 40);
      return;
    }
    if (s.isPaused) {
      ctx.fillStyle = pal.scrim;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      ctx.fillStyle = pal.warn;
      ctx.font = 'bold 40px "Courier New", monospace';
      ctx.fillText('已暂停', CANVAS_W / 2, CANVAS_H / 2 - 10);
      ctx.font = '15px "Courier New", monospace';
      ctx.fillStyle = pal.muted;
      ctx.fillText('按 Ctrl+P 继续', CANVAS_W / 2, CANVAS_H / 2 + 30);
      return;
    }
    if (!s.isRunning) {
      ctx.fillStyle = pal.scrimHeavy;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);
      if (s.victory) {
        ctx.fillStyle = pal.success;
        ctx.font = 'bold 40px "Courier New", monospace';
        ctx.fillText('画廊落成！', CANVAS_W / 2, CANVAS_H / 2 - 40);
      } else if (s.ink <= 0) {
        ctx.fillStyle = pal.danger;
        ctx.font = 'bold 40px "Courier New", monospace';
        ctx.fillText('墨尽画毁', CANVAS_W / 2, CANVAS_H / 2 - 40);
      } else {
        ctx.fillStyle = pal.accent;
        ctx.font = 'bold 34px "Courier New", monospace';
        ctx.fillText('字符艺术画', CANVAS_W / 2, CANVAS_H / 2 - 40);
      }
      ctx.fillStyle = pal.ink;
      ctx.font = '18px "Courier New", monospace';
      ctx.fillText(`得分 ${s.score}`, CANVAS_W / 2, CANVAS_H / 2 + 4);
      ctx.fillStyle = pal.muted;
      ctx.font = '14px "Courier New", monospace';
      const hint = s.victory || s.ink <= 0 ? '按 Enter 重新开馆' : '按 Enter 开始作画';
      ctx.fillText(hint, CANVAS_W / 2, CANVAS_H / 2 + 36);
    }
  }

  // ── 工具 ─────────────────────────────────────────────────────────────────

  private computeLayout(): void {
    const cols = Math.max(...this.artwork.lines.map((l) => l.length));
    const rows = this.artwork.lines.length;
    const baseW = this.artwork.cellSize ?? CELL_W;
    const baseH = Math.round(baseW * 1.5);
    const availW = CANVAS_W - 24;
    const availH = ART_BOTTOM - ART_TOP;
    // 自定义大格子/大行列时等比缩放到画布内（内置画作 scale=1 保持原布局）
    const scale = Math.min(1, availW / (cols * baseW), availH / (rows * baseH));
    this.cellW = baseW * scale;
    this.cellH = baseH * scale;
    this.artFont = `${Math.max(8, Math.round(this.cellW * 1.1667))}px "Courier New", monospace`;
    this.originX = Math.round((CANVAS_W - cols * this.cellW) / 2);
    this.originY = Math.round(ART_TOP + (availH - rows * this.cellH) / 2);
  }

  private cellCenter(row: number, col: number): { x: number; y: number } {
    return {
      x: this.originX + col * this.cellW + this.cellW / 2,
      y: this.originY + row * this.cellH + this.cellH / 2,
    };
  }

  private addEffect(x: number, y: number, text: string): void {
    this.state.effects.push({ x, y, at: this.frameNow, text });
  }
}
