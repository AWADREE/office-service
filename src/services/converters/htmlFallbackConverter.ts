import mammoth from "mammoth";
import puppeteer from "puppeteer";

export async function fallbackHtmlConversion(
  docxBuffer: Buffer
): Promise<Buffer> {
  const { value: html } = await mammoth.convertToHtml({ buffer: docxBuffer });
  const browser = await puppeteer.launch({
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "networkidle0" });
    return await page.pdf({ format: "A4" });
  } finally {
    await browser.close();
  }
}
