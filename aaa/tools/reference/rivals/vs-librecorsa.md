# Browser GP against LibreCorsa: the scoreboard

Gourav, 10 Dec 2026: "Work towards everything that will make ours better than Libre at every single angle."
One row per angle. Only measured numbers, or what each game's own pages say (marked "their page"). Update a row when it changes.
Read on 10 Dec 2026. LibreCorsa = librecorsa.org, source github.com/librecorsa/librecorsa (AGPL). Its circuits and car models are
other people's work used by permission or under non-commercial licences: nothing of it may be copied into Browser GP.

| # | Angle | LibreCorsa | Browser GP | Who is ahead | What closes it |
|---|---|---|---|---|---|
| 1 | Megabytes to the first screen you can drive from | 6.2 MB (measured, hidden Chrome) | 13.5 MB + 5.7 MB film | Libre | load the track's files after the menu; lighter first circuit |
| 2 | Seconds from opening to driving (400 KB/s line) | about 75 s incl. two clicks | not measured the same way; players' own average load 29 s | unknown | measure the same way, then cut |
| 3 | Laps a day | 212,175 (their page, one recent day) | 20,974 (last 24 h) | Libre, 10x | everything below |
| 4 | Driving right now, 01:30 IST | 958 (their page) | 14 | Libre | |
| 5 | Cars | 17 in 5 classes (their page) | 1 car, 11 liveries | Libre | a second class first (their GT3 car is their second most driven) |
| 6 | Circuits | 25, 41 layouts, hand-built ones with real hills | 27 from map outlines, one width, made-up hills | Libre on quality | real elevation and widths from open data |
| 7 | On-screen timing | sectors, optimal lap, predicted lap, track-limits count | lap, best, previous | Libre | sector times, gap to best, a track-limits message |
| 8 | Tyres, fuel, damage | tyre heat and wear, fuel, compounds | all off (the TORCS port has tyre heat, wear, fuel use and damage, switched off) | Libre | a "Full race" rule; needs Gourav's yes (handling changes) |
| 9 | Pit stops | yes, AI too | none (pit lane is scenery) | Libre | after 8 |
| 10 | Rain, time of day | yes (3% of its hours are wet) | one clear sky | Libre | last: few use it |
| 11 | Things to do alone | career, time trial, AI races, weekly challenge, replays, telemetry | AI races, lessons, daily track + weekly points, ghost | Libre | time trial against the board leader's ghost; replays |
| 12 | Playing with others | rooms, an open race every 20 min (10% + 2% of hours) | rooms with direct links, public rooms, chat, warm-up | close; ours is simpler to join | scheduled open races |
| 13 | Controls | keys (remappable), pad, touch, wheel with force feedback, mouse | keys, pad, touch | Libre | remappable keys; wheel later (7% of its hours) |
| 14 | Phones | 11% of hours on phones | touch controls live since 9 Dec; 36% of visitors on phones | ours on share | a lighter phone download |
| 15 | Languages | 12 | English | Libre | Hindi and Indonesian first (56% and 9% of our visitors) |
| 16 | Open source | yes, 402 stars, others send fixes | private (and the TORCS port is GPL, so the source is owed now that the game is public) | Libre | Gourav's call |
| 17 | Press and sharing | 46 articles and videos, press kit, public stats page, docs, FAQ | none of these | Libre | Gourav's calls: stats page, press kit |
| 18 | Names | own invented names, every model credited | real F1 teams and logos | Libre (can be listed, covered, paid) | Gourav's call |
| 19 | Apps | Windows, Mac, Linux, Android | none | Libre | an installable web app first |
| 20 | Picture on track | modelled circuits, flatter light (one still, High) | richer trackside, clear sky | ours by my eye; not measured | the ?look2 road and kerbs to all circuits |
| 21 | Frame rate | not measured | 14% of reports under 30 a second | unknown | measure both on one machine |
| 22 | Running cost | donations | $5 a month plan, $1 + $1 limits | — | rooms that sleep (live 10 Dec), fewer requests |

Order of work (by what players use: practice alone 62% of Libre's hours, keyboard 63%, wet 3%, wheel 7%):
1. fewer server requests (or more players only bring the $1 limit sooner); 2. megabytes and seconds to the first drive;
3. sector times, gap to best, track-limits message; 4. time trial; 5. a second car class; 6. languages; 7. remappable keys;
8. tyres, fuel and pit stops as one opt-in rule; 9. replays; 10. real hills and widths; 11. wheel; 12. rain.
