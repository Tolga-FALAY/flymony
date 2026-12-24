/**
 * api.js — Express Backend REST API CRUD İşlemleri
 */

const API_BASE_URL = typeof window !== 'undefined' && window.location.port === '5173'
  ? 'http://localhost:5000/api'
  : '/api';

async function request(endpoint, method = 'GET', data = null) {
  const token = typeof window !== 'undefined' ? localStorage.getItem('flymony_token') : null;
  const headers = {
    'Content-Type': 'application/json'
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const options = {
    method,
    headers,
    credentials: 'include' // Sends HttpOnly cookie
  };
  if (data) {
    options.body = JSON.stringify(data);
  }
  const response = await fetch(`${API_BASE_URL}${endpoint}`, options);
  if (!response.ok) {
    if ((response.status === 401 || response.status === 403) && !endpoint.startsWith('/auth')) {
      if (typeof window !== 'undefined') {
        localStorage.removeItem('flymony_token');
        window.dispatchEvent(new CustomEvent('flymony-unauthorized'));
      }
    }
    const errData = await response.json().catch(() => ({}));
    throw new Error(errData.error || `HTTP hata kodu! Durum: ${response.status}`);
  }
  return response.json();
}

export const api = {
  // ========================
  // ARTISTS API
  // ========================
  getArtists: async () => {
    const list = await request('/artists');
    return list.map(a => ({
      ArtistID: Number(a.ArtistID),
      ArtistName: a.ArtistName,
      CreatedAt: a.CreatedAt || ''
    }));
  },

  createArtist: async (data) => {
    const result = await request('/artists', 'POST', data);
    return { ArtistID: Number(result.id), ArtistName: result.ArtistName, CreatedAt: result.CreatedAt || '' };
  },

  updateArtist: async (id, data) => {
    return request(`/artists/${id}`, 'PUT', data);
  },

  deleteArtist: async (id) => {
    return request(`/artists/${id}`, 'DELETE');
  },

  // ========================
  // SONGS API
  // ========================
  getSongs: async () => {
    const list = await request('/songs');
    return list.map(s => ({
      SongID: Number(s.SongID),
      SongTitle: s.SongTitle,
      Duration: s.Duration || '',
      SongYear: s.SongYear || '',
      Lyrics: s.Lyrics || '',
      AudioPath: s.AudioPath || '',
      OriginalKey: s.OriginalKey || '',
      ChordImagePath: s.ChordImagePath || (Array.isArray(s.ChordImages) && s.ChordImages[0]) || '',
      ChordImages: Array.isArray(s.ChordImages) ? s.ChordImages : (s.ChordImagePath ? [s.ChordImagePath] : []),
      ArtistIDs: (s.ArtistIDs || []).map(Number),
      ArtistNames: s.ArtistNames || '-',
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
    }));
  },

  createSong: async (data) => {
    const result = await request('/songs', 'POST', data);
    return { SongID: Number(result.id), message: result.message };
  },

  updateSong: async (id, data) => {
    return request(`/songs/${id}`, 'PUT', data);
  },

  toggleSongFav: async (id, data) => {
    return request(`/songs/${id}/fav`, 'PATCH', data);
  },

  deleteSong: async (id) => {
    return request(`/songs/${id}`, 'DELETE');
  },

  // ========================
  // SONG GENRE PARAMS API
  // ========================
  getSongGenres: async () => {
    const list = await request('/song-genres');
    return list.map(g => ({ GenreID: Number(g.GenreID), GenreName: g.GenreName }));
  },
  createSongGenre: async (data) => {
    const result = await request('/song-genres', 'POST', data);
    return { GenreID: Number(result.GenreID), GenreName: result.GenreName };
  },
  updateSongGenre: async (id, data) => request(`/song-genres/${id}`, 'PUT', data),
  deleteSongGenre: async (id) => request(`/song-genres/${id}`, 'DELETE'),

  // ========================
  // SONG CATEGORY PARAMS API
  // ========================
  getSongCategories: async () => {
    const list = await request('/song-categories');
    return list.map(c => ({ CategoryID: Number(c.CategoryID), CategoryName: c.CategoryName }));
  },
  createSongCategory: async (data) => {
    const result = await request('/song-categories', 'POST', data);
    return { CategoryID: Number(result.CategoryID), CategoryName: result.CategoryName };
  },
  updateSongCategory: async (id, data) => request(`/song-categories/${id}`, 'PUT', data),
  deleteSongCategory: async (id) => request(`/song-categories/${id}`, 'DELETE'),

  // ========================
  // SONG EMOTION PARAMS API
  // ========================
  getSongEmotions: async () => {
    const list = await request('/song-emotions');
    return list.map(e => ({ EmotionID: Number(e.EmotionID), EmotionName: e.EmotionName }));
  },
  createSongEmotion: async (data) => {
    const result = await request('/song-emotions', 'POST', data);
    return { EmotionID: Number(result.EmotionID), EmotionName: result.EmotionName };
  },
  updateSongEmotion: async (id, data) => request(`/song-emotions/${id}`, 'PUT', data),
  deleteSongEmotion: async (id) => request(`/song-emotions/${id}`, 'DELETE'),

  // ========================
  // GUESTS API
  // ========================
  getGuests: async () => {
    const list = await request('/guests');
    return list.map(g => ({
      GuestID:        Number(g.GuestID),
      FirstName:      g.FirstName || '',
      LastName:       g.LastName || '',
      FullName:       (g.FullName || `${g.FirstName || ""} ${g.LastName || ""}`).trim(),
      PhoneNumber:    g.PhoneNumber || '',
      InstagramLink:  g.InstagramLink || '',
      City:           g.City || '',
      CityTR:         g.CityTR || '',
      CyprusCityID:       g.CyprusCityID ? Number(g.CyprusCityID) : null,
      CyprusCityName:     g.CyprusCityName || '',
      CyprusDistrictID:   g.CyprusDistrictID ? Number(g.CyprusDistrictID) : null,
      CyprusDistrictName: g.CyprusDistrictName || '',
      TurkeyCityID:       g.TurkeyCityID ? Number(g.TurkeyCityID) : null,
      TurkeyCityName:     g.TurkeyCityName || '',
      TurkeyDistrictID:   g.TurkeyDistrictID ? Number(g.TurkeyDistrictID) : null,
      TurkeyDistrictName: g.TurkeyDistrictName || '',
      SchoolID:       g.SchoolID ? Number(g.SchoolID) : null,
      SchoolName:     g.SchoolName || '',
      DepartmentID:   g.DepartmentID ? Number(g.DepartmentID) : null,
      DepartmentName: g.DepartmentName || '',
      LoyaltyLevel:   Number(g.LoyaltyLevel || 0),
      LastInvitedAt:  g.LastInvitedAt || '',
      Notes:          g.Notes || '',
      ProfilePicture: g.ProfilePicture || '',
      BirthDateDay:   g.BirthDateDay || '',
      BirthDateMonth: g.BirthDateMonth || '',
      BirthDateYear:  g.BirthDateYear || '',
      Photos:         g.Photos || [],
      RelatedGuestIDs: (g.RelatedGuestIDs || []).map(Number),
      IsMusician:     g.IsMusician ? true : false,
      CreatedAt:      g.CreatedAt || '',
      UpdatedAt:      g.UpdatedAt || ''
    }));
  },

  createGuest: async (data) => {
    const result = await request('/guests', 'POST', data);
    return { 
      GuestID: Number(result.id), 
      ProfilePicture: result.ProfilePicture,
      Photos: result.Photos,
      message: 'Guest created successfully' 
    };
  },

  updateGuest: async (id, data) => {
    return request(`/guests/${id}`, 'PUT', data);
  },

  bulkRelateGuests: async (guestIds) => {
    return request('/guests/bulk-relate', 'POST', { guestIds });
  },

  deleteGuest: async (id) => {
    return request(`/guests/${id}`, 'DELETE');
  },

  markGuestInvited: async (id, clear = false) => {
    return request(`/guests/${id}/mark-invited`, 'POST', clear ? { clear: true } : {});
  },

  // ========================
  // PARAMETRIC LOCATIONS API (CY & TR)
  // ========================
  getLocations: async () => {
    const res = await request('/locations');
    return {
      cities: (res.cities || []).map(c => ({
        LocationCityID: Number(c.LocationCityID),
        Country: c.Country,
        CityName: c.CityName
      })),
      districts: (res.districts || []).map(d => ({
        LocationDistrictID: Number(d.LocationDistrictID),
        LocationCityID: Number(d.LocationCityID),
        DistrictName: d.DistrictName
      }))
    };
  },

  createLocationCity: async (data) => {
    const res = await request('/locations/cities', 'POST', data);
    return {
      LocationCityID: Number(res.LocationCityID),
      Country: res.Country,
      CityName: res.CityName
    };
  },

  createLocationDistrict: async (data) => {
    const res = await request('/locations/districts', 'POST', data);
    return {
      LocationDistrictID: Number(res.LocationDistrictID),
      LocationCityID: Number(res.LocationCityID),
      DistrictName: res.DistrictName
    };
  },

  updateLocationCity: async (id, data) => {
    const res = await request(`/locations/cities/${id}`, 'PUT', data);
    return {
      LocationCityID: Number(res.LocationCityID),
      Country: res.Country,
      CityName: res.CityName
    };
  },

  deleteLocationCity: async (id) => {
    return request(`/locations/cities/${id}`, 'DELETE');
  },

  updateLocationDistrict: async (id, data) => {
    const res = await request(`/locations/districts/${id}`, 'PUT', data);
    return {
      LocationDistrictID: Number(res.LocationDistrictID),
      LocationCityID: Number(res.LocationCityID),
      DistrictName: res.DistrictName
    };
  },

  deleteLocationDistrict: async (id) => {
    return request(`/locations/districts/${id}`, 'DELETE');
  },

  // ========================
  // GUEST PROMISES (GELİŞ SÖZLERİ) API
  // ========================
  getGuestPromises: async () => {
    const list = await request('/guest-promises');
    return (list || []).map(p => ({
      PromiseID: Number(p.PromiseID),
      GuestID: Number(p.GuestID),
      Note: p.Note || '',
      TargetDate: p.TargetDate || '',
      TargetPeriodLabel: p.TargetPeriodLabel || '',
      TargetCityName: p.TargetCityName || '',
      TargetVenueID: p.TargetVenueID ? Number(p.TargetVenueID) : null,
      TargetVenueName: p.TargetVenueName || '',
      Status: p.Status || 'Bekliyor',
      PromisedAt: p.PromisedAt || '',
      InvitedAt: p.InvitedAt || '',
      CompletedGigID: p.CompletedGigID ? Number(p.CompletedGigID) : null,
      CreatedAt: p.CreatedAt || '',
      UpdatedAt: p.UpdatedAt || ''
    }));
  },

  createGuestPromise: async (data) => {
    return request('/guest-promises', 'POST', data);
  },

  updateGuestPromise: async (id, data) => {
    return request(`/guest-promises/${id}`, 'PUT', data);
  },

  deleteGuestPromise: async (id) => {
    return request(`/guest-promises/${id}`, 'DELETE');
  },

  // ========================
  // REQUESTS API
  // ========================
  getRequests: async () => {
    const list = await request('/requests');
    return list.map(r => ({
      RequestID:   Number(r.RequestID),
      RequestDate: r.RequestDate || '',
      UpdatedAt:   r.UpdatedAt || r.RequestDate || '',
      SongID:      Number(r.SongID),
      GuestIDs:    (r.GuestIDs || []).map(Number),
      Status:      r.Status || 'Kayıtlı',
      Link:        r.Link || '',
      Vardi:       r.Vardi ? true : false,
      Notes:       r.Notes || '',
      StatusChangeDate: r.StatusChangeDate || ''
    }));
  },

  createRequest: async (data) => {
    const nowIso = new Date().toISOString();
    const result = await request('/requests', 'POST', { ...data, UpdatedAt: data.UpdatedAt || nowIso });
    return { RequestID: Number(result.id), message: result.message, RequestDate: data.RequestDate || nowIso, UpdatedAt: data.UpdatedAt || nowIso };
  },

  updateRequest: async (id, data) => {
    const nowIso = new Date().toISOString();
    return request(`/requests/${id}`, 'PUT', { ...data, UpdatedAt: data.UpdatedAt || nowIso });
  },

  deleteRequest: async (id) => {
    return request(`/requests/${id}`, 'DELETE');
  },

  // ========================
  // REQUEST STATUSES API
  // ========================
  getStatuses: async () => {
    const list = await request('/statuses');
    return list.map(s => ({
      StatusID: Number(s.StatusID),
      StatusName: s.StatusName,
      Color: s.Color
    }));
  },

  createStatus: async (data) => {
    const result = await request('/statuses', 'POST', data);
    return { StatusID: Number(result.id), StatusName: result.StatusName, Color: result.Color };
  },

  updateStatus: async (id, data) => {
    return request(`/statuses/${id}`, 'PUT', data);
  },

  deleteStatus: async (id) => {
    return request(`/statuses/${id}`, 'DELETE');
  },

  // ========================
  // CITIES API
  // ========================
  getCities: async () => {
    const list = await request('/cities');
    return list.map(c => ({
      CityID: Number(c.CityID),
      CityName: c.CityName
    }));
  },

  createCity: async (data) => {
    const result = await request('/cities', 'POST', data);
    return {
      CityID: Number(result.CityID),
      CityName: result.CityName
    };
  },

  updateCity: async (id, data) => {
    return request(`/cities/${id}`, 'PUT', data);
  },

  deleteCity: async (id) => {
    return request(`/cities/${id}`, 'DELETE');
  },

  // ========================
  // LANGUAGES API
  // ========================
  getLanguages: async () => {
    const list = await request('/languages');
    return list.map(l => ({
      LanguageID: Number(l.LanguageID),
      LanguageName: l.LanguageName
    }));
  },

  createLanguage: async (data) => {
    const result = await request('/languages', 'POST', data);
    return {
      LanguageID: Number(result.LanguageID),
      LanguageName: result.LanguageName
    };
  },

  updateLanguage: async (id, data) => {
    return request(`/languages/${id}`, 'PUT', data);
  },

  deleteLanguage: async (id) => {
    return request(`/languages/${id}`, 'DELETE');
  },

  // ========================
  // SCHOOLS API
  // ========================
  getSchools: async () => {
    const list = await request('/schools');
    return list.map(s => ({
      SchoolID: Number(s.SchoolID),
      SchoolName: s.SchoolName
    }));
  },

  createSchool: async (data) => {
    const result = await request('/schools', 'POST', data);
    return {
      SchoolID: Number(result.SchoolID),
      SchoolName: result.SchoolName
    };
  },

  updateSchool: async (id, data) => {
    return request(`/schools/${id}`, 'PUT', data);
  },

  deleteSchool: async (id) => {
    return request(`/schools/${id}`, 'DELETE');
  },

  // ========================
  // DEPARTMENTS API
  // ========================
  getDepartments: async () => {
    const list = await request('/departments');
    return list.map(d => ({
      DepartmentID: Number(d.DepartmentID),
      DepartmentName: d.DepartmentName
    }));
  },

  createDepartment: async (data) => {
    const result = await request('/departments', 'POST', data);
    return {
      DepartmentID: Number(result.DepartmentID),
      DepartmentName: result.DepartmentName
    };
  },

  updateDepartment: async (id, data) => {
    return request(`/departments/${id}`, 'PUT', data);
  },

  deleteDepartment: async (id) => {
    return request(`/departments/${id}`, 'DELETE');
  },

  // ========================
  // VENUES API
  // ========================
  getVenues: async () => {
    const list = await request('/venues');
    return list.map(v => ({
      VenueID: Number(v.VenueID),
      VenueName: v.VenueName,
      CityID: Number(v.CityID),
      CityName: v.CityName || '-',
      ContactPerson: v.ContactPerson || '',
      ContactPhone: v.ContactPhone || '',
      InstagramLink: v.InstagramLink || '',
      Notes: v.Notes || '',
      GoogleMapsLink: v.GoogleMapsLink || '',
      Abbreviation: v.Abbreviation || ''
    }));
  },

  createVenue: async (data) => {
    const result = await request('/venues', 'POST', data);
    return {
      VenueID: Number(result.VenueID),
      VenueName: result.VenueName,
      CityID: Number(result.CityID),
      CityName: result.CityName || '-',
      ContactPerson: result.ContactPerson,
      ContactPhone: result.ContactPhone,
      InstagramLink: result.InstagramLink,
      Notes: result.Notes || '',
      GoogleMapsLink: result.GoogleMapsLink || '',
      Abbreviation: result.Abbreviation || ''
    };
  },

  updateVenue: async (id, data) => {
    return request(`/venues/${id}`, 'PUT', data);
  },

  deleteVenue: async (id) => {
    return request(`/venues/${id}`, 'DELETE');
  },

  // ========================
  // GIGS API
  // ========================
  getGigs: async () => {
    const list = await request('/gigs');
    return list.map(gig => ({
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
  },

  createGig: async (data) => {
    const result = await request('/gigs', 'POST', data);
    return { GigID: Number(result.id), message: result.message };
  },

  updateGig: async (id, data) => {
    return request(`/gigs/${id}`, 'PUT', data);
  },

  deleteGig: async (id) => {
    return request(`/gigs/${id}`, 'DELETE');
  },

  exportGigChords: async (data) => {
    return request('/gigs/export-chords', 'POST', data);
  },

  // Notes
  getNotes: async () => {
    const data = await request('/notes');
    return data.map(n => ({
      NoteID: Number(n.NoteID),
      NoteText: n.NoteText || '',
      Photos: n.Photos || [],
      IsDeleted: Number(n.IsDeleted || 0),
      CreatedAt: n.CreatedAt,
      UpdatedAt: n.UpdatedAt
    }));
  },

  createNote: async (data) => {
    const result = await request('/notes', 'POST', data);
    return { NoteID: Number(result.id), message: result.message };
  },

  updateNote: async (id, data) => {
    return request(`/notes/${id}`, 'PUT', data);
  },

  deleteNote: async (id) => {
    return request(`/notes/${id}`, 'DELETE');
  },

  restoreNote: async (id) => {
    return request(`/notes/${id}/restore`, 'PUT');
  },

  permanentDeleteNote: async (id) => {
    return request(`/notes/${id}/permanent`, 'DELETE');
  },

  // ========================
  // AUTH API
  // ========================
  login: async (username, password) => {
    const res = await request('/auth/login', 'POST', { username, password });
    if (res.token) {
      localStorage.setItem('flymony_token', res.token);
    }
    return res;
  },

  verify2FA: async (tempToken, code) => {
    const res = await request('/auth/verify-2fa', 'POST', { tempToken, code });
    if (res.token) {
      localStorage.setItem('flymony_token', res.token);
    }
    return res;
  },

  getMe: async () => {
    return request('/auth/me');
  },

  logout: async () => {
    localStorage.removeItem('flymony_token');
    return request('/auth/logout', 'POST');
  },

  setup2FA: async () => {
    return request('/auth/setup-2fa', 'POST');
  },

  enable2FA: async (code, backupCodes) => {
    return request('/auth/enable-2fa', 'POST', { code, backupCodes });
  },

  disable2FA: async (password) => {
    return request('/auth/disable-2fa', 'POST', { password });
  },

  changePassword: async (oldPassword, newPassword) => {
    return request('/auth/change-password', 'POST', { oldPassword, newPassword });
  }
};

export default api;
