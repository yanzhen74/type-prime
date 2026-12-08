# 打字基本法（Type Prime）项目进度与需求记录

## 1. 项目概述

打字基本法（Type Prime，仓库标识 `type-prime`）是一个基于 TypeScript + HTML5 Canvas 的浏览器端指法训练项目。核心目标是通过标准指法输入完成键位训练、单词/文章练习、记忆曲线复习以及两款指法游戏（闯关射击、僵尸大战）。

- 技术栈：TypeScript 5.4、`tsc` 编译、ESNext 模块、原生 HTML/CSS/Canvas 2D、Vitest + jsdom、ESLint + Prettier。
- 完整实施计划见 [`PLAN.md`](./PLAN.md)。
- 本文档记录当前进展、用户需求细节与下一步计划，确保后续工作可无缝衔接。

---

## 2. 第一阶段开发进展（已完成）

第一阶段目标：搭建统一输入与数据底座，实现 `TypingEngine`、`VocabularyBank`、`ReviewScheduler` 与 `UserProgress`。

### 2.1 已完成的模块与文件

| 模块         | 文件                                      | 说明                                                                                                                                                          |
| ------------ | ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 类型定义     | `src/core/types.ts`                       | 新增 `WordEntry`、`VocabularyCategory`、`ReviewState`、`TypingEvent`、`KeyStats`、`WordStats`、`TrainingSession`、`GameSession`、`UserProgressData` 等类型。  |
| 统一输入引擎 | `src/core/input.ts`                       | `TypingEngine` 统一监听 `input`/`keydown`，分发 `char`/`backspace`/`submit`/`escape` 事件；覆盖字母、数字、符号、空格等完整打字机键位，并兼容中文输入法 IME。 |
| 词库管理     | `src/vocab/vocabulary.ts`                 | `VocabularyBank` 支持分类、难度查询、CRUD、导入导出、JSON 持久化。                                                                                            |
| 默认词库     | `src/vocab/assets/vocab/default-words.ts` | 内置 `daily`（日常英语）与 `programming`（编程术语）两组默认词库。                                                                                            |
| 复习调度     | `src/vocab/review.ts`                     | `ReviewScheduler` 基于 SM-2 间隔重复算法，提供 `recordResult`、`getDueReviews`、导入导出。                                                                    |
| 用户进度     | `src/core/storage.ts`                     | 由 `UserStorage` 升级为 `UserProgress`，兼容旧数据，新增 `keyStats`、`wordStats`、`sessions` 及记录方法。                                                     |
| 入口协调     | `src/main.ts`                             | 已同步改用 `UserProgress`，现有“单词掉落”游戏与基础指法训练保持可用。                                                                                         |

### 2.2 测试与构建

- 新增/扩展单元测试：
  - `src/core/input.test.ts`（7 个测试）
  - `src/vocab/vocabulary.test.ts`（9 个测试）
  - `src/vocab/review.test.ts`（5 个测试）
  - `src/core/storage.test.ts`（原有 4 个 + 新增 3 个）
- 验证结果：
  - `npm run lint`：通过
  - `npm run test`：28 个测试全部通过
  - `npm run build`：通过

### 2.3 提交记录

- Commit：`6216401` — `feat(phase-1): add TypingEngine, VocabularyBank, ReviewScheduler and UserProgress`

---

## 3. 用户需求详细记录

用户需求由口头描述整理而来，整体分为三大块：指法训练、单词/文章输入与词库记忆、指法游戏（闯关射击 + 僵尸大战）。以下按块记录。

### 3.1 指法训练模块

指法训练是用户最关心的基础部分，明确需求包括：

1. **分层训练**
   - 支持从单键、单字母、字母组合、单词到短语的逐级训练。
   - 可按照难度（初级 / 中级 / 高级）或键位区域（左手 / 右手 / 基准键位）组织练习内容。
   - 系统可针对用户薄弱环节自动推荐练习键位或单词。

2. **键盘布局显示**
   - 屏幕上显示标准键盘布局（QWERTY）。
   - 用户按键时实时高亮对应键位，并提示应使用的左右手与手指。
   - 练习过程中提示“下一个应输入键”，帮助用户提前准备指法。
   - 键盘输入范围须统一覆盖标准全尺寸键盘的字母、数字、符号与功能键。

3. **标准文本与用户输入对比**
   - 预设或导入的标准文本（单词、文章）作为参考。
   - 用户输入内容与标准文本逐字符对比。
   - 已正确输入部分与待输入部分使用不同颜色/样式区分显示。
   - 实时统计 WPM（每分钟单词数）、CPM（每分钟字符数）、准确率、用时。

4. **错误标记与纠正**
   - 输入错误时立即给出视觉提示（如红色闪烁、错误计数 +1）。
   - 记录每个键位、每个单词的错误次数，生成错误热力图或易错词列表。
   - 对错误键位/单词进行重复提示与强化练习。
   - 支持 Backspace 回退当前输入进度。

### 3.2 单词/文章输入与词库记忆模块

- 练习内容来自词库，词库分类包括：中小学课文词库、大学四六级词库、编程术语、日常英语、自定义词库等。
- 单词的记忆通过“用指法输入单词”完成，系统记录每次输入结果。
- 基于记忆曲线（遗忘曲线 / SM-2）管理复习计划，每日生成“今日复习”队列。
- 支持词库导入导出、分类管理、掌握度可视化。

### 3.3 指法游戏模块

闯关射击与僵尸大战同属指法游戏类，不是两个并列阶段。

#### 闯关射击

- 不是单纯的“单字母射击游戏”，而是从单字母起步，逐步过渡到双字母、简单单词、复杂单词、短语的逐级闯关射击玩法。
- 目标携带待输入内容，用户输入正确即发射子弹击毁目标。
- 包含连击、关卡推进、BOSS 战、得分结算等机制。
- 文件/类名：`TypingShooterGame` / `src/games/typing-shooter-game.ts`。

#### 僵尸大战

- 僵尸身上挂字母或单词，玩家通过指法输入正确内容消灭僵尸。
- 僵尸向玩家/基地移动，到达后扣除血量或“感染”玩家。
- 包含波次系统、多种僵尸类型（普通、快速、坦克、BOSS）、道具、基地血量与游戏结束判定。
- 文件/类名：`ZombieTypingGame` / `src/games/zombie-typing-game.ts`。

### 3.5 通用要求

- 新功能在现有架构基础上增量扩展，不推翻重来。
- 保持现有“单词掉落”游戏与基础指法训练可用。
- 所有新增代码通过 ESLint、Prettier、Vitest 与 GitHub Actions CI。
- 细部需求（如具体 UI 样式、音效、动画细节）后续再逐条沟通。

---

## 4. 块一：指法训练与输入练习（已完成）

块一已交付并通过本地验证（`npm run lint && npm test && npm run build` 全绿）：

- `src/train/train-engine.ts`：`TRAINING_LEVELS` 8 层级 + 三阶段（单键重复 / 双键组合 / 随机混合）序列生成，逐字符比对与 WPM/CPM/准确率统计。
- `src/train/train-panel.ts`：`TrainPanel` 控制器 + `MiniKeyboardCanvas` 缩略键盘 + `MiniHandsDiagram` 手指示意；键位 / 单词 / 文章三种练习模式；双行对照逐字符着色纠错；下一键预判高亮；结果弹窗；长文视窗滚动跟随。
- `src/train/keyboard.ts`：DOM 键盘新增 `hintNext/clearHint/highlightLayer/clearLayer/pressKey`，并区分左右手底色与手指高亮。
- `src/main.ts`：集成 `TypingEngine` + `TrainPanel`，全键盘快捷键（`Ctrl+1/2/3/4` 面板、`Ctrl+Shift+1/2/3` 子标签、`Ctrl+↑↓` 层级、`Ctrl+←/→` 阶段、`F1` 帮助、`Enter`/`Esc` 等）。

---

## 5. 块二：单词记忆与词库管理（已完成）

块二已交付并通过本地验证（6 个测试文件、73 个用例全部通过）：

- `src/vocab/vocab-panel.ts`（新增）：`VocabPanel` 词库管理面板控制器，通过 deps 注入消费 `VocabularyBank` / `ReviewScheduler` / `UserProgress`。
  - 分类筛选、搜索、单词列表（单词 / 释义 / 分类 / 难度 / 掌握度徽章 / 下次复习 / 操作）。
  - 单词添加 / 编辑 / 删除（表单 + 行内按钮）。
  - 词库 JSON 导入 / 导出。
  - 「今日复习」入口：取 `ReviewScheduler` 到期队列并回调 `main.ts` 切换到训练面板开始复习练习。
- `src/train/train-panel.ts`：新增 `startReview(wordIds)` 复习练习模式；单词 / 复习练习完成后按单词粒度回写 `UserProgress.recordWordResult` 与 `ReviewScheduler.recordResult`，形成记忆曲线闭环。
- `src/vocab/review.ts`：修复 `nextState` 丢失 `wordId` 的问题；新增 `getDueCount()`。
- `src/main.ts`：接线 `ReviewScheduler` 与 `VocabPanel`，新增「词库」面板路由（`Ctrl+3`），排行榜顺延为 `Ctrl+4`；用户切换时刷新词库面板。
- `index.html` / `style.css`：新增 `#panel-vocab` 结构、词库 tab、帮助与底部快捷键提示；掌握度徽章与词库面板样式。
- `src/vocab/vocab-panel.test.ts`（新增）：9 个用例覆盖渲染、分类 / 搜索过滤、增删、复习计数与回调、掌握度徽章。

### 5.1 验收标准（已达成）

- [x] 词库面板可分类筛选、搜索、增删改单词并导入导出 JSON。
- [x] 掌握度（未学 / 学习中 / 复习中 / 已掌握）可视化。
- [x] 「今日复习」按 SM-2 到期队列生成并可一键开始复习练习。
- [x] 单词 / 复习练习完成后回写掌握度与复习间隔，形成记忆闭环。
- [x] `npm run lint && npm test && npm run build` 全绿。

---

## 6. 后续计划：块三（指法游戏）

下一步实现第三块「指法游戏」（闯关射击 + 僵尸大战，二者同属游戏类），具体任务：

1. ✅ 新建 `src/games/game-engine.ts`：提取通用游戏循环、状态管理、暂停 / 恢复与 `TypingEngine` 输入接入。
2. ✅ 新建 `src/games/typing-shooter-game.ts`（`TypingShooterGame`）：目标从单字母 → 字母组合 → 单词 → 短语逐级；连击、关卡推进、BOSS、结算页。
3. ✅ 新建 `src/games/zombie-typing-game.ts`（`ZombieTypingGame`）：波次系统、基地血量、普通 / 快速 / 坦克 / BOSS 僵尸、道具、结算页；复用 `FallingWordGame` 的目标锁定与单词进度逻辑。
4. ✅ 僵尸造型改进（用户手动测试后反馈：当前僵尸仅为色块方框，不够形象）：在 `src/games/zombie-typing-game.ts` 的 `draw()` 中为四类僵尸绘制可辨识的造型（头/躯干/手臂/腿部轮廓或简笔精灵），普通/快速/坦克/BOSS 在体型、配色、细节上有明显区分；行走时可加轻微摆动/步态动画；保持 Canvas 2D 纯绘制、不引入图片资源与额外依赖；造型不得遮挡携带单词与血条的显示。
5. 🔶 表现层打磨（部分完成）：
   - ✅ 音效系统 `src/games/sound-manager.ts`：WebAudio 实时合成（无音频文件、无新依赖），音色抽为纯数据表 `SFX_SPECS`；三个游戏模式统一通过 `onSfx` 钩子报事件（单词掉落 key/error/destroy/levelup/hurt/gameover；闯关射击 shoot/error/hit/destroy/levelup/hurt/boss/gameover；僵尸大战沿用 shoot/hit/kill/miss/miss-hit/splat 并补 hurt/heal/levelup/gameover）；设置行新增「音效」开关 + `Ctrl+Shift+5`，持久化到 `typeprime_game_settings.sound` 且不重建游戏实例，关闭后完全静音；AudioContext 懒创建/自动 resume 绕过自动播放策略，不支持时降级 no-op；同名音效 30ms 节流防削波。浏览器实测三模式发声、关闭静音、刷新持久化、控制台零报错。详见 PLAN.md §10.4.1。
   - ✅ 粒子系统 `src/render/particle-system.ts`：轻量粒子池 + 纯 Canvas 2D 绘制（零资源零依赖），预设表 `PARTICLE_PRESETS` 覆盖 hit/kill/destroy/splat/hurt/heal/levelup/boss 八类事件，四种形状（dot/spark/smoke/ring）；粒子只按注入 dt 推进（单帧步长上限 50ms、池上限 400、寿命淡出），不进 state 以免污染 onUpdate；三个模式在击杀/击毁/命中/破甲/落地/触底/升关/BOSS 登场处发射，装饰性 emoji 飘字（💥/✦/💨/🥀）已由粒子取代，带信息量的文案飘字（🔧/❄/+50/✗错字符）保留；基类新增 `onReset()` 钩子负责 reset 清池。测试基线 15 文件 193 用例全绿（含 particle-system.test.ts 23 例）；浏览器用「全项目仅粒子系统写 ctx.globalAlpha」做写入计数探针，实测三模式粒子渲染、装饰 emoji 归零、控制台零报错。详见 PLAN.md §10.4.2。
   - ✅ 主题切换 `src/render/theme.ts`：三主题（深空夜 night 默认 / 纸墨白 paper / 磷光绿 phosphor），顶栏「主题」下拉 + 全局 `Ctrl+Shift+6` 循环；双源配色各自单一来源（DOM 走 style.css 的 html[data-theme] 变量块，Canvas 走 THEMES[name].canvas 的 17 个 token），世界色（僵尸/植物/炮弹/粒子/手指/BOSS/冻结）不随主题变；`GameEngineOptions.getPalette` 注入活取色函数 + 基类/TrainPanel `redraw()`，切主题不重建实例不打断当前局；存储键 `typeprime_theme`，index.html 内联脚本首屏防闪烁；主题下拉做训练/游戏双套焦点保护。顺手修复强调色按钮内 kbd 对比不足与窄视口层级提示被挤压。测试基线 16 文件 218 用例全绿（theme.test.ts 22 例 + train-panel 补 3 例）；浏览器实测三主题 DOM/Canvas 逐色核对、三模式可玩、快捷键循环、刷新持久化、控制台零报错。详见 PLAN.md §10.4.3。
   - ✅ 键盘动画 `src/train/keyboard-anim.ts`：`KeyboardAnimator` 纯数值状态机（press 下压回弹 / error 横向抖动 / hint 呼吸 / layer 逐键渐入 / ripple 涟漪 + idle 呼吸）与 `MiniKeyboardCanvas` 绘制分离，只按注入时间戳推进（首帧 dt 哨兵、单帧步长上限 50ms），`active` 为假时 rAF 自然停；键座/键帽双层绘制，实色底字色切 onAccent 保三主题可读；切面板/完成/destroy 起停不叠循环；系统 prefers-reduced-motion 与用户开关共用 reduced 降级通道，DOM 手指图示同步 `.mini-hands--static`；「动画：开/关」按钮 + `Ctrl+Shift+7`，持久化 `typeprime_train_settings.motion`。顺手修复完成态回退再输入的 insertBefore 崩溃与文章加载残留提示文案两个既有缺陷。测试基线 17 文件 282 用例全绿（keyboard-anim 47 + 训练面板动画 15 + 回归 2）；浏览器 no-store 服务器实测按下/错键/hint 帧视觉、切面板绘制数 0/恢复、开关与持久化、控制台零报错。详见 PLAN.md §10.4.4。
   - ✅ Canvas 分层渲染 `src/render/layered-canvas.ts` + src 目录模块化重构：单主画布 + 离屏静态缓存（非多 canvas DOM 堆叠），`beginFrame(key, paintStatic)` 以版面色对象引用为指纹，invalidate/指纹/尺寸三要素失效，离屏不可用时降级直绘；`GameEngine` 新增 `layers` 与 `beginFrame()`，三个游戏拆出 `drawBackground`（网格/基地线入静态层），实体→粒子→遮罩/HUD 有序动态 passes；缩略键盘板面/键座入静态缓存，呼吸帧只 blit。同期把 src 平铺文件按模块 git mv 进 core/render/train/games/vocab 子目录（测试同目录并存，assets 归 vocab），全量 import 修正，配置全 glob 无需改动（结构详见 PLAN.md §7）。测试基线 18 文件 293 用例全绿（layered-canvas 9 + train-panel 分层 2）；jsdom 噪声改由 vitest.setup.ts 在 worker 内过滤（VirtualConsole 无法序列化进 forks worker；错误分析批次后改为原型级 getContext 返回 null 的源头静音，见任务 10）；浏览器 no-store 实测游戏每帧 drawImage 1 次、stroke 40+/帧→1–3/帧、三模式可玩、三主题即时重绘、切面板停/恢复、控制台零报错。详见 PLAN.md §10.4.5。
   - ⬜ WebGL/PixiJS 评估。
6. ✅ 测试：游戏引擎状态机、输入匹配、关卡 / 波次与结算测试（随任务 1–4、8、9 逐步补齐，已核对覆盖面）：
   - 状态机：`src/games/game-engine.test.ts` —— start 倒计时与输入门控、pause/resume、reset、attachInput 路由、gameOver 回调、`lengthSpeedFactor` 边界、基类 `expectedChar` 默认值。
   - 输入匹配与关卡/波次：`src/games/game.test.ts`（难度纯函数 + 起始等级接线）、`src/games/typing-shooter-game.test.ts`（内容分级、出怪间隔、连击/失误/Backspace、BOSS 三轮与升关、触底扣命与结算、长句减速与空格）、`src/games/zombie-typing-game.test.ts`（波次构成、出怪间隔与速度、普通/坦克击杀、触底扣血、双入口波次推进、道具回补、坚守 8 波结算、打击反馈与哑弹）。
   - 基线：18 个测试文件共 293 用例全绿（音效 +23、粒子 +35、主题 +25、键盘动画 +64、分层渲染 +11 后），`npm run build` / `lint` / `format:check` 同步通过，`build:release` 183.6 KB。
7. ✅ 游戏面板设置全键盘化：`Ctrl+Shift+1/2/3` 切换模式、`Ctrl+↑/↓` 起始等级(1–10循环)、`Ctrl+←/→` 速度倍率(0.5/0.75/1/1.5/2循环)、`Ctrl+Shift+4` 切换词源(仅单词掉落，其余模式为提示型 no-op)；仅游戏面板激活生效，走 handleGameSettingChange 重建实例，触发后在设置行闪现当前值 1.5s 并同步 kbd 标注/F1 帮助弹窗/底部提示栏。模式与词源用 `e.code` 判定避开 Shift 布局差异。已经浏览器实测全部生效且与训练面板同名快捷键互不干扰。详细设计见 PLAN.md §10.6。
8. ✅ 僵尸大战打击反馈增强：全僵尸头部血条(按层显示、逐字符平滑掉光) + 坦克三段变色(满蓝打光→满黄→满红) + 基地植物炮台(每正确字符发射种子炮弹，命中白闪/顿挫/火花) + 打错字符发射 missed 灰哑弹(跳弹零伤害/落地 splat/✗错字符飘字) + 预留音效钩子。详细设计见 PLAN.md §10.7。
9. ✅ 含空格文本输入与长文本难度治理：空格不再被拦截，当锁定目标的下一期望字符是空格时作为真实字符输入（否则仍为提交）；长句按 `lengthSpeedFactor` 减速，三个游戏模式统一生效；僵尸 BOSS 另下调为 3 轮输入且基础速度取原值 3/4。详见 PLAN.md §10.8。
10. ✅ 错误分析视图（热力图 + 易错词 + 推荐练习）：训练面板第四个子标签 `Ctrl+Shift+4`。`src/train/error-stats.ts` 纯函数聚合（错误率 50% 满档热力 + 低样本阻尼、薄弱键 Top6、易错词 Top10）+ `src/train/stats-view.ts` 视图控制器（48 键 DOM 热力键盘、方向键漫游、概览 chips、易错词表、最近练习）；练习完成时补记正确击键修复错误率分母（历史 keyStats 只记错误）；键帽/薄弱按钮 → 临时层级薄弱键位专项，易错词行/批量 → SM-2 复习闭环；修复 startReview 在 mode 已是 word 时不退出统计视图的回归（浏览器实测发现，已补单测）。jsdom 噪声改为原型级 getContext 返回 null 的源头静音（Vitest console 拦截会绕过 setup 覆写）。测试基线 20 文件 326 用例全绿（error-stats 13 + stats-view 10 + 接线 7），`build:release` 205.5 KB；浏览器 no-store 实测热力/专项/易错词/复习全闭环、三主题换肤、响应式，控制台零报错。详见 PLAN.md §10 块一·错误分析视图。
11. ✅ 键位练习按层级记忆练习阶段（新手友好 + 举一反三）：修复切层级携带旧阶段导致初学者直跳阶段 3 的问题。`KeyDrillProgress`（levelId + 层级→阶段映射）按用户持久化到 `UserProgressData.keyDrill`（可选字段兼容旧数据，migrate 补齐）；train-panel 新增 `phaseByLevel` 与「记住→切换→恢复→持久化」统一口径，未练层级从阶段 1 起步、脏数据兜底；同族修复：刷新丢层级/阶段、薄弱键位专项继承常规阶段（改独立记忆）、「下一关」跨层级强制重置且专项下悄悄推进常规层级（改恢复目标阶段 + 清 override）、切用户共享练习进度（`reloadUserProgress()` 按用户重载）。测试基线 20 文件 337 例全绿（train-panel +9、storage +2），`build:release` 207.1 KB；浏览器 no-store 实测切层级/刷新/模式往返/切用户全通过，控制台零报错。详见 PLAN.md §10 块一·键位练习按层级记忆练习阶段。

---

## 7. 当前阻塞与注意事项

- 无阻塞项。
- 内置词库已预装 `daily` / `programming` / `frequency` / `cet4` / `cet6` 五类（DATA_VERSION=2 按 id 迁移补齐）；PLAN.md 第 11 节规划的中小学课文词库尚未落地，后续按版权合规要求补充。
- 细部 UI/交互（配色、动画时长、音效）仍可据用户反馈微调。

---

## 8. 扩展游戏需求与决策记录

### 8.1 候选评估结果

- **舒尔特专注力训练（放弃）**：用户最初设想在数字格子里放入不同单词、用户依次输入对应单词。评估后用户自行否决，理由：与本项目主线无关，盲打训练与现有「文章练习」没有实质区别，只是排版形态变化。备注：经典舒尔特的训练机制依赖「注视点固定在格子中心 + 余光扫视搜索 + 瞬时指认」，而输入全词需视线离开中心（看键盘或看手区），本质变成串行双任务，已偏离舒尔特本来意图。
- **坦克大战（保留，需求已敲定，待实现）**：用户明确要求「**原汁原味复刻坦克大战的灵魂**」：地图与可破坏地形、敌方坦克 AI、大本营防守、双方炮弹对轰、**我方坦克必须能到处跑**、AI 决策优先消灭最具威胁的敌人，**打字退化为游戏属性之一**（不再是唯一交互）——这才是 `extra` 扩展面板的含义。注：用户最初提的「炮弹对消」与「护盾」实际上就是原版机制（子弹对撞抵消、Helmet 临时无敌 + 出生保护），不是本项目发明的差异化。

### 8.2 已定设计口径（需求已敲定，尚未开始编码）

**废弃记录（重要教训）**：曾以「字母键全归 `TypingEngine`、WASD 与打字互斥」为由推导出「坦克不能手动移动 → 自动巡航 → 最终静止」，并被用户否决。**前提是错的**：`TypingEngine` 只分发字符/退格/提交/Esc，**裸方向键 ↑↓←→ 完全空闲**（仅 Ctrl+方向键被游戏面板与训练面板占用，判 `!e.ctrlKey` 即可区分），原版方向键手感可直接照搬。教训：把「某类按键已被占用」推广成「某种操作不可行」前，必须先核对该类键在输入层的实际分发范围。

**战场与地形**

- 13×13 格战场、坦克半格对齐移动；地形：砖墙（可破坏、按四分之一格记录）/ 钢墙（仅 4 级火力可破）/ 水面（坦克不可过、炮弹可飞越）/ 大本营 / 基地围墙；**省略草丛遮蔽与冰面打滑**。
- 地图为**手写固定关卡地图**（首批 5 张，10 关循环），遵循**关口递进原则**：前几关地形收窄成有限窄关口，玩家守在关口后即可与敌坦克「遥遥相对火力对轰」通关（新手无需跑图）；后续关关口变多、地形开放，需走位与守家兼顾。
- **地图可行性必须可验证**：纯函数 `validateTankMap(map)` 六项校验（基地围墙封闭 / 玩家出生点连通 / 敌出生点无直达基地视线防开局偷家 / 关口宽度 ≥ 坦克通行宽 / 关口两侧有对射视线 / 无敌方到基地的死图），单测逐张地图断言通过。

**操作与开火**

- **移动**：裸方向键 ↑↓←→ 持续移动（按住即走，四方向不可斜向）；**炮口朝向 = 移动朝向**（转向即瞄准）；需新增「按住键状态集合」输入通道（`tank-controls.ts`），TypingEngine 不提供持续状态；必须 `preventDefault()` 防滚动 + 排除修饰键 + 仅扩展面板激活时生效。
- **右手归位训练（独立训练轴）**：右手在方向键与字母区之间往返（移动/瞄准在方向键、开火打字 snap 回 home row），训练归位速度与本体感，是既有三模式不覆盖的区分度；推论：**打字 burst 期间坦克不设防**，故敌方瞬时压力（同屏 × 开火频率）必须压低。
- **开火**：**每输入一个字符发射一发炮弹**（含打错的哑弹），不设在场数量上限与冷却，密度靠对象池 + 炮弹寿命控制（这样才可能与敌方互轰）；弹种分直线炮弹 / 拐弯导弹（见下「双弹种」）。
- **血量 = 段数（普通 1 段 / 装甲 3 段蓝黄红）**：每段一遍完整单词，装甲配长词、普通配短词；**火力决定一遍穿透几段**（满级一遍打穿装甲）；**词进度逐敌持久化**（`typedCount`），调转炮口再调回可续打、不从头开始。
- **抽象伤害 + 条件释放（取代命中扣血）**：**可达 reachable**（炮弹可达：在炮口线且直线无遮挡；或导弹可达：预算 M 内拐弯绕墙）是属性、可多辆；`selectActiveTarget` 从可达者选**唯一激活目标**，伤害只累积给它。有激活目标时正确字符输入 `typedCount` 立即 +1（必定累积，与弹道命运无关）；**无激活目标时不计错、不充能**，改为沿炮口发直线弹**轰砖/削钢**（主动改造地形）。血条释放仅两种触发——①中途直接命中→下落到当前 `typedCount`；②激活下输入**最后一个字符**→**终结导弹**（扩大预算 M′≫M、沿墙路线不穿墙、无视其他坦克遮挡与对消）必然命中→按**火力穿透 N 段**，段尽则爆炸击毁；非直接命中且非最后字符→伤害已攒但血条不动（憋大招）；对消不丢伤害也不触发释放；高亮充能段预示已攒伤害防误读。
- **打错字符**：发射灰色哑弹（零伤害、不降级、不影响生存），仅计入错误字符统计，**不撤销已累积伤害**——即「**无惩罚，仅统计**」。

**面向选词与逐敌进度（取代旧 AI 锁定）**

- **炮口朝向 = 准星 = 激活目标**：玩家用方向键完全自主决定炮击方向与目标、可随时调转；**不存在 AI 自动锁定**（原「AI 威胁评分 + 黏性锁定」整组废弃）；「优先消灭最有威胁的敌人」由 AI 行为变为玩家技巧。
- 选择规则纯函数 `selectActiveTarget`：前方扇区**且可达**（炮弹可达或预算内导弹可达）候选，按「到炮口中心线垂直距离」排序、平手比沿射线距离；带**滞回门槛**防标识抖动；**导弹也绕不过才不可达**，当前激活者变不可达即失去激活（仅直线被挡但导弹绕得过仍保持激活）；**可达性判定也带滞回/宽限**防边界抖动静默吞掉正确输入，进度保留。
- **逐敌可恢复进度（不变量）**：每敌持有 `word` + `typedCount`，任何切换不重置任何一辆进度；此不变量消解旧「单词永远打不完」。
- 敌方四类（Basic/Fast/Power/Armor），AI 为**随机游走 + 概率朝玩家/基地偏向转向 + 随机开火**（原版口径，**不做寻路**）。

**对轰与护盾**

- 玩家炮弹与敌方炮弹相遇**双双消失**（原版机制），计入 `interceptions` + 粒子/飘字/音效三重反馈；因共线相向、相对速度大，碰撞判定必须用**线段扫过**或按相对速度放大半径，单帧点距检测会穿透漏判。
- **对消 = 纯防御**：伤害已在输入时充能，对消**不影响进攻**（不掉伤害、不触发释放），唯一作用是**抵消朝你飞来的敌弹**（打字 burst 不设防时的主动保命）+ `interceptions` 得分；**只在「对轰窗口」发生**——敌弹沿其朝向直线飞，只有与你共线且正面朝向你的敌坦克才打得到你，此时你的弹种恰为直线炮弹（唯一可对消），导弹永不对消。
- 护盾回归**原版口径**：Helmet 道具触发的临时无敌 + 出生后短暂无敌保护，**不是常驻护盾层数**（废弃方案的层数设计已弃用）。

**成长、道具与关卡**

- 火力等级由 **Star 道具**驱动，是「**防御 + 地形改造 + 反装甲**」三合一成长轴：防御=弹速↑+对消半径↑；轰砖=任意火力破砖、高火力多格；削钢=Lv4 起破钢墙；反装甲=终结导弹一发穿透 N 段。**任意字母/空格键都能开火轰砖削钢**（无激活目标时沿炮口发直线弹改造地形；自家 base/baseWall 除外）。打字表现不参与升级；重生降回 1 级。**火力 5 级封顶**（扩展原版 4 级），穿透映射 Lv1-2→N=1 / Lv3-4→N=2 / Lv5 满级→N=3（一遍打穿装甲 3 段）、Lv4 起可破钢墙、Lv5 破砖多格。
- 道具只复刻四种：Star / Helmet / Shovel（基地围墙暂变钢墙）/ Tank（加 1 命）；Clock 与 Grenade 暂不做（冻结可复用僵尸大战 `freezeUntil`，留作后续）。
- **基地被敌方炮弹击中即 GAME OVER**（原版一击即毁；玩家炮弹对自家 base/baseWall 免疫，防打字空射误拆）；玩家 **3 条命**，被击中扣 1 命 + 出生点重生降级 + 短暂无敌；每关 **20 辆**（原版口径、只调类型配比）、同时在场 **3 辆**、顶部 **3 个出生点**；灭完全关过关，**累计通关 10 关判定胜利**；生存可赢性由平衡保证不变量约束（打完词所需时间内不被打死；对消为主要主动防御）。

**双弹种（直线炮弹 / 拐弯导弹）**

- **弹种不由玩家选，由「激活目标 + 相对位置 + 敌炮口朝向」决定**：**对轰窗口**（与激活目标共线 + 直线视线无遮挡 + **敌炮口正面朝向玩家**）→ 直线炮弹（唯一可对消、破砖/破钢）；其余可达情形（敌未朝向你 / 不共线 / 直线被挡但绕得过）→ 拐弯导弹（预算 M 内 BFS 绕墙追踪、不对消）。弹种在开火瞬间锁定、飞行途中敌转向不改；HUD 锁定线实时预告弹种（实线=炮弹/虚线拐弯=导弹）。**最后一字符强制终结导弹**（扩大预算 M′≫M、沿墙不穿墙、无视其他坦克与对消、必然命中直达、按火力穿透 N 段）。血条释放仅由中途直接命中或终结导弹触发，不逐字符扣血。
- **导弹不参与对消**（对消仅直线弹之间）；**敌方无导弹**（玩家独占补偿）；MVP 退路为单次转弯 L 形导弹。

**平衡保证（可验证不变量）**

- 同屏 ≤3、敌方开火 1/32 /帧/槽、玩家打字 burst 不移动前提下，对 2 Basic 或 1 Basic+1 Armor 须有**正期望生存胜率**（打完词所需时间内不被打死，而非互相抵消谁先命中；进攻已由充能+终结导弹保证，胜负手在防御：走位+对消窗口+护盾）；实现期用平衡模拟/单测验证。
- 总量（20 辆/关）与瞬时压力（同屏 ≤3）分离；词长整体下移补偿指法负担但保持分档比例。

**激活标识（全词常驻 + 颜色区分）**

- 所有敌坦克词常驻显示（保留提前量、降认知负荷；用户否决仅激活者显示）；非目标浅灰常规、目标粗红；目标词内已打字符降透明度示进度。**激活标识只挂唯一激活目标**（可达但未被选中者也浅灰）；锁定线实时反映弹种（实线=对轰窗口炮弹/虚线拐弯=导弹）随敌炮口转向切换。
- 词底半透明深色底板 + 包围盒相交垂直错开；次级线索四角取景框 + 锁定线（直线=炮弹 / 虚线拐弯=导弹）。
- 闪烁=携带道具、粗红=激活目标，二者语义独占：错误反馈不用纯红字、激活标识不用闪烁。

**单词内容源与统计**

- 内置分档词表 `TANK_CONTENT`（沿用 letter/combo/simple/complex/phrase/boss 分档，**词长决定每段难度、装甲 3 段**），**不接 VocabularyBank 词库词源**，词源类控件在扩展面板不出现。
- 无惩罚但写回 `UserProgress`：字符准确率 / WPM / 击毁数 / 对消数 / 通关关数 / 基地是否守住；结算页展示，排行榜为该模式单列。

**面板接入**

- 新增**顶级面板 `extra`（「扩展游戏」）**，位于排行榜之后，快捷键 **Ctrl+5**（Ctrl+数字命名空间已用 1~5）；面板内部用下拉 `#extra-game-mode` + `Ctrl+Shift+1` 选择具体游戏，为后续扩展游戏预留位置。
- 扩展面板使用**独立隐藏输入框 `#extra-game-input` 与独立实例字段 `extraGame`**（子类联合类型，不改基类引用），不复用游戏面板的 `#game-input` / `game` / `createGame`；`switchTab` 扩成训练/游戏/扩展三方焦点互斥；`Enter` 与 `Ctrl+P` 需补扩展面板门控。

完整玩法规格、类型与模块清单、七阶段实施划分与风险控制已整体重写于 **PLAN.md 第 14 节**（旧 §14 废弃方案已删除，仅在 §14.1 保留废弃原因与教训）。

**实施进展（按 PLAN §14.14 七阶段推进）**

- ✅ **阶段 1 地图与地形层**：`types.ts` 扩展坦克全套类型（`TankDirection`/`GridPos`/`TankTile`/`TankMap`/`PlayerTank`/`EnemyTank`/`TankShell`/`TankItemEntity`/`TankState`）；`tank-maps.ts` 5 张手写地图 + `validateTankMap` 六项校验 + 网格工具；`tank-maps.test.ts` 48 例。
- ✅ **阶段 2 移动与碰撞**：`tank-controls.ts` 方向键按住栈（面板门控 + 修饰键排除 + `preventDefault` + blur 清空）+ 22 例；`tank-battle-game.ts` 半格对齐移动 + 地形阻挡 + 转向吸附 + 砖墙四分之一格破坏 + 静态层失效 + 基础渲染。
- ✅ **阶段 3 敌方与对轰**：`tank-ai.ts` 纯函数集（`selectActiveTarget` 面向选词含滞回、`isShellReachable`/`isMissileReachable`/`isReachable` 可达性、`findMissilePath` cell 网格 BFS 拐弯寻路、`isDuelWindow` 对轰窗口、`computeEnemyDirection` 随机游走 + 偏向转向、`shouldEnemyFire` 1/32 开火、`spawnQueueForLevel` 每关 20 辆配比）+ `tank-ai.test.ts` 46 例；`tank-battle-game.ts` 接入敌方生成（≤3 同屏、3 出生点轮流出场、生成即计时抖动防同步转向）、随机游走 AI、直线炮弹开火、弹丸飞行（直线弹 + 导弹沿 BFS waypoints 追踪）、地形/基地碰撞（敌弹击基地即 `baseDestroyed` → GAME OVER、自家 base/baseWall 对玩家弹免疫、砖墙破坏）、**双方直线弹对撞抵消**（`shellPairIntercepts` 纯函数按相对速度放大半径做线段扫过、防高速穿透漏判，含合成时间单测）、玩家被击扣命重生降级 + 无敌保护、敌/弹/浮动提示渲染、`gameOver()` 覆写发结束音效。测试基线 24 文件 496 例全绿（`tank-battle-game.test.ts` +17）。
- ✅ **阶段 4 打字与火力**：`TANK_CONTENT` 分档词池（短词/长词）+ `pickWordForKind`（装甲长词、其余短词）+ `firePenetration`（Lv1-2→1/Lv3-4→2/Lv5→3）纯函数；`EnemyTank.shownChars` 血条释放字段；面向选词接线——`updateActiveTarget` 每帧用 `selectActiveTarget` 重算唯一激活目标、`expectedChar` 返回激活词下一字符、`onChar` 三分支（无激活目标→沿炮口直线弹轰砖削钢·不计错不充能 / 正确字符→`typedCount`+1 必定累积 + `fireAtTarget` / 错误字符→灰色哑弹 `miss`·零伤害不回退·仅计 mistakes）；弹种由态势锁定（最后一字符→终结导弹、对轰窗口→直线炮弹、其余可达→拐弯导弹），终结导弹每帧 re-seek（M′）必然命中 → `applyFinisher` 按火力穿透 N 段（段尽 `killEnemy`、未穿完归零换词续打），中途直接命中 → `releaseDamage` 血条 `shownChars` 追平 `typedCount`；`fireLevel` 地形效果（≥4 破钢墙、Lv5 破砖沿方向溅射下一格）；**激活标识渲染**（§14.18：全词常驻 + 半透明深色底板 + 相交错行防叠字、激活目标粗红 + 已打字符降透明 + 四角取景框 + 锁定线实时预告弹种「实线=直线炮弹/虚线拐弯=导弹」、血条暗槽=已释放·绿=剩余·强调色高亮=已攒未释放、闪烁语义独占给携道具、红色语义独占给激活目标）。测试基线 24 文件 512 例全绿（`tank-battle-game.test.ts` +16：pickWordForKind/firePenetration/充能/哑弹/终结导弹/穿透击毁/血条释放/无目标轰砖/面向选词/破钢/破砖溅射）。
- ✅ **阶段 5 道具与关卡**：`rollItemKind` 纯函数（四道具等概率）+ 常量组（`MAX_FIRE_LEVEL=5`/`ITEM_CARRIER_EVERY=4`/`ITEM_TTL_MS=12000`/`HELMET_INVINCIBLE_MS=6000`/`SHOVEL_MS=12000`）、`TankSfx` 补 `heal`（保持 `TankSfx ⊆ GameSfx`，道具音效复用 `levelup`/`heal` 不改 sound-manager）；**道具载体**用确定性 `id % ITEM_CARRIER_EVERY === 0` 标记（每关 `nextEnemyId` 从 1 重置 → 载体 id 4/8/12/16/20），`killEnemy` 末判 `hasItem → dropItem`（在敌坦克中心 `halfRow/halfCol+1` 掉落、`expiresAt=frameNow+TTL`）；`updateItems` 每帧超时移除 + 玩家中心距 ≤`ITEM_PICKUP_RADIUS(1.5)` 拾取 → `applyItem` 四效果（Star 火力 +1 封顶 5 / Helmet `invincibleUntil=now+6000` / Shovel `shovelUntil=now+12000` + 静态层 invalidate / Tank `playerLives++`）；**Shovel 用时间戳 + `isShovelActive()` 判 `baseWall` 吸收敌弹**（不改地形矩阵、无需还原、避免玩家满级火力误拆自家围墙），静态层重绘为钢墙色；**关卡推进 `checkLevelProgress` 挂 `update()` 每帧末尾**（出场队列耗尽 + 在场清空即过关，杜绝只挂单一击毁路径的「静默死锁」教训）→ `levelsCleared++`/过关奖励 200 分/`advanceLevel`（换图 + 重建 20 辆队列 + 清实体 + 玩家回出生点保留火力命数 + 过关短暂无敌），累计 `LEVELS_TO_WIN=10` 关 → `victory=true` + 统一 `gameOver()`；**道具渲染**（临期 remain<2000 闪烁加速 period 100↔250、色块 + 描边 + 字形 `★/H/S/+` 色形双编码）、`drawHUD` 补「剩余敌坦克（在场 + 队列）」、`drawSettlement` 补准确率 `correctChars/(correctChars+mistakes)` 与基地守住/失守。**平衡保证模拟**（§14.17，与 `validateTankMap` 同级）：`tank-battle-game.test.ts` 新增真实引擎蒙特卡洛——最坏情形建模（burst 期间玩家静止不躲、敌坦克在清空走廊无掩体持续开火整段时长、不模拟玩家反击故压力被高估），注入确定性 `mulberry32` PRNG 逐次可复现；实测标定 2 Basic burst（2400ms）生存率 100%·平均掉命 0.82，1 Basic+1 Armor burst（3600ms）生存率 100%·平均掉命 1.0（均远低于 3 命预算），**非空验证**长暴露（20000ms）敌弹观测 25/25·阵亡率 96% → 证明 burst 生存源于低压而非敌人打不中。测试基线 24 文件 530 例全绿（`tank-battle-game.test.ts` +18：rollItemKind/四道具效果与封顶/道具掉落与拾取/TTL 超时/载体标记 id 倍数/关卡推进过关/10 关胜利/铲子钢墙吸收与无铲对照 + 3 平衡模拟）。
- ✅ **阶段 6 面板接入**：`index.html` 新增 tab 按钮「扩展游戏 Ctrl+5」+ `<section id="panel-extra">`（8 项 HUD：分数/生命/关卡/火力/剩余敌军/击毁/对消/准确率；设置行 `#extra-game-mode`（仅坦克大战）+ `#extra-start-level`(1–10) + 提示位；`<canvas id="extra-game-canvas" 520×520>`；隐藏输入框 `#extra-game-input`；开始/暂停/重置三按钮；玩法提示）+ F1 帮助新增「扩展游戏·坦克大战」小节与全局 Ctrl+5 行 + footer 改 `Ctrl+1/2/3/4/5`；`main.ts` 新增 `extraGame: TankBattleGame` + `extraControls: TankControls` 独立字段（构造器注入 `controls`/`onSfx`/`getPalette`，`TankControls.isActive = isExtraPanelActive() && !extraControlFocused` 防抢下拉 ↑↓）、`panelMap['5']='extra'`、`switchTab` 三方焦点互斥 + 切离 `extraControls.clear()`、字符分发（`#extra-game-input` input 事件→`handleChar`、window keydown 门控 Backspace/Enter/Space）、`ExtraGameSettings{mode:'tank',startingLevel}` 读写两侧 `clampStartingLevel` 校验持久化到 `typeprime_extra_game_settings`、Enter/Ctrl+P/Esc 补扩展门控、扩展面板快捷键 Ctrl+Shift+1 切游戏 / Ctrl+↑↓ 起始关卡 / Ctrl+Shift+5 音效（全局单一真源，同步游戏面板下拉并闪 extra 提示位）、`onExtraGameUpdate` 填充 8 项 HUD、`onExtraGameOver` → `updateScore` + `recordSession(mode:'tank')` + `renderRank` + 结算弹窗、`theme.onChange` 加 `extraGame.redraw()`、顶栏 user/theme 下拉 focus 置 `extraControlFocused` 门控方向键；`types.ts` `GameSession.mode` 加 `'tank'`、`stats-view.ts` 加展示名；`style.css` 补 `#extra-game-canvas`(max-width 520 防拉伸模糊)、`#extra-game-input` 隐藏、`.game-info` 加 `flex-wrap` 容纳 8 项。验证：format/lint/test(24 文件 530 例)/build 全绿 + 浏览器冒烟测试通过（Ctrl+5 切面板、canvas 渲染地图预览、开局 HUD 生命3/关卡1/敌军20、打字开火分数与击毁递增、方向键移动、Ctrl+1/2/5 切换回归、帮助弹窗扩展段、零控制台报错；期间玩家被击毁触发结算弹窗证明 `onExtraGameOver`→`recordSession` 全链路）。
- ✅ **阶段 7 收尾**：**文档同步**——`README.md` 补扩展游戏（坦克大战）简介与功能特性、项目结构新增 4 个 `tank-*.ts`（`tank-battle-game`/`tank-maps`/`tank-controls`/`tank-ai`）、`games/` 注释改「指法游戏与扩展游戏」、快捷键口径校正为 `Ctrl+1~5`（训练 / 单词掉落 / 词库 / 排行榜 / 扩展游戏），PLAN §14 与 PROGRESS §8.2 已随各阶段同步；**清理**——删除 8 个未跟踪临时产物（5 张冒烟截图 `smoke-0*.png` + 3 个 2026-11-22 旧快照 `PLAN.tmp.md`/`staged-plan-check.md`/`staged-progress-check.md`，均已被现行 PLAN/PROGRESS 覆盖）并 `taskkill` 停掉本地验证服务器（端口 8931）；**最终四件套** format / lint / test（24 文件 530 例）/ build + format:check 全绿。本地 no-store 浏览器验证已在**阶段 6 冒烟测试**完成（Ctrl+5 切面板 / canvas 渲染地图 / 开局 HUD 生命3·关卡1·敌军20 / 打字开火分数与击毁递增 / 方向键移动 / Ctrl+1·2·5 切换回归 / F1 帮助扩展段 / 玩家被毁触发结算弹窗证明 `onExtraGameOver`→`recordSession` 全链路 / 零控制台报错），阶段 7 仅改动文档（README/PROGRESS）、无功能代码变更，构建产物一致。**坦克大战 7 阶段全部交付完成。**
- ✅ **视觉复刻（NES《Battle City》像素美术）**：用户反馈旧渲染「太丑」要求一比一复刻，新建纯精灵库 `src/games/tank-sprites.ts`（`BC` NES 世界色板恒定 + 16×16 归一化网格：running-bond 错缝砖墙 / 四瓣铆钉钢墙 / 水底 + 两帧浪尖 / 黑龛白鹰徽大本营 + 沦陷残破旗标 / 履带滚动坦克 + 炮塔炮管舱盖 / 无敌旋转护盾 / 亮芯炮弹 + 尾翼尾焰导弹 / 出生星 / 三阶段爆炸 / 四型道具图标）+ `tank-sprites.test.ts` 录制 ctx 单测；`tank-battle-game.ts` 接入精灵库重绘地形 / 玩家 / 敌 / 弹丸 / 道具，新增私有 `bursts` 视觉字段（出生星 / 爆炸 / 基地大爆，不进 `TankState`）+ 动态层水浪与 bursts pass，删除旧 `enemyColor`/`ITEM_VISUAL`/`drawBrickDamage`，砖破坏缺口改 `pal.board` 修主题 bug，基地沦陷补 `layers.invalidate()`；`index.html` cache-buster `?v=9→10`。设计详见 PLAN.md §14.19。验证：format / lint / test（**25 文件 553 例**）/ build 全绿 + 本地 no-store 浏览器实测（Ctrl+5 切面板 / 开局地图砖钢水鹰徽 / 金黄履带玩家 + 银灰履带敌 / 打字开火炮弹导弹飞行 / 砖墙轰出缺口 / 爆炸与出生星 / 零控制台报错），截图 `screenshot-a-battlefield.png`/`screenshot-b-projectile.png`/`screenshot-c-battle.png` 留证。
- ✅ **碰撞修复（坦克陷墙半格）**：用户反馈「坦克可以走在砖墙里」。根因：`canTankOccupy` 旧 `+1` 口径在**浮点移动位置**少算坦克前缘半格（坦克物理范围实为 `[halfRow, halfRow+2)`），致坦克停位时陷进墙半格。改为 `floor(h/2)..floor((h+2-1e-6)/2)`（ε 保贴墙齐平整数位合法、浮点前缘探入墙格即判挡），玩家/敌方/出生点共用该单一碰撞源一次修齐；新增回归单测「小数位置前缘探入墙格即判挡」（贴墙齐平 true / 4.5、4.99、7.5 等浮点探入 false）。`index.html` cache-buster `?v=10→11`。口径详见 PLAN.md §14.2。验证：format / lint / test（**25 文件 554 例**）/ build 全绿 + 本地 no-store 浏览器目视（about:blank→全新加载强制模块图重建；玩家右撞/上撞砖墙均贴边齐平不压砖、敌坦克无陷墙、零控制台报错），截图 `screenshot-A-right-collision.png`/`screenshot-B-up-collision.png`/`screenshot-C-enemy-tanks.png` 留证。

## 9. 扩展游戏 · 字符艺术画（已交付，v0.7.0）

用户提出新玩法「字符艺术画」：背景是一幅字符艺术画，玩家通过键盘逐字符把它生成/点亮出来，按行输入、行尾自动换行（参照文章练习语义）。完整规格留底于 **PLAN.md 第 15 节**。

**玩法定位**：扩展面板（`Ctrl+5`）第二模式，与坦克大战并列，下拉 `#extra-game-mode` + `Ctrl+Shift+2` 切换；共用 `#extra-game-canvas`(520×520) / `#extra-game-input` / `extraGame` 子类联合类型字段，不改基类引用。

**核心机制**：

- 蓝图稿常驻预显（淡色整幅预读，降认知负荷），逐字符敲对即点亮；行尾自动换行无需 Enter；空格真实输入（`expectedChar()===' '` 路由 `handleChar(' ')`），期望空格显 `␣` 占位、对照条显 `·`。
- 墨水机制：错 -2 / 完成行 +3 / 完成幅回满，归零失败「墨尽画毁」；连击里程碑每 25 +100（按已发放最大值去重防刷分）；退格回退当前行并扣回逐字符分（已完成行锁定）。
- 装裱间奏 1.4s（`artRevealUntil` 标志 + `update(now)` 注入时间推进，门控输入）后自动加载下一幅；10 幅手绘画廊（小帆船→巨龙）难度递进、循环取画，累计完成 10 幅胜利「画廊落成！」。

**交付清单**：

- `types.ts` 新增 `AsciiArtwork` / `AsciiState`，`GameSession.mode` 加 `'ascii'`。
- `ascii-art.ts`：10 幅手绘等宽字符画 + `normalizeArtwork`(padEnd 对齐) + `validateAsciiArt`(行/列/字符集校验) + `asciiArtForLevel`(循环取画)；`ascii-art.test.ts` 15 例。
- `ascii-art-game.ts`：`AsciiArtGame extends GameEngine<AsciiState>`，分层渲染（蓝图稿静态层 + 点亮/光标/粒子/飘字动态层）、墨水条、装裱/胜利/失败遮罩；`ascii-art-game.test.ts` 24 例。
- `sound-manager.ts` 加 `'line'` 音效（行完成），`AsciiSfx ⊆ GameSfx`，`sound-manager.test.ts` 音色表覆盖更新。
- 接线：`main.ts`（`extraGame: TankBattleGame | AsciiArtGame`、`createExtraGame` 分支、`onExtraGameUpdate`/`onExtraGameOver` 按 `'ink' in state` 收窄、`syncExtraHudLabels` 切换 HUD 标签与提示、`Ctrl+Shift+2`、`TankControls.isActive` 加坦克模式门控、设置读写校验加 ascii）；`index.html`（HUD label 加 id、ascii option、tip id、帮助节）；`stats-view.ts` 加 `ascii: '字符艺术画'`。

**验证**：format / lint / test（**27 文件 593 例全绿**）/ build 四道门全绿；本地 no-store 服务器浏览器实测产物新鲜（`dist/games/ascii-art-game.js` transferSize>0、main.js 含 ascii 接线、index.html 含字符艺术画选项）。用户试玩反馈「太好玩了」，发版 v0.7.0。

## 10. 创作工坊（字符艺术画第三模式）交付记录

**需求**：用户要求「艺术画加一关，自由创作自己的字符画，设定格子大小和行列数，能保存、能发布让别人看」。经 AskUserQuestion 确认口径：发布=仅本地共享画廊（同机所有用户可见可玩、仅作者可删）；编辑器=等宽文本自由编辑+实时预览。

**交付清单**：

- `types.ts`：AsciiArtwork 加可选 cellSize/author/authorId/publishedAt；新增 AsciiDraft / AsciiGalleryEntry。
- `ascii-studio.ts`（新）：配置校验/文本净化/构造画作纯函数 + AsciiStudioStore（草稿按用户隔离、画廊本机共享、仅作者可删）+ AsciiStudio（自建 DOM/注入 scoped 样式/实时预览/保存/发布/试玩/草稿与画廊列表）；`ascii-studio.test.ts` 22 例。
- `ascii-art-game.ts`：AsciiArtOptions 加 artworks/artworksToWin；gallery/toWin + applyArtwork 统一换画；computeLayout 按 cellSize 等比自适应（内置保持 12×18）；新增自定义画廊/自适应布局 4 例。
- `ascii-art.ts`：导出 isAllowedArtChar 供工坊净化复用。
- `main.ts`：mode 加 'studio'、Ctrl+Shift+3、syncExtraModeVisibility（隐藏游戏区+禁用 extraInput 防抢焦点）、focusExtraInput/extra keydown/全局 Enter 加 studio 门控、playCustomArtwork 单幅试玩、read/load 校验加 studio、用户切换刷新工坊。

**约束与规避**：storage.ts / index.html 遭 IDE 旧会话待审锁，故存储独立成 AsciiStudioStore、DOM/样式由 JS 自建注入（不碰被锁文件）；注入 `#panel-extra [hidden]{display:none!important}` 修正 .game-info/.game-controls 的 display:flex 覆盖 hidden 属性（浏览器冒烟发现并复核修复）。

**验证**：format / lint / test（**28 文件 619 例全绿**）/ build 四道门全绿；浏览器端到端冒烟：切工坊→编辑持焦→预览非空→保存草稿→发布画廊→切用户验证共享/隔离→试玩自定义作品计数递增，控制台零报错；隐藏修复定向复核 5 项全过；精修后视觉复核（控制区层级/实时读数/网格导引/语义按钮色/主题滚动条）无重叠裁剪报错。随 v0.8.0 发版（feat + chore(release) 两提交，tag 打在 chore）。
