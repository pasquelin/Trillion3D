// What each function of `node:fs` tells about the files a test reads, by its name without `Sync`:
// the one table `observe.ts` watches the calls by. A function this table does not name is unknown,
// and the test that calls it is never recorded green: a new Node.js version cannot open a hole.

/** What a program learns of a path: the bytes under it, its times and size (`stat` follows a link,
 *  `lstat` does not), whether it is there, that it is not (`absent`), the names in a folder or in a
 *  whole tree, the path a link leads to. */
export type Look = 'content' | 'stat' | 'lstat' | 'exists' | 'absent' | 'names' | 'tree' | 'real'

/** What one call does to a path, in order: it learns something of it, or it makes it (writes,
 *  replaces or removes it), so what is read there afterwards is the test's own product. */
type Effect = readonly ['look', Look, unknown] | readonly ['made', unknown]

type Call = (args: readonly unknown[]) => readonly Effect[] | null

const look =
  (kind: Look): Call =>
  ([path]) => [['look', kind, path]]
/** Makes or removes a path, which works or not by what is there. */
const make: Call = ([path]) => [
  ['look', 'exists', path],
  ['made', path],
]
const nothing: Call = () => []

const option = (options: unknown, name: string): unknown =>
  typeof options === 'object' && options ? (options as Record<string, unknown>)[name] : undefined

/** A file opened with `flags`: `w` alone replaces it whatever it held; `x` depends on its absence,
 *  the others on its bytes. Flags given as a number are not read: unknown. */
function opened(path: unknown, flags: unknown): readonly Effect[] | null {
  if (typeof flags !== 'string') return null
  if (flags === 'w' || flags === 'w+') return [['made', path]]
  if (flags.startsWith('w')) return make([path])
  // An open file tells its times too, through its number or its handle.
  const read = [
    ['look', 'content', path],
    ['look', 'stat', path],
  ] as const
  return flags.startsWith('r') && !flags.includes('+') ? read : [...read, ['made', path]]
}

const listed: Call = ([path, options]) => [
  ['look', option(options, 'recursive') ? 'tree' : 'names', path],
]

const copied: Call = ([from, to]) => [
  ['look', 'content', from],
  ['made', to],
]

/** A copy that may refuse to replace what is there (`COPYFILE_EXCL`, `errorOnExist`, `force`). */
const copiedUnless: Call = ([from, to, how]) => [
  ...(typeof how === 'number' || typeof how === 'object' ? make([to])!.slice(0, 1) : []),
  ...copied([from, to])!,
]

const CALLS: Readonly<Record<string, Call>> = {
  readFile: look('content'),
  createReadStream: look('content'),
  openAsBlob: look('content'),
  stat: look('stat'),
  lstat: look('lstat'),
  exists: look('exists'),
  // What may be done with a file is in its mode.
  access: ([path, mode]) => [['look', typeof mode === 'number' && mode ? 'stat' : 'exists', path]],
  readlink: look('real'),
  realpath: look('real'),
  readdir: listed,
  opendir: listed,
  open: ([path, flags]) => opened(path, typeof flags === 'function' ? 'r' : (flags ?? 'r')),
  writeFile: ([path, , options]) => opened(path, option(options, 'flag') ?? 'w'),
  createWriteStream: ([path, options]) => opened(path, option(options, 'flags') ?? 'w'),
  appendFile: ([path]) => opened(path, 'a'),
  truncate: ([path]) => opened(path, 'a'),
  copyFile: copiedUnless,
  cp: copiedUnless,
  link: ([from, to]) => copiedUnless([from, to, {}]),
  rename: ([from, to]) => [...copied([from, to])!, ['made', from]],
  // Never the test's own: what is read through a link is what it leads to.
  symlink: ([, path]) => [['look', 'exists', path]],
  mkdir: make,
  rm: make,
  rmdir: make,
  unlink: make,
}

/** Functions that name no path, or that change a file without reading it: a change to a file the
 *  repository holds shows in its times, which `inputs.ts` checks. */
const NEUTRAL = new Set(
  (
    'close fstat fsync fdatasync fchmod fchown ftruncate futimes read readv write writev ' +
    'chmod chown lchmod lchown utimes lutimes unwatchFile _toUnixTimestamp'
  ).split(' '),
)

/** Functions that make a folder of a fresh name: everything under it is the test's own. */
export const FRESH_FOLDER = new Set(['mkdtemp', 'mkdtempDisposable'])

/** `name` as the table spells it. */
export const callName = (name: string) => name.replace(/Sync$/, '')

/** What a call of `name` with `args` learns and makes; null when that cannot be told. */
export function effectsOf(name: string, args: readonly unknown[]): readonly Effect[] | null {
  const call = callName(name)
  if (FRESH_FOLDER.has(call) || NEUTRAL.has(call)) return nothing(args)
  return Object.hasOwn(CALLS, call) ? CALLS[call]!(args) : null
}
