/** Replace only this adapter to move to a company email service. */
var GmailMailAppProvider = {
  name: "gmail-mailapp",
  remainingQuota: function () {
    return MailApp.getRemainingDailyQuota();
  },
  send: function (message) {
    var args = {
      to: message.to.join(","),
      subject: message.subject,
      body: message.body,
      name: "FactoryCheck",
    };
    if (message.htmlBody) args.htmlBody = message.htmlBody;
    MailApp.sendEmail(args);
  },
};
