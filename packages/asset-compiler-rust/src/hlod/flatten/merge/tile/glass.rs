//! A curtain wall seen through into a merged texel (`bake::seen`): a transmissive pane half a metre
//! before the opaque core it wraps bakes into the one opaque surface that sends back what the two
//! do — the pane's reflection whole and sharp, the core seen darkened through the pane —, as the
//! engine draws them on the coastal city's towers.
use super::{baked, Behind, Read};
use crate::hlod::flatten::bake::sources::Piece;
use crate::hlod::flatten::bake::Maps;
use serde_json::json;
use std::fs;
use trillion3d_page_codec::encode::Attribute;
use trillion3d_page_codec::{FLAG_NORMAL, FLAG_UV};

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

/// A byte of an sRGB colour, linear.
fn linear(byte: u8) -> f32 {
    let c = f32::from(byte) / 255.0;
    match c <= 0.04045 {
        true => c / 12.92,
        false => ((c + 0.055) / 1.055).powf(2.4),
    }
}

// Behaviour: the towers' curtain wall — base colour (0.35, 0.45, 0.55), metallic 0.3, roughness
// 0.06, transmission 0.4 — half a metre before their core — (0.08, 0.09, 0.10), roughness 0.6 —
// bakes to base colour (0.268, 0.345, 0.423), metallic 0.420 and roughness 0.076: the diffuse
// albedo and the reflectance the pane and the core seen through it send back, the pane's diffuse
// where its layer covers, 0.6, its reflection whole — the engine's thin layer adds its specular
// whole (sdk-browser `thinAdd`) —, the core through the pane's tint. Its reflection counted at the
// pane's cover baked (0.212, 0.274, 0.335), metallic 0.268: the glass's mirror cut by its
// transmission, a dark pane a black metal; each channel mixed at the layers' shares baked (0.244,
// 0.307, 0.374), metallic 0.18 and roughness 0.27: paler, the reflection blurred by the core.
// Mutants: the lobe laid at the layer's cover (`laid_behind`), the core seen untinted (`passes`
// one), the channels mixed as they were, or the roughness mixed at the shares, each moves a channel
// past its tolerance, and this fails.
#[test]
fn a_curtain_wall_before_its_core_bakes_the_light_the_two_send_back() {
    let dir = crate::tests::directories::scratch("bake-seen", "curtain-wall");
    let materials = json!([
        {"pbrMetallicRoughness": {"baseColorFactor": [0.35, 0.45, 0.55, 1.0],
            "metallicFactor": 0.3, "roughnessFactor": 0.06},
         "extensions": {"KHR_materials_transmission": {"transmissionFactor": 0.4}}},
        {"pbrMetallicRoughness": {"baseColorFactor": [0.08, 0.09, 0.1, 1.0],
            "metallicFactor": 0.0, "roughnessFactor": 0.6}},
    ]);
    let library = crate::tests::graphs::library(&dir, (&[], materials), &[]);
    let (pane, core) = (square(0.5), square(0.0));
    let behind = Behind::of([piece(0, &pane), piece(1, &core)], &library);
    let laid: Vec<[[f64; 2]; 3]> = (INDICES.as_chunks::<3>().0.iter())
        .map(|t| t.map(|v| CORNERS[v as usize].map(f64::from)))
        .collect();
    let maps = Maps {
        roughness: true,
        metallic: true,
        ..Maps::default()
    };
    let read = Read::Behind(&behind, behind.slots([0]));
    let entry = baked(read, &laid, (SIZE, maps), &library).expect("the bake");
    // A texel inside the pane, away from its edges.
    let at = SIZE / 2 * SIZE + SIZE / 2;
    let base = entry.base.texels[at];
    let metal_rough = entry.metal_rough.expect("a metal-roughness image").texels[at];
    let colour = [0, 1, 2].map(|k| linear(base[k]));
    let (rough, metal) = (metal_rough[1], metal_rough[2]);
    let (rough, metal) = (f32::from(rough) / 255.0, f32::from(metal) / 255.0);
    for (k, want) in [0.268, 0.345, 0.423].into_iter().enumerate() {
        assert!((colour[k] - want).abs() < 0.01, "base colour {colour:?}");
    }
    assert!((metal - 0.420).abs() < 0.02, "metallic {metal}");
    assert!((rough - 0.076).abs() < 0.02, "roughness {rough}");
    fs::remove_dir_all(&dir).expect("cleanup");
}
