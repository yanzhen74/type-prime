/**
 * 字符艺术画 · 创作工坊（扩展面板第三模式，规格见 PLAN.md §16）。
 *
 * 等宽文本自由编辑：设定行/列/格子像素大小，monospace 文本框自由敲行 + 实时画布预览；
 * 草稿按用户隔离保存，发布到本机共享画廊（所有本地用户可见、可玩）， only 作者可删。
 *
 * 存储独立成 AsciiStudioStore（注入当前用户提供者），键统一 typeprime_ 前缀；
 * 不改动 UserProgress，避免与既有用户数据结构耦合（旧数据天然兼容）。
 */

import { isAllowedArtChar, normalizeArtwork } from './ascii-art.js';
import { alpha, type CanvasPalette } from '../render/theme.js';
import type { AsciiArtwork, AsciiDraft, AsciiGalleryEntry } from '../core/types.js';

// ── 配置上限（导出供测试与 UI 约束）───────────────────────────────────────────

export const STUDIO_MIN_ROWS = 4;
export const STUDIO_MAX_ROWS = 24;
export const STUDIO_MIN_COLS = 4;
export const STUDIO_MAX_COLS = 40;
export const STUDIO_MIN_CELL = 8;
export const STUDIO_MAX_CELL = 24;
/** 预览画布上限（像素） */
const PREVIEW_MAX_W = 480;
const PREVIEW_MAX_H = 360;

/** 共享画廊存储键（本机所有用户可见，不按用户隔离） */
const GALLERY_KEY = 'typeprime_ascii_gallery';

export interface StudioOwner {
  id: string;
  name: string;
}

/** 校验行/列/格子配置，返回错误列表（空=合法） */
export function validateStudioConfig(rows: number, cols: number, cell: number): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(rows) || rows < STUDIO_MIN_ROWS || rows > STUDIO_MAX_ROWS) {
    errors.push(`行数须在 ${STUDIO_MIN_ROWS}–${STUDIO_MAX_ROWS}`);
  }
  if (!Number.isFinite(cols) || cols < STUDIO_MIN_COLS || cols > STUDIO_MAX_COLS) {
    errors.push(`列数须在 ${STUDIO_MIN_COLS}–${STUDIO_MAX_COLS}`);
  }
  if (!Number.isFinite(cell) || cell < STUDIO_MIN_CELL || cell > STUDIO_MAX_CELL) {
    errors.push(`格子须在 ${STUDIO_MIN_CELL}–${STUDIO_MAX_CELL}px`);
  }
  return errors;
}

/** 把自由文本净化为等宽行矩阵：小写化、非法字符置空格、裁剪到 rows×cols、padEnd 对齐 */
export function sanitizeStudioLines(text: string, rows: number, cols: number): string[] {
  const raw = text.replace(/\r\n?/g, '\n').split('\n').slice(0, rows);
  const cleaned = raw.map((line) =>
    line
      .toLowerCase()
      .split('')
      .map((ch) => (isAllowedArtChar(ch) ? ch : ' '))
      .join('')
      .slice(0, cols)
  );
  while (cleaned.length < rows) cleaned.push('');
  return cleaned.map((l) => l.padEnd(cols, ' '));
}

/** 由净化行矩阵构造可游玩/可发布的画作 */
export function buildStudioArtwork(
  name: string,
  lines: string[],
  cellSize: number,
  id?: string
): AsciiArtwork {
  const base = normalizeArtwork({ id: id ?? `custom-${Date.now()}`, name, lines });
  return { ...base, difficulty: 0, cellSize };
}

// ── 存储（草稿按用户隔离；画廊本机共享）────────────────────────────────────────

export class AsciiStudioStore {
  constructor(private readonly getOwner: () => StudioOwner | undefined) {}

  /** 当前用户（发布作者/删除权限判定） */
  owner(): StudioOwner | undefined {
    return this.getOwner();
  }

  private draftsKey(): string {
    return `typeprime_ascii_drafts_${this.getOwner()?.id ?? 'anon'}`;
  }

  getDrafts(): AsciiDraft[] {
    try {
      const raw = localStorage.getItem(this.draftsKey());
      if (raw) {
        const parsed = JSON.parse(raw) as AsciiDraft[];
        if (Array.isArray(parsed)) return parsed.filter((d) => d && Array.isArray(d.lines));
      }
    } catch {
      // ignore
    }
    return [];
  }

  saveDraft(draft: AsciiDraft): void {
    const list = this.getDrafts().filter((d) => d.id !== draft.id);
    list.push(draft);
    localStorage.setItem(this.draftsKey(), JSON.stringify(list));
  }

  deleteDraft(id: string): void {
    localStorage.setItem(
      this.draftsKey(),
      JSON.stringify(this.getDrafts().filter((d) => d.id !== id))
    );
  }

  getGallery(): AsciiGalleryEntry[] {
    try {
      const raw = localStorage.getItem(GALLERY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as AsciiGalleryEntry[];
        if (Array.isArray(parsed)) return parsed.filter((e) => e && Array.isArray(e.lines));
      }
    } catch {
      // ignore
    }
    return [];
  }

  publish(entry: AsciiGalleryEntry): void {
    const list = this.getGallery().filter((e) => e.id !== entry.id);
    list.push(entry);
    localStorage.setItem(GALLERY_KEY, JSON.stringify(list));
  }

  /** 仅作者本人可删除自己的发布作品 */
  deleteGallery(id: string): boolean {
    const owner = this.getOwner();
    const list = this.getGallery();
    const target = list.find((e) => e.id === id);
    if (!target || !owner || target.authorId !== owner.id) return false;
    localStorage.setItem(GALLERY_KEY, JSON.stringify(list.filter((e) => e.id !== id)));
    return true;
  }
}

// ── 编辑器 UI ────────────────────────────────────────────────────────────────

export interface AsciiStudioDeps {
  store: AsciiStudioStore;
  getPalette: () => CanvasPalette;
  /** 试玩/玩他人作品：交由 main.ts 切到 ascii 模式并加载自定义画廊 */
  onPlay: (art: AsciiArtwork) => void;
  onToast?: (msg: string) => void;
}

/** 注入工坊 scoped 样式（复用 style.css 主题变量，不新增样式体系） */
function injectStudioStyles(): void {
  if (document.getElementById('ascii-studio-style')) return;
  const style = document.createElement('style');
  style.id = 'ascii-studio-style';
  style.textContent = `
#ascii-studio { display:flex; flex-direction:column; gap:10px; padding:8px 4px; }
#ascii-studio[hidden] { display:none; }
/* hidden 属性会被 .game-info/.game-controls 的 display:flex 覆盖，须强制隐藏 */
#panel-extra [hidden] { display:none !important; }
.studio-head { display:flex; align-items:baseline; justify-content:space-between; gap:8px; }
.studio-head h3 { margin:0; color:var(--text); font-size:15px; letter-spacing:.5px; }
.studio-meta { color:var(--muted); font-size:12px; font-family:"Courier New",monospace; }
.studio-config { display:flex; flex-wrap:wrap; gap:10px; align-items:center; color:var(--text); font-size:13px; }
.studio-config label { display:flex; align-items:center; gap:4px; }
.studio-config input { width:64px; padding:4px 6px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:4px; }
.studio-config input#studio-name { width:140px; }
.studio-config input:focus-visible, .studio-editor:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
.studio-toggle input { width:auto; accent-color:var(--accent); }
.studio-editor { width:100%; min-height:180px; box-sizing:border-box; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:6px; padding:8px; font:14px/1.5 "Courier New",monospace; white-space:pre; overflow:auto; resize:vertical; scrollbar-color:var(--border) var(--surface); scrollbar-width:thin; }
.studio-editor::-webkit-scrollbar, .studio-list::-webkit-scrollbar { width:10px; height:10px; }
.studio-editor::-webkit-scrollbar-track, .studio-list::-webkit-scrollbar-track { background:var(--surface); }
.studio-editor::-webkit-scrollbar-thumb, .studio-list::-webkit-scrollbar-thumb { background:var(--border); border-radius:5px; border:2px solid var(--surface); }
.studio-editor::-webkit-scrollbar-thumb:hover, .studio-list::-webkit-scrollbar-thumb:hover { background:var(--muted); }
.studio-preview-wrap { margin:0; display:flex; flex-direction:column; align-items:center; gap:4px; }
.studio-preview-wrap figcaption { color:var(--muted); font-size:12px; }
#studio-preview { border:1px solid var(--border); border-radius:6px; max-width:100%; box-shadow:0 2px 10px rgba(0,0,0,.18); }
.studio-actions { display:flex; gap:8px; flex-wrap:wrap; }
.studio-actions button { padding:6px 14px; background:var(--surface); color:var(--text); border:1px solid var(--border); border-radius:6px; cursor:pointer; font-size:13px; transition:filter .12s, transform .12s; }
.studio-actions button:hover { filter:brightness(1.12); transform:translateY(-1px); }
.studio-actions button:active { transform:translateY(0); }
.studio-actions button:focus-visible { outline:2px solid var(--accent); outline-offset:1px; }
#studio-publish { background:var(--accent); color:#fff; border-color:transparent; font-weight:600; }
#studio-play { background:transparent; color:var(--accent); border:1px solid var(--accent); }
#studio-clear { background:transparent; color:var(--danger); }
.studio-list-title { margin:6px 0 2px; color:var(--muted); font-size:13px; }
.studio-list { list-style:none; margin:0; padding:0; display:flex; flex-direction:column; gap:4px; max-height:180px; overflow:auto; scrollbar-color:var(--border) var(--surface); scrollbar-width:thin; }
.studio-list li { display:flex; align-items:center; gap:6px; padding:4px 8px; background:var(--surface); border:1px solid var(--border); border-radius:6px; color:var(--text); font-size:13px; }
.studio-list li span { flex:1; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
.studio-list-btn { padding:2px 8px; background:transparent; color:var(--accent); border:1px solid var(--border); border-radius:4px; cursor:pointer; font-size:12px; }
.studio-list-btn:hover { border-color:var(--accent); }
.studio-empty { color:var(--muted); justify-content:center; }
`;
  document.head.appendChild(style);
}

/** 自建工坊 DOM 追加到扩展面板（index.html 无需改动）；同时补模式 option 与快捷键标注 */
function ensureStudioDom(): void {
  if (document.getElementById('ascii-studio')) return;
  const panel = document.getElementById('panel-extra');
  if (!panel) return;
  injectStudioStyles();
  const modeSelect = document.getElementById('extra-game-mode') as HTMLSelectElement | null;
  if (modeSelect && !modeSelect.querySelector('option[value="studio"]')) {
    const opt = document.createElement('option');
    opt.value = 'studio';
    opt.textContent = '创作工坊';
    modeSelect.appendChild(opt);
    const label = panel.querySelector('label[for="extra-game-mode"]');
    if (label) label.innerHTML = '游戏 <kbd>Ctrl+Shift+1/2/3</kbd>：';
  }
  const root = document.createElement('div');
  root.id = 'ascii-studio';
  root.hidden = true;
  root.innerHTML = `
<div class="studio-head"><h3>创作工坊</h3><span id="studio-meta" class="studio-meta"></span></div>
<div class="studio-config">
  <label>作品名 <input id="studio-name" type="text" maxlength="20" placeholder="我的字符画"></label>
  <label>行数 <input id="studio-rows" type="number" min="4" max="24" value="12"></label>
  <label>列数 <input id="studio-cols" type="number" min="4" max="40" value="24"></label>
  <label>格子(px) <input id="studio-cell" type="number" min="8" max="24" value="12"></label>
  <label class="studio-toggle"><input id="studio-grid" type="checkbox" checked> 网格导引</label>
</div>
<textarea id="studio-editor" class="studio-editor" spellcheck="false" autocomplete="off" aria-label="字符画自由编辑" placeholder="在此自由敲行创作字符画（仅小写字母/数字/空格/标准符号，大写自动转小写）…"></textarea>
<figure class="studio-preview-wrap"><canvas id="studio-preview" width="480" height="360"></canvas><figcaption>实时预览</figcaption></figure>
<div class="studio-actions">
  <button id="studio-publish" type="button">发布到画廊</button>
  <button id="studio-save" type="button">保存草稿</button>
  <button id="studio-play" type="button">试玩</button>
  <button id="studio-clear" type="button">清空</button>
</div>
<p class="game-tip" id="studio-tip">设定行/列/格子大小后自由敲行，下方画布实时预览；「保存草稿」仅自己可见，「发布到画廊」本机所有用户可见可玩（仅作者可删）；「试玩」立即以打字玩法点亮自己的作品。</p>
<h4 class="studio-list-title">我的草稿</h4>
<ul id="studio-drafts" class="studio-list"></ul>
<h4 class="studio-list-title">共享画廊（本机所有用户可见）</h4>
<ul id="studio-gallery" class="studio-list"></ul>
`;
  panel.appendChild(root);
}

export class AsciiStudio {
  private readonly nameInput: HTMLInputElement;
  private readonly rowsInput: HTMLInputElement;
  private readonly colsInput: HTMLInputElement;
  private readonly cellInput: HTMLInputElement;
  private readonly editor: HTMLTextAreaElement;
  private readonly preview: HTMLCanvasElement;
  private readonly draftsList: HTMLElement;
  private readonly galleryList: HTMLElement;
  private readonly gridInput: HTMLInputElement;
  private readonly meta: HTMLElement;
  /** 当前编辑中的草稿 id（保存时 upsert；新建为 null） */
  private editingId: string | null = null;

  constructor(private readonly deps: AsciiStudioDeps) {
    ensureStudioDom();
    this.nameInput = document.getElementById('studio-name') as HTMLInputElement;
    this.rowsInput = document.getElementById('studio-rows') as HTMLInputElement;
    this.colsInput = document.getElementById('studio-cols') as HTMLInputElement;
    this.cellInput = document.getElementById('studio-cell') as HTMLInputElement;
    this.editor = document.getElementById('studio-editor') as HTMLTextAreaElement;
    this.preview = document.getElementById('studio-preview') as HTMLCanvasElement;
    this.draftsList = document.getElementById('studio-drafts') as HTMLElement;
    this.galleryList = document.getElementById('studio-gallery') as HTMLElement;
    this.gridInput = document.getElementById('studio-grid') as HTMLInputElement;
    this.meta = document.getElementById('studio-meta') as HTMLElement;
    this.editor.addEventListener('input', () => this.renderPreview());
    for (const el of [this.rowsInput, this.colsInput, this.cellInput]) {
      el.addEventListener('change', () => this.renderPreview());
    }
    this.gridInput.addEventListener('change', () => this.renderPreview());
    document.getElementById('studio-save')?.addEventListener('click', () => this.save());
    document.getElementById('studio-publish')?.addEventListener('click', () => this.publish());
    document.getElementById('studio-play')?.addEventListener('click', () => this.playCurrent());
    document.getElementById('studio-clear')?.addEventListener('click', () => {
      this.editor.value = '';
      this.editingId = null;
      this.renderPreview();
    });
    this.draftsList.addEventListener('click', (e) => this.onListClick(e, 'draft'));
    this.galleryList.addEventListener('click', (e) => this.onListClick(e, 'gallery'));
    this.refresh();
    this.renderPreview();
  }

  /** 当前配置（夹取到合法区间） */
  config(): { rows: number; cols: number; cell: number } {
    const clamp = (v: number, lo: number, hi: number): number =>
      Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.floor(v))) : lo;
    return {
      rows: clamp(Number(this.rowsInput.value), STUDIO_MIN_ROWS, STUDIO_MAX_ROWS),
      cols: clamp(Number(this.colsInput.value), STUDIO_MIN_COLS, STUDIO_MAX_COLS),
      cell: clamp(Number(this.cellInput.value), STUDIO_MIN_CELL, STUDIO_MAX_CELL),
    };
  }

  currentLines(): string[] {
    const { rows, cols } = this.config();
    return sanitizeStudioLines(this.editor.value, rows, cols);
  }

  currentArtwork(): AsciiArtwork {
    const { cell } = this.config();
    const name = this.nameInput.value.trim() || '未命名画作';
    return buildStudioArtwork(name, this.currentLines(), cell, this.editingId ?? undefined);
  }

  /** 加载草稿进编辑器 */
  loadDraft(d: AsciiDraft): void {
    this.editingId = d.id;
    this.nameInput.value = d.name;
    this.rowsInput.value = String(d.lines.length);
    this.colsInput.value = String(Math.max(...d.lines.map((l) => l.length)));
    this.cellInput.value = String(d.cellSize);
    this.editor.value = d.lines.join('\n');
    this.renderPreview();
  }

  save(): void {
    const art = this.currentArtwork();
    const draft: AsciiDraft = {
      id: this.editingId ?? art.id,
      name: art.name,
      lines: art.lines,
      cellSize: art.cellSize ?? STUDIO_MIN_CELL,
      updatedAt: Date.now(),
    };
    this.editingId = draft.id;
    this.deps.store.saveDraft(draft);
    this.refresh();
    this.deps.onToast?.(`已保存草稿「${draft.name}」`);
  }

  publish(): void {
    const owner = this.owner();
    if (!owner) {
      this.deps.onToast?.('请先选择用户再发布');
      return;
    }
    const art = this.currentArtwork();
    const entry: AsciiGalleryEntry = {
      ...art,
      id: this.editingId ?? art.id,
      author: owner.name,
      authorId: owner.id,
      publishedAt: Date.now(),
    };
    this.deps.store.publish(entry);
    this.refresh();
    this.deps.onToast?.(`已发布「${entry.name}」到共享画廊`);
  }

  playCurrent(): void {
    this.deps.onPlay(this.currentArtwork());
  }

  /** 重绘草稿/画廊列表（createElement 防注入） */
  refresh(): void {
    this.renderList(this.draftsList, this.deps.store.getDrafts(), 'draft');
    this.renderList(this.galleryList, this.deps.store.getGallery(), 'gallery');
  }

  private owner(): StudioOwner | undefined {
    return this.deps.store.owner();
  }

  private renderList(
    container: HTMLElement,
    items: (AsciiDraft | AsciiGalleryEntry)[],
    kind: 'draft' | 'gallery'
  ): void {
    container.textContent = '';
    if (items.length === 0) {
      const li = document.createElement('li');
      li.className = 'studio-empty';
      li.textContent = kind === 'draft' ? '暂无草稿' : '画廊空空如也，快来发布第一幅';
      container.appendChild(li);
      return;
    }
    const ownerId = this.owner()?.id;
    for (const item of items) {
      const li = document.createElement('li');
      const label = document.createElement('span');
      const meta =
        kind === 'gallery'
          ? ` · ${'author' in item ? item.author : ''} · ${item.lines.length}行`
          : ` · ${item.lines.length}行`;
      label.textContent = `${item.name}${meta}`;
      li.appendChild(label);
      li.appendChild(this.listButton('玩', kind, item.id, 'play'));
      if (kind === 'draft') {
        li.appendChild(this.listButton('编辑', kind, item.id, 'load'));
        li.appendChild(this.listButton('删', kind, item.id, 'delete'));
      } else if ('authorId' in item && item.authorId === ownerId) {
        li.appendChild(this.listButton('删', kind, item.id, 'delete'));
      }
      container.appendChild(li);
    }
  }

  private listButton(text: string, kind: string, id: string, action: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'studio-list-btn';
    btn.textContent = text;
    btn.dataset.kind = kind;
    btn.dataset.id = id;
    btn.dataset.action = action;
    return btn;
  }

  private onListClick(e: Event, kind: 'draft' | 'gallery'): void {
    const btn = (e.target as HTMLElement).closest(
      'button[data-action]'
    ) as HTMLButtonElement | null;
    if (!btn || btn.dataset.kind !== kind) return;
    const id = btn.dataset.id ?? '';
    const action = btn.dataset.action;
    if (kind === 'draft') {
      const draft = this.deps.store.getDrafts().find((d) => d.id === id);
      if (!draft) return;
      if (action === 'load') this.loadDraft(draft);
      else if (action === 'delete') {
        this.deps.store.deleteDraft(id);
        if (this.editingId === id) this.editingId = null;
        this.refresh();
      } else if (action === 'play') {
        this.deps.onPlay(buildStudioArtwork(draft.name, draft.lines, draft.cellSize, draft.id));
      }
    } else {
      const entry = this.deps.store.getGallery().find((g) => g.id === id);
      if (!entry) return;
      if (action === 'play') this.deps.onPlay(entry);
      else if (action === 'delete') {
        this.deps.store.deleteGallery(id);
        this.refresh();
      }
    }
  }

  /** 实时预览：按配置格子大小画等宽网格 + 字符；同步尺寸/字符读数 */
  renderPreview(): void {
    const { rows, cols, cell } = this.config();
    const lines = this.currentLines();
    const chars = lines.join('').replace(/ /g, '').length;
    this.meta.textContent = `${rows}×${cols} · ${cell}px · ${chars} 字符`;
    const cellH = Math.round(cell * 1.5);
    const scale = Math.min(1, PREVIEW_MAX_W / (cols * cell), PREVIEW_MAX_H / (rows * cellH));
    const cw = cell * scale;
    const ch = cellH * scale;
    this.preview.width = Math.max(1, Math.round(cols * cw));
    this.preview.height = Math.max(1, Math.round(rows * ch));
    const ctx = this.preview.getContext('2d');
    if (!ctx) return;
    const pal = this.deps.getPalette();
    ctx.fillStyle = pal.board;
    ctx.fillRect(0, 0, this.preview.width, this.preview.height);
    ctx.fillStyle = alpha(pal.grid, 0.5);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        ctx.fillRect(c * cw, r * ch, 1, 1);
      }
    }
    if (this.gridInput.checked) {
      ctx.strokeStyle = alpha(pal.grid, 0.35);
      ctx.lineWidth = 1;
      for (let c = 1; c < cols; c++) {
        ctx.beginPath();
        ctx.moveTo(c * cw, 0);
        ctx.lineTo(c * cw, this.preview.height);
        ctx.stroke();
      }
      for (let r = 1; r < rows; r++) {
        ctx.beginPath();
        ctx.moveTo(0, r * ch);
        ctx.lineTo(this.preview.width, r * ch);
        ctx.stroke();
      }
    }
    ctx.font = `${Math.max(8, Math.round(cw * 1.16))}px "Courier New", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = pal.ink;
    lines.forEach((line, r) => {
      for (let c = 0; c < line.length; c++) {
        const chChar = line[c];
        if (chChar === ' ') continue;
        ctx.fillText(chChar, c * cw + cw / 2, r * ch + ch / 2);
      }
    });
  }
}
