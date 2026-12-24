import { note, signedInAdmin } from '../server/accounts.js';
import { databaseKey } from '../server/backup.js';
import { endpoint, fault, invalid, readJson, reply } from '../server/http.js';
import { redis, run, scripts } from '../server/redis.js';
import { emptyState, mergeChanges } from '../src/store.js';
import { allowedFields, validEntity, validId } from '../src/schema.js';
import { fieldDateTime } from '../src/schedule.js';

const stateLimit = 1024 * 1024;
const fields = 'Бүртгэлийн талбаруудыг шалгана уу. Байршил, огноо болон утга хүчинтэй байх ёстой.';

async function parseChanges(request) {
  const body = await readJson(request, 64 * 1024);
  if (!Array.isArray(body.changes) || body.changes.length > 100) throw invalid(fields);
  const seen = new Set();
  const now = new Date();
  for (const change of body.changes) {
    if (!allowedFields(change, ['collection', 'id', 'before', 'after'])) throw invalid(fields);
    const { collection, id, before, after } = change;
    const key = collection + '/' + id;
    if (!['sites', 'records', 'reminders'].includes(collection) || !validId(id) ||
        !validEntity(collection, before, id) || !validEntity(collection, after, id) ||
        (before === null && after === null) || seen.has(key)) throw invalid(fields);
    if (collection === 'records' && after && after.date !== before?.date) {
      // Date-only legacy rows represent a Ulaanbaatar calendar day. The entry control records minutes.
      const future = after.date.length === 10
        ? after.date > fieldDateTime(now).slice(0, 10)
        : Math.floor(Date.parse(after.date) / 60000) > Math.floor(now.getTime() / 60000);
      if (future) throw fault(422, 'DATE', 'Хэмжилтийн огноо, цаг ирээдүйд байна.');
    }
    seen.add(key);
  }
  return body.changes;
}

function checkReferences(state) {
  const ids = new Set(state.sites.map(site => site.id));
  if ([...state.records, ...state.reminders].some(row => !ids.has(row.siteId))) {
    throw fault(409, 'CONFLICT', 'Холбогдох хяналтын цэг олдсонгүй. Ажлын орчноо шинэчлээд дахин оролдоно уу.');
  }
}

async function workspace(admin, changes) {
  for (let attempt = 0; attempt < 4; attempt++) {
    const raw = await redis('GET', databaseKey);
    const current = raw === null ? emptyState() : JSON.parse(raw);
    if (!changes.length) return reply(current);
    const next = mergeChanges(current, changes);
    checkReferences(next);
    const serialized = JSON.stringify(next);
    if (Buffer.byteLength(serialized) > stateLimit) {
      throw fault(413, 'CAPACITY', 'Багийн сангийн хадгалах багтаамж дүүрсэн байна.');
    }
    if (await run(scripts.swap, [databaseKey], [raw ?? '', serialized]) !== 1) continue;
    await note(admin, {
      act: 'records',
      added: changes.filter(change => !change.before).length,
      changed: changes.filter(change => change.before && change.after).length,
      removed: changes.filter(change => !change.after).length
    });
    return reply(next);
  }
  throw fault(409, 'CONFLICT', 'Багийн сан шинэчлэгдэж байна. Түр хүлээгээд дахин оролдоно уу.');
}

export default endpoint({
  GET: async request => workspace(await signedInAdmin(request), []),
  PATCH: async request => workspace(await signedInAdmin(request), await parseChanges(request))
});
