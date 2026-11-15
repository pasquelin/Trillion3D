// A hand-made device for the census's proofs: what the kit's device records of one lit pass reading the
// occlusion at binding 35 and one compute pass, built by hand, its census, and the same with one fact
// made otherwise — the differences found, and the parts whose digest moved. Read by
// `censusFacts.test.ts` and `censusFiles.test.ts`.
import {
  NO_MARKS,
  deviceFacts,
  liveOf,
  metricFacts,
  windowFacts,
  type CensusDevice,
} from './censusFacts.fixture.ts'
import { censusDifferences } from './censusDifferences.fixture.ts'
import { digestDifferences, digestOf } from './censusDigest.fixture.ts'

/** A texture as the kit's device makes one, its size read out. */
export const texture = (label: string) => ({
  label,
  format: 'r8unorm',
  width: 4,
  height: 4,
  depthOrArrayLayers: 1,
  mipLevelCount: 1,
})
/** A view of `of`, which holds its texture apart as the kit's views do. */
export const view = (of: object) => Object.defineProperty({}, 'texture', { value: of })
/** A shader module as the kit's device keeps one: its code. */
export const shader = (code: string) => ({
  label: 'shader',
  code,
  getCompilationInfo: async () => ({ messages: [] }),
})

/** A device that drew one lit pass reading the occlusion at binding 35, then one compute pass: what
 *  the kit's device records of it, by hand. */
export function handMade() {
  const occlusion = texture('occlusion'),
    standIn = texture('stand-in')
  const uniform = { label: 'view uniform', size: 16 }
  const groupLayout = {
    label: 'lit layout',
    entries: [
      { binding: 0, visibility: 2, buffer: {} },
      { binding: 35, visibility: 2, texture: { sampleType: 'float' } },
    ],
  }
  const pipelineLayout = { label: 'lit pipeline layout', bindGroupLayouts: [groupLayout] }
  return {
    commands: ['render lit', 'compute after'],
    passDescriptors: [{ label: 'lit' }, { label: 'after' }],
    dispatches: [{ pass: 1, entryPoint: 'afterMain' }],
    draws: [{ pass: 0, pipeline: { label: 'DIRECT' } }],
    writes: [{ buffer: uniform, offset: 0, data: Uint8Array.of(1, 2, 3, 4) }],
    textureWrites: [{ destination: { texture: occlusion }, data: Uint8Array.of(9) }],
    renderPipelines: [
      {
        label: 'DIRECT',
        layout: pipelineLayout,
        vertex: { module: shader('vertex'), entryPoint: 'vs' },
        fragment: {
          module: shader('fragment'),
          entryPoint: 'fs',
          targets: [{ format: 'rgba16float' }],
        },
      },
    ],
    computePipelines: [
      {
        label: 'after',
        layout: 'auto',
        compute: { module: shader('after'), entryPoint: 'afterMain' },
      },
    ],
    bindGroupLayouts: [groupLayout],
    pipelineLayouts: [pipelineLayout],
    bindGroups: [
      {
        label: 'lit group',
        entries: [
          { binding: 35, resource: view(occlusion) },
          { binding: 0, resource: { buffer: uniform } },
        ],
      },
    ],
    textures: [occlusion, standIn],
    buffers: [uniform],
    destroyed: [] as object[],
  }
}
export type HandMade = ReturnType<typeof handMade>

/** The metrics of the hand-made frame: times among them. */
export const METRICS = {
  frameVerdict: 'drawn',
  gpuFrameMs: 3.25,
  gpuFrameTargetBytes: 4096,
  ambientOcclusion: { method: 'disc', drawn: true, bytes: 64, why: null },
  gpuPassMs: { totalMs: 1, passes: [{ label: 'lit', gpuMs: 1 }] },
}

/** The census of a device and its metrics, as a session's holds them. */
export const censusOf = (device: CensusDevice, metrics: object = METRICS) => ({
  frames: [{ name: 'frame', ...windowFacts(device, NO_MARKS) }],
  ...deviceFacts(device),
  live: liveOf(device),
  metrics: metricFacts(metrics),
})

/** The hand-made census once `change` made one fact of its device otherwise, its metrics `metrics`. */
export function changedCensus(change: (device: HandMade) => void, metrics: object) {
  const changed = handMade()
  change(changed)
  return censusOf(changed, metrics)
}

/** The differences the census finds once `change` made one fact of the hand-made device otherwise,
 *  or its metrics are `metrics`: one text, a line each. */
export const differs = (change: (device: HandMade) => void, metrics: object = METRICS) =>
  censusDifferences(censusOf(handMade()), changedCensus(change, metrics)).join('\n')

/** The parts whose digest moved once `change` made one fact otherwise (`differs`): one text, a line
 *  each. */
export const moved = (change: (device: HandMade) => void, metrics: object = METRICS) =>
  digestDifferences(
    digestOf(censusOf(handMade())),
    digestOf(changedCensus(change, metrics)),
    'census',
  ).join('\n')
