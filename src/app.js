{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const DAY=864e5;
const toT=s=>{const[y,m,d]=s.split('-').map(Number);return Date.UTC(y,m-1,d)};
const ymdT=t=>new Date(t).toISOString().slice(0,10);
const ymdLocal=d=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
const fr=s=>s?s.slice(8,10)+'/'+s.slice(5,7)+'/'+s.slice(0,4):'';
const frs=s=>s?s.slice(8,10)+'/'+s.slice(5,7):'';
const days=(a,b)=>Math.round((toT(b)-toT(a))/DAY);
const norm=s=>String(s??'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const FIELDS=[['ref',/^(reference|ref|numero|crm)/],['statut',/^statu/],['open',/opening|ouverture/],['due',/^due|echeance/],['client',/client|compte|account/],['team',/rmteam|team/],['rm',/^rm$|^rmname/],['type',/type/],['topic',/topic|topi/],['doc',/document/],['subject',/subject|sujet|objet/],['postit',/post/],['workflow',/workflow/]];
const LABEL={ref:'N° CRM',statut:'Statut',open:'Ouverture',due:'Échéance',client:'Client id',rm:'RM',team:'RM team',type:'Type de déficience',topic:'Deficient topic',doc:'Deficient document',subject:'Subject',postit:'Post it',workflow:'Workflow'};
const RESPS=['RM','Compliance'];

let snaps=[],demo=false,pending=[],M=null,sortK='since',sortD=-1;
const F={from:'',to:'',q:'',team:'',rm:'',type:'',statut:'',workflow:'',retard:''}; // retard : '' ou [min, max|null]
// jours de retard à l'export i : échéance dépassée et CRM encore présent dans les exports, sinon 0
const lateAt=(c,i,D)=>{const d=String(c.row.due||'').slice(0,10);return c.st[i]&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&d<D[i]?days(d,D[i]):0};
const retardText=([lo,hi])=>hi===0?'pas en retard':hi==null?(lo<=1?'en retard (1 j et plus)':`${lo} j et plus`):lo===0?`jusqu'à ${hi} j`:lo===hi?`${lo} j`:`${lo} à ${hi} j`;
const fLabel=k=>({from:'Du',to:'Au',q:'Recherche',retard:'Retard'})[k]||LABEL[k];
const fText=(k,v)=>k==='from'||k==='to'?fr(v):k==='retard'?retardText(v):v;

/* ---------- accès par profil (simple filtre d'affichage, pas une protection) ---------- */
const ACC_KEY='crm-acces',USER_KEY='crm-user',ADMIN='__admin__';
let USER=null,ACC={admin:'admin',rm:{}};
try{const a=JSON.parse(localStorage.getItem(ACC_KEY));if(a&&typeof a==='object')ACC={admin:a.admin||'admin',rm:a.rm&&typeof a.rm==='object'?a.rm:{}}}catch(e){}
const saveAcc=()=>{try{localStorage.setItem(ACC_KEY,JSON.stringify(ACC))}catch(e){}};
const isRM=()=>USER?.role==='rm';
const mine=c=>!isRM()||c.row.rm===USER.name;
const customPwd=n=>Object.hasOwn(ACC.rm,n)?ACC.rm[n]:'';
const rmNames=()=>M?[...new Set(M.crms.map(c=>c.row.rm).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr')):[];
function checkPwd(u,pw){
  pw=pw.trim();
  if(u===ADMIN)return pw===ACC.admin;
  const c=customPwd(u);
  return c?pw===c:!!norm(pw)&&norm(pw)===norm(u); // par défaut : le nom du RM
}

/* ---------- stockage local (IndexedDB) ---------- */
let idb=null;
const DB_VERSION=2;
function notice(msg,reload){ // message visible sur l'écran de connexion et, une fois connecté, en bandeau
  $('#lerr').textContent=msg;
  let b=$('#banner');if(!b){b=document.createElement('div');b.id='banner';b.className='banner';b.setAttribute('role','alert');document.body.prepend(b)}
  b.textContent=msg;
  if(reload){const k=document.createElement('button');k.textContent='Recharger';k.onclick=()=>location.reload();b.append(k)}
}
const dbOpen=()=>new Promise(res=>{try{
  const r=indexedDB.open('suivi-crm',DB_VERSION);
  r.onupgradeneeded=()=>{const db=r.result;for(const n of['snaps','suivi'])if(!db.objectStoreNames.contains(n))db.createObjectStore(n,{keyPath:'id'})};
  // Un autre onglet ouvert avec une ancienne version empêche la mise à jour de la base : on le dit au lieu d'attendre en silence.
  r.onblocked=()=>notice("Le dashboard est aussi ouvert dans un autre onglet, avec une ancienne version. Ferme les autres onglets du dashboard : la connexion se débloque toute seule.");
  r.onsuccess=()=>{const db=r.result;
    // Une version plus récente s'ouvre ailleurs : on libère la base pour ne pas la bloquer, et on propose de recharger.
    db.onversionchange=()=>{db.close();idb=null;notice('Une version plus récente du dashboard a été ouverte dans un autre onglet : recharge cette page pour continuer (sinon les modifications ne sont plus enregistrées).',true)};
    res(db)};
  r.onerror=()=>res(null);
}catch(e){res(null)}});
const tx=(mode,fn,store='snaps')=>new Promise(res=>{if(!idb)return res(null);try{const t=idb.transaction(store,mode);const st=t.objectStore(store);const out=fn(st);t.oncomplete=()=>res(out&&out.result);t.onerror=()=>res(null)}catch(e){res(null)}});
const saveSnap=s=>tx('readwrite',st=>st.put(s));
const delSnap=id=>tx('readwrite',st=>st.delete(id));
const clearAll=()=>tx('readwrite',st=>st.clear());
const loadAll=()=>tx('readonly',st=>st.getAll());
const saveNote=n=>tx('readwrite',st=>st.put(n),'suivi');
const delNote=id=>tx('readwrite',st=>st.delete(id),'suivi');
const clearNotes=()=>tx('readwrite',st=>st.clear(),'suivi');
const loadNotes=()=>tx('readonly',st=>st.getAll(),'suivi');

/* ---------- suivi client : contacts et notes, rattachés au n° de CRM (indépendants des exports) ---------- */
let SUIVI=[],SIDX=null;
const today=()=>ymdLocal(new Date());
const newId=()=>Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,8);
const author=()=>USER?.role==='rm'?USER.name:'Admin';
const S0={list:[],lastContact:'',nContacts:0,nNotes:0,lastNote:''};
function sidx(){
  if(SIDX)return SIDX;SIDX=new Map();
  for(const n of [...SUIVI].sort((a,b)=>a.date.localeCompare(b.date)||(a.at||0)-(b.at||0))){
    let x=SIDX.get(n.ref);if(!x)SIDX.set(n.ref,x={list:[],lastContact:'',nContacts:0,nNotes:0,lastNote:''});
    x.list.push(n);if(n.type==='contact'){x.nContacts++;x.lastContact=n.date}if(n.text){x.nNotes++;x.lastNote=n.text}}
  return SIDX;
}
const suiviOf=ref=>sidx().get(ref)||S0;
const canDel=n=>USER?.role!=='rm'||n.author===USER.name;
async function addNote(ref,type,text,date){
  text=String(text||'').trim();date=date||today();
  if(type==='contact'&&!text&&suiviOf(ref).list.some(n=>n.type==='contact'&&n.date===date))return false; // un seul contact « vide » par jour
  const n={id:newId(),ref,date,at:Date.now(),type,text,author:author()};
  if(demo)n.tmp=1; // note sur des données d'exemple : supprimée en même temps qu'elles
  SUIVI.push(n);SIDX=null;await saveNote(n);
  return true;
}
async function removeNote(id){SUIVI=SUIVI.filter(n=>n.id!==id);SIDX=null;await delNote(id)}
function dropTmpNotes(){for(const n of SUIVI)if(n.tmp)delNote(n.id);SUIVI=SUIVI.filter(n=>!n.tmp);SIDX=null}
function endDemo(){if(demo){demo=false;dropTmpNotes()}}

/* ---------- lecture Excel ---------- */
function cellDate(v){
  if(v==null||v==='')return '';
  if(v instanceof Date)return isNaN(v)?'':ymdLocal(new Date(v.getTime()+12*36e5));
  if(typeof v==='number'&&v>20000&&v<80000)return ymdT(Date.UTC(1899,11,30)+Math.round(v)*DAY);
  const s=String(v).trim();let m;
  if((m=s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/)))return `${m[1]}-${m[2].padStart(2,'0')}-${m[3].padStart(2,'0')}`;
  if((m=s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))){const y=m[3].length===2?'20'+m[3]:m[3];return `${y}-${m[2].padStart(2,'0')}-${m[1].padStart(2,'0')}`}
  return s;
}
function parseSheet(aoa){
  let h=-1;
  for(let i=0;i<Math.min(15,aoa.length);i++){const n=aoa[i].map(norm);if(n.some(x=>/^(reference|ref)/.test(x))&&n.some(x=>/statu/.test(x))){h=i;break}}
  if(h<0)h=0;
  const heads=aoa[h].map(norm),map={},used=new Set();
  heads.forEach((hd,j)=>{if(!hd)return;for(const[k,re]of FIELDS){if(!used.has(k)&&re.test(hd)){map[j]=k;used.add(k);break}}});
  const missing=FIELDS.map(f=>f[0]).filter(k=>!used.has(k));
  const rows=[];
  for(const r of aoa.slice(h+1)){
    const o={};for(const j in map){const k=map[j];const v=r[j];o[k]=(k==='open'||k==='due')?cellDate(v):(v instanceof Date?ymdLocal(v):String(v??'').trim())}
    if(o.ref)rows.push(o);
  }
  return {rows,missing};
}
function guessDate(name,lm){
  let m;
  if((m=name.match(/(20\d{2})[-_.]?(\d{2})[-_.]?(\d{2})/)))return `${m[1]}-${m[2]}-${m[3]}`;
  if((m=name.match(/(\d{2})[-_.](\d{2})[-_.](20\d{2})/)))return `${m[3]}-${m[2]}-${m[1]}`;
  return ymdLocal(new Date(lm||Date.now()));
}
const guessResp=n=>/compl/i.test(n)?'Compliance':/(^|[^a-z])rm([^a-z]|$)/i.test(n)?'RM':'';
async function readFiles(files){
  if(!window.XLSX){pending.push({name:'Erreur',err:"La bibliothèque de lecture Excel n'a pas pu se charger (vérifie que le fichier vendor/xlsx.full.min.js est bien à côté de index.html)."});renderPending();return}
  for(const f of files){
    try{
      const buf=await f.arrayBuffer();
      const wb=XLSX.read(buf,{type:'array',cellDates:true});
      const ws=wb.Sheets[wb.SheetNames[0]];
      const aoa=XLSX.utils.sheet_to_json(ws,{header:1,raw:true,defval:''});
      const {rows,missing}=parseSheet(aoa);
      pending.push({name:f.name,rows,missing,date:guessDate(f.name,f.lastModified),resp:guessResp(f.name)});
    }catch(e){pending.push({name:f.name,err:'Lecture impossible : '+e.message})}
  }
  renderPending();
}
function renderPending(){
  const el=$('#pending');
  if(!pending.length){el.innerHTML='';return}
  el.innerHTML=`<div class="panel" style="margin-top:10px"><h3>À importer</h3><div class="scroll"><table><thead><tr><th>Fichier</th><th>Lignes</th><th>Date de l'export</th><th>Responsabilité</th><th></th></tr></thead><tbody>${pending.map((p,i)=>p.err?`<tr><td>${esc(p.name)}</td><td colspan="3" class="late">${esc(p.err)}</td><td><button data-rm="${i}">Retirer</button></td></tr>`:`<tr><td>${esc(p.name)}${p.missing.length?`<div class="note">Colonnes non trouvées : ${esc(p.missing.map(k=>LABEL[k]).join(', '))}</div>`:''}</td><td class="num">${p.rows.length}</td><td><input type="date" data-d="${i}" value="${esc(p.date)}"></td><td><select data-r="${i}"><option value="">Choisir…</option>${RESPS.map(r=>`<option${p.resp===r?' selected':''}>${r}</option>`).join('')}</select></td><td><button data-rm="${i}">Retirer</button></td></tr>`).join('')}</tbody></table></div><div class="ctl" style="margin-top:10px"><button class="pri" id="doimp">Importer</button><span class="note" id="impmsg"></span></div></div>`;
}
$('#pending').addEventListener('input',e=>{const t=e.target;if(t.dataset.d!=null)pending[t.dataset.d].date=t.value;if(t.dataset.r!=null)pending[t.dataset.r].resp=t.value});
$('#pending').addEventListener('click',async e=>{
  const t=e.target;
  if(t.dataset.rm!=null){pending.splice(+t.dataset.rm,1);renderPending()}
  if(t.id==='doimp'){
    const ok=pending.filter(p=>!p.err);
    if(ok.some(p=>!p.resp||!p.date)){$('#impmsg').textContent='Indique la date et la responsabilité de chaque fichier.';return}
    if(demo){snaps=[];endDemo();await clearAll()} // les vrais exports remplacent les données d'exemple enregistrées
    for(const p of ok){const s={id:p.date+'|'+p.resp,date:p.date,resp:p.resp,file:p.name,rows:p.rows,at:Date.now()};snaps=snaps.filter(x=>x.id!==s.id);snaps.push(s);await saveSnap(s)}
    pending=[];renderPending();rebuild();
  }
});

/* ---------- reconstruction de l'historique ---------- */
function build(){
  const all=[...new Set(snaps.map(s=>s.date))].sort();
  const have={};snaps.forEach(s=>{(have[s.date]??={})[s.resp]=1});
  const complete=all.filter(d=>have[d].RM&&have[d].Compliance);
  const D=complete.length?complete:all;
  const ignored=complete.length?all.filter(d=>!complete.includes(d)).map(d=>({d,miss:RESPS.filter(r=>!have[d][r])})):[];
  const byDate=new Map(D.map(d=>[d,new Map()]));
  for(const s of snaps){const m=byDate.get(s.date);if(!m)continue;for(const r of s.rows){const ex=m.get(r.ref);if(ex&&ex.resp!==s.resp){ex.resp='Les deux';ex.row=r}else if(!ex)m.set(r.ref,{resp:s.resp,row:r})}}
  const map=new Map();
  D.forEach((d,i)=>{for(const[ref,v]of byDate.get(d)){let c=map.get(ref);if(!c){c={ref,st:new Array(D.length).fill(null),row:null};map.set(ref,c)}c.st[i]=v.resp;c.row=v.row}});
  const crms=[...map.values()];
  for(const c of crms){let n=0;for(let i=1;i<c.st.length;i++)if(c.st[i-1]&&c.st[i]&&c.st[i-1]!==c.st[i])n++;c.transfers=n}
  return {D,crms,ignored,onlyOne:!complete.length&&all.length>0};
}
function rebuild(){
  M=build();
  $('#main').hidden=!M.D.length;
  const opts=k=>{const vals=[...new Set(M.crms.filter(mine).map(c=>c.row[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));const el=$('#f_'+k),cur=F[k];el.innerHTML=`<option value="">Tous</option>`+vals.map(v=>`<option${v===cur?' selected':''}>${esc(v)}</option>`).join('')};
  ['team','rm','type','statut','workflow'].forEach(opts);
  if(M.D.length){$('#from').min=$('#to').min=M.D[0];$('#from').max=$('#to').max=M.D.at(-1)}
  renderSnaps();renderAcc();render();
}
function renderSnaps(){
  const dates=[...new Set(snaps.map(s=>s.date))].sort().reverse();
  $('#snapsum').textContent=demo?"Données d'exemple chargées (importe tes fichiers pour les remplacer)":`Exports chargés : ${dates.length} date${dates.length>1?'s':''}`;
  $('#snaplist').innerHTML=dates.length?`<table><thead><tr><th>Date</th>${RESPS.map(r=>`<th>${r}</th>`).join('')}</tr></thead><tbody>${dates.map(d=>`<tr>${'<td>'+fr(d)+'</td>'}${RESPS.map(r=>{const s=snaps.find(x=>x.date===d&&x.resp===r);return `<td>${s?`${s.rows.length} CRM <button data-del="${esc(s.id)}" title="Supprimer cet export">×</button>`:'<span class="late">manquant</span>'}</td>`}).join('')}</tr>`).join('')}</tbody></table>`:'<p class="note">Aucun export pour l\'instant.</p>';
  const w=[];
  if(demo)w.push("Tu regardes des <b>données d'exemple</b> générées au hasard. Glisse tes exports pour les remplacer.");
  if(M.onlyOne)w.push("Aucune date n'a à la fois l'export RM et l'export Compliance : les transferts entre les deux ne peuvent pas être détectés.");
  if(M.ignored.length)w.push(`Dates mises de côté tant qu'un fichier manque : ${M.ignored.map(x=>esc(fr(x.d))+' ('+x.miss.join(', ')+')').join(' ; ')}.`);
  $('#warns').innerHTML=w.map(x=>`<div class="warn">${x}</div>`).join('');
  const nb=M.crms.filter(mine).length;
  $('#sub').textContent=M.D.length?`${M.D.length} exports du ${fr(M.D[0])} au ${fr(M.D.at(-1))} · ${nb} CRM suivis${isRM()?' pour '+USER.name:''}`:"Glisse les exports RM et Compliance pour reconstruire l'historique.";
}
$('#snaplist').addEventListener('click',async e=>{const id=e.target.dataset.del;if(!id)return;snaps=snaps.filter(s=>s.id!==id);await delSnap(id);rebuild()});

/* ---------- calculs selon périmètre et filtres ---------- */
const P=()=>$('#persp').value;
const inP=r=>!!r&&(P()==='ALL'||r===P()||r==='Les deux');
const respTag=r=>r?`<span class="tag ${r==='Les deux'?'both':r}">${esc(r)}</span>`:'<span class="tag off">Hors exports</span>';
function bucket(d){
  if($('#gran').value==='month')return {k:d.slice(0,7),l:['janv.','févr.','mars','avr.','mai','juin','juil.','août','sept.','oct.','nov.','déc.'][+d.slice(5,7)-1]+' '+d.slice(2,4)};
  const t=toT(d),dow=(new Date(t).getUTCDay()+6)%7,mo=ymdT(t-dow*DAY);return {k:mo,l:'sem. '+frs(mo)};
}
function view(){
  const D=M.D;
  let i0=0,i1=D.length-1;
  if(F.from)while(i0<i1&&D[i0]<F.from)i0++;
  if(F.to)while(i1>i0&&D[i1]>F.to)i1--;
  const q=norm(F.q);
  const crms=M.crms.filter(c=>{const r=c.row;
    if(!mine(c))return false;
    if(q&&!norm(c.ref).includes(q)&&!norm(r.client).includes(q))return false;
    for(const k of['team','rm','type','statut','workflow'])if(F[k]&&r[k]!==F[k])return false;
    if(F.retard){const lj=lateAt(c,i1,D);if(lj<F.retard[0]||(F.retard[1]!=null&&lj>F.retard[1]))return false}
    return true});
  let maxLate=0;for(const c of M.crms)if(mine(c))maxLate=Math.max(maxLate,lateAt(c,i1,D));
  const ev=[],runs=[];
  for(const c of crms){
    const st=c.st;
    for(let i=Math.max(1,i0);i<=i1;i++){const a=st[i-1],b=st[i];if(a===b)continue;
      const eff=inP(b)&&!inP(a)?'in':inP(a)&&!inP(b)?'out':null;
      let kind=!a?(st.slice(0,i-1).some(Boolean)?'Réapparu':'Nouveau'):!b?'Disparu des exports':`Transfert ${a} → ${b}`;
      ev.push({d:D[i],c,a,b,eff,kind})}
    let s=-1;
    for(let i=0;i<=st.length;i++){const p=i<st.length&&inP(st[i]);
      if(p&&s<0)s=i;
      if(!p&&s>=0){runs.push({c,s,e:i<st.length?i:-1});s=-1}}
    c.cur=st[i1];c.curIn=inP(st[i1]);
    const r=runs.filter(x=>x.c===c&&x.s<=i1&&(x.e<0||x.e>i1)).pop();
    c.since=r?days(D[r.s],D[i1]):null;c.sinceCens=r?r.s===0:false;
    c.passed=st.slice(i0,i1+1).some(inP);
    c.late=c.curIn&&c.row.due&&/^\d{4}-/.test(c.row.due)&&c.row.due<D[i1];
    c.lateD=lateAt(c,i1,D);
    c.lastSeen=null;if(!st[i1]){for(let i=i1;i>=0;i--)if(st[i]){c.lastSeen=D[i];break}}
  }
  return {D,i0,i1,crms,ev,runs,maxLate};
}

const isClosed=(r,i0,i1)=>r.e>=0&&r.s>0&&r.e>=Math.max(1,i0)&&r.e<=i1; // passage terminé sur la période
function stats(V){
  const {D,i0,i1,crms,ev,runs}=V;
  const stockAt=i=>crms.filter(c=>inP(c.st[i])).length;
  const now=stockAt(i1),prev=i1>0?stockAt(i1-1):null;
  const inN=ev.filter(e=>e.eff==='in').length,outN=ev.filter(e=>e.eff==='out').length;
  const closed=runs.filter(r=>isClosed(r,i0,i1)).map(r=>days(D[r.s],D[r.e])).sort((a,b)=>a-b);
  const avg=closed.length?Math.round(closed.reduce((a,b)=>a+b,0)/closed.length):null;
  const med=closed.length?closed[Math.floor(closed.length/2)]:null;
  const late=crms.filter(c=>c.late).length;
  const ping=crms.filter(c=>c.transfers>=2).length;
  const toCo=ev.filter(e=>e.a==='RM'&&e.b==='Compliance').length,toRm=ev.filter(e=>e.a==='Compliance'&&e.b==='RM').length;
  return {now,prev,inN,outN,closed,avg,med,late,ping,toCo,toRm};
}
function render(){
  if(!M||!M.D.length)return;
  const V=view(),{D,i0,i1,crms,ev,runs}=V,pl=P()==='ALL'?'RM + Compliance':P();
  syncRetard(V.maxLate);renderChips();
  const {now,prev,inN,outN,closed,avg,med,late,ping,toCo,toRm}=stats(V);
  const kp=(v,l,d,col)=>`<div class="kpi" style="border-color:${col||'var(--rm)'}"><div class="v">${v}</div><div class="l">${l}</div>${d?`<div class="d">${d}</div>`:''}</div>`;
  const dl=prev==null?'':`${now-prev>=0?'+':''}${now-prev} depuis le ${frs(D[i1-1])}`;
  $('#kpis').innerHTML=kp(now,`Dans le périmètre ${esc(pl)} au ${fr(D[i1])}`,dl)
    +kp(inN,'Entrées sur la période','','var(--in)')
    +kp(outN,'Sorties sur la période','','var(--out)')
    +kp(avg==null?'–':avg+' j','Durée moyenne dans le périmètre',med==null?'Pas encore de sortie mesurable':`médiane ${med} j · ${closed.length} passages terminés`)
    +kp(late,'En retard (échéance dépassée)','','var(--out)')
    +kp(`${toCo} / ${toRm}`,'Transferts RM → Compl. / Compl. → RM',`${ping} CRM avec 2 transferts ou plus`,'var(--co)');
  // graphique 1
  const s1=[];for(let i=i0;i<=i1;i++)s1.push({d:D[i],rm:crms.filter(c=>c.st[i]==='RM'||c.st[i]==='Les deux').length,co:crms.filter(c=>c.st[i]==='Compliance'||c.st[i]==='Les deux').length});
  const last=s1.at(-1),first=s1[0];
  const lead=P()==='RM'?'rm':'co',ln=P()==='RM'?'RM':'Compliance';
  $('#t1').textContent=s1.length>1?`${last[lead]} CRM chez ${ln} au ${frs(last.d)}, ${last[lead]-first[lead]>=0?'+':''}${last[lead]-first[lead]} depuis le ${frs(first.d)}`:`${last[lead]} CRM chez ${ln} au ${frs(last.d)}`;
  F1=s1;draw1();
  // graphique 2
  const bk=new Map();
  for(let i=Math.max(1,i0);i<=i1;i++){const b=bucket(D[i]);if(!bk.has(b.k))bk.set(b.k,{l:b.l,in:0,out:0})}
  for(const e of ev){if(!e.eff)continue;const b=bk.get(bucket(e.d).k);if(b)b[e.eff]++}
  F2=[...bk.values()];
  $('#t2').textContent=`Entrées et sorties du périmètre ${pl} : ${inN} entrées, ${outN} sorties`;
  draw2();
  // répartitions
  const stock=crms.filter(c=>c.curIn);
  const br=(t,k)=>{const cnt=new Map();stock.forEach(c=>{const v=c.row[k]||'(vide)';cnt.set(v,(cnt.get(v)||0)+1)});const it=[...cnt].sort((a,b)=>b[1]-a[1]).slice(0,8);const mx=it.length?it[0][1]:1;
    return `<div class="panel"><h3>${t}</h3>${it.length?it.map(([l,n])=>`<button class="bar" data-k="${k}" data-v="${esc(l)}"><span class="bl" title="${esc(l)}">${esc(l)}</span><span class="bt"><i style="width:${n/mx*100}%"></i></span><span class="bv">${n}</span></button>`).join(''):'<p class="note">Aucun CRM.</p>'}</div>`};
  $('#breaks').innerHTML=br('RM team','team')+br('Type de déficience','type')+br('Statut','statut')+br('Workflow','workflow')+(isRM()?'':br('RM','rm'));
  // table CRM
  const sc=$('#scope').value;
  let list=crms.filter(c=>sc==='all'?true:sc==='passed'?c.passed:c.curIn);
  if($('#lateonly').checked)list=list.filter(c=>c.late);
  const key={ref:c=>c.ref,client:c=>c.row.client,cur:c=>c.cur||'',since:c=>c.since??-1,tr:c=>c.transfers,due:c=>c.row.due||'',late:c=>c.lateD,statut:c=>c.row.statut,team:c=>c.row.team,rm:c=>c.row.rm,type:c=>c.row.type,contact:c=>suiviOf(c.ref).lastContact,notes:c=>suiviOf(c.ref).nNotes,act:c=>suiviOf(c.ref).lastContact===today()?1:0}[sortK];
  list.sort((a,b)=>{const x=key(a),y=key(b);return (typeof x==='number'?x-y:String(x).localeCompare(String(y),'fr',{numeric:true}))*sortD});
  TABLE=list;
  const cols=[['ref','N° CRM'],['client','Client id'],['cur','Responsabilité au '+frs(D[i1])],['since','Depuis (j)',1],['tr','Transferts',1],['due','Échéance'],['late','Retard (j)',1],['statut','Statut'],['team','RM team'],['rm','RM'],['type','Type de déficience'],['contact','Dernier contact'],['notes','Notes',1],['act','Suivi']];
  const td0=today();
  $('#tcrm').textContent=`CRM (${list.length})`;
  $('#tbl').innerHTML=`<thead><tr>${cols.map(([k,l,n])=>`<th data-s="${k}" class="${n?'num':''}">${l}${sortK===k?(sortD>0?' ▲':' ▼'):''}</th>`).join('')}</tr></thead><tbody>${list.slice(0,400).map(c=>`<tr data-ref="${esc(c.ref)}"><td><b>${esc(c.ref)}</b></td><td>${esc(c.row.client)}</td><td>${c.cur?respTag(c.cur):`<span class="tag off">Sorti</span> <span class="note">vu le ${frs(c.lastSeen)}</span>`}</td><td class="num">${c.since==null?'':(c.sinceCens?'≥ ':'')+c.since}</td><td class="num">${c.transfers}</td><td class="${c.late?'late':''}">${esc(fr(c.row.due)||c.row.due)}</td><td class="num ${c.lateD?'late':''}">${c.lateD||''}</td><td>${esc(c.row.statut)}</td><td>${esc(c.row.team)}</td><td>${esc(c.row.rm)}</td><td>${esc(c.row.type)}</td>${(s=>`<td>${s.lastContact?`${fr(s.lastContact)} <span class="note">${s.lastContact===td0?"(aujourd'hui)":`(${days(s.lastContact,td0)} j)`}</span>`:'<span class="note">jamais</span>'}</td><td class="num">${s.nNotes||''}</td><td>${s.lastContact===td0?'<span class="ok">✓ Contacté</span>':`<button class="mini" data-qc="${esc(c.ref)}" title="Noter « client contacté » à la date du jour">Contacté</button>`}</td>`)(suiviOf(c.ref))}</tr>`).join('')}</tbody>`;
  $('#tnote').textContent=(list.length>400?`400 premières lignes affichées sur ${list.length}. `:'')+'« ≥ » : le CRM était déjà là au premier export, sa durée réelle est plus longue.';
  // mouvements
  const evs=ev.filter(e=>P()==='ALL'||e.eff).sort((a,b)=>b.d.localeCompare(a.d));
  $('#evnote').textContent=`${evs.length} mouvements, constatés entre deux exports`;
  $('#evt').innerHTML=`<thead><tr><th>Constaté le</th><th>N° CRM</th><th>Client id</th><th>Mouvement</th><th>Effet</th><th>RM team</th></tr></thead><tbody>${evs.slice(0,300).map(e=>`<tr data-ref="${esc(e.c.ref)}"><td>${fr(e.d)}</td><td><b>${esc(e.c.ref)}</b></td><td>${esc(e.c.row.client)}</td><td>${esc(e.kind)}</td><td>${e.eff==='in'?'<span class="in">Entrée</span>':e.eff==='out'?'<span class="out">Sortie</span>':'–'}</td><td>${esc(e.c.row.team)}</td></tr>`).join('')}</tbody>`;
}
let F1=[],F2=[],TABLE=[];
function niceMax(v){const p=10**Math.floor(Math.log10(v));for(const m of[1,2,2.5,5,10])if(m*p>=v)return m*p;return v}
function draw1(){
  const el=$('#f1'),W=el.clientWidth,H=el.clientHeight,d=F1;if(!W||!d.length)return;
  const m={l:38,r:96,t:14,b:28},iw=W-m.l-m.r,ih=H-m.t-m.b;
  const mx=niceMax(Math.max(1,...d.flatMap(x=>[x.rm,x.co])));
  const x=i=>m.l+(d.length===1?iw/2:i*iw/(d.length-1)),y=v=>m.t+ih-v/mx*ih;
  let g='';for(let k=0;k<=4;k++){const v=mx*k/4,yy=y(v);g+=`<line x1="${m.l}" x2="${m.l+iw}" y1="${yy}" y2="${yy}" stroke="var(--line)"/><text x="${m.l-6}" y="${yy+4}" text-anchor="end">${Math.round(v)}</text>`}
  const step=Math.ceil(d.length/Math.max(1,Math.floor(iw/62)));
  d.forEach((p,i)=>{if(i%step===0||i===d.length-1&&d.length<12)g+=`<text x="${x(i)}" y="${H-8}" text-anchor="middle">${frs(p.d)}</text>`});
  const line=(k,col)=>{const pts=d.map((p,i)=>`${x(i)},${y(p[k])}`).join(' ');const lp=d.at(-1);
    return `<polyline points="${pts}" fill="none" stroke="${col}" stroke-width="2.5" stroke-linejoin="round"/>${d.length<40?d.map((p,i)=>`<circle cx="${x(i)}" cy="${y(p[k])}" r="3" fill="${col}"><title>${frs(p.d)} : ${p[k]}</title></circle>`).join(''):''}`};
  const lp=d.at(-1);let yr=y(lp.rm),yc=y(lp.co);if(Math.abs(yr-yc)<16){if(yr<yc){yr-=8;yc+=8}else{yr+=8;yc-=8}}
  el.innerHTML=`<svg>${g}${line('rm','var(--rm)')}${line('co','var(--co)')}<text class="lab" x="${x(d.length-1)+8}" y="${yr+4}" style="fill:var(--rm)">RM ${lp.rm}</text><text class="lab" x="${x(d.length-1)+8}" y="${yc+4}" style="fill:var(--co)">Compl. ${lp.co}</text></svg>`;
}
function draw2(){
  const el=$('#f2'),W=el.clientWidth,H=el.clientHeight,d=F2;if(!W)return;
  if(!d.length){el.innerHTML='<p class="empty">Il faut au moins deux exports pour voir des mouvements.</p>';return}
  const m={l:34,r:10,t:18,b:28},iw=W-m.l-m.r,ih=H-m.t-m.b;
  const mi=Math.max(1,...d.map(x=>x.in)),mo=Math.max(1,...d.map(x=>x.out)),tot=mi+mo;
  const y0=m.t+ih*mi/tot,sc=ih/tot,bw=iw/d.length,w=Math.max(3,Math.min(46,bw*.62));
  const step=Math.ceil(d.length/Math.max(1,Math.floor(iw/64)));
  let g=`<line x1="${m.l}" x2="${m.l+iw}" y1="${y0}" y2="${y0}" stroke="var(--mut)"/>`;
  d.forEach((b,i)=>{const cx=m.l+bw*i+bw/2;
    g+=`<rect x="${cx-w/2}" y="${y0-b.in*sc}" width="${w}" height="${b.in*sc}" fill="var(--in)"><title>${b.l} : ${b.in} entrées</title></rect><rect x="${cx-w/2}" y="${y0}" width="${w}" height="${b.out*sc}" fill="var(--out)"><title>${b.l} : ${b.out} sorties</title></rect>`;
    if(w>=16){if(b.in)g+=`<text x="${cx}" y="${y0-b.in*sc-4}" text-anchor="middle">${b.in}</text>`;if(b.out)g+=`<text x="${cx}" y="${y0+b.out*sc+13}" text-anchor="middle">${b.out}</text>`}
    if(i%step===0)g+=`<text x="${cx}" y="${H-8}" text-anchor="middle">${esc(b.l)}</text>`});
  el.innerHTML=`<svg>${g}</svg>`;
}
const ro1=new ResizeObserver(draw1);ro1.observe($('#f1'));
const ro2=new ResizeObserver(draw2);ro2.observe($('#f2'));

/* ---------- fiche d'un CRM ---------- */
function openCrm(ref){
  const c=M.crms.find(x=>x.ref===ref);if(!c||!mine(c))return;const D=M.D;
  const evs=[];for(let i=1;i<D.length;i++){const a=c.st[i-1],b=c.st[i];if(a!==b)evs.push({d:D[i],t:!a?'Apparaît chez '+b:!b?'Disparaît des exports (était chez '+a+')':`Transfert ${a} → ${b}`})}
  const first=D[c.st.findIndex(Boolean)];
  const tot={};c.st.forEach((s,i)=>{if(s&&i<D.length-1)tot[s]=(tot[s]||0)+days(D[i],D[i+1])});
  $('#dlgc').innerHTML=`<div class="head"><h2>${esc(c.ref)}</h2><button id="dclose">Fermer</button></div>
  <div>${respTag(c.st.at(-1))} <span class="note">Vu pour la première fois le ${fr(first)}${c.st[0]?' (déjà présent au premier export)':''}</span></div>
  ${timeline(c)}
  <p>${Object.entries(tot).map(([k,v])=>`<b>${v} j</b> chez ${esc(k)}`).join(' · ')||''}</p>
  ${suiviHtml(c)}
  <h3>Historique des exports</h3>${evs.length?`<ul>${evs.map(e=>`<li>${fr(e.d)} : ${esc(e.t)}</li>`).join('')}</ul>`:'<p class="note">Aucun mouvement détecté.</p>'}
  <dl class="kv">${Object.keys(LABEL).filter(k=>k!=='ref').map(k=>`<dt>${LABEL[k]}</dt><dd>${esc((k==='open'||k==='due')?fr(c.row[k])||c.row[k]:c.row[k])||'–'}</dd>`).join('')}</dl>`;
  $('#dlgc').dataset.ref=ref;
  if(!$('#dlg').open)$('#dlg').showModal();
}
// Frise proportionnelle au temps : responsabilité entre deux exports + un trait par relance (contact ou note).
function timeline(c){
  const D=M.D,n=D.length,list=suiviOf(c.ref).list.filter(x=>/^\d{4}-\d{2}-\d{2}$/.test(x.date));
  const gaps=[];for(let i=1;i<n;i++)gaps.push(days(D[i-1],D[i]));gaps.sort((a,b)=>a-b);
  const gap=gaps.length?gaps[Math.floor(gaps.length/2)]:7;      // durée « normale » entre deux exports
  const endState=ymdT(toT(D[n-1])+gap*DAY);                      // le dernier état vaut jusqu'à l'export suivant attendu
  let a=D[0],b=endState;for(const x of list){if(x.date<a)a=x.date;if(x.date>b)b=x.date}
  const T0=toT(a),T1=toT(b)+DAY,pos=(d,half)=>((toT(d)+(half?DAY/2:0)-T0)/(T1-T0)*100).toFixed(3);
  const seg=(x0,x1,cls,title)=>`<span class="${cls}" style="left:${x0}%;width:${(x1-x0).toFixed(3)}%" title="${esc(title)}"></span>`;
  let h='';
  if(a<D[0])h+=seg(0,+pos(D[0]),'after',`Avant le premier export (${fr(D[0])})`);
  c.st.forEach((s,i)=>{const to=i<n-1?D[i+1]:endState;
    h+=seg(+pos(D[i]),+pos(to),s==='Les deux'?'both':s||'',`${fr(D[i])} → ${i<n-1?fr(to):'export suivant'} : ${s||'absent des exports'}`)});
  if(b>endState)h+=seg(+pos(endState),100,'after',`Après le dernier export (${fr(D[n-1])})`);
  const byDay=new Map();for(const x of list){if(!byDay.has(x.date))byDay.set(x.date,[]);byDay.get(x.date).push(x)}
  for(const[d,xs]of byDay){const contact=xs.some(x=>x.type==='contact');
    h+=`<i class="mk ${contact?'contact':'note'}" style="left:${pos(d,1)}%" title="${esc(xs.map(x=>`${fr(d)} · ${x.type==='contact'?'Client contacté':'Note'}${x.text?' : '+x.text:''}`).join('\n'))}"></i>`}
  const nC=list.filter(x=>x.type==='contact').length;
  return `<div class="tl" role="img" aria-label="Chronologie du CRM du ${fr(a)} au ${fr(b)}${nC?`, ${nC} contact${nC>1?'s':''} client`:''}">${h}</div>
  <div class="tlx"><span>${fr(a)}</span>${list.length?`<span class="tll"><i class="mk contact"></i>contact client <i class="mk note"></i>note</span>`:''}<span>${fr(b)}</span></div>`;
}
function suiviHtml(c){
  const s=suiviOf(c.ref),t=today();
  return `<div class="suivi"><div class="head"><h3>Suivi client</h3><span class="note">${s.lastContact?`Dernier contact : ${fr(s.lastContact)}${s.lastContact===t?" (aujourd'hui)":` (il y a ${days(s.lastContact,t)} j)`} · ${s.nContacts} contact${s.nContacts>1?'s':''}`:'Jamais contacté'}</span></div>
  <textarea id="ntext" rows="3" placeholder="Note (ex. relancé par téléphone, attend l'avis d'imposition…)"></textarea>
  <div class="ctl" style="align-items:flex-end"><label>Date<input type="date" id="ndate" value="${t}" max="${t}"></label>
  <button class="pri" data-act="contact" id="nbtn">✓ Client contacté le ${fr(t)}</button><button data-act="note">Ajouter la note</button></div>
  <p class="note" id="nmsg">La date s'applique au contact comme à la note. Une note tapée avant « Client contacté » est jointe au contact.</p>
  ${s.list.length?`<ul class="jr">${[...s.list].reverse().map(n=>`<li class="${n.type==='contact'?'contact':''}"><div><b>${fr(n.date)}</b> · ${n.type==='contact'?'<span class="in">Client contacté</span>':'Note'} · <span class="note">${esc(n.author||'')}</span>${canDel(n)?` <button class="mini" data-act="del" data-id="${esc(n.id)}" title="Supprimer cette entrée">×</button>`:''}</div>${n.text?`<div class="nt">${esc(n.text)}</div>`:''}</li>`).join('')}</ul>`:'<p class="note">Aucun suivi pour ce CRM.</p>'}</div>`;
}
$('#dlg').addEventListener('click',async e=>{
  if(e.target.id==='dclose'||e.target.id==='dlg'){$('#dlg').close();return}
  const b=e.target.closest('[data-act]');if(!b)return;
  const ref=$('#dlgc').dataset.ref,txt=$('#ntext').value,d=$('#ndate').value;
  if(b.dataset.act==='del'){
    if(!b.dataset.arm){b.dataset.arm=1;b.textContent='Supprimer ?';setTimeout(()=>{if(b.isConnected){delete b.dataset.arm;b.textContent='×'}},3000);return}
    const n=SUIVI.find(x=>x.id===b.dataset.id);if(n&&canDel(n))await removeNote(n.id);
  }else{
    if(b.dataset.act==='note'&&!txt.trim()){$('#nmsg').textContent="Tape d'abord une note.";$('#ntext').focus();return}
    if(!/^\d{4}-\d{2}-\d{2}$/.test(d)){$('#nmsg').textContent='Choisis une date.';$('#ndate').focus();return}
    if(d>today()){$('#nmsg').textContent='La date ne peut pas être dans le futur.';$('#ndate').focus();return}
    if(!await addNote(ref,b.dataset.act,txt,d)){$('#nmsg').textContent=`Un contact est déjà enregistré le ${fr(d)} (tape une note pour en ajouter un autre).`;return}
  }
  render();openCrm(ref);
  setNdate(d); // garder la date choisie pour enchaîner les saisies
  if(b.dataset.act==='del')$('#ntext').value=txt; // ne pas perdre une note en cours de saisie
});
function setNdate(d){if(!/^\d{4}-\d{2}-\d{2}$/.test(d||''))return;$('#ndate').value=d;$('#nbtn').textContent='✓ Client contacté le '+fr(d)}
$('#dlg').addEventListener('input',e=>{if(e.target.id==='ndate')$('#nbtn').textContent='✓ Client contacté le '+(fr(e.target.value)||'…')});
document.addEventListener('click',async e=>{
  const qc=e.target.closest('[data-qc]');
  if(qc){const c=M.crms.find(x=>x.ref===qc.dataset.qc);if(c&&mine(c)){await addNote(c.ref,'contact','');render()}return}
  const tr=e.target.closest('tr[data-ref]');if(tr){openCrm(tr.dataset.ref);return}
  const th=e.target.closest('th[data-s]');if(th){const k=th.dataset.s;if(sortK===k)sortD=-sortD;else{sortK=k;sortD=1}render();return}
  const b=e.target.closest('.bar');if(b){F[b.dataset.k]=b.dataset.v==='(vide)'?'':b.dataset.v;$('#f_'+b.dataset.k).value=F[b.dataset.k];render()}
});

/* ---------- filtres ---------- */
function renderChips(){
  const on=Object.entries(F).filter(([k,v])=>v);
  $('#chips').innerHTML=on.length?on.map(([k,v])=>`<span class="chip">${esc(fLabel(k))} : ${esc(fText(k,v))}</span>`).join('')+'<button id="clr" style="padding:3px 10px;font-size:13px">Effacer les filtres</button>':'';
}
$('#chips').addEventListener('click',e=>{if(e.target.id!=='clr')return;for(const k in F)F[k]='';['from','to','q'].forEach(k=>$('#'+k).value='');['team','rm','type','statut','workflow'].forEach(k=>$('#f_'+k).value='');render()});
['from','to','q'].forEach(k=>$('#'+k).addEventListener('input',e=>{F[k]=e.target.value;render()}));
['team','rm','type','statut','workflow'].forEach(k=>$('#f_'+k).addEventListener('change',e=>{F[k]=e.target.value;render()}));
['persp','gran','scope','lateonly'].forEach(id=>$('#'+id).addEventListener('change',()=>{if(!isRM())try{localStorage.setItem('crm-persp',$('#persp').value)}catch(e){}render()}));

/* ---------- curseur de retard ---------- */
const rlo=$('#rlo'),rhi=$('#rhi');
function paintRetard(){
  const mx=+rhi.max,lo=+rlo.value,hi=+rhi.value,pc=v=>mx?v/mx*100:0;
  $('#rfill').style.left=pc(lo)+'%';$('#rfill').style.width=(pc(hi)-pc(lo))+'%';
  $('#rlab').textContent=mx===0?'aucun CRM en retard':F.retard?retardText(F.retard):'tous';
  $('#rmaxl').textContent=mx+' j';
  rlo.style.zIndex=lo>mx/2?3:1; // poignée du bas au-dessus quand les deux sont collées à droite
}
function syncRetard(mx){ // appelé à chaque rendu : bornes = 0 → plus gros retard de la période
  rlo.max=rhi.max=mx;rlo.disabled=rhi.disabled=mx===0;
  if(F.retard){rlo.value=Math.min(F.retard[0],mx);rhi.value=F.retard[1]==null?mx:Math.min(F.retard[1],mx)}
  else{rlo.value=0;rhi.value=mx}
  paintRetard();
}
let rafR=0;
function onRetard(e){
  let lo=+rlo.value,hi=+rhi.value;const mx=+rhi.max;
  if(lo>hi){if(e.target===rlo){lo=hi;rlo.value=lo}else{hi=lo;rhi.value=hi}}
  F.retard=lo===0&&hi===mx?'':[lo,hi===mx?null:hi]; // poignée haute au maximum = « et plus »
  paintRetard();
  cancelAnimationFrame(rafR);rafR=requestAnimationFrame(render);
}
rlo.addEventListener('input',onRetard);rhi.addEventListener('input',onRetard);

/* ---------- import / sauvegarde ---------- */
const drop=$('#drop');
['dragenter','dragover'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove('over')}));
drop.addEventListener('drop',e=>readFiles([...e.dataTransfer.files]));
$('#pick').onclick=e=>{e.preventDefault();$('#file').click()};
$('#file').onchange=e=>{readFiles([...e.target.files]);e.target.value=''};
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
$('#bk').onclick=()=>download(`suivi-crm-sauvegarde-${ymdLocal(new Date())}.json`,JSON.stringify({version:2,snaps,suivi:SUIVI.filter(n=>!n.tmp)}),'application/json');
$('#restb').onclick=e=>{e.preventDefault();$('#rest').click()};
$('#rest').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const o=JSON.parse(await f.text()),arr=Array.isArray(o)?o:o&&o.snaps;if(!Array.isArray(arr))throw 0;endDemo();snaps=arr;await clearAll();for(const s of arr)await saveSnap(s);
    if(!Array.isArray(o)&&Array.isArray(o.suivi)){SUIVI=o.suivi;SIDX=null;await clearNotes();for(const n of SUIVI)await saveNote(n)}rebuild()}catch(_){$('#warns').innerHTML='<div class="warn">Ce fichier n\'est pas une sauvegarde valide.</div>'}e.target.value=''};
let wipeArm=false;
$('#wipe').onclick=async()=>{if(!wipeArm){wipeArm=true;$('#wipe').textContent='Confirmer : tout effacer ?';setTimeout(()=>{wipeArm=false;$('#wipe').textContent='Tout effacer'},4000);return}
  wipeArm=false;$('#wipe').textContent='Tout effacer';snaps=[];endDemo();await clearAll();rebuild()}; // les notes de suivi sont conservées
$('#csv').onclick=()=>{const D=M.D,cols=['ref','client','statut','open','due','rm','team','type','topic','doc','subject','workflow'];
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const lines=[[...cols.map(k=>LABEL[k]),'Responsabilité actuelle','Depuis (j)','Transferts','Retard (j)'].map(q).join(';'),...TABLE.map(c=>[...cols.map(k=>c.row[k]),c.cur||'Sorti',c.since??'',c.transfers,c.lateD].map(q).join(';'))];
  download(`crm-${D.at(-1)}.csv`,'﻿'+lines.join('\n'),'text/csv')};

/* ---------- export Excel des stats (vrais tableaux Excel : filtres, lignes alternées) ---------- */
const asDate=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)?{date:s}:(s||'');
const mean=a=>a.length?Math.round(a.reduce((x,y)=>x+y,0)/a.length*10)/10:'';
function statsSheets(){
  const V=view(),{D,i0,i1,crms,ev,runs}=V,S=stats(V),dl=D[i1],pl=P()==='ALL'?'RM + Compliance':P();
  const seen=crms.filter(c=>c.st.slice(i0,i1+1).some(Boolean));
  const lateDays=crms.filter(c=>c.late).map(c=>lateAt(c,i1,D));
  const filt=Object.entries(F).filter(([k,v])=>v).map(([k,v])=>`${fLabel(k)} : ${fText(k,v)}`).join(' ; ')||'Aucun';
  const sheets=[{name:'Synthèse',table:'T_Synthese',headers:['Indicateur','Valeur','Détail'],rows:[
    ['Utilisateur',isRM()?USER.name:'Admin',''],
    ['Périmètre',pl,'« Mon périmètre » choisi dans le dashboard'],
    ['Période',`du ${fr(D[i0])} au ${fr(dl)}`,`${i1-i0+1} dates d'export`],
    ['Filtres actifs',filt,''],
    ['CRM vus sur la période',seen.length,''],
    [`Stock dans le périmètre au ${fr(dl)}`,S.now,S.prev==null?'':`${S.now-S.prev>=0?'+':''}${S.now-S.prev} depuis le ${fr(D[i1-1])}`],
    ['Entrées dans le périmètre',S.inN,'nouveaux CRM et transferts entrants'],
    ['Sorties du périmètre',S.outN,'transferts sortants et disparitions des exports'],
    ['Durée moyenne dans le périmètre (j)',mean(S.closed),S.closed.length?`${S.closed.length} passages terminés sur la période`:'pas encore de sortie mesurable'],
    ['Durée médiane dans le périmètre (j)',S.med??'',''],
    ['En retard (échéance dépassée)',S.late,`au ${fr(dl)}, CRM présents dans le périmètre`],
    ['Part du stock en retard',S.now?{pct:S.late/S.now}:'',''],
    ['Retard moyen des CRM en retard (j)',mean(lateDays),lateDays.length?`retard maximum : ${Math.max(...lateDays)} j`:''],
    ['Transferts RM → Compliance',S.toCo,''],
    ['Transferts Compliance → RM',S.toRm,''],
    ['CRM avec 2 transferts ou plus',S.ping,'allers-retours entre RM et Compliance'],
  ]}];
  const evo=[];
  for(let i=i0;i<=i1;i++){const at=ev.filter(e=>e.d===D[i]);
    evo.push([{date:D[i]},crms.filter(c=>c.st[i]==='RM'||c.st[i]==='Les deux').length,crms.filter(c=>c.st[i]==='Compliance'||c.st[i]==='Les deux').length,
      crms.filter(c=>c.st[i]).length,crms.filter(c=>inP(c.st[i])).length,at.filter(e=>e.eff==='in').length,at.filter(e=>e.eff==='out').length,
      crms.filter(c=>inP(c.st[i])&&lateAt(c,i,D)>0).length])}
  sheets.push({name:'Évolution',table:'T_Evolution',headers:["Date d'export",'Chez RM','Chez Compliance','Total dans les exports',`Stock ${pl}`,'Entrées','Sorties',`En retard (${pl})`],rows:evo});
  const group=(k,label,name,table)=>{
    const g=new Map(),get=c=>{const v=c.row[k]||'(vide)';if(!g.has(v))g.set(v,{seen:0,rm:0,co:0,stock:0,late:[],in:0,out:0,dur:[]});return g.get(v)};
    for(const c of crms){const x=get(c);if(c.st.slice(i0,i1+1).some(Boolean))x.seen++;
      if(c.st[i1]==='RM'||c.st[i1]==='Les deux')x.rm++;if(c.st[i1]==='Compliance'||c.st[i1]==='Les deux')x.co++;
      if(c.curIn)x.stock++;if(c.late)x.late.push(lateAt(c,i1,D))}
    for(const e of ev){if(e.eff)get(e.c)[e.eff]++}
    for(const r of runs)if(isClosed(r,i0,i1))get(r.c).dur.push(days(D[r.s],D[r.e]));
    const rows=[...g].filter(([,x])=>x.seen||x.in||x.out).sort((a,b)=>b[1].stock-a[1].stock||b[1].seen-a[1].seen)
      .map(([v,x])=>[v,x.seen,x.rm,x.co,x.stock,x.late.length,x.stock?{pct:x.late.length/x.stock}:'',mean(x.late),x.in,x.out,mean(x.dur)]);
    sheets.push({name,table,headers:[label,'CRM vus sur la période',`Chez RM au ${frs(dl)}`,`Chez Compliance au ${frs(dl)}`,`Stock ${pl}`,'En retard','Part en retard','Retard moyen (j)','Entrées','Sorties','Durée moyenne (j)'],rows});
  };
  if(!isRM())group('rm','RM','Par RM','T_ParRM');
  group('team','RM team','Par équipe','T_ParEquipe');
  group('type','Type de déficience','Par type','T_ParType');
  const fields=['client','statut','open','due','rm','team','type','topic','doc','subject','postit','workflow'];
  const lastSeen=c=>{for(let i=i1;i>=0;i--)if(c.st[i])return D[i];return ''};
  sheets.push({name:'Détail CRM',table:'T_CRM',headers:['N° CRM',...fields.map(k=>LABEL[k]),`Responsabilité au ${fr(dl)}`,'Dans le périmètre','Depuis (j)','Déjà là au 1er export','Transferts','Retard (j)','Dernière présence'],
    rows:[...seen].sort((a,b)=>a.ref.localeCompare(b.ref,'fr',{numeric:true})).map(c=>[c.ref,...fields.map(k=>k==='open'||k==='due'?asDate(c.row[k]):c.row[k]),
      c.cur||'Sorti',c.curIn?'Oui':'Non',c.since??'',c.since!=null&&c.sinceCens?'Oui':'',c.transfers,lateAt(c,i1,D),asDate(lastSeen(c))])});
  sheets.push({name:'Mouvements',table:'T_Mouvements',headers:['Constaté le','N° CRM','Client id','RM','RM team','Mouvement','Effet sur le périmètre'],
    rows:[...ev].sort((a,b)=>b.d.localeCompare(a.d)||a.c.ref.localeCompare(b.c.ref,'fr',{numeric:true})).map(e=>[{date:e.d},e.c.ref,e.c.row.client,e.c.row.rm,e.c.row.team,e.kind,e.eff==='in'?'Entrée':e.eff==='out'?'Sortie':'–'])});
  return sheets;
}
// Écrit un .xlsx (zip non compressé) : une feuille par onglet, chacune avec un tableau Excel.
function xlsxBlob(sheets){
  const NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main',NSR='http://schemas.openxmlformats.org/officeDocument/2006/relationships',PR='http://schemas.openxmlformats.org/package/2006/relationships';
  const HEAD='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const X=v=>String(v??'').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g,'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const col=j=>{let s='';j++;while(j){const m=(j-1)%26;s=String.fromCharCode(65+m)+s;j=Math.floor((j-1)/26)}return s};
  const serial=s=>(toT(s)-Date.UTC(1899,11,30))/DAY;
  const cell=(v,ref)=>{
    if(v==null||v==='')return '';
    if(typeof v==='number')return Number.isFinite(v)?`<c r="${ref}" s="${Number.isInteger(v)?1:2}"><v>${v}</v></c>`:'';
    if(v.date)return `<c r="${ref}" s="3"><v>${serial(v.date)}</v></c>`;
    if(v.pct!=null)return `<c r="${ref}" s="4"><v>${v.pct}</v></c>`;
    return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`};
  const width=v=>v==null||v===''?0:typeof v==='number'?String(Math.round(v*10)/10).length+1:v.date?10:v.pct!=null?5:String(v).length;
  const files=[],n=sheets.length;
  sheets.forEach((sh,si)=>{
    const k=si+1,rows=sh.rows.length?sh.rows:[sh.headers.map(()=>'')]; // un tableau Excel doit avoir au moins une ligne
    const ref=`A1:${col(sh.headers.length-1)}${rows.length+1}`;
    const w=sh.headers.map((h,j)=>Math.min(60,Math.max(String(h).length+4,...rows.slice(0,1000).map(r=>width(r[j])))+2));
    files.push([`xl/worksheets/sheet${k}.xml`,`${HEAD}<worksheet xmlns="${NS}" xmlns:r="${NSR}"><sheetViews><sheetView workbookViewId="0"${si?'':' tabSelected="1"'}><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${w.map((x,j)=>`<col min="${j+1}" max="${j+1}" width="${x}" customWidth="1"/>`).join('')}</cols><sheetData><row r="1">${sh.headers.map((h,j)=>cell(String(h),col(j)+1)).join('')}</row>${rows.map((r,i)=>`<row r="${i+2}">${r.map((v,j)=>cell(v,col(j)+(i+2))).join('')}</row>`).join('')}</sheetData><tableParts count="1"><tablePart r:id="rId1"/></tableParts></worksheet>`]);
    files.push([`xl/worksheets/_rels/sheet${k}.xml.rels`,`${HEAD}<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${NSR}/table" Target="../tables/table${k}.xml"/></Relationships>`]);
    files.push([`xl/tables/table${k}.xml`,`${HEAD}<table xmlns="${NS}" id="${k}" name="${sh.table}" displayName="${sh.table}" ref="${ref}" totalsRowShown="0"><autoFilter ref="${ref}"/><tableColumns count="${sh.headers.length}">${sh.headers.map((h,j)=>`<tableColumn id="${j+1}" name="${X(h)}"/>`).join('')}</tableColumns><tableStyleInfo name="TableStyleMedium2" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`]);
  });
  const xf=f=>`<xf numFmtId="${f}" fontId="0" fillId="0" borderId="0" xfId="0"${f?' applyNumberFormat="1"':''}/>`;
  files.unshift(
    ['[Content_Types].xml',`${HEAD}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets.map((_,i)=>`<Override PartName="/xl/worksheets/sheet${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/tables/table${i+1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.table+xml"/>`).join('')}</Types>`],
    ['_rels/.rels',`${HEAD}<Relationships xmlns="${PR}"><Relationship Id="rId1" Type="${NSR}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml',`${HEAD}<workbook xmlns="${NS}" xmlns:r="${NSR}"><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheets.map((sh,i)=>`<sheet name="${X(sh.name)}" sheetId="${i+1}" r:id="rId${i+1}"/>`).join('')}</sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels',`${HEAD}<Relationships xmlns="${PR}">${sheets.map((_,i)=>`<Relationship Id="rId${i+1}" Type="${NSR}/worksheet" Target="worksheets/sheet${i+1}.xml"/>`).join('')}<Relationship Id="rId${n+1}" Type="${NSR}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml',`${HEAD}<styleSheet xmlns="${NS}"><numFmts count="2"><numFmt numFmtId="164" formatCode="0.0"/><numFmt numFmtId="165" formatCode="dd/mm/yyyy"/></numFmts><fonts count="1"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="5">${[0,1,164,165,9].map(xf).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="0"/><tableStyles count="0" defaultTableStyle="TableStyleMedium2" defaultPivotStyle="PivotStyleLight16"/></styleSheet>`]);
  return zipStore(files);
}
// Zip minimal sans compression (Excel l'accepte), pour rester sans dépendance.
function zipStore(files){
  const enc=new TextEncoder(),T=zipStore.t||(zipStore.t=Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xEDB88320^(c>>>1):c>>>1;return c>>>0}));
  const crc=d=>{let c=-1;for(let i=0;i<d.length;i++)c=T[(c^d[i])&255]^(c>>>8);return (c^-1)>>>0};
  const out=[],cen=[];let off=0;
  for(const[name,text]of files){
    const nm=enc.encode(name),d=enc.encode(text),c=crc(d);
    const h=new DataView(new ArrayBuffer(30));
    [[0,0x04034b50,4],[4,20,2],[6,0x0800,2],[8,0,2],[10,0,2],[12,0x21,2],[14,c,4],[18,d.length,4],[22,d.length,4],[26,nm.length,2],[28,0,2]].forEach(([o,v,s])=>s===4?h.setUint32(o,v,true):h.setUint16(o,v,true));
    const e=new DataView(new ArrayBuffer(46));
    [[0,0x02014b50,4],[4,20,2],[6,20,2],[8,0x0800,2],[10,0,2],[12,0,2],[14,0x21,2],[16,c,4],[20,d.length,4],[24,d.length,4],[28,nm.length,2],[30,0,2],[32,0,2],[34,0,2],[36,0,2],[38,0,4],[42,off,4]].forEach(([o,v,s])=>s===4?e.setUint32(o,v,true):e.setUint16(o,v,true));
    out.push(new Uint8Array(h.buffer),nm,d);cen.push(new Uint8Array(e.buffer),nm);off+=30+nm.length+d.length;
  }
  const size=cen.reduce((a,b)=>a+b.length,0),z=new DataView(new ArrayBuffer(22));
  [[0,0x06054b50,4],[4,0,2],[6,0,2],[8,files.length,2],[10,files.length,2],[12,size,4],[16,off,4],[20,0,2]].forEach(([o,v,s])=>s===4?z.setUint32(o,v,true):z.setUint16(o,v,true));
  return new Blob([...out,...cen,new Uint8Array(z.buffer)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'});
}
$('#xlsx').onclick=()=>{
  if(!M||!M.D.length)return;
  const who=isRM()?'-'+norm(USER.name):'';
  download(`stats-crm-${M.D[Math.min(view().i1,M.D.length-1)]}${who}.xlsx`,xlsxBlob(statsSheets()),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
};

/* ---------- tableau de suivi Excel : export et ré-import (fusion sans doublons) ---------- */
const ACTION={contact:'Client contacté',note:'Note'};
function suiviSheets(){
  const D=M.D,L=D.length-1,t=today(),list=M.crms.filter(mine).sort((a,b)=>a.ref.localeCompare(b.ref,'fr',{numeric:true}));
  const byRef=new Map(M.crms.map(c=>[c.ref,c])),refs=new Set(list.map(c=>c.ref));
  const rows=list.map(c=>{const s=suiviOf(c.ref);
    return [c.ref,c.row.client,c.row.rm,c.row.team,c.row.type,c.row.statut,asDate(c.row.due),c.st[L]||'Sorti',lateAt(c,L,D),
      s.lastContact?{date:s.lastContact}:'',s.lastContact?days(s.lastContact,t):'',s.nContacts,s.nNotes,s.lastNote,
      s.list.filter(n=>n.text).map(n=>`${fr(n.date)} ${n.author||''} : ${n.text.replace(/\s+/g,' ')}`).join(' | ').slice(0,32000),c.row.workflow,c.row.postit]});
  const jr=SUIVI.filter(n=>!isRM()||refs.has(n.ref)).sort((a,b)=>b.date.localeCompare(a.date)||(b.at||0)-(a.at||0))
    .map(n=>{const c=byRef.get(n.ref);return [{date:n.date},n.ref,c?c.row.client:'',c?c.row.rm:'',ACTION[n.type]||n.type,n.text||'',n.author||'',n.id]});
  return [
    {name:'Suivi CRM',table:'T_Suivi',headers:['N° CRM','Client id','RM','RM team','Type de déficience','Statut','Échéance',`Responsabilité au ${fr(D[L])}`,'Retard (j)','Dernier contact','Jours depuis le contact','Nb contacts','Nb notes','Dernière note','Historique des notes','Workflow','Post it'],rows},
    {name:'Journal',table:'T_Journal',headers:['Date','N° CRM','Client id','RM','Action','Note','Auteur','Identifiant'],rows:jr},
  ];
}
$('#sx').onclick=()=>{
  if(!M||!M.D.length)return;
  download(`suivi-crm-${today()}${isRM()?'-'+norm(USER.name):''}.xlsx`,xlsxBlob(suiviSheets()),'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  $('#smsg').textContent='Tableau de suivi téléchargé. Tu peux le compléter dans Excel (onglet Journal) puis le ré-importer ici.';
};
$('#sib').onclick=e=>{e.preventDefault();$('#sfile').click()};
$('#sfile').onchange=async e=>{
  const f=e.target.files[0];e.target.value='';if(!f)return;
  try{
    const wb=XLSX.read(await f.arrayBuffer(),{type:'array',cellDates:true});
    let aoa=null;
    for(const n of wb.SheetNames){const a=XLSX.utils.sheet_to_json(wb.Sheets[n],{header:1,raw:true,defval:''});const h=(a[0]||[]).map(norm);
      if(h.includes('date')&&h.includes('action')&&h.some(x=>/^ncrm|^crm|^reference/.test(x))){aoa=a;break}}
    if(!aoa)throw new Error("onglet « Journal » introuvable (colonnes Date, N° CRM, Action, Note)");
    const h=aoa[0].map(norm),ix=k=>h.indexOf(k),iD=ix('date'),iR=h.findIndex(x=>/^ncrm|^crm|^reference/.test(x)),iA=ix('action'),iN=ix('note'),iU=ix('auteur'),iI=ix('identifiant');
    const key=n=>[n.ref,n.date,n.type,n.text].join('|'),known=new Set(SUIVI.map(n=>n.id)),seen=new Set(SUIVI.map(key));
    const hash=s=>{let x=5381;for(let i=0;i<s.length;i++)x=(x*33^s.charCodeAt(i))>>>0;return x.toString(36)};
    let add=0,dup=0,bad=0,out=0;
    for(const r of aoa.slice(1)){
      const ref=String(r[iR]??'').trim();if(!ref)continue;
      const date=cellDate(r[iD]),type=norm(r[iA]).includes('contact')?'contact':'note',text=iN<0?'':String(r[iN]??'').trim();
      if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||(type==='note'&&!text)){bad++;continue}
      if(isRM()){const c=M.crms.find(x=>x.ref===ref);if(!c||!mine(c)){out++;continue}}
      const n={ref,date,type,text,author:iU<0?'':String(r[iU]??'').trim()||'Import',at:Date.now()+add};
      n.id=(iI<0?'':String(r[iI]??'').trim())||'x-'+hash(key(n));
      if(known.has(n.id)||seen.has(key(n))){dup++;continue}
      known.add(n.id);seen.add(key(n));if(demo)n.tmp=1;SUIVI.push(n);await saveNote(n);add++;
    }
    SIDX=null;render();
    $('#smsg').textContent=`Suivi importé : ${add} entrée${add>1?'s':''} ajoutée${add>1?'s':''}, ${dup} déjà présente${dup>1?'s':''}`+(bad?`, ${bad} ligne${bad>1?'s':''} ignorée${bad>1?'s':''} (date ou note manquante)`:'')+(out?`, ${out} hors de ton portefeuille`:'')+'.';
  }catch(err){$('#smsg').textContent='Import du suivi impossible : '+err.message}
};

/* ---------- données d'exemple ---------- */
$('#demo').onclick=async()=>{
  const hadReal=snaps.length>0&&!demo; // de vrais exports déjà chargés : on ne les écrase jamais
  let sd=7;const rnd=()=>(sd=sd*16807%2147483647)/2147483647,pick=a=>a[Math.floor(rnd()*a.length)];
  const teams=['Private Banking 1','Private Banking 2','Private Banking 3','Private Banking 4','Private Banking 5'],rms=['A. Martin','L. Bernard','S. Dubois','K. Petit','M. Moreau','J. Laurent','C. Garcia'];
  const types=['KYC incomplet','Justificatif d\'adresse','Origine des fonds','Questionnaire FATCA','Pièce d\'identité expirée'],stat=['Open','In progress','Pending client','Escalated'],wf=['Standard','Fast track','Remediation'];
  const today=new Date(),mon=new Date(today.getFullYear(),today.getMonth(),today.getDate()-((today.getDay()+6)%7));
  const D=[];for(let w=11;w>=0;w--){const d=new Date(mon);d.setDate(d.getDate()-7*w);D.push(ymdLocal(d))}
  const out={};D.forEach(d=>RESPS.forEach(r=>out[d+'|'+r]=[]));
  for(let n=0;n<190;n++){
    const start=Math.max(0,Math.floor(rnd()*16)-4);if(start>=D.length)continue;
    const open=ymdT(toT(D[start])-Math.floor(rnd()*40)*DAY);
    const row={ref:'CRM-'+(10400+n),statut:pick(stat),open,due:ymdT(toT(open)+(30+Math.floor(rnd()*60))*DAY),client:String(700000+Math.floor(rnd()*99999)),rm:pick(rms),team:pick(teams),type:pick(types),topic:pick(['Identité','Patrimoine','Fiscalité']),doc:pick(['Passeport','Avis d\'imposition','Attestation employeur','Relevé bancaire']),subject:'Mise à jour dossier',postit:rnd()<.3?'Relancé par mail':'',workflow:pick(wf)};
    let r=rnd()<.65?'RM':'Compliance';
    for(let i=start;i<D.length;i++){
      out[D[i]+'|'+r].push(row);
      const x=rnd();
      if(r==='RM'&&x<.22)r='Compliance';else if(r==='Compliance'&&x<.12)r='RM';else if(r==='Compliance'&&x<.24)break;else if(r==='RM'&&x<.25)break;
    }
  }
  snaps=Object.entries(out).map(([id,rows])=>{const[d,r]=id.split('|');return {id,date:d,resp:r,file:'exemple',rows}});
  demo=true;
  if(!hadReal){await clearAll();for(const s of snaps)await saveSnap(s)} // gardées après rechargement, jusqu'au premier vrai import
  rebuild();
};

/* ---------- connexion ---------- */
function showLogin(msg){
  USER=null;try{sessionStorage.removeItem(USER_KEY)}catch(e){}
  if($('#dlg').open)$('#dlg').close();
  document.body.classList.remove('auth','rm');
  const names=rmNames();
  $('#lu').innerHTML=`<option value="${ADMIN}">Admin</option>`+names.map(n=>`<option value="${esc(n)}">${esc(n)}</option>`).join('');
  $('#lp').value='';$('#lerr').textContent=msg||'';$('#lgo').disabled=false;$('#lgo').textContent='Se connecter';$('#banner')?.remove();
  loginHint();
  $('#lp').focus();
}
function loginHint(){
  const u=$('#lu').value,h=[];
  if(!rmNames().length)h.push("Aucune donnée chargée, donc aucun profil RM : connecte-toi en admin puis importe des exports (ou clique sur « Données d'exemple »).");
  if(u===ADMIN&&ACC.admin==='admin')h.push("Mot de passe admin par défaut : « admin » (à changer dans « Accès RM »).");
  if(u&&u!==ADMIN&&!customPwd(u))h.push(`Mot de passe par défaut d'un RM : son nom tel qu'il apparaît dans la liste (« ${u} »).`);
  $('#lhint').textContent=h.join(' ');
}
$('#lu').addEventListener('change',()=>{$('#lerr').textContent='';loginHint();$('#lp').focus()});
function enter(u){
  USER=u;try{sessionStorage.setItem(USER_KEY,JSON.stringify(u))}catch(e){}
  for(const k in F)F[k]='';['from','to','q'].forEach(k=>$('#'+k).value='');
  if(isRM())$('#persp').value='RM';else try{const p=localStorage.getItem('crm-persp');if(p)$('#persp').value=p}catch(e){}
  document.body.classList.add('auth');document.body.classList.toggle('rm',isRM());
  $('#who').textContent=isRM()?USER.name:'Admin';
  rebuild();
}
$('#loginf').addEventListener('submit',e=>{
  e.preventDefault();const u=$('#lu').value;
  if(!$('#lu').options.length){$('#lerr').textContent='Chargement des données en cours, patiente un instant.';return}
  if(!checkPwd(u,$('#lp').value)){$('#lerr').textContent='Mot de passe incorrect.';$('#lp').select();return}
  enter(u===ADMIN?{role:'admin'}:{role:'rm',name:u});
});
$('#logout').onclick=()=>showLogin();

/* ---------- gestion des accès RM (admin) ---------- */
function renderAcc(){
  if(isRM())return;
  const names=rmNames(),cnt=new Map();
  M.crms.forEach(c=>cnt.set(c.row.rm,(cnt.get(c.row.rm)||0)+1));
  $('#accsum').textContent=`Accès RM (mots de passe) : ${names.length} RM`;
  $('#acclist').innerHTML=names.length?`<table><thead><tr><th>RM</th><th class="num">CRM suivis</th><th>Mot de passe</th><th>Type</th></tr></thead><tbody>${names.map(n=>{const c=customPwd(n);
    return `<tr><td>${esc(n)}</td><td class="num">${cnt.get(n)}</td><td><input type="text" data-pw="${esc(n)}" value="${esc(c)}" placeholder="${esc(n)}" autocomplete="off"></td><td>${c?'Personnalisé':'Nom du RM'}</td></tr>`}).join('')}</tbody></table>`
    :'<p class="note">Importe des exports : la liste des RM apparaîtra ici.</p>';
  $('#admpw').value=ACC.admin;
}
$('#acclist').addEventListener('input',e=>{
  const n=e.target.dataset.pw;if(n==null)return;
  const v=e.target.value.trim();if(v)ACC.rm[n]=v;else delete ACC.rm[n];
  saveAcc();e.target.closest('tr').cells[3].textContent=v?'Personnalisé':'Nom du RM';$('#accmsg').textContent='Enregistré.';
});
$('#accreset').onclick=()=>{ACC.rm={};saveAcc();renderAcc();$('#accmsg').textContent='Tous les mots de passe RM sont revenus au nom du RM.'};
$('#admpw').addEventListener('change',e=>{
  const v=e.target.value.trim();
  if(!v){e.target.value=ACC.admin;$('#accmsg').textContent='Le mot de passe admin ne peut pas être vide.';return}
  ACC.admin=v;saveAcc();$('#accmsg').textContent='Mot de passe admin enregistré.';
});

/* ---------- démarrage ---------- */
(async()=>{
  try{const p=localStorage.getItem('crm-persp');if(p)$('#persp').value=p}catch(e){}
  idb=await dbOpen();
  const all=await loadAll();
  snaps=Array.isArray(all)?all:[];
  demo=snaps.length>0&&snaps.every(s=>s.file==='exemple');
  const ns=await loadNotes();SUIVI=Array.isArray(ns)?ns:[];
  if(!demo)dropTmpNotes(); // notes laissées par des données d'exemple qui ne sont plus là
  rebuild();
  let u=null;try{u=JSON.parse(sessionStorage.getItem(USER_KEY))}catch(e){}
  if(u&&(u.role==='admin'||(u.role==='rm'&&rmNames().includes(u.name))))enter(u);else showLogin();
})();
}
