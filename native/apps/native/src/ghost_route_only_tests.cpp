// Route only after watching a replay: the WR ghost raced from slot 0, the player watches a run from the leaderboard and
// comes back. The ghost must keep its source, so the menu doesn't load a second copy, and no copy may show its body.
#include "race_ghost_imports.hpp"
#include "ghost_trails.hpp"
#include "test_bsp.hpp"
#include <chrono>
#include <fstream>
#include <iostream>
#include <thread>

namespace {
void check(bool ok, const char *message) {
    if (!ok) throw std::runtime_error(message);
}

struct Renderer {
    std::array<native_render::GhostPath, native::GhostSlots::slot_count> paths;
    std::array<unsigned, native::GhostSlots::slot_count> installs{};

    void set_ghost_path(unsigned slot, native_render::GhostPath path) {
        paths[slot] = std::move(path);
        ++installs[slot];
    }
};

struct Chat {
    std::string error;

    void push(const std::string &message, const char *, const char *, double) { error = message; }
};

struct Fixture {
    std::filesystem::path directory;
    std::string map;
};

Fixture write_fixture() {
    const auto directory =
            std::filesystem::temp_directory_path()
            / ("bunnyhop-route-only-" + std::to_string(std::chrono::steady_clock::now().time_since_epoch().count()));
    std::filesystem::create_directories(directory / "models" / "fixture");
    const auto box = native::test::make_box_model();
    std::ofstream(directory / "models" / "fixture" / "box.mdl", std::ios::binary)
            .write(reinterpret_cast<const char *>(box.data()), box.size());
    const auto bsp = native::test::make_bsp();
    const auto map = (directory / "fixture.bsp").string();
    std::ofstream(map, std::ios::binary).write(reinterpret_cast<const char *>(bsp.data()), bsp.size());
    return {directory, map};
}

void record_run(BhContext *core, const Fixture &fixture) {
    BhRunOptions options{};
    bh_default_run_options(&options);
    const std::array<BhZone, 2> zones = {
            BhZone{0, 0, 0, {-100, -100, -10000}, {18, 100, 1000}},
            BhZone{1, 0, 0, {300, -100, -10000}, {1000, 100, 1000}}
    };
    check(bh_run_configure(core, &options, zones.data(), zones.size()) && bh_reset(core), "fixture timer failed");
    check(bh_set_position(core, 10, 20, 65, 0), "fixture placement failed");
    check(bh_record_begin(core, "", "autohop", "test", 100), "fixture recorder failed");
    BhCmd command{};
    command.forward = 400;
    BhState state{};
    BhRunState run{};
    for (unsigned tick = 0; tick < 4096 && run.status != 2; ++tick)
        check(bh_step(core, &command, &state) && bh_run_state(core, &run), "fixture tick failed");
    check(run.status == 2, "fixture run did not finish");
    const auto replay = (fixture.directory / "fixture.bhr").string();
    if (!bh_record_end(core) || !bh_record_write_bhr(core, replay.c_str()))
        throw std::runtime_error(bh_last_error(core));
}

struct Session {
    const Fixture &fixture;
    BhContext *live;
    native::RaceGhostImports imports;
    native::GhostSlots ghosts;
    Renderer renderer;
    Chat chat;

    Session(const Fixture &fixture, BhContext *live) : fixture(fixture), live(live) {}

    // A race ghost request as the client passes it on (it always replaces), waited on until it lands or fails.
    bool import(unsigned slot, const char *source, const char *id = "fixture.bhr") {
        const nlohmann::json request = {
                {"ghostSlot", slot},
                {"source", source},
                {"track", 0},
                {"style", "autohop"},
                {"id", id},
                {"replace", true}
        };
        const auto decode = [](const std::string &) {
            return std::vector<uint8_t>{};
        };
        const auto installs = renderer.installs[slot];
        chat.error.clear();
        imports.request(request, fixture.map, fixture.directory.string(), fixture.directory, decode);
        const auto deadline = std::chrono::steady_clock::now() + std::chrono::seconds(15);
        while (renderer.installs[slot] == installs && chat.error.empty()
               && std::chrono::steady_clock::now() < deadline) {
            imports.poll(ghosts, live, &renderer, 0, "autohop", chat, 0);
            std::this_thread::sleep_for(std::chrono::milliseconds(5));
        }
        return renderer.installs[slot] != installs;
    }

    // race-ghosts.ts: the menu loads its WR ghost again unless a slot reports one for this map, style and track.
    bool menu_sees(const char *source) const {
        for (const auto &ghost : ghosts.report("fixture"))
            if (ghost.at("source") == source && ghost.at("map") == "fixture" && ghost.at("style") == "autohop"
                && ghost.at("track") == 0)
                return true;
        return false;
    }

    std::vector<unsigned> bodies(const native_render::GhostOptions &options) const {
        const std::array<bool, native::GhostSlots::slot_count> available = {true, true, true, true};
        const int route = native_render::select_route_slot(options, renderer.paths, available);
        std::vector<unsigned> shown;
        for (unsigned slot = 0; slot < native::GhostSlots::slot_count; ++slot)
            if (ghosts.slots[slot].loaded() && !native_render::route_only_hides(options, renderer.paths, route, slot))
                shown.push_back(slot);
        return shown;
    }
};

void watch_and_return(Session &session) {
    check(session.import(0, "wr"), "WR race ghost request failed");
    check(session.ghosts.slots[0].loaded() && session.renderer.paths[0].source == native_render::GhostSource::wr,
          "WR race ghost did not load");
    check(session.menu_sees("wr"), "the menu cannot find the WR ghost");
    // Watch on a leaderboard row (replays.ts watchRequest -> sendReplay "play"): no ghost slot or source in it.
    session.ghosts.request_source({{"type", "replayData"}, {"action", "play"}, {"name", "mail"}, {"map", ""}});
    check(session.menu_sees("wr"), "watching a replay relabelled the WR ghost, so the menu loads a second copy");
    // Race on a row whose replay fails to load: the WR ghost stays as it was.
    session.ghosts.request_source(
            {{"type", "replayData"}, {"action", "ghost"}, {"ghostSlot", 0}, {"source", "custom"}}
    );
    check(!session.import(0, "custom", "missing.bhr") && !session.chat.error.empty(), "a missing replay loaded");
    check(session.menu_sees("wr"), "a race ghost that never loaded relabelled the WR ghost");
    check(!session.ghosts.slots[1].loaded(), "a second ghost loaded");
}

void route_only_hides_every_copy(Session &session) {
    native_render::GhostOptions options;
    options.read({{"ghostRoute", true}, {"ghostRouteOnly", true}});
    check(session.bodies(options).empty(), "route only drew the WR ghost");
    // The Replays tab's "Load WR" into Ghost 2 is the same run again: route only hides it too, as the website does.
    check(session.import(1, "wr"), "second WR ghost did not load");
    check(session.bodies(options).empty(), "route only drew a second copy of the WR ghost");
    options.read({{"ghostRoute", true}, {"ghostRouteOnly", false}});
    check(session.bodies(options) == std::vector<unsigned>{0, 1}, "turning route only off did not show the ghosts");
    // A custom ghost is its own run: routing it hides only that one.
    check(session.import(2, "custom") && session.import(3, "custom"), "custom ghosts did not load");
    options.read({{"ghostRoute", true}, {"ghostRouteOnly", true}, {"ghostRouteSource", "custom"}});
    check(session.bodies(options) == std::vector<unsigned>{0, 1, 3}, "route only hid a custom ghost off the route");
    options.read({{"ghostRoute", true}, {"ghostRouteOnly", true}, {"ghostRouteSource", "wr"}});
    check(session.bodies(options) == std::vector<unsigned>{2, 3}, "route only hid a ghost of another kind");
    options.read({{"ghostRoute", false}, {"ghostRouteOnly", true}});
    check(session.bodies(options).size() == 4, "route only without a route hid a ghost");
}

// A "ghost" request waiting for its map keeps the source it named, whatever a later request for the slot names.
void a_waiting_request_keeps_its_source() {
    native::GhostSlots ghosts;
    ghosts.request_source({{"type", "replayData"}, {"action", "ghost"}, {"ghostSlot", 1}, {"source", "pb"}});
    ghosts.hold_request(1);
    ghosts.request_source({{"type", "replayData"}, {"action", "ghost"}, {"ghostSlot", 1}, {"source", "wr"}});
    ghosts.resume_request();
    check(ghosts.requested_sources[1] == native_render::GhostSource::pb, "the waiting request loads as another source");
}
}  // namespace

int main() {
    Fixture fixture;
    try {
        fixture = write_fixture();
        std::unique_ptr<BhContext, decltype(&bh_destroy)> live(bh_create(), bh_destroy);
        check(live && bh_load_map(live.get(), fixture.map.c_str(), fixture.directory.string().c_str()),
              "fixture map failed");
        record_run(live.get(), fixture);
        Session session(fixture, live.get());
        watch_and_return(session);
        route_only_hides_every_copy(session);
        a_waiting_request_keeps_its_source();
        std::filesystem::remove_all(fixture.directory);
        std::cout << "Route only holds after watching a replay and hides every copy of the routed ghost\n";
        return 0;
    } catch (const std::exception &error) {
        if (!fixture.directory.empty()) std::filesystem::remove_all(fixture.directory);
        std::cerr << error.what() << '\n';
        return 1;
    }
}
