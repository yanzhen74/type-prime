import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  validateStudioConfig,
  sanitizeStudioLines,
  buildStudioArtwork,
  AsciiStudioStore,
  AsciiStudio,
  STUDIO_MAX_ROWS,
  type StudioOwner,
} from './ascii-studio.js';
import type { CanvasPalette } from '../render/theme.js';
import type { AsciiArtwork } from '../core/types.js';

beforeEach(() => {
  localStorage.clear();
  document.head.innerHTML = '';
  document.body.innerHTML = '';
});

describe('validateStudioConfig', () => {
  it('合法配置无错误', () => {
    expect(validateStudioConfig(12, 24, 12)).toEqual([]);
  });
  it('越界行/列/格子各报一条', () => {
    expect(validateStudioConfig(1, 99, 99)).toHaveLength(3);
  });
  it('非有限数报错', () => {
    expect(validateStudioConfig(NaN, 24, 12)).toHaveLength(1);
  });
});

describe('sanitizeStudioLines', () => {
  it('大写转小写、非法字符置空格', () => {
    const lines = sanitizeStudioLines('AB中\n', 4, 4);
    expect(lines[0]).toBe('ab  ');
  });
  it('裁剪到 rows×cols 并 padEnd 对齐', () => {
    const lines = sanitizeStudioLines('abcdef\nx\ny\nz\nextra', 3, 4);
    expect(lines).toHaveLength(3);
    expect(lines[0]).toBe('abcd');
    expect(lines[1]).toBe('x   ');
    expect(lines.every((l) => l.length === 4)).toBe(true);
  });
  it('不足行数补空行', () => {
    const lines = sanitizeStudioLines('a', 4, 4);
    expect(lines).toHaveLength(4);
    expect(lines[3]).toBe('    ');
  });
  it('兼容 CRLF', () => {
    expect(sanitizeStudioLines('a\r\nb', 4, 2)[1]).toBe('b ');
  });
});

describe('buildStudioArtwork', () => {
  it('携带 cellSize 且行宽对齐', () => {
    const art = buildStudioArtwork('n', ['ab', 'c'], 16, 'id1');
    expect(art.cellSize).toBe(16);
    expect(art.id).toBe('id1');
    expect(art.lines[1]).toBe('c ');
  });
});

describe('AsciiStudioStore', () => {
  let owner: StudioOwner;
  let store: AsciiStudioStore;
  beforeEach(() => {
    owner = { id: 'u1', name: '玩家 1' };
    store = new AsciiStudioStore(() => owner);
  });

  it('草稿按用户隔离', () => {
    store.saveDraft({ id: 'd1', name: 'a', lines: ['x'], cellSize: 12, updatedAt: 1 });
    expect(store.getDrafts()).toHaveLength(1);
    owner = { id: 'u2', name: '玩家 2' };
    expect(store.getDrafts()).toHaveLength(0);
  });

  it('草稿按 id upsert 与删除', () => {
    store.saveDraft({ id: 'd1', name: 'a', lines: ['x'], cellSize: 12, updatedAt: 1 });
    store.saveDraft({ id: 'd1', name: 'b', lines: ['y'], cellSize: 12, updatedAt: 2 });
    expect(store.getDrafts()).toHaveLength(1);
    expect(store.getDrafts()[0].name).toBe('b');
    store.deleteDraft('d1');
    expect(store.getDrafts()).toHaveLength(0);
  });

  it('画廊本机共享（跨用户可见）', () => {
    store.publish({
      id: 'g1',
      name: 'a',
      lines: ['x'],
      difficulty: 0,
      author: '玩家 1',
      authorId: 'u1',
      publishedAt: 1,
    });
    owner = { id: 'u2', name: '玩家 2' };
    expect(store.getGallery()).toHaveLength(1);
  });

  it('仅作者可删除发布作品', () => {
    store.publish({
      id: 'g1',
      name: 'a',
      lines: ['x'],
      difficulty: 0,
      author: '玩家 1',
      authorId: 'u1',
      publishedAt: 1,
    });
    owner = { id: 'u2', name: '玩家 2' };
    expect(store.deleteGallery('g1')).toBe(false);
    owner = { id: 'u1', name: '玩家 1' };
    expect(store.deleteGallery('g1')).toBe(true);
    expect(store.getGallery()).toHaveLength(0);
  });

  it('脏数据回落空数组', () => {
    localStorage.setItem('typeprime_ascii_gallery', '{bad json');
    expect(store.getGallery()).toEqual([]);
  });
});

describe('AsciiStudio UI', () => {
  let owner: StudioOwner;
  let store: AsciiStudioStore;
  let onPlay: ReturnType<typeof vi.fn>;
  let studio: AsciiStudio;

  beforeEach(() => {
    document.body.innerHTML =
      '<section id="panel-extra"><label for="extra-game-mode">游戏</label>' +
      '<select id="extra-game-mode"><option value="tank">坦克</option></select></section>';
    owner = { id: 'u1', name: '玩家 1' };
    store = new AsciiStudioStore(() => owner);
    onPlay = vi.fn();
    studio = new AsciiStudio({
      store,
      getPalette: () => ({}) as unknown as CanvasPalette,
      onPlay: onPlay as unknown as (art: AsciiArtwork) => void,
      onToast: vi.fn(),
    });
  });

  const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

  it('自建 DOM 与模式 option', () => {
    expect(document.getElementById('ascii-studio')).not.toBeNull();
    expect(
      el<HTMLSelectElement>('extra-game-mode').querySelector('option[value="studio"]')
    ).not.toBeNull();
  });

  it('保存草稿入列表且净化文本', () => {
    el<HTMLInputElement>('studio-name').value = '我的画';
    el<HTMLTextAreaElement>('studio-editor').value = 'AB\n中';
    el<HTMLButtonElement>('studio-save').click();
    const drafts = store.getDrafts();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].name).toBe('我的画');
    expect(drafts[0].lines[0].trim()).toBe('ab');
    expect(el('studio-drafts').querySelectorAll('li')).toHaveLength(1);
  });

  it('发布入共享画廊并带作者', () => {
    el<HTMLTextAreaElement>('studio-editor').value = 'hi';
    el<HTMLButtonElement>('studio-publish').click();
    const gallery = store.getGallery();
    expect(gallery).toHaveLength(1);
    expect(gallery[0].author).toBe('玩家 1');
    expect(el('studio-gallery').querySelectorAll('li')).toHaveLength(1);
  });

  it('试玩回调携带当前作品', () => {
    el<HTMLTextAreaElement>('studio-editor').value = 'ok';
    el<HTMLButtonElement>('studio-play').click();
    expect(onPlay).toHaveBeenCalledTimes(1);
    expect(onPlay.mock.calls[0][0].lines[0].startsWith('ok')).toBe(true);
  });

  it('草稿编辑回填编辑器', () => {
    el<HTMLTextAreaElement>('studio-editor').value = 'zz';
    el<HTMLButtonElement>('studio-save').click();
    el<HTMLTextAreaElement>('studio-editor').value = '';
    const loadBtn = el('studio-drafts').querySelector(
      'button[data-action="load"]'
    ) as HTMLButtonElement;
    loadBtn.click();
    expect(el<HTMLTextAreaElement>('studio-editor').value.startsWith('zz')).toBe(true);
  });

  it('他人作品不显示删除按钮', () => {
    store.publish({
      id: 'g9',
      name: '他人',
      lines: ['x'],
      difficulty: 0,
      author: '玩家 2',
      authorId: 'u2',
      publishedAt: 1,
    });
    studio.refresh();
    const li = el('studio-gallery').querySelector('li') as HTMLElement;
    expect(li.querySelector('button[data-action="delete"]')).toBeNull();
    expect(li.querySelector('button[data-action="play"]')).not.toBeNull();
  });

  it('配置夹取到合法区间', () => {
    el<HTMLInputElement>('studio-rows').value = '999';
    el<HTMLInputElement>('studio-cols').value = '1';
    const cfg = studio.config();
    expect(cfg.rows).toBe(STUDIO_MAX_ROWS);
    expect(cfg.cols).toBe(4);
  });

  it('实时读数随编辑更新（尺寸/格子/字符数）', () => {
    const editor = el<HTMLTextAreaElement>('studio-editor');
    editor.value = 'ab cd';
    editor.dispatchEvent(new Event('input', { bubbles: true }));
    const meta = el('studio-meta').textContent ?? '';
    expect(meta).toContain('12×24');
    expect(meta).toContain('12px');
    expect(meta).toContain('4 字符');
  });

  it('网格导引开关可切换且不报错', () => {
    const grid = el<HTMLInputElement>('studio-grid');
    expect(grid.checked).toBe(true);
    grid.checked = false;
    grid.dispatchEvent(new Event('change', { bubbles: true }));
    expect(el('studio-meta').textContent).toContain('字符');
  });
});
