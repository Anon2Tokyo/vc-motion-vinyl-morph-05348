# 参考成品构建与运行说明（03_reference_solution）

## 运行环境要求

- Node.js `>= 18.18`（推荐 Node.js `20 LTS` / `24 LTS`）
- npm `>= 9`
- 零外部运行时 CDN、零商业字体、零版权音频、零后端依赖

## 干净环境一键构建与启动

```bash
cd 03_reference_solution
npm ci
npm run build
```

> 跨平台提示：若在部分旧版 npm 环境下遇到 Rollup 原生可选依赖异常（[`npm/cli#4828`](https://github.com/npm/cli/issues/4828)），删除 `node_modules` 后改用 `npm install` 再执行 `npm run build` 即可。

本地开发预览：

```bash
npm run dev
```

生产构建预览：

```bash
npm run preview
```

## 交互验收要点

1. 点击底部迷你播放条，观察独立顶层共享封面（Ghost Cover Layer）与卡片的 FLIP 共享元素形态展开（`420ms`，`cubic-bezier(0.22, 1, 0.36, 1)`，子控件 `40ms` stagger），支持点击收起按钮、`Escape` 键或遮罩空白处平滑收起。
2. 点击播放/暂停，观察黑胶唱片平滑加速与指数衰减惯性缓停（绝不跳回 `0deg`，再次播放从当前角度无缝续转）以及 5 根声波柱律动；即使在播放中展开/收起卡片，黑胶旋转也连续不僵住。
3. 悬停/拖拽进度条（或聚焦后使用方向键 / `Home` / `End`），观察轨道与滑块的磁吸微放大反馈，以及左侧已播时间（`01:12`）与右侧剩余时间（`-02:36`）的实时同步。
4. 在展开卡片向下拖拽：轻点不误触发回弹；小于 `120px` 释放弹簧回弹；大于等于 `120px` 释放平滑折叠关闭；拖拽中断触发 `pointercancel` 时自动归位不卡死。
5. 使用顶部调试栏切换 `0.5x` 慢放与「减弱动效（Reduced Motion）」模式（默认跟随系统 `prefers-reduced-motion: reduce` 并支持手动覆盖切换）。
