// The particle step's kernels run on the fake device (`FakeDeviceOptions.kernel`): `plan`, `main`,
// `emit` and `bound` (`planWgsl.ts`, `stepWgsl.ts`, `boundWgsl.ts`), each the program its pipeline
// compiled, run workgroup by workgroup on the processor (`runWorkgroup`) over the buffers their
// groups bind: what the shipped text does is what the device holds after.
import {
  structOf,
  PARAMS,
  SET_HEAD,
  STEP,
  ARENA_HEAD_BYTES,
  WINDOW_BYTES,
} from '../../../packages/sdk-browser/src/modules/particles/gpu/kit.fixture.ts'
import { PARTICLE_FLOATS } from '../../../packages/sdk-core/src/modules/particles/kit.fixture.ts'
import { vectors, words } from './fakeBuffers.ts'
import type { KernelCall } from './fakeRecords.ts'
import { runWorkgroup } from './fakeWorkgroup.ts'

/** Words of a member's window in its arena's state. */
const WINDOW_WORDS = WINDOW_BYTES / 4

type Resource = { buffer: { data: Uint8Array }; offset?: number }
type Bind = { entries: Array<{ binding: number; resource: Resource }> }

/** The bytes and words group `bind` binds at `binding`, from its offset and `dynamic` bytes past. */
function bound(bind: Bind, binding: number, dynamic = 0) {
  const { buffer, offset = 0 } = bind.entries.find((entry) => entry.binding === binding)!.resource
  return { bytes: buffer.data, words: words(buffer.data).subarray((offset + dynamic) / 4) }
}

/** An array of `width`-word elements over `held`, each read as `read` makes it, written by `write`. */
function elements<T>(
  held: Uint32Array,
  width: number,
  read: (at: number) => T,
  write?: (at: number, value: T) => void,
) {
  return new Proxy([] as T[], {
    get: (_, key) =>
      typeof key === 'string' && /^\d+$/.test(key) ? read(Number(key) * width) : undefined,
    set: (_, key, value: T) => (write?.(Number(key) * width, value), true),
  })
}

/** The structs of `layout` over `held`, read only. */
const structsOf = (
  held: Uint32Array,
  layout: { words: number; wgsl: string; at: Record<string, number> },
) =>
  elements(held, layout.words, (at) => structOf(layout, held.slice(at, at + layout.words).buffer))

/** A window at word `at` of `held`, read and written where it sits. */
const windowAt = (held: Uint32Array, at: number) => ({
  get vertices() {
    return held[at]
  },
  get instances() {
    return held[at + 1]
  },
  set instances(value: number) {
    held[at + 1] = value
  },
  get first() {
    return held[at + 4]
  },
  set first(value: number) {
    held[at + 4] = value
  },
})

type Particle = { position: number[]; velocity: number[]; shape: number[]; color: number[] }

/** The particle an arena holds from float `at` of `floats`: its position, velocity, shape and
 *  colour, four floats each (`writeParticle`). */
export function readParticle(floats: Float32Array, at: number): Particle {
  const vec = (from: number) => Array.from(floats.subarray(from, from + 4))
  return { position: vec(at), velocity: vec(at + 4), shape: vec(at + 8), color: vec(at + 12) }
}

/** Particle `p` as an arena holds it, from float `at` of `floats` (`readParticle`). */
export const writeParticle = (floats: Float32Array, at: number, p: Particle) =>
  floats.set([...p.position, ...p.velocity, ...p.shape, ...p.color], at)

/** An arena's state as a program reads it: its windows, then its particles. */
function stateOf(held: Uint32Array) {
  const floats = new Float32Array(held.buffer, held.byteOffset, held.length),
    slots = ARENA_HEAD_BYTES / 4
  return {
    heads: elements(held, WINDOW_WORDS, (at) => windowAt(held, at)),
    particles: elements<Particle>(
      held,
      PARTICLE_FLOATS,
      (at) => readParticle(floats, slots + at),
      (at, p) => writeParticle(floats, slots + at, p),
    ),
  }
}

/** The bindings of a kernel's group 0 by name, and the bytes it writes. */
function scopeOf(entryPoint: string, bind: Bind, offsets: readonly number[]) {
  const at = (binding: number, dynamic?: number) => bound(bind, binding, dynamic)
  if (entryPoint === 'plan') {
    const [state, partials, args] = [at(2), at(3), at(4)]
    return {
      scope: {
        sets: structsOf(at(0, offsets[0]).words, SET_HEAD),
        steps: structsOf(at(1, offsets[1]).words, STEP),
        state: stateOf(state.words),
        partials: vectors(2, partials.words),
        args: args.words,
      },
      held: [partials.bytes, args.bytes],
    }
  }
  if (entryPoint === 'bound') {
    const [state, partials, args] = [at(1), at(2), at(3)]
    return {
      scope: {
        steps: structsOf(at(0, offsets[0]).words, STEP),
        state: stateOf(state.words),
        partials: vectors(2, partials.words),
        args: args.words,
      },
      held: [state.bytes, args.bytes],
    }
  }
  const [state, partials, counts] = [at(2), at(3), at(5)]
  return {
    scope: {
      steps: structsOf(at(0, offsets[0]).words, STEP),
      paramList: structsOf(at(1).words, PARAMS),
      state: stateOf(state.words),
      partials: vectors(2, partials.words),
      tables: vectors(4, at(4).words),
      counts: counts.words,
      params: {},
    },
    held: [state.bytes, partials.bytes, counts.bytes],
  }
}

/** The workgroups of `call`, `[x, y]`: its own, or those its arguments' buffer holds. */
function gridOf(call: KernelCall) {
  if (call.direct) return [call.direct, call.rows ?? 1]
  const held = words((call.buffer as unknown as { data: Uint8Array }).data)
  return [held[call.offset! / 4], held[call.offset! / 4 + 1]]
}

/** The program a pipeline runs, as the fake device kept its module. */
const codeOf = (call: KernelCall) => call.pipeline?.module?.code ?? ''

const KERNELS = new Set(['plan', 'main', 'emit', 'bound'])

/** The particle kernels' double: the work of dispatch `entryPoint` of `call` — every workgroup of it
 *  run by its own program over its first group, at that group's offsets —, none for another
 *  kernel. */
export function particleKernel(
  entryPoint: string,
  _bind: unknown,
  _offsets?: readonly number[],
  call?: KernelCall,
) {
  if (!call || !KERNELS.has(entryPoint)) return undefined
  return () => {
    const group = call.groups[0]!
    const { scope, held } = scopeOf(entryPoint, group.bind as Bind, group.offsets ?? [])
    const [x, y] = gridOf(call),
      code = codeOf(call)
    for (let row = 0; row < y; row++)
      for (let column = 0; column < x; column++)
        runWorkgroup(
          code,
          entryPoint,
          scope,
          [
            [column, row],
            [x, y],
          ],
          held,
          {
            found: 0,
            tallied: 0,
          },
        )
  }
}
