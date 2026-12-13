// What's new, newest first. id = a name for the entry that never changes (the game remembers the newest id a player
// has seen, to show the full-screen What's new once after an update); img = its picture in public/news (<img>.webp at
// 1600 px, <img>-s.webp at 480 px, both made by tools/news/shots.mjs from the game itself); go = what its button does
// (see newsAction in main.js) and goText its label. Add new entries at the top.
export const NEWS = [
  { id: 'open-races', date: '13 Dec', img: 'open', title: 'Open races every 10 minutes', text: 'A race for everyone, every 10 minutes, 3 laps. The main menu shows when the next one starts; join it and it starts by itself once two or more drivers are in.', go: 'open', goText: 'Join the next open race' },
  { id: 'awd', date: '13 Dec', img: 'awd', title: 'All-wheel drive', text: 'Cars now drive all four wheels unless you chose rear-wheel drive: the car pulls out of slow corners without the rear stepping out. Real F1 cars drive the rear wheels only; switch in Settings, Assists, Drive.', go: 'settings', goText: 'Open Settings' },
  { id: 'smooth-replays', date: '13 Dec', img: 'replays', title: 'Smoother replays', text: 'Replays now rebuild every car from all the positions it sent, so players on slow connections drive smoothly in the replay instead of jumping. Replay links open straight into the race.', go: '', goText: '' },
  { id: 'room-remove', date: '13 Dec', img: 'chat', title: 'Room leaders can remove players', text: 'The leader of a room can remove a player before the race: press Remove on their row, then press it again to be sure.', go: 'multi', goText: 'Open Multiplayer' },
  { id: 'assists', date: '11 Dec', img: 'assists', title: 'Assists, like the real game', text: 'Driving proficiency sets them all at once, or change each one: steering, braking, ABS, traction control and more.', go: 'settings', goText: 'Open Settings' },
  { id: 'gravel', date: '11 Dec', img: 'gravel', title: 'Gravel traps', text: 'Gravel outside the corners ploughs the car down, and grass grips less. Run wide at Monza and you will feel it.', go: 'monza', goText: 'Try it at Monza' },
  { id: 'warmup', date: '10 Dec', img: 'warmup', title: 'Warm-up before a room race', text: 'Everyone drives freely while the others load, then the lights come on together.', go: 'multi', goText: 'Open Multiplayer' },
  { id: 'phones', date: '9 Dec', img: 'phones', title: 'Phones and tablets', text: 'Touch buttons for steering, brake and throttle. Open browsergp.com on your phone and race.', go: '', goText: '' },
  { id: 'chat', date: '8 Dec', img: 'chat', title: 'Chat in every room', text: 'Public rooms are players only, and every room has a chat.', go: 'multi', goText: 'Open Multiplayer' },
  { id: 'pro', date: '7 Dec', img: 'pro', title: 'Pro opponents', text: 'A fourth level for the AI cars, and one-on-one races against the quickest of them.', go: 'single', goText: 'Race the AI' },
  { id: 'paint', date: '6 Dec', img: 'paint', title: 'Paint your car', text: 'Change the colours and hide the sponsor logos on the team screen.', go: 'team', goText: 'Paint your car' },
  { id: 'daily', date: '29 Nov', img: 'daily', title: "Today's track", text: 'One circuit for everyone each day, with points for the ten fastest.', go: 'daily', goText: "Drive today's track" },
];
// how many entries are newer than the one with this id (all of them when the id is unknown)
export function newSince(id) { const i = NEWS.findIndex(n => n.id === id); return i < 0 ? NEWS.length : i; }
