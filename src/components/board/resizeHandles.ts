/** Edge and corner handles shared by the single-element resize (ElementShell) and the multi-select box (GroupResize). */
export type Dir = 'n' | 'e' | 's' | 'w' | 'ne' | 'nw' | 'se' | 'sw'
export const DIRS: Dir[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w']
export const CORNERS: Dir[] = ['nw', 'ne', 'se', 'sw']

/** Where a handle sits on its box, and the cursor it shows. */
export const handlePos = (d: Dir): React.CSSProperties => ({
  left: d.includes('w') ? 0 : d.includes('e') ? '100%' : '50%', top: d.includes('n') ? 0 : d.includes('s') ? '100%' : '50%',
  cursor: d === 'n' || d === 's' ? 'ns-resize' : d === 'e' || d === 'w' ? 'ew-resize' : d === 'nw' || d === 'se' ? 'nwse-resize' : 'nesw-resize',
})
