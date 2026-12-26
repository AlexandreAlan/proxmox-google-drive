#!/bin/bash
# Instala ou atualiza a tela de copias do Proxmox no Google Drive.
#   bash instalar.sh                                   pergunta quem pode abrir a tela
#   bash instalar.sh --acesso 192.168.0.10,10.8.0.0/24 [--porta 8010]
#   bash instalar.sh --nginx                           sem porta: soquete /run/nuvem-painel.sock (exemplos/nginx.conf)
#   bash instalar.sh remover                           tira o programa; copias, ajustes e senhas ficam
set -euo pipefail
AQUI=$(cd "$(dirname "$0")" && pwd); LIB=/usr/local/lib/srvhome-nuvem; ETC=/etc/srvhome-nuvem; UN=/etc/systemd/system
ACESSO=; PORTA=8010; NGINX=; REMOVER=
morre() { echo "PAREI: $*"; exit 1; }
while [ $# -gt 0 ]; do case $1 in
    --acesso) ACESSO=${2:-}; shift 2 || morre "falta o endereco";;
    --porta) PORTA=${2:-}; shift 2 || morre "falta a porta";;
    --nginx) NGINX=1; shift;; remover) REMOVER=1; shift;;
    *) sed -n '2,/^set /p' "$0" | sed -n 's/^# //p'; exit 1;; esac; done
[ "$(id -u)" = 0 ] || morre "rode como root (ou com sudo)"

if [ -n "$REMOVER" ]; then
    systemctl disable -q --now nuvem-painel.socket nuvem-diario.timer nuvem-semanal.timer nuvem-montada.service 2>/dev/null || true
    systemctl stop nuvem-painel.service 2>/dev/null || true
    ! pvesm status --storage google-drive >/dev/null 2>&1 || pvesm remove google-drive
    rm -rf "$UN"/nuvem-{painel.socket,painel.service,diario.timer,semanal.timer}.d "$UN"/nuvem-{painel,diario,semanal,montada}.{service,socket,timer} "$LIB" /usr/local/sbin/nuvem
    systemctl daemon-reload
    echo "Programa removido. Ficaram: as copias no Google Drive e a pasta $ETC, com ajustes e senhas."; exit 0
fi

command -v pvesm >/dev/null && command -v qm >/dev/null || morre "isto roda no Proxmox VE"
command -v python3 >/dev/null || morre "falta o python3"
[[ $PORTA =~ ^[0-9]{2,5}$ ]] && [ "$PORTA" -le 65535 ] || morre "porta invalida"
# Atualizando: mantem o jeito de entrar que ja existe
[ -n "$NGINX$ACESSO" ] || ! [ -e "$UN/nuvem-painel.socket" ] || MANTER=1
if [ -z "$NGINX$ACESSO${MANTER:-}" ]; then
    SUGESTAO=${SSH_CLIENT%% *}
    echo "Quem pode abrir a tela? Um IP ou rede; varios, separados por virgula. O resto da rede fica bloqueado."
    read -rp "Acesso${SUGESTAO:+ [$SUGESTAO, este computador]}: " ACESSO </dev/tty; ACESSO=${ACESSO:-$SUGESTAO}
fi
if [ -n "$ACESSO" ]; then
    python3 -I -c 'import ipaddress,sys; r=[ipaddress.ip_network(x.strip(),strict=False) for x in sys.argv[1].split(",")]; sys.exit(any(n.prefixlen==0 for n in r))' "$ACESSO" 2>/dev/null || morre "endereco invalido: $ACESSO"
elif [ -z "$NGINX${MANTER:-}" ]; then morre "preciso saber quem pode abrir a tela"; fi
if [ -n "$ACESSO" ] && ss -ltnH "sport = :$PORTA" | grep -q . && ! systemctl is-active -q nuvem-painel.socket; then morre "a porta $PORTA ja esta em uso; escolha outra com --porta"; fi

FALTA=; command -v rclone >/dev/null || FALTA=rclone; command -v fusermount3 >/dev/null || FALTA+=" fuse3"
[ -z "$FALTA" ] || { FALTA=" ${FALTA# }"; echo "instalando$FALTA";
    # Sem assinatura, o repositorio pago do Proxmox da erro aqui. Nao atrapalha: estes vem do Debian
    apt-get -qq update >/dev/null 2>&1 || true
    DEBIAN_FRONTEND=noninteractive apt-get -qq install -y $FALTA >/dev/null || morre "nao consegui instalar$FALTA. Confere a internet: apt-get update"; }

install -d -m 755 "$LIB"; install -d -m 700 "$ETC" "$ETC/complementos" /var/lib/srvhome-nuvem
install -m 644 "$AQUI"/programa/{regra,acesso,conta,painel}.py "$AQUI"/programa/tela.{html,css,js} "$AQUI/exemplos/ler-do-pbs.sh" "$LIB/"
install -m 755 "$AQUI/programa/nuvem" /usr/local/sbin/nuvem
install -m 644 "$AQUI"/unidades/nuvem-* "$UN/"
[ -f "$ETC/ajustes" ] || install -m 600 /dev/null "$ETC/ajustes"
D=$UN/nuvem-painel.socket.d
if [ -n "$NGINX" ]; then rm -rf "$D"
elif [ -n "$ACESSO" ]; then
    install -d -m 755 "$D"
    # O bloqueio e do proprio sistema: quem nao esta na lista nem consegue conectar
    printf '[Socket]\nListenStream=\nListenStream=0.0.0.0:%s\nIPAddressDeny=any\nIPAddressAllow=%s\n' "$PORTA" "${ACESSO//,/ }" >"$D/acesso.conf"
fi
USUARIO=$(python3 -I "$LIB/acesso.py" iniciar)
systemctl daemon-reload
systemctl stop nuvem-painel.service 2>/dev/null || true
systemctl enable -q nuvem-painel.socket; systemctl restart nuvem-painel.socket
systemctl is-active -q nuvem-painel.socket || morre "a tela nao ligou: journalctl -u nuvem-painel.socket"
echo "INSTALADO_OK"
if [ -e "$D/acesso.conf" ]; then
    P=$(sed -n 's/^ListenStream=0.0.0.0://p' "$D/acesso.conf")
    echo "Abra no navegador: https://$(hostname -I | cut -d' ' -f1):$P/nuvem/"
fi
[ -z "$USUARIO" ] || echo "$USUARIO"
