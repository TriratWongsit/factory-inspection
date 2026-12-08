import fs from "node:fs";
import vm from "node:vm";
const names = [
  "Bootstrap",
  "NotificationLogic",
  "Firestore",
  "GmailProvider",
  "FirebaseAuth",
  "RecipientResolver",
  "NotificationService",
  "Worker",
];
fs.mkdirSync("apps-script/dist", { recursive: true });
fs.writeFileSync(
  "apps-script/dist/Code.gs",
  names.map((n) => fs.readFileSync(`apps-script/${n}.gs`, "utf8")).join("\n\n"),
);
fs.copyFileSync(
  "apps-script/appsscript.json",
  "apps-script/dist/appsscript.json",
);
console.log(
  "Apps Script bundle: apps-script/dist/Code.gs + appsscript.json (no secrets)",
);

new vm.Script(fs.readFileSync("apps-script/dist/Code.gs", "utf8"));
