'use strict';
// ── Brand color presets ─────────────────────────────────────────────────────
const BRAND_PRESETS = [
  {color:'#0F4550', label:'Petróleo (padrão)'},
  {color:'#1A3A5C', label:'Azul Marinho'},
  {color:'#2D6A4F', label:'Verde Floresta'},
  {color:'#6B21A8', label:'Roxo'},
  {color:'#B91C1C', label:'Vermelho'},
  {color:'#B45309', label:'Âmbar'},
  {color:'#0F766E', label:'Teal'},
  {color:'#0D1B2A', label:'Preto Grafite'},
];

async function applyBrandColor(hex, save=false) {
  if(!/^#[0-9a-f]{6}$/i.test(hex))return;
  document.querySelector('meta[name="theme-color"]').content=hex;
  // Derive palette from chosen color
  const r=parseInt(hex.slice(1,3),16), g=parseInt(hex.slice(3,5),16), b=parseInt(hex.slice(5,7),16);
  const lighten = (r,g,b,f) => `rgb(${Math.min(255,Math.round(r+f*(255-r)))},${Math.min(255,Math.round(g+f*(255-g)))},${Math.min(255,Math.round(b+f*(255-b)))})`;  // extra ) fixes Math.min(
  const darken  = (r,g,b,f) => `rgb(${Math.round(r*(1-f))},${Math.round(g*(1-f))},${Math.round(b*(1-f))})`;
  const mid     = lighten(r,g,b,0.18);
  const dark    = darken(r,g,b,0.25);
  const light   = lighten(r,g,b,0.90);

  const root = document.documentElement;
  root.style.setProperty('--petrol',       hex);
  root.style.setProperty('--petrol-dark',  dark);
  root.style.setProperty('--petrol-mid',   mid);
  root.style.setProperty('--petrol-light', light);
  root.style.setProperty('--sb-bg',        dark);

  // Update active swatch highlight in all containers
  document.querySelectorAll('.ud-swatch').forEach(s => {
    s.classList.toggle('active', s.dataset.color === hex);
  });
  // Sync color pickers
  ['ud-custom-color','pref-custom-color'].forEach(id => {
    const el = document.getElementById(id); if(el) el.value = hex;
  });

  if(save) {
    localStorage.setItem('gf_brand_color', hex);
    preference('brand_color',hex);
  }
}

function buildSwatches(containerId, pickerId) {
  const saved = localStorage.getItem('gf_brand_color') || '#0F4550';
  const el = document.getElementById(containerId);
  if(!el) return;
  el.innerHTML = BRAND_PRESETS.map(p =>
    `<div class="ud-swatch${p.color===saved?' active':''}" data-color="${p.color}"
      style="background:${p.color}" title="${p.label}"
      onclick="applyBrandColor('${p.color}',true)"></div>`
  ).join('');
  const picker = document.getElementById(pickerId);
  if(picker) picker.value = saved;
}

async function initBrandColor() {
  const saved = localStorage.getItem('gf_brand_color') || '#0F4550';
  if(saved !== '#0F4550') await applyBrandColor(saved, false);
  buildSwatches('ud-swatches',   'ud-custom-color');
  buildSwatches('pref-swatches', 'pref-custom-color');
}

// ── Dropdown toggle ──────────────────────────────────────────────────────────
function positionDropdown() {
  const chip = document.getElementById('topbar-user-chip');
  const dd   = document.getElementById('user-dropdown');
  if(!chip || !dd) return;
  const r  = chip.getBoundingClientRect();
  const vw = window.innerWidth;
  const w  = Math.min(252, vw - 16);
  dd.style.width = w + 'px';
  dd.style.top   = (r.bottom + 4) + 'px';
  dd.style.right = Math.max(8, vw - r.right) + 'px';
  dd.style.left  = 'auto';
}

function toggleUserDropdown(e) {
  e.stopPropagation();
  const dd = document.getElementById('user-dropdown');
  if(!dd) return;

  // Portal: move to body to escape all stacking contexts
  if(dd.parentElement !== document.body) {
    document.body.appendChild(dd);
    // Force GPU layer on iOS Safari to prevent z-index stacking issues
    dd.style.webkitTransform = 'translateZ(0)';
    dd.style.transform = 'translateZ(0)';
  }

  const isOpen = !dd.classList.contains('open');
  if(!isOpen) { dd.classList.remove('open'); return; }

  positionDropdown();
  dd.classList.add('open');

  const theme = localStorage.getItem('gf_theme') || 'light';
  document.getElementById('ud-light')?.classList.toggle('active', theme==='light');
  document.getElementById('ud-dark')?.classList.toggle('active',  theme==='dark');
  const dot = document.getElementById('sync-dot-dd');
  if(dot) dot.className=document.getElementById('sync-dot').className;
  initBrandColor();
}
function closeUserDropdown() {
  document.getElementById('user-dropdown')?.classList.remove('open');
}
// Close on outside click
document.addEventListener('click', e => {
  if(!e.target.closest('#topbar-user-chip') && !e.target.closest('#user-dropdown')) {
    closeUserDropdown();
  }
});
window.addEventListener('resize', () => {
  const dd = document.getElementById('user-dropdown');
  if(dd && dd.classList.contains('open')) positionDropdown();
});


