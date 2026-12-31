'use strict';
function toggleTheme() {
  const html = document.documentElement;
  const isDark = html.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  html.setAttribute('data-theme', next);
  localStorage.setItem('gf_theme', next);
  preference('theme',next);
}
function initTheme() {
  const saved = localStorage.getItem('gf_theme') || 'light';
  document.documentElement.setAttribute('data-theme', saved);
}

// ─── SIDEBAR ─────────────────────────────────────────────────────────────────
function toggleSidebar() {
  const sb = document.getElementById('sidebar');
  const c = sb.classList.toggle('collapsed');
  localStorage.setItem('gf_sidebar', c ? '1' : '0');
}
function initSidebar() {
  if(localStorage.getItem('gf_sidebar') === '1')
    document.getElementById('sidebar').classList.add('collapsed');
}

// ─── NAVIGATION ──────────────────────────────────────────────────────────────
const VIEW_TITLES = {dashboard:'Visão geral',form:'Novo Lançamento',extrato:'Extrato Mensal',financeiro:'Meu Financeiro',export:'Exportar',config:'Configurações',profile:'Meu Perfil'};
function navigate(view,month) {
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));
  document.querySelectorAll('.nav-item, .user-btn').forEach(n=>n.classList.remove('active'));
  document.getElementById(`view-${view}`)?.classList.add('active');
  if(view==='profile') {
    document.getElementById('nav-profile')?.classList.add('active');
  } else {
    document.getElementById(`nav-${view}`)?.classList.add('active');
  }
  const title=document.getElementById('topbar-title');
  title.textContent=VIEW_TITLES[view]||'';
  title.dataset.short=({dashboard:'Início',form:'Novo',extrato:'Extrato',financeiro:'Pessoal',config:'Ajustes',profile:'Perfil'})[view]||title.textContent;
  // Reset all month contexts to current month on every navigation
  const todayM = ym(today());
  dashYM   = todayM;
  curYM    = view==='extrato'&&month?month:todayM;
  finYM    = todayM;
  txFilter = 'todos'; // reset to default mode

  const map = {dashboard:renderDashboard, extrato:renderExtrato, export:setupExport, config:renderConfig, form:setupForm, profile:renderProfile, financeiro:renderFinanceiro};
  if(map[view]) map[view]();
  closeMobileSidebar();
}

// ─── MOBILE SIDEBAR ───────────────────────────────────────────────────────────
function toggleMobileSidebar() {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('drawer-overlay');
  const isOpen = sb.classList.toggle('mobile-open');
  ov.classList.toggle('open', isOpen);
  document.body.style.overflow = isOpen ? 'hidden' : '';
}
function closeMobileSidebar() {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('drawer-overlay');
  if(sb.classList.contains('mobile-open')) {
    sb.classList.remove('mobile-open');
    ov.classList.remove('open');
    document.body.style.overflow = '';
  }
}

// ─── FORM ─────────────────────────────────────────────────────────────────────
let tipoComp = 'cash';

async function setupForm() {
  document.getElementById('f-date').value = today();
  // Reset custom installments
  const custDiv = document.getElementById('f-installments-custom');
  if(custDiv) custDiv.style.display = 'none';
  const instSel = document.getElementById('f-installments');
  if(instSel && instSel.value === 'custom') instSel.value = '2';
  await populateCatSelect(false);
  await populateBenDatalist();
  await loadCards();
  suggestCard();
  updateInstPrev();
}

function setTipoCompra(val, btn) {
  tipoComp = val;
  document.querySelectorAll('#tipo-compra .tg-btn').forEach(b=>b.classList.remove('active'));
  btn.classList.add('active');
  const isInst = val === 'installment';
  document.getElementById('field-inst').style.display = isInst ? '' : 'none';
  document.getElementById('field-inst-prev').style.display = isInst ? '' : 'none';
  updateInstPrev();
}

