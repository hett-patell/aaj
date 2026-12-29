interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

let installEvent: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

function setInstallEvent(next: BeforeInstallPromptEvent | null) {
  installEvent = next;
  listeners.forEach((fn) => fn());
}

/** The browser offers this once, soon after load, so listen before React has even mounted. */
export function captureInstallPrompt(): void {
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    setInstallEvent(e as BeforeInstallPromptEvent);
  });
  window.addEventListener("appinstalled", () => setInstallEvent(null));
}

export function subscribeInstall(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const canInstall = (): boolean => installEvent !== null;

export async function promptInstall(): Promise<void> {
  const event = installEvent;
  setInstallEvent(null); // an install event can only be used once
  await event?.prompt();
}

/** Reloading would throw away a recording, a generated letter, or half-typed words. */
function hasUnsavedWork(): boolean {
  if (document.querySelector('[data-busy="true"], [role="dialog"]')) return true;
  return Array.from(
    document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input:not([readonly])")
  ).some((el) => !["checkbox", "time", "file"].includes(el.type) && el.value.trim() !== "");
}

/** Register the service worker and move to a new version as soon as it is safe to reload. */
export function startServiceWorker(hasPendingDraft: () => boolean = () => false): () => void {
  if (!("serviceWorker" in navigator)) return () => {};
  const sw = navigator.serviceWorker;
  // No controller yet means this is the first install, not an update.
  let controlled = Boolean(sw.controller);
  let updateReady = false;
  let reloading = false;

  const reloadIfSafe = () => {
    if (!updateReady || reloading || hasPendingDraft() || hasUnsavedWork()) return;
    reloading = true;
    window.location.reload();
  };
  const onControllerChange = () => {
    updateReady = controlled;
    controlled = true;
    reloadIfSafe();
  };
  const onVisible = () => {
    if (document.visibilityState !== "visible") return;
    reloadIfSafe();
    void sw.getRegistration().then((reg) => reg?.update()).catch(() => {});
  };

  sw.addEventListener("controllerchange", onControllerChange);
  document.addEventListener("visibilitychange", onVisible);
  window.addEventListener("hashchange", reloadIfSafe);
  sw.register("/sw.js").catch(() => {});

  return () => {
    sw.removeEventListener("controllerchange", onControllerChange);
    document.removeEventListener("visibilitychange", onVisible);
    window.removeEventListener("hashchange", reloadIfSafe);
  };
}
