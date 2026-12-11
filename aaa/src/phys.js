// ?phys=friend: the trial car made from a friend's physics numbers (tools/physics/friend-car.py). Laps set in it are a
// different car's, so they are kept apart in this browser and never sent to the leaderboards or today's track.
export const TRIAL = typeof location !== 'undefined' && new URLSearchParams(location.search).get('phys') === 'friend';
export const CAR_FILE = TRIAL ? '/torcs/apex-f1-friend.xml' : '/torcs/apex-f1.xml';
export const keep = k => TRIAL ? k.replace(/^apex\./, 'apex.trial.') : k; // a browser-storage name for this car's own laps
