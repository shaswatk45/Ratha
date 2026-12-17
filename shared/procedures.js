// RATHA — maintenance procedures (generic heavy-diesel practice; illustrative values for a fictional fleet).
// Each step targets a named 3D part `component.part` so it can be highlighted, animated,
// and — in Assess mode — must be identified by the trainee.
export const SKILLS = [
  { id: 'safety', name: 'Safety & LOTO' },
  { id: 'engine', name: 'Engine mechanical' },
  { id: 'fuel_air', name: 'Fuel & air' },
  { id: 'cooling', name: 'Cooling' },
  { id: 'electrical', name: 'Electrical' },
  { id: 'hydraulics', name: 'Hydraulics' },
  { id: 'drivetrain', name: 'Drivetrain' },
  { id: 'running', name: 'Running gear' },
];

const UP = [0, 1, 0], OUT = [0, 0, 1], SIDE = [1, 0, 0];

export const PROCEDURES = [
  {
    id: 'P-SAFE-00', title: 'Pre-maintenance safety & lock-out / tag-out', comp: 'electrical', skill: 'safety', level: 1, mins: 10, faults: [],
    summary: 'Mandatory zero-energy state before any work: chock, shut down, isolate, bleed stored energy, verify.',
    tools: ['Wheel chocks ×2', 'LOTO padlock & DANGER tag', 'PPE: gloves, eye protection'],
    steps: [
      { t: 'Park on level hard standing, apply the parking brake and chock the wheels/tracks front and rear.', part: 'running.wheels', act: 'operate', tool: 'Wheel chocks ×2',
        warn: 'Never work under a vehicle supported only by its suspension or a jack. Use rated stands.' },
      { t: 'Stop the engine and let it idle-down; allow the turbocharger to spool down before opening any panel.', part: 'engine.block', act: 'verify',
        caution: 'Turbocharger and exhaust surfaces exceed 400 °C immediately after shutdown.' },
      { t: 'Turn the battery master switch OFF, remove the key, fit your personal padlock and DANGER tag.', part: 'electrical.master_switch', act: 'operate', tool: 'LOTO padlock & tag',
        note: 'One lock per person working on the vehicle. Only the person who fitted a lock may remove it.' },
      { t: 'Open the accumulator bleed valve and discharge stored hydraulic pressure until the gauge reads zero.', part: 'hydraulics.accumulator', act: 'operate', spec: 'Gauge 0 bar',
        warn: 'Accumulators store energy with the engine off. A pinhole jet of hydraulic fluid can inject through skin.' },
      { t: 'Verify zero energy: attempt a start (no crank), operate steering/ramp (no movement), re-check the gauge.', part: 'electrical.master_switch', act: 'verify' },
    ],
  },
  {
    id: 'P-AIRF-01', title: 'Air cleaner element replacement', comp: 'aircleaner', skill: 'fuel_air', level: 1, mins: 25, faults: ['AIRF'],
    summary: 'Restores intake airflow when the restriction indicator reaches the red band. Most frequent service in desert ops.',
    tools: ['Lint-free cloth', 'Inspection lamp', 'New primary element'],
    steps: [
      { t: 'Read the restriction indicator on the air-cleaner outlet. Red band visible = service required.', part: 'aircleaner.restriction_gauge', act: 'inspect', spec: 'Service at ≥ 6.2 kPa (25 inH₂O)' },
      { t: 'Release the four over-centre clamps and lift off the housing cover.', part: 'aircleaner.cover', act: 'remove', anim: { dir: UP, dist: 0.35 } },
      { t: 'Withdraw the primary element with a gentle rotating motion so dust does not fall into the clean side.', part: 'aircleaner.element', act: 'remove', anim: { dir: UP, dist: 0.6 },
        caution: 'Never tap or blow out a paper element with compressed air in the field — it perforates the media.' },
      { t: 'Wipe the housing interior and inspect the intake duct and hose clamps for cracks or loose fit.', part: 'aircleaner.intake_duct', act: 'inspect', tool: 'Lint-free cloth' },
      { t: 'Inspect the new element seal and pleats against a lamp, then install it fully seated.', part: 'aircleaner.element', act: 'install', tool: 'Inspection lamp' },
      { t: 'Refit the cover with the arrow pointing up and secure all four clamps.', part: 'aircleaner.cover', act: 'install' },
      { t: 'Press the reset button on the restriction indicator and record the change against engine hours.', part: 'aircleaner.restriction_gauge', act: 'operate', note: 'Trend restriction readings — a fast rise means a damaged pre-cleaner.' },
    ],
  },
  {
    id: 'P-COOL-02', title: 'Cooling system pressure test & hose replacement', comp: 'cooling', skill: 'cooling', level: 2, mins: 45, faults: ['COOL'],
    summary: 'Locates coolant loss by pressurising the circuit, then replaces the failed upper hose and restores the system.',
    tools: ['Cooling-system pressure tester', 'Hose-clamp pliers', 'Approved drain container', '50/50 glycol'],
    steps: [
      { t: 'Confirm coolant temperature is below 50 °C before touching the pressure cap.', part: 'cooling.cap', act: 'verify', spec: '< 50 °C',
        warn: 'Opening a hot pressurised cooling system causes severe scalding.' },
      { t: 'Turn the pressure cap to the first detent to vent, then remove it.', part: 'cooling.cap', act: 'remove', anim: { dir: UP, dist: 0.25 } },
      { t: 'Fit the pressure tester to the header tank and pump to rated cap pressure.', part: 'cooling.header_tank', act: 'measure', tool: 'Pressure tester', spec: '1.2 bar; hold 10 min with < 0.1 bar drop' },
      { t: 'While pressurised, inspect the upper hose, clamps and radiator core for drips or seepage.', part: 'cooling.upper_hose', act: 'inspect' },
      { t: 'Release pressure and drain coolant below hose level into the approved container.', part: 'cooling.lower_hose', act: 'operate',
        caution: 'Glycol is toxic to people and animals. Collect and dispose of as hazardous waste.' },
      { t: 'Loosen the clamps and remove the leaking upper hose.', part: 'cooling.upper_hose', act: 'remove', tool: 'Hose-clamp pliers', anim: { dir: UP, dist: 0.4 } },
      { t: 'Fit the new hose fully onto both spigots and torque the clamps.', part: 'cooling.upper_hose', act: 'install', spec: 'Clamp torque 5 N·m' },
      { t: 'Refill with 50/50 glycol, bleed air, run until the thermostat opens and re-check the level.', part: 'cooling.header_tank', act: 'verify', spec: 'Thermostat opens at 82 °C' },
      { t: 'Inspect radiator fins for dust packing; clean with low-pressure air from the fan side.', part: 'cooling.radiator', act: 'clean', note: 'Packed fins cause the same high-temperature symptom as coolant loss.' },
    ],
  },
  {
    id: 'P-BATT-03', title: 'Battery bank load test & replacement', comp: 'electrical', skill: 'electrical', level: 1, mins: 30, faults: ['BATT'],
    summary: 'Tests each 12 V battery of the 24 V bank under load and replaces a failed unit safely.',
    tools: ['Digital multimeter', 'Carbon-pile load tester', 'Insulated 13 mm spanner', 'Lifting strap'],
    steps: [
      { t: 'Confirm the master switch is OFF and locked out.', part: 'electrical.master_switch', act: 'verify' },
      { t: 'Measure the open-circuit voltage of each battery.', part: 'electrical.battery_1', act: 'measure', tool: 'Multimeter', spec: '≥ 12.6 V each (≥ 25.2 V bank)' },
      { t: 'Load-test each battery at half its cold-cranking rating for 15 seconds.', part: 'electrical.battery_2', act: 'measure', tool: 'Carbon-pile tester', spec: 'Must stay ≥ 9.6 V at ½ CCA for 15 s' },
      { t: 'Disconnect the NEGATIVE terminal first, then the positive.', part: 'electrical.terminals', act: 'remove', tool: 'Insulated 13 mm spanner', anim: { dir: UP, dist: 0.2 },
        warn: 'Removing positive first risks a dead short through the spanner to the hull.' },
      { t: 'Remove the hold-down and lift out the failed battery with the strap.', part: 'electrical.battery_1', act: 'remove', anim: { dir: UP, dist: 0.5 },
        caution: 'Each battery weighs about 40 kg and contains sulphuric acid.' },
      { t: 'Clean terminals, fit the new battery, connect positive first then negative.', part: 'electrical.terminals', act: 'install', spec: 'Terminal torque 8 N·m + anti-corrosion grease' },
      { t: 'Start the engine and verify alternator charging voltage.', part: 'electrical.alternator', act: 'verify', spec: '27.6–28.4 V at 1500 rpm' },
    ],
  },
  {
    id: 'P-INJ-04', title: 'Injector removal, inspection & refit', comp: 'fuel', skill: 'fuel_air', level: 3, mins: 90, faults: ['INJ'],
    summary: 'Removes a suspect common-rail injector, checks it on the test stand and refits with new seals.',
    tools: ['10 mm socket', '17 mm flare-nut spanner', 'Injector puller', 'Injector test stand', 'Blanking caps'],
    steps: [
      { t: 'Lock out and wait 5 minutes after shutdown for rail pressure to decay.', part: 'fuel.rail', act: 'verify',
        warn: 'Common-rail systems run up to 1800 bar. Never search for a leak by hand.' },
      { t: 'Remove the valve cover on the affected bank.', part: 'engine.valve_cover_l', act: 'remove', tool: '10 mm socket', anim: { dir: UP, dist: 0.35 } },
      { t: 'Disconnect the high-pressure pipe and immediately cap every open port.', part: 'fuel.rail', act: 'remove', tool: '17 mm flare-nut spanner', anim: { dir: UP, dist: 0.25 },
        caution: 'Dirt the size of a hair destroys injector nozzles. Cap every open fuel port.' },
      { t: 'Remove the clamp bolt and extract the injector with the puller.', part: 'fuel.injectors', act: 'remove', tool: 'Injector puller', anim: { dir: UP, dist: 0.5 } },
      { t: 'Inspect the nozzle for carbon and erosion; check opening pressure and spray on the test stand.', part: 'fuel.injectors', act: 'inspect', tool: 'Test stand', spec: 'Opening pressure ±5 % of spec, no dribble' },
      { t: 'Fit a new copper sealing washer, install the injector and torque the clamp.', part: 'fuel.injectors', act: 'install', spec: 'Clamp 28 N·m' },
      { t: 'Reconnect the HP pipe with a new olive.', part: 'fuel.rail', act: 'install', spec: 'Pipe nut 30 N·m' },
      { t: 'Refit the valve cover, prime the fuel system and run an injector balance test.', part: 'engine.valve_cover_l', act: 'install' },
    ],
  },
  {
    id: 'P-TURBO-05', title: 'Turbocharger inspection', comp: 'turbo', skill: 'engine', level: 2, mins: 40, faults: ['TURBO'],
    summary: 'Checks the compressor wheel, shaft play and oil supply to confirm or rule out turbo failure.',
    tools: ['Torch & mirror', 'Dial indicator with magnetic base', 'Boost gauge'],
    steps: [
      { t: 'Lock out and allow 30 minutes for the turbo to cool.', part: 'turbo.turbine_housing', act: 'verify', caution: 'Turbine housing can exceed 600 °C in service.' },
      { t: 'Remove the intake duct from the compressor inlet.', part: 'aircleaner.intake_duct', act: 'remove', anim: { dir: SIDE, dist: 0.35 } },
      { t: 'Inspect the compressor wheel for blade damage, rub marks and oil wetting.', part: 'turbo.compressor_housing', act: 'inspect', tool: 'Torch & mirror' },
      { t: 'Measure axial shaft play with the dial indicator.', part: 'turbo.compressor_housing', act: 'measure', tool: 'Dial indicator', spec: 'Axial play ≤ 0.10 mm' },
      { t: 'Measure radial play at the compressor nut.', part: 'turbo.compressor_housing', act: 'measure', spec: 'Radial play ≤ 0.50 mm' },
      { t: 'Check the oil feed line for kinks, coking or restriction.', part: 'turbo.oil_feed', act: 'inspect', note: 'Oil starvation is the leading cause of turbo bearing failure.' },
      { t: 'Inspect the V-band clamp and exhaust side for cracks and soot trails.', part: 'turbo.clamp', act: 'inspect' },
      { t: 'Refit the intake duct and run a boost test under load.', part: 'aircleaner.intake_duct', act: 'install', spec: 'Boost ≥ 1.8 bar at rated load' },
    ],
  },
  {
    id: 'P-HYD-06', title: 'Hydraulic leak isolation & accumulator check', comp: 'hydraulics', skill: 'hydraulics', level: 2, mins: 50, faults: ['HYD'],
    summary: 'Finds and fixes pressure loss in the steering / turret-drive hydraulic circuit.',
    tools: ['Gauge 0–250 bar', 'Nitrogen charging kit', 'Cardboard sheet', 'Torch'],
    steps: [
      { t: 'Lock out and fully discharge the accumulator.', part: 'hydraulics.accumulator', act: 'operate',
        warn: 'Stored hydraulic energy can move actuators and inject fluid through skin.' },
      { t: 'Check reservoir level and fluid condition.', part: 'hydraulics.reservoir', act: 'inspect', spec: 'Between MIN/MAX; clear, not milky' },
      { t: 'Clean the lines, then inspect hoses and fittings for weeps.', part: 'hydraulics.lines', act: 'inspect', tool: 'Cardboard, torch',
        warn: 'Use cardboard — never your hand — to find pinhole leaks.' },
      { t: 'Install the test gauge on the pump outlet port and read system pressure.', part: 'hydraulics.pump', act: 'measure', tool: 'Gauge 0–250 bar', spec: '180 ± 10 bar at 1500 rpm' },
      { t: 'Check accumulator nitrogen pre-charge.', part: 'hydraulics.accumulator', act: 'measure', tool: 'Charging kit', spec: '90 bar N₂ at 20 °C',
        caution: 'Dry nitrogen only — never oxygen or compressed air.' },
      { t: 'Replace the leaking hose and torque the fittings.', part: 'hydraulics.lines', act: 'install', spec: 'JIC fitting: 1.5 flats past finger-tight' },
      { t: 'Top up, bleed, and function-test steering / turret drive.', part: 'hydraulics.reservoir', act: 'verify' },
    ],
  },
  {
    id: 'P-TRANS-07', title: 'Transmission oil & filter service', comp: 'transmission', skill: 'drivetrain', level: 2, mins: 60, faults: ['TRANS'],
    summary: 'Services the powershift transmission and reads the evidence of clutch-pack wear.',
    tools: ['Filter wrench', 'Gauntlets', 'Oil sample bottle', 'Tachometer'],
    steps: [
      { t: 'Warm the transmission to operating temperature, then lock out.', part: 'transmission.gearbox', act: 'verify', spec: '≈ 80 °C oil' },
      { t: 'Check level and condition on the dipstick. Dark oil or burnt smell suggests clutch wear.', part: 'transmission.dipstick_t', act: 'inspect' },
      { t: 'Drain the oil and take a mid-stream sample for analysis.', part: 'transmission.oil_pan_t', act: 'operate', caution: 'Hot oil — wear gauntlets and a face shield.' },
      { t: 'Remove the transmission filter.', part: 'transmission.filter_t', act: 'remove', tool: 'Filter wrench', anim: { dir: [0, -1, 0], dist: 0.35 } },
      { t: 'Cut open and inspect the filter media for friction material and metal.', part: 'transmission.filter_t', act: 'inspect', note: 'Bronze-coloured flakes point to clutch-pack wear.' },
      { t: 'Fit the new filter and refill to the correct level.', part: 'transmission.filter_t', act: 'install', spec: 'Hand-tight + ¾ turn' },
      { t: 'Perform a stall-speed test and record the result.', part: 'transmission.gearbox', act: 'measure', tool: 'Tachometer', spec: 'Stall 1950–2150 rpm' },
    ],
  },
  {
    id: 'P-SUSP-08', title: 'Track tension & suspension check', comp: 'running', skill: 'running', level: 2, mins: 40, faults: ['SUSP'],
    summary: 'Measures and restores track tension / strut pressure to prevent a thrown track or uneven ride.',
    tools: ['Straight edge & tape', 'Grease gun', 'Strut charging kit'],
    steps: [
      { t: 'Park on level ground and lock out.', part: 'running.wheels', act: 'verify' },
      { t: 'Measure track sag (or strut pressures on wheeled variants).', part: 'running.tensioner', act: 'measure', tool: 'Straight edge, tape', spec: 'Sag 35–45 mm between 2nd and 3rd roller' },
      { t: 'Inspect suspension units for oil leaks and bump-stop damage.', part: 'running.suspension', act: 'inspect' },
      { t: 'Adjust tension by pumping grease into the tensioner cylinder.', part: 'running.tensioner', act: 'operate', tool: 'Grease gun',
        warn: 'Never loosen the tensioner fitting more than one turn — grease under very high pressure can eject it.' },
      { t: 'Recharge struts so left/right pressures match.', part: 'running.suspension', act: 'operate', tool: 'Charging kit', spec: 'Equal within 5 %' },
      { t: 'Road-test and re-measure.', part: 'running.wheels', act: 'verify' },
    ],
  },
  {
    id: 'P-BRG-09', title: 'Oil sampling & bearing condition assessment', comp: 'engine', skill: 'engine', level: 3, mins: 60, faults: ['BRG'],
    summary: 'Combines oil analysis, filter inspection and vibration spectrum to judge main-bearing health.',
    tools: ['Sample pump & bottle', 'Accelerometer + FFT analyser', 'Filter cutter', 'Engine support beam'],
    steps: [
      { t: 'Run the engine to operating temperature, then lock out.', part: 'engine.block', act: 'verify' },
      { t: 'Take a mid-stream oil sample from the sample valve near the filter head.', part: 'engine.oil_filter', act: 'operate', tool: 'Sample pump & bottle', note: 'Label with hull number and engine hours.' },
      { t: 'Check oil level and look for fuel or coolant dilution on the dipstick.', part: 'engine.dipstick', act: 'inspect' },
      { t: 'Mount the accelerometer on the block over the main-bearing line and record a spectrum at 1500 rpm.', part: 'engine.block', act: 'measure', tool: 'Accelerometer + FFT', spec: 'Overall < 4.5 mm/s (ISO 10816 zone B)' },
      { t: 'Remove the oil filter, cut it open and inspect for bearing material.', part: 'engine.oil_filter', act: 'remove', tool: 'Filter cutter', anim: { dir: OUT, dist: 0.35 } },
      { t: 'If wear metals are high, drop the oil pan and inspect the main-bearing caps.', part: 'engine.oil_pan', act: 'remove', tool: 'Engine support beam', anim: { dir: [0, -1, 0], dist: 0.4 } },
      { t: 'Decide: scored shells → engine to second-line workshop; record findings.', part: 'engine.block', act: 'verify',
        warn: 'Do not run an engine with suspected bearing failure — seizure can destroy the block.' },
    ],
  },
];

export const PROC_BY_ID = Object.fromEntries(PROCEDURES.map(p => [p.id, p]));
export const ACT_VERB = { remove: 'Remove', install: 'Install', inspect: 'Inspect', measure: 'Measure', operate: 'Operate', verify: 'Verify', clean: 'Clean' };

/** Auto-generated spec question for a step (correct spec + 2 distractors from other steps). */
export function specQuestion(proc, idx, rng = Math.random) {
  const s = proc.steps[idx];
  if (!s.spec) return null;
  const pool = PROCEDURES.flatMap(p => p.steps).map(x => x.spec).filter(x => x && x !== s.spec);
  const opts = [s.spec];
  while (opts.length < 3 && pool.length) { const c = pool.splice(Math.floor(rng() * pool.length), 1)[0]; if (!opts.includes(c)) opts.push(c); }
  for (let i = opts.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [opts[i], opts[j]] = [opts[j], opts[i]]; }
  return { q: 'Which specification applies to this step?', options: opts, answer: opts.indexOf(s.spec) };
}
