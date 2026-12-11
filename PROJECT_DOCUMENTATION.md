# Project Report: KaamSetu
## Daily Wage Labour Attendance & Payment Platform

### 1. Abstract
KaamSetu is a web-based workforce administration platform for construction contractors. It digitizes worker registration, site allocation, attendance, wage calculation and payment tracking. PostgreSQL stores structured records while the Express backend enforces role-based access.

### 2. Problem statement
Paper attendance registers and manual wage calculations are vulnerable to arithmetic errors, missing records, disputes and delayed payment reconciliation. Managing workers across several sites increases the complexity.

### 3. Objectives
- Maintain centralized worker and site records.
- Record daily present, absent and half-day attendance.
- Calculate earnings automatically.
- Track payments and outstanding dues.
- Provide reports and audit history.
- Restrict functions according to user roles.

### 4. Scope
Phase 1 includes contractor registration/login, sites, workers, attendance, wage summaries, payment recording, reports and admin overview. Direct payment processing, biometric devices, GPS, automated government filings and native mobile apps are excluded.

### 5. Roles
**Contractor:** manages their own sites and workers, records attendance, checks wages and records payments.
**Administrator:** views platform-wide counts and recent audit activity.

### 6. Functional modules
1. Authentication: bcrypt password hashes, session login/logout and contractor registration.
2. Site management: add and view construction sites.
3. Worker management: worker name, contact, trade, daily rate and assigned site.
4. Attendance: unique worker/date record with present, half-day or absent status.
5. Wage calculation: attendance snapshots the daily rate at the time it is marked, preserving historical calculations when rates change.
6. Payments: record payment date, amount, method and reference note; reject amounts greater than current dues.
7. Reports: per-worker attendance, earnings, payments and dues with CSV export.
8. Administration: aggregate counts and audit log.

### 7. Technology
Frontend: HTML5, CSS3 and browser JavaScript.
Backend: Node.js and Express.
Database: PostgreSQL.
Authentication: express-session, connect-pg-simple and bcryptjs.
Security: Helmet, parameterized SQL and express-rate-limit.

### 8. Database design
- users(id, name, email, password_hash, role, created_at)
- sites(id, contractor_id, name, location, created_at)
- workers(id, contractor_id, site_id, name, phone, job_role, daily_rate, active, created_at)
- attendance(id, worker_id, work_date, status, daily_rate_snapshot, marked_by, created_at)
- payments(id, worker_id, amount, payment_date, method, reference_note, recorded_by, created_at)
- audit_logs(id, actor_id, action, entity_type, entity_id, details, created_at)

Foreign keys maintain relationships. A unique constraint on worker_id + work_date prevents duplicate daily attendance. Indexes support common contractor, worker, date and audit queries.

### 9. Wage formula
For each attendance record:
- Present: saved daily rate × 1
- Half-day: saved daily rate × 0.5
- Absent: saved daily rate × 0

Total earned = sum of attendance earnings.
Pending dues = max(0, total earned − recorded payments).

Example: ₹800 daily rate, 10 full days and 2 half-days gives ₹8,800 earned. After ₹5,000 payment, pending dues are ₹3,800.

### 10. Security
Passwords are hashed using bcrypt. SQL uses parameterized queries. Routes check roles. Sessions are stored in PostgreSQL and use HTTP-only/SameSite cookies. Login attempts are rate-limited. Payment recording uses a database transaction. Important write operations are audit logged. Production still requires HTTPS, strong secrets, backups, CSRF protection, security review and operational monitoring.

### 11. User flow
Contractor registers/logs in → creates site → adds workers → records attendance → reviews wage summaries → records payments → exports reports.
Admin logs in → views platform summary and audit records.

### 12. KPIs
Contractor count, worker count, site count, attendance records, payment records and worker-level outstanding dues.

### 13. Testing plan
- Successful and failed login.
- Registration validation and duplicate email rejection.
- Contractor access isolation.
- Create site and worker.
- Reject invalid wage rates.
- Mark each attendance status.
- Verify duplicate worker/date updates rather than duplicates.
- Verify historical wage snapshot.
- Record partial payment and verify dues.
- Reject payment above due.
- Verify admin-only endpoint access.
- Verify CSV export and audit log.

### 14. Limitations
The platform records payments but does not transfer money. Attendance is manually entered. It does not perform legal compliance filing. A deployment should be tested with realistic load and reviewed for local labour, privacy and payroll obligations.

### 15. Future enhancements
Worker self-service, QR/biometric attendance, GPS site verification, UPI/bank integration, payslips, multilingual support, statutory reports, mobile application and advanced analytics.

### 16. Setup
Install Node.js and PostgreSQL, create database `kaamsetu`, configure `.env`, run `npm install`, `npm run db:init`, then `npm start`. Open http://localhost:3000.
