import { useEffect, useId, useRef } from 'react'

export default function CartActionDialog({title, description, confirmLabel, busy, error, onConfirm, onDismiss,}) {
  const dialogRef = useRef(null)
  const titleId = useId()
  const descriptionId = useId()
  useEffect(() => {
    const dialog = dialogRef.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      ref={dialogRef}
      className="cart-action-dialog"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={event => {
        event.preventDefault()
        if (!busy) onDismiss()
      }}
    >
      <h2 id={titleId}>{title}</h2>
      <p id={descriptionId}>{description}</p>
      {error && <p className="cart-dialog-error" role="alert">{error}</p>}
      <div className="cart-dialog-actions">
        <button
          className="contribution-edit-button"
          type="button"
          autoFocus
          disabled={busy}
          onClick={onDismiss}
        >
          Go back
        </button>
        <button
          className="leave-cart-button"
          type="button"
          disabled={busy}
          onClick={onConfirm}
        >
          {busy ? 'Working...' : confirmLabel}
        </button>
      </div>
    </dialog>
  )
}