'use strict';
// The issuer's cutoff is an estimate, always allow a statement-specific override.
function invoiceFor(card,purchase,index=0,first=''){
  const at=m=>addMo(ym(purchase)+'-'+String(card.day).padStart(2,'0'),m);
  const cutoff=due=>{
    const d=new Date(due+'T12:00:00');
    d.setDate(d.getDate()-card.gap);
    return localDate(d);
  };
  let month=0;
  if(first){
    month=(+first.slice(0,4)- +purchase.slice(0,4))*12 + +first.slice(5,7)- +purchase.slice(5,7);
  }else{
    while(month<3&&purchase>=cutoff(at(month)))month++;
  }
  const due=index===0&&first?first:at(month+index);
  return {due,close:cutoff(due)};
}
function validCard(c){
  return c&&typeof c.name==='string'&&c.name.trim().length>0&&c.name.length<=40&&!/\d{6}/.test(c.name.replace(/\D/g,''))&&
    Number.isInteger(c.day)&&c.day>=1&&c.day<=31&&Number.isInteger(c.gap)&&c.gap>=1&&c.gap<=28;
}
function categorySchedule(date){
  const select=document.getElementById('f-category');
  const day=select.dated?.find(c=>c.name===select.value)?.due_day;
  if(!day||!date)return null;
  const due=categoryDue(date,day);
  return {day,first:due<date?categoryDue(addMo(date,1),day):due};
}
function suggestCard(){
  document.getElementById('category-pending').checked=false;
  const el=document.getElementById('f-card');
  const name=document.getElementById('f-category').value;
  const match=el.cards?.find(c=>canonical(c.name)===canonical(name));
  el.value=match?.name||'';
  previewCard();
}
async function previewLinks(cards){
  const cats=await DB.getAll('categories'),all=await DB.getAll('transactions');
  const host=document.getElementById('card-links');
  host.replaceChildren();
  for(const c of cats.filter(c=>c.type!=='income')){
    const match=cards.find(x=>canonical(x.name)===canonical(c.name));
    if(!match&&!c.due_day)continue;
    const rows=all.filter(t=>t.type==='expense'&&t.category===c.name&&t.status==='pending'&&!billInfo(t));
    const row=document.createElement('div');
    row.className='config-row';
    const state=match?'Vinculado · cartão dia '+match.day:'Sem cartão';
    row.innerHTML=`<span>${escapeText(c.name)} · ${state}<small style="display:block">${c.due_day?'Categoria dia '+c.due_day+' · ':''}${rows.length} ${rows.length===1?'pendente':'pendentes'} · ${money(rows.reduce((n,t)=>n+cents(t.amount),0))}</small></span>`;
    const btn=document.createElement('button');
    btn.className='btn btn-secondary btn-xs';btn.type='button';
    btn.textContent=match?'Editar':'Criar cartão';
    btn.onclick=()=>{
      editCard(cards.indexOf(match));
      if(!match){
        document.getElementById('card-name').value=c.name;
        document.getElementById('card-day').value=c.due_day;
      }
      document.getElementById('card-gap').focus();
    };
    row.append(btn);host.append(row);
  }
  if(!host.children.length)host.textContent='Defina o vencimento em Categorias para começar.';
}
async function loadCards(){
  const cards=await DB.getSetting('cards',[]);
  const el=document.getElementById('f-card');
  const old=el.value;
  el.replaceChildren(new Option('Sem cartão',''));
  for(const c of cards)el.add(new Option(c.name,c.name));
  el.value=cards.some(c=>c.name===old)?old:'';
  document.getElementById('card-list').innerHTML=cards.map((c,i)=>`
    <div class="config-row"><span>${escapeText(c.name)}<small style="display:block">Vence dia ${c.day} · Fecha ${c.gap} dias antes</small></span>
      <button class="btn btn-secondary btn-xs" onclick="editCard(${i})">Editar</button>
      <button class="btn btn-danger btn-xs" onclick="removeCard(${i})">Remover</button></div>`).join('');
  el.cards=cards;
  previewCard(false);
  await previewLinks(cards);
}
function editCard(i){
  const c=document.getElementById('f-card').cards[i];
  for(const k of ['name','day','gap'])document.getElementById('card-'+k).value=c?.[k]??'';
  document.getElementById('card-name').dataset.original=c?.name||'';
}
async function saveCard(){
  const name=document.getElementById('card-name');
  const c={name:name.value.trim(),day:+document.getElementById('card-day').value,gap:+document.getElementById('card-gap').value};
  if(!validCard(c))return toast('Use um apelido sem número de cartão, dia de 1 a 31 e intervalo de 1 a 28 dias.','error');
  const cards=(await DB.getSetting('cards',[])).filter(x=>x.name!==name.dataset.original);
  if(cards.some(x=>canonical(x.name)===canonical(c.name)))return toast('Apelido já cadastrado.','error');
  await DB.setSetting('cards',[...cards,c]);
  await loadCards();editCard(-1);
}
async function removeCard(i){
  const c=document.getElementById('f-card').cards[i];
  if(!confirm('Remover '+c.name+'? As compras anteriores serão mantidas.'))return;
  await DB.setSetting('cards',(await DB.getSetting('cards',[])).filter(x=>x.name!==c.name));
  await loadCards();editCard(-1);
}
function previewCard(manual=false){
  const el=document.getElementById('f-card'),date=document.getElementById('f-date').value;
  const card=el.cards?.find(c=>c.name===el.value);
  const due=document.getElementById('card-first');
  const schedule=!card&&categorySchedule(date);
  document.getElementById('category-plan').hidden=!schedule;
  if(!schedule)document.getElementById('category-pending').checked=false;
  document.getElementById('category-estimate').textContent=schedule?'Primeiro vencimento em '+fmtDate(schedule.first)+'. Marque para deixar o pagamento pendente.':'';
  document.getElementById('first-wrap').hidden=!card;
  if(!card||!date){due.value='';return null}
  const bill=invoiceFor(card,date,0,manual?due.value:'');
  due.min=date;
  due.value=bill.due;
  document.getElementById('cutoff').textContent='Fechamento estimado em '+fmtDate(bill.close)+' · O valor só sai do caixa quando você registrar o pagamento.';
  return card;
}

// Preserve the purchase and issuer cutoff in the existing syncable notes field.
// date tracks the scheduled outflow until payment, then the actual cash date.
function billInfo(t){
  if(!t.due_date||t.type!=='expense')return null;
  const m=t.notes?.match(/^Cartão · ([^\n]+)\nCompra (\d{4}-\d\d-\d\d) · Fecha (\d{4}-\d\d-\d\d)(?:\n|$)/);
  return m?{name:m[1],purchase:m[2],close:m[3],prefix:m[0].trimEnd()+'\n',memo:t.notes.slice(m[0].length)}:null;
}
function statementNotes(t){
  const bill=billInfo(t),credit=creditMarker(t);
  if(credit)return 'Crédito de '+money(credit.amount)+' '+t.notes.slice(credit.prefix.length);
  if(!bill)return t.notes;
  const label=t.status==='confirmed'?'Pago em '+fmtDate(t.date):
    (today()<bill.close?'Fecha em ':'Fechada em ')+fmtDate(bill.close);
  return [bill.name,label,bill.memo].filter(Boolean).join(' · ');
}
function approveExpense(t){
  if(t.status!=='pending')return false;
  const bill=billInfo(t);
  if(bill){
    const date=prompt(`${bill.name} · ${fmtMoney(t.amount)}\nData do pagamento deste lançamento (AAAA-MM-DD)`,today());
    if(!date)return false;
    const d=new Date(date+'T12:00:00');
    if(!/^\d{4}-\d\d-\d\d$/.test(date)||isNaN(d)||localDate(d)!==date||date<bill.purchase||date>today()){
      toast('Use uma data válida entre a compra e hoje.','error');
      return false;
    }
    t.date=date;
  }
  t.status='confirmed';
  return true;
}

// Only structured, unpaid items of the same card and exact due date belong here.
function invoiceItems(rows,name,due){
  return rows.filter(t=>t.status==='pending'&&t.due_date===due&&billInfo(t)?.name===name)
    .sort((a,b)=>a.id-b.id);
}
async function openInvoice(id){
  const uid=DB.owner,rows=await DB.getAll('transactions');
  assertOwner(uid);
  const anchor=rows.find(t=>t.id===id),card=anchor&&billInfo(anchor);
  if(!card||anchor.status!=='pending')return toast('Fatura alterada. Atualize o painel.','warning');
  const due=anchor.due_date,items=invoiceItems(rows,card.name,due);
  const total=items.reduce((n,t)=>n+cents(t.amount),0);
  const min=items.map(t=>billInfo(t).purchase).sort().at(-1);
  const dialog=document.createElement('dialog');
  dialog.className='receipt-dialog invoice';
  dialog.setAttribute('aria-label','Pagamento integral');
  dialog.innerHTML=`<form>
    <header><h2>Pagamento integral</h2><button type="button" aria-label="Fechar">×</button></header>
    <p>${escapeText(card.name)} · Vencimento em ${fmtDate(due)}</p>
    <div class="invoice-items">${items.map(t=>`<div><span>${escapeText(t.description||t.category)}
      <small>${fmtDate(billInfo(t).purchase)}${t.purchase_type==='installment'?' · '+t.installment_num+'/'+t.total_installments:''}</small></span>
      <b>${fmtMoney(t.amount)}</b></div>`).join('')}</div>
    <output>Saldo pendente · ${money(total)}</output>
    <label>Data do pagamento<input class="form-control" type="date" required min="${min}" max="${today()}" value="${today()}"></label>
    <p>Registra a saída no GranaFlow. Nenhum pagamento é enviado ao banco. Itens já pagos ficam de fora.</p>
    <button class="btn btn-primary" type="submit">Registrar ${money(total)}</button>
    <p role="alert"></p></form>`;
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  dialog.querySelector('header button').onclick=()=>dialog.close();
  const submit=dialog.querySelector('[type=submit]');
  if(min>today()){
    submit.disabled=true;
    dialog.querySelector('[role=alert]').textContent='Há compras futuras. Aguarde até '+fmtDate(min)+'.';
  }
  dialog.querySelector('form').onsubmit=async e=>{
    e.preventDefault();
    const date=dialog.querySelector('input').value;
    if(submit.disabled||!date||date<min||date>today())return;
    submit.disabled=true;
    try{
      assertOwner(uid);
      await DB.write(items.map(t=>({table:'transactions',action:'update',data:{...t,status:'confirmed',date}})),
        live=>JSON.stringify(invoiceItems(live,card.name,due))===JSON.stringify(items),'invoice');
    }catch{
      dialog.querySelector('[role=alert]').textContent='Pagamento não salvo. Feche e atualize a fatura antes de tentar novamente.';
      return;
    }
    dialog.close();
    toast('Fatura registrada localmente · '+money(total));
    await updatePendingBadge();
    await renderDashboard();
  };
  dialog.showModal();
}
