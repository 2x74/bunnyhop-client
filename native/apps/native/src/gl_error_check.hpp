#pragma once
#include <cstdint>
#include <optional>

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

// What to do about a graphics call that failed. One that passes costs a frame at most, so the run goes on. The game
// closes only when they keep failing, or when the driver says the context is lost and nothing can be drawn again.
class GraphicsFailures {
public:
    enum class Action { carry_on, report, stop };
    static constexpr uint32_t context_lost = 0x0507;  // GL_CONTEXT_LOST

    Action gl(uint32_t error, uint64_t now_ns) {
        if (error == context_lost) return Action::stop;
        return gl_.next(error, now_ns);
    }

    Action swap(bool swapped, uint64_t now_ns) { return swap_.next(swapped ? 0 : 1, now_ns); }

private:
    static constexpr uint64_t stop_after_ns = 10'000'000'000;

    struct Streak {
        std::optional<uint64_t> since_ns;
        uint32_t reported = 0;

        Action next(uint32_t error, uint64_t now_ns) {
            if (!error) {
                *this = {};
                return Action::carry_on;
            }
            if (!since_ns) since_ns = now_ns;
            if (now_ns - *since_ns >= stop_after_ns) return Action::stop;
            if (reported == error) return Action::carry_on;
            reported = error;
            return Action::report;
        }
    };

    Streak gl_, swap_;
};

}  // namespace native
