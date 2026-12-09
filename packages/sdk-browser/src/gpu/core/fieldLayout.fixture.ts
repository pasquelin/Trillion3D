// A layout's words read back as its shader reads them, field by field.

/** The fields of `words` by name (`at`: each field's first word, a `fieldLayout`'s), as the shader
 *  reads them: a `vec4f` an array of its four values; a field `read` names, by that reader of its
 *  first word. */
export const fieldsByName = <K extends string, R = never>(
  at: Readonly<Record<K, number>>,
  words: Float32Array,
  read?: Readonly<Partial<Record<K, (word: number) => R>>>,
) =>
  Object.fromEntries(
    (Object.entries(at) as [K, number][]).map(([name, word]) => {
      const reader = read?.[name]
      return [name, reader ? reader(word) : Array.from(words.slice(word, word + 4))]
    }),
  ) as Record<K, number[] | R>
