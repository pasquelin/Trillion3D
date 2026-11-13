/** A profile of a table: its row, how many holds it has, its key. */
interface Held<P> {
  readonly profile: P
  readonly row: number
  readonly key: string
  count: number
}

/**
 * A TABLE OF PROFILES THE MATERIALS NAME — the subsurface profiles, the toon ones —, counted as
 * they are held: row 0 is the default profile's, which nothing holds; a profile takes a row from
 * 1, the same row for the same key, a free one for a new key, and keeps it until it is given back
 * as many times as it was taken. Its last hold given back frees its row, which then reads `free`,
 * and the table shrinks past its last held row: a page that names profile after profile — an
 * editor's slider dragged across one — keeps the rows of those its materials wear, never of all.
 * Past `max` profiles held at once a new one is refused; `admit` may refuse one too, by throwing,
 * before anything is written, and `freed` hears a profile's row freed. `revision` moves with each
 * row taken or freed.
 */
export function profileTable<P, F>(
  name: string,
  max: number,
  free: F,
  keyOf: (profile: P) => string,
  { admit, freed }: { admit?(profile: P): void; freed?(profile: P): void } = {},
) {
  const rows: (P | F)[] = []
  const held = new Map<string, Held<P>>()
  const byRow = new Map<number, Held<P>>()
  const freeRows: number[] = []
  const table = {
    /** The rows, row 1 first: a profile held, or `free`. */
    rows: rows as readonly (P | F)[],
    revision: 0,
    /** One hold of `profile`'s row. */
    take(profile: P) {
      const key = keyOf(profile)
      const known = held.get(key)
      if (known) return (++known.count, known.row)
      if (held.size >= max) throw new RangeError(`at most ${max} ${name} profiles`)
      admit?.(profile)
      const row = freeRows.pop() ?? rows.length + 1
      rows[row - 1] = profile
      const entry = { profile, row, key, count: 1 }
      held.set(key, entry)
      byRow.set(row, entry)
      table.revision++
      return row
    },
    /** Gives back one hold of `row`; 0, the default profile's, is never held. */
    release(row: number) {
      const entry = byRow.get(row)
      if (!entry || --entry.count > 0) return
      held.delete(entry.key)
      byRow.delete(row)
      freed?.(entry.profile)
      rows[row - 1] = free
      freeRows.push(row)
      while (rows.length > 0 && !byRow.has(rows.length)) {
        freeRows.splice(freeRows.indexOf(rows.length), 1)
        rows.pop()
      }
      table.revision++
    },
  }
  return table
}

/**
 * What each owner — a material's record — holds, and the hook that gives it back when the record is
 * disposed, set once: `hold` gives back what the owner held before, so a hold taken first keeps a
 * record that stays on its profile on its row. The hook run twice, or once the owner holds nothing,
 * gives back nothing more; an owner the page lets go of, never disposed — a closed world's record —,
 * gives back what it held as it is collected.
 */
export function ownedHolds<H>(letGo: (held: H) => void) {
  /** What an owner holds, apart from it: what the collector hands back names no owner. */
  type Cell = { held: H }
  const owned = new WeakMap<object, { cell: Cell; hook: () => void }>()
  const collected = new FinalizationRegistry<Cell>((cell) => letGo(cell.held))
  return {
    /** Whether `owner` holds anything. */
    holds: (owner: object) => owned.has(owner),
    /** `held` now `owner`'s, what it held before given back. */
    hold(owner: { released: Set<() => void> }, held: H) {
      const before = owned.get(owner)
      if (before) {
        letGo(before.cell.held)
        before.cell.held = held
        return
      }
      const cell = { held }
      const hook = () => {
        if (!owned.delete(owner)) return
        collected.unregister(owner)
        letGo(cell.held)
      }
      owned.set(owner, { cell, hook })
      collected.register(owner, cell, owner)
      owner.released.add(hook)
    },
  }
}
