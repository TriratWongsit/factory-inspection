/** OAuth belongs to the trigger owner. No private key, public endpoint or browser token. */
var NotificationFirestore = (function () {
  function encode(value) {
    if (value === null || value === undefined) return { nullValue: null };
    if (value instanceof Date) return { timestampValue: value.toISOString() };
    if (typeof value === "string") return { stringValue: value };
    if (typeof value === "boolean") return { booleanValue: value };
    if (typeof value === "number")
      return Number.isInteger(value)
        ? { integerValue: String(value) }
        : { doubleValue: value };
    if (Array.isArray(value))
      return { arrayValue: { values: value.map(encode) } };
    return { mapValue: { fields: fields(value) } };
  }
  function fields(data) {
    var out = {};
    Object.keys(data).forEach(function (k) {
      out[k] = encode(data[k]);
    });
    return out;
  }
  function decode(v) {
    if ("nullValue" in v) return null;
    if ("stringValue" in v) return v.stringValue;
    if ("booleanValue" in v) return v.booleanValue;
    if ("integerValue" in v) return Number(v.integerValue);
    if ("doubleValue" in v) return v.doubleValue;
    if ("timestampValue" in v) return v.timestampValue; // Keep nanoseconds for audit query cursors.
    if ("referenceValue" in v) return v.referenceValue;
    if ("arrayValue" in v) return (v.arrayValue.values || []).map(decode);
    var data = {};
    Object.keys((v.mapValue && v.mapValue.fields) || {}).forEach(function (k) {
      data[k] = decode(v.mapValue.fields[k]);
    });
    return data;
  }
  function create(projectId) {
    if (!/^[a-z][a-z0-9-]{4,50}$/.test(projectId))
      throw new Error("PROJECT_ID ไม่ถูกต้อง");
    var reads = 0,
      writesUsed = 0;
    var root = "projects/" + projectId + "/databases/(default)/documents",
      base = "https://firestore.googleapis.com/v1/" + root;
    function request(method, path, body, allow404) {
      var options = {
        method: method,
        headers: { Authorization: "Bearer " + ScriptApp.getOAuthToken() },
        contentType: "application/json",
        muteHttpExceptions: true,
      };
      if (body !== undefined) options.payload = JSON.stringify(body);
      var response = UrlFetchApp.fetch(base + path, options);
      var code = response.getResponseCode(),
        text = response.getContentText(),
        parsed = text ? JSON.parse(text) : {};
      if (code === 404 && allow404) return null;
      if (code < 200 || code >= 300) {
        // Streaming REST methods such as runQuery may wrap errors in an array.
        var failure = Array.isArray(parsed)
          ? parsed.find(function (row) {
              return row && row.error;
            })
          : parsed;
        var details = failure && failure.error;
        var error = new Error(
          "Firestore " +
            code +
            ": " +
            String((details && details.message) || "request failed").slice(
              0,
              500,
            ),
        );
        error.code = code;
        error.status = details && details.status;
        throw error;
      }
      return parsed;
    }
    function name(collection, id) {
      if (!id || id.indexOf("/") >= 0)
        throw new Error("Document ID ไม่ถูกต้อง");
      return root + "/" + collection + "/" + id;
    }
    function snapshot(raw) {
      if (!raw) return null;
      return {
        id: raw.name.split("/").pop(),
        name: raw.name,
        updateTime: raw.updateTime,
        data: decode({ mapValue: { fields: raw.fields || {} } }),
      };
    }
    function get(collection, id) {
      if (++reads > 100) throw new Error("READ_BUDGET_EXCEEDED: รอรอบถัดไป");
      return snapshot(
        request(
          "get",
          "/" + collection + "/" + encodeURIComponent(id),
          undefined,
          true,
        ),
      );
    }
    function write(collection, id, data, condition, merge) {
      var w = { update: { name: name(collection, id), fields: fields(data) } };
      if (condition) w.currentDocument = condition;
      if (merge) w.updateMask = { fieldPaths: Object.keys(data) };
      return w;
    }
    function commit(writes) {
      if (writesUsed + writes.length > 45)
        throw new Error("WRITE_BUDGET_EXCEEDED: รอรอบถัดไป");
      writesUsed += writes.length;
      return request("post", ":commit", { writes: writes });
    }
    function query(collection, filters, order, limit, cursor) {
      if (reads + limit > 100)
        throw new Error("READ_BUDGET_EXCEEDED: รอรอบถัดไป");
      var structured = {
        from: [{ collectionId: collection }],
        limit: limit,
        orderBy: order.map(function (o) {
          return { field: { fieldPath: o[0] }, direction: o[1] };
        }),
      };
      if (filters.length)
        structured.where =
          filters.length === 1
            ? filters[0]
            : { compositeFilter: { op: "AND", filters: filters } };
      if (cursor) structured.startAt = { values: cursor, before: false };
      var response = request("post", ":runQuery", {
        structuredQuery: structured,
      });
      var failure = response.find(function (row) {
        return row && row.error;
      });
      if (failure) {
        var details = failure.error;
        var error = new Error(
          "Firestore query: " +
            String(details.message || "request failed").slice(0, 500),
        );
        error.code = Number(details.code) || 500;
        error.status = details.status;
        throw error;
      }
      var rows = response
        .filter(function (row) {
          return row.document;
        })
        .map(function (row) {
          return snapshot(row.document);
        });
      reads += Math.max(1, rows.length);
      return rows;
    }
    function filter(field, op, value) {
      return {
        fieldFilter: {
          field: { fieldPath: field },
          op: op,
          value: encode(value),
        },
      };
    }
    function createEvent(id, data) {
      try {
        commit([write("notificationOutbox", id, data, { exists: false })]);
        return true;
      } catch (e) {
        if (
          e.code === 409 ||
          e.code === 412 ||
          e.status === "ALREADY_EXISTS" ||
          e.status === "FAILED_PRECONDITION"
        )
          return false;
        throw e;
      }
    }
    function patch(collection, id, data, updateTime) {
      return commit([
        write(
          collection,
          id,
          data,
          updateTime ? { updateTime: updateTime } : undefined,
          true,
        ),
      ]);
    }
    return {
      get: get,
      write: write,
      commit: commit,
      query: query,
      filter: filter,
      createEvent: createEvent,
      patch: patch,
      name: name,
      root: root,
    };
  }
  return { create: create, encode: encode, decode: decode };
})();
