# PULSE — Operations Intelligence

PULSE is a small, data-first operations dashboard for the SafeAI take-home. It reads the supplied `service-usage.json` and presents historical service health, cost, and data quality. It does not generate sample metrics or describe the source as live.

## Run locally

Requires Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

The root `npm run dev` starts the Express API on `http://localhost:3001` and the Vite app on `http://localhost:5173`. Open the Vite URL. Vite proxies `/api` requests to Express. The API can also be run alone with `npm run dev:api`.

```bash
npm test
npm run build
```

For a single Render web service, use `npm install && npm run build` as the build command and `npm start` as the start command. Express serves the Vite `dist` directory when it exists and continues to serve `/api/usage` and `/api/health` on the same origin. Render's `PORT` environment variable is respected.

## Project map

- `service-usage.json` — original supplied source. It is read at request time and never rewritten.
- `backend/data.js` — validation, normalization, duplicate/conflict handling, findings, and shared calculations.
- `backend/server.js` — Express health and usage endpoints, filtering, and error responses.
- `backend/data.test.js` — tests for service normalization, duplicates, conflicts, null latency, negative cost, and error-rate math.
- `src/App.jsx` — responsive PULSE dashboard, charts, comparison table, morning summary, and quality findings.
- `src/styles.css` — product styling and mobile layout.

## API

`GET /api/usage` returns records, calculated summary metrics, findings, and dataset metadata. Optional query parameters are `service`, `startDate`, and `endDate` (`YYYY-MM-DD`, inclusive). For example:

```text
/api/usage?service=payments-api&startDate=2026-10-01&endDate=2026-10-30
```

Unknown services, malformed dates, and reversed date ranges return HTTP 400 with an explanatory JSON `error`. Data read or parse failures return HTTP 500. `GET /api/health` reports API process health; it does not claim the historical source is live.

Each returned record includes its zero-based `sourceIndex`, normalized `service`, original `rawService`, `metricsIncluded`, and an `issue` where applicable. The summary uses the same `metricsIncluded` records the UI uses. `errorRate` is total eligible errors divided by total eligible requests; it is `null` if there are no eligible requests. `totalNetCostUsd` sums eligible cost values, including negative credits/adjustments.

## Data handling decisions

The source contains 241 rows, dates from 2026-10-01 through 2026-10-30, eight intended services, and these quality findings:

- Service labels are trimmed and lowercased before grouping. The `Payments-API` label is therefore recognized as `payments-api`.
- Identical records after normalization are deduplicated from the API's records and calculations. A finding retains both original source row indices and values. The original JSON remains untouched for traceability.
- Different records with the same normalized date, service, and region are conflicts. Both records stay in the API response with `metricsIncluded: false`, and a finding shows their source values. In particular, both `payments-api` rows from 2026-10-19 are excluded from calculated metrics until verified.
- A missing service-day is reported as missing. No synthetic zero-value record is created. The daily requests chart uses a gap when no eligible record exists for a date.
- `p95_ms: null` stays null and is shown as a gap. Latency is shown by service and day; P95 observations are not averaged across services or days.
- Negative costs are kept, flagged, and included in net cost as recorded. They may represent a credit or correction, but the source alone cannot confirm the cause.
- Invalid dates or metric types are retained as findings and excluded from calculations. Request and error counts must be nonnegative integers, errors cannot exceed requests, nullable latency must otherwise be a nonnegative finite number, and cost must be finite numeric data.

The UI's service comparison shows request totals, error rate (`sum(errors) / sum(requests)`), peak observed daily P95, and net cost for the selected period. Morning Intelligence compares request totals in the first and second halves of the selected daily series and reports actual top request volume and error rate. Action Center flags a service when its request volume changes by at least 25% between those halves; this transparent review threshold is descriptive and does not imply a forecast. The table uses a warm text accent for error rates above 1% as a visual cue, not an operational alert. The Data Quality Center exposes findings with row-level evidence.

Service and date filters apply to API records, summary metrics, charts, comparison rows, and dated findings. Findings without a date (such as invalid source rows) remain visible for context. With all services selected, comparisons show all eight normalized services.
