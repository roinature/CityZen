/** Three significant digits below 100, whole numbers above: 0.00926, 1.17, 34.1, 1,240. */
export function formatAmount(n: number): string {
  if (Math.abs(n) >= 100) return Math.round(n).toLocaleString('en-US');
  return String(Number(n.toPrecision(3)));
}

/** Power in kW below 1 MW, since a house draws about 1 kW and a plant gives hundreds of MW. */
export function formatPower(mw: number): string {
  return mw !== 0 && Math.abs(mw) < 0.9995 ? `${formatAmount(mw * 1000)} kW` : `${formatAmount(mw)} MW`;
}

export function formatFlow(m3PerHour: number): string {
  return `${formatAmount(m3PerHour)} m³/h`;
}
