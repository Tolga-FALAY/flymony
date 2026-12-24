import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';
import {
  noteToSemitone,
  sharpScale,
  flatScale,
  getScaleForTargetKey,
  renderTransposedTextAsHTML,
  hasLyricsContent,
  getUploadsUrl,
  copyImageToClipboard
} from '../utils/chordUtils';
import {
  getLoyaltyMeta,
  isPromiseActive,
  computeGuestAttendanceStats,
  normalizeTrText,
  formatTrDate,
  formatDaysSinceLastGig,
  cleanPhoneForWhatsapp,
  extractInstagramUsername,
  formatGuestLocationDisplay
} from '../utils/guestMeta';

export default function Gigs() {
  const [gigs, setGigs] = useState([]);
  const [songs, setSongs] = useState([]);
  const [guests, setGuests] = useState([]);
  const [requests, setRequests] = useState([]);
  const [guestPromises, setGuestPromises] = useState([]);
  const [isInviteCandidatesOpen, setIsInviteCandidatesOpen] = useState(false);
  const [inviteCandidatesShowCityFans, setInviteCandidatesShowCityFans] = useState(true);
  const [inviteCandidateContact, setInviteCandidateContact] = useState(null);
  const [liveRequestersModal, setLiveRequestersModal] = useState(null);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingGig, setEditingGig] = useState(null);
  const [noteModalGig, setNoteModalGig] = useState(null);
  const [linksModalGig, setLinksModalGig] = useState(null);
  const [photosModalGig, setPhotosModalGig] = useState(null);
  const [previewPhotoIndex, setPreviewPhotoIndex] = useState(null);
  const [fullscreenImage, setFullscreenImage] = useState(null);
  const [fullscreenGuestProfilePic, setFullscreenGuestProfilePic] = useState(null);
  const [copiedPhotoKey, setCopiedPhotoKey] = useState(null);
  const [gigRelatedMenu, setGigRelatedMenu] = useState(null); // { guestId, tableName, x, y }

  const handleCopyPhoto = async (photoSrc, key = 'photo') => {
    const ok = await copyImageToClipboard(photoSrc);
    if (ok) {
      setCopiedPhotoKey(key);
      setTimeout(() => setCopiedPhotoKey(prev => (prev === key ? null : prev)), 2000);
    }
  };

  const gigCameraInputRef = useRef(null);
  const gigBrowseInputRef = useRef(null);
  const gigDateInputRef = useRef(null);
  const initialFormSnapshotRef = useRef('');
  const pausedForGuestReturnRef = useRef(false);
  const gigGuestLongPressTimerRef = useRef(null);
  const gigGuestLongPressPosRef = useRef(null);
  const gigGuestLongPressTriggeredRef = useRef(false);

  useEffect(() => {
    return () => {
      if (gigGuestLongPressTimerRef.current) clearTimeout(gigGuestLongPressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!gigRelatedMenu && !fullscreenGuestProfilePic) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        if (fullscreenGuestProfilePic) {
          e.preventDefault();
          setFullscreenGuestProfilePic(null);
        } else if (gigRelatedMenu) {
          e.preventDefault();
          setGigRelatedMenu(null);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gigRelatedMenu, fullscreenGuestProfilePic]);

  const openGigRelatedMenuAt = (guestId, tableName, clientX, clientY) => {
    const sourceGuest = guests.find(g => Number(g.GuestID) === Number(guestId));
    if (!sourceGuest) return;
    const menuWidth = 300;
    const directIds = (sourceGuest.RelatedGuestIDs || []).map(Number);
    const directSet = new Set(directIds);
    const indirectSet = new Set();
    directIds.forEach(dId => {
      const dg = guests.find(item => Number(item.GuestID) === dId);
      if (dg && dg.RelatedGuestIDs) {
        dg.RelatedGuestIDs.forEach(indId => {
          const n = Number(indId);
          if (n !== Number(sourceGuest.GuestID) && !directSet.has(n)) {
            indirectSet.add(n);
          }
        });
      }
    });
    const totalCount = directIds.length + indirectSet.size;
    const estimatedHeight = Math.min(window.innerHeight - 24, 130 + totalCount * 36);
    const x = Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - menuWidth - 12));
    const y = Math.min(Math.max(12, clientY), Math.max(12, window.innerHeight - estimatedHeight - 12));
    setGigRelatedMenu({ guestId: Number(guestId), tableName: tableName || 'Masa 1', x, y });
  };

  const handleGigGuestContextMenu = (e, guestId, tableName) => {
    if (!guestId) return;
    e.preventDefault();
    e.stopPropagation();
    openGigRelatedMenuAt(guestId, tableName, e.clientX, e.clientY);
  };

  const handleGigGuestTouchStart = (e, guestId, tableName) => {
    if (!guestId || !e.touches || e.touches.length !== 1) return;
    const touch = e.touches[0];
    gigGuestLongPressPosRef.current = { x: touch.clientX, y: touch.clientY };
    gigGuestLongPressTriggeredRef.current = false;
    if (gigGuestLongPressTimerRef.current) clearTimeout(gigGuestLongPressTimerRef.current);
    gigGuestLongPressTimerRef.current = setTimeout(() => {
      gigGuestLongPressTriggeredRef.current = true;
      openGigRelatedMenuAt(guestId, tableName, touch.clientX, touch.clientY);
    }, 450);
  };

  const handleGigGuestTouchMove = (e) => {
    if (!gigGuestLongPressTimerRef.current || !gigGuestLongPressPosRef.current || !e.touches || !e.touches[0]) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - gigGuestLongPressPosRef.current.x);
    const dy = Math.abs(touch.clientY - gigGuestLongPressPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearTimeout(gigGuestLongPressTimerRef.current);
      gigGuestLongPressTimerRef.current = null;
    }
  };

  const handleGigGuestTouchEnd = () => {
    if (gigGuestLongPressTimerRef.current) {
      clearTimeout(gigGuestLongPressTimerRef.current);
      gigGuestLongPressTimerRef.current = null;
    }
  };

  const serializeGigFormData = (data) => JSON.stringify({
    VenueID: String(data?.VenueID ?? ''),
    GigDate: String(data?.GigDate ?? ''),
    Notes: String(data?.Notes ?? ''),
    Photos: data?.Photos || [],
    Videos: data?.Videos || [],
    ExcludeSongsFromAvg: Boolean(data?.ExcludeSongsFromAvg),
    ExcludeGuestsFromAvg: Boolean(data?.ExcludeGuestsFromAvg),
    Songs: (data?.Songs || []).map(s => ({
      SongID: Number(s.SongID),
      SortOrder: Number(s.SortOrder),
      IsPlayed: Number(s.IsPlayed ? 1 : 0),
      IsRequest: Number(s.IsRequest ? 1 : 0)
    })),
    Guests: (data?.Guests || []).map(g => ({
      GuestID: g.GuestID ? Number(g.GuestID) : null,
      IsAnonymous: g.IsAnonymous ? 1 : 0,
      TableName: String(g.TableName || ''),
      Description: String(g.Description || ''),
      GuestCount: Number(g.GuestCount || 1),
      FullName: String(g.FullName || '')
    }))
  });

  const handleCloseGigModal = () => {
    const hasUnsavedChanges =
      serializeGigFormData(formData) !== initialFormSnapshotRef.current ||
      Boolean(newVideoUrl.trim());
    if (hasUnsavedChanges) {
      if (!window.confirm('Kaydetmeden çıkmak ister misiniz?')) {
        return;
      }
    }
    setIsModalOpen(false);
  };

  // Filter States
  const [filterSearch, setFilterSearch] = useState('');
  const [filterVenue, setFilterVenue] = useState('');
  const [filterStartDate, setFilterStartDate] = useState('');
  const [filterEndDate, setFilterEndDate] = useState('');

  // Table Sort State
  const [sortConfig, setSortConfig] = useState({ key: 'GigDate', direction: 'desc' });

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  // Gig Editor Form State
  const [formData, setFormData] = useState({
    VenueID: '',
    GigDate: '',
    Notes: '',
    Photos: [],
    Videos: [],
    ExcludeSongsFromAvg: false,
    ExcludeGuestsFromAvg: false,
    Songs: [], // { SongID, SortOrder, IsPlayed, IsRequest }
    Guests: [] // { GuestID, TableName }
  });

  // Editor Autocomplete & Add lists search
  const [songSearchText, setSongSearchText] = useState('');
  const [songInsertOrder, setSongInsertOrder] = useState('');
  const [guestSearchText, setGuestSearchText] = useState('');
  const [newVideoUrl, setNewVideoUrl] = useState('');

  // Selection states for Grouping / Relationship inside tables
  const [selectedGroupGuests, setSelectedGroupGuests] = useState({}); // { table_name: Set(GuestIDs) }
  const [selectedTargetTable, setSelectedTargetTable] = useState('Masa 1');

  // Active Performance ("Sahnem") State
  const [isLiveMode, setIsLiveMode] = useState(false);
  const [liveGig, setLiveGig] = useState(null);
  const [liveSongIndex, setLiveSongIndex] = useState(-1);
  const [isLiveDrawerOpen, setIsLiveDrawerOpen] = useState(false);
  const [liveFontSize, setLiveFontSize] = useState(16);
  const [liveTheme, setLiveTheme] = useState('dark');
  const [liveViewMode, setLiveViewMode] = useState('chords'); // 'chords' vs 'image'
  const [liveTransposeShift, setLiveTransposeShift] = useState(0);
  const [liveIsSingleScreen, setLiveIsSingleScreen] = useState(false);
  const [liveSearchQuery, setLiveSearchQuery] = useState('');
  const [liveSearchResults, setLiveSearchResults] = useState([]);
  const [liveGuestSearchQuery, setLiveGuestSearchQuery] = useState('');
  const [liveGuestSearchResults, setLiveGuestSearchResults] = useState([]);
  const [liveGuestRequestsModal, setLiveGuestRequestsModal] = useState(null);
  const [livePreviewChordSong, setLivePreviewChordSong] = useState(null);
  const [livePreviewChordPageIndex, setLivePreviewChordPageIndex] = useState(0);
  const [liveSortField, setLiveSortField] = useState('no'); // 'no', 'sarki', 'sanatci'
  const [liveSortOrder, setLiveSortOrder] = useState('asc'); // 'asc', 'desc'
  const [liveShowUnplayedOnly, setLiveShowUnplayedOnly] = useState(false);

  const [liveChordPageIndex, setLiveChordPageIndex] = useState(0);
  const [isExportingChords, setIsExportingChords] = useState(false);
  const [isLiveAudioPlaying, setIsLiveAudioPlaying] = useState(false);

  const liveChordContentRef = useRef(null);
  const liveAudioRef = useRef(null);

  const toggleLiveAudio = (audioPath) => {
    if (!audioPath) return;
    const audio = liveAudioRef.current;
    if (!audio) return;

    const fullUrl = getUploadsUrl(audioPath);

    if (isLiveAudioPlaying) {
      audio.pause();
      setIsLiveAudioPlaying(false);
    } else {
      if (!audio.src || (!audio.src.endsWith(audioPath) && audio.src !== fullUrl)) {
        audio.src = fullUrl;
      }
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            setIsLiveAudioPlaying(true);
          })
          .catch((err) => {
            console.warn('Live audio play error:', err);
            setIsLiveAudioPlaying(false);
          });
      }
    }
  };

  useEffect(() => {
    if (liveAudioRef.current) {
      liveAudioRef.current.pause();
      liveAudioRef.current.currentTime = 0;
      liveAudioRef.current.src = '';
    }
    setIsLiveAudioPlaying(false);
  }, [liveSongIndex, isLiveMode]);

  useEffect(() => {
    const syncFromStore = () => {
      setGigs([...store.gigs]);
      setSongs([...store.songs]);
      setGuests([...store.guests]);
      setRequests([...store.requests]);
      setGuestPromises([...(store.guestPromises || [])]);
    };
    if (store.isLoaded) {
      syncFromStore();
    } else {
      store.load().then(syncFromStore);
    }
    window.addEventListener('store-updated', syncFromStore);

    const handleExternalOpenGig = (e) => {
      if (e.detail && e.detail.resumeDraft && pausedForGuestReturnRef.current) {
        pausedForGuestReturnRef.current = false;
        setIsModalOpen(true);
        return;
      }
      if (e.detail && e.detail.gigId) {
        pausedForGuestReturnRef.current = false;
        const targetId = Number(e.detail.gigId);
        const gigToEdit = (store.gigs || []).find(g => Number(g.GigID || g.id) === targetId);
        if (gigToEdit) {
          handleEdit(gigToEdit);
        }
      }
    };
    window.addEventListener('open-gig-from-guest', handleExternalOpenGig);

    return () => {
      window.removeEventListener('store-updated', syncFromStore);
      window.removeEventListener('open-gig-from-guest', handleExternalOpenGig);
    };
  }, []);

  // HTML5 Canvas client-side image compression
  const compressImage = (file, maxWidth, maxHeight, quality = 0.7) => {
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (event) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          let width = img.width;
          let height = img.height;
          if (width > height) {
            if (width > maxWidth) {
              height = Math.round((height * maxWidth) / width);
              width = maxWidth;
            }
          } else {
            if (height > maxHeight) {
              width = Math.round((width * maxHeight) / height);
              height = maxHeight;
            }
          }
          canvas.width = width;
          canvas.height = height;
          const ctx = canvas.getContext('2d');
          ctx.drawImage(img, 0, 0, width, height);
          resolve(canvas.toDataURL(file.type || 'image/jpeg', quality));
        };
        img.src = event.target.result;
      };
      reader.readAsDataURL(file);
    });
  };

  const handlePhotoUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    const promises = files.map(file => compressImage(file, 800, 800, 0.75));
    const compressedImages = await Promise.all(promises);
    setFormData(prev => ({
      ...prev,
      Photos: [...prev.Photos, ...compressedImages]
    }));
    e.target.value = '';
  };

  const removePhoto = (indexToRemove) => {
    setFormData(prev => ({
      ...prev,
      Photos: prev.Photos.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  const addVideoLink = () => {
    if (!newVideoUrl.trim()) return;
    setFormData(prev => ({
      ...prev,
      Videos: [...prev.Videos, newVideoUrl.trim()]
    }));
    setNewVideoUrl('');
  };

  const removeVideo = (indexToRemove) => {
    setFormData(prev => ({
      ...prev,
      Videos: prev.Videos.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  const handleEdit = (gig) => {
    pausedForGuestReturnRef.current = false;
    setEditingGig(gig);
    const initialData = {
      VenueID: gig.VenueID || '',
      GigDate: gig.GigDate,
      Notes: gig.Notes || '',
      Photos: gig.Photos || [],
      Videos: gig.Videos || [],
      ExcludeSongsFromAvg: Boolean(gig.ExcludeSongsFromAvg),
      ExcludeGuestsFromAvg: Boolean(gig.ExcludeGuestsFromAvg),
      Songs: gig.Songs ? gig.Songs.map((s, idx) => ({
        _uid: 'gs_' + (s.GigSongID ? s.GigSongID + '_' : '') + s.SongID + '_' + idx + '_' + Math.random().toString(36).slice(2),
        SongID: Number(s.SongID),
        SortOrder: Number(s.SortOrder) || (idx + 1),
        IsPlayed: Number(s.IsPlayed || 0),
        IsRequest: Number(s.IsRequest || 0)
      })).sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0)).map((s, idx) => ({
        ...s,
        SortOrder: idx + 1
      })) : [],
      Guests: gig.Guests ? gig.Guests.map(g => ({
        GuestID: g.GuestID ? Number(g.GuestID) : null,
        IsAnonymous: !!g.IsAnonymous || !g.GuestID,
        TableName: g.TableName || 'Masa 1',
        Description: g.Description || '',
        GuestCount: Number(g.GuestCount || 1),
        FullName: g.FullName || (g.IsAnonymous ? (Number(g.GuestCount || 1) > 1 ? 'Tanımsız Grup' : 'Tanımsız Kişi') : 'Misafir')
      })) : []
    };
    setFormData(initialData);
    initialFormSnapshotRef.current = serializeGigFormData(initialData);
    setSongSearchText('');
    setSongInsertOrder('');
    setGuestSearchText('');
    setNewVideoUrl('');
    setSelectedGroupGuests({});
    const initialTable = (gig.Guests && gig.Guests.length > 0 && gig.Guests[0].TableName) ? gig.Guests[0].TableName : 'Masa 1';
    setSelectedTargetTable(initialTable);
    setIsModalOpen(true);
  };

  const formatGigDateWithDay = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('tr-TR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      weekday: 'long'
    });
  };

  const handleNextWeek = () => {
    const sortedCurrentSongs = [...formData.Songs].sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0));

    // Tüm şarkıları (istekler ve çalınanlar dahil) aynı sırayla ve durumlarıyla yeni sahneye aktar
    const cleanNewSongs = sortedCurrentSongs.map((currentSong, idx) => ({
      _uid: 'nw_' + Date.now() + '_' + idx + '_' + Math.random().toString(36).slice(2),
      SongID: currentSong.SongID,
      SortOrder: idx + 1,
      IsPlayed: currentSong.IsPlayed,
      IsRequest: currentSong.IsRequest
    }));

    setEditingGig(null);
    let nextDate = new Date();
    if (formData.GigDate) {
      nextDate = new Date(formData.GigDate);
    }
    nextDate.setDate(nextDate.getDate() + 7);
    const nextDateStr = nextDate.toISOString().split('T')[0];

    setFormData({
      VenueID: formData.VenueID || '',
      GigDate: nextDateStr,
      Notes: '',
      Photos: [],
      Videos: [],
      ExcludeSongsFromAvg: true,
      ExcludeGuestsFromAvg: true,
      Songs: cleanNewSongs,
      Guests: []
    });
    initialFormSnapshotRef.current = '';
    setSongSearchText('');
    setSongInsertOrder('');
    setNewVideoUrl('');
    setSelectedGroupGuests({});
    setSelectedTargetTable('Masa 1');
    setIsModalOpen(true);
  };

  const handleCreateNew = () => {
    pausedForGuestReturnRef.current = false;
    setEditingGig(null);
    const today = new Date().toISOString().split('T')[0];
    const initialData = {
      VenueID: '',
      GigDate: today,
      Notes: '',
      Photos: [],
      Videos: [],
      ExcludeSongsFromAvg: false,
      ExcludeGuestsFromAvg: false,
      Songs: [],
      Guests: []
    };
    setFormData(initialData);
    initialFormSnapshotRef.current = serializeGigFormData(initialData);
    setSongSearchText('');
    setSongInsertOrder('');
    setGuestSearchText('');
    setNewVideoUrl('');
    setSelectedGroupGuests({});
    setSelectedTargetTable('Masa 1');
    setIsModalOpen(true);
  };

  const handleDelete = async (gigId) => {
    if (!confirm('Bu sahne gecesi kaydını tamamen silmek istediğinizden emin misiniz?')) return;
    try {
      await api.deleteGig(gigId);
      store.removeGig(gigId);
    } catch (err) {
      alert('Silme hatası: ' + err.message);
    }
  };

  const handleSave = async (e) => {
    e.preventDefault();
    if (!formData.VenueID || !formData.GigDate) {
      alert('Lütfen mekân ve tarih bilgilerini doldurun.');
      return;
    }

    const payload = {
      ...formData,
      ExcludeSongsFromAvg: formData.ExcludeSongsFromAvg ? 1 : 0,
      ExcludeGuestsFromAvg: formData.ExcludeGuestsFromAvg ? 1 : 0,
      Guests: formData.Guests.map(g => ({
        GuestID: (g.GuestID && Number(g.GuestID) > 0) ? Number(g.GuestID) : null,
        IsAnonymous: g.IsAnonymous ? 1 : 0,
        TableName: g.TableName || '',
        Description: g.Description || '',
        GuestCount: Number(g.GuestCount || 1),
        FullName: g.FullName
      }))
    };

    try {
      if (editingGig) {
        await api.updateGig(editingGig.GigID, payload);
        // Refresh local store
        const refreshed = await api.getGigs();
        const updated = refreshed.find(g => g.GigID === editingGig.GigID);
        if (updated) {
          store.updateGig(editingGig.GigID, updated);
        }
      } else {
        const result = await api.createGig(payload);
        const refreshed = await api.getGigs();
        const created = refreshed.find(g => g.GigID === result.GigID || g.GigID === result.id);
        if (created) {
          store.addGig(created);
        }
      }
      setIsModalOpen(false);
    } catch (err) {
      alert('Kaydetme hatası: ' + err.message);
    }
  };

  // --- Song management inside Gig Editor ---
  const addSongToGig = (song) => {
    const isDotSong = song.SongTitle === '...';
    if (!isDotSong && formData.Songs.some(s => s.SongID === song.SongID)) {
      alert('Bu şarkı repertuvarda zaten ekli.');
      return;
    }

    const newSongEntry = {
      _uid: 'add_' + Date.now() + '_' + Math.random().toString(36).slice(2),
      SongID: song.SongID,
      SortOrder: 0,
      IsPlayed: 0,
      IsRequest: 0
    };

    // Her zaman mevcut listeyi SortOrder'a göre sıralı al
    const currentList = [...formData.Songs].sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0));

    const targetOrder = parseInt(songInsertOrder, 10);
    if (!isNaN(targetOrder) && targetOrder > 0) {
      const targetIdx = targetOrder - 1;

      if (targetIdx < currentList.length) {
        // Hedef sırada halihazırda bulunan şarkıyı kontrol et
        const existingSongEntry = currentList[targetIdx];
        const existingSongObj = songs.find(s => s.SongID === existingSongEntry.SongID);
        const isExistingDotSong = existingSongObj && existingSongObj.SongTitle === '...';

        if (isExistingDotSong) {
          // O sıradaki şarkı "..." ise, onu silerek yerine yeni şarkıyı yerleştir
          currentList.splice(targetIdx, 1, newSongEntry);
        } else {
          // Başka kayıtlı bir şarkı varsa, araya ekle ve mevcut şarkıyı bir alt sıraya kaydır
          currentList.splice(targetIdx, 0, newSongEntry);
        }
      } else {
        // Liste uzunluğundan büyük bir sayı girildiyse en sona ekle
        currentList.push(newSongEntry);
      }
    } else {
      // Sıra belirtilmediyse en sona ekle
      currentList.push(newSongEntry);
    }

    // Listenin tamamını 1'den N'e kadar sıralı ve kesintisiz yeniden numaralandır
    const updatedSongs = currentList.map((s, idx) => ({
      ...s,
      SortOrder: idx + 1
    }));

    setFormData(prev => ({
      ...prev,
      Songs: updatedSongs
    }));
    setSongSearchText('');
    setSongInsertOrder('');
  };

  const removeSongFromGigByIndex = (indexToRemove) => {
    const filtered = formData.Songs.filter((_, idx) => idx !== indexToRemove);
    // Recalculate SortOrders
    const recalculated = filtered.map((s, idx) => ({ ...s, SortOrder: idx + 1 }));
    setFormData(prev => ({
      ...prev,
      Songs: recalculated
    }));
  };

  const swapSongs = (idxA, idxB) => {
    if (idxA < 0 || idxA >= formData.Songs.length || idxB < 0 || idxB >= formData.Songs.length) return;
    const list = [...formData.Songs];
    const temp = list[idxA];
    list[idxA] = list[idxB];
    list[idxB] = temp;
    const recalculated = list.map((s, idx) => ({ ...s, SortOrder: idx + 1 }));
    setFormData(prev => ({
      ...prev,
      Songs: recalculated
    }));
  };

  const moveSongToOrder = (currentIndex, targetOrderVal) => {
    const targetOrder = parseInt(targetOrderVal, 10);
    if (isNaN(targetOrder) || targetOrder < 1) return;
    const targetIdx = Math.min(Math.max(0, targetOrder - 1), formData.Songs.length - 1);
    if (currentIndex === targetIdx) return;

    const list = [...formData.Songs];
    const [moved] = list.splice(currentIndex, 1);
    list.splice(targetIdx, 0, moved);

    const recalculated = list.map((s, idx) => ({ ...s, SortOrder: idx + 1 }));
    setFormData(prev => ({
      ...prev,
      Songs: recalculated
    }));
  };

  const toggleGigModalSongPlayedByIndex = (indexToToggle) => {
    setFormData(prev => ({
      ...prev,
      Songs: prev.Songs.map((s, idx) => idx === indexToToggle ? { ...s, IsPlayed: s.IsPlayed ? 0 : 1 } : s)
    }));
  };

  // --- Invite Candidates for Open Gig Modal & Auto Promise Completion ---
  const promptCompleteGuestPromises = async (guestId, guestName) => {
    const activeList = (store.guestPromises || guestPromises || []).filter(
      p => Number(p.GuestID) === Number(guestId) && isPromiseActive(p)
    );
    if (activeList.length === 0) return;

    const previewLines = activeList
      .slice(0, 3)
      .map(p => `• "${p.Note}"${p.TargetDate ? ` (${formatTrDate(p.TargetDate)})` : ''}`)
      .join('\n');
    const extraNote = activeList.length > 3 ? `\n(+${activeList.length - 3} söz daha)` : '';

    const confirmed = window.confirm(
      `${guestName || 'Bu misafir'} için aktif geliş sözü bulunuyor:\n\n${previewLines}${extraNote}\n\nBu söz(ler)i "✅ Geldi" olarak işaretlemek ister misiniz?`
    );
    if (!confirmed) return;

    try {
      for (const p of activeList) {
        const updated = await api.updateGuestPromise(p.PromiseID, {
          ...p,
          Status: 'Geldi',
          CompletedGigID: editingGig?.GigID || null
        });
        store.updateGuestPromise(p.PromiseID, updated);
      }
    } catch (err) {
      alert('Geliş sözü güncellenirken hata oluştu: ' + err.message);
    }
  };

  const handleMarkCandidateInvited = async (guestId, promiseObj = null) => {
    const guest = guests.find(g => Number(g.GuestID) === Number(guestId));
    const isAlreadyInvited = Boolean(guest?.LastInvitedAt) || Boolean(promiseObj && promiseObj.Status === 'Davet Edildi');

    try {
      if (isAlreadyInvited) {
        const confirmed = window.confirm(
          `${guest?.FullName || 'Bu misafir'} için davet işaretini kaldırmak ister misiniz?`
        );
        if (!confirmed) return false;

        await api.markGuestInvited(guestId, true);
        store.markGuestInvited(guestId, '');
        if (promiseObj && promiseObj.Status === 'Davet Edildi') {
          const updated = await api.updateGuestPromise(promiseObj.PromiseID, {
            ...promiseObj,
            Status: 'Bekliyor'
          });
          store.updateGuestPromise(promiseObj.PromiseID, updated);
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

  const gigInviteCandidates = useMemo(() => {
    if (!isModalOpen) {
      return { venue: null, datePromises: [], locationPromises: [], missedFans: [], totalUniqueCount: 0 };
    }
    const currentVenue = (store.venues || []).find(v => Number(v.VenueID) === Number(formData.VenueID)) || null;
    const venueCityName = currentVenue?.CityName && currentVenue.CityName !== '-' ? currentVenue.CityName : '';
    const venueCityNorm = normalizeTrText(venueCityName);

    const gigDateObj = formData.GigDate ? new Date(formData.GigDate) : new Date();
    const refMs = !isNaN(gigDateObj.getTime()) ? gigDateObj.getTime() : Date.now();
    const upperWindowMs = refMs + 7 * 24 * 60 * 60 * 1000;

    const alreadyInGigSet = new Set(
      (formData.Guests || []).filter(g => g.GuestID).map(g => Number(g.GuestID))
    );
    const guestLookup = new Map();
    guests.forEach(g => guestLookup.set(Number(g.GuestID), g));

    const statsCache = new Map();
    const getStats = (gid) => {
      if (!statsCache.has(gid)) {
        statsCache.set(gid, computeGuestAttendanceStats(gid, gigs));
      }
      return statsCache.get(gid);
    };

    const usedPromiseIds = new Set();
    const coveredGuestIds = new Set();

    // 1. Promises whose TargetDate fits this gig (overdue or within +7 days of GigDate)
    const datePromises = [];
    guestPromises.forEach(p => {
      if (!isPromiseActive(p) || !p.TargetDate) return;
      const gid = Number(p.GuestID);
      if (alreadyInGigSet.has(gid)) return;
      const targetMs = new Date(p.TargetDate).getTime();
      if (isNaN(targetMs) || targetMs > upperWindowMs) return;
      const guest = guestLookup.get(gid);
      if (!guest) return;
      usedPromiseIds.add(p.PromiseID);
      coveredGuestIds.add(gid);
      datePromises.push({ promise: p, guest, stats: getStats(gid) });
    });
    datePromises.sort((a, b) => (a.promise.TargetDate || '').localeCompare(b.promise.TargetDate || ''));

    // 2. Promises triggered by this gig's venue or city
    const locationPromises = [];
    guestPromises.forEach(p => {
      if (!isPromiseActive(p) || usedPromiseIds.has(p.PromiseID)) return;
      const gid = Number(p.GuestID);
      if (alreadyInGigSet.has(gid)) return;
      const matchVenue = formData.VenueID && p.TargetVenueID && Number(p.TargetVenueID) === Number(formData.VenueID);
      const matchCity = venueCityNorm && p.TargetCityName && normalizeTrText(p.TargetCityName) === venueCityNorm;
      if (!matchVenue && !matchCity) return;
      const guest = guestLookup.get(gid);
      if (!guest) return;
      coveredGuestIds.add(gid);
      locationPromises.push({ promise: p, guest, stats: getStats(gid) });
    });

    // 3. Super Fans / Very Liked who haven't come in 30+ days, plus fans living in this gig's city
    const missedFans = [];
    guests.forEach(g => {
      const gid = Number(g.GuestID);
      if (alreadyInGigSet.has(gid) || coveredGuestIds.has(gid)) return;
      const lvl = Number(g.LoyaltyLevel || 0);
      if (lvl < 1) return;

      const stats = getStats(gid);
      const guestCitiesNorm = normalizeTrText([
        g.CyprusCityName,
        g.City,
        g.TurkeyCityName,
        g.CityTR
      ].filter(Boolean).join(' '));
      const inGigCity = Boolean(venueCityNorm && guestCitiesNorm.includes(venueCityNorm));
      const isLongAbsentHighFan = lvl >= 2 && (stats.daysSinceLast === null || stats.daysSinceLast >= 30);
      const isCityFan = inviteCandidatesShowCityFans && inGigCity && lvl >= 1;

      if (isLongAbsentHighFan || isCityFan) {
        missedFans.push({ guest: g, stats, inGigCity });
      }
    });
    missedFans.sort((a, b) => {
      if (a.inGigCity !== b.inGigCity) return a.inGigCity ? -1 : 1;
      const lvlDiff = Number(b.guest.LoyaltyLevel || 0) - Number(a.guest.LoyaltyLevel || 0);
      if (lvlDiff !== 0) return lvlDiff;
      const da = a.stats.daysSinceLast === null ? 999999 : a.stats.daysSinceLast;
      const db = b.stats.daysSinceLast === null ? 999999 : b.stats.daysSinceLast;
      return db - da;
    });

    const uniqueIds = new Set([
      ...datePromises.map(x => Number(x.guest.GuestID)),
      ...locationPromises.map(x => Number(x.guest.GuestID)),
      ...missedFans.map(x => Number(x.guest.GuestID))
    ]);

    return {
      venue: currentVenue,
      venueCityName,
      datePromises,
      locationPromises,
      missedFans,
      totalUniqueCount: uniqueIds.size
    };
  }, [isModalOpen, formData.VenueID, formData.GigDate, formData.Guests, guests, gigs, guestPromises, inviteCandidatesShowCityFans]);

  // --- Guest & Table management inside Gig Editor ---
  const addGuestToGig = (guest) => {
    if (formData.Guests.some(g => g.GuestID === guest.GuestID)) {
      alert('Bu misafir zaten ekli.');
      return;
    }
    const newGuestEntry = {
      GuestID: guest.GuestID,
      IsAnonymous: 0,
      TableName: selectedTargetTable || 'Masa 1',
      Description: '',
      GuestCount: 1,
      FullName: guest.FullName,
      ProfilePicture: guest.ProfilePicture || null
    };
    setFormData(prev => ({
      ...prev,
      Guests: [...prev.Guests, newGuestEntry]
    }));
    setGuestSearchText('');
    setTimeout(() => promptCompleteGuestPromises(guest.GuestID, guest.FullName), 60);
  };

  const addGuestsToTable = (guestsToAdd, tableName) => {
    const list = Array.isArray(guestsToAdd) ? guestsToAdd : [guestsToAdd];
    const targetTable = tableName || 'Masa 1';
    const existingIdsBefore = new Set(formData.Guests.filter(g => g.GuestID).map(g => Number(g.GuestID)));
    const newlyAddedSingle = list.length === 1 && list[0]?.GuestID && !existingIdsBefore.has(Number(list[0].GuestID)) ? list[0] : null;
    setFormData(prev => {
      const existingIds = new Set(prev.Guests.filter(g => g.GuestID).map(g => Number(g.GuestID)));
      const newEntries = [];
      list.forEach(guest => {
        if (!guest || !guest.GuestID || existingIds.has(Number(guest.GuestID))) return;
        existingIds.add(Number(guest.GuestID));
        newEntries.push({
          GuestID: Number(guest.GuestID),
          IsAnonymous: 0,
          TableName: targetTable,
          Description: '',
          GuestCount: 1,
          FullName: guest.FullName,
          ProfilePicture: guest.ProfilePicture || null
        });
      });
      if (newEntries.length === 0) return prev;

      const updatedGuests = [...prev.Guests];
      let lastIdxInTable = -1;
      updatedGuests.forEach((g, idx) => {
        if ((g.TableName || 'Masasız') === targetTable) {
          lastIdxInTable = idx;
        }
      });
      if (lastIdxInTable >= 0) {
        updatedGuests.splice(lastIdxInTable + 1, 0, ...newEntries);
      } else {
        updatedGuests.push(...newEntries);
      }
      return {
        ...prev,
        Guests: updatedGuests
      };
    });
    if (newlyAddedSingle) {
      setTimeout(() => promptCompleteGuestPromises(newlyAddedSingle.GuestID, newlyAddedSingle.FullName), 60);
    }
  };

  const addAnonymousGuestPerson = () => {
    setFormData(prev => ({
      ...prev,
      Guests: [
        ...prev.Guests,
        {
          GuestID: null,
          IsAnonymous: 1,
          TableName: selectedTargetTable || 'Masa 1',
          Description: '',
          GuestCount: 1,
          FullName: 'Tanımsız Kişi'
        }
      ]
    }));
  };

  const addAnonymousGuestGroup = () => {
    setFormData(prev => ({
      ...prev,
      Guests: [
        ...prev.Guests,
        {
          GuestID: null,
          IsAnonymous: 1,
          TableName: selectedTargetTable || 'Masa 1',
          Description: '',
          GuestCount: 2,
          FullName: 'Tanımsız Grup'
        }
      ]
    }));
  };

  const handleAddNewTable = () => {
    let maxNum = 0;
    existingTables.forEach(t => {
      const match = t.match(/^Masa\s*(\d+)$/i);
      if (match) {
        const n = parseInt(match[1]);
        if (n > maxNum) maxNum = n;
      }
    });
    const defaultNext = `Masa ${Math.max(existingTables.length + 1, maxNum + 1)}`;
    const newName = prompt('Yeni masa ismi veya numarası girin:', defaultNext);
    if (newName && newName.trim()) {
      const trimmed = newName.trim();
      setSelectedTargetTable(trimmed);
    }
  };

  const handleRenameTable = (oldTableName) => {
    const newName = prompt(`"${oldTableName}" masasının yeni ismini girin:`, oldTableName);
    if (newName && newName.trim() && newName.trim() !== oldTableName) {
      const trimmed = newName.trim();
      setFormData(prev => ({
        ...prev,
        Guests: prev.Guests.map(g =>
          (g.TableName || 'Masa 1') === oldTableName
            ? { ...g, TableName: trimmed }
            : g
        )
      }));
      if (selectedTargetTable === oldTableName) {
        setSelectedTargetTable(trimmed);
      }
      setSelectedGroupGuests(prev => {
        const copy = { ...prev };
        if (copy[oldTableName]) {
          copy[trimmed] = copy[oldTableName];
          delete copy[oldTableName];
        }
        return copy;
      });
    }
  };

  const moveTableOrder = (tableIndex, newTargetOrder) => {
    const tableNames = Object.keys(guestsByTable);
    if (tableNames.length <= 1) return;

    const targetIdx = Math.max(0, Math.min(tableNames.length - 1, newTargetOrder));
    if (tableIndex === targetIdx) return;

    const reorderedTables = [...tableNames];
    const [movedTable] = reorderedTables.splice(tableIndex, 1);
    reorderedTables.splice(targetIdx, 0, movedTable);

    // Group current guests in formData.Guests by table
    const tableGuestMap = {};
    formData.Guests.forEach(g => {
      const tName = g.TableName || 'Masasız';
      if (!tableGuestMap[tName]) tableGuestMap[tName] = [];
      tableGuestMap[tName].push(g);
    });

    // Reconstruct formData.Guests according to reorderedTables
    const newGuests = [];
    reorderedTables.forEach(tName => {
      if (tableGuestMap[tName]) {
        newGuests.push(...tableGuestMap[tName]);
        delete tableGuestMap[tName];
      }
    });
    // Append any remaining guests if any
    Object.values(tableGuestMap).forEach(list => newGuests.push(...list));

    setFormData(prev => ({
      ...prev,
      Guests: newGuests
    }));
  };

  const moveGuestInTable = (tableName, idxInTable, direction) => {
    setFormData(prev => {
      const groupIndices = [];
      prev.Guests.forEach((g, idx) => {
        if ((g.TableName || 'Masasız') === tableName) {
          groupIndices.push(idx);
        }
      });
      const targetPos = idxInTable + direction;
      if (targetPos < 0 || targetPos >= groupIndices.length) return prev;

      const idxA = groupIndices[idxInTable];
      const idxB = groupIndices[targetPos];
      const updatedGuests = [...prev.Guests];
      const temp = updatedGuests[idxA];
      updatedGuests[idxA] = updatedGuests[idxB];
      updatedGuests[idxB] = temp;
      return {
        ...prev,
        Guests: updatedGuests
      };
    });
  };

  const handleMoveGuestTable = (guestIndex, targetTableVal) => {
    if (targetTableVal === '__NEW_TABLE__') {
      let maxNum = 0;
      existingTables.forEach(t => {
        const match = t.match(/^Masa\s*(\d+)$/i);
        if (match) {
          const n = parseInt(match[1]);
          if (n > maxNum) maxNum = n;
        }
      });
      const defaultNext = `Masa ${Math.max(existingTables.length + 1, maxNum + 1)}`;
      const customName = prompt('Yeni masa ismi girin:', defaultNext);
      if (customName && customName.trim()) {
        const trimmed = customName.trim();
        updateGuestTableByIndex(guestIndex, trimmed);
        setSelectedTargetTable(trimmed);
      }
    } else {
      updateGuestTableByIndex(guestIndex, targetTableVal);
    }
  };

  const removeGuestFromGigByIndex = (indexToRemove) => {
    setFormData(prev => ({
      ...prev,
      Guests: prev.Guests.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  const updateGuestTableByIndex = (index, tableName) => {
    setFormData(prev => {
      const newGuests = [...prev.Guests];
      newGuests[index] = { ...newGuests[index], TableName: tableName || 'Masa 1' };
      return { ...prev, Guests: newGuests };
    });
  };

  const updateGuestDescription = (index, description) => {
    setFormData(prev => {
      const newGuests = [...prev.Guests];
      newGuests[index] = { ...newGuests[index], Description: description };
      return { ...prev, Guests: newGuests };
    });
  };

  const updateGuestCount = (index, countVal) => {
    setFormData(prev => {
      const newGuests = [...prev.Guests];
      newGuests[index] = { ...newGuests[index], GuestCount: Math.max(1, parseInt(countVal) || 1) };
      return { ...prev, Guests: newGuests };
    });
  };

  const pastePhotoFromClipboard = async () => {
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        throw new Error("Tarayıcı panodan kopyalama okumasını desteklemiyor.");
      }
      const clipboardItems = await navigator.clipboard.read();
      let found = false;
      for (const item of clipboardItems) {
        for (const type of item.types) {
          if (type.startsWith('image/')) {
            const blob = await item.getType(type);
            const compressed = await compressImage(blob, 800, 800, 0.75);
            setFormData(prev => ({ ...prev, Photos: [...prev.Photos, compressed] }));
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        alert("Panoda kopyalanmış bir görsel bulunamadı. CTRL+V tuşlarını kullanabilirsiniz!");
      }
    } catch (err) {
      alert("Pano okuma engellendi. Lütfen klavyenizden CTRL+V kısayolunu kullanın!");
    }
  };

  const toggleGroupGuestSelect = (tableName, guestId) => {
    setSelectedGroupGuests(prev => {
      const currentSet = new Set(prev[tableName] || []);
      if (currentSet.has(guestId)) {
        currentSet.delete(guestId);
      } else {
        currentSet.add(guestId);
      }
      return { ...prev, [tableName]: currentSet };
    });
  };

  const makeSelectedGuestsRelated = async (tableName) => {
    const selectedIds = Array.from(selectedGroupGuests[tableName] || []);
    if (selectedIds.length < 2) {
      alert('Lütfen ilişkilendirmek için aynı masadan en az 2 kişi seçin.');
      return;
    }

    try {
      await api.bulkRelateGuests(selectedIds);
      // Reload core data from API to refresh global store relationships
      await store.load(true);
      alert('Seçilen misafirler birbiriyle kalıcı olarak ilişkilendirildi.');
      setSelectedGroupGuests(prev => ({ ...prev, [tableName]: new Set() }));
    } catch (err) {
      alert('İlişkilendirme hatası: ' + err.message);
    }
  };

  // Dinamik JSZip yükleyici (Sunucuda ekstra npm paket bağımlılığı gerektirmez)
  const loadJSZip = () => {
    if (window.JSZip) return Promise.resolve(window.JSZip);
    return new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://cdnjs.cloudflare.com/ajax/libs/jszip/3.10.1/jszip.min.js';
      script.onload = () => resolve(window.JSZip);
      script.onerror = () => reject(new Error('JSZip kütüphanesi yüklenemedi.'));
      document.head.appendChild(script);
    });
  };

  // --- Akor Export Function (Export to C:\FLY_rep via File System API or ZIP) ---
  const handleExportChords = async () => {
    if (!formData.Songs || formData.Songs.length === 0) {
      alert('Şarkı listesinde export edilecek şarkı bulunmuyor.');
      return;
    }

    setIsExportingChords(true);
    try {
      // 1. Sıra numarasına göre sırala
      const sortedSongs = [...formData.Songs].sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0));

      const filesToExport = [];
      let skippedNoChord = 0;

      for (let idx = 0; idx < sortedSongs.length; idx++) {
        const gSong = sortedSongs[idx];
        const songObj = songs.find(s => s.SongID === gSong.SongID) || gSong;

        const rawImages = (Array.isArray(songObj.ChordImages) && songObj.ChordImages.length > 0)
          ? songObj.ChordImages
          : (songObj.ChordImagePath ? [songObj.ChordImagePath] : []);

        if (!rawImages || rawImages.length === 0) {
          skippedNoChord++;
          continue;
        }

        const orderNum = Number(gSong.SortOrder) || (idx + 1);
        const twoDigitOrder = String(orderNum).padStart(2, '0');

        const rawArtist = (songObj.ArtistNames && songObj.ArtistNames !== '-') ? songObj.ArtistNames.trim() : 'Bilinmeyen Sanatçı';
        const rawTitle = (songObj.SongTitle || 'İsimsiz Şarkı').trim();
        const safeArtist = rawArtist.replace(/[\\/:*?"<>|]/g, '_').trim();
        const safeTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '_').trim();

        for (let imgIdx = 0; imgIdx < rawImages.length; imgIdx++) {
          const chordImg = rawImages[imgIdx];
          const prefix = rawImages.length > 1
            ? `${twoDigitOrder}${String.fromCharCode(97 + imgIdx)}` // 01a, 01b...
            : twoDigitOrder; // 01, 02...

          const fileName = `${prefix} ${safeArtist} - ${safeTitle}.JPG`;

          try {
            let blob;
            if (typeof chordImg === 'string' && chordImg.startsWith('data:image/')) {
              const res = await fetch(chordImg);
              blob = await res.blob();
            } else if (typeof chordImg === 'string') {
              const fullUrl = getUploadsUrl(chordImg);
              const res = await fetch(fullUrl);
              if (!res.ok) throw new Error(`HTTP ${res.status}`);
              blob = await res.blob();
            }
            if (blob) {
              filesToExport.push({ fileName, blob });
            }
          } catch (fetchErr) {
            console.error(`Görsel indirilemedi: ${fileName}`, fetchErr);
          }
        }
      }

      if (filesToExport.length === 0) {
        alert('Seçilen şarkılarda aktarılacak akor görseli bulunamadı.');
        return;
      }

      // 2. PC üzerinde klasöre doğrudan yazma (File System Access API)
      let savedDirectly = false;
      if (typeof window.showDirectoryPicker === 'function') {
        try {
          // Kullanıcıya C:\FLY_rep klasörünü seçmesi için Windows klasör seçici penceresi açılır
          const dirHandle = await window.showDirectoryPicker({
            id: 'fly_rep_export',
            mode: 'readwrite'
          });

          for (const item of filesToExport) {
            const fileHandle = await dirHandle.getFileHandle(item.fileName, { create: true });
            const writable = await fileHandle.createWritable();
            await writable.write(item.blob);
            await writable.close();
          }
          savedDirectly = true;

          let msg = `✅ ${filesToExport.length} adet akor görseli başarıyla "${dirHandle.name || 'C:\\FLY_rep'}" klasörüne aktarıldı!`;
          if (skippedNoChord > 0) {
            msg += `\n(Akoru bulunmayan ${skippedNoChord} şarkı atlandı)`;
          }
          alert(msg);
        } catch (pickerErr) {
          // Kullanıcı pencereyi iptal ettiyse veya izin verilmediyse
          if (pickerErr.name === 'AbortError') {
            console.log('Kullanıcı klasör seçimini iptal etti.');
            return;
          }
          console.warn('Directory picker desteklenmedi, ZIP olarak indiriliyor:', pickerErr);
        }
      }

      // 3. Fallback: Eğer klasör seçici tarayıcıda desteklenmiyorsa ZIP paketi olarak indir
      if (!savedDirectly) {
        const JSZipLib = await loadJSZip();
        const zip = new JSZipLib();
        for (const item of filesToExport) {
          zip.file(item.fileName, item.blob);
        }
        const zipBlob = await zip.generateAsync({ type: 'blob' });
        const downloadUrl = URL.createObjectURL(zipBlob);
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = `FLY_rep_Akorlar_${new Date().toISOString().slice(0, 10)}.zip`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(downloadUrl);

        let msg = `✅ ${filesToExport.length} adet akor görseli ZIP arşivi olarak bilgisayarınıza indirildi.\n(ZIP içerisindeki JPG dosyalarını C:\\FLY_rep klasörüne aktarabilirsiniz).`;
        if (skippedNoChord > 0) {
          msg += `\n(Akoru bulunmayan ${skippedNoChord} şarkı atlandı)`;
        }
        alert(msg);
      }
    } catch (err) {
      console.error('Export chords error:', err);
      alert('Akor export hatası: ' + (err.message || err));
    } finally {
      setIsExportingChords(false);
    }
  };

  // --- Active Gig Performance ("Sahnem") Mode ---
  const triggerLiveAutoFit = () => {
    const pre = liveChordContentRef.current;
    if (!pre) return;
    let fontSize = 24;
    pre.style.fontSize = fontSize + 'px';
    const maxIterations = 50;
    let iterations = 0;
    while ((pre.scrollWidth > pre.clientWidth || pre.scrollHeight > pre.clientHeight) && fontSize > 8 && iterations < maxIterations) {
      fontSize--;
      pre.style.fontSize = fontSize + 'px';
      iterations++;
    }
  };

  useEffect(() => {
    if (isLiveMode && liveViewMode === 'chords' && liveIsSingleScreen) {
      const timer = setTimeout(triggerLiveAutoFit, 100);
      return () => clearTimeout(timer);
    }
  }, [isLiveMode, liveViewMode, liveIsSingleScreen, liveTransposeShift, liveSongIndex, liveFontSize]);

  // Keyboard navigation for Sahnem mode
  useEffect(() => {
    if (!isLiveMode) return;
    const handleKeyDown = (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
      if (e.key === 'ArrowRight' || e.key === 'PageDown') {
        e.preventDefault();
        goToNextSong();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goToPrevSong();
      } else if (e.key === 'Escape') {
        if (livePreviewChordSong) {
          setLivePreviewChordSong(null);
        } else if (fullscreenGuestProfilePic) {
          setFullscreenGuestProfilePic(null);
        } else if (liveGuestRequestsModal) {
          setLiveGuestRequestsModal(null);
        } else if (liveRequestersModal) {
          setLiveRequestersModal(null);
        } else if (isLiveDrawerOpen) {
          setIsLiveDrawerOpen(false);
        } else {
          closeLiveMode();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isLiveMode, liveGig, liveSongIndex, isLiveDrawerOpen, liveViewMode, liveChordPageIndex, liveRequestersModal, fullscreenGuestProfilePic, liveGuestRequestsModal, livePreviewChordSong]);

  const startLiveMode = (gig) => {
    if (!gig) return;
    setLiveGig(gig);
    const initialIndex = gig.Songs && gig.Songs.length > 0 ? 0 : -1;
    setLiveSongIndex(initialIndex);
    setLiveChordPageIndex(0);
    setIsLiveDrawerOpen(false);
    setLiveFontSize(16);
    setLiveTheme('dark');
    setLiveTransposeShift(0);
    setLiveIsSingleScreen(false);
    setLiveSearchQuery('');
    setLiveSearchResults([]);
    setLiveGuestSearchQuery('');
    setLiveGuestSearchResults([]);
    setLiveGuestRequestsModal(null);
    setLivePreviewChordSong(null);
    setLiveSortField('no');
    setLiveSortOrder('asc');
    setLiveShowUnplayedOnly(false);
    // Always default to chord image ('image') mode on stage opening!
    setLiveViewMode('image');
    setIsLiveMode(true);
  };

  const handleLiveSort = (field) => {
    if (liveSortField === field) {
      setLiveSortOrder(prev => prev === 'asc' ? 'desc' : 'asc');
    } else {
      setLiveSortField(field);
      setLiveSortOrder('asc');
    }
  };

  const closeLiveMode = async () => {
    if (liveAudioRef.current) {
      liveAudioRef.current.pause();
      liveAudioRef.current.currentTime = 0;
      liveAudioRef.current.src = '';
    }
    setIsLiveAudioPlaying(false);
    setIsLiveMode(false);
    setIsLiveDrawerOpen(false);
    setLiveGig(null);
    setLiveSongIndex(-1);
    setLiveChordPageIndex(0);
    setLiveTransposeShift(0);
    setLiveGuestSearchQuery('');
    setLiveGuestSearchResults([]);
    setLiveGuestRequestsModal(null);
    setLivePreviewChordSong(null);
    // Force store reload to keep database status synced
    await store.load(true);
  };

  const goToNextSong = () => {
    if (!liveGig || !liveGig.Songs || liveGig.Songs.length === 0) return;

    // In chord image mode, check if current song has multiple chord pages
    if (liveViewMode === 'image' && liveSongIndex >= 0 && liveGig.Songs[liveSongIndex]) {
      const currentGigSong = liveGig.Songs[liveSongIndex];
      const fullSong = (store.songs || []).find(s => Number(s.SongID) === Number(currentGigSong.SongID)) || currentGigSong;
      const images = (Array.isArray(fullSong.ChordImages) && fullSong.ChordImages.length > 0)
        ? fullSong.ChordImages
        : (fullSong.ChordImagePath ? [fullSong.ChordImagePath] : []);

      if (images.length > 1 && liveChordPageIndex < images.length - 1) {
        setLiveChordPageIndex(prev => prev + 1);
        return;
      }
    }

    const nextIdx = (liveSongIndex + 1) % liveGig.Songs.length;
    setLiveSongIndex(nextIdx);
    setLiveChordPageIndex(0);
    setLiveTransposeShift(0);
    // Always default/reset to chord image ('image') mode on song switch!
    setLiveViewMode('image');
  };

  const goToPrevSong = () => {
    if (!liveGig || !liveGig.Songs || liveGig.Songs.length === 0) return;

    // In chord image mode, check if we can go to previous page of current song
    if (liveViewMode === 'image' && liveChordPageIndex > 0) {
      setLiveChordPageIndex(prev => prev - 1);
      return;
    }

    const prevIdx = (liveSongIndex - 1 + liveGig.Songs.length) % liveGig.Songs.length;

    let prevSongLastPage = 0;
    if (liveGig.Songs[prevIdx]) {
      const prevGigSong = liveGig.Songs[prevIdx];
      const prevFullSong = (store.songs || []).find(s => Number(s.SongID) === Number(prevGigSong.SongID)) || prevGigSong;
      const prevImages = (Array.isArray(prevFullSong.ChordImages) && prevFullSong.ChordImages.length > 0)
        ? prevFullSong.ChordImages
        : (prevFullSong.ChordImagePath ? [prevFullSong.ChordImagePath] : []);
      if (prevImages.length > 1) {
        prevSongLastPage = prevImages.length - 1;
      }
    }

    setLiveSongIndex(prevIdx);
    setLiveChordPageIndex(prevSongLastPage);
    setLiveTransposeShift(0);
    // Always default/reset to chord image ('image') mode on song switch!
    setLiveViewMode('image');
  };

  const handleRemoveLiveSong = async (songIndex) => {
    if (!liveGig || !liveGig.Songs || !liveGig.Songs[songIndex]) return;
    const targetSong = liveGig.Songs[songIndex];
    if (!window.confirm(`"${targetSong.SongTitle}" şarkısını canlı listeden silmek istediğinize emin misiniz?`)) return;

    const updatedSongs = liveGig.Songs.filter((_, idx) => idx !== songIndex).map((s, i) => ({ ...s, SortOrder: i + 1 }));
    let newSongIdx = liveSongIndex;
    if (newSongIdx >= updatedSongs.length) {
      newSongIdx = updatedSongs.length - 1;
    }

    const payload = {
      VenueID: liveGig.VenueID,
      GigDate: liveGig.GigDate,
      Notes: liveGig.Notes,
      Photos: liveGig.Photos,
      Videos: liveGig.Videos,
      Songs: updatedSongs,
      Guests: liveGig.Guests
    };

    try {
      await api.updateGig(liveGig.GigID, payload);
      setLiveGig(prev => ({ ...prev, Songs: updatedSongs }));
      setLiveSongIndex(newSongIdx);
    } catch (err) {
      alert('Şarkı silme hatası: ' + err.message);
    }
  };

  const toggleSongPlayed = async (songIndex) => {
    if (!liveGig || !liveGig.Songs || !liveGig.Songs[songIndex]) return;

    const updatedSongs = liveGig.Songs.map((s, idx) =>
      idx === songIndex ? { ...s, IsPlayed: s.IsPlayed ? 0 : 1 } : s
    );

    const payload = {
      VenueID: liveGig.VenueID,
      GigDate: liveGig.GigDate,
      Notes: liveGig.Notes,
      Photos: liveGig.Photos,
      Videos: liveGig.Videos,
      Songs: updatedSongs,
      Guests: (liveGig.Guests || []).map(g => ({
        GuestID: (g.GuestID && Number(g.GuestID) > 0) ? Number(g.GuestID) : null,
        IsAnonymous: g.IsAnonymous ? 1 : 0,
        TableName: g.TableName || '',
        Description: g.Description || '',
        GuestCount: Number(g.GuestCount || 1),
        FullName: g.FullName
      }))
    };

    try {
      await api.updateGig(liveGig.GigID, payload);
      setLiveGig(prev => ({ ...prev, Songs: updatedSongs }));
    } catch (err) {
      alert('İşaretleme hatası: ' + err.message);
    }
  };

  const toggleLiveSongFav = async (field) => {
    if (liveSongIndex === -1 || !liveGig || !liveGig.Songs || !liveGig.Songs[liveSongIndex]) return;
    const currentGigSong = liveGig.Songs[liveSongIndex];
    const songId = Number(currentGigSong.SongID);
    const currentSongObj = (songs || []).find(s => Number(s.SongID) === songId) || (store.songs || []).find(s => Number(s.SongID) === songId) || currentGigSong;

    const currentVal = Boolean(currentSongObj[field]);
    const newVal = !currentVal;

    // 1. Optimistic update
    setSongs(prev => prev.map(s => Number(s.SongID) === songId ? { ...s, [field]: newVal } : s));
    setLiveGig(prev => {
      if (!prev || !prev.Songs) return prev;
      return {
        ...prev,
        Songs: prev.Songs.map((s, idx) => idx === liveSongIndex ? { ...s, [field]: newVal } : s)
      };
    });
    store.updateSong(songId, { [field]: newVal });

    // 2. Persist to backend API
    try {
      await api.toggleSongFav(songId, { [field]: newVal });
    } catch (err) {
      console.warn('PATCH fav hatası, PUT fallback deneniyor...', err);
      try {
        const full = (store.songs || []).find(s => Number(s.SongID) === songId) || currentSongObj;
        await api.updateSong(songId, { ...full, [field]: newVal });
      } catch (fallbackErr) {
        console.error('Favori güncelleme hatası:', fallbackErr);
        // Revert on error
        setSongs(prev => prev.map(s => Number(s.SongID) === songId ? { ...s, [field]: currentVal } : s));
        setLiveGig(prev => {
          if (!prev || !prev.Songs) return prev;
          return {
            ...prev,
            Songs: prev.Songs.map((s, idx) => idx === liveSongIndex ? { ...s, [field]: currentVal } : s)
          };
        });
        store.updateSong(songId, { [field]: currentVal });
        alert('Favori durumu güncellenemedi: ' + fallbackErr.message);
      }
    }
  };

  const parseDateSafe = (dateStr) => {
    if (!dateStr) return null;
    if (dateStr instanceof Date) return isNaN(dateStr.getTime()) ? null : dateStr;
    const str = String(dateStr).trim();
    const parts = str.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(.*)$/);
    if (parts) {
      const day = parseInt(parts[1], 10);
      const month = parseInt(parts[2], 10) - 1;
      const year = parseInt(parts[3], 10);
      const d = new Date(year, month, day);
      if (!isNaN(d.getTime())) return d;
    }
    const d = new Date(str);
    return isNaN(d.getTime()) ? null : d;
  };

  const formatRequestDate = (dateStr) => {
    const d = parseDateSafe(dateStr);
    if (!d) return dateStr || '';
    return d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'numeric', year: 'numeric' });
  };

  const formatTimeAgo = (dateStr) => {
    const d = parseDateSafe(dateStr);
    if (!d) return '';
    const now = new Date();
    const dStart = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    const nowStart = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((nowStart.getTime() - dStart.getTime()) / (1000 * 60 * 60 * 24));

    if (diffDays <= 0) return 'Bugün';
    if (diffDays === 1) return '1 gün önce';
    if (diffDays < 30) return `${diffDays} gün önce`;
    if (diffDays < 365) {
      const months = Math.floor(diffDays / 30);
      const remDays = diffDays % 30;
      return remDays > 0 ? `${months} ay ${remDays} gün önce` : `${months} ay önce`;
    }
    const years = Math.floor(diffDays / 365);
    const remMonths = Math.floor((diffDays % 365) / 30);
    return remMonths > 0 ? `${years} yıl ${remMonths} ay önce` : `${years} yıl önce`;
  };

  const getStatusBadgeStyle = (statusName) => {
    const statusObj = (store.statuses || []).find(s => s.StatusName === statusName);
    const color = statusObj ? statusObj.Color : (statusName === 'Eklendi' ? '#10b981' : '#94a3b8');
    const hex = (color || '#64748b').replace('#', '');
    const r = parseInt(hex.substring(0, 2), 16) || 100;
    const g = parseInt(hex.substring(2, 4), 16) || 116;
    const b = parseInt(hex.substring(4, 6), 16) || 139;
    return {
      backgroundColor: `rgba(${r}, ${g}, ${b}, 0.18)`,
      color: color,
      border: `1px solid rgba(${r}, ${g}, ${b}, 0.35)`
    };
  };

  const getRequestersForSong = (songId) => {
    if (!songId) return [];
    const matched = (requests.length > 0 ? requests : (store.requests || [])).filter(r => Number(r.SongID) === Number(songId));
    const allGuests = guests.length > 0 ? guests : (store.guests || []);

    const guestMap = new Map();
    let anonCounter = 0;

    const getReqTime = (r) => {
      const d = parseDateSafe(r.RequestDate || r.UpdatedAt || r.CreatedAt);
      return d ? d.getTime() : 0;
    };

    matched.forEach(req => {
      const gIds = Array.isArray(req.GuestIDs) ? req.GuestIDs : [];
      if (gIds.length === 0) {
        if (req.FullNames && req.FullNames !== '-' && req.FullNames.trim()) {
          const names = req.FullNames.split(',').map(n => n.trim()).filter(Boolean);
          names.forEach(name => {
            const key = `name_${name.toLocaleLowerCase('tr-TR')}`;
            if (!guestMap.has(key)) {
              guestMap.set(key, { name, guestId: null, requests: [req] });
            } else {
              guestMap.get(key).requests.push(req);
            }
          });
        } else {
          anonCounter++;
          guestMap.set(`anon_${anonCounter}`, { name: 'İsimsiz Misafir', guestId: null, requests: [req] });
        }
      } else {
        gIds.forEach(gid => {
          const gNum = Number(gid);
          const gObj = allGuests.find(g => Number(g.GuestID) === gNum);
          const name = gObj ? (gObj.FullName || `${gObj.FirstName || ''} ${gObj.LastName || ''}`.trim()) : `Misafir #${gNum}`;
          if (!guestMap.has(gNum)) {
            guestMap.set(gNum, { name, guestId: gNum, guest: gObj, requests: [req] });
          } else {
            guestMap.get(gNum).requests.push(req);
          }
        });
      }
    });

    const result = Array.from(guestMap.values()).map(item => {
      // Sort requests descending so requests[0] is the newest
      const sortedReqs = item.requests.slice().sort((a, b) => getReqTime(b) - getReqTime(a));
      const latestReq = sortedReqs[0] || {};
      const latestTime = getReqTime(latestReq);
      return {
        ...item,
        requests: sortedReqs,
        latestRequest: latestReq,
        latestTimestamp: latestTime
      };
    });

    // Misafir sıralaması en yeni istek yapandan en eskiye olsun
    result.sort((a, b) => b.latestTimestamp - a.latestTimestamp);

    return result;
  };

  const searchLiveRequests = (text) => {
    setLiveSearchQuery(text);
    if (!text.trim()) {
      setLiveSearchResults([]);
      return;
    }
    const term = text.toLocaleLowerCase('tr-TR');
    const matched = songs.filter(s =>
      s.SongTitle.toLocaleLowerCase('tr-TR').includes(term) ||
      (s.ArtistNames && s.ArtistNames.toLocaleLowerCase('tr-TR').includes(term))
    );
    setLiveSearchResults(matched);
  };

  const playRequestSongDirect = async (song) => {
    if (!liveGig) return;

    // Check if song is already in the list
    let existingIdx = liveGig.Songs.findIndex(s => s.SongID === song.SongID);

    if (existingIdx !== -1) {
      // Switch to this song index
      setLiveSongIndex(existingIdx);
      setLiveChordPageIndex(0);
      setLiveTransposeShift(0);
      setLiveViewMode('image');
    } else {
      // Add as unplayed request at the end of the list
      const newOrder = liveGig.Songs.length + 1;
      const newLiveSong = {
        SongID: song.SongID,
        SortOrder: newOrder,
        IsPlayed: 0,
        IsRequest: 1,
        SongTitle: song.SongTitle,
        ArtistNames: song.ArtistNames,
        ChordImagePath: song.ChordImagePath || '',
        ChordImages: song.ChordImages || (song.ChordImagePath ? [song.ChordImagePath] : [])
      };

      const newSongsList = [...liveGig.Songs, newLiveSong];
      const payload = {
        VenueID: liveGig.VenueID,
        GigDate: liveGig.GigDate,
        Notes: liveGig.Notes,
        Photos: liveGig.Photos,
        Videos: liveGig.Videos,
        Songs: newSongsList,
        Guests: (liveGig.Guests || []).map(g => ({
          GuestID: (g.GuestID && Number(g.GuestID) > 0) ? Number(g.GuestID) : null,
          IsAnonymous: g.IsAnonymous ? 1 : 0,
          TableName: g.TableName || '',
          Description: g.Description || '',
          GuestCount: Number(g.GuestCount || 1),
          FullName: g.FullName
        }))
      };

      try {
        await api.updateGig(liveGig.GigID, payload);
        setLiveGig(prev => ({ ...prev, Songs: newSongsList }));
        setLiveSongIndex(newSongsList.length - 1);
        setLiveChordPageIndex(0);
        setLiveTransposeShift(0);
        setLiveViewMode('image');
      } catch (err) {
        alert('İstek ekleme hatası: ' + err.message);
      }
    }

    // Clear request search box
    setLiveSearchQuery('');
    setLiveSearchResults([]);
  };

  const getStatusRank = (statusName) => {
    if (!statusName) return 50;
    const norm = String(statusName).trim().toLocaleUpperCase('tr-TR').replace(/[\s_-]+/g, '');
    if (norm.includes('EKLEND')) return 1;
    if (norm.includes('İYİLEŞT') || norm.includes('IYILEST')) return 2;
    if (norm.includes('DENEME')) return 3;
    if (norm.includes('ERKENBAK')) return 4;
    if (norm.includes('KAYITLI')) return 5;
    if (norm.includes('İPTAL') || norm.includes('IPTAL')) return 99;
    return 10;
  };

  const searchLiveGuests = (text) => {
    setLiveGuestSearchQuery(text);
    if (!text.trim()) {
      setLiveGuestSearchResults([]);
      return;
    }
    const query = text.toLocaleLowerCase('tr-TR');
    const allRequests = requests.length > 0 ? requests : (store.requests || []);
    const allGuests = guests.length > 0 ? guests : (store.guests || []);

    const guestMap = new Map();

    allRequests.forEach(req => {
      const gIds = Array.isArray(req.GuestIDs) ? req.GuestIDs : [];
      if (gIds.length === 0) {
        if (req.FullNames && req.FullNames !== '-' && req.FullNames.trim()) {
          const names = req.FullNames.split(',').map(n => n.trim()).filter(Boolean);
          names.forEach(name => {
            const key = `name_${name.toLocaleLowerCase('tr-TR')}`;
            if (!guestMap.has(key)) {
              guestMap.set(key, { key, name, guestId: null, guest: null, requests: [req] });
            } else {
              guestMap.get(key).requests.push(req);
            }
          });
        }
      } else {
        gIds.forEach(gid => {
          const gNum = Number(gid);
          const gObj = allGuests.find(g => Number(g.GuestID) === gNum);
          const name = gObj ? (gObj.FullName || `${gObj.FirstName || ''} ${gObj.LastName || ''}`.trim()) : `Misafir #${gNum}`;
          const key = `id_${gNum}`;
          if (!guestMap.has(key)) {
            guestMap.set(key, { key, name, guestId: gNum, guest: gObj, requests: [req] });
          } else {
            guestMap.get(key).requests.push(req);
          }
        });
      }
    });

    allGuests.forEach(gObj => {
      const gNum = Number(gObj.GuestID);
      const key = `id_${gNum}`;
      if (!guestMap.has(key)) {
        const name = gObj.FullName || `${gObj.FirstName || ''} ${gObj.LastName || ''}`.trim();
        if (name) {
          guestMap.set(key, { key, name, guestId: gNum, guest: gObj, requests: [] });
        }
      }
    });

    const matched = Array.from(guestMap.values()).filter(item => {
      return item.name.toLocaleLowerCase('tr-TR').includes(query);
    });

    matched.sort((a, b) => {
      if ((b.requests.length > 0) !== (a.requests.length > 0)) {
        return b.requests.length - a.requests.length;
      }
      return a.name.toLocaleLowerCase('tr-TR').localeCompare(b.name.toLocaleLowerCase('tr-TR'), 'tr');
    });

    setLiveGuestSearchResults(matched.slice(0, 15));
  };

  const openGuestRequestsModal = (gItem) => {
    setLiveGuestSearchResults([]);
    const allSongs = songs.length > 0 ? songs : (store.songs || []);

    const songItems = gItem.requests.map(req => {
      const sObj = allSongs.find(s => Number(s.SongID) === Number(req.SongID)) || {
        SongID: req.SongID,
        SongTitle: req.SongTitle || 'Bilinmeyen Şarkı',
        ArtistNames: '-'
      };
      return {
        request: req,
        song: sObj
      };
    });

    // 1) EKLENDİ (şarkı adı sırasına göre)
    // 2) İYİLEŞTİR
    // 3) DENEMEDE
    // 4) ERKEN_BAK
    // 5) KAYITLI
    // 6) Diğer durumlar
    // 7) İPTAL
    songItems.sort((a, b) => {
      const rankA = getStatusRank(a.request.Status);
      const rankB = getStatusRank(b.request.Status);
      if (rankA !== rankB) {
        return rankA - rankB;
      }
      const titleA = (a.song.SongTitle || '').toLocaleLowerCase('tr-TR');
      const titleB = (b.song.SongTitle || '').toLocaleLowerCase('tr-TR');
      return titleA.localeCompare(titleB, 'tr');
    });

    setLiveGuestRequestsModal({
      guestName: gItem.name,
      guest: gItem.guest,
      items: songItems
    });
  };

  const handleSelectGuestSong = async (songObj) => {
    if (!songObj) return;
    const hasChord = Boolean(
      (songObj.ChordImagePath && songObj.ChordImagePath.trim()) ||
      (Array.isArray(songObj.ChordImages) && songObj.ChordImages.length > 0)
    );
    if (!hasChord) return; // Akor olmayan şarkı seçilemez, sessizce geri dön
    await playRequestSongDirect(songObj);
    setLiveGuestRequestsModal(null);
    setIsLiveDrawerOpen(false);
  };

  // Touch Swipe & Tap for Chord Slider
  const touchStartX = useRef(null);
  const touchStartY = useRef(null);
  const touchEndX = useRef(null);
  const touchEndY = useRef(null);
  const swipeOccurredRef = useRef(false);

  const handleTouchStart = (e) => {
    touchStartX.current = e.targetTouches[0].clientX;
    touchStartY.current = e.targetTouches[0].clientY;
    touchEndX.current = null;
    touchEndY.current = null;
    swipeOccurredRef.current = false;
  };

  const handleTouchMove = (e) => {
    touchEndX.current = e.targetTouches[0].clientX;
    touchEndY.current = e.targetTouches[0].clientY;
  };

  const handleTouchEnd = () => {
    if (touchStartX.current === null || touchEndX.current === null) return;
    const diffX = touchStartX.current - touchEndX.current;
    const diffY = (touchStartY.current !== null && touchEndY.current !== null)
      ? touchStartY.current - touchEndY.current
      : 0;

    const minSwipe = 45;
    if (Math.abs(diffX) > minSwipe && Math.abs(diffX) > Math.abs(diffY) * 1.2) {
      swipeOccurredRef.current = true;
      if (diffX > 0) {
        goToNextSong();
      } else {
        goToPrevSong();
      }
    }
    touchStartX.current = null;
    touchStartY.current = null;
    touchEndX.current = null;
    touchEndY.current = null;
  };

  // 3-Zone Tap Handler (Left 1/3 = Previous, Right 1/3 = Next, Center 1/3 = Safe Zone)
  const handleChordImageZoneClick = (e) => {
    if (swipeOccurredRef.current) {
      swipeOccurredRef.current = false;
      return;
    }
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect || !rect.width) return;

    const clickX = e.clientX - rect.left;
    const ratio = clickX / rect.width;

    if (ratio < 0.3333) {
      // Left 1/3 -> Previous chord page / song
      goToPrevSong();
    } else if (ratio > 0.6666) {
      // Right 1/3 -> Next chord page / song
      goToNextSong();
    }
    // Center 1/3 (0.3333 - 0.6666) -> Safe zone, no action
  };

  // --- Filtering & Sorting Gigs ---
  const filteredGigs = gigs.filter(gig => {
    // 1. Serbest Arama (Mekân, Notlar, Misafirler vb.)
    if (filterSearch) {
      const query = filterSearch.toLocaleLowerCase('tr-TR');
      const venueMatch = (gig.VenueName || '').toLocaleLowerCase('tr-TR').includes(query);
      const notesMatch = (gig.Notes || '').toLocaleLowerCase('tr-TR').includes(query);

      let guestMatch = false;
      if (gig.Guests && gig.Guests.length > 0) {
        guestMatch = gig.Guests.some(g => {
          const tableName = (g.TableName || '').toLocaleLowerCase('tr-TR');
          const fullName = (g.FullName || '').toLocaleLowerCase('tr-TR');
          const description = (g.Description || '').toLocaleLowerCase('tr-TR');
          return tableName.includes(query) || fullName.includes(query) || description.includes(query);
        });
      }

      if (!venueMatch && !notesMatch && !guestMatch) return false;
    }

    // 2. Mekân Filtresi
    if (filterVenue && gig.VenueName !== filterVenue) {
      return false;
    }

    // 3. Tarih Aralığı Filtresi
    const gigDateStr = (gig.GigDate || '').slice(0, 10);
    if (filterStartDate && gigDateStr < filterStartDate) return false;
    if (filterEndDate && gigDateStr > filterEndDate) return false;

    return true;
  }).sort((a, b) => {
    let comp = 0;
    if (sortConfig.key === 'GigDate') {
      const timeA = new Date(a.GigDate).getTime() || 0;
      const timeB = new Date(b.GigDate).getTime() || 0;
      comp = timeA - timeB;
    } else if (sortConfig.key === 'VenueName') {
      const aVal = (a.VenueName || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.VenueName || '').toLocaleLowerCase('tr-TR');
      comp = aVal.localeCompare(bVal, 'tr');
    } else if (sortConfig.key === 'GuestCount') {
      const aGuests = a.Guests ? a.Guests.reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0) : 0;
      const bGuests = b.Guests ? b.Guests.reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0) : 0;
      comp = aGuests - bGuests;
    }
    return sortConfig.direction === 'asc' ? comp : -comp;
  });

  // --- Averages & Statistics Formatting ---
  const formatAvg = (val) => {
    if (val === undefined || val === null || isNaN(val)) return '0';
    const rounded = Math.round(val * 10) / 10;
    return Number.isInteger(rounded)
      ? rounded.toString()
      : rounded.toLocaleString('tr-TR', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  };

  const gigStats = useMemo(() => {
    const gigCount = filteredGigs.length;
    if (gigCount === 0) {
      return {
        gigCount: 0,
        avgSongGigsCount: 0,
        avgGuestGigsCount: 0,
        totalSongs: 0,
        totalPlayed: 0,
        totalGuests: 0,
        totalRegisteredGuests: 0,
        totalUnregisteredGuests: 0,
        avgSongs: 0,
        avgPlayed: 0,
        avgGuests: 0,
        avgRegisteredGuests: 0,
        avgUnregisteredGuests: 0,
        uniquePlayedSongs: 0,
        uniqueTotalSongs: 0,
        uniqueRegisteredGuests: 0
      };
    }

    let totalSongs = 0;
    let totalPlayed = 0;
    let totalGuests = 0;
    let totalRegisteredGuests = 0;

    let avgSongGigsCount = 0;
    let avgTotalSongs = 0;
    let avgTotalPlayed = 0;

    let avgGuestGigsCount = 0;
    let avgTotalGuests = 0;
    let avgTotalRegisteredGuests = 0;

    const uniquePlayedSongKeys = new Set();
    const uniqueTotalSongKeys = new Set();
    const uniqueRegisteredGuestIds = new Set();

    filteredGigs.forEach(gig => {
      // 1. Şarkı Hesaplamaları
      let gigSongsCount = 0;
      let gigPlayedCount = 0;
      if (gig.Songs && Array.isArray(gig.Songs)) {
        gigSongsCount = gig.Songs.length;
        totalSongs += gigSongsCount;
        gig.Songs.forEach(s => {
          const isPlayed = Boolean(Number(s.IsPlayed) || s.IsPlayed === true);
          if (isPlayed) {
            gigPlayedCount += 1;
          }

          const songId = s.SongID ? Number(s.SongID) : 0;
          const songTitle = (s.SongTitle || (songId ? songs.find(x => x.SongID === songId)?.SongTitle : '') || '').trim();
          if (songTitle === '...') return; // Repertuvar ara mola sembolünü şarkı sayımından muaf tut

          const songKey = songId > 0 ? `id_${songId}` : (songTitle ? `title_${songTitle.toLocaleLowerCase('tr-TR')}` : null);
          if (songKey) {
            uniqueTotalSongKeys.add(songKey);
            if (isPlayed) {
              uniquePlayedSongKeys.add(songKey);
            }
          }
        });
        totalPlayed += gigPlayedCount;
      }

      if (!gig.ExcludeSongsFromAvg) {
        avgSongGigsCount += 1;
        avgTotalSongs += gigSongsCount;
        avgTotalPlayed += gigPlayedCount;
      }

      // 2. Misafir Hesaplamaları
      let gigGuestsCount = 0;
      let gigRegisteredCount = 0;
      if (gig.Guests && Array.isArray(gig.Guests)) {
        gig.Guests.forEach(g => {
          const count = Number(g.GuestCount) || 1;
          gigGuestsCount += count;
          const isRegistered = !Number(g.IsAnonymous) && Boolean(g.GuestID);
          if (isRegistered) {
            gigRegisteredCount += count;
            uniqueRegisteredGuestIds.add(Number(g.GuestID));
          }
        });
        totalGuests += gigGuestsCount;
        totalRegisteredGuests += gigRegisteredCount;
      }

      if (!gig.ExcludeGuestsFromAvg) {
        avgGuestGigsCount += 1;
        avgTotalGuests += gigGuestsCount;
        avgTotalRegisteredGuests += gigRegisteredCount;
      }
    });

    const totalUnregisteredGuests = totalGuests - totalRegisteredGuests;
    const avgTotalUnregisteredGuests = avgTotalGuests - avgTotalRegisteredGuests;

    return {
      gigCount,
      avgSongGigsCount,
      avgGuestGigsCount,
      totalSongs,
      totalPlayed,
      totalGuests,
      totalRegisteredGuests,
      totalUnregisteredGuests,
      avgSongs: avgSongGigsCount > 0 ? avgTotalSongs / avgSongGigsCount : 0,
      avgPlayed: avgSongGigsCount > 0 ? avgTotalPlayed / avgSongGigsCount : 0,
      avgGuests: avgGuestGigsCount > 0 ? avgTotalGuests / avgGuestGigsCount : 0,
      avgRegisteredGuests: avgGuestGigsCount > 0 ? avgTotalRegisteredGuests / avgGuestGigsCount : 0,
      avgUnregisteredGuests: avgGuestGigsCount > 0 ? avgTotalUnregisteredGuests / avgGuestGigsCount : 0,
      uniquePlayedSongs: uniquePlayedSongKeys.size,
      uniqueTotalSongs: uniqueTotalSongKeys.size,
      uniqueRegisteredGuests: uniqueRegisteredGuestIds.size
    };
  }, [filteredGigs, songs]);

  // Unique venues list for dropdown filter
  const uniqueVenues = Array.from(new Set(gigs.map(g => g.VenueName).filter(Boolean))).sort((a, b) =>
    a.toLocaleLowerCase('tr-TR').localeCompare(b.toLocaleLowerCase('tr-TR'), 'tr')
  );

  // Derived list of unique tables
  const existingTables = Array.from(
    new Set(formData.Guests.map(g => (g.TableName || '').trim()).filter(Boolean))
  );
  if (existingTables.length === 0) {
    existingTables.push('Masa 1');
  }
  if (selectedTargetTable && !existingTables.includes(selectedTargetTable)) {
    existingTables.push(selectedTargetTable);
  }

  // Grouping guests inside the editor by table
  const guestsByTable = {};
  formData.Guests.forEach((gEntry, index) => {
    const guestObj = guests.find(g => g.GuestID === gEntry.GuestID);
    const tName = gEntry.TableName || 'Masasız';
    if (!guestsByTable[tName]) guestsByTable[tName] = [];
    let displayName = gEntry.FullName;
    if (guestObj) {
      displayName = guestObj.FullName;
    } else if (!displayName || displayName === 'Misafir') {
      displayName = (Number(gEntry.GuestCount || 1) > 1) ? 'Tanımsız Grup' : 'Tanımsız Kişi';
    }
    guestsByTable[tName].push({
      ...gEntry,
      _idx: index,
      FullName: displayName
    });
  });

  const formatLiveGigDate = (dateStr) => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const datePart = d.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
    const dayName = d.toLocaleDateString('tr-TR', { weekday: 'long' });
    return `${datePart}, ${dayName}`;
  };

  return (
    <section id="gigs" className="tab-content active">
      {/* HEADER CONTROLS */}
      <div className="section-header">
        <h2>Sahnelerim ({filteredGigs.length})</h2>
        <button className="btn btn-primary" onClick={handleCreateNew}>+ Yeni Sahne</button>
      </div>

      {/* FILTER PANEL */}
      <div className="filters-panel">
        <div className="filter-group-row">
          <div className="filter-item search-box">
            <label>Serbest Arama</label>
            <input
              type="text"
              placeholder="Mekân veya notlar..."
              value={filterSearch}
              onChange={e => setFilterSearch(e.target.value)}
            />
          </div>
          <div className="filter-item">
            <label>Mekân</label>
            <select value={filterVenue} onChange={e => setFilterVenue(e.target.value)}>
              <option value="">Tüm Mekânlar</option>
              {uniqueVenues.map(venueName => (
                <option key={venueName} value={venueName}>{venueName}</option>
              ))}
            </select>
          </div>
          <div className="filter-item">
            <label>Başlangıç Tarihi</label>
            <input
              type="date"
              value={filterStartDate}
              onChange={e => setFilterStartDate(e.target.value)}
            />
          </div>
          <div className="filter-item">
            <label>Bitiş Tarihi</label>
            <input
              type="date"
              value={filterEndDate}
              onChange={e => setFilterEndDate(e.target.value)}
            />
          </div>
          <div className="filter-item filter-actions">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                const now = new Date();
                const past = new Date();
                past.setMonth(past.getMonth() - 1);
                const formatYMD = d => {
                  const y = d.getFullYear();
                  const m = String(d.getMonth() + 1).padStart(2, '0');
                  const day = String(d.getDate()).padStart(2, '0');
                  return `${y}-${m}-${day}`;
                };
                setFilterStartDate(formatYMD(past));
                setFilterEndDate(formatYMD(now));
              }}
              title="Son 1 aydaki sahneleri filtrele"
            >
              Son 1 Ay
            </button>
            <button className="btn btn-outline btn-sm" onClick={() => {
              setFilterSearch('');
              setFilterVenue('');
              setFilterStartDate('');
              setFilterEndDate('');
            }}>Temizle</button>
          </div>
        </div>
      </div>

      {/* GIGS LIST TABLE */}
      <div className="table-wrapper">
        <table>
          <thead>
            <tr>
              <th onClick={() => handleSort('GigDate')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                Tarih {sortConfig.key === 'GigDate' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}
              </th>
              <th onClick={() => handleSort('VenueName')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                Mekân {sortConfig.key === 'VenueName' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}
              </th>
              <th style={{ textAlign: 'center' }}>Şarkı Sayısı</th>
              <th onClick={() => handleSort('GuestCount')} style={{ textAlign: 'center', cursor: 'pointer', userSelect: 'none' }}>
                MİSAFİRLERİM {sortConfig.key === 'GuestCount' ? (sortConfig.direction === 'asc' ? '▲' : '▼') : '↕'}
              </th>
              <th style={{ width: '240px', textAlign: 'right' }}>İşlemler</th>
            </tr>
          </thead>
          <tbody>
            {filteredGigs.map(gig => {
              const formattedDate = new Date(gig.GigDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
              const songsCount = gig.Songs ? gig.Songs.length : 0;
              const playedCount = gig.Songs ? gig.Songs.filter(s => s.IsPlayed).length : 0;
              const guestsCount = gig.Guests ? gig.Guests.reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0) : 0;
              const registeredGuestsCount = gig.Guests ? gig.Guests.filter(g => !Number(g.IsAnonymous)).reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0) : 0;
              const unregisteredGuestsCount = guestsCount - registeredGuestsCount;
              const photosList = Array.isArray(gig.Photos)
                ? gig.Photos
                : (typeof gig.Photos === 'string' && gig.Photos.trim().length > 0 && gig.Photos !== '[]'
                  ? (() => { try { return JSON.parse(gig.Photos); } catch (e) { return [gig.Photos]; } })()
                  : []);
              const photoCount = photosList.length;

              const videosList = Array.isArray(gig.Videos)
                ? gig.Videos
                : (typeof gig.Videos === 'string' && gig.Videos.trim().length > 0 && gig.Videos !== '[]'
                  ? (() => { try { return JSON.parse(gig.Videos); } catch (e) { return [gig.Videos]; } })()
                  : []);
              const linkCount = videosList.length;

              return (
                <tr key={gig.GigID}>
                  <td data-label="Tarih">{formattedDate}</td>
                  <td data-label="Mekân">{gig.VenueName} ({gig.CityName || '-'})</td>
                  <td
                    data-label="Şarkı Sayısı"
                    style={{ textAlign: 'center', color: gig.ExcludeSongsFromAvg ? '#b5835a' : undefined }}
                    title={gig.ExcludeSongsFromAvg ? 'Ortalama Dışı (Şarkı)' : undefined}
                  >
                    <span style={{ fontWeight: '600' }}>{playedCount}</span> / {songsCount}
                  </td>
                  <td
                    data-label="Misafir Sayısı"
                    style={{ textAlign: 'center', color: gig.ExcludeGuestsFromAvg ? '#b5835a' : undefined }}
                    title={gig.ExcludeGuestsFromAvg ? 'Ortalama Dışı (Misafir)' : undefined}
                  >
                    {guestsCount > 0 ? <><span style={{ fontWeight: 'bold' }}>{guestsCount}</span> ({registeredGuestsCount}/{unregisteredGuestsCount})</> : '0'}
                  </td>
                  <td data-label="İşlemler">
                    <div className="action-btns gig-action-btns">
                      {/* Linkler İkonu */}
                      <button
                        type="button"
                        className="btn btn-sm gig-icon-btn"
                        style={{
                          background: 'rgba(14, 165, 233, 0.12)',
                          color: '#0284c7',
                          border: '1px solid rgba(14, 165, 233, 0.4)'
                        }}
                        onClick={() => setLinksModalGig(gig)}
                        title={`Sahne Linkleri (${linkCount})`}
                      >
                        <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>🔗</span>
                        <span
                          className="gig-icon-badge"
                          style={{ background: linkCount > 0 ? '#0284c7' : '#94a3b8' }}
                        >
                          {linkCount}
                        </span>
                      </button>

                      {/* Fotoğraflar İkonu */}
                      <button
                        type="button"
                        className="btn btn-sm gig-icon-btn"
                        style={{
                          background: 'rgba(168, 85, 247, 0.12)',
                          color: '#9333ea',
                          border: '1px solid rgba(168, 85, 247, 0.4)'
                        }}
                        onClick={() => {
                          setPhotosModalGig(gig);
                          setPreviewPhotoIndex(photoCount > 0 ? 0 : null);
                        }}
                        title={`Sahne Fotoğrafları (${photoCount})`}
                      >
                        <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>📷</span>
                        <span
                          className="gig-icon-badge"
                          style={{ background: photoCount > 0 ? '#9333ea' : '#94a3b8' }}
                        >
                          {photoCount}
                        </span>
                      </button>

                      {/* Notlar İkonu */}
                      {String(gig.Notes || '').trim().length > 0 && (
                        <button
                          type="button"
                          className="btn btn-sm gig-icon-btn"
                          style={{
                            background: 'rgba(245, 158, 11, 0.15)',
                            color: '#d97706',
                            border: '1px solid rgba(245, 158, 11, 0.35)'
                          }}
                          onClick={() => setNoteModalGig(gig)}
                          title={gig.Notes}
                        >
                          <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>📝</span>
                        </button>
                      )}

                      {/* Sahnem Butonu (Yeşil, sadece mikrofon) */}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline btn-added-style gig-icon-btn"
                        onClick={() => startLiveMode(gig)}
                        title="Sahnem (Canlı Mod)"
                      >
                        <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>🎤</span>
                      </button>

                      {/* Düzenle Butonu (Kalem) */}
                      <button
                        type="button"
                        className="btn btn-sm btn-outline gig-icon-btn"
                        onClick={() => handleEdit(gig)}
                        title="Düzenle"
                      >
                        <span style={{ fontSize: '1rem', lineHeight: 1 }}>✏️</span>
                      </button>

                      {/* Sil Butonu (Çöp Kutusu) */}
                      <button
                        type="button"
                        className="btn btn-sm btn-danger gig-icon-btn"
                        onClick={() => handleDelete(gig.GigID)}
                        title="Sil"
                      >
                        <span style={{ fontSize: '1rem', lineHeight: 1 }}>🗑️</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {filteredGigs.length === 0 && (
              <tr><td colSpan="5" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
            )}
          </tbody>
          {filteredGigs.length > 0 && (
            <tfoot>
              {/* 1. TOPLAMLAR SATIRI */}
              <tr className="table-summary-row table-summary-total">
                <td data-label="Özet">
                  <span className="summary-badge summary-badge--total">TOPLAM</span>
                </td>
                <td data-label="Kapsam">
                  <span className="summary-subtext">{filteredGigs.length} Sahne</span>
                </td>
                <td data-label="Toplam Şarkı" style={{ textAlign: 'center' }} title={`Toplam Söylenen/Çalınan: ${gigStats.totalPlayed} / Toplam Liste: ${gigStats.totalSongs}`}>
                  <span style={{ fontWeight: '700' }}>{gigStats.totalPlayed}</span> / {gigStats.totalSongs}
                </td>
                <td data-label="Toplam Misafir" style={{ textAlign: 'center' }} title={`Toplam Misafir: ${gigStats.totalGuests} (Kayıtlı: ${gigStats.totalRegisteredGuests} / Kayıtsız: ${gigStats.totalUnregisteredGuests})`}>
                  <span style={{ fontWeight: '700' }}>{gigStats.totalGuests}</span> ({gigStats.totalRegisteredGuests}/{gigStats.totalUnregisteredGuests})
                </td>
                <td className="table-summary-actions-cell" style={{ textAlign: 'right' }}>
                  <span style={{ color: 'var(--text-faint)' }}>—</span>
                </td>
              </tr>

              {/* 2. AVERAJLAR SATIRI */}
              <tr className="table-summary-row table-summary-avg">
                <td data-label="Özet">
                  <span className="summary-badge summary-badge--avg">ORTALAMA</span>
                </td>
                <td data-label="Kapsam">
                  <span className="summary-subtext">Sahne Başına</span>
                </td>
                <td data-label="Ort. Şarkı" style={{ textAlign: 'center' }} title={`Ortalama Çalınan: ${formatAvg(gigStats.avgPlayed)} / Ortalama Liste: ${formatAvg(gigStats.avgSongs)} (${gigStats.avgSongGigsCount} sahne)`}>
                  <span style={{ fontWeight: '700' }}>{formatAvg(gigStats.avgPlayed)}</span> / {formatAvg(gigStats.avgSongs)}
                </td>
                <td data-label="Ort. Misafir" style={{ textAlign: 'center' }} title={`Ortalama Misafir: ${formatAvg(gigStats.avgGuests)} (${gigStats.avgGuestGigsCount} sahne - Kayıtlı: ${formatAvg(gigStats.avgRegisteredGuests)} / Kayıtsız: ${formatAvg(gigStats.avgUnregisteredGuests)})`}>
                  <span style={{ fontWeight: '700' }}>{formatAvg(gigStats.avgGuests)}</span> ({formatAvg(gigStats.avgRegisteredGuests)}/{formatAvg(gigStats.avgUnregisteredGuests)})
                </td>
                <td className="table-summary-actions-cell" style={{ textAlign: 'right' }}>
                  <span style={{ color: 'var(--text-faint)' }}>—</span>
                </td>
              </tr>

              {/* 3. FARKLI ADETLER SATIRI */}
              <tr className="table-summary-row table-summary-unique">
                <td data-label="Özet">
                  <span className="summary-badge summary-badge--unique">FARKLILAR</span>
                </td>
                <td data-label="Kapsam">
                  <span className="summary-subtext">Tekil Kayıtlar</span>
                </td>
                <td data-label="Farklı Şarkı" style={{ textAlign: 'center' }} title={`Farklı Çalınan Şarkı: ${gigStats.uniquePlayedSongs} / Farklı Repertuvar: ${gigStats.uniqueTotalSongs}`}>
                  <span style={{ fontWeight: '700' }}>{gigStats.uniquePlayedSongs}</span> / {gigStats.uniqueTotalSongs}
                </td>
                <td data-label="Farklı Misafir" style={{ textAlign: 'center' }} title={`Ağırlanan Farklı (Kayıtlı) Misafir: ${gigStats.uniqueRegisteredGuests}`}>
                  <span style={{ fontWeight: '700' }}>{gigStats.uniqueRegisteredGuests}</span> (Kayıtlı)
                </td>
                <td className="table-summary-actions-cell" style={{ textAlign: 'right' }}>
                  <span style={{ color: 'var(--text-faint)' }}>—</span>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* EDITOR GIG MODAL */}
      {isModalOpen && createPortal(
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '1000px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <h2>{editingGig ? 'Sahne Gecesi Düzenle' : 'Yeni Sahne Gecesi Ekle'}</h2>
              <button type="button" className="close-btn" onClick={handleCloseGigModal}>&times;</button>
            </div>
            <form onSubmit={handleSave}>
              <div className="filter-group-row" style={{ display: 'grid', gridTemplateColumns: '270px 1fr 150px', gap: '1.25rem', marginBottom: '1.25rem', alignItems: 'stretch' }}>
                {/* SOL TARAF: Sahne Alınan Mekân ve Sahne Tarihi */}
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                  <div className="form-group" style={{ margin: 0 }}>
                    <label>Sahne Alınan Mekân</label>
                    <select
                      value={formData.VenueID}
                      onChange={e => setFormData({ ...formData, VenueID: e.target.value })}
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
                      <option value="">Mekân Seçin...</option>
                      {store.venues.map(v => (
                        <option key={v.VenueID} value={v.VenueID}>
                          {v.VenueName} ({v.CityName})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="form-group" style={{ margin: 0 }}>
                    <label>Sahne Tarihi</label>
                    <div style={{ position: 'relative', width: '100%' }}>
                      <input
                        type="text"
                        readOnly
                        value={formatGigDateWithDay(formData.GigDate)}
                        onClick={() => gigDateInputRef.current?.showPicker ? gigDateInputRef.current.showPicker() : gigDateInputRef.current?.focus()}
                        style={{
                          width: '100%',
                          padding: '0.75rem 2.5rem 0.75rem 1rem',
                          border: '1px solid var(--border-strong)',
                          borderRadius: '10px',
                          backgroundColor: 'var(--surface)',
                          color: 'var(--text)',
                          cursor: 'pointer',
                          fontWeight: '500',
                          fontSize: '0.95rem'
                        }}
                      />
                      <input
                        type="date"
                        ref={gigDateInputRef}
                        value={formData.GigDate}
                        onChange={e => setFormData({ ...formData, GigDate: e.target.value })}
                        style={{
                          position: 'absolute',
                          top: 0,
                          left: 0,
                          width: '100%',
                          height: '100%',
                          opacity: 0,
                          cursor: 'pointer',
                          zIndex: 1
                        }}
                        required
                      />
                      <span style={{ position: 'absolute', right: '0.85rem', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', fontSize: '1.1rem', color: 'var(--text-muted)' }}>
                        📅
                      </span>
                    </div>
                  </div>
                </div>

                {/* ORTA: Sahneye Dair Notlar (Sola yaklaştırıldı) */}
                <div className="form-group" style={{ margin: 0, height: '100%', display: 'flex', flexDirection: 'column' }}>
                  <label>Sahneye Dair Notlar</label>
                  <textarea
                    value={formData.Notes}
                    onChange={e => setFormData({ ...formData, Notes: e.target.value })}
                    placeholder="Sahneye dair notlar, gözlemler, atmosfer..."
                    style={{ fontSize: '0.85rem', flex: 1, minHeight: '125px', resize: 'vertical' }}
                  />
                </div>

                {/* SAĞ TARAF: Akor Export, Next Week ve Davet Adayları Butonları */}
                <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: '0.5rem', paddingTop: '1.25rem' }}>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleExportChords}
                    disabled={isExportingChords}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem',
                      height: '38px',
                      fontWeight: 700,
                      fontSize: '0.83rem',
                      borderRadius: '8px',
                      whiteSpace: 'nowrap',
                      opacity: isExportingChords ? 0.7 : 1,
                      cursor: isExportingChords ? 'wait' : 'pointer'
                    }}
                    title="Şarkı listesindeki akorları C:\FLY_rep klasörüne JPG olarak export et"
                  >
                    {isExportingChords ? '⏳ Aktarılıyor...' : '📤 Akor Export'}
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={handleNextWeek}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.4rem',
                      height: '38px',
                      fontWeight: 700,
                      fontSize: '0.83rem',
                      borderRadius: '8px',
                      whiteSpace: 'nowrap'
                    }}
                    title="Next Week"
                  >
                    ⏭️ Next Week
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setIsInviteCandidatesOpen(true)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: '0.35rem',
                      height: '38px',
                      fontWeight: 700,
                      fontSize: '0.81rem',
                      borderRadius: '8px',
                      whiteSpace: 'nowrap',
                      background: gigInviteCandidates.totalUniqueCount > 0 ? 'rgba(245, 158, 11, 0.14)' : undefined,
                      borderColor: gigInviteCandidates.totalUniqueCount > 0 ? 'rgba(217, 119, 6, 0.55)' : undefined,
                      color: gigInviteCandidates.totalUniqueCount > 0 ? '#b45309' : undefined
                    }}
                    title="Bu sahnenin tarihine, şehrine ve beğeni durumuna göre davet edebileceğiniz misafirleri gör"
                  >
                    📣 Davet ({gigInviteCandidates.totalUniqueCount})
                  </button>
                </div>
              </div>

              {/* TABS CONTAINER FOR SONGS AND GUESTS IN MODAL */}
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1fr)', gap: '1.5rem', marginTop: '1.5rem' }}>

                {/* SONGS SECTION */}
                {(() => {
                  const allSongs = formData.Songs || [];
                  const repSongs = allSongs.filter(s => Number(s.IsRequest) !== 1);
                  const reqSongs = allSongs.filter(s => Number(s.IsRequest) === 1);

                  const repTotal = repSongs.length;
                  const repPlayed = repSongs.filter(s => s.IsPlayed).length;
                  const repRemaining = Math.max(0, repTotal - repPlayed);

                  const reqTotal = reqSongs.length;
                  const reqPlayed = reqSongs.filter(s => s.IsPlayed).length;
                  const reqRemaining = Math.max(0, reqTotal - reqPlayed);

                  const grandTotal = allSongs.length;
                  const grandPlayed = allSongs.filter(s => s.IsPlayed).length;
                  const grandRemaining = Math.max(0, grandTotal - grandPlayed);

                  return (
                    <div style={{ borderRight: '1px solid var(--border)', paddingRight: '1.5rem', minWidth: 0, overflow: 'hidden' }}>
                      {/* Header and Live Stats Row */}
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '0.75rem', marginBottom: '0.75rem' }}>
                        {/* Left Side: Title and Shortened Search Box */}
                        <div style={{ flex: '1 1 52%', minWidth: 0 }}>
                          <h3 style={{ margin: '0 0 0.4rem 0', color: 'var(--text-main)', fontSize: '1rem', fontWeight: 800 }}>
                            🎵 Şarkı Listesi ({formData.Songs.length})
                          </h3>

                          {/* Add song dropdown search with custom insert order input */}
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', margin: 0 }}>
                            <input
                              type="text"
                              inputMode="numeric"
                              pattern="[0-9]*"
                              placeholder="No"
                              title="Şarkı No (Boşsa en sona eklenir)"
                              value={songInsertOrder}
                              onChange={e => setSongInsertOrder(e.target.value.replace(/[^0-9]/g, ''))}
                              style={{
                                width: '42px',
                                minWidth: '42px',
                                margin: 0,
                                padding: '0.45rem 0.25rem',
                                fontSize: '0.82rem',
                                textAlign: 'center',
                                fontWeight: 700,
                                borderRadius: '6px'
                              }}
                            />
                            <div className="form-group" style={{ position: 'relative', margin: 0, flex: 1, minWidth: 0 }}>
                              <input
                                type="text"
                                placeholder="Şarkı ara ve listeye ekle..."
                                value={songSearchText}
                                onChange={e => setSongSearchText(e.target.value)}
                                style={{ width: '100%', margin: 0, padding: '0.45rem 0.65rem', fontSize: '0.82rem' }}
                              />
                              {songSearchText.trim() && (
                                <div className="listbox-container" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 10, background: 'var(--bg-card, #ffffff)', border: '1px solid var(--border)', borderRadius: '8px', maxHeight: '280px', overflowY: 'auto', boxShadow: '0 4px 6px -1px rgba(0,0,0,0.1)' }}>
                                  {songs
                                    .filter(s => {
                                      const query = songSearchText.toLocaleLowerCase('tr-TR');
                                      const titleMatch = s.SongTitle && s.SongTitle.toLocaleLowerCase('tr-TR').includes(query);
                                      const artistMatch = s.ArtistNames && s.ArtistNames.toLocaleLowerCase('tr-TR').includes(query);
                                      return titleMatch || artistMatch;
                                    })
                                    .map(s => {
                                      const hasChord = Boolean(s.ChordImagePath && s.ChordImagePath.trim());
                                      return (
                                        <div
                                          key={s.SongID}
                                          onClick={() => addSongToGig(s)}
                                          style={{
                                            padding: '0.5rem 0.75rem',
                                            cursor: 'pointer',
                                            borderBottom: '1px solid var(--border-soft)',
                                            fontSize: '0.85rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'space-between',
                                            gap: '0.5rem'
                                          }}
                                          className="autocomplete-item-hover"
                                        >
                                          <div style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                            <span style={{ fontWeight: !hasChord ? 700 : 'normal', color: !hasChord ? '#dc2626' : 'inherit' }}>
                                              {s.SongTitle}
                                            </span>
                                            {s.ArtistNames && (
                                              <span style={{ opacity: 0.75, fontSize: '0.78rem', marginLeft: '6px', color: !hasChord ? '#ef4444' : 'var(--text-muted)' }}>
                                                ({s.ArtistNames})
                                              </span>
                                            )}
                                          </div>
                                          {!hasChord && (
                                            <span className="live-no-chord-badge">Akor Yok</span>
                                          )}
                                        </div>
                                      );
                                    })
                                  }
                                </div>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Right Side: Live Statistics (Repertuvar, İstekler, Toplam) */}
                        <div style={{ flex: '0 0 auto', display: 'flex', flexDirection: 'column', gap: '3px', textAlign: 'right', paddingTop: '2px' }}>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-main)', fontWeight: 500 }}>
                            Repertuvar ({repPlayed}/{repTotal}) - kalan {repRemaining}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-main)', fontWeight: 500 }}>
                            İstekler ({reqPlayed}/{reqTotal}) - kalan {reqRemaining}
                          </div>
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-main)', fontWeight: 600 }}>
                            Toplam ({grandPlayed}/{grandTotal}) - kalan {grandRemaining}
                          </div>
                        </div>
                      </div>

                      {/* List of gig songs: Misafirler listesinin sonuna kadar uzatıldı */}
                      <div style={{ height: '465px', maxHeight: '465px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px', padding: '0.5rem' }}>
                        {formData.Songs.map((gSong, idx) => {
                          const songObj = songs.find(s => s.SongID === gSong.SongID);
                          if (!songObj) return null;
                          const isPlayed = Boolean(gSong.IsPlayed);
                          const hasChord = Boolean((songObj.ChordImagePath && songObj.ChordImagePath.trim()) || (gSong.ChordImagePath && gSong.ChordImagePath.trim()));
                          return (
                            <div key={gSong._uid || `${gSong.SongID}_${idx}_${gSong.SortOrder}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.4rem 0.5rem', borderBottom: '1px solid var(--border)', fontSize: '0.85rem', background: isPlayed ? 'rgba(16, 185, 129, 0.06)' : 'transparent', gap: '0.5rem' }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flex: 1, minWidth: 0, overflow: 'hidden' }}>
                                <span style={{ fontWeight: 'bold', color: 'var(--text-muted)', width: '22px', flexShrink: 0 }}>{gSong.SortOrder}.</span>
                                {Number(gSong.IsRequest) === 1 && (
                                  <span style={{ fontSize: '0.68rem', padding: '1px 5px', borderRadius: '4px', background: 'rgba(56, 189, 248, 0.15)', color: '#0284c7', fontWeight: 700, flexShrink: 0 }}>İstek</span>
                                )}
                                <span style={{
                                  textOverflow: 'ellipsis',
                                  overflow: 'hidden',
                                  whiteSpace: 'nowrap',
                                  textDecoration: isPlayed ? 'line-through' : 'none',
                                  color: isPlayed ? 'var(--text-muted)' : (!hasChord ? '#dc2626' : 'inherit'),
                                  fontWeight: !hasChord && !isPlayed ? 700 : 'normal',
                                  flex: 1,
                                  minWidth: 0
                                }} title={songObj.SongTitle}>
                                  {songObj.SongTitle}
                                  {songObj.ArtistNames && songObj.ArtistNames !== '-' && (
                                    <span style={{ opacity: 0.75, fontSize: '0.75rem', marginLeft: '6px', color: !hasChord && !isPlayed ? '#ef4444' : 'var(--text-muted)' }}>
                                      ({songObj.ArtistNames})
                                    </span>
                                  )}
                                </span>
                                {!hasChord && (
                                  <span className="live-no-chord-tag" style={{ fontSize: '0.65rem', padding: '1px 5px', flexShrink: 0 }}>Akor Yok</span>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  onClick={() => toggleGigModalSongPlayedByIndex(idx)}
                                  style={{
                                    width: '24px',
                                    height: '24px',
                                    minWidth: '24px',
                                    padding: 0,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    fontSize: '0.82rem',
                                    fontWeight: 800,
                                    borderRadius: '50%',
                                    border: '1px solid',
                                    borderColor: isPlayed ? '#10b981' : 'var(--border)',
                                    background: isPlayed ? '#10b981' : 'transparent',
                                    color: isPlayed ? '#ffffff' : 'var(--text-muted)',
                                    cursor: 'pointer',
                                    flexShrink: 0
                                  }}
                                  title={isPlayed ? "Çalınmadı olarak işaretle" : "Çalındı olarak işaretle"}
                                >
                                  {isPlayed ? '✓' : '◯'}
                                </button>
                                {/* Sequence shift input */}
                                <input
                                  type="text"
                                  inputMode="numeric"
                                  pattern="[0-9]*"
                                  value={gSong.SortOrder}
                                  onChange={e => {
                                    const val = e.target.value.replace(/[^0-9]/g, '');
                                    if (val) moveSongToOrder(idx, val);
                                  }}
                                  style={{
                                    width: '28px',
                                    padding: '2px 0',
                                    textAlign: 'center',
                                    fontSize: '0.8rem',
                                    height: '24px',
                                    margin: 0,
                                    borderRadius: '4px',
                                    border: '1px solid var(--border)',
                                    flexShrink: 0
                                  }}
                                  title="Sıra Numarası"
                                />
                                <button type="button" className="btn btn-outline" style={{ padding: '2px 5px', fontSize: '0.72rem', height: '24px', flexShrink: 0 }} onClick={() => swapSongs(idx, idx - 1)} disabled={idx === 0}>▲</button>
                                <button type="button" className="btn btn-outline" style={{ padding: '2px 5px', fontSize: '0.72rem', height: '24px', flexShrink: 0 }} onClick={() => swapSongs(idx, idx + 1)} disabled={idx === formData.Songs.length - 1}>▼</button>
                                <button type="button" className="btn btn-sm btn-danger" style={{ padding: '2px 6px', fontSize: '0.75rem', height: '24px', borderRadius: '4px', flexShrink: 0 }} onClick={() => removeSongFromGigByIndex(idx)}>&times;</button>
                              </div>
                            </div>
                          );
                        })}
                        {formData.Songs.length === 0 && (
                          <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>Henüz şarkı eklenmedi.</div>
                        )}
                      </div>
                    </div>
                  );
                })()}

                {/* GUESTS SECTION */}
                <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem', flexWrap: 'wrap', gap: '0.4rem' }}>
                    <h3 style={{ margin: 0, color: 'var(--text-main)', fontSize: '1rem' }}>
                      {(() => {
                        const totalG = formData.Guests.reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0);
                        const regG = formData.Guests.filter(g => !Number(g.IsAnonymous)).reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0);
                        const unregG = totalG - regG;
                        return `👥 Misafirler ${totalG > 0 ? `(${totalG}) - (${regG}/${unregG})` : '(0)'}`;
                      })()}
                    </h3>
                    <div style={{ display: 'flex', gap: '0.35rem' }}>
                      <button type="button" className="btn btn-sm btn-outline" onClick={addAnonymousGuestPerson} style={{ fontSize: '0.75rem', padding: '2px 8px', height: '24px', lineHeight: 1, whiteSpace: 'nowrap' }}>➕ Kişi</button>
                      <button type="button" className="btn btn-sm btn-outline" onClick={addAnonymousGuestGroup} style={{ fontSize: '0.75rem', padding: '2px 8px', height: '24px', lineHeight: 1, whiteSpace: 'nowrap' }}>➕ Grup</button>
                    </div>
                  </div>

                  {/* ACTIVE / TARGET TABLE SELECTOR BAR */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.5rem', background: '#f1f5f9', padding: '0.35rem 0.55rem', borderRadius: '6px', border: '1px solid var(--border-soft)' }}>
                    <span style={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap' }}>📍 Hedef Masa:</span>
                    <select
                      value={selectedTargetTable}
                      onChange={e => {
                        if (e.target.value === '__NEW__') {
                          handleAddNewTable();
                        } else {
                          setSelectedTargetTable(e.target.value);
                        }
                      }}
                      style={{ flex: 1, padding: '2px 6px', fontSize: '0.8rem', height: '24px', margin: 0, borderRadius: '4px', border: '1px solid #cbd5e1', fontWeight: 'bold', color: 'var(--primary)', background: '#ffffff' }}
                    >
                      {existingTables.map(t => (
                        <option key={t} value={t}>{t}</option>
                      ))}
                      <option value="__NEW__">➕ Yeni Masa Aç...</option>
                    </select>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline"
                      onClick={handleAddNewTable}
                      style={{ fontSize: '0.75rem', padding: '2px 6px', height: '24px', whiteSpace: 'nowrap' }}
                      title="Yeni Masa Oluştur"
                    >
                      ➕ Yeni Masa
                    </button>
                  </div>

                  <div className="form-group" style={{ position: 'relative', marginBottom: '0.5rem' }}>
                    <input
                      type="text"
                      placeholder={`Misafir ara ve [${selectedTargetTable}] masasına ekle...`}
                      value={guestSearchText}
                      onChange={e => setGuestSearchText(e.target.value)}
                    />
                    {guestSearchText.trim() && (
                      <div className="listbox-container" style={{ position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 20, background: 'white', border: '1px solid var(--border)', borderRadius: '8px', maxHeight: '400px', padding: '0.25rem', gap: 0, overflowY: 'auto', boxShadow: '0 8px 16px -2px rgba(0,0,0,0.15)' }}>
                        {guests
                          .filter(g => g.FullName.toLocaleLowerCase('tr-TR').includes(guestSearchText.toLocaleLowerCase('tr-TR')))
                          .map(g => (
                            <div
                              key={g.GuestID}
                              onClick={() => addGuestToGig(g)}
                              style={{ padding: '0.42rem 0.75rem', cursor: 'pointer', borderBottom: '1px solid var(--border-soft)', fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.5rem', flexShrink: 0 }}
                              className="autocomplete-item-hover"
                            >
                              {g.ProfilePicture ? (
                                <img src={g.ProfilePicture} alt={g.FullName} style={{ width: '24px', height: '24px', borderRadius: '50%', objectFit: 'cover', flexShrink: 0 }} />
                              ) : (
                                <span style={{ width: '24px', height: '24px', borderRadius: '50%', background: '#e2e8f0', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontSize: '0.7rem', flexShrink: 0 }}>👤</span>
                              )}
                              <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.FullName}</span>
                              {Number(g.LoyaltyLevel || 0) > 0 && (() => {
                                const lm = getLoyaltyMeta(g.LoyaltyLevel);
                                return (
                                  <span style={{ fontSize: '0.88rem', flexShrink: 0, lineHeight: 1 }} title={lm.label}>
                                    {lm.icon}
                                  </span>
                                );
                              })()}
                            </div>
                          ))
                        }
                      </div>
                    )}
                  </div>

                  {/* List of gig guests grouped by Table */}
                  <div style={{ height: '410px', maxHeight: '410px', overflowY: 'auto', border: '1px solid var(--border)', borderRadius: '8px', padding: '0.5rem' }}>
                    {Object.keys(guestsByTable).map((tName, tableIdx, tableArr) => {
                      const totalInGroup = guestsByTable[tName].reduce((sum, g) => sum + (Number(g.GuestCount) || 1), 0);
                      return (
                        <div key={tName} style={{ marginBottom: '0.75rem', border: '1px solid var(--border-soft)', borderRadius: '6px', padding: '0.5rem', background: '#f8fafc' }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '1px solid var(--border)', paddingBottom: '0.25rem', marginBottom: '0.4rem', flexWrap: 'wrap', gap: '0.3rem' }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem' }}>
                              <span style={{ fontWeight: 'bold', color: 'var(--text-muted)', fontSize: '0.78rem', minWidth: '16px' }}>{tableIdx + 1}.</span>
                              <input
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                value={tableIdx + 1}
                                onChange={e => {
                                  const val = e.target.value.replace(/[^0-9]/g, '');
                                  if (val) moveTableOrder(tableIdx, parseInt(val, 10) - 1);
                                }}
                                style={{
                                  width: '24px',
                                  height: '20px',
                                  padding: '0',
                                  textAlign: 'center',
                                  fontSize: '0.75rem',
                                  borderRadius: '4px',
                                  border: '1px solid var(--border)',
                                  background: '#ffffff',
                                  margin: 0
                                }}
                                title="Grup Sıra Numarası (Sırayı değiştirmek için numara yazabilirsiniz)"
                              />
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: '0 4px', fontSize: '0.65rem', height: '20px', minWidth: '19px', lineHeight: 1 }}
                                onClick={() => moveTableOrder(tableIdx, tableIdx - 1)}
                                disabled={tableIdx === 0}
                                title="Grubu Yukarı Taşı"
                              >
                                ▲
                              </button>
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: '0 4px', fontSize: '0.65rem', height: '20px', minWidth: '19px', lineHeight: 1 }}
                                onClick={() => moveTableOrder(tableIdx, tableIdx + 1)}
                                disabled={tableIdx === tableArr.length - 1}
                                title="Grubu Aşağı Taşı"
                              >
                                ▼
                              </button>
                              <span style={{ fontWeight: 'bold', fontSize: '0.85rem', color: 'var(--text-main)', marginLeft: '3px' }}>📍 {tName} ({totalInGroup})</span>
                              <button
                                type="button"
                                className="btn btn-outline"
                                style={{ padding: '1px 5px', fontSize: '0.7rem', height: '20px' }}
                                onClick={() => handleRenameTable(tName)}
                                title="Masa Adını Değiştir"
                              >
                                ✏️ Adlandır
                              </button>
                            </div>
                            <button
                              type="button"
                              className="btn btn-outline"
                              style={{ padding: '2px 6px', fontSize: '0.75rem', height: '22px' }}
                              onClick={() => makeSelectedGuestsRelated(tName)}
                              title="Seçilen misafirleri birbiriyle ilişkilendir"
                            >
                              🔗 İlişkilendir
                            </button>
                          </div>
                          {guestsByTable[tName].map((gEntry, gIdxInTable, tableGuests) => {
                            const isAnonymous = Boolean(gEntry.IsAnonymous || !gEntry.GuestID);
                            const isGroup = isAnonymous && (Number(gEntry.GuestCount || 1) > 1 || gEntry.FullName === 'Tanımsız Grup');
                            const targetGuest = guests.find(g => Number(g.GuestID || g.id) === Number(gEntry.GuestID));
                            const displayProfilePicture = targetGuest ? targetGuest.ProfilePicture : (gEntry.ProfilePicture || null);

                            return (
                              <div key={gEntry._idx} style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', padding: '0.35rem 0', borderBottom: '1px dashed #e2e8f0', fontSize: '0.85rem' }}>
                                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.35rem' }}>
                                  {isAnonymous ? (
                                    isGroup ? (
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                                        <span style={{ color: '#0284c7', fontWeight: 'bold', fontSize: '0.8rem', whiteSpace: 'nowrap' }}>👥 Tanımsız Grup</span>
                                        <input
                                          type="number"
                                          min="1"
                                          max="99"
                                          value={gEntry.GuestCount || 1}
                                          onChange={e => updateGuestCount(gEntry._idx, e.target.value)}
                                          style={{ width: '45px', padding: '1px 4px', fontSize: '0.78rem', height: '22px', margin: 0, textAlign: 'center' }}
                                          title="Kişi Sayısı"
                                        />
                                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Kişi</span>
                                      </div>
                                    ) : (
                                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                                        <span style={{ fontSize: '0.95rem', userSelect: 'none' }} title="Tanımsız Kişi">👤</span>
                                        <input
                                          type="text"
                                          value={gEntry.Description || ''}
                                          onChange={e => updateGuestDescription(gEntry._idx, e.target.value)}
                                          placeholder="Kişi ismi, tarif veya açıklama"
                                          style={{ flex: 1, minWidth: 0, padding: '2px 6px', fontSize: '0.78rem', height: '22px', margin: 0, border: '1px solid #cbd5e1', borderRadius: '4px', background: '#ffffff' }}
                                        />
                                      </div>
                                    )
                                  ) : (
                                    <div
                                      style={{
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: '0.4rem',
                                        flex: 1,
                                        minWidth: 0,
                                        userSelect: 'none',
                                        WebkitUserSelect: 'none',
                                        WebkitTouchCallout: 'none'
                                      }}
                                      onContextMenu={(e) => handleGigGuestContextMenu(e, gEntry.GuestID, tName)}
                                      onTouchStart={(e) => handleGigGuestTouchStart(e, gEntry.GuestID, tName)}
                                      onTouchMove={handleGigGuestTouchMove}
                                      onTouchEnd={handleGigGuestTouchEnd}
                                      onTouchCancel={handleGigGuestTouchEnd}
                                    >
                                      <input
                                        type="checkbox"
                                        checked={!!(selectedGroupGuests[tName] && selectedGroupGuests[tName].has(gEntry.GuestID))}
                                        onChange={() => toggleGroupGuestSelect(tName, gEntry.GuestID)}
                                        onTouchStart={(e) => e.stopPropagation()}
                                        style={{ margin: 0 }}
                                      />
                                      {displayProfilePicture && (
                                        <img
                                          src={displayProfilePicture}
                                          alt="Profil"
                                          style={{ width: '24px', height: '24px', borderRadius: '50%', objectFit: 'cover', cursor: 'pointer', flexShrink: 0 }}
                                          onClick={() => setFullscreenGuestProfilePic(displayProfilePicture)}
                                          onTouchStart={(e) => e.stopPropagation()}
                                          title="Büyük Görseli Aç"
                                        />
                                      )}
                                      <span
                                        onClick={() => {
                                          if (gigGuestLongPressTriggeredRef.current) {
                                            gigGuestLongPressTriggeredRef.current = false;
                                            return;
                                          }
                                          setGigRelatedMenu(null);
                                          pausedForGuestReturnRef.current = true;
                                          setIsModalOpen(false);
                                          const currentGigId = editingGig?.GigID || editingGig?.id || formData?.GigID || '__DRAFT__';
                                          const targetGuest = guests.find(g => Number(g.GuestID || g.id) === Number(gEntry.GuestID));
                                          if (targetGuest) {
                                            window.dispatchEvent(new CustomEvent('open-guest-modal-from-external', { detail: { guest: targetGuest, returnToGigId: currentGigId } }));
                                          } else {
                                            window.dispatchEvent(new CustomEvent('open-guest-modal-from-external', { detail: { guestId: gEntry.GuestID, returnToGigId: currentGigId } }));
                                          }
                                        }}
                                        style={{
                                          fontWeight: 600,
                                          textOverflow: 'ellipsis',
                                          overflow: 'hidden',
                                          whiteSpace: 'nowrap',
                                          cursor: 'pointer',
                                          color: 'var(--primary, #0ea5e9)',
                                          textDecoration: 'underline',
                                          textUnderlineOffset: '2px',
                                          transition: 'color 0.15s ease'
                                        }}
                                        title={`${gEntry.FullName} kaydını aç • İlişkili misafirleri gruba eklemek için sağ tıklayın veya uzun basın`}
                                        onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--primary-strong, #0369a1)'; }}
                                        onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--primary, #0ea5e9)'; }}
                                      >
                                        {gEntry.FullName}
                                      </span>
                                      {targetGuest && Number(targetGuest.LoyaltyLevel || 0) > 0 && (() => {
                                        const lm = getLoyaltyMeta(targetGuest.LoyaltyLevel);
                                        return (
                                          <span
                                            style={{ fontSize: '0.88rem', flexShrink: 0, lineHeight: 1 }}
                                            title={lm.label}
                                          >
                                            {lm.icon}
                                          </span>
                                        );
                                      })()}
                                    </div>
                                  )}

                                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.25rem', flexShrink: 0 }}>
                                    {tableGuests.length > 1 && (
                                      <div style={{ display: 'inline-flex', flexDirection: 'column', gap: '1px', flexShrink: 0 }}>
                                        <button
                                          type="button"
                                          onClick={() => moveGuestInTable(tName, gIdxInTable, -1)}
                                          disabled={gIdxInTable === 0}
                                          title="Grup İçinde Yukarı Taşı"
                                          style={{
                                            width: '16px',
                                            height: '10px',
                                            padding: 0,
                                            margin: 0,
                                            lineHeight: 1,
                                            fontSize: '0.52rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            border: '1px solid #cbd5e1',
                                            borderRadius: '3px 3px 0 0',
                                            background: gIdxInTable === 0 ? '#f1f5f9' : '#ffffff',
                                            color: gIdxInTable === 0 ? '#cbd5e1' : '#475569',
                                            cursor: gIdxInTable === 0 ? 'default' : 'pointer'
                                          }}
                                        >
                                          ▲
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => moveGuestInTable(tName, gIdxInTable, 1)}
                                          disabled={gIdxInTable === tableGuests.length - 1}
                                          title="Grup İçinde Aşağı Taşı"
                                          style={{
                                            width: '16px',
                                            height: '10px',
                                            padding: 0,
                                            margin: 0,
                                            lineHeight: 1,
                                            fontSize: '0.52rem',
                                            display: 'flex',
                                            alignItems: 'center',
                                            justifyContent: 'center',
                                            border: '1px solid #cbd5e1',
                                            borderRadius: '0 0 3px 3px',
                                            background: gIdxInTable === tableGuests.length - 1 ? '#f1f5f9' : '#ffffff',
                                            color: gIdxInTable === tableGuests.length - 1 ? '#cbd5e1' : '#475569',
                                            cursor: gIdxInTable === tableGuests.length - 1 ? 'default' : 'pointer'
                                          }}
                                        >
                                          ▼
                                        </button>
                                      </div>
                                    )}
                                    <select
                                      value={gEntry.TableName || 'Masa 1'}
                                      onChange={e => handleMoveGuestTable(gEntry._idx, e.target.value)}
                                      style={{ width: '86px', padding: '1px 4px', fontSize: '0.78rem', height: '22px', margin: 0, borderRadius: '4px', border: '1px solid #cbd5e1', background: '#fff' }}
                                      title="Misafirin Masasını Değiştir"
                                    >
                                      {existingTables.map(t => (
                                        <option key={t} value={t}>{t}</option>
                                      ))}
                                      <option value="__NEW_TABLE__">➕ Yeni Masa...</option>
                                    </select>
                                    <button type="button" className="btn btn-sm btn-danger" style={{ padding: '1px 5px', fontSize: '0.7rem', height: '20px' }} onClick={() => removeGuestFromGigByIndex(gEntry._idx)}>&times;</button>
                                  </div>
                                </div>

                                {/* Ekstra açıklama/tarif alanı SADECE Tanımsız Grup için alt satırda gösterilir */}
                                {isAnonymous && isGroup && (
                                  <input
                                    type="text"
                                    value={gEntry.Description || ''}
                                    onChange={e => updateGuestDescription(gEntry._idx, e.target.value)}
                                    placeholder="Grup tarifi veya açıklama (örn: Ahmet'in yanındaki masa)..."
                                    style={{ width: '100%', padding: '2px 6px', fontSize: '0.78rem', height: '22px', margin: 0, border: '1px solid #cbd5e1', borderRadius: '4px', background: '#ffffff' }}
                                  />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                    {formData.Guests.length === 0 && (
                      <div style={{ padding: '1rem', textAlign: 'center', color: 'var(--text-muted)', fontSize: '0.85rem' }}>Henüz misafir veya tanımsız grup eklenmedi.</div>
                    )}
                  </div>
                </div>

              </div>

              {/* MEDIA GALLERY SECTION: 2/3 Fotolar & 1/3 Video Linki */}
              <div style={{
                marginTop: '1.5rem',
                borderTop: '1px solid var(--border)',
                paddingTop: '1.5rem',
                display: 'grid',
                gridTemplateColumns: '2fr 1fr',
                gap: '1.5rem',
                alignItems: 'start'
              }}>

                {/* FOTOLAR SECTION (2/3 Sol Taraf) */}
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem', gap: '0.4rem', flexWrap: 'nowrap' }}>
                    <label style={{ margin: 0, fontWeight: 700, fontSize: '0.92rem', whiteSpace: 'nowrap' }}>Sahne Görselleri</label>
                    <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'nowrap' }}>
                      <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: '0.78rem', padding: '0.3rem 0.55rem', whiteSpace: 'nowrap' }} onClick={() => gigCameraInputRef.current?.click()}>
                        📷 Fotoğraf Çek
                      </button>
                      <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: '0.78rem', padding: '0.3rem 0.55rem', whiteSpace: 'nowrap' }} onClick={() => gigBrowseInputRef.current?.click()}>
                        📂 Görsel Ekle
                      </button>
                      <button type="button" className="btn btn-sm btn-outline" style={{ fontSize: '0.78rem', padding: '0.3rem 0.55rem', whiteSpace: 'nowrap' }} onClick={pastePhotoFromClipboard}>
                        📋 Yapıştır
                      </button>
                    </div>
                  </div>

                  <input
                    type="file"
                    ref={gigCameraInputRef}
                    accept="image/*"
                    capture="environment"
                    multiple
                    style={{ display: 'none' }}
                    onChange={handlePhotoUpload}
                  />
                  <input
                    type="file"
                    ref={gigBrowseInputRef}
                    accept="image/*"
                    multiple
                    style={{ display: 'none' }}
                    onChange={handlePhotoUpload}
                  />

                  <div className="gallery-previews-grid" style={{ marginBottom: 0 }}>
                    {formData.Photos && formData.Photos.map((photo, index) => {
                      const copyKey = `gig-thumb-${index}`;
                      const isCopied = copiedPhotoKey === copyKey;
                      return (
                        <div key={index} className="gallery-preview-item">
                          <img
                            src={photo}
                            alt={`Sahne Fotoğrafı ${index + 1}`}
                            style={{ cursor: 'pointer' }}
                            onClick={() => setFullscreenImage(index)}
                          />
                          <button
                            type="button"
                            className={`gallery-preview-copy-badge ${isCopied ? 'copied' : ''}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              handleCopyPhoto(photo, copyKey);
                            }}
                            title="Fotoğrafı Panoya Kopyala"
                          >
                            {isCopied ? '✓' : '📋'}
                          </button>
                          <button type="button" className="gallery-preview-delete-badge" onClick={() => removePhoto(index)} title="Fotoğrafı Sil">&times;</button>
                        </div>
                      );
                    })}
                    {(!formData.Photos || formData.Photos.length === 0) && (
                      <div className="gallery-empty-placeholder">
                        <span>Henüz fotoğraf eklenmemiş. Anlık çekebilir veya cihazınızdan seçebilirsiniz.</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* VIDEO LINKS SECTION (1/3 Sağ Taraf) */}
                <div style={{ minWidth: 0 }}>
                  <label style={{ fontSize: '0.88rem', fontWeight: 600, marginBottom: '0.75rem', display: 'block' }}>Video Linki</label>
                  <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '0.6rem' }}>
                    <input
                      type="text"
                      placeholder="Video URL'si ekle (YouTube, Drive...)..."
                      value={newVideoUrl}
                      onChange={e => setNewVideoUrl(e.target.value)}
                      style={{ margin: 0, flex: 1, fontSize: '0.85rem' }}
                    />
                    <button type="button" className="btn btn-outline" onClick={addVideoLink}>Ekle</button>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', maxHeight: '180px', overflowY: 'auto' }}>
                    {formData.Videos.map((url, index) => (
                      <div key={index} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#f8fafc', padding: '0.35rem 0.65rem', borderRadius: '6px', fontSize: '0.82rem', border: '1px solid #e2e8f0' }}>
                        <a href={url} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: 'underline' }}>
                          🎬 {url}
                        </a>
                        <button type="button" className="btn btn-sm btn-danger" style={{ padding: '0.1rem 0.4rem', fontSize: '0.75rem' }} onClick={() => removeVideo(index)}>&times;</button>
                      </div>
                    ))}
                    {formData.Videos.length === 0 && (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic', padding: '0.25rem 0' }}>
                        Henüz video linki eklenmedi.
                      </div>
                    )}
                  </div>
                </div>

              </div>

              <div className="modal-actions" style={{ marginTop: '2rem', justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', color: 'var(--text-main)' }}>Ortalama Dışı</span>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.ExcludeSongsFromAvg)}
                      onChange={e => setFormData({ ...formData, ExcludeSongsFromAvg: e.target.checked })}
                      style={{ width: '17px', height: '17px', margin: 0, cursor: 'pointer', accentColor: 'var(--primary)' }}
                    />
                    Şarkı
                  </label>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', cursor: 'pointer', margin: 0, fontWeight: 600, fontSize: '0.9rem' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.ExcludeGuestsFromAvg)}
                      onChange={e => setFormData({ ...formData, ExcludeGuestsFromAvg: e.target.checked })}
                      style={{ width: '17px', height: '17px', margin: 0, cursor: 'pointer', accentColor: 'var(--primary)' }}
                    />
                    Misafir
                  </label>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                  <button type="button" className="btn btn-outline" onClick={handleCloseGigModal}>İptal</button>
                  <button type="submit" className="btn btn-primary">Kaydet</button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* ACTIVE LIVE GIG MODE ("SAHNEM" fullscreen chord swiper) */}
      {isLiveMode && liveGig && createPortal(
        <div className={`fullscreen-viewer-overlay live-stage-overlay ${liveViewMode === 'image' ? 'theme-chord' : `theme-${liveTheme}`}`}>
          <audio
            ref={liveAudioRef}
            preload="auto"
            playsInline
            onEnded={() => {
              setIsLiveAudioPlaying(false);
              if (liveAudioRef.current) {
                liveAudioRef.current.currentTime = 0;
              }
            }}
            onPause={() => setIsLiveAudioPlaying(false)}
            onPlay={() => setIsLiveAudioPlaying(true)}
            style={{ display: 'none' }}
          />

          {/* LEFT SLIDE-IN REPERTOIRE DRAWER */}
          {isLiveDrawerOpen && (
            <div className="live-stage-backdrop" onClick={() => setIsLiveDrawerOpen(false)} />
          )}
          <div className={`live-stage-drawer ${isLiveDrawerOpen ? 'open' : ''}`}>
            {/* Drawer Header */}
            {(() => {
              const allSongs = liveGig.Songs || [];
              const repSongs = allSongs.filter(s => Number(s.IsRequest) !== 1);
              const reqSongs = allSongs.filter(s => Number(s.IsRequest) === 1);

              const repTotal = repSongs.length;
              const repPlayed = repSongs.filter(s => Number(s.IsPlayed) === 1).length;
              const repRemaining = Math.max(0, repTotal - repPlayed);

              const reqTotal = reqSongs.length;
              const reqPlayed = reqSongs.filter(s => Number(s.IsPlayed) === 1).length;
              const reqRemaining = Math.max(0, reqTotal - reqPlayed);

              const grandTotal = allSongs.length;
              const grandPlayed = allSongs.filter(s => Number(s.IsPlayed) === 1).length;
              const grandRemaining = Math.max(0, grandTotal - grandPlayed);

              return (
                <div className="live-stage-drawer-header">
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem' }}>
                    <span style={{ fontSize: '1.45rem', marginTop: '2px' }}>🎙️</span>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800 }}>{liveGig.VenueName}</h3>
                      {liveGig.GigDate && (
                        <div style={{ fontSize: '0.86rem', color: '#38bdf8', fontWeight: 700, marginTop: '2px' }}>
                          {formatLiveGigDate(liveGig.GigDate)}
                        </div>
                      )}
                      <div style={{
                        marginTop: '8px',
                        display: 'grid',
                        gridTemplateColumns: 'auto auto auto',
                        columnGap: '10px',
                        rowGap: '4px',
                        fontSize: '0.82rem',
                        alignItems: 'center'
                      }}>
                        <span style={{ opacity: 0.85, fontWeight: 500 }}>Repertuvar</span>
                        <span style={{ fontWeight: 600, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>({repPlayed}/{repTotal})</span>
                        <span style={{ opacity: 0.75 }}>- kalan {repRemaining}</span>

                        <span style={{ opacity: 0.85, fontWeight: 500 }}>İstekler</span>
                        <span style={{ fontWeight: 600, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>({reqPlayed}/{reqTotal})</span>
                        <span style={{ opacity: 0.75 }}>- kalan {reqRemaining}</span>

                        <span style={{ fontWeight: 700 }}>Toplam</span>
                        <span style={{ fontWeight: 700, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>({grandPlayed}/{grandTotal})</span>
                        <span style={{ fontWeight: 600, opacity: 0.9 }}>- kalan {grandRemaining}</span>
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="live-drawer-close-btn"
                    onClick={() => setIsLiveDrawerOpen(false)}
                    title="Menüyü Kapat"
                  >
                    &times;
                  </button>
                </div>
              );
            })()}

            {/* INSTANT REQUEST SEARCH (AT THE VERY TOP OF DRAWER) */}
            <div className="live-stage-search-box">
              <div className="live-search-input-wrapper">
                <input
                  type="text"
                  placeholder="🔍 İstek bul ve hemen aç..."
                  value={liveSearchQuery}
                  onChange={e => searchLiveRequests(e.target.value)}
                  className="live-stage-search-input"
                />
                {liveSearchQuery && (
                  <button
                    type="button"
                    className="live-search-clear-btn"
                    onClick={() => { setLiveSearchQuery(''); setLiveSearchResults([]); }}
                    title="Temizle"
                  >
                    &times;
                  </button>
                )}
              </div>

              {/* Instant Autocomplete Results */}
              {liveSearchResults.length > 0 && (
                <div className="live-stage-search-results">
                  {liveSearchResults.map(s => {
                    const hasChord = Boolean(s.ChordImagePath && s.ChordImagePath.trim());
                    return (
                      <div
                        key={s.SongID}
                        onClick={() => {
                          playRequestSongDirect(s);
                          setIsLiveDrawerOpen(false);
                        }}
                        className={`live-stage-search-item ${!hasChord ? 'no-chord' : ''}`}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.5rem' }}>
                          <div style={{ fontWeight: 700, fontSize: '0.96rem' }}>{s.SongTitle}</div>
                          {!hasChord && (
                            <span className="live-no-chord-badge">Akor Yok</span>
                          )}
                        </div>
                        <div style={{ fontSize: '0.84rem', opacity: 0.75, marginTop: '2px' }}>{s.ArtistNames || '-'}</div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* GUEST NAME SEARCH (UNDERNEATH SONG SEARCH) */}
            <div className="live-stage-search-box" style={{ marginTop: '8px' }}>
              <div className="live-search-input-wrapper">
                <input
                  type="text"
                  placeholder="Misafir ismi ile istek ara..."
                  value={liveGuestSearchQuery}
                  onChange={e => searchLiveGuests(e.target.value)}
                  className="live-stage-search-input"
                />
                {liveGuestSearchQuery && (
                  <button
                    type="button"
                    className="live-search-clear-btn"
                    onClick={() => { setLiveGuestSearchQuery(''); setLiveGuestSearchResults([]); }}
                    title="Temizle"
                  >
                    &times;
                  </button>
                )}
              </div>

              {/* Guest Search Autocomplete Results */}
              {liveGuestSearchResults.length > 0 && (
                <div className="live-stage-search-results">
                  {liveGuestSearchResults.map(gItem => {
                    const profilePic = gItem.guest && gItem.guest.ProfilePicture ? getUploadsUrl(gItem.guest.ProfilePicture) : null;
                    const initials = (gItem.name || 'M')
                      .split(' ')
                      .map(p => p.charAt(0))
                      .join('')
                      .toUpperCase()
                      .slice(0, 2);

                    return (
                      <div
                        key={gItem.key}
                        onClick={() => openGuestRequestsModal(gItem)}
                        className="live-stage-search-item"
                        style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', padding: '0.6rem 0.75rem', cursor: 'pointer' }}
                      >
                        {profilePic ? (
                          <img
                            src={profilePic}
                            alt={gItem.name}
                            style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', border: '1.5px solid #a855f7', flexShrink: 0 }}
                          />
                        ) : (
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'linear-gradient(135deg, #9333ea, #6b21a8)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.8rem', flexShrink: 0 }}>
                            {initials}
                          </div>
                        )}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div style={{ fontWeight: 700, fontSize: '0.92rem', color: '#fff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {gItem.name}
                          </div>
                          <div style={{ fontSize: '0.78rem', color: '#c084fc', marginTop: '1px' }}>
                            {gItem.requests.length} şarkı isteği
                          </div>
                        </div>
                        <span style={{ fontSize: '0.8rem', color: '#94a3b8' }}>➔</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* MINI SORTABLE & FILTER HEADERS (NO, ŞARKI, SANATÇI, ÇALINMAMIŞ/TÜMÜ) */}
            <div className="live-stage-list-sort-header">
              <button
                type="button"
                className={`live-sort-btn ${liveSortField === 'no' ? 'active' : ''}`}
                onClick={() => handleLiveSort('no')}
                title="Sıra Numarasına Göre Sırala (NO)"
              >
                NO {liveSortField === 'no' ? (liveSortOrder === 'asc' ? '▲' : '▼') : ''}
              </button>
              <button
                type="button"
                className={`live-sort-btn ${liveSortField === 'sarki' ? 'active' : ''}`}
                onClick={() => handleLiveSort('sarki')}
                title="Şarkı İsmine Göre Sırala"
              >
                ŞARKI {liveSortField === 'sarki' ? (liveSortOrder === 'asc' ? '▲' : '▼') : ''}
              </button>
              <button
                type="button"
                className={`live-sort-btn ${liveSortField === 'sanatci' ? 'active' : ''}`}
                onClick={() => handleLiveSort('sanatci')}
                title="Sanatçı İsmine Göre Sırala"
              >
                SANATÇI {liveSortField === 'sanatci' ? (liveSortOrder === 'asc' ? '▲' : '▼') : ''}
              </button>
              <button
                type="button"
                className={`live-sort-btn live-filter-btn ${liveShowUnplayedOnly ? 'active' : ''}`}
                onClick={() => setLiveShowUnplayedOnly(prev => !prev)}
                title={liveShowUnplayedOnly ? "Tüm Şarkıları Göster" : "Sadece Çalınmamış Şarkıları Göster"}
              >
                {liveShowUnplayedOnly ? 'Tümü' : 'Çalınmamış'}
              </button>
            </div>

            {/* PLAYLIST REPERTOIRE LIST */}
            <div className="live-stage-song-list">
              {(() => {
                const songsToDisplay = [...(liveGig.Songs || [])]
                  .map((song, originalIdx) => ({ song, originalIdx }))
                  .filter(({ song }) => !liveShowUnplayedOnly || !song.IsPlayed)
                  .sort((a, b) => {
                    if (liveSortField === 'no') {
                      const valA = Number(a.song.SortOrder || 0);
                      const valB = Number(b.song.SortOrder || 0);
                      return liveSortOrder === 'asc' ? valA - valB : valB - valA;
                    } else if (liveSortField === 'sarki') {
                      const valA = (a.song.SongTitle || '').toLocaleLowerCase('tr-TR');
                      const valB = (b.song.SongTitle || '').toLocaleLowerCase('tr-TR');
                      return liveSortOrder === 'asc' ? valA.localeCompare(valB, 'tr') : valB.localeCompare(valA, 'tr');
                    } else if (liveSortField === 'sanatci') {
                      const valA = (a.song.ArtistNames || '').toLocaleLowerCase('tr-TR');
                      const valB = (b.song.ArtistNames || '').toLocaleLowerCase('tr-TR');
                      return liveSortOrder === 'asc' ? valA.localeCompare(valB, 'tr') : valB.localeCompare(valA, 'tr');
                    }
                    return 0;
                  });

                return songsToDisplay.map(({ song: gSong, originalIdx }) => {
                  const fullSong = songs.find(s => s.SongID === gSong.SongID) || gSong;
                  const hasChord = Boolean((fullSong.ChordImagePath && fullSong.ChordImagePath.trim()) || (gSong.ChordImagePath && gSong.ChordImagePath.trim()));

                  return (
                    <div
                      key={gSong.GigSongID || gSong.SongID || originalIdx}
                      onClick={() => {
                        setLiveSongIndex(originalIdx);
                        setLiveChordPageIndex(0);
                        setLiveTransposeShift(0);
                        setLiveViewMode('image');
                        setIsLiveDrawerOpen(false);
                      }}
                      className={`live-stage-song-item ${originalIdx === liveSongIndex ? 'active' : ''} ${!hasChord ? 'no-chord' : ''}`}
                    >
                      <div className="live-song-item-info">
                        <span className="live-song-num">{gSong.SortOrder || originalIdx + 1}.</span>
                        <div className="live-song-text">
                          <div className={`live-song-title ${gSong.IsPlayed ? 'played' : ''} ${!hasChord ? 'no-chord' : ''}`}>
                            {gSong.SongTitle}
                          </div>
                          {gSong.ArtistNames && (
                            <div className={`live-song-artist ${!hasChord ? 'no-chord' : ''}`}>
                              {gSong.ArtistNames}
                            </div>
                          )}
                        </div>
                        {!hasChord && (
                          <span className="live-no-chord-tag">Akor Yok</span>
                        )}
                        {gSong.IsRequest === 1 && (
                          <span className="live-request-tag">İstek</span>
                        )}
                      </div>

                      <div className="live-song-item-actions">
                        <button
                          type="button"
                          className={`live-played-indicator-btn ${gSong.IsPlayed ? 'is-played' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSongPlayed(originalIdx);
                          }}
                          title={gSong.IsPlayed ? 'Çalınmadı yap' : 'Çalındı yap'}
                        >
                          {gSong.IsPlayed ? '✓' : '◯'}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => { e.stopPropagation(); handleRemoveLiveSong(originalIdx); }}
                          className="live-song-del-btn"
                          title="Şarkıyı Listeden Çıkar"
                        >
                          &times;
                        </button>
                      </div>
                    </div>
                  );
                });
              })()}
              {(!liveGig.Songs || liveGig.Songs.length === 0) && (
                <div style={{ padding: '2rem 1rem', textAlign: 'center', opacity: 0.6, fontSize: '0.85rem' }}>
                  Henüz şarkı eklenmemiş. Yukarıdaki arama kutusundan şarkı arayıp ekleyebilirsiniz.
                </div>
              )}
            </div>
          </div>

          {/* MAIN 100% FULLSCREEN STAGE BODY */}
          <div
            className="live-stage-body"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={handleTouchEnd}
          >
            {liveSongIndex !== -1 && liveGig.Songs && liveGig.Songs[liveSongIndex] ? (() => {
              const gigSong = liveGig.Songs[liveSongIndex];
              const fullSongObj = (songs || []).find(s => Number(s.SongID) === Number(gigSong.SongID)) || (store.songs || []).find(s => Number(s.SongID) === Number(gigSong.SongID)) || gigSong;

              // Note Transposition logic
              const origKey = fullSongObj.OriginalKey || fullSongObj.originalKey;
              let origRoot = '';
              let suffix = '';
              let origSemitone = null;

              if (origKey) {
                const match = origKey.match(/^([A-G][#b]?)(.*)$/i);
                if (match) {
                  origRoot = match[1];
                  suffix = match[2];
                  const origRootUpper = origRoot.charAt(0).toUpperCase() + origRoot.slice(1).toLowerCase();
                  origSemitone = noteToSemitone[origRootUpper];
                }
              }

              let targetScale = sharpScale;
              if (origSemitone !== null && origSemitone !== undefined) {
                let targetSemitone = (origSemitone + liveTransposeShift) % 12;
                if (targetSemitone < 0) targetSemitone += 12;
                const targetRoot = sharpScale[targetSemitone];
                targetScale = getScaleForTargetKey(targetRoot);
              }

              const htmlContent = renderTransposedTextAsHTML(fullSongObj.Lyrics, liveTransposeShift, targetScale);
              const standardScale = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
              const hasLyr = Boolean(fullSongObj && hasLyricsContent(fullSongObj.Lyrics));
              const hasChordImg = Boolean(fullSongObj && (fullSongObj.ChordImagePath || (Array.isArray(fullSongObj.ChordImages) && fullSongObj.ChordImages.length > 0)));
              const currentAudioPath = (fullSongObj && fullSongObj.AudioPath) || (gigSong && gigSong.AudioPath) || '';
              const hasAudio = Boolean(currentAudioPath && String(currentAudioPath).trim().length > 0);

              return (
                <div style={{ display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden' }}>

                  {liveViewMode === 'image' ? (
                    /* CHORD IMAGE FULLSCREEN VIEW */
                    (() => {
                      const chordImages = (Array.isArray(fullSongObj.ChordImages) && fullSongObj.ChordImages.length > 0)
                        ? fullSongObj.ChordImages
                        : (fullSongObj.ChordImagePath ? [fullSongObj.ChordImagePath] : []);
                      const currentChordImg = chordImages[liveChordPageIndex] || chordImages[0] || '';
                      const totalPages = chordImages.length;
                      const hasMultiplePages = totalPages > 1;

                      return (
                        <div style={{ flex: 1, display: 'flex', flexDirection: 'column', height: '100%', width: '100%', overflow: 'hidden' }}>
                          {/* Image Top Info Bar (Fixed 56px height) */}
                          <div style={{
                            height: '56px',
                            minHeight: '56px',
                            maxHeight: '56px',
                            padding: '0 1.25rem',
                            background: 'rgba(0, 0, 0, 0.75)',
                            borderBottom: '1px solid rgba(255, 255, 255, 0.12)',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            flexShrink: 0,
                            boxSizing: 'border-box'
                          }}>
                            {/* Left: Hamburger & Counter + Song Info */}
                            <div style={{ minWidth: 0, flex: 1, paddingRight: '1rem', display: 'flex', alignItems: 'center', overflow: 'hidden', whiteSpace: 'nowrap', gap: '0.65rem' }}>
                              <button
                                type="button"
                                onClick={() => setIsLiveDrawerOpen(prev => !prev)}
                                style={{
                                  height: '38px',
                                  padding: '0 0.75rem',
                                  borderRadius: '8px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: '6px',
                                  cursor: 'pointer',
                                  background: 'rgba(255, 255, 255, 0.12)',
                                  border: '1px solid rgba(255, 255, 255, 0.2)',
                                  color: '#ffffff',
                                  fontWeight: 700,
                                  fontSize: '0.88rem',
                                  flexShrink: 0,
                                  transition: 'all 0.15s ease'
                                }}
                                title="Repertuvar Sırası (Şarkı Listesi - ☰)"
                              >
                                <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>☰</span>
                                <span style={{
                                  fontSize: '0.8rem',
                                  fontWeight: 800,
                                  padding: '2px 6px',
                                  borderRadius: '6px',
                                  background: 'var(--primary)',
                                  color: '#ffffff',
                                  lineHeight: 1
                                }}>
                                  {liveSongIndex !== -1 ? `${liveSongIndex + 1}/${liveGig.Songs?.length || 0}` : '0/0'}
                                </span>
                              </button>

                              {/* Song Title (Top) & Solist / Ton (Bottom) */}
                              <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
                                <span style={{
                                  fontSize: '1.15rem',
                                  fontWeight: 800,
                                  color: '#ffffff',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  lineHeight: 1.25
                                }}>
                                  {gigSong.SongTitle}
                                </span>
                                <div style={{
                                  display: 'flex',
                                  alignItems: 'center',
                                  gap: '0.4rem',
                                  fontSize: '0.82rem',
                                  color: '#94a3b8',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  lineHeight: 1.2,
                                  marginTop: '2px'
                                }}>
                                  {gigSong.ArtistNames && gigSong.ArtistNames !== '-' && (
                                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                      {gigSong.ArtistNames}
                                    </span>
                                  )}
                                  {origKey && <span className="orig-key-badge" style={{ flexShrink: 0 }}>({origKey} Tonu)</span>}
                                </div>
                              </div>
                            </div>

                            {/* Right: Controls Aligned in Top Bar */}
                            <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexShrink: 0 }}>
                              {hasMultiplePages && (
                                <div
                                  className="live-chord-multipage-badge"
                                  style={{
                                    fontFamily: "'Montserrat', sans-serif",
                                    fontSize: '20pt',
                                    height: '38px',
                                    fontWeight: 900,
                                    color: '#ef4444',
                                    lineHeight: 1,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    padding: '0 0.75rem',
                                    backgroundColor: 'rgba(239, 68, 68, 0.15)',
                                    border: '2px solid #ef4444',
                                    borderRadius: '8px',
                                    letterSpacing: '1.5px',
                                    textShadow: '0 0 10px rgba(239, 68, 68, 0.5)',
                                    flexShrink: 0
                                  }}
                                  title={`Toplam ${totalPages} sayfa. İleri/Geri kaydırarak veya yön tuşlarıyla sayfaları gezebilirsiniz.`}
                                >
                                  {liveChordPageIndex + 1}/{totalPages}
                                </div>
                              )}

                              {/* İstek Yapan Misafir Sayısı Butonu (Mor İkili Gölge Adam) */}
                              {(() => {
                                const songRequesters = getRequestersForSong(gigSong.SongID);
                                const count = songRequesters.length;
                                const hasReq = count > 0;
                                return (
                                  <button
                                    type="button"
                                    id="live-img-requesters-btn"
                                    onClick={() => {
                                      if (hasReq) {
                                        setLiveRequestersModal({
                                          songTitle: gigSong.SongTitle,
                                          artistNames: gigSong.ArtistNames,
                                          requesters: songRequesters
                                        });
                                      }
                                    }}
                                    disabled={!hasReq}
                                    title={hasReq ? `${count} misafir bu şarkıyı istedi (Görmek için tıklayın)` : 'Bu şarkı için istek bulunmuyor'}
                                    style={{
                                      height: '38px',
                                      padding: '0 0.65rem',
                                      borderRadius: '8px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      gap: '5px',
                                      fontFamily: "'Montserrat', sans-serif",
                                      fontSize: '0.88rem',
                                      fontWeight: 800,
                                      cursor: hasReq ? 'pointer' : 'default',
                                      border: hasReq ? '1.5px solid #a855f7' : '1px solid rgba(255, 255, 255, 0.18)',
                                      background: hasReq ? 'rgba(168, 85, 247, 0.22)' : 'rgba(255, 255, 255, 0.06)',
                                      color: hasReq ? '#f3e8ff' : 'rgba(255, 255, 255, 0.35)',
                                      boxShadow: hasReq ? '0 0 10px rgba(168, 85, 247, 0.45)' : 'none',
                                      opacity: hasReq ? 1 : 0.4,
                                      filter: hasReq ? 'none' : 'grayscale(100%)',
                                      transition: 'all 0.15s ease',
                                      userSelect: 'none',
                                      flexShrink: 0
                                    }}
                                  >
                                    <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>👥</span>
                                    <span>{count}</span>
                                  </button>
                                );
                              })()}

                              {/* Sahne Favori Butonları: En solda Beğeni, ortada Eşlik, Çalındı'nın hemen solunda İstek */}
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                                {[
                                  { key: 'FavLike', icon: '❤️', title: 'Beğeni', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.28)', glow: '0 0 10px rgba(239, 68, 68, 0.45)' },
                                  { key: 'FavAcclaim', icon: '👏', title: 'Eşlik', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.28)', glow: '0 0 10px rgba(245, 158, 11, 0.45)' },
                                  { key: 'FavRequest', icon: '☝️', title: 'İstek', border: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.28)', glow: '0 0 10px rgba(14, 165, 233, 0.45)' }
                                ].map(f => {
                                  const isAct = Boolean(fullSongObj && fullSongObj[f.key]);
                                  return (
                                    <button
                                      key={f.key}
                                      type="button"
                                      id={`live-img-${f.key}-btn`}
                                      onClick={() => toggleLiveSongFav(f.key)}
                                      title={f.title}
                                      style={{
                                        height: '38px',
                                        width: '38px',
                                        minWidth: '38px',
                                        padding: 0,
                                        borderRadius: '8px',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        cursor: 'pointer',
                                        fontSize: '1.25rem',
                                        lineHeight: 1,
                                        border: isAct ? `1.5px solid ${f.border}` : '1px solid rgba(255, 255, 255, 0.2)',
                                        background: isAct ? f.bg : 'rgba(255, 255, 255, 0.08)',
                                        boxShadow: isAct ? f.glow : 'none',
                                        opacity: isAct ? 1 : 0.35,
                                        filter: isAct ? 'none' : 'grayscale(100%)',
                                        transition: 'all 0.15s ease',
                                        userSelect: 'none'
                                      }}
                                    >
                                      {f.icon}
                                    </button>
                                  );
                                })}
                              </div>

                              <button
                                type="button"
                                onClick={() => toggleSongPlayed(liveSongIndex)}
                                style={{
                                  fontFamily: "'Montserrat', sans-serif",
                                  height: '38px',
                                  minWidth: '135px',
                                  width: '135px',
                                  padding: '0 0.5rem',
                                  borderRadius: '8px',
                                  fontWeight: 700,
                                  cursor: 'pointer',
                                  border: gigSong.IsPlayed ? '1px solid #10b981' : '1px solid rgba(255, 255, 255, 0.25)',
                                  background: gigSong.IsPlayed ? 'rgba(16, 185, 129, 0.25)' : 'rgba(255, 255, 255, 0.1)',
                                  color: gigSong.IsPlayed ? '#34d399' : '#f8fafc',
                                  fontSize: '0.88rem',
                                  whiteSpace: 'nowrap',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center'
                                }}
                              >
                                {gigSong.IsPlayed ? '✓ Çalındı' : '◯ Çalınmadı'}
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  if (hasLyr) {
                                    setLiveViewMode('chords');
                                  } else {
                                    alert("Bu şarkının transpoze metni yoktur");
                                  }
                                }}
                                style={{
                                  height: '38px',
                                  width: '38px',
                                  minWidth: '38px',
                                  padding: 0,
                                  borderRadius: '8px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  fontWeight: 800,
                                  fontSize: '1.05rem',
                                  cursor: 'pointer',
                                  border: hasLyr ? '1px solid #10b981' : '1px solid rgba(239, 68, 68, 0.4)',
                                  background: hasLyr ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.15)',
                                  color: hasLyr ? '#10b981' : '#f87171'
                                }}
                                title="Transpoze / Metin Ekranına Geç (T)"
                              >
                                T
                              </button>

                              {hasAudio && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    toggleLiveAudio(currentAudioPath);
                                  }}
                                  style={{
                                    height: '38px',
                                    width: '38px',
                                    minWidth: '38px',
                                    padding: 0,
                                    borderRadius: '8px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    cursor: 'pointer',
                                    border: '1px solid #10b981',
                                    background: isLiveAudioPlaying ? '#10b981' : 'rgba(16, 185, 129, 0.2)',
                                    color: isLiveAudioPlaying ? '#ffffff' : '#10b981',
                                    boxShadow: isLiveAudioPlaying ? '0 0 12px rgba(16, 185, 129, 0.6)' : 'none',
                                    transition: 'all 0.15s ease'
                                  }}
                                  title={isLiveAudioPlaying ? "Ses Kaydını Durdur" : "Ses Kaydını Çal (Kulaklık)"}
                                >
                                  {isLiveAudioPlaying ? (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                                      <rect x="6" y="4" width="4" height="16" rx="1" />
                                      <rect x="14" y="4" width="4" height="16" rx="1" />
                                    </svg>
                                  ) : (
                                    <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: '2px' }}>
                                      <polygon points="6 3 20 12 6 21 6 3" />
                                    </svg>
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={closeLiveMode}
                                style={{
                                  height: '38px',
                                  width: '38px',
                                  minWidth: '38px',
                                  padding: 0,
                                  borderRadius: '8px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  background: 'rgba(239, 68, 68, 0.15)',
                                  border: '1px solid rgba(239, 68, 68, 0.4)',
                                  color: '#f87171'
                                }}
                                title="Sahnem Ekranını Kapat (X / ESC)"
                              >
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                  <line x1="18" y1="6" x2="6" y2="18"></line>
                                  <line x1="6" y1="6" x2="18" y2="18"></line>
                                </svg>
                              </button>
                            </div>
                          </div>

                          {/* Image Container with 3-Zone Click/Tap */}
                          <div
                            className="fullscreen-chord-image-wrapper"
                            onClick={handleChordImageZoneClick}
                            style={{ position: 'relative', cursor: 'pointer', userSelect: 'none', WebkitUserSelect: 'none' }}
                          >
                            {currentChordImg ? (
                              <img
                                src={getUploadsUrl(currentChordImg)}
                                alt={`Akor Görseli Sayfa ${liveChordPageIndex + 1}`}
                                className="fullscreen-chord-image"
                                style={{ pointerEvents: 'none', userSelect: 'none', WebkitUserSelect: 'none' }}
                                draggable="false"
                              />
                            ) : (
                              <div style={{ textAlign: 'center', color: '#f59e0b', fontWeight: 600 }}>
                                ⚠️ Bu şarkı için akor görseli bulunmuyor.<br />
                                <span style={{ fontSize: '0.85rem', fontWeight: 'normal', color: 'var(--text-muted)', marginTop: '0.5rem', display: 'inline-block' }}>
                                  Sağ üstteki "T" butonuna basarak transpoze metnine geçebilirsiniz.
                                </span>
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })()
                  ) : (
                    /* TRANSPOSE & LYRICS FULLSCREEN VIEW */
                    <div className="fullscreen-transpose-wrapper">

                      {/* Transpose Toolbar */}
                      <div className="fullscreen-transpose-toolbar" style={{ paddingLeft: '1.25rem' }}>
                        <div className="toolbar-section" style={{ paddingRight: '10px', display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          <button
                            type="button"
                            onClick={() => setIsLiveDrawerOpen(prev => !prev)}
                            style={{
                              height: '38px',
                              padding: '0 0.75rem',
                              borderRadius: '8px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                              cursor: 'pointer',
                              background: 'var(--surface)',
                              border: '1px solid var(--border-strong)',
                              color: 'var(--text-main)',
                              fontWeight: 700,
                              fontSize: '0.88rem',
                              flexShrink: 0,
                              transition: 'all 0.15s ease'
                            }}
                            title="Repertuvar Sırası (Şarkı Listesi - ☰)"
                          >
                            <span style={{ fontSize: '1.1rem', lineHeight: 1 }}>☰</span>
                            <span style={{
                              fontSize: '0.8rem',
                              fontWeight: 800,
                              padding: '2px 6px',
                              borderRadius: '6px',
                              background: 'var(--primary)',
                              color: '#ffffff',
                              lineHeight: 1
                            }}>
                              {liveSongIndex !== -1 ? `${liveSongIndex + 1}/${liveGig.Songs?.length || 0}` : '0/0'}
                            </span>
                          </button>

                          {/* Song Title (Top) & Solist / Ton (Bottom) */}
                          <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', overflow: 'hidden' }}>
                            <span style={{
                              fontSize: '1.2rem',
                              fontWeight: 800,
                              color: 'var(--text-main)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              lineHeight: 1.25
                            }}>
                              {gigSong.SongTitle}
                            </span>
                            <div style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '0.4rem',
                              fontSize: '0.82rem',
                              color: 'var(--text-muted)',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              lineHeight: 1.2,
                              marginTop: '2px'
                            }}>
                              {gigSong.ArtistNames && gigSong.ArtistNames !== '-' && (
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {gigSong.ArtistNames}
                                </span>
                              )}
                              {origKey && <span className="orig-key-badge" style={{ flexShrink: 0 }}>({origKey} Tonu)</span>}
                            </div>
                          </div>

                          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                            {/* İstek Yapan Misafir Sayısı Butonu (Mor İkili Gölge Adam) */}
                            {(() => {
                              const songRequesters = getRequestersForSong(gigSong.SongID);
                              const count = songRequesters.length;
                              const hasReq = count > 0;
                              return (
                                <button
                                  type="button"
                                  id="live-trans-requesters-btn"
                                  onClick={() => {
                                    if (hasReq) {
                                      setLiveRequestersModal({
                                        songTitle: gigSong.SongTitle,
                                        artistNames: gigSong.ArtistNames,
                                        requesters: songRequesters
                                      });
                                    }
                                  }}
                                  disabled={!hasReq}
                                  title={hasReq ? `${count} misafir bu şarkıyı istedi (Görmek için tıklayın)` : 'Bu şarkı için istek bulunmuyor'}
                                  style={{
                                    height: '38px',
                                    padding: '0 0.65rem',
                                    borderRadius: '8px',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    gap: '5px',
                                    fontFamily: "'Montserrat', sans-serif",
                                    fontSize: '0.88rem',
                                    fontWeight: 800,
                                    cursor: hasReq ? 'pointer' : 'default',
                                    border: hasReq ? '1.5px solid #a855f7' : '1px solid var(--border-strong)',
                                    background: hasReq ? 'rgba(168, 85, 247, 0.22)' : 'var(--surface)',
                                    color: hasReq ? '#c084fc' : 'var(--text-muted)',
                                    boxShadow: hasReq ? '0 0 10px rgba(168, 85, 247, 0.45)' : 'none',
                                    opacity: hasReq ? 1 : 0.4,
                                    filter: hasReq ? 'none' : 'grayscale(100%)',
                                    transition: 'all 0.15s ease',
                                    userSelect: 'none',
                                    flexShrink: 0
                                  }}
                                >
                                  <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>👥</span>
                                  <span>{count}</span>
                                </button>
                              );
                            })()}

                            {/* Sahne Favori Butonları: En solda Beğeni, ortada Eşlik, Çalındı'nın hemen solunda İstek */}
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
                              {[
                                { key: 'FavLike', icon: '❤️', title: 'Beğeni', border: '#ef4444', bg: 'rgba(239, 68, 68, 0.28)', glow: '0 0 10px rgba(239, 68, 68, 0.45)' },
                                { key: 'FavAcclaim', icon: '👏', title: 'Eşlik', border: '#f59e0b', bg: 'rgba(245, 158, 11, 0.28)', glow: '0 0 10px rgba(245, 158, 11, 0.45)' },
                                { key: 'FavRequest', icon: '☝️', title: 'İstek', border: '#0ea5e9', bg: 'rgba(14, 165, 233, 0.28)', glow: '0 0 10px rgba(14, 165, 233, 0.45)' }
                              ].map(f => {
                                const isAct = Boolean(fullSongObj && fullSongObj[f.key]);
                                return (
                                  <button
                                    key={f.key}
                                    type="button"
                                    id={`live-trans-${f.key}-btn`}
                                    onClick={() => toggleLiveSongFav(f.key)}
                                    title={f.title}
                                    style={{
                                      height: '38px',
                                      width: '38px',
                                      minWidth: '38px',
                                      padding: 0,
                                      borderRadius: '8px',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      justifyContent: 'center',
                                      cursor: 'pointer',
                                      fontSize: '1.25rem',
                                      lineHeight: 1,
                                      border: isAct ? `1.5px solid ${f.border}` : '1px solid var(--border-strong)',
                                      background: isAct ? f.bg : 'var(--surface)',
                                      boxShadow: isAct ? f.glow : 'none',
                                      opacity: isAct ? 1 : 0.35,
                                      filter: isAct ? 'none' : 'grayscale(100%)',
                                      transition: 'all 0.15s ease',
                                      userSelect: 'none'
                                    }}
                                  >
                                    {f.icon}
                                  </button>
                                );
                              })}
                            </div>

                            <button
                              type="button"
                              onClick={() => toggleSongPlayed(liveSongIndex)}
                              style={{
                                fontFamily: "'Montserrat', sans-serif",
                                height: '38px',
                                minWidth: '135px',
                                width: '135px',
                                padding: '0 0.5rem',
                                borderRadius: '8px',
                                fontWeight: 700,
                                cursor: 'pointer',
                                border: gigSong.IsPlayed ? '1px solid #10b981' : '1px solid var(--border-strong)',
                                background: gigSong.IsPlayed ? 'rgba(16, 185, 129, 0.2)' : 'var(--surface)',
                                color: gigSong.IsPlayed ? '#10b981' : 'var(--text-main)',
                                fontSize: '0.88rem',
                                whiteSpace: 'nowrap',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center'
                              }}
                            >
                              {gigSong.IsPlayed ? '✓ Çalındı' : '◯ Çalınmadı'}
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (hasChordImg) {
                                  setLiveViewMode('image');
                                } else {
                                  alert("Bu şarkının akor görseli yoktur");
                                }
                              }}
                              style={{
                                height: '38px',
                                width: '38px',
                                minWidth: '38px',
                                padding: 0,
                                borderRadius: '8px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                fontWeight: 800,
                                fontSize: '1.05rem',
                                cursor: 'pointer',
                                border: hasChordImg ? '1px solid #10b981' : '1px solid rgba(239, 68, 68, 0.4)',
                                background: hasChordImg ? 'rgba(16, 185, 129, 0.2)' : 'rgba(239, 68, 68, 0.15)',
                                color: hasChordImg ? '#10b981' : '#f87171'
                              }}
                              title="Akor Görseline Geç (A)"
                            >
                              A
                            </button>

                            {hasAudio && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleLiveAudio(currentAudioPath);
                                }}
                                style={{
                                  height: '38px',
                                  width: '38px',
                                  minWidth: '38px',
                                  padding: 0,
                                  borderRadius: '8px',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  cursor: 'pointer',
                                  border: '1px solid #10b981',
                                  background: isLiveAudioPlaying ? '#10b981' : 'rgba(16, 185, 129, 0.2)',
                                  color: isLiveAudioPlaying ? '#ffffff' : '#10b981',
                                  boxShadow: isLiveAudioPlaying ? '0 0 12px rgba(16, 185, 129, 0.6)' : 'none',
                                  transition: 'all 0.15s ease'
                                }}
                                title={isLiveAudioPlaying ? "Ses Kaydını Durdur" : "Ses Kaydını Çal (Kulaklık)"}
                              >
                                {isLiveAudioPlaying ? (
                                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                                    <rect x="6" y="4" width="4" height="16" rx="1" />
                                    <rect x="14" y="4" width="4" height="16" rx="1" />
                                  </svg>
                                ) : (
                                  <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" style={{ marginLeft: '2px' }}>
                                    <polygon points="6 3 20 12 6 21 6 3" />
                                  </svg>
                                )}
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={closeLiveMode}
                              style={{
                                height: '38px',
                                width: '38px',
                                minWidth: '38px',
                                padding: 0,
                                borderRadius: '8px',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                cursor: 'pointer',
                                background: 'rgba(239, 68, 68, 0.15)',
                                border: '1px solid rgba(239, 68, 68, 0.4)',
                                color: '#f87171'
                              }}
                              title="Sahnem Ekranını Kapat (X / ESC)"
                            >
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <line x1="18" y1="6" x2="6" y2="18"></line>
                                <line x1="6" y1="6" x2="18" y2="18"></line>
                              </svg>
                            </button>
                          </div>
                        </div>

                        <div className="toolbar-controls-row">
                          <div className="control-group">
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setLiveTransposeShift(prev => prev - 1)}>-1 Semiton</button>
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setLiveTransposeShift(prev => prev + 1)}>+1 Semiton</button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline btn-danger-soft"
                              onClick={() => setLiveTransposeShift(0)}
                            >
                              Sıfırla
                            </button>
                            <span className="transpose-badge">
                              {liveTransposeShift > 0 ? `+${liveTransposeShift}` : liveTransposeShift} Semiton
                            </span>
                          </div>

                          <div className="control-group">
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setLiveFontSize(f => Math.max(10, f - 1))}>A-</button>
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setLiveFontSize(f => Math.min(36, f + 1))}>A+</button>
                            <button type="button" className="btn btn-sm btn-outline" onClick={() => setLiveTheme(t => t === 'dark' ? 'light' : 'dark')}>
                              {liveTheme === 'dark' ? 'Açık Tema' : 'Koyu Tema'}
                            </button>
                          </div>

                          <div className="control-group autofit-group">
                            <label className="checkbox-label">
                              <input
                                type="checkbox"
                                checked={liveIsSingleScreen}
                                onChange={(e) => setLiveIsSingleScreen(e.target.checked)}
                              />
                              Tek Ekran
                            </label>
                            {liveIsSingleScreen && (
                              <button
                                type="button"
                                className="btn btn-sm btn-outline"
                                onClick={triggerLiveAutoFit}
                              >
                                Sığdır
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Target Key Quick Jump */}
                        {origKey && origSemitone !== null && (
                          <div className="toolbar-target-keys">
                            <span className="target-key-label">Hedef Ton:</span>
                            <div className="target-key-buttons">
                              {standardScale.map(targetRoot => {
                                const targetSemitone = noteToSemitone[targetRoot];
                                let diff = targetSemitone - origSemitone;
                                if (diff < 0) diff += 12;

                                const displayName = targetRoot + suffix;
                                const isActive = (liveTransposeShift % 12 + 12) % 12 === diff;

                                return (
                                  <button
                                    key={targetRoot}
                                    type="button"
                                    className={`target-key-btn ${isActive ? 'active' : ''}`}
                                    onClick={() => setLiveTransposeShift(diff)}
                                  >
                                    {displayName}
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>

                      {/* Chord Sheet Pre Area */}
                      <div className={`fullscreen-chord-sheet-box ${liveIsSingleScreen ? 'single-screen' : ''}`}>
                        <pre
                          ref={liveChordContentRef}
                          className={liveIsSingleScreen ? 'chord-sheet-pre-single' : 'chord-sheet-pre'}
                          style={liveIsSingleScreen ? {} : { fontSize: `${liveFontSize}px` }}
                          dangerouslySetInnerHTML={{ __html: htmlContent }}
                        />
                      </div>

                    </div>
                  )}

                </div>
              );
            })() : (
              <div style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)', flexDirection: 'column', gap: '1rem', padding: '2rem', position: 'relative' }}>
                <button
                  type="button"
                  onClick={closeLiveMode}
                  style={{
                    position: 'absolute',
                    top: '16px',
                    right: '16px',
                    height: '38px',
                    width: '38px',
                    borderRadius: '8px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    background: 'rgba(239, 68, 68, 0.15)',
                    border: '1px solid rgba(239, 68, 68, 0.4)',
                    color: '#f87171'
                  }}
                  title="Kapat (X / ESC)"
                >
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="18" y1="6" x2="6" y2="18"></line>
                    <line x1="6" y1="6" x2="18" y2="18"></line>
                  </svg>
                </button>
                <span style={{ fontSize: '2.5rem' }}>🎙️</span>
                <span style={{ fontSize: '1.1rem', fontWeight: 600 }}>Sahne listenizde henüz şarkı bulunmuyor.</span>
                <button type="button" className="btn btn-primary" onClick={() => setIsLiveDrawerOpen(true)}>
                  ☰ Şarkı Listesini Aç ve İstek Ara
                </button>
              </div>
            )}
          </div>

        </div>,
        document.body
      )}

      {/* GIG NOTES POPUP MODAL */}
      {noteModalGig && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setNoteModalGig(null)}>
          <div className="modal-content" style={{ maxWidth: '500px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
                📝 {noteModalGig.VenueName} ({new Date(noteModalGig.GigDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}) - Notlar
              </h2>
              <button className="close-btn" onClick={() => setNoteModalGig(null)}>&times;</button>
            </div>
            <div style={{ padding: '1rem', background: 'var(--canvas)', borderRadius: '8px', fontSize: '0.95rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--text-main)', lineHeight: '1.5', maxHeight: '60vh', overflowY: 'auto' }}>
              {noteModalGig.Notes || 'Herhangi bir not bulunmamaktadır.'}
            </div>
            <div className="modal-actions" style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setNoteModalGig(null)}>Kapat</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* GIG LINKS POPUP MODAL */}
      {linksModalGig && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setLinksModalGig(null)}>
          <div className="modal-content" style={{ maxWidth: '520px', width: '92%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span>🔗</span>
                <span>{linksModalGig.VenueName} ({new Date(linksModalGig.GigDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}) - Sahne Linkleri</span>
              </h2>
              <button className="close-btn" onClick={() => setLinksModalGig(null)}>&times;</button>
            </div>

            <div style={{ maxHeight: '60vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', padding: '0.25rem 0' }}>
              {(() => {
                const links = Array.isArray(linksModalGig.Videos)
                  ? linksModalGig.Videos
                  : (typeof linksModalGig.Videos === 'string' && linksModalGig.Videos.trim().length > 0 && linksModalGig.Videos !== '[]'
                    ? (() => { try { return JSON.parse(linksModalGig.Videos); } catch (e) { return [linksModalGig.Videos]; } })()
                    : []);
                if (links.length === 0) {
                  return (
                    <div style={{ textAlign: 'center', padding: '2rem 1rem', color: 'var(--text-muted)' }}>
                      <div style={{ fontSize: '2.2rem', marginBottom: '0.5rem' }}>🔗</div>
                      <div style={{ fontWeight: 600, fontSize: '0.95rem' }}>Bu sahne için kayıtlı video veya web linki bulunmuyor.</div>
                      <div style={{ fontSize: '0.82rem', marginTop: '0.25rem' }}>Düzenle ekranından YouTube, Instagram veya video bağlantıları ekleyebilirsiniz.</div>
                    </div>
                  );
                }
                return links.map((url, idx) => (
                  <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.75rem', padding: '0.75rem 1rem', background: 'var(--canvas)', border: '1px solid var(--border)', borderRadius: '10px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', minWidth: 0, flex: 1 }}>
                      <span style={{ fontSize: '1.25rem' }}>🎬</span>
                      <a href={url} target="_blank" rel="noreferrer" style={{ color: 'var(--primary)', fontWeight: 600, fontSize: '0.88rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', textDecoration: 'underline' }} title={url}>
                        {url}
                      </a>
                    </div>
                    <div style={{ display: 'flex', gap: '0.4rem', flexShrink: 0 }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        style={{ fontSize: '0.78rem', padding: '0.3rem 0.6rem' }}
                        onClick={() => {
                          navigator.clipboard.writeText(url);
                          alert("Link panoya kopyalandı!");
                        }}
                        title="Linki Kopyala"
                      >
                        📋 Kopyala
                      </button>
                      <a
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="btn btn-sm btn-primary"
                        style={{ fontSize: '0.78rem', padding: '0.3rem 0.6rem', textDecoration: 'none', display: 'inline-flex', alignItems: 'center' }}
                      >
                        ↗ Aç
                      </a>
                    </div>
                  </div>
                ));
              })()}
            </div>

            <div className="modal-actions" style={{ marginTop: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  const g = linksModalGig;
                  setLinksModalGig(null);
                  handleEdit(g);
                }}
              >
                ✏️ Sahneyi Düzenle
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setLinksModalGig(null)}>
                Kapat
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* GIG PHOTOS GALLERY POPUP MODAL */}
      {photosModalGig && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => { setPhotosModalGig(null); setPreviewPhotoIndex(null); }}>
          <div className="modal-content" style={{ maxWidth: '720px', width: '95%', maxHeight: '90vh', overflowY: 'auto' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.1rem', margin: 0, display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <span>📷</span>
                <span>{photosModalGig.VenueName} ({new Date(photosModalGig.GigDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' })}) - Fotoğraflar</span>
              </h2>
              <button className="close-btn" onClick={() => { setPhotosModalGig(null); setPreviewPhotoIndex(null); }}>&times;</button>
            </div>

            {(() => {
              const photos = Array.isArray(photosModalGig.Photos)
                ? photosModalGig.Photos
                : (typeof photosModalGig.Photos === 'string' && photosModalGig.Photos.trim().length > 0 && photosModalGig.Photos !== '[]'
                  ? (() => { try { return JSON.parse(photosModalGig.Photos); } catch (e) { return [photosModalGig.Photos]; } })()
                  : []);
              if (photos.length === 0) {
                return (
                  <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: 'var(--text-muted)' }}>
                    <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}>📷</div>
                    <div style={{ fontWeight: 600, fontSize: '1rem' }}>Bu sahne için kayıtlı fotoğraf bulunmuyor.</div>
                    <div style={{ fontSize: '0.82rem', marginTop: '0.25rem' }}>Düzenle ekranından sahneye dair fotoğraflar yükleyebilirsiniz.</div>
                  </div>
                );
              }

              const activeIdx = previewPhotoIndex !== null && photos[previewPhotoIndex] ? previewPhotoIndex : 0;
              const activePhoto = photos[activeIdx];
              const modalCopyKey = `gig-modal-photo-${activeIdx}`;
              const isModalPhotoCopied = copiedPhotoKey === modalCopyKey;

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                  <div style={{ position: 'relative', background: '#0f172a', borderRadius: '12px', padding: '0.5rem', textAlign: 'center', overflow: 'hidden', display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '240px' }}>
                    <img
                      src={getUploadsUrl(activePhoto)}
                      alt={`Sahne Fotoğrafı ${activeIdx + 1}`}
                      style={{ maxHeight: '50vh', maxWidth: '100%', objectFit: 'contain', borderRadius: '8px' }}
                    />
                    <button
                      type="button"
                      onClick={() => handleCopyPhoto(activePhoto, modalCopyKey)}
                      style={{
                        position: 'absolute',
                        top: '12px',
                        right: '12px',
                        background: isModalPhotoCopied ? '#10b981' : 'rgba(15, 23, 42, 0.78)',
                        color: '#ffffff',
                        border: '1px solid rgba(255, 255, 255, 0.25)',
                        borderRadius: '8px',
                        padding: '0.35rem 0.75rem',
                        fontSize: '0.8rem',
                        fontWeight: 700,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '0.35rem',
                        zIndex: 3,
                        boxShadow: '0 2px 8px rgba(0,0,0,0.35)'
                      }}
                      title="Fotoğrafı Panoya Kopyala"
                    >
                      {isModalPhotoCopied ? '✅ Kopyalandı!' : '📋 Kopyala'}
                    </button>
                    {photos.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoIndex(activeIdx > 0 ? activeIdx - 1 : photos.length - 1)}
                          style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)', background: 'rgba(0,0,0,0.55)', color: '#fff', border: 'none', borderRadius: '50%', width: '36px', height: '36px', cursor: 'pointer', fontSize: '1.1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}
                        >
                          ❮
                        </button>
                        <button
                          type="button"
                          onClick={() => setPreviewPhotoIndex(activeIdx < photos.length - 1 ? activeIdx + 1 : 0)}
                          style={{ position: 'absolute', right: '12px', top: '50%', transform: 'translateY(-50%)', background: 'rgba(0,0,0,0.55)', color: '#fff', border: 'none', borderRadius: '50%', width: '36px', height: '36px', cursor: 'pointer', fontSize: '1.1rem', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 2 }}
                        >
                          ❯
                        </button>
                      </>
                    )}
                    <div style={{ position: 'absolute', bottom: '12px', left: '50%', transform: 'translateX(-50%)', background: 'rgba(0,0,0,0.65)', color: '#fff', padding: '2px 10px', borderRadius: '12px', fontSize: '0.82rem', fontWeight: 600 }}>
                      {activeIdx + 1} / {photos.length}
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(85px, 1fr))', gap: '0.5rem', maxHeight: '180px', overflowY: 'auto', padding: '2px' }}>
                    {photos.map((photo, idx) => (
                      <div
                        key={idx}
                        onClick={() => setPreviewPhotoIndex(idx)}
                        style={{
                          aspectRatio: '1',
                          borderRadius: '8px',
                          overflow: 'hidden',
                          cursor: 'pointer',
                          border: activeIdx === idx ? '3px solid var(--primary)' : '1px solid var(--border)',
                          boxShadow: activeIdx === idx ? '0 0 0 2px rgba(14, 165, 233, 0.4)' : 'none',
                          transition: 'all 0.15s ease'
                        }}
                      >
                        <img
                          src={getUploadsUrl(photo)}
                          alt={`Küçük Resim ${idx + 1}`}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      </div>
                    ))}
                  </div>
                </div>
              );
            })()}

            <div className="modal-actions" style={{ marginTop: '1.25rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  const g = photosModalGig;
                  setPhotosModalGig(null);
                  setPreviewPhotoIndex(null);
                  handleEdit(g);
                }}
              >
                ✏️ Sahneyi Düzenle
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => { setPhotosModalGig(null); setPreviewPhotoIndex(null); }}>
                Kapat
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* FULLSCREEN IMAGE MODAL */}
      {fullscreenImage !== null && formData.Photos && formData.Photos[fullscreenImage] && createPortal(
        <div
          className="modal-overlay"
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.9)',
            zIndex: 2500,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backdropFilter: 'blur(8px)'
          }}
          onClick={() => setFullscreenImage(null)}
        >
          <div
            style={{
              position: 'relative',
              maxWidth: '90vw',
              maxHeight: '90vh',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              window._galTouchX = e.targetTouches[0].clientX;
            }}
            onTouchEnd={(e) => {
              if (window._galTouchX == null) return;
              const diffX = window._galTouchX - e.changedTouches[0].clientX;
              if (Math.abs(diffX) > 40 && formData.Photos.length > 1) {
                if (diffX > 0) setFullscreenImage(prev => (prev < formData.Photos.length - 1 ? prev + 1 : 0));
                else setFullscreenImage(prev => (prev > 0 ? prev - 1 : formData.Photos.length - 1));
              }
              window._galTouchX = null;
            }}
          >
            <button
              type="button"
              onClick={() => handleCopyPhoto(formData.Photos[fullscreenImage], `gig-fs-${fullscreenImage}`)}
              style={{
                position: 'absolute',
                top: '-42px',
                right: '48px',
                background: copiedPhotoKey === `gig-fs-${fullscreenImage}` ? '#10b981' : 'rgba(255, 255, 255, 0.18)',
                border: '1px solid rgba(255, 255, 255, 0.25)',
                color: '#fff',
                fontSize: '0.85rem',
                fontWeight: 700,
                height: '38px',
                padding: '0 0.85rem',
                borderRadius: '20px',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                lineHeight: 1
              }}
              title="Fotoğrafı Panoya Kopyala"
            >
              {copiedPhotoKey === `gig-fs-${fullscreenImage}` ? '✅ Kopyalandı!' : '📋 Kopyala'}
            </button>
            <button
              type="button"
              className="close-btn"
              onClick={() => setFullscreenImage(null)}
              style={{
                position: 'absolute',
                top: '-42px',
                right: '0px',
                background: 'rgba(255, 255, 255, 0.15)',
                border: 'none',
                color: '#fff',
                fontSize: '1.75rem',
                width: '40px',
                height: '40px',
                borderRadius: '50%',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                lineHeight: 1
              }}
            >
              &times;
            </button>

            <div
              style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: formData.Photos.length > 1 ? 'pointer' : 'default' }}
              onClick={(e) => {
                if (!formData.Photos || formData.Photos.length <= 1) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const ratio = (e.clientX - rect.left) / rect.width;
                if (ratio < 0.33) setFullscreenImage(prev => (prev > 0 ? prev - 1 : formData.Photos.length - 1));
                else if (ratio > 0.66) setFullscreenImage(prev => (prev < formData.Photos.length - 1 ? prev + 1 : 0));
              }}
            >
              <img
                src={formData.Photos[fullscreenImage]}
                alt={`Tam Ekran Görünüm ${fullscreenImage + 1}`}
                style={{
                  maxWidth: '100%',
                  maxHeight: '85vh',
                  objectFit: 'contain',
                  borderRadius: '12px',
                  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.5)',
                  userSelect: 'none',
                  WebkitUserSelect: 'none'
                }}
                draggable="false"
              />

              {formData.Photos.length > 1 && (
                <>
                  <div style={{ position: 'absolute', left: '10px', top: '50%', transform: 'translateY(-50%)', background: 'rgba(0,0,0,0.5)', color: 'white', borderRadius: '50%', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', fontSize: '1.2rem' }}>❮</div>
                  <div style={{ position: 'absolute', right: '10px', top: '50%', transform: 'translateY(-50%)', background: 'rgba(0,0,0,0.5)', color: 'white', borderRadius: '50%', width: '40px', height: '40px', display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', fontSize: '1.2rem' }}>❯</div>
                  <div style={{ position: 'absolute', bottom: '-25px', color: 'white', fontSize: '0.9rem', pointerEvents: 'none', left: '50%', transform: 'translateX(-50%)' }}>{fullscreenImage + 1} / {formData.Photos.length}</div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Guest Profile Picture Fullscreen Modal */}
      {fullscreenGuestProfilePic && createPortal(
        <div
          className="fullscreen-modal"
          onClick={() => setFullscreenGuestProfilePic(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.92)', backdropFilter: 'blur(8px)',
            zIndex: 100020,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '1rem', cursor: 'pointer'
          }}
        >
          <div
            style={{ position: 'relative', maxWidth: '90vw', maxHeight: '90vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleCopyPhoto(fullscreenGuestProfilePic, 'gig-guest-prof')}
              style={{
                position: 'absolute', top: '-42px', right: '46px',
                background: copiedPhotoKey === 'gig-guest-prof' ? '#10b981' : 'rgba(255, 255, 255, 0.18)',
                border: '1px solid rgba(255, 255, 255, 0.25)', color: '#fff',
                fontSize: '0.85rem', fontWeight: 700, height: '38px', padding: '0 0.85rem', borderRadius: '20px',
                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '0.35rem', lineHeight: 1
              }}
              title="Fotoğrafı Panoya Kopyala"
            >
              {copiedPhotoKey === 'gig-guest-prof' ? '✅ Kopyalandı!' : '📋 Kopyala'}
            </button>
            <button
              type="button"
              onClick={() => setFullscreenGuestProfilePic(null)}
              title="Kapat (ESC)"
              style={{
                position: 'absolute', top: '-42px', right: '0px',
                background: 'rgba(255, 255, 255, 0.18)', border: 'none', color: '#fff',
                fontSize: '1.75rem', width: '38px', height: '38px', borderRadius: '50%',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
                transition: 'background 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.5)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.18)'}
            >
              &times;
            </button>
            <img
              src={fullscreenGuestProfilePic}
              alt="Profil Büyük Görünüm"
              style={{ maxWidth: '100%', maxHeight: '85vh', objectFit: 'contain', borderRadius: '12px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)', cursor: 'default' }}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Sahnem Canlı İstek Yapan Misafirler Modal */}
      {liveRequestersModal && createPortal(
        <div
          className="modal-overlay"
          onClick={() => setLiveRequestersModal(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.82)',
            backdropFilter: 'blur(6px)',
            zIndex: 100005,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '1rem'
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '480px',
              maxHeight: '85vh',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              borderRadius: '16px',
              border: '1.5px solid rgba(168, 85, 247, 0.5)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 30px rgba(168, 85, 247, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{
              padding: '1.1rem 1.25rem',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              background: 'linear-gradient(135deg, rgba(168, 85, 247, 0.15), rgba(30, 41, 59, 0.8))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem'
            }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '1.3rem' }}>👥</span>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#f3e8ff' }}>
                    İstek Yapan Misafirler
                  </h3>
                  <span style={{
                    fontSize: '0.8rem',
                    fontWeight: 800,
                    background: '#9333ea',
                    color: '#ffffff',
                    padding: '2px 8px',
                    borderRadius: '12px',
                    lineHeight: 1.2
                  }}>
                    {liveRequestersModal.requesters.length}
                  </span>
                </div>
                <div style={{ fontSize: '0.84rem', color: '#94a3b8', marginTop: '4px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  🎵 <strong style={{ color: '#ffffff' }}>{liveRequestersModal.songTitle}</strong>
                  {liveRequestersModal.artistNames && liveRequestersModal.artistNames !== '-' && ` - ${liveRequestersModal.artistNames}`}
                </div>
              </div>

              {/* ÇARPI (Close) Butonu */}
              <button
                type="button"
                onClick={() => setLiveRequestersModal(null)}
                title="Kapat (ESC)"
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: 'none',
                  color: '#e2e8f0',
                  fontSize: '1.5rem',
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                  flexShrink: 0,
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.3)'; e.currentTarget.style.color = '#ef4444'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)'; e.currentTarget.style.color = '#e2e8f0'; }}
              >
                &times;
              </button>
            </div>

            {/* Modal List Body */}
            <div style={{
              padding: '0.85rem 1.15rem',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem',
              maxHeight: 'calc(85vh - 120px)'
            }}>
              {liveRequestersModal.requesters.map((item, idx) => {
                const guest = item.guest;
                const profilePic = guest && guest.ProfilePicture ? getUploadsUrl(guest.ProfilePicture) : null;
                const initials = (item.name || 'M')
                  .split(' ')
                  .map(part => part.charAt(0))
                  .join('')
                  .toUpperCase()
                  .slice(0, 2);

                const latestReq = item.latestRequest || (item.requests && item.requests[0]) || {};
                const reqDate = latestReq.RequestDate || latestReq.UpdatedAt || latestReq.CreatedAt;
                const dateText = formatRequestDate(reqDate);
                const timeAgoText = formatTimeAgo(reqDate);
                const statusName = latestReq.Status || 'Kayıtlı';
                const statusStyle = getStatusBadgeStyle(statusName);

                return (
                  <div
                    key={idx}
                    style={{
                      background: 'rgba(255, 255, 255, 0.05)',
                      border: '1px solid rgba(255, 255, 255, 0.08)',
                      borderRadius: '12px',
                      padding: '0.65rem 0.95rem',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.85rem',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {/* Misafir Fotoğrafı (Tıklandığında popup açılır) */}
                    {profilePic ? (
                      <img
                        src={profilePic}
                        alt={item.name}
                        onClick={(e) => {
                          e.stopPropagation();
                          setFullscreenGuestProfilePic(profilePic);
                        }}
                        title="Fotoğrafı büyütmek için tıklayın"
                        style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '50%',
                          objectFit: 'cover',
                          border: '2px solid #a855f7',
                          cursor: 'pointer',
                          flexShrink: 0,
                          transition: 'transform 0.15s ease, box-shadow 0.15s ease'
                        }}
                        onMouseEnter={(e) => {
                          e.currentTarget.style.transform = 'scale(1.08)';
                          e.currentTarget.style.boxShadow = '0 0 10px rgba(168, 85, 247, 0.6)';
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.transform = 'scale(1)';
                          e.currentTarget.style.boxShadow = 'none';
                        }}
                      />
                    ) : (
                      <div
                        style={{
                          width: '44px',
                          height: '44px',
                          borderRadius: '50%',
                          background: 'linear-gradient(135deg, #9333ea, #6b21a8)',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontWeight: 800,
                          fontSize: '0.95rem',
                          letterSpacing: '0.5px',
                          border: '2px solid rgba(168, 85, 247, 0.4)',
                          flexShrink: 0,
                          userSelect: 'none'
                        }}
                      >
                        {initials}
                      </div>
                    )}

                    {/* Fotoğrafın yanında iki satır: Üstte misafir adı, altta Tarih (geçen süre) */}
                    <div style={{ minWidth: 0, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center' }}>
                      <span
                        style={{
                          fontWeight: 700,
                          fontSize: '0.98rem',
                          color: '#ffffff',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          lineHeight: 1.25
                        }}
                        title={item.name}
                      >
                        {item.name}
                      </span>
                      <span
                        style={{
                          fontSize: '0.78rem',
                          color: '#94a3b8',
                          marginTop: '2px',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          lineHeight: 1.2
                        }}
                      >
                        {dateText ? `${dateText}${timeAgoText ? ` (${timeAgoText})` : ''}` : '-'}
                      </span>
                    </div>

                    {/* En sağ kısım: Durum rozeti (EKLENDİ vb. kendi rengi ile) */}
                    <div style={{ flexShrink: 0, marginLeft: '0.5rem' }}>
                      <span
                        style={{
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontSize: '0.75rem',
                          fontWeight: 700,
                          textTransform: 'uppercase',
                          letterSpacing: '0.3px',
                          display: 'inline-block',
                          whiteSpace: 'nowrap',
                          ...statusStyle
                        }}
                      >
                        {statusName}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '0.75rem 1.25rem',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              justifyContent: 'flex-end',
              background: 'rgba(15, 23, 42, 0.4)'
            }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setLiveRequestersModal(null)}
                style={{
                  padding: '0.4rem 1.2rem',
                  borderRadius: '8px',
                  fontWeight: 600,
                  fontSize: '0.85rem'
                }}
              >
                Kapat
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Misafirin İstek Şarkıları Modal */}
      {liveGuestRequestsModal && createPortal(
        <div
          className="modal-overlay"
          onClick={() => setLiveGuestRequestsModal(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(15, 23, 42, 0.82)',
            backdropFilter: 'blur(6px)',
            zIndex: 100010,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '1rem'
          }}
        >
          <div
            style={{
              position: 'relative',
              width: '100%',
              maxWidth: '520px',
              maxHeight: '85vh',
              backgroundColor: '#1e293b',
              color: '#ffffff',
              borderRadius: '16px',
              border: '1.5px solid rgba(168, 85, 247, 0.5)',
              boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7), 0 0 30px rgba(168, 85, 247, 0.25)',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div style={{
              padding: '1.1rem 1.25rem',
              borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
              background: 'linear-gradient(135deg, rgba(168, 85, 247, 0.2), rgba(30, 41, 59, 0.85))',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '0.75rem'
            }}>
              <div style={{ minWidth: 0, display: 'flex', alignItems: 'center', gap: '10px' }}>
                {(() => {
                  const g = liveGuestRequestsModal.guest;
                  const profilePic = g && g.ProfilePicture ? getUploadsUrl(g.ProfilePicture) : null;
                  const initials = (liveGuestRequestsModal.guestName || 'M').split(' ').map(p => p.charAt(0)).join('').toUpperCase().slice(0, 2);
                  return profilePic ? (
                    <img
                      src={profilePic}
                      alt={liveGuestRequestsModal.guestName}
                      style={{ width: '38px', height: '38px', borderRadius: '50%', objectFit: 'cover', border: '2px solid #a855f7', flexShrink: 0 }}
                    />
                  ) : (
                    <div style={{ width: '38px', height: '38px', borderRadius: '50%', background: 'linear-gradient(135deg, #9333ea, #6b21a8)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.9rem', border: '1.5px solid rgba(168, 85, 247, 0.4)', flexShrink: 0 }}>
                      {initials}
                    </div>
                  );
                })()}
                <div>
                  <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: 800, color: '#f3e8ff', display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span>{liveGuestRequestsModal.guestName}</span>
                    <span style={{
                      fontSize: '0.8rem',
                      fontWeight: 800,
                      background: '#9333ea',
                      color: '#ffffff',
                      padding: '2px 8px',
                      borderRadius: '12px',
                      lineHeight: 1.2
                    }}>
                      {liveGuestRequestsModal.items.length} İstek
                    </span>
                  </h3>
                  <div style={{ fontSize: '0.8rem', color: '#cbd5e1', marginTop: '3px' }}>
                    Şarkıya tıklayarak sahneye ekleyebilir ve hemen çalabilirsiniz.
                  </div>
                </div>
              </div>

              {/* Çarpı Kapat Butonu */}
              <button
                type="button"
                onClick={() => setLiveGuestRequestsModal(null)}
                title="Kapat (ESC)"
                style={{
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: 'none',
                  color: '#e2e8f0',
                  fontSize: '1.5rem',
                  width: '36px',
                  height: '36px',
                  borderRadius: '50%',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  lineHeight: 1,
                  flexShrink: 0,
                  transition: 'all 0.15s ease'
                }}
                onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(239, 68, 68, 0.3)'; e.currentTarget.style.color = '#ef4444'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255, 255, 255, 0.1)'; e.currentTarget.style.color = '#e2e8f0'; }}
              >
                &times;
              </button>
            </div>

            {/* Modal Body: Song List */}
            <div style={{
              padding: '0.85rem 1.15rem',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: '0.55rem',
              maxHeight: 'calc(85vh - 120px)'
            }}>
              {liveGuestRequestsModal.items.length === 0 ? (
                <div style={{ padding: '2rem 1rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.9rem' }}>
                  Bu misafire ait kayıtlı istek şarkısı bulunamadı.
                </div>
              ) : (
                liveGuestRequestsModal.items.map((item, idx) => {
                  const song = item.song;
                  const req = item.request;
                  const hasChord = Boolean(
                    (song.ChordImagePath && song.ChordImagePath.trim()) ||
                    (Array.isArray(song.ChordImages) && song.ChordImages.length > 0)
                  );
                  const statusName = req.Status || 'Kayıtlı';
                  const statusStyle = getStatusBadgeStyle(statusName);

                  return (
                    <div
                      key={idx}
                      onClick={() => {
                        if (!hasChord) return;
                        handleSelectGuestSong(song);
                      }}
                      style={{
                        background: hasChord ? 'rgba(255, 255, 255, 0.05)' : 'rgba(255, 255, 255, 0.02)',
                        border: hasChord ? '1px solid rgba(255, 255, 255, 0.08)' : '1px solid rgba(255, 255, 255, 0.04)',
                        borderRadius: '12px',
                        padding: '0.75rem 1rem',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.75rem',
                        cursor: hasChord ? 'pointer' : 'not-allowed',
                        opacity: hasChord ? 1 : 0.5,
                        transition: 'all 0.15s ease'
                      }}
                      onMouseEnter={(e) => {
                        if (!hasChord) return;
                        e.currentTarget.style.background = 'rgba(168, 85, 247, 0.15)';
                        e.currentTarget.style.borderColor = 'rgba(168, 85, 247, 0.45)';
                      }}
                      onMouseLeave={(e) => {
                        if (!hasChord) return;
                        e.currentTarget.style.background = 'rgba(255, 255, 255, 0.05)';
                        e.currentTarget.style.borderColor = 'rgba(255, 255, 255, 0.08)';
                      }}
                      title={hasChord ? `"${song.SongTitle}" şarkısını sahneye istek olarak ekle ve aç` : undefined}
                    >
                      {/* Left: Song Info */}
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.98rem', color: '#ffffff', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {song.SongTitle}
                        </div>
                        <div style={{ fontSize: '0.8rem', color: '#94a3b8', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {song.ArtistNames && song.ArtistNames !== '-' ? song.ArtistNames : ''}
                        </div>
                      </div>

                      {/* Right: Akor / Akor Yok Butonu + Durum Rozeti */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flexShrink: 0 }}>
                        {/* Akor / Akor Yok Butonu */}
                        {hasChord ? (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setLivePreviewChordPageIndex(0);
                              setLivePreviewChordSong(song);
                            }}
                            style={{
                              background: 'rgba(16, 185, 129, 0.2)',
                              color: '#34d399',
                              border: '1px solid rgba(16, 185, 129, 0.4)',
                              fontWeight: 700,
                              fontSize: '0.78rem',
                              padding: '4px 10px',
                              borderRadius: '6px',
                              cursor: 'pointer',
                              flexShrink: 0,
                              transition: 'all 0.15s ease'
                            }}
                            onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(16, 185, 129, 0.35)'}
                            onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(16, 185, 129, 0.2)'}
                            title="Akor Görselini Önizle"
                          >
                            Akor
                          </button>
                        ) : (
                          <span
                            style={{
                              background: 'rgba(239, 68, 68, 0.15)',
                              color: '#f87171',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              fontWeight: 700,
                              fontSize: '0.75rem',
                              padding: '3px 8px',
                              borderRadius: '6px',
                              flexShrink: 0,
                              userSelect: 'none'
                            }}
                          >
                            Akor Yok
                          </span>
                        )}

                        {/* Durum Rozeti (EKLENDİ vb.) */}
                        <span
                          style={{
                            padding: '3px 8px',
                            borderRadius: '6px',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.3px',
                            display: 'inline-block',
                            whiteSpace: 'nowrap',
                            ...statusStyle
                          }}
                        >
                          {statusName}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Modal Footer */}
            <div style={{
              padding: '0.75rem 1.25rem',
              borderTop: '1px solid rgba(255, 255, 255, 0.08)',
              display: 'flex',
              justifyContent: 'flex-end',
              background: 'rgba(15, 23, 42, 0.4)'
            }}>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setLiveGuestRequestsModal(null)}
                style={{
                  padding: '0.4rem 1.2rem',
                  borderRadius: '8px',
                  fontWeight: 600,
                  fontSize: '0.85rem'
                }}
              >
                Kapat
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Akor Önizleme Modal (Popup) */}
      {livePreviewChordSong && createPortal(
        <div
          className="fullscreen-modal"
          onClick={() => setLivePreviewChordSong(null)}
          style={{
            position: 'fixed', top: 0, left: 0, right: 0, bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.92)', backdropFilter: 'blur(8px)',
            zIndex: 100030,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '1rem', cursor: 'pointer'
          }}
        >
          <div
            style={{ position: 'relative', maxWidth: '92vw', maxHeight: '92vh', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ position: 'absolute', top: '-42px', left: '0px', color: '#fff', fontWeight: 800, fontSize: '1rem', textShadow: '0 2px 4px rgba(0,0,0,0.8)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '80vw' }}>
              🎵 {livePreviewChordSong.SongTitle} {livePreviewChordSong.ArtistNames && livePreviewChordSong.ArtistNames !== '-' ? ` - ${livePreviewChordSong.ArtistNames}` : ''}
            </div>
            <button
              type="button"
              onClick={() => setLivePreviewChordSong(null)}
              title="Kapat (ESC)"
              style={{
                position: 'absolute', top: '-42px', right: '0px',
                background: 'rgba(255, 255, 255, 0.18)', border: 'none', color: '#fff',
                fontSize: '1.75rem', width: '38px', height: '38px', borderRadius: '50%',
                cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', lineHeight: 1,
                transition: 'background 0.15s ease'
              }}
              onMouseEnter={(e) => e.currentTarget.style.background = 'rgba(239, 68, 68, 0.5)'}
              onMouseLeave={(e) => e.currentTarget.style.background = 'rgba(255, 255, 255, 0.18)'}
            >
              &times;
            </button>
            {(() => {
              const chordImages = (Array.isArray(livePreviewChordSong.ChordImages) && livePreviewChordSong.ChordImages.length > 0)
                ? livePreviewChordSong.ChordImages
                : (livePreviewChordSong.ChordImagePath ? [livePreviewChordSong.ChordImagePath] : []);
              const currentImg = chordImages[livePreviewChordPageIndex] || chordImages[0] || '';
              const totalPages = chordImages.length;
              return (
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <img
                    src={getUploadsUrl(currentImg)}
                    alt={livePreviewChordSong.SongTitle}
                    style={{ maxWidth: '100%', maxHeight: '82vh', objectFit: 'contain', borderRadius: '12px', boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.8)', cursor: 'default', background: '#fff' }}
                  />
                  {totalPages > 1 && (
                    <div style={{
                      marginTop: '10px',
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.85rem',
                      background: 'rgba(0,0,0,0.85)',
                      padding: '0.35rem 0.9rem',
                      borderRadius: '20px',
                      border: '1px solid rgba(255,255,255,0.2)'
                    }}>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setLivePreviewChordPageIndex(p => Math.max(0, p - 1))}
                        disabled={livePreviewChordPageIndex === 0}
                        style={{ padding: '0.2rem 0.6rem', opacity: livePreviewChordPageIndex === 0 ? 0.3 : 1 }}
                      >
                        ◀ Önceki
                      </button>
                      <span style={{ fontWeight: 700, fontSize: '0.85rem', color: '#f8fafc' }}>
                        {livePreviewChordPageIndex + 1} / {totalPages}
                      </span>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline"
                        onClick={() => setLivePreviewChordPageIndex(p => Math.min(totalPages - 1, p + 1))}
                        disabled={livePreviewChordPageIndex === totalPages - 1}
                        style={{ padding: '0.2rem 0.6rem', opacity: livePreviewChordPageIndex === totalPages - 1 ? 0.3 : 1 }}
                      >
                        Sonraki ▶
                      </button>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>,
        document.body
      )}
      {/* GIG EDITOR RELATED GUESTS CONTEXT MENU */}
      {isModalOpen && gigRelatedMenu && (() => {
        const sourceGuest = guests.find(g => Number(g.GuestID) === Number(gigRelatedMenu.guestId));
        if (!sourceGuest) return null;

        const targetTable = gigRelatedMenu.tableName || 'Masa 1';
        const relatedIds = (sourceGuest.RelatedGuestIDs || []).map(Number);
        const relatedIdSet = new Set(relatedIds);
        const relatedGuests = relatedIds
          .map(id => guests.find(g => Number(g.GuestID) === id))
          .filter(Boolean)
          .sort((a, b) =>
            (a.FullName || '').toLocaleLowerCase('tr-TR')
              .localeCompare((b.FullName || '').toLocaleLowerCase('tr-TR'), 'tr')
          );

        const indirectIdSet = new Set();
        relatedGuests.forEach(dg => {
          (dg.RelatedGuestIDs || []).forEach(indId => {
            const n = Number(indId);
            if (n !== Number(sourceGuest.GuestID) && !relatedIdSet.has(n)) {
              indirectIdSet.add(n);
            }
          });
        });
        const indirectGuests = Array.from(indirectIdSet)
          .map(id => guests.find(g => Number(g.GuestID) === id))
          .filter(Boolean)
          .sort((a, b) =>
            (a.FullName || '').toLocaleLowerCase('tr-TR')
              .localeCompare((b.FullName || '').toLocaleLowerCase('tr-TR'), 'tr')
          );

        const existingMap = new Map();
        (formData.Guests || []).forEach(g => {
          if (g.GuestID) existingMap.set(Number(g.GuestID), g.TableName || 'Masa 1');
        });

        const addableDirectGuests = relatedGuests.filter(rg => !existingMap.has(Number(rg.GuestID)));
        const totalRelatedCount = relatedGuests.length + indirectGuests.length;

        const renderGigRelatedRow = (rg) => {
          const existingTable = existingMap.get(Number(rg.GuestID));
          const isInThisTable = existingTable === targetTable;
          const isInOtherTable = Boolean(existingTable && existingTable !== targetTable);
          const relPicUrl = rg.ProfilePicture ? getUploadsUrl(rg.ProfilePicture) : null;

          return (
            <div
              key={rg.GuestID}
              onClick={() => {
                if (isInThisTable) return;
                if (isInOtherTable) {
                  alert(`${rg.FullName} bu sahnede zaten "${existingTable}" grubunda ekli.`);
                  return;
                }
                addGuestsToTable(rg, targetTable);
              }}
              className={`listbox-item ${isInThisTable ? 'selected' : ''}`}
              style={{
                padding: '0.34rem 0.55rem',
                fontSize: '0.86rem',
                flexShrink: 0,
                opacity: isInOtherTable ? 0.65 : 1,
                cursor: isInThisTable ? 'default' : 'pointer'
              }}
              title={
                isInThisTable
                  ? `Zaten "${targetTable}" grubunda`
                  : isInOtherTable
                  ? `Zaten "${existingTable}" grubunda ekli`
                  : `"${targetTable}" grubuna ekle`
              }
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
                {relPicUrl ? (
                  <img
                    src={relPicUrl}
                    alt={rg.FullName}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenGuestProfilePic(relPicUrl);
                    }}
                    title="Fotoğrafı büyüt"
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      objectFit: 'cover',
                      cursor: 'zoom-in',
                      flexShrink: 0,
                      border: isInThisTable ? '1.5px solid rgba(255,255,255,0.85)' : '1px solid var(--border-strong)'
                    }}
                  />
                ) : (
                  <span
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: isInThisTable ? 'rgba(255,255,255,0.22)' : '#e2e8f0',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '0.68rem',
                      flexShrink: 0
                    }}
                  >
                    👤
                  </span>
                )}
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {rg.FullName}
                </span>
                {Number(rg.LoyaltyLevel || 0) > 0 && (() => {
                  const lm = getLoyaltyMeta(rg.LoyaltyLevel);
                  return (
                    <span style={{ fontSize: '0.85rem', flexShrink: 0, lineHeight: 1 }} title={lm.label}>
                      {lm.icon}
                    </span>
                  );
                })()}
              </div>
              {isInThisTable ? (
                <span style={{ fontSize: '0.75rem', fontWeight: 700, flexShrink: 0 }}>✓</span>
              ) : isInOtherTable ? (
                <span style={{ fontSize: '0.7rem', fontWeight: 600, color: 'var(--text-muted)', flexShrink: 0 }}>📍 {existingTable}</span>
              ) : (
                <span style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--primary-strong)', flexShrink: 0 }}>+</span>
              )}
            </div>
          );
        };

        return createPortal(
          <div
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: 2450
            }}
            onClick={() => setGigRelatedMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setGigRelatedMenu(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: `${gigRelatedMenu.y}px`,
                left: `${gigRelatedMenu.x}px`,
                width: '300px',
                maxHeight: `calc(100vh - ${Math.max(24, gigRelatedMenu.y + 12)}px)`,
                background: 'var(--surface, #ffffff)',
                border: '1px solid var(--border-strong, #cbd5e1)',
                borderRadius: '12px',
                boxShadow: '0 14px 36px -8px rgba(15, 39, 66, 0.28), 0 4px 12px rgba(15, 39, 66, 0.12)',
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
                animation: 'fadeIn 0.12s ease-out'
              }}
            >
              {/* Header */}
              <div
                style={{
                  padding: '0.55rem 0.75rem',
                  borderBottom: '1px solid var(--border)',
                  background: 'var(--surface-muted, #f4f8fd)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: '0.5rem',
                  flexShrink: 0
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--primary-strong)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    🔗 {sourceGuest.FullName}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)' }}>
                    📍 {targetTable} grubuna ekle ({relatedGuests.length}{indirectGuests.length > 0 ? ` + ${indirectGuests.length} dolaylı` : ''})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setGigRelatedMenu(null)}
                  title="Kapat"
                  style={{
                    width: '24px',
                    height: '24px',
                    borderRadius: '50%',
                    border: '1px solid var(--border)',
                    background: 'var(--surface)',
                    color: 'var(--text-muted)',
                    cursor: 'pointer',
                    fontSize: '1rem',
                    lineHeight: 1,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0
                  }}
                >
                  &times;
                </button>
              </div>

              {/* List */}
              <div style={{ overflowY: 'auto', WebkitOverflowScrolling: 'touch', minHeight: 0, padding: '0.35rem', display: 'flex', flexDirection: 'column', gap: '0.18rem', flex: 1 }}>
                {totalRelatedCount > 0 ? (
                  <>
                    {relatedGuests.map(renderGigRelatedRow)}
                    {indirectGuests.length > 0 && (
                      <>
                        <div
                          style={{
                            fontSize: '0.7rem',
                            fontWeight: 700,
                            textTransform: 'uppercase',
                            letterSpacing: '0.04em',
                            color: 'var(--text-muted)',
                            padding: '0.45rem 0.5rem 0.2rem',
                            marginTop: relatedGuests.length > 0 ? '0.25rem' : 0,
                            borderTop: relatedGuests.length > 0 ? '1px dashed var(--border-strong)' : 'none',
                            flexShrink: 0
                          }}
                        >
                          Bağlantılı / Dolaylı İlişkiler ({indirectGuests.length})
                        </div>
                        {indirectGuests.map(renderGigRelatedRow)}
                      </>
                    )}
                  </>
                ) : (
                  <div style={{ padding: '0.9rem 0.6rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Bu misafirin kayıtlı ilişkili misafiri bulunmuyor.
                  </div>
                )}
              </div>

              {/* Footer Quick Add All */}
              {addableDirectGuests.length > 1 && (
                <div style={{ padding: '0.4rem 0.5rem', borderTop: '1px solid var(--border)', background: 'var(--surface-muted)', flexShrink: 0 }}>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    style={{ width: '100%', padding: '0.35rem 0.6rem', fontSize: '0.8rem' }}
                    onClick={() => addGuestsToTable(addableDirectGuests, targetTable)}
                  >
                    + Tüm İlişkili Misafirleri Gruba Ekle ({addableDirectGuests.length})
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body
        );
      })()}
      {/* Davet Adayları Portal Modal */}
      {isModalOpen && isInviteCandidatesOpen && createPortal(
        <div
          className="modal-overlay"
          style={{ zIndex: 2480, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setIsInviteCandidatesOpen(false)}
        >
          <div
            className="modal-content"
            style={{ maxWidth: '720px', width: '95%', maxHeight: '88vh', display: 'flex', flexDirection: 'column', overflow: 'hidden', margin: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-header" style={{ marginBottom: '0.75rem', paddingBottom: '0.65rem', flexShrink: 0 }}>
              <div>
                <h2 style={{ fontSize: '1.12rem', margin: 0 }}>
                  📣 Bu Sahne İçin Davet Adayları ({gigInviteCandidates.totalUniqueCount})
                </h2>
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', marginTop: '3px' }}>
                  {formData.GigDate ? formatGigDateWithDay(formData.GigDate) : 'Tarih seçilmedi'}
                  {gigInviteCandidates.venue ? ` • ${gigInviteCandidates.venue.VenueName}${gigInviteCandidates.venueCityName ? ` (${gigInviteCandidates.venueCityName})` : ''}` : ''}
                </div>
              </div>
              <button type="button" className="close-btn" onClick={() => setIsInviteCandidatesOpen(false)}>&times;</button>
            </div>

            <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '1rem', paddingRight: '4px' }}>
              {(() => {
                const renderCandidateRow = (guest, stats, promiseObj = null, extraTag = null) => {
                  const lMeta = getLoyaltyMeta(guest.LoyaltyLevel);
                  const pic = guest.ProfilePicture ? getUploadsUrl(guest.ProfilePicture) : '';
                  const locText = [formatGuestLocationDisplay(guest, 'CY').replace('\n', ' / '), formatGuestLocationDisplay(guest, 'TR').replace('\n', ' / ')].filter(Boolean).join(' • ');
                  return (
                    <div
                      key={`${guest.GuestID}_${promiseObj?.PromiseID || 'fan'}`}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: '0.5rem',
                        padding: '0.55rem 0.7rem',
                        borderRadius: '10px',
                        background: 'var(--surface)',
                        border: '1px solid var(--border)'
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.55rem', flex: '1 1 260px', minWidth: 0 }}>
                        {pic ? (
                          <img
                            src={pic}
                            alt={guest.FullName}
                            onClick={() => setFullscreenGuestProfilePic({ src: pic, name: guest.FullName })}
                            style={{ width: '32px', height: '32px', borderRadius: '50%', objectFit: 'cover', cursor: 'pointer', flexShrink: 0, border: '1px solid var(--border-strong)' }}
                          />
                        ) : (
                          <div style={{ width: '32px', height: '32px', borderRadius: '50%', background: 'var(--surface-muted)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: '0.82rem', color: 'var(--text-muted)', flexShrink: 0 }}>
                            {(guest.FirstName || guest.FullName || '?').charAt(0).toUpperCase()}
                          </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: '0.88rem', color: 'var(--text-main)' }}>{guest.FullName}</strong>
                            {lMeta.value > 0 && (
                              <span style={{ padding: '1px 6px', borderRadius: '999px', fontSize: '0.7rem', fontWeight: 700, background: lMeta.bg, color: lMeta.color, border: `1px solid ${lMeta.border}` }}>
                                {lMeta.icon} {lMeta.shortLabel}
                              </span>
                            )}
                            {extraTag}
                            {guest.LastInvitedAt && (
                              <span style={{ fontSize: '0.7rem', color: '#6d28d9', fontWeight: 600 }}>
                                📩 {formatTrDate(guest.LastInvitedAt)}
                              </span>
                            )}
                          </div>
                          {promiseObj && (
                            <div style={{ fontSize: '0.79rem', color: '#0369a1', fontStyle: 'italic', marginTop: '2px' }}>
                              &ldquo;{promiseObj.Note}&rdquo;{promiseObj.TargetDate ? ` (${formatTrDate(promiseObj.TargetDate)})` : ''}
                            </div>
                          )}
                          <div style={{ fontSize: '0.73rem', color: 'var(--text-muted)', marginTop: '2px' }}>
                            {stats?.lastGig ? `Son sahne: ${formatTrDate(stats.lastGig.dateStr)} (${formatDaysSinceLastGig(stats.daysSinceLast)})` : 'Henüz sahne kaydı yok'}
                            {locText ? ` • ${locText}` : ''}
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '0.3rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          style={{ padding: '0.24rem 0.5rem', fontSize: '0.75rem' }}
                          onClick={() => setInviteCandidateContact({ guest, promise: promiseObj })}
                        >
                          💬 İletişim
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline"
                          style={{
                            padding: '0.24rem 0.5rem',
                            fontSize: '0.75rem',
                            color: '#7c3aed',
                            background: guest.LastInvitedAt ? 'rgba(139,92,246,0.14)' : undefined,
                            borderColor: guest.LastInvitedAt ? 'rgba(139,92,246,0.55)' : 'rgba(139,92,246,0.35)'
                          }}
                          onClick={() => handleMarkCandidateInvited(guest.GuestID, promiseObj)}
                          title={guest.LastInvitedAt ? 'Davetli — daveti kaldırmak için tıklayın' : 'Davet Edildi olarak işaretle'}
                        >
                          📩 Davet
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          style={{ padding: '0.24rem 0.55rem', fontSize: '0.75rem' }}
                          onClick={() => addGuestsToTable(guest, selectedTargetTable)}
                        >
                          ➕ Sahneye Ekle
                        </button>
                      </div>
                    </div>
                  );
                };

                return (
                  <>
                    {/* Section 1: Date Promises */}
                    <div style={{ background: 'var(--surface-muted)', borderRadius: '12px', padding: '0.75rem', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 800, color: 'var(--primary-strong)', marginBottom: '0.5rem' }}>
                        🎯 Bu Tarihe Söz Verenler ({gigInviteCandidates.datePromises.length})
                      </div>
                      {gigInviteCandidates.datePromises.length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Bu sahne tarihine denk gelen aktif bir söz yok.</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                          {gigInviteCandidates.datePromises.map(item => renderCandidateRow(item.guest, item.stats, item.promise))}
                        </div>
                      )}
                    </div>

                    {/* Section 2: Location / Venue Promises */}
                    <div style={{ background: 'var(--surface-muted)', borderRadius: '12px', padding: '0.75rem', border: '1px solid var(--border)' }}>
                      <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#6d28d9', marginBottom: '0.5rem' }}>
                        📍 Bu Bölge / Mekân İçin &ldquo;Haber Ver&rdquo; Diyenler ({gigInviteCandidates.locationPromises.length})
                      </div>
                      {gigInviteCandidates.locationPromises.length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                          {gigInviteCandidates.venue ? 'Bu mekân veya şehir için bekleyen aktif söz yok.' : 'Önce bir mekân seçtiğinizde bölge bazlı sözler burada listelenir.'}
                        </div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                          {gigInviteCandidates.locationPromises.map(item => renderCandidateRow(item.guest, item.stats, item.promise))}
                        </div>
                      )}
                    </div>

                    {/* Section 3: Long-absent fans & same-city fans */}
                    <div style={{ background: 'var(--surface-muted)', borderRadius: '12px', padding: '0.75rem', border: '1px solid var(--border)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.5rem', marginBottom: '0.5rem' }}>
                        <div style={{ fontSize: '0.88rem', fontWeight: 800, color: '#b45309' }}>
                          🔥 Uzun Süredir (30+g) Gelmeyen Sevenler &amp; Bölge Sevenleri ({gigInviteCandidates.missedFans.length})
                        </div>
                        {gigInviteCandidates.venueCityName && (
                          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.76rem', fontWeight: 600, cursor: 'pointer', margin: 0 }}>
                            <input
                              type="checkbox"
                              checked={inviteCandidatesShowCityFans}
                              onChange={(e) => setInviteCandidatesShowCityFans(e.target.checked)}
                              style={{ width: '14px', height: '14px', margin: 0 }}
                            />
                            {gigInviteCandidates.venueCityName} şehrindeki tüm sevenleri göster
                          </label>
                        )}
                      </div>
                      {gigInviteCandidates.missedFans.length === 0 ? (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Listelenecek aday bulunamadı.</div>
                      ) : (
                        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem' }}>
                          {gigInviteCandidates.missedFans.slice(0, 40).map(item =>
                            renderCandidateRow(
                              item.guest,
                              item.stats,
                              null,
                              item.inGigCity ? (
                                <span style={{ padding: '1px 6px', borderRadius: '999px', fontSize: '0.68rem', fontWeight: 700, background: 'rgba(14,165,233,0.12)', color: '#0369a1' }}>
                                  📍 {gigInviteCandidates.venueCityName}
                                </span>
                              ) : null
                            )
                          )}
                        </div>
                      )}
                    </div>
                  </>
                );
              })()}
            </div>

            <div className="modal-actions" style={{ marginTop: '0.85rem', flexShrink: 0 }}>
              <button type="button" className="btn btn-primary" onClick={() => setIsInviteCandidatesOpen(false)}>Kapat</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Candidate Quick Contact Mini Modal */}
      {inviteCandidateContact && inviteCandidateContact.guest && createPortal(
        <div
          className="modal-overlay"
          style={{ zIndex: 2560, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          onClick={() => setInviteCandidateContact(null)}
        >
          <div className="modal-content" style={{ maxWidth: '390px', width: '92%', margin: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '0.75rem', paddingBottom: '0.55rem' }}>
              <h3 style={{ margin: 0, fontSize: '1rem' }}>💬 {inviteCandidateContact.guest.FullName}</h3>
              <button type="button" className="close-btn" onClick={() => setInviteCandidateContact(null)}>&times;</button>
            </div>
            {inviteCandidateContact.promise && (
              <div style={{ padding: '0.5rem 0.7rem', borderRadius: '8px', background: 'var(--surface-muted)', fontSize: '0.82rem', fontStyle: 'italic', marginBottom: '0.8rem', borderLeft: '3px solid var(--primary)' }}>
                📅 &ldquo;{inviteCandidateContact.promise.Note}&rdquo;
              </div>
            )}
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              {inviteCandidateContact.guest.PhoneNumber ? (
                <>
                  <a
                    href={`https://wa.me/${cleanPhoneForWhatsapp(inviteCandidateContact.guest.PhoneNumber)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn"
                    style={{ background: '#22c55e', color: '#fff', textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                  >
                    💬 WhatsApp ({inviteCandidateContact.guest.PhoneNumber})
                  </a>
                  <a
                    href={`tel:${inviteCandidateContact.guest.PhoneNumber}`}
                    className="btn btn-outline"
                    style={{ textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                  >
                    📞 Telefon ile Ara
                  </a>
                </>
              ) : (
                <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', textAlign: 'center' }}>Kayıtlı telefon yok.</div>
              )}
              {inviteCandidateContact.guest.InstagramLink && (
                <a
                  href={inviteCandidateContact.guest.InstagramLink.startsWith('http') ? inviteCandidateContact.guest.InstagramLink : `https://instagram.com/${extractInstagramUsername(inviteCandidateContact.guest.InstagramLink) || inviteCandidateContact.guest.InstagramLink.replace(/^@/, '')}`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn"
                  style={{ background: 'linear-gradient(45deg, #f09433 0%, #dc2743 50%, #bc1888 100%)', color: '#fff', textAlign: 'center', textDecoration: 'none', fontWeight: 700 }}
                >
                  📸 Instagram Profili / DM
                </a>
              )}
              <button
                type="button"
                className={inviteCandidateContact.guest.LastInvitedAt ? 'btn btn-outline' : 'btn btn-primary'}
                style={inviteCandidateContact.guest.LastInvitedAt ? { color: '#7c3aed', borderColor: 'rgba(139,92,246,0.5)', fontWeight: 700 } : undefined}
                onClick={async () => {
                  const done = await handleMarkCandidateInvited(inviteCandidateContact.guest.GuestID, inviteCandidateContact.promise || null);
                  if (done) setInviteCandidateContact(null);
                }}
              >
                {inviteCandidateContact.guest.LastInvitedAt ? '↩️ Daveti Kaldır' : '📩 Davet Edildi Olarak İşaretle'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </section>
  );
}
