"use client";

import Link from "next/link";
import FocusMode from "@/components/ui/FocusMode";
import { useCartStore } from "@/store/cartStore";
import { formatPrice } from "@/lib/utils";
import CartItem from "./CartItem";
import styles from "./CartFocus.module.css";

export default function CartFocus({ onClose }: { onClose: () => void }) {
  const items = useCartStore(s => s.items);
  const subtotal = useCartStore(s => s.getSubtotal());
  return (
    <FocusMode label="Cart" onClose={onClose}>
      <section className={styles.cart}>
        <h2>{items.length ? "Your cart" : "Your cart is empty"}</h2>
        {items.length > 0 && (
          <>
            <div className={styles.lines}>
              {items.map(item => <CartItem item={item} key={item.productId} />)}
            </div>
            <p className={styles.subtotal} aria-live="polite">
              Subtotal <strong>{formatPrice(subtotal)}</strong>
            </p>
          </>
        )}
        <div className={styles.actions}>
          <button onClick={onClose} type="button">Keep browsing</button>
          {items.length ? (
            <Link href="/cart" onClick={onClose}>Review cart</Link>
          ) : (
            <Link href="/products" onClick={onClose}>Shop products</Link>
          )}
        </div>
      </section>
    </FocusMode>
  );
}
