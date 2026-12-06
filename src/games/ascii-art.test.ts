import { describe, it, expect } from 'vitest';
import {
  ASCII_ARTWORKS,
  asciiArtForLevel,
  normalizeArtwork,
  validateAsciiArt,
  MAX_ART_ROWS,
  MAX_ART_COLS,
} from './ascii-art.js';

describe('ASCII_ARTWORKS 画廊数据', () => {
  it('共 10 幅画作', () => {
    expect(ASCII_ARTWORKS).toHaveLength(10);
  });

  it('难度序号 1–10 递增且 id 唯一', () => {
    const ids = new Set<string>();
    ASCII_ARTWORKS.forEach((art, i) => {
      expect(art.difficulty).toBe(i + 1);
      expect(ids.has(art.id)).toBe(false);
      ids.add(art.id);
    });
  });

  it('每一幅都通过校验器（行宽一致 / 字符集合法 / 尺寸上限）', () => {
    for (const art of ASCII_ARTWORKS) {
      expect(validateAsciiArt(art), `画作 ${art.id} 校验失败`).toEqual([]);
    }
  });

  it('每幅行宽已对齐且非空', () => {
    for (const art of ASCII_ARTWORKS) {
      const width = art.lines[0].length;
      expect(width).toBeGreaterThan(0);
      for (const line of art.lines) {
        expect(line.length).toBe(width);
      }
    }
  });

  it('行数与列宽均在上限内', () => {
    for (const art of ASCII_ARTWORKS) {
      expect(art.lines.length).toBeLessThanOrEqual(MAX_ART_ROWS);
      expect(art.lines[0].length).toBeLessThanOrEqual(MAX_ART_COLS);
    }
  });

  it('难度递进：后一幅行数不少于前一幅（总体趋势）', () => {
    // 首幅最易（8 行），末幅最难（20 行）
    expect(ASCII_ARTWORKS[0].lines.length).toBeLessThan(
      ASCII_ARTWORKS[ASCII_ARTWORKS.length - 1].lines.length
    );
  });
});

describe('validateAsciiArt', () => {
  it('空画作报错', () => {
    expect(validateAsciiArt({ id: 'x', name: 'x', lines: [], difficulty: 1 })).toContain(
      '画作为空'
    );
  });

  it('行宽不一致报错', () => {
    const errors = validateAsciiArt({
      id: 'x',
      name: 'x',
      lines: ['ab', 'abc'],
      difficulty: 1,
    });
    expect(errors.some((e) => e.includes('不一致'))).toBe(true);
  });

  it('非法字符（大写）报错', () => {
    const errors = validateAsciiArt({
      id: 'x',
      name: 'x',
      lines: ['aB'],
      difficulty: 1,
    });
    expect(errors.some((e) => e.includes('非法字符'))).toBe(true);
  });

  it('超行数上限报错', () => {
    const lines = Array.from({ length: MAX_ART_ROWS + 1 }, () => 'a');
    const errors = validateAsciiArt({ id: 'x', name: 'x', lines, difficulty: 1 });
    expect(errors.some((e) => e.includes('行数'))).toBe(true);
  });

  it('超列宽上限报错', () => {
    const errors = validateAsciiArt({
      id: 'x',
      name: 'x',
      lines: ['a'.repeat(MAX_ART_COLS + 1)],
      difficulty: 1,
    });
    expect(errors.some((e) => e.includes('列宽'))).toBe(true);
  });
});

describe('normalizeArtwork', () => {
  it('把各行 padEnd 到最大列宽', () => {
    const art = normalizeArtwork({ id: 'x', name: 'x', lines: ['a', 'abc', 'ab'] });
    expect(art.lines).toEqual(['a  ', 'abc', 'ab ']);
  });
});

describe('asciiArtForLevel', () => {
  it('level 1–10 对应第 N 幅', () => {
    for (let i = 1; i <= 10; i++) {
      expect(asciiArtForLevel(i).id).toBe(ASCII_ARTWORKS[i - 1].id);
    }
  });

  it('超出 10 循环回绕', () => {
    expect(asciiArtForLevel(11).id).toBe(ASCII_ARTWORKS[0].id);
    expect(asciiArtForLevel(12).id).toBe(ASCII_ARTWORKS[1].id);
  });

  it('非法 level 回落首幅', () => {
    expect(asciiArtForLevel(0).id).toBe(ASCII_ARTWORKS[0].id);
    expect(asciiArtForLevel(-3).id).toBe(ASCII_ARTWORKS[0].id);
  });
});
