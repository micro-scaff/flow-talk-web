# Web 测试

在 `flow-talk-web` 仓库根运行以下命令。按 `package.json` 的 `engines.node` 和项目工具链声明选择 Node.js 版本，运行 `node --version` 确认当前版本符合要求。

```bash
npm ci
npm test
npm run lint
npm run typecheck
npm run build
```

只跑某个目录时可传入路径，例如 `npm test -- __test__/app/pages/home/hooks/`。

## 新增测试

- 在 `__test__/` 下镜像被测实现相对于本仓根的路径。例如 `app/pages/home/hooks/use-home-workbench-helpers.ts` 对应 `__test__/app/pages/home/hooks/use-home-workbench-helpers.spec.ts`。
- 纯逻辑使用 Vitest 的 Node 环境。测试正文包含 JSX 时用 `.spec.tsx`，需要 DOM 时在该组件测试文件声明 `// @vitest-environment jsdom`，用 React Testing Library 从可见角色和名称定位真实组件。
- 新增或修改行为时添加对应的可执行断言。修改消息历史合并、回执或输入区时，更新同路径的测试。

当前用例覆盖历史页和实时消息合并、旧消息回执筛选、输入区交互、消息发送确认与去重、撤回和失败状态、会话未读同步，以及登录会话存储、头像地址兼容和退出清理。`npm test` 可以从 Web 仓单独运行。

## 覆盖率

在本仓根运行 `npm run test:coverage`，查看 `app/` 的语句和分支覆盖率。浏览器报告位于 `coverage/index.html`。结合报告检查本次改动的业务分支，并补齐缺少断言的场景。

## 浏览器联调

1. 在配套的 Server 仓按 `README.md` 和 `docs/数据库/数据库落地执行指南.md` 为隔离的 MySQL 8 测试库建表并迁移，例如 `flow_talk_test_browser`。在 `conf/app.ini` 中将 `[mysql]` 指向测试库、`[http]` 的 `addr` 设为 `127.0.0.1:8080`。通过环境变量提供 `FLOW_TALK_MYSQL_PASSWORD` 和 `FLOW_TALK_JWT_SECRET`，如设置了 `FLOW_TALK_MYSQL_DSN`，确认其指向同一测试库。在 Server 仓运行 `make run`。 [服务端仓库](https://github.com/micro-scaff/flow-talk-server)
2. 在 Web 仓运行 `npm ci`，再执行 `npm exec -- react-router dev --host 127.0.0.1 --port 5173 --strictPort`。浏览器访问 `http://127.0.0.1:5173/login`。Web 请求使用页面同源的 `/api`，Vite 将 HTTP 和 WebSocket 转发到 `http://127.0.0.1:8080`，保留原请求的 Host。
3. 在两个独立浏览器上下文分别登录测试账号 A 和 B，例如普通窗口与隐私窗口。需要新建账号时访问 `/register`。打开同一单聊，让 A 发送一条有唯一标记的文本，确认 B 收到，并记录该消息 ID 作为基线。
4. 在 B 的开发者工具切换到 Offline，确认其 `/api/ws` 连接已断开。保持 A 在线，让 A 发送两条可区分的消息，并确认发送成功。恢复 B 的网络，确认 `POST /api/ws/ticket` 成功并出现新的 `/api/ws` 连接，再让 A 发送一条新消息。如漏收消息未自动出现在列表，点「加载更早的流言」分页补齐。按页面的 `data-message-id` 与历史响应核对，确认漏收消息和新消息按 ID 升序出现，每条只出现一次。需要验证新消息先到时，可在 B 的开发者工具为 `/api/conversations/messages/list` 单独限速，观察新消息先经 WebSocket 到达，再核对历史补齐结果。 [Chrome 网络面板](https://developer.chrome.com/docs/devtools/network/reference/)
5. 涉及旧消息回执时，让 B 保持会话可见并补齐旧消息。在 A 对同一条旧消息打开「查看已读回执」，确认 B 出现在已读名单。

记录两仓的 `git rev-parse HEAD`、实际启动命令、浏览器和数据库环境，以及每项验收结果。若工作树含未提交的变更或某项未覆盖，一并注明。记录中使用消息 ID 和测试标记即可，握手票据和账号凭据留在本地环境。
