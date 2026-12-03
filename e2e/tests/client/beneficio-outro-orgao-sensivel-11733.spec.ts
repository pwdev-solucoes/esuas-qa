import fs from "node:fs";
import path from "node:path";
import { type Browser, expect, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11733 — CA12: benefício de outro órgão SENSÍVEL oculto para quem não tem acesso. Spec MANUAL no project
 * `chromium-tenant`, 3 logins: técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*` — não vê o registro nem o nome, e o
 * show responde 404), técnico do CREAS que acompanha a família (`E2E_CLIENT_CREAS_OPERADOR_*`) e Master
 * (`E2E_CLIENT_MASTER_*`) — os dois veem. Massa: `E2EExternalBenefits11733Seeder` (família …11733005 referenciada no
 * CRAS Centro, PAEFI vigente no CREAS, registro …11733105 do "Auxílio outro órgão sensível E2E 11733" feito pelo
 * CREAS). Nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11733-beneficio-outro-orgao-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? "http://localhost:8090";
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11733-beneficio-outro-orgao-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011733${String(n).padStart(3, "0")}`;
const FAMILY = id(5);
const RECORD = id(105);
const SENSITIVE = "Auxílio outro órgão sensível E2E 11733";

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

async function shot(page: Page, name: string): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function login(browser: Browser, prefix: string): Promise<Page> {
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(`${prefix}_CPF`), credential(`${prefix}_PASSWORD`), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(page);
  return page;
}

async function openIntake(page: Page): Promise<void> {
  await page.goto(`/app/cadastros/familias/${FAMILY}?tab=ingresso`);
  await dismissPlatformUpdates(page);
  await expect(page.locator('[data-testid="external-benefits-block"]:visible').first()).toBeVisible({ timeout: 15_000 });
  // A lista (ou o vazio) precisa ter carregado antes de provar a ausência.
  await expect(
    page.locator('[data-testid="external-benefits-list"]:visible, [data-testid="external-benefits-empty"]:visible').first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(700);
}

async function show(page: Page) {
  const xsrf = (await page.context().cookies()).find((c) => c.name === "XSRF-TOKEN");
  return page.request.get(`${API_BASE}/api/client/families/${FAMILY}/external-benefits/${RECORD}`, {
    headers: {
      Accept: "application/json",
      Origin: BASE!,
      Referer: `${BASE}/app`,
      "X-Requested-With": "XMLHttpRequest",
      "X-Tenant-UUID": TENANT_UUID,
      "X-XSRF-TOKEN": xsrf ? decodeURIComponent(xsrf.value) : "",
    },
  });
}

const sensitiveCard = (page: Page) =>
  page.locator('[data-testid="external-benefit-card"]:visible').filter({ hasText: SENSITIVE });

test.describe("HU #11733 — CA12 benefício sensível (CRAS, CREAS e Master)", () => {
  test("CA12 — login 1, CRAS de referência: não vê o registro nem o nome (a evidência é a ausência); show ⇒ 404", async ({
    browser,
  }) => {
    const page = await login(browser, "E2E_CLIENT_OPERADOR");
    try {
      await openIntake(page);
      await expect(sensitiveCard(page)).toHaveCount(0);
      await expect(page.locator('[data-testid="external-benefits-block"]:visible').first()).not.toContainText(SENSITIVE);
      await page.locator('[data-testid="external-benefits-block"]:visible').first().scrollIntoViewIfNeeded();
      await shot(page, "ca12-cras-sem-o-registro");

      const res = await show(page);
      expect(res.status(), "show do registro sensível pelo CRAS").toBe(404);
      expect(await res.text()).not.toContain(SENSITIVE);
      if (process.env.CAPTURE_EVIDENCE === "1") {
        await fs.promises.mkdir(SHOTS, { recursive: true });
        await fs.promises.writeFile(
          path.join(SHOTS, "ca12-cras-404.json"),
          JSON.stringify({ status: res.status(), body: JSON.parse((await res.text()) || "{}") }, null, 2),
        );
      }
    } finally {
      await page.close();
    }
  });

  test("CA12 — login 2, CREAS que acompanha a família: vê o registro", async ({ browser }) => {
    const page = await login(browser, "E2E_CLIENT_CREAS_OPERADOR");
    try {
      await openIntake(page);
      const record = sensitiveCard(page).first();
      await expect(record).toBeVisible();
      await expect(record.locator('[data-testid="external-benefit-status"]')).toHaveText("Recebe");
      await record.scrollIntoViewIfNeeded();
      await shot(page, "ca12-creas-ve-o-registro");
      expect((await show(page)).status(), "show pelo CREAS").toBe(200);
    } finally {
      await page.close();
    }
  });

  test("CA12 — login 3, Master: vê o registro", async ({ browser }) => {
    const page = await login(browser, "E2E_CLIENT_MASTER");
    try {
      await openIntake(page);
      const record = sensitiveCard(page).first();
      await expect(record).toBeVisible();
      await record.scrollIntoViewIfNeeded();
      await shot(page, "ca12-master-ve-o-registro");
      expect((await show(page)).status(), "show pelo Master").toBe(200);
    } finally {
      await page.close();
    }
  });
});
