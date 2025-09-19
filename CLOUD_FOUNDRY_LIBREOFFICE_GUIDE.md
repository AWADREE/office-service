# Cloud Foundry Deployment Guide (LibreOffice + Node DOCX->PDF Service)

This guide shows two approaches to run the rendering service with LibreOffice in Cloud Foundry (CF):

1. Docker Image (recommended for predictable environment)
2. Buildpack-based (Node.js + Apt buildpack)

Choose the method that matches your platform policies.

---

## 1. Key Considerations in Cloud Foundry

| Topic        | Notes                                                                                                             |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| Ephemeral FS | `/tmp` is writable; use it for temp DOCX/PDF files. Do not rely on persistence.                                   |
| Memory       | LibreOffice processes can momentarily spike (150–300 MB). Allocate instance memory accordingly (512M–1G typical). |
| Disk Quota   | LibreOffice adds ~0.7–1.2 GB uncompressed. Ensure sufficient disk quota (or slim via partial packages).           |
| Concurrency  | Avoid too many parallel conversions per instance; consider one conversion at a time or small worker pool.         |
| Health       | Expose `/health` endpoint (already in service) for CF health checks.                                              |
| Scaling      | Scale horizontally: `cf scale app-name -i <n>`. Each instance independent.                                        |
| Fonts        | Install needed fonts for correct PDF rendering (e.g., CJK, Arabic).                                               |

---

## 2. Environment Variables

Add to `manifest.yml` or CF user-provided vars:

```
LIBREOFFICE_PATH=soffice
TEMPLATES_DIR=./templates
LOG_LEVEL=info
MAX_DOC_SIZE_MB=10
```

If LibreOffice lives at a different path in custom images, update `LIBREOFFICE_PATH` accordingly.

---

## 3. Option A: Docker Image Deployment (Recommended)

### 3.1 Dockerfile (Multi-Stage Example)

```Dockerfile
# Stage 1: Build Node app
FROM node:20-bookworm AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY tsconfig.json ./
COPY src ./src
COPY templates ./templates
RUN npm run build

# Stage 2: Runtime with LibreOffice
FROM node:20-bookworm
# Install LibreOffice (core + writer) and fonts
RUN apt-get update && \
    apt-get install -y --no-install-recommends libreoffice libreoffice-writer fonts-dejavu fontconfig && \
    rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    TEMPLATES_DIR=./templates \
    LIBREOFFICE_PATH=soffice \

WORKDIR /app
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
COPY templates ./templates
COPY package*.json ./

# Non-root user (optional hardening)
RUN useradd -ms /bin/bash nodeapp
USER nodeapp

EXPOSE 3000
CMD ["node", "dist/index.js"]
```

### 3.2 Build & Push

```bash
docker build -t your-registry/lo-render:latest .
docker push your-registry/lo-render:latest
cf push docx-render-service --docker-image your-registry/lo-render:latest -m 1G --no-start
cf set-env docx-render-service LOG_LEVEL info
cf start docx-render-service
```

### 3.3 Manifest (Optional)

`manifest.yml`:

```yaml
applications:
  - name: docx-render-service
    memory: 1G
    instances: 1
    timeout: 120
    env:
      LOG_LEVEL: info
```

Deploy with manifest (after `cf push` without `--docker-image` you can specify `docker` section):

```yaml
applications:
  - name: docx-render-service
    docker:
      image: your-registry/lo-render:latest
    memory: 1G
    instances: 1
    env:
      LIBREOFFICE_PATH: soffice
```

---

## 4. Option B: Buildpack Approach (No Custom Docker Image)

Use the Node.js buildpack + the Apt buildpack to install LibreOffice packages.

### 4.1 Enable Multiple Buildpacks Order

Check current buildpacks:

```bash
cf buildpacks
```

Ensure `apt` buildpack is available (some CF installations call it `paketo-apt-buildpack` or `Apt Buildpack`).

### 4.2 Create `Aptfile`

In project root create `Aptfile` with required packages:

```
libreoffice
libreoffice-writer
fonts-dejavu
fontconfig
```

(You can add language-specific or CJK fonts: `fonts-noto-cjk`.)

### 4.3 manifest.yml Example

```yaml
applications:
  - name: docx-render-service
    memory: 1G
    instances: 1
    disk_quota: 2G
    buildpacks:
      - https://github.com/cloudfoundry/apt-buildpack
      - nodejs_buildpack
    command: node dist/index.js
    env:
      NODE_ENV: production
      LIBREOFFICE_PATH: soffice
```

### 4.4 Deployment Steps

```bash
# Install dependencies, build locally
npm ci
npm run build
cf push -f manifest.yml
```

During staging, the apt buildpack will install LibreOffice into the slug. Slug size grows significantly; verify limits.

### 4.5 Pros / Cons

| Pros                            | Cons                                   |
| ------------------------------- | -------------------------------------- |
| No custom Docker image pipeline | Larger slug size + slower staging      |
| Simpler CF-native workflow      | Potential buildpack update differences |
| Fewer registries to manage      | Less control over package versions     |

---

## 5. Health & Verification

### 5.1 Basic Check

After deployment:

```bash
curl https://<app-domain>/health
```

Expected JSON:

```json
{ "ok": true, "libreOffice": true }
```

`libreOffice` may be false if detection failed—confirm path or installation.

### 5.2 Conversion Smoke Test

```bash
curl -X POST https://<app-domain>/documents/render \
  -H "Content-Type: application/json" \
  -d '{"file_template":"employment_contract_v1","data":{"employeeName":"Test","position":"QA","startDate":"2025-09-01"}}' \
  --output test.pdf
```

Open `test.pdf` to validate formatting.

---

## 6. Fonts & Localization

| Need           | Action                                                                                 |
| -------------- | -------------------------------------------------------------------------------------- |
| CJK glyphs     | Add `fonts-noto-cjk` to Aptfile / Dockerfile                                           |
| Arabic/Hebrew  | Add `fonts-noto-unhinted` or specific language packs                                   |
| Corporate font | COPY the font (e.g., `COPY fonts/*.ttf /usr/local/share/fonts/`) then `fc-cache -f -v` |

Missing glyphs show as blocks/tofu — ensure required fonts included.

---

## 7. Temp Directory Management

CF provides writable `/tmp` space. The service already uses `os.tmpdir()`. Ensure:

- Cleanup of intermediate DOCX is done (implemented in `finally`).
- Large concurrency may fill `/tmp`; consider a scheduled cleanup or limit concurrency.

---

## 8. Scaling & Performance

| Strategy          | Detail                                                                                                      |
| ----------------- | ----------------------------------------------------------------------------------------------------------- |
| Horizontal scale  | Increase instances (`cf scale -i`).                                                                         |
| Instance size     | If frequent conversions: start with 1G memory.                                                              |
| Concurrency limit | Use a simple queue or semaphore if load spikes to avoid multiple LibreOffice processes saturating memory.   |
| Cold start        | LibreOffice child process spawn costs ~300–600ms. Warm caches by performing a dummy conversion post-deploy. |

---

## 9. Security & Compliance

| Concern                      | Mitigation                                                           |
| ---------------------------- | -------------------------------------------------------------------- |
| Large slug/image             | Periodically update & prune packages.                                |
| Vulnerable packages          | Use `apt-get update` right before install; regularly rebuild images. |
| Arbitrary template injection | Registry whitelist enforced.                                         |
| Sensitive data in PDFs       | Avoid logging placeholders or full data objects.                     |

---

## 10. Troubleshooting

| Symptom                           | Possible Cause                                          | Fix                                                    |
| --------------------------------- | ------------------------------------------------------- | ------------------------------------------------------ |
| `CONVERSION_FAILURE`              | `soffice` missing                                       | Verify install or path variable.                       |
| High memory kill (OOM)            | Too many parallel conversions                           | Add semaphore / reduce concurrency / raise memory.     |
| Slug too large                    | LibreOffice + fonts heavy                               | Remove unneeded packages; use Docker option.           |
| Missing glyphs                    | Font not installed                                      | Add specific font packages.                            |
| Health shows `libreOffice: false` | Detection ran before install path in buildpack scenario | Manually test `cf ssh` + `which soffice`; restart app. |

---

## 11. Optional: Fallback Only Mode

LibreOffice is mandatory for conversion; no Chromium-based fallback is included in this deployment profile.

---

## 12. Example Combined manifest.yml (Docker Image)

```yaml
applications:
  - name: docx-render-service
    docker:
      image: your-registry/lo-render:latest
    instances: 2
    memory: 1G
    env:
      LOG_LEVEL: info
      LIBREOFFICE_PATH: soffice
```

---

## 13. Next Enhancements

- Add Prometheus sidecar / metrics endpoint.
- Implement a conversion queue for smoother memory usage.
- Add readiness endpoint that performs a tiny dry-run conversion.
- Use private package mirror for deterministic LibreOffice version pinning.

---

## 14. Quick Checklist

- [ ] Pick deployment method (Docker vs Buildpack)
- [ ] Install LibreOffice packages or include in image
- [ ] Set env vars in manifest
- [ ] Confirm `/health` returns `libreOffice: true`
- [ ] Run sample conversion
- [ ] Scale instances if needed

---

**You now have a clear path to run the service with LibreOffice on Cloud Foundry.**
