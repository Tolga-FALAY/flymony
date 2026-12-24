/**
 * Shared helpers for Guest Loyalty, Promises, Parametric Locations & Attendance Stats
 */

export const LOYALTY_LEVELS = [
  { value: 0, label: 'Belirtilmemiş', shortLabel: '', icon: '', color: '#64748b', bg: '#f1f5f9', border: '#cbd5e1' },
  { value: 1, label: 'Beğenen', shortLabel: 'Beğenen', icon: '⭐', color: '#ca8a04', bg: 'rgba(234, 179, 8, 0.16)', border: 'rgba(234, 179, 8, 0.45)' },
  { value: 2, label: 'Çok Seven', shortLabel: 'Çok Seven', icon: '💙', color: '#2563eb', bg: 'rgba(37, 99, 235, 0.13)', border: 'rgba(37, 99, 235, 0.42)' },
  { value: 3, label: 'Süper Fan', shortLabel: 'Süper Fan', icon: '🔥', color: '#dc2626', bg: 'rgba(239, 68, 68, 0.14)', border: 'rgba(239, 68, 68, 0.45)' }
];

export const getLoyaltyMeta = (level) => {
  const num = Number(level || 0);
  return LOYALTY_LEVELS.find(l => l.value === num) || LOYALTY_LEVELS[0];
};

export const PROMISE_STATUSES = [
  { value: 'Bekliyor', icon: '⏳', color: '#0369a1', bg: 'rgba(14, 165, 233, 0.13)', border: 'rgba(14, 165, 233, 0.35)' },
  { value: 'Davet Edildi', icon: '📩', color: '#7c3aed', bg: 'rgba(139, 92, 246, 0.14)', border: 'rgba(139, 92, 246, 0.38)' },
  { value: 'Geldi', icon: '✅', color: '#047857', bg: 'rgba(16, 185, 129, 0.14)', border: 'rgba(16, 185, 129, 0.38)' },
  { value: 'İptal', icon: '⏸️', color: '#64748b', bg: 'rgba(100, 116, 139, 0.12)', border: 'rgba(100, 116, 139, 0.3)' }
];

export const getPromiseStatusMeta = (status) => {
  return PROMISE_STATUSES.find(s => s.value === status) || PROMISE_STATUSES[0];
};

export const isPromiseActive = (p) => {
  return p && (p.Status === 'Bekliyor' || p.Status === 'Davet Edildi');
};

export function normalizeTrText(str) {
  if (!str) return '';
  return String(str)
    .trim()
    .replace(/İ/g, 'i')
    .replace(/I/g, 'i')
    .replace(/ı/g, 'i')
    .replace(/Ğ/g, 'g')
    .replace(/ğ/g, 'g')
    .replace(/Ü/g, 'u')
    .replace(/ü/g, 'u')
    .replace(/Ş/g, 's')
    .replace(/ş/g, 's')
    .replace(/Ö/g, 'o')
    .replace(/ö/g, 'o')
    .replace(/Ç/g, 'c')
    .replace(/ç/g, 'c')
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

export function formatIsoDateLocal(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTrDate(dateStr) {
  if (!dateStr) return '-';
  const d = new Date(dateStr);
  if (isNaN(d.getTime())) return dateStr;
  return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', year: 'numeric' });
}

export function parseLocalDate(dateStr) {
  if (!dateStr) return null;
  const s = String(dateStr).trim();
  const isoMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    return new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
  }
  const d = new Date(s);
  if (isNaN(d.getTime())) return null;
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function daysDiffFromToday(dateStr) {
  const target = parseLocalDate(dateStr);
  if (!target) return null;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

export function formatDaysSinceLastGig(daysSinceLast, compact = false) {
  if (daysSinceLast === null || daysSinceLast === undefined) return '';
  if (daysSinceLast === 0) return 'Bugün';
  if (daysSinceLast === -1) return 'Yarın';
  if (daysSinceLast < -1) return 'Gelecek';
  return compact ? `${daysSinceLast}g` : `${daysSinceLast} gün önce`;
}

export function getPromiseShortcutDates() {
  const now = new Date();
  now.setHours(0, 0, 0, 0);

  const nextWeek = new Date(now);
  nextWeek.setDate(nextWeek.getDate() + 7);

  const twoWeeks = new Date(now);
  twoWeeks.setDate(twoWeeks.getDate() + 14);

  const nextMonthStart = new Date(now.getFullYear(), now.getMonth() + 1, 1);

  // "Havalar Isınınca": 1 Mayıs (eğer Mayıs-Eylül arasıysa 1 Mayıs gelecek yıl değil, 1 Haziran veya gelecek yıl 1 Mayıs)
  let warmSeason = new Date(now.getFullYear(), 4, 1); // May 1
  if (warmSeason <= now) {
    warmSeason = new Date(now.getFullYear() + 1, 4, 1);
  }

  return [
    { key: 'next_week', label: 'Haftaya (+7g)', date: formatIsoDateLocal(nextWeek) },
    { key: 'two_weeks', label: '2 Hafta', date: formatIsoDateLocal(twoWeeks) },
    { key: 'next_month', label: 'Gelecek Ay Başı', date: formatIsoDateLocal(nextMonthStart) },
    { key: 'warm_weather', label: 'Havalar Isınınca', date: formatIsoDateLocal(warmSeason) }
  ];
}

export function computeGuestAttendanceStats(guestId, gigs) {
  const targetId = Number(guestId);
  const attended = (gigs || [])
    .filter(gig => (gig.Guests || []).some(g => Number(g.GuestID || g.guestId) === targetId))
    .map(gig => {
      const parsed = parseLocalDate(gig.GigDate);
      return {
        gigId: gig.GigID,
        dateStr: gig.GigDate,
        dateMs: parsed ? parsed.getTime() : NaN,
        venueName: gig.VenueName || '-',
        cityName: gig.CityName || ''
      };
    })
    .filter(x => !isNaN(x.dateMs))
    .sort((a, b) => b.dateMs - a.dateMs);

  const totalCount = attended.length;
  if (totalCount === 0) {
    return {
      totalCount: 0,
      lastGig: null,
      daysSinceLast: null,
      avgIntervalDays: null,
      isOverdueRhythm: false
    };
  }

  const lastGig = attended[0];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const lastDate = new Date(lastGig.dateMs);
  lastDate.setHours(0, 0, 0, 0);
  const daysSinceLast = Math.round((today.getTime() - lastDate.getTime()) / (1000 * 60 * 60 * 24));

  let avgIntervalDays = null;
  if (totalCount >= 2) {
    const firstMs = attended[attended.length - 1].dateMs;
    const spanDays = Math.max(1, Math.round((lastGig.dateMs - firstMs) / (1000 * 60 * 60 * 24)));
    avgIntervalDays = Math.max(1, Math.round(spanDays / (totalCount - 1)));
  }

  const isOverdueRhythm = avgIntervalDays !== null && daysSinceLast > Math.max(14, Math.round(avgIntervalDays * 1.4));

  return {
    totalCount,
    lastGig,
    daysSinceLast,
    avgIntervalDays,
    isOverdueRhythm
  };
}

export function formatGuestLocationDisplay(guest, country = 'CY') {
  if (!guest) return '';
  if (country === 'CY') {
    if (guest.CyprusCityName) {
      return guest.CyprusDistrictName
        ? `${guest.CyprusCityName}\n${guest.CyprusDistrictName}`
        : guest.CyprusCityName;
    }
    return guest.City || '';
  } else {
    if (guest.TurkeyCityName) {
      return guest.TurkeyDistrictName
        ? `${guest.TurkeyCityName}\n${guest.TurkeyDistrictName}`
        : guest.TurkeyCityName;
    }
    return guest.CityTR || '';
  }
}

export function cleanPhoneForWhatsapp(phone) {
  if (!phone) return '';
  let cleaned = String(phone).replace(/\D/g, '');
  if (cleaned.length === 10 && cleaned.startsWith('5')) {
    cleaned = '90' + cleaned;
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    cleaned = '90' + cleaned.substring(1);
  }
  return cleaned;
}

export function extractInstagramUsername(url) {
  if (!url) return '';
  const match = String(url).match(/(?:instagram\.com\/|instagr\.am\/)([a-zA-Z0-9_.]+)/i);
  return match ? match[1] : '';
}
