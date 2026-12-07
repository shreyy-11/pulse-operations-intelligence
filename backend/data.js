import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_PATH = path.join(ROOT, 'service-usage.json');

const isValidDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.valueOf()) && date.toISOString().slice(0, 10) === value;
};

const recordKey = (record) => `${record.date}|${record.service}|${record.region}`;
const fingerprint = (record) => JSON.stringify([
  record.date, record.service, record.region, record.requests, record.errors, record.p95_ms, record.cost_usd,
]);

function isRecordValid(record) {
  return isValidDate(record.date)
    && typeof record.service === 'string' && record.service.trim().length > 0
    && typeof record.region === 'string' && record.region.trim().length > 0
    && Number.isInteger(record.requests) && record.requests >= 0
    && Number.isInteger(record.errors) && record.errors >= 0 && record.errors <= record.requests
    && (record.p95_ms === null || (Number.isFinite(record.p95_ms) && record.p95_ms >= 0))
    && Number.isFinite(record.cost_usd);
}

/** Normalizes and validates records, removing exact duplicates while retaining conflict evidence. */
export function processUsage(rawRows) {
  if (!Array.isArray(rawRows)) throw new TypeError('Dataset must be a JSON array.');

  const records = rawRows.map((raw, sourceIndex) => {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return { sourceIndex, raw, valid: false, metricsIncluded: false, issue: 'Record is not a JSON object.' };
    }
    const record = {
      sourceIndex,
      date: raw.date,
      service: typeof raw.service === 'string' ? raw.service.trim().toLowerCase() : raw.service,
      rawService: raw.service,
      region: typeof raw.region === 'string' ? raw.region.trim() : raw.region,
      requests: raw.requests,
      errors: raw.errors,
      p95_ms: raw.p95_ms,
      cost_usd: raw.cost_usd,
      valid: isRecordValid({ ...raw, service: typeof raw.service === 'string' ? raw.service.trim() : raw.service }),
      metricsIncluded: false,
      issue: null,
    };
    if (!record.valid) record.issue = 'Invalid field, date, or metric type; excluded from calculations.';
    return record;
  });

  const findings = [];
  const validRows = records.filter((record) => record.valid);
  const fingerprints = new Map();
  const duplicateIndices = new Set();
  for (const record of validRows) {
    const signature = fingerprint(record);
    const first = fingerprints.get(signature);
    if (first) {
      duplicateIndices.add(record.sourceIndex);
      findings.push({
        id: `duplicate-${record.sourceIndex}`,
        type: 'duplicate',
        severity: 'warning',
        title: 'Identical duplicate removed',
        date: record.date,
        service: record.service,
        sourceIndices: [first.sourceIndex, record.sourceIndex],
        records: [first, record].map((item) => ({
          date: item.date, service: item.service, rawService: item.rawService, region: item.region,
          requests: item.requests, errors: item.errors, p95_ms: item.p95_ms, cost_usd: item.cost_usd,
        })),
        explanation: 'The normalized records have identical dimensions and metric values. The later copy is removed from usage calculations; both source rows remain available in the original JSON.',
      });
    } else fingerprints.set(signature, record);
  }

  const kept = validRows.filter((record) => !duplicateIndices.has(record.sourceIndex));
  const byKey = new Map();
  for (const record of kept) {
    const key = recordKey(record);
    byKey.set(key, [...(byKey.get(key) ?? []), record]);
  }
  const conflictIndices = new Set();
  for (const sameKey of byKey.values()) {
    if (sameKey.length > 1) {
      for (const record of sameKey) {
        conflictIndices.add(record.sourceIndex);
        record.issue = 'Conflicting records share the same date, service, and region; excluded until verified.';
      }
      findings.push({
        id: `conflict-${sameKey[0].date}-${sameKey[0].service}`,
        type: 'conflict',
        severity: 'critical',
        title: 'Conflicting service records',
        date: sameKey[0].date,
        service: sameKey[0].service,
        sourceIndices: sameKey.map((item) => item.sourceIndex),
        records: sameKey.map((item) => ({
          date: item.date, service: item.service, rawService: item.rawService, region: item.region,
          requests: item.requests, errors: item.errors, p95_ms: item.p95_ms, cost_usd: item.cost_usd,
        })),
        explanation: 'Multiple different rows share the normalized date, service, and region. All are kept for traceability and excluded from calculated metrics until verified.',
      });
    }
  }

  for (const record of records) {
    if (record.valid && !duplicateIndices.has(record.sourceIndex) && !conflictIndices.has(record.sourceIndex)) {
      record.metricsIncluded = true;
    }
  }

  for (const record of records.filter((item) => item.valid && !duplicateIndices.has(item.sourceIndex))) {
    if (record.p95_ms === null) findings.push({
      id: `latency-null-${record.sourceIndex}`, type: 'missing_latency', severity: 'warning',
      title: 'P95 latency unavailable', date: record.date, service: record.service,
      sourceIndices: [record.sourceIndex], records: [{ ...record }],
      explanation: 'Latency is null in the source. It stays null and creates a gap in latency charts; it is never treated as zero.',
    });
    if (record.cost_usd < 0) findings.push({
      id: `negative-cost-${record.sourceIndex}`, type: 'negative_cost', severity: 'warning',
      title: 'Negative net cost', date: record.date, service: record.service,
      sourceIndices: [record.sourceIndex], records: [{ ...record }],
      explanation: 'The source reports a negative cost, which may represent a credit or correction. It is preserved, included in net cost, and flagged for review.',
    });
  }

  for (const record of records.filter((item) => !item.valid)) findings.push({
    id: `invalid-${record.sourceIndex}`, type: 'invalid_record', severity: 'critical',
    title: 'Invalid record excluded', sourceIndices: [record.sourceIndex], records: [{ ...record }],
    explanation: record.issue,
  });

  const dates = [...new Set(records.filter((record) => record.valid).map((record) => record.date))].sort();
  const services = [...new Set(records.filter((record) => record.valid).map((record) => record.service))].sort();
  const regions = [...new Set(records.filter((record) => record.valid).map((record) => record.region))].sort();
  const recordDays = new Set(kept.map(recordKey));
  for (const service of services) {
    const serviceRows = kept.filter((record) => record.service === service);
    const region = serviceRows[0]?.region;
    if (!region || serviceRows.some((row) => row.region !== region)) continue;
    for (const date of dates) {
      if (!recordDays.has(`${date}|${service}|${region}`)) findings.push({
        id: `missing-${date}-${service}`, type: 'missing_record', severity: 'warning',
        title: 'Service-day record missing', date, service, sourceIndices: [], records: [],
        explanation: 'No source row exists for this service and date. Missing observations are left absent and never filled with zero.',
      });
    }
  }

  return {
    records: records.filter((record) => record.valid && !duplicateIndices.has(record.sourceIndex)),
    findings,
    metadata: {
      source: 'service-usage.json', sourceRows: rawRows.length,
      recordsAfterDeduplication: records.filter((record) => record.valid && !duplicateIndices.has(record.sourceIndex)).length,
      metricEligibleRecords: records.filter((record) => record.metricsIncluded).length,
      duplicateRowsRemoved: duplicateIndices.size,
      conflictRecordsExcluded: conflictIndices.size,
      invalidRecordsExcluded: records.filter((record) => !record.valid).length,
      dateRange: dates.length ? { start: dates[0], end: dates.at(-1) } : null,
      dates, services, regions,
    },
  };
}

export async function loadUsage() {
  const raw = JSON.parse(await readFile(DATA_PATH, 'utf8'));
  return processUsage(raw);
}

export function calculateSummary(rows) {
  const eligible = rows.filter((record) => record.metricsIncluded);
  const requests = eligible.reduce((sum, row) => sum + row.requests, 0);
  const errors = eligible.reduce((sum, row) => sum + row.errors, 0);
  return {
    totalRequests: requests,
    totalErrors: errors,
    errorRate: requests ? errors / requests : null,
    totalNetCostUsd: Math.round(eligible.reduce((sum, row) => sum + row.cost_usd, 0) * 100) / 100,
    eligibleRecords: eligible.length,
  };
}

