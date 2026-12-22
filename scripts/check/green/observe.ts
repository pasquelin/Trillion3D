// Loaded before a test file (`node --import`), in its process and in each of its worker threads:
// writes down everything the test reads from outside itself, as it reads it. Every module loaded,
// every file looked at through `node:fs`, every environment variable read. What it cannot follow —
// another process, a network connection, a system interface that opens files itself — it writes down
// as unknown, and the test is not recorded green (`inputs.ts` reads these lines, `reporter.ts`
// judges them). It changes nothing a test sees but the identity of the functions it wraps.
import childProcess from 'node:child_process'
import { subscribe } from 'node:diagnostics_channel'
import fs from 'node:fs'
import { registerHooks, syncBuiltinESMExports } from 'node:module'
import os from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import workers from 'node:worker_threads'
import { callName, effectsOf, FRESH_FOLDER, type Look } from './fs-calls.ts'
import { LOG_FOLDER, logName, type Line } from './log-lines.ts'

type Anything = (...args: unknown[]) => unknown

/** Built-in modules that open files or processes without `node:fs` or `node:child_process`. */
const UNFOLLOWED = new Set(
  ['wasi', 'sqlite', 'cluster', 'dgram', 'dns', 'dns/promises'].map((name) => `node:${name}`),
)

/** What `node:os` reads of the environment by itself, by the function that does. */
const OS_VARIABLES: Readonly<Record<string, readonly string[]>> = {
  homedir: ['HOME', 'USERPROFILE'],
  tmpdir: ['TMPDIR', 'TMP', 'TEMP'],
}
/** What `node:os` tells of the machine that differs from one moment to the next. */
const OS_MOMENTS = ['freemem', 'loadavg', 'uptime', 'networkInterfaces', 'userInfo']

function observe(folder: string): void {
  const { isMainThread, getEnvironmentData, setEnvironmentData } = workers
  const { existsSync, openSync, realpathSync, statSync, writeSync } = fs
  if (isMainThread) setEnvironmentData(LOG_FOLDER, join(folder, logName(process.argv[1] ?? '')))
  const log = openSync(String(getEnvironmentData(LOG_FOLDER)), 'a')
  const written = new Set<string>()
  // The main thread holds its lines until it ends: a process that does not end by itself is never
  // recorded green. A worker thread may be ended at any time, so its lines are never held back.
  let held: string[] | null = isMainThread ? [] : null
  const write = (...line: Line): void => {
    const text = JSON.stringify(line)
    if (written.has(text)) return
    written.add(text)
    if (held) held.push(text)
    else writeSync(log, `${text}\n`)
  }
  /** The path a call names, absolute; null for a number or a handle, opened by a call already
   *  written down. */
  const pathOf = (path: unknown): string | null => {
    if (typeof path === 'string') return resolve(path)
    if (path instanceof URL) return fileURLToPath(path)
    if (path instanceof Uint8Array) return resolve(Buffer.from(path).toString())
    if (typeof path !== 'number' && !(path as { fd?: unknown } | undefined)?.fd)
      write('unknown', 'a path of an unknown kind')
    return null
  }
  // What this thread made: a path; a folder of a fresh name, where nothing was before it. Each
  // thread knows its own alone: between two, nobody can tell which came first.
  const made = new Set<string>()
  const folders: string[] = []
  const inFresh = (path: string) =>
    folders.some((folder) => path === folder || path.startsWith(folder + sep))
  /** `path` with its links followed, as far as it exists. */
  const followed = (path: string): string => {
    if (existsSync(path)) return realpathSync(path)
    return dirname(path) === path ? path : join(followed(dirname(path)), basename(path))
  }
  let looking = true
  /** Runs `read`, which Node.js does by other calls of `fs`: what it reads is written down already,
   *  and an open it makes on the way tells the test no times. */
  const withoutLooks = <T>(read: () => T): T => {
    const before = looking
    looking = false
    try {
      return read()
    } finally {
      looking = before
    }
  }
  const look = (kind: Look, path: unknown): void => {
    if (!looking) return
    let file = pathOf(path)
    if (file === null) return
    if (inFresh(file)) {
      // A link in a fresh folder leads out of it: what is there is no work of the test.
      file = kind === 'lstat' ? join(followed(dirname(file)), basename(file)) : followed(file)
      if (inFresh(file)) return
    }
    const seen = kind === 'exists' && !existsSync(file) ? 'absent' : kind
    write(made.has(file) ? 'own' : 'look', seen, file)
  }
  const make = (path: unknown): void => {
    const file = pathOf(path)
    if (file === null) return
    // A folder already there keeps what it held, whatever is done to it.
    if (statSync(file, { throwIfNoEntry: false })?.isDirectory()) look('exists', file)
    else made.add(inFresh(file) ? followed(file) : file)
  }
  const watch = (name: string, args: readonly unknown[]): void => {
    const effects = effectsOf(name, args)
    if (!effects) write('unknown', `fs.${name}`)
    else
      for (const effect of effects)
        if (effect[0] === 'look') look(effect[1], effect[2])
        else make(effect[1])
  }
  const fresh = (folder: unknown): void => {
    const path = typeof folder === 'object' && folder ? (folder as { path?: unknown }).path : folder
    if (typeof path === 'string') folders.push(resolve(path), realpathSync(path))
  }
  /** `original`, telling `before` its arguments and `after` what it made, its properties kept. */
  const wrapped = (original: Anything, before: Anything, after?: Anything): Anything => {
    const wrapper = function (this: unknown, ...args: unknown[]): unknown {
      before(...args)
      const result = original.apply(this, args)
      if (result instanceof Promise && after) return result.then((made) => (after(made), made))
      after?.(result)
      return result
    }
    const own = Object.getOwnPropertyDescriptors(original) as PropertyDescriptorMap
    // The other faces of the same call: `realpath.native`, what `promisify` gives in its place.
    for (const face of ['native', promisify.custom]) {
      const other = own[face]?.value as Anything | undefined
      if (other) own[face]!.value = other === original ? wrapper : wrapped(other, before)
    }
    Object.defineProperties(wrapper, own)
    return wrapper
  }

  // Node.js reads the `package.json` above a module to know its format, in no call of `fs`.
  const root = process.cwd()
  const above = new Set<string>()
  const lookAbove = (folder: string): void => {
    if (above.has(folder) || !folder.startsWith(root) || folder.includes('node_modules')) return
    above.add(folder)
    const file = join(folder, 'package.json')
    look(existsSync(file) ? 'content' : 'absent', file)
    lookAbove(dirname(folder))
  }

  if (isMainThread) {
    write('start', performance.timeOrigin)
    process.on('exit', (code) => {
      const { user, system } = process.cpuUsage()
      write('exit', code, Math.round((user + system) / 1000), Math.round(performance.now()))
      writeSync(log, `${held!.join('\n')}\n`)
      held = null
    })
  } else write('thread', workers.threadId)

  for (const api of [fs, fs.promises] as unknown as Record<string, Anything>[])
    for (const [name, original] of Object.entries(api)) {
      // A class (`Stats`, `ReadStream`) is no call; what makes one is watched.
      if (typeof original !== 'function' || /^[A-Z]/.test(name)) continue
      const tell = (...args: unknown[]) => watch(name, args)
      const read = callName(name) === 'readFile'
      const call: Anything = read
        ? function (this: unknown, ...args) {
            return withoutLooks(() => original.apply(this, args))
          }
        : original
      if (read) Object.defineProperties(call, Object.getOwnPropertyDescriptors(original))
      api[name] = wrapped(call, tell, FRESH_FOLDER.has(callName(name)) ? fresh : undefined)
    }
  const processes = childProcess as unknown as Record<string, Anything>
  for (const name of Object.keys(processes))
    if (/^(?:spawn|exec|fork)/.test(name))
      processes[name] = wrapped(processes[name]!, (command) =>
        write('unknown', `the process ${String(command)}`),
      )
  const system = os as unknown as Record<string, Anything>
  for (const [name, variables] of Object.entries(OS_VARIABLES))
    system[name] = wrapped(system[name]!, () => {
      for (const variable of variables) write('env', variable)
    })
  for (const name of OS_MOMENTS)
    system[name] = wrapped(system[name]!, () => write('unknown', `os.${name}`))
  // The doors of `process` to a file, a built-in module or a native one.
  const doors: Record<string, Anything> = {
    loadEnvFile: (path) => look('content', path ?? '.env'),
    getBuiltinModule: (name) => {
      const url = `node:${String(name).replace(/^node:/, '')}`
      if (UNFOLLOWED.has(url)) write('unknown', url)
    },
    binding: (name) => write('unknown', `process.binding ${String(name)}`),
    dlopen: (_, path) => write('unknown', `the native module ${String(path)}`),
  }
  for (const [name, tell] of Object.entries(doors)) {
    const original = Reflect.get(process, name) as Anything | undefined
    if (original)
      Object.defineProperty(process, name, {
        ...{ configurable: true, writable: true, value: wrapped(original, tell) },
      })
  }
  let started = 0
  class Worker extends workers.Worker {
    constructor(...args: ConstructorParameters<typeof workers.Worker>) {
      write('worker', workers.threadId, ++started)
      super(...args)
    }
  }
  Object.assign(workers, { Worker })
  syncBuiltinESMExports()
  subscribe('net.client.socket', () => write('unknown', 'a network connection'))

  registerHooks({
    resolve(specifier, context, next) {
      try {
        return next(specifier, context)
      } catch (error) {
        // The absence of a module is an input too; a package's own are the installation's.
        const parent = context.parentURL
        if (/^(?:\.|\/|file:)/.test(specifier)) look('exists', new URL(specifier, parent))
        else if (!parent?.includes('/node_modules/')) write('unknown', `no module ${specifier}`)
        throw error
      }
    },
    load(url, context, next) {
      if (url.startsWith('file:')) {
        const file = fileURLToPath(url)
        look('content', file)
        lookAbove(dirname(file))
      }
      if (UNFOLLOWED.has(url)) write('unknown', url)
      return withoutLooks(() => next(url, context))
    },
  })

  const readVariable = (name: string | symbol): void => {
    if (typeof name === 'string') write('env', name)
  }
  process.env = new Proxy(process.env, {
    get(env, name) {
      readVariable(name)
      return Reflect.get(env, name)
    },
    has(env, name) {
      readVariable(name)
      return Reflect.has(env, name)
    },
    getOwnPropertyDescriptor(env, name) {
      readVariable(name)
      return Reflect.getOwnPropertyDescriptor(env, name)
    },
    // Straight to the environment: it takes a value, never a descriptor without its attributes.
    set: (env, name, value) => Reflect.set(env, name, value),
    ownKeys(env) {
      write('unknown', 'the whole environment')
      return Reflect.ownKeys(env)
    },
  })
}

const folder = process.env[LOG_FOLDER]
if (folder) observe(folder)
