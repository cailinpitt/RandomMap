// One emoji per US state, standing in for a flag on the passport's state stamps.
export const STATE_EMOJI = {
  AL: '🚀', // Huntsville, Rocket City
  AK: '🫎',
  AZ: '🌵',
  AR: '💎', // Crater of Diamonds
  CA: '🌉',
  CO: '🏔️',
  CT: '🍕', // New Haven apizza
  DE: '🐔', // Blue Hen State
  FL: '🐊',
  GA: '🍑',
  HI: '🌺',
  ID: '🥔',
  IL: '🌭', // Chicago dog
  IN: '🏎️', // Indy 500
  IA: '🌽',
  KS: '🌻', // Sunflower State
  KY: '🐎',
  LA: '🎷',
  ME: '🦞',
  MD: '🦀',
  MA: '🫘', // Beantown
  MI: '🚗', // Motor City
  MN: '🛶', // 10,000 lakes
  MS: '🐟', // catfish
  MO: '🍖', // Kansas City barbecue
  MT: '🏞️', // Glacier
  NE: '🚂', // Union Pacific
  NV: '🎰',
  NH: '⛰️', // Mount Washington
  NJ: '🎡', // the boardwalk
  NM: '🌶️', // Hatch chile
  NY: '🗽',
  NC: '✈️', // First in Flight
  ND: '🌾',
  OH: '🌰', // Buckeye State
  OK: '🌪️',
  OR: '🦫', // Beaver State
  PA: '🔔', // Liberty Bell
  RI: '⛵', // Ocean State
  SC: '🌴', // Palmetto State
  SD: '🗿', // Mount Rushmore
  TN: '🎸',
  TX: '🤠',
  UT: '🐝', // Beehive State
  VT: '🍁',
  VA: '💕', // Virginia is for lovers
  WA: '🍎',
  WV: '⛏️',
  WI: '🧀',
  WY: '🦬',
}

export const stateEmoji = (code) => STATE_EMOJI[code] || '🇺🇸'
