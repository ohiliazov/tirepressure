import "./style.css";
import {
  adjustPressureForPumpTemperature,
  calculateTirePressure,
  getInnerRimWidth,
  PSI_PER_BAR,
  roundToNearestHalf,
  SurfaceCondition,
  TireCasingTier,
  WeightDistributionByBikeType,
  WheelDiameter,
  type TirePressureInput,
  type WheelInput,
  type WheelPressureResult,
  type WheelSetupValue,
} from "./tirePressureCalculator";

const STORAGE_KEY = "tirepressure:v1";

const form = document.querySelector<HTMLFormElement>("#form")!;
const results = document.querySelector<HTMLElement>("#results")!;

const field = (name: string) => form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement;
const value = (name: string) => field(name).value;
const num = (name: string) => Number(value(name));
const optionalNum = (name: string): number | undefined => {
  const raw = value(name).trim();
  return raw === "" ? undefined : Number(raw);
};
const checked = (name: string) => (field(name) as HTMLInputElement).checked;

function wheelInput(prefix: "front" | "rear"): WheelInput {
  const maxPressureBarOverride = optionalNum(`${prefix}Max`);
  if (value("widthMode") === "measured") {
    return { width: { mode: "measured", measuredWidthMm: num(`${prefix}Measured`) }, maxPressureBarOverride };
  }
  const nominal = num(`${prefix}Nominal`);
  const rim = optionalNum(`${prefix}Rim`) ?? getInnerRimWidth(nominal);
  return { width: { mode: "label", nominalTireWidthMm: nominal, innerRimWidthMm: rim }, maxPressureBarOverride };
}

function readInput(): TirePressureInput {
  const front = wheelInput("front");
  const rear = checked("rearSame") ? front : wheelInput("rear");
  return {
    systemWeightKg: num("weight"),
    wheelDiameterMm: WheelDiameter[value("diameter") as keyof typeof WheelDiameter],
    front,
    rear,
    wheelSetup: value("setup") as WheelSetupValue,
    surfaceConditionK1: SurfaceCondition[value("surface") as keyof typeof SurfaceCondition],
    averageSpeedKmh: num("speed"),
    tireCasingTier: TireCasingTier[value("casing") as keyof typeof TireCasingTier],
    weightDistribution: WeightDistributionByBikeType[value("bikeType") as keyof typeof WeightDistributionByBikeType],
  };
}

const fmtPsi = (psi: number) => roundToNearestHalf(psi).toFixed(1);
const fmtBar = (psi: number) => (psi / PSI_PER_BAR).toFixed(2);

function wheelCard(label: string, r: WheelPressureResult, pumpPsi: number | null): string {
  const notes: string[] = [];
  if (r.exceedsPressureLimit && r.pressureLimitBar !== null) {
    notes.push(
      `<li class="danger">Above the ${r.pressureLimitBar.toFixed(1)} bar limit for this tire/rim. Don't go higher; consider a wider tire instead.</li>`
    );
  }
  if (r.exceedsSafePressureLimit) {
    notes.push(`<li class="warn">Over 70 psi. Check your tire and rim maximums.</li>`);
  }
  if (r.pinchFlatRisk !== "none") {
    let fallback = "";
    if (r.fallbackPsi !== null) {
      const overLimit = r.pressureLimitBar !== null && r.fallbackPsi / PSI_PER_BAR > r.pressureLimitBar;
      fallback = overLimit
        ? ` Running about ${fmtPsi(r.fallbackPsi)} psi (${fmtBar(r.fallbackPsi)} bar) would prevent it, but that's above your ${r.pressureLimitBar!.toFixed(1)} bar limit.`
        : ` Or run about ${fmtPsi(r.fallbackPsi)} psi (${fmtBar(r.fallbackPsi)} bar) to protect against it.`;
    }
    const width = r.recommendedMinTireWidthMm !== null ? ` A tire at least ${r.recommendedMinTireWidthMm} mm wide avoids it.` : "";
    notes.push(
      `<li class="${r.pinchFlatRisk === "extreme" ? "danger" : "warn"}">${
        r.pinchFlatRisk === "extreme" ? "Extreme" : "Elevated"
      } pinch-flat / rim-strike risk.${width}${fallback}</li>`
    );
  }
  const pump =
    pumpPsi !== null
      ? `<p class="pump">Pump to <strong>${fmtPsi(pumpPsi)} psi</strong> · ${fmtBar(pumpPsi)} bar at ${num("pumpTemp")} °C</p>`
      : "";
  return `
    <article class="result">
      <h3>${label}</h3>
      <p class="big"><span>${fmtPsi(r.psi)}</span> psi</p>
      <p class="sub">${fmtBar(r.psi)} bar · measured width ${r.measuredWidthMm.toFixed(1)} mm</p>
      ${pump}
      ${notes.length ? `<ul class="notes">${notes.join("")}</ul>` : ""}
    </article>`;
}

function render() {
  syncVisibility();
  try {
    const input = readInput();
    const { front, rear } = calculateTirePressure(input);
    const pumpTemp = num("pumpTemp");
    const rideTemp = num("rideTemp");
    const adjust = pumpTemp !== rideTemp;
    const pump = (psi: number) => (adjust ? adjustPressureForPumpTemperature(psi, pumpTemp, rideTemp) : null);
    results.innerHTML = wheelCard("Front", front, pump(front.psi)) + wheelCard("Rear", rear, pump(rear.psi));
  } catch (err) {
    results.innerHTML = `<p class="error">${err instanceof Error ? err.message : String(err)}</p>`;
  }
  save();
}

function syncVisibility() {
  const measured = value("widthMode") === "measured";
  form.classList.toggle("measured", measured);
  form.querySelector(".rear-fields")!.toggleAttribute("hidden", checked("rearSame"));
  for (const prefix of ["front", "rear"]) {
    const nominal = Number(value(`${prefix}Nominal`));
    const rim = field(`${prefix}Rim`) as HTMLInputElement;
    try {
      rim.placeholder = `auto (${getInnerRimWidth(nominal)})`;
    } catch {
      rim.placeholder = "auto";
    }
  }
}

function save() {
  const data: Record<string, string | boolean> = {};
  for (const el of Array.from(form.elements) as HTMLInputElement[]) {
    if (!el.name) continue;
    data[el.name] = el.type === "checkbox" ? el.checked : el.value;
  }
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    /* storage unavailable */
  }
}

function restore() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, string | boolean>;
    for (const [name, v] of Object.entries(data)) {
      const el = form.elements.namedItem(name) as HTMLInputElement | null;
      if (!el) continue;
      if (el.type === "checkbox") el.checked = Boolean(v);
      else el.value = String(v);
    }
  } catch {
    /* ignore corrupt storage */
  }
}

restore();
form.addEventListener("input", render);
form.addEventListener("submit", (e) => e.preventDefault());
render();
