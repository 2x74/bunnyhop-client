# Changelog

## v0.9.12 — Native

Matches website v0.1.2. Update from Settings → Updates: press Update, then Restart.

**The new look of the game screen**

- New scoreboard: player pictures, rows that glide when places change, and it opens the moment you press Tab. All 64
  players of a big room fit.
- The finish card is new and the same as on the website. Your medal lands on it with its own sound, and it says how
  far the next one is. A world record puts a crown on it.
- Titles, levels, achievements and new items come up one at a time in the corner after a run. Put an item on right
  there with its key.
- The HUD, chat and menus use the website's font.
- Chat lines slide in and push the others up. Long messages wrap properly, and right-to-left languages read in their
  own order.
- Votes, the weapon menu and the other numbered menus share one panel. Vote counts roll, and 0 hides a vote. The
  number pad works too.
- Notices no longer pile up. A checkpoint or a change of view is one quiet line.
- Races count down, place you and show the standings like on the website. A new record in your room gets a banner of
  its own.
- The voice list shows who is talking, with their picture.
- The Esc menu is up to date sooner after you press the key.

**Two new styles**

- Slow-Mo: the whole game runs at half speed, your mouse doesn't.
- TAS: Normal's physics with tools. Hold jump, look where you want to go, and the game strafes for you. Pause, go one
  tick at a time, hold V to rewind, or slow the game down to a tenth.
- Both have their own boards and replays, and both are for fun: no points, no achievements. Other players in them move
  at their real speed, and you see TAS players pause and rewind.
- Every style gives XP now: 20% of the usual in Auto-strafe, Low Gravity, Segmented, Infinite and Slow-Mo, 10% in TAS.

**From website v0.1.2**

- Map medals: Bronze, Silver, Gold and Diamond on every map, in every list of runs, on profiles and in Stats, with
  achievements for collecting them.
- Likes on runs and maps, where to gain points, all your times on a map, and the new leaderboards under Stats.
- The new camos, knife finishes, gloves, charms, chain and bunny colour, on you, on other players and in replays.
- Maps where you collect things to open a door now count them on screen.
- Jumps and landings sound the way they used to, and menu sounds are quieter.

**Phone players and rooms**

- Phone players in your room are shown as phone players, and Mobile has its boards and replays here too.
- Restarting after you watched a replay of another map takes you back to your room's map. Thanks to PewPewPwnLazer for
  the report.
- Join a private lobby by pasting its link in the menu or in chat. Thanks to PewPewPwnLazer for the suggestion.

**Speed**

- The game draws less while its window is out of sight.
- Maps with switching lights, like bhop_asylum, no longer stutter when the lights change.
- If a run stutters, the game's log now says what its slowest frame was busy with: Settings → Game data → Open log
  folder.

## v0.9.11 — Native

Matches website v0.1.0. Update from Settings → Updates: press Update, then Restart.

- Physics 32, as on the website: bhop_pym works again, bonus included. The start no longer sends you back and stage 4's
  checkpoint counts. Thanks to GothQueen and PewPewPwnLazer for the reports. Replays made on the website since its
  update play again. bhop_drop restarts you at the start of the map.
- The new look: logo, font, home, loading screen and pause menu, as on the website. The pause menu has a This map tab
  with the fastest runs, your place, maps to play next and how to play each style.
- The finish card shows what the run earned: map and overall place, rank titles, levels, achievements and items. Press E
  to put a new item on and Enter to go to the next map.
- Items: Accessories have their own slot (Cottontail, Relay, One Row a Map, Odd Sock and Bunny Slippers), with five new
  back items, four new knives and the new hats, finishes and charms. They show on you, on other players and in replays.
  Relay's cuffs show on your own sleeves in first person.
- Your hands, knife and gun move with each jump, landing and strafe. Every knife has small idle movements of its own and
  the Bunnyfly has a new draw. Bunnies tuck, land and lean through a hop, and close their hand round the knife.
- New game sounds. Settings → Audio → Game sounds brings the old ones back. A sound tells you whether you're ahead of
  or behind your best at a split, and Speed notes, off by default, plays a soft note for every 100 u/s.
- A run that couldn't be sent is kept when you close the game and sent the next time you play. It's also tried for
  longer, and leaving while a run is still uploading asks first.
- Choose the maps behind the main menu in Settings → Graphics → Main menu maps.
- Each style can have its own sensitivity. Thanks to PewPewPwnLazer for the idea.
- New settings: ping on the HUD, practice keys on screen, join and leave messages, how long chat stays, and mute when
  another window is in front.
- Fixed: Main menu and Exit game were cut off in the pause menu on some screens, the main menu could stay dark until its
  map had loaded, finishes were stretched on the Cleaver, and charms went through the hand.
- The Daily Challenge page and the 2026 recap open on the website.

## v0.9.10 — Native

Matches website v0.0.46. Update from Settings → Updates: press Update, then Restart.

- Physics 31, as on the website: teleports on bhop_edge_re, bhop_cluster_fix, bhop_peachrace, bhop_boxes_snowy and
  bhop_doms go to their real destination, bhop_floccidrift's booster lifts you again and the door after the purple
  stage on bhop_eosin opens. bhop_grid_tf2 and bhop_oldhoppers2 run with their 10000 u/s speed cap, and
  bhop_enlightened's gate opens once you collect all 11 checkpoints. Thanks to PewPewPwnLazer, oath and Wheat for the
  reports.
- Stages: !stages lists a map's stages with your PB's time at each, and !s 3 (or !stage 3) takes you to one as
  practice.
- Long runs are protected: past Settings → Protect runs longer than (5 minutes by default) the style key, practice,
  noclip and checkpoint teleports need the same hold as restart, typed commands want typing again and the pause menu
  asks first. Thanks to PewPewPwnLazer and Экролин for the reports.
- The noclip key no longer ends a timed run. During a run it works with the !cp menu open, as on the website. Thanks
  to PewPewPwnLazer and Экролин for the reports.
- Checkpoints are kept across maps, rooms, races and restarts, as on the website. Practice → Keep checkpoints or
  `cl_cp_keep 0` turns it off.
- Practice runs that load checkpoints can go to the Segmented board: finish one and type !submitseg.
- The end card shows how far a PB moved you up the board: Rank #16 → #3. In a server, the line that announces your run
  shows it too. Thanks to sdot for the suggestion.
- A Hide above speed for the strafe trainer and the JHUD: they hide while you're faster and come back when you slow
  down. !jhud speeds lists the speed each JHUD colour starts at. Thanks to Экролин for the suggestions.
- The menu FPS limit takes any number from 10 to 1000.
- Runs under 0.1 seconds no longer count. The end card says they're too short instead of sending them.
- Players practising in slow motion in a server show it on their name: "practice · 0.5x". Thanks to hena for the
  suggestion.
- Ghosts and replays recorded before a map was updated play again. They're checked against the new version and only
  hidden if they no longer match, as on the website.
- The solo Tab board shows the map's tier instead of T?.
- Your 2026 recap opens on the website from your profile.
- Updates log each step with a time, so a stuck Restart to update can be traced. Thanks to ThrowTop for the report.

## v0.9.9 — Native

Matches website v0.0.45. Update from Settings → Updates: press Update, then Restart.

- Ghosts and other players cost much less: with the default PB and WR ghosts a frame is about a third shorter, and a
  full server no longer drags the frame rate down.
- Maps with switching lights no longer stutter (bhop_asylum, kz_bhop_indiana and others). Thanks to man for the
  report.
- The world is culled by area, as on the website: heavy maps draw far fewer triangles.
- Shaders are prepared while the map loads, so the first sight of a new effect no longer freezes a frame.
- cl_ghost_routeonly keeps hiding the ghost after you watch a replay. Thanks to ThrowTop for the report.
- cl_showpos no longer hides the rest of the HUD, and its panel sits at the right edge at any HUD scale.
- Pausing and personal-best screenshots no longer hold up the frame while the picture is compressed.
- Replays play at your FPS limit with the controls showing.
- Smooth stairs: walking up or down steps, your view glides instead of jumping a step at a time, as in CS:S. It
  works in play, replays, exports and spectating, and your movement and times are untouched. Settings → Viewmodel →
  Smooth stairs or `cl_smoothstairs 0` turns it off.
- Key and button taps shorter than a tick count for that tick. Presses made during a countdown or pause are not
  carried into the first tick. Shift + wheel counts as a scroll jump.
- HDR antialiasing (4×, 2×, Off) for maps with HDR lighting.
- Windows 10: the power-throttling opt-out works. Linux: raw mouse input no longer switches itself off after a noisy
  clock sample.

## v0.9.8 — Native

Windows packaging only; the game plays the same as v0.9.7 and Linux is unchanged. Update from Settings → Updates:
press Update, then Restart.

- Windows: the game uses your Windows' own AVRT.dll and bcryptprimitives.dll. Earlier packages carried copies of both
  from the build server by mistake. After you update, the game removes the old copies from its folder.
- Windows: bunnyhop-native.exe shows its name, version and publisher under Properties → Details.
- Windows: the optional Install-WebView2.ps1 script is no longer in the package. Windows 11 and up-to-date Windows 10
  already have the WebView2 Runtime; if yours doesn't, get it from Microsoft.

## v0.9.7 — Native

Matches website v0.0.44. Update from Settings → Updates: press Update, then Restart.

- bhop_ambience starts like bhop_futile: a jump on the landing tick in the start zone loses its speed. Older ambience
  runs keep their times. Every other map times as before.
- Linux on Wayland: changing a setting in game, like a bound `toggle r_gamma`, no longer says "That operation is not
  supported" in chat and now applies. Always on top stays off where Wayland doesn't offer it.
- Console commands such as paint_clear, measure, thirdperson and slot1 work in a map again instead of saying "only in
  a map".
- Daily room: you join in the day's style (your own comes back on the next map you pick), the Daily line shows in the
  room, Rock the vote and Nominate are gone there, and time left reads "5h 12m left" instead of "1342:10". The server
  list shows it as today's Daily Challenge.
- Checkpoints: 7 Delete checkpoint and 8 Clear all in the checkpoint menu, plus !delcp and !clearcps. Watching a
  replay keeps your checkpoints.
- Hop effects are prepared while the map loads, so the first hop effect you see no longer stalls the game.
- Room scoreboard: equal times are ordered by who set theirs first.
- The Winter collection: Santa Hat, Snowdrift and the Pack Ice finish, with their Loadout tiles.
- Snow and rain on the maps built with weather, as on the website: Settings → Graphics → Snow and rain (Off, Light,
  Full) or `r_precipitation`. The Quality presets set it: off on Lowest and Low, Light on Medium, Full on High.

## v0.9.6 — Native

Matches website v0.0.43. Update from Settings → Updates: press Update, then Restart.

- Runs up to 8 hours count on the leaderboard. Before, the game stopped recording after 30 minutes and the run was
  lost when you finished.
- Runs past 8 hours are saved to your replays but can't go on the leaderboard. The game tells you when you pass
  8 hours. Recording stops at 24 hours, and what was recorded is kept.
- If a run can't reach the server, the game tries again over the next few hours, also after a restart, and tells
  you when it's uploaded.
- Replays: jumping to any point in a long replay is close to instant (a 19-minute replay took about 4 seconds before).
  Replays open without the wait, and long replays get a full timeline.
- You can race ghosts and compare against replays longer than 30 minutes.

## v0.9.5 — Native

Matches website v0.0.43. Update from Settings → Updates: press Update, then Restart.

- Fixed a crash on NVIDIA graphics cards when someone with a hop effect jumped, most often right after joining a
  server. The game logged "Shader compilation failed" and closed. If a graphics driver can't build the hop effect
  now, hop effects turn off for that session instead.
- Hop effects show in the Loadout preview on NVIDIA cards (the same fault left the preview without them).
- Loadout: only the item list scrolls, so the preview stays in view while you browse.

## v0.9.4 — Native

Matches website v0.0.43. Update from Settings → Updates: press Update, then Restart. Your settings, replays and maps
are kept. Runs from v0.9.3 still count while you update, but v0.9.3 can't play bhop_iso or bhop_hex.

This update is for Windows and Linux. The macOS build follows: GitHub had no Mac build machines free today, and we
don't ship a Mac package that wasn't built and checked there. Mac players stay on v0.9.3 until then.

- Physics 30, as on the website: Low Gravity works like on CS:S timer servers, so map boosters and gravity changes keep
  their full strength (bhop_24, bhop_kirous, bhop_gigaheish_fix, bhop_sativa and bhop_ponpon_fix can be finished in
  Low Gravity; older times stay). You're no longer reset next to the outer walls of a few large maps.
  bhop_4triedsame's booster pad works, and on bhop_theory_hard ducking under stage 10's clip reaches the teleport.
- The strafe trainer works in every style, Segmented, W-Only, Sideways, Backwards, A/D-Only, Low Gravity, Infinite
  and Auto-strafe included, and the Bar shows your gain in Low Gravity.
- The Daily Challenge: Daily on the main menu and the day's block on the home screen play the day's map in the day's
  style. The game shows the time left while you're on it and your place for the day under a run's result. The full
  board and earlier days open on bunnyhop.lol.
- Daily Challenge items: the Sunray knife finish, the First Light and Midnight Sun gun camos, the Daybreak, Noon and
  Dusk colourways, and the Daily Medal on your back.
- Charms: a small charm that hangs from your knife and swings as you move, with its cord length, size and swing. You
  see other players' charms when you watch them.
- Seven animated hilts: Watcher, Frostrune, Escapement, Forge, Deepwater, Stormfork and Bloom. They hold still with
  reduced motion or Potato.
- Gain logs: every 6 jumps on Normal, a line with your gain, strafes per jump and sync. In servers you see everyone's
  good lines (85% and up) and they see yours. !logs off, !logs 90, !logs me; Settings → HUD → Jump stats.
- Servers: a dropped connection rejoins quietly and you keep watching the same player. Vote for the next map with the
  number row or the numpad; a number key bound to jump, a move or a turn keeps doing that while a vote is up. Extend
  shows how many votes it still needs.
- Your +paint marks stay on a map after a restart, until you clear them or the map changes.
- Practice: !timescale (or !ts) slows the game from 0.1x to 1x in practice mode. It goes back to 1x when you leave
  practice and never counts for a run.
- Strafe offsets show their streak, as on CS:S: "Offset −1 (2)".
- Interrupted map downloads pick up where they stopped instead of failing, and the log records each download's speed.
- Exit game is on the main menu and the pause menu.

Not in the desktop client yet:

- The Daily Challenge's full board, earlier days and podium (on the website), and its offer to save a guest's time
  from the pause menu.
- Timescale in the pause menu and the "Practice · 0.5x" label (use !timescale).
- From v0.9.3: practice replays, the Cape in 5% steps, key sounds for a player you watch, the Hop effect tab's hop.

## v0.9.3 — Native

Matches website v0.0.42. Update from Settings → Updates: press Update, then Restart. Your settings, replays and maps
are kept. On a Mac this is the first update since v0.9.0, so it also brings everything in v0.9.1 and v0.9.2 below.

- Maps with smoke, like bhop_epiphany and bhop_teti, no longer lose most of their frame rate. The smoke looks the
  same.
- Maps download up to 20 times faster the first time. bhop_epiphany went from over three minutes to about 12
  seconds. Loading a downloaded map is a little quicker too.
- The bunny has the website's new shape: a jaw and a chin, a neck, a straighter stance, and with the hood down the hood
  lies on the upper back with the ears hanging from it. Hops have more life: the legs give at each bounce, the chest
  and arms follow, and the ears dip instead of disappearing.
- Back items: a new Loadout tab for things worn on your back (Carrot Pack, Pinwheel, Wind-up Key, Cape, Balloon, Jet
  Pack, Sheathed Blade and Robe). They move with you, on you and on other players, ghosts and replays.
- The Cape takes your length and colours. The Robe is worn open or tied, in its five patterns and your colours, and
  you see its sleeves on your own arms in first person; Settings → Ghosts & players → Robe sleeves in first person
  turns that off.
- Hop effects: a new Loadout tab for a small burst at your feet every time you hop. You see other players' hop effects
  in servers, on ghosts and in replays; Settings → Ghosts & players → Hop effects turns them off.
- New head items: the Kitsune Mask (pushed up or over your face), Spiky Hair and Long Hair, and hair highlights for
  every hairstyle. The Half Oni Mask no longer stretches when you look up or down, and the Starfish and the Dealer's
  Visor were rebuilt.
- Key sounds: an optional click when you press a strafe key, left and right a little different, in four sounds. Off
  by default: Settings → Audio → Key sounds, or !keysounds.
- Perfect jump sound: in EZ Scroll and Legit Scroll, an optional sound on every perfect jump that rises with your
  streak. Off by default: Settings → Audio → Perfect jump sound, or !perfsound. It replaces the quiet perfect hop
  tick.
- Two new strafe trainer looks: Gauge, a dial whose needle stands straight up at the best turn rate and flicks flat on a
  mistimed strafe switch, and Arc, a thin version with the percentage under it. Settings → HUD → Strafe trainer.
- When you spectate someone in a server you see their keys, strafe trainer, jump stats and start speed, with whichever
  of those you have turned on for yourself. Others see yours while they watch you.
- Lights that a map switches on and off now work. bhop_mine's tunnel is dark until you land on its first block and
  then lights up, and your hands, weapon and other bunnies go dark and light up with it.
- Maps that finish through a teleport get millisecond times, like every other map.
- bhop_bistro_6 and bhop_bistro_7: brushing the edge of the gravity lift no longer leaves you floating along the
  ceiling (physics 29). New runs on these two maps need this version.
- Once a run has been going for 5 minutes, the restart keys need a short hold. Change the minutes or turn it off with
  Settings → Keys → Hold after.
- !turnspeed shows or sets how fast your turn keys turn. Push to talk is listed under Settings → Keys too, and unbind
  and unbindall clear it.
- When the player you're spectating leaves, you're back in your own run, and !r and the scoreboard work again.
- Glass and other see-through brushes no longer cast solid sun shadows.

Not in the desktop client yet, coming in a later update:

- Practice replays: !keepreplay and the pause menu's Replays tab don't keep practice attempts here yet.
- The Cape's length moves in 20% steps here (the website's slider moves in 5% steps); its swing follows your exact
  length.
- Key sounds for a player you watch and in replays.
- In the Loadout's Hop effect tab the bunny stands still while its effect plays; on the website it hops.
- Still missing from v0.9.2: keys held while you click back into the game don't wait for a new press. From v0.9.1:
  bonus tracks in other styles, the strafe trainer in every style, the new notices, supporter name colours and
  effects in the game, the LIVE mark and choosing your microphone.

## v0.9.2 — Native

Matches website v0.0.41. Update from Settings → Updates: press Update, then Restart. Your settings, replays and maps
are kept.

This update is for Windows and Linux. The macOS build follows: GitHub again had no Mac build machines free today, and
we don't ship a Mac package that wasn't built and checked there. Mac players stay on v0.9.0 until then.

- Scroll jumps land on the tick you scrolled in, like the mouse and strafe keys already did. Before, a wheel notch went
  into the frame's first tick, so at 60 Hz a scroll jump could miss landings. Your existing runs don't change.
- Maps draw their own fog, as in CS:S. Turn it off with Settings → Graphics → Map fog.
- Hands, weapons and bunnies take the map's light, so they no longer glow in dark maps. Settings → Graphics → Model
  lighting: Off, Subtle or Full. Props are lit by the map too; Settings → Graphics → Prop lighting keeps them bright.
- Maps show more of what their mappers put in them: overlays and decals (arrows, signs, credits, stains), sprites,
  light glows, spotlight beams and self-lit textures, drawn like in CS:S. Settings → Graphics → Map details turns the
  overlays, decals, glows and beams off.
- Windows and doorways that maps close off from a distance open up as you approach, like in CS:S. On bhop_angst the
  doorway at 40 seconds shows the next room, and the black floors clear as you fall towards them. Surfaces that maps
  fade by distance or pulse over time now do so: the platforms on the badges maps that only appear up close, combine
  shields, pulsing boosters on bhop_avantasia.
- Brushes that maps hide, make see-through, tint, blink or show as holograms now draw that way, like in CS:S: glass
  you can see through, coloured blocks, bhop_vacban's blinking walls, and the invisible blocks on bhop_union.
- bhop_angst's hanging loops are white again, as in CS:S.
- Jump stats and the JHUD keep counting while you hop in the start zone. The count starts over once you let go of
  jump and stand still, as on CS:S servers.
- While you spectate someone in a server, the speed graph shows their speed.
- The Loadout no longer flickers when you move over items: the picture stays until the next one is ready, and items
  you have already looked at show at once.
- The voice list is part of the HUD layout: move it, resize it or hide it with Edit layout. Layout codes from the
  website's v0.0.41 import here, and older codes still work. A piece dragged to the edge of the screen stops there
  instead of going off it.
- Trails have shapes: Twin, Dashes, Comet, Seeds, Petals and Clover, picked in the Loadout's Trail shape tab. Any
  shape goes with any trail colour.
- Seven colourways carry their set's pattern on your bunny: Dev Grid, Draftsman, Fluorescent, Meadow, Geode, High
  Roller and Lapis.
- Halo, Aurora, Capybara, Maxwell and Silver Wreath are bigger and easier to see on other players.
- Thornback and Thistle have new garden looks. Six gun camos are restyled: Woodland, Flagstone (was Desert), Snowfield,
  Fireflies (was Night Woodland), Graphite and Carbon.
- Learn to bhop: lessons show only your speed and your keys.
- "1 jump" and "1 strafe" under the timer. "R to go again" is easier to read on bright maps, and the strafe trainer
  steps aside while the end card is up.
- Play online shows who is in each server, with their picture, name and badges, and a picture of the map it's on.
  Click a name for their profile. Each server says where it is.
- Two new servers in Europe: EU Easy and EU Hard. The two in US East are now called NA Easy and NA Hard.
- The menu matches the website: Play online and Play solo on the home screen, the plain pause menu tabs, the new Ranks
  explanation and the rest of v0.0.41's menu changes.

Not in the desktop client yet, coming in a later update:

- Keys held while you click back into the game don't move you until you press them again.
- Still missing from v0.9.1: bonus tracks in other styles, the strafe trainer in every style, the new notices,
  supporter name colours and effects in the game, the LIVE mark and choosing your microphone.

## v0.9.1 — Native

Voice chat and the new Auto-strafe timing from website v0.0.40, plus fixes for v0.9.0. Update from Settings →
Updates: press Update, then Restart. Your settings, replays and maps are kept.

This update is for Windows and Linux. The macOS build follows: GitHub had no Mac build machines free today, and we
don't ship a Mac package that wasn't built and checked there. Mac players stay on v0.9.0 until then.

- Voice chat in servers and private lobbies: hold X to talk and everyone in the room hears you. Guests can listen.
  The game asks for your microphone the first time you press the key and only uses it while you hold it. In a voice
  room X talks; everywhere else it still teleports you to your checkpoint.
- Mute anyone or change their volume on the room screen. Turn voice off, change its volume or pick another talk key in
  Settings → Voice chat, or use `voice_enable`, `voice_scale` and `bind <key> +voicerecord` in the console.
- A talking player's name tag shows a speaker, and who's talking is listed at the bottom left.
- Auto-strafe presses A and D one tick earlier, as on the website, so it gains speed like Normal. Auto-strafe times
  will get faster. Your existing runs don't change. Sync is measured against the turn each key answers, so a cleanly
  synced Auto-strafe run reads 100%.
- The menu matches the website: Compare on other players' profiles (Watch plays your run with theirs as the compare
  ghost), rank history, the bigger profile card, earlier names, a name change once a week, and the new supporter
  items. Names in the new Condensed font show in the game too.
- Supporting from the Support page works again. It stopped with "The payment service returned an untrusted
  checkout link." Thanks to dr_unlisted for the report.
- Switching quickly between the knife and a gun no longer crashes the game. Thanks to dr_unlisted for the report.
- Map votes no longer fill chat with `type_error.306` errors, and the map changes when the vote ends. Thanks to
  dr_unlisted for the report.
- The map vote shows each map's tier.
- The game remembers your style between launches.
- Closing a replay of another map that you opened in a server takes you back to the server's map. (Watching a
  replay stopped removing you from the server in v0.8.0.) Thanks to hena for the report.
- Runs on bhop_gofuckyourself use all of the map's zones, so the anti-skip walls stop a run in the game as they
  do on the website.

Not in the desktop client yet, coming in a later update:

- Bonus tracks in other styles. Bonuses still play in Normal here.
- The strafe trainer in every style, the new slow ticks in the jump stats, and the repeat count on strafe offsets
  (like -1 (2)).
- The new look for notices in the game.
- The new supporter looks in the game: the five new name colours (white in the game for now), the Outline effect,
  bold and italic, and your card behind your row in the voice list. They show in the menu.
- The LIVE mark next to streamers' names in servers.
- Choosing your microphone and the microphone test in Settings.

## v0.9.0 — Native

Matches website v0.0.39. Update from Settings → Updates: press Update, then Restart. Your settings, replays and maps
are kept. Includes the fixes from v0.8.2 for Mac players updating from v0.8.1.

- Start a room race with `!race all`, join with `!join` and leave with `!leave`. Race from a shared countdown,
  see your place when you finish and the standings when everyone is done. One-on-one races get the same look.
- Turn Landfix on or off in Settings or with `!landfix` or `cl_landfix`. You can bind it with `bind k "say !landfix"`.
- Copy another run's starting point from the leaderboard's ⋯ menu or with `!copystart`.
- Jump stats keep their count and gains through map teleports and checkpoints.
- Recent world records are back on the home screen. Click a run to watch it or the player to open their profile.
- Watch and Race stay on leaderboard rows; Copy start, Copy link and Report are in the ⋯ menu.
- Binds stay put through finishes, map changes, menu reloads, restarts and account sync. Removed binds and aliases
  stay removed.
- Players joining a server and opening the Loadout no longer make the game hitch.
- The route guide shows PB and WR routes again and draws the first takeoff.
- bhop_crash_egypt's crates have their wood texture and splinter when they break. TNT counts down, nitro explodes
  green and the moving tombs are drawn.

## v0.8.2 — Native

The macOS build follows.

- Joining a multiplayer server no longer crashes on Windows. Thanks to PonyTrap for the report.
- Your binds stay put after finishing a run, changing maps, reopening the menu and restarting the game.
- Keeping settings with your account no longer brings back command binds or aliases you removed.
- Thanks to ThrowTop for reporting the resets.
- Players joining a server and opening the Loadout no longer make the game hitch.
- The route guide works again: PB and WR routes show, turning it on from the pause menu loads the ghost,
  and the first takeoff is drawn. Thanks to man for the report.
- bhop_crash_egypt's crates show their wood texture instead of grey checkerboards and splinter when they break.
- TNT counts down before exploding, nitro explodes green, and the moving tombs are drawn.

## v0.8.1 — Native

- Unbinding or rebinding a key that had a command bind now sticks. Updating also restores saved menu binds that
  v0.8.0 failed to send to the game.
- Keys bound to chains with `+moveleft`, `+jump`, `+duck` and other held commands work with null binds enabled.
- Thanks to ThrowTop for reporting both problems.

## v0.8.0 — Native

Matches website v0.0.38. Update from Settings → Updates: press Update, then Restart. Your settings, replays and maps
are kept.

**Maps and replays**
- Physics 26 fixes the resets on ahop_coast, raises the frankerz speed limit to 100,000 u/s and restores crash_egypt's
  breakable crates, fruit drops and jump triggers. gofuckyourself has the website's route checks, and maps support
  ordered checkpoints.
  Timer rules 5 stop the timer when you respawn. Existing replays keep their recorded physics version.
- Spectating a replay no longer kicks you from your lobby.
- Route only hides the selected ghost while keeping its route and the HUD comparison.

**Loadout**
- The Carrot Bayonet, Parsnip Stiletto, Radish Kukri, Leek Saber and Twin Sprouts join the Loadout, along with the
  Bunnyfly balisong. Its handles and the Whirligig's spinner move in third person too, and cancelling an inspect
  brings the moving parts home before the fingers close.
- Hilt skins and gun camos show in first person, on other players and in the Loadout preview. Leek Saber hilt skins
  keep its leaf guard green.
- The new gloves, glove colourways, Tidepool Supporter set and Contributor sets are available, with the Ruler and
  Linework finishes and Pencil hat. Staff items appear in the Loadout only for their holders.
- The Loadout has separate tabs for knives, finishes, hilts, gloves, gun camos, colourways, hats, ghosts and trails,
  with a live preview and an Inspect button.
- Guns use the website's two-handed grips, with corrected wrist positions and recoil that moves both arms together.

**Controls and console**
- The console accepts Source-style configs, binds, aliases and command chains. Chat binds send your message with
  the same guard as the website, and `wait` advances on commands rather than a wall-clock timer.
- Hold jump repeats jumps while you hold the key. Crouch jump binds duck and jump to one key.
- `m_yaw` and `m_pitch` control mouse scaling, and the sensitivity converter helps match another game's sensitivity.
- Landing spot shows where you would land with no further input. It is off by default, with Practice and Always
  modes, a colour choice, an optional dotted path and `!landing` to toggle it.

**Performance and windowing**
- Thanks to ThrowTop for caching actor animation data and reusing pose buffers, and for fixing the Windows title
  bar and the old window edge showing through the menu ([#44](https://github.com/2x74/bunnyhop-client/pull/44)).

## v0.7.3 — Native

Update from Settings → Updates: press Update, then Restart to update. Your settings, replays and maps are kept.

- Maps load on Windows again. 0.7.2 stopped every map with "cannot use at() with null".
- On macOS and Linux each gun now has its own grip and recoil, as on the website.

## v0.7.2 — Native

Update from Settings → Updates: press Update, then Restart to update. Your settings, replays and maps are kept.

**Ranked**
- Physics v25 and timer rules 4, matching website v0.0.37. Your existing runs don't change.
- Every jump starts 1.5 units above the floor, as on Momentum and on CS:S servers with a landfix, so a jump goes the
  same height every time. Crouch jumps onto ledges right at the height limit, like the long platform on
  bhop_tranquility, now work every time instead of depending on how you landed.
- Ramps and curves no longer stop you dead or freeze you in mid-air: the quarter-pipe on bhop_badges_mini, the drop
  shaft on bhop_kotodama and the last stage of bhop_aux_a9 play smoothly now.

**A/D-Only**
- New style: A/D-Only (`!ad`, also `!a`, `!d`, `!aonly`, `!donly` and `!adonly`). Strafe with only A or only D in the
  air: the first one you use in a run is the only one that works, and W and S do nothing. It has its own boards, like on
  the website.

**Tiers and rewards**
- Map tiers go up to T10: T8 Brutal, T9 Nightmare, T10 Impossible, on the Tab board too.
- A mark after your name shows the hardest tier you've cleared, in game as well as in the menu.
- New tier rewards: the Flare, Riptide and Whiteout colourways, their trails, the Riptide ghost, card frames and
  backgrounds, and the Silver Wreath, plus the Lapis set for T7. The achievements Deep End, Sleepless and True Architect
  are in too.

**Supporter looks**
- Supporters' name fonts show in game as on the website: on the Tab board, name tags, chat and the spectating bar. The
  spectating bar also shows the watched player's name colour and effect.
- Edit card has the new supporter choices: name font, avatar decoration, card border and effects.

**Chat**
- Profile flags can be pride flags, shown on the Tab board, name tags and chat.
- Chat commands work with a Russian layout on (`!ызус` is `!spec`) and with a dot in front (`.rtv`).
- After a style command, chat says how to get back to Normal.
- Menus you open from chat (`!spec`, `!race`, `!bright`) can be clicked.
- `!bright` opens a quick menu for this map's brightness and Fullbright, and `!fb` switches Fullbright. Both are kept
  per map; Settings → Graphics keeps the value for every other map.

**Third person**
- Everyone is the bunny, as on the website: the classic runner and the player and ghost model settings are gone.
- Feet plant and step when you stop and turn, legs tuck and reach in the air, landings sink with how hard they were,
  and the bunny leans into strafes, climbs ladders and swims. Its ears twitch the same way in every replay.
- Feet stay planted on slopes and stairs and tilt with the ground, and the bunny steps up and down ledges instead of
  standing in the air.
- Ghosts and other players swim in water and climb ladders, ghosts lean into strafes and pick up their motion when a
  run restarts, and replays show the bunny moving smoothly on high refresh rate screens.
- Distant players and ghosts keep a readable outline.
- The chase camera rises over your shoulder in tight corridors and no longer pumps against walls. Seeking in a replay
  or starting a video export puts the camera and the bunny where playback would have them.

**First person**
- The website's weapons pass: the knife and gun move like on the website (CS:S bob, lag, strafe tilt, landing dip), the
  old weapon lowers out while the new one draws, attacks blend an inspect out instead of cutting it, and your hand
  idles between actions. The USP's suppressor arm, rifle grips and gloves are fixed too.
- Shots kick the gun on recoil springs like on the website, so rapid fire and the Glock's burst climb and rock, gun
  animations blend into each other instead of snapping, and an empty gun's click shows.
- The M4A1 has its own suppressor, with its own attach and detach timing and sounds. Switching away before a suppressor
  is on or off puts it back as it was, for the USP too, and silenced shots and the Glock's burst do CS:S's damage.
- Settings → Viewmodel: Inspect can be Quiet (your first press only checks the knife; replays always show the tricks),
  and Hard landing settle and Speed FOV are new, both off by default.
- With your system's reduce motion setting on, the hands and guns move less, like on the website.
- Viewmodel bob now defaults to 0.5. If you never changed it, it moves to 0.5 once; your own value stays.

**Maps**
- Animated map props move like in CS:S, such as bhop_ceaseless's butterflies and bhop_retrowave's blocks, and the
  map's own triggers can hide them. Props that switch idle animations at random (bhop_shrubhop, bhop_hive's thumpers)
  animate like on the website.
- New hard maps bhop_hellopro2 (T8) and bhop_4triedsame (T10): stay on a one-hop block, or land on the same spot again
  within 4 seconds, and you're sent back, as on CS:S.
- Frame-animated and scrolling textures animate, at the map's own speed and angle (bhop_umbra's moon clouds no longer
  race), and bhop_4triedsame's wireframe shaft draws.
- Maps with many props draw faster: on bhop_retrowave the world takes about a third less time per frame.

**Replays**
- Head-to-head links (`/h2h/…`) open in the replay viewer: the first run plays and the second rides along as the compare
  ghost, with the time ahead or behind.

**Fullscreen**
- If fullscreen or borderless doesn't show, the game goes back to windowed by itself and keeps that. A game that froze
  or was closed while switching starts windowed next time and tells you why.
- Windows: Fullscreen at your desktop's resolution no longer switches the monitor's mode, so Esc no longer turns the
  screen black for a moment. Coming back to the menu from another resolution, the window fills the screen again instead
  of looking windowed. We haven't seen this on a real PC yet, so tell us if Esc still goes black.
- Start the game with `--windowed` to force windowed and keep it. The README says how on Windows, macOS and Linux.

**Updates**
- The game checks for a new version when it starts and every few hours while it runs. When one is out, the home screen
  says so: Update downloads it, then Restart to update installs it. Not now hides it until the next version.

## v0.7.1 — Native

Update from Settings → Updates: press Update, then Restart to update. Your settings, replays and maps are kept.

**Ranked**
- Physics v24 and timer rules 4, matching website v0.0.36. Your existing runs don't change.
- Runs on bhop_playboy_csgo, bhop_dtt_trainning2, bhop_futile and bhop_4tele count again, with the website's map
  fixes. bhop_futile blocks prehops in the start zone, like CS:S servers: leave it with one jump.
- Clips never run out, on every map, so maps you shoot to boost don't stop for a reload.
- bhop_2_S4RO, bhop_alt_jestas, bhop_dust_temple and bhop_mourning show their real lighting.

**Infinite**
- Noclip through the start for speed now counts, as on the website: fly through, drop out of noclip and cross the start
  for real. The run starts with the speed you built, up to 3510. Before, a flight ended your recording.
- A landing that noclip moves out of the start doesn't start the run. Land in the start, then leave it.

**Backwards**
- New style: Backwards (`!bw`). In the air, face away from where you're going, or your movement keys don't count. It has
  its own boards, like on the website.

**Spectating**
- N opens a list of players to watch, as does `!spec` with no name. R, B or M stops watching.
- Space or F switches between in-eye, chase and free look. Left and right click switch players.
- Spectating no longer leaves third person on, which used to turn your next attempt into practice.

**Freecam**
- `!freecam` (or `!fc`, or bind it in Settings → Keys) flies the camera ahead to look at the map while your body coasts.
  The timer keeps running and the run still counts.

**Servers**
- Practice, checkpoints and Segmented work on servers. Players who are practising show "practice" instead of a time, and
  `!hide` hides everyone else.
- You can save up to 1000 checkpoints.
- One player in Segmented or Infinite no longer freezes everyone else on your screen, and every style shows on the Tab
  board and name tags.
- Number keys go to the menu that's open. With a vote or the spectate list on screen, they no longer change your gun.

**Jump stats**
- `!ssj 80` shows only jumps with 80% gain or more, also in Settings → HUD → Jump stats.

## v0.7.0 — Native

### Added anti-piracy
Don't even ask, look through the code if you want to find out what I mean...

### Added Infinite
Infinite (`!inf`) is a style I made [a while ago](https://github.com/2x74/infinite). Essentially, you jump in midair,
and noclip through the start for prespeed.

- Autohop on the ground. In the air, every jump press sends you up again and keeps your speed, as many times as you
  want. Scroll is faster than space here, that's the point.
- Noclip flies at 3500 instead of 1600, and it doesn't dump you into practice like it does in every other style.
- Fly through the start to build speed, then drop out of noclip and cross it for real: the run starts with whatever
  you built, from the air or the ground.
- Capped at 3510 so you can't just loop the start over and over.
- The timer won't start while you're still noclipped, so no, you can't fly to the end.

### Three binds
You can bind three keys to anything now instead of two.

## v0.6.5 — Native

Update from Settings → Updates: press Update, then Restart to update. Your settings, replays and maps are kept.

**Ranked**
- Physics v23 and timer rules 3, matching website v0.0.34. Your existing runs don't change.
- bhop_handsuplol and bhop_nuclear: a booster at the edge of the start zone keeps its speed when you walk out.
- bhop_trampislow: the short floor booster launches you as hard as it does on CS:S servers.
- bhop_crutle5_css: the teleporter at the end of the first level works now.
- bhop_benchmark: one block no longer sends you 20 minutes back.
- kz_ maps: anti-hop blocks and other timed triggers now match CS:S timer servers. You can jump 0.05 s sooner, and blocks
  that teleport you if you stay too long fire 0.05 s sooner.

**Submitting**
- Your version keeps submitting when the website updates, as long as the server still accepts it. Before, a website
  update could stop older versions uploading even though their runs were still welcome.
- If the server can't take your run yet, your run waits while the game stays open and uploads by itself once it can, for
  up to a day. That covers a version it doesn't accept, a shared network at its limit for new players, and more runs
  than the last hour allows. The replay stays saved either way.
- Refused uploads now show the server's reason. If your files don't match the release, usually from unpacking over an
  older version, the message tells you to unpack into an empty folder.

**Strafe trainer**
- The Bar look, as on the website, in Settings → HUD → Strafe trainer. Its colour is the speed you really gained that
  tick: red for a loss, white for none, then orange, green and blue as you get closer to the best possible.

**Start points**
- A start point just over the zone's edge now moves into the zone and counts.
- A spawn that won't count says so for the whole attempt, and !clearstart takes you straight back to the real start.

**Windows**
- The game no longer opens a terminal window. The log is in Settings → Game data, and `--console` opens a terminal
  for support. Video export doesn't flash one either.
- The game now asks Windows to draw its modern window frame instead of the Windows 7 style one. We haven't seen this on
  a real PC yet, so tell us if the old frame is still there.

**Movement**
- Release W on jump, as on the website: a jump taken holding W lets go of forward until you land or press W again. It's
  off until you turn it on, and doesn't apply to Legit Scroll, W-Only, Sideways or Half-Sideways.

## v0.6.4 — Native

Update from Settings → Updates: press Update, then Restart to update. Your settings, replays and maps are kept.

**Ranked**
- Physics v22, matching website v0.0.33: Momentum's edge rule. A landing with no ground under your next tick is taken
  back unless you jump, so it costs no friction tick.

**Accounts**
- Sign in with your name and a password, or add a password to your account in Account. Forgot password works through
  the Discord or email on your account.
- Guests can save their progress with just a password, and a guest's new best offers it: press Esc after the run.
- Password accounts no longer read "Signed in with Discord".
- The security check some sign-ins ask for can't load in the native client. If you get it, sign in with email or
  Discord instead.

**Map loading**
- Fixed on Windows: Play, Settings and other menu buttons could stop responding after opening Ranks or Gauntlets, until
  you restarted the game.
- A map download that stalls now ends in an error with Retry instead of waiting forever, and big maps on a slow
  connection no longer hit a time limit.
- A failed map load always tells you why.

**Log file**
- The game now keeps a log file. If something goes wrong, open Settings → Game data → Open log folder and send us
  `bunnyhop-native.log`. It leaves out your account details and your computer's username.

**Third person**
- You now see your own knife swing in third person and in replays and video exports. A compare ghost swings too.
- Other players no longer play a knife swing when they fire a gun, and a third-person gun's kick no longer stacks.

**HUD**
- Fixed Ctrl and other keys staying lit on the key overlay after a restart.
- The run stats' average FPS now goes past 1000.

## v0.6.3 — Native

Update from Settings → Updates: press Update, then Restart to update. Your settings, replays and maps are kept.

**Ranked**
- Physics v21, matching website v0.0.32: bhop_wayz's doors follow their rotator, so level 10 can be finished; a door
  that starts open on bhop_collective spawns open; and the green train on bhop_areaportal_v1 stops turning you around.
- Doors and props now rest in their proper pose on 123 maps, such as the corridor doors on bhop_mirrorsedge_chpt1.

**Camera and clock**
- The camera no longer goes through low ceilings. Under one, your view stays 12 units below it, as in CS:S. This
  moves only what you see: physics and ranked runs are unchanged.
- The HUD clock counts while you bhop in the start zone instead of showing 0 until you leave it.

**Map sounds**
- Maps now play approved ambience and soundscapes, placed in the map and fading with distance. Settings → Audio has
  a Map sounds volume and mute.

**HUD**
- JHUD: type `!jhud` to see the speed and gain of every jump near your crosshair, coloured by how it went, with
  optional sync, JSS and a strafe arrow. It's off until you turn it on; Settings → HUD → JHUD has its colours, and
  the layout editor moves it.
- Speed difference: your speed against your race ghost's at the same point on its route, beside your speed. Turn it
  on in Settings → Ghost → Compare.
- Compare with: pick the ghost your split and speed difference use. The split now stays on the lap or level you're
  on, as on the website.
- Maps with unconfirmed or incomplete zones say so in the map panel and once when they load.

## v0.6.2 — Native

This is the last version you need to download by hand: from here on, Settings → Updates updates the game for you.

**HUD and menus**
- The HUD and menus are back to the v0.5.1 look, and nothing overlaps any more. The FPS counter, IN START, run
  stats and key labels each keep their own place at every screen size and HUD scale.
- New HUD layout editor: press F2, or Settings → HUD → Edit layout. Drag and resize anything, snap to a grid or the
  centre lines, nudge with the arrow keys, hide elements, pick a preset (Classic, Minimal, Streamer), and copy or
  paste a layout code that also works on the website.
- The strafe trainer has the website's three styles: Classic, Detailed and Minimal.
- SSJ, jump stats and the strafe trainer show the same numbers and colours as the website.
- The crosshair is drawn in whole pixels at the website's size, so its lines match on every screen, including
  borderless on Windows.
- Settings → Paint: colours, sizes, Clear paint and the paint keys, which now save. Holding the paint key places
  marks smoothly, and marks have soft edges.

**Graphics**
- Enhanced and Cinematic looks, with bloom, haze, sun shafts, contact shading, sun shadows and edge smoothing.
- Custom skies, as on the website: the seven built-in skies, Poly Haven links, .hdr files and 2:1 panoramas, a skies
  folder in your game data, and sky rotation, brightness and lighting.
- The v0.0.29 bunny, gloves, sleeves and guns, the wigs, the Half Oni Mask and the metal knife finishes. Other
  players and replays wear their own loadout.
- Water no longer shows as a pale slab. In the Source look it refracts and, with Water reflections on, reflects the
  map and players. Skybox seams and pale halos around leaves are gone.
- Ghosts, trails and the route guide work like the website's.

**Cosmetics**
- Knife pool, as on the website: up to 8 knives with their finishes that swap each map or each restart, in order or
  at random. Set it up in Loadout → Knife; it saves to your account, and other players and your replays see the knife
  you're holding.
- New knife: Whirligig, with its spinner, its draw and three inspects (Flick, Pinwheel, Backspin).
- The rebuilt Karrotbit, with its ring twirl on the draw.
- Ponytails go up to 300% long.
- Knife inspects make their flick, spin and catch sounds, and the Bunnyfly's blade shows in first person.

**Display and input**
- Exclusive fullscreen: pick the monitor, resolution and refresh rate, then keep it or it switches back after 10
  seconds. True 4:3 stretched or black bars.
- Windows: Low latency mode with NVIDIA Reflex (Off, On, On + Boost) and the Reflex flash indicator.
- Steadier frame pacing at an FPS limit, and keys no longer stick after the menu or chat takes focus.
- macOS and Linux: optional direct mouse input (Settings → Mouse). Show input stats says which one you're using.

**Multiplayer**
- The Tab scoreboard matches the website: style names, running and finished times, a HOST tag, and spectators
  listed under the table.
- Chat shows the website's join, leave, record and host lines. Chat is now a key you can rebind (Y and U by default).
- Name tags above players show their name colour, badges and time, and fade with distance and behind walls.
- Other players hold guns with both hands, with kick, reloads, muzzle flashes and tracers, and move smoothly at any
  frame rate.

**Replays and video**
- The replay viewer keeps playing while it's open, with a smooth camera, an orbit camera, loops (L), next jump or
  split (J, N), Go to (G), and the runner's own screen shape and FOV (R).
- Video export runs in the background without freezing the game: the website's presets, motion blur, 4K and 8K, up
  to 240 fps, H.264, HEVC and AV1, ProRes, DNxHR and lossless, hardware encoding, a queue, and export straight
  from the Replays list. It needs FFmpeg installed.

**Ranked**
- Physics v20 for v0.0.30's new maps and their mechanics.
- Crouch-cancelling or landing from a teleport onto a floor no longer costs a tick of friction: you jump on the same
  tick, like bhoptimer servers.
- `!showtriggers` shows the scripted ingredients and gates on bhop_cooksassistant.
- The Segmented style (`!seg`), as on the website: press C to save and X to load during the run. The time and the
  replay keep only the path you finished on, and Segmented has its own boards.
- Runs with null binds count for ranked, as on the website.
- Leaderboard hover cards show your FPS, polling rate, sensitivity and native version.
- `!practice off` clears the map's practice spawns, as on the website.
- Fixed runs being rejected on maps where a texture changes the floor's friction, such as bhop_cyx_jump.

**Account and app**
- Edit avatar opens an editor in the game and saves to the account you're signed in to.
- Settings → Updates: Update, then Restart to update. Your settings, replays and maps are kept.
- Maps no longer get stuck downloading. A failed download shows an error, and Retry works.
- Windows: the zip shows its files in Explorer before you extract it.

## v0.6.1 — Native

**Fixes**
- Frame rate is back up while you play. The timer, speed, FPS counter and run stats no longer redraw their text from
  scratch every frame; in 0.6.0 that cost most of the frame on Windows.

## v0.6.0 — Native

**Input**
- Mouse movement and key presses now count in the tick they happened in, using each event's timestamp, the same
  way the website does. Quick A/D taps and strafes no longer get dropped or land late at low or uneven frame rates.
- Windows reads the keyboard through raw input while you play, and keys no longer stick after the menu takes focus.
- New installs start with VSync off and a 1000 FPS limit.
- Settings → Mouse → Show input stats shows reports per second, event age and frame timing, and flags stalls.

**Menus and settings**
- Settings is now the website's settings screen, with the same search, sections and presets. Rows the native
  renderer can't use are hidden or say why.
- New installs use the website's default binds: fast turn ↑, noclip Z, third person T, show clips unbound.
- Custom CSS, the replay viewer, credits and account screens match the website.
- The finish card looks like the website's: your time, PB or record, delta, rank, and XP and unlocks once the run
  is verified. The HUD shows your board place ("#4 · top 3%").
- The scoreboard, chat, name tags and notifications follow the website's styles. The Runner player model is
  retired, as on the website.

**v0.0.29**
- Turn speed (`cl_yawspeed`, 60–720°/s) and the fast-turn multiplier (1–4) are saved with your replay.
- Times are scored in milliseconds, matching the server.
- Practice from any point of a replay, and replays open trimmed to the run.
- Ghost colours, trails and glow, replay Compare and the timeline match the website.

**Fixes**
- Borderless and fullscreen switching no longer hides the menu.
- Settings no longer reset after a crash or a bad keybind, and settings files save safely.
- Paths with non-English characters work.

## v0.5.1 — Native

**Fixes**
- Custom spawns (`!ss` / `!setspawn`) now actually apply when you restart. Before,
  the game said the spawn was saved but restarts ignored it.
- Windows: **Borderless windowed** is now a real borderless window, so it no longer
  turns into exclusive fullscreen (which could hide the menu and stop you moving).
- Settings import accepts the website's settings code (`bhs1.…`) as well as JSON,
  and the import box is bigger.

## v0.5.0 — Native

**Gameplay**
- Setspawn (`!ss` / `!setspawn`) now works in practice and anywhere you're standing
  still. A spawn outside the start zone restarts as a practice run, and the timer
  still starts from the start zone.
- Noclip (`!nc`) works in normal and practice runs, including mid-run, and stops a
  running timer.
- `!showtriggers` and `!showclips` now toggle triggers and player clips separately.
  Both are also in Settings and can be bound.

**HUD and audio**
- JHUD colours by gain, on by default: red under 60%, orange 60–69%, green 70–79%,
  cyan 80–89%, white 90% and up. Turn it off in Settings → Jump stats colours.
- The PERFECT indicator and perf % now only show in EZ Scroll and Legit Scroll.
- New **Weapon sounds** toggle covering gunfire, knife swings and stabs, reloads and
  impacts.

**Settings**
- **Settings → Game data:** move your game data to another folder or drive, either
  now or on the next launch.
- New default binds: noclip is now `` ` `` (was Z), show triggers is Mouse 3, show
  clips is T.

**Fixes**
- Fullscreen no longer leaves the menu invisible: the game runs borderless while the
  menu is open. The new `--windowed` launch flag resets a display mode you can't get
  out of.
- The practice-mode hint now shows your actual binds.
- Turnbinds at any speed are no longer held back by the client outside Legit Scroll:
  runs are submitted and the server decides whether they rank (it ranks 210°/s).
  In Legit Scroll, turnbinds still only work in practice.

**Security**
- Classic CS:S sounds only ever decode as WAV, and an Ogg Vorbis decoder overflow
  (CVE-2023-45678) is patched.

## Unreleased — current-server compatibility

- Update the shared simulation to physics 15 and pin the matching canonical WASM.
- Decode BHR v10 fractional look data and manual-turn rebases for replay playback.
- Queue SDL mouse reports by simulation tick deadlines and preserve GL contexts
  around GTK menu work.
- Bind ranked attempts to confirmed accounts through actual HTTP dispatch and
  preserve completed uploads across gameplay restarts.
- Harden Linux package library paths and dependency closure; retain standalone
  release resource builds and platform-specific packaging fixes.
- Refresh shared menu/protocol modules. No release publication or score admission
  is included; see [qualification notes](docs/current-compatibility.md).

## v0.0.1 — Native preview

- Introduces the C++20/SDL3/OpenGL native client, linked to the shared Rust game
  core for movement, collision, timer rules, command recording and BHR replays.
- Keeps gameplay rendering and input native, with embedded web menus for accounts,
  maps, leaderboards, settings and network services.
- Adds eight styles, persistent native settings/binds, local replay playback and
  ghosts, tutorial coaching, native HUD/audio, cosmetics and multiplayer rooms.
- Adds native packaging, package identity/checksum checks and automated platform
  build targets. macOS ARM64 has been built and smoke-tested; other platform
  results belong in the release notes as they complete.
- Establishes an unsigned preview policy: ad-hoc macOS bundles, unsigned Windows
  and Linux packages, manual updates, and no active update signing keys.
- Retains server verification and the exact release allowlist requirement for
  ranked uploads. Replays stay local when a build is not admitted.
- Makes this repository's documentation native-first while retaining the legacy
  Electron implementation and original attribution.

This is an early preview, not complete website parity. No FPS or input latency
improvement is established. See [README.md](README.md) for limitations and
[Releases](https://github.com/2x74/bunnyhop-client/releases) for available artifacts
and validation results.

## Earlier Electron development

The legacy shell added Bunnyhop branding, display/settings profiles, diagnostics,
screenshots, a bounded run-summary vault, optional Discord Rich Presence,
validated deep links/downloads and a permanent hash-verified content cache.
Its source package version `0.1.0` predates the native release version and is not
the native v0.0.1 package identity. The earlier
[documentation](https://github.com/2x74/bunnyhop-client/blob/321e746/README.md)
remains available in repository history.
