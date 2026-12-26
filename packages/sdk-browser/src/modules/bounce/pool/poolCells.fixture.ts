// The cells of a pool's table (`poolWgsl.ts`), as a test names them: the entry a cell takes — the remainders of its coordinates modulo
// the side, in the order level, z, y, x — and the cells a bitmap of marks names.
import type { BounceCascades } from '../../../../../sdk-core/src/bounce/cascades.ts'

/** The remainders of a cell modulo the side: the entry of the table that names it, in the order level, z, y, x. */
export const poolEntryOf = (
  cascades: BounceCascades,
  level: number,
  x: number,
  y: number,
  z: number,
) => {
  const { size } = cascades
  const wrap = (v: number) => ((v % size) + size) % size
  return ((level * size + wrap(z)) * size + wrap(y)) * size + wrap(x)
}

/** The cells a bitmap of marks names, as the levels hold them now: each bit an entry — the remainders of a cell modulo the side, in the order
 *  level, z, y, x —, the cell of the level's cube those remainders name. */
export function markedCells(cascades: BounceCascades, bits: Uint32Array) {
  const { size, cells } = cascades
  const cells3 = [] as { level: number; cell: number[] }[]
  for (let entry = 0; entry < cascades.levels.length * cells; entry++) {
    if (!((bits[entry >> 5] >>> (entry & 31)) & 1)) continue
    const level = Math.floor(entry / cells)
    const rest = entry - level * cells
    const remainder = [
      rest % size,
      Math.floor(rest / size) % size,
      Math.floor(rest / (size * size)),
    ]
    const { base } = cascades.levels[level]
    cells3.push({
      level,
      cell: remainder.map((r, axis) => base[axis] + ((((r - base[axis]) % size) + size) % size)),
    })
  }
  return cells3
}

/** The misses of the entry: `count` of them, each at the offset `units` (the units of the precision, `POOL_ADAPTIVE.precision`). */
export const miss = (
  misses: Uint32Array,
  entries: number,
  entry: number,
  count: number,
  units: [number, number, number],
) => {
  misses[entry] = count
  for (let axis = 0; axis < 3; axis++) misses[(axis + 1) * entries + entry] = count * units[axis]
}
