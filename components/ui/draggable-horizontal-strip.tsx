"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

export function DraggableHorizontalStrip({
  children,
  ariaLabel,
  className = "",
  trackClassName = "",
  fadeBg = "#ffffff",
}: {
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
  trackClassName?: string;
  fadeBg?: string;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const [dragging, setDragging] = useState(false);

  const stateRef = useRef({
    isDown: false,
    startX: 0,
    lastX: 0,
    lastTime: 0,
    startScroll: 0,
    dragged: false,
    velocity: 0,
    momentumRaf: 0,
    wheelTarget: null as number | null,
    wheelRaf: 0,
  });

  const syncEdges = useCallback(() => {
    const track = trackRef.current;
    if (!track) return;
    const isOver = track.scrollWidth > track.clientWidth + 2;
    setOverflowing(isOver);
    setCanLeft(track.scrollLeft > 2);
    setCanRight(track.scrollLeft + track.clientWidth < track.scrollWidth - 2);
  }, []);

  const stopAnimations = useCallback(() => {
    const s = stateRef.current;
    if (s.momentumRaf) {
      window.cancelAnimationFrame(s.momentumRaf);
      s.momentumRaf = 0;
    }
    if (s.wheelRaf) {
      window.cancelAnimationFrame(s.wheelRaf);
      s.wheelRaf = 0;
      s.wheelTarget = null;
    }
  }, []);

  const runWheelGlide = useCallback(() => {
    const track = trackRef.current;
    const s = stateRef.current;
    if (!track || s.wheelTarget === null) {
      s.wheelRaf = 0;
      return;
    }
    const diff = s.wheelTarget - track.scrollLeft;
    if (Math.abs(diff) < 0.5) {
      track.scrollLeft = s.wheelTarget;
      s.wheelTarget = null;
      s.wheelRaf = 0;
      syncEdges();
      return;
    }
    track.scrollLeft += diff * 0.11;
    syncEdges();
    s.wheelRaf = window.requestAnimationFrame(runWheelGlide);
  }, [syncEdges]);

  const runMomentum = useCallback(() => {
    const track = trackRef.current;
    const s = stateRef.current;
    if (!track || Math.abs(s.velocity) < 0.25) {
      s.momentumRaf = 0;
      return;
    }
    const prev = track.scrollLeft;
    track.scrollLeft += s.velocity;
    if (Math.abs(track.scrollLeft - prev) < 0.1) {
      s.velocity = 0;
      s.momentumRaf = 0;
      syncEdges();
      return;
    }
    s.velocity *= 0.9;
    syncEdges();
    s.momentumRaf = window.requestAnimationFrame(runMomentum);
  }, [syncEdges]);

  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const s = stateRef.current;

    const onPointerMove = (event: PointerEvent) => {
      if (!s.isDown) return;
      const now = performance.now();
      const totalDx = event.clientX - s.startX;
      if (Math.abs(totalDx) > 6) {
        s.dragged = true;
        const dt = Math.max(8, now - s.lastTime);
        const stepDx = s.lastX - event.clientX;
        const instantV = (stepDx / dt) * 10.5;
        s.velocity = s.velocity * 0.7 + instantV * 0.3;
        track.scrollLeft = s.startScroll - totalDx;
        syncEdges();
      }
      s.lastX = event.clientX;
      s.lastTime = now;
    };

    const onPointerUp = () => {
      if (!s.isDown) return;
      s.isDown = false;
      setDragging(false);
      if (s.dragged) {
        if (performance.now() - s.lastTime > 80) s.velocity = 0;
        if (Math.abs(s.velocity) >= 0.4) {
          s.momentumRaf = window.requestAnimationFrame(runMomentum);
        }
        const swallow = (ev: MouseEvent) => {
          ev.stopPropagation();
          ev.preventDefault();
        };
        track.addEventListener("click", swallow, { capture: true, once: true });
        window.setTimeout(
          () => track.removeEventListener("click", swallow, { capture: true }),
          60,
        );
      }
    };

    const onWheel = (event: WheelEvent) => {
      if (track.scrollWidth <= track.clientWidth + 2) return;
      const delta =
        Math.abs(event.deltaY) > Math.abs(event.deltaX)
          ? event.deltaY
          : event.deltaX;
      if (Math.abs(delta) < 1) return;
      event.preventDefault();
      if (s.momentumRaf) {
        window.cancelAnimationFrame(s.momentumRaf);
        s.momentumRaf = 0;
      }
      const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
      const base = s.wheelTarget === null ? track.scrollLeft : s.wheelTarget;
      s.wheelTarget = Math.max(0, Math.min(maxScroll, base + delta * 0.55));
      if (!s.wheelRaf) s.wheelRaf = window.requestAnimationFrame(runWheelGlide);
    };

    const observer = new ResizeObserver(syncEdges);
    observer.observe(track);
    if (track.firstElementChild) observer.observe(track.firstElementChild);

    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);
    track.addEventListener("wheel", onWheel, { passive: false });
    track.addEventListener("scroll", syncEdges);
    syncEdges();

    return () => {
      stopAnimations();
      observer.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);
      track.removeEventListener("wheel", onWheel);
      track.removeEventListener("scroll", syncEdges);
    };
  }, [runMomentum, runWheelGlide, stopAnimations, syncEdges]);

  function smoothStep(offset: number) {
    const track = trackRef.current;
    if (!track) return;
    stopAnimations();
    const maxScroll = Math.max(0, track.scrollWidth - track.clientWidth);
    stateRef.current.wheelTarget = Math.max(
      0,
      Math.min(maxScroll, track.scrollLeft + offset),
    );
    stateRef.current.wheelRaf = window.requestAnimationFrame(runWheelGlide);
  }

  return (
    <div
      aria-label={ariaLabel}
      className={`relative flex min-w-0 items-center gap-1 overflow-hidden ${className}`}
      role={ariaLabel ? "group" : undefined}
    >
      {overflowing ? (
        <button
          aria-label="向左滑动"
          className="z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-30"
          disabled={!canLeft}
          onClick={() => smoothStep(-170)}
          type="button"
        >
          <ChevronLeft aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}

      <div className="relative min-w-0 flex-1 overflow-hidden">
        {overflowing && canLeft ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6"
            style={{
              background: `linear-gradient(90deg, ${fadeBg} 0%, transparent 100%)`,
            }}
          />
        ) : null}

        <div
          ref={trackRef}
          className={`flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto select-none [scrollbar-width:none] [&::-webkit-scrollbar]:hidden ${
            overflowing
              ? dragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : ""
          } ${trackClassName}`}
          onPointerDown={(event) => {
            if (event.button !== 0 || !trackRef.current) return;
            if (
              trackRef.current.scrollWidth <=
              trackRef.current.clientWidth + 2
            )
              return;
            stopAnimations();
            const s = stateRef.current;
            s.isDown = true;
            s.dragged = false;
            s.velocity = 0;
            s.startX = event.clientX;
            s.lastX = event.clientX;
            s.lastTime = performance.now();
            s.startScroll = trackRef.current.scrollLeft;
            setDragging(true);
          }}
        >
          {children}
        </div>

        {overflowing && canRight ? (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6"
            style={{
              background: `linear-gradient(270deg, ${fadeBg} 0%, transparent 100%)`,
            }}
          />
        ) : null}
      </div>

      {overflowing ? (
        <button
          aria-label="向右滑动"
          className="z-10 inline-flex size-7 shrink-0 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-500 transition hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-30"
          disabled={!canRight}
          onClick={() => smoothStep(170)}
          type="button"
        >
          <ChevronRight aria-hidden="true" className="size-3.5" />
        </button>
      ) : null}
    </div>
  );
}
