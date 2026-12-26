# 棱镜枯山水（Helio-Terrarium）

面向移动端与 iOS 主屏幕全屏模式设计的 Web 3D 程序化低模箱庭光学解谜游戏。玩家在和纸色调的枯山水庭院中移动与旋转棱镜、推石改道，引导日光抵达灯笼终点，完成星级挑战。

## 在线试玩

- **GitHub Pages**：<https://lishiyi.github.io/3D-game/>
- **iOS 全屏离线体验（推荐）**：在 iOS Safari 中打开试玩链接并完整加载一次 → 点击底部「分享」按钮 → 选择「添加到主屏幕」，即可作为独立全屏 PWA 启动，**支持飞行模式完全离线畅玩**（已适配安全区与防误触手势）。

## 核心机制与工程特性

- **完整 15 关四章节递进战役与最佳步数纪录（`src/levels/`）**：涵盖「初窥光影（L01–L03）」「分流浮升（L04–L07）」「枯山纵深（L08–L10）」「垂光秘境（L11–L15）」十五道精雕箱庭谜题，支持 4 朝向 L 型折光棱镜、双面楔形 T 型分光镜、仰天/俯地竖直折光镜（6 向跨层垂光井）、墨玉遮光石推落/搬运、光藤桥/幽影桥与光感升降台联动；内置四章节选关抽屉、45 星总进度、通关关数与单关最佳步数纪录（「新纪录」「最优解」徽章）。
- **纯逻辑核心层与无副作用光路预演（`src/core/` & `src/workers/`）**：零 React / Three.js / DOM 依赖的纯 TypeScript 6 向光学引擎（水平 4 向 + `+Y`/`-Y` 垂光）与 16 轮不动点状态机；支持长按棱镜/分光镜/竖直折光镜（300ms）触发无副作用下一转光路虚线预演与桥体/升降台变化轮廓提示，三态手势防冲突（拖动旋转与双指缩放零阻塞）；内置完备三态宏动作 BFS 求解器（Web Worker 异步运行）与全量 15 关 Vitest 门禁。
- **程序化 PBR 质感与微缩枯山水箱庭美术（`src/scene/`）**：零外部 `.glb` 模型与贴图资产，全程序化生成石膏微噪点/边缘 AO、赤陶、拉丝黄铜、漆木纹理、河床鹅卵石与罗盘刻度贴图；日式胡桃木卯榫托盘 + `InstancedMesh` 单 Draw Call 柱状玄武岩浮岛底座、外挑压顶石膏块与斜侧挡板阶梯、双层浅青水池、微缩朱红鸟居与暖金禅印、Fresnel 琉璃边缘光棱镜/分光镜/仰天俯地竖直镜、青铜包角浮雕墨玉石、竖槽光感升降台、折纸斗笠羽织灯灵主角，以及云团黑松、雪见石灯笼与苔藓组石盆景。
- **三套程序化昼夜光影皮肤与禅意开屏封面（`src/scene/themes.ts` & `src/ui/ZenCover.tsx`）**：支持「白昼枯山」「暮色灯影」「月夜霜庭」三套昼夜皮肤（含和纸天空着色器、丝绸流动光束与主题微粒）一键切换并同步 iOS 状态栏 `theme-color`；冷启动展示实时 3D 箱庭缓绕禅意封面（支持一键入庭/续关、切换皮肤与静音，并在首次交互同步解锁 iOS 音效）；首屏 JS gzip 严格控制在 `<= 300 KB`。
- **纯 Web Audio API 五声音阶实时合成器（`src/audio/synth.ts`）**：零外部音频文件，实时合成木琴脚步、玻璃风铃转镜/分光镜、长按预演轻音、石块滑擦落石、光藤/幽影桥共鸣、升降台石柱滑音与通关琶音和弦，支持 iOS Safari 主屏幕首次触摸自动解锁 `AudioContext` 与顶部安全区一键静音持久化。
- **安全离线 PWA 与非侵入式更新（`vite-plugin-pwa` + `version.json`）**：Workbox 缓存强制带 `helio-terrarium-` 前缀防同源污染，`version.json` 排除预缓存并走 `NetworkOnly`；采用 `registerType: 'prompt'` 绝不静默打断解谜，SW `needRefresh` 与 `version.json` 双信号合一提示「发现新版本 · 点击更新」，更新重载后自动保留当前关卡并跳过封面，离线检查更新时优雅提示本地缓存状态。

## 本地开发与验证

```bash
# 安装依赖
npm ci

# 启动本地开发服务器
npm run dev

# 类型检查 / 代码规范 / 单测与求解器验关
npm run typecheck
npm run lint
npm run test -- --reporter=dot

# 生产构建与首屏 JS gzip + PWA 产物校验（<= 300 KB）
npm run build
npm run check:bundle

# 安装 Chromium 并运行 Playwright WebGL (SwiftShader) E2E 测试
npx playwright install chromium
npm run test:e2e
```

### 2D 调试视图与关卡编辑器

本地开发模式下访问 `http://localhost:5173/?debug=1`（按需懒加载，不计入首屏包体），可打开 2D 分层光路调试视图与内置关卡编辑器，支持实时编辑布局与导出 JSON。

## 开发进度（v1.2 四章 15 关已上线）

- [x] **Phase 1A**：纯 TS 光学与推箱核心引擎、宏动作 BFS 自动验关、2D 调试视图与关卡编辑器、L01–L03 教学关。
- [x] **Phase 1B**：R3F 3D 正交箱庭渲染、iOS 拇指 HUD 与主屏幕适配、`version.json` 轻量更新检测、首屏包体预算校验、Playwright SwiftShader E2E 与 GitHub Actions 全自动门禁部署。
- [x] **Phase 2A**：T 型分光镜与光感升降台核心机制、Web Worker 异步后台求解、L04–L05 新机制教学关。
- [x] **Phase 2B**：L06–L10 五个高阶创意关卡（完整 10 关主线战役）、三章节选关抽屉与总星数统计、全量 10 关 Vitest 与 Playwright E2E 门禁。
- [x] **Phase 3A**：纯 Web Audio API 五声音阶实时合成器与静音开关、白砂同心耙纹升级、浅青水池微波动效、折光金尘粒子、桥体凝实/消散 Spring 波纹与通关镜头缓绕。
- [x] **Phase 3B**：`vite-plugin-pwa` 安全离线 PWA 缓存（`helio-terrarium-` 前缀隔离、`registerType: 'prompt'`、`version.json` `NetworkOnly`）、双信号更新胶囊与离线友好提示，完成 v1.0 终版发布。
- [x] **v1.1（质感与体验溢价包）**：长按 300ms 光路虚线预演（纯逻辑无副作用预测 + 桥体/升降台变化环 + 防误触手势）、三套程序化昼夜光影皮肤（白昼/暮色/月夜 + `theme-color` 同步）、实时 3D 禅意开屏封面态与通关最佳步数纪录（「新纪录」/「最优解」徽章）。
- [x] **Art Pass 1–2（程序化 PBR 与微缩枯山水重塑）**：确定性程序化 PBR 纹理与接触阴影、丝绸流动光束与和纸天空着色器；日式漆木卯榫托盘 + `InstancedMesh` 玄武岩柱浮岛底、压顶石膏块与阶梯侧挡板、双层浅青水池、微缩朱红鸟居与暖金禅印、Fresnel 琉璃棱镜/分光镜、青铜包角墨玉石、竖槽光感升降台、折纸斗笠羽织主角，以及云团盆景黑松、雪见石灯笼与苔藓组石。
- [x] **v1.2（第四章「垂光秘境」15 关收官）**：6 向光学内核（`+Y`/`-Y` 垂光传播）、仰天/俯地竖直折光镜（`verticalPrism`）与 3D 懒加载模型、全量 15 关四章节选关抽屉（45 星总进度）、L11《垂光初现》–L15《枯山通天塔》立体垂光关卡及全量 15 关 Vitest + Playwright E2E 门禁。
