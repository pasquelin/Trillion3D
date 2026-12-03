/** The old name of each new name of `table`, one of `RENAMED`'s: what a test writes to stand for a
 *  page or a file still using the name the engine renamed. */
export const oldNames = (table: Readonly<Record<string, string>>) =>
  new Map(Object.entries(table).map(([old, name]) => [name, old]))
