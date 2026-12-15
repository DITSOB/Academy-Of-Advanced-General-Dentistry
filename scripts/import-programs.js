'use strict';
/* Updates the eight clinical programs in an existing database with the details from the
   "AAGD Clinical Skill Training Programmes" page. Safe to run more than once.
     npm run import-programs            (asks first)
     npm run import-programs -- --yes   (no question)
   Enrollments stay attached to their program. Images, published/enrollment switches and intake dates are not touched. */
const readline = require('readline');
const { db } = require('../db');
const { CLINICAL, OLD_SLUG } = require('../data-seed/programs');

const J = JSON.stringify;
function run() {
  const find = db.prepare("SELECT * FROM programs WHERE kind='clinical' AND slug IN (?,?) ORDER BY (slug=?) DESC LIMIT 1");
  const taken = db.prepare('SELECT 1 FROM programs WHERE slug=? AND id!=?');
  const upd = db.prepare(`UPDATE programs SET slug=@slug,title=@title,subtitle=@subtitle,overview=@overview,heading=@heading,quote=@quote,items=@items,
    objectives=@objectives,skills=@skills,handson=@handson,cases=@cases,method=@method,duration=@duration,mode=@mode,schedule=@schedule,
    certificate=@certificate,certificate_note=@certificate_note,capacity=@capacity,batch_note=@batch_note,sort_order=@sort_order WHERE id=@id`);
  const ins = db.prepare(`INSERT INTO programs(slug,kind,title,subtitle,overview,heading,quote,items,objectives,skills,handson,cases,method,duration,mode,schedule,certificate,certificate_note,capacity,batch_note,sort_order)
    VALUES(@slug,'clinical',@title,@subtitle,@overview,@heading,@quote,@items,@objectives,@skills,@handson,@cases,@method,@duration,@mode,@schedule,@certificate,@certificate_note,@capacity,@batch_note,@sort_order)`);
  let updated = 0, created = 0; const used = new Set();
  db.transaction(() => {
    for (const p of CLINICAL) {
      const d = { ...p, items: J(p.items), objectives: J(p.objectives), skills: J(p.skills), handson: J(p.handson), cases: J(p.cases) };
      delete d.key; delete d.kind;
      const row = find.get(p.slug, OLD_SLUG[p.key], p.slug);
      if (row) {
        let slug = p.slug, n = 2; while (taken.get(slug, row.id)) slug = p.slug + '-' + n++;
        upd.run({ ...d, slug, id: row.id }); used.add(row.id); updated++; console.log('  updated  ' + p.title);
      } else { let slug = p.slug, n = 2; while (db.prepare('SELECT 1 FROM programs WHERE slug=?').get(slug)) slug = p.slug + '-' + n++;
        ins.run({ ...d, slug }); created++; console.log('  created  ' + p.title); }
    }
  })();
  const others = db.prepare("SELECT title FROM programs WHERE kind='clinical'").all().length - CLINICAL.length;
  console.log(`\nDone: ${updated} updated, ${created} created.` + (others > 0 ? ` ${others} other clinical program(s) were left as they are.` : ''));
}
if (process.argv.includes('--yes')) run();
else {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  rl.question('This overwrites the title, description, curriculum, details and seat limit of the 8 clinical programs with the new page content.\nContinue? (y/N) ', a => { rl.close(); if (/^y/i.test(a)) run(); else console.log('Cancelled.'); });
}