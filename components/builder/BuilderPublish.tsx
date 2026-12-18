"use client";

import { useEffect, useState } from "react";

/**
 * The PUBLISH tab (reference §7): Share Link / QR Code / Embed /
 * Share over the booth's public URL. This tab never publishes
 * anything itself: a draft goes live with Save and publish in
 * Settings > Publishing, and once published, every save updates the
 * live form immediately. This tab is the distribution surface for
 * the live link.
 *
 * QR rendering: the repo carries no QR library, so the code image
 * comes from the public QR Server API with the URL encoded in the
 * request; if it is unreachable the section shows the raw link
 * instead of a broken image. Download fetches the PNG as a blob so
 * the browser saves it rather than navigating.
 */
export default function BuilderPublish({
  slug,
  title,
  status,
  isNew,
}: {
  slug: string;
  title: string;
  status: string;
  isNew: boolean;
}) {
  const [menu, setMenu] = useState<"share" | "qr" | "embed" | "social">("share");
  const [origin, setOrigin] = useState("");
  const [copied, setCopied] = useState<string | null>(null);
  const [qrFailed, setQrFailed] = useState(false);

  useEffect(() => {
    setOrigin(window.location.origin);
  }, []);

  const url = origin ? `${origin}/f/${slug}` : `/f/${slug}`;
  const qrSrc = (size: number) =>
    `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&margin=10&data=${encodeURIComponent(url)}`;
  const embed = `<iframe src="${url}" width="100%" height="800" style="border:0" title="${title.replace(/"/g, "")}"></iframe>`;

  function copy(text: string, key: string) {
    void navigator.clipboard?.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1600);
  }

  async function downloadQr() {
    try {
      const res = await fetch(qrSrc(512));
      if (!res.ok) throw new Error("qr");
      const blob = await res.blob();
      const obj = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = obj;
      a.download = `${slug || "booth"}-qr.png`;
      a.click();
      URL.revokeObjectURL(obj);
    } catch {
      window.open(qrSrc(512), "_blank");
    }
  }

  function printQr() {
    const w = window.open("", "_blank", "width=480,height=560");
    if (!w) return;
    w.document.write(
      `<html><head><title>${title} QR</title></head><body style="text-align:center;font-family:sans-serif">` +
        `<img src="${qrSrc(400)}" style="width:320px;height:320px" />` +
        `<p>${url}</p><script>window.onload=()=>window.print()<\/script></body></html>`,
    );
    w.document.close();
  }

  const menuBtn = (key: typeof menu, label: string) => (
    <button
      key={key}
      type="button"
      onClick={() => setMenu(key)}
      className={`block w-full rounded-lg px-3 py-2 text-left text-sm font-medium ${
        menu === key ? "bg-neutral-900 text-white" : "hover:bg-neutral-100"
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
      <div className="rounded-xl bg-white p-3 shadow-sm">
        {menuBtn("share", "Share Link")}
        {menuBtn("qr", "QR Code")}
        {menuBtn("embed", "Embed")}
        {menuBtn("social", "Share")}
      </div>

      <div className="rounded-xl bg-white p-5 shadow-sm">
        {isNew ? (
          <p className="text-sm text-neutral-500">
            Save this booth first; its share link, QR code, and embed appear here once it
            exists.
          </p>
        ) : (
          <>
            {status !== "published" && (
              <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
                This booth is a draft. The link below is its address, but buyers see a
                not-available page until you take it live with Save and publish in
                Settings &gt; Publishing. Once it is published, saving edits updates the
                live form immediately.
              </p>
            )}

            {menu === "share" && (
              <div>
                <p className="font-semibold">Share Link</p>
                <div className="mt-3 flex gap-2">
                  <input readOnly value={url} className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm" />
                  <button type="button" onClick={() => copy(url, "link")} className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-50">
                    {copied === "link" ? "Copied" : "Copy"}
                  </button>
                  <a href={url} target="_blank" rel="noreferrer" className="shrink-0 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-50">
                    Open
                  </a>
                </div>
                <p className="mt-2 text-xs text-neutral-500">
                  The address uses the booth&apos;s custom slug, editable in Settings &gt;
                  Publishing. This booth also appears on your booth index at{" "}
                  <span className="font-medium">/store/&lt;your account&gt;</span> when
                  published.
                </p>
              </div>
            )}

            {menu === "qr" && (
              <div>
                <p className="font-semibold">QR Code</p>
                {qrFailed ? (
                  <p className="mt-3 text-sm text-neutral-500">
                    The QR image service is unreachable right now. Your link is{" "}
                    <span className="font-medium">{url}</span>; any QR generator can turn it
                    into a code.
                  </p>
                ) : (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={qrSrc(240)}
                      alt={`QR code for ${url}`}
                      className="mt-3 h-60 w-60 rounded-lg border border-neutral-200"
                      onError={() => setQrFailed(true)}
                    />
                    <div className="mt-3 flex gap-2">
                      <button type="button" onClick={() => void downloadQr()} className="rounded-lg bg-neutral-900 px-4 py-2 text-sm font-semibold text-white hover:bg-neutral-700">
                        Download PNG
                      </button>
                      <button type="button" onClick={printQr} className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50">
                        Print
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {menu === "embed" && (
              <div>
                <p className="font-semibold">Embed</p>
                <p className="mt-1 text-sm text-neutral-500">
                  Paste this snippet into a website to embed the booth.
                </p>
                <textarea readOnly value={embed} rows={3} className="mt-3 w-full rounded-lg border border-neutral-300 px-3 py-2 font-mono text-xs" />
                <button type="button" onClick={() => copy(embed, "embed")} className="mt-2 rounded-lg border border-neutral-300 px-3 py-2 text-sm font-semibold hover:bg-neutral-50">
                  {copied === "embed" ? "Copied" : "Copy snippet"}
                </button>
              </div>
            )}

            {menu === "social" && (
              <div>
                <p className="font-semibold">Share</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <a
                    href={`mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`}
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    Email
                  </a>
                  <a
                    href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    Facebook
                  </a>
                  <a
                    href={`https://twitter.com/intent/tweet?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    X
                  </a>
                  <a
                    href={`https://wa.me/?text=${encodeURIComponent(`${title} ${url}`)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-semibold hover:bg-neutral-50"
                  >
                    WhatsApp
                  </a>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
