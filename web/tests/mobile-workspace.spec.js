import { test, expect } from "@playwright/test";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("clipai-service-consent-v1", JSON.stringify({
      accepted: true,
      version: "2026-12-24-training-required-v2",
      acceptedAt: new Date().toISOString()
    }));
  });
});

test("mobile workspace switches between editor, AI and settings without losing the page", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));

  await page.goto("/", { waitUntil: "networkidle" });

  await expect(page.locator(".mobile-nav")).toBeVisible();
  await expect(page.locator("html")).toHaveAttribute("data-mobile-view", "editor");
  await expect(page.locator(".editor-grid")).toBeVisible();

  await page.locator('.mobile-nav [data-tab="auto"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-mobile-view", "auto");
  await expect(page.locator(".creator-dashboard")).toBeVisible();
  await expect(page.locator(".editor-grid")).toBeHidden();

  await page.locator('.mobile-nav [data-tab="settings"]').click();
  await expect(page.locator("html")).toHaveAttribute("data-mobile-view", "settings");
  await expect(page.locator("#settingsPanel")).toBeVisible();
  await expect(page.locator(".creator-dashboard")).toBeHidden();

  await page.locator('.mobile-nav [data-tab="editor"]').click();
  await expect(page.locator(".editor-grid")).toBeVisible();
  expect(pageErrors).toEqual([]);
});

test("social platform page URLs are explained locally without calling the inactive server endpoint", async ({ page }) => {
  let inactiveEndpointCalled = false;
  await page.route("**/.netlify/functions/inspect-video-url", async route => {
    inactiveEndpointCalled = true;
    await route.fulfill({ status: 501, contentType: "application/json", body: JSON.stringify({ ok: false }) });
  });

  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator("#videoUrlInput").fill("https://www.youtube.com/watch?v=example");
  await page.locator("#inspectUrlBtn").click();

  await expect(page.locator("#urlImportStatus")).toContainText("YouTube");
  await expect(page.locator("#urlImportStatus")).toContainText("يمكنك مشاهدة الفيديو هنا");
  await expect(page.locator("#previewStage iframe.platform-preview-frame")).toBeVisible();
  expect(inactiveEndpointCalled).toBe(false);
});

test("YouTube links open an official in-browser player preview", async ({ page }) => {
  const pageErrors = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator("#videoUrlInput").fill("https://www.youtube.com/watch?v=AbCdEf12345");
  await page.locator("#inspectUrlBtn").click();

  const frame = page.locator("#previewStage iframe.platform-preview-frame");
  await expect(frame).toBeVisible();
  await expect(frame).toHaveAttribute("src", "https://www.youtube-nocookie.com/embed/AbCdEf12345");
  await expect(page.locator("#urlImportStatus")).toContainText("يمكنك مشاهدة الفيديو هنا");
  await expect(page.locator("#urlImportStatus")).toContainText("لقصّه وتصديره");
  expect(pageErrors).toEqual([]);
});

test("Vimeo links open the official Vimeo player in the preview", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator("#videoUrlInput").fill("https://vimeo.com/123456789");
  await page.locator("#inspectUrlBtn").click();
  await expect(page.locator("#previewStage iframe.platform-preview-frame")).toHaveAttribute(
    "src", "https://player.vimeo.com/video/123456789"
  );
});

test("platform preset updates the export aspect ratio", async ({ page }) => {
  await page.goto("/", { waitUntil: "networkidle" });
  await page.locator("#platformPresetSelect").selectOption("vertical-short");
  await expect(page.locator("#aspectSelect")).toHaveValue("9:16");
  await expect(page.locator("#ratioLabel")).toHaveText("9:16");

  await page.locator("#platformPresetSelect").selectOption("youtube-landscape");
  await expect(page.locator("#aspectSelect")).toHaveValue("16:9");
});
