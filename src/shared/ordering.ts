export interface Orderable {
  id: string
  name: string
  x: number
  y: number
  width: number
  height: number
  layerIndex: number
}

export type SortMode = 'ltr' | 'rtl' | 'layer' | 'name' | 'custom'

/** Natural, case-insensitive compare ("Frame 2" < "Frame 10"). */
export function naturalCompare(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
}

/**
 * Canvas order: group nodes into rows by y, then sort each row by x.
 * A node starts a new row when its y is more than half the row's height
 * below the row's top (row top = first node of the row, row height = its height).
 */
export function canvasOrder<T extends Orderable>(nodes: T[], rightToLeft: boolean): T[] {
  const byY = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x)
  const rows: T[][] = []
  let rowTop = 0
  let rowHeight = 0
  for (const n of byY) {
    if (rows.length === 0 || n.y - rowTop > rowHeight / 2) {
      rows.push([n])
      rowTop = n.y
      rowHeight = n.height
    } else {
      rows[rows.length - 1].push(n)
    }
  }
  const out: T[] = []
  for (const row of rows) {
    row.sort((a, b) => (rightToLeft ? b.x - a.x : a.x - b.x))
    out.push(...row)
  }
  return out
}

export function sortNodes<T extends Orderable>(nodes: T[], mode: SortMode): T[] {
  switch (mode) {
    case 'ltr':
      return canvasOrder(nodes, false)
    case 'rtl':
      return canvasOrder(nodes, true)
    case 'layer':
      // Layers panel order: top-most layer first.
      return [...nodes].sort((a, b) => b.layerIndex - a.layerIndex)
    case 'name':
      return [...nodes].sort((a, b) => naturalCompare(a.name, b.name))
    default:
      return [...nodes]
  }
}

/**
 * Keep a user-defined order stable across selection changes: ids already in
 * `previous` keep their relative order, new ids are appended in `fallback` order.
 */
export function mergeCustomOrder(previous: string[], fallback: string[]): string[] {
  const present = new Set(fallback)
  const kept = previous.filter((id) => present.has(id))
  const keptSet = new Set(kept)
  return [...kept, ...fallback.filter((id) => !keptSet.has(id))]
}
