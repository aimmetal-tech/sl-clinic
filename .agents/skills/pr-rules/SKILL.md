---
name: pr-rules
description: >-
  Guides multi-contributor GitHub collaboration using the Fork and Pull Request
  workflow for the sl-clinic repository (https://github.com/aimmetal-tech/sl-clinic).
  Use this skill whenever a contributor starts a new feature/fix/task, sets up
  remotes, creates a <type>/<branch-name> branch, syncs with upstream, commits
  changes, pushes to their fork, or opens a Pull Request to the upstream repository.
---

# 多人协作 Fork & PR 规范（sl-clinic）

本 Skill 规定团队成员参与上游仓库协作时的标准流程：统一采用 **Fork 个人仓库 → 创建 `<type>/<branch-name>` 短期分支 → 推送至个人远端 → 向上游发起 Pull Request** 的方式协作，禁止直接向上游 `main` 分支推送代码。

- **上游仓库（Upstream）**：`https://github.com/aimmetal-tech/sl-clinic`
- **默认基线分支**：`main`
- **合并方式**：由上游维护者评审并通过 CI 后执行 **Squash merge**（合并标题符合 Conventional Commits），合并后删除短期功能分支。

---

## 1. 首次环境与远端配置（Fork & Remotes）

在开始开发前，先确认个人远端（`origin`）与上游远端（`upstream`）已正确区分：

1. 访问上游仓库 `https://github.com/aimmetal-tech/sl-clinic`，点击 **Fork** 到个人 GitHub 账号下（例如 `https://github.com/<your-username>/sl-clinic`）。
2. 如果尚未克隆本地仓库，从**个人 Fork** 克隆并添加 `upstream`：

```bash
git clone https://github.com/<your-username>/sl-clinic.git
cd sl-clinic
git remote add upstream https://github.com/aimmetal-tech/sl-clinic.git
```

3. 如果本地已有仓库，先运行 `git remote -v` 检查远端配置：
   - `origin` 必须指向个人 Fork 仓库（用于 `git push`）。
   - `upstream` 必须指向 `https://github.com/aimmetal-tech/sl-clinic`（或对应的 SSH 地址 `git@github.com:aimmetal-tech/sl-clinic.git`），仅用于同步最新基线，禁止直接向 `upstream/main` 推送。
   - 如尚未配置 `upstream` 或 `origin` 误指上游，使用 `git remote set-url` / `git remote add` 修正后再次用 `git remote -v` 验证。

---

## 2. 同步上游并创建 `<type>/<branch-name>` 分支

每次开启新任务前，必须先基于最新的 `upstream/main` 切出短期分支，**禁止在 `main` 分支直接开发，也禁止维护长期个人集成分支**。

```bash
git fetch upstream
git checkout main
git merge --ff-only upstream/main
git push origin main
git checkout -b <type>/<branch-name>
```

### 分支命名规范：`<type>/<branch-name>`

- 全小写字母、数字与连字符（kebab-case），简洁表达角色或模块及任务目标。
- 允许的 `<type>` 前缀：
  - `feat`：新功能（例如 `feat/a-patient-reconnect`、`feat/c-anthropic-corrector`）
  - `fix`：缺陷修复（例如 `fix/c-review-auth`、`fix/b-clip-scroll`）
  - `docs`：文档与协作说明更新（例如 `docs/update-api-errors`）
  - `refactor`：不改变外部行为的重构（例如 `refactor/worker-factory`）
  - `test`：补充或修复测试（例如 `test/e2e-weak-network`）
  - `chore`：构建、依赖、CI、配置等维护改动（例如 `chore/add-pr-rules-skill`）
  - `perf`：性能优化（例如 `perf/cpu-keypoint-batch`）
- 示例：`feat/d-ffmpeg-segmenter`、`fix/a-ios-tail-chunk`、`chore/ci-cache`。

---

## 3. 开发、检查与提交规范

1. **聚焦单任务范围**：一个分支只对应一个明确任务/Issue，不混入无关改动；遵循 [AGENTS.md](../../../AGENTS.md) 与 [docs/collaboration.md](../../../docs/collaboration.md) 的模块修改边界。
2. **同步契约与结构文档**：
   - 修改后端 REST/WS Pydantic 模型后，运行 `pnpm contracts:generate`，并将 `contracts/openapi.json`、生成的前端类型与受影响调用方/测试在同一 PR 提交。
   - 新增/移动目录、文件或改变职责、命令时，同步更新 `AGENTS.md`。
3. **提交前必须执行本地检查**：
   - 代码改动按需执行 `pnpm check`（含 Oxfmt、Oxlint、tsrs、Vitest、构建、Ruff、Pytest、契约漂移检查）；涉及双端流程改动时执行 `pnpm test:e2e`。
   - 纯文档或 Skill 改动至少确认格式检查 `pnpm format:check` 通过。
   - **没有实际运行过的检查不能在 PR 中勾选或声称通过。**
4. **暂存区自检**：提交前执行 `git status --short`、`git diff`、`git diff --cached`，严禁提交 `.env`、证书（`.pem`/`.key`）、录样视频（`.webm`/`.mp4`）、模型权重（`.onnx`/`.pt`/`.pth`）、数据库文件、截图或构建产物。
5. **Conventional Commits 提交信息**：格式为 `<type>(<scope>): <简明描述>` 或 `<type>: <简明描述>`（例如 `feat(patient): handle websocket backpressure abort`、`chore: add pr-rules collaboration skill`）。

---

## 4. 推送到个人远端并向上游发起 PR

### 4.1 推送前如上游有更新，先同步变基

```bash
git fetch upstream
git rebase upstream/main
```

若出现冲突，逐一解决并重新运行相关检查后再推送。

### 4.2 推送分支到个人 Fork（`origin`）

```bash
git push -u origin <type>/<branch-name>
```

（若已推送过且刚执行了 `rebase`，仅在**个人特性分支**上使用 `git push --force-with-lease origin <type>/<branch-name>`，禁止对 `main` 强推。）

### 4.3 向上游仓库发起 Pull Request

- **Base repository**：`aimmetal-tech/sl-clinic`，**Base branch**：`main`
- **Head repository**：`<your-username>/sl-clinic`，**Compare branch**：`<type>/<branch-name>`
- **PR 标题**：符合 Conventional Commits（例如 `feat(clinician): add emergency review checklist`）。
- **PR 正文**：严格按照 [.github/pull_request_template.md](../../../.github/pull_request_template.md) 填写：
  - `## 结果`：说明触发条件、改动后行为及关联 Issue（如 `Closes #12`）。
  - `## 影响与交接`：标明负责人、受影响队员/模块、公共接口或迁移变化。
  - `## 验证`：如实填写已执行的命令与结果（UI 变更附截图），并写明未验证项与阻塞；区分真实数据与 Mock/演示数据。

支持使用 GitHub CLI（`gh`）发起 PR，或在网页端 `https://github.com/aimmetal-tech/sl-clinic/compare` 创建：

```bash
gh pr create \
  --repo aimmetal-tech/sl-clinic \
  --base main \
  --head <your-username>:<type>/<branch-name> \
  --title "<type>(<scope>): <summary>" \
  --body-file <pr-body.md>
```

---

## 5. 评审、合入与清理

1. 至少由一名相关模块队员完成评审（A/B 互审前端，C/D 互审后端与算法，公共接口变更需受影响调用方确认），并等待上游 GitHub Actions CI 全部通过。
2. 如收到评审意见，在原分支补充提交并推送至 `origin/<type>/<branch-name>`，PR 会自动更新。
3. 上游执行 Squash merge 合并到 `main` 后，及时同步本地并清理已合入分支：

```bash
git fetch upstream
git checkout main
git merge --ff-only upstream/main
git push origin main
git branch -d <type>/<branch-name>
git push origin --delete <type>/<branch-name>
```

---

## 6. Agent 执行检查清单

当代理协助开发者按本规范完成协作操作时，应依次核对：

- [ ] `git remote -v` 中 `origin` 指向个人 Fork，`upstream` 指向 `https://github.com/aimmetal-tech/sl-clinic`。
- [ ] 当前不在 `main` 分支，分支名严格匹配 `<type>/<branch-name>`。
- [ ] `git status --short` 与 `git diff --cached` 无敏感文件、录样、模型权重或构建产物。
- [ ] 已运行对应验证命令（`pnpm format:check` / `pnpm check` / `pnpm test:e2e`）并如实记录结果。
- [ ] 推送目标为 `origin`，PR 目标仓库为 `aimmetal-tech/sl-clinic` 的 `main` 分支，正文遵循仓库 PR 模板。
