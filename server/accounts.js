// Accounts without passwords: a six-digit code by e-mail opens a session on one phone.
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { consentVersion, districts } from '../src/data.js';
import { fault, invalid } from './http.js';
import { sendCode } from './mail.js';
import { atomic, batch, limit, redis, run, scripts } from './redis.js';

const sessionSeconds = 180 * 86400;
const codeSeconds = 600;
const hash = value => createHash('sha256').update(value).digest('hex');
const same = (first, second) => timingSafeEqual(Buffer.from(hash(first)), Buffer.from(hash(second)));

export const keys = {
  account: id => 'khurs:account:' + id,
  email: email => 'khurs:email:' + hash(email),
  home: id => 'khurs:home:' + id,
  session: token => 'khurs:session:' + hash(token),
  sessions: id => 'khurs:sessions:' + id,
  code: email => 'khurs:code:' + hash(email),
  ticket: ticket => 'khurs:ticket:' + hash(ticket),
  tries: email => 'try:' + hash(email),
  people: 'khurs:people', // id -> name, e-mail, district
  homes: 'khurs:homes', // id -> short summary of the household
  admins: 'khurs:admins', // e-mail addresses that were given the admin right
  log: 'khurs:log',
  backup: 'khurs:backup' // when an owner last took a copy of everything
};

export function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (email.length > 254 || !/^[^\s@<>()[\]\\,;:"]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)) {
    throw invalid('И-мэйл хаягаа шалгана уу.');
  }
  return email;
}

function profile(body) {
  const { name = '', district = '', khoroo = null } = body;
  if (typeof name !== 'string' || name.trim().length > 80 || (district !== '' && !districts.includes(district)) ||
      (khoroo !== null && !(Number.isInteger(khoroo) && khoroo >= 1 && khoroo <= 50))) throw invalid();
  return { name: name.trim(), district, khoroo };
}
export const person = ({ email, name, district, khoroo, created }) => JSON.stringify({ email, name, district, khoroo, created });

/** The addresses in ADMIN_EMAILS always have the admin right. They give it to others from the app. */
export const owners = () => (process.env.ADMIN_EMAILS || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
const reviewer = email => Boolean(process.env.REVIEW_EMAIL) && email === process.env.REVIEW_EMAIL.trim().toLowerCase();

export async function isAdmin(email) {
  if (reviewer(email)) return false;
  return owners().includes(email) || await redis('SISMEMBER', keys.admins, email) === 1;
}
const visible = async ({ id, email, name, district, khoroo, consent }) =>
  ({ id, email, name, district, khoroo, consent: consent.version === consentVersion, admin: await isAdmin(email) });

// Vercel sets this header itself, so a visitor cannot choose it.
const addressOf = request => hash(request.headers.get('x-real-ip') || 'unknown').slice(0, 24);

export async function askCode(request, body) {
  const email = cleanEmail(body.email);
  // Phone networks put many people behind one address, so that limit is wide.
  await limit('from:' + addressOf(request), 100, 3600);
  await limit('wait:' + hash(email), 1, 30, 'Кодыг дөнгөж сая илгээсэн. 30 секундын дараа дахин хүснэ үү.');
  await limit('code:' + hash(email), 6, 3600, 'Энэ хаяг руу олон код илгээсэн байна. Нэг цагийн дараа дахин оролдоно уу.');
  // The store reviewers cannot read our mail, so their address has a fixed code.
  if (reviewer(email)) return;
  const code = String(randomInt(0, 1000000)).padStart(6, '0');
  await atomic([['SET', keys.code(email), hash(code + email), 'EX', codeSeconds], ['DEL', 'khurs:rate:' + keys.tries(email)]]);
  try {
    await sendCode(email, code);
  } catch (error) {
    await atomic([['DEL', keys.code(email)], ['DEL', 'khurs:rate:wait:' + hash(email)]]);
    throw error;
  }
}

async function openSession(account) {
  const token = account.id + '.' + randomBytes(32).toString('base64url');
  await atomic([
    ['SET', keys.session(token), account.id, 'EX', sessionSeconds],
    ['SADD', keys.sessions(account.id), hash(token)]
  ]);
  return { token, account: await visible(account) };
}

async function accountOf(email) {
  const id = await redis('GET', keys.email(email));
  const stored = id && await redis('GET', keys.account(id));
  return stored ? JSON.parse(stored) : null;
}

/** The right code signs in. For a new address it gives a ticket, and nothing else is stored until the person agrees. */
export async function checkCode(body) {
  const email = cleanEmail(body.email);
  const code = typeof body.code === 'string' ? body.code.replace(/\s/g, '') : '';
  if (!/^\d{6}$/.test(code)) throw fault(422, 'CODE', 'И-мэйлээр ирсэн 6 оронтой тоог оруулна уу.');
  await limit(keys.tries(email), 5, codeSeconds, 'Кодыг олон удаа буруу оруулсан байна. Шинэ код авна уу.');
  if (reviewer(email)) {
    if (!/^\d{6}$/.test(process.env.REVIEW_CODE || '') || !same(code, process.env.REVIEW_CODE)) throw fault(401, 'CODE', 'Код буруу байна.');
  } else {
    const stored = await redis('GET', keys.code(email));
    if (!stored) throw fault(401, 'EXPIRED', 'Кодын хугацаа дууссан байна. Шинэ код авна уу.');
    if (!same(hash(code + email), stored)) throw fault(401, 'CODE', 'Код буруу байна. И-мэйлээ дахин шалгана уу.');
    if (await redis('DEL', keys.code(email)) !== 1) throw fault(401, 'EXPIRED', 'Кодыг аль хэдийн ашигласан байна. Шинэ код авна уу.');
  }
  const account = await accountOf(email);
  if (account) return openSession(account);
  const ticket = randomBytes(32).toString('base64url');
  await redis('SET', keys.ticket(ticket), email, 'EX', 1800);
  return { ticket };
}

export async function register(body) {
  if (body.consent !== consentVersion) throw invalid('Үргэлжлүүлэхийн тулд нууцлалын бодлогыг зөвшөөрнө үү.');
  const details = profile(body);
  if (typeof body.ticket !== 'string' || !/^[\w-]{43}$/.test(body.ticket)) throw invalid();
  const email = await redis('GETDEL', keys.ticket(body.ticket));
  if (!email) throw fault(401, 'EXPIRED', 'Бүртгүүлэх хугацаа дууссан байна. Шинэ код авна уу.');
  const now = new Date().toISOString();
  const account = { id: randomUUID(), email, ...details, created: now, consent: { version: consentVersion, at: now } };
  await run(scripts.createAccount, [keys.email(email), keys.account(account.id), keys.people],
    [account.id, JSON.stringify(account), person(account)]);
  return openSession(await accountOf(email));
}

export async function signedIn(request) {
  const [, token, id] = /^Bearer (([\da-f-]{36})\.[\w-]{43})$/.exec(request.headers.get('authorization') || '') || [];
  const refused = fault(401, 'AUTH', 'Нэвтрэх хугацаа дууссан байна. Дахин нэвтэрнэ үү.');
  if (!token) throw refused;
  const [session, stored] = await batch([['GETEX', keys.session(token), 'EX', sessionSeconds], ['GET', keys.account(id)]]);
  if (session !== id || !stored) throw refused;
  return { account: JSON.parse(stored), token };
}

export async function signedInAdmin(request) {
  const { account } = await signedIn(request);
  if (!await isAdmin(account.email)) throw fault(403, 'ROLE', 'Энэ хэсэгт зөвхөн багийн админ нэвтэрнэ.');
  return account;
}

export async function signedInOwner(request) {
  const account = await signedInAdmin(request);
  if (!owners().includes(account.email)) throw fault(403, 'ROLE', 'Нөөц хуулбарыг зөвхөн үндсэн админ татна.');
  return account;
}

export const readAccount = async request => visible((await signedIn(request)).account);

export async function changeAccount(request, body) {
  const { account } = await signedIn(request);
  const next = { ...account, ...profile(body) };
  if (body.consent === consentVersion && account.consent.version !== consentVersion) {
    next.consent = { version: consentVersion, at: new Date().toISOString() };
  }
  const saved = await run(scripts.saveAccount, [keys.account(account.id), keys.people], [JSON.stringify(next), account.id, person(next)]);
  if (saved !== 1) throw fault(401, 'AUTH', 'Энэ бүртгэл устгагдсан байна.');
  return visible(next);
}

export async function signOut(request, everywhere) {
  const { account, token } = await signedIn(request);
  const list = new Set([hash(token), ...(everywhere ? await redis('SMEMBERS', keys.sessions(account.id)) : [])]);
  await atomic([['SREM', keys.sessions(account.id), ...list], ['DEL', ...[...list].map(item => 'khurs:session:' + item)]]);
}

/** Removes everything that belongs to the person. Monitoring points they entered for the team stay with the team. */
export async function removeAccount(request) {
  const { id, email } = (await signedIn(request)).account;
  const [sessions, log] = await batch([['SMEMBERS', keys.sessions(id)], ['LRANGE', keys.log, 0, -1]]);
  const about = log.filter(row => { const entry = JSON.parse(row); return entry.email === email || entry.household === id; });
  await atomic([
    ['DEL', keys.account(id), keys.email(email), keys.home(id), keys.sessions(id), keys.code(email), 'khurs:rate:home:' + id, ...sessions.map(item => 'khurs:session:' + item)],
    ['HDEL', keys.people, id], ['HDEL', keys.homes, id], ['SREM', keys.admins, email],
    ...about.map(row => ['LREM', keys.log, 0, row])
  ]);
}

/** The team can look up which admin did what. The newest 500 entries are kept. */
export const note = (account, entry) => batch([
  ['LPUSH', keys.log, JSON.stringify({ at: new Date().toISOString(), by: account.id, ...entry })],
  ['LTRIM', keys.log, 0, 499]
]);
