#pragma once
#include "ui_motion.hpp"
#include <algorithm>
#include <cstddef>
#include <cstdint>
#include <vector>

// Things in a list that come, go and change places: a new one fades in where it belongs, one that left fades out where
// it stood with its last contents, and the others glide to their new places. Memory is only taken when a list grows
// past its longest so far.
namespace native {

template <class Value>
class UiList {
public:
    struct Item {
        uint64_t key = 0;
        UiMotion place;
        UiFade presence;
        // What it showed last; the caller keeps it up to date while the item is listed.
        Value value{};
        bool listed = false;
        bool added = false;
    };

    // Seconds a new item takes to appear and one that left takes to go.
    struct Timing {
        float in = .16f;
        float out = .12f;
        UiSpring spring = ui_springs::glide;
    };

    explicit UiList(size_t expected = 16) { items_.reserve(expected); }

    // Every frame: begin_frame(), keep() for each thing that is there now, end_frame(), then draw the items.
    void begin_frame() {
        for (auto &item : items_)
            item.listed = false;
        cursor_ = 0;
    }

    // The item of this key, on its way to `place`. A new one starts there. The reference holds until the next keep().
    // One that has no room for the moment can be kept out of sight: item.presence.set(false).
    Item &keep(uint64_t key, float place, const UiMotionPreference &motion = {}) {
        Item *item = find(key);
        if (!item) {
            items_.emplace_back();
            item = &items_.back();
            item->key = key;
            item->place.jump(place);
            item->added = true;
            item->listed = true;
            item->presence.set(true);
            return *item;
        }
        item->added = false;
        item->listed = true;
        item->presence.set(true);
        motion.aim(item->place, place, timing_.spring);
        return *item;
    }

    void end_frame(float seconds) {
        for (auto &item : items_) {
            if (!item.listed) item.presence.set(false);
            item.place.step(seconds);
            item.presence.step(seconds, timing_.in, timing_.out);
        }
        std::erase_if(items_, [](const Item &item) { return !item.listed && item.presence.idle(); });
    }

    // Puts everything in its place at once: a list that only now came on screen has nothing to animate.
    void settle() {
        std::erase_if(items_, [](const Item &item) { return !item.listed; });
        for (auto &item : items_) {
            item.place.jump(item.place.target());
            item.presence.jump(item.presence.shown());
        }
    }

    void clear() { items_.clear(); }

    void set_timing(const Timing &timing) { timing_ = timing; }

    std::vector<Item> &items() { return items_; }

    const std::vector<Item> &items() const { return items_; }

    bool moving() const {
        return std::any_of(items_.begin(), items_.end(), [](const Item &item) {
            return item.place.moving() || !item.presence.idle();
        });
    }

private:
    std::vector<Item> items_;
    Timing timing_;
    // Where the last item was found: lists mostly come in the order they came before.
    size_t cursor_ = 0;

    Item *find(uint64_t key) {
        const size_t count = items_.size();
        for (size_t step = 0; step < count; ++step) {
            const size_t at = (cursor_ + step) % count;
            if (items_[at].key != key) continue;
            cursor_ = at + 1;
            return &items_[at];
        }
        return nullptr;
    }
};

}  // namespace native
