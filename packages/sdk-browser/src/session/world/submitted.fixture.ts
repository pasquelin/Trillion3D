// What a world's frames hand the GPU that can reach its image, read off the mock device's records:
// two plays that hand the same draw the same images, to the bit (`runtimeChangeUntouched.test.ts`).
import { createHash } from 'node:crypto'
import type { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakePass } from '../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import type { FakeTexture } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { bytesOf } from '../../../../../tests/kit/fakeDevice/globals.ts'

type Gpu = ReturnType<typeof fakeDevice>
/** One piece of work: what it says of itself, the buffers and textures it reads and writes. */
export type Work = { said: string; reads: Set<object>; writes: Set<object> }
type Command = [string, unknown[]]
type View = GPUTextureViewDescriptor & { texture: FakeTexture }

const MAP_READ = 1
/** What leaves the GPU: the canvas's texture, which has no label, and a buffer the engine reads back. */
const leaves = (held: object) => {
  const { label, format, usage } = held as { label?: string; format?: string; usage?: number }
  return format ? !label && format === 'bgra8unorm' : !!(usage! & MAP_READ)
}
const hash = (data: ArrayBufferView) =>
  createHash('sha1')
    .update(bytesOf(data as never))
    .digest('base64')
    .slice(0, 12)
const isView = (held: object): held is View =>
  Object.getOwnPropertyDescriptor(held, 'texture')?.enumerable === false

/** The buffer or the texture behind a binding, none for a sampler. */
function resourceOf(bound: object): object | undefined {
  if (isView(bound)) return bound.texture
  if ('buffer' in bound) return bound.buffer as object
  return 'usage' in bound ? bound : undefined
}
/** What a group binds, and what of it its layout lets a program write. */
function boundBy(group: GPUBindGroupDescriptor, work: Work) {
  const kinds = (group.layout as Partial<GPUBindGroupLayoutDescriptor> | undefined)?.entries
  const writable = new Set(
    [...(kinds ?? [])]
      .filter((kind) =>
        kind.storageTexture
          ? kind.storageTexture.access !== 'read-only'
          : kind.buffer?.type === 'storage',
      )
      .map(({ binding }) => binding),
  )
  for (const { binding, resource } of group.entries) {
    const held = resourceOf(resource as object)
    if (!held) continue
    work.reads.add(held)
    if (!kinds || writable.has(binding)) work.writes.add(held)
  }
}

/** `held` in words that are the same in two plays: resources by label and shape, never by the order
 *  or the session that made them; a pipeline by its name of `names`. */
const sayer = (names: WeakMap<object, string>) => {
  const say = (held: unknown): string => {
    if (typeof held !== 'object' || held === null) return String(held)
    if (names.has(held)) return `<${names.get(held)}>`
    if (ArrayBuffer.isView(held)) return `[${[...(held as Uint32Array)]}]`
    if (Array.isArray(held)) return `[${held.map(say)}]`
    if (isView(held)) return `${say(held.texture)} ${JSON.stringify(held)}`
    const { label, format, usage, width, height, depthOrArrayLayers } = held as FakeTexture
    if (usage !== undefined)
      return format ? `${label} ${format} ${width}x${height}x${depthOrArrayLayers}` : `${label}`
    if ('vertex' in held) return `<${label}>`
    const members = Object.entries(held).filter(
      ([key]) => key !== 'layout' && key !== 'timestampWrites',
    )
    return `{${members.map(([key, value]) => `${key}: ${say(value)}`).join()}}`
  }
  return say
}
type Say = ReturnType<typeof sayer>

const work = (said: string): Work => ({
  said: said.replaceAll(/@t3d:\d+/g, '@t3d'),
  reads: new Set(),
  writes: new Set(),
})

/** A copy, a clear or a write, `from` one resource or none `to` another. */
function moved(say: Say, kind: string, from: unknown, to: unknown, rest: unknown) {
  const one = work(`${kind} ${say(from)} to ${say(to)} ${say(rest)}`)
  for (const [side, held] of [
    [one.reads, from],
    [one.writes, to],
  ] as const) {
    const { buffer, texture } = (held ?? {}) as { buffer?: object; texture?: object }
    const resource = buffer ?? texture ?? (held as object | undefined)
    if (resource) side.add(resource)
  }
  return one
}

/** Takes what a pass's commands bind: the groups in place, the buffers a draw or a dispatch reads. */
function taken(one: Work, args: readonly unknown[]) {
  for (const held of args)
    if (held && typeof held === 'object')
      if (Array.isArray((held as GPUBindGroupDescriptor).entries))
        boundBy(held as GPUBindGroupDescriptor, one)
      else if ('usage' in held) one.reads.add(held)
}

/** A render pass is one piece: each of its draws writes its attachments. */
function rendered(say: Say, { label, colors, depth, commands }: FakePass) {
  const drawn = (commands as Command[]).filter(([name]) => name !== 'executeBundles')
  const one = work(
    [
      `render ${label} ${say(colors)} ${say(depth)}`,
      ...drawn.map(([name, args]) => `${name} ${args.map(say)}`),
    ].join('\n'),
  )
  for (const [, args] of drawn) taken(one, args)
  for (const target of [...colors, depth] as (GPURenderPassColorAttachment | undefined)[])
    for (const held of [target?.view, target?.resolveTarget])
      if (held) one.writes.add((held as unknown as View).texture)
  return [one]
}

/** A compute pass is a piece a dispatch, with the program and the groups it runs over. */
function computed(say: Say, { label, commands }: { label?: string; commands: Command[] }) {
  let program: unknown
  const groups: unknown[][] = []
  return commands.flatMap(([name, args]) => {
    if (name === 'setPipeline') program = args[0]
    if (name === 'setBindGroup') groups[args[0] as number] = args
    if (!name.startsWith('dispatch')) return []
    const one = work(`compute ${label} ${say(program)} ${groups.map(say)} ${name} ${args.map(say)}`)
    taken(one, [...groups.flat(), ...args])
    return [one]
  })
}

/** Reads `gpu`'s records from now on: each call, the work of the frame since the last one. `names`,
 *  the pipelines' names. */
export function workOf(gpu: Gpu, names: WeakMap<object, string>) {
  const say = sayer(names)
  const move = (...given: [string, unknown, unknown, unknown]) => [moved(say, ...given)]
  const read = {
    passes: (pass: FakePass) => rendered(say, pass),
    computePasses: (pass: Parameters<typeof computed>[1]) => computed(say, pass),
    copies: ({ from, to, ...rest }: Gpu['copies'][number]) => move('copy', from, to, rest),
    textureCopies: ({ from, to, size }: Gpu['textureCopies'][number]) =>
      move('copy', from, to, size),
    textureBufferCopies: ({ source, destination, size }: Gpu['textureBufferCopies'][number]) =>
      move('copy', source, destination, size),
    clears: ({ buffer, ...rest }: Gpu['clears'][number]) => move('clear', undefined, buffer, rest),
    writes: ({ buffer, offset, data }: Gpu['writes'][number]) =>
      move('write', undefined, buffer, `${offset} ${hash(data)}`),
    textureWrites: ({ destination, size, data }: Gpu['textureWrites'][number]) =>
      move('write', undefined, destination, `${say(size)} ${hash(data)}`),
  }
  const lists = Object.keys(read) as (keyof typeof read)[]
  const from = lists.map((list) => gpu[list].length)
  return () =>
    lists.flatMap((list, k) => {
      const since = gpu[list].slice(from[k]) as never[]
      from[k] = gpu[list].length
      return since.flatMap(read[list] as (one: never) => Work[])
    })
}

/** What of `frames`' work reaches the canvas or the engine, frame by frame, in words: a piece that writes
 *  nothing any such piece reads, in any of these frames, moves no image of theirs. */
export function reachingImage(frames: readonly Work[][]) {
  const all = frames.flat(),
    reached = new Set<object>(),
    live = new Set<Work>()
  for (let before = -1; live.size > before;) {
    before = live.size
    for (const one of all)
      if (!live.has(one) && [...one.writes].some((held) => leaves(held) || reached.has(held))) {
        live.add(one)
        for (const held of one.reads) reached.add(held)
      }
  }
  return frames.map((frame) => frame.filter((one) => live.has(one)).map(({ said }) => said))
}
