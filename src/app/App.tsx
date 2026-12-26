import { Component, useEffect, useState, type ErrorInfo, type ReactNode } from "react";
import { AlertCircle, Download, Loader2, RefreshCw, X } from "lucide-react";
import { useNaftaStore } from "./store";
import { RouteMap } from "../features/map/RouteMap";
import { RoutePlannerBar } from "../features/route/RoutePlannerBar";
import { RouteTimelineSheet } from "../features/stations/RouteTimelineSheet";
import { VehicleProfileSheet } from "../features/vehicle/VehicleProfileSheet";
import { applyTextScaleToRoot } from "../utils/textScale";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

class AppErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[BuTaVi] Error de renderizado capturado:", error, info.componentStack);
  }

  render() {
    const { error } = this.state;
    if (error) {
      return (
        <main className="w-full h-full bg-slate-950 text-slate-100 flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-slate-900 border border-rose-500/50 rounded-2xl p-4 space-y-3 shadow-2xl">
            <div className="flex items-center gap-2 text-rose-300 font-semibold text-sm">
              <AlertCircle className="w-5 h-5 shrink-0" />
              <span>Se produjo un error en la interfaz</span>
            </div>
            <p className="text-xs text-slate-300 break-words bg-slate-950 border border-slate-800 rounded-xl p-2.5 font-mono">
              {error.message || "Error inesperado de renderizado."}
            </p>
            <div className="flex items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => this.setState({ error: null })}
                className="flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs"
              >
                Reintentar
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="flex-1 py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Recargar app</span>
              </button>
            </div>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const loadingStep = useNaftaStore((s) => s.loadingStep);
  const errorMsg = useNaftaStore((s) => s.errorMsg);
  const clearError = useNaftaStore((s) => s.clearError);
  const loadSavedRoutes = useNaftaStore((s) => s.loadSavedRoutes);
  const restoreLastTripSnapshot = useNaftaStore((s) => s.restoreLastTripSnapshot);
  const startLiveGps = useNaftaStore((s) => s.startLiveGps);
  const stopLiveGps = useNaftaStore((s) => s.stopLiveGps);
  const textScale = useNaftaStore((s) => s.textScale);

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    applyTextScaleToRoot(textScale);
  }, [textScale]);

  useEffect(() => {
    void loadSavedRoutes();
    void restoreLastTripSnapshot();
    void startLiveGps();

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      void stopLiveGps();
    };
  }, [loadSavedRoutes, restoreLastTripSnapshot, startLiveGps, stopLiveGps]);

  const handleInstall = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  return (
    <AppErrorBoundary>
      <main className="relative w-full h-full overflow-hidden bg-slate-950">
        <RouteMap />
        <RoutePlannerBar />

        {/* Indicador de carga flotante */}
        {loadingStep && (
          <div className="fixed inset-x-0 top-1/2 -translate-y-1/2 z-40 flex justify-center pointer-events-none px-4">
            <div className="bg-slate-900/95 border border-emerald-500/40 rounded-2xl px-4 py-3 shadow-2xl flex items-center gap-2.5 text-xs font-medium text-slate-100">
              <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
              <span>{loadingStep}</span>
            </div>
          </div>
        )}

        {/* Banner de error amigable */}
        {errorMsg && (
          <div className="fixed bottom-28 inset-x-0 z-40 px-3 flex justify-center">
            <div className="max-w-md w-full bg-rose-950/95 border border-rose-700 rounded-xl px-3 py-2.5 text-xs text-rose-100 flex items-start gap-2 shadow-xl">
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <span className="flex-1">{errorMsg}</span>
              <button type="button" onClick={clearError} className="text-rose-300 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* Botón discreto de instalación PWA cuando el navegador lo ofrece */}
        {installPrompt && (
          <button
            type="button"
            onClick={handleInstall}
            className="fixed right-3 bottom-28 z-30 px-3 py-2 rounded-full bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-semibold text-xs shadow-lg flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Instalar app</span>
          </button>
        )}

        <RouteTimelineSheet />
        <VehicleProfileSheet />
      </main>
    </AppErrorBoundary>
  );
}
