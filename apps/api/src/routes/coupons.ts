import { Router } from "express";
import { CouponError, applyCoupon } from "../lib/coupons.js";

const router = Router();

router.post("/validate", async (req, res) => {
  try {
    const coupon = await applyCoupon(
      String(req.body?.code ?? ""),
      Number(req.body?.subtotal ?? 0) || 0,
    );
    res.json({ coupon });
  } catch (err) {
    if (!(err instanceof CouponError)) throw err;
    res.status(err.status).json({ error: err.message });
  }
});

export default router;
