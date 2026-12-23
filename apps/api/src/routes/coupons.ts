import { Router } from "express";
import { CouponModel } from "../models/Coupon.js";

const router = Router();

router.post("/validate", async (req, res) => {
  const code = String(req.body?.code ?? "").trim().toUpperCase();
  const subtotal = Number(req.body?.subtotal ?? 0);
  if (!code) {
    res.status(400).json({ error: "Enter a coupon code." });
    return;
  }
  const coupon = await CouponModel.findOne({ code, active: true }).lean();
  if (!coupon) {
    res.status(404).json({ error: "This coupon code isn't valid." });
    return;
  }
  const now = Date.now();
  if (coupon.startsAt && new Date(coupon.startsAt).getTime() > now) {
    res.status(400).json({ error: "This coupon isn't active yet." });
    return;
  }
  if (coupon.endsAt && new Date(coupon.endsAt).getTime() < now) {
    res.status(400).json({ error: "This coupon has expired." });
    return;
  }
  if (coupon.maxRedemptions && coupon.redeemed >= coupon.maxRedemptions) {
    res.status(400).json({ error: "This coupon has been fully used." });
    return;
  }
  if (coupon.minOrder && subtotal < coupon.minOrder) {
    res.status(400).json({ error: `This coupon needs an order of at least ৳${coupon.minOrder.toLocaleString()}.` });
    return;
  }
  const discount =
    coupon.type === "percent"
      ? Math.round((subtotal * coupon.value) / 100)
      : Math.min(coupon.value, subtotal);
  res.json({
    coupon: {
      code: coupon.code,
      type: coupon.type,
      value: coupon.value,
      discount,
    },
  });
});

export default router;
