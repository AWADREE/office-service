import { spawn } from "child_process";
import path from "path";
import fs from "fs/promises";
import { logger } from "../../utils/logger";
import { ServiceError } from "../../utils/errors";

export async function convertWithLibreOffice(
  docxPath: string,
  outDir: string,
  sofficePath = "soffice"
): Promise<string> {
  return new Promise((resolve, reject) => {
    const args = [
      "--headless",
      "--convert-to",
      "pdf",
      "--outdir",
      outDir,
      docxPath,
    ];
    const proc = spawn(sofficePath, args);
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("error", (err) => reject(err));
    proc.on("exit", async (code) => {
      if (code === 0) {
        const pdfPath = path.join(
          outDir,
          path.basename(docxPath).replace(/\.docx$/i, ".pdf")
        );
        try {
          await fs.stat(pdfPath);
        } catch {
          return reject(new Error("PDF not generated"));
        }
        resolve(pdfPath);
      } else {
        logger.warn({ event: "libreoffice_failure", code, stderr });
        reject(
          new ServiceError(
            "CONVERSION_FAILURE",
            `LibreOffice failed code=${code}`
          )
        );
      }
    });
  });
}

export async function libreOfficeAvailable(
  sofficePath = "soffice"
): Promise<boolean> {
  return new Promise((resolve) => {
    const proc = spawn(sofficePath, ["--version"]);
    let resolved = false;
    proc.on("exit", (code) => {
      if (!resolved) {
        resolved = true;
        resolve(code === 0);
      }
    });
    proc.on("error", () => {
      if (!resolved) {
        resolved = true;
        resolve(false);
      }
    });
    setTimeout(() => {
      if (!resolved) {
        resolved = true;
        resolve(false);
      }
    }, 5000);
  });
}
