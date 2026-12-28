# 参考成品构建与运行说明（03_reference_solution）

## 运行环境要求

- Node.js `>= 18.18`（推荐 Node.js `20 LTS`）
- npm `>= 9`
- 零外部运行时 CDN、零商业字体、零版权音频、零后端依赖

## 干净环境一键构建与启动

```bash
cd 03_reference_solution
npm ci
npm run build
```

本地开发预览：

```bash
npm run dev
```

生产构建预览：

```bash
npm run preview
```

## 交互验收要点

1. 点击底部迷你播放条，观察封面与卡片的 FLIP 共享元素形态展开（`420ms`，`cubic-bezier(0.22, 1, 0.36, 1)`，子控件 `40ms` stagger）。
2. 点击播放/暂停，观察黑胶唱片平滑加速与指数衰减惯性缓停（绝不跳回 `0deg`）以及 5 根声波柱律动。
3. 悬停/拖拽进度条，观察磁吸微放大反馈与实时时间戳更新。
4. 在展开卡片向下拖拽：小于 `120px` 释放弹簧回弹；大于等于 `120px` 释放平滑折叠关闭。
5. 使用顶部调试栏切换 `0.5x` 慢放与「减弱动效（Reduced Motion）」模式。
