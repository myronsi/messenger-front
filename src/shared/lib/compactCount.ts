const UNITS: Array<[number, string]> = [[1e9, 'B'], [1e6, 'M'], [1e3, 'K']];

export const compactCount = (count: number) => {
  const value = Math.max(0, Math.floor(count));
  for (const [size, suffix] of UNITS) {
    if (value < size) continue;
    const scaled = Math.floor((value / size) * 10) / 10;
    return `${scaled >= 100 ? Math.floor(scaled) : scaled}${suffix}`;
  }
  return String(value);
};
