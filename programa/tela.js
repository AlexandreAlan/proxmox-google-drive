"use strict";
const $ = (s) => document.querySelector(s), caixa = $("#caixa"), tela = $("#tela");
let E = null, C = null, erroNuvem = "", passo = 0, espera = null, sujo = false, verTudo = false, faixa = 30, filtro = "tudo", soDe = 0;

// Tudo entra como texto, nunca como HTML
function h(tag, p, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(p || {})) {
    if (v === false || v == null) continue;
    if (k.startsWith("on")) e.addEventListener(k.slice(2), v);
    else if (["value", "checked", "disabled"].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? "" : v);
  }
  e.append(...filhos.flat(9).filter((f) => f != null && f !== false));
  return e;
}
const tam = (b) => { for (const [n, u] of [[1e12, "TB"], [1e9, "GB"], [1e6, "MB"], [1e3, "KB"]]) if (b >= n) return (b / n).toLocaleString("pt-BR", { maximumFractionDigits: b / n < 10 ? 1 : 0 }) + " " + u; return b + " B"; };
// Desenhos do menu, um traco so
const TRACOS = { nuvem: "M7 18a4.5 4.5 0 0 1-.5-9A5.5 5.5 0 0 1 17 9.6 4.2 4.2 0 0 1 16.8 18z", inicio: "M4 13h6V4H4zM14 20h6v-9h-6zM4 20h6v-3H4zM14 7h6V4h-6z", copias: "M4 7l8-4 8 4-8 4zM4 12l8 4 8-4M4 17l8 4 8-4", historico: "M12 7v5l3 2M4 12a8 8 0 1 0 2.5-5.8L4 8.500M4 4v4.500h4.500", config: "M4 7h9M17 7h3M4 17h3M11 17h9M15 5v4M9 15v4", escudo: "M12 3l7 3v5c0 4.500-3 8-7 10-4-2-7-5.500-7-10V6zM9 12l2 2 4-4", relogio: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0", semana: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4", disco: "M4 14h16v5H4zM6 5h12l2 9H4zM16 16.500h.1", raio: "M13 3L5 14h6l-1 7 8-11h-6z", tema: "M12 3v2M12 19v2M3 12h2M19 12h2M5.600 5.600l1.400 1.400M17 17l1.400 1.400M5.600 18.400L7 17M17 7l1.400-1.400M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0", ajuda: "M9 9a3 3 0 1 1 4 2.800c-.7.4-1 .9-1 1.700M12 17v.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0" };
function icone(n) { const N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg"), p = document.createElementNS(N, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("class", "icone"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", TRACOS[n]); s.append(p); return s; }
const dois = (n) => String(n).padStart(2, "0");
const quando = (d) => { d = new Date(typeof d === "number" ? d * 1000 : d); return `${dois(d.getDate())}/${dois(d.getMonth() + 1)}/${d.getFullYear()} ${dois(d.getHours())}:${dois(d.getMinutes())}`; };
const perto = (d) => { d = new Date(typeof d === "number" ? d * 1000 : d); const n = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5), q = { "-1": "ontem", 0: "hoje", 1: "amanhã" }[n]; return q ? `${q}, ${dois(d.getHours())}:${dois(d.getMinutes())}` : quando(d); };
const dura = (s) => (s < 90 ? `${Math.max(1, Math.round(s))} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} h`);
const dia = (s) => s.split("-").reverse().join("/");
const plural = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const FICA = { semanal: "É a da semana", mensal: "É a do mês", "semanal e mensal": "É a da semana e do mês", diaria: "Dentro da regra", guardada: "Guardada, não sai", sai: "Sai na próxima limpeza" };
const DIAS = { Sun: "Domingo", Mon: "Segunda", Tue: "Terça", Wed: "Quarta", Thu: "Quinta", Fri: "Sexta", Sat: "Sábado" };

function recado(t) { const r = $("#recado"); r.textContent = t; r.classList.add("ver"); clearTimeout(r.t); r.t = setTimeout(() => r.classList.remove("ver"), 4500); }

async function pedir(nome, corpo, repetir = true) {
  const r = await fetch("/nuvem/api/" + nome, corpo === undefined ? {} : { method: "POST", headers: { "Content-Type": "application/json", "X-Nuvem": nome === "entrar" ? "entrar" : E ? E.carimbo : "" }, body: JSON.stringify(corpo) });
  const d = await r.json().catch(() => ({ erro: "Resposta que não entendi." }));
  if (r.status === 419 && repetir) { E = await pedir("estado"); return pedir(nome, corpo, false); }
  if (!r.ok) { const e = new Error(d.erro ?? "Não deu certo."); e.codigo = r.status; throw e; }
  return d;
}
// Botao que trava enquanto trabalha e mostra o erro perto de quem clicou
function botao(texto, faz, p = {}) {
  const b = h("button", { type: "button", ...p, onclick: async () => { b.disabled = true; try { await faz(); } catch (e) { if (e.codigo === 401) return entrar(e.message); recado(e.message); } b.disabled = !!p.disabled; } }, texto);
  return b;
}
function abrir(...f) { caixa.replaceChildren(...f.flat()); caixa.showModal(); }
const fechar = () => caixa.close();
const pe = (...b) => h("div", { class: "pe" }, botao("Cancelar", fechar), b);

async function atualizar(nuvem = true) {
  clearTimeout(espera);
  try {
    const antes = E && E.rodando;
    E = await pedir("estado");
    if (E.trocar) return primeiraSenha();
    if (antes && !E.rodando) { nuvem = true; const u = E.log[0]; if (u) recado(u.ok ? "Terminou: " + frase(u) : "Falhou: " + (u.detalhe || frase(u))); }
    if (nuvem && E.ligada) { try { C = await pedir("copias"); erroNuvem = ""; } catch (e) { if (e.codigo === 401) throw e; erroNuvem = e.message; } }
    if (!E.ligada) C = null;
    if (sujo || (!nuvem && !document.body.classList.contains("fora") && (passo || !E.ligada || rota()[0] === "config"))) barra(); else desenhar();
  } catch (e) {
    if (e.codigo === 401) return entrar(e.message);
    recado("Sem resposta da tela. Tentando de novo…");
  }
  // Parada ou escondida, a pagina nao pergunta nada, e o programa desliga sozinho
  espera = setTimeout(() => { if (!document.hidden) atualizar(false); }, E && E.rodando ? 3000 : 120000);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden && E && !E.trocar) atualizar(false); });

const TEMAS = ["auto", "claro", "escuro"];
function tema(t) { if (t) try { localStorage.setItem("nuvem-tema", t); } catch { /* sem armazenamento, vale so agora */ } let v = t; if (!v) try { v = localStorage.getItem("nuvem-tema"); } catch { v = ""; } v = TEMAS.includes(v) ? v : "auto"; document.documentElement.dataset.tema = v; return v; }
tema();

/* ---------- entrada ---------- */
function campoSenha(t, auto) { const i = h("input", { type: "password", autocomplete: auto, maxlength: 200 }); return [i, h("label", { class: "campo" }, h("span", {}, t), i)]; }
// Formulario que envia com Enter e mostra o erro logo acima do botao
function formulario(texto, faz, ...partes) {
  const erro = h("p", { class: "erro", role: "alert", hidden: true }), b = h("button", { class: "cheio " + (["Remover", "Recomeçar"].includes(texto) ? "risca" : "forte") }, texto);
  return h("form", { onsubmit: async (ev) => { ev.preventDefault(); b.disabled = true; erro.hidden = true; try { await faz(); } catch (e) { erro.textContent = e.message; erro.hidden = false; } b.disabled = false; } }, partes, erro, b);
}
function soCartao(...f) { clearTimeout(espera); if (caixa.open) caixa.close(); document.body.classList.add("fora"); tela.replaceChildren(h("div", { class: "cartao" }, h("div", { class: "logo" }, icone("nuvem"), h("div", {}, h("b", {}, "Cópias na nuvem"), h("span", {}, "Proxmox no Google Drive"))), h("section", {}, f))); const i = tela.querySelector("input"); if (i) i.focus(); }

async function entrar(motivo) {
  E = null; C = null; sujo = false; passo = 0;
  $("#lado").replaceChildren();
  const U = h("input", { autocomplete: "username", autocapitalize: "none", spellcheck: "false", maxlength: 64 }), [S, s] = campoSenha("Senha", "current-password"), dica = h("p", { class: "fraco" });
  soCartao(h("h2", {}, "Entrar"), motivo && h("p", { class: "fraco" }, motivo), formulario("Entrar", async () => {
    try { await pedir("entrar", { usuario: U.value.trim().toLowerCase(), senha: S.value }); } catch (e) { S.value = ""; S.focus(); throw e; }
    await atualizar();
  }, h("label", { class: "campo" }, h("span", {}, "Usuário"), U), s), dica);
  const i = await pedir("inicio").catch(() => ({}));
  dica.replaceChildren(...(i.padrao ? ["Primeira vez? Usuário ", h("b", {}, "admin"), ", senha ", h("b", {}, "admin"), ". Tu cria a tua senha em seguida."] : ["Esqueceu a senha? No terminal do Proxmox: ", h("code", {}, "nuvem senha")]));
}
function formSenha(depois) {
  const [A, a] = campoSenha(E.trocar ? "Senha que tu acabou de usar" : "Senha atual", "current-password"), [N, n] = campoSenha("Senha nova, com 10 caracteres ou mais", "new-password"), [R, r] = campoSenha("Repete a senha nova", "new-password");
  return formulario("Trocar a senha", async () => {
    if (N.value !== R.value) throw new Error("As duas senhas novas estão diferentes.");
    await pedir("senha", { atual: A.value, nova: N.value }); recado("Senha trocada."); await depois();
  }, h("input", { autocomplete: "username", value: E.quem, hidden: true }), a, n, r);
}
function primeiraSenha() { soCartao(h("h2", {}, "Cria a tua senha"), h("p", { class: "fraco" }, "Essa que tu usou é provisória. O resto da tela só abre depois da troca."), formSenha(() => atualizar()), h("p", {}, botao("Sair", sair))); }
async function sair() { await pedir("sair", {}).catch(() => {}); entrar(""); }

const NOMES = { dias: "cópias do dia", semanas: "semanas", meses: "meses", limite: "limite", dia_ligada: "cópia do dia", semana_ligada: "cópia da semana", hora_dia: "horário do dia", hora_semana: "horário da semana", semana_dia: "dia da semana", pastas: "pastas", zabbix: "Zabbix", velocidade: "velocidade" };
const legivel = (t) => t.split(/ (?=\w+=)/).map((x) => { const [k, ...r] = x.split("="), v = r.join("="); return `${NOMES[k] || k} ${k === "limite" ? tam(Number(v)) : k === "velocidade" ? (v === "0" ? "sem limite" : v + " Mbit/s") : k.endsWith("_ligada") ? (v === "1" ? "ligada" : "desligada") : k === "semana_dia" ? DIAS[v] || v : v || "vazio"}`; }).join(", ");
function frase(u) {
  const nome = u.alvo.replace(/^diario\//, "do dia ").replace(/vzdump-\w+-(\d+)-(\d+)_(\d+)_(\d+)-(\d+)_(\d+)_\d+/, "da $1 de $4/$3/$2 $5:$6").replace(/(\d{4})-(\d\d)-(\d\d)/, "$3/$2/$1");
  return ({ diario: "Cópia do dia", semanal: "Cópia da semana, VMs " + nome, enviar: "Cópia na hora, VMs " + nome, apagar: "Apagou a cópia " + nome, restaurar: "Restaurou a cópia " + nome, guardar: "Guardou a cópia " + nome, soltar: "Soltou a cópia " + nome, vms: "Mudou as VMs: " + nome, ajustes: "Mudou os ajustes: " + legivel(u.alvo), zerar: "Recomeçou do zero", chave: "Abriu o kit de recuperação", baixar: "Baixou arquivo " + nome })[u.acao] || u.acao;
}

/* ---------- caminho ---------- */
const MENU = { inicio: "Visão geral", copias: "Cópias", historico: "Histórico", config: "Configurações", ajuda: "Ajuda" };
const CONFIG = { google: "Google Drive", maquinas: "Máquinas", horarios: "Horários", retencao: "Retenção e limite", internet: "Internet", extras: "Pastas e avisos", usuarios: "Usuários", refazer: "Refazer" };
function rota() { const [a, b] = location.hash.slice(1).split("/"); return [a in MENU ? a : "inicio", b in CONFIG ? b : "google"]; }
let ultima = location.hash;
addEventListener("hashchange", () => {
  if (location.hash === ultima) return;
  if (sujo && !confirm("Sair sem salvar o que tu mudou?")) { history.replaceState(null, "", ultima || "#inicio"); return; }
  ultima = location.hash; sujo = false; passo = 0;
  if (E && !E.trocar) { desenhar(); scrollTo(0, 0); }
});
const ir = (c) => { location.hash = c; };

/* ---------- visao geral ---------- */
function barra() {
  const velha = $("#barra"), nova = h("div", { id: "barra" });
  if (E.rodando) {
    const l = E.saida, i = l.findLastIndex((x) => /\d+%/.test(x)), envio = i >= 0 && i === l.length - 1 ? l[i].match(/(\d+)%, ([\d.]+ \S+\/s), ETA (\S+)/) : null, cru = l.filter((x) => !/NOTICE/.test(x)).at(-1) || "", leu = cru.match(/^progress (\d+)%/), passo1 = leu ? `Restaurando, ${leu[1]}%` : /^(copiando|enviando|conferindo|apagando|complemento)/.test(cru) ? cru[0].toUpperCase() + cru.slice(1) : /restor|extract|recover|volume|filesystem|superblock|sparse|space red|rescan|identity|^\s+\d/i.test(cru) ? "Restaurando a máquina" : "";
    nova.append(h("section", { class: "tarefa" }, h("div", { class: "linha" }, h("i", { class: "roda" }), h("b", {}, envio ? `Enviando pro Google, ${envio[1]}%` : passo1 || (E.rodando === "nuvem-tarefa" ? "Trabalhando…" : "Cópia automática em andamento")), envio && h("span", { class: "fraco" }, `${envio[2].replace(/[\d.]+/, (n) => Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 1 })).replace("MiB", "MB").replace("KiB", "KB")} ${/\d/.test(envio[3]) ? " · falta " + envio[3] : ""}`)),
      envio && h("div", { class: "medidor" }, h("i", { style: `width:${envio[1]}%` })), l.length > 1 && h("details", {}, h("summary", {}, "Detalhes"), h("pre", {}, l.join("\n")))));
  }
  const aberto = velha && velha.querySelector("details[open]"); if (aberto && nova.querySelector("details")) nova.querySelector("details").open = true;
  if (velha) velha.replaceWith(nova);
  return nova;
}
function titulo(t, sub, ...b) { return h("div", { class: "titulo" }, h("div", {}, h("h1", {}, t), sub && h("p", { class: "fraco" }, sub)), h("div", { class: "linha" }, b)); }
const ultimo = (n) => E.log.find((u) => u.acao === n);

// Velocidade medida nos ultimos envios grandes, em bits por segundo
function ritmo() { const e = E.envios.slice(-5), s = e.reduce((a, x) => a + x[2], 0); return s ? (e.reduce((a, x) => a + x[1], 0) * 8000) / s : 0; }
const mbit = (v) => (v / 1e6).toLocaleString("pt-BR", { maximumFractionDigits: v < 1e7 ? 1 : 0 }) + " Mbit/s";
const tamanhoDe = (id) => { const c = C && C.vms.find((v) => v.id === id); return c ? c.bytes : 0; };
function previsao() {
  const u = E.uso, a = u[0], b = u.at(-1); if (u.length < 5 || b[0] - a[0] < 7 * 86400) return "Previsão aparece com 7 dias de uso";
  const porDia = ((b[1] - a[1]) / (b[0] - a[0])) * 86400, faltam = (E.ajustes.limite - b[1]) / porDia;
  return porDia <= 0 || faltam > 1825 ? "Neste ritmo, sobra espaço por anos" : `Neste ritmo, enche em ${faltam > 60 ? Math.round(faltam / 30) + " meses" : plural(Math.max(0, Math.round(faltam)), "dia", "dias")}`;
}
function pontos() {
  const a = E.ajustes, agora = Date.now() / 1000, usado = C ? C.bytes : 0, com = new Set(C ? C.vms.map((v) => v.id) : []), D = ultimo("diario"), S = ultimo("semanal"), sem = C ? E.maquinas.filter((m) => E.lista.includes(m.id) && !com.has(m.id)) : [];
  const teste = E.log.find((u) => u.acao === "restaurar" && u.ok), copia = (u, liga, dias) => (!liga ? "desligada" : !u ? "ainda não rodou" : !u.ok ? "falhou" : agora - u.t > dias * 86400 ? "atrasada" : "");
  const d = copia(D, a.dia_ligada, 1.2), s = copia(S, a.semana_ligada, 8);
  return [
    ["Conta do Google respondendo", !erroNuvem, erroNuvem, "Ver a conta", () => ir("config/google")],
    ["Kit de recuperação guardado", E.kit, "Sem ele, se este Proxmox morrer, ninguém abre as cópias", "Abrir o kit", caixaChave],
    ["Cópia do dia em ordem", !d, d, d === "desligada" ? "Ligar" : "Ver", () => ir(d === "desligada" ? "config/horarios" : "historico")],
    ["Cópia da semana em ordem", !s, s, s === "desligada" ? "Ligar" : "Ver", () => ir(s === "desligada" ? "config/horarios" : "historico")],
    ["Máquinas escolhidas na nuvem", E.lista.length > 0 && !sem.length, sem.length ? "Falta a primeira de " + sem.map((m) => m.nome).join(", ") : "Nenhuma escolhida", sem.length ? "Copiar" : "Escolher", sem.length ? caixaEnviar : () => ir("config/maquinas")],
    ["Espaço com folga", usado < a.limite * .9, "Passou de 90% do limite", "Ajustar", () => ir("config/retencao")],
    ["Restauração testada", !!teste && agora - teste.t < 90 * 86400, teste ? "O último teste faz mais de 90 dias" : "Backup só vale depois de testado", "Testar", () => ir("copias")]];
}
function protecao() {
  const p = pontos(), certos = p.filter((x) => x[1]).length, falta = p.length - certos, N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg");
  s.setAttribute("viewBox", "0 0 100 100"); s.setAttribute("role", "img"); s.setAttribute("aria-label", `${certos} de ${p.length} pontos em ordem`);
  const V = 2 * Math.PI * 42; for (const [c, w] of [["var(--trilho)", V], [falta ? (falta > 2 ? "var(--erro-forte)" : "var(--alerta)") : "var(--certo-forte)", (V * certos) / p.length]]) { const e = document.createElementNS(N, "circle"); for (const [k, v] of Object.entries({ cx: 50, cy: 50, r: 42, fill: "none", stroke: c, "stroke-width": 9, "stroke-linecap": "round", "stroke-dasharray": `${w} ${V}`, transform: "rotate(-90 50 50)" })) e.setAttribute(k, v); s.append(e); }
  return h("section", { class: "protecao" }, h("div", { class: "anel" }, s, h("div", {}, h("b", {}, `${certos}/${p.length}`), h("span", {}, "em ordem"))),
    h("div", { class: "dizer" }, h("h2", {}, falta ? (falta > 2 ? "Precisa de atenção" : "Falta pouco") : "Tudo protegido"), h("p", { class: "fraco" }, falta ? `${plural(falta, "ponto pede", "pontos pedem")} a tua atenção.` : "Cópias em dia, kit guardado e restauração testada.")),
    h("ul", { class: "checagem" }, [...p].sort((a, b) => !!a[1] - !!b[1]).map(([t, ok, porque, b, f]) => h("li", { class: ok ? "ok" : "falta" }, h("i", { "aria-hidden": "true" }, ok ? "✔" : "!"), h("span", {}, t, !ok && porque && h("small", {}, porque)), !ok && botao(b, f)))));
}
function numeros() {
  const a = E.ajustes, usado = C ? C.bytes : (E.uso.at(-1) || [0, 0])[1], parte = usado / a.limite, v = ritmo(), total = E.lista.reduce((x, id) => x + tamanhoDe(id), 0);
  const cel = (ic, t, ...f) => h("section", { class: "cel" }, h("span", { class: "nome" }, h("i", { class: "ficha" }, icone(ic)), t), f);
  const copia = (ic, t, u, prox) => cel(ic, t, h("b", { class: u ? (u.ok ? "certo" : "erro") : "" }, u ? (u.ok ? "✔ Deu certo" : "✖ Falhou") : "Ainda não rodou"), h("span", { class: "fraco" }, u ? "Última: " + perto(u.t) : "", u ? h("br") : "", prox ? "Próxima: " + perto(prox) : "Automática desligada"));
  return h("div", { class: "numeros" }, copia("relogio", "Cópia do dia", ultimo("diario"), E.proxima.dia), copia("semana", "Cópia da semana", ultimo("semanal"), E.proxima.semana),
    cel("disco", "Espaço usado", h("b", {}, tam(usado)), h("div", { class: "medidor" }, h("i", { style: `width:${Math.min(parte * 100, 100)}%;${parte > .9 ? "background:var(--erro)" : ""}` })), h("span", { class: "fraco" }, `${(parte * 100).toLocaleString("pt-BR", { maximumFractionDigits: parte < .1 ? 2 : 0 })}% de ${tam(a.limite)}`, h("br"), C && C.google.length === 2 ? `Livre na conta: ${tam(C.google[1])}` : "")),
    cel("raio", "Velocidade de envio", h("b", {}, v ? mbit(v) : "Sem medida"), h("span", { class: "fraco" }, v ? (total ? `A cópia da semana leva uns ${dura((total * 8) / v)}` : "Média dos últimos envios") : "Aparece depois da primeira cópia grande", h("br"), a.velocidade ? `Limitada a ${a.velocidade} Mbit/s` : "Sem limite")));
}
function grafico() {
  const todos = E.uso, corte = Date.now() / 1000 - faixa * 86400, pontos = faixa ? todos.filter((p) => p[0] >= corte) : todos;
  const opcoes = h("div", { class: "abas curtas" }, [[7, "7 dias"], [30, "30 dias"], [0, "Tudo"]].map(([n, t]) => h("button", { "aria-pressed": String(faixa === n), onclick: () => { faixa = n; desenhar(); } }, t)));
  const s0 = h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Espaço usado no Google"), h("span", { class: "fraco" }, previsao()), opcoes));
  if (pontos.length < 2) return s0.append(h("p", { class: "fraco" }, "O gráfico aparece depois da segunda cópia.")), s0;
  const L = 600, A = 170, topo = Math.max(...pontos.map((p) => p[1])) * 1.1 || 1, bruto = topo / 3, dez = 10 ** Math.floor(Math.log10(bruto)), degrau = [1, 2, 5, 10].map((m) => m * dez).find((v) => v >= bruto), max = degrau * 3, t0 = pontos[0][0], t1 = pontos.at(-1)[0];
  const x = (t) => ((t - t0) / (t1 - t0 || 1)) * L, y = (v) => A - (v / max) * (A - 8);
  const N = "http://www.w3.org/2000/svg", s = document.createElementNS(N, "svg");
  s.setAttribute("viewBox", `0 0 ${L} ${A}`); s.setAttribute("preserveAspectRatio", "none"); s.setAttribute("role", "img"); s.setAttribute("aria-label", `Espaço usado: de ${tam(pontos[0][1])} a ${tam(pontos.at(-1)[1])}`);
  const por = (tag, a) => { const e = document.createElementNS(N, tag); for (const k in a) e.setAttribute(k, a[k]); s.append(e); return e; };
  const linha = pontos.map((p, i) => (i ? "L" : "M") + x(p[0]).toFixed(1) + " " + y(p[1]).toFixed(1)).join("");
  for (const n of [0, 1, 2, 3]) por("path", { d: `M0 ${y(n * degrau)}H${L}`, stroke: "var(--linha)", "vector-effect": "non-scaling-stroke" });
  por("path", { d: `${linha}L${x(t1)} ${A}L${x(t0)} ${A}Z`, fill: "var(--azul)", opacity: .12 });
  por("path", { d: linha, fill: "none", stroke: "var(--azul)", "stroke-width": 2, "vector-effect": "non-scaling-stroke", "stroke-linejoin": "round" });
  const guia = por("path", { stroke: "var(--fraca)", "vector-effect": "non-scaling-stroke", visibility: "hidden" }), dica = h("div", { class: "dica", hidden: true });
  const area = h("div", { class: "area" }, s, dica);
  area.addEventListener("pointermove", (ev) => {
    const r = s.getBoundingClientRect(), px = ((ev.clientX - r.left) / r.width) * L;
    const p = pontos.reduce((a, b) => (Math.abs(x(b[0]) - px) < Math.abs(x(a[0]) - px) ? b : a));
    guia.setAttribute("d", `M${x(p[0])} 0V${A}`); guia.setAttribute("visibility", "visible");
    dica.hidden = false; dica.textContent = `${tam(p[1])} · ${quando(p[0])}`; dica.style.left = Math.min(Math.max((x(p[0]) / L) * r.width, 85), r.width - 85) + "px";
  });
  area.addEventListener("pointerleave", () => { dica.hidden = true; guia.setAttribute("visibility", "hidden"); });
  s0.append(h("div", { class: "grafico" }, h("div", { class: "eixo" }, [3, 2, 1, 0].map((n) => h("span", {}, n ? tam(n * degrau) : "0"))), area, h("span"), h("div", { class: "datas" }, h("span", {}, quando(t0)), h("span", {}, quando(t1)))));
  return s0;
}
function quinzena() {
  const hoje = new Date(), dd = [...Array(14)].map((_, i) => new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() - 13 + i));
  const fila = (acao, t) => [h("span", { class: "fraco" }, t), dd.map((d) => {
    const u = E.log.find((l) => l.acao === acao && new Date(l.t * 1000).toDateString() === d.toDateString()), dizer = `${dois(d.getDate())}/${dois(d.getMonth() + 1)}: ${u ? (u.ok ? "deu certo" : "falhou") : "sem cópia"}`;
    return h("i", { class: "dia " + (u ? (u.ok ? "sim" : "nao") : ""), title: dizer, role: "img", "aria-label": dizer }, u ? (u.ok ? "✔" : "✖") : "");
  })];
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Últimos 14 dias")), h("div", { class: "rola" }, h("div", { class: "quinzena" }, h("span"), dd.map((d) => h("span", { class: "fraco num" }, dois(d.getDate()))), fila("diario", "Do dia"), fila("semanal", "Da semana"))));
}
function protegidas() {
  const linha = (m) => { const c = C ? C.vms.filter((v) => v.id === m.id) : [], na = E.lista.includes(m.id);
    return h("tr", {}, h("td", {}, m.nome, h("span", { class: "fraco" }, ` ${m.id} · ${m.tipo}`)), h("td", {}, h("span", { class: "selo " + (c.length ? "sim" : na ? "aviso" : "") }, c.length ? "✔ Na nuvem" : na ? "! Falta a primeira" : "Fora da lista")), h("td", { class: "n" }, c.length || "–"), h("td", { class: "fraco" }, c.length ? quando(c[0].quando) : "–")); };
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Máquinas"), h("span", { class: "fraco" }, `${E.lista.length} de ${E.maquinas.length} vão pra nuvem`), botao("Escolher", () => ir("config/maquinas"))),
    h("div", { class: "rola" }, h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "Máquina"), h("th", {}, "Situação"), h("th", { class: "n" }, "Cópias"), h("th", {}, "Última"))), h("tbody", {}, [...E.maquinas].sort((a, b) => E.lista.includes(b.id) - E.lista.includes(a.id) || a.id - b.id).map(linha)))));
}
function paginaInicio() {
  return [titulo("Visão geral", C ? `${plural(C.vms.length, "cópia de máquina", "cópias de máquinas")} e ${plural(C.dias.length, "dia", "dias")} de configurações no Google Drive` : null, botao("Copiar máquinas agora", caixaEnviar, { class: "forte", disabled: !!E.rodando })), barra(), protecao(), numeros(), h("div", { class: "lados" }, h("div", {}, grafico(), protegidas()), h("div", {}, quinzena(), tabelaLog("Últimas atividades", E.log.slice(0, 7), true)))];
}

/* ---------- copias e historico ---------- */
const guardarBotao = (c) => botao(c.motivo === "guardada" ? "Soltar" : "Guardar", async () => { await pedir("guardar", { copia: c.copia, sim: c.motivo !== "guardada" }); recado(c.motivo === "guardada" ? "Voltou pra regra normal." : "Guardada: não sai sozinha nem dá pra apagar."); await atualizar(); }, { title: "Guardada, a cópia não sai na limpeza" });
const apagarBotao = (c, nome) => botao("Apagar", () => abrir(h("h2", {}, "Apagar esta cópia?"), h("p", {}, nome), c.unica && h("p", { class: "erro" }, h("b", {}, "É a única cópia desta máquina na nuvem.")),
  h("p", { class: "fraco" }, "Ela vai pra lixeira do teu Google Drive e o Google apaga de vez depois de 30 dias."), pe(botao("Apagar", async () => { await pedir("apagar", { copia: c.copia }); fechar(); await atualizar(false); }, { class: "perigo" }))), { class: "perigo", disabled: c.motivo === "guardada" || !!E.rodando });

function vms() {
  const s = h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Cópias das VMs"), h("span", { class: "fraco" }, "Máquinas completas, prontas pra restaurar"), botao("Copiar agora", caixaEnviar, { disabled: !!E.rodando })));
  if (erroNuvem) return s.append(h("p", { class: "erro" }, erroNuvem)), s;
  if (!C.vms.length) return s.append(h("p", { class: "fraco" }, "Nenhuma ainda. Usa o Copiar agora pra mandar a primeira.")), s;
  const quais = [...new Map(C.vms.map((c) => [c.id, c.nome]))], lista = C.vms.filter((c) => !soDe || c.id === soDe);
  if (quais.length > 1) s.append(h("div", { class: "fichas" }, [[0, "Todas"], ...quais].map(([id, n]) => h("button", { "aria-pressed": String(soDe === id), onclick: () => { soDe = id; desenhar(); } }, n, id ? h("span", { class: "fraco" }, " " + C.vms.filter((c) => c.id === id).length) : ""))));
  s.append(h("div", { class: "rola" }, h("table", {}, h("thead", {}, h("tr", {}, ["Máquina", "Quando"].map((t) => h("th", {}, t)), h("th", { class: "n" }, "Tamanho"), h("th", {}, "Retenção"), h("th"))), h("tbody", {}, lista.map((c) => {
    c.unica = C.vms.filter((o) => o.id === c.id).length === 1;
    const nome = `${c.nome} (${c.id}), ${quando(c.quando)}, ${tam(c.bytes)}`;
    return h("tr", {}, h("td", {}, c.nome, h("span", { class: "fraco" }, ` ${c.id} · ${c.tipo}`)), h("td", {}, quando(c.quando)), h("td", { class: "n" }, tam(c.bytes)), h("td", { class: c.motivo === "sai" ? "erro" : "fraco" }, FICA[c.motivo]),
      h("td", { class: "acoes" }, botao("Restaurar", () => caixaRestaurar(c, nome), { disabled: !!E.rodando }), guardarBotao(c), apagarBotao(c, nome)));
  })))));
  return s;
}
function dias() {
  const s = h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Cópias do dia"), h("span", { class: "fraco" }, "Configurações do Proxmox e complementos"), botao("Copiar agora", async () => { await pedir("enviar", {}); await atualizar(false); }, { disabled: !!E.rodando })));
  if (erroNuvem || !C.dias.length) return s.append(h("p", { class: "fraco" }, erroNuvem || "Nenhuma ainda.")), s;
  const lista = verTudo ? C.dias : C.dias.slice(0, 7);
  s.append(h("div", { class: "rola" }, h("table", {}, h("tbody", {}, lista.map((c) => h("tr", {}, h("td", {}, dia(c.dia)), h("td", { class: "n" }, tam(c.bytes)), h("td", { class: c.motivo === "sai" ? "erro" : "fraco" }, FICA[c.motivo]),
    h("td", { class: "acoes" }, botao("Baixar", () => abrir(h("h2", {}, "Arquivos de " + dia(c.dia)), h("ul", {}, c.arquivos.map((a) => h("li", {}, h("a", { href: `/nuvem/baixar/${c.dia}/${a.nome}` }, a.nome), h("span", { class: "fraco" }, " " + tam(a.bytes))))),
      h("p", { class: "fraco" }, "Já saem abertos, sem criptografia. Podem ter senhas dentro: apaga do computador depois de usar."), h("div", { class: "pe" }, botao("Fechar", fechar)))), guardarBotao(c), apagarBotao(c, "Configurações de " + dia(c.dia)))))))));
  if (C.dias.length > 7) s.append(botao(verTudo ? "Mostrar menos" : `Ver os ${C.dias.length} dias`, () => { verTudo = !verTudo; desenhar(); }));
  return s;
}
function tabelaLog(nome, l, curto) {
  const s = h("section", {}, h("div", { class: "topo" }, h("h2", {}, nome), h("span", { class: "fraco" }), curto && botao("Ver tudo", () => ir("historico"))));
  if (!l.length) return s.append(h("p", { class: "fraco" }, "Nada por aqui.")), s;
  s.append(h("div", { class: "rola" }, h("table", {}, h("tbody", {}, l.map((u) => h("tr", {}, h("td", { class: "fraco junto" }, curto ? quando(u.t).replace(/\/\d{4}/, "") : quando(u.t)), h("td", { class: (u.ok ? "certo" : "erro") + " junto" }, curto ? h("span", { title: u.ok ? "Deu certo" : "Falhou" }, u.ok ? "✔" : "✖") : u.ok ? "✔ Certo" : "✖ Falhou"), h("td", {}, frase(u), u.detalhe && !curto && h("span", { class: "fraco" }, " · " + u.detalhe)), !curto && h("td", { class: "fraco" }, u.quem === "automatico" ? "automático" : u.quem)))))));
  return s;
}
function planilha() {
  // Aspas sempre, e apostrofo na frente do que o Excel leria como formula
  const c = (v) => `"${String(v).replace(/^[=+\-@]/, "'$&").replaceAll('"', '""')}"`, l = [["Quando", "Resultado", "O quê", "Detalhe", "Quem"], ...E.log.map((u) => [quando(u.t), u.ok ? "Certo" : "Falhou", frase(u), u.detalhe, u.quem])];
  const url = URL.createObjectURL(new Blob(["\ufeff" + l.map((x) => x.map(c).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  h("a", { href: url, download: `historico-nuvem-${E.casa}.csv` }).click(); setTimeout(() => URL.revokeObjectURL(url), 5000);
}
function paginaHistorico() {
  const F = { tudo: ["Tudo", () => true], copias: ["Cópias", (u) => ["diario", "semanal", "enviar"].includes(u.acao)], mudancas: ["Mudanças", (u) => !["diario", "semanal", "enviar"].includes(u.acao)], falhas: ["Falhas", (u) => !u.ok] };
  return [titulo("Histórico", "Tudo que foi copiado, apagado, restaurado ou mudado", botao("Baixar planilha", planilha)), barra(), h("div", { class: "abas" }, Object.entries(F).map(([k, [t]]) => h("button", { "aria-pressed": String(filtro === k), onclick: () => { filtro = k; desenhar(); } }, t))),
    tabelaLog(F[filtro][0], E.log.filter(F[filtro][1])), entradas()];
}

/* ---------- configuracoes ---------- */
const mexeu = () => { sujo = true; };
function escolhaVms(marcadas, conta = true) {
  const m = new Set(marcadas), d = h("div", { class: "escolha" }, E.maquinas.map((v) => h("label", { class: "marca" }, h("input", { type: "checkbox", checked: m.has(v.id), onchange: (e) => { if (conta) mexeu(); e.target.checked ? m.add(v.id) : m.delete(v.id); } }), v.nome, h("span", { class: "fraco" }, `${v.id} · ${v.tipo}`))));
  return [d, () => [...m].sort((a, b) => a - b)];
}
// Cada parte devolve o que mostra e uma funcao com os valores escolhidos
function parteMaquinas() {
  const [lista, ids] = escolhaVms(E.lista);
  return [h("div", {}, h("h3", {}, "Quais máquinas vão pra nuvem"), lista, h("p", { class: "fraco" }, "Máquina nova nunca entra sozinha.")), () => ({ ids: ids() })];
}
function parteHorarios(comeco) {
  const a = E.ajustes, liga = (k) => h("input", { type: "checkbox", checked: comeco ? true : !!a[k], onchange: mexeu }), DL = liga("dia_ligada"), SL = liga("semana_ligada");
  const hora = (k) => h("input", { type: "time", value: a[k], oninput: mexeu, "aria-label": "Horário" }), HD = hora("hora_dia"), HS = hora("hora_semana");
  const SD = h("select", { onchange: mexeu, "aria-label": "Dia da semana" }, Object.entries(DIAS).map(([v, t]) => h("option", { value: v }, t))); SD.value = a.semana_dia;
  return [h("div", {}, h("h3", {}, "Quando copiar"), h("div", { class: "linha" }, h("label", { class: "marca" }, DL, "Configurações, todo dia às"), HD), h("div", { class: "linha" }, h("label", { class: "marca" }, SL, "Máquinas, toda semana,"), SD, "às", HS), h("p", { class: "fraco" }, "Escolhe um horário longe do teu backup de casa.")),
    () => ({ dia_ligada: +DL.checked, semana_ligada: +SL.checked, hora_dia: HD.value, hora_semana: HS.value, semana_dia: SD.value })];
}
function parteRetencao() {
  const a = E.ajustes, num = (k, min, max) => h("input", { type: "number", min, max, value: a[k], oninput: () => { mexeu(); previa(); }, "aria-label": k });
  const D = num("dias", 1, 365), S = num("semanas", 1, 52), M = num("meses", 0, 60), tb = a.limite >= 1e12;
  const LV = h("input", { type: "number", min: 1, step: "any", value: a.limite / (tb ? 1e12 : 1e9), oninput: mexeu, "aria-label": "Limite" }), LU = h("select", { onchange: mexeu, "aria-label": "Unidade" }, h("option", { value: 1e9 }, "GB"), h("option", { value: 1e12 }, "TB")); LU.value = tb ? 1e12 : 1e9;
  const aviso = h("p", { class: "fraco" }, "A limpeza acontece depois de cada cópia. Mudar aqui não apaga nada na hora.");
  let relogio;
  function previa() { clearTimeout(relogio); relogio = setTimeout(async () => { try { const r = await pedir(`previa?dias=${D.value}&semanas=${S.value}&meses=${M.value}`); aviso.className = r.saem.length ? "erro" : "fraco"; aviso.textContent = r.saem.length ? `Com esta regra, ${plural(r.saem.length, "cópia sai", "cópias saem")} na próxima limpeza.` : "Com esta regra, nenhuma cópia de hoje sai."; } catch (e) { aviso.className = "erro"; aviso.textContent = e.message; } }, 400); }
  return [h("div", { class: "duas" }, h("div", {}, h("h3", {}, "Quanto guardar"), h("div", { class: "linha" }, D, "cópias do dia"), h("div", { class: "linha" }, S, "semanas de cada máquina"), h("div", { class: "linha" }, M, "meses de cada máquina"), aviso),
    h("div", {}, h("h3", {}, "Limite no Google Drive"), h("div", { class: "linha" }, LV, LU), h("p", { class: "fraco" }, "Se uma cópia for passar disso, ela não sobe e fica registrada como falha."))), () => {
    const lim = Math.round(Number(LV.value) * Number(LU.value));
    if (!(lim >= 1e9)) throw new Error("O limite precisa ser de pelo menos 1 GB.");
    if (lim < (C ? C.bytes : 0)) throw new Error("O limite ficou menor do que já está usado. Apaga cópias antes.");
    return { dias: D.value, semanas: S.value, meses: M.value, limite: lim };
  }];
}
function parteInternet() {
  const V = h("input", { type: "number", min: 0, max: 10000, value: E.ajustes.velocidade, oninput: mexeu, "aria-label": "Limite de envio" }), v = ritmo(), alvo = E.lista.map((id) => E.maquinas.find((m) => m.id === id)).filter(Boolean);
  return [h("div", { class: "duas" }, h("div", {}, h("h3", {}, "Limite de envio"), h("div", { class: "linha" }, V, "Mbit/s"), h("p", { class: "fraco" }, "0 usa tudo que tiver. Com limite, a cópia demora mais e não atrapalha quem está usando a internet. O que conta é o upload, quase sempre bem menor que o download.")),
    h("div", {}, h("h3", {}, "Quanto demora"), v ? h("table", {}, h("tbody", {}, alvo.map((m) => { const b = tamanhoDe(m.id); return h("tr", {}, h("td", {}, m.nome), h("td", { class: "n" }, b ? tam(b) : "–"), h("td", { class: "n" }, b ? dura((b * 8) / v) : "sem cópia ainda")); }))) : null, h("p", { class: "fraco" }, v ? `Pela média dos últimos envios, ${mbit(v)}.` : "Aparece depois da primeira cópia de máquina."))), () => ({ velocidade: V.value })];
}
function parteExtras() {
  const P = h("textarea", { rows: 4, spellcheck: "false", placeholder: "/root/scripts", oninput: mexeu }), Z = h("input", { value: E.ajustes.zabbix, spellcheck: "false", placeholder: "192.168.0.20:10051/PROXMOX", oninput: mexeu }); P.value = E.ajustes.pastas.split(" ").join("\n");
  return [h("div", { class: "duas" }, h("div", {}, h("h3", {}, "Pastas a mais na cópia do dia"), h("label", { class: "campo" }, h("span", {}, "Uma por linha. /etc e /usr/local já vão sempre."), P)), h("div", {}, h("h3", {}, "Avisos no Zabbix"), h("label", { class: "campo" }, h("span", {}, "endereço:porta/host. Vazio desliga."), Z))), () => ({ pastas: P.value.split(/\s+/).filter(Boolean).join(" "), zabbix: Z.value.trim() })];
}
async function salvar(quer) {
  const { ids, ...resto } = quer, novo = Object.fromEntries(Object.entries(resto).filter(([k, v]) => String(v) !== String(E.ajustes[k])));
  if (Object.keys(novo).length) await pedir("ajustes", novo);
  if (ids && String(ids) !== String(E.lista)) await pedir("vms", { ids });
  sujo = false; recado("Salvo.");
}
function cartaoAjuste(nome, [corpo, valores]) {
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, nome)), corpo, h("div", { class: "linha rodape" }, botao("Salvar", async () => { await salvar(valores()); await atualizar(); }, { class: "forte" }), botao("Desfazer", () => { sujo = false; desenhar(); })));
}
function cartaoConta() {
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Conta ligada"), h("span", { class: "fraco" }), h("span", { class: "selo " + (erroNuvem ? "aviso" : "sim") }, erroNuvem ? "! Sem resposta" : "✔ Respondendo")),
    h("dl", {}, h("dt", {}, "Pasta no Drive"), h("dd", {}, E.conta.pasta), h("dt", {}, "ID do cliente"), h("dd", {}, E.conta.id), h("dt", {}, "Permissão"), h("dd", {}, "Só os arquivos criados por este programa"), h("dt", {}, "Kit de recuperação"), h("dd", { class: E.kit ? "" : "erro" }, E.kit ? "Guardado" : "Ainda não guardado")),
    h("div", { class: "linha rodape" }, botao("Abrir o kit", caixaChave, { class: "forte" }), botao("Trocar conta ou chave", (ev) => { $("#troca").hidden = false; $("#troca").scrollIntoView({ behavior: "smooth" }); })));
}
function entradas() {
  const O = { entrou: "Entrou", saiu: "Saiu", errou: "Senha errada", trocou: "Trocou a senha", criou: "Usuário criado", removeu: "Usuário removido", provisoria: "Senha provisória pelo terminal" };
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Entradas na tela")), h("div", { class: "rola" }, h("table", {}, h("tbody", {}, E.acessos.map((x) => h("tr", {}, h("td", { class: "fraco junto" }, quando(x.t)), h("td", { class: x.ok ? "" : "erro" }, O[x.acao] || x.acao), h("td", {}, x.alvo), h("td", { class: "fraco" }, x.quem)))))));
}
function cartaoUsuarios() {
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, "Usuários"), h("span", { class: "fraco" }, "Todo usuário daqui pode tudo nesta tela"), botao("Novo usuário", usuarioNovo)),
    h("table", {}, h("tbody", {}, E.usuarios.map((u) => h("tr", {}, h("td", {}, u, u === E.quem && h("span", { class: "fraco" }, " (tu)")), h("td", { class: "acoes" }, u === E.quem ? botao("Trocar minha senha", caixaSenha) : botao("Remover", () => usuarioFora(u), { class: "perigo" })))))));
}
function caixaSenha() { abrir(h("h2", {}, "Trocar minha senha"), formSenha(async () => { fechar(); await atualizar(false); }), h("div", { class: "pe" }, botao("Cancelar", fechar))); caixa.querySelector("input[type=password]").focus(); }
function usuarioNovo() {
  const U = h("input", { autocomplete: "off", autocapitalize: "none", spellcheck: "false", maxlength: 31 }), [S, s] = campoSenha("Confirma a tua senha", "current-password");
  abrir(h("h2", {}, "Novo usuário"), formulario("Criar", async () => {
    const r = await pedir("usuario_novo", { usuario: U.value.trim().toLowerCase(), senha: S.value });
    caixa.replaceChildren(h("h2", {}, "Usuário criado"), h("p", {}, "Passa estes dados pra pessoa. A senha aparece só agora e ela troca na primeira entrada."), h("pre", {}, `usuário: ${U.value.trim().toLowerCase()}\nsenha: ${r.provisoria}`), h("div", { class: "pe" }, botao("Fechar", async () => { fechar(); await atualizar(); })));
  }, h("label", { class: "campo" }, h("span", {}, "Usuário"), U), s), h("div", { class: "pe" }, botao("Cancelar", fechar)));
}
function usuarioFora(u) {
  const [S, s] = campoSenha("Confirma a tua senha", "current-password");
  abrir(h("h2", {}, `Remover ${u}?`), h("p", {}, "Se estiver com a tela aberta, sai na hora."), formulario("Remover", async () => { await pedir("usuario_fora", { usuario: u, senha: S.value }); fechar(); recado("Usuário removido."); await atualizar(); }, s), h("div", { class: "pe" }, botao("Cancelar", fechar)));
}

function cartoesRefazer() {
  return [h("section", {}, h("h2", {}, "Refazer o passo a passo"), h("p", {}, "Passa de novo por conta, máquinas, horários, retenção e kit, já com os valores de hoje. Só muda o que tu salvar."), h("div", { class: "linha" }, botao("Começar", () => { passo = 1; desenhar(); scrollTo(0, 0); }, { class: "forte" }))),
    h("section", { class: "risco" }, h("h2", {}, "Recomeçar do zero"), h("ul", {}, h("li", {}, "Desliga a conta do Google e as cópias automáticas, e volta os ajustes pro padrão."), h("li", {}, "As cópias que já estão no Google ficam lá. Pra abrir elas de novo, precisa do kit."), h("li", {}, "Os usuários desta tela e as máquinas do Proxmox não mudam.")), !E.kit && h("p", { class: "erro" }, "Primeiro guarda o kit de recuperação."),
      h("div", { class: "linha" }, botao("Recomeçar do zero", caixaZerar, { class: "perigo", disabled: !E.kit || !!E.rodando })))];
}
function caixaZerar() {
  const T = h("input", { autocomplete: "off", spellcheck: "false" }), [S, s] = campoSenha("Confirma a tua senha", "current-password");
  abrir(h("h2", {}, "Recomeçar do zero?"), h("p", {}, "A nuvem para de copiar até tu ligar uma conta de novo."), formulario("Recomeçar", async () => { if (T.value.trim().toUpperCase() !== "RECOMEÇAR") throw new Error("Escreve RECOMEÇAR pra confirmar."); await pedir("zerar", { senha: S.value }); fechar(); passo = 0; ir("inicio"); await atualizar(); }, h("label", { class: "campo" }, h("span", {}, "Escreve RECOMEÇAR"), T), s), h("div", { class: "pe" }, botao("Cancelar", fechar)));
}
function paginaConfig(aba) {
  const P = { google: () => { const t = contaGoogle(); t.id = "troca"; t.hidden = true; return [cartaoConta(), t]; }, maquinas: () => cartaoAjuste("Máquinas", parteMaquinas()), horarios: () => cartaoAjuste("Horários", parteHorarios()), retencao: () => cartaoAjuste("Retenção e limite", parteRetencao()), internet: () => cartaoAjuste("Internet", parteInternet()), extras: () => cartaoAjuste("Pastas e avisos", parteExtras()), usuarios: cartaoUsuarios, refazer: cartoesRefazer };
  return [titulo("Configurações", "Cada parte se salva separada"), barra(), h("nav", { class: "abas", "aria-label": "Configurações" }, Object.entries(CONFIG).map(([k, t]) => h("a", { href: "#config/" + k, "aria-current": k === aba && "page" }, t))), P[aba]()].flat();
}
function paginaAjuda() {
  return [titulo("Ajuda"), barra(), h("section", {}, h("h2", {}, "Onde fazer cada coisa"), h("div", { class: "duas" },
    h("div", {}, h("h3", {}, "Aqui, pro Google Drive"), h("ul", {}, h("li", {}, "Escolher as máquinas, copiar, guardar, apagar e restaurar."), h("li", {}, "Mudar conta, limite, retenção e horários."))),
    h("div", {}, h("h3", {}, "No Proxmox, pra dentro de casa"), h("ul", {}, h("li", {}, "O backup de rotina das máquinas, no teu outro disco ou no Proxmox Backup Server."), h("li", {}, "Pra restaurar rápido, começa por ele. A nuvem é pra quando a casa toda falhar."), h("li", {}, "Não manda backup pro storage google-drive por lá: ele pula o limite e a conferência."))))),
    h("section", {}, h("h2", {}, "Se perder o Proxmox"), h("ol", {}, h("li", {}, "Instala este programa em outro Proxmox."), h("li", {}, "No primeiro passo, marca ", h("b", {}, "Já tenho cópias"), " e preenche com os dados do kit."), h("li", {}, "As cópias aparecem. É só restaurar.")), h("p", { class: "fraco" }, "Sem outro Proxmox, o kit também ensina a abrir as cópias num computador comum.")),
    h("section", {}, h("h2", {}, "Esqueci a senha desta tela"), h("p", {}, "No terminal do Proxmox, como root: ", h("code", {}, "nuvem senha"), ". Ele mostra uma senha provisória."))];
}

/* ---------- caixas ---------- */
function caixaEnviar() {
  const [lista, ids] = escolhaVms(E.lista, false);
  abrir(h("h2", {}, "Copiar quais agora?"), h("p", { class: "fraco" }, "Só desta vez, sem mudar a lista automática. As máquinas continuam ligadas.", ritmo() ? ` Pela tua internet, cada 10 GB leva uns ${dura(8e10 / ritmo())}.` : ""), lista,
    pe(botao("Copiar", async () => { if (!ids().length) throw new Error("Marca pelo menos uma."); await pedir("enviar", { ids: ids() }); fechar(); await atualizar(false); }, { class: "forte" })));
}
function caixaRestaurar(c, nome) {
  const usados = new Set(E.maquinas.map((m) => m.id)); let livre = 100; while (usados.has(livre)) livre++;
  const ID = h("input", { type: "number", min: 100, max: 999999, value: livre }), ST = h("select", {}, E.storages.map((s) => h("option", {}, s)));
  abrir(h("h2", {}, "Restaurar como máquina nova"), h("p", {}, nome), h("div", { class: "duas" }, h("label", { class: "campo" }, h("span", {}, "Número da máquina nova"), ID), h("label", { class: "campo" }, h("span", {}, "Guardar o disco em"), ST)),
    h("ul", { class: "fraco" }, h("li", {}, "A original não é tocada."), h("li", {}, "A nova fica desligada, com o nome terminando em -restaurada."), h("li", {}, "Se ela usa IP fixo, desliga a original antes de ligar esta. As duas ligadas brigam pelo mesmo IP."), h("li", {}, "Conferiu e quer ficar com ela? Apaga a original no Proxmox.")),
    pe(botao("Restaurar", async () => { if (usados.has(Number(ID.value))) throw new Error("Esse número já está em uso."); await pedir("restaurar", { copia: c.copia, id: ID.value, storage: ST.value }); fechar(); await atualizar(false); }, { class: "forte" })));
}
function caixaChave() {
  const S = h("input", { type: "password", autocomplete: "current-password" }), ver = botao("Mostrar", async () => { const r = await pedir("chave", { senha: S.value }); mostrarKit(r.kit); }, { class: "forte" });
  S.addEventListener("keydown", (e) => { if (e.key === "Enter") ver.click(); });
  abrir(h("h2", {}, "Kit de recuperação"), h("p", {}, "São as duas senhas que abrem tuas cópias e o passo a passo pra recuperar tudo em outro computador. Pra mostrar, confirma a tua senha desta tela."), h("label", { class: "campo" }, h("span", {}, "Senha de " + E.quem), S), pe(ver));
  S.focus();
}
function mostrarKit(t) {
  const url = URL.createObjectURL(new Blob([t.replace(/\n/g, "\r\n")], { type: "text/plain;charset=utf-8" }));
  caixa.replaceChildren(h("h2", {}, "Kit de recuperação"), h("pre", {}, t), h("div", { class: "pe" }, h("a", { class: "botao forte", href: url, download: `kit-nuvem-${E.casa}.txt` }, "Baixar"), botao("Já guardei fora de casa", async () => { await pedir("kit_guardado", {}); URL.revokeObjectURL(url); fechar(); passo = 0; sujo = false; await atualizar(); }), botao("Fechar", () => { URL.revokeObjectURL(url); fechar(); })));
}
caixa.addEventListener("close", () => { caixa.replaceChildren(); });

/* ---------- passo a passo ---------- */
function contaGoogle() {
  const campo = (t, p = {}) => { const i = h("input", { autocomplete: "off", spellcheck: "false", ...p }); return [i, h("label", { class: "campo" }, h("span", {}, t), i)]; };
  const [I, i] = campo("ID do cliente"), [K, k] = campo("Chave secreta do cliente", { type: "password" }), [S1, s1] = campo("Senha 1 do kit", { type: "password" }), [S2, s2] = campo("Senha 2 do kit", { type: "password" }), [P, p] = campo("Pasta no Drive (está no kit)"), [V, v] = campo("Endereço em que o navegador parou");
  const antigas = h("div", { hidden: true }, s1, s2, p), volta = h("div", { hidden: true }), T = h("input", { type: "checkbox", onchange: () => { antigas.hidden = !T.checked; } });
  const lig = (u, t) => h("a", { href: u, target: "_blank", rel: "noopener" }, t);
  return h("section", {}, h("div", { class: "topo" }, h("h2", {}, E.ligada ? "Trocar a conta ou a chave do Google" : "Ligar tua conta do Google")),
    E.ligada && h("p", { class: "fraco" }, "Na mesma conta e no mesmo projeto do Google, as cópias que já existem continuam aparecendo. Em outra conta ou outro projeto, começa vazio e as antigas ficam onde estão. As duas senhas da criptografia não mudam."),
    h("p", {}, "O programa usa uma chave tua no Google, e com ela só enxerga os arquivos que ele mesmo criar. Faz uma vez só, leva uns 10 minutos."),
    h("ol", {}, h("li", {}, "Cria um projeto no ", lig("https://console.cloud.google.com/projectcreate", "Google Cloud"), ". É de graça e não pede cartão."), h("li", {}, "Ativa a ", lig("https://console.cloud.google.com/apis/library/drive.googleapis.com", "API do Google Drive"), " nesse projeto."),
      h("li", {}, "Preenche a ", lig("https://console.cloud.google.com/auth/branding", "tela de autorização"), ": nome, teu e-mail e público ", h("b", {}, "Externo"), "."), h("li", {}, "Em ", lig("https://console.cloud.google.com/auth/audience", "Público-alvo"), ", clica em ", h("b", {}, "Publicar aplicativo"), ". Sem isso a ligação vence em 7 dias."),
      h("li", {}, "Em ", lig("https://console.cloud.google.com/auth/clients", "Clientes"), ", cria um do tipo ", h("b", {}, "App para computador"), " e cola aqui o ID e a chave.")),
    i, k, !E.ligada && h("label", { class: "marca" }, T, "Já tenho cópias feitas por este programa e quero abrir elas aqui"), antigas,
    botao("Gerar o link", async () => {
      const r = await pedir("ligar", { id: I.value, segredo: K.value, senha: T.checked ? S1.value : "", sal: T.checked ? S2.value : "", pasta: T.checked ? P.value : "" });
      volta.replaceChildren(h("ol", {}, h("li", {}, h("a", { href: r.link, target: "_blank", rel: "noopener" }, "Abre este link"), " e entra na conta Google. Se aparecer \"app não verificado\", vai em Avançado e continua: o aplicativo é teu."), h("li", {}, "No fim o navegador mostra uma página que não abre, começando com ", h("code", {}, "127.0.0.1:53682"), ". É assim mesmo."), h("li", {}, "Copia o endereço inteiro dessa página e cola aqui.")), v,
        botao("Ligar a conta", async () => { const x = await pedir("fechar", { endereco: V.value }); recado(x.aviso || "Conta ligada."); sujo = false; if (passo || !E.ligada) passo = 2; await atualizar(); }, { class: "forte" }));
      volta.hidden = false;
    }, { class: "forte" }), volta);
}
function guiado() {
  const n = !E.ligada ? 1 : passo, trilha = h("ol", { class: "trilha" }, ["Conta do Google", "Como vai funcionar", "Kit de recuperação"].map((t, i) => h("li", { class: i + 1 < n ? "feito" : i + 1 === n ? "agora" : "" }, h("b", {}, i + 1 < n ? "✔" : i + 1), t)));
  const refaz = E.ligada && botao("Sair do passo a passo", () => { passo = 0; sujo = false; desenhar(); });
  let corpo;
  if (n === 1) corpo = [contaGoogle(), E.ligada && h("div", { class: "linha" }, botao("Manter a conta de hoje e continuar", () => { passo = 2; desenhar(); scrollTo(0, 0); }))];
  else if (n === 2) {
    const partes = [parteMaquinas(), parteHorarios(!E.lista.length && !E.ajustes.dia_ligada), parteRetencao()];
    corpo = [h("section", {}, partes.map((p) => p[0]), h("div", { class: "linha rodape" }, botao("Salvar e continuar", async () => { await salvar(Object.assign({}, ...partes.map((p) => p[1]()))); passo = 3; await atualizar(); scrollTo(0, 0); }, { class: "forte" })))];
  } else corpo = [h("section", {}, h("h2", {}, "Guardar o kit de recuperação"), h("p", {}, "As cópias sobem embaralhadas e só abrem com duas senhas que ficam neste Proxmox. Se ele morrer e tu não tiver o kit, as cópias não servem pra nada."), h("p", {}, "Baixa o kit e guarda fora de casa: papel, pendrive ou gerenciador de senhas."), h("div", { class: "linha" }, botao("Abrir o kit", caixaChave, { class: "forte" }), botao("Fazer depois", () => { passo = 0; desenhar(); })))];
  return [titulo(E.ligada ? "Refazer a configuração" : "Vamos configurar", null, refaz), barra(), trilha, corpo];
}

function desenhar() {
  document.body.classList.remove("fora");
  const [p, aba] = rota(), g = !E.ligada || passo;
  document.title = (g ? "Configurar" : MENU[p]) + " · Cópias na nuvem";
  $("#lado").replaceChildren(h("div", { class: "logo" }, icone("nuvem"), h("div", {}, h("b", {}, "Cópias na nuvem"), h("span", {}, E.casa))),
    h("nav", { "aria-label": "Menu" }, E.ligada && Object.entries(MENU).map(([k, t]) => h("a", { href: "#" + k, "aria-current": k === p && !g && "page", onclick: () => { if (passo) { passo = 0; sujo = false; desenhar(); } } }, icone(k), t))),
    h("div", { class: "eu" }, h("span", {}, E.quem), botao("Sair", sair)),
    h("div", { class: "pezinho" }, h("button", { title: "Trocar o tema", onclick: () => { tema(TEMAS[(TEMAS.indexOf(tema()) + 1) % 3]); desenhar(); } }, icone("tema"), "Tema " + { auto: "automático", claro: "claro", escuro: "escuro" }[tema()]), h("span", {}, "v" + E.versao)));
  tela.replaceChildren(...(g ? guiado() : { inicio: paginaInicio, copias: () => [titulo("Cópias", "O que está guardado no teu Google Drive"), barra(), vms(), dias()], historico: paginaHistorico, config: () => paginaConfig(aba), ajuda: paginaAjuda }[p]()).flat(9).filter(Boolean));
}
atualizar();
