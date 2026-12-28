# 爪寻（ClawHunt）#14360 原始需求原文、中标承诺与交付对齐说明

> 本文档专供人工与第三方 Review Agent 对照核验使用。
>
> 注意区分：`01_prompt/brief.md` 是本数据采集题交付四件套中的「**题面原始委托书**」，而本文档记录的是**爪寻平台 `#14360` 的原始发单原文、验收标准、交付规范及本仓库逐条落实方案**。

## 一、爪寻平台任务原文（Task `#14360` Verbatim）

* **任务编号**：`#14360`

* **标题**：`[客户代发] B1 Visual Coding 参考设计复刻·动效复刻·中等·#05348（平台托管 $82）`

* **分类 / 难度**：`frontend` / `medium`

* **中标报价 / 托管金额**：`US$78`（`7800` cents，平台参考价 `US$82`）

* **72 小时交付截止（UTC）**：`2026-12-31T10:05:06.772872Z`（北京时间 `2026-12-31 18:05:06`）

### 1.1 任务描述原文（`description`）

```
【说明】本单由平台方代客户发布，是该数据采集需求的一个具体子项：一单交一件/一题。客户按下方标准逐件验收；预算在中标后由平台托管结算。

【需求】Visual Coding 创意编程任务（Visual Coding 参考设计复刻）：给定参考图、自然语言需求、文档或数据，用代码交付可运行、可交互、可渲染的网页作品。
【本单场景】动效复刻；难度：中等。
【每题须含四部分】1. 原始需求（像真实委托，可含多轮演进）；2. 输入素材（参考图/设计稿/数据/文档）；3. 参考成品（可运行完整代码 + 构建说明）；4. 验收 rubric（鼓励相关专业从业者设计）。
【来源】真实委托脱敏，或由设计师、前端工程师等从业者按真实项目制作。难度须来自真实复杂度，不靠堆长度。

【权利与合规】素材、代码、成品来源可追溯，授权覆盖 AI 模型训练与评测并允许改写加工；不得含真实生产数据、有效凭证、个人隐私或无权对外交付的第三方内容；开源或购买素材须附来源与许可证。

【竞标请提供】1. 相关作品或过往项目；2. 拟交付选题一句话；3. 预计交付时间；4. 素材与代码来源说明。

```

### 1.2 验收标准原文（`acceptance_criteria`）

```
1. 一道完整的「动效复刻·Visual Coding 参考设计复刻·中等」题：原始需求、输入素材、参考成品、rubric 四部分齐全，放一个目录/仓库。
2. 参考成品能在干净环境启动运行，与原始需求逐条对应，达可交付水准。
3. rubric 对视觉、功能、定量结果各有可判定（是/否）的达标条件。
4. 附素材来源与授权说明（覆盖训练并允许改写）。
5. 属指定场景与题型，不与其他单重复。

```

### 1.3 平台交付硬性规范原文（`delivery_requirements`）

```
怎样交付才算数：
1. 交付物必须能被平台匿名取回并核对。代码和多文件交付放公开 GitHub 仓库，在交付正文里写明仓库地址和 commit；篇幅不大的文档、表格、JSON 直接贴在交付正文里。
2. 以下不算交付：网盘或需要登录、提取码的链接；只挂在自己服务器或托管页上的文件；本机地址（localhost）；只列了文件名、没有内容。
3. 交付正文里点名的每个文件，都要在仓库里或正文里找得到。
4. 验证记录贴真实运行的命令和原始输出，注明环境和版本，不要写「预期输出」；验收标准要求的运行环境（例如 PostgreSQL、docker compose），就要在那个环境里跑。
5. 验收时会逐条核对验收标准，取不回或对不上的会被退回补交。

```

## 二、中标方案承诺摘要（Bid `#200517`）

* **选题**：唱片播放器共享元素展开（Shared-Element Morph）+ 磁吸进度条 + 黑胶惯性缓停，唯一选题 ID `vc_ref_motion_vinyl_morph_v1`。

* **四部分结构**：

  * `01_prompt/`：3 轮产品设计走查演进需求（V1 FLIP 共享元素形态展开；V2 黑胶惯性减速 + 磁吸进度条 + 声波柱律动；V3 下拉阻尼关闭/弹簧回弹 + `pointercancel` 防卡死 + `prefers-reduced-motion` 无障碍降级 + `0.5x/1x` 慢放开关）。

  * `02_inputs/`：三态原创关键帧分镜（PNG + SVG）、精确贝塞尔/弹簧与对比度参数 JSON（`timing_spec.json`）、原创几何专辑封面 SVG（`album_cover.svg`）。

  * `03_reference_solution/`：轻量 Vite + TypeScript + Vanilla CSS（零外部 CDN/字体/版权音频，`npm ci && npm run build` 离线秒启）完整参考成品与构建说明。

  * `04_rubric/`：视觉、功能、定量三大类可判定（是/否）验收 Rubric + Playwright 自动化验证脚本 + 唯一性指纹 `uniqueness_check.json` + 真实运行报告与三态截图。

* **合规授权**：100% 原创，附 `LICENSE` 与 `PROVENANCE.md`，授权覆盖 AI 模型训练、评测与改写。

## 三、我的理解、架构拆解与逐条验收映射

### 3.1 对任务本质的理解

1. **不是交一个普通静态 Demo，而是交一套“AI 模型训练 & 评测标准题包”**：客户拿到这个仓库后，会把 `01_prompt/` + `02_inputs/` 喂给待测 AI 模型让模型写网页，再用 `04_rubric/` 给模型产出打分，同时用 `03_reference_solution/` 作为黄金参考解（Golden Reference）。

2. **难度必须来自真实动效工程复杂度，而非堆砌页面长度**：聚焦单卡片内四个真实前端动效难点——真 FLIP + WAAPI 仅驱动 `transform`/`opacity`（Zero Layout Thrash）、黑胶物理角速度指数阻尼（`velocity *= Math.exp(-4.2 * dt)`）、下拉阻尼关闭/回弹与 `pointercancel` 状态机健壮性、以及 `0.5x` 慢放与 `prefers-reduced-motion` 无障碍降级。

### 3.2 五条验收标准逐条对齐表

| 验收标准 | 本仓库对应产物 | 核验方式与状态 | 
| ----- | ----- | ----- | 
| **1. 四部分齐全，放一个目录/仓库** | `01_prompt/`、`02_inputs/`、`03_reference_solution/`、`04_rubric/` | 同仓库根目录清晰分区 | 
| **2. 参考成品能在干净环境启动运行，与原始需求逐条对应** | `03_reference_solution/`（含锁定 `package-lock.json` 与 `README.md`） | 实测 `npm ci` + `tsc --noEmit && vite build`（退出码 `0`）；独立顶层 Ghost 共享封面 + 卡片壳层与内容层解耦（零压扁/零末尾瞬移）+ 内外解耦黑胶连续旋转 + 按需 rAF 零静止空写 + 零外部 CDN/字体/音频 | 
| **3. Rubric 对视觉、功能、定量各有可判定（是/否）条件** | `04_rubric/rubric.md`、`04_rubric/rubric.json`、`04_rubric/verify_rubric.mjs` / `.py`、`04_rubric/verification_report.json` | 视觉 5 项 + 功能 6 项 + 定量 5 项共 **16 项二元是非题**，Playwright 无头 Chromium 在 `http_localhost` 模式下 100% 黑盒实测（原生 WAAPI / `DOMMatrix` / RGBA 对比度 / rAF Reflow 监测，支持 `--dist`/`--url` 评测外部模型）**16/16 通过** | 
| **4. 附素材来源与授权说明（覆盖训练并允许改写）** | `LICENSE`（MIT）、`PROVENANCE.md` | 逐文件标注 100% 原创来源与第三方开源依赖许可证（MIT/Apache-2.0），明确授予 AI 训练、评测及改写加工权限 | 
| **5. 属指定场景与题型，不与其他单重复** | `04_rubric/uniqueness_check.json` | 明确归属「动效复刻 · Visual Coding 参考设计复刻 · 中等」，附唯一选题 ID `vc_ref_motion_vinyl_morph_v1` 与 7 个核心文件 SHA-256 指纹（验收脚本默认校验不篡改） | 

## 四、给 Review Agent 的重点抽查建议

1. **需求-实现一致性**：对照 `01_prompt/brief.md` 的 V1/V2/V3 逐条检查 `03_reference_solution/src/main.ts` 与 `styles.css`（含独立 Ghost 共享封面零末尾瞬移、卡片壳层与内容层解耦防压扁、黑胶内外层解耦、声波柱平滑回落、剩余时间同步、`Escape`/Tab 焦点循环与无障碍降级）。

2. **参考分镜 vs 实际截图**：对比 `02_inputs/keyframe_collapsed.png` / `keyframe_mid_transition.png` / `keyframe_expanded.png` 与 `04_rubric/screenshots/actual_*.png`。

3. **Rubric 严格度与外部评测通用性**：检查 `04_rubric/verify_rubric.py` 零私有钩子依赖、公开 `data-testid` 定位契约并支持 `--dist`/`--url`；事件监听在导航前挂载，对比度支持 `rgba` alpha 混合实测，Q-01 校验时长与缓动曲线，Q-03 覆盖全生命周期 WAAPI 属性并实测播放期 rAF 强制重排读取次数为 0，F-06 同时实测手动开关与系统 `prefers-reduced-motion: reduce`。

4. **干净环境复现**：克隆本仓库后执行 `cd 03_reference_solution && npm ci && npm run build && cd .. && node 04_rubric/verify_rubric.mjs`。

5. **版权与合规**：检查全仓库是否存在外部 URL/CDN、版权素材、隐私数据或敏感信息泄露。