import {
  CLIENT_PLATFORMS,
  CLIENT_PLATFORM_MAP,
  CLIENT_GENRES,
  CLIENT_GENRE_MAP,
  LANGUAGE_LABELS,
  launchOttOffer,
  triggerNativeAppUri
} from './platforms.js';
import { createShareController } from './share.js';
import {
  apiUrl,
  getAppEnvironment,
  getSavedApiBase,
  setSavedApiBase
} from './app-bridge.js';
import { createAccountManager } from './account.js';

const STORAGE_KEYS = {
  DIRECT_APP: 'streamdrop_direct_app_v2',
  TMDB_KEY: 'streamdrop_tmdb_key_v1'
};

const state = {
  releases: [],
  feedMeta: null,
  loading: true,
  error: null,
  // URL-synced filters
  view: 'grid', // 'grid' | 'timeline'
  lang: 'all', // 'all' | 'te' | 'en' | 'hi'
  platforms: new Set(), // empty = all platforms
  genres: new Set(), // empty = all genres (supports anime, romcom, action, etc.)
  type: 'all', // 'all' | 'movie' | 'series'
  list: 'all', // 'all' | 'wishlist' | 'liked' | 'watched'
  sort: 'famous', // 'famous' | 'release' | 'ott'
  days: 14,
  q: '',
  directApp: true, // Always ON by default
  openTitleId: null,
  // Persisted client data
  tmdbKey: localStorage.getItem(STORAGE_KEYS.TMDB_KEY) || '',
  authTab: 'login', // 'login' | 'signup'
  authPromptMessage: '',
  pendingAction: null,
  // Live all-catalog search state (fast debounced + cached)
  searchResults: [],
  searchLoading: false,
  searchQueryResolved: ''
};

const searchCache = new Map();
let searchAbortCtrl = null;

// DOM References
const els = {
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  directAppToggle: document.getElementById('direct-app-toggle'),
  directAppLabel: document.getElementById('direct-app-label'),
  watchlistBtn: document.getElementById('watchlist-btn'),
  watchlistCount: document.getElementById('watchlist-count'),
  accountBtn: document.getElementById('account-btn'),
  accountBtnLabel: document.getElementById('account-btn-label'),
  headerShareBtn: document.getElementById('header-share-btn'),
  refreshBtn: document.getElementById('refresh-btn'),
  settingsBtn: document.getElementById('settings-btn'),
  tmdbActiveDot: document.getElementById('tmdb-active-dot'),
  pwaInstallBtn: document.getElementById('pwa-install-btn'),

  istClock: document.getElementById('ist-clock'),
  twoYearChip: document.getElementById('two-year-chip'),
  feedSourceLabel: document.getElementById('feed-source-label'),
  feedStatsChip: document.getElementById('feed-stats-chip'),
  statTotal: document.getElementById('stat-total'),
  statLatest: document.getElementById('stat-latest'),
  statLatestLabel: document.getElementById('stat-latest-label'),

  platformRail: document.getElementById('platform-rail'),
  genreRail: document.getElementById('genre-rail'),
  langFilter: document.getElementById('lang-filter'),
  typeFilter: document.getElementById('type-filter'),
  libraryFilter: document.getElementById('library-filter'),
  libWishlistCount: document.getElementById('lib-wishlist-count'),
  libLikedCount: document.getElementById('lib-liked-count'),
  libWatchedCount: document.getElementById('lib-watched-count'),
  sortSelect: document.getElementById('sort-select'),
  windowSelect: document.getElementById('window-select'),
  viewGridBtn: document.getElementById('view-grid-btn'),
  viewTimelineBtn: document.getElementById('view-timeline-btn'),

  activeBar: document.getElementById('active-bar'),
  activeSummary: document.getElementById('active-summary'),
  shareFilteredBtn: document.getElementById('share-filtered-btn'),
  resetFiltersBtn: document.getElementById('reset-filters-btn'),

  container: document.getElementById('releases-container'),
  detailModal: document.getElementById('detail-modal'),
  detailContent: document.getElementById('detail-content'),
  settingsModal: document.getElementById('settings-modal'),
  installModal: document.getElementById('install-modal'),
  installNativeCtaWrap: document.getElementById('install-native-cta-wrap'),
  installTriggerBtn: document.getElementById('install-trigger-btn'),
  accountModal: document.getElementById('account-modal'),
  accountModalHeading: document.getElementById('account-modal-heading'),
  accountModalBody: document.getElementById('account-modal-body'),

  tmdbKeyInput: document.getElementById('tmdb-key-input'),
  apiBaseInput: document.getElementById('api-base-input'),
  tmdbStatusBox: document.getElementById('tmdb-status-box'),
  tmdbSaveBtn: document.getElementById('tmdb-save-btn'),
  tmdbClearBtn: document.getElementById('tmdb-clear-btn'),
  tmdbToggleVisBtn: document.getElementById('tmdb-toggle-vis-btn'),

  mobileTabBar: document.getElementById('mobile-tab-bar'),
  mobileWatchlistBadge: document.getElementById('mobile-watchlist-badge'),
  mobileAccountLabel: document.getElementById('mobile-account-label'),
  toastRegion: document.getElementById('toast-region')
};

function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function showToast(message) {
  const toast = document.createElement('div');
  toast.className = 'toast';
  toast.textContent = message;
  els.toastRegion.appendChild(toast);
  setTimeout(() => {
    toast.style.opacity = '0';
    toast.style.transition = 'opacity 180ms ease';
    setTimeout(() => toast.remove(), 200);
  }, 2600);
}

function getInitials(name = '') {
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SD';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

const account = createAccountManager({
  showToast,
  onChange() {
    updateAccountUI();
    updateLibraryBadges();
    renderAll();
    if (!els.detailModal.hidden && state.openTitleId) {
      const rel = findReleaseById(state.openTitleId);
      if (rel) renderDetailModal(rel);
    }
    if (!els.accountModal.hidden) {
      renderAccountModal();
    }
  }
});

// ============================================================================
// Account & Personal Library Actions (Wishlist, Like, Already Watched)
// ============================================================================

function updateAccountUI() {
  const user = account.getUser();
  if (user) {
    const initials = getInitials(user.name || user.email);
    els.accountBtn.classList.add('is-active');
    els.accountBtn.innerHTML = `
      <span class="avatar-dot" aria-hidden="true">${escapeHtml(initials)}</span>
      <span class="hdr-label-desktop">${escapeHtml(user.name)}</span>
    `;
    if (els.mobileAccountLabel) {
      els.mobileAccountLabel.textContent = user.name.split(' ')[0].slice(0, 9);
    }
  } else {
    els.accountBtn.classList.remove('is-active');
    els.accountBtn.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
        <circle cx="12" cy="7" r="4"></circle>
      </svg>
      <span>Sign In</span>
    `;
    if (els.mobileAccountLabel) {
      els.mobileAccountLabel.textContent = 'Sign In';
    }
  }
}

function updateLibraryBadges() {
  const counts = account.getCounts();
  els.watchlistCount.textContent = String(counts.wishlist);
  els.watchlistBtn.classList.toggle('is-active', state.list === 'wishlist');
  els.watchlistBtn.setAttribute('aria-pressed', String(state.list === 'wishlist'));

  if (els.libWishlistCount) els.libWishlistCount.textContent = String(counts.wishlist);
  if (els.libLikedCount) els.libLikedCount.textContent = String(counts.liked);
  if (els.libWatchedCount) els.libWatchedCount.textContent = String(counts.watched);

  for (const btn of els.libraryFilter.querySelectorAll('[data-list]')) {
    btn.classList.toggle('is-active', btn.dataset.list === state.list);
  }

  if (els.mobileWatchlistBadge) {
    els.mobileWatchlistBadge.textContent = String(counts.wishlist);
    els.mobileWatchlistBadge.hidden = counts.wishlist === 0;
  }
  updateMobileTabHighlight();
}

function updateMobileTabHighlight() {
  if (!els.mobileTabBar) return;
  for (const tab of els.mobileTabBar.querySelectorAll('.mobile-tab')) {
    const name = tab.dataset.tab;
    const isActive =
      (name === 'wishlist' && state.list === 'wishlist') ||
      (name === 'grid' && state.list === 'all' && state.view === 'grid') ||
      (name === 'timeline' && state.list === 'all' && state.view === 'timeline');
    tab.classList.toggle('is-active', isActive);
  }
}

function requireLoginFor(action, promptMessage) {
  if (account.getUser()) return true;
  state.pendingAction = action || null;
  openAccountModal('login', promptMessage || 'Sign in or create an account to save your Wishlist, Likes, and Already Watched titles.');
  return false;
}

function runPendingActionAfterAuth() {
  const pending = state.pendingAction;
  state.pendingAction = null;
  state.authPromptMessage = '';
  if (!pending) return;

  if (pending.type === 'bucket' && pending.bucket && pending.release) {
    handleToggleBucket(pending.bucket, pending.release);
  } else if (pending.type === 'list' && pending.list) {
    state.list = pending.list;
    applyControlsFromState();
    syncStateToURL();
    renderAll();
  }
}

function handleToggleBucket(bucket, release) {
  if (!release) return;
  const actionPrompts = {
    wishlist: `Sign in or create an account to add "${release.title}" to your Wishlist.`,
    liked: `Sign in or create an account to like "${release.title}".`,
    watched: `Sign in or create an account to mark "${release.title}" as Already Watched.`
  };
  if (!requireLoginFor({ type: 'bucket', bucket, release }, actionPrompts[bucket])) {
    return;
  }

  const added = account.toggleItem(bucket, release);
  const labels = {
    wishlist: added ? `Added "${release.title}" to Wishlist` : `Removed "${release.title}" from Wishlist`,
    liked: added ? `Liked "${release.title}"` : `Removed like on "${release.title}"`,
    watched: added
      ? `Marked "${release.title}" as Already Watched`
      : `Removed Already Watched tag on "${release.title}"`
  };
  showToast(labels[bucket]);
}

function openAccountModal(defaultTab = 'login', promptMessage = '') {
  state.authTab = defaultTab;
  state.authPromptMessage = promptMessage || '';
  renderAccountModal();
  els.accountModal.hidden = false;
  setTimeout(() => {
    const focusEl = document.getElementById(
      state.authTab === 'signup' ? 'auth-name-input' : 'auth-email-input'
    );
    focusEl?.focus();
  }, 40);
}

function closeAccountModal() {
  els.accountModal.hidden = true;
  state.authPromptMessage = '';
  state.pendingAction = null;
}

function renderAccountModal() {
  const session = account.getSession();
  const user = session?.user;
  const counts = account.getCounts();

  if (user) {
    els.accountModalHeading.textContent = 'Your StreamDrop Account';
    const syncLabel =
      session.syncMode === 'cloud-kv'
        ? 'Cloud Synced (Vercel KV)'
        : session.syncMode === 'server-file'
          ? 'Server Synced'
          : 'Synced on Device · Use Sync Code for other devices';

    els.accountModalBody.innerHTML = `
      <div class="account-profile-card">
        <div class="account-avatar-lg">${escapeHtml(getInitials(user.name || user.email))}</div>
        <div style="min-width:0;flex:1;">
          <div style="font-size:1.02rem;font-weight:700;">${escapeHtml(user.name)}</div>
          <div style="font-size:0.8rem;color:var(--text-secondary);word-break:break-all;">${escapeHtml(user.email)}</div>
          <div style="font-family:var(--font-mono);font-size:0.7rem;color:var(--accent-emerald);margin-top:3px;">${escapeHtml(syncLabel)}</div>
        </div>
      </div>

      <div class="account-stats-grid">
        <button type="button" class="account-stat-btn" data-jump-list="wishlist">
          <span class="account-stat-num">${counts.wishlist}</span>
          <span class="account-stat-label">Wishlist</span>
        </button>
        <button type="button" class="account-stat-btn" data-jump-list="liked">
          <span class="account-stat-num">${counts.liked}</span>
          <span class="account-stat-label">Liked</span>
        </button>
        <button type="button" class="account-stat-btn" data-jump-list="watched">
          <span class="account-stat-num">${counts.watched}</span>
          <span class="account-stat-label">Watched</span>
        </button>
      </div>

      <div class="sync-code-box">
        <div style="font-size:0.82rem;font-weight:700;">Transfer Wishlist, Likes &amp; Watched to Another Device</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="secondary-btn" id="copy-sync-code-btn" style="height:36px;font-size:0.8rem;">Copy Sync Code</button>
          <button type="button" class="secondary-btn" id="toggle-import-sync-btn" style="height:36px;font-size:0.8rem;">Restore Sync Code</button>
        </div>
        <div id="import-sync-wrap" hidden style="display:flex;flex-direction:column;gap:8px;margin-top:4px;">
          <textarea id="import-sync-input" class="share-message-box" rows="2" placeholder="Paste Sync Code from your other device..."></textarea>
          <button type="button" class="primary-btn" id="apply-sync-code-btn" style="height:36px;">Merge &amp; Restore</button>
        </div>
      </div>

      <div class="settings-actions">
        <button type="button" class="secondary-btn" data-close-modal="account-modal">Done</button>
        <button type="button" class="primary-btn" id="account-logout-btn">Sign Out</button>
      </div>
    `;

    for (const btn of els.accountModalBody.querySelectorAll('[data-jump-list]')) {
      btn.addEventListener('click', () => {
        state.list = btn.dataset.jumpList;
        applyControlsFromState();
        syncStateToURL();
        renderAll();
        closeAccountModal();
      });
    }

    document.getElementById('copy-sync-code-btn')?.addEventListener('click', async () => {
      const code = account.exportSyncCode();
      try {
        await navigator.clipboard.writeText(code);
        showToast('Sync Code copied — paste on your other device');
      } catch {
        showToast('Unable to copy automatically');
      }
    });

    document.getElementById('toggle-import-sync-btn')?.addEventListener('click', () => {
      const wrap = document.getElementById('import-sync-wrap');
      if (wrap) wrap.hidden = !wrap.hidden;
    });

    document.getElementById('apply-sync-code-btn')?.addEventListener('click', () => {
      const input = document.getElementById('import-sync-input');
      try {
        account.importSyncCode(input?.value || '');
        closeAccountModal();
      } catch (err) {
        showToast(err.message);
      }
    });

    document.getElementById('account-logout-btn')?.addEventListener('click', () => {
      if (state.list !== 'all') {
        state.list = 'all';
        syncStateToURL();
      }
      account.logout();
      renderAccountModal();
    });
    return;
  }

  // Logged-out Login / Create Account UI
  const defaultNote =
    'Sign in or create a free account to save your personal <strong>Wishlist</strong>, <strong>Likes</strong>, and <strong>Already Watched</strong> tags.';
  els.accountModalHeading.textContent = state.authTab === 'signup' ? 'Create StreamDrop Account' : 'Sign In to StreamDrop';
  els.accountModalBody.innerHTML = `
    <div class="auth-tabs" role="tablist">
      <button type="button" class="auth-tab ${state.authTab === 'login' ? 'is-active' : ''}" data-auth-tab="login">Sign In</button>
      <button type="button" class="auth-tab ${state.authTab === 'signup' ? 'is-active' : ''}" data-auth-tab="signup">Create Account</button>
    </div>

    <div class="settings-note" id="auth-prompt-note">
      ${state.authPromptMessage ? `<strong>Login required:</strong> ${escapeHtml(state.authPromptMessage)}` : defaultNote}
    </div>

    <form class="auth-form" id="auth-form">
      ${
        state.authTab === 'signup'
          ? `<div>
              <label class="field-label" for="auth-name-input">Name</label>
              <input type="text" id="auth-name-input" class="field-input" placeholder="e.g. Niharika" required autocomplete="name" />
            </div>`
          : ''
      }
      <div>
        <label class="field-label" for="auth-email-input">Email</label>
        <input type="email" id="auth-email-input" class="field-input" placeholder="you@example.com" required autocomplete="email" />
      </div>
      <div>
        <label class="field-label" for="auth-password-input">Password</label>
        <input type="password" id="auth-password-input" class="field-input" placeholder="At least 4 characters" minlength="4" required autocomplete="${state.authTab === 'signup' ? 'new-password' : 'current-password'}" />
      </div>
      <div class="settings-status is-err" id="auth-error-box" hidden></div>
      <button type="submit" class="primary-btn" id="auth-submit-btn" style="width:100%;height:42px;">
        ${state.authTab === 'signup' ? 'Create Account & Continue' : 'Sign In & Continue'}
      </button>
    </form>
  `;

  for (const tabBtn of els.accountModalBody.querySelectorAll('[data-auth-tab]')) {
    tabBtn.addEventListener('click', () => {
      state.authTab = tabBtn.dataset.authTab;
      renderAccountModal();
    });
  }

  document.getElementById('auth-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = document.getElementById('auth-error-box');
    const submitBtn = document.getElementById('auth-submit-btn');
    const email = document.getElementById('auth-email-input')?.value || '';
    const password = document.getElementById('auth-password-input')?.value || '';
    const name = document.getElementById('auth-name-input')?.value || '';

    errBox.hidden = true;
    submitBtn.disabled = true;
    submitBtn.textContent = state.authTab === 'signup' ? 'Creating account…' : 'Signing in…';

    try {
      if (state.authTab === 'signup') {
        await account.signup({ name, email, password });
      } else {
        await account.login({ email, password });
      }
      els.accountModal.hidden = true;
      runPendingActionAfterAuth();
    } catch (err) {
      errBox.textContent = err.message || 'Authentication failed';
      errBox.hidden = false;
      submitBtn.disabled = false;
      submitBtn.textContent = state.authTab === 'signup' ? 'Create Account & Continue' : 'Sign In & Continue';
    }
  });
}

// ============================================================================
// URL-Synced State Management
// ============================================================================

function readStateFromURL() {
  const params = new URLSearchParams(window.location.search);

  const view = params.get('view');
  state.view = view === 'timeline' ? 'timeline' : 'grid';

  const lang = params.get('lang');
  state.lang = ['te', 'en', 'hi'].includes(lang) ? lang : 'all';

  state.platforms = new Set();
  const platParam = params.get('platform');
  if (platParam && platParam !== 'all') {
    for (const p of platParam.split(',')) {
      const clean = p.trim().toLowerCase();
      if (CLIENT_PLATFORM_MAP[clean]) state.platforms.add(clean);
    }
  }

  state.genres = new Set();
  const genreParam = params.get('genre');
  if (genreParam && genreParam !== 'all') {
    for (const g of genreParam.split(',')) {
      const clean = g.trim().toLowerCase();
      if (CLIENT_GENRE_MAP[clean]) state.genres.add(clean);
    }
  }

  const type = params.get('type');
  state.type = ['movie', 'series'].includes(type) ? type : 'all';

  const listParam = params.get('list');
  if (['wishlist', 'liked', 'watched'].includes(listParam)) {
    state.list = listParam;
  } else if (params.get('watchlist') === '1') {
    state.list = 'wishlist';
  } else {
    state.list = 'all';
  }

  const sort = params.get('sort');
  state.sort = ['famous', 'release', 'ott'].includes(sort) ? sort : 'famous';

  const days = parseInt(params.get('days'), 10);
  state.days = [7, 14, 30].includes(days) ? days : 14;

  state.q = (params.get('q') || '').trim();

  // Direct App is ALWAYS enabled by default unless explicitly turned off
  const directParam = params.get('directApp');
  if (directParam === '0' || directParam === '1') {
    state.directApp = directParam === '1';
  } else {
    const saved = localStorage.getItem(STORAGE_KEYS.DIRECT_APP);
    state.directApp = saved === null ? true : saved === '1';
  }

  state.openTitleId = params.get('title') || null;
}

function syncStateToURL() {
  const params = new URLSearchParams();
  if (state.view !== 'grid') params.set('view', state.view);
  if (state.lang !== 'all') params.set('lang', state.lang);
  if (state.platforms.size > 0) params.set('platform', [...state.platforms].join(','));
  if (state.genres.size > 0) params.set('genre', [...state.genres].join(','));
  if (state.type !== 'all') params.set('type', state.type);
  if (state.list !== 'all') params.set('list', state.list);
  if (state.sort !== 'famous') params.set('sort', state.sort);
  if (state.days !== 14) params.set('days', String(state.days));
  if (state.q) params.set('q', state.q);
  // Direct App defaults to ON, so only emit param when explicitly switched OFF
  if (!state.directApp) params.set('directApp', '0');
  if (state.openTitleId) params.set('title', state.openTitleId);

  const qs = params.toString();
  const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
  window.history.replaceState(null, '', nextUrl);
}

function applyControlsFromState() {
  els.searchInput.value = state.q;
  els.searchClear.hidden = !state.q;

  els.directAppToggle.checked = state.directApp;
  els.directAppLabel.classList.toggle('is-active', state.directApp);

  els.sortSelect.value = state.sort;
  els.windowSelect.value = String(state.days);

  for (const btn of els.langFilter.querySelectorAll('[data-lang]')) {
    btn.classList.toggle('is-active', btn.dataset.lang === state.lang);
  }
  for (const btn of els.typeFilter.querySelectorAll('[data-type]')) {
    btn.classList.toggle('is-active', btn.dataset.type === state.type);
  }

  els.viewGridBtn.classList.toggle('is-active', state.view === 'grid');
  els.viewGridBtn.setAttribute('aria-pressed', String(state.view === 'grid'));
  els.viewTimelineBtn.classList.toggle('is-active', state.view === 'timeline');
  els.viewTimelineBtn.setAttribute('aria-pressed', String(state.view === 'timeline'));

  updateAccountUI();
  updateLibraryBadges();
  updateTmdbIndicators();
}

function getCurrentFilterSummary() {
  const parts = [];
  if (state.list === 'wishlist') parts.push('Wishlist');
  if (state.list === 'liked') parts.push('Liked');
  if (state.list === 'watched') parts.push('Already Watched');
  if (state.platforms.size > 0) {
    parts.push([...state.platforms].map((id) => CLIENT_PLATFORM_MAP[id]?.name || id).join(' + '));
  } else {
    parts.push('All 10 India OTTs');
  }
  if (state.genres.size > 0) {
    parts.push([...state.genres].map((id) => CLIENT_GENRE_MAP[id]?.label || id).join(' + '));
  }
  if (state.lang !== 'all') parts.push(LANGUAGE_LABELS[state.lang]);
  else parts.push('TE · EN · HI · Anime');
  if (state.type === 'movie') parts.push('Movies');
  if (state.type === 'series') parts.push('Web Series');
  if (state.sort === 'release') parts.push('By Release Date');
  if (state.sort === 'ott') parts.push('By OTT Launch (IST)');
  if (state.q) parts.push(`"${state.q}"`);
  return parts.join(' · ');
}

const shareCtrl = createShareController({
  showToast,
  getCurrentFilterSummary
});

// ============================================================================
// Live IST Clock & Live API Fetch (Cache-Control: no-store)
// ============================================================================

function updateLiveISTClock() {
  const ist = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
  const hh = ist.getUTCHours();
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const day = ist.getUTCDate();
  const mon = months[ist.getUTCMonth()];
  els.istClock.textContent = `${mon} ${day} · ${h12}:${mm} ${ampm} IST`;
}

async function fetchLiveReleases({ silent = false } = {}) {
  if (!silent) {
    state.loading = true;
    state.error = null;
    renderAll();
  }
  els.refreshBtn.classList.add('is-loading');

  try {
    const headers = {};
    if (state.tmdbKey) {
      headers['X-TMDB-Key'] = state.tmdbKey;
    }

    const endpoint = apiUrl(`/api/releases?days=${state.days}&sort=${state.sort}&_t=${Date.now()}`);
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers
    });

    if (!res.ok) {
      const errBody = await res.json().catch(() => ({}));
      throw new Error(errBody.error || `Server returned ${res.status}`);
    }

    const data = await res.json();
    state.releases = Array.isArray(data.releases) ? data.releases : [];
    state.feedMeta = data;
    state.error = null;

    account.refreshSnapshots(state.releases);

    els.feedSourceLabel.textContent = `${data.source} · Synced ${data.fetchedAt?.timeLabel || 'now'}`;
    if (data.twoYearCutoffDate && els.twoYearChip) {
      els.twoYearChip.innerHTML = `<strong>Released ≥ ${escapeHtml(data.twoYearCutoffDate.slice(0, 7))}</strong>`;
      els.twoYearChip.title = `Only movies & series released in the last 2 years (since ${data.twoYearCutoffDate}) and launched on OTT are shown. ${data.filteredOlderCount || 0} older catalog titles hidden.`;
    }
    els.statTotal.textContent = String(data.totalCount || 0);
    if (data.todayCount > 0) {
      els.statLatest.textContent = String(data.todayCount);
      els.statLatestLabel.textContent = 'today IST';
    } else {
      els.statLatest.textContent = String(data.latestDropCount || 0);
      els.statLatestLabel.textContent = 'latest day';
    }
    els.feedStatsChip.hidden = false;

    if (silent) {
      showToast(`Live feed refreshed · ${data.totalCount} recent OTT drops`);
    }
  } catch (err) {
    state.error = err.message || 'Unable to load live India OTT drops.';
    els.feedSourceLabel.textContent = 'Connection error';
  } finally {
    state.loading = false;
    els.refreshBtn.classList.remove('is-loading');
    renderAll();

    if (state.openTitleId) {
      const target = findReleaseById(state.openTitleId);
      if (target) {
        openDetailModal(target, { skipUrlSync: true });
      }
    }
  }
}

function findReleaseById(id) {
  return (
    state.releases.find((r) => r.id === id) ||
    state.searchResults.find((r) => r.id === id) ||
    account.findSaved(id) ||
    null
  );
}

async function triggerGlobalSearch(rawQuery) {
  const q = String(rawQuery || '').trim();
  if (q.length < 2 || state.list !== 'all') {
    if (searchAbortCtrl) {
      searchAbortCtrl.abort();
      searchAbortCtrl = null;
    }
    state.searchResults = [];
    state.searchLoading = false;
    state.searchQueryResolved = '';
    return;
  }

  const key = q.toLowerCase();
  if (searchCache.has(key)) {
    state.searchResults = searchCache.get(key);
    state.searchLoading = false;
    state.searchQueryResolved = q;
    renderAll();
    return;
  }

  if (searchAbortCtrl) searchAbortCtrl.abort();
  const ctrl = new AbortController();
  searchAbortCtrl = ctrl;
  state.searchLoading = true;
  renderActiveBar(getFilteredReleases().length);

  try {
    const res = await fetch(apiUrl(`/api/search?q=${encodeURIComponent(q)}`), {
      method: 'GET',
      cache: 'no-store',
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const results = Array.isArray(data.results) ? data.results : [];

    // Cap cache size cleanly at 40 queries
    if (searchCache.size >= 40) {
      const oldestKey = searchCache.keys().next().value;
      searchCache.delete(oldestKey);
    }
    searchCache.set(key, results);

    if (state.q.trim().toLowerCase() === key) {
      state.searchResults = results;
      state.searchQueryResolved = q;
      state.searchLoading = false;
      renderAll();
    }
  } catch (err) {
    if (err?.name === 'AbortError') return;
    if (state.q.trim().toLowerCase() === key) {
      state.searchLoading = false;
      renderAll();
    }
  }
}

// ============================================================================
// Filtering, Sorting & Rendering
// ============================================================================

function getFameScore(item) {
  if (typeof item.fameScore === 'number') return item.fameScore;
  const rating = Number(item.imdbScore || item.tmdbScore || 0);
  const votes = Number(item.imdbVotes || 0);
  const pop = Number(item.popularity || 0);
  const voteConf = votes > 0 ? Math.log10(votes + 1) : (pop > 0 ? Math.log10(pop * 15 + 1) : 0);
  const ratingPart = rating > 0 ? rating * 10 + rating * voteConf * 3.5 : 0;
  const popPart = pop > 0 ? Math.log10(pop + 1) * 14 : 0;
  const fameBonus = votes >= 5000 ? 18 : (votes >= 1000 ? 10 : 0);
  return Number((ratingPart + popPart + fameBonus).toFixed(2));
}

function sortReleasesList(list) {
  const copy = [...list];

  copy.sort((a, b) => {
    if (state.sort === 'famous') {
      const fameDiff = getFameScore(b) - getFameScore(a);
      if (fameDiff !== 0) return fameDiff;
      const relDiff = (b.movieReleaseTimestampMs || 0) - (a.movieReleaseTimestampMs || 0);
      if (relDiff !== 0) return relDiff;
      return (b.releaseTimestampMs || 0) - (a.releaseTimestampMs || 0);
    }

    if (state.sort === 'release') {
      const relDiff = (b.movieReleaseTimestampMs || 0) - (a.movieReleaseTimestampMs || 0);
      if (relDiff !== 0) return relDiff;
      const fameDiff = getFameScore(b) - getFameScore(a);
      if (fameDiff !== 0) return fameDiff;
      return (b.releaseTimestampMs || 0) - (a.releaseTimestampMs || 0);
    }

    // state.sort === 'ott'
    const ottDiff = (b.releaseTimestampMs || 0) - (a.releaseTimestampMs || 0);
    if (ottDiff !== 0) return ottDiff;
    const fameDiff = getFameScore(b) - getFameScore(a);
    if (fameDiff !== 0) return fameDiff;
    return (b.movieReleaseTimestampMs || 0) - (a.movieReleaseTimestampMs || 0);
  });
  return copy;
}

function getBaseDataset() {
  if (state.list === 'all') return state.releases;
  const lib = account.getLibrary();
  return Object.values(lib[state.list] || {});
}

function matchesSearchRelevance(item, qLower) {
  const title = (item.title || item.displayTitle || '').toLowerCase();
  if (title === qLower) return 3;
  if (title.startsWith(qLower)) return 2;
  if (title.includes(qLower)) return 1;
  return 0;
}

function matchesGenreFilter(rel) {
  if (state.genres.size === 0) return true;
  const tags = rel.genreTags || [];
  for (const g of state.genres) {
    if (tags.includes(g)) return true;
  }
  return false;
}

function getFilteredReleases() {
  const base = getBaseDataset();
  const qLower = state.q.toLowerCase();
  const isGlobalSearch = state.list === 'all' && qLower.length >= 2;

  const localMatches = base.filter((rel) => {
    if (state.platforms.size > 0) {
      const hasPlat = (rel.offers || []).some((o) => state.platforms.has(o.platformId));
      if (!hasPlat) return false;
    }
    if (!matchesGenreFilter(rel)) return false;
    if (state.lang !== 'all') {
      if (!(rel.languages || []).includes(state.lang)) return false;
    }
    if (state.type !== 'all' && rel.type !== state.type) {
      return false;
    }
    if (qLower) {
      const hay = [
        rel.displayTitle,
        rel.originalTitle,
        rel.synopsis,
        ...(rel.genres || []),
        ...(rel.genreTags || []),
        ...(rel.cast || []),
        ...(rel.offers || []).map((o) => o.platformName)
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  if (!isGlobalSearch) {
    return sortReleasesList(localMatches);
  }

  // Merge live drops + full-catalog search results seamlessly (deduplicated by ID & title+year)
  const seenIds = new Set();
  const seenTitleYears = new Set();
  const merged = [];

  for (const rel of localMatches) {
    seenIds.add(rel.id);
    seenTitleYears.add(`${(rel.title || '').toLowerCase()}::${rel.releaseYear || ''}`);
    merged.push(rel);
  }

  for (const rel of state.searchResults || []) {
    if (state.platforms.size > 0) {
      const hasPlat = (rel.offers || []).some((o) => state.platforms.has(o.platformId));
      if (!hasPlat) continue;
    }
    if (!matchesGenreFilter(rel)) continue;
    if (state.type !== 'all' && rel.type !== state.type) continue;

    const tyKey = `${(rel.title || '').toLowerCase()}::${rel.releaseYear || ''}`;
    if (seenIds.has(rel.id) || seenTitleYears.has(tyKey)) continue;
    seenIds.add(rel.id);
    seenTitleYears.add(tyKey);
    merged.push(rel);
  }

  // Rank search results by title match relevance first, then fame/rating, then release date
  merged.sort((a, b) => {
    const relDiff = matchesSearchRelevance(b, qLower) - matchesSearchRelevance(a, qLower);
    if (relDiff !== 0) return relDiff;
    const fameDiff = getFameScore(b) - getFameScore(a);
    if (fameDiff !== 0) return fameDiff;
    return (b.movieReleaseTimestampMs || 0) - (a.movieReleaseTimestampMs || 0);
  });

  return merged;
}

function renderPlatformRail() {
  const base = getBaseDataset();
  const counts = Object.fromEntries(CLIENT_PLATFORMS.map((p) => [p.id, 0]));

  for (const rel of base) {
    if (!matchesGenreFilter(rel)) continue;
    if (state.lang !== 'all' && !(rel.languages || []).includes(state.lang)) continue;
    if (state.type !== 'all' && rel.type !== state.type) continue;
    const seen = new Set();
    for (const offer of rel.offers || []) {
      if (!seen.has(offer.platformId) && counts[offer.platformId] !== undefined) {
        seen.add(offer.platformId);
        counts[offer.platformId]++;
      }
    }
  }

  const totalMatching = base.filter((rel) => {
    if (!matchesGenreFilter(rel)) return false;
    if (state.lang !== 'all' && !(rel.languages || []).includes(state.lang)) return false;
    if (state.type !== 'all' && rel.type !== state.type) return false;
    return true;
  }).length;

  const allBtn = `
    <button type="button" class="platform-chip ${state.platforms.size === 0 ? 'is-active' : ''}" data-platform="all">
      <span>All OTTs</span>
      <span class="chip-count">${totalMatching}</span>
    </button>
  `;

  const platBtns = CLIENT_PLATFORMS.map((p) => {
    const active = state.platforms.has(p.id);
    return `
      <button type="button" class="platform-chip ${active ? 'is-active' : ''}" data-platform="${p.id}">
        <span class="platform-dot" style="background:${p.color};"></span>
        <span>${escapeHtml(p.name)}</span>
        <span class="chip-count">${counts[p.id] || 0}</span>
      </button>
    `;
  }).join('');

  els.platformRail.innerHTML = allBtn + platBtns;
}

function renderGenreRail() {
  if (!els.genreRail) return;
  const base = getBaseDataset();
  const counts = Object.fromEntries(CLIENT_GENRES.map((g) => [g.id, 0]));

  for (const rel of base) {
    if (state.platforms.size > 0 && !(rel.offers || []).some((o) => state.platforms.has(o.platformId))) continue;
    if (state.lang !== 'all' && !(rel.languages || []).includes(state.lang)) continue;
    if (state.type !== 'all' && rel.type !== state.type) continue;
    for (const gt of rel.genreTags || []) {
      if (counts[gt] !== undefined) counts[gt]++;
    }
  }

  const allBtn = `
    <button type="button" class="genre-chip ${state.genres.size === 0 ? 'is-active' : ''}" data-genre="all">
      <span>All Genres</span>
    </button>
  `;

  const genreBtns = CLIENT_GENRES.map((g) => {
    const active = state.genres.has(g.id);
    const count = counts[g.id] || 0;
    return `
      <button type="button" class="genre-chip ${active ? 'is-active' : ''}" data-genre="${g.id}">
        <span>${escapeHtml(g.label)}</span>
        ${count > 0 ? `<span class="chip-count">${count}</span>` : ''}
      </button>
    `;
  }).join('');

  els.genreRail.innerHTML = allBtn + genreBtns;
}

function renderGenrePills(release, limit = 2) {
  const tags = (release.genreTags || []).slice(0, limit);
  return tags
    .map((id) => {
      const label = CLIENT_GENRE_MAP[id]?.label || id;
      return `<span class="genre-pill-tag">${escapeHtml(label)}</span>`;
    })
    .join('');
}

function getPreferredOffer(release) {
  if (!release.offers?.length) return null;
  if (state.platforms.size > 0) {
    const match = release.offers.find((o) => state.platforms.has(o.platformId));
    if (match) return match;
  }
  return release.offers[0];
}

function renderOttBadges(offers = [], limit = 2) {
  const shown = offers.slice(0, limit);
  const extra = offers.length - shown.length;
  return (
    shown
      .map(
        (o) =>
          `<span class="ott-badge" style="background:${o.color};color:${o.textColor};">${escapeHtml(o.shortLabel)}${o.quality === '4K' ? ' · 4K' : ''}</span>`
      )
      .join('') +
    (extra > 0
      ? `<span class="ott-badge" style="background:#262630;color:#F5F3EE;">+${extra}</span>`
      : '')
  );
}

function renderLanguagePills(release) {
  return (release.languages || [])
    .map(
      (code, idx) =>
        `<span class="lang-pill ${idx === 0 ? 'is-primary' : ''}">${escapeHtml(LANGUAGE_LABELS[code] || code.toUpperCase())}</span>`
    )
    .join('');
}

function bookmarkIcon(saved) {
  return saved
    ? `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"></path></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z"></path></svg>`;
}

function heartIcon(liked) {
  return liked
    ? `<svg viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"></path></svg>`;
}

function watchedIcon(watched) {
  return watched
    ? `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"></path><polyline points="22 4 12 14.01 9 11.01"></polyline></svg>`
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="m9 12 2 2 4-4"></path></svg>`;
}

function shareIcon() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>`;
}

function playIcon() {
  return `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>`;
}

function renderCardMarkup(rel) {
  const wishlisted = account.has('wishlist', rel.id);
  const liked = account.has('liked', rel.id);
  const watched = account.has('watched', rel.id);
  const primaryOffer = getPreferredOffer(rel);
  const rating = rel.imdbScore || rel.tmdbScore;
  const ratingLabel = rel.imdbScore ? `IMDb ${rel.imdbScore}` : (rel.tmdbScore ? `★ ${rel.tmdbScore}` : '');
  const typeLabel = rel.type === 'series' ? (rel.seasonLabel || 'Series') : 'Movie';

  return `
    <article class="release-card" data-id="${escapeHtml(rel.id)}">
      <div class="poster-frame" data-open-detail="${escapeHtml(rel.id)}">
        ${
          rel.posterUrl
            ? `<img src="${escapeHtml(rel.posterUrl)}" alt="${escapeHtml(rel.displayTitle)} poster" loading="lazy" onerror="this.remove()" />`
            : ''
        }
        <div class="poster-fallback" ${rel.posterUrl ? 'style="z-index:-1;"' : ''}>
          <span class="poster-fallback-title">${escapeHtml(rel.displayTitle)}</span>
        </div>

        <div class="poster-top-overlay">
          <div class="poster-platforms">${renderOttBadges(rel.offers, 2)}</div>
          <div class="poster-quick-actions">
            <button type="button" class="icon-fab ${watched ? 'is-watched' : ''}" data-toggle-bucket="watched" data-release-id="${escapeHtml(rel.id)}" title="${watched ? 'Remove Already Watched tag' : 'Mark Already Watched'}" aria-label="${watched ? 'Remove Already Watched tag' : 'Mark Already Watched'}">
              ${watchedIcon(watched)}
            </button>
            <button type="button" class="icon-fab" data-share-release="${escapeHtml(rel.id)}" title="Share with Friends" aria-label="Share ${escapeHtml(rel.title)}">
              ${shareIcon()}
            </button>
          </div>
        </div>

        <div class="poster-bottom-overlay">
          <div style="display:flex;gap:5px;align-items:center;flex-wrap:wrap;">
            <span class="type-tag">${escapeHtml(typeLabel)}</span>
            ${watched ? `<span class="watched-pill-badge">✓ Already Watched</span>` : ''}
          </div>
          ${rating ? `<span class="rating-tag">${escapeHtml(ratingLabel)}</span>` : ''}
        </div>
      </div>

      <div class="card-body">
        <div class="card-ist-time">
          <span>${
            rel.isCatalogSearch
              ? (rel.offers?.length ? 'Streaming in India' : 'Catalog · Not on OTT yet')
              : `OTT: ${escapeHtml(rel.shortDate)} · ${escapeHtml(rel.releaseTimeIST)}`
          }</span>
        </div>
        ${
          rel.movieReleaseLabel
            ? `<div class="card-release-date">Released: <strong>${escapeHtml(rel.movieReleaseLabel)}</strong></div>`
            : ''
        }
        <h2 class="card-title" data-open-detail="${escapeHtml(rel.id)}">${escapeHtml(rel.displayTitle)}</h2>
        <div class="card-meta-row">
          ${renderLanguagePills(rel)}
          ${renderGenrePills(rel, 2)}
        </div>

        <div class="card-user-bar">
          <button type="button" class="action-chip-btn ${wishlisted ? 'is-saved' : ''}" data-toggle-bucket="wishlist" data-release-id="${escapeHtml(rel.id)}" title="Save to Wishlist">
            ${bookmarkIcon(wishlisted)}
            <span>Wishlist</span>
          </button>
          <button type="button" class="action-chip-btn ${liked ? 'is-liked' : ''}" data-toggle-bucket="liked" data-release-id="${escapeHtml(rel.id)}" title="Like this title">
            ${heartIcon(liked)}
            <span>Like</span>
          </button>
          <button type="button" class="action-chip-btn ${watched ? 'is-watched' : ''}" data-toggle-bucket="watched" data-release-id="${escapeHtml(rel.id)}" title="Mark Already Watched">
            ${watchedIcon(watched)}
            <span>Watched</span>
          </button>
        </div>

        <div class="card-actions">
          ${
            primaryOffer
              ? `<button type="button" class="watch-btn" data-watch-release="${escapeHtml(rel.id)}" data-platform-id="${escapeHtml(primaryOffer.platformId || '')}">
                  ${playIcon()}
                  <span>${state.directApp ? 'Open' : 'Watch on'} ${escapeHtml(primaryOffer.shortLabel || 'OTT')}</span>
                </button>`
              : `<button type="button" class="watch-btn" data-open-detail="${escapeHtml(rel.id)}">
                  <span>View Details</span>
                </button>`
          }
          <button type="button" class="card-share-inline" data-share-release="${escapeHtml(rel.id)}" title="Share ${escapeHtml(rel.title)}" aria-label="Share ${escapeHtml(rel.title)}">
            ${shareIcon()}
          </button>
        </div>
      </div>
    </article>
  `;
}

function renderPosterGrid(items) {
  els.container.innerHTML = `<div class="poster-grid">${items.map((r) => renderCardMarkup(r)).join('')}</div>`;
}

function renderTimelineRowMarkup(rel, byMovieDate) {
  const wishlisted = account.has('wishlist', rel.id);
  const liked = account.has('liked', rel.id);
  const watched = account.has('watched', rel.id);
  const primaryOffer = getPreferredOffer(rel);
  const rating = rel.imdbScore ? `IMDb ${rel.imdbScore}` : (rel.tmdbScore ? `★ ${rel.tmdbScore}` : '');
  const timeColText = byMovieDate ? `OTT ${rel.shortDate}` : rel.releaseTimeIST;

  return `
    <article class="timeline-item" data-id="${escapeHtml(rel.id)}">
      <div class="timeline-time-col">${escapeHtml(timeColText)}</div>
      <div class="timeline-thumb" data-open-detail="${escapeHtml(rel.id)}">
        ${
          rel.posterUrl
            ? `<img src="${escapeHtml(rel.posterUrl)}" alt="${escapeHtml(rel.displayTitle)}" loading="lazy" />`
            : ''
        }
      </div>
      <div class="timeline-content">
        <div class="timeline-top-badges">
          ${renderOttBadges(rel.offers, 3)}
          <span class="type-tag">${escapeHtml(rel.type === 'series' ? (rel.seasonLabel || 'Web Series') : 'Movie')}</span>
          ${watched ? `<span class="watched-pill-badge">✓ Already Watched</span>` : ''}
          ${renderLanguagePills(rel)}
          ${rel.movieReleaseLabel ? `<span class="lang-pill">Released ${escapeHtml(rel.movieReleaseLabel)}</span>` : ''}
          ${rating ? `<span class="rating-tag">${escapeHtml(rating)}</span>` : ''}
        </div>
        <h3 class="timeline-title" data-open-detail="${escapeHtml(rel.id)}">${escapeHtml(rel.displayTitle)}</h3>
        ${rel.synopsis ? `<p class="timeline-synopsis">${escapeHtml(rel.synopsis)}</p>` : ''}
      </div>
      <div class="timeline-actions">
        <button type="button" class="watch-btn" data-watch-release="${escapeHtml(rel.id)}" data-platform-id="${escapeHtml(primaryOffer?.platformId || '')}">
          ${playIcon()}
          <span>${state.directApp ? 'Open' : 'Watch on'} ${escapeHtml(primaryOffer?.shortLabel || 'OTT')}</span>
        </button>
        <button type="button" class="icon-fab ${wishlisted ? 'is-saved' : ''}" data-toggle-bucket="wishlist" data-release-id="${escapeHtml(rel.id)}" title="Wishlist" aria-label="Toggle Wishlist">
          ${bookmarkIcon(wishlisted)}
        </button>
        <button type="button" class="icon-fab ${liked ? 'is-liked' : ''}" data-toggle-bucket="liked" data-release-id="${escapeHtml(rel.id)}" title="Like" aria-label="Toggle Like">
          ${heartIcon(liked)}
        </button>
        <button type="button" class="icon-fab ${watched ? 'is-watched' : ''}" data-toggle-bucket="watched" data-release-id="${escapeHtml(rel.id)}" title="Already Watched" aria-label="Toggle Already Watched">
          ${watchedIcon(watched)}
        </button>
        <button type="button" class="icon-fab" data-share-release="${escapeHtml(rel.id)}" title="Share ${escapeHtml(rel.title)}" aria-label="Share ${escapeHtml(rel.title)}">
          ${shareIcon()}
        </button>
      </div>
    </article>
  `;
}

function renderTimeline(items) {
  const byMovieDate = state.sort === 'release';
  const groups = new Map();

  for (const rel of items) {
    const key = byMovieDate
      ? (rel.movieReleaseDate || rel.releaseDateIST || 'Unknown')
      : (rel.releaseDateIST || 'Unknown');
    const heading = byMovieDate
      ? `Released · ${rel.movieReleaseLabel || key}`
      : (rel.dayLabel || rel.shortDate || key);

    if (!groups.has(key)) {
      groups.set(key, { date: key, heading, items: [] });
    }
    groups.get(key).items.push(rel);
  }

  const sectionsHtml = [...groups.values()]
    .sort((a, b) => b.date.localeCompare(a.date))
    .map(
      (group) => `
        <section class="timeline-day-group">
          <div class="timeline-day-header">
            <h2 class="timeline-day-title">${escapeHtml(group.heading)}</h2>
            <span class="timeline-day-count">${group.items.length} ${group.items.length === 1 ? 'drop' : 'drops'}</span>
          </div>
          <div class="timeline-items">
            ${group.items.map((r) => renderTimelineRowMarkup(r, byMovieDate)).join('')}
          </div>
        </section>
      `
    )
    .join('');

  els.container.innerHTML = `<div class="timeline-list">${sectionsHtml}</div>`;
}

function renderSkeletons() {
  const skels = Array.from({ length: 10 })
    .map(
      () => `
        <div class="skeleton-card" aria-hidden="true">
          <div class="skeleton-poster"></div>
          <div class="skeleton-lines">
            <div class="skeleton-line short"></div>
            <div class="skeleton-line med"></div>
            <div class="skeleton-line short"></div>
          </div>
        </div>
      `
    )
    .join('');
  els.container.innerHTML = `<div class="poster-grid">${skels}</div>`;
}

function renderActiveBar(filteredCount) {
  const hasFilters =
    state.list !== 'all' ||
    state.platforms.size > 0 ||
    state.genres.size > 0 ||
    state.lang !== 'all' ||
    state.type !== 'all' ||
    state.sort !== 'famous' ||
    Boolean(state.q);

  els.activeBar.hidden = !hasFilters;
  if (hasFilters) {
    if (state.list === 'all' && state.q.length >= 2) {
      const searchingSuffix = state.searchLoading ? ' · Searching all India OTTs…' : ' across all India OTTs';
      els.activeSummary.innerHTML = `Showing <strong>${filteredCount}</strong> ${filteredCount === 1 ? 'result' : 'results'}${searchingSuffix} for <strong>"${escapeHtml(state.q)}"</strong>`;
    } else {
      els.activeSummary.innerHTML = `Showing <strong>${filteredCount}</strong> ${filteredCount === 1 ? 'release' : 'releases'} for <strong>${escapeHtml(getCurrentFilterSummary())}</strong>`;
    }
  }
}

function renderAll() {
  renderPlatformRail();
  renderGenreRail();
  updateMobileTabHighlight();

  if (state.loading) {
    els.activeBar.hidden = true;
    renderSkeletons();
    return;
  }

  if (state.error && state.list === 'all' && state.q.length < 2) {
    els.activeBar.hidden = true;
    els.container.innerHTML = `
      <div class="state-panel">
        <h2>Couldn't reach live India OTT feed</h2>
        <p>${escapeHtml(state.error)}</p>
        <button type="button" class="primary-btn" id="retry-live-btn">Retry Live Fetch</button>
      </div>
    `;
    document.getElementById('retry-live-btn')?.addEventListener('click', () => fetchLiveReleases());
    return;
  }

  const filtered = getFilteredReleases();
  renderActiveBar(filtered.length);

  if (filtered.length === 0) {
    if (state.searchLoading) {
      renderSkeletons();
      return;
    }
    const isEtvOnly = state.platforms.size === 1 && state.platforms.has('etv') && !state.tmdbKey;
    const emptyTitles = {
      wishlist: 'Your Wishlist is empty',
      liked: 'No Liked titles yet',
      watched: 'No Watched titles yet',
      all: 'No matching OTT drops found'
    };
    const emptyDescs = {
      wishlist: 'Tap Wishlist on any movie or web series card to save it here.',
      liked: 'Tap Like on any movie or web series you enjoyed to track your favorites.',
      watched: 'Tap Watched on titles you have already seen to tag them as Already Watched and track them here.',
      all: isEtvOnly
        ? 'ETV Win is not yet indexed in JustWatch India\'s zero-key catalog. Add your optional free TMDB API key in Settings to enable live ETV Win discovery, or open ETV Win directly.'
        : 'Only movies & series released in the last 2 years and launched on OTT are shown. Try expanding the OTT drop window to 30 days or resetting active filters.'
    };

    els.container.innerHTML = `
      <div class="state-panel">
        <h2>${emptyTitles[state.list] || emptyTitles.all}</h2>
        <p>${emptyDescs[state.list] || emptyDescs.all}</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          ${
            isEtvOnly && state.list === 'all'
              ? `<button type="button" class="primary-btn" id="empty-open-settings">Add Free TMDB Key</button>
                 <a href="https://www.etvwin.com/" target="_blank" rel="noopener noreferrer" class="secondary-btn">Open ETV Win</a>`
              : `<button type="button" class="primary-btn" id="empty-reset-btn">${state.list !== 'all' ? 'Back to Live Feed' : 'Reset Filters'}</button>`
          }
        </div>
      </div>
    `;
    document.getElementById('empty-reset-btn')?.addEventListener('click', resetFilters);
    document.getElementById('empty-open-settings')?.addEventListener('click', openSettingsModal);
    return;
  }

  if (state.view === 'timeline') {
    renderTimeline(filtered);
  } else {
    renderPosterGrid(filtered);
  }
}

function resetFilters() {
  state.platforms.clear();
  state.genres.clear();
  state.lang = 'all';
  state.type = 'all';
  state.list = 'all';
  state.sort = 'famous';
  state.q = '';
  state.searchResults = [];
  state.searchLoading = false;
  state.searchQueryResolved = '';
  if (searchAbortCtrl) {
    searchAbortCtrl.abort();
    searchAbortCtrl = null;
  }
  applyControlsFromState();
  syncStateToURL();
  renderAll();
}

// ============================================================================
// Title Detail Modal
// ============================================================================

function renderDetailModal(rel) {
  const wishlisted = account.has('wishlist', rel.id);
  const liked = account.has('liked', rel.id);
  const watched = account.has('watched', rel.id);
  const runtime = rel.runtimeMinutes ? `${rel.runtimeMinutes} min` : null;
  const facts = [
    `OTT: ${rel.shortDate} · ${rel.releaseTimeIST}`,
    rel.movieReleaseLabel ? `Released: ${rel.movieReleaseLabel}` : null,
    rel.type === 'series' ? (rel.seasonLabel || 'Web Series') : 'Movie',
    runtime,
    rel.ageCertification,
    rel.imdbScore ? `IMDb ${rel.imdbScore}` : null,
    rel.tmdbScore ? `TMDB ${rel.tmdbScore}` : null
  ].filter(Boolean);

  const offersHtml = (rel.offers || [])
    .map((o) => {
      let host = '';
      try {
        host = new URL(o.webUrl).hostname.replace(/^www\./, '');
      } catch {
        host = o.platformName;
      }
      return `
        <div class="detail-offer-row">
          <div class="detail-offer-info">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <span class="ott-badge" style="background:${o.color};color:${o.textColor};">${escapeHtml(o.platformName)}</span>
              <span class="type-tag">${escapeHtml(o.quality || 'HD')}</span>
              <span class="type-tag">${escapeHtml(o.monetizationType || 'STREAM')}</span>
            </div>
            <span class="detail-offer-url">${escapeHtml(host)} · Direct Title URL</span>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="primary-btn" style="height:36px;padding:0 14px;font-size:0.8rem;" data-detail-watch="${escapeHtml(o.platformId)}">
              ${playIcon()}
              <span>${state.directApp ? 'Launch App' : 'Watch Now'}</span>
            </button>
            <button type="button" class="secondary-btn" style="height:36px;padding:0 12px;font-size:0.78rem;" data-detail-native="${escapeHtml(o.platformId)}" title="Try native app URI directly">
              App URI
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  els.detailContent.innerHTML = `
    <div class="detail-hero">
      ${rel.backdropUrl ? `<img class="detail-backdrop" src="${escapeHtml(rel.backdropUrl)}" alt="" />` : ''}
      <button type="button" class="modal-close detail-close-float" data-close-modal="detail-modal" aria-label="Close details">&times;</button>
      <div class="detail-hero-inner">
        ${rel.posterUrl ? `<img class="detail-poster" src="${escapeHtml(rel.posterUrl)}" alt="${escapeHtml(rel.displayTitle)}" />` : ''}
        <div class="detail-heading">
          <h2 id="detail-title">${escapeHtml(rel.displayTitle)}</h2>
          ${rel.originalTitle && rel.originalTitle !== rel.title ? `<div class="detail-orig-title">${escapeHtml(rel.originalTitle)}</div>` : ''}
          <div class="detail-facts">${facts.map((f) => `<span>${escapeHtml(String(f))}</span>`).join('<span>·</span>')}</div>
        </div>
      </div>
    </div>

    <div class="modal-body">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
        <button type="button" class="${wishlisted ? 'primary-btn' : 'secondary-btn'}" id="detail-wishlist-btn" style="height:38px;">
          ${bookmarkIcon(wishlisted)}
          <span>${wishlisted ? 'Wishlisted' : 'Wishlist'}</span>
        </button>
        <button type="button" class="secondary-btn" id="detail-like-btn" style="height:38px;${liked ? 'background:rgba(225,29,72,0.2);border-color:rgba(225,29,72,0.55);color:#fda4af;' : ''}">
          ${heartIcon(liked)}
          <span>${liked ? 'Liked' : 'Like'}</span>
        </button>
        <button type="button" class="secondary-btn" id="detail-watched-btn" style="height:38px;${watched ? 'background:rgba(46,168,110,0.2);border-color:rgba(46,168,110,0.55);color:#86efac;' : ''}">
          ${watchedIcon(watched)}
          <span>${watched ? 'Already Watched' : 'Mark Watched'}</span>
        </button>
        <button type="button" class="secondary-btn" id="detail-share-btn" style="height:38px;">
          ${shareIcon()}
          <span>Share</span>
        </button>
        ${
          rel.trailerUrl
            ? `<a href="${escapeHtml(rel.trailerUrl)}" target="_blank" rel="noopener noreferrer" class="secondary-btn" style="height:38px;">Watch Trailer</a>`
            : ''
        }
      </div>

      ${rel.synopsis ? `<p style="margin:0;font-size:0.92rem;color:var(--text-secondary);line-height:1.6;">${escapeHtml(rel.synopsis)}</p>` : ''}

      <div>
        <div class="field-label" style="margin-bottom:8px;">Stream in India</div>
        <div class="detail-offers-grid">${
          offersHtml ||
          `<div class="detail-offer-row">
            <div class="detail-offer-info">
              <span style="font-size:0.86rem;font-weight:600;">Not currently streaming on a tracked India OTT</span>
              <span class="detail-offer-url">Save to your Wishlist to track it!</span>
            </div>
            ${
              rel.justwatchUrl
                ? `<a href="${escapeHtml(rel.justwatchUrl)}" target="_blank" rel="noopener noreferrer" class="secondary-btn" style="height:36px;font-size:0.8rem;">Check JustWatch</a>`
                : ''
            }
          </div>`
        }</div>
      </div>

      <div class="detail-meta-grid">
        <div class="detail-meta-box">
          <div class="detail-meta-label">Languages</div>
          <div class="detail-meta-value">${escapeHtml((rel.languageNames || []).join(', ') || 'English')}${rel.panIndiaAudio ? ' (Pan-India)' : ''}</div>
        </div>
        ${
          rel.movieReleaseLabel
            ? `<div class="detail-meta-box"><div class="detail-meta-label">Original Release</div><div class="detail-meta-value">${escapeHtml(rel.movieReleaseLabel)}</div></div>`
            : ''
        }
        ${
          rel.genres?.length
            ? `<div class="detail-meta-box"><div class="detail-meta-label">Genres</div><div class="detail-meta-value">${escapeHtml(rel.genres.join(', '))}</div></div>`
            : ''
        }
        ${
          rel.cast?.length
            ? `<div class="detail-meta-box"><div class="detail-meta-label">Cast</div><div class="detail-meta-value">${escapeHtml(rel.cast.join(', '))}</div></div>`
            : ''
        }
        ${
          rel.directors?.length
            ? `<div class="detail-meta-box"><div class="detail-meta-label">Director</div><div class="detail-meta-value">${escapeHtml(rel.directors.join(', '))}</div></div>`
            : ''
        }
      </div>
    </div>
  `;

  document.getElementById('detail-wishlist-btn')?.addEventListener('click', () => handleToggleBucket('wishlist', rel));
  document.getElementById('detail-like-btn')?.addEventListener('click', () => handleToggleBucket('liked', rel));
  document.getElementById('detail-watched-btn')?.addEventListener('click', () => handleToggleBucket('watched', rel));
  document.getElementById('detail-share-btn')?.addEventListener('click', () => shareCtrl.openForRelease(rel));

  for (const btn of els.detailContent.querySelectorAll('[data-detail-watch]')) {
    btn.addEventListener('click', () => {
      const offer = rel.offers.find((o) => o.platformId === btn.dataset.detailWatch) || rel.offers[0];
      launchOttOffer(offer, rel.displayTitle, state.directApp, showToast);
    });
  }
  for (const btn of els.detailContent.querySelectorAll('[data-detail-native]')) {
    btn.addEventListener('click', () => {
      const offer = rel.offers.find((o) => o.platformId === btn.dataset.detailNative) || rel.offers[0];
      triggerNativeAppUri(offer, showToast);
    });
  }
}

function openDetailModal(release, { skipUrlSync = false } = {}) {
  state.openTitleId = release.id;
  if (!skipUrlSync) syncStateToURL();
  renderDetailModal(release);
  els.detailModal.hidden = false;
}

function closeDetailModal() {
  els.detailModal.hidden = true;
  if (state.openTitleId) {
    state.openTitleId = null;
    syncStateToURL();
  }
}

// ============================================================================
// Optional TMDB API Key & Native App API Base Settings Modal
// ============================================================================

function updateTmdbIndicators() {
  const hasKey = Boolean(state.tmdbKey);
  els.tmdbActiveDot.hidden = !hasKey;
  els.tmdbKeyInput.value = state.tmdbKey;
  if (els.apiBaseInput) {
    els.apiBaseInput.value = getSavedApiBase();
  }
  els.tmdbStatusBox.className = `settings-status ${hasKey ? 'is-ok' : ''}`;
  els.tmdbStatusBox.textContent = hasKey
    ? 'TMDB API key saved locally — live JustWatch feed + TMDB enrichment & ETV Win discovery enabled.'
    : 'Active mode: Zero-Key Live JustWatch India GraphQL (no API key required).';
}

function openSettingsModal() {
  updateTmdbIndicators();
  els.settingsModal.hidden = false;
}

function closeSettingsModal() {
  els.settingsModal.hidden = true;
}

async function handleSaveTmdbKey() {
  const key = els.tmdbKeyInput.value.trim();
  const prevApiBase = getSavedApiBase();
  const nextApiBase = setSavedApiBase(els.apiBaseInput?.value || '');

  if (!key) {
    if (nextApiBase !== prevApiBase) {
      showToast(nextApiBase ? `App API server set to ${nextApiBase}` : 'App API server reset to same-origin');
      closeSettingsModal();
      fetchLiveReleases({ silent: false });
      return;
    }
    handleClearTmdbKey();
    return;
  }

  els.tmdbSaveBtn.disabled = true;
  els.tmdbSaveBtn.textContent = 'Verifying…';

  try {
    const res = await fetch(apiUrl('/api/tmdb/verify'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify({ apiKey: key })
    });
    const data = await res.json();
    if (!res.ok || !data.valid) {
      els.tmdbStatusBox.className = 'settings-status is-err';
      els.tmdbStatusBox.textContent = data.message || 'Invalid TMDB key.';
      return;
    }
    state.tmdbKey = key;
    localStorage.setItem(STORAGE_KEYS.TMDB_KEY, key);
    updateTmdbIndicators();
    showToast('Settings saved! Refreshing live feed…');
    closeSettingsModal();
    fetchLiveReleases({ silent: false });
  } catch (err) {
    els.tmdbStatusBox.className = 'settings-status is-err';
    els.tmdbStatusBox.textContent = `Verification error: ${err.message}`;
  } finally {
    els.tmdbSaveBtn.disabled = false;
    els.tmdbSaveBtn.textContent = 'Verify & Save';
  }
}

function handleClearTmdbKey() {
  state.tmdbKey = '';
  localStorage.removeItem(STORAGE_KEYS.TMDB_KEY);
  updateTmdbIndicators();
  showToast('TMDB key cleared — using Zero-Key JustWatch Live');
  fetchLiveReleases({ silent: false });
}

// ============================================================================
// Install App Modal & PWA + Capacitor Setup
// ============================================================================

let deferredInstallPrompt = null;

function openInstallModal() {
  els.installNativeCtaWrap.hidden = !deferredInstallPrompt;
  els.installModal.hidden = false;
}

function closeInstallModal() {
  els.installModal.hidden = true;
}

async function triggerNativePwaInstall() {
  if (!deferredInstallPrompt) {
    openInstallModal();
    return;
  }
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  if (choice?.outcome === 'accepted') {
    showToast('StreamDrop App installed!');
    els.pwaInstallBtn.hidden = true;
    closeInstallModal();
  }
  deferredInstallPrompt = null;
  els.installNativeCtaWrap.hidden = true;
}

function setupPWA() {
  const env = getAppEnvironment();

  if (env.isStandalone) {
    els.pwaInstallBtn.hidden = true;
  }

  if ('serviceWorker' in navigator && !env.isCapacitor) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    els.pwaInstallBtn.hidden = false;
    els.installNativeCtaWrap.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    els.pwaInstallBtn.hidden = true;
    closeInstallModal();
    showToast('StreamDrop App installed on your device!');
  });

  els.pwaInstallBtn.addEventListener('click', () => {
    if (deferredInstallPrompt) {
      triggerNativePwaInstall();
    } else {
      openInstallModal();
    }
  });

  els.installTriggerBtn.addEventListener('click', triggerNativePwaInstall);
}

// ============================================================================
// Event Delegation
// ============================================================================

function bindEvents() {
  // Search input: 0ms instant local match + 220ms debounced full-catalog India OTT search
  let searchTimer = null;
  els.searchInput.addEventListener('input', () => {
    state.q = els.searchInput.value.trim();
    els.searchClear.hidden = !state.q;
    clearTimeout(searchTimer);

    if (state.q.length < 2) {
      state.searchResults = [];
      state.searchLoading = false;
      state.searchQueryResolved = '';
      if (searchAbortCtrl) {
        searchAbortCtrl.abort();
        searchAbortCtrl = null;
      }
      syncStateToURL();
      renderAll();
      return;
    }

    // Immediate 0ms local filter pass
    syncStateToURL();
    renderAll();

    // Fast debounced full-catalog India OTT search (~170-300ms)
    searchTimer = setTimeout(() => {
      triggerGlobalSearch(state.q);
    }, 220);
  });

  els.searchClear.addEventListener('click', () => {
    state.q = '';
    state.searchResults = [];
    state.searchLoading = false;
    state.searchQueryResolved = '';
    if (searchAbortCtrl) {
      searchAbortCtrl.abort();
      searchAbortCtrl = null;
    }
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    syncStateToURL();
    renderAll();
    els.searchInput.focus();
  });

  // Direct App Launch Toggle (ON by default)
  els.directAppToggle.addEventListener('change', () => {
    state.directApp = els.directAppToggle.checked;
    localStorage.setItem(STORAGE_KEYS.DIRECT_APP, state.directApp ? '1' : '0');
    els.directAppLabel.classList.toggle('is-active', state.directApp);
    syncStateToURL();
    renderAll();
    showToast(
      state.directApp
        ? 'Direct App Launch ON — OTT links invoke native mobile app URIs'
        : 'Direct App Launch OFF — OTT links open exact web title pages'
    );
  });

  // Header Wishlist shortcut
  els.watchlistBtn.addEventListener('click', () => {
    if (state.list !== 'wishlist' && !requireLoginFor({ type: 'list', list: 'wishlist' }, 'Sign in or create an account to view your Wishlist.')) {
      return;
    }
    state.list = state.list === 'wishlist' ? 'all' : 'wishlist';
    updateLibraryBadges();
    syncStateToURL();
    renderAll();
  });

  // Header Sign In / Account button
  els.accountBtn.addEventListener('click', () => openAccountModal('login'));

  // Share buttons
  els.headerShareBtn.addEventListener('click', () => shareCtrl.openForFeed(getFilteredReleases()));
  els.shareFilteredBtn.addEventListener('click', () => shareCtrl.openForFeed(getFilteredReleases()));
  els.resetFiltersBtn.addEventListener('click', resetFilters);

  // Refresh live button
  els.refreshBtn.addEventListener('click', () => fetchLiveReleases({ silent: true }));

  // Settings modal buttons
  els.settingsBtn.addEventListener('click', openSettingsModal);
  els.tmdbSaveBtn.addEventListener('click', handleSaveTmdbKey);
  els.tmdbClearBtn.addEventListener('click', handleClearTmdbKey);
  els.tmdbToggleVisBtn.addEventListener('click', () => {
    const isPw = els.tmdbKeyInput.type === 'password';
    els.tmdbKeyInput.type = isPw ? 'text' : 'password';
    els.tmdbToggleVisBtn.textContent = isPw ? 'Hide' : 'Show';
  });

  // Platform rail delegation
  els.platformRail.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-platform]');
    if (!btn) return;
    const plat = btn.dataset.platform;
    if (plat === 'all') {
      state.platforms.clear();
    } else if (state.platforms.has(plat)) {
      state.platforms.delete(plat);
    } else {
      state.platforms.add(plat);
    }
    syncStateToURL();
    renderAll();
  });

  // Genre rail delegation (multi-select toggle: Anime, Rom-Com, Action, etc.)
  els.genreRail?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-genre]');
    if (!btn) return;
    const genre = btn.dataset.genre;
    if (genre === 'all') {
      state.genres.clear();
    } else if (state.genres.has(genre)) {
      state.genres.delete(genre);
    } else {
      state.genres.add(genre);
    }
    syncStateToURL();
    renderAll();
  });

  // Language filter
  els.langFilter.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-lang]');
    if (!btn) return;
    state.lang = btn.dataset.lang;
    applyControlsFromState();
    syncStateToURL();
    renderAll();
  });

  // Media Type filter
  els.typeFilter.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-type]');
    if (!btn) return;
    state.type = btn.dataset.type;
    applyControlsFromState();
    syncStateToURL();
    renderAll();
  });

  // Personal Library filter (Feed | Wishlist | Liked | Watched)
  els.libraryFilter.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-list]');
    if (!btn) return;
    const nextList = btn.dataset.list;
    if (nextList !== 'all') {
      const listNames = { wishlist: 'Wishlist', liked: 'Liked titles', watched: 'Already Watched list' };
      if (!requireLoginFor({ type: 'list', list: nextList }, `Sign in or create an account to view your ${listNames[nextList] || 'personal library'}.`)) {
        return;
      }
    }
    state.list = nextList;
    applyControlsFromState();
    syncStateToURL();
    renderAll();
  });

  // Sort selector (Top Rated & Famous | Latest Release Date | Latest OTT Launch IST)
  els.sortSelect.addEventListener('change', () => {
    const val = els.sortSelect.value;
    state.sort = ['famous', 'release', 'ott'].includes(val) ? val : 'famous';
    syncStateToURL();
    renderAll();
  });

  // Date Window change triggers live refetch
  els.windowSelect.addEventListener('change', () => {
    state.days = Number(els.windowSelect.value) || 14;
    syncStateToURL();
    fetchLiveReleases({ silent: false });
  });

  // View Switcher (Poster Grid / Day-by-Day Timeline)
  for (const btn of [els.viewGridBtn, els.viewTimelineBtn]) {
    btn.addEventListener('click', () => {
      state.view = btn.dataset.view;
      applyControlsFromState();
      syncStateToURL();
      renderAll();
    });
  }

  // Mobile Bottom Tab Bar
  els.mobileTabBar?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    const action = tab.dataset.tab;
    if (action === 'grid') {
      state.list = 'all';
      state.view = 'grid';
      applyControlsFromState();
      syncStateToURL();
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'timeline') {
      state.list = 'all';
      state.view = 'timeline';
      applyControlsFromState();
      syncStateToURL();
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'wishlist') {
      if (state.list !== 'wishlist' && !requireLoginFor({ type: 'list', list: 'wishlist' }, 'Sign in or create an account to view your Wishlist.')) {
        return;
      }
      state.list = state.list === 'wishlist' ? 'all' : 'wishlist';
      applyControlsFromState();
      syncStateToURL();
      renderAll();
    } else if (action === 'account') {
      openAccountModal('login');
    } else if (action === 'app') {
      openInstallModal();
    }
  });

  // Card & Timeline Event Delegation
  els.container.addEventListener('click', (e) => {
    const bucketBtn = e.target.closest('[data-toggle-bucket]');
    if (bucketBtn) {
      e.stopPropagation();
      const rel = findReleaseById(bucketBtn.dataset.releaseId);
      handleToggleBucket(bucketBtn.dataset.toggleBucket, rel);
      return;
    }

    const shareBtn = e.target.closest('[data-share-release]');
    if (shareBtn) {
      e.stopPropagation();
      const rel = findReleaseById(shareBtn.dataset.shareRelease);
      if (rel) shareCtrl.openForRelease(rel);
      return;
    }

    const watchBtn = e.target.closest('[data-watch-release]');
    if (watchBtn) {
      e.stopPropagation();
      const rel = findReleaseById(watchBtn.dataset.watchRelease);
      if (!rel) return;
      const pid = watchBtn.dataset.platformId;
      const offer = rel.offers.find((o) => o.platformId === pid) || getPreferredOffer(rel);
      launchOttOffer(offer, rel.displayTitle, state.directApp, showToast);
      return;
    }

    const detailTrigger = e.target.closest('[data-open-detail]');
    if (detailTrigger) {
      const rel = findReleaseById(detailTrigger.dataset.openDetail);
      if (rel) openDetailModal(rel);
    }
  });

  // Global modal close handlers
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      const id = closeBtn.dataset.closeModal;
      if (id === 'detail-modal') closeDetailModal();
      if (id === 'share-modal') shareCtrl.close();
      if (id === 'settings-modal') closeSettingsModal();
      if (id === 'install-modal') closeInstallModal();
      if (id === 'account-modal') closeAccountModal();
    }
  });

  for (const backdrop of [
    els.detailModal,
    document.getElementById('share-modal'),
    els.settingsModal,
    els.installModal,
    els.accountModal
  ]) {
    backdrop?.addEventListener('click', (e) => {
      if (e.target !== backdrop) return;
      if (backdrop.id === 'detail-modal') closeDetailModal();
      if (backdrop.id === 'share-modal') shareCtrl.close();
      if (backdrop.id === 'settings-modal') closeSettingsModal();
      if (backdrop.id === 'install-modal') closeInstallModal();
      if (backdrop.id === 'account-modal') closeAccountModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!els.accountModal.hidden) closeAccountModal();
    else if (!els.installModal.hidden) closeInstallModal();
    else if (!document.getElementById('share-modal').hidden) shareCtrl.close();
    else if (!els.settingsModal.hidden) closeSettingsModal();
    else if (!els.detailModal.hidden) closeDetailModal();
  });

  window.addEventListener('popstate', () => {
    readStateFromURL();
    applyControlsFromState();
    renderAll();
  });
}

// ============================================================================
// Boot
// ============================================================================

readStateFromURL();
if (state.list !== 'all' && !account.getUser()) {
  const requestedList = state.list;
  state.list = 'all';
  state.pendingAction = { type: 'list', list: requestedList };
  state.authPromptMessage = 'Sign in or create an account to view your saved Wishlist, Likes & Watched library.';
}
applyControlsFromState();
bindEvents();
setupPWA();
updateLiveISTClock();
setInterval(updateLiveISTClock, 30000);
account.hydrateFromServer();
fetchLiveReleases({ silent: false });
if (state.q.length >= 2 && state.list === 'all') {
  triggerGlobalSearch(state.q);
}
if (state.authPromptMessage && !account.getUser()) {
  openAccountModal('login', state.authPromptMessage);
}
