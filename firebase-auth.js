import { initializeApp, getApps, getApp } from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  FacebookAuthProvider,
  GithubAuthProvider,
  OAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  updateProfile,
  sendPasswordResetEmail,
  signOut,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-auth.js';
import {
  getFirestore,
  doc,
  getDoc,
  getDocFromServer,
  setDoc,
  updateDoc,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.4.0/firebase-firestore.js';

const OperationType = Object.freeze({
  CREATE: 'create',
  UPDATE: 'update',
  DELETE: 'delete',
  LIST: 'list',
  GET: 'get',
  WRITE: 'write',
});

let firebaseApp = null;
let auth = null;
let db = null;
let firebaseReady = false;
let currentAuthUser = null;
let pendingRole = 'htx';

const PROVIDER_LABELS = {
  google: 'Google',
  facebook: 'Facebook',
  github: 'GitHub',
  microsoft: 'Microsoft',
};

const VALID_PROVIDERS = new Set([
  'google.com',
  'facebook.com',
  'github.com',
  'microsoft.com',
  'password',
]);

function handleFirestoreError(error, operationType, path) {
  const errInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth?.currentUser?.uid ?? null,
      email: auth?.currentUser?.email ?? null,
      emailVerified: auth?.currentUser?.emailVerified ?? null,
      isAnonymous: auth?.currentUser?.isAnonymous ?? null,
      tenantId: auth?.currentUser?.tenantId ?? null,
      providerInfo: (auth?.currentUser?.providerData || []).map((p) => ({
        providerId: p.providerId,
        email: p.email,
      })),
    },
    operationType,
    path,
  };
  console.error('Firestore Error:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  if (!db) return;
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

async function initFirebaseClient() {
  try {
    const res = await fetch('./firebase-applet-config.json', { cache: 'no-store' });
    if (!res.ok) throw new Error('Không tải được cấu hình Firebase.');
    const cfg = await res.json();

    firebaseApp = getApps().length ? getApp() : initializeApp(cfg);
    auth = getAuth(firebaseApp);
    db = getFirestore(firebaseApp, cfg.firestoreDatabaseId);
    firebaseReady = true;

    testConnection();

    onAuthStateChanged(auth, (user) => {
      currentAuthUser = user || null;
      updateUserChip(currentAuthUser);
    });
  } catch (err) {
    console.error('Firebase init failed:', err);
  }
}

function updateUserChip(user) {
  const chip = document.getElementById('userAccountChip');
  const nameEl = document.getElementById('userAccountName');
  const avatarEl = document.getElementById('userAccountAvatar');
  if (!chip || !nameEl) return;

  if (!user) {
    chip.hidden = true;
    nameEl.textContent = '';
    if (avatarEl) {
      avatarEl.hidden = true;
      avatarEl.removeAttribute('src');
    }
    return;
  }

  const label = (user.displayName || user.email || 'Tài khoản').slice(0, 36);
  nameEl.textContent = label;
  if (avatarEl) {
    if (user.photoURL) {
      avatarEl.src = user.photoURL;
      avatarEl.alt = label;
      avatarEl.hidden = false;
    } else {
      avatarEl.hidden = true;
    }
  }
  chip.hidden = false;
}

function showAuthError(msg) {
  const errG = document.getElementById('htxErrGeneral');
  if (errG) {
    errG.textContent = msg;
    errG.hidden = false;
  }
  if (typeof window.showToast === 'function') {
    window.showToast(msg);
  }
}

function setSocialButtonsBusy(busy, activeProvider) {
  document.querySelectorAll('[data-social-provider]').forEach((btn) => {
    btn.disabled = busy;
    btn.classList.toggle('is-loading', busy && btn.getAttribute('data-social-provider') === activeProvider);
  });
}

function normalizeProviderId(user) {
  const raw = user?.providerData?.[0]?.providerId || 'password';
  return VALID_PROVIDERS.has(raw) ? raw : 'other';
}

function sanitizeDisplayName(user) {
  const raw = (user?.displayName || user?.email?.split('@')[0] || 'Thành viên AgriTrace').trim();
  return raw.slice(0, 120) || 'Thành viên AgriTrace';
}

async function syncUserProfile(user) {
  if (!db || !user?.uid) return;
  const uid = user.uid;
  const profilePath = `users/${uid}/private/profile`;
  const profileRef = doc(db, 'users', uid, 'private', 'profile');

  const baseData = {
    displayName: sanitizeDisplayName(user),
    provider: normalizeProviderId(user),
    updatedAt: serverTimestamp(),
  };
  if (user.email && user.email.length <= 254) {
    baseData.email = user.email;
  }
  if (user.photoURL && user.photoURL.length <= 500) {
    baseData.photoURL = user.photoURL;
  }

  let existingSnap;
  try {
    existingSnap = await getDoc(profileRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, profilePath);
  }

  try {
    if (!existingSnap.exists()) {
      await setDoc(profileRef, {
        uid,
        ...baseData,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(profileRef, baseData);
    }
  } catch (err) {
    handleFirestoreError(err, existingSnap.exists() ? OperationType.UPDATE : OperationType.CREATE, profilePath);
  }
}

function enterAppAfterAuth(user, role = 'htx') {
  const loginEl = document.getElementById('loginScreen');
  const appEl = document.getElementById('appContainer');
  if (loginEl) loginEl.style.display = 'none';
  if (appEl) appEl.style.display = 'block';

  updateUserChip(user);

  if (role === 'farmer' && typeof window.activateFarmerKioskMode === 'function') {
    window.activateFarmerKioskMode();
  } else if (typeof window.activateHtxMode === 'function') {
    window.activateHtxMode();
  }

  const name = sanitizeDisplayName(user);
  if (typeof window.showToast === 'function') {
    window.showToast(`Đăng nhập thành công. Xin chào, ${name}!`);
  }
}

function mapFirebaseAuthError(err, providerKey) {
  const code = err?.code || '';
  const providerName = PROVIDER_LABELS[providerKey] || providerKey || 'tài khoản';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Bạn đã đóng cửa sổ đăng nhập trước khi hoàn tất.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Trình duyệt đã chặn cửa sổ đăng nhập. Vui lòng cho phép popup rồi thử lại.';
  }
  if (code === 'auth/operation-not-allowed') {
    return `Đăng nhập bằng ${providerName} chưa được bật trong Firebase Console. Hãy bật nhà cung cấp ${providerName} tại mục Authentication → Sign-in method (dự án fourth-seer-7xq1s).`;
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'Email này đã được đăng ký bằng phương thức đăng nhập khác. Hãy chọn đúng nút bạn đã dùng trước đó.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'Tên miền GitHub Pages chưa được cấp phép trong Firebase. Bạn bấm nút "Vào nhanh Quản trị HTX (Dùng thử)" bên dưới hoặc đăng nhập admin / 123456 để vào ngay, không cần cài đặt thêm.';
  }
  if (code === 'auth/invalid-email') {
    return 'Địa chỉ email không hợp lệ.';
  }
  if (code === 'auth/weak-password') {
    return 'Mật khẩu quá yếu. Vui lòng nhập ít nhất 6 ký tự.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'Email này đã được đăng ký. Hãy chuyển sang chế độ Đăng nhập.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Email hoặc mật khẩu không đúng.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Bạn thử quá nhiều lần. Vui lòng đợi ít phút rồi thử lại.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Lỗi kết nối mạng. Vui lòng kiểm tra Internet rồi thử lại.';
  }
  return `Không thể đăng nhập bằng ${providerName}. (${code || err?.message || 'Lỗi không xác định'})`;
}

function createProvider(providerKey) {
  if (providerKey === 'google') {
    const p = new GoogleAuthProvider();
    p.setCustomParameters({ prompt: 'select_account' });
    return p;
  }
  if (providerKey === 'facebook') {
    const p = new FacebookAuthProvider();
    p.addScope('email');
    return p;
  }
  if (providerKey === 'github') {
    return new GithubAuthProvider();
  }
  if (providerKey === 'microsoft') {
    const p = new OAuthProvider('microsoft.com');
    p.setCustomParameters({ prompt: 'select_account' });
    return p;
  }
  return null;
}

window.signInWithSocial = async function (providerKey, role = 'htx') {
  if (typeof window.clearLoginErrors === 'function') window.clearLoginErrors();
  if (!firebaseReady || !auth) {
    showAuthError('Hệ thống đăng nhập đang khởi tạo, vui lòng thử lại sau vài giây.');
    return;
  }
  const provider = createProvider(providerKey);
  if (!provider) {
    showAuthError('Phương thức đăng nhập này chưa được hỗ trợ.');
    return;
  }

  pendingRole = role === 'farmer' ? 'farmer' : 'htx';
  setSocialButtonsBusy(true, providerKey);
  try {
    const result = await signInWithPopup(auth, provider);
    const user = result.user;
    try {
      await syncUserProfile(user);
    } catch (_profileErr) {
      // Non-blocking: allow entering app even if profile sync logs a rule warning
    }
    enterAppAfterAuth(user, pendingRole);
  } catch (err) {
    console.warn('Social sign-in failed:', err);
    showAuthError(mapFirebaseAuthError(err, providerKey));
  } finally {
    setSocialButtonsBusy(false, null);
  }
};

window.signInWithEmailFirebase = async function (email, password, isRegister = false) {
  if (!firebaseReady || !auth) {
    showAuthError('Hệ thống đăng nhập đang khởi tạo, vui lòng thử lại sau vài giây.');
    return false;
  }
  try {
    let cred;
    if (isRegister) {
      cred = await createUserWithEmailAndPassword(auth, email, password);
      const guessedName = email.split('@')[0].slice(0, 60);
      if (guessedName) {
        try {
          await updateProfile(cred.user, { displayName: guessedName });
        } catch (_e) {
          // Optional
        }
      }
    } else {
      cred = await signInWithEmailAndPassword(auth, email, password);
    }
    try {
      await syncUserProfile(cred.user);
    } catch (_profileErr) {
      // Non-blocking
    }
    enterAppAfterAuth(cred.user, 'htx');
    return true;
  } catch (err) {
    showAuthError(mapFirebaseAuthError(err, 'email'));
    return false;
  }
};

window.sendResetPasswordFirebase = async function (email) {
  if (!firebaseReady || !auth) return { ok: false, msg: 'Hệ thống đang khởi tạo.' };
  try {
    await sendPasswordResetEmail(auth, email);
    return { ok: true, msg: `Đã gửi email đặt lại mật khẩu tới ${email}.` };
  } catch (err) {
    return { ok: false, msg: mapFirebaseAuthError(err, 'email') };
  }
};

window.firebaseLogoutUser = async function () {
  if (!auth) return;
  try {
    await signOut(auth);
  } catch (_e) {
    // Ignore sign-out errors
  }
  updateUserChip(null);
};

window.getFirebaseCurrentUser = function () {
  return currentAuthUser;
};

initFirebaseClient();
