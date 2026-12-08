import {
  adminEmail,
  factoryClient,
  fields,
  project,
  root,
} from "./bottling-cloud.mjs";
const identity = await factoryClient("identitytoolkit");
const response = await identity.post(
  `projects/${project}/accounts:lookup`,
  { email: [adminEmail] },
  { skipLog: { resBody: true } },
);
const account = response.body.users?.find(
  (user) =>
    user.email?.toLowerCase() === adminEmail &&
    user.emailVerified === true &&
    !user.disabled &&
    user.providerUserInfo?.some(
      (provider) =>
        provider.providerId === "google.com" &&
        provider.email?.toLowerCase() === adminEmail,
    ),
);
if (!account) {
  console.log("WAITING_FOR_INITIAL_GOOGLE_LOGIN");
  process.exit(2);
}
const db = await factoryClient("firestore");
const user = root + "/users/" + account.localId;
const admin = root + "/accessControl/admins";
const lock = root + "/inspectionControl/uniqueness";
const documents = (
  await db.post(
    root + ":batchGet",
    { documents: [user, admin, lock] },
    { skipLog: { resBody: true } },
  )
).body;
const found = (name) =>
  documents.find((result) => result.found?.name === name)?.found;
const profile = found(user);
if (found(admin) || profile?.fields?.admin?.booleanValue) {
  if (
    profile?.fields?.admin?.booleanValue &&
    found(admin) &&
    found(lock)?.fields?.state?.stringValue === "ready"
  ) {
    console.log(account.localId);
    process.exit(0);
  }
  throw Error("Existing access control requires review. No roles changed.");
}
if (
  profile &&
  (profile.fields.email?.stringValue !== adminEmail ||
    profile.fields.approvalStatus?.stringValue !== "pending" ||
    (profile.fields.roles?.arrayValue?.values?.length ?? 0) !== 0)
)
  throw Error("Existing profile is unexpected. No roles changed.");
const create = (name, data) => ({
  update: { name, fields: fields(data) },
  currentDocument: { exists: false },
});
const writes = [
  {
    update: {
      name: user,
      fields: fields({
        name: account.displayName || "ผู้ดูแลหน่วยบรรจุสุรา",
        email: adminEmail,
        active: true,
        admin: true,
        approvalStatus: "approved",
        roles: [],
        department: "หน่วยบรรจุสุรา",
        machineIds: [],
        updatedBy: account.localId,
      }),
    },
    ...(profile
      ? {
          updateMask: {
            fieldPaths: [
              "name",
              "email",
              "active",
              "admin",
              "approvalStatus",
              "roles",
              "department",
              "machineIds",
              "updatedBy",
            ],
          },
        }
      : {}),
    updateTransforms: [
      ...(profile
        ? []
        : [{ fieldPath: "createdAt", setToServerValue: "REQUEST_TIME" }]),
      { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
    ],
    currentDocument: profile
      ? { updateTime: profile.updateTime }
      : { exists: false },
  },
  create(admin, { count: 1 }),
];
if (!found(lock)) writes.push(create(lock, { state: "ready" }));
else if (found(lock).fields?.state?.stringValue !== "ready")
  throw Error("Run uniqueness migration first");
await db.post(
  root + ":commit",
  { writes },
  { skipLog: { body: true, resBody: true } },
);
console.log(account.localId);
