'use strict';
const cents=value=>Math.round(Number(value)*100);
const money=c=>fmtMoney(c/100);
const canonical=s=>String(s??'').normalize('NFC').trim().toLocaleLowerCase('pt-BR');
// Resolve personal expenses at read time so a profile rename needs no data migration.
async function ownerName(){
  return (await DB.getSetting('user_name',''))?.trim()||'Usuário';
}
function beneficiaryName(t,owner){
  const name=t.beneficiary?.trim()||'';
  if(t.type==='expense'&&!name)return owner;
  return name&&canonical(name)===canonical(owner)?owner:name;
}
const monthWords='janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');

// The old app saved the destination and billing period in the description.
// Keep that format readable on older clients. Cash flow always uses the actual date.
function receiptDetails(t){
  if(t.type!=='income'||t.status!=='confirmed')return null;
  const prefix='Recebimento — ';
  if(!t.description?.startsWith(prefix))return null;
  let text=t.description.slice(prefix.length), ref=ym(t.date);
  const match=text.match(/ · Ref\. ([\p{L}]+) (\d{4})$/iu);
  if(match){
    const word=canonical(match[1]).replace('marco','março');
    const i=monthWords.findIndex(m=>word===m||word===m.slice(0,3));
    if(i<0)return null;
    ref=match[2]+'-'+String(i+1).padStart(2,'0');
    text=text.slice(0,match.index);
  }else if(text.includes(' · Ref.'))return null;
  const item=text.match(/ · Item #(\d+)$/);
  if(item)text=text.slice(0,item.index);
  const person=t.beneficiary||text.split(' (')[0];
  if(!person||!text.startsWith(person))return null;
  const tail=text.slice(person.length);
  if(tail && !(tail.startsWith(' (')&&tail.endsWith(')')))return null;
  return {ref,person,category:tail?tail.slice(2,-1):null,id:item?Number(item[1]):null};
}
function displayDescription(t){
  return receiptDetails(t)?.id!=null?t.description.replace(/ · Item #\d+(?= · Ref\.|$)/,''):t.description;
}
function receiptDescription(person,category,id,month){
  return `Recebimento — ${person}${category?' ('+category+')':''}${id!=null?' · Item #'+id:''} · Ref. ${moLabel(month)}`;
}
function creditMarker(t){
  const match=t.notes?.match(/^Crédito mensal confirmado \(centavos\) (\d+)\n?/);
  return match?{amount:Number(match[1]),prefix:match[0]}:null;
}
function buildLedger(txs,self){
  const expenses=new Map(), pools=new Map(), receipts=[], unused=[];
  const key=(period,person)=>JSON.stringify([period,canonical(person)]);
  const ordered=(a,b)=>a.date.localeCompare(b.date)||(a.created_at||0)-(b.created_at||0)||a.id-b.id;
  for(const t of txs){
    if(t.status!=='confirmed')continue;
    if(t.type==='expense'){
      const person=beneficiaryName(t,self);
      const row={tx:t,person,total:cents(t.amount),paid:0};
      expenses.set(t.id,row);
      const k=key(ym(t.date),person);
      if(!pools.has(k))pools.set(k,[]);
      pools.get(k).push(row);
    }else{
      const dest=receiptDetails(t);
      if(dest)receipts.push({...dest,tx:t,priority:dest.id!==null?0:dest.category?1:2});
    }
  }
  for(const pool of pools.values())pool.sort((a,b)=>ordered(a.tx,b.tx));
  receipts.sort((a,b)=>a.priority-b.priority||ordered(a.tx,b.tx));
  // A cent can be allocated only once. Explicit destinations take priority.
  for(const r of receipts){
    let left=cents(r.tx.amount);
    const pool=pools.get(key(r.ref,r.person))||[];
    for(const row of pool){
      if(!left)break;
      if(r.id!==null && r.id!==row.tx.id)continue;
      if(r.category && canonical(r.category)!==canonical(row.tx.category))continue;
      const part=Math.min(row.total-row.paid,left);
      row.paid+=part;
      left-=part;
    }
    if(left>0){
      const approved=creditMarker(r.tx)?.amount||0;
      unused.push({...r,left,credit:Math.min(left,approved)});
    }
  }
  function totals(list){
    let total=0,paid=0;
    for(const t of list){
      const row=expenses.get(t.id);
      if(row){total+=row.total;paid+=row.paid}
    }
    return {total,paid,open:total-paid};
  }
  function remaining(person,period,category,id){
    return (pools.get(key(period,person))||[]).reduce((sum,r)=>{
      if(id!=null&&r.tx.id!==id)return sum;
      if(category&&canonical(category)!==canonical(r.tx.category))return sum;
      return sum+r.total-r.paid;
    },0);
  }
  const credits=unused.filter(r=>r.credit>0);
  const review=unused.filter(r=>r.left>r.credit).map(r=>({...r,left:r.left-r.credit}));
  return {expenses,unused:review,credits,totals,remaining};
}

function calendarLabel(period,cycle){
  if(!period||!cycle?.close||!cycle.due)return '';
  const at=(day,offset)=>fmtDate(addMo(period+'-'+String(day).padStart(2,'0'),offset));
  return ` · Fecha em ${at(cycle.close,0)} · Vence em ${at(cycle.due,1)}`;
}
function roundingKey(r){
  return JSON.stringify([r.tx.id,r.tx.date,r.tx.description,r.tx.amount,r.left,r.person]);
}
async function prepareSummary(ledger){
  ledger.cycle=await DB.getSetting('cycle',{});
  const keys=new Set(await DB.getSetting('rounding',[]));
  ledger.rounded=ledger.unused.filter(r=>keys.has(roundingKey(r)));
  ledger.unused=ledger.unused.filter(r=>!keys.has(roundingKey(r)));
}
async function toggleRounding(id,expected,undo=false){
  const ledger=await currentLedger();
  const r=ledger.unused.find(x=>x.tx.id===id);
  if(!r||roundingKey(r)!==expected||r.left>100||r.left>=cents(r.tx.amount))return toast('Confira o recebimento atualizado.','warning');
  if(!confirm(`${undo?'Desfazer':'Confirmar'} arredondamento de ${money(r.left)} para ${r.person} em ${moLabel(r.ref)} (#${id})? Apenas neste dispositivo. O caixa não muda.`))return;
  const keys=new Set(await DB.getSetting('rounding',[]));
  if(undo)keys.delete(expected);else keys.add(expected);
  await DB.setSetting('rounding',[...keys]);
  await renderDashboard();
}
function renderResumo(txs,ledger,containerId,period){
  const host=document.getElementById(containerId);
  const selected=host.querySelector('[aria-pressed=true]')?.dataset.group||'person';
  const rows=txs.map(t=>ledger.expenses.get(t.id)).filter(Boolean);
  const extra=ledger.unused.filter(r=>r.ref===period);
  const credits=ledger.credits.filter(r=>r.ref===period&&rows.some(x=>canonical(x.person)===canonical(r.person)));
  if(!rows.length&&!extra.length){host.replaceChildren();return}
  const button=(person,category,open)=>{
    if(!open)return '<span class="settled">Quitado</span>';
    return `<button class="collect" onclick="openRecvModal(${jsArg(person)},${open/100},null,${jsArg(category)},${jsArg(period)})">Receber</button>`;
  };
  function amount(total,paid,credit=0){
    const open=total-paid;
    const status=open?(paid?'Parcial':'Em aberto'):credit?'Crédito':'Quitado';
    const tone=open?(paid?'partial':'open'):credit?'credit':'paid';
    return `<span class="remaining">${money(open||credit)}<small class="balance-state ${tone}">${status}</small>
      ${open&&paid?`<progress aria-label="Percentual recebido" value="${paid}" max="${total}"></progress>`:''}
      ${paid?`<small>${money(paid)} recebido</small>`:''}
      ${open&&credit?`<small>Crédito vinculado ${money(credit)}</small>`:''}</span>`;
  }
  const creditFor=name=>credits.reduce((sum,r)=>sum+(canonical(name)===canonical(r.person)?r.credit:0),0);
  function group(list,field){
    const map=new Map();
    for(const row of list){
      const label=field==='category'?row.tx.category:row.person;
      const id=canonical(label);
      if(!map.has(id))map.set(id,{label,rows:[],total:0,paid:0});
      const g=map.get(id); g.rows.push(row);g.total+=row.total;g.paid+=row.paid;
    }
    return [...map.values()].sort((a,b)=>b.total-b.paid-(a.total-a.paid)||b.total-a.total);
  }
  const overall=ledger.totals(txs);
  host.innerHTML=`<section class="card collections">
    <div class="collection-head"><div><h3>Acerto de despesas</h3><p>${moLabel(period)} · ${money(overall.paid)} recebidos de ${money(overall.total)}${calendarLabel(period,ledger.cycle)}</p></div>
    <div><strong>${money(overall.open)}</strong><small>Em aberto</small></div></div>
    <div class="group-tabs"><button data-group="category">Por categoria</button><button data-group="person">Por beneficiário</button></div>
    <div class="account-list"></div>
    ${extra.map(r=>`<p class="unallocated">${escapeText(r.person)} · ${escapeText(r.category||'Recebimento geral')} · ${money(r.left)} sem abatimento neste mês. Confira a referência no extrato de ${fmtDate(r.tx.date)}.</p>`).join('')}
    </section>`;
  function display(field){
    const byPerson=field==='person';
    host.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.group===field)));
    host.querySelector('.account-list').innerHTML=group(rows,field).map(g=>`
      <details class="account-group">
        <summary><span>${escapeText(g.label)}<small>${money(g.total)} em despesas</small></span>${amount(g.total,g.paid,byPerson?creditFor(g.label):0)}</summary>
        <div class="group-lines">
        ${group(g.rows,byPerson?'category':'person').map(sub=>`
          <div><span>${escapeText(sub.label)}<small>${money(sub.total)} em despesas</small></span>
          ${amount(sub.total,sub.paid)}${button(byPerson?g.label:sub.label,byPerson?sub.label:g.label,sub.total-sub.paid)}</div>`).join('')}
        ${byPerson&&g.total>g.paid?`<div><span>Recebimento geral</span>${button(g.label,'',g.total-g.paid)}</div>`:''}
        </div>
      </details>`).join('');
  }
  host.querySelectorAll('[data-group]').forEach(b=>b.onclick=()=>display(b.dataset.group));
  display(selected);
}
async function currentLedger(){
  return buildLedger(await DB.getAll('transactions'),await ownerName());
}
async function openRecvModalById(id){
  const r=(await currentLedger()).expenses.get(id);
  if(!r||r.paid>=r.total){toast('Não há valor em aberto neste lançamento.','info');return}
  return openRecvModal(r.person,(r.total-r.paid)/100,id,r.tx.category,ym(r.tx.date));
}
async function openRecvModal(person,defaultAmt,id,category,period,pinned=false){
  const owner=DB.owner;
  const cycle=await DB.getSetting('cycle',{});
  const allowCredit=await DB.getSetting('monthCredit',false);
  const previous=ym(addMo(today(),-1));
  if(!pinned&&id==null&&period===ym(today())){
    const prior=(await currentLedger()).remaining(person,previous,category,id);
    if(prior>0){period=previous;defaultAmt=prior/100}
  }
  if(DB.owner!==owner)return;
  document.getElementById('recv-modal')?.remove();
  const modal=document.createElement('dialog');
  modal.id='recv-modal';
  modal.className='receipt-dialog';
  modal.innerHTML=`<form>
    <header><h2>Registrar recebimento</h2><button type="button" aria-label="Fechar">×</button></header>
    <p>${escapeText(person)} · ${escapeText(category||'Todas as categorias')}</p>
    <label>Valor recebido (R$)<input required type="number" step=".01" min=".01" id="recv-amount" class="form-control" value="${defaultAmt.toFixed(2)}"></label>
    <label>Data de entrada no caixa<input required type="date" class="form-control" id="recv-date" value="${today()}"></label>
    <label>Mês da despesa<input required type="month" class="form-control" id="recv-ref" value="${period}" ${id!=null||pinned?'readonly':''}></label>
    <label id="recv-destination" hidden>Destino do recebimento<select id="recv-item" class="form-control"></select></label>
    <p id="recv-rule">${id!=null?'O valor será aplicado apenas a este lançamento.':category?'Abate primeiro a despesa mais antiga desta categoria.':'Distribui entre as despesas em aberto do mês, das mais antigas às mais recentes.'}</p>
    <small>Use a data real da entrada. Se registrou no último dia para fechar o mês, confira o mês da despesa antes de confirmar.</small>
    <p id="recv-cycle"></p>
    <output aria-live="polite"></output>
    <footer><button type="button" class="btn btn-secondary">Cancelar</button><button type="submit" class="btn btn-primary" id="btn-confirm-recv">Confirmar recebimento</button></footer>
    </form>`;
  document.body.appendChild(modal);
  modal.onclose=()=>modal.remove();
  modal.querySelectorAll('[type=button]').forEach(b=>b.onclick=()=>modal.close());
  const ref=modal.querySelector('#recv-ref'), amount=modal.querySelector('#recv-amount');
  const date=modal.querySelector('#recv-date'), submit=modal.querySelector('[type=submit]');
  const output=modal.querySelector('output');
  let available=cents(defaultAmt);
  const item=modal.querySelector('#recv-item');
  const rule=modal.querySelector('#recv-rule'),generalRule=rule.textContent;
  function target(){return item.value?Number(item.value):id}
  function destinations(ledger){
    if(id!=null||!category)return;
    const rows=[...ledger.expenses.values()].filter(r=>canonical(r.person)===canonical(person)&&
      canonical(r.tx.category)===canonical(category)&&ym(r.tx.date)===ref.value&&r.total>r.paid);
    item.replaceChildren(new Option('Distribuir na categoria',''));
    for(const {tx,total,paid} of rows){
      const group=tx.group_id?'Grupo '+tx.group_id+' · ':'';
      item.add(new Option(group+(tx.description||tx.category)+' · #'+tx.id+' · '+money(total-paid),tx.id));
    }
    modal.querySelector('#recv-destination').hidden=rows.length<2;
    rule.textContent=generalRule;
  }
  if(!pinned&&id==null&&category)destinations(await currentLedger());
  item.onchange=async()=>{
    available=(await currentLedger()).remaining(person,ref.value,category,target());
    amount.value=(available/100).toFixed(2);
    rule.textContent=item.value?'Somente a parcela escolhida recebe o abatimento.':generalRule;
    preview();
  };
  const review=document.createElement('ul');
  if(pinned)output.before(review);
  const reviewed=pinned?await DB.getAll('transactions'):[];
  const base=buildLedger(reviewed,person);
  function preview(){
    const value=cents(amount.value);
    if(pinned){
      review.replaceChildren();
      const payment={id:-1,type:'income',status:'confirmed',amount:value/100,date:date.value||today(),
        category:'Recebimento',beneficiary:person,description:receiptDescription(person,category,null,period),created_at:Date.now()};
      const next=buildLedger([...reviewed,payment],person);
      for(const [key,row] of next.expenses){
        const diff=row.paid-base.expenses.get(key).paid;
        if(!diff)continue;
        const line=document.createElement('li');
        line.textContent=(displayDescription(row.tx)||row.tx.category)+' · '+money(diff);
        review.append(line);
      }
    }
    output.textContent=`Em aberto ${money(available)}  ·  Restará ${money(Math.max(0,available-value))}`;
    modal.querySelector('#recv-cycle').textContent=ref.value&&date.value?
      `Entrada em ${moLabel(ym(date.value))} · Abatimento em ${moLabel(ref.value)}${calendarLabel(ref.value,cycle)}`:'';
    if(allowCredit&&value>available)output.textContent+=` · Crédito no mês ${money(value-available)}`;
    if(!allowCredit)amount.max=(available/100).toFixed(2);
    submit.disabled=available<=0;
  }
  let manualReference=pinned;
  date.onchange=async()=>{
    if(target()==null&&date.value&&!manualReference){
      const priorMonth=ym(addMo(date.value,-1));
      const ledger=await currentLedger();
      const prior=ledger.remaining(person,priorMonth,category,id);
      const endOfMonth=addMo(ym(date.value)+'-31',0)===date.value;
      const same=endOfMonth&&ledger.remaining(person,ym(date.value),category,id);
      if(same&&confirm(`Esta data representa o fechamento de ${moLabel(ym(date.value))}? Confirme para abater nesse mês ou cancele para usar o mês anterior.`)){
        ref.value=ym(date.value);
        available=same;
      }else{
        ref.value=priorMonth;
        available=prior;
      }
      destinations(ledger);
    }
    preview();
  };
  amount.oninput=preview;
  ref.onchange=async()=>{
    manualReference=true;
    const ledger=await currentLedger();
    destinations(ledger);
    available=ledger.remaining(person,ref.value,category,id);
    amount.value=(available/100).toFixed(2);
    preview();
  };
  modal.querySelector('form').onsubmit=async event=>{
    event.preventDefault();
    if(submit.disabled)return;
    submit.disabled=true;
    const value=cents(amount.value),month=ref.value,received=date.value,destination=target();
    const save=async()=>{
      const open=(await currentLedger()).remaining(person,month,category,destination);
      if(DB.owner!==owner||currentUser?.id!==owner)throw Error('Sessão alterada');
      if(open!==available||open<=0||!(value>0&&(value<=open||allowCredit))){
        available=open;preview();output.textContent='Valor em aberto atualizado para '+money(open)+'. Confira o valor.';return;
      }
      if(pinned&&month!==period)throw Error('Mês alterado');
      const description=receiptDescription(person,category,destination,month);
      const duplicate=(await DB.getAll('transactions')).some(t=>{
        const r=receiptDetails(t);
        return r&&canonical(r.person)===canonical(person)&&r.ref===month&&
          t.date===received&&cents(t.amount)===value;
      });
      if(duplicate&&!confirm('Já existe um recebimento dessa pessoa com o mesmo valor, data e mês de referência. Confirmar outro pagamento?'))return;
      const excess=value-open;
      if(excess>0&&!confirm(`Registrar ${money(excess)} como crédito somente em ${moLabel(month)}?`))return;
      if(DB.owner!==owner||currentUser?.id!==owner)throw Error('Sessão alterada');
      const payment={date:received,category:'Recebimento',type:'income',purchase_type:'cash',
        amount:value/100,description,beneficiary:person,notes:excess>0?'Crédito mensal confirmado (centavos) '+excess:'',status:'confirmed',
        installment_num:1,total_installments:1,group_id:null,created_at:Date.now()};
      if(pinned){
        await DB.write([{table:'transactions',action:'insert',data:payment}],
          live=>JSON.stringify(live)===JSON.stringify(reviewed));
      }else await DB.add('transactions',payment);
      modal.close();
      toast('Recebimento registrado.','success');
      const view=document.querySelector('.view.active')?.id;
      await (view==='view-financeiro'?renderFinanceiro:view==='view-extrato'?renderExtrato:renderDashboard)();
    };
    try{if(navigator.locks)await navigator.locks.request('gf-receipt-'+DB.owner,save);else await save()}
    catch(e){console.error(e);output.textContent='Confira o extrato antes de tentar novamente.'}
    finally{submit.disabled=available<=0}
  };
  preview();modal.showModal();amount.focus();amount.select();
}
