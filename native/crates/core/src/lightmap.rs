//! Lightmap atlas: packs every lit face's style-0 lightmap into one RGBA8 texture.
//!
//! Samples are Source RGBExp32 (`c * 2^exp / 255` = linear light, 1.0 = full brightness), encoded the way
//! CS:S draws them:
//! - Maps with HDR lighting (CS:S runs them with `mat_hdr_level 2`) use the HDR lump as plain linear light,
//!   stored sRGB-encoded at `HDR_SCALE` so the overbright range up to `1 / HDR_SCALE` survives in 8 bits.
//! - LDR-only maps use Source's LDR lightmap texels exactly (`lineartolightmap`, mathlib/color_conversion.cpp):
//!   `0.5 * L^(1/2.2)`, which the GPU then decodes as sRGB and scales by 2^2.2. The sRGB/2.2 mismatch lifts dark
//!   luxels (about 2.3x at L = 0.01, none from L = 0.5 up); that lift is part of how LDR maps look in CS:S.
//!
//! Either way the client multiplies the decoded texel by `1 / scale`. Only style 0 is used (switchable light
//! styles are ignored), and only the first (non-bumped) lightmap of bumpmapped faces.

use playsrc_bsp::{Bsp, Face, LightSample, LumpData, TextureInfo};

/// Atlas scale for HDR (linear) lightmaps.
pub const HDR_SCALE: f32 = 0.25;
/// Atlas scale for LDR lightmaps: Source's overbright 2 in linear space, 2^-2.2.
pub const LDR_SCALE: f32 = 0.217_637_64;
/// `mat_monitorgamma` / BuildGammaTable's gamma for the LDR lightmap table.
const LDR_GAMMA: f32 = 2.2;
const SURF_NOLIGHT: i32 = 0x400;
const BORDER: u32 = 1;
const WHITE_BLOCK: u32 = 4;

/// Top-left of a face's luxel block inside the atlas (border excluded).
#[derive(Clone, Copy, Debug)]
pub struct LightmapRect {
    pub x: u32,
    pub y: u32,
}

#[derive(Default)]
pub struct Atlas {
    pub width: u32,
    pub height: u32,
    pub rgba: Vec<u8>,
    /// Built from the HDR lump (CS:S would use HDR rendering: auto exposure and bloom).
    pub hdr: bool,
    /// Multiply the sRGB-decoded texel by `1 / scale` for linear light.
    pub scale: f32,
}

pub struct Built {
    pub atlas: Atlas,
    /// Per face index; `None` = render fullbright.
    pub rects: Vec<Option<LightmapRect>>,
    /// Atlas UV of a block of full-brightness texels (for unlit faces).
    pub white_uv: [f32; 2],
}

fn linear_to_srgb(v: f32) -> u8 {
    let v = v.clamp(0.0, 1.0);
    let s = if v <= 0.003_130_8 { v * 12.92 } else { 1.055 * v.powf(1.0 / 2.4) - 0.055 };
    (s * 255.0 + 0.5) as u8
}

/// Lookup table over the 8-bit mantissa for each exponent in the commonly used range.
struct Encoder {
    table: Vec<[u8; 256]>,
}

impl Encoder {
    const MIN_EXP: i32 = -32;
    const MAX_EXP: i32 = 16;

    fn new(hdr: bool) -> Self {
        let table = (Self::MIN_EXP..=Self::MAX_EXP)
            .map(|e| {
                let mut row = [0u8; 256];
                for (c, out) in row.iter_mut().enumerate() {
                    *out = encode(c as f32 * 2f32.powi(e) / 255.0, hdr);
                }
                row
            })
            .collect();
        Self { table }
    }

    fn encode(&self, s: &LightSample) -> [u8; 4] {
        let e = (s.exponent as i32).clamp(Self::MIN_EXP, Self::MAX_EXP);
        let row = &self.table[(e - Self::MIN_EXP) as usize];
        [row[s.red as usize], row[s.green as usize], row[s.blue as usize], 255]
    }
}

/// One linear-light channel as an atlas byte.
fn encode(linear: f32, hdr: bool) -> u8 {
    if hdr {
        return linear_to_srgb(linear * HDR_SCALE);
    }
    // BuildGammaTable: index = linear * 1024 (clamped to the table), (i / 1024)^(1/gamma) * 255 * 0.5, rounded.
    let i = (linear * 1024.0).round().clamp(0.0, 4091.0);
    ((i / 1024.0).powf(1.0 / LDR_GAMMA) * 255.0 * 0.5).round().clamp(0.0, 255.0) as u8
}

pub fn build(bsp: &Bsp, faces: &[Face], texinfo: &[TextureInfo]) -> Built {
    // A differently sized HDR lump would not match the faces, so it is only used when the sizes agree or it's the
    // only one.
    let ldr: &[LightSample] = crate::lump!(bsp, playsrc_bsp::LIGHTING, Lighting);
    let hdr_lump: &[LightSample] = crate::lump!(bsp, playsrc_bsp::LIGHTING_HDR, Lighting);
    let mut hdr = !hdr_lump.is_empty() && (ldr.is_empty() || hdr_lump.len() == ldr.len());
    let mut lighting = if hdr { hdr_lump } else { ldr };
    // CS:GO (v21) lighting is kept raw by the BSP crate (face offsets are byte offsets there, not sample
    // indices): copy each face's style-0 samples into one contiguous array and index that instead.
    let csgo = bsp.profile == playsrc_bsp::Profile::CsgoV21;
    let mut csgo_samples: Vec<LightSample> = Vec::new();
    let csgo_raw: &[u8] = if csgo {
        let raw = |i| bsp.lump(i).map(|l| l.bytes(bsp)).unwrap_or(&[]);
        // CS:GO only renders HDR.
        hdr = !raw(playsrc_bsp::LIGHTING_HDR).is_empty();
        if hdr { raw(playsrc_bsp::LIGHTING_HDR) } else { raw(playsrc_bsp::LIGHTING) }
    } else {
        &[]
    };

    // The HDR lump is indexed by the HDR face lump's offsets and styles (the engine draws HDR with LUMP_FACES_HDR).
    // They usually equal the LDR faces', but an HDR-only compile (empty LDR lighting: bhop_2_S4RO, bhop_alt_jestas,
    // bhop_dust_temple, bhop_mourning) leaves every LDR face at offset 0 with styles 0, which drew one face's luxels
    // across the whole map. Geometry and luxel sizes are the same in both lumps.
    let hdr_faces: &[Face] = crate::lump!(bsp, playsrc_bsp::FACES_HDR, Faces);
    let light_faces = if hdr && hdr_faces.len() == faces.len() { hdr_faces } else { faces };

    // (face index, luxel width, luxel height, first sample)
    let mut items: Vec<(usize, u32, u32, usize)> = Vec::new();
    for (fi, (f, lf)) in faces.iter().zip(light_faces).enumerate() {
        let Some(ti) = texinfo.get(f.texture_info_index.max(0) as usize) else { continue };
        if f.texture_info_index < 0 || ti.flags & SURF_NOLIGHT != 0 || lf.light_offset < 0 || lf.styles[0] == 255 {
            continue;
        }
        let f = lf;
        let (w, h) = (f.lightmap_size[0] + 1, f.lightmap_size[1] + 1);
        if w <= 0 || h <= 0 || w > 1024 || h > 1024 {
            continue;
        }
        if csgo {
            let Some(samples) = playsrc_bsp::csgo_light_samples(csgo_raw, f.light_offset as usize, (w * h) as usize) else { continue };
            items.push((fi, w as u32, h as u32, csgo_samples.len()));
            csgo_samples.extend(samples);
            continue;
        }
        let first = f.light_offset as usize / 4;
        if first + (w * h) as usize > lighting.len() {
            continue;
        }
        items.push((fi, w as u32, h as u32, first));
    }
    if csgo {
        lighting = &csgo_samples;
    }
    // Maps compiled without any light entity get black (or near-black ambient) lightmaps from VRAD; Source shows
    // them fullbright (bhop_stairs, bhop_mp_stairs, bhop_2_easy, bhop_redwood, ...). Treat "no visibly lit luxel"
    // like "no lighting data".
    if is_unlit(&items, lighting) {
        items.clear();
    }
    items.sort_by(|a, b| b.2.cmp(&a.2).then(b.1.cmp(&a.1)));

    let area: u64 = items.iter().map(|i| ((i.1 + 2 * BORDER) * (i.2 + 2 * BORDER)) as u64).sum::<u64>() + 64;
    let mut width = ((area as f64 * 1.15).sqrt() as u32).next_power_of_two().clamp(256, 4096);
    let (positions, height) = loop {
        let (pos, h) = pack(&items, width);
        if h <= width.max(4096) || width >= 16384 {
            break (pos, h);
        }
        width *= 2;
    };
    let height = height.max(WHITE_BLOCK).next_multiple_of(4);

    let scale = if hdr { HDR_SCALE } else { LDR_SCALE };
    let mut atlas = Atlas { width, height, rgba: vec![0; (width * height * 4) as usize], hdr, scale };
    let enc = Encoder::new(hdr);
    let white = encode(1.0, hdr);
    for y in 0..WHITE_BLOCK {
        for x in 0..WHITE_BLOCK {
            let o = ((y * width + x) * 4) as usize;
            atlas.rgba[o..o + 4].copy_from_slice(&[white, white, white, 255]);
        }
    }

    let mut rects = vec![None; faces.len()];
    for (&(fi, w, h, first), &(px, py)) in items.iter().zip(&positions) {
        let samples = &lighting[first..first + (w * h) as usize];
        for y in 0..h + 2 * BORDER {
            let sy = (y as i32 - BORDER as i32).clamp(0, h as i32 - 1) as u32;
            for x in 0..w + 2 * BORDER {
                let sx = (x as i32 - BORDER as i32).clamp(0, w as i32 - 1) as u32;
                let o = (((py + y) * width + px + x) * 4) as usize;
                atlas.rgba[o..o + 4].copy_from_slice(&enc.encode(&samples[(sy * w + sx) as usize]));
            }
        }
        rects[fi] = Some(LightmapRect { x: px + BORDER, y: py + BORDER });
    }

    let half = WHITE_BLOCK as f32 / 2.0;
    Built { white_uv: [half / width as f32, half / height as f32], atlas, rects }
}

/// True if no face's lightmap has a visibly lit luxel. VRAD with no light entities writes all-zero (or
/// near-zero ambient, e.g. `204 * 2^-11`) lightmaps; Source shows such maps fullbright.
fn is_unlit(items: &[(usize, u32, u32, usize)], lighting: &[LightSample]) -> bool {
    const VISIBLE: f32 = 1.0 / 255.0;
    let lit = |s: &LightSample| (s.red.max(s.green).max(s.blue) as f32) * 2f32.powi(s.exponent as i32) / 255.0 >= VISIBLE;
    !items.is_empty() && items.iter().all(|&(_, w, h, first)| !lighting[first..first + (w * h) as usize].iter().any(lit))
}

/// Shelf packing (items pre-sorted by height). Returns top-left positions incl. border, and used height.
fn pack(items: &[(usize, u32, u32, usize)], width: u32) -> (Vec<(u32, u32)>, u32) {
    let mut out = Vec::with_capacity(items.len());
    // The first shelf starts after the reserved white block.
    let (mut x, mut y, mut shelf_h) = (WHITE_BLOCK, 0u32, WHITE_BLOCK);
    for &(_, w, h, _) in items {
        let (bw, bh) = (w + 2 * BORDER, h + 2 * BORDER);
        if x + bw > width {
            y += shelf_h;
            x = 0;
            shelf_h = 0;
        }
        out.push((x, y));
        x += bw;
        shelf_h = shelf_h.max(bh);
    }
    (out, y + shelf_h)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(v: u8) -> LightSample {
        LightSample { red: v, green: v, blue: v, exponent: 0 }
    }

    #[test]
    fn ldr_texels_match_source_table() {
        // lineartolightmap with gamma 2.2 and overbright 2.
        assert_eq!(encode(0.0, false), 0);
        assert_eq!(encode(1.0, false), 128);
        assert_eq!(encode(0.01, false), 16);
        // The table stops at 4x overbright.
        assert_eq!(encode(4.0, false), 239);
        assert_eq!(encode(100.0, false), 239);
        // Decoding as sRGB and dividing by LDR_SCALE gives back full light at 1.0.
        let srgb = |b: u8| ((b as f32 / 255.0 + 0.055) / 1.055).powf(2.4);
        assert!((srgb(128) / LDR_SCALE - 1.0).abs() < 0.02);
    }

    #[test]
    fn hdr_texels_are_linear() {
        assert_eq!(encode(1.0, true), linear_to_srgb(0.25));
        assert_eq!(encode(4.0, true), 255);
        assert!(encode(0.5, true) < encode(1.0, true));
    }

    #[test]
    fn all_black_lighting_is_unlit() {
        let black = vec![sample(0); 8];
        assert!(is_unlit(&[(0, 2, 2, 0), (1, 2, 2, 4)], &black));
        let mut lit = black.clone();
        lit[5] = sample(3);
        assert!(!is_unlit(&[(0, 2, 2, 0), (1, 2, 2, 4)], &lit));
        // bhop_redwood: no lights, VRAD's near-zero ambient everywhere.
        let ambient = vec![LightSample { red: 204, green: 204, blue: 204, exponent: -11 }; 8];
        assert!(is_unlit(&[(0, 2, 2, 0), (1, 2, 2, 4)], &ambient));
        let dim = vec![LightSample { red: 40, green: 30, blue: 20, exponent: -2 }; 8];
        assert!(!is_unlit(&[(0, 2, 2, 0), (1, 2, 2, 4)], &dim));
        // No lightmapped faces at all: nothing to decide (already fullbright).
        assert!(!is_unlit(&[], &black));
    }
}

/// Optional client presentation layer for switchable/animated light pages. It leaves the movement mesh and the
/// canonical style-0 atlas builder unchanged. Rectangles come from that builder, so UVs and packing cannot drift.
///
/// A style value change rewrites only the faces that carry that style, and reports their blocks as rectangles for a
/// partial texture upload. The bytes are the same as recomposing every styled face (`recompose_all`).
pub struct StyleAtlas {
    faces: Vec<StyleFace>,
    width: u32,
    height: u32,
    previous: Option<[f32; STYLE_VALUES]>,
    /// `2^e / 255` per RGBExp32 exponent, as the recompose computed it for every sample.
    exponent_scale: [f32; EXPONENT_STEPS],
    /// `encode(i / 1024, false)` for every LDR table index, so an LDR texel costs a lookup instead of a `powf`.
    ldr_table: Vec<u8>,
    /// What the last `apply` rewrote, as (x, y, width, height) texels.
    changed: Vec<[u32; 4]>,
    switches: Option<Box<SwitchCache>>,
}
struct StyleFace {
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    styles: Vec<u8>,
    pages: Vec<Vec<LightSample>>,
    /// Bit `s` set for each style `s` below STYLE_VALUES the face carries.
    style_mask: u64,
}

/// Style values the clients pass in; styles past them keep UNSTYLED_VALUE.
const STYLE_VALUES: usize = 64;
const UNSTYLED_VALUE: f32 = 256. / 264.;
const EXPONENT_STEPS: usize = (Encoder::MAX_EXP - Encoder::MIN_EXP + 1) as usize;
/// Entries in Source's LDR lightmap table (`encode` clamps the index to 4091).
const LDR_TABLE_LEN: usize = 4092;
/// Texels between two rewritten blocks on one shelf that are cheaper to upload again than to split the upload over
/// (the web's lightstyles.ts MERGE_GAP).
const MERGE_GAP_TEXELS: u32 = 64;
/// Texels a joined upload may carry that neither rectangle needed (16 KB).
const MERGE_WASTE_TEXELS: u64 = 4096;
/// Bound on the light pages kept for recomposing, in samples.
const MAX_PAGE_SAMPLES: usize = 16_777_216;

// A face with two switches needs four exact blocks, even if the map has thirty switches.
// Include the gutters so switching a light never leaves a seam under linear filtering.
const SWITCH_CACHE_BYTES: usize = 16 * 1024 * 1024;

struct SwitchCache {
    all_on: [f32; STYLE_VALUES],
    switchable: u64,
    hdr: bool,
    offsets: Vec<u32>,
    pixels: Vec<u8>,
}

impl SwitchCache {
    fn state(&self, levels: &[f32; STYLE_VALUES]) -> Option<u64> {
        let mut different = changed_style_mask(&self.all_on, levels);
        let off = different;
        if different & !self.switchable != 0 {
            return None;
        }
        while different != 0 {
            if levels[different.trailing_zeros() as usize] != 0. {
                return None;
            }
            different &= different - 1;
        }
        Some(off)
    }

    fn copy(&self, index: usize, face: &StyleFace, off: u64, atlas: &mut Atlas) {
        let mut switches = self.switchable & face.style_mask;
        let mut variant = 0;
        let mut bit = 1;
        while switches != 0 {
            if off & (1 << switches.trailing_zeros()) != 0 {
                variant |= bit;
            }
            switches &= switches - 1;
            bit *= 2;
        }
        let row_bytes = (face.w + 2) as usize * 4;
        let bytes = row_bytes * (face.h + 2) as usize;
        let start = self.offsets[index] as usize + variant * bytes;
        let mut dest = ((face.y - 1) * atlas.width + face.x - 1) as usize * 4;
        for row in self.pixels[start..start + bytes].chunks_exact(row_bytes) {
            atlas.rgba[dest..dest + row_bytes].copy_from_slice(row);
            dest += atlas.width as usize * 4;
        }
    }
}

impl StyleAtlas {
    pub fn new(bsp: &Bsp) -> Option<Self> {
        if bsp.profile == playsrc_bsp::Profile::CsgoV21 {
            return None;
        }
        let faces: &[Face] = crate::lump!(bsp, playsrc_bsp::FACES, Faces);
        let texinfo: &[TextureInfo] = crate::lump!(bsp, playsrc_bsp::TEXINFO, TextureInfo);
        if !faces.iter().any(|f| f.styles[0] != 255 && (f.styles[0] != 0 || f.styles[1] != 255)) {
            return None;
        }
        let built = build(bsp, faces, texinfo);
        let lighting: &[LightSample] = if built.atlas.hdr {
            crate::lump!(bsp, playsrc_bsp::LIGHTING_HDR, Lighting)
        } else {
            crate::lump!(bsp, playsrc_bsp::LIGHTING, Lighting)
        };
        let mut work = Vec::new();
        let mut total = 0usize;
        for (i, f) in faces.iter().enumerate() {
            let Some(rect) = built.rects[i] else { continue };
            let styles = f.styles.iter().copied().take_while(|&s| s != 255).collect::<Vec<_>>();
            if styles.is_empty() || styles == [0] {
                continue;
            }
            let Some(ti) = texinfo.get(f.texture_info_index.max(0) as usize) else { continue };
            let (w, h) = ((f.lightmap_size[0] + 1) as u32, (f.lightmap_size[1] + 1) as u32);
            let n = (w * h) as usize;
            let stride = n * if ti.flags & 0x800 != 0 { 4 } else { 1 };
            let first = f.light_offset as usize / 4;
            if first.checked_add((styles.len() - 1) * stride + n).is_none_or(|end| end > lighting.len()) {
                continue;
            }
            total += n * styles.len();
            // Bound optional presentation memory, never compromise map loading.
            if total > MAX_PAGE_SAMPLES {
                return None;
            }
            let pages = (0..styles.len()).map(|s| lighting[first + s * stride..first + s * stride + n].to_vec()).collect();
            let style_mask = styles.iter().filter(|&&s| (s as usize) < STYLE_VALUES).fold(0, |mask, &s| mask | 1 << s);
            work.push(StyleFace { x: rect.x, y: rect.y, w, h, styles, pages, style_mask });
        }
        if work.is_empty() {
            return None;
        }
        Some(Self::from_faces(work, built.atlas.width, built.atlas.height, built.atlas.hdr))
    }

    fn from_faces(faces: Vec<StyleFace>, width: u32, height: u32, hdr: bool) -> Self {
        let mut exponent_scale = [0f32; EXPONENT_STEPS];
        for (step, scale) in exponent_scale.iter_mut().enumerate() {
            *scale = 2f32.powi(Encoder::MIN_EXP + step as i32) / 255.;
        }
        // The index is already rounded, so `i / 1024 * 1024` gives it back exactly inside `encode`.
        let ldr_table = if hdr { Vec::new() } else { (0..LDR_TABLE_LEN).map(|i| encode(i as f32 / 1024., false)).collect() };
        let changed = Vec::with_capacity(faces.len());
        Self { faces, width, height, previous: None, exponent_scale, ldr_table, changed, switches: None }
    }

    pub fn has_switch_cache(&self) -> bool {
        self.switches.is_some()
    }

    /// Optional at map load. Unexpected weights and oversized maps keep the normal compositor.
    /// Returns bytes reserved, or zero when there is no useful cache.
    pub fn prepare_switches(
        &mut self,
        initial: &[f32; STYLE_VALUES],
        on: &[Option<f32>; STYLE_VALUES],
        hdr: bool,
    ) -> usize {
        self.switches = None;
        let mut all_on = *initial;
        let mut switchable = 0u64;
        for (style, &value) in on.iter().enumerate() {
            if let Some(value) = value {
                all_on[style] = value;
                switchable |= 1 << style;
            }
        }
        let overhead = size_of::<SwitchCache>() + self.faces.len() * size_of::<u32>();
        if overhead >= SWITCH_CACHE_BYTES || switchable == 0 {
            return 0;
        }
        let mut bytes = 0;
        for face in &self.faces {
            let mask = face.style_mask & switchable;
            if mask != 0 {
                let block = (face.w + 2) as usize * (face.h + 2) as usize * 4;
                bytes += block << mask.count_ones();
                if bytes > SWITCH_CACHE_BYTES - overhead {
                    return 0;
                }
            }
        }
        let mut pixels = Vec::new();
        let mut offsets = Vec::new();
        if bytes == 0
            || pixels.try_reserve_exact(bytes).is_err()
            || offsets.try_reserve_exact(self.faces.len()).is_err()
        {
            return 0;
        }
        for face in &self.faces {
            offsets.push(pixels.len() as u32);
            let mask = face.style_mask & switchable;
            if mask == 0 {
                continue;
            }
            let stride = (face.w + 2) as usize * 4;
            for variant in 0..1usize << mask.count_ones() {
                let mut values = all_on;
                let mut remaining = mask;
                let mut bit = 1;
                while remaining != 0 {
                    if variant & bit != 0 {
                        values[remaining.trailing_zeros() as usize] = 0.;
                    }
                    remaining &= remaining - 1;
                    bit *= 2;
                }
                let start = pixels.len();
                pixels.resize(start + stride * (face.h + 2) as usize, 0);
                self.write_block(face, &mut pixels[start..], stride, hdr, &values);
            }
        }
        self.switches = Some(Box::new(SwitchCache { all_on, switchable, hdr, offsets, pixels }));
        bytes + overhead
    }

    /// Rewrites the styled faces whose style values changed since the last call (every styled face the first time);
    /// false when nothing changed. `changed_rects` then says where.
    pub fn apply(&mut self, atlas: &mut Atlas, values: &[f32; STYLE_VALUES]) -> bool {
        if self.width != atlas.width || self.height != atlas.height || self.previous.as_ref() == Some(values) {
            return false;
        }
        let changed_styles = match &self.previous {
            Some(previous) => changed_style_mask(previous, values),
            None => u64::MAX,
        };
        let every_face = self.previous.is_none();
        let cached = self.switches.as_ref().filter(|cache| cache.hdr == atlas.hdr)
            .and_then(|cache| cache.state(values).map(|off| (cache, off)));
        self.changed.clear();
        for (index, face) in self.faces.iter().enumerate() {
            if !every_face && face.style_mask & changed_styles == 0 {
                continue;
            }
            if let Some((cache, off)) = cached.filter(|(cache, _)| face.style_mask & cache.switchable != 0) {
                cache.copy(index, face, off, atlas);
            } else {
                self.write_face(face, atlas, values);
            }
            self.changed.push([face.x - 1, face.y - 1, face.w + 2, face.h + 2]);
        }
        merge_along_shelves(&mut self.changed);
        merge_close_rects(&mut self.changed);
        self.previous = Some(*values);
        true
    }

    /// Where the last `apply` that returned true rewrote the atlas: (x, y, width, height) texels, each a run of face
    /// blocks with their borders along one packing shelf. Texels inside a rectangle that were not rewritten are
    /// unchanged, so uploading the rectangles brings a copy of the previous atlas up to date.
    pub fn changed_rects(&self) -> &[[u32; 4]] {
        &self.changed
    }

    /// Recomposes every styled face, the way `apply` worked before it tracked changed styles. Kept as the reference
    /// the incremental path is tested against.
    pub fn recompose_all(&mut self, atlas: &mut Atlas, values: &[f32; STYLE_VALUES]) -> bool {
        if self.width != atlas.width || self.height != atlas.height || self.previous.as_ref() == Some(values) {
            return false;
        }
        for face in &self.faces {
            for y in 0..face.h + 2 {
                let sy = (y as i32 - 1).clamp(0, face.h as i32 - 1) as u32;
                for x in 0..face.w + 2 {
                    let sx = (x as i32 - 1).clamp(0, face.w as i32 - 1) as u32;
                    let sample = (sy * face.w + sx) as usize;
                    let mut linear = [0f32; 3];
                    for (page, &style) in face.pages.iter().zip(&face.styles) {
                        let s = &page[sample];
                        let weight = values.get(style as usize).copied().unwrap_or(UNSTYLED_VALUE).max(0.);
                        let scale = 2f32.powi((s.exponent as i32).clamp(-32, 16)) / 255. * weight;
                        linear[0] += s.red as f32 * scale;
                        linear[1] += s.green as f32 * scale;
                        linear[2] += s.blue as f32 * scale;
                    }
                    let at = (((face.y - 1 + y) * atlas.width + face.x - 1 + x) * 4) as usize;
                    for c in 0..3 {
                        atlas.rgba[at + c] = encode(linear[c], atlas.hdr);
                    }
                    atlas.rgba[at + 3] = 255;
                }
            }
        }
        self.changed.clear();
        self.changed.push([0, 0, self.width, self.height]);
        self.previous = Some(*values);
        true
    }

    /// One face block and its duplicated border: the same f32 operations as `recompose_all`, with the per-sample
    /// `powi` and the LDR `powf` read from tables built from the same expressions.
    fn write_face(&self, face: &StyleFace, atlas: &mut Atlas, values: &[f32; STYLE_VALUES]) {
        let at = ((face.y - 1) * atlas.width + face.x - 1) as usize * 4;
        self.write_block(face, &mut atlas.rgba[at..], atlas.width as usize * 4, atlas.hdr, values);
    }

    fn write_block(&self, face: &StyleFace, rgba: &mut [u8], stride: usize, hdr: bool, values: &[f32; STYLE_VALUES]) {
        let mut weights = [0f32; 4];
        for (weight, &style) in weights.iter_mut().zip(&face.styles) {
            *weight = values.get(style as usize).copied().unwrap_or(UNSTYLED_VALUE).max(0.);
        }
        for y in 0..face.h + 2 {
            let sy = (y as i32 - 1).clamp(0, face.h as i32 - 1) as u32;
            let row = y as usize * stride;
            for x in 0..face.w + 2 {
                let sx = (x as i32 - 1).clamp(0, face.w as i32 - 1) as u32;
                let sample = (sy * face.w + sx) as usize;
                let mut linear = [0f32; 3];
                for (page, &weight) in face.pages.iter().zip(&weights) {
                    let s = &page[sample];
                    let step = (s.exponent as i32).clamp(Encoder::MIN_EXP, Encoder::MAX_EXP) - Encoder::MIN_EXP;
                    let scale = self.exponent_scale[step as usize] * weight;
                    linear[0] += s.red as f32 * scale;
                    linear[1] += s.green as f32 * scale;
                    linear[2] += s.blue as f32 * scale;
                }
                let at = row + x as usize * 4;
                for c in 0..3 {
                    rgba[at + c] = self.encode(linear[c], hdr);
                }
                rgba[at + 3] = 255;
            }
        }
    }

    fn encode(&self, linear: f32, hdr: bool) -> u8 {
        if hdr || self.ldr_table.is_empty() {
            return encode(linear, hdr);
        }
        // `encode`'s LDR index; NaN becomes index 0, which `encode` also turns into 0.
        self.ldr_table[(linear * 1024.).round().clamp(0., (LDR_TABLE_LEN - 1) as f32) as usize]
    }
}

/// Styles whose value differs. NaN never equals itself, so a NaN style is rewritten every time, as before.
fn changed_style_mask(previous: &[f32; STYLE_VALUES], values: &[f32; STYLE_VALUES]) -> u64 {
    let mut mask = 0u64;
    for (style, (old, new)) in previous.iter().zip(values).enumerate() {
        if old != new {
            mask |= 1 << style;
        }
    }
    mask
}

/// Joins face blocks that share a shelf's top and lie within MERGE_GAP_TEXELS of each other, so a change goes up in
/// a few rectangles instead of one per face. Sorting in place keeps a light change free of allocations.
fn merge_along_shelves(rects: &mut Vec<[u32; 4]>) {
    rects.sort_unstable_by_key(|&[x, y, _, _]| (y, x));
    let mut kept = 0;
    for i in 0..rects.len() {
        let [x, y, w, h] = rects[i];
        if kept > 0 {
            let last = &mut rects[kept - 1];
            if last[1] == y && x <= last[0] + last[2] + MERGE_GAP_TEXELS {
                last[2] = (x + w).max(last[0] + last[2]) - last[0];
                last[3] = last[3].max(h);
                continue;
            }
        }
        rects[kept] = [x, y, w, h];
        kept += 1;
    }
    rects.truncate(kept);
}

/// Joins rectangles whose bounding box adds at most MERGE_WASTE_TEXELS that neither covers, until none are left to
/// join. Each upload has a fixed cost in the driver, so a few slightly larger rectangles beat many small ones.
fn merge_close_rects(rects: &mut Vec<[u32; 4]>) {
    let area = |[_, _, w, h]: [u32; 4]| w as u64 * h as u64;
    let mut joined = true;
    while joined {
        joined = false;
        let mut i = 0;
        while i < rects.len() {
            let mut j = i + 1;
            while j < rects.len() {
                let (a, b) = (rects[i], rects[j]);
                let (left, top) = (a[0].min(b[0]), a[1].min(b[1]));
                let (right, bottom) = ((a[0] + a[2]).max(b[0] + b[2]), (a[1] + a[3]).max(b[1] + b[3]));
                let union = [left, top, right - left, bottom - top];
                if area(union) <= area(a) + area(b) + MERGE_WASTE_TEXELS {
                    rects[i] = union;
                    rects.swap_remove(j);
                    joined = true;
                } else {
                    j += 1;
                }
            }
            i += 1;
        }
    }
}

/// Source's canonical light style patterns, averaged for presentation (the web renderer uses the same averages).
pub fn light_style_pattern(pattern: &str) -> f32 {
    let mut sum=0u32;let mut count=0u32;
    for c in pattern.bytes().map(|c|c.to_ascii_lowercase()).filter(|c|c.is_ascii_lowercase()){sum+=(c-b'a') as u32*22;count+=1;}
    if count==0 {256./264.} else {sum as f32/count as f32/264.}
}
pub const LIGHT_STYLE_PATTERNS: [&str;13] = ["m","mmnmmommommnonmmonqnmmo","abcdefghijklmnopqrstuvwxyzyxwvutsrqponmlkjihgfedcba","mmmmmaaaaammmmmaaaaaabcdefgabcdefg","mamamamamama","jklmnopqrstuvwxyzyxwvutsrqponmlkj","nmonqnmomnmomomno","mmmaaaabcdefgmmmmaaaammmaamm","mmmaaammmaaammmabcdefaaaammmmabcdefmmmaaaa","aaaaaaaazzzzzzzz","mmamammmmammamamaaamammma","abcdefghijklmnopqrrqponmlkjihgfedcba","mmnnmmnnnmmnn"];

#[cfg(test)]
mod style_tests {
    use super::*;

    /// Small deterministic generator (xorshift64*), so failures replay.
    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 >> 12;
            self.0 ^= self.0 << 25;
            self.0 ^= self.0 >> 27;
            self.0.wrapping_mul(0x2545_f491_4f6c_dd1d)
        }
        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
    }

    #[test]
    fn pattern_values_match_source() {
        assert_eq!(light_style_pattern("a"), 0.);
        assert_eq!(light_style_pattern("m"), 1.);
        assert_eq!(light_style_pattern("z"), 25. / 12.);
        assert_eq!(light_style_pattern("am"), 0.5);
    }

    #[test]
    fn pages_add_in_linear_space_and_rewrite_borders() {
        let sample = LightSample { red: 64, green: 32, blue: 16, exponent: 0 };
        let face = StyleFace { x: 1, y: 1, w: 1, h: 1, styles: vec![0, 32], pages: vec![vec![sample]; 2], style_mask: 1 | 1 << 32 };
        let mut styles = StyleAtlas::from_faces(vec![face], 3, 3, true);
        let mut atlas = Atlas { width: 3, height: 3, rgba: vec![0; 36], hdr: true, scale: HDR_SCALE };
        let mut values = [0.; 64];
        values[0] = 1.;
        values[32] = 1.;
        assert!(styles.apply(&mut atlas, &values));
        assert!(!styles.apply(&mut atlas, &values));
        for pixel in atlas.rgba.chunks_exact(4) {
            assert_eq!(pixel, &[encode(128. / 255., true), encode(64. / 255., true), encode(32. / 255., true), 255]);
        }
        assert_eq!(styles.changed_rects(), &[[0, 0, 3, 3]]);
        values[32] = 0.;
        assert!(styles.apply(&mut atlas, &values));
        assert_eq!(atlas.rgba[0], encode(64. / 255., true));
    }

    #[test]
    fn ldr_table_matches_encode() {
        let styles = StyleAtlas::from_faces(Vec::new(), 1, 1, false);
        let mut rng = Rng(0x9e37_79b9_7f4a_7c15);
        let check = |linear: f32| assert_eq!(styles.encode(linear, false), encode(linear, false), "{linear:e}");
        for i in 0..=LDR_TABLE_LEN as u32 + 8 {
            let at = i as f32 / 1024.;
            for nearby in [at, at - 0.5 / 1024., at + 0.5 / 1024., f32::from_bits(at.to_bits().saturating_sub(1))] {
                check(nearby);
                check(f32::from_bits(nearby.to_bits() + 1));
            }
        }
        for _ in 0..2_000_000 {
            check(rng.below(5_000_000) as f32 / 1_000_000.);
            check(f32::from_bits(rng.next() as u32));
        }
        for special in [0., -0., -1., f32::NAN, f32::INFINITY, f32::NEG_INFINITY, f32::MIN_POSITIVE, 1e30] {
            check(special);
        }
    }

    /// Faces packed on shelves the way `pack` does, with random pages and up to four styles each.
    fn synthetic(rng: &mut Rng, hdr: bool) -> (StyleAtlas, Atlas) {
        const WIDTH: u32 = 160;
        let mut faces = Vec::new();
        let (mut x, mut y, mut shelf) = (WHITE_BLOCK, 0, WHITE_BLOCK);
        for _ in 0..120 {
            let (w, h) = (1 + rng.below(12) as u32, 1 + rng.below(6) as u32);
            if x + w + 2 > WIDTH {
                y += shelf;
                x = 0;
                shelf = 0;
            }
            let count = 1 + rng.below(4) as usize;
            let mut styles = Vec::new();
            for _ in 0..count {
                // Mostly switchable and pattern styles, sometimes one past the values the clients pass.
                let style = [0, 1 + rng.below(12) as u8, 32 + rng.below(32) as u8, 64 + rng.below(100) as u8][rng.below(4) as usize];
                styles.push(style);
            }
            let pages = styles
                .iter()
                .map(|_| {
                    (0..w * h)
                        .map(|_| {
                            let [red, green, blue, exponent] = (rng.next() as u32).to_le_bytes();
                            let exponent = [exponent as i8, (exponent % 12) as i8 - 8][rng.below(2) as usize];
                            LightSample { red, green, blue, exponent }
                        })
                        .collect()
                })
                .collect();
            let style_mask = styles.iter().filter(|&&s| (s as usize) < STYLE_VALUES).fold(0, |m, &s| m | 1 << s);
            faces.push(StyleFace { x: x + 1, y: y + 1, w, h, styles, pages, style_mask });
            x += w + 2;
            shelf = shelf.max(h + 2);
        }
        let height = (y + shelf).next_multiple_of(4);
        let rgba = (0..WIDTH * height * 4).map(|_| rng.next() as u8).collect();
        let scale = if hdr { HDR_SCALE } else { LDR_SCALE };
        (StyleAtlas::from_faces(faces, WIDTH, height, hdr), Atlas { width: WIDTH, height, rgba, hdr, scale })
    }

    fn copy_rects(texture: &mut [u8], atlas: &Atlas, rects: &[[u32; 4]]) {
        for &[x, y, w, h] in rects {
            assert!(w > 0 && h > 0 && x + w <= atlas.width && y + h <= atlas.height, "rect {x} {y} {w} {h}");
            for row in y..y + h {
                let at = ((row * atlas.width + x) * 4) as usize..((row * atlas.width + x + w) * 4) as usize;
                texture[at.clone()].copy_from_slice(&atlas.rgba[at]);
            }
        }
    }

    /// One step of a light sequence: a few styles take new values (switches, patterns, odd floats), sometimes the
    /// previous values come back, as when a light switches back before the next recompose.
    fn next_values(rng: &mut Rng, values: &mut [f32; 64], previous: &[f32; 64], styles: &[usize]) {
        if rng.below(8) == 0 {
            *values = *previous;
            return;
        }
        for _ in 0..1 + rng.below(3) {
            let style = styles[rng.below(styles.len() as u64) as usize];
            let pattern = light_style_pattern(LIGHT_STYLE_PATTERNS[rng.below(13) as usize]);
            let odd = [-0., -1., f32::NAN, f32::INFINITY, 1e-30, 3.5][rng.below(6) as usize];
            values[style] = [0., 1., pattern, rng.below(1000) as f32 / 400., odd][rng.below(9).min(4) as usize];
        }
    }

    /// Drives `steps` changes through `apply` and through `recompose_all`, and checks after every one that both
    /// atlases hold the same bytes and that a texture updated from the reported rectangles does too.
    fn compare(make: &mut dyn FnMut() -> (StyleAtlas, Atlas), rng: &mut Rng, steps: usize, restart_every: usize) {
        let (mut incremental, mut atlas) = make();
        let (mut reference, mut reference_atlas) = make();
        assert!(atlas.rgba == reference_atlas.rgba);
        let styles: Vec<usize> = (0..STYLE_VALUES).collect();
        let mut values = [UNSTYLED_VALUE; 64];
        for (style, pattern) in LIGHT_STYLE_PATTERNS.iter().enumerate() {
            values[style] = light_style_pattern(pattern);
        }
        let mut texture = atlas.rgba.clone();
        let (mut applied, mut rects, mut rect_texels) = (0, 0, 0u64);
        for step in 0..steps {
            if step > 0 && step % restart_every == 0 {
                (incremental, atlas) = make();
                (reference, reference_atlas) = make();
                texture = atlas.rgba.clone();
            }
            let previous = values;
            if step > 0 {
                next_values(rng, &mut values, &previous, &styles);
            }
            let changed = incremental.apply(&mut atlas, &values);
            assert_eq!(changed, reference.recompose_all(&mut reference_atlas, &values), "step {step}");
            if changed {
                applied += 1;
                rects += incremental.changed_rects().len();
                rect_texels += incremental.changed_rects().iter().map(|r| (r[2] * r[3]) as u64).sum::<u64>();
                copy_rects(&mut texture, &atlas, incremental.changed_rects());
            }
            assert!(atlas.rgba == reference_atlas.rgba, "step {step}: atlas differs from a full recompose");
            assert!(texture == reference_atlas.rgba, "step {step}: texture differs from a full recompose");
        }
        eprintln!("{applied} changes, {:.1} rects and {} texels each", rects as f64 / applied as f64, rect_texels / applied);
    }

    /// Lights a map switches: the blocks prepared at load hold the bytes of a full recompose, on faces with up to four
    /// styles, and any other weight (dimmed, negative, not a number, or another style changing) goes the normal way.
    #[test]
    fn prepared_switches_give_the_bytes_of_a_full_recompose() {
        const FIRST_SWITCH: usize = 32;
        const ODD_WEIGHTS: [f32; 4] = [0.5, -1., f32::NAN, 1. - f32::EPSILON];
        for hdr in [false, true] {
            let mut rng = Rng(0x5151_2027_0912_0001);
            let (mut prepared, mut atlas) = synthetic(&mut Rng(77), hdr);
            let (mut reference, mut reference_atlas) = synthetic(&mut Rng(77), hdr);
            let initial = [UNSTYLED_VALUE; STYLE_VALUES];
            let mut on = [None; STYLE_VALUES];
            assert_eq!(prepared.prepare_switches(&initial, &on, hdr), 0, "nothing to switch");
            on[FIRST_SWITCH..].fill(Some(1.));
            assert!(prepared.prepare_switches(&initial, &on, hdr) > 0);
            let mut texture = atlas.rgba.clone();
            let mut values = initial;
            let mut from_cache = 0;
            for step in 0..800 {
                match rng.below(12) {
                    0 => values[rng.below(13) as usize] = rng.below(1000) as f32 / 400.,
                    1 => values[FIRST_SWITCH + rng.below(32) as usize] = ODD_WEIGHTS[rng.below(4) as usize],
                    2..=4 => {
                        for (style, value) in values.iter_mut().enumerate() {
                            match on[style] {
                                Some(_) if *value == 0. => {}
                                weight => *value = weight.unwrap_or(initial[style]),
                            }
                        }
                    }
                    n => values[FIRST_SWITCH + rng.below(32) as usize] = [0., 1., -0.][n as usize % 3],
                }
                from_cache += prepared.switches.as_ref().unwrap().state(&values).is_some() as u32;
                let changed = prepared.apply(&mut atlas, &values);
                assert_eq!(changed, reference.recompose_all(&mut reference_atlas, &values), "step {step}");
                if changed {
                    copy_rects(&mut texture, &atlas, prepared.changed_rects());
                }
                assert!(atlas.rgba == reference_atlas.rgba, "step {step}: atlas differs from a full recompose");
                assert!(texture == reference_atlas.rgba, "step {step}: texture differs from a full recompose");
            }
            assert!((100..700).contains(&from_cache), "both ways are used, not {from_cache} of 800 prepared");
        }
    }

    #[test]
    fn changed_faces_give_the_bytes_of_a_full_recompose() {
        for hdr in [false, true] {
            let mut rng = Rng(if hdr { 7 } else { 11 });
            let seed = rng.next();
            let mut make = || synthetic(&mut Rng(seed), hdr);
            compare(&mut make, &mut rng, 3000, 700);
        }
    }

    #[test]
    fn shelf_neighbours_go_up_together() {
        // 23 -> 87 is a gap of 64 texels (joined), 91 -> 156 one of 65 (kept apart).
        let mut rects = vec![[156, 0, 10, 5], [5, 0, 10, 8], [20, 0, 3, 3], [87, 0, 4, 4], [5, 9, 7, 7], [0, 9, 3, 2]];
        merge_along_shelves(&mut rects);
        assert_eq!(rects, [[5, 0, 86, 8], [156, 0, 10, 5], [0, 9, 12, 7]]);
    }

    /// Real maps from BH_LIGHT_STYLE_MAPS (paths separated by ':'), e.g. bhop_asylum (LDR) and bhop_boxes_snowy (HDR).
    #[test]
    fn map_light_sequences_give_the_bytes_of_a_full_recompose() {
        let Some(paths) = std::env::var_os("BH_LIGHT_STYLE_MAPS") else {
            eprintln!("SKIP: set BH_LIGHT_STYLE_MAPS");
            return;
        };
        for path in std::env::split_paths(&paths) {
            let bsp = crate::parse_bsp(&std::fs::read(&path).unwrap()).unwrap();
            let faces: &[Face] = crate::lump!(bsp, playsrc_bsp::FACES, Faces);
            let texinfo: &[TextureInfo] = crate::lump!(bsp, playsrc_bsp::TEXINFO, TextureInfo);
            if StyleAtlas::new(&bsp).is_none() {
                eprintln!("SKIP: {} has no styled faces to recompose", path.display());
                continue;
            }
            let make = || (StyleAtlas::new(&bsp).unwrap(), build(&bsp, faces, texinfo).atlas);
            let (styles, atlas) = make();
            let carried = styles.faces.iter().fold(0u64, |mask, face| mask | face.style_mask);
            let carried: Vec<usize> = (0..STYLE_VALUES).filter(|&s| carried & 1 << s != 0).collect();
            eprintln!("{}: {}x{} hdr {} faces {} styles {carried:?}", path.display(), atlas.width, atlas.height, atlas.hdr, styles.faces.len());
            let mut rng = Rng(0x5eed);
            let (mut incremental, mut atlas) = make();
            let (mut reference, mut reference_atlas) = make();
            let mut texture = atlas.rgba.clone();
            let mut values = [UNSTYLED_VALUE; 64];
            let steps = 240;
            for step in 0..steps {
                if step == steps / 2 {
                    // A map restart: everything is rebuilt and the first apply writes every styled face.
                    (incremental, atlas) = make();
                    (reference, reference_atlas) = make();
                    texture = atlas.rgba.clone();
                }
                let previous = values;
                if step > 0 {
                    next_values(&mut rng, &mut values, &previous, &carried);
                }
                let changed = incremental.apply(&mut atlas, &values);
                assert_eq!(changed, reference.recompose_all(&mut reference_atlas, &values), "step {step}");
                if changed {
                    copy_rects(&mut texture, &atlas, incremental.changed_rects());
                }
                assert!(atlas.rgba == reference_atlas.rgba, "step {step}: atlas differs from a full recompose");
                assert!(texture == reference_atlas.rgba, "step {step}: texture differs from a full recompose");
            }
        }
    }
}
