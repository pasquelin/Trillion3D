// The path tracer's BSDF, run in JavaScript from the shipped text: a surface of a diffuse lobe under a GGX lobe.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  hemisphere,
  material,
  surface,
  type Vec3,
  type Surface,
  type Bsdf,
} from './materialWgsl.fixture.ts'

test('a diffuse surface sends back its colour: the weight is the albedo and the density the cosine’s', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const s = surface(0.5, 0, 0.5)
  const b = ptPrepareBsdf(s, [0, 0, 1])
  assert.equal(b.diffuseProb, 1)
  const l: Vec3 = [0, 0.6, 0.8]
  const e = ptEvalMaterial(s, b, l, [1, 1])
  assert.ok(Math.abs(e.weight[0] - 0.5) < 1e-6)
  assert.ok(Math.abs(e.pdf - 0.8 / Math.PI) < 1e-6)
})

test('where the vertex normal leans away from the shading normal, the diffuse lobe is softened toward the terminator and not elsewhere', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const flat = surface(0.5, 0, 0.5)
  const leaning: Surface = { ...flat, vertexNormal: [Math.sin(0.6), 0, Math.cos(0.6)] }
  const b = ptPrepareBsdf(flat, [0, 0, 1])
  const toward: Vec3 = [Math.sin(1.2), 0, Math.cos(1.2)]
  const away: Vec3 = [-Math.sin(1.2), 0, Math.cos(1.2)]
  const near = ptEvalMaterial(leaning, b, toward, [1, 1])
  const far = ptEvalMaterial(leaning, b, away, [1, 1])
  const plain = ptEvalMaterial(flat, b, toward, [1, 1])
  assert.ok(Math.abs(plain.weight[0] - 0.5) < 1e-6)
  assert.ok(far.weight[0] < near.weight[0] && near.weight[0] <= 0.5 + 1e-6)
  assert.equal(far.weight[0], 0)
})

test('a light’s share of the diffuse lobe scales it', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const s = surface(0.5, 0, 0.5)
  const b = ptPrepareBsdf(s, [0, 0, 1])
  assert.ok(Math.abs(ptEvalMaterial(s, b, [0, 0.6, 0.8], [0.5, 1]).weight[0] - 0.25) < 1e-6)
  assert.equal(ptEvalMaterial(s, b, [0, 0.6, 0.8], [0, 1]).weight[0], 0)
})

test('a smooth mirror-like metal keeps (about) all it receives, a rough one too: the lobes, with the energy restored, integrate to one', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  for (const roughness of [0.3, 0.6, 0.9]) {
    const s = surface(0, 1, roughness)
    const b = ptPrepareBsdf(s, [0.0, 0.0, 1.0])
    const albedo = hemisphere((l) => {
      const e = ptEvalMaterial(s, b, l, [1, 1])
      return e.weight[0] * e.pdf
    })
    assert.ok(albedo > 0.85 && albedo < 1.05, `roughness ${roughness}: ${albedo}`)
  }
})

test('a surface never sends back more than it receives', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  for (const [diffuse, f0, roughness] of [
    [0.9, 0.04, 0.5],
    [1, 0.08, 0.2],
    [0.3, 0.5, 0.7],
  ] as const) {
    const s = surface(diffuse, f0, roughness)
    for (const v of [
      [0, 0, 1],
      [0.6, 0, 0.8],
      [0.9, 0, Math.sqrt(1 - 0.81)],
    ] as Vec3[]) {
      const b = ptPrepareBsdf(s, v)
      const albedo = hemisphere((l) => {
        const e = ptEvalMaterial(s, b, l, [1, 1])
        return e.weight[0] * e.pdf
      })
      assert.ok(albedo <= 1.02, `${diffuse} ${f0} ${roughness} ${v}: ${albedo}`)
    }
  }
})

test('a direction drawn from the surface has the density the evaluation gives it, and the mean of the weights drawn is the albedo the evaluation integrates to', () => {
  const { ptPrepareBsdf, ptEvalMaterial, ptSampleMaterial } = material()
  const s = surface(0.6, 0.04, 0.5)
  const b = ptPrepareBsdf(s, [0.3, 0.1, Math.sqrt(1 - 0.1)])
  const albedo = hemisphere((l) => {
    const e = ptEvalMaterial(s, b, l, [1, 1])
    return e.weight[0] * e.pdf
  })
  let total = 0
  const n = 48
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      for (const k of [0.2, 0.7]) {
        const sample = ptSampleMaterial(s, b, [(i + 0.5) / n, (j + 0.5) / n, k])
        if (sample.pdf > 0) {
          total += sample.weight[0]
          const evaluated = ptEvalMaterial(s, b, sample.direction, [1, 1])
          assert.ok(Math.abs(evaluated.pdf - sample.pdf) <= sample.pdf * 1e-3)
        }
      }
  const mean = total / (n * n * 2)
  assert.ok(Math.abs(mean - albedo) < 0.05 * albedo, `${mean} against ${albedo}`)
})

test('a cloth’s fuzz takes a share of the lobes by its colour, and the lobes under it keep what it leaves', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const bare = surface(0.5, 0.04, 0.5)
  const cloth = { ...bare, fuzz: 0.8, fuzzColor: [1, 1, 1] as Vec3 }
  const b = ptPrepareBsdf(cloth, [0, 0, 1])
  const fuzzProb = 1 - b.diffuseProb - b.specProb
  assert.ok(fuzzProb > 0.1 && fuzzProb < 1)
  const without = ptEvalMaterial(bare, ptPrepareBsdf(bare, [0, 0, 1]), [0, 0.6, 0.8], [1, 1])
  const with_ = ptEvalMaterial(cloth, b, [0, 0.6, 0.8], [1, 1])
  assert.ok(with_.weight[0] > 0 && with_.pdf > 0 && with_.weight[0] !== without.weight[0])
})

test('a cloth never sends back more than it receives, fuzz included', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const s = { ...surface(0.7, 0.04, 0.6), fuzz: 1, fuzzColor: [1, 1, 1] as Vec3 }
  for (const v of [
    [0, 0, 1],
    [0.6, 0, 0.8],
  ] as Vec3[]) {
    const b = ptPrepareBsdf(s, v)
    const albedo = hemisphere((l) => {
      const e = ptEvalMaterial(s, b, l, [1, 1])
      return e.weight[0] * e.pdf
    })
    assert.ok(albedo <= 1.05 && albedo > 0.5, `${v}: ${albedo}`)
  }
})

test('a surface picked among others carries the weight of the pick', () => {
  const { ptPrepareBsdf, ptEvalMaterial } = material()
  const s = { ...surface(0.5, 0, 0.5), selection: 2 }
  const b = ptPrepareBsdf(s, [0, 0, 1])
  assert.ok(Math.abs(ptEvalMaterial(s, b, [0, 0.6, 0.8], [1, 1]).weight[0] - 1) < 1e-6)
})

test('a two-sided leaf sends light through: the evaluation of the far side has the density the sample gives, and the transmitted share of the albedo is its colour', () => {
  const { ptPrepareBsdf, ptSampleMaterial, ptEvalMaterial } = material()
  const s = { ...surface(0.3, 0, 1), transmit: [0.5, 0.5, 0.5] as Vec3 }
  const b = ptPrepareBsdf(s, [0, 0, 1])
  assert.ok(Math.abs((b as Bsdf & { transmitProb: number }).transmitProb - 0.625) < 1e-6)
  let through = 0
  let front = 0
  const n = 48
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++)
      for (const k of [0.2, 0.7]) {
        const sample = ptSampleMaterial(s, b, [(i + 0.5) / n, (j + 0.5) / n, k])
        if (!(sample.pdf > 0)) continue
        const evaluated = ptEvalMaterial(s, b, sample.direction, [1, 1])
        assert.ok(
          Math.abs(evaluated.pdf - sample.pdf) <= sample.pdf * 1e-3,
          `${evaluated.pdf} ${sample.pdf}`,
        )
        if (sample.direction[2] < 0) through += sample.weight[0]
        else front += sample.weight[0]
      }
  assert.ok(Math.abs(through / (n * n * 2) - 0.5) < 0.03, String(through / (n * n * 2)))
  assert.ok(Math.abs(front / (n * n * 2) - 0.3) < 0.03, String(front / (n * n * 2)))
})
