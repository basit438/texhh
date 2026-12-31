"use client";

import Select from "@/components/ui/Select";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useCartStore } from "@/store/cartStore";
import { useToast } from "@/components/ui/Toast";
import { evaluatePcCompatibility } from "@/lib/pcCompatibility";
import TowerPreview from "./TowerPreview";
import FocusMode from "@/components/ui/FocusMode";
import StatusNotice from "@/components/ui/StatusNotice";
import { cachedApiRequest } from "@/lib/api";
import { formatPrice } from "@/lib/utils";
import type { IPCBuild, IPCComponent, PCComponentType } from "@/types";
import styles from "./page.module.css";

const STEPS: PCComponentType[] = [
  "CPU",
  "Motherboard",
  "RAM",
  "GPU",
  "Storage",
  "PSU",
  "Case",
  "Cooler",
];

const EMPTY_BUILD: IPCBuild = {
  CPU: null,
  GPU: null,
  RAM: null,
  Storage: null,
  Motherboard: null,
  PSU: null,
  Case: null,
  Cooler: null,
};

const STEP_NAMES: Record<PCComponentType, string> = {
  CPU: "Processor",
  Motherboard: "Motherboard",
  RAM: "Memory",
  GPU: "Graphics card",
  Storage: "Storage",
  PSU: "Power supply",
  Case: "Case",
  Cooler: "CPU cooler",
};

export default function PCBuilderPage() {
  const [currentStep, setCurrentStep] = useState<PCComponentType>("CPU");
  const [build, setBuild] = useState<IPCBuild>(EMPTY_BUILD);
  const [components, setComponents] = useState<IPCComponent[]>([]);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loading, setLoading] = useState(true);
  const [sort, setSort] = useState<"price-asc" | "price-desc" | "name">("price-asc");
  const [buildSheetOpen, setBuildSheetOpen] = useState(false);
  const rail = useRef<HTMLElement>(null);

  const addItem = useCartStore((s) => s.addItem);
  const { showToast } = useToast();
  const router = useRouter();

  const filledCount = useMemo(
    () => STEPS.filter((s) => build[s] !== null).length,
    [build]
  );
  const subtotal = useMemo(
    () => STEPS.reduce((sum, s) => sum + (build[s]?.price ?? 0), 0),
    [build]
  );
  const compatibility = useMemo(() => evaluatePcCompatibility(build), [build]);
  const stepIndex = STEPS.indexOf(currentStep);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    cachedApiRequest<{ data?: IPCComponent[] }>(
      `/api/pc-components?type=${currentStep}&limit=50`,
      { ttlMs: 3 * 60_000, force: retry > 0 },
    ).then((result) => {
      if (!mounted) return;
      if (result.ok && Array.isArray(result.value.data)) {
        setFailed(false);
        setComponents(result.value.data);
      } else {
        setFailed(true);
      }
      setLoading(false);
    });
    return () => {
      mounted = false;
    };
  }, [currentStep, retry]);

  const sortedComponents = useMemo(() => {
    const list = [...components];
    list.sort((a, b) => {
      if (sort === "price-asc") return a.price - b.price;
      if (sort === "price-desc") return b.price - a.price;
      return a.name.localeCompare(b.name);
    });
    return list;
  }, [components, sort]);

  const handleSelect = (component: IPCComponent | null) => {
    setBuild((prev) => ({ ...prev, [currentStep]: component }));
  };

  const goToStep = (s: PCComponentType) => {
    if (s === currentStep) return;
    setLoading(true);
    setCurrentStep(s);
    const tab = document.getElementById("builder-step-" + s.toLowerCase());
    const row = rail.current;
    if (!row || !tab) return;
    row.scrollLeft = tab.offsetLeft - (row.clientWidth - tab.offsetWidth) / 2;
    if (row.getBoundingClientRect().top < 0) row.scrollIntoView({ block: "start" });
  };

  const handleNext = () => goToStep(STEPS[stepIndex + 1]);

  const handlePrev = () => {
    if (stepIndex > 0) goToStep(STEPS[stepIndex - 1]);
  };

  const handleAddToCart = () => {
    const parts = STEPS.map((s) => build[s]).filter(
      Boolean
    ) as IPCComponent[];
    if (parts.length === 0) {
      showToast("Select at least one component to proceed", "error");
      return;
    }
    if (compatibility.status === "incompatible") {
      showToast("Please resolve compatibility errors before adding to cart", "error");
      return;
    }
    parts.forEach((part) => {
      addItem({
        productId: part._id,
        itemType: "component",
        name: `${part.type}: ${part.name}`,
        price: part.price,
        quantity: 1,
        image: part.image || "/placeholder.svg",
        maxStock: Math.max(1, part.stock),
      });
    });
    showToast(`${parts.length} ${parts.length === 1 ? "part" : "parts"} added to cart`, "success");
    router.push("/cart");
  };

  const feedback = filledCount > 0 && (
    <div className={styles.feedback} data-status={compatibility.status} role="status">
      {compatibility.status === "incompatible" ? "Compatibility conflict" :
        compatibility.warnings.length ? "Check before ordering" : "No conflicts detected so far"}
      {compatibility.messages.length > 0 && (
        <ul>{compatibility.messages.map(msg => <li key={msg}>{msg}</li>)}</ul>
      )}
    </div>
  );

  const renderBuildSummary = () => (
    <div className={styles.summaryCard}>
      <div className={styles.summaryHeader}>
        <h2 className={styles.summaryTitle}>Your build</h2>
        <span className={styles.summaryCount}>
          {filledCount} / {STEPS.length} parts
        </span>
      </div>

      {/* 8-Part Slot List */}
      <div className={styles.slotList}>
        {STEPS.map((s) => {
          const part = build[s];
          const isActive = s === currentStep;
          return (
            <button
              key={s}
              type="button"
              onClick={() => {
                goToStep(s);
                setBuildSheetOpen(false);
              }}
              className={`${styles.slotRow} ${isActive ? styles.slotRowActive : ""}`}
              aria-current={isActive ? "step" : undefined}
            >
              <span className={styles.slotMain}>
                <span className={styles.slotType}>{s}</span>
                <span className={styles.slotPartName} title={part?.name}>
                  {part ? part.name : "Not selected"}
                </span>
              </span>
              <span className={styles.slotPrice}>
                {part ? formatPrice(part.price) : "\u2014"}
              </span>
            </button>
          );
        })}
      </div>

      {feedback}
      <div className={styles.totalRow}>
        <span>Build total</span>
        <span className={styles.totalAmount}>{formatPrice(subtotal)}</span>
      </div>

      <button
        type="button"
        className={styles.addBuildBtn}
        onClick={handleAddToCart}
        disabled={filledCount === 0 || compatibility.status === "incompatible"}
        id="builder-add-to-cart"
      >
        {filledCount === 0
          ? "Select parts to begin"
          : compatibility.status === "incompatible"
          ? "Resolve conflicts to add"
          : `Add ${filledCount} ${filledCount === 1 ? "part" : "parts"} to cart`}
      </button>
    </div>
  );

  return (
    <div className={styles.page}>
      <div className="container">
        <header className={styles.header}>
          <h1 className={styles.title}>Build a PC</h1>
          <div className={styles.review} data-mobile-action-bar="compact">
            <span aria-live="polite">{filledCount} of {STEPS.length} parts <strong>{formatPrice(subtotal)}</strong></span>
            <button type="button" aria-haspopup="dialog" onClick={event => {
              event.currentTarget.focus({ preventScroll: true });
              setBuildSheetOpen(true);
            }}>Review build</button>
          </div>
        </header>

        <nav className={styles.stepRail} aria-label="Build steps" ref={rail}>
          {STEPS.map((s,i) => (
            <button key={s} type="button" className={styles.stepTab}
              id={`builder-step-${s.toLowerCase()}`}
              aria-current={currentStep === s ? "step" : undefined}
              onClick={() => goToStep(s)}>
              <span aria-label={build[s] ? "Selected" : undefined}>{build[s] ? "✓" : i+1}</span>
              {s}
            </button>
          ))}
        </nav>

        <div className={styles.layout}>
          <TowerPreview step={currentStep} build={build} onPick={goToStep} />
          <section aria-labelledby="picker-heading">
            <div className={styles.stepHeader}>
              <h2 id="picker-heading">{STEP_NAMES[currentStep]}</h2>
              <Select compact name="sort" value={sort}
                onValueChange={value => setSort(value as typeof sort)}
                aria-label={`Sort ${currentStep} components`}
                options={[
                  { value: "price-asc", label: "Price: low first" },
                  { value: "price-desc", label: "Price: high first" },
                  { value: "name", label: "Name: A to Z" },
                ]}
              />
            </div>
            {!buildSheetOpen && feedback}
            {loading ? (
              <div role="status" className={styles.componentGrid}>
                <span className="sr-only">Loading {currentStep} options…</span>
                {[0, 1].map(index => (
                  <div className={styles.card} key={index} aria-hidden="true">
                    <div className={styles.cardContent}>
                      <span className="skeleton" />
                      <span className="skeleton" />
                      <span className="skeleton" />
                    </div>
                  </div>
                ))}
              </div>
            ) : failed ? (
              <StatusNotice variant="error" action={{ label: "Try again", onClick: () => setRetry(n => n + 1) }}>
                Couldn’t load {currentStep} options.
              </StatusNotice>
            ) : sortedComponents.length === 0 ? (
              <div className={styles.emptyWrap}>
                <p>No components currently listed for {currentStep}.</p>
              </div>
            ) : (
              <div className={styles.componentGrid}>
                {sortedComponents.map((c) => {
                  const isSelected = build[currentStep]?._id === c._id;
                  const specEntries = Object.entries(c.specifications || {}).slice(0, 3);
                  const isOutOfStock = c.stock <= 0;

                  return (
                    <article
                      key={c._id}
                      className={`${styles.card} ${isSelected ? styles.cardSelected : ""} ${isOutOfStock ? styles.cardOutOfStock : ""}`}
                    >
                      <div className={styles.cardContent}>
                        <h3 className={styles.cardName}>
                          {c.brand && !c.name.toLowerCase().startsWith(c.brand.toLowerCase()) && c.brand + " "}
                          {c.name}
                        </h3>

                        {specEntries.length > 0 && (
                          <dl className={styles.cardSignalRail}>
                            {specEntries.map(([label, value]) => (
                              <div key={label}>
                                <dt>{label}</dt>
                                <dd>{value}</dd>
                              </div>
                            ))}
                          </dl>
                        )}

                        <div className={styles.cardFooter}>
                          <span className={styles.cardPrice}>{formatPrice(c.price)}</span>
                          <button
                            type="button"
                            className={`${styles.selectBtn} ${isSelected ? styles.selectBtnActive : ""}`}
                            onClick={() => !isOutOfStock && handleSelect(isSelected ? null : c)}
                            disabled={isOutOfStock}
                            aria-pressed={isSelected}
                            aria-label={`${isSelected ? "Remove" : "Select"} ${c.name}`}
                          >
                            {isOutOfStock
                              ? "Out of stock"
                              : isSelected
                              ? "Remove"
                              : "Select part"}
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}

            {/* Stepper Footer Buttons */}
            <div className={styles.stepNavigation}>
              <button
                type="button"
                className={styles.navBtn}
                onClick={handlePrev}
                disabled={stepIndex === 0}
              >
                Previous
              </button>
              {stepIndex < STEPS.length - 1 && (
                <button type="button" onClick={handleNext}>
                  Next: {STEPS[stepIndex + 1]}
                </button>
              )}
            </div>
          </section>
        </div>
      </div>
      {buildSheetOpen && (
        <FocusMode label="Build summary" onClose={() => setBuildSheetOpen(false)}>
          {renderBuildSummary()}
        </FocusMode>
      )}
    </div>
  );
}
