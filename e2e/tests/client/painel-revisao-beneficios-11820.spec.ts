import fs from "node:fs";
import path from "node:path";
import { expect, type Browser, type Locator, type Page, test } from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11820 — Painel de Revisão de Benefícios (CA01–CA07, CA09; CA08 do lado do Master). Spec MANUAL no project
 * `chromium-tenant`, três sessões sequenciais (`throttle:6,1` do login: um login por sessão):
 *
 * 1) Master (`E2E_CLIENT_MASTER_*`): quadro de vigência próxima (CA01), ordem (CA02), dois motivos numa linha (CA03),
 *    solicitação em atraso (CA04), relação filtrada × prontuário (CA05), registrar "Mantém" e a linha sair (CA06),
 *    a família do CREAS e o sensível visíveis ao Master (CA07/CA08), filtro por bairro (CA09);
 * 2) Técnico do CRAS Centro (`E2E_CLIENT_OPERADOR_*`): a família ligada só ao CREAS não aparece (CA07);
 * 3) Técnico do CREAS Sul (`E2E_CLIENT_CREAS_SUL_TECNICO_*`): nada no recorte ⇒ vazio sem filtro.
 *
 * Massa: `E2EBenefitReviewPanel11820Seeder` (datas relativas a hoje; REAPLICAR antes de cada rodada: o CA06 grava uma
 * revisão). Credenciais só por variável de ambiente; nenhum CPF, senha ou nome real. Com CAPTURE_EVIDENCE=1 grava os
 * prints em `e2e/reports/11820-painel-revisao-beneficios-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const SHOTS = path.resolve(__dirname, "../../../../e2e/reports/11820-painel-revisao-beneficios-acceptance/screenshots");
const id = (n: number) => `00000000-0000-4000-8000-000011820${String(n).padStart(3, "0")}`;
const record = (n: number) => `E2E-11820${String(n).padStart(2, "0")}`;
const [P1, P2, S1, E1] = [id(11), id(12), id(13), id(14)];
const UNIT_NAME = "E2E CRAS Revisão 11820";
const PANEL = "/app/cadastros/revisao-beneficios";

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 }, locale: "pt-BR" });
test.describe.configure({ mode: "serial" });

type Row = { record_uuid: string; days_to_due: number; reasons: { code: string }[]; family: { record_number: string } };

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

const br = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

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

/** Abre o painel (com a query) e devolve as linhas da API. */
async function openPanel(page: Page, query = ""): Promise<Row[]> {
  const rows = page.waitForResponse(
    (r) => r.url().includes("/benefit-review-panel/rows") && r.request().method() === "GET",
  );
  await page.goto(`${PANEL}${query}`);
  await dismissPlatformUpdates(page);
  const res = await rows;
  expect(res.status()).toBe(200);
  await expect(
    page.locator('[data-testid="benefit-review-table"], [data-testid="benefit-review-empty"]').first(),
  ).toBeVisible({ timeout: 15_000 });
  await page.waitForTimeout(800);
  return (await res.json()).data as Row[];
}

const row = (page: Page, n: number): Locator =>
  page.locator(`[data-testid="benefit-review-row"][data-record="${id(n)}"]`);
const codes = (r: Row | undefined) => (r?.reasons ?? []).map((x) => x.code).sort();

async function focus(locator: Locator): Promise<void> {
  await locator.scrollIntoViewIfNeeded();
  await locator.evaluate((el) => el.scrollIntoView({ block: "center" }));
}

test.describe("HU #11820 — Painel de Revisão de Benefícios (Master, CRAS Centro e CREAS Sul)", () => {
  test.skip(!BASE, "Defina CLIENT_BASE_URL no ambiente do E2E.");

  let master: Page;

  test.beforeAll(async ({ browser }) => {
    if (!BASE) return;
    master = await loginPage(browser, "E2E_CLIENT_MASTER_CPF", "E2E_CLIENT_MASTER_PASSWORD");
  });

  test.afterAll(async () => {
    await master?.close();
  });

  test("CA01 — quadro de vigência próxima: programa perto do fim com famílias, pessoas, revistas e valor, sem nome", async () => {
    const expiring = master.waitForResponse((r) => r.url().includes("/benefit-review-panel/expiring"));
    await openPanel(master);
    const board = (await (await expiring).json()).data as { benefit: { uuid: string }; review_date: string }[];
    const p1 = board.find((b) => b.benefit.uuid === P1);
    expect(p1).toBeTruthy();

    await expect(master.locator("nav").getByRole("button", { name: /Revisão de Benefícios/ })).toBeVisible();
    const card = master.locator(`[data-testid="benefit-expiring-card"][data-benefit-uuid="${P1}"]`);
    await expect(card.locator('[data-testid="benefit-expiring-date"]')).toHaveText(`Termina em ${br(p1!.review_date)}`);
    await expect(card.locator('[data-testid="benefit-expiring-families"]')).toHaveText("5 famílias");
    await expect(card.locator('[data-testid="benefit-expiring-persons"]')).toHaveText("12 pessoas");
    await expect(card.locator('[data-testid="benefit-expiring-reviewed"]')).toHaveText("2 revistas neste ciclo");
    await expect(card.locator('[data-testid="benefit-expiring-amount"]')).toContainText("1.500,00");
    await expect(card.locator('[data-testid="benefit-expiring-amount-mode"]')).toHaveText("(valor fixo)");

    const cycle = master.locator(`[data-testid="benefit-expiring-card"][data-benefit-uuid="${P2}"]`);
    await expect(cycle.locator('[data-testid="benefit-expiring-date"]')).toContainText("Próxima revisão em");
    await expect(cycle.locator('[data-testid="benefit-expiring-amount"]')).toContainText("250,50");
    await expect(cycle.locator('[data-testid="benefit-expiring-amount-mode"]')).toHaveText("(valores informados)");
    // RN03 — o quadro não identifica família.
    expect(await master.locator('[data-testid="benefit-expiring-board"]').innerText()).not.toMatch(/Responsável|E2E-11820/);
    await shot(master, "CA01-quadro");
  });

  test("CA02 — relação ordenada pelo vencimento: vencida há 10 dias antes de em 20 dias", async () => {
    const rows = await openPanel(master, `?benefit=${E1}`);
    const a = rows.findIndex((r) => r.record_uuid === id(101));
    const b = rows.findIndex((r) => r.record_uuid === id(102));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(b).toBeGreaterThan(a);
    expect(rows[a].days_to_due).toBe(-10);
    expect(rows[b].days_to_due).toBe(20);

    const order = await master.locator('[data-testid="benefit-review-row"]').evaluateAll((els) =>
      els.map((el) => el.getAttribute("data-record")),
    );
    expect(order.indexOf(id(101))).toBeLessThan(order.indexOf(id(102)));
    await expect(row(master, 101).locator('[data-testid="benefit-review-due"]')).toHaveText("Venceu há 10 dias");
    await expect(row(master, 102).locator('[data-testid="benefit-review-due"]')).toHaveText("Vence em 20 dias");
    await shot(master, "CA02-ordem");
  });

  test("CA03 — vários motivos numa linha: concessão terminando e regra mudou", async () => {
    const rows = await openPanel(master, `?q=${record(3)}`);
    expect(rows).toHaveLength(1);
    expect(codes(rows[0])).toEqual(["grant_ending", "rule_changed"]);
    await expect(master.locator('[data-testid="benefit-review-row"]')).toHaveCount(1);
    const reasons = row(master, 103).locator('[data-testid="benefit-review-reason"]');
    await expect(reasons).toHaveCount(2);
    await expect(row(master, 103)).toContainText("Concessão terminando");
    await expect(row(master, 103)).toContainText("Regra mudou");
    await shot(master, "CA03-dois-motivos");
  });

  test("CA04 — solicitação em atraso e há quantos dias passou do prazo", async () => {
    const rows = await openPanel(master, `?q=${record(4)}`);
    expect(rows).toHaveLength(1);
    expect(codes(rows[0])).toEqual(["request_overdue"]);
    await expect(row(master, 104).locator('[data-testid="benefit-review-reason"]')).toHaveText(
      "Solicitação em atraso há 7 dias",
    );
    await expect(row(master, 104).locator('[data-testid="benefit-review-due"]')).toHaveText("Venceu há 7 dias");
    await shot(master, "CA04-solicitacao-em-atraso");
  });

  test("CA05 — filtrada pela família, a relação mostra os mesmos motivos do aviso do prontuário", async () => {
    const rows = await openPanel(master, `?q=${record(5)}`);
    expect(rows).toHaveLength(1);
    expect(codes(rows[0])).toEqual(["grant_ending", "review_due_soon"]);
    await shot(master, "CA05-relacao-filtrada");

    const warnings = master.waitForResponse(
      (r) => r.url().includes(`/families/${id(5)}/benefit-reviews/warnings`) && r.request().method() === "GET",
    );
    await master.goto(`/app/cadastros/familias/${id(5)}?tab=beneficios`);
    await dismissPlatformUpdates(master);
    const items = (await (await warnings).json()).data as { reasons: { code: string }[] }[];
    expect(items).toHaveLength(1);
    expect(items[0].reasons.map((r) => r.code).sort()).toEqual(codes(rows[0]));

    const panel = master.locator('[data-testid="benefit-review-panel"]:visible');
    await expect(panel).toBeVisible({ timeout: 15_000 });
    const shown = await panel
      .locator('[data-testid="benefit-review-panel-reason"]')
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-code")).sort());
    expect(shown).toEqual(codes(rows[0]));
    await focus(panel);
    await shot(master, "CA05-prontuario-mesmos-motivos");
  });

  test('CA06 — registrar "Mantém" no prontuário e voltar ao painel: a linha sai', async () => {
    const rows = await openPanel(master, `?q=${record(6)}`);
    expect(rows).toHaveLength(1);
    expect(codes(rows[0])).toEqual(["review_due_soon"]);
    await shot(master, "CA06-antes");

    await row(master, 206).press("Enter");
    await expect(master).toHaveURL(new RegExp(`tab=ingresso.*benefit_record=${id(206)}`));
    const card = master.locator(`[data-benefit-record="${id(206)}"]:visible`);
    await expect(card).toHaveAttribute("data-highlighted", "true", { timeout: 15_000 });
    await shot(master, "CA06-registro-em-destaque");

    await master.goto(`/app/cadastros/familias/${id(6)}?tab=beneficios`);
    await dismissPlatformUpdates(master);
    const panel = master.locator('[data-testid="benefit-review-panel"]:visible');
    await expect(panel).toBeVisible({ timeout: 15_000 });
    await master.waitForTimeout(1_000);
    await panel
      .locator('[data-testid="benefit-review-panel-item"][data-type="external_benefit"]')
      .locator('[data-testid="benefit-review-panel-register"]')
      .click();
    const dialog = master.locator('[data-testid="benefit-review-dialog"]');
    await expect(dialog).toBeVisible({ timeout: 10_000 });
    await master.waitForTimeout(800);
    await dialog.locator('[data-testid="benefit-review-unit"]').click();
    await master.getByRole("option", { name: UNIT_NAME }).click();
    await dialog.locator('[data-testid="benefit-review-result-keep"]').check();
    await dialog.locator('[data-testid="benefit-review-notes"]').fill("Conferido no atendimento.");
    const saved = master.waitForResponse((r) => /\/benefit-reviews$/.test(r.url()) && r.request().method() === "POST");
    await dialog.locator('[data-testid="benefit-review-submit"]').click();
    expect((await saved).status()).toBe(201);
    await expect(dialog).toHaveCount(0, { timeout: 10_000 });

    // A evidência é a ausência: a linha da família não está mais no painel.
    const after = await openPanel(master, `?q=${record(6)}`);
    expect(after).toHaveLength(0);
    await expect(master.locator('[data-testid="benefit-review-empty"]')).toContainText("Nenhum registro com estes filtros.");
    await shot(master, "CA06-depois-sem-linha");
  });

  test("CA07/CA08 — o Master vê a família ligada só ao CREAS e o benefício sensível", async () => {
    const creasOnly = await openPanel(master, `?q=${record(7)}`);
    expect(creasOnly.map((r) => r.record_uuid)).toEqual([id(107)]);
    await expect(row(master, 107).locator('[data-testid="benefit-review-unit"]')).toHaveText("E2E CREAS");
    await shot(master, "CA07-master-ve-familia-do-creas");

    const sensitive = await openPanel(master, `?q=${record(8)}`);
    expect(sensitive.map((r) => r.record_uuid)).toEqual([id(108)]);
    await expect(row(master, 108)).toContainText("Auxílio sensível E2E 11820");
    await shot(master, "CA08-master-ve-sensivel");
  });

  test("CA09 — filtro por bairro: só as famílias com endereço em Vergel do Lago", async () => {
    const rows = await openPanel(master, `?neighborhood=${encodeURIComponent("Vergel do Lago")}`);
    expect(rows.map((r) => r.record_uuid)).toContain(id(109));
    expect(rows.map((r) => r.record_uuid)).not.toContain(id(101));
    const cells = master.locator('[data-testid="benefit-review-neighborhood"]');
    await expect(cells).toHaveCount(rows.length);
    for (const text of await cells.allInnerTexts()) expect(text.trim()).toBe("Vergel do Lago");
    await expect(master.locator('[data-testid="benefit-review-filter-neighborhood"]')).toContainText("Vergel do Lago");
    await shot(master, "CA09-bairro-vergel-do-lago");
  });

  test("CA07 — técnico do CRAS Centro: a família ligada só ao CREAS não aparece", async ({ browser }) => {
    const cras = await loginPage(browser, "E2E_CLIENT_OPERADOR_CPF", "E2E_CLIENT_OPERADOR_PASSWORD");
    try {
      const rows = await openPanel(cras);
      const records = rows.map((r) => r.record_uuid);
      expect(records).toContain(id(101));
      expect(records).not.toContain(id(107));
      await expect(row(cras, 101)).toBeVisible();
      await expect(row(cras, 107)).toHaveCount(0);
      await expect(cras.getByText(record(7), { exact: false })).toHaveCount(0);
      await focus(cras.locator('[data-testid="benefit-review-table"]'));
      await shot(cras, "CA07-cras-sem-familia-do-creas");

      const filtered = await openPanel(cras, `?q=${record(7)}`);
      expect(filtered).toHaveLength(0);
      await expect(cras.locator('[data-testid="benefit-review-empty"]')).toContainText("Nenhum registro com estes filtros.");
      await shot(cras, "CA07-cras-busca-familia-do-creas-vazia");
    } finally {
      await cras.close();
    }
  });

  test("Vazio sem filtro — técnico do CREAS Sul, sem registro a revisar no recorte", async ({ browser }) => {
    const sul = await loginPage(browser, "E2E_CLIENT_CREAS_SUL_TECNICO_CPF", "E2E_CLIENT_CREAS_SUL_TECNICO_PASSWORD");
    try {
      const rows = await openPanel(sul);
      expect(rows).toHaveLength(0);
      await expect(sul.locator('[data-testid="benefit-review-empty"]')).toContainText(
        "Nenhum benefício precisa de revisão agora.",
      );
      await expect(sul.locator('[data-testid="benefit-review-filters-clear"]')).toHaveCount(0);
      // O quadro é municipal (D13): continua com os números.
      await expect(sul.locator(`[data-testid="benefit-expiring-card"][data-benefit-uuid="${P1}"]`)).toBeVisible();
      await expect(sul.locator(`[data-testid="benefit-expiring-card"][data-benefit-uuid="${S1}"]`)).toBeVisible();
      await shot(sul, "CA07-creas-sul-vazio-sem-filtro");
    } finally {
      await sul.close();
    }
  });
});
