# 成员 D 任务书：FFmpeg 切片、CPU 手语识别与数据

- **总览计划**：[../tasks.md](../tasks.md) ｜ **原报告**：[../source-plan.md](../source-plan.md)
- **预定义接口与 Mock 指南**：[../api-contract-and-mock.md](../api-contract-and-mock.md)
- **协作与 PR 规范**：[../collaboration.md](../collaboration.md)

## 1. 职责与修改边界

- **负责方向**：FFmpeg 连续流解码与已封口切片模块、8–12 条医疗核心短句词表与全员录样统筹、RTMPose WholeBody（ONNX Runtime CPU）时序关键点提取、小型 PyTorch GRU 分类与拒识阈值标定、未参录人员盲测统筹，以及 4 vCPU / 8 GB 云端纯 CPU 压测调优。
- **主责目录**：`backend/src/signclinic/recognition/`、本地词表规范与纯 CPU 测速脚本（**录样视频与模型权重严禁提交进 Git**）。
- **必须沟通的边界**：
  - 严格通过 `backend/src/signclinic/recognition/interfaces.py` 定义的 `StreamSegmenter` 与 `Recognizer` 向 **C** 交付结果；**不要直接操作 MySQL**，数据库状态由 C 的 `Store` 和 `Worker` 维护。
  - 从 **A** 接收真实手机录制流样本（含 MIME、设备与浏览器版本）；调整采集分辨率/帧率时需同步通知 A。
  - 与 **B** 共同选定 CSL-Clinic 回放演示样本与参考译文。
  - 重型依赖（ONNX Runtime、PyTorch、OpenCV 等）放到 `backend/pyproject.toml` 独立可选依赖组，不破坏基础 Mock 环境安装和 CI。

## 2. 关联预定义接口速查

完整契约见 [../api-contract-and-mock.md](../api-contract-and-mock.md) 第 5 节，D 需实现以下两个 Python `Protocol`（位置：[../../backend/src/signclinic/recognition/interfaces.py](../../backend/src/signclinic/recognition/interfaces.py)）：

1. **`StreamSegmenter`**（连续录制流 → 已封口短视频片段）
   - `feed(data: bytes, elapsed_ms: int) -> list[Segment]`：接收有序字节流，**仅在切片文件写完封口、可独立解码后**返回 `Segment(sequence, start_ms, end_ms, source="live", video_path=Path(...))`。
   - `finish(elapsed_ms: int) -> list[Segment]`：录制结束时封装剩余尾段并返回。
   - `abort() -> None`：断线或异常中止时立即清理 FFmpeg 子进程和文件句柄，避免僵尸进程。
2. **`Recognizer`**（单个切片视频 → 短句类别与核对标记）
   - `recognize(sample: RecognitionInput) -> RecognitionResult`：返回 `label_id`、`raw_text`、`confidence`、`review_flags`。
   - **拒识红线**：低置信或词表外动作**严禁映射为默认医疗短句**，必须明确拒识并打上 `low_confidence` / `out_of_vocab` / `uncertain` 标记。

## 3. 14 天个人排期一览

| 任务  | 排期      | 核心目标                                            | 依赖                              |
| ----- | --------- | --------------------------------------------------- | --------------------------------- |
| `D01` | Day 1–3   | FFmpeg 连续解码与已封口片段切片器 `FFmpegSegmenter` | `A01`                             |
| `D02` | Day 2–3   | 固定 8–12 条核心短句词表与全员录样规范              | 原报告、`D01`                     |
| `D03` | Day 4–5   | RTMPose WholeBody CPU 关键点提取与 GRU 基线训练     | `D02`                             |
| `D04` | Day 5–7   | 真实识别器 `CPURecognizer` 封装、拒识阈值标定与挂载 | `D01`、`D03`、`C02`               |
| `D05` | Day 8–9   | 统筹未参录人员盲测与模型/切片调优                   | `A03`、`B03`、`B04`、`C04`、`D04` |
| `D06` | Day 11–14 | 4 vCPU / 8 GB 云端纯 CPU 压测与取帧/分辨率调优      | `C05`                             |

## 4. 细分任务卡

### D01｜FFmpeg 连续解码与已封口片段切片器（Day 1–3）

- **依赖**：`A01`（真机 Android WebM / iOS MP4 完整录制流样本）
- **涉及文件**：`backend/src/signclinic/recognition/`、`backend/tests/`
- **执行清单**：
  1. 实现 `FFmpegSegmenter`（满足 `StreamSegmenter` 协议）：为每条录制流管理独立 FFmpeg 子进程，通过 stdin 连续喂入流字节。
  2. 按短时间窗（结合手语短句时长实测，如 2.5–4 秒）切出带关键帧、已封口、可独立解码的短视频文件，落盘到后端临时目录后返回 `Segment(..., source="live", video_path=...)`。
  3. 实现 `finish(elapsed_ms)` 封口尾段，实现 `abort()` 安全终止并回收子进程与管道资源。
  4. 使用 A 交付的真机 WebM/MP4 流做离线验证，确认每个切片可被 `ffprobe` / OpenCV 正常解码，评估时间窗是否会截断否定或时间表达。
- **交付物**：PR（`FFmpegSegmenter` + 离线切片单测）+ 真机流解码与时间窗验证说明。
- **验收标准**：持续流喂入期间实时产出可独立解码片段；结束尾段不丢；异常中断无僵尸 FFmpeg 进程。

### D02｜固定 8–12 条核心短句词表与全员录样规范（Day 2–3）

- **依赖**：原报告、`D01`（时间窗参考）
- **执行清单**：
  1. 敲定 **8–12 条**可独立表达含义的医疗短句词表（带版本号如 `v1.0`），覆盖普通问诊与急诊关键核对：
     - 急诊过敏三态：「有药物过敏」「没有药物过敏」「过敏情况不清楚」
     - 否定与时间对照（如「以前用过，最近没有用」或同等明确短句）
     - 常见症状/诉求短句（如发热、头痛、胸痛/气促、持续时间等）
  2. 编写录样规范（拍摄距离、光线、背景、动作起止、每人每条录样次数、词表外/静止负样本采集），统筹 A、B、C、D 轮流录样并记录录制者与设备元数据，同时预留未参录人员用于第 8–9 天盲测。
  3. 协助 B 从 CSL-Clinic 公开测试集挑选 2–3 条较长陈述样例及参考译文，确认来源与使用条件。
- **交付物**：词表定义表（`label_id` → 中文短句 → 默认 `review_flags`）+ 录样元数据记录（本地留存，不入 Git）。
- **验收标准**：词表覆盖普通问诊 + 急诊过敏三态；多人录样按规范启动。

### D03｜RTMPose WholeBody CPU 关键点提取与小型 GRU 基线训练（Day 4–5）

- **依赖**：`D02`（自录样本）
- **执行清单**：
  1. **全程纯 CPU 路径**搭建 RTMPose WholeBody 轻量档 + ONNX Runtime CPU 关键点提取，提取双手、上身及头面部关键点序列，完成坐标归一化与帧长对齐。
  2. 按录制者/片段合理划分训练与验证集（杜绝同源泄漏），训练小型 PyTorch GRU 分类模型，并纳入静止/词表外负样本测试拒识表现。
  3. 实测并记录纯 CPU 下单片段（关键点提取 + GRU 推理）耗时、峰值内存和混淆矩阵（重点排查否定类是否互混）。
- **交付物**：可复现训练/提取脚本 + 纯 CPU 离线评估与测速报告（权重放本地/对象存储，不入 Git）。
- **验收标准**：纯 CPU 单片段推理速度满足实时跟得上录制预期；真实记录数据划分与混淆情况，不虚报指标。

### D04｜真实识别器封装、拒识阈值标定与挂载（Day 5–7）

- **依赖**：`D01`、`D03`、`C02`
- **涉及文件**：`backend/src/signclinic/recognition/`、`backend/pyproject.toml`（独立可选依赖组）、`backend/tests/`
- **执行清单**：
  1. 实现 `CPURecognizer`（满足 `Recognizer` 协议）：读取 `sample.video_path`，在纯 CPU 上提取关键点并运行 GRU 推理，输出 `RecognitionResult`。
  2. 标定置信度阈值与词表外拒识策略：低置信或词表外动作明确拒识并打上 `low_confidence` / `out_of_vocab` / `uncertain`，绝不伪装为确定医疗短句。
  3. 将 ONNX Runtime / PyTorch / OpenCV 等重型依赖声明在 `backend/pyproject.toml` 可选依赖组中，确保基础 Mock 环境与 CI 不受影响。
  4. 协同 C 跑通本地 `PIPELINE=live` 全链路联调，PR 附真实流样例位置、MIME、设备/浏览器版本、输入输出示例、纯 CPU 环境与测速数据。
- **交付物**：PR（`CPURecognizer` + 接口测试 + 可选依赖分组）+ 纯 CPU 实测证据。
- **验收标准**：真机实拍可产出 `source="live"` 结果；刻意做词表外动作时正确拒识并标待核对。

### D05｜统筹未参录人员盲测与本地调优（Day 8–9）

- **依赖**：`A03`、`B03`、`B04`、`C04`、`D04`
- **执行清单**：
  1. 统筹安排未参与录样的测试者进行真实设备盲测，覆盖 8–12 条核心短句及词表外干扰动作。
  2. 量化记录四类核心风险：否定识反、词表外误报、切片边界截断、校订偏差以及片段结束到平板显示耗时。
  3. 针对盲测暴露的问题调整切片时间窗、拒识阈值、关键点平滑或补录易混样本，直到核心问题关闭并冻结本地版本。
- **交付物**：盲测评估记录 + 调优 PR。
- **验收标准**：急诊过敏三态与否定短句无识反，词表外动作不误报为确定短句。

### D06｜4 vCPU / 8 GB 云端压测与取帧/分辨率调优（Day 11–14）

- **依赖**：`C05`（云端上线）
- **执行清单**：
  1. 协同 C 在 4 vCPU / 8 GB 目标云服务器上进行连续录制压测（连续录制 2–3 分钟），实测记录 CPU 利用率、峰值内存、任务队列增长情况和片段结束至平板显示的端到端耗时。
  2. 若处理速度落后于录制（队列持续累积），先降低取帧频率或输入视频分辨率，再用同一批实拍样本复验手型、否定与时间等关键信息是否退化。
  3. 将实测数据写入 [../verification.md](../verification.md)，参与正式设备彩排。
- **交付物**：目标规格压测数据与调参复验记录。
- **验收标准**：目标云服务器连续录制稳定不积压、峰值内存安全、关键医疗信息识别准确。

## 5. 全员联合节点中的个人职责

- **Q01（Day 8–9 本地盲测）**：总统筹，组织未参录人员盲测并汇总问题清单推动清零。
- **Q02（Day 11–12 云端压测）**：主导云端 CPU/内存/队列/耗时测量与降帧降分辨率复验。
- **Q03（Day 13–14 正式彩排）**：核验实拍短句覆盖、拒识触发与最终演示案例边界。

## 6. 日常检查命令

```powershell
pnpm check:backend
pnpm test:backend
pnpm check
```
