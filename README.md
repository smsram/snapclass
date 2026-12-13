# SnapClass

**SnapClass** is a full-stack, real-time classroom quiz platform built for lectures, labs, and seminars. Lecturers create structured quizzes, display a high-contrast QR code on the classroom projector, and run live timed sessions where students join in seconds with **zero account sign-up friction**.

---

## About SnapClass

Traditional classroom quiz tools force students through account creation, app downloads, or cluttered interfaces, eating into lecture time. SnapClass eliminates student onboarding friction:

- **Faculty Workflow:** Sign in once, draft questions manually or from lecture notes with Gemini, configure a whole-quiz timer (or untimed mode), and launch a named live room. Project the QR code and 6-character room code, click **Start Quiz**, monitor live submissions, and export graded attendance reports.
- **Student Workflow:** Scan the projected QR code (or enter the 6-character code at `/`), enter **Full Name** and **Roll Number / Student ID**, answer all questions at your own pace with automatic local progress saving, and view instant personal scores, rank, answer explanations, and live standings.

---

## Core Features

- **AI-Assisted Quiz Drafting:** Faculty can paste lecture notes or enter a topic and choose preset (`5`, `10`, `15`, `20`) or custom (`1–50`) question counts. Uses the `@google/genai` SDK (`gemini-3.8-flash` with `gemini-3.5-flash-lite` fallback) and Structured Outputs (`responseSchema`) to populate editable drafts that require human review before saving.
- **Whole-Quiz Custom & Unlimited Timers:** Configure quiz-level durations (`5 min`, `10 min`, `15 min`, `30 min`, custom minutes, or **No Time Limit**) enforced authoritatively on the server with a 10-second network submission grace window.
- **Self-Paced Student Answering:** Students move across questions freely using **Previous / Next** controls and answered/unanswered question pills. Selected answers auto-save to browser storage (`12h` in-progress TTL; `24h` completed results cache TTL) so page refreshes preserve progress.
- **Live Top 5 & Complete Rankings:** Real-time Socket.IO leaderboard ranked by correct score (descending) and fastest completion time (`completion_time_ms` ascending) as the tie-breaker. Students can toggle **Show All Rankings** and revisit `/play/[roomCode]` after a session closes.
- **Multi-Session Rooms & Immutable Snapshots:** Host the same quiz multiple times with optional faculty-only room names (e.g., *Section A — 9 AM*), inline renaming, and safe live deletion (broadcasting `session:deleted` to connected clients). Each session snapshots the quiz title, duration, and questions at creation time so later master edits never affect active or historical rooms.
- **Shareable QR Card Image:** Download a high-resolution `1080×1360` PNG card containing the SnapClass logo, quiz title, QR code, room code, and join link—or share directly via the Web Share API.
- **Multi-Format Exports:** Export full session analytics and attendance in **CSV** (UTF-8 BOM), **Excel (`.xlsx`)** (two worksheets: `Rankings` and `Session Summary`), and print-ready A4 **PDF** (`jspdf` + `jspdf-autotable` with repeating headers and `Page X of Y` footers).

---

## Tech Stack & Architecture

```text
SnapClass/
├── backend/                  # Node.js, Express, TypeScript, Socket.IO
│   ├── .env                  # Backend-only secrets (DATABASE_URL, GEMINI_API_KEY, JWT_SECRET)
│   └── src/
│       ├── config/env.ts     # Loads backend/.env reliably from any working directory
│       ├── db/pool.ts        # mysql2/promise TLS pool + transient retry helper + schema init
│       ├── middleware/       # HTTP-only JWT cookie & Socket.IO host token auth
│       ├── routes/           # /api/auth, /api/quizzes, /api/ai, /api/sessions
│       ├── services/         # Gemini generator & snapshot-based roomEngine
│       └── socket/           # Socket.IO room & submission handlers
├── frontend/                 # Next.js App Router, React, TypeScript, Tailwind CSS
│   ├── public/logo.png       # SnapClass brand mark displayed in navbar & projector
│   └── src/
│       ├── app/              # /, /login, /dashboard, /quiz/*, /host/*, /play/*, /results/*, /about, /privacy, /terms
│       ├── components/       # AppShell, Navbar, CountdownBar, QuizBuilder, ExportMenu
│       └── lib/              # API client, Socket.IO client, expiring storage, QR card, exports
├── DESIGN.md                 # Impeccable light-first design token specification
└── package.json              # Monorepo convenience scripts
```

### Database Schema (TiDB Serverless)
Tables are auto-initialized (`CREATE TABLE IF NOT EXISTS` + idempotent column migrations) on server startup:
- `teachers` (`id`, `name`, `email` UNIQUE, `password_hash`, `created_at`)
- `quizzes` (`id`, `teacher_id`, `title`, `total_time_minutes`, `created_at`)
- `questions` (`id`, `quiz_id`, `order_index`, `question_text`, `options_json`, `correct_option_index`, `explanation`)
- `sessions` (`id`, `quiz_id`, `room_code` UNIQUE, `room_name`, `status`, `started_at`, `total_time_minutes`, `quiz_title_snapshot`, `questions_snapshot_json`, `created_at`)
- `participants` (`id`, `session_id`, `student_name`, `roll_number`, `session_token`, `status`, `total_score`, `correct_count`, `completion_time_ms`, `submitted_at`, UNIQUE(`session_id`, `roll_number`))
- `responses` (`id`, `session_id`, `participant_id`, `question_id`, `selected_option`, `is_correct`, `points_awarded`, `answered_at`, UNIQUE(`participant_id`, `question_id`))

---

## Local Setup & Environment Variables

### 1. Prerequisites
- Node.js `v20+` (tested with `v22.x`) and npm
- A **TiDB Serverless** cluster connection string (`mysql://...`)
- A **Google Gemini API Key**

### 2. Brand Logo
Ensure the SnapClass logo exists at `frontend/public/logo.png` (and `frontend/src/app/icon.png` for the browser favicon).

### 3. Configure Environment Variables

Create `backend/.env` (never commit secrets—`backend/.env` is ignored by `.gitignore`):

```env
PORT=4000
DATABASE_URL="mysql://USER:PASSWORD@HOST:4000/SnapClass"
GEMINI_API_KEY="YOUR_GEMINI_API_KEY"
JWT_SECRET="replace-with-a-long-random-secret"
FRONTEND_URL="http://localhost:3000"
```

Create `frontend/.env.local` (optional in local dev, defaults to `http://localhost:4000`):

```env
NEXT_PUBLIC_API_URL=http://localhost:4000
```

> **Note:** The frontend does not hold or require `DATABASE_URL` or `GEMINI_API_KEY`.

### 4. Install Dependencies & Run Locally

```bash
npm --prefix backend install
npm --prefix frontend install
```

Start the backend (`http://localhost:4000`) and frontend (`http://localhost:3000`) in separate terminals:

```bash
npm run dev:backend
npm run dev:frontend
```

Verify backend health at `http://localhost:4000/health`.

---

## Deployment Guide

### Backend on Render
1. Create a **Web Service** pointing to this repository with **Root Directory** set to `backend`.
2. **Build Command:** `npm install && npm run build`
3. **Start Command:** `npm run start`
4. **Health Check Path:** `/health`
5. **Environment Variables:**
   - `NODE_ENV=production`
   - `DATABASE_URL=<your TiDB Serverless connection string>`
   - `GEMINI_API_KEY=<your Gemini API key>`
   - `JWT_SECRET=<long random secret>`
   - `FRONTEND_URL=https://your-vercel-app.vercel.app` (supports comma-separated origins)

### Frontend on Vercel
1. Import the repository into Vercel and set **Root Directory** to `frontend`.
2. **Framework Preset:** Next.js (`npm run build`).
3. **Environment Variable:**
   - `NEXT_PUBLIC_API_URL=https://your-render-backend.onrender.com`
4. Deploy and copy the resulting Vercel origin back into `FRONTEND_URL` on Render so CORS and HTTP-only session cookies work seamlessly.
