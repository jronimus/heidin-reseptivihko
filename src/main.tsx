import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import "@fontsource/dm-sans/700.css";
import "@fontsource/lora/500.css";
import "@fontsource/lora/600.css";
import "./styles.css";
import App from "./App";
import { AppProvider } from "./context/AppContext";
import { applyTheme, storedThemePreference } from "./lib/theme";

applyTheme(storedThemePreference());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode><AppProvider><App /></AppProvider></React.StrictMode>,
);

if (!("__TAURI_INTERNALS__" in window) && "serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`, { scope: import.meta.env.BASE_URL, updateViaCache: "none" }).then((registration) => registration.update()).catch(() => undefined));
}
