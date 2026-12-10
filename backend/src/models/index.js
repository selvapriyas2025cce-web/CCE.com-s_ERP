import mongoose from 'mongoose';

const { Schema, model } = mongoose;
const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name });

const userSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true, select: false },
  role: { type: String, enum: ['super_admin', 'branch_admin', 'team_leader', 'employee'], required: true },
  branch: ref('Branch'),
  team: ref('Team'),
  extension: { type: String, unique: true, sparse: true },
  phone: String,
  active: { type: Boolean, default: true },
  permissions: [{ type: String }],
  passwordResetTokenHash: { type: String, select: false },
  passwordResetExpires: { type: Date, select: false }
}, { timestamps: true });

const setupStateSchema = new Schema({
  key: { type: String, required: true, unique: true },
  status: { type: String, enum: ['open', 'claimed', 'complete'], default: 'open' }
}, { timestamps: true });

const employeeSchema = new Schema({
  user: { ...ref('User'), required: true, unique: true },
  branch: { ...ref('Branch'), required: true, index: true },
  team: ref('Team'),
  extension: { type: String, required: true, unique: true },
  active: { type: Boolean, default: true }
}, { timestamps: true });

const branchSchema = new Schema({
  name: { type: String, required: true, trim: true, unique: true },
  location: String,
  email: String,
  phone: String,
  active: { type: Boolean, default: true },
  admin: ref('User')
}, { timestamps: true });
const teamSchema = new Schema({
  name: { type: String, required: true },
  branch: { ...ref('Branch'), required: true },
  leader: ref('User')
}, { timestamps: true });
const customerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  phone: { type: String, required: true, index: true },
  email: String,
  company: String,
  branch: ref('Branch'),
  createdBy: ref('User')
}, { timestamps: true });
const leadSchema = new Schema({
  customer: { ...ref('Customer'), required: true },
  branch: ref('Branch'),
  assignedTo: ref('User'),
  status: { type: String, enum: ['New', 'Contacted', 'Interested', 'Not Interested', 'Follow-up', 'Converted'], default: 'New' },
  source: { type: String, default: 'Manual' },
  notes: String,
  history: [{ type: Schema.Types.Mixed }]
}, { timestamps: true });
const callSchema = new Schema({
  direction: { type: String, enum: ['incoming', 'outgoing'], required: true },
  status: { type: String, enum: ['initiated', 'ringing', 'connected', 'answered', 'missed', 'failed', 'completed', 'rejected', 'busy'], default: 'initiated' },
  provider: { type: String, enum: ['exotel', 'plivo', 'mock'] },
  providerCallId: String,
  providerRequestId: String,
  providerLegIds: [{ type: String }],
  providerStatus: String,
  from: String,
  to: String,
  employee: ref('User'),
  branch: ref('Branch'),
  lead: ref('Lead'),
  customer: ref('Customer'),
  startedAt: Date,
  initiatedAt: Date,
  connectedAt: Date,
  endedAt: Date,
  durationSeconds: { type: Number, default: 0 }
}, { timestamps: true });
callSchema.index({ provider: 1, providerCallId: 1 }, {
  unique: true,
  partialFilterExpression: { providerCallId: { $type: 'string' } }
});
const dispositionSchema = new Schema({
  call: { ...ref('Call'), required: true, unique: true },
  employee: ref('User'),
  lead: ref('Lead'),
  outcome: { type: String, required: true },
  response: String,
  remarks: String,
  nextFollowUpAt: Date,
  leadStatus: String
}, { timestamps: true });
const followUpSchema = new Schema({
  lead: { ...ref('Lead'), required: true },
  assignedTo: ref('User'),
  branch: ref('Branch'),
  dueAt: { type: Date, required: true },
  note: String,
  status: { type: String, enum: ['pending', 'completed'], default: 'pending' },
  createdBy: ref('User')
}, { timestamps: true });
const notificationSchema = new Schema({
  user: { ...ref('User'), required: true, index: true },
  type: { type: String, required: true },
  message: { type: String, required: true },
  readAt: Date,
  data: Schema.Types.Mixed
}, { timestamps: true });
const telephonyConfigSchema = new Schema({
  singleton: { type: String, default: 'central', unique: true, immutable: true },
  provider: { type: String, enum: ['mock', 'exotel', 'plivo'], default: 'mock' },
  incomingNumber: { type: String, required: true },
  outgoingNumber: { type: String, required: true },
  recordingEnabled: { type: Boolean, default: true },
  updatedBy: ref('User')
}, { timestamps: true });
const recordingSchema = new Schema({
  call: { ...ref('Call'), required: true, unique: true },
  branch: ref('Branch'),
  employee: ref('User'),
  provider: { type: String, enum: ['exotel', 'plivo'] },
  providerRecordingId: String,
  providerRecordingUrl: { type: String, select: false },
  recordingUrl: { type: String, select: false },
  storageKey: { type: String, select: false },
  contentType: String,
  startedAt: Date,
  durationSeconds: Number,
  status: { type: String, enum: ['pending', 'uploading', 'ready', 'failed'], default: 'pending' },
  attempts: { type: Number, default: 0 },
  processingStartedAt: Date,
  lastError: { type: String, select: false }
}, { timestamps: true });

export const User = model('User', userSchema);
export const SetupState = model('SetupState', setupStateSchema);
export const Employee = model('Employee', employeeSchema);
export const Branch = model('Branch', branchSchema);
export const Team = model('Team', teamSchema);
export const Customer = model('Customer', customerSchema);
export const Lead = model('Lead', leadSchema);
export const Call = model('Call', callSchema);
export const CallDisposition = model('CallDisposition', dispositionSchema);
export const FollowUp = model('FollowUp', followUpSchema);
export const Notification = model('Notification', notificationSchema);
export const TelephonyConfig = model('TelephonyConfig', telephonyConfigSchema);
export const CallRecording = model('CallRecording', recordingSchema);
