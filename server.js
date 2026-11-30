const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { DatabaseStore } = require('./backend/store');

const PUBLIC_DIR = __dirname;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml'
};

const PUBLIC_FILES = new Set([
  '/index.html',
  '/app.js',
  '/data.js',
  '/manifest.webmanifest',
  '/sw.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/icon.svg'
]);

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'SAMEORIGIN'
};

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...SECURITY_HEADERS
  });
  res.end(JSON.stringify(body));
}

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function readJsonBody(req) {
  if (req._json !== undefined) return Promise.resolve(req._json); // sudah dibaca (mode remote/retry)
  return new Promise((resolve, reject) => {
    let data = '';
    let bytes = 0;
    let done = false;
    req.on('data', chunk => {
      if (done) return;
      bytes += chunk.length;
      if (bytes > 1024 * 1024) {
        done = true;
        reject(httpError(413, 'Data terlalu besar.'));
        return;
      }
      data += chunk;
    });
    req.on('end', () => {
      if (done) return;
      if (!data.trim()) return resolve({});
      try {
        const parsed = JSON.parse(data);
        resolve(parsed && typeof parsed === 'object' ? parsed : {});
      } catch {
        reject(httpError(400, 'Format JSON tidak valid.'));
      }
    });
    req.on('error', reject);
  });
}

function getBearerToken(req) {
  const auth = req.headers['authorization'] || '';
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : null;
}

function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return xff || req.socket.remoteAddress || 'unknown';
}

// Pembatas percobaan sederhana (di memori) untuk daftar & login.
function createLimiter(max, windowMs) {
  const hits = new Map();
  return {
    // true = masih boleh, false = terlalu banyak percobaan
    check(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.reset < now) return true;
      return entry.count < max;
    },
    hit(key) {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.reset < now) hits.set(key, { count: 1, reset: now + windowMs });
      else entry.count += 1;
      if (hits.size > 5000) {
        for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
      }
    },
    clear(key) { hits.delete(key); }
  };
}

function captureResponse() {
  const cap = {
    status: 200, headers: {}, body: '',
    writeHead(status, headers) { cap.status = status; cap.headers = headers || {}; },
    end(body) { cap.body = body; },
    replay(res) { res.writeHead(cap.status, cap.headers); res.end(cap.body); }
  };
  return cap;
}

function createAppServer(options = {}) {
  const db = new DatabaseStore(options.dbPath, options.storeOptions || {});
  const loginByAccount = createLimiter(8, 15 * 60 * 1000);
  const loginByIp = createLimiter(30, 15 * 60 * 1000);
  const registerByIp = createLimiter(options.registerLimit || 20, 60 * 60 * 1000);
  const adminLoginByIp = createLimiter(8, 15 * 60 * 1000);

  const handle = async (req, res) => {
    const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const reqPath = urlObj.pathname;
    const ip = clientIp(req);

    // ---------------- API ----------------
    if (reqPath.startsWith('/api/')) {
      try {
        if (req.method === 'GET' && reqPath === '/api/health') {
          return sendJson(res, 200, { ok: true, service: 'SakuCatat API', version: '2.1.0' });
        }

        // ----- Daftar akun baru -----
        if (req.method === 'POST' && reqPath === '/api/auth/register') {
          if (!registerByIp.check(ip)) {
            return sendJson(res, 429, { error: 'Terlalu banyak percobaan daftar. Coba lagi nanti.' });
          }
          const body = await readJsonBody(req);
          const result = db.registerUser(body);
          if (result.error) return sendJson(res, result.status, { error: result.error });
          registerByIp.hit(ip);
          return sendJson(res, 201, { token: result.token, ...result.data });
        }

        // ----- Masuk -----
        if (req.method === 'POST' && reqPath === '/api/auth/login') {
          const body = await readJsonBody(req);
          const account = String(body.identifier || body.username || '').trim().toLowerCase();
          if (!loginByIp.check(ip) || !loginByAccount.check(account)) {
            return sendJson(res, 429, { error: 'Terlalu banyak percobaan masuk. Coba lagi dalam 15 menit.' });
          }
          const result = db.loginUser(body);
          if (result.error) {
            if (result.status === 401) { loginByIp.hit(ip); loginByAccount.hit(account); }
            return sendJson(res, result.status, { error: result.error });
          }
          loginByAccount.clear(account);
          return sendJson(res, 200, { token: result.token, ...result.data });
        }

        // ----- Admin login -----
        if (req.method === 'POST' && reqPath === '/api/admin/login') {
          if (!adminLoginByIp.check(ip)) {
            return sendJson(res, 429, { error: 'Terlalu banyak percobaan. Coba lagi nanti.' });
          }
          const body = await readJsonBody(req);
          const result = db.adminLogin(body.email, body.password);
          if (result.error) {
            adminLoginByIp.hit(ip);
            return sendJson(res, result.status, { error: result.error });
          }
          return sendJson(res, 200, { token: result.token, email: result.email });
        }

        // ----- Rute admin -----
        if (reqPath.startsWith('/api/admin/')) {
          const claims = db.verifyToken(getBearerToken(req));
          if (!claims || claims.role !== 'admin') {
            return sendJson(res, 401, { error: 'Sesi admin tidak valid atau sudah kedaluwarsa.' });
          }

          if (req.method === 'GET' && reqPath === '/api/admin/dashboard') {
            return sendJson(res, 200, db.adminGetDashboard());
          }

          const toggleMatch = reqPath.match(/^\/api\/admin\/users\/([^/]+)\/toggle-status$/);
          if (req.method === 'POST' && toggleMatch) {
            const result = db.adminToggleUserStatus(decodeURIComponent(toggleMatch[1]));
            if (result.error) return sendJson(res, result.status, { error: result.error });
            return sendJson(res, 200, { user: result.user });
          }

          const resetMatch = reqPath.match(/^\/api\/admin\/users\/([^/]+)\/reset-pin$/);
          if (req.method === 'POST' && resetMatch) {
            const result = db.adminResetUserPin(decodeURIComponent(resetMatch[1]));
            if (result.error) return sendJson(res, result.status, { error: result.error });
            return sendJson(res, 200, { user: result.user, tempPin: result.tempPin });
          }

          return sendJson(res, 404, { error: 'Endpoint admin tidak ditemukan.' });
        }

        // ----- Rute pengguna (wajib login) -----
        const claims = db.verifyToken(getBearerToken(req));
        if (!claims || claims.role !== 'user' || !claims.userId) {
          return sendJson(res, 401, { error: 'Silakan masuk terlebih dahulu.' });
        }
        const userId = claims.userId;
        const reply = (result, okStatus, pick) => {
          if (result.error) return sendJson(res, result.status, { error: result.error });
          return sendJson(res, okStatus, pick(result));
        };

        if (req.method === 'GET' && reqPath === '/api/me') {
          return reply(db.getUserPayload(userId), 200, r => r.data);
        }
        if (req.method === 'POST' && reqPath === '/api/auth/verify-pin') {
          const body = await readJsonBody(req);
          if (!loginByAccount.check(`pin:${userId}`)) {
            return sendJson(res, 429, { error: 'Terlalu banyak PIN salah. Coba lagi dalam 15 menit.' });
          }
          const result = db.verifySessionPin(userId, body.pin);
          if (result.status === 401) loginByAccount.hit(`pin:${userId}`);
          else if (!result.error) loginByAccount.clear(`pin:${userId}`);
          return reply(result, 200, () => ({ ok: true }));
        }
        if (req.method === 'PATCH' && reqPath === '/api/user/profile') {
          return reply(db.updateProfile(userId, await readJsonBody(req)), 200, r => ({ user: r.user }));
        }
        if (req.method === 'PUT' && reqPath === '/api/user/wallets') {
          return reply(db.updateWallets(userId, await readJsonBody(req)), 200, r => ({ wallets: r.wallets }));
        }
        if (req.method === 'PATCH' && reqPath === '/api/user/settings') {
          return reply(db.updateSettings(userId, await readJsonBody(req)), 200, r => ({ settings: r.settings }));
        }
        if (req.method === 'POST' && reqPath === '/api/user/change-pin') {
          return reply(db.changePin(userId, await readJsonBody(req)), 200, () => ({ ok: true }));
        }
        if (req.method === 'POST' && reqPath === '/api/transactions') {
          return reply(db.addTransaction(userId, await readJsonBody(req)), 201, r => ({ transaction: r.transaction }));
        }
        if (req.method === 'DELETE' && reqPath === '/api/transactions') {
          return reply(db.resetUserTransactions(userId), 200, () => ({ ok: true }));
        }
        const txMatch = reqPath.match(/^\/api\/transactions\/([^/]+)$/);
        if (req.method === 'DELETE' && txMatch) {
          return reply(db.deleteTransaction(userId, decodeURIComponent(txMatch[1])), 200, r => ({ deleted: r.deleted }));
        }
        if (req.method === 'POST' && reqPath === '/api/categories') {
          return reply(db.addCategory(userId, await readJsonBody(req)), 201, r => ({ category: r.category }));
        }
        const catMatch = reqPath.match(/^\/api\/categories\/([^/]+)$/);
        if (req.method === 'PATCH' && catMatch) {
          const body = await readJsonBody(req);
          return reply(db.updateCategoryLimit(userId, decodeURIComponent(catMatch[1]), body.limit), 200, r => ({ category: r.category }));
        }

        return sendJson(res, 404, { error: 'Endpoint API tidak ditemukan.' });
      } catch (err) {
        if (err.status) return sendJson(res, err.status, { error: err.message });
        console.error('[SakuCatat] Error tak terduga:', err);
        return sendJson(res, 500, { error: 'Terjadi kesalahan di server. Coba lagi.' });
      }
    }

    // ---------------- File statis (allowlist) ----------------
    const normalizedPath = reqPath === '/' ? '/index.html' : reqPath;
    if (!PUBLIC_FILES.has(normalizedPath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
      res.end('Not Found');
      return;
    }
    const filePath = path.join(PUBLIC_DIR, normalizedPath);
    fs.stat(filePath, (err, stats) => {
      if (err || !stats.isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
        res.end('Not Found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-cache',
        ...SECURITY_HEADERS
      });
      fs.createReadStream(filePath).pipe(res);
    });
  };

  // Mode remote (Supabase): muat data -> proses -> simpan, ulangi bila ada konflik versi.
  // Respons ditahan dulu supaya baru terkirim setelah data benar-benar tersimpan.
  // Satu request remote diproses sekali jalan per instance (antrean), karena
  // data & nomor versi disimpan di objek bersama. Antar instance dijaga versi.
  let queue = Promise.resolve();
  const runRemote = async (req, res) => {
    try {
      req._json = await readJsonBody(req);
      for (let attempt = 0; attempt < 6; attempt++) {
        await db.refresh();
        const cap = captureResponse();
        await handle(req, cap);
        if (await db.flush()) return cap.replay(res);
        await new Promise(r => setTimeout(r, 20 + Math.random() * 80 * (attempt + 1)));
      }
      return sendJson(res, 503, { error: 'Server sedang sibuk, coba lagi.' });
    } catch (err) {
      if (err.status) return sendJson(res, err.status, { error: err.message });
      console.error('[SakuCatat] Database remote bermasalah:', err.message);
      return sendJson(res, 503, { error: 'Database tidak dapat dihubungi. Coba lagi sebentar.' });
    }
  };
  const handleRemote = (req, res) => {
    const job = queue.then(() => runRemote(req, res));
    queue = job.catch(() => {});
    return job;
  };

  const server = http.createServer((req, res) => {
    const pathname = String(req.url || '/').split('?')[0];
    if (db.remote && pathname.startsWith('/api/') && pathname !== '/api/health') {
      return handleRemote(req, res);
    }
    return handle(req, res);
  });

  return { server, db };
}

function getLanUrls(port) {
  const urls = [];
  Object.values(os.networkInterfaces()).forEach(list => {
    (list || []).forEach(info => {
      if (info.family === 'IPv4' && !info.internal) urls.push(`http://${info.address}:${port}`);
    });
  });
  return urls;
}

if (require.main === module) {
  const PORT = Number(process.env.PORT || 3000);
  const HOST = process.env.HOST || '0.0.0.0';
  let app;
  try {
    app = createAppServer({ dbPath: process.env.DB_PATH || undefined });
  } catch (err) {
    console.error('[SakuCatat] Gagal memulai:', err.message);
    process.exit(1);
  }
  app.server.listen(PORT, HOST, () => {
    console.log(`[SakuCatat] Aktif di http://localhost:${PORT}`);
    const lanUrls = getLanUrls(PORT);
    if (lanUrls.length > 0) {
      console.log(`[SakuCatat] Dari HP di Wi-Fi yang sama: ${lanUrls.join(', ')}`);
    }
    if (app.db.generatedAdminPassword) {
      console.log('');
      console.log('[SakuCatat] Password admin dibuat otomatis (hanya tampil sekali):');
      console.log(`            email    : ${app.db.db.admin.email}`);
      console.log(`            password : ${app.db.generatedAdminPassword}`);
      console.log('            Atur sendiri dengan env ADMIN_PASSWORD (dan ADMIN_EMAIL).');
      console.log('');
    }
  });
}

module.exports = { createAppServer };
