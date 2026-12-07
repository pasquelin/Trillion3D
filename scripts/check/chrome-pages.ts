// The page modules the Chrome proofs open (`tests/kit/device/onChrome.ts`): the one reading of a
// proof's `inChrome(PAGE, …)` that the page import check (`CHROME_PAGE_CHECK`) and the choice of
// the tests a change affects (`affected-tests.ts`) share. A page is no import of its proof — the
// browser imports it by URL —, so no import graph finds it: it is read here, from the proof.
import { posix } from 'node:path'
import type { Metafile } from 'esbuild'
import ts from 'typescript'

/** How a Chrome proof's file name ends (`bench/dawn/proofs.ts`, `CHROME_SUFFIX`). */
export const CHROME_PROOF = /\.chrome\.ts$/

/** The unit test that reads every Chrome page's imports without a browser: affected by a change
 *  to any module a page reaches. */
export const CHROME_PAGE_CHECK = 'tests/kit/device/onChrome.test.ts'

/** The literal `resolve(import.meta.dirname, '<page>')` names, or `null`. */
function besideProof(node: ts.Node | undefined): string | null {
  if (!node || !ts.isCallExpression(node)) return null
  const [dirname, name] = node.arguments
  return ts.isIdentifier(node.expression) &&
    node.expression.text === 'resolve' &&
    node.arguments.length === 2 &&
    dirname!.getText() === 'import.meta.dirname' &&
    ts.isStringLiteral(name!)
    ? name.text
    : null
}

/** The pages `proof` (a repository path) opens, as repository paths: the TypeScript module each
 *  `inChrome` call is given, named beside the proof by `resolve(import.meta.dirname, …)` directly
 *  or through a constant. */
export function chromePagesOf(proof: string, source: string): string[] {
  const file = ts.createSourceFile(proof, source, ts.ScriptTarget.Latest, true)
  const constants = new Map<string, string>()
  const pages = new Set<string>()
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const name = besideProof(node.initializer)
      if (name !== null) constants.set(node.name.text, name)
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const [page] = node.arguments
      const name =
        node.expression.text !== 'inChrome'
          ? null
          : page && ts.isIdentifier(page)
            ? (constants.get(page.text) ?? null)
            : besideProof(page)
      if (name?.endsWith('.ts')) pages.add(posix.join(posix.dirname(proof), name))
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return [...pages]
}

/** A specifier the empty import map does not resolve: neither relative nor absolute. */
export const BARE = /^[^./]/

/** The specifiers no file answers that `page` reaches by its imports, each with the module that
 *  names it, read in the bundle `metafile` of the pages with every `BARE` specifier external: a
 *  page's import map is empty, so one such static import fails the page's whole import. A dynamic
 *  import of the engine's (a family, `session/host/families.ts`) is followed as the page will
 *  follow it; one that names a package or a builtin is the module's own choice of where it runs
 *  (the SDK module fixture's `import('node:fs/promises')`), never asked in a page. */
export function unresolvedFrom(page: string, { inputs }: Metafile) {
  const found: string[] = []
  const seen = new Set<string>()
  if (!inputs[page]) throw new Error(`${page} is no module the bundle read`)
  const queue = [page]
  for (let module = queue.pop(); module !== undefined; module = queue.pop()) {
    if (seen.has(module)) continue
    seen.add(module)
    for (const { path, kind, external } of inputs[module]?.imports ?? []) {
      if (!external) {
        if (kind === 'import-statement' || kind === 'dynamic-import') queue.push(path)
      }
      // A relative import esbuild dropped — its names only types — is external too: no request.
      else if (kind === 'import-statement' && BARE.test(path))
        found.push(`${module} imports ${path}`)
    }
  }
  return found
}
