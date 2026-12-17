import React from 'react';
import { Heading, Metrics, useResources } from './ui';

function Route({ route, handlers }) {
  function load(role) {
    const handler = handlers.find(h => h.zone_key === route.zone_key && h.role === role);
    return handler ? `${handler.open_cases}/${handler.capacity}${handler.available ? '' : ' · Away'}` : '—';
  }
  return <div className="card route-card">
    <div className="route-top"><h3>{route.zone_name}</h3><span className="zone-key">{route.zone_key}</span></div>
    <p>PIN prefix <strong>{route.pin_prefix}</strong> · {route.authority}</p>
    <div className="route-meta">
      <div><small>District officer</small><strong>{load('District Officer')}</strong></div>
      <div><small>Deputy officer</small><strong>{load('Deputy Officer')}</strong></div>
      <div><small>Branch</small><strong>{route.branch}</strong></div>
      <div><small>Dispatch</small><strong>Fewest open cases</strong></div>
    </div>
  </div>;
}

export function Routing() {
  const { data: [routes, roster, pending], error } = useResources('/routing', '/handlers', '/reports?status=Pending');
  const corrections = pending?.reports.filter(item => !item.zone_key).length;
  return <>
    <Heading label="ROUTING MANAGEMENT" title="Routing table &amp; decisions" description="PIN prefixes 1 through 6 identify the six local zones." />
    <div id="routing-grid" className="routing-grid">
      {routes?.routing_table.map(route => <Route key={route.zone_key} route={route} handlers={roster.handlers} />)}
    </div>
    <div className="card table-card">
      <div className="table-toolbar"><div><h2>Queue &amp; escalation rules</h2>
        <p>Critical priority overrides and capacity exceptions are auditable.</p></div></div>
      <div id="routing-note" className="routing-note">{pending ? <>
        <strong>{pending.reports.length} pending</strong> · {corrections} in the {routes.fallback} for unknown PIN zones ·
        {' '}{pending.reports.length - corrections} waiting for capacity.<br />
        The available local officer with the fewest open cases takes the report. The district officer wins a tie.
        An officer at capacity cannot take more cases. The maximum is 10 open cases.
        Critical category or urgency allows dispatch to another zone when local officers are unavailable.
      </> : error || 'Loading…'}</div>
    </div>
  </>;
}

function Chart({ title, id, values, horizontal = false }) {
  const max = Math.max(1, ...values.map(item => item.value));
  return <div className={horizontal ? 'card chart-card wide' : 'card chart-card'}>
    <h2>{title}</h2>
    <div id={id} className={horizontal ? 'bars horizontal' : 'bars'} aria-label={title + ' chart'}>
      {values.length ? values.map(({ label, value }) => {
        const styles = horizontal ? { width: `${value / max * 100}%` } : { height: value / max * 150 };
        return <div key={label} className="bar-item">
          <span className={horizontal ? 'bar-label' : 'bar-value'}>{horizontal ? label : value}</span>
          <div className="bar-fill" style={styles} />
          <span className={horizontal ? 'bar-value' : 'bar-label'}>{horizontal ? value : label}</span>
        </div>;
      }) : <p className="muted">No data yet.</p>}
    </div>
  </div>;
}

export function Analytics() {
  const { data: [analytics, stats], error } = useResources('/analytics', '/dashboard/stats');
  return <>
    <Heading label="ANALYTICS" title="Inspection analytics" description="Charts cover accepted reports. Unresolved reports include queued cases." />
    {analytics ? <>
      <Metrics id="analytics-kpis" cards={[
        ['Resolved', stats.resolved], ['Unresolved', stats.total - stats.resolved - stats.rejected],
        ['Queued', stats.queued], ['Rejected', stats.rejected],
      ]} />
      <div className="analytics-grid">
        <Chart title="Category mix" id="category-chart" values={analytics.by_category} />
        <Chart title="Zone distribution" id="zone-chart" values={analytics.by_zone} />
        <Chart title="Assignment outcomes" id="assignment-chart" values={analytics.by_assignment} horizontal />
      </div>
    </> : <p role="status">{error || 'Loading…'}</p>}
  </>;
}
