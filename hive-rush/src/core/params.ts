// URL switches for development, screenshots and tests (e.g. ?d=820&freeze&debug).
const q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();

export const params = {
  has: (k: string) => q.has(k),
  num: (k: string, def: number) => {
    const v = q.get(k);
    const n = v === null ? NaN : Number(v);
    return Number.isFinite(n) ? n : def;
  },
  str: (k: string, def: string) => q.get(k) ?? def,
};
