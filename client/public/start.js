// Whether the start screen plays (components/Splash.tsx reads the class). It plays when somebody opens the app
// or refreshes the page, not when the app reloads by itself (services/ownReload.ts) or the desktop app finds the
// server again, and not when the desktop app (1.7.6 and later) has played its own copy.
// Decided here, before anything is drawn: the page is dark from its first moment then, no white flash.
(function () {
  var before = null, own = null;
  try {
    before = sessionStorage.getItem('arabic_lab_started');
    own = sessionStorage.getItem('arabic_lab_own_reload');
    sessionStorage.removeItem('arabic_lab_own_reload');
    sessionStorage.setItem('arabic_lab_started', '1');
  } catch (e) { /* no storage */ }
  var entry = performance.getEntriesByType('navigation')[0], how = entry ? entry.type : 'navigate';
  var app = window.electronAPI, byApp = app && how !== 'reload' && (before || app.startFilm);
  if (!own && !byApp && how !== 'back_forward') document.documentElement.classList.add('starting');
})();
