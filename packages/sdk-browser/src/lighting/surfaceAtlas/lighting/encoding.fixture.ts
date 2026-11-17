import type { Encoding } from './passes.ts'

/** Whatever a pass reads of the image that is not followed here: a value of its own at each read. */
const anything = (label: string): unknown =>
  new Proxy(function () {}, {
    get: (_, key) => (key === 'then' ? undefined : anything(`${label}.${String(key)}`)),
    apply: () => anything(label),
  })

/** A program that answers every group, read or not, by a group of its own and keeps nothing. */
export const program = () => ({ group: () => ({}), pipeline: (entry: string) => ({ entry }) })

/** An image's encoding for the lighting's passes (`directPasses`), one pixel wide, of one page: its
 *  pass telling `calls` the entry of each pipeline it sets, every program of its tables one
 *  (`program`) — `kernels`, which `more` reads —, the fields a test follows its own (`more`: its
 *  lights apart from the atlas, its traced shadows, its stochastic light). */
export function encodingOf(more: (kernels: object) => object, calls: string[] = []) {
  const kernel = program()
  const kernels = new Proxy({}, { get: () => kernel })
  return {
    pass: {
      setPipeline: (p: { entry: string }) => void calls.push(p.entry),
      setBindGroup: () => undefined,
      dispatchWorkgroups: () => undefined,
      dispatchWorkgroupsIndirect: () => undefined,
    },
    resources: anything('resources'),
    lightSlots: anything('slots'),
    atlases: anything('atlases'),
    inputs: anything('inputs'),
    fixed: kernels,
    shaped: kernels,
    tables: {},
    noise: {},
    width: 1,
    pages: 1,
    cullToTileDepthRange: true,
    ...more(kernels),
  } as unknown as Encoding
}
