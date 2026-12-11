# ClaimAudit

[![许可证：MIT](docs/mit.svg)](LICENSE) · [English](README.md)

ClaimAudit 是一个用于审查 AI 生成回答和草稿的开源静态网页应用。它在本地拆分文本，再使用你自己的 API 密钥检查论断中的事实、数字、逻辑和引文。

## 功能

- 无需密钥即可离线体验中英双语示例审查。
- 在本地拆分中英文草稿，并按严重程度和处理状态筛选问题。
- 逐条接受、忽略或重新检查。处理决定会记录在报告中，草稿原文保持不变。
- 使用第二个模型复核。对照提示仅比较问题类型和严重程度，做决定前请阅读两份结果。
- 下载或复制完整的 Markdown、JSON 或 CSV 报告。Markdown 和 JSON 报告注明演示或实时审查、模型、语言及部分完成或多次审查的状态；CSV 按行导出论断、模型、审查状态、问题发现、复核对照及错误信息。JSON 报告使用第 2 版结构。

## 隐私

草稿绝不会上传到本项目运营的任何服务器。实时审查时，相关论断由浏览器直接发送到配置的服务商端点。每个 API 密钥只发送到对应端点。密钥默认仅保留在浏览器内存中。选择记住密钥后，它会保存到此浏览器的 localStorage。localStorage 按来源（协议、主机、端口）隔离。同源页面可以读取已记住的密钥，包括同一 `*.github.io` 主机上的其他项目页面。请在共享来源上仅将密钥存于内存，如需记住密钥，可使用专用来源。可使用「清除密钥」删除。本应用不收集遥测或分析数据。

## 支持的服务商

| 设置选项 | 所需配置 |
| --- | --- |
| 兼容 OpenAI 接口 | API 基础地址、模型名称及 API 密钥。请使用服务要求的基础路径，例如 `https://api.example.com/v1`。 |
| Gemini | 用于生成语言 REST 端点的模型名称和 API 密钥。 |
| Anthropic | 用于 Messages API 的模型名称和 API 密钥。应用会发送允许浏览器直接访问的请求头。 |

请使用可信端点，且服务商须允许应用所在来源发起跨域请求和浏览器 API 访问。CORS 和账户或模型访问权限由服务商控制。如果服务商阻止浏览器请求，应用无法绕过限制。

设置会预览实际发送 POST 请求的地址。可输入完整的兼容接口地址或其基础路径。仅输入来源时，应用将追加 `/chat/completions`。接口须使用 HTTPS，`localhost`、`127.0.0.1` 和 `[::1]` 可使用 HTTP。地址不能含用户名、密码、查询参数或片段，请求不能重定向。跨域端点须在浏览器预检时允许应用所在来源、POST 方法及相应请求头。除 `Content-Type` 外，兼容接口须允许 `Authorization`，Gemini 须允许 `x-goog-api-key`，Anthropic 须允许 `x-api-key`、`anthropic-version` 和 `anthropic-dangerous-direct-browser-access`。从托管页面访问回环地址时，浏览器还可能要求获取权限。

本项目与任何 AI 服务商均无关联。

Not affiliated with any AI vendor.

## 本地运行

使用 Node.js 20.19.0 及以上的 20.x 版本、22.13.0 及以上的 22.x 版本，或 24.x 版本。CI 会测试每个系列的最低版本。

```sh
npm ci
npm run dev
npm run build
npm run preview
```

在终端显示的本地地址下打开 `/claimaudit/`。运行 `npm run lint`、`npm run typecheck` 和 `npm test` 进行项目检查。

## 部署到 GitHub Pages

在仓库的 **Settings → Pages** 中将部署来源设为 **GitHub Actions**。推送到 `main` 会触发 Pages 工作流，通过代码检查、类型检查及测试后，才会构建并部署 `dist/`。基础路径为 `/claimaudit/`。如果部署到其他路径，请调整 `vite.config.ts`。

## 截图

![ClaimAudit 桌面端演示模式](docs/screenshots/desktop.png)

![ClaimAudit 移动端界面](docs/screenshots/mobile.png)

## 局限

AI 审查可能漏掉错误，也可能误判正确的表述。重要结论应查阅一手来源并由人工核实。应用不提供实时网页搜索，无法替代人工验证。本地拆分依据标点和换行，拆分结果可能与人工编辑的判断不同。

## 许可证

[MIT](LICENSE)
