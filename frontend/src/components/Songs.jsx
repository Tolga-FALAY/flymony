import React, { useState, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { api } from '../api';
import store from '../store';

import { hasLyricsContent, getUploadsUrl } from '../utils/chordUtils';

export default function Songs() {
  const [songs, setSongs] = useState([]);
  const [artists, setArtists] = useState([]);
  const [languages, setLanguages] = useState([]);
  const [songGenres, setSongGenres] = useState([]);
  const [songCategories, setSongCategories] = useState([]);
  const [songEmotions, setSongEmotions] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingSong, setEditingSong] = useState(null);
  const [noteModalSong, setNoteModalSong] = useState(null);

  // Sorting configuration
  const [sortConfig, setSortConfig] = useState({ key: 'CreatedAt', direction: 'desc' });

  // Filter States
  const [filterSong, setFilterSong] = useState('');
  const [filterArtist, setFilterArtist] = useState('');
  const [filterLyricsSearch, setFilterLyricsSearch] = useState('');
  const [filterMinYear, setFilterMinYear] = useState('');
  const [filterMaxYear, setFilterMaxYear] = useState('');
  const [filterLanguage, setFilterLanguage] = useState('');
  const [filterChordStatus, setFilterChordStatus] = useState(''); // '' (Tümü), 'has_chord', 'no_chord'
  const [filterGenreIDs, setFilterGenreIDs] = useState([]);     // multi-select
  const [filterCategoryIDs, setFilterCategoryIDs] = useState([]); // multi-select
  const [filterEmotionIDs, setFilterEmotionIDs] = useState([]);  // multi-select

  // Audio Preview & Live Recording States
  const [audioPreviewUrl, setAudioPreviewUrl] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [mediaRecorderInstance, setMediaRecorderInstance] = useState(null);

  // Floating Global Player States
  const [currentPlaying, setCurrentPlaying] = useState(null); // { path, title }
  const [isPlaying, setIsPlaying] = useState(false);
  const [playProgress, setPlayProgress] = useState(0);
  const [playTimeStr, setPlayTimeStr] = useState('0:00 / 0:00');

  const globalAudioRef = useRef(null);
  const editorRef = useRef(null);
  const initialFormSnapshotRef = useRef('');
  // Chord Images List State (For Editing/Adding Multiple Chord Pages)
  const [chordImagesList, setChordImagesList] = useState([]); // [{ id, path?, data?, url }]

  const serializeSongFormData = (data, chords) => JSON.stringify({
    SongTitle: String(data?.SongTitle ?? ''),
    SongYear: String(data?.SongYear ?? ''),
    Lyrics: String(data?.Lyrics ?? ''),
    AudioPath: String(data?.AudioPath ?? ''),
    AudioData: String(data?.AudioData ?? ''),
    OriginalKey: String(data?.OriginalKey ?? ''),
    ArtistIDs: (data?.ArtistIDs || []).map(String),
    LanguageID: String(data?.LanguageID ?? ''),
    Notes: String(data?.Notes ?? ''),
    GenreIDs: (data?.GenreIDs || []).map(Number),
    CategoryIDs: (data?.CategoryIDs || []).map(Number),
    EmotionIDs: (data?.EmotionIDs || []).map(Number),
    FavLike: Boolean(data?.FavLike),
    FavAcclaim: Boolean(data?.FavAcclaim),
    FavRequest: Boolean(data?.FavRequest),
    ChordImages: (chords || []).map(item => String(item.data || item.path || ''))
  });

  const clearAllFilters = () => {
    setFilterSong('');
    setFilterArtist('');
    setFilterLyricsSearch('');
    setFilterMinYear('');
    setFilterMaxYear('');
    setFilterLanguage('');
    setFilterChordStatus('');
    setFilterGenreIDs([]);
    setFilterCategoryIDs([]);
    setFilterEmotionIDs([]);
  };

  const [formData, setFormData] = useState({
    SongTitle: '',
    Duration: '',
    SongYear: '',
    Lyrics: '',
    AudioPath: '',
    AudioData: '',
    OriginalKey: '',
    ChordImagePath: '',
    ChordImageData: '',
    ArtistIDs: [],
    LanguageID: '',
    Notes: '',
    GenreIDs: [],
    CategoryIDs: [],
    EmotionIDs: [],
    FavLike: false,
    FavAcclaim: false,
    FavRequest: false
  });

  const [artistSearch, setArtistSearch] = useState('');
  const [selectedArtistId, setSelectedArtistId] = useState('');
  const [isArtistModalOpen, setIsArtistModalOpen] = useState(false);
  const [newArtistName, setNewArtistName] = useState('');

  useEffect(() => {
    const syncFromStore = () => {
      setSongs([...store.songs]);
      setArtists([...store.artists]);
      setLanguages([...store.languages]);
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

  useEffect(() => {
    const handleOpenExternal = (e) => {
      const song = e.detail && e.detail.song;
      openModal(song || null);
    };
    window.addEventListener('open-song-modal-from-external', handleOpenExternal);
    return () => window.removeEventListener('open-song-modal-from-external', handleOpenExternal);
  }, [songs]);

  const handleExecCommand = (command, value = null) => {
    document.execCommand(command, false, value);
    if (editorRef.current) {
      setFormData(prev => ({
        ...prev,
        Lyrics: editorRef.current.innerHTML
      }));
    }
  };

  const handleEditorInput = (e) => {
    setFormData(prev => ({
      ...prev,
      Lyrics: e.target.innerHTML
    }));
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

  // Paste handler for chord images in React Song Modal
  useEffect(() => {
    const handleGlobalPaste = async (e) => {
      if (!isModalOpen) return;
      
      // Don't hijack if user is typing text in normal inputs, unless it contains an image file
      const items = (e.clipboardData || e.originalEvent?.clipboardData)?.items;
      if (!items) return;

      let imageFile = null;
      for (const item of items) {
        if (item.type.indexOf('image') !== -1) {
          imageFile = item.getAsFile();
          break;
        }
      }

      if (imageFile) {
        e.preventDefault();
        try {
          const compressedBase64 = await compressImage(imageFile, 1600, 1600, 0.85);
          const newItem = {
            id: `paste_${Date.now()}_${Math.random()}`,
            data: compressedBase64,
            url: compressedBase64
          };
          setChordImagesList(prev => [...prev, newItem]);
        } catch (err) {
          console.error("Paste error:", err);
        }
      }
    };

    window.addEventListener('paste', handleGlobalPaste);
    return () => window.removeEventListener('paste', handleGlobalPaste);
  }, [isModalOpen]);

  const openModal = (song = null) => {
    let initialData;
    let initialChords = [];
    if (song) {
      setEditingSong(song);
      initialData = {
        SongTitle: song.SongTitle,
        Duration: '',
        SongYear: song.SongYear || '',
        Lyrics: song.Lyrics || '',
        AudioPath: song.AudioPath || '',
        AudioData: '',
        OriginalKey: song.OriginalKey || '',
        ChordImagePath: song.ChordImagePath || '',
        ChordImageData: '',
        ArtistIDs: (song.ArtistIDs || []).map(String),
        LanguageID: song.LanguageID ? String(song.LanguageID) : '',
        Notes: song.Notes || '',
        GenreIDs: (song.GenreIDs || []).map(Number),
        CategoryIDs: (song.CategoryIDs || []).map(Number),
        EmotionIDs: (song.EmotionIDs || []).map(Number),
        FavLike: Boolean(song.FavLike),
        FavAcclaim: Boolean(song.FavAcclaim),
        FavRequest: Boolean(song.FavRequest)
      };
      if (song.AudioPath) {
        setAudioPreviewUrl(getUploadsUrl(song.AudioPath));
      } else {
        setAudioPreviewUrl('');
      }
      const existingImages = Array.isArray(song.ChordImages) && song.ChordImages.length > 0
        ? song.ChordImages
        : (song.ChordImagePath ? [song.ChordImagePath] : []);
      initialChords = existingImages.map((path, idx) => ({
        id: `existing_${idx}_${Date.now()}`,
        path: path,
        url: getUploadsUrl(path)
      }));
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = song.Lyrics || '';
        }
      }, 50);
    } else {
      setEditingSong(null);
      const turkishLang = store.languages.find(l => l.LanguageName === 'Türkçe');
      const defaultLangId = turkishLang ? String(turkishLang.LanguageID) : '';
      initialData = { SongTitle: '', Duration: '', SongYear: '', Lyrics: '', AudioPath: '', AudioData: '', OriginalKey: '', ChordImagePath: '', ChordImageData: '', ArtistIDs: [], LanguageID: defaultLangId, Notes: '', GenreIDs: [], CategoryIDs: [], EmotionIDs: [], FavLike: false, FavAcclaim: false, FavRequest: false };
      setAudioPreviewUrl('');
      initialChords = [];
      setTimeout(() => {
        if (editorRef.current) {
          editorRef.current.innerHTML = '';
        }
      }, 50);
    }
    setFormData(initialData);
    setChordImagesList(initialChords);
    initialFormSnapshotRef.current = serializeSongFormData(initialData, initialChords);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingSong(null);
    setArtistSearch('');
    setSelectedArtistId('');
    if (editorRef.current) {
      editorRef.current.innerHTML = '';
    }
    setAudioPreviewUrl('');
    setChordImagesList([]);
    if (mediaRecorderInstance && mediaRecorderInstance.state !== 'inactive') {
      mediaRecorderInstance.stop();
    }
    setIsRecording(false);
    if (typeof window.onSongCreated === 'function') {
      window.onSongCreated = null;
    }
  };

  const handleRequestCloseModal = () => {
    if (serializeSongFormData(formData, chordImagesList) !== initialFormSnapshotRef.current) {
      if (!window.confirm('Kaydetmeden çıkmak ister misiniz?')) {
        return;
      }
    }
    closeModal();
  };

  const handleChordImageUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;

    try {
      const promises = files.map(file => compressImage(file, 1600, 1600, 0.85));
      const compressedList = await Promise.all(promises);
      const newItems = compressedList.map((base64, idx) => ({
        id: `new_${Date.now()}_${idx}_${Math.random()}`,
        data: base64,
        url: base64
      }));
      setChordImagesList(prev => [...prev, ...newItems]);
    } catch (err) {
      alert("Görsel yükleme hatası: " + err.message);
    }
    e.target.value = '';
  };

  const pasteChordImage = async () => {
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
            const compressedBase64 = await compressImage(blob, 1600, 1600, 0.85);
            const newItem = {
              id: `paste_${Date.now()}_${Math.random()}`,
              data: compressedBase64,
              url: compressedBase64
            };
            setChordImagesList(prev => [...prev, newItem]);
            found = true;
            break;
          }
        }
        if (found) break;
      }
      if (!found) {
        alert("Panoda doğrudan okunabilir bir görsel bulunamadı.\n\nEğer bir dosya kopyaladıysanız, lütfen modal açıkken klavyenizden CTRL+V tuşlarına basarak yapıştırın!");
      }
    } catch (err) {
      alert("Doğrudan pano okuma engellendi (Güvenlik Kısıtlaması).\n\nLütfen görselinizi yapıştırmak için klavyenizden CTRL+V kısayolunu kullanın!");
    }
  };

  const moveChordImageUp = (index) => {
    if (index <= 0) return;
    setChordImagesList(prev => {
      const updated = [...prev];
      const temp = updated[index - 1];
      updated[index - 1] = updated[index];
      updated[index] = temp;
      return updated;
    });
  };

  const moveChordImageDown = (index) => {
    setChordImagesList(prev => {
      if (index >= prev.length - 1) return prev;
      const updated = [...prev];
      const temp = updated[index + 1];
      updated[index + 1] = updated[index];
      updated[index] = temp;
      return updated;
    });
  };

  const removeChordImage = (index) => {
    setChordImagesList(prev => prev.filter((_, idx) => idx !== index));
  };

  const openChordImageViewer = (song) => {
    window.dispatchEvent(new CustomEvent('open-global-chord-viewer', {
      detail: { song, mode: 'chord' }
    }));
  };

  const openChordViewer = (song) => {
    window.dispatchEvent(new CustomEvent('open-global-chord-viewer', {
      detail: { song, mode: 'transpose' }
    }));
  };

  // Recording timer effect
  useEffect(() => {
    let interval = null;
    if (isRecording) {
      interval = setInterval(() => {
        setRecordingSeconds(prev => prev + 1);
      }, 1000);
    } else {
      clearInterval(interval);
    }
    return () => clearInterval(interval);
  }, [isRecording]);

  const startRecording = async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert("Tarayıcınız ses kaydını desteklemiyor!");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks = [];

      let options = { mimeType: 'audio/webm' };
      if (!MediaRecorder.isTypeSupported(options.mimeType)) {
        options = { mimeType: 'audio/ogg' };
      }
      if (!MediaRecorder.isTypeSupported(options.mimeType)) {
        options = { mimeType: 'audio/mp4' };
      }
      if (!MediaRecorder.isTypeSupported(options.mimeType)) {
        options = { mimeType: '' };
      }

      const recorder = new MediaRecorder(stream, options);
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          chunks.push(e.data);
        }
      };

      recorder.onstop = () => {
        const mime = recorder.mimeType || 'audio/webm';
        const audioBlob = new Blob(chunks, { type: mime });
        const reader = new FileReader();
        reader.readAsDataURL(audioBlob);
        reader.onloadend = () => {
          setFormData(prev => ({
            ...prev,
            AudioData: reader.result,
            AudioPath: '' // new recording, clear path
          }));
          setAudioPreviewUrl(URL.createObjectURL(audioBlob));
        };

        stream.getTracks().forEach(track => track.stop());
      };

      setMediaRecorderInstance(recorder);
      recorder.start();
      setIsRecording(true);
      setRecordingSeconds(0);
    } catch (err) {
      alert("Mikrofon erişimi alınamadı veya kayıt başlatılamadı: " + err.message);
    }
  };

  const stopRecording = () => {
    if (mediaRecorderInstance && mediaRecorderInstance.state !== 'inactive') {
      mediaRecorderInstance.stop();
    }
    setIsRecording(false);
  };

  const handleAudioFileUpload = (e) => {
    const file = e.target.files[0];
    if (!file) return;

    if (file.size > 15 * 1024 * 1024) {
      alert("Ses dosyası 15MB'tan büyük olamaz!");
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.readAsDataURL(file);
    reader.onload = () => {
      setFormData(prev => ({
        ...prev,
        AudioData: reader.result,
        AudioPath: '' // clear existing path
      }));
      setAudioPreviewUrl(URL.createObjectURL(file));
    };
  };

  const clearAudio = () => {
    setFormData(prev => ({
      ...prev,
      AudioData: '',
      AudioPath: ''
    }));
    setAudioPreviewUrl('');
  };

  // Player controls
  const playSongAudio = (song) => {
    if (!song.AudioPath) return;
    const uploadsUrl = getUploadsUrl(song.AudioPath);
    setCurrentPlaying({
      path: uploadsUrl,
      title: song.SongTitle
    });
    setIsPlaying(true);
  };

  const togglePlayGlobal = () => {
    if (!globalAudioRef.current) return;
    if (isPlaying) {
      globalAudioRef.current.pause();
      setIsPlaying(false);
    } else {
      globalAudioRef.current.play();
      setIsPlaying(true);
    }
  };

  const handleAudioTimeUpdate = () => {
    const audio = globalAudioRef.current;
    if (!audio || isNaN(audio.duration)) return;

    const current = audio.currentTime;
    const total = audio.duration;

    const currentMins = Math.floor(current / 60);
    const currentSecs = String(Math.floor(current % 60)).padStart(2, '0');
    const totalMins = Math.floor(total / 60);
    const totalSecs = String(Math.floor(total % 60)).padStart(2, '0');

    setPlayTimeStr(`${currentMins}:${currentSecs} / ${totalMins}:${totalSecs}`);
    setPlayProgress((current / total) * 100);
  };

  const handleAudioEnded = () => {
    setIsPlaying(false);
    setPlayProgress(0);
  };

  const seekGlobalAudioReact = (e) => {
    const audio = globalAudioRef.current;
    if (audio && audio.duration) {
      const percent = e.target.value;
      audio.currentTime = (percent / 100) * audio.duration;
      setPlayProgress(percent);
    }
  };

  const closeGlobalAudioReact = () => {
    const audio = globalAudioRef.current;
    if (audio) {
      audio.pause();
    }
    setCurrentPlaying(null);
    setIsPlaying(false);
  };

  useEffect(() => {
    const audio = globalAudioRef.current;
    if (audio && currentPlaying) {
      audio.src = currentPlaying.path;
      audio.play().then(() => {
        setIsPlaying(true);
      }).catch(err => {
        console.error("Playback error:", err);
      });
    }
  }, [currentPlaying]);

  const handleCreateArtistInline = async (e) => {
    e.preventDefault();
    const trimmed = newArtistName.trim();
    if (!trimmed) {
      alert("Sanatçı adı boş olamaz!");
      return;
    }

    const isDuplicate = artists.some(a => a.ArtistName.trim().toLowerCase() === trimmed.toLowerCase());
    if (isDuplicate) {
      alert("Bu isimde bir sanatçı zaten var!");
      return;
    }

    try {
      const newArtist = await api.createArtist({ ArtistName: trimmed });
      store.addArtist({ ArtistID: newArtist.ArtistID, ArtistName: trimmed });

      setFormData(prev => ({
        ...prev,
        ArtistIDs: [...prev.ArtistIDs, String(newArtist.ArtistID)]
      }));

      setArtistSearch('');
      setNewArtistName('');
      setIsArtistModalOpen(false);
    } catch (err) {
      alert("Sanatçı ekleme hatası: " + err.message);
    }
  };

  const handleChange = (e) => {
    setFormData({ ...formData, [e.target.name]: e.target.value });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const isDuplicate = songs.some(s => {
      if (editingSong && s.SongID === editingSong.SongID) return false;
      const titleMatch = s.SongTitle && s.SongTitle.trim().toLowerCase() === formData.SongTitle.trim().toLowerCase();
      if (!titleMatch) return false;

      const existingArtistIDs = s.ArtistIDs || [];
      const newArtistIDs = formData.ArtistIDs.map(Number);

      if (existingArtistIDs.length === 0 && newArtistIDs.length === 0) return true;
      return newArtistIDs.some(id => existingArtistIDs.includes(id));
    });

    if (isDuplicate) {
      alert("Bu şarkı zaten kayıtlı!");
      return;
    }

    const chordImagesToSend = chordImagesList.map(item => item.data || item.path).filter(Boolean);
    const dataToSend = {
      ...formData,
      SongYear: formData.SongYear ? Number(formData.SongYear) : null,
      Lyrics: formData.Lyrics || '',
      AudioPath: formData.AudioPath || '',
      AudioData: formData.AudioData || '',
      OriginalKey: formData.OriginalKey || '',
      ChordImages: chordImagesToSend,
      ChordImagePath: chordImagesToSend[0] || '',
      ChordImageData: '',
      ArtistIDs: formData.ArtistIDs.map(Number),
      LanguageID: formData.LanguageID ? Number(formData.LanguageID) : null,
      Notes: formData.Notes || '',
      GenreIDs: (formData.GenreIDs || []).map(Number),
      CategoryIDs: (formData.CategoryIDs || []).map(Number),
      EmotionIDs: (formData.EmotionIDs || []).map(Number),
      FavLike: Boolean(formData.FavLike),
      FavAcclaim: Boolean(formData.FavAcclaim),
      FavRequest: Boolean(formData.FavRequest)
    };

    try {
      let savedSongId;
      if (editingSong) {
        await api.updateSong(editingSong.SongID, dataToSend);
        savedSongId = editingSong.SongID;
      } else {
        const res = await api.createSong(dataToSend);
        savedSongId = res.SongID;
      }
      await store.load(true); // reload to get dynamic uploads path from backend
      if (typeof window.onSongCreated === 'function') {
        window.onSongCreated(savedSongId);
        window.onSongCreated = null;
      }
      closeModal();
    } catch (err) {
      alert(err.message);
    }
  };

  const handleDelete = async (id) => {
    try {
      const isLinked = store.requests.some(r => r.SongID === Number(id));
      if (isLinked) {
        alert("Bu şarkıyı veya misafiri silmek için önce bu şarkının ve misafirin kayıtlı olduğu tüm istek kayıtlarını silmelisiniz");
        return;
      }
      if (window.confirm('Bu şarkıyı silmek istediğinize emin misiniz?')) {
        await api.deleteSong(id);
        store.removeSong(Number(id));
      }
    } catch (err) {
      alert("Silme hatası: " + err.message);
    }
  };

  const handleSort = (key) => {
    let direction = 'asc';
    if (sortConfig.key === key && sortConfig.direction === 'asc') {
      direction = 'desc';
    } else if (sortConfig.key !== key && key === 'CreatedAt') {
      direction = 'desc';
    }
    setSortConfig({ key, direction });
  };

  const sortedSongs = [...songs].sort((a, b) => {
    let res = 0;
    if (sortConfig.key === 'SongTitle') {
      const aVal = (a.SongTitle || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.SongTitle || '').toLocaleLowerCase('tr-TR');
      res = aVal.localeCompare(bVal, 'tr');
    } else if (sortConfig.key === 'ArtistNames') {
      const aVal = (a.ArtistNames || '').toLocaleLowerCase('tr-TR');
      const bVal = (b.ArtistNames || '').toLocaleLowerCase('tr-TR');
      res = aVal.localeCompare(bVal, 'tr');
    } else if (sortConfig.key === 'SongYear') {
      const aVal = Number(a.SongYear) || 0;
      const bVal = Number(b.SongYear) || 0;
      res = aVal - bVal;
    } else if (sortConfig.key === 'CreatedAt') {
      // CreatedAt değerleri aynı olabileceği için SongID ile sırala
      // Yeni eklenen şarkılar her zaman daha büyük SongID alır
      const timeA = a.CreatedAt ? new Date(a.CreatedAt).getTime() : 0;
      const timeB = b.CreatedAt ? new Date(b.CreatedAt).getTime() : 0;
      if (timeA !== timeB && !isNaN(timeA) && !isNaN(timeB) && timeA !== 0 && timeB !== 0) {
        res = timeA - timeB;
      } else {
        // Tarihler aynıysa SongID ile sırala (büyük ID = daha yeni kayıt)
        res = (Number(a.SongID) || 0) - (Number(b.SongID) || 0);
      }
    }
    return sortConfig.direction === 'asc' ? res : -res;
  });

  const filteredSongs = sortedSongs.filter(song => {
    if (filterLyricsSearch) {
      const searchLyrics = filterLyricsSearch.toLocaleLowerCase('tr-TR');
      const lyricsVal = (song.Lyrics || '').toLocaleLowerCase('tr-TR');
      if (!lyricsVal.includes(searchLyrics)) return false;
    }
    if (filterSong) {
      const searchSong = filterSong.toLocaleLowerCase('tr-TR');
      const title = (song.SongTitle || '').toLocaleLowerCase('tr-TR');
      if (!title.includes(searchSong)) return false;
    }
    if (filterArtist) {
      const searchArtist = filterArtist.toLocaleLowerCase('tr-TR');
      const artistsVal = (song.ArtistNames || '').toLocaleLowerCase('tr-TR');
      if (!artistsVal.includes(searchArtist)) return false;
    }
    if (filterLanguage) {
      if (String(song.LanguageID) !== filterLanguage) return false;
    }
    if (filterChordStatus) {
      const hasChord = Boolean((song.ChordImagePath && song.ChordImagePath.trim()) || (Array.isArray(song.ChordImages) && song.ChordImages.length > 0) || hasLyricsContent(song.Lyrics));
      if (filterChordStatus === 'has_chord' && !hasChord) return false;
      if (filterChordStatus === 'no_chord' && hasChord) return false;
    }
    if (filterGenreIDs.length > 0) {
      const songGIDs = song.GenreIDs || [];
      if (!filterGenreIDs.some(gid => songGIDs.includes(gid))) return false;
    }
    if (filterCategoryIDs.length > 0) {
      const songCIDs = song.CategoryIDs || [];
      if (!filterCategoryIDs.some(cid => songCIDs.includes(cid))) return false;
    }
    if (filterEmotionIDs.length > 0) {
      const songEIDs = song.EmotionIDs || [];
      if (!filterEmotionIDs.some(eid => songEIDs.includes(eid))) return false;
    }
    const songYearNum = song.SongYear ? parseInt(song.SongYear) : null;
    if (filterMinYear || filterMaxYear) {
      if (songYearNum === null || isNaN(songYearNum)) return false;
      if (filterMinYear) {
        const minVal = parseInt(filterMinYear);
        if (!isNaN(minVal) && songYearNum <= minVal) return false;
      }
      if (filterMaxYear) {
        const maxVal = parseInt(filterMaxYear);
        if (!isNaN(maxVal) && songYearNum >= maxVal) return false;
      }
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
        <h2>
          {(() => {
            const totalCount = filteredSongs.length;
            const chordCount = filteredSongs.filter(song => Boolean((song.ChordImagePath && song.ChordImagePath.trim()) || (Array.isArray(song.ChordImages) && song.ChordImages.length > 0) || hasLyricsContent(song.Lyrics))).length;
            const noChordCount = totalCount - chordCount;
            return `Şarkılar (${totalCount}) - (${chordCount}/${noChordCount})`;
          })()}
        </h2>
        <button className="btn btn-primary" onClick={() => openModal()}>
          + Yeni Şarkı
        </button>
      </div>

      <div className="filters-panel" style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
        {/* Row 1: Şarkı Adı, Sanatçı, Serbest Arama (Şarkı Sözü) */}
        <div className="filter-group-row" style={{ display: 'flex', gap: '0.75rem', width: '100%', flexWrap: 'wrap' }}>
          <div className="filter-item" style={{ flex: '1 1 200px', minWidth: '160px' }}>
            <label htmlFor="filterSongTitleReact">Şarkı Adı</label>
            <input 
              type="text" 
              id="filterSongTitleReact" 
              placeholder="Şarkı adı ara..." 
              value={filterSong}
              onChange={(e) => setFilterSong(e.target.value)}
              style={{ width: '100%' }}
            />
          </div>
          <div className="filter-item" style={{ flex: '1 1 200px', minWidth: '160px' }}>
            <label htmlFor="filterSongArtistReact">Sanatçı</label>
            <input 
              type="text" 
              id="filterSongArtistReact" 
              placeholder="Sanatçı adı ara..." 
              value={filterArtist}
              onChange={(e) => setFilterArtist(e.target.value)}
              style={{ width: '100%' }}
            />
          </div>
          <div className="filter-item" style={{ flex: '1 1 200px', minWidth: '160px' }}>
            <label htmlFor="filterSongLyricsReact">Serbest Arama (Şarkı Sözü)</label>
            <input 
              type="text" 
              id="filterSongLyricsReact" 
              placeholder="Şarkı sözlerinde ara..." 
              value={filterLyricsSearch}
              onChange={(e) => setFilterLyricsSearch(e.target.value)}
              style={{ width: '100%' }}
            />
          </div>
        </div>

        {/* Row 2: Dil, Min Yıl, Max Yıl, Akor Durumu, Temizle */}
        <div className="filter-group-row" style={{ display: 'flex', gap: '0.75rem', width: '100%', alignItems: 'flex-end', flexWrap: 'wrap' }}>
          <div className="filter-item" style={{ flex: '0 1 110px', minWidth: '90px' }}>
            <label htmlFor="filterSongLanguageReact">Dil</label>
            <select
              id="filterSongLanguageReact"
              value={filterLanguage}
              onChange={(e) => setFilterLanguage(e.target.value)}
              style={{
                width: '100%',
                padding: '0.65rem 0.4rem',
                border: '1px solid var(--border-strong)',
                borderRadius: '8px',
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                height: '42px'
              }}
            >
              <option value="">Tüm Diller</option>
              {languages.map(l => (
                <option key={l.LanguageID} value={String(l.LanguageID)}>{l.LanguageName}</option>
              ))}
            </select>
          </div>
          <div className="filter-item" style={{ flex: '0 1 90px', minWidth: '75px' }}>
            <label htmlFor="filterSongMinYearReact">Min Yıl</label>
            <input 
              type="number" 
              id="filterSongMinYearReact" 
              placeholder="Min" 
              value={filterMinYear}
              onChange={(e) => setFilterMinYear(e.target.value)}
              style={{ padding: '0.6rem 0.4rem', width: '100%', height: '42px' }}
            />
          </div>
          <div className="filter-item" style={{ flex: '0 1 90px', minWidth: '75px' }}>
            <label htmlFor="filterSongMaxYearReact">Max Yıl</label>
            <input 
              type="number" 
              id="filterSongMaxYearReact" 
              placeholder="Max" 
              value={filterMaxYear}
              onChange={(e) => setFilterMaxYear(e.target.value)}
              style={{ padding: '0.6rem 0.4rem', width: '100%', height: '42px' }}
            />
          </div>
          <div className="filter-item" style={{ flex: '0 1 160px', minWidth: '135px' }}>
            <label htmlFor="filterSongChordStatusReact">Akor Durumu</label>
            <select
              id="filterSongChordStatusReact"
              value={filterChordStatus}
              onChange={(e) => setFilterChordStatus(e.target.value)}
              style={{
                width: '100%',
                padding: '0.65rem 0.5rem',
                border: '1px solid var(--border-strong)',
                borderRadius: '8px',
                backgroundColor: 'var(--surface)',
                color: 'var(--text)',
                height: '42px'
              }}
            >
              <option value="">Tümü</option>
              <option value="has_chord">Akoru Olanlar</option>
              <option value="no_chord">Akoru Olmayanlar</option>
            </select>
          </div>
          <div className="filter-item filter-actions" style={{ flex: '0 0 auto', marginLeft: 'auto' }}>
            <button 
              type="button" 
              className="btn btn-outline" 
              onClick={clearAllFilters}
              style={{ height: '42px', padding: '0 1.25rem', display: 'inline-flex', alignItems: 'center' }}
            >
              Temizle
            </button>
          </div>
        </div>

        {/* Row 3: Tür, Kategori, Duygu multi-select filters */}
        <div className="filter-group-row" style={{ display: 'flex', gap: '0.75rem', width: '100%', flexWrap: 'wrap' }}>
          {/* Tür filter */}
          <div className="filter-item" style={{ flex: '1 1 200px' }}>
            <label>Şarkı Türü</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', padding: '0.4rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', minHeight: '42px' }}>
              {songGenres.map(g => (
                <span
                  key={g.GenreID}
                  onClick={() => setFilterGenreIDs(prev =>
                    prev.includes(g.GenreID) ? prev.filter(x => x !== g.GenreID) : [...prev, g.GenreID]
                  )}
                  style={{
                    cursor: 'pointer', padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 600,
                    background: filterGenreIDs.includes(g.GenreID) ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                    color: filterGenreIDs.includes(g.GenreID) ? '#fff' : 'var(--text-muted)',
                    border: filterGenreIDs.includes(g.GenreID) ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                    transition: 'all 0.15s ease',
                    userSelect: 'none'
                  }}
                >{g.GenreName}</span>
              ))}
              {songGenres.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>Henüz tür tanımlanmamış</span>}
            </div>
          </div>
          {/* Kategori filter */}
          <div className="filter-item" style={{ flex: '1 1 200px' }}>
            <label>Kategori</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', padding: '0.4rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', minHeight: '42px' }}>
              {songCategories.map(c => (
                <span
                  key={c.CategoryID}
                  onClick={() => setFilterCategoryIDs(prev =>
                    prev.includes(c.CategoryID) ? prev.filter(x => x !== c.CategoryID) : [...prev, c.CategoryID]
                  )}
                  style={{
                    cursor: 'pointer', padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 600,
                    background: filterCategoryIDs.includes(c.CategoryID) ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                    color: filterCategoryIDs.includes(c.CategoryID) ? '#fff' : 'var(--text-muted)',
                    border: filterCategoryIDs.includes(c.CategoryID) ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                    transition: 'all 0.15s ease',
                    userSelect: 'none'
                  }}
                >{c.CategoryName}</span>
              ))}
              {songCategories.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>Henüz kategori tanımlanmamış</span>}
            </div>
          </div>
          {/* Duygu filter */}
          <div className="filter-item" style={{ flex: '1 1 200px' }}>
            <label>Duygu</label>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', padding: '0.4rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', minHeight: '42px' }}>
              {songEmotions.map(e => (
                <span
                  key={e.EmotionID}
                  onClick={() => setFilterEmotionIDs(prev =>
                    prev.includes(e.EmotionID) ? prev.filter(x => x !== e.EmotionID) : [...prev, e.EmotionID]
                  )}
                  style={{
                    cursor: 'pointer', padding: '0.2rem 0.6rem', borderRadius: '999px', fontSize: '0.82rem', fontWeight: 600,
                    background: filterEmotionIDs.includes(e.EmotionID) ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                    color: filterEmotionIDs.includes(e.EmotionID) ? '#fff' : 'var(--text-muted)',
                    border: filterEmotionIDs.includes(e.EmotionID) ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                    transition: 'all 0.15s ease',
                    userSelect: 'none'
                  }}
                >{e.EmotionName}</span>
              ))}
              {songEmotions.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.82rem' }}>Henüz duygu tanımlanmamış</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="table-wrapper">
        <table style={{ tableLayout: 'fixed', width: '100%' }}>
          <thead>
            <tr>
              <th onClick={() => handleSort('SongTitle')} style={{ cursor: 'pointer', userSelect: 'none', width: '26%' }}>
                Şarkı Adı
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'SongTitle' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('SongTitle')}
                </span>
              </th>
              <th onClick={() => handleSort('ArtistNames')} style={{ cursor: 'pointer', userSelect: 'none', width: '38%' }}>
                Sanatçılar
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'ArtistNames' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('ArtistNames')}
                </span>
              </th>
              <th onClick={() => handleSort('SongYear')} style={{ cursor: 'pointer', userSelect: 'none', width: '8%', textAlign: 'left', paddingLeft: '0.5rem' }}>
                Yıl
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'SongYear' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('SongYear')}
                </span>
              </th>
              <th 
                onClick={() => handleSort('CreatedAt')} 
                style={{ cursor: 'pointer', userSelect: 'none', width: '28%', textAlign: 'right', paddingRight: '0.75rem' }}
                title="Kayıt Tarihine Göre Sırala"
              >
                KAYIT TARİHİ
                <span style={{ fontSize: '0.8rem', color: sortConfig.key === 'CreatedAt' ? 'inherit' : 'var(--text-muted)' }}>
                  {renderSortArrow('CreatedAt')}
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredSongs.map(song => (
              <tr key={song.SongID}>
                <td data-label="Şarkı Adı" style={{ width: '26%', overflow: 'hidden' }}>
                  <div className="song-title-wrapper" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', overflow: 'hidden' }}>
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={song.SongTitle}>{song.SongTitle}</span>
                    {song.AudioPath && (
                      <button 
                         type="button" 
                         className="audio-play-btn" 
                         onClick={() => playSongAudio(song)} 
                         title="Ses Kaydını Oynat" 
                         style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, marginLeft: '0.3rem', fontSize: '1.1rem', lineHeight: 1, flexShrink: 0 }}
                      >
                        ▶️
                      </button>
                    )}
                  </div>
                </td>
                <td data-label="Sanatçılar" style={{ width: '38%', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={song.ArtistNames}>
                  {song.ArtistNames || '-'}
                </td>
                <td data-label="Yıl" style={{ width: '8%', textAlign: 'left', paddingLeft: '0.5rem', whiteSpace: 'nowrap' }}>{song.SongYear || '-'}</td>
                <td data-label="KAYIT TARİHİ" style={{ width: '28%', textAlign: 'right', paddingRight: '0.75rem' }}>
                  <div className="action-btns" style={{ display: 'flex', justifyContent: 'flex-end', gap: '0.35rem', alignItems: 'center', flexWrap: 'nowrap' }}>
                    {String(song.Notes || '').trim().length > 0 && (
                      <button 
                        type="button" 
                        className="btn btn-sm" 
                        style={{ background: 'rgba(245, 158, 11, 0.15)', color: '#d97706', border: '1px solid rgba(245, 158, 11, 0.35)', padding: '0.32rem 0.5rem', borderRadius: '6px', cursor: 'pointer', flexShrink: 0 }}
                        onClick={() => setNoteModalSong(song)}
                        title={song.Notes}
                      >
                        📝
                      </button>
                    )}
                    {(() => {
                      const hasChord = !!(song.ChordImagePath && song.ChordImagePath.trim()) || (Array.isArray(song.ChordImages) && song.ChordImages.length > 0);
                      const hasTranspose = hasLyricsContent(song.Lyrics);
                      if (hasChord && hasTranspose) {
                        return (
                          <button className="btn btn-sm btn-outline btn-added-style" style={{ flexShrink: 0 }} onClick={() => openChordImageViewer(song)}>A/T</button>
                        );
                      } else if (hasChord) {
                        return (
                          <button className="btn btn-sm btn-outline btn-added-style" style={{ flexShrink: 0 }} onClick={() => openChordImageViewer(song)}>Akor</button>
                        );
                      } else if (hasTranspose) {
                        return (
                          <button className="btn btn-sm btn-outline" style={{ flexShrink: 0 }} onClick={() => openChordViewer(song)}>Trans.</button>
                        );
                      } else {
                        return (
                          <span style={{ color: '#991b1b', fontWeight: '600', fontSize: '0.82rem', padding: '3px 6px', background: 'rgba(153, 27, 27, 0.1)', borderRadius: '4px', border: '1px solid rgba(153, 27, 27, 0.2)', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', height: '28px', boxSizing: 'border-box', whiteSpace: 'nowrap', flexShrink: 0 }}>
                            Akor Yok
                          </span>
                        );
                      }
                    })()}
                    <button className="btn btn-sm btn-outline" style={{ flexShrink: 0 }} onClick={() => openModal(song)}>Düzenle</button>
                    <button className="btn btn-sm btn-danger" style={{ flexShrink: 0 }} onClick={() => handleDelete(song.SongID)}>Sil</button>
                  </div>
                </td>
              </tr>
            ))}
            {filteredSongs.length === 0 && (
              <tr><td colSpan="4" style={{ textAlign: 'center' }}>Kayıt bulunamadı.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      {isModalOpen && createPortal(
        <div className="modal-overlay">
          <div className="modal-content">
            <div className="modal-header">
              <h2>{editingSong ? 'Şarkı Düzenle' : 'Yeni Şarkı Ekle'}</h2>
              <button type="button" className="close-btn" onClick={handleRequestCloseModal}>&times;</button>
            </div>
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label>Şarkı Adı</label>
                <input type="text" name="SongTitle" value={formData.SongTitle} onChange={handleChange} required />
              </div>
              <div className="form-group">
                <label>Sanatçılar</label>
                <div className="listbox-container" style={{ minHeight: '60px', maxHeight: '120px', overflowY: 'auto', marginBottom: '0.5rem' }}>
                  {formData.ArtistIDs && formData.ArtistIDs.length > 0 ? (
                    formData.ArtistIDs.map(id => {
                      const a = artists.find(artistItem => artistItem.ArtistID === Number(id));
                      if (!a) return null;
                      return (
                        <div key={id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0.4rem 0.6rem', borderBottom: '1px solid var(--border)', fontSize: '0.95rem' }}>
                          <span>{a.ArtistName}</span>
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            style={{ padding: '0.2rem 0.4rem', fontSize: '0.8rem', minHeight: 'auto', borderRadius: '4px' }}
                            onClick={() => {
                              setFormData(prev => ({
                                ...prev,
                                ArtistIDs: prev.ArtistIDs.filter(aId => String(aId) !== String(id))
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
                      Henüz sanatçı eklenmemiş.
                    </div>
                  )}
                </div>

                <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center', width: '100%' }}>
                  <div style={{ position: 'relative', flex: 1, minWidth: 0 }}>
                    <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
                      <input
                        type="text"
                        placeholder="🔍 Sanatçı ara ve seçerek doğrudan ekle..."
                        value={artistSearch}
                        onChange={(e) => setArtistSearch(e.target.value)}
                        style={{
                          width: '100%',
                          margin: 0,
                          padding: '0.55rem 0.85rem',
                          paddingRight: artistSearch.trim() ? '2.2rem' : '0.85rem',
                          fontSize: '0.9rem',
                          borderRadius: '8px',
                          border: '1px solid var(--border)',
                          background: 'var(--surface-muted, #f8fafc)'
                        }}
                      />
                      {artistSearch.trim() && (
                        <button
                          type="button"
                          onClick={() => setArtistSearch('')}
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

                    {artistSearch.trim() && (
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
                          const query = artistSearch.toLocaleLowerCase('tr-TR');
                          const filtered = artists.filter(a => {
                            if (formData.ArtistIDs && formData.ArtistIDs.map(String).includes(String(a.ArtistID))) return false;
                            return (a.ArtistName || '').toLocaleLowerCase('tr-TR').includes(query);
                          });

                          // Sort alphabetically
                          filtered.sort((a, b) => (a.ArtistName || '').toLocaleLowerCase('tr-TR').localeCompare((b.ArtistName || '').toLocaleLowerCase('tr-TR'), 'tr'));

                          if (filtered.length === 0) {
                            return (
                              <div style={{ padding: '0.75rem 1rem', fontSize: '0.85rem', color: 'var(--text-muted)', textAlign: 'center' }}>
                                "{artistSearch}" ile eşleşen sanatçı bulunamadı.
                              </div>
                            );
                          }

                          return filtered.slice(0, 20).map(a => (
                            <div
                              key={a.ArtistID}
                              onClick={() => {
                                setFormData(prev => ({
                                  ...prev,
                                  ArtistIDs: [...(prev.ArtistIDs || []), String(a.ArtistID)]
                                }));
                                setArtistSearch('');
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
                                  {(a.ArtistName || 'S').charAt(0).toUpperCase()}
                                </div>
                                <span style={{ fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                  {a.ArtistName}
                                </span>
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
                          ));
                        })()}
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    className="btn btn-outline"
                    onClick={() => setIsArtistModalOpen(true)}
                    style={{
                      flex: '0 0 auto',
                      padding: '0.55rem 1rem',
                      fontWeight: 'bold',
                      height: '38px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center'
                    }}
                    title="Yeni Sanatçı Ekle"
                  >
                    Yeni
                  </button>
                </div>
              </div>
              <div className="form-group">
                <label>Yılı</label>
                <input type="number" name="SongYear" value={formData.SongYear} onChange={handleChange} placeholder="Örn: 2005" />
              </div>
              <div className="form-group">
                <label>Orijinal Ton</label>
                <select
                  name="OriginalKey"
                  value={formData.OriginalKey || ''}
                  onChange={handleChange}
                  style={{
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '1rem',
                    outline: 'none',
                    backgroundColor: 'white'
                  }}
                >
                  <option value="">Orijinal Ton Yok (Sadece +/- ile transpoze edilebilir)</option>
                  <option value="C">C</option>
                  <option value="Cm">Cm</option>
                  <option value="C#">C#</option>
                  <option value="C#m">C#m</option>
                  <option value="D">D</option>
                  <option value="Dm">Dm</option>
                  <option value="D#">D#</option>
                  <option value="D#m">D#m</option>
                  <option value="E">E</option>
                  <option value="Em">Em</option>
                  <option value="F">F</option>
                  <option value="Fm">Fm</option>
                  <option value="F#">F#</option>
                  <option value="F#m">F#m</option>
                  <option value="G">G</option>
                  <option value="Gm">Gm</option>
                  <option value="G#">G#</option>
                  <option value="G#m">G#m</option>
                  <option value="A">A</option>
                  <option value="Am">Am</option>
                  <option value="A#">A#</option>
                  <option value="A#m">A#m</option>
                  <option value="B">B</option>
                  <option value="Bm">Bm</option>
                </select>
              </div>
              <div className="form-group">
                <label>Şarkı Dili</label>
                <select
                  name="LanguageID"
                  value={formData.LanguageID || ''}
                  onChange={handleChange}
                  style={{
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '1rem',
                    outline: 'none',
                    backgroundColor: 'white'
                  }}
                  required
                >
                  <option value="">Dil Seçin...</option>
                  {languages.map(l => (
                    <option key={l.LanguageID} value={String(l.LanguageID)}>{l.LanguageName}</option>
                  ))}
                </select>
              </div>

              {/* Sahne Favorileri */}
              <div className="form-group">
                <div style={{ display: 'flex', flexWrap: 'nowrap', gap: '0.4rem' }}>
                  {[
                    { key: 'FavRequest', label: '☝️ İstek' },
                    { key: 'FavAcclaim', label: '👏 Eşlik' },
                    { key: 'FavLike', label: '❤️ Beğeni' }
                  ].map(f => (
                    <button
                      type="button"
                      key={f.key}
                      id={`song-${f.key}-toggle`}
                      onClick={() => setFormData(prev => ({ ...prev, [f.key]: !prev[f.key] }))}
                      style={{
                        cursor: 'pointer', padding: '0.25rem 0.6rem', borderRadius: '999px', fontSize: '0.8rem', fontWeight: 600,
                        whiteSpace: 'nowrap', lineHeight: 1.3,
                        background: formData[f.key] ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                        color: formData[f.key] ? '#fff' : 'var(--text-muted)',
                        border: formData[f.key] ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                        transition: 'all 0.15s ease',
                        userSelect: 'none'
                      }}
                    >{f.label}</button>
                  ))}
                </div>
              </div>

              {/* Şarkı Türü */}
              <div className="form-group">
                <label>Şarkı Türü</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', padding: '0.5rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', minHeight: '44px' }}>
                  {songGenres.map(g => (
                    <span
                      key={g.GenreID}
                      onClick={() => setFormData(prev => ({
                        ...prev,
                        GenreIDs: prev.GenreIDs.includes(g.GenreID)
                          ? prev.GenreIDs.filter(x => x !== g.GenreID)
                          : [...prev.GenreIDs, g.GenreID]
                      }))}
                      style={{
                        cursor: 'pointer', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.83rem', fontWeight: 600,
                        background: formData.GenreIDs.includes(g.GenreID) ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                        color: formData.GenreIDs.includes(g.GenreID) ? '#fff' : 'var(--text-muted)',
                        border: formData.GenreIDs.includes(g.GenreID) ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                        transition: 'all 0.15s ease',
                        userSelect: 'none'
                      }}
                    >{g.GenreName}</span>
                  ))}
                  {songGenres.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Parametreler ekranından tür ekleyin.</span>}
                </div>
              </div>

              {/* Kategori */}
              <div className="form-group">
                <label>Kategori</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', padding: '0.5rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', minHeight: '44px' }}>
                  {songCategories.map(c => (
                    <span
                      key={c.CategoryID}
                      onClick={() => setFormData(prev => ({
                        ...prev,
                        CategoryIDs: prev.CategoryIDs.includes(c.CategoryID)
                          ? prev.CategoryIDs.filter(x => x !== c.CategoryID)
                          : [...prev.CategoryIDs, c.CategoryID]
                      }))}
                      style={{
                        cursor: 'pointer', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.83rem', fontWeight: 600,
                        background: formData.CategoryIDs.includes(c.CategoryID) ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                        color: formData.CategoryIDs.includes(c.CategoryID) ? '#fff' : 'var(--text-muted)',
                        border: formData.CategoryIDs.includes(c.CategoryID) ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                        transition: 'all 0.15s ease',
                        userSelect: 'none'
                      }}
                    >{c.CategoryName}</span>
                  ))}
                  {songCategories.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Parametreler ekranından kategori ekleyin.</span>}
                </div>
              </div>

              {/* Duygu */}
              <div className="form-group">
                <label>Duygu</label>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.35rem', padding: '0.5rem', border: '1px solid var(--border-strong)', borderRadius: '8px', background: 'var(--surface)', minHeight: '44px' }}>
                  {songEmotions.map(em => (
                    <span
                      key={em.EmotionID}
                      onClick={() => setFormData(prev => ({
                        ...prev,
                        EmotionIDs: prev.EmotionIDs.includes(em.EmotionID)
                          ? prev.EmotionIDs.filter(x => x !== em.EmotionID)
                          : [...prev.EmotionIDs, em.EmotionID]
                      }))}
                      style={{
                        cursor: 'pointer', padding: '0.25rem 0.75rem', borderRadius: '999px', fontSize: '0.83rem', fontWeight: 600,
                        background: formData.EmotionIDs.includes(em.EmotionID) ? 'var(--primary-color, #0ea5e9)' : 'var(--border)',
                        color: formData.EmotionIDs.includes(em.EmotionID) ? '#fff' : 'var(--text-muted)',
                        border: formData.EmotionIDs.includes(em.EmotionID) ? '1px solid var(--primary-color, #0ea5e9)' : '1px solid transparent',
                        transition: 'all 0.15s ease',
                        userSelect: 'none'
                      }}
                    >{em.EmotionName}</span>
                  ))}
                  {songEmotions.length === 0 && <span style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>Parametreler ekranından duygu ekleyin.</span>}
                </div>
              </div>
              <div className="form-group">
                <label>Akorlar, Sözler ve Sahne Notları</label>
                <div className="rich-editor-container">
                  <div className="rich-editor-toolbar">
                    <button type="button" className="editor-btn" onClick={() => handleExecCommand('bold')} title="Kalın"><b>B</b></button>
                    <button type="button" className="editor-btn" onClick={() => handleExecCommand('italic')} title="İtalik"><i>I</i></button>
                    <button type="button" className="editor-btn" onClick={() => handleExecCommand('underline')} title="Altı Çizili"><u>U</u></button>
                    
                    <div className="editor-separator"></div>
                    
                    <button type="button" className="editor-btn btn-chord-red" onClick={() => handleExecCommand('foreColor', '#ff0000')} title="Seçileni Akor Yap (Kırmızı)">Akor (Kırmızı)</button>
                    <button type="button" className="editor-btn btn-color-black" onClick={() => handleExecCommand('foreColor', '#000000')} title="Seçileni Normal Yazı Yap (Siyah)">Yazı (Siyah)</button>
                    
                    <div className="editor-separator"></div>
                    
                    <select className="editor-select" onChange={(e) => { handleExecCommand('fontName', e.target.value); e.target.selectedIndex = 0; }} title="Yazı Tipi">
                      <option value="" disabled selected>Yazı Tipi</option>
                      <option value="monospace">Sabit Genişlik (Akor İçin)</option>
                      <option value="Arial">Arial</option>
                      <option value="Georgia">Georgia</option>
                      <option value="Times New Roman">Times New Roman</option>
                      <option value="Verdana">Verdana</option>
                    </select>
                    
                    <select className="editor-select" onChange={(e) => { handleExecCommand('fontSize', e.target.value); e.target.selectedIndex = 0; }} title="Yazı Boyutu">
                      <option value="" disabled selected>Boyut</option>
                      <option value="2">Küçük</option>
                      <option value="3">Normal</option>
                      <option value="4">Orta</option>
                      <option value="5">Büyük</option>
                      <option value="6">Çok Büyük</option>
                    </select>
                    
                    <div className="editor-separator"></div>
                    <button type="button" className="editor-btn" onClick={() => handleExecCommand('removeFormat')} title="Biçimlendirmeyi Temizle">🧹 Temizle</button>
                  </div>
                  <div 
                    ref={editorRef}
                    contentEditable="true" 
                    className="rich-editor-content"
                    onInput={handleEditorInput}
                    placeholder="Akorları, sözleri ve notları buraya yazın veya yapıştırın. Akor olmasını istediğiniz kelimeleri seçip yukarıdan 'Akor (Kırmızı)' butonuna basın. Yazı tipi sabit genişlikli (monospace) olduğunda akorlar düzgün hizalanır."
                  ></div>
                </div>
              </div>
              <div className="form-group">
                <label>Ses Kaydı</label>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                  {audioPreviewUrl && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', background: 'rgba(59, 130, 246, 0.05)', border: '1px solid rgba(59, 130, 246, 0.1)', padding: '0.5rem', borderRadius: '8px' }}>
                      <audio src={audioPreviewUrl} controls style={{ flex: 1, height: '36px' }}></audio>
                      <button type="button" className="btn btn-sm btn-danger" onClick={clearAudio} style={{ padding: '0.25rem 0.5rem', minHeight: 'auto', fontSize: '1.1rem', lineHeight: 1, borderRadius: '6px' }} title="Ses Kaydını Sil">&times;</button>
                    </div>
                  )}

                  {!isRecording ? (
                    <div style={{ display: 'flex', gap: '0.5rem', width: '100%' }}>
                      <label className="btn btn-outline" style={{ flex: 1, textAlign: 'center', cursor: 'pointer', margin: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: '0.9rem', borderRadius: '8px' }}>
                        📁 Dosya Seç
                        <input type="file" accept=".mp3,.m4a,.wav,.caf,.aac" onChange={handleAudioFileUpload} style={{ display: 'none' }} />
                      </label>
                      <button type="button" className="btn btn-outline" onClick={startRecording} style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: '0.9rem', borderRadius: '8px' }}>
                        🎤 Canlı Kaydet
                      </button>
                    </div>
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fee2e2', border: '1px solid #fca5a5', padding: '0.5rem', borderRadius: '8px', color: '#dc2626', fontSize: '0.9rem' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span className="recording-pulsate" style={{ width: '10px', height: '10px', backgroundColor: '#dc2626', borderRadius: '50%', display: 'inline-block' }}></span>
                        <span>
                          {String(Math.floor(recordingSeconds / 60)).padStart(2, '0')}:
                          {String(recordingSeconds % 60).padStart(2, '0')}
                        </span>
                      </div>
                      <button type="button" className="btn btn-sm btn-danger" onClick={stopRecording} style={{ padding: '0.25rem 0.5rem', minHeight: 'auto', fontWeight: 600, borderRadius: '6px' }}>Durdur</button>
                    </div>
                  )}
                </div>
              </div>
              <div className="form-group">
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.35rem' }}>
                  <label style={{ margin: 0, fontWeight: 700 }}>
                    Akor Görselleri ({chordImagesList.length})
                  </label>
                  {chordImagesList.length > 1 && (
                    <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      ⬆️ / ⬇️ ile sayfa sırasını belirleyebilirsiniz
                    </span>
                  )}
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
                  {chordImagesList.length > 0 && (
                    <div className="chord-images-gallery-list" style={{
                      display: 'grid',
                      gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
                      gap: '0.65rem',
                      maxHeight: '300px',
                      overflowY: 'auto',
                      padding: '0.5rem',
                      background: 'rgba(0,0,0,0.2)',
                      border: '1px solid var(--border-strong)',
                      borderRadius: '8px'
                    }}>
                      {chordImagesList.map((item, idx) => (
                        <div 
                          key={item.id || idx} 
                          style={{
                            position: 'relative',
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            background: 'var(--surface)',
                            border: '1px solid var(--border-strong)',
                            borderRadius: '6px',
                            padding: '0.35rem',
                            gap: '0.35rem',
                            boxShadow: '0 1px 3px rgba(0,0,0,0.1)'
                          }}
                        >
                          <div style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            width: '100%',
                            fontSize: '0.75rem',
                            fontWeight: 700,
                            color: '#38bdf8'
                          }}>
                            <span>{idx + 1}. Sayfa</span>
                            <span style={{ fontSize: '0.68rem', opacity: 0.7 }}>{idx + 1}/{chordImagesList.length}</span>
                          </div>

                          <div 
                            style={{
                              width: '100%',
                              height: '110px',
                              background: '#0f172a',
                              borderRadius: '4px',
                              overflow: 'hidden',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              cursor: 'pointer'
                            }}
                            onClick={() => window.open(item.url, '_blank')}
                            title="Büyütmek için tıkla"
                          >
                            <img 
                              src={item.url} 
                              alt={`Sayfa ${idx + 1}`} 
                              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                            />
                          </div>

                          {/* Reordering and Delete Action Buttons */}
                          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', width: '100%' }}>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => moveChordImageUp(idx)}
                              disabled={idx === 0}
                              style={{ padding: '2px 6px', fontSize: '0.75rem', opacity: idx === 0 ? 0.3 : 1 }}
                              title="Yukarı/Öne Taşı"
                            >
                              ⬆️
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline"
                              onClick={() => moveChordImageDown(idx)}
                              disabled={idx === chordImagesList.length - 1}
                              style={{ padding: '2px 6px', fontSize: '0.75rem', opacity: idx === chordImagesList.length - 1 ? 0.3 : 1 }}
                              title="Aşağı/Arkaya Taşı"
                            >
                              ⬇️
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger"
                              onClick={() => removeChordImage(idx)}
                              style={{ padding: '2px 6px', fontSize: '0.85rem', lineHeight: 1 }}
                              title="Bu Sayfayı Sil"
                            >
                              🗑️
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                    <label className="btn btn-outline" style={{ flex: 1, textAlign: 'center', cursor: 'pointer', margin: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: '0.9rem', borderRadius: '8px' }}>
                      📂 {chordImagesList.length > 0 ? '+ Akor Görseli Ekle' : '📂 Görsel Seç'}
                      <input type="file" accept="image/*" multiple onChange={handleChordImageUpload} style={{ display: 'none' }} />
                    </label>
                    <button type="button" className="btn btn-outline" onClick={pasteChordImage} style={{ flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem', fontSize: '0.9rem', borderRadius: '8px' }}>
                      📋 Panodan Yapıştır
                    </button>
                    {chordImagesList.length > 0 && (
                      <button 
                        type="button" 
                        className="btn btn-outline btn-danger-soft" 
                        onClick={() => setChordImagesList([])}
                        style={{ padding: '0.45rem 0.75rem', fontSize: '0.85rem' }}
                        title="Tüm Akor Görsellerini Temizle"
                      >
                        Tümünü Temizle
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <div className="form-group">
                <label>Notlar</label>
                <textarea 
                  name="Notes" 
                  rows={3}
                  value={formData.Notes || ''} 
                  onChange={handleChange} 
                  placeholder="Şarkı hakkında notlar yazabilirsiniz (Enter ile alt satıra inebilirsiniz)..."
                  style={{
                    width: '100%',
                    padding: '0.75rem 1rem',
                    borderRadius: '8px',
                    border: '1px solid #cbd5e1',
                    fontSize: '0.95rem',
                    outline: 'none',
                    backgroundColor: 'white',
                    fontFamily: 'inherit',
                    resize: 'vertical'
                  }}
                />
              </div>
              <div className="modal-actions" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', width: '100%' }}>
                <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', textAlign: 'left' }}>
                  {editingSong && editingSong.CreatedAt && editingSong.CreatedAt !== '' ? `Kayıt Tarihi: ${new Date(editingSong.CreatedAt).toLocaleString('tr-TR')}` : (editingSong ? 'Kayıt tarihi bilinmiyor' : '')}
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

      {isArtistModalOpen && createPortal(
        <div className="modal-overlay" style={{ zIndex: 1100 }}>
          <div className="modal-content">
            <div className="modal-header">
              <h2>Yeni Sanatçı Ekle</h2>
              <button className="close-btn" onClick={() => setIsArtistModalOpen(false)}>&times;</button>
            </div>
            <form onSubmit={handleCreateArtistInline}>
              <div className="form-group">
                <label>Sanatçı Adı</label>
                <input 
                  type="text" 
                  value={newArtistName} 
                  onChange={e => setNewArtistName(e.target.value)} 
                  required 
                />
              </div>
              <div className="modal-actions">
                <button type="button" className="btn btn-outline" onClick={() => setIsArtistModalOpen(false)}>İptal</button>
                <button type="submit" className="btn btn-primary">Kaydet</button>
              </div>
            </form>
          </div>
        </div>,
        document.body
      )}

      {/* SONG NOTES POPUP MODAL */}
      {noteModalSong && createPortal(
        <div className="modal-overlay" style={{ zIndex: 2200, display: 'flex', alignItems: 'center', justifyContent: 'center' }} onClick={() => setNoteModalSong(null)}>
          <div className="modal-content" style={{ maxWidth: '500px', width: '90%' }} onClick={e => e.stopPropagation()}>
            <div className="modal-header">
              <h2 style={{ fontSize: '1.1rem', margin: 0 }}>
                📝 {noteModalSong.SongTitle} {noteModalSong.ArtistNames && noteModalSong.ArtistNames !== '-' ? `(${noteModalSong.ArtistNames})` : ''} - Notlar
              </h2>
              <button className="close-btn" onClick={() => setNoteModalSong(null)}>&times;</button>
            </div>
            <div style={{ padding: '1rem', background: 'var(--canvas)', borderRadius: '8px', fontSize: '0.95rem', whiteSpace: 'pre-wrap', wordBreak: 'break-word', color: 'var(--text-main)', lineHeight: '1.5', maxHeight: '60vh', overflowY: 'auto' }}>
              {noteModalSong.Notes || 'Herhangi bir not bulunmamaktadır.'}
            </div>
            <div className="modal-actions" style={{ marginTop: '1rem', display: 'flex', justifyContent: 'flex-end' }}>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setNoteModalSong(null)}>Kapat</button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {/* React Global Floating Player */}
      {currentPlaying && (
        <div style={{ position: 'fixed', bottom: '20px', right: '20px', background: 'rgba(255, 255, 255, 0.95)', backdropFilter: 'blur(10px)', border: '1px solid #cbd5e1', boxShadow: '0 10px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)', padding: '0.75rem 1rem', borderRadius: '12px', zIndex: 2000, display: 'flex', alignItems: 'center', gap: '0.75rem', width: '320px', transition: 'all 0.3s ease' }}>
          <button 
            type="button" 
            onClick={togglePlayGlobal} 
            style={{ background: 'none', border: 'none', fontSize: '1.25rem', cursor: 'pointer', padding: 0, lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', width: '28px', height: '28px', borderRadius: '50%', backgroundColor: 'var(--primary-color)', color: 'white' }}
          >
            {isPlaying ? '⏸' : '▶'}
          </button>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: '0.25rem', overflow: 'hidden' }}>
            <span style={{ fontSize: '0.85rem', fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', color: 'var(--text-main)' }} title={currentPlaying.title}>
              {currentPlaying.title}
            </span>
            <audio 
              ref={globalAudioRef} 
              onTimeUpdate={handleAudioTimeUpdate} 
              onEnded={handleAudioEnded} 
              style={{ display: 'none' }}
            />
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', width: '100%' }}>
              <input 
                type="range" 
                min="0" 
                max="100" 
                value={playProgress} 
                onChange={seekGlobalAudioReact} 
                style={{ flex: 1, height: '4px', cursor: 'pointer', margin: 0, padding: 0 }} 
              />
              <span style={{ fontSize: '0.75rem', color: 'var(--text-muted)', fontFamily: 'monospace', flexShrink: 0 }}>
                {playTimeStr}
              </span>
            </div>
          </div>
          <button 
            type="button" 
            onClick={closeGlobalAudioReact} 
            style={{ background: 'none', border: 'none', fontSize: '1.4rem', cursor: 'pointer', color: 'var(--text-muted)', padding: 0, lineHeight: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}
          >
            &times;
          </button>
        </div>
      )}

    </div>
  );
}
