// The fake device and the inputs the records of the translucent surfaces' own shadow are published against.
import assert from 'node:assert/strict'
import type { ObjectShadowAtlasRead } from '../../gpu/core/objectShadowRead.ts'
import { publishObjectShadowRead } from './objectShadowSelf.ts'
import { turns } from '../../../../../tests/kit/turns.ts'

/** The light profiles' texture the tests fold: one object, so that a copy of it is told from a new texture. */
export const PROFILES = {}

interface Written {
  rows: number
  words: Uint32Array
}

/** The packed tables the device of `s` (`setup`) was asked to make. */
export const tablesMade = (s: { created: unknown[] }) =>
  (s.created as { label?: string }[]).filter(({ label }) => label?.endsWith('packed table'))

export function setup(
  read: ObjectShadowAtlasRead,
  subjects: number,
  more: { maxBufferSize?: number; pop?: () => Promise<unknown> } = {},
) {
  const written: Written[] = []
  const created: { size: number[] }[] = []
  const copies: string[] = []
  const submits: number[] = []
  const device = {
    createTexture: (d: { size: number[] }) => {
      created.push(d)
      return { createView: () => ({}), destroy() {} }
    },
    createBuffer: (d: { size: number }) => ({ size: d.size, destroy() {} }),
    limits: {
      maxTextureDimension2D: 8192,
      maxTextureArrayLayers: 256,
      maxBufferSize: more.maxBufferSize ?? 2 ** 28,
    },
    pushErrorScope: () => {},
    popErrorScope: more.pop ?? (() => Promise.resolve(null)),
    createCommandEncoder: () => ({ ...encoder, finish: () => ({}) }),
    queue: {
      submit: () => submits.push(1),
      writeTexture: (_t: unknown, data: Uint32Array, _layout: unknown, size: number[]) =>
        written.push({ rows: size[1]!, words: data.slice(0) }),
    },
  } as unknown as GPUDevice
  const encoder = {
    copyTextureToBuffer: (_s: unknown, d: { offset: number }) => copies.push(`out ${d.offset}`),
    copyBufferToTexture: (_s: unknown, d: { origin: { y: number } }) =>
      copies.push(`in ${d.origin.y}`),
  } as unknown as GPUCommandEncoder
  const diagnostics: unknown[][] = []
  // A session's settings, as every runtime holds them: the defaults, under which the lights take a shadow (`shadowsOn`).
  const rt = {
    context: {},
    gpu: {},
    run: { frame: 1 },
    vis: { blendPipelines: { objectShadowRead: read } },
    diag: { engineDiagnostic: (...args: unknown[]) => diagnostics.push(args) },
  } as never
  const projection = {
    directional: true,
    resolutionX: 6,
    resolutionY: 4,
    border: 2,
    invMaxSubjectDepth: 1,
    translatedWorldToClipInner: new Float64Array(16).fill(1),
    preShadowTranslation: [0, 0, 0],
    shadowBounds: { minX: 0, minY: 0, maxX: 1, maxY: 1 },
  }
  const frame = {
    subjects: Array.from({ length: subjects }, (_, k) => ({
      lightId: 1,
      place: k,
      fade: 1,
      projection,
    })),
    suns: new Map([[1, { direction: [0, -1, 0], slot: 0 }]]),
    atlases: {
      slots: Array.from({ length: subjects }, () => ({ atlas: 0, x: 3, y: 5 })),
      atlases: [{ side: 64, layer: 0 }],
      texture: {},
      array: {},
    },
  } as never
  return { written, created, copies, submits, diagnostics, device, encoder, rt, frame }
}

export type Setup = ReturnType<typeof setup>

/** The fixture's runtime given a scene of one root whose blended surface asks its shadow, and casts where `casting` says
 *  (`objectShadowCastersOf`), under the session's settings `context`. */
export function castingScene(s: Setup, casting: boolean, context: Record<string, unknown> = {}) {
  const node = { castShadow: casting, castsShadowMaps: true }
  Object.assign(s.rt as object, {
    context,
    blendState: {
      blendGpu: [{ drawSource: { node }, surface: { transparentShadow: true, transparent: true } }],
    },
    layout: {
      selectionRoots: [{ pages: [{ drawSource: { node } }], localBox: [0, 0, 0, 1, 1, 1] }],
    },
  })
}
export const nextFrame = (s: Setup) =>
  ((s.rt as unknown as { run: { frame: number } }).run.frame += 1)
export const settle = () => turns(1)

/** The table is made aside, never used before the device grants it: asked once, the grant let to settle, the next image adopts it. */
export async function adopt(s: Setup, items: ReturnType<typeof input>) {
  assert.equal(publishObjectShadowRead(s.rt, s.device, s.encoder, s.frame, items), false)
  await settle()
  nextFrame(s)
}

export const input = (count: number, per: (i: number) => number) => ({
  casting: Uint32Array.from({ length: count }, (_, i) => i + 1),
  count,
  materialRank: per,
  materialWords: new Float32Array(64 * 12),
})
