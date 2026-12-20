import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { transmitWgsl } from './transmitWgsl.ts'

const text = wgslModule(transmitWgsl({}, true))

test("the thin layer's program covers, bends, masks, marks its responsiveness and absorbs through its volume by its own laws", () => {
  // the thin layer covers by what the material does not transmit, its metal and its roughness, at a coverage of one
  {
    assert.match(text, /var top=\(1\.0-cut\)\*layerCover\(t,metal,s\.rough\);/)
    assert.match(
      text,
      /fn layerCover\(transmission:f32,metal:f32,rough:f32\)->f32\{return max\(1\.0-clamp\(transmission,0\.0,1\.0\),max\(metal,clamp\(rough,0\.0,1\.0\)\)\);\}/,
    )
    assert.match(text, /var coverage=1\.0;/)
  }
  // the distortion bends by the index of refraction less one, at every incidence
  {
    assert.match(text, /let raw=viewNormal\*\(ior-1\.0\);/)
    const offset = text.slice(
      text.indexOf('fn distortionOffset'),
      text.indexOf('fn distortedScene'),
    )
    assert.ok(!/fresnel/i.test(offset))
  }
  // a masked material is clear where its base map reaches a third of alpha, and has no specular there
  {
    assert.match(text, /let masked=\(m\.model&\d+u\)!=0u;/)
    assert.match(text, /let cut=select\(0\.0,1\.0,masked&&k\.mapAlpha>=0\.333\);/)
    assert.match(text, /var tint=mix\(s\.rgb,vec3f\(1\.0\),cut\);/)
    assert.match(text, /if\(masked\)\{surfaceSpecular=1\.0-cut;\}/)
  }
  // a thin layer marks the responsiveness by an opacity of one, in the pass of its own
  {
    assert.match(
      text,
      /fn fsTransmitResponsive\(in:VSOut,@builtin\(front_facing\) front:bool\)->Marked/,
    )
    assert.match(
      text,
      /var opacity=1\.0;\s*if\(\(in\.ids\.y&\d+u\)!=0u\)\{opacity=blendDiagnosticOut\(in,layer\.s,deltas\)\.color\.a;\}/,
    )
    assert.ok(!/blendResponsive\(in,[ac]\)/.test(text))
  }
  // a layer with a volume absorbs down to the opaque scene behind it, read only by the stages that bind its depth
  {
    assert.match(text, /tint=tint\*exp2\(m\.attenuation\*min\(m\.thickness,behind\)\);/)
    assert.match(
      text,
      /if\(m\.thickness>0\.0&&any\(m\.attenuation!=vec3f\(0\.0\)\)\)\{behind=opaqueBehind\(in\.view,k\.s\.N\);\}/,
    )
    // The alpha holdout's stage binds no group but the blend's (`pipelines.ts`): it never reaches the depth.
    const holdout = text.slice(text.indexOf('fn fsTransmitHoldout'))
    const body = holdout.slice(0, holdout.indexOf('\n}\n'))
    assert.match(body, /thinLayerUnbound\(in,t\)/)
    assert.ok(!/thinLayer\(|opaqueBehind|hizOpaqueDepth/.test(body))
  }
})
