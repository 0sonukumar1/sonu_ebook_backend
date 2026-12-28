import "dotenv/config";
import express from "express";
import cors from "cors";
import connectDB from "./config/db.js";
import booksRouter, { ensureDefaultBooks } from "./routes/books.js";
import paymentRouter from "./routes/payment.js";
import downloadRouter from "./routes/download.js";
import adminRouter from "./routes/admin.js";

const app = express();
const PORT = process.env.PORT || 5000;

const keyId = process.env.RAZORPAY_KEY_ID || "";
const mode = keyId.startsWith("rzp_live_")
  ? "LIVE"
  : keyId.startsWith("rzp_test_")
    ? "TEST"
    : "UNKNOWN";
console.log("Razorpay mode:", mode);

const envOrigins = (process.env.FRONTEND_URL || "")
  .split(",")
  .map((s) => s.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const defaultOrigins = [
  "https://sonuebook.netlify.app",
  "http://localhost:5500",
  "http://127.0.0.1:5500",
];

const allowedOrigins = new Set([...defaultOrigins, ...envOrigins]);

const corsOptions = {
  origin(origin, callback) {
    if (!origin) return callback(null, true);

    const normalized = origin.replace(/\/+$/, "");
    if (allowedOrigins.has(normalized)) {
      return callback(null, true);
    }

    console.warn("Blocked CORS origin:", origin);
    return callback(null, false);
  },
  methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowedHeaders: ["Content-Type", "Authorization"],
  optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options("*", cors(corsOptions));

app.use(express.json());

app.get("/", (req, res) => {
  res.json({ service: "sonu_ebook_backend", health: "/health" });
});

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: "sonu_ebook_backend" });
});

app.use("/api/books", booksRouter);
app.use("/api", paymentRouter);
app.use("/api", downloadRouter);
app.use("/api/admin", adminRouter);

app.use((err, req, res, next) => {
  console.error("Request error:", err.message);
  res
    .status(err.status || 400)
    .json({ message: err.message || "Request error." });
});

async function start() {
  await connectDB();
  await ensureDefaultBooks();
  app.listen(PORT, () => {
    console.log(`sonu_ebook_backend running on port http://localhost:${PORT}`);
  });
}

start().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});

//////////////////////////////////////////////////
// import "dotenv/config";
// import express from "express";
// import cors from "cors";
// import connectDB from "./config/db.js";
// import booksRouter, { ensureDefaultBooks } from "./routes/books.js";
// import paymentRouter, { razorpayWebhookHandler } from "./routes/payment.js";
// import downloadRouter from "./routes/download.js";
// import adminRouter from "./routes/admin.js";

// const app = express();
// const PORT = process.env.PORT || 5000;

// const keyId = process.env.RAZORPAY_KEY_ID || "";
// const mode = keyId.startsWith("rzp_live_")
//   ? "LIVE"
//   : keyId.startsWith("rzp_test_")
//     ? "TEST"
//     : "UNKNOWN";
// console.log("Razorpay mode:", mode);

// const allowedOrigins = (process.env.FRONTEND_URL || "")
//   .split(",")
//   .map((s) => s.trim())
//   .filter(Boolean);

// app.use(
//   cors({
//     origin(origin, callback) {
//       if (
//         !origin ||
//         allowedOrigins.length === 0 ||
//         allowedOrigins.includes(origin)
//       ) {
//         return callback(null, true);
//       }
//       return callback(new Error("Not allowed by CORS"));
//     },
//   }),
// );

// // Razorpay Webhook को हमेशा express.json() से पहले raw body के साथ रखें
// app.post(
//   "/api/webhooks/razorpay",
//   express.raw({ type: "application/json" }),
//   razorpayWebhookHandler,
// );

// app.use(express.json());

// app.get("/", (req, res) => {
//   res.json({ service: "sonu_ebook_backend", health: "/health" });
// });
// app.get("/health", (req, res) => {
//   res.json({ status: "ok", service: "sonu_ebook_backend" });
// });

// app.use("/api/books", booksRouter);
// app.use("/api/payment", paymentRouter);
// app.use("/api/download", downloadRouter);
// app.use("/api/admin", adminRouter);

// app.use((err, req, res, next) => {
//   console.error("Unhandled error:", err.message);
//   const status = err.message === "Not allowed by CORS" ? 403 : 500;
//   res.status(status).json({ message: err.message || "Request error." });
// });

// async function start() {
//   await connectDB();
//   await ensureDefaultBooks();
//   app.listen(PORT, "0.0.0.0", () => {
//     console.log(`sonu_ebook_backend running on port http://localhost:${PORT}`);
//   });
// }

// start().catch((err) => {
//   console.error("Failed to start server:", err);
//   process.exit(1);
// });
/////////////////////////////////////
// import "dotenv/config";
// import express from "express";
// import cors from "cors";
// import connectDB from "./config/db.js";
// import booksRouter, { ensureDefaultBooks } from "./routes/books.js";
// import paymentRouter from "./routes/payment.js";
// import downloadRouter from "./routes/download.js";
// import adminRouter from "./routes/admin.js";

// const app = express();
// const PORT = process.env.PORT || 5000;
// //
// const keyId = process.env.RAZORPAY_KEY_ID || "";
// const mode = keyId.startsWith("rzp_live_")
//   ? "LIVE"
//   : keyId.startsWith("rzp_test_")
//     ? "TEST"
//     : "UNKNOWN";
// console.log("Razorpay mode:", mode);
// //
// const allowedOrigins = (process.env.FRONTEND_URL || "")
//   .split(",")
//   .map((s) => s.trim())
//   .filter(Boolean);

// app.use(
//   cors({
//     origin(origin, callback) {
//       if (
//         !origin ||
//         allowedOrigins.length === 0 ||
//         allowedOrigins.includes(origin)
//       ) {
//         return callback(null, true);
//       }
//       return callback(new Error("Not allowed by CORS"));
//     },
//   }),
// );

// app.use(express.json());
// app.get("/", (req, res) => {
//   res.json({ service: "sonu_ebook_backend", health: "/health" });
// });
// app.get("/health", (req, res) => {
//   res.json({ status: "ok", service: "sonu_ebook_backend" });
// });

// app.use("/api/books", booksRouter);
// app.use("/api", paymentRouter);
// app.use("/api", downloadRouter);
// app.use("/api/admin", adminRouter);

// app.use((err, req, res, next) => {
//   console.error("Unhandled error:", err.message);
//   res.status(400).json({ message: err.message || "Request error." });
// });

// async function start() {
//   await connectDB();
//   await ensureDefaultBooks();
//   app.listen(PORT, () => {
//     console.log(`sonu_ebook_backend running on port http://localhost:${PORT}`);
//   });
// }

// start().catch((err) => {
//   console.error("Failed to start server:", err);
//   process.exit(1);
// });
