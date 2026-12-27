import crypto from "crypto";
import Razorpay from "razorpay";

import {
  cert,
  getApps,
  initializeApp
} from "firebase-admin/app";

import {
  getAuth
} from "firebase-admin/auth";

import {
  getFirestore,
  Timestamp
} from "firebase-admin/firestore";

import {
  getPaymentConfig
} from "../lib/paymentConfig.js";


export default async function handler(req, res) {

  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  try {

    const {
      razorpay_order_id,
      razorpay_payment_id,
      razorpay_signature,
      firebase_id_token
    } = req.body || {};

    if (
      !razorpay_order_id ||
      !razorpay_payment_id ||
      !razorpay_signature ||
      !firebase_id_token
    ) {
      return res.status(400).json({
        success: false,
        error: "Missing payment or login details"
      });
    }

    // Firebase Admin

    const firebaseApp =
      getApps().length > 0
        ? getApps()[0]
        : initializeApp({
            credential: cert({
              projectId:
                process.env.RAZORPAY_FIREBASE_PROJECT_ID,

              clientEmail:
                process.env.RAZORPAY_FIREBASE_CLIENT_EMAIL,

              privateKey:
                process.env.RAZORPAY_FIREBASE_PRIVATE_KEY.replace(
                  /\\n/g,
                  "\n"
                )
            })
          });

    const db = getFirestore(firebaseApp);

    // Verify Google/Firebase user

    const decodedToken =
      await getAuth(firebaseApp).verifyIdToken(
        firebase_id_token
      );

    const uid = decodedToken.uid;
    const email = decodedToken.email;

    // Verify Razorpay signature

    const generatedSignature = crypto
      .createHmac(
        "sha256",
        process.env.RAZORPAY_KEY_SECRET
      )
      .update(
        razorpay_order_id + "|" + razorpay_payment_id
      )
      .digest("hex");

    const expectedBuffer =
      Buffer.from(generatedSignature, "hex");

    const receivedBuffer =
      Buffer.from(razorpay_signature, "hex");

    if (
      expectedBuffer.length !== receivedBuffer.length ||
      !crypto.timingSafeEqual(
        expectedBuffer,
        receivedBuffer
      )
    ) {
      return res.status(400).json({
        success: false,
        error: "Invalid payment signature"
      });
    }

    // Fetch Razorpay order

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });

    const order =
      await razorpay.orders.fetch(
        razorpay_order_id
      );

    // Identify the tool from the server-created order

    const toolId = order.notes?.tool_id;

    if (!toolId) {
      return res.status(400).json({
        success: false,
        error: "Tool information missing from order"
      });
    }

    // Read current payment settings from Google Sheet

    const config = await getPaymentConfig(toolId);

    if (
      !config.paymentRequired ||
      config.amountPaise <= 0 ||
      config.accessDurationDays <= 0
    ) {
      return res.status(400).json({
        success: false,
        error: "Payment is not configured for this tool"
      });
    }

    if (
      order.amount !== config.amountPaise ||
      order.currency !== config.currency ||
      order.notes?.access_duration_days !==
        String(config.accessDurationDays)
    ) {
      return res.status(400).json({
        success: false,
        error: "Order does not match current tool settings"
      });
    }

    // Verify the actual Razorpay payment

    const payment =
      await razorpay.payments.fetch(
        razorpay_payment_id
      );

    if (
      payment.order_id !== razorpay_order_id ||
      payment.amount !== config.amountPaise ||
      payment.currency !== config.currency ||
      payment.status !== "captured"
    ) {
      return res.status(400).json({
        success: false,
        error: "Payment is not a valid captured payment"
      });
    }

    // Create paid access

    const accessRef = db
      .collection("paid_access")
      .doc(`${uid}_${toolId}`);

    const existingAccess = await accessRef.get();

    // Prevent the same payment being processed twice

    if (
      existingAccess.exists &&
      existingAccess.data().paymentId ===
        razorpay_payment_id
    ) {
      return res.status(200).json({
        success: true,
        alreadyProcessed: true,
        expiresAt: existingAccess.data().expiresAt
      });
    }

    const expiresAt = Timestamp.fromMillis(
      Date.now() +
      config.accessDurationDays * 24 * 60 * 60 * 1000
    );

    await accessRef.set({
  uid,
  email,
  tool: toolId,

  resourceName:
    order.notes?.resource_name || "Full tool access",

  resourceLink:
    order.notes?.resource_link || "",

  paymentId: razorpay_payment_id,
  orderId: razorpay_order_id,
  amount: config.amountPaise,
  currency: config.currency,
  paidAt: Timestamp.now(),
  expiresAt
});

    return res.status(200).json({
      success: true,
      tool: toolId,
      expiresAt
    });

  } catch (error) {

    console.error(
      "RAZORPAY PAYMENT VERIFICATION ERROR:",
      error
    );

    return res.status(500).json({
      success: false,
      error: "Payment verification failed"
    });

  }

}