// For the team's admins: every household, who else is an admin, and what the admins did.
import { cleanEmail, keys, note, owners, signedInAdmin } from '../server/accounts.js';
import { endpoint, fault, invalid, readJson, reply } from '../server/http.js';
import { batch, redis } from '../server/redis.js';

// Redis gives a hash as [field, value, field, value, ...].
function pairs(list) {
  const map = new Map();
  for (let i = 0; i < list.length; i += 2) map.set(list[i], JSON.parse(list[i + 1]));
  return map;
}

async function overview() {
  const [people, homes, admins, log] = await batch([
    ['HGETALL', keys.people], ['HGETALL', keys.homes], ['SMEMBERS', keys.admins], ['LRANGE', keys.log, 0, 99]]);
  const persons = pairs(people), briefs = pairs(homes);
  const emailOf = id => persons.get(id)?.email ?? null;
  return {
    households: [...briefs].filter(([id]) => persons.has(id)).map(([id, brief]) => ({ id, ...persons.get(id), ...brief })),
    admins: [...new Set([...owners(), ...admins])].sort().map(email => ({ email, owner: owners().includes(email) })),
    log: log.map(row => {
      const { by, household, ...entry } = JSON.parse(row);
      return { ...entry, who: emailOf(by), ...(household ? { household: emailOf(household) } : {}) };
    })
  };
}

export default endpoint({
  async GET(request) {
    const admin = await signedInAdmin(request);
    const id = new URL(request.url).searchParams.get('household');
    if (id === null) return reply(await overview());
    if (!/^[\da-f-]{36}$/.test(id)) throw invalid();
    const [person, state] = await batch([['HGET', keys.people, id], ['HGET', keys.home(id), 'state']]);
    if (!person || !state) throw fault(404, 'MISSING', 'Энэ өрхийн бүртгэл олдсонгүй. Устгагдсан байж магадгүй.');
    await note(admin, { act: 'view', household: id });
    return reply({ person: JSON.parse(person), state: JSON.parse(state) });
  },

  async POST(request) {
    const admin = await signedInAdmin(request);
    const { action, email: input } = await readJson(request);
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
