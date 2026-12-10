// Adaptive quality: low memory, few CPU cores, Save-Data, a slow connection or prefers-reduced-data
// switch the page to its light mode (html.lite): static gem, no backdrop blur, fewer effects.
export function isLite() {
  const n = navigator, c = n.connection || {};
  return !!(c.saveData
    || /(^|-)(2g|3g)$/.test(c.effectiveType || '')
    || (n.deviceMemory && n.deviceMemory < 4)
    || (n.hardwareConcurrency && n.hardwareConcurrency < 4)
    || matchMedia('(prefers-reduced-data: reduce)').matches);
}
