import React, { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bell,
  Check,
  Copy,
  Code2,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  KeyRound,
  Mic,
  Play,
  Printer,
  ShieldCheck,
  Trash2,
  Volume2,
} from "lucide-react";
import { prepareDiaryExport } from "../utils/diaryExport";
import { useAaj } from "../context/AajContext";
import { aajApi } from "../api/client";
import {
  getChosenVoice,
  getDeviceId,
  getSarvamApiKey,
  loadJSON,
  setChosenVoice,
  isValidDeviceId,
  getLocalEntries, getPendingDeletionIds, getDeletedClientIds,
  VOICES,
} from "../utils/storage";
import { chunkSrc, pickRecorderMime } from "../utils/audio";
import { isSoundEnabled, playSaveChime, setSoundEnabled } from "../utils/sounds";
import { DEFAULT_REMINDER_TIME, requestReminderPermission, saveReminder } from "../utils/reminder";
import { printDiaryEntries } from "../utils/print";
import { LANG_INFO } from "../data/languages";

export const SettingsPage: React.FC = () => {
  const {
    entries,
    lang,
    t,
    navigate,
    health,
    hasSarvamKey,
    hasSamples,
    hasOnlySamples,
    loadingEntries,
    clearSamples,
    restoreSamples,
    ensurePrivacy,
    saveSarvamKey,
    removeSarvamKey,
    deleteAllLocalAndRemote,
    restoreDeviceId,
    diarySessionEpoch,
    diaryTransitionBusy,
    identityPersisted,
    pendingAudioCount, pendingDeletionCount, refreshEntries,
    showToast,
    openPrivacyModal,
    installAvailable,
    promptInstall,
  } = useAaj();
  const installed = window.matchMedia?.("(display-mode: standalone)").matches;

  const [sarvamKeyInput, setSarvamKeyInput] = useState(getSarvamApiKey);
  const [showSarvamKey, setShowSarvamKey] = useState(false);
  const [verifyingKey, setVerifyingKey] = useState(false);
  const [keyStatus, setKeyStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const [voice, setVoice] = useState(getChosenVoice);
  const [previewingVoice, setPreviewingVoice] = useState<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  const [reminderOn, setReminderOn] = useState(() => loadJSON<boolean>("aaj_reminder_on", false));
  const [reminderTime, setReminderTime] = useState(() => loadJSON<string>("aaj_reminder_time", DEFAULT_REMINDER_TIME));
  const [reminderMsg, setReminderMsg] = useState("");
  const [soundsOn, setSoundsOn] = useState(isSoundEnabled);

  const deviceCode = getDeviceId();
  const [copied, setCopied] = useState(false);
  const [showDeviceCode, setShowDeviceCode] = useState(false);
  const [restoreInput, setRestoreInput] = useState("");
  const [restoreMsg, setRestoreMsg] = useState("");

  const [deleteConfirmation, setDeleteConfirmation] = useState<{owner: string; epoch: number} | null>(null);
  const deleteArmed = deleteConfirmation?.owner === deviceCode && deleteConfirmation.epoch === diarySessionEpoch;
  useEffect(() => {
    setDeleteConfirmation(null);
    setShowDeviceCode(false);
    setCopied(false);
  }, [diarySessionEpoch, deviceCode]);

  const handleSaveSarvamKey = async () => {
    const cleaned = sarvamKeyInput.trim();
    if (!cleaned) {
      setKeyStatus({ ok: false, msg: t("byokErrEmpty") });
      return;
    }
    if (!/^[\x21-\x7E]{8,256}$/.test(cleaned)) {
      setKeyStatus({ ok: false, msg: t("byokErrInvalid") });
      return;
    }
    await saveSarvamKey(cleaned);
    setKeyStatus({ ok: true, msg: t("byokSavedMsg") });
    showToast(t("byokSavedToast"));
  };

  const handleVerifySarvamKey = async () => {
    const candidate = sarvamKeyInput.trim();
    if (!candidate) {
      setKeyStatus({ ok: false, msg: t("byokErrEmpty") });
      return;
    }
    if (!/^[\x21-\x7E]{8,256}$/.test(candidate)) {
      setKeyStatus({ ok: false, msg: t("byokErrInvalid") });
      return;
    }
    setVerifyingKey(true);
    setKeyStatus(null);
    try {
      const res = await aajApi.verifyApiKey(candidate);
      setKeyStatus({
        ok: res.ok,
        msg: res.detail || (res.ok ? t("byokVerifiedMsg") : t("byokRejectedMsg")),
      });
      if (res.ok) {
        await saveSarvamKey(candidate);
        showToast(t("byokVerifiedToast"));
      }
    } catch (err) {
      setKeyStatus({
        ok: false,
        msg: err instanceof Error ? err.message : t("byokVerifyErr"),
      });
    } finally {
      setVerifyingKey(false);
    }
  };

  const handleClearSarvamKey = async () => {
    setSarvamKeyInput("");
    await removeSarvamKey();
    setKeyStatus({ ok: true, msg: t("byokRemovedMsg") });
    showToast(t("byokRemovedToast"));
  };

  const handleExport = async (format: "md" | "json") => {
    const owner = getDeviceId();
    // A server-side export can still contain a remotely committed lost-response
    // note or a letter derived from it until its deletion is acknowledged.
    if(getPendingDeletionIds(owner).length){showToast(t("deleteExportPending"));return;}
    const deleted=new Set(getDeletedClientIds(owner));
    const marker=JSON.stringify([...deleted].sort());
    try {
      const result = await prepareDiaryExport(format, entries.filter(e=>!e.client_id || !deleted.has(e.client_id)), getLocalEntries(owner), aajApi.exportBlob);
      if (getDeviceId() !== owner) return;
      if(getPendingDeletionIds(owner).length || marker!==JSON.stringify(getDeletedClientIds(owner).sort())){
        showToast(t("deleteExportPending"));return;
      }
      if (!result) { showToast(t("exportUnavailable")); return; }
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "aaj-diary" + (result.partial ? "-partial" : "") + "." + format;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast(t(result.partial ? "exportPartial" : "exportDone"));
    } catch { showToast(t("genericError")); }
  };

  const handleSelectVoice = (v: string) => {
    setVoice(v);
    setChosenVoice(v);
    showToast(t("voiceChosen"));
  };

  const handlePreviewVoice = (v: string) => {
    ensurePrivacy(async () => {
      setPreviewingVoice(v);
      try {
        const apiLang = LANG_INFO[lang]?.api || "en-IN";
        const res = await aajApi.voicePreview({ voice: v, language: apiLang });
        if (previewAudioRef.current && res.audio_base64) {
          previewAudioRef.current.src = chunkSrc(res.audio_base64);
          await previewAudioRef.current.play();
        }
      } catch {
        showToast(t("voiceFailed"));
      } finally {
        setPreviewingVoice(null);
      }
    });
  };

  const handleToggleReminder = async () => {
    if (reminderOn) {
      setReminderOn(false);
      saveReminder(false, reminderTime);
      setReminderMsg(t("reminderOff"));
      return;
    }
    const permission = await requestReminderPermission();
    if (permission !== "granted") {
      setReminderMsg(t(permission === "unsupported" ? "reminderUnsupported" : "reminderDenied"));
      return;
    }
    setReminderOn(true);
    saveReminder(true, reminderTime);
    setReminderMsg(t("reminderOn", { time: reminderTime }));
  };

  const handleCopyCode = async () => {
    try {
      await navigator.clipboard.writeText(deviceCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast(t("genericError"));
    }
  };

  const handleRestoreCode = async () => {
    if (diaryTransitionBusy) return;
    // A restore attempt always disarms an earlier destructive confirmation.
    setDeleteConfirmation(null);
    setRestoreMsg("");
    const trimmed = restoreInput.trim();
    if (!isValidDeviceId(trimmed)) {
      setRestoreMsg(t("recoveryBad"));
      return;
    }
    const unsynced = getLocalEntries().length + pendingAudioCount;
    if (trimmed !== getDeviceId() && unsynced > 0 && !window.confirm(t("recoveryKeepQueue"))) {
      return;
    }
    try {
      if (!await restoreDeviceId(trimmed)) return;
    } catch (err) {
      setRestoreMsg(err instanceof Error ? err.message : t("recoveryStoreFailed"));
      return;
    }
    setShowDeviceCode(false);
    setRestoreInput("");
    setRestoreMsg(t("refreshed"));
  };

  const handleDeleteAll = async () => {
    if (diaryTransitionBusy || !identityPersisted) return;
    if (!deleteArmed) {
      setDeleteConfirmation({ owner: deviceCode, epoch: diarySessionEpoch });
      return;
    }
    const confirmation = deleteConfirmation;
    setDeleteConfirmation(null);
    try {
      await deleteAllLocalAndRemote(confirmation.owner, confirmation.epoch);
      showToast(t("deleteAllDone"));
    } catch (err) {
      showToast(err instanceof Error ? err.message : t("deleteAllFailed"));
    }
  };

  const mimeSupported = pickRecorderMime() || "Browser default";
  const hasMicApi = Boolean(typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia);
  const [micPerm, setMicPerm] = useState("unknown");
  useEffect(() => {
    let alive = true;
    try {
      navigator.permissions?.query({ name: "microphone" as PermissionName }).then((st) => {
        if (alive) setMicPerm(st.state);
        st.onchange = () => alive && setMicPerm(st.state);
      }).catch(() => alive && setMicPerm("unknown"));
    } catch { /* ignore */ }
    return () => { alive = false; };
  }, []);
  const lastRec = (() => { try { return JSON.parse(localStorage.getItem("aaj_last_recording") || "null"); } catch { return null; } })();

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <h1 className="font-serif-editorial text-3xl font-normal" style={{ color: "var(--ink)" }}>
          {t("settingsTitle")}
        </h1>
        <button
          type="button"
          onClick={() => navigate("today")}
          className="inline-flex items-center gap-1.5 text-sm font-medium cursor-pointer hover:underline"
          style={{ color: "var(--accent)" }}
        >
          <ArrowLeft className="w-4 h-4" />
          {t("navToday")}
        </button>
      </div>

      {/* Sarvam AI API Key (BYOK) */}
      <section
        className="rounded-2xl border p-5 sm:p-6 space-y-4"
        style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <KeyRound className="w-4 h-4" style={{ color: "var(--accent)" }} />
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {t("byokTitle")}
            </h2>
          </div>
          <span
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium"
            style={
              hasSarvamKey
                ? { backgroundColor: "var(--accent-soft)", color: "var(--accent)" }
                : health?.server_key_configured
                ? { backgroundColor: "var(--surface-2)", color: "var(--ink-soft)" }
                : { backgroundColor: "var(--warm-soft)", color: "var(--warm-text)" }
            }
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            {hasSarvamKey
              ? t("byokStatusOwn")
              : health?.server_key_configured
              ? t("byokStatusServer")
              : t("byokStatusNeeded")}
          </span>
        </div>

        <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
          {t("byokBody")}
        </p>

        <div className="flex flex-col sm:flex-row gap-2">
          <div className="relative flex-1">
            <input
              id="sarvamApiKeyInput"
              type={showSarvamKey ? "text" : "password"}
              value={sarvamKeyInput}
              onChange={(e) => {
                setSarvamKeyInput(e.target.value);
                if (keyStatus) setKeyStatus(null);
              }}
              placeholder={t("byokInputPh")}
              autoComplete="off"
              spellCheck={false}
              aria-label={t("byokInputAria")}
              className="w-full pl-3.5 pr-10 py-2.5 rounded-xl border text-sm font-mono"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--ink)",
              }}
            />
            <button
              type="button"
              onClick={() => setShowSarvamKey((s) => !s)}
              aria-label={showSarvamKey ? t("byokHideAria") : t("byokShowAria")}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-lg cursor-pointer"
              style={{ color: "var(--ink-faint)" }}
            >
              {showSarvamKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <button
            type="button"
            onClick={handleSaveSarvamKey}
            className="px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer shrink-0"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            {t("byokSave")}
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={verifyingKey}
              onClick={handleVerifySarvamKey}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer disabled:opacity-50"
              style={{ borderColor: "var(--border)", color: "var(--ink)" }}
            >
              {verifyingKey ? t("byokChecking") : t("byokTest")}
            </button>
            {hasSarvamKey && (
              <button
                type="button"
                onClick={handleClearSarvamKey}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
                style={{ borderColor: "var(--border)", color: "var(--danger)" }}
              >
                <Trash2 className="w-3.5 h-3.5" />
                {t("byokRemove")}
              </button>
            )}
          </div>
          <a
            href="https://dashboard.sarvam.ai/"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium hover:underline"
            style={{ color: "var(--accent)" }}
          >
            {t("byokGetKey")}
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>

        {keyStatus && (
          <p
            role="status"
            className="text-xs font-medium"
            style={{ color: keyStatus.ok ? "var(--accent)" : "var(--danger)" }}
          >
            {keyStatus.msg}
          </p>
        )}
      </section>

      {/* Export */}
      <section className="rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <div>
          <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
            {t("exportTitle")}
          </h2>
          <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
            {t("exportBody")}
          </p>
        </div>
        {pendingDeletionCount>0 && (
          <div role="status" className="rounded-xl border p-3 text-sm space-y-2" style={{borderColor:"var(--border)",color:"var(--ink-soft)"}}>
            <p>{t("deletePending")}</p>
            <button type="button" onClick={()=>void refreshEntries()}
              className="font-semibold underline" style={{color:"var(--ink)"}}>{t("deleteRetry")}</button>
          </div>
        )}
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={() => handleExport("md")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold cursor-pointer"
            style={{ backgroundColor: "var(--accent)", color: "var(--accent-ink)" }}
          >
            <Download className="w-4 h-4" />
            {t("exportMd")}
          </button>
          <button
            type="button"
            onClick={() => handleExport("json")}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
            style={{ borderColor: "var(--border)", color: "var(--ink)" }}
          >
            <Download className="w-4 h-4" />
            {t("exportJson")}
          </button>
          <button
            type="button"
            disabled={loadingEntries || diaryTransitionBusy}
            onClick={() => {
              if (getPendingDeletionIds(getDeviceId()).length) {
                showToast(t("deleteExportPending"));
                return;
              }
              const deleted = new Set(getDeletedClientIds());
              const visible = entries.filter(e => !e.client_id || !deleted.has(e.client_id));
              if (!printDiaryEntries(visible, lang, hasOnlySamples)) showToast(t("calEmptyAll"));
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-medium border cursor-pointer"
            style={{ borderColor: "var(--border)", color: "var(--ink)" }}
          >
            <Printer className="w-4 h-4" />
            {t("exportPdf")}{hasOnlySamples && " · " + t("sampleTag")}
          </button>
        </div>
      </section>

      {/* Tactile sound cues (opt-in) */}
      <section className="rounded-2xl border surface-sheet p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
              {t("soundTitle")}
            </h2>
            <p className="text-sm mt-1" style={{ color: "var(--ink-soft)" }}>
              {t("soundBody")}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playSaveChime(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium border cursor-pointer"
              style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
            >
              <Play className="w-3 h-3" />
              {t("voicePreview")}
            </button>
            <button
              type="button"
              role="switch"
              aria-checked={soundsOn}
              aria-label={t("soundTitle")}
              onClick={() => {
                const next = !soundsOn;
                setSoundsOn(next);
                setSoundEnabled(next);
                if (next) playSaveChime(true);
              }}
              className="px-4 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors"
              style={{
                backgroundColor: soundsOn ? "var(--accent)" : "var(--surface-well)",
                color: soundsOn ? "var(--accent-ink)" : "var(--ink-soft)",
              }}
            >
              {soundsOn ? t("reminderDisable") : t("reminderEnable")}
            </button>
          </div>
        </div>
      </section>

      {/* Letter voice */}
      <section className="rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex items-center gap-2">
          <Volume2 className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
            {t("voiceTitle")}
          </h2>
        </div>
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          {t("voiceBody")}
        </p>

        <div className="grid sm:grid-cols-3 gap-2.5" role="radiogroup" aria-label={t("voiceTitle")}>
          {VOICES.map((v) => {
            const active = voice === v;
            return (
              <div
                key={v}
                className="rounded-xl border px-3.5 py-2.5 flex items-center justify-between gap-2"
                style={{
                  backgroundColor: active ? "var(--accent-soft)" : "var(--bg)",
                  borderColor: active ? "var(--accent)" : "var(--border)",
                }}
              >
                <button
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => handleSelectVoice(v)}
                  className="text-sm font-medium capitalize cursor-pointer text-left flex-1"
                  style={{ color: active ? "var(--accent)" : "var(--ink)" }}
                >
                  {v}
                </button>
                <button
                  type="button"
                  disabled={previewingVoice === v}
                  onClick={() => handlePreviewVoice(v)}
                  aria-label={`${t("voicePreview")}: ${v}`}
                  className="w-7 h-7 rounded-full inline-flex items-center justify-center border cursor-pointer"
                  style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)", color: "var(--ink-soft)" }}
                >
                  <Play className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
        <audio ref={previewAudioRef} preload="none" />
      </section>

      {/* Nightly reminder & PWA install */}
      <section className="rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
            {t("reminderTitle")}
          </h2>
        </div>
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          {t("reminderBody")}
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            type="time"
            value={reminderTime}
            onChange={(e) => {
              const time = e.target.value;
              if (!time) return; // cleared or half-typed
              setReminderTime(time);
              saveReminder(reminderOn, time);
              if (reminderOn) setReminderMsg(t("reminderOn", { time }));
            }}
            aria-label={t("reminderTimeAria")}
            className="h-10 px-3 rounded-xl border text-sm"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
          />
          <button
            type="button"
            aria-pressed={reminderOn}
            onClick={handleToggleReminder}
            className="h-10 px-4 rounded-full text-sm font-semibold border cursor-pointer"
            style={{
              backgroundColor: reminderOn ? "var(--accent)" : "var(--bg)",
              borderColor: reminderOn ? "var(--accent)" : "var(--border)",
              color: reminderOn ? "var(--accent-ink)" : "var(--ink)",
            }}
          >
            {reminderOn ? t("reminderDisable") : t("reminderEnable")}
          </button>
          {installAvailable && (
            <button
              type="button"
              onClick={() => void promptInstall()}
              className="h-10 px-4 rounded-full text-sm font-medium border cursor-pointer"
              style={{ borderColor: "var(--border)", color: "var(--accent)" }}
            >
              {t("installBtn")}
            </button>
          )}
        </div>
        {!installAvailable && !installed && (
          <p className="text-xs" style={{ color: "var(--ink-faint)" }}>
            {t("installHint")}
          </p>
        )}
        {reminderMsg && (
          <p role="status" className="text-xs" style={{ color: "var(--ink-soft)" }}>
            {reminderMsg}
          </p>
        )}
      </section>

      {/* Recovery code */}
      <section className="rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex items-center gap-2">
          <KeyRound className="w-4 h-4" style={{ color: "var(--accent)" }} />
          <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>
            {t("recoveryTitle")}
          </h2>
        </div>
        <p className="text-sm leading-relaxed" style={{ color: "var(--ink-soft)" }}>
          {t("recoveryBody")}
        </p>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <input
              id="deviceRecoveryCode"
              type={showDeviceCode ? "text" : "password"}
              readOnly
              autoComplete="off"
              value={deviceCode}
              aria-label={t("recoveryTitle")}
              className="w-full min-w-0 h-11 pl-3 pr-12 rounded-xl border text-xs font-mono-code"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
            />
            <button type="button" className="absolute right-0 top-0 grid h-11 w-11 place-items-center rounded-lg cursor-pointer"
              aria-controls="deviceRecoveryCode" aria-label={t(showDeviceCode ? "recoveryHide" : "recoveryShow")}
              onClick={() => setShowDeviceCode((visible) => !visible)} style={{ color: "var(--ink-soft)" }}>
              {showDeviceCode ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
            </button>
          </div>
          <button
            type="button"
            onClick={handleCopyCode}
            className="h-10 px-4 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border cursor-pointer"
            style={{ borderColor: "var(--border)", color: "var(--ink)" }}
          >
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? t("recoveryCopied") : t("recoveryCopy")}
          </button>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
          <input
            type="password"
            autoCapitalize="none"
            autoComplete="off"
            spellCheck={false}
            aria-label={t("recoveryImportPh")}
            disabled={diaryTransitionBusy}
            value={restoreInput}
            onChange={(e) => setRestoreInput(e.target.value)}
            placeholder={t("recoveryImportPh")}
            className="min-w-0 flex-1 h-11 px-3 rounded-xl border text-xs font-mono-code"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)", color: "var(--ink)" }}
          />
          <button
            type="button"
            onClick={handleRestoreCode}
            disabled={diaryTransitionBusy}
            className="h-10 px-4 rounded-xl text-xs font-semibold border cursor-pointer disabled:opacity-50 disabled:cursor-default"
            style={{ borderColor: "var(--border)", color: "var(--accent)" }}
          >
            {t("recoveryRestore")}
          </button>
        </div>
        {restoreMsg && (
          <p role="status" className="text-xs" style={{ color: "var(--ink-soft)" }}>
            {restoreMsg}
          </p>
        )}
      </section>

      <section className="rounded-2xl border p-5 sm:p-6 space-y-2" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>{t("sampleBadge")}</h2>
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>{t("sampleRestoreBody")}</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="px-4 py-2 rounded-full text-sm font-semibold border cursor-pointer" style={{ borderColor: "var(--border)", color: "var(--ink)" }}
            onClick={async () => {
              try { await restoreSamples(); showToast(t("sampleRestored")); }
              catch { showToast(t("genericError")); }
            }}>
            {t("sampleRestoreBtn")}
          </button>
          {hasSamples && (
            <button type="button" className="px-4 py-2 rounded-full text-sm font-medium border cursor-pointer" style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}
              onClick={async () => {
                try {
                  await clearSamples();
                  showToast(t("sampleCleared"));
                } catch {
                  showToast(t("genericError"));
                }
              }}>
              {t("clearSample")}
            </button>
          )}
        </div>
      </section>

      {/* Danger zone */}
      <section className="rounded-2xl border p-5 sm:p-6 space-y-3" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <h2 className="font-serif-editorial text-xl font-normal" style={{ color: "var(--danger)" }}>
          {t("dangerTitle")}
        </h2>
        <p className="text-sm" style={{ color: "var(--ink-soft)" }}>
          {t("dangerBody")}
        </p>
        <button
          type="button"
          disabled={diaryTransitionBusy || !identityPersisted}
          onClick={handleDeleteAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-sm font-semibold border cursor-pointer disabled:opacity-50 disabled:cursor-default"
          style={{
            borderColor: "var(--record)",
            backgroundColor: deleteArmed ? "var(--record)" : "transparent",
            color: deleteArmed ? "#FFFFFF" : "var(--danger)",
          }}
        >
          <Trash2 className="w-4 h-4" />
          {deleteArmed ? t("deleteAllArm") : t("deleteAll")}
        </button>
      </section>

      {/* Mic diagnostics */}
      <details className="rounded-2xl border p-5" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <summary className="text-sm font-medium cursor-pointer flex items-center gap-2" style={{ color: "var(--ink-soft)" }}>
          <Mic className="w-4 h-4" />
          {t("diagTitle")}
        </summary>
        <dl className="mt-3 grid grid-cols-2 gap-2 text-xs" style={{ color: "var(--ink-soft)" }}>
          <dt className="font-medium">Microphone API</dt>
          <dd>{hasMicApi ? "Available" : "Unavailable"}</dd>
          <dt className="font-medium">{t("diagMime")}</dt>
          <dd>{mimeSupported}</dd>
          <dt className="font-medium">Secure context</dt>
          <dd>{typeof window !== "undefined" && window.isSecureContext ? "Yes" : "No"}</dd>
          <dt className="font-medium">{t("diagBackend")}</dt>
          <dd>{health ? t("diagOk") : t("diagDown")}</dd>
          <dt className="font-medium">{t("diagPermission")}</dt>
          <dd className="capitalize">{micPerm}</dd>
          <dt className="font-medium">{t("diagBlob")}</dt>
          <dd>{lastRec ? `${Math.round((lastRec.size || 0) / 1024)} KB · ${((lastRec.durationMs || 0) / 1000).toFixed(1)}s` : t("diagNotYet")}</dd>
          <dt className="font-medium">{t("diagStatus")}</dt>
          <dd>{lastRec?.status ?? "—"}</dd>
          <dt className="font-medium">{t("diagError")}</dt>
          <dd>{lastRec?.error || t("diagNone")}</dd>
        </dl>
      </details>

      <section aria-labelledby="settingsAboutTitle" className="rounded-2xl border p-5 sm:p-6 space-y-4" style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}>
        <div className="flex items-center gap-2">
          <Code2 className="w-5 h-5" aria-hidden="true" style={{ color: "var(--accent)" }} />
          <h2 id="settingsAboutTitle" className="font-serif-editorial text-xl font-normal" style={{ color: "var(--ink)" }}>{t("aboutLink")}</h2>
        </div>
        <a href="https://github.com/hett-patell/aaj" target="_blank" rel="noopener noreferrer"
          className="flex items-center gap-3 rounded-xl border p-3.5 hover:bg-[var(--surface-tint)]" style={{ borderColor: "var(--border)", color: "var(--ink)" }}>
          <Code2 className="w-5 h-5 shrink-0" aria-hidden="true" style={{ color: "var(--accent)" }} />
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-semibold">{t("settingsSourceCode")}</span>
            <span className="block text-xs break-words mt-1" style={{ color: "var(--ink-soft)" }}>GitHub · hett-patell/aaj</span>
          </span>
          <ExternalLink className="w-4 h-4 shrink-0" aria-hidden="true" />
        </a>
        <nav className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm" style={{ color: "var(--accent)" }}>
          <a href="/landing" className="inline-flex items-center gap-2 min-h-11 underline underline-offset-4">{t("aboutLink")}</a>
          <button type="button" onClick={openPrivacyModal} className="inline-flex items-center gap-2 min-h-11 underline underline-offset-4 cursor-pointer">{t("privacyLink")}</button>
        </nav>
        <p className="border-t pt-3 text-xs" style={{ borderColor: "var(--border)", color: "var(--ink-soft)" }}>Team ShardListeners · Sarvam Year-End Hackathon</p>
      <div className="space-y-1 text-xs leading-relaxed" style={{color:"var(--ink-soft)"}}><p>{t("footerLine")}</p>{t("i18nNote") && <p>{t("i18nNote")}</p>}</div>
      </section>
    </div>
  );
};
