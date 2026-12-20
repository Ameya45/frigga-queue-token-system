# docket. — Clinic Queue Token System

A MERN queue token system for small clinics (built as an internship assessment for **Frigga Cloud**). Patients take a token from a public link without logging in and watch the live serving number, while the doctor signs in to manage queues and step through **Next**, **Skip**, and **Done**.

---

## Problem & Core Workflows

Small clinics often rely on paper slips or manual callouts, leaving waiting patients unsure how long their turn will take. **docket.** replaces manual token slips with a lightweight live queue:

- **Doctor / Clinic Owner Workflow (Authenticated)**
  1. Register or sign in to the protected owner dashboard (`/`).
  2. Create a reusable queue with a display name and URL slug (3–40 lowercase alphanumeric characters and hyphens), then copy/share the public `/q/:slug` link.
  3. Toggle the queue **Open for today** / **Close for today** as clinic hours begin or end.
  4. View full patient details (`firstName`, `lastName`, `age`, `phone`) in the **Now Serving**, **Waiting List**, and **Skipped** lists, and control flow with **Next**, **Skip**, **Done**, and **Recall**.
  5. Inspect the **Today** summary card (with a date picker) for daily ticket counts and average serving time.

- **Patient Workflow (Public, No Login)**
  1. Open the clinic's public link (`/q/:slug`).
  2. If the queue is closed, see `"The queue is closed"` with no form.
  3. If open, submit `firstName`, `lastName`, `age`, and `phone` to receive a daily sequential token number (`#1`, `#2`, ...).
  4. View **Now serving**, **People ahead of you**, and their own token number + first name (persisted in `sessionStorage` across refreshes, and cleared 1 minute after completion or skip).

---

## Features

- **Patient Form with Validation**: Requires `firstName` and `lastName` (trimmed, max 50 chars), `age` (integer `0–120`), and `phone` (exactly 10 digits). Invalid payloads return HTTP `400`.
- **Atomic Unique Ticket Numbers**: Concurrent ticket requests use MongoDB's atomic `$inc` on a per-day counter so parallel requests never receive duplicate token numbers.
- **Daily Token Reset (`Asia/Kolkata`)**: Token numbers restart from `1` each calendar day in `Asia/Kolkata` (`YYYY-MM-DD`), and public/owner live lists show only today's tickets.
- **Reusable Queue (`Open / Close for today`)**: Owners can reversibly toggle a queue open or closed. Closed queues return `{ name, isOpen: false }` on public status and `403` on new ticket requests.
- **Strict Owner Isolation**: All owner routes (`GET /api/queue/queues`, `GET /api/queue/queues/:slug/stats`, `PATCH /api/queue/queues/:slug/toggle|next|skip|done`, `PATCH /api/queue/queues/:slug/tickets/:number/recall`) filter strictly by `{ owner: req.user.id }`, returning `404` for any other user's queue.
- **Privacy-Safe Public Status**: `GET /api/queue/queue/:slug` returns only the queue name, currently serving number, and waiting count (never owner IDs or patient details).
- **Daily Stats**: `GET /api/queue/queues/:slug/stats?date=YYYY-MM-DD` computes daily `total`, `done`, `skipped`, `waiting`, and `averageServingSeconds` using `Asia/Kolkata` dates.
- **5-Second Polling**: Both the owner dashboard and public patient page poll every 5 seconds for live updates.

---

## Technologies

- **MongoDB** (with Mongoose ODM)
- **Express.js**
- **React.js** (Vite, React Router, Lucide Icons)
- **Node.js** (with built-in `node --test`, Supertest, and `mongodb-memory-server` for automated tests)

---

## Architecture

### Folder Structure

```text
frigga-mern-app/
├── client/                         # React + Vite frontend
│   ├── src/
│   │   ├── api/client.js           # Fetch wrapper & auth/profile/queue API helpers
│   │   ├── components/             # Navbar, ProtectedRoute
│   │   ├── context/AuthContext.jsx # Session auth provider
│   │   ├── pages/                  # LoginPage, RegisterPage, ProfilePage, QueuesPage, PublicQueuePage
│   │   ├── styles/index.css        # Application styles
│   │   ├── utils/date.js           # Date formatting helpers
│   │   ├── App.jsx                 # App routes (/login, /register, /, /profile, /q/:slug)
│   │   └── main.jsx
│   └── package.json
├── server/                         # Express + MongoDB backend
│   ├── src/
│   │   ├── config/db.js            # Mongoose connection setup
│   │   ├── controllers/            # authController, profileController, queueController
│   │   ├── middleware/             # requireAuth (JWT), errorHandler
│   │   ├── models/                 # User, Queue, Ticket, Counter
│   │   ├── routes/                 # authRoutes, profileRoutes, queueRoutes
│   │   ├── app.js                  # Express app & route mounting
│   │   └── server.js               # Entry point
│   ├── tests/                      # auth.test.js, profile.test.js, queue.test.js, tasks.test.js
│   └── package.json
└── README.md
```

### Data Model

- **User**: `name`, `email` (unique), `password` (bcrypt-hashed).
- **Queue**: `owner` (ref `User`), `name`, `slug` (unique, 3–40 lowercase alphanumeric/hyphen chars), `isOpen` (boolean, default `true`).
- **Ticket**: `queue` (ref `Queue`), `queueDay` (`YYYY-MM-DD` in `Asia/Kolkata`), `number`, `firstName`, `lastName`, `age`, `phone`, `status` (`waiting` | `serving` | `done` | `skipped`), `servingStartedAt`, `servedAt`, `createdAt`. Compound unique index on `{ queue: 1, queueDay: 1, number: 1 }`.
- **Counter**: `queue` (ref `Queue`), `day` (`YYYY-MM-DD`), `seq` (number). Compound unique index on `{ queue: 1, day: 1 }`.

### Atomic Ticket Numbering

When a patient submits the public ticket form (`POST /api/queue/queue/:slug/ticket`):

1. Patient fields (`firstName`, `lastName`, `age`, `phone`) are validated first so invalid payloads return `400` without consuming a number.
2. The queue is checked for existence (`404` if missing) and open status (`403` if closed).
3. Today's date string (`YYYY-MM-DD`) is computed in `Asia/Kolkata`.
4. The per-day counter is incremented atomically with:
   ```js
   Counter.findOneAndUpdate(
     { queue: queue._id, day: today },
     { $inc: { seq: 1 } },
     { upsert: true, new: true }
   )
   ```
5. The returned `seq` is stored as `Ticket.number` along with `queueDay: today`, guaranteeing unique sequential numbers per queue per day even under concurrent requests.

---

## Setup & Run Instructions

### Prerequisites

- Node.js (v20+) and npm
- MongoDB instance

### Environment Variables

Create `server/.env` and `client/.env` from their `.env.example` files and configure the following variables:

- **Server (`server/.env`)**:
  - `PORT`
  - `MONGO_URI`
  - `JWT_SECRET`
  - `JWT_EXPIRES_IN`
  - `CLIENT_ORIGIN`
  - `COOKIE_SECURE`
- **Client (`client/.env`)**:
  - `VITE_API_URL`

### Running Locally

1. **Start the backend**:
   ```bash
   cd server
   npm install
   npm run dev
   ```

2. **Start the frontend** (in a separate terminal):
   ```bash
   cd client
   npm install
   npm run dev
   ```

3. **Build frontend for production**:
   ```bash
   cd client
   npm run build
   ```

---

## Tests

The backend test suite uses Node's built-in test runner (`node --test`), `supertest`, and `mongodb-memory-server` (no external database required):

```bash
cd server
npm test
```

**Test coverage across the 4 suites (30 tests total):**
- `tests/auth.test.js`: Health check, registration, bcrypt password hashing, whitelisting, login, JWT/cookie verification, and logout.
- `tests/profile.test.js`: Auth guard, profile read/update whitelisting, duplicate email checks, and password change verification.
- `tests/queue.test.js`:
  - 20-request parallel atomic ticket issuance with unique sequential numbers.
  - Patient payload validation (`400` on invalid inputs, boundary ages `0` and `120`).
  - Public status privacy (returns only `name`, `serving`, `waiting` — never `owner` or patient data).
  - Reusable queue toggling (`PATCH /queues/:slug/toggle`), closed queue status `{ name, isOpen: false }`, and `403` on ticket creation while closed.
  - Slug format validation (`400`) and duplicate-slug `409` message (`"A queue with that slug already exists"`).
  - Owner isolation (`404` when User B attempts `next`, `skip`, `done`, `toggle`, `stats`, or `recall` on User A's queue, and empty `GET /queues` list for User B).
  - Daily reset of token numbers to `1` per `Asia/Kolkata` date and exclusion of yesterday's tickets from today's public and owner lists.
  - Daily stats (`Asia/Kolkata` date filtering and average serving duration) and owner-only recall of skipped tickets.
- `tests/tasks.test.js`: Legacy task endpoint auth and user isolation checks.

---

## Screenshots

### Login
![Login Page](docs/screenshots/login.png)

### Owner Dashboard
![Owner Queue Dashboard](docs/screenshots/owner.png)

### Customer Queue View
![Customer Public Queue Page](docs/screenshots/customer.png)

### Closed Queue View
![Closed Queue Page](docs/screenshots/closed.png)

---

## AI Development Experience

TODO

---

## Known Limitations & Future Work

- **Plain-text patient phone numbers**: Patient phone numbers are currently stored in plain text in MongoDB; encrypting PII at rest and masking numbers in UI logs would improve privacy.
- **Polling instead of WebSockets**: Both owner and customer views poll every 5 seconds; switching to WebSockets or Server-Sent Events (SSE) would provide instant updates with less network overhead.
- **No recall button yet**: Re-queuing or recalling a skipped patient back into active flow is limited; expanding full recall/re-prioritization workflows in the UI is planned for future iterations.
- **No SMS notifications**: Patients must keep the browser tab open to monitor their turn; integrating SMS/WhatsApp alerts when their turn approaches would improve the patient experience.
- **Midnight IST token reset**: Tokens reset strictly at `00:00` `Asia/Kolkata`, which does not support overnight or late-night clinics whose shifts span across midnight.
