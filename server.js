'use strict';
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { db, slugify } = require('./db');

const PORT = Number(process.env.PORT) || 3000;
const PROD = process.env.NODE_ENV === 'production';
const PUBLIC = path.join(__dirname, 'public');
const UPLOADS = path.join(PUBLIC, 'uploads');
fs.mkdirSync(UPLOADS, { recursive: true });

/* ---------- secrets ---------- */
function jwtSecret() {
  if (process.env.JWT_SECRET && process.env.JWT_SECRET.length >= 32) return process.env.JWT_SECRET;
  if (PROD) { console.error('JWT_SECRET (32+ chars) is required in production. See .env.example'); process.exit(1); }
  const f = path.join(__dirname, 'data', '.jwt_secret');
  if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(48).toString('hex'), { mode: 0o600 });
  return fs.readFileSync(f, 'utf8').trim();
}
const SECRET = jwtSecret();
const COOKIE = 'aagd_admin';
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12); // keeps login timing equal for unknown users

/* ---------- helpers ---------- */
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const bad = (m, s = 400) => new HttpError(s, m);
const TZ_TODAY = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(new Date());
const fmtDate = s => { const [y, m, d] = s.split('-').map(Number); return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(y, m - 1, d)); };
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(new Date(s + 'T00:00:00'));
const statusOf = (start, end, today) => !start ? 'open' : start > today ? 'upcoming' : (end || start) < today ? 'past' : 'ongoing';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE = /^[0-9+()\-\s]{7,20}$/;
const refNo = id => 'AAGD-' + String(id).padStart(5, '0');

function counts(kind, id) {
  const o = { pending: 0, confirmed: 0, waitlisted: 0, cancelled: 0 };
  db.prepare('SELECT status, COUNT(*) c FROM enrollments WHERE kind=? AND ref_id=? GROUP BY status').all(kind, id).forEach(r => { o[r.status] = r.c; });
  o.active = o.pending + o.confirmed;
  return o;
}
const json = (s, f = []) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : f; } catch { return f; } };

/* ---------- validation ---------- */
function str(v, label, max, { req = false } = {}) {
  v = v == null ? '' : String(v).replace(/\u0000/g, '').trim();
  if (req && !v) throw bad(label + ' is required');
  if (v.length > max) throw bad(label + ' is too long (max ' + max + ' characters)');
  return v;
}
function url(v, label, { web = false, req = false } = {}) {
  v = str(v, label, 500, { req });
  if (!v) return '';
  const ok = web ? /^https?:\/\/[^\s]+$/i.test(v) : /^(https?:\/\/[^\s]+|[A-Za-z0-9_\-./ %()]+|#[\w-]*)$/i.test(v) && !/^\s*(javascript|data|vbscript):/i.test(v);
  if (!ok) throw bad(label + ' must be a valid link' + (web ? ' starting with http(s)://' : ''));
  return v;
}
const int = (v, label, min, max) => { const n = Number(v === '' || v == null ? 0 : v); if (!Number.isInteger(n) || n < min || n > max) throw bad(label + ' must be a whole number between ' + min + ' and ' + max); return n; };
const flag = v => (v === true || v === 1 || v === '1' || v === 'true' || v === 'on') ? 1 : 0;
const oneOf = (v, label, list) => { if (!list.includes(v)) throw bad(label + ' must be one of: ' + list.join(', ')); return v; };
const date = (v, label, { req = false } = {}) => { v = str(v, label, 10, { req }); if (v && !isDate(v)) throw bad(label + ' must be a date (YYYY-MM-DD)'); return v; };

const list = (v, label, max, n) => { if (!Array.isArray(v)) throw bad(label + ' must be a list'); if (v.length > n) throw bad('Too many entries in ' + label);
  return JSON.stringify(v.map(x => str(x, label, max, { req: true }))); };
const pairs = (v, label, m1, m2, n) => { if (!Array.isArray(v)) throw bad(label + ' must be a list'); if (v.length > n) throw bad('Too many entries in ' + label);
  return JSON.stringify(v.map(r => [str(r[0], label, m1, { req: true }), str(r[1], label, m2)])); };

const imageList = (v, label, n) => { if (!Array.isArray(v)) throw bad(label + ' must be a list'); if (v.length > n) throw bad('Too many entries in ' + label);
  return JSON.stringify(v.map(x => url(x, 'Image link', { req: true }))); };
const materialList = (v, n) => { if (!Array.isArray(v)) throw bad('Materials must be a list'); if (v.length > n) throw bad('Too many materials');
  return JSON.stringify(v.map(r => [str(r[0], 'Material title', 200, { req: true }), str(r[1], 'File type', 30) || 'File', url(r[2], 'Material link', { req: true })])); };

/* Per-resource field rules. Each returns a cleaned column value. */
const RES = {
  programs: {
    table: 'programs', order: 'kind DESC, sort_order, id',
    fields: {
      slug: (v, b) => { const s = slugify(str(v || b.title, 'Slug', 120)); if (!s) throw bad('Title is required'); return s; },
      kind: v => oneOf(v, 'Type', ['clinical', 'practice']),
      title: v => str(v, 'Title', 200, { req: true }),
      subtitle: v => str(v, 'Subtitle', 300),
      overview: v => str(v, 'Overview', 4000),
      heading: v => str(v, 'Curriculum heading', 200),
      quote: v => str(v, 'Quote', 300),
      items: v => { if (!Array.isArray(v)) throw bad('Curriculum items must be a list'); if (v.length > 40) throw bad('Too many curriculum items');
        return JSON.stringify(v.map(r => [str(r[0], 'Module name', 300, { req: true }), str(r[1], 'Module description', 1000), str(r[2], 'Module hours line', 300), str(r[3], 'Module topics', 2500)])); },
      flyers: v => imageList(v, 'Flyers & images', 12), materials: v => materialList(v, 20),
      objectives: v => list(v, 'Learning objectives', 500, 30), skills: v => list(v, 'Skills', 500, 30),
      handson: v => pairs(v, 'Hands-on skills', 300, 100, 30), cases: v => pairs(v, 'Case work', 300, 500, 30),
      method: v => str(v, 'Training method', 2000), batch_note: v => str(v, 'Batch note', 1000), certificate_note: v => str(v, 'Certificate note', 1000),
      modules: v => { if (!Array.isArray(v)) throw bad('Modules must be a list'); if (v.length > 40) throw bad('Too many modules');
        return JSON.stringify(v.map(m => str(m, 'Module', 300, { req: true }))); },
      image: v => url(v, 'Image'),
      duration: v => str(v, 'Duration', 200), mode: v => str(v, 'Mode', 200), schedule: v => str(v, 'Schedule', 300),
      fee: v => str(v, 'Fee', 200), eligibility: v => str(v, 'Eligibility', 300), certificate: v => str(v, 'Certificate', 200),
      intake: v => str(v, 'Next intake (text)', 200),
      intake_start: v => date(v, 'Intake start'), intake_end: v => date(v, 'Intake end'),
      capacity: v => int(v, 'Capacity', 0, 10000),
      enrollment_open: flag, published: flag, sort_order: v => int(v, 'Sort order', 0, 100000)
    },
    required: ['kind', 'title']
  },
  events: {
    table: 'events', order: 'start DESC, id DESC',
    fields: {
      title: v => str(v, 'Title', 200, { req: true }),
      type: v => oneOf(v, 'Type', ['Class', 'Project']),
      start: v => date(v, 'Start date', { req: true }), end: v => date(v, 'End date'),
      time: v => str(v, 'Time', 100), place: v => str(v, 'Place', 200), description: v => str(v, 'Description', 3000),
      image: v => url(v, 'Image'), link: v => url(v, 'Link'),
      capacity: v => int(v, 'Capacity', 0, 10000), enrollment_open: flag, published: flag
    },
    required: ['title', 'type', 'start']
  },
  mentors: {
    table: 'mentors', order: 'sort_order, id',
    fields: { name: v => str(v, 'Name', 150, { req: true }), role: v => str(v, 'Role', 150), bio: v => str(v, 'Bio', 2000),
      photo: v => url(v, 'Photo'), published: flag, sort_order: v => int(v, 'Sort order', 0, 100000) },
    required: ['name']
  },
  projects: {
    table: 'projects', order: 'sort_order, id',
    fields: { label: v => str(v, 'Label', 100), title: v => str(v, 'Title', 200, { req: true }), description: v => str(v, 'Description', 3000),
      image: v => url(v, 'Image'), link: v => url(v, 'Link'), published: flag, sort_order: v => int(v, 'Sort order', 0, 100000) },
    required: ['title']
  }
};
function clean(res, body, { partial = false } = {}) {
  const out = {};
  for (const [k, fn] of Object.entries(res.fields)) {
    if (partial && !(k in body)) continue;
    if (!partial && !(k in body) && !res.required.includes(k) && k !== 'slug') { continue; }
    out[k] = fn(body[k], body);
  }
  if (!partial) for (const k of res.required) if (!(k in out)) throw bad(k + ' is required');
  return out;
}

/* ---------- shapes sent to the public site ---------- */
function programView(r, { admin = false } = {}) {
  const today = TZ_TODAY();
  const c = counts('program', r.id);
  const st = statusOf(r.intake_start, r.intake_end, today);
  const full = r.capacity > 0 && c.active >= r.capacity;
  const seatsLeft = r.capacity > 0 ? Math.max(0, r.capacity - c.active) : null;
  const intake = r.intake_start ? (r.intake_end && r.intake_end !== r.intake_start ? fmtDate(r.intake_start) + ' – ' + fmtDate(r.intake_end) : fmtDate(r.intake_start)) : r.intake;
  const base = {
    id: r.id, slug: r.slug, kind: r.kind, title: r.title, subtitle: r.subtitle, overview: r.overview, heading: r.heading,
    items: json(r.items), modules: json(r.modules), image: r.image,
    flyers: json(r.flyers), materials: json(r.materials), start: r.intake_start, end: r.intake_end,
    quote: r.quote, objectives: json(r.objectives), skills: json(r.skills), handson: json(r.handson), cases: json(r.cases), method: r.method,
    batch_note: r.batch_note, certificate_note: r.certificate_note,
    status: st, capacity: r.capacity, enrolled: c.active, seatsLeft, full,
    enrollOpen: !!r.enrollment_open && st !== 'past',
    details: {
      duration: r.duration, mode: r.mode, schedule: r.schedule, fee: r.fee, eligibility: r.eligibility, certificate: r.certificate, intake,
      seats: r.capacity > 0 ? (full ? 'Full (waitlist open)' : seatsLeft + ' of ' + r.capacity + ' left') : 'Open'
    }
  };
  if (admin) Object.assign(base, { raw: r, counts: c, published: r.published, enrollment_open: r.enrollment_open, sort_order: r.sort_order,
    intake_start: r.intake_start, intake_end: r.intake_end, intake: r.intake, duration: r.duration, mode: r.mode, schedule: r.schedule, fee: r.fee,
    eligibility: r.eligibility, certificate: r.certificate });
  if (admin) delete base.raw;
  return base;
}
function eventView(r, { admin = false } = {}) {
  const today = TZ_TODAY();
  const c = counts('event', r.id);
  const st = statusOf(r.start, r.end, today);
  const full = r.capacity > 0 && c.active >= r.capacity;
  const v = { id: r.id, title: r.title, type: r.type, start: r.start, end: r.end || r.start, added: (r.created_at || '').slice(0, 10),
    time: r.time, place: r.place, description: r.description, image: r.image, link: r.link, status: st,
    capacity: r.capacity, enrolled: c.active, full, seatsLeft: r.capacity > 0 ? Math.max(0, r.capacity - c.active) : null,
    enrollOpen: !!r.enrollment_open && st !== 'past' };
  if (admin) Object.assign(v, { counts: c, end: r.end, published: r.published, enrollment_open: r.enrollment_open });
  return v;
}

/* ---------- app ---------- */
const app = express();
if (process.env.TRUST_PROXY === '1') app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", 'https://unpkg.com'],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'"],
      frameSrc: ["'self'", 'https://www.google.com', 'https://maps.google.com'],
      objectSrc: ["'none'"], baseUri: ["'self'"], formAction: ["'self'"], frameAncestors: ["'self'"],
      upgradeInsecureRequests: PROD ? [] : null
    }
  },
  crossOriginEmbedderPolicy: false
}));
app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));

/* CSRF defence: cookie is SameSite=Strict, plus same-origin check and a custom header on writes */
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.get('origin');
  if (origin) { let host; try { host = new URL(origin).host; } catch { host = ''; } if (host !== req.get('host')) return next(bad('Cross-site request blocked', 403)); }
  if (req.path.startsWith('/admin') && req.get('x-requested-with') !== 'fetch') return next(bad('Missing request header', 403));
  next();
});

const limiter = (windowMin, max, message, extra = {}) => rateLimit({
  windowMs: windowMin * 60 * 1000, limit: max, standardHeaders: true, legacyHeaders: false,
  handler: (req, res) => res.status(429).json({ error: message }), ...extra
});
const loginLimiter = limiter(15, 8, 'Too many login attempts. Please wait 15 minutes and try again.', { skipSuccessfulRequests: true });
const enrollLimiter = limiter(60, 8, 'Too many submissions from this connection. Please try again later.');
const contactLimiter = limiter(60, 6, 'Too many messages from this connection. Please try again later.');

/* ---------- admin auth ---------- */
function readAuth(req) {
  const t = req.cookies && req.cookies[COOKIE];
  if (!t) return null;
  try {
    const p = jwt.verify(t, SECRET, { algorithms: ['HS256'] });
    return db.prepare('SELECT id, username FROM admins WHERE id=?').get(p.sub) || null;
  } catch { return null; }
}
const requireAuth = (req, res, next) => {
  const a = readAuth(req);
  if (!a) return next(bad('Please sign in', 401));
  req.admin = a; next();
};
const cookieOpts = req => ({ httpOnly: true, sameSite: 'strict', secure: PROD || req.secure, path: '/' });

app.post('/api/admin/login', loginLimiter, async (req, res) => {
  const username = str(req.body.username, 'Username', 60), password = typeof req.body.password === 'string' ? req.body.password : '';
  if (!username || !password || password.length > 200) throw bad('Enter your username and password', 400);
  const a = db.prepare('SELECT * FROM admins WHERE username=? COLLATE NOCASE').get(username);
  const ok = await bcrypt.compare(password, a ? a.password_hash : DUMMY_HASH);
  if (!a || !ok) throw bad('Incorrect username or password', 401);
  db.prepare("UPDATE admins SET last_login=datetime('now') WHERE id=?").run(a.id);
  const token = jwt.sign({ sub: a.id }, SECRET, { algorithm: 'HS256', expiresIn: '8h' });
  res.cookie(COOKIE, token, { ...cookieOpts(req), maxAge: 8 * 3600 * 1000 });
  res.json({ ok: true, username: a.username });
});
app.post('/api/admin/logout', (req, res) => { res.clearCookie(COOKIE, cookieOpts(req)); res.json({ ok: true }); });
app.get('/api/admin/me', requireAuth, (req, res) => res.json({ username: req.admin.username }));
app.post('/api/admin/password', requireAuth, async (req, res) => {
  const { current, next: nw } = req.body;
  if (typeof current !== 'string' || typeof nw !== 'string') throw bad('Fill in both fields');
  if (nw.length < 10 || nw.length > 200) throw bad('New password must be at least 10 characters');
  if (nw === current) throw bad('New password must be different');
  const a = db.prepare('SELECT * FROM admins WHERE id=?').get(req.admin.id);
  if (!(await bcrypt.compare(current, a.password_hash))) throw bad('Current password is incorrect', 401);
  db.prepare('UPDATE admins SET password_hash=? WHERE id=?').run(await bcrypt.hash(nw, 12), a.id);
  res.json({ ok: true });
});

/* ---------- public API ---------- */
app.get('/api/programs', (req, res) => {
  res.json(db.prepare('SELECT * FROM programs WHERE published=1 ORDER BY ' + RES.programs.order).all().map(r => programView(r)));
});
app.get('/api/events', (req, res) => {
  res.json(db.prepare('SELECT * FROM events WHERE published=1 ORDER BY ' + RES.events.order).all().map(r => eventView(r)));
});
app.get('/api/mentors', (req, res) => res.json(db.prepare('SELECT id,name,role,bio,photo FROM mentors WHERE published=1 ORDER BY sort_order,id').all()));
app.get('/api/projects', (req, res) => res.json(db.prepare('SELECT id,label,title,description,image,link FROM projects WHERE published=1 ORDER BY sort_order,id').all()));
app.get('/api/settings', (req, res) => {
  const o = {}; db.prepare('SELECT key,value FROM settings').all().forEach(r => { o[r.key] = r.value; }); res.json(o);
});

app.post('/api/enroll', enrollLimiter, (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true, status: 'pending', id: 0, ref: '—', title: '' }); // honeypot: bots fill hidden field
  const kind = oneOf(b.kind, 'Type', ['program', 'event']);
  let target;
  if (kind === 'program') target = db.prepare('SELECT * FROM programs WHERE slug=? AND published=1').get(str(b.ref, 'Program', 150));
  else target = db.prepare('SELECT * FROM events WHERE id=? AND published=1').get(int(b.ref, 'Event', 1, 1e9));
  if (!target) throw bad('That program or event was not found', 404);
  const st = kind === 'program' ? statusOf(target.intake_start, target.intake_end, TZ_TODAY()) : statusOf(target.start, target.end, TZ_TODAY());
  if (!target.enrollment_open || st === 'past') throw bad('Enrollment is closed for this ' + kind, 409);

  const name = str(b.name, 'Full name', 120, { req: true });
  if (name.length < 2) throw bad('Please enter your full name');
  const email = str(b.email, 'Email', 200, { req: true }).toLowerCase();
  if (!EMAIL.test(email)) throw bad('Please enter a valid email address');
  const phone = str(b.phone, 'Phone', 20, { req: true });
  if (!PHONE.test(phone)) throw bad('Please enter a valid phone number');
  if (b.consent !== true) throw bad('Please tick the consent box to continue');
  const rec = {
    profession: str(b.profession, 'Profession', 100), license_no: str(b.license_no, 'Registration number', 60),
    organization: str(b.organization, 'Organization', 150), city: str(b.city, 'City', 100), message: str(b.message, 'Message', 1500)
  };
  const dup = db.prepare("SELECT id FROM enrollments WHERE kind=? AND ref_id=? AND lower(email)=? AND status!='cancelled'").get(kind, target.id, email);
  if (dup) throw bad('This email is already enrolled (reference ' + refNo(dup.id) + ').', 409);

  const tx = db.transaction(() => {
    const c = counts(kind, target.id);
    const status = target.capacity > 0 && c.active >= target.capacity ? 'waitlisted' : 'pending';
    const info = db.prepare(`INSERT INTO enrollments(kind,ref_id,ref_title,name,email,phone,profession,license_no,organization,city,message,status)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(kind, target.id, target.title, name, email, phone, rec.profession, rec.license_no, rec.organization, rec.city, rec.message, status);
    return { id: info.lastInsertRowid, status };
  });
  const r = tx();
  res.status(201).json({ ok: true, id: r.id, ref: refNo(r.id), status: r.status, title: target.title });
});

app.post('/api/contact', contactLimiter, (req, res) => {
  const b = req.body || {};
  if (b.website) return res.json({ ok: true });
  const name = str(b.name, 'Name', 120, { req: true });
  const email = str(b.email, 'Email', 200, { req: true }).toLowerCase();
  if (!EMAIL.test(email)) throw bad('Please enter a valid email address');
  const phone = str(b.phone, 'Phone', 20); if (phone && !PHONE.test(phone)) throw bad('Please enter a valid phone number');
  const message = str(b.message, 'Message', 3000, { req: true });
  if (message.length < 10) throw bad('Please write a little more in your message');
  db.prepare('INSERT INTO messages(name,email,phone,subject,message) VALUES(?,?,?,?,?)').run(name, email, phone, str(b.subject, 'Subject', 200), message);
  res.status(201).json({ ok: true });
});

/* ---------- admin API ---------- */
const admin = express.Router();
admin.use(requireAuth);

for (const [name, res_] of Object.entries(RES)) {
  const view = name === 'programs' ? r => programView(r, { admin: true }) : name === 'events' ? r => eventView(r, { admin: true }) : r => r;
  admin.get('/' + name, (req, res) => res.json(db.prepare(`SELECT * FROM ${res_.table} ORDER BY ${res_.order}`).all().map(view)));
  admin.get('/' + name + '/:id', (req, res) => {
    const r = db.prepare(`SELECT * FROM ${res_.table} WHERE id=?`).get(req.params.id);
    if (!r) throw bad('Not found', 404); res.json(view(r));
  });
  admin.post('/' + name, (req, res) => {
    const d = clean(res_, req.body || {});
    if (name === 'programs') { // make the slug unique
      let s = d.slug, n = 2; while (db.prepare('SELECT 1 FROM programs WHERE slug=?').get(s)) s = d.slug + '-' + n++; d.slug = s;
    }
    const cols = Object.keys(d);
    const info = db.prepare(`INSERT INTO ${res_.table}(${cols.join(',')}) VALUES(${cols.map(c => '@' + c).join(',')})`).run(d);
    res.status(201).json(view(db.prepare(`SELECT * FROM ${res_.table} WHERE id=?`).get(info.lastInsertRowid)));
  });
  admin.put('/' + name + '/:id', (req, res) => {
    const cur = db.prepare(`SELECT * FROM ${res_.table} WHERE id=?`).get(req.params.id);
    if (!cur) throw bad('Not found', 404);
    const d = clean(res_, req.body || {}, { partial: true });
    if (name === 'programs' && d.slug && d.slug !== cur.slug && db.prepare('SELECT 1 FROM programs WHERE slug=? AND id!=?').get(d.slug, cur.id)) throw bad('Another program already uses that slug');
    const cols = Object.keys(d);
    if (cols.length) db.prepare(`UPDATE ${res_.table} SET ${cols.map(c => c + '=@' + c).join(',')} WHERE id=@__id`).run({ ...d, __id: cur.id });
    res.json(view(db.prepare(`SELECT * FROM ${res_.table} WHERE id=?`).get(cur.id)));
  });
  admin.delete('/' + name + '/:id', (req, res) => {
    const r = db.prepare(`DELETE FROM ${res_.table} WHERE id=?`).run(req.params.id);
    if (!r.changes) throw bad('Not found', 404); res.json({ ok: true });
  });
}

/* enrollments */
function enrollQuery(q) {
  const w = [], p = [];
  if (q.kind === 'program' || q.kind === 'event') { w.push('kind=?'); p.push(q.kind); }
  if (q.ref && /^\d+$/.test(q.ref)) { w.push('ref_id=?'); p.push(Number(q.ref)); }
  if (['pending', 'confirmed', 'waitlisted', 'cancelled'].includes(q.status)) { w.push('status=?'); p.push(q.status); }
  if (q.q) { const like = '%' + String(q.q).slice(0, 80).replace(/[%_]/g, '') + '%'; w.push('(name LIKE ? OR email LIKE ? OR phone LIKE ? OR ref_title LIKE ?)'); p.push(like, like, like, like); }
  return { where: w.length ? 'WHERE ' + w.join(' AND ') : '', params: p };
}
admin.get('/enrollments', (req, res) => {
  const { where, params } = enrollQuery(req.query);
  const limit = Math.min(500, Number(req.query.limit) || 200);
  const rows = db.prepare(`SELECT * FROM enrollments ${where} ORDER BY id DESC LIMIT ${limit}`).all(...params).map(r => ({ ...r, ref: refNo(r.id) }));
  const total = db.prepare(`SELECT COUNT(*) c FROM enrollments ${where}`).get(...params).c;
  res.json({ total, rows });
});
admin.get('/enrollments.csv', (req, res) => {
  const { where, params } = enrollQuery(req.query);
  const rows = db.prepare(`SELECT * FROM enrollments ${where} ORDER BY id DESC`).all(...params);
  const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  const head = ['Reference', 'Type', 'Program/Event', 'Name', 'Email', 'Phone', 'Profession', 'Registration no.', 'Organization', 'City', 'Message', 'Status', 'Notes', 'Enrolled at'];
  const lines = [head.map(cell).join(',')].concat(rows.map(r => [refNo(r.id), r.kind, r.ref_title, r.name, r.email, r.phone, r.profession, r.license_no, r.organization, r.city, r.message, r.status, r.notes, r.created_at].map(cell).join(',')));
  res.set({ 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="aagd-enrollments-' + TZ_TODAY() + '.csv"' });
  res.send('\ufeff' + lines.join('\r\n'));
});
admin.put('/enrollments/:id', (req, res) => {
  const cur = db.prepare('SELECT * FROM enrollments WHERE id=?').get(req.params.id);
  if (!cur) throw bad('Not found', 404);
  const d = {};
  if ('status' in req.body) d.status = oneOf(req.body.status, 'Status', ['pending', 'confirmed', 'waitlisted', 'cancelled']);
  if ('notes' in req.body) d.notes = str(req.body.notes, 'Notes', 1500);
  for (const k of ['name', 'email', 'phone', 'profession', 'license_no', 'organization', 'city']) if (k in req.body) d[k] = str(req.body[k], k, 200, { req: ['name', 'email', 'phone'].includes(k) });
  if (d.email && !EMAIL.test(d.email)) throw bad('Invalid email');
  const cols = Object.keys(d);
  if (cols.length) db.prepare(`UPDATE enrollments SET ${cols.map(c => c + '=@' + c).join(',')} WHERE id=@__id`).run({ ...d, __id: cur.id });
  res.json({ ...db.prepare('SELECT * FROM enrollments WHERE id=?').get(cur.id), ref: refNo(cur.id) });
});
admin.delete('/enrollments/:id', (req, res) => {
  const r = db.prepare('DELETE FROM enrollments WHERE id=?').run(req.params.id);
  if (!r.changes) throw bad('Not found', 404); res.json({ ok: true });
});

/* messages */
admin.get('/messages', (req, res) => {
  const s = ['new', 'read', 'archived'].includes(req.query.status) ? req.query.status : null;
  res.json(db.prepare(`SELECT * FROM messages ${s ? 'WHERE status=?' : ''} ORDER BY id DESC LIMIT 500`).all(...(s ? [s] : [])));
});
admin.put('/messages/:id', (req, res) => {
  const status = oneOf(req.body.status, 'Status', ['new', 'read', 'archived']);
  const r = db.prepare('UPDATE messages SET status=? WHERE id=?').run(status, req.params.id);
  if (!r.changes) throw bad('Not found', 404); res.json({ ok: true });
});
admin.delete('/messages/:id', (req, res) => {
  const r = db.prepare('DELETE FROM messages WHERE id=?').run(req.params.id);
  if (!r.changes) throw bad('Not found', 404); res.json({ ok: true });
});

/* settings */
const SETTING_KEYS = { address: 300, phone: 60, email: 200, hours: 200, map_url: 500, facebook: 300, instagram: 300, linkedin: 300 };
admin.get('/settings', (req, res) => { const o = {}; db.prepare('SELECT key,value FROM settings').all().forEach(r => { o[r.key] = r.value; }); res.json(o); });
admin.put('/settings', (req, res) => {
  const up = db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value');
  db.transaction(() => {
    for (const [k, max] of Object.entries(SETTING_KEYS)) if (k in req.body) {
      let v = str(req.body[k], k, max);
      if (['map_url', 'facebook', 'instagram', 'linkedin'].includes(k) && v) v = url(v, k, { web: true });
      up.run(k, v);
    }
  })();
  const o = {}; db.prepare('SELECT key,value FROM settings').all().forEach(r => { o[r.key] = r.value; }); res.json(o);
});

/* dashboard */
admin.get('/stats', (req, res) => {
  const today = TZ_TODAY();
  const one = (sql, ...p) => db.prepare(sql).get(...p).c;
  const programs = db.prepare('SELECT * FROM programs ORDER BY kind DESC, sort_order').all().map(r => programView(r, { admin: true }));
  const events = db.prepare('SELECT * FROM events ORDER BY start').all().map(r => eventView(r, { admin: true }));
  const live = [
    ...programs.filter(p => p.published && (p.status === 'ongoing' || p.status === 'upcoming' || (p.status === 'open' && p.enrollment_open && p.counts.active > 0))).map(p => ({ kind: 'program', id: p.id, title: p.title, sub: p.kind === 'clinical' ? 'Clinical program' : 'Practice program', status: p.status, start: p.intake_start, end: p.intake_end, capacity: p.capacity, counts: p.counts, open: !!p.enrollment_open })),
    ...events.filter(e => e.published && e.status !== 'past').map(e => ({ kind: 'event', id: e.id, title: e.title, sub: e.type, status: e.status, start: e.start, end: e.end, capacity: e.capacity, counts: e.counts, open: !!e.enrollment_open }))
  ].sort((a, b) => (a.status === 'ongoing' ? 0 : 1) - (b.status === 'ongoing' ? 0 : 1) || (a.start || '9').localeCompare(b.start || '9'));
  const byItem = db.prepare(`SELECT kind, ref_id, ref_title title, COUNT(*) c FROM enrollments WHERE status!='cancelled' GROUP BY kind, ref_id ORDER BY c DESC LIMIT 8`).all();
  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(); d.setDate(d.getDate() - i); days.push(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kathmandu' }).format(d)); }
  const perDay = {}; db.prepare("SELECT date(created_at) d, COUNT(*) c FROM enrollments WHERE created_at >= date('now','-15 day') GROUP BY d").all().forEach(r => { perDay[r.d] = r.c; });
  res.json({
    today,
    counts: {
      programs: programs.length, programsPublished: programs.filter(p => p.published).length,
      events: events.length, activeEvents: events.filter(e => e.published && e.status !== 'past').length,
      ongoing: live.filter(x => x.status === 'ongoing').length, upcoming: live.filter(x => x.status === 'upcoming').length,
      mentors: one('SELECT COUNT(*) c FROM mentors'), projects: one('SELECT COUNT(*) c FROM projects'),
      enrollments: one('SELECT COUNT(*) c FROM enrollments'), pending: one("SELECT COUNT(*) c FROM enrollments WHERE status='pending'"),
      confirmed: one("SELECT COUNT(*) c FROM enrollments WHERE status='confirmed'"), waitlisted: one("SELECT COUNT(*) c FROM enrollments WHERE status='waitlisted'"),
      cancelled: one("SELECT COUNT(*) c FROM enrollments WHERE status='cancelled'"), newMessages: one("SELECT COUNT(*) c FROM messages WHERE status='new'")
    },
    live, byItem, daily: days.map(d => ({ date: d, count: perDay[d] || 0 })),
    recent: db.prepare('SELECT * FROM enrollments ORDER BY id DESC LIMIT 8').all().map(r => ({ ...r, ref: refNo(r.id) }))
  });
});

/* image upload */
const MIME = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOADS, filename: (req, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + '.' + MIME[f.mimetype]) }),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => MIME[f.mimetype] ? cb(null, true) : cb(bad('Only JPG, PNG, WebP or GIF images are allowed'))
});
const SIG = { jpg: b => b[0] === 0xff && b[1] === 0xd8, png: b => b.slice(0, 4).toString('hex') === '89504e47', gif: b => b.slice(0, 3).toString() === 'GIF', webp: b => b.slice(0, 4).toString() === 'RIFF' && b.slice(8, 12).toString() === 'WEBP' };
admin.post('/upload', upload.single('image'), (req, res) => {
  if (!req.file) throw bad('Choose an image to upload');
  const ext = path.extname(req.file.filename).slice(1);
  const head = fs.readFileSync(req.file.path).subarray(0, 12);
  if (!SIG[ext](head)) { fs.unlinkSync(req.file.path); throw bad('That file is not a valid image'); }
  res.status(201).json({ url: 'uploads/' + req.file.filename });
});
/* document upload for "Downloads & materials" */
const FILE_DIR = path.join(UPLOADS, 'files');
fs.mkdirSync(FILE_DIR, { recursive: true });
const DOC_EXT = { '.pdf': 'pdf', '.doc': 'ole', '.ppt': 'ole', '.xls': 'ole', '.docx': 'zip', '.pptx': 'zip', '.xlsx': 'zip' };
const docUpload = multer({
  storage: multer.diskStorage({ destination: FILE_DIR, filename: (req, f, cb) => cb(null, crypto.randomBytes(10).toString('hex') + path.extname(f.originalname).toLowerCase()) }),
  limits: { fileSize: 15 * 1024 * 1024, files: 1 },
  fileFilter: (req, f, cb) => DOC_EXT[path.extname(f.originalname).toLowerCase()] ? cb(null, true) : cb(bad('Allowed files: PDF, Word, PowerPoint or Excel'))
});
const DOC_SIG = { pdf: b => b.slice(0, 4).toString() === '%PDF', zip: b => b[0] === 0x50 && b[1] === 0x4b, ole: b => b.slice(0, 4).toString('hex') === 'd0cf11e0' };
admin.post('/upload-file', docUpload.single('file'), (req, res) => {
  if (!req.file) throw bad('Choose a file to upload');
  const kind = DOC_EXT[path.extname(req.file.filename).toLowerCase()];
  if (!DOC_SIG[kind](fs.readFileSync(req.file.path).subarray(0, 8))) { fs.unlinkSync(req.file.path); throw bad('That file does not look like a valid document'); }
  const ext = path.extname(req.file.filename).slice(1).toUpperCase();
  res.status(201).json({ url: 'uploads/files/' + req.file.filename, type: ext, name: req.file.originalname.replace(/\.[^.]+$/, '').slice(0, 120) });
});
app.use('/api/admin', admin);
app.use('/api', (req, res, next) => next(bad('Not found', 404)));

/* ---------- admin pages (password first) ---------- */
const sendFile = (res, f) => res.sendFile(path.join(__dirname, f), { headers: { 'Cache-Control': 'no-store' } });
app.get('/admin/login', (req, res) => readAuth(req) ? res.redirect('/admin') : sendFile(res, 'public-admin/login.html'));
app.get('/admin-login.js', (req, res) => sendFile(res, 'public-admin/login.js'));
app.get('/admin-style.css', (req, res) => sendFile(res, 'public-admin/admin.css'));
app.get(['/admin', '/admin/'], (req, res) => readAuth(req) ? sendFile(res, 'private-admin/index.html') : res.redirect('/admin/login'));
app.get('/admin/admin.js', (req, res) => readAuth(req) ? sendFile(res, 'private-admin/admin.js') : res.status(401).end());
app.use('/admin', (req, res) => res.redirect('/admin'));

/* ---------- public site ---------- */
app.use(express.static(PUBLIC, { dotfiles: 'ignore', extensions: ['html'], setHeaders: (res, f) => { if (f.endsWith('.html')) res.set('Cache-Control', 'no-cache'); } }));
app.use((req, res) => res.status(404).sendFile(path.join(PUBLIC, 'index.html')));

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) err = bad(err.code === 'LIMIT_FILE_SIZE' ? 'Image is too large (max 3 MB)' : 'Upload failed');
  if (err.type === 'entity.parse.failed' || err instanceof SyntaxError) err = bad('Invalid request');
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  if (req.path.startsWith('/api')) return res.status(status).json({ error: status >= 500 ? 'Something went wrong. Please try again.' : err.message });
  res.status(status).send(status >= 500 ? 'Server error' : err.message);
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`AAGD site running at http://localhost:${PORT}   (admin: /admin)`);
    if (!db.prepare('SELECT 1 FROM admins LIMIT 1').get()) console.log('\n  No admin account yet. Create one with:  npm run create-admin\n');
  });
}
module.exports = app;