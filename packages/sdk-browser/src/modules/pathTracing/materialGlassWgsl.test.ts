// The path tracer's BSDF on glass: both sides, energy kept, thin panes and coloured media.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hemisphere, material, surface, type Vec3, type Surface } from './materialWgsl.fixture.ts'

test('a glass sends the light that reaches it on both sides, a refraction moving the ray to the other side of the surface', () => {
  const { ptPrepareBsdf, ptSampleMaterial, ptEvalMaterial } = material()
  const s = { ...surface(0, 0.04, 0.3), glass: true }
  const b = ptPrepareBsdf(s, [0, 0, 1])
  let refracted = 0
  let reflected = 0
  const n = 32
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      for (const k of [0.01, 0.5, 0.9]) {
        const sample = ptSampleMaterial(s, b, [(i + 0.5) / n, (j + 0.5) / n, k])
        if (!(sample.pdf > 0)) continue
        const below = sample.direction[2] < 0
        if (below) refracted++
        else reflected++
        assert.equal(sample.scatter, below ? 3 : 2)
        const evaluated = ptEvalMaterial(s, b, sample.direction, [1, 1])
        assert.ok(
          Math.abs(evaluated.pdf - sample.pdf) <= sample.pdf * 2e-3,
          `${evaluated.pdf} ${sample.pdf}`,
        )
      }
  assert.ok(refracted > reflected && reflected > 0, `${refracted} ${reflected}`)
})

test('a glass keeps the light: what a smooth one reflects and refracts adds to about one', () => {
  const { ptPrepareBsdf, ptSampleMaterial } = material()
  const s = { ...surface(0, 0.04, 0.2), glass: true }
  const b = ptPrepareBsdf(s, [0, 0, 1])
  let total = 0
  const n = 64
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const sample = ptSampleMaterial(s, b, [
        (i + 0.5) / n,
        (j + 0.5) / n,
        ((i * 7 + j * 3) % 16) / 16 + 1 / 32,
      ])
      if (sample.pdf > 0) total += sample.weight[0]
    }
  assert.ok(Math.abs(total / (n * n) - 1) < 0.15, String(total / (n * n)))
})

test('a thin glass bends nothing: the light it transmits leaves along the side it came from, the densities of the evaluation and the sample agree and the weights keep the light of a clear pane', () => {
  const { ptPrepareBsdf, ptSampleMaterial, ptEvalMaterial } = material()
  const s = { ...surface(0, 0.04, 0.2), glass: true, thin: true }
  const v: Vec3 = [0.3, 0, Math.sqrt(1 - 0.09)]
  const b = ptPrepareBsdf(s, v)
  let total = 0
  let through = 0
  const n = 48
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      for (const k of [0.05, 0.4, 0.7, 0.95]) {
        const sample = ptSampleMaterial(s, b, [(i + 0.5) / n, (j + 0.5) / n, k])
        if (!(sample.pdf > 0)) continue
        total += sample.weight[0]
        if (sample.direction[2] < 0) {
          through += sample.weight[0]
          assert.equal(sample.scatter, 3)
        }
        const evaluated = ptEvalMaterial(s, b, sample.direction, [1, 1])
        assert.ok(
          Math.abs(evaluated.pdf - sample.pdf) <= sample.pdf * 2e-3,
          `${evaluated.pdf} ${sample.pdf}`,
        )
      }
  const all = total / (n * n * 4)
  assert.ok(all > 0.85 && all < 1.15, String(all))
  assert.ok(through / total > 0.8, String(through / total))
})

test('a thin glass of a coloured medium transmits less than a clear one, and its scatter lights the far side', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const clear = { ...surface(0.5, 0.04, 0.3), glass: true, thin: true }
  const dark = { ...clear, tint: [0.2, 0.2, 0.2] as Vec3 }
  const v: Vec3 = [0, 0, 1]
  const through = (s: Surface) =>
    hemisphere((l) => {
      const e = ptEvalMaterial(s, ptPrepareBsdf(s, v), [l[0], l[1], -l[2]], [1, 1])
      return e.weight[0] * e.pdf
    })
  assert.ok(through(dark) < through(clear), `${through(dark)} ${through(clear)}`)
  assert.ok(through(dark) > 0)
})
