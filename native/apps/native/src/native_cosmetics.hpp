#pragma once
#include "nlohmann/json.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <optional>
#include <string>
#include <string_view>
#include <cstdint>

namespace native_render {
// In the world, use the same interpolated time as animated props. It stops with the simulation and
// rewinds with a seek. Isolated previews have their own clock. Hold the last sample on reduced motion.
struct DesignClock {
    double still, period;
    std::optional<double> sampled;
    double held = 0;

    DesignClock(double frame = 0, double cycle = 1) : still(frame), period(cycle), held(frame) {}

    double wrap(double seconds) const {
        const double time = std::fmod(seconds, period);
        return time < 0 ? time + period : time;
    }

    void set(double seconds, bool potato, bool reduced) {
        if (!potato && !reduced) held = wrap(seconds);
        sampled = potato ? still : held;
    }

    float value(double seconds) const { return float(sampled ? *sampled : wrap(seconds)); }
};

// The fourth loadout extension field follows the charm, its options and the worn item.
inline bool wire_sleeves(std::string_view extension) {
    if (extension.size() > 200) return false;
    for (int field = 0; field < 3; ++field) {
        const auto split = extension.find(';');
        if (split == std::string_view::npos) return false;
        extension.remove_prefix(split + 1);
    }
    return extension.substr(0, extension.find(';')) == "1";
}

enum class GhostSource { none, pb, wr, custom };

inline GhostSource ghost_source(std::string_view value) {
    if (value == "pb") {
        return GhostSource::pb;
    }
    return value == "wr" ? GhostSource::wr : GhostSource::custom;
}

inline std::array<float, 3> ghost_source_color(GhostSource source) {
    const uint32_t hex = source == GhostSource::wr ? 0x4fa8ff : source == GhostSource::pb ? 0xffc23d : 0xe9f0fb;
    return {float((hex >> 16) & 255) / 255, float((hex >> 8) & 255) / 255, float(hex & 255) / 255};
}

inline float srgb_linear(float value) {
    return value <= .04045f ? value / 12.92f : std::pow((value + .055f) / 1.055f, 2.4f);
}

inline std::array<float, 3> linear_color(std::array<float, 3> color) {
    for (auto &channel : color) {
        channel = srgb_linear(channel);
    }
    return color;
}

inline float glow_distance(float distance) {
    constexpr float fade_from = 1000, fade_to = 1800;
    const float fraction = std::clamp((distance - fade_from) / (fade_to - fade_from), 0.f, 1.f);
    return 1 - fraction * fraction * (3 - 2 * fraction);
}

inline constexpr int glow_halo_layers = 8;

inline float halo_width(int layer) {
    return .85f + layer * .52f;
}

inline float halo_alpha(int layer) {
    return .08f * std::pow(1 - float(layer) / glow_halo_layers, 1.15f);
}

struct Glow {
    bool enabled = false, aura = true;
    float intensity = .7f;
    std::array<float, 3> color{.741f, .329f, 1};
};

inline std::optional<Glow> parse_glow(const nlohmann::json &value) {
    if (!value.is_object()) return std::nullopt;
    Glow glow;
    glow.enabled = value.contains("enabled") && value["enabled"].is_boolean() && value["enabled"].get<bool>();
    glow.aura = !value.contains("aura") || !value["aura"].is_boolean() || value["aura"].get<bool>();
    if (value.contains("intensity") && value["intensity"].is_number()) {
        const float n = value["intensity"];
        if (std::isfinite(n)) glow.intensity = std::clamp(n, .25f, 1.f);
    }
    const std::string color =
            value.contains("color") && value["color"].is_string() ? value["color"].get<std::string>() : "violet";
    const std::pair<const char *, const char *> presets[] = {
            {"violet", "#bd54ff"},
            {"pink", "#ff65c9"},
            {"cyan", "#54dfff"},
            {"gold", "#ffc654"},
            {"green", "#65ff9b"},
            {"white", "#eef1ff"}
    };
    std::string hex = color;
    for (const auto &preset : presets)
        if (color == preset.first) hex = preset.second;
    if (hex.size() == 7 && hex[0] == '#' && hex.find_first_not_of("0123456789abcdefABCDEF", 1) == std::string::npos) {
        const auto rgb = std::stoul(hex.substr(1), nullptr, 16);
        for (int k = 0; k < 3; k++)
            glow.color[k] = float((rgb >> (16 - 8 * k)) & 255) / 255;
    }
    return glow;
}

// The colourway a replay was run in: field 7 of its packed loadout (loadout.ts packLoadout), absent in older replays.
inline std::optional<std::string> packed_outfit(std::string_view packed) {
    constexpr size_t outfit_field = 7, packed_max_bytes = 200;
    if (packed.size() > packed_max_bytes || !packed.starts_with("2;")) return std::nullopt;
    size_t start = 0;
    for (size_t field = 0; field < outfit_field; ++field) {
        start = packed.find(';', start);
        if (start == std::string_view::npos) return std::nullopt;
        ++start;
    }
    const auto end = packed.find(';', start);
    const auto outfit = packed.substr(start, end == std::string_view::npos ? std::string_view::npos : end - start);
    if (!outfit.starts_with("outfit-") || outfit.size() > 64) return std::nullopt;
    return std::string(outfit);
}

struct AccessoryMotion {
    double last = -1, angle = 0;
    float alert = 0, squash = 0, lean = 0;
    bool grounded = true;
};

inline void advance_accessory(AccessoryMotion &motion, double seconds, float speed, bool grounded, bool snap = false) {
    speed = std::isfinite(speed) ? std::max(0.f, speed) : 0;
    const float desired = 1 - std::exp(-speed / 900.f);
    const double dt = motion.last < 0 || snap || seconds < motion.last ? 0 : std::clamp(seconds - motion.last, 0., .1);
    if (motion.last < 0 || snap || seconds < motion.last) {
        motion.alert = desired;
        motion.squash = 0;
        motion.angle = 0;
    } else {
        motion.alert += (desired - motion.alert) * float(1 - std::exp(-8 * dt));
        motion.squash *= float(std::exp(-12 * dt));
        if (grounded != motion.grounded) motion.squash = grounded ? -.12f : .08f;
        motion.angle = std::fmod(motion.angle + (2 + speed * .012) * dt, 2 * 3.141592653589793);
    }
    motion.lean = motion.alert * .09f;
    motion.grounded = grounded;
    motion.last = seconds;
}

}  // namespace native_render
