# MY CONNECT

MY CONNECT is a role-aware enterprise tele-calling CRM built with React, Vite, Express, MongoDB, Socket.IO and JWT authentication. This workspace contains separate `frontend` and `backend` applications. Exotel and Plivo integrations place real calls; call recordings are copied to a private AWS S3 bucket. Provider accounts and cloud services must be configured before those features can be used.

## Requirements

- Node.js 20 or later
- MongoDB 6 or later (local service or a private MongoDB Atlas URI)

## Run locally

1. Copy `backend/.env.example` to `backend/.env` and set a private `JWT_SECRET` and your MongoDB connection string. Never commit `.env`.
2. In a terminal, run:

   ```powershell
   cd backend
   npm install
   npm run seed
   npm run dev
   ```

3. In a second terminal:

   ```powershell
   cd frontend
   npm install
   npm run dev
   ```

4. Open <http://localhost:5173>. The API health check is at <http://localhost:5000/api/health>.

Set `VITE_API_URL` in `frontend/.env` if your API runs somewhere other than `http://localhost:5000/api`; set `VITE_SOCKET_URL` if Socket.IO uses a different origin.

## Demo accounts

All seeded users use **`Connect@123`**:

| Role | Email |
|---|---|
| Super Admin | `admin@myconnect.demo` |
| Branch admins | `branch1@myconnect.demo`, `branch2@myconnect.demo`, `branch3@myconnect.demo` |
| Team leaders | `lead1@myconnect.demo`, `lead2@myconnect.demo`, `lead3@myconnect.demo` |
| Employees | `agent11@myconnect.demo` through `agent15@myconnect.demo` (branch 1); `agent21`–`agent25` and `agent31`–`agent35` likewise |

The seed command resets demo collections before inserting sample data; do not run it against a database containing data you need to keep. It creates 3 branches, 3 branch admins, 3 team leaders, 15 employees, 30 customers, 50 leads, 20 sample calls, and 15 follow-ups.

For a new, empty database, open `/register` to create the first Super Admin account. Public registration is disabled after the first account is created; administrators create subsequent accounts from Employee Management. If you seed the database, use one of the demo accounts instead.

## Included workflows

- JWT sign-in, account profile, role-aware navigation and server-enforced access checks.
- Organisation and branch administration, employee/team creation and generated employee extensions.
- Branch-aware customer and lead lists, lead creation and reassignment/status updates, CSV/XLSX imports.
- Provider-backed outbound calling, signed/status-validated provider webhooks, call history, call disposition and follow-up creation. Incoming call routing depends on provider-console configuration.
- Follow-up management, per-user notifications and Socket.IO notification delivery.
- Private S3 recording storage, short-lived playback/download URLs, and role/branch-scoped recording access.
- Super Admin-only central telephony configuration; provider and SMTP secrets stay in backend environment variables.
- One-use, time-limited password reset links delivered by SMTP.
- Workspace dashboards and date-filtered call, employee, branch, lead-conversion, and follow-up reports with a CSV call-history export.

## Security and deployment notes

- Configure the backend environment variables listed in `backend/.env.example`:
  - **Telephony:** add either Exotel (`EXOTEL_API_KEY`, `EXOTEL_API_TOKEN`, `EXOTEL_ACCOUNT_SID`) or Plivo (`PLIVO_AUTH_ID`, `PLIVO_AUTH_TOKEN`) credentials. In Telephony Settings, select the provider and set separate incoming/outgoing E.164 numbers. Calls also require each employee's phone number in E.164 format.
  - **Public webhooks:** set `API_PUBLIC_URL` to the public API origin. Use HTTPS in production. Plivo requests are verified with V3 signatures. Exotel callback URLs are token-protected and require an exact `EXOTEL_WEBHOOK_ALLOWED_IPS` list. Set `TRUST_PROXY_HOPS` to the trusted reverse-proxy count when deployed behind a proxy; do not trust arbitrary forwarded headers.
  - **Inbound routing:** set the Plivo incoming-number webhook to `https://<your-api-host>/api/webhooks/plivo/incoming`. For Exotel, configure inbound routing and status-event delivery in its console; the `/api/webhooks/exotel/incoming?token=<EXOTEL_WEBHOOK_TOKEN>` endpoint records/associates events but does not return Exotel call-control instructions. Dynamic Exotel agent routing requires a provider-side applet/flow and account-specific setup. Set `INBOUND_DEFAULT_USER_ID` only if a specific active agent should receive otherwise-unassigned inbound calls.
  - **Recording storage:** configure `AWS_REGION` and `S3_RECORDINGS_BUCKET` for a private bucket. Grant the backend role only the required S3 object read/write permissions; prefer an AWS IAM role over static access keys. `MAX_RECORDING_BYTES` limits in-memory download size. Plivo recording downloads may require `PLIVO_RECORDING_HTTP_AUTH=true` depending on account settings.
  - **Password resets:** set `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM`, and the correct frontend `CLIENT_URL`. Reset tokens are random, hashed in MongoDB, single-use, and expire after 30 minutes.
- Keep JWT, MongoDB, telephony, SMTP, and AWS credentials in backend environment variables or the platform's secret manager; never expose or commit them.
- Configure `CLIENT_URL` to the exact trusted frontend origin, and use a private database with backups, network restrictions, and least-privilege credentials.
- Provider calls, webhooks, email delivery, and S3 storage cannot be fully exercised without their external accounts and credentials. Before launch, configure the provider dashboards, public DNS/TLS, webhook allowlists, AWS bucket/IAM, SMTP, and recording-consent/legal requirements for the operating region.
- Exotel inbound routing is dependent on its account-side call-flow configuration; this repository only accepts the provider event and associates the call, it does not implement Exotel's applet control-response protocol.

See [API.md](./API.md) for the route reference.
