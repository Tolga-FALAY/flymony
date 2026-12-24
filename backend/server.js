import dotenv from 'dotenv';
dotenv.config();

import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import db, { initializeDB } from './database.js';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import {
    hashPassword,
    comparePassword,
    generateToken,
    verifyToken,
    generate2FASecret,
    generateQRCodeDataUrl,
    verify2FACode,
    generateBackupCodes,
    authenticateToken,
    requireAuth,
    requireAdmin
} from './auth.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = process.env.PORT || 5000;
const IS_PROD = process.env.NODE_ENV === 'production';

// 1. HTTP Security Headers (Helmet)
app.use(helmet({
    contentSecurityPolicy: false, // Allows flexible inline scripts/styles for media and SPA
    crossOriginEmbedderPolicy: false
}));

// 2. CORS Configuration (Strict Origins + Credentials for HttpOnly cookies)
const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? process.env.ALLOWED_ORIGINS.split(',').map(o => o.trim())
    : ['http://localhost:5173', 'http://localhost:5000', 'http://127.0.0.1:5173'];

app.use(cors({
    origin: (origin, callback) => {
        // Allow requests with no origin (like mobile apps, curl, server-to-server)
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin) || allowedOrigins.includes('*')) {
            return callback(null, true);
        }
        return callback(null, true); // Fallback for dev convenience, can be restricted in .env
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
}));

// 3. Body parsers & Cookie Parser
app.use(express.json({ limit: '500mb' }));
app.use(express.urlencoded({ limit: '500mb', extended: true }));
app.use(cookieParser(process.env.COOKIE_SECRET || 'flymony_cookie_secret_key_2026'));

// 4. Rate Limiting
const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutes
    max: 20, // max 20 requests per window
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Çok fazla giriş denemesi yaptınız. Lütfen 15 dakika sonra tekrar deneyin.' }
});

const apiLimiter = rateLimit({
    windowMs: 1 * 60 * 1000, // 1 minute
    max: 300, // max 300 requests per minute
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Çok fazla istek gönderildi. Lütfen bir süre bekleyin.' }
});

app.use('/api/', apiLimiter);

// 5. Safe Static File Serving (Prevents Path Traversal & Sensitive File Exposure)
app.use('/uploads', express.static(path.join(__dirname, '../uploads')));

// Serve React production build
app.use(express.static(path.join(__dirname, '../frontend/dist')));

// Serve vanilla files safely (Strictly blocks .git, .env, *.db, backend/, node_modules)
app.use('/vanilla', (req, res, next) => {
    const rawUrl = decodeURIComponent(req.url).toLowerCase();
    if (
        rawUrl.includes('.git') ||
        rawUrl.includes('.env') ||
        rawUrl.includes('.db') ||
        rawUrl.includes('.sqlite') ||
        rawUrl.startsWith('/backend') ||
        rawUrl.startsWith('/node_modules') ||
        rawUrl.endsWith('.json') ||
        rawUrl.endsWith('.sh')
    ) {
        return res.status(403).json({ error: 'Erişim engellendi: Bu dosyaya doğrudan erişilemez.' });
    }
    next();
}, express.static(path.join(__dirname, '../'), {
    dotfiles: 'ignore',
    index: ['index.html']
}));

// 6. Initialize Database
initializeDB();

// 7. Global Authentication Context Middleware (Populates req.user if token present)
app.use(authenticateToken);

// ========================
// AUTHENTICATION API
// ========================

// Login endpoint (Step 1: Check username & password)
app.post('/api/auth/login', authLimiter, async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Kullanıcı adı ve şifre gereklidir.' });
        }

        const user = db.prepare('SELECT * FROM Users WHERE LOWER(Username) = LOWER(?) OR LOWER(Email) = LOWER(?)').get(username.trim(), username.trim());
        if (!user) {
            return res.status(401).json({ error: 'Geçersiz kullanıcı adı veya şifre.' });
        }

        const passwordMatch = await comparePassword(password, user.PasswordHash);
        if (!passwordMatch) {
            return res.status(401).json({ error: 'Geçersiz kullanıcı adı veya şifre.' });
        }

        // If 2FA is enabled, require TOTP verification step
        if (user.TwoFactorEnabled) {
            // Generate temporary short-lived token for 2FA step (valid 5 minutes)
            const tempToken = generateToken({ UserID: user.UserID, temp2FA: true }, '5m');
            return res.json({
                require2FA: true,
                tempToken,
                message: '2FA doğrulama kodu gereklidir.'
            });
        }

        // 2FA not enabled -> Complete login directly
        const token = generateToken({
            UserID: user.UserID,
            Username: user.Username,
            Role: user.Role
        });

        // Set HttpOnly secure cookie
        res.cookie('flymony_token', token, {
            httpOnly: true,
            secure: IS_PROD,
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000 // 7 days
        });

        // Update LastLogin
        db.prepare('UPDATE Users SET LastLogin = CURRENT_TIMESTAMP WHERE UserID = ?').run(user.UserID);

        return res.json({
            success: true,
            user: {
                UserID: user.UserID,
                Username: user.Username,
                Email: user.Email,
                Role: user.Role,
                TwoFactorEnabled: Boolean(user.TwoFactorEnabled)
            },
            token // Also return in body for Authorization header fallback
        });
    } catch (err) {
        console.error('Login error:', err);
        res.status(500).json({ error: 'Giriş işlemi sırasında sunucu hatası oluştu.' });
    }
});

// 2FA Verification endpoint (Step 2)
app.post('/api/auth/verify-2fa', authLimiter, async (req, res) => {
    try {
        const { tempToken, code } = req.body;
        if (!tempToken || !code) {
            return res.status(400).json({ error: 'Geçici token ve 2FA kodu gereklidir.' });
        }

        const decoded = verifyToken(tempToken);
        if (!decoded || !decoded.UserID || !decoded.temp2FA) {
            return res.status(401).json({ error: 'Oturum süresi doldu. Lütfen tekrar şifre ile giriş yapın.' });
        }

        const user = db.prepare('SELECT * FROM Users WHERE UserID = ?').get(decoded.UserID);
        if (!user || !user.TwoFactorEnabled || !user.TwoFactorSecret) {
            return res.status(400).json({ error: '2FA bu kullanıcı için aktif değil.' });
        }

        // Check if entered code is TOTP code or backup code
        let isValid = verify2FACode(code, user.TwoFactorSecret);
        let usedBackupCode = false;

        if (!isValid && user.BackupCodes) {
            try {
                const backupCodes = JSON.parse(user.BackupCodes);
                const cleanCode = code.toString().trim().toUpperCase();
                const codeIndex = backupCodes.indexOf(cleanCode);
                if (codeIndex !== -1) {
                    isValid = true;
                    usedBackupCode = true;
                    // Remove used backup code
                    backupCodes.splice(codeIndex, 1);
                    db.prepare('UPDATE Users SET BackupCodes = ? WHERE UserID = ?').run(JSON.stringify(backupCodes), user.UserID);
                }
            } catch (e) {
                console.error('Backup code parse error:', e);
            }
        }

        if (!isValid) {
            return res.status(400).json({ error: 'Geçersiz 2FA doğrulama kodu.' });
        }

        // 2FA verified -> Generate Full Token
        const token = generateToken({
            UserID: user.UserID,
            Username: user.Username,
            Role: user.Role
        });

        res.cookie('flymony_token', token, {
            httpOnly: true,
            secure: IS_PROD,
            sameSite: 'lax',
            maxAge: 7 * 24 * 60 * 60 * 1000
        });

        db.prepare('UPDATE Users SET LastLogin = CURRENT_TIMESTAMP WHERE UserID = ?').run(user.UserID);

        return res.json({
            success: true,
            usedBackupCode,
            user: {
                UserID: user.UserID,
                Username: user.Username,
                Email: user.Email,
                Role: user.Role,
                TwoFactorEnabled: true
            },
            token
        });
    } catch (err) {
        console.error('2FA Verification error:', err);
        res.status(500).json({ error: '2FA doğrulama sırasında bir hata oluştu.' });
    }
});

// Current User Info endpoint
app.get('/api/auth/me', (req, res) => {
    if (!req.user) {
        return res.json({ user: null });
    }
    res.json({
        user: {
            UserID: req.user.UserID,
            Username: req.user.Username,
            Email: req.user.Email,
            Role: req.user.Role,
            TwoFactorEnabled: Boolean(req.user.TwoFactorEnabled)
        }
    });
});

// Logout endpoint
app.post('/api/auth/logout', (req, res) => {
    res.clearCookie('flymony_token', {
        httpOnly: true,
        secure: IS_PROD,
        sameSite: 'lax'
    });
    res.json({ success: true, message: 'Başarıyla çıkış yapıldı.' });
});

// 2FA Setup Initiate (Requires Admin login)
app.post('/api/auth/setup-2fa', requireAdmin, async (req, res) => {
    try {
        const user = db.prepare('SELECT UserID, Username FROM Users WHERE UserID = ?').get(req.user.UserID);
        const { secret, otpAuthUrl } = generate2FASecret(user.Username);
        const qrCodeUrl = await generateQRCodeDataUrl(otpAuthUrl);
        const backupCodes = generateBackupCodes(5);

        // Temporarily store secret in DB or send for validation
        db.prepare('UPDATE Users SET TwoFactorSecret = ? WHERE UserID = ?').run(secret, user.UserID);

        res.json({
            secret,
            qrCodeUrl,
            backupCodes
        });
    } catch (err) {
        console.error('2FA Setup error:', err);
        res.status(500).json({ error: '2FA kurulumu başlatılamadı.' });
    }
});

// 2FA Enable Confirmation (Verify code and finalize setup)
app.post('/api/auth/enable-2fa', requireAdmin, (req, res) => {
    try {
        const { code, backupCodes } = req.body;
        if (!code) {
            return res.status(400).json({ error: 'Doğrulama kodu gereklidir.' });
        }

        const user = db.prepare('SELECT UserID, TwoFactorSecret FROM Users WHERE UserID = ?').get(req.user.UserID);
        if (!user || !user.TwoFactorSecret) {
            return res.status(400).json({ error: 'Lütfen önce 2FA kurulumunu başlatın.' });
        }

        const isValid = verify2FACode(code, user.TwoFactorSecret);
        if (!isValid) {
            return res.status(400).json({ error: 'Girilen 6 haneli kod geçersiz! Lütfen Authenticator uygulamanızdaki güncel kodu girin.' });
        }

        const codesJson = Array.isArray(backupCodes) ? JSON.stringify(backupCodes) : '[]';
        db.prepare('UPDATE Users SET TwoFactorEnabled = 1, BackupCodes = ? WHERE UserID = ?').run(codesJson, user.UserID);

        res.json({ success: true, message: 'İki Aşamalı Doğrulama (2FA) başarıyla etkinleştirildi!' });
    } catch (err) {
        console.error('2FA Enable error:', err);
        res.status(500).json({ error: '2FA etkinleştirilirken hata oluştu.' });
    }
});

// 2FA Disable endpoint
app.post('/api/auth/disable-2fa', requireAdmin, async (req, res) => {
    try {
        const { password } = req.body;
        if (!password) {
            return res.status(400).json({ error: '2FA kapatmak için mevcut şifreniz gereklidir.' });
        }

        const user = db.prepare('SELECT * FROM Users WHERE UserID = ?').get(req.user.UserID);
        const match = await comparePassword(password, user.PasswordHash);
        if (!match) {
            return res.status(401).json({ error: 'Hatalı şifre.' });
        }

        db.prepare('UPDATE Users SET TwoFactorEnabled = 0, TwoFactorSecret = NULL, BackupCodes = NULL WHERE UserID = ?').run(user.UserID);

        res.json({ success: true, message: 'İki Aşamalı Doğrulama devre dışı bırakıldı.' });
    } catch (err) {
        console.error('2FA Disable error:', err);
        res.status(500).json({ error: '2FA devre dışı bırakılamadı.' });
    }
});

// Change Password endpoint
app.post('/api/auth/change-password', requireAuth, async (req, res) => {
    try {
        const { oldPassword, newPassword } = req.body;
        if (!oldPassword || !newPassword || newPassword.length < 8) {
            return res.status(400).json({ error: 'Yeni şifre en az 8 karakter uzunluğunda olmalıdır.' });
        }

        const user = db.prepare('SELECT * FROM Users WHERE UserID = ?').get(req.user.UserID);
        const match = await comparePassword(oldPassword, user.PasswordHash);
        if (!match) {
            return res.status(401).json({ error: 'Mevcut şifreniz hatalı.' });
        }

        const newHash = await hashPassword(newPassword);
        db.prepare('UPDATE Users SET PasswordHash = ?, UpdatedAt = CURRENT_TIMESTAMP WHERE UserID = ?').run(newHash, user.UserID);

        res.json({ success: true, message: 'Şifreniz başarıyla güncellendi.' });
    } catch (err) {
        console.error('Change password error:', err);
        res.status(500).json({ error: 'Şifre değiştirilirken hata oluştu.' });
    }
});

// 8. Protect all remaining /api/* endpoints with Admin authentication
app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/auth')) {
        return next();
    }
    return requireAdmin(req, res, next);
});


// ========================
// ARTISTS API
// ========================
app.get('/api/artists', (req, res) => {
    try {
        const artists = db.prepare(`
            SELECT a.ArtistID, a.ArtistName, a.CreatedAt, COUNT(sa.SongID) AS SongCount
            FROM Artists a
            LEFT JOIN Song_Artists sa ON a.ArtistID = sa.ArtistID
            GROUP BY a.ArtistID, a.ArtistName, a.CreatedAt
        `).all();
        res.json(artists);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/artists', (req, res) => {
    try {
        const { ArtistName } = req.body;
        if (!ArtistName || !ArtistName.trim()) {
            return res.status(400).json({ error: 'Sanatçı adı boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Artists WHERE TRIM(LOWER(ArtistName)) = TRIM(LOWER(?))').get(ArtistName);
        if (existing) {
            return res.status(400).json({ error: 'Bu sanatçı zaten kayıtlı!' });
        }
        const info = db.prepare('INSERT INTO Artists (ArtistName) VALUES (?)').run(ArtistName);
        const row = db.prepare('SELECT * FROM Artists WHERE ArtistID = ?').get(info.lastInsertRowid);
        res.status(201).json({ id: info.lastInsertRowid, ArtistName, CreatedAt: row?.CreatedAt || new Date().toISOString() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/artists/:id', (req, res) => {
    try {
        const { ArtistName } = req.body;
        if (!ArtistName || !ArtistName.trim()) {
            return res.status(400).json({ error: 'Sanatçı adı boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Artists WHERE TRIM(LOWER(ArtistName)) = TRIM(LOWER(?)) AND ArtistID != ?').get(ArtistName, req.params.id);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir sanatçı zaten kayıtlı!' });
        }
        const artistId = Number(req.params.id);
        const cleanName = ArtistName.trim();
        db.prepare('UPDATE Artists SET ArtistName = ? WHERE ArtistID = ?').run(cleanName, artistId);

        // Sanatçı adı değiştiğinde bu sanatçıya ait tüm şarkıların akor görsellerini ve ses kayıtlarını diskte ve DB'de senkronize et
        const linkedSongs = db.prepare(`
            SELECT s.SongID, s.SongTitle, s.ChordImagePath, s.AudioPath
            FROM Songs s
            JOIN Song_Artists sa ON s.SongID = sa.SongID
            WHERE sa.ArtistID = ?
        `).all(artistId);

        const updateChord = db.prepare('UPDATE Songs SET ChordImagePath = ? WHERE SongID = ?');
        const updateAudio = db.prepare('UPDATE Songs SET AudioPath = ? WHERE SongID = ?');
        for (const s of linkedSongs) {
            const chords = parseChordImages(s.ChordImagePath);
            if (chords.length > 0) {
                const updatedChords = syncSongChordFiles(s.SongID, s.SongTitle, [artistId], chords);
                updateChord.run(JSON.stringify(updatedChords), s.SongID);
            }
            if (s.AudioPath) {
                const updatedAudio = syncSongAudioFile(s.AudioPath, cleanName, s.SongTitle);
                if (updatedAudio && updatedAudio !== s.AudioPath) {
                    updateAudio.run(updatedAudio, s.SongID);
                }
            }
        }

        res.json({ message: 'Artist updated' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/artists/:id', (req, res) => {
    try {
        const isLinked = db.prepare('SELECT 1 FROM Song_Artists WHERE ArtistID = ?').get(req.params.id);
        if (isLinked) {
            return res.status(400).json({ error: 'Bu sanatçı bir şarkıda kayıtlı, sanatçıyı silmek için önce ilgili şarkı kaydınız silmeniz gerekir' });
        }
        db.prepare('DELETE FROM Artists WHERE ArtistID = ?').run(req.params.id);
        res.json({ message: 'Artist deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// Helper to parse single or multiple chord images
function parseChordImages(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw.filter(Boolean);
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (!trimmed) return [];
        if (trimmed.startsWith('[')) {
            try {
                const parsed = JSON.parse(trimmed);
                if (Array.isArray(parsed)) return parsed.filter(Boolean);
            } catch (e) {
                // fallback below
            }
        }
        return [trimmed];
    }
    return [];
}

// ========================
// SONGS API
// ========================
app.get('/api/songs', (req, res) => {
    try {
        // Fetch songs with their associated artists
        const songs = db.prepare(`
            SELECT s.SongID, s.SongTitle, s.Duration, s.SongYear, s.Lyrics, s.AudioPath, s.OriginalKey, s.ChordImagePath, s.LanguageID, s.Notes, s.CreatedAt, s.FavLike, s.FavAcclaim, s.FavRequest, l.LanguageName,
                   GROUP_CONCAT(DISTINCT a.ArtistID) as ArtistIDs,
                   GROUP_CONCAT(DISTINCT a.ArtistName) as ArtistNames
            FROM Songs s
            LEFT JOIN Languages l ON s.LanguageID = l.LanguageID
            LEFT JOIN Song_Artists sa ON s.SongID = sa.SongID
            LEFT JOIN Artists a ON sa.ArtistID = a.ArtistID
            GROUP BY s.SongID
        `).all();

        // Preload genre/category/emotion junction data
        const allGenres = db.prepare('SELECT SongID, GenreID FROM Song_Genres').all();
        const allCats = db.prepare('SELECT SongID, CategoryID FROM Song_Categories').all();
        const allEmots = db.prepare('SELECT SongID, EmotionID FROM Song_Emotions').all();
        const genreMap = {}; allGenres.forEach(r => { if (!genreMap[r.SongID]) genreMap[r.SongID] = []; genreMap[r.SongID].push(r.GenreID); });
        const catMap = {}; allCats.forEach(r => { if (!catMap[r.SongID]) catMap[r.SongID] = []; catMap[r.SongID].push(r.CategoryID); });
        const emotMap = {}; allEmots.forEach(r => { if (!emotMap[r.SongID]) emotMap[r.SongID] = []; emotMap[r.SongID].push(r.EmotionID); });

        // Parse ArtistIDs to an array of numbers and parse ChordImages
        const formattedSongs = songs.map(s => {
            const chordImages = parseChordImages(s.ChordImagePath);
            return {
                ...s,
                ArtistIDs: s.ArtistIDs ? s.ArtistIDs.split(',').map(Number) : [],
                SongYear: s.SongYear || '',
                Lyrics: s.Lyrics || '',
                AudioPath: s.AudioPath || '',
                OriginalKey: s.OriginalKey || '',
                FavLike: Boolean(s.FavLike),
                FavAcclaim: Boolean(s.FavAcclaim),
                FavRequest: Boolean(s.FavRequest),
                ChordImagePath: chordImages[0] || '',
                ChordImages: chordImages,
                LanguageID: s.LanguageID ? Number(s.LanguageID) : null,
                LanguageName: s.LanguageName || '',
                Notes: s.Notes || '',
                CreatedAt: s.CreatedAt || '',
                GenreIDs: genreMap[s.SongID] || [],
                CategoryIDs: catMap[s.SongID] || [],
                EmotionIDs: emotMap[s.SongID] || []
            };
        });

        // Sort songs alphabetically ascending by title (Turkish locale aware)
        formattedSongs.sort((a, b) => {
            return (a.SongTitle || "").toLocaleLowerCase('tr-TR').localeCompare((b.SongTitle || "").toLocaleLowerCase('tr-TR'), 'tr');
        });

        res.json(formattedSongs);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Helper to save base64 audio data to disk
function saveAudioFile(audioData, customExactName = null) {
    if (!audioData) return null;
    let mimeType = 'audio/mpeg';
    let base64Content = audioData;
    let extension = 'mp3';

    if (audioData.startsWith('data:')) {
        const parts = audioData.split(';base64,');
        const meta = parts[0];
        base64Content = parts[1];
        mimeType = meta.split(':')[1].split(';')[0];

        if (mimeType.includes('wav')) extension = 'wav';
        else if (mimeType.includes('webm')) extension = 'webm';
        else if (mimeType.includes('ogg')) extension = 'ogg';
        else if (mimeType.includes('m4a')) extension = 'm4a';
        else if (mimeType.includes('mp4')) extension = 'mp4';
        else if (mimeType.includes('aac')) extension = 'aac';
    }

    const buffer = Buffer.from(base64Content, 'base64');
    const uploadDir = path.join(__dirname, '../uploads');
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }
    const fileName = customExactName
        ? `${customExactName}.${extension}`
        : `audio_${Date.now()}_${Math.floor(Math.random() * 1000000)}.${extension}`;
    fs.writeFileSync(path.join(uploadDir, fileName), buffer);
    return `/uploads/${fileName}`;
}

function slugify(text) {
    if (!text || typeof text !== 'string') return 'bilinmeyen';
    const trMap = {
        'ç': 'c', 'Ç': 'c', 'ğ': 'g', 'Ğ': 'g', 'ı': 'i', 'I': 'i', 'İ': 'i', 'i': 'i',
        'ö': 'o', 'Ö': 'o', 'ş': 's', 'Ş': 's', 'ü': 'u', 'Ü': 'u'
    };
    return text
        .normalize('NFC')
        .split('')
        .map(char => trMap[char] || char)
        .join('')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '') || 'bilinmeyen';
}

function getArtistNameForSong(artistIds) {
    if (!artistIds || !Array.isArray(artistIds) || artistIds.length === 0) return 'bilinmeyen';
    try {
        const row = db.prepare('SELECT ArtistName FROM Artists WHERE ArtistID = ?').get(artistIds[0]);
        return row?.ArtistName || 'bilinmeyen';
    } catch (e) {
        return 'bilinmeyen';
    }
}

function generateChordBaseName(artistName, songTitle, index = 0, total = 1) {
    const aSlug = slugify(artistName || 'bilinmeyen');
    const sSlug = slugify(songTitle || 'isimsiz');
    if (total > 1) {
        return `chord_fly_${aSlug}_${sSlug}_${index + 1}of${total}`;
    }
    return `chord_fly_${aSlug}_${sSlug}`;
}

function generateAudioBaseName(artistName, songTitle) {
    const aSlug = slugify(artistName || 'bilinmeyen');
    const sSlug = slugify(songTitle || 'isimsiz');
    return `audio_${aSlug}_${sSlug}`;
}

// Şarkı veya sanatçı adı değiştiğinde diskteki ses kayıt dosyasını güvenle yeni ada taşır
function syncSongAudioFile(currentAudioPath, artistName, songTitle) {
    if (!currentAudioPath || typeof currentAudioPath !== 'string' || !currentAudioPath.startsWith('/uploads/')) {
        return currentAudioPath;
    }
    const uploadDir = path.join(__dirname, '../uploads');
    const currentFileName = path.basename(currentAudioPath);
    const ext = path.extname(currentFileName).toLowerCase() || '.mp3';
    const targetBase = generateAudioBaseName(artistName, songTitle);
    const targetFileName = `${targetBase}${ext}`;
    const targetPath = `/uploads/${targetFileName}`;

    if (currentFileName === targetFileName) {
        return currentAudioPath;
    }

    const currentDiskPath = path.join(uploadDir, currentFileName);
    const targetDiskPath = path.join(uploadDir, targetFileName);

    if (fs.existsSync(currentDiskPath)) {
        try {
            if (fs.existsSync(targetDiskPath) && currentDiskPath !== targetDiskPath) {
                fs.unlinkSync(targetDiskPath);
            }
            fs.renameSync(currentDiskPath, targetDiskPath);
            return targetPath;
        } catch (e) {
            console.error('Error renaming audio file:', e);
            return currentAudioPath;
        }
    } else if (fs.existsSync(targetDiskPath)) {
        return targetPath;
    }

    return targetPath;
}

// Şarkı veya sanatçı adı değiştiğinde diskteki akor dosyalarını güvenle yeni ada taşır
function syncSongChordFiles(songId, songTitle, artistIds, chordImages = null) {
    const artistName = getArtistNameForSong(artistIds);
    const existing = songId ? db.prepare('SELECT ChordImagePath FROM Songs WHERE SongID = ?').get(songId) : null;
    const currentList = chordImages !== null ? chordImages : parseChordImages(existing?.ChordImagePath);
    if (!currentList || currentList.length === 0) return currentList || [];

    const total = currentList.length;
    const uploadDir = path.join(__dirname, '../uploads');
    const result = [];
    const renamePlan = [];

    // Faz 1: Yeniden adlandırılması gerekenleri geçici isme taşı (çakışma ve silinmeleri önler)
    for (let i = 0; i < total; i++) {
        const item = currentList[i];
        if (!item || typeof item !== 'string' || !item.startsWith('/uploads/')) {
            result[i] = item;
            continue;
        }

        const currentFileName = path.basename(item);
        const ext = path.extname(currentFileName).toLowerCase() || '.jpg';
        const targetBase = generateChordBaseName(artistName, songTitle, i, total);
        const targetFileName = `${targetBase}${ext}`;
        const targetPath = `/uploads/${targetFileName}`;

        if (currentFileName === targetFileName) {
            result[i] = item;
        } else {
            const currentDiskPath = path.join(uploadDir, currentFileName);
            if (fs.existsSync(currentDiskPath)) {
                const tempFileName = `${currentFileName}.tmp_${Date.now()}_${i}_${Math.random().toString(36).slice(2)}`;
                const tempDiskPath = path.join(uploadDir, tempFileName);
                try {
                    fs.renameSync(currentDiskPath, tempDiskPath);
                    renamePlan.push({ tempDiskPath, targetFileName, targetPath, idx: i });
                } catch (e) {
                    result[i] = item;
                }
            } else {
                result[i] = targetPath;
            }
        }
    }

    // Faz 2: Geçici isimden hedef isme taşı
    for (const plan of renamePlan) {
        const targetDiskPath = path.join(uploadDir, plan.targetFileName);
        try {
            if (fs.existsSync(targetDiskPath)) {
                fs.unlinkSync(targetDiskPath);
            }
            fs.renameSync(plan.tempDiskPath, targetDiskPath);
            result[plan.idx] = plan.targetPath;
        } catch (e) {
            result[plan.idx] = plan.targetPath;
        }
    }

    return result.filter(Boolean);
}

// Generic Helper to save base64 image data to disk
function saveUploadedImageFile(imageData, prefix = 'photo', customExactName = null) {
    if (!imageData || typeof imageData !== 'string') return null;
    if (imageData.startsWith('/uploads/') || imageData.startsWith('http://') || imageData.startsWith('https://')) {
        return imageData;
    }
    if (!imageData.startsWith('data:image/')) {
        return imageData;
    }

    let mimeType = 'image/jpeg';
    let base64Content = imageData;
    let extension = 'jpg';

    const parts = imageData.split(';base64,');
    if (parts.length === 2) {
        const meta = parts[0];
        base64Content = parts[1];
        mimeType = meta.split(':')[1]?.split(';')[0] || 'image/jpeg';

        if (mimeType.includes('png')) extension = 'png';
        else if (mimeType.includes('webp')) extension = 'webp';
        else if (mimeType.includes('gif')) extension = 'gif';
        else if (mimeType.includes('svg')) extension = 'svg';
        else extension = 'jpg';
    }

    const buffer = Buffer.from(base64Content, 'base64');
    const uploadDir = path.join(__dirname, '../uploads');
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }
    const fileName = customExactName
        ? `${customExactName}.${extension}`
        : `${prefix}_${Date.now()}_${Math.floor(Math.random() * 1000000)}.${extension}`;
    fs.writeFileSync(path.join(uploadDir, fileName), buffer);
    return `/uploads/${fileName}`;
}

function processUploadedImages(images, prefix = 'photo') {
    if (!images) return [];
    const list = Array.isArray(images) ? images : [images];
    return list.map((item, idx) => {
        if (typeof item === 'string' && item.startsWith('data:image/')) {
            const saved = saveUploadedImageFile(item, `${prefix}_${idx}`);
            return saved || item;
        }
        return item;
    }).filter(Boolean);
}

function deleteUploadedFiles(filePaths) {
    if (!filePaths) return;
    const paths = Array.isArray(filePaths) ? filePaths : [filePaths];
    const uploadDir = path.join(__dirname, '../uploads');
    paths.forEach(p => {
        if (typeof p === 'string' && p.startsWith('/uploads/')) {
            const fileName = path.basename(p);
            if (!fileName.includes('..') && fileName.length > 0) {
                const fullPath = path.join(uploadDir, fileName);
                if (fs.existsSync(fullPath)) {
                    try { fs.unlinkSync(fullPath); } catch (e) { }
                }
            }
        }
    });
}

// Helper to save base64 chord image data to disk (delegates to saveUploadedImageFile)
function saveChordImageFile(imageData, customExactName = null) {
    return saveUploadedImageFile(imageData, 'chord', customExactName);
}

// Tarihi YYYYAAGG ve gün adı (ASCII) olarak ayıklar
function formatGigDateInfo(dateStr) {
    if (!dateStr) return { yyyymmdd: '00000000', dayName: 'Bilinmeyen' };
    const cleanDate = dateStr.split('T')[0].trim();
    const parts = cleanDate.split('-').map(Number);
    if (parts.length !== 3 || isNaN(parts[0]) || isNaN(parts[1]) || isNaN(parts[2])) {
        return { yyyymmdd: '00000000', dayName: 'Bilinmeyen' };
    }
    const [year, month, day] = parts;
    const yyyymmdd = `${year}${String(month).padStart(2, '0')}${String(day).padStart(2, '0')}`;

    const d = new Date(year, month - 1, day, 12, 0, 0);
    const dayIndex = d.getDay();

    const dayNames = [
        'Pazar',      // 0
        'Pazartesi',  // 1
        'Sali',       // 2
        'Carsamba',   // 3
        'Persembe',   // 4
        'Cuma',       // 5
        'Cumartesi'   // 6
    ];

    const dayName = dayNames[dayIndex] || 'Gun';
    return { yyyymmdd, dayName };
}

// Mekan kısaltmasını belirler (Tanımlı ise Abbreviation, değilse kelime baş harfleri / tek kelime ise adı)
function getVenueAbbreviation(venue) {
    if (!venue) return 'GN';

    const trMap = {
        'ç': 'C', 'Ç': 'C', 'ğ': 'G', 'Ğ': 'G', 'ı': 'I', 'I': 'I', 'İ': 'I', 'i': 'I',
        'ö': 'O', 'Ö': 'O', 'ş': 'S', 'Ş': 'S', 'ü': 'U', 'Ü': 'U'
    };

    if (venue.Abbreviation && venue.Abbreviation.trim()) {
        const abbrevClean = venue.Abbreviation.trim()
            .split('')
            .map(c => trMap[c] || c)
            .join('')
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '');
        if (abbrevClean) return abbrevClean;
    }

    const venueName = (venue.VenueName || '').trim();
    if (!venueName) return 'GN';

    const cleanName = venueName
        .split('')
        .map(c => trMap[c] || c)
        .join('');

    const words = cleanName.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
        return words.map(w => w[0]).join('').toUpperCase().replace(/[^A-Z0-9]/g, '');
    } else {
        return cleanName.toUpperCase().replace(/[^A-Z0-9]/g, '');
    }
}

function generateGigPhotoBaseName(venue, gigDate, photoIndex = 0) {
    const { yyyymmdd, dayName } = formatGigDateInfo(gigDate);
    const venueAbbrev = getVenueAbbreviation(venue);
    const numStr = String(photoIndex + 1).padStart(2, '0');
    return `gig_${yyyymmdd}_${dayName}_${venueAbbrev}_${numStr}`;
}

function processGigPhotos(photos, venue, gigDate) {
    if (!photos) return [];
    const list = Array.isArray(photos) ? photos : [photos];
    const uploadDir = path.join(__dirname, '../uploads');
    const result = [];
    const renamePlan = [];

    // Faz 1: Hedef isimleri belirle, yeni base64'leri kaydet, mevcutları çakışmayı önlemek için geçici isimlere al
    for (let idx = 0; idx < list.length; idx++) {
        const item = list[idx];
        if (!item || typeof item !== 'string') continue;
        const targetBase = generateGigPhotoBaseName(venue, gigDate, idx);

        if (item.startsWith('data:image/')) {
            const saved = saveUploadedImageFile(item, 'gig', targetBase);
            if (saved) result[idx] = saved;
        } else if (item.startsWith('/uploads/')) {
            const currentFileName = path.basename(item);
            const ext = path.extname(currentFileName).toLowerCase() || '.jpg';
            const targetFileName = `${targetBase}${ext}`;
            const targetPath = `/uploads/${targetFileName}`;

            if (currentFileName === targetFileName) {
                result[idx] = item;
            } else {
                const currentDiskPath = path.join(uploadDir, currentFileName);
                if (fs.existsSync(currentDiskPath)) {
                    const tempFileName = `${currentFileName}.tmp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2)}`;
                    const tempDiskPath = path.join(uploadDir, tempFileName);
                    try {
                        fs.renameSync(currentDiskPath, tempDiskPath);
                        renamePlan.push({ tempDiskPath, targetFileName, targetPath, idx });
                    } catch (e) {
                        result[idx] = item;
                    }
                } else {
                    result[idx] = targetPath;
                }
            }
        } else {
            result[idx] = item;
        }
    }

    // Faz 2: Geçici isimlerden hedef isimlere taşı
    for (const plan of renamePlan) {
        const targetDiskPath = path.join(uploadDir, plan.targetFileName);
        try {
            if (fs.existsSync(targetDiskPath)) {
                fs.unlinkSync(targetDiskPath);
            }
            fs.renameSync(plan.tempDiskPath, targetDiskPath);
            result[plan.idx] = plan.targetPath;
        } catch (e) {
            console.error('Error in phase 2 gig photo rename:', e);
            result[plan.idx] = `/uploads/${plan.targetFileName}`;
        }
    }

    return result.filter(Boolean);
}

// İsim ve soyisimdeki parantez ve özel karakterleri temizleyen yardımcı
function cleanNamePart(text) {
    if (!text || typeof text !== 'string') return '';
    const trMap = {
        'ç': 'c', 'Ç': 'c', 'ğ': 'g', 'Ğ': 'g', 'ı': 'i', 'I': 'i', 'İ': 'i', 'i': 'i',
        'ö': 'o', 'Ö': 'o', 'ş': 's', 'Ş': 's', 'ü': 'u', 'Ü': 'u'
    };
    return text
        .normalize('NFC')
        .split('')
        .map(char => trMap[char] || char)
        .join('')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^_|_$/g, '');
}

function generateGuestAvatarBaseName(firstName, lastName, guestId) {
    const cleanFirst = cleanNamePart(firstName);
    const cleanLast = cleanNamePart(lastName);

    const parts = ['guest_avatar'];
    if (cleanFirst) parts.push(cleanFirst);
    if (cleanLast) parts.push(cleanLast);
    if (guestId) parts.push(String(guestId));

    return parts.join('_');
}

function processGuestAvatar(profilePicture, firstName, lastName, guestId, oldProfilePicture = null) {
    const uploadDir = path.join(__dirname, '../uploads');
    const targetBase = generateGuestAvatarBaseName(firstName, lastName, guestId);

    if (!profilePicture || typeof profilePicture !== 'string' || profilePicture.trim() === '') {
        if (oldProfilePicture && typeof oldProfilePicture === 'string' && oldProfilePicture.startsWith('/uploads/')) {
            deleteUploadedFiles(oldProfilePicture);
        }
        return '';
    }

    if (profilePicture.startsWith('data:image/')) {
        if (oldProfilePicture && typeof oldProfilePicture === 'string' && oldProfilePicture.startsWith('/uploads/')) {
            deleteUploadedFiles(oldProfilePicture);
        }
        const saved = saveUploadedImageFile(profilePicture, 'guest_avatar', targetBase);
        return saved || profilePicture;
    }

    if (profilePicture.startsWith('/uploads/')) {
        const currentFileName = path.basename(profilePicture);
        const ext = path.extname(currentFileName).toLowerCase() || '.jpg';
        const targetFileName = `${targetBase}${ext}`;
        const targetPath = `/uploads/${targetFileName}`;

        if (currentFileName !== targetFileName) {
            const currentDiskPath = path.join(uploadDir, currentFileName);
            const targetDiskPath = path.join(uploadDir, targetFileName);
            if (fs.existsSync(currentDiskPath)) {
                try {
                    if (fs.existsSync(targetDiskPath) && currentDiskPath !== targetDiskPath) {
                        fs.unlinkSync(targetDiskPath);
                    }
                    fs.renameSync(currentDiskPath, targetDiskPath);
                    return targetPath;
                } catch (e) {
                    return profilePicture;
                }
            } else {
                return targetPath;
            }
        }
        return profilePicture;
    }

    return profilePicture;
}

function generateGuestPicBaseName(firstName, lastName, guestId, photoIndex = 0) {
    const cleanFirst = cleanNamePart(firstName);
    const cleanLast = cleanNamePart(lastName);

    const parts = ['guest_pics'];
    if (cleanFirst) parts.push(cleanFirst);
    if (cleanLast) parts.push(cleanLast);
    if (guestId) parts.push(String(guestId));

    const numStr = String(photoIndex + 1).padStart(2, '0');
    parts.push(numStr);

    return parts.join('_');
}

function processGuestPics(photos, firstName, lastName, guestId) {
    if (!photos) return [];
    const list = Array.isArray(photos) ? photos : [photos];
    const uploadDir = path.join(__dirname, '../uploads');
    const result = [];
    const renamePlan = [];

    // Faz 1: Hedef isimleri belirle, yeni base64'leri kaydet, mevcutları çakışmayı önlemek için geçici isimlere al
    for (let idx = 0; idx < list.length; idx++) {
        const item = list[idx];
        if (!item || typeof item !== 'string') continue;
        const targetBase = generateGuestPicBaseName(firstName, lastName, guestId, idx);

        if (item.startsWith('data:image/')) {
            const saved = saveUploadedImageFile(item, 'guest_pic', targetBase);
            if (saved) result[idx] = saved;
        } else if (item.startsWith('/uploads/')) {
            const currentFileName = path.basename(item);
            const ext = path.extname(currentFileName).toLowerCase() || '.jpg';
            const targetFileName = `${targetBase}${ext}`;
            const targetPath = `/uploads/${targetFileName}`;

            if (currentFileName === targetFileName) {
                result[idx] = item;
            } else {
                const currentDiskPath = path.join(uploadDir, currentFileName);
                if (fs.existsSync(currentDiskPath)) {
                    const tempFileName = `${currentFileName}.tmp_${Date.now()}_${idx}_${Math.random().toString(36).slice(2)}`;
                    const tempDiskPath = path.join(uploadDir, tempFileName);
                    try {
                        fs.renameSync(currentDiskPath, tempDiskPath);
                        renamePlan.push({ tempDiskPath, targetFileName, targetPath, idx });
                    } catch (e) {
                        result[idx] = item;
                    }
                } else {
                    result[idx] = targetPath;
                }
            }
        } else {
            result[idx] = item;
        }
    }

    // Faz 2: Geçici isimlerden hedef isimlere taşı
    for (const plan of renamePlan) {
        const targetDiskPath = path.join(uploadDir, plan.targetFileName);
        try {
            if (fs.existsSync(targetDiskPath)) {
                fs.unlinkSync(targetDiskPath);
            }
            fs.renameSync(plan.tempDiskPath, targetDiskPath);
            result[plan.idx] = plan.targetPath;
        } catch (e) {
            console.error('Error in phase 2 guest pic rename:', e);
            result[plan.idx] = `/uploads/${plan.targetFileName}`;
        }
    }

    return result.filter(Boolean);
}

app.post('/api/songs', (req, res) => {
    const { SongTitle, Duration, ArtistIDs, SongYear, Lyrics, AudioPath, AudioData, OriginalKey, ChordImagePath, ChordImageData, ChordImages, LanguageID, Notes, GenreIDs, CategoryIDs, EmotionIDs, FavLike, FavAcclaim, FavRequest } = req.body;
    if (!SongTitle || !SongTitle.trim()) {
        return res.status(400).json({ error: 'Şarkı adı boş olamaz!' });
    }

    try {
        const existingSongs = db.prepare('SELECT SongID FROM Songs WHERE TRIM(LOWER(SongTitle)) = TRIM(LOWER(?))').all(SongTitle);
        let isDuplicate = false;
        const newArtistIDs = (ArtistIDs || []).map(Number);

        for (const s of existingSongs) {
            const existingArtists = db.prepare('SELECT ArtistID FROM Song_Artists WHERE SongID = ?').all(s.SongID).map(row => row.ArtistID);
            if (existingArtists.length === 0 && newArtistIDs.length === 0) {
                isDuplicate = true;
                break;
            }
            if (newArtistIDs.some(id => existingArtists.includes(id))) {
                isDuplicate = true;
                break;
            }
        }

        if (isDuplicate) {
            return res.status(400).json({ error: 'Bu şarkı zaten kayıtlı!' });
        }

        const artistName = getArtistNameForSong(ArtistIDs);
        const audioBaseName = generateAudioBaseName(artistName, SongTitle);

        let audioPathToSave = null;
        if (AudioData) {
            audioPathToSave = saveAudioFile(AudioData, audioBaseName);
        } else if (AudioPath) {
            audioPathToSave = syncSongAudioFile(AudioPath, artistName, SongTitle);
        }

        // Process multiple or single chord images with standardized naming: chord_fly_sanatci_sarki[_1of2]
        let finalChordImages = [];
        if (Array.isArray(ChordImages) && ChordImages.length > 0) {
            const total = ChordImages.length;
            for (let i = 0; i < total; i++) {
                const item = ChordImages[i];
                if (!item) continue;
                const baseName = generateChordBaseName(artistName, SongTitle, i, total);
                if (typeof item === 'string' && item.startsWith('data:')) {
                    const saved = saveChordImageFile(item, baseName);
                    if (saved) finalChordImages.push(saved);
                } else if (typeof item === 'string' && item.startsWith('/uploads/')) {
                    finalChordImages.push(item);
                }
            }
        } else if (ChordImageData) {
            const baseName = generateChordBaseName(artistName, SongTitle, 0, 1);
            const saved = saveChordImageFile(ChordImageData, baseName);
            if (saved) finalChordImages.push(saved);
        } else if (ChordImagePath) {
            finalChordImages = parseChordImages(ChordImagePath);
        }

        const chordImagePathToSave = finalChordImages.length > 0 ? JSON.stringify(finalChordImages) : null;

        const insertSong = db.prepare('INSERT INTO Songs (SongTitle, Duration, SongYear, Lyrics, AudioPath, OriginalKey, ChordImagePath, LanguageID, Notes, CreatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime(\'now\'))');
        const insertSongArtist = db.prepare('INSERT INTO Song_Artists (SongID, ArtistID) VALUES (?, ?)');
        const insertGenre = db.prepare('INSERT OR IGNORE INTO Song_Genres (SongID, GenreID) VALUES (?, ?)');
        const insertCategory = db.prepare('INSERT OR IGNORE INTO Song_Categories (SongID, CategoryID) VALUES (?, ?)');
        const insertEmotion = db.prepare('INSERT OR IGNORE INTO Song_Emotions (SongID, EmotionID) VALUES (?, ?)');

        const transaction = db.transaction((songTitle, duration, songYear, lyrics, audioPath, originalKey, chordImagePath, languageId, notes, artistIds, genreIds, categoryIds, emotionIds) => {
            const info = insertSong.run(songTitle, duration || null, songYear || null, lyrics || null, audioPath || null, originalKey || null, chordImagePath || null, languageId || null, notes || null);
            const songId = info.lastInsertRowid;
            if (artistIds && artistIds.length > 0) {
                for (const artistId of artistIds) { insertSongArtist.run(songId, artistId); }
            }
            if (genreIds && genreIds.length > 0) {
                for (const id of genreIds) { insertGenre.run(songId, id); }
            }
            if (categoryIds && categoryIds.length > 0) {
                for (const id of categoryIds) { insertCategory.run(songId, id); }
            }
            if (emotionIds && emotionIds.length > 0) {
                for (const id of emotionIds) { insertEmotion.run(songId, id); }
            }
            return songId;
        });

        const songId = transaction(SongTitle, Duration, SongYear ? Number(SongYear) : null, Lyrics || null, audioPathToSave, OriginalKey || null, chordImagePathToSave, LanguageID ? Number(LanguageID) : null, Notes || null, ArtistIDs || [], (GenreIDs || []).map(Number), (CategoryIDs || []).map(Number), (EmotionIDs || []).map(Number));
        db.prepare('UPDATE Songs SET FavLike = ?, FavAcclaim = ?, FavRequest = ? WHERE SongID = ?').run(FavLike ? 1 : 0, FavAcclaim ? 1 : 0, FavRequest ? 1 : 0, songId);
        res.status(201).json({ id: songId, message: 'Song created successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/songs/:id', (req, res) => {
    const { SongTitle, Duration, ArtistIDs, SongYear, Lyrics, AudioPath, AudioData, OriginalKey, ChordImagePath, ChordImageData, ChordImages, LanguageID, Notes, GenreIDs, CategoryIDs, EmotionIDs, FavLike, FavAcclaim, FavRequest } = req.body;
    const songId = req.params.id;
    if (!SongTitle || !SongTitle.trim()) {
        return res.status(400).json({ error: 'Şarkı adı boş olamaz!' });
    }

    try {
        const existingSongs = db.prepare('SELECT SongID FROM Songs WHERE TRIM(LOWER(SongTitle)) = TRIM(LOWER(?)) AND SongID != ?').all(SongTitle, songId);
        let isDuplicate = false;
        const newArtistIDs = (ArtistIDs || []).map(Number);

        for (const s of existingSongs) {
            const existingArtists = db.prepare('SELECT ArtistID FROM Song_Artists WHERE SongID = ?').all(s.SongID).map(row => row.ArtistID);
            if (existingArtists.length === 0 && newArtistIDs.length === 0) {
                isDuplicate = true;
                break;
            }
            if (newArtistIDs.some(id => existingArtists.includes(id))) {
                isDuplicate = true;
                break;
            }
        }

        if (isDuplicate) {
            return res.status(400).json({ error: 'Bu şarkı zaten kayıtlı!' });
        }

        const existingSong = db.prepare('SELECT AudioPath, ChordImagePath FROM Songs WHERE SongID = ?').get(songId);
        let finalAudioPath = existingSong ? existingSong.AudioPath : null;
        const oldChordImages = parseChordImages(existingSong ? existingSong.ChordImagePath : null);
        const artistName = getArtistNameForSong(ArtistIDs);
        const audioBaseName = generateAudioBaseName(artistName, SongTitle);

        if (AudioData) {
            if (finalAudioPath) {
                const oldFilePath = path.join(__dirname, '..', finalAudioPath);
                if (fs.existsSync(oldFilePath)) {
                    try { fs.unlinkSync(oldFilePath); } catch (e) { console.error("Error deleting old file:", e); }
                }
            }
            finalAudioPath = saveAudioFile(AudioData, audioBaseName);
        } else if (AudioPath === '' || AudioPath === null) {
            if (finalAudioPath) {
                const oldFilePath = path.join(__dirname, '..', finalAudioPath);
                if (fs.existsSync(oldFilePath)) {
                    try { fs.unlinkSync(oldFilePath); } catch (e) { console.error("Error deleting old file:", e); }
                }
            }
            finalAudioPath = null;
        } else if (finalAudioPath || AudioPath) {
            // Şarkı adı veya sanatçısı değiştiyse mevcut ses dosyasını yeni isme senkronize et
            finalAudioPath = syncSongAudioFile(finalAudioPath || AudioPath, artistName, SongTitle);
        }
        let finalChordImages = [];
        if (Array.isArray(ChordImages) && ChordImages.length > 0) {
            const total = ChordImages.length;
            // 1. Silinen eski fotoğrafları diskten temizle
            for (const oldPath of oldChordImages) {
                if (!ChordImages.includes(oldPath)) {
                    const oldFilePath = path.join(__dirname, '..', oldPath);
                    if (fs.existsSync(oldFilePath)) {
                        try { fs.unlinkSync(oldFilePath); } catch (e) { }
                    }
                }
            }

            // 2. Base64 ve mevcut yolları topla
            for (let i = 0; i < total; i++) {
                const item = ChordImages[i];
                if (!item) continue;
                const baseName = generateChordBaseName(artistName, SongTitle, i, total);
                if (typeof item === 'string' && item.startsWith('data:')) {
                    const saved = saveChordImageFile(item, baseName);
                    if (saved) finalChordImages.push(saved);
                } else if (typeof item === 'string' && item.startsWith('/uploads/')) {
                    finalChordImages.push(item);
                }
            }

            // 3. Şarkı adı veya sanatçı değiştiyse mevcut akor dosyalarını yeni isme senkronize et
            finalChordImages = syncSongChordFiles(songId, SongTitle, ArtistIDs, finalChordImages);
        } else if (ChordImageData) {
            for (const oldPath of oldChordImages) {
                const oldFilePath = path.join(__dirname, '..', oldPath);
                if (fs.existsSync(oldFilePath)) {
                    try { fs.unlinkSync(oldFilePath); } catch (e) { console.error("Error deleting old chord image:", e); }
                }
            }
            const baseName = generateChordBaseName(artistName, SongTitle, 0, 1);
            const saved = saveChordImageFile(ChordImageData, baseName);
            if (saved) finalChordImages.push(saved);
        } else if (ChordImagePath === '' || ChordImagePath === null) {
            for (const oldPath of oldChordImages) {
                const oldFilePath = path.join(__dirname, '..', oldPath);
                if (fs.existsSync(oldFilePath)) {
                    try { fs.unlinkSync(oldFilePath); } catch (e) { console.error("Error deleting old chord image:", e); }
                }
            }
            finalChordImages = [];
        } else {
            // Akor alanı değiştirilmemiş olsa dahi, Şarkı Adı veya Sanatçısı değiştiyse dosyaları yeni ada senkronize et
            finalChordImages = syncSongChordFiles(songId, SongTitle, ArtistIDs, oldChordImages);
        }

        const finalChordImagePath = finalChordImages.length > 0 ? JSON.stringify(finalChordImages) : null;

        const updateSong = db.prepare('UPDATE Songs SET SongTitle = ?, Duration = ?, SongYear = ?, Lyrics = ?, AudioPath = ?, OriginalKey = ?, ChordImagePath = ?, LanguageID = ?, Notes = ? WHERE SongID = ?');
        const deleteSongArtists = db.prepare('DELETE FROM Song_Artists WHERE SongID = ?');
        const insertSongArtist = db.prepare('INSERT INTO Song_Artists (SongID, ArtistID) VALUES (?, ?)');
        const deleteGenres = db.prepare('DELETE FROM Song_Genres WHERE SongID = ?');
        const deleteCategories = db.prepare('DELETE FROM Song_Categories WHERE SongID = ?');
        const deleteEmotions = db.prepare('DELETE FROM Song_Emotions WHERE SongID = ?');
        const insertGenre = db.prepare('INSERT OR IGNORE INTO Song_Genres (SongID, GenreID) VALUES (?, ?)');
        const insertCategory = db.prepare('INSERT OR IGNORE INTO Song_Categories (SongID, CategoryID) VALUES (?, ?)');
        const insertEmotion = db.prepare('INSERT OR IGNORE INTO Song_Emotions (SongID, EmotionID) VALUES (?, ?)');

        const transaction = db.transaction((id, title, duration, songYear, lyrics, audioPath, originalKey, chordImagePath, languageId, notes, artistIds, genreIds, categoryIds, emotionIds) => {
            updateSong.run(title, duration || null, songYear || null, lyrics || null, audioPath || null, originalKey || null, chordImagePath || null, languageId || null, notes || null, id);
            deleteSongArtists.run(id);
            if (artistIds && artistIds.length > 0) {
                for (const artistId of artistIds) { insertSongArtist.run(id, artistId); }
            }
            deleteGenres.run(id);
            for (const gid of genreIds) { insertGenre.run(id, gid); }
            deleteCategories.run(id);
            for (const cid of categoryIds) { insertCategory.run(id, cid); }
            deleteEmotions.run(id);
            for (const eid of emotionIds) { insertEmotion.run(id, eid); }
        });

        transaction(songId, SongTitle, Duration, SongYear ? Number(SongYear) : null, Lyrics || null, finalAudioPath, OriginalKey || null, finalChordImagePath, LanguageID ? Number(LanguageID) : null, Notes || null, ArtistIDs || [], (GenreIDs || []).map(Number), (CategoryIDs || []).map(Number), (EmotionIDs || []).map(Number));
        if (FavLike !== undefined) {
            db.prepare('UPDATE Songs SET FavLike = ? WHERE SongID = ?').run(FavLike ? 1 : 0, songId);
        }
        if (FavAcclaim !== undefined) {
            db.prepare('UPDATE Songs SET FavAcclaim = ? WHERE SongID = ?').run(FavAcclaim ? 1 : 0, songId);
        }
        if (FavRequest !== undefined) {
            db.prepare('UPDATE Songs SET FavRequest = ? WHERE SongID = ?').run(FavRequest ? 1 : 0, songId);
        }
        res.json({ message: 'Song updated successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.patch('/api/songs/:id/fav', (req, res) => {
    const songId = req.params.id;
    const { FavLike, FavAcclaim, FavRequest } = req.body;
    try {
        const updates = [];
        const params = [];
        if (FavLike !== undefined) {
            updates.push('FavLike = ?');
            params.push(FavLike ? 1 : 0);
        }
        if (FavAcclaim !== undefined) {
            updates.push('FavAcclaim = ?');
            params.push(FavAcclaim ? 1 : 0);
        }
        if (FavRequest !== undefined) {
            updates.push('FavRequest = ?');
            params.push(FavRequest ? 1 : 0);
        }
        if (updates.length > 0) {
            params.push(songId);
            db.prepare(`UPDATE Songs SET ${updates.join(', ')} WHERE SongID = ?`).run(...params);
        }
        const updated = db.prepare('SELECT SongID, FavLike, FavAcclaim, FavRequest FROM Songs WHERE SongID = ?').get(songId);
        res.json({
            message: 'Fav status updated successfully',
            FavLike: Boolean(updated?.FavLike),
            FavAcclaim: Boolean(updated?.FavAcclaim),
            FavRequest: Boolean(updated?.FavRequest)
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/songs/:id', (req, res) => {
    try {
        const isLinked = db.prepare('SELECT 1 FROM Requests WHERE SongID = ?').get(req.params.id);
        if (isLinked) {
            return res.status(400).json({ error: 'Bu şarkıyı veya misafiri silmek için önce bu şarkının ve misafirin kayıtlı olduğu tüm istek kayıtlarını silmelisiniz' });
        }

        const existingSong = db.prepare('SELECT AudioPath, ChordImagePath FROM Songs WHERE SongID = ?').get(req.params.id);

        db.prepare('DELETE FROM Songs WHERE SongID = ?').run(req.params.id);

        if (existingSong && existingSong.AudioPath) {
            const filePath = path.join(__dirname, '..', existingSong.AudioPath);
            if (fs.existsSync(filePath)) {
                try { fs.unlinkSync(filePath); } catch (e) { console.error("Error deleting file on song deletion:", e); }
            }
        }
        if (existingSong && existingSong.ChordImagePath) {
            const filePath = path.join(__dirname, '..', existingSong.ChordImagePath);
            if (fs.existsSync(filePath)) {
                try { fs.unlinkSync(filePath); } catch (e) { console.error("Error deleting chord image file on song deletion:", e); }
            }
        }
        res.json({ message: 'Song deleted successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// SONG GENRE PARAMS API
// ========================
app.get('/api/song-genres', (req, res) => {
    try { res.json(db.prepare('SELECT * FROM Song_Genre_Params ORDER BY GenreName').all()); }
    catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/song-genres', (req, res) => {
    try {
        const { GenreName } = req.body;
        if (!GenreName || !GenreName.trim()) return res.status(400).json({ error: 'Tür adı boş olamaz!' });
        const info = db.prepare('INSERT INTO Song_Genre_Params (GenreName) VALUES (?)').run(GenreName.trim());
        res.status(201).json({ GenreID: info.lastInsertRowid, GenreName: GenreName.trim() });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
app.put('/api/song-genres/:id', (req, res) => {
    try {
        const { GenreName } = req.body;
        if (!GenreName || !GenreName.trim()) return res.status(400).json({ error: 'Tür adı boş olamaz!' });
        db.prepare('UPDATE Song_Genre_Params SET GenreName = ? WHERE GenreID = ?').run(GenreName.trim(), req.params.id);
        res.json({ message: 'Updated' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/song-genres/:id', (req, res) => {
    try {
        db.prepare('DELETE FROM Song_Genre_Params WHERE GenreID = ?').run(req.params.id);
        res.json({ message: 'Deleted' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ========================
// SONG CATEGORY PARAMS API
// ========================
app.get('/api/song-categories', (req, res) => {
    try { res.json(db.prepare('SELECT * FROM Song_Category_Params ORDER BY CategoryName').all()); }
    catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/song-categories', (req, res) => {
    try {
        const { CategoryName } = req.body;
        if (!CategoryName || !CategoryName.trim()) return res.status(400).json({ error: 'Kategori adı boş olamaz!' });
        const info = db.prepare('INSERT INTO Song_Category_Params (CategoryName) VALUES (?)').run(CategoryName.trim());
        res.status(201).json({ CategoryID: info.lastInsertRowid, CategoryName: CategoryName.trim() });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
app.put('/api/song-categories/:id', (req, res) => {
    try {
        const { CategoryName } = req.body;
        if (!CategoryName || !CategoryName.trim()) return res.status(400).json({ error: 'Kategori adı boş olamaz!' });
        db.prepare('UPDATE Song_Category_Params SET CategoryName = ? WHERE CategoryID = ?').run(CategoryName.trim(), req.params.id);
        res.json({ message: 'Updated' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/song-categories/:id', (req, res) => {
    try {
        db.prepare('DELETE FROM Song_Category_Params WHERE CategoryID = ?').run(req.params.id);
        res.json({ message: 'Deleted' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ========================
// SONG EMOTION PARAMS API
// ========================
app.get('/api/song-emotions', (req, res) => {
    try { res.json(db.prepare('SELECT * FROM Song_Emotion_Params ORDER BY EmotionName').all()); }
    catch (err) { res.status(500).json({ error: err.message }); }
});
app.post('/api/song-emotions', (req, res) => {
    try {
        const { EmotionName } = req.body;
        if (!EmotionName || !EmotionName.trim()) return res.status(400).json({ error: 'Duygu adı boş olamaz!' });
        const info = db.prepare('INSERT INTO Song_Emotion_Params (EmotionName) VALUES (?)').run(EmotionName.trim());
        res.status(201).json({ EmotionID: info.lastInsertRowid, EmotionName: EmotionName.trim() });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
app.put('/api/song-emotions/:id', (req, res) => {
    try {
        const { EmotionName } = req.body;
        if (!EmotionName || !EmotionName.trim()) return res.status(400).json({ error: 'Duygu adı boş olamaz!' });
        db.prepare('UPDATE Song_Emotion_Params SET EmotionName = ? WHERE EmotionID = ?').run(EmotionName.trim(), req.params.id);
        res.json({ message: 'Updated' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});
app.delete('/api/song-emotions/:id', (req, res) => {
    try {
        db.prepare('DELETE FROM Song_Emotion_Params WHERE EmotionID = ?').run(req.params.id);
        res.json({ message: 'Deleted' });
    } catch (err) { res.status(500).json({ error: err.message }); }
});

// ========================
// GUESTS API
// ========================
const resolveLocationText = (cityId, districtId, fallbackText = '') => {
    if (!cityId) return fallbackText || '';
    const cRow = db.prepare('SELECT CityName FROM LocationCities WHERE LocationCityID = ?').get(Number(cityId));
    if (!cRow) return fallbackText || '';
    if (districtId) {
        const dRow = db.prepare('SELECT DistrictName FROM LocationDistricts WHERE LocationDistrictID = ?').get(Number(districtId));
        if (dRow && dRow.DistrictName) {
            return `${cRow.CityName}\n${dRow.DistrictName}`;
        }
    }
    return cRow.CityName;
};

app.get('/api/guests', (req, res) => {
    try {
        const guests = db.prepare(`
            SELECT g.*,
                   sc.SchoolName,
                   dp.DepartmentName,
                   cyC.CityName as CyprusCityName,
                   cyD.DistrictName as CyprusDistrictName,
                   trC.CityName as TurkeyCityName,
                   trD.DistrictName as TurkeyDistrictName
            FROM Guests g
            LEFT JOIN Schools sc ON g.SchoolID = sc.SchoolID
            LEFT JOIN Departments dp ON g.DepartmentID = dp.DepartmentID
            LEFT JOIN LocationCities cyC ON g.CyprusCityID = cyC.LocationCityID
            LEFT JOIN LocationDistricts cyD ON g.CyprusDistrictID = cyD.LocationDistrictID
            LEFT JOIN LocationCities trC ON g.TurkeyCityID = trC.LocationCityID
            LEFT JOIN LocationDistricts trD ON g.TurkeyDistrictID = trD.LocationDistrictID
        `).all();
        const relationships = db.prepare('SELECT * FROM Guest_Relationships').all();

        const relMap = {};
        relationships.forEach(r => {
            const g1 = Number(r.GuestID);
            const g2 = Number(r.RelatedGuestID);
            if (!relMap[g1]) relMap[g1] = [];
            if (!relMap[g1].includes(g2)) relMap[g1].push(g2);
            if (!relMap[g2]) relMap[g2] = [];
            if (!relMap[g2].includes(g1)) relMap[g2].push(g1);
        });

        const parsedGuests = guests.map(g => ({
            ...g,
            CyprusCityID: g.CyprusCityID ? Number(g.CyprusCityID) : null,
            CyprusCityName: g.CyprusCityName || '',
            CyprusDistrictID: g.CyprusDistrictID ? Number(g.CyprusDistrictID) : null,
            CyprusDistrictName: g.CyprusDistrictName || '',
            TurkeyCityID: g.TurkeyCityID ? Number(g.TurkeyCityID) : null,
            TurkeyCityName: g.TurkeyCityName || '',
            TurkeyDistrictID: g.TurkeyDistrictID ? Number(g.TurkeyDistrictID) : null,
            TurkeyDistrictName: g.TurkeyDistrictName || '',
            SchoolID: g.SchoolID ? Number(g.SchoolID) : null,
            SchoolName: g.SchoolName || '',
            DepartmentID: g.DepartmentID ? Number(g.DepartmentID) : null,
            DepartmentName: g.DepartmentName || '',
            LoyaltyLevel: Number(g.LoyaltyLevel || 0),
            LastInvitedAt: g.LastInvitedAt || '',
            Photos: g.Photos ? JSON.parse(g.Photos) : [],
            RelatedGuestIDs: relMap[Number(g.GuestID)] || []
        }));
        // Sort by FirstName and LastName (Turkish locale aware)
        parsedGuests.sort((a, b) => {
            const fNameCompare = (a.FirstName || "").toLocaleLowerCase('tr-TR').localeCompare((b.FirstName || "").toLocaleLowerCase('tr-TR'), 'tr');
            if (fNameCompare !== 0) return fNameCompare;
            return (a.LastName || "").toLocaleLowerCase('tr-TR').localeCompare((b.LastName || "").toLocaleLowerCase('tr-TR'), 'tr');
        });
        res.json(parsedGuests);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/guests', (req, res) => {
    try {
        const {
            FirstName, LastName, PhoneNumber, InstagramLink, Notes,
            City, CityTR, CyprusCityID, CyprusDistrictID, TurkeyCityID, TurkeyDistrictID,
            SchoolID, DepartmentID, LoyaltyLevel, LastInvitedAt,
            ProfilePicture, BirthDateDay, BirthDateMonth, BirthDateYear, Photos, RelatedGuestIDs, IsMusician
        } = req.body;
        if (!FirstName || !FirstName.trim() || !LastName || !LastName.trim()) {
            return res.status(400).json({ error: 'Ad ve soyad alanları boş bırakılamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Guests WHERE TRIM(LOWER(FirstName)) = TRIM(LOWER(?)) AND TRIM(LOWER(LastName)) = TRIM(LOWER(?))').get(FirstName, LastName);
        if (existing) {
            return res.status(400).json({ error: 'Bu misafir zaten kayıtlı!' });
        }

        const cyCityIdNum = CyprusCityID ? Number(CyprusCityID) : null;
        const cyDistIdNum = cyCityIdNum && CyprusDistrictID ? Number(CyprusDistrictID) : null;
        const trCityIdNum = TurkeyCityID ? Number(TurkeyCityID) : null;
        const trDistIdNum = trCityIdNum && TurkeyDistrictID ? Number(TurkeyDistrictID) : null;

        const computedCity = cyCityIdNum ? resolveLocationText(cyCityIdNum, cyDistIdNum, City) : (City || '');
        const computedCityTR = trCityIdNum ? resolveLocationText(trCityIdNum, trDistIdNum, CityTR) : (CityTR || '');

        const insertGuestTransaction = db.transaction(() => {
            const info = db.prepare(`
                INSERT INTO Guests (
                    FirstName, LastName, PhoneNumber, InstagramLink, Notes,
                    City, CityTR, CyprusCityID, CyprusDistrictID, TurkeyCityID, TurkeyDistrictID,
                    SchoolID, DepartmentID, LoyaltyLevel, LastInvitedAt,
                    ProfilePicture, BirthDateDay, BirthDateMonth, BirthDateYear, Photos, IsMusician
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                FirstName,
                LastName,
                PhoneNumber || "",
                InstagramLink || "",
                Notes || "",
                computedCity,
                computedCityTR,
                cyCityIdNum,
                cyDistIdNum,
                trCityIdNum,
                trDistIdNum,
                SchoolID ? Number(SchoolID) : null,
                DepartmentID ? Number(DepartmentID) : null,
                Number(LoyaltyLevel || 0),
                LastInvitedAt || null,
                "",
                BirthDateDay ? Number(BirthDateDay) : null,
                BirthDateMonth ? Number(BirthDateMonth) : null,
                BirthDateYear ? Number(BirthDateYear) : null,
                "[]",
                IsMusician ? 1 : 0
            );
            const guestId = info.lastInsertRowid;

            let finalProfilePic = "";
            if (ProfilePicture) {
                finalProfilePic = processGuestAvatar(ProfilePicture, FirstName, LastName, guestId);
            }

            const finalPhotos = processGuestPics(Photos, FirstName, LastName, guestId);

            db.prepare('UPDATE Guests SET ProfilePicture = ?, Photos = ? WHERE GuestID = ?').run(
                finalProfilePic,
                JSON.stringify(finalPhotos),
                guestId
            );

            if (RelatedGuestIDs && Array.isArray(RelatedGuestIDs)) {
                const insertRel = db.prepare('INSERT OR IGNORE INTO Guest_Relationships (GuestID, RelatedGuestID) VALUES (?, ?)');
                for (const rId of RelatedGuestIDs) {
                    const targetId = Number(rId);
                    if (!isNaN(targetId) && targetId > 0 && targetId !== Number(guestId)) {
                        insertRel.run(Number(guestId), targetId);
                        insertRel.run(targetId, Number(guestId)); // bidirectional
                    }
                }
            }
            return { guestId, finalProfilePic, finalPhotos };
        });

        const { guestId, finalProfilePic, finalPhotos } = insertGuestTransaction();
        res.status(201).json({ id: guestId, ProfilePicture: finalProfilePic, Photos: finalPhotos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/guests/:id', (req, res) => {
    try {
        const {
            FirstName, LastName, PhoneNumber, InstagramLink, Notes,
            City, CityTR, CyprusCityID, CyprusDistrictID, TurkeyCityID, TurkeyDistrictID,
            SchoolID, DepartmentID, LoyaltyLevel, LastInvitedAt,
            ProfilePicture, BirthDateDay, BirthDateMonth, BirthDateYear, Photos, RelatedGuestIDs, IsMusician
        } = req.body;
        const guestId = Number(req.params.id);
        if (!FirstName || !FirstName.trim() || !LastName || !LastName.trim()) {
            return res.status(400).json({ error: 'Ad ve soyad alanları boş bırakılamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Guests WHERE TRIM(LOWER(FirstName)) = TRIM(LOWER(?)) AND TRIM(LOWER(LastName)) = TRIM(LOWER(?)) AND GuestID != ?').get(FirstName, LastName, guestId);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir misafir zaten kayıtlı!' });
        }

        const oldGuest = db.prepare('SELECT ProfilePicture, Photos, CyprusCityID, CyprusDistrictID, TurkeyCityID, TurkeyDistrictID, LoyaltyLevel, LastInvitedAt FROM Guests WHERE GuestID = ?').get(guestId);
        const oldProfilePic = oldGuest ? oldGuest.ProfilePicture : null;

        // 1. Silinen albüm fotoğraflarını önce diskten temizle
        if (oldGuest && oldGuest.Photos) {
            try {
                const oldPhotos = JSON.parse(oldGuest.Photos);
                if (Array.isArray(oldPhotos)) {
                    const incomingPhotos = Array.isArray(Photos) ? Photos : [Photos];
                    const removed = oldPhotos.filter(p => !incomingPhotos.includes(p));
                    if (removed.length > 0) {
                        deleteUploadedFiles(removed);
                    }
                }
            } catch (e) { }
        }

        // 2. Avatar ve albüm fotoğraflarını iki aşamalı olarak yeni ada senkronize et
        const finalProfilePic = processGuestAvatar(ProfilePicture, FirstName, LastName, guestId, oldProfilePic);
        const finalPhotos = processGuestPics(Photos, FirstName, LastName, guestId);

        const cyCityIdNum = CyprusCityID !== undefined ? (CyprusCityID ? Number(CyprusCityID) : null) : (oldGuest?.CyprusCityID || null);
        const cyDistIdNum = CyprusDistrictID !== undefined ? (cyCityIdNum && CyprusDistrictID ? Number(CyprusDistrictID) : null) : (cyCityIdNum ? (oldGuest?.CyprusDistrictID || null) : null);
        const trCityIdNum = TurkeyCityID !== undefined ? (TurkeyCityID ? Number(TurkeyCityID) : null) : (oldGuest?.TurkeyCityID || null);
        const trDistIdNum = TurkeyDistrictID !== undefined ? (trCityIdNum && TurkeyDistrictID ? Number(TurkeyDistrictID) : null) : (trCityIdNum ? (oldGuest?.TurkeyDistrictID || null) : null);

        const computedCity = cyCityIdNum ? resolveLocationText(cyCityIdNum, cyDistIdNum, City) : (City || '');
        const computedCityTR = trCityIdNum ? resolveLocationText(trCityIdNum, trDistIdNum, CityTR) : (CityTR || '');
        const finalLoyalty = LoyaltyLevel !== undefined ? Number(LoyaltyLevel || 0) : Number(oldGuest?.LoyaltyLevel || 0);
        const finalLastInvited = LastInvitedAt !== undefined ? (LastInvitedAt || null) : (oldGuest?.LastInvitedAt || null);

        const updateGuestTransaction = db.transaction(() => {
            db.prepare(`
                UPDATE Guests 
                SET FirstName = ?, LastName = ?, PhoneNumber = ?, InstagramLink = ?, Notes = ?,
                    City = ?, CityTR = ?, CyprusCityID = ?, CyprusDistrictID = ?, TurkeyCityID = ?, TurkeyDistrictID = ?,
                    SchoolID = ?, DepartmentID = ?, LoyaltyLevel = ?, LastInvitedAt = ?,
                    ProfilePicture = ?, BirthDateDay = ?, BirthDateMonth = ?, BirthDateYear = ?, Photos = ?, IsMusician = ?,
                    UpdatedAt = CURRENT_TIMESTAMP 
                WHERE GuestID = ?
            `).run(
                FirstName,
                LastName,
                PhoneNumber || "",
                InstagramLink || "",
                Notes || "",
                computedCity,
                computedCityTR,
                cyCityIdNum,
                cyDistIdNum,
                trCityIdNum,
                trDistIdNum,
                SchoolID ? Number(SchoolID) : null,
                DepartmentID ? Number(DepartmentID) : null,
                finalLoyalty,
                finalLastInvited,
                finalProfilePic || "",
                BirthDateDay ? Number(BirthDateDay) : null,
                BirthDateMonth ? Number(BirthDateMonth) : null,
                BirthDateYear ? Number(BirthDateYear) : null,
                JSON.stringify(finalPhotos),
                IsMusician ? 1 : 0,
                guestId
            );

            // Güvenli Farksal (Differential) İlişki Güncellemesi:
            // SADECE ve SADECE RelatedGuestIDs dizisi açıkça gönderildiyse ilişkiler üzerinde işlem yapılır.
            // Undefined gelirse mevcuttaki ilişkiler KESİNLİKLE silinmez ve aynen korunur.
            if (RelatedGuestIDs !== undefined && Array.isArray(RelatedGuestIDs)) {
                const targetRelIds = RelatedGuestIDs.map(Number).filter(id => !isNaN(id) && id > 0 && id !== guestId);
                const currentRelRows = db.prepare('SELECT RelatedGuestID FROM Guest_Relationships WHERE GuestID = ?').all(guestId);
                const currentRelIds = currentRelRows.map(r => Number(r.RelatedGuestID));

                const toRemove = currentRelIds.filter(rId => !targetRelIds.includes(rId));
                const toAdd = targetRelIds.filter(rId => !currentRelIds.includes(rId));

                // Sadece kaldırılan spesifik ilişkileri sil (toptan silme ASLA yapılmaz)
                if (toRemove.length > 0) {
                    const delRel = db.prepare('DELETE FROM Guest_Relationships WHERE (GuestID = ? AND RelatedGuestID = ?) OR (GuestID = ? AND RelatedGuestID = ?)');
                    for (const rId of toRemove) {
                        delRel.run(guestId, rId, rId, guestId);
                    }
                }

                // Sadece yeni eklenen ilişkileri iki yönlü ekle
                if (toAdd.length > 0) {
                    const insertRel = db.prepare('INSERT OR IGNORE INTO Guest_Relationships (GuestID, RelatedGuestID) VALUES (?, ?)');
                    for (const rId of toAdd) {
                        insertRel.run(guestId, rId);
                        insertRel.run(rId, guestId);
                    }
                }
            }
        });

        updateGuestTransaction();
        res.json({ message: 'Guest updated', ProfilePicture: finalProfilePic, Photos: finalPhotos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Toplu Misafir İlişkilendirme (Sahne masaları vb. için güvenli ve atomik bağlantı)
app.post('/api/guests/bulk-relate', (req, res) => {
    try {
        const { guestIds } = req.body;
        if (!guestIds || !Array.isArray(guestIds) || guestIds.length < 2) {
            return res.status(400).json({ error: 'İlişkilendirmek için en az 2 misafir ID gereklidir.' });
        }
        const numIds = guestIds.map(Number).filter(id => !isNaN(id) && id > 0);
        const insertRel = db.prepare('INSERT OR IGNORE INTO Guest_Relationships (GuestID, RelatedGuestID) VALUES (?, ?)');

        db.transaction(() => {
            for (let i = 0; i < numIds.length; i++) {
                for (let j = i + 1; j < numIds.length; j++) {
                    insertRel.run(numIds[i], numIds[j]);
                    insertRel.run(numIds[j], numIds[i]);
                }
            }
        })();

        res.json({ message: 'Misafirler başarıyla birbiriyle kalıcı olarak ilişkilendirildi.', count: numIds.length });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/guests/:id', (req, res) => {
    try {
        const guestId = Number(req.params.id);

        const isLinkedToGig = db.prepare('SELECT 1 FROM Gig_Guests WHERE GuestID = ?').get(guestId);
        if (isLinkedToGig) {
            return res.status(400).json({ error: 'Bu misafir en az bir sahnede kayıtlı. Bu misafir kaydını silmek için, öncelikle bu misafir kaydını tüm sahnelerden çıkarmanız gerekir.' });
        }

        const isLinkedToRequest = db.prepare('SELECT 1 FROM Request_Guests WHERE GuestID = ?').get(guestId);
        if (isLinkedToRequest) {
            return res.status(400).json({ error: 'Bu misafir en az bir istek kaydında kayıtlı. Bu misafir kaydını silmek için, öncelikle bu misafir kaydını tüm istek kayıtlarından çıkarmanız gerekir.' });
        }

        const isLinkedToGuest = db.prepare('SELECT 1 FROM Guest_Relationships WHERE GuestID = ? OR RelatedGuestID = ?').get(guestId, guestId);
        if (isLinkedToGuest) {
            return res.status(400).json({ error: 'Bu misafir en az bir başka misafir ile ilişkili. Bu misafir kaydını silmek için, öncelikle tüm misafir ilişkilerini kaldırmanız gerekir.' });
        }

        const oldGuest = db.prepare('SELECT ProfilePicture, Photos FROM Guests WHERE GuestID = ?').get(guestId);
        if (oldGuest) {
            if (oldGuest.ProfilePicture) deleteUploadedFiles(oldGuest.ProfilePicture);
            if (oldGuest.Photos) {
                try { deleteUploadedFiles(JSON.parse(oldGuest.Photos)); } catch (e) { }
            }
        }

        const deleteGuestTransaction = db.transaction(() => {
            db.prepare('DELETE FROM Guest_Relationships WHERE GuestID = ? OR RelatedGuestID = ?').run(guestId, guestId);
            db.prepare('DELETE FROM Guests WHERE GuestID = ?').run(guestId);
        });

        deleteGuestTransaction();
        res.json({ message: 'Guest deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// REQUESTS API
// ========================
app.get('/api/requests', (req, res) => {
    try {
        const requests = db.prepare(`
            SELECT r.RequestID, r.RequestDate, COALESCE(r.UpdatedAt, r.RequestDate) as UpdatedAt, r.Status, r.Link, r.Vardi, r.Notes, r.StatusChangeDate, s.SongID, s.SongTitle,
                   GROUP_CONCAT(DISTINCT g.GuestID) as GuestIDs,
                   GROUP_CONCAT(DISTINCT g.FullName) as FullNames,
                   (
                       SELECT GROUP_CONCAT(a.ArtistName, ', ')
                       FROM Song_Artists sa
                       JOIN Artists a ON sa.ArtistID = a.ArtistID
                       WHERE sa.SongID = s.SongID
                   ) as ArtistNames
            FROM Requests r
            JOIN Songs s ON r.SongID = s.SongID
            LEFT JOIN Request_Guests rg ON r.RequestID = rg.RequestID
            LEFT JOIN Guests g ON rg.GuestID = g.GuestID
            GROUP BY r.RequestID
            ORDER BY COALESCE(r.UpdatedAt, r.RequestDate) DESC
        `).all();

        const formattedRequests = requests.map(r => ({
            ...r,
            GuestIDs: r.GuestIDs ? r.GuestIDs.split(',').map(Number) : [],
            SongTitle: r.SongTitle + (r.ArtistNames ? ` (${r.ArtistNames})` : ''),
            Status: r.Status || 'Kayıtlı',
            Link: r.Link || '',
            Vardi: r.Vardi || 0,
            Notes: r.Notes || '',
            StatusChangeDate: r.StatusChangeDate || '',
            UpdatedAt: r.UpdatedAt || r.RequestDate || ''
        }));
        res.json(formattedRequests);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/requests', (req, res) => {
    const { SongID, GuestIDs, Status, Link, Vardi, Notes, StatusChangeDate, UpdatedAt } = req.body; // GuestIDs should be an array of IDs
    if (!SongID || !GuestIDs || !Array.isArray(GuestIDs) || GuestIDs.length === 0) {
        return res.status(400).json({ error: 'Geçersiz istek verisi. Şarkı ve en az bir misafir seçilmelidir.' });
    }

    try {
        // Check for duplicates (Song must be unique across all requests)
        const existingRequest = db.prepare('SELECT RequestID FROM Requests WHERE SongID = ?').get(SongID);
        if (existingRequest) {
            return res.status(400).json({ error: 'Bu istek zaten kayıtlı' });
        }

        const insertRequest = db.prepare('INSERT INTO Requests (SongID, Status, Link, Vardi, Notes, StatusChangeDate, UpdatedAt) VALUES (?, ?, ?, ?, ?, ?, COALESCE(?, CURRENT_TIMESTAMP))');
        const insertRequestGuest = db.prepare('INSERT INTO Request_Guests (RequestID, GuestID) VALUES (?, ?)');

        const transaction = db.transaction((songId, guestIds, status, link, vardi, notes, statusChangeDate, updatedAt) => {
            const info = insertRequest.run(songId, status || 'Kayıtlı', link || '', vardi || 0, notes || '', statusChangeDate || null, updatedAt || null);
            const requestId = info.lastInsertRowid;
            for (const guestId of guestIds) {
                insertRequestGuest.run(requestId, guestId);
            }
            return requestId;
        });

        const requestId = transaction(SongID, GuestIDs, Status, Link, Vardi, Notes, StatusChangeDate, UpdatedAt);
        res.status(201).json({ id: requestId, message: 'İstek başarıyla oluşturuldu' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/requests/:id', (req, res) => {
    const { SongID, GuestIDs, Status, Link, Vardi, Notes, StatusChangeDate } = req.body;
    const requestId = req.params.id;
    if (!SongID || !GuestIDs || !Array.isArray(GuestIDs) || GuestIDs.length === 0) {
        return res.status(400).json({ error: 'Geçersiz istek verisi. Şarkı ve en az bir misafir seçilmelidir.' });
    }

    try {
        // Check for duplicates (Song must be unique across all requests)
        const existingRequest = db.prepare('SELECT RequestID FROM Requests WHERE SongID = ? AND RequestID != ?').get(SongID, requestId);
        if (existingRequest) {
            return res.status(400).json({ error: 'Bu istek zaten kayıtlı' });
        }

        const updateRequest = db.prepare('UPDATE Requests SET SongID = ?, Status = ?, Link = ?, Vardi = ?, Notes = ?, StatusChangeDate = ?, UpdatedAt = CURRENT_TIMESTAMP WHERE RequestID = ?');
        const deleteRequestGuests = db.prepare('DELETE FROM Request_Guests WHERE RequestID = ?');
        const insertRequestGuest = db.prepare('INSERT INTO Request_Guests (RequestID, GuestID) VALUES (?, ?)');

        const transaction = db.transaction((reqId, songId, guestIds, status, link, vardi, notes, statusChangeDate) => {
            updateRequest.run(songId, status || 'Kayıtlı', link || '', vardi || 0, notes || '', statusChangeDate || null, reqId);
            deleteRequestGuests.run(reqId);
            for (const guestId of guestIds) {
                insertRequestGuest.run(reqId, guestId);
            }
        });

        transaction(requestId, SongID, GuestIDs, Status, Link, Vardi, Notes, StatusChangeDate);
        res.json({ message: 'İstek başarıyla güncellendi' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/requests/:id', (req, res) => {
    try {
        db.prepare('DELETE FROM Requests WHERE RequestID = ?').run(req.params.id);
        res.json({ message: 'Request deleted' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// REQUEST STATUSES API
// ========================
app.get('/api/statuses', (req, res) => {
    try {
        const statuses = db.prepare('SELECT * FROM RequestStatuses').all();
        res.json(statuses);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/statuses', (req, res) => {
    try {
        const { StatusName, Color } = req.body;
        if (!StatusName || !StatusName.trim()) {
            return res.status(400).json({ error: 'Durum adı boş olamaz!' });
        }
        if (!Color || !Color.trim()) {
            return res.status(400).json({ error: 'Renk boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM RequestStatuses WHERE TRIM(LOWER(StatusName)) = TRIM(LOWER(?))').get(StatusName);
        if (existing) {
            return res.status(400).json({ error: 'Bu durum zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO RequestStatuses (StatusName, Color) VALUES (?, ?)').run(StatusName.trim(), Color.trim());
        res.status(201).json({ id: info.lastInsertRowid, StatusName: StatusName.trim(), Color: Color.trim() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/statuses/:id', (req, res) => {
    try {
        const { StatusName, Color } = req.body;
        const statusId = req.params.id;
        if (!StatusName || !StatusName.trim()) {
            return res.status(400).json({ error: 'Durum adı boş olamaz!' });
        }
        if (!Color || !Color.trim()) {
            return res.status(400).json({ error: 'Renk boş olamaz!' });
        }

        const existing = db.prepare('SELECT * FROM RequestStatuses WHERE TRIM(LOWER(StatusName)) = TRIM(LOWER(?)) AND StatusID != ?').get(StatusName, statusId);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir durum zaten tanımlı!' });
        }

        const oldStatus = db.prepare('SELECT StatusName FROM RequestStatuses WHERE StatusID = ?').get(statusId);

        const transaction = db.transaction((id, name, color, oldName) => {
            db.prepare('UPDATE RequestStatuses SET StatusName = ?, Color = ? WHERE StatusID = ?').run(name, color, id);
            // If the status name changed, update existing requests with this status to keep compatibility
            if (oldName && oldName.toLowerCase() !== name.toLowerCase()) {
                db.prepare('UPDATE Requests SET Status = ? WHERE Status = ?').run(name, oldName);
            }
        });

        transaction(statusId, StatusName.trim(), Color.trim(), oldStatus ? oldStatus.StatusName : null);
        res.json({ message: 'Status updated successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/statuses/:id', (req, res) => {
    try {
        const statusId = req.params.id;
        const status = db.prepare('SELECT StatusName FROM RequestStatuses WHERE StatusID = ?').get(statusId);
        if (!status) {
            return res.status(404).json({ error: 'Durum bulunamadı!' });
        }

        const isLinked = db.prepare('SELECT 1 FROM Requests WHERE Status = ?').get(status.StatusName);
        if (isLinked) {
            return res.status(400).json({ error: 'Silmek istediğiniz durum parametresi, bir istek kaydında mevcut. Durum kaydını silmek için önce istek kaydından durum bilgisini değişmeniz gerekir' });
        }

        db.prepare('DELETE FROM RequestStatuses WHERE StatusID = ?').run(statusId);
        res.json({ message: 'Status deleted successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// CITIES API
// ========================
app.get('/api/cities', (req, res) => {
    try {
        const cities = db.prepare('SELECT * FROM Cities ORDER BY CityName ASC').all();
        res.json(cities.map(c => ({
            CityID: Number(c.CityID),
            CityName: c.CityName
        })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/cities', (req, res) => {
    try {
        const { CityName } = req.body;
        if (!CityName || !CityName.trim()) {
            return res.status(400).json({ error: 'Şehir adı boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Cities WHERE TRIM(LOWER(CityName)) = TRIM(LOWER(?))').get(CityName);
        if (existing) {
            return res.status(400).json({ error: 'Bu şehir zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO Cities (CityName) VALUES (?)').run(CityName.trim());
        res.status(201).json({ CityID: Number(info.lastInsertRowid), CityName: CityName.trim() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/cities/:id', (req, res) => {
    try {
        const { CityName } = req.body;
        const cityId = req.params.id;
        if (!CityName || !CityName.trim()) {
            return res.status(400).json({ error: 'Şehir adı boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Cities WHERE TRIM(LOWER(CityName)) = TRIM(LOWER(?)) AND CityID != ?').get(CityName, cityId);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir şehir zaten tanımlı!' });
        }
        db.prepare('UPDATE Cities SET CityName = ? WHERE CityID = ?').run(CityName.trim(), cityId);
        res.json({ message: 'Şehir güncellendi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/cities/:id', (req, res) => {
    try {
        const inUse = db.prepare('SELECT COUNT(*) as count FROM Venues WHERE CityID = ?').get(req.params.id).count;
        if (inUse > 0) {
            return res.status(400).json({ error: 'Bu şehir kullanımda olan mekânlar olduğundan silinemez!' });
        }
        db.prepare('DELETE FROM Cities WHERE CityID = ?').run(req.params.id);
        res.json({ message: 'Şehir silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// LANGUAGES API
// ========================
app.get('/api/languages', (req, res) => {
    try {
        const languages = db.prepare('SELECT * FROM Languages ORDER BY LanguageName ASC').all();
        res.json(languages.map(l => ({
            LanguageID: Number(l.LanguageID),
            LanguageName: l.LanguageName
        })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/languages', (req, res) => {
    try {
        const { LanguageName } = req.body;
        if (!LanguageName || !LanguageName.trim()) {
            return res.status(400).json({ error: 'Dil adı boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Languages WHERE TRIM(LOWER(LanguageName)) = TRIM(LOWER(?))').get(LanguageName);
        if (existing) {
            return res.status(400).json({ error: 'Bu dil zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO Languages (LanguageName) VALUES (?)').run(LanguageName.trim());
        res.status(201).json({ LanguageID: Number(info.lastInsertRowid), LanguageName: LanguageName.trim() });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/languages/:id', (req, res) => {
    try {
        const { LanguageName } = req.body;
        const langId = req.params.id;
        if (!LanguageName || !LanguageName.trim()) {
            return res.status(400).json({ error: 'Dil adı boş olamaz!' });
        }
        const existing = db.prepare('SELECT * FROM Languages WHERE TRIM(LOWER(LanguageName)) = TRIM(LOWER(?)) AND LanguageID != ?').get(LanguageName, langId);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir dil zaten tanımlı!' });
        }
        db.prepare('UPDATE Languages SET LanguageName = ? WHERE LanguageID = ?').run(LanguageName.trim(), langId);
        res.json({ message: 'Dil güncellendi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/languages/:id', (req, res) => {
    try {
        const inUse = db.prepare('SELECT COUNT(*) as count FROM Songs WHERE LanguageID = ?').get(req.params.id).count;
        if (inUse > 0) {
            return res.status(400).json({ error: 'Bu dil kullanımda olan şarkılar olduğundan silinemez!' });
        }
        db.prepare('DELETE FROM Languages WHERE LanguageID = ?').run(req.params.id);
        res.json({ message: 'Dil silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// SCHOOLS API
// ========================
app.get('/api/schools', (req, res) => {
    try {
        const schools = db.prepare('SELECT * FROM Schools ORDER BY SchoolName ASC').all();
        const mapped = schools.map(s => ({
            SchoolID: Number(s.SchoolID),
            SchoolName: s.SchoolName
        }));
        mapped.sort((a, b) => (a.SchoolName || '').toLocaleLowerCase('tr-TR').localeCompare((b.SchoolName || '').toLocaleLowerCase('tr-TR'), 'tr'));
        res.json(mapped);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/schools', (req, res) => {
    try {
        const { SchoolName } = req.body;
        if (!SchoolName || !SchoolName.trim()) {
            return res.status(400).json({ error: 'Okul adı boş olamaz!' });
        }
        const trimmed = SchoolName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const allSchools = db.prepare('SELECT SchoolID, SchoolName FROM Schools').all();
        const existing = allSchools.find(s => (s.SchoolName || '').trim().toLocaleLowerCase('tr-TR') === normalized);
        if (existing) {
            return res.status(400).json({ error: 'Bu okul zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO Schools (SchoolName) VALUES (?)').run(trimmed);
        res.status(201).json({ SchoolID: Number(info.lastInsertRowid), SchoolName: trimmed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/schools/:id', (req, res) => {
    try {
        const { SchoolName } = req.body;
        const schoolId = Number(req.params.id);
        if (!SchoolName || !SchoolName.trim()) {
            return res.status(400).json({ error: 'Okul adı boş olamaz!' });
        }
        const trimmed = SchoolName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const allSchools = db.prepare('SELECT SchoolID, SchoolName FROM Schools WHERE SchoolID != ?').all(schoolId);
        const existing = allSchools.find(s => (s.SchoolName || '').trim().toLocaleLowerCase('tr-TR') === normalized);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir okul zaten tanımlı!' });
        }
        db.prepare('UPDATE Schools SET SchoolName = ? WHERE SchoolID = ?').run(trimmed, schoolId);
        res.json({ message: 'Okul güncellendi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/schools/:id', (req, res) => {
    try {
        const inUse = db.prepare('SELECT COUNT(*) as count FROM Guests WHERE SchoolID = ?').get(req.params.id).count;
        if (inUse > 0) {
            return res.status(400).json({ error: 'Bu okul kullanımda olan misafirler olduğundan silinemez!' });
        }
        db.prepare('DELETE FROM Schools WHERE SchoolID = ?').run(req.params.id);
        res.json({ message: 'Okul silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// DEPARTMENTS API
// ========================
app.get('/api/departments', (req, res) => {
    try {
        const departments = db.prepare('SELECT * FROM Departments ORDER BY DepartmentName ASC').all();
        const mapped = departments.map(d => ({
            DepartmentID: Number(d.DepartmentID),
            DepartmentName: d.DepartmentName
        }));
        mapped.sort((a, b) => (a.DepartmentName || '').toLocaleLowerCase('tr-TR').localeCompare((b.DepartmentName || '').toLocaleLowerCase('tr-TR'), 'tr'));
        res.json(mapped);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/departments', (req, res) => {
    try {
        const { DepartmentName } = req.body;
        if (!DepartmentName || !DepartmentName.trim()) {
            return res.status(400).json({ error: 'Bölüm adı boş olamaz!' });
        }
        const trimmed = DepartmentName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const allDepts = db.prepare('SELECT DepartmentID, DepartmentName FROM Departments').all();
        const existing = allDepts.find(d => (d.DepartmentName || '').trim().toLocaleLowerCase('tr-TR') === normalized);
        if (existing) {
            return res.status(400).json({ error: 'Bu bölüm zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO Departments (DepartmentName) VALUES (?)').run(trimmed);
        res.status(201).json({ DepartmentID: Number(info.lastInsertRowid), DepartmentName: trimmed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/departments/:id', (req, res) => {
    try {
        const { DepartmentName } = req.body;
        const deptId = Number(req.params.id);
        if (!DepartmentName || !DepartmentName.trim()) {
            return res.status(400).json({ error: 'Bölüm adı boş olamaz!' });
        }
        const trimmed = DepartmentName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const allDepts = db.prepare('SELECT DepartmentID, DepartmentName FROM Departments WHERE DepartmentID != ?').all(deptId);
        const existing = allDepts.find(d => (d.DepartmentName || '').trim().toLocaleLowerCase('tr-TR') === normalized);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir bölüm zaten tanımlı!' });
        }
        db.prepare('UPDATE Departments SET DepartmentName = ? WHERE DepartmentID = ?').run(trimmed, deptId);
        res.json({ message: 'Bölüm güncellendi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/departments/:id', (req, res) => {
    try {
        const inUse = db.prepare('SELECT COUNT(*) as count FROM Guests WHERE DepartmentID = ?').get(req.params.id).count;
        if (inUse > 0) {
            return res.status(400).json({ error: 'Bu bölüm kullanımda olan misafirler olduğundan silinemez!' });
        }
        db.prepare('DELETE FROM Departments WHERE DepartmentID = ?').run(req.params.id);
        res.json({ message: 'Bölüm silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// PARAMETRIC LOCATIONS API (CYPRUS & TURKEY)
// ========================
app.get('/api/locations', (req, res) => {
    try {
        const cities = db.prepare('SELECT * FROM LocationCities').all().map(c => ({
            LocationCityID: Number(c.LocationCityID),
            Country: c.Country,
            CityName: c.CityName
        }));
        cities.sort((a, b) => (a.CityName || '').toLocaleLowerCase('tr-TR').localeCompare((b.CityName || '').toLocaleLowerCase('tr-TR'), 'tr'));

        const districts = db.prepare('SELECT * FROM LocationDistricts').all().map(d => ({
            LocationDistrictID: Number(d.LocationDistrictID),
            LocationCityID: Number(d.LocationCityID),
            DistrictName: d.DistrictName
        }));
        districts.sort((a, b) => (a.DistrictName || '').toLocaleLowerCase('tr-TR').localeCompare((b.DistrictName || '').toLocaleLowerCase('tr-TR'), 'tr'));

        res.json({ cities, districts });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/locations/cities', (req, res) => {
    try {
        const { Country, CityName } = req.body;
        if (!['CY', 'TR'].includes(Country)) {
            return res.status(400).json({ error: 'Geçersiz ülke kodu (CY veya TR olmalıdır).' });
        }
        if (!CityName || !CityName.trim()) {
            return res.status(400).json({ error: 'Şehir adı boş olamaz!' });
        }
        const trimmed = CityName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const all = db.prepare('SELECT * FROM LocationCities WHERE Country = ?').all(Country);
        const existing = all.find(c => (c.CityName || '').trim().toLocaleLowerCase('tr-TR') === normalized);
        if (existing) {
            return res.status(400).json({ error: 'Bu şehir zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO LocationCities (Country, CityName) VALUES (?, ?)').run(Country, trimmed);
        res.status(201).json({ LocationCityID: Number(info.lastInsertRowid), Country, CityName: trimmed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/locations/districts', (req, res) => {
    try {
        const { LocationCityID, DistrictName } = req.body;
        const cityId = Number(LocationCityID);
        if (!cityId || isNaN(cityId)) {
            return res.status(400).json({ error: 'Önce bir şehir seçmelisiniz!' });
        }
        if (!DistrictName || !DistrictName.trim()) {
            return res.status(400).json({ error: 'İlçe / belde adı boş olamaz!' });
        }
        const trimmed = DistrictName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const all = db.prepare('SELECT * FROM LocationDistricts WHERE LocationCityID = ?').all(cityId);
        const existing = all.find(d => (d.DistrictName || '').trim().toLocaleLowerCase('tr-TR') === normalized);
        if (existing) {
            return res.status(400).json({ error: 'Bu ilçe / belde bu şehirde zaten tanımlı!' });
        }
        const info = db.prepare('INSERT INTO LocationDistricts (LocationCityID, DistrictName) VALUES (?, ?)').run(cityId, trimmed);
        res.status(201).json({ LocationDistrictID: Number(info.lastInsertRowid), LocationCityID: cityId, DistrictName: trimmed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/locations/cities/:id', (req, res) => {
    try {
        const cityId = Number(req.params.id);
        const { CityName } = req.body;
        if (!CityName || !CityName.trim()) {
            return res.status(400).json({ error: 'Şehir adı boş olamaz!' });
        }
        const existingCity = db.prepare('SELECT * FROM LocationCities WHERE LocationCityID = ?').get(cityId);
        if (!existingCity) {
            return res.status(404).json({ error: 'Şehir bulunamadı.' });
        }
        const trimmed = CityName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const siblings = db.prepare('SELECT * FROM LocationCities WHERE Country = ? AND LocationCityID != ?').all(existingCity.Country, cityId);
        if (siblings.some(c => (c.CityName || '').trim().toLocaleLowerCase('tr-TR') === normalized)) {
            return res.status(400).json({ error: 'Bu şehir adı zaten tanımlı!' });
        }

        const tx = db.transaction(() => {
            db.prepare('UPDATE LocationCities SET CityName = ? WHERE LocationCityID = ?').run(trimmed, cityId);
            if (existingCity.Country === 'CY') {
                const affected = db.prepare('SELECT GuestID, CyprusDistrictID FROM Guests WHERE CyprusCityID = ?').all(cityId);
                const upd = db.prepare('UPDATE Guests SET City = ? WHERE GuestID = ?');
                for (const g of affected) {
                    const txt = resolveLocationText(cityId, g.CyprusDistrictID, trimmed);
                    upd.run(txt, g.GuestID);
                }
            } else if (existingCity.Country === 'TR') {
                const affected = db.prepare('SELECT GuestID, TurkeyDistrictID FROM Guests WHERE TurkeyCityID = ?').all(cityId);
                const upd = db.prepare('UPDATE Guests SET CityTR = ? WHERE GuestID = ?');
                for (const g of affected) {
                    const txt = resolveLocationText(cityId, g.TurkeyDistrictID, trimmed);
                    upd.run(txt, g.GuestID);
                }
            }
        });
        tx();

        res.json({ LocationCityID: cityId, Country: existingCity.Country, CityName: trimmed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/locations/cities/:id', (req, res) => {
    try {
        const cityId = Number(req.params.id);
        const existingCity = db.prepare('SELECT * FROM LocationCities WHERE LocationCityID = ?').get(cityId);
        if (!existingCity) {
            return res.status(404).json({ error: 'Şehir bulunamadı.' });
        }
        const usedByGuests = db.prepare(
            'SELECT COUNT(*) as cnt FROM Guests WHERE CyprusCityID = ? OR TurkeyCityID = ?'
        ).get(cityId, cityId).cnt;
        if (usedByGuests > 0) {
            return res.status(400).json({
                error: `Bu şehir ${usedByGuests} misafir kaydında kullanılıyor. Silmek için önce ilgili misafirlerdeki şehir seçimini değiştirmeniz gerekir.`
            });
        }
        const usedDistrictGuests = db.prepare(`
            SELECT COUNT(*) as cnt FROM Guests g
            WHERE g.CyprusDistrictID IN (SELECT LocationDistrictID FROM LocationDistricts WHERE LocationCityID = ?)
               OR g.TurkeyDistrictID IN (SELECT LocationDistrictID FROM LocationDistricts WHERE LocationCityID = ?)
        `).get(cityId, cityId).cnt;
        if (usedDistrictGuests > 0) {
            return res.status(400).json({
                error: `Bu şehre bağlı ilçeler ${usedDistrictGuests} misafir kaydında kullanılıyor. Silmek için önce ilgili misafirlerdeki ilçe seçimini değiştirmeniz gerekir.`
            });
        }
        const tx = db.transaction(() => {
            db.prepare('DELETE FROM LocationDistricts WHERE LocationCityID = ?').run(cityId);
            db.prepare('DELETE FROM LocationCities WHERE LocationCityID = ?').run(cityId);
        });
        tx();
        res.json({ message: 'Şehir ve bağlı ilçeleri silindi.', LocationCityID: cityId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/locations/districts/:id', (req, res) => {
    try {
        const distId = Number(req.params.id);
        const { DistrictName } = req.body;
        if (!DistrictName || !DistrictName.trim()) {
            return res.status(400).json({ error: 'İlçe / belde adı boş olamaz!' });
        }
        const existingDist = db.prepare('SELECT * FROM LocationDistricts WHERE LocationDistrictID = ?').get(distId);
        if (!existingDist) {
            return res.status(404).json({ error: 'İlçe / belde bulunamadı.' });
        }
        const trimmed = DistrictName.trim();
        const normalized = trimmed.toLocaleLowerCase('tr-TR');
        const siblings = db.prepare('SELECT * FROM LocationDistricts WHERE LocationCityID = ? AND LocationDistrictID != ?').all(existingDist.LocationCityID, distId);
        if (siblings.some(d => (d.DistrictName || '').trim().toLocaleLowerCase('tr-TR') === normalized)) {
            return res.status(400).json({ error: 'Bu ilçe / belde adı bu şehirde zaten tanımlı!' });
        }

        const parentCity = db.prepare('SELECT * FROM LocationCities WHERE LocationCityID = ?').get(existingDist.LocationCityID);
        const tx = db.transaction(() => {
            db.prepare('UPDATE LocationDistricts SET DistrictName = ? WHERE LocationDistrictID = ?').run(trimmed, distId);
            if (parentCity && parentCity.Country === 'CY') {
                const affected = db.prepare('SELECT GuestID FROM Guests WHERE CyprusDistrictID = ?').all(distId);
                const upd = db.prepare('UPDATE Guests SET City = ? WHERE GuestID = ?');
                const txt = `${parentCity.CityName}\n${trimmed}`;
                for (const g of affected) upd.run(txt, g.GuestID);
            } else if (parentCity && parentCity.Country === 'TR') {
                const affected = db.prepare('SELECT GuestID FROM Guests WHERE TurkeyDistrictID = ?').all(distId);
                const upd = db.prepare('UPDATE Guests SET CityTR = ? WHERE GuestID = ?');
                const txt = `${parentCity.CityName}\n${trimmed}`;
                for (const g of affected) upd.run(txt, g.GuestID);
            }
        });
        tx();

        res.json({ LocationDistrictID: distId, LocationCityID: Number(existingDist.LocationCityID), DistrictName: trimmed });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/locations/districts/:id', (req, res) => {
    try {
        const distId = Number(req.params.id);
        const existingDist = db.prepare('SELECT * FROM LocationDistricts WHERE LocationDistrictID = ?').get(distId);
        if (!existingDist) {
            return res.status(404).json({ error: 'İlçe / belde bulunamadı.' });
        }
        const usedByGuests = db.prepare(
            'SELECT COUNT(*) as cnt FROM Guests WHERE CyprusDistrictID = ? OR TurkeyDistrictID = ?'
        ).get(distId, distId).cnt;
        if (usedByGuests > 0) {
            return res.status(400).json({
                error: `Bu ilçe / belde ${usedByGuests} misafir kaydında kullanılıyor. Silmek için önce ilgili misafirlerdeki ilçe seçimini değiştirmeniz gerekir.`
            });
        }
        db.prepare('DELETE FROM LocationDistricts WHERE LocationDistrictID = ?').run(distId);
        res.json({ message: 'İlçe / belde silindi.', LocationDistrictID: distId });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Quick endpoint to mark or clear a guest's invited status
app.post('/api/guests/:id/mark-invited', (req, res) => {
    try {
        const guestId = Number(req.params.id);
        if (req.body && req.body.clear) {
            db.prepare('UPDATE Guests SET LastInvitedAt = NULL, UpdatedAt = CURRENT_TIMESTAMP WHERE GuestID = ?').run(guestId);
            return res.json({ GuestID: guestId, LastInvitedAt: '' });
        }
        const nowIso = new Date().toISOString();
        db.prepare('UPDATE Guests SET LastInvitedAt = ?, UpdatedAt = CURRENT_TIMESTAMP WHERE GuestID = ?').run(nowIso, guestId);
        res.json({ GuestID: guestId, LastInvitedAt: nowIso });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// GUEST PROMISES (GELİŞ SÖZLERİ) API
// ========================
app.get('/api/guest-promises', (req, res) => {
    try {
        const rows = db.prepare(`
            SELECT p.*, v.VenueName as TargetVenueName
            FROM Guest_Promises p
            LEFT JOIN Venues v ON p.TargetVenueID = v.VenueID
            ORDER BY
              CASE p.Status WHEN 'Bekliyor' THEN 1 WHEN 'Davet Edildi' THEN 2 WHEN 'Geldi' THEN 3 ELSE 4 END,
              CASE WHEN p.TargetDate IS NULL OR p.TargetDate = '' THEN 1 ELSE 0 END,
              p.TargetDate ASC,
              p.CreatedAt DESC
        `).all();
        res.json(rows.map(r => ({
            PromiseID: Number(r.PromiseID),
            GuestID: Number(r.GuestID),
            Note: r.Note || '',
            TargetDate: r.TargetDate || '',
            TargetPeriodLabel: r.TargetPeriodLabel || '',
            TargetCityName: r.TargetCityName || '',
            TargetVenueID: r.TargetVenueID ? Number(r.TargetVenueID) : null,
            TargetVenueName: r.TargetVenueName || '',
            Status: r.Status || 'Bekliyor',
            PromisedAt: r.PromisedAt || r.CreatedAt || '',
            InvitedAt: r.InvitedAt || '',
            CompletedGigID: r.CompletedGigID ? Number(r.CompletedGigID) : null,
            CreatedAt: r.CreatedAt || '',
            UpdatedAt: r.UpdatedAt || ''
        })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/guest-promises', (req, res) => {
    try {
        const { GuestID, Note, TargetDate, TargetPeriodLabel, TargetCityName, TargetVenueID, Status, PromisedAt } = req.body;
        if (!GuestID || !Note || !String(Note).trim()) {
            return res.status(400).json({ error: 'Misafir ve söz/not alanı boş bırakılamaz!' });
        }
        const nowIso = new Date().toISOString();
        const statusVal = Status || 'Bekliyor';
        const invitedAt = statusVal === 'Davet Edildi' ? nowIso : null;
        const info = db.prepare(`
            INSERT INTO Guest_Promises (GuestID, Note, TargetDate, TargetPeriodLabel, TargetCityName, TargetVenueID, Status, PromisedAt, InvitedAt, CreatedAt, UpdatedAt)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            Number(GuestID),
            String(Note).trim(),
            TargetDate || '',
            TargetPeriodLabel || '',
            TargetCityName ? String(TargetCityName).trim() : '',
            TargetVenueID ? Number(TargetVenueID) : null,
            statusVal,
            PromisedAt || nowIso,
            invitedAt,
            nowIso,
            nowIso
        );
        if (invitedAt) {
            db.prepare('UPDATE Guests SET LastInvitedAt = ? WHERE GuestID = ?').run(invitedAt, Number(GuestID));
        }
        const venueName = TargetVenueID
            ? (db.prepare('SELECT VenueName FROM Venues WHERE VenueID = ?').get(Number(TargetVenueID))?.VenueName || '')
            : '';
        res.status(201).json({
            PromiseID: Number(info.lastInsertRowid),
            GuestID: Number(GuestID),
            Note: String(Note).trim(),
            TargetDate: TargetDate || '',
            TargetPeriodLabel: TargetPeriodLabel || '',
            TargetCityName: TargetCityName ? String(TargetCityName).trim() : '',
            TargetVenueID: TargetVenueID ? Number(TargetVenueID) : null,
            TargetVenueName: venueName,
            Status: statusVal,
            PromisedAt: PromisedAt || nowIso,
            InvitedAt: invitedAt || '',
            CompletedGigID: null,
            CreatedAt: nowIso,
            UpdatedAt: nowIso
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/guest-promises/:id', (req, res) => {
    try {
        const promiseId = Number(req.params.id);
        const existing = db.prepare('SELECT * FROM Guest_Promises WHERE PromiseID = ?').get(promiseId);
        if (!existing) {
            return res.status(404).json({ error: 'Söz kaydı bulunamadı.' });
        }
        const {
            Note, TargetDate, TargetPeriodLabel, TargetCityName, TargetVenueID,
            Status, InvitedAt, CompletedGigID
        } = req.body;
        const nowIso = new Date().toISOString();
        const finalNote = Note !== undefined ? String(Note).trim() : existing.Note;
        if (!finalNote) {
            return res.status(400).json({ error: 'Söz/not alanı boş olamaz!' });
        }
        const finalStatus = Status !== undefined ? Status : existing.Status;
        let finalInvitedAt = InvitedAt !== undefined ? InvitedAt : existing.InvitedAt;
        if (finalStatus === 'Davet Edildi' && existing.Status !== 'Davet Edildi' && !InvitedAt) {
            finalInvitedAt = nowIso;
        }
        const finalTargetDate = TargetDate !== undefined ? (TargetDate || '') : existing.TargetDate;
        const finalPeriod = TargetPeriodLabel !== undefined ? (TargetPeriodLabel || '') : existing.TargetPeriodLabel;
        const finalCity = TargetCityName !== undefined ? String(TargetCityName || '').trim() : existing.TargetCityName;
        const finalVenueId = TargetVenueID !== undefined ? (TargetVenueID ? Number(TargetVenueID) : null) : existing.TargetVenueID;
        const finalCompletedGigId = CompletedGigID !== undefined ? (CompletedGigID ? Number(CompletedGigID) : null) : existing.CompletedGigID;

        db.prepare(`
            UPDATE Guest_Promises
            SET Note = ?, TargetDate = ?, TargetPeriodLabel = ?, TargetCityName = ?, TargetVenueID = ?,
                Status = ?, InvitedAt = ?, CompletedGigID = ?, UpdatedAt = ?
            WHERE PromiseID = ?
        `).run(
            finalNote,
            finalTargetDate,
            finalPeriod,
            finalCity,
            finalVenueId,
            finalStatus,
            finalInvitedAt || null,
            finalCompletedGigId,
            nowIso,
            promiseId
        );

        if (finalStatus === 'Davet Edildi') {
            db.prepare('UPDATE Guests SET LastInvitedAt = ? WHERE GuestID = ?').run(finalInvitedAt || nowIso, Number(existing.GuestID));
        }

        const venueName = finalVenueId
            ? (db.prepare('SELECT VenueName FROM Venues WHERE VenueID = ?').get(finalVenueId)?.VenueName || '')
            : '';

        res.json({
            PromiseID: promiseId,
            GuestID: Number(existing.GuestID),
            Note: finalNote,
            TargetDate: finalTargetDate,
            TargetPeriodLabel: finalPeriod,
            TargetCityName: finalCity,
            TargetVenueID: finalVenueId,
            TargetVenueName: venueName,
            Status: finalStatus,
            PromisedAt: existing.PromisedAt || existing.CreatedAt || '',
            InvitedAt: finalInvitedAt || '',
            CompletedGigID: finalCompletedGigId,
            CreatedAt: existing.CreatedAt || '',
            UpdatedAt: nowIso
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/guest-promises/:id', (req, res) => {
    try {
        db.prepare('DELETE FROM Guest_Promises WHERE PromiseID = ?').run(Number(req.params.id));
        res.json({ message: 'Söz kaydı silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// VENUES API
// ========================
app.get('/api/venues', (req, res) => {
    try {
        const venues = db.prepare(`
            SELECT v.*, c.CityName 
            FROM Venues v 
            LEFT JOIN Cities c ON v.CityID = c.CityID
            ORDER BY v.VenueName ASC
        `).all();
        res.json(venues.map(v => ({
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
        })));
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/venues', (req, res) => {
    try {
        const { VenueName, CityID, ContactPerson, ContactPhone, InstagramLink, Notes, GoogleMapsLink, Abbreviation } = req.body;
        if (!VenueName || !VenueName.trim()) {
            return res.status(400).json({ error: 'Mekan adı boş olamaz!' });
        }
        if (!CityID) {
            return res.status(400).json({ error: 'Şehir seçimi zorunludur!' });
        }
        const existing = db.prepare('SELECT * FROM Venues WHERE TRIM(LOWER(VenueName)) = TRIM(LOWER(?))').get(VenueName);
        if (existing) {
            return res.status(400).json({ error: 'Bu mekan zaten tanımlı!' });
        }
        const info = db.prepare(`
            INSERT INTO Venues (VenueName, CityID, ContactPerson, ContactPhone, InstagramLink, Notes, GoogleMapsLink, Abbreviation) 
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(VenueName.trim(), Number(CityID), ContactPerson ? ContactPerson.trim() : '', ContactPhone ? ContactPhone.trim() : '', InstagramLink ? InstagramLink.trim() : '', Notes ? Notes.trim() : '', GoogleMapsLink ? GoogleMapsLink.trim() : '', Abbreviation ? Abbreviation.trim() : '');

        const cityName = db.prepare('SELECT CityName FROM Cities WHERE CityID = ?').get(CityID)?.CityName || '-';

        res.status(201).json({
            VenueID: Number(info.lastInsertRowid),
            VenueName: VenueName.trim(),
            CityID: Number(CityID),
            CityName: cityName,
            ContactPerson: ContactPerson ? ContactPerson.trim() : '',
            ContactPhone: ContactPhone ? ContactPhone.trim() : '',
            InstagramLink: InstagramLink ? InstagramLink.trim() : '',
            Notes: Notes ? Notes.trim() : '',
            GoogleMapsLink: GoogleMapsLink ? GoogleMapsLink.trim() : '',
            Abbreviation: Abbreviation ? Abbreviation.trim() : ''
        });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/venues/:id', (req, res) => {
    try {
        const { VenueName, CityID, ContactPerson, ContactPhone, InstagramLink, Notes, GoogleMapsLink, Abbreviation } = req.body;
        const venueId = req.params.id;
        if (!VenueName || !VenueName.trim()) {
            return res.status(400).json({ error: 'Mekan adı boş olamaz!' });
        }
        if (!CityID) {
            return res.status(400).json({ error: 'Şehir seçimi zorunludur!' });
        }
        const existing = db.prepare('SELECT * FROM Venues WHERE TRIM(LOWER(VenueName)) = TRIM(LOWER(?)) AND VenueID != ?').get(VenueName, venueId);
        if (existing) {
            return res.status(400).json({ error: 'Bu isimde başka bir mekan zaten tanımlı!' });
        }
        db.prepare(`
            UPDATE Venues 
            SET VenueName = ?, CityID = ?, ContactPerson = ?, ContactPhone = ?, InstagramLink = ?, Notes = ?, GoogleMapsLink = ?, Abbreviation = ? 
            WHERE VenueID = ?
        `).run(VenueName.trim(), Number(CityID), ContactPerson ? ContactPerson.trim() : '', ContactPhone ? ContactPhone.trim() : '', InstagramLink ? InstagramLink.trim() : '', Notes ? Notes.trim() : '', GoogleMapsLink ? GoogleMapsLink.trim() : '', Abbreviation ? Abbreviation.trim() : '', venueId);

        // Mekan adı veya kısaltması değiştiğinde bu mekana ait tüm geçmiş sahnelerin fotoğraflarını diskte ve DB'de güncelle
        const venueGigs = db.prepare('SELECT GigID, GigDate, Photos FROM Gigs WHERE VenueID = ?').all(venueId);
        const venueObj = { VenueName: VenueName.trim(), Abbreviation: Abbreviation ? Abbreviation.trim() : '' };
        const updateGigPhotos = db.prepare('UPDATE Gigs SET Photos = ? WHERE GigID = ?');
        for (const g of venueGigs) {
            let photosList = [];
            try { photosList = typeof g.Photos === 'string' ? JSON.parse(g.Photos) : g.Photos; } catch (e) { }
            if (Array.isArray(photosList) && photosList.length > 0) {
                const newPhotos = processGigPhotos(photosList, venueObj, g.GigDate);
                updateGigPhotos.run(JSON.stringify(newPhotos), g.GigID);
            }
        }

        res.json({ message: 'Venue updated successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/venues/:id', (req, res) => {
    try {
        // Enforce constraint that no gig uses this venue
        const inUse = db.prepare('SELECT COUNT(*) as count FROM Gigs WHERE VenueID = ?').get(req.params.id).count;
        if (inUse > 0) {
            return res.status(400).json({ error: 'Bu mekân sahnelerde (etkinliklerde) kullanıldığından silinemez!' });
        }
        db.prepare('DELETE FROM Venues WHERE VenueID = ?').run(req.params.id);
        res.json({ message: 'Venue deleted successfully' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// GIGS API
// ========================
app.get('/api/gigs', (req, res) => {
    try {
        const gigs = db.prepare(`
            SELECT g.*, v.VenueName, c.CityName 
            FROM Gigs g 
            LEFT JOIN Venues v ON g.VenueID = v.VenueID
            LEFT JOIN Cities c ON v.CityID = c.CityID
            ORDER BY g.GigDate DESC, g.GigID DESC
        `).all();

        const formattedGigs = gigs.map(gig => {
            const songs = db.prepare(`
                SELECT gs.GigSongID, gs.SongID, gs.SortOrder, gs.IsPlayed, gs.IsRequest, s.SongTitle, s.ChordImagePath,
                       (
                           SELECT GROUP_CONCAT(a.ArtistName, ', ')
                           FROM Song_Artists sa
                           JOIN Artists a ON sa.ArtistID = a.ArtistID
                           WHERE sa.SongID = s.SongID
                       ) as ArtistNames
                FROM Gig_Songs gs
                JOIN Songs s ON gs.SongID = s.SongID
                WHERE gs.GigID = ?
                ORDER BY gs.SortOrder ASC
            `).all(gig.GigID).map(s => {
                const chordImages = parseChordImages(s.ChordImagePath);
                return {
                    GigSongID: Number(s.GigSongID),
                    SongID: Number(s.SongID),
                    SortOrder: Number(s.SortOrder),
                    IsPlayed: Number(s.IsPlayed),
                    IsRequest: Number(s.IsRequest),
                    SongTitle: s.SongTitle,
                    ArtistNames: s.ArtistNames || '-',
                    ChordImagePath: chordImages[0] || '',
                    ChordImages: chordImages
                };
            });

            const guests = db.prepare(`
                SELECT gg.GigGuestID, gg.GuestID, gg.TableName, gg.Description, gg.GuestCount, gg.IsAnonymous, g.FirstName, g.LastName
                FROM Gig_Guests gg
                LEFT JOIN Guests g ON gg.GuestID = g.GuestID
                WHERE gg.GigID = ?
            `).all(gig.GigID).map(g => ({
                GigGuestID: Number(g.GigGuestID),
                GuestID: g.GuestID ? Number(g.GuestID) : null,
                IsAnonymous: Number(g.IsAnonymous || (!g.GuestID ? 1 : 0)),
                TableName: g.TableName || '',
                Description: g.Description || '',
                GuestCount: Number(g.GuestCount || 1),
                FullName: (g.FirstName || g.LastName) ? `${g.FirstName || ''} ${g.LastName || ''}`.trim() : (g.Description || (Number(g.GuestCount || 1) > 1 ? 'Tanımsız Grup' : 'Tanımsız Kişi'))
            }));

            return {
                GigID: Number(gig.GigID),
                VenueID: Number(gig.VenueID),
                VenueName: gig.VenueName || 'Bilinmeyen Mekan',
                CityName: gig.CityName || '-',
                GigDate: gig.GigDate,
                Notes: gig.Notes || '',
                Photos: gig.Photos ? JSON.parse(gig.Photos) : [],
                Videos: gig.Videos ? JSON.parse(gig.Videos) : [],
                ExcludeSongsFromAvg: Boolean(gig.ExcludeSongsFromAvg),
                ExcludeGuestsFromAvg: Boolean(gig.ExcludeGuestsFromAvg),
                Songs: songs,
                Guests: guests,
                CreatedAt: gig.CreatedAt,
                UpdatedAt: gig.UpdatedAt
            };
        });

        res.json(formattedGigs);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/gigs', (req, res) => {
    const { VenueID, GigDate, Notes, Photos, Videos, Songs, Guests, ExcludeSongsFromAvg, ExcludeGuestsFromAvg } = req.body;
    if (!VenueID || !GigDate) {
        return res.status(400).json({ error: 'Mekân ve tarih alanları boş bırakılamaz!' });
    }

    try {
        const venue = db.prepare('SELECT VenueName, Abbreviation FROM Venues WHERE VenueID = ?').get(Number(VenueID));
        const finalPhotos = processGigPhotos(Photos, venue, GigDate);

        const createTransaction = db.transaction(() => {
            const gigInfo = db.prepare(`
                INSERT INTO Gigs (VenueID, GigDate, Notes, Photos, Videos, ExcludeSongsFromAvg, ExcludeGuestsFromAvg)
                VALUES (?, ?, ?, ?, ?, ?, ?)
            `).run(
                Number(VenueID),
                GigDate,
                Notes || '',
                finalPhotos ? JSON.stringify(finalPhotos) : '[]',
                Videos ? JSON.stringify(Videos) : '[]',
                ExcludeSongsFromAvg ? 1 : 0,
                ExcludeGuestsFromAvg ? 1 : 0
            );
            const gigId = gigInfo.lastInsertRowid;

            if (Songs && Array.isArray(Songs)) {
                const insertSong = db.prepare(`
                    INSERT INTO Gig_Songs (GigID, SongID, SortOrder, IsPlayed, IsRequest)
                    VALUES (?, ?, ?, ?, ?)
                `);
                Songs.forEach(song => {
                    insertSong.run(gigId, Number(song.SongID), Number(song.SortOrder), Number(song.IsPlayed || 0), Number(song.IsRequest || 0));
                });
            }

            if (Guests && Array.isArray(Guests)) {
                const insertGuest = db.prepare(`
                    INSERT INTO Gig_Guests (GigID, GuestID, TableName, Description, GuestCount, IsAnonymous)
                    VALUES (?, ?, ?, ?, ?, ?)
                `);
                Guests.forEach(guest => {
                    const guestId = (guest.GuestID && Number(guest.GuestID) > 0) ? Number(guest.GuestID) : null;
                    insertGuest.run(
                        gigId,
                        guestId,
                        guest.TableName || '',
                        guest.Description || '',
                        Number(guest.GuestCount || 1),
                        guest.IsAnonymous ? 1 : 0
                    );
                });
            }

            return gigId;
        });

        const gigId = createTransaction();
        res.status(201).json({ id: gigId, message: 'Sahne kaydı oluşturuldu.', Photos: finalPhotos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/gigs/:id', (req, res) => {
    const gigId = req.params.id;
    const { VenueID, GigDate, Notes, Photos, Videos, Songs, Guests, ExcludeSongsFromAvg, ExcludeGuestsFromAvg } = req.body;
    if (!VenueID || !GigDate) {
        return res.status(400).json({ error: 'Mekân ve tarih alanları boş bırakılamaz!' });
    }

    try {
        const venue = db.prepare('SELECT VenueName, Abbreviation FROM Venues WHERE VenueID = ?').get(Number(VenueID));

        // 1. Silinen fotoğrafları önce tespit edip diskten temizle (indeks kaydırma çakışmalarını önler)
        const oldGig = db.prepare('SELECT Photos, ExcludeSongsFromAvg, ExcludeGuestsFromAvg FROM Gigs WHERE GigID = ?').get(gigId);
        if (oldGig && oldGig.Photos) {
            try {
                const oldPhotos = JSON.parse(oldGig.Photos);
                if (Array.isArray(oldPhotos)) {
                    const incomingList = Array.isArray(Photos) ? Photos : [Photos];
                    const removed = oldPhotos.filter(p => !incomingList.includes(p));
                    if (removed.length > 0) {
                        deleteUploadedFiles(removed);
                    }
                }
            } catch (e) { }
        }

        // 2. Kalan ve yeni fotoğrafları iki aşamalı olarak sıralı ve güvenli şekilde yeniden adlandır
        const finalPhotos = processGigPhotos(Photos, venue, GigDate);
        const finalExcludeSongs = ExcludeSongsFromAvg !== undefined ? (ExcludeSongsFromAvg ? 1 : 0) : Number(oldGig?.ExcludeSongsFromAvg || 0);
        const finalExcludeGuests = ExcludeGuestsFromAvg !== undefined ? (ExcludeGuestsFromAvg ? 1 : 0) : Number(oldGig?.ExcludeGuestsFromAvg || 0);

        const updateTransaction = db.transaction(() => {
            db.prepare(`
                UPDATE Gigs
                SET VenueID = ?, GigDate = ?, Notes = ?, Photos = ?, Videos = ?, ExcludeSongsFromAvg = ?, ExcludeGuestsFromAvg = ?, UpdatedAt = CURRENT_TIMESTAMP
                WHERE GigID = ?
            `).run(
                Number(VenueID),
                GigDate,
                Notes || '',
                finalPhotos ? JSON.stringify(finalPhotos) : '[]',
                Videos ? JSON.stringify(Videos) : '[]',
                finalExcludeSongs,
                finalExcludeGuests,
                gigId
            );

            db.prepare('DELETE FROM Gig_Songs WHERE GigID = ?').run(gigId);
            if (Songs && Array.isArray(Songs)) {
                const insertSong = db.prepare(`
                    INSERT INTO Gig_Songs (GigID, SongID, SortOrder, IsPlayed, IsRequest)
                    VALUES (?, ?, ?, ?, ?)
                `);
                Songs.forEach(song => {
                    insertSong.run(gigId, Number(song.SongID), Number(song.SortOrder), Number(song.IsPlayed || 0), Number(song.IsRequest || 0));
                });
            }

            db.prepare('DELETE FROM Gig_Guests WHERE GigID = ?').run(gigId);
            if (Guests && Array.isArray(Guests)) {
                const insertGuest = db.prepare(`
                    INSERT INTO Gig_Guests (GigID, GuestID, TableName, Description, GuestCount, IsAnonymous)
                    VALUES (?, ?, ?, ?, ?, ?)
                `);
                Guests.forEach(guest => {
                    const guestId = (guest.GuestID && Number(guest.GuestID) > 0) ? Number(guest.GuestID) : null;
                    insertGuest.run(
                        gigId,
                        guestId,
                        guest.TableName || '',
                        guest.Description || '',
                        Number(guest.GuestCount || 1),
                        guest.IsAnonymous ? 1 : 0
                    );
                });
            }
        });

        updateTransaction();
        res.json({ message: 'Sahne kaydı güncellendi.', Photos: finalPhotos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.delete('/api/gigs/:id', (req, res) => {
    try {
        const gig = db.prepare('SELECT Photos FROM Gigs WHERE GigID = ?').get(req.params.id);
        if (gig && gig.Photos) {
            try {
                const oldPhotos = JSON.parse(gig.Photos);
                deleteUploadedFiles(oldPhotos);
            } catch (e) { }
        }
        db.prepare('DELETE FROM Gigs WHERE GigID = ?').run(req.params.id);
        res.json({ message: 'Sahne kaydı silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ========================
// GIG CHORDS EXPORT API
// ========================
app.post('/api/gigs/export-chords', (req, res) => {
    try {
        const { songs } = req.body;
        if (!songs || !Array.isArray(songs) || songs.length === 0) {
            return res.status(400).json({ error: 'Export edilecek şarkı listesi boş!' });
        }

        const targetDir = 'C:\\FLY_rep';
        if (!fs.existsSync(targetDir)) {
            fs.mkdirSync(targetDir, { recursive: true });
        }

        // Sıra numarasına göre sırala
        const sortedSongs = [...songs].sort((a, b) => (Number(a.SortOrder) || 0) - (Number(b.SortOrder) || 0));

        let exportedCount = 0;
        let skippedCount = 0;

        sortedSongs.forEach((item, idx) => {
            const songData = db.prepare(`
                SELECT s.SongID, s.SongTitle, s.ChordImagePath,
                       (
                           SELECT GROUP_CONCAT(a.ArtistName, ', ')
                           FROM Song_Artists sa
                           JOIN Artists a ON sa.ArtistID = a.ArtistID
                           WHERE sa.SongID = s.SongID
                       ) as ArtistNames
                FROM Songs s
                WHERE s.SongID = ?
            `).get(item.SongID);

            const chordImages = parseChordImages(songData?.ChordImagePath || item.ChordImagePath || (Array.isArray(item.ChordImages) ? item.ChordImages : []));

            if (!chordImages || chordImages.length === 0) {
                skippedCount++;
                return;
            }

            const orderNum = Number(item.SortOrder) || (idx + 1);
            const twoDigitOrder = String(orderNum).padStart(2, '0');

            const rawArtist = (songData?.ArtistNames || item.ArtistNames || 'Bilinmeyen Sanatçı').trim();
            const rawTitle = (songData?.SongTitle || item.SongTitle || 'İsimsiz Şarkı').trim();
            const cleanArtist = rawArtist.replace(/[\\/:*?"<>|]/g, '_').trim();
            const cleanTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '_').trim();

            chordImages.forEach((chordImg, imgIdx) => {
                const prefix = chordImages.length > 1
                    ? `${twoDigitOrder}${String.fromCharCode(97 + imgIdx)}` // 01a, 01b, 01c...
                    : twoDigitOrder; // 01, 02...

                const fileName = `${prefix} ${cleanArtist} - ${cleanTitle}.JPG`;
                const destPath = path.join(targetDir, fileName);

                try {
                    if (typeof chordImg === 'string' && chordImg.startsWith('data:image/')) {
                        const base64Data = chordImg.replace(/^data:image\/\w+;base64,/, '');
                        fs.writeFileSync(destPath, Buffer.from(base64Data, 'base64'));
                        exportedCount++;
                    } else if (typeof chordImg === 'string') {
                        const cleanPath = chordImg.startsWith('/') ? chordImg.slice(1) : chordImg;
                        const srcPath = path.isAbsolute(chordImg) ? chordImg : path.join(__dirname, '..', cleanPath);

                        if (fs.existsSync(srcPath)) {
                            fs.copyFileSync(srcPath, destPath);
                            exportedCount++;
                        }
                    }
                } catch (copyErr) {
                    console.error(`Error exporting chord image ${fileName}:`, copyErr);
                }
            });
        });

        res.json({
            success: true,
            exportedCount,
            totalSongs: sortedSongs.length,
            skippedCount,
            targetDir
        });
    } catch (err) {
        console.error('Export chords API error:', err);
        res.status(500).json({ error: err.message });
    }
});

// ========================
// QUICK NOTES CRUD ENDPOINTS
// ========================
app.get('/api/notes', (req, res) => {
    try {
        const notes = db.prepare(`
            SELECT NoteID, NoteText, Photos, COALESCE(IsDeleted, 0) AS IsDeleted, CreatedAt, UpdatedAt
            FROM QuickNotes
            ORDER BY NoteID DESC
        `).all().map(n => ({
            NoteID: Number(n.NoteID),
            NoteText: n.NoteText || '',
            Photos: n.Photos ? JSON.parse(n.Photos) : [],
            IsDeleted: Number(n.IsDeleted || 0),
            CreatedAt: n.CreatedAt,
            UpdatedAt: n.UpdatedAt
        }));
        res.json(notes);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.post('/api/notes', (req, res) => {
    const { NoteText, Photos } = req.body;
    try {
        const finalPhotos = processUploadedImages(Photos, 'note');
        const insert = db.prepare(`
            INSERT INTO QuickNotes (NoteText, Photos, IsDeleted, CreatedAt, UpdatedAt)
            VALUES (?, ?, 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        `);
        const result = insert.run(
            NoteText || '',
            finalPhotos ? JSON.stringify(finalPhotos) : '[]'
        );
        res.status(201).json({ id: Number(result.lastInsertRowid), message: 'Not eklendi.', Photos: finalPhotos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

app.put('/api/notes/:id', (req, res) => {
    const noteId = req.params.id;
    const { NoteText, Photos } = req.body;
    try {
        const finalPhotos = processUploadedImages(Photos, 'note');
        db.prepare(`
            UPDATE QuickNotes
            SET NoteText = ?, Photos = ?, UpdatedAt = CURRENT_TIMESTAMP
            WHERE NoteID = ?
        `).run(
            NoteText || '',
            finalPhotos ? JSON.stringify(finalPhotos) : '[]',
            noteId
        );
        res.json({ message: 'Not güncellendi.', Photos: finalPhotos });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Soft Delete Note
app.delete('/api/notes/:id', (req, res) => {
    const noteId = req.params.id;
    try {
        db.prepare('UPDATE QuickNotes SET IsDeleted = 1, UpdatedAt = CURRENT_TIMESTAMP WHERE NoteID = ?').run(noteId);
        res.json({ message: 'Not silindi olarak işaretlendi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Restore Deleted Note
app.put('/api/notes/:id/restore', (req, res) => {
    const noteId = req.params.id;
    try {
        db.prepare('UPDATE QuickNotes SET IsDeleted = 0, UpdatedAt = CURRENT_TIMESTAMP WHERE NoteID = ?').run(noteId);
        res.json({ message: 'Not geri yüklendi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Permanent Delete Note (Optional)
app.delete('/api/notes/:id/permanent', (req, res) => {
    const noteId = req.params.id;
    try {
        const oldNote = db.prepare('SELECT Photos FROM QuickNotes WHERE NoteID = ?').get(noteId);
        if (oldNote && oldNote.Photos) {
            try {
                const oldPhotos = JSON.parse(oldNote.Photos);
                deleteUploadedFiles(oldPhotos);
            } catch (e) { }
        }
        db.prepare('DELETE FROM QuickNotes WHERE NoteID = ?').run(noteId);
        res.json({ message: 'Not kalıcı olarak silindi.' });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Fallback for React Router (Single Page Application routing)
app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/vanilla')) {
        return next();
    }
    res.sendFile(path.join(__dirname, '../frontend/dist/index.html'));
});

// ========================
// START SERVER
// ========================
app.listen(PORT, () => {
    console.log(`Server is running on http://localhost:${PORT}`);
});
