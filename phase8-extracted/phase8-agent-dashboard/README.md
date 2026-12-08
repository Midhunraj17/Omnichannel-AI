# Phase 8 — Agent Dashboard & Analytics

This package is a complete **agent-facing frontend overlay** for the existing Omnichannel AI repository. It intentionally consumes the Phase 6/7 APIs already present in the repository; it does not recreate ticket lifecycle, SLA, notification, or tenant authorization logic.

## Repository compatibility inspected

Target repository: `Midhunraj17/Omnichannel-AI`  
Inspected default branch: `main`  
Inspected commit: `554fbd74043cd13130f8352d8dc7a9cdfb29e0dc`

Existing endpoints consumed:

- `GET /api/v1/auth/context`
- `GET /api/v1/tickets/dashboard/queue`
- `GET /api/v1/tickets/dashboard/workload`
- `GET /api/v1/tickets/dashboard/overview` (owner/admin)
- `GET /api/v1/tickets`
- `GET /api/v1/tickets/:ticketId`
- `GET /api/v1/tickets/:ticketId/conversation`
- `GET /api/v1/tickets/:ticketId/comments`
- `POST /api/v1/tickets/:ticketId/comments`
- `PATCH /api/v1/tickets/:ticketId/status`
- `GET /api/v1/tickets/notifications`
- `GET /api/v1/tickets/notifications/unread-count`
- `PATCH /api/v1/tickets/notifications/:notificationId/read`
- `PATCH /api/v1/tickets/notifications/read-all`

Authentication uses the existing Supabase Auth bearer token. Tenant context is sent using `X-Organization-Id`. The backend remains authoritative for role checks and tenant isolation.

## Install into the repository

1. Extract this archive.
2. Copy the contents of `phase8-agent-dashboard/` into the repository's existing `agent-frontend/` directory. Allow replacement of the existing empty placeholder files. Do not overwrite `backend/`, `database/`, or the existing `frontend/`.
3. Open a terminal in `agent-frontend`.
4. Run:

```powershell
Copy-Item .env.example .env
notepad .env
npm install
npm test
npm run build
npm run dev
```

5. Fill `.env` with the actual project values:

```env
VITE_API_BASE_URL=http://localhost:5000/api/v1
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
VITE_ORGANIZATION_ID=YOUR_ORGANIZATION_UUID
```

Use the actual backend port from your root/backend `.env`; `5000` is only an example. Use the organization UUID associated with the signed-in user's active membership.

6. Ensure backend CORS allows the dashboard origin. In the existing backend `.env`, set:

```env
FRONTEND_URL=http://localhost:5175
```

The backend currently configures one CORS origin. If the existing customer frontend must remain available on another origin at the same time, extend the existing CORS allowlist deliberately rather than silently replacing its current origin.

7. Start the existing backend and AI service using your established project commands. Start the agent dashboard with `npm run dev` in `agent-frontend`. Open `http://localhost:5175`.

## Included capabilities

- Supabase email/password login and persisted auth session.
- Organization context resolution through the existing backend.
- Role-aware navigation: owner/admin analytics; agent personal workload.
- Dashboard metrics and personal workload capacity.
- Unified ticket queue with status/priority filters, search, pagination.
- Ticket details and linked conversation transcript.
- Ticket lifecycle status updates through existing API.
- Internal comments through existing ticket comment API.
- Customer/conversation context panel.
- Existing SLA breach/due-date indicators where those fields are returned by the backend.
- Notification list, unread count, mark-one-read, and mark-all-read.
- Responsive layout for desktop/tablet/mobile.

## Important API/schema boundaries

The current inspected repository exposes read-only workload/agent summaries and automatic ticket routing, but no manual agent reassignment endpoint. This package therefore does not display a fake manual-assignment control or bypass the backend. Manual assignment requires a separately implemented and tested backend operation with tenant/role authorization and assignment-history integrity.

The existing conversation endpoint returns messages and conversation metadata, but the ticket conversation service does not expose a customer email/name/profile table. The UI displays the customer identifier actually returned by the API and does not invent profile data.

The inspected existing backend CORS configuration accepts one configured origin. Set it to `http://localhost:5175` for this dashboard, or implement a controlled allowlist if multiple frontends must run simultaneously.

## Validation

Run:

```powershell
npm test
npm run build
```

Then verify manually:

1. Sign in with an existing Supabase user who belongs to the configured organization.
2. Confirm `/auth/context` resolves the correct role and organization.
3. Open Overview; owner/admin should see organization metrics, while support agents see their own workload.
4. Open Ticket inbox; verify status and priority filters and pagination.
5. Open a ticket; verify details, linked conversation messages, comments, and status updates.
6. Add an internal note and confirm it appears after refresh.
7. Open Notifications; mark one notification read and mark all read.
8. Sign in as a support agent and confirm organization-wide analytics is not shown and backend authorization remains enforced.

## Rollback

Because this package is an isolated `agent-frontend/` overlay, rollback is simply restoring the previous `agent-frontend/` directory from Git. No SQL migration is required by this frontend package.
