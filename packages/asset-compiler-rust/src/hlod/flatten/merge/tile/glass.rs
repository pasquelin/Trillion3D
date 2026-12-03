//! A curtain wall seen through into a merged texel (`bake::seen`): a transmissive pane half a metre
//! before the opaque core it wraps bakes each channel at the share the pane covers, the core's at
//! the rest — a frosted pane at the share its roughness covers —; and the approximation's capture
//! bakes them alike (`capture`).
use super::{baked, Behind, Read};
use crate::hlod::flatten::bake::sources::{Library, Piece};
use crate::hlod::flatten::bake::Maps;
use serde_json::{json, Value};
use std::fs;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};

mod capture;

/// The side of the entry's tile, in texels.
const SIZE: usize = 8;
/// A square a metre wide, `x` along `u` and `y` along `v`: its corners and triangles.
const CORNERS: [[f32; 2]; 4] = [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]];
const INDICES: [u32; 6] = [0, 1, 2, 0, 2, 3];

/// The square at height `z`, its normal up: its positions and what it carries.
fn square(z: f32) -> (Vec<f32>, [Attribute; 2]) {
    let positions = CORNERS.iter().flat_map(|&[x, y]| [x, y, z]).collect();
    let carried = [
        Attribute {
            flag: FLAG_UV,
            width: 2,
            values: CORNERS.concat(),
        },
        Attribute {
            flag: FLAG_NORMAL,
            width: 3,
            values: [0.0, 0.0, 1.0].repeat(4),
        },
    ];
    (positions, carried)
}

/// The square `square` wearing `material`.
fn piece(material: u64, (positions, carried): &(Vec<f32>, [Attribute; 2])) -> Piece<'_> {
    Piece {
        material: Some(material),
        positions,
        carried,
        indices: &INDICES,
    }
}

/// The materials of a pane, `pane`, and of the tower's core behind it — (0.08, 0.09, 0.10),
/// roughness 0.6 —, glowing `glow`, of specular input `specular`.
fn before_core(pane: Value, glow: [f64; 3], specular: f64) -> Value {
    json!([
        pane,
        {"pbrMetallicRoughness": {"baseColorFactor": [0.08, 0.09, 0.1, 1.0],
            "metallicFactor": 0.0, "roughnessFactor": 0.6},
         "emissiveFactor": glow,
         "extensions": {"KHR_materials_specular": {"specularFactor": specular}}},
    ])
}

/// A tower's curtain wall — base colour (0.35, 0.45, 0.55), metallic 0.3, roughness 0.06,
/// transmission 0.4, the specular input one half where none is declared — before its core
/// (`before_core`), glowing `glow`, of specular input `specular`.
fn curtain_wall(glow: [f64; 3], specular: f64) -> Value {
    let pane = json!({"pbrMetallicRoughness": {"baseColorFactor": [0.35, 0.45, 0.55, 1.0],
            "metallicFactor": 0.3, "roughnessFactor": 0.06},
         "extensions": {"KHR_materials_transmission": {"transmissionFactor": 0.4}}});
    before_core(pane, glow, specular)
}

/// A frosted pane — base colour (0.8, 0.85, 0.9), metallic 0, roughness 0.7, transmission 1 —
/// before the core (`before_core`), glowing `glow`, of specular input one half.
fn frosted_pane(glow: [f64; 3]) -> Value {
    let pane = json!({"pbrMetallicRoughness": {"baseColorFactor": [0.8, 0.85, 0.9, 1.0],
            "metallicFactor": 0.0, "roughnessFactor": 0.7},
         "extensions": {"KHR_materials_transmission": {"transmissionFactor": 1.0}}});
    before_core(pane, glow, 0.5)
}

/// The pane, half a metre up, and the core, each a square (`square`), read behind the pane's
/// texels (`Behind`) of `library`, baked `SIZE` texels square with `maps`: the merge's bake.
fn merged(library: &Library, maps: Maps) -> super::Baked {
    let (pane, core) = (square(0.5), square(0.0));
    let behind = Behind::of([piece(0, &pane), piece(1, &core)], library);
    let laid: Vec<[[f64; 2]; 3]> = (INDICES.as_chunks::<3>().0.iter())
        .map(|t| t.map(|v| CORNERS[v as usize].map(f64::from)))
        .collect();
    let read = Read::Behind(&behind, behind.slots([0]));
    baked(read, &laid, (SIZE, maps), library).expect("the merge's bake")
}

/// A byte of an sRGB colour, linear.
fn linear(byte: u8) -> f32 {
    let c = f32::from(byte) / 255.0;
    match c <= 0.04045 {
        true => c / 12.92,
        false => ((c + 0.055) / 1.055).powf(2.4),
    }
}

/// The merge's bake of the pane before the core of `library` (`merged`), baking the roughness and
/// the metallic, at a texel inside the pane, away from its edges: its linear base colour, its
/// roughness and its metallic.
fn merged_texel(library: &Library) -> ([f32; 3], f32, f32) {
    let maps = Maps {
        roughness: true,
        metallic: true,
        ..Maps::default()
    };
    let entry = merged(library, maps);
    let at = SIZE / 2 * SIZE + SIZE / 2;
    let base = entry.base.texels[at];
    let metal_rough = entry.metal_rough.expect("a metal-roughness image").texels[at];
    let [rough, metal] = [1, 2].map(|k| f32::from(metal_rough[k]) / 255.0);
    ([0, 1, 2].map(|k| linear(base[k])), rough, metal)
}

// Behaviour: a tower's curtain wall — base colour (0.35, 0.45, 0.55), metallic 0.3, roughness
// 0.06, transmission 0.4 — covers 0.6 of a texel, the largest of the share it does not transmit,
// its metallic and its roughness (`gpu/shade.wgsl`'s `covers`); half a metre before its core —
// (0.08, 0.09, 0.10), roughness 0.6 — each channel bakes to 0.6 of the pane's over 0.4 of the
// core's: base colour (0.244, 0.307, 0.374) within a hundredth, metallic 0.18 and roughness 0.27
// within two hundredths. Mutants: the cover read off the transmission itself, the core taken whole
// behind the pane, or the pane's own roughness and metallic kept, each moves a channel past its
// tolerance, and this fails.
#[test]
fn a_curtain_wall_before_its_core_bakes_each_channel_at_the_share_its_pane_covers() {
    let dir = crate::tests::directories::scratch("bake-seen", "curtain-wall");
    let library = crate::tests::graphs::library(&dir, (&[], curtain_wall([0.0; 3], 0.5)), &[]);
    let (colour, rough, metal) = merged_texel(&library);
    for (k, want) in [0.244, 0.307, 0.374].into_iter().enumerate() {
        assert!((colour[k] - want).abs() < 0.01, "base colour {colour:?}");
    }
    assert!((metal - 0.18).abs() < 0.02, "metallic {metal}");
    assert!((rough - 0.27).abs() < 0.02, "roughness {rough}");
    fs::remove_dir_all(&dir).expect("cleanup");
}

/// Whether a frosted pane's texel before the core, of linear base colour `colour` and roughness
/// `rough`, holds 0.7 of the pane's over 0.3 of the core's: base colour (0.584, 0.622, 0.660)
/// within a hundredth, roughness 0.67 within two hundredths.
fn assert_frosted(colour: [f32; 3], rough: f32) {
    for (k, want) in [0.584, 0.622, 0.66].into_iter().enumerate() {
        assert!((colour[k] - want).abs() < 0.01, "base colour {colour:?}");
    }
    assert!((rough - 0.67).abs() < 0.02, "roughness {rough}");
}

// Behaviour: a frosted pane — base colour (0.8, 0.85, 0.9), metallic 0, roughness 0.7,
// transmission 1 — covers 0.7 of a texel, its roughness, the share the engine draws its layer at
// (sdk-browser `layerCover`: the largest of the share it does not transmit, its metallic and its
// roughness); half a metre before the core its base colour and roughness bake to 0.7 of the pane's
// over 0.3 of the core's (`assert_frosted`). Mutant: the roughness left out of the `max` of
// `gpu/shade.wgsl`'s `covers` gives the pane no share, the core baked alone — base colour (0.08,
// 0.09, 0.10), roughness 0.6 —, and this fails.
#[test]
fn a_frosted_pane_before_its_core_bakes_its_channels_at_the_share_its_roughness_covers() {
    let dir = crate::tests::directories::scratch("bake-seen", "frosted-pane");
    let library = crate::tests::graphs::library(&dir, (&[], frosted_pane([0.0; 3])), &[]);
    let (colour, rough, _) = merged_texel(&library);
    assert_frosted(colour, rough);
    fs::remove_dir_all(&dir).expect("cleanup");
}
