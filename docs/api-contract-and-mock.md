# 后端预定义接口契约与前端 Mock 指南

本文档预先冻结手语医疗问诊 Demo 的**全部前后端接口契约（REST + WebSocket）**、**后端内部算法/校订交接接口**以及**前端离线 Mock 数据规范**。

- **唯一类型来源**：[backend/src/signclinic/api/schemas.py](../backend/src/signclinic/api/schemas.py)
- **自动生成产物**：[contracts/openapi.json](../contracts/openapi.json) 与 [web/src/shared/api/schema.gen.ts](../web/src/shared/api/schema.gen.ts)（禁止手改；修改 `schemas.py` 后运行 `pnpm contracts:generate` 同步）
- **前端公共类型封装**：[web/src/shared/api/types.ts](../web/src/shared/api/types.ts)

> **为什么先冻结接口？**  
> 只要 A、B、C、D 严格遵守本文档的字段名、枚举值与状态机，前端（A、B）即可在第 1 天起用纯前端 Mock 或本地 Mock Worker 并行开发全部页面与异常状态，无需等待后端真实 LLM 校订或算法模型完成。

---

## 1. 全局通用约定

| 约定项       | 规范说明                                                                                                                                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| 请求基址     | 前端**一律使用相对路径** `/api/...`；本地由 Vite 代理转发至 `http://127.0.0.1:8000`，上云由反向代理统一转发，禁止硬编码域名、IP 或端口。         |
| 字段风格     | 所有 REST JSON 与 WebSocket JSON 字段统一使用 **`camelCase`**（后端 Pydantic 配置 `alias_generator=to_camel`）。                                 |
| 严格校验     | 后端模型启用 `extra="forbid"`，**请求体与 WS 消息禁止携带契约未定义的冗余字段**，否则 REST 返回 `422`、WS 返回 `error` 并断连。                  |
| 身份鉴权     | REST 受保护接口在 Header 携带 `Authorization: Bearer <token>`；WebSocket 连接后 10 秒内发送首条 JSON `{"type":"auth","token":"..."}` 鉴权。      |
| 权限隔离     | `clinicianToken` 仅用于医护端读取快照、订阅推送、提交复核；`patientToken` 仅用于患者端建立 WS 推流。两者跨角色或跨会话调用均返回 `403` / `401`。 |
| 错误响应     | 业务错误统一返回 `{"detail": "<中文可读提示>"}`；参数校验错误返回 FastAPI 标准 `422 HTTPValidationError`。                                       |
| 数据来源标识 | 每条片段必须携带 `source`：`mock`（模拟 Worker）、`live`（真实 CPU 识别）、`replay`（CSL-Clinic 演示回放）。界面必须始终明确区分来源，不得伪装。 |

---

## 2. REST 接口完整契约

### 2.1 健康检查

- **Endpoint**：`GET /api/health`
- **鉴权**：无
- **用途**：检查 API 与 MySQL 连通性以及当前后端运行模式。

**200 OK**

```json
{
  "status": "ok",
  "pipeline": "mock"
}
```

> 演进说明：当前 Mock 闭环固定返回 `pipeline: "mock"`；D04 / C02 接入真实识别与校订后，C 将按同 PR 规范扩展为 `"mock" | "live"` 并重新运行 `pnpm contracts:generate`。

**503 Service Unavailable**

```json
{
  "detail": "数据库不可用"
}
```

---

### 2.2 创建问诊会话（医护端 B 调用）

- **Endpoint**：`POST /api/sessions`
- **鉴权**：无
- **请求体**：空对象 `{}` 或无请求体
- **用途**：医生平板点击「创建会话 / 新建会话」时调用。后端签发一次性配对令牌（有效期 **15 分钟**，被消费后立即失效）及医护凭据。

**201 Created**

```json
{
  "sessionId": "5a8b7c6d-1234-4e56-89ab-0123456789ab",
  "pairToken": "kP9x2mN8qR4tV6wY1zA3bC5dE7fG9hJ0kL2mN4pQ6rS",
  "clinicianToken": "tU8vW0xY2zA4bC6dE8fG0hI2jK4lM6nO8pQ0rS2tU4v"
}
```

**前端约定**：

1. 二维码链接按当前站点源拼接：`${location.origin}/patient#pair=${encodeURIComponent(pairToken)}`。
2. 凭据存入医护端 `sessionStorage`（不存 `localStorage`，不放 URL query）。

---

### 2.3 患者扫码加入会话（患者端 A 调用）

- **Endpoint**：`POST /api/sessions/join`
- **鉴权**：无
- **用途**：患者手机打开 `/patient#pair=<pairToken>` 后，点击「加入问诊」用一次性 `pairToken` 换取 `patientToken`。

**Request Body**

```json
{
  "pairToken": "kP9x2mN8qR4tV6wY1zA3bC5dE7fG9hJ0kL2mN4pQ6rS"
}
```

| 字段        | 类型     | 约束                | 说明                      |
| ----------- | -------- | ------------------- | ------------------------- |
| `pairToken` | `string` | 必填，长度 `1..128` | URL hash 中读取的配对令牌 |

**200 OK**

```json
{
  "sessionId": "5a8b7c6d-1234-4e56-89ab-0123456789ab",
  "patientToken": "aB1cD2eF3gH4iJ5kL6mN7oP8qR9sT0uV1wX2yZ3aB4c"
}
```

**常见错误**

| HTTP 状态码 | 响应示例                                           | 触发条件                                   |
| ----------- | -------------------------------------------------- | ------------------------------------------ |
| `401`       | `{"detail": "配对码已失效，请让医生重新创建会话"}` | `pairToken` 不存在、已被使用或超过 15 分钟 |
| `422`       | `{"detail": [...]}`                                | 缺少 `pairToken` 或长度不合法              |

**前端约定**：加入成功后立即执行 `history.replaceState(null, '', location.pathname)` 清除地址栏中的 `#pair=...`，并将 `{ sessionId, token: patientToken }` 写入 `sessionStorage`。

---

### 2.4 读取会话快照（医护端 B 调用）

- **Endpoint**：`GET /api/sessions/{sessionId}`
- **鉴权**：`Authorization: Bearer <clinicianToken>`（仅医护角色）
- **用途**：初次进入会话、页面刷新或 WebSocket 断线重连后，拉取完整配对状态、录制流列表和片段结果列表。

**200 OK (`SessionSnapshot`)**

```json
{
  "sessionId": "5a8b7c6d-1234-4e56-89ab-0123456789ab",
  "paired": true,
  "streams": [
    {
      "streamId": "11111111-2222-4333-8444-555555555555",
      "ordinal": 1,
      "state": "completed",
      "bytesReceived": 482310
    },
    {
      "streamId": "66666666-7777-4888-8999-aaaaaaaaaaaa",
      "ordinal": 2,
      "state": "recording",
      "bytesReceived": 131072
    }
  ],
  "clips": [
    {
      "clipId": "c0000001-0000-4000-8000-000000000001",
      "sessionId": "5a8b7c6d-1234-4e56-89ab-0123456789ab",
      "streamId": "11111111-2222-4333-8444-555555555555",
      "streamOrder": 1,
      "sequence": 1,
      "startMs": 0,
      "endMs": 3020,
      "source": "mock",
      "status": "completed",
      "version": 4,
      "rawText": "以前用过，最近没有用",
      "correctedText": "以前用过，最近没有用",
      "reviewFlags": ["time", "negation"],
      "reviewStatus": "pending",
      "reviewNote": "",
      "error": null
    }
  ]
}
```

**常见错误**

| HTTP 状态码 | 响应示例                                                    | 触发条件                                |
| ----------- | ----------------------------------------------------------- | --------------------------------------- |
| `401`       | `{"detail": "缺少会话凭据"}` / `{"detail": "会话凭据无效"}` | 未传 Bearer Token 或 Token 不属于该会话 |
| `403`       | `{"detail": "当前身份不能执行此操作"}`                      | 使用 `patientToken` 访问医护快照        |
| `404`       | `{"detail": "会话不存在"}`                                  | `sessionId` 不存在                      |

---

### 2.5 提交医护复核结果（医护端 B 调用）

- **Endpoint**：`POST /api/clips/{clipId}/review`
- **鉴权**：`Authorization: Bearer <clinicianToken>`（仅所属会话的医护角色）
- **用途**：医生对已完成识别的片段标记「已核对 / 请患者重述」并保存复核备注。成功后 `clip.version` 自增 1，服务端也会通过 WS 广播 `clip.updated`。

**Request Body (`ReviewRequest`)**

```json
{
  "reviewStatus": "confirmed",
  "reviewNote": "已与患者当面确认：既往用过该药，近期停用。"
}
```

| 字段           | 类型                                             | 约束                          | 说明         |
| -------------- | ------------------------------------------------ | ----------------------------- | ------------ |
| `reviewStatus` | `"pending" \| "confirmed" \| "repeat_requested"` | 必填                          | 复核状态     |
| `reviewNote`   | `string`                                         | 选填，默认 `""`，最长 2000 字 | 医护复核备注 |

**200 OK (`ClipView`)**

```json
{
  "clipId": "c0000001-0000-4000-8000-000000000001",
  "sessionId": "5a8b7c6d-1234-4e56-89ab-0123456789ab",
  "streamId": "11111111-2222-4333-8444-555555555555",
  "streamOrder": 1,
  "sequence": 1,
  "startMs": 0,
  "endMs": 3020,
  "source": "mock",
  "status": "completed",
  "version": 5,
  "rawText": "以前用过，最近没有用",
  "correctedText": "以前用过，最近没有用",
  "reviewFlags": ["time", "negation"],
  "reviewStatus": "confirmed",
  "reviewNote": "已与患者当面确认：既往用过该药，近期停用。",
  "error": null
}
```

**常见错误**

| HTTP 状态码   | 响应示例                                                              | 触发条件                      |
| ------------- | --------------------------------------------------------------------- | ----------------------------- |
| `401` / `403` | `{"detail": "会话凭据无效"}` / `{"detail": "当前身份不能执行此操作"}` | 凭据错误、跨会话或患者越权    |
| `404`         | `{"detail": "片段不存在"}`                                            | `clipId` 不存在               |
| `409`         | `{"detail": "片段尚未完成，暂不能复核"}`                              | `clip.status !== "completed"` |
| `422`         | `{"detail": [...]}`                                                   | 枚举值非法或备注超长          |

---

### 2.6 关于 CSL-Clinic 回放演示模式的接口决策

- **原则**：CSL-Clinic 回放用于展示较长陈述和彩排兜底，**不写入真实 MySQL 会话表**，避免污染实拍数据与复核记录。
- **实现方式**：由 B 在前端维护只读静态回放剧本（遵循统一的 `ClipView` 数据结构，固定 `source: "replay"`），并在 UI 明确标注「演示数据 / CSL-Clinic 回放」。
- **零阻塞**：无需等待后端新增回放 API；如后期需要将演示视频文件托管在静态目录，统一放在前端静态资源路径并在回放卡片展示来源说明与使用条件。

---

## 3. 核心数据结构与状态机

### 3.1 `ClipView` 字段详解

| 字段            | TypeScript 类型                                                        | 说明                                                     |
| --------------- | ---------------------------------------------------------------------- | -------------------------------------------------------- |
| `clipId`        | `string`                                                               | 片段唯一 UUID                                            |
| `sessionId`     | `string`                                                               | 所属问诊会话 ID                                          |
| `streamId`      | `string`                                                               | 所属录制流 ID                                            |
| `streamOrder`   | `number`                                                               | 会话内第几条录制流（从 1 开始递增）                      |
| `sequence`      | `number`                                                               | 单条录制流内第几个切片（从 1 开始递增）                  |
| `startMs`       | `number`                                                               | 片段在当前录制流中的起始毫秒                             |
| `endMs`         | `number`                                                               | 片段在当前录制流中的结束毫秒                             |
| `source`        | `"mock" \| "live" \| "replay"`                                         | 结果来源：模拟 / 实拍 / 回放                             |
| `status`        | `"queued" \| "recognizing" \| "correcting" \| "completed" \| "failed"` | 后端异步处理状态                                         |
| `version`       | `number`                                                               | 单调递增版本号（每次状态/文本/复核变更 +1）              |
| `rawText`       | `string`                                                               | 识别模块原始输出文本（未完成前为空串 `""`）              |
| `correctedText` | `string`                                                               | LLM 校订后文本（校订失败时回退为 `rawText`）             |
| `reviewFlags`   | `string[]`                                                             | 需医生重点核对的标记数组（见 3.3）                       |
| `reviewStatus`  | `"pending" \| "confirmed" \| "repeat_requested"`                       | 医护复核状态（独立于 `status`）                          |
| `reviewNote`    | `string`                                                               | 医护复核备注                                             |
| `error`         | `string \| null`                                                       | 仅 `status === "failed"` 时给出可读错误说明，否则 `null` |

### 3.2 `StreamView` 字段详解

| 字段            | TypeScript 类型                               | 说明                                                 |
| --------------- | --------------------------------------------- | ---------------------------------------------------- |
| `streamId`      | `string`                                      | 录制流唯一 UUID                                      |
| `ordinal`       | `number`                                      | 会话内流序号（从 1 开始递增）                        |
| `state`         | `"recording" \| "completed" \| "interrupted"` | 录制中 / 正常结束 / 异常中断                         |
| `bytesReceived` | `number`                                      | 后端累计收到的视频字节数（正常结束或中断收尾时落库） |

### 3.3 状态流转与 `reviewFlags` 标准约定

```text
Clip.status:
  queued ──▶ recognizing ──▶ correcting ──▶ completed
                 │                              ▲
                 │ (识别异常 / Worker 中断)       │ (校订异常: 回退 rawText + correction_failed)
                 ▼                              │
               failed                   ────────┘

Clip.reviewStatus (仅 status == completed 允许修改):
  pending ──▶ confirmed | repeat_requested
```

| `reviewFlags` 取值  | 前端展示建议         | 产生来源                                                     |
| ------------------- | -------------------- | ------------------------------------------------------------ |
| `time`              | 时间                 | 识别或校订检测到时间/时长信息（如「以前」「三天」）          |
| `negation`          | 否定                 | 识别或校订检测到否定表达（如「没有药物过敏」「最近没有用」） |
| `uncertain`         | 含义不确定           | 患者表达不清楚或语义含混（如「过敏情况不清楚」）             |
| `low_confidence`    | 低置信待核对         | 真实模型置信度低于阈值（D04 接入）                           |
| `out_of_vocab`      | 词表外动作           | 识别判定超出 8–12 条核心短句词表（D04 接入）                 |
| `allergy`           | 过敏信息             | 涉及药物/食物过敏关键项（急诊重点高亮）                      |
| `medication`        | 用药信息             | 涉及药名或剂量（急诊重点高亮）                               |
| `correction_failed` | 校订失败，已保留原文 | LLM 超时、响应不可解析或触发事实保护回退（C02）              |

> 前端兼容要求：对未知的 `reviewFlags` 字符串做原样兜底展示，避免后端新增 flag 时前端报错。

---

## 4. WebSocket 实时通道契约

- **Endpoint**：`ws://<host>/api/sessions/{sessionId}/live`（HTTPS 站点自动切换 `wss://`）
- **鉴权超时**：建连后 **10 秒内**未发送合法 `auth` 消息，服务端返回 `error` 并以 Close Code `1008` 断开。
- **正常关闭码**：`1000`；**协议错误/鉴权失败/业务拒绝关闭码**：`1008`。

### 4.1 客户端上行消息 (`ClientEvent` + 二进制帧)

| 类型       | 格式          | 适用角色    | 字段与约束                                                                                                                                                             |
| ---------- | ------------- | ----------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 鉴权       | JSON 文本帧   | 患者 / 医护 | `{"type":"auth","token":"<roleToken>"}`（首条必发）                                                                                                                    |
| 开始录制   | JSON 文本帧   | 仅患者      | `{"type":"recording.start","mimeType":"video/webm;codecs=vp8"}`；基础类型仅允许 `video/webm` 或 `video/mp4`，单连接仅允许 1 条流，单会话仅允许 1 条活跃 `recording` 流 |
| 视频数据块 | **Binary 帧** | 仅患者      | `MediaRecorder` 产出的 `Blob`；按序发送，单帧上限 **8 MiB**；同一流内拼接成完整容器流，不可把单块当独立视频                                                            |
| 结束录制   | JSON 文本帧   | 仅患者      | `{"type":"recording.stop","streamId":"<streamId>"}`；必须在收到并发送完最后一个 `dataavailable` 尾块后发送                                                             |

### 4.2 服务端下行消息 (`ServerEvent`)

```json
// 1. 鉴权通过
{"type": "auth.ok", "role": "patient"}
{"type": "auth.ok", "role": "clinician"}

// 2. 录制流创建成功（患者收到后才启动 MediaRecorder）
{"type": "recording.started", "streamId": "11111111-2222-4333-8444-555555555555"}

// 3. 录制流尾块落盘并完成尾段入队（随后服务端以 1000 关闭患者 WS）
{"type": "recording.stopped", "streamId": "11111111-2222-4333-8444-555555555555"}

// 4. 会话快照推送（仅医护端：鉴权后、配对变化、流状态变化时推送）
{"type": "session.snapshot", "session": { "...SessionSnapshot..." }}

// 5. 单个片段更新推送（仅医护端：status / text / reviewStatus / version 变化时推送）
{"type": "clip.updated", "clip": { "...ClipView..." }}

// 6. 错误通知（随后服务端以 1008 关闭连接）
{"type": "error", "message": "该会话已有录制流，请先结束当前录制"}
```

### 4.3 患者端与医护端关键交互规则

1. **患者端推流顺序**：`连接 WS` → 发 `auth` → 等 `auth.ok` → 发 `recording.start` → 等 `recording.started(streamId)` → 启动 `MediaRecorder.start(1000)` → 每次 `dataavailable` 按序发 Binary 帧 → 点击结束 → 停止 `MediaRecorder` 并等待最后一块 `dataavailable` 发完 → 发 `recording.stop(streamId)` → 等 `recording.stopped` → 释放摄像头轨道。
2. **发送积压保护**：每次发送 Binary 前检查 `ws.bufferedAmount`，超过 **4 MiB** 时主动中断录制、释放摄像头、关闭 WS 并提示用户网络拥堵。
3. **断线容错**：患者端未发送 `recording.stop` 即断开时，后端将旧流标为 `interrupted`，已入队片段仍由 Worker 继续处理；患者重新点击「开始录制」时重新建立 WS 并分配新的 `streamId`（`ordinal + 1`）。
4. **医护端合并规则**：医护端同时接收 `session.snapshot`、`clip.updated` 与重连时的 `GET /api/sessions/{sessionId}`，必须按 `clipId` 比较版本号——**仅当 `incoming.version > current.version` 时更新**，列表始终按 `(streamOrder ASC, sequence ASC)` 排序，禁止按到达顺序直接 push。

---

## 5. 后端内部交接契约（C ↔ D）

为避免 C（后端/校订）与 D（FFmpeg 切片/CPU 识别）相互阻塞，代码已冻结以下 Python `Protocol`（位置：[backend/src/signclinic/recognition/interfaces.py](../backend/src/signclinic/recognition/interfaces.py) 与 [backend/src/signclinic/correction/interfaces.py](../backend/src/signclinic/correction/interfaces.py)）：

### 5.1 连续流切片器 `StreamSegmenter`（D 实现，C 在 WS 收块时调用）

```python
@dataclass(frozen=True)
class Segment:
    sequence: int
    start_ms: int
    end_ms: int
    source: Literal["mock", "live"]
    video_path: Path | None  # 真切片必须指向已封口、可独立解码的视频文件

class StreamSegmenter(Protocol):
    def feed(self, data: bytes, elapsed_ms: int) -> list[Segment]: ...
    def finish(self, elapsed_ms: int) -> list[Segment]: ...
    def abort(self) -> None: ...
```

- **边界约束**：每条录制流实例化一个 `StreamSegmenter`；D 只负责输出已封口片段与清理自身子进程，**不直接操作 MySQL**；C 负责调用 `store.enqueue()` 写入 `clips` 表。

### 5.2 手语识别器 `Recognizer`（D 实现，C 的 Worker 进程调用）

```python
@dataclass(frozen=True)
class RecognitionInput:
    sequence: int
    source: str
    video_path: Path | None

@dataclass(frozen=True)
class RecognitionResult:
    label_id: str
    raw_text: str
    confidence: float | None
    review_flags: tuple[str, ...] = ()

class Recognizer(Protocol):
    def recognize(self, sample: RecognitionInput) -> RecognitionResult: ...
```

- **拒识约束**：当置信度低于阈值或判定词表外动作时，**严禁映射成默认医疗短句**，必须返回拒识结果（如 `label_id="unknown"`、`raw_text="未识别到明确短句，请患者重述或当面确认"`、`review_flags=("low_confidence", "uncertain")` 或 `("out_of_vocab", "uncertain")`）。

### 5.3 LLM 校订器 `Corrector`（C 实现，Worker 在识别完成后调用）

```python
@dataclass(frozen=True)
class CorrectionResult:
    corrected_text: str
    review_flags: tuple[str, ...] = ()

class Corrector(Protocol):
    def correct(self, recognized: RecognitionResult) -> CorrectionResult: ...
```

- **环境变量**：仅使用 `LLM_API_KEY` 与 `LLM_BASE_URL`（Anthropic Messages API）。
- **回退约束**：调用超时、JSON 不可解析或事实保护校验不通过（否定反转、时间/数字/药名/过敏状态被篡改）时，保留 `raw_text` 作为 `corrected_text` 并追加 `"correction_failed"` 标记。

---

## 6. 前端先做 Mock 数据的落地方案（给 A、B）

仓库已提供**两种立即可用的前端开发模式**，A 和 B 可按当前环境自由切换：

### 模式一：直连本地内置 Mock 后端（推荐日常联调）

仓库骨架已经内置完整可用的 FastAPI + MySQL + Mock Worker，无需 FFmpeg / 模型 / LLM Key：

```powershell
pnpm db:up && pnpm db:migrate
pnpm dev:api
pnpm dev:worker
pnpm dev:web
```

- 患者点击「开始录制」后，后端约每 3 秒按序循环产出 4 条 `source="mock"` 预设片段：
  1. `以前用过，最近没有用`（`reviewFlags: ["time", "negation"]`）
  2. `没有药物过敏`（`reviewFlags: ["negation"]`）
  3. `有药物过敏`（`reviewFlags: []`）
  4. `过敏情况不清楚`（`reviewFlags: ["uncertain"]`）

### 模式二：零后端纯前端 Mock 数据集与模拟通道（无 Docker / 单测 / UI 边界调试）

当 A 或 B 需要在**不启动后端和 MySQL** 的情况下调试全部 UI 状态（如急诊高亮、低置信拒识、校订失败回退、识别失败、断线中断、CSL-Clinic 回放、版本乱序合并），可直接基于 [web/src/shared/api/types.ts](../web/src/shared/api/types.ts) 和 `LiveChannel` 接口构造如下标准 Mock 样例（建议由 B 统一维护在 `web/src/shared/mock/` 或单测 fixtures 中，避免 A、B 各写一份）：

```ts
import type { Clip, Created, Joined, ServerEvent, Snapshot } from '../api/types';

export const MOCK_CREATED: Created = {
  sessionId: 'mock-session-001',
  pairToken: 'mock-pair-token-demo',
  clinicianToken: 'mock-clinician-token',
};

export const MOCK_JOINED: Joined = {
  sessionId: 'mock-session-001',
  patientToken: 'mock-patient-token',
};

/** 覆盖全部 UI 状态的片段样例集合 */
export const MOCK_CLIPS: Clip[] = [
  {
    clipId: 'clip-1-1',
    sessionId: 'mock-session-001',
    streamId: 'stream-1',
    streamOrder: 1,
    sequence: 1,
    startMs: 0,
    endMs: 3000,
    source: 'mock',
    status: 'completed',
    version: 4,
    rawText: '以前用过，最近没有用',
    correctedText: '以前用过该药，最近没有使用。',
    reviewFlags: ['time', 'negation'],
    reviewStatus: 'pending',
    reviewNote: '',
    error: null,
  },
  {
    clipId: 'clip-1-2',
    sessionId: 'mock-session-001',
    streamId: 'stream-1',
    streamOrder: 1,
    sequence: 2,
    startMs: 3000,
    endMs: 6000,
    source: 'mock',
    status: 'completed',
    version: 4,
    rawText: '没有药物过敏',
    correctedText: '无已知药物过敏史。',
    reviewFlags: ['negation', 'allergy'],
    reviewStatus: 'confirmed',
    reviewNote: '已核对无青霉素过敏',
    error: null,
  },
  {
    clipId: 'clip-1-3',
    sessionId: 'mock-session-001',
    streamId: 'stream-1',
    streamOrder: 1,
    sequence: 3,
    startMs: 6000,
    endMs: 9000,
    source: 'mock',
    status: 'completed',
    version: 4,
    rawText: '过敏情况不清楚',
    correctedText: '过敏情况不清楚',
    reviewFlags: ['uncertain', 'correction_failed'],
    reviewStatus: 'repeat_requested',
    reviewNote: '请补充近期用药史',
    error: null,
  },
  {
    clipId: 'clip-2-1',
    sessionId: 'mock-session-001',
    streamId: 'stream-2',
    streamOrder: 2,
    sequence: 1,
    startMs: 0,
    endMs: 3000,
    source: 'mock',
    status: 'recognizing',
    version: 2,
    rawText: '',
    correctedText: '',
    reviewFlags: [],
    reviewStatus: 'pending',
    reviewNote: '',
    error: null,
  },
  {
    clipId: 'clip-2-2',
    sessionId: 'mock-session-001',
    streamId: 'stream-2',
    streamOrder: 2,
    sequence: 2,
    startMs: 3000,
    endMs: 5500,
    source: 'mock',
    status: 'failed',
    version: 3,
    rawText: '',
    correctedText: '',
    reviewFlags: [],
    reviewStatus: 'pending',
    reviewNote: '',
    error: '识别处理失败，请重新录制',
  },
];

export const MOCK_SNAPSHOT: Snapshot = {
  sessionId: 'mock-session-001',
  paired: true,
  streams: [
    { streamId: 'stream-1', ordinal: 1, state: 'interrupted', bytesReceived: 327680 },
    { streamId: 'stream-2', ordinal: 2, state: 'recording', bytesReceived: 163840 },
  ],
  clips: MOCK_CLIPS,
};

/** 模拟医护端按时序收到单片段状态推进（queued → recognizing → correcting → completed） */
export const MOCK_CLIP_LIFECYCLE_EVENTS: ServerEvent[] = [
  {
    type: 'clip.updated',
    clip: {
      ...MOCK_CLIPS[0],
      status: 'queued',
      version: 1,
      rawText: '',
      correctedText: '',
      reviewFlags: [],
    },
  },
  {
    type: 'clip.updated',
    clip: {
      ...MOCK_CLIPS[0],
      status: 'recognizing',
      version: 2,
      rawText: '',
      correctedText: '',
      reviewFlags: [],
    },
  },
  {
    type: 'clip.updated',
    clip: { ...MOCK_CLIPS[0], status: 'correcting', version: 3, correctedText: '' },
  },
  { type: 'clip.updated', clip: MOCK_CLIPS[0] },
];

/** CSL-Clinic 回放演示样例（只读，固定 source: "replay"） */
export const MOCK_REPLAY_CLIPS: Clip[] = [
  {
    clipId: 'replay-csl-001',
    sessionId: 'replay-demo',
    streamId: 'replay-stream-1',
    streamOrder: 1,
    sequence: 1,
    startMs: 0,
    endMs: 4800,
    source: 'replay',
    status: 'completed',
    version: 1,
    rawText: '发热三天 咳嗽 有痰 无青霉素过敏',
    correctedText: '患者自述发热三天伴咳嗽、咳痰，否认青霉素药物过敏史。',
    reviewFlags: ['time', 'negation', 'allergy'],
    reviewStatus: 'pending',
    reviewNote: '',
    error: null,
  },
];
```

### 前端 Mock 开发检查清单

- [ ] 所有前端 Mock 数据必须引入 `web/src/shared/api/types.ts` 中的生成类型，确保后端改契约后 `pnpm typecheck` 第一时间暴露差异。
- [ ] 前端若增加离线 Mock 开关（例如 URL 参数或仅开发态切换），**默认必须保持直连真实 `/api`**，且界面顶部与片段卡片始终清楚标明 `Mock 演示` / `演示回放`。
- [ ] 任何新增/修改的接口字段都必须由 C 先修改 `schemas.py` 并运行 `pnpm contracts:generate`，经 A/B 评审后合入，避免前端私自造字段导致联调返工。
