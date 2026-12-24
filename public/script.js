/* AAGD shared script: loads content from the API, renders it, enrollment pop-up, nav, theme, reveal. Safe on every page. */
let programs=[],practicePrograms=[],events=[],mentors=[],projects=[],settings={},loadError=null;
const API=(path,opts)=>fetch("/api"+path,opts).then(async r=>{const j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||"Request failed"),{status:r.status});return j});

const $=id=>document.getElementById(id);
const icons=()=>{if(window.lucide)lucide.createIcons()};
let refreshReveal=()=>{};

/* ---------- Enrollment pop-up (programs and events) ---------- */
let enrollDlg=null;
function enrollButton(o){
  const b=document.createElement("button");b.type="button";
  b.className="button button-primary enroll-btn"+(o.small?" small":"");
  if(!o.open){b.textContent="Enrollment closed";b.disabled=true;b.classList.add("is-closed");return b}
  b.textContent=o.full?"Join the waitlist":"Enroll now";
  b.addEventListener("click",()=>openEnroll(o));
  return b;
}
function buildEnrollDialog(){
  const d=document.createElement("dialog");d.className="enroll-dialog";d.setAttribute("aria-labelledby","en-title");
  d.innerHTML=`<button type="button" class="enroll-close" aria-label="Close enrollment form"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg></button>
  <div class="enroll-form-wrap">
    <span class="eyebrow">Enrollment</span><h2 id="en-title"></h2><p class="enroll-sub" id="en-sub"></p>
    <form id="en-form" novalidate>
      <input type="text" name="website" class="hp-field" tabindex="-1" autocomplete="off" aria-hidden="true">
      <div class="en-grid">
        <label class="en-full"><span>Full name *</span><input name="name" autocomplete="name" required maxlength="120"></label>
        <label><span>Email *</span><input name="email" type="email" autocomplete="email" required maxlength="200"></label>
        <label><span>Phone *</span><input name="phone" type="tel" autocomplete="tel" required maxlength="20"></label>
        <label><span>Profession</span><select name="profession"><option value="">Select</option><option>Dentist</option><option>Dental specialist</option><option>Dental student / intern</option><option>Dental hygienist / assistant</option><option>Dental technician</option><option>Other</option></select></label>
        <label><span>NDC / NMC registration no.</span><input name="license_no" maxlength="60"></label>
        <label><span>Clinic / organization</span><input name="organization" autocomplete="organization" maxlength="150"></label>
        <label><span>City</span><input name="city" autocomplete="address-level2" maxlength="100"></label>
        <label class="en-full"><span>Message (optional)</span><textarea name="message" rows="3" maxlength="1500" placeholder="Anything we should know?"></textarea></label>
      </div>
      <label class="en-consent"><input type="checkbox" name="consent" required><span>I agree to AAGD using these details to process my enrollment and contact me about it. *</span></label>
      <p class="enroll-msg" id="en-msg" role="alert" aria-live="polite"></p>
      <button class="button button-primary enroll-submit" type="submit">Submit enrollment</button>
    </form>
    <div class="enroll-done" id="en-done" hidden><h3 id="en-done-title"></h3><p id="en-done-text"></p><p class="enroll-ref" id="en-ref"></p><button type="button" class="button button-outline enroll-close-2">Close</button></div>
  </div>`;
  document.body.append(d);
  const close=()=>d.close();
  d.querySelector(".enroll-close").onclick=close;d.querySelector(".enroll-close-2").onclick=close;
  d.addEventListener("click",e=>{if(e.target===d)close()});
  d.querySelector("#en-form").addEventListener("submit",async e=>{
    e.preventDefault();
    const f=e.target,msg=d.querySelector("#en-msg"),btn=f.querySelector(".enroll-submit");
    const say=t=>{msg.textContent=t};
    if(!f.checkValidity()){f.reportValidity();say("Please complete the required fields and tick the consent box.");return}
    const data=Object.fromEntries(new FormData(f));data.consent=f.elements.consent.checked;data.kind=d.dataset.kind;data.ref=d.dataset.ref;
    btn.disabled=true;say("Submitting…");
    try{
      const r=await API("/enroll",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data)});
      const wait=r.status==="waitlisted";
      d.querySelector("#en-done-title").textContent=wait?"You are on the waitlist":"Thank you, your enrollment is received";
      d.querySelector("#en-done-text").textContent=(wait?"This one is full right now, so we have added you to the waitlist and will contact you if a seat opens. ":"Our team will review it and contact you on "+data.email+" to confirm your seat. ")+"Please keep your reference number.";
      d.querySelector("#en-ref").textContent="Reference: "+r.ref;
      f.hidden=true;d.querySelector("#en-done").hidden=false;
      d.querySelector(".enroll-form-wrap>.eyebrow").hidden=true;
    }catch(err){say(err.message)}finally{btn.disabled=false}
  });
  return d;
}
function openEnroll(o){
  enrollDlg=enrollDlg||buildEnrollDialog();
  const d=enrollDlg,f=d.querySelector("#en-form");
  d.dataset.kind=o.kind;d.dataset.ref=o.ref;
  d.querySelector("#en-title").textContent=(o.full?"Join the waitlist: ":"Enroll in ")+o.title;
  d.querySelector("#en-sub").textContent=o.full?"All seats are taken, but you can join the waitlist.":"Fill in your details and our team will confirm your seat.";
  f.reset();f.hidden=false;d.querySelector("#en-done").hidden=true;d.querySelector(".enroll-form-wrap>.eyebrow").hidden=false;d.querySelector("#en-msg").textContent="";
  d.showModal();
  setTimeout(()=>f.querySelector("[name=name]").focus(),50);
}

/* ---------- Load content, then render the page ---------- */
async function boot(){
  const has=id=>!!document.getElementById(id);
  try{
    if(has("program-grid")||has("program-detail")||has("home-event-list")){const all=await API("/programs");programs=all.filter(p=>p.kind==="clinical");practicePrograms=all.filter(p=>p.kind==="practice")}
    if(has("event-list")||has("home-event-list"))events=await API("/events");
    if(has("mentor-grid"))mentors=await API("/mentors");
    if(has("project-list"))projects=await API("/projects");
    if(document.querySelector("[data-setting]"))settings=await API("/settings");
  }catch(err){loadError=err}
  if(loadError){
    ["program-grid","practice-grid","event-list","home-event-list","mentor-grid","project-list","program-detail"].forEach(id=>{
      const el=$(id);if(el){const p=document.createElement("p");p.className="soon load-error";p.textContent="We could not load this content right now. Please refresh the page or try again shortly.";el.replaceChildren(p)}});
    return;
  }
/* ---------- Programs: each card links to its own page ---------- */
const slug=t=>t.toLowerCase().replace(/™/g,"").replace(/&/g,"and").replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"");
const IMG={"digiplan":"dentist,computer","guided-gum-therapy":"dental,hygiene","micd-resto":"dentist,teeth","bite-balance-therapy":"dental,jaw","smile-makeup-therapy":"smile,teeth","biofirst-implant-dentistry":"dental,implant","micd-rehab":"dentist,patient","gp-orthoalign-program":"braces,orthodontic","dental-practice-management":"clinic,office","dental-communication-skills":"doctor,patient","dental-practice-economics":"business,finance","dental-innovation-and-entrepreneurship":"innovation,technology"};
/* Stand-in photos (keyword-based, from loremflickr.com). To use your own, add  image:"images/digiplan.jpg"  to a program above. */
const imgFor=(p,w,h)=>p.image||`https://loremflickr.com/${w}/${h}/${IMG[slug(p.title)]||"dentist"}?lock=${Object.keys(IMG).indexOf(slug(p.title))+1}`;
function programCard(p,i,icon,id,mini){
  const a=document.createElement("a");
  a.href="program.html?p="+(p.slug||slug(p.title));a.id=id+(i+1);a.className="program-card canva-card"+(mini?" mini":" reveal");
  a.setAttribute("aria-label","View "+p.title);
  a.innerHTML=`<span class="program-photo"><img alt="" loading="lazy"><span class="program-icon"><i data-lucide="${icon}"></i></span></span><strong></strong><span class="practice-card-subtitle"></span><span class="practice-card-preview"></span><span class="card-bottom"><span>View program</span><i data-lucide="arrow-up-right"></i></span>`;
  const im=a.querySelector("img");im.src=imgFor(p,600,360);im.onerror=()=>im.remove();
  a.querySelector("strong").textContent=p.title;
  if(mini){a.querySelector(".practice-card-subtitle").remove();a.querySelector(".practice-card-preview").remove()}
  else{a.querySelector(".practice-card-subtitle").textContent=p.subtitle;a.querySelector(".practice-card-preview").textContent=p.overview}
  return a;
}
const grid=$("program-grid");
const hs0=$("hero-stats");
if(hs0&&programs.length){const W=["No","One","Two","Three","Four","Five","Six","Seven","Eight","Nine","Ten","Eleven","Twelve"],w=n=>n<W.length?W[n]:n,pl_=(n,t)=>w(n)+" "+t+(n===1?"":"s");
  hs0.children[0].lastChild.textContent=pl_(programs.length,"hands-on program");hs0.children[1].lastChild.textContent=pl_(practicePrograms.length,"professional program")}
if(grid){
  programs.forEach((p,i)=>grid.appendChild(programCard(p,i,"activity","program-")));
  practicePrograms.forEach((p,i)=>$("practice-grid").appendChild(programCard(p,i,"briefcase-business","practice-program-")));
  const tabs=[$("clinical-tab"),$("practice-tab")];
  const setTab=(n,focus=true)=>{tabs.forEach((t,i)=>{t.setAttribute("aria-selected",String(i===n));t.tabIndex=i===n?0:-1});
    $("clinical-panel").hidden=n!==0;$("practice-panel").hidden=n!==1;if(focus)tabs[n].focus();refreshReveal()};
  tabs.forEach((t,i)=>{t.onclick=()=>setTab(i);t.onkeydown=e=>{if(e.key==="ArrowRight"||e.key==="ArrowLeft"){e.preventDefault();setTab(1-i)}}});
  if(new URLSearchParams(location.search).get("tab")==="practice")setTab(1,false);
}

/* ---------- program.html: one dedicated page per program (?p=slug) ---------- */
const TBA="To be announced";const DEFAULTS={duration:TBA,mode:TBA,schedule:TBA,fee:TBA,eligibility:TBA,certificate:TBA,intake:TBA,seats:TBA};
const detail=$("program-detail");
if(detail){
  const all=[...programs.map(p=>({...p,kind:"clinical"})),...practicePrograms.map(p=>({...p,kind:"practice"}))];
  const k=all.findIndex(p=>(p.slug||slug(p.title))===new URLSearchParams(location.search).get("p"));
  const mk=(tag,cls,txt)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(txt!=null)e.textContent=txt;return e};
  const link=(cls,href,html)=>{const a=mk("a",cls);a.href=href;a.innerHTML=html;return a};
  const p=all[k];
  if(!p){
    detail.append(mk("h1","program-title","Program not found"),link("program-back","programs.html",'<i data-lucide="arrow-left"></i>Back to all programs'));
  }else{
    const clinical=p.kind==="clinical",d=Object.fromEntries(Object.entries(DEFAULTS).map(([k,v])=>[k,(p.details&&p.details[k])||v]));
    document.title=p.title+" | AAGD";
    const head=mk("div","program-head");
    head.append(link("program-back",clinical?"programs.html":"programs.html?tab=practice",'<i data-lucide="arrow-left"></i>All programs'),
      mk("span","eyebrow",clinical?"Clinical skills program":"Practice skills program"),mk("h1","program-title",p.title),mk("p","program-sub",p.subtitle));
    const main=mk("div","program-main"),side=mk("aside","program-side"),block=h=>{const s=mk("section","program-block");s.append(mk("h2",null,h));return s};
    /* banner */
    const banner=mk("div","program-banner"),bi=document.createElement("img");
    bi.src=imgFor(p,1100,460);bi.alt=p.title;bi.onerror=()=>bi.remove();banner.append(bi);
    /* about */
    const about=block("About this course");about.append(mk("p","program-overview",p.overview));if(p.quote)about.append(mk("p","program-quote","\u201C"+p.quote+"\u201D"));
    /* curriculum (accordion) */
    const cur=block("Curriculum");
    (p.items&&p.items.length?p.items:(clinical?[]:p.modules.map(m=>[m,""]))).forEach((r,n)=>{
      const det=document.createElement("details"),sm=document.createElement("summary"),body=mk("div","mod-body");
      if(n===0)det.open=true;
      sm.append(mk("span","mod-no","Module "+(n+1)),mk("span","mod-name",r[0]));
      if(r[1])body.append(mk("p",null,r[1].charAt(0).toUpperCase()+r[1].slice(1)));
      if(r[2])body.append(mk("p","mod-meta",r[2]));if(r[3])body.append(mk("p","mod-meta","Topics: "+r[3]));
      det.append(sm,body);cur.append(det)});
    /* flyers & images (managed in Admin > Programs) */
    let fly=null;
    if(p.flyers&&p.flyers.length){
      fly=block("Flyers & images");const fg=mk("div","flyer-grid");
      p.flyers.forEach((f,n)=>{const t=mk("figure","flyer"),i=document.createElement("img");i.src=f;i.alt=p.title+" flyer "+(n+1);i.loading="lazy";i.onerror=()=>t.remove();t.append(i);fg.append(t)});
      fly.append(fg);
    }
    /* downloads & materials (managed in Admin > Programs) */
    let mat=null;
    if(p.materials&&p.materials.length){
      mat=block("Downloads & materials");const ml=mk("ul","material-list");
      p.materials.forEach(([t,ty,h])=>{
        const li=mk("li"),a=link("",h||"#",'<i data-lucide="file-text"></i><span class="mat-title"></span><span class="mat-type"></span><i data-lucide="download"></i>');
        a.querySelector(".mat-title").textContent=t;a.querySelector(".mat-type").textContent=ty;
        a.target="_blank";a.rel="noopener noreferrer";if(/^uploads\//.test(h||""))a.setAttribute("download","");
        li.append(a);ml.append(li)});
      mat.append(ml);
    }
    /* program details: objectives, skills, hands-on, case work, method, batch and certificate */
    const list=(h,arr,render)=>{if(!arr||!arr.length)return null;const s=block(h),ul=mk("ul","program-list");arr.forEach(x=>ul.append(render(x)));s.append(ul);return s};
    const li=t=>mk("li",null,t);
    const objB=list("Learning objectives",p.objectives,li),skB=list("Skills after training",p.skills,li);
    const hoB=list("Hands-on skills",p.handson,r=>{const e=mk("li");e.append(mk("span",null,r[0]));if(r[1])e.append(mk("span","ho-tag",r[1]));return e});
    const caB=list("Case work you will be able to do",p.cases,r=>{const e=mk("li");e.append(mk("strong",null,r[0]));if(r[1])e.append(document.createTextNode(" \u2014 "+r[1]));return e});
    if(p.method){const mp=mk("p","program-method");mp.append(mk("strong",null,"Training method. "),p.method);cur.append(mp)}
    let bcB=null;
    if(p.capacity>0||p.batch_note||p.certificate_note||(p.details&&p.details.certificate)){
      bcB=block("Batch and certification");
      if(p.capacity>0||p.batch_note){const bp=mk("p");if(p.capacity>0)bp.append(mk("strong",null,"Up to "+p.capacity+" trainees per batch. "));if(p.batch_note)bp.append(p.batch_note);bcB.append(bp)}
      if(p.details&&p.details.certificate){const cp=mk("p");cp.append(mk("strong",null,"Certificate: "),p.details.certificate);bcB.append(cp)}
      if(p.certificate_note)bcB.append(mk("p","program-method",p.certificate_note));
    }
    main.append(...[banner,about,objB,skB,caB,hoB,cur,bcB,fly,mat].filter(Boolean));
    /* sidebar: course details */
    const facts=mk("div","program-facts"),dl=mk("dl");
    facts.append(mk("h3",null,"Course details"));
    [["Duration","duration"],["Mode","mode"],["Schedule","schedule"],["Fee","fee"],["Eligibility","eligibility"],["Certificate","certificate"],["Next intake","intake"],["Seats","seats"]]
      .forEach(([l,key])=>dl.append(mk("dt",null,l),mk("dd",null,d[key])));
    facts.append(dl,enrollButton({kind:"program",ref:p.slug,title:p.title,open:p.enrollOpen,full:p.full}),link("button button-outline","contact.html",'Enquire about this course<i data-lucide="mail"></i>'));
    side.append(facts);
    const layout=mk("div","program-layout");layout.append(main,side);
    /* all programs of the same kind: one scrollable row with arrow buttons */
    const same=all.filter(x=>x.kind===p.kind),more=mk("div","program-more"),mhead=mk("div","program-more-head"),
      track=mk("div","program-track"),btns=mk("div","scroll-btns"),bPrev=mk("button","scroll-btn"),bNext=mk("button","scroll-btn");
    bPrev.type=bNext.type="button";
    bPrev.setAttribute("aria-label","Scroll programs left");bNext.setAttribute("aria-label","Scroll programs right");
    bPrev.innerHTML='<i data-lucide="chevron-left"></i>';bNext.innerHTML='<i data-lucide="chevron-right"></i>';
    btns.append(bPrev,bNext);
    mhead.append(mk("h2",null,clinical?"All clinical skills programs":"All practice skills programs"),btns);
    track.setAttribute("role","region");track.setAttribute("aria-label","Programs, scroll sideways");track.tabIndex=0;
    same.forEach((x,n)=>{
      const c=programCard(x,n,clinical?"activity":"briefcase-business","more-program-",true);
      if(x===p){c.classList.add("is-current");c.setAttribute("aria-current","page");c.querySelector(".card-bottom span").textContent="Viewing now"}
      track.append(c)});
    more.append(mhead,track);
    const upd=()=>{bPrev.disabled=track.scrollLeft<=2;bNext.disabled=track.scrollLeft+track.clientWidth>=track.scrollWidth-2};
    const step=()=>Math.max(240,track.clientWidth*.8);
    bPrev.onclick=()=>track.scrollBy({left:-step(),behavior:"smooth"});
    bNext.onclick=()=>track.scrollBy({left:step(),behavior:"smooth"});
    track.addEventListener("scroll",upd,{passive:true});addEventListener("resize",upd);
    requestAnimationFrame(()=>{const cur=track.querySelector(".is-current");
      if(cur)track.scrollTo({left:cur.offsetLeft-(track.clientWidth-cur.offsetWidth)/2});upd()});
    /* auto-scroll: one card every few seconds; pauses on mouse-over, keyboard focus and for 5s after you use it; loops back to the start */
    const calm=matchMedia("(prefers-reduced-motion: reduce)");
    let hold=false,seen=false,lastUser=0;
    ["pointerdown","wheel","keydown","touchstart"].forEach(ev=>more.addEventListener(ev,()=>{lastUser=Date.now()},{passive:true}));
    more.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse")hold=true});
    more.addEventListener("pointerleave",()=>{hold=false});
    more.addEventListener("focusin",e=>{hold=e.target.matches(":focus-visible")});
    more.addEventListener("focusout",()=>{hold=false});
    if("IntersectionObserver"in window)new IntersectionObserver(es=>{seen=es[0].isIntersecting}).observe(more);else seen=true;
    setInterval(()=>{
      if(hold||!seen||document.hidden||calm.matches||Date.now()-lastUser<5000)return;
      if(bNext.disabled)track.scrollTo({left:0,behavior:"smooth"});
      else{const c=track.querySelector(".program-card");track.scrollBy({left:c.offsetWidth+16,behavior:"smooth"})}
    },3500);
    detail.append(head,layout,more);
  }
}
/* ---------- Events page: filters + newest-added first ---------- */
const evList=$("event-list"),homeEv=$("home-event-list");
if(evList||homeEv){
  const day=s=>{const [y,m,d]=s.split("-").map(Number);return new Date(y,m-1,d)};
  const today=new Date();today.setHours(0,0,0,0);
  const fmt=new Intl.DateTimeFormat("en-GB",{day:"numeric",month:"short",year:"numeric"});
  const LABEL={upcoming:"Upcoming",ongoing:"Ongoing",past:"Past"};
  const items=events.map((e,i)=>{
    const s=day(e.start),en=day(e.end||e.start);
    return {...e,i,s,en,kind:"event",status:e.status||(s>today?"upcoming":en<today?"past":"ongoing"),key:e.added?day(e.added).getTime():0};
  }).sort((a,b)=>b.key-a.key||b.i-a.i);
  const f={status:"all",type:"all"};
  const ok=(e,st,ty)=>(st==="all"||e.status===st)&&(ty==="all"||e.type===ty);
  const card=e=>{
    const el=document.createElement("article");
    el.className="event-card reveal "+(e.kind==="program"?"is-program":"is-event");
    el.innerHTML='<div class="event-media"><i data-lucide="calendar-days"></i><span class="event-badge"></span><span class="event-kind"></span></div><div class="event-body"><span class="event-type"></span><h3></h3><p class="event-line"><i data-lucide="calendar"></i><span class="when"></span></p><p class="event-line meta"><i data-lucide="map-pin"></i><span></span></p><p class="event-desc"></p></div>';
    const media=el.querySelector(".event-media"),badge=el.querySelector(".event-badge");
    if(e.image){const im=document.createElement("img");im.src=e.image;im.alt="";im.onerror=()=>im.remove();media.prepend(im)}
    badge.textContent=e.open?"Open enrollment":LABEL[e.status];badge.classList.add("status-"+e.status);
    el.querySelector(".event-kind").textContent=e.kind==="program"?"Program":"Event";
    if(e.kind==="program")el.querySelector(".event-media i").setAttribute("data-lucide","graduation-cap");
    el.querySelector(".event-type").textContent=e.kind==="program"?e.type:(e.type==="Class"?"Class":"Project / initiative");
    el.querySelector("h3").textContent=e.title;
    el.querySelector(".when").textContent=e.when||(e.start===(e.end||e.start)?fmt.format(e.s):fmt.format(e.s)+" – "+fmt.format(e.en));
    const meta=e.kind==="program"?(e.meta||""):[e.time,e.place].filter(Boolean).join(" · "),ml=el.querySelector(".meta");
    ml.querySelector("span").textContent=meta||"\u00a0";if(!meta)ml.classList.add("is-empty");else ml.querySelector("span").title=meta;
    const d=el.querySelector(".event-desc");d.textContent=e.description||"";if(e.description)d.title=e.description;
    el.querySelector("h3").title=e.title;
    const eb=el.querySelector(".event-body");
    if(e.capacity>0&&e.status!=="past"){const sp=document.createElement("p");sp.className="event-seats";sp.textContent=e.full?(e.kind==="program"?"Batch full":"Class full")+" · waitlist open":e.seatsLeft+" of "+e.capacity+" seats left";eb.append(sp)}
    const act=document.createElement("div");act.className="event-actions";
    if(e.enrollOpen)act.append(enrollButton({kind:e.kind,ref:e.kind==="program"?e.slug:String(e.id),title:e.title,open:true,full:e.full,small:true}));
    if(e.link){const l=document.createElement("a");l.className="event-link";l.href=e.link;l.textContent=e.kind==="program"?"View program →":"View details →";act.append(l)}
    if(act.children.length)eb.append(act);
    return el;
  };
  if(evList){
  const render=()=>{
    const shown=items.filter(e=>ok(e,f.status,f.type));
    evList.replaceChildren(...shown.map(card));
    $("event-empty").hidden=shown.length>0;
    document.querySelectorAll("[data-status]").forEach(b=>{
      b.setAttribute("aria-pressed",String(b.dataset.status===f.status));
      b.querySelector(".count").textContent="("+items.filter(e=>ok(e,b.dataset.status,f.type)).length+")"});
    document.querySelectorAll("[data-type]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.type===f.type)));
    icons();refreshReveal();
  };
  document.querySelectorAll("[data-status]").forEach(b=>b.addEventListener("click",()=>{f.status=b.dataset.status;render()}));
  document.querySelectorAll("[data-type]").forEach(b=>b.addEventListener("click",()=>{f.type=b.dataset.type;render()}));
  render();
  }
  /* Landing page "What's happening": programs and events together (upcoming + ongoing). Ongoing first, then soonest start;
     programs with rolling enrollment (no dates) come last. */
  if(homeEv){
    const hs={status:"all",kind:"all"},LIMIT=6;
    const progItems=[...programs,...practicePrograms]
      .filter(p=>p.status!=="past"&&(p.status!=="open"||p.enrollOpen))
      .map((p,n)=>({kind:"program",id:p.id,slug:p.slug,title:p.title,type:p.kind==="clinical"?"Clinical skills program":"Practice skills program",
        open:p.status==="open",status:p.status==="open"?"ongoing":p.status,s:p.start?day(p.start):null,en:p.end||p.start?day(p.end||p.start):null,i:1000+n,key:0,
        description:p.subtitle,image:p.image,when:p.details.intake||"Open enrollment",
        meta:[p.details.duration,p.details.mode].filter(Boolean).join(" · "),capacity:p.capacity,full:p.full,seatsLeft:p.seatsLeft,enrollOpen:p.enrollOpen,
        link:"program.html?p="+encodeURIComponent(p.slug)}));
    const rank=e=>e.status==="ongoing"?0:1,when=e=>e.s?e.s.getTime():Infinity;
    const pool=items.filter(e=>e.status!=="past").concat(progItems).sort((a,b)=>rank(a)-rank(b)||when(a)-when(b)||a.i-b.i);
    const okH=(e,st,kd)=>(st==="all"||e.status===st)&&(kd==="all"||e.kind===kd);
    const hr=()=>{
      const shown=pool.filter(e=>okH(e,hs.status,hs.kind)).slice(0,LIMIT);
      homeEv.replaceChildren(...shown.map(card));
      $("home-event-empty").hidden=shown.length>0;
      document.querySelectorAll("[data-hstatus]").forEach(b=>{
        b.setAttribute("aria-pressed",String(b.dataset.hstatus===hs.status));
        b.querySelector(".count").textContent="("+pool.filter(e=>okH(e,b.dataset.hstatus,hs.kind)).length+")"});
      document.querySelectorAll("[data-hkind]").forEach(b=>{
        b.setAttribute("aria-pressed",String(b.dataset.hkind===hs.kind));
        const c=b.querySelector(".count");if(c)c.textContent="("+pool.filter(e=>okH(e,hs.status,b.dataset.hkind)).length+")"});
      icons();refreshReveal();
    };
    document.querySelectorAll("[data-hstatus]").forEach(b=>b.addEventListener("click",()=>{hs.status=b.dataset.hstatus;hr()}));
    document.querySelectorAll("[data-hkind]").forEach(b=>b.addEventListener("click",()=>{hs.kind=b.dataset.hkind;hr()}));
    hr();
  }
}

const mg=$("mentor-grid");
if(mg){
  if(!mentors.length){const n=document.createElement("p");n.className="soon";n.textContent="Mentor profiles will be added soon.";mg.replaceWith(n)}
  mentors.forEach((m,i)=>{
    const c=document.createElement("article");c.className="mentor-card canva-card reveal";c.id="mentor-"+(i+1);
    const ini=m.name.replace(/^(Prof|Dr)\s+/g,"").split(" ").map(w=>w[0]).slice(0,2).join("").toUpperCase();
    c.innerHTML='<div class="avatar" aria-hidden="true"></div><div><h3></h3><p class="mentor-role"></p></div>';
    const av=c.querySelector(".avatar");
    if(m.photo){const im=document.createElement("img");im.src=m.photo;im.alt="";im.loading="lazy";im.onerror=()=>{im.remove();av.textContent=ini};av.append(im)}else av.textContent=ini;
    c.querySelector("h3").textContent=m.name;c.querySelector(".mentor-role").textContent=m.role||"MiCD Nepal mentor";
    if(m.bio){const b=document.createElement("p");b.className="mentor-bio";b.textContent=m.bio;c.querySelector("div:last-child").append(b)}
    mg.appendChild(c);
  });
}
/* ---------- Projects ---------- */
const pl=$("project-list");
if(pl){
  if(!projects.length){const n=document.createElement("p");n.className="soon";n.textContent="Projects will be added soon.";pl.append(n)}
  projects.forEach(pr=>{
    const w=document.createElement("div");w.className="proj rv";
    w.innerHTML='<div class="pj"><div><small></small><h3></h3><p></p></div></div>';
    const box=w.querySelector(".pj>div");
    w.querySelector("small").textContent=pr.label||"Project";w.querySelector("h3").textContent=pr.title;
    const dp=w.querySelector("p");if(pr.description)dp.textContent=pr.description;else dp.remove();
    if(pr.link){const a=document.createElement("a");a.className="text-link";a.href=pr.link;a.target="_blank";a.rel="noopener noreferrer";a.textContent="Learn more →";box.append(a)}
    if(pr.image){const im=document.createElement("img");im.className="project-photo canva-image";im.alt=pr.title;im.loading="lazy";im.src=pr.image;im.onerror=()=>im.remove();w.querySelector(".pj").append(im)}
    pl.append(w);
  });
}
/* ---------- Contact details + message form ---------- */
document.querySelectorAll("[data-setting]").forEach(el=>{
  const v=settings[el.dataset.setting]||"",as=el.dataset.as||"text";
  if(as==="tel"){el.textContent=v;el.href="tel:"+v.replace(/[^+\d]/g,"")}
  else if(as==="mail"){el.textContent=v;el.href="mailto:"+v}
  else if(as==="href"||as==="social"){if(v)el.href=v;else(as==="social"?el.closest("li")||el:el).hidden=true}
  else el.textContent=v;
});
const cf=$("contact-form");
if(cf)cf.addEventListener("submit",async e=>{
  e.preventDefault();const msg=$("contact-msg"),btn=cf.querySelector("button[type=submit]");
  const say=(t,ok)=>{msg.textContent=t;msg.className="form-msg "+(ok?"ok":"err")};
  if(!cf.checkValidity()){cf.reportValidity();say("Please fill in the required fields.");return}
  btn.disabled=true;say("Sending…",true);
  try{await API("/contact",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.fromEntries(new FormData(cf)))});
    cf.reset();say("Thank you. Your message has been sent and we will reply soon.",true)}
  catch(err){say(err.message)}finally{btn.disabled=false}
});


  icons();refreshReveal();
}
/* ---------- Navbar: dropdowns, mobile menu, active page ---------- */
const nav=$("primary-nav"),menuBtn=$("menu-toggle"),groups=[...nav.querySelectorAll(".nav-group")];
const setGroup=(g,open)=>{g.classList.toggle("open",open);g.querySelector(".nav-trigger").setAttribute("aria-expanded",String(open))};
const closeAll=except=>groups.forEach(g=>{if(g!==except)setGroup(g,false)});
groups.forEach(g=>{
  const t=g.querySelector(".nav-trigger");
  t.addEventListener("click",()=>{const open=t.getAttribute("aria-expanded")!=="true";closeAll(g);setGroup(g,open)});
  t.addEventListener("keydown",e=>{if(e.key==="ArrowDown"){e.preventDefault();closeAll(g);setGroup(g,true);g.querySelector(".nav-dropdown a").focus()}});
  const wide=()=>matchMedia("(min-width:1281px)").matches;
  g.addEventListener("pointerenter",e=>{if(e.pointerType==="mouse"&&wide()){closeAll(g);setGroup(g,true)}});
  g.addEventListener("pointerleave",e=>{if(e.pointerType==="mouse"&&wide()&&!g.contains(document.activeElement))setGroup(g,false)});
});
document.addEventListener("pointerdown",e=>{if(!nav.contains(e.target))closeAll()});
function setMenu(open){
  if(!open)closeAll();
  nav.classList.toggle("open",open);menuBtn.setAttribute("aria-expanded",String(open));
  menuBtn.setAttribute("aria-label",open?"Close menu":"Open menu");
  menuBtn.innerHTML=`<i data-lucide="${open?"x":"menu"}"></i>`;icons();
}
menuBtn.addEventListener("click",()=>setMenu(!nav.classList.contains("open")));
nav.querySelectorAll("a").forEach(a=>a.addEventListener("click",()=>setMenu(false)));
document.addEventListener("keydown",e=>{
  if(e.key!=="Escape")return;
  const og=groups.find(g=>g.classList.contains("open"));
  if(og){closeAll();og.querySelector(".nav-trigger").focus()}
  else if(nav.classList.contains("open")){setMenu(false);menuBtn.focus()}
});
matchMedia("(min-width:1281px)").addEventListener("change",e=>{if(e.matches)setMenu(false)});
/* highlight the link for the current page */
let here=(location.pathname.split("/").pop()||"index.html").toLowerCase();
if(here==="program.html")here="programs.html";
document.querySelectorAll("#primary-nav a[href]").forEach(a=>{
  const h=a.getAttribute("href");
  if(!h.includes("#")&&!/^https?:/.test(h)&&h.toLowerCase()===here)a.setAttribute("aria-current","page");
});

/* ---------- Theme ---------- */
const themeBtn=$("theme-toggle");
const isDark=()=>getComputedStyle(document.documentElement).colorScheme==="dark";
try{const s=localStorage.getItem("aagd-theme");if(s)document.documentElement.dataset.theme=s}catch(_){}
function syncTheme(){const d=isDark();themeBtn.setAttribute("aria-label",d?"Switch to light theme":"Switch to dark theme");
  themeBtn.innerHTML=`<i data-lucide="${d?"sun":"moon"}"></i>`;icons()}
themeBtn.addEventListener("click",()=>{const t=isDark()?"light":"dark";document.documentElement.dataset.theme=t;
  try{localStorage.setItem("aagd-theme",t)}catch(_){}syncTheme()});

/* ---------- Join accordion, sticky header shadow ---------- */
const joinToggles=document.querySelectorAll(".join-item-toggle");
const setJoinItem=(btn,open)=>{
  btn.setAttribute("aria-expanded",String(open));
  $(btn.getAttribute("aria-controls")).setAttribute("aria-hidden",String(!open));
};
joinToggles.forEach(b=>b.addEventListener("click",()=>{
  const open=b.getAttribute("aria-expanded")!=="true";
  joinToggles.forEach(other=>setJoinItem(other,false)); /* close all first */
  setJoinItem(b,open); /* then open the clicked one (or leave it closed) */
}));
const hdr=$("site-header");let tick=false;
const upd=()=>{tick=false;hdr.style.setProperty("--hp",Math.min(1,Math.max(0,scrollY/160)).toFixed(3));hdr.classList.toggle("scrolled",scrollY>12)};
addEventListener("scroll",()=>{if(!tick){tick=true;requestAnimationFrame(upd)}},{passive:true});upd();

/* ---------- Upward scroll reveal (.rv -> .rv.in) ---------- */
const AUTO="main section h1,main section h2,main section h3,main .lead,main .section-heading,main .quote,main .tabs,main .cont > *,main .cols3 > *,main .fr,main .fp > *,main .fb,main .stats,main .proj,main .soon,main .join-box,main .about-image,main .about-copy,main .practice-description,main .mentor-more,.reveal,footer .footer-grid";
const reduce=matchMedia("(prefers-reduced-motion: reduce)");
let io=null;
const show=el=>{el.classList.add("in");io&&io.unobserve(el)};
function inView(el){const r=el.getBoundingClientRect();return r.width&&r.height&&r.top<innerHeight*.92&&r.bottom>0}
function check(){document.querySelectorAll(".rv:not(.in)").forEach(el=>{if(reduce.matches||inView(el))show(el)})}
refreshReveal=function(){
  if(!io&&"IntersectionObserver"in window)io=new IntersectionObserver(es=>es.forEach(e=>e.isIntersecting&&show(e.target)),{threshold:.05});
  document.querySelectorAll(AUTO).forEach(el=>{if(!el.classList.contains("rv")){el.classList.add("rv");io&&io.observe(el)}});
  check();
};
["scroll","resize","load"].forEach(ev=>addEventListener(ev,check,{passive:true}));
reduce.addEventListener("change",check);

syncTheme();icons();refreshReveal();
setTimeout(()=>{icons();refreshReveal()},300);
/* Load the content first, THEN jump to the #section in the address (e.g. #learning-station).
   Jumping earlier lands in the wrong place because the cards are not on the page yet. */
boot().then(()=>{
  const target=location.hash&&document.getElementById(location.hash.slice(1));
  if(target)requestAnimationFrame(()=>target.scrollIntoView({behavior:"instant",block:"start"}));
});