import type { ReactNode } from "react";
import { LinkButton, Section } from "@/components/ui";
import { createMetadata } from "@/lib/seo";

export const metadata = createMetadata({
  title: "Exchange policy",
  description:
    "Exchange an item within 7 days of delivery if it has no physical damage. How exchanges work at GK Shop.",
  path: "/returns",
});

const WHATSAPP_URL = `https://wa.me/8801303775977?text=${encodeURIComponent(
  "Hi, I would like to exchange an item. My order number is ",
)}`;

export default function ReturnsPage() {
  return (
    <Section width="narrow" spacing="sm">
      <h1 className="heading text-3xl md:text-5xl">Exchange policy</h1>
      <p className="mt-4 max-w-[60ch] text-lg leading-relaxed">
        You can exchange an item within 7 days of receiving it, as long as it has no physical
        damage. We offer exchanges only.
      </p>

      <div className="mt-10 grid max-w-[65ch] gap-10">
        <Part title="What you can exchange">
          <List>
            <li>
              The item is unused and has no scratches, cracks, stains or other physical damage.
            </li>
            <li>
              Everything that came with it is there: box, accessories, battery, charger, manual and
              free gifts.
            </li>
            <li>Jerseys and other clothing are unworn and unwashed, with the tags still on.</li>
            <li>You contact us within 7 days of the delivery date.</li>
          </List>
        </Part>

        <Part title="What we can’t take back">
          <List>
            <li>
              Items damaged after delivery, for example by a drop, a crash, water or wrong charging.
            </li>
            <li>
              RC cars that have been driven, opened up or modified, unless they arrived faulty.
            </li>
            <li>Items with missing parts, accessories or packaging.</li>
            <li>Jerseys printed with a name or number you chose, unless we made a mistake.</li>
          </List>
        </Part>

        <Part title="If it arrives damaged, faulty or wrong">
          <p>
            Check the parcel when it arrives and film yourself opening it. If something is wrong,
            send us the video or clear photos within 24 hours, so we can take it up with the
            courier. We will replace it and pay the delivery both ways. If it is out of stock, you
            can choose another item of the same value.
          </p>
          <p>
            If a fault only shows up later, tell us within the 7 days and we will handle it the same
            way.
          </p>
        </Part>

        <Part title="How to exchange an item">
          <ol className="list-decimal space-y-2 pl-5 marker:text-fg-soft">
            <li>
              Message us on WhatsApp at{" "}
              <a
                href={WHATSAPP_URL}
                target="_blank"
                rel="noreferrer"
                className="whitespace-nowrap underline underline-offset-4"
              >
                01303-775977
              </a>{" "}
              with your order number, the reason and photos of the item.
            </li>
            <li>
              We confirm the exchange and tell you where to send it. Please don’t send it before
              that.
            </li>
            <li>Pack it in its original box with everything that came with it.</li>
            <li>We check the item when it reaches us, then send the new one.</li>
          </ol>
        </Part>

        <Part title="What you can swap it for">
          <p>
            Another size or colour of the same item, or a different item at the same or a higher
            price, if we have it in stock. If the new item costs more, you pay the difference.
          </p>
          <p>
            You pay the delivery charge for the exchange, unless the item arrived damaged, faulty or
            wrong.
          </p>
        </Part>

        <Part title="Cancelling an order">
          <p>
            You can cancel for free any time before we hand the parcel to the courier. Message or
            call us with your order number.
          </p>
        </Part>
      </div>

      <div className="mt-10 border-t border-line pt-8">
        <h2 className="heading text-lg">Need to exchange something?</h2>
        <p className="mt-1 text-fg-soft">
          Message us on WhatsApp, or call{" "}
          <a href="tel:01537428371" className="whitespace-nowrap underline underline-offset-4">
            01537-428371
          </a>
          .
        </p>
        <LinkButton href={WHATSAPP_URL} target="_blank" rel="noreferrer" className="mt-4">
          Start an exchange on WhatsApp
        </LinkButton>
      </div>
    </Section>
  );
}

function Part({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="heading text-xl">{title}</h2>
      <div className="mt-3 grid gap-3 leading-relaxed text-fg-soft">{children}</div>
    </section>
  );
}

function List({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-2 pl-5">{children}</ul>;
}
