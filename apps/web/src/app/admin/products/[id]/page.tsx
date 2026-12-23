"use client";

import { useParams } from "next/navigation";
import { ProductEditor } from "@/components/admin/ProductEditor";

export default function AdminEditProductPage() {
  const { id } = useParams<{ id: string }>();
  // Keyed so moving between two products' pages starts a fresh form.
  return <ProductEditor key={id} productId={id} />;
}
