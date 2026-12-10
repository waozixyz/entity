import { accountSession } from "./state";

export function accountOrigin(): "created" | "existing" | "pending" {
  const session = accountSession();
  if (session === undefined || session.owner === "") {
    return "pending";
  }
  const accounts = session.store;
  if (accounts === undefined) {
    return "pending";
  }
  const origin = accounts.origin(session.owner);
  return origin === "created"
    ? "created"
    : origin === "existing"
      ? "existing"
      : "pending";
}
