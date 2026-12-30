/** Round degree form values symmetrically, including negative azimuths. */
export function roundAngle(degrees: number) {
  return (Math.sign(degrees) * Math.round(Math.abs(degrees) * 10)) / 10 || 0;
}

/** Show exactly one decimal place in angle labels and tooltips. */
export function formatAngle(degrees: number) {
  return roundAngle(degrees).toFixed(1) + "°";
}
