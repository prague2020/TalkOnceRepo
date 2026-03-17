import { chromium } from 'playwright';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const BASE_URL = 'http://localhost:5000';
const OUT_DIR = path.join(__dirname, '..', 'app-store-screenshots');

// Pre-created test data (inserted directly into DB)
const USER1_ID = 'ss-u1-1773736985778';   // Alice_TalkOnce
const USER2_ID = 'ss-u2-1773736985778';   // Bob_TalkOnce
const CONV_ID  = '4efb19a6-abaf-4cbb-b23b-a100f5f11b36';

const DEVICES = [
  { folder: '6.5inch', width: 428, height: 926, scale: 3 },   // 1284×2778 px
  { folder: '5.5inch', width: 414, height: 736, scale: 3 },   // 1242×2208 px
];

async function shot(page, name, device) {
  const dir = path.join(OUT_DIR, device.folder);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.png`);
  await page.screenshot({ path: file, fullPage: false });
  console.log(`  ✓ ${device.folder}/${name}.png`);
}

const CHROME_PATH = '/nix/store/zi4f80l169xlmivz8vja8wlphq74qqk0-chromium-125.0.6422.141/bin/chromium';

async function runForDevice(device) {
  const browser = await chromium.launch({
    headless: true,
    executablePath: CHROME_PATH,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  });
  const ctx = await browser.newContext({
    viewport: { width: device.width, height: device.height },
    deviceScaleFactor: device.scale,
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  });
  const page = await ctx.newPage();

  console.log(`\n📱 ${device.folder} (${device.width * device.scale}×${device.height * device.scale}px)`);

  // ── Screen 1: Landing / Welcome page (not logged in) ──
  await page.goto(BASE_URL, { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  await shot(page, '01-welcome', device);

  // ── Log in by navigating to /app with auth in localStorage ──
  // /app route goes directly to Home component (bypasses LandingPage)
  await page.evaluate((uid) => {
    localStorage.setItem('authUser', JSON.stringify({
      id: uid,
      displayName: 'Alice_TalkOnce',
      isAnonymous: false,
      avatarColor: '217 91% 60%',
    }));
    localStorage.setItem('anonchat_user_id', uid);
  }, USER1_ID);
  await page.goto(`${BASE_URL}/app`, { waitUntil: 'networkidle' });
  await page.waitForTimeout(3000);

  // ── Screen 2: Conversation list ──
  await shot(page, '02-conversations', device);

  // ── Open sidebar Sheet (mobile) via the "View Conversations" button ──
  // This button is visible in the empty chat area on mobile
  const viewConvBtn = page.getByRole('button', { name: /view conversations/i });
  if (await viewConvBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await viewConvBtn.click();
    await page.waitForTimeout(800);
  }

  // ── Screen 3: Friends tab ──
  const friendsTab = page.locator('[data-testid="tab-friends"]');
  if (await friendsTab.isVisible({ timeout: 3000 }).catch(() => false)) {
    await friendsTab.click();
    await page.waitForTimeout(800);
    await shot(page, '03-friends', device);
    await page.locator('[data-testid="tab-conversations"]').click();
    await page.waitForTimeout(500);
  }

  // ── Screen 4: Open wallet panel ──
  const walletBtn = page.locator('[data-testid="button-wallet"]');
  if (await walletBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
    await walletBtn.click();
    await page.waitForTimeout(1500);
    await shot(page, '04-wallet', device);
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  } else {
    console.log(`  ⚠ wallet button not visible`);
  }

  // ── Screen 5: Open the conversation ──
  // First close the sheet if open, then open it again via the same button
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  if (await viewConvBtn.isVisible({ timeout: 1000 }).catch(() => false)) {
    await viewConvBtn.click();
    await page.waitForTimeout(600);
  }
  const convSel = `[data-testid="conversation-item-${CONV_ID}"]`;
  const convFound = await page.locator(convSel).isVisible({ timeout: 3000 }).catch(() => false);
  if (convFound) {
    await page.locator(convSel).click();
  } else {
    await page.locator('[data-testid^="conversation-item-"]').first().click().catch(() => {});
  }
  await page.waitForTimeout(2000);
  await shot(page, '05-chat', device);

  await browser.close();
}

async function main() {
  console.log('📸 Starting App Store screenshot capture...');
  for (const device of DEVICES) {
    await runForDevice(device);
  }
  console.log('\n✅ Done! Screenshots in app-store-screenshots/');
  console.log('  6.5inch/ → 1284×2778 px (iPhone 14 Pro Max)');
  console.log('  5.5inch/ → 1242×2208 px (iPhone 8 Plus)');
}

main().catch(console.error);
