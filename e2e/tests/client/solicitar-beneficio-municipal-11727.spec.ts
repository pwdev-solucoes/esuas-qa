import fs from "node:fs";
import path from "node:path";
import {
  expect,
  test,
  type Browser,
  type BrowserContext,
  type Page,
} from "@playwright/test";
import { loginAsTenantUser } from "../../fixtures/tenant-auth";
import { dismissPlatformUpdates } from "../../helpers/platform-updates";

/**
 * HU #11727 — solicitação de benefício municipal (client). Spec MANUAL, 4 logins em ordem fixa (throttle `6,1`;
 * BR-001 permite até 5 — o "Master de novo" reaproveita a sessão do login 2):
 *
 *  1. Operador com o add-on (…301): CA02 (botão no catálogo + menu), CA06 (vedados ausentes), CA07 (sem tipo do
 *     instrumento ⇒ mensagem da API), CA09 ("BPC" ⇒ aviso sem bloquear), CA08 (sem critério ⇒ mensagem), CA01
 *     (auxílio-moradia 6+6 ⇒ "Aguardando análise"; catálogo sem ele — RN09), CA10 (edita o valor da …101 e cancela
 *     a …102);
 *  2. Master: CA05 (acessado em outro órgão, sem tipo do instrumento), CA11 (recusada …103 ⇒ copiar ⇒ nova), CA12
 *     (sem o pedido do município B), CA04 parte 1 (desmarca o add-on do …302), auditoria do CA10;
 *  3. Operador revogado (…302): CA04 parte 2 (sem botão, sem menu; URL direta ⇒ 403);
 *     Master (mesma sessão): CA04 parte 3 (…104 continua "Aguardando análise" com o solicitante);
 *  4. Operador sem o add-on: CA03 (catálogo consultável, sem botão nem menu).
 * CA12 também é provado pelo Pest `BenefitRequestIsolationTest` (apêndice do dossiê).
 *
 * Massa: `E2EBenefitRequests11727Seeder` (reaplique antes de cada rodada). Credenciais só do ambiente; nenhum CPF,
 * senha ou nome real é gravado aqui. Com CAPTURE_EVIDENCE=1 grava um print por CA em
 * `e2e/reports/11727-solicitar-beneficio-municipal-acceptance/screenshots/` (raiz do meta).
 */

const BASE = process.env.CLIENT_BASE_URL;
const TENANT_UUID =
  process.env.E2E_TENANT_UUID ?? "00000000-0000-4000-8000-0000000000c1";
const uuid = (n: number): string =>
  `00000000-0000-4000-8000-000011727${String(n).padStart(3, "0")}`;
const CATALOG = "/app/cadastros/beneficios";
const LIST = "/app/cadastros/beneficios/solicitacoes";
const NEW = `${LIST}/nova`;
// HU #11729: o catálogo mínimo (com o link para as solicitações) foi substituído pelo catálogo do município; o acesso
// às solicitações fica no item do menu lateral (botão, sem href).
const MENU_LINK = 'aside button:has-text("Solicitações de benefício")';
const FORBIDDEN_CRITERIA = [
  "cadunico_registered",
  "receives_bolsa_familia",
  "school_attendance",
  "in_family_follow_up",
];

const SHOTS = path.resolve(
  __dirname,
  "../../../../e2e/reports/11727-solicitar-beneficio-municipal-acceptance/screenshots",
);

const contexts: BrowserContext[] = [];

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

async function loginAs(browser: Browser, prefix: string): Promise<Page> {
  const context = await browser.newContext({
    baseURL: BASE,
    viewport: { width: 1440, height: 1000 },
  });
  contexts.push(context);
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
  return page;
}

async function open(page: Page, url: string): Promise<void> {
  await page.goto(url);
  await dismissPlatformUpdates(page);
}

async function pickStartsOn(page: Page): Promise<void> {
  await page
    .locator(
      '[data-testid="competency-form"] div:has(> label:has-text("Início da vigência")) > button',
    )
    .click();
  // O calendário abre no mês corrente (dez/2026); avança para jan/2027.
  await page
    .locator('[data-slot="calendar"] > div:first-child button:nth-of-type(2)')
    .click();
  await page
    .locator('[data-reka-calendar-cell-trigger][data-value="2027-01-01"]')
    .click();
}

/** Formulário "Concedido pelo município" completo; `type`/`criterion` falsos deixam o campo em branco. */
async function fillMunicipal(
  page: Page,
  name: string,
  {
    type = true,
    criterion = true,
  }: { type?: boolean; criterion?: boolean } = {},
): Promise<void> {
  await page.getByTestId("benefit-nature-granted_by_municipality").check();
  await expect(page.getByTestId("criterion-select-0-0")).toBeVisible();
  await page.getByTestId("benefit-name").fill(name);
  await page.getByTestId("benefit-recipient-family").check();
  if (type)
    await page
      .getByTestId("benefit-eventual-type")
      .selectOption("Aluguel social ou pagamento de aluguel");
  await pickStartsOn(page);
  await page.getByTestId("competency-provision-form").selectOption("cash");
  await page.getByTestId("competency-amount-mode").selectOption("fixed");
  await page.getByTestId("competency-amount").fill("600");
  await page.getByTestId("competency-max-service-days").fill("30");
  await page.getByTestId("competency-duration-type").selectOption("months");
  await page.getByTestId("competency-duration-months").fill("6");
  await page.getByTestId("competency-allows-renewal").check();
  await page.getByTestId("competency-max-renewals").fill("1");
  await page.getByTestId("competency-renewal-months").fill("6");
  if (criterion)
    await page
      .getByTestId("criterion-select-0-0")
      .selectOption("resides_in_municipality");
}

function row(page: Page, name: string) {
  return page.locator('[data-testid="benefit-request-row"]', { hasText: name });
}

test.afterAll(async () => {
  for (const context of contexts) await context.close();
});

test.describe("HU #11727 — solicitação de benefício municipal (client)", () => {
  let manager: Page;
  let master: Page;

  test("login 1 — CA02 catálogo com o botão e menu de solicitações (Operador com o add-on)", async ({
    browser,
  }) => {
    manager = await loginAs(browser, "BENEFIT_MANAGER");
    await open(manager, CATALOG);
    await expect(
      manager.getByTestId("benefit-catalog-request-button"),
    ).toBeVisible({ timeout: 20_000 });
    await expect(manager.locator(MENU_LINK).first()).toBeAttached();
    await shot(manager, "CA02-catalogo-com-botao-e-menu");
  });

  test("CA06 — Concedido pelo município: CadÚnico, Bolsa Família, frequência escolar e acompanhamento ausentes", async () => {
    await manager.getByTestId("benefit-catalog-request-button").click();
    await expect(manager).toHaveURL(new RegExp(`${NEW}$`));
    await manager.getByTestId("benefit-nature-granted_by_municipality").check();
    const select = manager.getByTestId("criterion-select-0-0");
    await expect(select).toBeVisible();
    await expect(
      select.locator('option[value="resides_in_municipality"]'),
    ).toHaveCount(1);
    for (const value of FORBIDDEN_CRITERIA) {
      await expect(select.locator(`option[value="${value}"]`)).toHaveCount(0);
    }
    const labels = (await select.locator("option").allInnerTexts()).join(" | ");
    expect(labels).not.toMatch(
      /CadÚnico|Bolsa Família|frequência escolar|acompanhamento familiar/i,
    );
    await select.focus();
    await shot(manager, "CA06-vedados-ausentes");
  });

  test("CA07 + CA09 — sem tipo do instrumento a API recusa; 'BPC' mostra o nacional sem bloquear o envio", async () => {
    await open(manager, NEW);
    await fillMunicipal(manager, "BPC", { type: false });
    const alert = manager.getByTestId("similar-name-alert");
    await expect(alert).toBeVisible({ timeout: 10_000 });
    await expect(alert).toContainText("BPC");
    await expect(manager.getByTestId("benefit-request-submit")).toBeEnabled();
    await alert.scrollIntoViewIfNeeded();
    await shot(manager, "CA09-aviso-nome-parecido");
    await manager.getByTestId("benefit-request-submit").click();
    const error = manager.getByTestId("benefit-eventual-type-error");
    await expect(error).toContainText("tipo do instrumento", {
      timeout: 10_000,
    });
    await expect(manager).toHaveURL(new RegExp(`${NEW}$`));
    await error.scrollIntoViewIfNeeded();
    await shot(manager, "CA07-sem-tipo-do-instrumento");
  });

  test("CA08 — sem nenhum critério a solicitação não é enviada", async () => {
    await open(manager, NEW);
    await fillMunicipal(manager, "Sem critério E2E 11727", {
      criterion: false,
    });
    await manager.getByTestId("benefit-request-submit").click();
    const message = manager
      .locator('[data-testid="section-criteria"] .text-destructive')
      .first();
    await expect(message).toBeVisible({ timeout: 10_000 });
    await expect(manager).toHaveURL(new RegExp(`${NEW}$`));
    await message.scrollIntoViewIfNeeded();
    await shot(manager, "CA08-sem-criterio");
  });

  test("CA01 — auxílio-moradia 6+6 fica aguardando análise com data e solicitante; catálogo sem ele (RN09)", async () => {
    await open(manager, NEW);
    await fillMunicipal(manager, "Auxílio-moradia E2E 11727");
    await manager.getByTestId("benefit-request-submit").click();
    await expect(manager.getByTestId("benefit-request-title")).toBeVisible({
      timeout: 15_000,
    });
    await open(manager, LIST);
    const created = row(manager, "Auxílio-moradia E2E 11727");
    await expect(created).toBeVisible({ timeout: 20_000 });
    await expect(created.getByTestId("benefit-request-status")).toHaveText(
      "Aguardando análise",
    );
    await expect(
      created.getByTestId("benefit-request-requester"),
    ).toContainText("E2E Gestora de Benefícios");
    await expect(created).toContainText(/\d{2}\/\d{2}\/\d{4}/);
    await shot(manager, "CA01-lista-aguardando-analise");
    await open(manager, CATALOG);
    await manager.getByTestId("benefit-catalog-search").fill("Auxílio-moradia");
    await manager.waitForTimeout(1500);
    await expect(
      manager
        .getByTestId("benefit-catalog-row")
        .filter({ hasText: "Auxílio-moradia E2E 11727" }),
    ).toHaveCount(0);
    await shot(manager, "CA01-catalogo-sem-a-solicitacao");
  });

  test("CA10 — edita o valor da …101 e cancela a …102 enquanto aguardam análise", async () => {
    await open(manager, `${LIST}/${uuid(101)}`);
    await manager.getByTestId("benefit-request-edit").click();
    const amount = manager.getByTestId("competency-amount");
    await expect(amount).toBeVisible({ timeout: 15_000 });
    await amount.fill("650");
    await manager.getByTestId("benefit-request-submit").click();
    await expect(manager).toHaveURL(new RegExp(`${LIST}/${uuid(101)}$`), {
      timeout: 15_000,
    });
    await expect(manager.getByTestId("detail-amount")).toContainText("650,00");
    await shot(manager, "CA10-edicao-valor");
    await open(manager, `${LIST}/${uuid(102)}`);
    await manager.getByTestId("benefit-request-cancel").click();
    await manager.getByTestId("cancel-benefit-request-confirm").click();
    await expect(
      manager.getByTestId("benefit-request-status").first(),
    ).toHaveText("Cancelada", { timeout: 15_000 });
    await shot(manager, "CA10-cancelamento");
  });

  test("login 2 — CA05 Master solicita benefício acessado em outro órgão, sem tipo do instrumento", async ({
    browser,
  }) => {
    master = await loginAs(browser, "MASTER");
    await open(master, NEW);
    await master.getByTestId("benefit-nature-other_agency").check();
    await expect(
      master.getByTestId("competency-responsible-agency"),
    ).toBeVisible();
    await expect(master.getByTestId("benefit-eventual-type")).toHaveCount(0);
    await master.getByTestId("benefit-name").fill("Cria (E2E 11727)");
    await master.getByTestId("benefit-recipient-family").check();
    await pickStartsOn(master);
    await master
      .getByTestId("competency-responsible-agency")
      .fill("Secretaria Estadual de Assistência Social");
    await master
      .getByTestId("criterion-select-0-0")
      .selectOption("resides_in_municipality");
    await shot(master, "CA05-formulario-outro-orgao");
    await master.getByTestId("benefit-request-submit").click();
    await expect(master.getByTestId("benefit-request-title")).toBeVisible({
      timeout: 15_000,
    });
    await open(master, LIST);
    const created = row(master, "Cria (E2E 11727)");
    await expect(created.getByTestId("benefit-request-status")).toHaveText(
      "Aguardando análise",
      { timeout: 20_000 },
    );
    await shot(master, "CA05-lista-aguardando-analise");
  });

  test("CA11 — recusada mostra o motivo, sem editar/cancelar; copiar gera nova solicitação aguardando", async () => {
    await open(master, `${LIST}/${uuid(103)}`);
    await expect(master.getByTestId("benefit-request-rejection")).toContainText(
      "Já existe benefício nacional equivalente.",
      { timeout: 15_000 },
    );
    await expect(master.getByTestId("benefit-request-edit")).toHaveCount(0);
    await expect(master.getByTestId("benefit-request-cancel")).toHaveCount(0);
    await shot(master, "CA11-recusada-com-motivo");
    await master.getByTestId("benefit-request-copy").click();
    await expect(master).toHaveURL(/copiar=/);
    await expect(master.getByTestId("benefit-name")).toHaveValue(
      "Auxílio-natalidade (E2E 11727)",
      { timeout: 15_000 },
    );
    await shot(master, "CA11-copia-pre-preenchida");
    await master.getByTestId("benefit-request-submit").click();
    await expect(master.getByTestId("benefit-request-title")).toBeVisible({
      timeout: 15_000,
    });
    await open(master, LIST);
    const copies = row(master, "Auxílio-natalidade (E2E 11727)");
    await expect(copies.filter({ hasText: "Aguardando análise" })).toHaveCount(
      1,
      { timeout: 20_000 },
    );
    await expect(copies.filter({ hasText: "Recusada" })).toHaveCount(1);
    await shot(master, "CA11-nova-aguardando");
  });

  test("CA12 — a lista do município não mostra o pedido do município B (a evidência é a ausência)", async () => {
    await open(master, LIST);
    await expect(row(master, "Cria (E2E 11727)")).toBeVisible({
      timeout: 20_000,
    });
    await expect(master.getByText("Auxílio do município B")).toHaveCount(0);
    await open(master, `${LIST}/${uuid(901)}`);
    await expect(
      master
        .getByTestId("benefit-request-not-found")
        .or(master.getByTestId("benefit-request-error")),
    ).toBeVisible({
      timeout: 15_000,
    });
    await open(master, LIST);
    await expect(row(master, "Cria (E2E 11727)")).toBeVisible({
      timeout: 20_000,
    });
    await shot(master, "CA12-lista-sem-municipio-b");
  });

  test("CA04 parte 1 — Master desmarca 'Gestão de benefícios municipais' do …302", async () => {
    const found = master.waitForResponse(
      (r) =>
        r.request().method() === "GET" &&
        /professional/i.test(r.url()) &&
        r.url().includes("Revog"),
      { timeout: 20_000 },
    );
    await open(master, "/app/cadastros/profissionais-municipais");
    await master
      .getByPlaceholder("Buscar por nome ou e-mail...")
      .fill("E2E Gestor Revog");
    const json = (await (await found).json()) as {
      data?: Array<{ uuid: string }>;
    };
    const professionalUuid = (json.data ?? []).find((item) =>
      JSON.stringify(item).includes("E2E Gestor Revogável"),
    )?.uuid;
    expect(professionalUuid, "profissional do …302 na busca").toBeTruthy();
    await open(
      master,
      `/app/cadastros/profissionais-municipais/${professionalUuid}`,
    );
    await master.getByRole("button", { name: "Gerenciar" }).first().click();
    const addon = master.getByRole("checkbox", {
      name: /Gestão de benefícios municipais/,
    });
    await expect(addon).toBeChecked({ timeout: 15_000 });
    await addon.click();
    await expect(addon).not.toBeChecked();
    await shot(master, "CA04-parte1-desmarca-add-on");
    await master
      .getByRole("button", { name: /Salvar/ })
      .last()
      .click();
    await expect(
      master.getByRole("checkbox", { name: /Gestão de benefícios municipais/ }),
    ).toHaveCount(0, {
      timeout: 15_000,
    });
  });

  test("RN12 — auditoria da organização mostra a edição e o cancelamento do CA10", async () => {
    await open(master, "/app/auditoria");
    await expect(
      master.getByText("Solicitação de benefício").first(),
    ).toBeVisible({ timeout: 20_000 });
    await shot(master, "CA10-auditoria-da-organizacao");
  });

  test("login 3 — CA04 parte 2 revogado sem botão nem menu, URL direta negada; parte 3 o pedido dele continua", async ({
    browser,
  }) => {
    const revoked = await loginAs(browser, "BENEFIT_REVOKED");
    await open(revoked, CATALOG);
    await expect(revoked.getByTestId("benefit-catalog-search")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      revoked.getByTestId("benefit-catalog-request-button"),
    ).toHaveCount(0);
    await expect(revoked.locator(MENU_LINK)).toHaveCount(0);
    await shot(revoked, "CA04-parte2-catalogo-sem-botao");
    await open(revoked, LIST);
    await expect(revoked).toHaveURL(/\/403/, { timeout: 15_000 });
    await shot(revoked, "CA04-parte2-url-direta-negada");

    await open(master, LIST);
    const kept = row(master, "Auxílio-funeral (E2E 11727)");
    await expect(kept.getByTestId("benefit-request-status")).toHaveText(
      "Aguardando análise",
      { timeout: 20_000 },
    );
    await expect(kept.getByTestId("benefit-request-requester")).toContainText(
      "E2E Gestor Revogável",
    );
    await shot(master, "CA04-parte3-pedido-continua");
  });

  test("login 4 — CA03 Operador sem o add-on consulta o catálogo sem botão nem menu (a evidência é a ausência)", async ({
    browser,
  }) => {
    const operador = await loginAs(browser, "OPERADOR");
    await open(operador, CATALOG);
    await expect(operador.getByTestId("benefit-catalog-search")).toBeVisible({
      timeout: 20_000,
    });
    await expect(
      operador.getByTestId("benefit-catalog-row").first(),
    ).toBeVisible({ timeout: 20_000 });
    await expect(
      operador.getByTestId("benefit-catalog-request-button"),
    ).toHaveCount(0);
    await expect(operador.locator(MENU_LINK)).toHaveCount(0);
    await shot(operador, "CA03-catalogo-sem-botao-nem-menu");
  });
});
