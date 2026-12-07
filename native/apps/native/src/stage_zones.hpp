#pragma once
#include "bunnyhop_native.h"
#include <nlohmann/json.hpp>
#include <array>
#include <cmath>
#include <optional>
#include <string>
#include <vector>

namespace native {

// The menu's view of the map's stage zones (web stages.ts numbers and plans the !s / !stages commands from them).
// Built once when a map's zones load: the menu state carries it every publish.
inline constexpr uint32_t zone_kind_stage = 2;

inline nlohmann::json stage_zones_json(const std::vector<BhZone> &zones) {
    auto out = nlohmann::json::array();
    for (const auto &zone : zones) {
        if (zone.kind != zone_kind_stage) continue;
        out.push_back(
                {{"track", zone.track},
                 {"index", zone.index},
                 {"mins", std::array<float, 3>{zone.mins[0], zone.mins[1], zone.mins[2]}},
                 {"maxs", std::array<float, 3>{zone.maxs[0], zone.maxs[1], zone.maxs[2]}}}
        );
    }
    return out;
}

// A stage teleport's place and the line to show after it (the menu's stagePoint and stageLine).
struct StageTarget {
    std::array<float, 3> position{};
    std::string line;
};

// The menu's {type:"practice", action:"stage", position:[x,y,z], line} message; nothing for anything malformed.
inline std::optional<StageTarget> stage_target(const nlohmann::json &message) {
    const auto position = message.find("position");
    const auto line = message.find("line");
    if (position == message.end() || !position->is_array() || position->size() != 3) return std::nullopt;
    if (line == message.end() || !line->is_string()) return std::nullopt;
    StageTarget target;
    for (size_t axis = 0; axis < 3; ++axis) {
        if (!(*position)[axis].is_number()) return std::nullopt;
        const double value = (*position)[axis].get<double>();
        if (!std::isfinite(value)) return std::nullopt;
        target.position[axis] = float(value);
    }
    target.line = line->get<std::string>();
    return target;
}

}  // namespace native
