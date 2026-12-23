import { reminderTime } from './calendar.js';
import { inApp, plugin } from './native.js';

// iOS keeps at most 64 waiting notifications per app, so the nearest ones are scheduled first.
export const scopes = {
  home: { first: 1, limit: 4, page: '/household.html' },
  field: { first: 1001, limit: 56, page: '/admin.html#reminders' },
};
const setting = scope => 'hursurh-reminders-' + scope;
const channel = { id: 'care', name: 'Арчилгааны сануулга', description: 'Бэлдмэл хэрэглэх өдрийн мэдэгдэл', importance: 4, visibility: 1, vibration: true };

/** Turns reminders into phone notifications for 09:00 Ulaanbaatar time on their due day. */
export function plannedNotices(scope, reminders, now = new Date()) {
  const { first, limit, page } = scopes[scope];
  return reminders.filter(row => !row.done)
    .map(row => ({ row, at: reminderTime(row.due) }))
    .filter(({ at }) => at > now)
    .sort((a, b) => a.at - b.at)
    .slice(0, limit)
    .map(({ row, at }, index) => ({
      id: first + index,
      title: row.product + ' хэрэглэх өдөр',
      body: [`${row.dose} ${row.unit}`, row.place].filter(Boolean).join(' · '),
      channelId: channel.id,
      // An exact alarm would send the person to a system settings page. A few minutes late is fine here.
      isExactNotification: false,
      schedule: { at, allowWhileIdle: true },
      extra: { page },
    }));
}

export function remindersOn(scope) {
  try { return inApp && localStorage.getItem(setting(scope)) === 'on'; }
  catch { return false; }
}

let queue = Promise.resolve(true);
const applied = {};
/** Makes the phone's waiting notifications match the reminders, and resolves to whether they do. */
export function syncReminders(scope, reminders) {
  if (!inApp) return queue;
  const notifications = remindersOn(scope) ? plannedNotices(scope, reminders) : [];
  const key = JSON.stringify(notifications);
  if (applied[scope] === key) return queue;
  applied[scope] = key;
  queue = queue.then(async () => {
    const api = plugin('LocalNotifications'), { first, limit } = scopes[scope];
    const waiting = (await api.getPending()).notifications.filter(({ id }) => id >= first && id < first + limit);
    if (waiting.length) await api.cancel({ notifications: waiting.map(({ id }) => ({ id })) });
    if (notifications.length) await api.schedule({ notifications });
    return true;
  }).catch(() => {
    applied[scope] = undefined;
    return false;
  });
  return queue;
}

/** Asks for permission only when the person turns reminders on. Throws unless the phone accepted every date. */
export async function switchReminders(scope, on, reminders) {
  if (on) {
    const api = plugin('LocalNotifications');
    let { display } = await api.checkPermissions();
    if (display !== 'granted') ({ display } = await api.requestPermissions());
    if (display !== 'granted') {
      throw Object.assign(new Error('Мэдэгдлийн зөвшөөрөл хаалттай байна. Утасныхаа тохиргооноос ХөрсӨрхийн мэдэгдлийг нээнэ үү.'), { code: 'PERMISSION' });
    }
    if (globalThis.Capacitor.getPlatform() === 'android') await api.createChannel(channel);
  }
  localStorage.setItem(setting(scope), on ? 'on' : 'off');
  if (!await syncReminders(scope, reminders) && on) {
    localStorage.setItem(setting(scope), 'off');
    throw Object.assign(new Error('Сануулгыг товлож чадсангүй. Дахин оролдоно уу.'), { code: 'SCHEDULE' });
  }
}
