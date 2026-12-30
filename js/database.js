'use strict';
const tables = ['installment_groups','transactions','categories','beneficiaries'];
const DB = {
  db:null, owner:null,
  async open() {
    const uid = currentUser?.id;
    if (!uid) throw Error('Sessão ausente');
    if (this.db && this.owner === uid) return this.db;
    if (this.owner && this.owner !== uid) throw Error('Reabra o aplicativo para trocar de conta');
    this.owner = uid;
    return new Promise((resolve,reject)=>{
      const req = indexedDB.open('granaflow_user_'+uid,1);
      req.onupgradeneeded = ()=>{
        const db=req.result;
        for(const table of tables){
          const store=db.createObjectStore(table,{keyPath:'id'});
          if(table==='transactions') for(const key of ['date','status','group_id']) store.createIndex(key,key);
        }
        db.createObjectStore('settings',{keyPath:'key'});
        db.createObjectStore('pending',{keyPath:'seq',autoIncrement:true});
      };
      req.onerror=()=>reject(req.error);
      req.onsuccess=()=>{
        this.db=req.result;
        this.db.onversionchange=()=>{req.result.close();this.db=null};
        this.db.onclose=()=>{this.db=null};
        resolve(this.db);
      };
    });
  },
  async run(stores,mode,work){
    const db=this.db || await this.open();
    if(!currentUser || this.owner!==currentUser.id) throw Error('Sessão alterada');
    return new Promise((resolve,reject)=>{
      const tx=db.transaction(stores,mode);
      tx.onabort=()=>reject(tx.error || Error('Operação interrompida'));
      try{
        const request=work(name=>tx.objectStore(name),tx);
        tx.oncomplete=()=>resolve(request?.result);
      }catch(e){tx.abort();reject(e)}
    });
  },
  getAll(name){return this.run(name,'readonly',s=>s(name).getAll())},
  get(name,id){return this.run(name,'readonly',s=>s(name).get(id))},
  byIndex(index,key){return this.run('transactions','readonly',s=>s('transactions').index(index).getAll(key))},
  async getSetting(key,fallback=null){return (await this.get('settings',key))?.value ?? fallback},
  setSetting(key,value){return this.run('settings','readwrite',s=>s('settings').put({key,value}))},
  add(table,data){return this.write([{table,data,action:'insert'}])},
  put(table,data){return this.write([{table,data,action:'update'}])},
  del(table,id){return this.write([{table,data:{id},action:'delete'}])},
  async write(changes,checkRows=null,kind="edit"){
    if(!changes.length)return;
    // Guarded invoice/recovery batches must only touch the reviewed transactions.
    const owner=this.owner;
    const entries=changes.filter(c=>c.table==='transactions'&&c.action!=='delete');
    const names=new Map();
    for(const {data} of entries){
      if(data.beneficiary?.trim())names.set(canonical(data.beneficiary),data.beneficiary.trim());
    }
    if(names.size&&!checkRows){
      for(const b of await this.getAll('beneficiaries'))names.delete(canonical(b.name));
      for(const c of changes)if(c.table==='beneficiaries')names.delete(canonical(c.data.name));
      names.delete(canonical(await ownerName()));
      changes=changes.concat([...names.values()].map(name=>({table:'beneficiaries',action:'insert',data:{name,active:true}})));
    }
    if(this.owner!==owner||currentUser?.id!==owner)throw Error('Sessão alterada');
    const uid=this.owner;
    const result=await this.run([...new Set(['pending','settings',...changes.map(c=>c.table).filter(t=>t!=='profiles')])],'readwrite',(s,tx)=>{
      // Queue the guard before any writes. A stale preview rolls the entire batch back.
      if(checkRows){
        const snapshot=s('transactions').getAll();
        snapshot.onsuccess=()=>{
          if(this.owner!==uid||currentUser?.id!==uid||!checkRows(snapshot.result))tx.abort();
        };
      }
      let req;
      let history;
      const items=[];
      const request_id=crypto.randomUUID();
      for(const {table,action,data} of changes){
        const row={...data};
        if(action==='insert') row.id ??= newId();
        if(action==='profile'){
          s('pending').add({uid,table,action,row});
          continue;
        }
        const store=s(table);
        if(table==='transactions'){
          const previous=store.get(row.id);
          previous.onsuccess=()=>{
            const old=previous.result;
            if(action!=='insert'){
              if(!old){tx.abort();return}
              items.push({before:txView(old),after:action==='delete'?null:txView(row)});
            }
            if(!receiptDetails(old||{})&&!receiptDetails(row))return;
            const prefs=s('settings'),read=prefs.get('receiptHistory');
            read.onsuccess=()=>{
              const describe=t=>t?`${t.date} · ${t.description} · ${fmtMoney(t.amount)}`:'—';
              const line=`${new Date().toLocaleString('pt-BR')} #${row.id} · ${describe(old)} → ${describe(action==='delete'?null:row)}`;
              history=[line,...(history||read.result?.value||[])].slice(0,100);
              prefs.put({key:'receiptHistory',value:history});
            };
          };
        }
        req=action==='insert'?store.add(row):action==='delete'?store.delete(row.id):store.put(row);
        if(table!=='transactions'||action==='insert')s('pending').add({uid,table,action,row});
      }
      // Read callbacks run in request order, inside this same IndexedDB transaction.
      if(entries.some(c=>c.action==='update')||changes.some(c=>c.table==='transactions'&&c.action==='delete')){
        const last=s('settings').get('paymentHistory');
        last.onsuccess=()=>{
          if(!items.length){tx.abort();return}
          s('pending').add({uid,table:'transactions',action:'commit',request_id,kind,items});
          if(kind==='invoice'){
            const record={request_id,paid:items[0].after.date,due:items[0].before.due_date,
              name:items[0].before.notes.split('\n')[0],total:items.reduce((n,i)=>n+cents(i.before.amount),0)};
            s('settings').put({key:'paymentHistory',value:[record,...(last.result?.value||[])].slice(0,100)});
          }
        };
      }
      return req;
    });
    schedulePush();
    return result;
  },
  replace(snapshot,rev=null){
    return this.applySync({snapshot,settings:snapshot.settings,rev});
  },
  async applySync({snapshot,changes=[],settings,rev,expected}){
    // Rows and revision must commit together, even if another tab edits during a pull.
    await this.run([...tables,'settings','pending'],'readwrite',(s,tx)=>{
      const prefs=s('settings');
      const pending=s('pending').count();
      const prior=prefs.get('gfRevision1');
      prior.onsuccess=()=>{
        if(pending.result || (expected!==undefined && (prior.result?.value??null)!==expected)){
          tx.abort();return;
        }
        if(snapshot){
          for(const table of tables){
            s(table).clear();
            for(const row of snapshot[table])s(table).add(row);
          }
          prefs.put({key:'snapshotReady',value:true});
        }
        for(const {entity,row_id,item} of changes){
          if(entity==='settings')continue;
          if(item===null)s(entity).delete(row_id);
          else s(entity).put(item);
        }
        if(settings){
          for(const key of ['theme','brand_color'])prefs.delete(key);
          for(const {key,value} of settings){
            if(['theme','brand_color'].includes(key))prefs.put({key,value});
          }
        }
        prefs.put({key:'gfRevision1',value:rev});
      };
    });
  }
};
// The existing HTML and remote contract use numeric IDs. Inserts never overwrite a collision.
function newId(){const [hi,lo]=crypto.getRandomValues(new Uint32Array(2)); return 2**51+(hi%2**19)*2**32+lo}


// The previous store was shared. Never expose or replay rows of uncertain origin.
async function checkLegacyStorage(){
  const queued=localStorage.getItem('gf_sync_queue');
  const warn=()=>{
    const host=document.getElementById('view-dashboard');
    if(!host||document.getElementById('legacy-notice'))return;
    const note=document.createElement('p');
    note.id='legacy-notice';
    note.className='card';
    note.style.cssText='padding:12px;margin-bottom:12px;font-size:13px';
    note.textContent='Este navegador pode conter lançamentos da versão anterior sem confirmação no servidor. O histórico antigo foi preservado separadamente. Não limpe os dados do site antes de conferir o extrato.';
    host.prepend(note);
  };
  if(queued&&queued!=='[]')return warn();
  if(!indexedDB.databases || !await DB.getSetting('snapshotReady'))return;
  const list=await indexedDB.databases();
  if(!list.some(entry=>entry.name==='granaflow_db'))return;
  const entries=await DB.getAll('transactions');
  const known=new Map(entries.map(t=>[t.id,t]));
  const email=currentUser?.email;
  const req=indexedDB.open('granaflow_db');
  req.onupgradeneeded=()=>req.transaction.abort();
  req.onsuccess=()=>{
    const old=req.result;
    if(old.objectStoreNames.contains('settings')&&old.objectStoreNames.contains('transactions')){
      const tx=old.transaction(['settings','transactions'],'readonly');
      const profile=tx.objectStore('settings').get('user_email');
      profile.onsuccess=()=>{
        if(!email || profile.result?.value!==email)return;
        const cursor=tx.objectStore('transactions').openCursor();
        cursor.onsuccess=()=>{
          const row=cursor.result;
          if(!row)return;
          const local=row.value, remote=known.get(local.id);
          if(!remote||['date','amount','type','category','description'].some(k=>(local[k]??'')!==(remote[k]??'')))warn();
          else row.continue();
        };
      };
    }
    old.close();
  };
}
