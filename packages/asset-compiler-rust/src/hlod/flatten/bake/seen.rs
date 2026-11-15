//! A translucent source seen through, as both bakes read one by default (`translucency`,
//! `HlodTranslucency::SeenThrough`), on the GPU: the capture along each view's ray
//! (`gpu/capture.wgsl`'s `view_pixel`), the merged atlas behind each texel of a translucent part
//! (`gpu/tile.wgsl`'s `seen_behind`). A source is translucent when it transmits light
//! (`KHR_materials_transmission`) or draws alpha-blended (`translucent`).
//!
//! The engine draws such a surface as a layer over what lies behind it (sdk-browser
//! `blend/shader.ts`'s `blendFragment`, `blend/transmission/transmitThinWgsl.ts`'s `thinLayerOf`):
//! its own lit layer covers a share of the pixel (`gpu/layers.wgsl`'s `covers`) — its opacity where
//! it draws blended, times, where it transmits, the largest of the share it does not transmit, its
//! metallic and its roughness: a metal transmits nothing, a rough surface scatters what it does —,
//! and what lies behind it shows through the rest, tinted where the layer transmits by its colour
//! through both faces' Fresnel at its reflectance (`passes`, at normal incidence); its specular
//! lobe is added whole over it (`blend/transmission/transmitStagesWgsl.ts`'s `thinAdd`), the
//! mirror of a glass being no less for what it lets through. A baked texel is one opaque surface
//! lit as the engine lights any: so the bake adds up what each layer sends back — its diffuse
//! albedo `(1 − metallic)·colour` where its layer covers and its specular reflectance
//! (`reflectance`) where it draws, at the share of the light the layers before it let through, its
//! roughness weighed by that reflectance —, front to back, until an opaque surface, which takes all
//! that is let through, or `LAYERS` layers (`Layers`); where nothing opaque lies behind, the last
//! layer met stands for the shares of the pixel no layer and no lobe covered: a pane against the
//! sky keeps its own colour. Then it solves for the one base colour and metallic that send back as
//! much: the diffuse albedo per channel, the reflectance at its luminance (`resolved`), at the
//! specular of the outermost surface, which the texel keeps; its emission is what each layer emits
//! where its layer covers, through the layers before it, as the engine adds it (`thinAdd`:
//! `(diffuse + emissive)·top`). The normal is the outermost surface's: the shape the eye meets
//! first. An opaque surface is baked as it is.
//!
//! Why this rule: from far, the eye sees the reflection of the outermost glossy layer and, through
//! it, what lies behind as the glass darkens it. Mixing each channel at the layers' shares — as the
//! bake did — paled a curtain wall: the dark core behind its panes came through untinted, the
//! metallic diluted raised the diffuse albedo a third, and the core's roughness blurred the panes'
//! reflection. A curtain wall of base colour (0.35, 0.45, 0.55), metallic 0.3, roughness 0.06 and
//! transmission 0.4 half a metre before a core of (0.08, 0.09, 0.10), roughness 0.6, bakes to
//! (0.268, 0.345, 0.423), metallic 0.420, roughness 0.076, where it baked to (0.244, 0.307,
//! 0.374), 0.18 and 0.27 — and, its reflection counted at the pane's cover alone, to (0.212, 0.274,
//! 0.335), metallic 0.268: the glass's mirror cut by its transmission. The capture and the merge
//! bake by this one rule, so no level differs from the next. What the engine lays on the light
//! passing through beyond the tint — the absorption of a volume, the path a grazing look lengthens
//! — no material channel holds.
use crate::trace::surface::material::Surface;

/// The most layers a texel composes, front to back: past them, the last stands for what lies
/// behind. The shaders read it from the prelude (`gpu/layout.rs`).
pub(crate) const LAYERS: usize = 8;

/// Whether `surface` is translucent: it transmits light, or draws alpha-blended.
pub(crate) fn translucent(surface: &Surface) -> bool {
    surface.blend || surface.transmission > 0.0
}
