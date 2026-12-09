"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

export type QrCodeImageProps = {
  /** The text/URL encoded in the QR code. Empty renders nothing. */
  value: string;
  /** Rendered pixel size (width = height). Defaults to 200. */
  size?: number;
  className?: string;
};

/** QR code rendered as an <img> data URL via the `qrcode` package.
 * Regenerates whenever `value` changes. Renders nothing when `value`
 * is empty — never a fake/placeholder QR. */
export default function QrCodeImage({ value, size = 200, className }: QrCodeImageProps) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);

  useEffect(() => {
    // Empty value renders nothing (checked at render time below); no
    // generation needed until a value arrives.
    if (!value) return;
    let cancelled = false;
    void QRCode.toDataURL(value, {
      errorCorrectionLevel: "M",
      margin: 1,
      width: size,
      color: { dark: "#1e1033", light: "#ffffff" },
    })
      .then((url) => {
        if (!cancelled) setDataUrl(url);
      })
      .catch(() => {
        if (!cancelled) setDataUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [value, size]);

  if (!value || !dataUrl) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={dataUrl}
      width={size}
      height={size}
      alt="QR code — scan to join this room"
      className={className}
    />
  );
}
