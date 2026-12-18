//! Golden of the Radiance HDR driver: files of `tests/fixtures/formats/hdr/`, written here from the format's
//! structure, must yield exactly the float values written in the open below. Raw line, old
//! compression and new compression are three ways of writing the same line — the golden proves
//! it by comparing their pixels to the same reference.
use super::super::image as registry;
use super::{assert_ceiling, assert_claims, assert_refusals, f32_pixels};

const MAX_ALLOC: u64 = 4 * 1024 * 1024;

/// The four pixels the fixtures are made of, in linear RGBA. Each comes from an RGBE quadruplet
/// whose exponent is readable by eye: `(128, 64, 32, 128)` is `2^-8` times its mantissas,
/// `(0, 128, 0, 140)` is `2^4` times theirs, and alpha is opaque everywhere.
const PALE: [f32; 4] = [0.5, 0.25, 0.125, 1.0];
const BLANC: [f32; 4] = [1.9921875, 1.9921875, 1.9921875, 1.0];
const VERT_VIF: [f32; 4] = [0.0, 2048.0, 0.0, 1.0];
const GRIS: [f32; 4] = [128.0, 128.0, 128.0, 1.0];

/// Reference image of the 4 × 2 fixtures, top row first: three identical pixels then another,
/// so a run and a raw packet follow each other in the same line.
const REFERENCE_4X2: [[f32; 4]; 8] = [PALE, PALE, PALE, BLANC, VERT_VIF, GRIS, GRIS, GRIS];

/// Reference image of the 8 × 1 fixture: the new compression is only written beyond eight
/// pixels wide, and this one carries a run of four then isolated values.
const REFERENCE_8X1: [[f32; 4]; 8] = [PALE, PALE, PALE, PALE, BLANC, VERT_VIF, GRIS, GRIS];

/// Pixels of a fixture, in read order of the decoded image.
fn pixels(name: &str, size: (u32, u32)) -> Vec<[f32; 4]> {
    f32_pixels("hdr", name, MAX_ALLOC, size)
}

// Driver golden: the three writings of a line and the two format signatures yield, value by
// value, the same image. Lossless means: not one mantissa bit of difference.
#[test]
fn the_three_writings_of_a_line_yield_the_reference_values() {
    for name in ["flat.hdr", "rle-old.hdr", "signature-rgbe.hdr"] {
        assert_eq!(pixels(name, (4, 2)), REFERENCE_4X2.to_vec(), "{name}");
    }
    assert_eq!(
        pixels("rle-new.hdr", (8, 1)),
        REFERENCE_8X1.to_vec(),
        "component compression yields the same image as the others"
    );
}

// Driver contract: what it claims, and what it refuses by naming it. An HDR outside the subset
// lets the engine fall back on its white; it interrupts no compilation.
#[test]
fn what_leaves_the_subset_comes_out_as_a_report_reason_never_as_a_panic() {
    assert_claims("hdr", "image/vnd.radiance", &["hdr", "rgbe", "pic", "HDR"]);
    assert_refusals(
        "hdr",
        MAX_ALLOC,
        &[
            ("xyze.hdr", "hdr-format-unsupported"),
            ("bottom-up.hdr", "hdr-orientation-unsupported"),
            ("truncated.hdr", "hdr-data-truncated"),
        ],
    );
    // Without a signature, the driver claims nothing: better an unknown format than bytes
    // stolen from a neighbour.
    assert!(registry::by_head(b"#?AUTRECHOSE\n").is_none());
}

// Driver contract: the allocation ceiling counts sixteen bytes per pixel, those of the float
// variant. An image that does not fit is a named refusal, never an allocation attempted.
#[test]
fn the_allocation_ceiling_counts_sixteen_bytes_per_pixel() {
    // Eight float pixels weigh one hundred and twenty-eight bytes.
    assert_ceiling("hdr", "flat.hdr", 128, "hdr-image-too-large");
}
