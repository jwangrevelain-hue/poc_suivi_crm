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
const F={from:'',to:'',q:'',team:'',rm:'',type:'',statut:'',workflow:''};

/* ---------- stockage local (IndexedDB) ---------- */
let idb=null;
const dbOpen=()=>new Promise(res=>{try{const r=indexedDB.open('suivi-crm',1);r.onupgradeneeded=()=>r.result.createObjectStore('snaps',{keyPath:'id'});r.onsuccess=()=>res(r.result);r.onerror=()=>res(null)}catch(e){res(null)}});
const tx=(mode,fn)=>new Promise(res=>{if(!idb)return res(null);try{const t=idb.transaction('snaps',mode);const st=t.objectStore('snaps');const out=fn(st);t.oncomplete=()=>res(out&&out.result);t.onerror=()=>res(null)}catch(e){res(null)}});
const saveSnap=s=>tx('readwrite',st=>st.put(s));
const delSnap=id=>tx('readwrite',st=>st.delete(id));
const clearAll=()=>tx('readwrite',st=>st.clear());
const loadAll=()=>tx('readonly',st=>st.getAll());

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
    if(demo){snaps=[];demo=false}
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
  const opts=k=>{const vals=[...new Set(M.crms.map(c=>c.row[k]).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'fr'));const el=$('#f_'+k),cur=F[k];el.innerHTML=`<option value="">Tous</option>`+vals.map(v=>`<option${v===cur?' selected':''}>${esc(v)}</option>`).join('')};
  ['team','rm','type','statut','workflow'].forEach(opts);
  if(M.D.length){$('#from').min=$('#to').min=M.D[0];$('#from').max=$('#to').max=M.D.at(-1)}
  renderSnaps();render();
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
  const nb=new Set(M.crms.map(c=>c.ref)).size;
  $('#sub').textContent=M.D.length?`${M.D.length} exports du ${fr(M.D[0])} au ${fr(M.D.at(-1))} · ${nb} CRM suivis`:"Glisse les exports RM et Compliance pour reconstruire l'historique.";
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
    if(q&&!norm(c.ref).includes(q)&&!norm(r.client).includes(q))return false;
    for(const k of['team','rm','type','statut','workflow'])if(F[k]&&r[k]!==F[k])return false;
    return true});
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
    c.lastSeen=null;if(!st[i1]){for(let i=i1;i>=0;i--)if(st[i]){c.lastSeen=D[i];break}}
  }
  return {D,i0,i1,crms,ev,runs};
}

function render(){
  if(!M||!M.D.length)return;
  const V=view(),{D,i0,i1,crms,ev,runs}=V,pl=P()==='ALL'?'RM + Compliance':P();
  renderChips();
  const stockAt=i=>crms.filter(c=>inP(c.st[i])).length;
  const now=stockAt(i1),prev=i1>0?stockAt(i1-1):null;
  const inN=ev.filter(e=>e.eff==='in').length,outN=ev.filter(e=>e.eff==='out').length;
  const closed=runs.filter(r=>r.e>=0&&r.s>0&&r.e>=Math.max(1,i0)&&r.e<=i1).map(r=>days(D[r.s],D[r.e])).sort((a,b)=>a-b);
  const avg=closed.length?Math.round(closed.reduce((a,b)=>a+b,0)/closed.length):null;
  const med=closed.length?closed[Math.floor(closed.length/2)]:null;
  const late=crms.filter(c=>c.late).length;
  const ping=crms.filter(c=>c.transfers>=2).length;
  const toCo=ev.filter(e=>e.a==='RM'&&e.b==='Compliance').length,toRm=ev.filter(e=>e.a==='Compliance'&&e.b==='RM').length;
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
  $('#breaks').innerHTML=br('RM team','team')+br('Type de déficience','type')+br('Statut','statut')+br('Workflow','workflow')+br('RM','rm');
  // table CRM
  const sc=$('#scope').value;
  let list=crms.filter(c=>sc==='all'?true:sc==='passed'?c.passed:c.curIn);
  if($('#lateonly').checked)list=list.filter(c=>c.late);
  const key={ref:c=>c.ref,client:c=>c.row.client,cur:c=>c.cur||'',since:c=>c.since??-1,tr:c=>c.transfers,due:c=>c.row.due||'',statut:c=>c.row.statut,team:c=>c.row.team,rm:c=>c.row.rm,type:c=>c.row.type}[sortK];
  list.sort((a,b)=>{const x=key(a),y=key(b);return (typeof x==='number'?x-y:String(x).localeCompare(String(y),'fr',{numeric:true}))*sortD});
  TABLE=list;
  const cols=[['ref','N° CRM'],['client','Client id'],['cur','Responsabilité au '+frs(D[i1])],['since','Depuis (j)',1],['tr','Transferts',1],['due','Échéance'],['statut','Statut'],['team','RM team'],['rm','RM'],['type','Type de déficience']];
  $('#tcrm').textContent=`CRM (${list.length})`;
  $('#tbl').innerHTML=`<thead><tr>${cols.map(([k,l,n])=>`<th data-s="${k}" class="${n?'num':''}">${l}${sortK===k?(sortD>0?' ▲':' ▼'):''}</th>`).join('')}</tr></thead><tbody>${list.slice(0,400).map(c=>`<tr data-ref="${esc(c.ref)}"><td><b>${esc(c.ref)}</b></td><td>${esc(c.row.client)}</td><td>${c.cur?respTag(c.cur):`<span class="tag off">Sorti</span> <span class="note">vu le ${frs(c.lastSeen)}</span>`}</td><td class="num">${c.since==null?'':(c.sinceCens?'≥ ':'')+c.since}</td><td class="num">${c.transfers}</td><td class="${c.late?'late':''}">${esc(fr(c.row.due)||c.row.due)}</td><td>${esc(c.row.statut)}</td><td>${esc(c.row.team)}</td><td>${esc(c.row.rm)}</td><td>${esc(c.row.type)}</td></tr>`).join('')}</tbody>`;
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
  const c=M.crms.find(x=>x.ref===ref);if(!c)return;const D=M.D;
  const evs=[];for(let i=1;i<D.length;i++){const a=c.st[i-1],b=c.st[i];if(a!==b)evs.push({d:D[i],t:!a?'Apparaît chez '+b:!b?'Disparaît des exports (était chez '+a+')':`Transfert ${a} → ${b}`})}
  const first=D[c.st.findIndex(Boolean)];
  const tot={};c.st.forEach((s,i)=>{if(s&&i<D.length-1)tot[s]=(tot[s]||0)+days(D[i],D[i+1])});
  $('#dlgc').innerHTML=`<div class="head"><h2>${esc(c.ref)}</h2><button id="dclose">Fermer</button></div>
  <div>${respTag(c.st.at(-1))} <span class="note">Vu pour la première fois le ${fr(first)}${c.st[0]?' (déjà présent au premier export)':''}</span></div>
  <div class="tl">${c.st.map((s,i)=>`<span class="${s==='Les deux'?'both':s||''}" title="${fr(D[i])} : ${esc(s||'absent')}"></span>`).join('')}</div>
  <div class="note" style="display:flex;justify-content:space-between"><span>${frs(D[0])}</span><span>${frs(D.at(-1))}</span></div>
  <p>${Object.entries(tot).map(([k,v])=>`<b>${v} j</b> chez ${esc(k)}`).join(' · ')||''}</p>
  <h3>Historique</h3>${evs.length?`<ul>${evs.map(e=>`<li>${fr(e.d)} : ${esc(e.t)}</li>`).join('')}</ul>`:'<p class="note">Aucun mouvement détecté.</p>'}
  <dl class="kv">${Object.keys(LABEL).filter(k=>k!=='ref').map(k=>`<dt>${LABEL[k]}</dt><dd>${esc((k==='open'||k==='due')?fr(c.row[k])||c.row[k]:c.row[k])||'–'}</dd>`).join('')}</dl>`;
  $('#dlg').showModal();
}
$('#dlg').addEventListener('click',e=>{if(e.target.id==='dclose'||e.target.id==='dlg')$('#dlg').close()});
document.addEventListener('click',e=>{
  const tr=e.target.closest('tr[data-ref]');if(tr){openCrm(tr.dataset.ref);return}
  const th=e.target.closest('th[data-s]');if(th){const k=th.dataset.s;if(sortK===k)sortD=-sortD;else{sortK=k;sortD=1}render();return}
  const b=e.target.closest('.bar');if(b){F[b.dataset.k]=b.dataset.v==='(vide)'?'':b.dataset.v;$('#f_'+b.dataset.k).value=F[b.dataset.k];render()}
});

/* ---------- filtres ---------- */
function renderChips(){
  const on=Object.entries(F).filter(([k,v])=>v);
  $('#chips').innerHTML=on.length?on.map(([k,v])=>`<span class="chip">${esc({from:'Du',to:'Au',q:'Recherche'}[k]||LABEL[k])} : ${esc(k==='from'||k==='to'?fr(v):v)}</span>`).join('')+'<button id="clr" style="padding:3px 10px;font-size:13px">Effacer les filtres</button>':'';
}
$('#chips').addEventListener('click',e=>{if(e.target.id!=='clr')return;for(const k in F)F[k]='';['from','to','q'].forEach(k=>$('#'+k).value='');['team','rm','type','statut','workflow'].forEach(k=>$('#f_'+k).value='');render()});
['from','to','q'].forEach(k=>$('#'+k).addEventListener('input',e=>{F[k]=e.target.value;render()}));
['team','rm','type','statut','workflow'].forEach(k=>$('#f_'+k).addEventListener('change',e=>{F[k]=e.target.value;render()}));
['persp','gran','scope','lateonly'].forEach(id=>$('#'+id).addEventListener('change',()=>{try{localStorage.setItem('crm-persp',$('#persp').value)}catch(e){}render()}));

/* ---------- import / sauvegarde ---------- */
const drop=$('#drop');
['dragenter','dragover'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.add('over')}));
['dragleave','drop'].forEach(t=>drop.addEventListener(t,e=>{e.preventDefault();drop.classList.remove('over')}));
drop.addEventListener('drop',e=>readFiles([...e.dataTransfer.files]));
$('#pick').onclick=e=>{e.preventDefault();$('#file').click()};
$('#file').onchange=e=>{readFiles([...e.target.files]);e.target.value=''};
function download(name,text,type){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([text],{type}));a.download=name;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},500)}
$('#bk').onclick=()=>download(`suivi-crm-sauvegarde-${ymdLocal(new Date())}.json`,JSON.stringify(snaps),'application/json');
$('#restb').onclick=e=>{e.preventDefault();$('#rest').click()};
$('#rest').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{const arr=JSON.parse(await f.text());if(!Array.isArray(arr))throw 0;demo=false;snaps=arr;await clearAll();for(const s of arr)await saveSnap(s);rebuild()}catch(_){$('#warns').innerHTML='<div class="warn">Ce fichier n\'est pas une sauvegarde valide.</div>'}e.target.value=''};
let wipeArm=false;
$('#wipe').onclick=async()=>{if(!wipeArm){wipeArm=true;$('#wipe').textContent='Confirmer : tout effacer ?';setTimeout(()=>{wipeArm=false;$('#wipe').textContent='Tout effacer'},4000);return}
  wipeArm=false;$('#wipe').textContent='Tout effacer';snaps=[];demo=false;await clearAll();rebuild()};
$('#csv').onclick=()=>{const D=M.D,cols=['ref','client','statut','open','due','rm','team','type','topic','doc','subject','workflow'];
  const q=v=>'"'+String(v??'').replace(/"/g,'""')+'"';
  const lines=[[...cols.map(k=>LABEL[k]),'Responsabilité actuelle','Depuis (j)','Transferts'].map(q).join(';'),...TABLE.map(c=>[...cols.map(k=>c.row[k]),c.cur||'Sorti',c.since??'',c.transfers].map(q).join(';'))];
  download(`crm-${D.at(-1)}.csv`,'﻿'+lines.join('\n'),'text/csv')};

/* ---------- données d'exemple ---------- */
$('#demo').onclick=()=>{
  let sd=7;const rnd=()=>(sd=sd*16807%2147483647)/2147483647,pick=a=>a[Math.floor(rnd()*a.length)];
  const teams=['Private Banking 1','Private Banking 2','Corporate','Wealth Mgmt','Retail Premium'],rms=['A. Martin','L. Bernard','S. Dubois','K. Petit','M. Moreau','J. Laurent','C. Garcia'];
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
  demo=true;rebuild();
};

/* ---------- démarrage ---------- */
(async()=>{
  try{const p=localStorage.getItem('crm-persp');if(p)$('#persp').value=p}catch(e){}
  idb=await dbOpen();
  const all=await loadAll();
  snaps=Array.isArray(all)?all:[];
  rebuild();
})();
}
