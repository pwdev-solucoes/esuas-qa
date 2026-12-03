import { expect, test, type Page } from '@playwright/test';
import { dismissPlatformUpdates } from '../../helpers/platform-updates';

/**
 * E2E do bloco de INGRESSO e PROGRAMAS SOCIAIS do prontuário (HU #10619 —
 * CA01/CA02/CA03/CA05/CA06/CA07) no frontend do TENANT (client).
 *
 * ⚠️ HARNESS: a stack E2E padrão (`start-stack.sh`) serve apenas o **admin**.
 * Este spec exercita o **client**, então é **opt-in via env** e fica `skip`
 * por padrão — mesmo molde de `tests/client/family-access-by-unit.spec.ts` e
 * `tests/client/family-composition.spec.ts`.
 *
 * O que ele prova, e que nenhum teste de backend prova: que o campo do órgão
 * encaminhador APARECE E SOME na tela conforme a forma escolhida, contra o
 * cadastro REAL (`family_intake_forms.requires_referring_agency`). O Vitest
 * prova que o front obedece à propriedade — inclusive com formas invertidas;
 * aqui a prova é contra o dado semeado, de ponta a ponta.
 *
 * Cenário a semear (tenant Ativo, guard `client`):
 *  - OPERADOR com o add-on LGPD (`family_viewer`) e lotação VIGENTE na unidade
 *    de referência das famílias abaixo          → E2E_CLIENT_OPERADOR_*
 *  - família com prontuário ABERTO e SEM ingresso registrado (CA01/CA02/CA03)
 *                                               → E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID
 *  - família com ingresso JÁ registrado (CA07)  → E2E_CLIENT_FAMILY_INTAKE_REGISTERED_UUID
 *  - família beneficiária do PBF pelo CadÚnico e com ao menos DOIS integrantes
 *    ativos (CA05/CA06)                         → E2E_CLIENT_FAMILY_PROGRAMS_UUID
 *
 * As duas formas usadas nos CA02/CA03 vêm do cadastro real e podem ser
 * sobrescritas por env, porque o Super Admin passou a poder editá-las sem
 * deploy (é exatamente o ponto da HU).
 *
 * Rodar localmente:
 *   CLIENT_BASE_URL=http://localhost:5174 \
 *   E2E_CLIENT_OPERADOR_CPF=... E2E_CLIENT_OPERADOR_PASSWORD=... \
 *   E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID=... \
 *   npx playwright test tests/client/family-intake.spec.ts
 */

const BASE = process.env.CLIENT_BASE_URL;
const API_BASE = process.env.E2E_API_BASE_URL ?? 'http://localhost:8090';
const TENANT_UUID = process.env.E2E_TENANT_UUID ?? '00000000-0000-4000-8000-0000000000c1';
const OPERADOR_CPF = process.env.E2E_CLIENT_OPERADOR_CPF;
const OPERADOR_PASS = process.env.E2E_CLIENT_OPERADOR_PASSWORD;

const FAMILY_PENDING = process.env.E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID;
const FAMILY_REGISTERED = process.env.E2E_CLIENT_FAMILY_INTAKE_REGISTERED_UUID;
const FAMILY_PROGRAMS = process.env.E2E_CLIENT_FAMILY_PROGRAMS_UUID;

/** Formas do instrumento — o padrão é a semente (RN02). */
const FORM_WITH_AGENCY =
  process.env.E2E_CLIENT_INTAKE_FORM_WITH_AGENCY ?? 'Encaminhamento do Conselho Tutelar';
const FORM_WITHOUT_AGENCY =
  process.env.E2E_CLIENT_INTAKE_FORM_WITHOUT_AGENCY ?? 'Demanda espontânea';

const configured = Boolean(BASE && OPERADOR_CPF && OPERADOR_PASS);

/**
 * harness: usa a sessão HERDADA do project `chromium-tenant` (storageState do operador).
 * Logar de novo a cada teste dispara a sessão única (EnforceSingleSessionAction), que
 * derruba a sessão do teste anterior/setup e manda CA05-CA07 para /auth/login.
 * Só entra pelo formulário se, por algum motivo, a sessão herdada não estiver ativa.
 */
async function login(page: Page, cpf: string, password: string): Promise<void> {
  await page.goto('/app');
  await page.waitForLoadState('networkidle');
  if (!page.url().includes('/auth/login')) return;

  await page.locator('input#cpf, input[name="cpf"]').first().fill(cpf);
  await page.locator('input[type="password"]').first().fill(password);
  await page.locator('button[type="submit"]').first().click();
  await page.waitForLoadState('networkidle');

  if (page.url().includes('select-tenant')) {
    await page
      .getByRole('button', { name: /entrar|continuar|acessar|confirmar/i })
      .first()
      .click()
      .catch(() => {});
    await page.waitForLoadState('networkidle');
  }
}

/** Abre o prontuário direto na aba de ingresso (a aba é sincronizada com ?tab=). */
async function openIntakeTab(page: Page, uuid: string): Promise<void> {
  await page.goto(`/app/cadastros/familias/${uuid}?tab=ingresso`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByTestId('intake-block')).toBeVisible();
}

/** Escolhe a forma de ingresso no combobox (shadcn Select). */
async function chooseForm(page: Page, name: string): Promise<void> {
  await page.locator('#intake-form-select').click();
  await page.getByRole('option', { name, exact: true }).click();
}

test.describe('HU #10619 — ingresso e programas sociais no prontuário (client)', () => {
  test.skip(
    !configured,
    'Defina CLIENT_BASE_URL + E2E_CLIENT_OPERADOR_CPF/PASSWORD em e2e/.env.e2e (client não é servido pela stack admin).',
  );

  test.use({ baseURL: BASE });

  test('CA03 — a forma que não é encaminhamento NÃO apresenta o órgão', async ({ page }) => {
    test.skip(!FAMILY_PENDING, 'Defina E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PENDING!);

    await chooseForm(page, FORM_WITHOUT_AGENCY);

    // Não é "escondido por CSS": o bloco não existe no DOM.
    await expect(page.getByTestId('intake-agency-fields')).toHaveCount(0);
    await expect(page.getByTestId('intake-agency-name')).toHaveCount(0);
  });

  test('CA02 — a forma de encaminhamento apresenta o órgão e o exige', async ({ page }) => {
    test.skip(!FAMILY_PENDING, 'Defina E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PENDING!);

    await chooseForm(page, FORM_WITH_AGENCY);
    await expect(page.getByTestId('intake-agency-fields')).toBeVisible();

    // Motivo preenchido, órgão em branco: o registro NÃO passa.
    await page.getByTestId('intake-reason').fill('Encaminhamento recebido para avaliação.');
    await page.getByTestId('intake-submit').click();

    await expect(page.getByTestId('intake-error-agency-name')).toBeVisible();
    await expect(page.getByTestId('intake-error-agency-contact')).toBeVisible();
    // Continua pendente: nada foi gravado.
    await expect(page.getByTestId('intake-pending-badge')).toBeVisible();

    await page.screenshot({ path: 'test-results/10619-ca02-orgao-obrigatorio.png', fullPage: true });
  });

  test('o campo do órgão aparece e SOME ao trocar a forma — a regra vem do cadastro', async ({
    page,
  }) => {
    test.skip(!FAMILY_PENDING, 'Defina E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PENDING!);

    await chooseForm(page, FORM_WITH_AGENCY);
    await expect(page.getByTestId('intake-agency-fields')).toBeVisible();

    await chooseForm(page, FORM_WITHOUT_AGENCY);
    await expect(page.getByTestId('intake-agency-fields')).toHaveCount(0);

    await chooseForm(page, FORM_WITH_AGENCY);
    await expect(page.getByTestId('intake-agency-fields')).toBeVisible();
  });

  test('CA04 — sem o motivo o registro não é salvo', async ({ page }) => {
    test.skip(!FAMILY_PENDING, 'Defina E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PENDING!);

    await chooseForm(page, FORM_WITHOUT_AGENCY);
    await page.getByTestId('intake-submit').click();

    await expect(page.getByTestId('intake-error-reason')).toBeVisible();
    await expect(page.getByTestId('intake-pending-badge')).toBeVisible();
  });

  test('CA01 — registra o ingresso por demanda espontânea, com autor e data', async ({ page }) => {
    test.skip(!FAMILY_PENDING, 'Defina E2E_CLIENT_FAMILY_INTAKE_PENDING_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PENDING!);

    await chooseForm(page, FORM_WITHOUT_AGENCY);
    await page
      .getByTestId('intake-reason')
      .fill('Família procurou a unidade após corte de energia; relata insegurança alimentar.');
    await page.getByTestId('intake-submit').click();

    // Gravado: o bloco passa a LEITURA, assinado e datado.
    await expect(page.getByTestId('intake-summary')).toBeVisible();
    await expect(page.getByTestId('intake-signature')).toContainText(/registrado por/i);
    await expect(page.getByTestId('intake-registered-badge')).toBeVisible();

    await page.screenshot({ path: 'test-results/10619-ca01-ingresso-registrado.png', fullPage: true });
  });

  // HU #11554: a correção do ingresso passou a constar na auditoria como "Correção" (evento `corrected`,
  // antes "Registro atualizado"). Este teste não lê a trilha — o evento é provado em auditoria-identidade-11554.spec.ts.
  test('CA07 — bloco já preenchido só oferece CORRIGIR, nunca um segundo ingresso', async ({
    page,
  }) => {
    test.skip(!FAMILY_REGISTERED, 'Defina E2E_CLIENT_FAMILY_INTAKE_REGISTERED_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_REGISTERED!);

    const bloco = page.getByTestId('intake-block');
    await expect(page.getByTestId('intake-summary')).toBeVisible();
    await expect(page.getByTestId('intake-correct')).toHaveText(/corrigir registro/i);

    // Nenhuma porta para um segundo registro do primeiro atendimento.
    await expect(bloco).not.toContainText(/novo ingresso/i);
    await expect(page.getByTestId('intake-pending-badge')).toHaveCount(0);

    // A correção reabre o MESMO registro, já preenchido.
    await page.getByTestId('intake-correct').click();
    await expect(page.getByTestId('intake-submit')).toHaveText(/salvar correção/i);
    await expect(page.getByTestId('intake-reason')).not.toHaveValue('');

    await page.screenshot({ path: 'test-results/10619-ca07-correcao.png', fullPage: true });
  });

  test('CA05 — Bolsa Família aparece travado, com a origem CadÚnico declarada', async ({ page }) => {
    test.skip(!FAMILY_PROGRAMS, 'Defina E2E_CLIENT_FAMILY_PROGRAMS_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PROGRAMS!);

    // HU #11733: o bloco antigo de Programas Sociais virou o bloco de benefícios de outro órgão;
    // o Bolsa Família segue como linha somente leitura (sem checkbox nem ação de edição).
    const bloco = page.getByTestId('external-benefits-block');
    await expect(bloco).toBeVisible();

    const pbf = page.getByTestId('social-program-pbf-row');
    await expect(pbf).toBeVisible();
    await expect(pbf.getByRole('checkbox')).toHaveCount(0);
    await expect(page.getByTestId('social-program-pbf-origin')).toContainText(/CadÚnico/i);

    await page.screenshot({ path: 'test-results/10619-ca05-pbf-travado.png', fullPage: true });
  });

  // HU #11733: o PUT families/{family}/social-programs e os checkboxes do bloco antigo saíram. A regra do CA06
  // (dois beneficiários do BPC na mesma família) passou a ser UM registro "recebe" por integrante no bloco de
  // benefícios de outro órgão. Massa: E2EProntuarioSeeder (repõe a família sem registros a cada rodada).
  test('CA06 — dois beneficiários do BPC na mesma família: um registro por integrante; o PUT antigo responde 405', async ({ page }) => {
    test.skip(!FAMILY_PROGRAMS, 'Defina E2E_CLIENT_FAMILY_PROGRAMS_UUID.');

    await login(page, OPERADOR_CPF!, OPERADOR_PASS!);
    await openIntakeTab(page, FAMILY_PROGRAMS!);
    await dismissPlatformUpdates(page);

    const xsrf = decodeURIComponent((await page.context().cookies()).find((c) => c.name === 'XSRF-TOKEN')?.value ?? '');
    const headers = {
      Accept: 'application/json',
      Origin: BASE!,
      Referer: `${BASE}/app`,
      'X-Requested-With': 'XMLHttpRequest',
      'X-Tenant-UUID': TENANT_UUID,
      'X-XSRF-TOKEN': xsrf,
    };
    const url = (path: string) => `${API_BASE}/api/client/families/${FAMILY_PROGRAMS}${path}`;

    // O bloco antigo não grava mais: o verbo saiu da rota.
    const legacy = await page.request.put(url('/social-programs'), { headers, data: { programs: [] } });
    expect(legacy.status(), 'PUT do bloco antigo de Programas Sociais').toBe(405);

    // Dois integrantes recebem BPC: dois registros, um por pessoa.
    const optionsRes = await page.request.get(url('/external-benefits/options'), { headers });
    expect(optionsRes.status()).toBe(200);
    const options = (await optionsRes.json()).data as {
      recorded_on: string;
      units: { uuid: string }[];
      benefits: { uuid: string; code: string | null }[];
      members: { uuid: string; name: string }[];
    };
    const bpc = options.benefits.find((b) => b.code === 'bpc');
    expect(bpc, 'BPC (code = bpc) no catálogo').toBeTruthy();
    const members = options.members.slice(0, 2);
    expect(members).toHaveLength(2);

    for (const member of members) {
      const res = await page.request.post(url('/external-benefits'), {
        headers,
        data: {
          benefit_uuid: bpc!.uuid,
          family_member_uuid: member.uuid,
          social_unit_uuid: options.units[0].uuid,
          status: 'receives',
          recorded_on: options.recorded_on,
        },
      });
      expect(res.status(), `BPC de ${member.name}`).toBe(201);
    }

    await page.reload();
    await page.waitForLoadState('networkidle');
    await dismissPlatformUpdates(page);
    const cards = page.locator('[data-testid="external-benefit-card"][data-status="receives"]:visible').filter({ hasText: /BPC/ });
    await expect(cards).toHaveCount(2);
    for (const member of members) {
      await expect(cards.filter({ hasText: member.name })).toHaveCount(1);
    }
    await expect(page.getByTestId('social-programs-block')).toHaveCount(0);

    await page.waitForTimeout(700);
    await page.screenshot({ path: 'test-results/10619-ca06-bpc-por-integrante.png', fullPage: true });
  });
});
