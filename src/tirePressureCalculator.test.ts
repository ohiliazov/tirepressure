import { describe, it, expect } from "vitest";
import {
  adjustPressureForPumpTemperature,
  calcSpeedCoefficient,
  calculateTirePressure,
  getInnerRimWidth,
  HOOKLESS_MAX_BAR,
  MAX_TIRE_WIDTH_MM,
  MIN_TIRE_WIDTH_MM,
  resolveMeasuredWidthMm,
  SurfaceCondition,
  TireCasingTier,
  WeightDistributionByBikeType,
  WheelDiameter,
  WheelSetup,
  type TirePressureInput,
  type WheelInput,
} from "./tirePressureCalculator";

const wheelLabel = (nominalTireWidthMm: number, innerRimWidthMm: number): WheelInput => ({
  width: { mode: "label", nominalTireWidthMm, innerRimWidthMm },
});

const FRONT_28C = wheelLabel(28, getInnerRimWidth(28));
const REAR_28C = wheelLabel(28, getInnerRimWidth(28));

const BASELINE: TirePressureInput = {
  systemWeightKg: 85, // ~187 lb rider + bike
  wheelDiameterMm: WheelDiameter["700C"],
  front: FRONT_28C,
  rear: REAR_28C,
  wheelSetup: WheelSetup.HOOKED_TUBELESS,
  surfaceConditionK1: SurfaceCondition.WORN_PAVEMENT,
  averageSpeedKmh: 30,
  tireCasingTier: TireCasingTier.HIGH_PERFORMANCE,
  weightDistribution: WeightDistributionByBikeType.ROAD,
};

describe("tirePressureCalculator", () => {
  describe("SurfaceCondition", () => {
    it("matches the SILCA reference K1 table", () => {

      expect(SurfaceCondition.NEW_PAVEMENT).toBe(261);
      expect(SurfaceCondition.WORN_PAVEMENT).toBe(246.5);
      expect(SurfaceCondition.POOR_PAVEMENT).toBe(225);
      expect(SurfaceCondition.COBBLESTONE).toBe(199);
      expect(SurfaceCondition.CAT1_GRAVEL).toBe(235.5);
      expect(SurfaceCondition.CAT2_GRAVEL).toBe(212.5);
      expect(SurfaceCondition.CAT3_GRAVEL).toBe(187);
      expect(SurfaceCondition.CAT4_GRAVEL).toBe(170);
      expect(SurfaceCondition.TRACK_INDOOR_WOOD).toBe(354);
      expect(SurfaceCondition.TRACK_OUTDOOR_CONCRETE).toBe(294);
    });
  });

  describe("WheelDiameter", () => {
    it("adds a 26in option alongside the existing road/gravel sizes", () => {

      expect(WheelDiameter["26in"]).toBe(559);
    });
  });

  describe("resolveMeasuredWidthMm", () => {
    it("in label mode, needs no adjustment when the rim matches the tire's own reference width", () => {

      const width = resolveMeasuredWidthMm({ mode: "label", nominalTireWidthMm: 28, innerRimWidthMm: getInnerRimWidth(28) });

      expect(width).toBeCloseTo(28, 5);
    });

    it("in label mode, widens the measured width when the rim is wider than the tire's reference rim", () => {

      const width = resolveMeasuredWidthMm({
        mode: "label",
        nominalTireWidthMm: 28,
        innerRimWidthMm: getInnerRimWidth(28) + 10,
      });

      expect(width).toBeGreaterThan(28);
    });

    it("in measured mode, returns the entered value unchanged", () => {

      const width = resolveMeasuredWidthMm({ mode: "measured", measuredWidthMm: 32 });

      expect(width).toBe(32);
    });

    it("in measured mode, preserves decimal precision", () => {

      const width = resolveMeasuredWidthMm({ mode: "measured", measuredWidthMm: 27.4 });

      expect(width).toBe(27.4);
    });

    it("in measured mode, throws for a width below the global minimum", () => {

      expect(() => resolveMeasuredWidthMm({ mode: "measured", measuredWidthMm: MIN_TIRE_WIDTH_MM - 0.1 })).toThrow();
    });

    it("in measured mode, throws for a width above the global maximum", () => {

      expect(() => resolveMeasuredWidthMm({ mode: "measured", measuredWidthMm: MAX_TIRE_WIDTH_MM + 0.1 })).toThrow();
    });

    it("in measured mode, accepts the global min/max boundary values themselves", () => {

      expect(resolveMeasuredWidthMm({ mode: "measured", measuredWidthMm: MIN_TIRE_WIDTH_MM })).toBe(MIN_TIRE_WIDTH_MM);
      expect(resolveMeasuredWidthMm({ mode: "measured", measuredWidthMm: MAX_TIRE_WIDTH_MM })).toBe(MAX_TIRE_WIDTH_MM);
    });
  });

  describe("calcSpeedCoefficient", () => {
    it("returns 0.97 at the low calibration point (16.09344 km/h)", () => {

      const coeff = calcSpeedCoefficient(16.09344);

      expect(coeff).toBeCloseTo(0.97, 5);
    });

    it("returns 1.03 at the high calibration point (53.108352 km/h)", () => {

      const coeff = calcSpeedCoefficient(53.108352);

      expect(coeff).toBeCloseTo(1.03, 5);
    });

    it("returns a value between the two calibration points at 30 km/h", () => {

      const coeff = calcSpeedCoefficient(30);

      expect(coeff).toBeGreaterThan(0.97);
      expect(coeff).toBeLessThan(1.03);
    });
  });

  describe("calculateTirePressure", () => {
    it("returns a positive, finite pressure for both wheels on a baseline setup", () => {

      const result = calculateTirePressure(BASELINE);

      expect(result.front.psi).toBeGreaterThan(0);
      expect(result.rear.psi).toBeGreaterThan(0);
      expect(Number.isFinite(result.front.psi)).toBe(true);
      expect(Number.isFinite(result.rear.psi)).toBe(true);
    });

    it("converts psi to bar consistently", () => {

      const result = calculateTirePressure(BASELINE);

      expect(result.front.bar).toBeCloseTo(result.front.psi / 14.5037738, 5);
      expect(result.rear.bar).toBeCloseTo(result.rear.psi / 14.5037738, 5);
    });

    it("recommends lower pressure for a rougher surface condition", () => {

      const smooth = calculateTirePressure({ ...BASELINE, surfaceConditionK1: SurfaceCondition.NEW_PAVEMENT });
      const rough = calculateTirePressure({ ...BASELINE, surfaceConditionK1: SurfaceCondition.CAT4_GRAVEL });

      expect(rough.rear.psi).toBeLessThan(smooth.rear.psi);
    });

    it("recommends higher pressure for a higher average speed", () => {

      const slow = calculateTirePressure({ ...BASELINE, averageSpeedKmh: 18 });
      const fast = calculateTirePressure({ ...BASELINE, averageSpeedKmh: 45 });

      expect(fast.rear.psi).toBeGreaterThan(slow.rear.psi);
    });

    it("orders tire casing tier coefficients from puncture-resistant (lowest) to high-performance (highest)", () => {

      const punctureResistant = calculateTirePressure({ ...BASELINE, tireCasingTier: TireCasingTier.PUNCTURE_RESISTANT });
      const midRange = calculateTirePressure({ ...BASELINE, tireCasingTier: TireCasingTier.MID_RANGE });
      const highPerf = calculateTirePressure({ ...BASELINE, tireCasingTier: TireCasingTier.HIGH_PERFORMANCE });

      expect(punctureResistant.rear.psi).toBeLessThan(midRange.rear.psi);
      expect(midRange.rear.psi).toBeLessThan(highPerf.rear.psi);
    });

    it("orders wheel-setup tube coefficients from butyl (lowest) to tubeless (highest), casing tier held equal", () => {

      const butyl = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.BUTYL_TUBE });
      const latex = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.LATEX_TUBE });
      const tubeless = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.HOOKED_TUBELESS });

      expect(butyl.rear.psi).toBeLessThan(latex.rear.psi);
      expect(latex.rear.psi).toBeLessThan(tubeless.rear.psi);
    });

    it("treats hooked and hookless tubeless as the same tube coefficient", () => {

      const hooked = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.HOOKED_TUBELESS });
      const hookless = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.HOOKLESS_TUBELESS });

      expect(hookless.rear.psi).toBeCloseTo(hooked.rear.psi, 5);
    });

    it("keeps front and rear pressure equal for a 50/50 (tri/TT/track) weight distribution", () => {

      const result = calculateTirePressure({ ...BASELINE, weightDistribution: WeightDistributionByBikeType.TRI_TT_TRACK });

      expect(result.front.psi).toBeCloseTo(result.rear.psi, 5);
    });

    it("runs the front wheel lower than the rear for a mountain weight distribution", () => {

      const result = calculateTirePressure({ ...BASELINE, weightDistribution: WeightDistributionByBikeType.MOUNTAIN });

      expect(result.front.psi).toBeLessThan(result.rear.psi);
    });

    it("recommends higher pressure for a heavier system weight", () => {

      const light = calculateTirePressure({ ...BASELINE, systemWeightKg: 70 });
      const heavy = calculateTirePressure({ ...BASELINE, systemWeightKg: 100 });

      expect(heavy.rear.psi).toBeGreaterThan(light.rear.psi);
    });

    it("flags exceedsSafePressureLimit once the rounded pressure passes 70 psi", () => {

      const low = calculateTirePressure({
        ...BASELINE,
        systemWeightKg: 65,
        surfaceConditionK1: SurfaceCondition.CAT4_GRAVEL,
        averageSpeedKmh: 15,
      });
      const high = calculateTirePressure({
        ...BASELINE,
        systemWeightKg: 110,
        surfaceConditionK1: SurfaceCondition.TRACK_INDOOR_WOOD,
        averageSpeedKmh: 50,
      });

      expect(low.rear.exceedsSafePressureLimit).toBe(false);
      expect(high.rear.exceedsSafePressureLimit).toBe(true);
    });

    it("reports no pinch-flat risk for a wide tire at low weight and speed", () => {

      const result = calculateTirePressure({
        ...BASELINE,
        systemWeightKg: 60,
        averageSpeedKmh: 10,
        surfaceConditionK1: SurfaceCondition.NEW_PAVEMENT,
        front: wheelLabel(50, getInnerRimWidth(50)),
        rear: wheelLabel(50, getInnerRimWidth(50)),
      });

      expect(result.front.pinchFlatRisk).toBe("none");
      expect(result.front.recommendedMinTireWidthMm).toBeNull();
      expect(result.front.fallbackPsi).toBeNull();
    });

    it("reports an extreme pinch-flat risk for a narrow tire at high weight and speed on rough gravel", () => {

      const result = calculateTirePressure({
        ...BASELINE,
        systemWeightKg: 100,
        averageSpeedKmh: 50,
        surfaceConditionK1: SurfaceCondition.CAT4_GRAVEL,
        front: wheelLabel(20, getInnerRimWidth(20)),
        rear: wheelLabel(20, getInnerRimWidth(20)),
      });

      expect(result.front.pinchFlatRisk).toBe("extreme");
      expect(result.front.recommendedMinTireWidthMm).toBeGreaterThan(20);
      expect(result.front.fallbackPsi).not.toBeNull();
    });

    it("resolves pressureLimitBar to the ETRTO 5 bar default for hookless tubeless with no override", () => {

      const result = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.HOOKLESS_TUBELESS });

      expect(result.front.pressureLimitBar).toBe(HOOKLESS_MAX_BAR);
      expect(result.rear.pressureLimitBar).toBe(HOOKLESS_MAX_BAR);
    });

    it("has no default pressureLimitBar for hooked tubeless or either tube material with no override", () => {

      const hookedTubeless = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.HOOKED_TUBELESS });
      const latex = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.LATEX_TUBE });
      const butyl = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.BUTYL_TUBE });

      expect(hookedTubeless.front.pressureLimitBar).toBeNull();
      expect(latex.front.pressureLimitBar).toBeNull();
      expect(butyl.front.pressureLimitBar).toBeNull();
    });

    it("lets a per-wheel manual max-pressure override win, even below the ETRTO default and on non-hookless setups", () => {

      const overrideOnHookless = calculateTirePressure({
        ...BASELINE,
        wheelSetup: WheelSetup.HOOKLESS_TUBELESS,
        front: { ...FRONT_28C, maxPressureBarOverride: 5 - 0.5 },
      });
      const overrideOnTube = calculateTirePressure({
        ...BASELINE,
        wheelSetup: WheelSetup.BUTYL_TUBE,
        front: { ...FRONT_28C, maxPressureBarOverride: 6.5 },
      });

      expect(overrideOnHookless.front.pressureLimitBar).toBe(4.5);
      expect(overrideOnTube.front.pressureLimitBar).toBe(6.5);
    });

    it("flags exceedsPressureLimit only when pressure exceeds a known limit, and never crashes when no limit is set", () => {

      const overLimit = calculateTirePressure({
        ...BASELINE,
        wheelSetup: WheelSetup.BUTYL_TUBE,
        front: { ...FRONT_28C, maxPressureBarOverride: 0.01 },
      });
      const noLimit = calculateTirePressure({ ...BASELINE, wheelSetup: WheelSetup.BUTYL_TUBE });

      expect(overLimit.front.exceedsPressureLimit).toBe(true);
      expect(noLimit.front.pressureLimitBar).toBeNull();
      expect(noLimit.front.exceedsPressureLimit).toBe(false);
    });
  });

  describe("adjustPressureForPumpTemperature", () => {
    it("returns the same pressure when pump and ride temperatures match", () => {

      const adjusted = adjustPressureForPumpTemperature(80, 20, 20);

      expect(adjusted).toBeCloseTo(80, 5);
    });

    it("recommends pumping to a lower gauge pressure when it's colder now than it will be when riding", () => {

      const adjusted = adjustPressureForPumpTemperature(80, 8, 25);

      expect(adjusted).toBeLessThan(80);
    });

    it("recommends pumping to a higher gauge pressure when it's warmer now than it will be when riding", () => {

      const adjusted = adjustPressureForPumpTemperature(80, 25, 8);

      expect(adjusted).toBeGreaterThan(80);
    });
  });

  describe("getInnerRimWidth", () => {
    it("returns the rim width for a tire just under a tier boundary", () => {

      const width = getInnerRimWidth(24);

      expect(width).toBe(17);
    });

    it("returns the wider rim tier once the tire width reaches the boundary", () => {

      const width = getInnerRimWidth(25);

      expect(width).toBe(19);
    });

    it("throws for a tire width below the supported range", () => {

      expect(() => getInnerRimWidth(17)).toThrow();
    });

    it("throws for a tire width above the supported range", () => {

      expect(() => getInnerRimWidth(133)).toThrow();
    });
  });

  describe("HOOKLESS_MAX_BAR", () => {
    it("is the ETRTO hookless safety limit of 5 bar", () => {

      expect(HOOKLESS_MAX_BAR).toBe(5);
    });
  });
});
