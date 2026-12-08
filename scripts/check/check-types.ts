// `pnpm run check:structure`, `check:types:browser` and `check:tools-types`: `tsc --noEmit` on each
// project named, and the memory its program takes (`--extendedDiagnostics`, `Memory used`) held
// under a ceiling. One program of every script, test and bench reached 3.56 GiB of the 4.09 GiB
// heap a `tsc` process gets, and the type checks were about to die out of memory; a project
// that grows past the ceiling is split before it gets there (`tsconfig.tools.json` and the browser
// SDK's tests, `tsconfig.tests.browser*.json`).
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

/** The most a project's program may take, in bytes: three gibibytes, under the four a `tsc` process
 *  gets by default, with room for the project to grow before it is split. */
export const PROJECT_MEMORY_CEILING = 3 * 2 ** 30

/** The `tsc` of the repository's TypeScript. */
const TSC = createRequire(import.meta.url).resolve('typescript/lib/tsc.js')

/** What `tsc --noEmit --extendedDiagnostics` printed of `project`, read: its errors, and the
 *  memory its program took, in bytes — `tsc` says it in thousands (`Memory used: …K`) —, `null`
 *  when it said none, a `tsc` that stopped before its program. */
export function readCheck(output: string): { errors: string; memory: number | null } {
  const at = output.search(/^Files:\s/m)
  const statistics = at < 0 ? '' : output.slice(at)
  const memory = /^Memory used:\s+(\d+)K$/m.exec(statistics)
  return {
    errors: (at < 0 ? output : output.slice(0, at)).trim(),
    memory: memory ? Number(memory[1]) * 1000 : null,
  }
}

/** What is wrong with `project`, given what its check printed and whether `tsc` passed: its errors,
 *  and a program over `ceiling` bytes or one whose memory it did not say. */
export function projectFaults(
  project: string,
  output: string,
  passed: boolean,
  ceiling = PROJECT_MEMORY_CEILING,
): string[] {
  const { errors, memory } = readCheck(output)
  const faults = passed ? [] : [errors || `${project}: tsc failed and said nothing`]
  const gib = (bytes: number) => (bytes / 2 ** 30).toFixed(2)
  if (memory === null) faults.push(`${project}: tsc said no memory used; its check did not finish.`)
  else if (memory > ceiling)
    faults.push(
      `${project}: its program takes ${gib(memory)} GiB, over the ${gib(ceiling)} GiB ceiling ` +
        '(`scripts/check/check-types.ts`): split the project before tsc runs out of heap.',
    )
  return faults
}

/** `tsc --noEmit` on `project`, from the repository root, read (`projectFaults`). */
export function checkTypes(project: string): string[] {
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    [TSC, '-p', project, '--noEmit', '--pretty', 'false', '--extendedDiagnostics'],
    { cwd: REPOSITORY_ROOT, encoding: 'utf8', maxBuffer: 1 << 30 },
  )
  return projectFaults(project, `${stdout}${stderr}`, status === 0)
}

if (import.meta.main) {
  const projects = process.argv.slice(2)
  if (!projects.length) throw new Error('usage: node scripts/check/check-types.ts <tsconfig>…')
  const faults = projects.flatMap((project) => {
    const found = checkTypes(project)
    console.log(`${project}: ${found.length ? 'refused' : 'ok'}`)
    return found
  })
  for (const fault of faults) console.error(fault)
  process.exit(faults.length ? 1 : 0)
}
