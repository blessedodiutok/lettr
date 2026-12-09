// Stage B through the real UI, using the seeded sample accounts:
// a visitor browses homes and land for sale, an agent lists a home for sale and
// pays the listing fee, a buyer enquires (no offers or payment on a sale) and
// reports it, an admin dismisses the report, and the agent features the listing.
// Needs the API seeded with prisma/seed.ts and running without Paystack keys.

import { expect, type Browser, type Page, test } from "@playwright/test";
import path from "node:path";

const FIXTURES = process.env.E2E_FIXTURES ?? path.join(__dirname, "fixtures");
const SHOTS = process.env.E2E_SHOTS;
const PASSWORD = "Lettr@2024!";
const RUN = Date.now().toString(36);

async function shot(page: Page, name: string) {
  if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
}

async function logIn(browser: Browser, email: string, home: RegExp) {
  const page = await (await browser.newContext()).newPage();
  await page.goto("/auth/login");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(PASSWORD);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(home);
  return page;
}

async function simulatePayment(page: Page) {
  await expect(page).toHaveURL(/\/checkout\/simulate/);
  await page.getByRole("button", { name: "Simulate a successful payment" }).click();
  await expect(page.getByRole("heading", { name: "Payment received" })).toBeVisible();
}

test("visitors browse homes and land for sale", async ({ page }) => {
  await page.goto("/listings");
  await expect(page.getByRole("heading", { name: "Homes to rent" })).toBeVisible();
  await expect(page.getByText("prices are per year")).toBeVisible();

  await page.getByRole("tab", { name: "Buy" }).click();
  await expect(page.getByRole("heading", { name: "Homes for sale" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Featured" })).toBeVisible();
  await expect(page.getByRole("link", { name: "3-bedroom terrace house, Gwarinpa" })).toBeVisible();
  await shot(page, "m10-buy");

  await page.getByRole("tab", { name: "Land" }).click();
  await expect(page.getByRole("heading", { name: "Land for sale" })).toBeVisible();
  await page.getByRole("link", { name: "1,200 sqm commercial plot, Lugbe" }).click();
  await expect(page.getByRole("heading", { name: "Before you pay anything" })).toBeVisible();
  await expect(page.getByText("Title document reviewed")).toBeVisible();
  await expect(page.locator("#booking").getByText("Asking price")).toBeVisible();
  await expect(page.getByText("Total to move in")).toHaveCount(0);
  await shot(page, "m11-land-detail");
});

test("an agent sells a home: listing fee, enquiry, report, promotion", async ({ browser }) => {
  // ── Agent lists a home for sale. Their first sale was free, so this one needs the fee.
  const agent = await logIn(browser, "bisi@lettr-test.com", /\/landlord\/dashboard/);
  const title = `Sale test duplex ${RUN}`;
  await agent.goto("/landlord/listings/new");
  await agent.getByRole("radio", { name: /A home for sale/ }).click();
  await agent.getByLabel("Listing title").fill(title);
  await agent.getByLabel("Home type").selectOption("DUPLEX");
  await agent.getByLabel("Street address").fill(`${RUN} Test Crescent, Ikate`);
  await agent.getByLabel("Neighbourhood").fill("Ikate");
  await agent.getByLabel("Local government area").fill("Eti-Osa");
  await agent.getByLabel("Description").fill("Newly finished four-bedroom duplex with a family lounge, fitted kitchen, boys' quarters and parking for three cars.");
  await agent.getByLabel("Bathrooms").fill("4");
  await agent.getByLabel("Toilets").fill("5");
  await agent.getByLabel("Asking price").fill("120000000");
  await agent.getByLabel("Title document").selectOption("GOVERNORS_CONSENT");
  await agent.getByLabel(/authority to sell it/).check();
  await shot(agent, "m20-sale-editor");
  await agent.getByRole("button", { name: "Save and add photos" }).click();
  await expect(agent).toHaveURL(/\/landlord\/listings\/.+\/edit/);
  const listingId = agent.url().match(/listings\/([^/]+)\/edit/)![1];

  await agent.locator('input[type="file"][accept*="image/jpeg"]').setInputFiles([path.join(FIXTURES, "flat.jpg")]);
  await expect(agent.getByText("1 photo added")).toBeVisible();
  await agent.reload();
  await agent.getByRole("button", { name: /Pay ₦10,000 and publish/ }).click();
  await agent.getByRole("dialog").getByRole("button", { name: /Pay ₦10,000/ }).click();
  await simulatePayment(agent);
  await agent.getByRole("link", { name: "Back to your listings" }).click();
  await expect(agent.getByRole("link", { name: title })).toBeVisible();
  await shot(agent, "m21-agent-listings");

  // ── A buyer enquires. Sales have no offer or payment step.
  const buyer = await logIn(browser, "tunde@lettr-test.com", /\/dashboard/);
  await buyer.goto(`/listings/${listingId}`);
  await expect(buyer.getByRole("heading", { name: title })).toBeVisible();
  await expect(buyer.getByText("Open to offers").or(buyer.getByText("Price is fixed")).first()).toBeVisible();
  await buyer.getByRole("button", { name: /Message Bisi/ }).click();
  await buyer.getByRole("dialog").getByRole("button", { name: "Send message" }).click();
  await expect(buyer).toHaveURL(/\/messages\/.+/);
  const thread = buyer.url();

  await agent.goto(thread);
  await expect(agent.getByRole("heading", { name: title }).or(agent.getByText(title)).first()).toBeVisible();
  await expect(agent.getByRole("button", { name: "Offer the home" })).toHaveCount(0);

  // ── The buyer reports it; an admin looks and dismisses.
  await buyer.goto(`/listings/${listingId}`);
  await buyer.getByRole("button", { name: "Report this listing" }).click();
  await buyer.getByRole("dialog").getByLabel("What's wrong?").selectOption("MISLEADING");
  await buyer.getByRole("dialog").getByRole("button", { name: "Send report" }).click();
  await expect(buyer.getByText("Thanks. Lettr will look into it.")).toBeVisible();

  const admin = await logIn(browser, "admin@lettr-test.com", /\/admin/);
  await admin.goto("/admin/reports");
  const row = admin.getByRole("row").filter({ hasText: title });
  await expect(row).toBeVisible();
  await shot(admin, "m30-admin-reports");
  await row.getByRole("button", { name: "Dismiss" }).click();
  await admin.getByRole("dialog").getByRole("textbox").fill("Checked the photos with the agent; they match the property.");
  await admin.getByRole("dialog").getByRole("button", { name: "Dismiss" }).click();
  await expect(admin.getByRole("row").filter({ hasText: title })).toHaveCount(0);

  // ── The agent features the listing for 7 days.
  await agent.goto("/landlord/listings");
  await agent.getByRole("button", { name: `Actions for ${title}` }).click();
  await agent.getByRole("menuitem", { name: "Feature this listing" }).click();
  await agent.getByRole("dialog").getByText("Featured for 7 days").click();
  await agent.getByRole("dialog").getByRole("button", { name: /Pay ₦7,500/ }).click();
  await simulatePayment(agent);
  await expect(agent.getByText(/featured until/i)).toBeVisible();

  await admin.goto("/admin/marketplace");
  await expect(admin.getByRole("row").filter({ hasText: title }).first()).toBeVisible();
});
