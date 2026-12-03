import { go, mo } from './summaryTextures.ts'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import type { BenchReport } from '../report/types.ts'
import { tableLines } from '../../core/table.ts'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'

const num = (v: number | null | undefined) => (typeof v === 'number' ? v : null)
/** Labels published in the summary: beyond them, the full reading is in `measure.json`. */
const PLUS_LOURDES = 8

/**
 * GPU memory per side and per view, read from the allocation registry the engine publishes: the
 * total is what it allocated and did not destroy, computed from each descriptor — WebGPU does not
 * publish occupied memory. The three named families come from the engine counters (computed texture
 * pool, allocated geometry and the requested reservoir, frame targets that follow resolution);
 * the rest is the difference. A side without a registry is "unmeasured", never zero. A reservoir
 * the engine could not hold as requested says why, in parentheses.
 */
export function memoire(report: BenchReport) {
  const body: string[][] = []
  const details: string[] = []
  for (const series of report.series)
    for (const [side, result] of Object.entries(series.sides)) {
      const m = result.metrics ?? {}
      const total = num(m.gpuAllocatedBytes)
      const atlas = num(m.texturePoolBytes),
        geometry = num(m.geometryAllocationBytes),
        cibles = num(m.gpuFrameTargetBytes)
      const reste = total === null ? null : total - (atlas ?? 0) - (geometry ?? 0) - (cibles ?? 0)
      body.push([
        `${series.view}`,
        `e${series.pixelError}`,
        side,
        `${go(total)}`,
        `${go(atlas)}`,
        `${go(geometry)} / ${mo(m.geometryPoolBytes)}${borne(m)}`,
        `${mo(cibles)}`,
        `${go(reste)}`,
      ])
      appendAll(details, plusLourdes(series, side, m))
    }
  return [
    ...tableLines(
      [
        'view',
        'threshold',
        'side',
        'total allocated',
        'texture pool',
        'geometry / pool',
        'frame targets',
        'rest',
      ],
      body,
    ),
    '',
    ...details,
  ]
}

const borne = (m: Partial<FrameMetrics>) => (m.geometryPoolClamp ? ` (${m.geometryPoolClamp})` : '')

/** The heaviest allocations of a side, by label, and the admission of an unknown format. */
function plusLourdes(
  series: BenchReport['series'][number],
  side: string,
  m: Partial<FrameMetrics>,
) {
  if (typeof m.gpuAllocatedBytes !== 'number') return []
  const inconnues = num(m.gpuAllocationsUnknownFormat)
  const parEtiquette = Object.entries(m.gpuAllocatedByLabel ?? {})
    .slice(0, PLUS_LOURDES)
    .map(([label, bytes]) => `${label} ${mo(bytes)}`)
    .join(', ')
  return [
    `- ${series.view} · e${series.pixelError} · ${side}, heaviest: ${parEtiquette || 'none'}` +
      (inconnues
        ? ` — ${inconnues} texture(s) of a format unknown to the registry, counted as zero: this total is not a proof`
        : ''),
  ]
}
