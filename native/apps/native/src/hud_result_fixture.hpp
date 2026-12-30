#pragma once
#include "hud_result.hpp"

// A finish for the picture smokes, the stage and the tests only.
namespace native {

// bhop_eazy's medal times in this fixture, and Bronze held there.
inline MapMedals sample_medals(Medal mine = Medal::bronze) {
    return {.times = {{22'000, 18'500, 16'800, 15'400}}, .mine = mine};
}

// A best by 2.390 s, and Gold for whoever has Bronze.
inline ResultRun sample_run(uint64_t attempt = 1) {
    return {.attempt = attempt,
            .seconds = 16.731,
            .best = 19.121,
            .record = 14.206,
            .counts = true,
            .medals = sample_medals(),
            .jumps = 24,
            .strafes = 51,
            .sync = 92.4f,
            .attempts = 38,
            .played_seconds = 22 * 60};
}

inline nlohmann::json sample_verdict(uint64_t attempt = 1) {
    return {{"generation", attempt},
            {"status", "verified"},
            {"pb", true},
            {"rank", 3u},
            {"prevRank", 16u},
            {"rankOf", 603u}};
}

inline nlohmann::json sample_next(uint64_t attempt = 1) {
    return {{"generation", attempt},
            {"map", "bhop_easyhop"},
            {"tier", "T1"},
            {"tierColor", "#7ee08a"},
            {"behind", "0.120 s behind Rose, #2"}};
}

inline nlohmann::json sample_earned(uint64_t attempt = 1) {
    return {{"generation", attempt}, {"points", 120u}, {"xp", 450u}};
}

inline nlohmann::json sample_pops() {
    return {
            {"pops",
             {{{"id", 1u},
               {"kind", "rank"},
               {"ms", 2800},
               {"name", "Diamond II"},
               {"sub", "New rank, up from Diamond I"},
               {"color", "#7ad7ff"}},
              {{"id", 2u}, {"kind", "level"}, {"ms", 2000}, {"name", "Level 14"}, {"number", "14"}},
              {{"id", 3u},
               {"kind", "achievement"},
               {"ms", 2400},
               {"name", "Eazy Money"},
               {"sub", "4.2% of players have it"},
               {"color", "#f2b628"}},
              {{"id", 4u},
               {"kind", "item"},
               {"ms", 4500},
               {"name", "Nebula"},
               {"sub", "Knife, E to equip"},
               {"color", "#8d5cff"},
               {"code", "KeyE"},
               {"idleSub", "Knife, J to equip"},
               {"idleCode", "KeyJ"}}}}
    };
}

}  // namespace native
