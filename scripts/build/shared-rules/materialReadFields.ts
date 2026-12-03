// Which fields a material of one kind reads in one state (`materialReads.ts`): those a value of which
// changes a word its passes read in that state (`materialReadProbe.ts`, `readsWord`). Every field the
// kind takes is written, none set aside by what it stands for: a field that moves how the passes read
// the words alone, at each of its values; the others together, added to the unwritten state — a group
// parted where it changes something —, and left out of them all written at once — a group parted where
// leaving it out changes something —, so that a field read only beside another (a glow's intensity
// beside its colour) and one another turns off (a cloth beside a clear coat) are both found. A state
// reads few of the fields not yet found read: most cost a few writes.
import type { MaterialParameters } from '../../../packages/sdk-core/src/world/material/materialParameters.ts'
import {
  readMaterial,
  readState,
  sameDrawn,
  sameRead,
  type Probes,
  type Read,
} from './materialReadProbe.ts'

/** A field and the values it is written with. */
export type Field = readonly [string, readonly unknown[]]

/** The fields how the passes of a surface read its words is made of (`WordReading`): its sky, its
 *  sides, its shading model, its blend, its cut and its transmission — and, of a kind, any field a
 *  write of which moves it (`movers`): a wireframe draws its faces as lines, seen from both sides.
 *  A write of others that moves it is refused (`readTogether`). */
export const READING_FIELDS: ReadonlySet<string> = new Set([
  'sky',
  'side',
  'shadingModel',
  'transparent',
  'blending',
  'alphaTest',
  'transmission',
])

/** What a probe of one state reads with: the kind, the state, what the engine makes of it, and the
 *  fields of the kind that move how its passes read its words (`READING_FIELDS`, `movers`). */
export interface StateProbe {
  readonly kind: string
  readonly state: MaterialParameters
  readonly unwritten: Read
  readonly moving: ReadonlySet<string>
}

/** The fields of `fields` that move how the passes of a fresh surface of `kind` read its words, at
 *  one of their values, beside those named so (`READING_FIELDS`). */
export function movers(kind: string, fields: readonly Field[], p: Probes): ReadonlySet<string> {
  const fresh = readState(kind, {}, p)
  const moved = fields.filter(([name, values]) =>
    values.some((value) => {
      const read = readState(kind, { [name]: value }, p)
      return read !== undefined && !sameRead(read.reading, fresh?.reading)
    }),
  )
  return new Set([...READING_FIELDS, ...moved.map(([name]) => name)])
}

/** What the engine makes of the state of `probe` written values, each set of them read once
 *  (`Writes`): refused, it is a fault of the probe — a field every value of which the kind refuses is
 *  never written. */
type Writes = (values: readonly [string, unknown][]) => Read

/** The writes of the state of `probe`, each field at one value: a set of fields is read once, by
 *  their names. */
function writesOf({ kind, state }: StateProbe, p: Probes): Writes {
  const read = new Map<string, Read>()
  return (values) => {
    const key = values.map(([name]) => name).join(',')
    let held = read.get(key)
    if (!held) {
      held = readMaterial(kind, (m) => Object.assign(m, state, Object.fromEntries(values)), p)
      if (held === undefined) throw new Error(`${kind} refused ${values.map(([n]) => n)}`)
      read.set(key, held)
    }
    return held
  }
}

/** Whether `read` is taken and drawn where `than` is: a surface its passes refuse (a transmission
 *  composed otherwise than normally) is none. */
export const drawable = (read: Read | undefined, than: Read | undefined): read is Read =>
  read !== undefined && (than?.reading === undefined || read.reading !== undefined)

/** Whether the state of `probe` reads `field` at `value`: the value changes what the passes read, or
 *  how they read it — a value that makes it a surface its passes refuse reads nothing. The state written so is read once a run (`readState`): it is often one of its
 *  own. */
function readsAt(probe: StateProbe, [field, value]: [string, unknown], p: Probes) {
  const read = readState(probe.kind, { ...probe.state, [field]: value }, p)
  return (
    drawable(read, probe.unwritten) &&
    !(sameRead(read.reading, probe.unwritten.reading) && sameDrawn(read, probe.unwritten))
  )
}

/** Whether `read`, of the state of `probe`, is drawn as `than` by the passes that read the state. */
const same = (probe: StateProbe, read: Read, than: Read) =>
  sameDrawn(read, than, probe.unwritten.reading)

/** The fields of `together`, each at its value, the state of `probe` reads added to it: none where
 *  added together they change nothing, else those each half reads. None of them moves the reading. */
function readTogether(probe: StateProbe, together: [string, unknown][], write: Writes): string[] {
  const read = write(together)
  if (!sameRead(read.reading, probe.unwritten.reading))
    throw new Error(
      `${together.map(([n]) => n)} moved how ${probe.kind} reads its fields: ${JSON.stringify(
        probe.unwritten.reading,
      )} to ${JSON.stringify(read.reading)}`,
    )
  if (same(probe, read, probe.unwritten)) return []
  if (together.length === 1) return [together[0]![0]]
  const half = together.length >> 1
  return [
    ...readTogether(probe, together.slice(0, half), write),
    ...readTogether(probe, together.slice(half), write),
  ]
}

/** The fields of `names` the state of `probe` reads beside the others of `batch`, all written at
 *  their values: none where leaving them all out changes nothing — the fields of a group never undo
 *  each other's change —, else those of each half. */
function readLeftOut(
  probe: StateProbe,
  batch: readonly [string, unknown][],
  names: readonly string[],
  write: Writes,
): string[] {
  const all = write(batch)
  const search = (part: readonly string[]): string[] => {
    const without = write(batch.filter(([name]) => !part.includes(name)))
    if (same(probe, without, all)) return []
    if (part.length === 1) return [...part]
    const half = part.length >> 1
    return [...search(part.slice(0, half)), ...search(part.slice(half))]
  }
  return search(names)
}

/**
 * The fields of `open` the state of `probe` reads, of the fields `fields` the kind takes: each field
 * that moves how its passes read its words (`StateProbe.moving`) at one of its values (`readsAt`);
 * the others written all at their first values, then those of more at their second… — the open ones
 * added to the unwritten state (`readTogether`) and left out of all (`readLeftOut`).
 */
export function readIn(
  probe: StateProbe,
  fields: readonly Field[],
  open: ReadonlySet<string>,
  p: Probes,
): Set<string> {
  const read = new Set<string>()
  const words = fields.filter(([name]) => !probe.moving.has(name))
  for (const [name, values] of fields)
    if (probe.moving.has(name) && open.has(name))
      if (values.some((value) => readsAt(probe, [name, value], p))) read.add(name)
  const most = words.reduce((most, [, values]) => Math.max(most, values.length), 0)
  for (let at = 0; at < most; at++) {
    const batch = words.map(([name, values]): [string, unknown] => [
      name,
      values[Math.min(at, values.length - 1)],
    ])
    const left = (name: string, values: readonly unknown[]) =>
      open.has(name) && !read.has(name) && values.length > at
    // Within one round each field holds one value: a set of fields is read once, by its names.
    const write = writesOf(probe, p)
    const added = batch.filter((_, i) => left(...words[i]!))
    if (added.length) for (const name of readTogether(probe, added, write)) read.add(name)
    const still = words.filter((field) => left(...field)).map(([name]) => name)
    if (still.length) for (const name of readLeftOut(probe, batch, still, write)) read.add(name)
  }
  return read
}
