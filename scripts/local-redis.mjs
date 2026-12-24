// Answers the calls of server/redis.js from memory, so accounts can be tried and tested without any outside service.
import { createServer } from 'node:http';
import { scripts } from '../server/redis.js';

export function memoryRedis(now = Date.now) {
  const data = new Map(); // key -> { value, ends }
  const get = key => {
    const item = data.get(key);
    if (item?.ends <= now()) data.delete(key);
    return data.get(key);
  };
  const open = (key, empty) => {
    if (!get(key)) data.set(key, { value: empty });
    return get(key).value;
  };
  const text = value => String(value);
  // As in Redis, a list, set or hash that became empty is gone.
  const tidy = key => { const value = get(key)?.value; if (value && (value.size ?? value.length) === 0) data.delete(key); };
  const range = (list, from, to) => list.slice(from < 0 ? list.length + from : from, (to < 0 ? list.length + to : to) + 1);

  const commands = {
    GET: key => get(key)?.value ?? null,
    SET(key, value, ...options) {
      if (options.includes('NX') && get(key)) return null;
      if (options.includes('XX') && !get(key)) return null;
      const seconds = options[options.indexOf('EX') + 1];
      data.set(key, { value: text(value), ...(options.includes('EX') ? { ends: now() + seconds * 1000 } : {}) });
      return 'OK';
    },
    GETEX(key, option, seconds) {
      const item = get(key);
      if (item) item.ends = now() + seconds * 1000;
      return item?.value ?? null;
    },
    GETDEL(key) { const value = commands.GET(key); data.delete(key); return value; },
    DEL: (...list) => list.filter(key => get(key) && data.delete(key)).length,
    EXISTS: key => get(key) ? 1 : 0,
    INCR(key) { const item = get(key) ?? data.set(key, { value: '0' }).get(key); return Number(item.value = text(Number(item.value) + 1)); },
    SADD: (key, ...list) => { const set = open(key, new Set()), before = set.size; list.forEach(item => set.add(text(item))); return set.size - before; },
    SREM: (key, ...list) => { const count = list.filter(item => get(key)?.value.delete(text(item))).length; tidy(key); return count; },
    SMEMBERS: key => [...get(key)?.value ?? []],
    SISMEMBER: (key, item) => get(key)?.value.has(text(item)) ? 1 : 0,
    HSET(key, ...list) {
      const hash = open(key, new Map()), before = hash.size;
      for (let i = 0; i < list.length; i += 2) hash.set(text(list[i]), text(list[i + 1]));
      return hash.size - before;
    },
    HGET: (key, field) => get(key)?.value.get(text(field)) ?? null,
    HKEYS: key => [...get(key)?.value.keys() ?? []],
    HSTRLEN: (key, field) => Buffer.byteLength(commands.HGET(key, field) ?? ''),
    HMGET: (key, ...fields) => fields.map(field => commands.HGET(key, field)),
    HGETALL: key => [...get(key)?.value ?? []].flat(),
    HDEL: (key, ...fields) => { const count = fields.filter(field => get(key)?.value.delete(text(field))).length; tidy(key); return count; },
    LPUSH: (key, ...list) => open(key, []).unshift(...list.map(text).reverse()),
    LRANGE: (key, from, to) => range(get(key)?.value ?? [], from, to),
    LTRIM(key, from, to) { if (get(key)) { get(key).value = range(get(key).value, from, to); tidy(key); } return 'OK'; },
    LREM(key, count, value) {
      const list = get(key)?.value ?? [], rest = list.filter(item => item !== text(value));
      if (get(key)) { get(key).value = rest; tidy(key); }
      return list.length - rest.length;
    },
    EVAL(script, count, ...rest) { return programs.get(script)(rest.slice(0, count), rest.slice(count).map(text)); }
  };
  // The same steps as the Lua texts in server/redis.js.
  const programs = new Map([
    [scripts.swap, ([key], [before, after]) => {
      if ((commands.GET(key) ?? '') !== before) return 0;
      commands.SET(key, after);
      return 1;
    }],
    [scripts.createAccount, ([email, account, people], [id, stored, person]) => {
      if (!commands.SET(email, id, 'NX')) return 0;
      commands.SET(account, stored);
      commands.HSET(people, id, person);
      return 1;
    }],
    [scripts.saveAccount, ([account, people], [stored, id, person]) => {
      if (!commands.SET(account, stored, 'XX')) return 0;
      commands.HSET(people, id, person);
      return 1;
    }],
    [scripts.saveHome, ([account, home, homes], [before, revision, state, id, brief]) => {
      if (!commands.EXISTS(account)) return -1;
      if ((commands.HGET(home, 'revision') ?? '') !== before) return 0;
      commands.HSET(home, 'revision', revision, 'state', state);
      commands.HSET(homes, id, brief);
      return 1;
    }]
  ]);
  const one = ([name, ...values]) => ({ result: commands[name](...values) });
  return { data, answer: (path, body) => path === '/' || path === '' ? one(body) : body.map(one) };
}

/** Starts it on a free port of this computer only. Resolves to its address. */
export function startLocalRedis() {
  const memory = memoryRedis();
  const server = createServer(async (request, response) => {
    const parts = [];
    for await (const part of request) parts.push(part);
    let body;
    try { body = memory.answer(request.url, JSON.parse(Buffer.concat(parts).toString('utf8'))); }
    catch (error) { body = { error: error.message }; }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify(body));
  });
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve('http://127.0.0.1:' + server.address().port)));
}
