import { inApp } from "./native.js";

export async function enableOffline() {
  // The installed app already has every file. A cached copy would hide its updates.
  if (inApp || !("serviceWorker" in navigator)) return;
  try {
    const hadController = Boolean(navigator.serviceWorker.controller);
    if (hadController) {
      navigator.serviceWorker.addEventListener("controllerchange", () => {
        const openDialog = document.querySelector("dialog[open]");
        if (openDialog) {
          openDialog.addEventListener("close", () => location.reload(), { once: true });
        } else {
          location.reload();
        }
      }, { once: true });
    }
    const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    await registration.update();
  } catch {
    // The application still works online in browsers that disable service workers.
  }
}
