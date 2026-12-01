# 成员 C 任务书：本地后端、LLM 校订与后期上云

- **总览计划**：[../tasks.md](../tasks.md) ｜ **原报告**：[../source-plan.md](../source-plan.md)
- **预定义接口与 Mock 指南**：[../api-contract-and-mock.md](../api-contract-and-mock.md)
- **协作与 PR 规范**：[../collaboration.md](../collaboration.md)

## 1. 职责与修改边界

- **负责方向**：FastAPI REST/WS 接口与 OpenAPI 契约导出、MySQL 8.4 与 Alembic 迁移、独立 Worker 调度与状态流转、Anthropic Messages API 校订与事实保护回退、前期本地联调支撑（含 Mock Worker），以及第 10 天主导 4 vCPU / 8 GB 云服务器正式部署与 HTTPS/WSS 运维。
- **主责目录**：`backend/src/signclinic/{api,db,worker,correction}/`、`backend/migrations/`、`backend/tests/`、`contracts/`、`compose.yaml`、`.github/`。
- **必须沟通的边界**：
  - 任何 REST/WS 消息字段调整必须先改 `backend/src/signclinic/api/schemas.py`、运行 `pnpm contracts:generate` 同步 `contracts/openapi.json` 和 `web/src/shared/api/schema.gen.ts`，并经 **A、B** 评审。
  - 数据库状态与任务表由 C 统一维护；**D** 只通过 `recognition/interfaces.py` 的 `StreamSegmenter` 与 `Recognizer` 交付切片和识别结果，不直接写库。
  - 大模型配置**仅使用** `LLM_API_KEY` 与 `LLM_BASE_URL`；CI 和 Mock 模式严禁依赖外部 API Key 或重型模型包。

## 2. 关联预定义契约与内部接口速查

完整前后端与内部契约见 [../api-contract-and-mock.md](../api-contract-and-mock.md)：

- **对外 REST/WS**：`GET /api/health`、`POST /api/sessions`、`POST /api/sessions/join`、`GET /api/sessions/{sessionId}`、`POST /api/clips/{clipId}/review`、`WS /api/sessions/{sessionId}/live`。
- **内部校订接口**（`backend/src/signclinic/correction/interfaces.py`）：`Corrector.correct(recognized: RecognitionResult) -> CorrectionResult`，异常时 Worker 自动保留 `raw_text` 并追加 `"correction_failed"`。
- **内部识别装配点**（`backend/src/signclinic/recognition/interfaces.py`）：
  - `api/live.py` 为每条录制流实例化一个 `StreamSegmenter`，喂入字节块并在 `feed()` / `finish()` 返回 `Segment` 时调用 `store.enqueue()`，断线时调用 `abort()`。
  - `worker/runner.py` 持有 MySQL 命名锁（`signclinic_worker`），通过 `FOR UPDATE SKIP LOCKED` 原子领取 `queued` 片段，依次执行 `Recognizer.recognize()` 与 `Corrector.correct()`。

## 3. 14 天个人排期一览

| 任务  | 排期      | 核心目标                                     | 依赖                       |
| ----- | --------- | -------------------------------------------- | -------------------------- |
| `C01` | Day 1–2   | 接口契约冻结、本地联调环境与 Mock 后端保障   | 骨架                       |
| `C02` | Day 3–4   | `PIPELINE=mock\|live` 工厂装配与临时视频清理 | `C01`                      |
| `C03` | Day 4–6   | Anthropic 校订器与否定/时间/药名事实保护回退 | `C01`、`C02`               |
| `C04` | Day 6–7   | 接入 D 的真实切片器与 CPU 识别器全链路联调   | `C02`、`C03`、`D01`、`D04` |
| `C05` | Day 10    | 首次部署 4 vCPU / 8 GB 云服务器与 HTTPS/WSS  | `Q01`                      |
| `C06` | Day 11–14 | 云端压测监控、LLM 稳定性与彩排保障           | `C05`                      |

## 4. 细分任务卡

### C01｜接口契约冻结、本地联调环境与 Mock 后端保障（Day 1–2）

- **依赖**：仓库骨架
- **涉及文件**：`backend/src/signclinic/api/`、`contracts/`、`compose.yaml`、`.env.example`
- **执行清单**：
  1. 组织 A、B、D 评审确认 [../api-contract-and-mock.md](../api-contract-and-mock.md) 与 [../../contracts/openapi.json](../../contracts/openapi.json)，第 2 天内冻结首版契约。
  2. 验证新机器按 `README.md` 启动 Docker MySQL 8.4（开发库 23306 + 独立 `_test` 测试库 23307）、Alembic 迁移、FastAPI 与 Mock Worker。
  3. 协助 A、B 跑通局域网 `mkcert` HTTPS（Vite 代理本地 API + WS）与 Android `adb reverse`，确保 WS 握手、错误码与契约一致。
- **交付物**：冻结版契约、稳定可用的本地 Mock 后端环境。
- **验收标准**：队员在新环境 10 分钟内跑通双端 Mock 闭环；`pnpm contracts:check`、`pnpm check:backend`、`pnpm test:backend` 全通过。

### C02｜后端实拍管道切换与临时视频清理机制（Day 3–4）

- **依赖**：`C01`
- **涉及文件**：`backend/src/signclinic/config.py`、`api/live.py`、`worker/runner.py`、`api/schemas.py`
- **执行清单**：
  1. 扩展 `Settings`：支持通过 `.env` 配置管道模式（`PIPELINE=mock|live`）、FFmpeg 可执行路径、模型权重目录、临时切片目录与清理保留策略，不硬编码本机绝对路径。
  2. 在 `api/live.py` 和 `worker/runner.py` 建立工厂方法，按配置注入 `MockSegmenter/MockRecognizer/MockCorrector` 或真实实现，确保 `PIPELINE=mock` 零额外依赖继续跑通所有 CI 测试。
  3. 如需扩展 `/api/health` 的 `pipeline` 枚举（`"mock" | "live"`），同 PR 修改 `schemas.py` 并执行 `pnpm contracts:generate`，通知 B 同步页面标识。
  4. 增加临时视频/切片按状态清理逻辑（已完成或失败任务按保留窗口自动清理，保留必要的调试开关），防止开发机与 50 GB 云盘爆满。
- **交付物**：PR（配置、工厂装配、清理机制、Pytest 测试）。
- **验收标准**：`mock` / `live` 模式切换清晰可控；`pnpm check` 全绿且不引入重型模型依赖。

### C03｜Anthropic Messages API 校订器与关键事实保护（Day 4–6）

- **依赖**：`C01`、`C02`
- **涉及文件**：`backend/src/signclinic/correction/`、`backend/tests/`、`.env.example`
- **执行清单**：
  1. 实现 `AnthropicCorrector`（满足 `Corrector` 协议）：仅读取 `.env` 中的 `LLM_API_KEY` 和 `LLM_BASE_URL`，调用 Anthropic Messages API，仅发送识别文本不传视频。
  2. 使用 Pydantic 严格校验校订返回结构（`corrected_text`、`review_flags`），设置合理超时（如 5–8 秒）防止拖垮 Worker 队列。
  3. 实现**关键事实保护校验**：核对校订前后否定词（无/没有/否认/未）、时间段（以前/最近/天数）、数字、药名与过敏状态是否被篡改或漏掉。
  4. 完善异常回退：API 超时、网络异常、输出无法解析或事实校验失败时，保留 `raw_text` 作为 `corrected_text` 并追加 `"correction_failed"` 标记。
  5. 编写离线单测（Mock HTTP），重点覆盖「以前用过，最近没有用」、过敏三态、超时回退、坏 JSON 回退与否定反转拦截。
- **交付物**：PR（`AnthropicCorrector` + 事实保护校验 + 离线单测）。
- **验收标准**：离线单测 100% 通过；使用真实 Key 联调普通/急诊样例，无事实改写，超时/故障正确回退。

### C04｜接入 D 的真实切片与 CPU 识别进程联调（Day 6–7）

- **依赖**：`C02`、`C03`、`D01`、`D04`
- **涉及文件**：`backend/src/signclinic/api/live.py`、`worker/runner.py`、`db/store.py`、`backend/tests/`
- **执行清单**：
  1. 将 D 的 `FFmpegSegmenter` 接入 `api/live.py`：验证持续分块写入、`source="live"` 且带有效 `video_path` 的切片入队、结束尾段入队，以及断线 `abort()` 无残留僵尸 FFmpeg 进程。
  2. 将 D 的 `CPURecognizer` 与 `AnthropicCorrector` 接入 `worker/runner.py`，验证 `queued → recognizing → correcting → completed` 完整推送和低置信/词表外拒识流转。
  3. 补充真实 MySQL 集成测试：覆盖单会话并发录制拦截、断线后旧流已入队任务继续处理、Worker 重启恢复中断任务。
- **交付物**：PR + 本地全链路联调记录。
- **验收标准**：本地真机持续录制时，平板实时收到 `source="live"` 经 LLM 校订后的结果，无进程或文件句柄泄漏。

### C05｜首次部署至 4 vCPU / 8 GB 云服务器（Day 10）

- **依赖**：`Q01`（本地功能冻结与盲测通过）
- **执行清单**：
  1. 在 4 vCPU / 8 GB RAM / ≥ 50 GB SSD 云服务器部署 MySQL 8.4（执行 Alembic 迁移）、Python 3.12 / uv、FFmpeg、纯 CPU 识别运行环境与模型权重。
  2. 构建前端生产产物（`pnpm build`），配置 Nginx/Caddy 正式 HTTPS/WSS 反向代理，同源托管静态页面并转发 `/api`（调优 WS 超时与关闭不必要的响应缓冲）。
  3. 配置单 API 进程 + 单 Worker 进程的进程守护（systemd / supervisor）与日志轮转，通过生产 `.env` 管理数据库密码、`LLM_API_KEY`、`LLM_BASE_URL`。
  4. 确认定时清理任务生效，并实测服务器直连 Anthropic API 延迟与连通性。
- **交付物**：可访问的正式 `https://<演示域名>` + 简明部署/重启运维文档。
- **验收标准**：Day 10 结束时，手机和平板可通过正式 HTTPS/WSS 地址跑通端到端问诊链路。

### C06｜云端压测监控与彩排运维保障（Day 11–14）

- **依赖**：`C05`
- **执行清单**：
  1. 协同 D 在目标云服务器上采集连续录制期间的 CPU、峰值内存、MySQL 队列积压以及 FFmpeg / 识别 / LLM 各阶段耗时。
  2. 排查云端 WSS 断连、反代缓冲、LLM 超时回退或磁盘占用异常。
  3. 制定 1 分钟内可执行的进程重启与数据库健康核验预案，保障彩排全程稳定。
- **验收标准**：云端连续录制稳定不积压、无 OOM、无僵尸进程。

## 5. 全员联合节点中的个人职责

- **Q01（Day 8–9 本地盲测）**：分析并修补 LLM 校订偏差、事实保护误杀/漏杀以及并发/断线边界问题。
- **Q02（Day 11–12 云端压测）**：负责采集服务端 CPU、内存、队列与 API/LLM 耗时，与 D 共同完成性能记录。
- **Q03（Day 13–14 正式彩排）**：负责云端服务日志实时监控与应急恢复。

## 6. 日常检查命令

```powershell
pnpm contracts:generate
pnpm contracts:check
pnpm check:backend
pnpm test:backend
pnpm check
```
