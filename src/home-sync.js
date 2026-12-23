// Keeps the household on this phone and the one in the account the same.
// Everything is saved on the phone first, so the app works the same without internet.
import { acceptHome, linkHome, mergeHomes, readSync, unlinkHome } from './home-store.js';
import { accountsReady, call, currentAccount, signOut } from './session.js';

/** `off`, `ended` (must sign in again), `busy`, `done`, `waiting` (no internet), `consent` or `problem`. */
export let syncState = { status: 'off', waiting: 0 };
const some = state => Boolean(state && (state.events.length || state.plan));
let listener = () => {};
let running = null, again = false;

function report(next) {
  syncState = { ...syncState, ...next };
  listener(syncState);
}

async function send({ state, sync }) {
  if (sync.whole) {
    for (let attempt = 0; ; attempt++) {
      const { state: server } = await call('home');
      const next = sync.whole === 'merge' ? mergeHomes(server, state) : state;
      try {
        return await call('home', { method: 'PUT', body: { state: next, expected: server?.revision ?? null } });
      } catch (error) {
        // Another phone saved something between the two calls.
        if (error.code !== 'CONFLICT' || attempt === 3) throw error;
      }
    }
  }
  return sync.queue.length ? call('home', { method: 'POST', body: { commands: sync.queue.slice(0, 100) } }) : call('home');
}

async function round() {
  const refused = [];
  for (;;) {
    const account = currentAccount();
    const stored = await readSync();
    const { sync } = stored;
    if (!account || sync?.account !== account.id) {
      report({ status: !account && sync ? 'ended' : 'off', waiting: sync?.queue.length ?? 0 });
      return refused;
    }
    report({ status: 'busy', waiting: sync.queue.length });
    const sent = (sync.whole ? sync.queue : sync.queue.slice(0, 100)).map(item => item.command.id);
    const answer = await send(stored);
    refused.push(...answer.refused ?? []);
    const after = await acceptHome(account.id, answer.state, sent, sync.whole);
    if (!after.sync || (!after.sync.queue.length && !after.sync.whole)) {
      report({ status: 'done', waiting: 0, at: new Date(), state: after.state, refused });
      return refused;
    }
  }
}

/** Sends and fetches. Calls made meanwhile join in, and one more round follows for them. */
export function syncHome() {
  if (!accountsReady) return Promise.resolve();
  again = Boolean(running);
  running ??= (async () => {
    try {
      do { again = false; await round(); } while (again);
    } catch (error) {
      const { sync } = await readSync().catch(() => ({}));
      const status = { NETWORK: 'waiting', AUTH: 'ended', CONSENT: 'consent' }[error.code] ?? 'problem';
      report({ status, waiting: sync?.queue.length ?? 0, message: error.message });
    } finally { running = null; }
  })();
  return running;
}

/**
 * Ties this phone to the signed-in account. `ask` decides if both already hold different records, or if
 * another account left its records here: true joins them, false leaves out the ones on this phone.
 */
export async function connectHome(ask) {
  const account = currentAccount();
  const { state, sync } = await readSync();
  if (!account || sync?.account === account.id) return;
  let keep = true;
  if (some(state)) {
    const { state: server } = await call('home');
    if (server?.householdId !== state.householdId && (sync || some(server))) keep = await ask(server?.events.length ?? 0, state.events.length);
  }
  await linkHome(account.id, keep);
}

/** Signs out and takes the household off this phone, but only once all of it has reached the account. */
export async function leaveAccount(everywhere) {
  await syncHome();
  const { sync } = await readSync();
  // Records that do not belong to this account stay where they are.
  const linked = Boolean(sync) && sync.account === currentAccount()?.id;
  if (linked && (sync.queue.length || sync.whole)) throw new Error('Илгээгдээгүй тэмдэглэл байна. Интернэтэд холбогдоод дахин оролдоно уу.');
  await signOut(everywhere);
  if (linked) await forgetHome(true);
}
/** After signing out or deleting the account. */
export async function forgetHome(erase) {
  await unlinkHome(erase);
  await syncHome();
}

export function startSync(onReport) {
  listener = onReport;
  if (!accountsReady) return;
  const visible = () => { if (document.visibilityState === 'visible') syncHome(); };
  addEventListener('online', syncHome);
  document.addEventListener('visibilitychange', visible);
  setInterval(visible, 5 * 60000);
}
