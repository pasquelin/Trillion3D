// A layout's words read back as its shader reads them, field by field.

/** The fields of `words` by name (`at`: each field's first word, a `fieldLayout`'s), as the shader
 *  reads them: a `vec4f` an array of its four values; a field `read` names, by that reader of its
 *  first word. */
export const fieldsByName = (
  at: Readonly<Record<string, number>>,
  words: Float32Array,
  read: Readonly<Record<string, (word: number) => unknown>> = {},
) =>
  Object.fromEntries(
    Object.entries(at).map(([name, word]) => {
      const reader = read[name]
      return [name, reader ? reader(word) : Array.from(words.slice(word, word + 4))]
    }),
  )
