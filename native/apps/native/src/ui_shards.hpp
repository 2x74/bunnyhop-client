#pragma once
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <span>

// Thin splinters that fly off something as it lands, slowed by the air and falling (web notify/confetti.ts shards()).
// Where each one is follows from the time since the burst, so a burst holds nothing and needs no step.
namespace native {

struct UiShardBurst {
    int count = 0;
    std::span<const UiColor> colors;
    // Launch speed a second and half a shard's length, both in `unit`; how heavy they are.
    float power = 0;
    float size = 0;
    float gravity = 1;
    // In the panel's units.
    float unit = 1;
    float x = 0;
    float y = 0;
    // Another spread for another burst.
    uint32_t seed = 0;
};

namespace shard_detail {
// An even spread from 0 to 1 that is the same on every frame.
inline float chance(uint32_t seed, uint32_t shard, uint32_t which) {
    uint32_t value = seed * 0x9e3779b9u + shard * 0x85ebca6bu + which * 0xc2b2ae35u;
    value = (value ^ (value >> 15)) * 0x2c1b3c6du;
    value = (value ^ (value >> 12)) * 0x297a2d39u;
    return float((value ^ (value >> 15)) >> 8) / float(1u << 24);
}
}  // namespace shard_detail

// The longest a shard lives.
inline constexpr float shard_seconds = 1.25f;

template <class Hud>
void draw_shards(Hud &hud, const UiShardBurst &burst, float seconds) {
    constexpr float turn = 6.2831853f, drag = 3.2f, fall = 1.05f, thickness = .42f;
    constexpr float shortest_life = .65f, shrinks_to = .4f, fades_at = 2.2f, most_spin = 8;
    if (seconds < 0 || seconds >= shard_seconds) return;
    const float slowed = (1 - std::exp(-drag * seconds)) / drag;
    const float fallen = fall * burst.gravity * (seconds - slowed) / drag;
    for (int i = 0; i < burst.count; ++i) {
        const auto chance = [&](uint32_t which) {
            return shard_detail::chance(burst.seed, uint32_t(i), which);
        };
        const float life = shortest_life + (shard_seconds - shortest_life) * chance(0);
        const float left = 1 - seconds / life;
        if (left <= 0) continue;
        const float angle = float(i) / float(burst.count) * turn + chance(1) * .35f;
        const float speed = burst.power * (.45f + .75f * chance(2));
        const float sideways = std::cos(angle) * speed, down = std::sin(angle) * speed - burst.power * .25f;
        const float half_length = burst.size * (.6f + .8f * chance(3)) * (shrinks_to + (1 - shrinks_to) * left);
        UiColor color = burst.colors[size_t(i) % burst.colors.size()];
        color[3] *= std::min(1.f, left * fades_at);
        hud.overlay_shard(
                burst.x + burst.unit * sideways * slowed,
                burst.y + burst.unit * (down * slowed + fallen),
                burst.unit * half_length * 2,
                burst.unit * half_length * 2 * thickness,
                chance(4) * turn + (chance(5) * 2 - 1) * most_spin * seconds,
                color
        );
    }
}

}  // namespace native
