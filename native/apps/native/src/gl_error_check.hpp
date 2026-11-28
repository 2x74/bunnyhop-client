#pragma once
#include <cstdint>

namespace native {

// glGetError makes threaded GL drivers wait for their worker thread, so the frame loop doesn't ask every frame. GL
// keeps an error flagged until it is read, so a sampled check still reports it, at most one interval late.
struct GlErrorCheck {
    static constexpr uint32_t frames_between_checks = 240;
    uint32_t frames_since_check = 0;

    // Scripted runs and smoke modes check every frame, so an error points at the frame that caused it.
    bool due(bool every_frame) {
        ++frames_since_check;
        if (!every_frame && frames_since_check < frames_between_checks) {
            return false;
        }
        frames_since_check = 0;
        return true;
    }
};

}  // namespace native
