import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [java, classPath, port, directory, output] = process.argv.slice(2);
if (!java || !classPath || !port || !directory || !output)
  throw Error(
    "Pass Java, classpath, localhost UNO port, source directory and output directory",
  );
mkdirSync(output, { recursive: true });
const manifest = [];
for (const name of readdirSync(directory)
  .sort()
  .filter((name) => /\.xlsx?$/i.test(name))) {
  const workbook = join(directory, name);
  const id = createHash("sha256").update(readFileSync(workbook)).digest("hex");
  const result = execFileSync(
    java,
    ["-cp", classPath, "PrintSourceWorkbook", port, workbook, join(output, id)],
    { encoding: "utf8", timeout: 120000 },
  );
  const forms = result
    .trim()
    .split("\n")
    .map((line) => {
      const match = /^(\d+)\t(.+)$/.exec(line);
      if (!match) throw Error("Invalid worksheet index on " + name);
      const file = match[1] + ".pdf";
      const data = readFileSync(join(output, id, file));
      if (data.subarray(0, 5).toString() !== "%PDF-")
        throw Error("Missing PDF " + match[2]);
      return {
        file,
        sheet: match[2],
        sha256: createHash("sha256").update(data).digest("hex"),
      };
    });
  manifest.push({ name, id, forms });
  console.log(name, forms.length);
}
writeFileSync(
  join(output, "manifest.json"),
  JSON.stringify(manifest, null, 2) + "\n",
);
