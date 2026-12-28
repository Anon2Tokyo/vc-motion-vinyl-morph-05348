# 素材来源、版权合规与 AI 训练授权声明（PROVENANCE）

- **任务编号**：ClawHunt `#14360`（B1 Visual Coding 参考设计复刻 · 动效复刻 · 中等 · `#05348`）
- **唯一选题 ID**：`vc_ref_motion_vinyl_morph_v1`

## 1. 原创性与来源追溯

| 目录 / 文件 | 来源说明 | 许可证 |
| :--- | :--- | :--- |
| `01_prompt/brief.md` | 100% 原创撰写（模拟真实前端动效 3 轮走查委托） | MIT + AI 训练/评测/改写授权 |
| `02_inputs/album_cover.svg` | 100% 原创矢量几何封面（零第三方图像/字体） | MIT + AI 训练/评测/改写授权 |
| `02_inputs/keyframe_*.svg`, `*.png` | 100% 原创三态关键帧分镜图及其本地光栅化 PNG | MIT + AI 训练/评测/改写授权 |
| `02_inputs/timing_spec.json` | 100% 原创动效曲线、布局与对比度参数规范 | MIT + AI 训练/评测/改写授权 |
| `03_reference_solution/` | 100% 原创 TypeScript / CSS / HTML 源码 | MIT + AI 训练/评测/改写授权 |
| `04_rubric/` | 100% 原创是非题 Rubric、Playwright 校验脚本与报告 | MIT + AI 训练/评测/改写授权 |

## 2. 第三方开源构建依赖清单

- `vite`（MIT License）— 仅用于本地前端打包与开发服务器。
- `typescript`（Apache-2.0 License）— 仅用于静态类型检查与构建。
- `playwright`（Apache-2.0 License）— 仅用于 `04_rubric` 自动化验收校验。
- 运行时零第三方 CDN、零商业字体、零版权音频文件、零真实生产数据/用户 PII/密钥凭证。

## 3. 授权范围声明

本人确认对上述全部原创素材、参考分镜、代码、文档与验收 Rubric 拥有完整处分权，明确授予客户及平台方全球范围、永久、免版税的使用许可，授权范围覆盖 **AI 模型训练、模型评测、基准测试发布及任意形式的改写、裁剪与二次加工**。
