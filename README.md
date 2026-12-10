# MY CONNECT

MY CONNECT is a role-aware enterprise tele-calling CRM built with React, Vite, Tailwind CSS, Express, MongoDB, Socket.IO and JWT authentication. This workspace contains separate `frontend` and `backend` applications. The demo provider persists call activity and recording metadata; it does not place real phone calls or capture audio.

## Requirements

- Node.js 20 or later
- MongoDB 6 or later (local service or a private MongoDB Atlas URI)

## Run locally

1. Copy `backend/.env.example` to `backend/.env` and set a private `JWT_SECRET` and your MongoDB connection string.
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

## Included workflows

- JWT sign-in, account profile, role-aware navigation and server-enforced access checks.
- Organisation and branch administration, employee/team creation and generated employee extensions.
- Branch-aware customer and lead lists, lead creation and reassignment/status updates, CSV/XLSX imports.
- Mock outgoing and incoming calls, answer/reject/end state, call history, call disposition and follow-up creation.
- Follow-up management, per-user notifications and Socket.IO notification delivery.
- Administrator-only recording metadata and super-admin-only central telephony configuration. Provider secrets are never returned by the API.
- Workspace dashboards and date-filtered call, employee, branch, lead-conversion, and follow-up reports with a CSV call-history export.

## Security and deployment notes

- Keep `JWT_SECRET`, MongoDB credentials and telephony provider keys in environment variables; never commit `.env` files.
- The frontend must be served over HTTPS in production. Configure `CLIENT_URL` to the exact trusted frontend origin.
- Use a private database with backups, network restrictions and least-privilege credentials.
- Forgot-password currently returns a privacy-preserving acknowledgement; configure an email provider and token workflow before production use.
- Actual recording storage, provider webhooks, inbound carrier routing, production-grade permissions, audit retention and durable job-based notifications require integration before production deployment.

See [API.md](./API.md) for the route reference.
