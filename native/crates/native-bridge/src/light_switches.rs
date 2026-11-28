//! Switchable light styles (lightstyles.ts). A map's logic turns named lights on and off, which rescales the lightmap
//! pages of their style and the light that models take. The lights and every style's fixed value are found once per
//! map; each frame only those lights' on/off states are read, without allocating, and the atlas is recomposed only
//! when a style's value changed. The renderer then uploads only the atlas rows that differ from what it holds.
use bunnyhop_core::game::Game;
use bunnyhop_core::lightmap::{LIGHT_STYLE_PATTERNS, light_style_pattern};

pub(crate) const STYLE_COUNT: usize = 64;
const FIRST_SWITCHABLE_STYLE: i64 = 32;
const UNSTYLED_VALUE: f32 = 256.0 / 264.0;

/// A `light` or `light_spot` with a targetname and a style from 32 to 63.
#[derive(Clone, Copy)]
struct SwitchableLight {
    entity: usize,
    style: usize,
    lit: f32,
    starts_on: bool,
    /// Whether the simulation reports this entity's state (an effect entity); otherwise it keeps its spawn state.
    switches: bool,
}

/// A switchable style's values: now, at spawn, and with its lights on. A style is lit while any of its lights is.
#[derive(Clone, Copy, Default)]
pub(crate) struct StyleLevels {
    pub now: f32,
    pub spawn: f32,
    pub on: f32,
}

pub(crate) struct StyleValues {
    pub values: [f32; STYLE_COUNT],
    pub levels: [Option<StyleLevels>; STYLE_COUNT],
}

pub(crate) struct LightSwitches {
    lights: Vec<SwitchableLight>,
    fixed: [f32; STYLE_COUNT],
    applied: Option<[f32; STYLE_COUNT]>,
    pub handed_out: HandedOutAtlas,
}

impl LightSwitches {
    pub fn new(game: &Game) -> Self {
        let mut fixed = [UNSTYLED_VALUE; STYLE_COUNT];
        for (style, pattern) in LIGHT_STYLE_PATTERNS.iter().enumerate() {
            fixed[style] = light_style_pattern(pattern);
        }
        fixed[STYLE_COUNT - 1] = 0.;
        let reported: Vec<usize> = game.effect_states().into_iter().map(|(entity, _)| entity).collect();
        let mut lights = Vec::new();
        for (entity, e) in game.entities.iter().enumerate() {
            if !matches!(e.classname().to_ascii_lowercase().as_str(), "light" | "light_spot") {
                continue;
            }
            let style = e.int("style");
            if !(FIRST_SWITCHABLE_STYLE..STYLE_COUNT as i64).contains(&style) || e.get("targetname").is_none() {
                continue;
            }
            let preset = e.int("defaultstyle");
            let pattern = e.get("pattern").filter(|p| !p.is_empty()).unwrap_or_else(|| {
                LIGHT_STYLE_PATTERNS.get(preset.max(0) as usize).copied().unwrap_or("m")
            });
            lights.push(SwitchableLight {
                entity,
                style: style as usize,
                lit: light_style_pattern(pattern),
                starts_on: e.int("spawnflags") & 1 == 0,
                switches: reported.contains(&entity),
            });
        }
        Self { lights, fixed, applied: None, handed_out: HandedOutAtlas::default() }
    }

    /// Every style's value now, and the levels of the styles that have switchable lights.
    pub fn read(&self, game: &Game) -> StyleValues {
        let mut levels: [Option<StyleLevels>; STYLE_COUNT] = [None; STYLE_COUNT];
        for light in &self.lights {
            let on = if light.switches { game.entity_visible(light.entity) } else { light.starts_on };
            let level = levels[light.style].get_or_insert_with(StyleLevels::default);
            level.now = level.now.max(if on { light.lit } else { 0. });
            level.spawn = level.spawn.max(if light.starts_on { light.lit } else { 0. });
            level.on = level.on.max(light.lit);
        }
        let mut values = self.fixed;
        for (style, level) in levels.iter().enumerate() {
            if let Some(level) = level {
                values[style] = level.now;
            }
        }
        StyleValues { values, levels }
    }

    /// Records `values` as applied; false when they are the ones applied last time.
    pub fn take(&mut self, values: &[f32; STYLE_COUNT]) -> bool {
        if self.applied.as_ref() == Some(values) {
            return false;
        }
        self.applied = Some(*values);
        true
    }
}

/// The atlas as the renderer last received it, and the rectangles where the latest atlas differed from it.
#[derive(Default)]
pub(crate) struct HandedOutAtlas {
    rgba: Vec<u8>,
    /// (x, y, width, height) in texels, flattened for the C ABI.
    pub rects: Vec<u32>,
}

/// Changed rows closer than this go up as one rectangle; the unchanged texels inside it are already equal.
const MERGE_GAP_ROWS: usize = 8;

/// Changed rows being gathered into one rectangle: rows first..=last, texels left..=right.
struct Run {
    first: usize,
    last: usize,
    left: usize,
    right: usize,
}

impl HandedOutAtlas {
    /// The renderer received the whole atlas.
    pub fn hand_out(&mut self, rgba: &[u8]) {
        self.rgba.clear();
        self.rgba.extend_from_slice(rgba);
    }

    /// Fills `rects` with where `rgba` differs from what the renderer holds; it now holds them.
    pub fn hand_out_changed_rects(&mut self, rgba: &[u8], width: u32) {
        self.rects.clear();
        let stride = width as usize * 4;
        if stride == 0 || rgba.len() % stride != 0 {
            return;
        }
        let rows = rgba.len() / stride;
        if self.rgba.len() != rgba.len() {
            self.hand_out(rgba);
            self.rects.extend([0, 0, width, rows as u32]);
            return;
        }
        let mut run: Option<Run> = None;
        for row in 0..rows {
            let span = row * stride..(row + 1) * stride;
            let (now, held) = (&rgba[span.clone()], &mut self.rgba[span]);
            if now == &held[..] {
                continue;
            }
            let (left, right) = differing_bytes(now, held);
            held.copy_from_slice(now);
            let (left, right) = (left / 4, right / 4);
            run = match run {
                Some(r) if row - r.last <= MERGE_GAP_ROWS => {
                    Some(Run { first: r.first, last: row, left: r.left.min(left), right: r.right.max(right) })
                }
                Some(r) => {
                    self.push(&r);
                    Some(Run { first: row, last: row, left, right })
                }
                None => Some(Run { first: row, last: row, left, right }),
            };
        }
        if let Some(r) = run {
            self.push(&r);
        }
    }

    fn push(&mut self, run: &Run) {
        self.rects.extend([
            run.left as u32,
            run.first as u32,
            (run.right + 1 - run.left) as u32,
            (run.last + 1 - run.first) as u32,
        ]);
    }
}

/// The first and last byte where two equal-length rows differ (they do differ), comparing a block at a time.
fn differing_bytes(a: &[u8], b: &[u8]) -> (usize, usize) {
    const BLOCK: usize = 64;
    let blocks = a.len().div_ceil(BLOCK);
    let block = |i: usize| i * BLOCK..((i + 1) * BLOCK).min(a.len());
    let differs = |i: &usize| a[block(*i)] != b[block(*i)];
    let first_block = (0..blocks).find(differs).unwrap_or(0);
    let last_block = (first_block..blocks).rev().find(differs).unwrap_or(first_block);
    let (first, last) = (block(first_block), block(last_block));
    let left = first.clone().find(|&i| a[i] != b[i]).unwrap_or(first.start);
    let right = last.clone().rev().find(|&i| a[i] != b[i]).unwrap_or(last.end - 1);
    (left, right)
}
