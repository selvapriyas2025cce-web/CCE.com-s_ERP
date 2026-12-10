import { Router } from 'express';
import { createHash, randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { Readable } from 'node:stream';
import ExcelJS from 'exceljs';
import {
  Branch, Call, CallDisposition, CallRecording, Customer, Employee, FollowUp, Lead, SetupState,
  Notification, Team, TelephonyConfig, User
} from '../models/index.js';
import { allowRoles, authenticate, branchScope } from '../middleware/auth.js';
import { createRecordingUrl } from '../services/recordingStorage.js';
import { isMailConfigured, sendPasswordResetEmail } from '../services/mailer.js';
import { endProviderCall, normalizeE164, providerReadiness, startProviderCall } from '../services/telephony.js';

const router = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024 } });
const adminRoles = ['super_admin', 'branch_admin'];
const managerRoles = ['super_admin', 'branch_admin', 'team_leader'];
const passwordResetLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 5, standardHeaders: true, legacyHeaders: false });
const send = (res, data, status = 200) => res.status(status).json({ success: true, data });
const scopeFor = (user) => {
  if (user.role === 'super_admin') return {};
  if (user.role === 'team_leader') return { branch: user.branch, team: user.team };
  return { branch: user.branch };
};
const leadScopeFor = async (user) => {
  if (user.role === 'super_admin') return {};
  if (user.role === 'employee') return { branch: user.branch, assignedTo: user._id };
  if (user.role === 'team_leader') return { branch: user.branch, assignedTo: { $in: await User.find({ team: user.team }).distinct('_id') } };
  return { branch: user.branch };
};
const followUpScopeFor = async (user) => {
  if (user.role === 'super_admin') return {};
  if (user.role === 'employee') return { assignedTo: user._id };
  if (user.role === 'team_leader') return { branch: user.branch, assignedTo: { $in: await User.find({ team: user.team }).distinct('_id') } };
  return { branch: user.branch };
};
const callScopeFor = async (user) => {
  if (user.role === 'super_admin') return {};
  if (user.role === 'employee') return { employee: user._id };
  if (user.role === 'team_leader') return { branch: user.branch, employee: { $in: await User.find({ team: user.team }).distinct('_id') } };
  return { branch: user.branch };
};
const addDateRange = (query, from, to, field = 'createdAt') => {
  if (!from && !to) return query;
  const range = {};
  if (from) {
    range.$gte = new Date(from);
    if (Number.isNaN(range.$gte.getTime())) throw Object.assign(new Error('Invalid start date'), { statusCode: 400 });
  }
  if (to) {
    range.$lte = new Date(to);
    if (/^\d{4}-\d{2}-\d{2}$/.test(to)) range.$lte.setHours(23, 59, 59, 999);
    if (Number.isNaN(range.$lte.getTime())) throw Object.assign(new Error('Invalid end date'), { statusCode: 400 });
  }
  query[field] = range;
  return query;
};
const scopedLeadIds = async (user) => {
  const query = await leadScopeFor(user);
  return Lead.find(query).distinct('_id');
};
const emitUser = (userId, event, data) => global.io?.to(String(userId)).emit(event, data);
const notify = async (userId, type, message, data = {}) => {
  if (!userId) return;
  const notification = await Notification.create({ user: userId, type, message, data });
  emitUser(userId, 'notification', notification);
};
const populateLead = (query) => query.populate('customer', 'name phone email company').populate('assignedTo', 'name email extension').populate('branch', 'name');

router.post('/auth/register', async (req, res, next) => {
  try {
    const name = String(req.body.name || '').trim();
    const email = String(req.body.email || '').trim().toLowerCase();
    const password = String(req.body.password || '');
    if (!name || !email.includes('@') || password.length < 12) {
      return res.status(400).json({ success: false, message: 'Enter your name, a valid email, and a password of at least 12 characters' });
    }
    if (await User.exists({})) return res.status(409).json({ success: false, message: 'Registration is closed. Ask your workspace administrator to create your account.' });

    await SetupState.init();
    try {
      await SetupState.updateOne({ key: 'primary-admin' }, { $setOnInsert: { key: 'primary-admin', status: 'open' } }, { upsert: true });
    } catch (error) {
      if (error.code === 11000) return res.status(409).json({ success: false, message: 'Administrator registration is already in progress or complete' });
      throw error;
    }
    const claim = await SetupState.findOneAndUpdate(
      { key: 'primary-admin', status: 'open' },
      { $set: { status: 'claimed' } },
      { new: true }
    );
    if (!claim) return res.status(409).json({ success: false, message: 'Administrator registration is already in progress or complete' });

    let user;
    try {
      user = await User.create({ name, email, password: await bcrypt.hash(password, 12), role: 'super_admin' });
      await SetupState.updateOne({ key: 'primary-admin' }, { $set: { status: 'complete' } });
    } catch (error) {
      if (!await User.exists({})) await SetupState.updateOne({ key: 'primary-admin', status: 'claimed' }, { $set: { status: 'open' } });
      throw error;
    }
    const token = jwt.sign({ sub: user._id }, process.env.JWT_SECRET, { expiresIn: '12h' });
    const safeUser = user.toObject(); delete safeUser.password;
    send(res, { token, user: safeUser }, 201);
  } catch (error) { next(error); }
});
router.post('/auth/login', async (req, res, next) => {
  try {
    const { email, password } = req.body;
    const user = await User.findOne({ email: String(email || '').toLowerCase() }).select('+password');
    if (!user || !user.active || !(await bcrypt.compare(password || '', user.password))) return res.status(401).json({ success: false, message: 'Invalid email or password' });
    const token = jwt.sign({ sub: user._id }, process.env.JWT_SECRET, { expiresIn: '12h' });
    const safeUser = user.toObject(); delete safeUser.password;
    send(res, { token, user: safeUser });
  } catch (error) { next(error); }
});
router.get('/auth/me', authenticate, (req, res) => send(res, { user: req.user }));
router.post('/auth/forgot-password', passwordResetLimiter, async (req, res, next) => {
  try {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (email.length > 320 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ success: false, message: 'Enter a valid work email address' });
    if (!isMailConfigured()) return res.status(503).json({ success: false, message: 'Password reset email is not configured. Contact your workspace administrator.' });
    let resetBase;
    try {
      resetBase = new URL(process.env.CLIENT_URL || 'http://localhost:5173');
    } catch {
      return res.status(503).json({ success: false, message: 'Password reset frontend URL is not configured correctly' });
    }
    if (!['http:', 'https:'].includes(resetBase.protocol) || resetBase.username || resetBase.password || (process.env.NODE_ENV === 'production' && resetBase.protocol !== 'https:')) {
      return res.status(503).json({ success: false, message: 'Password reset frontend URL must use HTTPS in production' });
    }
    const user = await User.findOne({ email, active: true });
    if (user) {
      const token = randomBytes(32).toString('hex');
      user.passwordResetTokenHash = createHash('sha256').update(token).digest('hex');
      user.passwordResetExpires = new Date(Date.now() + 30 * 60 * 1000);
      await user.save();
      const resetUrl = new URL('/reset-password', resetBase);
      resetUrl.searchParams.set('token', token);
      try {
        await sendPasswordResetEmail(email, resetUrl.toString());
      } catch (error) {
        await User.updateOne({ _id: user._id }, { $unset: { passwordResetTokenHash: '', passwordResetExpires: '' } });
        console.error('Password reset email delivery failed', { errorName: error.name });
        return res.status(503).json({ success: false, message: 'Password reset email could not be delivered. Please try again later.' });
      }
    }
    send(res, { message: 'If that account exists, password reset instructions will be sent.' }, 202);
  } catch (error) { next(error); }
});
router.post('/auth/reset-password', passwordResetLimiter, async (req, res, next) => {
  try {
    const token = String(req.body.token || '');
    const password = String(req.body.password || '');
    if (!/^[a-f\d]{64}$/i.test(token) || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ success: false, message: 'Use a valid reset link and a password between 12 and 72 UTF-8 bytes' });
    }
    const passwordResetTokenHash = createHash('sha256').update(token).digest('hex');
    const user = await User.findOneAndUpdate(
      { passwordResetTokenHash, passwordResetExpires: { $gt: new Date() }, active: true },
      {
        $set: { password: await bcrypt.hash(password, 12) },
        $unset: { passwordResetTokenHash: '', passwordResetExpires: '' }
      },
      { new: true, runValidators: true }
    );
    if (!user) return res.status(400).json({ success: false, message: 'This password reset link is invalid or has expired' });
    send(res, { message: 'Password reset successfully. You can now sign in.' });
  } catch (error) { next(error); }
});

router.get('/dashboard', authenticate, async (req, res, next) => {
  try {
    const branchFilter = branchScope(req.user);
    const leadIds = await scopedLeadIds(req.user);
    const callFilter = req.user.role === 'super_admin' ? {} : req.user.role === 'employee'
      ? { employee: req.user._id } : req.user.role === 'team_leader'
        ? { branch: req.user.branch, employee: { $in: await User.find({ team: req.user.team }).distinct('_id') } }
        : branchFilter;
    const followFilter = await followUpScopeFor(req.user);
    const [branches, employees, customers, leads, calls, answered, missed, converted, avg, pending, recentCalls] = await Promise.all([
      req.user.role === 'super_admin' ? Branch.countDocuments() : Promise.resolve(1),
      req.user.role === 'employee' ? Promise.resolve(1) : User.countDocuments({ ...branchFilter, role: { $in: ['branch_admin', 'team_leader', 'employee'] }, ...(req.user.role === 'team_leader' ? { team: req.user.team } : {}) }),
      Customer.countDocuments({ _id: { $in: await Lead.find({ _id: { $in: leadIds } }).distinct('customer') } }),
      Lead.countDocuments({ _id: { $in: leadIds } }),
      Call.countDocuments(callFilter),
      Call.countDocuments({ ...callFilter, status: { $in: ['answered', 'completed'] } }),
      Call.countDocuments({ ...callFilter, status: 'missed' }),
      Lead.countDocuments({ _id: { $in: leadIds }, status: 'Converted' }),
      Call.aggregate([{ $match: { ...callFilter, durationSeconds: { $gt: 0 } } }, { $group: { _id: null, value: { $avg: '$durationSeconds' } } }]),
      FollowUp.countDocuments({ ...followFilter, status: 'pending' }),
      Call.find(callFilter).sort({ createdAt: -1 }).limit(6).populate('employee', 'name').populate('customer', 'name phone')
    ]);
    send(res, {
      stats: { branches, employees, customers, leads, calls, answered, missed, failed: await Call.countDocuments({ ...callFilter, status: 'failed' }), converted, conversionRate: leads ? Math.round(converted / leads * 100) : 0, averageCallSeconds: Math.round(avg[0]?.value || 0), pendingFollowUps: pending },
      recentCalls
    });
  } catch (error) { next(error); }
});

router.get('/branches', authenticate, allowRoles('super_admin'), async (_req, res, next) => {
  try { send(res, await Branch.find().populate('admin', 'name email')); } catch (error) { next(error); }
});
router.post('/branches', authenticate, allowRoles('super_admin'), async (req, res, next) => {
  try {
    const branch = await Branch.create(Object.fromEntries(['name', 'location', 'email', 'phone', 'active'].filter((key) => req.body[key] !== undefined).map((key) => [key, req.body[key]])));
    send(res, branch, 201);
  } catch (error) { next(error); }
});
router.patch('/branches/:id', authenticate, allowRoles('super_admin'), async (req, res, next) => {
  try {
    if (req.body.admin) {
      const admin = await User.findOne({ _id: req.body.admin, role: 'branch_admin', branch: req.params.id });
      if (!admin) return res.status(400).json({ success: false, message: 'Branch administrator must be assigned to this branch' });
    }
    const branch = await Branch.findByIdAndUpdate(req.params.id, req.body, { new: true, runValidators: true }).populate('admin', 'name email');
    if (!branch) return res.status(404).json({ success: false, message: 'Branch not found' });
    send(res, branch);
  } catch (error) { next(error); }
});
router.delete('/branches/:id', authenticate, allowRoles('super_admin'), async (req, res, next) => {
  try {
    const [users, leads, teams, customers, calls, followUps] = await Promise.all([
      User.countDocuments({ branch: req.params.id }),
      Lead.countDocuments({ branch: req.params.id }),
      Team.countDocuments({ branch: req.params.id }),
      Customer.countDocuments({ branch: req.params.id }),
      Call.countDocuments({ branch: req.params.id }),
      FollowUp.countDocuments({ branch: req.params.id })
    ]);
    if (users || leads || teams || customers || calls || followUps) return res.status(409).json({ success: false, message: 'Reassign or remove branch users, teams, leads, customers, calls, and follow-ups before deletion' });
    const branch = await Branch.findByIdAndDelete(req.params.id); if (!branch) return res.status(404).json({ success: false, message: 'Branch not found' }); send(res, branch);
  } catch (error) { next(error); }
});

router.get('/users', authenticate, allowRoles(...managerRoles), async (req, res, next) => {
  try {
    const query = { ...branchScope(req.user) };
    if (req.query.role) query.role = req.query.role;
    if (req.user.role === 'team_leader') query.team = req.user.team;
    send(res, await User.find(query).select('-password').populate('branch', 'name').populate('team', 'name').sort({ name: 1 }));
  } catch (error) { next(error); }
});
router.post('/users', authenticate, allowRoles(...adminRoles), async (req, res, next) => {
  try {
    const { name, email, password, role, branch, team, phone } = req.body;
    if (!name || !email || !password || !role) return res.status(400).json({ success: false, message: 'Name, email, password and role are required' });
    if (req.user.role === 'branch_admin' && ((branch && branch !== String(req.user.branch)) || role === 'super_admin' || role === 'branch_admin')) return res.status(403).json({ success: false, message: 'Cannot create users outside your branch or grant administrator access' });
    let ext;
    if (['employee', 'team_leader'].includes(role)) {
      do { ext = `1${String(Date.now()).slice(-5)}${Math.floor(Math.random() * 10)}`; } while (await User.exists({ extension: ext }));
    }
    if (role !== 'super_admin' && req.user.role === 'super_admin' && !branch) return res.status(400).json({ success: false, message: 'A branch is required for this user role' });
    const userBranch = req.user.role === 'branch_admin' ? req.user.branch : branch;
    if (role !== 'super_admin' && !await Branch.exists({ _id: userBranch })) return res.status(400).json({ success: false, message: 'Select an existing branch for this user' });
    if (team) {
      const teamRecord = await Team.findOne({ _id: team, branch: userBranch });
      if (!teamRecord) return res.status(400).json({ success: false, message: 'Team must belong to the selected branch' });
    }
    const user = await User.create({ name, email, password: await bcrypt.hash(password, 12), role, branch: userBranch, team, phone: phone ? normalizeE164(phone) : undefined, extension: ext });
    if (role === 'employee') await Employee.create({ user: user._id, branch: user.branch, team: user.team, extension: user.extension });
    if (role === 'team_leader' && team) await Team.updateOne({ _id: team, branch: user.branch }, { leader: user._id });
    const safeUser = user.toObject(); delete safeUser.password;
    send(res, safeUser, 201);
  } catch (error) { next(error); }
});
router.patch('/users/:id', authenticate, allowRoles(...adminRoles), async (req, res, next) => {
  try {
    const query = req.user.role === 'super_admin' ? { _id: req.params.id } : { _id: req.params.id, branch: req.user.branch, role: { $nin: ['super_admin', 'branch_admin'] } };
    const allowed = req.user.role === 'super_admin'
      ? ['name', 'phone', 'active', 'team', 'branch', 'role', 'permissions']
      : ['name', 'phone', 'active', 'team'];
    const fields = Object.fromEntries(allowed.filter((key) => req.body[key] !== undefined).map((key) => [key, req.body[key]]));
    const existing = await User.findOne(query);
    if (!existing) return res.status(404).json({ success: false, message: 'User not found or outside your branch' });
    const targetRole = fields.role || existing.role;
    const targetBranch = fields.branch !== undefined ? fields.branch : existing.branch;
    if (targetRole !== 'super_admin' && (!targetBranch || !await Branch.exists({ _id: targetBranch }))) {
      return res.status(400).json({ success: false, message: 'Select an existing branch for this user' });
    }
    if (fields.team === '') fields.team = null;
    if (!['employee', 'team_leader'].includes(targetRole) && existing.team && fields.team === undefined) fields.team = null;
    if (fields.branch !== undefined && String(fields.branch) !== String(existing.branch) && fields.team === undefined) fields.team = null;
    const targetTeam = fields.team !== undefined ? fields.team : existing.team;
    if (targetTeam) {
      if (!['employee', 'team_leader'].includes(targetRole)) return res.status(400).json({ success: false, message: 'Only employees and team leaders can be assigned to a team' });
      const teamRecord = await Team.findOne({ _id: targetTeam, branch: targetBranch });
      if (!teamRecord) return res.status(400).json({ success: false, message: 'Team must belong to the employee branch' });
    }
    const user = await User.findOneAndUpdate(query, fields, { new: true, runValidators: true }).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found or outside your branch' });
    if (user.role === 'employee' && (fields.active !== undefined || fields.branch !== undefined || fields.team !== undefined)) {
      await Employee.updateOne({ user: user._id }, { user: user._id, branch: user.branch, team: user.team, extension: user.extension, active: user.active }, { upsert: true });
    }
    if (fields.role && fields.role !== 'employee') await Employee.deleteOne({ user: user._id });
    if (fields.role === 'employee' && user.branch && user.extension) await Employee.updateOne({ user: user._id }, { user: user._id, branch: user.branch, team: user.team, extension: user.extension, active: user.active }, { upsert: true });
    send(res, user);
  } catch (error) { next(error); }
});
router.get('/teams', authenticate, allowRoles(...managerRoles), async (req, res, next) => {
  try { send(res, await Team.find({ ...branchScope(req.user), ...(req.user.role === 'team_leader' ? { _id: req.user.team } : {}) }).populate('leader', 'name')); } catch (error) { next(error); }
});
router.post('/teams', authenticate, allowRoles(...adminRoles), async (req, res, next) => {
  try {
    const branch = req.user.role === 'branch_admin' ? req.user.branch : req.body.branch;
    if (!branch || !req.body.name) return res.status(400).json({ success: false, message: 'Branch and team name are required' });
    if (req.body.leader && !await User.exists({ _id: req.body.leader, branch, role: 'team_leader' })) return res.status(400).json({ success: false, message: 'Team leader must be an administrator in this branch' });
    send(res, await Team.create({ name: req.body.name, branch, leader: req.body.leader }), 201);
  } catch (error) { next(error); }
});

router.get('/leads', authenticate, async (req, res, next) => {
  try {
    const query = await leadScopeFor(req.user);
    if (req.query.status) query.status = req.query.status;
    if (req.query.assignedTo && req.user.role !== 'employee') query.assignedTo = req.query.assignedTo;
    if (req.query.q) {
      const rx = new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const customers = await Customer.find({ $or: [{ name: rx }, { phone: rx }, { email: rx }, { company: rx }] }).distinct('_id');
      query.customer = { $in: customers };
    }
    send(res, await populateLead(Lead.find(query).sort({ updatedAt: -1 }).limit(250)));
  } catch (error) { next(error); }
});
router.post('/leads', authenticate, async (req, res, next) => {
  try {
    const { name, phone, email, company, assignedTo, status, notes } = req.body;
    if (!name || !phone) return res.status(400).json({ success: false, message: 'Customer name and phone are required' });
    const branch = req.user.role === 'super_admin' ? req.body.branch : req.user.branch;
    if (!branch) return res.status(400).json({ success: false, message: 'Select a branch for this lead' });
    if (assignedTo) {
      const assignee = await User.findOne({ _id: assignedTo, branch, role: 'employee', ...(req.user.role === 'team_leader' ? { team: req.user.team } : {}) });
      if (!assignee) return res.status(400).json({ success: false, message: 'Assigned employee must belong to this branch and team' });
    }
    const customer = await Customer.create({ name, phone, email, company, branch, createdBy: req.user._id });
    const lead = await Lead.create({ customer: customer._id, branch, assignedTo: req.user.role === 'employee' ? req.user._id : assignedTo, status, notes, history: [{ action: 'created', by: req.user._id, at: new Date() }] });
    if (lead.assignedTo) await notify(lead.assignedTo, 'lead_assigned', `A new lead was assigned to you: ${name}`, { leadId: lead._id });
    send(res, await populateLead(Lead.findById(lead._id)), 201);
  } catch (error) { next(error); }
});
router.patch('/leads/:id', authenticate, async (req, res, next) => {
  try {
    const query = { _id: req.params.id, ...await leadScopeFor(req.user) };
    const lead = await Lead.findOne(query);
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found or access denied' });
    if (req.body.assignedTo && req.user.role === 'employee') return res.status(403).json({ success: false, message: 'Only managers can reassign leads' });
    if (req.body.assignedTo) {
      const assignee = await User.findOne({ _id: req.body.assignedTo, branch: lead.branch, role: 'employee', ...(req.user.role === 'team_leader' ? { team: req.user.team } : {}) });
      if (!assignee) return res.status(400).json({ success: false, message: 'Assigned employee must belong to this branch and team' });
    }
    const oldAssignee = String(lead.assignedTo || '');
    for (const key of ['assignedTo', 'status', 'notes']) if (req.body[key] !== undefined) lead[key] = req.body[key];
    lead.history.push({ action: 'updated', by: req.user._id, at: new Date(), status: lead.status });
    await lead.save();
    if (lead.assignedTo && String(lead.assignedTo) !== oldAssignee) await notify(lead.assignedTo, 'lead_assigned', 'A lead has been assigned to you', { leadId: lead._id });
    send(res, await populateLead(Lead.findById(lead._id)));
  } catch (error) { next(error); }
});
router.post('/leads/import', authenticate, allowRoles(...adminRoles), upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) return res.status(400).json({ success: false, message: 'Upload an Excel or CSV file' });
    if (!/\.(csv|xlsx)$/i.test(req.file.originalname)) return res.status(400).json({ success: false, message: 'Only CSV and XLSX files are supported' });
    const workbook = new ExcelJS.Workbook();
    if (/\.csv$/i.test(req.file.originalname)) await workbook.csv.read(Readable.from([req.file.buffer]));
    else await workbook.xlsx.load(req.file.buffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) return res.status(400).json({ success: false, message: 'The uploaded workbook has no worksheets' });
    const headers = sheet.getRow(1).values.slice(1).map((header) => String(header || '').trim().toLowerCase());
    const rows = [];
    for (let rowNumber = 2; rowNumber <= sheet.rowCount; rowNumber++) {
      const row = sheet.getRow(rowNumber);
      const values = Object.fromEntries(headers.map((header, index) => [header, row.getCell(index + 1).text.trim()]));
      if (Object.values(values).some(Boolean)) rows.push(values);
    }
    if (rows.length > 5000) return res.status(400).json({ success: false, message: 'Import is limited to 5,000 rows per file' });
    const branch = req.user.role === 'branch_admin' ? req.user.branch : req.body.branch;
    if (!branch) return res.status(400).json({ success: false, message: 'Select a branch for this import' });
    let imported = 0;
    for (const row of rows) {
      const name = row.name || row.customer;
      const phone = row.phone || row.mobile;
      if (!name || !phone) continue;
      const customer = await Customer.create({ name: String(name), phone: String(phone), email: row.email, company: row.company, branch, createdBy: req.user._id });
      await Lead.create({ customer: customer._id, branch, status: 'New', source: 'Import', history: [{ action: 'imported', by: req.user._id, at: new Date() }] });
      imported++;
    }
    send(res, { imported, skipped: rows.length - imported }, 201);
  } catch (error) { next(error); }
});
router.get('/customers', authenticate, async (req, res, next) => {
  try {
    const query = req.user.role === 'super_admin' ? {} : { branch: req.user.branch };
    if (req.query.q) query.$or = ['name', 'phone', 'email', 'company'].map((field) => ({ [field]: new RegExp(String(req.query.q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }));
    send(res, await Customer.find(query).sort({ createdAt: -1 }).limit(250));
  } catch (error) { next(error); }
});

router.get('/calls', authenticate, async (req, res, next) => {
  try {
    const query = addDateRange(await callScopeFor(req.user), req.query.from, req.query.to);
    if (req.user.role === 'super_admin' && req.query.branch) query.branch = req.query.branch;
    send(res, await Call.find(query).sort({ createdAt: -1 }).limit(300).populate('employee', 'name extension').populate('customer', 'name phone').populate('lead', 'status'));
  } catch (error) { next(error); }
});
router.post('/calls', authenticate, async (req, res, next) => {
  try {
    const { phone, leadId } = req.body;
    if (!req.user.active) return res.status(403).json({ success: false, message: 'Inactive users cannot place calls' });
    let lead, customer;
    if (leadId) {
      const query = { _id: leadId, ...await leadScopeFor(req.user) };
      lead = await Lead.findOne(query).populate('customer');
      if (!lead) return res.status(404).json({ success: false, message: 'Lead not found or access denied' });
      customer = lead.customer;
    }
    const number = phone || customer?.phone;
    if (!number) return res.status(400).json({ success: false, message: 'Enter a phone number or select a lead' });
    if (!req.user.phone) return res.status(400).json({ success: false, message: 'Add your E.164-format phone number to your profile before placing calls' });
    const destination = normalizeE164(number);
    const agentNumber = normalizeE164(req.user.phone);
    const config = await TelephonyConfig.findOne({ singleton: 'central' });
    const branch = lead?.branch || customer?.branch || (req.user.role === 'super_admin' ? req.body.branch : req.user.branch);
    if (!branch || !await Branch.exists({ _id: branch, active: true })) {
      return res.status(400).json({ success: false, message: 'Select an active branch for this call' });
    }
    if (req.user.role !== 'super_admin' && String(branch) !== String(req.user.branch)) {
      return res.status(403).json({ success: false, message: 'Calls are limited to your assigned branch' });
    }
    if (!customer) customer = await Customer.findOne({ branch, phone: destination });
    const call = await Call.create({
      direction: 'outgoing',
      status: 'initiated',
      provider: config?.provider,
      providerStatus: 'requesting',
      from: config?.outgoingNumber,
      to: destination,
      employee: req.user._id,
      branch,
      lead: lead?._id,
      customer: customer?._id,
      startedAt: new Date(),
      initiatedAt: new Date()
    });
    try {
      await startProviderCall({ config, call, employee: { ...req.user.toObject(), phone: agentNumber }, phone: destination });
    } catch (error) {
      call.status = 'failed';
      call.providerStatus = 'request_failed';
      call.endedAt = new Date();
      await call.save();
      throw error;
    }
    emitUser(req.user._id, 'call:update', call);
    send(res, call, 201);
  } catch (error) { next(error); }
});
router.post('/calls/:id/end', authenticate, async (req, res, next) => {
  try {
    const query = req.user.role === 'super_admin'
      ? { _id: req.params.id }
      : req.user.role === 'employee'
        ? { _id: req.params.id, employee: req.user._id }
        : req.user.role === 'team_leader'
          ? { _id: req.params.id, branch: req.user.branch, employee: { $in: await User.find({ team: req.user.team }).distinct('_id') } }
          : { _id: req.params.id, branch: req.user.branch };
    const call = await Call.findOne(query); if (!call) return res.status(404).json({ success: false, message: 'Call not found' });
    if (['completed', 'missed', 'failed', 'rejected'].includes(call.status)) return send(res, call);
    await endProviderCall({ call });
    res.setHeader('Retry-After', '2');
    send(res, { ...call.toObject(), message: 'Hangup requested; final status will arrive from the provider webhook' }, 202);
  } catch (error) { next(error); }
});
router.post('/calls/:id/disposition', authenticate, async (req, res, next) => {
  try {
    const call = await Call.findOne({ _id: req.params.id, ...(req.user.role === 'super_admin' ? {} : { employee: req.user._id }), status: { $in: ['completed', 'missed', 'failed', 'rejected'] } });
    if (!call) return res.status(404).json({ success: false, message: 'Ended call not found' });
    const { outcome, response, remarks, nextFollowUpAt, leadStatus } = req.body;
    if (!outcome) return res.status(400).json({ success: false, message: 'Call outcome is required' });
    const disposition = await CallDisposition.findOneAndUpdate({ call: call._id }, { call: call._id, employee: call.employee, lead: call.lead, outcome, response, remarks, nextFollowUpAt, leadStatus }, { new: true, upsert: true, runValidators: true });
    if (leadStatus && call.lead) await Lead.findByIdAndUpdate(call.lead, { status: leadStatus, $push: { history: { action: 'call_disposition', by: req.user._id, at: new Date(), status: leadStatus } } });
    if (nextFollowUpAt && call.lead) await FollowUp.create({ lead: call.lead, assignedTo: call.employee, branch: call.branch, dueAt: new Date(nextFollowUpAt), note: remarks, createdBy: req.user._id });
    send(res, disposition, 201);
  } catch (error) { next(error); }
});
router.get('/recordings', authenticate, async (req, res, next) => {
  try {
    const query = req.user.role === 'super_admin' ? {} : req.user.role === 'employee'
      ? { employee: req.user._id }
      : req.user.role === 'team_leader'
        ? { branch: req.user.branch, employee: { $in: await User.find({ team: req.user.team }).distinct('_id') } }
        : { branch: req.user.branch };
    const recordings = await CallRecording.find(query)
      .select('call branch employee provider providerRecordingId contentType startedAt durationSeconds status createdAt updatedAt')
      .sort({ createdAt: -1 })
      .populate('employee', 'name')
      .populate('call', 'direction status durationSeconds');
    send(res, recordings);
  } catch (error) { next(error); }
});
router.get('/recordings/:id/url', authenticate, async (req, res, next) => {
  try {
    const query = req.user.role === 'super_admin' ? { _id: req.params.id } : req.user.role === 'employee'
      ? { _id: req.params.id, employee: req.user._id }
      : req.user.role === 'team_leader'
        ? { _id: req.params.id, branch: req.user.branch, employee: { $in: await User.find({ team: req.user.team }).distinct('_id') } }
        : { _id: req.params.id, branch: req.user.branch };
    const recording = await CallRecording.findOne(query).select('+storageKey');
    if (!recording) return res.status(404).json({ success: false, message: 'Recording not found or access denied' });
    if (recording.status === 'failed') return res.status(410).json({ success: false, message: 'Recording upload failed and the audio is unavailable' });
    if (recording.status !== 'ready') return res.status(409).json({ success: false, message: 'Recording is still processing' });
    const download = req.query.download === 'true';
    const url = await createRecordingUrl(recording, { download });
    send(res, { url, expiresInSeconds: 300 });
  } catch (error) { next(error); }
});

router.get('/follow-ups', authenticate, async (req, res, next) => {
  try {
    const query = await followUpScopeFor(req.user);
    if (req.query.status) query.status = req.query.status;
    send(res, await FollowUp.find(query).sort({ dueAt: 1 }).populate({ path: 'lead', populate: { path: 'customer', select: 'name phone' } }).populate('assignedTo', 'name'));
  } catch (error) { next(error); }
});
router.post('/follow-ups', authenticate, async (req, res, next) => {
  try {
    const lead = await Lead.findOne({ _id: req.body.lead, ...await leadScopeFor(req.user) });
    if (!lead) return res.status(404).json({ success: false, message: 'Lead not found or access denied' });
    if (req.body.assignedTo) {
      const assignee = await User.findOne({ _id: req.body.assignedTo, branch: lead.branch, role: 'employee', ...(req.user.role === 'team_leader' ? { team: req.user.team } : {}) });
      if (!assignee) return res.status(400).json({ success: false, message: 'Follow-up assignee must belong to this branch and team' });
    }
    const followUp = await FollowUp.create({ lead: lead._id, assignedTo: req.user.role === 'employee' ? req.user._id : req.body.assignedTo || lead.assignedTo, branch: lead.branch, dueAt: req.body.dueAt, note: req.body.note, createdBy: req.user._id });
    if (followUp.assignedTo) await notify(followUp.assignedTo, 'follow_up', `A follow-up is scheduled for ${new Date(followUp.dueAt).toLocaleString()}`, { followUpId: followUp._id });
    send(res, followUp, 201);
  } catch (error) { next(error); }
});
router.patch('/follow-ups/:id', authenticate, async (req, res, next) => {
  try {
    const query = { _id: req.params.id, ...await followUpScopeFor(req.user) };
    const followUp = await FollowUp.findOneAndUpdate(query, { status: req.body.status, ...(req.body.dueAt ? { dueAt: req.body.dueAt } : {}) }, { new: true, runValidators: true });
    if (!followUp) return res.status(404).json({ success: false, message: 'Follow-up not found or access denied' });
    send(res, followUp);
  } catch (error) { next(error); }
});
router.get('/notifications', authenticate, async (req, res, next) => {
  try { send(res, await Notification.find({ user: req.user._id }).sort({ createdAt: -1 }).limit(100)); } catch (error) { next(error); }
});
router.patch('/notifications/:id/read', authenticate, async (req, res, next) => {
  try { const notification = await Notification.findOneAndUpdate({ _id: req.params.id, user: req.user._id }, { readAt: new Date() }, { new: true }); if (!notification) return res.status(404).json({ success: false, message: 'Notification not found' }); send(res, notification); } catch (error) { next(error); }
});
router.get('/telephony', authenticate, allowRoles('super_admin'), async (_req, res, next) => {
  try {
    const config = await TelephonyConfig.findOne({ singleton: 'central' });
    send(res, { config, readiness: providerReadiness(config?.provider) });
  } catch (error) { next(error); }
});
router.put('/telephony', authenticate, allowRoles('super_admin'), async (req, res, next) => {
  try {
    const { provider, incomingNumber, outgoingNumber } = req.body;
    if (!['exotel', 'plivo'].includes(provider)) return res.status(400).json({ success: false, message: 'Choose Exotel or Plivo' });
    const incoming = normalizeE164(incomingNumber);
    const outgoing = normalizeE164(outgoingNumber);
    if (incoming === outgoing) return res.status(400).json({ success: false, message: 'Incoming and outgoing numbers must be different' });
    const config = await TelephonyConfig.findOneAndUpdate(
      { singleton: 'central' },
      { provider, incomingNumber: incoming, outgoingNumber: outgoing, recordingEnabled: true, updatedBy: req.user._id },
      { upsert: true, new: true, runValidators: true }
    );
    send(res, { config, readiness: providerReadiness(provider) });
  } catch (error) { next(error); }
});
router.get('/reports', authenticate, async (req, res, next) => {
  try {
    const callQuery = addDateRange(await callScopeFor(req.user), req.query.from, req.query.to);
    if (req.user.role === 'super_admin' && req.query.branch) callQuery.branch = req.query.branch;
    const followQuery = addDateRange(await followUpScopeFor(req.user), req.query.from, req.query.to, 'dueAt');
    if (req.user.role === 'super_admin' && req.query.branch) followQuery.branch = req.query.branch;
    const leadsScope = await leadScopeFor(req.user);
    const leadQuery = addDateRange({ _id: { $in: await Lead.find(leadsScope).distinct('_id') } }, req.query.from, req.query.to);
    if (req.user.role === 'super_admin' && req.query.branch) leadQuery.branch = req.query.branch;
    const [callStats, employeePerformance, branchPerformance, followUpStats, totalLeads, convertedLeads] = await Promise.all([
      Call.aggregate([{ $match: callQuery }, { $group: { _id: null, total: { $sum: 1 }, answered: { $sum: { $cond: [{ $in: ['$status', ['answered', 'completed']] }, 1, 0] } }, missed: { $sum: { $cond: [{ $eq: ['$status', 'missed'] }, 1, 0] } }, failed: { $sum: { $cond: [{ $eq: ['$status', 'failed'] }, 1, 0] } }, averageDurationSeconds: { $avg: '$durationSeconds' } } }]),
      Call.aggregate([{ $match: callQuery }, { $group: { _id: '$employee', calls: { $sum: 1 }, answered: { $sum: { $cond: [{ $in: ['$status', ['answered', 'completed']] }, 1, 0] } }, durationSeconds: { $sum: '$durationSeconds' } } }, { $sort: { calls: -1 } }, { $limit: 10 }, { $lookup: { from: 'users', localField: '_id', foreignField: '_id', as: 'employee' } }, { $unwind: { path: '$employee', preserveNullAndEmptyArrays: true } }, { $project: { name: '$employee.name', calls: 1, answered: 1, durationSeconds: 1 } }]),
      req.user.role === 'super_admin' ? Call.aggregate([{ $match: callQuery }, { $group: { _id: '$branch', calls: { $sum: 1 }, answered: { $sum: { $cond: [{ $in: ['$status', ['answered', 'completed']] }, 1, 0] } } } }, { $lookup: { from: 'branches', localField: '_id', foreignField: '_id', as: 'branch' } }, { $unwind: { path: '$branch', preserveNullAndEmptyArrays: true } }, { $project: { name: '$branch.name', calls: 1, answered: 1 } }, { $sort: { calls: -1 } }]) : [],
      FollowUp.aggregate([{ $match: followQuery }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Lead.countDocuments(leadQuery),
      Lead.countDocuments({ ...leadQuery, status: 'Converted' })
    ]);
    const calls = callStats[0] || { total: 0, answered: 0, missed: 0, failed: 0, averageDurationSeconds: 0 };
    send(res, {
      stats: { ...calls, averageDurationSeconds: Math.round(calls.averageDurationSeconds || 0), totalLeads, convertedLeads, conversionRate: totalLeads ? Math.round(convertedLeads / totalLeads * 100) : 0 },
      employeePerformance, branchPerformance,
      followUps: Object.fromEntries(followUpStats.map(({ _id, count }) => [_id, count]))
    });
  } catch (error) { next(error); }
});
router.get('/reports/export', authenticate, allowRoles(...managerRoles), async (req, res, next) => {
  try {
    const query = addDateRange(await callScopeFor(req.user), req.query.from, req.query.to);
    if (req.user.role === 'super_admin' && req.query.branch) query.branch = req.query.branch;
    const rows = await Call.find(query).sort({ createdAt: -1 }).limit(10000).populate('employee', 'name').populate('customer', 'name phone');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Call report');
    sheet.addRow(['Date', 'Direction', 'Status', 'Employee', 'Customer', 'Phone', 'Duration seconds']);
    rows.forEach((call) => sheet.addRow([call.createdAt, call.direction, call.status, call.employee?.name, call.customer?.name, call.customer?.phone, call.durationSeconds]));
    const format = req.query.format === 'xlsx' ? 'xlsx' : 'csv';
    const buffer = format === 'xlsx' ? await workbook.xlsx.writeBuffer() : await workbook.csv.writeBuffer();
    res.setHeader('Content-Type', format === 'xlsx' ? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' : 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="my-connect-calls.${format}"`);
    res.send(buffer);
  } catch (error) { next(error); }
});
router.get('/profile', authenticate, (req, res) => send(res, req.user));
router.patch('/profile', authenticate, async (req, res, next) => {
  try {
    const fields = {};
    if (req.body.name !== undefined) fields.name = req.body.name;
    if (req.body.phone !== undefined) fields.phone = req.body.phone ? normalizeE164(req.body.phone) : '';
    const user = await User.findByIdAndUpdate(req.user._id, fields, { new: true }).select('-password');
    send(res, user);
  } catch (error) { next(error); }
});

export default router;
