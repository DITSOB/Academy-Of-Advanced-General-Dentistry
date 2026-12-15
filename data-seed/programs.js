'use strict';
/* Clinical programs from "AAGD Clinical Skill Training Programmes". Used for first-run seeding and by `npm run import-programs`. */
const P = require('./sushil-programs.json');
const slugOf = t => String(t).toLowerCase().replace(/™/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* The eight programs that were on the site before, mapped (by slug) to the matching program on the new page */
const OLD_SLUG = {
  ionic: 'guided-gum-therapy', digiplan: 'digiplan', resto: 'micd-resto', bite: 'bite-balance-therapy',
  smile: 'smile-makeup-therapy', biofirst: 'biofirst-implant-dentistry', rehab: 'micd-rehab', braces: 'gp-orthoalign-program'
};

function toProgram(p, i) {
  return {
    key: p.id, slug: slugOf(p.name), kind: 'clinical', title: p.name, subtitle: p.sub, overview: p.intro, heading: '', quote: p.quote,
    items: p.lv.map(l => [l.t, [l.k, l.f].filter(Boolean).join(' · '), 'Duration: ' + l.d, l.p.join('; ')]),
    objectives: p.obj, skills: p.sk, handson: p.ho, cases: p.cases, method: p.me,
    duration: p.dur, mode: 'In-person · hands-on workshop', schedule: p.meta.join(' · '),
    certificate: p.ce, certificate_note: p.cn, capacity: parseInt(p.batch, 10) || 0, batch_note: p.bn, sort_order: i + 1
  };
}
module.exports = { CLINICAL: P.map(toProgram), OLD_SLUG };
