import 'dotenv/config';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { Branch, Call, CallDisposition, CallRecording, Customer, Employee, FollowUp, Lead, Notification, Team, TelephonyConfig, User } from './models/index.js';

await mongoose.connect(process.env.MONGODB_URI);
await Promise.all([Branch.deleteMany({}), Team.deleteMany({}), User.deleteMany({}), Employee.deleteMany({}), Customer.deleteMany({}), Lead.deleteMany({}), Call.deleteMany({}), CallDisposition.deleteMany({}), CallRecording.deleteMany({}), FollowUp.deleteMany({}), Notification.deleteMany({}), TelephonyConfig.deleteMany({})]);
const password = await bcrypt.hash('Connect@123', 12);
const branches = await Branch.insertMany([
  { name: 'Chennai Central', location: 'Chennai', email: 'chennai@myconnect.demo', phone: '+91 44 4000 1000' },
  { name: 'Bengaluru North', location: 'Bengaluru', email: 'bengaluru@myconnect.demo', phone: '+91 80 4000 2000' },
  { name: 'Hyderabad West', location: 'Hyderabad', email: 'hyderabad@myconnect.demo', phone: '+91 40 4000 3000' }
]);
const root = await User.create({ name: 'System Administrator', email: 'admin@myconnect.demo', password, role: 'super_admin' });
for (let b = 0; b < branches.length; b++) {
  const branch = branches[b];
  const admin = await User.create({ name: `${branch.location} Administrator`, email: `branch${b + 1}@myconnect.demo`, password, role: 'branch_admin', branch: branch._id });
  branch.admin = admin._id; await branch.save();
  const team = await Team.create({ name: 'Customer Success', branch: branch._id });
  const leader = await User.create({ name: `${branch.location} Team Lead`, email: `lead${b + 1}@myconnect.demo`, password, role: 'team_leader', branch: branch._id, team: team._id, extension: `20${b + 1}00` });
  team.leader = leader._id; await team.save();
  const employees = await User.insertMany(Array.from({ length: 5 }, (_, i) => ({
    name: `${branch.location} Agent ${i + 1}`, email: `agent${b + 1}${i + 1}@myconnect.demo`,
    password, role: 'employee', branch: branch._id, team: team._id, extension: `2${b + 1}${String(i + 1).padStart(3, '0')}`
  })));
  await Employee.insertMany(employees.map((employee) => ({ user: employee._id, branch: branch._id, team: team._id, extension: employee.extension })));
  const customers = [];
  if (b === 0) {
    for (let i = 0; i < 30; i++) customers.push(await Customer.create({ name: `Customer ${String(i + 1).padStart(2, '0')}`, phone: `+9198765${String(10000 + i)}`, email: `customer${i + 1}@example.test`, company: ['Northstar Labs', 'Blue Peak Co', 'Evergreen Retail'][i % 3], branch: branch._id, createdBy: root._id }));
  }
  for (let i = 0; i < (b === 0 ? 50 : 0); i++) {
    const customer = customers[i % customers.length];
    const lead = await Lead.create({ customer: customer._id, branch: branch._id, assignedTo: employees[i % employees.length]._id, status: ['New', 'Contacted', 'Interested', 'Follow-up', 'Converted'][i % 5], source: 'Seed', history: [{ action: 'created', by: root._id, at: new Date() }] });
    if (i < 15) await FollowUp.create({ lead: lead._id, assignedTo: employees[i % employees.length]._id, branch: branch._id, dueAt: new Date(Date.now() + (i % 7) * 86400000), note: 'Follow up with customer', createdBy: admin._id });
    if (i < 20) await Call.create({ direction: i % 4 === 0 ? 'incoming' : 'outgoing', status: i % 6 === 0 ? 'missed' : 'completed', from: customer.phone, to: employees[i % employees.length].extension, employee: employees[i % employees.length]._id, branch: branch._id, lead: lead._id, customer: customer._id, startedAt: new Date(Date.now() - i * 3600000), connectedAt: new Date(Date.now() - i * 3600000), endedAt: new Date(Date.now() - i * 3600000 + 170000), durationSeconds: i % 6 === 0 ? 0 : 170 });
  }
}
await TelephonyConfig.create({ singleton: 'central', provider: 'mock', incomingNumber: '+18005550101', outgoingNumber: '+18005550102', recordingEnabled: true, updatedBy: root._id });
console.log('Seed complete. All demo users use password: Connect@123');
await mongoose.disconnect();
