'use strict';
const PALETTE=[{h:'#0D1B2A',l:'Preto'},{h:'#1A2D5A',l:'Azul Noite'},{h:'#1A6B7A',l:'Petróleo'},{h:'#0D6E3E',l:'Verde Escuro'},{h:'#2DC653',l:'Verde'},{h:'#5B2D8E',l:'Roxo'},{h:'#C62828',l:'Vermelho'},{h:'#E65100',l:'Laranja'},{h:'#F5C400',l:'Amarelo'},{h:'#546E7A',l:'Cinza'},{h:'#4A148C',l:'Índigo'},{h:'#00838F',l:'Ciano'}];
let catState = {emoji:null, color:PALETTE[0].h, fontMode:'auto'};

function initCatBuilder() {
  const grid=document.getElementById('category-icons');
  if(!grid||grid.children.length>0) return;
  grid.innerHTML=Object.entries(categoryIcons).map(([key,icon])=>
    `<button type="button" title="${key}" aria-label="${key}" aria-pressed="false" style="--category-tone:${icon.color}">${categoryGlyph(key)}</button>`).join('');
  grid.onclick=event=>{
    const btn=event.target.closest('button');
    if(!btn)return;
    const code=categoryIcons[btn.title].code;
    catState.emoji=catState.emoji===code?null:code;
    updateCatPreview();
  };
  document.getElementById('color-palette').innerHTML=
    PALETTE.map((c,i)=>`<div class="color-swatch${i===0?' selected':''}" style="background:${c.h}" title="${c.l}" onclick="selColor('${c.h}',this)"></div>`).join('')
    +`<div class="color-custom" title="Personalizar">+<input type="color" value="${catState.color}" oninput="selCustomColor(this.value)"></div>`;
  updateCatPreview();
}
function selColor(hex,el){ document.querySelectorAll('.color-swatch').forEach(s=>s.classList.remove('selected')); el?.classList.add('selected'); catState.color=hex; const p=document.querySelector('.color-custom input[type=color]'); if(p)p.value=hex; updateCatPreview(); }
function selCustomColor(hex){ document.querySelectorAll('.color-swatch').forEach(s=>s.classList.remove('selected')); catState.color=hex; updateCatPreview(); }
function setFontMode(mode,btn){ catState.fontMode=mode; ['font-auto-btn','font-white-btn','font-dark-btn'].forEach(id=>document.getElementById(id)?.classList.remove('active')); btn.classList.add('active'); updateCatPreview(); }
function resFontColor(){ return catState.fontMode==='white'?'#FFFFFF':catState.fontMode==='dark'?'#0D1B2A':txtContrast(catState.color); }
function updateCatPreview(){
  const chip=document.getElementById('cat-preview-chip'); if(!chip) return;
  const name=document.getElementById('new-cat-name')?.value.trim()||'Nome';
  chip.style.background=catState.color; chip.style.color=resFontColor(); chip.style.fontWeight='700';
  chip.innerHTML=categoryGlyph(iconKey(name,catState.emoji))+escapeText(name);
  document.querySelectorAll('#category-icons button').forEach(btn=>
    btn.setAttribute('aria-pressed',String(categoryIcons[btn.title].code===catState.emoji)));
}

// ─── CONFIG ───────────────────────────────────────────────────────────────────
async function renderConfig() {
  await Promise.all([loadCards(),privacySummary()]);
  initCatBuilder();
  setTimeout(initConfig, 50);
  const cats=await DB.getAll('categories');
  document.getElementById('cat-list').innerHTML=cats.length===0
    ?'<p style="font-size:13px;color:var(--text-muted);padding:6px 0">Nenhuma categoria.</p>'
    :cats.map(c=>`<div class="category-line">
      ${categoryLabel(c.name,c,true)}
      <button type="button" class="btn btn-secondary btn-xs" onclick="promptDueDay(${c.id},${c.due_day||0})" title="Editar dia de vencimento">
        ${c.due_day?'Dia '+c.due_day:'Sem vencimento'}
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4"/></svg>
      </button>
      <button class="icon-btn del" aria-label="Excluir ${escapeText(c.name)}" onclick="deleteCategory(${c.id})">
        <svg viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7"/></svg>
      </button>
    </div>`).join('');

  const allBens=await directoryNames();
  document.getElementById('month-credit').checked=await DB.getSetting('monthCredit',false);
  const history=await DB.getSetting('receiptHistory',[]);
  document.getElementById('receipt-history').innerHTML=history.map(x=>
    `<p>${escapeText(x)}</p>`).join('')||'Nenhum recebimento alterado neste dispositivo.';
  document.getElementById('ben-list').innerHTML=allBens.length===0
    ?'<p style="font-size:13px;color:var(--text-muted)">Nenhum beneficiário.</p>'
    :allBens.map(n=>{
      return`<div class="config-row">
        <div style="display:flex;align-items:center;gap:8px">
          <span class="av av-sm" style="background:${strColor(n)}">${escapeText(initials(n))}</span>
          <span style="font-weight:500">${escapeText(n)}</span>
        </div>
        <button class="btn btn-danger btn-xs" onclick="deleteBeneficiary(${jsArg(n)})">Remover</button>
      </div>`;}).join('');

  const cycle=await DB.getSetting('cycle',{});
  for(const key of ['close','due']){
    const select=document.getElementById('cycle-'+key);
    select.replaceChildren(new Option('Desativado','0'),...Array.from({length:31},(_,i)=>new Option(i+1,i+1)));
    select.value=cycle[key]||0;
  }
  document.getElementById('retention-info').textContent='Sem exclusão automática no app';
}
async function saveCycle(){
  const close=Number(document.getElementById('cycle-close').value);
  const due=Number(document.getElementById('cycle-due').value);
  if(Boolean(close)!==Boolean(due))return toast('Escolha os dois dias ou desative ambos.','warning');
  await DB.setSetting('cycle',{close,due});
  toast(close?'Calendário salvo.':'Calendário desativado.');
}


async function addCategory(){
  const name=document.getElementById('new-cat-name').value.trim();
  if(!name){toast('Informe o nome.','error');return;}
  const cats=await DB.getAll('categories');
  if(cats.find(c=>c.name.toLowerCase()===name.toLowerCase())){toast('Já existe.','warning');return;}
  const dueVal = parseInt(document.getElementById('new-cat-due').value)||null;
  const due_day = dueVal&&dueVal>=1&&dueVal<=31 ? dueVal : null;
  await DB.add('categories',{name,emoji:catState.emoji||null,color:catState.color,fontColor:resFontColor(),type:'expense',due_day});
  document.getElementById('new-cat-name').value='';
  document.getElementById('new-cat-due').value='';
  catState={emoji:null,color:PALETTE[0].h,fontMode:'auto'};
  document.querySelectorAll('.color-swatch').forEach((s,i)=>s.classList.toggle('selected',i===0));
  ['font-auto-btn','font-white-btn','font-dark-btn'].forEach((id,i)=>document.getElementById(id)?.classList.toggle('active',i===0));
  updateCatPreview();


  toast(`"${name}" criada!`); renderConfig(); populateCatSelect(false);
}
async function deleteCategory(id){ if(!confirm('Excluir?'))return; await DB.del('categories',id);  toast('Removida.','warning');

  renderConfig(); }
async function promptDueDay(id, current) {
  const val = window.prompt(`Dia de vencimento para esta categoria (1–31):\nDeixe em branco para remover.`, current||'');
  if(val === null) return; // cancelled
  const day = parseInt(val);
  const cat = await DB.get('categories', id);
  if(!cat) return;
  let updated;
  if(val.trim()==='') {
    updated = {...cat, due_day: null};
    toast('Vencimento removido.');
  } else if(day>=1 && day<=31) {
    updated = {...cat, due_day: day};
    toast(`Vencimento: dia ${day}`);
  } else {
    toast('Dia inválido. Use 1 a 31.','error'); return;
  }
  await DB.put('categories', updated);

  renderConfig();
}
async function directoryNames(){
  const saved=await DB.getAll('beneficiaries');
  const names=new Map();
  for(const t of await DB.getAll('transactions')){
    if(t.beneficiary?.trim())names.set(canonical(t.beneficiary),t.beneficiary.trim());
  }
  for(const b of saved)names.set(canonical(b.name),b.name);
  for(const b of saved)if(b.active===false)names.delete(canonical(b.name));
  return [...names.values()].sort((a,b)=>a.localeCompare(b,'pt-BR'));
}
async function changeBeneficiary(name,active){
  const matches=(await DB.getAll('beneficiaries')).filter(b=>canonical(b.name)===canonical(name));
  if(!matches.length)return DB.add('beneficiaries',{name,active});
  const changes=matches.filter(b=>b.active!==active).map(b=>({
    table:'beneficiaries',action:'update',data:{...b,active}
  }));
  await DB.write(changes);
}
async function addBeneficiary(){
  const input=document.getElementById('new-ben-name'),name=input.value.trim();
  if(!name){toast('Informe o nome.','error');return}
  await changeBeneficiary(name,true);
  input.value='';
  await renderConfig();
  await populateBenDatalist();
}
async function deleteBeneficiary(name){
  if(!confirm(`Remover ${name} do cadastro e das sugestões? Os lançamentos anteriores serão preservados.`))return;
  await changeBeneficiary(name,false);
  await renderConfig();
  await populateBenDatalist();
}
async function exportBackup(){
  if(!await loadExports(new Set(['xlsx'])))return;
  const txs  = await DB.getAll('transactions');
  const cats = await DB.getAll('categories');
  const catMap=Object.create(null); cats.forEach(ct=>catMap[ct.name]=ct);

  // Sort by date
  const sorted = [...txs].sort((a,b)=> a.date>b.date ? 1 : -1);

  // Build rows
  const rows = sorted.map(t => ({
    'Data':          t.date,
    'Mês/Ano':       moLabel(ym(t.date)),
    'Tipo':          t.type==='income' ? 'Entrada' : 'Despesa',
    'Categoria':     t.category,
    'Descrição':     t.description||'',
    'Beneficiário':  t.beneficiary||'',
    'Valor':         excelAmount(t),
    'Status':        t.status==='confirmed' ? 'Confirmado' : 'Pendente',
    'Tipo Compra':   t.purchase_type==='cash'?'À Vista':t.purchase_type==='fixed'?'Fixo':'Parcelado',
    'Parcela':       t.purchase_type==='installment'?`${t.installment_num}/${t.total_installments}`:'',
    'Criado em':     new Date(t.created_at).toLocaleDateString('pt-BR'),
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows);
  formatMoneyCells(ws,'G',2,rows.length+1);
  if(rows.length)ws['!autofilter']={ref:ws['!ref']};

  // Column widths
  ws['!cols'] = [
    {wch:12},{wch:12},{wch:10},{wch:18},{wch:35},
    {wch:18},{wch:21},{wch:15},{wch:12},{wch:10},{wch:14}
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Extrato Completo');

  // Summary sheet by month
  const byMonth = {};
  sorted.forEach(t=>{
    const mo = moLabel(ym(t.date));
    if(!byMonth[mo]) byMonth[mo]={Mês:mo,Entradas:0,Despesas:0,Saldo:0};
    if(t.type==='income'&&t.status==='confirmed') byMonth[mo].Entradas+=cents(t.amount);
    if(t.type==='expense'&&t.status==='confirmed') byMonth[mo].Despesas+=cents(t.amount);
  });
  Object.values(byMonth).forEach(r=>{
    r.Saldo=(r.Entradas-r.Despesas)/100;
    r.Entradas/=100;
    r.Despesas/=100;
  });
  const wsSummary = XLSX.utils.json_to_sheet(Object.values(byMonth));
  formatMoneyCells(wsSummary,'BCD',2,Object.keys(byMonth).length+1);
  wsSummary['!cols'] = [{wch:16},{wch:21},{wch:21},{wch:21}];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Resumo Mensal');

  XLSX.writeFile(wb, `GranaFlow_Extrato_${today()}.xlsx`);
  toast('Extrato exportado em XLSX!');
}
async function clearAllData(){
  if(!confirm('Apagar os registros financeiros desta conta?\n\nRemove lançamentos, grupos, categorias, beneficiários e configurações do servidor. O login, perfil e cópias exportadas permanecem. Essa ação é irreversível.'))return;
  if(!confirm('Confirma a exclusão permanente dos registros financeiros desta conta?'))return;
  if(!isOnline||!currentUser){toast('Conecte-se para excluir os dados.','warning');return}
  try{
    await exclusive(async uid=>{
      if((await DB.getAll('pending')).length)throw Error('Há envios pendentes');
      stopFolder();
      // Refuse cleanup if the database predates the ownership constraint.
      await pull(uid,null);
      for(const table of ['transactions','installment_groups','categories','beneficiaries','settings','gf_commits']){
        assertOwner(uid);
        const {error}=await supa.from(table).delete().eq('user_id',uid);
        if(error)throw error;
        if(table==='gf_commits'){
          const check=await supa.from(table).select('request_id').eq('user_id',uid).limit(1);
          if(check.error||check.data?.length)throw Error('Confira o histórico de pagamentos.');
          continue;
        }
        if((await fetchRows(table,uid)).length)throw Error('Exclusão incompleta');
      }
      await DB.replace({transactions:[],installment_groups:[],categories:[],beneficiaries:[],settings:[]});
      await DB.setSetting('cards',[]);
      await DB.setSetting('receiptHistory',[]);
      await DB.setSetting('rounding',[]);
      await DB.setSetting('paymentHistory',[]);
      await DB.setSetting('conflictId',null);
      await DB.setSetting('cycle',{});
      await DB.setSetting('monthCredit',false);
      toast('Exclusão confirmada no servidor.','warning');
    });
    await renderDashboard();
  }catch(e){toast('Exclusão não concluída. Verifique a sincronização.','error')}
}

// ─── SEED ─────────────────────────────────────────────────────────────────────
async function seedDefaults(){
  const cats=await DB.getAll('categories');
  const neverSeeded = !localStorage.getItem('gf_seeded_'+((await DB.getSetting('user_email',''))||'local'));
  if(!cats.length && neverSeeded && await DB.getSetting('snapshotReady')){

    const defs=[
      {name:'Alimentação',emoji:'🍽️',color:'#2A7A3B',fontColor:'#FFFFFF',type:'expense'},
      {name:'Transporte',emoji:'🚗',color:'#1565C0',fontColor:'#FFFFFF',type:'expense'},
      {name:'Moradia',emoji:'🏠',color:'#5D4037',fontColor:'#FFFFFF',type:'expense'},
      {name:'Saúde',emoji:'💊',color:'#C62828',fontColor:'#FFFFFF',type:'expense'},
      {name:'Educação',emoji:'📚',color:'#1A6B7A',fontColor:'#FFFFFF',type:'expense'},
      {name:'Lazer',emoji:'🎉',color:'#6A1B9A',fontColor:'#FFFFFF',type:'expense'},
      {name:'Vestuário',emoji:'👕',color:'#AD1457',fontColor:'#FFFFFF',type:'expense'},
      {name:'Serviços',emoji:'📱',color:'#00838F',fontColor:'#FFFFFF',type:'expense'},
      {name:'Investimentos',emoji:'📈',color:'#2DC653',fontColor:'#0D1B2A',type:'expense'},
      {name:'Outros',emoji:'📦',color:'#546E7A',fontColor:'#FFFFFF',type:'expense'},
      {name:'Salário',emoji:'💼',color:'#1B5E20',fontColor:'#FFFFFF',type:'income'},
      {name:'Freelance',emoji:'💻',color:'#0D47A1',fontColor:'#FFFFFF',type:'income'},
      {name:'Recebimento',emoji:'💵',color:'#0D6E3E',fontColor:'#FFFFFF',type:'income'},
      {name:'Cartão A',emoji:'💳',color:'#0D1B2A',fontColor:'#FFFFFF',type:'card'},
      {name:'Cartão B',emoji:'💳',color:'#4A148C',fontColor:'#FFFFFF',type:'card'},
    ];
    await DB.write(defs.map(data=>({table:'categories',action:'insert',data})));
    localStorage.setItem('gf_seeded_'+(await DB.getSetting('user_email','local')),'1');
  }
}

async function seedDemoData(){
  if(!confirm('Adicionar dados de demonstração?'))return;
  const bens=await DB.getAll('beneficiaries');
  if(!bens.find(b=>b.name==='Maria'))    await DB.add('beneficiaries',{name:'Maria',active:true});
  if(!bens.find(b=>b.name==='João Jr.')) await DB.add('beneficiaries',{name:'João Jr.',active:true});
  const base=today();
  const mk=(o,day=10)=>{ const[y,m]=base.split('-').map(Number); const d=new Date(y,m-1+o,day); return d.toISOString().slice(0,10); };
  const tx=o=>DB.add('transactions',{purchase_type:'cash',installment_num:1,total_installments:1,group_id:null,status:'confirmed',notes:'',created_at:Date.now(),...o});
  await tx({date:mk(0,1),category:'Salário',type:'income',amount:5500,description:'Salário Mensal',beneficiary:''});
  await tx({date:mk(0,5),category:'Alimentação',type:'expense',amount:380,description:'Supermercado',beneficiary:''});
  await tx({date:mk(0,7),category:'Transporte',type:'expense',amount:120,description:'Combustível',beneficiary:''});
  await tx({date:mk(0,9),category:'Lazer',type:'expense',amount:95,description:'Restaurante',beneficiary:'Maria'});
  await tx({date:mk(0,12),category:'Serviços',type:'expense',amount:49,description:'Netflix',beneficiary:''});
  const g1=await DB.add('installment_groups',{type:'installment',description:'Tênis Esportivo',category:'Cartão A',beneficiary:'Maria',total_amount:480,total_installments:4,purchase_date:mk(0,10)});
  for(let i=1;i<=4;i++) await DB.add('transactions',{date:mk(i-1,10),category:'Cartão A',type:'expense',purchase_type:'installment',amount:120,description:'Tênis Esportivo',beneficiary:'Maria',status:i===1?'confirmed':'pending',installment_num:i,total_installments:4,group_id:g1,notes:'',created_at:Date.now()});
  const g2=await DB.add('installment_groups',{type:'installment',description:'Mochila Escolar',category:'Cartão B',beneficiary:'João Jr.',total_amount:270,total_installments:3,purchase_date:mk(0,15)});
  for(let i=1;i<=3;i++) await DB.add('transactions',{date:mk(i-1,15),category:'Cartão B',type:'expense',purchase_type:'installment',amount:90,description:'Mochila Escolar',beneficiary:'João Jr.',status:i===1?'confirmed':'pending',installment_num:i,total_installments:3,group_id:g2,notes:'',created_at:Date.now()});
  const g3=await DB.add('installment_groups',{type:'fixed',description:'Academia Fit',category:'Saúde',beneficiary:'',total_amount:170,total_installments:0,purchase_date:mk(0,1)});
  for(let i=0;i<6;i++) await DB.add('transactions',{date:mk(i,1),category:'Saúde',type:'expense',purchase_type:'fixed',amount:170,description:'Academia Fit',beneficiary:'',status:i===0?'confirmed':'pending',installment_num:i+1,total_installments:0,group_id:g3,notes:'',created_at:Date.now()});
  toast('Dados demo carregados!'); navigate('dashboard');
}

// ─── INIT ──────────────────────────────────────────────────────────────────────
