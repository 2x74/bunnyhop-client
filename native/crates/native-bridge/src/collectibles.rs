//! Things to collect: five maps have a door that opens once you have picked up every item of a room (or of the whole
//! map). This counts them for the HUD ("4/11") from what the core already shows, as the website does (collectibles.ts,
//! whose table and rules these are). Display only: nothing here is read by movement, the timer or a recording.
//!
//! Four of the maps rename the player: the item you touch names you after it, the room's entrance names you `start` and
//! takes the items away, and with all of them the door names you `pass`. bhop_cooksassistant runs a script and never
//! renames anyone, so its ingredients are counted where the core touches triggers.
use super::*;
use bunnyhop_core::game::{EVENT_RESPAWNED, EVENT_TELEPORTED};

/// mins, then maxs.
type Bounds = [[f32; 3]; 2];

enum Rule {
    Names { items: &'static [&'static str], start: &'static str, pass: &'static str },
    Boxes { items: &'static [Bounds], clear: &'static [Bounds] },
}

struct CollectMap {
    name: &'static str,
    /// BhItems.kind.
    kind: u32,
    /// Worldspawn values that pin the build: another version of the map shows nothing.
    mins: &'static str,
    maxs: &'static str,
    version: &'static str,
    rule: Rule,
}

const COLLECT_MAPS: [CollectMap; 5] = [
    CollectMap {
        name: "bhop_enlightened",
        kind: 1,
        mins: "-12032 -15584 -15776",
        maxs: "13504 15248 512",
        version: "344",
        rule: Rule::Names {
            items: &["ng1", "ng2", "ng3", "ng4", "ng5", "ng6", "ng7", "ng8", "ng9", "ng10", "ng11"],
            start: "clear",
            pass: "ng0_pass",
        },
    },
    CollectMap {
        name: "bhop_lego3",
        kind: 2,
        mins: "-13216 -4576 -3680",
        maxs: "11136 12288 1856",
        version: "4978",
        rule: Rule::Names { items: &["ng1", "ng2", "ng4"], start: "clear", pass: "ng0_pass" },
    },
    CollectMap {
        name: "bhop_wonderland",
        kind: 3,
        mins: "-11616 -16184 -13814",
        maxs: "12588 15864 2454",
        version: "136",
        rule: Rule::Names { items: &["ng1", "ng2", "ng3"], start: "clear", pass: "ng0_pass" },
    },
    CollectMap {
        name: "bhop_synthetic_fix",
        kind: 4,
        mins: "-15884 -16291 -14628",
        maxs: "15856 16291 13654",
        version: "50",
        rule: Rule::Names { items: &["pot1", "pot2", "pot3"], start: "s3c4", pass: "potpass" },
    },
    CollectMap {
        name: "bhop_cooksassistant",
        kind: 5,
        mins: "0 0 0",
        maxs: "8192 8704 576",
        version: "1085",
        rule: Rule::Boxes {
            items: &[
                [[6016.0, 6292.0, 12.0], [6148.0, 6380.0, 76.0]],
                [[7382.0, 4580.0, 128.0], [7700.0, 4908.0, 192.0]],
                [[1168.0, 6004.0, 164.0], [1768.0, 6788.0, 228.0]],
                [[1864.0, 6724.0, 568.0], [1984.0, 6824.0, 632.0]],
            ],
            clear: &[
                [[5440.0, 832.0, 120.0], [5568.0, 960.0, 238.0]],
                [[5440.0, 832.0, 130.0], [5568.0, 960.0, 194.0]],
            ],
        },
    },
];

/// How long a full count stays after the door is behind you, in ticks (1.5 s at 100 tick).
const LEAVE_TICKS: u32 = 150;
/// CS:S player box half width and heights (the core's hulls).
const HALF_WIDTH: f32 = 16.0;
const STANDING_HEIGHT: f32 = 62.0;
const CROUCHED_HEIGHT: f32 = 45.0;

/// `kind`: 1 light, 2 coin, 3 key, 4 bottle, 5 ingredient. `of` is 0 while there is nothing to show (not in the room
/// yet, or past its door). `picks` goes up with every item picked up in play, never with a load; `picked_tick` is the
/// tick of the last one.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct BhItems {
    pub kind: u32,
    pub have: u32,
    pub of: u32,
    pub picks: u32,
    pub picked_tick: u32,
}

#[derive(Clone, Copy, Default, PartialEq)]
enum Phase {
    /// Not in the room yet, or past its door: nothing to show.
    #[default]
    Away,
    Collecting,
    /// Named as someone who has them all.
    Passed,
}

/// What a checkpoint or a replay keyframe keeps with the simulation's state.
#[derive(Clone, Default)]
pub(crate) struct Held {
    /// A bit for each item.
    items: u32,
    phase: Phase,
    /// Ticks until a passed door's count goes.
    leaving: Option<u32>,
    /// The player's name as last read.
    name: String,
}

pub(crate) struct Collecting {
    map: &'static CollectMap,
    held: Held,
    picks: u32,
    picked_tick: u32,
}

impl Collecting {
    /// The loaded map's items, or None: nothing to collect here, or another build of the map.
    pub fn on(map_name: &str, game: &Game) -> Option<Self> {
        let map = COLLECT_MAPS.iter().find(|m| m.name == map_name)?;
        let world = game.entities.iter().find(|e| e.classname() == "worldspawn")?;
        let same_build = world.get("world_mins") == Some(map.mins)
            && world.get("world_maxs") == Some(map.maxs)
            && world.get("mapversion") == Some(map.version);
        same_build.then(|| Self { map, held: Self::fresh(map), picks: 0, picked_tick: 0 })
    }

    /// A script's list is the whole map's, from the start; a room's count starts at its entrance.
    fn fresh(map: &CollectMap) -> Held {
        let phase = match map.rule {
            Rule::Boxes { .. } => Phase::Collecting,
            Rule::Names { .. } => Phase::Away,
        };
        Held { phase, ..Held::default() }
    }

    fn of(&self) -> u32 {
        match self.map.rule {
            Rule::Names { items, .. } => items.len() as u32,
            Rule::Boxes { items, .. } => items.len() as u32,
        }
    }

    pub fn count(&self) -> BhItems {
        let shown = self.held.phase != Phase::Away;
        BhItems {
            kind: self.map.kind,
            have: if shown { self.held.items.count_ones() } else { 0 },
            of: if shown { self.of() } else { 0 },
            picks: self.picks,
            picked_tick: self.picked_tick,
        }
    }

    pub fn clear(&mut self) {
        self.held = Self::fresh(self.map);
    }

    pub fn held(&self) -> Held {
        self.held.clone()
    }

    pub fn restore(&mut self, held: &Held) {
        self.held.clone_from(held);
    }

    pub fn stepped(&mut self, game: &Game) {
        if game.events & EVENT_RESPAWNED != 0 {
            self.clear();
        }
        match self.map.rule {
            Rule::Boxes { items, clear } => self.touch(game, items, clear),
            Rule::Names { items, start, pass } => {
                let renamed = game.player_name != self.held.name;
                if renamed {
                    self.held.name.clone_from(&game.player_name);
                    self.name(game.tick, items, start, pass);
                }
                let left_name = renamed && self.held.name != pass;
                self.leave(left_name || game.events & EVENT_TELEPORTED != 0);
            }
        }
    }

    /// The map's other names (a stage's fail teleport, "ng0" at the door with some missing) change nothing.
    fn name(&mut self, tick: u32, items: &[&str], start: &str, pass: &str) {
        let name = self.held.name.as_str();
        if let Some(item) = items.iter().position(|n| *n == name) {
            self.pick(tick, 1 << item);
            self.held.phase = Phase::Collecting;
        } else if name == start {
            self.held.items = 0;
            self.held.phase = Phase::Collecting;
        } else if name == pass {
            self.pick(tick, (1 << items.len()) - 1);
            self.held.phase = Phase::Passed;
        } else {
            return;
        }
        self.held.leaving = None;
    }

    /// Past the door the full count stays a moment, then goes.
    fn leave(&mut self, through_the_door: bool) {
        if self.held.phase != Phase::Passed {
            return;
        }
        match &mut self.held.leaving {
            None if through_the_door => self.held.leaving = Some(LEAVE_TICKS),
            None => {}
            Some(ticks) if *ticks > 1 => *ticks -= 1,
            Some(_) => {
                self.held.items = 0;
                self.held.phase = Phase::Away;
                self.held.leaving = None;
            }
        }
    }

    fn touch(&mut self, game: &Game, items: &[Bounds], clear: &[Bounds]) {
        let at = game.touch_origin;
        if at[0].is_nan() {
            return;
        }
        let height = if game.touch_crouched { CROUCHED_HEIGHT } else { STANDING_HEIGHT };
        let player = [
            [at[0] - HALF_WIDTH, at[1] - HALF_WIDTH, at[2]],
            [at[0] + HALF_WIDTH, at[1] + HALF_WIDTH, at[2] + height],
        ];
        let touches = |b: &Bounds| (0..3).all(|i| player[1][i] >= b[0][i] && player[0][i] <= b[1][i]);
        if clear.iter().any(touches) {
            self.held.items = 0;
        }
        for (i, _) in items.iter().enumerate().filter(|(_, b)| touches(b)) {
            self.pick(game.tick, 1 << i);
        }
    }

    fn pick(&mut self, tick: u32, items: u32) {
        if self.held.items & items == items {
            return;
        }
        self.held.items |= items;
        self.picks += 1;
        self.picked_tick = tick;
    }
}

/// The map's items at the last simulated tick, live or replay; all zeros on a map that has none.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_items(ctx: *mut BhContext, out: *mut BhItems) -> c_int {
    unsafe { call(ctx, |c| output(out, c.map()?.items.as_ref().map_or_else(BhItems::default, Collecting::count))) }
}
