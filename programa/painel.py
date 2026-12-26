"""Tela da nuvem. Liga quando alguem abre a pagina e desliga sozinha depois de 5 min parada.

Tem usuario e senha proprios (acesso.py). Com a senha padrao, so da pra trocar a senha.
Roda atras de um soquete do systemd: arquivo (com nginx na frente) ou porta com HTTPS.
"""
import contextlib
import hmac
import json
import os
import re
import shutil
import socket
import ssl
import subprocess
import sys
import threading
import time
import urllib.parse
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

AQUI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, AQUI)
import acesso  # noqa: E402
import conta  # noqa: E402
import regra  # noqa: E402

ETC, EST = regra.CONF, regra.EST
BISCOITO = "__Secure-nuvem"
PARADA = 300
TAREFA = "nuvem-tarefa"
ultimo = time.time()
nuvem_guardada = {"t": 0, "itens": None}
trava = threading.Lock()


class Erro(Exception):
    def __init__(self, codigo, texto):
        self.codigo, self.texto = codigo, texto


def rodar(*args, tempo=20):
    return subprocess.run(args, capture_output=True, text=True, timeout=tempo)


def nuvem_rapido(quem, *args):
    """Ajustes que terminam na hora. Rodam fora da caixa fechada deste programa."""
    r = rodar("systemd-run", "--quiet", "--pipe", "--wait", "--collect", f"--setenv=NUVEM_QUEM={quem}",
              "/usr/local/sbin/nuvem", *args, tempo=90)
    if r.returncode:
        achou = re.search(r"PAREI: (.*)", r.stdout)
        raise Erro(400, achou[1] if achou else "Não deu certo.")


def nuvem_tarefa(quem, *args):
    if ativa(TAREFA):
        raise Erro(409, "Já tem uma tarefa rodando. Espera terminar.")
    rodar("systemctl", "reset-failed", TAREFA + ".service")
    r = rodar("systemd-run", "--quiet", "--collect", "--unit=" + TAREFA, "--nice=10", f"--setenv=NUVEM_QUEM={quem}",
              "-p", f"StandardOutput=truncate:{EST}/tarefa.log", "-p", f"StandardError=append:{EST}/tarefa.log",
              "/usr/local/sbin/nuvem", *args)
    if r.returncode:
        raise Erro(500, "Não consegui começar a tarefa.")
    with trava:
        nuvem_guardada["t"] = 0


def ativa(unidade):
    return rodar("systemctl", "is-active", unidade + ".service").stdout.strip() in ("active", "activating")


def linhas(nome, n):
    try:
        with open(f"{EST}/{nome}", errors="replace") as f:
            return f.read()[-60000:].splitlines()[-n:]
    except FileNotFoundError:
        return []


def registros(nome, n):
    saida = []
    for x in linhas(nome, n):
        try:
            saida.append(json.loads(x))
        except ValueError:
            pass
    return saida


def maquinas():
    saida = []
    for tipo, pasta in (("VM", "qemu-server"), ("CT", "lxc")):
        try:
            nomes = os.listdir(f"/etc/pve/{pasta}")
        except OSError:
            continue
        for a in nomes:
            if not re.fullmatch(r"\d+\.conf", a):
                continue
            with open(f"/etc/pve/{pasta}/{a}", errors="replace") as f:
                topo = f.read().split("\n[", 1)[0]
            m = re.search(r"^(?:name|hostname): (\S+)", topo, re.M)
            saida.append({"id": int(a[:-5]), "nome": m[1] if m else a[:-5], "tipo": tipo})
    return sorted(saida, key=lambda x: x["id"])


def storages():
    """Onde da pra restaurar: storages que aceitam disco de VM ou de container."""
    saida, atual = [], None
    with open("/etc/pve/storage.cfg") as f:
        for linha in f:
            m = re.match(r"(\w+): (\S+)", linha)
            if m:
                atual = m[2]
                if m[1] in ("zfspool", "lvmthin", "lvm", "btrfs"):
                    saida.append(atual)
            elif atual and re.match(r"\s+content .*(images|rootdir)", linha) and atual not in saida:
                saida.append(atual)
    return saida


def na_nuvem():
    """Lista do que esta no Google, guardada por 30 s."""
    with trava:
        if nuvem_guardada["itens"] is None or time.time() - nuvem_guardada["t"] > 30:
            try:
                r = rodar("rclone", "--config", conta.CONF, "--contimeout", "8s", "--timeout", "20s", "--retries", "1",
                          "--low-level-retries", "2", "lsjson", "-R", "--files-only", "--no-mimetype", "nuvem:", tempo=60)
                if r.returncode:
                    raise ValueError
                nuvem_guardada.update(t=time.time(), itens=json.loads(r.stdout))
            except (ValueError, subprocess.TimeoutExpired):
                raise Erro(502, "Não consegui falar com o Google Drive agora.") from None
        return nuvem_guardada["itens"]


def copias(r=None):
    itens, r, presas = na_nuvem(), r or regra.regras(), regra.guardadas()
    arq = {i["Path"]: i["Size"] for i in itens}
    dump = [p[5:] for p in arq if p.startswith("dump/")]
    motivos = regra.motivos_dump(dump, r, presas)
    # Maquina apagada do Proxmox continua com o nome que tinha na ultima copia
    nomes = {int(x.split()[0]): x.split()[1] + " (apagada)" for x in linhas("nomes", 500) if re.fullmatch(r"\d+ \S+", x)}
    nomes.update({m["id"]: m["nome"] for m in maquinas()})
    vms = []
    for n in dump:
        m = regra.COPIA.fullmatch(n)
        if m:
            vms.append({"copia": m[1], "id": int(m[2]), "nome": nomes.get(int(m[2]), "máquina apagada"),
                        "quando": f"{m[3]}-{m[4]}-{m[5]}T{m[6]}:{m[7]}", "bytes": arq["dump/" + n], "motivo": motivos[m[1]],
                        "tipo": "VM" if "-qemu-" in m[1] else "CT"})
    dias = {}
    for p, b in arq.items():
        x = p.split("/")
        if len(x) == 3 and x[0] == "diario" and regra.DIA.fullmatch(x[1]):
            dias.setdefault(x[1], []).append({"nome": x[2], "bytes": b})
    md = regra.motivos_diario(list(dias), r, presas)
    # Espaco da conta inteira, pelo que o Proxmox ja enxerga na pasta montada
    try:
        d = rodar("df", "-B1", "--output=size,avail", "/mnt/nuvem", tempo=8).stdout.split()[2:] if os.path.ismount("/mnt/nuvem") else []
    except subprocess.TimeoutExpired:
        d = []
    return {"google": [int(x) for x in d], "vms": sorted(vms, key=lambda v: v["quando"], reverse=True),
            "dias": [{"copia": f"diario/{d}", "dia": d, "arquivos": sorted(a, key=lambda i: i["nome"]),
                      "bytes": sum(i["bytes"] for i in a), "motivo": md[d]} for d, a in sorted(dias.items(), reverse=True)],
            "bytes": sum(arq.values())}


def proximas():
    """Horario da proxima copia automatica de cada tipo; None quando esta desligada."""
    try:
        r = json.loads(rodar("systemctl", "list-timers", "nuvem-*.timer", "--output=json").stdout or "[]")
    except ValueError:
        r = []
    achou = {x["unit"]: x["next"] // 1_000_000 for x in r if x.get("next")}
    return {"dia": achou.get("nuvem-diario.timer"), "semana": achou.get("nuvem-semanal.timer")}


def estado(quem, token):
    ligada = os.path.exists(conta.CONF)
    log, acessos = registros("registro.jsonl", 300), registros("acessos.jsonl", 20)[::-1]
    try:
        with open(f"{ETC}/vms") as f:
            lista = [int(x) for x in f.read().split()]
    except FileNotFoundError:
        lista = []
    rodando = next((u for u in (TAREFA, "nuvem-diario", "nuvem-semanal") if ativa(u)), None)
    return {"quem": quem, "carimbo": acesso.carimbo(token), "usuarios": sorted(acesso.usuarios()), "acessos": acessos, "conta": conta.resumo(), "ligada": ligada, "kit": os.path.exists(f"{ETC}/kit_guardado"),
            "casa": os.uname().nodename.split(".")[0].upper(), "ajustes": regra.regras(), "lista": lista,
            "maquinas": maquinas(), "storages": storages(), "rodando": rodando,
            "saida": linhas("tarefa.log", 6) if rodando == TAREFA else [], "log": log[::-1],
            "uso": [[int(a) for a in x.split()] for x in linhas("uso", 400) if re.fullmatch(r"\d+ \d+", x)],
            "envios": [[int(a) for a in x.split()] for x in linhas("envios", 60) if re.fullmatch(r"\d+ \d+ \d+", x)],
            "proxima": proximas(), "versao": regra.VERSAO}


def texto(d, nome, forma=r".{0,3000}", falta=""):
    v = d.get(nome, falta)
    if not isinstance(v, str) or not re.fullmatch(forma, v, re.A | re.S):
        raise Erro(400, f"Valor que não serve: {nome}")
    return v


COPIA = r"diario/\d{4}-\d\d-\d\d|vzdump-(qemu|lxc)-\d+-\d{4}_\d\d_\d\d-\d\d_\d\d_\d\d"


def acao(nome, d, quem, token, de):
    if nome == "senha":
        acesso.trocar(token, quem, texto(d, "atual"), texto(d, "nova"), de)
        return {"ok": True}
    if nome == "usuario_novo":
        return {"provisoria": acesso.criar(quem, texto(d, "senha"), texto(d, "usuario"), de)}
    if nome == "usuario_fora":
        acesso.remover(quem, texto(d, "senha"), texto(d, "usuario"), de)
        return {"ok": True}
    if nome == "ligar":
        return {"link": conta.link(*(texto(d, k) for k in ("id", "segredo", "senha", "sal", "pasta")))}
    if nome == "fechar":
        aviso = conta.fechar(texto(d, "endereco"))
        with contextlib.suppress(FileNotFoundError):  # a chave mudou, entao o kit antigo ficou velho
            os.unlink(f"{ETC}/kit_guardado")
        nuvem_rapido(quem, "preparar")
        nuvem_guardada["t"] = 0
        return {"aviso": aviso}
    if nome == "chave":
        with acesso.fila():
            acesso.conferir(quem, texto(d, "senha"), de)
        regra.registrar("chave", "kit de recuperação", True, "mostrado na tela", quem)
        return {"kit": conta.kit()}
    if nome == "zerar":
        with acesso.fila():
            acesso.conferir(quem, texto(d, "senha"), de)
        if os.path.exists(conta.CONF) and not os.path.exists(f"{ETC}/kit_guardado"):
            raise Erro(409, "Guarda o kit de recuperação primeiro. Sem ele tu perde as cópias que já estão no Google.")
        nuvem_rapido(quem, "zerar")
        nuvem_guardada.update(t=0, itens=None)
    elif nome == "kit_guardado":
        regra.gravar("kit_guardado", "sim\n")
    elif nome == "ajustes":
        novos = regra.validar(d)
        if not novos:
            raise Erro(400, "Nada pra mudar.")
        nuvem_rapido(quem, "ajustes", *(f"{k}={v}" for k, v in novos.items()))
    elif nome == "vms":
        ids = [str(int(i)) for i in d.get("ids", [])]
        nuvem_rapido(quem, "vms", *(ids or ["nenhuma"]))
    elif nome == "guardar":
        nuvem_rapido(quem, "guardar" if d.get("sim") else "soltar", texto(d, "copia", COPIA))
    elif nome == "enviar":
        ids = [str(int(i)) for i in d.get("ids", [])]
        nuvem_tarefa(quem, *(["enviar", *ids] if ids else ["diario"]))
    elif nome == "apagar":
        nuvem_tarefa(quem, "apagar", texto(d, "copia", COPIA))
    elif nome == "restaurar":
        nuvem_tarefa(quem, "restaurar", texto(d, "copia", COPIA), str(int(d.get("id", 0))), texto(d, "storage", r"[\w.-]+"))
    else:
        raise Erro(404, "Não existe.")
    return {"ok": True}


class Pedido(BaseHTTPRequestHandler):
    server_version, sys_version, protocol_version = "nuvem", "", "HTTP/1.1"
    timeout = 30

    def log_message(self, *a):
        pass

    def responder(self, codigo, corpo, tipo="application/json", extra=()):
        corpo = corpo if isinstance(corpo, bytes) else json.dumps(corpo, ensure_ascii=False).encode()
        self.send_response(codigo)
        for k, v in (("Content-Type", tipo + "; charset=utf-8"), ("Content-Length", str(len(corpo))), ("Cache-Control", "no-store"),
                     ("X-Content-Type-Options", "nosniff"), ("X-Frame-Options", "DENY"), ("Referrer-Policy", "no-referrer"),
                     ("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src data:; "
                      "connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"), *extra):
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(corpo)

    def tratar(self, faz):
        global ultimo
        ultimo = time.time()
        try:
            faz()
        except Erro as e:
            self.responder(e.codigo, {"erro": e.texto})
        except acesso.Negado as e:
            self.responder(403, {"erro": str(e)})
        except (ValueError, TypeError) as e:
            self.responder(400, {"erro": str(e) if type(e) is ValueError else "Pedido que não serve."})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:  # o detalhe fica no registro do sistema, nao na tela
            print(f"erro: {type(e).__name__}: {e}", file=sys.stderr, flush=True)
            self.responder(500, {"erro": "Deu erro aqui dentro. Veja: journalctl -u nuvem-painel"})

    def token(self):
        try:
            return SimpleCookie(self.headers.get("Cookie") or "")[BISCOITO].value
        except (KeyError, CookieError):
            return ""

    def de_onde(self):
        """Endereco de quem pediu. O cabecalho so vale atras do nginx, que e quem escreve ele."""
        return self.client_address[0] or self.headers.get("X-Real-IP", "")[:45] or "?"

    def entrou(self):
        try:
            return acesso.quem_e(self.token())
        except acesso.Negado as e:
            raise Erro(401, str(e)) from None

    def biscoito(self, valor, dura):
        return ("Set-Cookie", f"{BISCOITO}={valor}; Path=/nuvem/; Max-Age={dura}; Secure; HttpOnly; SameSite=Strict")

    def do_GET(self):
        self.tratar(self.pegar)

    def do_POST(self):
        self.tratar(self.mandar)

    def pegar(self):
        u = urllib.parse.urlparse(self.path)
        c = u.path.removeprefix("/nuvem")
        if c in ("", "/", "/tela.js", "/tela.css"):
            if u.path == "/nuvem" or u.path == "/":
                return self.responder(302, b"", extra=[("Location", "/nuvem/")])
            nome, tipo = {"/": ("tela.html", "text/html"), "/tela.js": ("tela.js", "text/javascript"),
                          "/tela.css": ("tela.css", "text/css")}[c]
            with open(f"{AQUI}/{nome}", "rb") as f:
                return self.responder(200, f.read(), tipo)
        if c == "/api/inicio":
            return self.responder(200, {"padrao": acesso.padrao_ligado()})
        quem, trocar = self.entrou()
        if c == "/api/estado":
            return self.responder(200, {"quem": quem, "carimbo": acesso.carimbo(self.token()), "trocar": True} if trocar
                                  else estado(quem, self.token()))
        if trocar:
            raise Erro(403, "Troca a senha primeiro.")
        if c == "/api/copias":
            return self.responder(200, copias())
        if c == "/api/previa":
            q = {k: v[0] for k, v in urllib.parse.parse_qs(u.query).items()}
            novas = regra.validar({k: q[k] for k in ("dias", "semanas", "meses") if k in q})
            d = copias({**regra.regras(), **novas})
            return self.responder(200, {"saem": [x["copia"] for x in d["vms"] + d["dias"] if x["motivo"] == "sai"]})
        m = re.fullmatch(r"/baixar/(\d{4}-\d\d-\d\d)/([\w-][\w.-]*)", c, re.A)
        if m:
            return self.baixar(m[1], m[2], quem)
        raise Erro(404, "Não existe.")

    def baixar(self, dia, nome, quem):
        caminho = f"/mnt/nuvem/diario/{dia}/{nome}"
        try:
            f = open(caminho, "rb")
        except OSError:
            raise Erro(404, "Não achei esse arquivo.") from None
        with f:
            tamanho = os.fstat(f.fileno()).st_size
            regra.registrar("baixar", f"diario/{dia}", True, nome, quem)
            self.send_response(200)
            for k, v in (("Content-Type", "application/octet-stream"), ("Content-Length", str(tamanho)), ("Cache-Control", "no-store"),
                         ("X-Content-Type-Options", "nosniff"), ("Content-Disposition", f'attachment; filename="{dia}-{nome}"')):
                self.send_header(k, v)
            self.end_headers()
            shutil.copyfileobj(f, self.wfile, 1 << 16)

    def mandar(self):
        n = int(self.headers.get("Content-Length") or 0)
        if not 0 <= n <= 20000:
            self.close_connection = True
            raise Erro(413, "Grande demais.")
        corpo = self.rfile.read(n)
        d = json.loads(corpo or b"{}")
        if not isinstance(d, dict) or not self.path.startswith("/nuvem/api/"):
            raise Erro(400, "Pedido que não serve.")
        nome = self.path[len("/nuvem/api/"):]
        if nome == "entrar":
            # Este cabecalho um site de fora nao consegue mandar
            if self.headers.get("X-Nuvem") != "entrar":
                raise Erro(400, "Pedido que não serve.")
            novo = acesso.entrar(texto(d, "usuario", r".{1,64}"), texto(d, "senha", r".{1,200}"), self.de_onde())
            return self.responder(200, {"ok": True}, extra=[self.biscoito(novo, acesso.SESSAO)])
        quem, trocar = self.entrou()
        token = self.token()
        # So a propria tela sabe o carimbo: outro site aberto no navegador nao consegue mandar nada
        if not hmac.compare_digest(self.headers.get("X-Nuvem", "").encode(), acesso.carimbo(token).encode()):
            raise Erro(419, "A tela ficou aberta muito tempo. Tenta de novo.")
        if nome == "sair":
            acesso.sair(token, quem, self.de_onde())
            return self.responder(200, {"ok": True}, extra=[self.biscoito("", 0)])
        if trocar and nome != "senha":
            raise Erro(403, "Troca a senha primeiro.")
        self.responder(200, acao(nome, d, quem, token, self.de_onde()))


class Servico(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self, s):
        super().__init__(("", 0), Pedido, bind_and_activate=False)
        self.socket.close()
        self.socket = s
        self.tls = None
        if s.family != socket.AF_UNIX:
            self.tls = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
            no = f"/etc/pve/nodes/{os.uname().nodename.split('.')[0]}"
            par = next(p for p in ("pveproxy-ssl", "pve-ssl") if os.path.exists(f"{no}/{p}.pem"))
            self.tls.load_cert_chain(f"{no}/{par}.pem", f"{no}/{par}.key")

    def finish_request(self, pedido, endereco):
        if self.tls:  # o aperto de mao fica na linha deste pedido, pra um navegador lento nao travar os outros
            pedido.settimeout(15)
            try:
                pedido = self.tls.wrap_socket(pedido, server_side=True)
            except (OSError, ssl.SSLError):
                return
        self.RequestHandlerClass(pedido, endereco or ("", 0), self)

    def handle_error(self, pedido, endereco):
        pass


def vigia(s):
    while time.time() - ultimo < PARADA:
        time.sleep(10)
    s.shutdown()


if __name__ == "__main__":
    if os.environ.get("LISTEN_FDS") != "1":
        sys.exit("Este programa e ligado pelo systemd: nuvem-painel.socket")
    servico = Servico(socket.socket(fileno=3))
    threading.Thread(target=vigia, args=(servico,), daemon=True).start()
    servico.serve_forever(poll_interval=2)
