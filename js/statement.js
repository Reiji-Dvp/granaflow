'use strict';
function resetExtPage() { extPageSize = 20; }
function loadMoreExt() { extPageSize += 20; renderExtrato(); }

function changeMo(dir) {
  const [y,m] = curYM.split('-').map(Number);
  const d = new Date(y, m-1+dir, 1);
  curYM = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  resetExtPage();
  renderExtrato();
}

async function renderExtrato() {
  if(!curYM) curYM = ym(today());
  document.getElementById('ext-mo-label').textContent = moLabel(curYM);
  const uid=DB.owner, period=curYM;
  const snapshot=await DB.getAll('transactions');
  const all=await withPurchaseDates(snapshot);
  const owner=await ownerName();
  const ledger=buildLedger(all,owner);
  await prepareSummary(ledger);
  const cats = await DB.getAll('categories');
  const catMap=Object.create(null); cats.forEach(c=>catMap[c.name]=c);

  let txs = all.filter(t=>ym(t.date)===curYM);
  const fType = document.getElementById('filter-type').value;
  const fCat  = document.getElementById('filter-cat').value;
  const fBen  = document.getElementById('filter-ben').value;
  if(fType) txs=txs.filter(t=>t.type===fType);
  if(fCat)  txs=txs.filter(t=>t.category===fCat);
  if(fBen === '__pessoal__') txs = txs.filter(t=>beneficiaryName(t,owner)===owner);
  else if(fBen) txs = txs.filter(t=>beneficiaryName(t,owner)===fBen);

  const allCats = [...new Set(all.map(t=>t.category))].sort();
  const allBens = [...new Set(all.map(t=>beneficiaryName(t,owner)).filter(name=>name&&name!==owner))].sort();
  const sel=(id,items,val)=>{
    document.getElementById(id).innerHTML=document.getElementById(id).options[0].outerHTML+(id==='filter-ben'?`<option value="__pessoal__">${escapeText(owner)} (você)</option>`:'')+items.map(i=>`<option value="${escapeText(i)}">${escapeText(i)}</option>`).join('');
    document.getElementById(id).value=val;
  };
  sel('filter-cat',allCats,fCat); sel('filter-ben',allBens,fBen);
  txs.sort((a,b)=>a.date.localeCompare(b.date));

  const tbody = document.getElementById('ext-tbody');
  const loadMoreWrap = document.getElementById('ext-load-more-wrap');
  const bulk=document.getElementById('ext-bulk');
  bulk.hidden=true;
  if(!txs.length) {
    tbody.innerHTML=`<tr><td colspan="7" style="text-align:center;padding:44px;color:var(--text-muted)">Nenhuma transação encontrada.</td></tr>`;
    ['ext-tfoot','totals-bar','resumo-ext'].forEach(id=>{ const el=document.getElementById(id); if(el) el.innerHTML=''; });
    if(loadMoreWrap) loadMoreWrap.innerHTML = '';
    return;
  }

  // Pagination: totals always computed on the FULL filtered set (txs),
  // but only the first extPageSize rows are rendered in the table.
  const fullTxs  = txs;
  const visibleTxs = fullTxs.slice(0, extPageSize);

  const eligible=txs.filter(t=>t.status==='pending'&&t.type==='expense'&&!billInfo(t));
  if(eligible.length){
    const button=document.getElementById('ext-confirm-all');
    const sum=money(eligible.reduce((n,t)=>n+cents(t.amount),0));
    const ids=new Set(eligible.map(t=>t.id));
    button.disabled=false;
    bulk.hidden=false;
    button.textContent=`Confirmar todas (${ids.size}) · ${sum}`;
    button.onclick=async()=>{
      const more=eligible.some(t=>!visibleTxs.includes(t));
      const message=`Confirmar ${ids.size} despesa(s) de ${moLabel(period)} no total de ${sum}?

Inclui todas as pendências dos filtros atuais${more?', inclusive as que aparecem ao carregar mais':''}. Faturas de cartão ficam de fora.`;
      if(button.disabled||!confirm(message))return;
      button.disabled=true;
      try{
        assertOwner(uid);
        if(period!==curYM||[fType,fCat,fBen].some((v,i)=>v!==document.getElementById(['filter-type','filter-cat','filter-ben'][i]).value))throw Error('Filtros alterados');
        const changes=snapshot.filter(t=>ids.has(t.id)).map(t=>({
          table:'transactions',action:'update',data:{...t,status:'confirmed'}
        }));
        await DB.write(changes,live=>JSON.stringify(live)===JSON.stringify(snapshot));
        toast('Despesas confirmadas.','success');
      }catch{
        toast('Não foi possível confirmar. Confira o extrato atualizado.','warning');
      }finally{
        if(DB.owner===uid){await updatePendingBadge();await renderExtrato()}
      }
    };
  }

  const chip = name => categoryLabel(name,catMap[name]);
  const instLabel = t => {
    if(t.purchase_type==='installment') return `<span class="badge badge-inst">${t.installment_num}/${t.total_installments}</span>`;
    if(t.purchase_type==='fixed') return `<span class="badge badge-fixed">Fixo</span>`;
    return `<span style="color:var(--text-faint);font-size:12px">—</span>`;
  };

  tbody.innerHTML = visibleTxs.map(t=>`<tr class="${t.status==='pending'?'row-pending':''}">
    <td style="white-space:nowrap;font-size:12.5px">
      ${fmtDate(t.purchaseDate||t.date)}${t.status==='pending'?'<span style="margin-left:4px;font-size:10px;color:var(--yellow);font-weight:700">•</span>':''}
      ${t.due_date&&(billInfo(t)||t.due_date!==t.date)?`<div style="font-size:10px;color:var(--text-muted)">venc. ${fmtDate(t.due_date)}</div>`:''}
    </td>
    <td>${chip(t.category)}</td>
    <td><div style="font-weight:500;color:var(--text-primary)">${escapeText(displayDescription(t)||'—')}</div>
      ${t.notes?`<div style="font-size:11px;color:var(--text-muted)">${escapeText(statementNotes(t))}</div>`:''}</td>
    <td>${beneficiaryName(t,owner)?`<span style="background:var(--surface-2);padding:3px 9px;border-radius:20px;font-size:12px;font-weight:600;border:1px solid var(--border)">${escapeText(beneficiaryName(t,owner))}</span>`:'<span style="color:var(--text-faint);font-size:12px">—</span>'}</td>
    <td style="text-align:center">${instLabel(t)}</td>
    <td style="text-align:right;font-weight:700;color:${t.type==='income'?'var(--green-vivid)':'var(--danger)'};white-space:nowrap">
      ${t.type==='income'?'+':'−'}${fmtMoney(t.amount)}</td>
    <td><div style="display:flex;gap:2px;align-items:center;justify-content:center">
      ${t.status==='pending'?`<button class="icon-btn confirm" title="${billInfo(t)?'Registrar pagamento':'Confirmar'}" onclick="confirmExtTx(${t.id})"><svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg></button>`:''}
      <button class="icon-btn edit" title="Editar" onclick="openEditModal(${t.id})"><svg viewBox="0 0 24 24"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg></button>
      ${ledger.expenses.has(t.id)&&ledger.expenses.get(t.id).paid<ledger.expenses.get(t.id).total?`<button class="icon-btn recv" title="Registrar recebimento" onclick="openRecvModalById(${t.id})"><svg viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg></button>`:''}
      <button class="icon-btn del" title="Excluir" onclick="deleteTx(${t.id})"><svg viewBox="0 0 24 24"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6"/><path d="M10 11v6M14 11v6"/><path d="M9 6V4a1 1 0 011-1h4a1 1 0 011 1v2"/></svg></button>
    </div></td>
  </tr>`).join('');

  // Load-more button — only shown if there are more filtered results beyond current page
  const remaining = fullTxs.length - visibleTxs.length;
  if(loadMoreWrap) {
    loadMoreWrap.innerHTML = remaining > 0
      ? `<div style="text-align:center;padding:12px 0">
           <button class="btn btn-secondary btn-sm" onclick="loadMoreExt()">
             Carregar mais (${remaining} restante${remaining>1?'s':''})
           </button>
         </div>`
      : '';
  }

  const totalInc  = txs.filter(t=>t.type==='income').reduce((s,t)=>s+t.amount,0);
  const totalExp  = txs.filter(t=>t.type==='expense'&&t.status==='confirmed').reduce((s,t)=>s+t.amount,0);
  const saldo=totalInc-totalExp;
  const {open,paid,total}=ledger.totals(txs);
  const awaiting=txs.filter(t=>t.type==='expense'&&t.status==='pending').reduce((n,t)=>n+cents(t.amount),0);
  const statusLabel=awaiting?money(awaiting)+' a confirmar'+(open?' · '+money(open)+' em aberto':''):
    total===0?'Sem despesas':open===0?'Quitado':money(open)+' em aberto';
  const statusBadge=awaiting||!total||!paid?'pend':open?'partial':'paid';

  document.getElementById('ext-tfoot').innerHTML =
    `<tr class="tfoot-row"><td colspan="3"></td><td></td><td></td>
      <td style="text-align:right;font-size:14.5px">${saldo>=0?'+':''}${fmtMoney(saldo)}</td>
      <td style="font-size:11px;opacity:.6">Saldo</td></tr>`;

  document.getElementById('totals-bar').innerHTML = `
    <div class="ti"><span class="tl">Entradas</span><span class="tv pos">${fmtMoney(totalInc)}</span></div>
    <div class="ti"><span class="tl">Despesas</span><span class="tv neg">−${fmtMoney(totalExp)}</span></div>
    <div class="ti"><span class="tl">Saldo</span><span class="tv ${saldo>=0?'pos':'neg'}">${saldo>=0?'+':''}${fmtMoney(saldo)}</span></div>
    <div class="ti" style="margin-left:auto"><span class="tl">Status</span><span class="eft-status-badge ${statusBadge}" style="font-size:11px;padding:3px 9px">${statusLabel}</span></div>`;

  renderResumo(txs,ledger,'resumo-ext',curYM);
}

async function confirmExtTx(id) {
  const t = await DB.get('transactions', id);
  if(!t) return;
  if(!approveExpense(t))return;
  await DB.put('transactions', t);

  await updatePendingBadge();
  await renderExtrato();
  toast('Confirmado!');
}
// ─── EDIT TRANSACTION MODAL ───────────────────────────────────────────────────
async function openEditModal(id) {
  const t = await DB.get('transactions', id);
  if(!t) return;
  const cats = await DB.getAll('categories');
  const txs  = await DB.getAll('transactions');
  if(!cats.some(c=>c.name===t.category))cats.push({name:t.category,type:t.type});
  const dest=receiptDetails(t);
  const targets=[...new Set([dest?.category,...txs.filter(x=>x.type==='expense').map(x=>x.category)].filter(Boolean))].sort();
  const catOpts = cats.map(c=>`<option value="${escapeText(c.name)}" ${c.name===t.category?'selected':''}>${escapeText(c.name)}</option>`).join('');
  const benNames=await directoryNames();
  const group=t.group_id && await DB.get('installment_groups',t.group_id);
  const purchaseDate=billInfo(t)?.purchase||(t.purchase_type==='installment'&&group?.purchase_date);
  const isGroup = group && (t.purchase_type==='installment'||t.purchase_type==='fixed');

  const m = document.createElement('div');
  m.className='modal-overlay'; m.id='edit-modal';
  m.innerHTML = `<div class="modal edit-modal-compact" style="max-width:480px">
    <div class="modal-title">
      <div style="display:flex;align-items:center;gap:10px">
        <span style="width:32px;height:32px;border-radius:8px;background:var(--petrol-light);display:inline-flex;align-items:center;justify-content:center">
          <svg width="16" height="16" viewBox="0 0 24 24" stroke="var(--petrol)" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
        </span>
        Editar Lançamento
      </div>
    </div>
    <button class="modal-close" onclick="document.getElementById('edit-modal').remove()">✕</button>
    <div class="form-grid" style="margin-bottom:16px">
      <div class="form-group">
        <label>${purchaseDate?'Data da compra':'Data'}</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
          <input type="date" id="ed-date" class="form-control" value="${purchaseDate||t.date}" ${purchaseDate?'readonly':''}>
        </div>
        ${billInfo(t)?`<small class="form-hint">${escapeText(billInfo(t).name)} · ${t.status==='pending'?'A pagar':'Pago'}</small>`:purchaseDate?`<small class="form-hint">Parcela ${t.installment_num}/${t.total_installments} · ${moLabel(ym(t.date))}</small>`:''}
      </div>
      <div class="form-group">
        <label>Vencimento ${billInfo(t)?'da fatura':'(opcional)'}</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="12" y1="14" x2="12" y2="18"/><line x1="10" y1="16" x2="14" y2="16"/></svg>
          <input type="date" id="ed-due-date" class="form-control" value="${t.due_date||''}">
        </div>
        <span class="form-hint">Data de vencimento real (aparece no extrato abaixo da data)</span>
      </div>
      <div class="form-group">
        <label>Categoria</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><path d="M20.59 13.41l-7.17 7.17a2 2 0 01-2.83 0L2 12V2h10l8.59 8.59a2 2 0 010 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
          <select id="ed-category" ${dest?'disabled':''} class="form-control">${catOpts}</select>
        </div>
      </div>
      <div class="form-group">
        <label>Valor (R$)</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg>
          <input type="number" id="ed-amount" class="form-control" value="${t.amount}" min="0.01" step="0.01">
        </div>
      </div>
      <div class="form-group">
        <label>Beneficiário</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
          <input type="text" id="ed-beneficiary" placeholder="${t.type==='expense'?escapeText(await ownerName()):''}" ${dest?.id!=null?'readonly':''} class="form-control" list="ed-ben-dl" value="${escapeText(t.beneficiary||dest?.person||'')}">
          <datalist id="ed-ben-dl">${benNames.map(n=>`<option value="${escapeText(n)}">`).join('')}</datalist>
        </div>
      </div>
      <div class="form-group form-full">
        ${dest?`<label for="ed-ref">Mês da despesa</label>
        <input class="form-control" type="month" id="ed-ref" value="${dest.ref}" ${dest.id!=null?'readonly':''}>
        <label for="ed-target">${dest.id!=null?'Vinculado ao lançamento original':'Categoria a abater'}</label>
        <select class="form-control" id="ed-target" ${dest.id!=null?'disabled':''}>
          <option value="">Geral · despesas mais antigas</option>
          ${targets.map(c=>`<option ${c===dest.category?'selected':''}>${escapeText(c)}</option>`).join('')}
        </select>`:`<label>Descrição</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><line x1="21" y1="6" x2="3" y2="6"/><line x1="21" y1="12" x2="3" y2="12"/><line x1="21" y1="18" x2="9" y2="18"/></svg>
          <input type="text" id="ed-description"  class="form-control" value="${escapeText(displayDescription(t)||'')}">
        </div>`}
      </div>
      <div class="form-group form-full">
        <label>Observações</label>
        <input type="text" id="ed-notes" class="form-control" value="${escapeText(billInfo(t)?billInfo(t).memo:creditMarker(t)?t.notes.slice(creditMarker(t).prefix.length):t.notes||'')}" placeholder="Opcional">
      </div>
    </div>
    ${t.purchase_type==='installment'?`
    <div class="form-grid" style="margin-bottom:0">
      <div class="form-group">
        <label>Parcela atual</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
          <input type="number" id="ed-inst-num" class="form-control" value="${t.installment_num||1}" min="1" max="${t.total_installments||1}">
        </div>
        <span class="form-hint">Número desta parcela</span>
      </div>
      <div class="form-group">
        <label>Total de parcelas</label>
        <div class="field-icon-wrap">
          <svg viewBox="0 0 24 24"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>
          <input type="number" id="ed-inst-total" class="form-control" value="${t.total_installments||1}" min="1" max="120">
        </div>
        <span class="form-hint">Total de parcelas do grupo</span>
      </div>
    </div>`:''}
    ${isGroup?`<div style="background:rgba(245,196,0,.1);border:1px solid rgba(245,196,0,.3);border-radius:var(--r-sm);padding:10px 14px;margin-bottom:14px;font-size:12.5px;color:var(--text-secondary)">
      <strong>Lançamento agrupado</strong> (${t.purchase_type==='fixed'?'Fixo':'Parcelado'})
      <div style="margin-top:6px;display:flex;gap:8px">
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:500">
          <input type="radio" name="ed-scope" value="one" checked> Só este
        </label>
        <label style="display:flex;align-items:center;gap:5px;cursor:pointer;font-weight:500">
          <input type="radio" name="ed-scope" value="future"> Este e os futuros
        </label>
      </div>
    </div>`:''}
    <div class="form-actions" style="margin-top:0;padding-top:14px">
      <button class="btn btn-secondary" onclick="document.getElementById('edit-modal').remove()">Cancelar</button>
      <button class="btn btn-primary" onclick="saveEdit(${t.id}, ${!!isGroup})">
        <svg width="14" height="14" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg>
        Salvar
      </button>
    </div>
  </div>`;
  document.getElementById('modal-c').appendChild(m);
  categorySelect(m.querySelector('#ed-category'),cats);
}

async function saveEdit(id, isGroup) {
  const t = await DB.get('transactions', id);
  if(!t) { toast('Lançamento não encontrado.', 'error'); return; }
  try {
  const dateField=document.getElementById('ed-date');
  let date=dateField.readOnly?t.date:dateField.value;
  const due_date    = document.getElementById('ed-due-date')?.value || null;
  const category    = document.getElementById('ed-category').value;
  const amount      = parseFloat(document.getElementById('ed-amount').value);
  const beneficiary = document.getElementById('ed-beneficiary').value.trim();
  const dest=receiptDetails(t);
  let description;
  if(dest){
    const ref=document.getElementById('ed-ref').value;
    const target=document.getElementById('ed-target').value;
    if(!ref||!beneficiary){toast('Informe o mês e o beneficiário.','error');return}
    const changed=ref!==dest.ref||target!==(dest.category||'')||beneficiary!==dest.person;
    if(changed||cents(amount)>cents(t.amount)){
      const others=(await DB.getAll('transactions')).filter(x=>x.id!==id);
      const available=buildLedger(others,await ownerName()).remaining(beneficiary,ref,target,dest.id);
      if(cents(amount)>available){toast('Em aberto para este destino: '+money(available),'error');return}
    }
    description=changed||!t.description.includes(' · Ref.')?receiptDescription(beneficiary,target,dest.id,ref):t.description;
  }else description=document.getElementById('ed-description').value.trim();
  if(billInfo(t)){
    if(!due_date||due_date<billInfo(t).purchase||due_date<billInfo(t).close)return toast('Confira o vencimento da fatura.','error');
    if(t.status==='pending')date=due_date;
  }
  let notes=document.getElementById('ed-notes').value.trim();
  if(creditMarker({notes})){toast('Texto reservado para crédito mensal.','error');return}
  const marker=creditMarker(t);
  if(marker&&dest&&description===t.description&&cents(amount)===cents(t.amount)){
    notes=marker.prefix.trim()+(notes?'\n'+notes:'');
  }else if(marker&&!confirm('Esta alteração remove a classificação de crédito. Revisar o saldo após salvar?'))return;
  const instNumEl   = document.getElementById('ed-inst-num');
  const instTotalEl = document.getElementById('ed-inst-total');
  const instNum     = instNumEl ? (parseInt(instNumEl.value)||t.installment_num||1) : (t.installment_num||1);
  const instTotal   = instTotalEl ? (parseInt(instTotalEl.value)||t.total_installments||1) : (t.total_installments||1);
  if(!amount||amount<=0){toast('Valor inválido.','error');return;}

  const canEditGroup = t.group_id && await DB.get('installment_groups',t.group_id);
  const scope = isGroup && canEditGroup ? document.querySelector('input[name="ed-scope"]:checked')?.value || 'one' : 'one';

  const fixed=t.purchase_type==='fixed';
  const changes=[];
  if(scope==='future' && t.group_id) {
    const allTxs  = await DB.byIndex('group_id',t.group_id);
    const newNum  = Math.max(instNum, 1);
    const newTotal= Math.max(instTotal, 1);

    // All parcels in this group sorted by installment_num
    const allGroup = allTxs
      .filter(tx => tx.group_id === t.group_id)
      .sort((a,b) => a.installment_num - b.installment_num);

    // Parcels from current position onwards (by original order, not by installment_num value)
    // "future" = same group, installment_num >= current transaction's original installment_num
    const futureGroup = allGroup.filter(tx => tx.installment_num >= t.installment_num);

    // New sequence: edited parcel gets newNum, next gets newNum+1, etc.
    // Any parcel whose new installment_num would exceed newTotal gets DELETED
    if(!fixed && newNum>newTotal){toast('O número da parcela excede o total.','error');return}
    if(!fixed && futureGroup.length+newNum-1>newTotal){
      const n=futureGroup.length+newNum-1-newTotal;
      if(!confirm('Esta alteração removerá '+n+' parcela(s) da série. Continuar?'))return;
    }
    let counter = newNum;
    let updated = 0;
    let deleted = 0;

    for(const tx of futureGroup) {
      if(!fixed && counter > newTotal) {
        // This parcel is beyond the new total — remove it
        changes.push({table:'transactions',action:'delete',data:{id:tx.id}});

        deleted++;
      } else {
        const updatedTx = {
          ...tx,
          category,
          beneficiary,
          description,
          notes:billInfo(tx)?billInfo(tx).prefix+notes:notes,
          amount,
          installment_num:    counter,
          total_installments: fixed?0:newTotal,
          due_date: tx.id === id ? (due_date || tx.due_date || null) : tx.due_date,
          date:     tx.id === id ? date : tx.date,
        };
        changes.push({table:'transactions',action:'update',data:updatedTx});

        updated++;
        counter++;
      }
    }

    const msg = deleted > 0
      ? `${updated} atualizado(s), ${deleted} removido(s) — sequência ajustada.`
      : `${updated} lançamento(s) atualizados!`;
    await DB.write(changes); toast(msg);
  } else {
    const safeTotal = Math.max(instTotal, 1);
    const safeNum   = Math.min(Math.max(instNum, 1), safeTotal);
    const single    = {...t, date, due_date:due_date||null, category, amount, beneficiary,
                        description, notes:billInfo(t)?billInfo(t).prefix+notes:notes, installment_num:fixed?t.installment_num:safeNum, total_installments:fixed?0:safeTotal};
    changes.push({table:'transactions',action:'update',data:single});

    // If total changed and transaction is installment, update total_installments on all group parcels
    if(t.purchase_type === 'installment' && canEditGroup && safeTotal !== t.total_installments) {
      const allTxs = await DB.byIndex('group_id',t.group_id);
      const siblings = allTxs.filter(tx => tx.group_id === t.group_id && tx.id !== t.id);
      for(const sib of siblings) {
        const updated = {...sib, total_installments: safeTotal};
        changes.push({table:'transactions',action:'update',data:updated});

      }
    }
    await DB.write(changes);
    toast('Lançamento atualizado!');
  }

  document.getElementById('edit-modal')?.remove();
  if(document.querySelector("#view-dashboard.active")) await renderDashboard();
  else await renderExtrato();
  } catch(e) {
    console.error('saveEdit error:', e?.message, e);
    toast('Erro ao salvar: ' + (e?.message || 'tente novamente'), 'error');
  }
}

async function deleteTx(id) {
  const uid=DB.owner;
  const rows=await DB.getAll('transactions');
  const t=rows.find(x=>x.id===id);
  if(!t)return;
  async function remove(list){
    try{
      assertOwner(uid);
      await DB.write(list.map(({id})=>({table:'transactions',action:'delete',data:{id}})),
        live=>JSON.stringify(live)===JSON.stringify(rows));
    }catch{
      toast('Exclusão não concluída. Atualize o extrato e confira os lançamentos.','warning');
      return;
    }
    toast(list.length===1?'Lançamento excluído.':list.length+' parcelas excluídas.','success');
    await renderExtrato();
  }
  const group=t.group_id&&t.purchase_type==='installment'&&t.type==='expense'
    ?rows.filter(x=>x.group_id===t.group_id&&x.purchase_type==='installment'&&x.type==='expense'):[];
  if(group.length<2){
    if(confirm('Excluir este lançamento?'))await remove([t]);
    return;
  }
  const ledger=buildLedger(rows,await ownerName());
  const linked=new Set(rows.map(x=>receiptDetails(x)?.id).filter(x=>x!=null));
  const protectedRow=x=>linked.has(x.id)||ledger.expenses.get(x.id)?.paid||
    (x.status==='confirmed'&&billInfo(x));
  const scopes=[['Somente esta parcela',[t]],
    ['Esta e as próximas',group.filter(x=>Number(x.installment_num)>=Number(t.installment_num))],
    ['Todas as parcelas',group]];
  const dialog=document.createElement('dialog');
  dialog.className='receipt-dialog';
  dialog.id='delete-installments';
  dialog.innerHTML=`<form><header><h2>Excluir parcelas</h2></header>
    <p>${escapeText(displayDescription(t)||t.category)} · ${t.installment_num}/${t.total_installments}</p>
    ${scopes.map(([label,list],i)=>`<label class="delete-choice">
      <input type="radio" name="scope" value="${i}" ${i?'':'checked'}>
      <span>${label}<small>${list.length} de ${group.length} · ${money(list.reduce((sum,x)=>sum+cents(x.amount),0))}</small></span>
    </label>`).join('')}
    <p role="alert"></p><footer><button type="button" class="btn">Cancelar</button>
    <button class="btn btn-primary" type="submit">Excluir</button></footer></form>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  const form=dialog.querySelector('form'),submit=form.querySelector('[type=submit]');
  const selected=()=>scopes[Number(form.elements.scope.value)][1];
  form.querySelector('[type=button]').onclick=()=>dialog.close();
  form.onchange=()=>{
    const list=selected();
    const protectedItems=list.some(protectedRow);
    submit.disabled=!list.length||protectedItems&&list.length>1;
    form.querySelector('[role=alert]').textContent=protectedItems?
      'Há recebimento vinculado ou fatura paga. Revise o histórico. A exclusão individual pode alterar saldos e mantém os recebimentos.':'';
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(submit.disabled)return;
    const list=selected();
    if((list.length>1||list.some(protectedRow))&&!confirm('Excluir '+list.length+' parcela(s) no total de '+
      money(list.reduce((sum,x)=>sum+cents(x.amount),0))+'? Esta ação é permanente.'))return;
    submit.disabled=true;
    dialog.close();
    await remove(list);
  };
  form.onchange();
  dialog.showModal();
}

// ─── PROFILE ──────────────────────────────────────────────────────────────────
