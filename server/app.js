import { randomUUID } from 'node:crypto';
import express from 'express';
import mongoose from 'mongoose';
import { defineModels } from './models.js';
import { categories, classifyReport, spec, validateIdentifiers } from './validation.js';
import { assign, dispatch, getRoster, retryQueued, routingTable, seedHandlers, transition } from './dispatch.js';

const requiredFields = ['reporter_name', 'reporter_email', 'inspector_id', 'violation_code', 'pin_code', 'description', 'urgency'];
const transitions = new Map([
  ['Pending', ['Assigned']], ['Assigned', ['In Progress', 'Resolved']],
  ['In Progress', ['Resolved']], ['Resolved', []],
]);

const isObject = body => body && typeof body === 'object' && !Array.isArray(body);
const error = (res, status, message) => res.status(status).json({ error: message });
const validId = id => typeof id === 'string' && /^[0-9]+$/.test(id) && Number(id) > 0 && Number.isSafeInteger(Number(id));
function reportResponse(report, duplicate = false) {
  const { _id, ...data } = report.toObject ? report.toObject() : report;
  return { ...data, duplicate };
}

// A standalone MongoDB instance has atomic document writes. Serialize load checks
// and mutations in this one local server so simultaneous requests cannot overbook.
function makeWriter() {
  let tail = Promise.resolve();
  return callback => (req, res) => {
    const current = tail.then(() => callback(req, res));
    tail = current.catch(() => {});
    return current;
  };
}

function buildReport(Report, data) {
  const { dfa, regex, agreement, errors, message } = validateIdentifiers(data.inspector_id, data.violation_code);
  if (!/^[0-9]{6}$/.test(data.pin_code)) errors.push('PIN code must contain exactly six digits.');
  const classification = errors.length ? null : classifyReport(data.violation_code, data.description);
  if (classification && !classification.mapped) errors.push(classification.reason);
  const valid = errors.length === 0;
  const now = new Date();
  const date = now.toISOString().slice(0, 10).replaceAll('-', '');
  const report = new Report({
    ...data,
    id: 'FSI-' + date + '-' + randomUUID().slice(0, 8).toUpperCase(),
    created_at: now,
    identifier_checks: { dfa, regex, agreement },
    validation_message: errors.join(' ') || message,
    validation_status: valid ? 'accepted' : 'rejected',
    category: valid ? classification.category : null,
    priority: valid ? (data.urgency === 'Critical' ? 1 : classification.priority) : null,
    classification_reason: valid ? classification.reason : 'Classification skipped because the report failed validation.',
  });
  transition(report, valid ? 'Pending' : 'Rejected', 'Report submitted', now);
  return report;
}

function mountRoutes(app, models, nextDispatchId) {
  const { Report, Handler } = models;
  const write = makeWriter();

  app.get('/api/health', async (req, res) => {
    await app.locals.connection.db.command({ ping: 1 });
    res.json({ status: 'ok', service: 'food-safety-inspection-portal' });
  });
  app.get('/api/validation/spec', (req, res) => res.json(spec));
  app.get('/api/routing', (req, res) => res.json({ routing_table: routingTable, fallback: 'Central correction queue' }));

  app.post('/api/reports', write(async ({ body }, res) => {
    if (!isObject(body)) return error(res, 400, 'Request body must be a JSON object.');
    const fields = requiredFields.filter(key => typeof body[key] !== 'string' || !body[key].trim());
    if (fields.length) return res.status(400).json({ error: 'Required fields must contain non-empty text.', fields });
    if (body.idempotency_key != null && typeof body.idempotency_key !== 'string') {
      return error(res, 400, 'Idempotency key must be text.');
    }
    const data = Object.fromEntries(requiredFields.map(key => [key, body[key].trim()]));
    data.idempotency_key = body.idempotency_key?.trim() || null;
    if (data.idempotency_key) {
      const existing = await Report.findOne({ idempotency_key: data.idempotency_key }).lean();
      if (existing) return res.json(reportResponse(existing, true));
    }
    data.inspector_id = data.inspector_id.toUpperCase();
    data.violation_code = data.violation_code.toUpperCase();
    data.urgency = data.urgency[0].toUpperCase() + data.urgency.slice(1).toLowerCase();
    if (!['Low', 'Medium', 'High', 'Critical'].includes(data.urgency)) {
      return error(res, 400, 'Urgency must be Low, Medium, High, or Critical.');
    }
    const report = buildReport(Report, data);
    if (report.status === 'Pending') dispatch(report, await getRoster(models), nextDispatchId++);
    await report.save();
    res.status(201).json(reportResponse(report));
  }));

  app.get('/api/reports', async ({ query }, res) => {
    const filter = {};
    if (query.handler_id) {
      if (!validId(query.handler_id)) return error(res, 400, 'handler_id must be a positive integer.');
      filter.handler_id = Number(query.handler_id);
    }
    const statuses = [query.status ?? ''].flat().map(value => value.trim()).filter(Boolean);
    if (statuses.length) filter.status = { $in: statuses };
    const search = String(query.search ?? '').trim();
    if (search) {
      const literal = search.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
      filter.$or = ['id', 'inspector_id', 'description'].map(key => ({ [key]: new RegExp(literal, 'i') }));
    }
    const reports = await Report.find(filter).sort({ validation_status: 1, priority: 1, created_at: -1, _id: -1 }).lean();
    res.json({ reports: reports.map(report => reportResponse(report)) });
  });

  app.get('/api/reports/:id', async ({ params }, res) => {
    const report = await Report.findOne({ id: params.id }).lean();
    if (!report) return error(res, 404, 'Report not found.');
    res.json(reportResponse(report));
  });

  app.patch('/api/reports/:id/status', write(async ({ body, params }, res) => {
    if (!isObject(body) || typeof body.status !== 'string') return error(res, 400, 'Provide a JSON object with a status string.');
    const { note = 'Status updated' } = body;
    if (typeof note !== 'string') return error(res, 400, 'Note must be text.');
    const status = body.status.trim();
    if (!transitions.has(status)) return error(res, 400, 'Status must be Pending, Assigned, In Progress, or Resolved.');
    const report = await Report.findOne({ id: params.id });
    if (!report) return error(res, 404, 'Report not found.');
    if (report.status === status) return res.json(reportResponse(report));
    if (!transitions.get(report.status)?.includes(status)) {
      return error(res, 409, 'Invalid status transition from ' + report.status + ' to ' + status + '.');
    }
    if (report.status === 'Pending') {
      if (!assign(report, await getRoster(models), note)) {
        return error(res, 409, 'Assignment requires a known zone and an available handler with capacity.');
      }
    } else {
      if (!report.handler_id || report.assignment_status !== report.status) return error(res, 409, 'No matching handler assignment.');
      transition(report, status, note);
    }
    await report.save();
    if (status === 'Resolved') await retryQueued(models);
    res.json(reportResponse(report));
  }));

  app.get('/api/handlers', async (req, res) => res.json({ handlers: await getRoster(models) }));

  app.patch('/api/handlers/:id', write(async ({ body, params }, res) => {
    if (!validId(params.id)) return error(res, 404, 'Handler not found.');
    if (!isObject(body) || !('available' in body || 'capacity' in body)) {
      return error(res, 400, 'Provide a JSON object with available or capacity.');
    }
    const id = Number(params.id);
    const handler = await Handler.findOne({ id }, '-_id').lean();
    if (!handler) return error(res, 404, 'Handler not found.');
    const { available = handler.available, capacity = handler.capacity } = body;
    if (![available, capacity].every(value => ['string', 'number'].includes(typeof value))
        || !/^[01]$/.test(available) || !/^(?:[1-9]|10)$/.test(capacity)) {
      return error(res, 400, 'Availability must be 0/1 and capacity must be an integer from 1 to 10.');
    }
    const load = await Report.countDocuments({ handler_id: id, status: { $in: ['Assigned', 'In Progress'] } });
    if (Number(capacity) < load) return error(res, 409, 'Capacity cannot be below current open case count (' + load + ').');
    const update = { available: Number(available), capacity: Number(capacity) };
    await Handler.updateOne({ id }, { $set: update }, { runValidators: true });
    if (update.available && (!handler.available || update.capacity > handler.capacity)) await retryQueued(models);
    res.json({ handler: { ...handler, ...update } });
  }));

  app.get('/api/dashboard/stats', async (req, res) => {
    const counts = await Report.aggregate([{ $group: { _id: '$status', count: { $sum: 1 } } }]);
    const stats = { total: 0, pending: 0, assigned: 0, in_progress: 0, resolved: 0, rejected: 0 };
    for (const { _id, count } of counts) {
      stats[_id.toLowerCase().replace(' ', '_')] = count;
      stats.total += count;
    }
    res.json({ ...stats, queued: stats.pending });
  });

  app.get('/api/analytics', async (req, res) => {
    const distribution = field => [
      { $group: { _id: field, value: { $sum: 1 } } },
      { $sort: { _id: 1 } },
      { $project: { _id: 0, label: '$_id', value: 1 } },
    ];
    const [data] = await Report.aggregate([
      { $match: { validation_status: 'accepted' } },
      { $facet: {
        by_category: distribution('$category'),
        by_zone: distribution({ $ifNull: ['$zone_key', 'Fallback'] }),
        by_assignment: distribution('$assignment_status'),
      } },
    ]);
    data.by_category.sort((a, b) => categories.indexOf(a.label) - categories.indexOf(b.label));
    res.json(data);
  });

  app.use('/api', (req, res) => error(res, 404, 'API route not found.'));
  app.use((err, req, res, next) => {
    if (res.headersSent) return next(err);
    if (err.type === 'entity.parse.failed') return error(res, 400, 'Invalid JSON body.');
    if (err.status === 413) return error(res, 413, 'Request body too large.');
    if (err.code === 11000) return error(res, 409, 'A report with this identifier already exists.');
    console.error(err);
    error(res, 500, 'Could not complete the request.');
  });
}

export async function createApp({ mongoUri = 'mongodb://127.0.0.1:27018/fieldsafe' } = {}) {
  const connection = await mongoose.createConnection(mongoUri, { serverSelectionTimeoutMS: 5000 }).asPromise();
  try {
    const app = express();
    app.disable('x-powered-by');
    app.use(express.json());
    const models = defineModels(connection);
    app.locals.connection = connection;
    app.locals.models = models;
    await Promise.all([models.Handler.init(), models.Report.init()]);
    await seedHandlers(models.Handler);
    await retryQueued(models);
    const latest = await models.Report.findOne({}, 'dispatch_id').sort({ dispatch_id: -1 }).lean();
    mountRoutes(app, models, (latest?.dispatch_id ?? 0) + 1);
    return app;
  } catch (err) {
    await connection.close();
    throw err;
  }
}
