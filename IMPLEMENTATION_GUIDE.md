# Document Rendering Service (DOCX Template -> PDF) Implementation Guide

## 1. Purpose & Scope

Implement a stateless Express.js endpoint that:

1. Accepts a JSON payload with a `file_template` key and arbitrary data keys (flat or nested) used to fill placeholders in a DOCX template.
2. Selects a corresponding DOCX template (whitelisted) based on `file_template`.
3. Replaces placeholders inside the DOCX with provided data.
4. Converts the rendered DOCX to PDF.
5. Returns the PDF as an HTTP response (binary stream) with proper headers.

The guide covers architecture, libraries, security, performance, error handling, and extensibility. You can copy the skeleton code & adapt inside your project.

---

## 2. Functional Requirements

| ID   | Requirement                                                                        |
| ---- | ---------------------------------------------------------------------------------- |
| FR1  | Provide POST endpoint `/documents/render`                                          |
| FR2  | Request body contains `file_template` (string) and `data` object OR flattened keys |
| FR3  | Validate `file_template` against an allowed registry (no direct file path usage)   |
| FR4  | Render placeholders in a DOCX template using data values                           |
| FR5  | Fail if required placeholders exist in template but data missing (configurable)    |
| FR6  | Convert rendered DOCX to PDF (primary: LibreOffice; fallback: HTML->PDF)           |
| FR7  | Return PDF stream with `Content-Type: application/pdf`                             |
| FR8  | Support optional correlation ID for logging (`X-Request-ID`)                       |
| FR9  | Provide deterministic errors with clear codes                                      |
| FR10 | Log template usage & timing metrics                                                |

---

## 3. Non-Functional Requirements

- **Security**: Whitelist templates, size limits, sanitize inputs, deny path traversal. No arbitrary file system access.
- **Performance**: Sub-second rendering for small documents (<2MB). Conversion may dominate; target <2–4s typical.
- **Scalability**: Horizontal scaling; service remains stateless (temp files ephemeral, not persisted).
- **Observability**: Structured logs (JSON), metrics for: render time, conversion time, failures by code.
- **Reliability**: Graceful degradation with fallback converter if primary unavailable (optional toggle).

---

## 4. High-Level Flow (Text Diagram)

```
Client -> POST /documents/render { file_template, data }
  -> Validate payload & template id
  -> Load + cache DOCX template (PizZip in-memory cache)
  -> Render placeholders (docxtemplater)
  -> Write rendered DOCX temp file
  -> Convert DOCX -> PDF (LibreOffice headless) OR Fallback (Mammoth -> HTML -> Puppeteer PDF)
  -> Stream PDF to client, cleanup temp files
```

---

## 5. API Contract

### Endpoint

`POST /documents/render`

### Request (JSON)

```json
{
  "file_template": "employment_contract_v1",
  "data": {
    "employeeName": "Jane Doe",
    "position": "Senior Developer",
    "startDate": "2025-09-01",
    "salary.amount": 90000,
    "salary.currency": "USD",
    "address": { "line1": "123 Main St", "city": "Austin" }
  },
  "options": {
    "strict": true,
    "locale": "en-US"
  }
}
```

Notes:

- Support dot-notation for nested placeholders OR nested objects; flatten internally.
- `options.strict` -> if true, error on missing data for any placeholder.

### Successful Response

Headers:

```
HTTP/1.1 200 OK
Content-Type: application/pdf
Content-Disposition: inline; filename="employment_contract_v1.pdf"
Cache-Control: no-store
```

Body: Binary PDF stream.

### Error Response Example

```json
{
  "error": {
    "code": "TEMPLATE_NOT_FOUND",
    "message": "Unknown template id: employment_contract_v9",
    "requestId": "9c0a4f4f-..."
  }
}
```

---

## 6. Template Authoring Guidelines

- Base format: Standard DOCX.
- Placeholder syntax (recommended with docxtemplater): `{{ variableName }}`.
- Nested data: `{{ salary.amount }}`; arrays/loops require docxtemplater modules (optional future enhancement).
- Avoid styling inside placeholder tags (keep as plain text inside a run) to prevent partial tag breakage.
- Maintain a registry `templates.json` mapping template IDs to filenames & metadata (version, required fields list if curated).

Example `templates/templates.json`:

```json
{
  "employment_contract_v1": {
    "file": "employment_contract_v1.docx",
    "required": ["employeeName", "position", "startDate"]
  },
  "offer_letter_v2": { "file": "offer_letter_v2.docx" }
}
```

---

## 7. Data Mapping & Placeholder Resolution

1. Merge `data` object + flattened dot paths into a single flat map.
2. If `strict`, compute set difference: placeholdersInTemplate − providedKeys.
3. Optionally generate a warning list when not strict.
4. Provide a transformation layer for standard formatting (dates, currency) via helper functions (extensible).

---

## 8. Library Choices & Rationale

| Concern              | Recommended                                                | Rationale                                             | Alternatives                                                    |
| -------------------- | ---------------------------------------------------------- | ----------------------------------------------------- | --------------------------------------------------------------- |
| DOCX templating      | `docxtemplater` + `pizzip`                                 | Mature, placeholder syntax, supports loops w/ modules | `docxjs`, manual XML edits (fragile)                            |
| Conversion DOCX->PDF | Headless LibreOffice (`soffice`) invoked via child_process | High fidelity formatting                              | Cloud API (cost), unoconv server, `libreoffice-convert` wrapper |
| Fallback path        | `mammoth` (DOCX->HTML) + `puppeteer` PDF                   | Works if LibreOffice absent; styling limitations      | External API, `docx-pdf` SaaS                                   |
| Validation           | `ajv`                                                      | Fast JSON Schema validation                           | `yup`, `zod`                                                    |
| Logging              | `pino`                                                     | Structured, performant                                | `winston`, console                                              |
| UUID                 | `uuid`                                                     | Request correlation                                   | crypto.randomUUID (Node >= 19)                                  |

Decision: Default to LibreOffice path; keep abstraction so fallback or cloud provider can slot in.

---

## 9. Detailed Processing Steps

1. Parse & validate JSON (size limit, content-type, schema).
2. Normalize `file_template` (lowercase, trim). Reject if not in registry.
3. Load template entry from `templates.json` (cache this file + compute mtime for invalidation every X seconds).
4. Retrieve DOCX bytes (read from disk once, cache parsed PizZip object keyed by template_id + file hash / mtime).
5. Instantiate docxtemplater with `cache: false` (we provide zip) and set data.
6. Render; catch placeholder errors (docxtemplater throws with info about missing tags).
7. Write rendered DOCX to temp path (e.g., `${os.tmpdir()}/${requestId}.docx`).
8. Convert to PDF: spawn LibreOffice headless: `soffice --headless --convert-to pdf --outdir <tmpDir> <docxFile>`; await exit code.
9. If LibreOffice missing or fails and fallback enabled: use mammoth -> HTML string -> puppeteer PDF buffer.
10. Stream resulting PDF file/buffer to client; set headers.
11. Cleanup temp artifacts (finally block) -> remove docx/pdf if using filesystem approach.
12. Log durations & template ID, size metrics.

---

## 10. Error Handling & Codes

| Code                     | HTTP | Description                          |
| ------------------------ | ---- | ------------------------------------ |
| VALIDATION_ERROR         | 400  | JSON schema invalid / malformed body |
| TEMPLATE_NOT_FOUND       | 404  | Unknown `file_template`              |
| MISSING_PLACEHOLDER_DATA | 422  | Strict mode & data missing           |
| RENDER_FAILURE           | 500  | docxtemplater unexpected error       |
| CONVERSION_FAILURE       | 500  | PDF conversion failed                |
| INTERNAL_ERROR           | 500  | Unhandled fallback                   |

All errors: `{ error: { code, message, details?, requestId } }`.

---

## 11. Security Considerations

- Reject unexpected keys if strict schema (prevents accidental injection attempts).
- Whitelist templates via registry – never concatenate `file_template` into a path blindly.
- Limit request size (e.g., `app.use(express.json({ limit: '256kb' }))`).
- Sanitize output file names (no user-provided file names; derive from template ID only).
- Use isolated temp directory; ensure cleanup to prevent filling disk.
- Consider running LibreOffice in a sandbox/container if threat model includes malicious DOCX modifications.
- Disable remote / external resource loading (LibreOffice sometimes resolves links). Avoid templates with external references.

---

## 12. Performance & Scaling

| Aspect              | Strategy                                                                                                                             |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Template IO         | In-memory cache (parsed PizZip). Invalidate on mtime change.                                                                         |
| Conversion Overhead | Pooling not straightforward; each LibreOffice spawn cost ~300–600ms cold. Consider persistent listener (unoconv) if throughput high. |
| Parallel Requests   | Use unique temp file names; avoid global mutable state.                                                                              |
| Memory              | PDF buffers kept only until streamed; prefer streaming from FS to reduce large in-memory buffers.                                    |
| Warmup              | Preload commonly used templates at startup.                                                                                          |

**Memory Estimate**: Roughly `Rendered DOCX size ~ template size + data`. PDF similar or smaller. Limit to <10MB per document to stay safe.

---

## 13. Testing Strategy

- Unit tests:
  - Template registry loader
  - Data flattener & placeholder detection
  - Error classification logic
- Integration tests (with real LibreOffice in CI container):
  - Happy path for each template
  - Missing template
  - Missing data strict vs non-strict
  - Fallback conversion path (simulate LibreOffice absence)
- Performance smoke test: multiple parallel renders (e.g., 10) ensure no race/collision.
- Security test: attempt path traversal (e.g., `../../etc/passwd`).

---

## 14. Directory Structure (Suggested)

```
project/
  src/
    index.ts (express boot)
    routes/
      documents.ts
    services/
      documentRenderer.ts
      converters/
        libreOfficeConverter.ts
        htmlFallbackConverter.ts
      template/
        templateRegistry.ts
        placeholderUtils.ts
    utils/
      logger.ts
      errors.ts
      file.ts
  templates/
    templates.json
    employment_contract_v1.docx
    offer_letter_v2.docx
  temp/ (gitignored)
  package.json
```

---

## 15. Type & Interface Sketch (TypeScript Style, adapt for JS)

```ts
export interface RenderRequestBody {
  file_template: string;
  data: Record<string, any> | undefined; // may contain nested objects
  options?: { strict?: boolean; locale?: string };
}

export interface TemplateMeta {
  file: string; // relative path within templates dir
  required?: string[]; // placeholder names that MUST exist in data when strict
}

export interface RenderResult {
  pdfPath?: string; // if written to disk
  pdfBuffer?: Buffer; // if kept in memory
  filename: string; // pdf file name (for header)
  size: number; // bytes
}
```

---

## 16. Environment Variables

| Name                 | Purpose                           | Example            |
| -------------------- | --------------------------------- | ------------------ |
| TEMPLATES_DIR        | Base directory for docx templates | `./templates`      |
| LIBREOFFICE_PATH     | Optional explicit soffice path    | `/usr/bin/soffice` |
| ENABLE_FALLBACK_HTML | Allow fallback path               | `true`             |
| LOG_LEVEL            | Logging verbosity                 | `info`             |
| MAX_DOC_SIZE_MB      | Reject very large outputs         | `10`               |

---

## 17. Core Utility Snippets

### Template Registry Loader

```ts
import fs from "fs";
import path from "path";

let cache: { registry?: Record<string, any>; mtimeMs?: number } = {};

export function loadRegistry(baseDir: string) {
  const filePath = path.join(baseDir, "templates.json");
  const stat = fs.statSync(filePath);
  if (!cache.registry || cache.mtimeMs !== stat.mtimeMs) {
    cache.registry = JSON.parse(fs.readFileSync(filePath, "utf8"));
    cache.mtimeMs = stat.mtimeMs;
  }
  return cache.registry!;
}
```

### Data Flattening (dot-notation)

```ts
export function flatten(
  obj: any,
  prefix = "",
  out: Record<string, string | number | boolean> = {}
) {
  if (obj == null) return out;
  if (typeof obj !== "object") {
    out[prefix] = obj;
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v as any;
  }
  return out;
}
```

### Placeholder Extraction (docxtemplater gives list) - fallback manual

```ts
// Using docxtemplater you can catch errors after render for missing tags.
```

---

## 18. Rendering Service Skeleton

```ts
import path from "path";
import os from "os";
import fs from "fs/promises";
import { randomUUID } from "crypto";
import PizZip from "pizzip";
import Docxtemplater from "docxtemplater";
import { spawn } from "child_process";

import { loadRegistry } from "./template/templateRegistry";
import { flatten } from "./template/placeholderUtils";

const TEMPLATES_DIR = process.env.TEMPLATES_DIR || path.resolve("templates");

async function convertWithLibreOffice(
  docxPath: string,
  outDir: string,
  sofficePath = "soffice"
): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(sofficePath, [
      "--headless",
      "--convert-to",
      "pdf",
      "--outdir",
      outDir,
      docxPath,
    ]);
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("exit", (code) => {
      if (code === 0) {
        const pdfPath = docxPath.replace(/\.docx$/i, ".pdf");
        resolve(path.join(outDir, path.basename(pdfPath)));
      } else reject(new Error(`LibreOffice failed code=${code} ${stderr}`));
    });
  });
}

export async function renderDocument(
  templateId: string,
  data: Record<string, any>,
  strict = true
) {
  const registry = loadRegistry(TEMPLATES_DIR);
  const meta = registry[templateId];
  if (!meta)
    throw makeError("TEMPLATE_NOT_FOUND", `Unknown template id: ${templateId}`);

  const templatePath = path.join(TEMPLATES_DIR, meta.file);
  const raw = await fs.readFile(templatePath);
  const zip = new PizZip(raw);
  const doc = new Docxtemplater(zip, { paragraphLoop: true, linebreaks: true });

  const flat = flatten(data || {});
  doc.setData(flat);

  try {
    doc.render();
  } catch (e: any) {
    if (strict) {
      // docxtemplater error contains properties for missing tags
      throw makeError("RENDER_FAILURE", e.message, e);
    }
  }
  const buf = doc.getZip().generate({ type: "nodebuffer" });

  const requestId = randomUUID();
  const tmpDir = os.tmpdir();
  const docxPath = path.join(tmpDir, `${requestId}.docx`);
  await fs.writeFile(docxPath, buf);

  let pdfPath: string | undefined;
  try {
    try {
      pdfPath = await convertWithLibreOffice(
        docxPath,
        tmpDir,
        process.env.LIBREOFFICE_PATH || "soffice"
      );
    } catch (loErr) {
      throw makeError(
        "CONVERSION_FAILURE",
        `LibreOffice conversion failed: ${(loErr as Error).message}`
      );
    }

    const stat = await fs.stat(pdfPath);
    return { pdfPath, filename: `${templateId}.pdf`, size: stat.size };
  } finally {
    // clean docx temp (keep pdf until streamed if path-based)
    fs.unlink(docxPath).catch(() => {});
  }
}

function makeError(code: string, message: string, details?: any) {
  const err: any = new Error(message);
  err.code = code;
  if (details) err.details = details;
  return err;
}
```

---

## 19. Express Route Example

```ts
import express from "express";
import { renderDocument } from "../services/documentRenderer";

const router = express.Router();

router.post("/render", async (req, res) => {
  const start = Date.now();
  const requestId = req.headers["x-request-id"] || crypto.randomUUID();
  res.setHeader("X-Request-ID", requestId as string);

  try {
    const { file_template, data, options } = req.body || {};
    if (!file_template)
      return sendError(
        res,
        400,
        "VALIDATION_ERROR",
        "file_template is required",
        requestId
      );

    const result = await renderDocument(
      String(file_template),
      data || {},
      options?.strict !== false
    );

    res.setHeader("Content-Type", "application/pdf");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${result.filename}"`
    );
    if (result.pdfPath) {
      return res.sendFile(result.pdfPath, (err) => {
        if (err) console.error({ msg: "sendFile error", err, requestId });
      });
    } else {
      return res.end(result.pdfBuffer);
    }
  } catch (e: any) {
    const code = e.code || "INTERNAL_ERROR";
    const status = mapCodeToStatus(code);
    console.error({ requestId, code, message: e.message });
    sendError(res, status, code, e.message, requestId, e.details);
  } finally {
    const dur = Date.now() - start;
    console.log({ requestId, event: "render_complete", durationMs: dur });
  }
});

function sendError(
  res: any,
  status: number,
  code: string,
  message: string,
  requestId: any,
  details?: any
) {
  res.status(status).json({
    error: { code, message, requestId, ...(details ? { details } : {}) },
  });
}

function mapCodeToStatus(code: string): number {
  switch (code) {
    case "VALIDATION_ERROR":
      return 400;
    case "TEMPLATE_NOT_FOUND":
      return 404;
    case "MISSING_PLACEHOLDER_DATA":
      return 422;
    case "CONVERSION_FAILURE":
    case "RENDER_FAILURE":
      return 500;
    default:
      return 500;
  }
}

export default router;
```

---

## 20. Observability & Metrics

- Log JSON lines with keys: `requestId`, `templateId`, `stage` (render|convert), `durationMs`, `errorCode`.
- Expose optional `/health` endpoint verifying:
  - Templates directory readable
  - LibreOffice availability (run `soffice --version` on interval & cache result)

---

## 21. Local Development Setup

```bash
npm install express docxtemplater pizzip mammoth puppeteer ajv pino uuid
npm install -D @types/express @types/node @types/pizzip @types/mammoth typescript ts-node-dev
```

On Windows for LibreOffice path set: `set LIBREOFFICE_PATH="C:\\Program Files\\LibreOffice\\program\\soffice.exe"`

Puppeteer on some CI needs `PUPPETEER_SKIP_DOWNLOAD` toggles; ensure dependencies installed.

---

## 22. Curl Example

```bash
curl -X POST http://localhost:3000/documents/render \
  -H "Content-Type: application/json" \
  -d '{"file_template":"employment_contract_v1","data":{"employeeName":"Jane Doe","position":"Engineer","startDate":"2025-09-01"}}' \
  --output contract.pdf
```

---

## 23. Future Enhancements

| Idea                                | Benefit                                  |
| ----------------------------------- | ---------------------------------------- |
| Template versioning & deprecation   | Controlled rollout                       |
| Loop / table support                | Richer documents (docxtemplater modules) |
| Image injection (signatures, logos) | Branding                                 |
| Watermark / stamping post-PDF       | Compliance                               |
| Async job w/ callback               | Large batch scalability                  |
| S3 / Blob storage output            | Persistence & audit                      |
| Placeholder introspection endpoint  | Client can pre-validate data             |
| i18n formatting layer               | Multi-locale numbers/dates               |

---

## 24. Risk Register (Key)

| Risk                              | Mitigation                                                 |
| --------------------------------- | ---------------------------------------------------------- |
| LibreOffice not installed in prod | Pre-deploy check, fallback path, container image bundling  |
| Template changes break runtime    | Add template validation test in CI extracting placeholders |
| Large payload DoS                 | Body size limits & timeouts                                |
| Temp file leakage                 | Robust `finally` cleanup & periodic janitor script         |

---

## 25. Checklist Before Production

- [ ] Templates registry maintained & validated
- [ ] LibreOffice present and version pinned
- [ ] Health endpoint integrated with monitoring
- [ ] Logging includes correlation ID
- [ ] Security scan for dependencies
- [ ] Load test at expected concurrency

---

## 26. Appendix: Minimal JSON Schema (Ajv)

```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "type": "object",
  "required": ["file_template"],
  "properties": {
    "file_template": { "type": "string", "minLength": 1 },
    "data": { "type": ["object", "null"] },
    "options": {
      "type": "object",
      "properties": {
        "strict": { "type": "boolean" },
        "locale": { "type": "string" }
      },
      "additionalProperties": false
    }
  },
  "additionalProperties": false
}
```

---

## 27. Summary

This guide delivers a modular, secure, and extensible approach for generating PDFs from DOCX templates in an Express.js service. Key pillars: robust template registry, safe placeholder rendering, pluggable conversion layer, and strong operational hygiene (logging, metrics, cleanup). Copy the skeletons, adapt naming, add automated tests & CI validation to ensure template integrity, and iterate towards advanced capabilities (loops, images, async jobs) as needs grow.

---

## 28. Quick Start (Abbreviated)

1. Place DOCX templates in `templates/` & create `templates.json`.
2. Install dependencies (`docxtemplater`, `pizzip`, etc.).
3. Implement `renderDocument` & route.
4. Ensure LibreOffice installed or enable fallback.
5. Test with curl.
6. Add CI test to parse placeholders.

Ready to integrate. 🚀
