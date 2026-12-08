'use strict';
/* Create an admin account, or reset a password:  npm run create-admin
   The password is hashed with bcrypt (cost 12) before it is stored. The plain password is never saved. */
const readline = require('readline');
const bcrypt = require('bcryptjs');
const { db } = require('../db');

function ask(q, hidden) {
  return new Promise(resolve => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    if (hidden) { rl._writeToOutput = s => { if (s.includes(q)) rl.output.write(s); else rl.output.write('*'); }; }
    rl.question(q, a => { rl.close(); if (hidden) console.log(); resolve(a); });
  });
}
(async () => {
  const username = (process.env.ADMIN_USER || await ask('Admin username: ')).trim();
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) { console.error('Username must be 3-40 letters, numbers, dots, dashes or underscores.'); process.exit(1); }
  const password = process.env.ADMIN_PASS || await ask('Password (min 10 characters): ', true);
  if (password.length < 10) { console.error('Password must be at least 10 characters.'); process.exit(1); }
  if (!process.env.ADMIN_PASS) { const again = await ask('Repeat password: ', true); if (again !== password) { console.error('Passwords do not match.'); process.exit(1); } }
  const hash = await bcrypt.hash(password, 12);
  const row = db.prepare('SELECT id FROM admins WHERE username=? COLLATE NOCASE').get(username);
  if (row) { db.prepare('UPDATE admins SET password_hash=? WHERE id=?').run(hash, row.id); console.log(`Password updated for "${username}".`); }
  else { db.prepare('INSERT INTO admins(username,password_hash) VALUES(?,?)').run(username, hash); console.log(`Admin "${username}" created.`); }
})();
