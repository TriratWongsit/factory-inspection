// React Router converts encoded %2F within params to '/'. Firestore document IDs
// cannot contain '/', so restore the literal encoding used by our existing IDs.
export function routeDocumentId(value: string | undefined) {
  return value?.replace(/\//g, "%2F");
}
