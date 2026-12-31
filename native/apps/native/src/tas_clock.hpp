#pragma once
#include "input_scheduler.hpp"
#include "practice_timescale.hpp"
#include <array>
#include <optional>
#include <string_view>

namespace native {

// web tas/tools.ts. Keep presentation time separate while stopped: the scheduler must never see
// a whole tick of pause time as a tick to simulate.
class TasClock {
public:
    struct Range {
        uint32_t from, to;
    };

    struct Held {
        bool rewind, back, step;
    };

    struct Frame {
        std::optional<uint32_t> seek;
        bool released = false, watch = false, single = false;
        double rate = 1, blend = 0;
        unsigned samples = 0;
        double ahead = 0;
    };

    double speed() const { return speed_; }

    bool stopped() const { return paused_ || rewinding_; }

    std::string_view state() const { return rewinding_ ? "Rewinding" : paused_ ? "Paused" : ""; }

    void restart() {
        const double chosen = speed_;
        *this = {};
        speed_ = chosen;
    }

    void loaded() {
        rewinding_ = false;
        tap_.reset();
        ease_ = paused_ ? ease_ms : 0;
        blend_ = 1;
    }

    void idle() {
        if (rewinding_) loaded();
        tap_.reset();
        direction_ = pending_ = 0;
        sample_ns_ = 0;
        blend_ = paused_ ? 1 : 0;
    }

    std::string timescale(std::optional<double> value) {
        constexpr double hundredths = 100;
        if (value) {
            if (!std::isfinite(*value) || *value < timescale_min || *value > 1)
                return "Use !timescale 0.1 to 1, like !timescale 0.5";
            speed_ = std::round(*value * hundredths) / hundredths;
        }
        return "Speed " + timescale_label(speed_) + ".";
    }

    void key(std::string_view action, bool finished) {
        if (action == "tasPause") {
            paused_ = !paused_;
            if (!paused_) ease_ = ease_ms;
        } else if (action == "tasRewind") {
            if (finished)
                tap_ = 0;
            else
                tap_.reset();
        } else if (action == "tasStep" || action == "tasBack") {
            paused_ = true;
            direction_ = action == "tasStep" ? 1 : -1;
            pending_ += direction_;
            repeat_ = repeat_after_ms;
        } else if (action == "tasSlower") {
            for (auto i = speeds.rbegin(); i != speeds.rend(); ++i) {
                if (*i >= speed_) continue;
                speed_ = *i;
                break;
            }
        } else if (action == "tasFaster") {
            for (auto speed : speeds) {
                if (speed <= speed_) continue;
                speed_ = speed;
                break;
            }
        }
    }

    Frame frame(InputScheduler &clock, uint64_t now, uint64_t tick, Held held, std::optional<Range> range) {
        Frame out;
        const auto elapsed_ns = clock.elapsed_ns(now);
        const double elapsed = elapsed_ns / ns_per_ms;
        const double tick_ms = tick / ns_per_ms;
        if (tap_) {
            out.watch = !held.rewind;
            *tap_ += elapsed;
            if (out.watch || *tap_ >= tap_ms) tap_.reset();
        }
        if (!tap_ && held.rewind && range) {
            rewind(out, *range, elapsed, tick_ms);
        } else {
            if (rewinding_) {
                rewinding_ = false;
                ease_ = paused_ ? ease_ms : 0;
                out.released = true;
            }
            if (paused_ || pending_) {
                repeat(held, elapsed);
                step(out, range);
                out.rate = 0;
                blend_ = std::min(1., blend_ + elapsed * speed_ / tick_ms);
            } else {
                const double e = std::min(1., ease_ / ease_ms);
                out.rate = std::max(timescale_min * .5, speed_ * (.15 + .85 * e * e));
                ease_ = std::min(ease_ms, ease_ + elapsed);
                clock.accumulator_ns = uint64_t(std::llround(blend_ * tick));
                clock.frame(now, true, tick, out.rate);
                blend_ = double(clock.accumulator_ns % tick) / tick;
                ahead_ = blend_;
                samples(out, elapsed_ns, tick);
                return out;
            }
        }
        if (rewinding_) ahead_ = 0;
        samples(out, elapsed_ns, tick);
        clock.reset(now);
        if (out.single) {
            clock.frame(now, true, tick, 1, true);
        }
        out.blend = blend_;
        return out;
    }

private:
    static constexpr double ns_per_ms = 1e6, ease_ms = 350, repeat_after_ms = 350, repeat_every_ms = 70, tap_ms = 220;
    static constexpr double hold_ms = 350, double_ms = 600, fastest = 8;
    static constexpr std::array speeds{.1, .25, .5, .75, 1.};
    double speed_ = 1, ease_ = ease_ms, blend_ = 0, rewind_ms_ = 0, at_ = 0, repeat_ = 0;
    std::optional<double> tap_;
    int direction_ = 0, pending_ = 0;
    bool paused_ = false, rewinding_ = false;

    uint64_t sample_ns_ = 0;
    double ahead_ = 0;

    void samples(Frame &out, uint64_t elapsed, uint64_t tick) {
        if (out.rate == 1) {
            sample_ns_ = uint64_t(std::llround(blend_ * tick));
            return;
        }
        sample_ns_ += elapsed;
        out.samples = unsigned(sample_ns_ / tick);
        sample_ns_ %= tick;
        out.ahead = ahead_ - std::max(0., out.rate) * double(sample_ns_) / tick;
    }

    void repeat(Held held, double elapsed) {
        if (!(direction_ > 0 ? held.step : held.back)) direction_ = 0;
        if (!direction_) return;
        repeat_ -= elapsed;
        if (repeat_ <= 0) {
            pending_ += direction_;
            do {
                repeat_ += repeat_every_ms;
            } while (repeat_ <= 0);
        }
    }

    void step(Frame &out, std::optional<Range> range) {
        if (!pending_) return;
        if (pending_ > 0) {
            --pending_;
            out.single = true;
        } else {
            ++pending_;
            if (range && range->to > range->from) {
                out.seek = range->to - 1;
                out.released = true;
            }
        }
        blend_ = 1;
    }

    void rewind(Frame &out, Range range, double elapsed, double tick_ms) {
        if (!rewinding_) {
            rewinding_ = true;
            rewind_ms_ = 0;
            at_ = double(range.to) - 1 + blend_;
        }
        rewind_ms_ += elapsed;
        const double rate = std::min(fastest, std::exp2(std::max(0., rewind_ms_ - hold_ms) / double_ms));
        at_ = std::max(double(range.from), at_ - elapsed / tick_ms * rate);
        const auto tick = uint32_t(std::ceil(at_));
        blend_ = tick > range.from ? at_ - (tick - 1) : 1;
        out.seek = std::min(tick, range.to);
        out.rate = at_ > range.from ? -rate : 0;
    }
};

}  // namespace native
