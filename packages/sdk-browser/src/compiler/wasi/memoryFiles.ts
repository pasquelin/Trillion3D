/**
 * The files a compilation in the page reads and writes: a tree held in memory, folders and plain
 * files, no link. The compiler's WebAssembly sees it through WASI (`wasiFiles.ts`), the page fills
 * its sources before the run and reads its cache after. A path is read from a folder, `.` staying
 * and `..` climbing, never above the root.
 */
import { ERRNO } from './wasiLayout.ts'

/** A plain file: its bytes, of which the first `size` are the file's, the rest room to grow. */
export interface FileNode {
  kind: 'file'
  ino: bigint
  bytes: Uint8Array
  size: number
  mtime: bigint
}

/** A folder: its entries by name, and the folder it lies in (the root its own). */
export interface FolderNode {
  kind: 'folder'
  ino: bigint
  entries: Map<string, FileNode | FolderNode>
  parent: FolderNode | null
  mtime: bigint
}

export type FileTreeNode = FileNode | FolderNode

/** Where a path leads: the folder its last name lies in, that name, and what is there if any. */
export interface Found {
  folder: FolderNode
  name: string
  node: FileTreeNode | undefined
}

/** The tree, its root, and the clock its writes are stamped by, in nanoseconds since the epoch. */
export interface MemoryFiles {
  root: FolderNode
  now: () => bigint
  nextIno: () => bigint
}

/** An empty tree. */
export function createMemoryFiles(now: () => bigint): MemoryFiles {
  let ino = 0n
  const nextIno = () => ++ino
  const root: FolderNode = {
    kind: 'folder',
    ino: nextIno(),
    entries: new Map(),
    parent: null,
    mtime: now(),
  }
  return { root, now, nextIno }
}

/** A path's names, the empty and `.` ones dropped. */
const namesOf = (path: string) => path.split('/').filter((name) => name && name !== '.')

/** The folder `name` names from `folder`: `..` its parent, the root its own. */
function step(folder: FolderNode, name: string): FileTreeNode | undefined {
  if (name === '..') return folder.parent ?? folder
  return folder.entries.get(name)
}

/**
 * Where `path` leads from `from`, every name but the last a folder: an absolute path from the
 * root. A path of no name, or ending in `..`, leads to a folder itself, named `.` in it.
 * @returns The place, or the WASI error of a name before the last that is missing or no folder.
 */
export function find(files: MemoryFiles, from: FolderNode, path: string): Found | number {
  const names = namesOf(path)
  let folder = path.startsWith('/') ? files.root : from
  const last = names.at(-1)
  const itself = last === undefined || last === '..'
  for (const name of itself ? names : names.slice(0, -1)) {
    const next = step(folder, name)
    if (!next) return ERRNO.NOENT
    if (next.kind !== 'folder') return ERRNO.NOTDIR
    folder = next
  }
  if (itself) return { folder, name: '.', node: folder }
  return { folder, name: last, node: folder.entries.get(last) }
}

/** A new empty file named `name` in `folder`. */
export function addFile(files: MemoryFiles, folder: FolderNode, name: string): FileNode {
  return linked(folder, name, {
    kind: 'file',
    ino: files.nextIno(),
    bytes: new Uint8Array(0),
    size: 0,
    mtime: files.now(),
  })
}

/** A new empty folder named `name` in `folder`. */
export function addFolder(files: MemoryFiles, folder: FolderNode, name: string): FolderNode {
  return linked(folder, name, {
    kind: 'folder',
    ino: files.nextIno(),
    entries: new Map(),
    parent: folder,
    mtime: files.now(),
  })
}

/** `node` named `name` in `folder`, the folder changed when it was made. */
function linked<N extends FileNode | FolderNode>(folder: FolderNode, name: string, node: N): N {
  folder.entries.set(name, node)
  folder.mtime = node.mtime
  return node
}

/** `file`'s room grown to hold at least `size` bytes, with room to spare, its bytes kept. */
function grow(file: FileNode, size: number) {
  const grown = new Uint8Array(Math.max(size, file.bytes.length * 2, 4096))
  grown.set(file.bytes.subarray(0, file.size))
  file.bytes = grown
}

/** `file` holding `size` bytes: the new ones zero, the cut ones gone — all of them with its room
 *  when it is emptied. */
export function resize(file: FileNode, size: number) {
  if (size === 0) file.bytes = new Uint8Array(0)
  else if (size > file.bytes.length) grow(file, size)
  else if (size > file.size) file.bytes.fill(0, file.size, size)
  file.size = size
}

/** `bytes` written into `file` at `at`, which grows as it must, a gap before them zero; the file
 *  stamped by `now`. */
export function writeAt(file: FileNode, at: number, bytes: Uint8Array, now: bigint) {
  const end = at + bytes.length
  if (end > file.bytes.length) grow(file, end)
  if (at > file.size) file.bytes.fill(0, file.size, at)
  file.bytes.set(bytes, at)
  file.size = Math.max(file.size, end)
  file.mtime = now
}

/** Whether `inner` is `outer` or lies under it. */
export function within(inner: FolderNode, outer: FolderNode): boolean {
  for (let at: FolderNode | null = inner; at; at = at.parent) if (at === outer) return true
  return false
}

/** The folder `names` lead to from the root, made as needed: why it cannot be — a file on the
 *  way —, else the folder. */
function madeFolder(files: MemoryFiles, names: string[]): FolderNode | string {
  let folder = files.root
  for (const name of names) {
    const next = folder.entries.get(name)
    if (next?.kind === 'file') return `${name} is a file`
    folder = next ?? addFolder(files, folder, name)
  }
  return folder
}

/**
 * `bytes` as the file at `path` from the absolute `folder` (plain names), its folders made, any
 * file there replaced.
 * @returns Why it cannot be — `path` not inside its folder (absolute, or a name empty, `.` or
 *   `..`), a file on its way, a folder at its place —, else `null`.
 */
export function putFile(files: MemoryFiles, folder: string, path: string, bytes: Uint8Array) {
  const names = path.split('/')
  if (names.some((name) => !name || name === '.' || name === '..'))
    return `${path} is not inside its folder`
  const name = names.pop() as string
  const placed = madeFolder(files, [...namesOf(folder), ...names])
  if (typeof placed === 'string') return `${path}: ${placed}`
  if (placed.entries.get(name)?.kind === 'folder') return `${path} is a folder`
  const file = addFile(files, placed, name)
  file.bytes = bytes
  file.size = bytes.length
  return null
}

/** `folder`'s entries by name. */
export const sortedEntries = (folder: FolderNode) =>
  [...folder.entries].sort(([a], [b]) => (a < b ? -1 : 1))

/** Every file under the absolute folder `path`, by its path from that folder: their bytes alone. */
export function listFiles(files: MemoryFiles, path: string): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>()
  const found = find(files, files.root, path)
  if (typeof found === 'number' || found.node?.kind !== 'folder') return out
  const walk = (folder: FolderNode, prefix: string) => {
    for (const [name, node] of sortedEntries(folder)) {
      if (node.kind === 'folder') walk(node, `${prefix}${name}/`)
      else out.set(`${prefix}${name}`, node.bytes.subarray(0, node.size))
    }
  }
  walk(found.node, '')
  return out
}
