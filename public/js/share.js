import { LANGUAGE_LABELS, CLIENT_PLATFORM_MAP } from './platforms.js';

function escapeHtml(str = '') {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function createShareController({ showToast, getCurrentFilterSummary }) {
  const modal = document.getElementById('share-modal');
  const headingEl = document.getElementById('share-modal-heading');
  const previewCard = document.getElementById('share-preview-card');
  const messageInput = document.getElementById('share-message-input');
  const urlInput = document.getElementById('share-url-input');
  const whatsappBtn = document.getElementById('share-whatsapp-btn');
  const telegramBtn = document.getElementById('share-telegram-btn');
  const nativeBtn = document.getElementById('share-native-btn');
  const copyBtn = document.getElementById('share-copy-btn');
  const copyInlineBtn = document.getElementById('share-copy-inline');
  const copyLabel = document.getElementById('share-copy-label');

  let currentPayload = { title: 'StreamDrop', text: '', url: window.location.href };

  function buildShareUrlForRelease(release) {
    const u = new URL(window.location.origin + window.location.pathname);
    u.searchParams.set('title', release.id);
    if (release.primaryPlatformId) u.searchParams.set('platform', release.primaryPlatformId);
    return u.toString();
  }

  function openForRelease(release) {
    const shareUrl = buildShareUrlForRelease(release);
    const platforms = (release.offers || []).map((o) => o.platformName || o.shortLabel).join(', ');
    const langs = (release.languages || []).map((l) => LANGUAGE_LABELS[l] || l.toUpperCase()).join(' / ');
    const ratingStr = release.imdbScore ? ` · IMDb ${release.imdbScore}` : '';
    const directOtt = release.offers?.[0]?.webUrl || '';

    const message = [
      `Now streaming on ${platforms}: ${release.displayTitle} (${langs}${ratingStr})`,
      `Dropped: ${release.shortDate} · ${release.releaseTimeIST}`,
      directOtt ? `Watch directly: ${directOtt}` : '',
      `Tracked via StreamDrop:`
    ]
      .filter(Boolean)
      .join('\n');

    currentPayload = {
      title: `${release.displayTitle} on ${platforms} — StreamDrop`,
      text: message,
      url: shareUrl
    };

    headingEl.textContent = `Share "${release.title}"`;
    previewCard.innerHTML = `
      ${
        release.posterUrl
          ? `<img class="share-preview-poster" src="${escapeHtml(release.posterUrl)}" alt="" />`
          : `<div class="share-preview-poster" style="display:flex;align-items:center;justify-content:center;font-weight:800;font-size:0.75rem;">SD</div>`
      }
      <div class="share-preview-meta">
        <div class="share-preview-title">${escapeHtml(release.displayTitle)}</div>
        <div class="share-preview-sub">${escapeHtml(platforms)} · ${escapeHtml(langs)} · ${escapeHtml(release.shortDate)} (${escapeHtml(release.releaseTimeIST)})</div>
      </div>
    `;

    messageInput.value = message;
    urlInput.value = shareUrl;
    copyLabel.textContent = 'Copy Link';
    modal.hidden = false;
  }

  function openForFeed(visibleReleases = []) {
    const shareUrl = window.location.href;
    const summary = getCurrentFilterSummary?.() || 'Live India OTT drops';
    const topTitles = visibleReleases
      .slice(0, 3)
      .map((r) => `• ${r.displayTitle} (${r.offers?.[0]?.shortLabel || 'OTT'})`)
      .join('\n');

    const message = [
      `Check out today's live India OTT drops on StreamDrop (${summary}):`,
      topTitles,
      `Browse Telugu, English & Hindi releases across 9 OTTs:`
    ]
      .filter(Boolean)
      .join('\n');

    currentPayload = {
      title: `StreamDrop — ${summary}`,
      text: message,
      url: shareUrl
    };

    headingEl.textContent = 'Share StreamDrop with Friends';
    previewCard.innerHTML = `
      <img class="share-preview-poster" src="/icons/icon.svg" alt="" style="height:52px;width:52px;" />
      <div class="share-preview-meta">
        <div class="share-preview-title">StreamDrop · Live India OTT Tracker</div>
        <div class="share-preview-sub">${escapeHtml(summary)} · ${visibleReleases.length} drops synced in URL</div>
      </div>
    `;

    messageInput.value = message;
    urlInput.value = shareUrl;
    copyLabel.textContent = 'Copy Link';
    modal.hidden = false;
  }

  function close() {
    modal.hidden = true;
  }

  async function copyText(text, toastMsg) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    showToast(toastMsg);
  }

  whatsappBtn.addEventListener('click', () => {
    const msg = `${messageInput.value.trim()}\n${urlInput.value.trim()}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener,noreferrer');
  });

  telegramBtn.addEventListener('click', () => {
    const tgUrl = `https://t.me/share/url?url=${encodeURIComponent(urlInput.value.trim())}&text=${encodeURIComponent(messageInput.value.trim())}`;
    window.open(tgUrl, '_blank', 'noopener,noreferrer');
  });

  nativeBtn.addEventListener('click', async () => {
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: currentPayload.title,
          text: messageInput.value.trim(),
          url: urlInput.value.trim()
        });
        showToast('Shared successfully');
      } catch (err) {
        if (err?.name !== 'AbortError') {
          await copyText(`${messageInput.value.trim()}\n${urlInput.value.trim()}`, 'Copied share text to clipboard');
        }
      }
    } else {
      await copyText(`${messageInput.value.trim()}\n${urlInput.value.trim()}`, 'Native Share unavailable here — copied message & link');
    }
  });

  copyBtn.addEventListener('click', async () => {
    await copyText(urlInput.value.trim(), 'Share link copied to clipboard');
    copyLabel.textContent = 'Copied!';
    setTimeout(() => {
      copyLabel.textContent = 'Copy Link';
    }, 1800);
  });

  copyInlineBtn.addEventListener('click', async () => {
    await copyText(urlInput.value.trim(), 'Share link copied to clipboard');
  });

  // Expose platform color map use check cleanly
  void CLIENT_PLATFORM_MAP;

  return {
    openForRelease,
    openForFeed,
    close
  };
}
