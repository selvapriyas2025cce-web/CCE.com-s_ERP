import nodemailer from 'nodemailer';

export class MailConfigurationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MailConfigurationError';
    this.statusCode = 503;
  }
}

export function isMailConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS && process.env.SMTP_FROM);
}

export async function sendPasswordResetEmail(to, link) {
  if (!isMailConfigured()) throw new MailConfigurationError('Password reset email is not configured on the backend');
  const port = Number(process.env.SMTP_PORT || 587);
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new MailConfigurationError('SMTP_PORT must be a valid port');
  const transporter = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: process.env.SMTP_SECURE === 'true',
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
  });
  await transporter.sendMail({
    from: process.env.SMTP_FROM,
    to,
    subject: 'Reset your MY CONNECT password',
    text: `Use this link within 30 minutes to reset your MY CONNECT password:\n\n${link}\n\nIf you did not request this, you can ignore this email.`,
    html: `<p>Use the link below within 30 minutes to reset your MY CONNECT password.</p><p><a href="${link}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`
  });
}
