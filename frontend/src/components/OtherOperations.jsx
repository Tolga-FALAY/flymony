import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';
import { getUploadsUrl, copyImageToClipboard } from '../utils/chordUtils';

export default function OtherOperations() {
  const [currentView, setCurrentView] = useState('home'); // 'home' or 'bulk-photo'
  const [guests, setGuests] = useState([]);
  const [selectedPhotos, setSelectedPhotos] = useState([]);
  const [selectedGuestIds, setSelectedGuestIds] = useState(new Set());
  const [guestSearch, setGuestSearch] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [showOnlySelected, setShowOnlySelected] = useState(false);
  const [fullscreenProfilePic, setFullscreenProfilePic] = useState(null);
  const [isProfilePicCopied, setIsProfilePicCopied] = useState(false);
  const [relatedMenu, setRelatedMenu] = useState(null); // { guestId, x, y }

  const cameraInputRef = useRef(null);
  const browseInputRef = useRef(null);
  const longPressTimerRef = useRef(null);
  const longPressStartPosRef = useRef(null);
  const longPressTriggeredRef = useRef(false);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!fullscreenProfilePic && !relatedMenu) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape' || e.key === 'Esc') {
        e.preventDefault();
        if (fullscreenProfilePic) setFullscreenProfilePic(null);
        else if (relatedMenu) setRelatedMenu(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [fullscreenProfilePic, relatedMenu]);

  const openRelatedMenuAt = (guest, clientX, clientY) => {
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
    const estimatedHeight = Math.min(window.innerHeight - 24, 130 + totalCount * 36);
    const x = Math.min(Math.max(8, clientX), Math.max(8, window.innerWidth - menuWidth - 12));
    const y = Math.min(Math.max(12, clientY), Math.max(12, window.innerHeight - estimatedHeight - 12));
    setRelatedMenu({ guestId: guest.GuestID, x, y });
  };

  const handleGuestContextMenu = (e, guest) => {
    e.preventDefault();
    e.stopPropagation();
    openRelatedMenuAt(guest, e.clientX, e.clientY);
  };

  const handleGuestTouchStart = (e, guest) => {
    if (!e.touches || e.touches.length !== 1) return;
    const touch = e.touches[0];
    longPressStartPosRef.current = { x: touch.clientX, y: touch.clientY };
    longPressTriggeredRef.current = false;
    if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = setTimeout(() => {
      longPressTriggeredRef.current = true;
      openRelatedMenuAt(guest, touch.clientX, touch.clientY);
    }, 450);
  };

  const handleGuestTouchMove = (e) => {
    if (!longPressTimerRef.current || !longPressStartPosRef.current || !e.touches || !e.touches[0]) return;
    const touch = e.touches[0];
    const dx = Math.abs(touch.clientX - longPressStartPosRef.current.x);
    const dy = Math.abs(touch.clientY - longPressStartPosRef.current.y);
    if (dx > 10 || dy > 10) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  const handleGuestTouchEnd = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  };

  // Global paste handler for images when in bulk photo panel
  useEffect(() => {
    const handleGlobalPaste = async (event) => {
      if (currentView !== 'bulk-photo') return;
      if (document.querySelector('.modal-overlay')) return;
      if (document.activeElement && document.activeElement.name === 'guestSearch') {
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
          const compressedBase64 = await compressImage(imageFile, 800, 800, 0.7);
          setSelectedPhotos(prev => [...prev, compressedBase64]);
        } catch (err) {
          alert("Görsel yapıştırılırken hata oluştu: " + err.message);
        }
      }
    };
    
    document.addEventListener('paste', handleGlobalPaste);
    return () => {
      document.removeEventListener('paste', handleGlobalPaste);
    };
  }, [currentView]);

  useEffect(() => {
    const syncFromStore = () => setGuests([...store.guests]);
    if (store.isLoaded) {
      syncFromStore();
    } else {
      store.load().then(syncFromStore);
    }
    window.addEventListener('store-updated', syncFromStore);
    return () => window.removeEventListener('store-updated', syncFromStore);
  }, []);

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

  const handlePhotosUpload = async (e) => {
    const files = Array.from(e.target.files);
    if (!files.length) return;
    try {
      const promises = files.map(file => compressImage(file, 800, 800, 0.7));
      const compressedImages = await Promise.all(promises);
      setSelectedPhotos(prev => [...prev, ...compressedImages]);
    } catch (err) {
      alert("Görsel yüklenirken hata oluştu: " + err.message);
    }
    e.target.value = ""; // Reset
  };

  const removePhoto = (indexToRemove) => {
    setSelectedPhotos(prev => prev.filter((_, idx) => idx !== indexToRemove));
  };

  const pastePhoto = async () => {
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
            setSelectedPhotos(prev => [...prev, compressedBase64]);
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        alert("Panoda doğrudan okunabilir bir görsel bulunamadı.\n\nEğer Windows Explorer'dan bir dosya kopyaladıysanız, lütfen bu panel açıkken klavyenizden CTRL+V tuşlarına basarak yapıştırın!");
      }
    } catch (err) {
      alert("Doğrudan pano okuma engellendi (Güvenlik Kısıtlaması).\n\nLütfen görselinizi yapıştırmak için klavyenizden CTRL+V kısayolunu kullanın!");
    }
  };

  const toggleGuestSelection = (guestId) => {
    setSelectedGuestIds(prev => {
      const next = new Set(prev);
      if (next.has(guestId)) {
        next.delete(guestId);
      } else {
        next.add(guestId);
      }
      return next;
    });
  };

  const clearGuestSelection = () => {
    setSelectedGuestIds(new Set());
    setShowOnlySelected(false);
  };

  const toggleShowOnlySelected = () => {
    if (!showOnlySelected) {
      setGuestSearch('');
      setShowOnlySelected(true);
    } else {
      setShowOnlySelected(false);
    }
  };

  const handleSave = async () => {
    if (selectedPhotos.length === 0) {
      alert("Lütfen en az bir fotoğraf ekleyin.");
      return;
    }
    if (selectedGuestIds.size === 0) {
      alert("Lütfen en az bir misafir seçin.");
      return;
    }

    setIsSaving(true);
    try {
      const savePromises = Array.from(selectedGuestIds).map(async (guestId) => {
        const guest = guests.find(g => g.GuestID === guestId);
        if (!guest) return;
        const currentPhotos = guest.Photos || [];
        const updatedPhotos = [...currentPhotos, ...selectedPhotos];
        
        return api.updateGuest(guestId, {
          FirstName:      guest.FirstName,
          LastName:       guest.LastName,
          PhoneNumber:    guest.PhoneNumber,
          City:           guest.City || '',
          CityTR:         guest.CityTR || '',
          SchoolID:       guest.SchoolID || null,
          DepartmentID:   guest.DepartmentID || null,
          InstagramLink:  guest.InstagramLink,
          Notes:          guest.Notes,
          ProfilePicture: guest.ProfilePicture,
          BirthDateDay:   guest.BirthDateDay,
          BirthDateMonth: guest.BirthDateMonth,
          BirthDateYear:  guest.BirthDateYear,
          Photos:         updatedPhotos,
          RelatedGuestIDs: guest.RelatedGuestIDs || [],
          IsMusician:     guest.IsMusician ? 1 : 0
        }).then((res) => {
          const finalPhotos = res?.Photos || updatedPhotos;
          const finalPic = res?.ProfilePicture || guest.ProfilePicture;
          // Store'u güncelle — Firestore okuma YOK
          store.updateGuest(guestId, { ...guest, ProfilePicture: finalPic, Photos: finalPhotos });
        });
      });

      await Promise.all(savePromises);
      alert(`Fotoğraflar seçilen ${selectedGuestIds.size} misafirin albümüne başarıyla ayrı ayrı kaydedildi!`);
      
      // Reset state and return to dashboard
      setSelectedPhotos([]);
      setSelectedGuestIds(new Set());
      setGuestSearch('');
      setShowOnlySelected(false);
      setCurrentView('home');
    } catch (err) {
      alert("Kaydetme işlemi sırasında hata oluştu: " + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  const handleCancel = () => {
    if (window.confirm("Yapılan tüm seçimler iptal edilecektir. Emin misiniz?")) {
      setSelectedPhotos([]);
      setSelectedGuestIds(new Set());
      setGuestSearch('');
      setShowOnlySelected(false);
      setCurrentView('home');
    }
  };

  // Filter guests locally
  const filteredGuests = guests.filter(g => {
    if (showOnlySelected && !selectedGuestIds.has(g.GuestID)) {
      return false;
    }
    const fullName = (g.FullName || '').toLocaleLowerCase('tr-TR');
    return fullName.includes(guestSearch.toLocaleLowerCase('tr-TR'));
  });

  if (currentView === 'bulk-photo') {
    return (
      <div className="tab-content active" style={{ animation: 'fadeIn 0.4s ease-out' }}>
        <div className="section-header">
          <button className="btn btn-outline btn-sm" onClick={handleCancel}>← Geri Dön</button>
          <h2>Toplu Fotoğraf İşleme</h2>
        </div>
        <p className="section-subtitle" style={{ fontSize: '0.95rem', color: 'var(--text-muted)', marginTop: '-0.5rem', marginBottom: '1.5rem' }}>
          Yükleyeceğiniz fotoğraflar, işaretleyeceğiniz tüm misafirlerin albümlerine ayrı ayrı eklenecektir.
        </p>

        <div className="bulk-layout" style={{ display: 'flex', gap: '2rem', flexWrap: 'wrap' }}>
          {/* Photos Upload (Left Column) */}
          <div className="bulk-col" style={{ flex: '1 1 350px', display: 'flex', flexDirection: 'column' }}>
            <div className="form-group">
              <div className="bulk-header-row">
                <label style={{ margin: 0, fontWeight: 600 }}>Fotoğrafları Seçin</label>
                <div className="bulk-action-buttons">
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => cameraInputRef.current?.click()}>📷 Fotoğraf Çek</button>
                  <button type="button" className="btn btn-sm btn-outline" onClick={() => browseInputRef.current?.click()}>📂 Görsel Ekle</button>
                  <button type="button" className="btn btn-sm btn-outline" onClick={pastePhoto}>📋 Yapıştır</button>
                </div>
              </div>

              <input 
                type="file" 
                ref={cameraInputRef} 
                accept="image/*" 
                capture="environment" 
                multiple 
                style={{ display: 'none' }} 
                onChange={handlePhotosUpload} 
              />
              <input 
                type="file" 
                ref={browseInputRef} 
                accept="image/*" 
                multiple 
                style={{ display: 'none' }} 
                onChange={handlePhotosUpload} 
              />

              <div className="gallery-previews-grid" style={{ minHeight: '150px', maxHeight: '300px' }}>
                {selectedPhotos.map((photo, index) => (
                  <div key={index} className="gallery-preview-item">
                    <img src={photo} alt={`Toplu Görsel ${index + 1}`} />
                    <button type="button" className="gallery-preview-delete-badge" onClick={() => removePhoto(index)} title="Sil">&times;</button>
                  </div>
                ))}
                {selectedPhotos.length === 0 && (
                  <div className="gallery-empty-placeholder">
                    <span>Henüz fotoğraf eklenmemiş. Fotoğraf çekebilir, galeriden seçebilir veya panodan yapıştırabilirsiniz (CTRL+V).</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Guest Selection (Right Column) */}
          <div className="bulk-col" style={{ flex: '1 1 350px', display: 'flex', flexDirection: 'column' }}>
            <div className="form-group" style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
              <label style={{ fontWeight: 600, marginBottom: '0.25rem' }}>
                Misafirleri İşaretleyin {selectedGuestIds.size > 0 && <span style={{ fontWeight: 'bold', color: '#000000' }}> ({selectedGuestIds.size} misafir seçildi)</span>}
              </label>
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '0.5rem' }}>
                <input 
                  type="text" 
                  name="guestSearch" 
                  placeholder="Misafir ara..." 
                  value={guestSearch}
                  onChange={(e) => setGuestSearch(e.target.value)}
                  style={{ flex: 1, margin: 0, padding: '0.5rem 0.75rem', fontSize: '0.9rem' }}
                />
              </div>
              <div className="bulk-action-buttons" style={{ marginBottom: '0.5rem' }}>
                <button 
                  type="button" 
                  className={`btn btn-sm ${showOnlySelected ? '' : 'btn-outline'}`}
                  style={showOnlySelected ? { flex: 1, backgroundColor: 'var(--primary)', color: '#ffffff', borderColor: 'var(--primary)' } : { flex: 1 }}
                  onClick={toggleShowOnlySelected}
                >
                  {showOnlySelected ? 'Tümü' : 'Seçilenler'}
                </button>
                <button 
                  type="button" 
                  className="btn btn-sm" 
                  style={{ flex: 1, backgroundColor: '#fee2e2', color: '#dc2626', border: '1px solid #fca5a5' }} 
                  onClick={clearGuestSelection}
                >
                  Seçimleri Temizle
                </button>
              </div>
              <div className="listbox-container" style={{ flex: 1, minHeight: '200px', maxHeight: '300px' }}>
                {filteredGuests.map(g => {
                  const isSelected = selectedGuestIds.has(g.GuestID);
                  const profilePicUrl = g.ProfilePicture ? getUploadsUrl(g.ProfilePicture) : null;
                  const relatedCount = (g.RelatedGuestIDs || []).length;
                  return (
                    <div 
                      key={g.GuestID} 
                      className={`listbox-item ${isSelected ? 'selected' : ''}`} 
                      style={{
                        userSelect: 'none',
                        WebkitUserSelect: 'none',
                        WebkitTouchCallout: 'none'
                      }}
                      onClick={() => {
                        if (longPressTriggeredRef.current) {
                          longPressTriggeredRef.current = false;
                          return;
                        }
                        toggleGuestSelection(g.GuestID);
                      }}
                      onContextMenu={(e) => handleGuestContextMenu(e, g)}
                      onTouchStart={(e) => handleGuestTouchStart(e, g)}
                      onTouchMove={handleGuestTouchMove}
                      onTouchEnd={handleGuestTouchEnd}
                      onTouchCancel={handleGuestTouchEnd}
                      title="Seçmek için tıklayın • İlişkili misafirleri görmek için 🔗 ikonuna basın, sağ tıklayın veya uzun basın"
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flex: 1, minWidth: 0 }}>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            openRelatedMenuAt(g, rect.left, rect.bottom + 4);
                          }}
                          onTouchStart={(e) => e.stopPropagation()}
                          title={`İlişkili misafirleri göster (${relatedCount})`}
                          style={{
                            width: '24px',
                            height: '24px',
                            minWidth: '24px',
                            padding: 0,
                            margin: 0,
                            borderRadius: '6px',
                            border: isSelected ? '1px solid rgba(255, 255, 255, 0.45)' : '1px solid var(--border-strong)',
                            background: isSelected ? 'rgba(255, 255, 255, 0.2)' : 'var(--surface-muted)',
                            color: isSelected ? '#ffffff' : 'var(--text-main)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.78rem',
                            cursor: 'pointer',
                            flexShrink: 0,
                            lineHeight: 1,
                            opacity: relatedCount > 0 ? 1 : 0.42
                          }}
                        >
                          🔗
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            window.dispatchEvent(new CustomEvent('open-guest-modal-from-external', { detail: { guest: g, keepCurrentTab: true } }));
                          }}
                          onTouchStart={(e) => e.stopPropagation()}
                          title={`${g.FullName} kaydını düzenle`}
                          style={{
                            width: '24px',
                            height: '24px',
                            minWidth: '24px',
                            padding: 0,
                            margin: 0,
                            borderRadius: '6px',
                            border: isSelected ? '1px solid rgba(255, 255, 255, 0.45)' : '1px solid var(--border-strong)',
                            background: isSelected ? 'rgba(255, 255, 255, 0.2)' : 'var(--surface-muted)',
                            color: isSelected ? '#ffffff' : 'var(--text-main)',
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.78rem',
                            cursor: 'pointer',
                            flexShrink: 0,
                            lineHeight: 1
                          }}
                        >
                          ✏️
                        </button>
                        {profilePicUrl ? (
                          <img
                            src={profilePicUrl}
                            alt={g.FullName}
                            onClick={(e) => {
                              e.stopPropagation();
                              setIsProfilePicCopied(false);
                              setFullscreenProfilePic(profilePicUrl);
                            }}
                            title="Profil fotoğrafını büyüt"
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '50%',
                              objectFit: 'cover',
                              cursor: 'zoom-in',
                              flexShrink: 0,
                              border: isSelected ? '1.5px solid rgba(255, 255, 255, 0.85)' : '1.5px solid var(--border-strong)'
                            }}
                          />
                        ) : (
                          <span
                            style={{
                              width: '26px',
                              height: '26px',
                              borderRadius: '50%',
                              background: isSelected ? 'rgba(255, 255, 255, 0.22)' : '#e2e8f0',
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              fontSize: '0.72rem',
                              flexShrink: 0
                            }}
                          >
                            👤
                          </span>
                        )}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{g.FullName}</span>
                      </div>
                      {isSelected && <span style={{ fontSize: '0.8rem', flexShrink: 0 }}>✓</span>}
                    </div>
                  );
                })}
                {filteredGuests.length === 0 && (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.9rem', padding: '0.5rem' }}>Misafir bulunamadı.</div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="modal-actions" style={{ marginTop: '2rem', borderTop: '1px solid rgba(0,0,0,0.05)', paddingTop: '1.5rem' }}>
          <button type="button" className="btn btn-outline" onClick={handleCancel} disabled={isSaving}>İptal</button>
          <button type="button" className="btn btn-primary" onClick={handleSave} disabled={isSaving}>
            {isSaving ? 'Kaydediliyor...' : 'Fotoğrafları Kaydet'}
          </button>
        </div>

        {fullscreenProfilePic && createPortal(
          <div
            className="modal-overlay"
            style={{
              backgroundColor: 'rgba(15, 23, 42, 0.92)',
              zIndex: 2500,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backdropFilter: 'blur(8px)',
              cursor: 'zoom-out',
              padding: '16px'
            }}
            onClick={() => setFullscreenProfilePic(null)}
          >
            <div
              style={{
                position: 'relative',
                maxWidth: '94vw',
                maxHeight: '94vh',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'default'
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                onClick={async () => {
                  const ok = await copyImageToClipboard(fullscreenProfilePic);
                  if (ok) {
                    setIsProfilePicCopied(true);
                    setTimeout(() => setIsProfilePicCopied(false), 2000);
                  }
                }}
                style={{
                  position: 'absolute',
                  top: '-45px',
                  right: '48px',
                  background: isProfilePicCopied ? '#10b981' : 'rgba(255, 255, 255, 0.2)',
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
                {isProfilePicCopied ? '✅ Kopyalandı!' : '📋 Kopyala'}
              </button>
              <button
                type="button"
                className="close-btn"
                onClick={() => setFullscreenProfilePic(null)}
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
                  boxShadow: '0 4px 12px rgba(0,0,0,0.3)'
                }}
              >
                &times;
              </button>
              <img
                src={fullscreenProfilePic}
                alt="Profil Büyük Görünüm"
                style={{
                  maxWidth: '92vw',
                  maxHeight: '88vh',
                  objectFit: 'contain',
                  borderRadius: '12px',
                  boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.7)'
                }}
              />
            </div>
          </div>,
          document.body
        )}

        {relatedMenu && (() => {
          const sourceGuest = guests.find(g => Number(g.GuestID) === Number(relatedMenu.guestId));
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

          const hasUnselectedRelated = relatedGuests.some(rg => !selectedGuestIds.has(rg.GuestID));
          const totalRelatedCount = relatedGuests.length + indirectGuests.length;

          const renderRelatedItem = (rg) => {
            const isRelSelected = selectedGuestIds.has(rg.GuestID);
            const relPicUrl = rg.ProfilePicture ? getUploadsUrl(rg.ProfilePicture) : null;
            return (
              <div
                key={rg.GuestID}
                onClick={() => toggleGuestSelection(rg.GuestID)}
                className={`listbox-item ${isRelSelected ? 'selected' : ''}`}
                style={{
                  padding: '0.34rem 0.55rem',
                  fontSize: '0.86rem',
                  flexShrink: 0
                }}
                title={isRelSelected ? 'Seçimi kaldır' : 'Toplu fotoğraf için işaretle'}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flex: 1, minWidth: 0 }}>
                  {relPicUrl ? (
                    <img
                      src={relPicUrl}
                      alt={rg.FullName}
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        objectFit: 'cover',
                        flexShrink: 0,
                        border: isRelSelected ? '1.5px solid rgba(255,255,255,0.85)' : '1px solid var(--border-strong)'
                      }}
                    />
                  ) : (
                    <span
                      style={{
                        width: '24px',
                        height: '24px',
                        borderRadius: '50%',
                        background: isRelSelected ? 'rgba(255,255,255,0.22)' : '#e2e8f0',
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
                <span style={{ fontSize: '0.78rem', fontWeight: 700, flexShrink: 0 }}>
                  {isRelSelected ? '✓' : '+'}
                </span>
              </div>
            );
          };

          return createPortal(
            <div
              style={{
                position: 'fixed',
                inset: 0,
                zIndex: 2400
              }}
              onClick={() => setRelatedMenu(null)}
              onContextMenu={(e) => {
                e.preventDefault();
                setRelatedMenu(null);
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                onContextMenu={(e) => e.stopPropagation()}
                style={{
                  position: 'fixed',
                  top: `${relatedMenu.y}px`,
                  left: `${relatedMenu.x}px`,
                  width: '300px',
                  maxHeight: `calc(100vh - ${Math.max(24, relatedMenu.y + 12)}px)`,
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
                    onClick={() => setRelatedMenu(null)}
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
                      {relatedGuests.map(renderRelatedItem)}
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
                          {indirectGuests.map(renderRelatedItem)}
                        </>
                      )}
                    </>
                  ) : (
                    <div style={{ padding: '0.9rem 0.6rem', textAlign: 'center', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                      Bu misafirin kayıtlı ilişkili misafiri bulunmuyor.
                    </div>
                  )}
                </div>

                {/* Footer Quick Select All */}
                {relatedGuests.length > 1 && hasUnselectedRelated && (
                  <div style={{ padding: '0.4rem 0.5rem', borderTop: '1px solid var(--border)', background: 'var(--surface-muted)', flexShrink: 0 }}>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      style={{ width: '100%', padding: '0.35rem 0.6rem', fontSize: '0.8rem' }}
                      onClick={() => {
                        setSelectedGuestIds(prev => {
                          const next = new Set(prev);
                          relatedGuests.forEach(rg => next.add(rg.GuestID));
                          return next;
                        });
                      }}
                    >
                      ✓ Tüm İlişkili Misafirleri İşaretle ({relatedGuests.length})
                    </button>
                  </div>
                )}
              </div>
            </div>,
            document.body
          );
        })()}
      </div>
    );
  }

  return (
    <div className="tab-content active" style={{ animation: 'fadeIn 0.4s ease-out' }}>
      <div className="section-header">
        <h2>Diğer İşlemler</h2>
      </div>
      
      <div className="operations-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: '1.5rem', marginTop: '1.5rem' }}>
        <div className="operation-card active" onClick={() => setCurrentView('bulk-photo')}>
          <div className="operation-icon" style={{ fontSize: '2.2rem', lineHeight: 1 }}>👥📷</div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0.25rem 0' }}>Toplu Foto İşleme</h3>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.4, flexGrow: 1 }}>
            Cihazınızdan seçtiğiniz veya kamerayla çektiğiniz fotoğrafları, birden fazla misafirin profiline tek seferde kaydedin.
          </p>
          <button className="btn btn-primary btn-sm" style={{ marginTop: '0.5rem', width: '100%' }}>Başlat</button>
        </div>
        
        <div className="operation-card disabled">
          <div className="operation-icon" style={{ fontSize: '2.2rem', lineHeight: 1 }}>📊</div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0.25rem 0' }}>Veri İşleme</h3>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.4, flexGrow: 1 }}>
            Sistem verilerini dışa aktarın veya yedeklerden geri yükleyin.
          </p>
          <span className="badge-soon" style={{ marginTop: '0.5rem' }}>Yakında</span>
        </div>

        <div className="operation-card disabled">
          <div className="operation-icon" style={{ fontSize: '2.2rem', lineHeight: 1 }}>⚙️</div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0.25rem 0' }}>Bakım Programları</h3>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.4, flexGrow: 1 }}>
            Kullanılmayan veya mükerrer verileri temizleyerek veritabanını optimize edin.
          </p>
          <span className="badge-soon" style={{ marginTop: '0.5rem' }}>Yakında</span>
        </div>

        <div className="operation-card disabled">
          <div className="operation-icon" style={{ fontSize: '2.2rem', lineHeight: 1 }}>📋</div>
          <h3 style={{ fontSize: '1.15rem', fontWeight: 700, margin: '0.25rem 0' }}>Raporlar Alma</h3>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)', lineHeight: 1.4, flexGrow: 1 }}>
            Detaylı istatistikler ve istek analizi raporları oluşturun.
          </p>
          <span className="badge-soon" style={{ marginTop: '0.5rem' }}>Yakında</span>
        </div>
      </div>
    </div>
  );
}
