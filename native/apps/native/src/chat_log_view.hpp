#pragma once
#include "chat_links.hpp"
#include "graphemes.hpp"
#include "native_chat.hpp"
#include "panel_look.hpp"
#include "ui_list.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <string>
#include <string_view>
#include <utility>
#include <vector>

// The chat's lines, as on the website (net/hud.ts ChatBox, net.css .chat-line): plain text over the game while you
// play, on a panel while you type. A new line slides in from the left and the others glide up; a line whose time is up
// fades where it stands.
namespace native {

namespace chat_look {
constexpr UiLabel body{.size = 15, .weight = UiWeight::body, .shadow = .9f};
constexpr UiLabel strong{.size = 15, .shadow = .9f};
constexpr UiLabel rank{.size = 11.5f, .weight = UiWeight::display};
constexpr float row = 20.5f;
// Between two messages.
constexpr float gap = 4;
// From the log's edge to its text.
constexpr float side = 7;
constexpr float slide = 10;
constexpr float mark = 16;
constexpr float rank_height = 17;
constexpr float radius = 6;
constexpr float in_seconds = .16f;
constexpr float out_seconds = .5f;
// The panel behind the log comes and goes with the typing.
constexpr float open_seconds = .08f;
constexpr float close_seconds = .14f;
constexpr UiColor panel = {.039f, .047f, .063f, .68f};
constexpr UiColor record_band = {0, 0, 0, .35f};
constexpr UiSpring arrive{520, 28};
}  // namespace chat_look

class ChatLogView {
public:
    struct Frame {
        const std::vector<ChatLine> &lines;
        bool typing = false;
        // It wasn't on screen until now: nothing in it moves.
        bool stale = false;
        // The log's width, and the most rows of text it shows.
        float width = 0;
        float most_rows = 8;
    };

    explicit ChatLogView() { list_.set_timing({.in = chat_look::in_seconds, .out = chat_look::out_seconds}); }

    template <class Hud>
    void update(Hud &hud, const Frame &frame) {
        const float seconds = hud.frame_seconds();
        open_.set(frame.typing);
        if (frame.stale) open_.jump(frame.typing);
        open_.step(seconds, chat_look::open_seconds, chat_look::close_seconds);
        // Closing the chat takes the old lines away with its panel.
        const float out = !frame.typing && !open_.idle() ? chat_look::close_seconds : chat_look::out_seconds;
        list_.set_timing({.in = chat_look::in_seconds, .out = out});
        width_ = frame.width;
        most_ = frame.most_rows * (chat_look::row + chat_look::gap);
        take_lines(hud, frame);
        move(hud, seconds, frame.stale);
    }

    // Draws the log up from the origin, which is its bottom left corner.
    template <class Hud>
    void paint(Hud &hud, const PanelColors &colors, double now) const {
        const float shown = height_.value(), open = open_.progress();
        constexpr float above = 6, below = 2;
        if (open > 0 && shown > 0) {
            const UiRect panel{0, -shown - above, width_, shown + above + below};
            hud.overlay_shape({panel, faded(chat_look::panel, open), chat_look::radius});
        }
        // Lines slide in from outside the log's left edge; a log fuller than its rows fades out at the top.
        constexpr float top_fade = 12, overhang = chat_look::slide + 4;
        const float fade = height_.target() >= most_ ? top_fade : 0;
        // A new line rises from under the log, unless you type there.
        const float under = below + (1 - open) * chat_look::row;
        hud.overlay_clip({-overhang, -shown - above, width_ + 2 * overhang, shown + above + under}, fade);
        for (const auto &item : list_.items()) {
            const Message &message = item.value;
            if (!message.fits && item.presence.idle()) continue;
            // Only what still moves is off its place, so a line at rest sits on whole pixels.
            hud.overlay_push(
                    {.x = message.slide.value(),
                     .y = item.place.target() - item.place.value(),
                     .opacity = item.presence.progress()}
            );
            paint_message(hud, message, -item.place.target() - message.height, colors, now);
            hud.overlay_pop();
        }
        hud.overlay_unclip();
    }

    // Forgets its lines: another chat takes its place.
    void clear() {
        list_.clear();
        newest_ = 0;
    }

    // How tall the log is once everything has arrived.
    float height() const { return height_.target(); }

    float shown_height() const { return height_.value(); }

    // How far the longest line goes from the log's left edge.
    float text_width() const { return text_width_; }

    // Calls `visit(box, target, sequence)` for each link and each name with a profile, where it stands once its line
    // has arrived.
    template <class Visit>
    void each_link(const Visit &visit) const {
        for (const auto &item : list_.items()) {
            const Message &message = item.value;
            if (!item.listed || !message.fits) continue;
            const float top = -item.place.target() - message.height;
            for (const Piece &piece : message.pieces) {
                if (piece.link < 0) continue;
                const float row_top = top + float(piece.row) * chat_look::row;
                const UiRect box{chat_look::side + piece.x, row_top, piece.width, chat_look::row};
                visit(box, message.links[size_t(piece.link)].target, item.key);
            }
        }
    }

private:
    enum class Part : uint8_t { text, name, rank, flag, marks, underline };

    // Bytes `begin` to `end` of a message's text; the profile behind a name has none.
    struct Link {
        size_t begin;
        size_t end;
        ChatTarget target;
    };

    // Something on one row of a message; text is `length` bytes of it from `begin`.
    struct Piece {
        Part part;
        uint16_t row;
        float x;
        float width;
        uint32_t begin = 0;
        uint32_t length = 0;
        int link = -1;
    };

    struct Message {
        std::string name;
        std::string rank;
        std::string country;
        // It starts with the colon after a name and the lead-in of its kind, `lead` bytes.
        std::string text;
        size_t lead = 0;
        NameAppearance look;
        UiColor rank_color{};
        UiColor color{};
        // An ordinary line takes the theme's text colour.
        bool plain = true;
        // There is room for it in the log.
        bool fits = true;
        // A record: heavier, on a band with its colour at the edge.
        bool record = false;
        std::vector<Piece> pieces;
        std::vector<Link> links;
        int profile = -1;
        float height = 0;
        float right = 0;
        float laid_width = -1;
        float laid_pixel = 0;
        // Where it was headed the last time.
        float stood = 0;
        UiMotion slide;
    };

    UiList<Message> list_{32};
    UiMotion height_;
    UiFade open_;
    float width_ = 0;
    // The most of it that is shown.
    float most_ = 0;
    float text_width_ = 0;
    // The newest line there ever was, and the one at the bottom of the log.
    uint64_t newest_ = 0;
    uint64_t lowest_ = 0;

    static Message read(const ChatLine &line) {
        const auto &decoration = line.decoration;
        const auto kind = chat_kind_style(line.kind, decoration.tone);
        Message message;
        message.name = line.name;
        message.rank = decoration.rank;
        message.country = decoration.country;
        message.look = decoration.appearance;
        message.color = kind.color;
        message.plain = kind.color == chat_kind_style("", "").color;
        message.record = line.kind == "announce";
        message.rank_color = name_color(decoration.rank_color, PanelColors{}.dim);
        if (const auto target = line.name.empty() ? std::nullopt : chat_profile_target(decoration.profile)) {
            message.profile = 0;
            message.links.push_back({0, 0, *target});
        }
        message.text = line.name.empty() ? std::string() : ": ";
        message.text += kind.prefix;
        const size_t lead = message.lead = message.text.size();
        message.text += line.text;
        for (const auto &link : chat_links(line.text))
            message.links.push_back({lead + link.begin, lead + link.end, link.target});
        return message;
    }

    template <class Hud>
    void take_lines(Hud &hud, const Frame &frame) {
        const float pixel = hud.overlay_pixel();
        const uint64_t newest_before = newest_;
        float place = 0, shifted = 0;
        text_width_ = 0;
        list_.begin_frame();
        for (size_t i = frame.lines.size(); i-- > 0;) {
            const ChatLine &line = frame.lines[i];
            auto &item = list_.keep(line.sequence, place, hud.motion());
            Message &message = item.value;
            if (item.added) message = read(line);
            if (message.laid_width != frame.width || message.laid_pixel != pixel) {
                lay_out(hud, message, frame.width - 2 * chat_look::side);
                message.laid_width = frame.width;
                message.laid_pixel = pixel;
            }
            // Messages are shown whole; only one taller than the log by itself is cut.
            message.fits = place == 0 || place + message.height <= most_;
            if (!message.fits) {
                item.presence.set(false);
                break;
            }
            newest_ = std::max(newest_, line.sequence);
            if (!item.added && message.stood != place) shifted = place - message.stood;
            message.stood = place;
            place += message.height + chat_look::gap;
            text_width_ = std::max(text_width_, message.right + 2 * chat_look::side);
        }
        hud.motion().aim(height_, std::min(place, most_), ui_springs::glide);
        const uint64_t lowest = frame.lines.empty() ? 0 : frame.lines.back().sequence;
        // A line that runs out leaves the others' order as it is; a new one or a turn of the wheel moves the log.
        if (std::exchange(lowest_, lowest) == lowest) shifted = 0;
        if (!hud.motion().reduced) let_in(shifted, newest_before);
    }

    // The log moves as one: what comes into view and what goes out of it move with the others. A new line also slides
    // in from the left.
    void let_in(float shifted, uint64_t newest_before) {
        for (auto &item : list_.items()) {
            if (item.added)
                item.place.shift(-shifted);
            else if (!item.listed && shifted != 0)
                item.place.aim(item.place.target() + shifted, ui_springs::glide);
            if (!item.added || item.key <= newest_before) continue;
            item.value.slide.jump(-chat_look::slide);
            item.value.slide.aim(0, chat_look::arrive);
        }
    }

    template <class Hud>
    void move(Hud &hud, float seconds, bool stale) {
        if (stale) {
            list_.settle();
            height_.jump(height_.target());
        }
        list_.end_frame(seconds);
        height_.step(seconds);
        for (auto &item : list_.items()) {
            if (stale || hud.motion().reduced) item.value.slide.jump(0);
            item.value.slide.step(seconds);
        }
    }

    // Letters that can't start or end a row are kept with their word; Chinese and Japanese break anywhere.
    static bool breaks_before(std::string_view text, size_t at) {
        const auto lead = [&](size_t byte) {
            while (byte > 0 && (uint8_t(text[byte]) & 0xc0) == 0x80)
                --byte;
            return uint8_t(text[byte]);
        };
        const auto stands_alone = [](uint8_t byte) {
            return byte >= 0xe3 && byte <= 0xed;
        };
        if ((uint8_t(text[at]) & 0xc0) == 0x80 || text[at] == ' ') return false;
        return text[at - 1] == ' ' || stands_alone(uint8_t(text[at])) || stands_alone(lead(at - 1));
    }

    static std::string_view trimmed(std::string_view row) { return row.substr(0, row.find_last_not_of(' ') + 1); }

    // How many bytes of `text` go on a row with this much room; none when they had better start the next one.
    template <class Hud>
    static size_t row_end(Hud &hud, std::string_view text, float room, bool started, const UiLabel &label) {
        const auto fits = [&](size_t bytes) {
            return hud.overlay_label_width(trimmed(text.substr(0, bytes)), label) <= room;
        };
        if (fits(text.size())) return text.size();
        size_t best = 0;
        for (size_t at = 1; at < text.size(); ++at) {
            if (!breaks_before(text, at)) continue;
            if (!fits(at)) break;
            best = at;
        }
        if (best || started) return best;
        // One word wider than the log.
        const auto bounds = grapheme_boundaries(text);
        size_t low = 1, high = bounds.size() - 1;
        while (low < high) {
            const size_t middle = (low + high + 1) / 2;
            if (fits(bounds[middle]))
                low = middle;
            else
                high = middle - 1;
        }
        return bounds[low];
    }

    static const UiLabel &label_of(const Message &message) {
        return message.record ? chat_look::strong : chat_look::body;
    }

    template <class Hud>
    static void lay_out(Hud &hud, Message &message, float width) {
        message.pieces.clear();
        float x = lay_out_name(hud, message);
        const std::string_view text = message.text;
        uint16_t row = 0;
        for (size_t at = 0; at < text.size();) {
            const size_t taken = row_end(hud, text.substr(at), width - x, x > 0, label_of(message));
            if (taken) add_row(hud, message, trimmed(text.substr(at, taken)), at, row, x);
            at += taken;
            if (at >= text.size()) break;
            ++row;
            x = 0;
        }
        message.height = float(row + 1) * chat_look::row;
        message.right = 0;
        for (const Piece &piece : message.pieces)
            message.right = std::max(message.right, piece.x + piece.width);
    }

    // Rank, flag, name and marks; returns where the text starts.
    template <class Hud>
    static float lay_out_name(Hud &hud, Message &message) {
        constexpr float space = 5, flag_shape = 22.f / 18, before_marks = 3;
        float x = 0;
        const auto add = [&](Part part, float width, float after) {
            message.pieces.push_back({part, 0, x, width});
            x += width + after;
        };
        if (!message.rank.empty()) add(Part::rank, RankTag{message.rank, chat_look::rank}.width(hud), space);
        if (!message.country.empty()) add(Part::flag, chat_look::mark * flag_shape, space);
        if (message.name.empty()) return x;
        add(Part::name, hud.overlay_name_width(message.name, chat_look::strong.size, message.look), 0);
        message.pieces.back().link = message.profile;
        if (const size_t marks = name_badge_count(message.look)) {
            x += before_marks;
            add(Part::marks, float(marks) * chat_look::mark, 0);
        }
        return x;
    }

    // One row of the text from byte `begin`, cut where links start and end so each has its colour.
    template <class Hud>
    static void add_row(Hud &hud, Message &message, std::string_view row_text, size_t begin, uint16_t row, float x) {
        const UiLabel &label = label_of(message);
        const size_t end = begin + row_text.size();
        const auto width_to = [&](size_t byte) {
            return hud.overlay_label_width(row_text.substr(0, byte - begin), label);
        };
        const auto add = [&](size_t from, size_t to, int link) {
            if (from >= to) return;
            const float left = width_to(from);
            message.pieces.push_back(
                    {Part::text, row, x + left, width_to(to) - left, uint32_t(from), uint32_t(to - from), link}
            );
        };
        const bool whole = hud.overlay_reorders(row_text);
        // The colon stays beside the name, whichever way the words after it run.
        if (whole && begin < message.lead) {
            add(begin, message.lead, -1);
            const size_t lead = message.lead - begin;
            add_row(hud, message, row_text.substr(lead), message.lead, row, x + width_to(message.lead));
            return;
        }
        size_t at = begin;
        for (size_t link = 0; link < message.links.size(); ++link) {
            const size_t from = std::clamp(message.links[link].begin, at, end);
            const size_t to = std::clamp(message.links[link].end, from, end);
            if (whole) {
                underline(hud, message, row_text, {from - begin, to - begin}, int(link), row, x);
            } else {
                add(at, from, -1);
                add(from, to, int(link));
                at = to;
            }
        }
        add(at, end, -1);
    }

    // Text that runs from right to left can't be cut without changing its order: a link in it is only underlined.
    template <class Hud>
    static void underline(
            Hud &hud,
            Message &message,
            std::string_view row_text,
            std::pair<size_t, size_t> bytes,
            int link,
            uint16_t row,
            float x
    ) {
        for (const auto &range : hud.overlay_ranges(row_text, label_of(message), bytes.first, bytes.second))
            message.pieces.push_back({Part::underline, row, x + range.x, range.width, 0, 0, link});
    }

    template <class Hud>
    static void paint_message(Hud &hud, const Message &message, float top, const PanelColors &colors, double now) {
        if (message.record) {
            constexpr float bar = 2, band_radius = 4;
            const UiRect band{
                    0, top - chat_look::gap / 2, message.right + 2 * chat_look::side, message.height + chat_look::gap
            };
            hud.overlay_shape({band, chat_look::record_band, band_radius});
            hud.overlay_shape({{0, band.y, bar, band.height}, message.color, 1});
        }
        for (const Piece &piece : message.pieces)
            paint_piece(hud, message, piece, top + float(piece.row) * chat_look::row, colors, now);
    }

    template <class Hud>
    static void paint_piece(
            Hud &hud, const Message &message, const Piece &piece, float row_top, const PanelColors &colors, double now
    ) {
        const float x = chat_look::side + piece.x, middle = row_top + chat_look::row / 2;
        const float baseline = middle + hud.overlay_cap(chat_look::body.size) / 2;
        const float mark_top = middle - chat_look::mark / 2;
        const UiRect line{x, baseline + 2, piece.width, 1};
        switch (piece.part) {
            case Part::rank:
                RankTag{message.rank, chat_look::rank}.draw(
                        hud, x, middle, piece.width, chat_look::rank_height, message.rank_color
                );
                break;
            case Part::flag:
                hud.overlay_flag(x, mark_top, message.country, chat_look::mark);
                break;
            case Part::name: {
                constexpr float size = chat_look::strong.size;
                hud.overlay_bare_name(x, baseline - hud.overlay_baseline(size), message.name, size, message.look, now);
                break;
            }
            case Part::marks:
                hud.overlay_badges(x, mark_top, message.look, now, chat_look::mark);
                break;
            case Part::text: {
                const auto text = std::string_view(message.text).substr(piece.begin, piece.length);
                const UiColor ink = piece.link >= 0 ? colors.accent : message.plain ? colors.text : message.color;
                hud.overlay_label(x, baseline, text, label_of(message), ink);
                if (piece.link >= 0) hud.overlay_shape({line, ink});
                break;
            }
            case Part::underline:
                hud.overlay_shape({line, colors.accent});
                break;
        }
    }
};

}  // namespace native
