import { Call } from '../models/index.js';

export class MockTelephony {
  async start({ direction, employee, branch, phone, lead, customer, callerNumber }) {
    return Call.create({
      direction, employee: employee._id, branch, lead, customer,
      from: direction === 'outgoing' ? (callerNumber || employee.extension) : phone,
      to: direction === 'outgoing' ? phone : employee.extension,
      status: 'ringing', startedAt: new Date()
    });
  }
  async answer(call) {
    call.status = 'answered';
    call.connectedAt = new Date();
    return call.save();
  }
  async end(call, status = 'completed') {
    call.status = status;
    call.endedAt = new Date();
    call.durationSeconds = call.connectedAt ? Math.max(0, Math.round((call.endedAt - call.connectedAt) / 1000)) : 0;
    return call.save();
  }
}

export const telephony = new MockTelephony();
