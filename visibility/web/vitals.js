// Development only (loaded on localhost): logs Core Web Vitals to the console as they settle.
import { onCLS, onINP, onLCP, onFCP, onTTFB } from 'web-vitals';

export function report() {
  const log = (m) => console.info(`[web-vitals] ${m.name} ${m.name === 'CLS' ? m.value.toFixed(3) : `${Math.round(m.value)} ms`} (${m.rating})`);
  for (const on of [onCLS, onINP, onLCP, onFCP, onTTFB]) on(log, { reportAllChanges: true });
}
