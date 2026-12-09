"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Keyboard, ScanLine, X } from "lucide-react";
import jsQR from "jsqr";
import { G } from "@/lib/game-ui-tokens";

export type QrScannerProps = {
  /** Called exactly once with the decoded QR text (or the typed code). */
  onScan: (text: string) => void;
  onClose: () => void;
  onError?: (msg: string) => void;
};

/** Live QR scanner: opens the rear camera, decodes frames with `jsqr`,
 * and calls onScan once with the decoded text, then stops the camera.
 * Always offers a manual-code fallback (type the room code + Join), and
 * never leaves a dead screen when the camera is denied or unavailable.
 * All media tracks are stopped on unmount and on close. */
export default function QrScanner({ onScan, onClose, onError }: QrScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scannedRef = useRef(false);
  const onScanRef = useRef(onScan);
  const onErrorRef = useRef(onError);
  useEffect(() => {
    onScanRef.current = onScan;
    onErrorRef.current = onError;
  }, [onScan, onError]);

  const [cameraState, setCameraState] = useState<"requesting" | "scanning" | "error">("requesting");
  const [errorMsg, setErrorMsg] = useState("");
  const [code, setCode] = useState("");

  const stopCamera = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
  }, []);

  const handleClose = useCallback(() => {
    stopCamera();
    onClose();
  }, [onClose, stopCamera]);

  useEffect(() => {
    let cancelled = false;

    const tick = () => {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (!video || !canvas || scannedRef.current) return;
      if (video.readyState === video.HAVE_ENOUGH_DATA && video.videoWidth > 0) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const result = jsQR(imageData.data, imageData.width, imageData.height);
          if (result?.data) {
            scannedRef.current = true;
            stopCamera();
            onScanRef.current(result.data);
            return;
          }
        }
      }
      rafRef.current = requestAnimationFrame(tick);
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        const msg = "This device or browser has no camera access — type the room code below instead.";
        if (!cancelled) {
          setErrorMsg(msg);
          setCameraState("error");
          onErrorRef.current?.(msg);
        }
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
          audio: false,
        });
        if (cancelled) {
          for (const track of stream.getTracks()) track.stop();
          return;
        }
        streamRef.current = stream;
        const video = videoRef.current;
        if (video) {
          video.srcObject = stream;
          await video.play();
        }
        if (!cancelled) setCameraState("scanning");
        rafRef.current = requestAnimationFrame(tick);
      } catch (err) {
        const msg =
          err instanceof DOMException && err.name === "NotAllowedError"
            ? "Camera access was denied — allow the camera, or type the room code below instead."
            : "Camera is unavailable on this device — type the room code below instead.";
        if (!cancelled) {
          setErrorMsg(msg);
          setCameraState("error");
          onErrorRef.current?.(msg);
        }
      }
    };

    void start();
    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [stopCamera]);

  const submitManual = (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (!trimmed || scannedRef.current) return;
    scannedRef.current = true;
    stopCamera();
    onScanRef.current(trimmed);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" role="dialog" aria-modal="true" aria-label="Scan QR to join">
      <div className="w-full max-w-md rounded-2xl border border-[#A855F7]/50 bg-[#151528] p-5 shadow-[0_0_32px_rgba(168,85,247,0.35)]">
        <div className="flex items-start justify-between gap-4">
          <h2 className="flex items-center gap-2 text-lg font-extrabold uppercase tracking-wide text-white">
            <ScanLine className="text-violet" size={22} />
            Scan QR to Join
          </h2>
          <button type="button" onClick={handleClose} aria-label="Close scanner" className="shrink-0 rounded-lg bg-white/10 p-2 text-white transition hover:bg-white/20">
            <X size={18} />
          </button>
        </div>

        {/* Viewfinder */}
        <div className="relative mt-4 overflow-hidden rounded-xl border border-[#A855F7]/40 bg-black">
          {cameraState === "scanning" ? (
            <>
              <video ref={videoRef} playsInline muted className="h-64 w-full object-cover" aria-label="Camera preview" />
              {/* Corner brackets */}
              <div aria-hidden="true" className="pointer-events-none absolute inset-3">
                <span className="absolute left-0 top-0 h-8 w-8 rounded-tl-lg border-l-4 border-t-4 border-[#A855F7]" />
                <span className="absolute right-0 top-0 h-8 w-8 rounded-tr-lg border-r-4 border-t-4 border-[#A855F7]" />
                <span className="absolute bottom-0 left-0 h-8 w-8 rounded-bl-lg border-b-4 border-l-4 border-[#A855F7]" />
                <span className="absolute bottom-0 right-0 h-8 w-8 rounded-br-lg border-b-4 border-r-4 border-[#A855F7]" />
              </div>
              <p className="absolute bottom-3 left-0 right-0 text-center text-sm font-bold text-white drop-shadow-[0_1px_4px_rgba(0,0,0,0.9)]">
                Scanning…
              </p>
            </>
          ) : cameraState === "requesting" ? (
            <div className="flex h-64 flex-col items-center justify-center gap-3 text-fog">
              <Camera size={32} className="animate-pulse text-violet" />
              <p className="text-sm font-bold">Starting camera…</p>
            </div>
          ) : (
            <div className="flex h-64 flex-col items-center justify-center gap-3 px-6 text-center">
              <Camera size={32} className="text-violet" />
              <p role="alert" className="text-sm text-fog">
                {errorMsg}
              </p>
            </div>
          )}
          {/* Decode canvas is never shown. */}
          <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
        </div>

        {/* Manual-code fallback */}
        <form onSubmit={submitManual} className="mt-4">
          <label htmlFor="qr-manual-code" className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-fog">
            <Keyboard size={14} />
            Or enter the room code
          </label>
          <div className="mt-2 flex gap-2">
            <input
              id="qr-manual-code"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              placeholder="e.g. Q7K3P"
              autoCapitalize="characters"
              autoComplete="off"
              className={G.input}
            />
            <button type="submit" disabled={!code.trim()} className={`${G.btnPrimary} shrink-0 px-5`}>
              Join
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
