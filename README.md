# B1 Visual Coding 参考设计复刻 · 动效复刻 · 中等（`#05348` / Task `#14360`）

**选题**：唱片播放器共享元素展开（Shared-Element FLIP Morph）+ 黑胶惯性缓停 + 磁吸进度条 + 下拉阻尼关闭  
**唯一选题 ID**：`vc_ref_motion_vinyl_morph_v1`

## 目录结构（四部分齐全）

```text
.
├── README.md                              # 总览与复现验收指引
├── LICENSE                                # MIT 开源许可
├── PROVENANCE.md                          # 原创来源、第三方开源清单与 AI 训练/评测/改写授权声明
├── 01_prompt/
│   └── brief.md                           # 真实 3 轮演进委托书（V1 -> V2 -> V3）
├── 02_inputs/
│   ├── album_cover.svg                    # 100% 原创矢量几何封面
│   ├── timing_spec.json                   # 精确贝塞尔曲线、420ms/40ms 时序、弹簧与对比度规范
│   ├── keyframe_collapsed.svg / .png      # 折叠态参考分镜图
│   ├── keyframe_mid_transition.svg / .png # 过渡中帧参考分镜图
│   └── keyframe_expanded.svg / .png       # 展开态参考分镜图
├── 03_reference_solution/
│   ├── package.json & package-lock.json   # 锁定 Vite 5.4.11 + TypeScript 5.6.3 零外链依赖
│   ├── index.html & src/main.ts & styles.css
│   └── README.md                          # 干净环境一键构建与运行说明
└── 04_rubric/
    ├── rubric.md & rubric.json            # 视觉/功能/定量 16 项是非题验收标准
    ├── verify_rubric.py & verify_rubric.mjs
    ├── verification_report.json           # 无头 Chromium 真实运行测量报告
    ├── uniqueness_check.json              # 唯一选题 ID 与核心文件 SHA-256 指纹
    └── screenshots/                       # 真实运行三态截图
```

## 一键构建与自动化验收

```bash
cd 03_reference_solution
npm ci
npm run build
cd ..
node 04_rubric/verify_rubric.mjs
```
