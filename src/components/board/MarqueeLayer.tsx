import { usePicked } from '@/store/usePicked'
import DragRectLayer from './DragRectLayer'

/**
 * Box select: while the tool is on, drag on the board to draw a rectangle; every card and board item it touches
 * is picked as a group (which then moves, scales and deletes together). Shift / Cmd / Ctrl adds to the current pick.
 */
export default function MarqueeLayer({ active, onDone }: { active: boolean; onDone: () => void }): JSX.Element | null {
  return (
    <DragRectLayer active={active}
      onTap={(_at, { add }) => { if (!add) usePicked.getState().clear() }} // a tap on empty space clears
      onRect={(r, { add }) => {
        const hit = [...document.querySelectorAll<HTMLElement>('.wb-stage .wb-el[data-rel-id], .wb-stage .wb-node[data-rel-id]')]
          .filter((n) => { const b = n.getBoundingClientRect(); return b.right > r.x && b.left < r.x + r.w && b.bottom > r.y && b.top < r.y + r.h })
          .map((n) => n.dataset.relId!)
        const prev = add ? usePicked.getState().ids : []
        usePicked.setState({ ids: [...new Set([...prev, ...hit])] })
        if (hit.length) onDone() // hand back to Move and select so the group can be dragged straight away
      }} />
  )
}
