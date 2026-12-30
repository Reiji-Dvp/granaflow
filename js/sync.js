'use strict';
let syncConflict=false,queuePending=false;
function txView(t){
  return {id:t.id,date:t.date,due_date:t.due_date||null,amount:Number(t.amount),category:t.category,
    type:t.type,purchase_type:t.purchase_type,group_id:t.group_id??null,
    installment_num:t.installment_num||1,total_installments:t.total_installments??1,
    description:t.description||'',beneficiary:t.beneficiary||'',notes:t.notes||'',status:t.status};
}
let pushTimer, busy=Promise.resolve(), pendingWarning=false;
function schedulePush(){
  clearTimeout(pushTimer);
  updateSyncDot(true);
  if(isOnline) pushTimer=setTimeout(()=>syncPendingQueue().catch(syncWarning),180);
}
function syncWarning(e){
  console.warn('Sincronização pendente',e?.code||e?.message);
  updateSyncDot(true);
  if(syncConflict)toast('Conflito entre dispositivos. Revise o painel.','warning');
  else if(!pendingWarning) toast('Sincronização pendente. Os dados locais foram preservados.','warning');
  pendingWarning=true;
}
function assertOwner(uid){
  if(!uid || uid!==DB.owner || currentUser?.id!==uid) throw Error('Sessão alterada');
}
function exclusive(work){
  const uid=currentUser?.id;
  const run=async()=>{
    assertOwner(uid);
    const {data,error}=await supa.auth.getSession();
    if(error||data?.session?.user?.id!==uid) throw Error('Entre novamente na conta');
    return work(uid);
  };
  const result=busy.then(()=>navigator.locks?navigator.locks.request('gf-sync-'+uid,run):run());
  busy=result.catch(()=>{});
  return result;
}
function remoteRow(table,row,uid){
  const {created_at,fontColor,supa_id,...data}=row;
  if(table==='categories') data.font_color=fontColor||null;
  if(table==='transactions'){
    for(const key of ['description','notes','beneficiary','due_date','group_id']) data[key] ||= null;
    data.installment_num ??= 1;
    data.total_installments ??= 1;
  }
  return {...data,user_id:uid};
}
async function transmit(batch,uid){
  const {table,action}=batch[0];
  if(batch.some(op=>op.uid!==uid)) throw Error('Titular divergente');
  if(action==='commit'){
    const {request_id,kind,items}=batch[0];
    const {data,error}=await supa.rpc('gf_commit',{request_id,kind,items});
    if(error?.message?.includes('GF_CONFLICT')){
      syncConflict=true;
      await DB.setSetting('conflictId',request_id);
      updateSyncDot(true);
      await renderPaymentHistory();
      throw Error('Conflito entre dispositivos. Revise o painel.');
    }
    if(error||data!==request_id)throw error||Error('Confirmação incompleta');
    return;
  }
  if(table==='transactions'&&action!=='insert')throw Error('Envio legado sem versão. Revise antes de atualizar.');
  const rows=batch.map(op=>remoteRow(table,op.row,uid));
  const first=rows[0];
  const api=supa.from(table);
  let result;
  if(action==='profile'){
    result=await api.upsert({...batch[0].row,id:uid}).select('id');
  }else if(action==='insert'){
    result=await api.insert(rows).select('id');
    // A lost acknowledgement can leave an already committed insert in the outbox.
    if(result.error?.code==='23505'){
      const existing=await supa.from(table).select('*').eq('user_id',uid).in('id',rows.map(r=>r.id));
      if(!existing.error && rows.every(row=>existing.data.some(old=>Object.keys(row).every(k=>old[k]===row[k])))) return;
    }
  }else if(action==='delete'){
    result=await api.delete().eq('user_id',uid).eq('id',first.id);
  }else if(table==='settings'){
    result=await api.upsert(first,{onConflict:'user_id,key'}).select('id');
  }else{
    const {id,user_id,group_id,...patch}=first;
    result=await api.update(patch).eq('user_id',uid).eq('id',id).select('id');
  }
  if(result.error) throw result.error;
  if(action!=='delete' && result.data?.length!==rows.length) throw Error('Gravação sem confirmação');
}
async function drain(uid){
  const ops=await DB.getAll('pending');
  const blocked=await DB.getSetting('conflictId');
  if(blocked&&ops.some(op=>op.request_id===blocked)){
    await renderPaymentHistory();
    throw Error('Revise o conflito antes de sincronizar.');
  }
  for(let i=0;i<ops.length;){
    assertOwner(uid);
    const op=ops[i++], batch=[op];
    while(op.action==='insert' && batch.length<120 && ops[i]?.table===op.table && ops[i].action==='insert') batch.push(ops[i++]);
    await transmit(batch,uid);
    assertOwner(uid);
    await DB.run('pending','readwrite',s=>{for(const item of batch)s('pending').delete(item.seq)});
  }
  if(syncConflict||blocked){
    syncConflict=false;
    await DB.setSetting('conflictId',null);
  }
  if(ops.some(op=>op.action==='commit'))await renderPaymentHistory();
  pendingWarning=false;
  updateSyncDot(!!(await DB.getAll('pending')).length);
}
async function syncPendingQueue(){
  if(currentUser && isOnline && (await DB.getAll('pending')).length) await exclusive(drain);
}
async function fetchRows(table,uid){
  const rows=[];
  let total;
  do {
    assertOwner(uid);
    const {data,error,count}=await supa.from(table).select('*',{count:'exact'})
      .eq('user_id',uid).order('id').range(rows.length,rows.length+499);
    if(error) throw error;
    total ??= count;
    if(!Number.isInteger(total)||count!==total||!data||(!data.length&&rows.length<total)||
      data.some(r=>r.user_id!==uid||!Number.isSafeInteger(r.id))) throw Error('Leitura incompleta');
    rows.push(...data);
  }while(rows.length<total);
  if(rows.length!==total || new Set(rows.map(r=>r.id)).size!==total) throw Error('Histórico alterado durante a leitura');
  return rows;
}
function localRow(table,row){
  if(table==='transactions')return supaRowToLocal(row);
  if(table==='categories'){
    const {font_color,...cat}=row;
    return {...cat,fontColor:font_color};
  }
  return row;
}
async function pull(uid,since){
  const {data,error}=await supa.rpc('gf_pull',{since_rev:since});
  if(error)throw error;
  assertOwner(uid);
  if(data?.uid!==uid || !Number.isSafeInteger(data.head) || data.head<0 ||
     typeof data.full!=='boolean' || !Array.isArray(data.changes))
    throw Error('Resposta de sincronização inválida');
  if(data.full)return data;
  let previous=since;
  if(previous===null)throw Error('Histórico inicial ausente');
  for(const change of data.changes){
    const {entity,row_id,rev,item}=change;
    if(![...tables,'settings'].includes(entity) || !Number.isSafeInteger(row_id) ||
       !Number.isSafeInteger(rev) || rev<=previous ||
       (item!==null && (item?.user_id!==uid || item?.id!==row_id)))
      throw Error('Alteração inválida');
    if(item!==null)change.item=localRow(entity,item);
    previous=rev;
  }
  if(previous!==data.head)throw Error('Revisões incompletas');
  return data;
}
async function syncFromSupabase(){
  if(!currentUser||!isOnline)throw Error('Sem conexão');
  return exclusive(async uid=>{
    await drain(uid);
    const prior=await DB.getSetting('gfRevision1');
    const ready=await DB.getSetting('snapshotReady');
    const since=ready&&Number.isSafeInteger(prior)?prior:null;
    const {head,full,changes}=await pull(uid,since);
    let snapshot,settings;
    if(full){
      const names=[...tables,'settings'];
      const lists=await Promise.all(names.map(k=>fetchRows(k,uid)));
      snapshot=Object.fromEntries(names.map((k,i)=>[k,lists[i].map(r=>localRow(k,r))]));
      settings=snapshot.settings;
      // Offset pagination is only consistent if the owner revision stayed unchanged.
      const check=await pull(uid,head);
      if(check.head!==head||check.full)throw Error('Histórico mudou. Sincronize novamente.');
    }else if(changes.some(c=>c.entity==='settings')){
      settings=await fetchRows('settings',uid);
    }
    assertOwner(uid);
    if(full||changes.length){
      await DB.applySync({snapshot,changes:full?[]:changes,settings,rev:head,expected:prior});
    }
    for(const {key,value} of settings||[]){
      if(key==='theme' && ['light','dark'].includes(value)) setThemePref(value,null,false);
      if(key==='brand_color' && /^#[0-9a-f]{6}$/i.test(value)){
        localStorage.setItem('gf_brand_color',value);
        applyBrandColor(value,false);
      }
    }
    updateSyncDot(!!(await DB.getAll('pending')).length);
  });
}
function preference(key,value){
  if(currentUser) DB.write([{table:'settings',action:'update',data:{key,value}}]).catch(syncWarning);
}


async function renderPaymentHistory(){
  const host=document.getElementById('payment-history');
  if(!host||!DB.owner)return;
  const [ops,history,conflict]=await Promise.all([DB.getAll('pending'),DB.getSetting('paymentHistory',[]),DB.getSetting('conflictId')]);
  const blocked=ops.find(op=>conflict&&op.request_id===conflict);
  syncConflict=!!blocked;
  updateSyncDot(!!ops.length);
  const legacy=ops.some(op=>op.table==='transactions'&&!['insert','commit'].includes(op.action));
  host.innerHTML=(legacy?'<p>Envio antigo sem versão. Preserve um backup e revise a fila antes de sincronizar.</p>':'')+
    (blocked?`<p role="alert">Conflito entre dispositivos. O servidor preservou a outra versão.</p>
      <button class="btn btn-secondary btn-sm" id="review-conflict">Revisar conflito</button>`:'')+
    (history.length?`<details><summary>Pagamentos neste dispositivo (${history.length})</summary>
      ${history.map(h=>`<p>${escapeText(h.name)} · ${money(h.total)}<br>
        Venc. ${fmtDate(h.due)} · Registro ${fmtDate(h.paid)}<br>
        <strong>${h.discarded?'Cancelado localmente':h.request_id===conflict?'Conflito':ops.some(o=>o.request_id===h.request_id)?'Aguardando sincronização':'Sincronizado'}</strong></p>`).join('')}</details>`:'');
  if(blocked)host.querySelector('#review-conflict').onclick=()=>reviewConflict(blocked).catch(e=>toast(e.message,'warning'));
}

// Only discard the reviewed request, never overwrite later local edits or push a stale row.
async function reviewConflict(op){
  if(!isOnline)throw Error('Conecte-se para conferir a outra versão.');
  await exclusive(async uid=>{
    assertOwner(op.uid);
    const ids=new Set(op.items.map(i=>i.before.id));
    const remote=(await fetchRows('transactions',uid)).filter(t=>ids.has(t.id)).map(supaRowToLocal);
    const label=t=>t?`${fmtDate(t.date)} · ${fmtMoney(t.amount)} · ${t.status==='pending'?'pendente':'confirmado'} · ${t.description||t.category}`:'excluído';
    const details=op.items.map(i=>`#${i.before.id} · local ${label(i.after)} / servidor ${label(remote.find(t=>t.id===i.before.id))}`);
    if(!confirm(details.join('\n')+'\nDescartar esta operação local inteira e recuperar os itens do servidor? Nenhum valor será enviado por esta ação.'))return;
    assertOwner(uid);
    await DB.run(['transactions','pending','settings'],'readwrite',(s,tx)=>{
      const queue=s('pending').getAll(),history=s('settings').get('paymentHistory');
      history.onsuccess=()=>{
        if(!queue.result.some(o=>o.seq===op.seq&&o.request_id===op.request_id)||
           queue.result.some(o=>o.seq!==op.seq&&o.table==='transactions'&&
             (ids.has(o.row?.id)||o.items?.some(i=>ids.has(i.before.id))))){tx.abort();return}
        for(const id of ids)s('transactions').delete(id);
        for(const t of remote)s('transactions').put(t);
        s('pending').delete(op.seq);
        s('settings').delete('conflictId');
        s('settings').put({key:'paymentHistory',value:(history.result?.value||[]).map(h=>h.request_id===op.request_id?{...h,discarded:true}:h)});
      };
    });
  });
  await renderDashboard();
  await forceSync();
}
