#!/usr/bin/env python3
"""Relatório único por PROBLEMA (não por segmento) a partir de docs/relatorios/dados/problemas/L*.json.

Uso: python3 scripts/relatorio-problemas.py 2026-10-26
Saída: docs/relatorios/<data>/RELATORIO_PROBLEMAS_<data>.html (+ dados/problemas/consolidado.json)
"""
import base64, html, io, json, re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
REL = ROOT / "docs" / "relatorios"
G = "#14532d"
PRIO = ["defeito", "perguntar_po", "nao_confirmado", "correto", "problema_teste"]
V = {  # rótulo, fundo, texto
    "defeito": ("Defeito a corrigir", "#fde2e2", "#991b1b"),
    "perguntar_po": ("Perguntar ao P.O.", "#fdf0d2", "#7a4b00"),
    "nao_confirmado": ("Não confirmado", "#e5e7eb", "#374151"),
    "correto": ("Funciona como esperado", "#dcf5e3", "#14532d"),
    "problema_teste": ("Falha do teste ou da massa", "#e0ecff", "#1e3a8a"),
}
# Chaves que os agentes deram a problemas iguais; juntadas aqui.
IGUAIS = {
    "familia-unidade-sem-acesso-revela-existencia": "pesquisa-revela-existencia-fora-acesso",
    "vincular-familia-outra-unidade": "pesquisa-revela-existencia-fora-acesso",
    "master-registra-acolhimento-sigiloso": "acolhimento-master-registrar",
    "403-apuracao-atendimentos-operacional": "403-apuracao-atendimentos",
}
# Veredito que prevalece quando a causa depende de uma concessão manual que não foi conferida.
FORCAR = {"403-apuracao-atendimentos": "perguntar_po"}
SEV = {"alta": 0, "media": 1, "baixa": 2}


def esc(t):
    t = html.escape(str(t or ""))
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", t)


EMBED = False
_cache = {}


def figura(im):
    arq = im.get("arquivo", "")
    p = (REL / arq).resolve()
    if not p.is_file():
        return ""
    if EMBED:
        if arq not in _cache:
            try:
                from PIL import Image
                img = Image.open(p).convert("RGB")
                if img.width > 1100:
                    img = img.resize((1100, round(img.height * 1100 / img.width)))
                buf = io.BytesIO()
                img.save(buf, "JPEG", quality=72)
                _cache[arq] = "data:image/jpeg;base64," + base64.b64encode(buf.getvalue()).decode()
            except Exception:
                _cache[arq] = "data:image/png;base64," + base64.b64encode(p.read_bytes()).decode()
        src = _cache[arq]
    else:
        src = "../" + arq
    leg = esc(im.get("legenda", ""))
    return (f'<figure style="margin:8px 0 16px 0;"><img src="{src}" alt="{leg}" loading="lazy" style="max-width:100%; border:1px solid #d9f0e0; border-radius:4px;">'
            f'<figcaption style="font-size:12.5px; color:#5f7d68; margin-top:4px;">{leg}</figcaption></figure>')


def passos(l):
    return ('<ol style="margin:4px 0 0 0; padding-left:22px;">' + "".join(
        f'<li style="margin-bottom:3px;">{esc(re.sub(r"^\s*\d+[.)]\s*", "", p))}</li>' for p in l) + "</ol>") if l else ""


def campo(rot, val, destaque=None):
    if not val:
        return ""
    st = {"po": "background:#fff7ed; border-left:3px solid #b45309; padding:6px 10px;",
          "fix": "background:#f0fdf4; border-left:3px solid #15803d; padding:6px 10px;"}.get(destaque, "")
    return f'<div style="margin:0 0 8px 0; font-size:13.5px; {st}"><b style="color:{G};">{rot}</b> {val}</div>'


def merge(todos):
    grupos = {}
    for a in todos:
        grupos.setdefault(IGUAIS.get(a["chave"], a["chave"]), []).append(a)
    out = []
    for ch, g in grupos.items():
        g.sort(key=lambda a: (PRIO.index(a["veredito"]), SEV.get(a.get("severidade"), 3)))
        m = dict(g[0])
        m["chave"] = ch
        if ch in FORCAR:
            m["veredito"] = FORCAR[ch]
        m["relacionados"] = [x["id"] for x in g]
        for k in ("pergunta_po", "como_corrigir", "nao_executado", "evidencia_codigo"):
            if not m.get(k):
                m[k] = next((x[k] for x in g if x.get(k)), "")
        if len(m.get("como_reproduzir") or []) < 2:
            m["como_reproduzir"] = max((x.get("como_reproduzir") or [] for x in g), key=len)
        out.append(m)
    return out


RES = {"reproduzido": "Reproduzido no HML", "nao_reproduzido": "Não reproduzido no HML", "parcial": "Reproduzido em parte", "bloqueado": "Bloqueado"}


def repro_html(a):
    r = a.get("repro")
    o = ""
    if r:
        o += (f'<div style="margin:10px 0 8px 0; padding:8px 12px; background:#f0f7ff; border-left:3px solid #1e3a8a; font-size:13.5px;">'
              f'<b style="color:#1e3a8a;">Reproduzi no HML ({'28' if a.get('ajustado_28_10') else '27'}/10/2026): {RES.get(r.get("resultado"), esc(r.get("resultado")))}.</b> {esc(r.get("observado"))}'
              + (f'<br><b>Conclusão:</b> {esc(r.get("conclusao"))}' if r.get("conclusao") else "")
              + (f'<br><b>Alterações feitas no HML para testar:</b> {esc("; ".join(r["mudancas_feitas"]))}' if r.get("mudancas_feitas") else "") + '</div>')
        if r.get("passos_executados"):
            o += campo("Passos executados:", "") + passos(r["passos_executados"])
    ims = list(a.get("prints_repro") or []) + list(a.get("imagens") or [])
    if ims:
        o += f'<div style="margin:10px 0 4px 0; font-weight:700; color:{G}; font-size:13.5px;">Passo a passo com prints:</div>' + "".join(figura(i) for i in ims)
    return o


def card(a, n, aberto=True):
    label, bg, fg = V[a["veredito"]]
    sev = f' · severidade {a["severidade"]}' if a["veredito"] == "defeito" and a.get("severidade") not in (None, "n/a") else ""
    corpo = (campo("Onde:", esc(a.get("onde"))) + campo("Contexto:", esc(a.get("contexto")))
             + campo("O que aconteceu:", esc(a.get("problema"))) + campo("O que deveria acontecer:", esc(a.get("esperado")))
             + campo("O que o código mostra:", esc(a.get("evidencia_codigo")))
             + (campo("Como reproduzir:", "") + passos(a.get("como_reproduzir")) if a.get("como_reproduzir") else "")
             + repro_html(a)
             + campo("O que faltou fazer / por quê:", esc(a.get("pendente") or a.get("nao_executado")))
             + campo("Pergunta ao P.O.:", esc(a.get("pergunta_po")), "po")
             + campo("Como corrigir:", esc(a.get("como_corrigir")), "fix")
             + (f'<div style="font-size:12px; color:#5f7d68; margin-top:6px;">Vem dos itens do diário: {esc(", ".join(a["relacionados"]))}</div>' if len(a["relacionados"]) > 1 else
                f'<div style="font-size:12px; color:#5f7d68; margin-top:6px;">Item do diário: {esc(a["id"])}</div>'))
    cab = (f'<span style="background:{bg}; color:{fg}; font-weight:700; font-size:12px; padding:3px 8px; border-radius:4px; white-space:nowrap;">{label}{sev}</span>'
           f'<span style="font-weight:700; font-size:14.5px;">{n}. {esc(a["titulo"])}</span>')
    return (f'<details id="p{n}" {"open" if aberto else ""} style="border:1px solid #d9f0e0; border-radius:6px; margin:0 0 10px 0;">'
            f'<summary style="cursor:pointer; padding:10px 14px; display:flex; gap:10px; align-items:flex-start; flex-wrap:wrap;">{cab}</summary>'
            f'<div style="padding:4px 18px 12px 18px;">{corpo}</div></details>')


def secao(id_, tag, titulo, corpo):
    return (f'<div id="{id_}" style="border-bottom:1px solid #d9f0e0;"><div style="background:{G}; background-image:linear-gradient(90deg,#14532d 0%,#156c36 55%,#15803d 100%); color:#fff; padding:22px 34px; display:flex; align-items:center; gap:16px; flex-wrap:wrap;">'
            f'<span style="background:#dcf5e3; color:{G}; font-weight:700; font-size:12px; padding:5px 9px; border-radius:4px; letter-spacing:0.08em;">{tag}</span>'
            f'<h1 style="margin:0; font-size:21px;">{titulo}</h1></div><div style="padding:28px 34px;">{corpo}</div></div>')


def por_tema(lista, numeros, aberto=True):
    temas = {}
    for a in lista:
        temas.setdefault(a["tema"], []).append(a)
    o = ""
    for t in sorted(temas):
        o += f'<div style="font-weight:700; color:{G}; font-size:16px; margin:22px 0 8px 0; border-bottom:2px solid #d9f0e0;">{esc(t)}</div>'
        o += "".join(card(a, numeros[id(a)], aberto) for a in temas[t])
    return o


def carregar_extras(itens, pasta):
    """Une os prints existentes (imagens.json) e a reprodução no HML (repro.json) a cada problema."""
    imagens = json.loads((pasta / "imagens.json").read_text(encoding="utf8")) if (pasta / "imagens.json").exists() else {}
    repro = {r["chave"]: r for r in json.loads((pasta / "repro.json").read_text(encoding="utf8"))} if (pasta / "repro.json").exists() else {}
    for a in itens:
        a["imagens"] = imagens.get(a["chave"], [])
        r = repro.get(a["chave"])
        if r:
            a["repro"] = r
            a["prints_repro"] = r.get("prints", [])
            if r.get("resultado") in ("reproduzido", "nao_reproduzido") and r.get("veredito_sugerido") in V:
                a["veredito"] = r["veredito_sugerido"]


# Ajustes pedidos pelo usuário em 28/10/2026 (docs/relatorios/2026-10-26/texto .md): itens retirados e reclassificados.
REMOVER = {"motivo-cancelamento-lista-e-descricao", "observacao-beneficio-eventual-na-aba", "limpeza-registros-teste-banco",
           "retratos-extras-massa-s0", "acolhimento-motivo-instituicao-onde", "close-ingles-drawers",
           "master-ve-listas-painel-global"}
MANUAIS = {
    "resumo-cpf-referencia-vazio": {
        "veredito": "defeito", "severidade": "media", "pergunta_po": "",
        "como_corrigir": "Mostrar no Resumo o CPF da pessoa de referência (o mesmo que a Pesquisa de Pessoas exibe) em vez de depender só da coluna responsible_cpf da família (ResumoTab.vue:58-75; FamilyDetailResource.php:104).",
        "repro_conclusao": "O problema é real: o Resumo mostra \"—\" no CPF da referência familiar enquanto a Pesquisa de Pessoas mostra o CPF da mesma pessoa. Registrado como defeito.",
    },
}


TITULOS_REMOVIDOS = []
MUDANCAS_REMOVIDAS = []  # alterações no HML feitas em testes de itens depois retirados do relatório

PEDIDOS = {
    "lgpd-addon-conta-teste-nao-tecnica": "Se o acervo diz que o add-on não pode vir automático, então concedê-lo manualmente é o comportamento correto. Testar.",
    "403-apuracao-atendimentos": "O perfil Técnico de Referência dá para selecionar; ver isso e revalidar.",
    "trocar-unidade-tecnico": "Se o texto estiver em inglês, documentar; documentar também o erro de CSS.",
    "trocar-unidade-aviso-ingles-css": "(Item novo, a partir do pedido acima.)",
    "desligar-paefi-creas-visivel-para-cras": "Primeiro testar se dá para fazer isso.",
    "contador-atendimentos-filtro-tipo": "Verificar de onde veio essa informação; esperar para ver e não perguntar sem ter testado.",
    "dormitorios-422-sem-mensagem": "Documentar como um problema e uma pendência do P.O. para decidir como deve ser.",
    "dormitorios-422-decisao-po": "(Item novo, a pendência do P.O. do pedido acima.)",
    "resumo-cpf-referencia-vazio": "Registrar como um problema.",
    "desvinculo-botao-desabilitado-sem-texto": "Parece que faltou clicar em um botão Selecionar; fazer o teste de novo.",
    "posto-base-operador-vs-operacional": "Não achei isso; os prints não dizem onde; é posto base ou perfil?",
    "corte-visual-1920px": "Preciso do print; sem isso não adianta.",
}


def aplicar_ajustes(itens, pasta):
    """Aplica remoções, reclassificações manuais e os ajustes feitos pelos testes de 28/10 (dados/problemas/ajustes/*.json)."""
    global TITULOS_REMOVIDOS
    TITULOS_REMOVIDOS = [(a["chave"], a["titulo"]) for a in itens if a["chave"] in REMOVER]
    itens[:] = [a for a in itens if a["chave"] not in REMOVER]
    por = {a["chave"]: a for a in itens}
    for ch, m in MANUAIS.items():
        a = por.get(ch)
        if not a:
            continue
        concl = m.get("repro_conclusao")
        a.update({k: v for k, v in m.items() if k != "repro_conclusao"})
        if concl and a.get("repro"):
            a["repro"]["conclusao"] = concl
    for f in sorted((pasta / "ajustes").glob("*.json")) if (pasta / "ajustes").exists() else []:
        for x in json.loads(f.read_text(encoding="utf8")):
            if x["chave"] in REMOVER:
                MUDANCAS_REMOVIDAS.extend((x["chave"], m) for m in (x.get("repro") or {}).get("mudancas_feitas", []))
                continue
            a = por.get(x["chave"])
            if x.get("novo") or a is None:
                a = {"chave": x["chave"], "id": x["chave"], "relacionados": [x["chave"]], "tema": "Acesso, permissões e LGPD", "veredito": "defeito",
                     "como_reproduzir": [], "imagens": [], "novo_28_10": True}
                itens.append(a)
                por[x["chave"]] = a
            a.update(x.get("campos", {}))
            if x.get("repro"):
                a["repro"] = x["repro"]
            if "prints" in x:
                a["prints_repro"] = x["prints"]
                a["imagens"] = []
            a["ajustado_28_10"] = True


def main():
    global EMBED
    data = sys.argv[1]
    pasta = REL / "dados" / "problemas"
    todos = [x for f in sorted(pasta.glob("L*.json")) for x in json.loads(f.read_text(encoding="utf8"))]
    itens = merge(todos)
    carregar_extras(itens, pasta)
    aplicar_ajustes(itens, pasta)
    (pasta / "consolidado.json").write_text(json.dumps(itens, ensure_ascii=False, indent=1), encoding="utf8")
    itens.sort(key=lambda a: (PRIO.index(a["veredito"]), SEV.get(a.get("severidade"), 3), a["tema"], a["titulo"]))
    num = {id(a): i for i, a in enumerate(itens, 1)}
    por = {v: [a for a in itens if a["veredito"] == v] for v in PRIO}
    for modo in (False, True):  # False: prints por caminho relativo; True: prints dentro do arquivo (compartilhável)
        EMBED = modo
        cards = "".join(f'<a href="#s-{v}" style="text-decoration:none; flex:1; min-width:150px; background:{V[v][1]}; border-radius:4px; padding:14px 16px;">'
                        f'<div style="font-size:26px; font-weight:700; color:{V[v][2]};">{len(por[v])}</div><div style="font-size:13px; color:{V[v][2]};">{V[v][0]}</div></a>' for v in PRIO)
        idx = ""
        for v in PRIO:
            if por[v]:
                idx += f'<div style="font-weight:700; color:{V[v][2]}; margin:14px 0 4px 0;">{V[v][0]}</div><ul style="margin:0; padding-left:20px; font-size:13.5px;">'
                idx += "".join(f'<li><a href="#p{num[id(a)]}" style="color:#16281d;">{num[id(a)]}. {esc(a["titulo"])}</a></li>' for a in por[v]) + "</ul>"
        resumo = (f'<p style="font-size:14.5px;">Teste de fumaça do Prontuário no HML em {data[8:]}/{data[5:7]}/{data[:4]}. Em vez de separar por segmento (S0 a S8), este documento junta <b>tudo por problema</b>. '
                  f'Cada achado foi conferido no acervo de HUs (MCP <code>hu-generator-suas</code>) e no código (<code>api</code>, <code>client</code>, <code>admin</code>, branch <code>develop</code>), e, quando faltava confirmar, reexecutado no HML. '
                  f'São <b>{len(todos)}</b> itens do diário, agrupados em <b>{len(itens)}</b> problemas distintos.</p>'
                  f'<div style="display:flex; flex-wrap:wrap; gap:12px; margin:16px 0;">{cards}</div>'
                  '<p style="font-size:13px; color:#5f7d68;">Como ler: <b>Defeito</b> = o produto diverge da regra e há evidência no código; <b>Perguntar ao P.O.</b> = nem o acervo nem o código decidem; '
                  '<b>Não confirmado</b> = faltou ver na tela do HML; <b>Funciona como esperado</b> = dúvida resolvida; <b>Falha do teste</b> = erro nosso (spec, massa ou ambiente), não do produto.</p>'
                  f'<details><summary style="cursor:pointer; font-weight:700; color:{G};">Índice de todos os problemas</summary>{idx}</details>')
        corpo = secao("resumo", "RESUMO", "O que foi encontrado", resumo)
        titulos = {"defeito": ("DEFEITOS", "Defeitos a corrigir (prontos para virar ticket)"),
                   "perguntar_po": ("P.O.", "Perguntas para o P.O."),
                   "nao_confirmado": ("FALTOU", "Não confirmado: o que faltou ver e como fechar"),
                   "correto": ("OK", "Funciona como esperado (dúvida resolvida)"),
                   "problema_teste": ("TESTE", "Falhas do teste, da massa e do ambiente")}
        for v in PRIO:
            if not por[v]:
                continue
            if v == "defeito":
                c = "".join(card(a, num[id(a)]) for a in por[v])
            else:
                c = por_tema(por[v], num, v not in ("correto", "problema_teste"))
            corpo += secao(f"s-{v}", titulos[v][0], f"{titulos[v][1]} ({len(por[v])})", c)
        muds = [(a["titulo"], m) for a in itens if a.get("repro") for m in a["repro"].get("mudancas_feitas", [])]
        muds += [("Teste retirado do relatório (botão de fechar dos drawers)", m) for _, m in MUDANCAS_REMOVIDAS]
        if muds:
            corpo += secao("s-limpeza", "HML", f"Alterações feitas no HML durante a reprodução ({len(muds)})",
                           '<p style="font-size:14px;">Tudo em contas e dados E2E da organização de teste. Anotações e registros não se apagam pela tela; remover só com exclusão controlada no banco, se necessário.</p>'
                           '<ul style="font-size:13.5px; padding-left:20px;">' + "".join(f"<li><b>{esc(t)}:</b> {esc(m)}</li>" for t, m in muds) + "</ul>")
        page = (f'<!DOCTYPE html>\n<html lang="pt-BR">\n<head>\n<meta charset="UTF-8">\n<meta name="viewport" content="width=device-width,initial-scale=1">\n<title>Problemas do Prontuário — {data}</title>\n</head>\n'
                '<body style="font-family:Arial, sans-serif; background:#f3fbf5; color:#16281d; margin:0; padding:32px 16px; line-height:1.55;">\n'
                f'<div style="max-width:1000px; margin:0 auto; background:#fff; border:1px solid #d9f0e0;">{corpo}</div>\n</body>\n</html>\n')
        saida = REL / data
        saida.mkdir(parents=True, exist_ok=True)
        f = saida / f"RELATORIO_PROBLEMAS_{data}{'_embutido' if EMBED else ''}.html"
        f.write_text(page, encoding="utf8")
        print(f, {v: len(por[v]) for v in PRIO}, len(page) // 1024, "KB")
    gerar_md(data, itens, num, pasta)


def gerar_md(data, itens, num, pasta):
    L = [f"# Alterações no relatório de problemas ({data[8:]}/{data[5:7]}/{data[:4]} → revisão de 28/10/2026)", "",
         f"Relatório: [RELATORIO_PROBLEMAS_{data}.html](RELATORIO_PROBLEMAS_{data}.html) · Pedido: [texto .md](texto%20.md) · Dados: `docs/relatorios/dados/problemas/ajustes/A1..A6.json`", "",
         "Só foi mudado o que o pedido citava. Os números (#N) são os do relatório atualizado; clique para abrir o item.", "",
         "## Itens removidos do relatório", ""]
    L += [f"- {t} (`{c}`)" for c, t in TITULOS_REMOVIDOS] or ["- nenhum"]
    L += ["", "## Itens alterados", ""]
    notas = {}
    for f in sorted((pasta / "ajustes").glob("*.json")):
        for x in json.loads(f.read_text(encoding="utf8")):
            notas[x["chave"]] = x
    ordem = sorted([a for a in itens if a["chave"] in PEDIDOS], key=lambda a: num[id(a)])
    for a in ordem:
        x = notas.get(a["chave"], {})
        r = a.get("repro") or {}
        L += [f"### [#{num[id(a)]}](RELATORIO_PROBLEMAS_{data}.html#p{num[id(a)]}) {a['titulo']}", "",
              f"- **Pedido:** {PEDIDOS[a['chave']]}",
              f"- **Situação agora:** {V[a['veredito']][0]}" + (f" (severidade {a['severidade']})" if a["veredito"] == "defeito" and a.get("severidade") not in (None, "n/a") else ""),
              f"- **O que foi feito:** {x.get('notas_md') or r.get('conclusao') or a.get('problema', '')}"]
        if a["chave"] == "resumo-cpf-referencia-vazio":
            L.append("- **O que foi feito:** reclassificado como defeito, sem refazer teste (o sintoma já estava reproduzido com prints no HML em 27/10).")
        if r.get("observado"):
            L.append(f"- **Resultado do teste no HML:** {r['observado']}")
        if r.get("mudancas_feitas"):
            L.append("- **Alterações feitas no HML:** " + "; ".join(r["mudancas_feitas"]))
        if a.get("evidencia_codigo"):
            L.append(f"- **Referência no código:** {a['evidencia_codigo']}")
        spec = {"A1": "ajuste-a1", "A2": "ajuste-a2", "A3": "ajuste-a3", "A4": "ajuste-a4", "A5": "ajuste-a5", "A6": "ajuste-a6"}
        for k, v in notas.items():
            pass
        ims = list(a.get("prints_repro") or []) or list(a.get("imagens") or [])
        if ims:
            L += ["", "Prints:", ""]
            L += [f"![{i.get('legenda', '')}](../{i['arquivo']})  \n*{i.get('legenda', '')}* (`{i['arquivo']}`)" for i in ims if (REL / i["arquivo"]).is_file()]
        L.append("")
    L += ["## Referências", "", "- Specs novos (somente testes de 28/10): `e2e/tests/staging/ajuste-a1.spec.ts` a `ajuste-a6.spec.ts`.",
          "- Evidências novas: `docs/relatorios/evidencias/ajustes/<problema>/`.", "- Script que gera o relatório e este arquivo: `scripts/relatorio-problemas.py`."]
    (REL / data / f"ALTERACOES_{data}_revisao-28-10.md").write_text("\n".join(L) + "\n", encoding="utf8")


if __name__ == "__main__":
    main()
