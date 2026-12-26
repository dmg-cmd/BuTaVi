import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { registerSW } from "virtual:pwa-register";
import "./index.css";
import { App } from "./app/App";
import { applyTextScaleToRoot, loadSavedTextScale } from "./utils/textScale";

// Aplicar inmediatamente el tamaño de texto guardado antes del primer render para evitar parpadeos
applyTextScaleToRoot(loadSavedTextScale());

const isNativeCapacitor = Boolean(
  (window as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.()
);
if (!isNativeCapacitor) {
  registerSW({ immediate: true });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>
);
