"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { IPCBuild, PCComponentType } from "@/types";
import type { createTower } from "./tower";
import styles from "./TowerPreview.module.css";

type Props = {
  step: PCComponentType;
  build: IPCBuild;
  onPick: (step: PCComponentType) => void;
};

export default function TowerPreview({ step, build, onPick }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const tower = useRef<ReturnType<typeof createTower> | null>(null);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const [exploded, setExploded] = useState(false);
  const [state, setState] = useState<"loading" | "ready" | "fallback">("loading");
  const select = useEffectEvent(onPick);
  const part = build[step];

  useEffect(() => {
    const el = canvas.current!;
    let cancelled = false;
    const fallback = () => setState("fallback");
    el.addEventListener("webglcontextlost", fallback);
    import("./tower").then(({ createTower }) => {
      if (cancelled) return;
      tower.current = createTower(el, key => select(key));
      setState("ready");
    }).catch(() => { if (!cancelled) fallback(); });
    return () => {
      cancelled = true;
      el.removeEventListener("webglcontextlost", fallback);
      tower.current?.dispose();
      tower.current = null;
    };
  }, []);

  useEffect(() => {
    if (state === "ready") tower.current?.update(step, build, exploded);
  }, [state, step, build, exploded]);

  return (
    <section className={styles.studio} aria-label="Interactive PC illustration" data-state={state}>
      <canvas
        ref={canvas}
        tabIndex={state === "ready" ? 0 : -1}
        aria-label="Illustrative PC. Drag or use arrow keys to rotate. Choose parts on the model or in the build steps."
        onKeyDown={event => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            tower.current?.rotate(event.key === "ArrowLeft" ? -.25 : .25);
          }
        }}
        onPointerDown={event => {
          if (!event.isPrimary || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { x: event.clientX, y: event.clientY, moved: false };
        }}
        onPointerMove={event => {
          const start = drag.current;
          if (!start || !event.isPrimary) return;
          const dx = event.clientX - start.x;
          const dy = event.clientY - start.y;
          if (!start.moved && Math.hypot(dx, dy) < 5) return;
          tower.current?.rotate(dx * .011, dy * .006);
          drag.current = { x: event.clientX, y: event.clientY, moved: true };
        }}
        onPointerCancel={() => { drag.current = null; }}
        onPointerUp={event => {
          if (!event.isPrimary) return;
          if (drag.current && !drag.current.moved) {
            const rect = event.currentTarget.getBoundingClientRect();
            tower.current?.pick(2*(event.clientX-rect.left)/rect.width-1, 1-2*(event.clientY-rect.top)/rect.height);
          }
          drag.current = null;
        }}
      />
      {state === "ready" ? (
        <>
          <div className={styles.tools}>
            <button type="button" onClick={() => setExploded(!exploded)} aria-pressed={exploded}>
              {exploded ? "Assemble" : "Explode view"}
            </button>
            <button type="button" onClick={() => { tower.current?.reset(); setExploded(false); }}>Reset view</button>
          </div>
          <div className={styles.caption} data-selected={!!part} role="status">
            <span>{part ? `${step} selected` : "Illustration · Drag to rotate"}</span>
            <strong title={part?.name}>{part?.name ?? step}</strong>
          </div>
        </>
      ) : (
        <p role="status">{state === "loading" ? "Loading 3D view…" : "3D unavailable. Choose parts from the list."}</p>
      )}
    </section>
  );
}
