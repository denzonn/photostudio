"use client";

import { useRef, type PointerEvent } from "react";
import type { TemplateSlot } from "@/lib/templates/model";

interface Drag {
  pointerId: number;
  mode: "move" | "resize";
  index: number;
  startX: number;
  startY: number;
  start: TemplateSlot;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Frame preview with draggable photo boxes. Drag a box to move it, drag its corner handle to
 * resize it (around its center, along its own rotated axes). Rotation is set outside (slider).
 */
export default function SlotEditor({
  frameUrl,
  width,
  height,
  slots,
  selected,
  readOnly,
  onSelect,
  onChange,
}: {
  frameUrl: string;
  width: number;
  height: number;
  slots: TemplateSlot[];
  selected: number;
  readOnly: boolean;
  onSelect: (index: number) => void;
  onChange: (slots: TemplateSlot[]) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<Drag | null>(null);

  function begin(event: PointerEvent<HTMLElement>, index: number, mode: Drag["mode"]) {
    onSelect(index);
    if (readOnly || event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { pointerId: event.pointerId, mode, index, startX: event.clientX, startY: event.clientY, start: slots[index] };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const drag = dragRef.current;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!drag || drag.pointerId !== event.pointerId || !rect || rect.width === 0) return;

    const { start } = drag;
    let next: TemplateSlot;
    if (drag.mode === "move") {
      next = {
        ...start,
        cx: clamp(start.cx + (event.clientX - drag.startX) / rect.width, 0, 1),
        cy: clamp(start.cy + (event.clientY - drag.startY) / rect.height, 0, 1),
      };
    } else {
      // Pointer position relative to the slot center, rotated into the slot's own axes.
      const dx = event.clientX - (rect.left + start.cx * rect.width);
      const dy = event.clientY - (rect.top + start.cy * rect.height);
      const angle = (-start.rotation * Math.PI) / 180;
      const localX = dx * Math.cos(angle) - dy * Math.sin(angle);
      const localY = dx * Math.sin(angle) + dy * Math.cos(angle);
      next = {
        ...start,
        w: clamp((2 * Math.abs(localX)) / rect.width, 0.05, 1.5),
        h: clamp((2 * Math.abs(localY)) / rect.height, 0.05, 1.5),
      };
    }
    onChange(slots.map((slot, index) => (index === drag.index ? next : slot)));
  }

  function end(event: PointerEvent<HTMLElement>) {
    if (dragRef.current?.pointerId === event.pointerId) dragRef.current = null;
  }

  return (
    <div
      ref={stageRef}
      className="slot-editor"
      // Width follows the height limit too, so the box never squashes away from the frame.
      style={{ aspectRatio: `${width} / ${height}`, width: `min(100%, 460px, calc(78vh * ${width} / ${height}))` }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- frames may come from Supabase Storage */}
      <img className="slot-editor-frame" src={frameUrl} alt="Frame template" draggable={false} />
      {slots.map((slot, index) => (
        <div
          key={index}
          className={`slot-editor-box${index === selected ? " is-selected" : ""}${readOnly ? " is-readonly" : ""}`}
          style={{
            left: `${slot.cx * 100}%`,
            top: `${slot.cy * 100}%`,
            width: `${slot.w * 100}%`,
            height: `${slot.h * 100}%`,
            transform: `translate(-50%, -50%) rotate(${slot.rotation}deg)`,
          }}
          onPointerDown={(event) => begin(event, index, "move")}
          onPointerMove={move}
          onPointerUp={end}
          onPointerCancel={end}
        >
          <span className="slot-editor-number">{index + 1}</span>
          {!readOnly && index === selected && (
            <span
              className="slot-editor-handle"
              aria-label={`Ubah ukuran foto ${index + 1}`}
              onPointerDown={(event) => begin(event, index, "resize")}
              onPointerMove={move}
              onPointerUp={end}
              onPointerCancel={end}
            />
          )}
        </div>
      ))}
    </div>
  );
}
