# docket — Multi-User Personal To-Do Web App

A full-stack, multi-user personal task manager where each user registers their own account and manages a strictly private list of tasks.

## Overview & Key Features

- **User Authentication**: Register, login, logout, and protected routes backed by `bcryptjs` password hashing and JSON Web Tokens (JWT).
- **Private Task Management**: Create, view, edit, delete (with confirmation), complete, and reopen personal tasks.
- **Task Fields**: Title, description, priority (`low`, `medium`, `high`), and due date/time displayed in the browser's local timezone.
- **Views & Filtering**: Switch between `All`, `Pending`, `Completed`, `Overdue`, and `Upcoming` views, search by title/description, and filter by priority.
- **Progress Summary**: Live completion percentage bar with Total, Pending, Completed, and Overdue counts.
- **Profile & Security**: View and update account name/email, and change password (requires verifying the current password before hashing the new one).
- **Responsive UI**: Clean, mobile-friendly interface with priority strips, due-today highlights, keyboard shortcut (`N` for new task), plus loading, empty, and error states.
- **Strict Privacy**: No admin roles, task sharing, or task assignment—every task belongs to a single user.

## Technologies

- **Frontend (`/client`)**: React.js (Vite), React Router, Lucide Icons, CSS custom properties
- **Backend (`/server`)**: Node.js, Express.js, bcryptjs, jsonwebtoken, cookie-parser, cors, dotenv
- **Database**: MongoDB with Mongoose ODM
- **Testing**: Node.js built-in test runner (`node --test`), Supertest, `mongodb-memory-server`, and a PowerShell API isolation script (`test-isolation.ps1`)

## App Structure

```text
getfly-todo-app/
├── client/                     # React (Vite) frontend
│   ├── src/
│   │   ├── api/client.js       # Fetch wrapper & endpoint helpers
│   │   ├── components/         # Navbar, ProtectedRoute, ProgressSummary, Modals
│   │   ├── context/            # AuthContext
│   │   ├── pages/              # LoginPage, RegisterPage, TasksPage, ProfilePage
│   │   ├── styles/index.css    # Responsive styles
│   │   ├── utils/date.js       # Local timezone date formatting & helpers
│   │   ├── App.jsx
│   │   └── main.jsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js          # Dev proxy (/api -> backend)
├── server/                     # Node.js + Express backend
│   ├── src/
│   │   ├── config/db.js        # Mongoose database connection
│   │   ├── controllers/        # authController, taskController, profileController
│   │   ├── middleware/         # requireAuth (JWT), centralized errorHandler
│   │   ├── models/             # User & Task Mongoose schemas
│   │   ├── routes/             # /api/auth, /api/tasks, /api/profile
│   │   ├── app.js              # Express app setup
│   │   └── server.js           # Entry point
│   ├── tests/                  # auth.test.js, tasks.test.js, profile.test.js
│   ├── .env.example
│   └── package.json
├── .gitignore
├── README.md
└── test-isolation.ps1          # End-to-end user A vs. user B isolation check
```

## Environment Variables

Copy the example templates to `.env` before running locally (`.env` files are git-ignored):

### Backend (`server/.env`, see `server/.env.example`)

| Variable | Purpose |
| --- | --- |
| `PORT` | Port the Express API listens on (for example `5000`) |
| `MONGO_URI` | MongoDB connection URI for your local instance or Atlas cluster |
| `JWT_SECRET` | Long random secret string used to sign and verify JWTs |
| `JWT_EXPIRES_IN` | Token lifetime (for example `7d`) |
| `CLIENT_ORIGIN` | Allowed frontend origin for CORS with credentials |
| `COOKIE_SECURE` | Set to `false` for local HTTP development and `true` in HTTPS production |

### Frontend (`client/.env`, optional — see `client/.env.example`)

| Variable | Purpose |
| --- | --- |
| `VITE_API_URL` | Base API path used by the frontend (`/api` works with the Vite dev proxy) |

## Installation & Setup

### Prerequisites

- Node.js (v20+ recommended) and npm
- A running MongoDB database (local MongoDB or MongoDB Atlas)

### 1. Configure & Run the Backend (`/server`)

```powershell
cd server
npm install
Copy-Item .env.example .env
# Edit server/.env and set your MONGO_URI and JWT_SECRET
npm run dev
```

The API server runs on `http://localhost:5000` (health check: `GET /api/health`).

### 2. Configure & Run the Frontend (`/client`)

Open a second terminal:

```powershell
cd client
npm install
Copy-Item .env.example .env
npm run dev
```

Open `http://localhost:5173` in your browser. Vite proxies `/api` requests to the backend server.

## How Accounts & Private Tasks Work

1. **Password Security**: On registration (`POST /api/auth/register`), passwords are never stored in plain text—a Mongoose `pre('save')` hook hashes them with `bcryptjs`. Changing a password (`PATCH /api/profile/password`) requires verifying the user's current password via `bcrypt.compare` before hashing and saving the new password.
2. **JWT Authentication**: On login or registration, the backend signs a JWT containing `userId` and sets it as an `httpOnly` cookie (`token`) while also supporting `Authorization: Bearer <token>` headers. Logging out (`POST /api/auth/logout`) clears the cookie.
3. **Strict User-Scoped Queries**: The `requireAuth` middleware verifies the JWT and sets `req.user.id` from the token payload. **Every task and profile query in the backend filters strictly by `req.user.id`**, never by a user ID from `req.body` or query parameters:
   - `GET /api/tasks` queries `{ user: req.user.id, ... }`
   - `GET /api/tasks/:id`, `PATCH /api/tasks/:id`, `PATCH /api/tasks/:id/complete`, `PATCH /api/tasks/:id/reopen`, and `DELETE /api/tasks/:id` all query `{ _id: req.params.id, user: req.user.id }`
   - Accessing another user's task returns `404 Task not found`, leaving the task untouched.
4. **Field Whitelisting**: Create and update controllers extract only explicitly allowed fields (`title`, `description`, `priority`, `dueDate` for tasks; `name`, `email` for profile), ignoring any extra or spoofed fields such as `user`, `userId`, or `role`.

## Running Tests

### Backend Automated Test Suite

The backend test suite uses `node --test`, `supertest`, and an in-memory MongoDB server (`mongodb-memory-server`), so no external MongoDB instance is required:

```powershell
cd server
npm test
```

This runs:
- `tests/auth.test.js`: Health check, registration, bcrypt hashing, whitelisting, login, JWT/cookie verification, and logout.
- `tests/tasks.test.js`: Auth guard, task CRUD, complete/reopen, whitelisting, view/priority/search filters, and proof that User B cannot view, edit, complete, reopen, or delete User A's tasks.
- `tests/profile.test.js`: Profile view/update, whitelisting, duplicate email checks, and password change verification.

### Live API Isolation Script (`test-isolation.ps1`)

With the backend server running (`cd server; npm run dev`), run from the project root:

```powershell
.\test-isolation.ps1
```

This registers two fresh users (Alice and Bob), creates a task as Alice, attempts to view, edit, complete, and delete it using Bob's token (expecting `404` on each), and verifies Alice's task remains unchanged.

### Frontend Production Build Check

```powershell
cd client
npm run build
```

## Screenshots

> Add screenshots of the running application in `docs/screenshots/` and update the links below.

### Login
![Login Page](docs/screenshots/login.png)

### Dashboard
![Tasks Dashboard](docs/screenshots/dashboard.png)

### Task Form
![Create or Edit Task Modal](docs/screenshots/task-form.png)

### Profile
![Profile & Security Page](docs/screenshots/profile.png)
