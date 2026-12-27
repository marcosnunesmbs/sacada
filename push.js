'use strict';
/* Lembretes por notificação push: chaves VAPID, aparelhos inscritos e envio no horário de cada usuário. */
const crypto = require('crypto');
const webpush = require('web-push');
const { parseJsonCol } = require('./db');

const SUBJECT = (process.env.VAPID_SUBJECT || 'mailto:contato@example.com').trim();
const WINDOW = 10; // minutos de tolerância depois do horário (ex.: servidor reiniciando)
const MAX_DEVICES = 10;
// O servidor faz POST no endereço informado pelo navegador; só os serviços de push conhecidos são aceitos.
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /\.push\.apple\.com$/, /\.notify\.windows\.com$/];

const sha = s => crypto.createHash('sha256').update(s).digest('hex');

function validSubscription(s) {
  let url;
  try { url = new URL(String(s && s.endpoint)); } catch (e) { return null; }
  const k = (s && s.keys) || {};
  if (url.protocol !== 'https:' || url.port || url.href.length > 1000 || !PUSH_HOSTS.some(r => r.test(url.hostname))) return null;
  if (!/^[\w-]{80,100}={0,2}$/.test(String(k.p256dh)) || !/^[\w-]{20,30}={0,2}$/.test(String(k.auth))) return null;
  return { endpoint: url.href, keys: { p256dh: String(k.p256dh), auth: String(k.auth) } };
}

function validTz(tz) {
  try { new Intl.DateTimeFormat('en', { timeZone: String(tz) }); return true; } catch (e) { return false; }
}

/* Limpa users.prefs.notif: { tz, leitura: { on, time }, treino: { on, time } } */
function cleanNotif(input, current) {
  const cur = current || {}, out = {};
  out.tz = typeof input.tz === 'string' && input.tz.length <= 60 && validTz(input.tz) ? input.tz : (cur.tz || 'America/Sao_Paulo');
  for (const [k, def] of [['leitura', '21:00'], ['treino', '19:00']]) {
    const i = input[k] || {}, c = cur[k] || {};
    out[k] = {
      on: typeof i.on === 'boolean' ? i.on : !!c.on,
      time: /^([01]\d|2[0-3]):[0-5]\d$/.test(i.time) ? i.time : (c.time || def)
    };
  }
  return out;
}

// Dia (AAAA-MM-DD) e minuto do dia no fuso do usuário.
function localTime(t, tz) {
  const p = {};
  for (const x of new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(t))) p[x.type] = x.value;
  return { day: p.year + '-' + p.month + '-' + p.day, min: Number(p.hour) * 60 + Number(p.minute) };
}

async function createPush(pool, deliver = webpush.sendNotification) {
  await pool.query('INSERT IGNORE INTO app_config (k, v) VALUES (?, ?)', ['vapid_keys', JSON.stringify(webpush.generateVAPIDKeys())]);
  const [[row]] = await pool.query('SELECT v FROM app_config WHERE k = ?', ['vapid_keys']);
  const keys = JSON.parse(row.v);
  const vapidDetails = { subject: SUBJECT, publicKey: keys.publicKey, privateKey: keys.privateKey };

  async function sendTo(sub, msg) {
    try {
      await deliver({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(msg), { vapidDetails, TTL: 3 * 3600, timeout: 10000, topic: msg.tag });
      return true;
    } catch (e) {
      // 404/410: o aparelho cancelou a inscrição ou desinstalou o app
      if (e.statusCode === 404 || e.statusCode === 410) await pool.query('DELETE FROM push_subs WHERE id = ?', [sub.id]);
      else console.warn('Falha ao enviar notificação: ' + (e.statusCode ? 'HTTP ' + e.statusCode : e.message));
      return false;
    }
  }

  async function save(userId, input) {
    const s = validSubscription(input);
    if (!s) return false;
    // o mesmo navegador pode trocar de conta: a inscrição passa a ser de quem entrou por último
    await pool.query(
      `INSERT INTO push_subs (user_id, endpoint_hash, endpoint, p256dh, auth, created_at) VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE user_id = VALUES(user_id), p256dh = VALUES(p256dh), auth = VALUES(auth), created_at = VALUES(created_at)`,
      [userId, sha(s.endpoint), s.endpoint, s.keys.p256dh, s.keys.auth, Date.now()]
    );
    const [old] = await pool.query('SELECT id FROM push_subs WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100 OFFSET ' + MAX_DEVICES, [userId]);
    if (old.length) await pool.query('DELETE FROM push_subs WHERE id IN (?)', [old.map(o => o.id)]);
    return true;
  }

  const remove = (userId, endpoint) => pool.query('DELETE FROM push_subs WHERE user_id = ? AND endpoint_hash = ?', [userId, sha(String(endpoint))]);

  async function test(userId, endpoint) {
    const [rows] = await pool.query('SELECT * FROM push_subs WHERE user_id = ? AND endpoint_hash = ? LIMIT 1', [userId, sha(String(endpoint))]);
    return !!rows[0] && sendTo(rows[0], { title: 'Notificações ativadas', body: 'É assim que os lembretes do Sacada vão aparecer.', url: '/#inicio', tag: 'teste' });
  }

  async function message(kind, userId, prefs) {
    if (kind === 'treino') return { title: 'Hora do treino', body: 'Você ainda não treinou hoje. Uma sessão leva cerca de 15 minutos.', url: '/#inicio', tag: 'treino' };
    const [[b]] = await pool.query(
      `SELECT b.title FROM books b WHERE b.user_id = ? AND b.status = 'lendo'
       ORDER BY COALESCE((SELECT MAX(l.t) FROM reading_logs l WHERE l.book_id = b.id), b.created_at) DESC LIMIT 1`, [userId]);
    const g = prefs.goal;
    return {
      title: 'Já registrou sua leitura de hoje?',
      body: (b ? 'Anote em que página parou em "' + b.title + '".' : 'Anote quantas páginas você leu.') +
        (g ? ' Sua meta: ' + g.pages + (g.pages === 1 ? ' página' : ' páginas') + (g.period === 'dia' ? ' por dia.' : ' por semana.') : ''),
      url: '/#livros', tag: 'leitura'
    };
  }

  async function doneToday(kind, userId, day, tz) {
    if (kind === 'leitura') {
      const [r] = await pool.query('SELECT 1 FROM reading_logs WHERE user_id = ? AND day = ? LIMIT 1', [userId, day]);
      return r.length > 0;
    }
    const [[r]] = await pool.query('SELECT MAX(t) AS t FROM results WHERE user_id = ?', [userId]);
    return r.t != null && localTime(Number(r.t), tz).day === day;
  }

  async function remind(u, now) {
    const prefs = parseJsonCol(u.prefs) || {};
    if (!prefs.notif) return;
    const n = cleanNotif(prefs.notif), at = localTime(now, n.tz);
    for (const kind of ['leitura', 'treino']) {
      if (!n[kind].on) continue;
      const [h, m] = n[kind].time.split(':').map(Number), late = at.min - (h * 60 + m);
      if (late < 0 || late >= WINDOW || await doneToday(kind, u.id, at.day, n.tz)) continue;
      // a chave única garante um envio por dia, mesmo com mais de um servidor rodando
      const [ins] = await pool.query('INSERT IGNORE INTO reminder_log (user_id, kind, day) VALUES (?, ?, ?)', [u.id, kind, at.day]);
      if (!ins.affectedRows) continue;
      const msg = await message(kind, u.id, prefs);
      const [subs] = await pool.query('SELECT * FROM push_subs WHERE user_id = ?', [u.id]);
      await Promise.all(subs.map(s => sendTo(s, msg)));
      await pool.query('DELETE FROM reminder_log WHERE user_id = ? AND day < DATE_SUB(?, INTERVAL 30 DAY)', [u.id, at.day]);
    }
  }

  let running = false;
  async function tick(now = Date.now()) {
    if (running) return;
    running = true;
    try {
      const [users] = await pool.query("SELECT u.id, u.prefs FROM users u WHERE u.active = 1 AND JSON_EXTRACT(u.prefs, '$.notif') IS NOT NULL AND EXISTS (SELECT 1 FROM push_subs s WHERE s.user_id = u.id)");
      for (let i = 0; i < users.length; i += 10) {
        await Promise.all(users.slice(i, i + 10).map(u => remind(u, now).catch(e => console.error('Lembrete não enviado:', e.message))));
      }
    } catch (e) {
      console.error('Falha ao verificar lembretes:', e.message);
    } finally { running = false; }
  }

  return { publicKey: keys.publicKey, save, remove, test, tick, start: () => setInterval(tick, 60000).unref() };
}

module.exports = { createPush, cleanNotif };
