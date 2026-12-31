//! Exact command/style transform from apps/web/src/styles.ts and autostrafe.ts.
use super::{BhCmd, BhSettings, BhState};
use crate::look::BhLookSampleV2;
pub const IDS: [&str; 15] = [
    "autohop",
    "legit",
    "scroll",
    "wonly",
    "sideways",
    "hsw",
    "lowgrav",
    "autostrafe",
    "segmented",
    "infinite",
    "backwards",
    "adonly",
    "mobile",
    "slowmo",
    "tas",
];
/// The styles this client reads and never plays (styles.ts styleDeviceProblem): Mobile needs a phone, TAS its tools.
pub const READ_ONLY_IDS: [&str; 2] = ["mobile", "tas"];
const JUMP: u32 = 1 << 1;
const FORWARD: u32 = 1 << 3;
const BACK: u32 = 1 << 4;
pub(crate) const LEFT: u32 = 1 << 9;
pub(crate) const RIGHT: u32 = 1 << 10;
const MOVE: u32 = FORWARD | BACK | LEFT | RIGHT;
/// IN_TURN_FAST | IN_LEFT | IN_RIGHT: the turn-bind bits that explain a yaw (turn-binds.ts TURN_HOLD_BITS).
pub const TURN_HOLD_BITS: u32 = (1 << 6) | (1 << 7) | (1 << 8);
/// styles.ts AUTOSTRAFE_LEAD_FROM: from this physics version Auto-strafe keys from this command's yaw to the next one's.
pub const AUTOSTRAFE_LEAD_FROM: u32 = 28;
/// styles.ts LeadView: one tick of view held back for the next command (v28+ Auto-strafe).
#[derive(Clone, Copy, Debug)]
pub struct LeadView {
    yaw: f32,
    turn: u32,
    look: Option<BhLookSampleV2>,
}
/// styles.ts STICK_KEY: a stick axis pushed at least this far counts as its key where only keys work (Mobile).
const STICK_KEY: f32 = 225.0;
/// styles.ts STICK_MAX_SQ: the longest stick vector, squared, with one unit for the rounding to an i16.
const STICK_MAX_SQ: f64 = 451.0 * 451.0;
const STICK_FULL: f32 = 450.0;

/// styles.ts stickCommand: Mobile's movement values. Walking, any direction passes within the bounds; anywhere else each
/// axis is a key. The four movement bits are the keys nearest to the direction.
fn stick_command(mut c: BhCmd, walking: bool) -> BhCmd {
    let key = |v: f32| {
        if v >= STICK_KEY {
            STICK_FULL
        } else if v <= -STICK_KEY {
            -STICK_FULL
        } else {
            0.0
        }
    };
    let (forward, side) = (f64::from(c.forward), f64::from(c.side));
    if walking && forward * forward + side * side <= STICK_MAX_SQ {
        // (+ 0.0: no -0, which an i16 can't record)
        c.forward = c.forward.clamp(-STICK_FULL, STICK_FULL) + 0.0;
        c.side = c.side.clamp(-STICK_FULL, STICK_FULL) + 0.0;
    } else {
        c.forward = key(c.forward);
        c.side = key(c.side);
    }
    let (forward, side) = (c.forward.abs(), c.side.abs());
    c.buttons &= !MOVE;
    if forward > 0.0 && forward * 2.0 >= side {
        c.buttons |= if c.forward > 0.0 { FORWARD } else { BACK };
    }
    if side > 0.0 && side * 2.0 >= forward {
        c.buttons |= if c.side > 0.0 { RIGHT } else { LEFT };
    }
    c
}

/// autostrafe.ts yawDelta: the change a -> b in degrees, wrapped to [-180, 180]; 0 when either isn't finite.
fn yaw_delta(a: f64, b: f64) -> f64 {
    if !a.is_finite() || !b.is_finite() {
        return 0.0;
    }
    let mut d = (b - a) % 360.0;
    if d > 180.0 {
        d -= 360.0;
    } else if d < -180.0 {
        d += 360.0;
    }
    d
}
pub fn settings(id: &str) -> Result<BhSettings, String> {
    if !IDS.contains(&id) {
        return Err(format!("unknown style {id}"));
    }
    let mut s = BhSettings::default();
    s.autohop = u32::from(id != "legit" && id != "scroll");
    if id == "scroll" {
        s.stamina = 1;
        s.max_speed = 250.0;
        s.air_accelerate = 100.0;
    }
    if id == "lowgrav" {
        s.gravity = 400.0;
    }
    if id == "infinite" {
        s.air_jump = 1;
    }
    Ok(s)
}
/// styles.ts isAssisted: the strafe comes from the view (Auto-strafe and Mobile).
pub fn is_assisted(id: &str) -> bool {
    id == "autostrafe" || id == "mobile"
}
/// styles.ts isSegmented: checkpoint loads rewind the run, and its replay lists them (Segmented and TAS).
pub fn has_segments(id: &str) -> bool {
    id == "segmented" || id == "tas"
}
/// apps/web/src/styles.ts styleStartReentryCap: 3510 sits just above Infinite's 3500 noclip ceiling. 0 = off.
pub fn start_reentry_cap(id: &str) -> f32 {
    if id == "infinite" { 3510.0 } else { 0.0 }
}
/// apps/web/src/styles.ts stylePrespeedCap: Scroll and Infinite have no prespeed cap.
pub fn has_prespeed_cap(id: &str) -> bool {
    id != "scroll" && id != "infinite"
}
// Backwards (styles.ts BW_*). The decision must match the browser and the verifier bit for bit on every OS, so it
// uses only f64 + - * % and comparisons, evaluated in the website's order: no sin, cos, sqrt or mul_add.
/// Ground ticks after a landing that are still checked: the jump tick and 4 more.
const BW_GROUND_GRACE: u32 = 5;
/// Below 35 u/s (squared) the heading isn't judged.
const BW_MIN_SPEED_SQ: f64 = 1225.0;
/// cos²(36.87°): the view must be within 36.87° of straight back.
const BW_DOT_SQ: f64 = 0.64;
const BW_RADIANS_PER_DEGREE: f64 = 0.017453292519943295;
// Taylor coefficients for |x| <= pi/4; each is 1/n! as an f64.
const SIN_3: f64 = -0.16666666666666666;
const SIN_5: f64 = 0.008333333333333333;
const SIN_7: f64 = -0.0001984126984126984;
const SIN_9: f64 = 2.7557319223985893e-6;
const SIN_11: f64 = -2.505210838544172e-8;
const COS_2: f64 = -0.5;
const COS_4: f64 = 0.041666666666666664;
const COS_6: f64 = -0.001388888888888889;
const COS_8: f64 = 2.48015873015873e-5;
const COS_10: f64 = -2.755731922398589e-7;
const COS_12: f64 = 2.08767569878681e-9;

/// (cos, sin) of a yaw in degrees, bit-identical to styles.ts bwDir.
pub fn bw_dir(yaw: f32) -> (f64, f64) {
    let mut r = f64::from(yaw) % 360.0;
    if r > 180.0 {
        r -= 360.0;
    } else if r < -180.0 {
        r += 360.0;
    }
    let mut quadrant = 0;
    if r > 135.0 {
        quadrant = 2;
        r -= 180.0;
    } else if r > 45.0 {
        quadrant = 1;
        r -= 90.0;
    } else if r < -135.0 {
        quadrant = 2;
        r += 180.0;
    } else if r < -45.0 {
        quadrant = 3;
        r += 90.0;
    }
    let x = r * BW_RADIANS_PER_DEGREE;
    let x2 = x * x;
    let s = x * (1.0 + x2 * (SIN_3 + x2 * (SIN_5 + x2 * (SIN_7 + x2 * (SIN_9 + x2 * SIN_11)))));
    let c = 1.0
        + x2 * (COS_2 + x2 * (COS_4 + x2 * (COS_6 + x2 * (COS_8 + x2 * (COS_10 + x2 * COS_12)))));
    match quadrant {
        0 => (c, s),
        1 => (-s, c),
        2 => (-c, -s),
        _ => (s, -c),
    }
}

/// styles.ts facesBackwards: whether the view faces back against the horizontal velocity. None under 35 u/s.
pub fn faces_backwards(yaw: f32, vx: f32, vy: f32) -> Option<bool> {
    let vx = f64::from(vx);
    let vy = f64::from(vy);
    let speed_sq = vx * vx + vy * vy;
    if speed_sq < BW_MIN_SPEED_SQ {
        return None;
    }
    let (c, s) = bw_dir(yaw);
    let dot = c * vx + s * vy;
    Some(dot <= 0.0 && dot * dot >= BW_DOT_SQ * speed_sq)
}

/// run.rs strafe counting (styles.ts StrafeKeys): "ad" counts A/D direction changes, "ws" W/S changes, "w" W
/// presses, "press" every fresh A or D press (A/D-Only, bhoptimer strafe_count_a / strafe_count_d), "held" the A and D
/// buttons themselves (TAS: its strafer pushes left and right without them).
pub const STRAFE_KEYS_AD: u32 = 0;
pub const STRAFE_KEYS_WS: u32 = 1;
pub const STRAFE_KEYS_W: u32 = 2;
pub const STRAFE_KEYS_PRESS: u32 = 3;
pub const STRAFE_KEYS_HELD: u32 = 4;

pub fn strafe_keys(id: &str) -> u32 {
    match id {
        "wonly" => STRAFE_KEYS_W,
        "sideways" => STRAFE_KEYS_WS,
        "adonly" => STRAFE_KEYS_PRESS,
        "tas" => STRAFE_KEYS_HELD,
        _ => STRAFE_KEYS_AD,
    }
}

/// styles.ts StrafeKeys as the replay header names them.
pub fn strafe_keys_name(keys: u32) -> &'static str {
    match keys {
        STRAFE_KEYS_WS => "ws",
        STRAFE_KEYS_W => "w",
        STRAFE_KEYS_PRESS => "press",
        STRAFE_KEYS_HELD => "held",
        _ => "ad",
    }
}
#[derive(Clone)]
pub struct Filter {
    pub id: String,
    physics: u32,
    from_ladder: bool,
    prev_yaw: f64,
    auto_dir: i32,
    still: u32,
    ground_ticks: u32,
    bw_ground: u32,
    /// A/D-Only: the run's side key, -1 (A), 0 (none yet) or +1 (D).
    side_lock: i32,
    /// v28+ Auto-strafe (styles.ts StyleFilter.lead): the key comes from the next yaw and the sim's view runs a tick late.
    lead: bool,
    lead_view: Option<LeadView>,
}
impl Filter {
    pub fn new(id: &str, physics: u32) -> Self {
        Self {
            id: id.into(),
            physics,
            from_ladder: false,
            prev_yaw: f64::NAN,
            auto_dir: 0,
            still: 0,
            ground_ticks: 2,
            // A spawn is not a landing.
            bw_ground: BW_GROUND_GRACE + 1,
            side_lock: 0,
            lead: is_assisted(id) && physics >= AUTOSTRAFE_LEAD_FROM,
            lead_view: None,
        }
    }
    pub fn lead(&self) -> bool {
        self.lead
    }
    /// Auto-strafe's last direction and still ticks (the shared vectors' `dir` / `still`).
    #[cfg(test)]
    pub(crate) fn auto_state(&self) -> (i32, u32) {
        (self.auto_dir, self.still)
    }
    /// Forget the held-back view (a practice restore): the next command moves with the live view.
    pub fn clear_lead_view(&mut self) {
        self.lead_view = None;
    }
    /// styles.ts StyleFilter.lagView (v28+ Auto-strafe live input): the command moves with the previous command's yaw,
    /// turn-bind bits and look sample, and this one's are held for the next command. Pitch, keys and every other button
    /// stay live. Returns the command, the look sample to record with it, and the next yaw for apply().
    pub fn lag_view(&mut self, mut c: BhCmd, look: Option<BhLookSampleV2>) -> (BhCmd, Option<BhLookSampleV2>, f64) {
        let live = LeadView {
            yaw: c.yaw,
            turn: c.buttons & TURN_HOLD_BITS,
            look,
        };
        let v = self.lead_view.unwrap_or(live);
        self.lead_view = Some(live);
        let next_yaw = f64::from(c.yaw);
        c.yaw = v.yaw;
        c.buttons = (c.buttons & !TURN_HOLD_BITS) | v.turn;
        (c, v.look, next_yaw)
    }
    pub fn reset(&mut self, physics: u32) {
        *self = Self::new(&self.id, physics);
    }
    /// `edge_landing`: physics v22's landing that the next command can still take back (`State::edge_landing`).
    /// `running`: the run is under way before the tick (timer.ts RunTimer.started); only A/D-Only reads it.
    /// `next_yaw`: the next command's yaw (NaN: none); only v28+ Auto-strafe reads it.
    pub fn apply(&mut self, mut c: BhCmd, s: BhState, edge_landing: bool, running: bool, next_yaw: f64) -> BhCmd {
        if s.on_ladder != 0 {
            self.from_ladder = true;
        } else if s.grounded != 0 {
            self.from_ladder = false;
        }
        if is_assisted(&self.id) {
            let yaw = f64::from(c.yaw);
            let d = if self.lead {
                yaw_delta(yaw, next_yaw)
            } else {
                yaw_delta(self.prev_yaw, yaw)
            };
            self.prev_yaw = yaw;
            let dir = if d > 0.0 {
                -1
            } else if d < 0.0 {
                1
            } else {
                0
            };
            if dir != 0 {
                self.auto_dir = dir;
                self.still = 0;
            } else {
                self.still = self.still.saturating_add(1);
            }
            self.ground_ticks = if s.grounded != 0 {
                (self.ground_ticks + 1).min(2)
            } else {
                0
            };
            if self.id == "mobile" {
                let jump = c.buttons & JUMP != 0;
                c = stick_command(c, self.ground_ticks > 1 && !jump && !edge_landing && s.on_ladder == 0);
            }
            if s.on_ladder != 0 || self.from_ladder || self.ground_ticks > 1 {
                return c;
            }
            if self.physics >= 5 && c.forward < 0.0 {
                return c;
            }
            if self.physics >= 8 && c.side != 0.0 {
                return c;
            }
            let f = if self.physics >= 8 && c.forward > 0.0 {
                c.forward
            } else {
                0.0
            };
            let side = if dir != 0 {
                dir as f32 * 450.0
            } else if c.side != 0.0 {
                c.side
            } else if self.still <= 5 {
                self.auto_dir as f32 * 450.0
            } else {
                0.0
            };
            c.forward = f;
            c.side = side + 0.0;
            c.buttons &= !MOVE;
            if f > 0.0 {
                c.buttons |= FORWARD;
            }
            if c.side > 0.0 {
                c.buttons |= RIGHT;
            } else if c.side < 0.0 {
                c.buttons |= LEFT;
            }
            return c;
        }
        if self.id == "backwards" {
            return self.backwards(c, &s);
        }
        // Shared filter removes keyboard turn bits even on the ground and ladders.
        if self.id == "scroll" {
            c.buttons &= !((1 << 6) | (1 << 7) | (1 << 8));
        }
        // Without a jump the core takes an edge landing back before it moves, so the key rules see an air tick.
        let grounded = s.grounded != 0 && !(edge_landing && c.buttons & JUMP == 0);
        // A/D-Only exempts only the ladder itself, not the air after it: W, S and the other key are blocked again from
        // the first airborne command off the ladder. Other styles keep the grace until the next landing.
        if self.id == "adonly" {
            return self.ad_only(c, grounded, s.on_ladder != 0, running);
        }
        if grounded || s.on_ladder != 0 || self.from_ladder {
            return c;
        }
        if ["wonly", "sideways"].contains(&self.id.as_str()) {
            if c.buttons & LEFT != 0 || c.side < 0.0 {
                c.side = 0.0;
                c.buttons &= !LEFT;
            }
            if self.id == "wonly" && (c.buttons & BACK != 0 || c.forward < 0.0) {
                c.forward = 0.0;
                c.buttons &= !BACK;
            }
            if c.buttons & RIGHT != 0 || c.side > 0.0 {
                c.side = 0.0;
                c.buttons &= !RIGHT;
            }
        }
        if self.id == "hsw" {
            if c.buttons & BACK != 0 || c.forward < 0.0 {
                c.forward = 0.0;
                c.buttons &= !BACK;
            }
            let fw = c.forward > 0.0;
            let lr = c.side != 0.0;
            if fw && !lr {
                c.forward = 0.0;
                c.buttons &= !(FORWARD | BACK);
            }
            if lr && !fw {
                c.side = 0.0;
                c.buttons &= !(LEFT | RIGHT);
            }
            if c.forward != 0.0 && c.side != 0.0 && c.forward != c.side.abs() {
                let m = c.forward.min(c.side.abs());
                c.forward = m;
                c.side = if c.side < 0.0 { -m } else { m };
            }
        }
        c
    }
    /// styles.ts StyleFilter.adOnly and filterCommand's lock. The lock clears while the run isn't under way; the first
    /// air sidemove sign of a run picks the key, and the command that locks keeps its sidemove, so the verifier
    /// re-filtering the recorded command locks on the same tick. W, S and the other key are then blocked in the air,
    /// ladder ticks excepted (the lock is kept through them).
    fn ad_only(&mut self, mut c: BhCmd, grounded: bool, on_ladder: bool, running: bool) -> BhCmd {
        if !running {
            self.side_lock = 0;
        } else if self.side_lock == 0 && !grounded && !on_ladder {
            self.side_lock = if c.side < 0.0 {
                -1
            } else if c.side > 0.0 {
                1
            } else {
                0
            };
        }
        if grounded || on_ladder {
            return c;
        }
        if c.buttons & FORWARD != 0 || c.forward > 0.0 {
            c.forward = 0.0;
            c.buttons &= !FORWARD;
        }
        if c.buttons & BACK != 0 || c.forward < 0.0 {
            c.forward = 0.0;
            c.buttons &= !BACK;
        }
        // Unlike W-Only's A/D block, the other key's bit alone keeps the locked key's sidemove (null binds). When no
        // sidemove is left, both side bits go, so a recorded command matches its keys like a keyboard's.
        if self.side_lock != 0 {
            if (self.side_lock > 0 && c.side < 0.0) || (self.side_lock < 0 && c.side > 0.0) {
                c.side = 0.0;
            }
            c.buttons &= !(if self.side_lock > 0 { LEFT } else { RIGHT });
            if c.side == 0.0 {
                c.buttons &= !(LEFT | RIGHT);
            }
        }
        c
    }

    pub fn side_lock(&self) -> i32 {
        self.side_lock
    }

    /// styles.ts StyleFilter.backwards: in the air and on the first ground ticks after a landing, a view that doesn't
    /// face backwards loses its movement keys. Ladders, the air after one and slow speeds are exempt.
    fn backwards(&mut self, mut c: BhCmd, s: &BhState) -> BhCmd {
        self.bw_ground = if s.grounded != 0 {
            (self.bw_ground + 1).min(BW_GROUND_GRACE + 1)
        } else {
            0
        };
        if s.on_ladder != 0 || self.from_ladder || self.bw_ground > BW_GROUND_GRACE {
            return c;
        }
        if faces_backwards(c.yaw, s.velocity[0], s.velocity[1]) != Some(false) {
            return c;
        }
        c.forward = 0.0;
        c.side = 0.0;
        c.buttons &= !MOVE;
        c
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn shared_style_filter_oracle() {
        if std::process::Command::new("bun")
            .arg("--version")
            .output()
            .is_err()
        {
            eprintln!("bun unavailable; shared style oracle skipped");
            return;
        }
        let output = std::process::Command::new("bun")
            .arg(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tools/style-vectors.ts"))
            .output()
            .unwrap();
        assert!(
            output.status.success(),
            "{}",
            String::from_utf8_lossy(&output.stderr)
        );
        let cases: serde_json::Value = serde_json::from_slice(&output.stdout).unwrap();
        let command = |v: &serde_json::Value| BhCmd {
            forward: v["forward"].as_f64().unwrap() as f32,
            side: v["side"].as_f64().unwrap() as f32,
            yaw: v["yaw"].as_f64().unwrap() as f32,
            pitch: v["pitch"].as_f64().unwrap() as f32,
            buttons: v["buttons"].as_u64().unwrap() as u32,
        };
        for case in cases.as_array().unwrap() {
            let style = case["style"].as_str().unwrap();
            let physics = case["physics"].as_u64().unwrap() as u32;
            let mut filter = Filter::new(style, physics);
            for (i, row) in case["rows"].as_array().unwrap().iter().enumerate() {
                let velocity = &row["state"]["velocity"];
                let state = BhState {
                    grounded: u32::from(row["state"]["grounded"].as_bool().unwrap()),
                    on_ladder: u32::from(row["state"]["onLadder"].as_bool().unwrap()),
                    velocity: [0, 1, 2].map(|axis| velocity[axis].as_f64().unwrap() as f32),
                    ..BhState::default()
                };
                let edge_landing = row["state"]["edgeLanding"].as_bool().unwrap();
                let running = row["running"].as_bool().unwrap_or(false);
                let got = filter.apply(command(&row["cmd"]), state, edge_landing, running, f64::NAN);
                let mut expected = command(&row["expected"]);
                // The pinned web filter predates v29 IN_TURN_FAST. All other fields remain its exact oracle.
                if style == "scroll" {
                    expected.buttons &= !(1 << 6);
                }
                assert_eq!(
                    (
                        got.forward.to_bits(),
                        got.side.to_bits(),
                        got.yaw.to_bits(),
                        got.pitch.to_bits(),
                        got.buttons
                    ),
                    (
                        expected.forward.to_bits(),
                        expected.side.to_bits(),
                        expected.yaw.to_bits(),
                        expected.pitch.to_bits(),
                        expected.buttons
                    ),
                    "{style}, physics{physics}, row{i}"
                );
            }
        }
    }
}
