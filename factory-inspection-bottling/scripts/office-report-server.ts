import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { IncomingMessage, ServerResponse } from "node:http";
import { z } from "zod";

const run = promisify(execFile);
const address = z.string().regex(/^[A-Z]{1,3}[1-9][0-9]{0,3}$/);
const plan = z.object({
  sheet: z.string().min(1).max(100),
  sourceHash: z.string().regex(/^[a-f0-9]{64}$/),
  paper: z.enum(["original", "f14"]).default("original"),
  cells: z.record(address, z.string().max(3000)),
  signatures: z
    .array(
      z.object({
        address,
        width: z.number().int().min(1).max(2048),
        height: z.number().int().min(1).max(2048),
        signatureImage: z
          .string()
          .max(150000)
          .regex(/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/),
        summary: z.boolean(),
      }),
    )
    .max(150),
});
const maxBody = 12 * 1024 * 1024;
const pngMagic = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function localOfficeRenderer() {
  const {
    FACTORYCHECK_OFFICE_JAVA: java,
    FACTORYCHECK_OFFICE_CLASSPATH: classpath,
    FACTORYCHECK_OFFICE_PORT: port,
  } = process.env;
  if (!java || !classpath || !port || !/^\d{2,5}$/.test(port)) return undefined;

  let active = false;
  return async (
    request: IncomingMessage,
    response: ServerResponse,
    workbookPath: (hash: string, sheet: string) => string | undefined,
  ) => {
    if (
      request.method !== "POST" ||
      !request.headers["content-type"]?.startsWith("application/json") ||
      !["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
        request.socket.remoteAddress ?? "",
      ) ||
      (request.headers.origin &&
        request.headers.origin !== "http://" + request.headers.host)
    ) {
      response.writeHead(403).end();
      return;
    }
    if (active) {
      response.writeHead(503).end("กำลังสร้างรายงานอื่น กรุณาลองอีกครั้ง");
      return;
    }
    active = true;
    let directory: string | undefined;
    try {
      const parts: Buffer[] = [];
      let length = 0;
      for await (const part of request) {
        const bytes = Buffer.from(part);
        length += bytes.length;
        if (length > maxBody) throw Error("ข้อมูลรายงานใหญ่เกินกำหนด");
        parts.push(bytes);
      }
      const data = plan.parse(
        JSON.parse(Buffer.concat(parts).toString("utf8")),
      );
      const source = workbookPath(data.sourceHash, data.sheet);
      if (!source || Object.keys(data.cells).length > 2500)
        throw Error("แบบฟอร์มไม่ตรงกับชุดต้นฉบับ");
      const original = await readFile(source);
      if (
        createHash("sha256").update(original).digest("hex") !== data.sourceHash
      )
        throw Error("ต้นฉบับเปลี่ยน กรุณานำเข้าเป็นเวอร์ชันใหม่");
      directory = await mkdtemp(join(tmpdir(), "factorycheck-office-"));
      const output = join(directory, "updates.tsv");
      const exactSource = join(
        directory,
        source.toLowerCase().endsWith(".xlsx") ? "source.xlsx" : "source.xls",
      );
      await writeFile(exactSource, original);
      const operations = Object.entries(data.cells).map(([cell, text]) =>
        ["text", cell, Buffer.from(text).toString("base64")].join("\t"),
      );
      for (const [index, image] of data.signatures.entries()) {
        const png = Buffer.from(image.signatureImage.slice(22), "base64");
        if (
          png.length < 24 ||
          !png.subarray(0, 8).equals(pngMagic) ||
          png.readUInt32BE(16) !== image.width ||
          png.readUInt32BE(20) !== image.height
        )
          throw Error("รูปแบบลายเซ็นไม่ถูกต้อง");
        const filename = index + ".png";
        await writeFile(join(directory, filename), png);
        operations.push(
          [
            "image",
            image.address,
            filename,
            image.width,
            image.height,
            image.summary ? "summary" : "cell",
          ].join("\t"),
        );
      }
      await writeFile(output, operations.join("\n") + "\n");
      await run(
        java,
        [
          "-cp",
          classpath,
          "PrintSourceWorkbook",
          port,
          exactSource,
          directory,
          data.sheet,
          output,
          data.paper,
        ],
        { timeout: 55000, maxBuffer: 200000 },
      );
      const files = (await readdir(directory)).filter((f) =>
        /^\d+\.pdf$/.test(f),
      );
      if (files.length !== 1) throw Error("ไม่พบ PDF ของชีตที่เลือก");
      const pdf = await readFile(join(directory, files[0]));
      if (pdf.subarray(0, 5).toString() !== "%PDF-")
        throw Error("ไฟล์พิมพ์ไม่สมบูรณ์");
      response
        .writeHead(200, {
          "Content-Type": "application/pdf",
          "Cache-Control": "no-store",
        })
        .end(pdf);
    } catch (error) {
      console.error(
        "FactoryCheck Office conversion:",
        error instanceof Error ? error.message : String(error),
      );
      response
        .writeHead(422, { "Content-Type": "text/plain; charset=utf-8" })
        .end("สร้างรายงานจากต้นฉบับไม่ได้ กรุณาตรวจตำแหน่งเซลล์และลายเซ็น");
    } finally {
      active = false;
      if (directory) await rm(directory, { recursive: true, force: true });
    }
  };
}
