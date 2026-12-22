#pragma once
#include <array>
#include <cmath>
#include <optional>

namespace native {
// The cue for a stage or checkpoint: ahead of your best run there, behind it, or neither without one to compare with.
inline const char *split_cue(std::optional<double> delta_seconds) {
    if (!delta_seconds) return "split";
    return *delta_seconds <= 0 ? "split_ahead" : "split_behind";
}

// Speed notes (Settings -> Audio, off by default): the first time a run reaches each 100 u/s from 400 to 1,100, a note
// a step higher than the last (website audio/index.ts runSounds.speed).
class SpeedNotes {
    static constexpr double step_speed = 100;
    static constexpr int first_step = 4;
    static constexpr std::array<int, 8> semitones = {0, 2, 4, 7, 9, 12, 14, 16};
    int reached_ = 0;

public:
    void reset() { reached_ = 0; }

    // The pitch of the note to play now, if this tick of a run reached a new hundred.
    std::optional<double> tick(bool running, double speed) {
        if (!running) {
            reset();
            return std::nullopt;
        }
        if (!std::isfinite(speed)) return std::nullopt;
        const int step = int(speed / step_speed);
        if (step <= reached_) return std::nullopt;
        reached_ = step;
        const int note = step - first_step;
        if (note < 0 || note >= int(semitones.size())) return std::nullopt;
        constexpr double semitones_per_octave = 12;
        return std::exp2(semitones[size_t(note)] / semitones_per_octave);
    }
};
}  // namespace native
