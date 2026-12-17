const zones = [
  ['North', 'Alpha', 'Delhi', 'Aarav Menon', 'Nisha Kapoor'],
  ['North Central', 'Bravo', 'Lucknow', 'Rohan Iyer', 'Meera Shah'],
  ['West', 'Charlie', 'Jaipur', 'Kabir Rao', 'Tara Joshi'],
  ['West Central', 'Delta', 'Mumbai', 'Vikram Singh', 'Ananya Das'],
  ['South', 'Echo', 'Bengaluru', 'Devika Nair', 'Arjun Bhat'],
  ['East', 'Foxtrot', 'Kolkata', 'Ishaan Bose', 'Pooja Roy'],
];

export const routingTable = zones.map(([zone_name, team, city], i) => ({
  zone_key: 'Z' + (i + 1), zone_name, pin_prefix: String(i + 1),
  branch: zone_name + ' Regulatory Branch', team, depot: city + ' Depot',
  authority: 'District Officer - ' + zone_name,
}));

export async function seedHandlers(Handler) {
  const roles = ['District Officer', 'Deputy Officer'];
  const operations = zones.flatMap((zone, i) => roles.map((role, j) => {
    const id = i * 2 + j + 1;
    const handler = { id, name: zone[3 + j], zone_key: routingTable[i].zone_key, role, available: 1, capacity: 10 };
    return { updateOne: { filter: { id }, update: { $setOnInsert: handler }, upsert: true } };
  }));
  await Handler.bulkWrite(operations);
}

export async function getRoster({ Handler, Report }) {
  const [handlers, counts] = await Promise.all([
    Handler.find({}, '-_id').sort({ id: 1 }).lean(),
    Report.aggregate([
      { $match: { status: { $in: ['Assigned', 'In Progress'] } } },
      { $group: { _id: '$handler_id', load: { $sum: 1 } } },
    ]),
  ]);
  const loads = new Map(counts.map(item => [item._id, item.load]));
  return handlers.map(handler => ({ ...handler, open_cases: loads.get(handler.id) ?? 0 }));
}

export function transition(report, status, note, now = new Date()) {
  report.status_history.push({ from_status: report.status ?? null, to_status: status, note, changed_at: now });
  report.status = status;
  if (report.handler_id != null) report.assignment_status = status;
}

export function assign(report, roster, note) {
  if (!report.zone_key) return false;
  const critical = report.category === 'Critical' || report.urgency === 'Critical';
  const local = h => h.zone_key === report.zone_key;
  const primary = h => h.role === 'District Officer';
  const [handler] = roster.filter(h =>
    (local(h) || critical) && h.available && h.open_cases < Math.min(h.capacity, 10)
  ).sort((a, b) => local(b) - local(a) || a.open_cases - b.open_cases || primary(b) - primary(a) || a.id - b.id);
  if (!handler) return false;
  handler.open_cases++;
  report.handler_id = handler.id;
  report.handler_name = handler.name;
  report.decision = local(handler) ? 'Primary/backup capacity check passed' : 'Critical priority override';
  report.routed_at = new Date();
  transition(report, 'Assigned', note, report.routed_at);
  return true;
}

export function dispatch(report, roster, dispatchId) {
  report.dispatch_id = dispatchId;
  report.assignment_status = 'Queued';
  report.routed_at = new Date();
  const route = routingTable.find(row => row.pin_prefix === report.pin_code[0]);
  if (!route) {
    report.decision = 'Central correction queue: unknown PIN zone or routing key.';
    return;
  }
  for (const field of ['zone_key', 'branch', 'team', 'depot', 'authority']) report[field] = route[field];
  if (!assign(report, roster, 'Dispatch decision')) {
    report.decision = 'All eligible handlers are unavailable or at capacity.';
  }
}

// Caller serializes writes. A restart can safely resume an interrupted retry batch.
export async function retryQueued(models) {
  const queued = await models.Report.find({
    status: 'Pending', assignment_status: 'Queued', zone_key: { $ne: null },
  }).sort({ priority: 1, created_at: 1, dispatch_id: 1 });
  if (!queued.length) return;
  const roster = await getRoster(models);
  for (const report of queued) {
    if (assign(report, roster, 'Capacity available')) await report.save();
  }
}
