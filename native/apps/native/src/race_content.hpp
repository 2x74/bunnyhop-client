#pragma once
#include "hud_text.hpp"
#include <array>
#include <cstddef>
#include <string_view>

// What a race shows on screen, a duel's or the room's (web net/race.ts): the line at the top while it runs, the
// numerals, your place as you come in, and the standings. room_modes.hpp and room_race.hpp fill it in, race_view.hpp
// draws it. Ages are milliseconds, below 0 for what isn't up.
namespace native {

enum class RaceInk { text, dim };

struct RacePiece {
    HudLabel<128> text = {};
    RaceInk ink = RaceInk::text;
    bool strong = false;
    // The race clock: bigger, and as wide as it gets.
    bool clock = false;
    // A new part of the line, with space before it.
    bool apart = false;
};

struct RaceStanding {
    HudLabel<16> place;
    HudLabel<128> name;
    HudLabel<48> time;
    // The winner's row is bigger, yours is lit.
    bool top = false;
    bool lit = false;
};

struct RaceContent {
    std::array<RacePiece, 7> line;
    size_t line_count = 0;

    // 3, 2, 1: each since it came up. "1" holds until the room's GO.
    int numeral = 0;
    double numeral_age = -1;
    double go_age = -1;

    HudLabel<16> place;
    HudLabel<48> place_time;
    double place_age = -1;
    // Since the standings took over, if they have.
    double over_age = -1;

    std::array<RaceStanding, 5> rows;
    size_t row_count = 0;
    HudLabel<128> verdict;
    bool won = false;
    // Places line up in columns; a duel's rows are centred each on its own.
    bool columns = false;

    RacePiece &add(std::string_view text, RaceInk ink = RaceInk::text) {
        RacePiece &piece = line[line_count++];
        piece = {.ink = ink};
        piece.text.assign(text);
        return piece;
    }

    RacePiece &add_apart(std::string_view text, RaceInk ink = RaceInk::text) {
        RacePiece &piece = add(text, ink);
        piece.apart = true;
        return piece;
    }

    void add_clock(std::string_view text) {
        RacePiece &piece = add_apart(text);
        piece.clock = piece.strong = true;
    }

    // Seconds since GO, in tenths as the website's race clock.
    void add_clock(double seconds) {
        HudLabel<48> clock;
        format_hud_time(clock, seconds > 0 ? seconds : 0);
        add_clock(clock.view().substr(0, clock.view().size() - 2));
    }
};

}  // namespace native
