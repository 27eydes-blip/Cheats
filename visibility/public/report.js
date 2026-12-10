// Report page: the Print button (window.print gives "Save as PDF" too).
const b = document.getElementById('print');
if (b) b.addEventListener('click', () => window.print());
