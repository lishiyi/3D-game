# 《棱镜枯山水》（Helio-Terrarium）项目设计开发计划（plan.md）

> **文档状态**：v1.6（v1.0 Phase 1–3B、v1.1 质感体验包、Art Pass 1–2 与 **v1.2 第四章「垂光秘境」15 关** 全部完成并上线；日晷仪列为后续 v1.3+ 扩展备选）  
> **目标平台**：**iOS 手机主屏幕模式（Safari 添加至主屏幕 / Standalone PWA）为核心优先平台**，兼顾桌面端与 Android，GitHub Pages 纯静态托管  
> **核心定位**：日式枯山水 × 极简几何微缩箱庭 × 离散 3D 光影实体化寻路解谜  

---

## 1. 项目愿景与核心约束

### 1.1 游戏概念
玩家以“俯瞰微缩盆景手办”的视角，360° 旋转悬浮于和纸留白空间中的立体枯山水箱庭。通过点击地块引导主角（**折纸灯灵**）自动 3D 寻路，并交互旋转**折光棱镜 / 分光棱镜**、推动**墨玉遮光石**（含高台推落与升降台搬运），动态编织轴向光路与阴影区域——让**光藤桥**见光凝实、**幽影桥**借影成型、**光感升降台**受光抬升，最终抵达终点神龛。

### 1.2 技术与工程约束
| 维度 | 约束规范 |
| :--- | :--- |
| **前端与 3D 栈** | `Vite + React + TypeScript + Tailwind CSS + Three.js + @react-three/fiber + @react-three/drei + Zustand + Vitest + Playwright` |
| **静态部署与离线 PWA** | GitHub Pages 纯静态托管（无后端、无 `COOP/COEP` 响应头），Vite 配置 `base: './'` 相对路径加载；已接入 `vite-plugin-pwa`（`registerType: 'prompt'`、`injectRegister: null` 仅在非 DEV 且非 `?testMode=1` 下手动注册、`manifest: false` 复用 `public/manifest.webmanifest`、Workbox `cacheId: 'helio-terrarium'` 严防同源污染、`version.json` 排除预缓存并走 `NetworkOnly`、`navigateFallback: 'index.html'`），与 `dist/version.json` 双信号合一驱动非侵入式更新胶囊 + `localStorage` 保留当前关卡 + `vite:preloadError` 兜底 |
| **首屏包体预算** | 限制**真实首屏加载 JS 的 gzip 总量**（`npm run check:bundle` 解析 `dist/index.html` 引用，排除懒加载 chunk）：Phase 1B+ 保持 **`<= 300 KB gzip`**；仅对开发态面板（`Debug2DView` / `LevelEditorPanel`）按需懒加载，`WinModal` 直接打包不拆分 |
| **iOS 主屏幕模式适配** | 配置 `manifest.webmanifest`（`display: standalone`）、`apple-mobile-web-app-capable`、`viewport-fit=cover` 与 `apple-touch-icon`；HUD 适配 `env(safe-area-inset-*)`；画布禁用橡皮筋回弹、双击放大与长按弹窗；WebGL `dpr` 锁定 `[1, 2]`；正式版默认隐藏 2D 调试入口与 `window.__GAME_DEBUG__`（仅 DEV / `?debug=1` / `?testMode=1` 启用） |
| **架构解耦原则** | `src/core/` 为 **100% 纯 TypeScript 逻辑层**（严禁引入 React / Zustand / Three.js / DOM API，由 `.agents/hooks.json` 自动拦截守护）；`src/scene/` 与 `src/ui/` 仅消费状态并执行平滑插值动画 |
| **无重型物理引擎** | 全离散 3D 整数网格状态机 + 渲染层 Lerp / Spring 插值，零穿模、零 WASM 体积负担 |
| **零外部资产起步** | 全部几何体由 Three.js 基础体素程序化拼接，枯山水砂纹通过 Canvas 程序化生成，音效通过 Web Audio API 实时合成 |
| **数学级验关门禁** | 所有关卡为纯 JSON 数据，内置完备三态宏动作 BFS 求解器（`solver.ts`），经 Vitest 自动验证 **100% 可解、`parMoves >= minInteractions >= expectedMinMoves`、单关求解 `< 200ms`、无死循环光路** |
| **确定性 CI 自动化验收** | GitHub Actions 部署门禁完整串联 `typecheck + lint + test + build + check:bundle + Playwright E2E`（SwiftShader WebGL + `?testMode=1` 冻结时钟截屏 + 真实指针交互回归） |

---

## 2. 视觉美学、可读性与程序化资产规范

### 2.1 色盘与程序化材质表
| 元素 | 程序化几何构成 | 主色值（Hex） | 视觉与材质特征 |
| :--- | :--- | :--- | :--- |
| **环境背景与浮岛底座** | 斜切倒角悬空方台底座 | 背景 `#EDE8DF`（和纸米白）<br>底座 `#3A3D42`（玄武岩灰） | 柔和线性雾 + 浮岛悬空感，聚焦中央箱庭 |
| **石膏建筑块（Solid）** | 微倒角 `BoxGeometry` | `#F4F1EA`（素白） / `#D8CFC2`（暖砂） | `roughness: 0.85, metalness: 0.05`，接收低对比柔和环境阴影 |
| **枯山水砂池（Void/Sand）** | 底层平面 + Canvas 同心波纹贴图 | `#E3DDD1`（白砂） / `#7BA7A3`（浅青水池） | 不可行走，作为盆景底衬 |
| **赤陶阶梯（Stair）** | 3 级实体台阶组合体 | `#C86D51`（朱砂陶土） | 高辨识度视觉锚点，一眼辨识跨层上下通道 |
| **L 型折光棱镜（Prism）** | 切面琉璃晶柱 + 黄铜圆盘底座 + 深色背挡板 | `#7FE7DC`（晴青琉璃） / `#C5A059`（黄铜） / `#4A4238`（背板） | 半透明发光折射面 + 明显背挡板，清晰传达两开口方向 |
| **T 型分光棱镜（Splitter，Phase 2）** | 双 45° 切面**三角楔形琉璃棱柱** + 黄铜三向刻度底座 + 深色背挡板 | `#6CE5E8`（冰青分光璃） / `#C5A059`（黄铜） / `#4A4238`（背板） | 三开口发微光刻度（正中主口 + 双侧翼），与 L 型棱镜剪影一眼区分 |
| **光感升降台（LightLift，Phase 2）** | 嵌地青铜感光底座 + 伸缩八角发光立柱 + 象牙金边承载台面 | 底座 `#5E6B68`（青铜石）<br>台面 `#EFE8D8` + 金边 `#D8A84E`<br>立柱核心 `#F6C667` | 低位台面齐平 `y+1` 并带四角感光槽；受光升起时中央发光立柱稳固托升至 `y+2` 并清晰显示实心柱体（提示会阻断后方同层光束） |
| **墨玉遮光石（Block）** | 带凹槽握柄刻痕的深色立方体 | `#2B303A`（墨黑石） | 哑光厚重质感，高明暗对比度，一眼识别“可推动且挡光” |
| **光藤桥（LightBridge）** | 细框支架 + 悬浮薄板 + 四角基座 | 实态 `#F6C667`（暖金）<br>虚态描边 `#8C5A2B`（深琥珀棕） | **实态**：不透明暖金发光板；<br>**虚态**：深琥珀棕虚线描边框架 + 微暖金底面（`opacity: 0.25`）+ 四角铆钉基座 |
| **幽影桥（ShadowBridge）** | 细框支架 + 悬浮薄板 + 四角基座 | 实态 `#4B5C8F`（暮靛）<br>虚态描边 `#2C3A63`（深靛蓝） | **实态**：深靛实体板；<br>**虚态**：深靛蓝虚线描边框架 + 极淡底面（`opacity: 0.16`）+ 受光灼散微光效 |
| **主角（折纸灯灵）** | 尖顶折纸斗篷 + 内部悬浮菱形灯芯 | `#FFF9EC`（象牙白） / `#FFBE55`（灯芯） | 轻盈微幅上下浮沉动画；世界观设定**光束可穿透灯灵身体** |
| **终点神龛（Goal）** | 迷你朱红鸟居 / 发光莲台 | `#D95B43`（朱红） / `#FFE49E`（圣光） | 柔和呼吸光效，指示最终目标 |
| **盆景景致点缀** | 低模叠层几何松树、小石灯笼 | `#5B7A5E`（松绿） | 仅放置于外围不可通行装饰格，不遮挡操作视界 |

### 2.2 逻辑光照与环境阴影的视觉解耦（关键可读性规范）
1. **压低环境阴影对比度**：主平行光（`DirectionalLight`）配合偏亮的半球光（`HemisphereLight`），使建筑阴影呈柔和暖灰，仅承担立体空间层次感。
2. **明确的地面受光印记（Lit Floor Decal）**：凡属于逻辑层 `litCoords` 的可站立地面、实态桥顶面及低位升降台顶面，均叠加清晰的**暖金色发光光斑/方框纹样（`#F6C667` 填充 + `#B87A28` 深琥珀细内描边）**。
3. **直观语义约定**：**有金色光束与地面光斑 = 受光（光藤实、幽影虚、升降台升起）；无光束无光斑 = 断光（幽影实、光藤虚、升降台降落）**。

### 2.3 镜头、iOS 单手 HUD 与程序化音效
* **镜头系统**：`OrthographicCamera`（等轴测俯角约 $35.26^\circ$），支持 360° 水平阻尼旋转与有限缩放；针对 iOS `390×844` 竖屏视口收紧水平留白，使棋盘在 360° 旋转范围内占据约 **85%–90%** 宽度，同时在垂直方向留足顶/底 HUD 安全区。
* **iOS 竖屏拇指操作栏**：顶部展示关名、步数与三星目标（下方承接「发现新版本 · 点击更新」胶囊）；底部悬浮单手栏提供撤回、重置、提示、左/右快转 90°、选关（Phase 2B 扩展 10 关时升级为可滚动分组列表，适配 iOS 触控滚动）。
* **Web Audio API 实时合成（Phase 3 完整接入）**：五声音阶木琴脚步、玻璃风铃转镜、低频石块推擦、升降台石柱共鸣、通关风铃和弦，首次触摸自动解锁 iOS Safari `AudioContext`。

---

## 3. 核心机制与确定性规则（`src/core/` 数学契约）

所有规则严格定义在右手 Y-Up 整数三维网格 `(x, y, z)` 上（`x` 向东递增、`y` 向上递增、`z` 向南递增）。

### 3.1 坐标系、方向与阶梯规则
* 四向水平单位向量：`N: (0, 0, -1)`、`E: (1, 0, 0)`、`S: (0, 0, 1)`、`W: (-1, 0, 0)`。
* **静态格与行走格分层**：
  * 静态地形块（`solid`、`lightBridge`、`shadowBridge`、`lightLift` 底座）占据 `(x, y, z)`；站在其上的实体（主角、棱镜、分光镜、遮光石、光源塔、终点）占据正上方行走格 `(x, y + 1, z)`（高位 `lightLift` 承载实体占据 `(x, y + 2, z)`）。
* **阶梯（`stair`）严格定义**：
  * 放置于 `(x, y, z)` 且带爬升朝向 `climbDir = (dx, 0, dz)` 的赤陶阶梯：
    * **同格自支撑、顶面无支撑**：主角处于 `(x, y, z)` 时稳固站立；`validateLevel` 校验 `(x, y - 1, z)` 为 `solid`；不为 `(x, y + 1, z)` 提供顶面支撑；
    * **出入口静态校验契约**：低位 `(x - dx, y, z - dz)` 与高位 `(x + dx, y + 1, z + dz)` 正下方要求为**“潜在可支撑地形”**（`solid`、`lightBridge`、`shadowBridge`、`lightLift` 均合法），但禁止两段阶梯直连；
    * **通行与光学限制**：仅允许沿 `±climbDir` 双向通行，严禁侧面切入；阻断同层 `y` 光束，禁止推石入内或放置静态机关。

### 3.2 实体占据、支撑与碰撞矩阵（完备契约）
| 格内对象 | 主角可进入？ | 石块可推入/落入？ | 可支撑主角站立其上？ | 可支撑石块站立其上？ | 对同层光束影响 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`solid`（建筑块）** | ❌ | ❌ | ✅（`y+1`） | ✅（`y+1`） | 先标亮，后阻断 |
| **`lightBridge` / `shadowBridge`（实态）** | ❌（保留机关体积） | ❌（保留机关体积） | ✅（`y+1`） | ✅（`y+1`） | 先标亮，后阻断 |
| **`lightBridge` / `shadowBridge`（虚态）** | ❌（禁止进入防穿模） | ❌（禁止停驻防穿模） | ❌ | ❌ | 穿透 |
| **`lightLift` 底座 `(x,y,z)`（低位）** | ❌（静态底座） | ❌ | ✅（`y+1`） | ✅（`y+1`） | 先标亮，后阻断 |
| **`lightLift` 升起台柱 `(x,y+1,z)`（高位）** | ❌（立柱占据） | ❌（立柱占据） | ✅（`y+2`） | ✅（`y+2`） | **先标亮（维持高位），后阻断（替后方造影）** |
| **`stair`（赤陶阶梯）** | ✅（仅沿 `±climbDir`） | ❌ | 仅同格自支撑（顶面 `y+1` ❌） | ❌ | 先标亮，后阻断 |
| **`emitter`（光源塔）** | ❌ | ❌ | ❌ | ❌ | 对射入光束先标亮后阻断（发射自 `pos + dir` 起步） |
| **`prism` / `splitter`（棱镜 / 分光镜）** | ❌ | ❌ | ❌ | ❌ | 先标亮，按反射/分光表出射或背板阻断 |
| **`block`（墨玉遮光石）** | ❌ | ❌（禁止叠放/砸中） | ❌（主角不可踩石块） | ❌（禁止叠放） | 先标亮，后阻断 |
| **`goal`（终点神龛）** | ✅（进入即通关） | ❌（禁止堵住终点） | 依赖下方永久 `solid` | ❌ | 穿透 |
| **`player`（折纸灯灵）** | — | ❌（禁止砸中主角） | — | — | **穿透（不挡光）** |

> **静态校验补充（`validateLevel`）**：
> 1. **虚态桥保留体积**：主角不得步入，石块不得水平推入或从高处落停于桥格内（彻底穿过悬空虚态桥落到下方合法空闲支撑面则允许）。
> 2. **静态机关永久支撑**：`emitter`、`prism`、`splitter`、`goal`、`stair` 正下方必须为永久 `solid`；`decorations` 严禁越界或与任何 `tiles`/实体重叠。
> 3. **光感升降台净空约束（Phase 2）**：位于 `(x, y, z)` 的 `lightLift` 要求 `y + 2 < gridSize[1]`，且正上方 `(x, y + 1, z)` 与 `(x, y + 2, z)` **严禁**放置任何静态 `tiles`、`emitter`、`prism`、`splitter`、`goal` 或 `decorations`（允许初始放置 `playerStart` 或 `block` 于 `(x, y + 1, z)`）。

### 3.3 光束传播、L 型棱镜与 T 型分光镜反射表
1. **先照亮、后阻断**：光束沿水平层 `y` 步进进入格 `p` 时，**先将 `p` 加入 `litCoords`**，再依据 §3.2 矩阵判定穿透、折射/分光或终止。
2. **防无限循环**：记录已访问状态 `(x, y, z, dir)`，重复命中立即终止该分支（天然兼容分光镜产生的多分支队列）。
3. **4 朝向 L 型棱镜（`prism`）反射表**（顺时针旋转 `(facing + 1) % 4`；`inDir` 为光束行进向量）：
   * `0 (NE)`：`S -> E`；`W -> N`；其余背板阻断。
   * `1 (ES)`：`W -> S`；`N -> E`；其余背板阻断。
   * `2 (SW)`：`N -> W`；`E -> S`；其余背板阻断。
   * `3 (WN)`：`E -> N`；`S -> W`；其余背板阻断。
4. **4 朝向 T 型分光棱镜（`splitter`，Phase 2）反射表**（顺时针旋转 `(facing + 1) % 4`；`facing` 为正中主开口朝向）：
   * `0 (N)`（主 `N` / 侧 `E, W` / 背 `S`）：`S -> [E, W]`（1 分 2）；`W -> [N]`、`E -> [N]`（侧翼合流）；`N -> []`（背板阻断）。
   * `1 (E)`（主 `E` / 侧 `N, S` / 背 `W`）：`W -> [N, S]`；`N -> [E]`、`S -> [E]`；`E -> []`。
   * `2 (S)`（主 `S` / 侧 `E, W` / 背 `N`）：`N -> [E, W]`；`E -> [S]`、`W -> [S]`；`S -> []`。
   * `3 (W)`（主 `W` / 侧 `N, S` / 背 `E`）：`E -> [N, S]`；`S -> [W]`、`N -> [W]`；`W -> []`。
5. **二元光影桥与光感升降台受光判定**：
   * `lightBridge` 于 `(x, y, z)`：`(x, y + 1, z) ∈ litCoords` 时为**实态**，否则虚态。
   * `shadowBridge` 于 `(x, y, z)`：`(x, y + 1, z) ∉ litCoords` 时为**实态**，否则虚态。
   * `lightLift` 于 `(x, y, z)`：感光点为 `(x, y + 1, z)`；`(x, y + 1, z) ∈ litCoords` 时目标状态为**高位（`raised = true`）**，否则**低位（`raised = false`）**。
     * *自稳且挡光特性*：升起后立柱占据 `(x, y + 1, z)`，因“先标亮、后阻断”，照射台柱的光束仍使 `(x, y + 1, z) ∈ litCoords` 维持高位，同时截断其身后的同层光束为幽影桥造影。

### 3.4 推动规则、重力与升降台不动点结算、Undo 语义与星级规则
1. **原地推动规则（Stay）**：主角位于 `p = b - dir` 沿 `dir` 推 `b` 时，主角原地保持在 `p` 不跟进，石块水平移至 `t = b + dir`（校验 `t` 空闲可入）。
2. **16 轮不动点结算循环（Fixed-Point Resolution）**：
   * `GameState` 显式维护 `liftStates: Record<string, boolean>`（key 为升降台 `coordKey(pos)`）。每轮顺序执行：
     1. 依据当前实体位置、棱镜/分光镜朝向与 `liftStates`（高位台柱阻光）计算全部光束与 `litCoords`，更新所有光藤/幽影桥实虚态；
     2. **结算 `lightLift` 升降与垂直连带搬运**：对每个 `lightLift(x, y, z)`，令 `nextRaised = litCoords.has(coordKey([x, y + 1, z]))`：
        * `false -> true`（抬升）：若 `(x, y + 1, z)` 存在主角或石块，校验 `(x, y + 2, z)` 在界内且无任何实体/障碍占据（否则立即返回 `COLLISION_OR_OCCUPIED` 事务回滚），并将该实体随台面同步抬升至 `(x, y + 2, z)`；将 `liftStates[key] = true`；
        * `true -> false`（降落）：将 `liftStates[key] = false`，若 `(x, y + 2, z)` 存在主角或石块，校验 `(x, y + 1, z)` 无冲突后将其同步降回 `(x, y + 1, z)`；
     3. **自下而上（按 `y` 递增）结算墨玉石重力下落**：无支撑石块沿 `-y` 垂直下落直至首次遇合法支撑（含低位升降台 `y+1` 或高位升降台 `y+2`）或落出 `y < 0`；
     4. 若本轮无任何实体位移且无桥体/升降台状态变化，则收敛退出；超过 16 轮返回 `OSCILLATION_LIMIT` 回滚。
3. **统一事务回滚与可读原因码（`RejectReason`）**：
   * `'OUT_OF_BOUNDS'` → “石块将坠出箱庭”；
   * `'PLAYER_UNSUPPORTED'` → “脚下桥体将消散”；
   * `'COLLISION_OR_OCCUPIED'` → “前方受阻”（含升降台上升挤压冲突）；
   * `'OSCILLATION_LIMIT'` → “机关循环冲突，无法触发”。
4. **步数、`Undo` 快照时机与星级规则**：
   * 纯行走计 `0` 步不入撤回栈；宏交互（转 L 镜 / 转分光镜 / 推石）在**自动寻路出发前**压栈保存完整 `GameState` 快照。
   * **星级**：`moves <= parMoves` ★★★；`moves <= parMoves + 2` ★★☆；其余通关 ★☆☆。
5. **三态死局识别与异步 Worker（Phase 2A 落地）**：
   * `SolverResult` 保持三态：`status: 'solvable' | 'unsolvable' | 'unknown'`，仅 `'unsolvable'` 时弹窗提醒死局。
   * Phase 2A 新增 `src/workers/solver.worker.ts` 后台异步求解，每次请求携带递增 `requestId` 与当前 `stateHash`，返回时与最新状态哈希比对，过期响应一律丢弃；同时保留同步 `solveFromState` 供 Vitest 与 `?testMode=1` 确定性测试使用。

### 3.5 机关分阶段演进表
| 阶段 | 包含机关 | 说明 |
| :--- | :--- | :--- |
| **Phase 1（已完成）** | 光源塔、L型折光棱镜、墨玉遮光石、光藤桥、幽影桥、赤陶阶梯、终点神龛 | 已完整上线 3 关 + 3D 微缩场景 + iOS 主屏幕适配 + CI E2E 门禁 |
| **Phase 2（当前阶段）** | **T 型分光棱镜（`splitter`）**、**光感升降台（`lightLift`）** | 围绕单一轴向光路体系深化立体解谜，交付完整 **10 关** 与异步 Worker |
| **Phase 3+（待评估）** | 日晷仪（Sundial，全局斜向投影） | 引入第二套光照规则，待 10 关完整试玩与氛围音效打磨后再评估 |

---

## 4. 关卡 Schema、10 关蓝图与逐层布局图

### 4.1 关卡 JSON Schema（`LevelDefinition`，v1.4 兼容扩展）
```ts
type Dir = 'N' | 'E' | 'S' | 'W';
type PrismFacing = 0 | 1 | 2 | 3; // L-prism: 0:NE, 1:ES, 2:SW, 3:WN | Splitter: 0:N, 1:E, 2:S, 3:W
type CameraPreset = 'iso-ne' | 'iso-se' | 'iso-sw' | 'iso-nw';
type Coord3D = [number, number, number]; // [x, y, z]

interface LevelTile {
  pos: Coord3D;
  type: 'solid' | 'lightBridge' | 'shadowBridge' | 'stair' | 'lightLift';
  climbDir?: Dir; // 仅 type === 'stair' 时必填
}

interface LevelDefinition {
  id: string;
  name: string;
  subtitle?: string;
  gridSize: [number, number, number]; // [X, Y, Z]
  expectedMinMoves: number;           // Vitest 防逃课下限
  parMoves: number;                   // 三星推荐步数（parMoves >= minInteractions >= expectedMinMoves）
  initialCameraPreset?: CameraPreset; // 最佳初始观察朝向（默认 'iso-se'）
  tiles: LevelTile[];
  emitters: Array<{ id: string; pos: Coord3D; dir: Dir }>;
  prisms: Array<{ id: string; pos: Coord3D; facing: PrismFacing }>;
  splitters?: Array<{ id: string; pos: Coord3D; facing: PrismFacing }>; // Phase 2 新增（向后兼容缺省为空数组）
  blocks: Array<{ id: string; pos: Coord3D }>;
  playerStart: Coord3D;
  goal: Coord3D;
  decorations?: Array<{ pos: Coord3D; kind: 'pine' | 'lantern' | 'water' }>;
}
```

### 4.2 完整 10 关递进心流蓝图
| 关卡 | 名称 | 阶段 | 核心机制焦点 | 目标最优步数 |
| :--- | :--- | :---: | :--- | :---: |
| **L01** | 《初光》（First Light） | 1A | 点击寻路、L 镜转光、主角透光、光藤桥 | 2 步 |
| **L02** | 《借影》（Borrowed Shadow） | 1A | 原地推石（Stay）、截光凝实幽影桥 | 2 步 |
| **L03** | 《光影流转》（Chiaroscuro） | 1A | 高台多分支落石、一光双用与死局提示 | 3 步 |
| **L04** | 《一光双影》（Twin Rays） | **2A** | **T 型分光镜教学**：1 束光一分为二，同时维系两段光藤桥登顶 | 2 步 |
| **L05** | 《浮台初升》（Rising Dais） | **2A** | **光感升降台教学**：站于低位浮台转动邻镜，随台直上二层 | 2 步 |
| **L06** | 《踏光截影》（Shadow on Light） | **2B** | **规则深化**：墨玉石推上光藤桥稳立，保光藤、断后方幽影桥 | 3–5 步 |
| **L07** | 《分流合围》（Forked Garden） | **2B** | **分光 + 遮光取舍**：分光一侧亮光藤，另一侧推石拦截保幽影 | 4–6 步 |
| **L08** | 《借台搬石》（Stone Elevator） | **2B** | **升降台运石**：把底层墨玉石推上浮台抬至二层，再推入高空光路 | 4–6 步 |
| **L09** | 《升柱生影》（Pillar of Shadow） | **2B** | **台柱挡光双用**：引光升台既造高台通道，又靠立柱截光凝实幽影桥 | 5–6 步 |
| **L10** | 《枯山幻境》（Helio-Sanctuary） | **2B** | **终章综合箱庭**：分光镜 + L 镜 + 高台落石 + 光感升降台全要素交响 | 6–8 步 |

### 4.3 Phase 1（L01–L03）与 Phase 2A（L04–L05）逐层字符布局图

> **图例**：`.` 空/砂池、`#` `solid`、`L` `lightBridge`、`S` `shadowBridge`、`F` `lightLift`、`^/v/</>` `stair`、`E` 光源塔、`P` L型棱镜、`T` T型分光镜、`B` 墨玉遮光石、`@` 主角、`G` 终点神龛。

#### L01–L03（已通过 Vitest 与 Playwright 验证，保持不变）
* **L01《初光》**：`[6,3,5]`，最优 2 步；**L02《借影》**：`[7,3,5]`，最优 2 步；**L03《光影流转》**：`[8,3,5]`，最优 3 步（含 4 步踏光藤桥创意解与多处死局分支）。具体数据见 `src/levels/level01.json`–`level03.json`。

---

#### L04《一光双影》（Twin Rays — Phase 2A 分光镜教学）
* **尺寸**：`gridSize: [7, 3, 6]` | **步数**：`expectedMinMoves: 2, parMoves: 2`
* **初始参数**：`E(3,1,0) dir: S`，`T(3,1,2) facing: 3 (W)`，`P1(1,1,2) facing: 0 (NE)`，`P2(1,1,3) facing: 0 (NE)`，`@(2,1,1)`，`G(5,2,5)`
```text
[y = 0] 底层地形               [y = 1] 实体与阶梯              [y = 2] 顶层
z\x 0 1 2 3 4 5 6             z\x 0 1 2 3 4 5 6             z\x 0 1 2 3 4 5 6
 0  . . . # . . .              0  . . . E . . .              0  . . . . . . .
 1  . . # # # . .              1  . . @ . . . .              1  . . . . . . .
 2  . # # # L # .              2  . P . T . . .              2  . . . . . . .
 3  . # # # . L .              3  . P . . . . .              3  . . . . . . .
 4  . . . . . # .              4  . . . . . v .              4  . . . . . . .
 5  . . . . . # .              5  . . . . . # .              5  . . . . . G .
```
*(阶梯 `v` 位于 `(5,1,4)`，`climbDir: 'S'`，低位入口 `(5,1,3)` 在 `L2(5,0,3)` 上，高位入口 `(5,2,5)` 即终点 `G`。)*
* **手算验证**：
  1. 开局 `E(3,1,0)` 向南射入 `T(3,1,2)[W]` 北侧翼，折向西击中 `P1(1,1,2)[NE]` 后折向北（开局即可直观看到分光镜的侧翼折光）。
  2. **第 1 步**：顺时针旋转 `T` 1 次（`W -> N`），光束从正中北口射入并**一分为二**：东路点亮 `L1(4,0,2)`，西路仍击中 `P1`。
  3. **第 2 步**：顺时针旋转 `P1` 1 次（`NE -> ES`），西路转南射入 `P2(1,1,3)[NE]`，再向东贯穿 `z=3` 点亮 `L2(5,0,3)`！
  4. 主角沿 `(4,1,1) -> L1(4,1,2) -> (5,1,2) -> L2(5,1,3) -> stair(5,1,4) -> G(5,2,5)` 通关。因 `(4,0,3)` 为空且过 `L1` 后无法回头调 `T`，两桥必须同时点亮，严格最优 **2 步**。

---

#### L05《浮台初升》（Rising Dais — Phase 2A 光感升降台教学）
* **尺寸**：`gridSize: [7, 3, 5]` | **步数**：`expectedMinMoves: 2, parMoves: 2`
* **初始参数**：`E(2,1,0) dir: S`，`P(2,1,2) facing: 2 (SW)`，`F(3,0,2)`（`lightLift`），`@(1,1,3)`，`G(5,2,2)`
```text
[y = 0] 底层地形               [y = 1] 实体与二层台座            [y = 2] 二层高台与终点
z\x 0 1 2 3 4 5 6             z\x 0 1 2 3 4 5 6               z\x 0 1 2 3 4 5 6
 0  . . # . . . .              0  . . E . . . .                0  . . . . . . .
 1  . # # . . . .              1  . . . . . . .                1  . . . . . . .
 2  . # # F # # .              2  . . P . # # .                2  . . . . . G .
 3  . # # # . . .              3  . @ . . . . .                3  . . . . . . .
 4  . . . . . . .              4  . . . . . . .                4  . . . . . . .
```
* **手算验证**：
  1. 开局无任何阶梯，通往二层 `G(5,2,2)` 的唯一通道是光感升降台 `F(3,0,2)`。
  2. **第 1 步**：旋转 `P(2,1,2)` 1 次（`SW -> WN`），光束折向西（演示折光，升降台仍低位）。
  3. **第 2 步（站台随升）**：玩家点击 `P` 时，因站在 `F(3,1,2)` 与站在其他邻格会落入**不同连通分量**，游戏自动在地面亮起候选绿环引导玩家站上浮台 `(3,1,2)`；旋转 `P`（`WN -> NE`）后光束向东射入 `(3,1,2)`，`F` 升至高位并连带托举主角升至 `(3,2,2)`！
  4. 主角沿 `(3,2,2) -> (4,2,2) -> G(5,2,2)` 通关。严格最优 **2 步**（若误在地面转镜导致空台升起，再转镜即可降回重试，无死锁）。

---

## 5. 软件架构、完备求解器与自动化验收

### 5.1 核心模块与新增文件（Phase 2 扩展）
* `src/core/`：扩展 `types.ts`（`SplitterDef`、`lightLift`、`liftStates`、`rotateSplitter` 动作）、`grid.ts`（升降台低/高位支撑与柱体占位）、`optics.ts`（T 型分光表 + 16 轮不动点升降搬运/挤压/振荡回滚）、`engine.ts`（`validateLevel` 升降台净空校验 + 分光镜交互）、`solver.ts`（将 `splitterFacings` 与 `liftStates` 纳入规范键，全站位展开 `rotateSplitter`）。
* `src/workers/solver.worker.ts`（Phase 2A 新增）：后台异步执行 `solveFromState`，消息协议强制带 `{ requestId, stateHash }`，过期结果丢弃；`?testMode=1` 与单测环境继续支持同步直调以保确定性。
* `src/scene/`：在 `InteractiveLayer.tsx` 中新增 `SplitterMesh`（双面楔形分光璃 + 三向刻度 + 顺时针提示）与 `LightLiftMesh`（底座 + 发光伸缩柱 + 平滑垂直插值动画，同步带动其上 `PlayerAvatar` / `InkstoneBlockMesh` 垂直过渡）；`DioramaBoard.tsx` 支持低位升降台受光光斑与顶面拾取。
* `src/debug/`：`Debug2DView.tsx` 与 `LevelEditorPanel.tsx` 同步支持显示、试玩和涂抹 `splitter` 与 `lightLift`。

### 5.2 自动化验收抓手与 CI 门禁
* 保持 `window.__GAME_DEBUG__` 仅在 DEV / `?debug=1` / `?testMode=1` 挂载，支持 `waitForIdle()`、`setDeterministicMode(true)` 与 `applyDebugSolutionStep()`（兼容 `rotateSplitter`）。
* `.github/workflows/deploy.yml` 强制执行全套门禁：`typecheck` → `lint` → `test` → `build` → `check:bundle`（`<= 300 KB gzip`）→ `test:e2e`（Playwright SwiftShader WebGL），全部绿灯后自动发布 GitHub Pages。

---

## 6. 务实推进顺序与分阶段里程碑

### Phase 1A & Phase 1B（✅ 已完成并上线）
* 已完成纯 TS 内核、完备三态 BFS 验关、L01–L03、2D 调试/编辑器、3D 正交微缩箱庭、iOS 主屏幕安全区与单手 HUD、`localStorage` 关卡记忆 + `version.json` 非侵入式更新胶囊、真实首屏包体校验（`<= 300 KB gzip`）与 GitHub Actions 全量 Playwright E2E 自动部署门禁。

### Phase 2A：新机关内核（分光镜 + 升降台）、异步 Worker 与 L04–L05（✅ 已完成并上线）
**目标**：把两大新机关的纯逻辑、异步求解器、3D 表现、2D 编辑器与两关精雕教学关（L04、L05）完整跑通并上线验证。
* **`src/core/` 与单测**：落地 `splitter` 与 `lightLift` 全部规则、校验、不动点升降/搬运/挤压/振荡回滚、三态全站位 BFS，补齐对应单元测试与 `level04.json`、`level05.json` 验关门禁。
* **异步 Worker**：落地 `src/workers/solver.worker.ts`（`{ requestId, stateHash }` 防过期），在 `useGameStore.ts` 中平滑接入（`?testMode=1` 保同步确定性）。
* **3D / 2D 表现与 E2E**：完成分光镜与光感升降台程序化低模及垂直载物动画、更新 2D 编辑器、扩展 Playwright E2E 覆盖 L01–L05 初始态与通关态截图及真实触控点击。
* **Phase 2A 完成定义（DoD）**：全量本地与 CI 门禁绿灯（含 `check:bundle <= 300 KB gzip` 与 L01–L05 Playwright E2E 绿灯），GitHub Pages 上线可真机试玩 L01–L05。

### Phase 2B：补齐 L06–L10 完整 10 关与选关交互升级（✅ 已完成并上线）
**目标**：完成 L06–L10 五个高阶创意关卡，形成完整 10 关递进体验。
* **5 个高阶关卡**：交付 `level06.json`（踏光截影）、`level07.json`（分流合围）、`level08.json`（借台搬石）、`level09.json`（升柱生影）、`level10.json`（枯山幻境），逐关经 Vitest 完备 BFS 验证（单关 `< 200ms`，防逃课下限与多分支死局覆盖）。
* **选关抽屉体验升级**：适配 10 关规模（iOS 竖屏顺滑滚动、章节分组与总星数统计，如 `★ 18 / 30`）。
* **DoD**：10 关全部通过 Vitest 验关门禁与 Playwright 确定性截图巡检，首屏 JS gzip `<= 300 KB`。

### Phase 3A & Phase 3B：枯山水氛围精修、Web Audio 五声音阶与 `vite-plugin-pwa` 离线支持（✅ 已完成，v1.0 终版收官）
**目标**：打磨“可把玩的微缩手办”视听细节与真机离线体验。
* **Phase 3A（✅ 已完成）**：白砂同心耙纹升级、浅青水池微波动效、折光金尘 `InstancedMesh` 粒子、桥体/浮台 Spring 动效、通关镜头环绕特写；纯 Web Audio API 五声音阶实时合成器（适配 iOS 首次触摸解锁 `AudioContext` 与顶部安全区一键静音持久化）。
* **Phase 3B（✅ 已完成）**：接入 `vite-plugin-pwa`（`registerType: 'prompt'`、`injectRegister: null`、`manifest: false`、Workbox `cacheId: 'helio-terrarium'` 隔离缓存、`version.json` 排除预缓存并走 `NetworkOnly`、`navigateFallback: 'index.html'`），与 `useAppUpdate.ts` 双信号合一驱动非侵入式更新胶囊、前台恢复主动 `registration.update()` 及离线友好反馈。

### v1.1 质感与体验溢价包（方向 C，✅ 已完成并上线）
**目标**：在不改动 `src/core/` 既有解谜契约、零外部贴图/音频资产、首屏 JS `<= 300 KB gzip` 前提下，全面提升首次开启仪式感、触控思考体验与昼夜质感。
* **长按光路预演**：`src/core/optics.ts` 新增无副作用 `previewNextRotation`；`useLongPressPreview` 在棱镜/分光镜上实现 300ms 三态防冲突手势（`>= 8px` 拖动或双指缩放即时取消，触发预演后松手抑制误转）；`BeamRenderer.tsx` 以低 draw-call `InstancedMesh` 虚线光带 + 桥体/升降台变化轮廓环呈现，配 `playPreview()` 轻柔提示音与非遮挡 HUD 胶囊。
* **三套昼夜光影皮肤**：`src/scene/themes.ts` 提供「白昼枯山（`day`，像素级保持 v1.0 基线）」「暮色灯影（`dusk`）」「月夜霜庭（`night`）」，复用程序化白砂纹理并同步 `body` 背景、`--bg-washi` 与 `<meta name="theme-color">`，支持 `helio-terrarium:theme` 持久化（`?testMode=1` 锁定 `day`），提供顶部图标按钮与选关抽屉三段式切换。
* **禅意开屏封面态**：直接打包 `src/ui/ZenCover.tsx`，冷启动展示实时 3D 箱庭缓绕、进度徽章与皮肤/静音快捷切换，点击「入庭解谜 / 继续」同步解锁 iOS Web Audio 并平滑归位镜头；`?testMode=1`、`?debug=1` 与更新重载（`_v` 标记 `sessionStorage`）自动跳过封面。
* **通关最佳步数纪录**：新增向后兼容 `helio-terrarium:best-moves` 持久化；`WinModal` 展示「本次 X 步 · 最佳 Y 步」与「新纪录」「最优解」徽章；选关抽屉头部新增已通关数，关卡卡片展示紧凑最佳步数。
* **后续 v1.3+ 扩展备选**：日晷仪（Sundial，旋转全局入射光方向）保留为后续扩展机制备选。

### v1.2 第四章「垂光秘境」与 15 关完整心流（v1.2A + v1.2B，✅ 已完成并上线）
**目标**：在不破坏既有 10 关数学契约与首屏包体预算的前提下，引入纵轴 `+Y`/`-Y` 垂光传播与仰天/俯地竖直折光镜，交付第四章「垂光秘境」L11–L15 五道立体谜题。
* **v1.2A（✅ 已完成）**：6 向光学内核（`verticalPrism` `up`/`down` 反射表、垂光井穿透桥体且不标亮实心基底）、懒加载 3D `VerticalPrismMesh`、四章节选关抽屉与 L11《垂光初现》（3 步）、L12《天光落井》（4 步）。
* **v1.2B（✅ 已完成）**：不改动 `src/core/` 核心规则，交付后三关高阶立体谜题——L13《双层分光》（5 步，1F T 型分光 1 分 2 / 侧翼单出切换 + 2F 墨玉石与垂光井联动）、L14《叠台断流》（6 步，光感升降台举石截断孤立 2F 横光与下游垂光井 + 误推死局检测）、L15《枯山通天塔》（7 步，用满 `y=1/2/3` 三层亭台串联全部机关登顶 3F 朱红鸟居）；扩展 Vitest 与 Playwright E2E 门禁全量覆盖 L01–L15 及 45 星四章选关抽屉。

### UX 体验与移动端省电渲染升级（批次 1 & 2，✅ 已完成并上线）
* **UX 批次 1（新手引导与界面动线）**：新增 L01/L02 非阻塞轻引导与新机制卡片、上下分栏式 `ZenCover`、通关 1200ms 延迟底部抽屉与两段式免费/步法提示体系。
* **UX 批次 2（3D 视觉辨识度 + 紧凑取景 + 低发热渲染）**：白昼光束着色器零额外 Draw Call 叠加深琥珀焦糖墨线外描边；折纸灯灵比例放大 12% 并叠加高对比双细圆形脚下定位环；彻底拉开光源塔（朱红暖金冠顶）、L 棱镜（晴青琉璃+浅雅黄铜）、T 分光镜（清透紫晶+顶面发光 T 槽盖板）与仰天/俯地竖直折光镜（冰青白发光定位环+斜镜高光带）色相与剪影；正交镜头改为按可交互实体包围盒取景（`390×844` 下 L15 线性放大 ~16%、放宽双指 `maxZoom` 至 2.85×），新增 `debugBridge.getInteractiveScreenBounds()` 与 L15 四视角防裁切 E2E 门禁；落地 `preserveDrawingBuffer` 仅测试态开启、`shadowMap.autoUpdate = false` 按需更新阴影贴图、`frameloop="demand"` 交互 60fps / 静止 1.8s 后降频 22–24fps 与 `visibilitychange` 后台暂停渲染。

### v1.3 第五章「玄机巧构」与 20 关高阶涌现战役（L16–L20，✅ 已完成并上线）
**目标**：零新增机关类型、零改动既有光学规则体系，在严格保持 L01–L15 零回归与首屏 JS `<= 300 KB gzip` 前提下，挖掘 5 个高阶涌现玩法，完成全量 5 章 20 关（60 星）战役与门禁升级。
* **内核边界核查与单测补强**：核查 `src/core/optics.ts` 16 轮不动点落石结算已完整支持“失稳石块穿过熄灭的 `y=2` 虚态光藤桥落停 `y=1`、禁止落停虚态桥格内回滚”与“双墨玉石自下而上结算、防重叠回滚及 `canonicalStateKey` 排序去重”（零逻辑改动），在 `tests/core/optics.test.ts` 补齐专项单测。
* **第五章「玄机巧构」五关交付**：L16《降台渡石》（6 步，高位光感浮台反向载石降落至 `y=1` + 诱饵死角检测）、L17《撤桥落玉》（5 步，点亮并熄灭 `y=2` 光藤桥作活板门令墨玉石垂直坠入封闭 `y=1` 光廊）、L18《侧翼合流》（5 步，两垂直光源交汇中央 T 分光镜，由 1 分 2 切至侧翼单出注入垂光井并凝实终点幽影桥）、L19《双台垂渡》（6 步，单棱镜互斥驱动西侧水平浮台与东侧 `-Y` 垂光浮台，借灯灵透光乘东台登顶且放石触发 `OSCILLATION_LIMIT` 回滚）、L20《双璧贯霄》（8 步，全作首次双墨玉石协同，串联全机关登顶 `y=3` 鸟居且 BFS `< 200ms`）。
* **UI 与门禁升级**：`LevelDrawerModal.tsx` 新增第五章「玄机巧构」（L16–L20），动态总星数 `60` / 总关数 `20` 与 L20 收官结算无硬编码；Vitest 求解门禁覆盖 L01–L20 全量 + L16–L20 专属防逃课断言；Playwright E2E 扩展至 L01–L20 全量截图校验、5 章 20 关抽屉校验及 L15/L20 `390×844` 四视角防裁切门禁。

### v1.4 第六章「游镜禅庭」与独立终章《万象归禅》（L21–L26，26 关 / 78 星完整终版，✅ 已完成并上线）
**目标**：引入可推动双面 45° 游镜石（`mirrorSlash` / `mirrorBackslash`），交付第六章五关（L21–L25）与独立终章压轴关 L26《万象归禅》（含零包体“日蚀星夜 → 鎏金破晓”天象渐变、庆典金尘微粒与加长版五声音阶铜钵终曲），严守全 26 关单关 BFS `< 200ms` 与首屏 JS `<= 300 KB gzip`。
* **v1.4A（游镜石内核 + L21–L22）**：在 `src/core/` 扩展 `BlockKind`（`inkstone` | `mirrorSlash` | `mirrorBackslash`）双面 45° 水平反射与先标亮规则；新增 `InkstoneBlock.tsx` 玉雕斜脊反射镜块渲染与清脆玉石滑擦音效；交付 L21《初移玉镜》（4 步）与 L22《一石两面》（5 步）及 L21 首次游镜石提示卡。
* **v1.4B（L23–L25 高阶游镜 + L26《万象归禅》终章收官）**：
  * 第六章后三关：L23《踏光转折》（5 步，游镜石稳立光藤桥一格三效）、L24《升镜接霄》（7 步，升降台运镜至 `y=2` 无固定棱镜拦截高空孤立光束）、L25《玉墨双契》（8 步，1 墨玉石 + 1 游镜石隔离走廊协同防照融幽影桥）。
  * 独立终章 L26《万象归禅》（`isFinale: true`，`8×4×7` 三层对称悬浮禅塔，10 步最优解 / 315 状态 / `< 200ms` BFS，集结全作 9 类机关并在通关时点亮 19 道三层立体金色光网）；复用 `WashiSkyBackdrop.tsx` 着色器实现“日蚀金环星夜 → 1.8s 鎏金破晓”渐变，配合高位缓绕相机、`AtmosphereParticles.tsx` 庆典金尘与 `synth.ts` `playFinaleWin()` 铜钵五声音阶终曲（`?testMode=1` 冻结 `t=0`、锁定 `day`、零延迟弹窗）。
  * 选关抽屉升级为 7 章 26 关（78 星，独立鎏金「终章 · 万象归禅」），L25 通关按钮展示「开启终章 · 万象归禅」，L26 通关 1.8s 后滑出终章收官致谢弹窗；Vitest 与 Playwright E2E 完整覆盖 L01–L26。

### v1.5 终章三幕与「合塔显莲华」终极演出（Phase A + Phase B，28 关 / 84 星，✅ 已完成并上线）
**目标**：以《终章三幕与「合塔显莲华」扩展计划（`docs/plan-finale-trilogy.md` v1.6）》为蓝本，在零新增核心规则、首屏 JS `<= 300 KB gzip` 与 `CameraRig` 唯一写入者前提下，将终章扩展为三幕独立计星并交付「三层合塔 → 90° 淡砖万花筒显莲华」正式版演出。
* **Phase A（v1.5A）**：新增终章·一 `level26a`《破镜开基》（6 步）与终章·二 `level26b`《垂光接霄》（7 步），保留 `level26`《万象归禅》一格不动，全作扩展至 **28 关 / 84 星**；在 `src/core/types.ts` 拆分 `isFinale` 与 `isGrandFinale`，新增单幕通关金光柱 `FinaleBeamPillar.tsx`，升级 `bgm.ts` 使三幕无缝共播 `'finale'` 乐章，选关抽屉升级为三枚塔灯进度。
* **Phase B（v1.5B，基于锁定 B0 参数落地）**：
  * **唯一相机写入者与 `FinalePhase` 状态机**：抽离独立 `CameraRig.tsx` + `finaleCamera.ts` + 极简 `finaleVisualState.ts`，彻底取消旧 `FINALE_WIN_POLAR_ANGLE = 0.84` 环绕避免拉扯，`GameCanvas.tsx` 压至 `< 10 KB`；落地 `idle / tower / rising / bloom / showcase / hidden` 状态机，与普通 `WinModal` 严格互斥，支持 `prefers-reduced-motion` 直达定格与 `< 6°` 单向松手磁吸（防黏手）。
  * **懒加载三层合塔与三色漆器万花筒莲华**：新增独立懒加载 `FinaleLotusScene.tsx` + `FinaleBeamRenderer.tsx` + `finaleSolutions.ts`（静态三幕最优解确定性回放 + Vitest 防失效门禁），在 `level26` 进入时空闲预热且严格不进入首屏 `modulepreload`；锁定 B0 基线参数（层间 `1.12× / 0°`、`1.01× / +45°`、`0.84× / 0°`；三色 `NormalBlending` 琥珀金/青瓷月白/鸟居朱砂主径 `0.112/0.102/0.098`；主路径 `1.0/1.0×` vs 映像 `0.42/0.74×` + `r < 0.95` 衰减 + 中轴金柱顶视双环莲心印；`level26b` 2 处与 `level26` 3 处垂直光井环节点 `0.96/0.70`；方案 C 鎏金破晓外缘过渡至中心深黛镜池 + 双层尖瓣 8 瓣浮光 `sharpness = 1.24`；正顶 `polar = 0.02, zoom = 31.8, brickOpacity = 0.04`）。
  * **交互与验收**：新增懒加载 `FinaleShowcaseOverlay.tsx`（1s 后「跳过」、底部无遮挡收官栏 `X/28` 与 `Y/84`、「藏界面留影」角落弱可见还原按钮 + 短按恢复），通关终章·三即解锁抽屉「重赏莲华」入口；`debugBridge.ts` 与 Playwright E2E 补齐 `35° 合塔` 与 `90° 莲华` 双定格态截图验收。

---

## 7. 审阅决策记录（v1.9 终版）

- [x] **Phase 1 收官基线**：已完成自动更新不踢回 L01（持久化当前关 + 取消静默重载）、390px 竖屏镜头拉近、正式版隐藏调试入口与调试桥、真实首屏包体门禁（`<= 300 KB gzip`）、Playwright E2E 进 CI 及 `README.md` 重写。
- [x] **Phase 2 机关契约锁定与 10 关落地**：`splitter` 采用 4 朝向双面楔形 T 型分光表；`lightLift` 采用同层 `(x, y+1, z)` 感光、高位立柱“先标亮后阻断”实现自稳与挡光双用，并严格纳入 16 轮不动点载物搬运、挤压/振荡回滚及 `solver.ts` 规范键；Phase 2A/2B 完成 L04–L10 全 10 关与三章节选关抽屉。
- [x] **Phase 3A/3B v1.0 终版收官**：完成程序化五声音阶合成器与枯山水氛围精修（3A）以及 `vite-plugin-pwa` 安全离线缓存与双信号更新融合（3B）。
- [x] **v1.1 质感与体验溢价包落地**：完成长按 300ms 虚线光路预演、三套昼夜光影皮肤与状态栏同步、禅意开屏封面态（含更新重载一次跳过）与最佳步数纪录。
- [x] **v1.2 第四章「垂光秘境」15 关收官**：落地 6 向光学与 `verticalPrism`（`up`/`down`）垂光井体系，交付 L11–L15 五关高阶立体谜题（含 3 层通天塔终局），全量 15 关单关 BFS `< 200ms`、45 星四章选关与 SwiftShader WebGL E2E 绿灯；日晷仪（Sundial）保留为后续扩展备选。
- [x] **UX 体验与省电渲染升级（批次 1 & 2）**：完成分栏开屏、非阻塞新手引导、两段式提示、白昼光束墨线描边、灯灵双环定位、四类机关色相/剪影分流、可交互区紧凑取景（L15 四视角防裁切 E2E）及移动端按需阴影与静止自适应降帧调度器。
- [x] **v1.3 第五章「玄机巧构」20 关收官**：零新机关、零光学规则改动下交付 L16–L20 五道高阶涌现关卡（降台渡石、撤桥落玉、侧翼合流、双台垂渡、双璧贯霄双石终局），全量 20 关单关 BFS `< 200ms`、60 星五章选关、L15/L20 `390×844` 四视角防裁切与全量 20 关 SwiftShader WebGL E2E 绿灯。
- [x] **v1.4 第六章「游镜禅庭」与终章《万象归禅》26 关 / 78 星全作收官**：新增双面 45° 游镜石（`mirrorSlash`/`mirrorBackslash`），交付 L21–L25 与独立终章压轴关 L26《万象归禅》（10 步 / 19 光束三层立体光网 + 日蚀破晓天象 + 铜钵五声音阶终曲），全 26 关单关 BFS `< 200ms`、首屏 JS `<= 300 KB gzip` 与 SwiftShader WebGL E2E 全绿。
- [x] **v1.5 终章三幕与「合塔显莲华」正式版（28 关 / 84 星）**：交付终章·一/二/三三幕断点战役与懒加载三层合塔 → 90° 淡砖三色漆器 4 重万花筒莲华演出，严格守住 `CameraRig` 唯一相机写入者、`GameCanvas.tsx <= 30 KB`、首屏 JS `<= 300 KB gzip`、静态解防失效单测与双定格态 E2E 全绿。
