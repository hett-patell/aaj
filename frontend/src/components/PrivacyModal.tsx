import React from "react";
import { Mail, MessageSquareQuote, Mic } from "lucide-react";
import { useAaj } from "../context/AajContext";

export const PrivacyModal: React.FC = () => {
  const { privacyOpen, closePrivacyModal, t } = useAaj();
  if (!privacyOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: "rgba(15, 20, 28, 0.56)", backdropFilter: "blur(4px)" }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="privacyModalTitle"
        className="w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-2xl border p-6 sm:p-7 shadow-2xl space-y-5"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div>
          <h2 id="privacyModalTitle" className="font-serif-editorial text-2xl font-medium" style={{ color: "var(--ink)" }}>
            {t("privacyTitle")}
          </h2>
        </div>

        <ol className="space-y-3.5">
          <li className="flex items-start gap-3">
            <span
              className="w-9 h-9 rounded-xl shrink-0 inline-flex items-center justify-center"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <Mic className="w-4 h-4" />
            </span>
            <div>
              <strong className="block text-sm font-semibold" style={{ color: "var(--ink)" }}>
                {t("onboard1Title")}
              </strong>
              <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
                {t("onboard1Body")}
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span
              className="w-9 h-9 rounded-xl shrink-0 inline-flex items-center justify-center"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <MessageSquareQuote className="w-4 h-4" />
            </span>
            <div>
              <strong className="block text-sm font-semibold" style={{ color: "var(--ink)" }}>
                {t("onboard2Title")}
              </strong>
              <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
                {t("onboard2Body")}
              </p>
            </div>
          </li>
          <li className="flex items-start gap-3">
            <span
              className="w-9 h-9 rounded-xl shrink-0 inline-flex items-center justify-center"
              style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
            >
              <Mail className="w-4 h-4" />
            </span>
            <div>
              <strong className="block text-sm font-semibold" style={{ color: "var(--ink)" }}>
                {t("onboard3Title")}
              </strong>
              <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
                {t("onboard3Body")}
              </p>
            </div>
          </li>
        </ol>

        <div
          className="text-sm leading-relaxed rounded-xl p-4 border space-y-2"
          style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
        >
          <p>
            Your voice is transcribed into text and never stored as audio. Handwritten photos are read for text and discarded immediately.
          </p>
          <p>
            No sign-up or email is required. You can export your diary or erase everything at any time from Settings.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => closePrivacyModal(true)}
            className="px-5 py-2.5 rounded-full text-sm font-semibold cursor-pointer"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            {t("privacyAccept")}
          </button>
          <button
            type="button"
            onClick={() => closePrivacyModal(false)}
            className="px-4 py-2.5 rounded-full text-sm font-medium border cursor-pointer"
            style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
          >
            {t("privacyBrowse")}
          </button>
        </div>
      </div>
    </div>
  );
};
