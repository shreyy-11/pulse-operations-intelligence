import { existsSync } from 'node:fs';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadUsage, calculateSummary } from './data.js';

const app = express();
const port = Number(process.env.PORT) || 3001;
const staticRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => res.json({ status: 'ok', service: 'PULSE Operations Intelligence' }));

app.get('/api/usage', async (req, res, next) => {
  try {
    const dataset = await loadUsage();
    const { service, startDate, endDate } = req.query;
    const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
      && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
      && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
    if (startDate && !isDate(startDate)) return res.status(400).json({ error: 'startDate must be a valid YYYY-MM-DD date.' });
    if (endDate && !isDate(endDate)) return res.status(400).json({ error: 'endDate must be a valid YYYY-MM-DD date.' });
    if (startDate && endDate && startDate > endDate) return res.status(400).json({ error: 'startDate must be on or before endDate.' });
    const selectedService = typeof service === 'string' ? service.trim().toLowerCase() : '';
    if (selectedService && !dataset.metadata.services.includes(selectedService)) {
      return res.status(400).json({ error: `Unknown service. Choose one of: ${dataset.metadata.services.join(', ')}.` });
    }
    const records = dataset.records.filter((record) =>
      (!selectedService || record.service === selectedService)
      && (!startDate || record.date >= startDate)
      && (!endDate || record.date <= endDate));
    const findings = dataset.findings.filter((finding) => {
      const matchesService = !selectedService || !finding.service || finding.service === selectedService;
      const matchesStart = !startDate || !finding.date || finding.date >= startDate;
      const matchesEnd = !endDate || !finding.date || finding.date <= endDate;
      return matchesService && matchesStart && matchesEnd;
    });
    res.json({
      records,
      summary: calculateSummary(records),
      findings,
      metadata: { ...dataset.metadata, filteredRecords: records.length, appliedFilters: { service: selectedService || null, startDate: startDate || null, endDate: endDate || null } },
    });
  } catch (error) { next(error); }
});

// Serve the Vite build from the same Render web service when `dist` exists.
if (existsSync(staticRoot)) app.use(express.static(staticRoot));

app.use((error, _req, res, _next) => {
  console.error('PULSE API error:', error);
  res.status(500).json({ error: 'Unable to read or process service usage data.' });
});

if (process.env.NODE_ENV !== 'test') {
  app.listen(port, () => console.log(`PULSE API listening on http://localhost:${port}`));
}

export default app;
