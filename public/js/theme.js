// Vor dem ersten Zeichnen ausführen, damit nichts aufblitzt.
(() => {
  let t = null;
  try { t = localStorage.getItem('theme'); } catch { /* Speicher gesperrt */ }
  document.documentElement.dataset.theme = t === 'light' || t === 'dark' ? t : 'dark';
})();
