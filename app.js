// Prop firm tracker — vanilla JS + Supabase. Cada cuenta es una fila (id, data jsonb) de la tabla pf_accounts.
{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CFG=window.PFT_CONFIG||{};const T=CFG.table||'pf_accounts';const SET_ID='__settings';
const ST={eval:['En evaluación','st-eval'],failed:['Eval suspendida','st-failed'],funded:['Fondeada','st-funded'],blown:['Fondeada perdida','st-blown'],closed:['Cerrada / retirada','st-closed']};
const FUNDED=['funded','blown','closed'];
let A=[],S={rate:0.86},sb=null,user=null,mode='loading',loaded=false,filter='activas',q='',undoFn=null,draft=null,tt=0;
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const eur=(v,c)=>(Number(v)||0)*(c==='USD'?Number(S.rate)||0:1);
const fE=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const fU=new Intl.NumberFormat('es-ES',{style:'currency',currency:'USD',maximumFractionDigits:0});
const money=(v,c)=>isFinite(v)?(c==='USD'?fU:fE).format(v):'—';
const pct=v=>isFinite(v)?Math.round(v*100)+' %':'—';
const dd=v=>isFinite(v)?Math.round(v)+' días':'—';
const days=(a,b)=>(new Date(b+'T12:00')-new Date(a+'T12:00'))/864e5;
const fD=s=>s?new Date(s+'T12:00').toLocaleDateString('es-ES',{day:'numeric',month:'short',year:'2-digit'}):'—';
const uid=()=>'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const setStatus=t=>{$('#status').textContent=t};

// ---------- estadísticas ----------
function stats(list){
  const r={n:list.length,spent:0,paid:0,nPay:0,funded:0,failed:0,evalAct:0,fundAct:0,paidAcc:0,dP:[],dL:[]};
  for(const a of list){
    r.spent+=eur(a.price,a.priceCur);const p=a.payouts||[];
    for(const x of p){r.paid+=eur(x.amount,x.cur);r.nPay++}
    if(p.length)r.paidAcc++;
    if(a.status==='eval')r.evalAct++;if(a.status==='failed')r.failed++;if(a.status==='funded')r.fundAct++;
    if(FUNDED.includes(a.status)){r.funded++;if(a.buyDate&&a.fundedDate)r.dP.push(days(a.buyDate,a.fundedDate))}
    if(a.status==='blown'&&a.fundedDate&&a.endDate)r.dL.push(days(a.fundedDate,a.endDate));
  }
  const avg=x=>x.length?x.reduce((s,v)=>s+v,0)/x.length:NaN;
  Object.assign(r,{net:r.paid-r.spent,roi:r.spent?(r.paid-r.spent)/r.spent:NaN,pass:(r.funded+r.failed)?r.funded/(r.funded+r.failed):NaN,
    payRate:r.funded?r.paidAcc/r.funded:NaN,cpf:r.funded?r.spent/r.funded:NaN,ppf:r.funded?r.paid/r.funded:NaN,avgPay:r.nPay?r.paid/r.nPay:NaN,avgPass:avg(r.dP),avgLife:avg(r.dL)});
  return r;
}
function monthly(){
  const m={};const add=(k,f,v)=>{if(!k)return;k=k.slice(0,7);(m[k]??={spent:0,paid:0})[f]+=v};
  for(const a of A){add(a.buyDate,'spent',eur(a.price,a.priceCur));for(const x of a.payouts||[])add(x.date,'paid',eur(x.amount,x.cur))}
  const ks=Object.keys(m).sort();if(!ks.length)return[];
  let [y,mo]=ks[0].split('-').map(Number);const end=[today().slice(0,7),ks.at(-1)].sort().at(-1);const out=[];
  while(true){const k=y+'-'+String(mo).padStart(2,'0');out.push({k,...(m[k]||{spent:0,paid:0})});if(k>=end||out.length>120)break;if(++mo>12){mo=1;y++}}
  let c=0;for(const o of out)o.cum=c+=o.paid-o.spent;return out.slice(-18);
}

// ---------- vistas ----------
function renderLogin(){
  $('#v-login').innerHTML=`<div class="band"><form class="login" id="fl"><h1 style="font-size:36px">Entrar</h1>
  <p class="mute" style="margin:0">Usa la misma cuenta de Supabase que en CRT Desk.</p>
  <label>Email<input name="email" type="email" autocomplete="email" required></label>
  <label>Contraseña<input name="pass" type="password" autocomplete="current-password"></label>
  <button class="btn pri">Entrar</button><button type="button" class="btn" data-act="magic">Enviarme un enlace por email</button></form></div>`;
  $('#fl').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);setStatus('Entrando…');
    const {error}=await sb.auth.signInWithPassword({email:String(f.get('email')),password:String(f.get('pass'))});
    if(error)setStatus('No se pudo entrar: '+error.message)};
}
function renderResumen(){
  const v=$('#v-resumen');
  if(!loaded){v.innerHTML='<div class="band empty"><p class="mute">Cargando tus cuentas…</p></div>';return}
  if(!A.length){v.innerHTML=`<div class="band empty"><h2>Aún no hay cuentas</h2><p class="mute">Añade la primera evaluación que compraste y el resumen se calcula solo.</p><button class="btn pri" data-act="new">+ Añadir cuenta</button></div>`;return}
  const r=stats(A);const sign=r.net>=0;
  const K=[['Gastado en cuentas',money(r.spent),'neg'],['Cobrado en payouts',money(r.paid),'pos'],['Neto',money(r.net),sign?'pos':'neg'],['ROI',pct(r.roi),sign?'pos':'neg'],
    ['Evaluaciones pasadas',pct(r.pass)+` <small class="mute">(${r.funded}/${r.funded+r.failed})</small>`,''],['Fondeadas que cobran',pct(r.payRate)+` <small class="mute">(${r.paidAcc}/${r.funded})</small>`,''],
    ['Coste por fondeada',money(r.cpf),''],['Cobrado por fondeada',money(r.ppf),r.ppf>=r.cpf?'pos':'neg'],['Payout medio',money(r.avgPay),''],
    ['Días hasta fondear',dd(r.avgPass),''],['Vida de fondeada perdida',dd(r.avgLife),''],['Activas ahora',`${r.evalAct} eval · ${r.fundAct} fond.`,'']];
  const firms={};for(const a of A)(firms[a.firm||'Sin firma']??=[]).push(a);
  const rows=Object.entries(firms).map(([f,l])=>[f,stats(l)]).sort((a,b)=>b[1].spent-a[1].spent);
  const mx=Math.max(1,r.n);
  v.innerHTML=`<div class="band head"><h1>${sign?'Llevas':'Pierdes'} <span class="${sign?'pos':'neg'}">${money(Math.abs(r.net))}</span>${sign?' de beneficio':''} con prop firms</h1>
  <p class="mute">${r.n} cuentas compradas · ${money(r.spent)} gastados · ${money(r.paid)} cobrados en ${r.nPay} payout${r.nPay===1?'':'s'} · 1 $ = ${esc(S.rate)} €</p>
  <div class="kpis">${K.map(k=>`<div class="kpi"><b class="${k[2]}">${k[1]}</b><span>${k[0]}</span></div>`).join('')}</div></div>
  <div class="band grid2"><section><h2>Mes a mes</h2><div class="legend"><span><i style="background:var(--sl)"></i>Cobrado</span><span><i style="background:var(--red)"></i>Gastado</span><span><i style="background:var(--ink);height:3px;vertical-align:3px"></i>Neto acumulado</span></div><div class="fig"><svg id="chart" role="img" aria-label="Cobrado y gastado por mes con neto acumulado"></svg></div></section>
  <section class="panel"><h2>Embudo</h2><div class="fun">${[['Compradas',r.n],['Fondeadas',r.funded],['Con al menos un payout',r.paidAcc]].map(([l,n])=>`<div><div class="row"><span>${l}</span><b class="num">${n}</b></div><div class="bar" style="width:${n/mx*100}%"></div></div>`).join('')}</div>
  <p class="mute" style="font-size:14px;margin:14px 0 0">Cada fondeada te cuesta ${money(r.cpf)} en evaluaciones; de media te ha devuelto ${money(r.ppf)}.</p></section></div>
  <div class="band"><h2>Por firma</h2><div class="scroll"><table><thead><tr><th>Firma</th><th>Compradas</th><th>Gastado</th><th>Fondeadas</th><th>% paso</th><th>Con payout</th><th>Cobrado</th><th>Neto</th><th>ROI</th></tr></thead><tbody>
  ${rows.map(([f,s])=>`<tr><td>${esc(f)}</td><td>${s.n}</td><td>${money(s.spent)}</td><td>${s.funded}</td><td>${pct(s.pass)}</td><td>${s.paidAcc}</td><td>${money(s.paid)}</td><td class="${s.net>=0?'pos':'neg'}">${money(s.net)}</td><td class="${s.net>=0?'pos':'neg'}">${pct(s.roi)}</td></tr>`).join('')}</tbody></table></div></div>`;
  ro.observe($('#chart'));drawChart();
}
function drawChart(){
  const s=$('#chart');if(!s)return;const W=s.clientWidth,H=s.clientHeight;if(!W||!H)return;
  const m=monthly();if(!m.length){s.innerHTML='';return}
  const nar=W<520,pl=nar?6:54,pr=8,pt=12,pb=26;const sc=Math.max(1,...m.map(x=>Math.max(x.paid,x.spent,Math.abs(x.cum))));
  const half=(H-pt-pb)/2,mid=pt+half,y=v=>mid-v/sc*half,bw=(W-pl-pr)/m.length,w=Math.max(2,bw*.62);
  let g='';
  if(!nar)for(const t of[sc,sc/2,0,-sc/2,-sc])g+=`<line x1="${pl}" x2="${W-pr}" y1="${y(t)}" y2="${y(t)}" stroke="var(--line)"/><text x="${pl-6}" y="${y(t)+4}" text-anchor="end" font-size="11" fill="var(--mute)">${esc(fE.format(t))}</text>`;
  else g+=`<line x1="${pl}" x2="${W-pr}" y1="${mid}" y2="${mid}" stroke="var(--line)"/>`;
  const step=Math.ceil(m.length/(nar?6:12));
  m.forEach((o,i)=>{const x=pl+i*bw+(bw-w)/2;
    if(o.paid)g+=`<rect x="${x}" y="${y(o.paid)}" width="${w}" height="${mid-y(o.paid)}" fill="var(--sl)"><title>${esc(o.k)} cobrado ${esc(fE.format(o.paid))}</title></rect>`;
    if(o.spent)g+=`<rect x="${x}" y="${mid}" width="${w}" height="${y(-o.spent)-mid}" fill="var(--red)"><title>${esc(o.k)} gastado ${esc(fE.format(o.spent))}</title></rect>`;
    if(i%step===0){const[yy,mm]=o.k.split('-');g+=`<text x="${pl+i*bw+bw/2}" y="${H-6}" text-anchor="middle" font-size="11" fill="var(--mute)">${MES[mm-1]}${mm==='01'||i===0?' '+yy.slice(2):''}</text>`}});
  g+=`<polyline points="${m.map((o,i)=>`${pl+i*bw+bw/2},${y(o.cum)}`).join(' ')}" fill="none" stroke="var(--ink)" stroke-width="2.5"/>`+m.map((o,i)=>`<circle cx="${pl+i*bw+bw/2}" cy="${y(o.cum)}" r="3" fill="var(--ink)"><title>Neto acumulado ${esc(fE.format(o.cum))}</title></circle>`).join('');
  s.innerHTML=g;
}
const ro=new ResizeObserver(()=>drawChart());

function renderCuentas(){
  const v=$('#v-cuentas');
  if(!loaded){v.innerHTML='<div class="band empty"><p class="mute">Cargando tus cuentas…</p></div>';return}
  const F={activas:a=>a.status==='eval'||a.status==='funded',eval:a=>a.status==='eval',funded:a=>a.status==='funded',cerradas:a=>['failed','blown','closed'].includes(a.status),todas:()=>true};
  const L=A.filter(F[filter]).filter(a=>!q||((a.firm||'')+' '+(a.program||'')+' '+(a.notes||'')).toLowerCase().includes(q)).sort((a,b)=>(b.buyDate||'').localeCompare(a.buyDate||''));
  const chips=[['activas','Activas'],['eval','En evaluación'],['funded','Fondeadas'],['cerradas','Cerradas'],['todas','Todas']];
  v.innerHTML=`<div class="band"><div class="bar-f">${chips.map(([k,l])=>`<button class="chip" data-act="filter" data-f="${k}" aria-pressed="${filter===k}">${l} <span class="mute">${A.filter(F[k]).length}</span></button>`).join('')}<input id="q" type="search" placeholder="Buscar firma o nota" value="${esc(q)}" aria-label="Buscar"></div>
  <div>${L.length?L.map(row).join(''):`<div class="empty"><p class="mute">${A.length?'No hay cuentas con este filtro.':'Aún no hay cuentas.'}</p><button class="btn pri" data-act="new">+ Añadir cuenta</button></div>`}</div>
  <details><summary>Ajustes y datos</summary>
  <p><label style="max-width:240px">Cambio: 1 $ en € <input id="rate" type="number" step="0.01" min="0" value="${esc(S.rate)}"></label></p>
  <p class="mute" style="font-size:14px">Exportar: copia todas tus cuentas en JSON. Importar: pega un JSON con el mismo formato (una lista de cuentas). Si una cuenta trae el mismo id que otra ya guardada, la sustituye.</p>
  <div class="foot" style="justify-content:flex-start"><button class="btn sm" data-act="copy">Copiar JSON</button><button class="btn sm" data-act="import">Importar JSON pegado</button>${mode==='cloud'?'<button class="btn sm" data-act="logout">Cerrar sesión</button>':''}</div>
  <textarea id="io" aria-label="JSON de cuentas" placeholder='[{"firm":"Lucid","program":"Flex 25K","price":49,"buyDate":"2026-12-01","status":"eval","payouts":[]}]'></textarea>
  <p class="mute" style="font-size:13px">${mode==='cloud'?'Sincronizado con Supabase'+(user?.email?' · '+esc(user.email):''):'Modo local: los datos solo se guardan en este navegador.'}</p></details></div>`;
}
function row(a){
  const[l,c]=ST[a.status]||ST.eval;const p=(a.payouts||[]).reduce((s,x)=>s+eur(x.amount,x.cur),0);const n=(a.payouts||[]).length;
  const acts={eval:[['pass','Pasada'],['fail','Suspendida']],funded:[['payout','+ Payout'],['blown','Perdida'],['close','Cerrar']]}[a.status]||[];
  return `<article class="acc"><div><b>${esc(a.firm)}</b> ${esc(a.program)}<small>Comprada ${fD(a.buyDate)} · ${money(Number(a.price)||0,a.priceCur)}${a.fundedDate?' · fondeada '+fD(a.fundedDate):''}${a.notes?' · '+esc(a.notes):''}</small></div>
  <span class="pill ${c}">${l}</span><div class="num ${p?'pos':'mute'}">${p?money(p)+` <small>${n} payout${n>1?'s':''}</small>`:'—'}</div>
  <div class="acts">${acts.map(([k,t])=>`<button class="btn sm" data-act="${k}" data-id="${esc(a.id)}">${t}</button>`).join('')}<button class="btn sm" data-act="edit" data-id="${esc(a.id)}">Editar</button></div></article>`;
}
function render(){
  const login=mode==='login';
  $('#v-login').hidden=!login;document.querySelector('header nav').hidden=login;document.querySelector('header [data-act=new]').hidden=login;
  const view=login?'login':location.hash==='#cuentas'?'cuentas':'resumen';
  $('#v-resumen').hidden=view!=='resumen';$('#v-cuentas').hidden=view!=='cuentas';
  for(const t of['resumen','cuentas'])$('#t-'+t).toggleAttribute('aria-current',t===view);
  if(view==='login')return;
  if(view==='resumen')renderResumen();else{const f=document.activeElement?.id;renderCuentas();if(f==='q'){const i=$('#q');i.focus();i.setSelectionRange(i.value.length,i.value.length)}}
}

// ---------- almacenamiento ----------
const cacheKey=()=>'pft_'+(user?.id||'local');
function cache(){try{localStorage.setItem(cacheKey(),JSON.stringify({A,S}))}catch(_){}}
function readCache(){try{const c=JSON.parse(localStorage.getItem(cacheKey())||'null');if(c){A=c.A||[];S={...S,...(c.S||{})};return true}}catch(_){}return false}
async function pull(){
  const {data,error}=await sb.from(T).select('id,data');
  if(error){setStatus('No se pudieron leer las cuentas: '+error.message);return}
  A=data.filter(r=>r.id!==SET_ID).map(r=>({...r.data,id:r.id}));
  const st=data.find(r=>r.id===SET_ID);if(st)S={...S,...st.data};
  loaded=true;cache();setStatus('');if(!draft)render();
}
async function put(rows){
  if(mode!=='cloud'){cache();return true}
  const {error}=await sb.from(T).upsert(rows.map(r=>({user_id:user.id,id:r.id,data:r.data,updated_at:new Date().toISOString()})),{onConflict:'user_id,id'});
  if(error){setStatus('No se pudo guardar: '+error.message);return false}cache();return true;
}
async function save(a){const i=A.findIndex(x=>x.id===a.id);if(i>=0)A[i]=a;else A.push(a);render();return put([{id:a.id,data:a}])}
async function saveMany(list){for(const a of list){const i=A.findIndex(x=>x.id===a.id);if(i>=0)A[i]=a;else A.push(a)}render();return put(list.map(a=>({id:a.id,data:a})))}
async function remove(id){
  A=A.filter(x=>x.id!==id);render();
  if(mode!=='cloud'){cache();return}
  const {error}=await sb.from(T).delete().eq('id',id);if(error)setStatus('No se pudo borrar: '+error.message);else cache();
}
function toast(t,undo){const el=$('#toast');el.querySelector('span').textContent=t;el.querySelector('button').hidden=!undo;undoFn=undo;el.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>el.classList.remove('on'),6000)}
function change(id,patch,msg){const a=A.find(x=>x.id===id);if(!a)return;const prev=structuredClone(a);save({...structuredClone(a),...patch});toast(msg,()=>save(prev))}

// ---------- formularios ----------
const last=()=>{const s=[...A].sort((a,b)=>(b.buyDate||'').localeCompare(a.buyDate||''))[0];return s?{firm:s.firm,program:s.program,size:s.size,price:s.price,priceCur:s.priceCur}:{priceCur:'EUR'}};
function openAcc(a){
  const isNew=!a;draft=structuredClone(a||{id:'',...last(),buyDate:today(),status:'eval',payouts:[]});draft.payouts??=[];
  const firms=[...new Set(A.map(x=>x.firm).filter(Boolean))];
  $('#dlg').innerHTML=`<h2>${isNew?'Nueva cuenta':'Editar cuenta'}</h2><form id="fa"><div class="fg">
  <label>Firma<input name="firm" list="fls" required value="${esc(draft.firm)}"></label><datalist id="fls">${firms.map(f=>`<option value="${esc(f)}">`).join('')}</datalist>
  <label>Programa<input name="program" placeholder="Flex 25K" value="${esc(draft.program)}"></label>
  <label>Tamaño ($)<input name="size" type="number" min="0" step="any" value="${esc(draft.size)}"></label>
  <label>Precio pagado<span style="display:flex;gap:6px"><input name="price" type="number" min="0" step="any" required value="${esc(draft.price)}"><select name="priceCur" style="width:80px">${['EUR','USD'].map(c=>`<option ${draft.priceCur===c?'selected':''}>${c}</option>`).join('')}</select></span></label>
  <label>Fecha de compra<input name="buyDate" type="date" required value="${esc(draft.buyDate)}"></label>
  ${isNew?'<label>Cuántas iguales<input name="qty" type="number" min="1" max="20" value="1"></label>':`<label>Estado<select name="status">${Object.entries(ST).map(([k,[l]])=>`<option value="${k}" ${draft.status===k?'selected':''}>${l}</option>`).join('')}</select></label>`}
  ${isNew?'':`<label>Fecha fondeo<input name="fundedDate" type="date" value="${esc(draft.fundedDate)}"></label><label>Fecha fin<input name="endDate" type="date" value="${esc(draft.endDate)}"></label>`}
  <label class="w">Notas<input name="notes" value="${esc(draft.notes)}"></label></div>
  ${isNew?'':`<h2 style="font-size:18px;margin:18px 0 6px">Payouts</h2><div id="pl"></div>`}
  <div class="foot">${isNew?'':'<button type="button" class="btn del" data-act="del">Borrar</button>'}<button type="button" class="btn" data-act="close-dlg">Cancelar</button><button class="btn pri">Guardar</button></div></form>`;
  if(!isNew)renderPl();$('#ov').classList.add('on');$('#fa [name=firm]').focus();
  $('#fa').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),o={...draft};
    for(const k of['firm','program','priceCur','buyDate','status','fundedDate','endDate','notes'])if(f.has(k))o[k]=String(f.get(k)).trim();
    o.size=Number(f.get('size'))||0;o.price=Number(f.get('price'))||0;
    if(FUNDED.includes(o.status)&&!o.fundedDate)o.fundedDate=today();
    closeDlg();
    if(isNew){const n=Math.min(20,Math.max(1,Number(f.get('qty'))||1));saveMany(Array.from({length:n},(_,i)=>({...o,id:uid()+i})));toast(n>1?`${n} cuentas añadidas`:'Cuenta añadida')}
    else{save(o);toast('Cuenta guardada')}};
}
function renderPl(){
  const p=draft.payouts;
  $('#pl').innerHTML=(p.length?p.map((x,i)=>`<div class="prow"><span>${fD(x.date)}</span><b class="num pos">${money(Number(x.amount)||0,x.cur)}</b><button type="button" class="btn sm" data-act="pdel" data-i="${i}">Quitar</button></div>`).join(''):'<p class="mute" style="margin:4px 0">Sin payouts.</p>')+
  `<div class="fg" style="margin-top:10px;grid-template-columns:1fr 1fr auto;align-items:end"><label>Fecha<input id="pd" type="date" value="${today()}"></label><label>Importe ($)<input id="pa" type="number" min="0" step="any"></label><button type="button" class="btn" data-act="padd">Añadir</button></div>`;
}
function openPayout(id){
  const a=A.find(x=>x.id===id);if(!a)return;
  $('#dlg').innerHTML=`<h2>Payout · ${esc(a.firm)} ${esc(a.program)}</h2><form id="fp"><div class="fg"><label>Fecha<input name="date" type="date" required value="${today()}"></label>
  <label>Importe cobrado<span style="display:flex;gap:6px"><input name="amount" type="number" min="0" step="any" required><select name="cur" style="width:80px"><option>USD</option><option>EUR</option></select></span></label></div>
  <div class="foot"><button type="button" class="btn" data-act="close-dlg">Cancelar</button><button class="btn pri">Guardar payout</button></div></form>`;
  $('#ov').classList.add('on');$('#fp [name=amount]').focus();
  $('#fp').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target);closeDlg();
    change(id,{payouts:[...(a.payouts||[]),{date:String(f.get('date')),amount:Number(f.get('amount'))||0,cur:String(f.get('cur'))}]},'Payout guardado')};
}
function closeDlg(){$('#ov').classList.remove('on');draft=null}

// ---------- eventos ----------
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b){if(e.target.id==='ov')closeDlg();return}
  const id=b.dataset.id,t=today();
  ({new:()=>mode!=='login'&&openAcc(),edit:()=>openAcc(A.find(x=>x.id===id)),payout:()=>openPayout(id),'close-dlg':closeDlg,
    pass:()=>change(id,{status:'funded',fundedDate:t},'Marcada como fondeada'),fail:()=>change(id,{status:'failed',endDate:t},'Marcada como suspendida'),
    blown:()=>change(id,{status:'blown',endDate:t},'Fondeada marcada como perdida'),close:()=>change(id,{status:'closed',endDate:t},'Cuenta cerrada'),
    filter:()=>{filter=b.dataset.f;render()},undo:()=>{undoFn?.();undoFn=null;$('#toast').classList.remove('on')},
    del:()=>{const a=structuredClone(draft);closeDlg();remove(a.id);toast('Cuenta borrada',()=>save(a))},
    pdel:()=>{draft.payouts.splice(Number(b.dataset.i),1);renderPl()},
    padd:()=>{const v=Number($('#pa').value);if(!v)return;draft.payouts.push({date:$('#pd').value||t,amount:v,cur:'USD'});draft.payouts.sort((x,y)=>x.date.localeCompare(y.date));renderPl()},
    copy:async()=>{const j=JSON.stringify(A,null,1);$('#io').value=j;try{await navigator.clipboard.writeText(j);toast('JSON copiado')}catch(_){toast('Selecciona el texto y cópialo')}},
    import:async()=>{let d;try{d=JSON.parse($('#io').value)}catch(_){toast('El JSON no es válido');return}if(!Array.isArray(d)){toast('Tiene que ser una lista [ … ]');return}
      const list=d.filter(x=>x&&typeof x==='object').map((x,i)=>({firm:'',program:'',price:0,priceCur:'EUR',status:'eval',payouts:[],...x,id:String(x.id||uid()+i)}));
      if(await saveMany(list))toast(list.length+' cuentas importadas')},
    logout:async()=>{await sb.auth.signOut()},
    magic:async()=>{const em=$('#fl [name=email]').value;if(!em){toast('Escribe tu email');return}
      const {error}=await sb.auth.signInWithOtp({email:em,options:{emailRedirectTo:location.origin+location.pathname}});
      setStatus(error?'No se pudo enviar: '+error.message:'Te he enviado un enlace a '+em+'. Ábrelo en este dispositivo.')}
  })[b.dataset.act]?.();
});
document.addEventListener('input',e=>{if(e.target.id==='q'){q=e.target.value.toLowerCase();render()}});
document.addEventListener('change',async e=>{if(e.target.id==='rate'){S={...S,rate:Number(e.target.value)||0};if(await put([{id:SET_ID,data:S}]))toast('Cambio guardado');render()}});
document.addEventListener('keydown',e=>{if(e.key==='Escape')closeDlg()});
addEventListener('hashchange',render);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&mode==='cloud'&&!draft)pull()});

// ---------- arranque ----------
async function onSession(session){
  if(!session){user=null;mode='login';A=[];loaded=false;renderLogin();render();return}
  user=session.user;mode='cloud';if(readCache()){loaded=true}render();await pull();
}
(async()=>{
  render();
  if(!CFG.url||!CFG.key||!window.supabase){mode='local';readCache();loaded=true;setStatus('Modo local: falta configurar Supabase en config.js. Los datos se guardan solo en este navegador.');render();return}
  sb=supabase.createClient(CFG.url,CFG.key);
  const {data:{session}}=await sb.auth.getSession();await onSession(session);
  sb.auth.onAuthStateChange((ev,s)=>{if(ev==='SIGNED_IN'&&user?.id===s?.user?.id)return;if(ev==='SIGNED_IN'||ev==='SIGNED_OUT')onSession(s)});
})();
if('serviceWorker' in navigator)addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
}
