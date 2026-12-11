require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const bcrypt = require('bcryptjs');

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is missing. Copy .env.example to .env and set your PostgreSQL password.');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const schema = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
    await pool.query(schema);
    const adminHash = await bcrypt.hash('Admin123!', 12);
    const contractorHash = await bcrypt.hash('Contractor123!', 12);
    await pool.query(
      `INSERT INTO users(name,email,password_hash,role) VALUES
       ('System Administrator','admin@kaamsetu.local',$1,'admin'),
       ('Demo Contractor','contractor@kaamsetu.local',$2,'contractor')
       ON CONFLICT(email) DO NOTHING`, [adminHash, contractorHash]
    );
    const contractor = await pool.query(`SELECT id FROM users WHERE email='contractor@kaamsetu.local'`);
    const cid = contractor.rows[0].id;
    const site = await pool.query(
      `INSERT INTO sites(contractor_id,name,location)
       SELECT $1,'Green Valley Residency','Dwarka, New Delhi'
       WHERE NOT EXISTS (SELECT 1 FROM sites WHERE contractor_id=$1 AND name='Green Valley Residency')
       RETURNING id`, [cid]
    );
    let siteId = site.rows[0]?.id;
    if (!siteId) siteId = (await pool.query(`SELECT id FROM sites WHERE contractor_id=$1 AND name='Green Valley Residency'`,[cid])).rows[0].id;
    const workers = [
      ['Ramesh Yadav','9876500001','Mason',900],
      ['Suresh Kumar','9876500002','Electrician',1100],
      ['Amit Das','9876500003','General Labourer',650],
      ['Mohan Lal','9876500004','Plumber',1000]
    ];
    for (const w of workers) {
      await pool.query(
        `INSERT INTO workers(contractor_id,site_id,name,phone,job_role,daily_rate)
 SELECT $1,$2,$3::varchar(120),$4::varchar(25),$5::varchar(80),$6::numeric(12,2)
 WHERE NOT EXISTS (SELECT 1 FROM workers WHERE contractor_id=$1 AND name=$3::varchar(120))`,
        [cid,siteId,...w]
      );
    }
    console.log('Database initialized. Demo logins: contractor@kaamsetu.local / Contractor123! and admin@kaamsetu.local / Admin123!');
  } finally { await pool.end(); }
}
main().catch(e=>{console.error(e.message);process.exit(1);});
