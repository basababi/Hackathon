// For the team's admins: every household, who else is an admin, what the admins did, and a copy of it all.
import { cleanEmail, keys, note, owners, signedInAdmin, signedInOwner } from '../server/accounts.js';
import { backupPart } from '../server/backup.js';
import { endpoint, fault, invalid, readJson, reply } from '../server/http.js';
import { batch, redis } from '../server/redis.js';

// Redis gives a hash as [field, value, field, value, ...].
function pairs(list) {
  const map = new Map();
  for (let i = 0; i < list.length; i += 2) map.set(list[i], JSON.parse(list[i + 1]));
  return map;
}

async function overview() {
  const [people, homes, admins, log, backup] = await batch([
    ['HGETALL', keys.people], ['HGETALL', keys.homes], ['SMEMBERS', keys.admins], ['LRANGE', keys.log, 0, 99], ['GET', keys.backup]]);
  const persons = pairs(people), briefs = pairs(homes);
  const emailOf = id => persons.get(id)?.email ?? null;
  return {
    households: [...briefs].filter(([id]) => persons.has(id)).map(([id, brief]) => ({ id, ...persons.get(id), ...brief })),
    admins: [...new Set([...owners(), ...admins])].sort().map(email => ({ email, owner: owners().includes(email) })),
    log: log.map(row => {
      const { by, household, ...entry } = JSON.parse(row);
      return { ...entry, who: emailOf(by), ...(household ? { household: emailOf(household) } : {}) };
    }),
    backup
  };
}

export default endpoint({
  async GET(request) {
    const search = new URL(request.url).searchParams, after = search.get('backup');
    if (after !== null) {
      const owner = await signedInOwner(request);
      if (after && !/^[\da-f-]{36}$/.test(after)) throw invalid();
      const part = await backupPart(after);
      if (!part.next) await Promise.all([note(owner, { act: 'backup' }), redis('SET', keys.backup, new Date().toISOString())]);
      return reply(part);
    }
    const admin = await signedInAdmin(request);
    const id = search.get('household');
    if (id === null) return reply(await overview());
    if (!/^[\da-f-]{36}$/.test(id)) throw invalid();
    const [person, state] = await batch([['HGET', keys.people, id], ['HGET', keys.home(id), 'state']]);
    if (!person || !state) throw fault(404, 'MISSING', 'Энэ өрхийн бүртгэл олдсонгүй. Устгагдсан байж магадгүй.');
    await note(admin, { act: 'view', household: id });
    return reply({ person: JSON.parse(person), state: JSON.parse(state) });
  },

  async POST(request) {
    const admin = await signedInAdmin(request);
    const { action, email: input, count } = await readJson(request);
    // The app writes down that a table of the households is about to leave it.
    if (action === 'export') {
      if (!Number.isSafeInteger(count) || count < 1) throw invalid();
      await note(admin, { act: 'export', count });
      return reply({ done: true });
    }
    const email = cleanEmail(input);
    if (action === 'grant') await redis('SADD', keys.admins, email);
    else if (action === 'revoke') {
      if (owners().includes(email)) throw fault(422, 'OWNER', 'Үндсэн админы эрхийг зөвхөн серверийн тохиргооноос хасна.');
      await redis('SREM', keys.admins, email);
    } else throw invalid();
    await note(admin, { act: action, email });
    return reply(await overview());
  }
});
