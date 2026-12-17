import React, { useContext, useEffect, useRef, useState } from 'react';
import { api, assignment, Badge, Heading, Notifications, priority, rejected, zone } from './ui';

function Receipt({ report }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.focus({ preventScroll: true });
    ref.current.scrollIntoView({ block: 'nearest' });
  }, [report]);
  const invalid = rejected(report);
  const title = invalid ? 'Report rejected before dispatch' :
    report.assignment_status === 'Queued' ? 'Report accepted and queued' : 'Report accepted and assigned';
  return <div ref={ref} id="submission-result" className={`card result-card ${invalid ? 'error-result' : 'success'}`} role="status" tabIndex={-1}>
    <div className="result-title">
      <div><h2>{title}</h2><p className="muted">{invalid ? 'Correct the issue below and submit again.' : 'Validation and classification complete.'}</p></div>
      <span className="result-id">{report.id}</span>
    </div>
    <div className="result-details">
      <div><small>Category / priority</small><strong>{invalid ? 'Not classified' : <><Badge value={report.category} /> {priority(report)}</>}</strong></div>
      <div><small>Zone</small><strong>{zone(report)}</strong></div>
      <div><small>Assignment</small><strong>{assignment(report)}</strong></div>
      <div><small>Status</small><strong><Badge value={report.status} /></strong></div>
    </div>
    <div className="inline-note"><span className="info-icon">i</span><span>{report.decision || report.validation_message}</span></div>
  </div>;
}

export default function Intake() {
  const notify = useContext(Notifications);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const pending = useRef(null);

  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    setSaving(true);
    setReceipt(null);
    setError('');
    try {
      const payload = Object.fromEntries(new FormData(form));
      const fingerprint = JSON.stringify(payload);
      if (pending.current?.fingerprint !== fingerprint) {
        pending.current = { fingerprint, key: window.crypto?.randomUUID?.() };
      }
      payload.idempotency_key = pending.current.key;
      const report = await api('/reports', { method: 'POST', body: payload });
      pending.current = null;
      setReceipt(report);
      if (!rejected(report)) form.reset();
      notify(rejected(report) ? 'Validation failed' : `Report ${report.id} saved`, rejected(report));
    } catch (err) {
      setError(err.message);
      notify(err.message, true);
    } finally { setSaving(false); }
  }

  return <>
    <Heading label="REPORT INTAKE" title="Submit inspection report" chip="DFA + regex validation"
      description="Validate, classify and dispatch a new field report in one flow." />
    <div className="form-layout">
          <form onSubmit={submit} id="report-form" className="card form-card">
            <div className="section-title"><div><h2>Report details</h2><p>All fields are persisted with the validation outcome.</p></div><span className="step-pill">Intake</span></div>
            <div className="field-grid two">
              <label>Reporter name<input name="reporter_name" required placeholder="e.g. Priya Sharma" /></label>
              <label>Reporter email<input name="reporter_email" type="email" required placeholder="name@agency.gov" /></label>
            </div>
            <div className="field-grid two">
              <label>Inspector ID <span className="hint">INS + 2 letters + 4 digits</span><input name="inspector_id" required placeholder="INSAB1234" pattern="INS[A-Z]{2}[0-9]{4}" /></label>
              <label>Violation code <span className="hint">V##-CATEGORY</span><input name="violation_code" required placeholder="V01-CRITICAL" /></label>
            </div>
            <div className="field-grid two">
              <label>PIN code<input name="pin_code" required inputMode="numeric" pattern="[0-9]{6}" maxLength="6" placeholder="560001" /></label>
              <label>Urgency<select name="urgency" defaultValue="Medium"><option>Low</option><option>Medium</option><option>High</option><option>Critical</option></select></label>
            </div>
            <label>Inspection description<textarea name="description" required rows="5" placeholder="Describe observations, evidence and immediate risk..."></textarea></label>
            <div className="inline-note"><span className="info-icon">i</span><span>Critical category or urgency may trigger the cross-zone priority override. Unknown PIN zones go to the central correction queue.</span></div>
            <div id="form-errors" className="form-errors" role="alert">{error}</div>
            <button className="primary-button" type="submit" disabled={saving}>{saving ? "Validating and dispatching…" : <>Validate &amp; dispatch report <span>→</span></>}</button>
          </form>
          <aside className="card side-card">
            <div className="section-title"><div><h2>Dispatch preview</h2><p>What happens after submission</p></div></div>
            <div className="workflow"><div className="workflow-step done"><span>✓</span><div><strong>Validate</strong><small>DFA and regex agreement</small></div></div><div className="workflow-line"></div><div className="workflow-step"><span>02</span><div><strong>Classify</strong><small>One of five categories</small></div></div><div className="workflow-line"></div><div className="workflow-step"><span>03</span><div><strong>Route</strong><small>Zone table and capacity check</small></div></div><div className="workflow-line"></div><div className="workflow-step"><span>04</span><div><strong>Track</strong><small>Assigned through resolved</small></div></div></div>
            <div className="rule-box"><strong>Identifier rules</strong><code>{'INS[A-Z]{2}[0-9]{4}'}</code><code>{'V[0-9]{2}-[A-Z][A-Z0-9_]*'}</code></div>
          </aside>
        </div>
    {receipt && <Receipt report={receipt} />}
  </>;
}
