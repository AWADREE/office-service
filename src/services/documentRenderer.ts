import path from "path";
import os from "os";
import fs from "fs/promises";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { randomUUID } from "crypto";
import { flatten } from "./template/placeholderUtils";
import { loadRegistry } from "./template/templateRegistry";
import { ServiceError } from "../utils/errors";
import {
  convertWithLibreOffice,
  libreOfficeAvailable,
} from "./converters/libreOfficeConverter";
import { logger } from "../utils/logger";
import { TemplateMeta, RenderResult } from "../types";

const TEMPLATES_DIR = process.env.TEMPLATES_DIR || path.resolve("templates");
const LIBREOFFICE_PATH = process.env.LIBREOFFICE_PATH || "soffice";
const MAX_DOC_SIZE_MB = parseInt(process.env.MAX_DOC_SIZE_MB || "10", 10);

let libreOfficeReady: Promise<boolean> | null = null;
function ensureLibreOfficeCheck() {
  if (!libreOfficeReady)
    libreOfficeReady = libreOfficeAvailable(LIBREOFFICE_PATH);
  return libreOfficeReady;
}

interface TemplateCacheEntry {
  zip: PizZip;
  mtimeMs: number;
  filePath: string;
}
const templateCache = new Map<string, TemplateCacheEntry>();

async function loadTemplate(
  templateId: string,
  meta: TemplateMeta
): Promise<PizZip> {
  const filePath = path.join(TEMPLATES_DIR, meta.file);
  try {
    const stat = await fs.stat(filePath);
    const cached = templateCache.get(templateId);
    if (cached && cached.mtimeMs === stat.mtimeMs) return cached.zip;
    const raw = await fs.readFile(filePath);
    const zip = new PizZip(raw);
    templateCache.set(templateId, { zip, mtimeMs: stat.mtimeMs, filePath });
    return zip;
  } catch {
    throw new ServiceError(
      "TEMPLATE_NOT_FOUND",
      `Template file missing for id=${templateId}`
    );
  }
}

export async function renderDocument(
  templateId: string,
  data: Record<string, any>,
  strict = true
): Promise<RenderResult> {
  const registry = loadRegistry(TEMPLATES_DIR);
  const meta = registry[templateId];
  if (!meta)
    throw new ServiceError(
      "TEMPLATE_NOT_FOUND",
      `Unknown template id: ${templateId}`
    );

  const zip = await loadTemplate(templateId, meta);
  const doc = new Docxtemplater(zip.clone(), {
    paragraphLoop: true,
    linebreaks: true,
  });
  const flat = flatten(data || {});
  doc.setData(flat);

  try {
    doc.render();
  } catch (err: any) {
    if (strict) throw new ServiceError("RENDER_FAILURE", err.message, err);
    // Non-strict: placeholders remain
  }

  const buffer = doc.getZip().generate({ type: "nodebuffer" });
  const sizeMb = buffer.length / (1024 * 1024);
  if (sizeMb > MAX_DOC_SIZE_MB)
    throw new ServiceError(
      "RENDER_FAILURE",
      `Rendered DOCX exceeds size limit (${sizeMb.toFixed(2)} MB)`
    );

  const requestId = randomUUID();
  const tmpDir = os.tmpdir();
  const docxPath = path.join(tmpDir, `${requestId}.docx`);
  await fs.writeFile(docxPath, buffer);

  let pdfPath: string | undefined;
  const startConv = Date.now();
  try {
    const libreAvail = await ensureLibreOfficeCheck();
    if (!libreAvail) {
      throw new ServiceError("CONVERSION_FAILURE", "LibreOffice not available");
    }
    pdfPath = await convertWithLibreOffice(docxPath, tmpDir, LIBREOFFICE_PATH);
  } finally {
    logger.info({
      event: "conversion_done",
      ms: Date.now() - startConv,
      templateId,
      pdfPath: !!pdfPath,
    });
  }

  const stat = await fs.stat(pdfPath!);
  return { pdfPath: pdfPath!, filename: `${templateId}.pdf`, size: stat.size };
}
