# Dynamic resolution

Part of [Temporal antialiasing](../temporal-antialiasing.md).

Where the render scale is `'auto'` or `{ min, max }`, one heuristic fits it, and the cut's edge scale
(`cutEdgeScaleBudgetMs`), to a GPU time budget. From the last `dynamicResolutionHistorySize` GPU times,
newest first, each suggests the fraction whose time meets the target — `fraction · target / time`
for the cut's edge scale; for the render scale, on its cost model below, `fraction · √((target −
fixed) / (time − fixed))`, the proportional `fraction · √(target / time)` while no fixed part is
known —; they are weighed by `dynamicResolutionFrameWeightExponent` per frame back, cut after
`dynamicResolutionMaxOverBudgetFrames` frames in a row over budget, and the weighted mean is proposed.
Target: the budget less `dynamicResolutionHeadroomPercent`.

The render scale's cost model (`CostModel`, `frame/scale/dynamicResolution.ts`): a frame drawn at
fraction `s` takes `fixed + pixel · s²` of GPU time — a part no scale shortens (passes of a fixed
size, the cut, the shadows) and a part per pixel. The two are the least squares line of the GPU times
over the squared fractions, on sums where each time weighs 1/256 less at the next (nine
multiply-adds a time read back). They are told where the scales spread and the slope stands four
standard errors clear of the times' noise about the line (64 frames' worth at least), or where the
times sit on the line to the timer's grain — a cost all fixed, a slope of none, among them —; the
fixed part carries its standard error. A split told again replaces the one held where it is
measured as well or better or contradicts it by more than their errors: never frozen. Before any,
the proportional model (no fixed part). The part per pixel is the line's at the history's scales,
the fixed part held, where the sums span scales, else their pooled `(time − fixed) / s²`: a few
times' noise, carried through a small part per pixel, would move the scale many times over. The
noise is read off two times in a row at one scale (a microsecond at least, the timer's grain), which
a change of the load's level does not widen. The times contradict the model — their mean under the
fixed part, or the newest part per pixel parting from the line's by five standard errors (the load
changed) —: the split and its sums go, learnt again from the times to come. A failed step measures
the cost at two scales and teaches the split where none is told (`scaleAim.ts`). Where the fixed
part nears the target or passes it, fewer pixels buy no cadence: the scale keeps for its pixels the
time the headroom frees beyond the times' noise (two standard deviations), up to the budget less that
noise; where the fixed part alone is at or over that, no scale meets the budget and the scale goes to
its most.

The start-up hold: after a reset of the history — the first frames, another screen or refresh,
other bounds, another cap —, the scale is held at its first level for 32 GPU times or a second, the
first move is made as without a fixed part, and the level it moves to is held till the split is
told, four seconds at most, or till the load changes. That first move is how a fixed part is told
from a part per pixel, and a small part per pixel hides in the noise of a few frames: held, the two
levels are measured long enough, and the scale never hunts after. A scene too heavy at that moment
keeps its sharpness up to a second before it lowers. A regulator's read costs
`O(dynamicResolutionHistorySize)` (at most two passes over the history) plus a constant, and makes no
object.

A history all over the budget is forgotten and moves the render scale at once; else a change waits
`dynamicResolutionChangePeriod` GPU times, is none under `dynamicResolutionChangePercentThreshold`
percent unless it reaches a bound, and a rise goes `dynamicResolutionIncreaseAmortization` of the way.
Bounds: the page's `renderScale`. Absent, the scale is the display's default fraction
(`displayResolutionFraction`), held while its images fit 30 a second's interval; under it the
same heuristic fits the scale to that interval, from the fraction down to the floor of `'auto'`,
and gives it back as the cost falls (`RenderScaleBounds.guarded`, `frame/scale/scaleAim.ts`
`guardAim`), never where the world's clock is its own (a fixed time step, a reference). This pass's
history, at the display's size, reprojects through a change. The heuristic also runs where the page asks `'auto'` (from the controller's floor
to that default; `AUTO_RESOLUTION` in `world.quality.resolution`) or `{ min, max }` (a resolution
mode made dynamic: half its share to its share, the native mode 50 % to 100 %); the floor is the
lesser of 50 % and half the default's pixels (`autoFloor`: 39 % on 2880×1800, 35 % from 3840×2160
on, whose default is 50 %); `dynamicResolutionThrottlingMaxPercent` lowers the upper bound. A page's
bounds and fixed scales are kept within 33 % and 100 % (`MIN_RENDER_SCALE`, the coarsest resolution
mode's, `turbo`, a ninth of the display's pixels): every mode draws at its own share. The jitter cycle
grows with the ratio (`upscalePhases`: 73 phases at a third), so the resolve rebuilds it.

With no budget named (0, the default), the budget is the page's frame
cap interval — the display's refresh unless the page caps its frames — or the aim's, the slower
(`frame/scale/scaleAim.ts`). Where the scale sits at its floor and the pace's frames still ask more
refreshes, the aim is the pace's cadence, never slower than the one that shows 30 images a second
(4 at 120 Hz, 2 at 60, 4 at 144, 5 at 165). Where the cost model says a fixed part leaves no scale
meeting the aim's target and the floor's frame is shown slower — its cost and the pace's 1 ms
margin past the interval by more than a frame's noise —, the aim is the cadence it is shown at, at
once, and the scale fills it: it does not sink to its floor for a cadence it cannot buy. A fixed
part within four of its errors of what the aim's interval leaves free of the noise eats that
cadence too: the aim is the next one, filled at the most. Never slower than 30 a second
where the model says the floor holds that cadence. Faster, the aim follows the pace's own cadence
where the model with a fixed part says the scale meets it at its floor at the lowest — never the
cadence a failed step leaves the pace at —, or takes a step from the scale it holds: the pace held
a whole window, the model says the scale its fit would choose for the next faster cadence is within
the bounds, and the pace's costs brought to that scale fit it with the law's margin (at the cap's own
cadence, which runs unpaced, the fit alone); the scale then goes no lower than that scale. A window
on, the step is judged on the GPU times of the window's second half: held where their mean fits the
faster budget and the fit found its scale above the floor or met the target there within the mean's
noise; else the aim back. A step that failed is not tried again on the model that sized it — a
change of the model opens it again, no timer does. The loop begins its
frames that many refreshes apart and the pace slots their images; the scale rises to the most the
aim holds.

The scale never follows the camera: a view whose camera stands is drawn at the scale the controller
holds, as one that moves (`scaleOfImage`, `frame/backend/state/renderScale.ts`). A switch at the stop
would draw the screen-space lighting at another density, and the image would jump as the camera
stops.

| Field                                        | Meaning                                                                                                 | Default |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------- | ------- |
| `dynamicResolutionFrameTimeBudgetMs`         | GPU time budget, ms; 0 is the page's frame cap interval, or the aim's where slower                      | `0`     |
| `dynamicResolutionThrottlingMaxPercent`      | Greatest render scale, percent of display, 0 to 100; 0, none                                            | `0`     |
| `dynamicResolutionHeadroomPercent`           | Budget share left free, 0 to 99                                                                         | `10`    |
| `dynamicResolutionOverBudgetHeadroomPercent` | Budget share a frame must take to be over, 0 to 99                                                      | `0`     |
| `dynamicResolutionHistorySize`               | GPU times kept, whole 1 to 4096                                                                         | `16`    |
| `dynamicResolutionFrameWeightExponent`       | Weight per frame back, 0 or more                                                                        | `0.9`   |
| `dynamicResolutionChangePeriod`              | Fewest GPU times between changes, whole, at least 0                                                     | `8`     |
| `dynamicResolutionIncreaseAmortization`      | How far a rise goes at once, 0 to 1                                                                     | `0.9`   |
| `dynamicResolutionChangePercentThreshold`    | Change under which the scale does not move, percent 0 to 100                                            | `2`     |
| `dynamicResolutionMaxOverBudgetFrames`       | Frames in a row over budget past which older ones do not count; whole, at least 0, read no lower than 2 | `2`     |
| `dynamicResolutionUseCpuTimeLogic`           | A frame whose CPU time passes the budget (or budget less headroom) is not over budget by GPU time       | `false` |
| `dynamicResolutionFasterCadence`             | The engine's own scale aims at the fastest whole cadence the 95th percentile of its GPU times holds     | `false` |
| `dynamicResolutionCadenceRetrySeconds`       | How long a cadence is held before the next faster one is tried again, seconds; 0 never                  | `0`     |

The thirteen settings are each also a `createWorld` option, set by `world.dynamicResolution`,
`explorer.setDynamicResolution(field, value)` and tool `trillion3d_set_dynamic_resolution`, applied
from the next GPU time; `null` restores a default. Examples:
[Render scale](../../sdk/canvas-camera-and-teardown/render-scale-and-frame-rate.md#render-scale-dynamic-resolution-and-frame-rate).

A number out of range, or not a number, is refused with the field named; no quality level writes
them. With a numeric render scale none does anything.
