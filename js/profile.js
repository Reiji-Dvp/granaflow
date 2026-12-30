'use strict';
async function renderProfile() {
  setTimeout(() => initBrandColor(), 30);
  const userName  = await DB.getSetting('user_name','Usuário');
  const email     = await DB.getSetting('user_email','');
  const theme     = localStorage.getItem('gf_theme')||'light';
  const avatar    = await DB.getSetting('user_avatar','');

  // Avatar: photo if set, else initials
  const ini = initials(userName), aColor = strColor(userName);
  ['profile-avatar-lg','user-avatar'].forEach(id=>{
    const el=document.getElementById(id); if(!el) return;
    if(avatar) {
      el.textContent='';
      el.style.backgroundImage=`url(${avatar})`;
      el.style.backgroundSize='cover';
      el.style.backgroundPosition='center';
    } else {
      el.textContent=ini;
      el.style.backgroundImage='';
      el.style.background=`linear-gradient(135deg,${aColor},var(--petrol-mid))`;
    }
  });

  document.getElementById('user-display-name').textContent = userName;
  document.getElementById('profile-name').textContent = userName;
  document.getElementById('profile-sub').textContent = currentUser?.created_at?'Membro desde '+new Date(currentUser.created_at).getFullYear():'Perfil pessoal';

  // Pre-fill form fields
  const nameEl  = document.getElementById('prof-name');
  const emailEl = document.getElementById('prof-email');
  if(nameEl)  nameEl.value  = userName;
  if(emailEl) emailEl.value = email;

  // Show/hide remove avatar button
  const removeBtn = document.getElementById('btn-remove-avatar');
  if(removeBtn) removeBtn.style.display = avatar ? 'inline-flex' : 'none';

  // Theme pref buttons
  document.getElementById('pref-light')?.classList.toggle('active', theme==='light');
  document.getElementById('pref-dark')?.classList.toggle('active', theme==='dark');

  // Retention
  const retEl = document.getElementById('pref-retention');
  if(retEl) retEl.textContent = 'Sem exclusão automática no app';
}

// ─── AVATAR UPLOAD ───────────────────────────────────────────────────────────
async function handleAvatarUpload(input) {
  const file = input.files[0];
  if(!file) return;
  if(file.size > 2*1024*1024){ toast('Foto muito grande. Máximo 2MB.','error'); return; }
  const reader = new FileReader();
  reader.onload = async e => {
    const b64 = e.target.result;
    await DB.setSetting('user_avatar', b64);
    applyAvatar(b64);
    await supaUpdateProfile(
      document.getElementById('prof-name')?.value || '',
      document.getElementById('prof-email')?.value || '',
      b64
    );
    toast('Foto atualizada!');
  };
  reader.readAsDataURL(file);
  input.value = '';
}

function applyAvatar(b64) {
  const el = document.getElementById('profile-avatar-lg');
  const sbEl = document.getElementById('user-avatar');
  if(el) {
    if(b64) {
      el.style.backgroundImage = `url(${b64})`;
      el.style.backgroundSize = 'cover';
      el.style.backgroundPosition = 'center';
      el.textContent = '';
    } else {
      el.style.backgroundImage = '';
      el.style.backgroundSize = '';
    }
  }
  if(sbEl) {
    if(b64) {
      sbEl.style.backgroundImage = `url(${b64})`;
      sbEl.style.backgroundSize = 'cover';
      sbEl.style.backgroundPosition = 'center';
      sbEl.textContent = '';
    } else {
      sbEl.style.backgroundImage = '';
      sbEl.style.backgroundSize = '';
    }
  }
  const removeBtn = document.getElementById('btn-remove-avatar');
  if(removeBtn) removeBtn.style.display = b64 ? 'inline-flex' : 'none';
}

async function removeAvatar() {
  await DB.setSetting('user_avatar', '');
  await queueProfile({avatar_b64:null});
  // Re-apply initials
  const name = await DB.getSetting('user_name','Usuário');
  const ini = initials(name), aColor = strColor(name);
  ['profile-avatar-lg','user-avatar'].forEach(id => {
    const el = document.getElementById(id); if(!el) return;
    el.textContent = ini;
    el.style.background = `linear-gradient(135deg,${aColor},var(--petrol-mid))`;
    el.style.backgroundImage = '';
    el.style.backgroundSize = '';
  });
  document.getElementById('btn-remove-avatar').style.display = 'none';
  toast('Foto removida.');
}

async function saveProfileInfo() {
  const name  = document.getElementById('prof-name')?.value.trim();
  const email = document.getElementById('prof-email')?.value.trim();
  if(!name){toast('Informe seu nome.','error');return;}
  await DB.setSetting('user_name', name);
  await DB.setSetting('user_email', email);
  // Update avatar & sidebar immediately
  const ini=initials(name),aColor=strColor(name);
  ['profile-avatar-lg','user-avatar'].forEach(id=>{
    const el=document.getElementById(id); if(!el) return;
    el.textContent=ini;
    el.style.background=`linear-gradient(135deg,${aColor},var(--petrol-mid))`;
  });
  document.getElementById('user-display-name').textContent=name;
  document.getElementById('profile-name').textContent=name;
  await supaUpdateProfile(name, email);
  const tbChip = document.getElementById('topbar-username');
  if(tbChip) tbChip.textContent = name;
  toast('Perfil atualizado!');
}

async function savePassword() {
  const oldPw  = document.getElementById('prof-pw-old')?.value;
  const newPw  = document.getElementById('prof-pw-new')?.value;
  const confPw = document.getElementById('prof-pw-confirm')?.value;
  if(!oldPw || !newPw || newPw.length<6){toast('Informe a senha atual e uma nova senha com pelo menos 6 caracteres.','error');return}
  if(newPw!==confPw){toast('Senhas não coincidem.','error');return}
  if(!currentUser||!isOnline){toast('Conecte-se para atualizar a senha.','error');return}
  const {error}=await supa.auth.updateUser({current_password:oldPw,password:newPw});
  if(error){toast('A senha não foi alterada. Verifique a senha atual e os requisitos do Supabase.','error');return}
  ['prof-pw-old','prof-pw-new','prof-pw-confirm'].forEach(id=>{ const el=document.getElementById(id); if(el) el.value=''; });
  toast('Senha atualizada!');
}

function setThemePref(theme, btn, persist=true) {
  document.documentElement.setAttribute('data-theme', theme);
  localStorage.setItem('gf_theme', theme);
  document.getElementById('pref-light')?.classList.toggle('active', theme==='light');
  document.getElementById('pref-dark')?.classList.toggle('active', theme==='dark');
  document.getElementById('ud-light')?.classList.toggle('active', theme==='light');
  document.getElementById('ud-dark')?.classList.toggle('active', theme==='dark');
  if(persist) preference('theme',theme);
}

