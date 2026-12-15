// ?phys=friend: the trial car made from a friend's physics numbers (tools/physics/friend-car.py). Laps set in it are a
// different car's, so they are kept apart in this browser and never sent to the leaderboards or today's track.
// ?phys=libre: the player's car on LibreCorsa's F1 2026 physics (libreCar.js); a solo trial, kept apart the same way.
// A tuning link (&tune=CODE, test copy) with no ?phys is the trial car: Gourav's testers have those links; ?phys=live
// gives the tuning panel on the live game's car.
const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const variant = Q && (Q.get('phys') || (Q.has('tune') && !/browsergp\.com$|honkpop\.com$/.test(location.hostname) ? 'libre' : null));
export const LIBRE = variant === 'libre';
export const TRIAL = variant === 'friend' || LIBRE;
export const CAR_FILE = variant === 'friend' ? '/torcs/apex-f1-friend.xml' : '/torcs/apex-f1.xml';
export const keep = k => TRIAL ? k.replace(/^apex\./, LIBRE ? 'apex.libre.' : 'apex.trial.') : k; // a browser-storage name for this car's own laps
// All-wheel drive (the Drive setting): the car's own final drive moves to a centre differential that splits the torque
// between a front and a rear one, each limited slip, as TORCS's own four-wheel-drive cars are set up. Real F1 cars drive
// the rear wheels only; all-wheel drive is easier to control and a little slower.
export function awdXml(xml) {
  const rear = xml.match(/\n\t<section name="Rear Differential">[\s\S]*?\n\t<\/section>\n/); if (!rear) return xml;
  const ratio = (rear[0].match(/name="ratio"[^>]*val="([\d.]+)"/) || [])[1] || '4.5';
  const diff = (name, r) => `\n\t<section name="${name}">\n\t\t<attstr name="type" val="LIMITED SLIP"/>\n\t\t<attnum name="inertia" unit="kg.m2" val="0.0488"/>\n\t\t<attnum name="ratio" val="${r}"/>\n\t\t<attnum name="efficiency" val="0.9625"/>\n\t\t<attnum name="max slip bias" val="0.03"/>\n\t\t<attnum name="locking input torque" val="5000"/>\n\t\t<attnum name="locking brake input torque" val="1500"/>\n\t</section>\n`;
  return xml.replace(/<attstr name="type" val="RWD"\/>/, '<attstr name="type" val="4WD"/>').replace(rear[0], diff('Central Differential', ratio) + diff('Front Differential', '1.0') + diff('Rear Differential', '1.0'));
}
