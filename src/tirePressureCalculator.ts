// Breakpoint-pressure (Tom Anhalt "CPP") model, reverse-engineered from SILCA's
// published tire pressure calculator. Coefficients below are transcribed
// verbatim from that page's JS -- they are empirically fit constants, not
// derived from first principles, so don't "simplify" them without re-checking
// against the source.

export const SurfaceCondition = {
  NEW_PAVEMENT: 261,
  WORN_PAVEMENT: 246.5,
  POOR_PAVEMENT: 225,
  COBBLESTONE: 199,
  CAT1_GRAVEL: 235.5,
  CAT2_GRAVEL: 212.5,
  CAT3_GRAVEL: 187,
  CAT4_GRAVEL: 170,
  TRACK_INDOOR_WOOD: 354,
  TRACK_OUTDOOR_CONCRETE: 294,
} as const;

// Casing/puncture-resistance tier. SILCA's own page bundles this together
// with tube material into 4 options (high-performance tubeless/latex, mid-range
// tubeless/latex, mid-range butyl, puncture-resistant tubeless/latex) -- split
// here into an independent tier axis (matching SILCA's three tiers exactly)
// with tube material factored out into WheelSetup/TUBE_COEFFICIENT below.
export const TireCasingTier = {
  HIGH_PERFORMANCE: 1,
  MID_RANGE: 0.97,
  PUNCTURE_RESISTANT: 0.91,
} as const;

export interface WeightDistributionCoefficients {
  front: number;
  rear: number;
}

export const WeightDistributionByBikeType = {
  TRI_TT_TRACK: { front: 1, rear: 1 },
  ROAD: { front: 0.985, rear: 1.01 },
  GRAVEL: { front: 0.975, rear: 1.02 },
  MOUNTAIN: { front: 0.97, rear: 1.03 },
} as const satisfies Record<string, WeightDistributionCoefficients>;

export const WheelDiameter = {
  "700C": 622,
  "650B": 584,
  "650C": 571,
  "26in": 559,
} as const;

// Combines rim bead style and tube material -- not part of SILCA's own page
// (it has no rim/tube input at all), restored from TriLens' prior model
// since a bare >70psi caution can't represent per-rim/per-tire safety
// limits, and a bare tire-casing tier can't represent tube rolling
// resistance either. Only 4 of the theoretical 6 combinations exist:
// hookless rims are ETRTO-certified tubeless only (no major rim maker
// certifies a tube on hookless), so there's no HOOKLESS_LATEX_TUBE /
// HOOKLESS_BUTYL_TUBE -- any tube option here is implicitly on a hooked rim.
export const WheelSetup = {
  HOOKED_TUBELESS: "hooked_tubeless",
  HOOKLESS_TUBELESS: "hookless_tubeless",
  LATEX_TUBE: "latex_tube",
  BUTYL_TUBE: "butyl_tube",
} as const;

export type WheelSetupValue = (typeof WheelSetup)[keyof typeof WheelSetup];

// Tubeless removes tube-to-casing friction entirely (coefficient 1, same as
// TireCasingTier's own baseline -- no penalty). A latex tube reintroduces a
// little of that friction, butyl more. LATEX/BUTYL aren't SILCA-sourced --
// SILCA's own options only ever compare tube material at its mid-range tier
// (0.94 vs 0.97), never at the other two -- these are reasoned estimates,
// not published data.
export const TUBE_COEFFICIENT: Record<WheelSetupValue, number> = {
  [WheelSetup.HOOKED_TUBELESS]: 1,
  [WheelSetup.HOOKLESS_TUBELESS]: 1,
  [WheelSetup.LATEX_TUBE]: 0.99,
  [WheelSetup.BUTYL_TUBE]: 0.97,
};

// ETRTO hard safety limit for hookless (straight-side) rims -- above this,
// the tire bead can unseat under pressure. Used as the default when no
// per-wheel manual override is given.
export const HOOKLESS_MAX_BAR = 5;

export const PSI_PER_BAR = 14.5037738;
const ATMOSPHERIC_PRESSURE_PSI = 14.6959;
const CELSIUS_TO_KELVIN_OFFSET = 273.15;

// [maxTireWidth (exclusive upper bound), innerRimWidth]
const RIM_WIDTH_TIERS: [number, number][] = [
  [22, 15],
  [25, 17],
  [29, 19],
  [35, 21],
  [47, 23],
  [58, 25],
  [66, 30],
  [72, 35],
  [84, 45],
  [96, 55],
  [113, 76],
  [133, 94],
];

// Global bounds enforced on any tire width the calculator consumes, whether
// derived (label mode, via getInnerRimWidth's own tiers below) or entered
// directly (measured mode, see resolveMeasuredWidthMm) -- keeps both paths
// symmetric instead of only the label path being validated.
export const MIN_TIRE_WIDTH_MM = 18;
export const MAX_TIRE_WIDTH_MM = 132;

export function getInnerRimWidth(tireWidth: number): number {
  if (tireWidth < MIN_TIRE_WIDTH_MM) {
    throw new Error(`Invalid tire width: ${tireWidth}. Must be between ${MIN_TIRE_WIDTH_MM} and ${MAX_TIRE_WIDTH_MM}.`);
  }

  for (const [maxTireWidth, innerRimWidth] of RIM_WIDTH_TIERS) {
    if (tireWidth < maxTireWidth) {
      return innerRimWidth;
    }
  }

  throw new Error(`Invalid tire width: ${tireWidth}. Must be between ${MIN_TIRE_WIDTH_MM} and ${MAX_TIRE_WIDTH_MM}.`);
}

function adjustTireWidthForRim(tireWidth: number, innerRimWidth: number): number {
  return tireWidth + 0.4 * (innerRimWidth - getInnerRimWidth(tireWidth));
}

// Two ways to arrive at a wheel's actual mounted ("measured") tire width, the
// only width SILCA's formula consumes: either derive it from the nominal
// (sidewall) width + inner rim width via the adjustment above, or take a
// value the rider already measured themselves.
export type WheelWidthInput =
  | { mode: "label"; nominalTireWidthMm: number; innerRimWidthMm: number }
  | { mode: "measured"; measuredWidthMm: number };

export function resolveMeasuredWidthMm(input: WheelWidthInput): number {
  if (input.mode === "measured") {
    if (input.measuredWidthMm < MIN_TIRE_WIDTH_MM || input.measuredWidthMm > MAX_TIRE_WIDTH_MM) {
      throw new Error(
        `Invalid measured tire width: ${input.measuredWidthMm}. Must be between ${MIN_TIRE_WIDTH_MM} and ${MAX_TIRE_WIDTH_MM}.`
      );
    }
    return input.measuredWidthMm;
  }
  return adjustTireWidthForRim(input.nominalTireWidthMm, input.innerRimWidthMm);
}

export interface WheelInput {
  width: WheelWidthInput;
  // Manufacturer/tire-specific max pressure (bar), e.g. a 28mm tire rated to
  // 6.5 bar on a hooked rim vs a 30mm version of the same tire rated to only
  // 5.0 bar. Always takes priority over the wheel-setup default when set.
  maxPressureBarOverride?: number;
}

export interface TirePressureInput {
  systemWeightKg: number;
  wheelDiameterMm: number;
  front: WheelInput;
  rear: WheelInput;
  wheelSetup: WheelSetupValue;
  surfaceConditionK1: number;
  averageSpeedKmh: number;
  tireCasingTier: number;
  weightDistribution: WeightDistributionCoefficients;
}

export type PinchFlatRisk = "none" | "elevated" | "extreme";

export interface WheelPressureResult {
  psi: number;
  bar: number;
  measuredWidthMm: number;
  pinchFlatRisk: PinchFlatRisk;
  recommendedMinTireWidthMm: number | null;
  fallbackPsi: number | null;
  // SILCA's own flat, rim-agnostic caution.
  exceedsSafePressureLimit: boolean;
  // TriLens-only: resolved from wheel setup (ETRTO default) or a manual override.
  pressureLimitBar: number | null;
  exceedsPressureLimit: boolean;
}

export interface TirePressureResult {
  front: WheelPressureResult;
  rear: WheelPressureResult;
}

// speed calibration points re-expressed in km/h (1 mph = 1.609344 km/h) from
// SILCA's own (10mph -> 0.97) / (33mph -> 1.03) pair, since our speed field is
// a numeric km/h input rather than a bracket select.
const SPEED_COEFF_LOW = { kmh: 10 * 1.609344, coeff: 0.97 };
const SPEED_COEFF_HIGH = { kmh: 33 * 1.609344, coeff: 1.03 };

export function calcSpeedCoefficient(speedKmh: number): number {
  const { kmh: y0, coeff: x0 } = SPEED_COEFF_LOW;
  const { kmh: y1, coeff: x1 } = SPEED_COEFF_HIGH;
  return x0 + ((speedKmh - y0) / (y1 - y0)) * (x1 - x0);
}

function calcCPP(measuredWidthMm: number, wheelDiameterMm: number, K: number): number {
  const w = measuredWidthMm;
  const d = wheelDiameterMm;
  const num = (-0.00006 * w ** 3 + 0.0079 * w ** 2 - 0.4102 * w + 12.725) * -226.44;
  const denom = ((-0.5 * 9.81) / (K * (20 / w)) + (w + d / 2)) ** 2 - (w + d / 2) ** 2;
  return num / denom;
}

export function roundToNearestHalf(value: number): number {
  return Math.round(value * 2) / 2;
}

interface PinchFlatAssessment {
  risk: PinchFlatRisk;
  recommendedMinTireWidthMm: number | null;
  fallbackPsi: number | null;
}

function computePinchFlatAssessment(
  measuredWidthMm: number,
  weightKg: number,
  speedKmh: number,
  K: number,
  finalPsi: number
): PinchFlatAssessment {
  const w = measuredWidthMm;
  const speedMs = speedKmh / 3.6;

  const kineticEnergy = 0.5 * weightKg * speedMs ** 2;
  const impactEnergy = 0.5 * (0.8 * w) * Math.sqrt(K ** 2 - (0.8 * w) ** 2);
  const pinchFlatMargin = 2 * impactEnergy - kineticEnergy;

  const risk: PinchFlatRisk = pinchFlatMargin < -500 ? "extreme" : pinchFlatMargin <= 0 ? "elevated" : "none";

  if (risk === "none") {
    return { risk, recommendedMinTireWidthMm: null, fallbackPsi: null };
  }

  const widthNum1 = -2.56 * K ** 2;
  const widthSqrtTerm2 = 6.5536 * K ** 4;
  const widthSqrtTerm3 = 6.5536 * (-160000 - 800 * weightKg * speedMs ** 2 - weightKg ** 2 * speedMs ** 4);
  const widthNum = widthNum1 + Math.sqrt(widthSqrtTerm2 + widthSqrtTerm3);
  const recommendedMinTireWidthMm = Math.ceil(Math.sqrt(-widthNum / 3.2768));

  const fallbackPressureNum = Math.sqrt(
    (25 * weightKg ** 2 * speedMs ** 4 + 20000 * weightKg * speedMs ** 2 + 400000) / (64 * w ** 2) + 0.64 * w ** 2
  );
  const fallbackPsi = (fallbackPressureNum / K) * finalPsi;

  return { risk, recommendedMinTireWidthMm, fallbackPsi };
}

function resolvePressureLimitBar(wheelSetup: WheelSetupValue, maxPressureBarOverride?: number): number | null {
  if (maxPressureBarOverride !== undefined) {
    return maxPressureBarOverride;
  }
  if (wheelSetup === WheelSetup.HOOKLESS_TUBELESS) {
    return HOOKLESS_MAX_BAR;
  }
  return null;
}

function calculateWheelPressure(
  wheel: WheelInput,
  wheelDiameterMm: number,
  wheelSetup: WheelSetupValue,
  K: number,
  speedCoefficient: number,
  weightDistributionCoefficient: number,
  tireCoefficient: number,
  weightKg: number,
  speedKmh: number
): WheelPressureResult {
  const measuredWidthMm = resolveMeasuredWidthMm(wheel.width);
  const cpp = calcCPP(measuredWidthMm, wheelDiameterMm, K);
  const psi = cpp * speedCoefficient * weightDistributionCoefficient * tireCoefficient;
  const bar = psi / PSI_PER_BAR;

  const { risk, recommendedMinTireWidthMm, fallbackPsi } = computePinchFlatAssessment(
    measuredWidthMm,
    weightKg,
    speedKmh,
    K,
    psi
  );

  const pressureLimitBar = resolvePressureLimitBar(wheelSetup, wheel.maxPressureBarOverride);

  return {
    psi,
    bar,
    measuredWidthMm,
    pinchFlatRisk: risk,
    recommendedMinTireWidthMm,
    fallbackPsi,
    exceedsSafePressureLimit: roundToNearestHalf(psi) > 70,
    pressureLimitBar,
    exceedsPressureLimit: pressureLimitBar !== null && bar > pressureLimitBar,
  };
}

export function calculateTirePressure(input: TirePressureInput): TirePressureResult {
  const K = 0.5 * (input.systemWeightKg - 50) + input.surfaceConditionK1;
  const speedCoefficient = calcSpeedCoefficient(input.averageSpeedKmh);
  const tireCoefficient = input.tireCasingTier * TUBE_COEFFICIENT[input.wheelSetup];

  const front = calculateWheelPressure(
    input.front,
    input.wheelDiameterMm,
    input.wheelSetup,
    K,
    speedCoefficient,
    input.weightDistribution.front,
    tireCoefficient,
    input.systemWeightKg,
    input.averageSpeedKmh
  );
  const rear = calculateWheelPressure(
    input.rear,
    input.wheelDiameterMm,
    input.wheelSetup,
    K,
    speedCoefficient,
    input.weightDistribution.rear,
    tireCoefficient,
    input.systemWeightKg,
    input.averageSpeedKmh
  );

  return { front, rear };
}

// Ideal gas law (constant volume): pressure scales with absolute temperature.
// Given a target ride-time pressure, returns the gauge pressure to pump to
// right now so it settles at that target once the tire reaches ride
// temperature (e.g. pump low in a cool garage, tire warms up on a hot ride).
export function adjustPressureForPumpTemperature(
  targetRidePsi: number,
  pumpTempC: number,
  rideTempC: number
): number {
  const pumpTempKelvin = pumpTempC + CELSIUS_TO_KELVIN_OFFSET;
  const rideTempKelvin = rideTempC + CELSIUS_TO_KELVIN_OFFSET;
  const targetAbsolutePsi = targetRidePsi + ATMOSPHERIC_PRESSURE_PSI;
  const pumpAbsolutePsi = targetAbsolutePsi * (pumpTempKelvin / rideTempKelvin);
  return pumpAbsolutePsi - ATMOSPHERIC_PRESSURE_PSI;
}
