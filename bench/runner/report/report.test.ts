import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { exportReport } from './export.ts'
import { assertReport } from '../../kit/report/contract.ts'
import { metricValue } from '../../kit/report/metrics.ts'

test('export preserves source numbers and original pixels without inventing provenance', () => {
  const root = mkdtempSync(join(tmpdir(), 'trillion3d-report-'))
  try {
    const source = join(root, 'source'),
      out = join(root, 'out')
    mkdirSync(join(source, 'mobile'), { recursive: true })
    const raw = {
      scene: 'scene',
      head: 'abc',
      finishedAt: '2026-09-20T00:00:00Z',
      errors: [],
      settings: {},
      series: [
        {
          view: 'street',
          pixelError: 1,
          sides: {
            after: { cpuFrameMs: { p50: 0, p95: 2 }, imageSyncMs: { p50: 9 }, png: 'a.png' },
            'after-aa': { cpuFrameMs: { p50: 99 } },
          },
        },
      ],
    }
    writeFileSync(join(source, 'mobile/measure.json'), JSON.stringify(raw))
    writeFileSync(join(source, 'mobile/a.png'), 'original-pixels')
    const report = exportReport(source, out, 'campaign')
    assert.equal(report.records.length, 1)
    const r = report.records[0]
    assert.equal(metricValue(r, 'cpu'), 0)
    assert.equal(metricValue(r, 'gpu'), null)
    assert.equal(metricValue(r, 'sync'), 9)
    assert.equal(r.provenance, null)
    if (!r.image) throw new Error('expected an image')
    assert.equal(readFileSync(join(out, r.image), 'utf8'), 'original-pixels')
    assert.throws(() => exportReport(source, out, 'campaign'), /already exists/)
    assert.throws(() => assertReport({ ...report, formatVersion: 2 }), /Unsupported/)
    assert.throws(
      () => assertReport({ ...report, records: [{ ...r, image: '../secret' }] }),
      /image path/,
    )
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
