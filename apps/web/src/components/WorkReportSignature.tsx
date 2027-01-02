import { useId, useLayoutEffect, useRef, useState } from "react";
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
  const surfaceRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<SVGSVGElement>(null);
  const activeInput = useRef<{ kind: "touch" | "pointer"; id: number } | null>(null);
  const active = useRef<SignatureStroke>([]);
  const [draft, setDraft] = useState(() => parseSignatureData(value));
  const [visibleStroke, setVisibleStroke] = useState<SignatureStroke>([]);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const surface = surfaceRef.current;
    const canvas = canvasRef.current;
    if (!dialog || !surface || !canvas) return;

    const drawingSurface = surface;
    const drawingCanvas = canvas;
    const root = document.documentElement;
    const body = document.body;
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    const previousRoot = {
      overflow: root.style.overflow,
      overscrollBehavior: root.style.overscrollBehavior,
      scrollBehavior: root.style.scrollBehavior,
    };
    const previousBody = {
      position: body.style.position,
      top: body.style.top,
      left: body.style.left,
      right: body.style.right,
      bottom: body.style.bottom,
      width: body.style.width,
      overflow: body.style.overflow,
      overscrollBehavior: body.style.overscrollBehavior,
    };

    // iOS Safari can pan an overflow-hidden document. Freeze its visual offset as well.
    Object.assign(body.style, {
      position: "fixed",
      top: `-${scrollY}px`,
      left: `-${scrollX}px`,
      right: "auto",
      bottom: "auto",
      width: "100%",
      overflow: "hidden",
      overscrollBehavior: "none",
    });
    Object.assign(root.style, {
      overflow: "hidden",
      overscrollBehavior: "none",
      scrollBehavior: "auto",
    });

    const nonPassive = { passive: false };
    const captureNonPassive = { capture: true, passive: false };

    function preventGesture(event: Event): void {
      if (event.cancelable) event.preventDefault();
    }

    function appendPoint(clientX: number, clientY: number): void {
      const next = signaturePointFromBounds(
        clientX,
        clientY,
        drawingCanvas.getBoundingClientRect(),
      );
      if (!next) return;
      const last = active.current.at(-1);
      if (last?.x === next.x && last.y === next.y) return;
      active.current = [...active.current, next];
      setVisibleStroke(active.current);
    }

    function beginStroke(kind: "touch" | "pointer", id: number, x: number, y: number): void {
      if (activeInput.current !== null) return;
      activeInput.current = { kind, id };
      active.current = [];
      appendPoint(x, y);
    }

    function finishStroke(): void {
      const stroke = active.current;
      activeInput.current = null;
      active.current = [];
      setVisibleStroke([]);
      if (stroke.length > 0) setDraft((current) => [...current, stroke]);
    }

    function activeTouch(touches: TouchList): Touch | undefined {
      const input = activeInput.current;
      if (input?.kind !== "touch") return undefined;
      return Array.from(touches).find((touch) => touch.identifier === input.id);
    }

    // Use native, non-passive touch handlers rather than React's delegated touch events.
    // The HTML surface (not an SVG child) owns the gesture.
    function touchStart(event: TouchEvent): void {
      preventGesture(event);
      const touch = event.changedTouches[0];
      if (!touch || event.touches.length !== 1) return;
      beginStroke("touch", touch.identifier, touch.clientX, touch.clientY);
    }

    function touchMove(event: TouchEvent): void {
      preventGesture(event);
      const touch = activeTouch(event.changedTouches);
      if (touch) appendPoint(touch.clientX, touch.clientY);
    }

    function touchEnd(event: TouchEvent): void {
      const touch = activeTouch(event.changedTouches);
      if (!touch) return;
      preventGesture(event);
      appendPoint(touch.clientX, touch.clientY);
      finishStroke();
    }

    function touchCancel(event: TouchEvent): void {
      if (activeTouch(event.changedTouches)) finishStroke();
    }

    function pointerDown(event: PointerEvent): void {
      if (event.pointerType === "touch" || event.button !== 0 || activeInput.current) return;
      preventGesture(event);
      drawingSurface.setPointerCapture(event.pointerId);
      beginStroke("pointer", event.pointerId, event.clientX, event.clientY);
    }

    function matchesPointer(event: PointerEvent): boolean {
      const input = activeInput.current;
      return input?.kind === "pointer" && input.id === event.pointerId;
    }

    function pointerMove(event: PointerEvent): void {
      if (!matchesPointer(event)) return;
      preventGesture(event);
      appendPoint(event.clientX, event.clientY);
    }

    function pointerUp(event: PointerEvent): void {
      if (!matchesPointer(event)) return;
      appendPoint(event.clientX, event.clientY);
      finishStroke();
      if (drawingSurface.hasPointerCapture(event.pointerId)) {
        drawingSurface.releasePointerCapture(event.pointerId);
      }
    }

    function pointerCancel(event: PointerEvent): void {
      if (matchesPointer(event)) finishStroke();
    }

    surface.addEventListener("touchstart", touchStart, nonPassive);
    document.addEventListener("touchmove", touchMove, captureNonPassive);
    document.addEventListener("touchend", touchEnd, captureNonPassive);
    document.addEventListener("touchcancel", touchCancel, captureNonPassive);
    document.addEventListener("wheel", preventGesture, captureNonPassive);
    document.addEventListener("gesturestart", preventGesture, captureNonPassive);
    document.addEventListener("gesturechange", preventGesture, captureNonPassive);
    surface.addEventListener("pointerdown", pointerDown);
    surface.addEventListener("pointermove", pointerMove);
    surface.addEventListener("pointerup", pointerUp);
    surface.addEventListener("pointercancel", pointerCancel);
    surface.addEventListener("lostpointercapture", pointerCancel);
    dialog.showModal();

    return () => {
      surface.removeEventListener("touchstart", touchStart);
      document.removeEventListener("touchmove", touchMove, true);
      document.removeEventListener("touchend", touchEnd, true);
      document.removeEventListener("touchcancel", touchCancel, true);
      document.removeEventListener("wheel", preventGesture, true);
      document.removeEventListener("gesturestart", preventGesture, true);
      document.removeEventListener("gesturechange", preventGesture, true);
      surface.removeEventListener("pointerdown", pointerDown);
      surface.removeEventListener("pointermove", pointerMove);
      surface.removeEventListener("pointerup", pointerUp);
      surface.removeEventListener("pointercancel", pointerCancel);
      surface.removeEventListener("lostpointercapture", pointerCancel);
      if (dialog.open) dialog.close();
      Object.assign(body.style, previousBody);
      Object.assign(root.style, { ...previousRoot, scrollBehavior: "auto" });
      window.scrollTo(scrollX, scrollY);
      root.style.scrollBehavior = previousRoot.scrollBehavior;
    };
  }, []);

  function clear(): void {
    if (activeInput.current !== null) return;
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
      <div ref={surfaceRef} className="repair-order-signature__surface">
        <svg
          ref={canvasRef}
          className="repair-order-signature__canvas repair-order-signature__canvas--interactive"
          viewBox="0 0 1000 320"
          preserveAspectRatio="none"
          role="img"
          aria-label="אזור חתימה דיגיטלית"
        >
          <SignatureDrawing
            strokes={[...draft, ...(visibleStroke.length ? [visibleStroke] : [])]}
          />
        </svg>
      </div>
      <div className="repair-order-signature__actions">
        <Button type="button" variant="secondary" onClick={clear}>
          ניקוי חתימה
        </Button>
        <Button
          type="button"
          variant="primary"
          disabled={visibleStroke.length > 0 || (draft.length === 0 && !value)}
          onClick={() => {
            if (activeInput.current !== null) return;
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
