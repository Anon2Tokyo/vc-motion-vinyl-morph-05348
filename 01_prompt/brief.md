# 委托需求书：唱片播放器共享元素展开与磁吸控制栏动效复刻

- **任务场景**：Visual Coding 参考设计复刻 · 动效复刻（中等）
- **选题编号**：`vc_ref_motion_vinyl_morph_v1`
- **交付目标**：基于 `02_inputs/` 中的三态参考分镜图、动效时序参数表（`timing_spec.json`）与原创专辑封面（`album_cover.svg`），构建一个可离线构建、可交互、60fps 合成层驱动的唱片播放器网页成品。

---

## 第一轮委托（V1）：共享元素形态展开（Shared-Element FLIP Morph）

我们需要复刻移动端/卡片式音频播放器的核心转场体验：

1. 页面默认呈现**折叠态迷你播放条（Collapsed Mini-Bar）**，固定在视口底部居中（最大宽 `420px`，高 `76px`，圆角 `18px`），展示左侧正方形专辑封面（`52x52px`，圆角 `10px`）、曲目标题与艺人/时长信息（默认进度 `01:12 / 03:48`）、以及右侧播放/暂停按钮（展开触发区与播放按钮应为语义分离的同级交互控件，避免键盘嵌套冲突）。
2. 点击迷你播放条的任意非播放按钮区域，使用 **FLIP（First-Last-Invert-Play）** 技术与 **Web Animations API（WAAPI）** 将其平滑展开为**全屏播放器卡片（Expanded Player Card，宽 `420px`，高 `680px`，圆角 `28px`）**：
   - 专辑封面作为独立共享元素（避免受父卡片非等比缩放压扁畸变），从迷你条左侧平滑等比插值到展开态顶部大封面（`220x220px`，圆角 `20px`），位置与尺寸过渡连续无跳变、无末尾瞬移闪烁；
   - 卡片背景壳层与内部内容层解耦，确保展开/收起过程中文字、圆形按钮与黑胶唱片不被非等比压扁；
   - 主展开时长严格遵守 `timing_spec.json` 中的 `420ms`（允许误差 `±30ms`），缓动曲线 `cubic-bezier(0.22, 1, 0.36, 1)`；
   - 展开态内部 4 组子控件（顶部栏、曲目信息、进度条、含 `−15s`/播放/`+15s` 的主控区）按 `40ms`（允许误差 `±10ms`）递增延迟（stagger）淡入上移；展开后背景文字快速淡出避免卡片边缘漏字穿帮。
3. 再次点击展开态顶部的收起按钮（或按 `Escape` / 点击遮罩空白处），执行反向 FLIP 动画平滑折叠回底部迷你播放条，状态完全可逆且焦点归还。

---

## 第二轮走查演进（V2）：黑胶惯性缓停、磁吸进度条与声波律动

设计走查后，需要补充以下真实交互细节：

1. **黑胶唱片惯性旋转（Vinyl Inertia Physics）**：
   - 在展开态封面后方呈现一张半探出的黑胶唱片（带同心沟槽、高光与中心标贴）；
   - 播放时唱片通过 `requestAnimationFrame` 平滑加速至稳态角速度（`33.3 RPM` 视觉等效约 `108 deg/s`），且展开/折叠动画期间旋转保持连续不僵住；
   - 点击暂停时**不可瞬间卡死**，必须按指数阻尼（`velocity *= Math.exp(-4.2 * dt)`）惯性缓停，再次播放时从当前角度无缝衔接加速，绝不跳回 `0deg`。
2. **磁吸进度条（Magnetic Scrubber）**：
   - 支持点击跳转、指针拖拽（`pointerdown` / `pointermove` / `pointerup` / `pointercancel`）及键盘方向键 / `Home` / `End` 无障碍调节；
   - 悬停或拖拽时轨道高度与滑块产生磁吸微放大反馈（仅 `transform` / `opacity` 合成层动画，滑块拖拽实时跟手无滞后），并实时同步左侧当前已播时间（如 `01:12`）与右侧剩余时间（如 `-02:36`，曲目总时长 `03:48` = `228s`）。
3. **实时声波柱律动（Live Waveform Bars）**：
   - 5 根声波柱在播放时按相位差律动（基于 `transform: scaleY(...)`），暂停时按指数阻尼平滑回落至静止基线。

---

## 第三轮走查演进（V3）：下拉手势阻尼关闭、无障碍降级与慢放调试

上线前 QA 走查提出三项工程化要求：

1. **下拉手势阻尼关闭（Pull-to-Dismiss with Spring Snap-Back）**：
   - 在展开态卡片顶部手柄或卡片非交互主体区域向下拖拽时，卡片随手指位移并在超过阈值后施加橡皮筋阻尼（轻点不误触发回弹）；
   - 释放时若下拉距离 `>= 120px`（`dismissThresholdPx`），自动触发折叠收起；
   - 若下拉距离 `< 120px`，以弹簧回弹曲线平滑弹回原位（并防止松手在遮罩区误触发关闭）；
   - 必须正确监听 `pointercancel` 事件，防止拖拽意外中断时卡片卡死在半展开态。
2. **无障碍降级（`prefers-reduced-motion`）**：
   - 默认尊重系统 `prefers-reduced-motion: reduce` 并响应系统设置动态变更，同时在页面顶部提供可自由覆盖切换的「减弱动效（Reduced Motion）」演示开关，开启后禁用位移/缩放转场、CSS 过渡与黑胶旋转，改为瞬时或微弱透明度切换。
3. **验收调试控制栏（`0.5x / 1x` 慢放开关）**：
   - 在演示舞台顶部提供 `1x` 与 `0.5x` 动效倍率切换，方便设计师与 QA 逐帧核对共享元素形态展开、stagger 时序与黑胶物理减速（`0.5x` 下主过渡时长变为 `840ms`）。

---

## 工程与性能硬性约束

- **合成层优先（Zero Layout Thrash）**：主展开/折叠/回弹动画、声波与磁吸动画仅驱动 `transform` 与 `opacity`；严禁在 `requestAnimationFrame` 播放循环中反复读取触发布局重排的 DOM 几何属性（如每帧读取 `clientWidth` / `offsetWidth` / `getBoundingClientRect`），且播放器完全静止时不空跑无意义的 DOM 写入。
- **暗色对比度**：所有主要文字（主标题、副文本及迷你条文字）在深色卡片背景下的实测 WCAG 对比度 `>= 4.5:1`。
- **零外部运行时依赖**：不得引入外部 CDN、网络字体或第三方版权音频文件；在干净环境执行 `npm ci && npm run build` 必须零报错退出码 `0`。

---

## 自动化评测语义定位契约（`data-testid`）

为便于自动化验收脚本（`04_rubric/verify_rubric.py`）在不侵入内部实现细节的前提下评测任意候选实现，请为以下关键交互/展示节点提供对应的 `data-testid` 属性（具体 FLIP 实现方式如独立浮层或单元素迁移不限）：

| `data-testid` | 元素说明 |
| :--- | :--- |
| `mini-player` / `mini-expand-trigger` / `mini-cover` / `mini-play-btn` | 折叠态迷你条容器、展开触发区、迷你封面、迷你播放键 |
| `expanded-card` / `expanded-cover` / `drag-handle` / `collapse-btn` | 展开态卡片、展开封面、顶部拖拽手柄、收起按钮 |
| `vinyl-disc` / `waveform` | 旋转黑胶唱片节点、5 根声波柱容器 |
| `track-title` / `track-artist` | 展开态主标题与副文本 |
| `scrubber-track` / `scrubber-rail` / `scrubber-thumb` | 磁吸进度条滑块交互区、轨道、滑块圆点 |
| `time-elapsed` / `time-remaining` | 当前已播时间（`MM:SS`）与剩余时间（`-MM:SS`） |
| `expanded-play-btn` / `seek-back-btn` / `seek-forward-btn` | 展开态主播放键与 `−15s` / `+15s` 按钮 |
| `rate-1x-btn` / `rate-05x-btn` / `reduced-motion-btn` | 顶部 `1x`、`0.5x` 与「减弱动效」调试按钮 |
| `morph-cover-ghost`（可选） | 若采用独立顶层共享封面浮层实现 FLIP，可标注该属性便于中帧等比校验 |

> 无障碍状态约定：播放/暂停键与顶部切换类按钮（`1x`、`0.5x`、「减弱动效」）应同步维护 `aria-pressed="true" | "false"`。
