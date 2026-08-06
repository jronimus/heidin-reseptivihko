import { AlertTriangle, X } from "lucide-react";

interface Props {
  open: boolean;
  title: string;
  children: React.ReactNode;
  confirmLabel?: string;
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({ open, title, children, confirmLabel = "Vahvista", destructive, onConfirm, onCancel }: Props) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <section className="modal-card confirm-card" role="alertdialog" aria-modal="true" aria-labelledby="confirm-title">
        <button className="icon-button modal-close" onClick={onCancel} aria-label="Sulje"><X /></button>
        <div className="modal-symbol"><AlertTriangle /></div>
        <h2 id="confirm-title">{title}</h2>
        <div className="modal-copy">{children}</div>
        <div className="modal-actions">
          <button className="button secondary" onClick={onCancel}>Peruuta</button>
          <button className={`button ${destructive ? "danger" : "primary"}`} onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </section>
    </div>
  );
}
