const SIZE = 64;
const FLIGHT_MS = 620;

const centre = (rect: DOMRect) => ({
  x: rect.left + rect.width / 2,
  y: rect.top + rect.height / 2,
});

/** Room the top bar and the phone menu take, where a photo is covered. */
const BARS = 90;

function inView(el: Element) {
  const { x, y } = centre(el.getBoundingClientRect());
  return x > 0 && x < window.innerWidth && y > BARS && y < window.innerHeight - BARS;
}

/**
 * Sends a small copy of the product photo into the bag button, which then
 * bounces. Call it when something was added, so shoppers see where it went.
 *
 * The bag buttons (top bar and phone menu) carry `data-bag`. The photo comes
 * from `product`, and leaves from there, or from `button` when the photo is
 * scrolled away. Does nothing for shoppers who asked for less motion.
 */
export function flyToBag(button: Element, product: Element | null) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

  const bag = [...document.querySelectorAll<HTMLElement>("[data-bag]")].find(
    (el) => el.getClientRects().length > 0,
  );
  const photos = [...(product?.querySelectorAll("img") ?? [])];
  const photo = photos.find(inView);
  const src = (photo ?? photos[0])?.currentSrc;
  if (!bag || !src) return;

  const from = centre((photo ?? button).getBoundingClientRect());
  const to = centre(bag.getBoundingClientRect());
  // The top bar slides away while scrolling down: head for the edge instead.
  to.y = Math.min(Math.max(to.y, 0), window.innerHeight);

  // Two layers, sideways and up/down with their own easing, make it an arc.
  const flight = document.createElement("div");
  flight.setAttribute("aria-hidden", "true");
  flight.style.cssText = `position:fixed;left:${from.x - SIZE / 2}px;top:${from.y - SIZE / 2}px;width:${SIZE}px;height:${SIZE}px;z-index:200;pointer-events:none`;
  const thumb = document.createElement("img");
  thumb.src = src;
  thumb.alt = "";
  thumb.style.cssText =
    "width:100%;height:100%;object-fit:cover;border-radius:16px;box-shadow:0 8px 24px rgb(0 0 0 / .25)";
  flight.append(thumb);
  document.body.append(flight);

  flight.animate([{ transform: "none" }, { transform: `translateX(${to.x - from.x}px)` }], {
    duration: FLIGHT_MS,
    easing: "ease-in-out",
    fill: "forwards",
  });
  const drop = thumb.animate(
    [
      { transform: "none", opacity: 1 },
      { opacity: 1, offset: 0.8 },
      { transform: `translateY(${to.y - from.y}px) scale(0.25)`, opacity: 0.4 },
    ],
    { duration: FLIGHT_MS, easing: "cubic-bezier(0.5, -0.35, 0.8, 0.6)", fill: "forwards" },
  );
  drop.onfinish = () => {
    flight.remove();
    bag.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.16)" },
        { transform: "scale(0.96)" },
        { transform: "scale(1)" },
      ],
      { duration: 380, easing: "ease-out" },
    );
  };
}
