"use client";
import { useRef, useState } from "react";
import { Camera, Trash2, Upload } from "lucide-react";
import { AVATAR_ERROR_MESSAGES, removeAvatar, resizeImageToSquare, uploadAvatar, validateAvatarFile, type AvatarErrorCode } from "@/lib/avatar";
import { useAuth } from "@/lib/auth";
import UserAvatar from "./UserAvatar";

/** Profile photo upload: pick an image, see a square-crop preview, upload
 * with a REAL progress bar, replace or remove it. Errors are honest:
 * non-image / over 2 MB are rejected client-side, and when the server's
 * Storage bucket isn't set up yet the UI says so instead of faking success.
 * The avatar colour stays the fallback everywhere a photo is absent. */
export default function AvatarUploader({ onChanged }: { onChanged?: () => void }) {
  const { user, refresh } = useAuth();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  if (!user || user.isGuest) return null;

  const pick = async (f: File | undefined) => {
    setError(""); setMsg("");
    if (!f) return;
    const v = validateAvatarFile(f);
    if (!v.ok) { setError(v.message); setFile(null); setPreview(null); return; }
    setFile(f);
    try {
      const resized = await resizeImageToSquare(f);
      setPreview(URL.createObjectURL(resized));
    } catch {
      setPreview(URL.createObjectURL(f));
    }
  };

  const doUpload = async () => {
    if (!file || !user) return;
    setBusy(true); setError(""); setMsg(""); setProgress(0);
    const res = await uploadAvatar(user.id, file, (pct) => setProgress(pct));
    setBusy(false); setProgress(null);
    if (!res.ok) {
      setError(AVATAR_ERROR_MESSAGES[(res.code || "upload-failed") as AvatarErrorCode]);
      return;
    }
    setFile(null); setPreview(null);
    setMsg("Profile photo updated.");
    refresh();
    onChanged?.();
  };

  const doRemove = async () => {
    if (!user) return;
    setBusy(true); setError(""); setMsg("");
    const ok = await removeAvatar(user.id);
    setBusy(false);
    if (!ok) { setError("Could not remove the photo — try again."); return; }
    setMsg("Photo removed — your colour avatar is showing again.");
    refresh();
    onChanged?.();
  };

  return (
    <div className="mt-4">
      <div className="flex items-center gap-4">
        <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={preview || user.avatarUrl} size={64} rounded="rounded-2xl" />
        <div className="min-w-0 flex-1">
          <p className="font-bold">Profile photo</p>
          <p className="text-xs text-[#9CA3AF]">Square-cropped to 256×256 · JPG, PNG, WebP or GIF · under 2 MB.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="glass rounded-lg px-4 py-2 text-sm font-bold flex items-center gap-1.5 disabled:opacity-50">
              <Camera size={15} /> {user.avatarUrl || preview ? "Replace photo" : "Upload photo"}
            </button>
            {(user.avatarUrl || preview) && (
              <button type="button" onClick={doRemove} disabled={busy} className="glass rounded-lg px-4 py-2 text-sm font-bold flex items-center gap-1.5 text-red-300 disabled:opacity-50">
                <Trash2 size={15} /> Remove photo
              </button>
            )}
          </div>
        </div>
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        aria-label="Choose a profile photo"
        className="hidden"
        onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }}
      />
      {preview && file && (
        <div className="mt-4 rounded-xl border border-white/10 bg-white/5 p-4">
          <p className="text-sm font-bold">Preview — this is the square crop that will be saved</p>
          <div className="mt-3 flex items-center gap-4">
            <UserAvatar name={user.username} color={user.avatarColor} avatarUrl={preview} size={64} rounded="rounded-2xl" />
            <span className="text-xs text-[#9CA3AF]">{file.name} · {(file.size / 1024).toFixed(0)} KB</span>
          </div>
          {progress !== null && (
            <div className="mt-3">
              <div className="h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100} aria-label="Upload progress">
                <div className="h-full rounded-full bg-gradient-to-r from-[#8B5CF6] to-[#EC4899] transition-all" style={{ width: `${progress}%` }} />
              </div>
              <p className="mt-1 text-xs text-[#9CA3AF]">Uploading… {progress}%</p>
            </div>
          )}
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={doUpload} disabled={busy} className="gradient-bg rounded-lg px-5 py-2 text-sm font-bold flex items-center gap-1.5 disabled:opacity-50">
              <Upload size={15} /> {busy ? "Uploading…" : "Save photo"}
            </button>
            <button type="button" onClick={() => { setFile(null); setPreview(null); setError(""); }} disabled={busy} className="glass rounded-lg px-4 py-2 text-sm font-bold disabled:opacity-50">Cancel</button>
          </div>
        </div>
      )}
      {error && <p className="mt-3 text-sm text-red-400" role="alert">{error}</p>}
      {msg && <p className="mt-3 text-sm text-green-400">{msg}</p>}
    </div>
  );
}
