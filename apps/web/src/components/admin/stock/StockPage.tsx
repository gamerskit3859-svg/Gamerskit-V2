import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, ImageOff } from "lucide-react";
import type { StockProduct } from "@/lib/api";
import { AdminPageHeader } from "@/components/admin/AdminPageHeader";

/** The frame of the pages opened from Products. */
export function StockPage({
  title,
  description,
  children,
}: {
  title: string;
  description: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="mx-auto max-w-3xl">
      <Link
        href="/admin/products"
        className="mb-2 inline-flex min-h-10 items-center gap-1.5 text-sm text-fg-soft hover:text-foreground"
      >
        <ArrowLeft size={16} /> Products
      </Link>
      <AdminPageHeader title={title} description={description} />
      {children}
    </div>
  );
}

/** Stays in reach at the bottom while a long list scrolls behind it. */
export function SaveBar({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-3 z-20 mt-4 flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-line bg-white p-3 pl-4 shadow-lg">
      {children}
    </div>
  );
}

export function ProductPhoto({ product }: { product: StockProduct }) {
  return (
    <span className="relative flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-bg-soft text-fg-muted">
      {product.images?.[0] ? (
        <Image src={product.images[0]} alt="" fill sizes="40px" className="object-cover" />
      ) : (
        <ImageOff size={15} strokeWidth={1.6} />
      )}
    </span>
  );
}
