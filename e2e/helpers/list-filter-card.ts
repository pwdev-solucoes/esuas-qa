import { expect, type Page } from '@playwright/test';

/**
 * Abre o painel "Filtros" do `ListFilterCard` do Painel Global (admin).
 *
 * Desde a revisão da HU #11913 o painel nasce RECOLHIDO: os selects e o
 * combobox de município ficam no DOM com `display: none` até o botão
 * "Filtros" (`data-testid="list-filter-card-toggle"`) ser clicado.
 * Idempotente: com o painel já aberto, não faz nada.
 */
export async function openListFilters(page: Page): Promise<void> {
  const toggle = page.getByTestId('list-filter-card-toggle');
  await expect(toggle).toBeVisible({ timeout: 15_000 });
  if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
}
