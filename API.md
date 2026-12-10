# MY CONNECT API

Base URL: `http://localhost:5000/api`. JSON responses use `{ "success": true, "data": ... }`; errors use `{ "success": false, "message": ... }`. Except for health and authentication endpoints, send `Authorization: Bearer <JWT>`.

## Authentication

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | API health |
| POST | `/auth/register` | Public, first account only | Create the initial Super Admin; registration closes once any user exists |
| POST | `/auth/login` | Public | Authenticate with `{ email, password }` |
| GET | `/auth/me` | Signed-in user | Get current account |
| POST | `/auth/forgot-password` | Public | Request a one-time email reset link; tokens expire after 30 minutes |
| POST | `/auth/reset-password` | Public | Change password with `{ token, password }` (12+ characters, up to 72 UTF-8 bytes); consumes the token |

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
| GET, PUT | `/telephony` | Super Admin | Read/update provider and virtual numbers; response includes backend configuration readiness |
| GET | `/reports?from=YYYY-MM-DD&to=YYYY-MM-DD` | Signed-in user | Date/branch-filtered call, lead, employee, branch and follow-up analytics |

## CRM and calling

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET, POST | `/leads` | Signed-in user | Search/list permitted leads; create customer and lead |
| PATCH | `/leads/:id` | Lead owner or permitted manager | Update status/notes; managers can reassign |
| POST | `/leads/import` | Super Admin, Branch Admin | Import CSV/XLSX multipart field `file` (up to 5 MB / 5,000 rows); super admin supplies `branch` |
| GET | `/customers` | Signed-in user | Search branch-visible customer records |
| GET, POST | `/calls` | Signed-in user | List call history; place a real outgoing provider call using `{ phone, leadId?, branch? }`; Super Admin must provide branch for a manual call |
| POST | `/calls/:id/end` | Call owner or authorised branch manager | Request provider hangup; final status is set by the webhook |
| POST | `/calls/:id/disposition` | Call owner | Save `{ outcome, response?, remarks?, nextFollowUpAt?, leadStatus? }` |
| GET | `/recordings` | Signed-in user | List authorized recordings (own calls for employees, team calls for Team Leaders, branch calls for Branch Admins, all calls for Super Admin) |
| GET | `/recordings/:id/url` | Authorized recording user | Get a five-minute signed S3 URL; add `?download=true` for a download disposition |

Incoming and provider status callbacks are mounted at `/webhooks/exotel/{incoming,status}` and `/webhooks/plivo/{incoming,answer,status,recording}`. Configure provider callback URLs with the public HTTPS API origin. Exotel callbacks require `EXOTEL_WEBHOOK_TOKEN` and an exact source IP allowlist; Plivo callbacks require V3 signature validation. Plivo inbound routing is handled by its incoming webhook. Exotel's incoming endpoint records/associates events but does not return call-control instructions; Exotel inbound routing requires an account-side applet/flow and manual setup.

## Follow-ups, notifications, reports

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET, POST | `/follow-ups` | Signed-in user | List permitted reminders; create `{ lead, dueAt, note?, assignedTo? }` |
| PATCH | `/follow-ups/:id` | Owner or permitted manager | Set `status` to `pending` or `completed`; update due date |
| GET | `/notifications` | Signed-in user | List own notifications |
| PATCH | `/notifications/:id/read` | Notification owner | Mark notification read |
| GET | `/reports/export?from=YYYY-MM-DD&to=YYYY-MM-DD` | Super Admin, Branch Admin, Team Leader | Download permitted date-filtered call history as CSV |

## Real-time events

Connect Socket.IO to the API origin with the JWT in the handshake auth object (`{ auth: { token } }`). The server validates the token and joins only the authenticated user's room. It emits `notification` and provider-backed call lifecycle events to that user's room; REST operations still require a valid JWT.

## Backend configuration

See `backend/.env.example` for environment variable names. API keys, auth tokens, SMTP credentials, and AWS credentials must never be sent by the frontend. Set provider credentials, `API_PUBLIC_URL`, an AWS region/private bucket, and SMTP settings on the backend before enabling the related feature. AWS SDK's default credential chain is used; prefer a least-privilege instance/task role in production.
