#pragma once
#include "hud_result.hpp"

// For the picture smoke and the tests only.
namespace native {
// A verified run's result with everything it can say: the numbers, the rows it earned and what to press now.
inline nlohmann::json earned_smoke_rows() {
    return nlohmann::json::array(
            {{{"id", 1u},
              {"kind", "overall"},
              {"ms", 1000},
              {"lines", nlohmann::json::array({"Up 12 places overall"})},
              {"from", 1240u},
              {"to", 1228u},
              {"way", {{"was", .2}, {"now", 1}, {"from", "Platinum"}, {"to", "Diamond"}}}},
             {{"id", 2u},
              {"kind", "title"},
              {"ms", 1700},
              {"name", "Diamond"},
              {"color", "#7ad7ff"},
              {"oldName", "Platinum"},
              {"oldColor", "#b9c3d6"},
              {"lines", nlohmann::json::array({"New rank, up from Platinum"})}},
             {{"id", 3u},
              {"kind", "level"},
              {"ms", 850},
              {"name", "Level up"},
              {"from", 13u},
              {"to", 14u},
              {"lines", nlohmann::json::array({"410 XP to level 15"})}},
             {{"id", 4u},
              {"kind", "achievement"},
              {"ms", 1260},
              {"name", "2 achievements"},
              {"badges", nlohmann::json::array({"#f2b628", "#b9c3d6"})},
              {"lines", nlohmann::json::array({"Eazy Money, Meadowlark", "4.2% of players have Eazy Money"})}},
             {{"id", 5u},
              {"kind", "item"},
              {"ms", 1100},
              {"name", "Nebula"},
              {"color", "#8d5cff"},
              {"side", "Equip"},
              {"key", "E"},
              {"code", "KeyE"},
              {"lines", nlohmann::json::array({"New finish for Eazy Money"})}}}
    );
}

inline HudResult earned_smoke_result() {
    HudResult result;
    result.restart_bind("KeyR");
    result.finish(1, 58.731, 1, 60.104, true);
    result.service(
            {{"generation", 1}, {"status", "verified"}, {"pb", true}, {"rank", 3u}, {"prevRank", 16u}}, 2
    );
    result.earned_message(
            "runNext",
            {{"generation", 1u},
             {"map", "bhop_easyhop"},
             {"tier", "T1"},
             {"tierColor", "#7ee08a"},
             {"detail", "Next map, record 00:41.747"},
             {"behind", "0.120 s behind Rose, #2"}},
            2,
            true
    );
    result.earned_message(
            "runEarned",
            {{"generation", 1u}, {"points", 120u}, {"xp", 450u}, {"beats", earned_smoke_rows()}},
            2,
            true
    );
    result.earned_message("runStanding", {{"generation", 1u}}, 2.5, true);
    return result;
}
}  // namespace native
