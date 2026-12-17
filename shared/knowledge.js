// RATHA — diagnostic knowledge base.
// Likelihoods P(observation positive | fault). Anything not listed gets the leak
// probability LEAK (observation reported although that fault is not the cause).
export const LEAK = 0.04;

// Prior fault frequencies (fleet maintenance history; sums to 1 across the 9 faults).
export const PRIORS = { BRG: 0.07, COOL: 0.16, INJ: 0.13, AIRF: 0.15, TURBO: 0.10, BATT: 0.15, HYD: 0.09, TRANS: 0.08, SUSP: 0.07 };

export const SYMPTOMS = [
  { id: 'overheat', label: 'Overheating / coolant temp warning', icon: 'thermometer',
    words: ['overheat', 'overheating', 'running hot', 'temperature high', 'temp gauge', 'hot engine', 'boiling', 'steam from', 'temp warning', 'coolant warning'],
    lik: { COOL: 0.9, AIRF: 0.15, TURBO: 0.12, BRG: 0.15, TRANS: 0.1, INJ: 0.08 } },
  { id: 'power_loss', label: 'Loss of power / sluggish', icon: 'trending-down',
    words: ['loss of power', 'losing power', 'loses power', 'power loss', 'lost power', 'no power', 'low power', 'no pull', 'struggles on hills', 'sluggish', 'feels weak', 'slow acceleration', 'underpowered', 'lacks power', 'down on power', 'cannot climb'],
    lik: { AIRF: 0.8, TURBO: 0.85, INJ: 0.65, TRANS: 0.35, BRG: 0.15, COOL: 0.1 } },
  { id: 'black_smoke', label: 'Black exhaust smoke', icon: 'cloud',
    words: ['black smoke', 'dark smoke', 'soot', 'smoking black'], lik: { AIRF: 0.75, INJ: 0.6, TURBO: 0.55 } },
  { id: 'white_smoke', label: 'White smoke / steam in exhaust', icon: 'cloud-fog',
    words: ['white smoke', 'steam in exhaust', 'white exhaust'], lik: { COOL: 0.35, INJ: 0.35 } },
  { id: 'blue_smoke', label: 'Blue-grey smoke (burning oil)', icon: 'cloud-drizzle',
    words: ['blue smoke', 'grey smoke', 'gray smoke', 'oil smoke', 'burning oil'], lik: { TURBO: 0.6, BRG: 0.15 } },
  { id: 'knock', label: 'Deep knocking from engine', icon: 'hammer',
    words: ['knock', 'knocking', 'rumble', 'thud', 'bottom end', 'rattle from engine'], lik: { BRG: 0.8, INJ: 0.2 } },
  { id: 'whine', label: 'High-pitched whine / whistle', icon: 'audio-lines',
    words: ['whine', 'whining', 'whistle', 'whistling', 'siren', 'high pitch', 'squeal'], lik: { TURBO: 0.75, HYD: 0.35, TRANS: 0.2 } },
  { id: 'oil_p_lamp', label: 'Low oil-pressure warning', icon: 'droplets',
    words: ['oil pressure', 'oil light', 'oil lamp', 'low oil'], lik: { BRG: 0.75 } },
  { id: 'hard_start', label: 'Hard start / slow cranking', icon: 'key-round',
    words: ['hard start', 'hard to start', 'slow crank', 'cranks slowly', "won't start", 'wont start', 'does not start', 'no start', 'difficult to start'],
    lik: { BATT: 0.9, INJ: 0.3, AIRF: 0.08 } },
  { id: 'dim_lights', label: 'Dim lights / electrical drop-outs', icon: 'lightbulb-off',
    words: ['dim', 'lights flicker', 'flickering', 'radio resets', 'battery warning', 'battery is weak', 'weak battery', 'flat battery', 'electrical fault', 'charging light'], lik: { BATT: 0.7 } },
  { id: 'coolant_puddle', label: 'Green/pink fluid, sweet smell', icon: 'droplet',
    words: ['coolant leak', 'green fluid', 'pink fluid', 'sweet smell', 'antifreeze', 'leaking coolant'], lik: { COOL: 0.65 } },
  { id: 'hyd_puddle', label: 'Red/amber oily fluid near lines', icon: 'droplet',
    words: ['hydraulic leak', 'red fluid', 'oily leak', 'hydraulic fluid', 'leaking hydraulic'], lik: { HYD: 0.7, TRANS: 0.12 } },
  { id: 'slow_turret', label: 'Sluggish steering / turret / ramp', icon: 'rotate-cw',
    words: ['heavy steering', 'slow turret', 'turret slow', 'ramp slow', 'steering stiff', 'sluggish steering', 'turret sluggish', 'traverse slow'], lik: { HYD: 0.85 } },
  { id: 'gear_slip', label: 'Gear slipping / flare on shifts', icon: 'chevrons-up-down',
    words: ['slipping', 'slips', 'flare', 'revs rise', 'gear slip', 'losing drive'], lik: { TRANS: 0.85 } },
  { id: 'harsh_shift', label: 'Harsh or delayed shifts', icon: 'zap',
    words: ['harsh shift', 'delayed shift', 'clunk', 'jerky', 'banging into gear'], lik: { TRANS: 0.65, HYD: 0.1 } },
  { id: 'burning_smell', label: 'Burning smell from drivetrain', icon: 'flame',
    words: ['burning smell', 'burnt smell', 'hot smell', 'smell of burning'], lik: { TRANS: 0.55, BRG: 0.15, COOL: 0.1 } },
  { id: 'rough_idle', label: 'Rough idle / misfire', icon: 'activity',
    words: ['rough idle', 'misfire', 'misfiring', 'shaking at idle', 'uneven running', 'stumble', 'hunting'], lik: { INJ: 0.85, AIRF: 0.15 } },
  { id: 'high_fuel', label: 'Higher fuel consumption', icon: 'fuel',
    words: ['fuel consumption', 'more fuel', 'thirsty', 'fuel economy', 'burning more fuel'], lik: { INJ: 0.6, AIRF: 0.55, TURBO: 0.45 } },
  { id: 'vibration', label: 'Vibration felt through hull', icon: 'waves',
    words: ['vibration', 'vibrates', 'vibrating', 'shaking', 'shudder'], lik: { SUSP: 0.6, BRG: 0.5, TRANS: 0.35, INJ: 0.25 } },
  { id: 'pulls_side', label: 'Pulls to one side / uneven ride', icon: 'move-diagonal',
    words: ['pulls to', 'pulling to', 'leaning', 'leans', 'uneven ride', 'bouncy', 'bouncing', 'track loose', 'loose track', 'sagging', 'ride height'], lik: { SUSP: 0.85 } },
];

export const TESTS = [
  { id: 'T_LEAK_VIS',  name: 'Under-hull visual leak inspection',   mins: 5,  comp: 'hydraulics',  pos: 'Fluid leak found',               neg: 'No leaks', lik: { COOL: 0.55, HYD: 0.6, TRANS: 0.2 }, tool: 'Inspection lamp, mirror' },
  { id: 'T_AIR_DP',    name: 'Air-filter restriction gauge',        mins: 5,  comp: 'aircleaner',  pos: 'Indicator in red zone',          neg: 'Green zone', lik: { AIRF: 0.92 }, tool: 'Restriction indicator' },
  { id: 'T_EGT_CYL',   name: 'Per-cylinder EGT check',              mins: 10, comp: 'fuel',        pos: 'Spread > 45 °C',                 neg: 'Even EGTs', lik: { INJ: 0.8, TURBO: 0.1 }, tool: 'Diagnostic laptop / IR thermometer' },
  { id: 'T_BATT_LOAD', name: 'Battery load test',                   mins: 10, comp: 'electrical',  pos: 'Drops below 19 V under load',    neg: 'Holds > 20 V', lik: { BATT: 0.93 }, tool: 'Carbon-pile load tester' },
  { id: 'T_VIB_FFT',   name: 'Vibration spectrum survey',           mins: 15, comp: 'engine',      pos: 'Bearing defect frequencies',     neg: 'Clean spectrum', lik: { BRG: 0.85, TURBO: 0.35, TRANS: 0.15, SUSP: 0.1 }, tool: 'Accelerometer + FFT analyser' },
  { id: 'T_BOOST',     name: 'Boost pressure test under load',      mins: 15, comp: 'turbo',       pos: 'Boost below spec',               neg: 'Boost in spec', lik: { TURBO: 0.9, AIRF: 0.6 }, tool: 'Boost gauge 0–3 bar' },
  { id: 'T_STALL',     name: 'Transmission stall-speed test',       mins: 15, comp: 'transmission',pos: 'Stall speed out of range',       neg: 'Within range', lik: { TRANS: 0.85, TURBO: 0.2, INJ: 0.15 }, tool: 'Tachometer, chocks' },
  { id: 'T_COOL_PRESS',name: 'Cooling-system pressure test',        mins: 20, comp: 'cooling',     pos: 'Pressure decays',                neg: 'Holds 1.2 bar', lik: { COOL: 0.92 }, tool: 'Cooling-system pressure tester' },
  { id: 'T_HYD_PRESS', name: 'Hydraulic system pressure test',      mins: 20, comp: 'hydraulics',  pos: 'Below 150 bar / decays',         neg: 'Within spec', lik: { HYD: 0.9 }, tool: 'Hydraulic test gauge 0–250 bar' },
  { id: 'T_SUSP',      name: 'Strut pressure & track tension check',mins: 20, comp: 'running',     pos: 'Out of tolerance',               neg: 'In tolerance', lik: { SUSP: 0.9 }, tool: 'Strut charging kit, tension gauge' },
  { id: 'T_TURBO_PLAY',name: 'Turbo shaft play check',              mins: 25, comp: 'turbo',       pos: 'Excess axial / radial play',     neg: 'Play within limits', lik: { TURBO: 0.85 }, tool: 'Dial indicator' },
  { id: 'T_INJ_BAL',   name: 'Injector balance / cylinder cut-out', mins: 30, comp: 'fuel',        pos: 'Cylinder imbalance',             neg: 'Balanced', lik: { INJ: 0.9 }, tool: 'Diagnostic laptop' },
  { id: 'T_OIL_SPEC',  name: 'Oil spectrographic analysis',         mins: 45, comp: 'engine',      pos: 'Elevated Fe / Cu / Pb',          neg: 'Wear metals normal', lik: { BRG: 0.9, TURBO: 0.2 }, tool: 'Oil sample kit, lab' },
];

export const SYMPTOM_BY_ID = Object.fromEntries(SYMPTOMS.map(s => [s.id, s]));
export const TEST_BY_ID = Object.fromEntries(TESTS.map(t => [t.id, t]));
