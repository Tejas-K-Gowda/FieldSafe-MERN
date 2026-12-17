import React, { useContext, useEffect, useRef, useState } from 'react';
import { api, assignment, Badge, date, Heading, Metrics, Notifications, priority, rejected, TableCard, useResources, zone } from './ui';

function csvCell(value) {
  const text = value == null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
  const literal = /^\s*[=+@-]/.test(text) ? "'" + text : text;
  return `"${literal.replaceAll('"', '""')}"`;
}

function download(report, format) {
  const json = format === 'json';
  const content = json ? JSON.stringify(report, null, 2) :
    [Object.keys(report).join(','), Object.values(report).map(csvCell).join(',')].join('\r\n');
  const blob = new Blob([content], { type: json ? 'application/json' : 'text/csv;charset=utf-8' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `${report.id}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

const clock = new Intl.DateTimeFormat('en-IN', {
  day:'2-digit', month:'short', year:'numeric', hour:'2-digit', minute:'2-digit',
  second:'2-digit', fractionalSecondDigits:3, timeZoneName:'short', hour12:false
});
const timestamp = value => clock.format(new Date(value));

function ReportDialog({ report, close }) {
  const ref = useRef(null);
  const notify = useContext(Notifications);
  useEffect(() => { ref.current.showModal(); }, []);
  const checks = report.identifier_checks;
  const verdict = valid => valid ? 'pass' : 'fail';
  const checkLabel = field => checks
    ? 'DFA ' + verdict(checks.dfa[field]) + ' · Regex ' + verdict(checks.regex[field])
    : '—';
  const fields = [
    ['Report ID', report.id], ['Submitted', timestamp(report.created_at)],
    ['Routing decision time', report.routed_at ? timestamp(report.routed_at) : 'No dispatch'],
    ['Assigned at', report.handler_id ? timestamp(report.routed_at) : 'Unassigned'],
    ['Reporter', report.reporter_name], ['Reporter email', report.reporter_email],
    ['Inspector ID', report.inspector_id], ['Violation code', report.violation_code],
    ['PIN code', report.pin_code], ['Zone', zone(report)],
    ['Category', report.category || 'Not classified'], ['Priority', priority(report)], ['Urgency', report.urgency],
    ['Status', report.status], ['Validation', report.validation_status],
    ['Assignment', assignment(report)], ['Branch', report.branch],
    ['Team / depot', [report.team, report.depot].filter(Boolean).join(' / ')],
    ['Authority', report.authority], ['Routing decision', report.decision || 'Not dispatched'],
    ['Inspector ID format', checkLabel('inspector_id')], ['Violation code format', checkLabel('violation_code')],
    ['Classification reason', report.classification_reason], ['Validation message', report.validation_message],
    ['Description', report.description],
  ];

  function print() {
    const popup = window.open('', '_blank', 'width=900,height=700');
    if (!popup) return notify('Allow pop-ups to print or save the report.', true);
    const doc = popup.document;
    doc.title = report.id;
    const style = doc.createElement('style');
    style.textContent = 'body{font:14px Arial;color:#183127;margin:32px} h1{color:#1d6b50} .detail-field{display:grid;grid-template-columns:180px 1fr;border-bottom:1px solid #ddd;padding:7px;overflow-wrap:anywhere;break-inside:avoid}small{font-weight:bold}li>*{display:block}li{margin:10px}';
    doc.head.append(style);
    const heading = doc.createElement('h1');
    heading.textContent = 'FieldSafe inspection report';
    doc.body.append(heading, ref.current.querySelector('#report-detail-content').cloneNode(true));
    popup.onafterprint = () => popup.close();
    popup.print();
  }

  return <dialog id="report-dialog" ref={ref} className="report-dialog" aria-labelledby="report-dialog-title" onClose={close}>
    <div className="dialog-header">
      <div><p className="eyebrow">INSPECTION RECORD</p><h2 id="report-dialog-title">Report details</h2></div>
      <button id="close-report-dialog" className="dialog-close" aria-label="Close report details" onClick={() => ref.current.close()}>×</button>
    </div>
    <div id="report-detail-content" className="report-detail-content">
      <div className="detail-grid">{fields.map(([label, value]) =>
        <div key={label} className="detail-field"><small>{label}</small><div>{value || '—'}</div></div>)}</div>
      <h3>Status history</h3>
      {report.status_history[1]?.changed_at === report.created_at &&
        <p>Automatic dispatch occurred in the same millisecond as submission.</p>}
      <ol className="history-list">{report.status_history.map((entry, index) =>
        <li key={index}><strong>{entry.to_status}</strong><span>{entry.note}</span><time dateTime={entry.changed_at}>{timestamp(entry.changed_at)}</time></li>)}</ol>
    </div>
    <div className="dialog-actions">
      <button id="report-pdf" className="secondary-button" onClick={print}>Print / Save PDF</button>
      <button id="report-json" className="secondary-button" onClick={() => download(report, 'json')}>Download JSON</button>
      <button id="report-csv" className="primary-button" onClick={() => download(report, 'csv')}>Download CSV</button>
    </div>
  </dialog>;
}

export default function Dashboard() {
  const notify = useContext(Notifications);
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [report, setReport] = useState(null);
  const [opening, setOpening] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query), 250);
    return () => clearTimeout(timer);
  }, [query]);
  const { data: [stats, page], error } = useResources('/dashboard/stats', '/reports?' + new URLSearchParams({ search, status }));
  async function open(id) {
    setOpening(true);
    try { setReport(await api('/reports/' + encodeURIComponent(id))); }
    catch (err) { notify(err.message, true); }
    finally { setOpening(false); }
  }
  const filters = <div className="toolbar-actions">
    <input id="report-search" aria-label="Search report ID, inspector or description" placeholder="Search reports"
      value={query} onChange={event => setQuery(event.target.value)} />
    <select id="status-filter" aria-label="Filter by status" value={status} onChange={event => setStatus(event.target.value)}>
      <option value="">All statuses</option>
      {['Pending','Assigned','In Progress','Resolved','Rejected'].map(state => <option key={state}>{state}</option>)}
    </select>
  </div>;
  return <>
    <Heading label="USER DASHBOARD" title="Reports at a glance" description="Search a report to see its current status, category and handler." />
    {stats && <Metrics id="stats-grid" total={stats.total} cards={[
      ['Total reports', stats.total], ['Pending', stats.pending, `(${stats.queued} queued)`],
      ['Assigned', stats.assigned], ['In progress', stats.in_progress], ['Resolved', stats.resolved], ['Rejected', stats.rejected],
    ]} />}
    <TableCard id="reports-table" title="Recent reports" description="Priority ordered, newest first" action={filters}
      columns={['Report', 'Category', 'Zone / assignment', 'Status', 'Submitted']} empty={error || (page && 'No reports match this search.')}>
      {page?.reports.map(item => <tr key={item.id}>
        <td><button className="report-link report-open" data-report={item.id} disabled={opening} onClick={() => open(item.id)}>{item.id}</button>
          <span className="subtext">{item.inspector_id} · {item.reporter_name}</span></td>
        <td>{rejected(item) ? 'Not classified' : <><Badge value={item.category} /> {priority(item)}</>}
          <span className="subtext">{item.violation_code}</span></td>
        <td>{zone(item)}<span className="subtext">{assignment(item)}</span></td>
        <td><Badge value={item.status} /></td><td>{date(item.created_at)}</td>
      </tr>)}
    </TableCard>
    {report && <ReportDialog report={report} close={() => setReport(null)} />}
  </>;
}
