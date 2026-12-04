# 焦栈

显微摄影工作台：焦点合成（焦栈）与**双方向斜边分辨能力验收**（Slanted-edge SFR / MTF50）。

## 本地启动

使用 Node.js 22。

```sh
npm ci
npm run dev
```

Vite 开发服务器默认 http://localhost:5173 ；Docker 部署映射到 http://localhost:8053（可用 `FOCUS_STACK_PORT` 覆盖宿主机端口）。

顶栏切换「焦点合成 / 分辨验收」两个工作台。

## Docker

```sh
docker compose up --build
```

打开 http://localhost:8053。

## 分辨验收工作台

「分辨验收」实现题述的完整验收流程（纯 TypeScript 引擎，无第三方图像依赖）：

1. **导入带实长的斜边标版**：可多选自己的照片，或一键载入内置合成示例 `public/acceptance/edge-target-1..5.png`（5 张 1280×960 相位/焦位帧 + `target-manifest.json`，标尺 250px=100µm，即 0.4µm/px）。
2. **标定与误差界**：填写 µm/px，或在图上拖量标尺反算；填写「标版边缘模糊界」（µm）与「对齐误差界」（px），参与保守光学区间与门控。
3. **按焦位/位置选择同方向边组**：自动 Hough 检测近 H/V 直边（点击虚线候选加入），也可沿边手绘；每条边可切换 H/V 剖面方向、纳入/移出、删除。
4. **角落短边 + 互补像素相位**：多条照片的亚像素相位在 ESF 样本层融合，相位覆盖直方图与同边轨跨照片配对 z/Δσ 作为「同一局部光学响应」证据；一致性采用 z<2 或 Δσ≤0.18px 等价裕度门控。
5. **陷阱防护**：示例中顶部邻近区有两条更长但局部离焦/方向不对称的边（σ≈1.41/1.97px），默认排除；可一键并入主比较复现「局部离焦伪装成方向差异」（Δ 放大约 2.3×）。
6. **共同尺度与可比频段**：两方向共用 µm/px；给出可靠频段交集与 ΔMTF 曲线及保守带；方向差用层级 bootstrap（组重采样＋组内行抽样）给 95% CI、z 与相对差（12% 工程判别阈）；误差界传播产生保守光学 Δ 区间门控。
7. **留出验证**：CH3/CV3 两条同条件短边不参与拟合，用拟合池预测 σ/MTF 与实测对比。
8. **点击结果看证据**：点击任意边段或边组，底部面板展示 ESF（含 erf 拟合）、经验/高斯 MTF、MTF50、相位分布、同轨互补相位、剖面半宽 R 扫描的空间范围取舍。
9. **导出**：右侧可导出 Markdown 报告与完整 JSON 结果。

### 离线复现示例分析与报告

```sh
npm run acceptance:generate   # 重新生成 public/acceptance 标版 PNG 与 manifest
npm run acceptance:report     # 用同一引擎跑全部 26 条边，产出 reports/acceptance-report.md 与 acceptance-results.json
npm run acceptance:smoke      # 面板 SSR 渲染冒烟（需先有 reports/acceptance-results.json）
```

示例数据下的结论（详见 `reports/acceptance-report.md`）：

- H/V MTF50 ≈ 0.443 / 0.421 cyc/µm，Δ(H−V) ≈ +0.022 cyc/µm，层级 bootstrap 95% CI 跨 0，相对差约 5%（<12% 判别阈）→ **方向分辨差本身低于可判别水平**。
- 重叠可比频段约 0.125–0.65 cyc/µm（像素 0.05–0.26 cyc/px）。
- 角落边实长仅 13.6–15.2µm、每方向仅 2 条物理边轨 → **取样不足**，互补帧仅部分补偿。
- 计入边缘模糊/对齐/孔径误差界后保守 Δ 区间跨 0 → **两方向在验收意义上无法比较**；留出边验证通过、互补帧响应一致、陷阱边被门控拦截。

## 目录结构

- `src/app/`：应用外壳与工作台切换。
- `src/features/sequence|composite|inspection|regions|export/`：原有焦点合成功能。
- `src/features/acceptance/`：分辨验收（`lib/` 为 SFR/MTF/检测/融合/报告引擎，`ui/` 为面板与图表，`model/` 为类型与状态）。
- `scripts/generate-target.ts`、`scripts/run-acceptance.ts`、`scripts/png.ts`：标版生成、离线分析与零依赖 PNG 编解码。
- `reports/`：离线分析产物。
