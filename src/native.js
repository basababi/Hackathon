// The phone app loads these same pages inside Capacitor, which puts its bridge on window before
// any script runs. Everything that differs between the browser and the phone goes through here.
const bridge = globalThis.Capacitor;
export const inApp = Boolean(bridge?.isNativePlatform?.());
export const plugin = name => bridge.Plugins[name];

const apiBase = inApp ? document.querySelector('meta[name="hursurh-api"]')?.content ?? '' : '';
export const hasTeamApi = !inApp || Boolean(apiBase);
export const apiUrl = path => apiBase + path;

// Capacitor serves files by their full name and has no /admin or /household route.
export const pageUrl = name => `/${name}${inApp ? '.html' : ''}`;

let about;
/** What the letter about a problem and a trial reading say about the phone. A browser does not tell its model. */
export const aboutPhone = () => about ??= (async () => {
  if (!inApp) return { platform: 'web', version: '', model: '', system: navigator.userAgent };
  const [app, device] = await Promise.all(['App', 'Device'].map(name => plugin(name).getInfo().catch(() => ({}))));
  return {
    platform: bridge.getPlatform(), version: app.version ?? '',
    model: [device.manufacturer, device.model].filter(Boolean).join(' '),
    system: [device.operatingSystem, device.osVersion, device.webViewVersion && 'web view ' + device.webViewVersion].filter(Boolean).join(' ')
  };
})();

const base64 = blob => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(reader.result.slice(reader.result.indexOf(',') + 1));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const cancelled = error => error?.code === 'CANCELED' || /cancel/i.test(error?.message);
const failed = message => Object.assign(new Error(message), { code: 'FILE' });

// A multiple of three, so that the parts of a file join without base64 padding between them.
const partSize = 3 * 512 * 1024;

async function hand(name, blob, type, save) {
  try {
    // Without an encoding the plugin decodes base64, which keeps every byte of the file.
    const { uri } = await plugin('Filesystem').writeFile({ path: name, directory: 'CACHE', data: await base64(blob.slice(0, partSize)) });
    // A whole file with photos would not fit into one message to the phone.
    for (let from = partSize; from < blob.size; from += partSize) {
      await plugin('Filesystem').appendFile({ path: name, directory: 'CACHE', data: await base64(blob.slice(from, from + partSize)) });
    }
    if (save && bridge.getPlatform() === 'android') {
      try {
        await plugin('SaveFile').save({ name, type: type.split(';')[0] });
        return 'хадгаллаа';
      } catch (error) { if (error?.code !== 'UNAVAILABLE') throw error; }
    }
    // The share sheet of an iPhone already has "Save to Files".
    await plugin('Share').share({ title: name, files: [uri], dialogTitle: name });
    return 'хуваалцлаа';
  } catch (error) {
    if (cancelled(error)) return '';
    throw failed('Файлыг бэлдэж чадсангүй. Утасны сул зайгаа шалгаад дахин оролдоно уу.');
  }
}

function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return 'татахаар илгээлээ';
}

// Both resolve to what happened, ready to follow the file's name in a sentence, or to '' if the person cancelled.
/** For a file to keep: a browser downloads it, a phone asks where to put it. */
export async function saveFile(name, content, type) {
  const blob = new Blob([content], { type });
  return inApp ? hand(name, blob, type, true) : download(name, blob);
}
/** For a file to pass on: a browser downloads it, a phone opens the share sheet. */
export async function shareFile(name, content, type) {
  const blob = new Blob([content], { type });
  return inApp ? hand(name, blob, type, false) : download(name, blob);
}
/** For words to pass on: a phone opens the share sheet, a browser copies them. Resolves like the two above. */
export async function shareText(title, text) {
  try {
    if (inApp) {
      await plugin('Share').share({ title, text, dialogTitle: title });
      return 'хуваалцлаа';
    }
    await navigator.clipboard.writeText(text);
    return 'хууллаа';
  } catch (error) {
    if (inApp && cancelled(error)) return '';
    throw failed('Бичвэрийг дамжуулж чадсангүй. Гараар сонгож хуулна уу.');
  }
}
export async function shareAsset(path, name) {
  const blob = await (await fetch(path)).blob();
  return hand(name, blob, blob.type, false);
}

/** Android draws a play button over a video that has no picture yet, unless it gets a poster. */
export const blankPoster = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Says why the camera did not open. `other` names the way that works without it. */
export const cameraProblem = (error, other) => inApp && error?.name === 'NotAllowedError'
  ? `Камерын зөвшөөрөл хаалттай байна. Утасныхаа тохиргооноос ХөрсӨрхийн камерыг нээх эсвэл ${other}.`
  : `Камерт хандах боломжгүй байна. Камерын зөвшөөрлөө шалгах эсвэл ${other}.`;

/** Resolves to { lat, lng }. The phone asks for permission here, the first time it is needed. */
export async function currentPosition() {
  const options = { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 };
  const { coords } = inApp
    ? await plugin('Geolocation').getCurrentPosition(options)
    : await new Promise((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, options));
  return { lat: coords.latitude, lng: coords.longitude };
}

// Phones may clear a web view's database when storage runs low. The app therefore keeps a second
// copy among its own files. It is written twice, so an interrupted write always leaves one intact.
let writing = Promise.resolve();
const copies = name => [`${name}.json`, `${name}.previous.json`];
export function keepCopy(name, value) {
  if (!inApp) return writing;
  const data = JSON.stringify(value);
  writing = writing.then(async () => {
    for (const path of copies(name).reverse()) {
      await plugin('Filesystem').writeFile({ path, directory: 'DATA', data, encoding: 'utf8' });
    }
  }).catch(() => { /* The database already holds the change. The next save tries again. */ });
  return writing;
}
/** True once for a page. One that closed right after a save may have left an older copy behind. */
const compared = new Set();
export function copyIsOld(name, copy, value) {
  if (!inApp || compared.has(name)) return false;
  compared.add(name);
  return JSON.stringify(copy) !== JSON.stringify(value);
}
export async function readCopy(name, check) {
  if (!inApp) return null;
  for (const path of copies(name)) {
    try {
      const { data } = await plugin('Filesystem').readFile({ path, directory: 'DATA', encoding: 'utf8' });
      return check(JSON.parse(data));
    } catch { /* Missing or incomplete: try the other one. */ }
  }
  return null;
}

/** Android's back button: close the dialog, then step back inside the page, then the start page, then leave. */
export function goBack() {
  const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
  if (dialog) {
    if (dialog.dispatchEvent(new Event('cancel', { cancelable: true }))) dialog.close();
    return;
  }
  if (!document.dispatchEvent(new CustomEvent('app:back', { cancelable: true }))) return;
  if (['/', '/index.html'].includes(location.pathname)) plugin('App').minimizeApp();
  else location.replace('/');
}

if (inApp) {
  document.documentElement.classList.add('in-app');
  plugin('App').addListener('backButton', goBack);
  // The clock needs light letters only over the household page's dark green header. On older Android
  // web views the page starts below the status bar, whose own background is light.
  const colorStatusBar = () => {
    const underBar = parseFloat(getComputedStyle(document.body, '::before').height) > 0;
    const dark = document.body.classList.contains('household-page') && underBar;
    plugin('SystemBars')?.setStyle({ style: dark ? 'DARK' : 'LIGHT', bar: 'StatusBar' });
  };
  plugin('SystemBars')?.setStyle({ style: 'LIGHT', bar: 'NavigationBar' });
  colorStatusBar();
  addEventListener('resize', colorStatusBar);
  plugin('LocalNotifications').addListener('localNotificationActionPerformed', ({ notification }) => {
    const page = notification.extra?.page;
    if (['/household.html', '/admin.html#reminders'].includes(page) && location.pathname + location.hash !== page) location.assign(page);
  });
}
