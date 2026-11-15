// The rules of the views of the lit image on a surface, written once (`litViewWgsl.ts`): run as the shaders run them, and called by every
// pass that lights an opaque surface — the lit pixel's statements, a closure past the first, the sampled lighting's closures, the shadows'
// view — rather than written again there.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import {
  BOUNCE_LIGHT_VIEW,
  INDIRECT_DIFFUSE_LIGHT_VIEW,
  lightViewCode,
} from '../../visibility/shader/shadeMode.ts'
import { litPassShaders } from '../../gpu/core/shaderTexts.fixture.ts'
import { SAMPLED_CLOSURE_WGSL } from '../../modules/sampledLights/closurePickWgsl.ts'
import { LIGHTING_ONLY_BRIGHTNESS, LIT_VIEW, LIT_VIEW_WGSL } from './litViewWgsl.ts'

type Rules = {
  litViewSurface: (code: number, rgb: number[], metal: number) => number[]
  litViewSpecular: (code: number, specular: number) => number
  litViewVisibility: (seen: number[]) => number[]
}
const rules = shaderRun<Rules>(
  LIT_VIEW_WGSL.text,
  ['litViewSurface', 'litViewSpecular', 'litViewVisibility'],
  {},
)

/** Every code a view of the lit image carries, the lit image's zero among them. */
const CODES = [0, 1, 2, 3, 4, 5]

test('the codes are the views’ own: the table of the lit views names them', () => {
  assert.deepEqual(LIT_VIEW, {
    reflections: lightViewCode('reflections'),
    shadows: lightViewCode('shadows'),
    lighting: lightViewCode('lighting'),
    bounce: BOUNCE_LIGHT_VIEW,
    indirectDiffuse: INDIRECT_DIFFUSE_LIGHT_VIEW,
  })
  assert.deepEqual(Object.values(LIT_VIEW), [1, 2, 3, 4, 5])
  assert.equal(LIGHTING_ONLY_BRIGHTNESS, '0.3')
})

test('the lighting view lights every surface as a grey of no metal and no specular; every other view as itself, bit for bit', () => {
  const colour = [0.9, 0.5, 0.1]
  for (const code of CODES) {
    const lit = code === LIT_VIEW.lighting
    assert.deepEqual(
      rules.litViewSurface(code, colour, 1),
      lit ? [0.3, 0.3, 0.3, 0] : [...colour, 1],
      `surface ${code}`,
    )
    assert.deepEqual(
      rules.litViewSurface(code, colour, 0.25),
      lit ? [0.3, 0.3, 0.3, 0] : [...colour, 0.25],
    )
    assert.equal(rules.litViewSpecular(code, 0.73), lit ? 0 : 0.73, `specular ${code}`)
  }
})

test('the shadows’ view shows the share of the shadowed lights’ light the shadows let through, white where none reaches', () => {
  assert.deepEqual(rules.litViewVisibility([2, 4, 0]), [0.5, 0.5, 0.5])
  assert.deepEqual(rules.litViewVisibility([0, 3, 0]), [0, 0, 0])
  assert.deepEqual(rules.litViewVisibility([0, 0, 0]), [1, 1, 1])
})

test('a pixel’s lobes take the surface the view lights for their base: under the lighting view a coat over a metal tints nothing', () => {
  for (const bounce of [false, true]) {
    const lobed = litPassShaders(bounce, { lobeless: false })
    for (const pass of ['sun', 'local', 'indirect'] as const) {
      const text = lobed[pass]
      const viewed = text.indexOf('let viewedSurface=litViewSurface(lightView,base.rgb,base.a);')
      const based = text.indexOf(
        'readLobes(coord,N,V,normal.a);setLobeBase(base.rgb,base.a,normal.a);',
      )
      assert.ok(viewed > 0 && based > viewed, `${pass}, bounce ${bounce}`)
    }
  }
})

test('the opaque passes call the rules, written nowhere else', () => {
  for (const bounce of [false, true])
    for (const lobeless of [true, false]) {
      const passes = litPassShaders(bounce, { lobeless })
      for (const pass of ['sun', 'local', 'indirect'] as const) {
        const text = passes[pass]
        assert.match(
          text,
          /let viewedSurface=litViewSurface\(lightView,base\.rgb,base\.a\);\n base\.a=viewedSurface\.w;surfaceSpecular=litViewSpecular\(lightView,surfaceSpecular\);\n let albedo=viewedSurface\.rgb;/,
          pass,
        )
        assert.match(text, /fn litViewSurface\(code:u32,rgb:vec3f,metal:f32\)->vec4f\{/, pass)
        assert.doesNotMatch(text, /lightView==3u/, pass)
      }
    }
  // The shadows' view of the local lights' pass of the class that holds the models.
  const local = litPassShaders(false, { lobeless: true }).local
  assert.match(local, /@fragment fn visibilityMain\(/)
  assert.match(local, /return vec4f\(litViewVisibility\(seen\),0\.0\);/)
  // The ratio is written once in the program: the rule's own declaration.
  assert.equal(local.split('seen.x/seen.y').length - 1, 1)
  assert.match(
    local,
    /fn litViewVisibility\(seen:vec3f\)->vec3f\{return vec3f\(select\(1\.0,seen\.x\/seen\.y,seen\.y>0\.0\)\);\}/,
  )
  // A closure past the first, in the lit passes and in the sampled lighting.
  const closures = litPassShaders(false, { lobeless: false, closures: true }).sun
  assert.match(
    closures,
    /let viewedSurface=litViewSurface\(lightView,base\.rgb,base\.a\);\n {3}base\.a=viewedSurface\.w;\n {3}let albedo=viewedSurface\.rgb;/,
  )
  assert.doesNotMatch(closures, /lightView==3u/)
  const sampled = SAMPLED_CLOSURE_WGSL.text
  assert.match(sampled, /litViewSpecular\(u32\(view\.views\.x\),specularOfFlags\(/)
  assert.match(sampled, /litViewSurface\(u32\(view\.views\.x\),base\.rgb,base\.a\)/)
  assert.doesNotMatch(sampled, /views\.x\)==3u/)
})
