import { apiUrl } from './app-bridge.js';

const KEYS = {
  SESSION: 'streamdrop_session_v1',
  LOCAL_ACCOUNTS: 'streamdrop_accounts_v1',
  GUEST_LIBRARY: 'streamdrop_guest_library_v1',
  LEGACY_WATCHLIST: 'streamdrop_watchlist_v1'
};

function emptyLibrary() {
  return { wishlist: {}, liked: {}, watched: {} };
}

function normalizeEmail(email = '') {
  return String(email).trim().toLowerCase();
}

function sanitizeLibrary(raw) {
  const lib = emptyLibrary();
  if (!raw || typeof raw !== 'object') return lib;
  for (const bucket of ['wishlist', 'liked', 'watched']) {
    if (raw[bucket] && typeof raw[bucket] === 'object' && !Array.isArray(raw[bucket])) {
      lib[bucket] = { ...raw[bucket] };
    }
  }
  return lib;
}

function mergeLibraries(a, b) {
  const left = sanitizeLibrary(a);
  const right = sanitizeLibrary(b);
  return {
    wishlist: { ...left.wishlist, ...right.wishlist },
    liked: { ...left.liked, ...right.liked },
    watched: { ...left.watched, ...right.watched }
  };
}

async function sha256Hex(str) {
  try {
    const data = new TextEncoder().encode(str);
    const hashBuf = await crypto.subtle.digest('SHA-256', data);
    return [...new Uint8Array(hashBuf)].map((b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return btoa(unescape(encodeURIComponent(str)));
  }
}

function readJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // Ignore storage quota errors
  }
}

function loadGuestLibrary() {
  const existing = readJson(KEYS.GUEST_LIBRARY, null);
  if (existing) return sanitizeLibrary(existing);

  // Migrate any previously saved legacy watchlist items cleanly
  const legacy = readJson(KEYS.LEGACY_WATCHLIST, null);
  const lib = emptyLibrary();
  if (legacy && typeof legacy === 'object') {
    lib.wishlist = { ...legacy };
  }
  writeJson(KEYS.GUEST_LIBRARY, lib);
  return lib;
}

export function createAccountManager({ onChange, showToast }) {
  let session = readJson(KEYS.SESSION, null); // { user: { email, name }, token, syncMode }
  let library = emptyLibrary();
  let syncTimer = null;

  function loadActiveLibrary() {
    if (session?.user?.email) {
      const accounts = readJson(KEYS.LOCAL_ACCOUNTS, {});
      const acc = accounts[session.user.email];
      library = acc?.library ? sanitizeLibrary(acc.library) : emptyLibrary();
    } else {
      library = emptyLibrary();
    }
  }

  function persistLocalLibrary() {
    if (!session?.user?.email) return;
    const accounts = readJson(KEYS.LOCAL_ACCOUNTS, {});
    const prev = accounts[session.user.email] || {
      email: session.user.email,
      name: session.user.name,
      pwHash: ''
    };
    accounts[session.user.email] = {
      ...prev,
      name: session.user.name,
      library,
      updatedAt: new Date().toISOString()
    };
    writeJson(KEYS.LOCAL_ACCOUNTS, accounts);
  }

  function scheduleCloudSync() {
    if (!session?.token) return;
    clearTimeout(syncTimer);
    syncTimer = setTimeout(async () => {
      try {
        await fetch(apiUrl('/api/user/library'), {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${session.token}`
          },
          cache: 'no-store',
          body: JSON.stringify({ library })
        });
      } catch {
        // Local persistence already succeeded
      }
    }, 250);
  }

  loadActiveLibrary();

  async function hydrateFromServer() {
    if (!session?.token) return;
    try {
      const res = await fetch(apiUrl('/api/auth/me'), {
        headers: { Authorization: `Bearer ${session.token}` },
        cache: 'no-store'
      });
      if (!res.ok) return;
      const data = await res.json();
      if (data.syncMode) {
        session.syncMode = data.syncMode;
        writeJson(KEYS.SESSION, session);
      }
      if (data.library) {
        library = mergeLibraries(library, data.library);
        persistLocalLibrary();
        onChange?.();
      }
    } catch {
      // Offline / unreachable — keep local copy
    }
  }

  async function signup({ name, email, password }) {
    const cleanEmail = normalizeEmail(email);
    const cleanName = String(name || '').trim() || cleanEmail.split('@')[0];
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw new Error('Please enter a valid email address.');
    }
    if (!password || password.length < 4) {
      throw new Error('Password must be at least 4 characters.');
    }

    const initialLib = emptyLibrary();
    const res = await fetch(apiUrl('/api/auth/signup'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        name: cleanName,
        email: cleanEmail,
        password,
        library: initialLib
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Could not create account (HTTP ${res.status}).`);
    }

    const accounts = readJson(KEYS.LOCAL_ACCOUNTS, {});
    if (data.syncMode === 'device-sync' && accounts[cleanEmail]) {
      throw new Error('This email already exists on this device. Switch to Sign In.');
    }

    const pwHash = await sha256Hex(`${cleanEmail}:${password}`);
    const mergedLib = sanitizeLibrary(data.library || initialLib);
    accounts[cleanEmail] = {
      email: cleanEmail,
      name: data.user?.name || cleanName,
      pwHash,
      library: mergedLib,
      updatedAt: new Date().toISOString()
    };
    writeJson(KEYS.LOCAL_ACCOUNTS, accounts);

    session = {
      user: { email: cleanEmail, name: data.user?.name || cleanName },
      token: data.token,
      syncMode: data.syncMode || 'device-sync'
    };
    writeJson(KEYS.SESSION, session);
    library = mergedLib;
    persistLocalLibrary();
    scheduleCloudSync();
    onChange?.();
    showToast(`Welcome to StreamDrop, ${session.user.name}!`);
    return session;
  }

  async function login({ email, password }) {
    const cleanEmail = normalizeEmail(email);
    if (!cleanEmail || !password) {
      throw new Error('Please enter your email and password.');
    }

    const accounts = readJson(KEYS.LOCAL_ACCOUNTS, {});
    const localAcc = accounts[cleanEmail];
    const pwHash = await sha256Hex(`${cleanEmail}:${password}`);

    const res = await fetch(apiUrl('/api/auth/login'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({
        email: cleanEmail,
        password,
        name: localAcc?.name || ''
      })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Invalid email or password.');
    }

    // In device-sync (stateless Vercel without KV), validate account existence & password hash locally
    if (data.syncMode === 'device-sync') {
      if (!localAcc) {
        throw new Error('No account found for this email. Switch to Create Account to sign up.');
      }
      if (localAcc.pwHash && localAcc.pwHash !== pwHash) {
        throw new Error('Incorrect password for this account.');
      }
    }

    const mergedLib = mergeLibraries(localAcc?.library, data.library);

    const displayName = data.user?.name || localAcc?.name || cleanEmail.split('@')[0];
    accounts[cleanEmail] = {
      email: cleanEmail,
      name: displayName,
      pwHash: localAcc?.pwHash || pwHash,
      library: mergedLib,
      updatedAt: new Date().toISOString()
    };
    writeJson(KEYS.LOCAL_ACCOUNTS, accounts);

    session = {
      user: { email: cleanEmail, name: displayName },
      token: data.token,
      syncMode: data.syncMode || 'device-sync'
    };
    writeJson(KEYS.SESSION, session);
    library = mergedLib;
    persistLocalLibrary();
    scheduleCloudSync();
    onChange?.();
    showToast(`Signed in as ${displayName}`);
    return session;
  }

  function logout() {
    session = null;
    localStorage.removeItem(KEYS.SESSION);
    loadActiveLibrary();
    onChange?.();
    showToast('Signed out');
  }

  function toggleItem(bucket, release) {
    if (!session?.user?.email) return false;
    if (!release || !['wishlist', 'liked', 'watched'].includes(bucket)) return false;
    const exists = Boolean(library[bucket][release.id]);
    if (exists) {
      delete library[bucket][release.id];
    } else {
      library[bucket][release.id] = {
        ...release,
        _savedAt: Date.now()
      };
    }
    persistLocalLibrary();
    scheduleCloudSync();
    onChange?.();
    return !exists;
  }

  function refreshSnapshots(liveReleases = []) {
    let changed = false;
    for (const rel of liveReleases) {
      for (const bucket of ['wishlist', 'liked', 'watched']) {
        if (library[bucket][rel.id]) {
          library[bucket][rel.id] = { ...rel, _savedAt: library[bucket][rel.id]._savedAt || Date.now() };
          changed = true;
        }
      }
    }
    if (changed) {
      persistLocalLibrary();
      scheduleCloudSync();
    }
  }

  function exportSyncCode() {
    const payload = {
      v: 1,
      user: session?.user || null,
      ids: {
        wishlist: Object.keys(library.wishlist),
        liked: Object.keys(library.liked),
        watched: Object.keys(library.watched)
      },
      library
    };
    return btoa(unescape(encodeURIComponent(JSON.stringify(payload))));
  }

  function importSyncCode(code) {
    const clean = String(code || '').trim();
    if (!clean) throw new Error('Paste a StreamDrop Sync Code first.');
    let parsed;
    try {
      parsed = JSON.parse(decodeURIComponent(escape(atob(clean))));
    } catch {
      throw new Error('Invalid StreamDrop Sync Code.');
    }
    if (!parsed || !parsed.library) {
      throw new Error('Sync Code is missing library data.');
    }
    library = mergeLibraries(library, parsed.library);
    persistLocalLibrary();
    scheduleCloudSync();
    onChange?.();
    showToast('Wishlist, Likes & Watched synced!');
  }

  function getCounts() {
    return {
      wishlist: Object.keys(library.wishlist).length,
      liked: Object.keys(library.liked).length,
      watched: Object.keys(library.watched).length
    };
  }

  return {
    getSession: () => session,
    getUser: () => session?.user || null,
    getLibrary: () => library,
    getCounts,
    has: (bucket, id) => Boolean(library[bucket]?.[id]),
    findSaved: (id) => library.wishlist[id] || library.liked[id] || library.watched[id] || null,
    toggleItem,
    refreshSnapshots,
    signup,
    login,
    logout,
    hydrateFromServer,
    exportSyncCode,
    importSyncCode
  };
}
