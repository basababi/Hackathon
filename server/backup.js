// A copy of the whole team database for an owner to keep, and putting it back into an empty database.
import { cleanEmail, keys, person } from './accounts.js';
import { fault } from './http.js';
import { batch, redis, run, scripts } from './redis.js';
import { homeBrief, validateHome } from '../src/home-store.js';
import { allowedFields, validEntity } from '../src/schema.js';

export const databaseKey = 'khurs:workspace:v1';
export const backupFormat = 'hursurh.team-backup';
const collections = ['sites', 'records', 'reminders'];
const accountId = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/;
// The host refuses answers over 4.5 MB, so the copy travels in parts. One household takes at most half a megabyte.
const partBytes = 3 * 1024 * 1024;

/** The accounts after the one numbered `after`, as many as fit. The first part also has the team's own records. */
export async function backupPart(after = '', room = partBytes) {
  const waiting = (await redis('HKEYS', keys.people)).sort().filter(id => id > after);
  const ids = waiting.slice(0, 200);
  const sizes = ids.length ? await batch(ids.map(id => ['HSTRLEN', keys.home(id), 'state'])) : [];
  let count = 0;
  for (let bytes = 0; count < ids.length && (!count || bytes + sizes[count] <= room); count++) bytes += sizes[count];
  const rows = count ? await batch(ids.slice(0, count).flatMap(id => [['GET', keys.account(id)], ['HGET', keys.home(id), 'state']])) : [];
  const households = [];
  for (let i = 0; i < rows.length; i += 2) {
    // Someone may have deleted their account between the two calls.
    if (rows[i]) households.push({ account: JSON.parse(rows[i]), state: rows[i + 1] ? JSON.parse(rows[i + 1]) : null });
  }
  const part = { households, next: count < waiting.length ? ids[count - 1] : null };
  if (after) return part;
  const [workspace, admins] = await batch([['GET', databaseKey], ['SMEMBERS', keys.admins]]);
  return { ...part, workspace: workspace ? JSON.parse(workspace) : null, admins };
}

export function checkBackup(file) {
  const bad = part => fault(422, 'INVALID', 'Нөөц файлын бүтэц буруу байна: ' + part);
  if (file?.format !== backupFormat || file.version !== 1 || !Array.isArray(file.households) || !Array.isArray(file.admins)) throw bad('толгой хэсэг');
  file.households.forEach((row, i) => {
    const { account, state } = row ?? {};
    let valid = allowedFields(account ?? null, ['id', 'email', 'name', 'district', 'khoroo', 'created', 'consent']) &&
      accountId.test(account.id) && typeof account.consent?.version === 'string';
    try {
      valid &&= cleanEmail(account.email) === account.email;
      if (state) validateHome(state);
    } catch { valid = false; }
    if (!valid) throw bad(`${i + 1}-р өрх`);
  });
  file.admins.forEach(cleanEmail);
  if (file.workspace && !collections.every(key => Array.isArray(file.workspace[key]) &&
      file.workspace[key].every(row => row && validEntity(key, row, row.id)))) throw bad('багийн бүртгэл');
  return file;
}

/** Adds what is missing and never replaces what is there, so running it twice is safe. */
export async function restoreBackup(file) {
  checkBackup(file);
  const done = { accounts: 0, homes: 0, skipped: 0, workspace: false, admins: 0 };
  for (const { account, state } of file.households) {
    done.accounts += await run(scripts.createAccount, [keys.email(account.email), keys.account(account.id), keys.people],
      [account.id, JSON.stringify(account), person(account)]);
    // Someone who registered anew since then keeps the new account.
    if (await redis('GET', keys.email(account.email)) !== account.id) done.skipped++;
    else if (state) {
      done.homes += await run(scripts.saveHome, [keys.account(account.id), keys.home(account.id), keys.homes],
        ['', String(state.revision), JSON.stringify(state), account.id, JSON.stringify(homeBrief(state))]);
    }
  }
  if (file.workspace) done.workspace = await run(scripts.swap, [databaseKey], ['', JSON.stringify(file.workspace)]) === 1;
  if (file.admins.length) done.admins = await redis('SADD', keys.admins, ...file.admins);
  return done;
}
