// Every copy of the game uses the 2026 car. Other cars (?phys=live, ?phys=friend, ?phys=libre) and tuning links are
// test sessions on browsergp.com: their laps stay in the browser and never reach the shared boards.
const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : null;
const preview = Q && ['127.0.0.1','localhost','[::1]','apex-gp-staging.herculeswarrior-in.workers.dev'].includes(location.hostname);
const variant = Q?.get('phys') || 'gp';
export const LIBRE = variant === 'gp' || variant === 'libre';
export const TRIAL = variant === 'friend' || !!Q?.has('tune') || (variant !== 'gp' && !preview);
export const CAR_FILE = variant === 'friend' ? '/torcs/apex-f1-friend.xml' : '/torcs/apex-f1.xml';
export const keep = k => TRIAL ? k.replace(/^apex\./, 'apex.trial.'+variant+'.') : k; // the 2026 car keeps the player's own best laps, ghost and sectors under the same names as before
// All-wheel drive (the Drive setting): the car's own final drive moves to a centre differential that splits the torque
// between a front and a rear one, each limited slip, as TORCS's own four-wheel-drive cars are set up. Real F1 cars drive
// the rear wheels only; all-wheel drive is easier to control and a little slower.
export function awdXml(xml) {
  const rear = xml.match(/\n\t<section name="Rear Differential">[\s\S]*?\n\t<\/section>\n/); if (!rear) return xml;
  const ratio = (rear[0].match(/name="ratio"[^>]*val="([\d.]+)"/) || [])[1] || '4.5';
  const diff = (name, r) => `\n\t<section name="${name}">\n\t\t<attstr name="type" val="LIMITED SLIP"/>\n\t\t<attnum name="inertia" unit="kg.m2" val="0.0488"/>\n\t\t<attnum name="ratio" val="${r}"/>\n\t\t<attnum name="efficiency" val="0.9625"/>\n\t\t<attnum name="max slip bias" val="0.03"/>\n\t\t<attnum name="locking input torque" val="5000"/>\n\t\t<attnum name="locking brake input torque" val="1500"/>\n\t</section>\n`;
  return xml.replace(/<attstr name="type" val="RWD"\/>/, '<attstr name="type" val="4WD"/>').replace(rear[0], diff('Central Differential', ratio) + diff('Front Differential', '1.0') + diff('Rear Differential', '1.0'));
}
