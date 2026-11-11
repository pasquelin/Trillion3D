//! What a graph shows that no plain material does, baked as the runtime computes it: its place in
//! the world — the scene's positions taken about their centre, which the graph's point adds back
//! —, and its alpha as the runtime reads it (`sources/graphs.rs`'s `graph_cut`, `graph.wgsl`'s
//! `graph_alpha`): a blended surface's its opacity, a surface the opaque passes draw its mask, each
//! written where the layer bakes that alpha and on such a surface alone.
use super::{floor, library, SIZE};
use crate::hlod::flatten::bake::Maps;
use crate::shared_math::abi::DEFAULT_OPACITY_MASK_CLIP;
use crate::texture::linear_to_srgb;
use serde_json::json;
use std::fs;
use trillion3d_math::scalar::unit_to_byte_f32;

/// The centre of texel `k` of the tile, in its laid coordinates — the floor's own.
fn centre(k: usize) -> [f32; 2] {
    [(k % SIZE) as f32 + 0.5, (k / SIZE) as f32 + 0.5].map(|c| c / SIZE as f32)
}

#[test]
fn a_graph_reading_its_place_bakes_the_place_of_each_texel() {
    let dir = crate::tests::directories::scratch("bake-graph", "placed");
    let library = library(
        &dir,
        (&[], json!([{"name": "placed"}])),
        &[("placed", "placed")],
    );
    let place = [3.0, 5.0, 0.0];
    let baked = floor(&library, 0, ([1.0, 1.0], place), Maps::default());
    for (k, texel) in baked.base.texels.iter().enumerate() {
        let [x, y] = centre(k);
        let colour = [x + place[0], y + place[1], place[2]].map(|c| linear_to_srgb(c * 0.1));
        let off = (0..3).map(|c| (i16::from(texel[c]) - i16::from(colour[c])).abs());
        assert!(
            off.max().unwrap_or(0) <= 1,
            "texel {k}: {texel:?} against {colour:?}"
        );
    }
    fs::remove_dir_all(&dir).expect("cleanup");
}

#[test]
fn a_graph_bakes_its_opacity_where_it_blends_and_its_mask_where_it_is_cut() {
    let dir = crate::tests::directories::scratch("bake-graph", "cutout");
    let materials = json!([{"name": "blended", "alphaMode": "BLEND"}, {"name": "opaque"}]);
    let graphs = [("blended", "cutout"), ("opaque", "cutout")];
    let library = library(&dir, (&[], materials), &graphs);
    let alphas = |material: u64, maps: Maps| -> Vec<u8> {
        let baked = floor(&library, material, ([1.0, 1.0], [0.0; 3]), maps);
        baked.base.texels.iter().map(|texel| texel[3]).collect()
    };
    let (opacity, mask) = (
        Maps {
            opacity: true,
            ..Maps::default()
        },
        Maps {
            opacity_mask: true,
            ..Maps::default()
        },
    );
    let every = |byte: u8| vec![byte; SIZE * SIZE];
    assert_eq!(
        alphas(0, opacity),
        every(unit_to_byte_f32(0.25)),
        "the opacity, blended"
    );
    assert_eq!(
        alphas(0, mask),
        every(255),
        "a blended surface is not masked"
    );
    assert_eq!(
        alphas(1, opacity),
        every(255),
        "a surface that does not blend is opaque"
    );
    let cut: Vec<u8> = (0..SIZE * SIZE)
        .map(|k| unit_to_byte_f32(centre(k)[0]))
        .collect();
    let masked = alphas(1, mask);
    let off = (masked.iter().zip(&cut)).map(|(a, b)| (i16::from(*a) - i16::from(*b)).abs());
    assert!(
        off.max().unwrap_or(0) <= 1,
        "the mask, its first texture coordinate: {masked:?}"
    );
    fs::remove_dir_all(&dir).expect("cleanup");
}

// Behaviour: a graph's cut is the bake's alone: the library's surface keeps its glTF material's —
// what the CPU's walks and a voxel layer read, as they read no graph —, the graph's own its graph
// surface's: none where a masked glTF material's graph wires no mask, the runtime's default clip
// where an opaque one's does, and the material's own clip value where the job names one, over its
// glTF cutoff.
#[test]
fn a_graph_cuts_the_bake_alone_its_surface_keeping_its_gltf_cut() {
    let dir = crate::tests::directories::scratch("bake-graph", "kept-cut");
    let materials = json!([{"name": "masked", "alphaMode": "MASK", "alphaCutoff": 0.6},
        {"name": "opaque"}, {"name": "clipped", "alphaMode": "MASK", "alphaCutoff": 0.2}]);
    let graphs = [
        ("masked", "tinted"),
        ("opaque", "cutout"),
        ("clipped", "clipped"),
    ];
    let library = library(&dir, (&[], materials), &graphs);
    let cutoff = library.surface(Some(0)).cut.map(|(cutoff, _)| cutoff);
    assert_eq!(cutoff, Some(0.6), "its glTF cut");
    assert_eq!(
        library.graph(Some(0)).expect("drawn by its graph").cut,
        None
    );
    assert_eq!(library.surface(Some(1)).cut, None, "opaque in glTF");
    let cut = library.graph(Some(1)).expect("drawn by its graph").cut;
    let clip = DEFAULT_OPACITY_MASK_CLIP as f32;
    assert_eq!(cut, Some((clip, 1.0)), "its mask, cut");
    let cut = library.graph(Some(2)).expect("drawn by its graph").cut;
    assert_eq!(cut, Some((0.6, 1.0)), "its material's own clip");
    fs::remove_dir_all(&dir).expect("cleanup");
}
