#pragma once
#include <algorithm>
#include <array>
#include <cmath>

// How the game-drawn interface moves: the website's springs (web notify/spring.ts) and its timed curves. Both are
// solved for the time that passed, so they land in the same place at 60 and at 3,000 frames a second, and both stop
// costing anything once they arrive.
namespace native {

struct UiSpring {
    float stiffness;
    float damping;
    float mass = 1;
};

namespace ui_springs {
constexpr UiSpring pop{520, 28};
constexpr UiSpring land{420, 26, 1.1f};
constexpr UiSpring bouncy{600, 18};
constexpr UiSpring calm{400, 40};
// List rows and panels that follow a key: quick, with the smallest overshoot.
constexpr UiSpring glide{420, 34};
constexpr UiSpring open{900, 52};
}  // namespace ui_springs

// CSS cubic-bezier(): time in, progress out.
struct UiCurve {
    float x1, y1, x2, y2;

    float at(float time) const {
        if (time <= 0) return 0;
        if (time >= 1) return 1;
        float t = time;
        constexpr int newton_steps = 6;
        for (int step = 0; step < newton_steps; ++step) {
            const float slope = derivative(t, x1, x2);
            if (std::abs(slope) < 1e-4f) break;
            t = std::clamp(t - (axis(t, x1, x2) - time) / slope, 0.f, 1.f);
        }
        return axis(t, y1, y2);
    }

private:
    static float axis(float t, float first, float second) {
        const float rest = 1 - t;
        return 3 * rest * rest * t * first + 3 * rest * t * t * second + t * t * t;
    }

    static float derivative(float t, float first, float second) {
        const float rest = 1 - t;
        return 3 * rest * rest * first + 6 * rest * t * (second - first) + 3 * t * t * (1 - second);
    }
};

namespace ui_curves {
constexpr UiCurve linear{0, 0, 1, 1};
constexpr UiCurve ease_in{.55f, 0, .75f, .3f};
constexpr UiCurve ease_out{.16f, 1, .3f, 1};
constexpr UiCurve land{.34f, 1.45f, .64f, 1};
// CSS's own ease-in, ease-out and ease-in-out.
constexpr UiCurve slow_start{.42f, 0, 1, 1};
constexpr UiCurve slow_end{0, 0, .58f, 1};
constexpr UiCurve slow_ends{.42f, 0, .58f, 1};
}  // namespace ui_curves

// A value on the way through a move, at the part `at` of it; `curve` leads from it to the next one.
struct UiKey {
    float at = 0;
    float value = 0;
    UiCurve curve = ui_curves::linear;
};

// Where a move is at the part `time` of it. Past the end it carries on the way it was going: a spring that overshoots.
template <size_t Count>
float along(const std::array<UiKey, Count> &keys, float time) {
    static_assert(Count >= 2);
    if (time <= keys.front().at) return keys.front().value;
    size_t next = 1;
    while (next + 1 < Count && time > keys[next].at)
        ++next;
    const UiKey &from = keys[next - 1], &to = keys[next];
    const float share = (time - from.at) / (to.at - from.at);
    return from.value + (to.value - from.value) * (share > 1 ? share : from.curve.at(share));
}

// A number on its way somewhere. Setting a new target mid-way keeps its speed, so it never jumps or stops short.
class UiMotion {
    static constexpr float rest_distance = .0015f;
    static constexpr float rest_speed = .02f;

    float value_ = 0;
    float target_ = 0;
    float speed_ = 0;
    UiSpring spring_ = ui_springs::glide;
    bool moving_ = false;

public:
    UiMotion() = default;

    explicit UiMotion(float value) : value_(value), target_(value) {}

    float value() const { return value_; }

    float target() const { return target_; }

    bool moving() const { return moving_; }

    void jump(float value) {
        value_ = target_ = value;
        speed_ = 0;
        moving_ = false;
    }

    // Moves the value itself without changing where it's heading: a list that shifts under it, say.
    void shift(float by) {
        value_ += by;
        moving_ = moving_ || by != 0;
    }

    void aim(float target, const UiSpring &spring) {
        if (target == target_ && !moving_) return;
        spring_ = spring;
        target_ = target;
        moving_ = moving_ || value_ != target;
    }

    void push(float speed) {
        speed_ += speed;
        moving_ = true;
    }

    // The damped spring's own solution over `seconds`, not a simulation of it.
    void step(float seconds) {
        if (!moving_ || seconds <= 0) return;
        const float frequency = std::sqrt(spring_.stiffness / spring_.mass);
        const float damping = spring_.damping / (2 * spring_.mass);
        const float offset = value_ - target_;
        const float decay = std::exp(-damping * seconds);
        const float under = frequency * frequency - damping * damping;
        constexpr float critical_band = 1;
        if (under > critical_band) {
            const float swing = std::sqrt(under);
            const float sine = std::sin(swing * seconds), cosine = std::cos(swing * seconds);
            const float lean = (speed_ + damping * offset) / swing;
            value_ = target_ + decay * (offset * cosine + lean * sine);
            speed_ = decay * ((lean * swing - damping * offset) * cosine - (offset * swing + damping * lean) * sine);
        } else if (under < -critical_band) {
            const float spread = std::sqrt(-under);
            const float slow = -damping + spread, fast = -damping - spread;
            const float second = (speed_ - slow * offset) / (fast - slow), first = offset - second;
            const float slow_part = first * std::exp(slow * seconds), fast_part = second * std::exp(fast * seconds);
            value_ = target_ + slow_part + fast_part;
            speed_ = slow * slow_part + fast * fast_part;
        } else {
            const float lean = speed_ + damping * offset;
            value_ = target_ + decay * (offset + lean * seconds);
            speed_ = decay * (speed_ - damping * lean * seconds);
        }
        if (std::abs(value_ - target_) < rest_distance && std::abs(speed_) < rest_speed) jump(target_);
    }
};

// How far a spring from 0 to 1 is after `seconds`, for a move that is drawn from a clock.
inline float spring_progress(const UiSpring &spring, float seconds) {
    if (seconds <= 0) return 0;
    UiMotion motion(0);
    motion.aim(1, spring);
    motion.step(seconds);
    return motion.value();
}

// Progress from 0 to 1 along a curve; it can turn round mid-way and runs back over what it covered.
class UiFade {
    float progress_ = 0;
    bool shown_ = false;

public:
    bool shown() const { return shown_; }

    bool idle() const { return progress_ == (shown_ ? 1.f : 0.f); }

    float progress() const { return progress_; }

    void set(bool shown) { shown_ = shown; }

    void jump(bool shown) {
        shown_ = shown;
        progress_ = shown ? 1.f : 0.f;
    }

    void step(float seconds, float in_seconds, float out_seconds) {
        if (idle()) return;
        const float length = shown_ ? in_seconds : out_seconds;
        const float moved = length > 0 ? seconds / length : 1.f;
        progress_ = std::clamp(progress_ + (shown_ ? moved : -moved), 0.f, 1.f);
    }
};

// The one switch for reduced motion: things fade where they would have moved.
struct UiMotionPreference {
    bool reduced = false;

    void aim(UiMotion &motion, float target, const UiSpring &spring) const {
        if (reduced)
            motion.jump(target);
        else
            motion.aim(target, spring);
    }
};

// The time since the last frame, for things drawn from a clock. A long gap (a map load, an unfocused window) counts as
// a short one, so nothing leaps when the game comes back.
class UiClock {
    static constexpr double longest_step_seconds = .1;
    double last_ = -1;

public:
    float step(double now) {
        const double passed = last_ < 0 ? 0 : std::clamp(now - last_, 0., longest_step_seconds);
        last_ = now;
        return float(passed);
    }
};

}  // namespace native
