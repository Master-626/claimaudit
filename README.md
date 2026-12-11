# ClaimAudit

[![License: MIT](docs/mit.svg)](LICENSE) · [简体中文](README.zh-CN.md)

ClaimAudit is an open-source static web app for reviewing AI-generated answers and drafts. It splits text locally and lets you audit the resulting claims for facts, numbers, logic, and citations using your own API key.

## Features

- Start with a bilingual, offline sample audit. No key is needed for the sample.
- Split English and Chinese drafts locally, then review issues by severity and status.
- Accept, ignore, or re-check individual claims. Decisions are recorded in the report and leave the draft text intact.
- Compare reviews from a second model. The comparison shows whether issue categories match by type and severity. Read both reviews for the actual findings.
- Download or copy the full report as Markdown, JSON, or CSV. Markdown and JSON reports identify demo or live reviews, model and language, and partial or mixed runs; CSV exports tabular claim, model, review status, finding, comparison, and error rows. JSON reports use schema version 2.

## Privacy

Drafts are never uploaded to any server run by this project. When you run a live audit, the relevant claim text goes directly from your browser to the configured provider endpoints. Each API key is sent only to its configured endpoint. Keys live in browser memory by default. If you opt to remember a key, it is stored in this browser’s localStorage. localStorage is scoped to the origin (scheme, host, and port). Other pages on the same origin can read remembered keys, including other projects under the same `*.github.io` host. Use memory-only keys on shared origins, or a dedicated origin for remembered keys. Use **Forget key** to remove a saved key. The app has no telemetry or analytics.

## Supported providers

| Settings option | Configuration |
| --- | --- |
| OpenAI-compatible | API base URL, model name, and API key. Use the base path expected by the service, such as `https://api.example.com/v1`. |
| Gemini | Model name and API key for the generative language REST endpoint. |
| Anthropic | Model name and API key for the Messages API. The app sends the browser-direct-access header. |

Use a trusted endpoint that permits cross-origin requests from your app origin and accepts browser API access. CORS and account or model restrictions are controlled by the provider. If a provider blocks browser requests, the app cannot bypass that restriction.

Settings previews the POST URL. Use the full compatible request URL or its base path. A bare origin becomes `/chat/completions`. URLs must use HTTPS, with HTTP allowed for `localhost`, `127.0.0.1`, and `[::1]`. The URL must omit user information, query strings, and fragments. Requests reject redirects. A cross-origin endpoint must permit the app origin, POST, and the preflight request headers for the selected provider. Allow `Content-Type` plus `Authorization` for compatible endpoints, `x-goog-api-key` for Gemini, or `x-api-key`, `anthropic-version`, and `anthropic-dangerous-direct-browser-access` for Anthropic. Browsers may also require permission to access loopback from a hosted page.

Not affiliated with any AI vendor.

## Run locally

Use Node.js 20.19.0 or later in the 20.x series, 22.13.0 or later in the 22.x series, or 24.x. CI tests the minimum version in each series.

```sh
npm ci
npm run dev
npm run build
npm run preview
```

Open the printed local URL under `/claimaudit/`. Run the project checks with `npm run lint`, `npm run typecheck`, and `npm test`.

## Deploy to GitHub Pages

In the repository’s **Settings → Pages**, choose **GitHub Actions** as the source. A push to `main` triggers the Pages workflow, which runs lint, typecheck, and tests before building and deploying `dist/`. The configured base path is `/claimaudit/`. Update `vite.config.ts` if your deployment uses another path.

## Screenshots

![ClaimAudit desktop view in demo mode](docs/screenshots/desktop.png)

![ClaimAudit mobile view](docs/screenshots/mobile.png)

## Limitations

AI audits can miss errors or flag accurate claims. Verify important findings against primary sources. The app has no live web search and is no substitute for human verification. The local splitter uses punctuation and line breaks, so its boundaries may differ from what a human editor would choose.

## License

[MIT](LICENSE)
