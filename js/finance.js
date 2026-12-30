'use strict';
// ─── MEU FINANCEIRO ───────────────────────────────────────────────────────────
let finYM = ym(today());

function finChangeMo(dir) {
  const [y,m] = finYM.split('-').map(Number);
  const d = new Date(y, m-1+dir, 1);
  finYM = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  // Reset category filter when changing month
  const f = document.getElementById('fin-cat-filter');
  if(f) f.value = '';
  renderFinanceiro();
}
function finJumpTo(monthYM) {
  finYM = monthYM;
  const f = document.getElementById('fin-cat-filter');
  if(f) f.value = '';
  renderFinanceiro();
}

async function renderFinanceiro() {
  const userName = await ownerName();
  const all  = await withPurchaseDates(await DB.getAll('transactions'));
  const ledger=buildLedger(all,userName);
  const cats = await DB.getAll('categories');
  const catMap=Object.create(null); cats.forEach(c=>catMap[c.name]=c);

  document.getElementById('fin-mo-label').textContent = moLabel(finYM);
  // Get display name from topbar (already loaded from profile)
  const finDisplayName = document.getElementById('topbar-username')?.textContent || userName;
  document.getElementById('fin-sub').textContent = `Olá, ${finDisplayName} — visão pessoal de ${moLabel(finYM)}`;

  const month=all.filter(t=>ym(t.date)===finYM);
  const confirmed=month.filter(t=>t.status==='confirmed');
  const sum=rows=>rows.reduce((n,t)=>n+cents(t.amount),0);
  const personal=t=>t.type==='expense'&&beneficiaryName(t,userName)===userName;
  const myTxs=month.filter(personal);
  const myTotal=sum(confirmed.filter(personal))/100;
  const income=confirmed.filter(t=>t.type==='income');
  const refunds=sum(income.filter(t=>receiptDetails(t)||t.category==='Recebimento'));
  const own=sum(income)-refunds;
  const cash=sum(income)-sum(confirmed.filter(t=>t.type==='expense'));
  const pending=sum(myTxs.filter(t=>t.status==='pending'));
  const metrics=[
    ['Saldo pessoal',own-cents(myTotal),'Renda própria menos despesas pessoais'],
    ['Caixa do mês',cash,'Inclui terceiros e reembolsos'],
    ['Renda própria',own,'Reembolsos à parte · '+money(refunds)],
    ['Despesas pessoais',cents(myTotal),'A confirmar · '+money(pending)]
  ];
  document.getElementById('fin-kpi').innerHTML=metrics.map(([title,value,hint])=>`
    <div class="kpi"><div class="kpi-label">${title}</div>
      <div class="kpi-value" style="color:var(${value<0?'--danger':'--text-primary'})">${kpiVal(value/100)}</div>
      <div class="kpi-sub">${hint}</div>
    </div>`).join('');

  // By category
  const byCat=Object.create(null);
  confirmed.filter(personal).forEach(t=>{ byCat[t.category]=(byCat[t.category]||0)+t.amount; });
  const catSorted = Object.entries(byCat).sort((a,b)=>b[1]-a[1]);
  const expT = myTotal||1;
  document.getElementById('fin-cats').innerHTML = catSorted.length===0
    ? '<div class="empty" style="padding:24px"><h3>Sem gastos neste mês</h3></div>'
    : catSorted.map(([cat,val])=>{
        const c=catMap[cat],bg=c?.color||'var(--petrol)',txt=c?.fontColor||(c?.color?txtContrast(c.color):'#fff');
        const pct=Math.round(val/expT*100);
        return `<div style="padding:10px 0;border-bottom:1px solid var(--border-light)">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
            ${categoryLabel(cat,c)}
            <span style="font-weight:700;color:var(--danger)">${fmtMoney(val)} <span style="font-size:11px;color:var(--text-muted);font-weight:400">${pct}%</span></span>
          </div>
          <div class="kpi-prog-track"><div class="kpi-prog-fill" style="width:${pct}%;background:${bg}"></div></div>
        </div>`;
      }).join('');

  // 6-month history (personal)
  const months6 = [-5,-4,-3,-2,-1,0].map(i=>ym(addMo(today(),i)));
  const histD = months6.map(m=>{
    const mt = all.filter(t=>ym(t.date)===m&&t.status==='confirmed'&&t.type==='expense'
      &&beneficiaryName(t,userName)===userName);
    return { m, v: mt.reduce((s,t)=>s+t.amount,0) };
  });
  const maxH = Math.max(...histD.map(d=>d.v),1);
  document.getElementById('fin-hist-bars').innerHTML = histD.map(d=>`
    <div class="hb-wrap ${d.m===finYM?'active-month':''}" onclick="finJumpTo('${d.m}')" title="${moLabel(d.m)}: ${fmtMoney(d.v)}">
      <div class="hb-bg">
        <div class="hb-fill neg" style="height:${Math.max(d.v/maxH*90,d.v>0?4:0)}%;background:${d.m===finYM?'var(--petrol-mid)':'var(--danger)'}"></div>
      </div>
    </div>`).join('');
  const curYear = today().slice(0,4);
  document.getElementById('fin-hist-labels').innerHTML = histD.map(d=>{
    const [y,mo] = d.m.split('-');
    const mName = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'][+mo-1];
    const label = y === curYear ? mName : mName+"'"+y.slice(2);
    return `<span style="font-size:10px;color:${d.m===finYM?'var(--petrol-mid)':'var(--text-muted)'};font-weight:${d.m===finYM?'800':'600'};flex:1;text-align:center;cursor:pointer;min-width:0;overflow:hidden" onclick="finJumpTo('${d.m}')">${label}</span>`;
  }).join('');

  // Category filter for fin transactions
  let finCatFilter = document.getElementById('fin-cat-filter')?.value || '';
  if(!myTxs.some(t=>t.category===finCatFilter))finCatFilter='';
  let filteredMyTxs = finCatFilter ? myTxs.filter(t=>t.category===finCatFilter) : myTxs;

  // Category filter dropdown
  const allFinCats = [...new Set(myTxs.map(t=>t.category))].sort();
  document.getElementById('fin-cat-filter-wrap').innerHTML = allFinCats.length>1 ? `
    <div class="fin-filter">
      <svg width="14" height="14" viewBox="0 0 24 24" stroke="var(--text-muted)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
      <select id="fin-cat-filter" onchange="renderFinanceiro()" style="font-size:12.5px;padding:5px 10px;border:1.5px solid var(--border);border-radius:var(--r-sm);background:var(--surface);color:var(--text-secondary)">
        <option value="">Todas as categorias</option>
        ${allFinCats.map(c=>`<option value="${escapeText(c)}" ${c===finCatFilter?'selected':''}>${escapeText(c)}</option>`).join('')}
      </select>
    </div>` : '';

  const {total,paid,open}=ledger.totals(filteredMyTxs);
  const summary=document.getElementById('fin-collection');
  summary.hidden=!myTxs.length;
  summary.innerHTML=`<div><span>Confirmado</span><strong>${money(total)}</strong></div>
    <div><span>Recebido</span><strong>${money(paid)}</strong></div>
    <div><span>Em aberto</span><strong>${money(open)}</strong></div>
    <button class="btn btn-primary" ${open?'':'disabled'}>Receber todos · ${money(open)}</button>`;
  const period=finYM;
  summary.querySelector('button').onclick=()=>openRecvModal(userName,open/100,null,finCatFilter,period,true);
  function settlement(t){
    const row=ledger.expenses.get(t.id);
    if(!row)return 'Pendente';
    if(row.total===row.paid)return '<b style="color:var(--green-vivid)">Quitado</b>';
    return row.paid?'Parcial · faltam '+money(row.total-row.paid):'Em aberto';
  }
  // Transactions list
  const chip = name => categoryLabel(name,catMap[name]);
  document.getElementById('fin-txs').innerHTML = filteredMyTxs.length===0&&myTxs.length===0
    ? '<div class="empty" style="padding:32px"><h3>Sem lançamentos como beneficiário</h3><p style="font-size:13px;margin-top:4px">Registre lançamentos com seu nome no campo Beneficiário.</p></div>'
    : `<table style="width:100%;border-collapse:collapse;font-size:13px">
        <thead><tr>
          <th scope="col" style="text-align:left">Data</th>
          <th scope="col" style="text-align:left">Categoria</th>
          <th scope="col" style="text-align:left">Descrição</th>
          <th scope="col" style="text-align:right">Valor</th>
          <th scope="col" style="text-align:center">Ação</th>
        </tr></thead>
        <tbody>${filteredMyTxs.sort((a,b)=>a.date.localeCompare(b.date)).map((t,i)=>`
          <tr style="border-bottom:1px solid var(--border-light);background:${i%2===0?'transparent':'var(--surface-2)'}">
            <td style="padding:10px 14px;color:var(--text-muted);font-size:12px">${fmtDate(t.purchaseDate||t.date)}</td>
            <td style="padding:10px 14px">${chip(t.category)}</td>
            <td style="padding:10px 14px;color:var(--text-secondary)">${escapeText(displayDescription(t)||'—')}${t.purchase_type==='installment'?' · '+t.installment_num+'/'+t.total_installments:''}</td>
            <td style="padding:10px 14px;text-align:right;font-weight:700;color:${t.type==='income'?'var(--green-vivid)':'var(--danger)'}">${fmtMoney(t.amount)}<small class="fin-state">${settlement(t)}</small></td>
            <td style="padding:10px 14px;text-align:center">
              ${t.status==='pending'&&t.type==='expense' ? `<button onclick="${billInfo(t)?'confirmExtTx':'confirmTx'}(${t.id})" style="background:var(--petrol);border:none;color:#fff;border-radius:6px;padding:4px 10px;cursor:pointer;font-size:11px" title="Confirmar">✓</button>` : ''}
              ${!ledger.expenses.has(t.id)||ledger.expenses.get(t.id).paid>=ledger.expenses.get(t.id).total ? '' : `<button onclick="openRecvModalById(${t.id})" style="background:var(--green-vivid);border:none;color:#fff;border-radius:6px;padding:4px 9px;cursor:pointer;font-size:11px" title="Receber">${categoryGlyph('Recebimento')}</button>`}
              
            </td>
          </tr>`).join('')}
        </tbody>
      </table>`;
}

// ─── MEU PERFIL (conta) ───────────────────────────────────────────────────────
