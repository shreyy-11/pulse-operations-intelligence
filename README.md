# PULSE — Operations Intelligence

PULSE is a small, data-first operations dashboard for the SafeAI take-home. It reads the supplied `service-usage.json` and presents historical service health, cost, and data quality. It does not generate sample metrics or describe the source as live.

## Explore the dashboard

Start with **Overview** and leave the filters at their defaults. For the bundled October 2026 dataset, the full-period totals should match these values before display rounding.

| Metric | Expected value |
| --- | ---: |
| Requests | 44,133,921 |
| Errors | 167,073 |
| Error rate | 0.3786% |
| Net cost | $16,485.99 |
| Rows used in calculations | 238 of 241 |

To investigate a gap in the charts, try this example.

1. Select **payments-api** and set both **From** and **To** to October 19, 2026.
2. Open **Data quality** and compare the two conflicting source rows. Neither contributes to the totals. A gap here means there is no reliable observation for the day.
3. Switch to **web-gateway** for the same day. This time the source has no row at all. The missing-record finding explains the gap.
4. Choose **Reset** to restore the full period. Open **Service comparison** to compare all eight services.

Use the latency chart legend to hide individual lines without changing the summary or table. **Show all** restores the hidden lines. **Refresh dataset** requests the file again with the current filters.

## Run locally

Requires Node.js 20 or newer and npm.

```bash
npm install
npm run dev
```

The root `npm run dev` starts the Express API on `http://localhost:3001` and the Vite app on `http://localhost:5173`. Open the Vite URL. Vite proxies `/api` requests to Express. The API can also be run alone with `npm run dev:api`.

### Development and verification

Run commands from the repository root. The React 19 frontend uses Vite, Tailwind CSS, and Recharts. Express 5 reads the JSON file directly, so local development requires no database or API key.

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start both servers in one terminal. |
| `npm run dev:api` | Watch the Express server for code changes. |
| `npm run dev:web` | Run Vite separately when the API is already running. |
| `npm test` | Run the Vitest suite once and exit. |
| `npm run build` | Compile the frontend into `dist/`. |
| `npm start` | Start Express and serve the compiled frontend if present. |

### Preview the production build

Stop the development servers first to free port 3001. Run the following commands, then open [the built dashboard](http://localhost:3001). Rebuild after frontend changes and restart Express if it was running before the first build.

```bash
npm test
npm run build
npm start
```

### Deploy to Render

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

### Check the API locally

Open [the health endpoint](http://localhost:3001/api/health) to check that Express is running. Then open [the October 19 payments query](http://localhost:3001/api/usage?service=payments-api&startDate=2026-10-19&endDate=2026-10-19) to verify data loading and filtering.

The response contains four top-level fields.

| Field | What to check |
| --- | --- |
| `records` | Two rows match the filters. Both have `metricsIncluded: false`. |
| `findings` | The conflict includes the original row indices and values. |
| `metadata` | `filteredRecords` is 2. `appliedFilters` describes this query. The service list, date range, and source counts describe the full file. |
| `summary` | The following values reflect only eligible rows. |

```json
{
  "totalRequests": 0,
  "totalErrors": 0,
  "errorRate": null,
  "totalNetCostUsd": 0,
  "eligibleRecords": 0
}
```

Check `eligibleRecords` before interpreting zero totals as zero traffic. When present, `errorRate` is a fraction. Multiply it by 100 to display a percentage.

## Source file format

`service-usage.json` is a JSON array. Each object describes one service in one region on one day. The first observation in the bundled file looks like this.

```json
{
  "date": "2026-10-01",
  "service": "auth-api",
  "region": "ap-south-1",
  "requests": 179502,
  "errors": 263,
  "p95_ms": 89,
  "cost_usd": 39.13
}
```

Dates use `YYYY-MM-DD`, latency is in milliseconds, and cost is in US dollars. After replacing the file, refresh the dashboard to load the new observations. The example totals above apply only to the bundled file.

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

### Limits of the comparisons

Missing-day detection checks dates observed somewhere in the valid data and services with a single region. A date absent from the entire file will go undetected. For an odd number of days, the second half includes one extra day. Because Morning Intelligence compares totals, differences in coverage can affect the reported change.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| The dashboard reports that service data is unavailable | Open `/api/health` on port 3001. If it fails, check the API terminal. Vite proxies to port 3001 even when Express uses a custom `PORT`. Keep the two ports aligned in development. |
| Health succeeds but usage returns HTTP 500 | Check the server log and verify that the root JSON file exists, is readable, and contains a valid array. |
| Express returns 404 at the site root | Run `npm run build`, then restart `npm start` so Express detects `dist/`. |
| A chart has a gap | Reset the filters and check **Data quality** for missing observations, conflicting rows, or null latency. |
