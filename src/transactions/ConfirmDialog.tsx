import { useEffect, useId, useRef, type ReactNode } from "react";

export default function ConfirmDialog({
  title,
  children,
  action,
  danger,
  pending,
  hideCancel = false,
  onCancel,
  onConfirm,
}: {
  title: string;
  children: ReactNode;
  action: string;
  danger?: boolean;
  pending?: boolean;
  hideCancel?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const actionButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const element = dialog.current;
    const previous = document.activeElement;
    element?.showModal();
    (cancel.current ?? actionButton.current)?.focus();
    return () => {
      element?.close();
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      aria-labelledby={id}
      className="cash-dialog"
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) onCancel();
      }}
    >
      <h2 id={id}>{title}</h2>
      {children}
      <div className="account-actions">
        {!hideCancel && (
          <button
            ref={cancel}
            className="control"
            type="button"
            disabled={pending}
            onClick={onCancel}
          >
            Batal
          </button>
        )}
        <button
          ref={actionButton}
          className={danger ? "primary-action cash-danger" : "primary-action"}
          type="button"
          disabled={pending}
          onClick={onConfirm}
        >
          {pending ? "Menyimpan…" : action}
        </button>
      </div>
    </dialog>
  );
}
