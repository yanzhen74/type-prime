/**
 * 字符艺术画画廊数据（扩展游戏第二模式，规格见 PLAN.md §15.5）。
 *
 * 10 幅手写等宽字符画，难度随行数 / 列宽 / 符号种类递进。
 * 字符集约束：仅小写字母 / 数字 / 空格 / 标准键盘符号——与 main.ts input 事件
 * `toLowerCase()` 口径一致（既有游戏家族同款），保证每个字符都能被真实敲出。
 * 校验器与数据同模块，避免二者漂移（沿用 tank-maps.ts 先例）。
 */

import type { AsciiArtwork } from '../core/types.js';

/** 画作最大行数（画布画作区 394px / cellH 18 ≈ 21 行，留 1 行余量） */
export const MAX_ART_ROWS = 20;
/** 画作最大列宽（画布宽 520px / cellW 12 ≈ 43 列，收紧到 36 保证两侧留白） */
export const MAX_ART_COLS = 36;

/** 可输入字符集：小写字母 + 数字 + 空格 + 标准键盘符号（不含大写） */
const ALLOWED_CHARS = new Set(
  'abcdefghijklmnopqrstuvwxyz0123456789 -=[]\\;\',./~!@#$%^&*()_+{}|:"<>?'.split('')
);

/** 单字符是否属于可输入字符集（创作工坊净化复用，避免与数据漂移） */
export function isAllowedArtChar(ch: string): boolean {
  return ALLOWED_CHARS.has(ch);
}

/** 原始画作定义（行宽未对齐，由 normalizeArtwork 统一 padEnd） */
interface RawArtwork {
  id: string;
  name: string;
  lines: string[];
}

/**
 * 画廊：顺序即难度递进（1 最易 → 10 最难）。
 * 全部手绘，仅用可输入字符集；行首缩进是画作构图的一部分，需真实敲空格。
 */
const RAW_ARTWORKS: RawArtwork[] = [
  {
    id: 'sailboat',
    name: '小帆船',
    lines: [
      '        |',
      '       /|',
      '      / |',
      '     /  |',
      '    /   |',
      '   /____|',
      '   \\____/',
      '~~~~~~~~~~~',
    ],
  },
  {
    id: 'cat',
    name: '猫咪',
    lines: [
      '    /\\_/\\',
      '   ( o.o )',
      '    > ^ <',
      '   /     \\',
      '  |       |',
      '  |       |',
      '   \\     /',
      '    |   |',
      '   _|   |_',
      '  (___|___)',
    ],
  },
  {
    id: 'balloon',
    name: '热气球',
    lines: [
      '      .----.',
      '     /      \\',
      '    |        |',
      '    |        |',
      '     \\      /',
      '      \\    /',
      '       \\  /',
      '       |  |',
      '      [____]',
      '      |    |',
      '      |____|',
    ],
  },
  {
    id: 'rocket',
    name: '火箭',
    lines: [
      '      /\\',
      '     /  \\',
      '    |    |',
      '    | () |',
      '    |    |',
      '   /|    |\\',
      '  / |    | \\',
      ' /__|____|__\\',
      '    |____|',
      '     \\  /',
      '      )(',
      '     (  )',
      '      ..',
    ],
  },
  {
    id: 'panda',
    name: '熊猫',
    lines: [
      '   .--.    .--.',
      '  (    )__(    )',
      '  |            |',
      '  |  ()    ()  |',
      '  |            |',
      '  |     __     |',
      '  |    (__)    |',
      '   \\          /',
      '    \\________/',
      '   /          \\',
      '  |            |',
      '  |            |',
      '   \\__________/',
    ],
  },
  {
    id: 'robot',
    name: '机器人',
    lines: [
      '     .------.',
      '     |      |',
      '     | o  o |',
      '     |  __  |',
      '     |______|',
      '   __|      |__',
      '  |  |      |  |',
      '  |  |______|  |',
      '  |__|      |__|',
      '     |      |',
      '     |______|',
      '     | |  | |',
      '     | |  | |',
      '    _|_|  |_|_',
    ],
  },
  {
    id: 'castle',
    name: '城堡',
    lines: [
      '  _   _   _   _',
      ' | |_| |_| |_| |',
      ' |             |',
      ' |  []     []  |',
      ' |             |',
      ' |_____   _____|',
      '      |   |',
      '      |   |',
      '   ___|   |___',
      '  |           |',
      '  |  []   []  |',
      '  |           |',
      '  |    ___    |',
      '  |   |   |   |',
      '  |   |   |   |',
      '__|___|___|___|__',
    ],
  },
  {
    id: 'music',
    name: '五线谱',
    lines: [
      '  ----------------------',
      '         ______',
      '        |      |',
      '  ------|------|--------',
      '        |      |',
      '        |      |',
      '  ------|------|--------',
      '        |      |',
      '        |      |',
      '  ------|------|--------',
      '     ___|   ___|',
      '    /   \\  /   \\',
      '  -|-----||-----|-------',
      '    \\___/  \\___/',
      '  ----------------------',
    ],
  },
  {
    id: 'phoenix',
    name: '凤凰',
    lines: [
      '          /\\',
      '         /  \\',
      '        |    |',
      '         \\__/',
      '        /    \\',
      '   ____/      \\____',
      '  /                \\',
      ' /  __          __  \\',
      ' | /  \\        /  \\ |',
      ' | |  |        |  | |',
      '  \\ \\_/        \\_/ /',
      '   \\              /',
      '    \\____    ____/',
      '         |  |',
      '         |  |',
      '        /    \\',
      '       /      \\',
      '      ~~~~~~~~~~',
    ],
  },
  {
    id: 'dragon',
    name: '巨龙',
    lines: [
      '             __',
      '            /  \\___',
      '           | o     \\',
      '           |    ^   |',
      '            \\______/',
      '           /        \\',
      '     _____/          \\',
      '    /                 \\',
      '   /  __           __  \\',
      '  |  /  \\         /  \\  |',
      '  | |    |       |    | |',
      '   \\ \\__/         \\__/ /',
      '    \\                 /',
      '     \\____       ____/',
      '          |     |',
      '          |     |',
      '         /       \\',
      '        /         \\',
      '       /           \\',
      '      ~~~~~~~~~~~~~~~',
    ],
  },
];

/** 把每行 padEnd 到最大列宽，保证行矩阵等宽（逐字符定位的前提） */
export function normalizeArtwork(raw: RawArtwork): AsciiArtwork {
  const width = Math.max(...raw.lines.map((l) => l.length));
  return {
    id: raw.id,
    name: raw.name,
    lines: raw.lines.map((l) => l.padEnd(width, ' ')),
    difficulty: 0, // 由下方按序号回填
  };
}

/** 校验单幅画作（PLAN §15.5 不变量，逐幅单测） */
export function validateAsciiArt(art: AsciiArtwork): string[] {
  const errors: string[] = [];
  if (art.lines.length === 0) {
    errors.push('画作为空');
    return errors;
  }
  if (art.lines.length > MAX_ART_ROWS) {
    errors.push(`行数 ${art.lines.length} 超过上限 ${MAX_ART_ROWS}`);
  }
  const width = art.lines[0].length;
  if (width > MAX_ART_COLS) {
    errors.push(`列宽 ${width} 超过上限 ${MAX_ART_COLS}`);
  }
  art.lines.forEach((line, i) => {
    if (line.length !== width) {
      errors.push(`第 ${i} 行宽度 ${line.length} 与首行 ${width} 不一致`);
    }
    for (const ch of line) {
      if (!ALLOWED_CHARS.has(ch)) {
        errors.push(`第 ${i} 行含非法字符 ${JSON.stringify(ch)}`);
      }
    }
  });
  return errors;
}

/** 画廊（已对齐行宽、回填难度序号 1–10） */
export const ASCII_ARTWORKS: AsciiArtwork[] = RAW_ARTWORKS.map((raw, i) => ({
  ...normalizeArtwork(raw),
  difficulty: i + 1,
}));

/** 按关卡循环取画（level 1–10 → 第 N 幅，超出循环；与坦克地图循环同口径） */
export function asciiArtForLevel(level: number): AsciiArtwork {
  const idx =
    (((Math.max(1, Math.floor(level)) - 1) % ASCII_ARTWORKS.length) + ASCII_ARTWORKS.length) %
    ASCII_ARTWORKS.length;
  return ASCII_ARTWORKS[idx];
}
