import React, { useState } from "react";
import { ArrowLeft, GitMerge } from "lucide-react";
import { useAaj } from "../context/AajContext";
import { aajApi } from "../api/client";
import { fmtDate } from "../utils/dates";
import { personMentions } from "../utils/entries";

export const PersonPage: React.FC = () => {
  const { personName, entries, lang, t, navigate, openEntryModal, refreshEntries, showToast, hasOnlySamples } = useAaj();
  const [mergeTarget, setMergeTarget] = useState("");
  const [merging, setMerging] = useState(false);

  const mentions = personMentions(entries, personName);
  const ownMentions = mentions.filter((m) => !m.entry.is_sample);
  const sampleMentionCount = mentions.length - ownMentions.length;

  const countLabel = (n: number) => (n === 1 ? t("personMentionOne") : t("personMentions", { n }));

  const handleMerge = async (ev: React.FormEvent) => {
    ev.preventDefault();
    const target = mergeTarget.trim();
    if (!target || target.toLowerCase() === personName.toLowerCase()) return;
    setMerging(true);
    try {
      const res = await aajApi.mergePeople(personName, target);
      const count = res.updated_entries ?? res.updated ?? 0;
      await refreshEntries();
      if (count > 0) {
        showToast(t("mergeDone", { from: personName, to: target }));
        navigate("person", target);
        setMergeTarget("");
      } else {
        showToast(t("personMergeErr"));
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("personMergeErr"));
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigate("insights")}
        className="inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer hover:underline"
        style={{ color: "var(--accent)" }}
      >
        <ArrowLeft className="w-4 h-4" />
        {t("navInsights")}
      </button>

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-serif-editorial text-3xl sm:text-4xl font-normal" style={{ color: "var(--ink)" }}>
            {personName || t("detailPeople")}
          </h1>
          <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
            {hasOnlySamples
              ? `${countLabel(mentions.length)} (${t("sampleTag")})`
              : countLabel(ownMentions.length) +
                (sampleMentionCount > 0 ? ` · ${t("personSampleSection")}: ${sampleMentionCount}` : "")}
          </p>
        </div>

        {!hasOnlySamples && ownMentions.length > 0 && (
          <form onSubmit={handleMerge} className="flex items-center gap-2">
            <input
              type="text"
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              placeholder={t("personMergePh")}
              aria-label={t("personMergeAria")}
              className="h-9 px-3 rounded-lg border text-xs sm:text-sm"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
            />
            <button
              type="submit"
              disabled={merging || !mergeTarget.trim()}
              className="h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer disabled:opacity-50"
              style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink)" }}
            >
              <GitMerge className="w-3.5 h-3.5" />
              {merging ? t("personMerging") : t("mergeBtn")}
            </button>
          </form>
        )}
      </div>

      {mentions.length === 0 ? (
        <div
          className="rounded-2xl border p-8 text-center text-sm"
          style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
        >
          <p>{t("personEmpty")}</p>
          <p className="mt-1">{t("personEmptyBody")}</p>
        </div>
      ) : (
        <ol className="space-y-3 border-l-2 pl-5 ml-2" style={{ borderColor: "var(--border)" }}>
          {mentions.map(({ entry, quote }) => (
            <li key={entry.id} className="relative">
              <span
                className="absolute -left-[27px] top-4 w-3 h-3 rounded-full border-2"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--accent)" }}
                aria-hidden="true"
              />
              <button
                type="button"
                onClick={() => openEntryModal(entry.id)}
                className="w-full text-left rounded-2xl border p-4 sm:p-5 transition-colors cursor-pointer"
                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
              >
                <div className="flex flex-wrap items-center gap-2 mb-1">
                  <p className="text-xs font-medium" style={{ color: "var(--ink-faint)" }}>
                    {fmtDate(entry.entry_date, lang)}
                  </p>
                  {entry.is_sample && (
                    <span
                      className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                      style={{ backgroundColor: "var(--warm-soft)", color: "var(--warm-text)" }}
                    >
                      {t("sampleTag")}
                    </span>
                  )}
                </div>
                <h2 className="font-serif-editorial text-lg font-medium mb-1.5" style={{ color: "var(--ink)" }}>
                  {entry.title || fmtDate(entry.entry_date, lang)}
                </h2>
                <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
                  {quote ? `“${quote}”` : entry.summary || entry.transcript.slice(0, 160)}
                </p>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
};
