//! The texture sets a bake reads a source's maps at, as the engine reads them: a map naming the
//! second set on a mesh carrying the first alone reads the first (`pieces.rs`'s `traceable`, the
//! engine's `physicalOtherUvs`: the pixel holds the first set's where its page has no other), so
//! its texels are the ones the same map on the first set bakes — never one corner's colour
//! smeared over the whole surface.
use super::graphs::{apart, floor, library, write};
use crate::hlod::flatten::bake::Maps;
use serde_json::json;
use std::fs;

#[test]
fn a_map_on_the_second_set_of_a_mesh_carrying_the_first_alone_reads_the_first() {
    let dir = crate::tests::directories::scratch("bake-sets", "second");
    write(&dir, "map.png", |x, y| {
        [(x * 13) as u8, (y * 17) as u8, ((x + y) * 3) as u8, 255]
    });
    let materials = json!([
        {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}},
        {"pbrMetallicRoughness": {"baseColorTexture": {"index": 0, "texCoord": 1}}},
    ]);
    let library = library(&dir, (&["map.png"], materials), &[]);
    let bake = |material| floor(&library, material, ([2.0, 1.5], [0.0; 3]), Maps::default());
    let (first, second) = (bake(0).base.texels, bake(1).base.texels);
    assert_eq!(apart(&first, &second), 0);
    assert!(
        first.iter().any(|texel| texel != &first[0]),
        "the map is read across the floor"
    );
    fs::remove_dir_all(&dir).expect("cleanup");
}
