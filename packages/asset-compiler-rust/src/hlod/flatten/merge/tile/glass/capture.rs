//! The approximation's capture of the pane before its core, beside the merge's bake of them
//! (`bake::seen`): the shell above the two, read through the approximation's views, holds the
//! surface and the emission the merged texel holds, and a frosted pane's share alike.
use super::super::square::INDICES;
use super::super::Baked;
use super::{assert_frosted, curtain_wall, frosted_pane, linear, merged, square, SIZE};
use crate::hlod::flatten::bake::sources::Library;
use crate::hlod::flatten::bake::{Atlas, Maps};
use crate::hlod::flatten::{layers, Object};
use serde_json::json;
use std::fs;

/// The shell over the pane before the core, a square a quarter of a metre above the pane facing
/// up, its atlas `side` texels square baking every map the merge's test reads, read through the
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

/// The texel of the capture's `atlas`, every map of one side, where the core glows through the
/// pane whole: its brightest emission.
fn glowing_texel(atlas: &Atlas) -> usize {
    assert_eq!(
        atlas.sides.base, atlas.sides.emission,
        "one side for every map"
    );
    let emission = atlas.emission.as_ref().expect("the capture's emission map");
    (emission.image.as_chunks::<4>().0.iter())
        .position(|t| t[..3].contains(&255))
        .expect("a texel the core glows through")
}

/// Whether the capture's texel `texel` of `atlas` holds the base colour, the specular, the
/// roughness and the metallic of the merge's texel `at` of `entry`: within a hundredth of the
/// linear colour, within four steps of the maps' bytes.
fn assert_same_surface(atlas: &Atlas, texel: usize, entry: Baked, at: usize) {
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
// one emission — each 0.6 of the pane's over 0.4 of the core's (`gpu/shade.wgsl`'s `Seen`).
// Mutants: the merge's texel keeping the pane's own emission or specular, or the capture's pixel
// taking the last layer's emission whole, each moves the emission or the specular past its
// tolerance, and this fails.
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
    let texel = glowing_texel(&atlas);
    let emission = atlas.emission.as_ref().expect("the capture's emission map");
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

// Behaviour: the capture bakes the frosted pane at the share the merge does: read through the
// approximation's views onto the shell above it (`gpu/capture.wgsl`), where the glowing core
// shows through the pane, its texel holds 0.7 of the pane's base colour and roughness over 0.3 of
// the core's (`assert_frosted`). Mutant: the roughness left out of the `max` of
// `gpu/shade.wgsl`'s `covers` bakes the core alone there, and this fails.
#[test]
fn the_capture_bakes_a_frosted_pane_at_the_share_its_roughness_covers() {
    let dir = crate::tests::directories::scratch("bake-seen", "frosted-capture");
    let materials = frosted_pane([0.5, 0.25, 0.1]);
    let library = crate::tests::graphs::library(&dir, (&[], materials), &[]);
    let atlas = captured(&library, 64).atlas;
    let texel = glowing_texel(&atlas);
    let colour = [0, 1, 2].map(|k| linear(atlas.base[texel * 4 + k]));
    let metal_rough = atlas
        .metal_rough
        .as_ref()
        .expect("the capture's metal-roughness map");
    assert_frosted(colour, f32::from(metal_rough[texel * 4 + 1]) / 255.0);
    fs::remove_dir_all(&dir).expect("cleanup");
}
