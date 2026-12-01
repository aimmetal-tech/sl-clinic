# 手语医疗问诊 Demo 技术栈与分工报告

## 交付目标

由四名成员在 **14 天内**交付浏览器版手语医疗问诊 Demo。患者用手机扫平板二维码，进入摄像头页面。**点击「开始录制」后，手机授权摄像头并建立 WebSocket，随后持续录制、边录边传，直至患者点击「结束录制」。** 后端按片段运行 CPU 手语识别，将识别出的短句交给 LLM 校订。每完成一段，向医生平板推送结果。

- **普通问诊**用手机实拍词表覆盖的短陈述，医生在录制期间收到逐段更新的结果。较长的陈述可以用 CSL-Clinic 视频和参考译文回放，页面标记为「演示数据」。
- **急诊核对**优先验证过敏、时间和否定等需要准确表达的信息。例如「有药物过敏」「没有药物过敏」「过敏情况不清楚」分别对应完整的识别类别。医生可以记录核对结果。
- **推进策略**采用「前期本地连接、后期统一上云」：第 1–9 天后端先不部署到云服务器，全部在本地运行并由前端直接连接联调，功能闭环后再于第 10 天部署至目标云服务器做性能压测与正式彩排。

## 开发连接策略与目标服务器配置

### 前期本地连接（第 1–9 天，先不上云）

前期开发阶段，FastAPI、MySQL、FFmpeg 和 CPU 识别进程均在开发机本地运行，不急于购买或维护云端联调环境，避免被服务器配置、证书申请和远程排障拖慢迭代速度。

- **本机单机联调**：前端通过 Vite 开发服务器将 `/api`（含 REST 与 WebSocket）代理到本地 FastAPI。桌面端访问 `http://localhost` 时，浏览器默认视为安全上下文，可直接调用本机摄像头并使用 `ws://localhost` 调试接口、切片与识别链路。
- **局域网真机联调**：用真实手机和平板连接开发机本地后端时，非 `localhost` 的明文 HTTP 会被浏览器拦截 `getUserMedia()`。真机测试统一采用**局域网本地 HTTPS（如 `mkcert` 本地证书配合 Vite / 本地反代）**或 **Android USB 端口转发（`adb reverse`）**，满足摄像头权限与 WebSocket 连接要求。
- **无缝上云约束**：前端所有接口只使用相对路径，不硬编码 `localhost`、局域网 IP 或域名；后端全部配置（MySQL 连接、`LLM_API_KEY`、`LLM_BASE_URL`、模型路径、临时视频目录）通过 `.env` 管理。识别模块从第一天起按纯 CPU 路径开发与测速，避免依赖本机 GPU 造成性能误判。

### 目标云服务器配置（第 10 天起部署与压测）

**首选单台 4 vCPU、8 GB 内存的云服务器，按一部手机、一台医生平板和单路视频起测。** 同一台主机运行 HTTPS/WSS 入口、FastAPI、MySQL、FFmpeg 和一个 CPU 识别进程。LLM 校订通过 API 调用。SSD 建议从 50 GB 起配，用于模型文件、运行环境和临时视频。

待本地功能闭环并迁移上云后，在该规格上验证连续录制时的 CPU、峰值内存、队列增长和结果送达耗时。如果处理速度跟不上录制，先调整取帧频率和视频分辨率，并用同一批实拍样本复核手型、否定和时间等关键信息。

## 系统结构

同一个站点源对外提供手机患者页 `/patient`、平板医护页 `/clinician` 和 FastAPI 接口 `/api`（前期本地开发由 Vite 代理转发，上云后由 HTTPS/WSS 反向代理统一入口）。REST 负责会话管理和读取历史。手机通过 WebSocket（本地可用 `ws://` 或本地自签 `wss://`，上云使用正式 `wss://`）上行视频，平板通过同一长连接通道接收处理状态和文本结果。MySQL 保存会话、片段任务及其处理结果。

```mermaid
sequenceDiagram
    participant T as 平板医护页
    participant P as 手机患者页
    participant A as FastAPI
    participant W as CPU 识别进程
    participant L as LLM
    participant D as MySQL
    T->>A: 创建会话并通过 WebSocket 订阅结果
    Note over T,P: 患者扫描平板二维码进入摄像头页面
    P->>A: 提交配对令牌，加入会话
    Note over P: 点击开始录制，授权摄像头并建立 WebSocket
    P->>A: 发送录制开始消息和视频格式
    A-->>P: 返回录制流 ID
    par 持续录制与传输
        loop 浏览器产出视频块
            P->>A: 通过 WebSocket 发送二进制视频块
        end
        P->>A: 点击结束后发送尾块和录制结束消息
    and 按片段识别与推送
        Note over A: 连续解码视频流并切出待识别片段
        A->>D: 登记片段任务
        W->>D: 领取片段任务
        Note over W: CPU 提取关键点并识别短句
        opt 得到可用短句
            W->>L: 提交识别文本做 LLM 校订
            L-->>W: 返回校订文本和待核对项
        end
        W->>D: 保存识别结果和核对状态
        A-->>T: 通过 WebSocket 推送该片段的结果
    end
    T->>A: 记录医生复核结果
```

## 技术栈

| 层 | 选型 | 在 Demo 中的用途 |
| --- | --- | --- |
| Web 前端 | TypeScript、Vite、CSS Grid 和媒体查询 | 用同一套前端实现手机竖屏采集页和平板横屏译文页。 |
| 二维码配对 | `qrcode`、手机系统扫码 | 平板生成带配对令牌的患者页链接，手机扫码加入会话。 |
| 浏览器采集 | `getUserMedia()`、`MediaRecorder`、HTML `<video>` | 调用摄像头、显示实时预览，并在持续录制时生成视频块。 |
| 视频传输与结果推送 | 浏览器 WebSocket、FastAPI WebSocket（WS/WSS） | 手机发送二进制视频块，平板实时接收片段处理状态和文本结果（本地联调用 WS/本地 WSS，上云用正式 WSS）。 |
| 后端视频处理 | FFmpeg | 连续解码上行视频流，按识别所需的边界生成可独立解码的短视频文件。 |
| 后端手语识别 | RTMPose WholeBody 轻量档、ONNX Runtime CPU、PyTorch 小型 GRU | 提取双手、上身及相关头面部关键点，按时序识别预定义的短句。 |
| LLM 校订 | Anthropic Messages API、Pydantic | 整理已识别的短句并返回待核对项，由后端校验输出。 |
| 服务与存储 | FastAPI、Uvicorn、MySQL、SQLAlchemy、PyMySQL | 管理会话和识别任务，保存原始识别文本、校订文本与医护复核记录；前期本地运行，后期一键迁移上云。 |

### 手机录制与平板展示

- **手机患者页**包含实时预览和「开始录制」「结束录制」。点击开始后并行请求摄像头权限和连接 WebSocket，授权且连接就绪后启动录制。浏览器用 `MediaRecorder.start(timeslice)` 持续产出 `Blob`，每次生成就按顺序发送。首版可从约 1 秒的发送间隔开始在真机上调试。结束时先发送最后一个视频块，再发录制结束消息，并释放摄像头。 [浏览器摄像头接口](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) · [MediaRecorder 分块](https://developer.mozilla.org/en-US/docs/Web/API/MediaRecorder/dataavailable_event)
- **平板医护页**创建会话后显示二维码，并订阅会话的 WebSocket 消息。结果按片段顺序更新，医生可以查看校订文本、原始识别文本以及待核对项。 [qrcode 浏览器用法](https://github.com/soldair/node-qrcode#browser)
- **连接状态。** 手机按 WebSocket 的连接状态发送，并用 `bufferedAmount` 观察尚未发出的数据。发送积压或连接断开时，页面提示中断。重新建立连接后发起新的录制流，已进入后端队列的片段仍可处理。平板重连后订阅消息并读取会话快照，按片段 ID 合并结果。 [WebSocket 发送数据](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket/send)

### 视频切片与 CPU 手语识别

1. **从完整的录制流解码。** 用 `MediaRecorder.isTypeSupported()` 选择目标浏览器支持的格式，例如 WebM。每次录制使用一个流 ID，后端从第一个视频块开始驱动 FFmpeg 连续解码。浏览器产生的分块按序组成一条录制流。FFmpeg 按短时间窗切出独立视频文件，并保证从关键帧开始解码。录制结束时封装剩余内容。用实拍样本验证时间窗，并检查切片是否截断否定、时间等关键信息。 [W3C MediaStream Recording 规范](https://www.w3.org/TR/mediastream-recording/) · [FFmpeg 切片文档](https://ffmpeg.org/ffmpeg-formats.html)
2. **逐段识别短句。** 完整片段暂存在后端本地目录，任务登记在 MySQL。建议先用 RTMPose WholeBody 轻量档和 ONNX Runtime CPU 提取时序关键点，再用 PyTorch 小型 GRU 识别短句类别。识别达到阈值时，类别映射为对应的文本。低置信或词表外的片段推送「待核对」。录制视频仍在上行时，已经切出的片段即可开始识别。 [RTMPose CPU 示例](https://github.com/open-mmlab/mmpose/blob/main/projects/rtmpose/examples/rtmlib/README.md) · [PyTorch GRU](https://docs.pytorch.org/docs/stable/generated/torch.nn.GRU.html)
3. **用实拍验证覆盖范围。** 从 15–30 个常见词或短句的候选中，建议先自录并验证 8–12 条能够独立表达含义的短句，同时覆盖普通问诊和急诊。用未参加录样的人测试，重点检查否定是否识反、词表外动作是否误报，以及片段结束至平板显示的耗时。CSL-Clinic 公开测试集用于对照和演示回放。 [CSL-Clinic 数据集说明](https://github.com/rzhao-zhsq/CSL-Clinic)

### LLM 译文校订

后端将已识别的短句文本送给 LLM。接口优先使用 **Anthropic Messages API**，由后端通过 `.env` 读取 `LLM_API_KEY` 和 `LLM_BASE_URL`。视频在后端处理，校订请求仅发送文本。 [Anthropic Python SDK](https://github.com/anthropics/anthropic-sdk-python)

- **校订范围。** 整理已识别的内容，保留时间、数字、药名、过敏信息和否定。缺失或含混的信息标为待核对。
- **输出与回退。** 后端保存 `rawText`、`correctedText` 和 `reviewFlags`。若校订超时、输出无法解析，或检查发现关键事实被改写，向平板推送原始识别文本并标记「待核对」。
- **急诊验收。** 用含否定、时间和药名的案例检查校订前后含义。例如「以前用过，最近没有用」要保留两段时间及各自的用药状态。

### FastAPI 接口

二维码地址基于当前站点源动态生成，格式为 `<当前站点源>/patient#pair=<配对令牌>`（本地联调指向本机或局域网本地 HTTPS 地址，上云后指向 `https://<演示域名>/patient#pair=<配对令牌>`）。患者页用配对令牌换取患者凭据。手机和平板建立 WebSocket 后，用对应的会话凭据完成鉴权。加入成功后，网页清理地址栏中的配对参数，并用 `sessionStorage` 保留当前标签页的会话凭据。 [浏览器 sessionStorage 文档](https://developer.mozilla.org/en-US/docs/Web/API/Window/sessionStorage) · [FastAPI WebSocket 文档](https://fastapi.tiangolo.com/advanced/websockets/)

| 操作 | 建议接口 | 关键约定 |
| --- | --- | --- |
| 创建会话 | `POST /api/sessions` | 返回会话 ID、配对令牌和医护凭据。 |
| 扫码加入 | `POST /api/sessions/join` | 患者页提交配对令牌，获得该会话的患者凭据。 |
| 录制与结果推送 | `WS/WSS /api/sessions/{sessionId}/live` | 手机发录制开始、视频块和结束消息。平板订阅处理状态和文本结果。 |
| 读取会话 | `GET /api/sessions/{sessionId}` | 初次进入或重连时读取配对状态、已生成片段和识别结果。 |
| 记录医护复核 | `POST /api/clips/{clipId}/review` | 保存医生对该片段的核对状态和备注。 |

WebSocket 用 JSON 消息传送鉴权、录制开始与结束、处理状态和文本结果。手机在录制开始消息中声明实际视频格式，视频块用二进制消息发送。医生平板以会话身份接收同一会话的结果。

### 数据存储与联调

- **任务与结果。** MySQL 保存会话、片段序号、处理状态、结果来源、原始识别文本、校订文本和复核结果。用录制流 ID 和片段序号标识一段识别输入，平板以片段 ID 更新同一条记录。视频暂存在后端本地目录，按任务状态清理。
- **处理与推送。** 识别进程根据进度记录「待处理」「识别中」「校订中」「已完成」。FastAPI 从 MySQL 读取活跃会话的新结果并通过 WebSocket 推送。拒识片段标记「待核对」，处理故障标记失败，校订失败时回退到原始识别文本。
- **本地联调环境（前期，第 1–9 天）。** 后端暂不部署到云服务器，直接在开发机本地运行 FastAPI、MySQL、FFmpeg 和识别进程（早期由 Mock Worker 模拟识别输出，解耦前端与算法进度）。前端通过 Vite 相对路径代理直连本地后端；桌面端在 `localhost` 直接验证，真机联调通过局域网本地 HTTPS（`mkcert`）或 `adb reverse` 满足浏览器安全上下文要求。 [浏览器安全上下文](https://developer.mozilla.org/en-US/docs/Web/Security/Secure_Contexts)
- **云端演示环境（后期，第 10–14 天）。** 待本地全链路验证稳定后，再将 Vite 构建产物与后端服务统一部署至 4 vCPU、8 GB 云服务器，由 HTTPS/WSS 入口对外分发并转发 `/api`。演示用手机和平板在云端环境提前验证 HTTPS 证书信任、WSS 握手、摄像头权限、连续视频上行和 LLM 服务可达性。

## 四人分工

| 成员 | 负责方向 | 前期本地开发（第 1–9 天） | 后期上云与收尾（第 10–14 天） |
| --- | --- | --- | --- |
| A | 手机患者页与移动端采集 | 负责 `/patient` 页面：扫码/令牌加入、摄像头预览、开始/结束录制、`MediaRecorder` 格式协商与分块上行、`bufferedAmount` 积压监测、尾块发送与断线重连。第 1–2 天向 D 提供真机实录视频流样本，前期连本地后端完成联调。 | 在正式云端 HTTPS/WSS 环境下复测真机摄像头授权、弱网/断线重启流及多机型编码兼容性，参与正式彩排。 |
| B | 前端公共层、平板医护页与回放 | 负责初始化共享 Vite + TypeScript 工程（含相对路径代理、公共 REST/WS 客户端与类型定义，供 A/B 共用）；完成 `/clinician` 建会话、二维码、WS 订阅、断线快照恢复、逐段译文展示、急诊核对记录及 CSL-Clinic「演示数据」回放模式。 | 与 C、D 固化普通问诊和急诊演示脚本，验证云端平板长连接稳定性、回放兜底切换与页面展示细节，参与正式彩排。 |
| C | 本地后端、LLM 校订与后期上云 | **暂不部署云服务器**，在本地搭建 FastAPI、MySQL（提供初始化 SQL / 本地启动脚本与 `.env.example`）、WS 通信、任务状态流转及 LLM 校订与回退；第 1–2 天优先交付 REST/WS 接口契约与 Mock 识别 Worker，并提供局域网真机连本地后端的代理/本地 HTTPS 启动说明。 | 第 10 天主导将前后端、MySQL、FFmpeg 与识别进程部署至 4 vCPU、8 GB 云服务器，配置正式域名、HTTPS/WSS 入口与环境变量，协同 D 监控云端队列与资源占用。 |
| D | FFmpeg 切片、CPU 手语识别与数据 | 负责独立的 FFmpeg 连续解码/切片模块、RTMPose WholeBody（ONNX Runtime CPU）关键点提取、小型 PyTorch GRU 分类、拒识阈值判定，以及 8–12 条核心短句词表与录样整理；全程按**纯 CPU 路径**在本地开发并按约定接口接入 C 的本地后端。 | 随后端上云后，在 4 vCPU、8 GB 目标规格上实测 CPU、峰值内存、队列增长与出结果耗时，必要时调整取帧频率和分辨率并用实拍样本复核关键信息。 |

### 协作约定（降低并行阻塞）

1. **契约与 Mock 先行**：第 2 天内由 C 冻结 REST/WS JSON 消息格式与数据库表结构，并提供 Mock 识别 Worker，确保 A、B 在真实模型就绪前就能连本地后端跑通全流程。
2. **模块边界清晰**：前端由 B 统一初始化共享工程与公共通信层，避免 A、B 冲突；后端与算法以「FFmpeg 切片输出目录 + MySQL 任务表」为边界，D 先离线用真实录制流验通，再挂载到 C 的本地后端。
3. **全员协同录样与盲测**：核心短句录样与第 8–9 天的未参录人员盲测由 D 统筹，A、B、C 轮流配合录制或充当盲测使用者，避免单人样本过拟合。

## 14 天开发安排

| 时间 | 运行环境 | 工作重点与分工配合 | 验收节点 |
| --- | --- | --- | --- |
| 第 1–3 天 | **本地直连**（本机 `localhost` + 局域网真机） | C 本地启动 FastAPI + MySQL，定稿接口并上线 Mock Worker；B 搭好共享 Vite 工程并实现平板建会话、二维码与 WS 订阅；A 实现手机预览与分块上行，并导出真实录制流样本给 D；D 本地验证 FFmpeg 连续切片与 CPU 关键点提取，敲定 8–12 条短句词表并开始录样。 | 前端直连本地后端跑通「扫码/加入 → 持续录制发送视频块 → 后端切出首个可处理片段 → 平板收到 Mock 推送」；D 在本地完成样本切片与关键点提取。 |
| 第 4–7 天 | **本地直连**（本地后端 + 局域网真机） | D 完成自录样本整理与小型 GRU 训练，以纯 CPU 模式接入本地识别 Worker；C 接入 Anthropic Messages API 完成校订、关键事实校验与异常回退，打通本地完整处理链路；A/B 补齐积压提示、断线重连与快照恢复；B 完成急诊核对记录与 CSL-Clinic 回放模式。 | 真机连接本地后端持续录制期间，平板能收到首段实拍识别经 LLM 校订后的结果，录制结束后剩余片段继续完成；校订超时或事实改写时正确回退原始文本并标「待核对」。 |
| 第 8–10 天 | **本地验收 → 首次上云（第 10 天）** | 第 8–9 天在本地冻结核心功能，确定实拍与回放案例，安排未参与录样人员盲测，集中修补否定识反、词表外误报、切片截断与校订偏差；第 10 天由 C 主导将前后端、MySQL、FFmpeg 与识别进程首次部署到 4 vCPU、8 GB 云服务器并配置 HTTPS/WSS。 | 本地盲测通过、核心问题清零；第 10 天结束时，手机和平板可通过云端正式 HTTPS/WSS 地址跑通端到端链路。 |
| 第 11–14 天 | **云服务器**（4 vCPU、8 GB + 正式演示设备） | 第 11–12 天由 D、C 在目标云服务器上连续录制压测，记录 CPU、峰值内存、队列增长与片段结束到平板出结果的耗时，必要时降帧/降分辨率并复核实拍质量；A、B 排查真实网络下的断线重连与展示边界；第 13–14 天全员使用正式演示设备完成全流程彩排与回放兜底演练。 | 目标规格上连续录制稳定不积压、关键事实核对准确、断线可恢复；正式演示设备全流程彩排通过。 |
