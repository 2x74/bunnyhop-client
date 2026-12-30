#include "weapon_menu.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <set>

namespace {

native::MenuContent shown(const native::NativeWeaponMenu &menu, const native::WeaponMenuContext &context) {
    native::MenuContent content;
    menu.fill(content, context);
    return content;
}

}  // namespace

int main() {
    native::NativeWeaponMenu menu;
    native::WeaponMenuContext ranked, practice;
    practice.anyGun = true;
    menu.show();
    assert(shown(menu, ranked).count == 7 && shown(menu, ranked).footer_lines == 1);
    assert(shown(menu, practice).footer_lines == 0);
    menu.key(1, ranked);
    {
        const auto guns = shown(menu, ranked);
        assert(guns.title.view() == "Bunnyhop guns" && guns.items[0].label.view() == "Cottontail / USP");
        // The Glock and the USP are ranked guns; the other five are there, but off.
        assert(guns.items[1].ink == native::MenuItem::Ink::plain && guns.items[2].ink == native::MenuItem::Ink::off);
        assert(guns.count == 9 && guns.items[8].digit == 9 && guns.items[8].detail.view() == "2/2");
    }
    assert(menu.key(3, ranked).refusal.find("Ranked") != std::string::npos && menu.open);
    assert(menu.key(1, ranked).weapon == 3 && !menu.open);
    menu.show();
    menu.key(1, practice);
    menu.key(9, practice);
    assert(shown(menu, practice).items[0].label.view() == "Beanpole / AWP");
    assert(shown(menu, practice).items[2].label.view() == "Previous page");
    assert(menu.key(1, practice).weapon == 22);
    menu.show();
    menu.key(1, ranked);
    menu.key(9, ranked);
    assert(menu.key(2, ranked).weapon == 1);
    // Every shared core weapon is reachable from a category.
    std::set<unsigned> reached;
    for (unsigned category = 1; category <= 7; ++category)
        for (unsigned page = 0; page < 2; ++page)
            for (unsigned digit = 1; digit <= 7; ++digit) {
                menu.show();
                menu.key(category, practice);
                if (page) menu.key(9, practice);
                const auto selected = menu.key(digit, practice);
                if (selected.weapon) reached.insert(*selected.weapon);
            }
    assert(reached.size() == 25 && *reached.begin() == 1 && *reached.rbegin() == 25);
    for (const auto &context :
         {native::WeaponMenuContext{6, true},
          native::WeaponMenuContext{17, true, true},
          native::WeaponMenuContext{17, true, false, true},
          native::WeaponMenuContext{17, true, false, false, true}}) {
        menu.show();
        menu.key(2, context);
        assert(!menu.key(1, context).refusal.empty() && menu.open);
    }
    menu.key(8, practice);
    assert(shown(menu, practice).title.view() == "Weapons");
    menu.key(0, practice);
    assert(!menu.open && !menu.key(1, practice).handled);
}
