import type React from "react";
import { useRef } from "react";
import type { CellAddress, CellRange } from "./types.ts";

const HIT_SIZE = 24;
const HANDLE_SIZE = 7;

export type FillHandleProps = {
  /** The handle's hit area overlaps neighbouring cells: forward its context menu to the grid's. */
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
  /** Bottom-right corner of the selection's bounding box, in viewport-local pixels. */
  corner: { x: number; y: number };
  selection: CellRange;
  isComposingRef: React.MutableRefObject<boolean>;
  toCellAddress: (clientX: number, clientY: number) => CellAddress | null;
  /** Edge auto-scroll: `tick` is re-run (with the last pointer position) after each scroll step. */
  startAutoScroll: (tick: (clientX: number, clientY: number) => void) => void;
  stopAutoScroll: () => void;
  /** Mutable last-pointer position read by the auto-scroll loop. */
  autoScrollPointer: { x: number; y: number };
  onPreview: (destRange: CellRange | null) => void;
  onCommitFill: (sourceRange: CellRange, destRange: CellRange) => void;
};

function computeDestRange(selection: CellRange, target: CellAddress): CellRange | null {
  const rowsBelow = target.row - selection.end.row;
  const rowsAbove = selection.start.row - target.row;
  const colsRight = target.col - selection.end.col;
  const colsLeft = selection.start.col - target.col;
  const vDist = Math.max(rowsBelow, rowsAbove);
  const hDist = Math.max(colsRight, colsLeft);
  if (vDist <= 0 && hDist <= 0) return null;

  if (vDist >= hDist) {
    if (rowsBelow > 0) {
      return {
        start: { row: selection.end.row + 1, col: selection.start.col },
        end: { row: target.row, col: selection.end.col },
      };
    }
    return {
      start: { row: target.row, col: selection.start.col },
      end: { row: selection.start.row - 1, col: selection.end.col },
    };
  }
  if (colsRight > 0) {
    return {
      start: { row: selection.start.row, col: selection.end.col + 1 },
      end: { row: selection.end.row, col: target.col },
    };
  }
  return {
    start: { row: selection.start.row, col: target.col },
    end: { row: selection.end.row, col: selection.start.col - 1 },
  };
}

/**
 * Drag handle at the bottom-right corner of the selection. Not the IME
 * composition owner, so ordinary conditional rendering is fine — it only
 * needs to no-op its own drag *initiation* while composing (composition
 * freeze invariant) and use pointer capture so the drag tracks correctly
 * even when the pointer leaves the handle's small hit target.
 */
export function FillHandle(props: FillHandleProps) {
  const {
    corner,
    selection,
    isComposingRef,
    toCellAddress,
    startAutoScroll,
    stopAutoScroll,
    autoScrollPointer,
    onPreview,
    onCommitFill,
  } = props;
  const draggingRef = useRef(false);
  const lastDestRef = useRef<CellRange | null>(null);

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    if (isComposingRef.current) return; // composition freeze invariant
    e.currentTarget.setPointerCapture(e.pointerId);
    draggingRef.current = true;
    lastDestRef.current = null;
    autoScrollPointer.x = e.clientX;
    autoScrollPointer.y = e.clientY;
    startAutoScroll(updatePreview);
  }

  function updatePreview(clientX: number, clientY: number) {
    const target = toCellAddress(clientX, clientY);
    if (!target) return;
    const dest = computeDestRange(selection, target);
    lastDestRef.current = dest;
    onPreview(dest);
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    autoScrollPointer.x = e.clientX;
    autoScrollPointer.y = e.clientY;
    updatePreview(e.clientX, e.clientY);
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    stopAutoScroll();
    e.currentTarget.releasePointerCapture(e.pointerId);
    const dest = lastDestRef.current;
    lastDestRef.current = null;
    onPreview(null);
    if (dest) onCommitFill(selection, dest);
  }

  return (
    <div
      className="ss-fill-handle"
      aria-hidden="true"
      style={{
        position: "absolute",
        left: corner.x - HIT_SIZE / 2,
        top: corner.y - HIT_SIZE / 2,
        width: HIT_SIZE,
        height: HIT_SIZE,
        // Large transparent hit target so the handle is easy to grab by
        // touch; the visible dot below stays HANDLE_SIZE.
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "crosshair",
        zIndex: 11,
        touchAction: "none",
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onContextMenu={props.onContextMenu}
    >
      <div
        style={{
          width: HANDLE_SIZE,
          height: HANDLE_SIZE,
          background: "var(--ss-accent, #1a73e8)",
          border: "1px solid var(--ss-bg, #fff)",
          borderRadius: 1,
          boxSizing: "content-box",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
