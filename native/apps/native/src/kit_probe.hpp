#pragma once
#include "hud_text.hpp"
#include "hud_theme.hpp"
#include "medal_picture.hpp"
#include "name_tags.hpp"
#include "text_raster.hpp"
#include "ui_motion.hpp"
#include "ui_number.hpp"
#include "ui_types.hpp"
#include <cassert>
#include <cmath>
#include <optional>
#include <string_view>
#include <vector>

// For tests: stands in for the HUD and writes down what a panel draws on the interface kit (hud.hpp overlay_*). It
// takes no memory while a panel draws, so a test can count the panel's own allocations.
namespace native {

struct KitProbe {
    struct Label {
        HudLabel<512> text;
        // Where it lands on the screen, in HUD units, and how opaque its pose is.
        float x = 0;
        float y = 0;
        float opacity = 1;
        float size = 0;
        UiColor color{};
    };

    struct Gradient {
        UiRect box;
        UiColor color;
    };

    // A medal, an outline or a crown, where it lands on the screen.
    struct Picture {
        MedalPicture medal = MedalPicture::bronze;
        float x = 0;
        float y = 0;
        float width = 0;
        float opacity = 1;
    };

    // On the heap: several probes share one test function, and Windows gives the main thread a 1 MB stack.
    std::vector<Label> labels = std::vector<Label>(2048);
    std::vector<Gradient> gradients = std::vector<Gradient>(64);
    size_t texts = 0;
    size_t washes = 0;
    size_t shapes = 0;
    size_t flags = 0;
    size_t names = 0;
    size_t avatars = 0;
    size_t frames = 0;
    size_t shards = 0;
    size_t rings = 0;
    size_t lights = 0;
    float dim = 0;
    std::array<Picture, 16> pictures{};
    size_t picture_count = 0;
    float step_seconds = 0;
    UiMotionPreference preference;
    HudTheme probe_theme;
    // Pictures it says are there.
    uint64_t known_picture = 0;

    void clear() {
        texts = washes = shapes = flags = names = avatars = frames = 0;
        shards = rings = lights = picture_count = 0;
        dim = 0;
    }

    // The largest picture of `medal` that can be seen.
    const Picture *picture(MedalPicture medal) const {
        const Picture *found = nullptr;
        for (size_t i = 0; i < picture_count; ++i)
            if (pictures[i].medal == medal && (!found || pictures[i].width > found->width)) found = &pictures[i];
        return found;
    }

    const Label *find(std::string_view value) const {
        for (size_t i = 0; i < texts; ++i)
            if (labels[i].text.view().find(value) != std::string_view::npos) return &labels[i];
        return nullptr;
    }

    bool has(std::string_view value) const { return find(value) != nullptr; }

    void note(float x, float y, std::string_view text, float size, const UiColor &color) {
        assert(std::isfinite(x) && std::isfinite(y));
        if (texts == labels.size()) return;
        auto &label = labels[texts++];
        label.text.assign(text);
        label.x = pose_.x + x * pose_.scale;
        label.y = pose_.y + y * pose_.scale;
        label.opacity = pose_.opacity;
        label.size = size * pose_.scale;
        label.color = color;
    }

    const HudTheme &theme() const { return probe_theme; }

    SemanticPalette semantic_colors() const {
        auto palette = semantic_palette("default");
        probe_theme.apply(palette);
        return palette;
    }

    float frame_seconds() const { return step_seconds; }

    const UiMotionPreference &motion() const { return preference; }

    void overlay_begin(int, int, float) {
        ++frames;
        depth_ = 0;
        pose_ = {};
    }

    void overlay_end(int, int) { assert(depth_ == 0); }

    void overlay_fade(float) {}

    void overlay_push(const UiPose &pose) {
        assert(depth_ < poses_.size() && std::isfinite(pose.x) && std::isfinite(pose.y));
        poses_[depth_++] = pose_;
        UiPose next;
        next.scale = pose_.scale * pose.scale;
        next.x = pose_.x + pose_.scale * (pose.pivot_x * (1 - pose.scale) + pose.x);
        next.y = pose_.y + pose_.scale * (pose.pivot_y * (1 - pose.scale) + pose.y);
        next.opacity = pose_.opacity * pose.opacity;
        pose_ = next;
    }

    void overlay_pop() {
        assert(depth_ > 0);
        pose_ = poses_[--depth_];
    }

    struct ElementFrame {
        float left = 0;
        float top = 0;
        float scale = 1;
        float opacity = 1;
    };

    void overlay_frame(const ElementFrame &frame) {
        overlay_push({.scale = frame.scale, .x = frame.left, .y = frame.top, .opacity = frame.opacity});
    }

    void overlay_unframe() { overlay_pop(); }

    std::optional<std::array<float, 3>> voice_list_place(float x, float y) const {
        return voice_place.value_or(std::array<float, 3>{x, y, 1});
    }

    // Where the player put the voice list, if they moved it.
    std::optional<std::array<float, 3>> voice_place;

    void overlay_clip(const UiRect &box, float = 0, float = 0) { assert(box.width >= 0 && std::isfinite(box.height)); }

    void overlay_unclip() {}

    void overlay_shape(const UiShape &shape) {
        assert(std::isfinite(shape.box.x) && std::isfinite(shape.box.y) && shape.box.width >= 0);
        ++shapes;
    }

    void overlay_gradient(const UiRect &box, const std::array<UiColor, 4> &colors, float = 0) {
        if (washes < gradients.size()) gradients[washes++] = {box, colors[0]};
    }

    void overlay_band(const UiRect &box, const UiColor &color, float) {
        if (washes < gradients.size()) gradients[washes++] = {box, color};
    }

    void overlay_shadow(const UiRect &, float, const UiShadow &) {}

    float overlay_label(float x, float baseline, std::string_view text, const UiLabel &label, const UiColor &color) {
        const float width = overlay_label_width(text, label);
        note(x - (label.align == UiAlign::right ? width : 0), baseline, text, label.size, color);
        return width;
    }

    float overlay_label_width(std::string_view text, const UiLabel &label) const {
        return float(text.size()) * label.size * .58f;
    }

    float
    overlay_number(float x, float baseline, const UiRollingNumber &number, const UiLabel &label, const UiColor &color) {
        return overlay_label(x, baseline, number.value(), label, color);
    }

    static bool overlay_reorders(std::string_view text) { return text.find("\xd8") != std::string_view::npos; }

    std::vector<TextCaret> overlay_carets(const std::string &text, const UiLabel &label) const {
        std::vector<TextCaret> carets;
        for (size_t byte = 0; byte <= text.size(); ++byte)
            carets.push_back({byte, overlay_label_width(std::string_view(text).substr(0, byte), label), false});
        return carets;
    }

    std::vector<TextRangeBox>
    overlay_ranges(std::string_view text, const UiLabel &label, size_t begin, size_t end) const {
        if (begin >= end) return {};
        const float left = overlay_label_width(text.substr(0, begin), label);
        return {{left, overlay_label_width(text.substr(0, end), label) - left}};
    }

    float overlay_pixel() const { return 1; }

    static float overlay_whole(float length) { return std::round(length); }

    float overlay_cap(float size) const { return size * .7f; }

    float overlay_baseline(float size) const { return size * 1.05f; }

    bool overlay_picture(const UiRect &, uint64_t key, float) {
        ++avatars;
        return key && key == known_picture;
    }

    uint64_t own_avatar() const { return 0; }

    float overlay_name_width(std::string_view text, float size, const NameAppearance &) const {
        return float(text.size()) * size * .58f;
    }

    void overlay_bare_name(float x, float y, std::string_view text, float size, const NameAppearance &look, double) {
        ++names;
        note(x, y + overlay_baseline(size), text, size, look.color);
    }

    void overlay_badges(float, float, const NameAppearance &, double, float = 18) {}

    void overlay_flag(float, float, std::string_view, float = 18) { ++flags; }

    void overlay_medal(const UiRect &box, MedalPicture medal, float radians = 0, float opacity = 1) {
        assert(std::isfinite(box.x) && std::isfinite(box.y) && box.width > 0 && std::isfinite(radians));
        if (opacity <= 0 || picture_count == pictures.size()) return;
        pictures[picture_count++] = {
                medal,
                pose_.x + box.x * pose_.scale,
                pose_.y + box.y * pose_.scale,
                box.width * pose_.scale,
                opacity * pose_.opacity
        };
    }

    void overlay_shard(float x, float y, float length, float, float, const UiColor &color) {
        assert(std::isfinite(x) && std::isfinite(y) && length > 0);
        if (color[3] > 0) ++shards;
    }

    void overlay_glow(const UiRect &, const UiColor &middle, const UiColor &, float) {
        if (middle[3] > 0) ++lights;
    }

    void overlay_rays(const UiRect &, float, float, float, const UiColor &color) {
        if (color[3] > 0) ++lights;
    }

    void overlay_ring(float, float, float radius, float, const UiColor &color) {
        assert(radius > 0);
        if (color[3] > 0) ++rings;
    }

    void overlay_arc(float, float, float radius, float, float, float, const UiColor &) {
        assert(radius > 0);
        ++shapes;
    }

    void overlay_dim(const UiColor &color) { dim = std::max(dim, color[3]); }

    template <class Ink>
    float overlay_inked(float x, float baseline, std::string_view text, const UiLabel &label, const Ink &ink) {
        return overlay_label(x, baseline, text, label, ink(.5f));
    }

private:
    std::array<UiPose, 16> poses_{};
    size_t depth_ = 0;
    UiPose pose_;
};

}  // namespace native
