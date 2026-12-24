import React, { useState, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';
import PromiseModal from './PromiseModal';
import { getUploadsUrl } from '../utils/chordUtils';
import {
  LOYALTY_LEVELS,
  getLoyaltyMeta,
  PROMISE_STATUSES,
  getPromiseStatusMeta,
  isPromiseActive,
  normalizeTrText,
  formatIsoDateLocal,
  formatTrDate,
  daysDiffFromToday,
  formatDaysSinceLastGig,
  computeGuestAttendanceStats,
  formatGuestLocationDisplay,
  cleanPhoneForWhatsapp,
  extractInstagramUsername
} from '../utils/guestMeta';

export default function InviteTracker() {
  const [guests, setGuests] = useState([...(store.guests || [])]);
  const [gigs, setGigs] = useState([...(store.gigs || [])]);
  const [venues, setVenues] = useState([...(store.venues || [])]);
  const [guestPromises, setGuestPromises] = useState([...(store.guestPromises || [])]);
  const [locationCities, setLocationCities] = useState([...(store.locationCities || [])]);
  const [locationDistricts, setLocationDistricts] = useState([...(store.locationDistricts || [])]);

  const [activeSubTab, setActiveSubTab] = useState('promises'); // 'general' | 'promises' | 'regions' | 'fans'

  // Promise Modal State
  const [promiseModalOpen, setPromiseModalOpen] = useState(false);
  const [editingPromise, setEditingPromise] = useState(null);
  const [lockedPromiseGuest, setLockedPromiseGuest] = useState(null);

  // Contact Modal & Photo Zoom
  const [contactModal, setContactModal] = useState(null); // { guest, promise? }
  const [zoomedProfilePic, setZoomedProfilePic] = useState(null);

  // Sub-tab 1 (General) Filters
  const [generalSearch, setGeneralSearch] = useState('');
  const [generalStatusFilter, setGeneralStatusFilter] = useState('active'); // 'active' | 'all' | 'Bekliyor' | 'Davet Edildi' | 'Geldi' | 'İptal'

  // Sub-tab 2 (Dated Promises - Zamanı Gelenler) Filters
  const [promiseSearch, setPromiseSearch] = useState('');
  const [promiseStatusFilter, setPromiseStatusFilter] = useState('active'); // 'active' | 'all' | 'Bekliyor' | 'Davet Edildi' | 'Geldi' | 'İptal'

  // Sub-tab 4 (Fans) Filters
  const [fanSearch, setFanSearch] = useState('');
  const [fanLoyaltyFilter, setFanLoyaltyFilter] = useState('any_fan'); // 'any_fan' | '3' | '2' | '1' | 'all'
  const [fanDaysFilter, setFanDaysFilter] = useState('all'); // 'all' | '15' | '30' | '60' | '90' | 'never' | 'overdue_rhythm'
  const [fanCityFilter, setFanCityFilter] = useState('');
  const [fanExcludeRecentInvite, setFanExcludeRecentInvite] = useState(false);
  const [fanSortBy, setFanSortBy] = useState('days_desc'); // 'days_desc' | 'loyalty_desc' | 'count_desc' | 'name_asc'

  // Sub-tab 3 (Regions) Filters
  const [regionPromiseSearch, setRegionPromiseSearch] = useState('');
  const [regionPromiseStatusFilter, setRegionPromiseStatusFilter] = useState('active'); // 'active' | 'all' | 'Bekliyor' | 'Davet Edildi' | 'Geldi' | 'İptal'
  const [regionCountry, setRegionCountry] = useState('CY');
  const [regionCityId, setRegionCityId] = useState('');
  const [regionDistrictId, setRegionDistrictId] = useState('');
  const [regionFansOnly, setRegionFansOnly] = useState(false);
  const [regionSearch, setRegionSearch] = useState('');

  useEffect(() => {
    const sync = () => {
      setGuests([...(store.guests || [])]);
      setGigs([...(store.gigs || [])]);
      setVenues([...(store.venues || [])]);
      setGuestPromises([...(store.guestPromises || [])]);
      setLocationCities([...(store.locationCities || [])]);
      setLocationDistricts([...(store.locationDistricts || [])]);
    };
    if (store.isLoaded) {
      sync();
    } else {
      store.load().then(sync);
    }
    window.addEventListener('store-updated', sync);
    return () => window.removeEventListener('store-updated', sync);
  }, []);

  useEffect(() => {
    if (!zoomedProfilePic && !contactModal) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (zoomedProfilePic) setZoomedProfilePic(null);
        else if (contactModal) setContactModal(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [zoomedProfilePic, contactModal]);

  const guestMap = useMemo(() => {
    const map = new Map();
    guests.forEach(g => map.set(Number(g.GuestID), g));
    return map;
  }, [guests]);

  const venueMap = useMemo(() => {
    const map = new Map();
    venues.forEach(v => map.set(Number(v.VenueID), v));
    return map;
  }, [venues]);

  const attendanceMap = useMemo(() => {
    const map = new Map();
    guests.forEach(g => {
      map.set(Number(g.GuestID), computeGuestAttendanceStats(g.GuestID, gigs));
    });
    return map;
  }, [guests, gigs]);

  const activePromisesByGuest = useMemo(() => {
    const map = new Map();
    guestPromises.forEach(p => {
      if (!isPromiseActive(p)) return;
      const gid = Number(p.GuestID);
      if (!map.has(gid)) map.set(gid, []);
      map.get(gid).push(p);
    });
    return map;
  }, [guestPromises]);

  const cyCities = useMemo(() => locationCities.filter(c => c.Country === 'CY'), [locationCities]);
  const trCities = useMemo(() => locationCities.filter(c => c.Country === 'TR'), [locationCities]);

  const hasPromiseDate = (p) => Boolean(p && p.TargetDate && String(p.TargetDate).trim());
  const hasPromiseLocation = (p) => Boolean(p && ((p.TargetCityName && p.TargetCityName.trim()) || p.TargetVenueID));

  // Tab Badges / Counts
  const generalPromisesAll = useMemo(
    () => guestPromises.filter(p => !hasPromiseDate(p) && !hasPromiseLocation(p)),
    [guestPromises]
  );
  const activeGeneralPromises = useMemo(
    () => generalPromisesAll.filter(isPromiseActive),
    [generalPromisesAll]
  );

  const datedPromisesAll = useMemo(
    () => guestPromises.filter(p => hasPromiseDate(p)),
    [guestPromises]
  );
  const activeDatedPromises = useMemo(
    () => datedPromisesAll.filter(isPromiseActive),
    [datedPromisesAll]
  );
  const overdueOrTodayCount = useMemo(() => {
    return activeDatedPromises.filter(p => {
      const diff = daysDiffFromToday(p.TargetDate);
      return diff !== null && diff <= 0;
    }).length;
  }, [activeDatedPromises]);

  const fansAll = useMemo(() => guests.filter(g => Number(g.LoyaltyLevel || 0) >= 1), [guests]);
  const allLocationPromises = useMemo(
    () => guestPromises.filter(p => hasPromiseLocation(p)),
    [guestPromises]
  );
  const locationTriggeredPromises = useMemo(
    () => allLocationPromises.filter(isPromiseActive),
    [allLocationPromises]
  );

  // Actions
  const openGuestCard = (guest) => {
    if (!guest) return;
    window.dispatchEvent(new CustomEvent('open-guest-modal-from-external', {
      detail: { guest, keepCurrentTab: true }
    }));
  };

  const openNewPromiseModal = (guest = null) => {
    setEditingPromise(null);
    setLockedPromiseGuest(guest);
    setPromiseModalOpen(true);
  };

  const openEditPromiseModal = (promise) => {
    setEditingPromise(promise);
    setLockedPromiseGuest(guestMap.get(Number(promise.GuestID)) || null);
    setPromiseModalOpen(true);
  };

  const handleMarkGuestInvited = async (guestId, promiseObj = null) => {
    const guest = guestMap.get(Number(guestId));
    const isAlreadyInvited = Boolean(guest?.LastInvitedAt) || Boolean(promiseObj && promiseObj.Status === 'Davet Edildi');

    try {
      if (isAlreadyInvited) {
        const confirmed = window.confirm(
          `${guest?.FullName || 'Bu misafir'} için davet işaretini kaldırmak ister misiniz?`
        );
        if (!confirmed) return false;

        await api.markGuestInvited(guestId, true);
        store.markGuestInvited(guestId, '');

        const promisesToRevert = promiseObj
          ? (promiseObj.Status === 'Davet Edildi' ? [promiseObj] : [])
          : (activePromisesByGuest.get(Number(guestId)) || []).filter(p => p.Status === 'Davet Edildi');

        for (const p of promisesToRevert) {
          const updated = await api.updateGuestPromise(p.PromiseID, {
            ...p,
            Status: 'Bekliyor'
          });
          store.updateGuestPromise(p.PromiseID, updated);
        }
        return true;
      }

      const res = await api.markGuestInvited(guestId, false);
      store.markGuestInvited(guestId, res.LastInvitedAt);
      if (promiseObj && isPromiseActive(promiseObj) && promiseObj.Status !== 'Davet Edildi') {
        const updated = await api.updateGuestPromise(promiseObj.PromiseID, {
          ...promiseObj,
          Status: 'Davet Edildi'
        });
        store.updateGuestPromise(promiseObj.PromiseID, updated);
      }
      return true;
    } catch (err) {
      alert('Davet güncelleme hatası: ' + err.message);
      return false;
    }
  };

  const handleQuickPromiseStatus = async (promiseObj, newStatus) => {
    try {
      const updated = await api.updateGuestPromise(promiseObj.PromiseID, {
        ...promiseObj,
        Status: newStatus
      });
      store.updateGuestPromise(promiseObj.PromiseID, updated);
      if (newStatus === 'Davet Edildi') {
        const res = await api.markGuestInvited(promiseObj.GuestID);
        store.markGuestInvited(promiseObj.GuestID, res.LastInvitedAt);
      }
    } catch (err) {
      alert('Durum güncelleme hatası: ' + err.message);
    }
  };

  const handleSnoozePromise = async (promiseObj, daysToAdd) => {
    try {
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      let baseDate = today;
      if (promiseObj.TargetDate) {
        const parsed = new Date(promiseObj.TargetDate);
        if (!isNaN(parsed.getTime()) && parsed > today) {
          baseDate = parsed;
        }
      }
      const nextDate = new Date(baseDate);
      nextDate.setDate(nextDate.getDate() + daysToAdd);
      const nextIso = formatIsoDateLocal(nextDate);

      const updated = await api.updateGuestPromise(promiseObj.PromiseID, {
        ...promiseObj,
        TargetDate: nextIso,
        Status: 'Bekliyor'
      });
      store.updateGuestPromise(promiseObj.PromiseID, updated);
    } catch (err) {
      alert('Erteleme hatası: ' + err.message);
    }
  };

  const handleDeletePromise = async (promiseObj) => {
    if (!window.confirm('Bu geliş sözü kaydını silmek istediğinize emin misiniz?')) return;
    try {
      await api.deleteGuestPromise(promiseObj.PromiseID);
      store.removeGuestPromise(promiseObj.PromiseID);
    } catch (err) {
      alert('Silme hatası: ' + err.message);
    }
  };

  // --- SUB-TAB 1: Genel (Ne tarih ne bölge/mekân girilmiş sözler) ---
  const filteredGeneralPromises = useMemo(() => {
    const q = normalizeTrText(generalSearch);
    const list = generalPromisesAll.filter(p => {
      if (generalStatusFilter === 'active' && !isPromiseActive(p)) return false;
      if (generalStatusFilter !== 'active' && generalStatusFilter !== 'all' && p.Status !== generalStatusFilter) return false;
      if (q) {
        const guest = guestMap.get(Number(p.GuestID));
        const haystack = normalizeTrText([guest?.FullName, p.GuestFullName, p.Note].filter(Boolean).join(' '));
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
    return list.sort((a, b) => {
      const aActive = isPromiseActive(a) ? 0 : 1;
      const bActive = isPromiseActive(b) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return new Date(b.CreatedAt || 0) - new Date(a.CreatedAt || 0);
    });
  }, [generalPromisesAll, generalStatusFilter, generalSearch, guestMap]);

  // --- SUB-TAB 2: Zamanı Gelenler (Tarih girilmiş sözler -> 4 zaman grubu) ---
  const filteredDatedPromises = useMemo(() => {
    const q = normalizeTrText(promiseSearch);
    const list = datedPromisesAll.filter(p => {
      if (promiseStatusFilter === 'active' && !isPromiseActive(p)) return false;
      if (promiseStatusFilter !== 'active' && promiseStatusFilter !== 'all' && p.Status !== promiseStatusFilter) return false;

      if (q) {
        const guest = guestMap.get(Number(p.GuestID));
        const venue = p.TargetVenueID ? venueMap.get(Number(p.TargetVenueID)) : null;
        const haystack = normalizeTrText([
          guest?.FullName,
          p.GuestFullName,
          p.Note,
          p.TargetCityName,
          p.TargetVenueName,
          venue?.VenueName
        ].filter(Boolean).join(' '));
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const aActive = isPromiseActive(a) ? 0 : 1;
      const bActive = isPromiseActive(b) ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return (a.TargetDate || '').localeCompare(b.TargetDate || '');
    });
  }, [datedPromisesAll, promiseStatusFilter, promiseSearch, guestMap, venueMap]);

  const groupedDatedPromises = useMemo(() => {
    const buckets = [
      { key: 'this_week', title: '🔥 Bu Hafta', items: [] },
      { key: 'next_week', title: '📅 Gelecek Hafta', items: [] },
      { key: 'one_month', title: '🗓️ Bir Ay', items: [] },
      { key: 'later', title: '⏳ Sonrası', items: [] }
    ];
    filteredDatedPromises.forEach(p => {
      const diff = daysDiffFromToday(p.TargetDate);
      if (diff === null || diff <= 8) {
        buckets[0].items.push(p);
      } else if (diff <= 15) {
        buckets[1].items.push(p);
      } else if (diff <= 32) {
        buckets[2].items.push(p);
      } else {
        buckets[3].items.push(p);
      }
    });
    return buckets.filter(b => b.items.length > 0);
  }, [filteredDatedPromises]);

  // --- SUB-TAB 2: Filtered & Sorted Fans ---
  const filteredFans = useMemo(() => {
    const q = normalizeTrText(fanSearch);
    const cityNorm = normalizeTrText(fanCityFilter);
    const nowMs = Date.now();
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;

    const list = guests.filter(g => {
      const lvl = Number(g.LoyaltyLevel || 0);
      if (fanLoyaltyFilter === 'any_fan' && lvl < 1) return false;
      if (['1', '2', '3'].includes(fanLoyaltyFilter) && lvl !== Number(fanLoyaltyFilter)) return false;

      const stats = attendanceMap.get(Number(g.GuestID)) || { totalCount: 0, daysSinceLast: null, isOverdueRhythm: false };
      if (fanDaysFilter === 'never' && stats.totalCount > 0) return false;
      if (fanDaysFilter === 'overdue_rhythm' && !stats.isOverdueRhythm) return false;
      if (['15', '30', '60', '90'].includes(fanDaysFilter)) {
        const minDays = Number(fanDaysFilter);
        if (stats.daysSinceLast !== null && stats.daysSinceLast < minDays) return false;
      }

      if (cityNorm) {
        const guestCities = normalizeTrText([
          g.CyprusCityName,
          g.CyprusDistrictName,
          g.City,
          g.TurkeyCityName,
          g.TurkeyDistrictName,
          g.CityTR
        ].filter(Boolean).join(' '));
        if (!guestCities.includes(cityNorm)) return false;
      }

      if (fanExcludeRecentInvite && g.LastInvitedAt) {
        const invMs = new Date(g.LastInvitedAt).getTime();
        if (!isNaN(invMs) && (nowMs - invMs) < fourteenDaysMs) return false;
      }

      if (q) {
        const relNames = (g.RelatedGuestIDs || [])
          .map(rid => guestMap.get(Number(rid))?.FullName)
          .filter(Boolean)
          .join(' ');
        const haystack = normalizeTrText([
          g.FullName,
          g.Notes,
          g.CyprusCityName,
          g.CyprusDistrictName,
          g.City,
          g.TurkeyCityName,
          g.TurkeyDistrictName,
          g.CityTR,
          g.SchoolName,
          g.DepartmentName,
          relNames
        ].filter(Boolean).join(' '));
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    return list.sort((a, b) => {
      const sa = attendanceMap.get(Number(a.GuestID)) || { totalCount: 0, daysSinceLast: null };
      const sb = attendanceMap.get(Number(b.GuestID)) || { totalCount: 0, daysSinceLast: null };

      if (fanSortBy === 'days_desc') {
        const da = sa.daysSinceLast === null ? 999999 : sa.daysSinceLast;
        const db = sb.daysSinceLast === null ? 999999 : sb.daysSinceLast;
        if (db !== da) return db - da;
        return Number(b.LoyaltyLevel || 0) - Number(a.LoyaltyLevel || 0);
      }
      if (fanSortBy === 'loyalty_desc') {
        const diffLvl = Number(b.LoyaltyLevel || 0) - Number(a.LoyaltyLevel || 0);
        if (diffLvl !== 0) return diffLvl;
        const da = sa.daysSinceLast === null ? 999999 : sa.daysSinceLast;
        const db = sb.daysSinceLast === null ? 999999 : sb.daysSinceLast;
        return db - da;
      }
      if (fanSortBy === 'count_desc') {
        if (sb.totalCount !== sa.totalCount) return sb.totalCount - sa.totalCount;
        return Number(b.LoyaltyLevel || 0) - Number(a.LoyaltyLevel || 0);
      }
      return (a.FullName || '').localeCompare(b.FullName || '', 'tr');
    });
  }, [guests, fanLoyaltyFilter, fanDaysFilter, fanCityFilter, fanExcludeRecentInvite, fanSearch, fanSortBy, attendanceMap, guestMap]);

  // --- SUB-TAB 3: Region Promises Grouped + Region Resident Lookup ---
  const filteredLocationPromises = useMemo(() => {
    const q = normalizeTrText(regionPromiseSearch);
    return allLocationPromises.filter(p => {
      if (regionPromiseStatusFilter === 'active' && !isPromiseActive(p)) return false;
      if (regionPromiseStatusFilter !== 'active' && regionPromiseStatusFilter !== 'all' && p.Status !== regionPromiseStatusFilter) return false;
      if (q) {
        const guest = guestMap.get(Number(p.GuestID));
        const venue = p.TargetVenueID ? venueMap.get(Number(p.TargetVenueID)) : null;
        const haystack = normalizeTrText([
          guest?.FullName,
          p.GuestFullName,
          p.Note,
          p.TargetCityName,
          p.TargetVenueName,
          venue?.VenueName
        ].filter(Boolean).join(' '));
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [allLocationPromises, regionPromiseStatusFilter, regionPromiseSearch, guestMap, venueMap]);

  const groupedLocationPromises = useMemo(() => {
    const groups = new Map();
    filteredLocationPromises.forEach(p => {
      const venue = p.TargetVenueID ? venueMap.get(Number(p.TargetVenueID)) : null;
      const cityLabel = p.TargetCityName || venue?.CityName || 'Belirsiz Şehir';
      const venueLabel = p.TargetVenueName || venue?.VenueName || '';
      const key = venueLabel ? `${cityLabel} • ${venueLabel}` : cityLabel;
      if (!groups.has(key)) {
        groups.set(key, { key, cityLabel, venueLabel, items: [] });
      }
      groups.get(key).items.push(p);
    });
    return Array.from(groups.values()).sort((a, b) => b.items.length - a.items.length || a.key.localeCompare(b.key, 'tr'));
  }, [filteredLocationPromises, venueMap]);

  const regionCitiesForCountry = useMemo(
    () => locationCities.filter(c => c.Country === regionCountry),
    [locationCities, regionCountry]
  );

  const regionDistrictsForCity = useMemo(
    () => regionCityId ? locationDistricts.filter(d => Number(d.LocationCityID) === Number(regionCityId)) : [],
    [locationDistricts, regionCityId]
  );

  const regionResidents = useMemo(() => {
    if (!regionCityId) return [];
    const selectedCityObj = locationCities.find(c => Number(c.LocationCityID) === Number(regionCityId));
    const selectedDistObj = regionDistrictId
      ? locationDistricts.find(d => Number(d.LocationDistrictID) === Number(regionDistrictId))
      : null;
    const cityNorm = normalizeTrText(selectedCityObj?.CityName || '');
    const distNorm = normalizeTrText(selectedDistObj?.DistrictName || '');
    const q = normalizeTrText(regionSearch);

    return guests
      .filter(g => {
        if (regionFansOnly && Number(g.LoyaltyLevel || 0) < 1) return false;

        let matchCity = false;
        let matchDist = !regionDistrictId;

        if (regionCountry === 'CY') {
          if (Number(g.CyprusCityID) === Number(regionCityId)) {
            matchCity = true;
            if (regionDistrictId) {
              matchDist = Number(g.CyprusDistrictID) === Number(regionDistrictId);
            }
          } else if (cityNorm && normalizeTrText(g.City).includes(cityNorm)) {
            matchCity = true;
            if (distNorm) {
              matchDist = normalizeTrText(g.City).includes(distNorm);
            }
          }
        } else {
          if (Number(g.TurkeyCityID) === Number(regionCityId)) {
            matchCity = true;
            if (regionDistrictId) {
              matchDist = Number(g.TurkeyDistrictID) === Number(regionDistrictId);
            }
          } else if (cityNorm && normalizeTrText(g.CityTR).includes(cityNorm)) {
            matchCity = true;
            if (distNorm) {
              matchDist = normalizeTrText(g.CityTR).includes(distNorm);
            }
          }
        }

        if (!matchCity || !matchDist) return false;

        if (q) {
          const hay = normalizeTrText(`${g.FullName} ${g.Notes} ${g.SchoolName} ${g.DepartmentName}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const lvlDiff = Number(b.LoyaltyLevel || 0) - Number(a.LoyaltyLevel || 0);
        if (lvlDiff !== 0) return lvlDiff;
        const sa = attendanceMap.get(Number(a.GuestID))?.daysSinceLast ?? 999999;
        const sb = attendanceMap.get(Number(b.GuestID))?.daysSinceLast ?? 999999;
        return sb - sa;
      });
  }, [guests, regionCountry, regionCityId, regionDistrictId, regionFansOnly, regionSearch, locationCities, locationDistricts, attendanceMap]);

  // Helper to render guest avatar
  const renderAvatar = (guest, size = 34) => {
    const pic = guest?.ProfilePicture ? getUploadsUrl(guest.ProfilePicture) : '';
    if (pic) {
      return (
        <img
          src={pic}
          alt={guest.FullName}
          onClick={(e) => {
            e.stopPropagation();
            setZoomedProfilePic({ src: pic, name: guest.FullName });
          }}
          title="Fotoğrafı büyüt"
          style={{
            width: `${size}px`,
            height: `${size}px`,
            borderRadius: '50%',
            objectFit: 'cover',
            border: '1.5px solid var(--border-strong)',
            cursor: 'pointer',
            flexShrink: 0
          }}
        />
      );
    }
    return (
      <div
        style={{
          width: `${size}px`,
          height: `${size}px`,
          borderRadius: '50%',
          background: 'var(--surface-muted)',
          border: '1px solid var(--border)',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: `${Math.round(size * 0.45)}px`,
          fontWeight: 700,
          color: 'var(--text-muted)',
          flexShrink: 0
        }}
      >
        {(guest?.FirstName || guest?.FullName || '?').charAt(0).toUpperCase()}
      </div>
    );
  };

  const renderLoyaltyPill = (level) => {
    const meta = getLoyaltyMeta(level);
    if (!meta || meta.value === 0) return null;
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          padding: '2px 7px',
          borderRadius: '999px',
          fontSize: '0.73rem',
          fontWeight: 700,
          background: meta.bg,
          color: meta.color,
          border: `1px solid ${meta.border}`,
          whiteSpace: 'nowrap'
        }}
      >
        {meta.icon} {meta.shortLabel}
      </span>
    );
  };

  const renderLastInvitedBadge = (lastInvitedAt, guest = null, promiseObj = null) => {
    if (!lastInvitedAt) return null;
    const diff = daysDiffFromToday(lastInvitedAt);
    const daysAgo = diff !== null ? Math.abs(diff) : null;
    const label = daysAgo === 0 ? 'Bugün davet edildi' : (daysAgo !== null ? `${daysAgo}g önce davet edildi` : formatTrDate(lastInvitedAt));
    return (
      <span
        onClick={guest ? (e) => { e.stopPropagation(); handleMarkGuestInvited(guest.GuestID, promiseObj); } : undefined}
        title={guest ? `Son davet tarihi: ${formatTrDate(lastInvitedAt)} • Daveti kaldırmak için tıklayın` : `Son davet tarihi: ${formatTrDate(lastInvitedAt)}`}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '3px',
          padding: '2px 7px',
          borderRadius: '999px',
          fontSize: '0.72rem',
          fontWeight: 600,
          background: 'rgba(139, 92, 246, 0.1)',
          color: '#6d28d9',
          border: '1px solid rgba(139, 92, 246, 0.28)',
          whiteSpace: 'nowrap',
          cursor: guest ? 'pointer' : 'default'
        }}
      >
        📩 {label}
      </span>
    );
  };

  const superFanCount = fansAll.filter(g => Number(g.LoyaltyLevel) === 3).length;
  const veryLikeCount = fansAll.filter(g => Number(g.LoyaltyLevel) === 2).length;
  const likeCount = fansAll.filter(g => Number(g.LoyaltyLevel) === 1).length;
  const missed30Count = fansAll.filter(g => {
    const s = attendanceMap.get(Number(g.GuestID));
    return !s || s.daysSinceLast === null || s.daysSinceLast >= 30;
  }).length;

  // Compact box card renderer shared across Genel, Zamanı Gelenler, Bölge/Mekân
  const renderCompactPromiseCard = (p, { showTimingBadge = false, showSnooze = false, showLocationMeta = false } = {}) => {
    const guest = guestMap.get(Number(p.GuestID));
    const stats = attendanceMap.get(Number(p.GuestID));
    const stMeta = getPromiseStatusMeta(p.Status);
    const active = isPromiseActive(p);
    const diff = daysDiffFromToday(p.TargetDate);
    const venueName = p.TargetVenueName || (p.TargetVenueID ? venueMap.get(Number(p.TargetVenueID))?.VenueName : '');

    let timingBadge = null;
    if (showTimingBadge && active && diff !== null) {
      if (diff < 0) {
        timingBadge = { text: `⚠️ ${Math.abs(diff)}g geçti`, bg: 'rgba(239,68,68,0.14)', color: '#dc2626', border: 'rgba(239,68,68,0.4)' };
      } else if (diff === 0) {
        timingBadge = { text: '🔥 Bugün', bg: 'rgba(239,68,68,0.16)', color: '#dc2626', border: 'rgba(239,68,68,0.45)' };
      } else if (diff <= 8) {
        timingBadge = { text: `🔥 ${diff}g kaldı`, bg: 'rgba(245,158,11,0.16)', color: '#b45309', border: 'rgba(245,158,11,0.45)' };
      } else {
        timingBadge = { text: `📅 ${diff}g kaldı`, bg: 'rgba(14,165,233,0.12)', color: '#0369a1', border: 'rgba(14,165,233,0.35)' };
      }
    }

    const isUrgent = showTimingBadge && active && diff !== null && diff <= 0;

    return (
      <div
        key={p.PromiseID}
        style={{
          background: 'var(--surface)',
          borderRadius: '10px',
          padding: '0.6rem 0.7rem',
          border: `1px solid ${isUrgent ? 'rgba(239,68,68,0.45)' : 'var(--border)'}`,
          borderLeft: isUrgent ? '3px solid #ef4444' : undefined,
          opacity: active ? 1 : 0.75,
          display: 'flex',
          flexDirection: 'column',
          gap: '0.32rem'
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', minWidth: 0, flexWrap: 'wrap' }}>
            {renderAvatar(guest, 28)}
            <button
              type="button"
              onClick={() => guest && openGuestCard(guest)}
              style={{ background: 'none', border: 'none', padding: 0, fontWeight: 700, fontSize: '0.86rem', color: 'var(--primary-strong)', cursor: guest ? 'pointer' : 'default', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              title="Misafir kartını aç"
            >
              {guest?.FullName || p.GuestFullName || `Misafir #${p.GuestID}`}
            </button>
            {guest && renderLoyaltyPill(guest.LoyaltyLevel)}
            {timingBadge && (
              <span style={{ padding: '1px 6px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 700, background: timingBadge.bg, color: timingBadge.color, border: `1px solid ${timingBadge.border}`, whiteSpace: 'nowrap' }}>
                {timingBadge.text}
              </span>
            )}
            {p.Status !== 'Bekliyor' && (
              <span style={{ padding: '1px 6px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 700, background: stMeta.bg, color: stMeta.color, border: `1px solid ${stMeta.border}`, whiteSpace: 'nowrap' }}>
                {stMeta.icon} {p.Status}
              </span>
            )}
          </div>

          <div style={{ display: 'flex', gap: '0.22rem', flexWrap: 'wrap' }}>
            {guest && (
              <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 6px', fontSize: '0.72rem' }} onClick={() => setContactModal({ guest, promise: p })} title="İletişim">
                💬
              </button>
            )}
            {active && (
              <button
                type="button"
                className="btn btn-sm btn-outline"
                style={{
                  padding: '2px 6px',
                  fontSize: '0.72rem',
                  color: '#7c3aed',
                  background: p.Status === 'Davet Edildi' ? 'rgba(139, 92, 246, 0.16)' : undefined,
                  borderColor: p.Status === 'Davet Edildi' ? 'rgba(139, 92, 246, 0.5)' : undefined
                }}
                onClick={() => handleMarkGuestInvited(p.GuestID, p)}
                title={p.Status === 'Davet Edildi' ? 'Davet edildi — daveti kaldırmak için tıklayın' : 'Davet Edildi olarak işaretle'}
              >
                📩
              </button>
            )}
            {active && showSnooze && (
              <>
                <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 5px', fontSize: '0.68rem', fontWeight: 700 }} onClick={() => handleSnoozePromise(p, 7)} title="Hatırlatmayı +1 Hafta ertele">
                  +1H
                </button>
                <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 5px', fontSize: '0.68rem', fontWeight: 700 }} onClick={() => handleSnoozePromise(p, 30)} title="Hatırlatmayı +1 Ay ertele">
                  +1A
                </button>
              </>
            )}
            {active && (
              <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 6px', fontSize: '0.72rem', color: '#047857' }} onClick={() => handleQuickPromiseStatus(p, 'Geldi')} title="Geldi">
                ✅
              </button>
            )}
            <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 6px', fontSize: '0.72rem' }} onClick={() => openEditPromiseModal(p)} title="Düzenle">
              ✏️
            </button>
            <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 6px', fontSize: '0.72rem', color: 'var(--danger)' }} onClick={() => handleDeletePromise(p)} title="Sil">
              🗑️
            </button>
          </div>
        </div>

        <div style={{ fontSize: '0.82rem', color: 'var(--text-main)', fontStyle: 'italic' }}>
          &ldquo;{p.Note}&rdquo;
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.55rem', fontSize: '0.72rem', color: 'var(--text-muted)' }}>
          {p.TargetDate && (
            <span>🗓️ <strong style={{ color: 'var(--text-main)' }}>{formatTrDate(p.TargetDate)}</strong></span>
          )}
          {showLocationMeta && (p.TargetCityName || venueName) && (
            <span>📍 {[p.TargetCityName, venueName].filter(Boolean).join(' • ')}</span>
          )}
          {stats?.lastGig && (
            <span>🎤 Son: {formatTrDate(stats.lastGig.dateStr)} ({formatDaysSinceLastGig(stats.daysSinceLast, true)})</span>
          )}
          {guest?.LastInvitedAt && (
            <span>📩 Davet: {formatTrDate(guest.LastInvitedAt)}</span>
          )}
          {!p.TargetDate && p.CreatedAt && (
            <span>📝 {formatTrDate(p.CreatedAt)}</span>
          )}
        </div>
      </div>
    );
  };

  return (
    <section className="section">
      {/* Header */}
      <div className="section-header" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div>
          <h1 style={{ margin: 0 }}>📣 Davet &amp; Takip Merkezi</h1>
          <div style={{ fontSize: '0.84rem', color: 'var(--text-muted)', marginTop: '0.2rem' }}>
            Sahnenizi seven misafirleri, verdikleri geliş sözlerini ve bölgesel davet adaylarını tek yerden yönetin.
          </div>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => openNewPromiseModal(null)}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}
        >
          + Yeni Geliş Sözü Ekle
        </button>
      </div>

      {/* Sub-tab Navigation (4 tabs: Genel, Zamanı Gelenler, Bölge/Mekân, Sevenler 💙 Özlediklerimiz) */}
      <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', marginBottom: '1rem' }}>
        <button
          type="button"
          className={`btn ${activeSubTab === 'general' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSubTab('general')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}
        >
          <span>📝 Genel ({activeGeneralPromises.length})</span>
        </button>

        <button
          type="button"
          className={`btn ${activeSubTab === 'promises' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSubTab('promises')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}
        >
          <span>⏰ Zamanı Gelenler ({activeDatedPromises.length})</span>
          {overdueOrTodayCount > 0 && (
            <span style={{ background: '#ef4444', color: '#fff', borderRadius: '999px', padding: '1px 7px', fontSize: '0.72rem', fontWeight: 800 }}>
              {overdueOrTodayCount} acil
            </span>
          )}
        </button>

        <button
          type="button"
          className={`btn ${activeSubTab === 'regions' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSubTab('regions')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}
        >
          <span>📍 Bölge/Mekân ({locationTriggeredPromises.length})</span>
        </button>

        <button
          type="button"
          className={`btn ${activeSubTab === 'fans' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setActiveSubTab('fans')}
          style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem', fontWeight: 700 }}
        >
          <span>Sevenler 💙 Özlediklerimiz ({fansAll.length})</span>
        </button>
      </div>

      {/* =================================================================== */}
      {/* SUB-TAB 1: GENEL (Tarih ve Bölge/Mekân girilmemiş sözler)           */}
      {/* =================================================================== */}
      {activeSubTab === 'general' && (
        <div>
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem', padding: '0.75rem', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px' }}>
            <input
              type="text"
              placeholder="Misafir adı veya söz notu ara..."
              value={generalSearch}
              onChange={(e) => setGeneralSearch(e.target.value)}
              style={{ flex: '1 1 240px', margin: 0, padding: '0.5rem 0.75rem' }}
            />
            <select
              value={generalStatusFilter}
              onChange={(e) => setGeneralStatusFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '175px', margin: 0, padding: '0.5rem 0.65rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
            >
              <option value="active">Aktif Sözler ({activeGeneralPromises.length})</option>
              <option value="all">Tüm Durumlar ({generalPromisesAll.length})</option>
              {PROMISE_STATUSES.map(st => (
                <option key={st.value} value={st.value}>{st.icon} {st.value}</option>
              ))}
            </select>
          </div>

          {filteredGeneralPromises.length === 0 ? (
            <div style={{ padding: '2.5rem 1.5rem', textAlign: 'center', background: 'var(--surface)', border: '1px dashed var(--border-strong)', borderRadius: '14px', color: 'var(--text-muted)' }}>
              <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>📝</div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.35rem' }}>
                Bu filtreye uygun genel geliş sözü bulunamadı.
              </div>
              <div style={{ fontSize: '0.86rem', marginBottom: '1rem' }}>
                Tarih ve bölge/mekân belirtmeden eklediğiniz genel notlar burada kutu kutu listelenir.
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openNewPromiseModal(null)}>
                + Yeni Geliş Sözü Ekle
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '0.75rem' }}>
              {filteredGeneralPromises.map(p => (
                <div key={p.PromiseID} style={{ border: '1px solid var(--border-strong)', borderRadius: '12px', padding: '0.45rem', background: 'var(--surface-muted)' }}>
                  {renderCompactPromiseCard(p, { showTimingBadge: false, showSnooze: false, showLocationMeta: false })}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: ZAMANI GELENLER (Bu Hafta / Gelecek Hafta / Bir Ay / Sonrası) */}
      {/* =================================================================== */}
      {activeSubTab === 'promises' && (
        <div>
          {/* Filters */}
          <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem', padding: '0.75rem', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px' }}>
            <input
              type="text"
              placeholder="Misafir adı, söz notu, şehir veya mekân ara..."
              value={promiseSearch}
              onChange={(e) => setPromiseSearch(e.target.value)}
              style={{ flex: '1 1 240px', margin: 0, padding: '0.5rem 0.75rem' }}
            />
            <select
              value={promiseStatusFilter}
              onChange={(e) => setPromiseStatusFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '175px', margin: 0, padding: '0.5rem 0.65rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
            >
              <option value="active">Aktif Sözler ({activeDatedPromises.length})</option>
              <option value="all">Tüm Durumlar ({datedPromisesAll.length})</option>
              {PROMISE_STATUSES.map(st => (
                <option key={st.value} value={st.value}>{st.icon} {st.value}</option>
              ))}
            </select>
          </div>

          {groupedDatedPromises.length === 0 ? (
            <div style={{ padding: '2.5rem 1.5rem', textAlign: 'center', background: 'var(--surface)', border: '1px dashed var(--border-strong)', borderRadius: '14px', color: 'var(--text-muted)' }}>
              <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>⏰</div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.35rem' }}>
                Bu filtreye uygun tarihli geliş sözü bulunamadı.
              </div>
              <div style={{ fontSize: '0.86rem', marginBottom: '1rem' }}>
                Tarih belirlediğiniz geliş sözleri burada <strong>Bu Hafta</strong>, <strong>Gelecek Hafta</strong>, <strong>Bir Ay</strong> ve <strong>Sonrası</strong> kutularında otomatik gruplanır.
              </div>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => openNewPromiseModal(null)}>
                + Yeni Geliş Sözü Ekle
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '0.85rem', alignItems: 'start' }}>
              {groupedDatedPromises.map(group => {
                const hasUrgent = group.key === 'this_week' && group.items.some(p => {
                  const d = daysDiffFromToday(p.TargetDate);
                  return isPromiseActive(p) && d !== null && d <= 0;
                });
                return (
                  <div key={group.key} style={{ border: '1px solid var(--border-strong)', borderRadius: '12px', overflow: 'hidden', background: 'var(--surface-muted)' }}>
                    <div
                      style={{
                        padding: '0.55rem 0.8rem',
                        background: hasUrgent ? 'rgba(239, 68, 68, 0.12)' : 'var(--primary-soft)',
                        borderBottom: '1px solid var(--border)',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center'
                      }}
                    >
                      <strong style={{ fontSize: '0.9rem', color: hasUrgent ? '#dc2626' : 'var(--primary-strong)' }}>
                        {group.title}
                      </strong>
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, background: hasUrgent ? '#ef4444' : 'var(--primary)', color: '#fff', borderRadius: '999px', padding: '1px 8px' }}>
                        {group.items.length}
                      </span>
                    </div>
                    <div style={{ padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {group.items.map(p => renderCompactPromiseCard(p, { showTimingBadge: true, showSnooze: true, showLocationMeta: true }))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 2: SEVENLER & ÖZLEDİKLERİMİZ                                */}
      {/* =================================================================== */}
      {activeSubTab === 'fans' && (
        <div>
          {/* Summary KPI Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '0.65rem', marginBottom: '0.9rem' }}>
            <div style={{ padding: '0.7rem 0.9rem', borderRadius: '12px', background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)' }}>
              <div style={{ fontSize: '0.75rem', color: '#dc2626', fontWeight: 700 }}>🔥 Süper Fan</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#dc2626' }}>{superFanCount}</div>
            </div>
            <div style={{ padding: '0.7rem 0.9rem', borderRadius: '12px', background: 'rgba(37,99,235,0.09)', border: '1px solid rgba(37,99,235,0.28)' }}>
              <div style={{ fontSize: '0.75rem', color: '#2563eb', fontWeight: 700 }}>💙 Çok Seven</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#2563eb' }}>{veryLikeCount}</div>
            </div>
            <div style={{ padding: '0.7rem 0.9rem', borderRadius: '12px', background: 'rgba(234,179,8,0.1)', border: '1px solid rgba(234,179,8,0.32)' }}>
              <div style={{ fontSize: '0.75rem', color: '#ca8a04', fontWeight: 700 }}>⭐ Beğenen</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: '#ca8a04' }}>{likeCount}</div>
            </div>
            <div style={{ padding: '0.7rem 0.9rem', borderRadius: '12px', background: 'var(--surface)', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontWeight: 700 }}>⏳ 30+ Gündür Gelmeyen</div>
              <div style={{ fontSize: '1.35rem', fontWeight: 800, color: 'var(--primary-strong)' }}>{missed30Count}</div>
            </div>
          </div>

          {/* Filters */}
          <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '1rem', padding: '0.75rem', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '12px' }}>
            <input
              type="text"
              placeholder="İsim, şehir, okul, not veya arkadaş ara..."
              value={fanSearch}
              onChange={(e) => setFanSearch(e.target.value)}
              style={{ flex: '1 1 200px', margin: 0, padding: '0.48rem 0.7rem' }}
            />
            <select
              value={fanLoyaltyFilter}
              onChange={(e) => setFanLoyaltyFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '155px', margin: 0, padding: '0.48rem 0.6rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
            >
              <option value="any_fan">Tüm Sevenler ({fansAll.length})</option>
              <option value="3">🔥 Süper Fan ({superFanCount})</option>
              <option value="2">💙 Çok Seven ({veryLikeCount})</option>
              <option value="1">⭐ Beğenen ({likeCount})</option>
              <option value="all">Tüm Misafirler ({guests.length})</option>
            </select>
            <select
              value={fanDaysFilter}
              onChange={(e) => setFanDaysFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '175px', margin: 0, padding: '0.48rem 0.6rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
            >
              <option value="all">Tüm Süreler</option>
              <option value="15">15+ gündür gelmedi</option>
              <option value="30">30+ gündür gelmedi</option>
              <option value="60">60+ gündür gelmedi</option>
              <option value="90">90+ gündür gelmedi</option>
              <option value="overdue_rhythm">⚠️ Normal ritmini aşanlar</option>
              <option value="never">Hiç sahneye gelmedi</option>
            </select>
            <select
              value={fanCityFilter}
              onChange={(e) => setFanCityFilter(e.target.value)}
              style={{ width: 'auto', minWidth: '145px', margin: 0, padding: '0.48rem 0.6rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
            >
              <option value="">Tüm Şehirler</option>
              {cyCities.length > 0 && (
                <optgroup label="Kıbrıs (KKTC)">
                  {cyCities.map(c => <option key={`fcy_${c.LocationCityID}`} value={c.CityName}>{c.CityName}</option>)}
                </optgroup>
              )}
              {trCities.length > 0 && (
                <optgroup label="Türkiye">
                  {trCities.map(c => <option key={`ftr_${c.LocationCityID}`} value={c.CityName}>{c.CityName}</option>)}
                </optgroup>
              )}
            </select>
            <select
              value={fanSortBy}
              onChange={(e) => setFanSortBy(e.target.value)}
              style={{ width: 'auto', minWidth: '175px', margin: 0, padding: '0.48rem 0.6rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
            >
              <option value="days_desc">En uzun süredir gelmeyen</option>
              <option value="loyalty_desc">Beğeni derecesi (yüksek)</option>
              <option value="count_desc">Toplam sahne sayısı</option>
              <option value="name_asc">İsim (A-Z)</option>
            </select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', margin: 0, userSelect: 'none' }}>
              <input
                type="checkbox"
                checked={fanExcludeRecentInvite}
                onChange={(e) => setFanExcludeRecentInvite(e.target.checked)}
                style={{ width: '15px', height: '15px', margin: 0 }}
              />
              Son 14g davet edilmeyenler
            </label>
          </div>

          {filteredFans.length === 0 ? (
            <div style={{ padding: '2.5rem 1.5rem', textAlign: 'center', background: 'var(--surface)', border: '1px dashed var(--border-strong)', borderRadius: '14px', color: 'var(--text-muted)' }}>
              <div style={{ fontSize: '2rem', marginBottom: '0.5rem' }}>💙</div>
              <div style={{ fontWeight: 700, color: 'var(--text-main)', marginBottom: '0.35rem' }}>
                Bu kriterlere uygun misafir bulunamadı.
              </div>
              <div style={{ fontSize: '0.86rem' }}>
                Misafir kartlarından beğeni seviyesini (⭐ Beğenen / 💙 Çok Seven / 🔥 Süper Fan) işaretledikçe burası otomatik dolacaktır.
              </div>
            </div>
          ) : (
            <div className="table-container">
              <table>
                <thead>
                  <tr>
                    <th>Misafir</th>
                    <th>Şehir</th>
                    <th>Son Geliş</th>
                    <th>Ritim &amp; Toplam</th>
                    <th>İlişkili / Aktif Söz</th>
                    <th style={{ width: '215px' }}>İşlemler</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredFans.map(g => {
                    const stats = attendanceMap.get(Number(g.GuestID)) || { totalCount: 0, lastGig: null, daysSinceLast: null, avgIntervalDays: null, isOverdueRhythm: false };
                    const activePromises = activePromisesByGuest.get(Number(g.GuestID)) || [];
                    const relGuests = (g.RelatedGuestIDs || []).map(rid => guestMap.get(Number(rid))).filter(Boolean);
                    const cyText = formatGuestLocationDisplay(g, 'CY').replace('\n', ' / ');
                    const trText = formatGuestLocationDisplay(g, 'TR').replace('\n', ' / ');

                    let daysColor = 'var(--text-muted)';
                    if (stats.daysSinceLast !== null) {
                      if (stats.daysSinceLast < 0) daysColor = '#0284c7';
                      else if (stats.daysSinceLast >= 60) daysColor = '#dc2626';
                      else if (stats.daysSinceLast >= 30) daysColor = '#b45309';
                      else if (stats.daysSinceLast <= 14) daysColor = '#047857';
                    }

                    return (
                      <tr key={g.GuestID}>
                        <td>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem' }}>
                            {renderAvatar(g, 34)}
                            <div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  onClick={() => openGuestCard(g)}
                                  style={{ background: 'none', border: 'none', padding: 0, fontWeight: 700, color: 'var(--primary-strong)', cursor: 'pointer', fontSize: '0.9rem', textAlign: 'left' }}
                                >
                                  {g.FullName}
                                </button>
                                {renderLoyaltyPill(g.LoyaltyLevel)}
                              </div>
                              {g.LastInvitedAt && (
                                <div style={{ marginTop: '3px' }}>
                                  {renderLastInvitedBadge(g.LastInvitedAt, g, activePromises[0] || null)}
                                </div>
                              )}
                            </div>
                          </div>
                        </td>
                        <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {cyText && <div>🇨🇾 {cyText}</div>}
                          {trText && <div>🇹🇷 {trText}</div>}
                          {!cyText && !trText && '-'}
                        </td>
                        <td style={{ fontSize: '0.82rem' }}>
                          {stats.lastGig ? (
                            <div>
                              <div
                                style={{ fontWeight: 700, color: daysColor }}
                                title={stats.daysSinceLast < -1 ? `${Math.abs(stats.daysSinceLast)} gün sonra` : undefined}
                              >
                                {formatDaysSinceLastGig(stats.daysSinceLast)}
                              </div>
                              <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
                                {formatTrDate(stats.lastGig.dateStr)} • {stats.lastGig.venueName}
                              </div>
                            </div>
                          ) : (
                            <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>Henüz sahneye gelmedi</span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem' }}>
                          <div><strong>{stats.totalCount}</strong> sahne</div>
                          {stats.avgIntervalDays !== null && (
                            <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                              Ort. ~{stats.avgIntervalDays} günde 1
                            </div>
                          )}
                          {stats.isOverdueRhythm && (
                            <span style={{ display: 'inline-block', marginTop: '2px', padding: '1px 6px', borderRadius: '6px', fontSize: '0.7rem', fontWeight: 700, background: 'rgba(239,68,68,0.12)', color: '#dc2626' }}>
                              ⚠️ Ritmini aştı
                            </span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.78rem', maxWidth: '240px' }}>
                          {activePromises.length > 0 && (
                            <div style={{ marginBottom: relGuests.length > 0 ? '4px' : 0, color: '#0369a1', fontWeight: 600 }}>
                              📅 &ldquo;{activePromises[0].Note}&rdquo;
                              {activePromises.length > 1 && ` (+${activePromises.length - 1})`}
                            </div>
                          )}
                          {relGuests.length > 0 && (
                            <div style={{ color: 'var(--text-muted)', fontSize: '0.74rem' }}>
                              🔗 {relGuests.slice(0, 3).map(rg => rg.FullName).join(', ')}
                              {relGuests.length > 3 ? ` +${relGuests.length - 3}` : ''}
                            </div>
                          )}
                          {activePromises.length === 0 && relGuests.length === 0 && <span style={{ color: 'var(--text-muted)' }}>-</span>}
                        </td>
                        <td>
                          <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              style={{ padding: '0.26rem 0.5rem', fontSize: '0.76rem' }}
                              onClick={() => setContactModal({ guest: g, promise: activePromises[0] || null })}
                              title="WhatsApp / Arama / Instagram"
                            >
                              💬 İletişim
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              style={{
                                padding: '0.26rem 0.5rem',
                                fontSize: '0.76rem',
                                color: '#7c3aed',
                                background: g.LastInvitedAt ? 'rgba(139,92,246,0.14)' : undefined,
                                borderColor: g.LastInvitedAt ? 'rgba(139,92,246,0.55)' : 'rgba(139,92,246,0.35)'
                              }}
                              onClick={() => handleMarkGuestInvited(g.GuestID, activePromises[0] || null)}
                              title={g.LastInvitedAt ? 'Davetli — daveti kaldırmak için tıklayın' : 'Davet Edildi olarak işaretle'}
                            >
                              📩 Davet
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              style={{ padding: '0.26rem 0.5rem', fontSize: '0.76rem' }}
                              onClick={() => openNewPromiseModal(g)}
                              title="Bu misafire geliş sözü ekle"
                            >
                              📅 Söz
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* SUB-TAB 3: BÖLGE & MEKÂN BEKLEYENLER                                */}
      {/* =================================================================== */}
      {activeSubTab === 'regions' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {/* Panel A: Location-Triggered Promises */}
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px', padding: '1rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.6rem', marginBottom: '0.75rem' }}>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: 'var(--text-main)' }}>
                📍 &ldquo;Bu Bölgeye / Mekâna Gelirsen Haber Ver&rdquo; Diyenler ({filteredLocationPromises.length})
              </h3>
              <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap', alignItems: 'center' }}>
                <input
                  type="text"
                  placeholder="İsim, şehir, mekân veya not ara..."
                  value={regionPromiseSearch}
                  onChange={(e) => setRegionPromiseSearch(e.target.value)}
                  style={{ width: '210px', margin: 0, padding: '0.38rem 0.65rem', fontSize: '0.82rem' }}
                />
                <select
                  value={regionPromiseStatusFilter}
                  onChange={(e) => setRegionPromiseStatusFilter(e.target.value)}
                  style={{ width: 'auto', minWidth: '165px', margin: 0, padding: '0.38rem 0.6rem', fontSize: '0.82rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
                >
                  <option value="active">Aktif Sözler ({locationTriggeredPromises.length})</option>
                  <option value="all">Tüm Durumlar ({allLocationPromises.length})</option>
                  {PROMISE_STATUSES.map(st => (
                    <option key={st.value} value={st.value}>{st.icon} {st.value}</option>
                  ))}
                </select>
              </div>
            </div>
            {groupedLocationPromises.length === 0 ? (
              <div style={{ fontSize: '0.86rem', color: 'var(--text-muted)', padding: '0.75rem 0' }}>
                Bu filtreye uygun bölge veya mekân bazlı geliş sözü bulunmuyor.
              </div>
            ) : (
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '0.85rem', alignItems: 'start' }}>
                {groupedLocationPromises.map(group => (
                  <div key={group.key} style={{ border: '1px solid var(--border-strong)', borderRadius: '12px', overflow: 'hidden', background: 'var(--surface-muted)' }}>
                    <div style={{ padding: '0.55rem 0.8rem', background: 'var(--primary-soft)', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: '0.88rem', color: 'var(--primary-strong)' }}>📍 {group.key}</strong>
                      <span style={{ fontSize: '0.75rem', fontWeight: 800, background: 'var(--primary)', color: '#fff', borderRadius: '999px', padding: '1px 8px' }}>
                        {group.items.length}
                      </span>
                    </div>
                    <div style={{ padding: '0.6rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                      {group.items.map(p => renderCompactPromiseCard(p, { showTimingBadge: false, showSnooze: false, showLocationMeta: false }))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Panel B: Parametric City / District Guest Lookup */}
          <div style={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '14px', padding: '1rem' }}>
            <h3 style={{ margin: '0 0 0.35rem 0', fontSize: '1rem', fontWeight: 800, color: 'var(--text-main)' }}>
              🗺️ Bölgeye Göre Misafir &amp; Seven Raporu (Kıbrıs / Türkiye)
            </h3>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '0.85rem' }}>
              Bir şehir (ve isterseniz ilçe) seçerek o bölgedeki misafirlerinizi anında listeleyip davet edebilirsiniz.
            </div>

            <div style={{ display: 'flex', gap: '0.55rem', flexWrap: 'wrap', alignItems: 'center', marginBottom: '0.9rem' }}>
              <div style={{ display: 'inline-flex', borderRadius: '8px', overflow: 'hidden', border: '1px solid var(--border-strong)' }}>
                <button
                  type="button"
                  onClick={() => { setRegionCountry('CY'); setRegionCityId(''); setRegionDistrictId(''); }}
                  style={{
                    padding: '0.45rem 0.85rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    background: regionCountry === 'CY' ? 'var(--primary)' : 'var(--surface)',
                    color: regionCountry === 'CY' ? '#fff' : 'var(--text-main)'
                  }}
                >
                  🇨🇾 Kıbrıs
                </button>
                <button
                  type="button"
                  onClick={() => { setRegionCountry('TR'); setRegionCityId(''); setRegionDistrictId(''); }}
                  style={{
                    padding: '0.45rem 0.85rem',
                    border: 'none',
                    borderLeft: '1px solid var(--border-strong)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.84rem',
                    background: regionCountry === 'TR' ? 'var(--primary)' : 'var(--surface)',
                    color: regionCountry === 'TR' ? '#fff' : 'var(--text-main)'
                  }}
                >
                  🇹🇷 Türkiye
                </button>
              </div>

              <select
                value={regionCityId}
                onChange={(e) => { setRegionCityId(e.target.value); setRegionDistrictId(''); }}
                style={{ width: 'auto', minWidth: '185px', margin: 0, padding: '0.48rem 0.65rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
              >
                <option value="">Şehir Seçin...</option>
                {regionCitiesForCountry.map(c => (
                  <option key={c.LocationCityID} value={c.LocationCityID}>{c.CityName}</option>
                ))}
              </select>

              <select
                value={regionDistrictId}
                onChange={(e) => setRegionDistrictId(e.target.value)}
                disabled={!regionCityId || regionDistrictsForCity.length === 0}
                style={{ width: 'auto', minWidth: '185px', margin: 0, padding: '0.48rem 0.65rem', cursor: regionCityId ? 'pointer' : 'not-allowed', backgroundColor: 'var(--surface)' }}
              >
                <option value="">Tüm İlçeler / Bölgeler</option>
                {regionDistrictsForCity.map(d => (
                  <option key={d.LocationDistrictID} value={d.LocationDistrictID}>{d.DistrictName}</option>
                ))}
              </select>

              <input
                type="text"
                placeholder="İsim veya okul ara..."
                value={regionSearch}
                onChange={(e) => setRegionSearch(e.target.value)}
                style={{ flex: '1 1 160px', margin: 0, padding: '0.48rem 0.65rem' }}
              />

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.82rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
                <input
                  type="checkbox"
                  checked={regionFansOnly}
                  onChange={(e) => setRegionFansOnly(e.target.checked)}
                  style={{ width: '15px', height: '15px', margin: 0 }}
                />
                Sadece Sevenler (⭐/💙/🔥)
              </label>
            </div>

            {!regionCityId ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)', background: 'var(--surface-muted)', borderRadius: '10px', fontSize: '0.86rem' }}>
                Raporlamak için yukarıdan bir <strong>{regionCountry === 'CY' ? 'Kıbrıs' : 'Türkiye'}</strong> şehri seçin.
              </div>
            ) : regionResidents.length === 0 ? (
              <div style={{ padding: '1.5rem', textAlign: 'center', color: 'var(--text-muted)', background: 'var(--surface-muted)', borderRadius: '10px', fontSize: '0.86rem' }}>
                Seçilen bölgede bu filtrelere uyan misafir kaydı bulunamadı.
              </div>
            ) : (
              <div>
                <div style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--primary-strong)', marginBottom: '0.6rem' }}>
                  Toplam {regionResidents.length} misafir listeleniyor
                </div>
                <div className="table-container">
                  <table>
                    <thead>
                      <tr>
                        <th>Misafir</th>
                        <th>Konum Detayı</th>
                        <th>Son Geliş</th>
                        <th>Son Davet / Söz</th>
                        <th style={{ width: '195px' }}>İşlemler</th>
                      </tr>
                    </thead>
                    <tbody>
                      {regionResidents.map(g => {
                        const stats = attendanceMap.get(Number(g.GuestID));
                        const actProms = activePromisesByGuest.get(Number(g.GuestID)) || [];
                        const locStr = formatGuestLocationDisplay(g, regionCountry).replace('\n', ' / ');
                        return (
                          <tr key={g.GuestID}>
                            <td>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                {renderAvatar(g, 30)}
                                <button
                                  type="button"
                                  onClick={() => openGuestCard(g)}
                                  style={{ background: 'none', border: 'none', padding: 0, fontWeight: 700, color: 'var(--primary-strong)', cursor: 'pointer', fontSize: '0.88rem' }}
                                >
                                  {g.FullName}
                                </button>
                                {renderLoyaltyPill(g.LoyaltyLevel)}
                              </div>
                            </td>
                            <td style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>{locStr || '-'}</td>
                            <td style={{ fontSize: '0.8rem' }}>
                              {stats && stats.lastGig ? (
                                <span>{formatTrDate(stats.lastGig.dateStr)} <strong>({formatDaysSinceLastGig(stats.daysSinceLast, true)})</strong></span>
                              ) : (
                                <span style={{ color: 'var(--text-muted)' }}>Hiç gelmedi</span>
                              )}
                            </td>
                            <td style={{ fontSize: '0.78rem' }}>
                              {g.LastInvitedAt && <div>{renderLastInvitedBadge(g.LastInvitedAt, g, actProms[0] || null)}</div>}
                              {actProms.length > 0 && (
                                <div style={{ color: '#0369a1', marginTop: '2px' }}>📅 {actProms[0].Note}</div>
                              )}
                              {!g.LastInvitedAt && actProms.length === 0 && '-'}
                            </td>
                            <td>
                              <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                                <button type="button" className="btn btn-sm btn-outline" style={{ padding: '0.24rem 0.48rem', fontSize: '0.75rem' }} onClick={() => setContactModal({ guest: g, promise: actProms[0] || null })}>
                                  💬 İletişim
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  style={{
                                    padding: '0.24rem 0.48rem',
                                    fontSize: '0.75rem',
                                    color: '#7c3aed',
                                    background: g.LastInvitedAt ? 'rgba(139,92,246,0.14)' : undefined,
                                    borderColor: g.LastInvitedAt ? 'rgba(139,92,246,0.55)' : undefined
                                  }}
                                  onClick={() => handleMarkGuestInvited(g.GuestID, actProms[0] || null)}
                                  title={g.LastInvitedAt ? 'Davetli — daveti kaldırmak için tıklayın' : 'Davet Edildi olarak işaretle'}
                                >
                                  📩 Davet
                                </button>
                                <button type="button" className="btn btn-sm btn-outline" style={{ padding: '0.24rem 0.48rem', fontSize: '0.75rem' }} onClick={() => openNewPromiseModal(g)}>
                                  📅 Söz
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Promise Add/Edit Modal */}
      <PromiseModal
        isOpen={promiseModalOpen}
        onClose={() => {
          setPromiseModalOpen(false);
          setEditingPromise(null);
          setLockedPromiseGuest(null);
        }}
        editingPromise={editingPromise}
        lockedGuest={lockedPromiseGuest}
      />

      {/* Quick Contact Modal */}
      {contactModal && contactModal.guest && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2560, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setContactModal(null)}>
          <div className="modal-content" style={{ maxWidth: '410px', width: '92%', margin: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '0.85rem', paddingBottom: '0.6rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                {renderAvatar(contactModal.guest, 36)}
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.02rem' }}>{contactModal.guest.FullName}</h3>
                  <div style={{ marginTop: '2px' }}>{renderLoyaltyPill(contactModal.guest.LoyaltyLevel)}</div>
                </div>
              </div>
              <button type="button" className="close-btn" onClick={() => setContactModal(null)}>&times;</button>
            </div>

            {contactModal.promise && (
              <div style={{ padding: '0.55rem 0.75rem', borderRadius: '8px', background: 'var(--surface-muted)', fontSize: '0.84rem', fontStyle: 'italic', marginBottom: '0.9rem', borderLeft: '3px solid var(--primary)' }}>
                📅 &ldquo;{contactModal.promise.Note}&rdquo;
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.55rem' }}>
              {contactModal.guest.PhoneNumber ? (
                <>
                  <a
                    href={`https://wa.me/${cleanPhoneForWhatsapp(contactModal.guest.PhoneNumber)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn"
                    style={{ background: '#22c55e', color: '#fff', textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                  >
                    💬 WhatsApp Mesaj Gönder ({contactModal.guest.PhoneNumber})
                  </a>
                  <a
                    href={`tel:${contactModal.guest.PhoneNumber}`}
                    className="btn btn-outline"
                    style={{ textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                  >
                    📞 Telefon ile Ara
                  </a>
                </>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center', padding: '0.4rem' }}>
                  Kayıtlı telefon numarası yok.
                </div>
              )}

              {contactModal.guest.InstagramLink ? (
                <a
                  href={contactModal.guest.InstagramLink.startsWith('http') ? contactModal.guest.InstagramLink : `https://instagram.com/${extractInstagramUsername(contactModal.guest.InstagramLink) || contactModal.guest.InstagramLink.replace(/^@/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn"
                  style={{ background: 'linear-gradient(45deg, #f09433 0%, #dc2743 50%, #bc1888 100%)', color: '#fff', textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                >
                  📸 Instagram Profili / DM Aç
                </a>
              ) : (
                <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)', textAlign: 'center', padding: '0.2rem' }}>
                  Kayıtlı Instagram linki yok.
                </div>
              )}

              <hr style={{ border: 'none', borderTop: '1px solid var(--border)', margin: '0.35rem 0' }} />

              <button
                type="button"
                className={contactModal.guest.LastInvitedAt ? 'btn btn-outline' : 'btn btn-primary'}
                style={contactModal.guest.LastInvitedAt ? { color: '#7c3aed', borderColor: 'rgba(139,92,246,0.5)', fontWeight: 700 } : undefined}
                onClick={async () => {
                  const done = await handleMarkGuestInvited(contactModal.guest.GuestID, contactModal.promise || null);
                  if (done) setContactModal(null);
                }}
              >
                {contactModal.guest.LastInvitedAt ? '↩️ Daveti Kaldır' : '📩 Davet Edildi Olarak İşaretle'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Profile Photo Zoom Popup */}
      {zoomedProfilePic && createPortal(
        <div
          className="modal-overlay"
          style={{ zIndex: 2600, background: 'rgba(0,0,0,0.85)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setZoomedProfilePic(null)}
        >
          <div style={{ position: 'relative', maxWidth: '90vw', maxHeight: '88vh', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.6rem' }} onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setZoomedProfilePic(null)}
              style={{
                position: 'absolute',
                top: '-14px',
                right: '-14px',
                width: '34px',
                height: '34px',
                borderRadius: '50%',
                border: 'none',
                background: '#fff',
                color: '#0f172a',
                fontSize: '1.3rem',
                fontWeight: 800,
                cursor: 'pointer',
                boxShadow: '0 4px 12px rgba(0,0,0,0.35)'
              }}
            >
              &times;
            </button>
            <img
              src={zoomedProfilePic.src}
              alt={zoomedProfilePic.name}
              style={{ maxWidth: '88vw', maxHeight: '80vh', borderRadius: '14px', objectFit: 'contain', boxShadow: '0 12px 40px rgba(0,0,0,0.5)' }}
            />
            <div style={{ color: '#fff', fontWeight: 700, fontSize: '0.95rem' }}>{zoomedProfilePic.name}</div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
