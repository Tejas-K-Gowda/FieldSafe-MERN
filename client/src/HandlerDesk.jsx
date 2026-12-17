import React, { useContext, useState } from 'react';
import { api, assignment, Badge, date, Heading, Notifications, priority, TableCard, useResources } from './ui';

function Handler({ handler, busy, update }) {
  const { id, name, zone_key, role, open_cases, capacity, available } = handler;
  const path = '/handlers/' + id;
  const next = available ? 0 : 1;
  function save(event) {
    event.preventDefault();
    update(path, { capacity: event.currentTarget.elements.capacity.valueAsNumber }, 'Capacity updated');
  }
  return <tr>
    <td><strong>{name}</strong><span className="subtext">Handler #{id}</span></td>
    <td>{zone_key}</td><td>{role}</td>
    <td><strong>{open_cases}</strong> / {capacity}</td>
    <td><div className="handler-controls">
      <button className={available ? 'toggle on' : 'toggle'} aria-label={`Set ${name} ${available ? 'away' : 'available'}`}
        aria-pressed={Boolean(available)} title="Toggle availability" data-handler={id} data-available={next}
        disabled={busy} onClick={() => update(path, { available: next }, 'Availability updated')} />
      <span>{available ? 'Available' : 'Away'}</span>
    </div></td>
    <td><form className="handler-controls" onSubmit={save}>
      <input type="number" name="capacity" required min={Math.max(1, open_cases)} max="10" defaultValue={capacity} key={capacity}
        data-capacity={id} aria-label={`Capacity for ${name}`} />
      <button type="submit" className="secondary-button save-capacity" disabled={busy} data-handler={id}>Save</button>
    </form></td>
  </tr>;
}

function Assignment({ report, busy, update }) {
  const { id, status } = report;
  return <tr>
    <td><span className="report-link">{id}</span><span className="subtext">{report.inspector_id}</span></td>
    <td><Badge value={report.category} /></td><td>{priority(report)}</td>
    <td>{assignment(report)}</td><td>{date(report.created_at)}</td>
    <td><select className="status-action" data-report={id} data-status={status} aria-label={`Update status for ${id}`}
      value={status} disabled={busy}
      onChange={e => update(`/reports/${encodeURIComponent(id)}/status`, { status: e.target.value }, 'Report status updated')}>
      {status === 'Assigned' && <option>Assigned</option>}
      <option>In Progress</option><option>Resolved</option>
    </select></td>
  </tr>;
}

export default function HandlerDesk() {
  const notify = useContext(Notifications);
  const [busy, setBusy] = useState(false);
  const { data: [roster, cases], refresh, error } = useResources('/handlers', '/reports?status=Assigned&status=In%20Progress');
  async function update(path, body, message) {
    setBusy(true);
    try {
      await api(path, { method: 'PATCH', body });
      notify(message);
    } catch (err) { notify(err.message, true); }
    finally {
      await refresh();
      setBusy(false);
    }
  }
  const reload = <button className="secondary-button" id="handler-refresh" disabled={busy}
    onClick={async () => { if (await refresh()) notify('Roster refreshed'); }}>Refresh roster</button>;

  return <>
    <Heading label="HANDLER DESK" title="Capacity &amp; assignments" description="Keep availability and capacity accurate so dispatch remains balanced." />
    <TableCard id="handlers-table" title="Handler roster" description="Open cases are calculated from active assignments."
      columns={['Handler', 'Zone', 'Role', 'Open cases', 'Availability', 'Capacity']} action={reload} empty={error || (roster && 'No handlers.')}>
      {roster?.handlers.map(handler => <Handler key={handler.id} handler={handler} busy={busy} update={update} />)}
    </TableCard>
    <TableCard id="handler-reports-table" title="Open assignments" className="assignments-card"
      description="Start or resolve a case. Resolved reports remain on the user dashboard."
      columns={['Report', 'Category', 'Priority', 'Handler', 'Submitted', 'Status']} empty={error || (cases && 'No open assignments.')}>
      {cases?.reports.map(report => <Assignment key={report.id} report={report} busy={busy} update={update} />)}
    </TableCard>
  </>;
}
