#pragma once
#include "ui_motion.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstddef>

// The website's moves for things that come and go (web notify/spring.ts): each gives the pose at a part of its time,
// 0 to 1. Lengths are HUD units, down is positive.
namespace native::ui_moves {

constexpr float hop_seconds = .3f;
constexpr float hop_off_seconds = .2f;
constexpr UiCurve rise{.33f, 1, .68f, 1};
constexpr UiCurve fall{.32f, 0, .67f, 0};

inline float between(float from, float to, float share) {
    return from + (to - from) * share;
}

// In along a short arc, from `from` over a point `apex` above its place, landing with a squash.
inline UiPose hop_in(float time, float from, float apex) {
    constexpr float top_at = .55f, lands_at = .82f, squash_wide = 1.05f, squash_tall = .92f;
    UiPose pose;
    if (time >= 1) return pose;
    if (time < top_at) {
        const float share = rise.at(std::max(0.f, time) / top_at);
        pose.y = between(from, -apex, share);
        pose.opacity = share;
        return pose;
    }
    if (time < lands_at) {
        const float share = fall.at((time - top_at) / (lands_at - top_at));
        pose.y = between(-apex, 0, share);
        pose.wide = between(1, squash_wide, share);
        pose.tall = between(1, squash_tall, share);
        return pose;
    }
    const float share = (time - lands_at) / (1 - lands_at);
    pose.wide = between(squash_wide, 1, share);
    pose.tall = between(squash_tall, 1, share);
    return pose;
}

// Out with a small hop up, then away to `drop`.
inline UiPose hop_off(float time, float drop) {
    constexpr float top_at = .35f, up = 4;
    UiPose pose;
    if (time <= 0) return pose;
    if (time < top_at) {
        pose.y = -up * rise.at(time / top_at);
        return pose;
    }
    const float share = fall.at((std::min(time, 1.f) - top_at) / (1 - top_at));
    pose.y = between(-up, drop, share);
    pose.opacity = 1 - share;
    return pose;
}

// A shake of the head, for an error; how far to the side.
inline float shake(float time) {
    constexpr std::array<float, 5> sides = {0, -5, 4, -2, 0};
    if (time <= 0 || time >= 1) return 0;
    const float at = ui_curves::ease_out.at(time) * float(sides.size() - 1);
    const auto step = std::min(size_t(at), sides.size() - 2);
    return between(sides[step], sides[step + 1], at - float(step));
}

}  // namespace native::ui_moves
