#pragma once
#include "frame_diagnostics.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <cstdio>
#include <string_view>

namespace native {

// Keep timings from the same whole frame, including the draw after the finish tick. The server's run
// statistics stop at that tick. Neither measuring nor remembering a new maximum needs an allocation.
class FrameLog {
public:
    using Write = void (*)(std::string_view);

    explicit FrameLog(Write write, bool budget = false) : write_(write), budget_(budget) {}

    struct Changes {
        bool capture = false;
        bool pause = false;
        bool focus = false;
        bool map_load = false;
        bool presentation = false;
    };
    Changes changed;

    void event(uint64_t stamp, uint64_t received) {
        if (!stamp || received < stamp) return;
        age_ns_ = std::max(age_ns_, received - stamp);
        has_age_ = true;
    }

    void start_run() {
        publish(attempt_, "run");
        in_run_ = true;
    }

    // Called just before the next pump, and once more on exit. A reset or a finish can happen mid-frame.
    void close_frame(const FrameDiagnostics &frames, uint64_t now, bool running) {
        const uint64_t elapsed = frames.elapsed_ns(now);
        if (elapsed) {
            ++frame_;
            keep(in_run_ ? attempt_ : outside_, frames, now, elapsed);
            if (budget_) {
                keep(interval_, frames, now, elapsed);
                if (!interval_start_) interval_start_ = now - elapsed;
                if (now - interval_start_ >= FrameDiagnostics::kWindowNs) {
                    publish(interval_, "budget");
                    interval_start_ = now;
                }
            }
        }
        if (in_run_ && !running) {
            publish(attempt_, "run");
            in_run_ = false;
        }
        changed = {};
        has_age_ = false;
        age_ns_ = 0;
    }

    void finish() {
        publish(attempt_, "run");
        publish(outside_, "outside-run");
        publish(interval_, "budget");
    }

private:
    struct Peak {
        uint64_t number = 0, duration_ns = 0;
        FrameDiagnostics::PhaseTimes phases{};
        double age_ms = 0;
        bool has_age = false;
        Changes changes;
    };

    Write write_;
    bool budget_ = false, in_run_ = false, has_age_ = false;
    uint64_t frame_ = 0, age_ns_ = 0, interval_start_ = 0;
    Peak attempt_, outside_, interval_;

    void keep(Peak &peak, const FrameDiagnostics &frames, uint64_t now, uint64_t elapsed) const {
        if (elapsed <= peak.duration_ns) return;
        peak = {frame_, elapsed, frames.phase_times(now), double(age_ns_) / 1e6, has_age_, changed};
    }

    void publish(Peak &peak, const char *scope) {
        if (!peak.duration_ns) return;
        const auto &p = peak.phases;
        const auto &c = peak.changes;
        const size_t longest = size_t(std::max_element(p.begin(), p.end()) - p.begin());
        char age[32] = "none";
        if (peak.has_age) std::snprintf(age, sizeof age, "%.3f", peak.age_ms);
        char line[512];
        std::snprintf(
                line,
                sizeof line,
                "Longest frame (%s) #%llu ms=%.3f phase=%s eventAgeMs=%s "
                "pump=%.3f menu=%.3f simulation=%.3f render=%.3f swap=%.3f gpuWait=%.3f sleep=%.3f other=%.3f "
                "captureChange=%d pauseChange=%d focusChange=%d mapLoad=%d presentationChange=%d",
                scope,
                static_cast<unsigned long long>(peak.number),
                double(peak.duration_ns) / 1e6,
                FrameDiagnostics::kPhaseNames[longest],
                age,
                p[FrameDiagnostics::kPump],
                p[FrameDiagnostics::kMenu],
                p[FrameDiagnostics::kSimulation],
                p[FrameDiagnostics::kRender],
                p[FrameDiagnostics::kSwap],
                p[FrameDiagnostics::kGpuWait],
                p[FrameDiagnostics::kSleep],
                p[FrameDiagnostics::kOther],
                c.capture,
                c.pause,
                c.focus,
                c.map_load,
                c.presentation
        );
        write_(line);
        peak = {};
    }
};

}  // namespace native
