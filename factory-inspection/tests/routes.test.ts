import { expect, it } from "vitest";
import { matchRoutes } from "react-router-dom";
import { routeDocumentId } from "../src/lib/route-document-id";
import reference from "../src/data/reference.json";

it("opens existing Firestore IDs containing %2F through Template, Mapping and Inspection routes", () => {
  const template = reference.template.id;
  const inspection = `uid__${template}__2026-11-03`;
  for (const [pattern, id] of [
    ["/templates/:id", template],
    ["/templates/:id/signatures", template],
    ["/inspect/:id", inspection],
  ]) {
    const url = pattern.replace(":id", encodeURIComponent(id));
    const match = matchRoutes([{ path: pattern }], url)!;
    expect(routeDocumentId(match[0].params.id)).toBe(id);
  }
  expect(routeDocumentId("new")).toBe("new");
  expect(routeDocumentId(undefined)).toBeUndefined();
});
