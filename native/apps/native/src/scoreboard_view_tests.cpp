// The Tab board as it moves: there on the key's first frame, rows on their way to new places, a finish that lights its
// row up, and every player of a full room on screen.
#include "kit_probe.hpp"
#include "scoreboard_view.hpp"
#include <cassert>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <new>
#include <string>
#include <vector>

static bool count_allocations = false;
static size_t allocation_count = 0;

void *operator new(std::size_t bytes) {
    if (count_allocations) ++allocation_count;
    if (void *memory = std::malloc(bytes ? bytes : 1)) return memory;
    throw std::bad_alloc();
}

void operator delete(void *memory) noexcept {
    std::free(memory);
}

void operator delete(void *memory, std::size_t) noexcept {
    std::free(memory);
}

namespace {
using namespace native;
using Json = nlohmann::json;
constexpr float frame_seconds = 1.f / 120;

Json player(int slot, const std::string &name, double pb) {
    return {{"slot", slot}, {"name", name}, {"style", "autohop"}, {"pb", pb}, {"ping", 20}, {"statusKind", "idle"}};
}

Json message(std::vector<Json> players) {
    Json rows = Json::array();
    for (auto &row : players)
        rows.push_back(std::move(row));
    return {{"head", {{"room", "Test"}, {"map", "bhop_test"}, {"tier", 2}, {"max", 16}}}, {"rows", rows}};
}

struct Bench {
    std::unique_ptr<KitProbe> hud = std::make_unique<KitProbe>();
    std::unique_ptr<ScoreboardView> view = std::make_unique<ScoreboardView>();
    HudScoreboard board;
    ScoreLocal local;
    double now = 10;
    float percent = 100;

    void frame(bool open, int count = 1) {
        for (int i = 0; i < count; ++i) {
            now += frame_seconds;
            hud->clear();
            hud->step_seconds = frame_seconds;
            view->draw(*hud, {1920, 1080, percent, open, now, 0, &local, "autohop"}, board);
        }
    }

    float height_of(std::string_view name) const {
        const auto *label = hud->find(name);
        assert(label);
        return label->y;
    }
};

void check_key() {
    Bench bench;
    bench.board.contract(message({player(1, "anna", 12), player(2, "ben", 13)}));
    bench.frame(false);
    assert(bench.hud->frames == 0);
    // The first frame after the press has every row, close to opaque.
    bench.frame(true);
    assert(bench.hud->has("anna") && bench.hud->has("ben") && bench.hud->find("anna")->opacity >= .7f);
    bench.frame(true, 60);
    assert(bench.hud->find("anna")->opacity == 1);
    const float rest = bench.height_of("anna");
    // It leaves from the first frame after the key goes up, and is gone soon.
    bench.frame(false);
    assert(bench.hud->find("anna")->opacity < 1);
    bench.frame(false, 14);
    assert(bench.hud->frames == 0 && !bench.view->visible());
    // Pressed again half way out, it carries on from there.
    bench.frame(true, 60);
    bench.frame(false, 5);
    const float leaving = bench.hud->find("anna")->opacity;
    bench.frame(true);
    assert(bench.hud->find("anna")->opacity >= leaving);
    bench.frame(true, 60);
    assert(bench.height_of("anna") == rest);
}

void check_glide() {
    Bench bench;
    bench.board.contract(message({player(1, "anna", 12), player(2, "ben", 13), player(3, "cleo", 14)}));
    bench.frame(true, 60);
    const float first = bench.height_of("anna"), last = bench.height_of("cleo");
    bench.board.contract(message({player(1, "anna", 12), player(2, "ben", 13), player(3, "cleo", 11)}));
    bench.frame(true, 4);
    assert(bench.height_of("cleo") < last && bench.height_of("cleo") > first);
    assert(bench.height_of("anna") > first);
    bench.frame(true, 120);
    assert(bench.height_of("cleo") == first && bench.height_of("ben") == last);
    // Someone who leaves fades out where they stood.
    bench.board.contract(message({player(3, "cleo", 11), player(2, "ben", 13)}));
    bench.frame(true, 4);
    assert(bench.hud->has("anna") && bench.hud->find("anna")->opacity < 1);
    bench.frame(true, 60);
    assert(!bench.hud->has("anna"));
    // Reduced motion: at once.
    bench.hud->preference.reduced = true;
    bench.board.contract(message({player(3, "cleo", 14), player(2, "ben", 13)}));
    bench.frame(true);
    assert(bench.height_of("ben") == first);
}

Json finished(Json row, const char *time) {
    row["status"] = time;
    row["statusKind"] = "finished";
    return row;
}

void check_finish() {
    Bench bench;
    const auto anna = player(1, "anna", 12), ben = player(2, "ben", 13);
    bench.board.contract(message({anna, ben}));
    bench.frame(true, 60);
    assert(bench.hud->washes == 0);
    bench.board.contract(message({anna, finished(ben, "0:14.000")}));
    bench.frame(true);
    assert(bench.hud->washes == 1);
    const float strong = bench.hud->gradients[0].color[3];
    bench.frame(true, 120);
    assert(bench.hud->washes == 1 && bench.hud->gradients[0].color[3] < strong);
    bench.frame(true, 160);
    assert(bench.hud->washes == 0);
    // The same finish told again is not another one; a new time is.
    bench.board.contract(message({anna, finished(ben, "0:14.000")}));
    bench.frame(true);
    assert(bench.hud->washes == 0);
    bench.board.contract(message({anna, finished(ben, "0:13.500")}));
    bench.frame(true);
    assert(bench.hud->washes == 1);
    // A board that wasn't up when it happened, and someone who joined with a finished run, light nothing.
    bench.now += 5;
    bench.board.contract(message({finished(anna, "0:12.500"), finished(player(3, "cleo", 15), "0:15.000")}));
    bench.frame(true);
    assert(bench.hud->washes == 0);
    // Your own finish lights up from the game itself, before the room says so.
    auto you = player(4, "you", 20);
    you["you"] = true;
    bench.board.contract(message({you}));
    bench.local = {1, 19.9, false};
    bench.frame(true, 60);
    bench.local = {2, 20.1, false};
    bench.frame(true);
    assert(bench.hud->washes == 1 && bench.hud->has("00:20.100"));
}

std::vector<Json> crowd(int count, int you) {
    std::vector<Json> rows;
    for (int slot = 0; slot < count; ++slot) {
        rows.push_back(player(slot, "player" + std::to_string(slot) + ".", 10 + slot));
        rows.back()["you"] = slot == you;
    }
    return rows;
}

void check_sizes() {
    for (const int count : {1, 16, 24, 40, 64}) {
        Bench bench;
        const int you = std::min(3, count - 1);
        const auto your_name = "player" + std::to_string(you) + ".";
        bench.board.contract(message(crowd(count, you)));
        bench.frame(true, 60);
        assert(bench.hud->names == size_t(count));
        for (const float percent : {50.f, 175.f}) {
            bench.percent = percent;
            bench.frame(true, 60);
            assert(bench.hud->has(your_name));
        }
    }
    // A screen too small for everyone shows the rows around yours and says so.
    Bench bench;
    bench.percent = 175;
    bench.board.contract(message(crowd(64, 50)));
    bench.frame(true, 60);
    assert(bench.hud->names < 64 && bench.hud->has("player50.") && !bench.hud->has("player2."));
    assert(bench.hud->has(" of 64"));
    for (const float percent : {50.f, 100.f, 125.f, 175.f}) {
        const HudGeometry geometry(1280, 720, percent);
        for (const int count : {0, 1, 16, 24, 40, 64, 200}) {
            bench.board.contract(message(crowd(count, 0)));
            const auto layout = board_layout(geometry, bench.board);
            assert(layout.panel.x >= 0 && layout.panel.y >= 0 && layout.panel.right() <= geometry.width);
            assert(layout.panel.bottom() <= geometry.height && layout.row_height >= board_look::row_shortest);
        }
    }
}

void check_names() {
    Bench bench;
    auto row = player(1, "A name of twenty-four ch", 12);
    row["rank"] = {{"name", "Hopper"}, {"color", "#ffd45e"}};
    row["host"] = true;
    bench.board.contract(message({row}));
    bench.frame(true, 60);
    assert(bench.hud->has("A name of twenty-four ch") && bench.hud->has("Hopper") && bench.hud->has("host"));
    // The rank tag gives way before the name does, and only a name wider than its column is cut.
    row["name"] = "A name of thirty-five letters, all in";
    bench.board.contract(message({row}));
    bench.frame(true, 60);
    assert(bench.hud->has("letters, all in") && !bench.hud->has("Hopper"));
    row["name"] = std::string(120, 'w');
    bench.board.contract(message({row}));
    bench.frame(true, 60);
    assert(!bench.hud->has(std::string(120, 'w')) && bench.hud->has("\u2026"));
}

void check_colors() {
    Bench bench;
    bench.hud->probe_theme.accent = UiColor{.2f, .4f, .6f, 1};
    bench.board.contract(message({player(1, "anna", 12)}));
    bench.frame(true);
    assert(bench.hud->find("00:12.000")->color == UiColor({.2f, .4f, .6f, 1}));
}

// A steady board, its clocks running, takes no memory.
void check_allocations() {
    Bench bench;
    bench.board.contract(message(crowd(64, 3)));
    bench.local = {1, 5, false};
    bench.frame(true, 60);
    count_allocations = true;
    for (int frame = 0; frame < 120; ++frame) {
        bench.local.seconds += frame_seconds;
        bench.frame(true);
    }
    bench.frame(false, 30);
    count_allocations = false;
    assert(allocation_count == 0);
}
}  // namespace

int main() {
    check_key();
    check_glide();
    check_finish();
    check_sizes();
    check_names();
    check_colors();
    check_allocations();
    std::puts("Tab board: key, glides, finishes, sizes and names as expected");
}
