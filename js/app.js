'use strict';
async function init(){
  try {
  initTheme();
  initSidebar();
  await seedDefaults();
  dashYM = ym(today());
  finYM  = ym(today());
  curYM  = ym(today());
  document.getElementById('ext-mo-label').textContent = moLabel(curYM);
  document.getElementById('fin-mo-label').textContent = moLabel(finYM);
  document.getElementById('f-amount').addEventListener('input', updateInstPrev);
  document.getElementById('f-installments-num')?.addEventListener('input',updateInstPrev);
  document.getElementById('f-installments').addEventListener('change', updateInstPrev);
  // Load avatar on startup
  const storedAvatar = await DB.getSetting('user_avatar','');
  if(storedAvatar) applyAvatar(storedAvatar);

  await setupForm();
  await updatePendingBadge();
  } catch(e) { console.error('[init] failed:', e?.message); throw e; }
}

function populatePeriodSelects() {
  const months = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'];
  const options = [];
  const now = new Date();
  // Generate last 24 months + next 3
  for(let i = -3; i <= 24; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const val = d.getFullYear() + '-' + String(d.getMonth()+1).padStart(2,'0');
    const label = months[d.getMonth()] + '/' + d.getFullYear();
    options.push({val, label});
  }
  options.reverse();
  const curYM = ym(today());
  ['exp-from','exp-to'].forEach(id => {
    const sel = document.getElementById(id);
    if(!sel) return;
    sel.innerHTML = options.map(o =>
      `<option value="${o.val}" ${o.val===curYM?'selected':''}>${o.label}</option>`
    ).join('');
  });
}
function toggleAccordion(id) {
  const el = document.getElementById(id);
  if(el) el.querySelector('.accordion-header').setAttribute('aria-expanded',String(el.classList.toggle('open')));
}
function initConfig() {
  const first = document.getElementById('acc-categorias');
  if(first && !first.classList.contains('open')) toggleAccordion(first.id);
}


// ── Múltiplos Lançamentos ──────────────────────────────────────────────────
async function openMultiModal() {
  // Populate category select
  const cats = await DB.getAll('categories');
  const catSel = document.getElementById('multi-category');
  catSel.innerHTML = cats.map(cat => `<option value="${escapeText(cat.name)}">${escapeText(cat.name)}</option>`).join('');
  categorySelect(catSel,cats);

  // Set today as default date
  document.getElementById('multi-date').value = today();

  // Start with 3 empty rows
  document.getElementById('multi-rows').innerHTML = '';
  addMultiRow(); addMultiRow(); addMultiRow();

  document.getElementById('multi-modal').style.display = 'block';
  document.body.style.overflow = 'hidden';
}

function closeMultiModal() {
  document.getElementById('multi-modal').style.display = 'none';
  document.body.style.overflow = '';
}

function addMultiRow() {
  const rows = document.getElementById('multi-rows');
  const idx  = rows.children.length + 1;
  const row  = document.createElement('div');
  row.style.cssText = 'display:flex;gap:6px;align-items:center;flex-wrap:wrap';
  row.innerHTML = `
    <span style="font-size:11px;color:var(--text-muted);min-width:16px;text-align:right">${idx}</span>
    <input type="text" placeholder="Descrição *" class="form-control multi-desc" style="flex:2;min-width:120px;font-size:13px">
    <input type="number" placeholder="Valor *" class="form-control multi-amount" step="0.01" min="0.01" style="flex:1;min-width:90px;font-size:13px">
    <input type="text" placeholder="${escapeText(document.getElementById('topbar-username').textContent.trim()||'Beneficiário')}" aria-label="Beneficiário" class="form-control multi-ben"  style="flex:1;min-width:100px;font-size:13px">
    <button onclick="this.parentElement.remove();renumberMultiRows()" style="background:none;border:none;cursor:pointer;color:var(--text-muted);font-size:16px;flex-shrink:0;padding:0 4px" title="Remover linha">✕</button>`;
  rows.appendChild(row);
}

function renumberMultiRows() {
  document.querySelectorAll('#multi-rows > div').forEach((row, i) => {
    const span = row.querySelector('span');
    if(span) span.textContent = i + 1;
  });
}

async function saveMultiEntries() {
  const date     = document.getElementById('multi-date').value || today();
  const category = document.getElementById('multi-category').value;
  const type     = document.getElementById('multi-type').value;
  const rows     = document.querySelectorAll('#multi-rows > div');

  const entries = [];
  let hasError  = false;

  rows.forEach((row, i) => {
    const desc   = row.querySelector('.multi-desc')?.value.trim();
    const amount = parseFloat(row.querySelector('.multi-amount')?.value);
    const ben    = row.querySelector('.multi-ben')?.value.trim() || '';

    if(!desc && !amount) return; // skip empty rows
    if(!desc || !amount || isNaN(amount) || amount <= 0) {
      row.querySelector('.multi-desc').style.borderColor = !desc ? 'var(--danger)' : '';
      row.querySelector('.multi-amount').style.borderColor = (!amount||amount<=0) ? 'var(--danger)' : '';
      hasError = true; return;
    }
    entries.push({desc, amount, ben});
  });

  if(hasError) { toast('Preencha todos os campos obrigatórios.', 'error'); return; }
  if(!entries.length) { toast('Adicione ao menos um lançamento.', 'warning'); return; }

  const btn = document.getElementById('btn-multi-save');
  btn.disabled = true; btn.textContent = '⏳ Salvando...';

  try {
    const changes=[];
    for(const e of entries) {
      const tx = {
        date, due_date:null, category, type, purchase_type:'cash',
        amount: e.amount, status:'confirmed',
        description: e.desc, beneficiary: e.ben, notes:'',
        installment_num:1, total_installments:1, group_id:null,
        created_at: Date.now(), user_id: currentUser?.id || null
      };
      changes.push({table:'transactions',action:'insert',data:tx});
    }
    await DB.write(changes);
    await updatePendingBadge();
    closeMultiModal();
    navigate('extrato');
    toast(`${entries.length} lançamento${entries.length>1?'s':''} registrados!`);
  } catch(e) {
    console.error('saveMultiEntries error:', e);
    toast('Erro ao salvar: ' + (e?.message||'tente novamente'), 'error');
  } finally {
    btn.disabled = false; btn.textContent = 'Salvar todos';
  }
}

// ── App entry point ─────────────────────────────────────────────────────────
// Select a user database only after authentication.
async function startApp() {
  try {

    supa.auth.onAuthStateChange((event,session)=>{
      if(currentUser && (event==='SIGNED_OUT'||(session?.user && currentUser.id!==session.user.id))){
        currentUser=null;
        document.getElementById('app').style.display='none';
        location.reload();
      }
    });
    const savedColor = localStorage.getItem('gf_brand_color');
    if(savedColor && savedColor !== '#0F4550') applyBrandColor(savedColor, false);
    await checkSession();
  } catch(e) {
    console.error('App start failed:', e);
    toast('Erro ao iniciar o app.', 'error');
  }
}
document.addEventListener('DOMContentLoaded', startApp);
