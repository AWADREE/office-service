# Integration Instructions: DOCX -> PDF Rendering Service

This document explains how to copy the provided service files into an existing Express.js project and make them work in different environments (Windows, Linux, Containers).

---

## 1. Prerequisites

| Requirement                    | Notes                                          |
| ------------------------------ | ---------------------------------------------- |
| Node.js >= 18                  | Ensure `node -v` prints 18.x or later          |
| npm or yarn/pnpm               | Any package manager works                      |
| LibreOffice (preferred)        | Needed for highest-fidelity PDF conversion     |
| (Optional) Chrome dependencies | Puppeteer fallback path requires Chromium libs |

### 1.1 Install LibreOffice

Windows (PowerShell):

```powershell
winget install --id=TheDocumentFoundation.LibreOffice -e
# or (if using Chocolatey)
choco install libreoffice --yes
```

Ubuntu / Debian:

```bash
sudo apt-get update && sudo apt-get install -y libreoffice
```

Alpine (container):

```bash
apk add --no-cache libreoffice
```

### 1.2 Verify Installation

```bash
soffice --version
```

If `soffice` is not in PATH on Windows, set `LIBREOFFICE_PATH` to the full path, e.g.:

```
"C:\\Program Files\\LibreOffice\\program\\soffice.exe"
```

### 1.3 Fallback (If LibreOffice Not Available)

LibreOffice is required (no HTML/Chromium fallback in this environment policy).

---

## 2. Copy File Structure

Copy these folders/files into your project root (create them if they don't exist):

```
src/
  routes/documents.ts
  services/
    documentRenderer.ts
    converters/libreOfficeConverter.ts
    converters/htmlFallbackConverter.ts
    template/templateRegistry.ts
    template/placeholderUtils.ts
  utils/
    errors.ts
    logger.ts
    validation.ts
  types/index.d.ts
templates/
  templates.json
  <your .docx templates>
INTEGRATION_INSTRUCTIONS.md
IMPLEMENTATION_GUIDE.md
.env.example
```

If your project already has `src/index.ts` (or `app.ts`), merge the Express route mounting snippet (see Section 4).

---

## 3. Install Dependencies

From project root:

```bash
npm install express docxtemplater pizzip ajv pino uuid dotenv
npm install -D typescript ts-node-dev @types/express @types/node @types/pizzip
```

If you do NOT want fallback HTML->PDF, you may omit `mammoth` and `puppeteer`, and remove related code & env vars.

---

## 4. Wire the Route

In your main server file (e.g., `src/index.ts`):

```ts
import express from "express";
import documentsRouter from "./routes/documents";
import dotenv from "dotenv";
dotenv.config();

const app = express();
app.use(express.json({ limit: "256kb" }));
app.use("/documents", documentsRouter);

app.get("/health", (_req, res) => res.json({ ok: true }));

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Server listening on ${port}`));
```

---

## 5. Environment Variables

Copy `.env.example` to `.env` and adjust:

```
PORT=3000
TEMPLATES_DIR=./templates
LIBREOFFICE_PATH=soffice
ENABLE_FALLBACK_HTML=false
LOG_LEVEL=info
MAX_DOC_SIZE_MB=10
```

Fallback removed: ensure LibreOffice is installed and accessible via `soffice`.

---

## 6. Templates

Place DOCX files into `templates/` and define IDs in `templates/templates.json`:

```json
{
  "employment_contract_v1": {
    "file": "employment_contract_v1.docx",
    "required": ["employeeName", "position", "startDate"]
  }
}
```

---

## 7. Run Locally

Dev mode with auto-reload:

```bash
npm run dev
```

Test request:

```bash
curl -X POST http://localhost:3000/documents/render \
  -H "Content-Type: application/json" \
  -d '{"file_template":"employment_contract_v1","data":{"employeeName":"Jane Doe","position":"Engineer","startDate":"2025-09-01"}}' \
  --output contract.pdf
```

---

## 8. Production Build

```bash
npm run build
npm start
```

Ensure LibreOffice is installed in the image or host. For Docker, add to Dockerfile, e.g. Debian base:

```Dockerfile
RUN apt-get update && apt-get install -y libreoffice && rm -rf /var/lib/apt/lists/*
```

Fallback path removed – LibreOffice install is mandatory.

---

## 9. Windows Notes

If `soffice` not found, set explicit path in `.env`:

```
LIBREOFFICE_PATH="C:\\Program Files\\LibreOffice\\program\\soffice.exe"
```

PowerShell quoting: `setx LIBREOFFICE_PATH "C:\\Program Files\\LibreOffice\\program\\soffice.exe"`

---

## 10. Hardening Checklist

- Enforce body size limit (already in code).
- Monitor temporary directory usage.
- Add a template validation CI step (placeholder detection vs required fields).
- Log structured events (requestId, templateId, durations).

---

## 11. Troubleshooting

| Symptom              | Possible Cause                    | Resolution                                   |
| -------------------- | --------------------------------- | -------------------------------------------- |
| CONVERSION_FAILURE   | LibreOffice missing               | Install or set path; enable fallback         |
| Empty PDF            | Rendering error swallowed         | Check logs for RENDER_FAILURE or strict mode |
| Missing placeholders | Data keys not flattened           | Ensure dot-notation or nested object present |
| Timeout              | Large template or slow conversion | Increase server timeout / optimize template  |

---

## 12. Next Enhancements

- Add loops/images (docxtemplater modules)
- Add watermark post-PDF
- S3 storage & signed URLs
- Async queue for bulk generation

---

## 13. Support

Adapt, extend, or ask for further scaffolding (tests, Dockerfile) as needed.
