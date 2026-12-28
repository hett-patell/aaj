import { diaryDate } from "./dates";
import { loadJSON, saveJSON } from "./storage";

const LAST_SENT = "aaj_reminder_last_sent";
export const DEFAULT_REMINDER_TIME = "21:30";

/** Minutes since the diary day began at 04:00, so 00:30 counts as late evening, not morning. */
function diaryMinutes(hours: number, minutes: number): number {
  return (hours * 60 + minutes - 240 + 1440) % 1440;
}

function timeReached(time: string): boolean {
  const [h, m] = time.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return false;
  const now = new Date();
  return diaryMinutes(now.getHours(), now.getMinutes()) >= diaryMinutes(h, m);
}

export async function requestReminderPermission(): Promise<"granted" | "denied" | "unsupported"> {
  if (typeof Notification === "undefined") return "unsupported";
  let permission = Notification.permission;
  if (permission === "default") {
    try {
      permission = await Notification.requestPermission();
    } catch {
      // treated as not granted
    }
  }
  return permission === "granted" ? "granted" : "denied";
}

/** Save the setting. A time that has already gone by today starts tomorrow instead of firing now. */
export function saveReminder(on: boolean, time: string): void {
  saveJSON("aaj_reminder_on", on);
  saveJSON("aaj_reminder_time", time);
  saveJSON(LAST_SENT, timeReached(time) ? diaryDate(0) : "");
}

/** Notify once per diary day, after the chosen time, unless today already has an entry. */
export async function checkReminder(
  hasEntryToday: boolean,
  title: string,
  body: string
): Promise<void> {
  if (!loadJSON("aaj_reminder_on", false) || hasEntryToday) return;
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const today = diaryDate(0);
  if (loadJSON(LAST_SENT, "") === today) return;
  if (!timeReached(loadJSON("aaj_reminder_time", DEFAULT_REMINDER_TIME))) return;

  saveJSON(LAST_SENT, today); // first, so another open tab doesn't send it too
  const options = { body, icon: "/icon-192.png", tag: "aaj-reminder" };
  try {
    // Android only allows notifications from the service worker.
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg?.active) await reg.showNotification(title, options);
    else new Notification(title, options);
  } catch {
    saveJSON(LAST_SENT, "");
  }
}
