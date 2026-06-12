const admin = require("firebase-admin");
const firestore = require("../utils/firestore");
const { FCM_TOKEN_STATUS } = require("../constants/fcmToken");

const fcmTokenModel = firestore.collection("fcmToken");
const { FieldValue } = admin.firestore;

/**
 * Binds an FCM (device) token to a single user.
 *
 * The same device token must never live under more than one user, otherwise
 * notifications "leak" across accounts when a device is reused. This runs inside
 * a transaction so it can atomically:
 *   1. strip the token from every other user that currently holds it, and
 *   2. attach it to the requesting user (creating the user's doc if needed).
 *
 * The transaction also fixes the concurrent two-tab problem: the previous
 * read-modify-write of the whole `fcmTokens` array could lose an update when two
 * requests overlapped. Using a transaction + arrayUnion/arrayRemove makes each
 * operation atomic.
 *
 * @param {Object} params
 * @param {string} params.userId - Owner the token should be bound to.
 * @param {string} params.fcmToken - The device token.
 * @returns {Promise<{id: string, status: string}>} doc id of the owner and the
 *   resulting {@link FCM_TOKEN_STATUS} (CREATED | REASSIGNED | UNCHANGED).
 */
const saveFcmToken = async ({ userId, fcmToken }) => {
  try {
    return await firestore.runTransaction(async (transaction) => {
      // All reads must happen before any write inside a Firestore transaction.
      const ownersSnapshot = await transaction.get(
        fcmTokenModel.where("fcmTokens", "array-contains", fcmToken)
      );
      const userSnapshot = await transaction.get(
        fcmTokenModel.where("userId", "==", userId).limit(1)
      );

      const userDoc = userSnapshot.empty ? null : userSnapshot.docs[0];
      const userHasToken = !!userDoc && (userDoc.data().fcmTokens || []).includes(fcmToken);

      // Every other user currently holding this token loses it.
      const otherOwnerDocs = ownersSnapshot.docs.filter((doc) => doc.data().userId !== userId);
      otherOwnerDocs.forEach((doc) => {
        transaction.update(doc.ref, { fcmTokens: FieldValue.arrayRemove(fcmToken) });
      });

      let status;
      if (otherOwnerDocs.length > 0) {
        status = FCM_TOKEN_STATUS.REASSIGNED;
      } else if (!userHasToken) {
        status = FCM_TOKEN_STATUS.CREATED;
      } else {
        status = FCM_TOKEN_STATUS.UNCHANGED;
      }

      let docId;
      if (userDoc) {
        docId = userDoc.id;
        if (!userHasToken) {
          transaction.update(userDoc.ref, { fcmTokens: FieldValue.arrayUnion(fcmToken) });
        }
      } else {
        // Key new docs by userId so two concurrent first-time registrations
        // collide on the same document (one transaction retries and appends)
        // instead of silently creating two separate docs for the same user.
        const newDocRef = fcmTokenModel.doc(userId);
        docId = userId;
        transaction.set(newDocRef, { userId, fcmTokens: [fcmToken] });
      }

      return { id: docId, status };
    });
  } catch (err) {
    logger.error("Error in adding fcm token", err);
    throw err;
  }
};

/**
 * Unbinds an FCM (device) token from the requesting user.
 *
 * This is intentionally scoped to the requesting user's own document only and
 * only removes the token if that user still owns it. That makes the operation
 * idempotent (a duplicate delete is a no-op) and, critically, prevents a stale
 * logout/refresh from deleting a token that has since been reassigned to a new
 * user on the same device.
 *
 * @param {Object} params
 * @param {string} params.userId - User requesting the removal.
 * @param {string} params.fcmToken - The device token.
 * @returns {Promise<{id?: string, status: string}>} the resulting
 *   {@link FCM_TOKEN_STATUS} (REMOVED | NOT_FOUND).
 */
const deleteFcmToken = async ({ userId, fcmToken }) => {
  try {
    return await firestore.runTransaction(async (transaction) => {
      const userSnapshot = await transaction.get(
        fcmTokenModel.where("userId", "==", userId).limit(1)
      );

      if (userSnapshot.empty) {
        return { status: FCM_TOKEN_STATUS.NOT_FOUND };
      }

      const userDoc = userSnapshot.docs[0];
      const tokens = userDoc.data().fcmTokens || [];

      if (!tokens.includes(fcmToken)) {
        // The token is not (or no longer) owned by this user. Do not touch any
        // other user's document.
        return { id: userDoc.id, status: FCM_TOKEN_STATUS.NOT_FOUND };
      }

      transaction.update(userDoc.ref, { fcmTokens: FieldValue.arrayRemove(fcmToken) });
      return { id: userDoc.id, status: FCM_TOKEN_STATUS.REMOVED };
    });
  } catch (err) {
    logger.error("Error in deleting fcm token", err);
    throw err;
  }
};

module.exports = { saveFcmToken, deleteFcmToken };
