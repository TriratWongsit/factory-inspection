import { useEffect, useRef } from "react";

export interface ConfirmRequest {
  title: string;
  message?: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
}

// In-app replacement for window.confirm(): styled for mobile and not
// subject to browsers that silently suppress native dialogs.
export default function ConfirmDialog({
  request,
  onClose,
}: {
  request: ConfirmRequest | null;
  onClose: (ok: boolean) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (request && !dialog.open) dialog.showModal();
    if (!request && dialog.open) dialog.close();
  }, [request]);
  return (
    <dialog
      ref={ref}
      className="confirm-dialog"
      aria-labelledby="confirm-dialog-title"
      onCancel={(e) => {
        e.preventDefault();
        onClose(false);
      }}
    >
      {request && (
        <form
          method="dialog"
          onSubmit={(e) => {
            e.preventDefault();
            onClose(true);
          }}
        >
          <h2 id="confirm-dialog-title">{request.title}</h2>
          {request.message && (
            <p className="whitespace-pre-line">{request.message}</p>
          )}
          <div className="confirm-dialog-actions">
            <button
              type="button"
              className="button"
              onClick={() => onClose(false)}
            >
              {request.cancelLabel || "ยกเลิก"}
            </button>
            <button
              type="submit"
              className={request.danger ? "button danger" : "button primary"}
              autoFocus
            >
              {request.confirmLabel || "ยืนยัน"}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
}
