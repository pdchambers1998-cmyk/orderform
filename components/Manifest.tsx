import { MANIFEST } from "@/lib/themes";

/**
 * Manifest signature components (DESIGN.md): rubber stamps, load bars, and
 * the poster title treatment. Presentation only; used on public pages when
 * the active theme carries signature: "manifest".
 */

/** A rotated rubber-stamp badge. Render inside a `relative` parent. */
export function Stamp({
  children,
  color,
  rotate = -8,
  className = "",
}: {
  children: React.ReactNode;
  color: string;
  rotate?: number;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={`mf-stamp ${className}`}
      style={{ color, transform: `rotate(${rotate}deg)` }}
    >
      {children}
    </span>
  );
}

/**
 * The right stamp for a product's state, or null. Priority: OUT (sold out)
 * beats SALE; LAST CALL shows alongside a sale only when stock is also low.
 */
export function ProductStamps({
  onSale,
  stock,
}: {
  onSale: boolean;
  stock: number | null;
}) {
  const soldOut = stock === 0;
  const lastCall = stock != null && stock > 0 && stock <= 5;
  if (!onSale && !soldOut && !lastCall) return null;
  return (
    <div className="pointer-events-none absolute right-2.5 top-2.5 z-10 flex flex-col items-end gap-1.5">
      {soldOut ? (
        <Stamp color={MANIFEST.ink} rotate={-8}>
          Out
        </Stamp>
      ) : (
        <>
          {onSale && (
            <Stamp color={MANIFEST.gold} rotate={-8}>
              Sale
            </Stamp>
          )}
          {lastCall && (
            <Stamp color={MANIFEST.danger} rotate={5}>
              Last call
            </Stamp>
          )}
        </>
      )}
    </div>
  );
}

/**
 * Load bar: ink track, signal-green fill, small caps label on top.
 * `label` is dock talk, e.g. "LOAD 24 / 100" or "LEFT 7".
 */
export function LoadBar({
  value,
  max,
  label,
  met = false,
}: {
  value: number;
  max: number;
  label: string;
  met?: boolean;
}) {
  const pct = max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span
          className="text-[11px] font-extrabold uppercase tracking-[0.14em]"
          style={{ color: MANIFEST.ink }}
        >
          {label}
        </span>
        {met && (
          <span
            className="text-[11px] font-extrabold uppercase tracking-[0.14em]"
            style={{ color: MANIFEST.signal }}
          >
            Loaded ✓
          </span>
        )}
      </div>
      <div
        className="mt-1 h-3.5 w-full overflow-hidden rounded-full"
        style={{ backgroundColor: MANIFEST.ink }}
        role="progressbar"
        aria-valuenow={value}
        aria-valuemin={0}
        aria-valuemax={max}
        aria-label={label}
      >
        <div
          className="h-full rounded-full transition-all"
          style={{ width: `${pct}%`, backgroundColor: MANIFEST.signal }}
        />
      </div>
    </div>
  );
}

/** Form/store title in Fraunces with the gold rule under it. */
export function ManifestTitle({
  title,
  description,
  size = "text-3xl",
}: {
  title: string;
  description?: string | null;
  size?: string;
}) {
  return (
    <div>
      <h1
        className={`font-display ${size} font-black leading-tight`}
        style={{ color: MANIFEST.ink }}
      >
        {title}
      </h1>
      <div
        aria-hidden="true"
        className="mt-2.5 h-[3px] w-24 rounded-full"
        style={{ backgroundColor: MANIFEST.gold }}
      />
      {description && (
        <p className="mt-3 whitespace-pre-wrap font-medium" style={{ color: MANIFEST.ink, opacity: 0.8 }}>
          {description}
        </p>
      )}
    </div>
  );
}
