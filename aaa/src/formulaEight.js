// A separate low-drag, eight-speed RWD trial based on the standard chassis.
// Change the TORCS input once per load. No forces or speed boosts are added per frame.
export function formulaEight(xml) {
  function field(name, value) {
    const key = new RegExp('(<attnum name="' + name + '"[^>]*?val=")[^"]+');
    if (!key.test(xml)) throw Error('Missing car parameter ' + name);
    xml = xml.replace(key, (_, prefix) => prefix + value);
  }
  field('mass', 780);
  field('revs maxi', 14500);
  field('revs limiter', 12500);
  field('tickover', 4000);
  field('shift time', 0.035);
  // Pressure split. Front pistons have twice the area of the rears,
  // so 40% front pressure gives about 59% front braking torque.
  field('front-rear brake repartition', 0.40);
  field('max pressure', 44000);
  field('Cx', 0.40);
  // Combined power unit torque in N m. Peak power is around 740 kW.
  const torque = [[0,68],[2000,115],[4000,158],[5500,208],[7000,273],
    [8500,454],[9500,640],[10500,664],[11250,628],[12000,584],[12500,533],[14500,320]];
  const ratios = [3.74,2.64,2.095,1.736,1.484,1.295,1.149,0.994];
  function replaceRows(section, rows) {
    const start = xml.indexOf('<section name="' + section + '">');
    const a = xml.indexOf('<section name="1">', start);
    const b = xml.indexOf('\n\t\t</section>', a);
    if (start < 0 || a < 0 || b < 0) throw Error('Missing ' + section);
    xml = xml.slice(0, a) + rows.map((row,i) =>
      '<section name="' + (i + 1) + '">\n' + row + '\n</section>').join('\n') + xml.slice(b);
  }
  replaceRows('data points', torque.map(([rpm,nm]) =>
    '<attnum name="rpm" unit="rpm" val="' + rpm + '"/>\n<attnum name="Tq" unit="N.m" val="' + nm + '"/>'));
  replaceRows('gears', ratios.map(ratio =>
    '<attnum name="ratio" val="' + ratio + '"/>\n<attnum name="inertia" val="0.005"/>\n<attnum name="efficiency" val="0.967"/>'));
  return xml;
}
