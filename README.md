# Cópias do Proxmox no Google Drive

Uma tela simples pra mandar as cópias do teu Proxmox VE pro teu próprio Google Drive, com criptografia, e trazer de volta quando precisar.

![Visão geral](evidencias/06-visao-geral.png)

> **Aviso.** Este é um **protótipo caseiro**, feito pra laboratório e pra casa. Serve bem como **terceira cópia**, fora de casa, junto do backup principal. **Não é recomendado como backup de empresa**: não tem suporte, garantia, auditoria nem alta disponibilidade. Pra isso existem soluções mais robustas, como o Proxmox Backup Server com réplica em outro local, o Veeam e serviços de backup gerenciados.

- **Tu escolhe** as VMs e containers, o limite de espaço, os horários e quanto tempo guardar.
- **Criptografado antes de sair de casa.** O Google só vê nomes e conteúdo embaralhados.
- **Conferido.** Cada arquivo é comparado depois de chegar no Google.
- **Restaura sem risco.** Volta sempre como máquina nova e desligada, nunca por cima da original.
- **Leve.** A tela liga quando tu abre a página (uns 25 MB) e desliga sozinha depois de 5 minutos. Parada, não ocupa memória.
- **Diz se tá protegido.** A primeira página confere sete pontos, do kit guardado à restauração testada, e mostra o que falta.
- **Fechada.** Usuário e senha próprios, e só abre dos endereços que tu liberar.
- **Histórico** de tudo que foi copiado, apagado, restaurado ou mudado, que dá pra baixar em planilha, e um gráfico do espaço usado.

**Testado do zero**, inclusive apagando as máquinas e restaurando: [veja as evidências](EVIDENCIAS.md).

## O que precisa

- Proxmox VE 9, com acesso de root.
- Uma conta Google com espaço livre.
- Espaço livre em `/var/lib/vz` pra maior VM que tu for mandar: ela é compactada ali antes de subir.
- Uns 10 minutos pra criar a chave no Google. É de graça e não pede cartão.

## 1. Instalar

No terminal do Proxmox, como root:

```bash
apt update
apt install git
git clone https://github.com/AlexandreAlan/proxmox-google-drive.git
cd proxmox-google-drive
bash instalar.sh
```

Sem assinatura do Proxmox, o `apt update` mostra erro 401 do repositório pago. Não atrapalha.

O instalador pergunta quem pode abrir a tela (o IP do teu computador, ou uma rede como `10.8.0.0/24`) e no fim mostra o endereço. O resto da rede nem consegue conectar.

**Primeira entrada:** usuário `admin`, senha `admin`. A tela pede uma senha tua na hora e não abre mais nada antes disso. Faz logo depois de instalar.

O navegador pode avisar que o certificado não é conhecido: a tela usa o mesmo certificado do painel do Proxmox.

## 2. Criar a chave no Google

Faz uma vez só. O programa pede a permissão `drive.file`: ele só enxerga os arquivos que ele mesmo criar, nunca o resto do teu Drive.

1. **Criar o projeto.** Abre https://console.cloud.google.com/projectcreate, põe um nome (por exemplo `copias-proxmox`) e clica em **Criar**. Confere se ele está selecionado no topo da página.
2. **Ativar a API do Drive.** Abre https://console.cloud.google.com/apis/library/drive.googleapis.com e clica em **Ativar**.
3. **Preencher a tela de autorização.** Abre https://console.cloud.google.com/auth/branding e preenche:
   - nome do aplicativo: o que tu quiser;
   - e-mail de suporte e e-mail de contato: o teu;
   - público: **Externo**.
4. **Publicar.** Abre https://console.cloud.google.com/auth/audience e clica em **Publicar aplicativo**. O estado precisa ficar **Em produção**.
   Se ficar em **Testando**, a ligação vence em 7 dias e as cópias param.
5. **Criar a chave.** Abre https://console.cloud.google.com/auth/clients, clica em **Criar cliente**, escolhe **App para computador** e cria. Copia o **ID do cliente** e a **chave secreta**. A chave só aparece inteira nessa hora.

## 3. Ligar a conta na tela

1. Cola o ID e a chave secreta e clica em **Gerar o link**.
2. Abre o link e entra na conta Google que vai guardar as cópias. Se aparecer "app não verificado", vai em **Avançado** e continua: o aplicativo é teu.
3. No fim, o navegador mostra uma página que não abre, começando com `127.0.0.1:53682`. É assim mesmo.
4. Copia o endereço inteiro dessa página, cola na tela e clica em **Ligar a conta**.

Depois a tela pede as VMs, o limite, os horários e a retenção, e mostra o kit de recuperação.

## 4. Guardar o kit de recuperação

As cópias só abrem com duas senhas, criadas na hora em que tu liga a conta. O kit tem as duas e o passo a passo pra recuperar tudo.

**Guarda fora de casa**: papel, pendrive ou gerenciador de senhas. Se o Proxmox morrer e tu não tiver o kit, ninguém abre as cópias.

## A regra 3-2-1

Três cópias, em dois lugares diferentes, uma delas fora de casa. Esta ferramenta é o "1":

| Cópia | Onde | Pra quê |
|---|---|---|
| 1 | As próprias máquinas, no Proxmox | O dia a dia |
| 2 | Proxmox Backup Server ou outro disco em casa | Restaurar rápido |
| 3 | **Google Drive, com esta ferramenta** | Incêndio, roubo, raio ou o Proxmox morrer |

## A velocidade da internet

O que conta é o **upload**, quase sempre bem menor que o download. Num plano de 500 Mbit/s, o upload pode ser de 50 a 250. Tempo aproximado, com a internet toda pra cópia:

| Tamanho compactado | 10 Mbit/s | 50 Mbit/s | 100 Mbit/s | 300 Mbit/s |
|---|---|---|---|---|
| 5 GB | 1 h 10 min | 13 min | 7 min | 2 min |
| 20 GB | 4 h 30 min | 55 min | 27 min | 9 min |
| 100 GB | 22 h | 4 h 30 min | 2 h 15 min | 45 min |
| 500 GB | 4 a 5 dias | 22 h | 11 h | 3 h 45 min |

- **A conta:** GB × 8000 ÷ Mbit/s = segundos. Na prática quase nunca chega na velocidade do teste de internet: aqui, uma VM de 559 MB subiu em 27 segundos, a 163 Mbit/s, numa internet que marca mais de 600 de upload.
- **Vai a máquina inteira toda vez.** Não é incremental. Por isso as VMs vão uma vez por semana, e só as que tu escolher.
- **Não travar a internet da casa:** em **Configurações**, **Internet**, dá pra limitar a velocidade de envio.
- **Restaurar usa o download.** A conta é a mesma, com a tua velocidade de download.
- **Limite do Google:** o Drive aceita até 750 GB de envio por dia, por conta.
- A tela mede os envios de verdade e mostra quanto demora cada máquina.

## Usar no dia a dia

| Quero | Onde |
|---|---|
| Mandar uma VM agora | Cópias das VMs, **Copiar agora** |
| Limitar a velocidade de envio | **Configurações**, **Internet** |
| Mudar conta, VMs, limite, horários ou retenção | **Configurações**, cada parte numa aba |
| Refazer tudo do começo | **Configurações**, **Refazer** |
| Impedir que uma cópia saia | **Guardar** na linha dela |
| Apagar | **Apagar**. Vai pra lixeira do Google, que limpa sozinha em 30 dias |
| Baixar uma configuração | Cópias do dia, **Baixar** |
| Restaurar | **Restaurar** na linha da cópia |
| Trocar a senha ou criar outro usuário | **Configurações**, **Usuários** |

**Como funciona a retenção.** Das cópias do dia ficam as mais novas (30, no padrão). De cada VM fica a mais nova de cada semana (8) e a mais nova de cada mês (12). A limpeza roda depois de cada cópia. Ao mudar os números, a tela mostra antes quantas cópias vão sair.

**Ao restaurar.** A máquina volta com outro número, desligada e com placa de rede nova. Se ela usa IP fixo, desliga a original antes de ligar a restaurada.

**Refazer.** O passo a passo passa por tudo de novo, já com os valores de hoje. **Recomeçar do zero** desliga a conta e volta os ajustes pro padrão. As cópias no Google ficam, e o que tinha antes fica guardado em `/etc/srvhome-nuvem/antigos/`. Só libera depois de guardar o kit.

**O que vai na cópia do dia.** `/etc` (com as configurações das VMs), `/usr/local` e as tarefas do cron. Pra incluir outras pastas: **Configurações**, **Pastas e avisos**. Pra deixar algo de fora, uma linha por caminho em `/etc/srvhome-nuvem/fora`.

**Não troca o backup de casa.** Continua com o backup de rotina do Proxmox em outro disco ou num Proxmox Backup Server: ele é mais rápido pra restaurar. A nuvem é pra quando a casa toda falhar.

## Recuperar depois de um desastre

**Com outro Proxmox:** instala este programa nele e, ao ligar a conta, marca **Já tenho cópias** e preenche com os dados do kit. Usa o mesmo ID e a mesma chave do kit: com outra chave o Google não mostra os arquivos antigos.

**Só com um computador:** baixa a pasta pelo site do Google Drive e abre com o [rclone](https://rclone.org/downloads). O kit traz o arquivo pronto e o comando.

## Terminal

A tela usa o comando `nuvem`, que também funciona sozinho:

```bash
nuvem situacao
nuvem vms 107 105
nuvem enviar 107
nuvem ajustes limite=500000000000 semanas=4
nuvem restaurar vzdump-qemu-107-2026_12_25-23_08_57 900 local
```

## Extras

- **Complementos:** programas em `/etc/srvhome-nuvem/complementos/` rodam antes da cópia do dia e podem acrescentar arquivos. Exemplos em `exemplos/`: bancos PostgreSQL e configuração do pfSense, lidos de dentro do Proxmox Backup Server.
- **Zabbix:** em **Pastas e avisos**, `IP:10051/HOST` liga o envio de `nuvem.diario`, `nuvem.semanal` (0 = certo), `nuvem.diario.fim`, `nuvem.semanal.fim`, `nuvem.usado` e `nuvem.limite`. Os itens são do tipo trapper.
- **Atrás do nginx, sem porta própria:** `bash instalar.sh --nginx` e o modelo `exemplos/nginx.conf`.

## Atualizar e remover

```bash
git pull && bash instalar.sh
```

```bash
bash instalar.sh remover
```

Atualizar mantém tudo como está. Remover tira o programa e deixa as cópias, os ajustes e as senhas.

## Se der problema

| Sintoma | O que fazer |
|---|---|
| Esqueci a senha | No terminal do Proxmox, como root: `nuvem senha`. Ele mostra uma provisória e tira o bloqueio. Outro usuário: `nuvem senha nome` |
| "Muitas senhas erradas" | Depois de 5 erros a entrada fecha por 5 minutos, pra todo mundo |
| O navegador nem conecta | Teu IP não está liberado: `bash instalar.sh --acesso IP1,IP2` |
| Parou de copiar depois de 7 dias | O aplicativo ficou em **Testando** no Google. Publica e usa **Trocar conta do Google** |
| Uma cópia falhou | O motivo aparece no Histórico. Mais detalhes: `journalctl -u nuvem-semanal -u nuvem-diario` |

## Segurança

- `/etc/srvhome-nuvem` guarda a chave do Google e as senhas da criptografia. Só o root lê.
- As senhas da tela não ficam guardadas, só o resultado do `scrypt`. A sessão dura até 12 horas e cai depois de 2 horas com a tela fechada.
- Todo usuário da tela pode tudo nela, inclusive restaurar e apagar. Cria só pra quem tu confia.
- Pra ver o kit é preciso confirmar a senha. A abertura fica no histórico.
- Os arquivos baixados pela tela saem sem criptografia e podem ter senhas dentro.

## Licença

[MIT](LICENSE). Usa por tua conta e risco: testa a restauração antes de confiar.
