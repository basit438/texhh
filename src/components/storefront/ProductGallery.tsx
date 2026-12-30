"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Image from "next/image";
import { optimizeImageUrl } from "@/lib/image";
import FocusMode from "@/components/ui/FocusMode";
import styles from "./ProductGallery.module.css";

interface ProductGalleryProps {
  images: string[];
  alt: string;
}

type Direction = "previous" | "next";

function ArrowIcon({ direction }: { direction: Direction }) {
  const isPrevious = direction === "previous";
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={isPrevious ? "M14.5 5 7.5 12l7 7" : "m9.5 5 7 7-7 7"} />
    </svg>
  );
}

function ZoomIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 4.5 4.5M10.5 8v5M8 10.5h5" />
    </svg>
  );
}

export default function ProductGallery({ images, alt }: ProductGalleryProps) {
  const list = images.length > 0 ? images : ["/placeholder.svg"];
  const [active, setActive] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState("50% 50%");
  const touchStartX = useRef<number | null>(null);
  const activeThumb = useRef<HTMLButtonElement | null>(null);
  const current = list[active] || list[0];
  const imageCount = list.length;
  const hasMultiple = imageCount > 1;

  const selectImage = useCallback((index: number) => {
    const nextIndex = (index + imageCount) % imageCount;
    setActive(nextIndex);
    setZoom(1);
    requestAnimationFrame(() => {
      const thumb = activeThumb.current;
      if (!thumb?.parentElement) return;
      const rail = thumb.parentElement;
      rail.scrollLeft += thumb.getBoundingClientRect().left - rail.getBoundingClientRect().left
        - (rail.clientWidth - thumb.offsetWidth) / 2;
    });
  }, [imageCount]);

  useEffect(() => {
    setActive((currentIndex) => Math.min(currentIndex, imageCount - 1));
  }, [imageCount]);

  function move(direction: Direction) {
    selectImage(active + (direction === "next" ? 1 : -1));
  }

  function handleMainKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (isLightboxOpen) {
      if (event.key === "+" || event.key === "=") setZoom(2);
      if (event.key === "-") setZoom(1);
    }
    if (!hasMultiple) return;
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      move("previous");
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      move("next");
    }
  }

  function handlePointerMove(event: React.MouseEvent<HTMLElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = ((event.clientX - bounds.left) / bounds.width) * 100;
    const y = ((event.clientY - bounds.top) / bounds.height) * 100;
    setZoomOrigin(`${x}% ${y}%`);
  }

  return (
    <div className={styles.gallery} onKeyDown={handleMainKeyDown}>
      <div
        className={styles.mainImage}
        onTouchStart={(event) => { touchStartX.current = event.touches[0]?.clientX ?? null; }}
        onTouchEnd={(event) => {
          const startX = touchStartX.current;
          const endX = event.changedTouches[0]?.clientX;
          touchStartX.current = null;
          if (startX === null || endX === undefined || Math.abs(endX - startX) < 45 || !hasMultiple) return;
          move(endX < startX ? "next" : "previous");
        }}
      >
        <button
          type="button"
          className={styles.mainImageButton}
          aria-haspopup="dialog"
          onClick={() => { setZoom(1); setIsLightboxOpen(true); }}
          onMouseMove={handlePointerMove}
          aria-label={`Zoom image ${active + 1} of ${list.length}`}
        >
          <Image
            key={current}
            src={optimizeImageUrl(current, 1080)}
            alt={alt}
            fill
            sizes="(max-width: 1024px) 100vw, 600px"
            className={styles.image}
            style={{ transformOrigin: zoomOrigin }}
            priority
          />
          <span className={styles.zoomHint} aria-hidden="true"><ZoomIcon /> Zoom</span>
        </button>

        {hasMultiple && (
          <>
            <button type="button" className={`${styles.navButton} ${styles.navPrevious}`} onClick={() => move("previous")} aria-label="Previous product image">
              <ArrowIcon direction="previous" />
            </button>
            <button type="button" className={`${styles.navButton} ${styles.navNext}`} onClick={() => move("next")} aria-label="Next product image">
              <ArrowIcon direction="next" />
            </button>
            <span className={styles.counter} aria-live="polite">{active + 1} / {list.length}</span>
          </>
        )}
      </div>

      {hasMultiple && (
        <div className={styles.thumbRail} aria-label="Product images">
          {list.map((src, index) => (
            <button
              type="button"
              key={`${src}-${index}`}
              ref={index === active ? activeThumb : null}
              className={`${styles.thumb} ${index === active ? styles.thumbActive : ""}`}
              onClick={() => selectImage(index)}
              aria-label={`View image ${index + 1} of ${list.length}`}
              aria-current={index === active ? "true" : undefined}
            >
              <Image src={optimizeImageUrl(src, 160)} alt="" fill sizes="96px" className={styles.thumbImage} />
            </button>
          ))}
        </div>
      )}

      {isLightboxOpen && (
        <FocusMode wide label="Image viewer" onClose={() => setIsLightboxOpen(false)}>
          <div className={styles.lightboxTopbar}>
            <span aria-live="polite">{active + 1} of {list.length}</span>
            <div className={styles.lightboxActions}>
              <button type="button" onClick={() => setZoom((value) => (value === 1 ? 2 : 1))} aria-label={zoom === 1 ? "Zoom in" : "Zoom out"}>
                <ZoomIcon />
                <span>{zoom === 1 ? "Zoom in" : "Zoom out"}</span>
              </button>
            </div>
          </div>

          <div className={styles.lightboxStage} onMouseMove={zoom === 2 ? handlePointerMove : undefined}>
            <Image
              src={optimizeImageUrl(current)}
              alt={alt}
              fill
              sizes="100vw"
              className={styles.lightboxImage}
              style={{ transform: `scale(${zoom})`, transformOrigin: zoomOrigin }}
              priority
            />
            {hasMultiple && (
              <>
                <button type="button" className={`${styles.navButton} ${styles.navPrevious}`} onClick={() => move("previous")} aria-label="Previous product image"><ArrowIcon direction="previous" /></button>
                <button type="button" className={`${styles.navButton} ${styles.navNext}`} onClick={() => move("next")} aria-label="Next product image"><ArrowIcon direction="next" /></button>
              </>
            )}
          </div>
        </FocusMode>
      )}
    </div>
  );
}
