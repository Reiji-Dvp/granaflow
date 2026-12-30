'use strict';
// ─── DASHBOARD ───────────────────────────────────────────────────────────────
let dashYM    = ym(today());
let txFilter  = 'todos'; // 'todos' | 'income' | 'expense' | 'pending'

function setTxFilter(filter, el) {
  txFilter = filter;
  document.querySelectorAll('.tx-chip').forEach(c => c.classList.remove('active'));
  el.classList.add('active');
  renderDashboard();
}



function dashChangeMo(dir) {
  const [y,m] = dashYM.split('-').map(Number);
  const d = new Date(y, m-1+dir, 1);
  dashYM = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;
  renderDashboard();
}

function reviewHint(r,ledger){
  const other=ledger.unused.some(x=>x.tx.id!==r.tx.id&&x.tx.date===r.tx.date&&
    canonical(x.person)===canonical(r.person)&&x.ref===r.ref&&cents(x.tx.amount)===cents(r.tx.amount));
  if(other)return 'Possível duplicidade · confira os comprovantes';
  if(r.left<=100)return 'Diferença de até R$ 1,00 · confira o valor';
  if(r.id!=null||r.left!==cents(r.tx.amount))return 'Abatimento parcial ou vinculado · confira o destino';
  const candidates=[ym(addMo(r.tx.date,-1)),ym(r.tx.date)].filter(m=>m!==r.ref&&
    ledger.remaining(r.person,m,r.category,null)===r.left);
  return candidates.length===1?'Saldo compatível em '+moLabel(candidates[0]):'Confira a referência';
}

async function renderDashboard() {
  const all    = await withPurchaseDates(await DB.getAll('transactions'));
  const owner=await ownerName();
  const ledger=buildLedger(all,owner);
  await prepareSummary(ledger);
  const todayYM=ym(today());
  const mTxs=all.filter(t=>ym(t.date)===dashYM);
  document.getElementById('dash-mo-label').textContent=moLabel(dashYM);
  document.getElementById('dash-sub').textContent='Entradas e despesas confirmadas';
  drawBalance(dashYM,mTxs);
  drawRecent(mTxs,ledger,owner);
  drawSchedule(all,dashYM);
  await renderPaymentHistory();
  renderResumo(mTxs,ledger,'resumo-dash',dashYM);

  const review=document.getElementById('receipt-review');
  review.innerHTML=ledger.unused.length?`<details class="card review">
    <summary>Recebimentos a revisar (${ledger.unused.length}) · todos os meses</summary>
    <p>Estes valores já entraram no caixa. Confira o mês e o destino da parte sem abatimento.</p>
    ${ledger.unused.map(r=>`<button class="entry-line" onclick="openEditModal(${r.tx.id})">
      <span>${escapeText(r.person)} · ${escapeText(r.category||'Geral')}<small>Entrada em ${fmtDate(r.tx.date)} · Ref. ${moLabel(r.ref)}</small><small>#${r.tx.id} · ${reviewHint(r,ledger)}</small></span>
      <span>${money(r.left)}<small>Revisar</small></span></button>
      ${r.left<=100&&r.left<cents(r.tx.amount)?`<button class="btn btn-secondary btn-sm" onclick="toggleRounding(${r.tx.id},${jsArg(roundingKey(r))})">Confirmar arredondamento de ${money(r.left)} · #${r.tx.id}</button>`:''}`).join('')}
    </details>`:'';
  if(ledger.rounded.length)review.insertAdjacentHTML('beforeend',`<details class="card review">
    <summary>Arredondamentos neste dispositivo (${ledger.rounded.length})</summary>
    ${ledger.rounded.map(r=>`<button class="entry-line" onclick="toggleRounding(${r.tx.id},${jsArg(roundingKey(r))},true)">${escapeText(r.person)} · #${r.tx.id} · ${money(r.left)} · Desfazer</button>`).join('')}</details>`);

  // Pending fixed
  const pending = mTxs.filter(t=>dashYM===todayYM&&t.status==='pending'&&t.purchase_type==='fixed');
  document.getElementById('confirm-section').innerHTML = pending.length===0 ? '' :
    `<details class="card review">
      <summary>Despesas fixas a confirmar (${pending.length}) · ${moLabel(todayYM)}</summary>
      ${pending.map(t=>`<div class="confirm-item">
        <div><div style="font-weight:600;color:var(--text-primary)">${escapeText(t.description||t.category)}</div>
          <div style="font-size:12px;color:var(--text-muted)">${escapeText(t.category)} · ${escapeText(beneficiaryName(t,owner))}</div></div>
        <div style="display:flex;align-items:center;gap:8px">
          <span style="font-weight:700;color:var(--accent)">${fmtMoney(t.amount)}</span>
          <button class="btn btn-success btn-sm" aria-label="Confirmar" onclick="confirmTx(${t.id})">✓</button>
          <button class="btn btn-danger btn-sm" aria-label="Cancelar" onclick="cancelTx(${t.id})">✗</button>
        </div>
      </div>`).join('')}
    </details>`;

}

async function confirmTx(id) {
  const t = await DB.get('transactions',id);
  if(!t) return;
  if(!approveExpense(t))return;
  await DB.put('transactions', t);

  await updatePendingBadge();
  // Re-render active view
  const activeView = document.querySelector('.view.active')?.id;
  if(activeView === 'view-extrato') await renderExtrato();
  else if(activeView === 'view-financeiro') await renderFinanceiro();
  else await renderDashboard();
  toast('Confirmado!');
}
async function cancelTx(id) {
  await DB.del('transactions',id);  await updatePendingBadge(); renderDashboard(); toast('Cancelado.','warning');
}
async function updatePendingBadge() {
  const all = await DB.byIndex('status','pending');
  const n = all.filter(t=>ym(t.date)===ym(today())&&t.status==='pending'&&t.purchase_type==='fixed').length;
  const b = document.getElementById('badge-pending');
  b.style.display = n>0?'':'none'; b.textContent = n;
}

let curYM = ym(today());
let extPageSize = 20;

// ── Auto-confirm Fixed transactions whose date has arrived ──────────────────
async function autoConfirmDueFixed() {
  const all   = await DB.byIndex('status','pending');
  const todayStr = today();
  const due   = all.filter(t =>
    t.purchase_type === 'fixed' && !billInfo(t) &&
    t.status === 'pending' &&
    t.date <= todayStr
  );
  if(!due.length) return 0;
  await DB.write(due.map(t=>({table:'transactions',action:'update',data:{...t,status:'confirmed'}})));
  return due.length;
}
