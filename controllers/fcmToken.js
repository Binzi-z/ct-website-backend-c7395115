const { saveFcmToken, deleteFcmToken } = require("../models/fcmToken");
const { FCM_TOKEN_RESPONSE_MESSAGES } = require("../constants/fcmToken");

/**
 * Registers an FCM (device) token for the authenticated user.
 *
 * Responds with a `data.result` discriminator ({@link FCM_TOKEN_STATUS}) so the
 * frontend can tell apart "newly bound", "moved from another account" and
 * "no change". Re-registering a device the user already owns is a successful
 * no-op, not an error.
 *
 * @param req {Object} - Express request object
 * @param res {Object} - Express response object
 */
const fcmTokenController = async (req, res) => {
  try {
    const { fcmToken } = req.body;
    const { id, status } = await saveFcmToken({ userId: req.userData.id, fcmToken });

    return res.status(200).json({
      status: 200,
      message: FCM_TOKEN_RESPONSE_MESSAGES[status],
      data: { id, result: status },
    });
  } catch (error) {
    logger.error("Error while saving fcm token", error);
    return res.status(500).send("Something went wrong, please contact admin");
  }
};

/**
 * Unregisters an FCM (device) token for the authenticated user.
 *
 * Scoped to the requesting user only, so it is idempotent and cannot remove a
 * token that has since been reassigned to another user on the same device. A
 * removal that finds nothing returns 200 with a NOT_FOUND result.
 *
 * @param req {Object} - Express request object
 * @param res {Object} - Express response object
 */
const deleteFcmTokenController = async (req, res) => {
  try {
    const { fcmToken } = req.body;
    const { id, status } = await deleteFcmToken({ userId: req.userData.id, fcmToken });

    return res.status(200).json({
      status: 200,
      message: FCM_TOKEN_RESPONSE_MESSAGES[status],
      data: { id, result: status },
    });
  } catch (error) {
    logger.error("Error while deleting fcm token", error);
    return res.status(500).send("Something went wrong, please contact admin");
  }
};

module.exports = {
  fcmTokenController,
  deleteFcmTokenController,
};
