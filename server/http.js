const headers = { 'Cache-Control': 'private, no-store', Vary: 'Authorization, Origin', 'X-Content-Type-Options': 'nosniff' };
// The phone app's own pages: Android, then iOS. Every request still needs a signed-in account.
const appOrigins = ['https://localhost', 'capacitor://localhost'];

export function fault(status, code, message) {
  return Object.assign(new Error(message), { status, code });
}
export const invalid = (message = 'Оруулсан утгаа шалгана уу.') => fault(422, 'INVALID', message);
export const reply = (body, status = 200) => Response.json(body, { status, headers });

export async function readJson(request, bytes = 16 * 1024) {
  if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') || '')) {
    throw fault(415, 'MEDIA_TYPE', 'JSON форматаар илгээнэ үү.');
  }
  const tooLarge = () => fault(413, 'TOO_LARGE', 'Нэг удаагийн өөрчлөлтийн хэмжээ хэтэрсэн байна.');
  if (Number(request.headers.get('content-length')) > bytes) throw tooLarge();
  if (!request.body) throw invalid();
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > bytes) {
      await reader.cancel();
      throw tooLarge();
    }
    chunks.push(value);
  }
  let body;
  try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { throw invalid(); }
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw invalid();
  return body;
}

async function answer(methods, request) {
  try {
    if (!Object.hasOwn(methods, request.method)) {
      const response = reply({ code: 'METHOD', message: 'Энэ үйлдэл дэмжигдэхгүй.' }, 405);
      response.headers.set('Allow', Object.keys(methods).join(', '));
      return response;
    }
    return await methods[request.method](request);
  } catch (error) {
    if (error.status || error.code === 'CONFLICT') {
      return reply({ code: error.code, message: error.message }, error.status || 409);
    }
    // The error's kind only. Nothing a person typed may reach the server log.
    console.error('API', request.method, new URL(request.url).pathname, error.name, /^Storage/.test(error.message) ? error.message : '');
    return reply({ code: 'STORAGE', message: 'Сертвертэй холбогдож чадсангүй. Түр хүлээгээд дахин оролдоно уу.' }, 503);
  }
}

/** Turns { GET: handler, ... } into a Vercel function that also answers the phone app. */
export function endpoint(methods) {
  return { async fetch(request) {
    const origin = request.headers.get('origin');
    if (!appOrigins.includes(origin)) return answer(methods, request);
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: {
        ...headers, 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': Object.keys(methods).join(', '),
        'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400'
      } });
    }
    const response = await answer(methods, request);
    response.headers.set('Access-Control-Allow-Origin', origin);
    return response;
  } };
}
