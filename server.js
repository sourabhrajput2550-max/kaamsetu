require('dotenv').config();
const express = require('express');
const session = require('express-session');
const PgSession = require('connect-pg-simple')(session);
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const app = express();
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.PGSSL === 'true' ? { rejectUnauthorized: true } : undefined });
const PORT = Number(process.env.PORT || 3000);
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required. Configure your .env file.');
if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.length < 32))
  throw new Error('In production, SESSION_SECRET must be at least 32 characters.');
if (process.env.TRUST_PROXY === 'true') app.set('trust proxy', 1);

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: '30kb' }));
app.use(express.urlencoded({ extended: false, limit: '30kb' }));
app.use(session({
  store: new PgSession({ pool, tableName: 'user_sessions', createTableIfMissing: true }),
  secret: process.env.SESSION_SECRET || 'development-only-change-this-session-secret-please',
  resave: false, saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 8*60*60*1000 }
}));
app.use(express.static(path.join(__dirname, 'public')));
const loginLimiter = rateLimit({ windowMs: 15*60*1000, limit: 10, standardHeaders: 'draft-7', legacyHeaders: false, message: {error:'Too many attempts. Try again in 15 minutes.'} });

const asyncRoute = fn => (req,res,next)=>Promise.resolve(fn(req,res,next)).catch(next);
const auth = (req,res,next)=>req.session.user ? next() : res.status(401).json({error:'Please log in.'});
const contractor = (req,res,next)=>req.session.user?.role==='contractor' ? next() : res.status(403).json({error:'Contractor access required.'});
const admin = (req,res,next)=>req.session.user?.role==='admin' ? next() : res.status(403).json({error:'Admin access required.'});
const today = ()=>new Date().toISOString().slice(0,10);
const validDate = d=>/^\d{4}-\d{2}-\d{2}$/.test(String(d||'')) && !Number.isNaN(Date.parse(d));
async function audit(client, actor, action, type, entity, details={}) {
  await client.query('INSERT INTO audit_logs(actor_id,action,entity_type,entity_id,details) VALUES($1,$2,$3,$4,$5)',[actor,action,type,entity,details]);
}
async function workerAccess(workerId,user,client=pool) {
  const q = user.role==='admin'
    ? await client.query('SELECT * FROM workers WHERE id=$1',[workerId])
    : await client.query('SELECT * FROM workers WHERE id=$1 AND contractor_id=$2',[workerId,user.id]);
  return q.rows[0];
}
async function wageTotals(workerId,client=pool) {
  const q=await client.query(`SELECT
    COALESCE(SUM(CASE status WHEN 'present' THEN daily_rate_snapshot WHEN 'half' THEN daily_rate_snapshot/2 ELSE 0 END),0)::numeric AS earned
    FROM attendance WHERE worker_id=$1`,[workerId]);
  const p=await client.query('SELECT COALESCE(SUM(amount),0)::numeric AS paid FROM payments WHERE worker_id=$1',[workerId]);
  const earned=Number(q.rows[0].earned),paid=Number(p.rows[0].paid);
  return {earned,paid,due:Math.max(0,earned-paid)};
}

app.get('/api/health',asyncRoute(async(req,res)=>{await pool.query('SELECT 1');res.json({ok:true});}));
app.post('/api/login',loginLimiter,asyncRoute(async(req,res)=>{
  const email=String(req.body.email||'').trim().toLowerCase(), password=String(req.body.password||'');
  const q=await pool.query('SELECT id,name,email,password_hash,role FROM users WHERE email=$1',[email]);
  const u=q.rows[0];
  if(!u||!(await bcrypt.compare(password,u.password_hash))) return res.status(401).json({error:'Invalid email or password.'});
  req.session.regenerate(err=>{if(err)return res.status(500).json({error:'Could not start session.'});req.session.user={id:u.id,name:u.name,email:u.email,role:u.role};res.json({user:req.session.user});});
}));
app.post('/api/register',loginLimiter,asyncRoute(async(req,res)=>{
  const name=String(req.body.name||'').trim(),email=String(req.body.email||'').trim().toLowerCase(),password=String(req.body.password||'');
  if(name.length<2||name.length>120||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||password.length<10||password.length>128)
    return res.status(400).json({error:'Enter a valid name and email. Password must be 10–128 characters.'});
  const hash=await bcrypt.hash(password,12);
  try {
    const q=await pool.query(`INSERT INTO users(name,email,password_hash,role) VALUES($1,$2,$3,'contractor') RETURNING id,name,email,role`,[name,email,hash]);
    const u=q.rows[0];req.session.regenerate(err=>{if(err)return res.status(500).json({error:'Could not start session.'});req.session.user=u;res.json({user:u});});
  } catch(e) {if(e.code==='23505')return res.status(409).json({error:'Email already registered.'});throw e;}
}));
app.get('/api/me',(req,res)=>res.json({user:req.session.user||null}));
app.post('/api/logout',auth,(req,res)=>req.session.destroy(err=>{if(err)return res.status(500).json({error:'Could not sign out.'});res.clearCookie('connect.sid');res.json({ok:true});}));

app.get('/api/sites',auth,asyncRoute(async(req,res)=>{
 const q=req.session.user.role==='admin'?await pool.query('SELECT s.*,u.name AS contractor_name FROM sites s JOIN users u ON u.id=s.contractor_id ORDER BY s.id DESC'):
 await pool.query('SELECT * FROM sites WHERE contractor_id=$1 ORDER BY id DESC',[req.session.user.id]);res.json(q.rows);
}));
app.post('/api/sites',contractor,asyncRoute(async(req,res)=>{
 const name=String(req.body.name||'').trim(),location=String(req.body.location||'').trim();
 if(!name||!location||name.length>150||location.length>255)return res.status(400).json({error:'Enter a valid site name and location.'});
 const q=await pool.query('INSERT INTO sites(contractor_id,name,location) VALUES($1,$2,$3) RETURNING *',[req.session.user.id,name,location]);
 await audit(pool,req.session.user.id,'site.created','site',q.rows[0].id);res.json(q.rows[0]);
}));
app.get('/api/workers',auth,asyncRoute(async(req,res)=>{
 const params=[],where=req.session.user.role==='admin'?'':'WHERE w.contractor_id=$1';if(where)params.push(req.session.user.id);
 const q=await pool.query(`SELECT w.*,s.name AS site_name,
 COALESCE((SELECT SUM(CASE a.status WHEN 'present' THEN a.daily_rate_snapshot WHEN 'half' THEN a.daily_rate_snapshot/2 ELSE 0 END) FROM attendance a WHERE a.worker_id=w.id),0) AS earned,
 COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.worker_id=w.id),0) AS paid
 FROM workers w JOIN sites s ON s.id=w.site_id ${where} ORDER BY w.id DESC`,params);
 res.json(q.rows.map(w=>({...w,dailyRate:Number(w.daily_rate),earned:Number(w.earned),paid:Number(w.paid),due:Math.max(0,Number(w.earned)-Number(w.paid)),siteName:w.site_name})));
}));
app.post('/api/workers',contractor,asyncRoute(async(req,res)=>{
 const {name,phone,role,siteId}=req.body,rate=Number(req.body.dailyRate);
 if(!String(name||'').trim()||!String(role||'').trim()||!Number.isFinite(rate)||rate<=0||rate>1000000)return res.status(400).json({error:'Enter valid worker details and a positive daily wage.'});
 const s=await pool.query('SELECT id FROM sites WHERE id=$1 AND contractor_id=$2',[siteId,req.session.user.id]);if(!s.rowCount)return res.status(400).json({error:'Select a valid site.'});
 const q=await pool.query(`INSERT INTO workers(contractor_id,site_id,name,phone,job_role,daily_rate) VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
 [req.session.user.id,siteId,String(name).trim(),String(phone||'').trim(),String(role).trim(),rate]);
 await audit(pool,req.session.user.id,'worker.created','worker',q.rows[0].id);res.json(q.rows[0]);
}));
app.put('/api/workers/:id',contractor,asyncRoute(async(req,res)=>{
 const {name,phone,role,siteId}=req.body,rate=Number(req.body.dailyRate);
 if(!String(name||'').trim()||!String(role||'').trim()||!Number.isFinite(rate)||rate<=0)return res.status(400).json({error:'Enter valid worker details.'});
 const s=await pool.query('SELECT id FROM sites WHERE id=$1 AND contractor_id=$2',[siteId,req.session.user.id]);if(!s.rowCount)return res.status(400).json({error:'Invalid site.'});
 const q=await pool.query(`UPDATE workers SET name=$1,phone=$2,job_role=$3,daily_rate=$4,site_id=$5 WHERE id=$6 AND contractor_id=$7 RETURNING *`,
 [String(name).trim(),String(phone||'').trim(),String(role).trim(),rate,siteId,req.params.id,req.session.user.id]);
 if(!q.rowCount)return res.status(404).json({error:'Worker not found.'});await audit(pool,req.session.user.id,'worker.updated','worker',q.rows[0].id);res.json(q.rows[0]);
}));
app.delete('/api/workers/:id',contractor,asyncRoute(async(req,res)=>{
 const q=await pool.query('UPDATE workers SET active=FALSE WHERE id=$1 AND contractor_id=$2 RETURNING id',[req.params.id,req.session.user.id]);
 if(!q.rowCount)return res.status(404).json({error:'Worker not found.'});await audit(pool,req.session.user.id,'worker.deactivated','worker',q.rows[0].id);res.json({ok:true});
}));
app.get('/api/attendance',auth,asyncRoute(async(req,res)=>{
 const isAdmin=req.session.user.role==='admin';
 const q=await pool.query(`SELECT a.*,w.name AS worker_name FROM attendance a JOIN workers w ON w.id=a.worker_id ${isAdmin?'':'WHERE w.contractor_id=$1'} ORDER BY a.work_date DESC,a.id DESC`,isAdmin?[]:[req.session.user.id]);
 res.json(q.rows.map(a=>({...a,workerName:a.worker_name,date:String(a.work_date).slice(0,10)})));
}));
app.post('/api/attendance',contractor,asyncRoute(async(req,res)=>{
 const {workerId,date,status}=req.body;if(!validDate(date)||date>today()||!['present','half','absent'].includes(status))return res.status(400).json({error:'Use a valid date not in the future and a valid status.'});
 const w=await workerAccess(workerId,req.session.user);if(!w||!w.active)return res.status(400).json({error:'Select an active worker.'});
 const q=await pool.query(`INSERT INTO attendance(worker_id,work_date,status,daily_rate_snapshot,marked_by)
 VALUES($1,$2,$3,$4,$5) ON CONFLICT(worker_id,work_date) DO UPDATE SET status=EXCLUDED.status,marked_by=EXCLUDED.marked_by
 RETURNING *`,[workerId,date,status,w.daily_rate,req.session.user.id]);
 await audit(pool,req.session.user.id,'attendance.saved','attendance',q.rows[0].id,{workerId,date,status});res.json({ok:true,message:'Attendance saved.'});
}));
app.get('/api/payments',auth,asyncRoute(async(req,res)=>{
 const isAdmin=req.session.user.role==='admin';
 const q=await pool.query(`SELECT p.*,w.name AS worker_name FROM payments p JOIN workers w ON w.id=p.worker_id ${isAdmin?'':'WHERE w.contractor_id=$1'} ORDER BY p.payment_date DESC,p.id DESC`,isAdmin?[]:[req.session.user.id]);
 res.json(q.rows.map(p=>({...p,workerName:p.worker_name,date:String(p.payment_date).slice(0,10),amount:Number(p.amount)})));
}));
app.post('/api/payments',contractor,asyncRoute(async(req,res)=>{
 const {workerId,date,method,notes}=req.body,amount=Number(req.body.amount);
 if(!validDate(date)||date>today()||!Number.isFinite(amount)||amount<=0||amount>100000000)return res.status(400).json({error:'Enter a valid payment date and positive amount.'});
 const client=await pool.connect();
 try {
   await client.query('BEGIN');
   const w=await workerAccess(workerId,req.session.user,client);if(!w){await client.query('ROLLBACK');return res.status(400).json({error:'Select a valid worker.'});}
   const t=await wageTotals(workerId,client);if(amount>t.due){await client.query('ROLLBACK');return res.status(400).json({error:`Payment exceeds pending dues of ₹${t.due.toFixed(2)}.`});}
   const q=await client.query(`INSERT INTO payments(worker_id,amount,payment_date,method,reference_note,recorded_by)
   VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,[workerId,amount,date,String(method||'Cash').slice(0,30),String(notes||'').slice(0,255),req.session.user.id]);
   await audit(client,req.session.user.id,'payment.recorded','payment',q.rows[0].id,{workerId,amount,date});
   await client.query('COMMIT');res.json({ok:true,message:'Payment recorded.'});
 } catch(e){await client.query('ROLLBACK');throw e;} finally{client.release();}
}));
app.get('/api/reports',auth,asyncRoute(async(req,res)=>{
 const isAdmin=req.session.user.role==='admin';
 const q=await pool.query(`SELECT w.id,w.name AS worker,w.job_role AS role,s.name AS site,
 COUNT(a.id) FILTER(WHERE a.status='present') AS days,
 COUNT(a.id) FILTER(WHERE a.status='half') AS "halfDays",
 COALESCE(SUM(CASE a.status WHEN 'present' THEN a.daily_rate_snapshot WHEN 'half' THEN a.daily_rate_snapshot/2 ELSE 0 END),0) AS earned,
 COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.worker_id=w.id),0) AS paid
 FROM workers w JOIN sites s ON s.id=w.site_id LEFT JOIN attendance a ON a.worker_id=w.id
 ${isAdmin?'':'WHERE w.contractor_id=$1'} GROUP BY w.id,s.name ORDER BY w.name`,isAdmin?[]:[req.session.user.id]);
 res.json(q.rows.map(r=>({...r,days:Number(r.days),halfDays:Number(r.halfDays),earned:Number(r.earned),paid:Number(r.paid),due:Math.max(0,Number(r.earned)-Number(r.paid))})));
}));
app.get('/api/admin/overview',admin,asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT (SELECT COUNT(*) FROM users) users,(SELECT COUNT(*) FROM users WHERE role='contractor') contractors,
 (SELECT COUNT(*) FROM workers) workers,(SELECT COUNT(*) FROM sites) sites,(SELECT COUNT(*) FROM attendance) attendance,(SELECT COUNT(*) FROM payments) payments`);
 res.json(Object.fromEntries(Object.entries(q.rows[0]).map(([k,v])=>[k,Number(v)])));
}));
app.get('/api/admin/audit',admin,asyncRoute(async(req,res)=>{
 const q=await pool.query(`SELECT a.*,u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id ORDER BY a.created_at DESC LIMIT 100`);res.json(q.rows);
}));
app.get('/api/*',(req,res)=>res.status(404).json({error:'API endpoint not found.'}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err,req,res,next)=>{console.error(err);res.status(500).json({error:'Server error. Check the server terminal.'});});
app.listen(PORT,()=>console.log(`KaamSetu running at http://localhost:${PORT}`));
