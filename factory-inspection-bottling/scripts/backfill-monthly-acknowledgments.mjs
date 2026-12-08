import assert from "node:assert/strict";
import { factoryClient, fields, project, root } from "./bottling-cloud.mjs";

const apply = process.argv.includes("--apply");
if (apply && process.env.FIREBASE_PROJECT_ID !== project)
  throw Error(
    "Set FIREBASE_PROJECT_ID to the bottling project before applying",
  );

const db = await factoryClient("firestore");
const quiet = () => ({ skipLog: { body: true, resBody: true } });
const guard = root + "/inspectionControl/monthlyAcknowledgment";
const reviewedStatuses = new Set(["Reviewed", "Acknowledged", "Completed"]);
const pendingStatuses = new Set(["Submitted", "Returned"]);

async function scan(collectionId, selected) {
  const documents = [];
  let cursor;
  do {
    const response = await db.post(
      root + ":runQuery",
      {
        structuredQuery: {
          from: [{ collectionId }],
          ...(selected
            ? {
                select: {
                  fields: selected.map((fieldPath) => ({ fieldPath })),
                },
              }
            : {}),
          orderBy: [{ field: { fieldPath: "__name__" } }],
          limit: 200,
          ...(cursor
            ? {
                startAt: {
                  values: [{ referenceValue: cursor }],
                  before: false,
                },
              }
            : {}),
        },
      },
      quiet(),
    );
    const rows = response.body.flatMap((row) =>
      row.document ? [row.document] : [],
    );
    documents.push(...rows);
    cursor = rows.length === 200 ? rows.at(-1).name : undefined;
  } while (cursor);
  return documents;
}

function plan(inspections) {
  const indexes = new Map();
  const uniqueness = new Set();
  for (const row of inspections) {
    const value = (key) => row.fields[key]?.stringValue;
    const status = value("status");
    if (
      value("inspectionKind") === "reinspection" ||
      (!pendingStatuses.has(status) && !reviewedStatuses.has(status))
    )
      continue;
    const date = value("date");
    const templateVersionId = value("templateVersionId");
    const machineId = value("machineId");
    assert(
      /^20\d\d-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(date) &&
        machineId &&
        templateVersionId,
      "Found an inspection with incomplete monthly identity",
    );
    const month = date.slice(0, 7);
    const id = templateVersionId + "__" + month;
    const dayKey = templateVersionId + "__" + date;
    assert(!uniqueness.has(dayKey), "Duplicate inspection date in " + id);
    uniqueness.add(dayKey);
    if (!indexes.has(id))
      indexes.set(id, {
        machineId,
        templateVersionId,
        month,
        pending: [],
        reviewed: {},
        participants: [],
        hasOpenReview: false,
      });
    const index = indexes.get(id);
    assert.equal(index.machineId, machineId);
    if (pendingStatuses.has(status)) index.pending.push(date);
    else {
      const owner = value("ownerUid");
      const reviewer = value("reviewedUid");
      const revision = Number(row.fields.revision?.integerValue);
      assert(
        owner && reviewer && Number.isSafeInteger(revision),
        "Reviewed inspection is missing its audit identity in " + id,
      );
      index.reviewed[date] = { id: row.name.split("/").at(-1), revision };
      index.participants.push(owner, reviewer);
      index.hasOpenReview ||= status === "Reviewed";
    }
  }
  for (const index of indexes.values()) {
    index.pending.sort();
    index.participants = [...new Set(index.participants)].sort();
  }
  return indexes;
}

const inspectionFields = [
  "inspectionKind",
  "templateVersionId",
  "machineId",
  "date",
  "status",
  "revision",
  "ownerUid",
  "reviewedUid",
];
let indexes = plan(await scan("inspections", inspectionFields));
const report = () => {
  const summaries = [...indexes.values()];
  console.log(
    JSON.stringify({
      project,
      monthlyForms: summaries.length,
      reviewed: summaries.reduce(
        (sum, month) => sum + Object.keys(month.reviewed).length,
        0,
      ),
      pending: summaries.reduce((sum, month) => sum + month.pending.length, 0),
    }),
  );
};
report();
if (!apply) process.exit(0);

const response = await db.get(guard, { ...quiet(), resolveOnHTTPError: true });
assert([200, 404].includes(response.status), "Cannot read migration state");
const current = response.body.fields?.state?.stringValue;
if (current === "ready") {
  console.log("Monthly acknowledgment is already enabled.");
  process.exit(0);
}
assert(
  !current || current === "off",
  "An existing monthly migration must be resolved before running again",
);
const replace = (name, data, condition) => ({
  update: { name, fields: fields(data) },
  updateTransforms: [
    { fieldPath: "updatedAt", setToServerValue: "REQUEST_TIME" },
  ],
  ...(condition ? { currentDocument: condition } : {}),
});
function decoded(value) {
  if ("stringValue" in value) return value.stringValue;
  if ("booleanValue" in value) return value.booleanValue;
  if ("integerValue" in value) return Number(value.integerValue);
  if ("arrayValue" in value)
    return (value.arrayValue.values ?? []).map(decoded);
  if ("mapValue" in value)
    return Object.fromEntries(
      Object.entries(value.mapValue.fields ?? {}).map(([key, member]) => [
        key,
        decoded(member),
      ]),
    );
  throw Error("Unexpected value in monthly index verification");
}
const decodeFields = (data) => decoded({ mapValue: { fields: data } });
const commit = (writes) => db.post(root + ":commit", { writes }, quiet());
const lock = await commit([
  replace(
    guard,
    { state: "migrating" },
    response.status === 404
      ? { exists: false }
      : { updateTime: response.body.updateTime },
  ),
]);
const lockedAt = lock.body.writeResults[0].updateTime;
try {
  indexes = plan(await scan("inspections", inspectionFields));
  assert.equal(
    (await scan("monthlyAcknowledgments", ["monthlyId"])).length,
    0,
    "Signed monthly reports already exist",
  );
  const previous = await scan("monthlyInspectionIndex", ["templateVersionId"]);
  assert(
    previous.every((row) => indexes.has(row.name.split("/").at(-1))),
    "Unexpected monthly index entries need review",
  );
  const expected = [...indexes].map(([id, data]) =>
    replace(root + "/monthlyInspectionIndex/" + id, data),
  );
  for (let offset = 0; offset < expected.length; offset += 200)
    await commit(expected.slice(offset, offset + 200));
  const saved = new Map(
    (await scan("monthlyInspectionIndex")).map((row) => [row.name, row.fields]),
  );
  assert.equal(saved.size, expected.length);
  for (const { update: doc } of expected) {
    const actual = { ...saved.get(doc.name) };
    delete actual.updatedAt;
    assert.deepEqual(decodeFields(actual), decodeFields(doc.fields));
  }
  await commit([replace(guard, { state: "ready" }, { updateTime: lockedAt })]);
  report();
} catch (error) {
  await commit([replace(guard, { state: "off" }, { updateTime: lockedAt })]);
  throw error;
}
