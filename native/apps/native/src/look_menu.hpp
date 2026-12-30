#pragma once
// !bright's quick menu over the game (web look-menu.ts): this map's Brightness and Fullbright (map_look.hpp). A pick
// changes the map's own values and keeps the menu open on them; 0, Esc or a click elsewhere closes it. Changes come
// back as a settings patch, which the host saves and the menu's prefs then follow, as for its own changes.
#include "map_look.hpp"
#include "menu_content.hpp"
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cmath>
#include <optional>
#include <string>
#include <string_view>

namespace native {

class LookMenu {
public:
    enum Item : unsigned { darker = 1, brighter, fullbright, reset, everywhere };

    bool open() const { return open_; }

    const std::string &map() const { return map_; }

    // Opens for `map`; a second "!bright" closes it, as on the website. A name the setting can't keep opens nothing.
    void toggle(std::string_view map, const nlohmann::json &settings) {
        if (open_ || !valid_look_map_name(map)) {
            open_ = false;
            return;
        }
        map_ = std::string(map);
        open_ = true;
        refresh(settings);
    }

    void close() { open_ = false; }

    // The values it shows, read when the settings change (never per frame).
    void refresh(const nlohmann::json &settings) {
        if (!open_) return;
        const auto own = map_look_for(settings, map_);
        brightness_ = own.brightness.value_or(settings.value("graphicsBrightness", 1.));
        fullbright_ = own.fullbright.value_or(settings.value("graphicsFullbright", false));
        own_ = own.brightness || own.fullbright;
        brightness_label_.format("%d%%", int(std::lround(brightness_ * percent_per_unit)));
        footer_.assign(own_ ? "Set for " : "Changes here are for ");
        footer_.append(map_);
        footer_.append(" only.");
    }

    // A pick's settings patch; nothing for a row that is off ("Reset this map" while the map has nothing of its own).
    std::optional<nlohmann::json> pick(unsigned digit, const nlohmann::json &settings) const {
        if (!open_) return std::nullopt;
        if (digit == darker || digit == brighter)
            return brightness_patch(
                    brightness_ + (digit == darker ? -map_brightness_step : map_brightness_step), settings
            );
        if (digit == fullbright) return own_patch({std::nullopt, !fullbright_}, settings);
        if (!own_ || (digit != reset && digit != everywhere)) return std::nullopt;
        auto looks = current_looks(settings);
        looks.erase(map_);
        if (digit == reset) return nlohmann::json{{map_looks_key, looks}};
        // Use on all maps: this map's look becomes the global setting, and the map keeps nothing of its own.
        return nlohmann::json{
                {"graphicsBrightness", brightness_}, {"graphicsFullbright", fullbright_}, {map_looks_key, looks}
        };
    }

    std::optional<nlohmann::json> brightness_patch(double value, const nlohmann::json &settings) const {
        if (!open_) return std::nullopt;
        return own_patch({clamp_map_brightness(value), std::nullopt}, settings);
    }

    struct Key {
        bool handled = false;
        std::optional<nlohmann::json> patch;
    };

    // A digit while it is open: 1-5 pick, 0 closes. Other keys keep playing.
    Key key(std::string_view code, bool down, bool repeat, const nlohmann::json &settings) {
        if (!open_ || !down || repeat || code.size() != 6 || !code.starts_with("Digit")) return {};
        const unsigned digit = unsigned(code.back() - '0');
        if (digit == 0) {
            open_ = false;
            return {true, std::nullopt};
        }
        return {true, digit <= everywhere ? pick(digit, settings) : std::nullopt};
    }

    void fill(MenuContent &content) const {
        constexpr std::array<std::string_view, 5> labels = {
                "Darker", "Brighter", "Fullbright", "Reset this map", "Use on all maps"
        };
        content.begin(MenuContent::Kind::look, 0, "Brightness");
        content.wide = true;
        content.bar = float((brightness_ - map_brightness_min) / (map_brightness_max - map_brightness_min));
        content.bar_label = brightness_label_;
        for (unsigned digit = darker; digit <= everywhere; ++digit) {
            auto &item = content.add(digit, labels[digit - 1]);
            if (digit == fullbright) item.on = fullbright_;
            if (digit == everywhere) item.ink = MenuItem::Ink::quiet;
            if (!own_ && (digit == reset || digit == everywhere)) item.ink = MenuItem::Ink::off;
        }
        content.add_footer(footer_.view());
    }

    // The brightness at a click on the bar, like the website's slider; nothing off the bar.
    std::optional<double> bar_value(int width, int height, float percent, float x, float y) const {
        constexpr float reach = 9;
        if (!open_) return std::nullopt;
        const auto bar = menu_layout_of(*this, width, height, percent).bar;
        if (x < bar.x - reach || x > bar.right() + reach || std::abs(y - bar.y) > reach) return std::nullopt;
        const double share = std::clamp(double(x - bar.x) / bar.width, 0., 1.);
        const double value = map_brightness_min + share * (map_brightness_max - map_brightness_min);
        return std::round(value / map_brightness_step) * map_brightness_step;
    }

private:
    static constexpr double percent_per_unit = 100;

    bool open_ = false;
    std::string map_;
    double brightness_ = 1;
    bool fullbright_ = false;
    bool own_ = false;
    HudLabel<16> brightness_label_;
    HudLabel<128> footer_;

    nlohmann::json current_looks(const nlohmann::json &settings) const {
        const auto looks = settings.find(map_looks_key);
        return looks != settings.end() && looks->is_object() ? *looks : nlohmann::json::object();
    }

    // The map's own values with `change` written over them.
    nlohmann::json own_patch(MapLook change, const nlohmann::json &settings) const {
        auto looks = current_looks(settings);
        auto look = looks.contains(map_) ? read_map_look(looks.at(map_)) : MapLook{};
        if (change.brightness) look.brightness = change.brightness;
        if (change.fullbright) look.fullbright = change.fullbright;
        looks[map_] = map_look_json(look);
        return nlohmann::json{{map_looks_key, looks}};
    }
};

}  // namespace native
