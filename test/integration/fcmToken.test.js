const chai = require("chai");
const { expect } = chai;
const app = require("../../server");
const cleanDb = require("../utils/cleanDb");
const addUser = require("../utils/addUser");
const userData = require("../fixtures/user/user")();
const { getFcmTokenFromUserId } = require("../../services/getFcmTokenFromUserId");

const userData0 = userData[0];
const userData1 = userData[1];
const authService = require("../../services/authService");

const cookieName = config.get("userToken.cookieName");

describe("Fcm Token Test", function () {
  let userId0, userIdToken0, userId1, userIdToken1;

  beforeEach(async function () {
    userId0 = await addUser(userData0);
    userIdToken0 = authService.generateAuthToken({ userId: userId0 });
    userId1 = await addUser(userData1);
    userIdToken1 = authService.generateAuthToken({ userId: userId1 });
  });

  afterEach(async function () {
    await cleanDb();
  });

  describe("POST call to save the fcm", function () {
    it("should save the fcm token", async function () {
      const fcmTokenData = { fcmToken: "iedsijdsdj" };

      const response = await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({
          ...fcmTokenData,
        });

      expect(response).to.have.status(200);
      expect(response.body.message).equals("Device registered successfully");
      expect(response.body.data.result).equals("CREATED");
    });

    it("should be idempotent when the same user re-registers the same device", async function () {
      const fcmTokenData = { fcmToken: "iedsijdsdj" };
      await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({
          ...fcmTokenData,
        });

      const response = await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({
          ...fcmTokenData,
        });

      expect(response).to.have.status(200);
      expect(response.body.data.result).equals("UNCHANGED");
    });

    it("should move the device token to the new user on account switch", async function () {
      const fcmTokenData = { fcmToken: "shared-device" };

      // user0 registers the device.
      await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({ ...fcmTokenData });

      // user1 logs in on the same device and registers.
      const response = await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken1}`)
        .send({ ...fcmTokenData });

      expect(response).to.have.status(200);
      expect(response.body.data.result).equals("REASSIGNED");

      // The device must no longer be reachable for user0, only user1.
      expect(await getFcmTokenFromUserId(userId0)).to.not.include("shared-device");
      expect(await getFcmTokenFromUserId(userId1)).to.include("shared-device");
    });

    it("should have fcm token", async function () {
      const fcmTokenData = {};
      const response = await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({
          ...fcmTokenData,
        });
      expect(response).to.have.status(400);
      expect(response.body.message).equals('"fcmToken" is required');
    });

    it("should have user token", async function () {
      const fcmTokenData = { fcmToken: "iedsijdsdj" };

      const response = await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .send({
          ...fcmTokenData,
        });

      expect(response).to.have.status(401);
      expect(response.body.message).equals("Unauthenticated User");
    });

    it("should have user token and fcm token", async function () {
      const fcmTokenData = {};

      const response = await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .send({
          ...fcmTokenData,
        });
      expect(response).to.have.status(401);
      expect(response.body.message).equals("Unauthenticated User");
    });
  });

  describe("DELETE call to remove the fcm", function () {
    it("should unregister the device for the current user", async function () {
      const fcmTokenData = { fcmToken: "iedsijdsdj" };
      await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({ ...fcmTokenData });

      const response = await chai
        .request(app)
        .delete("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({ ...fcmTokenData });

      expect(response).to.have.status(200);
      expect(response.body.data.result).equals("REMOVED");
      expect(await getFcmTokenFromUserId(userId0)).to.not.include("iedsijdsdj");
    });

    it("should be a no-op when deleting a token the user does not have", async function () {
      const response = await chai
        .request(app)
        .delete("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({ fcmToken: "never-registered" });

      expect(response).to.have.status(200);
      expect(response.body.data.result).equals("NOT_FOUND");
    });

    it("should not remove the token from the new owner when the old user logs out late", async function () {
      const fcmTokenData = { fcmToken: "shared-device" };

      // user0 registers, then user1 takes over the same device.
      await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({ ...fcmTokenData });
      await chai
        .request(app)
        .post("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken1}`)
        .send({ ...fcmTokenData });

      // user0's delayed logout must not remove the device from user1.
      const response = await chai
        .request(app)
        .delete("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({ ...fcmTokenData });

      expect(response).to.have.status(200);
      expect(response.body.data.result).equals("NOT_FOUND");
      expect(await getFcmTokenFromUserId(userId1)).to.include("shared-device");
    });

    it("should require a user token", async function () {
      const response = await chai
        .request(app)
        .delete("/v1/fcm-tokens")
        .send({ fcmToken: "iedsijdsdj" });

      expect(response).to.have.status(401);
      expect(response.body.message).equals("Unauthenticated User");
    });

    it("should require an fcm token", async function () {
      const response = await chai
        .request(app)
        .delete("/v1/fcm-tokens")
        .set("cookie", `${cookieName}=${userIdToken0}`)
        .send({});

      expect(response).to.have.status(400);
      expect(response.body.message).equals('"fcmToken" is required');
    });
  });
});
