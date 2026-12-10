// Prop firm tracker — vanilla JS + Supabase. Cada cuenta es una fila (id, data jsonb) de la tabla pf_accounts.
{
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const CFG=window.PFT_CONFIG||{};const T=CFG.table||'pf_accounts';const SET_ID='__settings';
const ST={eval:['En evaluación','st-eval'],failed:['Eval suspendida','st-failed'],funded:['Fondeada','st-funded'],blown:['Fondeada perdida','st-blown'],closed:['Cerrada / retirada','st-closed']};
const FUNDED=['funded','blown','closed'];
const REASONS=['Trailing drawdown','Límite de pérdida diaria','Regla de consistencia','No seguí el plan / disciplina','Mala racha siguiendo el plan','Otro'];
let A=[],S={rate:0.86,budget:500},sb=null,user=null,mode='loading',loaded=false,filter='activas',q='',undoFn=null,draft=null,tt=0;
const today=()=>{const d=new Date();return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')};
const eur=(v,c)=>(Number(v)||0)*(c==='USD'?Number(S.rate)||0:1);
const fE=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:0});
const fE1=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:1});
const fU=new Intl.NumberFormat('es-ES',{style:'currency',currency:'USD',maximumFractionDigits:0});
const money=(v,c)=>isFinite(v)?(c==='USD'?fU:fE).format(v):'—';
const pct=v=>isFinite(v)?Math.round(v*100)+' %':'—';
const dd=v=>isFinite(v)?Math.round(v)+' días':'—';
const days=(a,b)=>(new Date(b+'T12:00')-new Date(a+'T12:00'))/864e5;
const fD=s=>s?new Date(s+'T12:00').toLocaleDateString('es-ES',{day:'numeric',month:'short',year:'2-digit'}):'—';
const uid=()=>'a'+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const MES=['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'];
const setStatus=t=>{$('#status').textContent=t};
// Intervalo de confianza de Wilson (95 %) para una proporción k/n
const wilson=(k,n,z=1.96)=>{if(!n)return null;const p=k/n,d=1+z*z/n,c=(p+z*z/(2*n))/d,h=z*Math.sqrt(p*(1-p)/n+z*z/(4*n*n))/d;return[Math.max(0,c-h),Math.min(1,c+h)]};
const ciTxt=ci=>ci?`IC 95 %: ${Math.round(ci[0]*100)}–${Math.round(ci[1]*100)} %`:'';

// ---------- estadísticas ----------
function stats(list){
  const r={n:list.length,spent:0,paid:0,nPay:0,funded:0,failed:0,evalAct:0,fundAct:0,paidAcc:0,dP:[]};
  for(const a of list){
    r.spent+=eur(a.price,a.priceCur);const p=a.payouts||[];
    for(const x of p){r.paid+=eur(x.amount,x.cur);r.nPay++}
    if(p.length)r.paidAcc++;
    if(a.status==='eval')r.evalAct++;if(a.status==='failed')r.failed++;if(a.status==='funded')r.fundAct++;
    if(FUNDED.includes(a.status)){r.funded++;if(a.buyDate&&a.fundedDate)r.dP.push(days(a.buyDate,a.fundedDate))}
  }
  const avg=x=>x.length?x.reduce((s,v)=>s+v,0)/x.length:NaN;const done=r.funded+r.failed;
  Object.assign(r,{net:r.paid-r.spent,roi:r.spent?(r.paid-r.spent)/r.spent:NaN,pass:done?r.funded/done:NaN,passCI:wilson(r.funded,done),
    payRate:r.funded?r.paidAcc/r.funded:NaN,payCI:wilson(r.paidAcc,r.funded),cpf:r.funded?r.spent/r.funded:NaN,ppf:r.funded?r.paid/r.funded:NaN,
    avgPay:r.nPay?r.paid/r.nPay:NaN,perPaying:r.paidAcc?r.paid/r.paidAcc:NaN,ev:r.n?(r.paid-r.spent)/r.n:NaN,avgPass:avg(r.dP)});
  r.need=r.funded&&r.paidAcc?r.cpf/r.perPaying:NaN; // % de fondeadas que deben cobrar para no perder
  return r;
}
function curve(){ // neto acumulado evento a evento: peor punto y peor caída desde un máximo
  const ev=[];for(const a of A){if(a.buyDate)ev.push([a.buyDate,0,-eur(a.price,a.priceCur)]);for(const x of a.payouts||[])if(x.date)ev.push([x.date,1,eur(x.amount,x.cur)])}
  ev.sort((a,b)=>a[0].localeCompare(b[0])||a[1]-b[1]);let c=0,peak=0,dd=0,low=0;
  for(const e of ev){c+=e[2];peak=Math.max(peak,c);dd=Math.max(dd,peak-c);low=Math.min(low,c)}
  return{dd,low};
}
function monthly(){
  const m={};const add=(k,f,v)=>{if(!k)return;k=k.slice(0,7);(m[k]??={spent:0,paid:0})[f]+=v};
  for(const a of A){add(a.buyDate,'spent',eur(a.price,a.priceCur));for(const x of a.payouts||[])add(x.date,'paid',eur(x.amount,x.cur))}
  const ks=Object.keys(m).sort();if(!ks.length)return[];
  let [y,mo]=ks[0].split('-').map(Number);const end=[today().slice(0,7),ks.at(-1)].sort().at(-1);const out=[];
  while(true){const k=y+'-'+String(mo).padStart(2,'0');out.push({k,...(m[k]||{spent:0,paid:0})});if(k>=end||out.length>120)break;if(++mo>12){mo=1;y++}}
  let c=0;for(const o of out)o.cum=c+=o.paid-o.spent;return out.slice(-18);
}
function groupTable(key,label){
  const g={};for(const a of A)(g[key(a)]??=[]).push(a);
  const rows=Object.entries(g).map(([f,l])=>[f,stats(l)]).sort((a,b)=>b[1].n-a[1].n);
  return `<div class="scroll"><table><thead><tr><th>${label}</th><th>Cuentas</th><th>Gastado</th><th>Fondeadas</th><th>% paso</th><th>Cobran</th><th>Cobrado</th><th>Neto</th><th>€ por cuenta</th></tr></thead><tbody>
  ${rows.map(([f,s])=>`<tr><td>${esc(f)}</td><td>${s.n}</td><td>${money(s.spent)}</td><td>${s.funded}</td><td>${pct(s.pass)}</td><td>${s.paidAcc}/${s.funded}</td><td>${money(s.paid)}</td><td class="${s.net>=0?'pos':'neg'}">${money(s.net)}</td><td class="${s.ev>=0?'pos':'neg'}">${isFinite(s.ev)?fE1.format(s.ev):'—'}</td></tr>`).join('')}</tbody></table></div>`;
}

// ---------- vistas ----------
function renderLogin(){
  $('#v-login').innerHTML=`<div class="band"><form class="login panel" id="fl"><h1 style="font-size:34px">Entrar</h1>
  <p class="mute" style="margin:0">Usa la misma cuenta de Supabase que en CRT Desk.</p>
  <label>Email<input name="email" type="email" autocomplete="email" required></label>
  <label>Contraseña<input name="pass" type="password" autocomplete="current-password"></label>
  <button class="btn pri">Entrar</button><button type="button" class="btn" data-act="magic">Enviarme un enlace por email</button></form></div>`;
  $('#fl').onsubmit=async e=>{e.preventDefault();const f=new FormData(e.target);setStatus('Entrando…');
    const {error}=await sb.auth.signInWithPassword({email:String(f.get('email')),password:String(f.get('pass'))});
    if(error)setStatus('No se pudo entrar: '+error.message)};
}
const SUN=`<svg class="sun" viewBox="0 0 100 100" aria-hidden="true"><defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffd36b"/><stop offset="1" stop-color="#ff4fc8"/></linearGradient>
<mask id="sm"><rect width="100" height="100" fill="#fff"/>${[56,64,71,77,82,86].map((y,i)=>`<rect x="0" y="${y}" width="100" height="${1.6+i*.5}" fill="#000"/>`).join('')}</mask></defs><circle cx="50" cy="50" r="44" fill="url(#sg)" mask="url(#sm)"/></svg>`;

function renderResumen(){
  const v=$('#v-resumen');
  if(!loaded){v.innerHTML='<div class="band empty"><p class="mute">Cargando tus cuentas…</p></div>';return}
  if(!A.length){v.innerHTML=`<div class="band empty"><h2>Aún no hay cuentas</h2><p class="mute">Añade la primera evaluación que compraste y el resumen se calcula solo.</p><button class="btn pri" data-act="new">+ Añadir cuenta</button></div>`;return}
  const r=stats(A),c=curve(),sign=r.net>=0;
  const K=[['Gastado en cuentas',money(r.spent),'neg'],['Cobrado en payouts',money(r.paid),'pos'],['Neto',money(r.net),sign?'pos':'neg'],['ROI',pct(r.roi),sign?'pos':'neg'],
    ['Valor por cuenta comprada',isFinite(r.ev)?fE1.format(r.ev):'—',r.ev>=0?'pos':'neg','lo que ganas o pierdes de media cada vez que compras una'],
    ['Evaluaciones pasadas',pct(r.pass)+` <small style="display:inline">${r.funded}/${r.funded+r.failed}</small>`,'',ciTxt(r.passCI)],
    ['Fondeadas que cobran',pct(r.payRate)+` <small style="display:inline">${r.paidAcc}/${r.funded}</small>`,'',ciTxt(r.payCI)],
    ['Coste por fondeada',money(r.cpf),'','evaluaciones gastadas por cada fondeada'],
    ['Cobrado por fondeada',money(r.ppf),r.ppf>=r.cpf?'pos':'neg'],['Payout medio',money(r.avgPay),'',`${r.nPay} payout${r.nPay===1?'':'s'}`],
    ['Peor caída acumulada',money(-c.dd),'neg',`punto más bajo: ${money(c.low)}`],['Activas ahora',`${r.evalAct} eval · ${r.fundAct} fond.`,'']];
  // punto de equilibrio
  let be;
  if(!r.funded)be=`<p class="hint">Cuando tengas alguna fondeada verás aquí qué porcentaje de ellas tiene que cobrar para no perder dinero.</p>`;
  else if(!r.paidAcc)be=`<big class="neg">Ninguna fondeada ha cobrado todavía</big><p class="hint">Con un primer payout se calcula el porcentaje mínimo de fondeadas que deben cobrar.</p>`;
  else{const need=r.need,have=r.payRate,ok=have>=need,sc=Math.max(.5,need*1.4,r.payCI?.[1]||0),w=x=>Math.min(100,x/sc*100);
    be=`<big class="${ok?'pos':'neg'}">Necesitas que cobre el ${pct(need)} de tus fondeadas; llevas el ${pct(have)}</big>
    <div class="meter" role="img" aria-label="Llevas ${pct(have)}, necesitas ${pct(need)}"><div class="fill" style="width:${w(have)}%"></div>${r.payCI?`<div class="ci" style="left:${w(r.payCI[0])}%;width:${w(r.payCI[1])-w(r.payCI[0])}%"></div>`:''}<div class="mark" style="left:${w(need)}%"><span>equilibrio ${pct(need)}</span></div></div>
    <div class="mlab"><span>0 %</span><span>${Math.round(sc*100)} %</span></div>
    <p class="hint">Cada fondeada te cuesta ${money(r.cpf)} en evaluaciones y una cuenta que cobra te deja de media ${money(r.perPaying)}. La línea discontinua es el rango probable de tu tasa real (${ciTxt(r.payCI)}).${r.paidAcc<5?` Con ${r.paidAcc} cuenta${r.paidAcc>1?'s':''} cobrada${r.paidAcc>1?'s':''}, la cifra de equilibrio todavía es poco fiable.`:''}</p>`}
  // presupuesto del mes
  const mk=today().slice(0,7),spM=A.filter(a=>(a.buyDate||'').startsWith(mk)).reduce((s,a)=>s+eur(a.price,a.priceCur),0),
    paM=A.reduce((s,a)=>s+(a.payouts||[]).filter(x=>(x.date||'').startsWith(mk)).reduce((t,x)=>t+eur(x.amount,x.cur),0),0),bud=Number(S.budget)||0;
  // motivos
  const lost=A.filter(a=>a.status==='failed'||a.status==='blown'),rc={};
  for(const a of lost){const k=a.lossReason||'Sin motivo apuntado';(rc[k]??={failed:0,blown:0})[a.status]++}
  const rk=Object.entries(rc).sort((a,b)=>(b[1].failed+b[1].blown)-(a[1].failed+a[1].blown)),rmax=Math.max(1,...rk.map(([,x])=>x.failed+x.blown));
  const withM=A.some(a=>a.method);
  v.innerHTML=`<div class="band"><div class="head"><div><h1>${sign?'Llevas':'Pierdes'} <span class="${sign?'pos':'neg'}">${money(Math.abs(r.net))}</span>${sign?' de beneficio':''} con prop firms</h1>
  <p class="mute">${r.n} cuentas compradas · ${money(r.spent)} gastados · ${money(r.paid)} cobrados · 1 $ = ${esc(S.rate)} €</p></div>${SUN}
  <div class="kpis">${K.map(k=>`<div class="kpi"><b class="${k[2]}">${k[1]}</b><span>${k[0]}</span>${k[3]?`<small>${k[3]}</small>`:''}</div>`).join('')}</div></div></div>
  <div class="band grid2" style="padding-top:0"><section class="panel be"><h2>Punto de equilibrio</h2>${be}</section>
  <section class="panel"><h2>Este mes</h2><div class="rows"><div><div class="row"><span>Gastado en cuentas</span><b class="num">${money(spM)}${bud?' de '+money(bud):''}</b></div>${bud?`<div class="bar ${spM>bud?'neg':''}" style="width:${Math.min(100,spM/bud*100)}%"></div>`:''}</div>
  <div class="row"><span>Cobrado</span><b class="num pos">${money(paM)}</b></div><div class="row"><span>Neto del mes</span><b class="num ${paM-spM>=0?'pos':'neg'}">${money(paM-spM)}</b></div></div>
  <p class="hint">${bud?(spM>bud?'Te has pasado del presupuesto.':'Te quedan '+money(bud-spM)+' de presupuesto este mes.'):'Pon un presupuesto mensual en Cuentas → Ajustes.'}</p></section></div>
  <div class="band grid2" style="padding-top:0"><section class="panel"><h2>Mes a mes</h2><div class="legend"><span><i style="background:var(--pos)"></i>Cobrado</span><span><i style="background:var(--neg)"></i>Gastado</span><span><i style="background:var(--pink);height:3px;vertical-align:3px"></i>Neto acumulado</span></div><div class="fig"><svg id="chart" role="img" aria-label="Cobrado y gastado por mes con neto acumulado"></svg></div></section>
  <section class="panel"><h2>Por qué pierdes cuentas</h2>${rk.length?`<div class="rows">${rk.map(([k,x])=>`<div><div class="row"><span>${esc(k)}</span><b class="num">${x.failed+x.blown} <small class="mute">(${x.failed} eval · ${x.blown} fond.)</small></b></div><div class="bar ${k==='Sin motivo apuntado'?'':'neg'}" style="width:${(x.failed+x.blown)/rmax*100}%;${k==='Sin motivo apuntado'?'background:var(--panel2)':''}"></div></div>`).join('')}</div>`:'<p class="hint">Aún no has perdido ninguna cuenta.</p>'}
  <p class="hint">Al marcar una cuenta como suspendida o perdida te pregunto el motivo. Para las antiguas: Cuentas → Editar → Motivo.</p></section></div>
  <div class="band" style="padding-top:0"><section class="panel"><h2>Por método</h2>${withM?groupTable(a=>a.method||'Sin método','Método'):'<p class="hint" style="margin:0">Ponle un método a cada cuenta (Editar → Método, p. ej. «500 1:1 + 4×125») y aquí verás cuál te da más % de paso, más cobros y mejor € por cuenta.</p>'}</section></div>
  <div class="band" style="padding-top:0"><section class="panel"><h2>Por firma</h2>${groupTable(a=>a.firm||'Sin firma','Firma')}${isFinite(r.avgPass)?`<p class="hint">Días medios desde la compra hasta fondear: ${dd(r.avgPass)}.</p>`:''}</section></div>`;
  ro.observe($('#chart'));drawChart();
}
function drawChart(){
  const s=$('#chart');if(!s)return;const W=s.clientWidth,H=s.clientHeight;if(!W||!H)return;
  const m=monthly();if(!m.length){s.innerHTML='';return}
  const nar=W<520,pl=nar?6:54,pr=8,pt=12,pb=26;const sc=Math.max(1,...m.map(x=>Math.max(x.paid,x.spent,Math.abs(x.cum))));
  const half=(H-pt-pb)/2,mid=pt+half,y=v=>mid-v/sc*half,bw=(W-pl-pr)/m.length,w=Math.max(2,bw*.62);
  let g='';
  if(!nar)for(const t of[sc,sc/2,0,-sc/2,-sc])g+=`<line x1="${pl}" x2="${W-pr}" y1="${y(t)}" y2="${y(t)}" stroke="rgba(190,140,255,.15)"/><text x="${pl-6}" y="${y(t)+4}" text-anchor="end" font-size="11" fill="#a897c9">${esc(fE.format(t))}</text>`;
  else g+=`<line x1="${pl}" x2="${W-pr}" y1="${mid}" y2="${mid}" stroke="rgba(190,140,255,.25)"/>`;
  const step=Math.ceil(m.length/(nar?6:12));
  m.forEach((o,i)=>{const x=pl+i*bw+(bw-w)/2;
    if(o.paid)g+=`<rect x="${x}" y="${y(o.paid)}" width="${w}" height="${mid-y(o.paid)}" rx="3" fill="#4fe0ff"><title>${esc(o.k)} cobrado ${esc(fE.format(o.paid))}</title></rect>`;
    if(o.spent)g+=`<rect x="${x}" y="${mid}" width="${w}" height="${y(-o.spent)-mid}" rx="3" fill="#ff7a5c"><title>${esc(o.k)} gastado ${esc(fE.format(o.spent))}</title></rect>`;
    if(i%step===0){const[yy,mm]=o.k.split('-');g+=`<text x="${pl+i*bw+bw/2}" y="${H-6}" text-anchor="middle" font-size="11" fill="#a897c9">${MES[mm-1]}${mm==='01'||i===0?' '+yy.slice(2):''}</text>`}});
  g+=`<polyline points="${m.map((o,i)=>`${pl+i*bw+bw/2},${y(o.cum)}`).join(' ')}" fill="none" stroke="#ff4fc8" stroke-width="2.5" style="filter:drop-shadow(0 0 4px #ff4fc8)"/>`+m.map((o,i)=>`<circle cx="${pl+i*bw+bw/2}" cy="${y(o.cum)}" r="3" fill="#ff4fc8"><title>Neto acumulado ${esc(fE.format(o.cum))}</title></circle>`).join('');
  s.innerHTML=g;
}
const ro=new ResizeObserver(()=>drawChart());

function renderCuentas(){
  const v=$('#v-cuentas');
  if(!loaded){v.innerHTML='<div class="band empty"><p class="mute">Cargando tus cuentas…</p></div>';return}
  const F={activas:a=>a.status==='eval'||a.status==='funded',eval:a=>a.status==='eval',funded:a=>a.status==='funded',cerradas:a=>['failed','blown','closed'].includes(a.status),todas:()=>true};
  const L=A.filter(F[filter]).filter(a=>!q||[a.firm,a.program,a.notes,a.method,a.lossReason].join(' ').toLowerCase().includes(q)).sort((a,b)=>(b.buyDate||'').localeCompare(a.buyDate||''));
  const chips=[['activas','Activas'],['eval','En evaluación'],['funded','Fondeadas'],['cerradas','Cerradas'],['todas','Todas']];
  v.innerHTML=`<div class="band"><div class="bar-f">${chips.map(([k,l])=>`<button class="chip" data-act="filter" data-f="${k}" aria-pressed="${filter===k}">${l} <span class="mute">${A.filter(F[k]).length}</span></button>`).join('')}<input id="q" type="search" placeholder="Buscar firma, método o nota" value="${esc(q)}" aria-label="Buscar"></div>
  <div>${L.length?L.map(row).join(''):`<div class="empty"><p class="mute">${A.length?'No hay cuentas con este filtro.':'Aún no hay cuentas.'}</p><button class="btn pri" data-act="new">+ Añadir cuenta</button></div>`}</div>
  <details><summary>Ajustes y datos</summary>
  <div class="set"><label style="width:200px">Cambio: 1 $ en € <input id="rate" type="number" step="0.01" min="0" value="${esc(S.rate)}"></label>
  <label style="width:200px">Presupuesto mensual (€) <input id="budget" type="number" step="10" min="0" value="${esc(S.budget)}"></label></div>
  <p class="mute" style="font-size:14px">Exportar: copia todas tus cuentas en JSON. Importar: pega un JSON con el mismo formato (una lista de cuentas). Si una cuenta trae el mismo id que otra ya guardada, la sustituye.</p>
  <div class="foot" style="justify-content:flex-start"><button class="btn sm" data-act="copy">Copiar JSON</button><button class="btn sm" data-act="import">Importar JSON pegado</button>${mode==='cloud'?'<button class="btn sm" data-act="logout">Cerrar sesión</button>':''}</div>
  <textarea id="io" aria-label="JSON de cuentas" placeholder='[{"firm":"Lucid","program":"Flex 25K","price":49,"buyDate":"2026-12-01","status":"eval","payouts":[]}]'></textarea>
  <p class="mute" style="font-size:13px">${mode==='cloud'?'Sincronizado con Supabase'+(user?.email?' · '+esc(user.email):''):'Modo local: los datos solo se guardan en este navegador.'}</p></details></div>`;
}
function row(a){
  const[l,c]=ST[a.status]||ST.eval;const p=(a.payouts||[]).reduce((s,x)=>s+eur(x.amount,x.cur),0);const n=(a.payouts||[]).length;
  const acts={eval:[['pass','Pasada'],['fail','Suspendida']],funded:[['payout','+ Payout'],['blown','Perdida'],['close','Cerrar']]}[a.status]||[];
  const meta=[`Comprada ${fD(a.buyDate)} · ${money(Number(a.price)||0,a.priceCur)}`,a.fundedDate?'fondeada '+fD(a.fundedDate):'',a.method?'método: '+esc(a.method):'',a.lossReason?esc(a.lossReason):'',a.notes?esc(a.notes):''].filter(Boolean).join(' · ');
  return `<article class="acc"><div><b>${esc(a.firm)}</b> ${esc(a.program)}<small>${meta}</small></div>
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
async function saveSettings(msg){if(await put([{id:SET_ID,data:S}]))toast(msg);render()}
function toast(t,undo){const el=$('#toast');el.querySelector('span').textContent=t;el.querySelector('button').hidden=!undo;undoFn=undo;el.classList.add('on');clearTimeout(tt);tt=setTimeout(()=>el.classList.remove('on'),6000)}
function change(id,patch,msg){const a=A.find(x=>x.id===id);if(!a)return;const prev=structuredClone(a);save({...structuredClone(a),...patch});toast(msg,()=>save(prev))}

// ---------- formularios ----------
const last=()=>{const s=[...A].sort((a,b)=>(b.buyDate||'').localeCompare(a.buyDate||''))[0];return s?{firm:s.firm,program:s.program,size:s.size,price:s.price,priceCur:s.priceCur,method:s.method}:{priceCur:'EUR'}};
function openAcc(a){
  const isNew=!a;draft=structuredClone(a||{id:'',...last(),buyDate:today(),status:'eval',payouts:[]});draft.payouts??=[];
  const firms=[...new Set(A.map(x=>x.firm).filter(Boolean))],methods=[...new Set(A.map(x=>x.method).filter(Boolean))];
  $('#dlg').innerHTML=`<h2>${isNew?'Nueva cuenta':'Editar cuenta'}</h2><form id="fa"><div class="fg">
  <label>Firma<input name="firm" list="fls" required value="${esc(draft.firm)}"></label><datalist id="fls">${firms.map(f=>`<option value="${esc(f)}">`).join('')}</datalist>
  <label>Programa<input name="program" placeholder="Flex 25K" value="${esc(draft.program)}"></label>
  <label>Tamaño ($)<input name="size" type="number" min="0" step="any" value="${esc(draft.size)}"></label>
  <label>Precio pagado<span style="display:flex;gap:6px"><input name="price" type="number" min="0" step="any" required value="${esc(draft.price)}"><select name="priceCur" style="width:80px">${['EUR','USD'].map(c=>`<option ${draft.priceCur===c?'selected':''}>${c}</option>`).join('')}</select></span></label>
  <label>Fecha de compra<input name="buyDate" type="date" required value="${esc(draft.buyDate)}"></label>
  ${isNew?'<label>Cuántas iguales<input name="qty" type="number" min="1" max="20" value="1"></label>':`<label>Estado<select name="status">${Object.entries(ST).map(([k,[l]])=>`<option value="${k}" ${draft.status===k?'selected':''}>${l}</option>`).join('')}</select></label>`}
  <label class="w">Método<input name="method" list="mls" placeholder="p. ej. 500 1:1 + 4×125" value="${esc(draft.method)}"></label><datalist id="mls">${methods.map(f=>`<option value="${esc(f)}">`).join('')}</datalist>
  ${isNew?'':`<label>Fecha fondeo<input name="fundedDate" type="date" value="${esc(draft.fundedDate)}"></label><label>Fecha fin<input name="endDate" type="date" value="${esc(draft.endDate)}"></label>
  <label class="w">Motivo de pérdida<select name="lossReason"><option value="">—</option>${REASONS.map(r=>`<option ${draft.lossReason===r?'selected':''}>${r}</option>`).join('')}</select></label>`}
  <label class="w">Notas<input name="notes" value="${esc(draft.notes)}"></label></div>
  ${isNew?'':`<h2 style="font-size:18px;margin:18px 0 6px">Payouts</h2><div id="pl"></div>`}
  <div class="foot">${isNew?'':'<button type="button" class="btn del" data-act="del">Borrar</button>'}<button type="button" class="btn" data-act="close-dlg">Cancelar</button><button class="btn pri">Guardar</button></div></form>`;
  if(!isNew)renderPl();$('#ov').classList.add('on');$('#fa [name=firm]').focus();
  $('#fa').onsubmit=e=>{e.preventDefault();const f=new FormData(e.target),o={...draft};
    for(const k of['firm','program','priceCur','buyDate','status','fundedDate','endDate','notes','method','lossReason'])if(f.has(k))o[k]=String(f.get(k)).trim();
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
function openReason(id,status){
  const a=A.find(x=>x.id===id);if(!a)return;
  $('#dlg').innerHTML=`<h2>${status==='blown'?'Fondeada perdida':'Evaluación suspendida'}: ¿por qué?</h2><p class="mute" style="margin:-8px 0 14px">${esc(a.firm)} ${esc(a.program)} · comprada ${fD(a.buyDate)}</p>
  <div class="reasons">${REASONS.map(r=>`<button class="btn" data-act="reason" data-id="${esc(id)}" data-s="${status}" data-r="${esc(r)}">${r}</button>`).join('')}
  <button class="btn" data-act="reason" data-id="${esc(id)}" data-s="${status}" data-r="" style="color:var(--mute)">Sin motivo</button></div>
  <div class="foot"><button type="button" class="btn" data-act="close-dlg">Cancelar</button></div>`;
  $('#ov').classList.add('on');
}
function closeDlg(){$('#ov').classList.remove('on');draft=null}

// ---------- eventos ----------
document.addEventListener('click',e=>{
  const b=e.target.closest('[data-act]');if(!b){if(e.target.id==='ov')closeDlg();return}
  const id=b.dataset.id,t=today();
  ({new:()=>mode!=='login'&&openAcc(),edit:()=>openAcc(A.find(x=>x.id===id)),payout:()=>openPayout(id),'close-dlg':closeDlg,
    pass:()=>change(id,{status:'funded',fundedDate:t},'Marcada como fondeada'),fail:()=>openReason(id,'failed'),blown:()=>openReason(id,'blown'),
    reason:()=>{closeDlg();change(id,{status:b.dataset.s,endDate:t,lossReason:b.dataset.r},b.dataset.s==='blown'?'Fondeada marcada como perdida':'Marcada como suspendida')},
    close:()=>change(id,{status:'closed',endDate:t},'Cuenta cerrada'),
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
document.addEventListener('change',e=>{
  if(e.target.id==='rate'){S={...S,rate:Number(e.target.value)||0};saveSettings('Cambio guardado')}
  if(e.target.id==='budget'){S={...S,budget:Number(e.target.value)||0};saveSettings('Presupuesto guardado')}
});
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
