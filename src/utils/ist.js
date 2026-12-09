const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/**
 * Platform default India release hours in IST (24h).
 * Global platforms drop on Pacific midnight (12:30 PM IST) or Apple/US windows,
 * while Indian OTTs and Indian originals drop at 12:00 AM IST midnight.
 */
const PLATFORM_IST_DROP_TIMES = {
  nfx: { global: { hour: 12, minute: 30 }, indian: { hour: 0, minute: 0 } },
  prv: { global: { hour: 5, minute: 30 }, indian: { hour: 0, minute: 0 } },
  jhs: { global: { hour: 6, minute: 30 }, indian: { hour: 0, minute: 0 } },
  aha: { global: { hour: 0, minute: 0 }, indian: { hour: 0, minute: 0 } },
  zee: { global: { hour: 0, minute: 0 }, indian: { hour: 0, minute: 0 } },
  snl: { global: { hour: 0, minute: 0 }, indian: { hour: 0, minute: 0 } },
  etv: { global: { hour: 0, minute: 0 }, indian: { hour: 0, minute: 0 } },
  snx: { global: { hour: 0, minute: 0 }, indian: { hour: 0, minute: 0 } },
  atp: { global: { hour: 5, minute: 30 }, indian: { hour: 5, minute: 30 } },
  cru: { global: { hour: 21, minute: 30 }, indian: { hour: 21, minute: 30 } }
};

export function nowInIST(baseDate = new Date()) {
  return new Date(baseDate.getTime() + IST_OFFSET_MS);
}

export function getISTDateString(baseDate = new Date()) {
  return nowInIST(baseDate).toISOString().slice(0, 10);
}

export function formatISTNow(baseDate = new Date()) {
  const ist = nowInIST(baseDate);
  const datePart = ist.toISOString().slice(0, 10);
  const hh = ist.getUTCHours();
  const mm = String(ist.getUTCMinutes()).padStart(2, '0');
  const ss = String(ist.getUTCSeconds()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return {
    iso: `${datePart}T${String(hh).padStart(2, '0')}:${mm}:${ss}+05:30`,
    date: datePart,
    timeLabel: `${h12}:${mm} ${ampm} IST`,
    fullLabel: `${formatShortDate(datePart)} · ${h12}:${mm} ${ampm} IST`
  };
}

export function getRecentISTDates(days = 14) {
  const clamped = Math.max(1, Math.min(30, Number(days) || 14));
  const istNow = nowInIST();
  const dates = [];
  for (let i = 0; i < clamped; i++) {
    const d = new Date(istNow.getTime() - i * 86400000);
    dates.push(d.toISOString().slice(0, 10));
  }
  return dates;
}

export function formatShortDate(dateStr) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${weekdays[dt.getUTCDay()]}, ${months[dt.getUTCMonth()]} ${d}`;
}

export function formatDayHeading(dateStr, todayIST = getISTDateString()) {
  const short = formatShortDate(dateStr);
  if (dateStr === todayIST) return `Today · ${short}`;
  const [ty, tm, td] = todayIST.split('-').map(Number);
  const yest = new Date(Date.UTC(ty, tm - 1, td) - 86400000).toISOString().slice(0, 10);
  if (dateStr === yest) return `Yesterday · ${short}`;
  return short;
}

export function formatTime12hIST(hour, minute) {
  const h = Number(hour) || 0;
  const m = Number(minute) || 0;
  const ampm = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${ampm} IST`;
}

/**
 * Builds an IST drop timestamp for a title discovered on `dateStr` (YYYY-MM-DD).
 * Ensures today's drops never appear in the future relative to current IST clock.
 */
export function buildISTDropMeta({
  dateStr,
  platformId,
  isIndianOrigin = false,
  exactIso = null,
  orderOffsetMinutes = 0
}) {
  const todayIST = getISTDateString();
  const safeDate = /^\d{4}-\d{2}-\d{2}$/.test(dateStr || '') ? dateStr : todayIST;

  if (exactIso) {
    const parsed = new Date(exactIso);
    if (!Number.isNaN(parsed.getTime())) {
      const ist = nowInIST(parsed);
      const d = ist.toISOString().slice(0, 10);
      const hr = ist.getUTCHours();
      const mn = ist.getUTCMinutes();
      return {
        releaseDateIST: d,
        releaseTimeIST: formatTime12hIST(hr, mn),
        releaseIsoIST: `${d}T${String(hr).padStart(2, '0')}:${String(mn).padStart(2, '0')}:00+05:30`,
        releaseTimestampMs: parsed.getTime(),
        dayLabel: formatDayHeading(d, todayIST),
        shortDate: formatShortDate(d),
        isToday: d === todayIST
      };
    }
  }

  const slot = PLATFORM_IST_DROP_TIMES[platformId] || {
    global: { hour: 0, minute: 0 },
    indian: { hour: 0, minute: 0 }
  };
  let { hour, minute } = isIndianOrigin ? slot.indian : slot.global;

  // Clamp today's scheduled drop time so live drops never show future IST times
  if (safeDate === todayIST) {
    const istNow = nowInIST();
    const curHour = istNow.getUTCHours();
    const curMinute = istNow.getUTCMinutes();
    if (hour > curHour || (hour === curHour && minute > curMinute)) {
      hour = 0;
      minute = 0;
    }
  }

  const iso = `${safeDate}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`;
  const baseMs = new Date(iso).getTime();
  // Tiny deterministic sub-minute offset preserves intra-day freshness ordering without changing displayed minute
  const sortMs = baseMs - Math.min(orderOffsetMinutes, 50) * 1000;

  return {
    releaseDateIST: safeDate,
    releaseTimeIST: formatTime12hIST(hour, minute),
    releaseIsoIST: iso,
    releaseTimestampMs: sortMs,
    dayLabel: formatDayHeading(safeDate, todayIST),
    shortDate: formatShortDate(safeDate),
    isToday: safeDate === todayIST
  };
}
