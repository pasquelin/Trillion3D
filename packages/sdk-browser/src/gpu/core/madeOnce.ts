/** `make`, run at the first call and its result kept for every call after: a pipeline, a stage set
 *  or a program made where it is first wanted, so a world that never wants it makes none. */
export function madeOnce<T>(make: () => T): () => T {
  let made: T | undefined
  return () => (made ??= make())
}
