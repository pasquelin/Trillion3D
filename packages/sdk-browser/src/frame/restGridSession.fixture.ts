// THE REST GRID'S WRITERS: the session's own APIs over the grid's engine, made as a session makes
// them (`../api/api.ts`), so that each row writes as a page writes — `world.setLight`,
// `world.setMaterial`, `world.resize`, a family's setter — and the engine is told what the session
// tells it, never refreshed beside the write by the grid itself.
import type { ViewCamera } from '../camera/world.ts'
import type { Engine, EngineContext } from '../session/engine/types.ts'
import type { MeasuredWorldOptions } from '../session/options.ts'
import { createExplorerLightApi } from '../api/lightApi.ts'
import { createExplorerMaterialApi } from '../api/materialApi.ts'
import { cubeCapturesWanted } from '../modules/cubeCaptures/engine.ts'
import { createExplorerCubeCaptureApi } from '../api/cubeCaptureApi.ts'
import { createExplorerRuleApi } from '../api/ruleApi.ts'
import { createExplorerViewportApi } from '../api/viewportApi.ts'
import { engineReads } from './schedule/sessionReads.ts'
import { setterOf } from '../../../sdk-core/src/runtime/settingFamilies.ts'

/** The session's writers over `engine` and `context`, its main camera `camera` drawn over `canvas`
 *  at one canvas pixel a CSS pixel: its reads of images, its lights and its moves by name, its
 *  materials, its cube captures, its canvas's size, its settings. */
export function sessionApis(
  engine: Engine,
  context: EngineContext,
  camera: ViewCamera,
  canvas: HTMLCanvasElement,
) {
  const check = () => {}
  return {
    reads: engineReads(engine, check, camera),
    lights: createExplorerLightApi({ check, store: context.sceneLights, imported: [], engine }),
    materials: createExplorerMaterialApi({ check, draws: context.draws, engine }),
    captures: createExplorerCubeCaptureApi({
      ...{ check, store: context.sceneCubeCapture, engine },
      wanted: () => cubeCapturesWanted(context),
    }),
    viewport: createExplorerViewportApi({
      ...{ check, engine, camera, canvas, viewport: context.viewport! },
      options: { pixelRatio: 1 } as MeasuredWorldOptions,
    }),
    rules: createExplorerRuleApi({ check, context, engine }),
  }
}

/** The session's rule API's members, by name: a family's setter takes the field and the value, a
 *  named family's own setter (`setSoftwareRaster`, …) the value alone. */
type RuleSetters = Record<string, ((...written: unknown[]) => void) | undefined>

/** The writer of `family`.`field` a page calls, from the session's rule API (`rules`): its family's
 *  setter (`set` and the family's name, which refuses a setting decided at the open), else, for a
 *  named family, the setting's own (`set` and its field). */
export function settingSetter(
  rules: ReturnType<typeof sessionApis>['rules'],
  family: string,
  field: string,
) {
  const api = rules as unknown as RuleSetters
  const familySetter = api[setterOf(family)],
    own = api[setterOf(field)]
  if (familySetter) return (value: unknown) => familySetter(field, value)
  if (!own) throw new Error(`the session has no setter of ${family}.${field}`)
  return (value: unknown) => own(value)
}
