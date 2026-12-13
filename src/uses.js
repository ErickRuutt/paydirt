// Single catalog of development project types across Paydirt: project setup, brief compiler,
// zoning resolution (zoning_rules + WA Zoning Atlas), AI zoning reader, fit statements and Developer Sentiment.
// Every project type is a first-class citizen; no type is special-cased as the default.

export const USES = [
  {
    key: 'multifamily',
    label: 'Multifamily housing',
    phrase: 'multifamily housing',
    atlasKeys: ['residential'],
    atlasMode: 'any',
    kinds: ['residential', 'mixed'],
    zoningDesc: 'multifamily residential housing (apartments, townhomes, or multi-unit residential buildings)',
  },
  {
    key: 'homes',
    label: 'Single-family homes or a subdivision',
    phrase: 'single-family homes',
    atlasKeys: ['residential'],
    atlasMode: 'any',
    kinds: ['residential'],
    zoningDesc: 'single-family detached homes or a residential subdivision',
  },
  {
    key: 'hotel',
    label: 'Hotel or lodging',
    phrase: 'a hotel',
    atlasKeys: [],
    atlasMode: 'any',
    kinds: ['commercial', 'mixed'],
    zoningDesc: 'a hotel, motel, or commercial lodging facility',
  },
  {
    key: 'retail',
    label: 'Retail, a plaza or a shopping center',
    phrase: 'a retail center',
    atlasKeys: ['retail'],
    atlasMode: 'any',
    kinds: ['commercial', 'mixed'],
    zoningDesc: 'retail stores, restaurants, a retail plaza, or a shopping center',
  },
  {
    key: 'commercial',
    label: 'Office or commercial space',
    phrase: 'commercial space',
    atlasKeys: ['office', 'retail'],
    atlasMode: 'any',
    kinds: ['commercial', 'mixed'],
    zoningDesc: 'general office or commercial business space',
  },
  {
    key: 'mixed',
    label: 'Mixed-use (housing over shops)',
    phrase: 'a mixed-use building',
    atlasKeys: ['residential', 'retail'],
    atlasMode: 'both',
    kinds: ['mixed', 'commercial'],
    zoningDesc: 'a mixed-use building combining residential housing with retail or commercial space',
  },
  {
    key: 'industrial',
    label: 'Industrial or warehouse',
    phrase: 'a warehouse',
    atlasKeys: ['warehouse', 'light_industrial'],
    atlasMode: 'any',
    kinds: ['industrial'],
    zoningDesc: 'a warehouse, distribution center, or light industrial facility',
  },
  {
    key: 'storage',
    label: 'Self-storage',
    phrase: 'self-storage',
    atlasKeys: [],
    atlasMode: 'any',
    kinds: ['commercial', 'industrial'],
    zoningDesc: 'a self-storage or mini-warehouse facility',
  },
  {
    key: 'gas',
    label: 'Gas station or convenience store',
    phrase: 'a gas station',
    atlasKeys: [],
    atlasMode: 'any',
    kinds: ['commercial'],
    zoningDesc: 'a gas station, fueling station, or convenience store with fuel pumps',
  },
  {
    key: 'garage',
    label: 'Parking garage or lot',
    phrase: 'a parking garage',
    atlasKeys: [],
    atlasMode: 'any',
    kinds: ['commercial', 'mixed'],
    zoningDesc: 'a commercial parking garage or surface parking lot',
  },
  {
    key: 'sports_facility',
    label: 'Sports facility',
    phrase: 'a sports facility',
    atlasKeys: [],
    atlasMode: 'any',
    kinds: ['commercial', 'rural'],
    zoningDesc: 'an indoor athletic facility (courts, turf, training) together with outdoor sports fields rented to teams and the public, run as a business or nonprofit',
  },
  {
    key: 'farm',
    label: 'Farm or agricultural use',
    phrase: 'a farm',
    atlasKeys: ['agriculture'],
    atlasMode: 'any',
    kinds: ['rural', 'resource'],
    zoningDesc: 'farming, agriculture, or agricultural production',
  },
];

export const USE_BY_KEY = Object.fromEntries(USES.map((u) => [u.key, u]));
export const USE_KEYS = USES.map((u) => u.key);
export const USE_TYPES = Object.fromEntries(USES.map((u) => [u.key, u.label]));
export const USE_PHRASES = Object.fromEntries(USES.map((u) => [u.key, u.phrase]));
export const USE_KINDS = Object.fromEntries(USES.map((u) => [u.key, u.kinds]));

// Safe key for storing a custom ("Something else") use in zoning_rules.
export function customUseKey(text) {
  const slug = String(text ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 32);
  return slug ? `custom:${slug}` : null;
}

// Resolve a project spec's primary development type into one consistent object.
// Handles:
//   - standard catalog uses: spec.uses = [{ use: 'multifamily', role: 'primary' }]
//   - custom typed-in uses:  spec.uses = [{ use: 'custom', label: 'a car wash', role: 'primary' }]
//   - legacy specs saved before use-agnostic zoning, which carried a default 'sports_facility'
//     alongside pending.other_use_zoning ("zoning that allows <use>").
export function projectUseInfo(spec) {
  const reqs = spec?.requirements ?? [];
  const prefs = spec?.preferences ?? [];
  const primary = spec?.uses?.[0] ?? null;
  const saved = primary?.use ?? null;
  const explicitLegacySports = [...reqs, ...prefs].some((x) => x.field === 'zoning.sports_facility');
  const noted = (spec?.pending ?? []).find((x) => x.key === 'other_use_zoning')?.value?.replace(/^zoning that allows /i, '').trim() || null;

  // Legacy project: old normalizeSpec filled uses=['sports_facility'] even for non-sports projects,
  // while storing the real use in pending.other_use_zoning.
  if (noted && (!saved || (saved === 'sports_facility' && !explicitLegacySports))) {
    const matched = USES.find((u) => u.phrase.toLowerCase() === noted.toLowerCase() || u.label.toLowerCase() === noted.toLowerCase());
    if (matched) return { ...matched, isCustom: false };
    return { key: customUseKey(noted), rawKey: 'custom', label: noted, phrase: noted, atlasKeys: [], atlasMode: 'any', kinds: [], zoningDesc: noted, isCustom: true };
  }

  if (saved && USE_BY_KEY[saved]) return { ...USE_BY_KEY[saved], isCustom: false };

  if (saved === 'custom' && primary?.label) {
    const label = String(primary.label).trim();
    return { key: customUseKey(label), rawKey: 'custom', label, phrase: label, atlasKeys: [], atlasMode: 'any', kinds: [], zoningDesc: label, isCustom: true };
  }

  if (saved && saved !== 'custom') {
    const phrase = String(saved).replace(/_/g, ' ');
    return { key: customUseKey(saved), rawKey: saved, label: phrase, phrase, atlasKeys: [], atlasMode: 'any', kinds: [], zoningDesc: phrase, isCustom: true };
  }

  return { key: null, rawKey: null, label: 'your use', phrase: 'your use', atlasKeys: [], atlasMode: 'any', kinds: [], zoningDesc: null, isCustom: false };
}

// Client-facing catalog so the UI uses the exact same list as the server.
export const CLIENT_USES = USES.map(({ key, label, phrase, atlasKeys, kinds }) => ({
  key, label, phrase, hasAtlas: atlasKeys.length > 0, kinds,
}));
