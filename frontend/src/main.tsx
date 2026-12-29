import React from "react";
import ReactDOM from "react-dom/client";
import { App, preloadDiary } from "./App";
import { loadLang } from "./data/i18n";
import { captureInstallPrompt } from "./utils/pwa";
import { getStoredLang } from "./utils/storage";
import "./styles/app.css";
import "./styles/visual.css";

// The server never sees diary fragments such as /#/today. Give a bare visit
// the landing path before rendering so Open Aaj makes a full page navigation.
if ((location.pathname === "/" || location.pathname === "/index.html") && !location.hash) {
  history.replaceState(history.state, "", "/landing" + location.search);
}
const landing = /^\/landing(\.html)?$/.test(window.location.pathname);

const render = () =>
  ReactDOM.createRoot(document.getElementById("root")!).render(
    <React.StrictMode>
      <App landing={landing} />
    </React.StrictMode>
  );

if (landing) {
  render();
} else {
  captureInstallPrompt();
  preloadDiary();
  // Have the chosen language ready so the page never flashes English. Without it, English is used.
  void loadLang(getStoredLang()).catch(() => {}).then(render);
}
