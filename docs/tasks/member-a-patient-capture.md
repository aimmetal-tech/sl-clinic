# 成员 A 任务书：手机患者页与移动端采集

- **总览计划**：[../tasks.md](../tasks.md) ｜ **原报告**：[../source-plan.md](../source-plan.md)
- **预定义接口与 Mock 指南**：[../api-contract-and-mock.md](../api-contract-and-mock.md)
- **协作与 PR 规范**：[../collaboration.md](../collaboration.md)

## 1. 职责与修改边界

- **负责方向**：`/patient` 手机患者采集页（扫码/令牌加入、摄像头权限与实时预览、开始/结束录制、`MediaRecorder` 格式协商与分块上行、`bufferedAmount` 积压保护、尾块顺序发送、断线重开新流）。
- **主责目录**：`web/src/features/patient/`、`web/tests/`（患者录制相关单测）。
- **必须沟通的边界**：
  - 公共 REST/WS 请求复用 B 维护的 `web/src/shared/api/`，**不要在 `patient/` 内复制 fetch 或 WebSocket 封装**。
  - 录制格式、真机样本与时间窗验证找 **D** 确认。
  - WebSocket 消息字段、错误码与流状态规则找 **C** 确认。

## 2. 关联预定义接口与 Mock 速查

完整字段与错误码见 [../api-contract-and-mock.md](../api-contract-and-mock.md)，A 重点消费以下接口：

| 接口                                    | 用途                                             | 关键约束                                                                                                                                                                  |
| --------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/sessions/join`               | 提交 URL `#pair=<pairToken>` 换取 `patientToken` | 配对码 15 分钟有效、一次性消费；401 时提示配对码失效；成功后执行 `history.replaceState` 清理 hash 并存 `sessionStorage`                                                   |
| `WS/WSS /api/sessions/{sessionId}/live` | 鉴权与连续视频上行                               | 建连 10 秒内首帧发 `{"type":"auth","token":"<patientToken>"}`；收到 `auth.ok` 后发 `recording.start`；收到 `recording.started(streamId)` 后再启动 `MediaRecorder`         |
| 二进制帧 & `recording.stop`             | 持续发送 `Blob` 与尾块收尾                       | 允许 MIME 仅 `video/webm` / `video/mp4`；单帧上限 8 MiB；前端 `bufferedAmount > 4 MiB` 主动中断；结束时必须先发完最后一块 `dataavailable` 再发 `recording.stop(streamId)` |

**前期联调与 Mock 方式**：

- **本地联调**：直接启动仓库内置 `pnpm dev:api` + `pnpm dev:worker` + `pnpm dev:web`，真机通过 `adb reverse` 或局域网 `mkcert` HTTPS 访问。
- **离线单测 Mock**：在 Vitest 中通过注入 mock `LiveChannel` 和 mock `MediaRecorder` 覆盖全部协议状态，复用 `web/src/shared/api/types.ts` 生成类型。

## 3. 14 天个人排期一览

| 任务  | 排期      | 核心目标                                 | 依赖         |
| ----- | --------- | ---------------------------------------- | ------------ |
| `A01` | Day 1–2   | Android / iOS 真机联调与录制流样本交付   | `C01`、`B01` |
| `A02` | Day 2–4   | 患者端异常引导、交互打磨与 Mock 单测覆盖 | `B01`        |
| `A03` | Day 5–7   | 弱网积压保护、切后台释放与断线重开流     | `A01`、`D01` |
| `A04` | Day 8–9   | 配合全员录样与未参录人员盲测修补         | `D02`、`D05` |
| `A05` | Day 10–14 | 云端正式 HTTPS/WSS 真机验收与彩排        | `C05`        |

## 4. 细分任务卡

### A01｜Android / iOS 真机联调与录制流样本交付（Day 1–2）

- **依赖**：`C01`（本地后端可用）、`B01`（公共通信层就绪）
- **涉及文件**：`web/src/features/patient/PatientPage.tsx`、`web/src/features/patient/recorder.ts`
- **执行清单**：
  1. 分别在目标 Android（Chrome：`adb reverse` + 局域网 `mkcert` HTTPS）与 iOS（Safari：局域网 `mkcert` 根证书完全信任）跑通 `/patient#pair=<token>` 扫码加入并确认地址栏 hash 已清除。
  2. 实测目标机型 `MediaRecorder.isTypeSupported()` 候选顺序，验证上报的 `mimeType`（`video/webm;codecs=vp8` 或 `video/mp4`）与实际封装一致且被后端接受。
  3. 验证 `timeslice ≈ 1000ms` 持续上行、点击「结束录制」先发送完最后一块 `dataavailable` 再发送 `recording.stop`，并确认摄像头指示灯关闭、媒体轨道全部 `stop()`。
  4. 从后端本地 `var/recordings/` 提取每种目标机型至少 1 条完整录制流（连续手语动作 15–30 秒），记录设备型号、系统版本、浏览器版本、MIME 与分辨率，交付给 D。
- **交付物**：真机兼容记录 + 各目标机型至少 1 条完整录制流样本（不入 Git，按约定方式交给 D）。
- **验收标准**：Android / iOS 均可授权摄像头、连续推流、正常收尾并释放摄像头；D 可用 `ffprobe` 识别并连续解码样本。

### A02｜患者端异常引导、交互打磨与前端 Mock 单测覆盖（Day 2–4）

- **依赖**：`B01`（公共类型与 Mock 规范）
- **涉及文件**：`web/src/features/patient/`、`web/tests/`
- **执行清单**：
  1. 完善配对异常引导：配对码过期/已消费（401）、无 `#pair` 参数访问、刷新标签页从 `sessionStorage` 恢复会话。
  2. 完善摄像头与权限异常引导：拒绝授权、摄像头被占用、非 HTTPS/localhost 提示、迟到授权（授权返回前组件卸载时立即释放轨道）。
  3. 完善移动端竖屏（375px–430px）交互反馈：录制计时、清晰状态文案（准备就绪 / 正在连接 / 正在录制并上传 / 正在发送尾块 / 录制已中断），保证无横向溢出、核心按钮易于单手点击。
  4. 按 [../api-contract-and-mock.md](../api-contract-and-mock.md) 补齐 Vitest 单测，覆盖 `auth.ok`、`recording.started`、`recording.stopped`、`error` 回调与权限/尾块边界。
- **交付物**：PR（患者页实现 + Vitest 单测）。
- **验收标准**：`pnpm check` 全部通过；单测覆盖权限拒绝、迟到授权、配对失效、尾块顺序与错误释放路径。

### A03｜弱网发送积压、断线重开流与移动生命周期容错（Day 5–7）

- **依赖**：`A01`、`D01`（真切片联调）
- **涉及文件**：`web/src/features/patient/recorder.ts`、`web/src/features/patient/PatientPage.tsx`、`web/tests/`
- **执行清单**：
  1. 验证积压保护：每次发送 Binary 前检查 `bufferedAmount > 4 MiB`，触发时主动中断录制、释放摄像头、关闭旧连接并提示网络拥堵；对单块超过 8 MiB 的异常做明确提示。
  2. 处理手机切后台、锁屏、来电等生命周期事件（`visibilitychange` / `pagehide`），及时结束或中止录制，防止摄像头常亮或连接僵死。
  3. 验证断线恢复：网络断开后旧流在后端标为 `interrupted`、已入队片段继续处理；点击「开始录制」时重新建连并开启新流（`streamOrder + 1`），无需重新扫码。
- **交付物**：PR + 弱网/切后台/断线恢复真机测试记录。
- **验收标准**：断网重连后可无痛开启第 2 条录制流，医生端能同时保留旧流已入队片段与新流片段且排序正确。

### A04｜配合全员录样与未参录人员盲测修补（Day 8–9）

- **依赖**：`D02`、`D05`
- **执行清单**：
  1. 按 D 的录样规范配合完成 8–12 条核心短句录制，并在盲测阶段协助操作。
  2. 根据盲测反馈微调采集参数（分辨率、帧率或 `timeslice`），修复真机录制截断、误触或预览卡顿问题。
- **验收标准**：真机连续录制 60 秒无崩溃、无积压、尾段不丢。

### A05｜云端正式 HTTPS/WSS 真机验收与正式彩排（Day 10–14）

- **依赖**：`C05`（云端上线）
- **执行清单**：
  1. 在 4 vCPU / 8 GB 云端正式域名下复测手机扫码、正式 HTTPS 证书、WSS 握手、弱网断线重连及多机型编码兼容性。
  2. 确认正式演示手机的权限预热、电量、免打扰设置与故障恢复步骤，参与全流程彩排。
- **验收标准**：正式演示手机在云端环境顺畅完成普通问诊、急诊核对与断线重启流演练。

## 5. 全员联合节点中的个人职责

- **Q01（Day 8–9 本地盲测）**：保障采集端稳定与现场真机操作，关闭移动端所有 P0 问题。
- **Q02（Day 11–12 云端压测）**：配合 D/C 使用真实手机连续推流 2–3 分钟，验证降帧/降分辨率后的前端参数同步。
- **Q03（Day 13–14 正式彩排）**：负责患者端演示手机的扫码、录制与断线恢复演示环节。

## 6. 日常检查命令

```powershell
pnpm test:web
pnpm check
pnpm test:e2e
```
