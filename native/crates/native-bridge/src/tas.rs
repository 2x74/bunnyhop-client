//! Live input for a TAS attempt (web tas/run.ts). Replays and rewind submit canonical commands
//! directly, so they never run the tools a second time.
use super::*;
use styles::{Filter, bw_dir};

const JUMP: u32 = 2;
const DUCK: u32 = 4;
const PUSH: i32 = 450;
const LENGTHS: i32 = 24;
const AIR_CAP: f64 = 30.0;
const SHARE: f64 = 247.0;
const KEPT: f64 = 0.96;
const TELEPORT: f64 = 64.0;

#[repr(C)]
#[derive(Clone, Copy)]
pub struct BhTasOptions {
    pub mode: u32,
    pub ground: u32,
    pub edge: u32,
}

const MAX_GAIN: u32 = 0;
const KEYS: u32 = 1;
const OFF: u32 = 2;

// JS Math.round takes ties towards positive infinity, including for negative movement.
fn rounded(v: f64) -> f64 {
    let low = v.floor();
    if v - low < 0.5 { low } else { low + 1.0 }
}

// Search the same 24 lengths in the same order as the website. A tie keeps the longer push.
fn quantized(f: f64, s: f64, longest: i32, error: impl Fn(f64, f64, f64) -> f64) -> (f32, f32) {
    let mut push = (0.0, 0.0);
    let mut best = f64::INFINITY;
    for len in (PUSH - LENGTHS + 1..=longest).rev() {
        let forward = rounded(f * f64::from(len));
        let side = rounded(s * f64::from(len));
        let n = forward * forward + side * side;
        if n <= f64::from(PUSH * PUSH) {
            let e = error(forward, side, n.sqrt());
            if e < best {
                best = e;
                push = ((forward + 0.0) as f32, (side + 0.0) as f32);
            }
        }
    }
    push
}

// web tas/strafer.ts. A quick turn needs a push behind square. Limit the loss on a flick,
// including when the view points straight back and the cross product alone would be zero.
fn best_push(yaw: f32, vx: f64, vy: f64) -> (f32, f32) {
    const TRIM: f64 = 4.0;
    const MAX_LEAN: f64 = 0.18;
    let (cx, cy) = bw_dir(yaw);
    let speed = (vx * vx + vy * vy).sqrt();
    if speed <= 1.0 {
        return (PUSH as f32, 0.0);
    }
    let left = cx * vy - cy * vx;
    let ahead = cx * vx + cy * vy;
    let away = left.abs();
    let dir = if left > 0.0 { -1.0 } else { 1.0 };
    let miss = if ahead < 0.0 { speed } else { away };
    let turning = miss > 2.0 * AIR_CAP;
    let p = if turning {
        -(speed * MAX_LEAN).min(miss - 2.0 * AIR_CAP)
    } else if ahead > 0.0 && away < AIR_CAP && speed > AIR_CAP {
        (AIR_CAP / 2.0 - away).clamp(-TRIM, TRIM)
    } else {
        0.0
    };
    let a = p / speed;
    let q = (1.0 - a * a).sqrt() * dir;
    let (ux, uy) = (vx / speed, vy / speed);
    let (dx, dy) = (a * ux - q * uy, a * uy + q * ux);
    let longest = if turning { PUSH - 1 } else { PUSH };
    quantized(dx * cx + dy * cy, dx * cy - dy * cx, longest, |f, s, len| {
        ((f * ahead - s * left) / len - p).abs()
    })
}

// web tas/ground.ts: favour the highest projection that stays under the ground acceleration cap.
fn ground_push(yaw: f32, vx: f64, vy: f64) -> Option<(f32, f32)> {
    let speed = (vx * vx + vy * vy).sqrt();
    let kept = speed * KEPT;
    if kept <= SHARE {
        return None;
    }
    let (cx, cy) = bw_dir(yaw);
    let (ux, uy) = (vx / speed, vy / speed);
    let ahead = cx * ux + cy * uy;
    let a = SHARE / kept;
    if ahead <= a {
        return None;
    }
    let dir = if cx * uy - cy * ux > 0.0 { -1.0 } else { 1.0 };
    let q = (1.0 - a * a).sqrt() * dir;
    let (dx, dy) = (a * ux - q * uy, a * uy + q * ux);
    let right = cy * ux - cx * uy;
    let push = quantized(dx * cx + dy * cy, dx * cy - dy * cx, PUSH, |f, s, len| {
        let share = kept * ((f * ahead + s * right) / len);
        if share <= SHARE { -share } else { f64::INFINITY }
    });
    (push.0 != 0.0).then_some(push)
}

// Keep off ramps and water. A wall alone changes the horizontal speed, a gravity trigger
// alone changes the fall. Two ticks changing both switch the tool off across seams.
#[derive(Clone, Default)]
struct Riding {
    expected: Option<[f64; 3]>,
    hits: u32,
    keep: u32,
}
impl Riding {
    fn sense(&mut self, state: BhState, air: bool) -> bool {
        const KEEP: u32 = 12;
        const SLIP_SQ: f64 = 0.5 * 0.5;
        if state.on_ladder != 0 || !air {
            *self = Self::default();
            if state.on_ladder != 0 {
                self.keep = KEEP;
            }
            return self.keep > 0;
        }
        if let Some([vx, vy, vz]) = self.expected {
            let [x, y, z] = state.velocity.map(f64::from);
            let (dx, dy, dz) = (x - vx, y - vy, z - vz);
            self.hits = if dx * dx + dy * dy > SLIP_SQ && dz * dz > SLIP_SQ {
                self.hits + 1
            } else {
                0
            };
            if self.hits >= 2 {
                self.keep = KEEP + 1;
            }
        }
        self.keep = self.keep.saturating_sub(1);
        self.keep > 0
    }

    fn expect(&mut self, state: BhState, c: BhCmd) {
        const FALL: f64 = 8.0;
        let [mut x, mut y, z] = state.velocity.map(f64::from);
        let (f, s) = (f64::from(c.forward), f64::from(c.side));
        let n = (f * f + s * s).sqrt();
        if n > 0.0 {
            let (cx, cy) = bw_dir(c.yaw);
            let (dx, dy) = ((f * cx + s * cy) / n, (f * cy - s * cx) / n);
            let add = AIR_CAP - (x * dx + y * dy);
            if add > 0.0 {
                x += add * dx;
                y += add * dy;
            }
        }
        self.expected = Some([x, y, z - FALL]);
    }
}

#[derive(Clone)]
struct Strafer {
    keys: Filter,
    riding: Riding,
    last: u32,
}
type Look = Option<BhLookSampleV2>;
impl Strafer {
    fn new(physics: u32) -> Self {
        Self {
            keys: Filter::new("autostrafe", physics),
            riding: Riding::default(),
            last: OFF,
        }
    }

    fn observe(&mut self, state: BhState, c: BhCmd, landing: bool) {
        self.last = OFF;
        self.riding.sense(state, state.grounded == 0);
        if state.grounded == 0 || c.buttons & JUMP != 0 || landing {
            self.riding.expect(state, c);
        }
    }

    fn pushed(&mut self, opt: BhTasOptions, mut c: BhCmd, mut look: Look, game: &Game) -> (BhCmd, Look) {
        let state = BhState::from(game);
        let landing = game.state.edge_landing.is_some();
        if self.last != opt.mode {
            self.keys.reset(game.settings.physics_version);
        }
        self.last = opt.mode;
        let air = state.grounded == 0 || c.buttons & JUMP != 0 || landing;
        let ride = self.riding.sense(state, state.grounded == 0);
        let [vx, vy, _] = state.velocity.map(f64::from);
        if opt.mode == KEYS {
            let mut next = f64::from(c.yaw);
            if self.keys.lead() {
                (c, look, next) = self.keys.lag_view(c, look);
            }
            c = self.keys.apply(c, state, landing, true, next);
        } else if opt.mode == MAX_GAIN && air && !ride && c.side == 0.0 && c.forward >= 0.0 {
            (c.forward, c.side) = best_push(c.yaw, vx, vy);
        }
        if air {
            self.riding.expect(state, c);
        }
        if opt.ground != 0 && !air && state.on_ladder == 0 && c.forward > 0.0 && c.side == 0.0 && c.buttons & DUCK == 0
        {
            if let Some(push) = ground_push(c.yaw, vx, vy) {
                (c.forward, c.side) = push;
            }
        }
        (c, look)
    }

    fn command(&mut self, opt: BhTasOptions, c: BhCmd, look: Look, game: &mut Game) -> (BhCmd, Look) {
        let state = BhState::from(&*game);
        if opt.edge == 0 || state.grounded == 0 || state.on_ladder != 0 || c.buttons & JUMP != 0 {
            return self.pushed(opt, c, look, game);
        }
        let before = self.clone();
        let result = self.pushed(opt, c, look, game);
        if !leaves_ground(game, result.0, state) {
            return result;
        }
        *self = before;
        self.pushed(
            opt,
            BhCmd {
                buttons: c.buttons | JUMP,
                ..c
            },
            look,
            game,
        )
    }
}

fn leaves_ground(game: &mut Game, c: BhCmd, state: BhState) -> bool {
    let saved = game.save_state();
    let ok = game
        .step(Cmd {
            forward: c.forward,
            side: c.side,
            yaw: c.yaw,
            pitch: c.pitch,
            buttons: c.buttons,
        })
        .is_ok();
    let next = BhState::from(&*game);
    game.restore_state(&saved);
    let [x, y, z] = state.position.map(f64::from);
    let [nx, ny, nz] = next.position.map(f64::from);
    let (dx, dy) = (nx - x, ny - y);
    ok && next.grounded == 0
        && next.on_ladder == 0
        && next.velocity[2] <= 0.0
        && dx * dx + dy * dy < TELEPORT * TELEPORT
        && (nz - z).abs() < TELEPORT
}

const EVERY: u32 = 50;
const BUDGET: usize = 64 << 20;
const FILL: u32 = 16;

struct Frame {
    tick: u32,
    game: game::GameState,
    timer: Option<run::Timer>,
    items: Option<collectibles::Held>,
    filter: Filter,
    strafer: Strafer,
    command: BhCmd,
    hash: u32,
}

pub(crate) struct Run {
    strafer: Strafer,
    history: Vec<Frame>,
    last_seek: Option<BhTasView>,
    bytes: usize,
    every: u32,
}

impl Run {
    fn new(map: &Map) -> Self {
        Self {
            strafer: Strafer::new(map.game.settings.physics_version),
            history: Vec::new(),
            last_seek: None,
            bytes: 0,
            every: EVERY,
        }
    }

    fn cut(&mut self, tick: u32) {
        while self.history.last().is_some_and(|frame| frame.tick > tick) {
            self.bytes -= self.history.pop().unwrap().game.approx_bytes();
        }
    }

    fn save(&mut self, map: &Map, fill: bool) {
        let game = map.game.save_state();
        if fill && self.bytes + game.approx_bytes() > BUDGET {
            return;
        }
        self.bytes += game.approx_bytes();
        self.history.push(Frame {
            tick: map.game.tick,
            game,
            timer: map.timer.clone(),
            items: map.held_items(),
            filter: map.filter.clone(),
            strafer: self.strafer.clone(),
            command: map.last_command,
            hash: map.record_hash,
        });
        // Keep the two ends. On the way back a thinned gap borrows up to FILL extra frames.
        while !fill && self.bytes > BUDGET && self.history.len() > 2 {
            let last = self.history.len() - 1;
            let mut index = 0;
            self.history.retain(|frame| {
                let keep = index % 2 == 0 || index == last;
                if !keep {
                    self.bytes -= frame.game.approx_bytes();
                }
                index += 1;
                keep
            });
            self.every = self.every.saturating_mul(2);
        }
    }

    fn seek(&mut self, map: &mut Map, data: &mut recording::ReplayData, tick: u32) -> Result<BhTasView, String> {
        // At high frame rates several draws can interpolate between the same two ticks.
        if let Some(view) = self.last_seek.filter(|v| v.curr.tick == tick) {
            return Ok(view);
        }
        // At a snapshot boundary replay from the preceding one to recover both interpolation endpoints.
        self.cut(tick.saturating_sub(1).max(self.history[0].tick));
        let frame = self.history.last().unwrap();
        map.game.restore_state(&frame.game);
        map.timer.clone_from(&frame.timer);
        map.restore_items(frame.items.as_ref());
        map.filter.clone_from(&frame.filter);
        self.strafer.clone_from(&frame.strafer);
        map.last_command = frame.command;
        map.record_hash = frame.hash;
        let start = frame.tick;
        let gap = tick - start;
        // Reuse intermediate states on the way back. They count against the same memory budget.
        let every = 10.max(gap.div_ceil(FILL));
        let mut prev = BhState::from(&map.game);
        for i in start..tick {
            let cmd = data.commands[i as usize];
            prev = BhState::from(&map.game);
            self.strafer.observe(prev, cmd, map.game.state.edge_landing.is_some());
            map.advance_canonical(cmd, None, true, f64::NAN)?;
            map.record_hash = run::fold_command(map.record_hash, cmd);
            if gap > every + 1 && i + 1 < tick && (i + 1 - start) % every == 0 {
                self.save(map, true);
            }
        }
        map.transforms_dirty = true;
        map.invalidate_jump_observation();
        let n = tick as usize;
        data.commands.truncate(n);
        data.looks.truncate(n);
        data.checkpoints
            .truncate(data.checkpoints.partition_point(|cp| cp.tick <= tick));
        data.cosmetic
            .truncate(data.cosmetic.partition_point(|event| event.tick <= tick));
        data.inspect
            .truncate(data.inspect.partition_point(|event| event.tick <= tick));
        data.segments
            .truncate(data.segments.partition_point(|load| load.tick <= tick));
        map.segments.rewind(n);
        map.recorded_commands = u64::from(tick);
        let curr_view = data.commands.last().copied().unwrap_or_default();
        let view = BhTasView {
            prev,
            curr: BhState::from(&map.game),
            prev_view: if n >= 2 { data.commands[n - 2] } else { curr_view },
            curr_view,
        };
        self.last_seek = Some(view);
        Ok(view)
    }
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct BhTasView {
    pub prev: BhState,
    pub curr: BhState,
    pub prev_view: BhCmd,
    pub curr_view: BhCmd,
}

impl Map {
    fn tas_recording(&self) -> bool {
        self.record_valid
            && self.filter.id == "tas"
            && self.playback.is_none()
            && self
                .recorder
                .as_ref()
                .is_some_and(|r| r.data.commands.len() == self.game.tick as usize)
            && self.segments.path_ticks() == self.game.tick as usize
    }

    pub(super) fn tas_loaded(&mut self, shared: Option<u32>) {
        if self.filter.id != "tas" {
            self.tas = None;
            return;
        }
        let mut run = shared
            .and_then(|tick| {
                self.tas.take().map(|mut run| {
                    run.cut(tick);
                    run.last_seek = None;
                    run.strafer = Strafer::new(self.game.settings.physics_version);
                    run
                })
            })
            .unwrap_or_else(|| Box::new(Run::new(self)));
        if self.tas_recording() && run.history.last().is_none_or(|f| f.tick != self.game.tick) {
            run.save(self, false);
        }
        self.tas = Some(run);
    }

    fn tas_step(&mut self, cmd: BhCmd, look: Look, opt: BhTasOptions) -> Result<BhState, String> {
        if self.filter.id != "tas" || self.playback.is_some() || opt.mode > OFF {
            return Err("TAS needs a live TAS attempt".into());
        }
        finite(&[cmd.forward, cmd.side, cmd.yaw, cmd.pitch])?;
        let mut run = self.tas.take().unwrap_or_else(|| Box::new(Run::new(self)));
        run.last_seek = None;
        let (cmd, look) = run.strafer.command(opt, cmd, look, &mut self.game);
        let state = self.advance(cmd, look)?;
        if run
            .history
            .last()
            .is_none_or(|f| state.tick >= f.tick.saturating_add(run.every))
            && self.tas_recording()
        {
            run.save(self, false);
        }
        self.tas = Some(run);
        Ok(state)
    }

    fn tas_range(&self) -> Option<(u32, u32)> {
        let from = self.tas.as_ref()?.history.first()?.tick;
        self.tas_recording().then_some((from, self.game.tick))
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_tas_step(
    ctx: *mut BhContext,
    cmd: *const BhCmd,
    look: *const BhLookSampleV2,
    options: *const BhTasOptions,
    out: *mut BhState,
) -> c_int {
    unsafe {
        call(ctx, |c| {
            if c.style_id != "tas" || out.is_null() {
                return Err("invalid TAS step".into());
            }
            let look = if look.is_null() { None } else { Some(input(look)?) };
            output(out, c.map()?.tas_step(input(cmd)?, look, input(options)?)?)
        })
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_tas_range(ctx: *const BhContext, from: *mut u32, to: *mut u32) -> c_int {
    unsafe {
        read(ctx, 0, |c| {
            if c.style_id != "tas" || from.is_null() || to.is_null() {
                return 0;
            }
            let Some((first, last)) = c.map.as_ref().and_then(Map::tas_range) else {
                return 0;
            };
            *from = first;
            *to = last;
            1
        })
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_tas_rewind(ctx: *mut BhContext, tick: u32, out: *mut BhTasView) -> c_int {
    unsafe {
        call(ctx, |c| {
            if c.style_id != "tas" || out.is_null() {
                return Err("invalid TAS rewind".into());
            }
            let map = c.map()?;
            let (first, last) = map.tas_range().ok_or("no rewindable TAS attempt")?;
            let mut run = map.tas.take().unwrap();
            // With the recorder detached the ordinary simulation path cannot append duplicate ticks.
            let mut recorder = map.recorder.take().unwrap();
            let view = run.seek(map, &mut recorder.data, tick.clamp(first, last));
            map.tas = Some(run);
            map.recorder = Some(recorder);
            output(out, view?)
        })
    }
}

#[cfg(test)]
mod vectors {
    use super::*;

    // web test/tas-strafer.test.ts. The generator multiplies as a JS Number, then applies >>> 0.
    fn digest(ground: bool) -> String {
        let mut seed = 99.0_f64;
        let mut rnd = || {
            seed = (seed * 1103515245.0 + 12345.0) % 4294967296.0;
            seed / 4294967296.0
        };
        let mut bytes = Vec::new();
        for _ in 0..20000 {
            let yaw = (rnd() * 720.0 - 360.0) as f32;
            let mut component = || {
                f64::from(
                    (if ground {
                        (rnd() - 0.5) * 900.0
                    } else {
                        (rnd() - 0.5) * 7000.0 * rnd()
                    }) as f32,
                )
            };
            let (x, y) = (component(), component());
            let (f, s) = if ground {
                ground_push(yaw, x, y).unwrap_or_default()
            } else {
                best_push(yaw, x, y)
            };
            bytes.extend((f as i16).to_le_bytes());
            bytes.extend((s as i16).to_le_bytes());
        }
        recording::sha(&bytes)
    }

    #[test]
    fn web_air_and_ground_pushes() {
        assert_eq!(
            digest(false),
            "eff07befe761fae46235db43c7bf8e15b6b82f3a18077eb886a0351dcbfa430f"
        );
        assert_eq!(
            digest(true),
            "644840c81e69c43facacc17a4b987922f848d974c4093d78e99ce42ac5d8f939"
        );
    }
}
