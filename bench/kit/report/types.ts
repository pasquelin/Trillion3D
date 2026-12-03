/** The report file is the boundary: `assertReport` checks it, these shapes describe what it holds. */
import type { RunStatus } from './contract.ts'
import type { REPORT_VERSION } from './contract.ts'

interface ReportRun {
  id: string
  name: string
  scene: string | null
  source: string | null
  status: RunStatus
  startedAt: string | null
  finishedAt: string | null
  commit: string | null
}

interface ReportMachineProvenance {
  id?: string
  cpu?: string
}

interface ReportProvenance {
  machine?: ReportMachineProvenance
  browser?: string
  displayCapHz?: number
}

interface ReportCanvas {
  width: number
  height: number
  dpr?: number
}

interface TimingStat {
  p50: number
  p95: number
  mean?: number
  p99?: number
  max?: number
}

/** What a record's data may hold: the measure's own fields, copied as they are (`publicData`,
 *  `../../runner/report/export.ts`); those named here are typed. */
interface ReportRecordData {
  gpuFrameMs?: TimingStat
  cpuFrameMs?: TimingStat
  imageSyncMs?: TimingStat | null
}

interface ReportRecord {
  id: string
  runId: string
  scene: string
  sceneNote: string | null
  view: string
  quality: number
  engine: string
  commit: string | null
  pathVersion: number | null
  assetKey: string | null
  buildHash: string | null
  variant: string | null
  provenance: ReportProvenance | null
  pose: unknown
  canvas: ReportCanvas | null
  settings: Record<string, unknown>
  errors: boolean
  gpuMethod: string | null
  witness: { pixels: number; total: number } | null
  difference: { pixels: number; total: number } | null
  differencePair: string | null
  identicalCut: boolean | null
  data: ReportRecordData
  image: string | null
}

export interface Report {
  formatVersion: typeof REPORT_VERSION
  id: string
  runs: ReportRun[]
  records: ReportRecord[]
}
