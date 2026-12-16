import "@fontsource-variable/fraunces/opsz.css";
import "@fontsource-variable/fraunces/opsz-italic.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import "./styles/app.css";

const root = document.getElementById("root")!;

function fullStylesReady(): Promise<boolean[]> {
  return Promise.all(Array.from(document.querySelectorAll<HTMLLinkElement>("link[data-shell-style]"), (link) =>
    new Promise<boolean>((resolve) => {
      if (link.media === "all" || link.sheet) {
        link.media = "all";
        resolve(true);
      } else if (link.dataset.failed) {
        resolve(false);
      } else {
        link.addEventListener("load", () => { link.media = "all"; resolve(true); }, { once: true });
        link.addEventListener("error", () => resolve(false), { once: true });
      }
    }),
  ));
}

void fullStylesReady().then((styles) => {
  // Keep the readable HTML and working dictionary link if app styling is unavailable.
  if (styles.includes(false)) return;
  createRoot(root).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
});

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).catch(() => null);
  });
}
