import "./native.js";
import { showContact } from "./contact.js";

showContact(document);

// The page is reached from three places, so "back" returns to the one the reader came from.
function back(event) {
  if (history.length < 2) return;
  event.preventDefault();
  history.back();
}
document.querySelector(".back").addEventListener("click", back);
document.addEventListener("app:back", back);
