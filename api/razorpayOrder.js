
import Razorpay from "razorpay";
import { getPaymentConfig } from "../lib/paymentConfig.js";

import {
  getApps,
  initializeApp,
  cert
} from "firebase-admin/app";

import { getAuth } from "firebase-admin/auth";

import {
  getFirestore,
  Timestamp
} from "firebase-admin/firestore";

function getFirebaseAdmin() {
  if (!getApps().length) {
    initializeApp({
      credential: cert({
        projectId: process.env.RAZORPAY_FIREBASE_PROJECT_ID,
        clientEmail: process.env.RAZORPAY_FIREBASE_CLIENT_EMAIL,
        privateKey: process.env.RAZORPAY_FIREBASE_PRIVATE_KEY?.replace(/\\n/g, "\n")
      })
    });
  }

  return {
    auth: getAuth(),
    db: getFirestore()
  };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({
      success: false,
      error: "Method not allowed"
    });
  }

  try {
    const body = req.body || {};
    const toolId = body.toolId;

    if (!toolId || !body.firebase_id_token) {
      return res.status(401).json({
        success: false,
        error: "Authentication required"
      });
    }

    const { auth, db } = getFirebaseAdmin();

    const decodedToken = await auth.verifyIdToken(
      body.firebase_id_token
    );

    const email = (decodedToken.email || "").toLowerCase();

    if (!decodedToken.email_verified) {
      return res.status(403).json({
        success: false,
        error: "Please use a verified email address"
      });
    }

    const config = await getPaymentConfig(toolId);

    // Permanent free access for the specified account
    if (email === "harishjaiswal28199@gmail.com") {
      const expiresAt = Timestamp.fromDate(
        new Date("9999-12-31T23:59:59.999Z")
      );

      await db.collection("paid_access")
        .doc(`${decodedToken.uid}_${config.toolId}`)
        .set({
          uid: decodedToken.uid,
          email,
          tool: config.toolId,
          paymentId: "FREE_ACCESS",
          orderId: "FREE_ACCESS",
          amount: 0,
          currency: config.currency || "INR",
          paidAt: Timestamp.now(),
          expiresAt,
          accessType: "permanent_free"
        });

      return res.status(200).json({
        success: true,
        freeAccess: true
      });
    }

    if (
      !config.paymentRequired ||
      !config.amountPaise ||
      config.amountPaise <= 0 ||
      config.accessDurationDays <= 0
    ) {
      return res.status(400).json({
        success: false,
        error: "Payment is not configured for this tool"
      });
    }

    const razorpay = new Razorpay({
      key_id: process.env.RAZORPAY_KEY_ID,
      key_secret: process.env.RAZORPAY_KEY_SECRET
    });

    const order = await razorpay.orders.create({
      amount: config.amountPaise,
      currency: config.currency,
      receipt: "careerai_" + Date.now(),
      notes: {
  tool_id: config.toolId,
  access_duration_days: String(
    config.accessDurationDays
  ),
  resource_name: body.resourceName || "",
  resource_link: body.resourceLink || ""
}
    });

    return res.status(200).json({
      success: true,
      order,
      config
    });

  } catch (error) {
    console.error("RAZORPAY ORDER ERROR:", error);

    return res.status(500).json({
      success: false,
      error: "Unable to create payment order"
    });
  }
}
