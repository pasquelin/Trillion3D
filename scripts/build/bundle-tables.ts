// The table of the names the engine renamed (`RENAMED.key`, `sdk-core/src/contracts/renamedNames.ts`)
// as the CDN bundle writes it: its source lists each old name beside the new one, where a person
// finds it by either, and a page downloads the words that changed alone, each once, with the names
// that hold it. The module reads the same table: it is unpacked as the module runs, one time.

/** The built module that holds the table, under `dist/`. */
export const RENAMED_MODULE = 'sdk-core/src/contracts/renamedNames.js'

/** The table's literal in that module: pairs of names, and comment lines. */
const TABLE = /(\bkey: )\{\n([^{}]*)\}/
/** No `_` in a name: it holds the changed words' place (`changeOf`). */
const PAIR = /\b([A-Za-z][A-Za-z\d]*):\s*'([A-Za-z][A-Za-z\d]*)',?/g
const COMMENT_LINE = /^\s*\/\/.*$/gm

/** The words of a name in camel case: each capital starts one. */
const wordsOf = (name: string) => name.split(/(?=[A-Z])/)

/** How many of the first items of `a` and `b` are the same, `most` at most. */
function sameAhead(a: readonly string[], b: readonly string[], most: number) {
  let count = 0
  while (count < most && a[count] === b[count]) count++
  return count
}

/** The change `old` took to become `name`: the words that changed, `from` to `to`, and the name
 *  around them, `_` in their place. */
function changeOf(old: string, name: string) {
  const a = wordsOf(old),
    b = wordsOf(name),
    least = Math.min(a.length, b.length)
  const head = sameAhead(a, b, least)
  const tail = sameAhead([...a].reverse(), [...b].reverse(), least - head)
  const middle = (words: readonly string[]) => words.slice(head, words.length - tail).join('')
  const around = `${a.slice(0, head).join('')}_${a.slice(a.length - tail).join('')}`
  return { change: `${middle(a)}>${middle(b)}`, around }
}

/** `table`, old names to new, as one text: a group a change, `from>to` then each name around it. */
export function packedNames(table: Readonly<Record<string, string>>) {
  const groups = new Map<string, string[]>()
  for (const [old, name] of Object.entries(table)) {
    const { change, around } = changeOf(old, name)
    const group = groups.get(change)
    if (group) group.push(around)
    else groups.set(change, [around])
  }
  return [...groups].map(([change, names]) => [change, ...names].join(' ')).join('|')
}

/** The table `packed` holds (`packedNames`). The bundle writes this function's own text into the
 *  module: it reads nothing but its argument. */
export function unpackedNames(packed: string) {
  const table: Record<string, string> = {}
  for (const group of packed.split('|')) {
    const [change, ...names] = group.split(' ')
    const [from, to] = change.split('>')
    for (const name of names) table[name.replace('_', from)] = name.replace('_', to)
  }
  return table
}

/** `source`, the module `RENAMED_MODULE`, its table packed: the lines it stood on left empty, so
 *  no line moves and the source map stays true. */
export function withPackedNames(source: string) {
  const found = TABLE.exec(source)
  if (!found) throw new Error(`${RENAMED_MODULE}: its table of renamed names is not found`)
  const [literal, key, body] = found
  const pairs = body.replace(COMMENT_LINE, '')
  const rest = pairs.replace(PAIR, '').trim()
  if (rest) throw new Error(`${RENAMED_MODULE}: no pair of names: ${rest}`)
  const table = Object.fromEntries([...pairs.matchAll(PAIR)].map(([, old, name]) => [old, name]))
  const text = JSON.stringify(packedNames(table))
  const lines = '\n'.repeat(body.split('\n').length)
  const packed = `${key}/* @__PURE__ */ unpackedNames(${text})${lines}`
  return `${source.replace(literal, () => packed)}\n${unpackedNames.toString()}\n`
}
