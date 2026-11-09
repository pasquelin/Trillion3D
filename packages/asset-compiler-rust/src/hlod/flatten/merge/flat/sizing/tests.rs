//! The side an HLOD atlas is baked at: an automatic sizing stops at `MAX_AUTO_HLOD_TEXTURE_SIZE`,
//! a named side passes it, and any side is halved while its atlas would hold more bytes than an
//! atlas may (`bounded`).
use super::super::working::atlas_bytes;
use super::*;
use crate::hlod::flatten::bake::Maps;

/// The maps a merged level of the simple form bakes beside the base colour (`options/simple.rs`).
fn simple_form_maps() -> Maps {
    Maps {
        roughness: true,
        metallic: true,
        specular: true,
        emissive: true,
        ..Maps::default()
    }
}

/// The browser's block families: the stored one and the format it names (`args/texture_formats`).
const BROWSER_FAMILIES: usize = 2;

/// The sides a uniform `sizing` gives an atlas of a layer whose `textureSize` is `given`, over a
/// mesh of 10 000 m² filling its square, 50 m across, first drawn `distance` metres away, under
/// atlas bytes `bytes`.
fn uniform(sizing: HlodTextureSizing, given: usize, distance: f64) -> AtlasSides {
    let own = |_: &HlodMapSides| -> (usize, Sides) { unreachable!("a uniform sizing") };
    let reach = || (0.01, 50.0, distance);
    let bytes = |side: usize| atlas_bytes(side, (BROWSER_FAMILIES, simple_form_maps()));
    atlas_sides(
        (HlodAtlasSizing::Uniform(sizing), given),
        reach,
        ((8, 4), own),
        bytes,
    )
}

// Behaviour: a density, a screen size or a draw distance asking more than 1024 texels gets 1024,
// Unreal's merged HLOD material; one asking less keeps its power of two; a named side passes it.
#[test]
fn an_automatic_side_stops_at_1024_and_a_named_side_passes_it() {
    assert_eq!(crate::MAX_AUTO_HLOD_TEXTURE_SIZE, 1024);
    let near = uniform(HlodTextureSizing::DrawDistance, 1024, 1.0);
    assert_eq!((near.asked, near.side), (1024, 1024));
    let dense = uniform(HlodTextureSizing::TexelDensity(1024.0), 1024, 1.0);
    assert_eq!((dense.asked, dense.side), (1024, 1024));
    // 0.5 texels a metre over 100 m: 50 texels, the nearer power of two.
    let sparse = uniform(HlodTextureSizing::TexelDensity(0.5), 1024, 1.0);
    assert_eq!(
        (sparse.asked, sparse.side, sparse.lowered()),
        (64, 64, None)
    );
    let named = uniform(HlodTextureSizing::Fixed, 4096, 1.0);
    assert_eq!(
        (named.asked, named.side, named.lowered()),
        (4096, 4096, None)
    );
    assert_eq!(named.sides, Sides::uniform(4096));
}

// Behaviour: a side is halved while its atlas would hold more than the cap, never below the
// smallest side; a side whose atlas holds the cap or less is as it is.
#[test]
fn a_side_is_halved_while_its_atlas_would_pass_the_cap() {
    let texels = |bytes: usize| move |side: usize| side * side * bytes;
    // 64 bytes a texel: 4 GiB at 8192, 1 GiB at 4096.
    assert_eq!(bounded(8192, texels(64)), 4096);
    assert_eq!(bounded(1024, texels(64)), 1024);
    assert_eq!(bounded(64, |_| usize::MAX), crate::MIN_HLOD_TEXTURE_SIZE);
    assert_eq!(bounded(2048, |_| MAX_HLOD_ATLAS_BYTES), 2048);
    assert_eq!(bounded(2048, |_| MAX_HLOD_ATLAS_BYTES + 1), 16);
}

// Behaviour: the simple form's merged atlas, cooked for the browser's families, holds no more than
// the cap at 4096 and more than the module's 4 GiB at 8192: an 8192 it names is baked at 4096 and
// told, its images no larger; the module never holds an atlas past the cap.
#[test]
fn the_simple_forms_atlas_named_at_8192_is_baked_at_4096_and_told() {
    let cooked = (BROWSER_FAMILIES, simple_form_maps());
    assert!(atlas_bytes(4096, cooked) <= MAX_HLOD_ATLAS_BYTES);
    assert!(atlas_bytes(8192, cooked) > 4 << 30);
    let named = uniform(HlodTextureSizing::Fixed, 8192, 1.0);
    assert_eq!((named.asked, named.side), (8192, 4096));
    assert_eq!(named.lowered(), Some([8192, 4096]));
    assert_eq!(named.sides, Sides::uniform(4096));
    // Each image no larger than the side baked, a smaller one as it is.
    let own = |_: &HlodMapSides| {
        (
            8192,
            Sides {
                normal: 2048,
                ..Sides::uniform(8192)
            },
        )
    };
    let bytes = |side: usize| atlas_bytes(side, cooked);
    let manual = HlodAtlasSizing::Manual(HlodMapSides::default());
    let sides = atlas_sides((manual, 1024), || (0.01, 50.0, 1.0), ((8, 4), own), bytes);
    assert_eq!(
        sides.sides,
        Sides {
            normal: 2048,
            ..Sides::uniform(4096)
        }
    );
}
