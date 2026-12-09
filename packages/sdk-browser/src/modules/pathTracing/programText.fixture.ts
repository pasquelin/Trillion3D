// What the path tracer's program tests read of a program's text (`programs.test.ts`,
// `cloudWgsl.test.ts`, `shadeHitWgsl.test.ts`).

/** The names of the storage buffers `text` declares, in its order, each as often as declared. */
export const storageNames = (text: string) =>
  [...text.matchAll(/var<storage[^>]*>\s*(\w+)/g)].map((match) => match[1])
