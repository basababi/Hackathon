export async function enableOffline(admin = false) {
  if (!("serviceWorker" in navigator)) return;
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
    if (admin) {
      const registration = await navigator.serviceWorker.ready;
      registration.active?.postMessage({type:"cache-admin"});
    }
  } catch {
    // The application still works online in browsers that disable service workers.
  }
}
