import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';
import { normalizeTrText } from '../utils/guestMeta';

const cleanPhoneNumberForWhatsapp = (phone) => {
  if (!phone) return '';
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.length === 10 && cleaned.startsWith('5')) {
    cleaned = '90' + cleaned;
  } else if (cleaned.length === 11 && cleaned.startsWith('0')) {
    cleaned = '90' + cleaned.substring(1);
  }
  return cleaned;
};

const getInstagramUsername = (url) => {
  if (!url) return '';
  const match = url.match(/(?:instagram\.com\/|instagr\.am\/)([a-zA-Z0-9_\.]+)/i);
  return match ? match[1] : '';
};

const renderPhone3Lines = (phone) => {
  if (!phone) return '-';
  const digits = phone.replace(/\D/g, '');
  let p1 = '', p2 = '', p3 = '';
  if (digits.length === 11 && digits.startsWith('0')) {
    p1 = digits.substring(0, 4);
    p2 = digits.substring(4, 7);
    p3 = digits.substring(7, 11);
  } else if (digits.length === 10 && digits.startsWith('5')) {
    p1 = '0' + digits.substring(0, 3);
    p2 = digits.substring(3, 6);
    p3 = digits.substring(6, 10);
  } else {
    const parts = phone.trim().split(/\s+/);
    if (parts.length >= 3) {
      p1 = parts[0]; p2 = parts[1]; p3 = parts.slice(2).join(' ');
    } else {
      p1 = digits.substring(0, 4); p2 = digits.substring(4, 7); p3 = digits.substring(7);
    }
  }
  return (
    <div style={{ lineHeight: 1.15, fontSize: '0.8rem', fontFamily: 'monospace', textAlign: 'center' }}>
      <div>{p1}</div>
      <div>{p2}</div>
      <div>{p3}</div>
    </div>
  );
};

const COLOR_PRESETS = [
  { label: 'Mavi', hex: '#0ea5e9' },
  { label: 'Sarı', hex: '#f59e0b' },
  { label: 'Yeşil', hex: '#10b981' },
  { label: 'Mor', hex: '#8b5cf6' },
  { label: 'Kırmızı', hex: '#ef4444' },
  { label: 'Pembe', hex: '#ec4899' },
  { label: 'Turkuaz', hex: '#14b8a6' },
  { label: 'Gri', hex: '#64748b' }
];

export default function Parameters() {
  const [subTab, setSubTab] = useState('statuses'); // 'statuses', 'venues', 'cities', 'languages', 'schools', 'departments', 'locations', 'songGenres', 'songCategories', 'songEmotions'
  const [statuses, setStatuses] = useState([]);
  const [venues, setVenues] = useState([]);
  const [cities, setCities] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [schools, setSchools] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [locationCities, setLocationCities] = useState([]);
  const [locationDistricts, setLocationDistricts] = useState([]);
  const [locCountry, setLocCountry] = useState('CY');
  const [selectedLocCityId, setSelectedLocCityId] = useState(null);
  const [locCitySearch, setLocCitySearch] = useState('');
  const [locDistrictSearch, setLocDistrictSearch] = useState('');
  const [locModal, setLocModal] = useState(null); // { mode: 'city'|'district', editing: item|null, value: '', country?, cityId? }
  const [songGenres, setSongGenres] = useState([]);
  const [songCategories, setSongCategories] = useState([]);
  const [songEmotions, setSongEmotions] = useState([]);
  const [copiedVenueId, setCopiedVenueId] = useState(null);
  const [contactVenue, setContactVenue] = useState(null);
  const [noteModalVenue, setNoteModalVenue] = useState(null);

  // Simple param modal state (shared by genres, categories, emotions, schools, departments)
  const [simpleParamModal, setSimpleParamModal] = useState(null); // { type: 'genre'|'category'|'emotion'|'school'|'department', editing: item|null, value: '' }

  const [isStatusModalOpen, setIsStatusModalOpen] = useState(false);
  const [editingStatus, setEditingStatus] = useState(null);
  const [statusForm, setStatusForm] = useState({ StatusName: '', Color: '#0ea5e9' });

  const [isVenueModalOpen, setIsVenueModalOpen] = useState(false);
  const [editingVenue, setEditingVenue] = useState(null);
  const [venueForm, setVenueForm] = useState({
    VenueName: '',
    CityID: '',
    ContactPerson: '',
    ContactPhone: '',
    InstagramLink: '',
    Notes: '',
    GoogleMapsLink: '',
    Abbreviation: ''
  });

  const [isCityModalOpen, setIsCityModalOpen] = useState(false);
  const [editingCity, setEditingCity] = useState(null);
  const [cityForm, setCityForm] = useState({ CityName: '' });

  const [isLanguageModalOpen, setIsLanguageModalOpen] = useState(false);
  const [editingLanguage, setEditingLanguage] = useState(null);
  const [languageForm, setLanguageForm] = useState({ LanguageName: '' });

  useEffect(() => {
    const syncFromStore = () => {
      setStatuses([...store.statuses]);
      setVenues([...store.venues]);
      setCities([...store.cities]);
      setLanguages([...store.languages]);
      setSchools([...store.schools]);
      setDepartments([...store.departments]);
      setLocationCities([...(store.locationCities || [])]);
      setLocationDistricts([...(store.locationDistricts || [])]);
      setSongGenres([...store.songGenres]);
      setSongCategories([...store.songCategories]);
      setSongEmotions([...store.songEmotions]);
    };
    if (store.isLoaded) {
      syncFromStore();
    } else {
      store.load().then(syncFromStore);
    }
    window.addEventListener('store-updated', syncFromStore);
    return () => window.removeEventListener('store-updated', syncFromStore);
  }, []);

  // Status handlers
  const openStatusModal = (status = null) => {
    if (status) {
      setEditingStatus(status);
      setStatusForm({ StatusName: status.StatusName, Color: status.Color });
    } else {
      setEditingStatus(null);
      setStatusForm({ StatusName: '', Color: '#0ea5e9' });
    }
    setIsStatusModalOpen(true);
  };

  const closeStatusModal = () => {
    setIsStatusModalOpen(false);
    setEditingStatus(null);
  };

  const handleStatusSubmit = async (e) => {
    e.preventDefault();
    if (!statusForm.StatusName.trim()) {
      alert("Durum adı boş bırakılamaz.");
      return;
    }

    try {
      if (editingStatus) {
        await api.updateStatus(editingStatus.StatusID, statusForm);
        store.updateStatus(editingStatus.StatusID, statusForm);
      } else {
        const result = await api.createStatus(statusForm);
        store.addStatus({
          StatusID: result.StatusID,
          StatusName: result.StatusName,
          Color: result.Color
        });
      }
      closeStatusModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleStatusDelete = async (status) => {
    if (window.confirm(`"${status.StatusName}" durum parametresini silmek istediğinize emin misiniz?`)) {
      try {
        await api.deleteStatus(status.StatusID);
        store.removeStatus(status.StatusID);
      } catch (err) {
        alert(err.message);
      }
    }
  };

  // Venue handlers
  const openVenueModal = (venue = null) => {
    if (venue) {
      setEditingVenue(venue);
      setVenueForm({
        VenueName: venue.VenueName,
        CityID: venue.CityID || '',
        ContactPerson: venue.ContactPerson || '',
        ContactPhone: venue.ContactPhone || '',
        InstagramLink: venue.InstagramLink || '',
        Notes: venue.Notes || '',
        GoogleMapsLink: venue.GoogleMapsLink || '',
        Abbreviation: venue.Abbreviation || ''
      });
    } else {
      setEditingVenue(null);
      setVenueForm({
        VenueName: '',
        CityID: store.cities.length > 0 ? store.cities[0].CityID : '',
        ContactPerson: '',
        ContactPhone: '',
        InstagramLink: '',
        Notes: '',
        GoogleMapsLink: '',
        Abbreviation: ''
      });
    }
    setIsVenueModalOpen(true);
  };

  const closeVenueModal = () => {
    setIsVenueModalOpen(false);
    setEditingVenue(null);
  };

  const handleCopyLink = (venueId, link) => {
    let copyPromise;
    if (navigator.clipboard && window.isSecureContext) {
      copyPromise = navigator.clipboard.writeText(link);
    } else {
      // Fallback for non-HTTPS (e.g. HTTP testing on mobile/local network)
      const textArea = document.createElement("textarea");
      textArea.value = link;
      textArea.style.position = "fixed";
      textArea.style.left = "-999999px";
      textArea.style.top = "-999999px";
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      try {
        document.execCommand('copy');
        copyPromise = Promise.resolve();
      } catch (err) {
        copyPromise = Promise.reject(err);
      }
      document.body.removeChild(textArea);
    }

    copyPromise.then(() => {
      setCopiedVenueId(venueId);
      setTimeout(() => setCopiedVenueId(null), 1500);
    }).catch(err => {
      console.error("Copy failed:", err);
      alert("Kopyalama başarısız oldu.");
    });
  };

  const handleVenueSubmit = async (e) => {
    e.preventDefault();
    if (!venueForm.VenueName.trim()) {
      alert("Mekan adı boş bırakılamaz.");
      return;
    }
    if (!venueForm.CityID) {
      alert("Lütfen bir şehir seçin.");
      return;
    }

    try {
      if (editingVenue) {
        await api.updateVenue(editingVenue.VenueID, venueForm);
        store.updateVenue(editingVenue.VenueID, {
          ...venueForm,
          CityName: store.cities.find(c => c.CityID === Number(venueForm.CityID))?.CityName || '-'
        });
      } else {
        const result = await api.createVenue(venueForm);
        store.addVenue({
          VenueID: result.VenueID,
          VenueName: result.VenueName,
          CityID: result.CityID,
          CityName: result.CityName,
          ContactPerson: result.ContactPerson,
          ContactPhone: result.ContactPhone,
          InstagramLink: result.InstagramLink,
          Notes: result.Notes,
          GoogleMapsLink: result.GoogleMapsLink,
          Abbreviation: result.Abbreviation
        });
      }
      closeVenueModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleVenueDelete = async (venue) => {
    if (window.confirm(`"${venue.VenueName}" mekan kaydını silmek istediğinize emin misiniz?`)) {
      try {
        await api.deleteVenue(venue.VenueID);
        store.removeVenue(venue.VenueID);
      } catch (err) {
        alert(err.message);
      }
    }
  };

  // City handlers
  const openCityModal = (city = null) => {
    if (city) {
      setEditingCity(city);
      setCityForm({ CityName: city.CityName });
    } else {
      setEditingCity(null);
      setCityForm({ CityName: '' });
    }
    setIsCityModalOpen(true);
  };

  const closeCityModal = () => {
    setIsCityModalOpen(false);
    setEditingCity(null);
  };

  const handleCitySubmit = async (e) => {
    e.preventDefault();
    if (!cityForm.CityName.trim()) {
      alert("Şehir adı boş bırakılamaz.");
      return;
    }

    try {
      if (editingCity) {
        await api.updateCity(editingCity.CityID, cityForm);
        store.updateCity(editingCity.CityID, cityForm);
      } else {
        const result = await api.createCity(cityForm);
        store.addCity({
          CityID: result.CityID,
          CityName: result.CityName
        });
      }
      closeCityModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleCityDelete = async (city) => {
    if (window.confirm(`"${city.CityName}" şehir parametresini silmek istediğinize emin misiniz?`)) {
      try {
        await api.deleteCity(city.CityID);
        store.removeCity(city.CityID);
      } catch (err) {
        alert(err.message);
      }
    }
  };

  // Language handlers
  const openLanguageModal = (lang = null) => {
    if (lang) {
      setEditingLanguage(lang);
      setLanguageForm({ LanguageName: lang.LanguageName });
    } else {
      setEditingLanguage(null);
      setLanguageForm({ LanguageName: '' });
    }
    setIsLanguageModalOpen(true);
  };

  const closeLanguageModal = () => {
    setIsLanguageModalOpen(false);
    setEditingLanguage(null);
  };

  const handleLanguageSubmit = async (e) => {
    e.preventDefault();
    if (!languageForm.LanguageName.trim()) {
      alert("Dil adı boş bırakılamaz.");
      return;
    }

    try {
      if (editingLanguage) {
        await api.updateLanguage(editingLanguage.LanguageID, languageForm);
        store.updateLanguage(editingLanguage.LanguageID, languageForm);
      } else {
        const result = await api.createLanguage(languageForm);
        store.addLanguage({
          LanguageID: result.LanguageID,
          LanguageName: result.LanguageName
        });
      }
      closeLanguageModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleLanguageDelete = async (lang) => {
    if (window.confirm(`"${lang.LanguageName}" dil parametresini silmek istediğinize emin misiniz?`)) {
      try {
        await api.deleteLanguage(lang.LanguageID);
        store.removeLanguage(lang.LanguageID);
      } catch (err) {
        alert(err.message);
      }
    }
  };

  // Helper to draw status badge preview
  const getStatusBadgeStyle = (color) => {
    const hex = color.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16) || 148;
    const g = parseInt(hex.substring(2, 4), 16) || 163;
    const b = parseInt(hex.substring(4, 6), 16) || 184;
    return {
      backgroundColor: `rgba(${r}, ${g}, ${b}, 0.12)`,
      color: color,
      border: `1px solid rgba(${r}, ${g}, ${b}, 0.25)`,
      padding: '0.35rem 0.85rem',
      borderRadius: '999px',
      fontWeight: 'bold',
      fontSize: '0.82rem',
      display: 'inline-block'
    };
  };

  // ── Simple Param (Genre/Category/Emotion/School/Department) handlers ────────
  const openSimpleParam = (type, item = null) => {
    const nameField =
      type === 'genre' ? 'GenreName' :
      type === 'category' ? 'CategoryName' :
      type === 'emotion' ? 'EmotionName' :
      type === 'school' ? 'SchoolName' : 'DepartmentName';
    setSimpleParamModal({ type, editing: item, value: item ? item[nameField] : '' });
  };
  const closeSimpleParam = () => setSimpleParamModal(null);

  const handleSimpleParamSubmit = async (e) => {
    e.preventDefault();
    if (!simpleParamModal) return;
    const { type, editing, value } = simpleParamModal;
    const trimmed = value.trim();
    if (!trimmed) { alert('Alan boş bırakılamaz.'); return; }
    try {
      if (type === 'genre') {
        if (editing) {
          await api.updateSongGenre(editing.GenreID, { GenreName: trimmed });
          store.updateSongGenre(editing.GenreID, { GenreName: trimmed });
        } else {
          const res = await api.createSongGenre({ GenreName: trimmed });
          store.addSongGenre(res);
        }
      } else if (type === 'category') {
        if (editing) {
          await api.updateSongCategory(editing.CategoryID, { CategoryName: trimmed });
          store.updateSongCategory(editing.CategoryID, { CategoryName: trimmed });
        } else {
          const res = await api.createSongCategory({ CategoryName: trimmed });
          store.addSongCategory(res);
        }
      } else if (type === 'emotion') {
        if (editing) {
          await api.updateSongEmotion(editing.EmotionID, { EmotionName: trimmed });
          store.updateSongEmotion(editing.EmotionID, { EmotionName: trimmed });
        } else {
          const res = await api.createSongEmotion({ EmotionName: trimmed });
          store.addSongEmotion(res);
        }
      } else if (type === 'school') {
        if (editing) {
          await api.updateSchool(editing.SchoolID, { SchoolName: trimmed });
          store.updateSchool(editing.SchoolID, { SchoolName: trimmed });
        } else {
          const res = await api.createSchool({ SchoolName: trimmed });
          store.addSchool(res);
        }
      } else {
        if (editing) {
          await api.updateDepartment(editing.DepartmentID, { DepartmentName: trimmed });
          store.updateDepartment(editing.DepartmentID, { DepartmentName: trimmed });
        } else {
          const res = await api.createDepartment({ DepartmentName: trimmed });
          store.addDepartment(res);
        }
      }
      closeSimpleParam();
    } catch (err) { alert(err.message); }
  };

  const handleSimpleParamDelete = async (type, item) => {
    const nameField =
      type === 'genre' ? 'GenreName' :
      type === 'category' ? 'CategoryName' :
      type === 'emotion' ? 'EmotionName' :
      type === 'school' ? 'SchoolName' : 'DepartmentName';
    const idField =
      type === 'genre' ? 'GenreID' :
      type === 'category' ? 'CategoryID' :
      type === 'emotion' ? 'EmotionID' :
      type === 'school' ? 'SchoolID' : 'DepartmentID';
    const label =
      type === 'genre' ? 'şarkı türünü' :
      type === 'category' ? 'kategoriyi' :
      type === 'emotion' ? 'duyguyu' :
      type === 'school' ? 'okulu' : 'bölümü';
    if (window.confirm(`"${item[nameField]}" ${label} silmek istediğinize emin misiniz?`)) {
      try {
        if (type === 'genre') { await api.deleteSongGenre(item[idField]); store.removeSongGenre(item[idField]); }
        else if (type === 'category') { await api.deleteSongCategory(item[idField]); store.removeSongCategory(item[idField]); }
        else if (type === 'emotion') { await api.deleteSongEmotion(item[idField]); store.removeSongEmotion(item[idField]); }
        else if (type === 'school') { await api.deleteSchool(item[idField]); store.removeSchool(item[idField]); }
        else { await api.deleteDepartment(item[idField]); store.removeDepartment(item[idField]); }
      } catch (err) { alert(err.message); }
    }
  };

  // Parametric Cyprus & Turkey Location Handlers
  const openLocModal = (mode, editing = null) => {
    if (mode === 'city') {
      setLocModal({
        mode: 'city',
        editing,
        country: editing ? editing.Country : locCountry,
        value: editing ? editing.CityName : ''
      });
    } else {
      const targetCityId = editing ? Number(editing.LocationCityID) : Number(selectedLocCityId);
      if (!targetCityId) {
        alert('Lütfen önce sol taraftan bir şehir seçin.');
        return;
      }
      setLocModal({
        mode: 'district',
        editing,
        cityId: targetCityId,
        value: editing ? editing.DistrictName : ''
      });
    }
  };

  const handleLocModalSubmit = async (e) => {
    e.preventDefault();
    if (!locModal) return;
    const val = (locModal.value || '').trim();
    if (!val) {
      alert('Ad alanı boş bırakılamaz.');
      return;
    }
    try {
      if (locModal.mode === 'city') {
        if (locModal.editing) {
          const updated = await api.updateLocationCity(locModal.editing.LocationCityID, { CityName: val });
          store.updateLocationCity(locModal.editing.LocationCityID, updated);
        } else {
          const created = await api.createLocationCity({ Country: locModal.country, CityName: val });
          store.addLocationCity(created);
          setSelectedLocCityId(created.LocationCityID);
        }
      } else {
        if (locModal.editing) {
          const updated = await api.updateLocationDistrict(locModal.editing.LocationDistrictID, { DistrictName: val });
          store.updateLocationDistrict(locModal.editing.LocationDistrictID, updated);
        } else {
          const created = await api.createLocationDistrict({ LocationCityID: locModal.cityId, DistrictName: val });
          store.addLocationDistrict(created);
        }
      }
      setLocModal(null);
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteLocCity = async (city) => {
    const distCount = locationDistricts.filter(d => Number(d.LocationCityID) === Number(city.LocationCityID)).length;
    const msg = distCount > 0
      ? `"${city.CityName}" şehrini ve bağlı ${distCount} ilçesini silmek istediğinize emin misiniz?`
      : `"${city.CityName}" şehrini silmek istediğinize emin misiniz?`;
    if (!window.confirm(msg)) return;
    try {
      await api.deleteLocationCity(city.LocationCityID);
      store.removeLocationCity(city.LocationCityID);
      if (Number(selectedLocCityId) === Number(city.LocationCityID)) {
        setSelectedLocCityId(null);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDeleteLocDistrict = async (dist) => {
    if (!window.confirm(`"${dist.DistrictName}" ilçe / beldesini silmek istediğinize emin misiniz?`)) return;
    try {
      await api.deleteLocationDistrict(dist.LocationDistrictID);
      store.removeLocationDistrict(dist.LocationDistrictID);
    } catch (err) {
      alert(err.message);
    }
  };

  return (
    <div className="tab-content active" style={{ animation: 'fadeIn 0.4s ease-out' }}>
      <div className="section-header">
        <h2>Sistem Parametreleri</h2>
      </div>

      {/* Sub tabs navigation */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', borderBottom: '1px solid var(--border)', paddingBottom: '0.5rem', marginBottom: '1.5rem' }}>
        <button
          className={`btn ${subTab === 'statuses' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('statuses')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🚦 Durumlar
        </button>
        <button
          className={`btn ${subTab === 'venues' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('venues')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          📍 Mekanlar
        </button>
        <button
          className={`btn ${subTab === 'cities' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('cities')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🏙️ Şehirler
        </button>
        <button
          className={`btn ${subTab === 'languages' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('languages')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🌐 Diller
        </button>
        <button
          className={`btn ${subTab === 'songGenres' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('songGenres')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🎵 Şarkı Türleri
        </button>
        <button
          className={`btn ${subTab === 'songCategories' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('songCategories')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🗂️ Kategoriler
        </button>
        <button
          className={`btn ${subTab === 'songEmotions' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('songEmotions')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          💜 Duygular
        </button>
        <button
          className={`btn ${subTab === 'schools' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('schools')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🏫 Okullar
        </button>
        <button
          className={`btn ${subTab === 'departments' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('departments')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🎓 Bölümler
        </button>
        <button
          className={`btn ${subTab === 'locations' ? 'btn-primary' : 'btn-outline'}`}
          onClick={() => setSubTab('locations')}
          style={{ padding: '0.5rem 1.25rem', borderRadius: '10px', fontSize: '0.9rem' }}
        >
          🗺️ Misafir Şehir / İlçe
        </button>
      </div>

      {/* --- STATUSES VIEW --- */}
      {subTab === 'statuses' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-muted)' }}>
              Şarkı istekleri için kullanılan durumları ve renklerini yönetin.
            </p>
            <button className="btn btn-primary btn-sm" onClick={() => openStatusModal()}>
              + Yeni Durum Tanımla
            </button>
          </div>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Durum Adı</th>
                  <th>Görünüm Önizleme</th>
                  <th>Renk Kodu</th>
                  <th style={{ width: '150px', textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {statuses.map(s => {
                  const usageCount = store.requests.filter(r => r.Status === s.StatusName).length;
                  return (
                  <tr key={s.StatusID}>
                    <td data-label="Durum Adı" style={{ fontWeight: 600 }}>{s.StatusName} <span style={{ color: 'var(--text-muted)', fontSize: '0.85em' }}>({usageCount})</span></td>
                    <td data-label="Görünüm Önizleme">
                      <span style={getStatusBadgeStyle(s.Color)}>{s.StatusName}</span>
                    </td>
                    <td data-label="Renk Kodu">
                      <span style={{ fontFamily: 'monospace', fontSize: '0.9rem', color: 'var(--text-muted)' }}>{s.Color}</span>
                    </td>
                    <td data-label="İşlemler">
                      <div className="action-btns">
                        <button className="btn btn-sm btn-outline" onClick={() => openStatusModal(s)}>Düzenle</button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleStatusDelete(s)}>Sil</button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {statuses.length === 0 && (
                  <tr><td colSpan="4" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* --- VENUES VIEW --- */}
      {subTab === 'venues' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-muted)' }}>
              Etkinliklerin ve programların yapıldığı mekanları tanımlayın.
            </p>
            <button className="btn btn-primary btn-sm" onClick={() => openVenueModal()}>
              + Yeni Mekan Ekle
            </button>
          </div>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>MEKAN ADI</th>
                  <th>ŞEHİR</th>
                  <th>İRTİBAT</th>
                  <th style={{ textAlign: 'center' }}>CEP NO</th>
                  <th style={{ textAlign: 'center' }}>INSTA</th>
                  <th>KONUM</th>
                  <th style={{ width: '150px', textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {venues.map(v => {
                  const usageCount = store.gigs.filter(g => g.VenueID === v.VenueID).length;
                  return (
                  <tr key={v.VenueID}>
                    <td data-label="MEKAN ADI" style={{ fontWeight: 600 }}>{v.VenueName} <span style={{ color: 'var(--text-muted)', fontSize: '0.85em' }}>({usageCount})</span></td>
                    <td data-label="ŞEHİR" style={{ fontWeight: 500 }}>{v.CityName || '-'}</td>
                    <td data-label="İRTİBAT">{v.ContactPerson || '-'}</td>
                    <td data-label="CEP NO" style={{ textAlign: 'center' }}>
                      {v.ContactPhone ? (
                        <span
                          style={{ color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }}
                          onClick={() => setContactVenue(v)}
                        >
                          {renderPhone3Lines(v.ContactPhone)}
                        </span>
                      ) : (
                        '-'
                      )}
                    </td>
                    <td data-label="INSTA" style={{ textAlign: 'center' }}>
                      {v.InstagramLink ? (
                        <a
                          href={v.InstagramLink}
                          target="_blank"
                          rel="noreferrer"
                          className="instagram-link-badge"
                        >
                          Profil
                        </a>
                      ) : '-'}
                    </td>
                    <td data-label="KONUM">
                      {v.GoogleMapsLink ? (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          onClick={() => handleCopyLink(v.VenueID, v.GoogleMapsLink)}
                          title="Google Harita Konumunu Kopyala"
                          style={{
                            padding: '0.35rem 0.65rem',
                            borderRadius: '8px',
                            fontSize: '0.82rem',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: '0.3rem',
                            cursor: 'pointer',
                            backgroundColor: copiedVenueId === v.VenueID ? '#d1fae5' : 'transparent',
                            borderColor: copiedVenueId === v.VenueID ? '#34d399' : 'var(--border-strong)',
                            color: copiedVenueId === v.VenueID ? '#065f46' : 'var(--text-main)',
                            transition: 'all 0.2s ease',
                            fontWeight: '600'
                          }}
                        >
                          {copiedVenueId === v.VenueID ? '✅ Kopyalandı' : 'Kopyala'}
                        </button>
                      ) : '-'}
                    </td>
                    <td data-label="İşlemler">
                      <div className="action-btns">
                        {String(v.Notes || '').trim().length > 0 && (
                          <button 
                            className="btn btn-sm" 
                            style={{ background: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '0.35rem 0.55rem', borderRadius: '6px', cursor: 'pointer', marginRight: '0.2rem' }}
                            onClick={() => setNoteModalVenue(v)}
                            title={v.Notes}
                          >
                            📝
                          </button>
                        )}
                        <button className="btn btn-sm btn-outline" onClick={() => openVenueModal(v)}>Düzenle</button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleVenueDelete(v)}>Sil</button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {venues.length === 0 && (
                  <tr><td colSpan="7" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* --- CITIES VIEW --- */}
      {subTab === 'cities' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-muted)' }}>
              Mekanların bağlı olduğu şehir listelerini yönetin.
            </p>
            <button className="btn btn-primary btn-sm" onClick={() => openCityModal()}>
              + Yeni Şehir Ekle
            </button>
          </div>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Şehir Adı</th>
                  <th style={{ width: '150px', textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {cities.map(c => {
                  const usageCount = store.venues.filter(v => v.CityID === c.CityID).length;
                  return (
                  <tr key={c.CityID}>
                    <td data-label="Şehir Adı" style={{ fontWeight: 600 }}>{c.CityName} <span style={{ color: 'var(--text-muted)', fontSize: '0.85em' }}>({usageCount})</span></td>
                    <td data-label="İşlemler">
                      <div className="action-btns">
                        <button className="btn btn-sm btn-outline" onClick={() => openCityModal(c)}>Düzenle</button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleCityDelete(c)}>Sil</button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {cities.length === 0 && (
                  <tr><td colSpan="2" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* --- LANGUAGES VIEW --- */}
      {subTab === 'languages' && (
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
            <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-muted)' }}>
              Şarkıların ve isteklerin dillerini yönetin.
            </p>
            <button className="btn btn-primary btn-sm" onClick={() => openLanguageModal()}>
              + Yeni Dil Ekle
            </button>
          </div>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Dil Adı</th>
                  <th style={{ width: '150px', textAlign: 'right' }}>İşlemler</th>
                </tr>
              </thead>
              <tbody>
                {languages.map(l => {
                  const usageCount = store.songs.filter(s => s.LanguageID === l.LanguageID).length;
                  return (
                  <tr key={l.LanguageID}>
                    <td data-label="Dil Adı" style={{ fontWeight: 600 }}>{l.LanguageName} <span style={{ color: 'var(--text-muted)', fontSize: '0.85em' }}>({usageCount})</span></td>
                    <td data-label="İşlemler">
                      <div className="action-btns">
                        <button className="btn btn-sm btn-outline" onClick={() => openLanguageModal(l)}>Düzenle</button>
                        <button className="btn btn-sm btn-danger" onClick={() => handleLanguageDelete(l)}>Sil</button>
                      </div>
                    </td>
                  </tr>
                  );
                })}
                {languages.length === 0 && (
                  <tr><td colSpan="2" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* --- STATUS ADD/EDIT MODAL --- */}
      {isStatusModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h2>{editingStatus ? 'Durumu Düzenle' : 'Yeni Durum Tanımla'}</h2>
              <button className="close-btn" onClick={closeStatusModal}>&times;</button>
            </div>
            <form onSubmit={handleStatusSubmit}>
              <div className="form-group">
                <label>Durum İsmi</label>
                <input
                  type="text"
                  value={statusForm.StatusName}
                  onChange={e => setStatusForm({ ...statusForm, StatusName: e.target.value })}
                  placeholder="Örn: Beklemede, Sıraya Alındı..."
                  required
                />
              </div>

              <div className="form-group">
                <label>Renk Seçimi</label>
                <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center' }}>
                  <input
                    type="color"
                    value={statusForm.Color}
                    onChange={e => setStatusForm({ ...statusForm, Color: e.target.value })}
                    style={{
                      width: '50px',
                      height: '40px',
                      border: '1px solid var(--border-strong)',
                      borderRadius: '8px',
                      padding: 0,
                      cursor: 'pointer'
                    }}
                  />
                  <span style={{ fontFamily: 'monospace', fontSize: '0.95rem' }}>{statusForm.Color}</span>
                </div>
              </div>

              <div className="form-group" style={{ marginTop: '0.5rem' }}>
                <label style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Hızlı Renk Şablonları</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem', marginTop: '0.25rem' }}>
                  {COLOR_PRESETS.map(preset => (
                    <button
                      key={preset.hex}
                      type="button"
                      onClick={() => setStatusForm({ ...statusForm, Color: preset.hex })}
                      title={preset.label}
                      style={{
                        width: '28px',
                        height: '28px',
                        borderRadius: '50%',
                        backgroundColor: preset.hex,
                        border: statusForm.Color === preset.hex ? '3px solid #000' : '1px solid rgba(0,0,0,0.1)',
                        cursor: 'pointer',
                        transform: statusForm.Color === preset.hex ? 'scale(1.1)' : 'none',
                        transition: 'transform 0.15s ease'
                      }}
                    />
                  ))}
                </div>
              </div>

              <div className="form-group" style={{ marginTop: '1.5rem', padding: '0.75rem', borderRadius: '8px', background: 'var(--surface-muted)' }}>
                <label style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginBottom: '0.35rem' }}>Badge Önizlemesi</label>
                <div style={{ textAlign: 'center', padding: '0.25rem' }}>
                  <span style={getStatusBadgeStyle(statusForm.Color)}>
                    {statusForm.StatusName || 'Durum Metni'}
                  </span>
                </div>
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={closeStatusModal}>İptal</button>
                <button type="submit" className="btn btn-primary">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- VENUE ADD/EDIT MODAL --- */}
      {isVenueModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h2>{editingVenue ? 'Mekanı Düzenle' : 'Yeni Mekan Ekle'}</h2>
              <button className="close-btn" onClick={closeVenueModal}>&times;</button>
            </div>
            <form onSubmit={handleVenueSubmit}>
              <div className="form-group">
                <label>Mekan Adı</label>
                <input
                  type="text"
                  value={venueForm.VenueName}
                  onChange={e => setVenueForm({ ...venueForm, VenueName: e.target.value })}
                  placeholder="Mekan veya Sahne Adı..."
                  required
                />
              </div>

              <div className="form-group">
                <label>Kısaltma</label>
                <input
                  type="text"
                  value={venueForm.Abbreviation || ''}
                  onChange={e => setVenueForm({ ...venueForm, Abbreviation: e.target.value })}
                  placeholder="Mekan Kısaltması..."
                />
              </div>

              <div className="form-group">
                <label>Şehir (Zorunlu)</label>
                <select
                  value={venueForm.CityID}
                  onChange={e => setVenueForm({ ...venueForm, CityID: e.target.value })}
                  required
                  style={{
                    width: '100%',
                    padding: '0.75rem',
                    border: '1px solid var(--border-strong)',
                    borderRadius: '10px',
                    backgroundColor: 'var(--surface)',
                    color: 'var(--text)'
                  }}
                >
                  <option value="">Şehir Seçin...</option>
                  {cities.map(c => (
                    <option key={c.CityID} value={c.CityID}>{c.CityName}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label>Kontak Kişi</label>
                <input
                  type="text"
                  value={venueForm.ContactPerson}
                  onChange={e => setVenueForm({ ...venueForm, ContactPerson: e.target.value })}
                  placeholder="İrtibata geçilecek yetkili..."
                />
              </div>

              <div className="form-group">
                <label>Kontak Telefon</label>
                <input
                  type="tel"
                  value={venueForm.ContactPhone}
                  onChange={e => setVenueForm({ ...venueForm, ContactPhone: e.target.value })}
                  placeholder="Telefon Numarası..."
                />
              </div>

              <div className="form-group">
                <label>Mekan Instagram Bağlantısı</label>
                <input
                  type="url"
                  value={venueForm.InstagramLink}
                  onChange={e => setVenueForm({ ...venueForm, InstagramLink: e.target.value })}
                  placeholder="https://instagram.com/..."
                />
              </div>

              <div className="form-group">
                <label>Google Harita (Konum) Linki</label>
                <input
                  type="url"
                  value={venueForm.GoogleMapsLink || ''}
                  onChange={e => setVenueForm({ ...venueForm, GoogleMapsLink: e.target.value })}
                  placeholder="https://maps.google.com/..."
                />
              </div>

              <div className="form-group">
                <label>Notlar</label>
                <textarea
                  value={venueForm.Notes || ''}
                  onChange={e => setVenueForm({ ...venueForm, Notes: e.target.value })}
                  placeholder="Mekan hakkında notlar..."
                  rows={2}
                  style={{ resize: 'vertical' }}
                />
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={closeVenueModal}>İptal</button>
                <button type="submit" className="btn btn-primary">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- CITY ADD/EDIT MODAL --- */}
      {isCityModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h2>{editingCity ? 'Şehri Düzenle' : 'Yeni Şehir Ekle'}</h2>
              <button className="close-btn" onClick={closeCityModal}>&times;</button>
            </div>
            <form onSubmit={handleCitySubmit}>
              <div className="form-group">
                <label>Şehir Adı</label>
                <input
                  type="text"
                  value={cityForm.CityName}
                  onChange={e => setCityForm({ ...cityForm, CityName: e.target.value })}
                  placeholder="Örn: İstanbul, Ankara..."
                  required
                />
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={closeCityModal}>İptal</button>
                <button type="submit" className="btn btn-primary">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* --- LANGUAGE ADD/EDIT MODAL --- */}
      {isLanguageModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '400px' }}>
            <div className="modal-header">
              <h2>{editingLanguage ? 'Dili Düzenle' : 'Yeni Dil Ekle'}</h2>
              <button className="close-btn" onClick={closeLanguageModal}>&times;</button>
            </div>
            <form onSubmit={handleLanguageSubmit}>
              <div className="form-group">
                <label>Dil Adı</label>
                <input
                  type="text"
                  value={languageForm.LanguageName}
                  onChange={e => setLanguageForm({ ...languageForm, LanguageName: e.target.value })}
                  placeholder="Örn: Türkçe, İngilizce..."
                  required
                />
              </div>

              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={closeLanguageModal}>İptal</button>
                <button type="submit" className="btn btn-primary">Kaydet</button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* VENUE CONTACT MODAL */}
      {contactVenue && (() => {
        const phoneClean = cleanPhoneNumberForWhatsapp(contactVenue.ContactPhone);
        const igUsername = getInstagramUsername(contactVenue.InstagramLink);
        return createPortal(
          <div className="modal-overlay" style={{ zIndex: 1300 }} onClick={() => setContactVenue(null)}>
            <div className="modal-content" style={{ maxWidth: '350px', padding: '1.5rem', borderRadius: '12px' }} onClick={e => e.stopPropagation()}>
              <div className="modal-header" style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ fontSize: '1.2rem', margin: 0 }}>İletişim Seçenekleri</h2>
                <button type="button" className="close-btn" onClick={() => setContactVenue(null)}>&times;</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: '#1e293b', marginBottom: '0.75rem', textAlign: 'center' }}>
                  {contactVenue.VenueName} {contactVenue.ContactPerson ? `(${contactVenue.ContactPerson})` : ''}
                </div>
                
                {/* Mobil Arama */}
                <a
                  href={`tel:${contactVenue.ContactPhone}`}
                  className="btn btn-outline"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0.75rem 1rem', textDecoration: 'none', color: 'inherit' }}
                  onClick={() => setContactVenue(null)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '10px', color: '#3b82f6' }}>
                    <rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect>
                    <line x1="12" y1="18" x2="12.01" y2="18"></line>
                  </svg>
                  Mobil Arama
                </a>
                
                {/* WhatsApp Arama */}
                <a
                  href={`whatsapp://call?phone=${phoneClean}`}
                  className="btn btn-outline"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0.75rem 1rem', textDecoration: 'none', color: 'inherit' }}
                  onClick={() => setContactVenue(null)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: '10px', color: '#22c55e' }}>
                    <path d="M12.004 2C6.51 2 2.014 6.5 2.014 12c0 2.13.67 4.13 1.81 5.79l-1.2 4.41 4.54-1.18c1.58.86 3.38 1.3 5.24 1.3 5.494 0 9.99-4.5 9.99-10S17.498 2 12.004 2zm0 1.95c4.43 0 8.04 3.61 8.04 8.05s-3.61 8.05-8.04 8.05c-1.63 0-3.19-.5-4.52-1.42l-.33-.21-2.73.71.73-2.67-.25-.37c-1.02-1.42-1.57-3.12-1.57-4.89 0-4.44 3.61-8.05 8.04-8.05zM9.474 8.01c-.18 0-.46.07-.7.33-.25.26-.95.93-.95 2.27 0 1.34.98 2.63 1.11 2.81.14.19 1.9 2.9 4.62 4.08.65.28 1.15.45 1.54.57.65.21 1.25.18 1.72.11.52-.08 1.6-.65 1.82-1.29.23-.63.23-1.18.16-1.29-.07-.11-.25-.18-.53-.32-.28-.14-1.19-.44-2.27-1.4-.84-.75-1.4-1.67-1.57-1.95-.17-.28-.02-.43.12-.57.13-.13.28-.32.42-.48.14-.16.19-.27.28-.46.09-.18.05-.35-.02-.48-.07-.14-.61-1.48-.84-2.02-.22-.54-.45-.46-.61-.47h-.49z"/>
                  </svg>
                  WhatsApp Arama
                </a>
                
                {/* WhatsApp Mesaj */}
                <a
                  href={`https://wa.me/${phoneClean}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-outline"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0.75rem 1rem', textDecoration: 'none', color: 'inherit' }}
                  onClick={() => setContactVenue(null)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: '10px', color: '#22c55e' }}>
                    <path d="M12.004 2C6.51 2 2.014 6.5 2.014 12c0 2.13.67 4.13 1.81 5.79l-1.2 4.41 4.54-1.18c1.58.86 3.38 1.3 5.24 1.3 5.494 0 9.99-4.5 9.99-10S17.498 2 12.004 2zm0 1.95c4.43 0 8.04 3.61 8.04 8.05s-3.61 8.05-8.04 8.05c-1.63 0-3.19-.5-4.52-1.42l-.33-.21-2.73.71.73-2.67-.25-.37c-1.02-1.42-1.57-3.12-1.57-4.89 0-4.44 3.61-8.05 8.04-8.05zM9.474 8.01c-.18 0-.46.07-.7.33-.25.26-.95.93-.95 2.27 0 1.34.98 2.63 1.11 2.81.14.19 1.9 2.9 4.62 4.08.65.28 1.15.45 1.54.57.65.21 1.25.18 1.72.11.52-.08 1.6-.65 1.82-1.29.23-.63.23-1.18.16-1.29-.07-.11-.25-.18-.53-.32-.28-.14-1.19-.44-2.27-1.4-.84-.75-1.4-1.67-1.57-1.95-.17-.28-.02-.43.12-.57.13-.13.28-.32.42-.48.14-.16.19-.27.28-.46.09-.18.05-.35-.02-.48-.07-.14-.61-1.48-.84-2.02-.22-.54-.45-.46-.61-.47h-.49z"/>
                  </svg>
                  WhatsApp Mesaj
                </a>

                {contactVenue.InstagramLink && igUsername && (
                  <a
                    href={`https://instagram.com/direct/t/${igUsername}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-outline"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0.75rem 1rem', textDecoration: 'none', color: 'inherit' }}
                    onClick={() => setContactVenue(null)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ marginRight: '10px', color: '#ec4899' }}>
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
                      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
                    </svg>
                    Instagram DM Mesaj
                  </a>
                )}
              </div>
            </div>
          </div>,
          document.body
        );
      })()}

      {/* --- SIMPLE PARAMS VIEW (Genres, Categories, Emotions, Schools, Departments) --- */}
      {(subTab === 'songGenres' || subTab === 'songCategories' || subTab === 'songEmotions' || subTab === 'schools' || subTab === 'departments') && (() => {
        const isGenre  = subTab === 'songGenres';
        const isCat    = subTab === 'songCategories';
        const isEmo    = subTab === 'songEmotions';
        const isSchool = subTab === 'schools';
        const type     = isGenre ? 'genre' : isCat ? 'category' : isEmo ? 'emotion' : isSchool ? 'school' : 'department';
        const items    = isGenre ? songGenres : isCat ? songCategories : isEmo ? songEmotions : isSchool ? schools : departments;
        const nameField = isGenre ? 'GenreName' : isCat ? 'CategoryName' : isEmo ? 'EmotionName' : isSchool ? 'SchoolName' : 'DepartmentName';
        const idField   = isGenre ? 'GenreID'   : isCat ? 'CategoryID'   : isEmo ? 'EmotionID'   : isSchool ? 'SchoolID'   : 'DepartmentID';
        const label     = isGenre ? 'Şarkı Türü' : isCat ? 'Kategori' : isEmo ? 'Duygu' : isSchool ? 'Okul' : 'Bölüm';
        const emoji     = isGenre ? '🎵' : isCat ? '🗂️' : isEmo ? '💜' : isSchool ? '🏫' : '🎓';
        const desc      = isGenre
          ? 'Şarkılar için kullanılabilecek müzik türlerini yönetin.'
          : isCat
          ? 'Şarkılar için kullanılabilecek kategorileri yönetin.'
          : isEmo
          ? 'Şarkılar için kullanılabilecek duygu etiketlerini yönetin.'
          : isSchool
          ? 'Misafir kayıtlarında seçilebilecek okulları yönetin.'
          : 'Misafir kayıtlarında seçilebilecek bölümleri yönetin.';
        return (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <p style={{ margin: 0, fontSize: '0.92rem', color: 'var(--text-muted)' }}>
                {desc}
              </p>
              <button className="btn btn-primary btn-sm" onClick={() => openSimpleParam(type)}>
                + Yeni {label}
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.5rem' }}>
              {items.map(item => {
                let usageCount = 0;
                if (isGenre) usageCount = store.songs.filter(s => (s.GenreIDs || []).includes(item.GenreID)).length;
                else if (isCat) usageCount = store.songs.filter(s => (s.CategoryIDs || []).includes(item.CategoryID)).length;
                else if (isEmo) usageCount = store.songs.filter(s => (s.EmotionIDs || []).includes(item.EmotionID)).length;
                else if (isSchool) usageCount = store.guests.filter(g => Number(g.SchoolID) === Number(item.SchoolID)).length;
                else usageCount = store.guests.filter(g => Number(g.DepartmentID) === Number(item.DepartmentID)).length;
                return (
                <div key={item[idField]} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: '20px', padding: '0.35rem 0.75rem', fontSize: '0.9rem' }}>
                  <span>{emoji} {item[nameField]} <span style={{ color: 'var(--text-muted)', fontSize: '0.85em' }}>({usageCount})</span></span>
                  <button
                    type="button"
                    onClick={() => openSimpleParam(type, item)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--primary-color)', padding: '0 2px' }}
                    title="Düzenle"
                  >✏️</button>
                  <button
                    type="button"
                    onClick={() => handleSimpleParamDelete(type, item)}
                    style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: '0.85rem', color: 'var(--danger)', padding: '0 2px' }}
                    title="Sil"
                  >×</button>
                </div>
                );
              })}
              {items.length === 0 && <p style={{ color: 'var(--text-muted)', fontSize: '0.9rem' }}>Henüz kayıt yok.</p>}
            </div>
          </div>
        );
      })()}

      {/* Simple Param Modal (Genre/Category/Emotion/School/Department) */}
      {simpleParamModal && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2100, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={closeSimpleParam}>
          <div className="modal-content" style={{ maxWidth: '400px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
                {simpleParamModal.editing ? 'Düzenle' : 'Yeni'} {
                  simpleParamModal.type === 'genre' ? 'Şarkı Türü' :
                  simpleParamModal.type === 'category' ? 'Kategori' :
                  simpleParamModal.type === 'emotion' ? 'Duygu' :
                  simpleParamModal.type === 'school' ? 'Okul' : 'Bölüm'
                }
              </h2>
              <button className="close-btn" onClick={closeSimpleParam}>&times;</button>
            </div>
            <form onSubmit={handleSimpleParamSubmit}>
              <div style={{ padding: '1rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>Ad</label>
                <input
                  type="text"
                  value={simpleParamModal.value}
                  onChange={e => setSimpleParamModal(prev => ({ ...prev, value: e.target.value }))}
                  style={{ width: '100%', padding: '0.6rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', color: 'var(--text)' }}
                  autoFocus
                  placeholder="Adı girin..."
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={closeSimpleParam}>İptal</button>
                <button type="submit" className="btn btn-primary">{simpleParamModal.editing ? 'Güncelle' : 'Kaydet'}</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* --- PARAMETRIC LOCATIONS (CYPRUS & TURKEY CITIES / DISTRICTS) VIEW --- */}
      {subTab === 'locations' && (() => {
        const cyCount = locationCities.filter(c => c.Country === 'CY').length;
        const trCount = locationCities.filter(c => c.Country === 'TR').length;
        const countryCities = locationCities.filter(c => c.Country === locCountry);
        const cityQ = normalizeTrText(locCitySearch);
        const filteredLocCities = cityQ
          ? countryCities.filter(c => normalizeTrText(c.CityName).includes(cityQ))
          : countryCities;

        const activeCity = countryCities.find(c => Number(c.LocationCityID) === Number(selectedLocCityId)) || countryCities[0] || null;
        const activeCityId = activeCity ? Number(activeCity.LocationCityID) : null;
        const cityDistricts = activeCityId
          ? locationDistricts.filter(d => Number(d.LocationCityID) === activeCityId)
          : [];
        const distQ = normalizeTrText(locDistrictSearch);
        const filteredLocDistricts = distQ
          ? cityDistricts.filter(d => normalizeTrText(d.DistrictName).includes(distQ))
          : cityDistricts;

        return (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem', marginBottom: '1rem' }}>
              <div style={{ display: 'inline-flex', borderRadius: '10px', overflow: 'hidden', border: '1px solid var(--border-strong)' }}>
                <button
                  type="button"
                  onClick={() => { setLocCountry('CY'); setSelectedLocCityId(null); setLocCitySearch(''); setLocDistrictSearch(''); }}
                  style={{
                    padding: '0.5rem 1rem',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    background: locCountry === 'CY' ? 'var(--primary)' : 'var(--surface)',
                    color: locCountry === 'CY' ? '#fff' : 'var(--text-main)'
                  }}
                >
                  🇨🇾 Kıbrıs ({cyCount})
                </button>
                <button
                  type="button"
                  onClick={() => { setLocCountry('TR'); setSelectedLocCityId(null); setLocCitySearch(''); setLocDistrictSearch(''); }}
                  style={{
                    padding: '0.5rem 1rem',
                    border: 'none',
                    borderLeft: '1px solid var(--border-strong)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: '0.88rem',
                    background: locCountry === 'TR' ? 'var(--primary)' : 'var(--surface)',
                    color: locCountry === 'TR' ? '#fff' : 'var(--text-main)'
                  }}
                >
                  🇹🇷 Türkiye ({trCount})
                </button>
              </div>
              <p style={{ margin: 0, fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                Misafir kayıtlarındaki Kıbrıs / Türkiye şehir ve ilçe listelerini ekleyin, düzenleyin veya silin.
              </p>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1rem', alignItems: 'start' }}>
              {/* SOL: ŞEHİRLER */}
              <div style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: '12px', overflow: 'hidden' }}>
                <div style={{ padding: '0.75rem 0.9rem', background: 'var(--surface-muted)', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.92rem' }}>
                    {locCountry === 'CY' ? '🇨🇾 Kıbrıs Şehirleri' : '🇹🇷 Türkiye İlleri'} ({filteredLocCities.length})
                  </strong>
                  <button type="button" className="btn btn-primary btn-sm" onClick={() => openLocModal('city', null)}>
                    + Yeni Şehir
                  </button>
                </div>
                <div style={{ padding: '0.6rem 0.75rem', borderBottom: '1px solid var(--border)' }}>
                  <input
                    type="text"
                    placeholder="Şehir ara..."
                    value={locCitySearch}
                    onChange={(e) => setLocCitySearch(e.target.value)}
                    style={{ width: '100%', margin: 0, padding: '0.45rem 0.65rem', fontSize: '0.86rem' }}
                  />
                </div>
                <div style={{ maxHeight: '480px', overflowY: 'auto' }}>
                  {filteredLocCities.map(c => {
                    const isSelected = activeCityId === Number(c.LocationCityID);
                    const distCnt = locationDistricts.filter(d => Number(d.LocationCityID) === Number(c.LocationCityID)).length;
                    const guestCnt = store.guests.filter(g =>
                      locCountry === 'CY'
                        ? Number(g.CyprusCityID) === Number(c.LocationCityID)
                        : Number(g.TurkeyCityID) === Number(c.LocationCityID)
                    ).length;
                    return (
                      <div
                        key={c.LocationCityID}
                        onClick={() => { setSelectedLocCityId(Number(c.LocationCityID)); setLocDistrictSearch(''); }}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: '0.5rem',
                          padding: '0.55rem 0.85rem',
                          borderBottom: '1px solid var(--border-soft)',
                          cursor: 'pointer',
                          background: isSelected ? 'var(--primary-soft)' : 'transparent',
                          borderLeft: isSelected ? '3px solid var(--primary)' : '3px solid transparent'
                        }}
                      >
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: isSelected ? 800 : 600, fontSize: '0.9rem', color: isSelected ? 'var(--primary-strong)' : 'var(--text-main)' }}>
                            {c.CityName}
                          </div>
                          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                            {distCnt} ilçe/belde • {guestCnt} misafir
                          </div>
                        </div>
                        <div style={{ display: 'flex', gap: '0.3rem', flexShrink: 0 }} onClick={(e) => e.stopPropagation()}>
                          <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 7px', fontSize: '0.76rem' }} onClick={() => openLocModal('city', c)} title="Düzenle">
                            ✏️
                          </button>
                          <button type="button" className="btn btn-sm btn-danger" style={{ padding: '2px 7px', fontSize: '0.76rem' }} onClick={() => handleDeleteLocCity(c)} title="Sil">
                            🗑️
                          </button>
                        </div>
                      </div>
                    );
                  })}
                  {filteredLocCities.length === 0 && (
                    <div style={{ padding: '1.5rem', textAlign: 'center', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                      Şehir bulunamadı.
                    </div>
                  )}
                </div>
              </div>

              {/* SAĞ: SEÇİLİ ŞEHRİN İLÇELERİ / BELDELERİ */}
              <div style={{ background: 'var(--surface)', border: '1px solid var(--border-strong)', borderRadius: '12px', overflow: 'hidden' }}>
                <div style={{ padding: '0.75rem 0.9rem', background: 'var(--surface-muted)', borderBottom: '1px solid var(--border)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.5rem' }}>
                  <strong style={{ fontSize: '0.92rem' }}>
                    📍 {activeCity ? `${activeCity.CityName} — İlçeler / Beldeler (${filteredLocDistricts.length})` : 'İlçe / Beldeler'}
                  </strong>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={!activeCity}
                    onClick={() => {
                      if (activeCity) {
                        setSelectedLocCityId(Number(activeCity.LocationCityID));
                        setLocModal({ mode: 'district', editing: null, cityId: Number(activeCity.LocationCityID), value: '' });
                      }
                    }}
                  >
                    + Yeni İlçe
                  </button>
                </div>
                <div style={{ padding: '0.6rem 0.75rem', borderBottom: '1px solid var(--border)' }}>
                  <input
                    type="text"
                    placeholder="İlçe / belde ara..."
                    value={locDistrictSearch}
                    onChange={(e) => setLocDistrictSearch(e.target.value)}
                    disabled={!activeCity}
                    style={{ width: '100%', margin: 0, padding: '0.45rem 0.65rem', fontSize: '0.86rem' }}
                  />
                </div>
                <div style={{ maxHeight: '480px', overflowY: 'auto' }}>
                  {!activeCity ? (
                    <div style={{ padding: '1.5rem', textAlign: 'center', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                      İlçelerini görmek için soldan bir şehir seçin.
                    </div>
                  ) : filteredLocDistricts.length === 0 ? (
                    <div style={{ padding: '1.5rem', textAlign: 'center', fontSize: '0.86rem', color: 'var(--text-muted)' }}>
                      Bu şehir için kayıtlı ilçe / belde bulunamadı.
                    </div>
                  ) : (
                    filteredLocDistricts.map(d => {
                      const guestCnt = store.guests.filter(g =>
                        locCountry === 'CY'
                          ? Number(g.CyprusDistrictID) === Number(d.LocationDistrictID)
                          : Number(g.TurkeyDistrictID) === Number(d.LocationDistrictID)
                      ).length;
                      return (
                        <div
                          key={d.LocationDistrictID}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: '0.5rem',
                            padding: '0.5rem 0.85rem',
                            borderBottom: '1px solid var(--border-soft)'
                          }}
                        >
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <span style={{ fontWeight: 600, fontSize: '0.88rem' }}>{d.DistrictName}</span>
                            {guestCnt > 0 && (
                              <span style={{ marginLeft: '0.45rem', fontSize: '0.75rem', color: 'var(--text-muted)' }}>
                                ({guestCnt} misafir)
                              </span>
                            )}
                          </div>
                          <div style={{ display: 'flex', gap: '0.3rem', flexShrink: 0 }}>
                            <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 7px', fontSize: '0.76rem' }} onClick={() => openLocModal('district', d)} title="Düzenle">
                              ✏️
                            </button>
                            <button type="button" className="btn btn-sm btn-danger" style={{ padding: '2px 7px', fontSize: '0.76rem' }} onClick={() => handleDeleteLocDistrict(d)} title="Sil">
                              🗑️
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Parametric Location Add/Edit Modal */}
      {locModal && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2150, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setLocModal(null)}>
          <div className="modal-content" style={{ maxWidth: '410px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.08rem', margin: 0 }}>
                {locModal.mode === 'city'
                  ? (locModal.editing ? 'Şehri Düzenle' : `Yeni ${locModal.country === 'CY' ? 'Kıbrıs Şehri' : 'Türkiye İli'} Ekle`)
                  : (locModal.editing ? 'İlçe / Beldeyi Düzenle' : 'Yeni İlçe / Belde Ekle')}
              </h2>
              <button type="button" className="close-btn" onClick={() => setLocModal(null)}>&times;</button>
            </div>
            <form onSubmit={handleLocModalSubmit}>
              <div style={{ padding: '1rem' }}>
                <label style={{ display: 'block', marginBottom: '0.5rem', fontWeight: 600 }}>
                  {locModal.mode === 'city' ? 'Şehir / İl Adı' : 'İlçe / Belde Adı'}
                </label>
                <input
                  type="text"
                  value={locModal.value}
                  onChange={e => setLocModal(prev => ({ ...prev, value: e.target.value }))}
                  style={{ width: '100%', padding: '0.6rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', color: 'var(--text)' }}
                  autoFocus
                  placeholder={locModal.mode === 'city' ? 'Şehir adını girin...' : 'İlçe / belde adını girin...'}
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={() => setLocModal(null)}>İptal</button>
                <button type="submit" className="btn btn-primary">{locModal.editing ? 'Güncelle' : 'Kaydet'}</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* VENUE NOTE POPUP MODAL */}
      {noteModalVenue && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setNoteModalVenue(null)}>
          <div className="modal-content" style={{ maxWidth: '500px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>📝 {noteModalVenue.VenueName} - Notlar</h2>
              <button className="close-btn" onClick={() => setNoteModalVenue(null)}>&times;</button>
            </div>
            <div style={{ padding: '1rem', background: 'var(--canvas)', borderRadius: '8px', fontSize: '0.95rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--text-main)', lineHeight: '1.5', maxHeight: '60vh', overflowY: 'auto' }}>
              {noteModalVenue.Notes || 'Herhangi bir not bulunmamaktadır.'}
            </div>
            <div className="modal-actions" style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setNoteModalVenue(null)}>Kapat</button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
}
