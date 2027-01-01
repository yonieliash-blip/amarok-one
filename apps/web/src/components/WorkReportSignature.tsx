import { useEffect, useId, useRef, useState } from "react";
import type { PointerEvent } from "react";
import { Button } from "@amarok-one/ui";
import {
  parseSignatureData,
  signaturePointFromBounds,
  type SignatureStroke,
} from "../lib/signature-strokes";

interface Props {
  value: string | null;
  disabled: boolean;
  onChange: (value: string | null) => void;
}

function SignatureDrawing({ strokes }: { strokes: SignatureStroke[] }) {
  return (
    <>
      {strokes.map((stroke, index) => {
        const first = stroke[0];
        if (stroke.length === 1 && first) {
          return <circle key={index} cx={first.x} cy={first.y} r="6" fill="currentColor" />;
        }
        return (
          <polyline
            key={index}
            points={stroke.map((point) => `${point.x},${point.y}`).join(" ")}
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        );
      })}
    </>
  );
}

function SignatureDialog({
  value,
  onChange,
  onDismiss,
}: Pick<Props, "value" | "onChange"> & { onDismiss: () => void }) {
  const titleId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const pointerId = useRef<number | null>(null);
  const active = useRef<SignatureStroke>([]);
  const [draft, setDraft] = useState(() => parseSignatureData(value));
  const [visibleStroke, setVisibleStroke] = useState<SignatureStroke>([]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const root = document.documentElement;
    const body = document.body;
    const previousRootOverflow = root.style.overflow;
    const previousBodyOverflow = body.style.overflow;
    const previousRootOverscroll = root.style.overscrollBehavior;
    dialog.showModal();
    root.style.overflow = "hidden";
    body.style.overflow = "hidden";
    root.style.overscrollBehavior = "none";

    return () => {
      if (dialog.open) dialog.close();
      root.style.overflow = previousRootOverflow;
      body.style.overflow = previousBodyOverflow;
      root.style.overscrollBehavior = previousRootOverscroll;
    };
  }, []);

  function point(event: PointerEvent<SVGSVGElement>) {
    return signaturePointFromBounds(
      event.clientX,
      event.clientY,
      event.currentTarget.getBoundingClientRect(),
    );
  }

  function appendPoint(event: PointerEvent<SVGSVGElement>): void {
    const next = point(event);
    if (!next) return;
    const last = active.current.at(-1);
    if (last?.x === next.x && last.y === next.y) return;
    active.current = [...active.current, next];
    setVisibleStroke(active.current);
  }

  function finishStroke(event: PointerEvent<SVGSVGElement>, includeLastPoint: boolean): void {
    if (pointerId.current !== event.pointerId) return;
    if (includeLastPoint) appendPoint(event);
    const stroke = active.current;
    pointerId.current = null;
    active.current = [];
    setVisibleStroke([]);
    if (stroke.length > 0) setDraft((current) => [...current, stroke]);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function clear(): void {
    if (pointerId.current !== null) return;
    setDraft([]);
    setVisibleStroke([]);
    active.current = [];
  }

  return (
    <dialog
      ref={dialogRef}
      className="repair-order-signature__dialog"
      aria-labelledby={titleId}
      dir="rtl"
      onCancel={(event) => {
        event.preventDefault();
        onDismiss();
      }}
    >
      <div className="repair-order-signature__dialog-header">
        <h3 id={titleId}>חתימת לקוח</h3>
        <button
          type="button"
          className="repair-order-signature__close"
          aria-label="ביטול וסגירת חלון החתימה"
          onClick={onDismiss}
        >
          ×
        </button>
      </div>
      <p className="repair-order-signature__hint">יש לחתום בתוך המסגרת ולאשר את החתימה.</p>
      <svg
        className="repair-order-signature__canvas repair-order-signature__canvas--interactive"
        viewBox="0 0 1000 320"
        preserveAspectRatio="none"
        role="img"
        aria-label="אזור חתימה דיגיטלית"
        onPointerDown={(event) => {
          if (pointerId.current !== null || event.button !== 0) return;
          const first = point(event);
          if (!first) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          pointerId.current = event.pointerId;
          active.current = [first];
          setVisibleStroke(active.current);
        }}
        onPointerMove={(event) => {
          if (pointerId.current !== event.pointerId) return;
          event.preventDefault();
          appendPoint(event);
        }}
        onPointerUp={(event) => finishStroke(event, true)}
        onPointerCancel={(event) => finishStroke(event, false)}
        onLostPointerCapture={(event) => finishStroke(event, false)}
      >
        <SignatureDrawing strokes={[...draft, ...(visibleStroke.length ? [visibleStroke] : [])]} />
      </svg>
      <div className="repair-order-signature__actions">
        <Button type="button" variant="secondary" onClick={clear}>
          ניקוי חתימה
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={visibleStroke.length > 0 || (draft.length === 0 && !value)}
          onClick={() => {
            if (pointerId.current !== null) return;
            onChange(draft.length ? JSON.stringify(draft) : null);
            onDismiss();
          }}
        >
          {draft.length === 0 && value ? "אישור ניקוי" : "אישור חתימה"}
        </Button>
      </div>
    </dialog>
  );
}

export function WorkReportSignature({ value, disabled, onChange }: Props) {
  const [open, setOpen] = useState(false);
  const strokes = parseSignatureData(value);

  return (
    <div className="repair-order-signature">
      {strokes.length > 0 ? (
        <svg
          className="repair-order-signature__canvas"
          viewBox="0 0 1000 320"
          role="img"
          aria-label="חתימת לקוח קיימת"
        >
          <SignatureDrawing strokes={strokes} />
        </svg>
      ) : (
        <p className="repair-order-signature__hint">טרם הוזנה חתימה</p>
      )}
      {!disabled ? (
        <Button type="button" variant="secondary" onClick={() => setOpen(true)}>
          {strokes.length > 0 ? "עריכת חתימה" : "חתימה"}
        </Button>
      ) : null}
      {open && !disabled ? (
        <SignatureDialog value={value} onChange={onChange} onDismiss={() => setOpen(false)} />
      ) : null}
    </div>
  );
}
