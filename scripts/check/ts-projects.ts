/** The TypeScript projects of the repository, and the type check `check:changed` runs on those that
 *  own a changed file: `tsc -p <project> --noEmit`, in a process of its own; and a project's program
 *  through the compiler API, so a test can check a file that is not on disk. */
import { spawnSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, relative, resolve } from 'node:path'
import ts from 'typescript'
import { outDir } from '../build/engine-dist.ts'
import { appendAll } from '../../packages/math/src/sequence/lists.ts'

/** The `tsc` of the repository's TypeScript. */
const TSC = createRequire(import.meta.url).resolve('typescript/lib/tsc.js')

/** Every tracked `tsconfig*.json` of `files`, of any number of dotted parts
 *  (`tsconfig.tests.browser.json`): the projects the gates type-check. */
export function tsProjects(files: readonly string[]): string[] {
  return files.filter((file) => /(?:^|\/)tsconfig(?:\.[\w-]+)*\.json$/.test(file))
}

/** `config` read as `tsc -p` reads it; an unreadable one stops the run. */
export function parseProject(config: string): ts.ParsedCommandLine {
  const fail = (diagnostic: ts.Diagnostic) => {
    throw new Error(ts.flattenDiagnosticMessageText(diagnostic.messageText, '\n'))
  }
  const parsed = ts.getParsedCommandLineOfConfigFile(
    config,
    {},
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: fail,
    },
  )
  // Undefined only after `fail` has thrown.
  if (parsed!.errors.length) fail(parsed!.errors[0]!)
  return parsed!
}

/** The program of `project`, rooted at `rootNames`; `sources` stands in for files by absolute path.
 *  `parses` shares one parse per file and language across the programs of a run (the projects
 *  overlap and all read the same `lib` and `@types` declarations); a parse is reused only while its
 *  file still reads the same, so a rebuilt `dist/` is parsed again. */
export function projectProgram(
  project: ts.ParsedCommandLine,
  rootNames: readonly string[] = project.fileNames,
  sources: ReadonlyMap<string, string> = new Map(),
  parses: Map<string, ts.SourceFile> = new Map(),
): ts.Program {
  const host = ts.createCompilerHost(project.options)
  const { fileExists, readFile } = host
  host.fileExists = (file) => sources.has(file) || fileExists(file)
  host.readFile = (file) => sources.get(file) ?? readFile(file)
  host.getSourceFile = (file, language) => {
    const text = host.readFile(file)
    if (text === undefined) return undefined
    const key = `${file}\0${JSON.stringify(language)}`
    const cached = parses.get(key)
    if (cached?.text === text) return cached
    const parsed = ts.createSourceFile(file, text, language)
    parses.set(key, parsed)
    return parsed
  }
  return ts.createProgram({ rootNames, options: project.options, host })
}

/** Whether `project`, a type-check-only (`noEmit`) project, carves `file` (absolute) out on purpose:
 *  its `include` covers it and its `exclude` takes it back, such as the `tests/fixtures/public/`
 *  sources a test type-checks with its own options. An emitting project's `exclude` only says what
 *  not to emit. TypeScript expands the `include` itself, so the globs mean what they mean to `tsc`. */
export function excludes(project: ts.ParsedCommandLine, file: string): boolean {
  if (!project.options.noEmit) return false
  const base = dirname(String(project.options.configFilePath))
  const included = ts.parseJsonConfigFileContent({ ...project.raw, exclude: [] }, ts.sys, base)
  return included.fileNames.includes(file) && !project.fileNames.includes(file)
}

/** Whether `project` reads the `trillion3d` package from the build output, as the tools do
 *  (`package.json` `exports`): checked against a missing or stale build, it would report the wrong
 *  errors. The package resolving under `dist/`, or not at all (a missing or half-removed
 *  build), means it does; the SDK's own projects map it back to their sources. */
export function readsDist(project: ts.ParsedCommandLine): boolean {
  const importer = resolve(dirname(String(project.options.configFilePath)), 'index.ts')
  const { resolvedModule } = ts.resolveModuleName('trillion3d', importer, project.options, ts.sys)
  return !resolvedModule || resolvedModule.resolvedFileName.startsWith(`${outDir}/`)
}

/** `tsc` with `args` on `project` (absolute), run from `root` in a process of its own: its status,
 *  what it printed, and whether it found nothing to say (status 0). A `tsc` that could not start, or
 *  was killed, throws with the signal that ended it and what it printed. The one way the gates start a `tsc`: the changed files'
 *  check here, each project's (`check-types.ts`). */
export function tsc(root: string, project: string, args: readonly string[]) {
  const { status, signal, stdout, stderr, error } = spawnSync(
    process.execPath,
    [TSC, '-p', project, '--pretty', 'false', ...args],
    { cwd: root, encoding: 'utf8', maxBuffer: 1 << 30 },
  )
  if (error || status === null)
    throw new Error(
      `${relative(root, project)}: tsc ${args.join(' ')} failed (${status ?? signal}): ${error?.message ?? ''}\n${stdout}${stderr}`,
    )
  return { status, clean: status === 0, stdout, stderr }
}

/** Whether a line `tsc --listFiles` prints names a file it read: its absolute path, where an error
 *  names its file relative to the folder `tsc` runs from. */
const isListedFile = (line: string) => isAbsolute(line)

/** The fault of a `tsc` with `args` on `project` that did not pass and said nothing a reader takes:
 *  no error, or no file — a crash, a `tsc` not found, an `include` that matches nothing —, never a
 *  clean project. It carries what `tsc` printed but files: its diagnostics go to its output. */
function silentFault(
  root: string,
  project: string,
  args: readonly string[],
  { status, stdout, stderr }: { status: number; stdout: string; stderr: string },
) {
  const said = [...stdout.split(/\r?\n/).filter((line) => !isListedFile(line)), stderr]
    .join('\n')
    .trim()
  return `${relative(root, project)}: tsc ${args.join(' ')} ended with status ${status} and named no error or file: ${said}`
}

/** What `tsc --noEmit --listFiles` says of `project`: the files its program read, and its errors,
 *  one each — a message's further lines kept with it; a `tsc` that did not pass and named no error
 *  is one (`silentFault`). */
function checkedProject(root: string, project: string) {
  const args = ['--noEmit', '--listFiles']
  const answer = tsc(root, project, args)
  const lines = answer.stdout.split(/\r?\n/)
  const files = new Set(lines.filter(isListedFile))
  if (answer.clean) return { files, errors: [] }
  const errors = lines
    .filter((line) => !isListedFile(line))
    .join('\n')
    .split(/\n(?=\S)/)
    .map((error) => error.trim())
    .filter(Boolean)
  return { files, errors: errors.length ? errors : [silentFault(root, project, args, answer)] }
}

/** The files `tsc` reads for `project`: its program's, read without a check. A project with errors
 *  still lists them, its errors among the lines — which its check says, not this; a `tsc` that did
 *  not pass and listed nothing is a fault (`silentFault`). */
function programFiles(root: string, project: string) {
  const args = ['--listFilesOnly']
  const answer = tsc(root, project, args)
  const files = new Set(answer.stdout.split(/\r?\n/).filter(isListedFile))
  const faults = answer.clean || files.size ? [] : [silentFault(root, project, args, answer)]
  return { files, faults }
}

/**
 * The type errors of every project that owns one of `sources`, the changed TypeScript files
 * (paths relative to `root`): a project owns a file it lists, or else one its program reaches (a
 * `*.fixture.ts` a test imports). A changed file no project reaches is itself an error, never a
 * silent skip, unless a `noEmit` project's `include` covers it and its `exclude` takes it back. When an
 * owner reads `trillion3d` from `dist/`, `build` runs first, so the check reads current declarations.
 * Each project is read and checked by `tsc` in a process of its own, as `pnpm run check:tools-types`
 * checks it: one program of the repository's takes most of a process's heap (the tools', near four
 * gigabytes), so the gate's own process, which holds the sources it reads, builds none. A project
 * that lists a changed file is read and checked by one `tsc` (`checkedProject`); only the others are
 * read apart, for a changed file no project lists (`programFiles`).
 */
export function changedTypeErrors(
  root: string,
  projects: readonly string[],
  sources: readonly string[],
  build: () => void,
): string[] {
  if (!sources.length) return []
  const parsed = projects.map((project) => parseProject(resolve(root, project)))
  const path = (project: ts.ParsedCommandLine) => String(project.options.configFilePath)
  const files = sources.map((source) => resolve(root, source))
  const owners = new Set(
    parsed.filter((project) => files.some((file) => project.fileNames.includes(file))),
  )
  const unlisted = sources.filter(
    (_, i) => !parsed.some((project) => project.fileNames.includes(files[i]!)),
  )
  const reached = new Set<string>()
  const reach = (read: Set<string>) => {
    for (const source of unlisted) if (read.has(resolve(root, source))) reached.add(source)
  }
  const faults: string[] = []
  if (unlisted.length)
    for (const project of parsed.filter((project) => !owners.has(project))) {
      const { files: read, faults: unread } = programFiles(root, path(project))
      appendAll(faults, unread)
      if (unlisted.some((source) => read.has(resolve(root, source)))) owners.add(project)
      reach(read)
    }
  if ([...owners].some(readsDist)) build()
  const errors: string[] = []
  for (const project of owners) {
    const checked = checkedProject(root, path(project))
    reach(checked.files)
    appendAll(errors, checked.errors)
  }
  const unreached = unlisted
    .filter((source) => !reached.has(source))
    .filter((source) => !parsed.some((project) => excludes(project, resolve(root, source))))
    .map((source) => `${source}: no tsconfig project type-checks it (${projects.join(', ')}).`)
  return [...faults, ...unreached, ...errors]
}
