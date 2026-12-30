#pragma once
#include "medal_plan.hpp"
#include <cstdint>

namespace native {

// The drawings of the medal sheet (medal_sheet.hpp), in the order of its cells.
enum class MedalPicture : uint8_t { bronze, silver, gold, diamond, outline, crown };

// A medal's carrot, or the outline of one still to earn.
constexpr MedalPicture medal_picture(Medal medal) {
    return medal == Medal::none ? MedalPicture::outline : MedalPicture(medal_index(medal));
}

}  // namespace native
