// One holder at a time per machine for a lock file: the GPU bench lock (`bench/dawn/runs/lock.ts`) and
// the heavy-step lock (`scripts/native/heavy-lock.ts`) are two policies over this one mechanism. The holder
// is a JSON record naming its process; a holder whose process is dead is taken over.
import { linkSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { readJson } from '../git/repository-files.ts'

/** What a lock's holder writes in it: its process, and what its policy adds. */
type Holder = { pid: number }

/** The lock at `path` in one read: its holder, `null` for an unreadable one, `undefined` for none. */
function readLock<T extends Holder>(path: string): T | null | undefined {
  try {
    const holder = readJson(path) as T
    return Number.isInteger(holder.pid) ? holder : null
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'ENOENT' ? undefined : null
  }
}

/** The holder written in the lock at `path`, or `null` for none or an unreadable one. */
export const lockHolder = <T extends Holder>(path: string): T | null => readLock<T>(path) ?? null

/** Whether process `pid` runs: one another user owns still does (`EPERM`). */
export function processAlive(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Puts `holder` at `path` whole, or reports the place taken: the holder is written to this
 * process's own file first, then linked in. A lock therefore never shows half written, and a link,
 * unlike a rename, never replaces a lock another process holds.
 */
function linkHolder(path: string, holder: string): boolean {
  const own = `${path}.${process.pid}.new`
  writeFileSync(own, holder)
  try {
    linkSync(own, path)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') return false
    throw error
  } finally {
    rmSync(own, { force: true })
  }
}

/** What a process waits for a takeover under way before it tries again, and the tries it has: a takeover may read the holder's process, and one a crash left takes three tries to get past. */
const TAKEOVER_PAUSE_MS = 25
const ATTEMPTS = 8

const pause = new Int32Array(new SharedArrayBuffer(4))

/** Takes a dead holder's lock away. Only the process that holds the takeover's own file removes a
 *  lock, and it reads the holder again under it: nobody else removes a dead holder's lock meanwhile,
 *  and a process that read that holder long ago finds the new one instead of removing its lock. The
 *  live holder it finds is returned. Whoever finds a takeover under way tries again, one whose
 *  process died being forgotten. */
function clearDead<T extends Holder>(path: string, alive: (pid: number) => boolean): T | null {
  const takeover = `${path}.takeover`
  if (!linkHolder(takeover, JSON.stringify({ pid: process.pid }))) {
    const holder = lockHolder(takeover)
    if (holder && !alive(holder.pid)) rmSync(takeover, { force: true })
    Atomics.wait(pause, 0, 0, TAKEOVER_PAUSE_MS)
    return null
  }
  try {
    const current = readLock<T>(path)
    // Released meanwhile: a removal could only take the lock another process has linked since.
    if (current === undefined) return null
    if (current && current.pid !== process.pid && alive(current.pid)) return current
    rmSync(path, { force: true })
    return null
  } finally {
    rmSync(takeover, { force: true })
  }
}

/** A lock taken: `release` frees it, once, and says whether it was still this process's; a lock
 *  another process holds by then is left in place. */
type Taken = { release: () => boolean }

/**
 * Takes the lock at `path` for `holder` (this process's record) at once, or returns the live
 * holder that has it — live by `alive`, which a policy may make stricter than a running process.
 * A dead holder's lock is taken over. `null` when every attempt lost a race.
 */
export function tryLock<T extends Holder>(
  path: string,
  holder: T,
  alive: (pid: number) => boolean,
): Taken | { holder: T } | null {
  mkdirSync(dirname(path), { recursive: true })
  const record = JSON.stringify(holder)
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    if (!linkHolder(path, record)) {
      const current = lockHolder<T>(path)
      if (current && current.pid !== process.pid && alive(current.pid)) return { holder: current }
      const taken = clearDead<T>(path, alive)
      if (taken) return { holder: taken }
      continue
    }
    let held = true
    const release = () => {
      if (!held) return true
      held = false
      if (lockHolder(path)?.pid !== process.pid) return false
      rmSync(path, { force: true })
      return true
    }
    return { release }
  }
  return null
}
