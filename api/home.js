// One household per account. Phones send what was done, and the same rules as on the phone are applied here.
import { keys, signedIn } from '../server/accounts.js';
import { endpoint, fault, invalid, readJson, reply } from '../server/http.js';
import { limit, redis, run, scripts } from '../server/redis.js';
import { consentVersion } from '../src/data.js';
import { applyCommands, emptyHome, homeBrief, validateHome } from '../src/home-store.js';
import { allowedFields, validId, validTimestamp } from '../src/schema.js';

const stateLimit = 512 * 1024;

async function load(id) {
  const [revision, state] = await redis('HMGET', keys.home(id), 'revision', 'state');
  return { revision: revision ?? '', state: state ? JSON.parse(state) : null };
}

async function save(id, before, state) {
  const text = JSON.stringify(state);
  if (Buffer.byteLength(text) > stateLimit) throw fault(413, 'CAPACITY', 'Бүртгэлийн хадгалах багтаамж дүүрсэн байна.');
  const saved = await run(scripts.saveHome, [keys.account(id), keys.home(id), keys.homes],
    [before, String(state.revision), text, id, JSON.stringify(homeBrief(state))]);
  if (saved === -1) throw fault(401, 'AUTH', 'Энэ бүртгэл устгагдсан байна.');
  return saved === 1;
}

async function writer(request) {
  const { account } = await signedIn(request);
  if (account.consent.version !== consentVersion) throw fault(403, 'CONSENT', 'Нууцлалын бодлого шинэчлэгдсэн байна. Бүртгэлээ нээж зөвшөөрнө үү.');
  await limit('home:' + account.id, 600, 3600);
  return account.id;
}

export default endpoint({
  async GET(request) {
    const { account } = await signedIn(request);
    return reply({ state: (await load(account.id)).state });
  },

  /** What was done on a phone since it last reached the server, oldest first. Sending it twice is safe. */
  async POST(request) {
    const id = await writer(request);
    const { commands } = await readJson(request, 256 * 1024);
    if (!Array.isArray(commands) || commands.length > 100 || !commands.every(item =>
      allowedFields(item, ['command', 'at', 'planId']) && item.command && typeof item.command === 'object' &&
      validTimestamp(item.at) && (item.planId === null || validId(item.planId)))) throw invalid();
    for (let attempt = 0; attempt < 4; attempt++) {
      const { revision, state } = await load(id);
      const current = state ?? emptyHome();
      const { state: next, refused } = applyCommands(current, commands);
      if (state && next === current) return reply({ state, refused });
      if (await save(id, revision, next)) return reply({ state: next, refused });
    }
    throw fault(409, 'CONFLICT', 'Бүртгэл шинэчлэгдэж байна. Түр хүлээгээд дахин оролдоно уу.');
  },

  /** A whole household: the first upload of a phone's records, or a restored backup file. */
  async PUT(request) {
    const id = await writer(request);
    const { state, expected } = await readJson(request, stateLimit + 1024);
    try { validateHome(state); } catch { throw invalid(); }
    const { revision } = await load(id);
    if (revision !== (expected === null ? '' : String(expected))) throw fault(409, 'CONFLICT', 'Бүртгэл өөр утаснаас шинэчлэгдсэн байна.');
    const next = { ...state, revision: Math.max(state.revision, Number(revision)) + 1 };
    if (!await save(id, revision, next)) throw fault(409, 'CONFLICT', 'Бүртгэл өөр утаснаас шинэчлэгдсэн байна.');
    return reply({ state: next, refused: [] });
  }
});
