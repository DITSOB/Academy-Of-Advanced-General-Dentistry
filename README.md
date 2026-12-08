# AAGD website with admin panel

Your static site, now backed by a small Node.js server and a SQLite database. Content (programs, events, mentors,
projects, contact details) is managed from `/admin`. Visitors can enroll in programs and events and send messages;
the admin sees everything in one place.

## 1. What you need
- Node.js 18 or newer (https://nodejs.org)

## 2. Put your own files in place
This package contains your pages, `script.js` and `css/styles.css`. Copy these from your existing site into **`public/`**
(they were not part of the upload):

- `aagd-logo.png`
- the `assets/` folder (your photos)
- `css/pages.css`

Your uploaded `css/styles.css` is already included, unchanged. `css/dynamic.css` is new (enrollment pop-up styling).

## 3. Install and start
```bash
npm install
cp .env.example .env          # then edit .env (see below)
npm run create-admin          # asks for a username and password
npm start                     # http://localhost:3000   admin: http://localhost:3000/admin
```
The first start creates `data/aagd.db` and fills it with the programs and mentors that used to be hard-coded in
`script.js` (plus three sample events, which you can delete).

`.npmrc` in this folder turns off install scripts so `npm install` never needs a C++ compiler; the database library ships ready-made binaries for Windows, macOS and Linux.

### The admin password
- `npm run create-admin` hashes your password with **bcrypt (cost 12)** and stores only the hash. The plain password is never saved or logged.
- Run it again with the same username to reset a forgotten password.
- Passwords need at least 10 characters. You can change yours later in **Admin > Settings**.
- There is no default account. Until you create one, nobody can sign in.

### .env settings
| Variable | Meaning |
|---|---|
| `PORT` | Port to listen on (default 3000) |
| `NODE_ENV` | Set to `production` on your live server |
| `JWT_SECRET` | Long random string that signs login cookies. Required in production. Generate with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"` |
| `TRUST_PROXY` | Set to `1` when behind nginx, Caddy, Cloudflare or another proxy |

## 4. How it works
| Page | What changed |
|---|---|
| Programs, Home (programs + events), Program detail | Loaded from the database. **Enroll now** button on every program page opens the enrollment form. Seats left and intake dates are live. |
| Events (and Home "Upcoming & Ongoing") | Loaded from the database, filters still work. Events with enrollment switched on get an **Enroll** button and a seats-left line. |
| Mentors, Projects | Loaded from the database (name, role, bio, photo). |
| Contact | Address, phone, email, hours, map and social links come from **Admin > Settings**. The new message form saves into **Admin > Messages**. |
| Home hero numbers | "Eight hands-on programs" etc. now count the real published programs. |
| About, Continuum, Living Cases | Unchanged (static text). |

### Admin panel (`/admin`)
- **Dashboard**: ongoing and upcoming programs/events with enrolled count and seat bar, awaiting-confirmation and waitlist counts, most-enrolled list, 14-day enrollment chart, recent enrollments.
- **Enrollments**: search, filter by program/event and status, change status inline (pending / confirmed / waitlisted / cancelled), internal notes, delete, **Export CSV**.
- **Programs, Events, Mentors, Projects**: add, edit, delete, show/hide, reorder, upload images. Programs have intake dates, seat limit and an "enrollment open" switch.
- **Messages**: read, archive, reply by email, delete.
- **Settings**: contact details and password change.

### Enrollment rules
- New enrollments start as **pending**; you confirm them in the admin.
- When a program/event has a seat limit and it is full, new people are added as **waitlisted** automatically. Pending and confirmed enrollments use up seats; cancelled ones free them.
- A program or event with dates stops accepting enrollment once its end date has passed.
- The same email cannot enroll twice in the same item.
- "Ongoing / upcoming / past" is worked out from the dates (Nepal time). Programs without dates are "always open".

## 5. Security built in
- bcrypt-hashed password, login cookie is `HttpOnly`, `SameSite=Strict` (and `Secure` in production), expires after 8 hours.
- Login is rate limited (8 wrong attempts per 15 minutes per IP). Enrollment and contact forms are rate limited too, with a hidden honeypot field against bots.
- Every admin request needs the signed cookie, a same-origin check and a custom header (CSRF protection).
- All input is validated on the server; links must be http(s) or site paths; uploads are limited to JPG/PNG/WebP/GIF under 3 MB and checked by file signature.
- The admin pages themselves are only served to signed-in users. Content Security Policy and other headers are set with Helmet.
- Admin and enrollment text is always inserted as plain text, so it cannot run scripts.

## 6. Going live
1. Use a server with Node 18+, run `npm install --omit=dev`, set `NODE_ENV=production`, `JWT_SECRET`, `TRUST_PROXY=1`.
2. Put it behind HTTPS (Caddy or nginx with Let's Encrypt) and keep it running with a process manager such as `pm2 start server.js --name aagd`.
3. **Back up `data/aagd.db` and `public/uploads/` regularly.** They hold all enrollments and content.
4. Enrollments and messages are stored for the admin to read. The server does not send emails. If you want automatic confirmation emails later, that is a small addition (SMTP with nodemailer).

## 7. Files
```
server.js            API, login, admin pages, static hosting
db.js                database tables and first-run content
scripts/create-admin.js
public/              the website (HTML, script.js, css/, plus your assets)
private-admin/       admin dashboard (only served after sign-in)
public-admin/        sign-in page
data/                database (created automatically, not in version control)
```
