import {
  CLIENT_PLATFORMS,
  CLIENT_PLATFORM_MAP,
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

const STORAGE_KEYS = {
  WATCHLIST: 'streamdrop_watchlist_v1',
  DIRECT_APP: 'streamdrop_direct_app_v1',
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
  type: 'all', // 'all' | 'movie' | 'series'
  sort: 'ott', // 'ott' | 'release'
  days: 14,
  q: '',
  watchlistOnly: false,
  directApp: false,
  openTitleId: null,
  // Persisted client data
  watchlist: loadWatchlist(),
  tmdbKey: localStorage.getItem(STORAGE_KEYS.TMDB_KEY) || ''
};

// DOM References
const els = {
  searchInput: document.getElementById('search-input'),
  searchClear: document.getElementById('search-clear'),
  directAppToggle: document.getElementById('direct-app-toggle'),
  directAppLabel: document.getElementById('direct-app-label'),
  watchlistBtn: document.getElementById('watchlist-btn'),
  watchlistCount: document.getElementById('watchlist-count'),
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
  langFilter: document.getElementById('lang-filter'),
  typeFilter: document.getElementById('type-filter'),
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

  tmdbKeyInput: document.getElementById('tmdb-key-input'),
  apiBaseInput: document.getElementById('api-base-input'),
  tmdbStatusBox: document.getElementById('tmdb-status-box'),
  tmdbSaveBtn: document.getElementById('tmdb-save-btn'),
  tmdbClearBtn: document.getElementById('tmdb-clear-btn'),
  tmdbToggleVisBtn: document.getElementById('tmdb-toggle-vis-btn'),

  mobileTabBar: document.getElementById('mobile-tab-bar'),
  mobileWatchlistBadge: document.getElementById('mobile-watchlist-badge'),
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

function loadWatchlist() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.WATCHLIST);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveWatchlist() {
  try {
    localStorage.setItem(STORAGE_KEYS.WATCHLIST, JSON.stringify(state.watchlist));
  } catch {
    // Ignore storage quota errors
  }
  updateWatchlistBadge();
}

function updateWatchlistBadge() {
  const count = Object.keys(state.watchlist).length;
  els.watchlistCount.textContent = String(count);
  els.watchlistBtn.classList.toggle('is-active', state.watchlistOnly);
  els.watchlistBtn.setAttribute('aria-pressed', String(state.watchlistOnly));

  if (els.mobileWatchlistBadge) {
    els.mobileWatchlistBadge.textContent = String(count);
    els.mobileWatchlistBadge.hidden = count === 0;
  }
  updateMobileTabHighlight();
}

function updateMobileTabHighlight() {
  if (!els.mobileTabBar) return;
  for (const tab of els.mobileTabBar.querySelectorAll('.mobile-tab')) {
    const name = tab.dataset.tab;
    const isActive =
      (name === 'watchlist' && state.watchlistOnly) ||
      (name === 'grid' && !state.watchlistOnly && state.view === 'grid') ||
      (name === 'timeline' && !state.watchlistOnly && state.view === 'timeline');
    tab.classList.toggle('is-active', isActive);
  }
}

function toggleWatchlist(release) {
  if (!release) return;
  if (state.watchlist[release.id]) {
    delete state.watchlist[release.id];
    showToast(`Removed "${release.title}" from Watchlist`);
  } else {
    state.watchlist[release.id] = release;
    showToast(`Saved "${release.title}" to Watchlist`);
  }
  saveWatchlist();
  renderAll();
  if (!els.detailModal.hidden && state.openTitleId === release.id) {
    renderDetailModal(release);
  }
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

  const type = params.get('type');
  state.type = ['movie', 'series'].includes(type) ? type : 'all';

  const sort = params.get('sort');
  state.sort = sort === 'release' ? 'release' : 'ott';

  const days = parseInt(params.get('days'), 10);
  state.days = [7, 14, 30].includes(days) ? days : 14;

  state.q = (params.get('q') || '').trim();
  state.watchlistOnly = params.get('watchlist') === '1';

  const directParam = params.get('directApp');
  if (directParam === '1' || directParam === '0') {
    state.directApp = directParam === '1';
  } else {
    state.directApp = localStorage.getItem(STORAGE_KEYS.DIRECT_APP) === '1';
  }

  state.openTitleId = params.get('title') || null;
}

function syncStateToURL() {
  const params = new URLSearchParams();
  if (state.view !== 'grid') params.set('view', state.view);
  if (state.lang !== 'all') params.set('lang', state.lang);
  if (state.platforms.size > 0) params.set('platform', [...state.platforms].join(','));
  if (state.type !== 'all') params.set('type', state.type);
  if (state.sort !== 'ott') params.set('sort', state.sort);
  if (state.days !== 14) params.set('days', String(state.days));
  if (state.q) params.set('q', state.q);
  if (state.watchlistOnly) params.set('watchlist', '1');
  if (state.directApp) params.set('directApp', '1');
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

  updateWatchlistBadge();
  updateTmdbIndicators();
}

function getCurrentFilterSummary() {
  const parts = [];
  if (state.watchlistOnly) parts.push('Watchlist');
  if (state.platforms.size > 0) {
    parts.push([...state.platforms].map((id) => CLIENT_PLATFORM_MAP[id]?.name || id).join(' + '));
  } else {
    parts.push('All 9 India OTTs');
  }
  if (state.lang !== 'all') parts.push(LANGUAGE_LABELS[state.lang]);
  else parts.push('Telugu · English · Hindi');
  if (state.type === 'movie') parts.push('Movies');
  if (state.type === 'series') parts.push('Web Series');
  if (state.sort === 'release') parts.push('By Movie Release Date');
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

    // Cache-busting timestamp + cache: 'no-store' guarantees fresh live drops on every open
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

    // Refresh any saved watchlist snapshots with freshest links
    let wlUpdated = false;
    for (const rel of state.releases) {
      if (state.watchlist[rel.id]) {
        state.watchlist[rel.id] = rel;
        wlUpdated = true;
      }
    }
    if (wlUpdated) saveWatchlist();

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

    // If URL deep-linked to a specific title (?title=...), open its Detail Modal cleanly
    if (state.openTitleId) {
      const target = findReleaseById(state.openTitleId);
      if (target) {
        openDetailModal(target, { skipUrlSync: true });
      }
    }
  }
}

function findReleaseById(id) {
  return state.releases.find((r) => r.id === id) || state.watchlist[id] || null;
}

// ============================================================================
// Filtering, Sorting & Rendering
// ============================================================================

function sortReleasesList(list) {
  const copy = [...list];
  copy.sort((a, b) => {
    if (state.sort === 'release') {
      const relDiff = (b.movieReleaseTimestampMs || 0) - (a.movieReleaseTimestampMs || 0);
      if (relDiff !== 0) return relDiff;
      const ottDiff = (b.releaseTimestampMs || 0) - (a.releaseTimestampMs || 0);
      if (ottDiff !== 0) return ottDiff;
    } else {
      const ottDiff = (b.releaseTimestampMs || 0) - (a.releaseTimestampMs || 0);
      if (ottDiff !== 0) return ottDiff;
      const relDiff = (b.movieReleaseTimestampMs || 0) - (a.movieReleaseTimestampMs || 0);
      if (relDiff !== 0) return relDiff;
    }
    const scoreA = (a.imdbScore || a.tmdbScore || 0) * 10 + Math.min(a.popularity || 0, 50);
    const scoreB = (b.imdbScore || b.tmdbScore || 0) * 10 + Math.min(b.popularity || 0, 50);
    return scoreB - scoreA;
  });
  return copy;
}

function getBaseDataset() {
  if (!state.watchlistOnly) return state.releases;
  return Object.values(state.watchlist);
}

function getFilteredReleases() {
  const base = getBaseDataset();
  const qLower = state.q.toLowerCase();

  const filtered = base.filter((rel) => {
    if (state.platforms.size > 0) {
      const hasPlat = (rel.offers || []).some((o) => state.platforms.has(o.platformId));
      if (!hasPlat) return false;
    }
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
        ...(rel.cast || []),
        ...(rel.offers || []).map((o) => o.platformName)
      ]
        .join(' ')
        .toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  return sortReleasesList(filtered);
}

function renderPlatformRail() {
  const base = getBaseDataset();
  const counts = Object.fromEntries(CLIENT_PLATFORMS.map((p) => [p.id, 0]));

  for (const rel of base) {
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

function shareIcon() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><line x1="8.59" y1="13.51" x2="15.42" y2="17.49"></line><line x1="15.41" y1="6.51" x2="8.59" y2="10.49"></line></svg>`;
}

function playIcon() {
  return `<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>`;
}

function renderPosterGrid(items) {
  const cards = items
    .map((rel) => {
      const saved = Boolean(state.watchlist[rel.id]);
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
                <button type="button" class="icon-fab ${saved ? 'is-saved' : ''}" data-toggle-watchlist="${escapeHtml(rel.id)}" title="${saved ? 'Remove from Watchlist' : 'Add to Watchlist'}" aria-label="${saved ? 'Remove from Watchlist' : 'Add to Watchlist'}">
                  ${bookmarkIcon(saved)}
                </button>
                <button type="button" class="icon-fab" data-share-release="${escapeHtml(rel.id)}" title="Share with Friends" aria-label="Share ${escapeHtml(rel.title)}">
                  ${shareIcon()}
                </button>
              </div>
            </div>

            <div class="poster-bottom-overlay">
              <span class="type-tag">${escapeHtml(typeLabel)}</span>
              ${rating ? `<span class="rating-tag">${escapeHtml(ratingLabel)}</span>` : ''}
            </div>
          </div>

          <div class="card-body">
            <div class="card-ist-time">
              <span>OTT: ${escapeHtml(rel.shortDate)} · ${escapeHtml(rel.releaseTimeIST)}</span>
            </div>
            ${
              rel.movieReleaseLabel
                ? `<div class="card-release-date">Released: <strong>${escapeHtml(rel.movieReleaseLabel)}</strong></div>`
                : ''
            }
            <h2 class="card-title" data-open-detail="${escapeHtml(rel.id)}">${escapeHtml(rel.displayTitle)}</h2>
            <div class="card-meta-row">
              ${renderLanguagePills(rel)}
            </div>
            <div class="card-actions">
              <button type="button" class="watch-btn" data-watch-release="${escapeHtml(rel.id)}" data-platform-id="${escapeHtml(primaryOffer?.platformId || '')}">
                ${playIcon()}
                <span>${state.directApp ? 'Open' : 'Watch on'} ${escapeHtml(primaryOffer?.shortLabel || 'OTT')}</span>
              </button>
              <button type="button" class="card-share-inline" data-share-release="${escapeHtml(rel.id)}" title="Share ${escapeHtml(rel.title)}" aria-label="Share ${escapeHtml(rel.title)}">
                ${shareIcon()}
              </button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  els.container.innerHTML = `<div class="poster-grid">${cards}</div>`;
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
      groups.set(key, {
        date: key,
        heading,
        items: []
      });
    }
    groups.get(key).items.push(rel);
  }

  const sections = [...groups.values()]
    .map((group) => {
      const rows = group.items
        .map((rel) => {
          const saved = Boolean(state.watchlist[rel.id]);
          const primaryOffer = getPreferredOffer(rel);
          const rating = rel.imdbScore ? `IMDb ${rel.imdbScore}` : (rel.tmdbScore ? `★ ${rel.tmdbScore}` : '');
          const timeColText = byMovieDate
            ? `OTT ${rel.shortDate}`
            : rel.releaseTimeIST;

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
                <button type="button" class="icon-fab ${saved ? 'is-saved' : ''}" data-toggle-watchlist="${escapeHtml(rel.id)}" title="${saved ? 'Remove from Watchlist' : 'Save to Watchlist'}" aria-label="Watchlist toggle">
                  ${bookmarkIcon(saved)}
                </button>
                <button type="button" class="icon-fab" data-share-release="${escapeHtml(rel.id)}" title="Share ${escapeHtml(rel.title)}" aria-label="Share ${escapeHtml(rel.title)}">
                  ${shareIcon()}
                </button>
              </div>
            </article>
          `;
        })
        .join('');

      return `
        <section class="timeline-day-group">
          <div class="timeline-day-header">
            <h2 class="timeline-day-title">${escapeHtml(group.heading)}</h2>
            <span class="timeline-day-count">${group.items.length} ${group.items.length === 1 ? 'drop' : 'drops'}</span>
          </div>
          <div class="timeline-items">${rows}</div>
        </section>
      `;
    })
    .join('');

  els.container.innerHTML = `<div class="timeline-list">${sections}</div>`;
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
    state.watchlistOnly ||
    state.platforms.size > 0 ||
    state.lang !== 'all' ||
    state.type !== 'all' ||
    state.sort !== 'ott' ||
    Boolean(state.q);

  els.activeBar.hidden = !hasFilters;
  if (hasFilters) {
    els.activeSummary.innerHTML = `Showing <strong>${filteredCount}</strong> ${filteredCount === 1 ? 'release' : 'releases'} for <strong>${escapeHtml(getCurrentFilterSummary())}</strong>`;
  }
}

function renderAll() {
  renderPlatformRail();
  updateMobileTabHighlight();

  if (state.loading) {
    els.activeBar.hidden = true;
    renderSkeletons();
    return;
  }

  if (state.error && !state.watchlistOnly) {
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
    const isEtvOnly = state.platforms.size === 1 && state.platforms.has('etv') && !state.tmdbKey;
    els.container.innerHTML = `
      <div class="state-panel">
        <h2>${state.watchlistOnly ? 'Your Watchlist is empty' : 'No matching OTT drops found'}</h2>
        <p>${
          isEtvOnly
            ? 'ETV Win is not yet indexed in JustWatch India\'s zero-key catalog. Add your optional free TMDB API key in Settings to enable live ETV Win watch-provider discovery, or open ETV Win directly.'
            : state.watchlistOnly
              ? 'Tap the bookmark icon on any movie or web series card to save it to your Watchlist.'
              : 'Only movies & series released in the last 2 years and launched on OTT are shown. Try expanding the OTT drop window to 30 days or resetting active filters.'
        }</p>
        <div style="display:flex;gap:10px;justify-content:center;flex-wrap:wrap;">
          ${
            isEtvOnly
              ? `<button type="button" class="primary-btn" id="empty-open-settings">Add Free TMDB Key</button>
                 <a href="https://www.etvwin.com/" target="_blank" rel="noopener noreferrer" class="secondary-btn">Open ETV Win</a>`
              : `<button type="button" class="primary-btn" id="empty-reset-btn">Reset Filters</button>`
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
  state.lang = 'all';
  state.type = 'all';
  state.sort = 'ott';
  state.q = '';
  state.watchlistOnly = false;
  applyControlsFromState();
  syncStateToURL();
  renderAll();
}

// ============================================================================
// Title Detail Modal
// ============================================================================

function renderDetailModal(rel) {
  const saved = Boolean(state.watchlist[rel.id]);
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
        <button type="button" class="${saved ? 'primary-btn' : 'secondary-btn'}" id="detail-watchlist-btn" style="height:38px;">
          ${bookmarkIcon(saved)}
          <span>${saved ? 'In Watchlist' : 'Add to Watchlist'}</span>
        </button>
        <button type="button" class="secondary-btn" id="detail-share-btn" style="height:38px;">
          ${shareIcon()}
          <span>Share with Friends</span>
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
        <div class="detail-offers-grid">${offersHtml}</div>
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

  document.getElementById('detail-watchlist-btn')?.addEventListener('click', () => toggleWatchlist(rel));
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

  // Hide "Get App" button when already running as an installed standalone PWA or native Capacitor app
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
  // Search input
  let searchTimer = null;
  els.searchInput.addEventListener('input', () => {
    state.q = els.searchInput.value.trim();
    els.searchClear.hidden = !state.q;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => {
      syncStateToURL();
      renderAll();
    }, 120);
  });

  els.searchClear.addEventListener('click', () => {
    state.q = '';
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    syncStateToURL();
    renderAll();
    els.searchInput.focus();
  });

  // Direct App Launch Toggle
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

  // Watchlist toggle button
  els.watchlistBtn.addEventListener('click', () => {
    state.watchlistOnly = !state.watchlistOnly;
    updateWatchlistBadge();
    syncStateToURL();
    renderAll();
  });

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

  // Platform rail delegation (multi-select toggle)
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

  // Sort selector (OTT Launch IST vs Movie/Series Release Date)
  els.sortSelect.addEventListener('change', () => {
    state.sort = els.sortSelect.value === 'release' ? 'release' : 'ott';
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
      state.watchlistOnly = false;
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
      state.watchlistOnly = false;
      state.view = 'grid';
      applyControlsFromState();
      syncStateToURL();
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'timeline') {
      state.watchlistOnly = false;
      state.view = 'timeline';
      applyControlsFromState();
      syncStateToURL();
      renderAll();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else if (action === 'watchlist') {
      state.watchlistOnly = !state.watchlistOnly;
      applyControlsFromState();
      syncStateToURL();
      renderAll();
    } else if (action === 'share') {
      shareCtrl.openForFeed(getFilteredReleases());
    } else if (action === 'app') {
      openInstallModal();
    }
  });

  // Card & Timeline Event Delegation
  els.container.addEventListener('click', (e) => {
    const wlBtn = e.target.closest('[data-toggle-watchlist]');
    if (wlBtn) {
      e.stopPropagation();
      const rel = findReleaseById(wlBtn.dataset.toggleWatchlist);
      toggleWatchlist(rel);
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

  // Global modal close handlers (backdrop click, close buttons, Escape key)
  document.addEventListener('click', (e) => {
    const closeBtn = e.target.closest('[data-close-modal]');
    if (closeBtn) {
      const id = closeBtn.dataset.closeModal;
      if (id === 'detail-modal') closeDetailModal();
      if (id === 'share-modal') shareCtrl.close();
      if (id === 'settings-modal') closeSettingsModal();
      if (id === 'install-modal') closeInstallModal();
    }
  });

  for (const backdrop of [
    els.detailModal,
    document.getElementById('share-modal'),
    els.settingsModal,
    els.installModal
  ]) {
    backdrop?.addEventListener('click', (e) => {
      if (e.target !== backdrop) return;
      if (backdrop.id === 'detail-modal') closeDetailModal();
      if (backdrop.id === 'share-modal') shareCtrl.close();
      if (backdrop.id === 'settings-modal') closeSettingsModal();
      if (backdrop.id === 'install-modal') closeInstallModal();
    });
  }

  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!els.installModal.hidden) closeInstallModal();
    else if (!document.getElementById('share-modal').hidden) shareCtrl.close();
    else if (!els.settingsModal.hidden) closeSettingsModal();
    else if (!els.detailModal.hidden) closeDetailModal();
  });

  // Keep state synced on browser back/forward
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
applyControlsFromState();
bindEvents();
setupPWA();
updateLiveISTClock();
setInterval(updateLiveISTClock, 30000);
fetchLiveReleases({ silent: false });
