import express from "express";
import crypto from "crypto";
import Razorpay from "razorpay";
import Book from "../models/Book.js";
import Order from "../models/Order.js";

const router = express.Router();

function getRazorpayClient() {
  const key_id = process.env.RAZORPAY_KEY_ID;
  const key_secret = process.env.RAZORPAY_KEY_SECRET;
  if (!key_id || !key_secret) {
    throw new Error("Razorpay keys are missing in environment variables.");
  }
  return new Razorpay({ key_id, key_secret });
}

function isValidSignature(payload, secret, receivedSignature) {
  if (!secret || typeof receivedSignature !== "string") {
    return false;
  }
  const expectedSignature = crypto
    .createHmac("sha256", secret)
    .update(payload)
    .digest("hex");

  const expectedBuf = Buffer.from(expectedSignature, "utf8");
  const receivedBuf = Buffer.from(receivedSignature.trim(), "utf8");

  if (expectedBuf.length !== receivedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(expectedBuf, receivedBuf);
}

router.post("/create-order", async (req, res) => {
  try {
    const { bookKey, customerName, customerEmail } = req.body || {};

    if (!["age_3_6", "age_7_10"].includes(bookKey)) {
      return res.status(400).json({ message: "Invalid book category." });
    }
    if (typeof customerName !== "string" || !customerName.trim()) {
      return res.status(400).json({ message: "Name is required." });
    }
    if (
      typeof customerEmail !== "string" ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail.trim())
    ) {
      return res.status(400).json({ message: "Valid email is required." });
    }
    const DEFAULT_PRICES_INR = {
      age_3_6: 1,
      age_7_10: 2,
    };
    const book = await Book.findOne({ bookKey }).lean();
    // टेस्टिंग में ज़रूरत हो तो Book collection में priceInr चेक करें
    const amountInr =
      book && typeof book.priceInr === "number" && book.priceInr > 0
        ? book.priceInr
        : DEFAULT_PRICES_INR[bookKey];

    const razorpay = getRazorpayClient();
    const normalizedEmail = customerEmail.trim().toLowerCase();
    const trimmedName = customerName.trim();

    const rzOrder = await razorpay.orders.create({
      amount: Math.round(amountInr * 100),
      currency: "INR",
      receipt: `sonu_${Date.now()}`,
      notes: { bookKey, customerEmail: normalizedEmail },
    });

    await Order.create({
      orderId: rzOrder.id,
      bookKey,
      amountInr,
      currency: "INR",
      customerName: trimmedName,
      customerEmail: normalizedEmail,
      status: "created",
    });

    return res.json({
      keyId: process.env.RAZORPAY_KEY_ID,
      orderId: rzOrder.id,
      amount: rzOrder.amount,
      currency: rzOrder.currency,
      bookTitle: book ? book.title : `Sonu eBook (${bookKey})`,
    });
  } catch (err) {
    console.error("create-order error:", err?.message || err);
    return res
      .status(500)
      .json({ message: "Could not create Razorpay order." });
  }
});

router.post("/verify-payment", async (req, res) => {
  try {
    const { orderId, paymentId, signature } = req.body || {};

    if (
      typeof orderId !== "string" ||
      typeof paymentId !== "string" ||
      typeof signature !== "string" ||
      !orderId.trim() ||
      !paymentId.trim() ||
      !signature.trim()
    ) {
      return res
        .status(400)
        .json({ message: "Missing or invalid payment verification fields." });
    }

    const cleanOrderId = orderId.trim();
    const cleanPaymentId = paymentId.trim();
    const cleanSignature = signature.trim();

    const isValid = isValidSignature(
      `${cleanOrderId}|${cleanPaymentId}`,
      process.env.RAZORPAY_KEY_SECRET,
      cleanSignature,
    );

    if (!isValid) {
      await Order.updateOne(
        { orderId: cleanOrderId, status: { $ne: "paid" } },
        {
          $set: {
            status: "failed",
            failureReason: "Signature verification failed",
          },
        },
      );
      return res
        .status(400)
        .json({ message: "Payment signature verification failed." });
    }

    const existing = await Order.findOne({ orderId: cleanOrderId });
    if (!existing) {
      return res.status(404).json({ message: "Order not found." });
    }

    if (existing.status === "paid") {
      return res.json({
        verified: true,
        alreadyPaid: true,
        orderId: existing.orderId,
        paymentId: existing.paymentId,
        bookKey: existing.bookKey,
        customerEmail: existing.customerEmail,
      });
    }

    const order = await Order.findOneAndUpdate(
      { orderId: cleanOrderId },
      {
        $set: {
          paymentId: cleanPaymentId,
          signature: cleanSignature,
          status: "paid",
          paidAt: new Date(),
          updateSource: "verify",
          failureReason: null,
        },
      },
      { new: true },
    );

    return res.json({
      verified: true,
      orderId: order.orderId,
      paymentId: order.paymentId,
      bookKey: order.bookKey,
      customerEmail: order.customerEmail,
    });
  } catch (err) {
    console.error("verify-payment error:", err?.message || err);
    return res.status(500).json({ message: "Payment verification failed." });
  }
});

// Webhook handler: server.js में express.raw({ type: "application/json" }) के साथ लगाएं
export async function razorpayWebhookHandler(req, res) {
  try {
    const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    const signature = req.headers["x-razorpay-signature"];
    const rawBody = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(JSON.stringify(req.body || {}), "utf8");

    if (!isValidSignature(rawBody, webhookSecret, signature)) {
      return res
        .status(400)
        .json({ ok: false, message: "Invalid webhook signature" });
    }

    const event = JSON.parse(rawBody.toString("utf8"));

    if (event.event === "payment.captured") {
      const payment = event?.payload?.payment?.entity;
      if (payment?.order_id) {
        await Order.findOneAndUpdate(
          { orderId: payment.order_id },
          {
            $set: {
              paymentId: payment.id,
              status: "paid",
              paidAt: new Date(),
              updateSource: "webhook",
              failureReason: null,
            },
          },
        );
      }
    } else if (event.event === "payment.failed") {
      const payment = event?.payload?.payment?.entity;
      if (payment?.order_id) {
        await Order.updateOne(
          { orderId: payment.order_id, status: { $ne: "paid" } },
          {
            $set: {
              paymentId: payment.id || null,
              status: "failed",
              failureReason:
                payment.error_description || payment.error_reason || "Failed",
              updateSource: "webhook",
            },
          },
        );
      }
    }

    return res.json({ ok: true });
  } catch (err) {
    console.error("webhook error:", err?.message || err);
    return res.status(500).json({ ok: false });
  }
}

export default router;

// import express from "express";
// import crypto from "crypto";
// import Razorpay from "razorpay";
// import Book from "../models/Book.js";
// import Order from "../models/Order.js";

// const router = express.Router();

// function getRazorpayClient() {
//   const key_id = process.env.RAZORPAY_KEY_ID;
//   const key_secret = process.env.RAZORPAY_KEY_SECRET;
//   if (!key_id || !key_secret) {
//     throw new Error("Razorpay keys are missing in environment variables.");
//   }
//   return new Razorpay({ key_id, key_secret });
// }

// router.post("/create-order", async (req, res) => {
//   try {
//     const { bookKey, customerName, customerEmail } = req.body;

//     if (!["age_3_6", "age_7_10"].includes(bookKey)) {
//       return res.status(400).json({ message: "Invalid book category." });
//     }
//     if (!customerName || !customerName.trim()) {
//       return res.status(400).json({ message: "Name is required." });
//     }
//     if (!customerEmail || !customerEmail.includes("@")) {
//       return res.status(400).json({ message: "Valid email is required." });
//     }

//     const book = await Book.findOne({ bookKey }).lean();
//     // const amountInr = book ? book.priceInr : 99;
//     const amountInr = book ? book.priceInr : 1;
//     const razorpay = getRazorpayClient();

//     const rzOrder = await razorpay.orders.create({
//       amount: amountInr * 100,
//       currency: "INR",
//       receipt: `sonu_${Date.now()}`,
//       notes: { bookKey, customerEmail: customerEmail.trim().toLowerCase() },
//     });

//     await Order.create({
//       orderId: rzOrder.id,
//       bookKey,
//       amountInr,
//       customerName: customerName.trim(),
//       customerEmail: customerEmail.trim().toLowerCase(),
//       status: "created",
//     });

//     res.json({
//       keyId: process.env.RAZORPAY_KEY_ID,
//       orderId: rzOrder.id,
//       amount: rzOrder.amount,
//       currency: rzOrder.currency,
//       bookTitle: book ? book.title : `Sonu eBook (${bookKey})`,
//     });
//   } catch (err) {
//     console.error("create-order error:", err);
//     res.status(500).json({ message: "Could not create Razorpay order." });
//   }
// });

// router.post("/verify-payment", async (req, res) => {
//   try {
//     const { orderId, paymentId, signature } = req.body;
//     if (!orderId || !paymentId || !signature) {
//       return res
//         .status(400)
//         .json({ message: "Missing payment verification fields." });
//     }

//     const expectedSignature = crypto
//       .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
//       .update(`${orderId}|${paymentId}`)
//       .digest("hex");

//     const isValid = crypto.timingSafeEqual(
//       Buffer.from(expectedSignature, "utf8"),
//       Buffer.from(signature, "utf8"),
//     );

//     if (!isValid) {
//       await Order.updateOne({ orderId }, { $set: { status: "failed" } });
//       return res
//         .status(400)
//         .json({ message: "Payment signature verification failed." });
//     }

//     const order = await Order.findOneAndUpdate(
//       { orderId },
//       {
//         $set: {
//           paymentId,
//           signature,
//           status: "paid",
//           paidAt: new Date(),
//         },
//       },
//       { new: true },
//     );

//     if (!order) {
//       return res.status(404).json({ message: "Order not found." });
//     }

//     res.json({
//       verified: true,
//       orderId: order.orderId,
//       paymentId: order.paymentId,
//       bookKey: order.bookKey,
//       customerEmail: order.customerEmail,
//     });
//   } catch (err) {
//     console.error("verify-payment error:", err);
//     res.status(500).json({ message: "Payment verification failed." });
//   }
// });

// export default router;
