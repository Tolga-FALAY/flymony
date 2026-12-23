import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';
import { PROMISE_STATUSES, getPromiseShortcutDates } from '../utils/guestMeta';

export default function PromiseModal({ isOpen, onClose, editingPromise = null, lockedGuest = null }) {
  const [guests, setGuests] = useState([...(store.guests || [])]);
  const [venues, setVenues] = useState([...(store.venues || [])]);
  const [locationCities, setLocationCities] = useState([...(store.locationCities || [])]);

  const [guestSearch, setGuestSearch] = useState('');
  const [selectedGuestId, setSelectedGuestId] = useState('');
  const [note, setNote] = useState('');
  const [targetDate, setTargetDate] = useState('');
  const [targetPeriodLabel, setTargetPeriodLabel] = useState('');
  const [targetCityName, setTargetCityName] = useState('');
  const [targetVenueID, setTargetVenueID] = useState('');
  const [status, setStatus] = useState('Bekliyor');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const sync = () => {
      setGuests([...(store.guests || [])]);
      setVenues([...(store.venues || [])]);
      setLocationCities([...(store.locationCities || [])]);
    };
    window.addEventListener('store-updated', sync);
    return () => window.removeEventListener('store-updated', sync);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    if (editingPromise) {
      setSelectedGuestId(String(editingPromise.GuestID || ''));
      setNote(editingPromise.Note || '');
      setTargetDate(editingPromise.TargetDate || '');
      setTargetPeriodLabel(editingPromise.TargetPeriodLabel || '');
      setTargetCityName(editingPromise.TargetCityName || '');
      setTargetVenueID(editingPromise.TargetVenueID ? String(editingPromise.TargetVenueID) : '');
      setStatus(editingPromise.Status || 'Bekliyor');
      setGuestSearch('');
    } else {
      setSelectedGuestId(lockedGuest ? String(lockedGuest.GuestID) : '');
      setNote('');
      setTargetDate('');
      setTargetPeriodLabel('');
      setTargetCityName('');
      setTargetVenueID('');
      setStatus('Bekliyor');
      setGuestSearch('');
    }
  }, [isOpen, editingPromise, lockedGuest]);

  if (!isOpen) return null;

  const shortcuts = getPromiseShortcutDates();
  const cyCities = locationCities.filter(c => c.Country === 'CY');
  const trCities = locationCities.filter(c => c.Country === 'TR');

  const resolvedGuest = lockedGuest || guests.find(g => Number(g.GuestID) === Number(selectedGuestId));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const gId = lockedGuest ? Number(lockedGuest.GuestID) : Number(selectedGuestId);
    if (!gId) {
      alert('Lütfen bir misafir seçin.');
      return;
    }
    if (!note.trim()) {
      alert('Lütfen misafirin sözünü veya hatırlatma notunu yazın.');
      return;
    }

    setIsSaving(true);
    try {
      const payload = {
        GuestID: gId,
        Note: note.trim(),
        TargetDate: targetDate || '',
        TargetPeriodLabel: targetPeriodLabel || '',
        TargetCityName: targetCityName || '',
        TargetVenueID: targetVenueID ? Number(targetVenueID) : null,
        Status: status
      };

      if (editingPromise) {
        const updated = await api.updateGuestPromise(editingPromise.PromiseID, payload);
        store.updateGuestPromise(editingPromise.PromiseID, updated);
      } else {
        const created = await api.createGuestPromise(payload);
        store.addGuestPromise(created);
      }
      onClose();
    } catch (err) {
      alert('Kaydetme hatası: ' + err.message);
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      className="modal-overlay"
      style={{ zIndex: 2550, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
      onClick={onClose}
    >
      <div
        className="modal-content"
        style={{ maxWidth: '520px', width: '94%', maxHeight: '90vh', overflowY: 'auto', margin: 'auto' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header" style={{ marginBottom: '1rem', paddingBottom: '0.75rem' }}>
          <h2 style={{ fontSize: '1.15rem', margin: 0 }}>
            {editingPromise ? '📅 Geliş Sözünü Düzenle' : '📅 Yeni Geliş Sözü / Hatırlatıcı'}
          </h2>
          <button type="button" className="close-btn" onClick={onClose}>&times;</button>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Guest Picker (if not locked) */}
          {lockedGuest || editingPromise ? (
            <div style={{ marginBottom: '1rem', padding: '0.6rem 0.85rem', borderRadius: '10px', background: 'var(--surface-muted)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
              <span style={{ fontSize: '1.1rem' }}>👤</span>
              <span style={{ fontWeight: 700, color: 'var(--text-main)' }}>
                {resolvedGuest ? resolvedGuest.FullName : `Misafir #${selectedGuestId}`}
              </span>
            </div>
          ) : (
            <div className="form-group" style={{ position: 'relative' }}>
              <label>Misafir</label>
              {resolvedGuest ? (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0.55rem 0.75rem', borderRadius: '8px', border: '1px solid var(--primary)', background: 'var(--primary-soft)' }}>
                  <span style={{ fontWeight: 700, color: 'var(--primary-strong)' }}>👤 {resolvedGuest.FullName}</span>
                  <button type="button" className="btn btn-sm btn-outline" style={{ padding: '2px 8px', fontSize: '0.75rem' }} onClick={() => setSelectedGuestId('')}>
                    Değiştir
                  </button>
                </div>
              ) : (
                <>
                  <input
                    type="text"
                    placeholder="Misafir adı yazıp seçin..."
                    value={guestSearch}
                    onChange={(e) => setGuestSearch(e.target.value)}
                    autoFocus
                  />
                  {guestSearch.trim() && (
                    <div className="listbox-container" style={{ maxHeight: '190px', marginTop: '4px' }}>
                      {guests
                        .filter(g => (g.FullName || '').toLocaleLowerCase('tr-TR').includes(guestSearch.trim().toLocaleLowerCase('tr-TR')))
                        .slice(0, 15)
                        .map(g => (
                          <div
                            key={g.GuestID}
                            className="listbox-item"
                            onClick={() => {
                              setSelectedGuestId(String(g.GuestID));
                              setGuestSearch('');
                            }}
                          >
                            <span>{g.FullName}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* Note / Quote */}
          <div className="form-group">
            <label>Misafir Ne Dedi? / Hatırlatma Notu</label>
            <textarea
              rows="2"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Örn: 21 Ocak'ta sınavlar biter sonra geleceğim / Girne'de sahne alırsan seslen..."
              required
              autoFocus={Boolean(lockedGuest || editingPromise)}
              style={{ resize: 'vertical' }}
            />
          </div>

          {/* Date Shortcuts + Target Date */}
          <div className="form-group">
            <label>⏰ Hatırlatma Tarihi (İsteğe Bağlı)</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', marginBottom: '0.45rem' }}>
              {shortcuts.map(sc => {
                const isActive = targetDate === sc.date;
                return (
                  <button
                    key={sc.key}
                    type="button"
                    className={`btn btn-sm ${isActive ? 'btn-primary' : 'btn-outline'}`}
                    style={{ fontSize: '0.76rem', padding: '0.3rem 0.6rem' }}
                    onClick={() => {
                      setTargetDate(sc.date);
                      setTargetPeriodLabel(sc.label);
                    }}
                  >
                    {sc.label}
                  </button>
                );
              })}
              {targetDate && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline"
                  style={{ fontSize: '0.76rem', padding: '0.3rem 0.6rem', color: 'var(--danger)' }}
                  onClick={() => {
                    setTargetDate('');
                    setTargetPeriodLabel('');
                  }}
                >
                  Temizle
                </button>
              )}
            </div>
            <input
              type="date"
              value={targetDate}
              onChange={(e) => {
                setTargetDate(e.target.value);
                setTargetPeriodLabel('');
              }}
            />
          </div>

          {/* Region / City & Venue Trigger */}
          <div style={{ display: 'flex', gap: '0.75rem', flexWrap: 'wrap' }}>
            <div className="form-group" style={{ flex: '1 1 200px' }}>
              <label>📍 Bölge / Şehir (İsteğe Bağlı)</label>
              <select
                value={targetCityName}
                onChange={(e) => setTargetCityName(e.target.value)}
                style={{ cursor: 'pointer', backgroundColor: 'var(--surface)' }}
              >
                <option value="">Şehir Seçilmedi</option>
                {cyCities.length > 0 && (
                  <optgroup label="Kıbrıs (KKTC)">
                    {cyCities.map(c => (
                      <option key={`cy_${c.LocationCityID}`} value={c.CityName}>{c.CityName}</option>
                    ))}
                  </optgroup>
                )}
                {trCities.length > 0 && (
                  <optgroup label="Türkiye">
                    {trCities.map(c => (
                      <option key={`tr_${c.LocationCityID}`} value={c.CityName}>{c.CityName}</option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            <div className="form-group" style={{ flex: '1 1 200px' }}>
              <label>🎤 Mekân (İsteğe Bağlı)</label>
              <select
                value={targetVenueID}
                onChange={(e) => {
                  setTargetVenueID(e.target.value);
                  if (e.target.value && !targetCityName) {
                    const v = venues.find(item => Number(item.VenueID) === Number(e.target.value));
                    if (v && v.CityName && v.CityName !== '-') {
                      setTargetCityName(v.CityName);
                    }
                  }
                }}
                style={{ cursor: 'pointer', backgroundColor: 'var(--surface)' }}
              >
                <option value="">Mekân Seçilmedi</option>
                {venues.map(v => (
                  <option key={v.VenueID} value={v.VenueID}>
                    {v.VenueName}{v.CityName && v.CityName !== '-' ? ` (${v.CityName})` : ''}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Status selector */}
          <div className="form-group">
            <label>Durum</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
              {PROMISE_STATUSES.map(st => {
                const active = status === st.value;
                return (
                  <button
                    key={st.value}
                    type="button"
                    onClick={() => setStatus(st.value)}
                    style={{
                      padding: '0.38rem 0.7rem',
                      borderRadius: '999px',
                      fontSize: '0.82rem',
                      fontWeight: 700,
                      cursor: 'pointer',
                      border: `1.5px solid ${active ? st.color : 'var(--border-strong)'}`,
                      background: active ? st.bg : 'var(--surface)',
                      color: active ? st.color : 'var(--text-muted)',
                      transition: 'all 0.15s ease'
                    }}
                  >
                    {st.icon} {st.value}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="modal-actions" style={{ marginTop: '1.25rem' }}>
            <button type="button" className="btn btn-outline" onClick={onClose} disabled={isSaving}>İptal</button>
            <button type="submit" className="btn btn-primary" disabled={isSaving}>
              {isSaving ? 'Kaydediliyor...' : (editingPromise ? 'Güncelle' : 'Sözü Kaydet')}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body
  );
}
