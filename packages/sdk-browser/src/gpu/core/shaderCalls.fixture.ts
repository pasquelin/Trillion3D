// How the engine compiles a WGSL text, read from its sources for the shader sweep
// (`engineShaders.calls.test.ts`): the ways to compile — the device's `createShaderModule`, whose
// descriptor names the text `code`, and every function one of whose parameters a way is handed as
// its text (`autoKernel`, `startedComputeStage`, a pass's own wrapper) or that returns such a
// function (`stageMakerOf`) —, each call of them, what the text it hands is to the list, and the
// entry points it names. A name is its binding, `name@url` of the module that declares it: two
// texts of one name are two texts.
import {
  argumentsAt,
  codeOf,
  declarationOf,
  parametersAt,
  returnedAt,
  uncommented,
  valueAt,
} from './sourceCode.fixture.ts'

/** A source file's text by its URL; '' for one that is not there. */
export type Read = (href: string) => string

/** A way to compile: the function `binding`, its text the argument `text` (its parameter
 *  `parameter`), its entry point or list of them the argument `entry`. A maker's (`made`) is the
 *  function `binding` returns: its calls are those of the names that hold what it makes, assigned
 *  from a call of it or typed `made` (the binding of its return type, '' when it names none). */
interface Way {
  readonly binding: string
  readonly text: number
  readonly parameter: string
  readonly entry?: number
  readonly made?: string
}

/** The device's way: its text is the `code` of its descriptor. */
const DEVICE: Way = { binding: '.createShaderModule', text: 0, parameter: 'code' }

/** A call of `way` at `at`: its arguments as written, comments aside; null when they do not close. */
interface Call {
  readonly way: Way
  readonly at: number
  readonly args: readonly string[] | null
}

/** What a handed text is to the list: the listed texts it is made of, by binding, and what of it
 *  the list lacks ('' when nothing). */
interface Handed {
  readonly listed: readonly string[]
  readonly unlisted: string
}

const IMPORT = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g
const REEXPORT = /export\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g
/** A named function: `function f(`, `const f = (`, `const f = async <T>(`; its `(` last. */
const DEFINITION =
  /\bfunction\s+(\w+)\s*(?:<[^(]*?>)?\s*\(|\b(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:<[^(]*?>)?\s*\(/g
const ENTRY_PARAMETER = /^(?:entry|entryPoint|entryPoints)$/
/** A constant's spelling: a text, or a number a text is built from. */
const CONSTANT = /^[A-Z][A-Z0-9_]*$/
/** The name an expression is, or calls: `name`, `name(…)`. */
const HEAD = /^(\w+)\s*(?:\(|$)/

/** The names of an import or export list, each [its name in the module, its name here]. */
const namesOf = (list: string) =>
  list.split(',').flatMap((item) => {
    const [name, as = name] = item.replace(/^\s*(?:type\s+)?|\s*$/g, '').split(/\s+as\s+/)
    return name ? [[name, as] as const] : []
  })

/** The names `expression`'s code holds, those of its templates' `${…}` with them. */
const namesIn = (expression: string) => codeOf(expression).match(/\b[A-Za-z_]\w*\b/g) ?? []

/** The reader of the sources `read` gives, each file read once: its code, its text without its
 *  comments, its imports. */
export function shaderReader(read: Read) {
  const once = (of: (text: string) => string) => {
    const made = new Map<string, string>()
    return (href: string) => {
      let text = made.get(href)
      if (text === undefined) made.set(href, (text = of(read(href))))
      return text
    }
  }
  const code = once(codeOf),
    bare = once(uncommented)
  /** The binding of `name` as the module `href` exports it, followed through its re-exports. */
  const origin = (name: string, href: string): string => {
    for (const [, list, from] of bare(href).matchAll(REEXPORT))
      for (const [exported, as] of namesOf(list))
        if (as === name) return origin(exported, new URL(from, href).href)
    return `${name}@${href}`
  }
  const imports = new Map<string, Map<string, string>>()
  /** What each name `file` imports is bound to. */
  const importsOf = (file: string) => {
    let bound = imports.get(file)
    if (!bound) {
      imports.set(file, (bound = new Map()))
      for (const [, list, from] of bare(file).matchAll(IMPORT))
        for (const [name, as] of namesOf(list))
          bound.set(as, origin(name, new URL(from, file).href))
    }
    return bound
  }
  /** The binding of `name` in `file`: its import's, else the file's own (`name@file`). */
  const bindingOf = (file: string, name: string) => importsOf(file).get(name) ?? `${name}@${file}`
  /** Whether `file` gives `name` a value of its own. */
  const declares = (file: string, name: string) => declarationOf(name).test(code(file))
  /** Each value `file` gives `name` (none when it gives none). */
  const valuesOf = (file: string, name: string) =>
    [...code(file).matchAll(declarationOf(name))].map((d) =>
      valueAt(bare(file), code(file), d.index + d[0].length),
    )

  /** The names `source` holds what `maker` makes by: assigned from a call of it, or typed `type`. */
  const madeBy = (source: string, maker?: string, type?: string) =>
    [
      maker && String.raw`\b(?:const|let)\s+(\w+)\s*=\s*${maker}\s*\(`,
      type && String.raw`(\w+)\s*\??:\s*${type}\b(?![.<\w])`,
    ].flatMap((made) => (made ? [...source.matchAll(new RegExp(made, 'g'))].map((m) => m[1]) : []))

  /** The calls of `ways` in `file`, each found by the name the file knows the way by. */
  function callsOf(file: string, ways: readonly Way[]): Call[] {
    const source = code(file)
    const local = new Map([...importsOf(file)].map(([name, binding]) => [binding, name]))
    const nameOf = (binding: string) =>
      binding.endsWith(`@${file}`) ? binding.split('@')[0] : local.get(binding)
    const calls: Call[] = []
    for (const way of ways) {
      const name = way === DEVICE ? 'createShaderModule' : nameOf(way.binding)
      const called =
        way.made === undefined
          ? [name]
          : madeBy(source, name, way.made ? nameOf(way.made) : undefined)
      for (const each of new Set(called)) {
        if (!each || !source.includes(each)) continue
        const pattern =
          way === DEVICE
            ? /\.createShaderModule\s*\(/g
            : new RegExp(String.raw`(?<![.\w$]|function\s+)${each}\s*\(`, 'g')
        for (const found of source.matchAll(pattern)) {
          const open = found.index + found[0].length - 1
          calls.push({ way, at: found.index, args: argumentsAt(bare(file), open, source) })
        }
      }
    }
    return calls
  }

  /** Every way to compile of `files`: the device's, and each function of a file one of whose
   *  parameters — or of the function it returns — a way's call there hands as its text: a name the
   *  file gives no value of its own. */
  function waysOf(files: readonly string[]) {
    const ways: Way[] = [DEVICE]
    for (let more = true; more;) {
      more = false
      for (const file of files) {
        const handed = new Set<string>()
        for (const call of callsOf(file, ways)) {
          const head = textOf(call)?.match(HEAD)?.[1]
          if (head && !declares(file, head)) handed.add(head)
        }
        if (!handed.size) continue
        for (const found of code(file).matchAll(DEFINITION)) {
          const binding = `${found[1] ?? found[2]}@${file}`
          if (ways.some((way) => way.binding === binding)) continue
          const open = found.index + found[0].length - 1
          let names = parametersAt(bare(file), open, code(file)),
            made: { made: string } | undefined
          // A maker: the text is handed to the function it returns, read at that one's calls.
          const returned = !names.some((n) => handed.has(n)) && returnedAt(code(file), open)
          if (returned) {
            names = parametersAt(bare(file), returned.open, code(file))
            made = { made: returned.type ? bindingOf(file, returned.type) : '' }
          }
          const at = names.findIndex((name) => handed.has(name))
          if (at < 0) continue
          const entry = names.findIndex((name) => ENTRY_PARAMETER.test(name))
          const extra = { ...(entry >= 0 && { entry }), ...made }
          ways.push({ binding, text: at, parameter: names[at], ...extra })
          more = true
        }
      }
    }
    return ways
  }

  /**
   * What `expression`, the text a call in `file` hands, is to `listed` (the listed texts'
   * bindings), `ways` the ways to compile. A name is listed when its binding is; else, when the
   * file gives it values, when each of them is — read through no further than a listed name, and
   * said by the name that holds the text, once, never by the names inside it; a name that is a
   * parameter of one of the file's own ways is read at that way's calls. An expression is listed
   * when it calls a listed generator, or names a listed text, no constant the list lacks and no
   * template of its own (a choice among listed texts, a module of them); else it is said by its
   * names.
   */
  function handedOf(
    file: string,
    expression: string,
    listed: ReadonlySet<string>,
    ways: readonly Way[],
    depth = 0,
  ): Handed {
    const names = namesIn(expression)
    const bound = names.filter((name) => listed.has(bindingOf(file, name)))
    const bindings = bound.map((name) => bindingOf(file, name))
    const head = expression.match(HEAD)?.[1]
    const parameter = ways.some((way) => way.binding.endsWith(`@${file}`) && way.parameter === head)
    if (head !== expression) {
      if (parameter) return { listed: [], unlisted: '' }
      const generator = head !== undefined && bound.includes(head)
      const lacking = names.some((name) => CONSTANT.test(name) && !bound.includes(name))
      const written = codeOf(expression).includes('`')
      const taken = generator || (bound.length > 0 && !lacking && !written)
      return {
        listed: bindings,
        unlisted: taken ? '' : names.join(',') || 'a text written in place',
      }
    }
    const values = depth < 4 ? valuesOf(file, expression) : []
    const inner = values.map((value) => handedOf(file, value, listed, ways, depth + 1))
    const within = inner.flatMap((value) => value.listed)
    // A listed name is the text: what its value is made of tells only where its entries lie.
    if (bound.length) return { listed: [...bindings, ...within], unlisted: '' }
    if (!values.length) return { listed: [], unlisted: parameter ? '' : expression }
    const said = inner.findIndex((value) => value.unlisted)
    if (said < 0) return { listed: within, unlisted: '' }
    // A name whose value is another name is said by that one's account, the text's own name.
    const unlisted = /^\w+$/.test(values[said]) ? inner[said].unlisted : expression
    return { listed: within, unlisted }
  }

  /** The entry points `expression` names in `file`: a string, a constant one, a list of them; a
   *  form of another kind, none. */
  function entryNames(
    file: string,
    expression: string,
    depth = 0,
  ): { readonly name: string; readonly constant?: string }[] {
    const quoted = expression.match(/^'([^']*)'$|^"([^"]*)"$/)
    if (quoted) return [{ name: quoted[1] ?? quoted[2] }]
    const list = expression.replace(/\s+as\s+const$/, '')
    if (list.startsWith('[') && list.endsWith(']'))
      return (argumentsAt(list, 0) ?? []).flatMap((item) => entryNames(file, item, depth))
    if (!/^\w+$/.test(expression) || depth > 3) return []
    const binding = bindingOf(file, expression)
    const [constant, module] = [binding.slice(0, binding.indexOf('@')), binding.split('@')[1]]
    const declared = [...code(module).matchAll(declarationOf(constant))][0]
    if (!declared) return []
    const value = valueAt(bare(module), code(module), declared.index + declared[0].length)
    return entryNames(module, value, depth + 1).map((entry) => ({ ...entry, constant }))
  }

  /** Every binding the fixture `href` and the fixtures it imports import: the listed texts. */
  function listedOf(href: string, listed = new Set<string>(), seen = new Set<string>()) {
    if (seen.has(href)) return listed
    seen.add(href)
    for (const [, list, from] of bare(href).matchAll(IMPORT)) {
      const module = new URL(from, href).href
      for (const [name] of namesOf(list)) listed.add(origin(name, module))
      if (module.endsWith('.fixture.ts')) listedOf(module, listed, seen)
    }
    return listed
  }

  return {
    bindingOf,
    callsOf,
    waysOf,
    handedOf,
    /** The entry points `call` names, read where `file` names them. */
    entriesOf: (file: string, call: Call) =>
      call.way.entry === undefined || !call.args?.[call.way.entry]
        ? []
        : entryNames(file, call.args[call.way.entry]),
    /** The modules a text of `href` is made of: it and those it imports. */
    modulesOf: (href: string) => [
      href,
      ...[...bare(href).matchAll(IMPORT)].map(([, , from]) => new URL(from, href).href),
    ],
    listedOf,
  }
}

/** The text a call hands: its argument at the way's place, the device's its descriptor's `code`;
 *  undefined when the call is not read so. */
export function textOf(call: Call) {
  if (!call.args) return undefined
  if (call.way !== DEVICE) return call.args[call.way.text]
  const descriptor = call.args[0]
  if (!descriptor?.startsWith('{')) return undefined
  for (const property of argumentsAt(descriptor, 0) ?? []) {
    if (property === 'code') return 'code'
    const value = property.match(/^code\s*:\s*([\s\S]+)$/)?.[1]
    if (value) return value
  }
  return undefined
}
