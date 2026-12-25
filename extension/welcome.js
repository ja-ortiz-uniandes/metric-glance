(function () {
  "use strict";

  const ext = (typeof browser !== "undefined" && browser) ||
              (typeof chrome !== "undefined" && chrome);

  const $togLog   = document.getElementById("tog-log");
  const $togShare = document.getElementById("tog-share");
  const $cardLog  = document.getElementById("card-log");
  const $cardShare = document.getElementById("card-share");
  const $done     = document.getElementById("done-btn");
  const $main     = document.getElementById("main-content");
  const $savedMsg = document.getElementById("saved-msg");

  function syncCard(card, checked) {
    card.classList.toggle("on", checked);
  }

  syncCard($cardLog,   true);
  syncCard($cardShare, true);

  // The whole card is a click target. A click on the switch itself (which is
  // also what a press of Space produces) already flips the checkbox, so leave
  // those alone or the two cancel out.
  const onSwitch = (e) => !!e.target.closest(".toggle");
  $cardLog.addEventListener("click", (e) => {
    if (onSwitch(e)) return;
    $togLog.checked = !$togLog.checked;
    syncCard($cardLog, $togLog.checked);
  });
  $cardShare.addEventListener("click", (e) => {
    if (onSwitch(e)) return;
    $togShare.checked = !$togShare.checked;
    syncCard($cardShare, $togShare.checked);
  });

  $togLog.addEventListener("change",   () => syncCard($cardLog,   $togLog.checked));
  $togShare.addEventListener("change", () => syncCard($cardShare, $togShare.checked));

  // "Share data" is backed by the Firefox "websiteContent" data-collection
  // permission, so opting in here must actually request it (Firefox shows its
  // own prompt). request() must run inside this user-input handler. shareData
  // ends up reflecting the real grant. logSamples is local-only and unaffected.
  $done.addEventListener("click", () => {
    const wantShare = $togShare.checked;
    const finish = (shareGranted) => {
      ext.storage.local.set({
        logSamples: $togLog.checked,
        shareData:  shareGranted,
        showDataConsent: false,
      });
      $main.style.display     = "none";
      $savedMsg.style.display = "block";
    };
    if (wantShare && ext.permissions && ext.permissions.request) {
      Promise.resolve(ext.permissions.request({ data_collection: ["websiteContent"] }))
        .then((granted) => finish(!!granted))
        .catch(() => finish(false));
    } else {
      finish(false);
    }
  });
})();
