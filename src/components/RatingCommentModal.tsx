import { useEffect, useId, useRef } from 'react'
import { X } from 'lucide-react'

export default function RatingCommentModal({ author, comment, onClose }: {
  author: string
  comment: string
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => { dialog.current?.showModal() }, [])

  return (
    <dialog ref={dialog} className="agenda-modal agenda-quick-schedule" aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); onClose() }}>
      <header className="agenda-modal__header">
        <h2 id={titleId}>Comentario de {author}</h2>
        <button type="button" className="agenda-icon-button" aria-label="Cerrar comentario" onClick={onClose}>
          <X size={18} />
        </button>
      </header>
      <p className="agenda-rating-comment">{comment}</p>
    </dialog>
  )
}
