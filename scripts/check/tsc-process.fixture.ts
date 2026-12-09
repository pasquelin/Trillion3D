// A process of its own for the type checks' tests (`ts-projects.test.ts`, `check-types.test.ts`):
// TypeScript there counts the programs it builds, and every `tsc` the gates start is recorded and,
// when the test says so, answered without running — a crash, a `tsc` not found, one killed.
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'

/** What a `tsc` answers instead of running: its status or the signal that ended it, and what it
 *  printed. */
export type Answer = {
  status: number | null
  signal?: NodeJS.Signals
  stdout: string
  stderr: string
}

/** What `body` — the body of an ES module that may import the gates by absolute URL — sets as
 *  `globalThis.result`, run in a process of its own: with the programs TypeScript built there
 *  (`programs`) and each `tsc` started, its project's file name and its arguments after
 *  `--pretty false` (`tsc`). Given `answer`, every `tsc` answers it instead of running. */
export function inTscProcess(body: string, answer?: Answer) {
  const typescript = `import ts from '${import.meta.resolve('typescript')}'
export default { ...ts, createProgram: (...options) => {
  globalThis.programs++
  return ts.createProgram(...options) } }`
  const childProcess = `import * as child from 'child_process'
export * from 'child_process'
export const spawnSync = (command, args, options) => {
  if (!args?.[0]?.endsWith('tsc.js')) return child.spawnSync(command, args, options)
  globalThis.tsc.push([args[2].split('/').pop(), ...args.slice(5)])
  return ${JSON.stringify(answer ?? null)} ?? child.spawnSync(command, args, options) }`
  const url = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
  const hooks = `import { registerHooks } from 'node:module'
globalThis.programs = 0
globalThis.tsc = []
const replaced = { typescript: ${JSON.stringify(url(typescript))}, 'node:child_process': ${JSON.stringify(url(childProcess))} }
registerHooks({ resolve: (specifier, context, next) => replaced[specifier]
  ? { url: replaced[specifier], shortCircuit: true }
  : next(specifier, context) })`
  const run = `${body}
console.log(JSON.stringify({ result: globalThis.result, programs: globalThis.programs, tsc: globalThis.tsc }))`
  const child = spawnSync(
    process.execPath,
    ['--import', url(hooks), '--input-type=module', '-e', run],
    { encoding: 'utf8' },
  )
  assert.equal(child.status, 0, child.stderr)
  return JSON.parse(child.stdout.trim().split('\n').at(-1)!) as {
    result: unknown
    programs: number
    tsc: string[][]
  }
}
