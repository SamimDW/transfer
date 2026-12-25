// This is optional. Playback and routing also work without browser storage.
if ('serviceWorker' in navigator && window.isSecureContext) {
  navigator.serviceWorker
    .register('./offline.js', { scope: './', updateViaCache: 'none' })
    .then(() => navigator.serviceWorker.ready)
    .then((reg) => {
      if (reg.scope === new URL('./', location.href).href) {
        const label = document.getElementById('offline');
        const update = () => {
          label.textContent = navigator.onLine ? 'Available offline' : 'Working offline';
        };
        update();
        window.addEventListener('online', update);
        window.addEventListener('offline', update);
      }
    })
    .catch(() => {});
}
