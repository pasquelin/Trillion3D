import { spawn, type ChildProcess, type ChildProcessByStdio } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Readable, Writable } from 'node:stream'
import type { CompilerEvent } from '../../../sdk-core/src/contracts/compilerJob.ts'
import {
  CANCEL_GRACE_MS,
  COMPILER_CANCEL_LINE,
  compilerOutcome,
  compilerStreams,
} from '../../../sdk-core/src/runtime/compilerRun.ts'
import { currentCompilerExecutable } from './executable.mts'
import { catalogueError, compilerError } from '../messages/catalogue.mts'

/** Reads the compiler's two streams (`compilerStreams`): stderr's lines are its events, forwarded
 *  to `onEvent`, and the last line of stdout is its answer. */
function readOutput(
  child: ChildProcessByStdio<Writable, Readable, Readable>,
  fail: (error: unknown) => void,
  onEvent?: (event: CompilerEvent) => void,
) {
  const streams = compilerStreams(catalogueError, fail, onEvent)
  child.stdout.setEncoding('utf8')
  child.stderr.setEncoding('utf8')
  child.stdout.on('data', streams.output)
  child.stdout.on('end', streams.output.end)
  child.stderr.on('data', streams.events)
  child.stderr.on('end', streams.events.end)
  return streams
}

/** Kills the child, which may already have exited. */
function killQuietly(child: ChildProcess) {
  try {
    child.kill()
  } catch {
    /* Already gone. */
  }
}

/** The error a failed launch is reported as: a missing or non-executable compiler is named. */
function spawnFailure(error: NodeJS.ErrnoException, executable: string) {
  if (error.code === 'ENOENT')
    return compilerError('COMPILER_EXECUTABLE_MISSING', executable, { cause: error })
  if (error.code === 'EACCES')
    return compilerError('COMPILER_EXECUTABLE_NOT_EXECUTABLE', executable, { cause: error })
  return error
}

/**
 * Runs the native compiler once. Node only launches it, forwards events and cancellation, and reads
 * the pointer it prints; the compiled manifest is read back from disk, never streamed through here.
 */
function runCompiler<T>(
  args: string[],
  options: { executable?: string; signal?: AbortSignal },
  onEvent?: (event: CompilerEvent) => void,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const executable = currentCompilerExecutable(options.executable)
    const child = spawn(executable, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let settled = false
    let killTimer: ReturnType<typeof setTimeout> | null = null
    const finish = <V,>(fn: (value: V) => void, value: V) => {
      if (settled) return
      settled = true
      if (killTimer) clearTimeout(killTimer)
      options.signal?.removeEventListener('abort', onAbort)
      fn(value)
    }
    const fail = (error: unknown) => {
      killQuietly(child)
      finish(reject, error)
    }
    const onAbort = () => {
      try {
        child.stdin.write(COMPILER_CANCEL_LINE)
      } catch {
        /* stdin may be closed; the kill below still applies. */
      }
      killTimer = setTimeout(() => killQuietly(child), CANCEL_GRACE_MS)
    }
    options.signal?.addEventListener('abort', onAbort, { once: true })
    if (options.signal?.aborted) onAbort()
    child.stdin.on('error', () => {
      /* The compiler closed stdin; cancellation falls back to kill. */
    })
    const output = readOutput(child, fail, onEvent)
    child.on('error', (error: NodeJS.ErrnoException) => fail(spawnFailure(error, executable)))
    child.on('close', (code) => {
      if (options.signal?.aborted) {
        finish(reject, compilerError('CANCELLED'))
        return
      }
      const outcome = compilerOutcome<T>(output.answer(), code, output.lastError(), catalogueError)
      if ('error' in outcome) finish(reject, outcome.error)
      else finish(resolve, outcome.value)
    })
  })
}

/**
 * Runs the native compiler on the JSON `document` handed over in a file the flag `flag` names —
 * one job's command line (`ARGUMENTS_FILE_OPTION`), a batch (`--jobs`) —, never on its command
 * line: a job's options grow with what they name — a material graph's translation carries its
 * WGSL — past what a system lets a command line hold (32,767 characters on Windows, 128 KiB an
 * argument on Linux). The file is removed once the compiler answers.
 */
export async function runCompilerWithFile<T>(
  [flag, document]: [string, unknown],
  options: { executable?: string; signal?: AbortSignal },
  onEvent?: (event: CompilerEvent) => void,
): Promise<T> {
  const directory = await mkdtemp(join(tmpdir(), 'trillion3d-job-'))
  try {
    const file = join(directory, 'job.json')
    await writeFile(file, JSON.stringify(document))
    return await runCompiler<T>([flag, file], options, onEvent)
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}
