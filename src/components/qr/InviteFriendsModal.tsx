"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy, Crown, Download, Link2, Users, X } from "lucide-react";
import QRCode from "qrcode";
import QrCodeImage from "./QrCodeImage";
import { G } from "@/lib/game-ui-tokens";

export type InviteFriendsModalProps = {
  open: boolean;
  onClose: () => void;
  /** Full invite URL encoded in the QR code and shown in the link bar. */
  inviteUrl: string;
  /** Room code, used for the downloaded QR filename (`${roomCode}-invite-qr.png`). */
  roomCode: string;
  title?: string;
};

/** "Invite Friends" modal: QR code for the invite URL, a readonly invite
 * link bar with Copy Link, and a Download QR button. Everything comes
 * from props — no hardcoded domains or room codes. */
export default function InviteFriendsModal({ open, onClose, inviteUrl, roomCode, title = "Invite Friends" }: InviteFriendsModalProps) {
  const [copied, setCopied] = useState(false);
  const [downloadBusy, setDownloadBusy] = useState(false);
  const [downloadError, setDownloadError] = useState("");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const close = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    setCopied(false);
    setDownloadError("");
    onClose();
  }, [onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    },
    []
  );

  const copyLink = async () => {
    let ok = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(inviteUrl);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      // Fallback for browsers without async clipboard access.
      const textarea = document.createElement("textarea");
      textarea.value = inviteUrl;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        ok = document.execCommand("copy");
      } catch {
        ok = false;
      }
      document.body.removeChild(textarea);
    }
    if (ok) {
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 2000);
    }
  };

  const downloadQr = async () => {
    if (!inviteUrl || downloadBusy) return;
    setDownloadBusy(true);
    setDownloadError("");
    try {
      const dataUrl = await QRCode.toDataURL(inviteUrl, {
        errorCorrectionLevel: "M",
        margin: 1,
        width: 512,
        color: { dark: "#1e1033", light: "#ffffff" },
      });
      const a = document.createElement("a");
      a.href = dataUrl;
      a.download = `${roomCode}-invite-qr.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      setDownloadError("Could not generate the QR image — try again.");
    } finally {
      setDownloadBusy(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={close}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[#A855F7]/50 bg-[#151528] p-6 shadow-[0_0_32px_rgba(168,85,247,0.35)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="flex items-center gap-2 text-xl font-extrabold uppercase tracking-wide text-white">
            <Users className="text-violet" size={22} />
            {title}
          </h2>
          <button type="button" onClick={close} aria-label="Close invite dialog" className="shrink-0 rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-sm text-fog">Share the room with your friends!</p>

        {/* QR code */}
        <div className="mx-auto mt-5 w-fit rounded-2xl border border-[#A855F7]/40 bg-white p-3 shadow-[0_0_24px_rgba(168,85,247,0.35)]">
          <QrCodeImage value={inviteUrl} size={200} />
        </div>

        <p className="mt-4 flex items-center justify-center gap-1.5 text-center text-sm font-bold text-white">
          <Crown size={16} className="text-amber" />
          Room Code: <span className="font-mono text-amber">{roomCode}</span>
        </p>
        <p className="mt-1 text-center text-xs text-fog">Scan this QR code to join instantly!</p>

        {/* Invite link bar */}
        <div className="mt-5 flex items-center gap-2 rounded-xl border border-[#A855F7]/40 bg-[#0B0B1E] px-3 py-2">
          <Link2 size={16} className="shrink-0 text-violet" />
          <input
            value={inviteUrl}
            readOnly
            aria-label="Invite link"
            className="min-w-0 flex-1 bg-transparent text-sm text-white outline-none"
            onFocus={(e) => e.target.select()}
          />
          <button type="button" onClick={() => void copyLink()} className={`${G.btnPrimary} shrink-0 px-4 py-2 text-sm`}>
            {copied ? (
              <>
                <Check size={16} /> Copied!
              </>
            ) : (
              <>
                <Copy size={16} /> Copy Link
              </>
            )}
          </button>
        </div>

        <button type="button" onClick={() => void downloadQr()} disabled={downloadBusy || !inviteUrl} className={`${G.btnGhost} mt-3 w-full`}>
          <Download size={16} />
          {downloadBusy ? "Preparing…" : "Download QR"}
        </button>
        {downloadError && (
          <p role="alert" className="mt-2 text-center text-sm text-danger">
            {downloadError}
          </p>
        )}
      </div>
    </div>
  );
}
