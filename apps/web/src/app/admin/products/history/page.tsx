import { StockHistory } from "@/components/admin/stock/StockHistory";
import { StockPage } from "@/components/admin/stock/StockPage";

export default function AdminStockHistoryPage() {
  return (
    <StockPage
      title="All stock changes"
      description="Every order, delivery, count and correction, newest first."
    >
      <div className="rounded-[var(--radius-lg)] border border-line bg-white px-3 py-2 md:px-5">
        <StockHistory />
      </div>
    </StockPage>
  );
}
