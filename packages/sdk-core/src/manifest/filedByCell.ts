/** Where records go by cell: record `i` at `place[i]`, cell `c`'s from `start[c]` to
 *  `start[c + 1]`, in the order they come. */
export function filedByCell(cellOf: Int32Array, cells: number) {
  const start = new Uint32Array(cells + 1)
  for (const cell of cellOf) start[cell + 1]++
  for (let cell = 0; cell < cells; cell++) start[cell + 1] += start[cell]
  const next = start.slice(),
    place = new Uint32Array(cellOf.length)
  for (let i = 0; i < cellOf.length; i++) place[i] = next[cellOf[i]]++
  return { cellOf, start, place }
}
export type FiledByCell = ReturnType<typeof filedByCell>
