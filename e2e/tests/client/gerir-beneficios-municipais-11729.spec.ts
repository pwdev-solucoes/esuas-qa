import fs from "node:fs";
import path from "node:path";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Locator,
  type Page,
} from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11729 — gestão do benefício municipal e das competências pelo município (client). Spec MANUAL, project
 * `chromium-tenant`, 3 logins:
 *  - Master (`E2E_CLIENT_MASTER_CPF`): CA01, CA02, CA03, CA04, CA05/CA06 (regra prevista, nenhum benefício em uso),
 *    CA07, CA08, CA09, CA10 (ausência), CA12 (ausência), CA13 (ausência);
 *  - Operador sem o add-on (`E2E_CLIENT_OPERADOR_CPF`): CA11 (ausência);
 *  - Operador com o add-on "Gestão de benefícios municipais" (`E2E_CLIENT_BENEFIT_MANAGER_CPF`): RN02 (abre "Editar
 *    dados" e fecha sem salvar) e o erro de critério sem o caminho técnico do campo (achado do CA08 da #11727).
 * Pré-condição: `E2EMunicipalBenefits11729Seeder` reaplicado logo antes (o Master altera a massa). Credenciais só do
 * ambiente; nenhum CPF, senha ou nome real aqui. Com CAPTURE_EVIDENCE=1 grava os prints em
 * `e2e/reports/11729-gerir-beneficios-municipais-acceptance/screenshots/` (raiz do meta-repo).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID =
  process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const uuid = (n: number): string =>
  `00000000-0000-4000-8000-000011729${String(n).padStart(3, "0")}`;
const CATALOG = "/app/cadastros/beneficios";
const detail = (n: number): string => `${CATALOG}/${uuid(n)}`;

const MORADIA = "Auxílio-moradia E2E 11729";
const NATALIDADE = "Auxílio-natalidade E2E 11729";
const VIAGEM = "Auxílio-viagem E2E 11729";
const PECUNIA = "Auxílio pecúnia E2E 11729";
const BPC = "Benefício de Prestação Continuada (E2E 11729)";
const FORBIDDEN_CRITERIA =
  /cad[úu]nico|bolsa fam[íi]lia|frequ[êe]ncia escolar|acompanhamento/i;
const TECHNICAL_PATH = /criteria[_ ]groups\.|\.criteria\.\d|\.parameters\./;

const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11729-gerir-beneficios-municipais-acceptance/screenshots",
);

test.use({ baseURL: BASE, viewport: { width: 1440, height: 1000 } });
test.describe.configure({ mode: "serial" });

function credential(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Defina ${name} no ambiente do E2E.`);
  return value;
}

async function login(
  browser: Browser,
  prefix: string,
): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 1440, height: 1000 },
  });
  const page = await context.newPage();
  await page.goto("/auth/login");
  await loginAsTenantUser(
    page,
    credential(`E2E_CLIENT_${prefix}_CPF`),
    credential(`E2E_CLIENT_${prefix}_PASSWORD`),
    {
      tenantUuid: TENANT_UUID,
    },
  );
  await dismissPlatformUpdates(page);
  await expect(page).toHaveURL(/\/app/);
  return { context, page };
}

async function shot(page: Page, name: string, focus?: Locator): Promise<void> {
  if (process.env.CAPTURE_EVIDENCE !== "1") return;
  await fs.promises.mkdir(SHOTS, { recursive: true });
  if (focus) await focus.first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(700);
  await page.screenshot({
    path: path.join(SHOTS, `${name}.png`),
    fullPage: !focus,
  });
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
}

async function openDetail(page: Page, n: number): Promise<void> {
  await open(page, detail(n));
  await expect(page.getByTestId("benefit-catalog-detail-page")).toBeVisible();
  await expect(page.getByTestId("benefit-competency").first()).toBeVisible();
}

/** Abre o calendário do campo `label` dentro de `scope` e escolhe o dia ISO (navega mês a mês). */
async function pickDate(
  page: Page,
  scope: Locator,
  label: string,
  iso: string,
): Promise<void> {
  await scope
    .locator(`div:has(> label:has-text("${label}")) > button`)
    .first()
    .click();
  const cell = page.locator(
    `[data-reka-calendar-cell-trigger][data-value="${iso}"]:not([data-outside-view])`,
  );
  const forward = iso > new Date().toISOString().slice(0, 10);
  for (let i = 0; i < 24 && !(await cell.isVisible()); i++) {
    await page
      .locator(
        `[data-slot="calendar"] > div:first-child button:nth-of-type(${forward ? 2 : 1})`,
      )
      .click();
  }
  await cell.click();
}

/** Preenche a competência municipal do formulário (pecúnia, valor fixo, 6 + 6) até antes do critério. */
async function fillMunicipalCompetency(
  page: Page,
  startsOn: string,
  amount = "600",
): Promise<Locator> {
  const sheet = page.getByTestId("benefit-competency-sheet");
  await expect(sheet).toBeVisible();
  await expect(sheet.getByTestId("criterion-select-0-0")).toBeVisible();
  await pickDate(page, sheet, "Início da vigência", startsOn);
  await sheet.getByTestId("competency-provision-form").selectOption("cash");
  await sheet.getByTestId("competency-amount-mode").selectOption("fixed");
  await sheet.getByTestId("competency-amount").fill(amount);
  await sheet.getByTestId("competency-max-service-days").fill("30");
  await sheet.getByTestId("competency-duration-type").selectOption("months");
  await sheet.getByTestId("competency-duration-months").fill("6");
  await sheet.getByTestId("competency-allows-renewal").check();
  await sheet.getByTestId("competency-max-renewals").fill("1");
  await sheet.getByTestId("competency-renewal-months").fill("6");
  return sheet;
}

function competencyCard(page: Page, text: string | RegExp): Locator {
  return page.getByTestId("benefit-competency").filter({ hasText: text });
}

async function searchCatalog(page: Page, term: string): Promise<void> {
  await open(page, CATALOG);
  await page.getByTestId("benefit-catalog-search").fill(term);
  await page.waitForTimeout(900);
}

function catalogRow(page: Page, name: string): Locator {
  return page
    .getByTestId("benefit-catalog-row")
    .filter({
      has: page
        .getByTestId("benefit-catalog-name")
        .getByText(name, { exact: true }),
    });
}

async function confirmAction(
  page: Page,
  action: "benefit-action-toggle" | "benefit-action-remove",
): Promise<void> {
  await page.getByTestId("benefit-actions-trigger").first().click();
  await page.getByTestId(action).click();
  await expect(page.getByTestId("benefit-action-dialog")).toBeVisible();
  await page.getByTestId("benefit-action-confirm").click();
  await expect(page.getByTestId("benefit-action-dialog")).toBeHidden();
}

test.describe("HU #11729 — Master gere o benefício municipal e as competências", () => {
  let context: BrowserContext;
  let page: Page;

  test.beforeAll(async ({ browser }) => {
    ({ context, page } = await login(browser, "MASTER"));
  });

  test.afterAll(async () => {
    await context?.close();
  });

  test("CA10 e CA01 — vedados ausentes; nova competência propõe encerrar a anterior na véspera", async () => {
    await openDetail(page, 1);
    await page.getByTestId("benefit-competency-new").click();
    const sheet = await fillMunicipalCompetency(page, "2026-05-01");

    // CA10 — a evidência é a ausência: nenhum dos quatro vedados entre as opções do critério.
    const options = await sheet
      .getByTestId("criterion-select-0-0")
      .locator("option")
      .allTextContents();
    expect(options.length).toBeGreaterThan(3);
    expect(options.filter((o) => FORBIDDEN_CRITERIA.test(o))).toEqual([]);
    await shot(
      page,
      "CA10-criterios-sem-vedados",
      sheet.getByTestId("criteria-groups-editor"),
    );

    await sheet
      .getByTestId("criterion-select-0-0")
      .selectOption("resides_in_municipality");
    await sheet.getByTestId("benefit-competency-save").click();
    const dialog = page.getByTestId("close-previous-dialog");
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("30/04/2026");
    await shot(page, "CA01-proposta-encerrar");

    await page.getByTestId("close-previous-confirm").click();
    await expect(sheet).toBeHidden();
    await expect(page.getByTestId("benefit-competency")).toHaveCount(2);
    const closed = competencyCard(page, "30/04/2026");
    await expect(closed.getByTestId("benefit-competency-status")).toHaveText(
      "Encerrada",
    );
    await expect(closed).toContainText("01/01/2026");
    await expect(
      competencyCard(page, "01/05/2026").getByTestId(
        "benefit-competency-status",
      ),
    ).toHaveText("Vigente");
    await shot(
      page,
      "CA01-historico",
      page.getByTestId("benefit-competencies"),
    );
  });

  test("CA02 — competência que cruza outra é recusada", async () => {
    await openDetail(page, 1);
    await page.getByTestId("benefit-competency-new").click();
    const sheet = await fillMunicipalCompetency(page, "2026-03-01");
    await sheet
      .getByTestId("criterion-select-0-0")
      .selectOption("resides_in_municipality");
    await sheet.getByTestId("benefit-competency-save").click();
    await expect(sheet).toContainText(
      "Já existe competência vigente nesse período",
    );
    await expect(page.getByTestId("close-previous-dialog")).toHaveCount(0);
    await shot(page, "CA02-sobreposicao");
    await page.keyboard.press("Escape");
    await openDetail(page, 1);
    await expect(page.getByTestId("benefit-competency")).toHaveCount(2);
  });

  test("CA03 — editar o valor da competência sem uso: histórico e Auditoria com antes e depois", async () => {
    await openDetail(page, 1);
    const current = competencyCard(page, "01/05/2026");
    await current.getByTestId("benefit-competency-edit").click();
    const sheet = page.getByTestId("benefit-competency-sheet");
    await expect(sheet.getByTestId("competency-amount")).toBeVisible();
    await sheet.getByTestId("competency-amount").fill("650");
    await sheet.getByTestId("benefit-competency-save").click();
    await expect(sheet).toBeHidden();
    await expect(
      current.getByTestId("benefit-competency-amount"),
    ).toContainText("650");

    const history = page.getByTestId("benefit-history");
    await expect(
      history
        .getByTestId("benefit-history-change")
        .filter({ hasText: "650" })
        .first(),
    ).toContainText("600");
    await shot(page, "CA03-historico", history);

    await open(page, "/app/auditoria");
    await page
      .getByTestId("tenant-audit-row")
      .first()
      .getByText("Ver detalhe")
      .click();
    const changes = page.getByTestId("audit-value-changes");
    await expect(changes).toContainText("650");
    await expect(changes).toContainText("600");
    await shot(page, "CA03-auditoria", changes);
  });

  test("CA04 — excluir a competência futura sem uso", async () => {
    await openDetail(page, 2);
    await expect(page.getByTestId("benefit-competency")).toHaveCount(2);
    await competencyCard(page, "01/01/2027")
      .getByTestId("benefit-competency-remove")
      .click();
    await expect(page.getByTestId("remove-competency-dialog")).toBeVisible();
    await page.getByTestId("remove-competency-confirm").click();
    await expect(page.getByTestId("benefit-competency")).toHaveCount(1);
    await expect(competencyCard(page, "01/01/2027")).toHaveCount(0);
    const history = page.getByTestId("benefit-history");
    await expect(
      history
        .getByTestId("benefit-history-event")
        .filter({ hasText: /exclu/i })
        .first(),
    ).toBeVisible();
    await shot(
      page,
      "CA04-competencia-excluida",
      page.getByTestId("benefit-competencies"),
    );
    await shot(page, "CA04-historico", history);
  });

  test("CA05/CA06 — regra prevista, nenhum benefício em uso: competência 'Sem uso' com todas as ações", async () => {
    // Auxílio-moradia: duas competências depois do CA01 (com uma só, "Excluir" some — a única não pode ser excluída).
    await openDetail(page, 1);
    const card = competencyCard(page, "01/05/2026");
    await expect(card.getByTestId("benefit-competency-usage")).toContainText(
      /sem uso/i,
    );
    await expect(card.getByTestId("benefit-competency-edit")).toBeVisible();
    await expect(card.getByTestId("benefit-competency-remove")).toBeVisible();
    await expect(card.getByTestId("benefit-competency-close")).toBeVisible();
    await expect(
      card.getByTestId("benefit-competency-in-use-hint"),
    ).toHaveCount(0);
    await shot(
      page,
      "CA05-CA06-sem-uso",
      page.getByTestId("benefit-competencies"),
    );
  });

  test("CA07 — encerrar a única competência: catálogo 'Ativo' e 'Sem competência vigente'", async () => {
    await openDetail(page, 5);
    await page
      .getByTestId("benefit-competency")
      .first()
      .getByTestId("benefit-competency-close")
      .click();
    const dialog = page.getByTestId("close-competency-dialog");
    await expect(dialog).toBeVisible();
    await pickDate(page, dialog, "Fim da vigência", "2026-11-30");
    await page.getByTestId("close-competency-confirm").click();
    await expect(dialog).toBeHidden();
    await expect(
      page.getByTestId("benefit-competency-status").first(),
    ).toHaveText("Encerrada");

    await searchCatalog(page, NATALIDADE);
    const row = catalogRow(page, NATALIDADE);
    await expect(row.getByTestId("benefit-catalog-status")).toHaveText("Ativo");
    await expect(
      row.getByTestId("benefit-catalog-no-competency"),
    ).toBeVisible();
    await shot(page, "CA07-sem-competencia-vigente");
  });

  test("CA08 — inativar e reativar preservando as competências", async () => {
    await openDetail(page, 3);
    await confirmAction(page, "benefit-action-toggle");
    await searchCatalog(page, VIAGEM);
    await expect(
      catalogRow(page, VIAGEM).getByTestId("benefit-catalog-status"),
    ).toHaveText("Inativo");
    await shot(page, "CA08-inativo");

    await openDetail(page, 3);
    await confirmAction(page, "benefit-action-toggle");
    await searchCatalog(page, VIAGEM);
    const row = catalogRow(page, VIAGEM);
    await expect(row.getByTestId("benefit-catalog-status")).toHaveText("Ativo");
    await expect(row.getByTestId("benefit-catalog-competency")).toBeVisible();
    await shot(page, "CA08-reativado");
  });

  test("CA09 — excluir o benefício sem uso: some do catálogo e consta da Auditoria", async () => {
    await openDetail(page, 4);
    await confirmAction(page, "benefit-action-remove");
    await searchCatalog(page, PECUNIA);
    await expect(catalogRow(page, PECUNIA)).toHaveCount(0);
    await shot(page, "CA09-fora-do-catalogo");

    await open(page, "/app/auditoria");
    const row = page.getByTestId("tenant-audit-row").first();
    await expect(row).toContainText(/removido|exclu/i);
    await expect(row).toContainText("Catálogo de benefícios");
    await shot(page, "CA09-auditoria", row);
  });

  test("CA12 — benefício nacional sem nenhuma ação de gestão (ausência)", async () => {
    await openDetail(page, 101);
    await expect(page.getByTestId("benefit-catalog-detail-title")).toHaveText(
      BPC,
    );
    await expect(page.getByTestId("benefit-competency-group")).toHaveCount(2);
    for (const id of [
      "benefit-actions-trigger",
      "benefit-competency-new",
      "benefit-competency-edit",
      "benefit-competency-close",
      "benefit-competency-remove",
      "benefit-history",
    ]) {
      await expect(page.getByTestId(id), id).toHaveCount(0);
    }
    await shot(page, "CA12-nacional-sem-acoes");
  });

  test("CA13 — catálogo sem o benefício do outro município nem a solicitação aguardando (ausência)", async () => {
    await searchCatalog(page, "E2E 11729");
    await expect(catalogRow(page, MORADIA)).toBeVisible();
    await expect(catalogRow(page, BPC)).toBeVisible();
    await expect(
      page
        .getByTestId("benefit-catalog-row")
        .filter({ hasText: "outro município" }),
    ).toHaveCount(0);
    await expect(
      page
        .getByTestId("benefit-catalog-row")
        .filter({ hasText: "Solicitação aguardando" }),
    ).toHaveCount(0);
    await shot(page, "CA13-catalogo-sem-outro-municipio");

    await open(page, detail(902));
    await expect(page.getByTestId("benefit-catalog-not-found")).toBeVisible();
    await shot(page, "CA13-detalhe-outro-municipio-404");
  });
});

test.describe("HU #11729 — Operador sem o add-on só consulta (CA11)", () => {
  test("CA11 — lista e detalhe sem nenhuma ação de gestão (ausência)", async ({
    browser,
  }) => {
    const { context, page } = await login(browser, "OPERADOR");
    await searchCatalog(page, "E2E 11729");
    await expect(catalogRow(page, MORADIA)).toBeVisible();
    await expect(catalogRow(page, BPC)).toBeVisible();
    await expect(page.getByTestId("benefit-actions-trigger")).toHaveCount(0);
    await shot(page, "CA11-lista-sem-acoes");

    await openDetail(page, 1);
    for (const id of [
      "benefit-actions-trigger",
      "benefit-competency-new",
      "benefit-competency-edit",
      "benefit-competency-close",
      "benefit-competency-remove",
      "benefit-history",
    ]) {
      await expect(page.getByTestId(id), id).toHaveCount(0);
    }
    await shot(page, "CA11-detalhe-sem-acoes");
    await context.close();
  });
});

test.describe("HU #11729 — Operador com o add-on (RN02) e erro de critério legível", () => {
  test("RN02 — abre 'Editar dados' do benefício municipal e fecha sem salvar", async ({
    browser,
  }) => {
    const { context, page } = await login(browser, "BENEFIT_MANAGER");
    await openDetail(page, 3);
    await page.getByTestId("benefit-actions-trigger").first().click();
    await page.getByTestId("benefit-action-edit").click();
    const data = page.getByTestId("benefit-data-sheet");
    await expect(data).toBeVisible();
    await expect(data.getByTestId("benefit-data-name")).toHaveValue(VIAGEM);
    await shot(page, "RN02-add-on-editar-dados");
    await page.keyboard.press("Escape");
    await expect(data).toBeHidden();
    await context.close();
  });

  // ACHADO ABERTO (CA08 da #11727, reverificado na #11729): a API devolve a mensagem de `required_without` com o caminho
  // técnico ("O campo criteria groups.0.criteria.0.parameters.min years é obrigatório…"). `test.fail` registra o defeito
  // e fica vermelho quando a correção entrar — aí remova o `test.fail`.
  test("Achado #11727 — erro do parâmetro do critério sem o caminho técnico do campo", async ({
    browser,
  }) => {
    test.fail(
      true,
      "achado aberto: mensagem de validação do parâmetro do critério com o caminho técnico do campo",
    );
    const { context, page } = await login(browser, "BENEFIT_MANAGER");
    await openDetail(page, 3);

    // Achado do CA08 da #11727: o erro do parâmetro do critério não pode mostrar o caminho técnico do campo.
    await page.getByTestId("benefit-competency-new").click();
    const sheet = await fillMunicipalCompetency(page, "2027-02-01");
    await sheet.getByTestId("criterion-select-0-0").selectOption("member_age");
    await sheet.getByTestId("benefit-competency-save").click();
    await expect(
      sheet.locator("[data-field-error], .text-destructive").first(),
    ).toBeVisible();
    await shot(
      page,
      "achado-11727-erro-de-criterio-com-caminho-tecnico",
      sheet.getByTestId("criteria-groups-editor"),
    );
    await expect(sheet).not.toContainText(TECHNICAL_PATH);
    await page.keyboard.press("Escape");
    await context.close();
  });
});
