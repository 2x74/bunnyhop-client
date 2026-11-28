//! Switchable light styles (lightstyles.ts). A map's logic turns named lights on and off, which rescales the lightmap
//! pages of their style and the light that models take. The lights and every style's fixed value are found once per
//! map; each frame only those lights' on/off states are read, without allocating, and the atlas is recomposed only
//! when a style's value changed. The core rewrites only the faces of the styles that changed and says where, so the
//! renderer uploads only those blocks.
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
        Self { lights, fixed, applied: None }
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
