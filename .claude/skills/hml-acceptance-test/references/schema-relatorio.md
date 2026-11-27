# Schema do JSON do relatório

Arquivo: `docs/relatorios/dados/HU-<n>.json`. Imagens: caminho relativo a `docs/relatorios/` (ex.: `evidencias/hu11159-ca01/03-tela-senha.png`). Textos aceitam HTML inline (`<b>`, `<code>`).

```json
{
  "hu": "11159",
  "data_iso": "2026-10-19",
  "data_br": "19/10/2026",
  "titulo_resumo": "19/10/2026 — HU #11159 (<título>) testada no HML: N aprovados, N parciais, N não executados",
  "resumo": "texto do status geral: o que foi feito, onde, resultado, onde estão os specs",
  "numeros": [{"valor": "5 de 7", "rotulo": "critérios aprovados (CA01, ...)"}],
  "criterios": [{"id": "CA01", "status": "passou|parcial|nao_executado|falhou", "obs": "uma ou duas frases com evidência"}],
  "po_titulo": "Decisão de produto que limitou os testes",
  "po": [{"titulo": "@P.O. — ...", "intro": "...", "itens": ["<b>O que se vê:</b> ...", "<b>Por quê:</b> ...", "<b>Pergunta ao P.O.:</b> ..."], "imagens": [{"arquivo": "...", "legenda": "..."}]}],
  "cenarios": [{
    "titulo": "CA01 — ...",
    "passos": [{"texto": "o que foi feito", "imagens": [{"arquivo": "...", "legenda": "..."}], "saida_titulo": "opcional", "saida": "texto opcional de API/log (sem segredos)"}],
    "resultado": {"status": "passou", "texto": "..."}
  }],
  "observacoes": [{"titulo": "Limites de testar só no HML", "itens": ["..."]}]
}
```
Seções sugeridas em `observacoes`: Limites de testar só no HML · Achados · Condições do HML que afetam a automação · Dados de teste no HML — Limpeza pendente.
