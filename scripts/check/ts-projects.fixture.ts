// A program a check's test reads: one source planted among a project's own, as a contributor's
// file would stand there.
import { resolve } from 'node:path'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import { parseProject, projectProgram } from './ts-projects.ts'

/** The program of the project `tsconfig` (from the repository's root) with `source` planted as the
 *  file `file` (from the root too): the one root it is built from. */
export function plantedProgram(tsconfig: string, file: string, source: string) {
  const path = resolve(REPOSITORY_ROOT, file)
  const project = parseProject(resolve(REPOSITORY_ROOT, tsconfig))
  return projectProgram(project, [path], new Map([[path, source]]))
}
