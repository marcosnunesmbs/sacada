'use strict';
/* Sacada — servidor local e multiusuário com MySQL.
   Serve a página (public/), guarda usuários, preferências, textos e resultados no MySQL
   e fala com a OpenRouter. A chave da API fica só aqui, lida do .env. */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;

/* ---------- .env ---------- */
(function loadEnv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const m = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
})();

const { initDb, hashPassword, verifyPassword, parseJsonCol, EMAIL_RE } = require('./db');
const { createPush, cleanNotif } = require('./push');

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = (process.env.OPENROUTER_API_KEY || '').trim();
const MODEL = (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash').trim();
const BASE_URL = (process.env.OPENROUTER_BASE_URL || 'https://openrouter.ai/api/v1').replace(/\/+$/, '');
const N_PERGUNTAS = Math.min(15, Math.max(5, Number(process.env.QUIZ_PERGUNTAS) || 10));
const GBOOKS_KEY = (process.env.GOOGLE_BOOKS_API_KEY || '').trim();
const HOST = (process.env.HOST || '127.0.0.1').trim();
const TOKEN_TTL = 30 * 24 * 3600 * 1000; // 30 dias

const VALID_EX = new Set(['teste', 'guia', 'rsvp', 'schulte', 'flash', 'periferia', 'busca', 'treino']);

let DB = null;
let PUSH = null;

/* ---------- autenticação multiusuário ----------
   Token = uid.tokenVersion.exp36.hmac assinado com DB.authSecret.
   A cada requisição o servidor confirma no MySQL se o usuário está ativo e se token_version bate. */
const sign = s => crypto.createHmac('sha256', DB.authSecret).update(s).digest('base64url');
const safeEqual = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
};

function makeToken(uid, ver) {
  const exp = (Date.now() + TOKEN_TTL).toString(36);
  const payload = uid + '.' + ver + '.' + exp;
  return payload + '.' + sign(payload);
}

function parseToken(tok) {
  const m = /^(\d+)\.(\d+)\.([0-9a-z]+)\.([\w-]+)$/.exec(String(tok || ''));
  if (!m) return null;
  if (parseInt(m[3], 36) <= Date.now()) return null;
  const payload = m[1] + '.' + m[2] + '.' + m[3];
  if (!safeEqual(m[4], sign(payload))) return null;
  return { uid: Number(m[1]), ver: Number(m[2]) };
}

const bearer = req => (/^Bearer\s+(.+)$/i.exec(req.headers.authorization || '') || [])[1];

async function getAuthUser(req) {
  const tok = parseToken(bearer(req));
  if (!tok) return null;
  const [rows] = await DB.pool.query(
    'SELECT id, name, email, role, active, token_version, prefs, last_login_at, created_at FROM users WHERE id = ? LIMIT 1',
    [tok.uid]
  );
  const row = rows[0];
  if (!row || Number(row.active) !== 1 || Number(row.token_version) !== tok.ver) return null;
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    active: true,
    tokenVersion: Number(row.token_version),
    prefs: parseJsonCol(row.prefs) || {},
    lastLoginAt: row.last_login_at != null ? Number(row.last_login_at) : null,
    createdAt: Number(row.created_at)
  };
}

// limite de tentativas de login: 5 erros por IP a cada 15 minutos
const FAILS = new Map();
const clientIp = req => String(req.headers['x-forwarded-for'] || '').split(',').pop().trim() || req.socket.remoteAddress;
function loginBlocked(ip) {
  const f = FAILS.get(ip);
  if (f && f.until < Date.now()) { FAILS.delete(ip); return false; }
  return !!f && f.n >= 5;
}
function loginFailed(ip) {
  const f = FAILS.get(ip) || { n: 0, until: Date.now() + 15 * 60000 };
  f.n++;
  FAILS.set(ip, f);
}

/* ---------- utilidades e validações ---------- */
function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }
const countWords = s => s.trim().split(/\s+/).filter(Boolean).length;
const cleanBody = s => String(s || '').replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function cleanEmail(s) {
  const e = String(s || '').trim().toLowerCase();
  if (!EMAIL_RE.test(e) || e.length > 190) throw httpErr(400, 'Informe um e-mail válido.');
  return e;
}

function cleanName(s) {
  const n = String(s || '').trim().replace(/\s+/g, ' ').slice(0, 120);
  if (!n) throw httpErr(400, 'Informe o nome.');
  return n;
}

function checkPassword(s, label) {
  const p = String(s || '');
  if (p.length < 6) throw httpErr(400, (label || 'A senha') + ' precisa ter pelo menos 6 caracteres.');
  if (p.length > 200) throw httpErr(400, (label || 'A senha') + ' é longa demais.');
  return p;
}

function pubUser(row) {
  return {
    id: Number(row.id),
    name: row.name,
    email: row.email,
    role: row.role,
    active: row.active === undefined ? true : !!Number(row.active),
    prefs: parseJsonCol(row.prefs) || {},
    lastLoginAt: row.last_login_at != null ? Number(row.last_login_at) : (row.lastLoginAt != null ? Number(row.lastLoginAt) : null),
    createdAt: Number(row.created_at != null ? row.created_at : row.createdAt),
    resultCount: row.result_count != null ? Number(row.result_count) : undefined,
    textCount: row.text_count != null ? Number(row.text_count) : undefined
  };
}

function rowToText(row, user) {
  const isSeed = Number(row.is_seed) === 1;
  const isOwner = row.user_id != null && Number(row.user_id) === user.id;
  return {
    id: row.id,
    title: row.title,
    body: row.body,
    qs: parseJsonCol(row.qs),
    source: row.source,
    meta: parseJsonCol(row.meta),
    model: row.model || undefined,
    createdAt: Number(row.created_at),
    shared: isSeed,
    owned: isOwner,
    canManage: user.role === 'admin' || isOwner
  };
}

function sanitizePrefs(input, current) {
  const out = { ...(current || {}) };
  if (!input || typeof input !== 'object') return out;
  if (['light', 'sepia', 'dark'].includes(input.theme)) out.theme = input.theme;
  if (['open', 'collapsed'].includes(input.sidebar)) out.sidebar = input.sidebar;
  if (input.read && typeof input.read === 'object') {
    const r = { ...(out.read || {}) };
    if ([17, 19, 21, 23].includes(Number(input.read.size))) r.size = Number(input.read.size);
    if ([54, 62, 72].includes(Number(input.read.measure))) r.measure = Number(input.read.measure);
    if ([1.6, 1.8, 2.05].includes(Number(input.read.leading))) r.leading = Number(input.read.leading);
    if (typeof input.read.countdown === 'boolean') r.countdown = input.read.countdown;
    out.read = r;
  }
  if (['50', '75', '100', 50, 75, 100].includes(input.pf_w)) out.pf_w = String(input.pf_w);
  if (input.tr_bpm !== undefined) {
    const bpm = Math.round(Number(input.tr_bpm));
    if (Number.isFinite(bpm)) out.tr_bpm = Math.min(1000, Math.max(20, bpm));
  }
  if (input.tr_lvl && typeof input.tr_lvl === 'object') {
    const lvls = { ...(out.tr_lvl || {}) };
    for (const k of ['1', '2', '3', '4']) {
      if (input.tr_lvl[k] !== undefined) {
        const v = Math.round(Number(input.tr_lvl[k]));
        if (Number.isFinite(v) && v >= 1 && v <= 10) lvls[k] = v;
      }
    }
    out.tr_lvl = lvls;
  }
  if (typeof input.tr_help === 'boolean') out.tr_help = input.tr_help;
  if (input.notif && typeof input.notif === 'object') out.notif = cleanNotif(input.notif, out.notif);
  if (input.goal === null) delete out.goal;
  else if (input.goal && typeof input.goal === 'object') {
    const pages = Math.round(Number(input.goal.pages));
    if (['dia', 'semana'].includes(input.goal.period) && pages >= 1 && pages <= 5000) out.goal = { period: input.goal.period, pages };
  }
  return out;
}

function requireAdmin(user) {
  if (!user || user.role !== 'admin') throw httpErr(403, 'Acesso restrito a administradores.');
}

/* ---------- OpenRouter ---------- */
function parseModelJSON(content) {
  let s = String(content).trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(s); } catch (e) { /* tenta recortar */ }
  const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch (e) { /* cai no erro abaixo */ } }
  throw httpErr(502, 'O modelo respondeu em um formato inesperado. Tente de novo ou troque o OPENROUTER_MODEL no .env.');
}

async function chat(messages, temperature) {
  if (!API_KEY) throw httpErr(400, 'A chave da OpenRouter não está configurada. Preencha OPENROUTER_API_KEY no arquivo .env e reinicie o servidor.');
  const call = async jsonMode => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 120000);
    try {
      const body = { model: MODEL, messages, temperature };
      if (jsonMode) body.response_format = { type: 'json_object' };
      const res = await fetch(BASE_URL + '/chat/completions', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Authorization': 'Bearer ' + API_KEY, 'Content-Type': 'application/json', 'HTTP-Referer': 'http://localhost:' + PORT, 'X-Title': 'Sacada Leitura Rapida' },
        body: JSON.stringify(body)
      });
      const raw = await res.text();
      let data = null; try { data = JSON.parse(raw); } catch (e) { /* resposta não-JSON */ }
      return { res, data, raw };
    } catch (e) {
      throw httpErr(502, e.name === 'AbortError' ? 'A OpenRouter demorou demais para responder. Tente de novo.' : 'Não foi possível conectar à OpenRouter. Verifique a conexão com a internet.');
    } finally { clearTimeout(timer); }
  };
  let r = await call(true);
  if (r.res.status === 400) r = await call(false); // alguns modelos não aceitam response_format
  if (!r.res.ok) {
    const detail = (r.data && r.data.error && r.data.error.message) || r.raw.slice(0, 200);
    const map = { 401: 'A OpenRouter recusou a chave. Confira OPENROUTER_API_KEY no .env.', 402: 'Créditos insuficientes na conta da OpenRouter.', 404: 'Modelo "' + MODEL + '" não encontrado na OpenRouter. Confira OPENROUTER_MODEL no .env.', 429: 'Limite de requisições da OpenRouter atingido. Aguarde um pouco e tente de novo.' };
    throw httpErr(502, (map[r.res.status] || 'A OpenRouter retornou erro ' + r.res.status + '.') + (detail ? ' Detalhe: ' + detail : ''));
  }
  const content = r.data && r.data.choices && r.data.choices[0] && r.data.choices[0].message && r.data.choices[0].message.content;
  if (!content) throw httpErr(502, 'A OpenRouter respondeu sem conteúdo. Tente de novo.');
  return parseModelJSON(content);
}

const SYSTEM = 'Você é um especialista em avaliação de leitura e escreve em português do Brasil. Responda somente com JSON válido, sem texto fora do JSON.';

function validQuestions(obj) {
  const list = Array.isArray(obj && obj.perguntas) ? obj.perguntas : [];
  const out = [];
  for (const p of list) {
    if (!p || typeof p.pergunta !== 'string' || !Array.isArray(p.opcoes) || p.opcoes.length !== 4) continue;
    const ops = p.opcoes.map(o => String(o).trim());
    const c = Number(p.correta);
    if (ops.some(o => !o) || new Set(ops.map(o => o.toLowerCase())).size !== 4 || !Number.isInteger(c) || c < 0 || c > 3) continue;
    const order = shuffle([0, 1, 2, 3]);
    out.push({ q: p.pergunta.trim(), o: order.map(i => ops[i]), a: order.indexOf(c), tipo: p.tipo === 'inferencia' ? 'inferencia' : 'literal' });
  }
  return out;
}

async function generateQuiz(title, body) {
  const prompt = `Crie ${N_PERGUNTAS} perguntas de múltipla escolha para medir a compreensão de quem acabou de ler o texto abaixo uma única vez, sem poder consultá-lo.

Regras:
- Cada pergunta tem exatamente 4 alternativas e uma única correta.
- A resposta precisa estar no texto ou decorrer diretamente dele. Não cobre conhecimento externo.
- Cerca de 60% das perguntas sobre informações explícitas ("literal") e 40% sobre ideia principal, relações de causa e conclusões ("inferencia").
- Distribua as perguntas pelo começo, meio e fim do texto. Não repita o mesmo ponto em duas perguntas.
- Alternativas erradas plausíveis, do mesmo tipo e tamanho parecido com a correta. Não use "todas as anteriores" nem "nenhuma das anteriores".
- Evite detalhes irrelevantes que ninguém guardaria numa leitura normal.
- Não copie na pergunta a frase do texto que contém a resposta.

Formato da resposta:
{"perguntas":[{"pergunta":"...","opcoes":["...","...","...","..."],"correta":0,"tipo":"literal"}]}
"correta" é o índice (0 a 3) da alternativa certa. "tipo" é "literal" ou "inferencia".

Título: ${title}

Texto:
"""
${body}
"""`;
  for (let attempt = 0; attempt < 2; attempt++) {
    const qs = validQuestions(await chat([{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }], 0.4));
    if (qs.length >= 5) return qs;
  }
  throw httpErr(502, 'O modelo não devolveu perguntas válidas suficientes. Tente de novo ou troque o OPENROUTER_MODEL no .env.');
}

const TIPOS = { informativo: 'texto informativo de divulgação, com fatos e explicações', narrativo: 'narrativa de ficção curta, com personagens, lugares e acontecimentos concretos', tecnico: 'texto técnico-expositivo, com conceitos definidos e relações entre eles', opinativo: 'artigo de opinião, com uma tese clara e argumentos' };
const NIVEIS = { facil: 'vocabulário comum e frases curtas', medio: 'vocabulário de jornal, frases de tamanho variado', denso: 'vocabulário formal, frases longas e alta densidade de informação, como em livros acadêmicos e provas de concurso' };

async function generateText({ tema, tipo, palavras, nivel }, existingTitles) {
  const prompt = `Escreva um texto original para um teste de velocidade e compreensão de leitura.

- Tema: ${tema}
- Gênero: ${TIPOS[tipo]}
- Tamanho: cerca de ${palavras} palavras (entre ${Math.round(palavras * 0.9)} e ${Math.round(palavras * 1.1)})
- Dificuldade: ${NIVEIS[nivel]}
- Texto corrido em parágrafos, separados por uma linha em branco. Sem subtítulos, listas, markdown ou notas.
- Inclua informações específicas e verificáveis dentro do próprio texto (nomes, quantidades, sequências, causas), para permitir perguntas de compreensão.
- Em textos não ficcionais, use apenas fatos bem estabelecidos. Não invente números, datas ou citações.
- Escolha um recorte diferente destes títulos já existentes: ${existingTitles.length ? existingTitles.map(t => '"' + t + '"').join(', ') : '(nenhum)'}.

Formato da resposta:
{"titulo":"título curto, sem ponto final","texto":"parágrafo 1\\n\\nparágrafo 2"}`;
  const r = await chat([{ role: 'system', content: SYSTEM }, { role: 'user', content: prompt }], 0.9);
  const title = String(r.titulo || '').trim().slice(0, 120), body = cleanBody(r.texto);
  if (!title || countWords(body) < 80) throw httpErr(502, 'O modelo devolveu um texto curto demais ou sem título. Tente de novo.');
  return { title, body };
}

/* ---------- livros e registro de leitura ---------- */
const BOOK_STATUS = new Set(['lendo', 'quero', 'concluido']);
const MAX_PAGES = 20000;
const MAX_COVER = 300 * 1024;
const BOOK_COLS = `b.id, b.title, b.author, b.isbn, b.pages, b.start_page, b.status, b.cover IS NOT NULL AS has_cover, b.cover_v, b.created_at, DATE_FORMAT(b.finished_day, '%Y-%m-%d') AS finished_day,
  (SELECT COALESCE(SUM(l.pages), 0) FROM reading_logs l WHERE l.book_id = b.id) AS read_pages,
  (SELECT MAX(l.t) FROM reading_logs l WHERE l.book_id = b.id) AS last_t`;

function rowToBook(r) {
  return {
    id: Number(r.id),
    title: r.title,
    author: r.author,
    isbn: r.isbn || '',
    pages: Number(r.pages),
    startPage: Number(r.start_page),
    page: Number(r.start_page) + Number(r.read_pages),
    status: r.status,
    coverV: Number(r.has_cover) ? Number(r.cover_v) : 0,
    createdAt: Number(r.created_at),
    finishedDay: r.finished_day || null,
    lastLogAt: r.last_t != null ? Number(r.last_t) : null
  };
}

async function getBook(id, userId) {
  const [rows] = await DB.pool.query('SELECT ' + BOOK_COLS + ' FROM books b WHERE b.id = ? AND b.user_id = ? LIMIT 1', [id, userId]);
  if (!rows[0]) throw httpErr(404, 'Livro não encontrado.');
  return rowToBook(rows[0]);
}

// Trava o livro durante a alteração, para dois aparelhos não somarem páginas sobre o mesmo ponto.
async function withBook(id, userId, fn) {
  const conn = await DB.pool.getConnection();
  try {
    await conn.beginTransaction();
    const [rows] = await conn.query("SELECT id, title, author, isbn, pages, start_page, status, DATE_FORMAT(finished_day, '%Y-%m-%d') AS finished_day FROM books WHERE id = ? AND user_id = ? FOR UPDATE", [id, userId]);
    if (!rows[0]) throw httpErr(404, 'Livro não encontrado.');
    const book = rows[0];
    const sumLogs = async () => {
      const [[s]] = await conn.query('SELECT COALESCE(SUM(pages), 0) AS n FROM reading_logs WHERE book_id = ?', [id]);
      return Number(s.n);
    };
    const out = await fn(conn, book, sumLogs);
    await conn.commit();
    return out;
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally { conn.release(); }
}

function intIn(v, min, max, msg) {
  const n = Number(v);
  if (v === '' || v == null || !Number.isInteger(n) || n < min || n > max) throw httpErr(400, msg);
  return n;
}

function cleanIsbn(s) {
  const n = String(s || '').replace(/[\s-]/g, '').toUpperCase();
  return /^(\d{9}[\dX]|\d{13})$/.test(n) ? n : null;
}

// Valida os campos do livro; readPages são as páginas já registradas nele.
function checkBook(b, readPages) {
  const title = String(b.title || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  if (!title) throw httpErr(400, 'Informe o título do livro.');
  const author = String(b.author || '').trim().replace(/\s+/g, ' ').slice(0, 200);
  const pages = intIn(b.pages, 1, MAX_PAGES, 'Informe o total de páginas do livro (de 1 a 20.000).');
  const status = BOOK_STATUS.has(b.status) ? b.status : 'lendo';
  let startPage = intIn(b.startPage || 0, 0, MAX_PAGES, 'A página inicial é inválida.');
  if (status === 'concluido' && !readPages) startPage = pages;
  const page = startPage + readPages;
  if (page > pages) throw httpErr(400, 'O total de páginas (' + pages + ') é menor que a página em que você já está (' + page + ').');
  if (page === pages && status !== 'concluido') throw httpErr(400, 'Este livro já está na última página. Marque-o como concluído ou diminua a página inicial.');
  let finishedDay = null;
  if (status === 'concluido') {
    if (!b.finishedDay) throw httpErr(400, 'Informe a data em que você concluiu o livro.');
    finishedDay = checkDay(b.finishedDay, 'conclusão');
  }
  return { title, author, isbn: cleanIsbn(b.isbn), pages, startPage, status, finishedDay };
}

// O dia vem do navegador, porque o servidor pode estar em outro fuso (UTC em contêiner).
function checkDay(s, what = 'leitura') {
  const day = String(s || '');
  const d = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(day + 'T00:00:00Z') : null;
  if (!d || isNaN(d) || d.toISOString().slice(0, 10) !== day || day < '2000-01-01') throw httpErr(400, 'Data de ' + what + ' inválida.');
  if (day > new Date(Date.now() + 14 * 3600000).toISOString().slice(0, 10)) throw httpErr(400, 'A data de ' + what + ' não pode estar no futuro.');
  return day;
}

function imageType(buf) {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length > 8 && buf.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') return 'image/png';
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

/* Capa recebida no cadastro: undefined = não mexe, null = remove,
   { data } = imagem enviada (data URL), { gb } = id do volume no Google Books, { ol } = id numérico de capa da Open Library. */
async function resolveCover(c) {
  if (c === undefined) return { set: false };
  if (c === null) return { set: true, buf: null, type: null };
  if (c.data) {
    const m = /^data:image\/[a-z]+;base64,([A-Za-z0-9+/=]+)$/.exec(String(c.data));
    const buf = m ? Buffer.from(m[1], 'base64') : Buffer.alloc(0);
    const type = imageType(buf);
    if (!type) throw httpErr(400, 'A capa precisa ser uma imagem JPEG, PNG ou WebP.');
    if (buf.length > MAX_COVER) throw httpErr(400, 'A imagem da capa é grande demais (limite de 300 KB).');
    return { set: true, buf, type };
  }
  let urls;
  if (typeof c.gb === 'string' && /^[\w-]{6,24}$/.test(c.gb)) {
    urls = ['&fife=w400', '&zoom=1'].map(s => 'https://books.google.com/books/content?id=' + c.gb + '&printsec=frontcover&img=1' + s);
  } else if (Number.isInteger(Number(c.ol)) && Number(c.ol) > 0) {
    urls = ['L', 'M'].map(s => 'https://covers.openlibrary.org/b/id/' + Number(c.ol) + '-' + s + '.jpg?default=false');
  } else throw httpErr(400, 'Capa inválida.');
  for (const url of urls) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(10000), headers: OL_HEADERS });
      if (!r.ok) continue;
      const buf = Buffer.from(await r.arrayBuffer()), type = imageType(buf);
      if (type === 'image/png' && c.gb) {
        // no tamanho grande, o Google às vezes devolve um recorte deitado ou o aviso "sem imagem" (575 px)
        const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
        if (w > 400 || h < w) continue;
      }
      if (type && buf.length <= MAX_COVER) return { set: true, buf, type };
    } catch (e) { /* tenta o tamanho menor */ }
  }
  return { set: false, warning: 'Livro salvo, mas não foi possível baixar a capa. Você pode enviar uma imagem ao editar o livro.' };
}

// o catálogo repete o mesmo autor com e sem acento
function uniqueNames(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).filter(n => {
    const k = String(n).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    return !seen.has(k) && seen.add(k);
  });
}

const OL_HEADERS = { 'User-Agent': 'Mozilla/5.0 (compatible; book-search)' };
async function getJson(url, headers) {
  const r = await fetch(url, { signal: AbortSignal.timeout(12000), headers: { ...OL_HEADERS, ...headers } });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}

/* Google Books primeiro (se houver chave); a Open Library entra quando ele falha,
   não acha nada ou, na busca por ISBN, não traz a capa ou o total de páginas. */
async function searchBooks(q) {
  const isbn = cleanIsbn(q);
  let list = [];
  if (GBOOKS_KEY) {
    try { list = await searchGoogle(q, isbn); }
    catch (e) { console.warn('Google Books indisponível, usando a Open Library: ' + e.message); }
  }
  if (!list.length) return searchOpenLibrary(isbn || q, isbn);
  if (isbn && (!list[0].cover || !list[0].pages)) {
    const alt = (await searchOpenLibrary(isbn, isbn).catch(() => []))[0];
    if (alt) list[0] = { ...list[0], cover: list[0].cover || alt.cover, pages: list[0].pages || alt.pages };
  }
  return list;
}

async function searchGoogle(q, isbn) {
  // country é necessário quando o Google não consegue localizar o IP do servidor
  const params = new URLSearchParams({ q: isbn ? 'isbn:' + isbn : q, maxResults: '10', printType: 'books', country: 'BR', fields: 'items(id,volumeInfo(title,authors,pageCount,publisher,publishedDate,industryIdentifiers,imageLinks/thumbnail))' });
  const data = await getJson('https://www.googleapis.com/books/v1/volumes?' + params, { 'X-Goog-Api-Key': GBOOKS_KEY });
  return (Array.isArray(data.items) ? data.items : []).filter(i => i.volumeInfo && i.volumeInfo.title).map(i => {
    const v = i.volumeInfo, ids = v.industryIdentifiers || [];
    const id13 = ids.find(x => x.type === 'ISBN_13') || ids.find(x => x.type === 'ISBN_10');
    return {
      title: String(v.title).trim().slice(0, 200),
      author: uniqueNames(v.authors).slice(0, 2).join(', ').slice(0, 200),
      pages: Number(v.pageCount) || null,
      edition: [v.publisher, String(v.publishedDate || '').slice(0, 4)].filter(Boolean).join(', ').slice(0, 120),
      cover: v.imageLinks ? { gb: i.id } : null,
      isbn: isbn || cleanIsbn(id13 && id13.identifier) || ''
    };
  });
}

async function searchOpenLibrary(term, isbn) {
  const params = new URLSearchParams({ limit: '8', lang: 'pt', fields: 'key,title,author_name,cover_i,number_of_pages_median,editions,editions.title,editions.cover_i' });
  params.set(isbn ? 'isbn' : 'q', term);
  let data, edition;
  try {
    [data, edition] = await Promise.all([
      getJson('https://openlibrary.org/search.json?' + params),
      isbn ? getJson('https://openlibrary.org/isbn/' + isbn + '.json').catch(() => null) : null
    ]);
  } catch (e) {
    throw httpErr(502, 'O catálogo de livros não respondeu. Tente de novo ou preencha os dados manualmente.');
  }
  return (Array.isArray(data && data.docs) ? data.docs : []).filter(d => d && d.title).map(d => {
    const ed = (d.editions && d.editions.docs && d.editions.docs[0]) || {};
    const ol = Number(ed.cover_i) || Number(d.cover_i);
    const exact = Number(edition && edition.number_of_pages) || 0;
    return {
      title: String(ed.title || d.title).trim().slice(0, 200),
      author: uniqueNames(d.author_name).slice(0, 2).join(', ').slice(0, 200),
      pages: exact || Number(d.number_of_pages_median) || null,
      edition: '',
      cover: ol > 0 ? { ol } : null,
      isbn: isbn || ''
    };
  });
}

async function booksApi(req, res, url, user) {
  const p = url.pathname, m = req.method, pool = DB.pool;

  if (p === '/api/livros' && m === 'GET') {
    const [books] = await pool.query('SELECT ' + BOOK_COLS + ' FROM books b WHERE b.user_id = ? ORDER BY b.created_at DESC, b.id DESC', [user.id]);
    const [days] = await pool.query("SELECT DATE_FORMAT(day, '%Y-%m-%d') AS d, SUM(pages) AS n FROM reading_logs WHERE user_id = ? GROUP BY day ORDER BY day", [user.id]);
    const [logs] = await pool.query("SELECT id, book_id, DATE_FORMAT(day, '%Y-%m-%d') AS d, pages, t FROM reading_logs WHERE user_id = ? ORDER BY day DESC, id DESC LIMIT 60", [user.id]);
    return send(res, 200, {
      books: books.map(rowToBook),
      days: days.map(r => ({ day: r.d, pages: Number(r.n) })),
      logs: logs.map(r => ({ id: Number(r.id), bookId: Number(r.book_id), day: r.d, pages: Number(r.pages), t: Number(r.t) }))
    });
  }

  if (p === '/api/livros/busca' && m === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().slice(0, 120);
    if (q.length < 2) throw httpErr(400, 'Digite o título ou o ISBN do livro.');
    return send(res, 200, await searchBooks(q));
  }

  if (p === '/api/livros' && m === 'POST') {
    const b = await readBody(req);
    const v = checkBook(b, 0);
    const c = await resolveCover(b.cover === null ? undefined : b.cover);
    const now = Date.now();
    const [r] = await pool.query(
      'INSERT INTO books (user_id, title, author, isbn, pages, start_page, status, cover, cover_type, cover_v, created_at, updated_at, finished_day) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [user.id, v.title, v.author, v.isbn, v.pages, v.startPage, v.status, c.buf || null, c.type || null, now, now, now, v.finishedDay]
    );
    return send(res, 201, { book: await getBook(r.insertId, user.id), warning: c.warning });
  }

  const mb = p.match(/^\/api\/livros\/(\d+)(\/capa|\/leituras)?$/);
  if (mb) {
    const id = Number(mb[1]);

    if (mb[2] === '/capa' && m === 'GET') {
      const [rows] = await pool.query('SELECT cover, cover_type FROM books WHERE id = ? AND user_id = ? LIMIT 1', [id, user.id]);
      if (!rows[0] || !rows[0].cover) throw httpErr(404, 'Este livro não tem capa.');
      res.writeHead(200, { 'Content-Type': rows[0].cover_type, 'Content-Length': rows[0].cover.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
      return res.end(rows[0].cover);
    }

    if (mb[2] === '/leituras' && m === 'POST') {
      const b = await readBody(req);
      const day = checkDay(b.day);
      const out = await withBook(id, user.id, async (conn, book, sumLogs) => {
        const total = Number(book.pages), cur = Number(book.start_page) + await sumLogs();
        if (cur >= total) throw httpErr(400, 'Você já chegou à última página deste livro.');
        let n;
        if (b.page != null) {
          const page = intIn(b.page, 1, MAX_PAGES, 'Informe a página em que você parou.');
          if (page <= cur) throw httpErr(400, 'Você já está na página ' + cur + '. Informe uma página maior, ou exclua o último registro para corrigir.');
          n = page - cur;
        } else n = intIn(b.pages, 1, MAX_PAGES, 'Informe quantas páginas você leu.');
        if (cur + n > total) throw httpErr(400, 'O livro tem ' + total + ' páginas e você está na ' + cur + '. Confira o número informado.');
        const now = Date.now(), done = cur + n === total;
        await conn.query('INSERT INTO reading_logs (user_id, book_id, day, pages, t) VALUES (?, ?, ?, ?, ?)', [user.id, id, day, n, now]);
        // o último registro lançado pode ser de um dia anterior; a conclusão é o dia mais recente de leitura
        const [[last]] = await conn.query("SELECT DATE_FORMAT(MAX(day), '%Y-%m-%d') AS d FROM reading_logs WHERE book_id = ?", [id]);
        await conn.query('UPDATE books SET status = ?, finished_day = ?, updated_at = ? WHERE id = ?', [done ? 'concluido' : 'lendo', done ? last.d : null, now, id]);
        return { pages: n, finished: done };
      });
      return send(res, 201, { ...out, book: await getBook(id, user.id) });
    }

    if (!mb[2] && m === 'PATCH') {
      const b = await readBody(req);
      await getBook(id, user.id); // confere o dono antes de baixar a capa
      const c = await resolveCover(b.cover);
      await withBook(id, user.id, async (conn, book, sumLogs) => {
        const v = checkBook({ title: book.title, author: book.author, isbn: book.isbn, pages: book.pages, startPage: book.start_page, status: book.status, finishedDay: book.finished_day, ...b }, await sumLogs());
        const now = Date.now();
        const sets = ['title = ?', 'author = ?', 'isbn = ?', 'pages = ?', 'start_page = ?', 'status = ?', 'finished_day = ?', 'updated_at = ?'];
        const params = [v.title, v.author, v.isbn, v.pages, v.startPage, v.status, v.finishedDay, now];
        if (c.set) { sets.push('cover = ?', 'cover_type = ?', 'cover_v = ?'); params.push(c.buf, c.type, now); }
        await conn.query('UPDATE books SET ' + sets.join(', ') + ' WHERE id = ?', [...params, id]);
      });
      return send(res, 200, { book: await getBook(id, user.id), warning: c.warning });
    }

    if (!mb[2] && m === 'DELETE') {
      const [r] = await pool.query('DELETE FROM books WHERE id = ? AND user_id = ?', [id, user.id]);
      if (!r.affectedRows) throw httpErr(404, 'Livro não encontrado.');
      return send(res, 200, { ok: true });
    }
  }

  const ml = p.match(/^\/api\/leituras\/(\d+)$/);
  if (ml && m === 'DELETE') {
    const [rows] = await pool.query('SELECT book_id FROM reading_logs WHERE id = ? AND user_id = ? LIMIT 1', [Number(ml[1]), user.id]);
    if (!rows[0]) throw httpErr(404, 'Registro não encontrado.');
    const bookId = Number(rows[0].book_id);
    await withBook(bookId, user.id, async (conn, book, sumLogs) => {
      await conn.query('DELETE FROM reading_logs WHERE id = ?', [Number(ml[1])]);
      const cur = Number(book.start_page) + await sumLogs();
      if (book.status === 'concluido' && cur < Number(book.pages)) {
        await conn.query('UPDATE books SET status = ?, finished_day = NULL, updated_at = ? WHERE id = ?', ['lendo', Date.now(), bookId]);
      }
    });
    return send(res, 200, { ok: true });
  }

  throw httpErr(404, 'Rota não encontrada.');
}

/* ---------- HTTP ---------- */
function send(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > 1e6) { reject(httpErr(413, 'Conteúdo grande demais (limite de 1 MB).')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { if (!chunks.length) return resolve({}); try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); } catch (e) { reject(httpErr(400, 'JSON inválido.')); } });
    req.on('error', reject);
  });
}

const newId = () => 't' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
function checkText(title, body) {
  if (!title) throw httpErr(400, 'Informe um título.');
  const n = countWords(body);
  if (n < 80) throw httpErr(400, 'O texto precisa de pelo menos 80 palavras (tem ' + n + ').');
  if (n > 6000) throw httpErr(400, 'O texto passa de 6.000 palavras. Divida-o em partes.');
}

async function getAdminUserById(id) {
  const [rows] = await DB.pool.query(
    `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at,
       (SELECT COUNT(*) FROM results r WHERE r.user_id = u.id) AS result_count,
       (SELECT COUNT(*) FROM texts t WHERE t.user_id = u.id) AS text_count
     FROM users u WHERE u.id = ? LIMIT 1`,
    [id]
  );
  return rows[0] ? pubUser(rows[0]) : null;
}

async function api(req, res, url) {
  const p = url.pathname, m = req.method;

  if (p === '/api/health' && m === 'GET') {
    try {
      await DB.pool.query('SELECT 1');
      return send(res, 200, { ok: true });
    } catch (e) {
      return send(res, 503, { ok: false });
    }
  }

  if (p === '/api/auth' && m === 'GET') {
    const u = await getAuthUser(req);
    return send(res, 200, { required: true, valid: !!u, user: u ? pubUser(u) : null });
  }

  if (p === '/api/login' && m === 'POST') {
    const ip = clientIp(req);
    if (loginBlocked(ip)) throw httpErr(429, 'Muitas tentativas erradas. Aguarde 15 minutos e tente de novo.');
    const b = await readBody(req);
    const email = String(b.email || '').trim().toLowerCase();
    const senha = String(b.senha || '');
    if (!EMAIL_RE.test(email) || !senha) throw httpErr(400, 'Informe e-mail e senha.');
    const [rows] = await DB.pool.query(
      'SELECT id, name, email, password_hash, role, active, token_version, prefs, last_login_at, created_at FROM users WHERE email = ? LIMIT 1',
      [email]
    );
    const row = rows[0];
    const valid = row ? await verifyPassword(senha, row.password_hash) : false;
    if (!row || !valid) {
      loginFailed(ip);
      await new Promise(r => setTimeout(r, 600));
      throw httpErr(401, 'E-mail ou senha incorretos.');
    }
    if (Number(row.active) !== 1) throw httpErr(403, 'Esta conta está desativada. Fale com o administrador.');
    FAILS.delete(ip);
    const now = Date.now();
    await DB.pool.query('UPDATE users SET last_login_at = ? WHERE id = ?', [now, row.id]);
    row.last_login_at = now;
    return send(res, 200, { token: makeToken(row.id, row.token_version), user: pubUser(row) });
  }

  const user = await getAuthUser(req);
  if (!user) {
    const e = httpErr(401, 'Sessão inválida ou expirada. Entre de novo.');
    e.auth = true;
    throw e;
  }

  if (p === '/api/me' && m === 'GET') return send(res, 200, { user: pubUser(user) });

  if (p === '/api/me/prefs' && m === 'PATCH') {
    const b = await readBody(req);
    const nextPrefs = sanitizePrefs(b, user.prefs);
    await DB.pool.query('UPDATE users SET prefs = ?, updated_at = ? WHERE id = ?', [JSON.stringify(nextPrefs), Date.now(), user.id]);
    return send(res, 200, { prefs: nextPrefs });
  }

  if (p === '/api/me/password' && m === 'POST') {
    const b = await readBody(req);
    const curPw = String(b.senhaAtual || '');
    const newPw = checkPassword(b.novaSenha, 'A nova senha');
    const [rows] = await DB.pool.query('SELECT password_hash, token_version FROM users WHERE id = ? LIMIT 1', [user.id]);
    if (!rows[0] || !(await verifyPassword(curPw, rows[0].password_hash))) throw httpErr(400, 'A senha atual está incorreta.');
    const hash = await hashPassword(newPw);
    const nextVer = Number(rows[0].token_version) + 1;
    await DB.pool.query('UPDATE users SET password_hash = ?, token_version = ?, updated_at = ? WHERE id = ?', [hash, nextVer, Date.now(), user.id]);
    return send(res, 200, { ok: true, token: makeToken(user.id, nextVer) });
  }

  if (p === '/api/status' && m === 'GET') return send(res, 200, { configured: !!API_KEY, model: MODEL, perguntas: N_PERGUNTAS });

  /* ---------- notificações ---------- */
  if (p === '/api/push' && m === 'GET') return send(res, 200, { publicKey: PUSH.publicKey });
  if (p === '/api/push/aparelho' && m === 'POST') {
    if (!(await PUSH.save(user.id, await readBody(req)))) throw httpErr(400, 'Este navegador usa um serviço de notificações não reconhecido.');
    return send(res, 201, { ok: true });
  }
  if (p === '/api/push/aparelho' && m === 'DELETE') {
    await PUSH.remove(user.id, (await readBody(req)).endpoint);
    return send(res, 200, { ok: true });
  }
  if (p === '/api/push/teste' && m === 'POST') {
    if (!(await PUSH.test(user.id, (await readBody(req)).endpoint))) throw httpErr(502, 'Não foi possível enviar a notificação de teste. Salve os lembretes de novo e repita.');
    return send(res, 200, { ok: true });
  }

  /* ---------- resultados do usuário ---------- */
  if (p === '/api/resultados') {
    if (m === 'GET') {
      const [rows] = await DB.pool.query('SELECT ex, t, payload FROM results WHERE user_id = ? ORDER BY t ASC, id ASC', [user.id]);
      return send(res, 200, rows.map(r => ({ ...(parseJsonCol(r.payload) || {}), ex: r.ex, t: Number(r.t) })));
    }
    if (m === 'POST') {
      const r = await readBody(req);
      if (!r || typeof r.ex !== 'string' || !VALID_EX.has(r.ex)) throw httpErr(400, 'Resultado inválido.');
      const t = Number.isFinite(Number(r.t)) ? Math.round(Number(r.t)) : Date.now();
      const payload = { ...r };
      delete payload.ex;
      delete payload.t;
      await DB.pool.query('INSERT INTO results (user_id, ex, t, payload) VALUES (?, ?, ?, ?)', [user.id, r.ex, t, JSON.stringify(payload)]);
      return send(res, 201, { ok: true });
    }
    if (m === 'DELETE') {
      await DB.pool.query('DELETE FROM results WHERE user_id = ?', [user.id]);
      return send(res, 200, { ok: true });
    }
  }

  /* ---------- textos (compartilhados + do usuário) ---------- */
  if (p === '/api/textos' && m === 'GET') {
    const [rows] = await DB.pool.query('SELECT * FROM texts WHERE is_seed = 1 OR user_id = ? ORDER BY created_at ASC, id ASC', [user.id]);
    return send(res, 200, rows.map(r => rowToText(r, user)));
  }

  if (p === '/api/textos' && m === 'POST') {
    const b = await readBody(req);
    const title = String(b.title || '').trim().slice(0, 120), body = cleanBody(b.body);
    checkText(title, body);
    const isSeed = (user.role === 'admin' && !!b.shared) ? 1 : 0;
    const ownerId = isSeed ? null : user.id;
    let qs = null, model = null, warning = null;
    if (b.quiz) {
      try { qs = await generateQuiz(title, body); model = MODEL; }
      catch (e) { warning = 'Texto salvo, mas o questionário falhou: ' + e.message; }
    }
    const id = newId(), now = Date.now();
    await DB.pool.query(
      'INSERT INTO texts (id, user_id, is_seed, title, body, qs, source, meta, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, ownerId, isSeed, title, body, qs ? JSON.stringify(qs) : null, 'manual', null, model, now]
    );
    const [rows] = await DB.pool.query('SELECT * FROM texts WHERE id = ? LIMIT 1', [id]);
    return send(res, 201, { text: rowToText(rows[0], user), warning });
  }

  if (p === '/api/textos/gerar' && m === 'POST') {
    const b = await readBody(req);
    const tema = String(b.tema || '').trim().slice(0, 200);
    if (!tema) throw httpErr(400, 'Informe um tema.');
    const tipo = TIPOS[b.tipo] ? b.tipo : 'informativo', nivel = NIVEIS[b.nivel] ? b.nivel : 'medio';
    const palavras = Math.min(1500, Math.max(200, Number(b.palavras) || 400));
    const [existingRows] = await DB.pool.query('SELECT title FROM texts WHERE is_seed = 1 OR user_id = ?', [user.id]);
    const g = await generateText({ tema, tipo, palavras, nivel }, existingRows.map(t => t.title));
    const qs = await generateQuiz(g.title, g.body);
    const isSeed = (user.role === 'admin' && !!b.shared) ? 1 : 0;
    const ownerId = isSeed ? null : user.id;
    const id = newId(), now = Date.now(), meta = { tema, tipo, nivel };
    await DB.pool.query(
      'INSERT INTO texts (id, user_id, is_seed, title, body, qs, source, meta, model, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      [id, ownerId, isSeed, g.title, g.body, JSON.stringify(qs), 'ia', JSON.stringify(meta), MODEL, now]
    );
    const [rows] = await DB.pool.query('SELECT * FROM texts WHERE id = ? LIMIT 1', [id]);
    return send(res, 201, { text: rowToText(rows[0], user) });
  }

  const mt = p.match(/^\/api\/textos\/([\w-]+)(\/questionario)?$/);
  if (mt) {
    const [rows] = await DB.pool.query('SELECT * FROM texts WHERE id = ? LIMIT 1', [mt[1]]);
    const row = rows[0];
    if (!row) throw httpErr(404, 'Texto não encontrado.');
    const isSeed = Number(row.is_seed) === 1;
    const isOwner = row.user_id != null && Number(row.user_id) === user.id;
    if (!isSeed && !isOwner && user.role !== 'admin') throw httpErr(404, 'Texto não encontrado.');
    if (!isOwner && user.role !== 'admin') throw httpErr(403, 'Você não tem permissão para alterar este texto.');

    if (mt[2] && m === 'POST') {
      const qs = await generateQuiz(row.title, row.body);
      await DB.pool.query('UPDATE texts SET qs = ?, model = ? WHERE id = ?', [JSON.stringify(qs), MODEL, row.id]);
      const [fresh] = await DB.pool.query('SELECT * FROM texts WHERE id = ? LIMIT 1', [row.id]);
      if (!fresh[0]) throw httpErr(404, 'Texto não encontrado.');
      return send(res, 200, { text: rowToText(fresh[0], user) });
    }
    if (!mt[2] && m === 'DELETE') {
      await DB.pool.query('DELETE FROM texts WHERE id = ?', [row.id]);
      return send(res, 200, { ok: true });
    }
  }

  /* ---------- livros e registro de leitura ---------- */
  if (/^\/api\/(livros|leituras)(\/|$)/.test(p)) return booksApi(req, res, url, user);

  /* ---------- administração de usuários ---------- */
  if (p === '/api/admin/users' && m === 'GET') {
    requireAdmin(user);
    const [rows] = await DB.pool.query(
      `SELECT u.id, u.name, u.email, u.role, u.active, u.last_login_at, u.created_at,
         (SELECT COUNT(*) FROM results r WHERE r.user_id = u.id) AS result_count,
         (SELECT COUNT(*) FROM texts t WHERE t.user_id = u.id) AS text_count
       FROM users u
       ORDER BY u.role = 'admin' DESC, u.created_at ASC, u.id ASC`
    );
    return send(res, 200, rows.map(pubUser));
  }

  if (p === '/api/admin/users' && m === 'POST') {
    requireAdmin(user);
    const b = await readBody(req);
    const name = cleanName(b.name);
    const email = cleanEmail(b.email);
    const password = checkPassword(b.password);
    const role = b.role === 'admin' ? 'admin' : 'user';
    const hash = await hashPassword(password);
    const now = Date.now();
    try {
      const [r] = await DB.pool.query(
        'INSERT INTO users (name, email, password_hash, role, active, token_version, prefs, created_at, updated_at) VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?)',
        [name, email, hash, role, JSON.stringify({}), now, now]
      );
      return send(res, 201, { user: await getAdminUserById(r.insertId) });
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') throw httpErr(409, 'Já existe um usuário cadastrado com este e-mail.');
      throw e;
    }
  }

  const mus = p.match(/^\/api\/admin\/users\/(\d+)\/stats$/);
  if (mus && m === 'GET') {
    requireAdmin(user);
    const targetId = Number(mus[1]);
    const target = await getAdminUserById(targetId);
    if (!target) throw httpErr(404, 'Usuário não encontrado.');

    const [resRows] = await DB.pool.query(
      'SELECT ex, t, payload FROM results WHERE user_id = ? ORDER BY t ASC, id ASC',
      [targetId]
    );
    const userResults = resRows.map(r => ({ ...(parseJsonCol(r.payload) || {}), ex: r.ex, t: Number(r.t) }));

    const [ownedRows] = await DB.pool.query(
      'SELECT id, title, body, qs, source, meta, model, created_at FROM texts WHERE user_id = ? ORDER BY created_at DESC, id DESC',
      [targetId]
    );
    const userTexts = ownedRows.map(r => {
      const qs = parseJsonCol(r.qs);
      return {
        id: r.id,
        title: r.title,
        source: r.source,
        meta: parseJsonCol(r.meta),
        model: r.model || undefined,
        words: countWords(r.body),
        quizCount: Array.isArray(qs) ? qs.length : 0,
        createdAt: Number(r.created_at)
      };
    });

    const [titleRows] = await DB.pool.query(
      'SELECT id, title FROM texts WHERE is_seed = 1 OR user_id = ?',
      [targetId]
    );
    const textTitles = {};
    for (const r of titleRows) textTitles[r.id] = r.title;

    return send(res, 200, {
      user: target,
      results: userResults,
      texts: userTexts,
      textTitles
    });
  }

  const mu = p.match(/^\/api\/admin\/users\/(\d+)$/);
  if (mu) {
    requireAdmin(user);
    const targetId = Number(mu[1]);
    const [existingRows] = await DB.pool.query('SELECT * FROM users WHERE id = ? LIMIT 1', [targetId]);
    const target = existingRows[0];
    if (!target) throw httpErr(404, 'Usuário não encontrado.');

    if (m === 'PATCH') {
      const b = await readBody(req);
      const sets = [], params = [];
      let bumpToken = false;

      if (b.name !== undefined) { sets.push('name = ?'); params.push(cleanName(b.name)); }
      if (b.email !== undefined) { sets.push('email = ?'); params.push(cleanEmail(b.email)); }
      if (b.role !== undefined) {
        const nextRole = b.role === 'admin' ? 'admin' : 'user';
        if (targetId === user.id && nextRole !== 'admin') throw httpErr(400, 'Você não pode remover o próprio perfil de administrador.');
        if (nextRole !== target.role) bumpToken = true;
        sets.push('role = ?');
        params.push(nextRole);
      }
      if (b.active !== undefined) {
        const nextActive = b.active ? 1 : 0;
        if (targetId === user.id && !nextActive) throw httpErr(400, 'Você não pode desativar a própria conta.');
        if (!nextActive && Number(target.active) === 1) bumpToken = true;
        sets.push('active = ?');
        params.push(nextActive);
      }
      if (b.password !== undefined && String(b.password) !== '') {
        const hash = await hashPassword(checkPassword(b.password));
        sets.push('password_hash = ?');
        params.push(hash);
        bumpToken = true;
      }
      if (!sets.length) return send(res, 200, { user: await getAdminUserById(targetId) });
      if (bumpToken) sets.push('token_version = token_version + 1');
      sets.push('updated_at = ?');
      params.push(Date.now(), targetId);
      try {
        await DB.pool.query('UPDATE users SET ' + sets.join(', ') + ' WHERE id = ?', params);
      } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') throw httpErr(409, 'Já existe um usuário cadastrado com este e-mail.');
        throw e;
      }
      return send(res, 200, { user: await getAdminUserById(targetId) });
    }

    if (m === 'DELETE') {
      if (targetId === user.id) throw httpErr(400, 'Você não pode excluir a própria conta.');
      await DB.pool.query('DELETE FROM users WHERE id = ?', [targetId]);
      return send(res, 200, { ok: true });
    }
  }

  throw httpErr(404, 'Rota não encontrada.');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json; charset=utf-8' };
const PUBLIC = path.join(ROOT, 'public');
// O service worker leva a versão da interface: qualquer mudança em public/ gera um sw.js diferente e o app se atualiza.
function serveWorker(res) {
  const hash = crypto.createHash('sha256');
  for (const f of fs.readdirSync(PUBLIC, { recursive: true }).map(String).sort()) {
    const file = path.join(PUBLIC, f);
    if (fs.statSync(file).isFile()) hash.update(f).update(fs.readFileSync(file));
  }
  const js = fs.readFileSync(path.join(PUBLIC, 'sw.js'), 'utf8').replace('__VERSAO__', hash.digest('hex').slice(0, 12));
  res.writeHead(200, { 'Content-Type': MIME['.js'], 'Cache-Control': 'no-cache' });
  res.end(js);
}

function serveStatic(req, res, url) {
  let rel; try { rel = decodeURIComponent(url.pathname); } catch (e) { rel = '/'; }
  if (rel === '/') rel = '/index.html';
  if (rel === '/sw.js') return serveWorker(res);
  const file = path.normalize(path.join(PUBLIC, rel));
  if (!file.startsWith(PUBLIC + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('Não encontrado'); }
  res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname.startsWith('/api/')) {
    api(req, res, url).catch(e => {
      if (!e.status) console.error(e);
      send(res, e.status || 500, { error: e.status ? e.message : 'Erro interno no servidor. Veja o terminal.', auth: e.auth || undefined });
    });
  } else if (req.method === 'GET' || req.method === 'HEAD') serveStatic(req, res, url);
  else { res.writeHead(405); res.end(); }
});

server.on('error', e => {
  if (e.code === 'EADDRINUSE') console.error('A porta ' + PORT + ' já está em uso. Mude PORT no .env ou feche o outro programa.');
  else console.error(e);
  process.exit(1);
});

async function main() {
  DB = await initDb({ rootDir: ROOT });
  PUSH = await createPush(DB.pool);
  PUSH.start();
  server.listen(PORT, HOST, () => {
    console.log('Sacada rodando em http://' + (HOST === '0.0.0.0' ? 'localhost' : HOST) + ':' + PORT);
    console.log('Persistência MySQL conectada. Acesso restrito a usuários cadastrados.');
    console.log(GBOOKS_KEY ? 'Busca de livros: Google Books, com a Open Library como reserva.' : 'Busca de livros: Open Library (GOOGLE_BOOKS_API_KEY vazia no .env).');
    console.log(API_KEY ? 'OpenRouter configurada. Modelo: ' + MODEL : 'OPENROUTER_API_KEY vazia no .env: geração de textos e questionários desativada.');
  });
}

function shutdown() {
  server.close(() => {
    if (DB) DB.close().finally(() => process.exit(0));
    else process.exit(0);
  });
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

main().catch(e => {
  console.error('Erro ao iniciar o Sacada:', e.message);
  process.exit(1);
});
