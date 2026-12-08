import auth from "firebase-tools/lib/auth.js";
import { requireAuth } from "firebase-tools/lib/requireAuth.js";
import { Client } from "firebase-tools/lib/apiv2.js";

export const project = "factorycheck-bottling-2570";
export const adminEmail = "machine.inspection.notify@gmail.com";
export async function factoryClient(service) {
  const account = auth
    .getAllAccounts()
    .find((entry) => entry.user.email === adminEmail);
  if (!account)
    throw Error("The authorized factory CLI account is unavailable");
  const options = { project };
  auth.setActiveAccount(options, account);
  await requireAuth(options, true);
  return new Client({
    urlPrefix: "https://" + service + ".googleapis.com",
    apiVersion: "v1",
    auth: true,
  });
}
export const root = "projects/" + project + "/databases/(default)/documents";
export function firestoreValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number" && Number.isFinite(value))
    return Number.isInteger(value)
      ? { integerValue: String(value) }
      : { doubleValue: value };
  if (Array.isArray(value))
    return { arrayValue: { values: value.map(firestoreValue) } };
  if (value && typeof value === "object")
    return { mapValue: { fields: fields(value) } };
  throw new Error("Unsupported Firestore value");
}
export const fields = (value) =>
  Object.fromEntries(
    Object.entries(value)
      .filter(([, data]) => data !== undefined)
      .map(([key, data]) => [key, firestoreValue(data)]),
  );
