# MYBUDGET
Private personal-finance workspace for web and mobile, backed by one API and PostgreSQL database.

## Requirements
- Node.js 22 LTS (recommended)
- npm 10+
- PostgreSQL 15+

## Setup (Windows PowerShell)
```powershell
Copy-Item .env.example .env
npm install
```
Edit `.env` and set a real PostgreSQL `DATABASE_URL` and a long random `SESSION_SECRET` before using any private data.

## Run
```powershell
npm run dev:api
npm run dev:web
npm run dev:mobile
```
Web: http://localhost:5173 · API health: http://localhost:4000/api/health

## Current status
This is a clean initial scaffold, not a completed finance product. The web dashboard is a visual shell; the add-transaction dialog is intentionally a preview and does not save data. Authentication, database migration, CRUD, synchronization, 3D art direction, OCR, AI, exports and automated end-to-end workflows remain to be implemented and verified. Do not enter real financial information yet.
