import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { after, before, beforeEach, test } from 'node:test';
import { createApp } from '../server/app.js';

// Use a unique local database, independent of any configured demo database.
const database = 'fieldsafe_test_' + randomUUID().replaceAll('-', '');
const mongoUri = 'mongodb://127.0.0.1:27018/' + database;
let app, listener, api;

before(async () => {
  app = await createApp({ mongoUri });
  assert.equal(app.locals.connection.name, database);
  listener = app.listen(0, '127.0.0.1');
  await once(listener, 'listening');
  api = `http://127.0.0.1:${listener.address().port}/api`;
});

beforeEach(async () => {
  const { Report, Handler } = app.locals.models;
  assert.equal(Report.db.name, database);
  assert.equal(Handler.db.name, database);
  await Report.deleteMany({});
  await Handler.updateMany({}, { $set: { available: 1, capacity: 10 } });
});

after(async () => {
  const connection = app?.locals.connection;
  try {
    if (listener?.listening) await new Promise(resolve => listener.close(resolve));
    if (connection?.name === database) await connection.dropDatabase();
  } finally {
    await connection?.close();
  }
});

async function request(method, path, body, expected = 200) {
  const response = await fetch(api + path, {
    method,
    headers: body === undefined ? {} : { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15000),
  });
  const data = await response.json();
  const allowed = Array.isArray(expected) ? expected : [expected];
  assert.ok(allowed.includes(response.status),
    `${method} ${path} expected ${allowed.join(' or ')}, received ${response.status}: ${JSON.stringify(data)}`);
  return data;
}

const payload = {
  reporter_name: 'Test Inspector', reporter_email: 'inspector@example.org',
  inspector_id: 'INSAB1234', violation_code: 'V02-MAJOR', pin_code: '560001',
  description: 'Routine inspection', urgency: 'High',
};
const get = (path, status) => request('GET', path, undefined, status);
const submit = (changes = {}, status = 201) =>
  request('POST', '/reports', { ...payload, ...changes }, status);
const read = report => get('/reports/' + report.id);
const change = (report, status, expected) =>
  request('PATCH', `/reports/${report.id}/status`, { status }, expected);
const update = (handler, changes, expected) =>
  request('PATCH', '/handlers/' + handler.id, changes, expected);
const history = report => report.status_history.map(entry => entry.to_status);
const stats = () => get('/dashboard/stats');
async function roster(zone) {
  const { handlers } = await get('/handlers');
  return handlers.filter(handler => !zone || handler.zone_key === zone);
}

async function disable(zone) {
  const handlers = await roster(zone);
  for (const handler of handlers) await update(handler, { available: 0 });
  return handlers;
}

test('health and validation spec expose the five categories in priority order', async () => {
  assert.equal((await get('/health')).status, 'ok');
  const spec = await get('/validation/spec');
  assert.deepEqual(spec.categories, ['Critical', 'Major', 'Minor', 'Advisory', 'Passed']);
  assert.equal(spec.inspector_id, 'INS[A-Z]{2}[0-9]{4}');
});

test('the demo report is validated, dispatched and persisted with its decision', async () => {
  const report = await submit({ violation_code: 'V01-CRITICAL', description: 'Critical contamination risk.' });
  assert.equal(report.validation_status, 'accepted');
  assert.equal(report.identifier_checks.agreement, true);
  assert.deepEqual(report.identifier_checks.dfa, { inspector_id: true, violation_code: true });
  assert.deepEqual(report.identifier_checks.regex, report.identifier_checks.dfa);
  assert.equal(report.category, 'Critical');
  assert.equal(report.priority, 1);
  assert.equal(report.assignment_status, 'Assigned');
  assert.ok(report.handler_name);
  assert.deepEqual(history(report), ['Pending', 'Assigned']);
  const saved = await read(report);
  assert.equal(saved.id, report.id);
  assert.equal(saved.handler_id, report.handler_id);
  assert.ok(saved.decision);
  assert.deepEqual(saved.status_history, report.status_history);
});

test('unstructured input, unsupported urgency and non-text retry keys leave no reports', async () => {
  for (const body of [{}, ['array'], 'string']) await request('POST', '/reports', body, 400);
  await submit({ urgency: 'Emergency' }, 400);
  await submit({ idempotency_key: [] }, 400);
  assert.equal((await stats()).total, 0);
});

for (const [field, value] of Object.entries({
  reporter_name: null, reporter_email: [], description: {}, inspector_id: 42,
  urgency: false, pin_code: 560001, violation_code: '   ',
})) {
  test(`required ${field} must be nonempty text`, async () => {
    const error = await submit({ [field]: value }, 400);
    assert.ok(error.fields.includes(field));
    assert.equal((await stats()).total, 0);
  });
}

for (const [field, value] of [
  ['inspector_id', 'INSAB123'], ['violation_code', 'V01-'], ['violation_code', 'V77-UNKNOWN'],
  ['pin_code', '５６０００１'], ['pin_code', '56A001'], ['pin_code', '56000'],
]) {
  test(`${field} ${value} produces an auditable rejection without a dispatch`, async () => {
    const rejected = await submit({ [field]: value });
    assert.equal(rejected.validation_status, 'rejected');
    assert.equal(rejected.category, null);
    assert.equal(rejected.priority, null);
    assert.ok(rejected.validation_message);
    const saved = await read(rejected);
    assert.equal(saved.dispatch_id, null);
    assert.equal(saved.handler_id, null);
    assert.deepEqual(history(saved), ['Rejected']);
    await change(rejected, 'Assigned', 409);
  });
}

test('concurrent retries create one report, one dispatch and one open case', async () => {
  const data = { idempotency_key: 'same-mobile-submission' };
  const results = await Promise.all(Array.from({ length: 6 }, () => submit(data, [200, 201])));
  assert.equal(results.filter(row => !row.duplicate).length, 1);
  assert.equal(new Set(results.map(row => row.id)).size, 1);
  assert.equal(new Set(results.map(row => row.dispatch_id)).size, 1);
  assert.equal((await stats()).total, 1);
  assert.equal((await roster()).reduce((sum, h) => sum + h.open_cases, 0), 1);
  await change(results[0], 'Resolved');
  const replay = await submit(data, 200);
  assert.equal(replay.duplicate, true);
  assert.equal(replay.status, 'Resolved');
  assert.equal(replay.id, results[0].id);
});

test('the routing table exposes six zones and two handlers in each', async () => {
  const { routing_table } = await get('/routing');
  assert.deepEqual(routing_table.map(row => row.zone_key), ['Z1', 'Z2', 'Z3', 'Z4', 'Z5', 'Z6']);
  const handlers = await roster();
  for (const zone of routing_table) {
    assert.equal(handlers.filter(h => h.zone_key === zone.zone_key).length, 2);
  }
});

for (const prefix of '123456') {
  test(`PIN prefix ${prefix} routes to Z${prefix} with complete branch details`, async () => {
    const report = await submit({ pin_code: prefix + '60001' });
    assert.equal(report.zone_key, 'Z' + prefix);
    assert.ok(report.branch && report.team && report.depot && report.authority);
    assert.ok((await roster(report.zone_key)).some(h => h.id === report.handler_id));
  });
}

test('the local deputy takes an assignment when the district officer is unavailable', async () => {
  const local = await roster('Z5');
  const primary = local.find(h => h.role === 'District Officer');
  const deputy = local.find(h => h.id !== primary.id);
  await update(primary, { available: 0 });
  const report = await submit();
  assert.equal(report.handler_id, deputy.id);
  assert.equal(report.handler_name, deputy.name);
});

test('the least-loaded eligible local handler receives the next report', async () => {
  const first = await submit();
  const second = await submit();
  assert.notEqual(first.handler_id, second.handler_id);
  assert.notEqual(first.dispatch_id, second.dispatch_id);
  assert.deepEqual((await roster('Z5')).map(h => h.open_cases), [1, 1]);
});

test('malformed status or handler updates fail without changing the roster or history', async () => {
  const report = await submit();
  const [handler] = await roster();
  for (const body of [[], 'invalid', {}, { capacity: 2.5 }, { available: 0.5 }]) {
    await update(handler, body, 400);
    await request('PATCH', `/reports/${report.id}/status`, body, 400);
  }
  for (const capacity of [0, 11]) await update(handler, { capacity }, 400);
  await update(handler, { available: 'invalid' }, 400);
  await request('PATCH', `/reports/${report.id}/status`, { status: 'In Progress', note: [] }, 400);
  assert.deepEqual((await read(report)).status_history, report.status_history);
  assert.deepEqual((await roster())[0], handler);
});

test('status changes update dispatch and history, release load, and prevent reopening', async () => {
  const report = await submit();
  const active = await change(report, 'In Progress');
  assert.equal(active.assignment_status, 'In Progress');
  assert.equal(active.status, 'In Progress');
  const repeated = await change(report, 'In Progress');
  assert.deepEqual(repeated.status_history, active.status_history);
  const resolved = await change(report, 'Resolved');
  assert.equal(resolved.assignment_status, 'Resolved');
  assert.deepEqual(history(resolved), ['Pending', 'Assigned', 'In Progress', 'Resolved']);
  await change(report, 'In Progress', 409);
  assert.equal((await read(report)).status, 'Resolved');
  assert.ok((await roster()).every(h => h.open_cases === 0));
});

test('manual status changes cannot assign a queued case without an eligible handler', async () => {
  const [primary] = await disable('Z5');
  const unknown = await submit({ pin_code: '900001' });
  assert.match(unknown.decision, /correction queue/i);
  const blocked = await submit();
  for (const report of [unknown, blocked]) {
    assert.equal(report.status, 'Pending');
    const unchanged = await change(report, 'Pending');
    assert.equal(unchanged.assignment_status, 'Queued');
    await change(report, 'Assigned', 409);
    assert.deepEqual((await read(report)).status_history, report.status_history);
  }
  await update(primary, { available: 1 });
  assert.equal((await read(unknown)).assignment_status, 'Queued');
  assert.equal((await read(unknown)).handler_id, null);
  assert.equal((await read(blocked)).handler_id, primary.id);
});

test('retries preserve dispatch IDs and prioritize severity before arrival time', async () => {
  const [primary] = await disable('Z5');
  const minor = await submit({ violation_code: 'V03-MINOR' });
  const older = await submit();
  const newer = await submit();
  await update(primary, { capacity: 1, available: 1 });
  const assigned = await read(older);
  assert.equal(assigned.dispatch_id, older.dispatch_id);
  assert.equal(assigned.handler_id, primary.id);
  assert.deepEqual(history(assigned), ['Pending', 'Assigned']);
  assert.equal((await read(newer)).status, 'Pending');
  assert.equal((await read(minor)).status, 'Pending');
  await update(primary, { capacity: 2 });
  assert.equal((await read(newer)).status, 'Assigned');
  assert.equal((await read(minor)).status, 'Pending');
  await update(primary, { capacity: 1 }, 409);
  await change(older, 'Resolved');
  assert.equal((await read(minor)).assignment_status, 'Assigned');
  assert.equal((await stats()).queued, 0);
});

test('critical priority can escalate outside its origin zone during initial dispatch', async () => {
  const local = await disable('Z5');
  const report = await submit({ violation_code: 'V01-CRITICAL' });
  assert.equal(report.assignment_status, 'Assigned');
  assert.equal(report.zone_key, 'Z5');
  assert.ok(report.handler_id && !local.some(h => h.id === report.handler_id));
  assert.match(report.decision, /override/i);
});

test('cross-zone retries respect eligibility and capacity for critical category and urgency', async () => {
  const remote = (await disable()).find(h => h.zone_key === 'Z1');
  const localOnly = await submit();
  const critical = await submit({ violation_code: 'V01-CRITICAL' });
  const urgent = await submit({ urgency: 'Critical' });
  const waiting = await submit({ urgency: 'Critical' });
  assert.equal(urgent.category, 'Major');
  assert.equal(urgent.priority, 1);
  await update(remote, { available: 1, capacity: 2 });
  for (const report of [critical, urgent]) {
    const current = await read(report);
    assert.equal(current.handler_id, remote.id);
    assert.equal(current.zone_key, 'Z5');
    assert.match(current.decision, /override/i);
  }
  assert.equal((await read(waiting)).status, 'Pending');
  assert.equal((await read(localOnly)).status, 'Pending');
});

test('simultaneous submissions cannot overbook a single slot', async () => {
  const [primary] = await disable('Z5');
  await update(primary, { capacity: 1, available: 1 });
  const reports = await Promise.all(Array.from({ length: 8 }, () => submit()));
  assert.equal(new Set(reports.map(report => report.id)).size, 8);
  assert.equal(reports.filter(report => report.handler_id === primary.id).length, 1);
  assert.equal((await stats()).queued, 7);
  assert.equal((await roster('Z5')).find(h => h.id === primary.id).open_cases, 1);
});

test('two concurrent resolutions release only one slot and write a single history entry', async () => {
  const [primary] = await disable('Z5');
  await update(primary, { available: 1, capacity: 1 });
  const active = await submit();
  const first = await submit();
  const second = await submit();
  await Promise.all([change(active, 'Resolved'), change(active, 'Resolved')]);
  assert.deepEqual(history(await read(active)), ['Pending', 'Assigned', 'Resolved']);
  assert.equal((await read(first)).status, 'Assigned');
  assert.equal((await read(second)).status, 'Pending');
  assert.equal((await stats()).queued, 1);
});

test('the handler desk combines active status filters, search, and handler ID', async () => {
  const active = await submit({ inspector_id: 'INSCD5678' });
  const assigned = await submit();
  const resolved = await submit();
  await change(active, 'In Progress');
  await change(resolved, 'Resolved');
  const path = '/reports?status=Assigned&status=In%20Progress';
  const ids = async url => (await get(url)).reports.map(row => row.id);
  assert.deepEqual(new Set(await ids(path)), new Set([active.id, assigned.id]));
  assert.deepEqual(await ids(path + '&search=INSCD5678'), [active.id]);
  assert.deepEqual(await ids(path + '&handler_id=' + assigned.handler_id), [assigned.id]);
  assert.deepEqual(await ids('/reports?search=' + resolved.id), [resolved.id]);
  await get('/reports/not-found', 404);
  await get('/reports?handler_id=invalid', 400);
});

test('accepted reports sort by priority with rejections last', async () => {
  const passed = await submit({ violation_code: 'V05-PASSED' });
  const rejected = await submit({ violation_code: 'V77-UNKNOWN' });
  const critical = await submit({ violation_code: 'V01-CRITICAL' });
  const { reports } = await get('/reports');
  assert.deepEqual(reports.map(row => row.id), [critical.id, passed.id, rejected.id]);
});

test('dashboard tracks all reports while analytics exclude rejections and count fallback separately', async () => {
  await submit({ violation_code: 'V77-UNKNOWN' });
  const empty = await get('/analytics');
  assert.deepEqual(empty.by_category, []);
  assert.deepEqual(empty.by_zone, []);
  assert.deepEqual(empty.by_assignment, []);
  await submit({ pin_code: '900001' });
  await submit();
  await change(await submit({ violation_code: 'V03-MINOR' }), 'In Progress');
  await change(await submit({ violation_code: 'V01-CRITICAL' }), 'Resolved');
  const summary = await stats();
  assert.equal(summary.total, 5);
  for (const key of ['pending', 'assigned', 'in_progress', 'resolved', 'rejected', 'queued']) {
    assert.equal(summary[key], 1, key);
  }
  const analytics = await get('/analytics');
  const counts = group => Object.fromEntries(group.map(({ label, value }) => [label, value]));
  assert.deepEqual(counts(analytics.by_category), { Critical: 1, Major: 2, Minor: 1 });
  assert.deepEqual(counts(analytics.by_zone), { Z5: 3, Fallback: 1 });
  assert.deepEqual(counts(analytics.by_assignment), { Assigned: 1, 'In Progress': 1, Resolved: 1, Queued: 1 });
});
