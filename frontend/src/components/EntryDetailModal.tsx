import React, { useEffect, useState } from "react";
import { Check, Languages, Pencil, Trash2, User, X } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { aajApi } from "../api/client";
import { fmtDate } from "../utils/dates";
import { MOODS, moodOf, normTags } from "../utils/entries";
import { isDevanagariDominant, langName, translateTarget, typedEntryLanguage } from "../data/languages";

function renderHighlightedTranscript(text: string, quote: string | null): React.ReactNode {
  if (!quote || !quote.trim()) return text;
  const idx = text.indexOf(quote);
  if (idx < 0) return text;
  return (
    <>
      {text.slice(0, idx)}
      <mark className="quote-highlight">{text.slice(idx, idx + quote.length)}</mark>
      {text.slice(idx + quote.length)}
    </>
  );
}

export const EntryDetailModal: React.FC = () => {
  const {
    entries,
    selectedEntryId,
    closeEntryModal,
    lang,
    t,
    refreshEntries,
    showToast,
    navigate,
    ensurePrivacy,
  } = useAaj();

  const entry = entries.find((e) => e.id === selectedEntryId) || null;
  const [activeQuote, setActiveQuote] = useState<string | null>(null);
  const [translation, setTranslation] = useState<string | null>(null);
  const [translating, setTranslating] = useState<boolean>(false);
  const [editing, setEditing] = useState<boolean>(false);
  const [editText, setEditText] = useState<string>("");
  const [editDevaLang, setEditDevaLang] = useState<string>("hi-IN");
  const [saving, setSaving] = useState<boolean>(false);
  const [deleteArmed, setDeleteArmed] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  useEffect(() => {
    setActiveQuote(null);
    setTranslation(null);
    setEditing(false);
    setDeleteArmed(false);
    if (entry) {
      setEditText(entry.transcript || "");
      setEditDevaLang(entry.language === "mr-IN" ? "mr-IN" : "hi-IN");
    }
  }, [entry?.id]);

  useEffect(() => {
    if (!entry) return;
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") closeEntryModal();
    };
    document.body.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = "";
      window.removeEventListener("keydown", onKey);
    };
  }, [entry, closeEntryModal]);

  if (!entry) return null;

  const mood = moodOf(entry);
  const people = normTags(entry.people);
  const themes = normTags(entry.themes);
  const wins = normTags(entry.wins);
  const intentions = normTags(entry.intentions);
  const trInfo = translateTarget(entry.language, lang);
  const showDevaPicker = isDevanagariDominant(editText);

  const handleTranslate = async () => {
    if (translation) {
      setTranslation(null);
      return;
    }
    ensurePrivacy(async () => {
      setTranslating(true);
      try {
        const res = await aajApi.translateEntry(entry.id, trInfo.target);
        setTranslation(res.translation);
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not translate right now.");
      } finally {
        setTranslating(false);
      }
    });
  };

  const handleSaveEdit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cleaned = editText.trim();
    if (!cleaned) return;
    ensurePrivacy(async () => {
      setSaving(true);
      try {
        const detectedLang = typedEntryLanguage(cleaned, editDevaLang);
        await aajApi.updateEntry(entry.id, { transcript: cleaned, language: detectedLang });
        await refreshEntries();
        setEditing(false);
        showToast(t("editDone") || "Saved changes");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "Could not save changes.");
      } finally {
        setSaving(false);
      }
    });
  };

  const handleDelete = async () => {
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setDeleting(true);
    try {
      await aajApi.deleteEntry(entry.id);
      await refreshEntries();
      closeEntryModal();
      showToast(t("deleteDone") || "Entry deleted");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "Could not delete entry.");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: "rgba(15, 20, 28, 0.56)", backdropFilter: "blur(4px)" }}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) closeEntryModal();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="entryModalTitle"
        className="w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border p-5 sm:p-7 shadow-2xl"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        {/* Top row */}
        <div className="flex items-start justify-between gap-4 pb-4 border-b" style={{ borderColor: "var(--border)" }}>
          <div>
            <p className="text-xs font-medium mb-1" style={{ color: "var(--ink-faint)" }}>
              {fmtDate(entry.entry_date, lang)} — {langName(entry.language)}
            </p>
            <h2 id="entryModalTitle" className="font-serif-editorial text-2xl font-medium" style={{ color: "var(--ink)" }}>
              {entry.title || fmtDate(entry.entry_date, lang)}
            </h2>
          </div>
          <button
            type="button"
            onClick={closeEntryModal}
            aria-label={t("close") || "Close"}
            className="w-9 h-9 rounded-full inline-flex items-center justify-center border shrink-0 cursor-pointer"
            style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Transcript or Edit form */}
        <div className="py-5 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
              style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}
            >
              <span className={`w-2 h-2 rounded-full mood-bar-${mood}`} />
              {t(MOODS[mood].labelKey)}
            </span>
            {entry.source && (
              <span className="px-2.5 py-1 rounded-full text-xs font-medium capitalize" style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}>
                {entry.source === "photo" ? "Photo" : entry.source === "dictate" ? "Dictate" : entry.source === "text" ? "Typed" : "Voice"}
              </span>
            )}
            {typeof entry.duration_ms === "number" && entry.duration_ms > 0 && (
              <span className="px-2.5 py-1 rounded-full text-xs font-medium" style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}>
                {Math.floor(entry.duration_ms / 60000)}:{String(Math.floor((entry.duration_ms % 60000) / 1000)).padStart(2, "0")}
              </span>
            )}
            {entry.is_sample && (
              <span
                className="px-2.5 py-1 rounded-full text-xs font-medium"
                style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm)" }}
              >
                {t("sampleTag") || "Sample entry"}
              </span>
            )}
          </div>

          {!editing ? (
            <>
              {entry.summary && (
                <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>{entry.summary}</p>
              )}
              <div
                className="rounded-xl p-4 sm:p-5 border text-[0.98rem] leading-[1.72] whitespace-pre-wrap"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
              >
                {renderHighlightedTranscript(entry.transcript, activeQuote)}
              </div>

              {entry.clean_copy && (
                <div
                  className="rounded-xl p-4 border text-sm leading-relaxed"
                  style={{ backgroundColor: "var(--surface-tint)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
                >
                  <p className="text-xs font-semibold mb-1" style={{ color: "var(--accent)" }}>
                    {t("cleanCopyLabel") || "Clean copy"}
                  </p>
                  <p>{entry.clean_copy}</p>
                </div>
              )}

              {translation && (
                <div
                  className="rounded-xl p-4 border text-sm leading-relaxed"
                  style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  <p className="text-xs font-semibold mb-1" style={{ color: "var(--accent)" }}>
                    {trInfo.label}
                  </p>
                  <p className="whitespace-pre-wrap">{translation}</p>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSaveEdit} className="space-y-3">
              <textarea
                rows={6}
                maxLength={4000}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void handleSaveEdit(e as unknown as React.FormEvent); } }}
                className="w-full rounded-xl border p-3.5 text-sm leading-relaxed"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border-strong)", color: "var(--ink)" }}
              />
              {showDevaPicker && (
                <div className="flex items-center gap-2 text-sm">
                  <label htmlFor="editDevaSelect" style={{ color: "var(--ink-soft)" }}>
                    हिन्दी / मराठी:
                  </label>
                  <select
                    id="editDevaSelect"
                    value={editDevaLang}
                    onChange={(e) => setEditDevaLang(e.target.value)}
                    className="rounded-lg border px-2.5 py-1 text-sm"
                    style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                  >
                    <option value="hi-IN">हिन्दी</option>
                    <option value="mr-IN">मराठी</option>
                  </select>
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium cursor-pointer"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  <Check className="w-4 h-4" />
                  {saving ? "Saving…" : t("saveEntry") || "Save changes"}
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
                  style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Evidence chips (click to highlight exact words) */}
          {(people.length > 0 || themes.length > 0 || wins.length > 0 || intentions.length > 0) && (
            <div className="space-y-3 pt-2">
              <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
                Select a chip to highlight the exact words in your entry.
              </p>

              {people.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium mr-1" style={{ color: "var(--ink-soft)" }}>
                    People
                  </span>
                  {people.map((p) => {
                    const selected = activeQuote && p.quote && activeQuote === p.quote;
                    return (
                      <div key={p.name} className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setActiveQuote(selected ? null : p.quote || p.name)}
                          className="px-2.5 py-1 rounded-full text-xs font-medium border transition-colors cursor-pointer"
                          style={{
                            backgroundColor: selected ? "var(--warm-soft)" : "var(--accent-soft)",
                            borderColor: selected ? "var(--warm)" : "transparent",
                            color: selected ? "var(--ink)" : "var(--accent)",
                          }}
                        >
                          {p.name}
                        </button>
                        <button
                          type="button"
                          title={`Open ${p.name}'s timeline`}
                          onClick={() => {
                            closeEntryModal();
                            navigate("person", p.name);
                          }}
                          className="p-1 rounded-full hover:opacity-80 cursor-pointer"
                          style={{ color: "var(--ink-faint)" }}
                        >
                          <User className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}

              {themes.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium mr-1" style={{ color: "var(--ink-soft)" }}>
                    Themes
                  </span>
                  {themes.map((th) => {
                    const selected = activeQuote && th.quote && activeQuote === th.quote;
                    return (
                      <button
                        key={th.name}
                        type="button"
                        onClick={() => setActiveQuote(selected ? null : th.quote || th.name)}
                        className="px-2.5 py-1 rounded-full text-xs font-medium border cursor-pointer"
                        style={{
                          backgroundColor: selected ? "var(--warm-soft)" : "var(--surface-2)",
                          borderColor: selected ? "var(--warm)" : "transparent",
                          color: "var(--ink-soft)",
                        }}
                      >
                        {th.name}
                      </button>
                    );
                  })}
                </div>
              )}

              {(wins.length > 0 || intentions.length > 0) && (
                <div className="grid sm:grid-cols-2 gap-3 pt-1">
                  {wins.length > 0 && (
                    <div className="rounded-xl p-3.5 border" style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}>
                      <p className="text-xs font-semibold mb-1.5" style={{ color: "var(--sage)" }}>
                        Small win
                      </p>
                      <div className="space-y-1">
                        {wins.map((w) => (
                          <button
                            key={w.name}
                            type="button"
                            onClick={() => setActiveQuote(activeQuote === w.quote ? null : w.quote || w.name)}
                            className="block text-left text-sm hover:underline cursor-pointer"
                            style={{ color: "var(--ink)" }}
                          >
                            {w.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  {intentions.length > 0 && (
                    <div className="rounded-xl p-3.5 border" style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}>
                      <p className="text-xs font-semibold mb-1.5" style={{ color: "var(--accent)" }}>
                        For tomorrow
                      </p>
                      <div className="space-y-1">
                        {intentions.map((it) => (
                          <button
                            key={it.name}
                            type="button"
                            onClick={() => setActiveQuote(activeQuote === it.quote ? null : it.quote || it.name)}
                            className="block text-left text-sm hover:underline cursor-pointer"
                            style={{ color: "var(--ink)" }}
                          >
                            {it.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Action bar */}
        <div className="pt-4 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap items-center gap-2">
            {!entry.is_local && (
              <button
                type="button"
                disabled={translating}
                onClick={handleTranslate}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Languages className="w-3.5 h-3.5" />
                {translating ? "Translating…" : translation ? "Hide translation" : `Read in ${trInfo.label}`}
              </button>
            )}
            {!entry.is_sample && !entry.is_local && !editing && (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit
              </button>
            )}
          </div>

          {!entry.is_sample && !entry.is_local && (
            <button
              type="button"
              disabled={deleting}
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
              style={{
                borderColor: deleteArmed ? "var(--record)" : "var(--border)",
                backgroundColor: deleteArmed ? "var(--record)" : "transparent",
                color: deleteArmed ? "#FFFFFF" : "var(--record)",
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deleting ? "Deleting…" : deleteArmed ? "Tap again to delete" : "Delete"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
