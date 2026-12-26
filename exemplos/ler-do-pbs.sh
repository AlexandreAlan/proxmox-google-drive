# Le um arquivo ou pasta de dentro do backup mais novo de uma VM no Proxmox Backup Server.
#   . ler-do-pbs.sh; ler_do_pbs <storage PBS> <VM> <caminho no backup> <pasta destino>
# Para achar o caminho: painel do Proxmox, storage do PBS, backup da VM, "File Restore".
ler_do_pbs() {
    local c s; export PBS_REPOSITORY PBS_PASSWORD PBS_FINGERPRINT
    c() { awk -v n="$1:" -v k="$2" '$1=="pbs:"{f=($2==substr(n,1,length(n)-1));next} /^[a-z]+:/{f=0} f&&$1==k{print $2;exit}' /etc/pve/storage.cfg; }
    PBS_REPOSITORY="$(c "$1" username)@$(c "$1" server):$(c "$1" datastore)"
    PBS_PASSWORD=$(cat "/etc/pve/priv/storage/$1.pw"); PBS_FINGERPRINT=$(c "$1" fingerprint)
    s=$(pvesm list "$1" --vmid "$2" | awk 'NR>1{print $1}' | sort | tail -1); s=${s#*backup/}
    [ -n "$s" ] && [ $(( $(date +%s) - $(date -d "${s##*/}" +%s) )) -lt 93600 ] || { echo "backup da $2 velho ou ausente"; return 1; }
    mkdir -p "$4"; proxmox-file-restore extract "$s" "$3" "$4" >/dev/null
    # A leitura usa uma VM pequena que ficaria ligada uns minutos; desliga ja
    proxmox-file-restore status --output-format json 2>/dev/null | python3 -c 'import json,sys; [print(k) for x in json.load(sys.stdin).values() for k in x["ids"]]' |
        while read -r v; do proxmox-file-restore stop "$v" >/dev/null 2>&1 || true; done
}
