#!/usr/bin/env python3
"""Injeta no JSON do relatório (campo "duvidas") os blocos de docs/relatorios/dados/duvidas/parte-*.md.

Uso: python3 scripts/duvidas-md-para-json.py docs/relatorios/dados/PRONT-CONSOLIDADO.json
"""
import json
import re
import sys
from pathlib import Path

DIR = Path("docs/relatorios/dados/duvidas")
PARTES = [("parte-1.md", "Acesso, perfis, incidentes e falhas do teste"),
          ("parte-5.md", "Encaminhamentos"),
          ("parte-2.md", "Abertura, diagnóstico e S3"),
          ("parte-3.md", "S4 Atendimentos e S6 Acompanhamento"),
          ("parte-4.md", "S7 Violência/sigilo e S8 Anotações")]
IGNORAR = ("resumo", "tabela-resumo")
CAMPO = re.compile(r"^- \*\*([^*]+?):?\*\*:?\s*(.*)$")


def status_de(txt):
    t = txt.upper()
    if t.startswith("PERGUNTAR"):
        return "perguntar"
    if t.startswith("PARCIAL"):
        return "parcial"
    if t.startswith("RESPONDIDA"):
        return "respondida"
    return "outro"


def parse(md):
    itens, grupo, atual, campo = [], "", None, None
    for ln in md.splitlines():
        if ln.startswith("## "):
            grupo = ln[3:].strip()
            atual = campo = None
        elif ln.startswith("### "):
            atual = {"titulo": ln[4:].strip(), "grupo": grupo, "campos": []}
            itens.append(atual)
            campo = None
        elif atual is not None and (m := CAMPO.match(ln)):
            campo = [m.group(1).strip(), m.group(2).strip()]
            atual["campos"].append(campo)
        elif atual is not None and campo is not None and ln.strip() and ln.strip() != "---":
            campo[1] += "\n" + ln.rstrip()
    out = []
    for i in itens:
        if i["grupo"].lower().startswith(IGNORAR):
            continue
        st = next((v for k, v in i["campos"] if k.lower() == "status"), "")
        out.append({"titulo": i["titulo"], "grupo": i["grupo"], "status": status_de(st), "campos": i["campos"]})
    return out


def main():
    alvo = Path(sys.argv[1])
    d = json.loads(alvo.read_text(encoding="utf8"))
    d["duvidas"] = [{"titulo": t, "itens": parse((DIR / f).read_text(encoding="utf8"))} for f, t in PARTES]
    alvo.write_text(json.dumps(d, ensure_ascii=False, indent=1), encoding="utf8")
    print({g["titulo"]: len(g["itens"]) for g in d["duvidas"]})


if __name__ == "__main__":
    main()
