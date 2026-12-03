import test from 'node:test'
import assert from 'node:assert/strict'
import { createMemoryFiles, listFiles, putFile } from './memoryFiles.ts'
import type { Call } from './mailbox.ts'
import { hostStreams } from './hostStreams.ts'
import { wasiFiles, type Streams } from './wasiFiles.ts'
import { ERRNO, OFLAGS, ROOT_FD } from './wasiLayout.ts'

/** A module's memory as the calls read it, a tree, and helpers that lay strings and iovecs; the
 *  streams `served`, else the harness's own. */
function harness(served?: Streams) {
  const memory = new SharedArrayBuffer(1 << 16)
  const files = createMemoryFiles(() => 7n)
  const written: string[] = []
  const inputs: (Uint8Array | null)[] = []
  const calls = wasiFiles(
    files,
    () => memory,
    served ?? {
      write: (fd, bytes) => written.push(`${fd}:${new TextDecoder().decode(bytes)}`),
      read: async () => inputs.shift() ?? null,
    },
  )
  const view = new DataView(memory)
  const bytes = new Uint8Array(memory)
  let free = 1024
  /** `text` laid at a fresh place: its place and length. */
  const lay = (text: string | Uint8Array): [number, number] => {
    const encoded = typeof text === 'string' ? new TextEncoder().encode(text) : text
    const at = free
    bytes.set(encoded, at)
    free += encoded.length + 8
    return [at, encoded.length]
  }
  /** One iovec over `length` bytes at `at`, laid at a fresh place: its place. */
  const iovec = (at: number, length: number) => {
    const place = free
    view.setUint32(place, at, true)
    view.setUint32(place + 4, length, true)
    free += 8
    return place
  }
  const call = (name: string, ...args: (number | bigint)[]) => (calls[name] as Call)(...args)
  /** Opens `path` from the root with `oflags`: the descriptor. */
  const open = (path: string, oflags = 0, fdflags = 0) => {
    const [at, length] = lay(path)
    const out = free
    free += 8
    assert.equal(call('path_open', ROOT_FD, 0, at, length, oflags, -1n, -1n, fdflags, out), 0)
    return view.getUint32(out, true)
  }
  /** `text` written to `fd`: the count the call answered. */
  const write = (fd: number, text: string) => {
    const [at, length] = lay(text)
    const out = free
    free += 8
    assert.equal(call('fd_write', fd, iovec(at, length), 1, out), 0)
    return view.getUint32(out, true)
  }
  /** Up to `length` bytes read from `fd`, as text. */
  const read = async (fd: number, length: number) => {
    const at = free
    free += length + 8
    const out = free
    free += 8
    assert.equal(await call('fd_read', fd, iovec(at, length), 1, out), 0)
    return new TextDecoder().decode(bytes.slice(at, at + view.getUint32(out, true)))
  }
  return { files, call, lay, open, write, read, view, written, inputs, at: () => free }
}

test('a file written then read again holds what was written, its folders made by the host', async () => {
  const h = harness()
  putFile(h.files, '/input', 'model.gltf', new TextEncoder().encode('{"asset":{}}'))
  const fd = h.open('input/model.gltf')
  assert.equal(await h.read(fd, 100), '{"asset":{}}')
  const out = h.open('input/copy.bin', OFLAGS.CREAT | OFLAGS.TRUNC)
  assert.equal(h.write(out, 'abc'), 3)
  assert.equal(h.write(out, 'de'), 2)
  assert.equal(new TextDecoder().decode(listFiles(h.files, '/input').get('copy.bin')), 'abcde')
})

test('a missing file opens only when created, and an exclusive creation refuses one already there', () => {
  const h = harness()
  const [at, length] = h.lay('cache/a.bin')
  const out = h.at()
  assert.equal(h.call('path_open', ROOT_FD, 0, at, length, 0, 0n, 0n, 0, out), ERRNO.NOENT)
  const [dir, dirLength] = h.lay('cache')
  assert.equal(h.call('path_create_directory', ROOT_FD, dir, dirLength), ERRNO.SUCCESS)
  assert.equal(h.call('path_create_directory', ROOT_FD, dir, dirLength), ERRNO.EXIST)
  h.open('cache/a.bin', OFLAGS.CREAT | OFLAGS.EXCL)
  const flags = OFLAGS.CREAT | OFLAGS.EXCL
  assert.equal(h.call('path_open', ROOT_FD, 0, at, length, flags, 0n, 0n, 0, out), ERRNO.EXIST)
})

test('a rename replaces the file it lands on, and a folder is never moved into itself', () => {
  const h = harness()
  putFile(h.files, '/c', 'a.tmp', new Uint8Array([1]))
  putFile(h.files, '/c', 'a', new Uint8Array([2, 2]))
  const [from, fromLength] = h.lay('c/a.tmp')
  const [to, toLength] = h.lay('c/a')
  assert.equal(h.call('path_rename', ROOT_FD, from, fromLength, ROOT_FD, to, toLength), 0)
  assert.deepEqual([...listFiles(h.files, '/c')], [['a', new Uint8Array([1])]])
  const [folder, folderLength] = h.lay('c')
  const [inner, innerLength] = h.lay('c/d')
  assert.equal(
    h.call('path_rename', ROOT_FD, folder, folderLength, ROOT_FD, inner, innerLength),
    ERRNO.INVAL,
  )
})

test('a folder is removed only empty, and a file is never removed as a folder', () => {
  const h = harness()
  putFile(h.files, '/d', 'f', new Uint8Array(3))
  const [dir, dirLength] = h.lay('d')
  const [file, fileLength] = h.lay('d/f')
  assert.equal(h.call('path_remove_directory', ROOT_FD, dir, dirLength), ERRNO.NOTEMPTY)
  assert.equal(h.call('path_remove_directory', ROOT_FD, file, fileLength), ERRNO.NOTDIR)
  assert.equal(h.call('path_unlink_file', ROOT_FD, dir, dirLength), ERRNO.ISDIR)
  assert.equal(h.call('path_unlink_file', ROOT_FD, file, fileLength), ERRNO.SUCCESS)
  assert.equal(h.call('path_remove_directory', ROOT_FD, dir, dirLength), ERRNO.SUCCESS)
  assert.equal(listFiles(h.files, '/').size, 0)
})

test("a seek past a file's end and a write there leave zeros in between, and the size follows", () => {
  const h = harness()
  const fd = h.open('z.bin', OFLAGS.CREAT)
  const out = h.at() + 64
  assert.equal(h.call('fd_seek', fd, 4n, 0, out), ERRNO.SUCCESS)
  h.write(fd, 'x')
  assert.deepEqual([...(listFiles(h.files, '/').get('z.bin') ?? [])], [0, 0, 0, 0, 120])
  assert.equal(h.call('fd_seek', fd, -1n, 2, out), ERRNO.SUCCESS)
  assert.equal(h.view.getBigUint64(out, true), 4n)
  assert.equal(h.call('fd_seek', fd, -9n, 1, out), ERRNO.INVAL)
})

test('an appending descriptor writes at the end whatever its place', () => {
  const h = harness()
  putFile(h.files, '/', 'log', new TextEncoder().encode('ab'))
  const fd = h.open('log', 0, 1)
  h.write(fd, 'c')
  assert.equal(new TextDecoder().decode(listFiles(h.files, '/').get('log')), 'abc')
})

test("a folder's listing names its entries in order, `.` and `..` first, and resumes at a cookie", () => {
  const h = harness()
  putFile(h.files, '/l', 'b', new Uint8Array(1))
  putFile(h.files, '/l', 'a', new Uint8Array(1))
  const fd = h.open('l', OFLAGS.DIRECTORY)
  const names = (cookie: bigint) => {
    const at = h.at() + 128
    const out = at + 512
    assert.equal(h.call('fd_readdir', fd, at, 512, cookie, out), ERRNO.SUCCESS)
    const used = h.view.getUint32(out, true)
    const found: string[] = []
    for (let place = at; place < at + used;) {
      const length = h.view.getUint32(place + 16, true)
      const name = new Uint8Array(h.view.buffer, place + 24, length).slice()
      found.push(new TextDecoder().decode(name))
      place += 24 + length
    }
    return found
  }
  assert.deepEqual(names(0n), ['.', '..', 'a', 'b'])
  assert.deepEqual(names(3n), ['b'])
})

test('the output and the error go to the host as written, and the input waits for its bytes', async () => {
  const h = harness()
  h.write(1, '{"status":"ready"}\n')
  h.write(2, '{"event":"progress"}\n')
  assert.deepEqual(h.written, ['1:{"status":"ready"}\n', '2:{"event":"progress"}\n'])
  h.inputs.push(new TextEncoder().encode('{"cancel":"*"}\n'))
  assert.equal(await h.read(0, 6), '{"canc')
  assert.equal(await h.read(0, 100), 'el":"*"}\n')
  assert.equal(await h.read(0, 100), '')
})

// A read that never ends fails the test rather than holding it.
const BOUNDED = { timeout: 5000 }

test(
  "two reads of the host's input at once take it in turn, and every read after its end sees it",
  BOUNDED,
  async () => {
    const io = hostStreams(() => {})
    const h = harness(io.streams)
    const [first, second] = [h.read(0, 6), h.read(0, 100)]
    io.input('{"cancel":"*"}\n')
    io.input('{"cancel":"b"}\n')
    assert.equal(await first, '{"canc')
    assert.equal(await second, 'el":"*"}\n', 'the second read takes the rest of the first line')
    const [third, fourth] = [h.read(0, 100), h.read(0, 100)]
    assert.equal(await third, '{"cancel":"b"}\n')
    io.input(null)
    assert.equal(await fourth, '')
    assert.equal(await h.read(0, 100), '')
  },
)

test("the host's input, once ended, is ended for every reader waiting on it", BOUNDED, async () => {
  const io = hostStreams(() => {})
  const reads = [io.streams.read(), io.streams.read()]
  io.input(null)
  io.input('late\n')
  assert.deepEqual(await Promise.all(reads), [null, null])
  assert.equal(await io.streams.read(), null)
})
