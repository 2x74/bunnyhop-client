#pragma once
#include "base64.hpp"
#include "renderer.hpp"
#include <array>
#include <cstdio>
#include <map>
#include <optional>
#include <deque>
#include <type_traits>
#include <utility>
#include "settings.hpp"
#include "strafe_trainer.hpp"
#include "practice.hpp"
#include "hud_geometry.hpp"
#include "ui_avatars.hpp"
#include "ui_motion.hpp"
#include "ui_number.hpp"
#include "ui_text.hpp"
#include "hud_text.hpp"
#include "chat_view.hpp"
#include "native_chat.hpp"
#include "hud_theme.hpp"
#include "movement_hud.hpp"
#include "hud_trainer.hpp"
#include "crosshair_shape.hpp"
#include "result_pops.hpp"
#include "result_view.hpp"
#include "medal_sheet.hpp"
#include "hud_readouts.hpp"
#include "hud_items.hpp"
#include "hud_tas.hpp"
#include "toasts.hpp"
#include "toasts_view.hpp"
#include "room_styles.hpp"
#include "menu_view.hpp"
#include "race_view.hpp"
#include "band_view.hpp"
#include "spectator_bar_view.hpp"
#include "voice_hud.hpp"
#include "scoreboard_view.hpp"

namespace native {
class NativeHud {
    using Color = UiColor;

    Gl &gl;
    UiCanvas canvas_;
    // Measuring a line looks its letters up, which may draw them.
    mutable UiText text_;
    UiAvatars avatars_;
    uint64_t own_avatar_ = 0;
    GLuint marks_texture_ = 0;
    GLuint medals_texture_ = 0;
    native::NameFontSheet name_fonts_;
    ScoreboardView scoreboard_;
    // Between frame_begin() and frame_end() every overlay joins one draw.
    bool frame_open_ = false;
    UiClock clock_;
    float frame_seconds_ = 0;
    UiMotionPreference motion_;

    ChatView chat_view_;
    native::ChatLinkHits chat_hits_;
    // Where the links stood when their places were last written down.
    std::array<float, 4> chat_hits_place_{};
    uint64_t chat_hits_viewport_ = 0;
    std::vector<native::TextCaret> chat_input_carets_;
    std::string chat_input_identity_;
    UiRect chat_input_box_;

    float scale = 1;
    // The scale outside overlay_frame().
    float unframed_scale_ = 1;
    native::HudPreferences prefs_ = native::HudPreferences::from(native::default_settings());
    std::array<native::HudElementStyle, native::hud_ids.size()> element_styles_;
    native::KeyFlash key_flash_;
    uint32_t keys_latest_ = 0;
    uint32_t keys_edges_ = 0;
    float keys_yaw_ = 0;
    bool have_keys_yaw_ = false;
    bool hidden_ = false;
    // The finish card is up: it says what these elements say (web style.css #hud.result).
    bool result_up_ = false;
    static constexpr auto result_says_ = [] {
        std::array<bool, native::hud_ids.size()> says{};
        for (const std::string_view id :
             {"timer", "status", "splits", "split", "runStats", "stats", "stage", "sync", "strafeTrainer"})
            for (size_t i = 0; i < says.size(); ++i)
                says[i] = says[i] || native::hud_ids[i] == id;
        return says;
    }();
    float element_shift_x_ = 0;
    float element_shift_y_ = 0;

    float element_x(float x) const { return pivot_x + (x - pivot_x) * element_scale + element_shift_x_; }

    float element_y(float y) const { return pivot_y + (y - pivot_y) * element_scale + element_shift_y_; }

    bool element_visible = true;
    float element_scale = 1, pivot_x = 0, pivot_y = 0;
    static constexpr size_t speed_history_capacity = 250;
    native::HudSamples<std::pair<uint32_t, float>, speed_history_capacity> speed_history;
    std::string split_line, delta_line;
    bool delta_good = false;

    void element(std::string_view id, float x, float y) {
        element_visible = true;
        element_scale = 1;
        pivot_x = x;
        pivot_y = y;
        const size_t index = native::hud_index(id);
        drawn_index_ = index;
        if (const auto &place = prefs_.layout[index]) {
            element_visible = place->visible;
            element_scale = place->scale;
        }
        if (hidden_ && (!prefs_.hidden_speed_keys || (id != "speed" && id != "keys"))) element_visible = false;
        if (result_up_ && result_says_[index]) element_visible = false;
        const auto &style = element_styles_[index];
        element_alpha = style.opacity;
        element_color = style.color;
        // The layout editor shows every element, the hidden ones faint, so each can be picked and switched on.
        if (editing_ && !element_visible) element_alpha *= hidden_while_editing_alpha;
        if (editing_) element_visible = true;
    }

    void clear_element_style() {
        element_alpha = 1;
        element_color.reset();
        drawn_index_ = untracked_element;
    }

    // The HUD's own colours; Custom CSS may replace them (set_theme).
    static constexpr Color kCream{.94f, .91f, .86f, 1};
    static constexpr Color kAmber{1, .71f, .24f, 1};
    static constexpr Color kDim{.75f, .75f, .77f, 1};
    Color cream = kCream;
    Color amber = kAmber;
    Color dim = kDim;
    native::HudTheme theme_;
    // The current element's Custom CSS opacity and text colour.
    float element_alpha = 1;
    std::optional<Color> element_color;

    // An element's CSS colour replaces its plain text colours; gain/loss and
    // other meaningful colours stay.
    Color themed_text(Color color) const {
        const bool plain = color == cream || color == dim || color == amber;
        return element_color && plain ? *element_color : color;
    }

    Color jump_stats_color(std::optional<float> gain) const {
        return native::ssj_gain_color(gain, prefs_.ssj_fields, prefs_.palette).value_or(native::semantic_rgb(0xffffff));
    }

    static constexpr float hidden_while_editing_alpha = .35f;
    bool editing_ = false;
    // Each element's box (element_size at its place and scale), in pixels, from the last frame.
    std::array<native::HudRect, native::hud_ids.size()> layout_boxes_{};
    // Where each element was drawn last frame, in pixels. The layout smoke checks that no two overlap.
    static constexpr size_t untracked_element = native::hud_ids.size();
    // The board place shares the split's layout entry but has its own place, so it has its own box.
    static constexpr size_t board_place_slot = native::hud_ids.size() + 1;
    std::array<native::HudRect, native::hud_ids.size() + 2> drawn_{};
    size_t drawn_index_ = untracked_element;

    bool noting_drawn_ = true;

    void note_drawn(float x, float y, float w, float h) {
        if (!noting_drawn_) return;
        auto &box = drawn_[drawn_index_];
        const float left = x * scale, top = y * scale, right = (x + w) * scale, bottom = (y + h) * scale;
        if (box.width <= 0 && box.height <= 0) {
            box = {left, top, right - left, bottom - top};
            return;
        }
        const float box_right = std::max(box.x + box.width, right), box_bottom = std::max(box.y + box.height, bottom);
        box.x = std::min(box.x, left);
        box.y = std::min(box.y, top);
        box.width = box_right - box.x;
        box.height = box_bottom - box.y;
    }

    UiRect in_pixels(const UiRect &box) const {
        return {box.x * scale, box.y * scale, box.width * scale, box.height * scale};
    }

    UiTextStyle label_style(const UiLabel &label) const {
        return {std::max(1, int(std::round(label.size * scale))), label.weight, label.tabular};
    }

    float aligned(float x, std::string_view value, const UiLabel &label) {
        const float share = label.align == UiAlign::left ? 0 : label.align == UiAlign::center ? .5f : 1;
        const float width = share > 0 ? text_.width(value, label_style(label)) : 0;
        return std::round(x * scale - width * share);
    }

    // HUD units to screen pixels at the current element's scale.
    float ratio() const { return scale * element_scale; }

    void rect(float x, float y, float w, float h, Color c) {
        if (!element_visible) return;
        c[3] *= element_alpha;
        x = element_x(x);
        y = element_y(y);
        w *= element_scale;
        h *= element_scale;
        note_drawn(x, y, w, h);
        canvas_.rect({x * scale, y * scale, w * scale, h * scale}, c);
    }

    // A solid four-cornered shape with a colour per corner, in element units: the Gauge's arcs and needle.
    void solid_quad(const std::array<native::HudPoint, 4> &points, const std::array<Color, 4> &colors) {
        if (!element_visible) return;
        std::array<native::HudPoint, 4> placed;
        float left = 1e9f, top = 1e9f, right = -1e9f, bottom = -1e9f;
        for (size_t i = 0; i < points.size(); ++i) {
            placed[i] = {element_x(points[i][0]), element_y(points[i][1])};
            left = std::min(left, placed[i][0]);
            right = std::max(right, placed[i][0]);
            top = std::min(top, placed[i][1]);
            bottom = std::max(bottom, placed[i][1]);
        }
        note_drawn(left, top, right - left, bottom - top);
        std::array<UiColor, 4> inks = colors;
        for (size_t i = 0; i < placed.size(); ++i) {
            placed[i] = {placed[i][0] * scale, placed[i][1] * scale};
            inks[i][3] *= element_alpha;
        }
        canvas_.solid(placed, inks);
    }

    static constexpr Color text_shadow{0, 0, 0, .85f};
    // How opaque text drawn while fading is (overlay_fade): its shadow fades with it.
    float text_fade_ = 1;

    Color faded_shadow() const { return {0, 0, 0, text_shadow[3] * text_fade_}; }

    // A line of text is 1.3 times its size tall, with its baseline this far down.
    static constexpr float line_height_per_size = 1.3f;
    static constexpr float baseline_per_size = line_height_per_size * 42 / 52;

    UiTextStyle hud_style(float size) const {
        return {std::max(1, int(std::round(size * ratio()))), UiWeight::strong, true};
    }

    // How wide text() draws `value`, in HUD units at the current element scale.
    float text_width(std::string_view value, float size) const { return text_.width(value, hud_style(size)) / ratio(); }

    // Text starts on a whole pixel, so a value keeps its letters' shapes wherever its element sits.
    // `ink` is one colour, or a function of the place along the line.
    template <class Ink>
    void inked_text(float x, float y, std::string_view value, float size, bool center, const Ink &ink) {
        if (!element_visible || value.empty()) return;
        const auto style = hud_style(size);
        float left = element_x(x) * scale;
        if (center) left -= text_.width(value, style) / 2;
        left = std::round(left);
        const float top = element_y(y) * scale;
        const float baseline = top + size * baseline_per_size * ratio(), shadow = faded_shadow()[3] * element_alpha;
        float width;
        if constexpr (std::is_same_v<Ink, Color>)
            width = text_.draw(left, baseline, value, style, ink, shadow);
        else
            width = text_.draw_ink(left, baseline, value, style, shadow, ink);
        note_drawn(left / scale, top / scale, width / scale, size * line_height_per_size * element_scale);
    }

    void text(float x, float y, std::string_view value, float size, Color color, bool center = false) {
        color = themed_text(color);
        color[3] *= element_alpha;
        inked_text(x, y, value, size, center, color);
    }

    void prepare_glyph_atlas(const std::vector<native::SheetGlyph> &sheet) {
        std::vector<uint8_t> pixels(native::hud_glyph_width * native::hud_glyph_height * 4);
        const auto marks = native::hud_mark_pixels();
        for (unsigned index = 1; index <= native::hud_mark_text.size() && !marks.empty(); ++index) {
            const unsigned left = (index % native::hud_glyph_columns) * native::hud_glyph_cell;
            const unsigned top = (index / native::hud_glyph_columns) * native::hud_glyph_cell;
            for (unsigned y = 0; y < native::hud_glyph_cell; ++y) {
                const size_t from = ((index - 1) * 32 * 32 + y * 32) * 4;
                const size_t to = ((top + y) * native::hud_glyph_width + left) * 4;
                std::copy_n(marks.data() + from, 32 * 4, pixels.data() + to);
            }
        }
        const auto flags = native::hud_flag_pixels();
        for (unsigned country = 0; country < 26 * 26 && !flags.empty(); ++country) {
            const unsigned index = 16 + country;
            const unsigned left = (index % native::hud_glyph_columns) * native::hud_glyph_cell;
            const unsigned top = (index / native::hud_glyph_columns) * native::hud_glyph_cell;
            for (unsigned y = 0; y < native::hud_glyph_cell; ++y) {
                for (unsigned x = 0; x < native::hud_glyph_cell; ++x) {
                    const size_t from = (country * 16 * 12 + (y * 12 / 32) * 16 + x * 16 / 32) * 4;
                    const size_t to = ((top + y) * native::hud_glyph_width + left + x) * 4;
                    std::copy_n(flags.data() + from, 4, pixels.data() + to);
                }
            }
        }
        for (const auto &glyph : sheet) {
            const unsigned left = (glyph.cell % native::hud_glyph_columns) * native::hud_glyph_cell;
            const unsigned top = (glyph.cell / native::hud_glyph_columns) * native::hud_glyph_cell;
            const size_t row_bytes = native::hud_glyph_cell * 4;
            for (unsigned y = 0; y < native::hud_glyph_cell; ++y) {
                const size_t to = ((top + y) * native::hud_glyph_width + left) * 4;
                std::copy_n(glyph.rgba.data() + y * row_bytes, row_bytes, pixels.data() + to);
            }
        }
        gl.GenTextures(1, &marks_texture_);
        gl.BindTexture(GL_TEXTURE_2D, marks_texture_);
        gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
        gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        gl.TexImage2D(
                GL_TEXTURE_2D,
                0,
                GL_RGBA8,
                native::hud_glyph_width,
                native::hud_glyph_height,
                0,
                GL_RGBA,
                GL_UNSIGNED_BYTE,
                pixels.data()
        );
    }

    struct FaceName {
        const native::NameFontFace *face;
        native::NameFontFit fit;
    };

    // A name in its supporter font, when that font is loaded and can draw the name whole. `em` and `widest`: the
    // default font's em and the name's width in it, in HUD units.
    std::optional<FaceName> face_name(std::string_view value, native::NameFont font, float em, float widest) const {
        const auto *face = name_fonts_.face(font);
        if (!face) return std::nullopt;
        const auto fit = native::fit_name_font(*face, name_fonts_.em, value, em, widest);
        if (!fit) return std::nullopt;
        return FaceName{face, *fit};
    }

    // The HUD font's em is the text size.
    std::optional<FaceName> overlay_face_name(std::string_view value, float size, const native::NameAppearance &look) {
        if (look.font == native::NameFont::none) return std::nullopt;
        return face_name(value, look.font, size, text_width(value, size));
    }

    // The halo of a glowing name: its own colour, wide and faint, under the letters.
    static constexpr float glow_alpha = .25f;
    static constexpr std::array<std::array<float, 2>, 4> glow_offsets = {{{-1, 0}, {1, 0}, {0, -1}, {0, 1}}};

    // Letter by letter from the font's sheet, from the pen at `x` on the `baseline`: a glow's halo, then the name's
    // colour or effect.
    void draw_face_name(
            float x,
            float baseline,
            std::string_view value,
            const FaceName &name,
            const native::NameAppearance &look,
            double seconds,
            bool shadow
    ) {
        if (!element_visible) return;
        const float left = std::round(element_x(x) * scale), line = element_y(baseline) * scale;
        const float letter_scale = name.fit.scale * ratio();
        const auto draw = [&](float dx, float dy, float shade, const auto &ink) {
            text_.draw_name(left + dx, line + dy, value, *name.face, letter_scale, shade, ink);
        };
        if (look.effect == native::NameEffect::glow) {
            auto halo = look.color;
            halo[3] *= glow_alpha * element_alpha;
            for (const auto &[dx, dy] : glow_offsets)
                draw(std::round(dx * ratio()), std::round(dy * ratio()), 0, [&](float) { return halo; });
        }
        draw(0, 0, shadow ? faded_shadow()[3] * element_alpha : 0, [&](float along) {
            auto ink = themed_text(native::name_ink(look, along, seconds));
            ink[3] *= element_alpha;
            return ink;
        });
        const float height = name.fit.scale * name_fonts_.em * line_height_per_size;
        note_drawn(
                left / scale, element_y(baseline - height * .8f), name.fit.width * element_scale, height * element_scale
        );
    }

    void glyph(float x, float y, unsigned index, float width, float height, Color color) {
        if (!index || !element_visible) return;
        const float u = float(index % native::hud_glyph_columns) / native::hud_glyph_columns;
        const float v = float(index / native::hud_glyph_columns) * native::hud_glyph_cell / native::hud_glyph_height;
        color[3] *= element_alpha;
        x = element_x(x);
        y = element_y(y);
        width *= element_scale;
        height *= element_scale;
        note_drawn(x, y, width, height);
        canvas_.picture(
                UiPicture::marks,
                {x * scale, y * scale, width * scale, height * scale},
                {u,
                 v,
                 u + 1.f / native::hud_glyph_columns,
                 v + float(native::hud_glyph_cell) / native::hud_glyph_height},
                color
        );
    }

public:
    void preferences(const native::Json &value) {
        prefs_ = native::HudPreferences::from(value);
        jhud.configure(prefs_.jhud);
        rebuild_crosshair();
        if (ssj_last_) {
            const auto labels = native::ssj_labels(*ssj_last_, prefs_.ssj_fields);
            ssj_line_ = labels.hud;
            ssj_chat_line_ = labels.chat;
        }
        const auto &restart = value.at("binds").at("restart");
        result.restart_bind(restart.empty() ? "" : restart[0].get_ref<const std::string &>());
    }

    const native::HudPreferences &preferences() const { return prefs_; }

    native::HudResult result;
    native::ResultView result_card;
    native::ResultPops pops;
    native::Toasts toasts;
    native::ToastsView notices;
    native::MenuView menu;
    native::RaceView race;
    native::BandView bands;
    native::SpectatorBarView spectator_bar;
    native::voice_hud::VoiceView voice;
    native::MovementHud movement;
    native::HudExtras extras;
    // A name every frame carries, for a video of a TAS run (draw_video_tag); empty in the game.
    native::HudLabel<16> video_tag;
    native::JhudReadout jhud;
    native::ItemsReadout items;
    native::TasPanel tas;

private:
    std::string context_map_;
    std::string context_style_;
    unsigned context_track_ = ~0u;
    native::HudLabel<512> ssj_line_;
    native::HudLabel<512> ssj_chat_line_;
    bool ssj_pending_ = false;
    std::optional<native::SsjReport> ssj_last_;
    native::TrainerNumberText trainer_number_;

public:
    std::string_view ssj_line() const { return ssj_line_.view(); }

    void context(const native::Json &entries, const std::string &map, const std::string &style, unsigned track) {
        if (context_map_ != map || context_style_ != style || context_track_ != track) {
            extras.personal_best.reset();
            extras.pb.assign("");
            extras.world_record.assign("");
            extras.place.assign("");
            context_map_ = map;
            context_style_ = style;
            context_track_ = track;
        }
        extras.local_pb(entries, map, style, track);
    }

    void configure_feedback(native::MovementFeedback &feedback) const {
        feedback.ssj.set_mode(prefs_.ssj_mode);
        feedback.ssj.set_interval(prefs_.ssj_interval);
    }

    void ssj_report(const native::SsjReport &report) {
        ssj_last_ = report;
        const auto labels = native::ssj_labels(report, prefs_.ssj_fields);
        ssj_line_ = labels.hud;
        ssj_chat_line_ = labels.chat;
        ssj_pending_ = prefs_.ssj_chat && native::ssj_passes_gain(report.gain, prefs_.ssj_min_gain);
    }

    void publish_movement_chat(native::Chat &chat, double now) {
        if (ssj_pending_) chat.push(std::string(ssj_chat_line_.view()), "", "system", now);
        if (movement.new_first && prefs_.first_jump_chat)
            chat.push(std::string(movement.first_jump_chat.view()), "", "system", now);
        if (movement.new_long_jump && prefs_.long_jump && prefs_.long_jump_chat)
            chat.push(
                    std::string(movement.long_jump.view()) + " | " + std::string(movement.long_jump_details.view()),
                    "",
                    "system",
                    now
            );
        ssj_pending_ = false;
        movement.new_first = false;
        movement.new_long_jump = false;
    }

    void scoreboard(
            int width,
            int height,
            float percent,
            const native::HudScoreboard &board,
            double now,
            double epoch_ms,
            const BhRunState &run,
            std::string_view style,
            bool open = true
    ) {
        const native::ScoreLocal local{run.status, run.seconds, run.in_start != 0};
        scoreboard_.draw(*this, {width, height, percent, open, now, epoch_ms, &local, style}, board);
    }

    void repeat_long_jump(native::Chat &chat, double now) const {
        if (!movement.long_jump.empty())
            chat.push(
                    std::string(movement.long_jump.view()) + " | " + std::string(movement.long_jump_details.view()),
                    "",
                    "system",
                    now
            );
    }

    void receive_data(
            const native::Json &message,
            uint64_t generation,
            const std::string &map,
            const std::string &style,
            unsigned track
    ) {
        if (message.value("generation", ~uint64_t(0)) != generation || message.value("map", std::string()) != map
            || message.value("style", std::string()) != style || message.value("track", ~0u) != track)
            return;
        extras.contract(message);
    }

    // One short line that says what the player just did, with no box around it.
    void echo(std::string_view text) {
        toasts.push(text, double(SDL_GetTicksNS()) / 1e9, 0, native::ToastTone::whisper);
    }

    // Somebody set a record in the room.
    void receive_record(const native::Json &message) {
        const bool world = native::json_text(message, "kind") == "wr";
        bands.announce(
                world ? native::RecordKind::world : native::RecordKind::server,
                native::json_text(message, "title", 191),
                native::json_text(message, "sub", 191)
        );
    }

    void receive_toast(const native::Json &message, double now) {
        const auto tone = native::json_text(message, "tone");
        toasts.push(
                native::json_text(message, "text", 191),
                now,
                message.value("ms", 3000.) / 1000,
                tone == "error" || tone == "bad" ? native::ToastTone::error
                : tone == "unlock"               ? native::ToastTone::unlock
                : tone == "whisper"              ? native::ToastTone::whisper
                                                 : native::ToastTone::notice,
                native::json_text(message, "title", 79)
        );
    }

    bool auto_restart_due(
            native::AutoRestart &restart,
            uint64_t attempt,
            const BhRunState &run,
            std::optional<double> wr,
            std::optional<double> ghost,
            bool blocked
    ) const {
        if (prefs_.auto_restart_when == "off") return false;
        const auto target = prefs_.auto_restart_when == "pb"   ? extras.personal_best
                            : prefs_.auto_restart_when == "wr" ? wr
                                                               : ghost;
        return restart.check(attempt, run, target, blocked);
    }

    void command_tick(const BhCmd &command, uint32_t tick) {
        constexpr unsigned turn_flash_ticks = 3;
        key_flash_.advance(tick);
        if (have_keys_yaw_) {
            const float delta = std::remainder(command.yaw - keys_yaw_, 360.f);
            if (delta > 0) {
                key_flash_.flash(6, turn_flash_ticks);
            }
            if (delta < 0) {
                key_flash_.flash(7, turn_flash_ticks);
            }
        }
        keys_yaw_ = command.yaw;
        have_keys_yaw_ = true;
        const uint32_t edges = command.buttons & ~keys_latest_;
        constexpr std::array<uint32_t, 6> bits = {
                native::forward, native::left, native::back, native::right, native::duck, native::jump
        };
        constexpr unsigned flash_ticks = 11;
        for (size_t i = 0; i < bits.size(); ++i) {
            if (edges & bits[i]) key_flash_.flash(i, flash_ticks);
        }
        keys_edges_ |= edges;
        keys_latest_ = command.buttons;
    }

    void set_theme(native::HudTheme theme) {
        theme_ = std::move(theme);
        for (size_t i = 0; i < native::hud_ids.size(); ++i) {
            const auto *style = theme_.element(std::string(native::hud_ids[i]));
            element_styles_[i] = style ? *style : native::HudElementStyle{};
        }
        cream = theme_.text.value_or(kCream);
        dim = theme_.secondary.value_or(kDim);
        amber = theme_.accent.value_or(kAmber);
    }

    void reset_history(bool keep_jump_stats = false, bool keep_jhud = false) {
        if (!keep_jump_stats) {
            ssj_last_.reset();
            ssj_line_.assign("");
        }
        ssj_pending_ = false;
        if (!keep_jhud) jhud.clear();
        movement.reset();
        result.reset();
        keys_latest_ = keys_edges_ = 0;
        have_keys_yaw_ = false;
        speed_history.clear();
        split_line.clear();
        delta_line.clear();
    }

    // `delta` is how far the split is from your best run's, without one when there is nothing to compare with.
    void split_reached(unsigned count, double seconds, std::optional<double> delta) {
        std::array<char, 100> split{}, difference{};
        std::snprintf(split.data(), split.size(), "Split %u  %.3fs", count, seconds);
        if (delta) std::snprintf(difference.data(), difference.size(), "%+.3fs", *delta);
        set_run_comparison(split.data(), difference.data(), delta && *delta <= 0);
    }

    void set_run_comparison(const std::string &split, const std::string &delta, bool good = false) {
        split_line = split;
        delta_line = delta;
        delta_good = good;
    }

    // Watching someone else starts the speed graph over on their speed (tick() then takes their frames).
    void clear_speed_graph() { speed_history.clear(); }

    void tick(const BhState &s) {
        if (!speed_history.empty()
            && (s.tick < speed_history.back().first || s.tick > speed_history.back().first + 100))
            speed_history.clear();
        if (speed_history.empty() || s.tick != speed_history.back().first)
            speed_history.emplace_back(s.tick, std::hypot(s.velocity[0], s.velocity[1]));
        while (speed_history.size() > speed_history_capacity)
            speed_history.pop_front();
    }

    // How often the system's font was asked to draw something. The HUD's own letters aren't counted.
    uint64_t rasterizations() const { return text_.rasterizations(); }

    // Between these two, everything joins one draw. `seconds` is any steady clock; `reduced_motion` has things fade
    // where they would have moved.
    void frame_begin(int width, int height, double seconds, bool reduced_motion) {
        avatars_.upload_next();
        canvas_.set_picture(UiPicture::avatars, avatars_.texture());
        canvas_.begin(width, height);
        frame_open_ = true;
        frame_seconds_ = clock_.step(seconds);
        motion_.reduced = reduced_motion;
    }

    void frame_end() {
        frame_open_ = false;
        canvas_.flush();
    }

    // The time since the last frame, for whatever moves.
    float frame_seconds() const { return frame_seconds_; }

    const UiMotionPreference &motion() const { return motion_; }

    void overlay_begin(int width, int height, float percent = 100) {
        if (!frame_open_) canvas_.begin(width, height);
        scale = native::HudGeometry(width, height, percent).scale;
        element_visible = true;
        element_scale = 1;
        pivot_x = pivot_y = 0;
        element_shift_x_ = element_shift_y_ = 0;
        clear_element_style();
        text_fade_ = 1;
    }

    // The player's Custom CSS colours (text, secondary, accent), for overlays that follow the theme.
    const native::HudTheme &theme() const { return theme_; }

    // The gain / loss / sync colours: the colour-blind palette with the theme's on top.
    native::SemanticPalette semantic_colors() const {
        auto palette = prefs_.palette;
        theme_.apply(palette);
        return palette;
    }

    // Text drawn next is fading in or out (its colour carries the same alpha): the shadow follows. 1 restores it.
    void overlay_fade(float alpha) { text_fade_ = std::clamp(alpha, 0.f, 1.f); }

    void overlay_text(
            float x, float y, std::string_view value, float size, std::array<float, 4> color, bool center = false
    ) {
        text(x, y, value, size, color, center);
    }

    void overlay_rect(float x, float y, float w, float h, std::array<float, 4> color) { rect(x, y, w, h, color); }

    void overlay_quad(const std::array<native::HudPoint, 4> &points, const std::array<Color, 4> &colors) {
        solid_quad(points, colors);
    }

    // One colour drawing of the glyph sheet, in element units.
    void overlay_glyph(float x, float y, unsigned cell, float side, Color color) {
        glyph(x, y, cell, side, side, color);
    }

    // `radius` is the ring's outer edge. In element units.
    void overlay_element_ring(float x, float y, float radius, float thickness, Color color) {
        if (!element_visible) return;
        color[3] *= element_alpha;
        const float by = element_scale;
        overlay_ring(element_x(x), element_y(y), radius * by, thickness * by, color);
    }

    // A pose in the current element's own units, until overlay_pop().
    void overlay_push_element(UiPose pose) {
        pose.pivot_x = element_x(pose.pivot_x);
        pose.pivot_y = element_y(pose.pivot_y);
        pose.x *= element_scale;
        pose.y *= element_scale;
        overlay_push(pose);
    }

    // One screen pixel in the current element's units: how wide the Gauge's soft edges are.
    float overlay_pixel() const { return 1 / std::max(1e-3f, scale * element_scale); }

    // A tutorial lesson is running (not the final course).
    void set_lesson(bool active) { lesson_ = active; }

    // The voice list's place (the website's "voice" element): the top left of its box in HUD units and its scale, or
    // nothing when it's switched off. The list draws through the overlay calls, so the element state is reset after.
    std::optional<std::array<float, 3>> voice_list_place(float x, float y) {
        const auto at = place("voice", x, y);
        const bool shown = element_visible;
        const float placed_scale = element_scale;
        element_visible = true;
        element_scale = 1;
        pivot_x = pivot_y = 0;
        clear_element_style();
        if (!shown) return std::nullopt;
        return std::array<float, 3>{at[0], at[1], placed_scale};
    }

    // How wide overlay_text draws `value`.
    float overlay_text_width(std::string_view value, float size) { return text_width(value, size); }

    static constexpr float mark_side = 18;

    void overlay_mark(float x, float y, native::NameMark mark, Color color, float side = mark_side) {
        glyph(x, y, unsigned(mark) + 1, side, side, mark == native::NameMark::crown ? color : Color{1, 1, 1, color[3]});
    }

    void overlay_flag(float x, float y, std::string_view country, float height = mark_side) {
        constexpr float flag_shape = 22.f / 18;
        glyph(x, y, native::flag_glyph(country), height * flag_shape, height, {1, 1, 1, 1});
    }

    void overlay_badge(float x, float y, const native::NameBadge &badge, double seconds, float side = mark_side) {
        const unsigned cell = badge.sheet ? badge.sheet : unsigned(badge.glyph) + 1;
        glyph(x, y, cell, side, side, native::name_badge_color(badge, seconds));
    }

    void overlay_badges(float x, float y, const native::NameAppearance &look, double seconds, float side = mark_side) {
        if (look.badge_count) {
            for (size_t i = 0; i < look.badge_count; ++i) {
                overlay_badge(x, y, look.badges[i], seconds, side);
                x += side;
            }
            return;
        }
        for (unsigned mark = 0; mark < native::hud_mark_text.size(); ++mark) {
            if (look.marks & (1u << mark)) {
                overlay_mark(x, y, native::NameMark(mark), look.color, side);
                x += side;
            }
        }
    }

    // A name and the marks after it.
    void overlay_name(
            float x,
            float y,
            std::string_view value,
            float size,
            const native::NameAppearance &look,
            double seconds,
            bool center = false
    ) {
        const float width = overlay_name_width(value, size, look);
        if (center) x -= width / 2;
        overlay_bare_name(x, y, value, size, look, seconds);
        overlay_badges(x + width + 3, y, look, seconds);
    }

    // The name alone, in its colours, effect and font.
    void overlay_bare_name(
            float x, float y, std::string_view value, float size, const native::NameAppearance &look, double seconds
    ) {
        if (const auto face = overlay_face_name(value, size, look)) {
            draw_face_name(x, y + size * baseline_per_size, value, *face, look, seconds, true);
            return;
        }
        if (look.effect == native::NameEffect::glow) {
            auto halo = look.color;
            halo[3] *= glow_alpha * element_alpha;
            const float shadow = std::exchange(text_fade_, 0.f);
            for (const auto &[dx, dy] : glow_offsets)
                inked_text(x + dx, y + dy, value, size, false, halo);
            text_fade_ = shadow;
        }
        const auto ink = [&](float along) {
            auto color = themed_text(native::name_ink(look, along, seconds));
            color[3] *= element_alpha;
            return color;
        };
        if (look.effect == native::NameEffect::plain || look.effect == native::NameEffect::glow)
            inked_text(x, y, value, size, false, ink(0));
        else
            inked_text(x, y, value, size, false, ink);
    }

    // Where a line of this size has its baseline, from its top.
    float overlay_baseline(float size) const { return size * baseline_per_size; }

    // How wide overlay_name draws a name, without its marks.
    float overlay_name_width(std::string_view value, float size, const native::NameAppearance &look) {
        if (const auto face = overlay_face_name(value, size, look)) return face->fit.width;
        return text_width(value, size);
    }

    void overlay_end(int /*width*/, int /*height*/) { flush(); }

    // Panels on the interface kit. Everything is in HUD units; text stands on its baseline and has no shadow of its
    // own unless the label asks for one.

    // An element's own units: until overlay_unframe() everything stands at `left` and `top`, `scale` times as large.
    // Its letters are laid out at the size they are seen at, unlike in a pose that grows them.
    struct ElementFrame {
        float left = 0;
        float top = 0;
        float scale = 1;
        float opacity = 1;
    };

    void overlay_frame(const ElementFrame &frame) {
        canvas_.push_pose(
                {.x = std::round(frame.left * scale), .y = std::round(frame.top * scale), .opacity = frame.opacity}
        );
        unframed_scale_ = scale;
        scale *= frame.scale;
    }

    void overlay_unframe() {
        scale = unframed_scale_;
        canvas_.pop_pose();
    }

    // The nearest length that is whole pixels.
    float overlay_whole(float length) const { return std::round(length * scale) / scale; }

    // Everything until the matching overlay_pop() is drawn in this pose.
    void overlay_push(UiPose pose) {
        pose.pivot_x *= scale;
        pose.pivot_y *= scale;
        pose.x *= scale;
        pose.y *= scale;
        canvas_.push_pose(pose);
    }

    void overlay_pop() { canvas_.pop_pose(); }

    // Nothing shows outside `box` until overlay_unclip(); it fades in over `fade_top` and out over `fade_bottom`.
    void overlay_clip(const UiRect &box, float fade_top = 0, float fade_bottom = 0) {
        canvas_.push_clip(in_pixels(box), fade_top * scale, fade_bottom * scale);
    }

    void overlay_unclip() { canvas_.pop_clip(); }

    void overlay_shape(UiShape shape) {
        shape.box = in_pixels(shape.box);
        shape.radius *= scale;
        shape.border *= scale;
        canvas_.shape(shape);
    }

    // Colours for the corners from the top left, clockwise.
    void overlay_gradient(const UiRect &box, const std::array<Color, 4> &colors, float radius = 0) {
        canvas_.gradient(in_pixels(box), colors, radius * scale);
    }

    // A band that fades out over `ends` at its left and right.
    void overlay_band(const UiRect &box, const Color &color, float ends) {
        canvas_.band(in_pixels(box), color, ends * scale);
    }

    void overlay_shadow(const UiRect &box, float radius, UiShadow shadow) {
        shadow.inset *= scale;
        shadow.drop *= scale;
        shadow.blur *= scale;
        canvas_.shadow(in_pixels(box), radius * scale, shadow);
    }

    // Returns how far the line goes from `x`.
    float overlay_label(float x, float baseline, std::string_view value, const UiLabel &label, const Color &color) {
        const auto style = label_style(label);
        return text_.draw(aligned(x, value, label), baseline * scale, value, style, color, label.shadow) / scale;
    }

    float overlay_label_width(std::string_view value, const UiLabel &label) {
        return text_.width(value, label_style(label)) / scale;
    }

    // Whether a line has right-to-left letters: drawing it in pieces would change its order.
    bool overlay_reorders(std::string_view value) const { return UiText::right_to_left(value); }

    // The places between letters where a caret can stand.
    std::vector<native::TextCaret> overlay_carets(const std::string &value, const UiLabel &label) {
        auto carets = text_.carets(value, label_style(label));
        for (auto &caret : carets)
            caret.x /= scale;
        return carets;
    }

    // What bytes `begin` to `end` of a line cover.
    std::vector<native::TextRangeBox>
    overlay_ranges(std::string_view value, const UiLabel &label, size_t begin, size_t end) {
        auto ranges = text_.ranges(std::string(value), label_style(label), begin, end);
        for (auto &range : ranges) {
            range.x /= scale;
            range.width /= scale;
        }
        return ranges;
    }

    float
    overlay_number(float x, float baseline, const UiRollingNumber &number, const UiLabel &label, const Color &color) {
        const float left = aligned(x, number.value(), label);
        return number.draw(canvas_, text_, left, baseline * scale, label_style(label), color, label.shadow) / scale;
    }

    // How tall a capital letter is: text of this size is centred with half of it above the middle.
    float overlay_cap(float size) const { return text_.cap_height(label_style({size}).pixels) / scale; }

    // A player's picture, round, once it has arrived (the menu page sends it); false while there is none.
    bool overlay_picture(const UiRect &box, uint64_t key, float opacity) {
        const auto uv = avatars_.find(key);
        if (!uv) return false;
        const auto placed = in_pixels(box);
        canvas_.picture(UiPicture::avatars, placed, *uv, {1, 1, 1, opacity}, placed.width / 2);
        return true;
    }

    UiAvatars &avatars() { return avatars_; }

    // A map medal, the outline of one still to earn, or the record's crown, turned clockwise about the box's middle.
    // The box is the website's 24-unit drawing; a crown shares its carrot's box.
    void overlay_medal(const UiRect &box, native::MedalPicture picture, float radians = 0, float opacity = 1) {
        if (!medals_texture_) return;
        constexpr float margin = (native::medal_sheet::cell_per_drawing - 1) / 2;
        canvas_.medal(in_pixels(box.inset(-margin * box.width)), unsigned(picture), radians, opacity);
    }

    void overlay_shard(float x, float y, float length, float width, float radians, const Color &color) {
        canvas_.shard(x * scale, y * scale, length * scale, width * scale, radians, color);
    }

    // Light around the middle of `box`: `middle`, `second` at `stop` of the way out, nothing at the edge.
    void overlay_glow(const UiRect &box, const Color &middle, const Color &second, float stop) {
        canvas_.glow(in_pixels(box), middle, second, stop);
    }

    void overlay_rays(const UiRect &box, float radians, float apart, float width, const Color &color) {
        canvas_.rays(in_pixels(box), radians, apart, width, color);
    }

    // `radius` is the ring's outer edge.
    void overlay_ring(float x, float y, float radius, float thickness, const Color &color) {
        if (color[3] <= 0) return;
        canvas_.ring(x * scale, y * scale, (radius - thickness / 2) * scale, thickness * scale, 0, 1, color);
    }

    // Part of a ring about a point, clockwise from the top, in turns.
    void overlay_arc(float x, float y, float radius, float thickness, float from, float to, const Color &color) {
        if (color[3] <= 0) return;
        canvas_.ring(x * scale, y * scale, (radius - thickness / 2) * scale, thickness * scale, from, to, color);
    }

    // The whole screen behind everything drawn after it.
    void overlay_dim(const Color &color) { canvas_.rect({0, 0, 1e5f, 1e5f}, color); }

    // As overlay_label, each point of the line in `ink(0 to 1 along it)`.
    template <class Ink>
    float overlay_inked(float x, float baseline, std::string_view value, const UiLabel &label, const Ink &ink) {
        const float left = aligned(x, value, label);
        return text_.draw_ink(left, baseline * scale, value, label_style(label), label.shadow, ink) / scale;
    }

    // A picture from the menu page (ui/avatar-feed.ts). One that is broken is left out: the stand-in stays.
    void receive_avatar(const native::Json &message) {
        const auto key = native::avatar_key(native::json_text(message, "name", native::avatar_name_max_bytes));
        const auto encoded = message.find("pixels");
        if (!key || encoded == message.end() || !encoded->is_string()) return;
        const auto pixels = native::base64_decode(encoded->get_ref<const std::string &>());
        if (!pixels) return;
        avatars_.add(key, {reinterpret_cast<const uint8_t *>(pixels->data()), pixels->size()});
        if (native::json_flag(message, "you")) own_avatar_ = key;
    }

    // Your own picture, for a board the menu page doesn't fill in.
    uint64_t own_avatar() const { return own_avatar_; }

    // At most 680 wide, and clear of the run column's widest lines (jump stats, the stage beside the timer).
    static float chat_box_width(float width) {
        constexpr float widest = 680;
        constexpr float narrowest = 260;
        constexpr float column_half_width = 240;
        constexpr float left = 16;
        return std::clamp(width / 2 - column_half_width - left, narrowest, widest);
    }

    std::optional<native::ChatTarget> chat_hit(float xPixels, float yPixels, uint64_t viewportHash) const {
        return chat_hits_.hit(xPixels, yPixels, viewportHash);
    }

    bool chat_input_contains(float xPixels, float yPixels) const {
        const UiRect &box = chat_input_box_;
        return !chat_input_carets_.empty() && xPixels >= box.x && xPixels < box.right() && yPixels >= box.y
               && yPixels < box.bottom();
    }

    std::optional<native::TextCaret> chat_input_byte(float xPixels, float yPixels, std::string_view current) const {
        if (!chat_input_contains(xPixels, yPixels) || current != chat_input_identity_) return std::nullopt;
        const auto at = std::min_element(
                chat_input_carets_.begin(), chat_input_carets_.end(), [&](const auto &a, const auto &b) {
                    return std::abs(a.x - xPixels) < std::abs(b.x - xPixels);
                }
        );
        return *at;
    }

    std::vector<native::TextCaret> chat_carets(std::string_view current) const {
        return current == chat_input_identity_ ? chat_input_carets_ : std::vector<native::TextCaret>{};
    }

    // The chat at its place. `now` is the clock its lines run out by.
    void draw_chat(int width, int height, float percent, const native::Chat &chat, double now) {
        overlay_begin(width, height, percent);
        constexpr size_t element = native::hud_index("chat");
        drawn_[element] = {};
        const auto &style = element_styles_[element];
        const auto &place = prefs_.layout[element];
        const float by = place ? place->scale : 1;
        const bool shown = !place || place->visible;
        if (!shown && !chat.active && !editing_) return;
        PanelColors colors = panel_colors(*this);
        if (style.color) colors.text = *style.color;
        constexpr float most_rows = 8, most_rows_typing = 14, rest_of_screen = 230;
        const float rows_that_fit = (height / scale - rest_of_screen) / (chat_look::row + chat_look::gap);
        const float box_width = chat_box_width(width / scale);
        overlay_frame({.scale = by});
        chat_view_.update(
                *this,
                {.chat = chat,
                 .now = now,
                 .width = box_width,
                 .most_rows = std::clamp(rows_that_fit, 1.f, chat.active ? most_rows_typing : most_rows)}
        );
        overlay_unframe();
        const auto drawn = chat_box(width, height, box_width, chat_view_.shown_height());
        const float faint = editing_ && !shown ? hidden_while_editing_alpha : 1;
        overlay_frame({drawn.x, drawn.y + drawn.height, by, style.opacity * faint});
        chat_view_.paint(*this, chat, now, colors);
        overlay_unframe();
        note_chat(chat, now, chat_box(width, height, box_width, chat_view_.height()), by);
        flush();
    }

private:
    // The chat's box, in HUD units: by default it stands above the keys and grows up.
    native::HudRect chat_box(int width, int height, float box_width, float box_height) const {
        constexpr float left = 16, below = 102;
        const auto &place = prefs_.layout[native::hud_index("chat")];
        const float by = place ? place->scale : 1, tall = std::max(box_height, editing_ ? chat_look::row : 0);
        const float screen_width = width / scale, screen_height = height / scale;
        if (place && place->placed) return place->rect(screen_width, screen_height, box_width, tall);
        return {left, screen_height - below - tall * by, box_width * by, tall * by};
    }

    // Where the chat, its links and the text being typed are, in pixels: for the layout editor, the voice list beside
    // it and the mouse.
    void note_chat(const native::Chat &chat, double now, const native::HudRect &box, float by) {
        constexpr size_t element = native::hud_index("chat");
        const float left = std::round(box.x * scale), bottom = std::round((box.y + box.height) * scale);
        const float ratio = scale * by, width = box.width * scale, height = box.height * scale;
        layout_boxes_[element] = {left, bottom - height, width, height};
        const float text = chat.active || editing_ ? width : std::min(width, chat_view_.text_width() * ratio);
        if (chat_view_.height() > 0) drawn_[element] = {left, bottom - height, text, height};
        chat_input_carets_.clear();
        if (!chat.active) return;
        const auto &input = chat_view_.input();
        const UiRect &field = input.field();
        chat_input_identity_ = chat.input;
        chat_input_box_ = {left + field.x * ratio, bottom + field.y * ratio, field.width * ratio, field.height * ratio};
        for (auto caret : input.carets()) {
            caret.x = left + (input.text_left() + caret.x) * ratio;
            chat_input_carets_.push_back(caret);
        }
        const std::array<float, 4> stands{left, bottom - chat_view_.below_log() * ratio, ratio, chat_view_.height()};
        const uint64_t viewport = chat.viewport(now);
        if (viewport == chat_hits_viewport_ && stands == chat_hits_place_) return;
        chat_hits_viewport_ = viewport;
        chat_hits_place_ = stands;
        std::vector<native::ChatHitBox> hits;
        chat_view_.log().each_link([&](const UiRect &link, const native::ChatTarget &target, uint64_t sequence) {
            const float x = stands[0] + link.x * ratio, y = stands[1] + link.y * ratio;
            hits.push_back({x, y, link.width * ratio, link.height * ratio, target, sequence});
        });
        chat_hits_.set(std::move(hits), viewport);
    }

public:
    void draw_panel(
            int width, int height, const std::string &title, const std::vector<std::string> &lines, float percent = 100
    ) {
        overlay_begin(width, height, percent);
        const float w = width / scale, h = height / scale, bw = std::min(950.f, w - 40),
                    bh = std::min(h - 60, 70.f + lines.size() * 23);
        const float x = (w - bw) / 2, y = (h - bh) / 2;
        rect(x, y, bw, bh, {.02f, .02f, .035f, .92f});
        text(x + 20, y + 14, title, 22, amber);
        for (size_t i = 0; i < lines.size() && i * 23 + 62 < bh; ++i)
            text(x + 20, y + 55 + i * 23, lines[i], 14, cream);
        flush();
    }

    NativeHud(Gl &g, const std::filesystem::path &assets)
        : gl(g)
        , canvas_(g)
        , text_(canvas_, UiFont::load(assets / "ui-font.bin"))
        , avatars_(g) {
        if (!text_.has_font()) throw std::runtime_error("Native HUD font is absent; build presentation assets");
        chat_input_carets_.reserve(1024);
        chat_input_identity_.reserve(512);
        const auto sheet = native::load_glyph_sheet(assets / "hud-glyphs.json");
        if (sheet.empty()) std::cerr << "HUD glyph sheet is missing: peak marks and pride flags are hidden\n";
        prepare_glyph_atlas(sheet);
        name_fonts_ = native::load_name_font_sheet(assets / "name-fonts.json");
        if (!name_fonts_.em) std::cerr << "HUD name fonts are missing: supporters' names use the default font\n";
        canvas_.set_picture(UiPicture::marks, marks_texture_);
        medals_texture_ = native::upload_medal_sheet(gl, native::load_medal_sheet(assets / "medals.bin.z"));
        if (!medals_texture_) std::cerr << "Medal drawings are missing: the finish card shows none\n";
        canvas_.set_picture(UiPicture::medals, medals_texture_);
    }

    ~NativeHud() {
        gl.DeleteTextures(1, &marks_texture_);
        gl.DeleteTextures(1, &medals_texture_);
    }

    // Where each element goes: element id -> {x, y} in percent of the screen.
    // An element that isn't listed stays at its built-in place (see draw()).
    // ui/hud-layout.ts mirrors the ids and built-in places for the settings
    // screen; keep the two in step.
    using Layout = std::map<std::string, std::array<float, 2>>;

    void
    draw(int width,
         int height,
         const BhSnapshot &s,
         const BhRunState &run,
         const BhCmd & /*cmd*/,
         const std::string &map,
         const std::string &style,
         const std::string &notice,
         double fps,
         bool visible,
         bool crosshair,
         bool playback,
         const BhWeaponReport &weapon,
         std::string_view jump_stats = "",
         std::optional<float> jump_stats_gain = std::nullopt,
         std::optional<native::StrafeReading> strafe = std::nullopt,
         bool strafe_hints = true,
         const Layout *layout = nullptr,
         float hud_percent = 100,
         const native::Practice *practice = nullptr,
         const std::string &gauntlet_line = "",
         const std::string &gauntlet_delta = "",
         bool gauntlet_good = false,
         float leave_progress = -1,
         int show_pos = 0,
         float pitch = 0,
         float yaw = 0) {
        if (width <= 0 || height <= 0) return;
        hidden_ = !visible;
        element_shift_x_ = element_shift_y_ = 0;
        if (!frame_open_) canvas_.begin(width, height);
        drawn_.fill({});
        const native::HudGeometry geometry(width, height, hud_percent);
        scale = geometry.scale;
        frame_width_ = geometry.width;
        frame_height_ = geometry.height;
        legacy_layout_ = layout;
        const float speed = std::hypot(s.player.velocity[0], s.player.velocity[1]);
        if (visible && prefs_.edge_glow) draw_edge_glow(speed);
        if (crosshair && prefs_.crosshair_style != "none") draw_crosshair(width, height);
        if (leave_progress >= 0) draw_leave_progress(width, height, leave_progress);
        if (visible || prefs_.hidden_speed_keys) {
            palette_ = prefs_.palette;
            theme_.apply(palette_);
            const bool practising = extras.watched.on ? extras.watched.practice : practice && practice->active;
            draw_map_line(map, style, run.track);
            draw_fps_and_pb(fps);
            // A tutorial lesson keeps the speed and the keys: no timer, run stats or splits (website v0.0.41).
            if (!lesson_) draw_timer(run, practising);
            draw_items();
            if (tas.active || editing_) draw_tas();
            draw_speed(s.player.tick, speed, run, style, practising);
            if (!lesson_) draw_run_stats(run, style);
            draw_jump_stats(jump_stats, jump_stats_gain);
            draw_jhud();
            draw_ghost_speed();
            // Hide above: over the player's limit the trainer is gone until they slow down (not while editing).
            if (strafe
                && (editing_
                    || (!(tas.active && tas.assisted) && !native::above_speed(speed, prefs_.trainer.hide_above))))
                draw_strafe_trainer(*strafe, strafe_hints);
            if (prefs_.keys_overlay || editing_) draw_keys();
            draw_health(s.health, weapon);
            if (!notice.empty()) draw_notice(notice);
            if (!lesson_) draw_splits();
            draw_board_place();
            draw_speed_graph();
            element_visible = true;
            element_scale = 1;
            clear_element_style();
            native::draw_movement_widgets(
                    *this,
                    [this](const char *id, float x, float y) { return place(id, x, y); },
                    prefs_,
                    movement,
                    extras,
                    run,
                    frame_width_,
                    frame_height_,
                    practising || editing_,
                    practice ? practice->number() : 0,
                    editing_,
                    practice ? practice->segment_label.view() : std::string_view{},
                    tas.active && tas.assisted && !editing_
            );
            element_visible = true;
            element_scale = 1;
            clear_element_style();
            if (visible) draw_gauntlet(gauntlet_line, gauntlet_delta, gauntlet_good);
            if (visible && playback) {
                const auto [x, y] = place("replay", frame_width_ / 2, replay_banner_top);
                text(x, y, "REPLAY - ESC FOR PLAYBACK CONTROLS", 14, amber, true);
            }
        }
        if (visible && show_pos > 0) {
            const auto angle = [](float value) {
                float normalized = std::remainder(value, 360.0f);
                if (normalized == -180.0f) normalized = 180.0f;
                return normalized;
            };
            const float z = s.player.position[2] + (show_pos == 2 ? 0.0f : s.player.view_offset_z);
            const float p = show_pos == 2 ? 0.0f : angle(pitch);
            char lines[3][112];
            std::snprintf(
                    lines[0], sizeof(lines[0]), "pos:  %.02f %.02f %.02f", s.player.position[0], s.player.position[1], z
            );
            std::snprintf(lines[1], sizeof(lines[1]), "ang:  %.02f %.02f %.02f", p, angle(yaw), 0.0f);
            std::snprintf(
                    lines[2],
                    sizeof(lines[2]),
                    "vel:  %.2f",
                    std::hypot(s.player.velocity[0], s.player.velocity[1], s.player.velocity[2])
            );
            constexpr float panel_width = 224;
            constexpr float panel_height = 54;
            // The panel is its own batch at 100% HUD size; starting it would drop the HUD queued so far.
            flush();
            overlay_begin(width, height, 100);
            const float x = width / scale - panel_width;
            overlay_rect(x, 0, panel_width, panel_height, {.015f, .018f, .025f, .78f});
            const std::array<float, 4> ink{.96f, .95f, .90f, 1};
            for (int i = 0; i < 3; ++i)
                overlay_text(x + 8, 5 + i * 15, lines[i], 12, ink);
        }
        draw_video_tag(width, height);
        hidden_ = false;
        flush();
    }

    // Each element's box, in pixels, from the last draw(); an element that drew nothing has an empty box. The chat
    // box is the "chat" entry after draw_chat.
    const native::HudRect &drawn_bounds(std::string_view id) const {
        return id == "boardPlace" ? drawn_[board_place_slot] : drawn_[native::hud_index(id)];
    }

    // Each element's box in pixels as last placed: what the layout editor outlines, picks and moves.
    const native::HudRect &layout_box(std::string_view id) const { return layout_boxes_[native::hud_index(id)]; }

    std::array<float, 2> layout_size(std::string_view id) const { return element_size(id); }

    // Whether the finish card is up in the next draw().
    void set_result_up(bool up) { result_up_ = up; }

    // The layout editor's view: every element drawn, the hidden ones faint.
    void set_editing(bool on) { editing_ = on; }

    bool editing() const { return editing_; }

    // Puts the layout editor's sample values in place of the run's (hud_demo.hpp), and back.
    template <class Demo>
    void swap_demo(Demo &demo) {
        std::swap(extras, demo.extras);
        std::swap(jhud, demo.jhud);
        std::swap(movement, demo.movement);
        std::swap(items, demo.items);
        std::swap(split_line, demo.split_line);
        std::swap(delta_line, demo.delta_line);
        std::swap(chat_view_, demo.chat_view);
    }

    // The display's scale (CSS pixels to screen pixels), for the crosshair.
    void set_display_scale(float value) {
        if (value == display_scale_) return;
        display_scale_ = value;
        rebuild_crosshair();
    }

private:
    // v0.5.1's places, in HUD units from the screen's edges: the map line at the top left, FPS at the top right, the
    // run column at the bottom centre (timer, speed, stats with the run status above), keys at the bottom left and
    // health at the bottom right. Feedback the player turns on stacks above the run column.
    static constexpr float edge_margin = 26;
    static constexpr float map_top = 18;
    static constexpr float style_below_map = 24;
    static constexpr float fps_from_right = 135;
    static constexpr float fps_top = 20;
    static constexpr float pb_below_fps = 22;
    static constexpr float wr_below_pb = 20;
    static constexpr float timer_from_bottom = 154;
    static constexpr float status_above_timer = 32;
    // Left of the timer, on the line over the stage.
    static constexpr float items_beside_column = 175;
    static constexpr float items_from_bottom = 168;
    static constexpr float speed_from_bottom = 105;
    static constexpr float run_stats_from_bottom = 68;
    static constexpr float jump_stats_from_bottom = 232;
    static constexpr float jump_stats_line_gap = 21;
    // A little above the crosshair, as the website's, and under the strafe offsets and first jump tick.
    static constexpr float jhud_top_of_screen = .42f;
    // Across the speed from Start Pre, as the website's: clear of the gain tick and "Perfect" beside the speed.
    static constexpr float ghost_speed_beside_column = 175;
    static constexpr float ghost_speed_from_bottom = 100;
    static constexpr float trainer_bottom_from_bottom = 250;
    static constexpr float splits_from_bottom = 350;
    static constexpr float split_line_gap = 22;
    static constexpr float keys_from_bottom = 65;
    static constexpr float health_from_right = 275;
    static constexpr float health_from_bottom = 62;
    static constexpr float graph_from_right = 300;
    static constexpr float graph_from_bottom = 180;
    static constexpr float graph_width = 260;
    static constexpr float graph_height = 80;
    static constexpr float graph_bar_height = 65;
    static constexpr float notice_top = 70;
    static constexpr float replay_banner_top = 22;
    static constexpr float gauntlet_from_bottom = 32;
    static constexpr float gauntlet_delta_from_bottom = 15;
    static constexpr float notice_size = 15;
    static constexpr float notice_line = 20;
    static constexpr float notice_room = 620;
    static constexpr float timer_size = 34;

    float frame_width_ = 0;
    float frame_height_ = 0;
    const Layout *legacy_layout_ = nullptr;
    native::SemanticPalette palette_;
    native::CrosshairShape crosshair_shape_;
    float display_scale_ = 1;

    // The keys row and the strafe trainer are as big as their settings make them; every other element has a fixed box.
    std::array<float, 2> element_size(std::string_view id) const {
        id = native::canonical_hud_id(id);
        if (id == "keys") return {keys_row_width(), keys_row_height};
        if (id == "tas") return {tas.width, tas.height()};
        if (id == "strafeTrainer")
            return {native::trainer_width(prefs_.trainer), native::trainer_height(prefs_.trainer)};
        return native::hud_element_size(id);
    }

    const std::optional<native::HudPlace> &layout_place(std::string_view id) const {
        return prefs_.layout[native::hud_index(id)];
    }

    bool placed(std::string_view id) const {
        const auto &entry = layout_place(id);
        return entry && entry->placed;
    }

    // Where element `id` goes: its built-in point (x, y) unless the player placed it, then sets it up for drawing.
    std::array<float, 2> place(std::string_view id, float x, float y) {
        if (const auto &entry = layout_place(id); entry && entry->placed) {
            if (entry->anchored) {
                const auto size = element_size(id);
                const auto bounds = entry->rect(frame_width_, frame_height_, size[0], size[1]);
                x = bounds.x + (native::hud_centred(id) ? bounds.width / 2 : 0);
                y = bounds.y + (id == "crosshair" ? bounds.height / 2 : 0);
            } else {
                // v0.5.1's editor: the element's own point, in percent of the screen.
                x = entry->x / 100 * frame_width_;
                y = entry->y / 100 * frame_height_;
            }
        } else if (legacy_layout_) {
            const auto found = legacy_layout_->find(std::string(id));
            if (found != legacy_layout_->end()) {
                x = found->second[0] / 100 * frame_width_;
                y = found->second[1] / 100 * frame_height_;
            }
        }
        element(id, x, y);
        note_layout_box(id, x, y);
        return {x, y};
    }

    void note_layout_box(std::string_view id, float x, float y) {
        const auto size = element_size(id);
        const float width = size[0] * element_scale, height = size[1] * element_scale;
        const float left = native::hud_centred(id) ? x - width / 2 : x;
        layout_boxes_[native::hud_index(id)] = {left * scale, y * scale, width * scale, height * scale};
    }

    void draw_edge_glow(float speed) {
        constexpr float glow_from_speed = 600;
        constexpr float glow_full_speed_span = 800;
        constexpr unsigned strips = 8;
        constexpr float strip_width = 5;
        constexpr float strip_alpha = .05f;
        const float intensity = std::clamp((speed - glow_from_speed) / glow_full_speed_span, 0.f, 1.f);
        const float w = frame_width_, h = frame_height_;
        for (unsigned strip = 0; strip < strips; ++strip) {
            const float inset = float(strip) * strip_width;
            const Color glow = {.3f, .65f, 1, intensity * strip_alpha * (1 - float(strip) / strips)};
            rect(inset, 0, strip_width, h, glow);
            rect(w - inset - strip_width, 0, strip_width, h, glow);
            rect(0, inset, w, strip_width, glow);
            rect(0, h - inset - strip_width, w, strip_width, glow);
        }
    }

    void rebuild_crosshair() {
        crosshair_shape_.build(
                prefs_.crosshair_style,
                prefs_.crosshair_size,
                prefs_.crosshair_gap,
                prefs_.crosshair_thickness,
                prefs_.crosshair_outline,
                display_scale_
        );
    }

    // The crosshair's middle in whole pixels: the screen's middle, or the middle of the place the player gave it.
    std::array<int, 2> crosshair_centre_px(int width, int height) {
        const auto [x, y] = place("crosshair", frame_width_ / 2, frame_height_ / 2);
        if (!placed("crosshair") && !legacy_layout_)
            return {native::CrosshairShape::centre_px(width), native::CrosshairShape::centre_px(height)};
        return {int(std::floor(x * scale)), int(std::floor(y * scale))};
    }

    // Drawn in screen pixels, not HUD units: the crosshair keeps the website's size at any HUD scale. The runs
    // never overlap, so the opacity setting fades the whole crosshair the way the website's does.
    void draw_crosshair(int width, int height) {
        constexpr float outline_alpha = .85f;
        const auto [centre_x, centre_y] = crosshair_centre_px(width, height);
        element_scale = 1;
        Color fill = prefs_.crosshair_color;
        const Color outline = {0, 0, 0, outline_alpha * fill[3]};
        for (const auto &run : crosshair_shape_.runs()) {
            rect(float(centre_x + run.x) / scale,
                 float(centre_y + run.y) / scale,
                 float(run.width) / scale,
                 1 / scale,
                 run.outline ? outline : fill);
        }
    }

    void draw_leave_progress(int width, int height, float progress) {
        constexpr int ring_dots = 48;
        constexpr float ring_radius = 26;
        constexpr float dot_size = 4;
        constexpr float full_turn = 6.2831853f;
        constexpr float start_at_top = -1.5707963f;
        const auto [centre_x, centre_y] = crosshair_centre_px(width, height);
        const float x = float(centre_x) / scale, y = float(centre_y) / scale;
        for (int i = 0; i < ring_dots; ++i) {
            const float angle = float(i) / ring_dots * full_turn + start_at_top;
            const Color color = float(i) / ring_dots <= progress ? amber : dim;
            rect(x + std::cos(angle) * ring_radius - dot_size / 2,
                 y + std::sin(angle) * ring_radius - dot_size / 2,
                 dot_size,
                 dot_size,
                 color);
        }
    }

    // v0.5.1: the map, and under it the style's name in the accent colour.
    void draw_map_line(std::string_view map, std::string_view style, unsigned track) {
        const auto [x, y] = place("map", edge_margin, map_top);
        native::HudLabel<128> label;
        label.assign(native::wire_style_name(style));
        if (track) {
            native::HudLabel<32> bonus;
            bonus.format(" / BONUS %u", track);
            label.append(bonus.view());
        }
        text(x, y, map, 17, cream);
        text(x, y + style_below_map, label.view(), 14, amber);
    }

    void draw_fps_and_pb(double fps) {
        const float w = frame_width_;
        const auto &fps_place = layout_place("fps");
        const bool fps_shown = !fps_place || fps_place->visible || editing_;
        {
            const auto [x, y] = place("fps", w - fps_from_right, fps_top);
            native::HudLabel<32> label;
            if (prefs_.net_graph && extras.ping)
                label.format("%.0f FPS \xC2\xB7 %u ms", fps, *extras.ping);
            else
                label.format("%.0f FPS", fps);
            // With a ping beside it the counter can outgrow its corner; it moves left rather than off the screen.
            constexpr float size = 14, from_edge = 8;
            const float label_width = text_width(label.view(), size) * element_scale;
            text(std::min(x, w - from_edge - label_width), y, label.view(), size, dim);
        }
        // The best time sits under the FPS counter, or in its place when the counter is off.
        float best_time_top = fps_top + (fps_shown ? pb_below_fps : 0);
        if (!extras.pb.empty()) {
            const auto [x, y] = place("pb", w - fps_from_right, best_time_top);
            text(x, y, extras.pb.view(), 13, dim);
            const auto &pb_place = layout_place("pb");
            if (!pb_place || pb_place->visible || editing_) best_time_top += wr_below_pb;
        }
        if (extras.world_record.empty() || !personal_element_on("wr")) return;
        const auto [x, y] = place("wr", w - fps_from_right, best_time_top);
        text(x, y, extras.world_record.view(), 13, dim);
    }

    // The run status ("IN START", "READY") sits over the timer, as in v0.5.1, and follows it unless it has a place
    // of its own.
    void draw_timer(const BhRunState &run, bool practising) {
        const float w = frame_width_, h = frame_height_;
        const auto [x, y] = place("timer", w / 2, h - timer_from_bottom);
        native::HudLabel<48> time;
        native::format_hud_time(time, native::hud_clock_seconds(run, movement.tick_interval));
        const Color color = (run.status == 2 || practising) ? amber : cream;
        text(x, y, time.view(), timer_size, color, true);
        draw_status(run, x, y - status_above_timer);
    }

    void draw_status(const BhRunState &run, float x, float y) {
        if (run.status == 1 && !editing_) return;
        const auto [status_x, status_y] = place("status", x, y);
        if (run.status != 2) text(status_x, status_y, run.in_start ? "IN START" : "READY", 13, amber, true);
        if (run.status == 2) text(status_x, status_y, "FINISHED", 15, amber, true);
    }

    // Breaks a long notice at its spaces. The last line keeps the notice's place, so it never reaches the finish card.
    void draw_notice(std::string_view notice) {
        const auto [x, y] = place("notice", frame_width_ / 2, notice_top);
        std::array<std::string_view, 3> lines;
        size_t count = 0;
        while (!notice.empty() && count < lines.size()) {
            size_t length = notice.size();
            while (count + 1 < lines.size() && text_width(notice.substr(0, length), notice_size) > notice_room) {
                const size_t space = notice.rfind(' ', length - 1);
                if (space == std::string_view::npos || space == 0) break;
                length = space;
            }
            lines[count++] = notice.substr(0, length);
            notice.remove_prefix(std::min(notice.size(), length + 1));
        }
        for (size_t i = 0; i < count; ++i)
            text(x, y - notice_line * float(count - 1 - i), lines[i], notice_size, amber, true);
    }

    void draw_tas() {
        constexpr float inset = 14, radius = 8, label_size = 16, detail_size = 14;
        const auto [x, y] = place("tas", frame_width_ * .988f - tas.width / 2, frame_height_ * .34f - tas.height() / 2);
        if (!element_visible) return;
        const float left = x - tas.width / 2, right = left + tas.width - inset;
        const Color panel{.039f, .047f, .063f, .62f * element_alpha};
        const float px = element_x(left), py = element_y(y);
        note_drawn(px, py, tas.width * element_scale, tas.height() * element_scale);
        canvas_.gradient(
                {px * scale, py * scale, tas.width * ratio(), tas.height() * ratio()},
                {panel, panel, panel, panel},
                radius * ratio()
        );
        text(left + inset, y + 10, "TAS", label_size, amber);
        if (tas.active && !tas.state.empty())
            text(right - text_width(tas.state, label_size), y + 10, tas.state, label_size, cream);
        float top = y + 40;
        for (unsigned i = 0; i < tas.labels.size(); ++i) {
            if (!tas.visible(i)) continue;
            const auto &key = tas.keys[i];
            const float key_width = text_width(key, label_size);
            const float key_size = key_width > 46 ? label_size * 46 / key_width : label_size;
            text(left + inset, top, key, key_size, amber);
            text(left + 65, top, tas.labels[i], label_size, cream);
            std::string_view detail;
            if (i == 3) detail = tas.active ? tas.speed.view() : "0.5x";
            if (i == 4) detail = tas.active ? tas.mode : "Max gain";
            if (!detail.empty()) text(right - text_width(detail, detail_size), top + 1, detail, detail_size, dim);
            top += tas.row;
        }
    }

    void draw_items() {
        items.step(frame_seconds_);
        if (!items.visible()) return;
        const auto [x, y] =
                place("items", frame_width_ / 2 - items_beside_column, frame_height_ - items_from_bottom);
        native::draw_items(*this, clear_of_timer(x), y, items, themed_text(cream), palette_);
    }

    // The website's clearOfTimer: the place the count comes with is a part of the screen's width and the timer's size
    // isn't, so on a narrow screen, or with hours on the clock, they would meet. One the player placed stays put.
    float clear_of_timer(float x) {
        constexpr float gap = 8;
        const auto &timer = drawn_[native::hud_index("timer")];
        const auto &box = layout_boxes_[native::hud_index("items")];
        const bool same_line = box.y < timer.y + timer.height && timer.y < box.y + box.height;
        if (!prefs_.items_beside_timer || timer.width <= 0 || !same_line) return x;
        const float right = element_x(x + native::items_width(*this, items) / 2);
        return x - std::max(0.f, right + gap - timer.x / scale) / element_scale;
    }

    void draw_speed(uint32_t tick, float speed, const BhRunState &run, std::string_view style, bool practising) {
        constexpr double gain_shown_seconds = .45;
        constexpr float gain_left = 100;
        constexpr float gain_rise_per_tick = .25f;
        constexpr float perfect_left = 75;
        constexpr float perfect_below = 14;
        const auto [x, y] = place("speed", frame_width_ / 2, frame_height_ - speed_from_bottom);
        native::HudLabel<32> label;
        label.format("%.0f u/s", speed);
        const Color color = !prefs_.speed_colors ? cream
                            : speed > 800        ? palette_.loss
                            : speed > 500        ? palette_.sync
                            : speed > 270        ? palette_.gain
                                                 : cream;
        text(x, y, label.view(), 25, color, true);
        if (prefs_.gain_ticks && movement.gain_tick && tick >= movement.gain_tick
            && (tick - movement.gain_tick) * movement.tick_interval < gain_shown_seconds) {
            const float rise = float(tick - movement.gain_tick) * gain_rise_per_tick;
            text(x + gain_left,
                 y - 10 - rise,
                 native::jump_gain_text(movement.gain_delta).view(),
                 16,
                 movement.gain_delta > 0 ? palette_.gain : palette_.loss);
        }
        if (prefs_.perfect_indicator
            && native::perfect_hop_visible(std::string(style), run, tick, movement.tick_interval, practising))
            text(x + perfect_left, y + perfect_below, "Perfect", 12, native::semantic_rgb(0xffffff, .7f));
    }

    // On every frame of a TAS video, whatever is switched off (web viewer/canvas-hud.ts drawStyleTag), so movement
    // made with tools can't pass for a hand's. In portrait it's at the top: apps cover the bottom.
    void draw_video_tag(int width, int height) {
        if (video_tag.empty()) return;
        constexpr float size = 26, full = 1080, upright_y = .148f, wide_y = .978f;
        const bool upright = width < height;
        const float h = float(height);
        const UiTextStyle style{
                std::max(1, int(std::round(float(std::min(width, height)) / full * size))), UiWeight::strong, false
        };
        const float left = std::round((float(width) - text_.width(video_tag.view(), style)) / 2);
        text_.draw(left, h * (upright ? upright_y : wide_y), video_tag.view(), style, cream, text_shadow[3]);
    }

    void draw_run_stats(const BhRunState &run, std::string_view style) {
        // The TAS tool did all the strafing: no strafes and sync to show (web tas/modes.ts toolStrafed).
        const bool tool_strafed = style == "tas" && (run.strafes == 0 || (tas.active && tas.assisted));
        const auto [x, y] = place("runStats", frame_width_ / 2, frame_height_ - run_stats_from_bottom);
        native::HudLabel<160> label;
        // "1 jump", "1 strafe", as the website writes them.
        const char *jumps = run.jumps == 1 ? "jump" : "jumps", *strafes = run.strafes == 1 ? "strafe" : "strafes";
        if (tool_strafed)
            label.format("%u %s", run.jumps, jumps);
        else if (native::scroll_style(std::string(style)) && prefs_.perf_hud)
            label.format(
                    "%u %s  %u %s  %.1f%% sync  %s",
                    run.jumps,
                    jumps,
                    run.strafes,
                    strafes,
                    run.sync_percent,
                    native::perf_text(run).bytes.data()
            );
        else
            label.format("%u %s  %u %s  %.1f%% sync", run.jumps, jumps, run.strafes, strafes, run.sync_percent);
        text(x, y, label.view(), 13, dim, true);
    }

    // Jump stats sit above the run status, clear of the timer and speed. The colour follows the gain bands.
    void draw_jump_stats(std::string_view stats, std::optional<float> gain) {
        if (stats.empty()) return;
        const auto [x, y] = place("jumpStats", frame_width_ / 2, frame_height_ - jump_stats_from_bottom);
        const auto newline = stats.find('\n');
        const Color color = jump_stats_color(gain);
        text(x, y, stats.substr(0, newline), 14, color, true);
        if (newline != std::string_view::npos)
            text(x, y + jump_stats_line_gap, stats.substr(newline + 1), 12, color, true);
    }

    bool lesson_ = false;

    // Off until the player turns them on, even in a layout that doesn't list them.
    bool personal_element_on(std::string_view id) const {
        const auto &entry = layout_place(id);
        return editing_ || (entry && entry->visible);
    }

    void draw_jhud() {
        if (!personal_element_on("jhud") || !jhud.shown()) return;
        const auto [x, y] = place("jhud", frame_width_ / 2, frame_height_ * jhud_top_of_screen);
        native::draw_jhud(*this, x, y, jhud);
    }

    void draw_ghost_speed() {
        if (!personal_element_on("ghostSpeed") || !extras.ghost_speed.shown()) return;
        const auto [x, y] = place(
                "ghostSpeed", frame_width_ / 2 + ghost_speed_beside_column, frame_height_ - ghost_speed_from_bottom
        );
        native::draw_ghost_speed(*this, x, y, extras.ghost_speed, palette_);
    }

    // Above the jump stats; its bottom stays put whatever style and height the trainer has.
    void draw_strafe_trainer(const native::StrafeReading &reading, bool hints) {
        const float height = native::trainer_height(prefs_.trainer);
        const float bottom = frame_height_ - trainer_bottom_from_bottom;
        const auto [x, y] = place("strafeTrainer", frame_width_ / 2, bottom - height);
        native::draw_trainer(*this, x, y, reading, prefs_.trainer, hints, palette_, trainer_number_);
    }

    void draw_splits() {
        const std::string_view shown_delta = delta_line.empty() ? extras.ghost_delta.view() : delta_line;
        if (split_line.empty() && shown_delta.empty()) return;
        const auto [x, y] = place("splits", frame_width_ / 2, frame_height_ - splits_from_bottom);
        if (!split_line.empty()) text(x, y, split_line, 14, cream, true);
        if (shown_delta.empty()) return;
        const bool good = delta_line.empty() ? extras.ghost_ahead : delta_good;
        text(x,
             split_line.empty() ? y : y + split_line_gap,
             shown_delta,
             13,
             good ? palette_.gain : palette_.loss,
             true);
    }

    // "#4 | top 3%" right of the timer, as the website puts it beside the split.
    void draw_board_place() {
        constexpr float beside_timer = 175;
        constexpr float timer_line_from_bottom = 141;
        if (prefs_.place == "off" || extras.place.empty()) return;
        auto shown = extras.place.view();
        if (prefs_.place == "place") shown = shown.substr(0, shown.find(" \xC2\xB7"));
        const float x = frame_width_ / 2 + beside_timer, y = frame_height_ - timer_line_from_bottom;
        // The split's box is the split's: the place line only borrows its visibility and placement.
        const auto split_box = layout_boxes_[native::hud_index("splits")];
        const auto [place_x, place_y] = place("splits", x, y);
        layout_boxes_[native::hud_index("splits")] = split_box;
        drawn_index_ = board_place_slot;
        // Placed, it goes under the split's two lines, as the website shows it with the split.
        text(place_x, placed("splits") ? place_y + 2 * split_line_gap : place_y, shown, 13, dim, true);
    }

    // Nothing to draw while standing still: an empty graph would just be a dark box.
    void draw_speed_graph() {
        if (!(prefs_.speed_graph || editing_)) return;
        constexpr float slowest_peak = 500;
        constexpr float bar_width = 1.2f;
        constexpr float still_speed = 1;
        float fastest = 0;
        for (const auto &[tick, value] : speed_history)
            fastest = std::max(fastest, value);
        if (fastest < still_speed && !editing_) return;
        const auto [x, y] = place("speedGraph", frame_width_ - graph_from_right, frame_height_ - graph_from_bottom);
        rect(x, y, graph_width, graph_height, {.03f, .03f, .05f, .6f});
        const float peak = std::max(slowest_peak, fastest);
        const float step = graph_width / float(speed_history_capacity);
        constexpr float graph_floor = 75;
        const float floor_y = y + graph_floor;
        for (size_t i = 0; i < speed_history.size(); ++i) {
            const float bar = speed_history[i].second / peak * graph_bar_height;
            rect(x + float(i) * step, floor_y - bar, bar_width, bar, amber);
        }
    }

    // v0.5.1: "HP 100  AMMO 12/36" at the bottom right.
    void draw_health(float health, const BhWeaponReport &weapon) {
        const auto [x, y] = place("health", frame_width_ - health_from_right, frame_height_ - health_from_bottom);
        native::HudLabel<64> label;
        if (weapon.clip_size)
            label.format("HP %.0f  AMMO %u/%u", health, weapon.clip, weapon.clip_size);
        else
            label.format("HP %.0f", health);
        text(x, y, label.view(), 14, cream);
    }

    void draw_gauntlet(const std::string &line, const std::string &delta, bool good) {
        if (line.empty()) return;
        constexpr Color gauntlet_ahead{.47f, .9f, .47f, 1};
        const float x = frame_width_ / 2;
        text(x, frame_height_ - gauntlet_from_bottom, line, 13, cream, true);
        if (!delta.empty())
            text(x, frame_height_ - gauntlet_delta_from_bottom, delta, 12, good ? gauntlet_ahead : amber, true);
    }

    static constexpr std::array<uint32_t, 8> key_bits = {
            native::forward, native::left, native::back, native::right, native::jump, native::duck, 0, 0
    };
    // key_flash_ slots: the six keys in prefs_.key_labels order (forward, left, back, right, duck, jump), then the
    // two turn arrows.
    static constexpr std::array<size_t, 8> key_flash_slot = {0, 1, 2, 3, 5, 4, 6, 7};

    bool key_pressed(size_t i) const {
        const size_t slot = key_flash_slot[i];
        if (i >= 6) return key_flash_.lit(slot);
        return ((keys_latest_ | keys_edges_) & key_bits[i]) || key_flash_.lit(slot);
    }

    bool key_row_shown(size_t i) const {
        const size_t row = i < 4 ? 0 : i < 6 ? 1 : 2;
        return prefs_.keys_rows[row];
    }

    std::string_view key_text(size_t i) const {
        if (i == 6) return "<";
        if (i == 7) return ">";
        return prefs_.key_labels[key_flash_slot[i]];
    }

    struct KeyLook {
        Color box;
        Color label;
        std::optional<Color> cap;
    };

    KeyLook key_look(bool pressed) const {
        constexpr Color idle_box{.05f, .05f, .07f, .6f};
        constexpr Color pressed_label{.08f, .07f, .06f, 1};
        constexpr Color idle_cap{.4f, .4f, .43f, 1};
        constexpr float pressed_box_alpha = .85f;
        constexpr float pressed_cap_shade = .6f;
        const float opacity = prefs_.keys_opacity;
        const bool minimal = prefs_.keys_style == "minimal";
        auto pressed_color = prefs_.keys_pressed;
        KeyLook look;
        look.box = pressed ? Color{pressed_color[0], pressed_color[1], pressed_color[2], pressed_box_alpha * opacity}
                           : Color{idle_box[0], idle_box[1], idle_box[2], idle_box[3] * opacity};
        look.label = minimal   ? (pressed ? pressed_color : prefs_.keys_idle)
                     : pressed ? pressed_label
                               : prefs_.keys_idle;
        look.label[3] *= opacity;
        if (minimal) look.box[3] = 0;
        if (prefs_.keys_style == "keycaps") {
            Color cap = pressed ? Color{pressed_color[0] * pressed_cap_shade,
                                        pressed_color[1] * pressed_cap_shade,
                                        pressed_color[2] * pressed_cap_shade,
                                        opacity}
                                : Color{idle_cap[0], idle_cap[1], idle_cap[2], opacity};
            look.cap = cap;
        }
        return look;
    }

    void draw_key(float left, float top, float width, float height, std::string_view label, float size, bool pressed) {
        constexpr float cap_inset = 2;
        constexpr float cap_height = 2;
        const KeyLook look = key_look(pressed);
        if (look.box[3] > 0) rect(left, top, width, height, look.box);
        if (look.cap)
            rect(left + cap_inset, top + height - cap_height - 1, width - 2 * cap_inset, cap_height, *look.cap);
        const float label_top = top + (height - size * line_height_per_size) / 2;
        text(left + width / 2, label_top, label, size, look.label, true);
    }

    static constexpr float keys_row_height = 27;
    static constexpr float key_gap = 4;
    static constexpr float key_label_size = 14;

    float key_width(size_t i) const {
        constexpr float narrowest_key = 28;
        constexpr float label_padding = 10;
        const float label = text_width(key_text(i), key_label_size);
        return std::max(narrowest_key, label + label_padding);
    }

    float keys_row_width() const {
        float width = 0;
        for (size_t i = 0; i < key_bits.size(); ++i) {
            if (key_row_shown(i)) width += key_width(i) + key_gap;
        }
        return std::max(key_gap, width - key_gap);
    }

    // v0.5.1: one row of keys at the bottom left, W A S D then jump and duck, then the turn arrows.
    void draw_keys_row(float x, float y) {
        for (size_t i = 0; i < key_bits.size(); ++i) {
            if (!key_row_shown(i)) continue;
            const float width = key_width(i);
            draw_key(x, y, width, keys_row_height, key_text(i), key_label_size, key_pressed(i));
            x += width + key_gap;
        }
    }

    void draw_keys() {
        const auto [x, y] = place("keys", edge_margin, frame_height_ - keys_from_bottom);
        draw_keys_row(x, y);
        keys_edges_ = 0;
    }

    void flush() {
        if (!frame_open_) canvas_.flush();
    }
};
}  // namespace native
