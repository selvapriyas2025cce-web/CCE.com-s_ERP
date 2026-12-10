# MY CONNECT API

Base URL: `http://localhost:5000/api`. JSON responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "message": ... }`. Except for health and authentication endpoints, send `Authorization: Bearer <JWT>`.

## Authentication

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | API health |
| POST | `/auth/login` | Public | Authenticate with `{ email, password }` |
| GET | `/auth/me` | Signed-in user | Get current account |
| POST | `/auth/forgot-password` | Public | Privacy-preserving reset acknowledgement (delivery integration pending) |

## Workspace and administration

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/dashboard` | Signed-in user | Branch/role-scoped KPIs and recent calls |
| GET, POST | `/branches` | Super Admin | List and create branches |
| PATCH, DELETE | `/branches/:id` | Super Admin | Update; delete only when branch users and leads are removed |
| GET | `/users` | Super Admin, Branch Admin, Team Leader | List permitted users; optional `?role=employee` |
| POST | `/users` | Super Admin, Branch Admin | Create a user; employee/team-leader extensions are generated |
| PATCH | `/users/:id` | Super Admin, Branch Admin | Update permitted profile/status fields |
| GET, POST | `/teams` | Managers; create is Admin-only | List/create branch teams |
| GET, PATCH | `/profile` | Signed-in user | View/update current user's name and phone |
| GET, PUT | `/telephony` | Super Admin | Read/update central provider and exactly two distinct virtual numbers |
| GET | `/reports?from=YYYY-MM-DD&to=YYYY-MM-DD` | Signed-in user | Date/branch-filtered call, lead, employee, branch and follow-up analytics |

## CRM and calling

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET, POST | `/leads` | Signed-in user | Search/list permitted leads; create customer and lead |
| PATCH | `/leads/:id` | Lead owner or permitted manager | Update status/notes; managers can reassign |
| POST | `/leads/import` | Super Admin, Branch Admin | Import CSV/XLSX multipart field `file` (up to 5 MB / 5,000 rows); super admin supplies `branch` |
| GET | `/customers` | Signed-in user | Search branch-visible customer records |
| GET, POST | `/calls` | Signed-in user | List call history; create a mock call with `{ phone, leadId?, direction? }` |
| POST | `/calls/:id/answer` | Call owner or authorised branch admin | Answer a ringing call |
| POST | `/calls/:id/end` | Call owner | End call; optional `{ status: "missed" }` |
| POST | `/calls/:id/disposition` | Call owner | Save `{ outcome, response?, remarks?, nextFollowUpAt?, leadStatus? }` |
| GET | `/recordings` | Super Admin, Branch Admin | List metadata only; employees receive 403 |

## Follow-ups, notifications, reports

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET, POST | `/follow-ups` | Signed-in user | List permitted reminders; create `{ lead, dueAt, note?, assignedTo? }` |
| PATCH | `/follow-ups/:id` | Owner or permitted manager | Set `status` to `pending` or `completed`; update due date |
| GET | `/notifications` | Signed-in user | List own notifications |
| PATCH | `/notifications/:id/read` | Notification owner | Mark notification read |
| GET | `/reports/export?from=YYYY-MM-DD&to=YYYY-MM-DD` | Super Admin, Branch Admin, Team Leader | Download permitted date-filtered call history as CSV |

## Real-time events

Connect Socket.IO to the API origin with the JWT in the handshake auth object (`{ auth: { token } }`). The server validates the token and joins only the authenticated user's room. It emits `notification` and call lifecycle events to that user's room; REST operations still require a valid JWT.
