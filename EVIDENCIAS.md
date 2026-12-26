# Evidências do teste

Teste feito em 26/12/2026 num **Proxmox VE 9.3 recém-instalado**, numa máquina virtual criada só pra isso e apagada depois.

> **O que é real e o que é simulado.** Tudo aqui é a ferramenta de verdade: tela, criptografia, cópia, conferência e restauração. Só o destino foi simulado: em vez do Google Drive, uma pasta local, com o envio limitado a 80 Mbit/s. A cópia e a restauração de uma VM pelo **Google Drive de verdade** foram testadas à parte, em outro Proxmox. Os números estão no fim.

## Resultado

| Teste | Resultado |
|---|---|
| Instalar num Proxmox zerado, sem assinatura | Certo |
| Recusar endereço inválido, rede aberta pra todos e porta ocupada | Certo |
| Bloquear quem não está na lista de acesso | Certo, nem conecta |
| Senha padrão só serve pra criar a senha nova | Certo |
| Copiar uma VM e um container, com conferência do que chegou | Certo |
| **Apagar as duas máquinas e restaurar pela tela** | **Certo, arquivo idêntico** |
| Rotinas automáticas do dia e da semana | Certo |
| Cópia guardada não deixa apagar | Certo |
| Atualizar por cima mantém ajustes e senha | Certo |
| Recomeçar do zero e remover | Certo, as cópias ficam |

**Problemas achados no teste e já corrigidos:** restaurar container falhava por causa de uma permissão de pasta, e o limite de velocidade não era respeitado.

## 1. Instalar

```text
# bash instalar.sh --acesso <IP do meu computador>
instalando rclone
INSTALADO_OK
Abra no navegador: https://<IP do Proxmox>:8010/nuvem/
Primeira entrada: usuario admin, senha admin. A tela pede uma senha tua na hora.
```

## 2. Primeira entrada

![Login](evidencias/01-login.png)

A senha padrão só abre esta tela:

![Criar a senha](evidencias/02-primeira-senha.png)

## 3. Configurar

![Ligar a conta do Google](evidencias/03-ligar-google.png)

![Máquinas, horários e retenção](evidencias/04-maquinas-e-horarios.png)

![Kit de recuperação](evidencias/05-kit.png)

## 4. Copiar

Duas máquinas: `banco` (VM) e `site` (container). No `site` foi criado um arquivo de 300 MB, com o código de conferência anotado antes da cópia:

```text
793c49e06842822475a7e8c91b3ee06d  /srv/site/fotos.bin
```

![Escolher o que copiar](evidencias/07-escolher-copia.png)

![Copiando](evidencias/08-copiando.png)

![Cópias feitas](evidencias/09-copias-feitas.png)

## 5. O desastre

As duas máquinas foram apagadas do Proxmox, com disco e tudo. A lista de máquinas ficou vazia.

## 6. Restaurar

![Escolher onde restaurar](evidencias/10-restaurar.png)

A tela já mostra as máquinas como apagadas:

![Restaurando](evidencias/11-restaurando.png)

As duas voltaram e ligaram, vistas no painel do próprio Proxmox:

![Máquinas restauradas e ligadas no Proxmox](evidencias/12-proxmox-restauradas.png)

Dentro do container restaurado, o arquivo é **idêntico** ao de antes:

```text
arquivo de teste feito antes da copia
793c49e06842822475a7e8c91b3ee06d  /srv/site/fotos.bin
```

## 7. O painel

![Visão geral](evidencias/06-visao-geral.png)

![Retenção e limite](evidencias/13-retencao-e-limite.png)

![Internet](evidencias/14-internet.png)

![Refazer](evidencias/15-refazer.png)

![Usuários](evidencias/16-usuarios.png)

![Histórico](evidencias/17-historico.png)

![Tema escuro](evidencias/18-tema-escuro.png)

<img src="evidencias/19-celular.png" alt="No celular" width="320">

## 8. No Google Drive de verdade

Medido em outro Proxmox, com uma VM de banco de dados:

| O quê | Tamanho | Tempo | Velocidade |
|---|---|---|---|
| Enviar pro Google | 559 MB | 27 s | 163 Mbit/s |
| Restaurar do Google | 559 MB | 24 s | a VM ligou e o banco subiu |

## O que não foi testado

- Máquinas grandes, de centenas de GB.
- Cluster com mais de um Proxmox.
- Versões do Proxmox antes da 9.
