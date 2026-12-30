'use strict';

// ─── HELPERS ─────────────────────────────────────────────────────────────────
function localDate(d){
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');
}
const today=()=>localDate(new Date());
function escapeText(value){
  return String(value??'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[ch]);
}
const jsArg=value=>escapeText(JSON.stringify(value??''));
const genUUID  = () => crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:r&0x3|0x8).toString(16);});
const ym       = d  => d ? d.slice(0,7) : '';
const fmtDate  = d  => { if(!d) return '—'; const [y,m,day]=d.split('-'); return `${day}/${m}/${y}`; };
const fmtMoney = v  => 'R$ ' + Number(v||0).toFixed(2).replace('.',',').replace(/\B(?=(\d{3})+(?!\d))/g,'.');
// KPI-aware value: renders both full and abbreviated spans for responsive switching
function kpiVal(v) {
  const full = fmtMoney(v);
  const abs  = Math.abs(v);
  let short;
  if(abs >= 1000000)      short = 'R$ ' + (v/1000000).toFixed(1).replace('.',',') + 'M';
  else if(abs >= 1000)    short = 'R$ ' + (v/1000).toFixed(1).replace('.',',') + ' mil';
  else                    short = full;
  const sign = v < 0 ? '' : '';
  return `<span class="kpi-full ${abs>=100000?'large-value':''}" >${full}</span><span class="kpi-short">${short}</span>`;
}
function addMo(ds,n){
  const [y,m,day]=ds.split('-').map(Number);
  const last=new Date(y,m+n,0,12).getDate();
  return localDate(new Date(y,m-1+n,Math.min(last,day),12));
}
// date selects the billing period. Purchase dates belong to the group.
async function withPurchaseDates(rows){
  rows=rows.map(t=>{
    const card=billInfo(t);
    return card?{...t,purchaseDate:card.purchase}:t;
  });
  if(!rows.some(t=>t.purchase_type==='installment'))return rows;
  const groups=await DB.getAll('installment_groups');
  const dates=new Map(groups.map(g=>[g.id,g.purchase_date]));
  return rows.map(t=>t.purchase_type==='installment'
    ? {...t,purchaseDate:dates.get(t.group_id)||t.date}:t);
}
function splitAmount(amount,n){
  const cents=Math.round(amount*100);
  if(!Number.isSafeInteger(cents)||cents<n||!Number.isInteger(n)||n<2||n>120) throw Error('Parcelamento inválido');
  const per=Math.floor(cents/n);
  return [per/100,(cents-per*(n-1))/100];
}
const moLabel  = m  => { if(!m) return ''; const[y,mo]=m.split('-'); return ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'][+mo-1]+' '+y; };
const initials = (n='?') => (n||'?').trim().split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase() || '?';
const AV_COLORS = ['#1A6B7A','#5B2D8E','#0D47A1','#2A7A3B','#C62828','#00838F','#AD1457','#E65100'];
const strColor = s => { let h=0; for(let i=0;i<(s||'').length;i++) h=s.charCodeAt(i)+((h<<5)-h); return AV_COLORS[Math.abs(h)%AV_COLORS.length]; };
const txtContrast = hex => { const r=parseInt(hex.slice(1,3),16),g=parseInt(hex.slice(3,5),16),b=parseInt(hex.slice(5,7),16); return (0.299*r+0.587*g+0.114*b)/255>0.5?'#0D1B2A':'#FFFFFF'; };

function toast(msg, type='success') {
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.innerHTML = `<span>${{success:'✅',error:'❌',warning:'⚠️',info:'ℹ️'}[type]||'ℹ️'}</span><span>${escapeText(msg)}</span>`;
  document.getElementById('toast-c').appendChild(el);
  setTimeout(()=>el.style.opacity='0', 2700);
  setTimeout(()=>el.remove(), 3000);
}

// ─── THEME ───────────────────────────────────────────────────────────────────

// Os identificadores antigos continuam compatíveis com os backups.
const categoryIcons = {
  'Alimentação':{"code": "🍽", "color": "#a9601a", "path": "M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 3q-5 3-5 11h5m0-11v18"},
  'Moradia':{"code": "🏠", "color": "#3859a1", "path": "M3 10 12 3l9 7v10H3zM9 20v-7h6v7"},
  'Transporte':{"code": "🚗", "color": "#206f86", "path": "M3 11l3-7h12l3 7v7H3zM3 11h18M6 18v2m12-2v2M6 14.5h2m8 0h2"},
  'Saúde':{"code": "💊", "color": "#ad455b", "path": "M9 3h6v6h6v6h-6v6H9v-6H3V9h6z"},
  'Lazer':{"code": "🎬", "color": "#7149a1", "path": "M3 5h18v5a2 2 0 0 0 0 4v5H3v-5a2 2 0 0 0 0-4zM15 5v3m0 3v2m0 3v3"},
  'Serviços':{"code": "💡", "color": "#946508", "path": "M9 17h6c0-4 4-4 4-9a7 7 0 0 0-14 0c0 5 4 5 4 9zm1 4h4"},
  'Salário':{"code": "💰", "color": "#197158", "path": "M20 8H5a2 2 0 0 1 0-4h13v4M3 6v12q0 2 2 2h15V8m0 4h-5v4h5"},
  'Recebimento':{"code": "💵", "color": "#24775b", "path": "M19 5 5 19M5 7v12h12"},
  'Empréstimo':{"code": "🤝", "color": "#725399", "path": "M3 8h17l-5-5M21 16H4l5 5"},
  'Compras':{"code": "🛍", "color": "#aa475e", "path": "M4 8h16l1 13H3zM9 11V6a3 3 0 0 1 6 0v5"},
  'Educação':{"code": "📚", "color": "#35549e", "path": "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14"},
  'Outros':{"code": "🔷", "color": "#4d667d", "path": "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"},
  'Cartão':{"code": "💳", "color": "#305f87", "path": "M3 5h18v14H3zM3 10h18M6 15h4"},
  'Banco':{"code": "🏦", "color": "#387361", "path": "M2 9l10-6 10 6H2zm4 3v6m6-6v6m6-6v6M3 21h18"},
  'Investimentos':{"code": "📈", "color": "#377965", "path": "M3 18l7-7 4 4 7-9M14 6h7v7"},
  'Viagem':{"code": "✈", "color": "#4267a5", "path": "M3 13l8-3V5q1-5 2 0v5l8 3v2l-8-1v5l3 2H8l3-2v-5l-8 1z"},
  'Pets':{"code": "🐾", "color": "#994f43", "path": "M6 15q6-11 12 0t-6 4q-10 4-6-4M4 8v2m5-6v2m6-2v2m5 2v2"},
  'Tecnologia':{"code": "💻", "color": "#576795", "path": "M4 5h16v12H4zM2 20h20"}
};
const categoryAliases = {
  '💳':'Cartão','🏦':'Banco','🏧':'Banco','💵':'Recebimento','🪙':'Salário',
  '📈':'Investimentos','📉':'Investimentos','💹':'Investimentos','🎓':'Educação',
  '🎉':'Lazer','⚽':'Lazer','🎮':'Lazer','🍕':'Alimentação','☕':'Alimentação',
  '🛒':'Compras','👕':'Compras','🔧':'Serviços','💻':'Serviços','📱':'Serviços',
  '🏋':'Saúde','🐾':'Pets','✈':'Viagem'
};
function iconKey(name,code) {
  const id=String(code||'').replaceAll('\uFE0F','');
  const explicit=Object.keys(categoryIcons).find(k=>categoryIcons[k].code===id);
  if(explicit)return explicit;
  if(Object.hasOwn(categoryAliases,id))return categoryAliases[id];
  const label=String(name||'').trim().toLocaleLowerCase('pt-BR');
  return Object.keys(categoryIcons).find(k=>k.toLocaleLowerCase('pt-BR')===label)
    || (/cartão|fatura/.test(label)?'Cartão':/mercado|restaurante/.test(label)?'Alimentação':
        /aluguel|casa/.test(label)?'Moradia':/empréstimo/.test(label)?'Empréstimo':'Outros');
}
function categoryGlyph(key){
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="${categoryIcons[key].path}"/></svg>`;
}
function categoryLabel(name,cat,colored=false){
  const key=iconKey(name,cat?.emoji);
  const tone=/^#[a-f0-9]{6}$/i.test(cat?.color)?cat.color:categoryIcons[key].color;
  return `<span class="category-label${colored?' category-color':''}" style="--category-tone:${tone}"><span class="category-symbol">${categoryGlyph(key)}</span><span>${escapeText(name)}</span></span>`;
}
function categorySelect(el,cats){
  if(!el)return;
  let wrap=el.parentElement;
  if(!wrap.classList.contains('field-icon-wrap')){
    wrap=document.createElement('div');
    wrap.className='field-icon-wrap category-select';
    el.before(wrap);
    wrap.append(el);
  }
  const codes=new Map(cats.map(c=>[c.name,c.emoji]));
  const update=()=>{
    wrap.querySelector('svg')?.remove();
    wrap.insertAdjacentHTML('afterbegin',categoryGlyph(iconKey(el.value,codes.get(el.value))));
  };
  if(el.refreshCategory)el.removeEventListener('change',el.refreshCategory);
  el.refreshCategory=update;
  el.addEventListener('change',update);
  wrap.classList.add('category-select');
  update();
}
