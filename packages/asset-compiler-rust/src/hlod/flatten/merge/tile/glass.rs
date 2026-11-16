//! A curtain wall seen through into a merged texel (`bake::seen`): a transmissive pane half a metre
//! before the opaque core it wraps bakes each channel at the share the pane covers, the core's at
//! the rest; and the approximation's capture bakes it alike.
use super::{baked, Behind, Read};
use crate::hlod::flatten::bake::sources::{Library, Piece};
use crate::hlod::flatten::bake::{Atlas, Maps};
use crate::hlod::flatten::{layers, Object};
use serde_json::{json, Value};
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

/// A tower's curtain wall — base colour (0.35, 0.45, 0.55), metallic 0.3, roughness 0.06,
/// transmission 0.4, the specular input one half where none is declared — and its core —
/// (0.08, 0.09, 0.10), roughness 0.6 —, glowing `glow`, of specular input `specular`.
fn curtain_wall(glow: [f64; 3], specular: f64) -> Value {
    json!([
        {"pbrMetallicRoughness": {"baseColorFactor": [0.35, 0.45, 0.55, 1.0],
            "metallicFactor": 0.3, "roughnessFactor": 0.06},
         "extensions": {"KHR_materials_transmission": {"transmissionFactor": 0.4}}},
        {"pbrMetallicRoughness": {"baseColorFactor": [0.08, 0.09, 0.1, 1.0],
            "metallicFactor": 0.0, "roughnessFactor": 0.6},
         "emissiveFactor": glow,
         "extensions": {"KHR_materials_specular": {"specularFactor": specular}}},
    ])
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

// Behaviour: a tower's curtain wall — base colour (0.35, 0.45, 0.55), metallic 0.3, roughness
// 0.06, transmission 0.4 — covers 0.6 of a texel, the larger of the share it does not transmit and
// its metallic (`gpu/shade.wgsl`'s `covers`); half a metre before its core — (0.08, 0.09, 0.10),
// roughness 0.6 — each channel bakes to 0.6 of the pane's over 0.4 of the core's: base colour
// (0.244, 0.307, 0.374) within a hundredth, metallic 0.18 and roughness 0.27 within two
// hundredths, as the bake wrote it before 2026-11-14. Mutants: the cover read off the
// transmission itself, the core taken whole behind the pane, or the pane's own roughness and
// metallic kept, each moves a channel past its tolerance, and this fails; so would solving the
// layers' light into one surface instead (base colour 0.268/0.345/0.423, metallic 0.42,
// roughness 0.076).
#[test]
fn a_curtain_wall_before_its_core_bakes_each_channel_at_the_share_its_pane_covers() {
    let dir = crate::tests::directories::scratch("bake-seen", "curtain-wall");
    let library = crate::tests::graphs::library(&dir, (&[], curtain_wall([0.0; 3], 0.5)), &[]);
    let maps = Maps {
        roughness: true,
        metallic: true,
        ..Maps::default()
    };
    let entry = merged(&library, maps);
    // A texel inside the pane, away from its edges.
    let at = SIZE / 2 * SIZE + SIZE / 2;
    let base = entry.base.texels[at];
    let metal_rough = entry.metal_rough.expect("a metal-roughness image").texels[at];
    let colour = [0, 1, 2].map(|k| linear(base[k]));
    let (rough, metal) = (metal_rough[1], metal_rough[2]);
    let (rough, metal) = (f32::from(rough) / 255.0, f32::from(metal) / 255.0);
    for (k, want) in [0.244, 0.307, 0.374].into_iter().enumerate() {
        assert!((colour[k] - want).abs() < 0.01, "base colour {colour:?}");
    }
    assert!((metal - 0.18).abs() < 0.02, "metallic {metal}");
    assert!((rough - 0.27).abs() < 0.02, "roughness {rough}");
    fs::remove_dir_all(&dir).expect("cleanup");
}

/// The shell over the curtain wall, a square a quarter of a metre above its pane facing up, its
/// atlas `side` texels square baking every map the merge's test reads, read through the
/// approximation's views of the pane and the core (`layers::baked`): the capture's bake.
fn captured(library: &Library, side: usize) -> crate::hlod::flatten::Made {
    let maps = json!({"roughness": true, "metallic": true, "specular": true, "emissive": true});
    let layer = json!({"name": "shell", "builder": "approximate", "textureSize": side,
        "approximation": {"maps": maps}});
    let hlod = crate::Hlod::read(Some(&json!({"layers": [layer], "default": "shell"})));
    let layer = hlod.expect("the layer reads").layers.remove(0);
    let objects: Vec<Object> = [(0, square(0.5)), (1, square(0.0))]
        .into_iter()
        .map(|(material, (positions, carried))| {
            (
                Some(material),
                (positions, carried.to_vec(), INDICES.to_vec()),
            )
        })
        .collect();
    let shell = (
        square(0.75).0,
        INDICES.to_vec(),
        vec![[0.0, 0.0, 1.0]; INDICES.len()],
    );
    let framing = (([0.5, 0.5, 0.375], 0.9), 50.0);
    let steps = (Default::default(), Default::default());
    layers::baked(shell, (objects, framing, library), (&layer, 1), steps).expect("the capture")
}

/// The linear emission of the texel `texel` of an emission map `image` held over `strength`.
fn glow_of(image: &[u8], texel: usize, strength: f32) -> [f32; 3] {
    [0, 1, 2].map(|k| linear(image[texel * 4 + k]) * strength)
}

/// Whether the capture's texel `texel` of `atlas` holds the base colour, the specular, the
/// roughness and the metallic of the merge's texel `at` of `entry`: within a hundredth of the
/// linear colour, within four steps of the maps' bytes.
fn assert_same_surface(atlas: &Atlas, texel: usize, entry: super::Baked, at: usize) {
    let base = entry.base.texels[at];
    for k in 0..3 {
        let capture = linear(atlas.base[texel * 4 + k]);
        assert!(
            (capture - linear(base[k])).abs() < 0.01,
            "base colour {k}: {capture}, {base:?}"
        );
    }
    let capture_maps = atlas
        .metal_rough
        .as_ref()
        .expect("the capture's metal-roughness map");
    let merge_maps = entry
        .metal_rough
        .expect("the merge's metal-roughness map")
        .texels[at];
    for (k, name) in ["specular", "roughness", "metallic"]
        .into_iter()
        .enumerate()
    {
        let (capture, merge) = (capture_maps[texel * 4 + k], merge_maps[k]);
        assert!(
            capture.abs_diff(merge) <= 4,
            "{name}: {capture} captured, {merge} merged"
        );
    }
}

// Behaviour: the capture and the merge bake a translucent source by the one rule (`bake::seen`):
// the curtain wall before a core that glows, of specular input one where the pane's is one half,
// read through the approximation's views onto a shell above it (`gpu/capture.wgsl`) and baked into
// a merged texel (`gpu/tile.wgsl`), gives one base colour, roughness, metallic and specular, and
// one emission — each 0.6 of the pane's over 0.4 of the core's (`gpu/shade.wgsl`'s `Seen`). The
// merge kept the pane's own emission and specular where the capture composed them: the shell
// glowed where the merged mesh was dark. Mutants: the merge's texel keeping the pane's own
// emission or specular, or the capture's pixel taking the last layer's emission whole, each moves
// the emission or the specular past its tolerance, and this fails.
#[test]
fn the_capture_and_the_merge_bake_a_curtain_wall_alike() {
    let dir = crate::tests::directories::scratch("bake-seen", "both-bakes");
    let materials = curtain_wall([0.5, 0.25, 0.1], 1.0);
    let library = crate::tests::graphs::library(&dir, (&[], materials), &[]);
    let maps = Maps {
        roughness: true,
        metallic: true,
        specular: true,
        emissive: true,
        ..Maps::default()
    };
    let entry = merged(&library, maps);
    let at = SIZE / 2 * SIZE + SIZE / 2;
    let atlas = captured(&library, 64).atlas;
    assert_eq!(
        atlas.sides.base, atlas.sides.emission,
        "one side for every map"
    );
    let emission = atlas.emission.as_ref().expect("the capture's emission map");
    // A texel of the shell where the core glows through the pane whole: its brightest.
    let texel = (emission.image.as_chunks::<4>().0.iter())
        .position(|t| t[..3].contains(&255))
        .expect("a texel the core glows through");
    let merged_glow = entry.emission.as_ref().expect("the merge's emission map");
    let want = glow_of(&merged_glow.texels.concat(), at, entry.emission_strength);
    let got = glow_of(&emission.image, texel, emission.strength);
    assert!(
        want.iter().any(|&c| c > 0.01),
        "the core glows through the pane: {want:?}"
    );
    for k in 0..3 {
        assert!(
            (got[k] - want[k]).abs() <= 0.03 * want[k].max(0.05),
            "emission {got:?}, {want:?}"
        );
    }
    assert_same_surface(&atlas, texel, entry, at);
    fs::remove_dir_all(&dir).expect("cleanup");
}
