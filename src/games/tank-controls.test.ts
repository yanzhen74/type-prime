import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TankControls } from './tank-controls.js';
import type { TankDirection } from '../core/types.js';

/** 模拟键盘事件（jsdom 的 KeyboardEvent 可 new） */
function keyEvent(
  type: 'keydown' | 'keyup',
  code: string,
  modifiers: { ctrlKey?: boolean; altKey?: boolean; shiftKey?: boolean } = {}
): KeyboardEvent {
  return new KeyboardEvent(type, {
    code,
    key: code,
    bubbles: true,
    cancelable: true,
    ...modifiers,
  });
}

describe('TankControls', () => {
  let active: boolean;
  let controls: TankControls;

  beforeEach(() => {
    active = true;
    controls = new TankControls({ isActive: () => active });
    controls.attach();
  });

  // ── 基本按键行为 ──────────────────────────────────────────────────────────

  it('按下方向键 → getDirection 返回对应方向', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    expect(controls.getDirection()).toBe('up');
  });

  it('松开方向键 → getDirection 返回 null', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowLeft'));
    window.dispatchEvent(keyEvent('keyup', 'ArrowLeft'));
    expect(controls.getDirection()).toBeNull();
  });

  it('四个方向键都能正确映射', () => {
    const mapping: [string, TankDirection][] = [
      ['ArrowUp', 'up'],
      ['ArrowDown', 'down'],
      ['ArrowLeft', 'left'],
      ['ArrowRight', 'right'],
    ];
    for (const [code, dir] of mapping) {
      controls.clear();
      window.dispatchEvent(keyEvent('keydown', code));
      expect(controls.getDirection()).toBe(dir);
    }
  });

  it('非方向键不影响栈', () => {
    window.dispatchEvent(keyEvent('keydown', 'KeyA'));
    expect(controls.getDirection()).toBeNull();
    expect(controls.pressedCount).toBe(0);
  });

  // ── 后按优先 ─────────────────────────────────────────────────────────────

  it('多键同时按住 → 最后按下的优先', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    window.dispatchEvent(keyEvent('keydown', 'ArrowRight'));
    expect(controls.getDirection()).toBe('right');
  });

  it('松开最后按下的 → 回落到之前仍按住的', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    window.dispatchEvent(keyEvent('keydown', 'ArrowRight'));
    window.dispatchEvent(keyEvent('keyup', 'ArrowRight'));
    expect(controls.getDirection()).toBe('up');
  });

  it('重复按同一键 → 移到栈顶', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    window.dispatchEvent(keyEvent('keydown', 'ArrowLeft'));
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp')); // re-press
    expect(controls.getDirection()).toBe('up');
    window.dispatchEvent(keyEvent('keyup', 'ArrowUp'));
    expect(controls.getDirection()).toBe('left');
  });

  // ── 面板门控 ─────────────────────────────────────────────────────────────

  it('isActive=false 时方向键不入栈', () => {
    active = false;
    window.dispatchEvent(keyEvent('keydown', 'ArrowDown'));
    expect(controls.getDirection()).toBeNull();
  });

  it('isActive=false 时 keyup 仍能移除（防止切换后残留）', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowDown'));
    expect(controls.getDirection()).toBe('down');
    active = false;
    window.dispatchEvent(keyEvent('keyup', 'ArrowDown'));
    expect(controls.getDirection()).toBeNull();
  });

  // ── 修饰键排除 ────────────────────────────────────────────────────────────

  it('Ctrl+方向键不入栈', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp', { ctrlKey: true }));
    expect(controls.getDirection()).toBeNull();
  });

  it('Alt+方向键不入栈', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowLeft', { altKey: true }));
    expect(controls.getDirection()).toBeNull();
  });

  it('Shift+方向键不入栈', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowRight', { shiftKey: true }));
    expect(controls.getDirection()).toBeNull();
  });

  it('Ctrl+Shift+方向键不入栈', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowDown', { ctrlKey: true, shiftKey: true }));
    expect(controls.getDirection()).toBeNull();
  });

  // ── preventDefault ───────────────────────────────────────────────────────

  it('裸方向键被 preventDefault（防页面滚动）', () => {
    const e = keyEvent('keydown', 'ArrowUp');
    const spy = vi.spyOn(e, 'preventDefault');
    window.dispatchEvent(e);
    expect(spy).toHaveBeenCalled();
  });

  it('修饰键组合不 preventDefault（让浏览器/其他面板处理）', () => {
    const e = keyEvent('keydown', 'ArrowUp', { ctrlKey: true });
    const spy = vi.spyOn(e, 'preventDefault');
    window.dispatchEvent(e);
    expect(spy).not.toHaveBeenCalled();
  });

  it('isActive=false 时不 preventDefault', () => {
    active = false;
    const e = keyEvent('keydown', 'ArrowUp');
    const spy = vi.spyOn(e, 'preventDefault');
    window.dispatchEvent(e);
    expect(spy).not.toHaveBeenCalled();
  });

  // ── blur 清空 ────────────────────────────────────────────────────────────

  it('window blur 清空按住状态', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    window.dispatchEvent(keyEvent('keydown', 'ArrowLeft'));
    expect(controls.pressedCount).toBe(2);
    window.dispatchEvent(new Event('blur'));
    expect(controls.pressedCount).toBe(0);
    expect(controls.getDirection()).toBeNull();
  });

  // ── clear ────────────────────────────────────────────────────────────────

  it('clear() 清空栈', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowDown'));
    controls.clear();
    expect(controls.getDirection()).toBeNull();
  });

  // ── attach / detach 生命周期 ─────────────────────────────────────────────

  it('detach 后不再响应按键', () => {
    controls.detach();
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    expect(controls.getDirection()).toBeNull();
  });

  it('detach 清空按住状态', () => {
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    controls.detach();
    expect(controls.pressedCount).toBe(0);
  });

  it('重复 attach 不重复绑定', () => {
    controls.detach();
    controls.attach();
    controls.attach(); // 第二次无效
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    expect(controls.getDirection()).toBe('up');
    controls.detach();
    // detach 一次即完全解除
    window.dispatchEvent(keyEvent('keydown', 'ArrowDown'));
    expect(controls.getDirection()).toBeNull();
  });

  // ── 自定义 target（测试注入）─────────────────────────────────────────────

  it('使用自定义 target 时不监听 window', () => {
    const custom = new EventTarget();
    const ctrl = new TankControls({
      isActive: () => true,
      target: custom as unknown as Pick<Window, 'addEventListener' | 'removeEventListener'>,
    });
    ctrl.attach();
    // window 上的按键不响应
    window.dispatchEvent(keyEvent('keydown', 'ArrowUp'));
    expect(ctrl.getDirection()).toBeNull();
    // 自定义 target 上的按键响应
    custom.dispatchEvent(keyEvent('keydown', 'ArrowDown'));
    expect(ctrl.getDirection()).toBe('down');
    ctrl.detach();
  });
});
