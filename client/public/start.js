// Dark from the first moment when the start screen is about to play, so the page does not flash white before it.
try { if (!sessionStorage.getItem('arabic_lab_started')) document.documentElement.classList.add('starting'); } catch { /* no storage: no start screen */ }
