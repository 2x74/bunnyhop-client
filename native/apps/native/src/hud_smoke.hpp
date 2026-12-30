#pragma once
#include "hud_result_fixture.hpp"
#include "hud.hpp"
#include "menu_backdrop.hpp"
#include "hud_editor_layout.hpp"
#include "look_menu.hpp"
#include "room_state.hpp"
#include "room_modes.hpp"
#include "spectate.hpp"
#include "weapon_menu.hpp"
#include <filesystem>
#include <fstream>

namespace native {
// The timer, speed, FPS and run stats change every frame while running. Once each digit has
// been drawn, new values must not reach the system rasterizer.
inline void numeric_hud_smoke(NativeHud &hud, int width, int height) {
    constexpr int frames_per_pass = 120;
    BhSnapshot snapshot{};
    snapshot.health = 100;
    BhRunState run{};
    run.status = 1;
    BhCmd command{};
    const auto draw_frames = [&](int first_frame) {
        for (int frame = first_frame; frame < first_frame + frames_per_pass; ++frame) {
            snapshot.player.velocity[0] = 250.f + float(frame) * 7.3f;
            snapshot.player.tick = uint32_t(frame);
            run.seconds = double(frame) * .0137;
            run.jumps = uint32_t(frame / 9);
            run.strafes = uint32_t(frame / 4);
            run.sync_percent = 80 + double(frame % 200) * .1;
            hud.draw(
                    width,
                    height,
                    snapshot,
                    run,
                    command,
                    "bhop_lol_tutorial",
                    "autohop",
                    "",
                    900.f + float(frame),
                    true,
                    true,
                    false,
                    BhWeaponReport{}
            );
        }
    };
    draw_frames(0);
    const auto warmed = hud.rasterizations();
    draw_frames(frames_per_pass);
    if (hud.rasterizations() != warmed) throw std::runtime_error("Changing HUD numbers were rasterized again");
}

// The JHUD and the speed against the ghost show new numbers on every jump, arrows and all. They come from the digit
// atlas and drawn shapes, so nothing reaches the system rasterizer even the first time.
inline void jump_readouts_smoke(NativeHud &hud, int width, int height) {
    constexpr int jumps = 300;
    constexpr double tick_interval = .01;
    auto settings = default_settings();
    settings["hudLayoutWeb"]["jhud"]["on"] = true;
    settings["hudLayoutWeb"]["ghostSpeed"]["on"] = true;
    settings["hudJhudJss"] = true;
    settings["hudJhudAnalyzer"] = true;
    hud.preferences(settings);
    BhSnapshot snapshot{};
    BhRunState run{};
    run.status = 1;
    const auto draw_frame = [&]() {
        hud.draw(width, height, snapshot, run, BhCmd{}, "map", "autohop", "", 900, true, true, false, BhWeaponReport{});
    };
    draw_frame();
    const auto before = hud.rasterizations();
    for (int jump = 1; jump <= jumps; ++jump) {
        JhudReport report;
        report.jump = unsigned(jump);
        report.speed = 280 + jump * 3;
        report.gain = 50 + float(jump % 500) * .1f;
        report.sync = 90 - float(jump % 300) * .1f;
        report.jss = .5 + double(jump % 100) * .01;
        hud.jhud.show(report, uint32_t(jump), tick_interval);
        hud.extras.ghost_speed.show(double(jump % 200) - 100);
        draw_frame();
    }
    if (hud.rasterizations() != before) throw std::runtime_error("The JHUD or speed against the ghost was rasterized");
    hud.jhud.clear();
    hud.extras.ghost_speed.show(std::nullopt);
    hud.preferences(default_settings());
}

// Every gameplay element with something to show, as in a start zone or mid-run with the strafe trainer, jump stats,
// keys, splits and chat on. Shared by the layout check below and the presentation smoke's screenshots.
struct HudLayoutFixture {
    bool running = false;
    float percent = 100;
    std::string_view preset = "classic";
};

inline Json hud_layout_fixture_settings(float percent, std::string_view preset = "classic") {
    auto settings = default_settings();
    settings.update(hud_preset(preset));
    settings["hudScale"] = percent;
    settings["jumpStats"] = true;
    settings["strafeTrainer"] = true;
    settings["strafeTrainerHints"] = true;
    settings["speedGraph"] = true;
    settings["hudPlace"] = "top";
    auto &layout = settings["hudLayoutWeb"];
    for (const char *id : {"fps", "graph", "jumpStats", "strafeTrainer", "sync", "jhud", "ghostSpeed"})
        layout[id]["on"] = true;
    settings["hudJhudJss"] = true;
    settings["hudJhudAnalyzer"] = true;
    return settings;
}

inline void
draw_hud_layout_fixture(NativeHud &hud, Chat &chat, int width, int height, const HudLayoutFixture &fixture) {
    hud.preferences(hud_layout_fixture_settings(fixture.percent, fixture.preset));
    hud.extras.contract(
            {{"pbTimeMs", 16731}, {"place", 4u}, {"topPercent", 3}, {"spectators", {"Watcher"}}, {"ghostDelta", -.042}}
    );
    BhSnapshot snapshot{};
    snapshot.health = 100;
    BhRunState run{};
    run.track = fixture.running ? 1 : 0;
    run.in_start = fixture.running ? 0 : 1;
    run.status = fixture.running ? 1 : 0;
    BhCmd command{};
    if (fixture.running) {
        constexpr uint32_t graph_ticks = 250;
        for (uint32_t tick = 1; tick <= graph_ticks; ++tick) {
            BhState state{};
            state.tick = tick;
            state.velocity[0] = 400 + float(tick) * 2.5f;
            hud.tick(state);
        }
        snapshot.player.velocity[0] = 1045;
        run.seconds = 3599.731;
        run.split_count = 12;
        run.jumps = 106;
        run.strafes = 228;
        run.sync_percent = 94.2;
        command.buttons = forward | left | jump;
        hud.set_run_comparison("Split 12  3599.731s", "");
        // The widest numbers these two print.
        constexpr int widest_speed_difference = -1234;
        constexpr double tick_interval = .01;
        JhudReport jump;
        jump.jump = 1234;
        jump.speed = 3500;
        jump.gain = -1234.56f;
        jump.sync = 100;
        jump.jss = 3.15;
        hud.jhud.show(jump, 0, tick_interval);
        hud.extras.ghost_speed.show(widest_speed_difference);
    } else {
        hud.set_run_comparison("", "");
        hud.jhud.clear();
        hud.extras.ghost_speed.show(std::nullopt);
    }
    hud.command_tick(command, 1);
    BhWeaponReport weapon{};
    weapon.clip = 12;
    weapon.clip_size = 36;
    const std::string_view jump_stats =
            fixture.running ? "Jump 6 | 1045 u/s (+87)\nGain 87.5%  Sync 94%  6 str  Eff 91%" : std::string_view();
    const auto strafe =
            fixture.running
                    ? std::optional<StrafeReading>(StrafeReading{.percent = 108, .hint = StrafeHint::strafe_less})
                    : std::nullopt;
    hud.draw(
            width,
            height,
            snapshot,
            run,
            command,
            "bhop_lol_hermes_v2_final",
            "autohop",
            "",
            1000,
            true,
            true,
            false,
            weapon,
            jump_stats,
            87.5f,
            strafe,
            true,
            nullptr,
            fixture.percent
    );
    hud.draw_chat(width, height, fixture.percent, chat, 2);
}

// Fails when two elements overlap or one leaves the screen, at the sizes and HUD scales players use (2560x1441 is a
// Windows borderless window). Boxes touching at their shadows are allowed.
// The hud_ids that name an element (not an alias), and the board place's own box.
inline std::array<std::string_view, hud_ids.size() + 1> hud_layout_ids() {
    std::array<std::string_view, hud_ids.size() + 1> ids{};
    std::copy(hud_ids.begin(), hud_ids.end(), ids.begin());
    ids.back() = "boardPlace";
    return ids;
}

inline void check_hud_apart(const NativeHud &hud, int width, int height, const std::string &where) {
    constexpr float shadow_px = 2;
    const auto ids = hud_layout_ids();
    for (size_t a = 0; a < ids.size(); ++a) {
        const auto &box = hud.drawn_bounds(ids[a]);
        if (box.width <= 0 || canonical_hud_id(ids[a]) != ids[a]) continue;
        if (box.x < 0 || box.y < 0 || box.x + box.width > float(width) + shadow_px
            || box.y + box.height > float(height) + shadow_px)
            throw std::runtime_error("HUD element leaves the screen at " + where + ": " + std::string(ids[a]));
        for (size_t b = a + 1; b < ids.size(); ++b) {
            const auto &other = hud.drawn_bounds(ids[b]);
            if (other.width <= 0 || canonical_hud_id(ids[b]) != ids[b]) continue;
            const bool apart = box.x + box.width <= other.x + shadow_px || other.x + other.width <= box.x + shadow_px
                               || box.y + box.height <= other.y + shadow_px
                               || other.y + other.height <= box.y + shadow_px;
            if (!apart)
                throw std::runtime_error(
                        "HUD elements overlap at " + where + ": " + std::string(ids[a]) + " and " + std::string(ids[b])
                );
        }
    }
}

// What an element draws stays inside the box the layout editor outlines and anchors (a few pixels of shadow and the
// gain tick beside the speed aside).
inline void check_hud_boxes(const NativeHud &hud, const std::string &where) {
    constexpr float slack_px = 6;
    for (const auto id : hud_ids) {
        if (canonical_hud_id(id) != id || id == "crosshair" || id == "speed" || id == "result") continue;
        const auto &drawn = hud.drawn_bounds(id);
        const auto &box = hud.layout_box(id);
        if (drawn.width <= 0 || box.width <= 0) continue;
        if (drawn.x < box.x - slack_px || drawn.y < box.y - slack_px
            || drawn.x + drawn.width > box.x + box.width + slack_px
            || drawn.y + drawn.height > box.y + box.height + slack_px)
            throw std::runtime_error(
                    "HUD element draws outside its layout box at " + where + ": " + std::string(id) + " drew "
                    + std::to_string(int(drawn.x)) + "," + std::to_string(int(drawn.y)) + " "
                    + std::to_string(int(drawn.width)) + "x" + std::to_string(int(drawn.height)) + ", box "
                    + std::to_string(int(box.x)) + "," + std::to_string(int(box.y)) + " "
                    + std::to_string(int(box.width)) + "x" + std::to_string(int(box.height))
            );
    }
}

// Fails when two elements overlap or one leaves the screen, at the sizes and HUD scales players use (2560x1441 is a
// Windows borderless window), for the built-in layout and the presets.
inline void hud_layout_smoke(NativeHud &hud) {
    constexpr std::array<std::array<int, 2>, 4> sizes = {{{2560, 1441}, {1920, 1080}, {1280, 720}, {746, 997}}};
    constexpr std::array<float, 3> percents = {75, 100, 150};
    Chat chat;
    for (const auto *line : {"Bunny: gg", "Runner: one more", "Watcher: nice route through the second room"})
        chat.push(line, "", "player", 1, 60);
    for (const auto preset : hud_preset_ids) {
        for (const auto [width, height] : sizes) {
            // The presets are for landscape screens; the built-in layout also fits a portrait window.
            if (preset != "classic" && width < height) continue;
            for (const float percent : percents) {
                for (const bool running : {false, true}) {
                    draw_hud_layout_fixture(hud, chat, width, height, {running, percent, preset});
                    const std::string where = std::string(preset) + " " + std::to_string(width) + "x"
                                              + std::to_string(height) + " " + std::to_string(int(percent)) + "%";
                    check_hud_apart(hud, width, height, where);
                    check_hud_boxes(hud, where);
                }
            }
        }
    }
    hud.preferences(default_settings());
    hud.reset_history();
    hud.extras.ghost_speed.show(std::nullopt);
}

// The Bar look in each of its colours: a column per colour-blind palette, a row per gain.
inline void draw_trainer_bar_colors(NativeHud &hud, int width, int height) {
    struct Row {
        double gain;
        double pace;
    };

    constexpr std::array rows = {
            Row{1, 100},    // blue
            Row{.95, 110},  // green
            Row{.5, 150},   // orange
            Row{0, 60},     // white
            Row{-1, 190},   // red
    };
    constexpr std::array modes = {"off", "redGreen", "blueYellow"};
    constexpr float column_width = 300, row_height = 60;
    hud.overlay_begin(width, height);
    float x = column_width / 2;
    for (const char *mode : modes) {
        auto look = TrainerAppearance{};
        look.style = "bar";
        const auto palette = semantic_palette(mode);
        float y = 100;
        int side = 1;
        for (const auto &row : rows) {
            StrafeReading reading;
            reading.percent = row.pace;
            reading.side = side;
            reading.gain = row.gain;
            reading.last_jump = row.pace;
            draw_trainer(hud, x, y, reading, look, true, palette);
            side = -side;
            y += row_height;
        }
        x += column_width;
    }
    hud.overlay_end(width, height);
}

// The six strafe trainer looks side by side, a row per reading: nothing yet, 50%, 100%, 150% and 200%, the
// website's trainer-gauge-shots states.
inline void draw_trainer_looks(NativeHud &hud, int width, int height) {
    struct Row {
        std::optional<double> pace;
        double gain;
        int side;
    };

    constexpr std::array rows = {
            Row{std::nullopt, 0, 0},
            Row{50, .5, 1},
            Row{100, .97, -1},
            Row{150, .5, 1},
            Row{200, -1, -1},
    };
    constexpr std::array looks = {"classic", "detailed", "minimal", "bar", "arc", "gauge"};
    const float column_width = HudGeometry(width, height, 100).width / float(looks.size());
    constexpr float row_height = 105;
    const auto palette = semantic_palette("off");
    hud.overlay_begin(width, height);
    for (size_t column = 0; column < looks.size(); ++column) {
        TrainerAppearance look;
        look.style = looks[column];
        float y = 40;
        for (const auto &row : rows) {
            StrafeReading reading;
            reading.has_pace = row.pace.has_value();
            reading.percent = row.pace.value_or(0);
            reading.side = row.side;
            reading.bar = row.pace;
            reading.bar_side = row.side;
            if (row.pace) reading.gain = row.gain;
            if (!row.pace) reading.hint = StrafeHint::less_deadtime;
            reading.gauge = row.pace.value_or(0);
            draw_trainer(hud, column_width * (float(column) + .5f), y, reading, look, true, palette);
            y += row_height;
        }
    }
    hud.overlay_end(width, height);
}

// A supporter's look in each name font: colours and effects in turn, and one name the font can't draw ("Сова": the
// fonts have no Cyrillic in the HUD, so it keeps the default font).
inline Json supporter_font_look(size_t index) {
    constexpr std::array<const char *, 6> colors = {"#ffa8cb", "#ffab8f", "#d2c2a5", "#c4ee6a", "#6ff0f0", "#a8b8ff"};
    constexpr std::array<const char *, 4> effects = {"", "glow", "paint", "sparkle"};
    return {{"color", colors[index % colors.size()]},
            {"color2", "#6ff0f0"},
            {"effect", effects[index % effects.size()]},
            {"font", name_font_ids[index % name_font_ids.size()]}};
}

constexpr std::array<std::string_view, name_font_ids.size() + 1> supporter_font_names = {
        "Grotesk Hopper",
        "Rounded_Bun",
        "PixelPerfect",
        "mono.strafe",
        "Serif Runner",
        "WideOrbit",
        "Marker Mike",
        "BlockParty",
        "Script Kiddo",
        "Condensed_Cat",
        "Сова"
};

// The finish card at the moments that matter: on its way, a medal's hit, the crown, a record without a medal, a popup.
template <class Clear, class Save>
void result_smoke(NativeHud &hud, int width, int height, Clear clear, Save save) {
    constexpr double finish_at = 1, verdict_at = 2.2;
    double now = finish_at;
    auto &result = hud.result;
    const auto silent = [](std::string_view, float, float) {
    };
    const auto picture = [&](double at, const char *name) {
        now = at;
        const ResultFrame frame{.width = width, .height = height, .now = now};
        clear();
        ResultView::draw_dark(hud, result, frame);
        hud.result_card.draw(hud, result, frame);
        const float bottom = hud.result_card.bottom(result, frame);
        draw_corner_pops(hud, width, height, 100, now, ResultView::card_box(HudGeometry(width, height, 100), bottom));
        save(name);
    };
    const auto finish = [&](ResultRun run) {
        hud.result = {};
        hud.result_card = {};
        result.restart_bind("KeyR");
        result.finish(run, finish_at, false);
    };
    const auto verify = [&](nlohmann::json verdict) {
        result.service(verdict, verdict_at);
        result.message("runNext", sample_next(), verdict_at);
        result.message("runEarned", sample_earned(), verdict_at);
    };
    ResultRun run = sample_run();
    finish(run);
    picture(1.2, "hud-result-flight");
    picture(result.medal().hit() + .05, "hud-result-gold");
    verify(sample_verdict());
    picture(5, "hud-result-settled");
    hud.pops.receive(sample_pops());
    hud.pops.step(now, ResultPops::Gate::result, silent);
    picture(6, "hud-result-pop");
    run.seconds = 14.106;
    finish(run);
    picture(result.medal().leaves() + .5, "hud-result-dark");
    picture(result.medal().hit() + .1, "hud-result-diamond");
    auto record = sample_verdict();
    record["announcer"] = "wr";
    record["rank"] = 1u;
    verify(record);
    picture(result.medal().crown_lands() + .1, "hud-result-crown");
    run.medals.reset();
    finish(run);
    picture(2, "hud-result-pending");
    verify(record);
    picture(3.5, "hud-result-wr");
    const auto rasterizations = hud.rasterizations();
    picture(3.5, "hud-result-wr");
    if (hud.rasterizations() != rasterizations)
        throw std::runtime_error("Unchanged result strings were rasterized again");
    hud.result = {};
}

// Supporter name fonts where the host draws names: the Tab board, chat, a player's tag and the spectator bar.
template <class Clear, class Save>
void supporter_names_smoke(NativeHud &hud, int width, int height, Clear clear, Save save) {
    const Json marks = Json::array({{{"id", "supporter"}, {"name", "Supporter"}}, {{"id", "peak-7"}, {"name", "T7"}}});
    Json rows = Json::array();
    Chat chat;
    chat.active = true;
    for (size_t i = 0; i < supporter_font_names.size(); ++i) {
        const auto name = std::string(supporter_font_names[i]);
        rows.push_back(
                {{"slot", i},
                 {"name", name},
                 {"style", "autohop"},
                 {"status", "00:16.731"},
                 {"statusKind", "finished"},
                 {"pb", 16.731 + double(i)},
                 {"look", supporter_font_look(i)},
                 {"marks", marks}}
        );
        chat.push(
                "gg",
                name,
                "player",
                1,
                60,
                chat_decoration({{"nativeName", supporter_font_look(i)}, {"nativeMarks", marks}})
        );
    }
    HudScoreboard board;
    board.contract(
            {{"head", {{"room", "Supporters"}, {"map", "bhop_lol_tutorial"}, {"tier", 7}, {"max", 16}}}, {"rows", rows}}
    );
    clear();
    draw_scoreboard(hud, width, height, 100, board, 1, 0);
    save("hud-supporter-fonts-board");
    clear();
    hud.draw_chat(width, height, 100, chat, 2);
    save("hud-supporter-fonts-chat");
    clear();
    hud.overlay_begin(width, height, 100);
    for (size_t i = 0; i < name_font_ids.size(); ++i) {
        const auto look = host_name_appearance(supporter_font_look(i), marks);
        draw_player_tag(hud, 640, 80 + float(i) * 34, supporter_font_names[i], "00:16.731", look, slot_color(i), 1, .5);
    }
    hud.overlay_end(width, height);
    SpectatorBar bar;
    bar.shown = true;
    bar.waiting = true;
    bar.name = supporter_font_names[8];
    bar.hint = "Mouse 1 and 2 switch players";
    bar.look = watched_name_look(host_name_appearance(supporter_font_look(8), marks), 8);
    hud.spectator_bar.draw(hud, width, height, 100, bar);
    save("hud-supporter-fonts-tags");
}

// Uses the existing presentation-smoke context. Fixtures never connect to a room or submit a run.
template <class Save>
void hud_parity_smoke(Gl &gl, NativeHud &hud, int width, int height, Save save) {
    const auto clear = [&]() {
        gl.ClearColor(.035f, .04f, .06f, 1);
        gl.Clear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
    };
    HudScoreboard board;
    board.contract(
            {{"head",
              {{"room", "Bunnyhop community"},
               {"map", "bhop_lol_tutorial"},
               {"tier", 10},
               {"timeLeft", "12:34 left"},
               {"max", 16}}},
             {"rows",
              Json::array(
                      {{{"slot", 0},
                        {"you", true},
                        {"name", "Bunny"},
                        {"country", "US"},
                        {"style", "autohop"},
                        {"rank", {{"name", "Gold"}, {"color", "#ffc53d"}}},
                        {"status", "00:16.731"},
                        {"statusKind", "finished"},
                        {"pb", 16.731},
                        {"ping", 28u},
                        {"host", true},
                        {"nameColor", "rose"},
                        {"nameColor2", "aqua"},
                        {"nameEffect", "paint"},
                        {"supporter", true},
                        {"verified", true},
                        {"special", {"mapper"}}},
                       {{"slot", 1},
                        {"name", "Runner"},
                        {"country", "PRIDE-PROGRESS"},
                        {"style", "scroll"},
                        {"status", "00:20.170"},
                        {"statusKind", "running"},
                        {"pb", 18.421},
                        {"ping", 42u},
                        {"nameColor", "aqua"},
                        {"nameEffect", "glow"},
                        {"booster", true}},
                       {{"slot", 2},
                        {"name", "観戦者"},
                        {"country", "JP"},
                        {"status", "SPEC -> Bunny"},
                        {"statusKind", "spec"},
                        {"style", "autohop"}}}
              )}}
    );
    const Json host_marks = Json::array(
            {{{"id", "contributor"}, {"name", "Contributor"}},
             {{"id", "peak-9"}, {"name", "Cleared a T9 map"}},
             {{"id", "verified"}, {"name", "Verified"}},
             {{"id", "supporter"}, {"name", "Supporter"}},
             {{"id", "gifter-prism"},
              {"name", "Prism Gifter"},
              {"colors", {"#ffa8cb", "#6ff0f0", "#a8b8ff"}},
              {"animated", true}}}
    );
    board.rows[0].look =
            host_name_appearance({{"color", "#ffa8cb"}, {"color2", "#6ff0f0"}, {"effect", "paint"}}, host_marks);
    for (float percent : {50.f, 100.f, 175.f}) {
        clear();
        draw_scoreboard(hud, width, height, percent, board, 1, 0);
        HudLabel<64> name;
        name.format("hud-scoreboard-%d", int(percent));
        save(name.view());
    }
    Chat chat;
    chat.active = true;
    const std::array<Json, 3> looks = {
            Json{{"nativeNameColor", "#ffa8cb"},
                 {"nativeNameColor2", "#6ff0f0"},
                 {"nativeNameEffect", "paint"},
                 {"nativeCountry", "US"},
                 {"nativeBadge", "Verified Supporter Mapper"}},
            Json{{"nativeNameColor", "#6ff0f0"},
                 {"nativeNameEffect", "glow"},
                 {"nativeCountry", "PRIDE-TRANS"},
                 {"nativeBadge", "Booster"}},
            Json{{"nativeNameColor", "#a8b8ff"}, {"nativeNameEffect", "sparkle"}, {"nativeCountry", "JP"}}
    };
    for (size_t i = 0; i < looks.size(); ++i)
        chat.push(
                "Finished in 16.731 | https://bunnyhop.lol/u/bunny",
                i == 0 ? "Bunny" : "Runner",
                "player",
                1,
                60,
                chat_decoration(looks[i])
        );
    chat.push(
            "Merged menu name and ordered marks",
            "Contributor",
            "player",
            1,
            60,
            chat_decoration(
                    {{"nativeName", {{"color", "#ffa8cb"}, {"color2", "#6ff0f0"}, {"effect", "paint"}}},
                     {"nativeMarks", host_marks},
                     {"nativeCountry", "ca"},
                     {"nativeRank", "Gold"},
                     {"nativeRankColor", "#ffc53d"}}
            )
    );
    clear();
    hud.draw_chat(width, height, 100, chat, 2);
    save("hud-chat");
    supporter_names_smoke(hud, width, height, clear, save);
    result_smoke(hud, width, height, clear, save);
    clear();
    RoomState room;
    room.vote = {
            {"options",
             {{{"map", "bhop_boxes_snowy"}, {"tier", 2}},
              {{"map", "bhop_japan"}, {"tier", 4}},
              {{"extend", true}, {"minutes", 10}}}},
            {"counts", Json::array({5u, 3u, 1u})},
            {"endsAt", 14000}
    };
    room.refresh_vote();
    room.voted(1);
    MenuContent menu;
    fill_vote(menu, room.vote_display, 12, 2000);
    hud.menu.show_still(hud, {width, height, 100, 0}, menu);
    RaceDisplay race;
    race.state = RaceDisplay::State::challenge;
    race.recipient = true;
    race.opponent.assign("Bunny");
    race.map.assign("bhop_eazy");
    race.board.assign("Autohop, Main track");
    race.deadline = 14000;
    save("hud-vote");
    clear();
    fill_race_challenge(menu, race, 2000);
    hud.menu.show_still(hud, {width, height, 100, 0}, menu);
    save("hud-race-challenge");
    Toasts toasts;
    toasts.push("New hat unlocked", 1, 5, ToastTone::unlock, "Level 12");
    toasts.push("Bunny: ready for another race?", 1, 5, ToastTone::whisper);
    clear();
    hud.notices.show_still(hud, {width, height, 100, 2}, toasts);
    hud.overlay_begin(width, height);
    float top = 270;
    for (std::string_view preset : {"beginner", "standard", "strict"}) {
        const auto settings = patch_settings(default_settings(), trainer_preset(preset));
        const auto preferences = HudPreferences::from(settings);
        draw_trainer(
                hud,
                600,
                top,
                {.percent = 108, .hint = StrafeHint::strafe_more},
                preferences.trainer,
                true,
                preferences.palette
        );
        top += 110;
    }
    hud.overlay_end(width, height);
    save("hud-toasts-trainers");
    clear();
    draw_trainer_bar_colors(hud, width, height);
    save("hud-trainer-bar-colors");
    clear();
    draw_trainer_looks(hud, width, height);
    save("hud-trainer-looks");
    clear();
    NativeTriggerMenu::fill(menu, true, false);
    hud.menu.show_still(hud, {width, height, 100, 0}, menu);
    save("hud-trigger-menu");
    // !bright over the game with its cursor on Brighter, after Brighter twice on this map.
    LookMenu look_menu;
    auto look_settings = default_settings();
    look_settings[std::string(map_looks_key)] = {{"bhop_lol_tutorial", {{"brightness", 1.1}}}};
    look_menu.toggle("bhop_lol_tutorial", look_settings);
    const auto look_rows = menu_layout_of(look_menu, width, height, 100).rows;
    const auto brighter = look_rows.rows[LookMenu::brighter - 1];
    look_menu.fill(menu);
    clear();
    const std::array<float, 2> cursor{look_rows.left + 60, brighter.top + 4};
    hud.menu.show_still(hud, {width, height, 100, 0, cursor}, menu);
    save("hud-look-menu");
    auto preferences = default_settings();
    preferences["hudMovementLj"] = true;
    for (const char *id : {"startPre", "strafeOffsets", "firstJump", "longJump", "sync", "ghostKeys"})
        preferences["hudLayout"][id] = {{"a", 4}, {"x", 0}, {"y", -.12}, {"s", 1}, {"on", true}};
    preferences["hudLayout"]["startPre"]["x"] = -.16;
    preferences["hudLayout"]["startPre"]["y"] = .3;
    preferences["hudLayout"]["strafeOffsets"]["y"] = -.25;
    preferences["hudLayout"]["firstJump"]["y"] = -.21;
    preferences["hudLayout"]["longJump"]["y"] = -.33;
    preferences["hudLayout"]["sync"]["y"] = .44;
    preferences["hudLayout"]["ghostKeys"]["x"] = .30;
    preferences["hudLayout"]["ghostKeys"]["y"] = .25;
    hud.extras.contract(
            {{"pbTimeMs", 16731},
             {"spectators", {"Watcher", "Bunny"}},
             {"ghostButtons", left | jump},
             {"ghostDelta", -.042}}
    );
    hud.movement.start_pre.assign("Start Pre 280");
    hud.movement.offset.assign("Offset -1 (key early)");
    hud.movement.first_jump.assign("FJT 0 ticks (0 ms)");
    hud.movement.long_jump.assign("LJ 275.50");
    hud.movement.long_jump_details.assign("280 pre | 345 max | 6 str | 94% sync");
    BhSnapshot snapshot{};
    snapshot.health = 100;
    snapshot.player.velocity[0] = 645;
    BhRunState run{};
    run.status = 1;
    run.track = 1;
    run.split_count = 3;
    run.seconds = 16.731;
    run.jumps = 6;
    run.strafes = 28;
    run.sync_percent = 94.2;
    BhCmd command{};
    command.buttons = forward | left | jump;
    hud.command_tick(command, 1);
    for (std::string_view style : {"classic", "keycaps", "minimal"}) {
        preferences["keysStyle"] = style;
        hud.preferences(preferences);
        clear();
        hud.draw(
                width,
                height,
                snapshot,
                run,
                command,
                "bhop_lol_tutorial",
                "autohop",
                "",
                500,
                true,
                true,
                false,
                BhWeaponReport{},
                "Jump 6 | 645 u/s (+87)\nGain 87.5% | Sync 94% | 6 str"
        );
        HudLabel<64> filename;
        filename.assign("hud-");
        filename.append(style);
        save(filename.view());
    }
    clear();
    hud.draw(
            width,
            height,
            snapshot,
            run,
            command,
            "bhop_lol_tutorial",
            "autohop",
            "",
            500,
            false,
            false,
            false,
            BhWeaponReport{}
    );
    save("hud-hidden-speed-keys");
    preferences["hudHiddenKeeps"] = "nothing";
    hud.preferences(preferences);
    clear();
    hud.draw(
            width,
            height,
            snapshot,
            run,
            command,
            "bhop_lol_tutorial",
            "autohop",
            "",
            500,
            false,
            false,
            false,
            BhWeaponReport{}
    );
    save("hud-hidden-nothing");
    hud.preferences(default_settings());
    numeric_hud_smoke(hud, width, height);
    jump_readouts_smoke(hud, width, height);
    hud_layout_smoke(hud);
    Chat layout_chat;
    layout_chat.push("Bunny: gg", "", "player", 1, 60);
    for (const float percent : {75.f, 100.f, 150.f}) {
        for (const bool running : {false, true}) {
            clear();
            draw_hud_layout_fixture(hud, layout_chat, width, height, {running, percent});
            HudLabel<64> name;
            name.format("hud-layout-%s-%d", running ? "run" : "start", int(percent));
            save(name.view());
        }
    }
    hud.preferences(default_settings());
    hud.reset_history();
}

inline void hud_parity_smoke(Gl &gl, NativeHud &hud, int width, int height, const std::filesystem::path &output) {
    hud_parity_smoke(gl, hud, width, height, [&](std::string_view name) {
        const auto bytes = backbuffer_png(gl, width, height);
        std::ofstream file(output / (std::string(name) + ".png"), std::ios::binary);
        file.write(bytes.data(), bytes.size());
        if (!file || bytes.empty() || gl.GetError() != GL_NO_ERROR)
            throw std::runtime_error("HUD smoke screenshot failed");
    });
}
}  // namespace native
