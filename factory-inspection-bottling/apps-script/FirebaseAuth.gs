/** Read Firebase Authentication on the server; never trust a profile email field. */
var NotificationAuth = (function () {
  function create(project) {
    function request(body) {
      var response = UrlFetchApp.fetch(
        "https://identitytoolkit.googleapis.com/v1/projects/" +
          encodeURIComponent(project) +
          "/accounts:lookup",
        {
          method: "post",
          contentType: "application/json",
          headers: {
            Authorization: "Bearer " + ScriptApp.getOAuthToken(),
            // Apps Script's default Cloud project may not enable Identity
            // Toolkit. Charge the request to the configured Firebase project.
            "X-Goog-User-Project": project,
          },
          payload: JSON.stringify(body),
          muteHttpExceptions: true,
        },
      );
      var code = response.getResponseCode();
      if (code < 200 || code >= 300) {
        // Keep only machine-readable reason codes; never persist the response
        // body, which may contain account details or other sensitive data.
        var reason = "";
        try {
          var detail = JSON.parse(response.getContentText() || "{}").error || {};
          var info = (detail.details || []).find(function (d) {
            return d.reason && /^[A-Z0-9_]{1,80}$/.test(d.reason);
          });
          reason = info ? " [" + info.reason + "]" : "";
        } catch (_) {
          // A malformed error response must still fail closed.
        }
        var error = new Error(
          "Firebase Auth lookup failed (" +
            code +
            ")" + reason + ": ตรวจ OAuth scope identitytoolkit และ IAM firebaseauth.users.get",
        );
        error.code = code;
        throw error;
      }
      var data = JSON.parse(response.getContentText() || "{}");
      return data.users || [];
    }
    return {
      lookup: function (uids) {
        if (!uids.length) return [];
        var users = [];
        for (var offset = 0; offset < uids.length; offset += 30)
          users = users.concat(
            request({ localId: uids.slice(offset, offset + 30) }),
          );
        return users;
      },
      checkAccess: function (sender) {
        request({ email: [sender] });
        return true;
      },
    };
  }
  function verifiedGoogleEmail(user, uid) {
    if (
      !user ||
      user.localId !== uid ||
      user.disabled ||
      user.emailVerified !== true
    )
      return null;
    var google = (user.providerUserInfo || []).find(function (p) {
      return p.providerId === "google.com";
    });
    if (
      !google ||
      !google.email ||
      String(google.email).toLowerCase() !== String(user.email).toLowerCase()
    )
      return null;
    return NotificationLogic.emails([user.email])[0];
  }
  return { create: create, verifiedGoogleEmail: verifiedGoogleEmail };
})();
