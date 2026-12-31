# 终章三幕与「合塔显莲华」扩展计划（v1.6）

> **适用项目**：《棱镜枯山水》（Helio-Terrarium）  
> **基准提交**：`a52e2d5`（26 关 / 78 星 + 三乐章古琴/尺八 BGM 系统已上线）  
> **目标规模**：**28 关 · 84 星**（前六章 L01–L25 不变，终章扩展为「终章·一 / 二 / 三」三关独立计星）

---

## 1. 设计目标与核心取舍

1. **扩层次，不扩棋盘**：单张棋盘尺寸继续严守 `7×4×6` 至 `8×4×7`，保障 `390×844` 手机竖屏的拇指点击精度，并死守单关完备三态 BFS 求解 `< 200ms` 门禁（设计期建议压至 `< 80ms` 留足 CI 负载余量）。
2. **三幕自带断点存档**：避免一口气 25 步的高压长关（走错一步全盘重来极易劝退）。将终章拆为三张独立棋盘、三关独立计星，过一幕即自动存档，玩家退出重进可无缝续玩当前幕。
3. **零新增核心规则**：不修改 `src/core/` 光学追踪、不动点结算与求解器算法，只做既有 7 类核心机关（L 型棱镜、T 型分光镜、墨玉石、游镜石、光藤/幽影桥、光感升降台、仰天/俯地垂光井）的层次收束。
4. **真实光路驱动的正交万花筒奇观**：利用 `OrthographicCamera` 无近大远小畸变的几何特性，第三幕通关后先合拢三层禅塔，再抬升至 **90° 垂直正交俯视**；抬升过程中**砖块平滑淡出、只留三色真实光路并绕中心 4 重旋转对称复制**，且为垂直光束补足正顶视光井环形节点，由玩家真实解法自然绽放 **三色莲华曼陀罗**。
5. **先做粗糙视觉原型，再写完整演出**：Phase B 动工前强约束 **Phase B0 原型门禁**——用三关真实解光路在 `390×844` 下截 90° 俯视图按 6 条量化标准验收，通过后再落地相机抽象、状态机与完整演出。
6. **零侵入普通关卡体系**：不让终章多色光束、相机接管与状态机侵入普通 25 关的 `BeamRenderer`、`WinModal` 或相机环绕逻辑。

---

## 2. 终章三幕蓝图（三关独立计星：终章·一 / 二 / 三）

前六章（L01–L25）保持完全不变；终章 **「终章 · 万象归禅」** 由原单关 L26 扩展为三幕连续关卡，三幕均独立记录最优步数与 1–3 星评价（全作总星数由 78 星增至 **84 星**）：

| 幕次 / 展示标号 | 关卡 ID 与文件 | 关卡名称 | 机制焦点与学习递进（零新规则） | 尺寸与目标最优步数 | 俯视轮廓与通关反馈 |
| --- | --- | --- | --- | --- | --- |
| **终章·一（底层）** | `level26a`<br>`src/levels/level26a.json` | 《破镜开基》<br>*(Foundation of Light)* | 光藤桥、幽影桥、T 型分光镜（配 1 枚墨玉石造影与走廊隔离）；建立平面空间与光路联系 | `8×4×7`<br>**6–8 步** | 四角内切的宽阔莲座外框；通关后触发新增轻量组件 `FinaleBeamPillar` 于棋盘中心升起单柱金光，点亮禅塔底层并自动存档 |
| **终章·二（中层）** | `level26b`<br>`src/levels/level26b.json` | 《垂光接霄》<br>*(Pillars to the Sky)* | 光感升降台、仰天/俯地垂光井（配棱镜与桥体跨层联锁）；建立上下层纵深理解 | `8×4×7`<br>**7–9 步** | 略微内收的回字形中庭结构；通关后 `FinaleBeamPillar` 接续升起，点亮禅塔中层并自动存档 |
| **终章·三（顶层）** | `level26`<br>`src/levels/level26.json` | 《万象归禅》<br>*(Sanctuary of All Mirrors)* | 沿用现有 L26 综合机关完整布局与解谜结构，**一格不动** | `8×4×7`<br>**10 步**（现状） | 现状鸟居位于北缘 `[3, 3, 0]`（不移动）；日蚀星夜转鎏金破晓；Phase B 中通关后触发「三层合塔 → 90° 淡砖显莲华」终极演出 |

> **新增资产澄清（不假定已有）**：当前 `src/` 与 `level26.json` 中**不存在**“中央贯顶金柱”。该光柱为新增轻量组件 **`src/scene/FinaleBeamPillar.tsx`**（纯程序化半透明渐变光柱，`raycast={NOOP_RAYCAST}`，锚定棋盘几何中心 `(3.5, *, 3.0)`，仅在通关态渲染，绝不遮挡解谜过程）：Phase A 实现单幕通关版，Phase B 扩展为贯通三层宝塔的合塔中轴版。

### 2.1 关卡与 BFS 质量红线
- `level26a` 与 `level26b` 必须通过 `validateLevel` 全部校验，满足 `parMoves >= minInteractions >= expectedMinMoves`，并在 Phase A 实测确认无意外捷径、三星回放 100% 合法通关。
- 墨玉石/游镜石活动范围严格限定在 `4–6` 格独立走廊内，确保全作 **28 关** 完备三态 BFS 求解耗时均严格 `< 200ms`（新关卡设计目标 `< 80ms`，规避 CI 机器波动误报）。
- 每关配齐盆景黑松、雪见灯笼、浅青水池等微缩造景及适配 `390×844` 竖屏的 `initialCameraPreset`，保证 360° 旋转不切边。

---

## 3. 核心演出：「三层合塔 → 90° 淡砖万花筒显莲华」

### 3.1 核心视觉设计：淡砖 + 三色 4 重万花筒 + 垂直光束环形节点
- **斜俯形态（35.26° · 三层禅塔）**：
  - 以三张 `8×4×7` 棋盘的几何中心 `(3.5, *, 3.0)` 为垂直共轴叠合，缩放取轻微收分（如 `1.12× / 1.06× / 1.00×`），仅底层保留玄武岩倒锥底座，中/顶层采用极薄飞檐托台避免倒锥（延伸至 `y = -2.65`）穿模；
  - 由新增 `FinaleBeamPillar` 贯通三层中心，呈现经典宝塔的立体剪影。
- **正顶形态（90° / `polar = 0.02` · 三色光路万花筒莲华）**：
  - 随相机极角向 `0.02` 抬升，**三层石块、装饰与底座的透明度按俯角曲线平滑淡出至 `0`**（或极淡幽影），彻底消除层间遮挡，并同步简化三层只读砖块渲染器复杂度；
  - **独立渲染器与三层三色分频**：**不修改普通 `BeamRenderer.tsx` 的主题着色逻辑**，在懒加载 chunk 内新增独立的 **`FinaleBeamRenderer`**，直接消费 `deriveWorld()` 产出的真实三维光束数据，按层配置专属色盘（以 B0 原型实测定色为准）：
    - 底层（终章·一）：暖金 / 琥珀金（外层温暖光骨）
    - 中层（终章·二）：青瓷 / 月白青（中层清透光韵）
    - 顶层（终章·三）：鎏金 / 朱砂暖白（内层高光焦核）
  - **绕中心 4 重旋转对称复制（仅限渲染层）**：将每层真实终态光路绕棋盘中心 `(3.5, *, 3.0)` 在水平面复制为 **`0° / 90° / 180° / 270°` 四象限对称**（可辅以轻微层间半径缩放错峰，防中心过度堆叠）；花纹 100% 源自三幕真实解法，`level26.json` 一格不动即可天然成花；
  - **垂直光束正顶投影补偿（解决 `sin(0.02) ≈ 2%` 消失问题）**：`level26` 与 `level26b` 包含关键的垂直光井光束，在 `polar = 0.02` 下竖直光柱投影长度仅余 ~2%。**绝不将垂直光束伪造为水平线**，而是保留真实三维光路作为唯一数据源，并针对垂直光束段叠加专属的**光井环形辉光与上下端点柔光节点**，随俯角抬升渐显，宛如莲蕊锚点；
  - **8 瓣礼赞浮光退为外圈点缀**：仅作为轻薄暗金光晕与外缘柔线烘托轮廓，不喧宾夺主。

### 3.2 显式终章状态机与四拍运镜（总时长 ~5.3s）

引入显式状态机统一驱动相机、砖块透明度、光路展开、音频/粒子、HUD 与 `WinModal` 互斥关系：

```ts
export type FinalePhase =
  | 'idle'      // 常规游玩态（未进入终局合塔演出）
  | 'tower'     // 第一拍：破晓合塔（~1.8s）
  | 'rising'    // 第二拍：升顶淡砖（~2.0s）
  | 'bloom'     // 第三拍：旋光绽莲（~1.5s）
  | 'showcase'  // 第四拍：自由俯仰赏景 + 底部无遮挡收官栏
  | 'hidden';   // 藏界面留影态（隐藏全部 HUD 与收官栏）
```

- **与普通 `WinModal` 严格互斥**：当 `finalePhase !== 'idle'`（Phase B 中终章·三通关或进入「重赏莲华」）时，普通 `WinModal` 必须保持隐藏，避免与四拍演出或底部收官栏叠加冲突。
- **`prefers-reduced-motion` 无障碍支持**：检测到系统开启 `prefers-reduced-motion: reduce` 时，跳过 5.3s 自动运镜与粒子剧烈翻涌，直接以淡入方式进入 `showcase`（`polar = 0.02` 莲华定格态），保留手动拖拽与留影功能。

| 状态 / 节拍 | 时长 | 视觉、音频与相机细节 |
| --- | --- | --- |
| **`tower` · 破晓合塔** | ~1.8s | 复用 `WashiSkyBackdrop.tsx` 日蚀星夜 → 鎏金破晓、`AtmosphereParticles.tsx` 上扬金尘与 `playFinaleWin()` 铜钵终曲；通过相机控制接口调小 `zoom` 并同步扩大阴影体与雾效距离，三层禅塔在云烟中平稳合拢，由中央贯顶金柱相连 |
| **`rising` · 升顶淡砖** | ~2.0s | 极角平稳过渡至安全正顶下限 **`polar = 0.02`**（视觉等效 `90°` 俯视，规避 `camera.lookAt` 万向锁翻转）；方位角**归一化旋至最近的 `k × π/2`**；同步将三层砖块/底座平滑淡出，三色真实光路与垂直光井环节点渐显 |
| **`bloom` · 旋光绽莲** | ~1.5s | 三层三色真实光路绕中心由 `1×` 旋展为 **4 重万花筒对称光阵**（`0° / 90° / 180° / 270°` 渐次展开），外圈轻叠微弱 8 瓣浮光点缀与暖金微尘 |
| **`showcase` · 自由赏景** | 持续 | 底部滑出无遮挡和风收官栏（不模糊背景），展示全作通关 `X / 28` 与累计星数 `Y / 84`；放开极角钳位至 **`[0.02, 1.12]`**，单指上下拖拽即可实时在 **立体三层禅塔（实砖单光）↔ 90° 平面莲华（淡砖万花筒）** 之间连续变形 |
| **`hidden` · 留影态** | 持续 | 隐藏全部 HUD 与底部收官栏便于截壁纸；屏幕角落保留极低透明度（~20%）还原图标，且支持**短按空白处（区分拖拽手势）**切回 `showcase` |

**交互防误触与手感细节**：
- **前 3 拍防误触 + 二刷可跳过**：`tower` / `rising` / `bloom` 期间禁用用户拖拽输入（避免半空卡死）；进入 `tower` 1s 后右上角提供克制的「跳过」按钮，点击直达 `showcase`。
- **90° 单向松手磁吸（防黏手）**：拖拽过程中不强行回拉；**仅在松手瞬间且 `polar < 6°`（~0.105 rad）时**触发柔顺阻尼归位至 `polar = 0.02`；玩家从 90° 往下拖拽回 35° 时零阻力即刻脱离，砖块随极角同步渐显。

### 3.3 相机唯一写入者架构、性能与包体护栏
- **相机唯一写入者原则（Single Writer，最高优先级架构约束）**：
  - **严禁 `FinaleLotusScene` 与 `CameraRig` 同时在两个 `useFrame` 中写入相机**；
  - `CameraRig`（[GameCanvas.tsx](file:///home/antigravity/lishiyi/3D-game/src/scene/GameCanvas.tsx)）继续作为全场景唯一的相机写入者，但抽离出明确的受控接口与互斥状态（如 `FinaleCameraController`：`setPose` / `animateTo` / `setPolarBounds` / `enableUserInput` / `restoreNormalLimits`），并确保**当 `finalePhase !== 'idle'` 时彻底关闭原有 `winOrbitActiveRef`（`FINALE_WIN_POLAR_ANGLE = 0.84`）环绕逻辑**，彻底杜绝极角拉扯冲突；
  - 具体的四拍插值计算与松手单向吸附纯数学逻辑独立抽离至 `src/scene/finaleCamera.ts`，防止 `GameCanvas.tsx`（现 ~26.9 KB）突破 `AGENTS.md` 的 `30 KB` 文件红线。
- **静态解确定性数据源 + 防失效门禁**：不往 `localStorage` 写终态快照；内置三幕轻量静态最优解动作序列（总计 `< 0.5 KB`），挂载时通过 `src/core/` 纯引擎 `replaySolution()` + `deriveWorld()` 确定性算出三层光路，并由 Vitest 自动化门禁守卫其永不过期（见 §5）。
- **简化只读合塔渲染**：因为 90° 态砖块淡出，合塔阶段三层砖块仅需**极简 `InstancedMesh` 轮廓合批**（绝不重复挂载 3 套 `DioramaBoard`），所有网格显式 `raycast={NOOP_RAYCAST}`。
- **独立懒加载 + 空闲预热**：`FinaleLotusScene.tsx`（含 `FinaleBeamRenderer`）通过 `React.lazy` 拆为独立 chunk（**绝不进入 `index.html` 的 `modulepreload`，首屏 JS 增量 0 KB**，严守 `<= 300 KB gzip` 红线，`WinModal` 与 `ZenCover` 保持不懒加载）；进入 `level26` 时后台空闲预热该 chunk，并确认纳入 Workbox 离线缓存。

---

## 4. 数据结构、老存档、UI 与音频兼容策略

### 4.1 `isFinale` 与 `isGrandFinale` 精确语义拆分（全仓库改动清单）
- **`src/core/types.ts`**：`LevelDefinition` 新增可选字段 `finaleAct?: 1 | 2 | 3`（配合已有 `isFinale?: boolean`），并导出纯辅助判定：
  ```ts
  export function isGrandFinale(level: Pick<LevelDefinition, 'isFinale' | 'finaleAct'>): boolean {
    return level.finaleAct === 3 || Boolean(level.isFinale && level.finaleAct === undefined);
  }
  ```
- **严格拆分两个语义，显式核改全仓库每一处既有 `isFinale` 引用**：

| 文件 | 现状引用位置 | Phase A 精确职责划分 |
| --- | --- | --- |
| `src/store/useGameStore.ts` | **4 处** `if (level.isFinale) playFinaleWin()`（L728 / L997 / L1188 / L1367） | 全部改为 `isGrandFinale(level)`，仅终章·三播铜钵终曲；终章·一/二走普通通关音效 |
| `src/scene/GameCanvas.tsx` | 胜利运镜分支 `level.isFinale`（L347）与传入 `WashiSkyBackdrop` 的 `isFinale`（L634 / L726） | 均改为 `isGrandFinale(level)`，避免终章·一/二触发终局慢轨俯拍与日蚀破晓 |
| `src/scene/WashiSkyBackdrop.tsx` | `isFinale` 驱动日蚀星夜 → 鎏金破晓 | 仅由 `isGrandFinale` 触发破晓大转场（终章·一/二不提前剧透破晓） |
| `src/scene/AtmosphereParticles.tsx` | `finaleCelebration = isFinale && isWon && !deterministicMode`（L86–L91） | 改为 `isGrandFinale(s.level)`，仅终章·三飘洒庆典鎏金微尘 |
| `src/ui/WinModal.tsx` | `1800ms` 延迟、金色收官标头、`win-finale-epilogue`（L48–L194） | 终局结语与延迟改为绑定 `isGrandFinale(level)`；终章·一/二按 `finaleAct` 渲染专属幕间反馈与下一步按钮 |
| `src/ui/HUD.tsx` | `nextLevelIsFinale={Boolean(nextLevel?.isFinale)}`（L599） | 传递 `nextLevel` / `finaleAct` 以区分 L25→终章·一、终章·一→二、终章·二→三的按钮文案 |
| `src/ui/LevelDrawerModal.tsx` | 终章分组与金色卡片样式（L143–L171） | **保留使用 `lvl.isFinale`**，将终章三幕统一归入鎏金终章分组并渲染三枚塔灯 |

- **`src/levels/index.ts`**：按序注册 `L01–L25`、`level26a`（`isFinale: true, finaleAct: 1`）、`level26b`（`isFinale: true, finaleAct: 2`）、`level26`（`isFinale: true, finaleAct: 3`），全作共 **28 关**。

### 4.2 老存档向后兼容与边界兜底
- **保留现有 `level26` ID 不变**：已通关旧版 L26 的老玩家更新后星级与最佳步数完整保留，自动对应「终章·三」。
- **自带断点存档**：三幕作为标准独立关卡各自写入 `localStorage` 进度表；打通「终章·一」或「终章·二」后退出，重进无缝续玩最新推进的幕次。
- **老存档 / 跳关兜底规则**：
  - 无论前两幕是否已在本地通关，**只要玩家通关「终章·三」，一律触发完整的三层合塔与万花筒莲华演出**（三层光路由静态最优解确定性算出，绝不出现缺层残缺）；
  - 选关抽屉终章分组的 **「重赏莲华」** 快捷按钮在**通关「终章·三」后即解锁**（Phase B 启用），同时在分组内用三枚塔灯清晰标示三幕各自点亮进度与星级，引导补全 26a/26b 冲刺 84 满星。

### 4.3 UI 交互与文案同步
- **动态总关数与总星数**：依托已有 `levels.length` 动态计算逻辑，自动呈现 `28 关` 与 `/ 84 星`。
- **选关抽屉终章分组（`LevelDrawerModal.tsx`）**：`LEVEL_CHAPTERS` 终章分组（`startIdx: 25, endIdx: Infinity`）自动纳管 `level26a` / `level26b` / `level26`，展示底/中/顶三枚塔灯进度与各自独立 3 星标号（**终章·一 / 终章·二 / 终章·三**）。
- **过关弹窗衔接（`WinModal.tsx`）**：
  - L25 通关：「开启终章 · 破镜开基」
  - 终章·一通关：反馈“禅塔底层已点亮”，主按钮为「步入终章·二 · 垂光接霄」
  - 终章·二通关：反馈“禅塔中层已点亮”，主按钮为「登顶终章·三 · 万象归禅」
  - 终章·三通关：Phase A 沿用现有 1.8s 终局结语弹窗；Phase B 由 `FinalePhase` 接管隐藏普通 `WinModal`，在 `showcase` 阶段呈现底部无遮挡收官栏（`?testMode=1` 下 `0ms` 即出），展示 `X / 28` 与 `Y / 84`。

### 4.4 三乐章 BGM 无缝衔接（`src/audio/bgm.ts`）
- 升级 `getBgmTrackForLevel(levelId: string)` 正则：由 `/^level(\d+)$/i` 改为 **`/^level(\d+)[a-z]*$/i`**（修复 `level26a` / `level26b` 匹配失败回落 `'guqin'`）：
  - `level01`–`level10` → `'guqin'`（第一乐章 · 纯古琴）
  - `level11`–`level25` → `'shakuhachi'`（第二乐章 · 空灵尺八）
  - `level26a`、`level26b`、`level26` 及「重赏莲华」模式 → `'finale'`（终章 · 古琴与尺八对话）

---

## 5. 测试门禁与确定性调试规范

1. **Vitest 单元测试**：
   - `tests/core/levels.solver.test.ts`：覆盖全部 **28 关**（`validateLevel`、`status === 'solvable'`、单关 BFS `< 200ms`、`parMoves >= minInteractions >= expectedMinMoves`、三星回放通关），并为 `level26a` / `level26b` 补充专项机制断言；
   - **静态最优解防失效自动测试**：对三幕预置最优解动作序列强制断言：① 成功通过 `replaySolution()` 且 `state.isWon === true`；② 序列长度严格等于 `solveLevel().minInteractions`；③ `deriveWorld()` 生成的最终光束签名与预期一致；
   - `tests/audio/bgm.test.ts`：验证 `level26a`、`level26b`、`level26` 均映射至 `'finale'` 且幕间切换不重复拉取音频；
   - 新增 `isFinale` / `isGrandFinale` 边界与 `WinModal` / `useGameStore` 终曲触发单测（确保终章·一/二通关**不触发** `playFinaleWin()`），排查并更新硬编码 `26`、`78` 或 `LEVELS[25]` 的旧断言。
2. **确定性调试桥（`src/scene/debugBridge.ts`）**：
   - 在 `?testMode=1` 下跳过 5.3s 运镜时长与弹窗延迟，冻结着色器/微粒时钟于 `t = 0`、锁定 `dpr = 1`、强制 `day` 皮肤、零音频请求；
   - 暴露 `FinalePhase` 调试直达方法（`35° tower 定格态`、`90° showcase 莲华定格态`、`hidden 留影态`），供 Playwright 稳定截屏验收。
3. **Playwright E2E（`e2e/visual-and-input.spec.ts`）**：
   - 更新 26/78 旧断言，覆盖 `level26a`、`level26b`、`level26` 初始与通关态截图，核验选关抽屉「终章·一 / 二 / 三」及总星数分母 `84`；
   - Phase B 新增终局双定格截图断言（`35° 三层合塔` + `90° 淡砖万花筒莲华`）、普通 `WinModal` 互斥校验与「藏界面留影」隐藏/恢复交互校验，确认 `390×844` 竖屏无黑屏、无切边、无控制台错误。
4. **构建、包体与 PWA 门禁**：
   - 全量验收命令：`npm run typecheck && npm run lint && npm run test -- --reporter=dot && npm run build && npm run check:bundle && npm run test:e2e`
   - 真实首屏加载 JS 严格维持 `<= 300 KB gzip`；`FinaleLotusScene` 拆为独立懒加载 chunk（非首屏 `modulepreload`）且被 `dist/sw.js` 正常缓存。

---

## 6. 分期实施路线图

保持精简的 **三步交付节奏（Phase A → Phase B0 原型门禁 → Phase B 架构准备与完整演出）**，既保证 B0 先验后建，又避免把相机接口与体验打磨过度拆成空转版本：

### Phase A（v1.5A）：终章前两幕棋盘 + `isGrandFinale` 全量拆分 + BGM 与 UI
- 新增 `src/levels/level26a.json`（《破镜开基》）与 `src/levels/level26b.json`（《垂光接霄》），保持 `level26.json` 一格不动；以“28 关真实求解 + 三星回放 + BFS `< 80ms` 目标（红线 `< 200ms`）”作为硬验收；
- `src/core/types.ts` 新增 `finaleAct?: 1 | 2 | 3` 与 `isGrandFinale`；`src/levels/index.ts` 注册全 28 关；
- 按 §4.1 精确清单同步更新 **`useGameStore.ts`（4 处终曲）**、**`GameCanvas.tsx`**、**`WashiSkyBackdrop.tsx`**、**`AtmosphereParticles.tsx`**、**`WinModal.tsx`**、**`HUD.tsx`**、**`LevelDrawerModal.tsx`**；
- 新增轻量组件 `src/scene/FinaleBeamPillar.tsx`，实现终章·一/二通关瞬间于棋盘中心升起单柱金光；
- 升级 `src/audio/bgm.ts` 正则使终章三幕共享 `'finale'` 无缝连播；
- Phase A 中终章·三继续使用现有 1.8s 终局结语 `WinModal`（不留未就绪按钮）；补齐 28 关 Vitest、音频单测与 Playwright E2E，绿灯上线。

### Phase B0（强前置门禁 · 粗糙视觉原型验证）
- 基于 Phase A 定稿的三幕最优解真实光路，编写极简原型（不做运镜、不做合批、不做 UI），在 `390×844` 竖屏下截取 **90° 淡砖 + 三色光路 4 重旋转万花筒 + 垂直光井环节点** 俯视图；
- **6 条必须同时满足的 Go / No-Go 验收标准**：
  1. 三种层色在手机竖屏尺寸下清晰可区分；
  2. 莲华轮廓第一眼即可辨认，无需仔细辨别；
  3. 棋盘中心不过度堆积糊成一团白；
  4. 4 重旋转复制后仍能辨认出玩家解出的原始光路走向；
  5. 垂直光束在正顶视下通过光井环节点清晰可见而非消失成噪点；
  6. `390×844` 竖屏下莲华主体占比饱满，不显过小也不切边。
- 通过后锁定配色、线宽、节点半径与层间微缩放参数，正式解锁 Phase B。

### Phase B（v1.5B）：相机抽象、状态机与三层合塔显莲华正式版
- **B.1 架构前置（Single Writer + 状态机）**：在 `CameraRig` 抽离受控相机接口（与旧 `FINALE_WIN_POLAR_ANGLE = 0.84` 环绕彻底互斥），将四拍纯数学插值与松手单向吸附放入 `src/scene/finaleCamera.ts`，建立 `FinalePhase` 状态机并与普通 `WinModal` 互斥；
- **B.2 独立懒加载演出实现**：实现 `src/scene/FinaleLotusScene.tsx` 与独立 `FinaleBeamRenderer`（极简 `InstancedMesh` 三层合塔、俯角淡砖、静态最优解回放 + 防失效单测、三色 4 重旋转对称、垂直光井环节点、外圈微弱 8 瓣浮光点缀与 `FinaleBeamPillar` 贯塔版）；
- **B.3 交互与体验收尾**：接入四拍运镜、1s 后「跳过」、`prefers-reduced-motion` 直达定格、底部无遮挡收官栏、「藏界面留影」（角落弱可见还原图标 + 短按恢复）、通关终章·三解锁「重赏莲华」以及进入 `level26` 时空闲预热 chunk；
- **B.4 验收与文档同步**：扩展 `debugBridge.ts` 与 Playwright 终局双定格态截图验收；同步更新 `plan.md`、`AGENTS.md`（严守 `<= 100` 行）与 `README.md`，全量门禁绿灯发布。
