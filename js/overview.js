'use strict';
function showStatement(month){
  for(const id of ['filter-ben','filter-cat','filter-type'])document.getElementById(id).value='';
  resetExtPage();
  navigate('extrato',month);
}

function drawBalance(month,rows){
  const last=new Date(+month.slice(0,4),+month.slice(5),0).getDate();
  const days=Array(last+1).fill(0);
  let income=0,expense=0;
  for(const t of rows){
    if(t.status!=='confirmed')continue;
    const n=cents(t.amount),positive=t.type==='income';
    days[+t.date.slice(8)]+=positive?n:-n;
    if(positive)income+=n;else expense+=n;
  }
  for(let i=1;i<=last;i++)days[i]+=days[i-1];
  const through=Math.max(month===ym(today())?+today().slice(8):last,
    ...days.map((n,i)=>i&&n!==days[i-1]?i:0));
  const hi=Math.max(...days),lo=Math.min(...days);
  const x=i=>+(i*560/last).toFixed(2),y=n=>+(10+(hi-n)*93/(hi-lo||1)).toFixed(2);
  const line=days.slice(0,through+1).map((n,i)=>`${i?'L':'M'}${x(i)} ${y(n)}`).join(' ');
  const balance=income-expense;
  document.getElementById('kpi-grid').innerHTML=`
    <div class="cash-main"><h2>Saldo do mês</h2>
    <strong class="balance-value ${balance<0?'loss':''}">${balance<0?'−':''}${money(Math.abs(balance))}</strong>
    <div class="cash-pair"><span><small>Entradas</small><b>${money(income)}</b></span>
    <span><small>Despesas</small><b>${money(expense)}</b></span></div></div>
    <figure class="flow-history"><figcaption>Saldo acumulado <output id="daily-value">${moLabel(month)}</output></figcaption>
    <svg viewBox="0 0 560 116" preserveAspectRatio="none" role="img" aria-label="Saldo acumulado por dia, com entradas e despesas confirmadas">
    <defs><linearGradient id="balance-tint" x1="0" y1="0" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".16"/><stop offset="1" stop-color="currentColor" stop-opacity=".015"/></linearGradient></defs>
    ${[10,56,103].map(v=>`<path d="M0 ${v}H560" stroke="var(--border)" stroke-dasharray="3 5"/>`).join('')}
    <path d="${line} V${y(0)} H0 Z" fill="url(#balance-tint)"/>
    <path d="${line}" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    <circle cx="${x(through)}" cy="${y(balance)}" r="4" fill="currentColor"/>
    </svg><div class="axis">${[1,8,15,22,last].map(i=>`<span>${String(i).padStart(2,'0')}</span>`).join('')}</div></figure>`;
  const chart=document.querySelector('.flow-history svg'),value=document.getElementById('daily-value');
  chart.onpointermove=e=>{
    const rect=chart.getBoundingClientRect();
    const day=Math.max(1,Math.min(through,Math.round((e.clientX-rect.left)*last/rect.width)));
    value.textContent=`Dia ${day} · ${money(days[day])}`;
  };
  chart.onpointerleave=()=>{value.textContent=moLabel(month)};
}

function feedIcon(tx){
  const icons={
    income:'M18 6 6 18M6 6v12h12',
    fixed:'M4 10a8 8 0 0 1 14-3l2 3m0-6v6h-6M20 14a8 8 0 0 1-14 3l-2-3m0 6v-6h6',
    installment:'M3 7h18v13H3zM7 4v5m10-5v5M3 12h18M7 16h3',
    food:'M4 8h16l-2 12H6L4 8zM8 10V7a4 4 0 0 1 8 0v3',
    home:'m3 11 9-8 9 8M5 10v10h5v-6h4v6h5V10',
    card:'M3 5h18v14H3zM3 10h18M7 15h4',
    expense:'M6 18 18 6M6 6h12v12'
  };
  let kind=tx.type==='income'?'income':tx.purchase_type;
  if(!icons[kind])kind=/mercado|aliment|compras/i.test(tx.category)?'food':/moradia|casa/i.test(tx.category)?'home':/cartão|banco/i.test(tx.category)?'card':'expense';
  return `<span class="entry-icon ${tx.type}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[kind]}"/></svg></span>`;
}
function drawRecent(rows,ledger,owner){
  const filtered=rows.filter(t=>txFilter==='todos'||t.type===txFilter||t.status===txFilter)
    .sort((a,b)=>b.created_at-a.created_at||b.date.localeCompare(a.date)||b.id-a.id);
  document.querySelectorAll('.tx-chip').forEach(btn=>{
    btn.classList.toggle('active',btn.dataset.value===txFilter);
    btn.setAttribute('aria-pressed',String(btn.dataset.value===txFilter));
  });
  document.getElementById('recent-list').innerHTML=filtered.slice(0,5).map(t=>{
    const row=ledger.expenses.get(t.id), receipt=receiptDetails(t);
    const open=row?row.total-row.paid:0;
    const title=receipt?'Recebimento de '+receipt.person:t.description||t.category;
    const detail=receipt?[receipt.category||'Geral',moLabel(receipt.ref)]:[t.category!==title?t.category:'',beneficiaryName(t,owner),
      t.purchase_type==='installment'?t.installment_num+'/'+t.total_installments:''];
    const status=t.status==='pending'?'A confirmar':open>0&&row.person!==owner?'Faltam '+money(open):'';
    return `<button class="entry-line" onclick="openEditModal(${t.id})">
      ${feedIcon(t)}<span class="entry-text"><b class="tx-desc">${escapeText(title)}</b>
      <small>${escapeText([fmtDate(t.purchaseDate||t.date).slice(0,5),...detail].filter(Boolean).join(' · '))}</small></span>
      <span class="entry-amount ${t.type}">${t.type==='income'?'+':'−'}${fmtMoney(t.amount)}
      ${status?`<small>${status}</small>`:''}</span></button>`;
  }).join('')||'<p class="quiet">Nenhum lançamento neste filtro.</p>';
}
function datedCategories(cats){
  return cats.filter(c=>c.type!=='income'&&Number.isInteger(+c.due_day)&&+c.due_day>=1&&+c.due_day<=31)
    .sort((a,b)=>a.due_day-b.due_day||a.name.localeCompare(b.name));
}
function categoryDue(date,day){
  return addMo(ym(date)+'-'+String(day).padStart(2,'0'),0);
}
function drawSchedule(all,period,categories=[]){
  const start=period+'-01',end=addMo(start,4),now=today();
  const dated=datedCategories(categories);
  const days=new Map(dated.map(c=>[c.name,c.due_day]));
  const due=t=>t.due_date||(days.has(t.category)?categoryDue(t.date,days.get(t.category)):t.date);
  const candidates=all.filter(t=>t.type==='expense'&&t.status==='pending'&&(due(t)>=start||period===ym(now)));
  const later=[];
  for(const c of dated){
    const rows=candidates.filter(t=>t.category===c.name).sort((a,b)=>due(a).localeCompare(due(b)));
    if(!rows.length)later.push(`<p class="quiet">${escapeText(c.name)} · Dia ${c.due_day} · Sem pendências</p>`);
    else if(due(rows[0])>=end){
      const date=due(rows[0]);
      const items=rows.filter(t=>due(t)===date);
      later.push(`<button class="due-line" onclick="showStatement('${ym(rows[0].date)}')"><time> ${date.slice(-2)}<small>${moLabel(ym(date)).slice(0,3)}</small></time><span><b>${escapeText(c.name)}</b><small>Previsto · ${date.slice(0,4)}</small></span><strong>${money(items.reduce((n,t)=>n+cents(t.amount),0))}</strong></button>`);
    }
  }
  const pending=all.filter(t=>t.type==='expense'&&t.status==='pending'&&due(t)<end&&
    (due(t)>=start||period===ym(now))).sort((a,b)=>due(a).localeCompare(due(b)));
  const sum=list=>list.reduce((n,t)=>n+cents(t.amount),0);
  const thisMonth=pending.filter(t=>ym(due(t))===period);
  const next=pending.filter(t=>ym(due(t))>period);

  const host=document.getElementById('future-list');
  const week=new Date(now+'T12:00:00');
  week.setDate(week.getDate()+7);
  const groups=new Map();
  for(const t of pending){
    const bill=billInfo(t);
    const grouped=!bill&&days.has(t.category)&&!t.due_date;
    const key=bill?JSON.stringify(['card',bill.name,due(t)]):grouped?JSON.stringify(['category',t.category,due(t)]):t.id;
    if(!groups.has(key))groups.set(key,{...t,amount:0});
    const row=groups.get(key);
    row.amount=(cents(row.amount)+cents(t.amount))/100;
    if(grouped){row.count=(row.count||0)+1;row.description=t.category;row.estimated=true}
    if(bill)row.description='Fatura · '+bill.name;
  }
  const sections=new Map();
  for(const row of groups.values()){
    const d=due(row);
    const label=period!==ym(now)?moLabel(ym(d)):d<now?'Em atraso':d===now?'Hoje':d<=localDate(week)?'Próximos 7 dias':
      ym(d)===ym(now)?'Ainda neste mês':'Próximos meses';
    if(!sections.has(label))sections.set(label,[]);
    sections.get(label).push(row);
  }
  const line=t=>{
    const date=due(t), late=date<now;
    return `<button class="due-line" onclick="showStatement('${ym(t.date)}')" title="Abrir o extrato de ${moLabel(ym(t.date))}">
      <time class="${late?'late':''}" datetime="${date}">${date.slice(-2)}<small>${moLabel(ym(date)).slice(0,3)}</small></time>
      <span><b>${escapeText(t.description||t.category)}</b><small>${late?'Em atraso':date===now?'Hoje':billInfo(t)?(now<billInfo(t).close?'Fatura aberta':'Fatura fechada'):t.estimated?'Previsto · '+t.count+(t.count===1?' despesa':' despesas'):t.due_date?'Vencimento':'Data prevista'}</small></span>
      <strong>${fmtMoney(t.amount)}</strong></button>
      ${billInfo(t)?`<button class="btn btn-secondary btn-sm invoice-open" onclick="openInvoice(${t.id})">Pagar fatura integral</button>`:''}`;
  };
  const byMonth=[1,2,3].map(i=>ym(addMo(start,i))).map(m=>({m,rows:next.filter(t=>ym(due(t))===m)}));
  host.innerHTML=`<div class="due-total"><span>Em ${moLabel(period)}</span><strong>${money(sum(thisMonth))}</strong></div>
    ${[...sections].map(([label,rows])=>`<details class="due-section" ${rows.length<=4||label==='Hoje'?'open':''}>
      <summary>${label} · ${money(sum(rows))}</summary>${rows.map(line).join('')}</details>`).join('')||'<p class="quiet">Sem vencimentos no período.</p>'}
    <div class="future-months"><div><span>Próximos 3 meses</span><b>${money(sum(next))}</b></div>
    ${byMonth.map(({m,rows})=>`<button onclick="showStatement('${m}')"><span>${moLabel(m)}</span><i><i style="width:${100*sum(rows)/Math.max(1,...byMonth.map(x=>sum(x.rows)))}%"></i></i><b>${money(sum(rows))}</b></button>`).join('')}</div>
    ${later.length?`<details open class="due-section"><summary>Demais vencimentos por categoria</summary>${later.join('')}</details>`:''}`;
}
