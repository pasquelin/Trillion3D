//! The blended materials that are cutouts. A source says `BLEND` of a leaf as of a pane, and a
//! converter says it of all it cannot tell apart; drawn blended, a tree is sorted and lit once for
//! each layer of leaves a pixel looks through, and writes no depth to stop the next. The image's
//! alpha tells them apart: a cutout's stands at its two ends but for the rim between them, and such
//! a material is cut where it would have been blended, whatever file it comes from. The source file
//! is never touched: only the job's own document changes.
use super::collect::{base_colour_image, materials_whose_image};
use super::*;
use crate::compiler::materials::{
    transmissive_material, AlphaMode, MaterialFactors, ALPHA_CUTOFF_DEFAULT,
};
use crate::compiler::source::assembly::width_of;

/// The alpha at or under which a texel shows nothing, a tenth of its range.
const CLEAR: u8 = 26;
/// The alpha from which a texel hides what lies behind it, nine tenths of its range.
const SOLID: u8 = 230;
/// The most of an image a cutout's rim may cover: its antialiased edge, which a fine leaf drawn on
/// a small image makes wide. A pane's gradient, or smoke, covers far more.
const MOST_RIM: f64 = 0.15;
/// The steps of alpha under which a texel lies on a plateau: a surface's own alpha, an atlas's
/// glass at a half or at a tenth, where an edge falls away from one texel to the next.
const FLAT: u8 = 4;
/// The alphas no plateau is told of, at either end: a hole's and a solid surface's own.
const TRUE_CLEAR: u8 = 2;
const TRUE_SOLID: u8 = 253;
/// The most of an image a plateau may cover: a leaf's own, its veins fading, reach 3 %.
const MOST_PLATEAU: f64 = 0.04;
/// The least of an image a cutout must hold at each end. Under it at the solid end the cut would
/// leave nothing of a surface its author meant to be seen, a dirty pane whose alpha lies near zero
/// everywhere; at the clear end it would cut nothing, an image with no alpha.
const LEAST_END: f64 = 0.01;
/// The extension that lets a clip write a material's factors: a fade needs the blend it was made
/// for, and what it writes is not known from here.
pub(crate) const FACTORS_ANIMATE: &str = "KHR_animation_pointer";
/// The pointer to the transform that shows a part of a base image: what the rest of it holds says
/// nothing of that part.
const SHOWS_A_PART: &str =
    "/pbrMetallicRoughness/baseColorTexture/extensions/KHR_texture_transform";

/// Whether document `g` declares that its clips write materials' factors (`FACTORS_ANIMATE`): a
/// fading material keeps its blend, and a scene pouring `g` into another refuses it, the pointers
/// naming `g`'s own tables (`plugins/scene/world`).
pub(crate) fn animates_factors(g: &Value) -> bool {
    (g.get("extensionsUsed").and_then(Value::as_array))
        .is_some_and(|names| names.iter().any(|name| name == FACTORS_ANIMATE))
}

/// Whether a material of `g` blends an image, one a clip writing its factors may fade: what a
/// declared `FACTORS_ANIMATE` keeps blended. `Err` when its materials are no array.
pub(crate) fn fades(g: &Value) -> Result<bool> {
    let materials = crate::compiler::validate::values(g, "materials")?;
    Ok((materials.iter()).any(|material| blended_image(g, material).is_some()))
}

/// Whether `pixels` hold a cutout's alpha: solid and true holes each over `LEAST_END` of them at
/// least, the clear ones holes for the most part, for a pane's faint noise is no hole even where it
/// touches zero, between the ends over `MOST_RIM` at most, and on a plateau short of a true end
/// over `MOST_PLATEAU` at most.
pub(super) fn holds_a_cut(pixels: &image::RgbaImage) -> bool {
    let (width, height) = pixels.dimensions();
    let alpha = |x: u32, y: u32| pixels.get_pixel(x, y).0[3];
    let on_a_plateau = |x: u32, y: u32| {
        let here = alpha(x, y);
        let flat = |x: u32, y: u32| alpha(x, y).abs_diff(here) <= FLAT;
        (x == 0 || flat(x - 1, y))
            && (x + 1 == width || flat(x + 1, y))
            && (y == 0 || flat(x, y - 1))
            && (y + 1 == height || flat(x, y + 1))
    };
    let (mut solid, mut clear, mut rim, mut plateau) = (0_usize, 0_usize, 0_usize, 0_usize);
    let mut holes = 0_usize;
    for (x, y, texel) in pixels.enumerate_pixels() {
        match texel.0[3] {
            SOLID.. => solid += 1,
            ..=CLEAR => clear += 1,
            _ => rim += 1,
        }
        holes += usize::from(texel.0[3] <= TRUE_CLEAR);
        let between = (TRUE_CLEAR + 1..TRUE_SOLID).contains(&texel.0[3]);
        plateau += usize::from(between && on_a_plateau(x, y));
    }
    let texels = width as usize * height as usize;
    let share = |count: usize| count as f64 / texels as f64;
    texels > 0
        && share(solid) >= LEAST_END
        && share(holes) >= LEAST_END
        && holes * 2 >= clear
        && share(rim) <= MOST_RIM
        && share(plateau) <= MOST_PLATEAU
}

/// The image of `material` whose alpha alone decides what it lets through: its base colour's, for
/// a blended material of no transmission whose factor leaves the image's alpha whole, shown whole,
/// in a format that holds an alpha at all.
fn blended_image(g: &Value, material: &Value) -> Option<usize> {
    let lets_through = AlphaMode::of(material) != AlphaMode::Blend
        || transmissive_material(Some(material))
        || MaterialFactors::of(material).base_colour[3] < 1.0
        || material.pointer(SHOWS_A_PART).is_some();
    if lets_through {
        return None;
    }
    let image = base_colour_image(g, material)?;
    let format = g.pointer(&format!("/images/{image}/mimeType"));
    (format != Some(&json!("image/jpeg"))).then_some(image)
}

/// The materials of a primitive whose vertices carry an alpha: a fade the image knows nothing of.
fn faded_by_their_vertices(g: &Value) -> BTreeSet<usize> {
    let primitives = (g
        .get("meshes")
        .and_then(Value::as_array)
        .into_iter()
        .flatten())
    .filter_map(|mesh| mesh.get("primitives")?.as_array())
    .flatten();
    let fading = |primitive: &&Value| {
        primitive
            .pointer("/attributes/COLOR_0")
            .is_some_and(|colour| width_of(g, colour) == Some(4))
    };
    primitives
        .filter(fading)
        .filter_map(|primitive| primitive.get("material")?.as_u64())
        .map(|material| material as usize)
        .collect()
}

/// Cuts the used materials that blend a cutout (`holds_a_cut`) at glTF's own half. The materials
/// then read as if they declared `MASK`, for the table, the atlas, the rays and the shadows alike.
pub(crate) fn cut_blended_cutouts(
    o: &Options,
    g: &mut Value,
    source: (&[u8], &Path),
    used: &BTreeSet<usize>,
) -> Result<()> {
    if animates_factors(g) {
        return Ok(());
    }
    let materials = g.get("materials").and_then(Value::as_array);
    let blended = |id: &&usize| {
        materials
            .and_then(|materials| materials.get(**id))
            .is_some_and(|material| blended_image(g, material).is_some())
    };
    let candidates: BTreeSet<usize> = used.iter().filter(blended).copied().collect();
    if candidates.is_empty() {
        return Ok(());
    }
    let whole: BTreeSet<usize> = candidates
        .difference(&faded_by_their_vertices(g))
        .copied()
        .collect();
    let cut = materials_whose_image(
        o,
        g,
        source,
        &whole,
        |material| blended_image(g, material),
        holds_a_cut,
    )?;
    for id in cut {
        if let Some(material) = g.pointer_mut(&format!("/materials/{id}")) {
            material["alphaMode"] = json!("MASK");
            material["alphaCutoff"] = json!(ALPHA_CUTOFF_DEFAULT);
        }
    }
    Ok(())
}
