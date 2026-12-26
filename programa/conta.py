"""Liga a nuvem a uma conta Google e cuida das duas senhas da criptografia.

O acesso pedido e o drive.file: so enxerga os arquivos que este programa criar.
"""
import base64
import configparser
import datetime
import hashlib
import json
import os
import re
import secrets
import subprocess
import urllib.error
import urllib.parse
import urllib.request

ETC = os.environ.get("NUVEM_ETC", "/etc/srvhome-nuvem")
CONF, PENDENTE = f"{ETC}/rclone.conf", f"{ETC}/pendente"
VOLTA = "http://127.0.0.1:53682/"
ESCOPO = "https://www.googleapis.com/auth/drive.file"


def gravar(arquivo, texto):
    with open(os.open(arquivo + ".novo", os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as f:
        f.write(texto)
    os.replace(arquivo + ".novo", arquivo)


def rclone(verbo, texto):
    return subprocess.run(["rclone", verbo, "-"] if verbo == "obscure" else ["rclone", verbo, texto],
                          input=texto, capture_output=True, text=True, check=True).stdout.strip()


def ler():
    """Dados da ligacao atual, com as senhas abertas; vazio se ainda nao foi ligada."""
    c = configparser.RawConfigParser()
    c.read(CONF)
    if not c.has_option("gdrive", "token") or not c.has_section("nuvem"):
        return {}
    return {"id": c["gdrive"]["client_id"], "segredo": c["gdrive"]["client_secret"],
            "pasta": c["nuvem"]["remote"].split(":", 1)[1],
            "senha": rclone("reveal", c["nuvem"]["password"]), "sal": rclone("reveal", c["nuvem"]["password2"])}


def resumo():
    """O que da pra mostrar da ligacao sem abrir senha nenhuma."""
    c = configparser.RawConfigParser()
    c.read(CONF)
    if not c.has_section("gdrive") or not c.has_section("nuvem"):
        return None
    return {"id": c["gdrive"].get("client_id", ""), "pasta": c["nuvem"]["remote"].split(":", 1)[1]}


def link(ident, segredo, senha="", sal="", pasta=""):
    ident, segredo = ident.strip(), segredo.strip()
    if not re.fullmatch(r"[\w-]+\.apps\.googleusercontent\.com", ident, re.A):
        raise ValueError("O ID do cliente termina com .apps.googleusercontent.com. Confere e cola de novo.")
    if not re.fullmatch(r"[\w-]{10,100}", segredo, re.A):
        raise ValueError("A chave secreta do Google parece incompleta.")
    if bool(senha) != bool(sal):
        raise ValueError("Pra abrir cópias antigas preciso das duas senhas.")
    if pasta and not re.fullmatch(r"[\w.-]{1,60}", pasta, re.A):
        raise ValueError("O nome da pasta só pode ter letras, números, ponto e traço.")
    prova, estado = secrets.token_urlsafe(64), secrets.token_urlsafe(16)
    try:
        with open(PENDENTE) as f:
            antes = json.load(f)
    except (FileNotFoundError, ValueError):
        antes = {}
    antes = {k: v for k, v in antes.items() if isinstance(v, dict)}
    # Guarda os ultimos 5 links, pra um novo nao invalidar o que ja esta aberto no navegador
    antes[estado] = {"prova": prova, "id": ident, "segredo": segredo, "senha": senha.strip(), "sal": sal.strip(), "pasta": pasta}
    gravar(PENDENTE, json.dumps(dict(list(antes.items())[-5:])))
    desafio = base64.urlsafe_b64encode(hashlib.sha256(prova.encode()).digest()).rstrip(b"=").decode()
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urllib.parse.urlencode({
        "client_id": ident, "redirect_uri": VOLTA, "response_type": "code", "scope": ESCOPO,
        "access_type": "offline", "prompt": "consent", "state": estado,
        "code_challenge": desafio, "code_challenge_method": "S256"})


def pedir(url, dados=None, token=None):
    r = urllib.request.Request(url, urllib.parse.urlencode(dados).encode() if dados else None,
                               {"Authorization": "Bearer " + token} if token else {})
    try:
        with urllib.request.urlopen(r, timeout=30) as x:
            return json.load(x)
    except urllib.error.HTTPError as e:
        try:
            motivo = json.load(e)
            motivo = motivo.get("error_description") or motivo["error"]
            motivo = motivo if isinstance(motivo, str) else motivo.get("message", "")
        except (ValueError, KeyError):
            motivo = ""
        raise ValueError(f"O Google recusou ({e.code}). {motivo}") from None
    except OSError:
        raise ValueError("Não consegui falar com o Google. Confere a internet do Proxmox.") from None


def fechar(colado):
    """Troca o endereco em que o navegador parou pela autorizacao definitiva. Devolve um aviso ou ''."""
    q = urllib.parse.parse_qs(urllib.parse.urlparse(colado.strip()).query)
    if "error" in q:
        raise ValueError(f"O Google respondeu: {q['error'][0]}")
    try:
        with open(PENDENTE) as f:
            p = json.load(f)[q["state"][0]]
        codigo = q["code"][0]
    except (FileNotFoundError, KeyError, ValueError):
        raise ValueError("Esse endereço não é desta tentativa. Copia o endereço inteiro da barra do navegador.") from None
    t = pedir("https://oauth2.googleapis.com/token", {
        "client_id": p["id"], "client_secret": p["segredo"], "code_verifier": p["prova"], "redirect_uri": VOLTA,
        "grant_type": "authorization_code", "code": codigo})
    if "refresh_token" not in t or ESCOPO not in t.get("scope", ""):
        raise ValueError("A autorização veio incompleta. Gera outro link e marca a permissão do Drive.")
    pedir("https://www.googleapis.com/drive/v3/about?fields=user", token=t["access_token"])
    velha = ler()
    senha = p["senha"] or velha.get("senha") or secrets.token_urlsafe(30)
    sal = p["sal"] or velha.get("sal") or secrets.token_urlsafe(30)
    pasta = p["pasta"] or velha.get("pasta") or os.uname().nodename.split(".")[0].upper()
    fim = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(seconds=t["expires_in"])
    token = {"access_token": t["access_token"], "token_type": "Bearer", "refresh_token": t["refresh_token"], "expiry": fim.isoformat()}
    gravar(CONF, f"[gdrive]\ntype = drive\nscope = drive.file\nclient_id = {p['id']}\nclient_secret = {p['segredo']}\ntoken = {json.dumps(token)}\n\n"
                 f"[nuvem]\ntype = crypt\nremote = gdrive:{pasta}\npassword = {rclone('obscure', senha)}\npassword2 = {rclone('obscure', sal)}\n")
    os.unlink(PENDENTE)
    dias = t.get("refresh_token_expires_in", 0) // 86400
    return f"Ligou, mas essa autorização vence em {dias} dias: o aplicativo ainda está em teste no Google. Publica ele e liga de novo." if dias else ""


def kit():
    """Texto com tudo que precisa pra abrir as copias em outro computador."""
    c = ler()
    hoje = datetime.date.today().strftime("%d/%m/%Y")
    return f"""KIT DE RECUPERAÇÃO DAS CÓPIAS NO GOOGLE DRIVE
Feito em {hoje} no {os.uname().nodename.split('.')[0].upper()}

GUARDE FORA DE CASA: papel, pendrive ou gerenciador de senhas.
Não guarde no próprio Proxmox nem no mesmo Google Drive.
Sem as duas senhas abaixo, ninguém abre as cópias. Nem o Google.

Pasta no Drive:     {c['pasta']}
Senha 1:            {c['senha']}
Senha 2:            {c['sal']}
ID do cliente:      {c['id']}
Chave do cliente:   {c['segredo']}


JEITO 1: TENHO OUTRO PROXMOX
1. Instale este mesmo programa nele e abra a tela.
2. No primeiro passo, marque "Já tenho cópias" e preencha com os dados acima.
3. Entre com a mesma conta Google. As cópias aparecem, é só restaurar.


JEITO 2: SÓ TENHO UM COMPUTADOR
1. No drive.google.com, baixe a pasta {c['pasta']} e extraia. Os nomes são embaralhados, é normal.
2. Instale o rclone: https://rclone.org/downloads
3. Crie um arquivo nuvem.conf com as 5 linhas abaixo, trocando o caminho da pasta baixada:

[nuvem]
type = crypt
remote = /caminho/da/pasta/{c['pasta']}
password = {rclone('obscure', c['senha'])}
password2 = {rclone('obscure', c['sal'])}

4. Rode: rclone --config nuvem.conf copy nuvem: copias-abertas
5. Em copias-abertas/dump estão as VMs. Num Proxmox, ponha em /var/lib/vz/dump
   e restaure pelo painel: storage local, Backups, Restore.
   Em copias-abertas/diario estão as configurações de cada dia.
"""
