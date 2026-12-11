# Makes public/torcs/apex-f1-friend.xml: our car (apex-f1.xml) with the numbers from a friend's vehicle-physics reference
# (github.com/Gourav2609/vehicle-physics-reference, private) wherever TORCS has a matching setting. Only for trying out
# (the game loads it with ?phys=friend); apex-f1.xml is untouched.   python3 tools/physics/friend-car.py
import re, math, pathlib
here = pathlib.Path(__file__).resolve().parents[2]
s = (here / 'public/torcs/apex-f1.xml').read_text()
def put(section, name, val, unit=None, all_sections=False):
    global s
    pat = re.compile(r'(<section name="' + section + r'">(?:(?!</section>|<section ).)*?)(<attnum name="' + re.escape(name) + r'"[^>]*/>)', re.S) # never past the section's own end
    u = f' unit="{unit}"' if unit else ''
    new = f'<attnum name="{name}"{u} val="{val}"/>'
    if pat.search(s): s = pat.sub(lambda m: m.group(1) + new, s, count=1)
    else: s = re.sub(r'(<section name="' + section + r'">)', r'\1\n\t\t' + new, s, count=1)
# weight and balance (section 1): 796 kg, centre of mass 0.21 m up
put('Car', 'mass', '796.0', 'kg'); put('Car', 'GC height', '0.21', 'm')
# steering (section 1 and 8): 0.2618 rad = 15 degrees at the road wheel
put('Steer', 'steer lock', '15', 'deg')
# engine (section 5): power curve as torque = power / revs; idle 3,500, limiter 13,000, curve to 15,000 rpm
pw = [(157.1, 27486), (471.2, 130069), (680.7, 251202), (890.1, 400604), (1047.2, 536234), (1099.6, 585039), (1151.9, 603682), (1183.3, 601565), (1217.4, 599752), (1282.8, 587605), (1570.8, 499577)]
pts = [(0, 150.0)] + [(round(w * 60 / (2 * math.pi)), round(p / w, 1)) for w, p in pw]
s = re.sub(r'<section name="data points">.*?\n\t\t</section>', '<section name="data points">' + ''.join(f'\n\t\t\t<section name="{i + 1}">\n\t\t\t\t<attnum name="rpm" unit="rpm" val="{r}"/>\n\t\t\t\t<attnum name="Tq" unit="N.m" val="{t}"/>\n\t\t\t</section>' for i, (r, t) in enumerate(pts)) + '\n\t\t</section>', s, count=1, flags=re.S)
put('Engine', 'revs maxi', '15000', 'rpm'); put('Engine', 'revs limiter', '13000', 'rpm'); put('Engine', 'tickover', '3500', 'rpm')
# gearbox (section 1): eight gears, final drive 4.9, 33 ms shifts
gears = [3.175, 2.4, 2.02, 1.725, 1.475, 1.26, 1.11, 0.975]
g = re.search(r'(<section name="gears">)(.*?)(\n\t\t</section>\n\t</section>)', s, re.S)
body = re.sub(r'\n\t\t\t<section name="[1-9]">.*?\n\t\t\t</section>', '', g.group(2), flags=re.S)
body += ''.join(f'\n\t\t\t<section name="{i + 1}">\n\t\t\t\t<attnum name="ratio" val="{r}"/>\n\t\t\t\t<attnum name="inertia" val="0.005"/>\n\t\t\t\t<attnum name="efficiency" val="0.955"/>\n\t\t\t</section>' for i, r in enumerate(gears))
s = s[:g.start(2)] + body + s[g.end(2):]
put('Gearbox', 'shift time', '0.033', 's')
# brakes (section 4): 2,887.5 N.m front and 2,362.5 N.m rear at full pedal = 55 % front.
# TORCS: torque = disk diameter / 2 * piston area * pad mu * max pressure * share of that axle
put('Brake System', 'front-rear brake repartition', '0.55')
for side in ('Right', 'Left'):
    put(f'Front {side} Brake', 'piston area', '38.4', 'cm2'); put(f'Rear {side} Brake', 'piston area', '41.7', 'cm2')
# tyres (section 2.1): Magic Formula with Shape 1, slope 0.29 per degree (16.6 per radian) and fall-off C about 2.1,
# held to TORCS's own limit 1.94 (dynamic friction 10 %); grip by load fitted by tools/physics/fit-tyre.py
for pos, (mu, lmax, op, inertia) in (('Front', (0.928, 2.36, 14000, 1.121)), ('Rear', (0.961, 2.28, 16000, 1.426))):
    for side in ('Right', 'Left'):
        sec = f'{pos} {side} Wheel'
        put(sec, 'stiffness', '32.0'); put(sec, 'dynamic friction', '10', '%'); put(sec, 'elasticity factor', '1.0')
        put(sec, 'mu', str(mu)); put(sec, 'load factor min', '0.0'); put(sec, 'load factor max', str(lmax)); put(sec, 'operating load', str(op), 'N')
        put(sec, 'inertia', str(inertia), 'kg.m2')
# four-wheel drive (Gourav's choice, 11 Dec; his friend's car and a real F1 car drive the rear wheels only): the final drive
# moves to a centre differential that splits the torque between a front and a rear one, each limited slip, as TORCS's
# own four-wheel-drive cars are set up
s = s.replace('<attstr name="type" val="RWD"/>', '<attstr name="type" val="4WD"/>', 1)
diff = lambda name, ratio: (f'\n\t<section name="{name}">\n\t\t<attstr name="type" val="LIMITED SLIP"/>\n\t\t<attnum name="inertia" unit="kg.m2" val="0.0488"/>'
  f'\n\t\t<attnum name="ratio" val="{ratio}"/>\n\t\t<attnum name="efficiency" val="0.9625"/>\n\t\t<attnum name="max slip bias" val="0.03"/>'
  f'\n\t\t<attnum name="locking input torque" val="5000"/>\n\t\t<attnum name="locking brake input torque" val="1500"/>\n\t</section>\n')
s = re.sub(r'\n\t<section name="Rear Differential">.*?\n\t</section>\n', lambda m: diff('Central Differential', 4.9) + diff('Front Differential', 1.0) + diff('Rear Differential', 1.0), s, count=1, flags=re.S)
s = s.replace('<!--\n    Apex GP car:', '<!--\n    TRIAL: the friend\'s numbers (tools/physics/friend-car.py), loaded with ?phys=friend. Aerodynamics are still ours.\n    Apex GP car:', 1)
(here / 'public/torcs/apex-f1-friend.xml').write_text(s)
print('wrote public/torcs/apex-f1-friend.xml')
