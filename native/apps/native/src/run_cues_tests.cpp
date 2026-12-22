// Run feedback: the split cues, the speed notes and the best run's splits they compare with.
#include "run_cues.hpp"
#include "split_book.hpp"
#include <cstdio>
#include <cstring>
#include <stdexcept>

namespace {
void require(bool condition, const std::string &message) {
    if (!condition) throw std::runtime_error(message);
}

void split_cues() {
    require(!std::strcmp(native::split_cue(std::nullopt), "split"), "no best run: the plain cue");
    require(!std::strcmp(native::split_cue(-.01), "split_ahead"), "ahead");
    require(!std::strcmp(native::split_cue(0.), "split_ahead"), "level counts as ahead");
    require(!std::strcmp(native::split_cue(.01), "split_behind"), "behind");
}

void speed_notes_rise_once_per_run() {
    native::SpeedNotes notes;
    require(!notes.tick(true, 399), "nothing under 400");
    require(notes.tick(true, 401) == 1., "400 plays the first note");
    require(!notes.tick(true, 450) && !notes.tick(true, 380) && !notes.tick(true, 420), "once per run");
    const auto third = notes.tick(true, 650);
    require(third && std::abs(*third - std::exp2(4 / 12.)) < 1e-12, "a jump past 500 plays 600's note");
    const auto last = notes.tick(true, 1100);
    require(last && std::abs(*last - std::exp2(16 / 12.)) < 1e-12, "1,100 is the top note");
    require(!notes.tick(true, 1200) && !notes.tick(true, 5000), "nothing over 1,100");
    require(!notes.tick(false, 900), "nothing outside a run");
    require(notes.tick(true, 405) == 1., "the next run starts over");
    require(!notes.tick(true, NAN), "a broken speed is silent");
}

constexpr uint32_t main_track = 0;

// Three splits a second apart from `first`, ending at `end`.
bool run(native::SplitBook &book, const std::string &style, double first, double end) {
    book.start();
    for (uint32_t split = 1; split <= 3; ++split)
        book.reach(style, main_track, split, first + split - 1, std::nullopt);
    return book.finish(style, main_track, end, 1);
}

void splits_compare_with_the_best_run() {
    native::SplitBook book;
    require(!run(book, "autohop", 5, 20), "nothing is kept without a map");
    book.set_map("bhop_a", "sha-a");
    require(!book.reach("autohop", main_track, 1, 5, std::nullopt), "the first run has nothing to compare with");
    require(run(book, "autohop", 5, 20), "a first run is the best");
    book.start();
    const auto ahead = book.reach("autohop", main_track, 1, 4.5, 20.);
    require(ahead && std::abs(*ahead + .5) < 1e-9, "ahead by half a second");
    const auto behind = book.reach("autohop", main_track, 2, 6.25, 20.);
    require(behind && std::abs(*behind - .25) < 1e-9, "behind by a quarter");
    require(!book.reach("autohop", main_track, 4, 9, 20.), "a split the best run didn't have");
    require(!book.reach("autohop", main_track, 0, 9, 20.), "split counts start at 1");
    require(!book.finish("autohop", main_track, 21, 2), "a slower run isn't kept");
    book.start();
    require(!book.reach("autohop", main_track, 1, 4.5, 18.), "a faster best from elsewhere: nothing to compare with");
    require(!book.reach("scroll", main_track, 1, 4.5, std::nullopt), "another style has its own");
    require(!book.reach("autohop", 1, 1, 4.5, std::nullopt), "so does another track");
    book.set_map("bhop_a", "sha-b");
    require(!book.reach("autohop", main_track, 1, 4.5, std::nullopt), "and another version of the map");
}

void a_run_without_splits_keeps_the_last_one() {
    native::SplitBook book;
    book.set_map("bhop_a", "sha");
    require(run(book, "autohop", 5, 20), "kept");
    book.start();
    require(!book.finish("autohop", main_track, 10, 2), "no splits, nothing to keep");
}

void saved_splits_come_back() {
    native::SplitBook book;
    book.set_map("bhop_a", "sha");
    run(book, "autohop", 5, 20);
    auto saved = book.snapshot();
    saved.push_back({{"map", ""}, {"build", ""}, {"style", "x"}, {"track", 0}, {"time", 3}, {"splits", {1}}});
    saved.push_back({{"map", "bhop_b"}, {"time", "soon"}});
    saved.push_back(3);
    native::SplitBook loaded;
    loaded.restore(saved);
    require(loaded.snapshot() == book.snapshot(), "damaged entries are left out");
    loaded.set_map("bhop_a", "sha");
    require(loaded.reach("autohop", main_track, 1, 6, std::nullopt) == 1., "the best run's splits are back");
    loaded.restore({{"not", "a list"}});
    require(loaded.snapshot().empty(), "a damaged file is empty");
}
}  // namespace

int main() {
    try {
        split_cues();
        speed_notes_rise_once_per_run();
        splits_compare_with_the_best_run();
        a_run_without_splits_keeps_the_last_one();
        saved_splits_come_back();
        std::printf("Run cues: splits, speed notes and the best run's splits\n");
        return 0;
    } catch (const std::exception &error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
}
