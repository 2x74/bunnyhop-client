#include "menu_reload.hpp"
#include <cassert>
#include <chrono>

using namespace std::chrono_literals;

namespace {

void test_a_page_that_keeps_dying_is_left_alone() {
    native::MenuReloads reloads;
    const auto start = std::chrono::steady_clock::now();
    assert(reloads.allow(start));
    assert(reloads.allow(start + 1s));
    assert(reloads.allow(start + 2s));
    assert(!reloads.allow(start + 3s));
    assert(!reloads.allow(start + 9min));
    assert(reloads.allow(start + 10min));
    assert(!reloads.allow(start + 10min));
}

void test_a_finish_waits_for_the_page() {
    native::MenuHandover held;
    held.hold({{"type", "beat"}, {"generation", 4}});
    held.hold({{"type", "finish"}, {"generation", 4}, {"replayId", "a.bhr"}});
    held.hold({{"type", "finish"}, {"generation", 5}, {"replayId", "b.bhr"}});
    const auto events = held.take_finishes();
    assert(events.size() == 4);
    assert(events[0] == nlohmann::json({{"type", "reset"}, {"generation", 4}}));
    assert(events[1].at("replayId") == "a.bhr");
    assert(events[2] == nlohmann::json({{"type", "reset"}, {"generation", 5}}));
    assert(events[3].at("replayId") == "b.bhr");
    assert(held.take_finishes().empty());
}

}  // namespace

int main() {
    test_a_page_that_keeps_dying_is_left_alone();
    test_a_finish_waits_for_the_page();
}
