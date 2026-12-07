import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity, AlertCircle, AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight,
  Check, ChevronDown, ChevronRight, Clock3, Database, FileWarning, Menu, RefreshCw,
  ShieldAlert, ShieldCheck, X,
} from 'lucide-react';
import {
  Area, CartesianGrid, ComposedChart, Line, LineChart, ResponsiveContainer,
  Tooltip, XAxis, YAxis,
} from 'recharts';

const serviceColors = ['#c45b3e', '#337f76', '#6578a2', '#ae8546', '#8c6e93', '#5287a0', '#9b6659', '#708174'];
const numberFormat = new Intl.NumberFormat('en-US');
const moneyFormat = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', maximumFractionDigits: 2,
});
const compactNumberFormat = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const compactMoneyFormat = new Intl.NumberFormat('en-US', {
  style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1,
});
const prettyDate = (date) => date
  ? new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  : '—';
const formatPercent = (value) => value == null ? '—' : `${(value * 100).toFixed(2)}%`;

async function fetchUsage(filters, signal) {
  const query = new URLSearchParams();
  if (filters.service !== 'all') query.set('service', filters.service);
  if (filters.startDate) query.set('startDate', filters.startDate);
  if (filters.endDate) query.set('endDate', filters.endDate);
  const response = await fetch(`/api/usage?${query}`, { signal });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload.error || 'Could not load service usage.');
  return payload;
}

function Metric({ label, value, note, className = '' }) {
  return <div className={`metric ${className}`}>
    <div className="metric-label">{label}</div>
    <div className="metric-value">{value}</div>
    <div className="metric-note">{note}</div>
  </div>;
}

function SectionHeading({ index, kicker, title, detail, action }) {
  return <div className="section-heading">
    <div className="section-title-group">
      {index && <span className="section-index">{index}</span>}
      <div>
        {kicker && <div className="eyebrow">{kicker}</div>}
        <h2>{title}</h2>
      </div>
    </div>
    {detail && <p className="section-detail">{detail}</p>}
    {action}
  </div>;
}

function ChartTooltip({ active, payload, label, format = 'count' }) {
  if (!active || !payload?.length) return null;
  const values = payload.filter((item) => item.value != null);
  if (!values.length) return null;
  return <div className="chart-tooltip">
    <div className="tooltip-date">{prettyDate(label)}</div>
    {values.map((item) => <div className="tooltip-value" key={item.dataKey}>
      <span className="tooltip-mark" style={{ backgroundColor: item.color }} />
      <span>{item.name}</span>
      <strong>{format === 'latency' ? `${numberFormat.format(item.value)} ms` : numberFormat.format(item.value)}</strong>
    </div>)}
  </div>;
}

function ActionRow({ item }) {
  const critical = item.severity === 'critical';
  const Icon = critical ? ShieldAlert : AlertTriangle;
  return <div className={`action-row ${critical ? 'is-critical' : 'is-warning'}`}>
    <span className="action-icon"><Icon size={16} strokeWidth={1.8} /></span>
    <div className="action-body">
      <div className="action-title-line">
        <strong>{item.title}</strong>
        {item.service && <span className="service-tag">{item.service}</span>}
      </div>
      <p>{item.explanation}</p>
      <span className="action-meta">
        {item.date ? prettyDate(item.date) : 'Across selected period'}
        <span aria-hidden="true">·</span>
        {item.type.replaceAll('_', ' ')}
      </span>
    </div>
  </div>;
}

function FindingCard({ finding }) {
  const critical = finding.severity === 'critical';
  return <article className={`finding-row ${critical ? 'is-critical' : 'is-warning'}`}>
    <span className="finding-symbol" aria-hidden="true">{critical ? <ShieldAlert size={15} /> : <AlertTriangle size={15} />}</span>
    <div className="finding-main">
      <div className="finding-topline">
        <strong>{finding.title}</strong>
        <span className={`severity-label ${critical ? 'critical' : 'warning'}`}>{critical ? 'Needs verification' : 'Review'}</span>
      </div>
      <p>{finding.explanation}</p>
      <div className="finding-meta">
        {finding.service && <span>{finding.service}</span>}
        {finding.date && <span>{finding.date}</span>}
        {finding.sourceIndices?.length > 0 && <span>Source row{finding.sourceIndices.length > 1 ? 's' : ''} {finding.sourceIndices.map((row) => row + 1).join(', ')}</span>}
      </div>
      {finding.records?.length > 0 && <details className="source-details">
        <summary>Inspect source values <ChevronDown size={13} /></summary>
        <div className="source-values">{finding.records.map((record, index) => <pre key={index}>{JSON.stringify(record, null, 2)}</pre>)}</div>
      </details>}
    </div>
  </article>;
}

function App() {
  const [filters, setFilters] = useState({ service: 'all', startDate: '', endDate: '' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [mobileNav, setMobileNav] = useState(false);
  const mobileMenuRef = useRef(null);
  const [activeSection, setActiveSection] = useState('overview');
  const [hiddenLatency, setHiddenLatency] = useState(() => new Set());

  const closeMobileNav = () => {
    setMobileNav(false);
    if (window.matchMedia('(max-width: 620px)').matches) {
      window.requestAnimationFrame(() => mobileMenuRef.current?.focus());
    }
  };

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setData(null);
    fetchUsage(filters, controller.signal)
      .then(setData)
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') setError(requestError.message);
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [filters, refreshKey]);

  useEffect(() => {
    if (!mobileNav) return undefined;
    const onKeyDown = (event) => { if (event.key === 'Escape') closeMobileNav(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [mobileNav]);

  useEffect(() => setHiddenLatency(new Set()), [filters.service]);

  useEffect(() => {
    const sections = ['overview', 'activity', 'comparison', 'quality']
      .map((id) => document.getElementById(id)).filter(Boolean);
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.filter((entry) => entry.isIntersecting)
        .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
      if (visible) setActiveSection(visible.target.id);
    }, { rootMargin: '-18% 0px -66% 0px', threshold: [0, 0.1, 0.25] });
    sections.forEach((section) => observer.observe(section));
    return () => observer.disconnect();
  }, [data]);

  const records = data?.records ?? [];
  const eligible = useMemo(() => records.filter((record) => record.metricsIncluded), [records]);
  const summary = data?.summary;
  const sourceDates = data?.metadata.dates ?? [];
  const selectedDates = sourceDates.filter((date) =>
    (!filters.startDate || date >= filters.startDate)
    && (!filters.endDate || date <= filters.endDate));

  const daily = useMemo(() => selectedDates.map((date) => {
    const dayRows = eligible.filter((row) => row.date === date);
    return {
      date,
      requests: dayRows.length ? dayRows.reduce((sum, row) => sum + row.requests, 0) : null,
      errors: dayRows.length ? dayRows.reduce((sum, row) => sum + row.errors, 0) : null,
    };
  }), [selectedDates.join(','), eligible]);

  const serviceRows = useMemo(() => (data?.metadata.services ?? []).map((service) => {
    const rows = eligible.filter((row) => row.service === service);
    const requests = rows.reduce((sum, row) => sum + row.requests, 0);
    const errors = rows.reduce((sum, row) => sum + row.errors, 0);
    const latencyValues = rows.map((row) => row.p95_ms).filter((value) => value != null);
    return {
      service, requests, errors,
      errorRate: requests ? errors / requests : null,
      peakP95: latencyValues.length ? Math.max(...latencyValues) : null,
      netCost: rows.length ? rows.reduce((sum, row) => sum + row.cost_usd, 0) : null,
      records: rows.length,
    };
  }).filter((row) => filters.service === 'all' || row.service === filters.service)
    .sort((a, b) => b.requests - a.requests), [data, eligible, filters.service]);

  const latencyServices = serviceRows.filter((row) => row.records > 0).map((row) => row.service);
  const latency = useMemo(() => selectedDates.map((date) => {
    const point = { date };
    for (const service of latencyServices) {
      const record = eligible.find((row) => row.date === date && row.service === service);
      point[service] = record?.p95_ms ?? null;
    }
    return point;
  }), [selectedDates.join(','), latencyServices.join(','), eligible]);

  const findings = data?.findings ?? [];
  const insights = useMemo(() => {
    if (!eligible.length || !daily.length) return null;
    const activeServices = serviceRows.filter((service) => service.records > 0);
    const byRequests = [...activeServices].sort((a, b) => b.requests - a.requests);
    const byErrorRate = [...activeServices].filter((service) => service.errorRate != null)
      .sort((a, b) => b.errorRate - a.errorRate);
    const midpoint = Math.floor(daily.length / 2);
    const firstHalf = daily.slice(0, midpoint);
    const secondHalf = daily.slice(midpoint);
    const sumRequests = (dates) => eligible.filter((row) => dates.some((day) => day.date === row.date))
      .reduce((sum, row) => sum + row.requests, 0);
    const firstTotal = sumRequests(firstHalf);
    const secondTotal = sumRequests(secondHalf);
    const movement = firstTotal ? (secondTotal - firstTotal) / firstTotal : null;
    const serviceChanges = activeServices.map((service) => {
      const first = eligible.filter((row) => row.service === service.service && firstHalf.some((day) => day.date === row.date))
        .reduce((sum, row) => sum + row.requests, 0);
      const second = eligible.filter((row) => row.service === service.service && secondHalf.some((day) => day.date === row.date))
        .reduce((sum, row) => sum + row.requests, 0);
      return { ...service, change: first ? (second - first) / first : null };
    }).filter((service) => service.change != null && Math.abs(service.change) >= 0.25)
      .sort((a, b) => Math.abs(b.change) - Math.abs(a.change));
    return {
      busiest: byRequests[0], highestErrorRate: byErrorRate[0], movement,
      serviceChanges, serviceCount: activeServices.length,
    };
  }, [eligible, daily, serviceRows]);

  const actions = [
    ...findings.filter((item) => item.severity === 'critical'),
    ...(insights?.serviceChanges ?? []).map((service) => ({
      id: `service-change-${service.service}`, type: 'service_change', severity: 'warning', service: service.service,
      title: 'Notable request volume change',
      explanation: `Requests ${service.change > 0 ? 'increased' : 'decreased'} ${Math.abs(service.change * 100).toFixed(1)}% between the first and second halves of this selection. PULSE flags service changes of 25% or more for review.`,
    })),
    ...findings.filter((item) => item.severity !== 'critical'),
  ];
  const errorCount = findings.filter((item) => item.severity === 'critical')
    .reduce((sum, finding) => sum + Math.max(finding.records?.length ?? 0, finding.type === 'invalid_record' ? 1 : 0), 0);
  const warningCount = findings.filter((item) => item.severity !== 'critical').length;
  const sourceRange = data?.metadata.dateRange;
  const activePeriod = filters.startDate || filters.endDate
    ? `${filters.startDate ? prettyDate(filters.startDate) : 'Start'} — ${filters.endDate ? prettyDate(filters.endDate) : 'Latest'}`
    : sourceRange ? `${prettyDate(sourceRange.start)} — ${prettyDate(sourceRange.end)}, ${sourceRange.end.slice(0, 4)}` : 'Selected period';
  const maxRequests = Math.max(...serviceRows.map((service) => service.requests), 1);

  const changeFilter = (key, value) => {
    setFilters((current) => {
      const next = { ...current, [key]: value };
      if (key === 'startDate' && next.endDate && value && value > next.endDate) next.endDate = '';
      if (key === 'endDate' && next.startDate && value && value < next.startDate) next.startDate = '';
      return next;
    });
  };
  const resetFilters = () => setFilters({ service: 'all', startDate: '', endDate: '' });
  const navigateTo = (section) => {
    closeMobileNav();
    document.getElementById(section)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const toggleLatencyService = (service) => setHiddenLatency((current) => {
    const next = new Set(current);
    if (next.has(service)) next.delete(service); else next.add(service);
    return next;
  });

  const renderDashboard = Boolean(data) && !error;

  return <div className="pulse-shell">
    {mobileNav && <button className="nav-scrim" aria-label="Close navigation" onClick={closeMobileNav} />}
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`} aria-label="PULSE navigation">
      <a className="wordmark" href="#overview" onClick={(event) => { event.preventDefault(); navigateTo('overview'); }}>
        <span>PULSE</span><small>OPERATIONS INTELLIGENCE</small>
      </a>
      <div className="workspace"><span className="workspace-mark">S</span><span><strong>SafeAI Platform</strong><small>Service operations</small></span><ChevronDown size={14} /></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="primary-nav" aria-label="Main navigation">
        <button className={activeSection === 'overview' ? 'nav-active' : ''} onClick={() => navigateTo('overview')}><Activity size={16} />Overview</button>
        <button className={activeSection === 'comparison' ? 'nav-active' : ''} onClick={() => navigateTo('comparison')}><Database size={16} />Service comparison</button>
        <button className={activeSection === 'quality' ? 'nav-active' : ''} onClick={() => navigateTo('quality')}><ShieldCheck size={16} />Data quality{findings.length > 0 && <span className="nav-badge">{findings.length}</span>}</button>
      </nav>
      <div className="sidebar-bottom">
        <div className="source-heading"><span className="source-dot" /> SOURCE FILE</div>
        <div className="source-file"><Database size={14} /><span>service-usage.json</span></div>
        <p>{data ? `${data.metadata.sourceRows} original rows` : 'Historical usage data'}</p>
        <div className="sidebar-rule" />
        <div className="workspace-owner"><span className="owner-avatar">SA</span><span><strong>SafeAI</strong><small>Engineering workspace</small></span></div>
      </div>
    </aside>

    <main className="main-area" id="overview" aria-busy={loading}>
      <header className="topbar">
        <button ref={mobileMenuRef} className="mobile-menu" aria-label="Open navigation" aria-expanded={mobileNav} onClick={() => setMobileNav(true)}><Menu size={19} /></button>
        <div className="breadcrumb"><span>SafeAI Platform</span><ChevronRight size={13} /><strong>Service intelligence</strong></div>
        <div className="topbar-context"><span className="history-label"><Clock3 size={13} />Historical report</span><span className="topbar-range">{activePeriod}</span>
          <button className="refresh-button" aria-label="Refresh dataset" title="Refresh dataset" onClick={() => setRefreshKey((key) => key + 1)} disabled={loading}><RefreshCw size={15} className={loading ? 'refreshing' : ''} /></button>
        </div>
      </header>

      <div className="content-wrap">
        <section className="page-intro">
          <div className="intro-copy">
            <div className="eyebrow intro-kicker"><span className="kicker-rule" /> OPERATIONS / SERVICE HEALTH <span className="period-label">{sourceRange?.start.slice(0, 4) ?? 'HISTORICAL'}</span></div>
            <h1>Service activity,<br className="mobile-break" /> in perspective<span className="accent-period">.</span></h1>
            <p>A grounded view of traffic, reliability and spend across your service fleet.</p>
          </div>
          <div className="intro-aside"><span className="aside-label">COVERAGE</span><div><strong>{String(data?.metadata.services.length ?? 8).padStart(2, '0')}</strong><span>services</span></div><p>One shared view of the selected historical period.</p></div>
        </section>

        <section className="filter-strip" aria-label="Dashboard filters">
          <div className="filter-heading"><span className="filter-overline">REPORT SCOPE</span><span className="filter-period">{activePeriod}</span></div>
          <div className="filter-controls">
            <label className="filter-field service-filter"><span>SERVICE</span><div className="select-control"><select value={filters.service} onChange={(event) => changeFilter('service', event.target.value)} aria-label="Filter by service"><option value="all">All services</option>{(data?.metadata.services ?? []).map((service) => <option key={service} value={service}>{service}</option>)}</select><ChevronDown size={14} aria-hidden="true" /></div></label>
            <label className="filter-field date-filter"><span>FROM</span><input type="date" aria-label="Start date" value={filters.startDate} min={sourceRange?.start} max={filters.endDate || sourceRange?.end} onChange={(event) => changeFilter('startDate', event.target.value)} /></label>
            <label className="filter-field date-filter"><span>TO</span><input type="date" aria-label="End date" value={filters.endDate} min={filters.startDate || sourceRange?.start} max={sourceRange?.end} onChange={(event) => changeFilter('endDate', event.target.value)} /></label>
            <button className="reset-button" onClick={resetFilters} disabled={filters.service === 'all' && !filters.startDate && !filters.endDate}>Reset</button>
          </div>
        </section>

        {loading && !data && <section className="loading-state" role="status"><span className="loading-mark"><Activity size={18} /></span><div><strong>Gathering the period</strong><p>Reading and validating the source records…</p></div></section>}
        {error && <section className="error-state" role="alert"><span><AlertCircle size={19} /></span><div><strong>Service data is unavailable</strong><p>{error}</p><button onClick={() => setRefreshKey((key) => key + 1)}><RefreshCw size={14} />Try again</button></div></section>}

        {renderDashboard && <>
          <section className="metrics-section" aria-label="Selected period metrics">
            <Metric label="REQUEST VOLUME" value={summary.eligibleRecords ? compactNumberFormat.format(summary.totalRequests) : '—'} note={summary.eligibleRecords ? `Across ${numberFormat.format(summary.eligibleRecords)} included records` : 'No eligible records in this selection'} />
            <Metric label="ERROR RATE" value={formatPercent(summary.errorRate)} note={summary.eligibleRecords ? `${numberFormat.format(summary.totalErrors)} errors / ${numberFormat.format(summary.totalRequests)} requests` : 'No eligible observations'} />
            <Metric label="NET COST" value={summary.eligibleRecords ? compactMoneyFormat.format(summary.totalNetCostUsd) : '—'} note="Recorded cost, including negative adjustments" />
          </section>

          {insights && <section className="brief-band" aria-labelledby="brief-title">
            <div className="brief-heading"><span className="brief-count">01</span><div><div className="eyebrow">THE PERIOD, IN BRIEF</div><h2 id="brief-title">A little context goes a long way.</h2></div></div>
            <div className="brief-copy"><p><strong>{insights.busiest?.service}</strong> carried the most traffic at {numberFormat.format(insights.busiest?.requests ?? 0)} requests. <strong>{insights.highestErrorRate?.service}</strong> recorded the highest error rate ({formatPercent(insights.highestErrorRate?.errorRate)}).</p>
              {insights.movement == null ? <span className="brief-shift"><Activity size={14} />Not enough observations to compare halves</span> : <span className={`brief-shift ${insights.movement >= 0 ? 'shift-up' : 'shift-down'}`}>{insights.movement >= 0 ? <ArrowUpRight size={15} /> : <ArrowDownRight size={15} />}Requests {insights.movement >= 0 ? 'up' : 'down'} {Math.abs(insights.movement * 100).toFixed(1)}% in the second half</span>}
            </div>
          </section>}

          <section className="activity-layout" id="activity">
            <article className="activity-panel">
              <SectionHeading index="02" kicker="DAILY ACTIVITY" title="Traffic has a rhythm." detail="Request volume and errors, day by day." action={<span className="chart-period">{selectedDates.length} days</span>} />
              {daily.length ? <>
                <div className="activity-legend"><span><i className="legend-swatch requests-swatch" />Requests <small>left scale</small></span><span><i className="legend-swatch errors-swatch" />Errors <small>right scale</small></span><span className="excluded-note"><ShieldCheck size={13} /> Conflicts excluded</span></div>
                <figure className="chart-figure" aria-label="Daily requests and errors for the selected reporting period">
                  <ResponsiveContainer width="100%" height="100%"><ComposedChart accessibilityLayer data={daily} margin={{ top: 12, right: 9, bottom: 0, left: -12 }}>
                    <CartesianGrid stroke="var(--line-soft)" vertical={false} strokeDasharray="3 5" />
                    <XAxis dataKey="date" tickFormatter={prettyDate} axisLine={false} tickLine={false} tick={{ fill: 'var(--text-faint)', fontSize: 10 }} minTickGap={24} dy={8} />
                    <YAxis yAxisId="requests" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-faint)', fontSize: 10 }} tickFormatter={(value) => value >= 1000000 ? `${(value / 1000000).toFixed(1)}m` : `${Math.round(value / 1000)}k`} width={40} />
                    <YAxis yAxisId="errors" orientation="right" axisLine={false} tickLine={false} tick={{ fill: 'var(--text-faint)', fontSize: 10 }} tickFormatter={(value) => value >= 1000 ? `${(value / 1000).toFixed(1)}k` : value} width={34} />
                    <Tooltip content={<ChartTooltip />} />
                    <Area yAxisId="requests" type="monotone" dataKey="requests" name="Requests" stroke="#bd563c" strokeWidth={2.2} fill="#edd1c5" connectNulls={false} isAnimationActive={false} activeDot={{ r: 4, fill: '#bd563c', stroke: '#fff', strokeWidth: 2 }} />
                    <Line yAxisId="errors" type="monotone" dataKey="errors" name="Errors" stroke="#a7413f" strokeWidth={1.8} dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 3, fill: '#a7413f', stroke: '#fff', strokeWidth: 2 }} />
                  </ComposedChart></ResponsiveContainer>
                </figure>
                <div className="chart-footline"><span>Daily totals from eligible records</span><span>Missing observations remain gaps</span></div>
              </> : <div className="empty-chart"><Activity size={19} /><strong>No activity in this range</strong><span>Choose a wider date range to see recorded service activity.</span></div>}
            </article>

            <aside className="action-panel" aria-labelledby="action-title">
              <div className="action-panel-top"><div className="eyebrow">ACTION CENTER</div><span className="action-total">{actions.length} to review</span></div>
              <h2 id="action-title">{actions.length ? <>A few things<br />need a closer look.</> : <>Nothing to chase<br />in this selection.</>}</h2>
              <p className="action-intro">Evidence-led notes from the selected records, with the reason each item matters.</p>
              <div className="severity-summary"><span className="critical-count"><ShieldAlert size={14} />{errorCount} errors</span><span className="warning-count"><AlertTriangle size={14} />{warningCount} warnings</span></div>
              <div className="action-list">{actions.length ? actions.slice(0, 4).map((item) => <ActionRow key={item.id} item={item} />) : <div className="all-clear"><span><Check size={16} /></span><div><strong>No review items</strong><p>No data issues or significant service-volume changes in this selection.</p></div></div>}</div>
              {actions.length > 4 && <button className="ledger-link" onClick={() => navigateTo('quality')}>Review all {findings.length} source findings <ArrowRight size={14} /></button>}
            </aside>
          </section>

          <section className="latency-section">
            <SectionHeading index="03" kicker="RESPONSE TIME" title="Latency, service by service." detail="P95 observations stay separate; missing values are left blank." action={<span className="unit-label">P95 · MS</span>} />
            <div className="latency-legend" aria-label="Toggle services on latency chart">{latencyServices.map((service) => {
              const serviceIndex = (data.metadata.services ?? []).indexOf(service);
              const hidden = hiddenLatency.has(service);
              return <button key={service} className={`legend-toggle ${hidden ? 'legend-muted' : ''}`} aria-pressed={!hidden} onClick={() => toggleLatencyService(service)}><i style={{ backgroundColor: serviceColors[serviceIndex % serviceColors.length] }} />{service}</button>;
            })}{hiddenLatency.size > 0 && <button className="show-all-lines" onClick={() => setHiddenLatency(new Set())}>Show all</button>}</div>
            {latency.length && latencyServices.length ? <figure className="latency-chart" aria-label="Daily p95 latency by service in milliseconds">
              <ResponsiveContainer width="100%" height="100%"><LineChart accessibilityLayer data={latency} margin={{ top: 7, right: 12, bottom: 0, left: -11 }}>
                <CartesianGrid stroke="var(--line-soft)" vertical={false} strokeDasharray="3 5" />
                <XAxis dataKey="date" tickFormatter={prettyDate} axisLine={false} tickLine={false} tick={{ fill: 'var(--text-faint)', fontSize: 10 }} minTickGap={24} dy={8} />
                <YAxis axisLine={false} tickLine={false} tick={{ fill: 'var(--text-faint)', fontSize: 10 }} width={42} />
                <Tooltip content={<ChartTooltip format="latency" />} />
                {latencyServices.filter((service) => !hiddenLatency.has(service)).map((service) => <Line key={service} type="monotone" dataKey={service} name={service} stroke={serviceColors[(data.metadata.services ?? []).indexOf(service) % serviceColors.length]} strokeWidth={1.7} dot={false} connectNulls={false} isAnimationActive={false} activeDot={{ r: 3, stroke: '#fff', strokeWidth: 1.5 }} />)}
              </LineChart></ResponsiveContainer>
            </figure> : <div className="empty-chart latency-empty"><Clock3 size={18} /><strong>No latency records in this selection</strong><span>Latency is not inferred for missing or excluded observations.</span></div>}
            <p className="chart-caption"><span><Clock3 size={13} />A null latency is shown as a gap.</span><span>Values are observed per-service P95, not an average.</span></p>
          </section>

          <section className="comparison-section" id="comparison">
            <SectionHeading index="04" kicker="SERVICE COMPARISON" title={filters.service === 'all' ? 'Eight services, one clear view.' : `${filters.service} in focus.`} detail="Sorted by request volume for the selected period." action={<span className="table-count">{serviceRows.length} {serviceRows.length === 1 ? 'service' : 'services'}</span>} />
            <div className="table-scroll" role="region" aria-label="Service comparison table" tabIndex={0}><table className="service-table">
              <caption className="sr-only">Usage, error rate, peak daily p95 latency and net cost by service</caption>
              <thead><tr><th scope="col">SERVICE</th><th scope="col" className="numeric-heading">REQUESTS</th><th scope="col" className="numeric-heading">ERROR RATE</th><th scope="col" className="numeric-heading">PEAK P95</th><th scope="col" className="numeric-heading">NET COST</th><th scope="col" className="numeric-heading">RECORDS</th></tr></thead>
              <tbody>{serviceRows.map((service, index) => <tr key={service.service}>
                <th scope="row"><span className="table-service"><i style={{ backgroundColor: serviceColors[(data.metadata.services ?? []).indexOf(service.service) % serviceColors.length] }} />{service.service}</span></th>
                <td className="number-cell"><div className="requests-cell"><span>{service.records ? numberFormat.format(service.requests) : '—'}</span><span className="request-track" aria-hidden="true"><i style={{ width: service.records ? `${Math.max((service.requests / maxRequests) * 100, 1)}%` : '0%' }} /></span></div></td>
                <td className="number-cell">{service.errorRate == null ? <span className="dash-value">—</span> : <span className={service.errorRate > 0.01 ? 'rate-attention' : ''}>{formatPercent(service.errorRate)}</span>}</td>
                <td className="number-cell">{service.peakP95 == null ? <span className="dash-value">—</span> : `${numberFormat.format(service.peakP95)} ms`}</td>
                <td className="number-cell">{service.netCost == null ? <span className="dash-value">—</span> : <span className={service.netCost < 0 ? 'cost-credit' : ''}>{moneyFormat.format(service.netCost)}</span>}</td>
                <td className="number-cell records-cell">{service.records || <span className="dash-value">—</span>}</td>
              </tr>)}</tbody>
            </table></div>
            <p className="table-note"><span>Request and cost totals exclude unresolved conflicts.</span><span>Error rates use total errors ÷ total requests. Peak P95 is the highest observed service-day.</span></p>
          </section>

          <section className="quality-section" id="quality">
            <div className="quality-heading-row"><SectionHeading index="05" kicker="DATA QUALITY" title="Trust starts with the source." detail="No missing observation is silently treated as zero." /><div className="quality-status"><ShieldCheck size={15} />{numberFormat.format(summary.eligibleRecords)} records in calculations</div></div>
            <div className="quality-overview">
              <div className="quality-group quality-errors"><div className="quality-group-head"><span className="quality-status-icon"><ShieldAlert size={16} /></span><div><strong>Errors to verify</strong><small>Held out of calculated metrics</small></div><b>{errorCount}</b></div>
                {findings.filter((item) => item.severity === 'critical').map((item) => <div className="quality-count-row" key={item.id}><span>{item.title}</span><b>{item.records?.length ?? 1}</b></div>)}
                {!errorCount && <div className="quality-empty">No critical data errors in this selection.</div>}
              </div>
              <div className="quality-group quality-warnings"><div className="quality-group-head"><span className="quality-status-icon"><AlertTriangle size={16} /></span><div><strong>Worth reviewing</strong><small>Visible, preserved, and explained</small></div><b>{warningCount}</b></div>
                {[
                  ['Identical duplicates removed', findings.filter((item) => item.type === 'duplicate').length],
                  ['Missing service-days', findings.filter((item) => item.type === 'missing_record').length],
                  ['Null latency readings', findings.filter((item) => item.type === 'missing_latency').length],
                  ['Negative cost entries', findings.filter((item) => item.type === 'negative_cost').length],
                ].map(([label, count]) => <div className="quality-count-row" key={label}><span>{label}</span><b>{count}</b></div>)}
                {!warningCount && <div className="quality-empty">No data warnings in this selection.</div>}
              </div>
            </div>
            <div className="finding-ledger">
              <div className="ledger-heading"><div><span className="eyebrow">SOURCE REVIEW</span><h3>What we found, and how it is handled.</h3></div><span className="ledger-total"><FileWarning size={14} />{findings.length} findings</span></div>
              {findings.length ? <div className="finding-list">{findings.map((finding) => <FindingCard key={finding.id} finding={finding} />)}</div> : <div className="ledger-clear"><Check size={16} />No source findings for the selected filters.</div>}
              <p className="source-preservation"><Database size={13} />Original rows remain in <code>service-usage.json</code>; duplicate and conflict evidence retains its source row references.</p>
            </div>
          </section>
        </>}

        <footer className="page-footer"><span><strong>PULSE</strong><span>Operations Intelligence</span></span><span>Historical source · {data?.metadata.source ?? 'service-usage.json'} · {sourceRange?.start ?? '—'} to {sourceRange?.end ?? '—'}</span><span>Built for a clearer read.</span></footer>
      </div>
    </main>
  </div>;
}

export default App;
