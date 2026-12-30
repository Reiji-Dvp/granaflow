'use strict';
// ═══════════════════════════════════════════════════════════════════════════
// SUPABASE + AUTH MODULE
// ═══════════════════════════════════════════════════════════════════════════
'use strict';

const SUPA_URL = 'https://saejfluuyezuynrfnraa.supabase.co';
const SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InNhZWpmbHV1eWV6dXlucmZucmFhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM4NDE3MDEsImV4cCI6MjA4OTQxNzcwMX0.M_HwYtHRFttNsO6pSmQERVLoJDSh2tpZ_LL_NcGKavk';
const supa = window.supabase.createClient(SUPA_URL, SUPA_KEY);

let currentUser = null;
let isOnline = navigator.onLine;

// ── Connectivity ────────────────────────────────────────────────────────────
window.addEventListener('online',  () => {
  isOnline = true;
  updateSyncDot();
  if(currentUser) syncFromSupabase().then(()=>renderDashboard()).catch(syncWarning);
});
window.addEventListener('offline', () => { isOnline=false; updateSyncDot(); });

// Periodic sync retry every 30s — catches cases where 'online' event doesn't fire
setInterval(async () => {
  const online = navigator.onLine;
  if(online && !isOnline) { isOnline=true; updateSyncDot(); }
  if(online && currentUser) {
    await syncPendingQueue().catch(syncWarning);
  }
}, 30000);

function updateSyncDot(pending=queuePending) {
  queuePending=pending;
  const dot = document.getElementById('sync-dot');
  if(!dot) return;
  dot.className='sync-dot'+(!isOnline||pending||syncConflict?' offline':'');
  const label=document.getElementById('conn-label');
  if(label){
    label.style.display=(!isOnline||pending||syncConflict)?'':'none';
    label.textContent=syncConflict?'Conflito':isOnline?'Pendente':'Offline';
  }
  dot.title=syncConflict?'Conflito entre dispositivos':!isOnline?'Offline — dados locais':pending?'Envio pendente':'Fila sincronizada';
  const mirror=document.getElementById('sync-dot-dd');
  if(mirror){mirror.className=dot.className;mirror.title=dot.title}
}

async function manualSync() {
  await forceSync();
}

// ── Auth UI ─────────────────────────────────────────────────────────────────
function authSwitchTab(tab) {
  document.getElementById('auth-login').style.display  = tab==='login'  ? '' : 'none';
  document.getElementById('auth-signup').style.display = tab==='signup' ? '' : 'none';
  document.getElementById('auth-reset').style.display    = 'none';
  document.getElementById('auth-pending').style.display   = 'none';
  document.getElementById('auth-confirmed').style.display = 'none';
  document.getElementById('tab-login').classList.toggle('active',  tab==='login');
  document.getElementById('tab-signup').classList.toggle('active', tab==='signup');
  document.querySelectorAll('.auth-tab').forEach(t => t.style.display = '');
  authClearError();
}

function authShowError(msg) {
  const el = document.getElementById('auth-error');
  el.textContent = msg; el.classList.add('show');
}
function authClearError() {
  document.getElementById('auth-error').classList.remove('show');
}

function authSetLoading(btn, loading) {
  btn.disabled = loading;
  if(loading) {
    btn.dataset.origHtml = btn.innerHTML;
    btn.textContent = 'Aguarde...';
  } else if(btn.dataset.origHtml) {
    btn.innerHTML = btn.dataset.origHtml;
  }
}

async function authLogin() {
  authClearError();
  const email    = document.getElementById('login-email').value.trim();
  const password = document.getElementById('login-password').value;
  if(!email || !password) { authShowError('Preencha e-mail e senha.'); return; }
  const btn = document.getElementById('btn-login');
  authSetLoading(btn, true);
  let data, error;
  try {
    ({ data, error } = await supa.auth.signInWithPassword({ email, password }));
  } catch(e) {
    authSetLoading(btn, false);
    console.error('Login exception:', e);
    authShowError('Erro de conexão. Verifique sua internet.');
    return;
  }
  authSetLoading(btn, false);
  if(error) {
    console.error('Login error:', error.status, error.message);
    const msg = error.message === 'Invalid login credentials'
      ? 'E-mail ou senha incorretos.'
      : error.message === 'Email not confirmed'
      ? 'E-mail não confirmado. Verifique sua caixa de entrada.'
      : error.message;
    authShowError(msg); return;
  }
  if(!data?.user) { authShowError('Erro inesperado. Tente novamente.'); return; }
  console.log('Login success, calling onAuthSuccess...');
  try {
    document.getElementById('login-password').value='';
    await onAuthSuccess(data.user);
  } catch(e) {
    console.error('onAuthSuccess error:', e?.message, e);
    toast('Erro ao iniciar sessão: ' + (e?.message || 'desconhecido'), 'error');
  }
}

async function authSignup() {
  authClearError();
  const name     = document.getElementById('signup-name').value.trim();
  const email    = document.getElementById('signup-email').value.trim();
  const password = document.getElementById('signup-password').value;
  const confirm  = document.getElementById('signup-confirm').value;
  if(!name || !email || !password) { authShowError('Preencha todos os campos.'); return; }
  if(password.length < 6) { authShowError('A senha deve ter pelo menos 6 caracteres.'); return; }
  if(password !== confirm) { authShowError('As senhas não coincidem.'); return; }
  const btn = document.getElementById('btn-signup');
  authSetLoading(btn, true);
  const { data, error } = await supa.auth.signUp({
    email, password,
    options: {
      data: { name },
      emailRedirectTo: 'https://grana-flow.netlify.app'
    }
  });
  authSetLoading(btn, false);
  if(error) { authShowError(error.message); return; }
  // Supabase requires email confirmation — show pending screen
  showEmailPending(email);
}

function showEmailPending(email) {
  // Hide tabs and all forms
  document.querySelectorAll('.auth-tab').forEach(t => t.style.display = 'none');
  ['auth-login','auth-signup','auth-reset'].forEach(id => {
    const el = document.getElementById(id);
    if(el) el.style.display = 'none';
  });
  authClearError();
  // Show confirmation pending screen
  const pending = document.getElementById('auth-pending');
  if(pending) {
    document.getElementById('pending-email').textContent = email;
    pending.style.display = '';
  }
}

function showEmailConfirmed() {
  document.querySelectorAll('.auth-tab').forEach(t => t.style.display = 'none');
  ['auth-login','auth-signup','auth-reset','auth-pending'].forEach(id => {
    const el = document.getElementById(id);
    if(el) el.style.display = 'none';
  });
  const confirmed = document.getElementById('auth-confirmed');
  if(confirmed) confirmed.style.display = '';
  // Auto-proceed to app after 2 seconds
  setTimeout(async () => {
    if(currentUser) {
      const authScr = document.getElementById('auth-screen');
      const appDiv  = document.getElementById('app');
      if(authScr) authScr.style.display = 'none';
      if(appDiv)  appDiv.style.display  = '';
    }
  }, 2000);
}

async function authResetPassword() {
  const email = document.getElementById('login-email').value.trim();
  if(!email) { authShowError('Digite seu e-mail para recuperar a senha.'); return; }
  const { error } = await supa.auth.resetPasswordForEmail(email, {
    redirectTo: 'https://grana-flow.netlify.app'
  });
  if(error) { authShowError(error.message); return; }
  authClearError();
  document.getElementById('auth-forgot').textContent = 'E-mail enviado! Verifique sua caixa.';
}

async function authLogout() {
  stopFolder();
  const {error}=await supa.auth.signOut({scope:'local'});
  if(error){toast('Não foi possível sair. Tente novamente.','error');return}
  currentUser=null;
  DB.db?.close();
  location.reload();
}

async function onAuthSuccess(user, nameOverride=null) {
  if(DB.owner && DB.owner!==user.id){location.reload();return}
  currentUser=user;

  // ── Step 1: Ensure DB is open FIRST — everything else depends on it ────────
  if(!DB.db) await DB.open();

  // ── Step 2: Get profile from Supabase ────────────────────────────────────
  if(isOnline) await syncPendingQueue().catch(syncWarning);
  const { data: profile, error: profileError } = await supa.from('profiles').select('name,avatar_b64,brand_color').eq('id', user.id).maybeSingle();
  // Apply saved brand color immediately on login
  if(profile?.brand_color) {
    localStorage.setItem('gf_brand_color', profile.brand_color);
    applyBrandColor(profile.brand_color, false);
  }
  // Prefer: nameOverride → profile DB name → user_metadata name → email prefix
  const metaName    = user.user_metadata?.name || user.user_metadata?.full_name || '';
  const displayName = nameOverride || profile?.name || await DB.getSetting('user_name','') || metaName || user.email.split('@')[0];
  // If profile.name is missing, persist it now so future logins work correctly
  if(!profileError && !profile?.name && metaName && currentUser?.id===user.id && isOnline) {
    supa.from('profiles').upsert({id:user.id, name:metaName},{onConflict:'id',ignoreDuplicates:!profile})
      .then(()=>{}).catch(()=>{});
  }

  // ── Step 3: Update topbar UI ──────────────────────────────────────────────
  document.getElementById('topbar-user-chip').style.display = 'flex';
  const refreshBtn = document.getElementById('btn-topbar-refresh');
  if(refreshBtn) refreshBtn.style.display = '';
  document.getElementById('topbar-logout') && (document.getElementById('topbar-logout').style.display = 'flex');
  document.getElementById('topbar-username').textContent    = displayName;
  // Populate dropdown header
  const udName  = document.getElementById('ud-name');
  const udEmail = document.getElementById('ud-email');
  const udAv    = document.getElementById('ud-avatar');
  if(udName)  udName.textContent  = displayName;
  if(udEmail) udEmail.textContent = user.email;
  if(udAv)    udAv.textContent    = displayName.charAt(0).toUpperCase();
  // Apply saved brand color
  initBrandColor();
  const av = document.getElementById('topbar-avatar');
  if(profile?.avatar_b64) {
    av.style.backgroundImage = `url(${profile.avatar_b64})`;
    av.style.backgroundSize  = 'cover'; av.textContent = '';
  } else {
    av.textContent = displayName.charAt(0).toUpperCase();
  }

  // ── Step 4: Persist profile to IndexedDB (DB is now open) ─────────────────
  await DB.setSetting('user_name',  displayName);
  await DB.setSetting('user_email', user.email);
  if(profile) await DB.setSetting('user_avatar',profile.avatar_b64||'');

  updateSyncDot();

  document.getElementById('app').inert=true;

  // ── Step 6: Sync + init ────────────────────────────────────────────────────
  try {
    if(isOnline) {
      try {
        await syncFromSupabase();
      } catch(syncErr) {
        syncWarning(syncErr);
        toast('Modo offline — exibindo dados locais.', 'warning');
      }
    } else {
      toast('Sem conexão — exibindo dados locais.', 'warning');
    }
    const app=document.getElementById('app');
    app.style.display='';
    document.getElementById('auth-screen').style.display='none';
    await init();
    checkLegacyStorage().catch(()=>{});
    if(!await DB.getSetting('snapshotReady')) toast('Primeira sincronização incompleta. O histórico pode estar parcial.','warning');
    // Auto-confirm Fixed transactions whose due date has arrived
    const confirmedCount = isOnline && !pendingWarning ? await autoConfirmDueFixed() : 0;
    if(confirmedCount > 0) toast(`${confirmedCount} lançamento${confirmedCount>1?'s':''} fixo${confirmedCount>1?'s':''} confirmado${confirmedCount>1?'s':''} automaticamente.`);
    // Re-render dashboard after sync to show synced data
    await renderDashboard();
    app.inert=false;
    if(window._fromEmailConfirm) {
      window._fromEmailConfirm = false;
      toast('E-mail confirmado! Bem-vindo ao GranaFlow!');
    }
  } catch(e) {
    document.getElementById('app').inert=false; console.error('App init error:',e);
    console.error('Stack:', e?.stack);
    toast('Erro ao carregar. Tente recarregar a página.', 'error');
  }
}


// Force full re-sync and re-render — called by manualSync and refresh button
async function forceSync() {
  if(!currentUser) { toast('Faça login para sincronizar.', 'warning'); return; }
  if(!isOnline)    { toast('Sem conexão com a internet.', 'warning');  return; }
  const btn = document.getElementById('btn-topbar-refresh');
  if(btn) { btn.classList.add('spinning'); btn.disabled = true; }
  try {

    await syncFromSupabase();
    await autoConfirmDueFixed();
    await syncPendingQueue();
    const view=document.querySelector('.view.active')?.id;
    const refresh={'view-extrato':renderExtrato,'view-financeiro':renderFinanceiro,'view-config':renderConfig,'view-profile':renderProfile};
    await (refresh[view]||renderDashboard)();
    await updatePendingBadge();
    toast('Dados sincronizados!');
  } catch(e) {
    console.error('forceSync error:', e);
    toast('Erro ao sincronizar: ' + (e?.message || 'verifique a conexão'), 'error');
  } finally {
    if(btn) { btn.classList.remove('spinning'); btn.disabled = false; }
  }
}

function supaRowToLocal(t) {
  return {
    id: t.id, date: t.date, due_date: t.due_date||null,
    category: t.category, type: t.type, purchase_type: t.purchase_type,
    amount: parseFloat(t.amount), description: t.description||'',
    beneficiary: t.beneficiary||null, notes: t.notes||'',
    status: t.status, installment_num: t.installment_num||1,
    total_installments: t.total_installments??1,
    group_id: t.group_id||null, created_at: new Date(t.created_at).getTime()
  };
}


function queueProfile(data){
  return DB.write([{table:'profiles',action:'profile',data:{...data,id:currentUser.id}}]);
}
async function supaUpdateProfile(name,email,avatarB64){
  await queueProfile(avatarB64===undefined?{name,email}:{avatar_b64:avatarB64});
}

// ── Session check on load ───────────────────────────────────────────────────
async function authConfirmReset() {
  authClearError();
  const password = document.getElementById('reset-password').value;
  const confirm  = document.getElementById('reset-confirm').value;
  if(password.length < 6) { authShowError('A senha deve ter pelo menos 6 caracteres.'); return; }
  if(password !== confirm) { authShowError('As senhas não coincidem.'); return; }
  const btn = document.getElementById('btn-reset');
  if(btn) { btn.disabled=true; btn.textContent='Salvando...'; }
  const { data, error } = await supa.auth.updateUser({ password });
  if(error) {
    authShowError(error.message);
    if(btn) { btn.disabled=false; btn.textContent='Salvar nova senha'; }
    return;
  }
  toast('Senha redefinida com sucesso!');
  // Sign in automatically after reset
  if(data.user) await onAuthSuccess(data.user);
}

async function checkSession() {
  // Detect password reset / email confirmation tokens in URL hash
  const hash = window.location.hash;
  if(hash && hash.includes('type=recovery')) {
    // Password reset flow — show reset form
    const { data: { session }, error } = await supa.auth.getSession();
    if(session) {
      // User is authenticated via the reset link — show reset password form
      document.getElementById('auth-login').style.display   = 'none';
      document.getElementById('auth-signup').style.display  = 'none';
      document.getElementById('auth-reset').style.display   = '';
      document.querySelectorAll('.auth-tab').forEach(t => t.style.display = 'none');
      // Clear the hash from URL without reload
      window.history.replaceState(null, '', window.location.pathname);
      return; // Stay on auth screen with reset form
    }
  }

  if(hash && (hash.includes('type=signup') || hash.includes('type=email_change'))) {
    // Email confirmation — mark flag, clear hash and proceed to session check
    window._fromEmailConfirm = true;
    window.history.replaceState(null, '', window.location.pathname);
  }

  const { data: { session } } = await supa.auth.getSession();
  if(session?.user) {
    await onAuthSuccess(session.user);
  }
  // else: auth screen stays visible (login form)
}
