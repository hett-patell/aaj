import type { DictateCorrection } from "../types/aaj";

export interface DraftContents {
  text: string; devaLang: string; cleanCopy: string;
  corrections: DictateCorrection[]; note: string; fromDictate: boolean;
}
const emptyDraft = (): DraftContents & {saving: boolean} => ({
  text: "", devaLang: "hi-IN", cleanCopy: "", corrections: [], note: "", fromDictate: false, saving: false,
});

/** One draft per mounted diary. Unsaved private text stays in memory, never in web storage. */
export class CaptureDraft {
  private value = emptyDraft();
  private listeners = new Set<() => void>();
  private active: symbol | null = null;
  epoch = 0;
  read = () => this.value;
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => { this.listeners.delete(fn); };
  };
  private replace(next: typeof this.value) {
    this.value = next; this.listeners.forEach((fn) => fn());
  }
  hasWork = () => this.value.saving || Boolean(this.value.text.trim() || this.value.cleanCopy.trim());
  edit(patch: Partial<DraftContents>) {
    if (!this.active) this.replace({ ...this.value, ...patch });
  }
  /** The exact draft that passed the consent prompt must still be current. */
  begin(expected: typeof this.value) {
    if (this.active || expected !== this.value || !expected.text.trim()) return null;
    const ticket = Symbol("draft write"); this.active = ticket;
    this.replace({ ...expected, saving: true }); return ticket;
  }
  isCurrent(ticket: symbol) { return ticket === this.active; }
  finish(ticket: symbol, saved: boolean) {
    if (!this.isCurrent(ticket)) return false;
    this.active = null; this.replace(saved ? emptyDraft() : { ...this.value, saving: false }); return true;
  }
  reset() { this.epoch++; this.active = null; this.replace(emptyDraft()); }
}

/** A browser may suppress unload prompts; drafts intentionally do not survive a hard reload. */
export function guardDraftUnload(draft: CaptureDraft) {
  const warn = (ev: BeforeUnloadEvent) => { if (draft.hasWork()) {ev.preventDefault(); ev.returnValue = "";} };
  const update = () => {
    if (draft.hasWork()) window.addEventListener("beforeunload", warn);
    else window.removeEventListener("beforeunload", warn);
  };
  update(); const unsubscribe = draft.subscribe(update);
  return () => { unsubscribe(); window.removeEventListener("beforeunload", warn); };
}
