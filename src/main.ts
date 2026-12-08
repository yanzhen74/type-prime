import { UserProgress } from './core/storage.js';
import { KeyboardRenderer } from './train/keyboard.js';
import { FallingWordGame, type GameOptions } from './games/game.js';
import { TypingShooterGame } from './games/typing-shooter-game.js';
import { ZombieTypingGame } from './games/zombie-typing-game.js';
import { TankBattleGame } from './games/tank-battle-game.js';
import { TankControls } from './games/tank-controls.js';
import { AsciiArtGame } from './games/ascii-art-game.js';
import { AsciiStudio, AsciiStudioStore } from './games/ascii-studio.js';
import { TypingEngine } from './core/input.js';
import { TrainPanel } from './train/train-panel.js';
import { VocabularyBank } from './vocab/vocabulary.js';
import { ReviewScheduler } from './vocab/review.js';
import { VocabPanel } from './vocab/vocab-panel.js';
import { Dialog } from './core/dialog.js';
import { SoundManager, type GameSfx } from './games/sound-manager.js';
import { ThemeManager, isThemeName } from './render/theme.js';
import type { GameBaseState, TankState, AsciiState, AsciiArtwork } from './core/types.js';

/** 游戏难度设置（持久化到 localStorage） */
interface GameSettings {
  /** 游戏模式：单词掉落 / 闯关射击 / 僵尸大战 */
  mode: 'falling' | 'shooter' | 'zombie';
  startingLevel: number;
  speedMultiplier: number;
  wordSource: 'builtin' | 'vocab';
  /** 音效开关（WebAudio 实时合成，见 sound-manager.ts） */
  sound: boolean;
}

const GAME_SETTINGS_KEY = 'typeprime_game_settings';

const DEFAULT_GAME_SETTINGS: GameSettings = {
  mode: 'falling',
  startingLevel: 1,
  speedMultiplier: 1,
  wordSource: 'builtin',
  sound: true,
};

/** 扩展游戏设置（持久化到 localStorage；坦克大战 / 字符艺术画） */
interface ExtraGameSettings {
  /** 扩展游戏模式：坦克大战 / 字符艺术画 / 创作工坊 */
  mode: 'tank' | 'ascii' | 'studio';
  startingLevel: number;
}

const EXTRA_GAME_SETTINGS_KEY = 'typeprime_extra_game_settings';

const DEFAULT_EXTRA_GAME_SETTINGS: ExtraGameSettings = {
  mode: 'tank',
  startingLevel: 1,
};

/** Ctrl+Shift+数字 → 扩展游戏模式（用 e.code；与游戏面板/训练子标签构成第三处同名键） */
const EXTRA_GAME_MODE_CODES: Record<string, ExtraGameSettings['mode']> = {
  Digit1: 'tank',
  Digit2: 'ascii',
  Digit3: 'studio',
};

/** Ctrl+Shift+数字 → 游戏模式（用 e.code 避开 Shift 改变 e.key 的布局差异） */
const GAME_MODE_CODES: Record<string, GameSettings['mode']> = {
  Digit1: 'falling',
  Digit2: 'shooter',
  Digit3: 'zombie',
};
/** Ctrl+Shift+4 切换词源（仅单词掉落模式有效） */
const WORD_SOURCE_CODE = 'Digit4';
/** Ctrl+Shift+5 切换音效开关 */
const SOUND_CODE = 'Digit5';
/** Ctrl+Shift+6 循环切换主题（全局生效；不用 Ctrl+Shift+T 是因为被浏览器「恢复关闭的标签页」占用） */
const THEME_CODE = 'Digit6';
/** 起始等级循环范围 */
const START_LEVEL_MIN = 1;
const START_LEVEL_MAX = 10;
/** 速度倍率档位（循环切换） */
const SPEED_STEPS = [0.5, 0.75, 1, 1.5, 2];
/** 设置行提示位默认文案与快捷键闪现时长 */
const GAME_SETTINGS_HINT_DEFAULT = '设置变更后自动重置游戏';
const GAME_SETTINGS_HINT_TTL = 1500;

/** 扩展面板玩法提示（按模式切换；含 kbd 标注） */
const EXTRA_TIP_TANK =
  '<kbd>↑↓←→</kbd> 移动坦克并转向瞄准；输入敌坦克上方的单词逐字开火，打完最后一字发射必杀导弹；无激活目标时任意字母沿炮口轰砖削钢（自家基地免疫）。<kbd>Enter</kbd> 开始，<kbd>Ctrl+P</kbd> 暂停，<kbd>Esc</kbd> 重置，<kbd>Ctrl+Shift+5</kbd> 音效开关。守住底部大本营，累计通关 10 关获胜！';
const EXTRA_TIP_ASCII =
  '逐字符敲出当前行即可点亮字符画，行尾自动换行（无需 Enter）；空格须真实输入，<kbd>Backspace</kbd> 回退当前行。失误耗墨水、完成行回墨，墨水归零即失败。<kbd>Enter</kbd> 开始，<kbd>Ctrl+P</kbd> 暂停，<kbd>Esc</kbd> 重置。累计完成 10 幅画作落成画廊！';

/**
 * 输入字符归一：全角 ASCII（中文输入法全角模式）→ 半角，全角空格 → 普通空格。
 * 字符艺术画含 / | \ ~ 等符号，IME 全角形态须还原才能命中期望字符。
 */
function normalizeInputChar(char: string): string {
  const code = char.charCodeAt(0);
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCharCode(code - 0xfee0);
  if (code === 0x3000) return ' ';
  return char;
}

class App {
  private storage: UserProgress;
  private keyboard: KeyboardRenderer | null = null;
  private game: FallingWordGame | TypingShooterGame | ZombieTypingGame;
  private vocabulary: VocabularyBank;
  private review: ReviewScheduler;
  private typingEngine: TypingEngine;
  private trainPanel: TrainPanel;
  private vocabPanel: VocabPanel;
  /** 训练面板隐藏输入框（#train-input），元素缺失时为 null，仅用于焦点管理 */
  private trainInput: HTMLInputElement | null = null;
  private helpModal: HTMLElement | null = null;
  /** 页内模态对话框，替代被沙箱 iframe 禁用的 window.prompt/alert */
  private dialog = new Dialog();

  private userSelect = document.getElementById('user-select') as HTMLSelectElement;
  private btnAddUser = document.getElementById('btn-add-user') as HTMLButtonElement;
  private tabButtons = document.querySelectorAll('.tab-btn');
  private panels = document.querySelectorAll('.panel');
  private gameInput = document.getElementById('game-input') as HTMLInputElement;

  private scoreEl = document.getElementById('score') as HTMLElement;
  private livesEl = document.getElementById('lives') as HTMLElement;
  private levelEl = document.getElementById('level') as HTMLElement;
  private mistakesEl = document.getElementById('mistakes') as HTMLElement;
  private accuracyEl = document.getElementById('accuracy') as HTMLElement;
  private btnStart = document.getElementById('btn-start') as HTMLButtonElement;
  private btnPause = document.getElementById('btn-pause') as HTMLButtonElement;
  private btnReset = document.getElementById('btn-reset') as HTMLButtonElement;
  private rankBody = document.querySelector('#rank-table tbody') as HTMLElement;

  // 游戏难度设置控件
  private gameStartLevel = document.getElementById('game-start-level') as HTMLSelectElement;
  private gameSpeed = document.getElementById('game-speed') as HTMLSelectElement;
  private gameWordSource = document.getElementById('game-word-source') as HTMLSelectElement;
  private gameModeSelect = document.getElementById('game-mode') as HTMLSelectElement;
  /** 音效开关（只切换播放器状态，不重建游戏实例） */
  private gameSoundSelect = document.getElementById('game-sound') as HTMLSelectElement | null;
  /** 音效播放器：三个游戏模式共用，可整体开关 */
  private readonly sound = new SoundManager();
  /** 主题管理器：DOM 变量与 Canvas 取色的单一入口，切换不重建游戏实例 */
  private readonly theme = new ThemeManager();
  /** 顶栏主题下拉（元素缺失时为 null，快捷键仍可用） */
  private themeSelect = document.getElementById('theme-select') as HTMLSelectElement | null;
  /** 游戏面板设置控件持有焦点时为 true，用于抑制 #game-input 失焦自动重聚焦抢夺下拉焦点 */
  private gameControlFocused = false;
  /** 设置行提示位：快捷键调整后闪现当前值 */
  private gameSettingsHint = document.getElementById('game-settings-hint');
  private settingsHintTimer = 0;

  // ── 扩展游戏面板（当前：坦克大战；独立实例与输入，PLAN §14.12）──────────────
  /** 扩展游戏实例（独立于游戏面板 game，避免两面板模式切换互相干扰） */
  private extraGame: TankBattleGame | AsciiArtGame;
  /** 方向键按住状态通道（字符走 TypingEngine、方向走此模块，main.ts 统一分发） */
  private extraControls: TankControls;
  private extraInput = document.getElementById('extra-game-input') as HTMLInputElement;
  private extraGameModeSelect = document.getElementById('extra-game-mode') as HTMLSelectElement;
  private extraStartLevel = document.getElementById('extra-start-level') as HTMLSelectElement;
  private extraSettingsHint = document.getElementById('extra-settings-hint');
  private extraSettingsHintTimer = 0;
  /**
   * 扩展面板设置控件（或顶栏下拉）持有焦点时为 true：既抑制 #extra-game-input
   * 失焦重聚焦抢夺下拉焦点，也门控 TankControls 不拦截方向键（否则下拉无法用 ↑↓ 导航）。
   */
  private extraControlFocused = false;
  private extraScoreEl = document.getElementById('extra-score') as HTMLElement;
  private extraLivesEl = document.getElementById('extra-lives') as HTMLElement;
  private extraLevelEl = document.getElementById('extra-level') as HTMLElement;
  private extraFireEl = document.getElementById('extra-fire') as HTMLElement;
  private extraEnemiesEl = document.getElementById('extra-enemies') as HTMLElement;
  private extraKillsEl = document.getElementById('extra-kills') as HTMLElement;
  private extraInterceptionsEl = document.getElementById('extra-interceptions') as HTMLElement;
  private extraAccuracyEl = document.getElementById('extra-accuracy') as HTMLElement;
  private extraBtnStart = document.getElementById('extra-btn-start') as HTMLButtonElement;
  private extraBtnPause = document.getElementById('extra-btn-pause') as HTMLButtonElement;
  private extraBtnReset = document.getElementById('extra-btn-reset') as HTMLButtonElement;
  /** 缓存最近一帧扩展游戏状态（游戏结束写回统计用；引用为引擎内部活对象） */
  private lastExtraState: TankState | AsciiState | null = null;
  /** 创作工坊（第三模式）：DOM 自建，存储独立于 UserProgress */
  private studio: AsciiStudio;
  private readonly studioStore: AsciiStudioStore;
  /** 试玩自定义作品时暂存，createExtraGame 消费后清空 */
  private pendingCustomArt: AsciiArtwork | null = null;
  /** 本局开始时间戳（写回 GameSession.duration） */
  private extraGameStartedAt = 0;

  constructor() {
    this.storage = new UserProgress();
    // 首屏即套用已保存主题（index.html 内联脚本已预先写入，此处兜底存储不可用等场景）
    this.theme.applyDom();
    // 旧版训练面板 DOM（keyboard-container / finger-hint / hands-diagram）已随
    // #panel-train 重构移除，元素存在时才初始化旧渲染器，避免阻塞整个应用启动。
    if (
      document.getElementById('keyboard-container') &&
      document.getElementById('finger-hint') &&
      document.getElementById('hands-diagram')
    ) {
      this.keyboard = new KeyboardRenderer('keyboard-container', 'finger-hint', 'hands-diagram');
    }

    // 指法训练面板：词库 + 统一输入引擎 + 面板协调器。
    // 输入引擎优先绑定 #train-input 隐藏输入框；元素缺失时由 TypingEngine
    // 自建隐藏输入框兜底，保证训练功能仍可用。
    this.vocabulary = new VocabularyBank();
    this.review = new ReviewScheduler();
    const trainInputEl = document.getElementById('train-input');
    this.trainInput = trainInputEl instanceof HTMLInputElement ? trainInputEl : null;
    this.typingEngine = this.trainInput ? new TypingEngine(this.trainInput) : new TypingEngine();
    this.trainPanel = new TrainPanel({
      typingEngine: this.typingEngine,
      keyboard: this.keyboard,
      vocabulary: this.vocabulary,
      progress: this.storage,
      review: this.review,
      currentUser: () => this.storage.getCurrentUser()?.name ?? 'Guest',
      getPalette: this.theme.provider(),
      onStartReview: (wordIds) => this.startReview(wordIds),
      onStartKeyDrill: (keys) => this.startKeyDrill(keys),
    });
    this.vocabPanel = new VocabPanel({
      vocabulary: this.vocabulary,
      review: this.review,
      progress: this.storage,
      onStartReview: (wordIds) => this.startReview(wordIds),
    });

    const gameSettings = this.loadGameSettings();
    this.applySettingsToControls(gameSettings);
    this.sound.setEnabled(gameSettings.sound);
    this.game = this.createGame(gameSettings);

    // 扩展游戏面板：独立设置 + 独立实例 + 方向键通道（PLAN §14.12）
    const extraSettings = this.loadExtraSettings();
    this.applyExtraSettingsToControls(extraSettings);
    this.extraControls = new TankControls({
      // 仅扩展面板激活、焦点不在设置控件且当前为坦克模式时拦截方向键
      // （字符艺术画无方向键语义，放行供页面滚动；亦避免抢下拉的 ↑↓ 导航）
      isActive: () =>
        this.isExtraPanelActive() &&
        !this.extraControlFocused &&
        this.extraGameModeSelect.value === 'tank',
    });
    this.extraControls.attach();
    this.studioStore = new AsciiStudioStore(() => {
      const u = this.storage.getCurrentUser();
      return u ? { id: u.id, name: u.name } : undefined;
    });
    this.studio = new AsciiStudio({
      store: this.studioStore,
      getPalette: this.theme.provider(),
      onPlay: (art) => this.playCustomArtwork(art),
      onToast: (msg) => this.flashExtraSettingHint(msg),
    });
    this.extraGame = this.createExtraGame(extraSettings);
    this.extraGame.redraw(); // 初始棋盘预览（未开始也绘制地图 + HUD）
    this.syncExtraModeVisibility(extraSettings.mode);

    this.helpModal = document.getElementById('help-modal');

    this.initTabs();
    this.initUserControls();
    this.initTheme();
    this.initGameControls();
    this.initGameSettings();
    this.initKeyboardInput();
    this.initExtraControls();
    this.initExtraSettings();
    this.initExtraKeyboardInput();
    this.initGlobalShortcuts();
    this.renderUserSelect();
    this.renderRank();
  }

  private initTabs(): void {
    this.tabButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        const tab = btn.getAttribute('data-tab');
        if (tab) this.switchTab(tab);
      });
    });
  }

  /** 切换到指定面板（train / game / rank） */
  private switchTab(tab: string): void {
    this.tabButtons.forEach((b) => b.classList.remove('active'));
    this.panels.forEach((p) => p.classList.remove('active'));

    const activeBtn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
    activeBtn?.classList.add('active');
    const panel = document.getElementById(`panel-${tab}`);
    panel?.classList.add('active');

    // 键盘动画只在训练面板可见时跑帧循环，切走后停掉以免与游戏渲染争抢帧预算
    this.trainPanel.setPanelVisible(tab === 'train');

    if (tab === 'train') {
      this.focusTrainInput();
    } else {
      // 切离训练面板时禁用隐藏输入框，避免其失焦自动重聚焦与游戏输入框
      // 互相争抢焦点（详见 suspendTrainInput 注释）。
      this.suspendTrainInput();
      if (tab === 'game') {
        this.focusGameInput();
      } else if (tab === 'vocab') {
        this.vocabPanel.refresh();
      } else if (tab === 'extra') {
        this.focusExtraInput();
      }
    }

    // 切离扩展面板时清空方向键按住状态，防止残留方向导致坦克自行移动
    if (tab !== 'extra') {
      this.extraControls.clear();
    }
  }

  private initUserControls(): void {
    this.userSelect.addEventListener('change', () => {
      this.storage.setCurrentUser(this.userSelect.value);
      this.renderRank();
      this.vocabPanel.refresh();
      this.studio.refresh();
      this.resetTrainPanel();
      this.releaseUserControlFocus();
    });

    // 下拉展开期间需要持续持有焦点：交互期间临时禁用隐藏输入框，
    // 避免 TypingEngine 的失焦自动重聚焦关闭下拉弹层。
    this.userSelect.addEventListener('focus', () => {
      this.suspendTrainInput();
      this.extraControlFocused = true;
    });
    this.userSelect.addEventListener('blur', () => {
      this.extraControlFocused = false;
      this.releaseUserControlFocus();
    });

    this.btnAddUser.addEventListener('click', () => {
      void this.handleAddUser();
    });

    // 训练面板内 select / textarea 焦点保护：交互期间禁用隐藏输入框，
    // 避免 TypingEngine 的失焦自动重聚焦抢夺用户正在操作的控件焦点。
    const levelSelector = document.getElementById('level-selector');
    levelSelector?.addEventListener('focus', () => this.suspendTrainInput());
    levelSelector?.addEventListener('blur', () => this.releaseUserControlFocus());

    const articleTextarea = document.getElementById('article-textarea');
    articleTextarea?.addEventListener('focus', () => this.suspendTrainInput());
    articleTextarea?.addEventListener('blur', () => this.releaseUserControlFocus());

    // 文章库下拉框焦点保护（与 levelSelector 同理）
    const articleSelect = document.getElementById('article-select');
    articleSelect?.addEventListener('focus', () => this.suspendTrainInput());
    articleSelect?.addEventListener('blur', () => this.releaseUserControlFocus());

    // 单词练习词库选择控件焦点保护：分类勾选框为动态生成，
    // 用 focusin/focusout 委托到容器（focus/blur 不冒泡，focusin/focusout 冒泡）。
    const wordSelect = document.getElementById('train-word-select');
    wordSelect?.addEventListener('focusin', () => this.suspendTrainInput());
    wordSelect?.addEventListener('focusout', () => this.releaseUserControlFocus());

    // 错误分析视图焦点保护：热力图键帽/复习按钮均为动态生成，
    // 同样用 focusin/focusout 委托到容器（与词库选择控件同理）。
    const statsView = document.getElementById('train-stats-view');
    statsView?.addEventListener('focusin', () => this.suspendTrainInput());
    statsView?.addEventListener('focusout', () => this.releaseUserControlFocus());
  }

  /**
   * 弹出输入对话框获取用户名并新增用户。
   * 交互期间禁用隐藏输入框，避免 TypingEngine 自动重聚焦抢走对话框焦点。
   */
  private async handleAddUser(): Promise<void> {
    this.suspendTrainInput();
    const result = await this.dialog.open({
      title: '添加用户',
      input: { label: '用户名', placeholder: '请输入新用户名称' },
      okText: '添加',
      cancelText: '取消',
    });
    this.releaseUserControlFocus();
    if (!result.confirmed) {
      return;
    }
    const name = result.value.trim();
    if (name === '') {
      return;
    }
    const user = this.storage.addUser(name);
    this.renderUserSelect();
    this.storage.setCurrentUser(user.id);
    this.userSelect.value = user.id;
    this.renderRank();
    this.vocabPanel.refresh();
    this.resetTrainPanel();
  }

  /** 弹出仅含确认按钮的提示对话框（替代 window.alert） */
  private async alertUser(message: string, title = '提示'): Promise<void> {
    this.suspendTrainInput();
    await this.dialog.open({ title, message, showCancel: false, okText: '知道了' });
    this.releaseUserControlFocus();
  }

  private initGameControls(): void {
    this.btnStart.addEventListener('click', () => {
      // 点击本身就是用户手势，在此解锁音频上下文（绕过浏览器自动播放策略）
      this.sound.unlock();
      this.game.start();
      this.focusGameInput();
    });
    this.btnPause.addEventListener('click', () => this.game.pause());
    this.btnReset.addEventListener('click', () => this.game.reset());
  }

  // -------------------------------------------------------------------------
  // 全局主题（顶栏下拉 + Ctrl+Shift+6）
  // -------------------------------------------------------------------------

  /**
   * 顶栏主题下拉：变更即换肤（DOM 变量 + Canvas 重绘），并做焦点保护。
   * 主题位于顶栏而非游戏设置行，四个面板下均可操作，因此同时需要
   * 训练输入框挂起与游戏输入框重聚焦抑制两套保护。
   */
  private initTheme(): void {
    this.theme.onChange(() => {
      this.game.redraw();
      this.extraGame.redraw();
      this.trainPanel.redraw();
    });
    const select = this.themeSelect;
    if (!select) return;
    select.value = this.theme.current;
    select.addEventListener('change', () => {
      if (isThemeName(select.value)) {
        this.theme.set(select.value);
      }
      this.releaseUserControlFocus();
    });
    select.addEventListener('focus', () => {
      this.suspendTrainInput();
      this.gameControlFocused = true;
      this.extraControlFocused = true;
    });
    select.addEventListener('blur', () => {
      this.gameControlFocused = false;
      this.extraControlFocused = false;
      this.releaseUserControlFocus();
    });
  }

  /** Ctrl+Shift+6：循环切换主题（全局生效，含训练/词库/排行榜面板） */
  private cycleThemeByShortcut(): void {
    const next = this.theme.cycle();
    if (this.themeSelect) {
      this.themeSelect.value = next;
    }
  }

  // -------------------------------------------------------------------------
  // 游戏难度设置（起始等级 / 速度倍率 / 词源）
  // -------------------------------------------------------------------------

  private initGameSettings(): void {
    const controls = [
      this.gameModeSelect,
      this.gameStartLevel,
      this.gameSpeed,
      this.gameWordSource,
    ];
    for (const control of controls) {
      control.addEventListener('change', () => this.handleGameSettingChange());
      this.protectControlFocus(control);
    }
    // 音效开关只切换播放器状态，不需要重建游戏实例（避免打断当前局）
    if (this.gameSoundSelect) {
      this.gameSoundSelect.addEventListener('change', () => this.handleSoundSettingChange());
      this.protectControlFocus(this.gameSoundSelect);
    }
  }

  /**
   * 焦点保护：设置控件展开期间置位 gameControlFocused，抑制 #game-input
   * 失焦自动重聚焦抢夺下拉焦点；blur 时把焦点交还游戏输入框。
   */
  private protectControlFocus(control: HTMLElement): void {
    control.addEventListener('focus', () => {
      this.gameControlFocused = true;
    });
    control.addEventListener('blur', () => {
      this.gameControlFocused = false;
      if (this.isGamePanelActive()) {
        this.focusGameInput();
      }
    });
  }

  /** 设置变更：持久化并重建当前模式的游戏实例（重置当前局） */
  private handleGameSettingChange(): void {
    const settings = this.readGameSettings();
    this.saveGameSettings(settings);
    this.game = this.createGame(settings);
    this.syncWordSourceDisabled(settings);
  }

  /** 按设置构造对应模式的游戏实例 */
  private createGame(
    settings: GameSettings
  ): FallingWordGame | TypingShooterGame | ZombieTypingGame {
    const onUpdate = (state: GameBaseState) => this.onGameUpdate(state);
    const onGameOver = (score: number) => this.onGameOver(score);
    if (settings.mode === 'shooter') {
      return new TypingShooterGame('game-canvas', onUpdate, onGameOver, {
        startingLevel: settings.startingLevel,
        speedMultiplier: settings.speedMultiplier,
        onSfx: this.gameSfxHandler(),
        getPalette: this.theme.provider(),
      });
    }
    if (settings.mode === 'zombie') {
      return new ZombieTypingGame('game-canvas', onUpdate, onGameOver, {
        startingLevel: settings.startingLevel,
        speedMultiplier: settings.speedMultiplier,
        onSfx: this.gameSfxHandler(),
        getPalette: this.theme.provider(),
      });
    }
    return new FallingWordGame(
      'game-canvas',
      onUpdate,
      onGameOver,
      this.buildGameOptions(settings)
    );
  }

  /** 闯关射击/僵尸大战不使用词库词源，禁用该下拉避免误导 */
  private syncWordSourceDisabled(settings: GameSettings): void {
    this.gameWordSource.disabled = settings.mode !== 'falling';
  }

  // -------------------------------------------------------------------------
  // 游戏面板设置快捷键（全键盘化，详见 PLAN.md §10.6）
  // -------------------------------------------------------------------------

  /** Ctrl+Shift+1/2/3：切换游戏模式 */
  private setGameModeByShortcut(mode: GameSettings['mode']): void {
    this.gameModeSelect.value = mode;
    this.handleGameSettingChange();
    this.flashGameSettingHint(`模式：${this.selectedText(this.gameModeSelect)}`);
  }

  /** Ctrl+↑/↓：起始等级 ±1，1–10 循环 */
  private stepStartingLevel(delta: number): void {
    const current = Number(this.gameStartLevel.value) || DEFAULT_GAME_SETTINGS.startingLevel;
    const span = START_LEVEL_MAX - START_LEVEL_MIN + 1;
    const next = ((((current - START_LEVEL_MIN + delta) % span) + span) % span) + START_LEVEL_MIN;
    this.gameStartLevel.value = String(next);
    this.handleGameSettingChange();
    this.flashGameSettingHint(`起始等级：${next}`);
  }

  /** Ctrl+←/→：速度倍率在档位间循环 */
  private stepSpeedMultiplier(delta: number): void {
    const index = SPEED_STEPS.indexOf(Number(this.gameSpeed.value));
    const from = index >= 0 ? index : SPEED_STEPS.indexOf(DEFAULT_GAME_SETTINGS.speedMultiplier);
    const span = SPEED_STEPS.length;
    const next = SPEED_STEPS[(((from + delta) % span) + span) % span];
    this.gameSpeed.value = String(next);
    this.handleGameSettingChange();
    this.flashGameSettingHint(`速度倍率：${next}x`);
  }

  /** Ctrl+Shift+4：切换词源；非单词掉落模式下拉本就禁用，仅提示不生效 */
  private toggleWordSourceByShortcut(): void {
    if (this.gameWordSource.disabled) {
      this.flashGameSettingHint('词源：仅单词掉落模式可切换');
      return;
    }
    this.gameWordSource.value = this.gameWordSource.value === 'vocab' ? 'builtin' : 'vocab';
    this.handleGameSettingChange();
    this.flashGameSettingHint(`词源：${this.selectedText(this.gameWordSource)}`);
  }

  /** Ctrl+Shift+5：切换音效开关 */
  private toggleSoundByShortcut(): void {
    const select = this.gameSoundSelect;
    if (!select) return;
    select.value = select.value === 'off' ? 'on' : 'off';
    this.handleSoundSettingChange();
  }

  /** 音效开关变更：持久化 + 切换播放器状态（不重建游戏实例） */
  private handleSoundSettingChange(): void {
    const settings = this.readGameSettings();
    this.saveGameSettings(settings);
    this.sound.setEnabled(settings.sound);
    this.flashGameSettingHint(`音效：${settings.sound ? '开' : '关'}`);
    if (settings.sound) {
      // 开关动作本身就是用户手势，顺手解锁上下文并给一声反馈
      this.sound.unlock();
      this.sound.play('key');
    }
  }

  /** 三个游戏模式共用的音效回调（各模式事件名均为 GameSfx 子集） */
  private gameSfxHandler(): (name: GameSfx) => void {
    return (name) => this.sound.play(name);
  }

  private selectedText(select: HTMLSelectElement): string {
    return select.selectedOptions[0]?.textContent?.trim() ?? select.value;
  }

  /** 在设置行提示位闪现当前值，超时后恢复默认文案；焦点交还游戏输入框 */
  private flashGameSettingHint(text: string): void {
    const hint = this.gameSettingsHint;
    window.clearTimeout(this.settingsHintTimer);
    if (hint) {
      hint.textContent = text;
      hint.classList.add('flash');
      this.settingsHintTimer = window.setTimeout(() => {
        hint.textContent = GAME_SETTINGS_HINT_DEFAULT;
        hint.classList.remove('flash');
      }, GAME_SETTINGS_HINT_TTL);
    }
    this.focusGameInput();
  }

  private loadGameSettings(): GameSettings {
    try {
      const raw = localStorage.getItem(GAME_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<GameSettings>;
        return {
          mode: parsed.mode === 'shooter' || parsed.mode === 'zombie' ? parsed.mode : 'falling',
          startingLevel: parsed.startingLevel ?? DEFAULT_GAME_SETTINGS.startingLevel,
          speedMultiplier: parsed.speedMultiplier ?? DEFAULT_GAME_SETTINGS.speedMultiplier,
          wordSource: parsed.wordSource === 'vocab' ? 'vocab' : 'builtin',
          sound: parsed.sound ?? DEFAULT_GAME_SETTINGS.sound,
        };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_GAME_SETTINGS };
  }

  private saveGameSettings(settings: GameSettings): void {
    localStorage.setItem(GAME_SETTINGS_KEY, JSON.stringify(settings));
  }

  private applySettingsToControls(settings: GameSettings): void {
    this.gameModeSelect.value = settings.mode;
    this.gameStartLevel.value = String(settings.startingLevel);
    this.gameSpeed.value = String(settings.speedMultiplier);
    this.gameWordSource.value = settings.wordSource;
    if (this.gameSoundSelect) {
      this.gameSoundSelect.value = settings.sound ? 'on' : 'off';
    }
    this.syncWordSourceDisabled(settings);
  }

  private readGameSettings(): GameSettings {
    const level = Number(this.gameStartLevel.value);
    const speed = Number(this.gameSpeed.value);
    return {
      mode:
        this.gameModeSelect.value === 'shooter' || this.gameModeSelect.value === 'zombie'
          ? this.gameModeSelect.value
          : 'falling',
      startingLevel: Number.isFinite(level) && level >= 1 ? level : 1,
      speedMultiplier: Number.isFinite(speed) && speed > 0 ? speed : 1,
      wordSource: this.gameWordSource.value === 'vocab' ? 'vocab' : 'builtin',
      sound: this.gameSoundSelect?.value !== 'off',
    };
  }

  private buildGameOptions(settings: GameSettings): GameOptions {
    return {
      startingLevel: settings.startingLevel,
      speedMultiplier: settings.speedMultiplier,
      wordProvider: settings.wordSource === 'vocab' ? this.makeVocabWordProvider() : undefined,
      onSfx: this.gameSfxHandler(),
      getPalette: this.theme.provider(),
    };
  }

  /** 词库词源提供者：缓存词库单词文本并随机返回；词库为空时返回空串（由游戏回退内置词表） */
  private makeVocabWordProvider(): () => string {
    let cache: string[] = [];
    return () => {
      if (cache.length === 0) {
        cache = this.vocabulary.getWords().map((w) => w.text);
      }
      if (cache.length === 0) {
        return '';
      }
      return cache[Math.floor(Math.random() * cache.length)];
    };
  }

  private focusGameInput(): void {
    if (this.isGamePanelActive()) {
      this.gameInput.focus();
    }
  }

  private isTrainPanelActive(): boolean {
    return document.getElementById('panel-train')?.classList.contains('active') ?? false;
  }

  /** 切回训练面板时恢复隐藏输入框可用并聚焦（实际聚焦由 TypingEngine 延迟执行） */
  private focusTrainInput(): void {
    if (this.trainInput) {
      this.trainInput.disabled = false;
    }
    this.typingEngine.focus();
  }

  /**
   * 切离训练面板（或顶栏交互期间）禁用隐藏输入框。
   *
   * TypingEngine 监听 #train-input 的 blur 并自动重新聚焦（保证训练连续捕获输入）；
   * 若游戏面板 #game-input 同时处于失焦自动重聚焦状态，两者会互相抢焦点形成无限
   * focus/blur 循环。disabled 的输入框无法被程序化聚焦，据此阻断争抢，
   * 且不销毁训练引擎状态。
   */
  private suspendTrainInput(): void {
    if (this.trainInput) {
      this.trainInput.disabled = true;
    }
  }

  /** 顶栏用户控件交互结束后交还焦点：训练面板回训练输入框，游戏面板回游戏输入框 */
  private releaseUserControlFocus(): void {
    if (this.isTrainPanelActive()) {
      this.focusTrainInput();
    } else if (this.isGamePanelActive()) {
      this.focusGameInput();
    } else if (this.isExtraPanelActive()) {
      this.focusExtraInput();
    }
  }

  /**
   * 切换用户时重置训练面板：丢弃进行中的练习并刷新预览，
   * 避免上一位用户未完成练习的统计记入新用户；
   * 同时重载新用户的键位练习层级/阶段记忆（按用户独立持久化）。
   */
  private resetTrainPanel(): void {
    this.trainPanel.reloadUserProgress();
  }

  /** 从词库面板发起「今日复习」：切换到训练面板并开始复习练习 */
  private startReview(wordIds: string[]): void {
    this.switchTab('train');
    const started = this.trainPanel.startReview(wordIds);
    if (!started) {
      void this.alertUser('没有可复习的单词。', '今日复习');
    }
  }

  /** 从错误分析发起薄弱键位专项：先恢复隐藏输入框（焦点保护可能已将其禁用）再进练习 */
  private startKeyDrill(keys: string[]): void {
    this.switchTab('train');
    const started = this.trainPanel.startWeakKeyDrill(keys);
    if (!started) {
      void this.alertUser('没有可练习的薄弱键位。', '薄弱键位专项');
    }
  }

  private initKeyboardInput(): void {
    // 指法训练面板的输入转发与按键反馈已由 TrainPanel 经 TypingEngine 接管，
    // 此处仅保留游戏面板输入逻辑。
    window.addEventListener('keydown', (e) => {
      if (!this.isGamePanelActive()) return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        this.game.handleBackspace();
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        // Enter/Space 在游戏运行中提交单词，在未运行时由 initGlobalShortcuts 处理开始。
        // 例外：当前锁定目标的下一个期望字符就是空格（短语/长句的词间空格）时，
        // Space 作为字符输入而非提交，避免玩家养成不吃空格的错误习惯。
        if (this.game.isRunning()) {
          e.preventDefault();
          if (e.key === ' ' && this.game.expectedChar() === ' ') {
            this.game.handleChar(' ');
          } else {
            this.game.submitWord();
          }
        }
      }
    });

    // 使用 input 事件捕获实际输入字符，兼容中文输入法等 IME 场景
    this.gameInput.addEventListener('input', (e) => {
      if (!this.isGamePanelActive()) return;

      const inputEvent = e as InputEvent;
      const data = inputEvent.data;
      if (data) {
        for (const char of data) {
          const ch = normalizeInputChar(char);
          if (ch !== ' ') {
            this.game.handleChar(ch.toLowerCase());
          }
        }
      }

      // 清空输入框，避免累积字符影响下一次输入判断
      this.gameInput.value = '';
    });

    // 防止输入框失去焦点后无法接收输入（设置控件持有焦点或模态对话框打开时不抢回，
    // 避免打断下拉操作或抢走对话框输入框焦点）
    this.gameInput.addEventListener('blur', () => {
      if (this.isGamePanelActive()) {
        window.setTimeout(() => {
          if (this.isGamePanelActive() && !this.gameControlFocused && !this.dialog.isOpen()) {
            this.focusGameInput();
          }
        }, 0);
      }
    });
  }

  private isGamePanelActive(): boolean {
    return document.getElementById('panel-game')?.classList.contains('active') ?? false;
  }

  private onGameUpdate(state: GameBaseState): void {
    this.scoreEl.textContent = String(state.score);
    this.livesEl.textContent = String(state.lives);
    this.levelEl.textContent = String(state.level);
    this.mistakesEl.textContent = String(state.mistakes);
    this.accuracyEl.textContent = this.computeAccuracy(state);
    this.btnPause.innerHTML = state.isPaused ? '继续 <kbd>Ctrl+P</kbd>' : '暂停 <kbd>Ctrl+P</kbd>';
  }

  private computeAccuracy(state: GameBaseState): string {
    // 闯关射击提供精确的正确字符数；单词掉落以得分/10 近似正确字符数
    const correct =
      'correctChars' in state ? (state as { correctChars: number }).correctChars : state.score / 10;
    const total = correct + state.mistakes;
    if (total === 0) return '100%';
    const accuracy = (correct / total) * 100;
    return `${accuracy.toFixed(1)}%`;
  }

  private onGameOver(score: number): void {
    this.storage.updateScore(score);
    this.renderRank();
    void this.alertUser(`游戏结束！得分：${score}`, '游戏结束');
  }

  // -------------------------------------------------------------------------
  // 扩展游戏面板（坦克大战）：实例 / 焦点 / 输入 / 设置 / 统计（PLAN §14.12）
  // -------------------------------------------------------------------------

  private isExtraPanelActive(): boolean {
    return document.getElementById('panel-extra')?.classList.contains('active') ?? false;
  }

  private focusExtraInput(): void {
    if (this.isExtraPanelActive() && this.extraGameModeSelect.value !== 'studio') {
      this.extraInput.focus();
    }
  }

  /** 按扩展设置构造对应模式实例（注入方向键通道与音效/主题回调） */
  private createExtraGame(settings: ExtraGameSettings): TankBattleGame | AsciiArtGame {
    const onGameOver = (score: number) => this.onExtraGameOver(score);
    if (settings.mode === 'ascii' || settings.mode === 'studio') {
      const onUpdate = (state: AsciiState) => this.onExtraGameUpdate(state);
      const custom = this.pendingCustomArt;
      this.pendingCustomArt = null;
      return new AsciiArtGame('extra-game-canvas', onUpdate, onGameOver, {
        startingLevel: settings.startingLevel,
        onSfx: this.gameSfxHandler(),
        getPalette: this.theme.provider(),
        ...(custom ? { artworks: [custom], artworksToWin: 1 } : {}),
      });
    }
    const onUpdate = (state: TankState) => this.onExtraGameUpdate(state);
    return new TankBattleGame('extra-game-canvas', onUpdate, onGameOver, {
      startingLevel: settings.startingLevel,
      controls: this.extraControls,
      onSfx: this.gameSfxHandler(),
      getPalette: this.theme.provider(),
    });
  }

  private initExtraControls(): void {
    this.extraBtnStart.addEventListener('click', () => {
      // 点击即用户手势，解锁音频上下文（绕过浏览器自动播放策略）
      this.sound.unlock();
      this.startExtraGame();
    });
    this.extraBtnPause.addEventListener('click', () => this.extraGame.pause());
    this.extraBtnReset.addEventListener('click', () => {
      this.extraGame.reset();
      this.extraControls.clear();
    });
  }

  /** 开始坦克大战：记录开局时间戳（写回统计），start() 内部已含未运行门控 */
  private startExtraGame(): void {
    if (!this.extraGame.isRunning()) {
      this.extraGameStartedAt = Date.now();
    }
    this.extraGame.start();
    this.focusExtraInput();
  }

  private initExtraSettings(): void {
    const controls = [this.extraGameModeSelect, this.extraStartLevel];
    for (const control of controls) {
      control.addEventListener('change', () => this.handleExtraSettingChange());
      this.protectExtraControlFocus(control);
    }
  }

  /**
   * 扩展面板设置控件焦点保护：展开期间置位 extraControlFocused，既抑制
   * #extra-game-input 重聚焦抢下拉焦点，也让 TankControls 放行方向键供下拉导航；
   * blur 时把焦点交还扩展输入框。
   */
  private protectExtraControlFocus(control: HTMLElement): void {
    control.addEventListener('focus', () => {
      this.extraControlFocused = true;
    });
    control.addEventListener('blur', () => {
      this.extraControlFocused = false;
      if (this.isExtraPanelActive()) {
        this.focusExtraInput();
      }
    });
  }

  /** 设置变更：持久化并重建扩展游戏实例（先停旧循环，避免两实例同绘一 canvas） */
  private handleExtraSettingChange(): void {
    const settings = this.readExtraSettings();
    this.saveExtraSettings(settings);
    this.extraGame.reset();
    this.extraControls.clear();
    this.extraGame = this.createExtraGame(settings);
    this.syncExtraHudLabels(settings.mode);
    this.syncExtraModeVisibility(settings.mode);
    this.extraGame.redraw();
  }

  /** 创作工坊可见性：studio 隐藏游戏区并禁用扩展输入框（防抢焦点），其余模式反之 */
  private syncExtraModeVisibility(mode: ExtraGameSettings['mode']): void {
    const studio = mode === 'studio';
    const panel = document.getElementById('panel-extra');
    const root = document.getElementById('ascii-studio');
    if (root) root.hidden = !studio;
    if (panel) {
      for (const sel of ['.game-info', '.game-controls']) {
        const el = panel.querySelector(sel) as HTMLElement | null;
        if (el) el.hidden = studio;
      }
    }
    const canvas = document.getElementById('extra-game-canvas') as HTMLElement | null;
    if (canvas) canvas.hidden = studio;
    const tip = document.getElementById('extra-game-tip');
    if (tip) tip.hidden = studio;
    const level = document.getElementById('extra-start-level');
    if (level) {
      (level as HTMLElement).hidden = studio;
      const label = level.previousElementSibling as HTMLElement | null;
      if (label && label.tagName === 'LABEL') label.hidden = studio;
    }
    this.extraInput.disabled = studio;
    if (studio) {
      this.extraGame.reset();
      this.studio.refresh();
    }
  }

  /** 试玩/玩他人作品：切到 ascii 模式并以单幅自定义画廊开局 */
  private playCustomArtwork(art: AsciiArtwork): void {
    this.pendingCustomArt = art;
    this.extraGameModeSelect.value = 'ascii';
    this.handleExtraSettingChange();
    this.sound.unlock();
    this.startExtraGame();
  }

  /** Ctrl+Shift+1/2：切换扩展游戏（坦克大战 / 字符艺术画） */
  private setExtraModeByShortcut(mode: ExtraGameSettings['mode']): void {
    this.extraGameModeSelect.value = mode;
    this.handleExtraSettingChange();
    this.flashExtraSettingHint(`游戏：${this.selectedText(this.extraGameModeSelect)}`);
  }

  /** Ctrl+↑/↓：起始关卡 ±1，1–10 循环 */
  private stepExtraStartingLevel(delta: number): void {
    const current = Number(this.extraStartLevel.value) || DEFAULT_EXTRA_GAME_SETTINGS.startingLevel;
    const span = START_LEVEL_MAX - START_LEVEL_MIN + 1;
    const next = ((((current - START_LEVEL_MIN + delta) % span) + span) % span) + START_LEVEL_MIN;
    this.extraStartLevel.value = String(next);
    this.handleExtraSettingChange();
    this.flashExtraSettingHint(`起始关卡：${next}`);
  }

  /**
   * Ctrl+Shift+5：切换音效（全局单一真源，存于游戏设置）。
   * 扩展面板无独立音效下拉，此处同步游戏面板下拉值并闪现扩展面板提示位。
   */
  private toggleSoundOnExtraPanel(): void {
    const select = this.gameSoundSelect;
    if (!select) return;
    select.value = select.value === 'off' ? 'on' : 'off';
    const settings = this.readGameSettings();
    this.saveGameSettings(settings);
    this.sound.setEnabled(settings.sound);
    this.flashExtraSettingHint(`音效：${settings.sound ? '开' : '关'}`);
    if (settings.sound) {
      this.sound.unlock();
      this.sound.play('key');
    }
  }

  /** 在扩展设置行提示位闪现当前值，超时恢复默认文案；焦点交还扩展输入框 */
  private flashExtraSettingHint(text: string): void {
    const hint = this.extraSettingsHint;
    window.clearTimeout(this.extraSettingsHintTimer);
    if (hint) {
      hint.textContent = text;
      hint.classList.add('flash');
      this.extraSettingsHintTimer = window.setTimeout(() => {
        hint.textContent = GAME_SETTINGS_HINT_DEFAULT;
        hint.classList.remove('flash');
      }, GAME_SETTINGS_HINT_TTL);
    }
    this.focusExtraInput();
  }

  private loadExtraSettings(): ExtraGameSettings {
    try {
      const raw = localStorage.getItem(EXTRA_GAME_SETTINGS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ExtraGameSettings>;
        return {
          mode:
            parsed.mode === 'tank' || parsed.mode === 'ascii' || parsed.mode === 'studio'
              ? parsed.mode
              : DEFAULT_EXTRA_GAME_SETTINGS.mode,
          startingLevel: this.clampStartingLevel(parsed.startingLevel),
        };
      }
    } catch {
      // ignore
    }
    return { ...DEFAULT_EXTRA_GAME_SETTINGS };
  }

  private saveExtraSettings(settings: ExtraGameSettings): void {
    localStorage.setItem(EXTRA_GAME_SETTINGS_KEY, JSON.stringify(settings));
  }

  private applyExtraSettingsToControls(settings: ExtraGameSettings): void {
    this.extraGameModeSelect.value = settings.mode;
    this.extraStartLevel.value = String(settings.startingLevel);
    this.syncExtraHudLabels(settings.mode);
  }

  /** 按扩展模式切换 HUD 标签与玩法提示（坦克大战 / 字符艺术画语义不同） */
  private syncExtraHudLabels(mode: ExtraGameSettings['mode']): void {
    const ascii = mode === 'ascii';
    const setLabel = (id: string, text: string): void => {
      const el = document.getElementById(id);
      if (el) el.textContent = text;
    };
    setLabel('extra-lives-label', ascii ? '墨水' : '生命');
    setLabel('extra-fire-label', ascii ? '连击' : '火力');
    setLabel('extra-enemies-label', ascii ? '剩余行' : '剩余敌军');
    setLabel('extra-kills-label', ascii ? '已绘字符' : '击毁');
    setLabel('extra-interceptions-label', ascii ? '完成画作' : '对消');
    const tip = document.getElementById('extra-game-tip');
    if (tip) tip.innerHTML = ascii ? EXTRA_TIP_ASCII : EXTRA_TIP_TANK;
  }

  private readExtraSettings(): ExtraGameSettings {
    return {
      mode:
        this.extraGameModeSelect.value === 'ascii' || this.extraGameModeSelect.value === 'studio'
          ? (this.extraGameModeSelect.value as ExtraGameSettings['mode'])
          : DEFAULT_EXTRA_GAME_SETTINGS.mode,
      startingLevel: this.clampStartingLevel(this.extraStartLevel.value),
    };
  }

  /** 起始关卡合法性校验：非有限数或越界一律回落默认（读写两侧共用，PLAN §14.12） */
  private clampStartingLevel(level: unknown): number {
    const n = typeof level === 'number' ? level : Number(level);
    return Number.isFinite(n) && n >= START_LEVEL_MIN && n <= START_LEVEL_MAX
      ? Math.floor(n)
      : DEFAULT_EXTRA_GAME_SETTINGS.startingLevel;
  }

  private initExtraKeyboardInput(): void {
    // 方向键移动由 TankControls（window 级、面板门控）接管；此处只处理字符类按键。
    window.addEventListener('keydown', (e) => {
      if (!this.isExtraPanelActive()) return;
      // 创作工坊：键盘交给 textarea/控件，不做游戏字符分发
      if (this.extraGameModeSelect.value === 'studio') return;

      if (e.key === 'Backspace') {
        e.preventDefault();
        this.extraGame.handleBackspace();
        return;
      }

      if (e.key === 'Enter' || e.key === ' ') {
        // 运行中：Enter/Space 提交当前锁定词（若期望字符就是空格则作为字符输入，
        // 兼容 phrase 分档含空格的词）；未运行时由 initGlobalShortcuts 处理开始。
        if (this.extraGame.isRunning()) {
          e.preventDefault();
          if (e.key === ' ' && this.extraGame.expectedChar() === ' ') {
            this.extraGame.handleChar(' ');
          } else {
            this.extraGame.submitWord();
          }
        }
      }
    });

    // input 事件捕获实际字符，兼容中文输入法等 IME 场景
    this.extraInput.addEventListener('input', (e) => {
      if (!this.isExtraPanelActive()) return;
      const inputEvent = e as InputEvent;
      const data = inputEvent.data;
      if (data) {
        for (const char of data) {
          const ch = normalizeInputChar(char);
          if (ch !== ' ') {
            this.extraGame.handleChar(ch.toLowerCase());
          }
        }
      }
      this.extraInput.value = '';
    });

    // 失焦自动重聚焦（设置控件持有焦点或模态对话框打开时不抢回）
    this.extraInput.addEventListener('blur', () => {
      if (this.isExtraPanelActive()) {
        window.setTimeout(() => {
          if (this.isExtraPanelActive() && !this.extraControlFocused && !this.dialog.isOpen()) {
            this.focusExtraInput();
          }
        }, 0);
      }
    });
  }

  private onExtraGameUpdate(state: TankState | AsciiState): void {
    this.lastExtraState = state;
    this.extraScoreEl.textContent = String(state.score);
    this.extraLevelEl.textContent = String(state.level);
    this.extraAccuracyEl.textContent = this.computeAccuracy(state);
    if ('ink' in state) {
      this.extraLivesEl.textContent = `${state.ink}%`;
      this.extraFireEl.textContent = `x${state.combo}`;
      this.extraEnemiesEl.textContent = String(state.totalLines - state.linesDone);
      this.extraKillsEl.textContent = String(state.litChars);
      this.extraInterceptionsEl.textContent = String(state.levelsCleared);
    } else {
      this.extraLivesEl.textContent = String(state.playerLives);
      this.extraFireEl.textContent = `Lv${state.player.fireLevel}`;
      this.extraEnemiesEl.textContent = String(state.enemies.length + state.spawnQueue.length);
      this.extraKillsEl.textContent = String(state.kills);
      this.extraInterceptionsEl.textContent = String(state.interceptions);
    }
    this.extraBtnPause.innerHTML = state.isPaused
      ? '继续 <kbd>Ctrl+P</kbd>'
      : '暂停 <kbd>Ctrl+P</kbd>';
  }

  /** 准确率数值（写回 GameSession.accuracy）；与 computeAccuracy 同口径但不带 % 与格式化 */
  private accuracyPercent(state: GameBaseState): number {
    const correct =
      'correctChars' in state ? (state as { correctChars: number }).correctChars : state.score / 10;
    const total = correct + state.mistakes;
    if (total === 0) return 100;
    return Math.round((correct / total) * 1000) / 10;
  }

  private onExtraGameOver(score: number): void {
    const state = this.lastExtraState;
    const isAscii = state !== null && 'ink' in state;
    this.storage.updateScore(score);
    // 沿用 recordSession 写回扩展游戏统计（模式标识 'tank' / 'ascii'）
    this.storage.recordSession({
      type: 'game',
      mode: isAscii ? 'ascii' : 'tank',
      startedAt: this.extraGameStartedAt || Date.now(),
      duration: this.extraGameStartedAt ? Math.max(0, Date.now() - this.extraGameStartedAt) : 0,
      score,
      accuracy: state ? this.accuracyPercent(state) : 100,
    });
    this.renderRank();
    let title = '游戏结束';
    if (state?.victory) title = isAscii ? '画廊落成！' : '通关胜利！';
    else if (isAscii && state !== null && state.ink <= 0) title = '墨尽画毁';
    else if (!isAscii && state !== null && 'baseDestroyed' in state && state.baseDestroyed)
      title = '基地沦陷';
    const name = isAscii ? '字符艺术画' : '坦克大战';
    void this.alertUser(`${name}结束！得分：${score}`, title);
    this.extraGameStartedAt = 0;
  }

  private renderUserSelect(): void {
    const current = this.storage.getCurrentUser();
    this.userSelect.innerHTML = '';
    for (const user of this.storage.getUsers()) {
      const option = document.createElement('option');
      option.value = user.id;
      option.textContent = `${user.name} (最高:${user.highScore})`;
      this.userSelect.appendChild(option);
    }
    if (current) {
      this.userSelect.value = current.id;
    }
  }

  private renderRank(): void {
    const users = [...this.storage.getUsers()].sort((a, b) => b.highScore - a.highScore);
    this.rankBody.innerHTML = '';
    for (const user of users) {
      const tr = document.createElement('tr');
      tr.innerHTML = `
        <td>${user.name}</td>
        <td>${user.highScore}</td>
        <td>${user.totalGames}</td>
      `;
      this.rankBody.appendChild(tr);
    }
  }

  // -------------------------------------------------------------------------
  // 全局快捷键系统
  // -------------------------------------------------------------------------

  private initGlobalShortcuts(): void {
    // 使用捕获阶段确保全局快捷键优先于 TypingEngine 的冒泡阶段监听器。
    // 处理按键后调用 stopPropagation 阻止事件继续传播。
    window.addEventListener(
      'keydown',
      (e) => {
        // 模态对话框打开时由其自行处理键盘（Enter 确认 / Esc 取消），此处全部放行
        if (this.dialog.isOpen()) {
          return;
        }

        // F1: 切换帮助弹窗（最高优先级）
        if (e.key === 'F1') {
          e.preventDefault();
          e.stopPropagation();
          this.toggleHelp();
          return;
        }

        // Escape: 关闭帮助弹窗 > 游戏面板重置
        if (e.key === 'Escape') {
          if (this.isHelpOpen()) {
            e.preventDefault();
            e.stopPropagation();
            this.toggleHelp();
            return;
          }
          if (this.isGamePanelActive()) {
            e.preventDefault();
            e.stopPropagation();
            this.game.reset();
            this.focusGameInput();
            return;
          }
          if (this.isExtraPanelActive()) {
            e.preventDefault();
            e.stopPropagation();
            this.extraGame.reset();
            this.extraControls.clear();
            this.focusExtraInput();
            return;
          }
          // 训练面板的 Escape 由 TypingEngine -> TrainPanel 处理，不拦截
          return;
        }

        // 以下快捷键在帮助弹窗打开时不响应
        if (this.isHelpOpen()) {
          // 帮助弹窗打开时拦截所有带修饰键的组合，避免干扰
          if (e.ctrlKey || e.altKey) {
            e.stopPropagation();
          }
          return;
        }

        // 不拦截 textarea / select 内的组合键（除 Ctrl+数字面板切换外）
        const target = e.target as HTMLElement | null;
        const targetTag = target?.tagName?.toLowerCase();
        const isEditableTarget =
          targetTag === 'textarea' || targetTag === 'select' || target?.isContentEditable;

        // Ctrl+1/2/3/4: 切换顶级面板（即使焦点在 select/textarea 也生效）
        if (e.ctrlKey && !e.altKey && !e.shiftKey) {
          const panelMap: Record<string, string> = {
            '1': 'train',
            '2': 'game',
            '3': 'vocab',
            '4': 'rank',
            '5': 'extra',
          };
          const panel = panelMap[e.key];
          if (panel) {
            e.preventDefault();
            e.stopPropagation();
            this.switchTab(panel);
            return;
          }
        }

        // Ctrl+P: 游戏 / 扩展面板暂停/继续
        if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'p') {
          if (this.isGamePanelActive()) {
            e.preventDefault();
            e.stopPropagation();
            this.game.pause();
            this.focusGameInput();
            return;
          }
          if (this.isExtraPanelActive()) {
            e.preventDefault();
            e.stopPropagation();
            this.extraGame.pause();
            this.focusExtraInput();
            return;
          }
        }

        // Ctrl+Shift+U: 循环切换用户
        if (e.ctrlKey && e.shiftKey && !e.altKey && e.key.toLowerCase() === 'u') {
          e.preventDefault();
          e.stopPropagation();
          this.cycleUser();
          return;
        }

        // Ctrl+Shift+6: 循环切换主题（全局，不受面板与焦点位置限制）
        if (e.ctrlKey && e.shiftKey && !e.altKey && e.code === THEME_CODE) {
          e.preventDefault();
          e.stopPropagation();
          this.cycleThemeByShortcut();
          return;
        }

        // 游戏面板设置快捷键（仅游戏面板激活时生效；焦点在 select/textarea 也生效）
        if (e.ctrlKey && !e.altKey && this.isGamePanelActive()) {
          if (e.shiftKey) {
            const mode = GAME_MODE_CODES[e.code];
            if (mode) {
              e.preventDefault();
              e.stopPropagation();
              this.setGameModeByShortcut(mode);
              return;
            }
            if (e.code === WORD_SOURCE_CODE) {
              e.preventDefault();
              e.stopPropagation();
              this.toggleWordSourceByShortcut();
              return;
            }
            if (e.code === SOUND_CODE) {
              e.preventDefault();
              e.stopPropagation();
              this.toggleSoundByShortcut();
              return;
            }
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            this.stepStartingLevel(e.key === 'ArrowUp' ? 1 : -1);
            return;
          } else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault();
            e.stopPropagation();
            this.stepSpeedMultiplier(e.key === 'ArrowRight' ? 1 : -1);
            return;
          }
        }

        // 扩展面板设置快捷键（仅扩展面板激活时生效；焦点在 select/textarea 也生效）
        if (e.ctrlKey && !e.altKey && this.isExtraPanelActive()) {
          if (e.shiftKey) {
            const mode = EXTRA_GAME_MODE_CODES[e.code];
            if (mode) {
              e.preventDefault();
              e.stopPropagation();
              this.setExtraModeByShortcut(mode);
              return;
            }
            if (e.code === SOUND_CODE) {
              e.preventDefault();
              e.stopPropagation();
              this.toggleSoundOnExtraPanel();
              return;
            }
          } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            e.stopPropagation();
            this.stepExtraStartingLevel(e.key === 'ArrowUp' ? 1 : -1);
            return;
          }
        }

        // Ctrl+↑/↓: 训练面板层级切换
        if (
          e.ctrlKey &&
          !e.altKey &&
          !e.shiftKey &&
          (e.key === 'ArrowUp' || e.key === 'ArrowDown')
        ) {
          if (this.isTrainPanelActive()) {
            e.preventDefault();
            e.stopPropagation();
            this.trainPanel.cycleLevel(e.key === 'ArrowUp' ? -1 : 1);
            return;
          }
        }

        // Enter: 游戏 / 扩展面板未运行时开始游戏
        if (e.key === 'Enter' && !e.ctrlKey && !e.altKey && !isEditableTarget) {
          if (this.isGamePanelActive() && !this.game.isRunning()) {
            e.preventDefault();
            e.stopPropagation();
            this.sound.unlock();
            this.game.start();
            this.focusGameInput();
            return;
          }
          if (
            this.isExtraPanelActive() &&
            this.extraGameModeSelect.value !== 'studio' &&
            !this.extraGame.isRunning()
          ) {
            e.preventDefault();
            e.stopPropagation();
            this.sound.unlock();
            this.startExtraGame();
            return;
          }
        }
      },
      true
    ); // capture phase
  }

  private isHelpOpen(): boolean {
    if (!this.helpModal) return false;
    return this.helpModal.style.display === 'flex';
  }

  private toggleHelp(): void {
    if (!this.helpModal) return;
    if (this.isHelpOpen()) {
      this.helpModal.style.display = 'none';
      // 关闭后恢复焦点
      if (this.isTrainPanelActive()) {
        this.focusTrainInput();
      } else if (this.isGamePanelActive()) {
        this.focusGameInput();
      } else if (this.isExtraPanelActive()) {
        this.focusExtraInput();
      }
    } else {
      this.suspendTrainInput();
      this.helpModal.style.display = 'flex';
    }
  }

  private cycleUser(): void {
    const users = this.storage.getUsers();
    if (users.length <= 1) return;
    const current = this.storage.getCurrentUser();
    const currentIdx = current ? users.findIndex((u) => u.id === current.id) : -1;
    const nextIdx = (currentIdx + 1) % users.length;
    const nextUser = users[nextIdx];
    this.storage.setCurrentUser(nextUser.id);
    this.userSelect.value = nextUser.id;
    this.renderRank();
    this.vocabPanel.refresh();
    this.resetTrainPanel();
  }
}

new App();
