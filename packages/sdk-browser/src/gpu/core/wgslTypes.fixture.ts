// The struct each member read of a WGSL program is made on, read from the program's text alone —
// the structs it declares, its functions' parameters and return types, its variables and each
// function's locals in order —, so that a proof tells a field of one struct from a field of the same
// name of another (`copyWords.fixture.ts`). A type it cannot tell (an expression of no name, a
// local made of an operator) is `undefined`, which the proof counts against the program.

/** The bracket matching the one at `at`, walking forward from an opening one, back from a closing one. */
function matching(text: string, at: number) {
  const [open, close, step] = '([{'.includes(text[at]!)
    ? [text[at]!, ')]}'['([{'.indexOf(text[at]!)]!, 1]
    : ['([{'[')]}'.indexOf(text[at]!)]!, text[at]!, -1]
  let depth = 0
  for (let i = at; i >= 0 && i < text.length; i += step) {
    if (text[i] === (step > 0 ? open : close)) depth++
    else if (text[i] === (step > 0 ? close : open) && --depth === 0) return i
  }
  return -1
}

/** `list` split at its commas outside any bracket, each part trimmed. */
function topLevel(list: string) {
  const parts: string[] = []
  let depth = 0,
    from = 0
  for (let at = 0; at < list.length; at++) {
    if ('<([{'.includes(list[at]!)) depth++
    else if ('>)]}'.includes(list[at]!)) depth--
    else if (list[at] === ',' && depth === 0) {
      parts.push(list.slice(from, at))
      from = at + 1
    }
  }
  return [...parts, list.slice(from)].map((part) => part.trim()).filter(Boolean)
}

/** The names and types of a comma list of `name:type` — a struct's members, a function's
 *  parameters —, attributes dropped. */
const typed = (list: string) =>
  new Map(
    topLevel(list).flatMap((member) => {
      const found = /(\w+)\s*:\s*([\s\S]+)$/.exec(member.replace(/@\w+(?:\([^)]*\))?/g, ''))
      return found ? [[found[1]!, found[2]!.trim()] as const] : []
    }),
  )

/** The element type of an array type. */
const elementOf = (type: string | undefined) => /^array<\s*([^,>]+)/.exec(type ?? '')?.[1]?.trim()

/** The type a pointer type points at; any other type as it is. */
const pointee = (type: string | undefined) =>
  /^ptr<\s*\w+\s*,\s*(\w+)/.exec(type ?? '')?.[1] ?? type

/** The expression a member read whose dot is at `dot` is made on: names, indexings and calls. */
function baseBefore(text: string, dot: number) {
  let at = dot - 1
  for (;;) {
    if (text[at] === ']' || text[at] === ')') at = matching(text, at) - 1
    else if (/\w/.test(text[at] ?? '')) {
      while (/\w/.test(text[at] ?? '')) at--
      if (text[at] !== '.') break
      at--
    } else break
  }
  return text.slice(at + 1, dot)
}

/** A member read of a function: the field, and the struct it is read on where the text tells it. */
export interface MemberRead {
  readonly field: string
  readonly type: string | undefined
}

/** Each function `text` declares, by name: its body, and its reads of the members `fields`. */
export function functionReads(text: string, fields: ReadonlySet<string>) {
  const structs = new Map(
    [...text.matchAll(/\bstruct\s+(\w+)\s*\{([^}]*)\}/g)].map(([, name, body]) => [
      name!,
      typed(body!),
    ]),
  )
  const variables = new Map(
    [...text.matchAll(/\b(?:var(?:<[^>]*>)?|const|override)\s+(\w+)\s*:\s*([^=;]+)/g)].map(
      ([, name, type]) => [name!, type!.trim()],
    ),
  )
  const functions = [...text.matchAll(/\bfn\s+(\w+)\s*\(/g)].map((match) => {
    const open = match.index + match[0].length - 1,
      close = matching(text, open)
    const start = text.indexOf('{', close)
    const result = /->\s*(?:@\w+(?:\([^)]*\))?\s*)*([^{]+)/.exec(text.slice(close + 1, start))
    return {
      name: match[1]!,
      params: typed(text.slice(open + 1, close)),
      result: result?.[1]?.trim(),
      body: text.slice(start, matching(text, start) + 1),
    }
  })
  const results = new Map(functions.map(({ name, result }) => [name, result]))
  const typeOf = (expr: string, scope: ReadonlyMap<string, string>): string | undefined => {
    const text = expr.trim(),
      last = text.length - 1
    if (/^\w+$/.test(text)) return pointee(scope.get(text) ?? variables.get(text))
    if (/^\(\s*\*\s*\w+\s*\)$/.test(text)) return typeOf(text.replace(/[()*\s]/g, ''), scope)
    if (text[last] === ']') return elementOf(typeOf(text.slice(0, matching(text, last)), scope))
    if (text[last] === ')') {
      const callee = text.slice(0, matching(text, last)).trim()
      return results.get(callee) ?? (structs.has(callee) ? callee : undefined)
    }
    const member = /^([\s\S]+)\.(\w+)$/.exec(text)
    const of = member && typeOf(member[1]!, scope)
    return of ? structs.get(of)?.get(member[2]!) : undefined
  }
  return new Map(
    functions.map(({ name, params, body }) => {
      const scope = new Map(params)
      for (const [, local, type, init] of body.matchAll(
        /\b(?:let|var(?:<[^>]*>)?|const)\s+(\w+)\s*(?::\s*([^=;]+?))?\s*(?:=\s*([^;]+))?;/g,
      )) {
        const known = type?.trim() ?? (init === undefined ? undefined : typeOf(init, scope))
        if (known) scope.set(local!, known)
        else scope.delete(local!)
      }
      const reads: MemberRead[] = [...body.matchAll(/\.\s*(\w+)\b/g)]
        .filter(([, field]) => fields.has(field!))
        .map((read) => ({ field: read[1]!, type: typeOf(baseBefore(body, read.index), scope) }))
      return [name, { body, reads }] as const
    }),
  )
}
