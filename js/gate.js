/**
 * gate.js — Gate Verifikasi Member
 * 
 * Alur:
 * 1. Cek `u_uid` di localStorage.
 * 2. Kalau ada → fetch GAS 5 checkUidType → tahu tipenya.
 * 3. Kalau member → langsung masuk.
 * 4. Kalau bukan → tampilkan gate.
 * 5. Gate input kode akses → GAS 5 checkAccessCode → return UID M-xxx.
 * 6. Simpan UID + set class member.
 * 
 * Perubahan dari Fase 1:
 * - Hapus 6 digit WA
 * - Ganti ke kode akses
 * - Pertanyaan dari GAS 5 getGateQuestion
 * 
 * DEPENDENSI: config.js (UM_CONFIG)
 */

// ==========================================
// CEK STATUS GATE SAAT LOAD — SELALU VALIDASI
// ==========================================
async function checkGateStatus() {
  const uUid = localStorage.getItem('u_uid') || '';
  const sessionToken = localStorage.getItem('umbrella_session_token') || '';
  
  // Boot loading tampil, gate & content hidden
  const bootLoading = document.getElementById('boot-loading');
  const gateEl = document.getElementById('internalGate');
  const mainContent = document.getElementById('mainContent');
  const menuFloat = document.querySelector('.menu-float');
  
  if (bootLoading) bootLoading.classList.remove('hidden');
  if (gateEl) gateEl.classList.remove('open');
  if (mainContent) mainContent.style.display = 'none';
  if (menuFloat) menuFloat.style.display = 'none';
  
  // Bersihkan state rusak
  if (uUid && !sessionToken) {
    localStorage.removeItem('u_uid');
    localStorage.removeItem('u_class');
  }
  
  const hasToken = !!(uUid && uUid.startsWith('M-') && sessionToken);
  
  // ═══════════════════════════════════════════════════════════
  // FIRE PARALEL — SEMUA dari t=0
  // ═══════════════════════════════════════════════════════════
  
  // 1. Auth config (preload dari <head> atau fetch)
  const authConfigPromise = (typeof getAuthConfig === 'function')
    ? getAuthConfig().catch(() => null)
    : Promise.resolve(null);
  
  // 2. Gate question (dari preload)
  const questionPromise = (async () => {
    if (window.__preloadGateQuestionPromise) {
      const preload = await window.__preloadGateQuestionPromise;
      window.__preloadGateQuestionPromise = null;
      if (preload && preload.question) {
        const label = document.getElementById('gateQuestion');
        if (label) label.textContent = preload.question;
        return preload;
      }
    }
    if (typeof window.API !== 'undefined' && window.API.getGateQuestion) {
      try {
        const d = await window.API.getGateQuestion();
        const label = document.getElementById('gateQuestion');
        if (label) label.textContent = (d.success && d.question) ? d.question : 'Masukkan Kode Akses';
        return d;
      } catch(e) {
        const label = document.getElementById('gateQuestion');
        if (label) label.textContent = 'Masukkan Kode Akses';
        return null;
      }
    }
    return null;
  })();
  
  // 3. Event availability
  const eventPromise = (typeof checkEventAvailability === 'function')
    ? checkEventAvailability()
    : Promise.resolve();
  
  // 4. Preload content (kas, crysta)
  const preloadPromise = (async () => {
    try { if (window.preloadAllData) await window.preloadAllData(); } catch(e) {}
    try { if (window.preloadCrystaSilent) await window.preloadCrystaSilent(); } catch(e) {}
  })();
  
  // ═══════════════════════════════════════════════════════════
  // TANPA TOKEN → gate setelah question ready (tidak perlu validasi)
  // ═══════════════════════════════════════════════════════════
  if (!hasToken) {
    await questionPromise;
    showGate();
    
    // Background: preload tetap jalan
    Promise.allSettled([authConfigPromise, eventPromise, preloadPromise]).then(() => {
      if (typeof buildMenu === 'function') {
        const mp = document.querySelector('.menu-panel ul');
        if (!mp || mp.children.length === 0) buildMenu();
      }
    });
    return false;
  }
  
  // ═══════════════════════════════════════════════════════════
  // ADA TOKEN → VALIDASI SEGERA SETELAH authConfig resolve
  // ═══════════════════════════════════════════════════════════
  
  // Timeout fallback 15 detik
  const timeoutId = setTimeout(() => {
    console.warn('⚠️ Validasi timeout > 15s, fallback ke gate');
    showGate();
  }, 15000);
  
  try {
    // Tunggu authConfig (biasanya ~200ms karena preload)
    const config = await authConfigPromise;
    
    if (!config) {
      // Auth config gagal → gate
      clearTimeout(timeoutId);
      await questionPromise;
      showGate();
      return false;
    }
    
    // authConfig ready → validasi SEGERA (tidak tunggu preload lain)
    console.log('⚡ authConfig ready, validasi dimulai');
    
    const validateResult = await window.authFetch('validateGuestSession', 
      { uid: uUid, token: sessionToken }
    ).catch((e) => {
      console.warn('Validasi error:', e.message);
      return null;
    });
    
    clearTimeout(timeoutId);
    
    if (validateResult && validateResult.valid && validateResult.uid === uUid) {
      // ✅ VALID → content tampil SEGERA
      console.log('✅ Token valid → content tampil');
      hideGate();
      window.umbrellaGateVerified = true;
      document.dispatchEvent(new CustomEvent('umbrella-gate-verified'));
      
      // Background: preload content (tidak block)
      Promise.allSettled([questionPromise, eventPromise, preloadPromise]).then(() => {
        if (typeof buildMenu === 'function') {
          const mp = document.querySelector('.menu-panel ul');
          if (!mp || mp.children.length === 0) buildMenu();
        }
      });
      
      return true;
    } else {
      // ❌ INVALID → clear + gate
      console.log('❌ Token invalid → gate');
      localStorage.removeItem('u_uid');
      localStorage.removeItem('umbrella_session_token');
      
      // Question kemungkinan sudah ready (dari preload, fire paralel)
      await questionPromise;
      showGate();
      
      Promise.allSettled([eventPromise, preloadPromise]).then(() => {
        if (typeof buildMenu === 'function') {
          const mp = document.querySelector('.menu-panel ul');
          if (!mp || mp.children.length === 0) buildMenu();
        }
      });
      
      return false;
    }
  } catch(e) {
    clearTimeout(timeoutId);
    console.warn('⚠️ Validasi exception:', e.message);
    await questionPromise;
    showGate();
    return false;
  }
}

// ==========================================
// LOAD PERTANYAAN GATE
// ==========================================
async function loadGateQuestion() {
  try {
    const data = await window.authGet('getGateQuestion');
    const label = document.getElementById('gateQuestion');
    if (label) {
      label.textContent = (data.success && data.question) ? data.question : 'Masukkan Kode Akses';
    }
  } catch(e) {
    const label = document.getElementById('gateQuestion');
    if (label) label.textContent = 'Masukkan Kode Akses';
  }
}

// ==========================================
// VERIFIKASI BACKGROUND (Tiap 5 Menit + Balik Tab)
// ==========================================
async function verifyMemberBackground() {
  const uUid = localStorage.getItem('u_uid') || '';
  if (!uUid || !uUid.startsWith('M-')) return;
  
  const lastCheck = parseInt(sessionStorage.getItem('u_last_verify') || '0');
  if (Date.now() - lastCheck < 5 * 60 * 1000) return;
  
  try {
    const token = localStorage.getItem('umbrella_session_token') || '';
    const data = await window.authFetch('validateGuestSession', { uid: uUid, token });
    sessionStorage.setItem('u_last_verify', Date.now().toString());
    
    if (data.valid && data.uid === uUid) {
      console.log('✅ Background: masih valid');
    } else {
      localStorage.removeItem('u_uid');
      localStorage.removeItem('umbrella_session_token');
      sessionStorage.removeItem('u_last_verify');
      await loadGateQuestion();
      showGate();
      setTimeout(() => location.reload(), 1500);
    }
  } catch(e) {
    console.warn('⚠️ Background check gagal (jaringan):', e);
  }
}

// Panggil saat balik ke tab
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    verifyMemberBackground();
  }
});

// Panggil saat window focus (PC)
window.addEventListener('focus', () => {
  verifyMemberBackground();
});

// ==========================================
// TAMPILKAN GATE
// ==========================================
function showGate() {
  const gate = document.getElementById('internalGate');
  const mainContent = document.getElementById('mainContent');
  const menuFloat = document.querySelector('.menu-float');
  const bootLoading = document.getElementById('boot-loading');   // ← TAMBAH
  
  // Sembunyikan boot loading (gate siap tampil)
  if (bootLoading) bootLoading.classList.add('hidden');         // ← TAMBAH
  
  if (gate) {
    gate.style.display = '';
    gate.classList.add('open');
  }
  if (mainContent) mainContent.style.display = 'none';
  if (menuFloat) menuFloat.style.display = 'none';
}

// ==========================================
// SEMBUNYIKAN GATE
// ==========================================
// 🎯 Flag untuk mencegah cascade (hideGate cukup sekali per sesi)
let __gateHiddenOnce = false;

function hideGate() {
  const gate = document.getElementById('internalGate');
  const mainContent = document.getElementById('mainContent');
  const menuFloat = document.querySelector('.menu-float');
  const bootLoading = document.getElementById('boot-loading');   // ← TAMBAH
  
  // Sembunyikan boot loading
  if (bootLoading) bootLoading.classList.add('hidden');         // ← TAMBAH
  
  // Guard: skip jika sudah pernah hide (cegah cascade)
  if (__gateHiddenOnce) {
    if (gate) {
      gate.classList.remove('open');
      gate.style.display = 'none';
    }
    if (mainContent) mainContent.style.display = 'flex';
    if (menuFloat) menuFloat.style.display = 'flex';
    return;
  }
  __gateHiddenOnce = true;
  
  if (gate) {
    gate.classList.remove('open');
    gate.style.display = 'none';
  }
  if (mainContent) mainContent.style.display = 'flex';
  if (menuFloat) menuFloat.style.display = 'flex';
  
  document.body.classList.remove('gate-active');
  
  if (typeof buildMenu === 'function') {
    buildMenu();
  }
}

// ==========================================
// RATE LIMIT GATE
// ==========================================
const GATE_LOCKOUT_KEY = 'umbrella_gate_lockout';
const GATE_FAIL_KEY = 'umbrella_gate_fails';
const GATE_MAX_FAILS = 5;
const GATE_LOCKOUT_MS = 10 * 60 * 1000;  // 10 menit

function checkGateLockout() {
  const lockoutUntil = parseInt(localStorage.getItem(GATE_LOCKOUT_KEY) || '0');
  if (Date.now() < lockoutUntil) {
    const sisaMs = lockoutUntil - Date.now();
    const sisaMenit = Math.ceil(sisaMs / 60000);
    return { locked: true, sisaMenit };
  }
  return { locked: false };
}

function recordGateFail() {
  const fails = parseInt(localStorage.getItem(GATE_FAIL_KEY) || '0') + 1;
  localStorage.setItem(GATE_FAIL_KEY, fails.toString());
  
  if (fails >= GATE_MAX_FAILS) {
    localStorage.setItem(GATE_LOCKOUT_KEY, (Date.now() + GATE_LOCKOUT_MS).toString());
    localStorage.setItem(GATE_FAIL_KEY, '0');
    return { locked: true, sisaMenit: Math.ceil(GATE_LOCKOUT_MS / 60000) };
  }
  return { locked: false, remaining: GATE_MAX_FAILS - fails };
}

function recordGateSuccess() {
  localStorage.removeItem(GATE_FAIL_KEY);
  localStorage.removeItem(GATE_LOCKOUT_KEY);
}

// ==========================================
// SUBMIT KODE AKSES
// ==========================================
async function submitGate() {
  const lockout = checkGateLockout();
  if (lockout.locked) {
    showGateMessage(`Terlalu banyak percobaan. Coba lagi dalam ${lockout.sisaMenit} menit.`, true);
    return;
  }
  
  const input = document.getElementById('gateCodeInput');
  const messageEl = document.getElementById('gateMessage');
  const btn = document.getElementById('gateSubmitBtn');
  
  if (!input || !messageEl || !btn) return;
  
  const code = input.value.trim();
  
  if (!code || code.length < 3) {
    showGateMessage('Masukkan kode akses (minimal 3 karakter)', true);
    return;
  }
  
  btn.disabled = true;
  btn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> MEMVERIFIKASI...';
  showGateMessage('');
  
  console.log('📡 Verifikasi kode akses:', code);
  
  try {
    const data = await window.authFetch('checkAccessCode', { 
        code: code, 
        userAgent: (navigator.userAgent || '').substring(0, 100)
    }, { isWrite: true });
    
    console.log('📡 Response:', data);
    
  if (data.success) {
    saveMemberIdentity(data.uid);
    sessionStorage.setItem('u_last_verify', Date.now().toString()); 
    
    if (data.sessionToken) {
      localStorage.setItem('umbrella_session_token', data.sessionToken);
      console.log('🔑 Session token tersimpan');
    }
    
    showGateMessage('✅ Verifikasi berhasil!', false, true);
    
    // 🎯 PRELOAD: Dispatch event agar modul lain bisa warm-up cache
    window.umbrellaGateVerified = true;
    document.dispatchEvent(new CustomEvent('umbrella-gate-verified'));
    console.log('📢 Event umbrella-gate-verified dispatched');
    
    setTimeout(() => {
      hideGate();
      if (typeof navigateToPage === 'function') {
        navigateToPage('laporan');
      }
    }, 800);
  } else {
      // BARU: hitung gagal
      const fail = recordGateFail();
      
      if (fail.locked) {
        showGateMessage(`Terlalu banyak percobaan. Coba lagi dalam ${fail.sisaMenit} menit.`, true);
      } else {
        showGateMessage(data.message || 'Kode akses salah', true);
      }
      
      btn.disabled = false;
      btn.innerHTML = '<i class="fas fa-shield-alt"></i> VERIFIKASI';
    }
    
  } catch (e) {
    console.error('❌ Error submit gate:', e);
    showGateMessage(getFriendlyErrorMessage(e, 'Koneksi gagal. Coba lagi.'), true);
    btn.disabled = false;
    btn.innerHTML = '<i class="fas fa-shield-alt"></i> VERIFIKASI';
  }
}

// ==========================================
// SIMPAN IDENTITY MEMBER
// ==========================================
function saveMemberIdentity(uid) {
  // Update UID ke M-xxx dari GAS
  localStorage.setItem('u_uid', uid);
  
  // Update window.myUID (untuk sesi ini)
  if (typeof window !== 'undefined') {
    window.myUID = uid;
  }
  
  // 🎯 Pertahankan u_ign yang sudah ada — jangan dikosongkan
  const existingIgn = localStorage.getItem('u_ign') || '';
  if (typeof window !== 'undefined') {
    window.myIGN = existingIgn;
  }
  
  console.log('✅ Member identity tersimpan:', uid);
  console.log(existingIgn 
    ? 'ℹ️ IGN dilanjutkan: ' + existingIgn 
    : 'ℹ️ IGN kosong — user isi di web publik');
}

// ==========================================
// TAMPILKAN PESAN
// ==========================================
function showGateMessage(msg, isError = false, isSuccess = false) {
  const el = document.getElementById('gateMessage');
  if (!el) return;
  
  el.innerText = msg || '';
  el.classList.remove('error', 'success');
  
  if (isError) el.classList.add('error');
  if (isSuccess) el.classList.add('success');
}

// ==========================================
// INIT SAAT LOAD
// ==========================================
document.addEventListener('DOMContentLoaded', function() {
  console.log('🚪 Gate check dimulai...');
  checkGateStatus();
});

// ==========================================
// ENTER KEY HANDLER
// ==========================================
document.addEventListener('DOMContentLoaded', function() {
  const input = document.getElementById('gateCodeInput');
  if (input) {
    input.addEventListener('keypress', function(e) {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitGate();
      }
    });
  }
});

// ==========================================
// EXPOSE
// ==========================================
window.submitGate = submitGate;
window.checkGateStatus = checkGateStatus;
window.loadGateQuestion = loadGateQuestion;
