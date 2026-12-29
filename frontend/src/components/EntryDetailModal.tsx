import React, { useEffect, useRef, useState } from "react";
import { Check, Languages, Pencil, RefreshCw, Trash2, User, X } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { useDialogA11y } from "../hooks/useDialogA11y";
import { aajApi, ApiError, errorMessage, normalizeEntry } from "../api/client";
import { getDeviceId } from "../utils/storage";
import type { DiaryEntry } from "../types/aaj";
import { fmtDate } from "../utils/dates";
import { MOODS, moodOf, normTags } from "../utils/entries";
import { API_LANG_OPTIONS, isDevanagariDominant, langName, translateTarget, typedEntryLanguage } from "../data/languages";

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
    selectedEntryId, selectedEntryQuote,
    closeEntryModal,
    lang,
    t,
    refreshEntries, applyDiaryWrite,
    showToast,
    navigate,
    ensurePrivacy,
    health,
    hasSarvamKey,
    updateLocalEntry,
    deleteDiaryEntry,
    retryLocalEntry,
  } = useAaj();

  const entry = entries.find((e) => e.id === selectedEntryId) || null;
  const [activeQuote, setActiveQuote] = useState<string | null>(null);
  const [translation, setTranslation] = useState<string | null>(null);
  const [translating, setTranslating] = useState<boolean>(false);
  const [targetLang, setTargetLang] = useState<string>("");
  const [editTitle, setEditTitle] = useState<string>("");
  const [retrying, setRetrying] = useState<boolean>(false);
  // What the visible translation belongs to; a slow reply for anything else is dropped.
  const translationKeyRef = useRef("");
  const [editing, setEditing] = useState<boolean>(false);
  const [editText, setEditText] = useState<string>("");
  const [editBase, setEditBase] = useState<DiaryEntry | null>(null);
  const [editConflict, setEditConflict] = useState<DiaryEntry | null>(null);
  const editSessionRef = useRef(0);
  const [editDevaLang, setEditDevaLang] = useState<string>("hi-IN");
  const [saving, setSaving] = useState<boolean>(false);
  const [deleteArmed, setDeleteArmed] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);

  useEffect(() => {
    setActiveQuote(selectedEntryQuote && entry?.transcript.includes(selectedEntryQuote) ? selectedEntryQuote : null);
    setTranslation(null);
    setTranslating(false);
    translationKeyRef.current = "";
    editSessionRef.current++;
    setEditing(false);
    setSaving(false);
    setEditBase(null);
    setEditConflict(null);
    setDeleteArmed(false);
    if (entry) setTargetLang(translateTarget(entry.language, lang).target);
  }, [entry?.id, selectedEntryQuote]);

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeDetail = () => {
    if (saving) return;
    if (editing && editBase && (
      editConflict || editText !== editBase.transcript || editTitle !== (editBase.title || "") ||
      editDevaLang !== (editBase.language === "mr-IN" ? "mr-IN" : "hi-IN")
    ) && !window.confirm(t("editDiscard"))) return;
    closeEntryModal();
  };
  useDialogA11y(Boolean(entry), closeDetail, dialogRef);
  useEffect(()=>{
    if (selectedEntryQuote && activeQuote===selectedEntryQuote)
      dialogRef.current?.querySelector("mark.quote-highlight")?.scrollIntoView({block:"nearest"});
  },[selectedEntryQuote,activeQuote,selectedEntryId]);

  if (!entry) return null;

  const mood = moodOf(entry);
  const people = normTags(entry.people);
  const themes = normTags(entry.themes);
  const wins = normTags(entry.wins);
  const intentions = normTags(entry.intentions);
  const targetOptions = API_LANG_OPTIONS.filter((opt) => opt.value !== entry.language);
  const targetLabel = langName(targetLang);
  const showDevaPicker = isDevanagariDominant(editText);

  const handleTranslate = async (target: string, toggle = false) => {
    if (toggle && translation) {
      setTranslation(null);
      return;
    }
    ensurePrivacy(async () => {
      const key = `${entry.id}:${target}`;
      translationKeyRef.current = key;
      setTranslation(null);
      setTranslating(true);
      try {
        const res = await aajApi.translateEntry(entry.id, target);
        if (translationKeyRef.current !== key) return;
        if (res.translation.trim()) {
          setTranslation(res.translation);
        } else {
          showToast(
            res.source === "unsupported"
              ? "This entry's language can't be translated yet."
              : hasSarvamKey || health?.sarvam_configured
              ? "Translation is unavailable right now. Please try again in a moment."
              : "Translation needs a Sarvam API key. You can add one in Settings."
          );
        }
      } catch (err) {
        if (translationKeyRef.current === key) {
          showToast(errorMessage(err, t("genericError")));
        }
      } finally {
        if (translationKeyRef.current === key) setTranslating(false);
      }
    });
  };

  const startEditing = () => {
    editSessionRef.current++;
    setEditBase(entry);
    setEditConflict(null);
    setEditText(entry.transcript || "");
    setEditTitle(entry.title || "");
    setEditDevaLang(entry.language === "mr-IN" ? "mr-IN" : "hi-IN");
    setEditing(true);
  };

  const handleSaveEdit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const cleaned = editText.trim();
    if (!cleaned || saving || editConflict || !editBase) return;

    if (entry.is_local) {
      if (updateLocalEntry(entry.id, cleaned, typedEntryLanguage(cleaned, editDevaLang))) {
        setEditing(false);
        showToast(t("editDone"));
      } else {
        showToast("This device is out of storage. Your change was not saved.");
      }
      return;
    }

    // Send only what changed: an untouched transcript isn't re-analysed, and its clean
    // copy survives a title edit.
    const title = editTitle.trim();
    const patch: { transcript?: string; language?: string; title?: string } = {};
    if (cleaned !== editBase.transcript.trim()) patch.transcript = cleaned;
    if (title && (title !== (editBase.title || "") || patch.transcript)) patch.title = title;
    // Hindi and Marathi share a script, so only the user can tell us. Everything else is
    // left to the server, which keeps Hinglish/Gujlish entries in their own language.
    if (isDevanagariDominant(cleaned) && editDevaLang !== editBase.language) {
      patch.language = editDevaLang;
    }
    if (!Object.keys(patch).length) {
      setEditing(false);
      return;
    }
    if (typeof editBase.revision !== "number") {
      showToast(t("editReload"));
      return;
    }
    const revision = editBase.revision;
    const session = editSessionRef.current;
    const owner = getDeviceId();
    const stillEditing = () => session === editSessionRef.current && owner === getDeviceId();
    ensurePrivacy(async () => {
      if (!stillEditing()) return;
      setSaving(true);
      try {
        await applyDiaryWrite(() => aajApi.updateEntry(entry.id, {...patch, expected_revision: revision}));
        if (!stillEditing()) return;
        await refreshEntries();
        if (!stillEditing()) return;
        translationKeyRef.current = "";
        setTranslation(null);
        setTranslating(false);
        setActiveQuote(null);
        setEditing(false);
        setEditBase(null);
        showToast(t("editDone") || "Saved changes");
      } catch (err) {
        if (!stillEditing()) return;
        if (err instanceof ApiError && err.status === 409 && err.detail &&
            typeof err.detail === "object" && "code" in err.detail &&
            err.detail.code === "edit_conflict" && "current" in err.detail) {
          const latest = normalizeEntry(err.detail.current);
          if (latest.id === entry.id && typeof latest.revision === "number") {
            // Preserve the draft and its starting version. A second tap must
            // not overwrite the saved content until the user compares both.
            setEditConflict(latest);
            return;
          }
        }
        showToast(err instanceof ApiError && err.status === 428
          ? t("editReload") : errorMessage(err, t("genericError")));
      } finally {
        if (stillEditing()) setSaving(false);
      }
    });
  };

  const resolveConflict = (keepDraft: boolean) => {
    if (!editConflict || !editBase) return;
    // Rebase unchanged fields on the latest version; preserve the fields the
    // user actually changed. The user may continue editing before pressing Save.
    if (!keepDraft || editText === editBase.transcript) setEditText(editConflict.transcript);
    if (!keepDraft || editTitle === (editBase.title || "")) setEditTitle(editConflict.title || "");
    if (!keepDraft || editDevaLang === (editBase.language === "mr-IN" ? "mr-IN" : "hi-IN")) {
      setEditDevaLang(editConflict.language === "mr-IN" ? "mr-IN" : "hi-IN");
    }
    setEditBase(editConflict);
    setEditConflict(null);
    void refreshEntries();
  };

  const handleRetryLocal = async () => {
    setRetrying(true);
    try {
      await retryLocalEntry(entry.id);
    } finally {
      setRetrying(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setDeleting(true);
    try {
      await deleteDiaryEntry(entry);
    } catch (err) {
      showToast(errorMessage(err, t("genericError")));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ backgroundColor: "rgba(15, 20, 28, 0.56)", backdropFilter: "blur(4px)" }}
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) closeDetail();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="entryModalTitle"
        className="w-full sm:max-w-2xl max-h-[90dvh] overflow-y-auto rounded-t-3xl sm:rounded-2xl border p-5 sm:p-7 shadow-2xl"
        style={{ outline: "none", backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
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
            onClick={closeDetail} disabled={saving}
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
              <span className="px-2.5 py-1 rounded-full text-xs font-medium" style={{ backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }}>
                {t(
                  entry.source === "photo"
                    ? "sourcePhoto"
                    : entry.source === "dictate"
                    ? "sourceDictate"
                    : entry.source === "text"
                    ? "sourceTyped"
                    : "sourceVoice"
                )}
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
                style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm-text)" }}
              >
                {t("sampleTag") || "Sample entry"}
              </span>
            )}
          </div>

          {entry.is_local && (
            <div
              className="rounded-xl p-3.5 border flex flex-wrap items-center justify-between gap-2 text-xs"
              style={{ backgroundColor: "var(--surface-tint)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              <span role="status">
                {entry._syncError ? `${t("syncFailedTag")}: ${entry._syncError}` : t("detailLocalNote")}
              </span>
              <button
                type="button"
                disabled={retrying}
                onClick={handleRetryLocal}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium cursor-pointer disabled:opacity-50"
                style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
              >
                <RefreshCw className="w-3.5 h-3.5" />
                {retrying ? t("syncing") : t("syncRetryBtn")}
              </button>
            </div>
          )}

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
                  {entry.clean_corrections && entry.clean_corrections.length > 0 && (
                    <ul className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
                      <li>{t("dictateCorrections")}</li>
                      {entry.clean_corrections.map((c, idx) => (
                        <li
                          key={idx}
                          className="px-2 py-0.5 rounded-md"
                          style={{ backgroundColor: "var(--surface-2)" }}
                        >
                          <span className="line-through opacity-70">{c.heard}</span> {c.wrote}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              {translation && (
                <div
                  className="rounded-xl p-4 border text-sm leading-relaxed"
                  style={{ backgroundColor: "var(--accent-soft)", borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  <p className="text-xs font-semibold mb-1" style={{ color: "var(--accent)" }}>
                    {targetLabel}
                  </p>
                  <p className="whitespace-pre-wrap">{translation}</p>
                </div>
              )}
            </>
          ) : (
            <form onSubmit={handleSaveEdit} className="space-y-3">
              {!entry.is_local && (
                <label className="block text-xs font-medium space-y-1" style={{ color: "var(--ink-soft)" }}>
                  <span>{t("editTitleLabel")}</span>
                  <input
                    type="text"
                    maxLength={80}
                    value={editTitle} readOnly={saving}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-xl border px-3.5 py-2 text-sm"
                    style={{ backgroundColor: "var(--bg)", borderColor: "var(--border-strong)", color: "var(--ink)" }}
                  />
                </label>
              )}
              <textarea
                rows={6}
                maxLength={12000}
                aria-label={t("editTextLabel")}
                value={editText} readOnly={saving}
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
                    value={editDevaLang} disabled={saving}
                    onChange={(e) => setEditDevaLang(e.target.value)}
                    className="rounded-lg border px-2.5 py-1 text-sm"
                    style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                  >
                    <option value="hi-IN">हिन्दी</option>
                    <option value="mr-IN">मराठी</option>
                  </select>
                </div>
              )}
              {editConflict && (
                <section role="alert" className="rounded-xl p-3.5 border space-y-3"
                  style={{ backgroundColor: "var(--surface-tint)", borderColor: "var(--border-strong)", color: "var(--ink)" }}>
                  <p className="text-sm">{t("editConflict")}</p>
                  <div className="border rounded-lg p-3 space-y-1 text-sm" style={{ borderColor: "var(--border)", backgroundColor: "var(--bg)" }}>
                    <p className="text-xs font-semibold" style={{ color: "var(--accent)" }}>{t("editLatest")}</p>
                    {editConflict.title && <p className="font-medium">{editConflict.title}</p>}
                    <p className="whitespace-pre-wrap max-h-48 overflow-y-auto">{editConflict.transcript}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => resolveConflict(true)}
                      className="px-4 py-2 rounded-full text-sm font-medium border"
                      style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)", borderColor: "var(--accent)" }}>
                      {t("editKeepDraft")}
                    </button>
                    <button type="button" onClick={() => resolveConflict(false)}
                      className="px-4 py-2 rounded-full text-sm font-medium border"
                      style={{ borderColor: "var(--border)", color: "var(--ink)" }}>
                      {t("editUseSaved")}
                    </button>
                  </div>
                </section>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={saving || !!editConflict || !editText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium cursor-pointer"
                  style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
                >
                  <Check className="w-4 h-4" />
                  {saving ? t("saving") : t("editSave")}
                </button>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => { if (!editConflict || window.confirm(t("editDiscard"))) { setEditing(false); setEditConflict(null); setEditBase(null); } }}
                  className="px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
                  style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
                >
                  {t("editCancel")}
                </button>
              </div>
            </form>
          )}

          {/* Evidence chips (click to highlight exact words) */}
          {(people.length > 0 || themes.length > 0 || wins.length > 0 || intentions.length > 0) && (
            <div className="space-y-3 pt-2">
              <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
                {t("quoteTapHint")}
              </p>

              {people.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-medium mr-1" style={{ color: "var(--ink-soft)" }}>
                    {t("detailPeople")}
                  </span>
                  {people.map((p) => {
                    const selected = activeQuote === (p.quote || p.name);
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
                          title={t("personView", { name: p.name })}
                          aria-label={t("personView", { name: p.name })}
                          disabled={editing || saving}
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
                    {t("detailThemes")}
                  </span>
                  {themes.map((th) => {
                    const selected = activeQuote === (th.quote || th.name);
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
                        {t("detailWin")}
                      </p>
                      <div className="space-y-1">
                        {wins.map((w) => (
                          <button
                            key={w.name}
                            type="button"
                            onClick={() => setActiveQuote(activeQuote === (w.quote || w.name) ? null : w.quote || w.name)}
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
                        {t("detailIntention")}
                      </p>
                      <div className="space-y-1">
                        {intentions.map((it) => (
                          <button
                            key={it.name}
                            type="button"
                            onClick={() => setActiveQuote(activeQuote === (it.quote || it.name) ? null : it.quote || it.name)}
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

        {entry.is_sample && (
          <p className="pb-4 text-xs" style={{ color: "var(--ink-faint)" }}>
            {t("detailSampleNote")}
          </p>
        )}

        {/* Action bar */}
        <div className="pt-4 border-t flex flex-wrap items-center justify-between gap-2" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap items-center gap-2">
            {!entry.is_local && (
              <>
                <button
                  type="button"
                  disabled={translating}
                  onClick={() => handleTranslate(targetLang, true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
                  style={{ borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  <Languages className="w-3.5 h-3.5" />
                  {translating
                    ? t("translating")
                    : translation
                    ? t("showOriginal")
                    : t("translateReadIn", { lang: targetLabel })}
                </button>
                <select
                  value={targetLang}
                  onChange={(e) => {
                    setTargetLang(e.target.value);
                    // Already reading a translation: switch it. Otherwise wait for the button.
                    if (translation || translating) void handleTranslate(e.target.value);
                  }}
                  aria-label={t("langAria")}
                  className="rounded-full border px-2.5 py-1.5 text-xs"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
                >
                  {targetOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </>
            )}
            {!entry.is_sample && !editing && (
              <button
                type="button"
                onClick={startEditing}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--ink)" }}
              >
                <Pencil className="w-3.5 h-3.5" />
                {t("editBtn")}
              </button>
            )}
          </div>

          {!entry.is_sample && !editing && (
            <button
              type="button"
              disabled={deleting}
              onClick={handleDelete}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
              style={{
                borderColor: deleteArmed ? "var(--record)" : "var(--border)",
                backgroundColor: deleteArmed ? "var(--record)" : "transparent",
                color: deleteArmed ? "#FFFFFF" : "var(--danger)",
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              {deleteArmed ? t("deleteArm") : t("deleteBtn")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
