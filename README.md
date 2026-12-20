# docket. — Clinic Queue Token System

A MERN queue token system for small clinics, built as an internship assessment for **Frigga Cloud**. Patients take a token from a public link without logging in and watch the live serving number, while the doctor signs in to manage queues and control **Next**, **Skip**, and **Done**.

---

## Problem & Core Workflows

Small clinics often rely on handwritten slips or manual callouts, leaving patients uncertain about their turn and forcing staff to track waiting lists by hand. **docket.** replaces paper slips with a live browser-based queue:

### Doctor Workflow (Authenticated)
1. Register or sign in on `/login` or `/register` (JWT cookie / Bearer auth).
2. On the protected owner dashboard (`/`), create a queue with a clinic/desk name and URL slug (`3–40` lowercase letters, numbers, and hyphens).
3. Copy and share the public check-in link (`/q/:slug`).
4. Use **Close for today** / **Open for today** to pause or resume check-ins without deleting the queue.
5. View full patient details (`firstName`, `lastName`, `age`, `phone`, and computed wait time) in the **Now serving**, **Waiting**, and **Skipped** views, and advance the queue using **Next**, **Skip**, and **Done**.
6. Review daily counts (`Total`, `Done`, `Skipped`, `Waiting`, and `Avg serve`) in the **Today** summary strip with a date picker for past dates.

### Patient Workflow (Public, No Login)
1. Open the clinic's public link (`/q/:slug`).
2. If the queue is closed, the page displays `"The queue is closed"` with no check-in form.
3. If the queue is open, submit `firstName`, `lastName`, `age`, and `phone` to receive today's next sequential token number.
4. See **Now serving**, **People ahead of you**, and their own token stub (number and first name only). The token is stored in `sessionStorage` (`queue_token_<slug>`) so refreshing keeps it, and is cleared 1 minute after the ticket becomes `done` or `skipped`.

---

## Features

- **Patient Form with Validation**: Validates `firstName` and `lastName` (required, trimmed, max 50 characters), `age` (integer `0–120`), and `phone` (exact 10-digit string `/^\d{10}$/`), returning `400` on invalid payloads before incrementing any counter.
- **Atomic Unique Ticket Numbers**: Uses a per-queue, per-day `Counter` document incremented atomically with `findOneAndUpdate(..., { $inc: { seq: 1 } }, { upsert: true, new: true })` so concurrent requests never receive duplicate token numbers.
- **Daily Token Reset (`Asia/Kolkata`)**: Every ticket stores `queueDay` formatted as `YYYY-MM-DD` in `Asia/Kolkata`. Numbers restart at `1` each day, and public status and owner active lists show only today's tickets.
- **Reusable Queue (`Open / Close for today`)**: Owners toggle `isOpen` via `PATCH /api/queue/queues/:slug/toggle`. Closed queues return `{ name, isOpen: false }` on public status and `403` on new ticket requests.
- **Owner Isolation**: All owner endpoints (`GET /api/queue/queues`, `GET /api/queue/queues/:slug/stats`, `PATCH /api/queue/queues/:slug/toggle|next|skip|done`, `PATCH /api/queue/queues/:slug/tickets/:number/recall`) filter by `{ owner: req.user.id }`, returning `404` if another user attempts to access them.
- **Privacy-Safe Public Status**: `GET /api/queue/queue/:slug` returns only `{ name, serving, waiting }` (or `{ name, isOpen: false }` when closed, and `{ ahead, ticketStatus }` when `?number=` is queried). It never returns `owner` or any patient details (`firstName`, `lastName`, `age`, `phone`).
- **Daily Stats**: `GET /api/queue/queues/:slug/stats?date=YYYY-MM-DD` defaults to today in `Asia/Kolkata` and returns `total`, `done`, `skipped`, `waiting`, `serving`, and `averageServingSeconds` (calculated from `servedAt - servingStartedAt` on completed tickets).
- **5-Second Polling**: Both `QueuesPage` and `PublicQueuePage` poll the API every 5 seconds to keep numbers and lists up to date.

---

## Technologies

- **MongoDB** (with Mongoose ODM)
- **Express.js**
- **React.js** (Vite, React Router, Lucide Icons)
- **Node.js**

---

## Architecture

### Folder Structure

```text
frigga-mern-app/
├── client/                         # React + Vite frontend
│   ├── index.html                  # Loads Google Fonts (Fraunces & Plus Jakarta Sans)
│   ├── src/
│   │   ├── api/client.js           # Fetch wrapper & auth/profile/queue API calls
│   │   ├── components/             # Navbar, ProtectedRoute
│   │   ├── context/AuthContext.jsx # Session auth provider
│   │   ├── pages/                  # LoginPage, RegisterPage, ProfilePage, QueuesPage, PublicQueuePage
│   │   ├── styles/index.css        # Warm paper clinic UI styles
│   │   ├── utils/date.js           # Local date formatting helpers
│   │   ├── App.jsx                 # Routes (/login, /register, /, /profile, /q/:slug)
│   │   └── main.jsx
│   └── package.json
├── server/                         # Express + MongoDB backend
│   ├── src/
│   │   ├── config/db.js            # Mongoose connection helper
│   │   ├── controllers/            # authController, profileController, queueController, taskController
│   │   ├── middleware/             # requireAuth (JWT), errorHandler
│   │   ├── models/                 # User, Queue, Ticket, Counter, Task
│   │   ├── routes/                 # authRoutes, profileRoutes, queueRoutes, taskRoutes
│   │   ├── app.js                  # Express app & route mounting (/api/auth, /api/profile, /api/queue, /api/tasks)
│   │   └── server.js               # Server entry point
│   ├── tests/                      # auth.test.js, profile.test.js, queue.test.js, tasks.test.js
│   └── package.json
└── README.md
```

### Data Model

- **User** (`server/src/models/User.js`): `name`, `email` (unique, lowercase), `password` (hashed via `bcryptjs` pre-save hook, `select: false`).
- **Queue** (`server/src/models/Queue.js`): `owner` (ref `User`, indexed), `name`, `slug` (unique, `3–40` chars matching `/^[a-z0-9-]{3,40}$/`), `isOpen` (boolean, default `true`).
- **Ticket** (`server/src/models/Ticket.js`): `queue` (ref `Queue`), `queueDay` (`YYYY-MM-DD`), `number`, `firstName`, `lastName`, `age`, `phone`, `status` (`waiting` | `serving` | `done` | `skipped`), `servingStartedAt`, `servedAt`, `createdAt`. Compound unique index on `{ queue: 1, queueDay: 1, number: 1 }` and index on `{ queue: 1, queueDay: 1, status: 1 }`.
- **Counter** (`server/src/models/Counter.js`): `queue` (ref `Queue`), `day` (`YYYY-MM-DD`), `seq` (default `0`). Compound unique index on `{ queue: 1, day: 1 }`.

### Atomic Ticket Numbering

In `postTicket` (`server/src/controllers/queueController.js`):

1. Validates `firstName`, `lastName`, `age`, and `phone` (`400` if invalid).
2. Looks up the queue by `slug`: returns `404` if not found and `403` if `isOpen` is `false`.
3. Computes `today` in `Asia/Kolkata` (`YYYY-MM-DD`).
4. Calls `Counter.findOneAndUpdate({ queue: queue._id, day: today }, { $inc: { seq: 1 } }, { upsert: true, new: true })` (retrying once on an initial upsert `11000` race) to get an atomic sequential `seq`.
5. Creates the `Ticket` document with `queueDay: today` and `number: seq`.

---

## Setup & Run Instructions

### Prerequisites

- Node.js (v20+) and npm
- Running MongoDB instance

### Environment Variables

Create `server/.env` and `client/.env` from their `.env.example` templates and set these variables:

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

1. Start the backend server:
   ```bash
   cd server
   npm install
   npm run dev
   ```

2. Start the frontend dev server in a second terminal:
   ```bash
   cd client
   npm install
   npm run dev
   ```

3. Build the frontend for production:
   ```bash
   cd client
   npm run build
   ```

---

## Tests

Run the automated backend test suite (uses Node's built-in `node --test`, `supertest`, and `mongodb-memory-server`):

```bash
cd server
npm test
```

**What the tests cover (30 tests across 4 files):**
- `tests/auth.test.js`: `/api/health`, user registration, bcrypt password hashing, field whitelisting, duplicate email rejection, login, JWT Bearer/cookie auth, and logout.
- `tests/profile.test.js`: Profile auth protection, user-scoped read/update whitelisting, duplicate email validation, and password change verification.
- `tests/queue.test.js`:
  - 20 parallel ticket creations receiving unique numbers `1..20`.
  - Patient payload validation (`400` on invalid fields, `0` and `120` age boundaries).
  - Public status returning only `name`, `serving`, and `waiting` with no owner ID or patient data.
  - Reusable queue toggling (`PATCH /api/queue/queues/:slug/toggle`), `{ name, isOpen: false }` when closed, `403` on `postTicket` when closed, and reopening.
  - Slug format validation (`400`) and duplicate-slug `409` message (`"A queue with that slug already exists"`).
  - Owner isolation (`404` when User B calls `next`, `skip`, `done`, `toggle`, `stats`, or `recall` on User A's queue, and empty `GET /api/queue/queues` list for User B).
  - Daily token reset to `1` in `Asia/Kolkata` and exclusion of yesterday's tickets from today's public status and owner lists.
  - Daily stats (`Asia/Kolkata` date filtering and average serving time) and skipped ticket recall.
- `tests/tasks.test.js`: Legacy task API auth, CRUD, filtering, and user isolation.

---

## Screenshots

![Login page for clinic owners to sign in](docs/screenshots/login.png)
*Clinic owner login page.*

![Owner dashboard showing Today stats strip, Now Serving panel, and patient table](docs/screenshots/owner.png)
*Owner dashboard with Today's summary strip, Now serving controls, and waiting table.*

![Customer mobile view styled as a printed clinic ticket stub](docs/screenshots/customer.png)
*Mobile customer view showing the live board number, people ahead, and printed ticket stub.*

![Customer page when a patient's visit is marked done](docs/screenshots/done.png)
*Customer ticket stub after the visit is marked complete.*

![Customer public page when the clinic queue is closed for today](docs/screenshots/closed.png)
*Public queue view when the doctor closes the queue for today.*

---

## AI Development Experience

I used the Code0 (CodeZero) VS Code extension for three activities. The full log is in [docs/code0-log.md](docs/code0-log.md).

1. **Understanding the codebase:** I asked CodeZero to explain the structure and the auth flow. I opened the files it named and confirmed the explanation. It got the test folder path wrong and misread "queue with tokens" as a job queue, so I corrected the design myself.
2. **Planning the queue system:** CodeZero produced a plan. I found three mistakes (wrong owner filter, an off-by-one ticket number, ticket numbers in routes that don't need them) and had it revise the plan before approving.
3. **Backend implementation:** CodeZero wrote the models, controller and routes. I verified the atomic ticket numbering and the owner filters in the code and ran the tests (25/25 passing).

CodeZero's free daily request limit ended during the build, so I finished the remaining work with another coding assistant and reviewed it myself.

---

## Known Limitations & Future Work

- **Plain-text phone numbers**: Patient phone numbers are currently stored in plain text in MongoDB; encrypting PII at rest and masking phone numbers in logs would improve security.
- **Polling instead of WebSockets**: Both views poll every 5 seconds; replacing polling with WebSockets or Server-Sent Events (SSE) would provide instant updates with lower traffic.
- **No recall button for skipped tickets**: While a backend recall endpoint exists in the queue API, full recall and re-prioritization UX workflows are planned for further refinement.
- **No SMS notifications**: Patients must keep the link open to track their turn; adding SMS or WhatsApp alerts when their number approaches would help patients waiting outside.
- **No public deployment yet**: The app currently runs locally in development/build setups and has not yet been deployed to a public cloud host.
- **Midnight IST reset**: Token numbers reset strictly at `00:00` `Asia/Kolkata`, so late-night or overnight clinics operating across midnight are not supported.
