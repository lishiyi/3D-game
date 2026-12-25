# 棱镜枯山水（Helio-Terrarium）

面向移动端与 iOS 主屏幕全屏模式设计的 Web 3D 程序化低模箱庭光学解谜游戏。玩家在和纸色调的枯山水庭院中移动与旋转棱镜、推石改道，引导日光抵达灯笼终点，完成星级挑战。

## 在线试玩

- **GitHub Pages**：<https://lishiyi.github.io/3D-game/>
- **iOS 全屏体验（推荐）**：在 iOS Safari 中打开试玩链接 → 点击底部「分享」按钮 → 选择「添加到主屏幕」，即可作为独立全屏应用启动（已适配安全区与防误触手势）。

## 核心机制与工程特性

- **纯逻辑核心层（`src/core/`）**：零 React / Three.js / DOM 依赖的纯 TypeScript 光学引擎与网格状态机，支持多轮不动点光学结算、推石与 4 朝向 L 型棱镜反射。
- **宏动作 BFS 自动验关（`src/core/solver.ts`）**：内置三态死局判定与最优步数求解器，作为单元测试门禁自动校验所有关卡的可解性与星级步数基线。
- **程序化低模 + 枯山水微缩光影（`src/scene/`）**：基于 React Three Fiber 与 Three.js 轻量别名裁剪构建，零外部模型/贴图资产，包含确定性白砂耙纹与同心波纹、浅青水池光泽微波动效、折光金尘 `InstancedMesh` 粒子、桥体凝实/消散 Spring 波纹及通关仪式感镜头缓绕，首屏 JS gzip 严格控制在 `<= 300 KB`。
- **纯 Web Audio API 五声音阶实时合成器（`src/audio/synth.ts`）**：零外部音频文件，实时合成木琴脚步、玻璃风铃转镜/分光镜、石块滑擦落石、光藤/幽影桥共鸣、升降台石柱滑音与通关琶音和弦，支持 iOS Safari 主屏幕首次触摸自动解锁 `AudioContext` 与顶部安全区一键静音持久化。
- **轻量级 `version.json` 自动更新检测**：每次构建自动生成版本清单，前端在切回前台或加载时检测新版本并提示平滑刷新，同时保留当前关卡进度。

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

# 生产构建与首屏 JS gzip 包体预算校验（<= 300 KB）
npm run build
npm run check:bundle

# 安装 Chromium 并运行 Playwright WebGL (SwiftShader) E2E 测试
npx playwright install chromium
npm run test:e2e
```

### 2D 调试视图与关卡编辑器

本地开发模式下访问 `http://localhost:5173/?debug=1`（按需懒加载，不计入首屏包体），可打开 2D 分层光路调试视图与内置关卡编辑器，支持实时编辑布局与导出 JSON。

## 开发进度

- [x] **Phase 1A**：纯 TS 光学与推箱核心引擎、宏动作 BFS 自动验关、2D 调试视图与关卡编辑器、L01–L03 教学关。
- [x] **Phase 1B**：R3F 3D 正交箱庭渲染、iOS 拇指 HUD 与主屏幕适配、`version.json` 轻量更新检测、首屏包体预算校验、Playwright SwiftShader E2E 与 GitHub Actions 全自动门禁部署。
- [x] **Phase 2A**：T 型分光镜与光感升降台核心机制、Web Worker 异步后台求解、L04–L05 新机制教学关。
- [x] **Phase 2B**：L06–L10 五个高阶创意关卡（完整 10 关主线战役）、三章节选关抽屉与总星数统计、全量 10 关 Vitest 与 Playwright E2E 门禁。
- [x] **Phase 3A**：纯 Web Audio API 五声音阶实时合成器与静音开关、白砂同心耙纹升级、浅青水池微波动效、折光金尘粒子、桥体凝实/消散 Spring 波纹与通关镜头缓绕。
- [ ] **Phase 3B（规划中）**：`vite-plugin-pwa` 离线支持与增量缓存策略。
