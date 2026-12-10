// The game moved from f1.honkpop.com to browsergp.com (10 Dec 2026). A browser keeps saved things per address, so the
// old address hands them over: its page (worker/index.js, MOVE_PAGE) puts them after # in the link here, a part of the
// address that is never sent to any server. They are stored before the game's own code runs, then taken off the address.
// A thing already kept here is not replaced.
(() => {
  const h = location.hash; if (!h.startsWith('#move=')) return;
  try {
    const b = h.slice(6).replace(/-/g, '+').replace(/_/g, '/'), bytes = Uint8Array.from(atob(b), c => c.charCodeAt(0));
    const all = JSON.parse(new TextDecoder().decode(bytes));
    for (const k in all) if (/^(apex|apx)\./.test(k) && typeof all[k] === 'string' && localStorage.getItem(k) === null) localStorage.setItem(k, all[k]);
  } catch { /* a broken hand-over: the player starts fresh here */ }
  history.replaceState(null, '', location.pathname + location.search);
})();
