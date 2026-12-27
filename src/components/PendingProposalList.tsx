import { useEffect, useEffectEvent, useRef, type ReactNode } from 'react'
import Sortable from 'sortablejs'

export default function PendingProposalList({ children, onReorder }: {
  children: ReactNode
  onReorder: (from: number, to: number) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const reorder = useEffectEvent(onReorder)

  useEffect(() => {
    const list = ref.current
    if (!list) return
    const sortable = Sortable.create(list, {
      direction: 'horizontal',
      handle: '.agenda-pending-card__drag-hint',
      animation: 150,
      ghostClass: 'agenda-pending-card--sorting',
      fallbackOnBody: true,
      forceFallback: true,
      onEnd({ item, oldIndex, newIndex }) {
        if (oldIndex === undefined || newIndex === undefined || oldIndex === newIndex) return
        // Devuelve el nodo a su posición anterior para que React aplique el nuevo orden.
        item.remove()
        list.insertBefore(item, list.children[oldIndex] ?? null)
        reorder(oldIndex, newIndex)
      },
    })
    return () => sortable.destroy()
  }, [])

  return <div className="agenda-pending-list" ref={ref}>{children}</div>
}
