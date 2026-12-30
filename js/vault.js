'use strict';
const vaultFields={
  transactions:'id date due_date category type purchase_type amount description beneficiary notes status installment_num total_installments group_id created_at',
  installment_groups:'id type description category beneficiary total_amount total_installments purchase_date',
  categories:'id name emoji color fontColor type due_day',
  beneficiaries:'id name active'
};
const vaultLabels={transactions:'lançamentos',installment_groups:'grupos',categories:'categorias',beneficiaries:'beneficiários'};
function vaultCheck(ok,message='Arquivo inválido ou incompatível.'){
  if(!ok)throw Error(message);
}
function cleanRecord(table,row){
  return Object.fromEntries(vaultFields[table].split(' ').filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]]));
}
async function snapshotVault(){
  const owner=DB.owner;
  assertOwner(owner);
  const data={version:1,owner,created:new Date().toISOString()};
  await DB.run([...tables,'settings','pending'],'readonly',store=>{
    for(const table of tables){
      const req=store(table).getAll();
      req.onsuccess=()=>data[table]=req.result.map(row=>cleanRecord(table,row));
    }
    for(const key of ['cards','snapshotReady','gfRevision1']){
      const req=store('settings').get(key);
      req.onsuccess=()=>data[key]=req.result?.value;
    }
    const count=store('pending').count();
    count.onsuccess=()=>data.pending=count.result;
  });
  assertOwner(owner);
  vaultCheck(data.snapshotReady,'Aguarde a primeira sincronização.');
  return data;
}
async function vaultKey(password,salt){
  vaultCheck(password.length>=12,'Use pelo menos 12 caracteres.');
  const material=await crypto.subtle.importKey('raw',new TextEncoder().encode(password),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:600000,salt},material,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function sealVault(data,password){
  const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
  const key=await vaultKey(password,salt);
  const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv},key,new TextEncoder().encode(JSON.stringify(data)));
  return new Blob(['GF01',salt,iv,encrypted],{type:'application/octet-stream'});
}
async function openVault(file,password){
  vaultCheck(file&&file.size>48&&file.size<=64*1024*1024);
  const bytes=new Uint8Array(await file.arrayBuffer());
  vaultCheck(new TextDecoder().decode(bytes.slice(0,4))==='GF01');
  const key=await vaultKey(password,bytes.slice(4,20));
  let data;
  try{
    const plain=await crypto.subtle.decrypt({name:'AES-GCM',iv:bytes.slice(20,32)},key,bytes.slice(32));
    data=JSON.parse(new TextDecoder().decode(plain));
  }catch{throw Error('Senha incorreta ou arquivo danificado.')}
  vaultCheck(data.version===1&&data.owner===DB.owner,'Esta cópia não pertence à conta ativa.');
  return data;
}
function planRestore(source,current){
  vaultCheck(source.owner===current.owner&&source.version===1);
  const changes=[],cards=[],skipped=[],conflicts=[];
  function compare(label,fields,saved,live){
    const different=fields.filter(k=>(saved[k]??'')!==(live[k]??''));
    if(different.length)conflicts.push({label,different,saved,live});
  }
  vaultCheck(typeof source.created==='string'&&new Date(source.created).toISOString()===source.created);
  const validId=n=>Number.isSafeInteger(n)&&n>0;
  const validDate=d=>typeof d==='string'&&/^\d{4}-\d\d-\d\d$/.test(d)&&addMo(d,0)===d;
  const groups=new Set(current.installment_groups.map(x=>x.id));
  for(const table of tables){
    vaultCheck(Array.isArray(source[table]));
    const known=new Map(current[table].map(x=>[x.id,x])),seen=new Set();
    for(const raw of source[table]){
      vaultCheck(raw&&validId(raw.id)&&!seen.has(raw.id)&&(!raw.user_id||raw.user_id===current.owner));
      seen.add(raw.id);
      if(known.has(raw.id)){
        compare(vaultLabels[table]+' #'+raw.id,vaultFields[table].split(' ').filter(k=>k!=='created_at'),raw,known.get(raw.id));
        skipped.push(raw.id);
        continue;
      }
      const row=cleanRecord(table,raw);
      vaultCheck(Object.values(row).every(v=>v==null||['string','number','boolean'].includes(typeof v)));
      if(table==='transactions'){
        vaultCheck(validDate(row.date)&&(!row.due_date||validDate(row.due_date))&&
          ['income','expense'].includes(row.type)&&['confirmed','pending'].includes(row.status)&&
          ['cash','fixed','installment'].includes(row.purchase_type)&&typeof row.category==='string'&&
          Number.isFinite(row.amount)&&row.amount>0&&(!row.group_id||groups.has(row.group_id))&&
          [row.total_installments,row.installment_num].every(n=>n==null||Number.isSafeInteger(n)));
      }else if(table==='installment_groups'){
        vaultCheck(validDate(row.purchase_date)&&['fixed','installment'].includes(row.type)&&
          Number.isFinite(row.total_amount)&&Number.isSafeInteger(row.total_installments));
        groups.add(row.id);
      }else{
        vaultCheck(typeof row.name==='string'&&row.name.trim());
        if(table==='categories'){
          vaultCheck([row.color,row.fontColor].every(c=>!c||/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(c)));
          vaultCheck(row.due_day==null||(Number.isInteger(row.due_day)&&row.due_day>=1&&row.due_day<=31));
          vaultCheck(['income','expense','card'].includes(row.type));
        }
        if(current[table].some(x=>canonical(x.name)===canonical(row.name)&&x.type===row.type)){
          conflicts.push({label:row.name,different:['id'],saved:row,live:current[table].find(x=>canonical(x.name)===canonical(row.name)&&x.type===row.type)});
          skipped.push(row.id);continue;
        }
      }
      changes.push({table,action:'insert',data:row});
    }
  }
  vaultCheck(!source.cards||Array.isArray(source.cards));
  for(const c of source.cards||[]){
    vaultCheck(validCard(c));
    const match=(current.cards||[]).find(x=>canonical(x.name)===canonical(c.name));
    if(match){compare(c.name,['day','gap'],c,match);skipped.push(c.name)}
    else cards.push({name:c.name,day:c.day,gap:c.gap});
  }
  return {changes,cards,skipped,conflicts};
}
function showComparison(plan,source=null){
  const {changes,cards,skipped,conflicts}=plan;
  const host=document.getElementById('vault-review');
  const labels={id:'Identificador',amount:'Valor',date:'Data',due_date:'Vencimento',category:'Categoria',description:'Descrição',beneficiary:'Beneficiário',notes:'Observações',status:'Situação',day:'Dia',gap:'Intervalo',name:'Nome',active:'Ativo',total_amount:'Total',type:'Tipo',purchase_date:'Compra',installment_num:'Parcela',total_installments:'Parcelas'};
  const value=(row,k)=>k==='notes'?'conteúdo distinto':String(row[k]??'—');
  host.textContent=`${changes.length+cards.length} ausentes · ${skipped.length} existentes · ${conflicts.length} divergências\n`+
    conflicts.map(({label,different,saved,live})=>label+'\n'+different.map(k=>
      `${labels[k]||k} · cópia ${value(saved,k)} / atual ${value(live,k)}`).join('\n')).join('\n');
  if(!source)return;
  for(const conflict of conflicts){
    const {saved,live,different}=conflict;
    if(!source.transactions.includes(saved))continue;
    const button=document.createElement('button');
    button.className='btn btn-secondary btn-sm';
    button.textContent='Revisar lançamento #'+saved.id;
    button.onclick=async()=>{
      button.disabled=true;
      const status=document.getElementById('vault-result');
      try{
        const details=different.map(k=>`${labels[k]||k} · ${live[k]??'—'} → ${saved[k]??'—'}`).join('\n');
        if(!confirm(`Restaurar somente #${saved.id} da cópia de ${source.created}?\n${details}\nO lançamento atual será substituído e sincronizado. Os outros serão preservados.`))return;
        await recoverTransaction(source,conflict);
        host.replaceChildren();
        status.textContent='Lançamento recuperado. Confira a sincronização.';
      }catch(e){status.textContent=e.message||'Confira novamente a cópia.'}
      finally{button.disabled=false}
    };
    host.append(button);
  }
}
async function recoverTransaction(source,{saved,live}){
  vaultCheck(isOnline&&source.transactions.includes(saved)&&saved.id===live.id);
  return exclusive(async uid=>{
    assertOwner(source.owner);
    const current=await snapshotVault();
    vaultCheck(!current.pending,'Sincronize os envios antes de recuperar.');
    const same=row=>row&&JSON.stringify(cleanRecord('transactions',row))===JSON.stringify(live);
    vaultCheck(same(current.transactions.find(t=>t.id===saved.id)),'O lançamento mudou. Confira a cópia novamente.');
    vaultCheck(['type','purchase_type','group_id','installment_num','total_installments'].every(k=>saved[k]===live[k]),
      'O tipo ou a série mudou. Revise o grupo antes de recuperar.');
    // Reuse insert validation without allowing missing records or group changes.
    const one={...source,transactions:[saved],categories:[],installment_groups:[],beneficiaries:[],cards:[]};
    const plan=planRestore(one,{...current,transactions:[]});
    const row=plan.changes[0].data;
    // The sync contract cannot change creation time or group identity.
    row.created_at=live.created_at;
    vaultCheck(['notes','description','beneficiary'].every(k=>row[k]==null||typeof row[k]==='string'));
    const diff=await pull(uid,current.gfRevision1);
    vaultCheck(!diff.full&&!diff.changes.length,'Sincronize e confira novamente.');
    assertOwner(uid);
    await DB.write([{table:'transactions',action:'update',data:row}],
      rows=>same(rows.find(t=>t.id===row.id)));
  });
}
async function restoreVault(source){
  vaultCheck(isOnline,'Conecte-se para verificar o estado da conta.');
  return exclusive(async uid=>{
    const current=await snapshotVault();
    vaultCheck(!current.pending,'Sincronize os envios antes de restaurar.');
    const plan=planRestore(source,current);
    showComparison(plan);
    const {changes,cards,skipped,conflicts}=plan;
    const summary=tables.map(t=>changes.filter(c=>c.table===t).length+' '+vaultLabels[t]).join(', ');
    if(!changes.length&&!cards.length)return 'Nenhum registro ausente. Nada foi alterado.';
    const diff=await pull(uid,current.gfRevision1);
    vaultCheck(!diff.full&&!diff.changes.length,'Sincronize a conta antes de restaurar.');
    if(!confirm(`Cópia de ${source.created}\nAdicionar ${summary}, ${cards.length} cartões locais. Preservar ${skipped.length} existentes, incluindo ${conflicts.length} divergências. Itens excluídos poderão reaparecer. As adições financeiras serão sincronizadas com o servidor. Continuar?`))return 'Restauração cancelada.';
    assertOwner(uid);
    await DB.run([...tables,'settings','pending'],'readwrite',(s,tx)=>{
      const pending=s('pending').count(),rev=s('settings').get('gfRevision1'),saved=s('settings').get('cards');
      saved.onsuccess=()=>{
        if(pending.result||rev.result?.value!==current.gfRevision1||
          JSON.stringify(saved.result?.value)!==JSON.stringify(current.cards)){tx.abort();return}
        for(const {table,action,data:row} of changes){
          s(table).add(row);
          s('pending').add({uid,table,action,row});
        }
        if(cards.length)s('settings').put({key:'cards',value:[...(current.cards||[]),...cards]});
      };
    });
    updateSyncDot(true);
    schedulePush();
    return 'Restauração local concluída. Confira a sincronização antes de fechar.';
  });
}
async function vaultAction(restore){
  const input=document.getElementById('vault-password'),status=document.getElementById('vault-result');
  const password=input.value,uid=DB.owner;
  input.value='';
  document.getElementById('vault-review').textContent='';
  status.textContent='Verificando…';
  try{
    if(restore){
      const file=document.getElementById('vault-file').files[0];
      const data=await openVault(file,password);
      assertOwner(uid);
      if(restore==='compare'){
        showComparison(planRestore(data,await snapshotVault()),data);
        status.textContent='Conferência local concluída. Nenhum registro alterado.';
        return;
      }
      status.textContent=await restoreVault(data);
      await renderConfig();
    }else{
      const data=await snapshotVault(),blob=await sealVault(data,password);
      await openVault(blob,password);
      assertOwner(uid);
      const a=document.createElement('a');
      a.href=URL.createObjectURL(blob);
      a.download='GranaFlow-'+data.created.replace(/[:.]/g,'-')+'.gfbackup';
      a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
      await backupStatus('Download solicitado · confira o arquivo em Downloads');
      status.textContent=`Cópia verificada e download solicitado. ${data.transactions.length} lançamentos, ${data.pending} operações pendentes. Guarde a senha separadamente.`;
    }
  }catch(e){status.textContent=e.message||'Operação interrompida.'}
}
async function backupStatus(text){
  if(text)await DB.setSetting('vaultStatus',new Date().toLocaleString('pt-BR')+' · '+text);
  document.getElementById('last-vault').textContent=await DB.getSetting('vaultStatus','Sem histórico de backup neste dispositivo.');
}
async function privacySummary(){
  await backupStatus();
  const rows=await DB.getAll('transactions');
  const months=rows.map(t=>ym(t.date)).sort();
  const cutoff=ym(addMo(today(),-18));
  document.getElementById('privacy-summary').textContent=rows.length?
    `${rows.length} lançamentos de ${moLabel(months[0])} a ${moLabel(months.at(-1))}. ${months.filter(m=>m<cutoff).length} anteriores a ${moLabel(cutoff)}. `:'Sem lançamentos.';
}


// Permission and passphrase are session-only. No unattended cloud credentials.
let folderSession=null;
function stopFolder(){
  if(folderSession)clearInterval(folderSession.timer);
  folderSession=null;
  document.getElementById('folder-state').textContent='Backup em pasta desativado.';
}
async function startFolder(){
  const input=document.getElementById('vault-password'),status=document.getElementById('folder-state');
  const password=input.value,uid=DB.owner;
  input.value='';
  if(!window.showDirectoryPicker){status.textContent='Use o download manual neste navegador.';return}
  if(password.length<12){status.textContent='Informe ao menos 12 caracteres na senha do backup.';return}
  try{
    const dir=await window.showDirectoryPicker({mode:'readwrite'});
    assertOwner(uid);
    if(!confirm('Salvar uma cópia criptografada agora e diariamente na pasta '+dir.name+' enquanto esta aba permanecer aberta? Se a pasta for compartilhada, outras pessoas poderão obter o arquivo.'))return;
    stopFolder();
    const session={last:'',busy:false};
    folderSession=session;
    async function tick(){
      if(session!==folderSession||session.busy||session.last===today())return;
      session.busy=true;
      try{
        assertOwner(uid);
        const data=await snapshotVault();
        const blob=await sealVault(data,password);
        await openVault(blob,password);
        assertOwner(uid);
        if(session!==folderSession)return;
        const file=await dir.getFileHandle('GranaFlow-'+today()+'-'+crypto.randomUUID()+'.gfbackup',{create:true});
        const stream=await file.createWritable();
        if(session!==folderSession){await stream.abort();return}
        await stream.write(blob);
        await stream.close();
        await openVault(await file.getFile(),password);
        if(session!==folderSession)return;
        assertOwner(uid);
        await backupStatus('Arquivo verificado na pasta '+dir.name+' · envio à nuvem não verificado');
        session.last=today();
        status.textContent='Backup diário ativo nesta aba. Última cópia verificada em '+fmtDate(session.last)+' · '+dir.name;
      }catch{
        if(session===folderSession){
          stopFolder();
          status.textContent='Backup interrompido. Verifique a permissão da pasta e faça um download manual.';
        }
      }finally{session.busy=false}
    }
    session.timer=setInterval(tick,15*60*1000);
    await tick();
  }catch(e){if(e.name!=='AbortError')status.textContent='Não foi possível abrir a pasta.'}
}
window.addEventListener('pagehide',stopFolder);
