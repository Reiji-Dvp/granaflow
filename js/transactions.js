'use strict';
function toggleCustomInstallments(sel) {
  const customDiv = document.getElementById('f-installments-custom');
  if(customDiv) customDiv.style.display = sel.value === 'custom' ? '' : 'none';
  updateInstPrev();
}

function getInstallmentCount() {
  const sel = document.getElementById('f-installments');
  if(sel.value === 'custom') {
    const num = Number(document.getElementById('f-installments-num')?.value);
    return Number.isInteger(num)&&num>=2&&num<=120 ? num : 0;
  }
  return parseInt(sel.value) || 2;
}

function installmentPlan(amount,n){
  if(!Number.isInteger(n)||n<2||n>120)throw Error('Informe de 2 a 120 parcelas.');
  const unit=cents(amount);
  if(!Number.isSafeInteger(unit*n)||unit<1||Number(amount.toFixed(2))!==amount)
    throw Error('Informe um valor com até duas casas decimais.');
  if(document.getElementById('f-total-mode').checked){
    if(unit<n)throw Error('Total insuficiente para as parcelas.');
    const [per,last]=splitAmount(amount,n);
    return {per,last,total:amount};
  }
  return {per:amount,last:amount,total:unit*n/100};
}

function changeAmountMode(){
  const input=document.getElementById('f-amount');
  const n=getInstallmentCount();
  if(input.value&&n){
    const unit=cents(input.value);
    const totalMode=document.getElementById('f-total-mode').checked;
    input.value=totalMode?(unit*n/100).toFixed(2):unit%n===0?(unit/n/100).toFixed(2):'';
  }
  updateInstPrev();
}

function updateInstPrev() {
  document.getElementById('amount-label').textContent=tipoComp!=='installment'?'Valor (R$)':
    document.getElementById('f-total-mode').checked?'Total da compra (R$)':'Valor da parcela (R$)';
  if(tipoComp !== 'installment') return;
  const amt = parseFloat(document.getElementById('f-amount').value) || 0;
  const n = getInstallmentCount();
  const el=document.getElementById('inst-preview');
  try{
    if(!amt){el.textContent='—';return}
    const {per:part,last,total}=installmentPlan(amt,n);
    el.textContent=(last===part?n+'x de '+fmtMoney(part):(n-1)+'x de '+fmtMoney(part)+' + '+fmtMoney(last))+' · Total '+fmtMoney(total);
  }catch(e){el.textContent=e.message}
}

async function populateCatSelect(incomeMode=false) {
  const cats = await DB.getAll('categories');
  const f = incomeMode ? cats.filter(c=>c.type==='income') : cats.filter(c=>c.type!=='income');
  const el = document.getElementById('f-category');
  if(el) el.innerHTML = f.map(c=>`<option value="${escapeText(c.name)}">${escapeText(c.name)}</option>`).join('');
  el.dated=datedCategories(f);
  categorySelect(el,f);
  if(!incomeMode)suggestCard();
}

async function populateBenDatalist() {
  document.getElementById('f-beneficiary').placeholder=await ownerName();
  const names=await directoryNames();
  document.getElementById('ben-datalist').innerHTML = names.map(n=>`<option value="${escapeText(n)}">`).join('');
}

function resetForm() {
  ['f-amount','f-description','f-notes','f-beneficiary'].forEach(id => document.getElementById(id).value = '');
  document.getElementById('f-date').value = today();
  document.getElementById('f-card').value='';
  previewCard();
  tipoComp = 'cash';
  document.getElementById('f-total-mode').checked=false;
  document.getElementById('f-installments').value='2';
  toggleCustomInstallments(document.getElementById('f-installments'));
  document.querySelectorAll('#tipo-compra .tg-btn').forEach((b,i)=>b.classList.toggle('active',i===0));
  document.getElementById('field-inst').style.display = 'none';
  document.getElementById('field-inst-prev').style.display = 'none';
  populateCatSelect(false);
}

// Income form — opens a modal
function openIncomeForm() {
  const m = document.createElement('div');
  m.className = 'modal-overlay'; m.id = 'income-modal';
  m.innerHTML = `<div class="modal">
    <div class="modal-title"><svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"><line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 000 7h5a3.5 3.5 0 010 7H6"/></svg> Registrar Entrada</div>
    <button class="modal-close" onclick="document.getElementById('income-modal').remove()">✕</button>
    <div class="form-grid" style="margin-bottom:16px">
      <div class="form-group">
        <label>Data <span class="req">*</span></label>
        <input type="date" id="inc-date" class="form-control" value="${today()}">
      </div>
      <div class="form-group">
        <label>Categoria <span class="req">*</span></label>
        <select id="inc-category" class="form-control"></select>
      </div>
      <div class="form-group">
        <label>Valor (R$) <span class="req">*</span></label>
        <input type="number" id="inc-amount" class="form-control" placeholder="0,00" min="0.01" step="0.01">
      </div>
      <div class="form-group">
        <label>Origem / Beneficiário</label>
        <input type="text" id="inc-beneficiary" class="form-control" placeholder="Ex: Empresa, Cliente...">
      </div>
      <div class="form-group form-full">
        <label>Descrição</label>
        <input type="text" id="inc-description" class="form-control" placeholder="Ex: Salário Março, Freelance...">
      </div>
    </div>
    <div class="form-actions" style="margin-top:0;padding-top:12px;position:sticky;bottom:0;background:var(--surface);border-top:1px solid var(--border)">
      <button class="btn btn-secondary" onclick="document.getElementById('income-modal').remove()">Cancelar</button>
      <button class="btn btn-success" onclick="saveIncome()"><svg width="13" height="13" viewBox="0 0 24 24" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" fill="none"><path d="M19 21H5a2 2 0 01-2-2V5a2 2 0 012-2h11l5 5v11a2 2 0 01-2 2z"/><polyline points="17 21 17 13 7 13 7 21"/><polyline points="7 3 7 8 15 8"/></svg> Salvar Entrada</button>
    </div>
  </div>`;
  document.getElementById('modal-c').appendChild(m);
  // populate income categories
  DB.getAll('categories').then(cats => {
    document.getElementById('inc-category').innerHTML =
      cats.filter(c=>c.type==='income').map(c=>`<option value="${escapeText(c.name)}">${escapeText(c.name)}</option>`).join('');
    categorySelect(document.getElementById('inc-category'),cats);
  });
}

async function saveIncome() {
  const date        = document.getElementById('inc-date').value;
  const category    = document.getElementById('inc-category').value;
  const amount      = parseFloat(document.getElementById('inc-amount').value);
  const beneficiary = document.getElementById('inc-beneficiary').value.trim();
  const description = document.getElementById('inc-description').value.trim();
  if(!date||!category||!amount){toast('Preencha data, categoria e valor.','error'); return;}
  if(amount<=0){toast('Valor deve ser maior que zero.','error'); return;}
  await DB.add('transactions',{date,category,type:'income',purchase_type:'cash',amount,description,beneficiary,notes:'',status:'confirmed',installment_num:1,total_installments:1,group_id:null,created_at:Date.now()});
  document.getElementById('income-modal')?.remove();
  toast('Entrada registrada!');
  await updatePendingBadge();
  navigate('extrato');
}

async function saveTransaction(type='expense') {
  const date        = document.getElementById('f-date').value;
  const category    = document.getElementById('f-category').value;
  const amount      = parseFloat(document.getElementById('f-amount').value);
  const description = document.getElementById('f-description').value.trim();
  const beneficiary = document.getElementById('f-beneficiary').value.trim();
  const notes       = document.getElementById('f-notes').value.trim();
  if(!date||!category||!amount){toast('Preencha data, categoria e valor.','error'); return;}
  if(amount<=0){toast('Valor deve ser maior que zero.','error'); return;}
  const first=document.getElementById('card-first').value;
  const card=previewCard(true);
  const schedule=document.getElementById('category-pending').checked&&categorySchedule(date);
  if(card&&(!first||first<date)){toast('Confira o primeiro vencimento.','error');return}
  const base={category,type,description,beneficiary,created_at:Date.now()};
  function occurrence(i){
    const at=addMo(date,i);
    if(!card&&schedule){
      return {notes,date:at,due_date:categoryDue(addMo(ym(schedule.first)+'-01',i),schedule.day),status:'pending'};
    }
    if(!card)return {notes,date:at,due_date:null,status:i?'pending':'confirmed'};
    const {due,close}=invoiceFor(card,date,i,first);
    const purchase=tipoComp==='fixed'?at:date;
    return {date:due,due_date:due,status:'pending',
      notes:`Cartão · ${card.name}\nCompra ${purchase} · Fecha ${close}\n${notes}`};
  }

  if(tipoComp==='cash') {
    await DB.add('transactions',{...base,...occurrence(0),purchase_type:'cash',amount,installment_num:1,total_installments:1,group_id:null});

    toast('Despesa salva!');
  } else if(['installment','fixed'].includes(tipoComp)) {
    const fixed=tipoComp==='fixed', n=fixed?18:getInstallmentCount();
    let plan;
    try{plan=fixed?{per:amount,last:amount,total:amount}:installmentPlan(amount,n)}
    catch(e){toast(e.message,'error');return}
    const {per,last,total}=plan;
    const gid=newId(), total_installments=fixed?0:n;
    const changes=[{table:'installment_groups',action:'insert',data:{
      id:gid,type:tipoComp,description,category,beneficiary,total_amount:total,total_installments,purchase_date:date
    }}];
    for(let i=0;i<n;i++){
      changes.push({table:'transactions',action:'insert',data:{
        ...base,...occurrence(i),purchase_type:tipoComp,amount:i===n-1?last:per,
        installment_num:i+1,total_installments,group_id:gid
      }});
    }
    await DB.write(changes);
    toast(fixed?'Despesa fixa registrada!':n+' parcelas criadas, total de '+fmtMoney(total));
  }
  await updatePendingBadge();
  resetForm();
  navigate('extrato',card?ym(first):ym(date));
}
