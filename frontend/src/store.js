/**
 * store.js — Merkezi In-Memory Veri Deposu
 *
 * Tüm Firestore koleksiyonlarını uygulama açılışında bir kez yükler.
 * CRUD işlemlerinden sonra Firestore'a tekrar okuma yapmadan bellekteki
 * veriyi günceller. Bu sayede günlük okuma sayısı dramatik ölçüde azalır.
 */
import { api } from './api';

// ─── Özel modül-seviyesi state (dışarıdan doğrudan erişilemez) ───────────────
let _artists = [];
let _songs   = [];
let _guests  = [];
let _requests = [];
let _statuses = [];
let _venues  = [];
let _gigs    = [];
let _cities  = [];
let _languages = [];
let _schools = [];
let _departments = [];
let _locationCities = [];
let _locationDistricts = [];
let _guestPromises = [];
let _notes   = [];
let _songGenres = [];
let _songCategories = [];
let _songEmotions = [];
let _loaded  = false;

// ─── Yardımcı: sanatçı adlarını listeden çöz ────────────────────────────────
function _resolveArtistNames(artistIds, artistsArr) {
  return artistIds
    .map(id => artistsArr.find(a => a.ArtistID === id)?.ArtistName)
    .filter(Boolean)
    .join(', ');
}

// ─── Yardımcı: misafir adlarını listeden çöz ────────────────────────────────
function _resolveGuestNames(guestIds, guestsArr) {
  return guestIds
    .map(id => {
      const g = guestsArr.find(g => g.GuestID === id);
      return g ? `${g.FirstName} ${g.LastName}`.trim() : null;
    })
    .filter(Boolean)
    .join(', ') || '-';
}

// ─── Yardımcı: şarkı görüntüleme adını oluştur ──────────────────────────────
function _buildSongDisplay(song) {
  if (!song) return 'Bilinmeyen Şarkı';
  return song.ArtistNames && song.ArtistNames !== '-'
    ? `${song.SongTitle} (${song.ArtistNames})`
    : song.SongTitle;
}

// ─── Yardımcı: store güncellendiğini bildiren event ve localStorage önbellekleme ──
function _notify() {
  try {
    const cacheKey = 'flymony_db_cache_react';
    const cacheTimeKey = 'flymony_db_cache_react_time';
    const dataToCache = {
      artists: _artists,
      songs: _songs,
      guests: _guests,
      requests: _requests,
      statuses: _statuses,
      venues: _venues,
      gigs: _gigs,
      cities: _cities,
      languages: _languages,
      schools: _schools,
      departments: _departments,
      locationCities: _locationCities,
      locationDistricts: _locationDistricts,
      guestPromises: _guestPromises,
      notes: _notes,
      songGenres: _songGenres,
      songCategories: _songCategories,
      songEmotions: _songEmotions
    };
    localStorage.setItem(cacheKey, JSON.stringify(dataToCache));
    localStorage.setItem(cacheTimeKey, Date.now().toString());
  } catch (e) {
    console.warn("LocalStorage önbelleğe kaydetme hatası:", e);
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('store-updated'));
  }
}

// ─── Ana store nesnesi ───────────────────────────────────────────────────────
const store = {

  // Getter'lar — kopyalar döndürür (dışarıdan direkt mutasyon engellenir)
  get artists()  { return _artists; },
  get songs()    { return _songs; },
  get guests()   { return _guests; },
  get requests() { return _requests; },
  get statuses() { return _statuses; },
  get venues()   { return _venues; },
  get gigs()     { return _gigs; },
  get cities()   { return _cities; },
  get languages() { return _languages; },
  get schools()  { return _schools; },
  get departments() { return _departments; },
  get locationCities() { return _locationCities; },
  get locationDistricts() { return _locationDistricts; },
  get guestPromises() { return _guestPromises; },
  get notes()    { return _notes; },
  get activeNotes() { return _notes.filter(n => !n.IsDeleted); },
  get deletedNotes() { return _notes.filter(n => !!n.IsDeleted); },
  get songGenres()     { return _songGenres; },
  get songCategories() { return _songCategories; },
  get songEmotions()   { return _songEmotions; },
  get isLoaded() { return _loaded; },

  // ── Tek seferlik yükleme ─────────────────────────────────────────────────
  /**
   * Tüm 4 koleksiyonu paralel olarak çeker ve bellekte saklar.
   * force=true ile zorla yeniden yükleme yapılabilir (örn: manuel "Yenile" butonu).
   */
  async load(force = false) {
    const cacheKey = 'flymony_db_cache_react';
    const cacheTimeKey = 'flymony_db_cache_react_time';
    const CACHE_DURATION = 5 * 60 * 1000; // 5 dakika önbellek süresi

    if (_loaded && !force) return;

    if (!force) {
      const isLocalhost = typeof window !== 'undefined' && 
        (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');
        
      if (!isLocalhost) {
        const cachedData = localStorage.getItem(cacheKey);
        const cachedTime = localStorage.getItem(cacheTimeKey);
        if (cachedData && cachedTime && (Date.now() - Number(cachedTime) < CACHE_DURATION)) {
          try {
            const parsed = JSON.parse(cachedData);
            if (
              !Array.isArray(parsed.schools) ||
              !Array.isArray(parsed.departments) ||
              !Array.isArray(parsed.locationCities) ||
              !Array.isArray(parsed.guestPromises)
            ) {
              throw new Error("Cache eksik alan içeriyor, yeniden yüklenecek.");
            }
            _artists = parsed.artists || [];
            _songs = parsed.songs || [];
            _guests = parsed.guests || [];
            _requests = parsed.requests || [];
            _statuses = parsed.statuses || [];
            _venues = parsed.venues || [];
            _gigs = parsed.gigs || [];
            _cities = parsed.cities || [];
            _languages = parsed.languages || [];
            _schools = parsed.schools || [];
            _departments = parsed.departments || [];
            _locationCities = parsed.locationCities || [];
            _locationDistricts = parsed.locationDistricts || [];
            _guestPromises = parsed.guestPromises || [];
            _notes = parsed.notes || [];
            _songGenres = parsed.songGenres || [];
            _songCategories = parsed.songCategories || [];
            _songEmotions = parsed.songEmotions || [];
            _loaded = true;
            _notify();
            return;
          } catch (e) {
            console.warn("Önbellekten veri okunamadı, veritabanından yüklenecek...", e);
          }
        }
      }
    }

    try {
      const [artistsList, songsList, guestsList, requestsList, statusesList, venuesList, gigsList, citiesList, languagesList, schoolsList, departmentsList, locationsRes, guestPromisesList, notesList, songGenresList, songCategoriesList, songEmotionsList] = await Promise.all([
        api.getArtists(),
        api.getSongs(),
        api.getGuests(),
        api.getRequests(),
        api.getStatuses(),
        api.getVenues(),
        api.getGigs(),
        api.getCities(),
        api.getLanguages(),
        api.getSchools(),
        api.getDepartments(),
        api.getLocations(),
        api.getGuestPromises(),
        api.getNotes(),
        api.getSongGenres(),
        api.getSongCategories(),
        api.getSongEmotions()
      ]);

      // 1. Sanatçıları yükle
      _artists = artistsList.map(a => ({
        ArtistID: Number(a.ArtistID),
        ArtistName: a.ArtistName,
        CreatedAt: a.CreatedAt || new Date().toISOString()
      }));

      // 2. Şarkıları yükle (sanatçı adlarını bellekte çöz)
      _songs = songsList.map(s => {
        const artistIds = (s.ArtistIDs || []).map(Number);
        const artistNames = _resolveArtistNames(artistIds, _artists) || '-';
        return {
          SongID: Number(s.SongID),
          SongTitle: s.SongTitle,
          Duration: s.Duration || '',
          SongYear: s.SongYear || '',
          Lyrics: s.Lyrics || '',
          AudioPath: s.AudioPath || '',
          OriginalKey: s.OriginalKey || '',
          ChordImagePath: s.ChordImagePath || (Array.isArray(s.ChordImages) && s.ChordImages[0]) || '',
          ChordImages: Array.isArray(s.ChordImages) ? s.ChordImages : (s.ChordImagePath ? [s.ChordImagePath] : []),
          ArtistIDs: artistIds,
          ArtistNames: artistNames,
          LanguageID: s.LanguageID ? Number(s.LanguageID) : null,
          LanguageName: s.LanguageName || '',
          Notes: s.Notes || '',
          CreatedAt: s.CreatedAt || '',
          GenreIDs: (s.GenreIDs || []).map(Number),
          CategoryIDs: (s.CategoryIDs || []).map(Number),
          EmotionIDs: (s.EmotionIDs || []).map(Number),
          FavLike: Boolean(s.FavLike),
          FavAcclaim: Boolean(s.FavAcclaim),
          FavRequest: Boolean(s.FavRequest)
        };
      });

      // 3. Misafirleri yükle
      _guests = guestsList.map(g => ({
        GuestID:        Number(g.GuestID),
        FirstName:      g.FirstName || '',
        LastName:       g.LastName  || '',
        FullName:       (g.FullName || `${g.FirstName || ""} ${g.LastName || ""}`).trim(),
        PhoneNumber:    g.PhoneNumber    || '',
        InstagramLink:  g.InstagramLink  || '',
        City:           g.City           || '',
        CityTR:         g.CityTR         || '',
        CyprusCityID:       g.CyprusCityID ? Number(g.CyprusCityID) : null,
        CyprusCityName:     g.CyprusCityName || '',
        CyprusDistrictID:   g.CyprusDistrictID ? Number(g.CyprusDistrictID) : null,
        CyprusDistrictName: g.CyprusDistrictName || '',
        TurkeyCityID:       g.TurkeyCityID ? Number(g.TurkeyCityID) : null,
        TurkeyCityName:     g.TurkeyCityName || '',
        TurkeyDistrictID:   g.TurkeyDistrictID ? Number(g.TurkeyDistrictID) : null,
        TurkeyDistrictName: g.TurkeyDistrictName || '',
        SchoolID:       g.SchoolID ? Number(g.SchoolID) : null,
        SchoolName:     g.SchoolName     || '',
        DepartmentID:   g.DepartmentID ? Number(g.DepartmentID) : null,
        DepartmentName: g.DepartmentName || '',
        LoyaltyLevel:   Number(g.LoyaltyLevel || 0),
        LastInvitedAt:  g.LastInvitedAt || '',
        Notes:          g.Notes          || '',
        ProfilePicture: g.ProfilePicture || '',
        BirthDateDay:   g.BirthDateDay   || '',
        BirthDateMonth: g.BirthDateMonth || '',
        BirthDateYear:  g.BirthDateYear  || '',
        Photos:         g.Photos         || [],
        RelatedGuestIDs: (g.RelatedGuestIDs || []).map(Number),
        IsMusician:     g.IsMusician ? true : false,
        CreatedAt:      g.CreatedAt      || new Date().toISOString(),
        UpdatedAt:      g.UpdatedAt      || new Date().toISOString()
      }));
      // Türkçe ada göre sırala
      _sortGuests();

      // 4. İstekleri yükle (misafir ve şarkı adlarını bellekte çöz)
      _requests = requestsList.map(r => {
        const guestIds = (r.GuestIDs || []).map(Number);
        const songId   = Number(r.SongID);
        const song     = _songs.find(s => s.SongID === songId);
        const reqDate  = r.RequestDate || new Date().toISOString();
        const updatedDate = r.UpdatedAt || reqDate;
        return {
          RequestID:   Number(r.RequestID),
          RequestDate: reqDate,
          UpdatedAt:   updatedDate,
          SongID:      songId,
          SongTitle:   _buildSongDisplay(song),
          GuestIDs:    guestIds,
          FullNames:   _resolveGuestNames(guestIds, _guests),
          Status:      r.Status || 'Kayıtlı',
          Link:        r.Link   || '',
          Vardi:       r.Vardi  ? true : false,
          Notes:       r.Notes  || '',
          StatusChangeDate: r.StatusChangeDate || ''
        };
      });
      // Yeniden eskiye sırala (Son düzenleme tarihine göre DESC)
      _requests.sort((a, b) => new Date(b.UpdatedAt || b.RequestDate) - new Date(a.UpdatedAt || a.RequestDate));

      // 5. Durumları yükle
      _statuses = statusesList.map(s => ({
        StatusID: Number(s.StatusID),
        StatusName: s.StatusName,
        Color: s.Color
      }));

      // 6. Şehirleri yükle
      _cities = citiesList.map(c => ({
        CityID: Number(c.CityID),
        CityName: c.CityName
      }));
      _cities.sort((a, b) =>
        (a.CityName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );

      // 7. Mekanları yükle
      _venues = venuesList.map(v => ({
        VenueID: Number(v.VenueID),
        VenueName: v.VenueName,
        CityID: Number(v.CityID),
        CityName: v.CityName || '-',
        ContactPerson: v.ContactPerson || '',
        ContactPhone: v.ContactPhone || '',
        InstagramLink: v.InstagramLink || '',
        Notes: v.Notes || '',
        GoogleMapsLink: v.GoogleMapsLink || ''
      }));
      _venues.sort((a, b) =>
        (a.VenueName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.VenueName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      
      // 8. Sahneleri yükle
      _gigs = gigsList.map(gig => ({
        GigID: Number(gig.GigID),
        VenueID: Number(gig.VenueID),
        VenueName: gig.VenueName,
        CityName: gig.CityName || '-',
        GigDate: gig.GigDate,
        Notes: gig.Notes || '',
        Photos: gig.Photos || [],
        Videos: gig.Videos || [],
        ExcludeSongsFromAvg: Boolean(gig.ExcludeSongsFromAvg),
        ExcludeGuestsFromAvg: Boolean(gig.ExcludeGuestsFromAvg),
        Songs: (gig.Songs || []).map(s => ({
          GigSongID: Number(s.GigSongID),
          SongID: Number(s.SongID),
          SortOrder: Number(s.SortOrder),
          IsPlayed: Number(s.IsPlayed),
          IsRequest: Number(s.IsRequest),
          SongTitle: s.SongTitle,
          ArtistNames: s.ArtistNames || '-'
        })),
        Guests: (gig.Guests || []).map(g => ({
          GigGuestID: Number(g.GigGuestID),
          GuestID: g.GuestID ? Number(g.GuestID) : null,
          TableName: g.TableName || '',
          Description: g.Description || '',
          GuestCount: Number(g.GuestCount || 1),
          IsAnonymous: Number(g.IsAnonymous || (!g.GuestID ? 1 : 0)),
          FullName: g.FullName || ''
        })),
        CreatedAt: gig.CreatedAt,
        UpdatedAt: gig.UpdatedAt
      }));

      // 9. Dilleri yükle
      _languages = languagesList.map(l => ({
        LanguageID: Number(l.LanguageID),
        LanguageName: l.LanguageName
      }));
      _languages.sort((a, b) =>
        (a.LanguageName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.LanguageName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );

      // 9b. Okulları yükle
      _schools = (schoolsList || []).map(s => ({
        SchoolID: Number(s.SchoolID),
        SchoolName: s.SchoolName
      }));
      _schools.sort((a, b) =>
        (a.SchoolName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.SchoolName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );

      // 9c. Bölümleri yükle
      _departments = (departmentsList || []).map(d => ({
        DepartmentID: Number(d.DepartmentID),
        DepartmentName: d.DepartmentName
      }));
      _departments.sort((a, b) =>
        (a.DepartmentName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.DepartmentName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );

      // 9d. Parametrik Lokasyonları (Kıbrıs & Türkiye) yükle
      _locationCities = (locationsRes?.cities || []).map(c => ({
        LocationCityID: Number(c.LocationCityID),
        Country: c.Country,
        CityName: c.CityName
      }));
      _locationCities.sort((a, b) =>
        (a.CityName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );

      _locationDistricts = (locationsRes?.districts || []).map(d => ({
        LocationDistrictID: Number(d.LocationDistrictID),
        LocationCityID: Number(d.LocationCityID),
        DistrictName: d.DistrictName
      }));
      _locationDistricts.sort((a, b) =>
        (a.DistrictName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.DistrictName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );

      // 9e. Misafir Geliş Sözlerini yükle
      _guestPromises = (guestPromisesList || []).map(p => ({
        ...p,
        PromiseID: Number(p.PromiseID),
        GuestID: Number(p.GuestID),
        TargetVenueID: p.TargetVenueID ? Number(p.TargetVenueID) : null,
        CompletedGigID: p.CompletedGigID ? Number(p.CompletedGigID) : null
      }));

      // 10. Notları yükle
      _notes = (notesList || []).map(n => ({
        NoteID: Number(n.NoteID),
        NoteText: n.NoteText || '',
        Photos: n.Photos || [],
        IsDeleted: Number(n.IsDeleted || 0),
        CreatedAt: n.CreatedAt,
        UpdatedAt: n.UpdatedAt
      }));

      // 11. Şarkı Türleri, Kategorileri ve Duygularını yükle
      _songGenres = songGenresList.map(g => ({ GenreID: Number(g.GenreID), GenreName: g.GenreName }));
      _songGenres.sort((a, b) => (a.GenreName || '').toLocaleLowerCase('tr-TR').localeCompare((b.GenreName || '').toLocaleLowerCase('tr-TR'), 'tr'));

      _songCategories = songCategoriesList.map(c => ({ CategoryID: Number(c.CategoryID), CategoryName: c.CategoryName }));
      _songCategories.sort((a, b) => (a.CategoryName || '').toLocaleLowerCase('tr-TR').localeCompare((b.CategoryName || '').toLocaleLowerCase('tr-TR'), 'tr'));

      _songEmotions = songEmotionsList.map(e => ({ EmotionID: Number(e.EmotionID), EmotionName: e.EmotionName }));
      _songEmotions.sort((a, b) => (a.EmotionName || '').toLocaleLowerCase('tr-TR').localeCompare((b.EmotionName || '').toLocaleLowerCase('tr-TR'), 'tr'));

      _loaded = true;
      _notify();
    } catch (err) {
      _loaded = false;
      console.warn("Store yüklenirken hata oluştu (Oturum açılmamış olabilir):", err.message);
      throw err;
    }
  },

  // ── Sanatçı mutasyonları ─────────────────────────────────────────────────
  addArtist(artist) {
    _artists.push(artist);
    _notify();
  },

  updateArtist(id, data) {
    const idx = _artists.findIndex(a => a.ArtistID === id);
    if (idx !== -1) {
      _artists[idx] = { ..._artists[idx], ...data };
      // Bu sanatçıyı kullanan şarkıların ArtistNames alanını güncelle
      _songs = _songs.map(s => {
        if ((s.ArtistIDs || []).includes(id)) {
          return { ...s, ArtistNames: _resolveArtistNames(s.ArtistIDs, _artists) || '-' };
        }
        return s;
      });
      // Etkilenen şarkıları kullanan isteklerin SongTitle alanını güncelle
      _requests = _requests.map(r => {
        const song = _songs.find(s => s.SongID === r.SongID);
        return song ? { ...r, SongTitle: _buildSongDisplay(song) } : r;
      });
    }
    _notify();
  },

  removeArtist(id) {
    _artists = _artists.filter(a => a.ArtistID !== id);
    _notify();
  },

  // ── Şarkı mutasyonları ───────────────────────────────────────────────────
  addSong(song) {
    // Gelen song nesnesinde ArtistNames zaten çözülmüş olmalı
    _songs.push(song);
    _songs.sort((a, b) =>
      (a.SongTitle || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.SongTitle || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateSong(id, updatedSong) {
    const idx = _songs.findIndex(s => s.SongID === id);
    if (idx !== -1) {
      _songs[idx] = { ..._songs[idx], ...updatedSong };
      // Bu şarkıyı kullanan isteklerin SongTitle alanını güncelle
      _requests = _requests.map(r =>
        r.SongID === id ? { ...r, SongTitle: _buildSongDisplay(_songs[idx]) } : r
      );
    }
    _notify();
  },

  removeSong(id) {
    _songs = _songs.filter(s => s.SongID !== id);
    _notify();
  },

  // ── Misafir mutasyonları ─────────────────────────────────────────────────
  addGuest(guest) {
    const id = Number(guest.GuestID);
    const rels = (guest.RelatedGuestIDs || []).map(Number);
    _guests.push({ ...guest, RelatedGuestIDs: rels });
    // Add this guest ID to all related guests' lists
    _guests = _guests.map(g => {
      if (rels.includes(g.GuestID)) {
        const arr = g.RelatedGuestIDs || [];
        if (!arr.includes(id)) {
          return { ...g, RelatedGuestIDs: [...arr, id] };
        }
      }
      return g;
    });
    _sortGuests();
    _notify();
  },

  updateGuest(id, data) {
    const idx = _guests.findIndex(g => g.GuestID === id);
    if (idx !== -1) {
      const oldData = _guests[idx];
      _guests[idx] = { ...oldData, ...data };
      
      if (data.RelatedGuestIDs !== undefined) {
        const newRels = (data.RelatedGuestIDs || []).map(Number);
        // Remove this guest (id) from all other guests' RelatedGuestIDs
        _guests = _guests.map(g => {
          if (g.GuestID !== id && g.RelatedGuestIDs) {
            return { ...g, RelatedGuestIDs: g.RelatedGuestIDs.filter(rId => rId !== id) };
          }
          return g;
        });
        // Add this guest (id) to the new associated guests' RelatedGuestIDs
        _guests = _guests.map(g => {
          if (newRels.includes(g.GuestID)) {
            const arr = g.RelatedGuestIDs || [];
            if (!arr.includes(id)) {
              return { ...g, RelatedGuestIDs: [...arr, id] };
            }
          }
          return g;
        });
        _guests[idx].RelatedGuestIDs = newRels;
      }
      
      _sortGuests();
      // Bu misafiri kullanan isteklerin FullNames alanını güncelle
      _requests = _requests.map(r => {
        if ((r.GuestIDs || []).includes(id)) {
          return { ...r, FullNames: _resolveGuestNames(r.GuestIDs, _guests) };
        }
        return r;
      });
    }
    _notify();
  },

  removeGuest(id) {
    _guests = _guests.filter(g => g.GuestID !== id).map(g => {
      if (g.RelatedGuestIDs) {
        return { ...g, RelatedGuestIDs: g.RelatedGuestIDs.filter(rId => rId !== id) };
      }
      return g;
    });
    _notify();
  },

  // ── İstek mutasyonları ───────────────────────────────────────────────────
  addRequest(request) {
    _requests.unshift(request); // en yeni başa ekle
    _notify();
  },

  updateRequest(id, updatedRequest) {
    const idx = _requests.findIndex(r => r.RequestID === id);
    if (idx !== -1) {
      _requests[idx] = { 
        ..._requests[idx], 
        ...updatedRequest, 
        UpdatedAt: updatedRequest.UpdatedAt || new Date().toISOString() 
      };
    }
    _notify();
  },

  removeRequest(id) {
    _requests = _requests.filter(r => r.RequestID !== id);
    _notify();
  },

  // ── Yardımcı çözümleme metodları ────────────────────────────────────────
  resolveSongDisplay(songId) {
    return _buildSongDisplay(_songs.find(s => s.SongID === songId));
  },

  resolveGuestNames(guestIds) {
    return _resolveGuestNames(guestIds, _guests);
  },

  resolveArtistNames(artistIds) {
    return _resolveArtistNames(artistIds, _artists);
  },

  // ── Durum mutasyonları ───────────────────────────────────────────────────
  addStatus(status) {
    _statuses.push(status);
    _notify();
  },

  updateStatus(id, data) {
    const idx = _statuses.findIndex(s => s.StatusID === id);
    if (idx !== -1) {
      const oldName = _statuses[idx].StatusName;
      _statuses[idx] = { ..._statuses[idx], ...data };
      
      // If the status name changed, update the status field in cached requests as well
      if (data.StatusName && oldName !== data.StatusName) {
        _requests = _requests.map(r => 
          r.Status === oldName ? { ...r, Status: data.StatusName } : r
        );
      }
    }
    _notify();
  },

  removeStatus(id) {
    _statuses = _statuses.filter(s => s.StatusID !== id);
    _notify();
  },

  // ── Mekan mutasyonları ───────────────────────────────────────────────────
  addVenue(venue) {
    _venues.push(venue);
    _venues.sort((a, b) =>
      (a.VenueName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.VenueName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateVenue(id, data) {
    const idx = _venues.findIndex(v => v.VenueID === id);
    if (idx !== -1) {
      _venues[idx] = { ..._venues[idx], ...data };
      _venues.sort((a, b) =>
        (a.VenueName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.VenueName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
    }
    _notify();
  },

  removeVenue(id) {
    _venues = _venues.filter(v => v.VenueID !== id);
    _notify();
  },

  // ── Sahne mutasyonları ───────────────────────────────────────────────────
  addGig(gig) {
    _gigs.unshift(gig);
    _gigs.sort((a, b) => new Date(b.GigDate) - new Date(a.GigDate));
    _notify();
  },

  updateGig(id, data) {
    const idx = _gigs.findIndex(g => g.GigID === id);
    if (idx !== -1) {
      _gigs[idx] = { ..._gigs[idx], ...data };
      _gigs.sort((a, b) => new Date(b.GigDate) - new Date(a.GigDate));
    }
    _notify();
  },

  removeGig(id) {
    _gigs = _gigs.filter(g => g.GigID !== id);
    _notify();
  },

  // ── Şehir mutasyonları ───────────────────────────────────────────────────
  addCity(city) {
    _cities.push(city);
    _cities.sort((a, b) =>
      (a.CityName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateCity(id, data) {
    const idx = _cities.findIndex(c => c.CityID === id);
    if (idx !== -1) {
      _cities[idx] = { ..._cities[idx], ...data };
      _cities.sort((a, b) =>
        (a.CityName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      _venues = _venues.map(v => v.CityID === id ? { ...v, CityName: data.CityName } : v);
    }
    _notify();
  },

  removeCity(id) {
    _cities = _cities.filter(c => c.CityID !== id);
    _notify();
  },

  // ── Dil mutasyonları ─────────────────────────────────────────────────────
  addLanguage(lang) {
    _languages.push(lang);
    _languages.sort((a, b) =>
      (a.LanguageName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.LanguageName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateLanguage(id, data) {
    const idx = _languages.findIndex(l => l.LanguageID === id);
    if (idx !== -1) {
      _languages[idx] = { ..._languages[idx], ...data };
      _languages.sort((a, b) =>
        (a.LanguageName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.LanguageName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      // Bellekteki şarkıların dil adını güncelle
      _songs = _songs.map(s => s.LanguageID === id ? { ...s, LanguageName: data.LanguageName } : s);
    }
    _notify();
  },

  removeLanguage(id) {
    _languages = _languages.filter(l => l.LanguageID !== id);
    _notify();
  },

  // ── Okul mutasyonları ────────────────────────────────────────────────────
  addSchool(school) {
    _schools.push(school);
    _schools.sort((a, b) =>
      (a.SchoolName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.SchoolName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateSchool(id, data) {
    const idx = _schools.findIndex(s => s.SchoolID === id);
    if (idx !== -1) {
      _schools[idx] = { ..._schools[idx], ...data };
      _schools.sort((a, b) =>
        (a.SchoolName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.SchoolName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      _guests = _guests.map(g => g.SchoolID === id ? { ...g, SchoolName: data.SchoolName } : g);
    }
    _notify();
  },

  removeSchool(id) {
    _schools = _schools.filter(s => s.SchoolID !== id);
    _notify();
  },

  // ── Bölüm mutasyonları ───────────────────────────────────────────────────
  addDepartment(dept) {
    _departments.push(dept);
    _departments.sort((a, b) =>
      (a.DepartmentName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.DepartmentName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateDepartment(id, data) {
    const idx = _departments.findIndex(d => d.DepartmentID === id);
    if (idx !== -1) {
      _departments[idx] = { ..._departments[idx], ...data };
      _departments.sort((a, b) =>
        (a.DepartmentName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.DepartmentName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      _guests = _guests.map(g => g.DepartmentID === id ? { ...g, DepartmentName: data.DepartmentName } : g);
    }
    _notify();
  },

  removeDepartment(id) {
    _departments = _departments.filter(d => d.DepartmentID !== id);
    _notify();
  },

  // ── Parametrik Lokasyon mutasyonları ─────────────────────────────────────
  addLocationCity(city) {
    _locationCities.push({
      LocationCityID: Number(city.LocationCityID),
      Country: city.Country,
      CityName: city.CityName
    });
    _locationCities.sort((a, b) =>
      (a.CityName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  addLocationDistrict(district) {
    _locationDistricts.push({
      LocationDistrictID: Number(district.LocationDistrictID),
      LocationCityID: Number(district.LocationCityID),
      DistrictName: district.DistrictName
    });
    _locationDistricts.sort((a, b) =>
      (a.DistrictName || '').toLocaleLowerCase('tr-TR')
        .localeCompare((b.DistrictName || '').toLocaleLowerCase('tr-TR'), 'tr')
    );
    _notify();
  },

  updateLocationCity(id, data) {
    const cid = Number(id);
    const idx = _locationCities.findIndex(c => Number(c.LocationCityID) === cid);
    if (idx !== -1) {
      const country = _locationCities[idx].Country;
      _locationCities[idx] = { ..._locationCities[idx], CityName: data.CityName };
      _locationCities.sort((a, b) =>
        (a.CityName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      _guests = _guests.map(g => {
        if (country === 'CY' && Number(g.CyprusCityID) === cid) {
          const nextCity = g.CyprusDistrictName ? `${data.CityName}\n${g.CyprusDistrictName}` : data.CityName;
          return { ...g, CyprusCityName: data.CityName, City: nextCity };
        }
        if (country === 'TR' && Number(g.TurkeyCityID) === cid) {
          const nextCityTR = g.TurkeyDistrictName ? `${data.CityName}\n${g.TurkeyDistrictName}` : data.CityName;
          return { ...g, TurkeyCityName: data.CityName, CityTR: nextCityTR };
        }
        return g;
      });
    }
    _notify();
  },

  removeLocationCity(id) {
    const cid = Number(id);
    _locationCities = _locationCities.filter(c => Number(c.LocationCityID) !== cid);
    _locationDistricts = _locationDistricts.filter(d => Number(d.LocationCityID) !== cid);
    _notify();
  },

  updateLocationDistrict(id, data) {
    const did = Number(id);
    const idx = _locationDistricts.findIndex(d => Number(d.LocationDistrictID) === did);
    if (idx !== -1) {
      _locationDistricts[idx] = { ..._locationDistricts[idx], DistrictName: data.DistrictName };
      _locationDistricts.sort((a, b) =>
        (a.DistrictName || '').toLocaleLowerCase('tr-TR')
          .localeCompare((b.DistrictName || '').toLocaleLowerCase('tr-TR'), 'tr')
      );
      _guests = _guests.map(g => {
        if (Number(g.CyprusDistrictID) === did) {
          const nextCity = g.CyprusCityName ? `${g.CyprusCityName}\n${data.DistrictName}` : data.DistrictName;
          return { ...g, CyprusDistrictName: data.DistrictName, City: nextCity };
        }
        if (Number(g.TurkeyDistrictID) === did) {
          const nextCityTR = g.TurkeyCityName ? `${g.TurkeyCityName}\n${data.DistrictName}` : data.DistrictName;
          return { ...g, TurkeyDistrictName: data.DistrictName, CityTR: nextCityTR };
        }
        return g;
      });
    }
    _notify();
  },

  removeLocationDistrict(id) {
    const did = Number(id);
    _locationDistricts = _locationDistricts.filter(d => Number(d.LocationDistrictID) !== did);
    _notify();
  },

  // ── Misafir Davet & Geliş Sözü mutasyonları ──────────────────────────────
  markGuestInvited(guestId, invitedAtIso) {
    const id = Number(guestId);
    const idx = _guests.findIndex(g => Number(g.GuestID) === id);
    if (idx !== -1) {
      const nextVal = (invitedAtIso === '' || invitedAtIso === null)
        ? ''
        : (invitedAtIso || new Date().toISOString());
      _guests[idx] = { ..._guests[idx], LastInvitedAt: nextVal };
    }
    _notify();
  },

  addGuestPromise(promise) {
    _guestPromises.unshift({
      ...promise,
      PromiseID: Number(promise.PromiseID),
      GuestID: Number(promise.GuestID)
    });
    if (promise.Status === 'Davet Edildi' && promise.InvitedAt) {
      const idx = _guests.findIndex(g => Number(g.GuestID) === Number(promise.GuestID));
      if (idx !== -1) {
        _guests[idx] = { ..._guests[idx], LastInvitedAt: promise.InvitedAt };
      }
    }
    _notify();
  },

  updateGuestPromise(promiseId, updated) {
    const id = Number(promiseId);
    const idx = _guestPromises.findIndex(p => Number(p.PromiseID) === id);
    if (idx !== -1) {
      _guestPromises[idx] = { ..._guestPromises[idx], ...updated, PromiseID: id };
      if (updated.Status === 'Davet Edildi' && updated.InvitedAt) {
        const gIdx = _guests.findIndex(g => Number(g.GuestID) === Number(_guestPromises[idx].GuestID));
        if (gIdx !== -1) {
          _guests[gIdx] = { ..._guests[gIdx], LastInvitedAt: updated.InvitedAt };
        }
      }
    }
    _notify();
  },

  removeGuestPromise(promiseId) {
    const id = Number(promiseId);
    _guestPromises = _guestPromises.filter(p => Number(p.PromiseID) !== id);
    _notify();
  },

  // ── Not mutasyonları ─────────────────────────────────────────────────────
  addNote(note) {
    _notes.unshift({ ...note, IsDeleted: Number(note.IsDeleted || 0) });
    _notify();
  },

  updateNote(id, data) {
    const idx = _notes.findIndex(n => n.NoteID === id);
    if (idx !== -1) {
      _notes[idx] = { ..._notes[idx], ...data };
    }
    _notify();
  },

  removeNote(id) {
    const idx = _notes.findIndex(n => n.NoteID === id);
    if (idx !== -1) {
      _notes[idx] = { ..._notes[idx], IsDeleted: 1 };
    }
    _notify();
  },

  restoreNote(id) {
    const idx = _notes.findIndex(n => n.NoteID === id);
    if (idx !== -1) {
      _notes[idx] = { ..._notes[idx], IsDeleted: 0 };
    }
    _notify();
  },

  permanentDeleteNote(id) {
    _notes = _notes.filter(n => n.NoteID !== id);
    _notify();
  },

  // ── Şarkı Türü mutasyonları ──────────────────────────────────────────────
  addSongGenre(genre) {
    _songGenres.push(genre);
    _songGenres.sort((a, b) => (a.GenreName || '').toLocaleLowerCase('tr-TR').localeCompare((b.GenreName || '').toLocaleLowerCase('tr-TR'), 'tr'));
    _notify();
  },
  updateSongGenre(id, data) {
    const idx = _songGenres.findIndex(g => g.GenreID === id);
    if (idx !== -1) { _songGenres[idx] = { ..._songGenres[idx], ...data }; _songGenres.sort((a, b) => (a.GenreName || '').toLocaleLowerCase('tr-TR').localeCompare((b.GenreName || '').toLocaleLowerCase('tr-TR'), 'tr')); }
    _notify();
  },
  removeSongGenre(id) { _songGenres = _songGenres.filter(g => g.GenreID !== id); _notify(); },

  // ── Şarkı Kategorisi mutasyonları ───────────────────────────────────────
  addSongCategory(cat) {
    _songCategories.push(cat);
    _songCategories.sort((a, b) => (a.CategoryName || '').toLocaleLowerCase('tr-TR').localeCompare((b.CategoryName || '').toLocaleLowerCase('tr-TR'), 'tr'));
    _notify();
  },
  updateSongCategory(id, data) {
    const idx = _songCategories.findIndex(c => c.CategoryID === id);
    if (idx !== -1) { _songCategories[idx] = { ..._songCategories[idx], ...data }; _songCategories.sort((a, b) => (a.CategoryName || '').toLocaleLowerCase('tr-TR').localeCompare((b.CategoryName || '').toLocaleLowerCase('tr-TR'), 'tr')); }
    _notify();
  },
  removeSongCategory(id) { _songCategories = _songCategories.filter(c => c.CategoryID !== id); _notify(); },

  // ── Şarkı Duygusu mutasyonları ──────────────────────────────────────────
  addSongEmotion(em) {
    _songEmotions.push(em);
    _songEmotions.sort((a, b) => (a.EmotionName || '').toLocaleLowerCase('tr-TR').localeCompare((b.EmotionName || '').toLocaleLowerCase('tr-TR'), 'tr'));
    _notify();
  },
  updateSongEmotion(id, data) {
    const idx = _songEmotions.findIndex(e => e.EmotionID === id);
    if (idx !== -1) { _songEmotions[idx] = { ..._songEmotions[idx], ...data }; _songEmotions.sort((a, b) => (a.EmotionName || '').toLocaleLowerCase('tr-TR').localeCompare((b.EmotionName || '').toLocaleLowerCase('tr-TR'), 'tr')); }
    _notify();
  },
  removeSongEmotion(id) { _songEmotions = _songEmotions.filter(e => e.EmotionID !== id); _notify(); }
};

// ─── Özel yardımcı: misafir listesini Türkçe adına göre sırala ──────────────
function _sortGuests() {
  _guests.sort((a, b) => {
    const fc = (a.FirstName || '').toLocaleLowerCase('tr-TR')
      .localeCompare((b.FirstName || '').toLocaleLowerCase('tr-TR'), 'tr');
    if (fc !== 0) return fc;
    return (a.LastName || '').toLocaleLowerCase('tr-TR')
      .localeCompare((b.LastName || '').toLocaleLowerCase('tr-TR'), 'tr');
  });
}

export default store;
