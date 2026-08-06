import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { useApp } from "../context/AppContext";

export function ToastRegion() {
  const { toasts, dismissToast } = useApp();
  return (
    <div className="toast-region" role="region" aria-label="Ilmoitukset" aria-live="polite">
      {toasts.map((toast) => (
        <div className={`toast toast-${toast.kind}`} key={toast.id}>
          {toast.kind === "success" ? <CheckCircle2 /> : toast.kind === "error" ? <AlertCircle /> : <Info />}
          <span>{toast.text}</span>
          <button className="icon-button" onClick={() => dismissToast(toast.id)} aria-label="Sulje ilmoitus"><X /></button>
        </div>
      ))}
    </div>
  );
}
