const chai = require("chai");
const expect = chai.expect;
const firestore = require("../../../utils/firestore");
const { saveFcmToken, deleteFcmToken } = require("../../../models/fcmToken");
const { FCM_TOKEN_STATUS } = require("../../../constants/fcmToken");
const cleanDb = require("../../utils/cleanDb");
const fcmTokenModel = firestore.collection("fcmToken");

const getTokensForUser = async (userId) => {
  const snapshot = await fcmTokenModel.where("userId", "==", userId).get();
  if (snapshot.empty) return [];
  return snapshot.docs.flatMap((doc) => doc.data().fcmTokens || []);
};

const getOwnersOfToken = async (fcmToken) => {
  const snapshot = await fcmTokenModel.where("fcmTokens", "array-contains", fcmToken).get();
  return snapshot.docs.map((doc) => doc.data().userId);
};

describe("FCM token", function () {
  describe("Save FCM Token", function () {
    afterEach(async function () {
      await cleanDb();
    });

    it("it should save FCM token", async function () {
      const fcmTokenData = { userId: "jkkshdsjkh", fcmToken: "iedsijdsdj" };
      await saveFcmToken(fcmTokenData);
      const queryResponse = await fcmTokenModel.where("userId", "==", fcmTokenData.userId).get();
      expect(queryResponse.docs[0].data().fcmTokens).includes(fcmTokenData.fcmToken);
    });

    it("it should store another FCM token in same user-id", async function () {
      const fcmTokenData1 = { userId: "jkkshdsjkh", fcmToken: "sdjagkjsd" };
      const fcmTokenData2 = { userId: "jkkshdsjkh", fcmToken: "sdsnkj" };

      await saveFcmToken(fcmTokenData1);
      await saveFcmToken(fcmTokenData2);

      const queryResponse = await fcmTokenModel.where("userId", "==", fcmTokenData1.userId).get();
      expect(queryResponse.docs[0].data().fcmTokens.length).equals(2);
    });

    it("returns CREATED when binding a brand new device token", async function () {
      const result = await saveFcmToken({ userId: "userA", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.CREATED);
      expect(await getTokensForUser("userA")).to.include("device-1");
    });

    it("returns UNCHANGED and does not duplicate when the same user re-registers the same device", async function () {
      await saveFcmToken({ userId: "userA", fcmToken: "device-1" });
      const result = await saveFcmToken({ userId: "userA", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.UNCHANGED);
      const tokens = await getTokensForUser("userA");
      expect(tokens.filter((token) => token === "device-1")).to.have.length(1);
    });
  });

  describe("Single owner across users", function () {
    afterEach(async function () {
      await cleanDb();
    });

    it("reassigns the device to the new user and removes it from the previous owner", async function () {
      await saveFcmToken({ userId: "userA", fcmToken: "device-1" });
      const result = await saveFcmToken({ userId: "userB", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.REASSIGNED);
      expect(await getTokensForUser("userA")).to.not.include("device-1");
      expect(await getTokensForUser("userB")).to.include("device-1");
      // The device must map to exactly one user.
      expect(await getOwnersOfToken("device-1")).to.deep.equal(["userB"]);
    });
  });

  describe("Concurrent save", function () {
    afterEach(async function () {
      await cleanDb();
    });

    it("keeps both tokens when a user registers two devices at the same time", async function () {
      await Promise.all([
        saveFcmToken({ userId: "userA", fcmToken: "device-1" }),
        saveFcmToken({ userId: "userA", fcmToken: "device-2" }),
      ]);

      const snapshot = await fcmTokenModel.where("userId", "==", "userA").get();
      // No lost update and no duplicate document for the same user.
      expect(snapshot.size).to.equal(1);
      expect(snapshot.docs[0].data().fcmTokens).to.have.members(["device-1", "device-2"]);
    });

    it("leaves the device with exactly one owner when two users grab it at the same time", async function () {
      await saveFcmToken({ userId: "owner0", fcmToken: "device-x" });

      await Promise.all([
        saveFcmToken({ userId: "userA", fcmToken: "device-x" }),
        saveFcmToken({ userId: "userB", fcmToken: "device-x" }),
      ]);

      const owners = await getOwnersOfToken("device-x");
      expect(owners).to.have.length(1);
      expect(["userA", "userB"]).to.include(owners[0]);
    });
  });

  describe("Delete FCM Token", function () {
    afterEach(async function () {
      await cleanDb();
    });

    it("removes the token from the requesting user", async function () {
      await saveFcmToken({ userId: "userA", fcmToken: "device-1" });
      const result = await deleteFcmToken({ userId: "userA", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.REMOVED);
      expect(await getTokensForUser("userA")).to.not.include("device-1");
    });

    it("is a no-op when the token was already removed (duplicate delete)", async function () {
      await saveFcmToken({ userId: "userA", fcmToken: "device-1" });
      await deleteFcmToken({ userId: "userA", fcmToken: "device-1" });
      const result = await deleteFcmToken({ userId: "userA", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.NOT_FOUND);
    });

    it("is a no-op for a user that has no registered devices", async function () {
      const result = await deleteFcmToken({ userId: "ghost", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.NOT_FOUND);
    });

    it("does not remove the token from the new owner after an account switch", async function () {
      await saveFcmToken({ userId: "userA", fcmToken: "device-1" });
      // userB takes over the device, which strips it from userA.
      await saveFcmToken({ userId: "userB", fcmToken: "device-1" });

      // userA's delayed logout tries to unbind the device it no longer owns.
      const result = await deleteFcmToken({ userId: "userA", fcmToken: "device-1" });

      expect(result.status).to.equal(FCM_TOKEN_STATUS.NOT_FOUND);
      expect(await getTokensForUser("userB")).to.include("device-1");
    });
  });
});
