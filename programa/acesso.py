"""Quem entra na tela: usuarios, senhas e sessoes.

  acesso.py iniciar            cria o usuario padrao, se ainda nao existe nenhum
  acesso.py senha [usuario]    senha provisoria nova (cria o usuario se precisar) e tira o bloqueio

A senha nunca e guardada, so o resultado do scrypt. Das sessoes tambem fica so o resumo.
"""
import contextlib
import fcntl
import hashlib
import hmac
import json
import os
import re
import secrets
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import regra  # noqa: E402

PADRAO = ("admin", "admin")      # so serve pra primeira entrada: a tela nao abre nada antes da troca
NOME = r"[a-z][a-z0-9._-]{1,30}"
MINIMO = 10
SESSAO, SEM_USO = 12 * 3600, 2 * 3600
ERROS, ESPERA = 5, 300
FALSA = "00" * 16 + "$" + "00" * 32


class Negado(Exception):
    """Senha errada, bloqueio ou sessao vencida."""


@contextlib.contextmanager
def fila():
    """Um de cada vez, entre os pedidos da tela e o comando do terminal."""
    with os.fdopen(os.open(f"{regra.EST}/acesso.trava", os.O_WRONLY | os.O_CREAT, 0o600), "w") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        yield


def ler(caminho):
    try:
        with open(caminho) as f:
            return json.load(f)
    except FileNotFoundError:
        return {}


def usuarios():
    return ler(f"{regra.CONF}/usuarios")


def gravar_usuarios(u):
    regra.gravar("usuarios", json.dumps(u, indent=1) + "\n")


def sessoes(nova=None):
    arq = f"{regra.EST}/sessoes"
    if nova is None:
        agora = time.time()
        return {k: s for k, s in ler(arq).items() if agora - s["inicio"] < SESSAO and agora - s["uso"] < SEM_USO}
    with os.fdopen(os.open(arq + ".novo", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump(nova, f)
    os.replace(arq + ".novo", arq)


def embaralhar(senha, sal=None):
    sal = sal or secrets.token_bytes(16)
    return sal.hex() + "$" + hashlib.scrypt(senha.encode(), salt=sal, n=2**14, r=8, p=5, dklen=32).hex()


def bate(senha, guardada):
    return hmac.compare_digest(embaralhar(senha, bytes.fromhex(guardada.split("$")[0])), guardada)


def anotar(o_que, usuario, ok, detalhe, de):
    regra.registrar(o_que, usuario, ok, detalhe, de, "acessos.jsonl")


def erros(novos=None):
    arq = f"{regra.EST}/acesso.erros"
    if novos is None:
        d = ler(arq)
        return d if time.time() - d.get("t", 0) < ESPERA else {"n": 0}
    with os.fdopen(os.open(arq, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        json.dump({"n": novos, "t": time.time()}, f)


def conferir(usuario, senha, de):
    """Confere a senha, ja dentro da fila. Cinco erros seguidos fecham a entrada por 5 minutos."""
    e = erros()
    if e["n"] >= ERROS:
        raise Negado(f"Muitas senhas erradas. Tenta de novo em {max(1, round((e['t'] + ESPERA - time.time()) / 60))} min.")
    u = usuarios().get(usuario)
    # Usuario que nao existe gasta o mesmo tempo, pra ninguem descobrir os nomes
    if not bate(senha, u["senha"] if u else FALSA) or not u:
        erros(e["n"] + 1)
        anotar("errou", usuario if u else "desconhecido", False, "senha errada" if u else "usuário que não existe", de)
        raise Negado("Usuário ou senha não confere.")
    if e["n"]:
        erros(0)
    return u


def resumo(token):
    return hashlib.sha256(token.encode()).hexdigest()


def carimbo(token):
    return hashlib.sha256(b"carimbo " + token.encode()).hexdigest()


def entrar(usuario, senha, de):
    with fila():
        conferir(usuario, senha, de)
        token, agora = secrets.token_urlsafe(32), int(time.time())
        s = sessoes()
        s[resumo(token)] = {"usuario": usuario, "inicio": agora, "uso": agora}
        sessoes(s)
        anotar("entrou", usuario, True, "", de)
        return token


def quem_e(token):
    """(usuario, precisa trocar a senha) da sessao."""
    with fila():
        s, u = sessoes(), usuarios()
        minha = s.get(resumo(token))
        if not minha or minha["usuario"] not in u:
            raise Negado("Entra de novo." if token else "")
        if time.time() - minha["uso"] > 60:
            minha["uso"] = int(time.time())
            sessoes(s)
        return minha["usuario"], bool(u[minha["usuario"]].get("trocar"))


def sair(token, usuario, de):
    with fila():
        s = sessoes()
        s.pop(resumo(token), None)
        sessoes(s)
        anotar("saiu", usuario, True, "", de)


def derrubar(usuario, menos=""):
    sessoes({k: s for k, s in sessoes().items() if s["usuario"] != usuario or k == menos})


def trocar(token, usuario, atual, nova, de):
    if len(nova) < MINIMO or len(nova) > 200:
        raise ValueError(f"A senha nova precisa ter pelo menos {MINIMO} caracteres.")
    if len(set(nova)) < 5 or usuario in nova.lower() and len(nova) < len(usuario) + 8:
        raise ValueError("Essa senha é fácil demais de adivinhar.")
    with fila():
        conferir(usuario, atual, de)
        if atual == nova:
            raise ValueError("A senha nova precisa ser diferente da atual.")
        u = usuarios()
        u[usuario] = {"senha": embaralhar(nova)}
        gravar_usuarios(u)
        derrubar(usuario, resumo(token))
        anotar("trocou", usuario, True, "", de)


def criar(quem, senha, novo, de):
    """Usuario novo entra com senha provisoria e troca na primeira entrada."""
    if not re.fullmatch(NOME, novo, re.A):
        raise ValueError("Usuário: de 2 a 31 letras minúsculas, números, ponto ou traço, começando com letra.")
    with fila():
        conferir(quem, senha, de)
        u = usuarios()
        if novo in u:
            raise ValueError("Esse usuário já existe.")
        provisoria = secrets.token_urlsafe(9)
        u[novo] = {"senha": embaralhar(provisoria), "trocar": True}
        gravar_usuarios(u)
        anotar("criou", novo, True, "por " + quem, de)
        return provisoria


def remover(quem, senha, alvo, de):
    with fila():
        conferir(quem, senha, de)
        u = usuarios()
        if alvo == quem or alvo not in u:
            raise ValueError("Não dá pra remover esse usuário.")
        del u[alvo]
        gravar_usuarios(u)
        derrubar(alvo)
        anotar("removeu", alvo, True, "por " + quem, de)


def padrao_ligado():
    return bool(usuarios().get(PADRAO[0], {}).get("padrao"))


def main(a):
    if a[:1] == ["iniciar"]:
        with fila():
            if not usuarios():
                gravar_usuarios({PADRAO[0]: {"senha": embaralhar(PADRAO[1]), "trocar": True, "padrao": True}})
        if padrao_ligado():
            print(f"Primeira entrada: usuario {PADRAO[0]}, senha {PADRAO[1]}. A tela pede uma senha tua na hora.")
    elif a[:1] == ["senha"] and len(a) < 3:
        nome = a[1] if len(a) == 2 else PADRAO[0]
        if not re.fullmatch(NOME, nome, re.A):
            sys.exit("PAREI: nome de usuario invalido")
        provisoria = secrets.token_urlsafe(9)
        with fila():
            u = usuarios()
            u[nome] = {"senha": embaralhar(provisoria), "trocar": True}
            gravar_usuarios(u)
            derrubar(nome)
            erros(0)
            anotar("provisoria", nome, True, "", "terminal")
        print(f"usuario: {nome}\nsenha provisoria: {provisoria}\nA tela pede uma senha nova na primeira entrada.")
    else:
        sys.exit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
