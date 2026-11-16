// How the engine compiles a WGSL text, read from its sources for the shader sweep
// (`engineShaders.calls.test.ts`): the ways to compile — the device's `createShaderModule`, whose
// descriptor names the text `code`, and every function one of whose parameters a way is handed as
// its text (`autoKernel`, `askedComputeStage`, a pass's own wrapper) —, each call of them, the text
// it hands followed through the names the file gives a value, and the entry points it names. A name
// is its binding, `name@url` of the module that declares it: two texts of one name are two texts.

/** A source file's text by its URL; '' for one that is not there. */
export type Read = (href: string) => string

/** A way to compile: the function `binding`, its text the argument `text` (its parameter
 *  `parameter`), its entry point or list of them the argument `entry`. */
export interface Way {
  readonly binding: string
  readonly text: number
  readonly parameter: string
  readonly entry?: number
}

/** The device's way: its text is the `code` of its descriptor. */
export const DEVICE: Way = { binding: '.createShaderModule', text: 0, parameter: 'code' }

/** A call of `way` at `at`: its arguments as written, null when they do not close. */
export interface Call {
  readonly way: Way
  readonly at: number
  readonly args: readonly string[] | null
}

/** An entry point a call names, and the constant it is named by. */
export interface Entry {
  readonly name: string
  readonly constant?: string
}

/** `text` with its comments and the characters of its strings and templates as spaces, a
 *  template's `${…}` kept: its code alone, every character at its place. */
export function codeOf(text: string) {
  const out = text.split('')
  const blank = (from: number, to: number) => {
    for (let at = from; at < to; at++) if (out[at] !== '\n') out[at] = ' '
  }
  const open: string[] = []
  for (let at = 0; at < text.length; at++) {
    const c = text[at]
    if (open.at(-1) === '`') {
      if (c === '$' && text[at + 1] === '{') (open.push('}'), at++)
      else {
        if (c === '`') open.pop()
        blank(at, at + (c === '\\' ? 2 : 1))
        if (c === '\\') at++
      }
    } else if (c === '`') (open.push('`'), blank(at, at + 1))
    else if (c === '{' && open.length) open.push('}')
    else if (c === '}' && open.length) open.pop()
    else if (c === "'" || c === '"') {
      let end = at + 1
      while (end < text.length && text[end] !== c && text[end] !== '\n')
        end += text[end] === '\\' ? 2 : 1
      blank(at, end + 1)
      at = end
    } else if (c === '/' && (text[at + 1] === '/' || text[at + 1] === '*')) {
      const close = text[at + 1] === '/' ? text.indexOf('\n', at) : text.indexOf('*/', at + 2) + 2
      const end = close < 2 ? text.length : close
      blank(at, end)
      at = end - 1
    }
  }
  return out.join('')
}

/** The first place from `from` in `code` at which `stop` holds outside the brackets opened after
 *  it, or a bracket opened before it closes; -1 when none. */
function endOf(code: string, from: number, stop: (at: number) => boolean) {
  let depth = 0
  for (let at = from; at < code.length; at++) {
    if (!depth && stop(at)) return at
    const c = code[at]
    if (c === '(' || c === '[' || c === '{') depth++
    else if (c === ')' || c === ']' || c === '}') {
      if (!depth) return at
      depth--
    }
  }
  return -1
}

/** The arguments, as written in `text`, of the bracket that opens at `open` (`code` its code):
 *  null when it does not close. */
export function argumentsAt(text: string, open: number, code = codeOf(text)) {
  const args: string[] = []
  for (let from = open + 1; ;) {
    const end = endOf(code, from, (at) => code[at] === ',')
    if (end < 0) return null
    args.push(text.slice(from, end).trim())
    if (code[end] !== ',') return args.at(-1) === '' ? args.slice(0, -1) : args
    from = end + 1
  }
}

/** The expression a declaration gives from `from`: up to a `,` or `;` outside brackets, or a line
 *  the next one does not continue. */
function valueAt(text: string, code: string, from: number) {
  const start = from + Math.max(0, text.slice(from).search(/\S/))
  const end = endOf(
    code,
    start,
    (at) =>
      code[at] === ',' ||
      code[at] === ';' ||
      (code[at] === '\n' && !/^\s*[?:.|&+]/.test(code.slice(at + 1, at + 200))),
  )
  return text.slice(start, end < 0 ? text.length : end).trim()
}

/** A declaration of `name` with a value: `const name =`, `let name: T =`, `, name =`. */
const declarationOf = (name: string) =>
  new RegExp(String.raw`(?:\b(?:const|let|var)\s+|,\s*)${name}\s*(?::[^=\n]*)?=(?![=>])`, 'g')

const IMPORT = /import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g
const REEXPORT = /export\s*(?:type\s*)?\{([^}]*)\}\s*from\s*'([^']+)'/g
/** A named function: `function f(`, `const f = (`, `const f = async <T>(`; its `(` last. */
const DEFINITION =
  /\bfunction\s+(\w+)\s*(?:<[^(]*?>)?\s*\(|\b(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:<[^(]*?>)?\s*\(/g
const ENTRY_PARAMETER = /^(?:entry|entryPoint|entryPoints)$/

/** The names of an import or export list, each [its name in the module, its name here]. */
const namesOf = (list: string) =>
  list.split(',').flatMap((item) => {
    const [name, as = name] = item.replace(/^\s*(?:type\s+)?|\s*$/g, '').split(/\s+as\s+/)
    return name ? [[name, as] as const] : []
  })

/** The reader of the sources `read` gives, each file's code and imports read once. */
export function shaderReader(read: Read) {
  const codes = new Map<string, string>()
  const code = (href: string) => {
    let text = codes.get(href)
    if (text === undefined) codes.set(href, (text = codeOf(read(href))))
    return text
  }
  /** The binding of `name` as the module `href` exports it, followed through its re-exports. */
  const origin = (name: string, href: string): string => {
    for (const [, list, from] of read(href).matchAll(REEXPORT))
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
      for (const [, list, from] of read(file).matchAll(IMPORT))
        for (const [name, as] of namesOf(list))
          bound.set(as, origin(name, new URL(from, file).href))
    }
    return bound
  }
  /** The binding of `name` in `file`: its import's, else the file's own (`name@file`). */
  const bindingOf = (file: string, name: string) => importsOf(file).get(name) ?? `${name}@${file}`
  /** Whether `file` gives `name` a value of its own. */
  const declares = (file: string, name: string) => declarationOf(name).test(code(file))

  /** The calls of `ways` in `file`, each found by the name the file knows the way by. */
  function callsOf(file: string, ways: readonly Way[]): Call[] {
    const text = read(file),
      source = code(file)
    const local = new Map([...importsOf(file)].map(([name, binding]) => [binding, name]))
    const calls: Call[] = []
    for (const way of ways) {
      const own = way.binding.endsWith(`@${file}`)
      const name =
        way === DEVICE
          ? 'createShaderModule'
          : own
            ? way.binding.split('@')[0]
            : local.get(way.binding)
      if (!name || !source.includes(name)) continue
      const pattern =
        way === DEVICE
          ? /\.createShaderModule\s*\(/g
          : new RegExp(String.raw`(?<![.\w$]|function\s+)${name}\s*\(`, 'g')
      for (const found of source.matchAll(pattern)) {
        const open = found.index + found[0].length - 1
        calls.push({ way, at: found.index, args: argumentsAt(text, open, source) })
      }
    }
    return calls
  }

  /** Every way to compile of `files`: the device's, and each function of a file one of whose
   *  parameters a way's call there hands as its text — a name the file gives no value of its own. */
  function waysOf(files: readonly string[]) {
    const ways: Way[] = [DEVICE]
    for (let more = true; more;) {
      more = false
      for (const file of files) {
        const handed = new Set<string>()
        for (const call of callsOf(file, ways)) {
          const head = textOf(call)?.match(/^(\w+)\s*(?:\(|$)/)?.[1]
          if (head && !declares(file, head)) handed.add(head)
        }
        if (!handed.size) continue
        const text = read(file)
        for (const found of code(file).matchAll(DEFINITION)) {
          const binding = `${found[1] ?? found[2]}@${file}`
          if (ways.some((way) => way.binding === binding)) continue
          const open = found.index + found[0].length - 1
          const names = (argumentsAt(text, open, code(file)) ?? []).map(
            (parameter) => parameter.match(/^(?:\.\.\.)?(\w+)/)?.[1] ?? '',
          )
          const at = names.findIndex((name) => handed.has(name))
          if (at < 0) continue
          const entry = names.findIndex((name) => ENTRY_PARAMETER.test(name))
          ways.push({ binding, text: at, parameter: names[at], ...(entry >= 0 && { entry }) })
          more = true
        }
      }
    }
    return ways
  }

  /** The values `expression` stands for in `file`: a name the file declares, each value it is
   *  given there (followed again), else the expression itself. */
  function valuesOf(file: string, expression: string, depth = 0): string[] {
    const name = /^\w+$/.test(expression) ? expression : ''
    const found = name && depth < 4 ? [...code(file).matchAll(declarationOf(name))] : []
    if (!found.length) return [expression]
    return found.flatMap((d) =>
      valuesOf(file, valueAt(read(file), code(file), d.index + d[0].length), depth + 1),
    )
  }

  /** The entry points `expression` names in `file`: a string, a constant one, a list of them; a
   *  form of another kind, none. */
  function entryNames(file: string, expression: string, depth = 0): Entry[] {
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
    const value = valueAt(read(module), code(module), declared.index + declared[0].length)
    return entryNames(module, value, depth + 1).map((entry) => ({ ...entry, constant }))
  }

  /** Every binding the fixture `href` and the fixtures it imports import: the listed texts. */
  function listedOf(href: string, listed = new Set<string>(), seen = new Set<string>()) {
    if (seen.has(href)) return listed
    seen.add(href)
    for (const [, list, from] of read(href).matchAll(IMPORT)) {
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
    valuesOf,
    /** The entry points `call` names, read where `file` names them. */
    entriesOf: (file: string, call: Call) =>
      call.way.entry === undefined || !call.args?.[call.way.entry]
        ? []
        : entryNames(file, call.args[call.way.entry]),
    /** The modules a text of `href` is made of: it and those it imports. */
    modulesOf: (href: string) => [
      href,
      ...[...read(href).matchAll(IMPORT)].map(([, , from]) => new URL(from, href).href),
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
