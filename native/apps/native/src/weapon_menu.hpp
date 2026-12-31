#pragma once
#include "weapon_commands.hpp"
#include "menu_content.hpp"
#include <span>
#include <array>
#include <optional>
#include <string>

namespace native {
struct WeaponMenuContext {
    unsigned physics = 17;
    bool anyGun = false, replay = false, spectating = false, noclip = false;
};

struct WeaponMenuResult {
    bool handled = false;
    std::optional<uint32_t> weapon;
    std::string refusal;
};

struct WeaponMenuEntry {
    const char *label;
    uint32_t id;
};

class NativeWeaponMenu {
    int category = -1;
    size_t page = 0;
    static constexpr size_t page_size = 7;

    static const std::array<const char *, 7> &categories() {
        static const std::array<const char *, 7> names = {
                "Bunnyhop guns", "Pistols", "Shotguns", "SMGs", "Rifles", "Snipers", "Heavy"
        };
        return names;
    }

    std::span<const WeaponMenuEntry> entries() const {
        static constexpr WeaponMenuEntry bunny[] = {
                {"Cottontail / USP", 3},
                {"Thumper / Glock", 2},
                {"Jackrabbit / Five-Seven", 7},
                {"Seed Drill / P90", 14},
                {"Furrow / AK-47", 17},
                {"Broadfork / M3", 8},
                {"Hedgerow / XM1014", 9},
                {"Beanpole / AWP", 22},
                {"Knife", 1}
        };
        static constexpr WeaponMenuEntry pistols[] = {
                {"USP", 3},
                {"Glock", 2},
                {"P228", 4},
                {"Desert Eagle", 5},
                {"Dual Elites", 6},
                {"Five-Seven", 7},
                {"Knife", 1}
        };
        static constexpr WeaponMenuEntry shotguns[] = {{"M3", 8}, {"XM1014", 9}};
        static constexpr WeaponMenuEntry smgs[] = {
                {"MAC-10", 10}, {"TMP", 11}, {"MP5", 12}, {"UMP-45", 13}, {"P90", 14}
        };
        static constexpr WeaponMenuEntry rifles[] = {
                {"Galil", 15}, {"FAMAS", 16}, {"AK-47", 17}, {"M4A1", 18}, {"SG552", 19}, {"AUG", 20}
        };
        static constexpr WeaponMenuEntry snipers[] = {{"Scout", 21}, {"AWP", 22}, {"G3SG1", 23}, {"SG550", 24}};
        static constexpr WeaponMenuEntry heavy[] = {{"M249", 25}};
        switch (category) {
            case 0:
                return bunny;
            case 1:
                return pistols;
            case 2:
                return shotguns;
            case 3:
                return smgs;
            case 4:
                return rifles;
            case 5:
                return snipers;
            case 6:
                return heavy;
            default:
                return {};
        }
    }

public:
    bool open = false;

    void show() {
        open = true;
        category = -1;
        page = 0;
    }

    void toggle() {
        if (open)
            close();
        else
            show();
    }

    void close() {
        open = false;
        category = -1;
        page = 0;
    }

    // As refusal(), without its words: asked for every row while the menu is up.
    static bool allowed(uint32_t id, const WeaponMenuContext &context) {
        if (context.replay || context.spectating || context.noclip || context.physics < 7) return false;
        return context.anyGun || ranked_command_weapon(id);
    }

    static std::string refusal(uint32_t id, const WeaponMenuContext &context) {
        if (context.replay || context.spectating || context.noclip)
            return "Weapon commands are unavailable while watching or noclipping.";
        if (context.physics < 7) return "Weapon commands require physics v7 or later.";
        if (id < 1 || id > 25) return "Unknown weapon.";
        if (!context.anyGun && !ranked_command_weapon(id)) return "Ranked runs only allow the USP, Glock and knife.";
        return {};
    }

    void fill(MenuContent &content, const WeaponMenuContext &context) const {
        const auto kind = MenuContent::Kind::guns;
        if (category < 0) {
            content.begin(kind, 0, "Weapons");
            for (size_t i = 0; i < categories().size(); ++i)
                content.add(unsigned(i + 1), categories()[i]);
        } else {
            constexpr unsigned most_pages = 8;
            const auto list = entries();
            const size_t pages = (list.size() + page_size - 1) / page_size;
            content.begin(kind, 1 + unsigned(category) * most_pages + unsigned(page), categories()[size_t(category)]);
            for (size_t i = page * page_size; i < std::min(list.size(), (page + 1) * page_size); ++i) {
                auto &item = content.add(unsigned(i % page_size + 1), list[i].label);
                if (!allowed(list[i].id, context)) item.ink = MenuItem::Ink::off;
            }
            content.add(8, page ? "Previous page" : "Categories").ink = MenuItem::Ink::quiet;
            if (page + 1 < pages) {
                auto &more = content.add(9, "Next page");
                more.ink = MenuItem::Ink::quiet;
                more.detail.format("%zu/%zu", page + 2, pages);
            }
        }
        if (!context.anyGun) content.add_footer("Practice has every gun.");
    }

    WeaponMenuResult key(unsigned digit, const WeaponMenuContext &context) {
        if (!open || digit > 9) return {};
        WeaponMenuResult result;
        result.handled = true;
        if (digit == 0) {
            close();
            return result;
        }
        if (category < 0) {
            if (digit >= 1 && digit <= categories().size()) {
                category = int(digit - 1);
                page = 0;
            }
            return result;
        }
        const auto list = entries();
        if (digit == 8) {
            if (page)
                --page;
            else
                category = -1;
            return result;
        }
        if (digit == 9) {
            if ((page + 1) * page_size < list.size()) ++page;
            return result;
        }
        if (digit < 1 || digit > page_size) return result;
        const size_t index = page * page_size + digit - 1;
        if (index >= list.size()) return result;
        result.refusal = refusal(list[index].id, context);
        if (result.refusal.empty()) {
            result.weapon = list[index].id;
            close();
        }
        return result;
    }
};

class NativeTriggerMenu {
public:
    bool open = false;

    void toggle() { open = !open; }

    void close() { open = false; }

    std::optional<std::string_view> key(std::string_view code, bool down, bool repeat) {
        if (!open || !down || repeat) return std::nullopt;
        if (code == "Digit0") {
            close();
            return "";
        }
        if (code == "Digit1") return "showTriggers";
        if (code == "Digit2") return "showClips";
        return std::nullopt;
    }

    static void fill(MenuContent &content, bool triggers, bool clips) {
        content.begin(MenuContent::Kind::triggers, 0, "Triggers and clips");
        content.add(1, "Triggers", triggers ? "on" : "off");
        content.add(2, "Player clips", clips ? "on" : "off");
    }
};

}  // namespace native
