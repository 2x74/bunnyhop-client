// The stage zones the menu numbers for !s / !stages, and the teleport message it sends back.
#include "freecam.hpp"
#include "stage_zones.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <iostream>
#include <limits>

namespace {

BhZone zone(uint32_t kind, uint32_t track, uint32_t index) {
    return BhZone{kind, track, index, {0, 0, 0}, {64, 64, 128}};
}

void lists_only_stage_zones() {
    const auto out = native::stage_zones_json({zone(0, 0, 0), zone(2, 0, 3), zone(3, 0, 1), zone(2, 1, 1)});
    assert(out.size() == 2);
    assert(out[0]["track"] == 0 && out[0]["index"] == 3);
    assert(out[1]["track"] == 1 && out[1]["index"] == 1);
    assert(out[0]["maxs"][2] == 128.0);
}

void reads_a_stage_message() {
    const auto target = native::stage_target(
            {{"type", "practice"}, {"action", "stage"}, {"position", {32.0, -8.5, 102.0}}, {"line", "Stage 2 of 3"}}
    );
    assert(target);
    assert(target->position[1] == -8.5f);
    assert(target->line == "Stage 2 of 3");
}

void refuses_malformed_messages() {
    const auto infinity = std::numeric_limits<double>::infinity();
    assert(!native::stage_target({{"action", "stage"}}));
    assert(!native::stage_target({{"position", {1.0, 2.0}}, {"line", "x"}}));
    assert(!native::stage_target({{"position", {1.0, "2", 3.0}}, {"line", "x"}}));
    assert(!native::stage_target({{"position", {1.0, infinity, 3.0}}, {"line", "x"}}));
    assert(!native::stage_target({{"position", {1.0, 2.0, 3.0}}, {"line", 4}}));
}

}  // namespace

int main() {
    lists_only_stage_zones();
    reads_a_stage_message();
    refuses_malformed_messages();
    // The free camera holds the player still: a stage teleport waits like every other practice tool.
    assert(native::freecam_blocks_practice("stage"));
    std::cout << "stage zones ok\n";
}
