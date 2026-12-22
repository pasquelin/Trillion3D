// What the bundle's folds write into a module's source, each appended so no line moves and the
// source map stays true: a dynamic import folded, a link to the core or the renderer, a module
// hoisted, an own URL named from where the bundle is written; and the plugins made of them alone.
import { readFile } from 'node:fs/promises'
import { basename, dirname, relative, resolve } from 'node:path'
import type { Plugin, PluginBuild } from 'esbuild'

const DYNAMIC_IMPORT = /\bimport\((["'])(\.{1,2}\/[^"']+)\1\)/g

/**
 * `source` with every relative `import('…')` whose target `keep` refuses folded into the module: a
 * namespace import appended at the end — import declarations are hoisted, so no line moves and the
 * source map stays true — and the call resolved to it. esbuild makes a chunk of every dynamic
 * import; folded, the engine's own ones (the decoder's fallbacks) stay inside the core module.
 */
export function foldDynamicImports(source: string, keep: (specifier: string) => boolean): string {
  const hoisted: string[] = []
  const body = source.replace(DYNAMIC_IMPORT, (call, _quote: string, specifier: string) => {
    if (keep(specifier)) return call
    const name = `__folded${hoisted.length}`
    hoisted.push(`import * as ${name} from ${JSON.stringify(specifier)};`)
    return `Promise.resolve(${name})`
  })
  return hoisted.length ? `${body}\n${hoisted.join('\n')}\n` : body
}

/** The module the core's entry and every family import (`linkedToCore`), which re-exports the
 *  entry: the plugin makes it. */
export const CORE_LINK = 'trillion3d:core'

/**
 * `source`, the core entry's or a family module's, importing besides the module that re-exports the
 * core's entry (`CORE_LINK`). A family is fetched by the core, evaluated before it, so the import
 * evaluates nothing; but every module the core holds is then one each family reaches, and esbuild
 * writes them all into one chunk, where it splits them by the set of families that share each —
 * some hundred files a page fetches before its first image. The link is a module of its own, never
 * one the package declares free of effects, whose bare import esbuild would drop; the core's entry
 * imports it too, so that it lands in the core's chunk, not one of its own. Appended, as import
 * declarations are hoisted: no line moves, the source map stays true.
 */
export const linkedToCore = (source: string) => linkedTo(source, CORE_LINK)

/** `source` importing besides the module `link` names: appended, so no line moves. */
export const linkedTo = (source: string, link: string) => `${source}\nimport "${link}";\n`

/** The module each renderer family imports (`RENDERER_FAMILIES`), which re-exports the renderer's:
 *  the plugin makes it. The renderer is fetched before any of them, so the import evaluates
 *  nothing; but every module the renderer holds is then one each of them reaches, which esbuild
 *  writes into one chunk with the renderer's own, never one per set of rows that share it. */
export const RENDERER_LINK = 'trillion3d:renderer'

/**
 * `source` importing each module of `hoisted`, by its path, with no name (`import {} from`), so the
 * bundle writes each into the file of `source`'s module, never into a chunk of the modules that
 * share it: what `sharedBeside` found. esbuild places a whole module in the chunk of the entries
 * that reach it, but keeps only the exports some module reads: a namespace kept by an export would
 * keep every one, read or not, in the renderer the first image waits for. An import with no name
 * is no bare import, which esbuild drops from a package that declares no effects. Appended, so no
 * line moves; `source` as it is where nothing is hoisted.
 */
export function hoistedInto(source: string, hoisted: readonly string[]) {
  if (!hoisted.length) return source
  const imports = hoisted.map((path) => `import {} from ${JSON.stringify(path)};`)
  return `${source}\n${imports.join('\n')}\n`
}

/** A URL a module names by its own, `new URL('./x', import.meta.url)`, its first argument a
 *  relative string literal, over any lines. */
export const OWN_URL = /new URL\(\s*(["'])(\.{1,2}\/[^"'\n]+)\1\s*,\s*import\.meta\.url\s*,?\s*\)/g

/**
 * `source`, the module at `path`, with every URL it names by its own (`OWN_URL`) named from `root`,
 * the folder the bundle's files are written to: the file stays the one the module tree ships, its
 * one copy in the package (`./sdk-browser/src/wasm/kernels.wasm`). A call keeps its line.
 */
function rebasedUrls(source: string, path: string, root: string) {
  return source.replace(OWN_URL, (_call, quote: string, specifier: string) => {
    const target = relative(root, resolve(dirname(path), specifier)).replaceAll('\\', '/')
    return `new URL(${quote}./${target}${quote}, import.meta.url)`
  })
}

/** The module at `path` as read, its own URLs named from `root` (`rebasedUrls`). */
export const rebasedFile = async (path: string, root: string) =>
  rebasedUrls(await readFile(path, 'utf8'), path, root)

/** The esbuild plugin of a bundle written to `root` whose modules are folded by none: every URL a
 *  module names by its own named from `root` (`rebasedUrls`). The workers' build takes it. */
export function ownUrlsPlugin(root: string): Plugin {
  return {
    name: 'own-urls',
    setup(build) {
      build.onLoad({ filter: /\.js$/ }, async ({ path }) => ({
        contents: await rebasedFile(path, root),
        loader: 'js',
      }))
    },
  }
}

/** `link` resolved, in the build `build`, to a module that re-exports `module`, by its path. */
export function reExported(build: PluginBuild, link: string, module: string) {
  build.onResolve({ filter: new RegExp(`^${link}$`) }, () => ({ path: link, namespace: link }))
  build.onLoad({ filter: /.*/, namespace: link }, () => ({
    contents: `export * from ${JSON.stringify(`./${basename(module)}`)};`,
    resolveDir: dirname(module),
    loader: 'js',
  }))
}

/** Any dynamic import a source names, a type's `import('…')` among them. */
const ANY_DYNAMIC_IMPORT = /\bimport\(/

/** A host's build of the engine from its sources (`sourceFoldPlugin`). */
export interface SourceFold {
  /** The folder the build's paths are named from (esbuild's `absWorkingDir`). */
  readonly root: string
  /** The core's entry, by its path under `root`: the host's module that holds the engine. */
  readonly entry: string
  /** Whether a source is a family's module (`FAMILY_MODULES`), by its real path. */
  readonly families: { has(path: string): boolean }
  /** The engine's `packages/` folder, by its real path, as esbuild names a module. */
  readonly packages: string
  /** The modules several families share beside the core (`sharedBeside`), hoisted into its entry. */
  readonly hoisted?: readonly string[]
}

/**
 * The esbuild plugin of a host that builds the engine from its sources rather than its built
 * modules, folded as `foldPlugin` folds them: every dynamic import of an engine module but a
 * family's folded into the module (`foldDynamicImports`), its types stripped first, since a type
 * may name a module by `import('…')`; the core's entry and each family linked to the core
 * (`linkedToCore`); the modules of `hoisted` hoisted into the core's entry (`hoistedInto`), its
 * types stripped first too, since TypeScript drops an import that binds no name.
 */
export function sourceFoldPlugin({
  root,
  entry,
  families,
  packages,
  hoisted = [],
}: SourceFold): Plugin {
  const core = resolve(root, entry)
  return {
    name: 'source-fold',
    setup(build) {
      reExported(build, CORE_LINK, core)
      build.onLoad({ filter: /\.ts$/ }, async ({ path }) => {
        const linked = path === core || families.has(path)
        const engine = !relative(packages, path).startsWith('..')
        if (!linked && !engine) return undefined
        let source = await readFile(path, 'utf8')
        const folds = engine && ANY_DYNAMIC_IMPORT.test(source)
        // TypeScript drops an import that binds no name, so a hoisting entry is JavaScript first.
        const hoists = path === core && hoisted.length > 0
        if (!linked && !folds) return undefined
        if (folds || hoists)
          source = (await build.esbuild.transform(source, { loader: 'ts', sourcefile: path })).code
        if (folds)
          source = foldDynamicImports(source, (specifier) =>
            families.has(resolve(dirname(path), specifier)),
          )
        if (hoists) source = hoistedInto(source, hoisted)
        if (linked) source = linkedToCore(source)
        return { contents: source, loader: folds || hoists ? 'js' : 'ts' }
      })
    },
  }
}
