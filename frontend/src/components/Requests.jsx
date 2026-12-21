import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api';
import store from '../store';
import { hasLyricsContent } from '../utils/chordUtils';


export default function Requests() {
  const [requests, setRequests] = useState([]);
  const [songs, setSongs] = useState([]);
  const [guests, setGuests] = useState([]);
  const [artists, setArtists] = useState([]);
  const [statuses, setStatuses] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingRequest, setEditingRequest] = useState(null);

  // Filter States
  const [filterGuest, setFilterGuest] = useState('');
  const [filterSong, setFilterSong] = useState('');
  const [filterArtist, setFilterArtist] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterSearch, setFilterSearch] = useState('');
  const [filterLanguage, setFilterLanguage] = useState('');
  const [languages, setLanguages] = useState([]);

  // Default sorting configuration: Sort by UpdatedAt Descending
  const [sortConfig, setSortConfig] = useState({ key: 'UpdatedAt', direction: 'desc' });

  const formatDate = (dateStr) => {
    if (!dateStr) return '-';
    try {
      const d = new Date(dateStr);
      if (isNaN(d.getTime())) return dateStr;
      return d.toLocaleString('tr-TR', {
        day: 'numeric',
        month: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch {
      return dateStr;
    }
  };

  const [formData, setFormData] = useState({
    SongID: '',
    GuestIDs: [],
    Status: 'Kayıtlı',
    Link: '',
    Vardi: false,
    Notes: '',
    StatusChangeDate: ''
  });

  const [isStatusDateModalOpen, setIsStatusDateModalOpen] = useState(false);
  const [tempStatusDate, setTempStatusDate] = useState('');

  const [guestSearch, setGuestSearch] = useState('');
  const [selectedGuestId, setSelectedGuestId] = useState('');
  const [songSearch, setSongSearch] = useState('');
  const initialFormSnapshotRef = useRef('');

  const serializeRequestFormData = (data) => JSON.stringify({
    SongID: String(data?.SongID ?? ''),
    GuestIDs: (data?.GuestIDs || []).map(String),
    Status: String(data?.Status ?? ''),
    Link: String(data?.Link ?? ''),
    Vardi: Boolean(data?.Vardi),
    Notes: String(data?.Notes ?? ''),
    StatusChangeDate: String(data?.StatusChangeDate ?? '')
  });



  useEffect(() => {
    const syncFromStore = () => {
      setRequests([...store.requests]);
      setSongs([...store.songs]);
      setGuests([...store.guests]);
      setArtists([...store.artists]);
      setStatuses([...store.statuses]);
      setLanguages([...store.languages]);
    };
    if (store.isLoaded) {
      syncFromStore();
    } else {
      store.load().then(syncFromStore);
    }
    window.addEventListener('store-updated', syncFromStore);
    return () => window.removeEventListener('store-updated', syncFromStore);
  }, []);

  const getStatusStyle = (statusName) => {
    const statusObj = statuses.find(s => s.StatusName === statusName);
    const color = statusObj ? statusObj.Color : '#64748b';
    const hex = color.replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16) || 100;
    const g = parseInt(hex.substring(2, 4), 16) || 116;
    const b = parseInt(hex.substring(4, 6), 16) || 139;
    return {
      backgroundColor: `rgba(${r}, ${g}, ${b}, 0.12)`,
      color: color,
      border: `1px solid rgba(${r}, ${g}, ${b}, 0.22)`,
      fontWeight: 'bold'
    };
  };

  const openModal = (req = null) => {
    let initialData;
    if (req) {
      setEditingRequest(req);
      initialData = {
        SongID: String(req.SongID),
        GuestIDs: (req.GuestIDs || []).map(String),
        Status: req.Status || (store.statuses[0] ? store.statuses[0].StatusName : 'Kayıtlı'),
        Link: req.Link || '',
        Vardi: req.Vardi ? true : false,
        Notes: req.Notes || '',
        StatusChangeDate: req.StatusChangeDate || ''
      };
      // Prepopulate search inputs so they are selected/visible
      const selectedSong = songs.find(s => s.SongID === req.SongID);
      if (selectedSong) {
        setSongSearch(selectedSong.SongTitle);
      }
      setGuestSearch('');
    } else {
      setEditingRequest(null);
      initialData = { SongID: '', GuestIDs: [], Status: store.statuses[0] ? store.statuses[0].StatusName : 'Kayıtlı', Link: '', Vardi: false, Notes: '', StatusChangeDate: '' };
      setGuestSearch('');
      setSongSearch('');
    }
    setFormData(initialData);
    initialFormSnapshotRef.current = serializeRequestFormData(initialData);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingRequest(null);
    setGuestSearch('');
    setSongSearch('');
    setSelectedGuestId('');
  };

  const handleRequestCloseModal = () => {
    if (serializeRequestFormData(formData) !== initialFormSnapshotRef.current) {
      if (!window.confirm('Kaydetmeden çıkmak ister misiniz?')) {
        return;
      }
    }
    closeModal();
  };



  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleOpenStatusDateModal = () => {
    if (formData.StatusChangeDate) {
      const d = new Date(formData.StatusChangeDate);
      const year = d.getFullYear();
      const month = String(d.getMonth() + 1).padStart(2, '0');
      const day = String(d.getDate()).padStart(2, '0');
      const hours = String(d.getHours()).padStart(2, '0');
      const minutes = String(d.getMinutes()).padStart(2, '0');
      setTempStatusDate(`${year}-${month}-${day}T${hours}:${minutes}`);
    } else {
      setTempStatusDate('');
    }
    setIsStatusDateModalOpen(true);
  };

  const handleSaveStatusDate = () => {
    if (tempStatusDate) {
      const d = new Date(tempStatusDate);
      setFormData(prev => ({ ...prev, StatusChangeDate: d.toISOString() }));
    } else {
      setFormData(prev => ({ ...prev, StatusChangeDate: '' }));
    }
    setIsStatusDateModalOpen(false);
  };

  const handleSetStatusDateToNow = () => {
    const now = new Date();
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    setTempStatusDate(`${year}-${month}-${day}T${hours}:${minutes}`);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (formData.GuestIDs.length === 0) {
      alert("Lütfen en az bir misafir seçin.");
      return;
    }
    if (!formData.SongID) {
      alert("Lütfen bir şarkı seçin.");
      return;
    }

    const songIdNum = Number(formData.SongID);

    // Duplicate check: check if SongID already exists in requests
    if (!editingRequest) {
      const existingReq = requests.find(r => r.SongID === songIdNum);
      if (existingReq) {
        alert("Bu istek zaten kayıtlı...");
        const goToExisting = window.confirm(
          "İlgili kayda gitmek ister misiniz?"
        );
        if (goToExisting) {
          openModal(existingReq);
        } else {
          closeModal();
        }
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const dataToSend = {
      SongID: songIdNum,
      GuestIDs: formData.GuestIDs.map(Number),
      Status: formData.Status,
      Link: formData.Link || '',
      Vardi: formData.Vardi ? 1 : 0,
      Notes: formData.Notes || '',
      StatusChangeDate: formData.StatusChangeDate || null,
      UpdatedAt: nowIso
    };
    try {
      if (editingRequest) {
        await api.updateRequest(editingRequest.RequestID, dataToSend);
        // Store'u güncelle — Firestore okuma YOK
        store.updateRequest(editingRequest.RequestID, {
          ...editingRequest,
          SongID: songIdNum,
          SongTitle: store.resolveSongDisplay(songIdNum),
          GuestIDs: dataToSend.GuestIDs,
          FullNames: store.resolveGuestNames(dataToSend.GuestIDs),
          Status: dataToSend.Status,
          Link: dataToSend.Link || '',
          Vardi: formData.Vardi,
          Notes: dataToSend.Notes,
          StatusChangeDate: dataToSend.StatusChangeDate,
          UpdatedAt: nowIso
        });
      } else {
        const result = await api.createRequest(dataToSend);
        store.addRequest({
          RequestID: result.RequestID,
          RequestDate: nowIso,
          UpdatedAt: nowIso,
          SongID: songIdNum,
          SongTitle: store.resolveSongDisplay(songIdNum),
          GuestIDs: dataToSend.GuestIDs,
          FullNames: store.resolveGuestNames(dataToSend.GuestIDs),
          Status: dataToSend.Status,
          Link: dataToSend.Link || '',
          Vardi: formData.Vardi,
          Notes: dataToSend.Notes,
          StatusChangeDate: dataToSend.StatusChangeDate
        });
      }
      closeModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDelete = async (id) => {
    if (window.confirm('Bu isteği silmek istediğinize emin misiniz?')) {
      await api.deleteRequest(id);
      store.removeRequest(id);
    }
  };

  // Handle header sorting
  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key) {
      direction = sortConfig.direction === 'asc' ? 'desc' : 'asc';
    } else {
      direction = (key === 'UpdatedAt' || key === 'RequestDate') ? 'desc' : 'asc';
    }
    setSortConfig({ key, direction });
  };

  // Sort Requests dynamically based on sortConfig
  const sortedRequests = [...requests].sort((a, b) => {
    let res = 0;
    if (sortConfig.key === 'UpdatedAt') {
      const timeA = new Date(a.UpdatedAt || a.RequestDate || 0).getTime();
      const timeB = new Date(b.UpdatedAt || b.RequestDate || 0).getTime();
      res = timeA - timeB;
    } else if (sortConfig.key === 'RequestDate') {
      const timeA = new Date(a.RequestDate || 0).getTime();
      const timeB = new Date(b.RequestDate || 0).getTime();
      res = timeA - timeB;
    } else if (sortConfig.key === 'FullNames') {
      const aVal = (a.FullNames || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.FullNames || '').toLocaleLowerCase('tr-TR');
      res = aVal.localeCompare(bVal, 'tr');
    } else if (sortConfig.key === 'SongTitle') {
      const aVal = (a.SongTitle || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.SongTitle || '').toLocaleLowerCase('tr-TR');
      res = aVal.localeCompare(bVal, 'tr');
    } else if (sortConfig.key === 'Status') {
      const aVal = (a.Status || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.Status || '').toLocaleLowerCase('tr-TR');
      res = aVal.localeCompare(bVal, 'tr');
    }
    return sortConfig.direction === 'asc' ? res : -res;
  });

  // Filter Requests dynamically based on filter states
  const filteredRequests = sortedRequests.filter(req => {
    // 1. Guest filter (Free text)
    if (filterGuest) {
      const searchGuest = filterGuest.toLocaleLowerCase('tr-TR').trim();
      const guestNames = (req.FullNames || '').toLocaleLowerCase('tr-TR');
      let guestMatch = guestNames.includes(searchGuest);
      if (!guestMatch && Array.isArray(req.GuestIDs) && req.GuestIDs.length > 0) {
        guestMatch = req.GuestIDs.some(gid => {
          const g = guests.find(guest => guest.GuestID === gid);
          return g && (g.FullName || `${g.FirstName || ''} ${g.LastName || ''}`).toLocaleLowerCase('tr-TR').includes(searchGuest);
        });
      }
      if (!guestMatch) {
        return false;
      }
    }

    // Get the song details for this request to match Song/Artist
    const song = songs.find(s => s.SongID === req.SongID);

    // 2. Song filter (Free text)
    if (filterSong) {
      const searchSong = filterSong.toLocaleLowerCase('tr-TR').trim();
      const songTitle = (song?.SongTitle || req.SongTitle || '').toLocaleLowerCase('tr-TR');
      if (!songTitle.includes(searchSong)) {
        return false;
      }
    }

    // 3. Artist filter (Free text)
    if (filterArtist) {
      const searchArtist = filterArtist.toLocaleLowerCase('tr-TR').trim();
      let artistMatch = false;
      if (song) {
        artistMatch = (song.ArtistNames || '').toLocaleLowerCase('tr-TR').includes(searchArtist);
        if (!artistMatch && Array.isArray(song.ArtistIDs) && song.ArtistIDs.length > 0) {
          artistMatch = song.ArtistIDs.some(aid => {
            const a = artists.find(artist => artist.ArtistID === aid);
            return a && (a.ArtistName || '').toLocaleLowerCase('tr-TR').includes(searchArtist);
          });
        }
      } else if (req.SongTitle) {
        artistMatch = req.SongTitle.toLocaleLowerCase('tr-TR').includes(searchArtist);
      }
      if (!artistMatch) {
        return false;
      }
    }

    // 4. Status filter
    const statusVal = req.Status || 'Kayıtlı';
    if (filterStatus && statusVal !== filterStatus) {
      return false;
    }

    // 5. Search query (Free text)
    if (filterSearch) {
      const searchLower = filterSearch.toLocaleLowerCase('tr-TR');
      const guestMatch = (req.FullNames || '').toLocaleLowerCase('tr-TR').includes(searchLower);
      const songTitleMatch = song ? song.SongTitle.toLocaleLowerCase('tr-TR').includes(searchLower) : false;
      const artistMatch = song ? song.ArtistNames.toLocaleLowerCase('tr-TR').includes(searchLower) : false;
      const notesMatch = (req.Notes || '').toLocaleLowerCase('tr-TR').includes(searchLower);

      if (!guestMatch && !songTitleMatch && !artistMatch && !notesMatch) {
        return false;
      }
    }

    // 6. Language filter
    if (filterLanguage) {
      if (!song || String(song.LanguageID) !== filterLanguage) {
        return false;
      }
    }

    return true;
  });

  const clearAllFilters = () => {
    setFilterSearch('');
    setFilterGuest('');
    setFilterSong('');
    setFilterArtist('');
    setFilterStatus('');
    setFilterLanguage('');
  };

  // Render sorting arrows next to headers
  const renderSortArrow = (key) => {
    if (sortConfig.key === key) {
      return sortConfig.direction === 'asc' ? ' ▲' : ' ▼';
    }
    return ' ⇅';
  };

  // Sort songs list ascending by title for the modal dropdown
  const sortedSongs = [...songs].sort((a, b) => {
    const aTitle = (a.SongTitle || '').toLocaleLowerCase('tr-TR');
    const bTitle = (b.SongTitle || '').toLocaleLowerCase('tr-TR');
    return aTitle.localeCompare(bTitle, 'tr');
  });

  return (
    <div>
      <div className="section-header">
        <h2>Şarkı İstekleri ({filteredRequests.length})</h2>
        <button className="btn btn-primary" onClick={() => openModal()}>
          + Yeni İstek Ekle
        </button>
      </div>

      <div className="filters-panel">
        <div className="filter-group-row">
          <div className="filter-item search-box">
            <label htmlFor="filterSearchReact">Serbest Arama</label>
            <input
              type="text"
              id="filterSearchReact"
              placeholder="Misafir, şarkı veya sanatçı..."
              value={filterSearch}
              onChange={(e) => setFilterSearch(e.target.value)}
            />
          </div>
          <div className="filter-item">
            <label htmlFor="filterGuestReact">Misafir</label>
            <input
              type="text"
              id="filterGuestReact"
              placeholder="Misafir ara..."
              value={filterGuest}
              onChange={(e) => setFilterGuest(e.target.value)}
            />
          </div>
          <div className="filter-item">
            <label htmlFor="filterSongReact">Şarkı</label>
            <input
              type="text"
              id="filterSongReact"
              placeholder="Şarkı ara..."
              value={filterSong}
              onChange={(e) => setFilterSong(e.target.value)}
            />
          </div>
          <div className="filter-item">
            <label htmlFor="filterArtistReact">Sanatçı</label>
            <input
              type="text"
              id="filterArtistReact"
              placeholder="Sanatçı ara..."
              value={filterArtist}
              onChange={(e) => setFilterArtist(e.target.value)}
            />
          </div>
          <div className="filter-item">
            <label htmlFor="filterStatusReact">Durum</label>
            <select
              id="filterStatusReact"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
            >
              <option value="">Tüm Durumlar</option>
              {statuses.map(s => (
                <option key={s.StatusID} value={s.StatusName}>{s.StatusName}</option>
              ))}
            </select>
          </div>
          <div className="filter-item">
            <label htmlFor="filterRequestLanguageReact">Dil</label>
            <select
              id="filterRequestLanguageReact"
              value={filterLanguage}
              onChange={(e) => setFilterLanguage(e.target.value)}
            >
              <option value="">Tüm Diller</option>
              {languages.map(l => (
                <option key={l.LanguageID} value={String(l.LanguageID)}>{l.LanguageName}</option>
              ))}
            </select>
          </div>
          <div className="filter-item filter-actions">
            <button className="btn btn-outline btn-sm" onClick={clearAllFilters}>Temizle</button>
          </div>
        </div>
      </div>

      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th onClick={() => handleSort('FullNames')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                Misafir
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'FullNames' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('FullNames')}
                </span>
              </th>
              <th onClick={() => handleSort('SongTitle')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                İstenen Şarkı
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'SongTitle' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('SongTitle')}
                </span>
              </th>
              <th onClick={() => handleSort('Status')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                Durum
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'Status' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('Status')}
                </span>
              </th>
              <th style={{ textAlign: 'right', userSelect: 'none', whiteSpace: 'nowrap' }}>
                <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'flex-end', gap: '1.25rem' }}>
                  <span
                    onClick={() => handleSort('RequestDate')}
                    style={{
                      cursor: 'pointer',
                      color: sortConfig.key === 'RequestDate' ? 'var(--primary-color, inherit)' : 'var(--text-muted)',
                      fontWeight: sortConfig.key === 'RequestDate' ? 'bold' : '600'
                    }}
                    title="Kayıt Tarihine Göre Sırala"
                  >
                    KAYIT TAR.
                    <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'RequestDate' ? 'inherit' : 'var(--text-muted)' }}>
                      {renderSortArrow('RequestDate')}
                    </span>
                  </span>
                  <span
                    onClick={() => handleSort('UpdatedAt')}
                    style={{
                      cursor: 'pointer',
                      color: sortConfig.key === 'UpdatedAt' ? 'var(--primary-color, inherit)' : 'var(--text-muted)',
                      fontWeight: sortConfig.key === 'UpdatedAt' ? 'bold' : '600'
                    }}
                    title="Düzenleme Tarihine Göre Sırala"
                  >
                    DÜZENLEME TAR.
                    <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'UpdatedAt' ? 'inherit' : 'var(--text-muted)' }}>
                      {renderSortArrow('UpdatedAt')}
                    </span>
                  </span>
                </div>
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredRequests.map(req => {
              const song = songs.find(s => s.SongID === req.SongID);

              return (
                <tr key={req.RequestID}>
                  <td data-label="Misafir">{req.FullNames || '-'}</td>
                  <td data-label="İstenen Şarkı">
                    <span className="song-title-wrapper">
                      <span>{req.SongTitle}</span>
                      {req.Link && (
                        <a
                          href={req.Link}
                          target="_blank"
                          rel="noreferrer"
                          className="song-link-icon"
                          title="Şarkı Bağlantısı"
                        >
                          🔗
                        </a>
                      )}
                    </span>
                  </td>
                  <td data-label="Durum">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                      <span className="status-badge" style={getStatusStyle(req.Status)}>{req.Status}</span>
                      {req.Vardi && <span style={{ color: '#059669', fontWeight: 'bold', fontSize: '1.2rem', lineHeight: 1 }} title="Vardı">✓</span>}
                    </div>
                  </td>
                  <td data-label="İşlemler">
                    <div className="action-btns">
                      <div style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: '20px', flexShrink: 0 }}>
                        {req.Notes && req.Notes.trim() ? (
                          <span
                            style={{ cursor: 'help', fontSize: '1.1rem', lineHeight: 1 }}
                            title={req.Notes}
                          >
                            📄
                          </span>
                        ) : null}
                      </div>
                      {(() => {
                        const song = songs.find(s => s.SongID === req.SongID);
                        if (!song) return null;
                        const hasChord = !!song.ChordImagePath;
                        const hasTranspose = hasLyricsContent(song.Lyrics);
                        if (hasChord && hasTranspose) {
                          return (
                            <button
                              className="btn btn-sm btn-outline btn-added-style"
                              onClick={() => {
                                window.dispatchEvent(new CustomEvent('open-global-chord-viewer', {
                                  detail: { song, mode: 'chord' }
                                }));
                              }}
                            >
                              A/T
                            </button>
                          );
                        } else if (hasChord) {
                          return (
                            <button
                              className="btn btn-sm btn-outline btn-added-style"
                              onClick={() => {
                                window.dispatchEvent(new CustomEvent('open-global-chord-viewer', {
                                  detail: { song, mode: 'chord' }
                                }));
                              }}
                            >
                              Akor
                            </button>
                          );
                        } else if (hasTranspose) {
                          return (
                            <button
                              className="btn btn-sm btn-outline"
                              onClick={() => {
                                window.dispatchEvent(new CustomEvent('open-global-chord-viewer', {
                                  detail: { song, mode: 'transpose' }
                                }));
                              }}
                            >
                              Trans.
                            </button>
                          );
                        } else {
                          return (
                            <span style={{ color: '#991b1b', fontWeight: '600', fontSize: '0.82rem', padding: '3px 6px', background: 'rgba(153, 27, 27, 0.1)', borderRadius: '4px', border: '1px solid rgba(153, 27, 27, 0.2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: '28px', boxSizing: 'border-box', whiteSpace: 'nowrap' }}>
                              Akor Yok
                            </span>
                          );
                        }
                      })()}
                      {(() => {
                        const song = songs.find(s => s.SongID === req.SongID);
                        if (!song) return null;
                        return (
                          <button
                            className="btn btn-sm btn-outline"
                            onClick={() => {
                              window.dispatchEvent(new CustomEvent('open-song-modal-from-external', { detail: { song } }));
                            }}
                          >
                            Şarkı
                          </button>
                        );
                      })()}
                      <button className="btn btn-sm btn-outline" onClick={() => openModal(req)}>Düzenle</button>
                      <button className="btn btn-sm btn-danger" onClick={() => handleDelete(req.RequestID)}>Sil</button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredRequests.length === 0 && (
              <tr><td colSpan="4" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && (
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h2>{editingRequest ? 'İstek Düzenle' : 'Yeni İstek'}</h2>
              <button type="button" className="close-btn" onClick={handleRequestCloseModal}>&times;</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Misafirler</label>
                <div className="listbox-container" style={{ minHeight: '60px', maxHeight: '120px', overflowY: 'auto', marginBottom: '0.5rem' }}>
                  {formData.GuestIDs && formData.GuestIDs.length > 0 ? (
                    formData.GuestIDs.map(id => {
                      const g = guests.find(guestItem => guestItem.GuestID === Number(id));
                      if (!g) return null;
                      return (
                        <div key={id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0.6rem', borderBottom: '1px solid var(--border)', fontSize: '0.95rem' }}>
                          <span>{g.FullName}</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem', minHeight: 'auto', borderRadius: '4px' }}
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                GuestIDs: prev.GuestIDs.filter(gId => String(gId) !== String(id))
                              }));
                            }}
                          >
                            Sil
                          </button>
                        </div>
                      );
                    })
                  ) : (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '0.5rem', textAlign: 'center' }}>
                      Henüz misafir eklenmemiş.
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', width: '100%' }}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <input
                        type="text"
                        placeholder="🔍 Misafir ara ve seçerek doğrudan ekle..."
                        value={guestSearch}
                        onChange={(e) => setGuestSearch(e.target.value)}
                        style={{
                          width: '100%',
                          margin: 0,
                          padding: '0.55rem 0.85rem',
                          paddingRight: guestSearch.trim() ? '2.2rem' : '0.85rem',
                          fontSize: '0.9rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border)',
                          background: 'var(--surface-muted, #f8fafc)'
                        }}
                      />
                      {guestSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => setGuestSearch('')}
                          style={{
                            position: 'absolute',
                            right: '8px',
                            background: 'none',
                            border: 'none',
                            color: 'var(--text-muted)',
                            cursor: 'pointer',
                            fontSize: '1rem',
                            padding: '2px 6px',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center'
                          }}
                          title="Aramayı Temizle"
                        >
                          ✕
                        </button>
                      )}
                    </div>

                    {guestSearch.trim() && (
                      <div
                        style={{
                          position: 'absolute',
                          top: 'calc(100% + 4px)',
                          left: 0,
                          right: 0,
                          zIndex: 50,
                          background: 'var(--surface, #ffffff)',
                          border: '1px solid var(--border)',
                          borderRadius: '8px',
                          maxHeight: '220px',
                          overflowY: 'auto',
                          boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.18), 0 0 0 1px rgba(0,0,0,0.05)'
                        }}
                      >
                        {(() => {
                          const query = guestSearch.toLocaleLowerCase('tr-TR');
                          const filtered = guests.filter(g => {
                            if (formData.GuestIDs && formData.GuestIDs.map(String).includes(String(g.GuestID))) return false;
                            const fullName = (g.FullName || `${g.FirstName || ''} ${g.LastName || ''}`).toLocaleLowerCase('tr-TR');
                            const city = (g.City || g.CityTR || '').toLocaleLowerCase('tr-TR');
                            const phone = (g.PhoneNumber || '');
                            const insta = (g.InstagramLink || '').toLocaleLowerCase('tr-TR');
                            return fullName.includes(query) || city.includes(query) || phone.includes(query) || insta.includes(query);
                          });

                          if (filtered.length === 0) {
                            return (
                              <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                "{guestSearch}" ile eşleşen misafir bulunamadı.
                              </div>
                            );
                          }

                          return filtered.slice(0, 20).map(g => {
                            const name = g.FullName || `${g.FirstName} ${g.LastName}`;
                            const city = g.City || g.CityTR || '';
                            return (
                              <div
                                key={g.GuestID}
                                onClick={() => {
                                  setFormData(prev => ({
                                    ...prev,
                                    GuestIDs: [...(prev.GuestIDs || []), String(g.GuestID)]
                                  }));
                                  setGuestSearch('');
                                }}
                                style={{
                                  padding: '0.55rem 0.85rem',
                                  cursor: 'pointer',
                                  borderBottom: '1px solid var(--border-soft, #f1f5f9)',
                                  fontSize: '0.9rem',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'space-between',
                                  gap: '0.5rem',
                                  transition: 'background 0.15s ease'
                                }}
                                onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--primary-soft, #e0f2fe)'; }}
                                onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}
                              >
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0 }}>
                                  {g.ProfilePicture ? (
                                    <img
                                      src={g.ProfilePicture}
                                      alt=""
                                      style={{ width: '26px', height: '26px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }}
                                    />
                                  ) : (
                                    <div
                                      style={{
                                        width: '26px',
                                        height: '26px',
                                        borderRadius: '50%',
                                        background: 'var(--primary, #0ea5e9)',
                                        color: '#fff',
                                        display: 'flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '0.72rem',
                                        fontWeight: 700,
                                        flexShrink: 0
                                      }}
                                    >
                                      {(g.FirstName || 'M').charAt(0).toUpperCase()}
                                    </div>
                                  )}
                                  <span style={{ fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                    {name}
                                  </span>
                                  {city && (
                                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                                      ({city})
                                    </span>
                                  )}
                                  {g.IsMusician ? (
                                    <span style={{ fontSize: '0.75rem', flexShrink: 0 }} title="Müzisyen">
                                      🎸
                                    </span>
                                  ) : null}
                                </div>
                                <span
                                  style={{
                                    fontSize: '0.75rem',
                                    color: 'var(--primary-strong, #0369a1)',
                                    fontWeight: 700,
                                    background: 'var(--primary-soft, #e0f2fe)',
                                    border: '1px solid var(--primary-soft-2, #bae6fd)',
                                    padding: '3px 8px',
                                    borderRadius: '6px',
                                    flexShrink: 0
                                  }}
                                >
                                  + Ekle
                                </span>
                              </div>
                            );
                          });
                        })()}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      window.onGuestCreated = (guestId) => {
                        setFormData(prev => ({
                          ...prev,
                          GuestIDs: [...(prev.GuestIDs || []), String(guestId)]
                        }));
                      };
                      window.dispatchEvent(new CustomEvent('open-guest-modal-from-external'));
                    }}
                    style={{
                      flex: '0 0 auto',
                      padding: '0.55rem 1rem',
                      fontWeight: 'bold',
                      height: '38px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    title="Yeni Misafir Ekle"
                  >
                    Yeni
                  </button>
                </div>
              </div>
              <div className="form-group">
                <label>Şarkı Seçin</label>
                <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem', width: '100%', alignItems: 'center' }}>
                  <input
                    type="text"
                    placeholder="Şarkı ara..."
                    value={songSearch}
                    onChange={(e) => setSongSearch(e.target.value)}
                    style={{ flex: 1, minWidth: '0', margin: 0, padding: '0.5rem 0.75rem', fontSize: '0.9rem' }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => {
                      window.onSongCreated = (songId) => {
                        setFormData(prev => ({
                          ...prev,
                          SongID: String(songId)
                        }));
                        const newSong = store.songs.find(s => s.SongID === Number(songId));
                        if (newSong) {
                          setSongSearch(newSong.SongTitle);
                        }
                      };
                      window.dispatchEvent(new CustomEvent('open-song-modal-from-external'));
                    }}
                    style={{ flex: '0 0 auto', padding: '0.5rem 1rem', fontWeight: 'bold', height: '38px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
                    title="Yeni Şarkı Ekle"
                  >
                    Yeni
                  </button>
                </div>
                <div className="listbox-container" style={{ height: '115px', maxHeight: '115px', overflowY: 'auto' }}>
                  {sortedSongs
                    .filter(s => {
                      const searchLower = (songSearch || '').toLocaleLowerCase('tr-TR');
                      return (s.SongTitle || '').toLocaleLowerCase('tr-TR').includes(searchLower) ||
                        (s.ArtistNames || '').toLocaleLowerCase('tr-TR').includes(searchLower);
                    })
                    .map(s => {
                      const isSelected = formData.SongID === String(s.SongID);
                      return (
                        <div
                          key={s.SongID}
                          className={`listbox-item ${isSelected ? 'selected' : ''}`}
                          onClick={() => {
                            setFormData(prev => ({ ...prev, SongID: String(s.SongID) }));
                          }}
                        >
                          <span>{s.SongTitle}</span>
                          <span style={{ fontSize: '0.8rem', opacity: isSelected ? 1 : 0.7 }}>{s.ArtistNames && s.ArtistNames !== '-' ? `(${s.ArtistNames})` : ''}</span>
                        </div>
                      );
                    })
                  }
                  {sortedSongs.filter(s => {
                    const searchLower = (songSearch || '').toLocaleLowerCase('tr-TR');
                    return (s.SongTitle || '').toLocaleLowerCase('tr-TR').includes(searchLower) ||
                      (s.ArtistNames || '').toLocaleLowerCase('tr-TR').includes(searchLower);
                  }).length === 0 && (
                      <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '0.5rem' }}>Şarkı bulunamadı.</div>
                    )}
                </div>
              </div>
              <div className="form-group">
                <label>İstek Durumu</label>
                <select name="Status" value={formData.Status} onChange={handleChange} required>
                  {statuses.map(s => (
                    <option key={s.StatusID} value={s.StatusName}>{s.StatusName}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: 'flex', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: '-0.25rem', marginBottom: '1rem', width: '100%' }}>
                <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.5rem' }}>
                  <input
                    type="checkbox"
                    id="reqVardi"
                    name="Vardi"
                    checked={formData.Vardi}
                    onChange={(e) => setFormData(prev => ({ ...prev, Vardi: e.target.checked }))}
                    style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                  />
                  <label htmlFor="reqVardi" style={{ margin: 0, cursor: 'pointer', fontWeight: 600 }}>Vardı</label>
                </div>
                <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.35rem' }}>
                  <span style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                    {formData.StatusChangeDate ? new Date(formData.StatusChangeDate).toLocaleString('tr-TR', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''}
                  </span>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleOpenStatusDateModal}
                    style={{ padding: '0.35rem 0.5rem', fontSize: '1rem', lineHeight: 1, borderRadius: '6px', minHeight: 'auto' }}
                    title="Durum Değişiklik Tarihini Güncelle"
                  >
                    📅
                  </button>
                </div>
              </div>
              <div className="form-group">
                <label>Link (YouTube, Spotify vb. - Opsiyonel)</label>
                <input
                  type="url"
                  name="Link"
                  value={formData.Link}
                  onChange={handleChange}
                  placeholder="https://..."
                />
              </div>
              <div className="form-group">
                <label style={{ fontSize: '0.9rem' }}>Notlar</label>
                <textarea
                  name="Notes"
                  value={formData.Notes || ''}
                  onChange={handleChange}
                  placeholder="İstekle ilgili notlar girin..."
                  style={{ fontSize: '0.85rem', resize: 'vertical', minHeight: '60px', padding: '0.5rem 0.75rem' }}
                />
              </div>
              <div className="modal-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%', marginTop: '1.5rem' }}>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'flex', flexDirection: 'column', gap: '0.25rem', textAlign: 'left' }}>
                  {editingRequest && editingRequest.RequestDate && (
                    <div>Kayıt: {formatDate(editingRequest.RequestDate)}</div>
                  )}
                  {editingRequest && editingRequest.UpdatedAt && formatDate(editingRequest.UpdatedAt) !== formatDate(editingRequest.RequestDate) && (
                    <div>Düzenleme: {formatDate(editingRequest.UpdatedAt)}</div>
                  )}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-outline" onClick={handleRequestCloseModal}>İptal</button>
                  <button type="submit" className="btn btn-primary">Kaydet</button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}


      {isStatusDateModalOpen && (
        <div className="modal-overlay" style={{ zIndex: 1200 }}>
          <div className="modal-content" style={{ maxWidth: '380px', padding: '1.5rem' }}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.25rem' }}>Durum Değişiklik Tarihi</h2>
              <button className="close-btn" onClick={() => setIsStatusDateModalOpen(false)}>&times;</button>
            </div>
            <div className="form-group" style={{ marginBottom: '1.25rem' }}>
              <label htmlFor="reactStatusChangeDateInput">Tarih ve Saat</label>
              <input
                type="datetime-local"
                id="reactStatusChangeDateInput"
                value={tempStatusDate}
                onChange={(e) => setTempStatusDate(e.target.value)}
                style={{ width: '100%' }}
              />
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleSetStatusDateToNow}
              style={{ width: '100%', marginBottom: '1rem', padding: '0.6rem' }}
            >
              Tarihi ŞİMDİ ile güncelle
            </button>
            <div className="modal-actions" style={{ marginTop: '1rem', gap: '0.5rem' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setIsStatusDateModalOpen(false)}
                style={{ flex: 1 }}
              >
                İptal
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={handleSaveStatusDate}
                style={{ flex: 1 }}
              >
                Kaydet
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
