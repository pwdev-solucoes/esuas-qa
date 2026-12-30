import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11820 — Painel de Revisão de Benefícios: sensível (CA08) e acesso (CA10). Spec MANUAL no project
 * `chromium-tenant`, quatro sessões sequenciais (`throttle:6,1` do login: um login por sessão):
 *
 * 1) Técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*`): a família …008 é referenciada no CRAS Centro, mas a concessão
 *    SENSÍVEL foi registrada pelo CREAS ⇒ a linha não aparece (a evidência é a ausência), e o quadro continua contando a
 *    concessão, sem identificar a família; o item "Revisão de Benefícios" está no menu;
 * 2) Técnico do CREAS (`E2E_CLIENT_CREAS_OPERADOR_*`): vê a linha do sensível (unidade que registrou);
 * 3) Operador sem lotação técnica (`E2E_CLIENT_ADMIN_STAFF_*`): sem item de menu e, pela URL, o estado de acesso
 *    `no_technical_assignment` (CA10);
 * 4) Usuário sem o acesso ao prontuário (`E2E_CLIENT_BENEFIT_MANAGER_*`): pela URL, o estado `missing_addon`.
 *
 * Massa: `E2EBenefitReviewPanel11820Seeder` (nada é gravado aqui). Credenciais só por variável de ambiente; nenhum CPF,
 * senha ou nome real. Com CAPTURE_EVIDENCE=1 grava prints em
 * `e2e/reports/11820-painel-revisao-beneficios-acceptance/screenshots/`.
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11820-painel-revisao-beneficios-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011820${String(n).padStart(3, "0")}`;
const S1 = id(13);
const SENSITIVE_NAME = "Auxílio sensível E2E 11820";
const SENSITIVE_RECORD = "E2E-1182008";
const PANEL = "/app/cadastros/revisao-beneficios";

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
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

async function loginPage(browser: Browser, cpfVar: string, pwdVar: string): Promise<Page> {
  const page = await browser.newPage({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
  await page.goto("/auth/login");
  await loginAsTenantUser(page, credential(cpfVar), credential(pwdVar), { tenantUuid: TENANT_UUID });
  await dismissPlatformUpdates(page);
  return page;
}

/** Abre o painel e devolve o JSON (texto) da relação e o status da resposta. */
async function openPanel(page: Page, query = ""): Promise<{ status: number; body: string }> {
  const rows = page.waitForResponse(
    (r) => r.url().includes("/benefit-review-panel/rows") && r.request().method() === "GET",
  );
  await page.goto(`${PANEL}${query}`);
  await dismissPlatformUpdates(page);
  const res = await rows;
  await page.waitForTimeout(1_000);
  return { status: res.status(), body: await res.text() };
}

const menuItem = (page: Page) => page.locator("nav").getByRole("button", { name: /Revisão de Benefícios/ });
const sensitiveRow = (page: Page) =>
  page.locator(`[data-testid="benefit-review-row"][data-record="${id(108)}"]`);

test.describe("HU #11820 — Painel de Revisão de Benefícios: sensível e acesso", () => {
  test.skip(!BASE, "Defina CLIENT_BASE_URL no ambiente do E2E.");

  test("CA08 — técnico do CRAS Centro: a linha do sensível não aparece e o quadro continua contando", async ({
    browser,
  }) => {
    const cras = await loginPage(browser, "E2E_CLIENT_OPERADOR_CPF", "E2E_CLIENT_OPERADOR_PASSWORD");
    try {
      await expect(menuItem(cras)).toBeVisible();
      const expiring = cras.waitForResponse((r) => r.url().includes("/benefit-review-panel/expiring"));
      const all = await openPanel(cras);
      expect(all.status).toBe(200);
      expect(all.body).not.toContain(SENSITIVE_NAME);
      expect(all.body).not.toContain(id(108));
      await expect(cras.locator('[data-testid="benefit-review-table"]')).toBeVisible();
      await expect(sensitiveRow(cras)).toHaveCount(0);

      // O quadro é municipal: conta a concessão sensível, sem nome nem prontuário da família.
      const board = (await (await expiring).json()).data as { benefit: { uuid: string }; families: number }[];
      expect(board.find((b) => b.benefit.uuid === S1)?.families).toBe(1);
      const card = cras.locator(`[data-testid="benefit-expiring-card"][data-benefit-uuid="${S1}"]`);
      await expect(card.locator('[data-testid="benefit-expiring-families"]')).toHaveText("1 família");
      const boardText = await cras.locator('[data-testid="benefit-expiring-board"]').innerText();
      expect(boardText).not.toContain(SENSITIVE_RECORD);
      expect(boardText).not.toMatch(/Responsável/);
      await shot(cras, "CA08-cras-quadro-conta-sensivel");

      await cras.locator('[data-testid="benefit-review-table"]').evaluate((el) => el.scrollIntoView({ block: "start" }));
      await shot(cras, "CA08-cras-relacao-sem-sensivel");

      // A busca pelo prontuário da família também não acha a linha.
      const filtered = await openPanel(cras, `?q=${SENSITIVE_RECORD}`);
      expect(JSON.parse(filtered.body).data).toHaveLength(0);
      await expect(cras.locator('[data-testid="benefit-review-empty"]')).toContainText("Nenhum registro com estes filtros.");
      // O nome do benefício só aparece no card do quadro (D13), nunca numa linha da relação.
      await expect(cras.locator('[data-testid="benefit-review-row"]')).toHaveCount(0);
      await shot(cras, "CA08-cras-busca-sem-sensivel");
    } finally {
      await cras.close();
    }
  });

  test("CA08 — técnico do CREAS (unidade que registrou) vê a linha do sensível", async ({ browser }) => {
    const creas = await loginPage(browser, "E2E_CLIENT_CREAS_OPERADOR_CPF", "E2E_CLIENT_CREAS_OPERADOR_PASSWORD");
    try {
      const res = await openPanel(creas, `?q=${SENSITIVE_RECORD}`);
      expect(res.status).toBe(200);
      expect(JSON.parse(res.body).data.map((r: { record_uuid: string }) => r.record_uuid)).toEqual([id(108)]);
      await expect(sensitiveRow(creas)).toBeVisible();
      await expect(sensitiveRow(creas)).toContainText(SENSITIVE_NAME);
      await shot(creas, "CA08-creas-ve-sensivel");
    } finally {
      await creas.close();
    }
  });

  test("CA10 — Operador sem lotação técnica: sem item de menu e estado de acesso pela URL", async ({ browser }) => {
    const staff = await loginPage(browser, "E2E_CLIENT_ADMIN_STAFF_CPF", "E2E_CLIENT_ADMIN_STAFF_PASSWORD");
    try {
      await expect(staff.locator("nav.overflow-y-auto")).toBeVisible();
      await expect(menuItem(staff)).toHaveCount(0);
      await staff.locator("nav.overflow-y-auto").evaluate((el) => el.scrollTo(0, el.scrollHeight));
      await shot(staff, "CA10-sem-item-no-menu");

      const res = await openPanel(staff);
      expect(res.status).toBe(403);
      expect(JSON.parse(res.body).error_code).toBe("no_technical_assignment");
      const denied = staff.locator('[data-testid="benefit-review-panel-denied"]');
      await expect(denied).toHaveAttribute("data-reason", "no_technical_assignment");
      await expect(staff.locator('[data-testid="benefit-review-denied-text"]')).toHaveText(
        "O painel de revisão de benefícios é dos técnicos com lotação vigente e do Master.",
      );
      await expect(staff.locator('[data-testid="benefit-review-row"]')).toHaveCount(0);
      await expect(staff.locator('[data-testid="benefit-expiring-board"]')).toHaveCount(0);
      await shot(staff, "CA10-sem-lotacao-tecnica-pela-url");
    } finally {
      await staff.close();
    }
  });

  test("CA10 — usuário sem o acesso ao prontuário: estado missing_addon pela URL", async ({ browser }) => {
    const manager = await loginPage(
      browser,
      "E2E_CLIENT_BENEFIT_MANAGER_CPF",
      "E2E_CLIENT_BENEFIT_MANAGER_PASSWORD",
    );
    try {
      await expect(menuItem(manager)).toHaveCount(0);
      const res = await openPanel(manager);
      expect(res.status).toBe(403);
      const denied = manager.locator('[data-testid="benefit-review-panel-denied"]');
      await expect(denied).toHaveAttribute("data-reason", "missing_addon");
      await expect(manager.locator('[data-testid="benefit-review-denied-text"]')).toHaveText(
        "Este painel mostra famílias e exige o acesso ao prontuário familiar.",
      );
      await expect(manager.locator('[data-testid="benefit-review-row"]')).toHaveCount(0);
      await shot(manager, "CA10-sem-acesso-ao-prontuario-pela-url");
    } finally {
      await manager.close();
    }
  });
});
