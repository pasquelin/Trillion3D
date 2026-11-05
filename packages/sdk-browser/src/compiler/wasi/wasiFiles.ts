/**
 * The file calls of WASI preview 1 over the tree in memory (`memoryFiles.ts`), the ones the Rust
 * standard library and wasi-libc make: descriptors, reads and writes, seeks, folders and their
 * listings, renames, removals, a file's state. One folder is handed to the module, `/`
 * (`ROOT_FD`); every descriptor holds every right; there is no link, so a link is never followed
 * and never made. The three standard streams are the host's: the output and the error go to it
 * as they are written, the input comes from it, a read waiting until it has bytes or ends.
 *
 * Each call reads its arguments as the module passed them — an `i32` as an unsigned number, an
 * `i64` as a signed bigint — and the module's memory as it is at the call, which another thread
 * may have grown: its views are taken anew each time.
 */
import { clampLowWins } from '../../../../math/src/scalar/reals.ts'
import type { Call } from './mailbox.ts'
import {
  addFile,
  addFolder,
  find,
  resize,
  sortedEntries,
  within,
  writeAt,
  type FileNode,
  type FileTreeNode,
  type FolderNode,
  type Found,
  type MemoryFiles,
} from './memoryFiles.ts'
import {
  ALL_RIGHTS,
  DIRENT,
  ERRNO,
  FDFLAGS_APPEND,
  FDSTAT,
  FILESTAT,
  FILETYPE,
  OFLAGS,
  ROOT_FD,
} from './wasiLayout.ts'

/** An open descriptor: what it opened, where it reads and writes, whether it appends, and its
 *  folder's entries as its listing first read them. */
interface Descriptor {
  node: FileTreeNode
  at: number
  append: boolean
  listed?: [string, FileTreeNode][]
}

/** The standard streams as the host serves them. */
export interface Streams {
  /** Bytes the module wrote out (descriptor 1) or as errors (descriptor 2), copied out of its
   *  memory. */
  write(fd: 1 | 2, bytes: Uint8Array): void
  /** The input's next bytes, `null` once it ended. */
  read(): Promise<Uint8Array | null>
}

/** What every call reads: the tree, the open descriptors, the module's memory and its last view,
 *  the streams. */
interface Context {
  files: MemoryFiles
  open: Map<number, Descriptor>
  memory: () => ArrayBufferLike
  view: DataView | null
  streams: Streams
  nextFd: number
}

/** A plain file's descriptor. */
type FileDescriptor = Descriptor & { node: FileNode }

type Word = number | bigint

const decoder = new TextDecoder()
const encoder = new TextEncoder()
const n = Number

/** A view of the module's memory, made anew once the memory grew. */
function viewOf(context: Context) {
  const memory = context.memory()
  if (context.view?.buffer !== memory) context.view = new DataView(memory)
  return context.view
}

/** `visit` called with the start and length of each of the `count` iovecs at `at`, in turn, until
 *  it answers `false`. */
function eachIovec(
  view: DataView,
  at: number,
  count: number,
  visit: (start: number, length: number) => boolean | void,
) {
  for (let k = 0; k < count; k++)
    if (visit(view.getUint32(at + 8 * k, true), view.getUint32(at + 8 * k + 4, true)) === false)
      return
}

/** A node's WASI type. */
const typeOf = (node: FileTreeNode) =>
  node.kind === 'folder' ? FILETYPE.DIRECTORY : FILETYPE.REGULAR_FILE

/** `node`'s state written at `at` as a `filestat`. */
function writeFilestat(view: DataView, at: number, node: FileTreeNode) {
  const size = node.kind === 'file' ? node.size : 0
  new Uint8Array(view.buffer, at, FILESTAT.BYTES).fill(0)
  view.setBigUint64(at + FILESTAT.INO, node.ino, true)
  view.setUint8(at + FILESTAT.FILETYPE, typeOf(node))
  view.setBigUint64(at + FILESTAT.NLINK, 1n, true)
  view.setBigUint64(at + FILESTAT.SIZE, BigInt(size), true)
  for (const field of [FILESTAT.ATIM, FILESTAT.MTIM, FILESTAT.CTIM])
    view.setBigUint64(at + field, node.mtime, true)
}

/** The descriptor `fd`. */
const held = (context: Context, fd: Word) => context.open.get(n(fd))

/** The plain file descriptor `fd` opened, or why it is none. */
function heldFile(context: Context, fd: Word): FileDescriptor | number {
  const descriptor = held(context, fd)
  if (!descriptor) return ERRNO.BADF
  if (descriptor.node.kind !== 'file') return ERRNO.ISDIR
  return descriptor as FileDescriptor
}

/** Where the path of `length` bytes at `at` leads from the open folder `fd`, or why not. */
function locate(context: Context, fd: Word, at: Word, length: Word): Found | number {
  const descriptor = held(context, fd)
  if (!descriptor) return ERRNO.BADF
  if (descriptor.node.kind !== 'folder') return ERRNO.NOTDIR
  const path = decoder.decode(new Uint8Array(context.memory(), n(at), n(length)).slice())
  return find(context.files, descriptor.node, path)
}

/** Where the path leads, and what is there: an error when nothing is. */
function locateNode(context: Context, fd: Word, at: Word, length: Word) {
  const found = locate(context, fd, at, length)
  if (typeof found === 'number') return found
  const { node } = found
  return node ? { ...found, node } : ERRNO.NOENT
}

/**
 * The file calls of `files`, the module's memory read through `memory`, the streams served by
 * `streams`.
 */
export function wasiFiles(
  files: MemoryFiles,
  memory: () => ArrayBufferLike,
  streams: Streams,
): Record<string, Call> {
  const context: Context = {
    files,
    open: new Map([[ROOT_FD, { node: files.root, at: 0, append: false }]]),
    memory,
    view: null,
    streams,
    nextFd: ROOT_FD + 1,
  }
  return {
    ...streamCalls(context),
    ...stateCalls(context),
    ...placeCalls(context),
    ...openCalls(context),
    ...changeCalls(context),
  }
}

/** What `path_open` opens at `found` under `oflags`: the node made, emptied or as it is. */
function openNode(files: MemoryFiles, found: Found, oflags: number): FileTreeNode | number {
  const { node } = found
  if (node && oflags & OFLAGS.CREAT && oflags & OFLAGS.EXCL) return ERRNO.EXIST
  if (!node) {
    if (!(oflags & OFLAGS.CREAT) || oflags & OFLAGS.DIRECTORY) return ERRNO.NOENT
    return addFile(files, found.folder, found.name)
  }
  if (oflags & OFLAGS.DIRECTORY && node.kind !== 'folder') return ERRNO.NOTDIR
  if (oflags & OFLAGS.TRUNC) {
    if (node.kind === 'folder') return ERRNO.ISDIR
    resize(node, 0)
    node.mtime = files.now()
  }
  return node
}

/** `from` moved to `to`: a file over a file, a folder over an empty folder, never into itself. */
function rename(from: Found, to: Found): number {
  const moved = from.node
  if (!moved) return ERRNO.NOENT
  if (moved === to.node) return ERRNO.SUCCESS
  if (to.node?.kind === 'folder') {
    if (moved.kind !== 'folder') return ERRNO.ISDIR
    if (to.node.entries.size) return ERRNO.NOTEMPTY
  } else if (to.node && moved.kind === 'folder') return ERRNO.NOTDIR
  if (moved.kind === 'folder' && within(to.folder, moved)) return ERRNO.INVAL
  from.folder.entries.delete(from.name)
  to.folder.entries.set(to.name, moved)
  if (moved.kind === 'folder') moved.parent = to.folder
  return ERRNO.SUCCESS
}

/** The calls that open: the handed folder, `path_open`, a path's state. */
function openCalls(context: Context): Record<string, Call> {
  return {
    fd_prestat_get(fd, at) {
      if (fd !== ROOT_FD) return ERRNO.BADF
      viewOf(context).setUint32(n(at), 0, true)
      viewOf(context).setUint32(n(at) + 4, 1, true)
      return ERRNO.SUCCESS
    },
    fd_prestat_dir_name(fd, at, length) {
      if (fd !== ROOT_FD) return ERRNO.BADF
      new Uint8Array(context.memory(), n(at), n(length)).set(encoder.encode('/'))
      return ERRNO.SUCCESS
    },
    path_open(fd, _dirflags, at, length, oflags, _base, _inheriting, fdflags, out) {
      const found = locate(context, fd, at, length)
      if (typeof found === 'number') return found
      const opened = openNode(context.files, found, n(oflags))
      if (typeof opened === 'number') return opened
      const descriptor = context.nextFd++
      const append = (n(fdflags) & FDFLAGS_APPEND) !== 0
      context.open.set(descriptor, { node: opened, at: 0, append })
      viewOf(context).setUint32(n(out), descriptor, true)
      return ERRNO.SUCCESS
    },
    path_filestat_get(fd, _flags, at, length, out) {
      const found = locateNode(context, fd, at, length)
      if (typeof found === 'number') return found
      writeFilestat(viewOf(context), n(out), found.node)
      return ERRNO.SUCCESS
    },
    path_filestat_set_times: () => ERRNO.SUCCESS,
  }
}

/** The calls that change the tree: folders made and removed, files removed, renames. */
function changeCalls(context: Context): Record<string, Call> {
  return {
    path_create_directory(fd, at, length) {
      const found = locate(context, fd, at, length)
      if (typeof found === 'number') return found
      if (found.node) return ERRNO.EXIST
      addFolder(context.files, found.folder, found.name)
      return ERRNO.SUCCESS
    },
    path_unlink_file(fd, at, length) {
      const found = locateNode(context, fd, at, length)
      if (typeof found === 'number') return found
      if (found.node.kind === 'folder') return ERRNO.ISDIR
      found.folder.entries.delete(found.name)
      return ERRNO.SUCCESS
    },
    path_remove_directory(fd, at, length) {
      const found = locateNode(context, fd, at, length)
      if (typeof found === 'number') return found
      if (found.node.kind !== 'folder') return ERRNO.NOTDIR
      if (found.node === context.files.root) return ERRNO.ACCES
      if (found.node.entries.size) return ERRNO.NOTEMPTY
      found.folder.entries.delete(found.name)
      return ERRNO.SUCCESS
    },
    path_rename(fd, at, length, toFd, toAt, toLength) {
      const from = locate(context, fd, at, length)
      if (typeof from === 'number') return from
      const to = locate(context, toFd, toAt, toLength)
      if (typeof to === 'number') return to
      return rename(from, to)
    },
    path_readlink: () => ERRNO.INVAL,
    path_symlink: () => ERRNO.NOTSUP,
    path_link: () => ERRNO.NOTSUP,
  }
}

/**
 * `count` iovecs at `at` written to descriptor `fd` from `offset` (its own place if `null`): the
 * bytes written, or a negative error. A file takes them straight from the module's memory; a
 * stream, which the host keeps past the call, a copy.
 */
function writeTo(context: Context, fd: number, at: number, count: number, offset: number | null) {
  const view = viewOf(context)
  if (fd === 1 || fd === 2) {
    let total = 0
    eachIovec(view, at, count, (start, length) => {
      context.streams.write(fd, new Uint8Array(view.buffer, start, length).slice())
      total += length
    })
    return total
  }
  const descriptor = heldFile(context, fd)
  if (typeof descriptor === 'number') return -descriptor
  const file = descriptor.node
  const start = offset ?? (descriptor.append ? file.size : descriptor.at)
  const now = context.files.now()
  let place = start
  eachIovec(view, at, count, (from, length) => {
    writeAt(file, place, new Uint8Array(view.buffer, from, length), now)
    place += length
  })
  if (offset === null) descriptor.at = place
  return place - start
}

/** `count` iovecs at `at` filled from descriptor `fd` from `offset` (its own place if `null`): the
 *  bytes read, or a negative error. */
function readFrom(context: Context, fd: number, at: number, count: number, offset: number | null) {
  const descriptor = heldFile(context, fd)
  if (typeof descriptor === 'number') return -descriptor
  const file = descriptor.node
  const view = viewOf(context)
  const start = offset ?? descriptor.at
  let place = start
  eachIovec(view, at, count, (into, length) => {
    const taken = clampLowWins(file.size - place, 0, length)
    new Uint8Array(view.buffer, into, taken).set(file.bytes.subarray(place, place + taken))
    place += taken
    return taken === length
  })
  if (offset === null) descriptor.at = place
  return place - start
}

/** A count written at `out`, or the error a negative count carries. */
function counted(context: Context, count: number, out: Word) {
  if (count < 0) return -count
  viewOf(context).setUint32(n(out), count, true)
  return ERRNO.SUCCESS
}

/** The calls on a descriptor's bytes: reads and writes, the standard streams among them. */
function streamCalls(context: Context): Record<string, Call> {
  // The input's bytes read and not yet handed over; `null` once it ended.
  let pending: Uint8Array | null = new Uint8Array(0)
  /** The input's next bytes laid into the iovecs at `at`; what does not fit is kept for later. */
  const readOnce = async (at: number, count: number) => {
    while (pending && pending.length === 0) pending = await context.streams.read()
    const view = viewOf(context)
    let total = 0
    eachIovec(view, at, count, (start, length) => {
      if (!pending) return false
      const taken = Math.min(length, pending.length)
      new Uint8Array(view.buffer, start, taken).set(pending.subarray(0, taken))
      pending = pending.subarray(taken)
      total += taken
    })
    return total
  }
  // One read of the input at a time, in the order they came: two threads never share `pending`.
  let turn: Promise<unknown> = Promise.resolve()
  const readInput = (at: number, count: number) => {
    const read = turn.then(() => readOnce(at, count))
    turn = read.catch(() => {})
    return read
  }
  return {
    fd_write: (fd, at, count, out) =>
      counted(context, writeTo(context, n(fd), n(at), n(count), null), out),
    fd_pwrite: (fd, at, count, offset, out) =>
      counted(context, writeTo(context, n(fd), n(at), n(count), n(offset)), out),
    fd_read: (fd, at, count, out) =>
      fd === 0
        ? readInput(n(at), n(count)).then((total) => counted(context, total, out))
        : counted(context, readFrom(context, n(fd), n(at), n(count), null), out),
    fd_pread: (fd, at, count, offset, out) =>
      counted(context, readFrom(context, n(fd), n(at), n(count), n(offset)), out),
  }
}

/** The calls on a descriptor's state: its end, its kind and flags, its file's size and times. */
function stateCalls(context: Context): Record<string, Call> {
  return {
    fd_close(fd) {
      if (!held(context, fd) || fd === ROOT_FD) return ERRNO.BADF
      context.open.delete(n(fd))
      return ERRNO.SUCCESS
    },
    fd_fdstat_get(fd, at) {
      const descriptor = held(context, fd)
      if (n(fd) > 2 && !descriptor) return ERRNO.BADF
      const view = viewOf(context)
      const place = n(at)
      const type = descriptor ? typeOf(descriptor.node) : FILETYPE.CHARACTER_DEVICE
      new Uint8Array(view.buffer, place, FDSTAT.BYTES).fill(0)
      view.setUint8(place + FDSTAT.FILETYPE, type)
      view.setUint16(place + FDSTAT.FLAGS, descriptor?.append ? FDFLAGS_APPEND : 0, true)
      view.setBigUint64(place + FDSTAT.RIGHTS_BASE, ALL_RIGHTS, true)
      view.setBigUint64(place + FDSTAT.RIGHTS_INHERITING, ALL_RIGHTS, true)
      return ERRNO.SUCCESS
    },
    fd_fdstat_set_flags(fd, flags) {
      const descriptor = held(context, fd)
      if (!descriptor) return ERRNO.BADF
      descriptor.append = (n(flags) & FDFLAGS_APPEND) !== 0
      return ERRNO.SUCCESS
    },
    fd_filestat_get(fd, at) {
      const descriptor = held(context, fd)
      if (!descriptor) return ERRNO.BADF
      writeFilestat(viewOf(context), n(at), descriptor.node)
      return ERRNO.SUCCESS
    },
    fd_filestat_set_size(fd, size) {
      const descriptor = heldFile(context, fd)
      if (typeof descriptor === 'number') return descriptor
      resize(descriptor.node, n(size))
      descriptor.node.mtime = context.files.now()
      return ERRNO.SUCCESS
    },
    fd_filestat_set_times: () => ERRNO.SUCCESS,
    fd_sync: () => ERRNO.SUCCESS,
    fd_datasync: () => ERRNO.SUCCESS,
    fd_advise: () => ERRNO.SUCCESS,
  }
}

/** The calls on a descriptor's place: seeks, its folder's listing, room, a new number. */
function placeCalls(context: Context): Record<string, Call> {
  return {
    fd_seek(fd, offset, whence, out) {
      if (n(fd) <= 2) return ERRNO.SPIPE
      const descriptor = held(context, fd)
      if (!descriptor) return ERRNO.BADF
      const size = descriptor.node.kind === 'file' ? descriptor.node.size : 0
      // `whence`: from the start, from the place, from the end.
      const base = [0, descriptor.at, size][n(whence)]
      if (base === undefined) return ERRNO.INVAL
      const place = base + n(offset)
      if (place < 0) return ERRNO.INVAL
      descriptor.at = place
      viewOf(context).setBigUint64(n(out), BigInt(place), true)
      return ERRNO.SUCCESS
    },
    fd_tell(fd, out) {
      const descriptor = held(context, fd)
      if (!descriptor) return ERRNO.BADF
      viewOf(context).setBigUint64(n(out), BigInt(descriptor.at), true)
      return ERRNO.SUCCESS
    },
    fd_readdir(fd, at, length, cookie, out) {
      const descriptor = held(context, fd)
      if (!descriptor) return ERRNO.BADF
      if (descriptor.node.kind !== 'folder') return ERRNO.NOTDIR
      // A listing read from its start takes the folder as it is now; the rest of it, page after
      // page, the same entries.
      if (n(cookie) === 0 || !descriptor.listed) descriptor.listed = entriesOf(descriptor.node)
      const used = listing(viewOf(context), descriptor.listed, [n(at), n(length)], n(cookie))
      viewOf(context).setUint32(n(out), used, true)
      return ERRNO.SUCCESS
    },
    fd_allocate(fd, offset, length) {
      const descriptor = heldFile(context, fd)
      if (typeof descriptor === 'number') return descriptor
      const end = n(offset) + n(length)
      if (end > descriptor.node.size) resize(descriptor.node, end)
      return ERRNO.SUCCESS
    },
    fd_renumber(fd, to) {
      const descriptor = held(context, fd)
      if (!descriptor || !held(context, to) || to === ROOT_FD) return ERRNO.BADF
      context.open.set(n(to), descriptor)
      context.open.delete(n(fd))
      return ERRNO.SUCCESS
    },
  }
}

/** `folder`'s entries as a listing reads them: `.` and `..` first, then by name. */
const entriesOf = (folder: FolderNode): [string, FileTreeNode][] => [
  ['.', folder],
  ['..', folder.parent ?? folder],
  ...sortedEntries(folder),
]

/**
 * `entries` from the cookie `from`, written as `dirent`s into the buffer `[at, length]` until it is
 * full — the last one cut, as WASI asks, so the caller knows to read again from its cookie: the
 * bytes used.
 */
function listing(
  view: DataView,
  entries: [string, FileTreeNode][],
  [at, length]: number[],
  from: number,
) {
  const bytes = new Uint8Array(view.buffer)
  let used = 0
  for (let k = from; k < entries.length && used < length; k++) {
    const [name, node] = entries[k]
    const encoded = encoder.encode(name)
    const record = new Uint8Array(DIRENT.BYTES + encoded.length)
    const fields = new DataView(record.buffer)
    fields.setBigUint64(DIRENT.NEXT, BigInt(k + 1), true)
    fields.setBigUint64(DIRENT.INO, node.ino, true)
    fields.setUint32(DIRENT.NAMLEN, encoded.length, true)
    fields.setUint8(DIRENT.TYPE, typeOf(node))
    record.set(encoded, DIRENT.BYTES)
    const taken = Math.min(record.length, length - used)
    bytes.set(record.subarray(0, taken), at + used)
    used += taken
  }
  return used
}
