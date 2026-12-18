import { execFileSync, spawn } from 'node:child_process'
import { closeSync, mkdtempSync, openSync, readFileSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

/** Git's output for `args` run in the checkout at `root`, trimmed. Git's own messages are kept
 *  out of the terminal: when git fails, they are in the error thrown. */
export function git(root: string, ...args: string[]): string {
  return execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    // A branch's whole diff passes the default megabyte.
    maxBuffer: 1 << 28,
  }).trim()
}

/** The main checkout of the repository `cwd` is in, a worktree's included: the folder its shared
 *  Git directory lies in. */
export function mainCheckout(cwd = process.cwd()): string {
  return dirname(realpathSync(resolve(cwd, git(cwd, 'rev-parse', '--git-common-dir'))))
}

/** Synchronous configuration readers keep their contract without buffering child stdout. */
export function gitPathsSync(args: string[], cwd = process.cwd()): string[] {
  const directory = mkdtempSync(join(tmpdir(), 'geometry-git-output-'))
  let descriptor: number | undefined
  try {
    const output = join(directory, 'paths')
    descriptor = openSync(output, 'w')
    execFileSync('git', args, { cwd, stdio: ['ignore', descriptor, 'inherit'] })
    return readFileSync(output, 'utf8').split('\0').filter(Boolean)
  } finally {
    if (descriptor !== undefined) closeSync(descriptor)
    rmSync(directory, { recursive: true, force: true })
  }
}

/** Read NUL-separated paths without the synchronous child's output-buffer limit. */
export async function gitPaths(args: string[], cwd = process.cwd()): Promise<string[]> {
  const child = spawn('git', args, { cwd, stdio: ['ignore', 'pipe', 'inherit'] })
  const completion = new Promise<void>((resolve, reject) => {
    child.once('error', reject)
    child.once('close', (code, signal) => {
      if (code === 0) resolve()
      else reject(new Error(`git exited with ${code ?? signal}`))
    })
  })
  const paths: string[] = []
  const output = (async () => {
    if (!child.stdout) return
    child.stdout.setEncoding('utf8')
    let pending = ''
    for await (const chunk of child.stdout) {
      const entries = (pending + String(chunk)).split('\0')
      pending = entries.pop() ?? ''
      // One push a path, no spread and no import: the hooks copy this helper alone.
      for (const entry of entries) if (entry) paths.push(entry)
    }
    if (pending) paths.push(pending)
  })()
  await Promise.all([completion, output])
  return paths
}
