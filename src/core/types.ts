export interface User {
  id: string;
  name: string;
  highScore: number;
  totalGames: number;
}

export interface Word {
  text: string;
  x: number;
  y: number;
  speed: number;
  typedIndex: number;
}

/** 所有指法游戏共享的基础状态（游戏引擎基类维护） */
export interface GameBaseState {
  score: number;
  lives: number;
  level: number;
  isRunning: boolean;
  isPaused: boolean;
  countdown: number;
  mistakes: number;
  /** 最近一次错误输入（字符 + 时间戳），用于短时红色闪烁/shake 反馈；超时后不再渲染 */
  lastError?: { char: string; at: number };
}

export interface GameState extends GameBaseState {
  words: Word[];
  currentInput: string;
  lockedWordIndex: number | null;
  /** 本关已销毁单词数（达成通关目标即升关） */
  wordsClearedThisLevel?: number;
  /** 累计已通关关数 */
  levelsCleared?: number;
  /** 是否已通关成功（胜利） */
  victory?: boolean;
  /** 最近一次升关时间戳，用于短时「通关」横幅 */
  levelClearFlashAt?: number;
}

/** 闯关射击目标内容类型：单字母→字母组合→简单单词→复杂单词→短语→BOSS */
export type ShooterKind = 'letter' | 'combo' | 'simple' | 'complex' | 'phrase' | 'boss';

/** 闯关射击的下落目标 */
export interface ShooterTarget {
  id: number;
  text: string;
  kind: ShooterKind;
  typedIndex: number;
  x: number;
  y: number;
  speed: number;
  /** 剩余生命：BOSS 需多轮输入 */
  hp: number;
}

/** 闯关射击游戏状态 */
export interface ShooterState extends GameBaseState {
  targets: ShooterTarget[];
  lockedTargetIndex: number | null;
  currentInput: string;
  /** 当前连击数（连续击毁未失误） */
  combo: number;
  maxCombo: number;
  /** 累计正确字符数，用于结算准确率 */
  correctChars: number;
  targetsClearedThisLevel: number;
  levelsCleared: number;
  victory?: boolean;
  levelClearFlashAt?: number;
  /** 击毁特效（扩散环），短时渲染后自动清理 */
  effects: { x: number; y: number; at: number }[];
}

/** 僵尸类型：普通 / 快速 / 坦克 / BOSS */
export type ZombieKind = 'normal' | 'fast' | 'tank' | 'boss';

/** 僵尸大战中的僵尸实体 */
export interface Zombie {
  id: number;
  text: string;
  kind: ZombieKind;
  typedIndex: number;
  x: number;
  y: number;
  speed: number;
  hp: number;
  maxHp: number;
  /** 已被炮弹命中的字符数（仅表现层，驱动头部血条逐字符掉血） */
  shownChars: number;
  /** 命中白闪截止时间戳 */
  flashUntil?: number;
  /** 命中顿挫（暂停移动）截止时间戳 */
  staggerUntil?: number;
}

/** 植物炮台发射的炮弹（miss 为打错字符的哑弹） */
export interface Projectile {
  id: number;
  x: number;
  y: number;
  /** 目标僵尸 id；-1 表示无目标（注定落空） */
  targetId: number;
  at: number;
  miss?: boolean;
  /** 哑弹携带的错字符，用于 ✗ 飘字 */
  char?: string;
  /** 跳弹后的物理速度（px/ms） */
  vx?: number;
  vy?: number;
}

/** 僵尸大战游戏状态 */
export interface ZombieState extends GameBaseState {
  zombies: Zombie[];
  lockedZombieIndex: number | null;
  currentInput: string;
  /** 本波待生成的僵尸队列（类型序列） */
  waveQueue: ZombieKind[];
  /** 累计击杀数 */
  kills: number;
  /** 累计拾取道具数 */
  items: number;
  /** 已清波数 */
  wavesCleared: number;
  /** 冻结（道具）截止时间戳 */
  freezeUntil?: number;
  victory?: boolean;
  levelClearFlashAt?: number;
  /** 植物炮台炮弹 */
  projectiles: Projectile[];
  /** 击杀/道具浮动提示 */
  effects: { x: number; y: number; at: number; text: string }[];
}

export type Finger = 'pinky' | 'ring' | 'middle' | 'index' | 'thumb' | 'unknown';

// ── 坦克大战（extra 面板首个扩展游戏，规格见 PLAN.md §14）────────────────

/** 坦克朝向：炮口朝向 = 移动朝向（原版口径，见 PLAN §14.5） */
export type TankDirection = 'up' | 'down' | 'left' | 'right';

/** 网格坐标：13×13 战场，row 0 在上、col 0 在左（见 PLAN §14.2） */
export interface GridPos {
  row: number;
  col: number;
}

/**
 * 坦克大战地形瓦片（PLAN §14.2）。
 * - `empty` 空地：坦克可通行、炮弹可飞越
 * - `brick` 砖墙：阻挡坦克与炮弹，可被任意火力破坏（运行时按四分之一格记录破坏状态）
 * - `steel` 钢墙：阻挡坦克与炮弹，仅火力 ≥4 级可破
 * - `water` 水面：阻挡坦克，但炮弹可飞越
 * - `base` 大本营（老鹰）：被敌方炮弹击中即 GAME OVER；对玩家炮弹免疫
 * - `baseWall` 基地围墙砖块：语义同 `brick`，但对玩家炮弹免疫（防打字空射误拆自家基地）
 */
export type TankTile = 'empty' | 'brick' | 'steel' | 'water' | 'base' | 'baseWall';

/** 坦克大战手写关卡地图（PLAN §14.2 / §14.4，数据与校验器同属 tank-maps.ts） */
export interface TankMap {
  id: string;
  name: string;
  /** 13×13 瓦片矩阵，`tiles[row][col]` */
  tiles: TankTile[][];
  /** 玩家出生点（须为空地） */
  playerSpawn: GridPos;
  /** 敌方 3 个出生点（顶部，须为空地） */
  enemySpawns: [GridPos, GridPos, GridPos];
}

/** 玩家坦克（PLAN §14.5）：位置用半格单位（0–24），坦克占 2×2 半格 = 1 个完整单元格 */
export interface PlayerTank {
  /** 左上角行坐标（半格单位，0–24） */
  halfRow: number;
  /** 左上角列坐标（半格单位，0–24） */
  halfCol: number;
  /** 朝向 = 炮口朝向（转向即瞄准） */
  direction: TankDirection;
  /** 火力等级 1–5（Star 驱动，重生降回 1） */
  fireLevel: number;
  /** 无敌截止时间戳（出生后短暂保护 + Helmet 道具） */
  invincibleUntil?: number;
}

/** 坦克大战游戏状态（PLAN §14.13） */
export interface TankState extends GameBaseState {
  /** 当前地图 id */
  mapId: string;
  /** 玩家坦克 */
  player: PlayerTank;
  /** 玩家剩余命数（3 条，被击中 -1，归零即 GAME OVER） */
  playerLives: number;
  /** 累计击毁数 */
  kills: number;
  /** 累计对消数（炮弹对撞抵消） */
  interceptions: number;
  /** 正确输入字符数（统计准确率） */
  correctChars: number;
  /** 累计通关数（10 关胜利） */
  levelsCleared: number;
  /** 是否胜利 */
  victory?: boolean;
  /** 基地是否被毁 */
  baseDestroyed?: boolean;
  /** 当前在场的敌方坦克 */
  enemies: EnemyTank[];
  /** 本关待出场队列（敌坦克类型序列） */
  spawnQueue: TankKind[];
  /** 在场炮弹 / 导弹 */
  shells: TankShell[];
  /** 场景道具 */
  items: TankItemEntity[];
  /** 浮动提示（击毁 / 对消 / 拾取） */
  effects: { x: number; y: number; at: number; text: string }[];
}

/** 敌方坦克类型（PLAN §14.7） */
export type TankKind = 'basic' | 'fast' | 'power' | 'armor';

/** 敌方坦克实体 */
export interface EnemyTank {
  id: number;
  kind: TankKind;
  /** 左上角行坐标（半格单位） */
  halfRow: number;
  /** 左上角列坐标（半格单位） */
  halfCol: number;
  direction: TankDirection;
  /** 携带单词（逐敌可恢复进度，切换炮口不重置） */
  word: string;
  /** 已累积字符数（伤害 = typedCount，抽象伤害模型） */
  typedCount: number;
  /** 已「释放」到血条的字符数（中途直接命中时追平 typedCount，驱动血条视觉下落） */
  shownChars: number;
  /** 血量段数（basic/fast/power=1，armor=3） */
  segments: number;
  /** 剩余段数 */
  segmentsRemaining: number;
  /** 移动速度（半格/秒） */
  speed: number;
  /** 炮弹速度（半格/秒，Power 型更快） */
  shellSpeed: number;
  /** 是否携带道具（击毁后掉落） */
  hasItem: boolean;
  /** 上次开火时间戳 */
  lastFireAt: number;
  /** 上次随机转向时间戳 */
  lastTurnAt: number;
  /** 受击闪烁截止时间 */
  flashUntil?: number;
}

/** 炮弹 / 导弹弹种 */
export type ShellKind = 'shell' | 'missile';

/** 弹丸实体（PLAN §14.5 / §14.8 / §14.16） */
export interface TankShell {
  id: number;
  kind: ShellKind;
  /** 发射者：玩家 or 敌方 */
  owner: 'player' | 'enemy';
  /** 当前位置（半格单位，允许浮点） */
  halfRow: number;
  halfCol: number;
  /** 当前飞行方向 */
  direction: TankDirection;
  /** 飞行速度（半格/秒） */
  speed: number;
  /** 发射时间戳（TTL 用） */
  createdAt: number;
  /** 导弹目标敌坦克 id（仅 player missile） */
  targetId?: number;
  /** 导弹 BFS 路径节点（半格坐标序列） */
  waypoints?: { halfRow: number; halfCol: number }[];
  /** 当前正在前往的 waypoint 索引 */
  waypointIndex?: number;
  /** 是否为终结导弹（扩大预算 M′，无视其他坦克遮挡与对消） */
  isFinisher?: boolean;
  /** 哑弹（打错字符，零伤害） */
  miss?: boolean;
  /** 哑弹携带的错字符（✗ 飘字用） */
  char?: string;
  /** 发射时玩家火力等级（决定破砖/破钢能力） */
  fireLevel?: number;
}

/** 道具类型（PLAN §14.9） */
export type TankItemKind = 'star' | 'helmet' | 'shovel' | 'tank';

/** 场景中的道具实体 */
export interface TankItemEntity {
  id: number;
  kind: TankItemKind;
  halfRow: number;
  halfCol: number;
  /** 闪烁动画用创建时间戳 */
  createdAt: number;
  /** 生存截止时间戳（超时消失） */
  expiresAt: number;
}

// ── 字符艺术画（extra 面板第二模式，规格见 PLAN.md §15）────────────────

/** 字符艺术画画作（数据与校验器同属 ascii-art.ts，PLAN §15.5） */
export interface AsciiArtwork {
  id: string;
  name: string;
  /** 等宽字符画行矩阵（行宽已对齐；仅小写字母/数字/空格/标准符号） */
  lines: string[];
  /** 难度序号 1–10（画廊顺序即难度递进） */
  difficulty: number;
  /** 创作工坊格子像素宽（可选；游玩时据此自适应缩放，缺省用内置 12px） */
  cellSize?: number;
  /** 创作者展示名（发布作品才有） */
  author?: string;
  /** 创作者用户 id（发布作品才有，用于删除权限判定） */
  authorId?: string;
  /** 发布时间戳（发布作品才有） */
  publishedAt?: number;
}

/** 创作工坊草稿（按用户隔离存储，PLAN §16） */
export interface AsciiDraft {
  id: string;
  name: string;
  /** 等宽行矩阵（已按配置行/列裁剪对齐） */
  lines: string[];
  /** 格子像素宽 */
  cellSize: number;
  updatedAt: number;
}

/** 共享画廊条目（本机所有用户可见；发布时必填作者元数据） */
export interface AsciiGalleryEntry extends AsciiArtwork {
  author: string;
  authorId: string;
  publishedAt: number;
}

/** 字符艺术画游戏状态（PLAN §15.3） */
export interface AsciiState extends GameBaseState {
  /** 当前画作 id */
  artworkId: string;
  /** 当前画作名（HUD 标题栏） */
  artworkName: string;
  /** 当前行下标（0 起） */
  lineIndex: number;
  /** 当前行内已输入字符数 */
  charIndex: number;
  /** 本幅已完成行数 */
  linesDone: number;
  /** 本幅总行数 */
  totalLines: number;
  /** 本幅已点亮字符数 */
  litChars: number;
  /** 累计正确字符数（跨画作，精确准确率口径） */
  correctChars: number;
  /** 当前连击（连续正确字符数） */
  combo: number;
  maxCombo: number;
  /** 墨水 0–100（归零即失败；lives 字段同步承载） */
  ink: number;
  /** 累计完成画作数（10 幅胜利） */
  levelsCleared: number;
  /** 是否胜利 */
  victory?: boolean;
  /** 装裱间奏截止时间戳（存在期间不接受输入，update 到点自动加载下一幅） */
  artRevealUntil?: number;
  /** 最近一次行完成时间戳（行扫光反馈） */
  lineFlashAt?: number;
  /** 浮动提示（里程碑 / 行完成 / 装裱） */
  effects: { x: number; y: number; at: number; text: string }[];
}

// 词库与记忆曲线相关类型
export type Difficulty = 1 | 2 | 3 | 4 | 5;
export type MasteryLevel = 'new' | 'learning' | 'reviewing' | 'mastered';

export interface WordEntry {
  id: string;
  text: string;
  difficulty: Difficulty;
  category: string;
  tags?: string[];
  meaning?: string;
  phonetic?: string;
  example?: string;
  pinyin?: string;
}

export interface VocabularyCategory {
  id: string;
  name: string;
  language: string;
  description?: string;
  /**
   * 父分类 id，用于构建「版本 → 册 → 课」层级树。
   * 顶层分类留空；当前仅预留结构，暂不填充课本层级数据。
   */
  parent?: string;
  /**
   * 课本层级元信息（版本/年级册次/课次），为未来「版本→册→课」级联选择预留。
   * 当前不填充数据，避免日后调整数据模型。
   */
  meta?: { version?: string; grade?: string; lesson?: string };
}

export interface ReviewState {
  wordId: string;
  /** 当前间隔，单位：天 */
  interval: number;
  /** 连续正确次数 */
  repetition: number;
  /** SM-2 易度因子 */
  easeFactor: number;
  /** 下次复习时间戳（ms） */
  dueDate: number;
  /** 上次复习时间戳（ms） */
  lastReviewed: number;
}

// 统一输入事件
export type TypingEvent =
  { type: 'char'; char: string } | { type: 'backspace' } | { type: 'submit' } | { type: 'escape' };

// 用户进度统计
export interface KeyStats {
  correct: number;
  wrong: number;
}

export interface WordStats {
  encounters: number;
  correct: number;
  wrong: number;
  lastReview: number;
  nextReview: number;
  mastery: MasteryLevel;
}

export interface TrainingSession {
  type: 'training';
  mode: 'free' | 'key' | 'article';
  startedAt: number;
  duration: number;
  wpm: number;
  cpm: number;
  accuracy: number;
  mistakeKeys: Record<string, number>;
}

export interface GameSession {
  type: 'game';
  mode: 'falling' | 'shooter' | 'zombie' | 'tank' | 'ascii';
  startedAt: number;
  duration: number;
  score: number;
  accuracy: number;
  maxCombo?: number;
}

export interface UserProgressData extends User {
  keyStats: Record<string, KeyStats>;
  wordStats: Record<string, WordStats>;
  sessions: (TrainingSession | GameSession)[];
  /** 键位练习进度偏好（可选，兼容旧数据）：按层级记忆练习阶段 */
  keyDrill?: KeyDrillProgress;
}

/** 键位练习进度偏好：层级与阶段按用户持久化，切层级/刷新/切用户不丢失 */
export interface KeyDrillProgress {
  /** 最近一次常规练习层级 id（不含薄弱键位专项临时层级） */
  levelId?: string;
  /** 各层级 id → 阶段下标（0 起；缺失视为从阶段 1 起步） */
  phases?: Record<string, number>;
}

/** 练习层级定义 */
export interface TrainingLevel {
  id: string;
  name: string;
  keys: string[]; // 该层级涉及的键位（小写字母或符号字符）
  description: string;
}

/** 错误分析热力图的键帽信息（与训练面板缩略键盘布局结构一致，由面板注入） */
export interface HeatmapKeyInfo {
  label: string;
  code: string;
  finger: Finger;
  hand: 'left' | 'right';
  width?: number;
}

/** 练习模式 */
export type PracticeMode = 'key-drill' | 'word' | 'article';

/**
 * 键位练习阶段（由浅入深递进）。
 *
 * - `single-repeat`：单键重复，先建立键位与手指的对应关系
 * - `pair-combo`：相邻双键组合，练习手指之间的切换
 * - `random-mix`：随机混合，综合巩固
 */
export type DrillPhase = 'single-repeat' | 'pair-combo' | 'random-mix';

/** 逐字符比对结果 */
export interface CharResult {
  expected: string;
  actual: string | null; // null = 尚未输入
  correct: boolean | null; // null = 尚未输入
  timestamp?: number;
}

/** 练习进度事件 */
export interface TrainProgress {
  total: number;
  completed: number;
  correct: number;
  wpm: number;
  cpm: number;
  errors: CharResult[];
}
