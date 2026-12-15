'use strict';
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const db = new Database(path.join(DATA_DIR, 'aagd.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS admins(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_login TEXT
);
CREATE TABLE IF NOT EXISTS programs(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK(kind IN ('clinical','practice')),
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  overview TEXT NOT NULL DEFAULT '',
  heading TEXT NOT NULL DEFAULT '',
  items TEXT NOT NULL DEFAULT '[]',
  modules TEXT NOT NULL DEFAULT '[]',
  image TEXT NOT NULL DEFAULT '',
  duration TEXT NOT NULL DEFAULT '',
  mode TEXT NOT NULL DEFAULT '',
  schedule TEXT NOT NULL DEFAULT '',
  fee TEXT NOT NULL DEFAULT '',
  eligibility TEXT NOT NULL DEFAULT '',
  certificate TEXT NOT NULL DEFAULT '',
  intake TEXT NOT NULL DEFAULT '',
  intake_start TEXT NOT NULL DEFAULT '',
  intake_end TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 0,
  enrollment_open INTEGER NOT NULL DEFAULT 1,
  published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS events(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  type TEXT NOT NULL CHECK(type IN ('Class','Project')),
  start TEXT NOT NULL,
  end TEXT NOT NULL DEFAULT '',
  time TEXT NOT NULL DEFAULT '',
  place TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  capacity INTEGER NOT NULL DEFAULT 0,
  enrollment_open INTEGER NOT NULL DEFAULT 0,
  published INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS mentors(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'MiCD Nepal mentor',
  bio TEXT NOT NULL DEFAULT '',
  photo TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS projects(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  label TEXT NOT NULL DEFAULT 'Project',
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL DEFAULT '',
  link TEXT NOT NULL DEFAULT '',
  published INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS enrollments(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('program','event')),
  ref_id INTEGER NOT NULL,
  ref_title TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL,
  profession TEXT NOT NULL DEFAULT '',
  license_no TEXT NOT NULL DEFAULT '',
  organization TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','waitlisted','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_enr_ref ON enrollments(kind, ref_id, status);
CREATE TABLE IF NOT EXISTS messages(
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  subject TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK(status IN ('new','read','archived')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL DEFAULT '');
`);

/* upgrade older databases: new program detail columns */
{
  const have = db.prepare('PRAGMA table_info(programs)').all().map(c => c.name);
  const add = (n, def) => { if (!have.includes(n)) db.exec(`ALTER TABLE programs ADD COLUMN ${n} ${def}`); };
  add('quote', "TEXT NOT NULL DEFAULT ''");
  ['objectives', 'skills', 'handson', 'cases'].forEach(n => add(n, "TEXT NOT NULL DEFAULT '[]'"));
  ['method', 'batch_note', 'certificate_note'].forEach(n => add(n, "TEXT NOT NULL DEFAULT ''"));
  ['flyers', 'materials'].forEach(n => add(n, "TEXT NOT NULL DEFAULT '[]'"));
}

const slugify = t => String(t).toLowerCase().replace(/™/g, '').replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* ---- first-run seed: the content that used to be hard-coded in script.js ---- */
if (db.prepare('SELECT COUNT(*) c FROM programs').get().c === 0) {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, 'data-seed', 'seed.json'), 'utf8'));
  const { CLINICAL } = require('./data-seed/programs');
  const insP = db.prepare(`INSERT INTO programs(slug,kind,title,subtitle,overview,heading,quote,items,modules,objectives,skills,handson,cases,method,
      duration,mode,schedule,certificate,certificate_note,capacity,batch_note,sort_order)
    VALUES(@slug,@kind,@title,@subtitle,@overview,@heading,@quote,@items,@modules,@objectives,@skills,@handson,@cases,@method,
      @duration,@mode,@schedule,@certificate,@certificate_note,@capacity,@batch_note,@sort_order)`);
  const J = v => JSON.stringify(v || []);
  const row = o => ({ heading: '', quote: '', modules: '[]', method: '', duration: '', mode: '', schedule: '', certificate: '', certificate_note: '', capacity: 0, batch_note: '', ...o,
    items: J(o.items), objectives: J(o.objectives), skills: J(o.skills), handson: J(o.handson), cases: J(o.cases) });
  const insM = db.prepare('INSERT INTO mentors(name,sort_order) VALUES(?,?)');
  const insE = db.prepare(`INSERT INTO events(title,type,start,end,time,place,description,capacity,enrollment_open)
    VALUES(?,?,?,?,?,?,?,?,?)`);
  db.transaction(() => {
    CLINICAL.forEach(p => insP.run(row(p)));
    seed.practicePrograms.forEach((p, i) => insP.run(row({ slug: slugify(p.title), kind: 'practice', title: p.title, subtitle: p.subtitle,
      overview: p.overview, modules: JSON.stringify(p.modules || []), sort_order: i + 1 })));
    seed.mentors.forEach((n, i) => insM.run(n, i + 1));
    insE.run('[Sample] Past class', 'Class', '2026-08-08', '2026-08-09', '[Time]', '[Venue]', '[Short description of the event.]', 0, 0);
    insE.run('[Sample] Ongoing project', 'Project', '2026-10-01', '2027-02-28', '[Time]', '[Venue]', '[Short description of the project or initiative.]', 0, 0);
    insE.run('[Sample] Upcoming class', 'Class', '2026-12-12', '2026-12-13', '[Time]', '[Venue]', '[Short description of the class.]', 30, 1);
    db.prepare('INSERT INTO projects(label,title,description,sort_order) VALUES(?,?,?,1)')
      .run('Joint project', 'Dental Innovation Center – Nepal', 'A joint project between National Dental Ltd and Punyaarjan Foundation.');
    const st = db.prepare('INSERT OR IGNORE INTO settings(key,value) VALUES(?,?)');
    Object.entries({ address: '[Street address], [City, Province], Nepal', phone: '+977 00-0000000', email: 'info@yourdomain.com',
      hours: '[Days] [Opening – closing time]', map_url: 'https://maps.google.com', facebook: '', instagram: '', linkedin: '' })
      .forEach(([k, v]) => st.run(k, v));
  })();
}

module.exports = { db, slugify };