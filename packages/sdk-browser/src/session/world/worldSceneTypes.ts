import type { AnimationOptions } from '../../../../sdk-core/src/contracts/animationOptions.ts'
import type { FoliageOptions } from '../../../../sdk-core/src/contracts/foliageOptions.ts'
import type { MarksOptions } from '../../../../sdk-core/src/contracts/marksOptions.ts'
import type { VehicleSoundsOptions } from '../../../../sdk-core/src/contracts/vehicleSoundsOptions.ts'
import type { WindOptions } from '../../../../sdk-core/src/contracts/windOptions.ts'
import type { LoadingOptions } from '../../../../sdk-core/src/contracts/loadingOptions.ts'
import type { CutOptions } from '../../../../sdk-core/src/contracts/cutOptions.ts'
import type { DynamicResolutionOptions } from '../../../../sdk-core/src/contracts/dynamicResolutionOptions.ts'
import type {
  HlodWarmupOptions,
  WorldStreamingOptions,
} from '../../../../sdk-core/src/contracts/worldStreamingOptions.ts'
import type { FamilyValues } from '../../../../sdk-core/src/runtime/settingFamilies.ts'

/** The world's scene settings by rule (`SETTING_FAMILIES`): the streaming of a partitioned scene's cells and the HLOD warm-up, the cut and the animation; each read as its fields resolved over the
 *  page and the quality preset, and written as the page's settings the options name. */
export interface WorldSceneSettings {
  /** How the view streams a partitioned scene's cells (`worldStreaming…`) and the warm-up an
   *  HLOD switch waits on (`hlodWarmup…`), each setting by its field
   *  (`WorldOptions`), resolved over the page and the quality preset. Written, the settings
   *  named apply from the next frame over the preset — one `null` gives it back to it, one left
   *  out stays —; one a setting does not take is refused. */
  get worldStreaming(): FamilyValues<'worldStreaming'>
  set worldStreaming(options: WorldStreamingOptions & HlodWarmupOptions)
  /** The cut's occlusion in two passes, its culls and how an upscaled image's level of detail
   *  follows the display, each setting by its field (`WorldOptions`), resolved over the page and
   *  the quality preset. Written, the settings named apply from the next frame over the preset —
   *  one `null` gives it back to it, one left out stays —; one a setting does not take is
   *  refused. */
  get cut(): FamilyValues<'cut'>
  set cut(options: CutOptions)
  /** The dynamic resolution's settings, each by its field (`WorldOptions`), resolved over the
   *  page and the quality preset: the GPU time budget the render scale (where it is `'auto'`)
   *  and the cut's edge scale are fitted to (`dynamicResolutionFrameTimeBudgetMs`, the frame
   *  cap's interval by default), the headrooms, the history kept and its weights, the change
   *  period and threshold, how far a rise goes, the frames over budget that end a history, the
   *  most the scale may be while throttled, and whether the CPU time of a frame excuses it.
   *  Written, the settings named apply from the next GPU time over the preset — one `null`
   *  gives it back to it, one left out stays —; one a setting does not take is refused. */
  get dynamicResolution(): FamilyValues<'dynamicResolution'>
  set dynamicResolution(options: DynamicResolutionOptions)
  /** The screen size under which an instanced skinned object is drawn in its rest pose and how
   *  the scene's animation banks play their tracks, each setting by its field (`WorldOptions`),
   *  resolved over the page and the quality preset. Written, the settings named apply from the
   *  next frame over the preset — one `null` gives it back to it, one left out stays —; one a
   *  setting does not take is refused. */
  get animation(): FamilyValues<'animation'>
  set animation(options: AnimationOptions)
  /** The foliage's density: the share of the copies of
   *  a model's instances that scale with it drawn (`foliageDensityScale`) and the scale of a
   *  terrain's grass's density (`grassDensityScale`), each setting by its field (`WorldOptions`),
   *  resolved over the page and the quality preset. Written, the settings named apply from the
   *  next frame over the preset — one `null` gives it back to it, one left out stays —; one a
   *  setting does not take is refused. */
  get foliage(): FamilyValues<'foliage'>
  set foliage(options: FoliageOptions)
  /** The tyre marks the world's vehicles leave (the marks module): the nodes the ring holds
   *  (`marksCapacity`), how long a node is drawn and fades (`marksLifetime`, `marksFadeTime`), the
   *  rubber's colour, roughness and most cover (`marksRubberColor`, `marksRubberRoughness`,
   *  `marksMaxOpacity`), the surfaces that take a mark (`marksThickness`, `marksMaxSurfaceAngle`)
   *  and how a strip is cut into nodes (`marksSegmentLength`, `marksTurnAngle`), each setting by its
   *  field (`WorldOptions`), resolved over the page. Written, the settings named apply from the
   *  next frame — one `null` gives it back to its default, one left out stays —; one a setting does
   *  not take is refused. `world.clearMarks()` lets every mark go. */
  get marks(): FamilyValues<'marks'>
  set marks(options: MarksOptions)
  /** The sounds the world's vehicles make (the vehicle sounds module): the level of their engines,
   *  tyres and knocks apart (`vehicleSoundsEngineVolume`, `vehicleSoundsTyreVolume`,
   *  `vehicleSoundsImpactVolume`) — the level of all of them is their mix class's,
   *  `world.listener.mixClass('vehicle', …)` —, the
   *  speed changes a knock is heard from and at full (`vehicleSoundsImpactMinSpeed`,
   *  `vehicleSoundsImpactFullSpeed`), the metres a vehicle is heard over (`vehicleSoundsDistance`)
   *  and their Doppler effect (`vehicleSoundsDoppler`), each setting by its field
   *  (`WorldOptions`), resolved over the page. Written, the settings named apply from the next
   *  physics tick — one `null` gives it back to its default, one left out stays —; one a setting
   *  does not take is refused. A vehicle's own are `vehicle.set({ sound })`. */
  get vehicleSounds(): FamilyValues<'vehicleSounds'>
  set vehicleSounds(options: VehicleSoundsOptions)
  /** The world's wind, read by what it moves: the degrees on the ground it blows toward from +X
   *  toward +Z (`windDirection`), its speed between gusts (`windSpeed`), how much a gust adds to
   *  it and how many come a second (`windGustStrength`, `windGustFrequency`) and the metres across
   *  its swirls (`windScale`), each setting by its field (`WorldOptions`), resolved over the page.
   *  Its gusts and swirls advance by the world's clock. Written, the settings named apply from the
   *  next frame — one `null` gives it back to its default, one left out stays —; one a setting
   *  does not take is refused. */
  get wind(): FamilyValues<'wind'>
  set wind(options: WindOptions)
  /** How the world shows what is still loading: whether its first image waits for the view ahead
   *  (`loadingVeil`), whether what arrives comes in through a dither (`loadingDither`) and whether
   *  the far world not loaded yet stands in a mist that draws back (`loadingMist`), each setting by
   *  its field (`WorldOptions`), resolved over the page. Each acts while the world loads alone:
   *  loaded, the image is the page's own. Written, the settings named apply from the next frame —
   *  one `null` gives it back to its default, one left out stays —; one a setting does not take
   *  is refused. */
  get loading(): FamilyValues<'loading'>
  set loading(options: LoadingOptions)
}
