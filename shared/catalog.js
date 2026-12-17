// RATHA — domain catalogue (fictional, generic vehicles; no real-world specifications).
// Shared by server, browser and the ML training pipeline.

export const VEHICLE_TYPES = {
  APC: {
    id: 'APC', name: 'ATLAS 8×8', role: 'Wheeled Armoured Personnel Carrier',
    crew: '3 + 8 dismounts', mass: '26 t (sim)', engine: 'V8 turbo-diesel · 550 hp (sim)',
    drive: '8×8 permanent AWD, independent hydropneumatic suspension',
    blurb: 'Fast wheeled carrier for mechanised infantry. Powerpack front-right, crew compartment and ramp at the rear.',
  },
  MBT: {
    id: 'MBT', name: 'BASTION', role: 'Main Battle Tank',
    crew: '4', mass: '58 t (sim)', engine: 'V12 turbo-diesel · 1500 hp (sim)',
    drive: 'Tracked, torsion-bar running gear, rear sprocket drive',
    blurb: 'Heavy tracked tank. Rear-mounted powerpack, hydraulic turret drive, 7 road wheels per side.',
  },
  TRK: {
    id: 'TRK', name: 'MULE 4×4', role: 'Tactical Logistics Truck',
    crew: '2', mass: '14 t (sim)', engine: 'I6 turbo-diesel · 330 hp (sim)',
    drive: '4×4 selectable, leaf-spring suspension',
    blurb: 'Medium cargo truck for forward resupply. Bonneted engine, canvas cargo body.',
  },
};

export const COMPONENTS = [
  { id: 'engine', code: 'ENG', name: 'Diesel Engine', icon: 'cog',
    desc: 'Turbocharged V-configuration diesel. Converts fuel to torque for the drivetrain, hydraulic pump and alternator.',
    parts: ['block', 'valve_cover_l', 'valve_cover_r', 'oil_pan', 'oil_filter', 'dipstick', 'flywheel_housing'] },
  { id: 'turbo', code: 'TRB', name: 'Turbocharger', icon: 'fan',
    desc: 'Exhaust-driven compressor that raises intake manifold pressure (boost) for power density.',
    parts: ['turbine_housing', 'compressor_housing', 'clamp', 'oil_feed'] },
  { id: 'aircleaner', code: 'AIR', name: 'Air Intake & Filter', icon: 'wind',
    desc: 'Two-stage air cleaner: cyclonic pre-cleaner plus paper safety element. Critical in dusty terrain.',
    parts: ['housing', 'cover', 'element', 'restriction_gauge', 'intake_duct'] },
  { id: 'fuel', code: 'FUL', name: 'Fuel Injection', icon: 'droplet',
    desc: 'Common-rail injection: high-pressure pump, rail and one electronically controlled injector per cylinder.',
    parts: ['rail', 'injectors', 'hp_pump', 'fuel_filter'] },
  { id: 'cooling', code: 'CLG', name: 'Cooling System', icon: 'thermometer',
    desc: 'Pressurised glycol circuit: radiator core, hydrostatic fan, thermostat, upper/lower hoses and header tank.',
    parts: ['radiator', 'cap', 'upper_hose', 'lower_hose', 'fan', 'header_tank'] },
  { id: 'transmission', code: 'TRN', name: 'Transmission', icon: 'settings-2',
    desc: 'Automatic powershift gearbox with wet clutch packs, torque converter and integral oil cooler.',
    parts: ['bellhousing', 'gearbox', 'oil_pan_t', 'filter_t', 'dipstick_t'] },
  { id: 'electrical', code: 'ELC', name: 'Electrical & Batteries', icon: 'battery-charging',
    desc: '24 V DC system: lead-acid battery bank, belt-driven alternator, master switch and slave socket.',
    parts: ['battery_1', 'battery_2', 'terminals', 'alternator', 'master_switch'] },
  { id: 'hydraulics', code: 'HYD', name: 'Hydraulic System', icon: 'gauge',
    desc: 'Engine-driven pump, nitrogen accumulator and lines powering steering, ramp and turret drive.',
    parts: ['pump', 'accumulator', 'reservoir', 'lines'] },
  { id: 'running', code: 'RUN', name: 'Running Gear', icon: 'circle-dot',
    desc: 'Wheels/tracks, suspension units, hubs and track tensioners. Absorbs terrain loads.',
    parts: ['suspension', 'wheels', 'tensioner'] },
];

export const COMPONENT_BY_ID = Object.fromEntries(COMPONENTS.map(c => [c.id, c]));

// Sensors. 'op' sensors describe operating condition; the rest are health sensors.
// warn/crit thresholds are classical alarm limits (the ML works on residuals, not these).
export const SENSORS = [
  { id: 'rpm',      name: 'Engine speed',          unit: 'rpm',  op: true, comp: 'engine',      dp: 0 },
  { id: 'load',     name: 'Engine load',           unit: '%',    op: true, comp: 'engine',      dp: 0, scale: 100 },
  { id: 'amb',      name: 'Ambient temperature',   unit: '°C',   op: true, comp: null,          dp: 1 },
  { id: 'oil_t',    name: 'Oil temperature',       unit: '°C',   comp: 'engine',      dp: 1, warn: 112, crit: 122 },
  { id: 'oil_p',    name: 'Oil pressure',          unit: 'bar',  comp: 'engine',      dp: 2, low: true, warn: 2.4, crit: 1.8 },
  { id: 'cool_t',   name: 'Coolant temperature',   unit: '°C',   comp: 'cooling',     dp: 1, warn: 103, crit: 110 },
  { id: 'cool_lvl', name: 'Coolant level',         unit: '%',    comp: 'cooling',     dp: 0, low: true, warn: 82, crit: 70 },
  { id: 'egt',      name: 'Exhaust gas temp',      unit: '°C',   comp: 'turbo',       dp: 0, warn: 650, crit: 700 },
  { id: 'egt_sd',   name: 'Cylinder EGT spread',   unit: '°C',   comp: 'fuel',        dp: 0, warn: 45, crit: 65 },
  { id: 'boost',    name: 'Boost pressure',        unit: 'bar',  comp: 'turbo',       dp: 2 },
  { id: 'dp_air',   name: 'Intake restriction',    unit: 'kPa',  comp: 'aircleaner',  dp: 2, warn: 6.2, crit: 7.5 },
  { id: 'vib_hi',   name: 'Vibration HF 1–5 kHz',  unit: 'mm/s', comp: 'engine',      dp: 2, warn: 4.5, crit: 7.1 },
  { id: 'vib_lo',   name: 'Vibration LF 10–200 Hz',unit: 'mm/s', comp: 'running',     dp: 2, warn: 4.5, crit: 7.1 },
  { id: 'batt_v',   name: 'Cranking voltage',      unit: 'V',    comp: 'electrical',  dp: 2, low: true, warn: 19.5, crit: 18.2 },
  { id: 'hyd_p',    name: 'Hydraulic pressure',    unit: 'bar',  comp: 'hydraulics',  dp: 0, low: true, warn: 155, crit: 140 },
  { id: 'trans_t',  name: 'Transmission oil temp', unit: '°C',   comp: 'transmission',dp: 1, warn: 112, crit: 122 },
  { id: 'slip',     name: 'Clutch slip',           unit: '%',    comp: 'transmission',dp: 2, warn: 2.8, crit: 4.5 },
  { id: 'fuel',     name: 'Fuel rate',             unit: 'L/h',  comp: 'fuel',        dp: 1 },
  { id: 'susp',     name: 'Suspension imbalance',  unit: '%',    comp: 'running',     dp: 1, warn: 9, crit: 15 },
];
export const SENSOR_BY_ID = Object.fromEntries(SENSORS.map(s => [s.id, s]));
export const OP_SENSORS = SENSORS.filter(s => s.op).map(s => s.id);
export const HEALTH_SENSORS = SENSORS.filter(s => !s.op).map(s => s.id);

// Fault modes = ML classes. 'proc' links to the repair/inspection procedure.
export const FAULTS = [
  { id: 'NOM',   name: 'Nominal',                         comp: null,           proc: null,
    blurb: 'No degradation pattern detected.' },
  { id: 'BRG',   name: 'Main bearing wear',               comp: 'engine',       proc: 'P-BRG-09',
    blurb: 'Crankshaft main bearing shells wearing: rising high-frequency vibration, falling oil pressure. Risk of seizure.' },
  { id: 'COOL',  name: 'Coolant loss / radiator fouling', comp: 'cooling',      proc: 'P-COOL-02',
    blurb: 'Coolant escaping through a hose or core leak, or fins clogged with dust: coolant temperature climbs under load.' },
  { id: 'INJ',   name: 'Injector fouling',                comp: 'fuel',         proc: 'P-INJ-04',
    blurb: 'Carbon deposits on one or more injector nozzles: uneven cylinder EGTs, rough running, higher fuel burn.' },
  { id: 'AIRF',  name: 'Air filter clogging',             comp: 'aircleaner',   proc: 'P-AIRF-01',
    blurb: 'Dust loading of the filter element: intake restriction rises, boost and power fall, EGT climbs.' },
  { id: 'TURBO', name: 'Turbocharger degradation',        comp: 'turbo',        proc: 'P-TURBO-05',
    blurb: 'Worn turbo bearings or eroded compressor wheel: low boost, high EGT, whine, shaft play.' },
  { id: 'BATT',  name: 'Battery bank degradation',        comp: 'electrical',   proc: 'P-BATT-03',
    blurb: 'Sulphation / internal resistance rise: cranking voltage sags, slow starts, especially when cold.' },
  { id: 'HYD',   name: 'Hydraulic leak / pump wear',      comp: 'hydraulics',   proc: 'P-HYD-06',
    blurb: 'External leak or internal pump wear: system pressure decays, sluggish steering/turret drive.' },
  { id: 'TRANS', name: 'Clutch-pack wear',                comp: 'transmission', proc: 'P-TRANS-07',
    blurb: 'Friction plates glazing/wearing: clutch slip and transmission oil temperature rise, harsh shifts.' },
  { id: 'SUSP',  name: 'Suspension / track tension loss', comp: 'running',      proc: 'P-SUSP-08',
    blurb: 'Strut gas loss or track tension drop: ride imbalance, low-frequency vibration, risk of throwing a track.' },
];
export const FAULT_BY_ID = Object.fromEntries(FAULTS.map(f => [f.id, f]));
export const FAULT_IDS = FAULTS.map(f => f.id);

// Fleet roster (fictional unit).
export const FLEET = [
  { id: 'A01', type: 'APC', name: 'ATLAS-01', hull: '41A-2201', climate: 'desert',    mix: 'patrol' },
  { id: 'A02', type: 'APC', name: 'ATLAS-02', hull: '41A-2202', climate: 'desert',    mix: 'cross' },
  { id: 'A03', type: 'APC', name: 'ATLAS-03', hull: '41A-2207', climate: 'temperate', mix: 'patrol' },
  { id: 'A04', type: 'APC', name: 'ATLAS-04', hull: '41A-2210', climate: 'alpine',    mix: 'road' },
  { id: 'A05', type: 'APC', name: 'ATLAS-05', hull: '41A-2214', climate: 'temperate', mix: 'cross' },
  { id: 'B01', type: 'MBT', name: 'BASTION-01', hull: '62B-0911', climate: 'desert',  mix: 'combat' },
  { id: 'B02', type: 'MBT', name: 'BASTION-02', hull: '62B-0914', climate: 'desert',  mix: 'cross' },
  { id: 'B03', type: 'MBT', name: 'BASTION-03', hull: '62B-0920', climate: 'temperate', mix: 'combat' },
  { id: 'B04', type: 'MBT', name: 'BASTION-04', hull: '62B-0923', climate: 'alpine',  mix: 'cross' },
  { id: 'M01', type: 'TRK', name: 'MULE-01', hull: '18M-5502', climate: 'temperate', mix: 'road' },
  { id: 'M02', type: 'TRK', name: 'MULE-02', hull: '18M-5509', climate: 'desert',    mix: 'road' },
  { id: 'M03', type: 'TRK', name: 'MULE-03', hull: '18M-5511', climate: 'alpine',    mix: 'patrol' },
];

export const READINESS = {
  FMC: { label: 'FMC', name: 'Fully Mission Capable' },
  PMC: { label: 'PMC', name: 'Partially Mission Capable' },
  NMC: { label: 'NMC', name: 'Not Mission Capable' },
};

export const SIM = {
  DT_HOURS: 0.5,      // engine-hours per sample
  WINDOW: 24,         // samples per feature window (12 engine-hours)
  RUL_CAP: 300,       // hours; RUL targets are capped (piecewise-linear, as in C-MAPSS)
  DETECT_D: 0.1,      // damage above which a fault is considered present for labelling
};
