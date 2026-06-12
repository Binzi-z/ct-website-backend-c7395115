/**
 * Outcome of a save/delete operation on an FCM (device) token.
 *
 * A device token must belong to exactly one user at a time. These statuses let
 * the controller (and the frontend) tell apart the different ways a request can
 * resolve instead of conflating "no change" with an error.
 */
const FCM_TOKEN_STATUS = {
  // Save: token was newly bound to the current user (no previous owner).
  CREATED: "CREATED",
  // Save: token previously belonged to other user(s) and was moved to the current user.
  REASSIGNED: "REASSIGNED",
  // Save: token already belonged to the current user, nothing changed.
  UNCHANGED: "UNCHANGED",
  // Delete: token was removed from the current user.
  REMOVED: "REMOVED",
  // Delete: token was not owned by the current user, so nothing was removed (idempotent no-op).
  NOT_FOUND: "NOT_FOUND",
} as const;

const FCM_TOKEN_RESPONSE_MESSAGES = {
  [FCM_TOKEN_STATUS.CREATED]: "Device registered successfully",
  [FCM_TOKEN_STATUS.REASSIGNED]: "Device registered to current user",
  [FCM_TOKEN_STATUS.UNCHANGED]: "Device already registered to current user",
  [FCM_TOKEN_STATUS.REMOVED]: "Device unregistered successfully",
  [FCM_TOKEN_STATUS.NOT_FOUND]: "Device was not registered to current user",
};

module.exports = {
  FCM_TOKEN_STATUS,
  FCM_TOKEN_RESPONSE_MESSAGES,
};
