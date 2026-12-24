// Who is signed in on this phone, and the calls to the server that need it. No page elements here.
import { aboutPhone, apiUrl, hasTeamApi, inApp } from './native.js';

const key = 'hursurh-account-v1';
/** The packed app has no accounts unless it was built with the server's address. */
export const accountsReady = hasTeamApi;

function read() {
  try { return JSON.parse(localStorage.getItem(key)); } catch { return null; }
}
export const currentAccount = () => read()?.account ?? null;

function write(session) {
  try {
    if (session) localStorage.setItem(key, JSON.stringify(session));
    else localStorage.removeItem(key);
  } catch {
    if (session) throw Object.assign(new Error('Нэвтрэлтийг энэ төхөөрөмжид хадгалж чадсангүй. Хөтчийн тохиргоогоо шалгана уу.'), { code: 'STORAGE' });
  }
  dispatchEvent(new Event('account:change'));
}
/** Runs when someone signs in or out here or in another tab. */
export function onAccountChange(listener) {
  addEventListener('account:change', listener);
  addEventListener('storage', event => { if (event.key === key) listener(); });
}
export const forgetSession = () => write(null);

export async function call(path, { method = 'GET', body } = {}) {
  // The server tells an installed app when it has become too old. A website is always the newest.
  const { platform, version } = inApp ? await aboutPhone() : {};
  const token = read()?.token;
  let response;
  try {
    response = await fetch(apiUrl('/api/' + path), {
      method,
      headers: { ...(version ? { 'X-App': platform + '/' + version } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout?.(15000)
    });
  } catch {
    throw Object.assign(new Error('Сервертэй холбогдож чадсангүй. Интернет холболтоо шалгаад дахин оролдоно уу.'), { code: 'NETWORK' });
  }
  const answer = await response.json().catch(() => null);
  if (response.ok && answer) return answer;
  // The session ended or the account was deleted on another phone.
  if (answer?.code === 'AUTH' && token && read()?.token === token) forgetSession();
  throw Object.assign(new Error(answer?.message || 'Сервер түр ажиллахгүй байна. Дараа дахин оролдоно уу.'), { code: answer?.code || 'UNAVAILABLE' });
}

const post = body => call('account', { method: 'POST', body });
function remember(session) {
  write(session);
  return session.account;
}
export const askCode = email => post({ action: 'code', email });
/** Resolves to { account } for someone who has one, or to { ticket } for a new address. */
export async function enterCode(email, code) {
  const answer = await post({ action: 'verify', email, code });
  return answer.ticket ? answer : { account: remember(answer) };
}
export const register = async details => remember(await post({ action: 'register', ...details }));

function update(account) {
  const session = read();
  if (session) write({ ...session, account });
  return account;
}
export const refreshAccount = async () => update((await call('account')).account);
export const saveAccount = async details => update((await call('account', { method: 'PATCH', body: details })).account);
export async function signOut(everywhere = false) {
  await post({ action: 'signout', everywhere });
  forgetSession();
}
export async function deleteAccount() {
  await call('account', { method: 'DELETE' });
  forgetSession();
}
