import { askCode, changeAccount, checkCode, readAccount, register, removeAccount, signOut } from '../server/accounts.js';
import { endpoint, invalid, readJson, reply } from '../server/http.js';

const actions = {
  // The answer is the same whether or not the address has an account.
  async code(request, body) { await askCode(request, body); return { sent: true }; },
  verify: (request, body) => checkCode(body),
  register: (request, body) => register(body),
  async signout(request, body) { await signOut(request, body.everywhere === true); return { done: true }; }
};

export default endpoint({
  GET: async request => reply({ account: await readAccount(request) }),
  async POST(request) {
    const body = await readJson(request);
    if (!Object.hasOwn(actions, body.action)) throw invalid();
    return reply(await actions[body.action](request, body));
  },
  PATCH: async request => reply({ account: await changeAccount(request, await readJson(request)) }),
  async DELETE(request) { await removeAccount(request); return reply({ done: true }); }
}, { anyVersion: true }); // Leaving and deleting must work from every app that was ever installed.
