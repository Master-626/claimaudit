# ClaimAudit

[![License: MIT](docs/mit.svg)](LICENSE) · [简体中文](README.zh-CN.md)

ClaimAudit is an open-source static web app for reviewing AI-generated answers and drafts. It splits text locally and lets you audit the resulting claims for facts, numbers, logic, and citations using your own API key.

## Features

- Start with a bilingual, offline sample audit. No key is needed for the sample.
- Split English and Chinese drafts locally, then review issues by severity and status.
- Accept, ignore, or re-check individual claims. Decisions are recorded in the report and leave the draft text intact.
- Compare reviews from a second provider. The agreement indicator compares issue types and severities, so read both reviews before deciding.
- Download or copy the full report as Markdown or JSON.

## Privacy

Drafts are never uploaded to any server run by this project. When you run a live audit, the relevant claim text goes directly from your browser to the configured provider endpoints. Each API key is sent only to its configured endpoint. Keys live in browser memory by default. If you opt to remember a key, it is stored in this browser’s localStorage. Use **Forget key** to remove it. The app has no telemetry or analytics.

## Supported providers

| Settings option | Configuration |
| --- | --- |
| OpenAI-compatible | API base URL, model name, and API key. Use the base path expected by the service, such as `https://api.example.com/v1`. |
| Gemini | Model name and API key for the generative language REST endpoint. |
| Anthropic | Model name and API key for the Messages API. The app sends the browser-direct-access header. |

Use a trusted endpoint that permits cross-origin requests from your app origin and accepts browser API access. CORS and account or model restrictions are controlled by the provider. If a provider blocks browser requests, the app cannot bypass that restriction.

Not affiliated with any AI vendor.

## Run locally

Use Node.js 20 or 22.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Open the printed local URL under `/claimaudit/`. Run the project checks with `npm run lint`, `npm run typecheck`, and `npm test`.

## Deploy to GitHub Pages

In the repository’s **Settings → Pages**, choose **GitHub Actions** as the source. A push to `main` triggers the Pages workflow, which builds and deploys `dist/`. The configured base path is `/claimaudit/`. Update `vite.config.ts` if your deployment uses another path.

## Screenshots

Screenshots will be added in [docs/screenshots](docs/screenshots/).

## Limitations

AI audits can miss errors or flag accurate claims. Verify important findings against primary sources. The app has no live web search and is no substitute for human verification. The local splitter uses punctuation and line breaks, so its boundaries may differ from what a human editor would choose.

## License

[MIT](LICENSE)
