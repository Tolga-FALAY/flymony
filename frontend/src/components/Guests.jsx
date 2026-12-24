import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';
import { copyImageToClipboard, getUploadsUrl } from '../utils/chordUtils';
import {
  LOYALTY_LEVELS,
  getLoyaltyMeta,
  getPromiseStatusMeta,
  isPromiseActive,
  formatGuestLocationDisplay,
  formatTrDate,
  normalizeTrText
} from '../utils/guestMeta';
import PromiseModal from './PromiseModal';

const cleanPhoneNumberForWhatsapp = (phone) => {
  if (!phone) return '';
  let cleaned = phone.replace(/\D/g, ''); // strip non-numeric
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

const getInitials = (first, last) => {
  const f = first ? first.charAt(0).toUpperCase() : '';
  const l = last ? last.charAt(0).toUpperCase() : '';
  return `${f}${l}`;
};

const formatGigRelativeTime = (gigDateStr) => {
  if (!gigDateStr) return '';
  const dateObj = new Date(gigDateStr);
  if (isNaN(dateObj.getTime())) return '';

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const gigDate = new Date(dateObj);
  gigDate.setHours(0, 0, 0, 0);

  const diffTime = today - gigDate;
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    return ' (Bugün)';
  } else if (diffDays === -1) {
    return ' (Yarın)';
  } else if (diffDays < -1) {
    return ' (Gelecek)';
  } else if (diffDays === 1) {
    return ' (Dün)';
  } else if (diffDays < 60) {
    return ` (${diffDays} Gün)`;
  } else if (diffDays < 365) {
    const months = Math.floor(diffDays / 30);
    const days = diffDays % 30;
    if (days > 0) {
      return ` (${months} Ay, ${days} Gün)`;
    } else {
      return ` (${months} Ay)`;
    }
  } else {
    const years = Math.floor(diffDays / 365);
    const remDays = diffDays % 365;
    const months = Math.floor(remDays / 30);
    const days = remDays % 30;

    let parts = [`${years} Yıl`];
    if (months > 0) parts.push(`${months} Ay`);
    if (days > 0) parts.push(`${days} Gün`);

    return ` (${parts.join(', ')})`;
  }
};

export default function Guests() {
  const [guests, setGuests] = useState([]);
  const [schools, setSchools] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [locationCities, setLocationCities] = useState([]);
  const [locationDistricts, setLocationDistricts] = useState([]);
  const [guestPromises, setGuestPromises] = useState([]);
  const [quickParamModal, setQuickParamModal] = useState(null); // { type: 'school'|'department'|'cyCity'|'cyDistrict'|'trCity'|'trDistrict', value: '', parentCityId?: number }
  const [promiseModalState, setPromiseModalState] = useState({ isOpen: false, editingPromise: null, lockedGuest: null });
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingGuest, setEditingGuest] = useState(null);
  const [contactGuest, setContactGuest] = useState(null);
  const [gigsModalGuest, setGigsModalGuest] = useState(null);
  const [fullscreenImage, setFullscreenImage] = useState(null);
  const [fullscreenGalleryIndex, setFullscreenGalleryIndex] = useState(null);
  const [noteModalGuest, setNoteModalGuest] = useState(null);
  const [showTRCity, setShowTRCity] = useState(false);
  const [copiedPhotoKey, setCopiedPhotoKey] = useState(null);
  const [listRelatedMenu, setListRelatedMenu] = useState(null); // { guestId, x, y }
  const listLongPressTimerRef = useRef(null);
  const listLongPressPosRef = useRef(null);
  const listLongPressTriggeredRef = useRef(false);

  useEffect(() => {
    return () => {
      if (listLongPressTimerRef.current) clearTimeout(listLongPressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!listRelatedMenu) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        if (fullscreenImage) return;
        e.preventDefault();
        setListRelatedMenu(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [listRelatedMenu, fullscreenImage]);

  const openListRelatedMenuAt = (guest, clientX, clientY) => {
    if (!guest) return;
    const menuWidth = 300;
    const directIds = (guest.RelatedGuestIDs || []).map(Number);
    const directSet = new Set(directIds);
    const indirectSet = new Set();
    directIds.forEach(dId => {
      const dg = guests.find(item => Number(item.GuestID) === dId);
      if (dg && dg.RelatedGuestIDs) {
        dg.RelatedGuestIDs.forEach(indId => {
          const n = Number(indId);
          if (n !== Number(guest.GuestID) && !directSet.has(n)) {
            indirectSet.add(n);
          }
        });
      }
    });
    const totalCount = directIds.length + indirectSet.size;
    const estimatedHeight = Math.min(window.innerHeight - 24, 110 + totalCount * 36);
    const x = Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - menuWidth - 12));
    const y = Math.min(Math.max(12, clientY), Math.max(12, window.innerHeight - estimatedHeight - 12));
    setListRelatedMenu({ guestId: Number(guest.GuestID), x, y });
  };

  const handleListGuestContextMenu = (e, guest) => {
    e.preventDefault();
    e.stopPropagation();
    openListRelatedMenuAt(guest, e.clientX, e.clientY);
  };

  const handleListGuestTouchStart = (e, guest) => {
    if (!e.touches || e.touches.length !== 1) return;
    const touch = e.touches[0];
    listLongPressPosRef.current = { x: touch.clientX, y: touch.clientY };
    listLongPressTriggeredRef.current = false;
    if (listLongPressTimerRef.current) clearTimeout(listLongPressTimerRef.current);
    listLongPressTimerRef.current = setTimeout(() => {
      listLongPressTriggeredRef.current = true;
      openListRelatedMenuAt(guest, touch.clientX, touch.clientY);
    }, 450);
  };

  const handleListGuestTouchMove = (e) => {
    if (!listLongPressTimerRef.current || !listLongPressPosRef.current || !e.touches || !e.touches[0]) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - listLongPressPosRef.current.x);
    const dy = Math.abs(touch.clientY - listLongPressPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearTimeout(listLongPressTimerRef.current);
      listLongPressTimerRef.current = null;
    }
  };

  const handleListGuestTouchEnd = () => {
    if (listLongPressTimerRef.current) {
      clearTimeout(listLongPressTimerRef.current);
      listLongPressTimerRef.current = null;
    }
  };

  const handleCopyPhoto = async (photoSrc, key = 'photo') => {
    const ok = await copyImageToClipboard(photoSrc);
    if (ok) {
      setCopiedPhotoKey(key);
      setTimeout(() => setCopiedPhotoKey(prev => (prev === key ? null : prev)), 2000);
    }
  };

  // Sorting configuration
  const [sortConfig, setSortConfig] = useState({ key: 'CreatedAt', direction: 'desc' });

  // Filter States
  const [filterName, setFilterName] = useState('');
  const [filterCity, setFilterCity] = useState('');
  const [filterSchoolDept, setFilterSchoolDept] = useState('');
  const [filterNotes, setFilterNotes] = useState('');
  const [filterBirthMonth, setFilterBirthMonth] = useState('');
  const [filterLoyalty, setFilterLoyalty] = useState('');
  const [filterHasPromise, setFilterHasPromise] = useState(false);
  const [filterIsMusician, setFilterIsMusician] = useState(false);

  const clearAllFilters = () => {
    setFilterName('');
    setFilterCity('');
    setFilterSchoolDept('');
    setFilterNotes('');
    setFilterBirthMonth('');
    setFilterLoyalty('');
    setFilterHasPromise(false);
    setFilterIsMusician(false);
  };

  // Paste section target configuration
  const [activePasteSection, setActivePasteSection] = useState('profile');
  const [relationSearch, setRelationSearch] = useState('');
  const [selectedRelationId, setSelectedRelationId] = useState('');

  const [formData, setFormData] = useState({
    FirstName: '',
    LastName: '',
    PhoneNumber: '',
    City: '',
    CityTR: '',
    CyprusCityID: '',
    CyprusDistrictID: '',
    TurkeyCityID: '',
    TurkeyDistrictID: '',
    SchoolID: '',
    DepartmentID: '',
    LoyaltyLevel: 0,
    InstagramLink: '',
    Notes: '',
    ProfilePicture: '',
    BirthDateDay: '',
    BirthDateMonth: '',
    BirthDateYear: '',
    Photos: [],
    RelatedGuestIDs: [],
    IsMusician: false
  });

  const getIndirectRelations = () => {
    if (!formData.RelatedGuestIDs || formData.RelatedGuestIDs.length === 0) return [];

    const indirectIds = new Set();
    const directIdsNum = formData.RelatedGuestIDs.map(Number);

    directIdsNum.forEach(directId => {
      const directGuest = guests.find(g => Number(g.GuestID) === directId);
      if (directGuest && directGuest.RelatedGuestIDs) {
        directGuest.RelatedGuestIDs.forEach(indirectId => {
          const indirectIdNum = Number(indirectId);
          // Exclude self (the editing guest)
          if (editingGuest && Number(editingGuest.GuestID) === indirectIdNum) return;
          // Exclude direct relations of the editing guest
          if (directIdsNum.includes(indirectIdNum)) return;

          indirectIds.add(indirectIdNum);
        });
      }
    });

    return Array.from(indirectIds).map(id => guests.find(g => Number(g.GuestID) === id)).filter(Boolean);
  };

  const profileCameraInputRef = useRef(null);
  const profileBrowseInputRef = useRef(null);
  const galleryCameraInputRef = useRef(null);
  const galleryBrowseInputRef = useRef(null);
  const initialFormSnapshotRef = useRef('');

  const serializeGuestFormData = (data) => JSON.stringify({
    FirstName: String(data?.FirstName ?? ''),
    LastName: String(data?.LastName ?? ''),
    PhoneNumber: String(data?.PhoneNumber ?? ''),
    City: String(data?.City ?? ''),
    CityTR: String(data?.CityTR ?? ''),
    CyprusCityID: String(data?.CyprusCityID ?? ''),
    CyprusDistrictID: String(data?.CyprusDistrictID ?? ''),
    TurkeyCityID: String(data?.TurkeyCityID ?? ''),
    TurkeyDistrictID: String(data?.TurkeyDistrictID ?? ''),
    SchoolID: String(data?.SchoolID ?? ''),
    DepartmentID: String(data?.DepartmentID ?? ''),
    LoyaltyLevel: Number(data?.LoyaltyLevel || 0),
    InstagramLink: String(data?.InstagramLink ?? ''),
    Notes: String(data?.Notes ?? ''),
    ProfilePicture: String(data?.ProfilePicture ?? ''),
    BirthDateDay: String(data?.BirthDateDay ?? ''),
    BirthDateMonth: String(data?.BirthDateMonth ?? ''),
    BirthDateYear: String(data?.BirthDateYear ?? ''),
    Photos: data?.Photos || [],
    RelatedGuestIDs: (data?.RelatedGuestIDs || []).map(String),
    IsMusician: Boolean(data?.IsMusician)
  });

  useEffect(() => {
    const syncFromStore = () => {
      setGuests([...store.guests]);
      setSchools([...store.schools]);
      setDepartments([...store.departments]);
      setLocationCities([...store.locationCities]);
      setLocationDistricts([...store.locationDistricts]);
      setGuestPromises([...store.guestPromises]);
    };
    if (store.isLoaded) {
      syncFromStore();
    } else {
      store.load().then(syncFromStore);
    }
    window.addEventListener('store-updated', syncFromStore);
    return () => window.removeEventListener('store-updated', syncFromStore);
  }, []);

  useEffect(() => {
    const handleGlobalPaste = async (event) => {
      if (!isModalOpen) return;
      if (document.activeElement && document.activeElement.name === 'Notes') {
        return;
      }

      const items = (event.clipboardData || event.originalEvent.clipboardData).items;
      let imageFile = null;
      for (const item of items) {
        if (item.type.indexOf('image') !== -1) {
          imageFile = item.getAsFile();
          break;
        }
      }

      if (imageFile) {
        event.preventDefault();
        try {
          if (activePasteSection === 'profile') {
            const fullBase64 = await readFileAsDataUrl(imageFile);
            setFormData(prev => ({ ...prev, ProfilePicture: fullBase64 }));
          } else if (activePasteSection === 'gallery') {
            const compressedBase64 = await compressImage(imageFile, 800, 800, 0.7);
            setFormData(prev => ({
              ...prev,
              Photos: [...prev.Photos, compressedBase64]
            }));
          }
        } catch (err) {
          alert("Görsel yapıştırılırken hata oluştu: " + err.message);
        }
      }
    };

    document.addEventListener('paste', handleGlobalPaste);
    return () => {
      document.removeEventListener('paste', handleGlobalPaste);
    };
  }, [isModalOpen, activePasteSection]);

  // ESC key listener for single fullscreen image modal
  useEffect(() => {
    if (!fullscreenImage) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        setFullscreenImage(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenImage]);

  // Keyboard navigation & ESC for fullscreen guest gallery
  useEffect(() => {
    if (fullscreenGalleryIndex === null) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc' || e.keyCode === 27) {
        e.preventDefault();
        e.stopPropagation();
        setFullscreenGalleryIndex(null);
      } else if (e.key === 'ArrowLeft') {
        if (formData.Photos && formData.Photos.length > 1) {
          setFullscreenGalleryIndex(prev => (prev > 0 ? prev - 1 : formData.Photos.length - 1));
        }
      } else if (e.key === 'ArrowRight') {
        if (formData.Photos && formData.Photos.length > 1) {
          setFullscreenGalleryIndex(prev => (prev < formData.Photos.length - 1 ? prev + 1 : 0));
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenGalleryIndex, formData.Photos]);

  const openModal = (guest = null) => {
    setRelationSearch('');
    setSelectedRelationId('');
    let initialData;
    if (guest) {
      setEditingGuest(guest);
      initialData = {
        FirstName: guest.FirstName,
        LastName: guest.LastName,
        PhoneNumber: guest.PhoneNumber || '',
        City: guest.City || '',
        CityTR: guest.CityTR || '',
        CyprusCityID: guest.CyprusCityID ? String(guest.CyprusCityID) : '',
        CyprusDistrictID: guest.CyprusDistrictID ? String(guest.CyprusDistrictID) : '',
        TurkeyCityID: guest.TurkeyCityID ? String(guest.TurkeyCityID) : '',
        TurkeyDistrictID: guest.TurkeyDistrictID ? String(guest.TurkeyDistrictID) : '',
        SchoolID: guest.SchoolID ? String(guest.SchoolID) : '',
        DepartmentID: guest.DepartmentID ? String(guest.DepartmentID) : '',
        LoyaltyLevel: Number(guest.LoyaltyLevel || 0),
        InstagramLink: guest.InstagramLink || '',
        Notes: guest.Notes || '',
        ProfilePicture: guest.ProfilePicture || '',
        BirthDateDay: guest.BirthDateDay || '',
        BirthDateMonth: guest.BirthDateMonth || '',
        BirthDateYear: guest.BirthDateYear || '',
        Photos: guest.Photos || [],
        RelatedGuestIDs: (guest.RelatedGuestIDs || []).map(String),
        IsMusician: guest.IsMusician ? true : false
      };
    } else {
      setEditingGuest(null);
      initialData = {
        FirstName: '',
        LastName: '',
        PhoneNumber: '',
        City: '',
        CityTR: '',
        CyprusCityID: '',
        CyprusDistrictID: '',
        TurkeyCityID: '',
        TurkeyDistrictID: '',
        SchoolID: '',
        DepartmentID: '',
        LoyaltyLevel: 0,
        InstagramLink: '',
        Notes: '',
        ProfilePicture: '',
        BirthDateDay: '',
        BirthDateMonth: '',
        BirthDateYear: '',
        Photos: [],
        RelatedGuestIDs: [],
        IsMusician: false
      };
    }
    setFormData(initialData);
    initialFormSnapshotRef.current = serializeGuestFormData(initialData);
    setIsModalOpen(true);
  };

  const openQuickAddParam = (type, parentCityId = null) => {
    if ((type === 'cyDistrict' || type === 'trDistrict') && !parentCityId) {
      alert('Önce bir şehir seçmelisiniz.');
      return;
    }
    setQuickParamModal({ type, value: '', parentCityId: parentCityId ? Number(parentCityId) : null });
  };

  const handleQuickAddParamSubmit = async (e) => {
    e.preventDefault();
    if (!quickParamModal) return;
    const trimmed = (quickParamModal.value || '').trim();
    if (!trimmed) {
      alert('Alan boş bırakılamaz.');
      return;
    }
    try {
      if (quickParamModal.type === 'school') {
        const created = await api.createSchool({ SchoolName: trimmed });
        store.addSchool(created);
        setFormData(prev => ({ ...prev, SchoolID: String(created.SchoolID) }));
      } else if (quickParamModal.type === 'department') {
        const created = await api.createDepartment({ DepartmentName: trimmed });
        store.addDepartment(created);
        setFormData(prev => ({ ...prev, DepartmentID: String(created.DepartmentID) }));
      } else if (quickParamModal.type === 'cyCity') {
        const created = await api.createLocationCity({ Country: 'CY', CityName: trimmed });
        store.addLocationCity(created);
        setFormData(prev => ({ ...prev, CyprusCityID: String(created.LocationCityID), CyprusDistrictID: '' }));
      } else if (quickParamModal.type === 'cyDistrict') {
        const created = await api.createLocationDistrict({ LocationCityID: quickParamModal.parentCityId, DistrictName: trimmed });
        store.addLocationDistrict(created);
        setFormData(prev => ({ ...prev, CyprusDistrictID: String(created.LocationDistrictID) }));
      } else if (quickParamModal.type === 'trCity') {
        const created = await api.createLocationCity({ Country: 'TR', CityName: trimmed });
        store.addLocationCity(created);
        setFormData(prev => ({ ...prev, TurkeyCityID: String(created.LocationCityID), TurkeyDistrictID: '' }));
      } else if (quickParamModal.type === 'trDistrict') {
        const created = await api.createLocationDistrict({ LocationCityID: quickParamModal.parentCityId, DistrictName: trimmed });
        store.addLocationDistrict(created);
        setFormData(prev => ({ ...prev, TurkeyDistrictID: String(created.LocationDistrictID) }));
      }
      setQuickParamModal(null);
    } catch (err) {
      alert(err.message);
    }
  };

  const [returnGigId, setReturnGigId] = useState(null);

  useEffect(() => {
    const handleOpenExternal = (e) => {
      const gigId = e.detail?.returnToGigId || null;
      setReturnGigId(gigId);

      if (e.detail && e.detail.guest) {
        openModal(e.detail.guest);
      } else if (e.detail && e.detail.guestId) {
        const targetId = Number(e.detail.guestId);
        const guestObj = (guests || []).find(g => Number(g.GuestID || g.id) === targetId) ||
          (store.guests || []).find(g => Number(g.GuestID || g.id) === targetId);
        if (guestObj) {
          openModal(guestObj);
        } else {
          openModal();
        }
      } else {
        openModal();
      }
    };
    window.addEventListener('open-guest-modal-from-external', handleOpenExternal);
    return () => window.removeEventListener('open-guest-modal-from-external', handleOpenExternal);
  }, [guests]);

  const closeModal = () => {
    setIsModalOpen(false);
    setFullscreenGalleryIndex(null);
    setEditingGuest(null);
    setRelationSearch('');
    setSelectedRelationId('');
    if (typeof window.onGuestCreated === 'function') {
      window.onGuestCreated = null;
    }
    if (returnGigId) {
      const gigToReturn = returnGigId;
      setReturnGigId(null);
      window.dispatchEvent(new CustomEvent('open-gig-from-guest', { detail: { gigId: gigToReturn, resumeDraft: true } }));
    }
  };

  const handleRequestCloseModal = () => {
    if (serializeGuestFormData(formData) !== initialFormSnapshotRef.current) {
      if (!window.confirm('Kaydetmeden çıkmak ister misiniz?')) {
        return;
      }
    }
    closeModal();
  };

  const handleNavigateToRelatedGuest = (targetGuest) => {
    if (serializeGuestFormData(formData) !== initialFormSnapshotRef.current) {
      if (!window.confirm('Kaydetmeden çıkmak ister misiniz?')) {
        return;
      }
    }
    openModal(targetGuest);
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  // Read file/blob as DataURL directly without downsizing or quality loss
  const readFileAsDataUrl = (fileOrBlob) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (event) => resolve(event.target.result);
      reader.onerror = (err) => reject(err);
      reader.readAsDataURL(fileOrBlob);
    });
  };

  // HTML5 Canvas client-side image compression
  const compressImage = (file, maxWidth, maxHeight, quality = 0.7) => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.readAsDataURL(file);
      reader.onload = (event) => {
        const img = new Image();
        img.src = event.target.result;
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
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          resolve(dataUrl);
        };
        img.onerror = (err) => reject(err);
      };
      reader.onerror = (err) => reject(err);
    });
  };

  // Profile Picture Handlers (Original full size, no dimension restriction)
  const handleProfilePictureUpload = async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const originalBase64 = await readFileAsDataUrl(file);
      setFormData(prev => ({ ...prev, ProfilePicture: originalBase64 }));
    } catch (err) {
      alert("Profil resmi işlenirken hata oluştu: " + err.message);
    }
    e.target.value = '';
  };

  const removeProfilePicture = () => {
    setFormData(prev => ({ ...prev, ProfilePicture: '' }));
  };

  // Multi-photo Gallery Handlers
  const handleGalleryPhotosUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    try {
      const uploadPromises = files.map(file => compressImage(file, 800, 800, 0.7));
      const compressedImages = await Promise.all(uploadPromises);
      setFormData(prev => ({
        ...prev,
        Photos: [...prev.Photos, ...compressedImages]
      }));
    } catch (err) {
      alert("Galeri resimleri işlenirken hata oluştu: " + err.message);
    }
  };

  const removeGalleryPhoto = (indexToRemove) => {
    setFormData(prev => ({
      ...prev,
      Photos: prev.Photos.filter((_, idx) => idx !== indexToRemove)
    }));
  };

  const pasteProfilePicture = async () => {
    setActivePasteSection('profile');
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        throw new Error("Tarayıcı doğrudan pano okuma özelliğini desteklemiyor.");
      }
      const clipboardItems = await navigator.clipboard.read();
      let found = false;
      for (const item of clipboardItems) {
        for (const type of item.types) {
          if (type.startsWith('image/')) {
            const blob = await item.getType(type);
            const originalBase64 = await readFileAsDataUrl(blob);
            setFormData(prev => ({ ...prev, ProfilePicture: originalBase64 }));
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        alert("Panoda doğrudan okunabilir bir görsel bulunamadı.\n\nEğer Windows Explorer'dan bir dosya kopyaladıysanız, lütfen modal açıkken klavyenizden CTRL+V tuşlarına basarak yapıştırın!");
      }
    } catch (err) {
      alert("Doğrudan pano okuma engellendi (Güvenlik Kısıtlaması).\n\nLütfen görselinizi yapıştırmak için klavyenizden CTRL+V kısayolunu kullanın!");
    }
  };

  const pasteGalleryPhoto = async () => {
    setActivePasteSection('gallery');
    try {
      if (!navigator.clipboard || !navigator.clipboard.read) {
        throw new Error("Tarayıcı doğrudan pano okuma özelliğini desteklemiyor.");
      }
      const clipboardItems = await navigator.clipboard.read();
      let found = false;
      for (const item of clipboardItems) {
        for (const type of item.types) {
          if (type.startsWith('image/')) {
            const blob = await item.getType(type);
            const compressedBase64 = await compressImage(blob, 800, 800, 0.7);
            setFormData(prev => ({
              ...prev,
              Photos: [...prev.Photos, compressedBase64]
            }));
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        alert("Panoda doğrudan okunabilir bir görsel bulunamadı.\n\nEğer Windows Explorer'dan bir dosya kopyaladıysanız, lütfen modal açıkken klavyenizden CTRL+V tuşlarına basarak yapıştırın!");
      }
    } catch (err) {
      alert("Doğrudan pano okuma engellendi (Güvenlik Kısıtlaması).\n\nLütfen görselinizi yapıştırmak için klavyenizden CTRL+V kısayolunu kullanın!");
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    // Validation for optional date of birth:
    // If any date field is selected, Day and Month are mandatory, Year is optional.
    const { BirthDateDay, BirthDateMonth, BirthDateYear } = formData;
    if (BirthDateDay || BirthDateMonth || BirthDateYear) {
      if (!BirthDateDay || !BirthDateMonth) {
        alert("Doğum tarihi giriliyorsa Gün ve Ay alanları zorunludur!");
        return;
      }
    }

    // Duplicate check: check if FirstName & LastName already exists (case-insensitive, trimmed)
    const normalizedFirstName = formData.FirstName.trim().toLowerCase();
    const normalizedLastName = formData.LastName.trim().toLowerCase();
    const existingGuest = guests.find(g =>
      (!editingGuest || g.GuestID !== editingGuest.GuestID) &&
      g.FirstName.trim().toLowerCase() === normalizedFirstName &&
      g.LastName.trim().toLowerCase() === normalizedLastName
    );

    if (existingGuest) {
      alert("Bu isimde bir misafir zaten kayıtlı!");
      const goToExisting = window.confirm("İlgili kayda gitmek ister misiniz?");
      if (goToExisting) {
        openModal(existingGuest);
      } else {
        closeModal();
      }
      return;
    }

    try {
      const schoolIdNum = formData.SchoolID ? Number(formData.SchoolID) : null;
      const departmentIdNum = formData.DepartmentID ? Number(formData.DepartmentID) : null;
      const schoolName = schoolIdNum ? (schools.find(s => s.SchoolID === schoolIdNum)?.SchoolName || '') : '';
      const departmentName = departmentIdNum ? (departments.find(d => d.DepartmentID === departmentIdNum)?.DepartmentName || '') : '';

      const cyCityIdNum = formData.CyprusCityID ? Number(formData.CyprusCityID) : null;
      const cyDistIdNum = cyCityIdNum && formData.CyprusDistrictID ? Number(formData.CyprusDistrictID) : null;
      const trCityIdNum = formData.TurkeyCityID ? Number(formData.TurkeyCityID) : null;
      const trDistIdNum = trCityIdNum && formData.TurkeyDistrictID ? Number(formData.TurkeyDistrictID) : null;

      const cyCityName = cyCityIdNum ? (locationCities.find(c => c.LocationCityID === cyCityIdNum)?.CityName || '') : '';
      const cyDistName = cyDistIdNum ? (locationDistricts.find(d => d.LocationDistrictID === cyDistIdNum)?.DistrictName || '') : '';
      const trCityName = trCityIdNum ? (locationCities.find(c => c.LocationCityID === trCityIdNum)?.CityName || '') : '';
      const trDistName = trDistIdNum ? (locationDistricts.find(d => d.LocationDistrictID === trDistIdNum)?.DistrictName || '') : '';

      const computedCity = cyCityName ? (cyDistName ? `${cyCityName}\n${cyDistName}` : cyCityName) : (formData.City || '');
      const computedCityTR = trCityName ? (trDistName ? `${trCityName}\n${trDistName}` : trCityName) : (formData.CityTR || '');

      const payload = {
        ...formData,
        City: computedCity,
        CityTR: computedCityTR,
        CyprusCityID: cyCityIdNum,
        CyprusDistrictID: cyDistIdNum,
        TurkeyCityID: trCityIdNum,
        TurkeyDistrictID: trDistIdNum,
        SchoolID: schoolIdNum,
        DepartmentID: departmentIdNum,
        LoyaltyLevel: Number(formData.LoyaltyLevel || 0),
        IsMusician: formData.IsMusician ? 1 : 0,
        RelatedGuestIDs: (formData.RelatedGuestIDs || []).map(Number)
      };
      if (editingGuest) {
        const updateResult = await api.updateGuest(editingGuest.GuestID, payload);
        const finalPic = updateResult?.ProfilePicture || payload.ProfilePicture;
        const finalPhotos = updateResult?.Photos || payload.Photos;
        // Store'u güncelle — Firestore okuma YOK
        store.updateGuest(editingGuest.GuestID, {
          ...payload,
          CyprusCityName: cyCityName,
          CyprusDistrictName: cyDistName,
          TurkeyCityName: trCityName,
          TurkeyDistrictName: trDistName,
          SchoolName: schoolName,
          DepartmentName: departmentName,
          ProfilePicture: finalPic,
          Photos: finalPhotos,
          IsMusician: formData.IsMusician,
          GuestID: editingGuest.GuestID,
          FullName: `${payload.FirstName} ${payload.LastName}`.trim()
        });
      } else {
        const result = await api.createGuest(payload);
        const finalPic = result?.ProfilePicture || payload.ProfilePicture;
        const finalPhotos = result?.Photos || payload.Photos;
        store.addGuest({
          ...payload,
          CyprusCityName: cyCityName,
          CyprusDistrictName: cyDistName,
          TurkeyCityName: trCityName,
          TurkeyDistrictName: trDistName,
          SchoolName: schoolName,
          DepartmentName: departmentName,
          ProfilePicture: finalPic,
          Photos: finalPhotos,
          IsMusician: formData.IsMusician,
          GuestID: result.GuestID,
          FullName: `${payload.FirstName} ${payload.LastName}`.trim(),
          CreatedAt: new Date().toISOString(),
          UpdatedAt: new Date().toISOString()
        });
        if (typeof window.onGuestCreated === 'function') {
          window.onGuestCreated(result.GuestID);
          window.onGuestCreated = null;
        }
      }
      closeModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDelete = async (id) => {
    try {
      const targetId = Number(id);

      // 1. Sahne kontrolü
      const isLinkedToGig = (store.gigs || []).some(gig =>
        (gig.Guests || []).some(g => Number(g.GuestID ?? g.guestId) === targetId)
      );
      if (isLinkedToGig) {
        alert("Bu misafir en az bir sahnede kayıtlı. Bu misafir kaydını silmek için, öncelikle bu misafir kaydını tüm sahnelerden çıkarmanız gerekir.");
        return;
      }

      // 2. İstek kaydı kontrolü
      const isLinkedToRequest = (store.requests || []).some(r =>
        (r.GuestIDs || []).map(Number).includes(targetId)
      );
      if (isLinkedToRequest) {
        alert("Bu misafir en az bir istek kaydında kayıtlı. Bu misafir kaydını silmek için, öncelikle bu misafir kaydını tüm istek kayıtlarından çıkarmanız gerekir.");
        return;
      }

      // 3. Misafir ilişkisi kontrolü
      const targetGuest = (store.guests || []).find(g => Number(g.GuestID) === targetId);
      const hasRelatedGuests =
        (targetGuest && Array.isArray(targetGuest.RelatedGuestIDs) && targetGuest.RelatedGuestIDs.length > 0) ||
        (store.guests || []).some(g =>
          Number(g.GuestID) !== targetId &&
          (g.RelatedGuestIDs || []).map(Number).includes(targetId)
        );
      if (hasRelatedGuests) {
        alert("Bu misafir en az bir başka misafir ile ilişkili. Bu misafir kaydını silmek için, öncelikle tüm misafir ilişkilerini kaldırmanız gerekir.");
        return;
      }

      if (window.confirm('Bu misafiri silmek istediğinize emin misiniz?')) {
        await api.deleteGuest(id);
        store.removeGuest(targetId);
      }
    } catch (err) {
      alert(err.message);
    }
  };

  // Helpers
  const getInitials = (first, last) => {
    const f = first ? first.charAt(0).toUpperCase() : '';
    const l = last ? last.charAt(0).toUpperCase() : '';
    return `${f}${l}`;
  };

  // Age Calculator Helper
  const calculateAge = (day, month, year) => {
    if (!day || !month || !year) return null;
    const d = parseInt(day, 10);
    const m = parseInt(month, 10);
    const y = parseInt(year, 10);
    if (isNaN(d) || isNaN(m) || isNaN(y)) return null;

    const today = new Date();
    let age = today.getFullYear() - y;
    const currentMonth = today.getMonth() + 1;
    const currentDay = today.getDate();

    if (currentMonth < m || (currentMonth === m && currentDay < d)) {
      age--;
    }
    return age >= 0 ? age : null;
  };

  const formatBirthDate = (day, month, year) => {
    if (!day || !month) return '-';
    const months = [
      "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
      "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"
    ];
    const monthName = months[parseInt(month) - 1] || month;
    const age = calculateAge(day, month, year);
    return (
      <div style={{ lineHeight: 1.2, fontSize: '0.85rem', textAlign: 'center' }}>
        <div>{day} {monthName}</div>
        {year && <div style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500, whiteSpace: 'nowrap' }}>{year}{age !== null ? ` (${age})` : ''}</div>}
      </div>
    );
  };

  const formatDDMMYYYY = (dateVal) => {
    if (!dateVal) return '-';
    const d = new Date(dateVal);
    if (isNaN(d.getTime())) return '-';
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}.${month}.${year}`;
  };

  const renderCityMultiLine = (cityStr) => {
    if (!cityStr || !cityStr.trim()) return '-';
    const lines = cityStr.trim().split('\n').filter(l => l.trim().length > 0);
    if (lines.length === 0) return '-';
    const line1 = lines[0];
    const restLines = lines.slice(1);
    return (
      <div style={{ textAlign: 'center', lineHeight: 1.25 }}>
        <div style={{ fontSize: '0.85rem' }}>{line1}</div>
        {restLines.map((l, idx) => (
          <div key={idx} style={{ fontSize: '0.76rem', color: 'var(--text-muted)', fontWeight: 500 }}>
            {l}
          </div>
        ))}
      </div>
    );
  };

  const renderRegistrationMeta = (createdAtStr) => {
    if (!createdAtStr) return null;
    const created = new Date(createdAtStr);
    if (isNaN(created.getTime())) return null;

    const now = new Date();
    const diffTime = Math.max(0, now.getTime() - created.getTime());
    const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));

    let timeAgoStr = '';
    if (diffDays < 60) {
      timeAgoStr = `${diffDays} Gün`;
    } else if (diffDays < 365) {
      const months = Math.floor(diffDays / 30);
      const days = diffDays % 30;
      if (days === 0) timeAgoStr = `${months} Ay`;
      else timeAgoStr = `${months} Ay, ${days} Gün`;
    } else {
      const years = Math.floor(diffDays / 365);
      const remDays = diffDays % 365;
      const months = Math.floor(remDays / 30);
      const days = remDays % 30;

      const parts = [`${years} Yıl`];
      if (months > 0) parts.push(`${months} Ay`);
      if (days > 0) parts.push(`${days} Gün`);
      timeAgoStr = parts.join(', ');
    }

    const dayStr = String(created.getDate()).padStart(2, '0');
    const monthStr = String(created.getMonth() + 1).padStart(2, '0');
    const yearStr = created.getFullYear();
    const formattedDate = `${dayStr}.${monthStr}.${yearStr}`;

    return `📅 Kayıt: ${formattedDate} (${timeAgoStr} önce)`;
  };

  // 3-Line Phone Formatter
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

  // Generate Year Array from current year down to 1920
  const currentYear = new Date().getFullYear();
  const years = [];
  for (let y = currentYear; y >= 1920; y--) {
    years.push(y);
  }

  const guestGigMetaMap = useMemo(() => {
    const map = new Map();
    const allGigs = store.gigs || [];
    for (const gig of allGigs) {
      const dateStr = gig.GigDate || gig.gigDate || '';
      const dateMs = dateStr ? new Date(dateStr).getTime() : NaN;
      const seenInGig = new Set();
      for (const gg of (gig.Guests || [])) {
        const gid = Number(gg.GuestID || gg.guestId);
        if (!gid || seenInGig.has(gid)) continue;
        seenInGig.add(gid);
        const cur = map.get(gid) || { count: 0, lastGigMs: null, lastGigDate: '' };
        cur.count += 1;
        if (!isNaN(dateMs) && (cur.lastGigMs === null || dateMs > cur.lastGigMs)) {
          cur.lastGigMs = dateMs;
          cur.lastGigDate = dateStr;
        }
        map.set(gid, cur);
      }
    }
    return map;
  }, [guests, store.gigs]);

  const getGuestGigCount = (guestId) => {
    return guestGigMetaMap.get(Number(guestId))?.count || 0;
  };

  const getGuestLastGigMeta = (guestId) => {
    return guestGigMetaMap.get(Number(guestId)) || { count: 0, lastGigMs: null, lastGigDate: '' };
  };

  const getGuestAttendedGigs = (guestId) => {
    const targetId = Number(guestId);
    if (!store.gigs || store.gigs.length === 0) return [];
    const list = store.gigs.filter(gig =>
      (gig.Guests || []).some(g => Number(g.GuestID || g.guestId) === targetId)
    );
    return list.sort((a, b) => new Date(b.GigDate || b.gigDate).getTime() - new Date(a.GigDate || a.gigDate).getTime());
  };

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    } else if (sortConfig.key !== key && (key === 'CreatedAt' || key === 'GigCount' || key === 'LastGigDate')) {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const sortedGuests = [...guests].sort((a, b) => {
    let res = 0;
    if (sortConfig.key === 'FullName') {
      const aVal = (a.FullName || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.FullName || '').toLocaleLowerCase('tr-TR');
      res = aVal.localeCompare(bVal, 'tr');
    } else if (sortConfig.key === 'LastGigDate') {
      const lastA = getGuestLastGigMeta(a.GuestID).lastGigMs;
      const lastB = getGuestLastGigMeta(b.GuestID).lastGigMs;
      const hasA = lastA !== null;
      const hasB = lastB !== null;
      // Hiç sahneye gelmeyenler her iki sıralamada da en altta kalsın
      if (hasA && !hasB) return -1;
      if (!hasA && hasB) return 1;
      if (!hasA && !hasB) {
        return (a.FullName || '').toLocaleLowerCase('tr-TR').localeCompare((b.FullName || '').toLocaleLowerCase('tr-TR'), 'tr');
      }
      if (lastA !== lastB) {
        return sortConfig.direction === 'desc' ? (lastB - lastA) : (lastA - lastB);
      }
      return (a.FullName || '').toLocaleLowerCase('tr-TR').localeCompare((b.FullName || '').toLocaleLowerCase('tr-TR'), 'tr');
    } else if (sortConfig.key === 'GigCount') {
      const countA = getGuestGigCount(a.GuestID);
      const countB = getGuestGigCount(b.GuestID);
      if (countA !== countB) {
        res = countA - countB;
      } else {
        const aVal = (a.FullName || '').toLocaleLowerCase('tr-TR');
        const bVal = (b.FullName || '').toLocaleLowerCase('tr-TR');
        res = aVal.localeCompare(bVal, 'tr');
      }
    } else if (sortConfig.key === 'InstagramLink') {
      const getIG = (g) => (g.InstagramLink || g.instagram || '').trim().toLocaleLowerCase('tr-TR');
      const getName = (g) => (g.FullName || `${g.FirstName || ''} ${g.LastName || ''}`).trim().toLocaleLowerCase('tr-TR');

      const igA = getIG(a);
      const igB = getIG(b);
      const hasA = igA.length > 0 && igA !== '-' && igA !== 'null';
      const hasB = igB.length > 0 && igB !== '-' && igB !== 'null';

      if (sortConfig.direction === 'asc') {
        if (hasA && !hasB) return -1;
        if (!hasA && hasB) return 1;
        if (hasA && hasB) return igA.localeCompare(igB, 'tr');
        return getName(a).localeCompare(getName(b), 'tr');
      } else {
        if (!hasA && hasB) return -1;
        if (hasA && !hasB) return 1;
        if (!hasA && !hasB) return getName(a).localeCompare(getName(b), 'tr');
        return igB.localeCompare(igA, 'tr');
      }
    } else if (sortConfig.key === 'BirthDate') {
      const hasA = a.BirthDateDay && a.BirthDateMonth;
      const hasB = b.BirthDateDay && b.BirthDateMonth;
      if (!hasA && !hasB) return 0;
      if (!hasA) return 1;
      if (!hasB) return -1;

      if (Number(a.BirthDateMonth) !== Number(b.BirthDateMonth)) {
        res = Number(a.BirthDateMonth) - Number(b.BirthDateMonth);
      } else {
        res = Number(a.BirthDateDay) - Number(b.BirthDateDay);
      }
    } else if (sortConfig.key === 'City') {
      const cityA = (showTRCity ? (a.CityTR || '') : (a.City || '')).trim();
      const cityB = (showTRCity ? (b.CityTR || '') : (b.City || '')).trim();
      const hasA = cityA.length > 0;
      const hasB = cityB.length > 0;
      if (hasA && !hasB) res = -1;
      else if (!hasA && hasB) res = 1;
      else res = cityA.toLocaleLowerCase('tr-TR').localeCompare(cityB.toLocaleLowerCase('tr-TR'), 'tr');
    } else if (sortConfig.key === 'CreatedAt') {
      const timeA = a.CreatedAt ? new Date(a.CreatedAt).getTime() : Number(a.GuestID || 0);
      const timeB = b.CreatedAt ? new Date(b.CreatedAt).getTime() : Number(b.GuestID || 0);
      res = timeA - timeB;
    }
    return sortConfig.direction === 'asc' ? res : -res;
  });

  const filteredGuests = sortedGuests.filter(guest => {
    // 1. Name & Surname filter
    if (filterName) {
      const searchName = filterName.toLocaleLowerCase('tr-TR');
      const fullName = (guest.FullName || '').toLocaleLowerCase('tr-TR');
      if (!fullName.includes(searchName)) {
        return false;
      }
    }

    // 2. City filter (searches parametric + legacy Cyprus and Turkey city/district)
    if (filterCity && filterCity.trim()) {
      const searchCity = normalizeTrText(filterCity);
      const cyText = normalizeTrText(formatGuestLocationDisplay(guest, 'CY') + ' ' + (guest.City || ''));
      const trText = normalizeTrText(formatGuestLocationDisplay(guest, 'TR') + ' ' + (guest.CityTR || ''));
      if (!cyText.includes(searchCity) && !trText.includes(searchCity)) {
        return false;
      }
    }

    // 2b. School / Department filter
    if (filterSchoolDept && filterSchoolDept.trim()) {
      const searchSchoolDept = filterSchoolDept.trim().toLocaleLowerCase('tr-TR');
      const schoolName = (
        guest.SchoolName ||
        (guest.SchoolID ? schools.find(s => Number(s.SchoolID) === Number(guest.SchoolID))?.SchoolName : '') ||
        ''
      ).toLocaleLowerCase('tr-TR');
      const departmentName = (
        guest.DepartmentName ||
        (guest.DepartmentID ? departments.find(d => Number(d.DepartmentID) === Number(guest.DepartmentID))?.DepartmentName : '') ||
        ''
      ).toLocaleLowerCase('tr-TR');
      if (!schoolName.includes(searchSchoolDept) && !departmentName.includes(searchSchoolDept)) {
        return false;
      }
    }

    // 3. Notes filter
    if (filterNotes) {
      const searchNotes = filterNotes.toLocaleLowerCase('tr-TR');
      const notes = (guest.Notes || '').toLocaleLowerCase('tr-TR');
      if (!notes.includes(searchNotes)) {
        return false;
      }
    }

    // 3. Birth Month filter
    if (filterBirthMonth) {
      if (Number(guest.BirthDateMonth) !== Number(filterBirthMonth)) {
        return false;
      }
    }

    // 4. Musician filter
    if (filterIsMusician) {
      if (!guest.IsMusician) {
        return false;
      }
    }

    // 5. Loyalty filter
    if (filterLoyalty) {
      const lvl = Number(guest.LoyaltyLevel || 0);
      if (filterLoyalty === 'any') {
        if (lvl <= 0) return false;
      } else if (lvl !== Number(filterLoyalty)) {
        return false;
      }
    }

    // 6. Active promise filter
    if (filterHasPromise) {
      const hasAct = guestPromises.some(p => Number(p.GuestID) === Number(guest.GuestID) && isPromiseActive(p));
      if (!hasAct) return false;
    }

    return true;
  });

  const renderSortArrow = (key) => {
    if (sortConfig.key === key) {
      return sortConfig.direction === 'asc' ? ' ▲' : ' ▼';
    }
    return ' ⇅';
  };

  return (
    <div>
      <div className="section-header">
        <h2>Misafirler ({filteredGuests.length})</h2>
        <button className="btn btn-primary" onClick={() => openModal()}>
          + Yeni Misafir
        </button>
      </div>

      <div className="filters-panel">
        <div className="filter-group-row">
          <div className="filter-item">
            <label htmlFor="filterGuestNameReact">Misafir Adı / Soyadı</label>
            <input
              type="text"
              id="filterGuestNameReact"
              placeholder="Ad veya soyad ara..."
              value={filterName}
              onChange={(e) => setFilterName(e.target.value)}
            />
          </div>

          <div className="filter-item">
            <label htmlFor="filterGuestCityReact">Şehir</label>
            <input
              type="text"
              id="filterGuestCityReact"
              placeholder="Şehir ara..."
              value={filterCity}
              onChange={(e) => setFilterCity(e.target.value)}
            />
          </div>

          <div className="filter-item">
            <label htmlFor="filterGuestSchoolDeptReact">Okul / Bölüm</label>
            <input
              type="text"
              id="filterGuestSchoolDeptReact"
              placeholder="Okul veya bölüm ara..."
              value={filterSchoolDept}
              onChange={(e) => setFilterSchoolDept(e.target.value)}
            />
          </div>

          <div className="filter-item">
            <label htmlFor="filterGuestNotesReact">Notlar</label>
            <input
              type="text"
              id="filterGuestNotesReact"
              placeholder="Not içeriğinde ara..."
              value={filterNotes}
              onChange={(e) => setFilterNotes(e.target.value)}
            />
          </div>

          <div className="filter-item" style={{ flex: '0 1 125px', minWidth: '110px' }}>
            <label htmlFor="filterGuestMonthReact">Doğum Ayı</label>
            <select
              id="filterGuestMonthReact"
              value={filterBirthMonth}
              onChange={(e) => setFilterBirthMonth(e.target.value)}
            >
              <option value="">Tüm Aylar</option>
              <option value="1">Ocak</option>
              <option value="2">Şubat</option>
              <option value="3">Mart</option>
              <option value="4">Nisan</option>
              <option value="5">Mayıs</option>
              <option value="6">Haziran</option>
              <option value="7">Temmuz</option>
              <option value="8">Ağustos</option>
              <option value="9">Eylül</option>
              <option value="10">Ekim</option>
              <option value="11">Kasım</option>
              <option value="12">Aralık</option>
            </select>
          </div>

          <div className="filter-item" style={{ flex: '0 1 135px', minWidth: '115px' }}>
            <label htmlFor="filterGuestLoyaltyReact">Beğeni</label>
            <select
              id="filterGuestLoyaltyReact"
              value={filterLoyalty}
              onChange={(e) => setFilterLoyalty(e.target.value)}
            >
              <option value="">Tümü</option>
              <option value="any">⭐+💙+🔥 Sevenler</option>
              <option value="3">🔥 Süper Fan</option>
              <option value="2">💙 Çok Seven</option>
              <option value="1">⭐ Beğenen</option>
              <option value="0">Belirtilmemiş</option>
            </select>
          </div>

          <div className="filter-item filter-actions" style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: '0.45rem', flexWrap: 'nowrap', flex: '0 0 auto', minWidth: 'auto' }}>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                cursor: 'pointer',
                userSelect: 'none',
                background: filterHasPromise ? 'rgba(14, 165, 233, 0.15)' : 'var(--bg-card, #f8fafc)',
                color: filterHasPromise ? 'var(--primary)' : 'inherit',
                height: '38px',
                padding: '0 0.55rem',
                boxSizing: 'border-box',
                borderRadius: '8px',
                border: filterHasPromise ? '1px solid var(--primary)' : '1px solid #cbd5e1',
                fontWeight: '600',
                fontSize: '0.85rem',
                whiteSpace: 'nowrap',
                margin: 0
              }}
              title="Sadece aktif geliş sözü olanları filtrele"
            >
              <span style={{ fontSize: '1rem', lineHeight: 1 }}>📅</span>
              <input
                type="checkbox"
                checked={filterHasPromise}
                onChange={(e) => setFilterHasPromise(e.target.checked)}
                style={{ cursor: 'pointer', margin: 0, width: '15px', height: '15px' }}
              />
            </label>

            {/* Musician Filter Checkbox */}
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.35rem',
                cursor: 'pointer',
                userSelect: 'none',
                background: filterIsMusician ? 'rgba(14, 165, 233, 0.15)' : 'var(--bg-card, #f8fafc)',
                color: filterIsMusician ? 'var(--primary)' : 'inherit',
                height: '38px',
                padding: '0 0.55rem',
                boxSizing: 'border-box',
                borderRadius: '8px',
                border: filterIsMusician ? '1px solid var(--primary)' : '1px solid #cbd5e1',
                fontWeight: '600',
                fontSize: '0.85rem',
                whiteSpace: 'nowrap',
                margin: 0
              }}
              title="Sadece Müzisyenleri Filtrele"
            >
              <span style={{ fontSize: '1.05rem', lineHeight: 1 }}>🎵</span>
              <input
                type="checkbox"
                id="filterGuestIsMusicianReact"
                checked={filterIsMusician}
                onChange={(e) => setFilterIsMusician(e.target.checked)}
                style={{ cursor: 'pointer', margin: 0, width: '15px', height: '15px' }}
              />
            </label>

            <button className="btn btn-outline btn-sm" onClick={clearAllFilters}>Temizle</button>
          </div>
        </div>
      </div>

      <div className="table-wrapper">
        <table className="data-table guests-table">
          <thead>
            <tr>
              <th className="th-guest" style={{ userSelect: 'none' }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '0.4rem' }}>
                  <span onClick={() => handleSort('FullName')} style={{ cursor: 'pointer' }}>
                    MISAFIR
                    <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'FullName' ? 'inherit' : 'var(--text-muted)' }}>
                      {renderSortArrow('FullName')}
                    </span>
                  </span>
                  <span
                    onClick={() => handleSort('LastGigDate')}
                    style={{
                      cursor: 'pointer',
                      fontSize: '0.7rem',
                      fontWeight: 700,
                      color: sortConfig.key === 'LastGigDate' ? 'var(--primary-strong)' : 'var(--text-muted)',
                      padding: '1px 5px',
                      borderRadius: '6px',
                      background: sortConfig.key === 'LastGigDate' ? 'var(--primary-soft)' : 'transparent',
                      whiteSpace: 'nowrap'
                    }}
                    title="Son sahneye geliş tarihine göre sırala (en yeni / en eski)"
                  >
                    SON GELİŞ
                    <span style={{ fontSize: '0.72rem' }}>
                      {renderSortArrow('LastGigDate')}
                    </span>
                  </span>
                </div>
              </th>
              <th onClick={() => handleSort('GigCount')} className="th-gigcount" style={{ cursor: 'pointer', userSelect: 'none', textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }} title="Sahne Katılım Sayısına Göre Sırala">
                🎸
                <span style={{ fontSize: '0.75rem', color: sortConfig.key === 'GigCount' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('GigCount')}
                </span>
              </th>
              <th className="th-cep" style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>CEP</th>
              <th onClick={() => handleSort('InstagramLink')} className="th-insta" style={{ cursor: 'pointer', userSelect: 'none', textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                INSTA
                <span style={{ fontSize: '0.75rem', color: sortConfig.key === 'InstagramLink' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('InstagramLink')}
                </span>
              </th>
              <th onClick={() => handleSort('BirthDate')} className="th-birthdate" style={{ cursor: 'pointer', userSelect: 'none', textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                DOĞUM T.
                <span style={{ fontSize: '0.75rem', color: sortConfig.key === 'BirthDate' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('BirthDate')}
                </span>
              </th>
              <th className="th-city" style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px', whiteSpace: 'nowrap' }}>
                <span onClick={() => handleSort('City')} style={{ cursor: 'pointer', userSelect: 'none' }}>
                  ŞEHİR
                  <span style={{ fontSize: '0.75rem', color: sortConfig.key === 'City' ? 'inherit' : 'var(--text-muted)' }}>
                    {renderSortArrow('City')}
                  </span>
                </span>
                <label
                  style={{ fontSize: '0.75rem', fontWeight: 'bold', color: 'var(--primary)', marginLeft: '4px', cursor: 'pointer' }}
                  onClick={(e) => e.stopPropagation()}
                  title="Türkiye / Yurtdışı Şehirlerini Göster"
                >
                  <input
                    type="checkbox"
                    checked={showTRCity}
                    onChange={(e) => setShowTRCity(e.target.checked)}
                    style={{ verticalAlign: 'middle', marginRight: '2px', cursor: 'pointer' }}
                  />
                  TR
                </label>
              </th>
              <th onClick={() => handleSort('CreatedAt')} className="th-createdat" style={{ textAlign: 'right', cursor: 'pointer', userSelect: 'none', paddingLeft: '2px', paddingRight: '2px' }} title="Kayıt Tarihine Göre Sırala">
                KAYIT TAR.
                <span style={{ fontSize: '0.75rem', color: sortConfig.key === 'CreatedAt' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('CreatedAt')}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredGuests.map(guest => (
              <tr
                key={guest.GuestID}
                onContextMenu={(e) => handleListGuestContextMenu(e, guest)}
              >
                <td
                  data-label="MISAFIR"
                  className="td-guest-profile"
                  style={{
                    paddingLeft: '4px',
                    paddingRight: '4px',
                    userSelect: 'none',
                    WebkitUserSelect: 'none',
                    WebkitTouchCallout: 'none'
                  }}
                  onTouchStart={(e) => handleListGuestTouchStart(e, guest)}
                  onTouchMove={handleListGuestTouchMove}
                  onTouchEnd={handleListGuestTouchEnd}
                  onTouchCancel={handleListGuestTouchEnd}
                >
                  <div className="guest-profile-content">
                    <div
                      className="guest-avatar-wrapper"
                      style={guest.ProfilePicture ? { cursor: 'pointer' } : {}}
                      onTouchStart={(e) => e.stopPropagation()}
                      onClick={() => {
                        if (guest.ProfilePicture) {
                          setFullscreenImage(guest.ProfilePicture);
                        }
                      }}
                    >
                      {guest.ProfilePicture ? (
                        <img src={guest.ProfilePicture} alt={guest.FullName} className="guest-avatar-img" />
                      ) : (
                        <div className="guest-avatar-initials">
                          {getInitials(guest.FirstName, guest.LastName)}
                        </div>
                      )}
                    </div>
                    <span
                      className="guest-name-text"
                      onClick={() => {
                        if (listLongPressTriggeredRef.current) {
                          listLongPressTriggeredRef.current = false;
                          return;
                        }
                        openModal(guest);
                      }}
                      style={{ cursor: 'pointer', textDecoration: 'none' }}
                      title="Kaydı açmak için tıklayın • İlişkili misafirleri görmek için sağ tıklayın veya uzun basın"
                      onMouseEnter={(e) => e.currentTarget.style.textDecoration = 'underline'}
                      onMouseLeave={(e) => e.currentTarget.style.textDecoration = 'none'}
                    >
                      {guest.FullName}
                      {Number(guest.LoyaltyLevel || 0) > 0 && (() => {
                        const lm = getLoyaltyMeta(guest.LoyaltyLevel);
                        return (
                          <span
                            style={{ marginLeft: '0.35rem', display: 'inline-flex', alignItems: 'center', fontSize: '0.92rem' }}
                            title={lm.label}
                          >
                            {lm.icon}
                          </span>
                        );
                      })()}
                      {(() => {
                        const activeProms = guestPromises.filter(p => Number(p.GuestID) === Number(guest.GuestID) && isPromiseActive(p));
                        if (activeProms.length === 0) return null;
                        return (
                          <span
                            style={{ marginLeft: '0.3rem', display: 'inline-flex', alignItems: 'center', fontSize: '0.85rem' }}
                            title={`Aktif Geliş Sözü (${activeProms.length}): ${activeProms.map(p => p.Note).join(' • ')}`}
                          >
                            📅
                          </span>
                        );
                      })()}
                      {guest.IsMusician && (
                        <span
                          style={{ marginLeft: '0.35rem', display: 'inline-flex', alignItems: 'center', color: 'var(--primary)', filter: 'drop-shadow(0 2px 4px rgba(14, 165, 233, 0.2))' }}
                          title="Müzisyen"
                        >
                          🎵
                        </span>
                      )}
                    </span>
                    {sortConfig.key === 'LastGigDate' && (() => {
                      const lastMeta = getGuestLastGigMeta(guest.GuestID);
                      if (!lastMeta.lastGigDate) return null;
                      return (
                        <span
                          style={{
                            marginLeft: 'auto',
                            fontSize: '0.7rem',
                            fontWeight: 600,
                            color: 'var(--text-muted)',
                            background: 'var(--surface-muted)',
                            border: '1px solid var(--border)',
                            borderRadius: '6px',
                            padding: '1px 5px',
                            whiteSpace: 'nowrap',
                            flexShrink: 0
                          }}
                          title={`Son sahne tarihi: ${formatTrDate(lastMeta.lastGigDate)}`}
                        >
                          {formatTrDate(lastMeta.lastGigDate)}
                        </span>
                      );
                    })()}
                  </div>
                </td>
                <td data-label="Sahne Sayısı" style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                  {getGuestGigCount(guest.GuestID) > 0 ? (
                    <span
                      style={{ fontWeight: 700, color: 'var(--primary)', background: 'rgba(14, 165, 233, 0.12)', padding: '0.2rem 0.55rem', borderRadius: '999px', fontSize: '0.82rem', border: '1px solid rgba(14, 165, 233, 0.25)', display: 'inline-block', cursor: 'pointer' }}
                      onClick={() => setGigsModalGuest(guest)}
                      title="Katıldığı sahneleri göster"
                    >
                      {getGuestGigCount(guest.GuestID)}
                    </span>
                  ) : (
                    <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>0</span>
                  )}
                </td>
                <td data-label="CEP" style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                  {guest.PhoneNumber ? (
                    <span
                      style={{ color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }}
                      onClick={() => setContactGuest(guest)}
                    >
                      {renderPhone3Lines(guest.PhoneNumber)}
                    </span>
                  ) : (
                    '-'
                  )}
                </td>
                <td data-label="INSTA" style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                  {guest.InstagramLink ? (
                    <a href={guest.InstagramLink} target="_blank" rel="noreferrer" className="instagram-link-badge">Profil</a>
                  ) : '-'}
                </td>
                <td data-label="DOĞUM T." style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                  {formatBirthDate(guest.BirthDateDay, guest.BirthDateMonth, guest.BirthDateYear)}
                </td>
                <td data-label="ŞEHİR" style={{ textAlign: 'center', paddingLeft: '2px', paddingRight: '2px' }}>
                  {renderCityMultiLine(formatGuestLocationDisplay(guest, showTRCity ? 'TR' : 'CY'))}
                </td>
                <td data-label="KAYIT TAR." style={{ paddingLeft: '2px', paddingRight: '2px', textAlign: 'right' }}>
                  <div className="action-btns" style={{ justifyContent: 'flex-end' }}>
                    {String(guest.Notes || '').trim().length > 0 && (
                      <button
                        className="btn btn-sm"
                        style={{ background: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '0.35rem 0.55rem', borderRadius: '6px', cursor: 'pointer', marginRight: '0.2rem' }}
                        onClick={() => setNoteModalGuest(guest)}
                        title={guest.Notes}
                      >
                        📝
                      </button>
                    )}
                    <button className="btn btn-sm btn-outline" onClick={() => openModal(guest)}>Düzenle</button>
                    <button className="btn btn-sm btn-danger" onClick={() => handleDelete(guest.GuestID)}>Sil</button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredGuests.length === 0 && (
              <tr><td colSpan="7" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && createPortal(
        <div className="modal-overlay">
          <div className="modal-content" style={{ maxWidth: '650px', maxHeight: '90vh', overflowY: 'auto' }}>
            <div className="modal-header">
              <h2>{editingGuest ? 'Misafir Düzenle' : 'Yeni Misafir Ekle'}</h2>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <button
                  type="submit"
                  form="guestEditForm"
                  className="btn btn-primary btn-sm"
                  style={{ padding: '0.38rem 0.9rem', fontSize: '0.85rem', fontWeight: 700 }}
                  title="Değişiklikleri Kaydet"
                >
                  💾 Kaydet
                </button>
                <button type="button" className="close-btn" onClick={handleRequestCloseModal}>&times;</button>
              </div>
            </div>
            <form id="guestEditForm" onSubmit={handleSubmit}>
              <div style={{ display: 'flex', gap: '1rem', flexWrap: 'wrap', marginBottom: '0', alignItems: 'center' }}>
                {/* 1. İsim / Soyad (Sol) */}
                <div style={{ flex: '1 1 210px', minWidth: '180px' }}>
                  <div className="form-group" style={{ marginBottom: '0.75rem' }}>
                    <label>Ad</label>
                    <input type="text" name="FirstName" value={formData.FirstName} onChange={handleChange} required />
                  </div>
                  <div className="form-group" style={{ marginBottom: 0 }}>
                    <label>Soyad</label>
                    <input type="text" name="LastName" value={formData.LastName} onChange={handleChange} required />
                  </div>
                </div>

                {/* 2. Profil Fotoğrafı (Orta) */}
                <div style={{ flex: '0 0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                  <label style={{ width: '100%', textAlign: 'center', marginBottom: '0.25rem', fontSize: '0.82rem', fontWeight: 600 }}>Profil Resmi</label>
                  <div className="profile-preview-container" style={{ margin: '0.15rem 0' }}>
                    {formData.ProfilePicture ? (
                      <div className="profile-img-preview-wrapper">
                        <img
                          src={formData.ProfilePicture}
                          alt="Profil Önizleme"
                          style={{ cursor: 'pointer' }}
                          onClick={() => setFullscreenImage(formData.ProfilePicture)}
                        />
                        <button type="button" className="profile-img-delete-badge" onClick={removeProfilePicture} title="Resmi Sil">&times;</button>
                      </div>
                    ) : (
                      <div className="profile-preview-placeholder">
                        <span>RESİM YOK</span>
                      </div>
                    )}
                  </div>
                </div>

                {/* 3. Beğeni / Bağlılık Derecesi (Sağ, 4'ü alt alta) */}
                <div style={{ flex: '0 0 142px', display: 'flex', flexDirection: 'column', gap: '0.32rem' }}>
                  <label style={{ fontSize: '0.78rem', fontWeight: 600, marginBottom: '0.1rem', textAlign: 'left' }}>Sahne Beğenisi</label>
                  {LOYALTY_LEVELS.map(lvl => {
                    const isActive = Number(formData.LoyaltyLevel || 0) === lvl.value;
                    return (
                      <button
                        key={lvl.value}
                        type="button"
                        onClick={() => setFormData(prev => ({ ...prev, LoyaltyLevel: lvl.value }))}
                        style={{
                          width: '100%',
                          padding: '0.3rem 0.55rem',
                          borderRadius: '8px',
                          fontSize: '0.78rem',
                          fontWeight: 700,
                          cursor: 'pointer',
                          textAlign: 'left',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.35rem',
                          border: `1.5px solid ${isActive ? lvl.border : 'var(--border-strong)'}`,
                          background: isActive ? lvl.bg : 'var(--surface)',
                          color: isActive ? lvl.color : 'var(--text-muted)',
                          boxShadow: isActive ? '0 2px 5px rgba(0,0,0,0.06)' : 'none',
                          transition: 'all 0.15s ease',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        <span>{lvl.icon || '○'}</span>
                        <span>{lvl.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Profil Fotoğrafı Butonları: Ekranı ortalayacak şekilde tek satırda */}
              <div className="upload-btn-group" style={{ marginTop: '0.75rem', display: 'flex', gap: '0.5rem', width: '100%', justifyContent: 'center', alignItems: 'center', flexWrap: 'nowrap' }}>
                <button type="button" className="btn btn-sm btn-outline" style={{ whiteSpace: 'nowrap' }} onClick={() => profileCameraInputRef.current?.click()}>
                  📷 Anlık Çek
                </button>
                <button type="button" className="btn btn-sm btn-outline" style={{ whiteSpace: 'nowrap' }} onClick={() => profileBrowseInputRef.current?.click()}>
                  📂 Galeriden Seç
                </button>
                <button type="button" className="btn btn-sm btn-outline" style={{ whiteSpace: 'nowrap' }} onClick={pasteProfilePicture}>
                  📋 Yapıştır
                </button>
              </div>

              <input
                type="file"
                ref={profileCameraInputRef}
                accept="image/*"
                capture="environment"
                style={{ display: 'none' }}
                onChange={handleProfilePictureUpload}
              />
              <input
                type="file"
                ref={profileBrowseInputRef}
                accept="image/*"
                style={{ display: 'none' }}
                onChange={handleProfilePictureUpload}
              />

              <div className="form-group" style={{ marginTop: '1rem' }}>
                <label>Instagram Linki</label>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="url"
                    name="InstagramLink"
                    value={formData.InstagramLink}
                    onChange={handleChange}
                    placeholder="https://instagram.com/..."
                    style={{ flex: 1, margin: 0 }}
                  />
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={!formData.InstagramLink}
                    onClick={() => {
                      if (formData.InstagramLink) {
                        let url = formData.InstagramLink.trim();
                        if (!/^https?:\/\//i.test(url)) {
                          url = 'https://' + url;
                        }
                        window.open(url, '_blank', 'noopener,noreferrer');
                      }
                    }}
                    style={{ padding: '0.5rem 1rem' }}
                    title="Profili yeni sekmede aç"
                  >
                    Git
                  </button>
                </div>
              </div>

              <div className="form-group">
                <label>Telefon Numarası</label>
                <input type="text" name="PhoneNumber" value={formData.PhoneNumber} onChange={handleChange} />
              </div>

              {/* Şehir ve İlçe (Parametrik - Kıbrıs & Türkiye) */}
              {(() => {
                const cyCities = locationCities.filter(c => c.Country === 'CY');
                const cyDistricts = formData.CyprusCityID
                  ? locationDistricts.filter(d => Number(d.LocationCityID) === Number(formData.CyprusCityID))
                  : [];
                const trCities = locationCities.filter(c => c.Country === 'TR');
                const trDistricts = formData.TurkeyCityID
                  ? locationDistricts.filter(d => Number(d.LocationCityID) === Number(formData.TurkeyCityID))
                  : [];

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem', marginBottom: '0.9rem', padding: '0.75rem', borderRadius: '10px', background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
                    {/* Kıbrıs */}
                    <div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--primary-strong)', marginBottom: '0.4rem' }}>🇨🇾 Kıbrıs (Şehir / İlçe-Belde)</div>
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 180px', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                          <select
                            value={formData.CyprusCityID || (formData.City && formData.City.trim() ? '__LEGACY__' : '')}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__LEGACY__') return;
                              setFormData(prev => ({
                                ...prev,
                                CyprusCityID: val,
                                CyprusDistrictID: '',
                                ...(val === '' ? { City: '' } : {})
                              }));
                            }}
                            style={{ flex: 1, minWidth: 0, margin: 0, padding: '0.55rem 0.7rem', fontSize: '0.9rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
                          >
                            {!formData.CyprusCityID && formData.City && formData.City.trim() && (
                              <option value="__LEGACY__">Eski: {formData.City.replace(/\n/g, ' / ')}</option>
                            )}
                            <option value="">Şehir Seçin...</option>
                            {cyCities.map(c => (
                              <option key={c.LocationCityID} value={c.LocationCityID}>{c.CityName}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => openQuickAddParam('cyCity')}
                            title="Yeni Kıbrıs Şehri Ekle"
                            style={{ padding: '0 0.65rem', height: '38px', minWidth: '38px', fontSize: '1.05rem', fontWeight: 700, flexShrink: 0 }}
                          >
                            +
                          </button>
                        </div>
                        <div style={{ flex: '1 1 180px', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                          <select
                            value={formData.CyprusDistrictID}
                            onChange={(e) => setFormData(prev => ({ ...prev, CyprusDistrictID: e.target.value }))}
                            disabled={!formData.CyprusCityID}
                            style={{ flex: 1, minWidth: 0, margin: 0, padding: '0.55rem 0.7rem', fontSize: '0.9rem', cursor: formData.CyprusCityID ? 'pointer' : 'not-allowed', backgroundColor: 'var(--surface)', opacity: formData.CyprusCityID ? 1 : 0.6 }}
                          >
                            <option value="">İlçe / Belde...</option>
                            {cyDistricts.map(d => (
                              <option key={d.LocationDistrictID} value={d.LocationDistrictID}>{d.DistrictName}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={!formData.CyprusCityID}
                            onClick={() => openQuickAddParam('cyDistrict', formData.CyprusCityID)}
                            title="Yeni İlçe / Belde Ekle"
                            style={{ padding: '0 0.65rem', height: '38px', minWidth: '38px', fontSize: '1.05rem', fontWeight: 700, flexShrink: 0, opacity: formData.CyprusCityID ? 1 : 0.5 }}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      {!formData.CyprusCityID && formData.City && formData.City.trim() && (
                        <div style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '0.3rem', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <span>ℹ️ Eski serbest kayıt: <strong>{formData.City.replace(/\n/g, ' / ')}</strong></span>
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, City: '', CyprusCityID: '', CyprusDistrictID: '' }))}
                            style={{ background: 'none', border: '1px solid rgba(180,83,9,0.4)', borderRadius: '6px', padding: '1px 6px', fontSize: '0.72rem', fontWeight: 700, color: '#b45309', cursor: 'pointer' }}
                            title="Eski şehir kaydını temizle"
                          >
                            ✕ Sil
                          </button>
                        </div>
                      )}
                    </div>

                    {/* Türkiye */}
                    <div>
                      <div style={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--primary-strong)', marginBottom: '0.4rem' }}>🇹🇷 Türkiye (İl / İlçe)</div>
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 180px', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                          <select
                            value={formData.TurkeyCityID || (formData.CityTR && formData.CityTR.trim() ? '__LEGACY__' : '')}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === '__LEGACY__') return;
                              setFormData(prev => ({
                                ...prev,
                                TurkeyCityID: val,
                                TurkeyDistrictID: '',
                                ...(val === '' ? { CityTR: '' } : {})
                              }));
                            }}
                            style={{ flex: 1, minWidth: 0, margin: 0, padding: '0.55rem 0.7rem', fontSize: '0.9rem', cursor: 'pointer', backgroundColor: 'var(--surface)' }}
                          >
                            {!formData.TurkeyCityID && formData.CityTR && formData.CityTR.trim() && (
                              <option value="__LEGACY__">Eski: {formData.CityTR.replace(/\n/g, ' / ')}</option>
                            )}
                            <option value="">İl Seçin...</option>
                            {trCities.map(c => (
                              <option key={c.LocationCityID} value={c.LocationCityID}>{c.CityName}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-outline"
                            onClick={() => openQuickAddParam('trCity')}
                            title="Yeni İl Ekle"
                            style={{ padding: '0 0.65rem', height: '38px', minWidth: '38px', fontSize: '1.05rem', fontWeight: 700, flexShrink: 0 }}
                          >
                            +
                          </button>
                        </div>
                        <div style={{ flex: '1 1 180px', display: 'flex', gap: '0.35rem', alignItems: 'center' }}>
                          <select
                            value={formData.TurkeyDistrictID}
                            onChange={(e) => setFormData(prev => ({ ...prev, TurkeyDistrictID: e.target.value }))}
                            disabled={!formData.TurkeyCityID}
                            style={{ flex: 1, minWidth: 0, margin: 0, padding: '0.55rem 0.7rem', fontSize: '0.9rem', cursor: formData.TurkeyCityID ? 'pointer' : 'not-allowed', backgroundColor: 'var(--surface)', opacity: formData.TurkeyCityID ? 1 : 0.6 }}
                          >
                            <option value="">İlçe Seçin...</option>
                            {trDistricts.map(d => (
                              <option key={d.LocationDistrictID} value={d.LocationDistrictID}>{d.DistrictName}</option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="btn btn-outline"
                            disabled={!formData.TurkeyCityID}
                            onClick={() => openQuickAddParam('trDistrict', formData.TurkeyCityID)}
                            title="Yeni İlçe Ekle"
                            style={{ padding: '0 0.65rem', height: '38px', minWidth: '38px', fontSize: '1.05rem', fontWeight: 700, flexShrink: 0, opacity: formData.TurkeyCityID ? 1 : 0.5 }}
                          >
                            +
                          </button>
                        </div>
                      </div>
                      {!formData.TurkeyCityID && formData.CityTR && formData.CityTR.trim() && (
                        <div style={{ fontSize: '0.75rem', color: '#b45309', marginTop: '0.3rem', display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                          <span>ℹ️ Eski serbest kayıt: <strong>{formData.CityTR.replace(/\n/g, ' / ')}</strong></span>
                          <button
                            type="button"
                            onClick={() => setFormData(prev => ({ ...prev, CityTR: '', TurkeyCityID: '', TurkeyDistrictID: '' }))}
                            style={{ background: 'none', border: '1px solid rgba(180,83,9,0.4)', borderRadius: '6px', padding: '1px 6px', fontSize: '0.72rem', fontWeight: 700, color: '#b45309', cursor: 'pointer' }}
                            title="Eski şehir kaydını temizle"
                          >
                            ✕ Sil
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              {/* Okul ve Bölüm (Parametrik) */}
              <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
                <div className="form-group" style={{ flex: '1 1 200px' }}>
                  <label>Okul</label>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <select
                      name="SchoolID"
                      value={formData.SchoolID}
                      onChange={handleChange}
                      style={{ flex: 1, minWidth: 0, margin: 0, cursor: 'pointer', backgroundColor: 'var(--surface)' }}
                    >
                      <option value="">Seçiniz...</option>
                      {schools.map(s => (
                        <option key={s.SchoolID} value={s.SchoolID}>{s.SchoolName}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => openQuickAddParam('school')}
                      title="Yeni Okul Ekle"
                      style={{ padding: '0 0.75rem', height: '42px', minWidth: '42px', fontSize: '1.15rem', fontWeight: 700, flexShrink: 0 }}
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="form-group" style={{ flex: '1 1 200px' }}>
                  <label>Bölüm</label>
                  <div style={{ display: 'flex', gap: '0.4rem', alignItems: 'center' }}>
                    <select
                      name="DepartmentID"
                      value={formData.DepartmentID}
                      onChange={handleChange}
                      style={{ flex: 1, minWidth: 0, margin: 0, cursor: 'pointer', backgroundColor: 'var(--surface)' }}
                    >
                      <option value="">Seçiniz...</option>
                      {departments.map(d => (
                        <option key={d.DepartmentID} value={d.DepartmentID}>{d.DepartmentName}</option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn btn-outline"
                      onClick={() => openQuickAddParam('department')}
                      title="Yeni Bölüm Ekle"
                      style={{ padding: '0 0.75rem', height: '42px', minWidth: '42px', fontSize: '1.15rem', fontWeight: 700, flexShrink: 0 }}
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              {/* Birth Date Section */}
              <div className="form-group">
                <label>Doğum Tarihi (Gün ve Ay zorunlu, Yıl opsiyoneldir)</label>
                <div className="birthdate-select-row" style={{ display: 'flex', gap: '0.75rem' }}>
                  <select name="BirthDateDay" value={formData.BirthDateDay} onChange={handleChange} style={{ flex: 1 }}>
                    <option value="">Gün</option>
                    {Array.from({ length: 31 }, (_, i) => i + 1).map(d => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>

                  <select name="BirthDateMonth" value={formData.BirthDateMonth} onChange={handleChange} style={{ flex: 1.5 }}>
                    <option value="">Ay</option>
                    <option value="1">Ocak</option>
                    <option value="2">Şubat</option>
                    <option value="3">Mart</option>
                    <option value="4">Nisan</option>
                    <option value="5">Mayıs</option>
                    <option value="6">Haziran</option>
                    <option value="7">Temmuz</option>
                    <option value="8">Ağustos</option>
                    <option value="9">Eylül</option>
                    <option value="10">Ekim</option>
                    <option value="11">Kasım</option>
                    <option value="12">Aralık</option>
                  </select>

                  <select name="BirthDateYear" value={formData.BirthDateYear} onChange={handleChange} style={{ flex: 1.2 }}>
                    <option value="">Yıl</option>
                    {years.map(y => (
                      <option key={y} value={y}>{y}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Geliş Sözleri / Hatırlatıcılar (Düzenleme modunda) */}
              {editingGuest && (() => {
                const myPromises = guestPromises.filter(p => Number(p.GuestID) === Number(editingGuest.GuestID));
                return (
                  <div className="form-group" style={{ padding: '0.75rem', borderRadius: '10px', background: 'var(--surface-muted)', border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.5rem' }}>
                      <label style={{ margin: 0, fontWeight: 700 }}>📅 Geliş Sözleri & Hatırlatıcılar ({myPromises.length})</label>
                      <button
                        type="button"
                        className="btn btn-sm btn-primary"
                        style={{ padding: '0.28rem 0.65rem', fontSize: '0.78rem' }}
                        onClick={() => setPromiseModalState({ isOpen: true, editingPromise: null, lockedGuest: editingGuest })}
                      >
                        + Söz Ekle
                      </button>
                    </div>
                    {myPromises.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem', maxHeight: '160px', overflowY: 'auto' }}>
                        {myPromises.map(p => {
                          const st = getPromiseStatusMeta(p.Status);
                          return (
                            <div
                              key={p.PromiseID}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '0.5rem',
                                padding: '0.45rem 0.6rem',
                                borderRadius: '8px',
                                background: 'var(--surface)',
                                border: '1px solid var(--border)',
                                fontSize: '0.84rem'
                              }}
                            >
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <div style={{ fontWeight: 600, color: 'var(--text-main)' }}>"{p.Note}"</div>
                                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem', marginTop: '0.2rem', fontSize: '0.74rem', color: 'var(--text-muted)' }}>
                                  <span style={{ padding: '1px 6px', borderRadius: '999px', background: st.bg, color: st.color, border: `1px solid ${st.border}`, fontWeight: 700 }}>
                                    {st.icon} {p.Status}
                                  </span>
                                  {p.TargetDate && <span>⏰ {formatTrDate(p.TargetDate)}</span>}
                                  {p.TargetCityName && <span>📍 {p.TargetCityName}</span>}
                                  {p.TargetVenueName && <span>🎤 {p.TargetVenueName}</span>}
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '0.25rem', flexShrink: 0 }}>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-outline"
                                  style={{ padding: '2px 6px', fontSize: '0.75rem' }}
                                  onClick={() => setPromiseModalState({ isOpen: true, editingPromise: p, lockedGuest: editingGuest })}
                                  title="Düzenle"
                                >
                                  ✏️
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-sm btn-danger"
                                  style={{ padding: '2px 6px', fontSize: '0.75rem' }}
                                  onClick={async () => {
                                    if (!window.confirm('Bu geliş sözünü silmek istediğinize emin misiniz?')) return;
                                    try {
                                      await api.deleteGuestPromise(p.PromiseID);
                                      store.removeGuestPromise(p.PromiseID);
                                    } catch (err) {
                                      alert(err.message);
                                    }
                                  }}
                                  title="Sil"
                                >
                                  &times;
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontStyle: 'italic' }}>
                        Henüz kayıtlı geliş sözü yok. "Haftaya geleceğim", "Girne'de çıkarsan seslen" gibi söylemleri buradan ekleyebilirsiniz.
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Notes Field */}
              <div className="form-group">
                <label>Notlar</label>
                <textarea
                  name="Notes"
                  value={formData.Notes}
                  onChange={handleChange}
                  rows="4"
                  placeholder="Misafir hakkında özel notlar, tercihler..."
                  style={{ resize: 'vertical' }}
                />
              </div>

              {/* IsMusician Checkbox */}
              <div style={{ display: 'flex', flexDirection: 'row', justifyContent: 'flex-end', alignItems: 'center', gap: '0.5rem', marginTop: '-0.5rem', marginBottom: '1.25rem', width: '100%' }}>
                <input
                  type="checkbox"
                  id="guestIsMusician"
                  name="IsMusician"
                  checked={formData.IsMusician}
                  onChange={(e) => setFormData(prev => ({ ...prev, IsMusician: e.target.checked }))}
                  style={{ width: 'auto', margin: 0, cursor: 'pointer' }}
                />
                <label htmlFor="guestIsMusician" style={{ margin: 0, cursor: 'pointer', fontWeight: 600, fontSize: '0.88rem' }}>Müzisyen mi?</label>
              </div>

              {/* Photos Gallery Section */}
              <div className="form-group gallery-photos-section" style={{ marginTop: '1.5rem' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.75rem' }}>
                  <label style={{ margin: 0 }}>Misafir ile Çekilmiş Fotoğraflar</label>
                  <div style={{ display: 'flex', gap: '0.5rem' }}>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => galleryCameraInputRef.current?.click()}>
                      📷 Fotoğraf Çek
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={() => galleryBrowseInputRef.current?.click()}>
                      📂 Görsel Ekle
                    </button>
                    <button type="button" className="btn btn-sm btn-outline" onClick={pasteGalleryPhoto}>
                      📋 Yapıştır
                    </button>
                  </div>
                </div>

                <input
                  type="file"
                  ref={galleryCameraInputRef}
                  accept="image/*"
                  capture="environment"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleGalleryPhotosUpload}
                />
                <input
                  type="file"
                  ref={galleryBrowseInputRef}
                  accept="image/*"
                  multiple
                  style={{ display: 'none' }}
                  onChange={handleGalleryPhotosUpload}
                />

                {/* Previews Grid */}
                <div className="gallery-previews-grid">
                  {formData.Photos && formData.Photos.map((photo, index) => {
                    const copyKey = `guest-thumb-${index}`;
                    const isCopied = copiedPhotoKey === copyKey;
                    return (
                      <div key={index} className="gallery-preview-item">
                        <img
                          src={photo}
                          alt={`Galeri Önizleme ${index + 1}`}
                          style={{ cursor: 'pointer' }}
                          onClick={() => setFullscreenGalleryIndex(index)}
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
                        <button type="button" className="gallery-preview-delete-badge" onClick={() => removeGalleryPhoto(index)} title="Fotoğrafı Sil">&times;</button>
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

              {/* İlişkili Misafirler Field */}
              <div className="form-group">
                <label>İlişkili Misafirler</label>
                <div className="listbox-container" style={{ minHeight: '60px', maxHeight: '120px', overflowY: 'auto', marginBottom: '0.5rem' }}>
                  {formData.RelatedGuestIDs && formData.RelatedGuestIDs.length > 0 ? (
                    formData.RelatedGuestIDs.map(id => {
                      const g = guests.find(guestItem => guestItem.GuestID === Number(id));
                      if (!g) return null;
                      return (
                        <div key={id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0.6rem', borderBottom: '1px solid var(--border)', fontSize: '0.95rem' }}>
                          <span
                            style={{ cursor: 'pointer', color: 'var(--primary, #2563eb)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: '2px' }}
                            title={`${g.FullName || `${g.FirstName} ${g.LastName}`} kaydına git`}
                            onClick={() => handleNavigateToRelatedGuest(g)}
                          >
                            {g.FullName || `${g.FirstName} ${g.LastName}`}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem', minHeight: 'auto', borderRadius: '4px' }}
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                RelatedGuestIDs: prev.RelatedGuestIDs.filter(rId => String(rId) !== String(id))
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
                      Henüz ilişkili misafir eklenmemiş.
                    </div>
                  )}
                </div>

                {/* Dolaylı İlişkili Misafirler */}
                {getIndirectRelations().length > 0 && (
                  <div style={{ marginBottom: '0.75rem' }}>
                    <div style={{ fontSize: '0.85rem', color: '#64748b', marginBottom: '0.25rem', fontWeight: '500' }}>
                      Bağlantılı / Dolaylı İlişkiler
                    </div>
                    <div className="listbox-container" style={{ minHeight: '40px', maxHeight: '100px', overflowY: 'auto', background: '#f8fafc', border: '1px dashed #cbd5e1', borderRadius: '8px', padding: '0.25rem' }}>
                      {getIndirectRelations().map(g => (
                        <div
                          key={g.GuestID}
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            background: '#f1f5f9',
                            color: '#64748b', // sönük gri renk
                            padding: '0.2rem 0.5rem',
                            borderRadius: '6px',
                            margin: '0.2rem',
                            fontSize: '0.85rem',
                            border: '1px solid #e2e8f0',
                            gap: '0.4rem'
                          }}
                        >
                          <span
                            style={{ cursor: 'pointer', color: 'var(--primary, #2563eb)', fontWeight: 500, textDecoration: 'underline', textUnderlineOffset: '2px' }}
                            title={`${g.FullName || `${g.FirstName} ${g.LastName}`} kaydına git`}
                            onClick={() => handleNavigateToRelatedGuest(g)}
                          >
                            {g.FullName || `${g.FirstName} ${g.LastName}`}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            style={{
                              padding: '0 0.25rem',
                              fontSize: '0.75rem',
                              minHeight: 'auto',
                              borderRadius: '4px',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              height: '18px',
                              lineHeight: 1
                            }}
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                RelatedGuestIDs: [...(prev.RelatedGuestIDs || []), String(g.GuestID)]
                              }));
                            }}
                          >
                            İlişki Ekle
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Auto-adding Search Dropdown for Related Guests */}
                <div style={{ position: 'relative', width: '100%', marginTop: '0.4rem' }}>
                  <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                    <input
                      type="text"
                      placeholder="🔍 Misafir ara ve seçerek doğrudan ilişkili ekle..."
                      value={relationSearch}
                      onChange={(e) => setRelationSearch(e.target.value)}
                      style={{
                        width: '100%',
                        margin: 0,
                        padding: '0.55rem 0.85rem',
                        paddingRight: relationSearch.trim() ? '2.2rem' : '0.85rem',
                        fontSize: '0.9rem',
                        borderRadius: '8px',
                        border: '1px solid var(--border)',
                        background: 'var(--surface-muted, #f8fafc)'
                      }}
                    />
                    {relationSearch.trim() && (
                      <button
                        type="button"
                        onClick={() => setRelationSearch('')}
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

                  {relationSearch.trim() && (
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
                        const query = relationSearch.toLocaleLowerCase('tr-TR');
                        const filtered = guests.filter(g => {
                          if (editingGuest && g.GuestID === editingGuest.GuestID) return false;
                          if (formData.RelatedGuestIDs && formData.RelatedGuestIDs.map(String).includes(String(g.GuestID))) return false;
                          const fullName = (g.FullName || `${g.FirstName || ''} ${g.LastName || ''}`).toLocaleLowerCase('tr-TR');
                          const city = (g.City || g.CityTR || '').toLocaleLowerCase('tr-TR');
                          const phone = (g.PhoneNumber || '');
                          const insta = (g.InstagramLink || '').toLocaleLowerCase('tr-TR');
                          return fullName.includes(query) || city.includes(query) || phone.includes(query) || insta.includes(query);
                        });

                        if (filtered.length === 0) {
                          return (
                            <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                              "{relationSearch}" ile eşleşen misafir bulunamadı.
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
                                  RelatedGuestIDs: [...(prev.RelatedGuestIDs || []), String(g.GuestID)]
                                }));
                                setRelationSearch('');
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
                                + İlişki Ekle
                              </span>
                            </div>
                          );
                        });
                      })()}
                    </div>
                  )}
                </div>
              </div>

              <div className="modal-actions" style={{ marginTop: '2rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)', fontWeight: 500 }}>
                  {editingGuest ? renderRegistrationMeta(editingGuest.CreatedAt) : ''}
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <button type="button" className="btn btn-outline" onClick={handleRequestCloseModal}>İptal</button>
                  <button type="submit" className="btn btn-primary">Kaydet</button>
                </div>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {contactGuest && (() => {
        const phoneClean = cleanPhoneNumberForWhatsapp(contactGuest.PhoneNumber);
        const igUsername = getInstagramUsername(contactGuest.InstagramLink);
        return (
          <div className="modal-overlay" style={{ zIndex: 1300 }}>
            <div className="modal-content" style={{ maxWidth: '350px', padding: '1.5rem', borderRadius: '12px' }}>
              <div className="modal-header" style={{ marginBottom: '1.5rem' }}>
                <h2 style={{ fontSize: '1.2rem', margin: 0 }}>İletişim Seçenekleri</h2>
                <button type="button" className="close-btn" onClick={() => setContactGuest(null)}>&times;</button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <div style={{ fontWeight: 'bold', fontSize: '1.05rem', color: '#1e293b', marginBottom: '0.75rem', textAlign: 'center' }}>
                  {contactGuest.FullName}
                </div>

                {/* Mobil Arama */}
                <a
                  href={`tel:${contactGuest.PhoneNumber}`}
                  className="btn btn-outline"
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0.75rem 1rem', textDecoration: 'none', color: 'inherit' }}
                  onClick={() => setContactGuest(null)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style={{ marginRight: '10px', color: '#3b82f6' }}>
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
                  onClick={() => setContactGuest(null)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: '10px', color: '#22c55e' }}>
                    <path d="M12.004 2C6.51 2 2.014 6.5 2.014 12c0 2.13.67 4.13 1.81 5.79l-1.2 4.41 4.54-1.18c1.58.86 3.38 1.3 5.24 1.3 5.494 0 9.99-4.5 9.99-10S17.498 2 12.004 2zm0 1.95c4.43 0 8.04 3.61 8.04 8.05s-3.61 8.05-8.04 8.05c-1.63 0-3.19-.5-4.52-1.42l-.33-.21-2.73.71.73-2.67-.25-.37c-1.02-1.42-1.57-3.12-1.57-4.89 0-4.44 3.61-8.05 8.04-8.05zM9.474 8.01c-.18 0-.46.07-.7.33-.25.26-.95.93-.95 2.27 0 1.34.98 2.63 1.11 2.81.14.19 1.9 2.9 4.62 4.08.65.28 1.15.45 1.54.57.65.21 1.25.18 1.72.11.52-.08 1.6-.65 1.82-1.29.23-.63.23-1.18.16-1.29-.07-.11-.25-.18-.53-.32-.28-.14-1.19-.44-2.27-1.4-.84-.75-1.4-1.67-1.57-1.95-.17-.28-.02-.43.12-.57.13-.13.28-.32.42-.48.14-.16.19-.27.28-.46.09-.18.05-.35-.02-.48-.07-.14-.61-1.48-.84-2.02-.22-.54-.45-.46-.61-.47h-.49z" />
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
                  onClick={() => setContactGuest(null)}
                >
                  <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="currentColor" style={{ marginRight: '10px', color: '#22c55e' }}>
                    <path d="M12.004 2C6.51 2 2.014 6.5 2.014 12c0 2.13.67 4.13 1.81 5.79l-1.2 4.41 4.54-1.18c1.58.86 3.38 1.3 5.24 1.3 5.494 0 9.99-4.5 9.99-10S17.498 2 12.004 2zm0 1.95c4.43 0 8.04 3.61 8.04 8.05s-3.61 8.05-8.04 8.05c-1.63 0-3.19-.5-4.52-1.42l-.33-.21-2.73.71.73-2.67-.25-.37c-1.02-1.42-1.57-3.12-1.57-4.89 0-4.44 3.61-8.05 8.04-8.05zM9.474 8.01c-.18 0-.46.07-.7.33-.25.26-.95.93-.95 2.27 0 1.34.98 2.63 1.11 2.81.14.19 1.9 2.9 4.62 4.08.65.28 1.15.45 1.54.57.65.21 1.25.18 1.72.11.52-.08 1.6-.65 1.82-1.29.23-.63.23-1.18.16-1.29-.07-.11-.25-.18-.53-.32-.28-.14-1.19-.44-2.27-1.4-.84-.75-1.4-1.67-1.57-1.95-.17-.28-.02-.43.12-.57.13-.13.28-.32.42-.48.14-.16.19-.27.28-.46.09-.18.05-.35-.02-.48-.07-.14-.61-1.48-.84-2.02-.22-.54-.45-.46-.61-.47h-.49z" />
                  </svg>
                  WhatsApp Mesaj
                </a>

                {/* Instagram DM Mesaj */}
                {contactGuest.InstagramLink && igUsername && (
                  <a
                    href={`https://instagram.com/direct/t/${igUsername}`}
                    target="_blank"
                    rel="noreferrer"
                    className="btn btn-outline"
                    style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-start', padding: '0.75rem 1rem', textDecoration: 'none', color: 'inherit' }}
                    onClick={() => setContactGuest(null)}
                  >
                    <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style={{ marginRight: '10px', color: '#ec4899' }}>
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5"></rect>
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z"></path>
                      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5"></line>
                    </svg>
                    Instagram DM Mesaj
                  </a>
                )}
              </div>
            </div>
          </div>
        );
      })()}
      {/* FULLSCREEN GUEST GALLERY IMAGE MODAL WITH 1/3 EDGE TAP & SWIPE */}
      {fullscreenGalleryIndex !== null && formData.Photos && formData.Photos[fullscreenGalleryIndex] && createPortal(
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
          onClick={() => setFullscreenGalleryIndex(null)}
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
              window._guestGalTouchX = e.targetTouches[0].clientX;
            }}
            onTouchEnd={(e) => {
              if (window._guestGalTouchX == null) return;
              const diffX = window._guestGalTouchX - e.changedTouches[0].clientX;
              if (Math.abs(diffX) > 40 && formData.Photos.length > 1) {
                if (diffX > 0) setFullscreenGalleryIndex(prev => (prev < formData.Photos.length - 1 ? prev + 1 : 0));
                else setFullscreenGalleryIndex(prev => (prev > 0 ? prev - 1 : formData.Photos.length - 1));
              }
              window._guestGalTouchX = null;
            }}
          >
            <button
              type="button"
              onClick={() => handleCopyPhoto(formData.Photos[fullscreenGalleryIndex], `guest-fs-${fullscreenGalleryIndex}`)}
              style={{
                position: 'absolute',
                top: '-42px',
                right: '48px',
                background: copiedPhotoKey === `guest-fs-${fullscreenGalleryIndex}` ? '#10b981' : 'rgba(255, 255, 255, 0.18)',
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
              {copiedPhotoKey === `guest-fs-${fullscreenGalleryIndex}` ? '✅ Kopyalandı!' : '📋 Kopyala'}
            </button>
            <button
              type="button"
              className="close-btn"
              onClick={() => setFullscreenGalleryIndex(null)}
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
                if (ratio < 0.33) setFullscreenGalleryIndex(prev => (prev > 0 ? prev - 1 : formData.Photos.length - 1));
                else if (ratio > 0.66) setFullscreenGalleryIndex(prev => (prev < formData.Photos.length - 1 ? prev + 1 : 0));
              }}
            >
              <img
                src={formData.Photos[fullscreenGalleryIndex]}
                alt={`Tam Ekran Görünüm ${fullscreenGalleryIndex + 1}`}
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
                  <div style={{ position: 'absolute', bottom: '-25px', color: 'white', fontSize: '0.9rem', pointerEvents: 'none', left: '50%', transform: 'translateX(-50%)' }}>{fullscreenGalleryIndex + 1} / {formData.Photos.length}</div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {fullscreenImage && createPortal(
        <div
          className="modal-overlay"
          style={{
            backgroundColor: 'rgba(15, 23, 42, 0.92)',
            zIndex: 2600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backdropFilter: 'blur(8px)',
            cursor: 'zoom-out',
            padding: '16px'
          }}
          onClick={() => setFullscreenImage(null)}
        >
          <div
            style={{
              position: 'relative',
              maxWidth: '96vw',
              maxHeight: '96vh',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'default'
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => handleCopyPhoto(fullscreenImage, 'guest-prof-fs')}
              style={{
                position: 'absolute',
                top: '-45px',
                right: '48px',
                background: copiedPhotoKey === 'guest-prof-fs' ? '#10b981' : 'rgba(255, 255, 255, 0.2)',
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
                lineHeight: 1,
                boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
              }}
              title="Fotoğrafı Panoya Kopyala"
            >
              {copiedPhotoKey === 'guest-prof-fs' ? '✅ Kopyalandı!' : '📋 Kopyala'}
            </button>
            <button
              type="button"
              className="close-btn"
              onClick={() => setFullscreenImage(null)}
              title="Kapat (ESC)"
              style={{
                position: 'absolute',
                top: '-45px',
                right: '0px',
                background: 'rgba(255, 255, 255, 0.2)',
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
                lineHeight: 1,
                boxShadow: '0 4px 12px rgba(0,0,0,0.3)',
                transition: 'all 0.2s'
              }}
            >
              &times;
            </button>
            <img
              src={fullscreenImage}
              alt="Tam Ekran Görünüm"
              style={{
                maxWidth: '94vw',
                maxHeight: '90vh',
                width: 'auto',
                height: 'auto',
                objectFit: 'contain',
                borderRadius: '12px',
                boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)'
              }}
            />
          </div>
        </div>,
        document.body
      )}

      {/* Guest Attended Gigs Modal */}
      {gigsModalGuest && createPortal(
        <div className="modal-overlay" style={{ display: 'flex', zIndex: 1350 }} onClick={() => setGigsModalGuest(null)}>
          <div className="modal-content" style={{ maxWidth: '480px', padding: '1.5rem', borderRadius: '12px', maxHeight: '85vh', display: 'flex', flexDirection: 'column' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '1rem', flexShrink: 0 }}>
              <h2 style={{ fontSize: '1.15rem', margin: 0 }}>
                📍 {gigsModalGuest.FullName || `${gigsModalGuest.FirstName || gigsModalGuest.firstName || ''} ${gigsModalGuest.LastName || gigsModalGuest.lastName || ''}`} - Katıldığı Sahneler ({getGuestAttendedGigs(gigsModalGuest.GuestID || gigsModalGuest.id).length})
              </h2>
              <button type="button" className="close-btn" onClick={() => setGigsModalGuest(null)}>&times;</button>
            </div>
            <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem', paddingRight: '0.2rem' }}>
              {getGuestAttendedGigs(gigsModalGuest.GuestID || gigsModalGuest.id).length === 0 ? (
                <div style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '2rem 1rem' }}>
                  Henüz katıldığı bir sahne kaydı bulunmuyor.
                </div>
              ) : (
                getGuestAttendedGigs(gigsModalGuest.GuestID || gigsModalGuest.id).map(gig => {
                  const rawDate = gig.GigDate || gig.gigDate;
                  let dateFormatted = '-';
                  if (rawDate) {
                    const dateObj = new Date(rawDate);
                    const dStr = dateObj.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
                    const wStr = dateObj.toLocaleDateString('tr-TR', { weekday: 'long' });
                    dateFormatted = `${dStr}, ${wStr}`;
                  }
                  const relativeTime = formatGigRelativeTime(rawDate);
                  const venueName = gig.VenueName || gig.venueName || 'Bilinmeyen Mekân';
                  const cityName = gig.CityName || gig.cityName;
                  const venueStr = `${venueName}${cityName && cityName !== '-' ? ' (' + cityName + ')' : ''}`;

                  return (
                    <div
                      key={gig.GigID || gig.id}
                      className="guest-gig-card-item"
                      onClick={() => {
                        setGigsModalGuest(null);
                        const gigId = gig.GigID || gig.id;
                        const gigsNavBtn = document.querySelector('button.nav-btn[data-target="gigs"], #navMenu button[data-target="gigs"]');
                        if (gigsNavBtn) gigsNavBtn.click();
                        window.dispatchEvent(new CustomEvent('open-gig-from-guest', { detail: { gigId } }));
                        if (window.openGigModal) {
                          window.openGigModal(gigId);
                        }
                      }}
                      style={{ padding: '0.8rem 1rem', borderRadius: '10px', border: '1px solid var(--border)', background: '#f8fafc', cursor: 'pointer', transition: 'all 0.2s ease' }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <div>
                          <div style={{ fontWeight: 700, fontSize: '0.95rem', color: '#1e293b' }}>📍 {venueStr}</div>
                          <div style={{ fontSize: '0.82rem', color: '#64748b', marginTop: '0.25rem' }}>
                            📅 {dateFormatted} <span style={{ color: 'var(--primary)', fontWeight: 600 }}>{relativeTime}</span>
                          </div>
                        </div>
                        <span style={{ color: 'var(--primary)', fontSize: '1.1rem', fontWeight: 'bold', paddingLeft: '0.5rem' }}>↗</span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Note Popup Modal */}
      {noteModalGuest && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setNoteModalGuest(null)}>
          <div className="modal-content" style={{ maxWidth: '450px', width: '90%', margin: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '0.75rem', paddingBottom: '0.5rem' }}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>📝 {noteModalGuest.FullName} - Notlar</h2>
              <button className="close-btn" onClick={() => setNoteModalGuest(null)}>&times;</button>
            </div>
            <div style={{ padding: '1rem', background: 'var(--surface-muted)', borderRadius: '8px', fontSize: '0.95rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--text-main)', lineHeight: 1.5, maxHeight: '60vh', overflowY: 'auto' }}>
              {noteModalGuest.Notes || 'Herhangi bir not bulunmamaktadır.'}
            </div>
            <div style={{ marginTop: '1rem', textAlign: 'right' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setNoteModalGuest(null)}>Kapat</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* Quick Add School / Department / City / District Modal */}
      {quickParamModal && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2300, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setQuickParamModal(null)}>
          <div className="modal-content" style={{ maxWidth: '400px', width: '90%', margin: 'auto' }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-header" style={{ marginBottom: '1rem', paddingBottom: '0.75rem' }}>
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
                {quickParamModal.type === 'school' ? '🏫 Yeni Okul Ekle'
                  : quickParamModal.type === 'department' ? '🎓 Yeni Bölüm Ekle'
                    : quickParamModal.type === 'cyCity' ? '🇨🇾 Yeni Kıbrıs Şehri Ekle'
                      : quickParamModal.type === 'cyDistrict' ? '🇨🇾 Yeni İlçe / Belde Ekle'
                        : quickParamModal.type === 'trCity' ? '🇹🇷 Yeni İl Ekle'
                          : '🇹🇷 Yeni İlçe Ekle'}
              </h2>
              <button type="button" className="close-btn" onClick={() => setQuickParamModal(null)}>&times;</button>
            </div>
            <form onSubmit={handleQuickAddParamSubmit}>
              <div className="form-group">
                <label>
                  {quickParamModal.type === 'school' ? 'Okul Adı'
                    : quickParamModal.type === 'department' ? 'Bölüm Adı'
                      : (quickParamModal.type === 'cyCity' || quickParamModal.type === 'trCity') ? 'Şehir / İl Adı'
                        : 'İlçe / Belde Adı'}
                </label>
                <input
                  type="text"
                  value={quickParamModal.value}
                  onChange={(e) => setQuickParamModal(prev => ({ ...prev, value: e.target.value }))}
                  placeholder={
                    quickParamModal.type === 'school' ? 'Örn: Yakın Doğu Üniversitesi...'
                      : quickParamModal.type === 'department' ? 'Örn: Bilgisayar Mühendisliği...'
                        : (quickParamModal.type === 'cyCity' || quickParamModal.type === 'trCity') ? 'Örn: Girne, İstanbul...'
                          : 'Örn: Alsancak, Kadıköy...'
                  }
                  autoFocus
                  required
                />
              </div>
              <div className="modal-actions" style={{ marginTop: '1.25rem' }}>
                <button type="button" className="btn btn-outline" onClick={() => setQuickParamModal(null)}>İptal</button>
                <button type="submit" className="btn btn-primary">Ekle</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* Promise Add/Edit Modal */}
      <PromiseModal
        isOpen={promiseModalState.isOpen}
        editingPromise={promiseModalState.editingPromise}
        lockedGuest={promiseModalState.lockedGuest}
        onClose={() => setPromiseModalState({ isOpen: false, editingPromise: null, lockedGuest: null })}
      />

      {/* Guests List Related Guests Context Menu */}
      {listRelatedMenu && (() => {
        const sourceGuest = guests.find(g => Number(g.GuestID) === Number(listRelatedMenu.guestId));
        if (!sourceGuest) return null;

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

        const totalRelatedCount = relatedGuests.length + indirectGuests.length;

        const renderListRelatedRow = (rg) => {
          const relPicUrl = rg.ProfilePicture ? getUploadsUrl(rg.ProfilePicture) : null;
          return (
            <div
              key={rg.GuestID}
              onClick={() => {
                setListRelatedMenu(null);
                openModal(rg);
              }}
              className="listbox-item"
              style={{
                padding: '0.36rem 0.55rem',
                fontSize: '0.86rem',
                flexShrink: 0
              }}
              title={`${rg.FullName} kaydına git`}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
                {relPicUrl ? (
                  <img
                    src={relPicUrl}
                    alt={rg.FullName}
                    onClick={(e) => {
                      e.stopPropagation();
                      setFullscreenImage(relPicUrl);
                    }}
                    title="Fotoğrafı büyüt"
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      objectFit: 'cover',
                      cursor: 'zoom-in',
                      flexShrink: 0,
                      border: '1px solid var(--border-strong)'
                    }}
                  />
                ) : (
                  <span
                    style={{
                      width: '24px',
                      height: '24px',
                      borderRadius: '50%',
                      background: '#e2e8f0',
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
              </div>
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--primary)', flexShrink: 0 }}>
                ↗
              </span>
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
            onClick={() => setListRelatedMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setListRelatedMenu(null);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              onContextMenu={(e) => e.stopPropagation()}
              style={{
                position: 'fixed',
                top: `${listRelatedMenu.y}px`,
                left: `${listRelatedMenu.x}px`,
                width: '300px',
                maxHeight: `calc(100vh - ${Math.max(24, listRelatedMenu.y + 12)}px)`,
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
                    İlişkili Misafirler ({relatedGuests.length}{indirectGuests.length > 0 ? ` + ${indirectGuests.length} dolaylı` : ''})
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setListRelatedMenu(null)}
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
                    {relatedGuests.map(renderListRelatedRow)}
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
                        {indirectGuests.map(renderListRelatedRow)}
                      </>
                    )}
                  </>
                ) : (
                  <div style={{ padding: '0.9rem 0.6rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                    Bu misafirin kayıtlı ilişkili misafiri bulunmuyor.
                  </div>
                )}
              </div>
            </div>
          </div>,
          document.body
        );
      })()}
    </div>
  );
}
