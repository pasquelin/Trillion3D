import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import prettier from 'prettier'
import ts from 'typescript'
import { REPOSITORY_ROOT, repositoryFiles, posixPath } from '../git/repository-files.ts'

export const ENTRIES = {
  core: 'packages/sdk-core/src/index.ts',
  browser: 'packages/sdk-browser/src/index.ts',
  node: 'packages/sdk-node/src/index.mts',
  llm: 'packages/sdk-core/src/llm/index.ts',
} as const
export type ExportEntry = keyof typeof ENTRIES
/** The published facade of `trillion3d` (`package.json` exports), one file per condition: what a
 *  consumer imports, the entries above plus the symbols the facade adds (`sdk-api-documented.ts`). */
const PUBLIC_ENTRIES: Record<ExportEntry, string> = {
  core: 'packages/sdk/index.ts',
  browser: 'packages/sdk/browser.ts',
  node: 'packages/sdk/node.mts',
  llm: 'packages/sdk/llm.ts',
}
type ExportKind = 'value' | 'type' | 'both'

export interface ExportRow {
  name: string
  /** How the first entry that exports it does; `kinds`, how each does — a class one entry exports
   *  and another names as a type alone (`typeOnly`). */
  kind: ExportKind
  kinds?: Partial<Record<ExportEntry, ExportKind>>
  module: string
  entries: ExportEntry[]
  identity: string
  disposition?: string
  consumers?: string[]
}

/** Whether `symbol` reaches its entry through a type-only export (`export type { … }`) somewhere
 *  along its chain of re-exports: a class there is a type alone, its value never exported. */
function typeOnly(symbol: ts.Symbol, checker: ts.TypeChecker) {
  for (let at: ts.Symbol | undefined = symbol; at && at.flags & ts.SymbolFlags.Alias;) {
    if (at.declarations?.some((declaration) => ts.isTypeOnlyExportDeclaration(declaration)))
      return true
    const next = checker.getImmediateAliasedSymbol(at)
    at = next === at ? undefined : next
  }
  return false
}

function exportKind(symbol: ts.Symbol, checker: ts.TypeChecker): ExportKind {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  if (typeOnly(symbol, checker)) return 'type'
  const value = Boolean(target.flags & ts.SymbolFlags.Value)
  const type = Boolean(target.flags & ts.SymbolFlags.Type)
  return value && type ? 'both' : value ? 'value' : 'type'
}

function definingModule(symbol: ts.Symbol, checker: ts.TypeChecker): string {
  const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
  const file = target.declarations?.[0]?.getSourceFile().fileName
  return file ? relative(REPOSITORY_ROOT, file) : 'unknown'
}

let program: ts.Program | undefined
/** One program over the entry files and the published facade: the checker the facade and the
 *  export inventory read. Built on first use, then kept. */
function apiProgram(): ts.Program {
  program ??= ts.createProgram(
    [...Object.values(ENTRIES), ...Object.values(PUBLIC_ENTRIES)].map((file) =>
      join(REPOSITORY_ROOT, file),
    ),
    {
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.NodeNext,
      moduleResolution: ts.ModuleResolutionKind.NodeNext,
      strict: true,
      skipLibCheck: true,
      types: ['node', '@webgpu/types'],
    },
  )
  return program
}

/** The module symbol of each entry file, in the order `entries` lists them. */
function entryModules(
  program: ts.Program,
  entries: Record<ExportEntry, string> = ENTRIES,
): [ExportEntry, ts.Symbol][] {
  const checker = program.getTypeChecker()
  // `Object.entries` always widens object keys to `string`: the entry names are `ExportEntry`.
  return (Object.entries(entries) as [ExportEntry, string][]).map(([entry, file]) => {
    const source = program.getSourceFile(join(REPOSITORY_ROOT, file))
    const module = source && checker.getSymbolAtLocation(source)
    if (!module) throw new Error(`Cannot resolve ${file}`)
    return [entry, module]
  })
}

export function analyzeEntries(): ExportRow[] {
  const program = apiProgram()
  const checker = program.getTypeChecker()
  const rows = new Map<string, ExportRow>()
  for (const [entry, module] of entryModules(program)) {
    for (const symbol of checker.getExportsOfModule(module)) {
      const target = symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol
      const key = `${symbol.name}\0${definingModule(symbol, checker)}`
      const row = rows.get(key) ?? {
        name: symbol.name,
        kind: exportKind(symbol, checker),
        module: definingModule(symbol, checker),
        entries: [],
        identity: checker
          .getFullyQualifiedName(target)
          .replace(`${posixPath(REPOSITORY_ROOT)}/`, ''),
      }
      row.entries.push(entry)
      row.kinds = { ...row.kinds, [entry]: exportKind(symbol, checker) }
      rows.set(key, row)
    }
  }
  return [...rows.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.module.localeCompare(b.module),
  )
}

export function consumerImports(root = REPOSITORY_ROOT): Map<string, Set<string>> {
  const consumers = new Map<string, Set<string>>()
  const found = repositoryFiles(root)
  if (!found) throw new Error('Not a Git repository.')
  for (const path of found.filter((file) => /\.(?:[cm]?[jt]sx?)$/.test(file))) {
    const file = join(root, path)
    const source = ts.createSourceFile(
      file,
      readFileSync(file, 'utf8'),
      ts.ScriptTarget.Latest,
      true,
    )
    for (const node of source.statements) {
      if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) continue
      const clause = node.importClause
      const specifier = node.moduleSpecifier.text
      const publicEntry = specifier === 'trillion3d'
      const internalEntry = /\/(?:math\/src|sdk-core|sdk-browser|sdk-node)\//.test(specifier)
      if (!publicEntry && !internalEntry) continue
      if (clause?.name) addConsumer(consumers, 'default', path)
      const bindings = clause?.namedBindings
      if (bindings && ts.isNamedImports(bindings))
        for (const element of bindings.elements)
          addConsumer(consumers, element.propertyName?.text ?? element.name.text, path)
    }
  }
  return consumers
}

function addConsumer(consumers: Map<string, Set<string>>, name: string, file: string): void {
  const paths = consumers.get(name) ?? new Set<string>()
  paths.add(file)
  consumers.set(name, paths)
}

/**
 * Writes a generated file, formatted by the repository's Prettier settings; with `--check` on the
 * command line, fails instead when the file on disk differs from what would be written.
 */
export async function writeGenerated(path: string, content: string): Promise<void> {
  const absolute = join(REPOSITORY_ROOT, path)
  const prettierConfig = await prettier.resolveConfig(absolute)
  const formatted = await prettier.format(content, { ...prettierConfig, filepath: absolute })
  mkdirSync(dirname(absolute), { recursive: true })
  if (!process.argv.includes('--check')) writeFileSync(absolute, formatted)
  else if (readFileSync(absolute, 'utf8') !== formatted) {
    const [was, now] = [readFileSync(absolute, 'utf8').split('\n'), formatted.split('\n')]
    const at = was.findIndex((line, index) => line !== now[index])
    throw new Error(`${path} is stale at line ${at + 1}:\n- ${was[at]}\n+ ${now[at]}`)
  }
}
