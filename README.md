# KaamSetu — Daily Wage Labour Attendance & Payment Platform (v2)

This version replaces demo JSON-file storage with PostgreSQL and adds wage-rate snapshots, transactional payment recording, persistent PostgreSQL sessions, login rate limiting and audit logging.

## 1. What you need
- Node.js 22 LTS
- PostgreSQL 15 or newer
- VS Code
- Chrome / Edge

## 2. Install PostgreSQL
Download the Windows installer from https://www.postgresql.org/download/windows/ and install PostgreSQL. Remember the password you set for the `postgres` database user. During setup, pgAdmin can be installed too.

Create a database:
1. Open pgAdmin.
2. Connect to your local PostgreSQL server.
3. Right-click Databases → Create → Database.
4. Name it `kaamsetu`.

Alternatively, in SQL Shell (psql), run:
`CREATE DATABASE kaamsetu;`

## 3. Configure the project
1. Extract this ZIP and open the folder in VS Code.
2. Copy `.env.example` and name the copy `.env`.
3. Edit `.env` and replace `YOUR_PASSWORD` in DATABASE_URL with your PostgreSQL password.
4. Replace SESSION_SECRET with a long random string (at least 32 characters).

Example:
`DATABASE_URL=postgresql://postgres:MyPassword@localhost:5432/kaamsetu`

## 4. Install and initialize
In the VS Code terminal:
`npm install`
`npm run db:init`
`npm start`

Open http://localhost:3000

## 5. Demo accounts
- Contractor: `contractor@kaamsetu.local` / `Contractor123!`
- Admin: `admin@kaamsetu.local` / `Admin123!`

Change demo passwords before any public deployment. The seed command does not overwrite an existing account's password.

## 6. Included modules
- Login and contractor registration
- Role-based contractor/admin access
- Construction sites
- Worker profiles and wage rates
- Daily attendance (present, half-day, absent)
- Wage summary with historical rate snapshots
- Payment history and due validation
- CSV wage report
- Admin overview and audit log
- PostgreSQL database schema and persistent sessions

## 7. Wage rules
Present = 100% of the wage rate saved when attendance was marked.
Half-day = 50% of that saved rate.
Absent = ₹0.
Pending = earned wages less recorded payments.

Changing a worker's current rate does not rewrite prior attendance rates.

## 8. Security and production notes
Implemented: bcrypt password hashing, parameterized SQL, role checks, session regeneration at login, HTTP-only/SameSite cookies, secure cookies in production, Helmet headers, login rate limiting, request-size limits, payment transaction and audit log.

Before production: deploy behind HTTPS, set NODE_ENV=production, use a strong SESSION_SECRET, configure TRUST_PROXY only for a trusted reverse proxy, enable database backups and monitoring, rotate demo credentials, add CSRF protection and account recovery, review privacy/retention obligations, and perform security testing. Do not use demo credentials or real payroll information in an unreviewed public deployment.

This project is a functional educational platform. It does not execute UPI or bank transfers; it records payment details only.
