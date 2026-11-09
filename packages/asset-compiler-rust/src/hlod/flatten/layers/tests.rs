//! The sides an approximated atlas is baked and captured at, as its bytes allow: each image the
//! atlas's own side whatever its supersampling, and the sides told lowered the atlas's own.
use super::*;
use crate::hlod::flatten::shell_atlas_bytes;
use serde_json::json;

/// A lone approximated layer, its atlas named `side` texels a side, captured at `multisampling`.
fn shell(side: usize, multisampling: usize) -> HlodLayer {
    let layer = json!({"name": "shell", "builder": "approximate", "textureSize": side,
        "approximation": {"multiSampling": multisampling}});
    let hlod = crate::Hlod::read(Some(&json!({"layers": [layer], "default": "shell"})));
    hlod.expect("the layer reads").layers.remove(0)
}

/// The sides `atlas_sides` gives the layer's atlas, cooked for the fixtures' one block family: a
/// fixed sizing reads no shell.
fn sides_of(layer: &HlodLayer) -> (Sides, usize, Option<[usize; 2]>) {
    let flat = Flat {
        positions: Vec::new(),
        normals: Vec::new(),
        uvs: Vec::new(),
        tangents: Vec::new(),
        colours: Vec::new(),
        indices: Vec::new(),
    };
    atlas_sides(&flat, (layer, 1), (1.0, 1.0))
}

// Behaviour: whatever its multiSampling, 0 to 8, an atlas of 1024, 2048 or 4096 texels a side is
// baked at that side, nothing told lowered, and captured at it times the largest supersampling —
// its multiSampling at most — under which it holds what an atlas may: each image averaged down
// from the capture is the atlas's side, never another, and nothing panics.
#[test]
fn every_supersampling_averages_down_to_the_atlas_side() {
    for asked in [1024, 2048, 4096] {
        for multisampling in 0..=8 {
            let layer = shell(asked, multisampling);
            let (sides, captured, lowered) = sides_of(&layer);
            let case = format!("textureSize {asked}, multiSampling {multisampling}: {captured}");
            assert_eq!((sides, lowered), (Sides::uniform(asked), None), "{case}");
            let bytes = shell_atlas_bytes(&layer, 1);
            let fits = |factor: usize| bytes(asked, asked * factor) <= merge::MAX_HLOD_ATLAS_BYTES;
            let (factor, most) = (captured / asked, bake::supersampling(asked, multisampling));
            assert!((1..=most).contains(&factor), "{case}");
            assert!(
                factor == 1 || fits(factor),
                "{case}: it holds what an atlas may"
            );
            assert!(
                factor == most || !fits(factor + 1),
                "{case}: the largest that does"
            );
            let image = bake::sized(vec![0; captured * captured * 4], (captured, asked), true);
            assert_eq!(image.len(), asked * asked * 4, "{case}");
        }
    }
}

// Behaviour: an atlas whose capture alone is lowered tells nothing lowered; one whose own side is
// lowered tells the side its layer asked and the side it is baked at, never its capture's.
#[test]
fn an_atlas_tells_its_own_sides_lowered() {
    let lowered = |side, multisampling| sides_of(&shell(side, multisampling)).2;
    assert_eq!(lowered(2048, 4), None);
    assert_eq!(lowered(8192, 2), Some([8192, 4096]));
}
