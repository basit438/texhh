"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import useEmblaCarousel from "embla-carousel-react";
import { optimizeImageUrl } from "@/lib/image";
import styles from "./HeroBanner.module.css";

export default function HeroGallery({ images, name }: { images: string[]; name: string }) {
  // Only this campaign photograph is framed to bleed off the bottom edge.
  // Other catalog images, including future hero selections, stay fully contained.
  const detail = images.find(src => src.endsWith("/apple-iphone-17-pro-max-256gb-orange-v2-02.png"));
  const slides = detail ? [detail, ...images.filter(src => src !== detail)] : images;
  const [current, setCurrent] = useState(0);
  const [viewport, carousel] = useEmblaCarousel({
    loop: slides.length > 1,
    watchDrag: slides.length > 1,
    breakpoints: { "(prefers-reduced-motion: reduce)": { duration: 0 } },
  });

  useEffect(() => {
    if (!carousel) return;
    const update = () => setCurrent(carousel.selectedScrollSnap());
    carousel.on("select", update);
    return () => { carousel.off("select", update); };
  }, [carousel]);

  return (
    <>
      <div className={styles.viewport} ref={viewport} data-draggable={slides.length > 1}>
        <div className={styles.track}>
          {slides.map((src, index) => (
            <div key={`${index}-${src}`} className={styles.slide} aria-hidden={current !== index}>
              <Image
                src={optimizeImageUrl(src, index === 0 ? 1200 : 880)}
                alt={name}
                fill
                draggable={false}
                priority={index === 0}
                fetchPriority={index === 0 ? "high" : "low"}
                className={src === detail ? styles.detail : styles.photo}
              />
            </div>
          ))}
        </div>
      </div>
      {slides.length > 1 && (
        <div
          className={styles.controls}
          role="group"
          aria-label="Product photos"
          onKeyDown={event => {
            if (event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === "ArrowLeft") carousel?.scrollPrev();
            if (event.key === "ArrowRight") carousel?.scrollNext();
          }}
        >
          <button type="button" aria-label="Previous photo" onClick={() => carousel?.scrollPrev()}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M20 12H4m7 7-7-7 7-7" />
            </svg>
          </button>
          <button type="button" aria-label="Next photo" onClick={() => carousel?.scrollNext()}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 12h16m-7-7 7 7-7 7" />
            </svg>
          </button>
          <span role="status" aria-atomic="true">
            <span className="sr-only">Photo </span>{current + 1} / {slides.length}
          </span>
        </div>
      )}
    </>
  );
}
