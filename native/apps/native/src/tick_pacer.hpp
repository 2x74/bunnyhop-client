#pragma once
#include <algorithm>
#include <cmath>
#include <optional>

namespace native {

// The ticks of a number that counts up (web notify/timing.ts TickPacer): not one for every step, and each a little
// higher than the one before until it has been quiet for a moment.
class TickPacer {
public:
    // The rate for a tick at `now` (seconds), or nothing: too soon after the last one.
    std::optional<float> next(double now) {
        constexpr double gap_seconds = .07, quiet_seconds = .32;
        constexpr int most_steps = 10;
        constexpr float step = 1.06f;
        const double since = now - last_;
        if (since < gap_seconds) return std::nullopt;
        steps_ = since > quiet_seconds ? 0 : std::min(steps_ + 1, most_steps);
        last_ = now;
        return std::pow(step, float(steps_));
    }

private:
    double last_ = -1e9;
    int steps_ = 0;
};

}  // namespace native
