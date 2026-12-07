import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import app from './server.js';

let server;
let origin;

beforeAll(async () => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  origin = `http://127.0.0.1:${server.address().port}`;
});

afterAll(async () => {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

describe('PULSE usage API', () => {
  it('serves normalized, filtered records and consistent summary metrics', async () => {
    const response = await fetch(`${origin}/api/usage?service=PAYMENTS-API&startDate=2026-10-19&endDate=2026-10-19`);
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(body.records).toHaveLength(2);
    expect(body.records.every((record) => record.service === 'payments-api')).toBe(true);
    expect(body.records.every((record) => !record.metricsIncluded)).toBe(true);
    expect(body.summary).toMatchObject({ totalRequests: 0, totalErrors: 0, errorRate: null, eligibleRecords: 0 });
    expect(body.findings.some((finding) => finding.type === 'conflict')).toBe(true);
  });

  it('returns a helpful client error for invalid date ranges', async () => {
    const response = await fetch(`${origin}/api/usage?startDate=2026-10-20&endDate=2026-10-01`);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/on or before/);
  });
});
