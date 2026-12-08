import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Plugin } from "vite";
import * as XLSX from "xlsx";
import { audienceLabels, recognizeFormSheet } from "../src/lib/form-audience";
import { localOfficeRenderer } from "./office-report-server";
import { suggestRegisteredAsset } from "./form-register";

export function formCatalog(directory: string): Plugin {
  return {
    name: "factorycheck-local-form-catalog",
    apply: "serve",
    configureServer(server) {
      if (server.config.mode !== "emulator") return;
      const printDirectory = join(directory, "..", "print-2568");
      const manifestPath = join(printDirectory, "manifest.json");
      const prints = existsSync(manifestPath)
        ? (JSON.parse(readFileSync(manifestPath, "utf8")) as {
            id: string;
            forms: { file: string; sheet: string; sha256: string }[];
          }[])
        : [];
      const workbooks = readdirSync(directory)
        .filter((name) => /\.xlsx?$/i.test(name))
        .sort()
        .map((name) => {
          const bytes = readFileSync(join(directory, name));
          const book = XLSX.read(bytes, { type: "buffer" });
          const id = createHash("sha256").update(bytes).digest("hex");
          return {
            id,
            name,
            bytes,
            forms: book.SheetNames.flatMap((sheet, index) => {
              const kind = recognizeFormSheet(sheet);
              if (book.Workbook?.Sheets?.[index]?.Hidden || !kind) return [];
              const entry = prints
                .find((w) => w.id === id)
                ?.forms.find(
                  (p) => p.sheet === sheet && p.file === index + ".pdf",
                );
              const pdfFile = entry && join(printDirectory, id, entry.file);
              const pdf =
                pdfFile &&
                existsSync(pdfFile) &&
                createHash("sha256")
                  .update(readFileSync(pdfFile))
                  .digest("hex") === entry.sha256
                  ? id + "/" + entry.file
                  : "";
              const cells = Object.entries(book.Sheets[sheet]).filter(([key]) =>
                /^[A-Z]+[1-7]$/.test(key),
              );
              const header =
                cells
                  .map(([, cell]) => String(cell.v ?? ""))
                  .find((value) => value.includes("รหัสทรัพย์สิน")) ?? "";
              const machine =
                header
                  .match(/สำนักงาน\s*[.\s]*(.*?)\s*[.\s]*รหัสทรัพย์สิน/)?.[1]
                  ?.trim() ?? "";
              const assetCode = header.match(/TD-\d+(?:-\d+)*/i)?.[0] ?? "";
              const suggestedAsset = !assetCode
                ? suggestRegisteredAsset(name, machine)
                : "";
              return [
                {
                  sheet,
                  department: audienceLabels[kind.audience],
                  period: kind.periods,
                  frequency: kind.frequency,
                  pdf,
                  machine,
                  assetCode,
                  suggestedAsset,
                },
              ];
            }),
          };
        });
      const render = localOfficeRenderer();
      if (render) {
        server.middlewares.use(
          "/__factorycheck/office-report",
          (request, response) => {
            void render(request, response, (hash, sheet) => {
              const book = workbooks.find(
                (entry) =>
                  entry.id === hash &&
                  entry.forms.some((form) => form.sheet === sheet && form.pdf),
              );
              return book ? join(directory, book.name) : undefined;
            });
          },
        );
      }
      server.middlewares.use(
        "/__factorycheck/forms-2568",
        (request, response) => {
          const pathname = new URL(request.url ?? "/", "http://localhost")
            .pathname;
          response.setHeader("Cache-Control", "no-store");
          if (pathname === "/") {
            response.setHeader(
              "Content-Type",
              "application/json; charset=utf-8",
            );
            response.end(
              JSON.stringify(
                workbooks.map(({ id, name, forms }) => ({ id, name, forms })),
              ),
            );
            return;
          }
          const print = workbooks
            .flatMap((book) => book.forms)
            .find((form) => form.pdf && pathname === "/pdf/" + form.pdf);
          if (print) {
            response.setHeader("Content-Type", "application/pdf");
            response.end(readFileSync(join(printDirectory, print.pdf)));
            return;
          }
          const workbook = workbooks.find(({ id }) => pathname === "/" + id);
          if (!workbook) {
            response.statusCode = 404;
            response.end();
            return;
          }
          response.setHeader("Content-Type", "application/octet-stream");
          response.setHeader(
            "Content-Disposition",
            "attachment; filename*=UTF-8''" + encodeURIComponent(workbook.name),
          );
          response.end(workbook.bytes);
        },
      );
    },
  };
}
