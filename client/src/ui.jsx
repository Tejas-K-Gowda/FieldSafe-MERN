import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';

export const Notifications = createContext(null);

export async function api(path, { method = 'GET', body, signal } = {}) {
  const response = await fetch('/api' + path, {
    method, signal,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) throw new Error(data?.error || data?.message || 'Cannot load FieldSafe data.');
  return data;
}

// Refresh a view together, aborting requests when filters change or the view closes.
export function useResources(...paths) {
  const key = JSON.stringify(paths);
  const notify = useContext(Notifications);
  const [data, setData] = useState([]);
  const [error, setError] = useState('');
  const pending = useRef(null);
  const refresh = useCallback(async () => {
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    try {
      const results = await Promise.all(JSON.parse(key).map(path => api(path, { signal: request.signal })));
      if (request.signal.aborted) return false;
      setData(results);
      setError('');
      return true;
    } catch (err) {
      if (!request.signal.aborted) {
        setError(err.message);
        notify(err.message, true);
      }
      return false;
    }
  }, [key, notify]);

  useEffect(() => {
    refresh();
    const timer = setInterval(() => {
      if (!document.hidden && !document.querySelector('#view-handler :focus, dialog[open]')) refresh();
    }, 60000);
    return () => {
      pending.current?.abort();
      clearInterval(timer);
    };
  }, [refresh]);
  return { data, refresh, error };
}

export function Heading({ label, title, description, chip }) {
  return <div className="page-heading">
    <div><p className="eyebrow">{label}</p><h1>{title}</h1><p className="muted">{description}</p></div>
    {chip && <div className="heading-chip">{chip}</div>}
  </div>;
}

export function Badge({ value }) {
  return <span className={`badge badge-${(value || '').toLowerCase().replaceAll(' ', '-')}`}>{value || '—'}</span>;
}

export function TableCard({ title, description, action, columns, id, empty, children, className = '' }) {
  return <div className={`card table-card ${className}`}>
    <div className="table-toolbar"><div><h2>{title}</h2><p>{description}</p></div>{action}</div>
    <div className="table-wrap"><table>
      <caption className="sr-only">{title}</caption>
      <thead><tr>{columns.map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody id={id}>{children?.length ? children :
        <tr><td colSpan={columns.length} className="muted">{empty || 'Loading…'}</td></tr>}</tbody>
    </table></div>
  </div>;
}

export function Metrics({ id, cards, total }) {
  return <div id={id} className="stats-grid">
    {cards.map(([label, value, note]) => <div className="stat-card" key={label}>
      <span className="label">{label}</span><strong>{value}</strong>{note && <small> {note}</small>}
      {total !== undefined && <div className="bar"><span style={{ width: `${total ? value / total * 100 : 0}%` }} /></div>}
    </div>)}
  </div>;
}

export const rejected = report => report.status === 'Rejected' || report.validation_status === 'rejected';
export const priority = report => report.priority == null ? '—' : `P${report.priority}`;
export const zone = report => report.zone_key || (rejected(report) ? '—' : 'Unknown zone');
export const date = value => new Date(value).toLocaleString();
export function assignment(report) {
  if (rejected(report)) return 'Not dispatched';
  if (report.handler_name) return report.handler_name;
  if (report.assignment_status === 'Queued') return report.zone_key ? 'Waiting for capacity' : 'Central correction queue';
  return 'Unassigned';
}
