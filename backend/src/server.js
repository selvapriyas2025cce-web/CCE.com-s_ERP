import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import { CallRecording, TelephonyConfig, User } from './models/index.js';
import api from './routes/api.js';
import webhooks from './routes/webhooks.js';
import { startRecordingWorker } from './services/recordingWorker.js';

if (!process.env.MONGODB_URI || !process.env.JWT_SECRET) throw new Error('MONGODB_URI and JWT_SECRET are required');
const app = express();
const server = http.createServer(app);
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));
global.io = new Server(server, { cors: { origin: process.env.CLIENT_URL || 'http://localhost:5173', credentials: true } });
global.io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    const payload = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(payload.sub).select('_id active');
    if (!user?.active) return next(new Error('Authentication required'));
    socket.data.userId = String(user._id);
    next();
  } catch {
    next(new Error('Authentication required'));
  }
});
global.io.on('connection', (socket) => {
  socket.join(socket.data.userId);
});
app.use(helmet());
app.use(cors({ origin: process.env.CLIENT_URL || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 500 }));
app.get('/api/health', (_req, res) => res.json({
  success: mongoose.connection.readyState === 1,
  data: { status: mongoose.connection.readyState === 1 ? 'ok' : 'database-unavailable' }
}));
app.use('/api/webhooks', webhooks);
app.use('/api', api);
app.use((req, res) => res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.path}` }));
app.use((error, _req, res, _next) => {
  console.error(error);
  if (error.code === 11000) return res.status(409).json({ success: false, message: 'A record with that unique value already exists' });
  if (error.name === 'ValidationError' || error.name === 'CastError' || error instanceof SyntaxError) return res.status(400).json({ success: false, message: error.message });
  res.status(error.statusCode || 500).json({ success: false, message: error.statusCode ? error.message : 'Internal server error' });
});

const port = Number(process.env.PORT || 5000);
await mongoose.connect(process.env.MONGODB_URI);
await TelephonyConfig.collection.updateMany({}, { $unset: { apiKey: '', apiSecret: '' } });
await CallRecording.updateMany(
  { status: { $exists: false } },
  { $set: { status: 'failed', lastError: 'Legacy mock recording has no audio file' } }
);
startRecordingWorker();
server.listen(port, () => console.log(`MY CONNECT API listening on ${port}`));
