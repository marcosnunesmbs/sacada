'use strict';
/* Camada de persistência MySQL do Sacada:
   pool de conexões, schema automático, hash de senha com scrypt,
   criação do administrador inicial via .env e importação única de JSONs locais. */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const util = require('util');
const mysql = require('mysql2/promise');

const scryptAsync = util.promisify(crypto.scrypt);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const buf = await scryptAsync(String(password), salt, 64);
  return 'scrypt$' + salt + '$' + buf.toString('hex');
}

async function verifyPassword(password, stored) {
  const parts = String(stored || '').split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt' || !parts[1] || !parts[2]) return false;
  try {
    const expected = Buffer.from(parts[2], 'hex');
    const actual = await scryptAsync(String(password), parts[1], 64);
    return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
  } catch (e) {
    return false;
  }
}

function parseJsonCol(v) {
  if (v == null) return null;
  if (typeof v === 'string') {
    try { return JSON.parse(v); } catch (e) { return null; }
  }
  return v;
}

function buildPoolConfig() {
  const uri = (process.env.MYSQL_URL || process.env.DATABASE_URL || '').trim();
  const ssl = process.env.MYSQL_SSL === 'true' ? { rejectUnauthorized: false } : undefined;
  if (uri) {
    const cfg = { uri, waitForConnections: true, connectionLimit: 10, charset: 'utf8mb4' };
    if (ssl) cfg.ssl = ssl;
    return cfg;
  }
  const cfg = {
    host: (process.env.MYSQL_HOST || '127.0.0.1').trim(),
    port: Number(process.env.MYSQL_PORT) || 3306,
    user: (process.env.MYSQL_USER || 'root').trim(),
    password: process.env.MYSQL_PASSWORD || '',
    database: (process.env.MYSQL_DATABASE || 'sacada').trim(),
    waitForConnections: true,
    connectionLimit: 10,
    charset: 'utf8mb4'
  };
  if (ssl) cfg.ssl = ssl;
  return cfg;
}

async function waitForConnection(pool) {
  let lastErr = null;
  for (let i = 0; i < 30; i++) {
    try {
      await pool.query('SELECT 1');
      return;
    } catch (e) {
      lastErr = e;
      if (e.code === 'ER_ACCESS_DENIED_ERROR' || e.code === 'ER_BAD_DB_ERROR') break;
      await new Promise(r => setTimeout(r, 1000));
    }
  }
  const target = (process.env.MYSQL_URL || process.env.DATABASE_URL)
    ? 'MYSQL_URL/DATABASE_URL'
    : (process.env.MYSQL_HOST || '127.0.0.1') + ':' + (process.env.MYSQL_PORT || 3306) + '/' + (process.env.MYSQL_DATABASE || 'sacada');
  throw new Error('Não foi possível conectar ao MySQL (' + target + '): ' + (lastErr ? lastErr.message : 'erro desconhecido'));
}

async function ensureSchema(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS app_config (
      k VARCHAR(64) PRIMARY KEY,
      v VARCHAR(512) NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(190) NOT NULL UNIQUE,
      password_hash VARCHAR(255) NOT NULL,
      role ENUM('admin','user') NOT NULL DEFAULT 'user',
      active TINYINT(1) NOT NULL DEFAULT 1,
      token_version INT UNSIGNED NOT NULL DEFAULT 1,
      prefs JSON NULL,
      last_login_at BIGINT NULL,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      INDEX idx_users_role_active (role, active)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS texts (
      id VARCHAR(48) PRIMARY KEY,
      user_id INT UNSIGNED NULL,
      is_seed TINYINT(1) NOT NULL DEFAULT 0,
      title VARCHAR(160) NOT NULL,
      body MEDIUMTEXT NOT NULL,
      qs JSON NULL,
      source VARCHAR(24) NOT NULL DEFAULT 'manual',
      meta JSON NULL,
      model VARCHAR(120) NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_texts_owner (user_id, created_at),
      INDEX idx_texts_seed (is_seed, created_at),
      CONSTRAINT fk_texts_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS results (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      ex VARCHAR(24) NOT NULL,
      t BIGINT NOT NULL,
      payload JSON NOT NULL,
      INDEX idx_results_user_t (user_id, t),
      INDEX idx_results_user_ex_t (user_id, ex, t),
      CONSTRAINT fk_results_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  // a página atual do livro não é gravada: é sempre start_page + soma de reading_logs.pages
  await pool.query(`
    CREATE TABLE IF NOT EXISTS books (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      title VARCHAR(200) NOT NULL,
      author VARCHAR(200) NOT NULL DEFAULT '',
      isbn VARCHAR(13) NULL,
      pages INT UNSIGNED NOT NULL,
      start_page INT UNSIGNED NOT NULL DEFAULT 0,
      status ENUM('lendo','quero','concluido') NOT NULL DEFAULT 'lendo',
      cover MEDIUMBLOB NULL,
      cover_type VARCHAR(20) NULL,
      cover_v BIGINT NOT NULL DEFAULT 0,
      created_at BIGINT NOT NULL,
      updated_at BIGINT NOT NULL,
      finished_day DATE NULL,
      INDEX idx_books_user (user_id, status),
      CONSTRAINT fk_books_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS reading_logs (
      id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      book_id INT UNSIGNED NOT NULL,
      day DATE NOT NULL,
      pages INT UNSIGNED NOT NULL,
      t BIGINT NOT NULL,
      INDEX idx_rlogs_user_day (user_id, day),
      INDEX idx_rlogs_book (book_id),
      CONSTRAINT fk_rlogs_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_rlogs_book FOREIGN KEY (book_id) REFERENCES books(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);

  await migrateFinishedDay(pool);

  // aparelhos que aceitaram notificações e lembretes já enviados (um por tipo e dia)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS push_subs (
      id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
      user_id INT UNSIGNED NOT NULL,
      endpoint_hash CHAR(64) NOT NULL UNIQUE,
      endpoint VARCHAR(1000) NOT NULL,
      p256dh VARCHAR(120) NOT NULL,
      auth VARCHAR(40) NOT NULL,
      created_at BIGINT NOT NULL,
      INDEX idx_push_user (user_id),
      CONSTRAINT fk_push_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS reminder_log (
      user_id INT UNSIGNED NOT NULL,
      kind VARCHAR(16) NOT NULL,
      day DATE NOT NULL,
      PRIMARY KEY (user_id, kind, day),
      CONSTRAINT fk_reminder_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  `);
}

/* A 1ª versão de books guardava a conclusão como instante (finished_at). Agora é um dia do calendário
   (finished_day): usa o dia do último registro ou, sem registros, o instante no horário de Brasília. */
async function migrateFinishedDay(pool) {
  const [cols] = await pool.query(
    "SELECT COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'books' AND COLUMN_NAME IN ('finished_at', 'finished_day')"
  );
  const has = c => cols.some(r => r.c === c);
  if (!has('finished_day')) await pool.query('ALTER TABLE books ADD COLUMN finished_day DATE NULL');
  if (has('finished_at')) {
    await pool.query(`
      UPDATE books b SET b.finished_day = COALESCE(
        (SELECT MAX(l.day) FROM reading_logs l WHERE l.book_id = b.id),
        DATE(DATE_ADD('1970-01-01 00:00:00', INTERVAL FLOOR(b.finished_at / 1000) - 10800 SECOND)))
      WHERE b.status = 'concluido' AND b.finished_day IS NULL AND b.finished_at IS NOT NULL`);
  }
}

async function ensureAuthSecret(pool) {
  const envSecret = (process.env.AUTH_SECRET || '').trim();
  if (envSecret) return envSecret;
  const generated = crypto.randomBytes(32).toString('hex');
  await pool.query('INSERT IGNORE INTO app_config (k, v) VALUES (?, ?)', ['auth_secret', generated]);
  const [rows] = await pool.query('SELECT v FROM app_config WHERE k = ?', ['auth_secret']);
  return (rows[0] && rows[0].v) || generated;
}

async function ensureInitialAdmin(pool) {
  const [admins] = await pool.query('SELECT id FROM users WHERE role = ? ORDER BY id ASC LIMIT 1', ['admin']);
  if (admins.length) return admins[0].id;

  const email = String(process.env.ADMIN_EMAIL || '').trim().toLowerCase();
  const password = String(process.env.ADMIN_PASSWORD || '');
  const name = String(process.env.ADMIN_NAME || 'Administrador').trim().slice(0, 120) || 'Administrador';

  if (!EMAIL_RE.test(email) || password.length < 6) {
    throw new Error('Nenhum administrador cadastrado no MySQL. Defina ADMIN_EMAIL (e-mail válido) e ADMIN_PASSWORD (mínimo 6 caracteres) no arquivo .env e reinicie o servidor.');
  }

  const now = Date.now();
  const hash = await hashPassword(password);
  const [existing] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (existing.length) {
    await pool.query('UPDATE users SET name = ?, password_hash = ?, role = ?, active = 1, updated_at = ? WHERE id = ?', [name, hash, 'admin', now, existing[0].id]);
    console.log('Administrador inicial configurado no MySQL: ' + email);
    return existing[0].id;
  }

  const [res] = await pool.query(
    'INSERT INTO users (name, email, password_hash, role, active, token_version, prefs, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?)',
    [name, email, hash, 'admin', JSON.stringify({}), now, now]
  );
  console.log('Administrador inicial criado no MySQL: ' + email);
  return res.insertId;
}

function readJsonSafe(file) {
  try {
    if (!fs.existsSync(file)) return null;
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    return null;
  }
}

async function importInitialData(pool, rootDir, adminId) {
  const [[tCount]] = await pool.query('SELECT COUNT(*) AS n FROM texts');
  if (Number(tCount.n) === 0) {
    const dataFile = path.join(rootDir, 'data', 'textos.json');
    const seedFile = path.join(rootDir, 'seed', 'textos.json');
    const fromData = fs.existsSync(dataFile);
    const list = readJsonSafe(fromData ? dataFile : seedFile);
    if (Array.isArray(list) && list.length) {
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (!t || !t.id || !t.title || !t.body) continue;
        const isSeed = (!fromData || t.source === 'padrao') ? 1 : 0;
        const ownerId = isSeed ? null : adminId;
        const source = isSeed ? 'padrao' : String(t.source || 'manual').slice(0, 24);
        await pool.query(
          'INSERT IGNORE INTO texts (id, user_id, is_seed, title, body, qs, source, meta, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
          [
            String(t.id).slice(0, 48),
            ownerId,
            isSeed,
            String(t.title).slice(0, 160),
            String(t.body),
            t.qs ? JSON.stringify(t.qs) : null,
            source,
            t.meta ? JSON.stringify(t.meta) : null,
            t.model ? String(t.model).slice(0, 120) : null,
            Number(t.createdAt) || (Date.now() + i)
          ]
        );
      }
      console.log('Textos iniciais importados para o MySQL (' + list.length + ').');
    }
  }

  const [[rCount]] = await pool.query('SELECT COUNT(*) AS n FROM results');
  if (Number(rCount.n) === 0 && adminId) {
    const list = readJsonSafe(path.join(rootDir, 'data', 'resultados.json'));
    if (Array.isArray(list) && list.length) {
      let imported = 0;
      for (const r of list) {
        if (!r || typeof r.ex !== 'string') continue;
        const t = Number(r.t) || Date.now();
        const payload = { ...r };
        delete payload.ex;
        delete payload.t;
        await pool.query(
          'INSERT INTO results (user_id, ex, t, payload) VALUES (?, ?, ?, ?)',
          [adminId, r.ex.slice(0, 24), t, JSON.stringify(payload)]
        );
        imported++;
      }
      if (imported) console.log('Resultados locais importados para o administrador inicial (' + imported + ').');
    }
  }
}

async function initDb({ rootDir }) {
  const pool = mysql.createPool(buildPoolConfig());
  try {
    await waitForConnection(pool);
    await ensureSchema(pool);
    const authSecret = await ensureAuthSecret(pool);
    const adminId = await ensureInitialAdmin(pool);
    await importInitialData(pool, rootDir, adminId);
    return {
      pool,
      authSecret,
      close: () => pool.end()
    };
  } catch (e) {
    await pool.end().catch(() => {});
    throw e;
  }
}

module.exports = {
  initDb,
  hashPassword,
  verifyPassword,
  parseJsonCol,
  EMAIL_RE
};
