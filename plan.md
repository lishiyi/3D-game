# 《棱镜枯山水》（Helio-Terrarium）项目设计开发计划（plan.md）

> **文档状态**：已修订（v1.3，聚焦 iOS 主屏幕模式，吸收三轮架构、契约、玩法与排期评审意见）  
> **目标平台**：**iOS 手机主屏幕模式（Safari 添加至主屏幕 / Standalone PWA）为核心优先平台**，兼顾桌面端与 Android，GitHub Pages 纯静态托管  
> **核心定位**：日式枯山水 × 极简几何微缩箱庭 × 离散 3D 光影实体化寻路解谜  

---

## 1. 项目愿景与核心约束

### 1.1 游戏概念
玩家以“俯瞰微缩盆景手办”的视角，360° 旋转悬浮于和纸留白空间中的立体枯山水箱庭。通过点击地块引导主角（**折纸灯灵**）自动 3D 寻路，并交互旋转**折光棱镜**、推动**墨玉遮光石**（含高台推落），动态编织轴向光路与阴影区域——让**光藤桥**见光凝实、**幽影桥**借影成型，最终抵达终点神龛。

### 1.2 技术与工程约束
| 维度 | 约束规范 |
| :--- | :--- |
| **前端与 3D 栈** | `Vite + React + TypeScript + Tailwind CSS + Three.js + @react-three/fiber + @react-three/drei + Zustand + Vitest + Playwright` |
| **静态部署与精简构建** | GitHub Pages 纯静态托管（无后端、无 `COOP/COEP` 响应头），Vite 配置 `base: './'` 相对路径加载；**Phase 1 不手写 Service Worker**（零外部资产阶段依赖 Vite 哈希文件名即可，辅以 `vite:preloadError` 捕获发版后旧页加载旧 chunk 404 并一键刷新）；离线缓存后置至 Phase 3 使用 `vite-plugin-pwa` 并强制加项目名缓存前缀（如 `helio-terrarium-`）防同账号 GitHub Pages 源污染 |
| **首屏包体预算** | 限制**首屏实际加载 JS 的 gzip 总量**（按 `dist/index.html` 引用的首屏 chunk 统计，排除懒加载 chunk）：Phase 1A `< 100 KB gzip`，Phase 1B（含 Three/R3F）`<= 300 KB gzip`（原 280 KB，因 React 19 + R3F + 精简 `three-slim` 真实首屏约 278 KB，上调至 300 KB 为 Phase 2 保留余量）；仅对开发态面板（`Debug2DView` / `DebugPanel`）按需懒加载，`WinModal` 等小组件直接打包不拆分 |
| **iOS 主屏幕模式适配** | 配置 `manifest.webmanifest`（`display: standalone`）、`apple-mobile-web-app-capable`、`viewport-fit=cover` 与 `apple-touch-icon`；HUD 适配 `env(safe-area-inset-*)` 避开灵动岛与底部 Home 条；画布禁用橡皮筋回弹、双击放大与长按弹窗（`touch-action: none`、`-webkit-user-select: none`、`-webkit-touch-callout: none`）；WebGL `dpr` 锁定 `[1, 2]` 兼顾清晰度与 iOS 散热 |
| **架构解耦原则** | `src/core/` 为 **100% 纯 TypeScript 逻辑层**（严禁引入 Three.js / React / DOM API）；`src/scene/` 与 `src/ui/` 仅消费状态并执行平滑插值动画 |
| **无重型物理引擎** | 全离散 3D 整数网格状态机 + 渲染层 Lerp / Spring 插值，零穿模、零 WASM 体积负担 |
| **零外部资产起步** | 全部几何体由 Three.js 基础体素程序化拼接，枯山水砂纹通过 Canvas 程序化生成，音效通过 Web Audio API 实时合成 |
| **数学级验关门禁** | 所有关卡为纯 JSON 数据，内置完备三态宏动作 BFS 求解器（`solver.ts`），经 Vitest 自动验证 **100% 可解、`parMoves >= minInteractions >= expectedMinMoves`、无死循环光路** |
| **确定性自动化验收** | 暴露 `window.__GAME_DEBUG__`（含 `waitForIdle()` 与冻结时钟/固定 DPR 的 `?testMode=1` 确定性测试模式）；Playwright（SwiftShader WebGL）同时覆盖**全关截图验收**与**至少 1 条真实点击/触摸通关 E2E** |

---

## 2. 视觉美学、可读性与程序化资产规范

### 2.1 色盘与程序化材质表
| 元素 | 程序化几何构成 | 主色值（Hex） | 视觉与材质特征 |
| :--- | :--- | :--- | :--- |
| **环境背景与浮岛底座** | 斜切倒角悬空方台底座 | 背景 `#EDE8DF`（和纸米白）<br>底座 `#3A3D42`（玄武岩灰） | 柔和线性雾 + 浮岛悬空感，聚焦中央箱庭 |
| **石膏建筑块（Solid）** | 微倒角 `BoxGeometry` | `#F4F1EA`（素白） / `#D8CFC2`（暖砂） | `roughness: 0.85, metalness: 0.05`，接收低对比柔和环境阴影 |
| **枯山水砂池（Void/Sand）** | 底层平面 + Canvas 同心波纹贴图 | `#E3DDD1`（白砂） / `#7BA7A3`（浅青水池） | 不可行走，作为盆景底衬 |
| **赤陶阶梯（Stair）** | 3 级实体台阶组合体 | `#C86D51`（朱砂陶土） | 高辨识度视觉锚点，一眼辨识跨层上下通道 |
| **折光棱镜（Prism）** | 切面琉璃晶柱 + 黄铜圆盘底座 + 深色背挡板 | `#7FE7DC`（晴青琉璃） / `#C5A059`（黄铜） / `#4A4238`（背板） | 半透明发光折射面 + 明显背挡板，清晰传达当前可反射的两个开口方向 |
| **墨玉遮光石（Block）** | 带凹槽握柄刻痕的深色立方体 | `#2B303A`（墨黑石） | 哑光厚重质感，高明暗对比度，一眼识别“可推动且挡光” |
| **光藤桥（LightBridge）** | 细框支架 + 悬浮薄板 + 四角基座 | 实态 `#F6C667`（暖金）<br>虚态描边 `#8C5A2B`（深琥珀棕） | **实态**：不透明暖金发光板；<br>**虚态**：**高对比度深琥珀棕虚线描边框架 + 微暖金底面（`opacity: 0.25`）+ 四角铆钉基座**，避免在浅砂背景上消失 |
| **幽影桥（ShadowBridge）** | 细框支架 + 悬浮薄板 + 四角基座 | 实态 `#4B5C8F`（暮靛）<br>虚态描边 `#2C3A63`（深靛蓝） | **实态**：深靛实体板；<br>**虚态**：**深靛蓝虚线描边框架 + 极淡底面（`opacity: 0.16`）+ 受光灼散微光效** |
| **主角（折纸灯灵）** | 尖顶折纸斗篷 + 内部悬浮菱形灯芯 | `#FFF9EC`（象牙白） / `#FFBE55`（灯芯） | 轻盈微幅上下浮沉动画；世界观设定**光束可穿透灯灵身体** |
| **终点神龛（Goal）** | 迷你朱红鸟居 / 发光莲台 | `#D95B43`（朱红） / `#FFE49E`（圣光） | 柔和呼吸光效，指示最终目标 |
| **盆景景致点缀** | 低模叠层几何松树、小石灯笼 | `#5B7A5E`（松绿） | 仅放置于外围不可通行装饰格，不遮挡操作视界 |

### 2.2 逻辑光照与环境阴影的视觉解耦（关键可读性规范）
1. **压低环境阴影对比度**：主平行光（`DirectionalLight`）配合偏亮的半球光（`HemisphereLight`），使建筑阴影呈柔和暖灰，仅承担立体空间层次感。
2. **明确的地面受光印记（Lit Floor Decal）**：凡属于逻辑层 `litCoords` 的可站立地面与桥体正上方，均在地面叠加清晰的**暖金色发光光斑/方框纹样（`#F6C667` 填充 + `#B87A28` 深琥珀细内描边）**，确保在 `#F4F1EA` 素白建筑块上具备高明度边界对比。
3. **直观语义约定**：玩家无需区分太阳阴影，只需看**“有金色光束与地面光斑 = 受光（光藤实、幽影虚）；无光束无光斑 = 断光（幽影实、光藤虚）”**。

### 2.3 镜头、iOS 单手 HUD 与程序化音效
* **镜头系统**：`OrthographicCamera`（等轴测俯角约 $35.26^\circ$），支持 360° 水平阻尼旋转与有限缩放；**依据关卡 `gridSize` 包围球与视口短边（优先适配 iOS 竖屏窄宽比）自适应计算初始 `zoom`**，并配置安全 `near` 裁剪面防止旋转切边。
* **iOS 竖屏拇指操作栏**：顶部安全区下方展示极简关名与交互步数/星级目标；底部安全区上方设置单手拇指易触达的悬浮按钮栏：**撤回、重置、提示、向左/右快转 90°、选关**（桌面端同时支持 `Z / R / Q / E` 快捷键）。
* **Web Audio API 实时合成（Phase 3 完整接入）**：五声音阶（C/D/E/G/A）木琴脚步、玻璃风铃转镜、低频石块推擦、光藤泛音/幽影铜钵、通关风铃和弦，首次触摸自动解锁 iOS Safari `AudioContext`。

---

## 3. 核心机制与确定性规则（`src/core/` 数学契约）

所有规则严格定义在右手 Y-Up 整数三维网格 `(x, y, z)` 上（`x` 向东递增、`y` 向上递增、`z` 向南递增）。

### 3.1 坐标系、方向与阶梯规则
* 四向水平单位向量：`N: (0, 0, -1)`、`E: (1, 0, 0)`、`S: (0, 0, 1)`、`W: (-1, 0, 0)`。
* **静态格与行走格分层**：
  * 静态地形块（`solid`、`lightBridge`、`shadowBridge`）占据 `(x, y, z)`；站在其上的实体（主角、棱镜、遮光石、光源塔、终点）占据正上方行走格 `(x, y + 1, z)`。
* **阶梯（`stair`）严格定义**：
  * 放置于 `(x, y, z)` 且带爬升朝向 `climbDir = (dx, 0, dz)` 的赤陶阶梯：
    * **同格自支撑、顶面无支撑**：主角处于 `(x, y, z)` 时视为合法稳固站立，不依赖 `(x, y - 1, z)`（同时 `validateLevel` 校验 `(x, y - 1, z)` 为 `solid` 底座承托）；阶梯**不为正上方 `(x, y + 1, z)` 提供顶面站立支撑**（`y + 1` 层光束可正常穿过阶梯上方空域）；
    * **出入口静态校验契约（消除 L01 歧义）**：低位出入口 `(x - dx, y, z - dz)` 与高位出入口 `(x + dx, y + 1, z + dz)` 在 `validateLevel` 中要求正下方为**“潜在可支撑地形”**——即 **`solid`、`lightBridge`、`shadowBridge`（无论初始实虚态）均通过静态校验**，但**禁止**两段阶梯在无水平过渡格的情况下直接首尾相接；运行时能否步入由 `deriveWorld` 实时判定；
    * **通行与光学限制**：仅允许沿 `±climbDir` 双向通行，严禁侧面切入；阶梯阻断同层 `y` 光束，禁止推石入内或放置静态机关。

### 3.2 实体占据、支撑与碰撞矩阵（完备契约）
| 格内对象 | 主角可进入？ | 石块可推入/落入？ | 可支撑主角站立其上？ | 可支撑石块站立其上？ | 对同层光束影响 |
| :--- | :---: | :---: | :---: | :---: | :--- |
| **`solid`（建筑块）** | ❌ | ❌ | ✅ | ✅ | 先标亮，后阻断 |
| **`lightBridge` / `shadowBridge`（实态）** | ❌（保留机关体积） | ❌（保留机关体积） | ✅ | ✅ | 先标亮，后阻断 |
| **`lightBridge` / `shadowBridge`（虚态）** | ❌（**禁止进入，防凝实穿模**） | ❌（**禁止停驻，防凝实穿模**） | ❌ | ❌ | 穿透 |
| **`stair`（赤陶阶梯）** | ✅（仅沿 `±climbDir`） | ❌ | 仅同格自支撑（顶面 `y+1` ❌） | ❌ | 先标亮，后阻断 |
| **`emitter`（光源塔）** | ❌ | ❌ | ❌ | ❌ | 对射入光束先标亮后阻断（发射自 `pos + dir` 起步） |
| **`prism`（折光棱镜）** | ❌ | ❌ | ❌ | ❌ | 先标亮，按反射表折射或背板阻断 |
| **`block`（墨玉遮光石）** | ❌ | ❌（禁止叠放/砸中） | ❌（主角不可踩石块） | ❌（禁止叠放） | 先标亮，后阻断 |
| **`goal`（终点神龛）** | ✅（进入即通关） | ❌（禁止堵住终点） | 依赖下方永久 `solid` | ❌ | 穿透 |
| **`player`（折纸灯灵）** | — | ❌（禁止砸中主角） | — | — | **穿透（不挡光）** |

> **静态校验补充（`validateLevel`）**：
> 1. **虚态桥保留体积**：主角不得步入，石块不得水平推入或从高处落停于桥格内（彻底穿过悬空虚态桥落到下方合法空闲支撑面则允许）。
> 2. **静态机关永久支撑**：Phase 1 中 `emitter`、`prism`、`goal` 与 `stair` 正下方必须为永久 `solid`；外围 `decorations` 严禁越界或与任何 `tiles`/实体重叠。

### 3.3 光束传播与 4 朝向 L 型棱镜反射表
1. **先照亮、后阻断**：光束沿水平层 `y` 步进进入格 `p` 时，**先将 `p` 加入 `litCoords`**，再依据 §3.2 矩阵判定穿透、折射或终止（因此**墨玉石脚下本身受光，其身后断光**；**主角透光不挡光**）。
2. **防无限循环**：记录已访问状态 `(x, y, z, dir)`，重复命中立即终止该分支。
3. **4 朝向 L 型棱镜反射表**（单次交互顺时针旋转 90°：`(facing + 1) % 4`；`inDir` 为**光束行进方向向量**）：
   * `NE (0)`（开口朝 N/E）：`inDir = S -> outDir = E`；`inDir = W -> outDir = N`；其余命中黄铜背板终止。
   * `ES (1)`（开口朝 E/S）：`inDir = W -> outDir = S`；`inDir = N -> outDir = E`；其余终止。
   * `SW (2)`（开口朝 S/W）：`inDir = N -> outDir = W`；`inDir = E -> outDir = S`；其余终止。
   * `WN (3)`（开口朝 W/N）：`inDir = E -> outDir = N`；`inDir = S -> outDir = W`；其余终止。
4. **二元光影桥实虚判定**：
   * `lightBridge` 于 `(x, y, z)`：`(x, y + 1, z) ∈ litCoords` 时为**实态**，否则虚态。
   * `shadowBridge` 于 `(x, y, z)`：`(x, y + 1, z) ∉ litCoords` 时为**实态**，否则虚态。

### 3.4 推动规则、重力不动点结算、Undo 语义与星级规则
1. **原地推动规则（Stay）**：
   * 主角位于推动格 `p = b - dir` 沿 `dir` 推 `b` 时：**主角原地保持在 `p` 不跟进**，石块从 `b` 水平移至 `t = b + dir`（校验 `t` 为空闲可入格）。
2. **不动点结算循环（Fixed-Point Resolution）**：
   * 以完整 `GameState` 为输入输出（预留 Phase 2 `LightLift` 连带搬运契约），上限 **16 轮**：
     1. 重算全部光束与 `litCoords`，更新所有桥体实虚态（Phase 2 同步更新升降台高度及台面实体）；
     2. **按石块 `y` 从小到大（自下而上）排序**，无支撑石块沿 `-y` 垂直下落直至首次遇支撑或 `y < 0`；
     3. 无位移且无机关状态变化则收敛退出。
3. **统一事务回滚与可读原因码（`RejectReason`）**：
   * 克隆态结算触发任一非法条件时**整体原子回滚**，并返回精确原因码供 UI 展示短提示：
     * `'OUT_OF_BOUNDS'`（任意实体坠出箱庭底界/虚空 → 提示“石块将坠出箱庭”）；
     * `'PLAYER_UNSUPPORTED'`（结算后主角脚下失去实体支撑 → 提示“脚下桥体将消散”）；
     * `'COLLISION_OR_OCCUPIED'`（石块目标格受阻、砸中实体或落停在桥体保留格内 → 提示“前方受阻”）；
     * `'OSCILLATION_LIMIT'`（超过 16 轮未收敛 → 提示“机关循环冲突，无法触发”）。
4. **步数、`Undo` 快照时机与星级规则**：
   * **步数对齐**：纯点击空地行走计 `0` 步且不入撤回栈；`moves` 与 `Undo` 严格按**宏交互（旋转棱镜 / 推动石块）** 1:1 计次。
   * **`Undo` 站位明确语义**：每次玩家发起宏交互指令（含自动寻路后再触发机关）时，在**自动寻路出发前**压栈保存完整 `GameState` 快照。点击 `Undo` 后，机关状态与主角位置同步干净恢复至**玩家点击该机关指令之前的站立格**。
   * **星级评定标准**：
     * **★★★（三星）**：`moves <= parMoves`
     * **★★☆（二星）**：`moves <= parMoves + 2`
     * **★☆☆（一星）**：`moves > parMoves + 2`（完成通关即保底一星）
5. **三态死局识别**：
   * `solveFromState` 返回三态结果：`status: 'solvable' | 'unsolvable' | 'unknown'`（达到 `maxVisitedStates` 预算上限时返回 `'unknown'`）。
   * **仅当 `status === 'unsolvable'` 时**才向玩家弹出温和的死局提醒（建议撤回或重置），彻底杜绝超预算误报。
   * Phase 1 三关状态空间极小（主线程 `< 5ms`），先同步执行；Phase 2/3 地图扩大后迁入 `Web Worker`，且请求/响应强制携带 `{ requestId, stateHash }`，丢弃过期响应。

### 3.5 机关分阶段演进表
| 阶段 | 包含机关 | 说明 |
| :--- | :--- | :--- |
| **Phase 1** | 光源塔、L型折光棱镜、墨玉遮光石、光藤桥、幽影桥、赤陶阶梯、终点神龛 | 跑通水平光路、折射、截光、高台多分支落石与光实/影实二元寻路闭环 |
| **Phase 2** | **分光棱镜（Splitter）**、**光感升降台（LightLift）**（视情况补竖直折光镜） | 围绕单一轴向光束深化立体解谜，严控规则复杂度 |
| **Phase 3+（待评估）** | 日晷仪（Sundial，全局斜向投影） | 引入第二套光照规则，待 Phase 2 试玩后再评估是否加入 |

---

## 4. 关卡 Schema、三关布局与无文字教学设计

### 4.1 关卡 JSON Schema（`LevelDefinition`）
```ts
type Dir = 'N' | 'E' | 'S' | 'W';
type PrismFacing = 0 | 1 | 2 | 3; // 0: NE, 1: ES, 2: SW, 3: WN
type CameraPreset = 'iso-ne' | 'iso-se' | 'iso-sw' | 'iso-nw';
type Coord3D = [number, number, number]; // [x, y, z]

interface LevelTile {
  pos: Coord3D;
  type: 'solid' | 'lightBridge' | 'shadowBridge' | 'stair';
  climbDir?: Dir; // 仅 type === 'stair' 时必填
}

interface LevelDefinition {
  id: string;
  name: string;
  subtitle?: string;
  gridSize: [number, number, number]; // [X, Y, Z]
  expectedMinMoves: number;           // Vitest 防逃课下限
  parMoves: number;                   // 三星推荐步数（测试强校验 parMoves >= minInteractions >= expectedMinMoves）
  initialCameraPreset?: CameraPreset; // 最佳初始观察朝向（默认 'iso-se'）
  tiles: LevelTile[];
  emitters: Array<{ id: string; pos: Coord3D; dir: Dir }>;
  prisms: Array<{ id: string; pos: Coord3D; facing: PrismFacing }>;
  blocks: Array<{ id: string; pos: Coord3D }>;
  playerStart: Coord3D;
  goal: Coord3D;
  decorations?: Array<{ pos: Coord3D; kind: 'pine' | 'lantern' | 'water' }>;
}
```

### 4.2 Phase 1 三关逐层字符布局图（已全部手算校验）

> **图例**：`.` 空/砂池、`#` 石膏块 `solid`、`L` 光藤桥 `lightBridge`、`S` 幽影桥 `shadowBridge`、`^/v/</>` 阶梯 `stair`、`E` 光源塔、`P` 折光棱镜、`B` 墨玉遮光石、`@` 主角、`G` 终点神龛。坐标轴：`x` 向右（`E`）递增，`z` 向下（`S`）递增。

---

#### L01《初光》（First Light）
* **尺寸**：`gridSize: [6, 3, 5]` | **步数**：`expectedMinMoves: 2, parMoves: 2`
* **初始参数**：`E(1,1,0) dir: S`，`P(1,1,2) facing: 2 (SW)`，`@(0,1,3)`，`G(5,2,2)`
```text
[y = 0] 底层地形               [y = 1] 底层实体与二层台座        [y = 2] 顶层
z\x 0 1 2 3 4 5               z\x 0 1 2 3 4 5                 z\x 0 1 2 3 4 5
 0  . # . . . .                0  . E . . . .                  0  . . . . . .
 1  # # # . . .                1  . . . . . .                  1  . . . . . .
 2  # # # L # #                2  . P . . > #                  2  . . . . . G
 3  # # # . . .                3  @ . . . . .                  3  . . . . . .
 4  . . . . . .                4  . . . . . .                  4  . . . . . .
```
* **验证**：转 `P` 第 1 次（`SW -> WN`）光折向西演示折射；第 2 次（`WN -> NE`）点亮 `L(3,0,2)`；主角穿过光束踏 `L` 经阶梯 `(4,1,2)` 登顶 `G(5,2,2)`。严格最优 **2 步**。

---

#### L02《借影》（Borrowed Shadow）
* **尺寸**：`gridSize: [7, 3, 5]` | **步数**：`expectedMinMoves: 2, parMoves: 2`
* **初始参数**：`E(0,1,3) dir: E`，`B(2,1,1)`，`@(1,1,2)`，`G(6,2,3)`
```text
[y = 0] 底层地形               [y = 1] 底层实体与二层台座        [y = 2] 顶层
z\x 0 1 2 3 4 5 6             z\x 0 1 2 3 4 5 6               z\x 0 1 2 3 4 5 6
 0  . # # # . . .              0  . . . . . . .                0  . . . . . . .
 1  . # # # . . .              1  . . B . . . .                1  . . . . . . .
 2  . # # # . . .              2  . @ . . . . .                2  . . . . . . .
 3  # # # # S # #              3  E . . . . > #                3  . . . . . . G
 4  . . . . . . .              4  . . . . . . .                4  . . . . . . .
```
* **验证**：向南连推 `B(2,1,1) -> (2,1,2) -> (2,1,3)` 截断 `x > 2` 光束，使 `S(4,0,3)` 凝实，绕经 `(3,1,3) -> (4,1,3)[S] -> (5,1,3)[>]` 登顶 `G(6,2,3)`。严格最优 **2 步**。

---

#### L03《光影流转》（Chiaroscuro，v1.3 重制多抉择版）
* **尺寸**：`gridSize: [8, 3, 5]` | **步数**：`expectedMinMoves: 3, parMoves: 3`
* **初始参数**：`E(1,1,1) dir: S`，`P(1,1,3) facing: 3 (WN)`，`B(4,2,1)`，`@(0,1,4)`，`G(7,1,3)`
```text
[y = 0] 底层地形               [y = 1] 底层实体与二层台座        [y = 2] 二层高台与石块
z\x 0 1 2 3 4 5 6 7           z\x 0 1 2 3 4 5 6 7             z\x 0 1 2 3 4 5 6 7
 0  . . . # # # . .            0  . . . # # # . .              0  . . . . . . . .
 1  . # # # # # . .            1  . E . # # # . .              1  . . . . B . . .
 2  # # # # # # . .            2  . . . # # ^ . .              2  . . . . . . . .
 3  # # # L # # S #            3  . P . . . . . G              3  . . . . . . . .
 4  # # # . . . . .            4  @ . . . . . . .              4  . . . . . . . .
```
*(阶梯 `^` 位于 `(5,1,2)`，`climbDir: 'N'`，连接 `(5,1,3)` 与二层 `(5,2,1)`。)*
* **多分支真谜题设计（消除原版单轨演示感）**：
  1. **最优解（3 步，★★★）**：转 `P` 1 次（`WN -> NE`）引光凝实 `L(3,0,3)` → 上二层向南连推 2 步将 `B` 推落至 `(4,1,3)` → 截断后段光束使 `S(6,0,3)` 凝实且保住 `L` → 下阶梯直达 `G(7,1,3)`。
  2. **创意次优解（4 步，★★☆）**：上二层先向西推 1 步至 `(3,2,1)`，再向南连推 2 步将 `B` **直接推落至光藤桥正上方 `(3,1,3)`**——凭借“先照亮后阻断”规则，石块稳立光藤桥上并令身后 `S(6,0,3)` 凝实，同样可以通关！
  3. **真实误推死局分支（验证撤回与死局提示）**：二层向北推入顶边 `(4,2,0)`、向东推堵阶梯口 `(5,2,1)`、或向西连推 2 步把石块推落到西岸 `(2,1,1)` 贴墙均属合法操作但会导致无法截断光路，立即触发三态求解器返回 `status: 'unsolvable'` 并提示玩家撤回。

### 4.3 渐进式无文字教学与视觉/文字微反馈
| 关卡 | 核心教学概念 | 画面与交互引导设计 |
| :--- | :--- | :--- |
| **L01《初光》** | 点击寻路、转镜 90°、**主角透光**、**光藤桥见光实** | 开局仅 1 处可交互棱镜（带轻柔呼吸圈）；第 1 次旋转展示光束改向，第 2 次旋转光藤桥“叮”一声凝实亮起；主角穿光而过时斗篷泛暖金透光感，无需文字即懂“灯灵不挡光” |
| **L02《借影》** | **墨玉石原地推动（Stay）**、截光、**幽影桥借影实** | 光束直接穿透虚化幽影桥并投影光斑；首次推动石块时，主角脚下闪过一瞬“稳固锚环”动效传达原地发力不跟进；石块入光后方光斑熄灭、幽影桥瞬间凝实 |
| **L03《光影流转》** | 高台重力落石、一光双用、撤回与死局提示 | 多方向可推的高台石块制造真抉择；若玩家推入死局，底部温和浮现“此局已无解，点撤回再试”胶囊 |
| **全关卡通用** | 非法动作事务回滚解释 | 动作被回滚时，机关/主角轻晃并在底部胶囊展示 1.8 秒短原因（如“脚下桥体将消散” / “石块将坠出箱庭” / “前方受阻”） |

---

## 5. 软件架构、完备求解器与自动化验收

### 5.1 目录结构（精简务实）
```text
public/
└── manifest.webmanifest      # iOS 主屏幕 Standalone 配置（名称、底色、SVG/PNG 图标）
src/
├── core/                     # 【纯 TS 逻辑层：严禁依赖 React / Three.js / DOM】
│   ├── types.ts              # LevelDefinition, GameState, DerivedWorld, Action, SolverResult(三态), RejectReason
│   ├── grid.ts               # 坐标编码、支撑/占据矩阵、阶梯连通判定
│   ├── optics.ts             # 光束追踪、棱镜反射、16 轮不动点收敛（自下而上落石）与回滚原因码
│   ├── pathfinding.ts        # 局部 BFS 可达域计算与最短路径回溯
│   ├── engine.ts             # initState / deriveWorld / applyAction / validateLevel / calcStars
│   └── solver.ts             # 完备宏动作 BFS 求解器（三态结果、全站位展开、末步 moveToGoal 收尾）
├── levels/
│   ├── index.ts
│   ├── level01.json
│   ├── level02.json
│   └── level03.json
├── store/
│   └── useGameStore.ts       # Zustand：关卡、寻路前快照 Undo 栈、动画队列、isIdle、星级进度、死局状态
├── debug/                    # 【Phase 1A 首要交付；Phase 1B 后经 ?debug=1 懒加载】
│   └── Debug2DView.tsx       # 2D 分层俯视试玩 + 简易关卡编辑器（涂抹地块/实体、实时验关、JSON 导入/导出）
├── scene/                    # 【Phase 1B：R3F 3D 表现层】
│   ├── GameCanvas.tsx        # 自适应视口正交镜头、dpr=[1,2]、柔和光影、移动端手势兼容 OrbitControls
│   ├── DioramaBoard.tsx      # 静态地形（顶面法线拾取）、阶梯、底座、砂池、深琥珀描边受光光斑
│   ├── InteractiveLayer.tsx  # 光藤/幽影桥（虚态禁拾取 + 深色虚线描边）、棱镜、遮光石、终点神龛
│   ├── BeamRenderer.tsx      # 双层光柱渲染与折射光点（raycast 置空）
│   ├── PlayerAvatar.tsx      # 折纸灯灵路径插值移动与浮沉动画（支持 ?testMode=1 冻结时钟）
│   └── debugBridge.ts        # window.__GAME_DEBUG__（含 waitForIdle + setDeterministicMode）
├── audio/                    # 【Phase 3】Web Audio API 五声音阶程序化合成器
│   └── synth.ts
├── ui/
│   ├── HUD.tsx               # 适配 iOS 安全区的极简和风 HUD + 底部单手操作栏 + 失败原因胶囊
│   └── WinModal.tsx          # 直接打包不懒加载：三星评定、步数与下一关
├── workers/                  # 【Phase 2/3 按需启用】
│   └── solver.worker.ts      # 带 { requestId, stateHash } 防过期的异步死局求解 Worker
└── App.tsx                   # 监听 vite:preloadError 提示一键刷新
tests/
├── core/
│   ├── optics.test.ts        # 反射表、主角透光、死循环防护、遮光石截光、自下而上落石、振荡回滚
│   ├── engine.test.ts        # 阶梯（含 L01 虚态桥入口校验）、原地推石、虚态桥禁入、Undo 站位语义、星级
│   └── levels.solver.test.ts # 强制校验所有关卡：validateLevel、solvable、parMoves >= minMoves >= expectedMinMoves、L03 死局分支验证
e2e/
└── visual-and-input.spec.ts  # 【Phase 1B】SwiftShader WebGL：?testMode=1 全关冻结截屏 + 1 条真实点击/拖拽通关 L01 用例
.github/
└── workflows/
    └── deploy.yml            # 【Phase 1A 落地】typecheck + lint + test + build 并部署 GitHub Pages
```

### 5.2 完备三态宏动作 BFS 求解器（`solver.ts`）
```ts
type SolverStatus = 'solvable' | 'unsolvable' | 'unknown';

interface SolverResult {
  status: SolverStatus;
  minInteractions?: number;   // 仅 status === 'solvable' 时存在
  steps?: SolutionStep[];     // 含末步 { type: 'moveToGoal', target, path }
  visitedStates: number;
}
```
1. **连通分量规范键**：`minCoord(R) | prismFacings.join(',') | sortedBlockCoords.join(';')`。
2. **全站位后继展开（防割桥漏解）**：旋转棱镜枚举其每一个可达同层邻格 `standPos ∈ R`；推动遮光石枚举每个石块与 4 方向对应的合法推动格；命中 `goalPos ∈ R` 后追加末步 `moveToGoal` 闭环 `isWon = true`。
3. **预算熔断三态**：队列清空仍未触达终点返回 `'unsolvable'`；访问状态达 `maxVisitedStates`（默认 `50_000`）提前中止返回 `'unknown'`，防止误报死局。

### 5.3 交互手感、3D 射线拾取与 iOS 触控规范（Phase 1B）
* **手势阈值防冲突**：`pointerDown -> pointerUp` 位移 `< 8px` 且单指判为点击；`>= 8px` 判为拖拽旋转视角；双指捏合映射正交缩放。
* **射线拾取洁净性**：光柱、虚态桥、地面光斑、主角与装饰物显式 `raycast={() => null}`；`solid` 与实态桥仅响应顶面法线（`face.normal.y > 0.9`），防止点击侧面误寻路至顶层。
* **动画期快进吸附**：`!isIdle` 时收到新合法输入，先将当前过渡动画快进至目标逻辑稳态再执行新指令。
* **智能防误操作**：点击棱镜时若不同站位会落入不同连通岛屿，地面亮起候选站位环供点选；点击遮光石有多个合法推动方向时，四周浮现方向箭标供点选。

### 5.4 确定性自动化验收抓手（`window.__GAME_DEBUG__`）
```ts
interface GameDebugBridge {
  loadLevel: (levelId: string) => void;
  setCameraPreset: (preset: 'iso-ne' | 'iso-se' | 'iso-sw' | 'iso-nw' | 'top') => void;
  setDeterministicMode: (enabled: boolean) => void; // 冻结环境动画时钟(t=0)、锁定 dpr=1、固定随机种子
  getState: () => {
    levelId: string;
    moves: number;
    playerPos: [number, number, number];
    litCount: number;
    isWon: boolean;
    isIdle: boolean;
    solverStatus: 'solvable' | 'unsolvable' | 'unknown';
  };
  isIdle: () => boolean;
  waitForIdle: (timeoutMs?: number) => Promise<void>;
  solveCurrentLevel: () => SolverResult;
  applyDebugSolutionStep: () => boolean;
}
```

---

## 6. 务实推进顺序与分阶段里程碑

### Phase 1A：纯逻辑内核、三态验关、2D 试玩/简易编辑器与简单 CI（当前开工阶段）
**目标**：以最轻工程量跑通规则内核、三态 BFS 验关、重制后的 3 关，并借 2D 试玩/编辑器上线 GitHub Pages 完成真人试玩调关。

* **工程与简单 CI**：初始化 `Vite + React + TS + Tailwind + Zustand + Vitest`（`base: './'`，首屏 JS `< 100 KB gzip`）；接入 `vite:preloadError` 刷新兜底与基础 iOS Standalone meta 标签；配置 `.github/workflows/deploy.yml` 推送即跑 `typecheck + test + build` 并部署 GitHub Pages；更新 `AGENTS.md`。
* **纯逻辑层与单测**：完成 `src/core/` 全部 6 个模块（零外部依赖）、`level01.json`–`level03.json`（含重制多分支 L03）及全量 Vitest 单测（校验 `validateLevel`、L01 虚态桥阶梯入口、原地推石、Undo 寻路前站位、星级、L03 最优 3 步与误推死局检测）。
* **2D 分层试玩 + 简易关卡编辑器（`Debug2DView`）**：
  * **游玩模式**：支持 `y` 层切换、点击寻路、转棱镜、推石块、宏交互 Undo/Reset、实时光路/受光格/虚实桥渲染、三态死局提示与失败原因短提示；
  * **简易编辑模式**：点击画笔涂抹地块/阶梯/实体、实时调用 `solver.ts` 显示可解性与最优步数、支持一键复制/粘贴 JSON，为后续设计 10 关降本增效。
* **Phase 1A 完成定义（DoD）**：
  * `npm run typecheck`、`npm run test`、`npm run build` 全部绿灯；
  * GitHub Pages 线上地址可正常访问并完整通关 L01–L03；
  * **真人试玩出口门禁**：邀请 2–3 位试玩者直接游玩线上 2D 原型，记录卡点并微调 L01–L03 布局或反馈提示后再进入 Phase 1B。

### Phase 1B：iOS 主屏幕 3D 微缩表现、真实触控与 Playwright 验收
**目标**：在已验证稳定的内核上交付精致可玩的 iOS 主屏幕 3D 微缩箱庭，默认进入 3D 视图（`Debug2DView` 退入 `?debug=1` 懒加载）。

* **3D 表现与可读性**：接入 R3F 自适应视口正交镜头、`dpr={[1, 2]}`、低对比柔和光影、全部 Phase 1 程序化几何体、**深琥珀描边受光光斑**、**深色虚线描边虚态桥**与双层光柱；真实首屏 JS 总量 `<= 300 KB gzip`（`npm run check:bundle`）。
* **iOS 主屏幕与触控打磨**：完善安全区适配、底部单手拇指 HUD、`touch-action: none` 防误触、`< 8px` 点击/拖拽区分、双指缩放、射线拾取防遮挡与顶面法线过滤、动画期快进吸附、防割桥站位选择与多向推石箭标。
* **确定性自动化验收（DoD）**：接入 `window.__GAME_DEBUG__` 与 `?testMode=1`（冻结时钟 + 锁定 `dpr=1`）；Playwright + SwiftShader 跑通：① 3 关初始态与通关态零抖动截图；② **至少 1 条真实指针/触摸操作（含拖拽转视角 + 点击通关 L01）的 E2E 测试**；iPhone Safari “添加到主屏幕”真机实测流畅无切边。

### Phase 2：核心机制扩展（分光镜 + 光感升降台）、10 关与按需 Worker
**目标**：利用 Phase 1A 的 2D 编辑器高效产出 10 关完整体验，按需引入异步求解。

* **新增机关**：分光棱镜（Splitter）、光感升降台（LightLift，连带搬运台面实体 + 挤压/16 轮振荡回滚），视丰富度决定是否补充竖直折光镜。
* **10 关心流**：`L01–L03` 基础与高台落石 → `L04–L06` 分光取舍与石块站桥截后光 → `L07–L10` 升降台立体搬运与综合箱庭，全量通过 Vitest 验关（单关求解 `< 200ms`）。
* **按需异步死局检测**：当关卡状态空间增大时启用 `solver.worker.ts`，强制校验 `{ requestId, stateHash }` 丢弃过期结果。

### Phase 3：枯山水氛围精修、Web Audio 合成与 `vite-plugin-pwa` 离线支持
**目标**：打磨“可把玩的微缩手办”视听细节与真机离线体验。

* **视觉与音效**：Canvas 程序化白砂同心耙纹、水池微波动效、折光金尘粒子、桥体 Spring 波纹动画、通关镜头环绕特写；纯 Web Audio API 五声音阶合成器（适配 iOS 首次触摸解锁 `AudioContext` 与静音开关）。
* **持久化与安全离线 PWA**：`localStorage` 存储通关与星级进度；如确有离线游玩需求，接入 `vite-plugin-pwa`（缓存名强制带 `helio-terrarium-` 前缀防 GitHub Pages 同源污染）并配合更新提示弹窗。
* **扩展评估**：最终真机与全量 Playwright 验收后，再评估是否引入日晷仪（Sundial）。

---

## 7. 审阅决策记录（v1.3 定稿）

- [x] **去过度设计 & iOS 优先**：移除 Phase 1 手写三层 SW，改用 Vite 哈希 + `vite:preloadError` 一键刷新 + iOS Standalone 安全区/单手 HUD/防回弹配置；以首屏 JS gzip 总量作为包体指标，不懒加载 `WinModal`。
- [x] **核心规则与契约闭环**：三态求解结果（防死局误报）、阶梯出入口允许潜在可支撑桥格通过静态校验、Undo 明确回退至寻路出发前站位、明晰一/二/三星评定与 `parMoves >= minInteractions` 断言、预留 Worker `{ requestId, stateHash }` 防过期契约。
- [x] **玩法与试玩门禁**：L03 升级为含最优 3 步 / 踏光藤桥 4 步 / 3 处真实死局分支的多抉择谜题；补齐无文字教学与回滚短原因提示；`Debug2DView` 兼做简易关卡编辑器，1A 上线后先真人试玩调关再进 3D。
- [x] **确定性 E2E 验收**：引入 `?testMode=1` 冻结环境动画时钟与 DPR 保证截图零抖动，并强制新增真实点击/触摸通关 E2E 覆盖射线拾取与手势阈值。
