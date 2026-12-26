// Utilidad centralizada para gestionar el tamaño de texto / zoom de interfaz en BuTaVi.

export type TextScale = "normal" | "large" | "xlarge";

export const TEXT_SCALE_STORAGE_KEY = "butavi_text_scale";

export const TEXT_SCALE_ORDER: readonly TextScale[] = ["normal", "large", "xlarge"];

export const TEXT_SCALE_FONT_SIZES: Record<TextScale, string> = {
  normal: "100%",
  large: "115%",
  xlarge: "130%",
};

export const TEXT_SCALE_LABELS: Record<TextScale, string> = {
  normal: "Normal",
  large: "Grande",
  xlarge: "XL",
};

/**
 * Comprueba si un valor desconocido corresponde a una escala de texto válida.
 */
export function isTextScale(value: unknown): value is TextScale {
  return value === "normal" || value === "large" || value === "xlarge";
}

/**
 * Recupera la preferencia guardada en localStorage. Si no existe o es inválida, devuelve "normal".
 */
export function loadSavedTextScale(): TextScale {
  try {
    const raw = localStorage.getItem(TEXT_SCALE_STORAGE_KEY);
    if (isTextScale(raw)) return raw;
  } catch {
    // Ignorar errores de acceso a localStorage (modo privado o restricciones)
  }
  return "normal";
}

/**
 * Persiste la preferencia de escala de texto en localStorage.
 */
export function saveTextScale(scale: TextScale): void {
  try {
    localStorage.setItem(TEXT_SCALE_STORAGE_KEY, scale);
  } catch {
    // Ignorar errores de acceso a localStorage
  }
}

/**
 * Aplica la escala seleccionada al elemento raíz del documento sin afectar al tamaño de MapLibre GL.
 */
export function applyTextScaleToRoot(scale: TextScale): void {
  if (typeof document === "undefined") return;
  document.documentElement.style.fontSize = TEXT_SCALE_FONT_SIZES[scale];
  document.documentElement.dataset.textScale = scale;
}
