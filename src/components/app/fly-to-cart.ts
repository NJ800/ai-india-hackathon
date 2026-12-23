/**
 * Fly a dish photo to the cart badge, then pop the badge (BRIEF_V2 §4:
 * 480 ms flight, 280 ms pop). Web Animations API only. Decoration: the cart
 * itself has already changed; nothing waits for this. Skipped entirely under
 * reduced motion, or when either end isn't on screen.
 */
export function flyToCart(from: HTMLElement | null) {
  if (typeof window === "undefined" || !from) return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const badge = document.querySelector<HTMLElement>('[data-testid="cart-count"]');
  if (!badge) return;
  const a = from.getBoundingClientRect();
  const b = badge.getBoundingClientRect();
  if (!a.width || !b.width || a.bottom < 0 || a.top > innerHeight) return;

  const ghost = from.cloneNode(true) as HTMLElement;
  ghost.removeAttribute("id");
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
    margin: "0",
    zIndex: "60",
    pointerEvents: "none",
    borderRadius: "14px",
    objectFit: "cover",
  });
  document.body.appendChild(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const flight = ghost.animate(
    [
      { transform: "translate(0, 0) scale(1)", opacity: 1 },
      { transform: `translate(${dx}px, ${dy}px) scale(0.12)`, opacity: 0.4 },
    ],
    { duration: 480, easing: "cubic-bezier(0.5, 0, 0.75, 0.3)" },
  );
  const done = () => {
    ghost.remove();
    popCartBadge();
  };
  flight.onfinish = done;
  flight.oncancel = () => ghost.remove();
}

/** The cart badge pops once (280 ms). Nothing under reduced motion. */
export function popCartBadge() {
  if (typeof window === "undefined") return;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  document
    .querySelector<HTMLElement>('[data-testid="cart-count"]')
    ?.animate([{ transform: "scale(1)" }, { transform: "scale(1.3)" }, { transform: "scale(1)" }], {
      duration: 280,
      easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
    });
}
