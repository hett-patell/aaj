import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// The privacy dialog can open on top of an entry: only the top one handles keys.
const openDialogs: symbol[] = [];

/** Escape to close, focus kept inside, page scroll locked, and focus handed back on close. */
export function useDialogA11y(
  open: boolean,
  onClose: () => void,
  dialogRef: RefObject<HTMLElement | null>
): void {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const id = Symbol("dialog");
    const opener = document.activeElement as HTMLElement | null;
    openDialogs.push(id);
    document.body.style.overflow = "hidden";
    dialogRef.current?.focus({ preventScroll: true });

    const onKey = (ev: KeyboardEvent) => {
      if (openDialogs[openDialogs.length - 1] !== id) return;
      if (ev.key === "Escape") {
        ev.preventDefault();
        onCloseRef.current();
        return;
      }
      const dialog = dialogRef.current;
      if (ev.key !== "Tab" || !dialog) return;
      const items = Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (el) => el.getClientRects().length > 0
      );
      if (!items.length) {
        ev.preventDefault();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      // Focus falls back to <body> when the focused control disappears (e.g. leaving edit mode).
      const outside = active === dialog || !dialog.contains(active);
      if (ev.shiftKey && (outside || active === first)) {
        ev.preventDefault();
        last.focus();
      } else if (!ev.shiftKey && (active === last || (outside && active !== dialog))) {
        ev.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
      openDialogs.splice(openDialogs.indexOf(id), 1);
      if (!openDialogs.length) document.body.style.overflow = "";
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open, dialogRef]);
}
