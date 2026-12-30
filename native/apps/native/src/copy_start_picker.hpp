#pragma once
#include "hud_scoreboard.hpp"
#include "menu_content.hpp"
#include <array>
#include <optional>
#include <string_view>

namespace native {
class CopyStartPicker {
    static constexpr size_t page_size = 8, maximum_choices = 65;
    std::array<unsigned, maximum_choices> slots_{};
    std::array<HudLabel<128>, maximum_choices> names_;
    size_t count_ = 0, page_ = 0;
    bool open_ = false;

public:
    bool open() const { return open_; }

    void close() { open_ = false; }

    void show(const HudScoreboard &board) {
        count_ = 1;
        page_ = 0;
        names_[0].assign("World record");
        slots_[0] = 256;
        for (size_t i = 0; i < board.count && count_ < maximum_choices; ++i) {
            if (board.rows[i].you) continue;
            names_[count_].assign(board.rows[i].name);
            slots_[count_++] = board.rows[i].slot;
        }
        open_ = true;
    }

    struct Pick {
        bool handled = false, chosen = false;
        std::optional<unsigned> slot;
    };

    Pick key(std::string_view code, bool down, bool repeat) {
        if (!open_ || !down || repeat || code.size() != 6 || !code.starts_with("Digit")) return {};
        const auto digit = unsigned(code.back() - '0');
        Pick pick{true, false, {}};
        if (!digit)
            close();
        else if (digit == 9 && count_ > page_size)
            page_ = (page_ + 1) % ((count_ + page_size - 1) / page_size);
        else if (digit <= page_size && page_ * page_size + digit - 1 < count_) {
            const auto slot = slots_[page_ * page_size + digit - 1];
            pick.chosen = true;
            if (slot != 256) pick.slot = slot;
            close();
        }
        return pick;
    }

    void fill(MenuContent &content) const {
        content.begin(MenuContent::Kind::copy_start, unsigned(page_), "Copy start");
        for (size_t i = page_ * page_size; i < std::min(count_, (page_ + 1) * page_size); ++i)
            content.add(unsigned(i % page_size + 1), names_[i].view());
        if (count_ <= page_size) return;
        auto &more = content.add(9, "More");
        more.ink = MenuItem::Ink::quiet;
        more.detail.format("%zu/%zu", page_ + 1, (count_ + page_size - 1) / page_size);
    }
};
}  // namespace native
