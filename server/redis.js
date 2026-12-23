// The team database: Upstash Redis over its REST API. The local preview answers the same calls from memory.
import { fault } from './http.js';

async function post(path, body) {
  const url = process.env.UPSTASH_REDIS_REST_URL, token = process.env.UPSTASH_REDIS_REST_TOKEN;
  const local = process.env.LOCAL_PREVIEW && url?.startsWith('http://127.0.0.1:');
  if (!token || !(url?.startsWith('https://') || local)) {
    throw fault(503, 'UNCONFIGURED', 'Бүртгэлийн санг холбоогүй байна. Vercel төслийн орчны хувьсагчдыг тохируулна уу.');
  }
  const response = await fetch(url + path, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(4500)
  });
  if (!response.ok) throw new Error('Storage request failed: ' + response.status);
  return response.json();
}

function result(answer) {
  if (answer?.error || !Object.hasOwn(answer ?? {}, 'result')) throw new Error('Storage command failed');
  return answer.result;
}

export const redis = async (...command) => result(await post('', command));
/** Several commands in one request. Other requests may run in between. */
export const batch = async commands => (await post('/pipeline', commands)).map(result);
/** Several commands that all happen, with nothing in between. */
export const atomic = async commands => (await post('/multi-exec', commands)).map(result);

export const scripts = {
  /** Replaces a value only if nobody else changed it since it was read. */
  swap: `
local before = redis.call('GET', KEYS[1])
if (before or '') ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2])
return 1`,
  /** One e-mail address opens one account, even from two phones at once. */
  createAccount: `
if not redis.call('SET', KEYS[1], ARGV[1], 'NX') then return 0 end
redis.call('SET', KEYS[2], ARGV[2])
redis.call('HSET', KEYS[3], ARGV[1], ARGV[3])
return 1`,
  /** A deleted account must not come back through a late save. */
  saveAccount: `
if not redis.call('SET', KEYS[1], ARGV[1], 'XX') then return 0 end
redis.call('HSET', KEYS[2], ARGV[2], ARGV[3])
return 1`,
  saveHome: `
if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
if (redis.call('HGET', KEYS[2], 'revision') or '') ~= ARGV[1] then return 0 end
redis.call('HSET', KEYS[2], 'revision', ARGV[2], 'state', ARGV[3])
redis.call('HSET', KEYS[3], ARGV[4], ARGV[5])
return 1`
};
export const run = (script, keys, args) => redis('EVAL', script, keys.length, ...keys, ...args);

/** Counts one use. Throws once there were more than `max` within `seconds`. */
export async function limit(key, max, seconds, message = 'Хэт олон удаа оролдлоо. Түр хүлээгээд дахин оролдоно уу.') {
  const name = 'khurs:rate:' + key;
  const [, used] = await atomic([['SET', name, 0, 'EX', seconds, 'NX'], ['INCR', name]]);
  if (used > max) throw fault(429, 'LIMIT', message);
}
