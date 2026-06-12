const express = require("express");
const router = express.Router();

const authenticate = require("../middlewares/authenticate");
const { fcmTokenController, deleteFcmTokenController } = require("../controllers/fcmToken");
const { fcmTokenValidator } = require("../middlewares/validators/fcmToken");

router.post("/", authenticate, fcmTokenValidator, fcmTokenController);
router.delete("/", authenticate, fcmTokenValidator, deleteFcmTokenController);

module.exports = router;
