import { pageUrl } from "./native.js";
import { enableOffline } from "./offline.js";
import { watchErrors } from "./errors.js";

watchErrors();

// Bookmarks from dashboard-only versions used hashes at the root.
const adminViews = ["#dashboard", "#map", "#tests", "#analysis", "#reminders"];
if (adminViews.includes(location.hash)) location.replace(pageUrl("admin") + location.hash);
else enableOffline();
