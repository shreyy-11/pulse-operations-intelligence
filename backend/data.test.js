import { describe, expect, it } from 'vitest';
import { calculateSummary, processUsage } from './data.js';

const row = (overrides = {}) => ({
  date: '2026-10-01', service: 'AUTH-API', region: 'ap-south-1', requests: 100,
  errors: 5, p95_ms: 20, cost_usd: 2.5, ...overrides,
});

describe('PULSE data processing', () => {
  it('normalizes service names to lowercase', () => {
    expect(processUsage([row()]).records[0].service).toBe('auth-api');
  });

  it('removes identical duplicate rows and records a finding', () => {
    const result = processUsage([row(), row()]);
    expect(result.records).toHaveLength(1);
    expect(result.findings.some((finding) => finding.type === 'duplicate')).toBe(true);
    expect(result.metadata.duplicateRowsRemoved).toBe(1);
  });

  it('excludes different records sharing a normalized service-day key', () => {
    const result = processUsage([row({ service: 'payments-api' }), row({ service: 'Payments-API', requests: 120 })]);
    expect(result.records).toHaveLength(2);
    expect(result.records.every((record) => !record.metricsIncluded)).toBe(true);
    expect(result.findings.some((finding) => finding.type === 'conflict')).toBe(true);
  });

  it('preserves null latency without filling it', () => {
    const result = processUsage([row({ p95_ms: null })]);
    expect(result.records[0].p95_ms).toBeNull();
    expect(result.findings.some((finding) => finding.type === 'missing_latency')).toBe(true);
  });

  it('calculates error rate from summed eligible errors and requests', () => {
    const rows = processUsage([row(), row({ date: '2026-10-02', requests: 300, errors: 15 })]).records;
    expect(calculateSummary(rows).errorRate).toBe(0.05);
  });

  it('preserves and flags a negative cost while including it in net cost', () => {
    const result = processUsage([row({ cost_usd: -7 })]);
    expect(result.records[0].cost_usd).toBe(-7);
    expect(result.findings.some((finding) => finding.type === 'negative_cost')).toBe(true);
    expect(calculateSummary(result.records).totalNetCostUsd).toBe(-7);
  });
});
