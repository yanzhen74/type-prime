import type { TankDirection } from '../core/types.js';

/**
 * 方向键按住状态通道（PLAN §14.5 / §14.13）。
 *
 * 维护「当前按住的方向键栈」，由游戏 update(dt) 每帧读取 `getDirection()` 推进坦克移动。
 * `TypingEngine` 只分发离散字符事件，不提供持续按键状态——本模块补足。
 *
 * 约束（PLAN §14.5 + §14.15）：
 * - `preventDefault()` 防页面滚动
 * - 判 `!e.ctrlKey && !e.altKey && !e.shiftKey`（与游戏面板 Ctrl+←→ 调参、训练面板 Ctrl+↑↓ 层级切换区分）
 * - **仅在扩展面板激活时生效**（面板门控：外部注入 `isActive` 回调）
 * - blur 时清空 pressed 栈（防止 alt-tab 回来后坦克自行移动）
 */

/** 方向键 code → TankDirection 映射 */
const KEY_TO_DIR: Readonly<Record<string, TankDirection>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};

/** TankControls 构造选项 */
export interface TankControlsOptions {
  /** 面板门控：返回 true 时才拦截方向键 */
  isActive: () => boolean;
  /** 可选：挂载事件的目标（默认 window，测试可替换） */
  target?: Pick<Window, 'addEventListener' | 'removeEventListener'>;
}

export class TankControls {
  /**
   * 当前按住的方向栈（最近按下的在末尾）。
   * 使用数组而非 Set 以支持「后按优先」：同时按住多键时取最后按下的方向；
   * 松开后自动回落到上一个仍按住的方向。
   */
  private readonly stack: TankDirection[] = [];
  private readonly isActive: () => boolean;
  private readonly target: Pick<Window, 'addEventListener' | 'removeEventListener'>;
  private attached = false;

  private readonly handleKeyDown = (e: KeyboardEvent): void => {
    const dir = KEY_TO_DIR[e.code];
    if (dir === undefined) return;
    // 面板门控
    if (!this.isActive()) return;
    // 修饰键排除（与游戏面板/训练面板快捷键区分）
    if (e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();
    // 移到栈顶（后按优先）
    const idx = this.stack.indexOf(dir);
    if (idx !== -1) this.stack.splice(idx, 1);
    this.stack.push(dir);
  };

  private readonly handleKeyUp = (e: KeyboardEvent): void => {
    const dir = KEY_TO_DIR[e.code];
    if (dir === undefined) return;
    const idx = this.stack.indexOf(dir);
    if (idx !== -1) this.stack.splice(idx, 1);
  };

  /** window blur → 清空所有按住状态 */
  private readonly handleBlur = (): void => {
    this.clear();
  };

  constructor(options: TankControlsOptions) {
    this.isActive = options.isActive;
    this.target = options.target ?? window;
  }

  /** 挂载键盘事件监听 */
  attach(): void {
    if (this.attached) return;
    this.attached = true;
    this.target.addEventListener('keydown', this.handleKeyDown as EventListener);
    this.target.addEventListener('keyup', this.handleKeyUp as EventListener);
    this.target.addEventListener('blur', this.handleBlur as EventListener);
  }

  /** 移除监听并清空状态 */
  detach(): void {
    if (!this.attached) return;
    this.attached = false;
    this.target.removeEventListener('keydown', this.handleKeyDown as EventListener);
    this.target.removeEventListener('keyup', this.handleKeyUp as EventListener);
    this.target.removeEventListener('blur', this.handleBlur as EventListener);
    this.clear();
  }

  /** 清空按住状态（面板切换、暂停等外部调用） */
  clear(): void {
    this.stack.length = 0;
  }

  /** 当前方向：栈顶（最后按下的方向），无按键时返回 null */
  getDirection(): TankDirection | null {
    return this.stack.length > 0 ? this.stack[this.stack.length - 1] : null;
  }

  /** 当前栈内按住的方向数量（调试/测试用） */
  get pressedCount(): number {
    return this.stack.length;
  }
}
