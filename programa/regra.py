"""Ajustes e regras da nuvem: quem fica, quem sai, limite, horarios e registro.
Usado pelo comando nuvem e pela tela.

  regra.py ver <ajuste>                 regra.py mudar dias=30 limite=2000000000000 ...
  regra.py sobra <dump|diario>          nomes pela entrada; mostra os que saem
  regra.py prender <copia> <0|1>        regra.py log <acao> <alvo> <0|1> <detalhe> <quem>
"""
import datetime as d
import json
import os
import re
import sys
import time

VERSAO = "1.0.0"
CONF = os.environ.get("NUVEM_ETC", "/etc/srvhome-nuvem")
EST = os.environ.get("NUVEM_ESTADO", "/var/lib/srvhome-nuvem")
PADRAO = {"dias": 30, "semanas": 8, "meses": 12, "limite": 100_000_000_000,
          "dia_ligada": 0, "hora_dia": "22:00", "semana_ligada": 0, "semana_dia": "Sun", "hora_semana": "04:30", "velocidade": 0,
          "pastas": "", "zabbix": ""}
FAIXA = {"dias": (1, 365), "semanas": (1, 52), "meses": (0, 60), "limite": (10**9, 10**14),
         "dia_ligada": (0, 1), "semana_ligada": (0, 1), "velocidade": (0, 10000)}
HORA = r"([01]\d|2[0-3]):[0-5]\d"
FORMA = {"hora_dia": HORA, "hora_semana": HORA, "semana_dia": "Mon|Tue|Wed|Thu|Fri|Sat|Sun",
         "pastas": r"(/[\w.@/-]+( /[\w.@/-]+)*)?", "zabbix": r"([\w.-]+:\d{1,5}/[\w .-]+)?"}
COPIA = re.compile(r"(vzdump-(?:qemu|lxc)-(\d+)-(\d{4})_(\d\d)_(\d\d)-(\d\d)_(\d\d)_(\d\d))\.(?:vma|tar)\.zst")
DIA = re.compile(r"\d{4}-\d{2}-\d{2}")


def regras():
    r = dict(PADRAO)
    try:
        with open(f"{CONF}/ajustes") as f:
            for linha in f:
                k, _, v = linha.rstrip("\n").partition("=")
                if k in PADRAO:
                    r[k] = int(v) if k in FAIXA else v
    except FileNotFoundError:
        pass
    return r


def validar(novas):
    certo = {}
    for k, v in novas.items():
        if k in FAIXA and str(v).isdecimal() and FAIXA[k][0] <= int(v) <= FAIXA[k][1]:
            certo[k] = int(v)
        elif k in FORMA and re.fullmatch(FORMA[k], str(v), re.A):
            certo[k] = str(v)
        else:
            raise ValueError(f"valor que nao serve em {k}")
    return certo


def gravar(nome, texto):
    tmp = f"{CONF}/.{nome}.novo"
    with os.fdopen(os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(texto)
    os.replace(tmp, f"{CONF}/{nome}")


def guardadas():
    try:
        with open(f"{CONF}/guardadas") as f:
            return set(f.read().split())
    except FileNotFoundError:
        return set()


def motivos_dump(nomes, r, presas):
    """{copia: motivo}. Fica a mais nova de cada semana e de cada mes, contadas por maquina."""
    por_vm, saida = {}, {}
    for n in nomes:
        m = COPIA.fullmatch(n)
        if m:
            por_vm.setdefault(m[2], []).append((d.datetime(*map(int, m.groups()[2:8])), m[1]))
    for lista in por_vm.values():
        lista.sort(reverse=True)
        fica = {}
        for motivo, chave, n in (("semanal", lambda t: t.isocalendar()[:2], r["semanas"]),
                                 ("mensal", lambda t: (t.year, t.month), r["meses"])):
            vistos = set()
            for t, nome in lista:
                if chave(t) not in vistos:
                    vistos.add(chave(t))
                    if len(vistos) <= n:
                        fica.setdefault(nome, []).append(motivo)
        for _, nome in lista:
            saida[nome] = "guardada" if nome in presas else " e ".join(fica.get(nome, [])) or "sai"
    return saida


def motivos_diario(nomes, r, presas):
    dias = sorted((n.strip("/") for n in nomes if DIA.fullmatch(n.strip("/"))), reverse=True)
    livres = [n for n in dias if f"diario/{n}" not in presas]
    return {n: "guardada" if n not in livres else "diaria" if livres.index(n) < r["dias"] else "sai" for n in dias}


def registrar(acao, alvo, ok, detalhe, quem, onde="registro.jsonl"):
    arq = f"{EST}/{onde}"
    if os.path.exists(arq) and os.path.getsize(arq) > 1_000_000:  # fica so a metade mais nova
        with open(arq) as f:
            linhas = f.readlines()
        with open(arq, "w") as f:
            f.writelines(linhas[len(linhas) // 2:])
    linha = json.dumps({"t": int(time.time()), "acao": acao, "alvo": alvo, "ok": bool(ok),
                        "detalhe": detalhe[:300], "quem": quem}, ensure_ascii=False)
    with os.fdopen(os.open(arq, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600), "w") as f:
        f.write(linha + "\n")


def main(a):
    if a[0] == "ver":
        print(regras()[a[1]])
    elif a[0] == "mudar":
        r = regras()
        r.update(validar(dict(x.split("=", 1) for x in a[1:])))
        gravar("ajustes", "".join(f"{k}={v}\n" for k, v in r.items()))
    elif a[0] == "sobra":
        f = motivos_dump if a[1] == "dump" else motivos_diario
        for nome, motivo in f(sys.stdin.read().split(), regras(), guardadas()).items():
            if motivo == "sai":
                print(nome)
    elif a[0] == "prender":
        g = guardadas()
        (g.add if a[2] == "1" else g.discard)(a[1])
        gravar("guardadas", "".join(f"{x}\n" for x in sorted(g)))
    elif a[0] == "log":
        registrar(a[1], a[2], a[3] == "1", a[4], a[5])


if __name__ == "__main__":
    try:
        main(sys.argv[1:])
    except ValueError as e:
        sys.exit(f"PAREI: {e}")
