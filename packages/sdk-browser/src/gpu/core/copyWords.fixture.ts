// The proof that the programs of a session that draws no copy of a model's instances pay nothing
// for them (`../../visibility/programIdentity.test.ts` and its kin). Its words are derived from what
// declares a copy, never listed by hand: a copy's fields are those of the table that declares them
// (`PAGE_COPY_FIELDS` and its kin), which a record's plain struct names none of and its copies'
// struct adds to the plain one's (both made of the record's tables); its doors are the variables a
// copies' layout alone binds and the functions a copy's raw words are addressed by; what reads a
// copy is every function whose body reads such a field on a value of its record — the struct a
// member is read on told by the program's own declarations (`wgslTypes.fixture.ts`), so a field of
// the same name of another struct is not a copy's —, or names such a door, or calls such a
// function. A plain program declares each record exactly as its plain struct — no copy field, no
// word past it —, binds what its copies' twin binds but the copies' own, with the same types, and
// holds nothing that reads a copy; each field, door and record is proven named by a copies' program.
import assert from 'node:assert/strict'
import { functionReads } from './wgslTypes.fixture.ts'

/** A record a copy's words are named in: its struct as a program of a session that draws no copy
 *  declares it, and as a copies' program does — their WGSL, made of the record's table —, and the
 *  names of the copy's fields, read from the table that declares them. */
export interface CopyRecord {
  readonly plain: string
  readonly copies: string
  readonly fields: readonly string[]
}

/** The names of a table's fields (`PAGE_COPY_FIELDS` and its kin). */
export const fieldNames = (table: readonly (readonly [string, ...unknown[]])[]) =>
  table.map(([name]) => name)

/** What declares a copy in one family's programs: its records, and its doors — the variables a
 *  copies' layout alone binds (`varsAt`), the functions a copy's raw words are addressed by. */
export interface CopyDeclarations {
  readonly records?: readonly CopyRecord[]
  readonly doors?: readonly string[]
}

const named = (name: string) => new RegExp(`\\b${name}\\b`)

/** The field names of each declaration of struct `name` in `text`, in order. */
const structsIn = (text: string, name: string) =>
  [...text.matchAll(new RegExp(`\\bstruct\\s+${name}\\s*\\{([^}]*)\\}`, 'g'))].map(([, body]) =>
    [...body!.matchAll(/(\w+)\s*:/g)].map(([, field]) => field!),
  )

/** A record's name, its plain fields and the copy's own (`CopyRecord.fields`): its plain struct
 *  names none of them, its copies' struct is the plain one and them. */
function recordOf({ plain, copies, fields }: CopyRecord) {
  const name = /\bstruct\s+(\w+)/.exec(plain)?.[1] ?? ''
  const [own = []] = structsIn(plain, name),
    [theirs = []] = structsIn(copies, name)
  assert.ok(fields.length, `${name}: a copy's fields`)
  for (const field of fields) assert.ok(!own.includes(field), `${name}: plain, it names ${field}`)
  assert.deepEqual(
    theirs,
    [...own, ...fields],
    `${name}: the copies' struct, the plain one's fields`,
  )
  return { name, own, fields }
}

/** The functions of `text` that read a copy, each with what it reads: a copy's field read on a value
 *  of its record (`functionReads` tells the struct; one it cannot tell counts as the record), a
 *  door named, or a call of such a function. */
function copyReaders(
  text: string,
  records: readonly { name: string; fields: readonly string[] }[],
  doors: readonly string[],
) {
  const fieldsOf = new Map(records.map(({ name, fields }) => [name, fields]))
  const functions = functionReads(text, new Set(records.flatMap(({ fields }) => fields)))
  const readers = new Map<string, string>()
  for (const [name, { body, reads }] of functions) {
    const read = reads.find(({ field, type }) =>
      type === undefined ? true : fieldsOf.get(type)?.includes(field),
    )
    const door = doors.find((door) => named(door).test(body))
    if (read) readers.set(name, `${read.type ?? '?'}.${read.field}`)
    else if (door) readers.set(name, door)
  }
  for (let grew = true; grew;) {
    grew = false
    for (const [name, { body }] of functions) {
      const called = [...readers.keys()].find((reader) =>
        new RegExp(`\\b${reader}\\s*\\(`).test(body),
      )
      if (!readers.has(name) && called) {
        readers.set(name, `${called}()`)
        grew = true
      }
    }
  }
  return readers
}

/**
 * Fails unless no program of `plain`, by family, declares a record of `declared` otherwise than as
 * its plain struct, names a door, or holds a function that reads a copy (`copyReaders`) — each
 * record proven declared with its copy's fields, each door named, by a program of `copies`, and a
 * function of theirs proven to read a copy.
 */
export function assertNoCopyWords(
  plain: Record<string, readonly string[]>,
  copies: readonly string[],
  declared: CopyDeclarations,
) {
  const records = (declared.records ?? []).map(recordOf),
    doors = declared.doors ?? []
  for (const { name, fields: copy } of records)
    assert.ok(
      copies.some((text) => structsIn(text, name).some((at) => copy.every((f) => at.includes(f)))),
      `${name} declared with a copy's fields by a copies' program`,
    )
  for (const door of doors)
    assert.ok(
      copies.some((text) => named(door).test(text)),
      `${door}, named by a copies' program`,
    )
  assert.ok(
    copies.some((text) => copyReaders(text, records, doors).size),
    'a function of a copies’ program reads a copy',
  )
  for (const [family, texts] of Object.entries(plain))
    for (const text of texts) {
      const where = `in the ${family} of a session that draws no copy`
      for (const { name, own } of records)
        for (const at of structsIn(text, name)) assert.deepEqual(at, own, `${name} ${where}`)
      for (const door of doors) assert.ok(!named(door).test(text), `${door} ${where}`)
      assert.deepEqual([...copyReaders(text, records, doors)], [], `a copy read ${where}`)
    }
}

/** The bindings `text` declares, by `group:binding`: each variable's declaration past its name. */
export function bindingsOf(text: string) {
  const found = new Map<string, string>()
  for (const [, group, binding, declaration] of text.matchAll(
    /@group\((\d+)\)\s*@binding\((\d+)\)\s*var(?:<[^>]*>)?\s*\w+\s*:\s*([^;]+);/g,
  ))
    found.set(`${group}:${binding}`, declaration!.replace(/\s+/g, ''))
  return found
}

/** Fails unless each plain program of `pairs` binds what its copies' twin binds, with the same
 *  types, but the copies' own bindings `own` (`group:binding`), which it binds none of. */
export function assertCopyBindings(
  pairs: readonly (readonly [string, string])[],
  own: readonly string[] = [],
) {
  for (const [plain, copies] of pairs) {
    const theirs = bindingsOf(copies)
    for (const binding of own) theirs.delete(binding)
    assert.deepEqual(bindingsOf(plain), theirs)
  }
}

/** The copies' own bindings of a layout (`entries(true)` past `entries()`), the rest proven the
 *  plain layout's, entry for entry. */
export function copyLayoutBindings(entries: (copies?: boolean) => GPUBindGroupLayoutEntry[]) {
  const plain = entries(),
    copies = entries(true)
  const kept = new Set(plain.map(({ binding }) => binding))
  assert.deepEqual(
    copies.filter(({ binding }) => kept.has(binding)),
    plain,
  )
  const own = copies.filter(({ binding }) => !kept.has(binding)).map(({ binding }) => binding)
  assert.ok(own.length, 'the copies’ layout binds a copy’s own')
  return own
}

/** The variables `texts` declare at `bindings` of `group`: a copies' layout's own, its doors. */
export const varsAt = (texts: readonly string[], group: number, bindings: readonly number[]) => [
  ...new Set(
    texts.flatMap((text) =>
      bindings
        .flatMap((binding) => [
          ...text.matchAll(
            new RegExp(
              `@group\\(${group}\\)\\s*@binding\\(${binding}\\)\\s*var(?:<[^>]*>)?\\s*(\\w+)`,
              'g',
            ),
          ),
        ])
        .map(([, name]) => name!),
    ),
  ),
]
