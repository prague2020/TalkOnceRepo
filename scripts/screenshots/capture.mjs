import { chromium } from "playwright";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const outDir = path.join(__dirname, "..", "..", "attached_assets", "screenshots");
fs.mkdirSync(outDir, { recursive: true });

const files = [
  { html: "1-conversations.html", out: "1-conversations.png" },
  { html: "2-chat.html", out: "2-chat.png" },
  { html: "3-stories.html", out: "3-stories.png" },
  { html: "4-wallet.html", out: "4-wallet.png" },
  { html: "5-settings.html", out: "5-settings.png" },
];

const WIDTH = 1290;
const HEIGHT = 2796;

const run = async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: WIDTH, height: HEIGHT },
    deviceScaleFactor: 1,
  });

  for (const f of files) {
    const filePath = path.join(__dirname, f.html);
    await page.goto(`file://${filePath}`);
    await page.waitForTimeout(300);
    const outPath = path.join(outDir, f.out);
    await page.screenshot({ path: outPath, clip: { x: 0, y: 0, width: WIDTH, height: HEIGHT } });
    console.log(`Saved ${outPath}`);
  }

  await browser.close();
};

run();
