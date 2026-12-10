// One requestAnimationFrame loop for every effect on the page. A subscriber runs once per frame
// and unsubscribes itself by returning false. The loop sleeps when nothing is subscribed and
// pauses while the tab is hidden.
const subs = new Set();
let raf = 0;
function frame(t) {
  raf = 0;
  for (const fn of subs) if (fn(t) === false) subs.delete(fn);
  if (subs.size && !document.hidden) raf = requestAnimationFrame(frame);
}
const wake = () => { if (!raf && subs.size && !document.hidden) raf = requestAnimationFrame(frame); };
export function tick(fn) { subs.add(fn); wake(); return () => subs.delete(fn); }
document.addEventListener('visibilitychange', wake);
