import mongoose from 'mongoose';
import { categories } from './validation.js';

const { Schema } = mongoose;
const text = { type: String, required: true };
const nullable = { type: String, default: null };
const schemaOptions = { id: false, versionKey: false };
const handlerSchema = new Schema({
  id: { type: Number, required: true, unique: true },
  name: text, zone_key: text,
  role: { ...text, enum: ['District Officer', 'Deputy Officer'] },
  available: { type: Number, enum: [0, 1], default: 1 },
  capacity: { type: Number, min: 1, max: 10, default: 10, validate: Number.isInteger },
}, schemaOptions);

const eventSchema = new Schema({
  from_status: nullable, to_status: text, note: String, changed_at: { type: Date, required: true },
}, { _id: false });
const identifierCheck = { inspector_id: Boolean, violation_code: Boolean };

// One document holds all lifecycle state, dispatch data and the ordered audit trail.
const reportSchema = new Schema({
  id: { ...text, unique: true },
  idempotency_key: nullable,
  reporter_name: text, reporter_email: text, inspector_id: text, violation_code: text,
  pin_code: text, description: text,
  urgency: { ...text, enum: ['Low', 'Medium', 'High', 'Critical'] },
  category: { ...nullable, enum: [...categories, null] },
  classification_reason: text,
  priority: { type: Number, min: 1, max: 5, default: null },
  validation_status: { ...text, enum: ['accepted', 'rejected'] },
  validation_message: text,
  identifier_checks: { dfa: identifierCheck, regex: identifierCheck, agreement: Boolean },
  status: { ...text, enum: ['Pending', 'Assigned', 'In Progress', 'Resolved', 'Rejected'] },
  created_at: { type: Date, required: true },
  status_history: [eventSchema],
  dispatch_id: { type: Number, default: null },
  zone_key: nullable, branch: nullable, team: nullable, depot: nullable, authority: nullable,
  handler_id: { type: Number, default: null }, handler_name: nullable,
  assignment_status: { ...nullable, enum: ['Queued', 'Assigned', 'In Progress', 'Resolved', null] },
  decision: nullable, routed_at: { type: Date, default: null },
}, schemaOptions);

reportSchema.index({ idempotency_key: 1 }, {
  unique: true, partialFilterExpression: { idempotency_key: { $type: 'string' } },
});
reportSchema.index({ dispatch_id: 1 }, {
  unique: true, partialFilterExpression: { dispatch_id: { $type: 'number' } },
});
reportSchema.index({ status: 1, handler_id: 1 });
reportSchema.index({ assignment_status: 1, priority: 1, created_at: 1 });

export function defineModels(connection) {
  const Report = connection.model('Report', reportSchema);
  const Handler = connection.model('Handler', handlerSchema);
  return { Report, Handler };
}
