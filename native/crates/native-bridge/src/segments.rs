//! Retained paths through append-only recording history (web practice-mode/segments.ts).
use super::{
    recording::{Checkpoint, Recorder, ReplayData},
    *,
};

pub const MAX_LOG_TICKS: usize = 1_440_000;
pub const MAX_LOADS: usize = 100_000;
pub const MAGIC: u32 = 0x47534842;

#[derive(Clone, Debug)]
pub struct Load {
    pub tick: u32,
    pub position: [f32; 3],
    pub velocity: [f32; 3],
}
struct Tick {
    command: BhCmd,
    look: Option<BhLookSampleV2>,
    checkpoint: Option<Checkpoint>,
}
#[derive(Default)]
pub struct History {
    ticks: Vec<Tick>,
    cosmetic: HashMap<isize, Vec<u8>>,
    inspect: HashMap<isize, Vec<u8>>,
    ranges: Vec<std::ops::Range<usize>>,
    generation: u64,
    full: bool,
}
pub struct Mark {
    generation: u64,
    ranges: Vec<std::ops::Range<usize>>,
    data: ReplayData,
    interval: u32,
    /// Saved in an attempt that can't count (web SegmentMark.tainted): a recording that follows it never goes to
    /// Segmented.
    pub tainted: bool,
}
impl Mark {
    /// Heap the mark keeps alive. Its ranges and loads grow with every load on the path, so a long Segmented
    /// session's marks count toward the checkpoint budget.
    pub fn bytes(&self) -> usize {
        let loadout = &self.data.packed_loadout;
        std::mem::size_of::<Self>()
            + self.ranges.capacity() * std::mem::size_of::<std::ops::Range<usize>>()
            + self.data.segments.capacity() * std::mem::size_of::<Load>()
            + self.data.header.to_string().len()
            + loadout.as_ref().map_or(0, String::capacity)
            + self.data.packed_loadout_ext.as_ref().map_or(0, String::capacity)
    }
}
impl History {
    /// Ticks held in the log.
    #[cfg(test)]
    pub fn logged(&self) -> usize {
        self.ticks.len()
    }
    /// A new attempt's path. Only the ticks a live checkpoint's path still holds are kept (web segments.ts begin): an
    /// attempt nobody saved a checkpoint in gives its ticks back, so logging every Normal attempt doesn't grow the log.
    pub fn begin<'a>(&mut self, live: impl Iterator<Item = &'a Mark>) {
        if self.full {
            self.ticks.clear();
            self.cosmetic.clear();
            self.inspect.clear();
            self.generation += 1;
            self.full = false;
        } else {
            let generation = self.generation;
            let needed = live
                .filter(|mark| mark.generation == generation)
                .flat_map(|mark| mark.ranges.iter().map(|range| range.end))
                .max()
                .unwrap_or(0);
            if needed < self.ticks.len() {
                self.ticks.truncate(needed);
                // Events are keyed by the log index of the tick they follow (-1: before the first).
                self.cosmetic.retain(|&at, _| at < needed as isize);
                self.inspect.retain(|&at, _| at < needed as isize);
            }
        }
        self.ranges.clear();
    }
    pub fn push(
        &mut self,
        command: BhCmd,
        look: Option<BhLookSampleV2>,
        checkpoint: Option<Checkpoint>,
    ) {
        if self.full || self.ticks.len() >= MAX_LOG_TICKS {
            self.full = true;
            return;
        }
        let index = self.ticks.len();
        self.ticks.push(Tick {
            command,
            look,
            checkpoint,
        });
        if let Some(last) = self.ranges.last_mut().filter(|r| r.end == index) {
            last.end += 1;
        } else {
            self.ranges.push(index..index + 1);
        }
    }
    pub fn event(&mut self, kind: u8, inspect: bool) {
        if self.full {
            return;
        }
        let at = self
            .ranges
            .last()
            .map_or(-1, |range| range.end as isize - 1);
        let events = if inspect {
            &mut self.inspect
        } else {
            &mut self.cosmetic
        };
        events.entry(at).or_default().push(kind);
    }
    fn events(&self, at: isize, tick: u32, data: &mut ReplayData) {
        for (log, events) in [
            (&self.cosmetic, &mut data.cosmetic),
            (&self.inspect, &mut data.inspect),
        ] {
            for &kind in log.get(&at).into_iter().flatten() {
                events.push(replay::CosmeticEvent { tick, kind });
            }
        }
    }
    pub fn mark(&self, data: &ReplayData, interval: u32, tick: usize, tainted: bool) -> Result<Mark, String> {
        if self.full {
            return Err(
                "Segmented history is full (4 hours of play). Restart to start a new one.".into(),
            );
        }
        if data.commands.len() != tick || self.ranges.iter().map(|r| r.len()).sum::<usize>() != tick
        {
            return Err("Segmented history is out of step with the simulation".into());
        }
        Ok(Mark {
            generation: self.generation,
            ranges: self.ranges.clone(),
            data: data.metadata(),
            interval,
            tainted,
        })
    }
    pub fn rebuild(&self, mark: &Mark) -> Result<Recorder, String> {
        if self.full || mark.generation != self.generation {
            return Err(
                "That checkpoint's run is no longer kept. Save a new one, or use practice.".into(),
            );
        }
        if mark.data.segments.len() >= MAX_LOADS {
            return Err("Segmented replay exceeds 100000 loads".into());
        }
        let mut data = mark.data.metadata();
        data.cosmetic.clear();
        data.inspect.clear();
        self.events(-1, 0, &mut data);
        for range in &mark.ranges {
            for index in range.clone() {
                let tick = &self.ticks[index];
                data.commands.push(tick.command);
                data.looks.push(tick.look);
                self.events(index as isize, data.commands.len() as u32, &mut data);
                if let Some(cp) = &tick.checkpoint {
                    let mut cp = cp.clone();
                    cp.tick = data.commands.len() as u32;
                    data.checkpoints.push(cp);
                }
            }
        }
        Ok(Recorder {
            writer: None,
            checkpoint_interval: mark.interval,
            data,
        })
    }
}
impl Map {
    pub fn segmenting(&self) -> bool {
        self.filter.id == "segmented"
            && self.record_valid
            && (self.recorder.is_some() || self.completed_record.is_some())
    }
    pub fn segment_mark(&self, tainted: bool) -> Result<Option<Mark>, String> {
        if !self.segmenting() {
            return Ok(self.path_mark(tainted));
        }
        let data = self
            .recorder
            .as_ref()
            .map(|r| &r.data)
            .or(self.completed_record.as_ref())
            .ok_or("No Segmented recording")?;
        let interval = data.header["checkpointInterval"].as_u64().unwrap() as u32;
        self.segments
            .mark(data, interval, self.game.tick as usize, tainted || self.path_tainted)
            .map(Some)
    }
    /// A Normal attempt's path for a checkpoint saved now (web session.ts pathMark): none when the recording doesn't
    /// play back to here (noclip, a teleport it can't follow, a speed reset, a finish), the log is full or out of step.
    /// A checkpoint without one still saves; a teleport to it is practice as ever.
    fn path_mark(&self, tainted: bool) -> Option<Mark> {
        if !self.path_logging || !self.record_valid || self.filter.id != "autohop" {
            return None;
        }
        let data = &self.recorder.as_ref()?.data;
        let interval = data.header["checkpointInterval"].as_u64()? as u32;
        self.segments
            .mark(data, interval, self.game.tick as usize, tainted || self.path_tainted)
            .ok()
    }
    /// A practice teleport in Normal to `handle`, which follows its path (web session.ts practiceRestored): the
    /// recording becomes the stitched commands up to the save, as a Segmented load makes it. None when the checkpoint
    /// has no path, it's another style's, or the log no longer holds it: the teleport is then practice as ever.
    pub fn practice_path_recording(&mut self, handle: u32) -> Option<(Recorder, bool)> {
        let checkpoint = self.checkpoints.get(handle.wrapping_sub(1) as usize)?.as_ref()?;
        let mark = checkpoint.segment.as_ref()?;
        if checkpoint.filter_id() != "autohop" || mark.data.header["style"] != "autohop" {
            return None;
        }
        let recorder = self.segments.rebuild(mark).ok()?;
        let tainted = mark.tainted;
        self.segments.ranges = mark.ranges.clone();
        Some((recorder, tainted))
    }
    pub fn segment_recording(&mut self, handle: u32) -> Result<Recorder, String> {
        if !self.segmenting() {
            return Err("Not a clean Segmented attempt".into());
        }
        let checkpoint = self
            .checkpoints
            .get(handle.wrapping_sub(1) as usize)
            .and_then(Option::as_ref)
            .ok_or("invalid practice checkpoint")?;
        // Only a checkpoint saved in a clean Segmented attempt continues one (web controller.ts load: a segment mark
        // of the run's style). A Normal checkpoint's path, from a bonus or a practice attempt, is never a Segmented load.
        let mark = checkpoint
            .segment
            .as_ref()
            .filter(|mark| {
                checkpoint.filter_id() == "segmented" && mark.data.header["style"] == "segmented" && !mark.tainted
            })
            .ok_or("That checkpoint was saved in practice. Save a new one, or use practice.")?;
        let recorder = self.segments.rebuild(mark)?;
        self.segments.ranges = mark.ranges.clone();
        Ok(recorder)
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_segment_loads(ctx: *mut BhContext) -> i32 {
    let mut count = -1;
    unsafe {
        call(ctx, |c| {
            let m = c.map()?;
            if m.segmenting() {
                count = m
                    .recorder
                    .as_ref()
                    .map(|r| &r.data)
                    .or(m.completed_record.as_ref())
                    .map_or(0, |r| r.segments.len() as i32);
            }
            Ok(())
        });
    }
    count
}

/// What a finished Normal practice attempt holds for the Segmented board (web attempt.ts submitSegmentedProblem, the
/// parts the recording knows). `ready`: a valid finished Normal recording of actual segments: at least one load, every
/// tick since the last load recorded, and no path saved in an attempt that can't count.
#[repr(C)]
#[derive(Clone, Copy, Debug, Default)]
pub struct BhPracticeSegmented {
    pub loads: u32,
    pub tainted: u32,
    pub ready: u32,
}
impl Map {
    fn practice_segmented(&self) -> BhPracticeSegmented {
        let record = self.completed_record.as_ref().filter(|_| self.record_valid && self.recorder.is_none());
        let loads = record.map_or(0, |r| r.segments.len() as u32);
        let normal = record.is_some_and(|r| r.header["style"] == "autohop") && self.filter.id == "autohop";
        BhPracticeSegmented {
            loads,
            tainted: u32::from(self.path_tainted),
            ready: u32::from(normal && loads > 0 && !self.path_tainted),
        }
    }
}
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_practice_segmented(ctx: *mut BhContext, out: *mut BhPracticeSegmented) -> i32 {
    unsafe { call(ctx, |c| output(out, c.map()?.practice_segmented())) }
}
/// Writes the finished practice attempt (bh_practice_segmented ready) as the Segmented run it is: the same replay with
/// the header's style `segmented` (web segments.ts asSegmented). Normal and Segmented share settings, key filter and
/// timer rules, so nothing else changes and the verifier proves it as any Segmented run.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_record_write_segmented_bhr_bytes(
    ctx: *mut BhContext,
    path: *const c_char,
    bytes: *mut *const u8,
    byte_count: *mut usize,
) -> i32 {
    unsafe {
        call(ctx, |c| {
            let path = string(path)?;
            let m = c.map()?;
            if m.practice_segmented().ready == 0 {
                return Err("this attempt isn't a Segmented run".into());
            }
            let mut record = m.completed_record.clone().ok_or("no finished recording")?;
            record.header["style"] = "segmented".into();
            m.written_replay = record.write_bhr_bytes(std::path::Path::new(path))?;
            output(bytes, m.written_replay.as_ptr())?;
            output(byte_count, m.written_replay.len())
        })
    }
}

#[unsafe(no_mangle)]
pub unsafe extern "C" fn bh_record_options_read_v29(
    ctx: *mut BhContext,
    out: *mut BhRecordOptionsV29,
) -> i32 {
    unsafe {
        call(ctx, |c| {
            output(
                out,
                c.map()?
                    .recorder
                    .as_ref()
                    .ok_or("no active recording")?
                    .data
                    .options,
            )
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn full_history_stays_unusable_until_restart_and_old_marks_expire() {
        let mut history = History::default();
        history.push(BhCmd::default(), None, None);
        history.full = true;
        history.push(BhCmd::default(), None, None);
        assert_eq!(history.ticks.len(), 1);
        let generation = history.generation;
        history.begin(std::iter::empty());
        assert!(history.ticks.is_empty());
        assert!(history.ranges.is_empty());
        assert!(!history.full);
        assert_ne!(history.generation, generation);
        assert_eq!(MAX_LOG_TICKS, 1_440_000);
        assert_eq!(MAX_LOADS, 100_000);
    }
}
