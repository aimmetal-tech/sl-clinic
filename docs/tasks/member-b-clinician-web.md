# 成员 B 任务书：前端公共层、平板医护页与演示回放

- **总览计划**：[../tasks.md](../tasks.md) ｜ **原报告**：[../source-plan.md](../source-plan.md)
- **预定义接口与 Mock 指南**：[../api-contract-and-mock.md](../api-contract-and-mock.md)
- **协作与 PR 规范**：[../collaboration.md](../collaboration.md)

## 1. 职责与修改边界

- **负责方向**：共享前端工程（Vite + TypeScript、相对路径代理、公共 REST/WS 客户端、生成类型与快照合并）、Hallmark Dose 青绿会诊主题样式、`/clinician` 平板医护页（建会话、二维码、实时订阅、快照恢复、急诊核对、复核提交）以及 CSL-Clinic「演示数据」回放模式。
- **主责目录**：`web/src/app/`、`web/src/shared/`、`web/src/features/clinician/`、`web/tests/`（公共层与医护端）、`web/package.json` 及公共 CSS。
- **必须沟通的边界**：
  - 修改 `web/src/shared/` 或新增前端依赖前通知 **A**，保持患者端无需改动或同 PR 同步适配。
  - API 类型以 C 通过 `pnpm contracts:generate` 生成的 `web/src/shared/api/schema.gen.ts` 为准，禁止手改生成文件。
  - CSL-Clinic 回放案例选择与参考译文需与 **D** 对齐。

## 2. 关联预定义接口与 Mock 速查

完整字段、状态机与离线 Mock 代码模板见 [../api-contract-and-mock.md](../api-contract-and-mock.md)，B 重点消费以下接口：

| 接口                                    | 用途                               | 关键约束                                                                                                                                                |
| --------------------------------------- | ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/health`                       | 读取后端运行模式                   | `pipeline: "mock"`（后续演进为 `"mock" \| "live"`），用于页面顶部模式状态核对                                                                           |
| `POST /api/sessions`                    | 创建会话                           | 返回 `sessionId`、`pairToken`、`clinicianToken`；按当前站点源拼接二维码链接 `${location.origin}/patient#pair=${pairToken}`                              |
| `GET /api/sessions/{sessionId}`         | 首次读取 / 刷新 / 断线重连快照恢复 | 需 `Authorization: Bearer <clinicianToken>`；返回 `paired`、`streams`、`clips`                                                                          |
| `POST /api/clips/{clipId}/review`       | 提交医生复核状态与备注             | 需医护 Bearer；仅 `status === "completed"` 允许提交（否则 `409`）；`reviewStatus` 为 `pending \| confirmed \| repeat_requested`，`reviewNote` ≤ 2000 字 |
| `WS/WSS /api/sessions/{sessionId}/live` | 医护只读订阅推送                   | 首帧发 `auth`；只接收 `session.snapshot` 与 `clip.updated`（不要发写消息）；按 `clipId` 仅接受更高 `version`，按 `(streamOrder, sequence)` 排序         |

**前期 Mock 策略**：

- **纯前端 Mock**：依据 [../api-contract-and-mock.md](../api-contract-and-mock.md) 第 6 节在 `web/src/shared/` 沉淀标准 Mock 数据集，支持无后端状态下的单测与全部异常 UI 调试。
- **直连内置 Mock Worker**：日常联调直接连 `pnpm dev:api` + `pnpm dev:worker`。

## 3. 14 天个人排期一览

| 任务  | 排期      | 核心目标                                       | 依赖         |
| ----- | --------- | ---------------------------------------------- | ------------ |
| `B01` | Day 1–2   | 公共通信层、标准 Mock 数据集与青绿主题同步     | `C01`        |
| `B02` | Day 2–4   | 平板医护页全状态可视化、异常恢复与版本合并加固 | `B01`        |
| `B03` | Day 5–6   | 普通问诊 / 急诊核对视图与医护复核体验完善      | `B02`、`C03` |
| `B04` | Day 5–7   | CSL-Clinic 回放演示模式（`source="replay"`）   | `B01`、`D02` |
| `B05` | Day 8–9   | 盲测 UI 修复、E2E 补齐与本地冻结               | `Q01`        |
| `B06` | Day 10–14 | 云端平板验收与正式彩排脚本固化                 | `C05`        |

## 4. 细分任务卡

### B01｜前端公共通信层、Mock 数据集与青绿主题基线同步（Day 1–2）

- **依赖**：`C01`（接口契约冻结）
- **涉及文件**：`web/src/shared/api/`、`web/src/app/`、`web/tests/`
- **执行清单**：
  1. 核对 `web/src/shared/api/{http,live,types}.ts` 与 [../api-contract-and-mock.md](../api-contract-and-mock.md) 完全一致，确保所有接口只用相对路径 `/api/...`。
  2. 基于预定义契约沉淀标准前端 Mock fixtures（覆盖 `queued`/`recognizing`/`correcting`/`completed`/`failed`、急诊过敏 3 态、低置信拒识、校订失败回退、`interrupted` 多流、乱序版本合并），方便 A/B 离线编写单测与调试边界 UI。
  3. 维护 Hallmark Dose 青绿会诊样式与无障碍焦点规范，向 A 同步 `shared/` 使用约定。
- **交付物**：稳定的公共通信层与标准 Mock fixtures；通知 A 可复用入口。
- **验收标准**：`pnpm check` 通过；A 无需复制通信实现即可完成患者端开发与单测。

### B02｜平板医护页全状态可视化、错误恢复与版本合并加固（Day 2–4）

- **依赖**：`B01`
- **涉及文件**：`web/src/features/clinician/ClinicianPage.tsx`、`web/src/shared/merge.ts`、`web/tests/`
- **执行清单**：
  1. 补齐 `reviewFlags` 中文映射：`time`、`negation`、`uncertain`、`low_confidence`、`out_of_vocab`、`allergy`、`medication`、`correction_failed`，未知 flag 原样兜底不报错。
  2. 打磨全状态展示：`queued` / `recognizing` / `correcting` 进度态、`failed` 错误提示、校订失败回退原文提示、`interrupted` 中断提示。
  3. 加固断线自动重连 + `GET /api/sessions/{sessionId}` 快照恢复，确保 `mergeSnapshot` / `mergeClips` 绝不让旧快照覆盖高 `version` 片段，并补齐乱序合并、多流排序的 Vitest 单测。
  4. 复核平板横屏（1024px–1280px）与窄屏（375px）布局，确保长列表点击选段自动滚入视野、无溢出。
- **交付物**：PR（医护页 + 合并逻辑 + 单测）。
- **验收标准**：使用 Mock 数据集与本地 Mock Worker 均可验证全状态切换、刷新恢复与版本不回退。

### B03｜普通问诊 / 急诊核对视图与医护复核体验完善（Day 5–6）

- **依赖**：`B02`、`C03`（真实校订与 flags 联调）
- **涉及文件**：`web/src/features/clinician/`、`web/src/app/styles.css`、`web/e2e/`
- **执行清单**：
  1. 支持普通问诊与急诊核对清晰呈现，在急诊场景突出展示过敏三态（有/无/不清楚）、否定、时间、药名及待核对数量提醒。
  2. 优化复核交互：展示校订文本与识别原文对照；仅 `status === "completed"` 允许提交「已核对 / 请患者重述」及备注；切换片段时准确加载对应备注，保存中防重复点击，保存失败保留文本并提示错误。
  3. 准确展示数据来源标识：`模拟识别 (mock)` / `实拍识别 (live)` / `演示回放 (replay)`，当后端切换真实管道后顶部与卡片标签同步反映真实状态，绝不混淆来源。
- **交付物**：PR + 急诊/复核单测与 E2E 更新。
- **验收标准**：急诊关键项视觉辨识度高；复核保存、刷新恢复、未完成 409 拦截完全符合契约。

### B04｜CSL-Clinic 回放演示模式（`source="replay"`）（Day 5–7）

- **依赖**：`B01`、与 D 敲定 CSL-Clinic 回放样例
- **涉及文件**：`web/src/features/clinician/`、前端静态演示配置与测试
- **执行清单**：
  1. 在医护页提供独立的「演示回放（CSL-Clinic）」模式，采用统一 `ClipView` 数据结构且固定 `source: "replay"`，**不写入 MySQL 真实会话表**。
  2. 支持播放选定的 CSL-Clinic 演示视频并逐段展示参考译文与核对标记，页面醒目标注「演示数据」。
  3. 支持一键在「实拍问诊」与「演示回放」之间无损切换，并在界面或文档中注明 CSL-Clinic 样本来源与使用条件。
- **交付物**：PR（回放模式 + 静态剧本 + 来源说明 + 单测）。
- **验收标准**：回放数据与真实实拍会话完全隔离、来源标识清晰，可作为现场演示长陈述与弱网兜底方案。

### B05｜盲测 UI 修复与本地验收冻结（Day 8–9）

- **依赖**：`Q01`（盲测反馈）
- **执行清单**：
  1. 配合 D 参与录样/盲测，收集医护视角下的信息密度、核对效率与异常文案问题并集中修复。
  2. 补齐 Playwright E2E（覆盖急诊核对、校订回退、回放切换），确认 `pnpm check`、Hallmark 样式检查与 `pnpm test:e2e` 全部通过。
- **验收标准**：本地冻结版自动化测试全绿，平板界面清晰无误导。

### B06｜云端平板验收与正式演示彩排脚本固化（Day 10–14）

- **依赖**：`C05`（云端上线）
- **执行清单**：
  1. 在正式演示平板上验证云端 HTTPS 二维码生成、WSS 长连接稳定性、刷新恢复、复核持久化与回放兜底切换。
  2. 协同 C、D 固化普通问诊、急诊核对、断线恢复与回放兜底四段彩排脚本（含预期结果与切换时机）。
- **验收标准**：正式演示平板全流程稳定流畅，演示脚本经过全员演练确认。

## 5. 全员联合节点中的个人职责

- **Q01（Day 8–9 本地盲测）**：记录并修复医护端展示歧义，确保实拍/Mock/回放来源清晰可辨。
- **Q02（Day 11–12 云端压测）**：配合观察平板端实时渲染延迟与长列表连续刷新稳定性。
- **Q03（Day 13–14 正式彩排）**：主导平板医护端操作、急诊核对演示与回放兜底切换。

## 6. 日常检查命令

```powershell
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test:web
pnpm check
pnpm test:e2e
```
