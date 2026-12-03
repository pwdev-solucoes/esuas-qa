import fs from "node:fs";
import path from "node:path";
import { type Browser, type BrowserContext, expect, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11730 — CA08: o município não vê a lista de critérios sem verificação automática. Spec MANUAL no project
 * `chromium-tenant`, 1 login do Master do município A (`E2E_CLIENT_MASTER_CPF`/`_PASSWORD`). A evidência é a
 * AUSÊNCIA: o menu do tenant não tem "Critérios sem verificação automática" nem nada com "critério", e a rota
 * `/app/descriptive-criteria` cai em "Página não encontrada". Nenhum CPF, senha ou nome real aqui. Com
 * CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11730-criterios-sem-verificacao-automatica-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11730-criterios-sem-verificacao-automatica-acceptance/screenshots",
);

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

async function loginMaster(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  await page.goto("/auth/login");
  await loginAsTenantUser(
    page,
    credential("E2E_CLIENT_MASTER_CPF"),
    credential("E2E_CLIENT_MASTER_PASSWORD"),
    { tenantUuid: TENANT_UUID },
  );
  await dismissPlatformUpdates(page);
  await expect(page).toHaveURL(/\/app/);
  return { context, page };
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

test.describe("HU #11730 — o município não vê a lista de critérios (CA08, a evidência é a ausência)", () => {
  test("CA08 — menu do Master sem a lista nem nada com \"critério\"; rota direta é página não encontrada", async ({ browser }) => {
    const { context, page } = await loginMaster(browser);
    try {
      await page.goto("/app");
      await page.waitForLoadState("networkidle");
      await dismissPlatformUpdates(page);

      const sidebar = page.locator("aside").first();
      await expect(sidebar).toBeVisible();
      await expect(sidebar.getByText("Critérios sem verificação automática")).toHaveCount(0);
      await expect(sidebar.getByText(/crit[ée]rio/i)).toHaveCount(0);
      await expect(page.locator('a[href*="descriptive-criteria"]')).toHaveCount(0);
      await shot(page, "CA08-menu-do-municipio-sem-a-lista");

      await page.goto("/app/descriptive-criteria");
      await dismissPlatformUpdates(page);
      await expect(page.getByRole("heading", { name: "Página não encontrada" })).toBeVisible({ timeout: 10_000 });
      await shot(page, "CA08-rota-direta-pagina-nao-encontrada");
    } finally {
      await context.close();
    }
  });
});
