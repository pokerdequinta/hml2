(() => {
  "use strict";

  const dates = [
    "2027-01-21", "2027-02-25", "2027-03-18", "2027-04-29", "2027-05-20",
    "2027-06-24", "2027-07-29", "2027-08-26", "2027-09-30", "2027-10-14",
    "2027-10-28", "2027-11-25", "2027-12-09",
  ];
  const capacityDefault = 20;
  const state = { db: null, config: null, players: [], rows: [], votes: null, captchaKey: undefined, captchaToken: "", captchaReady: false, captchaPromise: null };
  const $ = (selector, root = document) => root.querySelector(selector);
  const clean = (value) => String(value ?? "").trim();
  const key = (value) => clean(value).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");

  function stageInfo(number) {
    const id = Math.min(13, Math.max(1, Number(number) || 1));
    const stage = (window.PQ_DATA?.stages || []).find((item) => Number(item.id) === id);
    return { id, date: dates[id - 1], name: stage?.name || (id === 13 ? "Final da temporada" : `Etapa ${String(id).padStart(2, "0")}`) };
  }

  function dateLabel(iso) {
    if (!iso) return "Data a confirmar";
    return new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T12:00:00Z`));
  }

  function recordsFrom(result) {
    if (Array.isArray(result)) return result.map((item) => item?.data ? { ...item.data, id: item.id, created_at: item.created_at || item.data.created_at } : item);
    if (result && Array.isArray(result.rows)) return recordsFrom(result.rows);
    if (result && Array.isArray(result.data)) return recordsFrom(result.data);
    return [];
  }

  function timestamp(row) {
    const parsed = Date.parse(row.created_at || row.createdAt || row.timestamp || "");
    return Number.isFinite(parsed) ? parsed : 0;
  }

  function activeRows(rows) {
    const latest = new Map();
    rows.slice().sort((a, b) => timestamp(a) - timestamp(b)).forEach((row) => {
      const nameKey = key(row.nome);
      if (nameKey) latest.set(nameKey, row);
    });
    return [...latest.values()].filter((row) => row.acao === "inscricao").sort((a, b) => timestamp(a) - timestamp(b));
  }

  function displayedLists() {
    const active = activeRows(state.rows);
    const cap = Math.max(1, Number(state.config?.capacidade) || capacityDefault);
    return { active, confirmed: active.slice(0, cap), waitlist: active.slice(cap) };
  }

  function stageRows() {
    const id = Number(state.config?.etapa) || 1;
    return state.rows.filter((row) => Number(row.etapa) === id);
  }

  function iconText(number, title, body) {
    const card = document.createElement("article");
    card.className = "confirm-help";
    const n = document.createElement("span"); n.className = "confirm-help__number"; n.textContent = number;
    const h = document.createElement("h2"); h.textContent = title;
    const p = document.createElement("p"); p.textContent = body;
    card.append(n, h, p);
    return card;
  }

  function setStatus(message, kind = "info") {
    const box = $("#pq-inscricao-status");
    if (!box) return;
    box.textContent = message;
    box.dataset.kind = kind;
    box.hidden = !message;
  }

  function updateCount() {
    const { confirmed, waitlist } = displayedLists();
    const confirmedCount = $("#pq-confirmed-count");
    const confirmedListCount = $("#pq-confirmed-list-count");
    const spots = $("#pq-spots-count");
    const waitCount = $("#pq-wait-count");
    const waitListCount = $("#pq-wait-list-count");
    if (confirmedCount) confirmedCount.textContent = String(confirmed.length);
    if (confirmedListCount) confirmedListCount.textContent = String(confirmed.length);
    if (spots) spots.textContent = String(Math.max(0, (Number(state.config?.capacidade) || capacityDefault) - confirmed.length));
    if (waitCount) waitCount.textContent = String(waitlist.length);
    if (waitListCount) waitListCount.textContent = String(waitlist.length);
    renderNames("#pq-confirmed-list", confirmed, "Ainda não há confirmações.");
    renderNames("#pq-wait-list", waitlist, "Lista de espera vazia.");
    renderPollResults();
  }

  function renderNames(selector, rows, emptyText) {
    const list = $(selector);
    if (!list) return;
    list.replaceChildren();
    if (!rows.length) {
      const li = document.createElement("li"); li.className = "pq-empty-row"; li.textContent = emptyText; list.append(li); return;
    }
    rows.forEach((row, index) => {
      const li = document.createElement("li"); li.className = "pq-player-row";
      const pos = document.createElement("span"); pos.className = "pq-player-row__pos"; pos.textContent = `${index + 1}º`;
      const copy = document.createElement("span"); copy.className = "pq-player-row__copy";
      const name = document.createElement("strong"); name.textContent = clean(row.nome) || "Participante";
      const detail = document.createElement("small"); detail.textContent = row.tipo === "convidado" ? `Convidado${row.indicado_por ? ` · indicação de ${row.indicado_por}` : ""}` : "Integrante";
      copy.append(name, detail); li.append(pos, copy); list.append(li);
    });
  }

  function aggregate(field) {
    const counts = new Map();
    activeRows(state.rows).forEach((row) => {
      const value = clean(row[field]);
      if (!value) return;
      const normalized = key(value);
      const current = counts.get(normalized) || { label: value, count: 0 };
      current.count += 1;
      counts.set(normalized, current);
    });
    return [...counts.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, "pt-BR"));
  }

  function renderVoteColumn(selector, title, field) {
    const host = $(selector);
    if (!host) return;
    host.replaceChildren();
    const h = document.createElement("h3"); h.textContent = title; host.append(h);
    const values = aggregate(field).slice(0, 5);
    if (!values.length) {
      const p = document.createElement("p"); p.className = "pq-vote-empty"; p.textContent = "A votação aparece aqui após as primeiras inscrições."; host.append(p); return;
    }
    const list = document.createElement("ol"); list.className = "pq-vote-results";
    values.forEach((item) => {
      const li = document.createElement("li");
      const label = document.createElement("span"); label.textContent = item.label;
      const count = document.createElement("strong"); count.textContent = `${item.count} ${item.count === 1 ? "voto" : "votos"}`;
      li.append(label, count); list.append(li);
    });
    host.append(list);
  }

  function renderPollResults() {
    renderVoteColumn("#pq-dinner-results", "Janta", "janta");
    renderVoteColumn("#pq-hand-results", "Mão da etapa", "mao");
  }

  function renderPlayerOptions(select, includeGuest = false) {
    select.replaceChildren();
    const placeholder = document.createElement("option"); placeholder.value = ""; placeholder.textContent = "Selecione seu nome…"; select.append(placeholder);
    state.players.filter((item) => item.ativo !== false).forEach((player) => {
      const name = typeof player === "string" ? player : player.nome;
      if (!clean(name)) return;
      const option = document.createElement("option"); option.value = clean(name); option.textContent = clean(name); select.append(option);
    });
    if (includeGuest) { const guest = document.createElement("option"); guest.value = "__convidado__"; guest.textContent = "Sou convidado de um membro"; select.append(guest); }
  }

  function startSignup() {
    if (!state.config?.aberta) return;
    state.votes = null;
    setStatus("");
    renderVoteStep();
    document.querySelector("#pq-signup-flow")?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function renderVoteStep() {
    const host = $("#pq-signup-flow"); if (!host) return;
    host.replaceChildren();
    const step = document.createElement("form"); step.className = "pq-step-form"; step.id = "pq-vote-form";
    step.innerHTML = `<div class="pq-step-head"><span class="pq-step-index">PASSO 1 DE 2</span><h2>Vote antes de confirmar</h2><p>Escolha a janta e a mão da etapa. Depois você selecionará seu nome na lista.</p></div>
      <div class="pq-form-grid"><label class="pq-field"><span>Sua escolha de janta</span><input name="janta" type="text" maxlength="100" placeholder="Ex.: churrasco, massa…" required autocomplete="off"><small>Digite a opção que você quer votar.</small></label>
      <label class="pq-field"><span>Sua escolha para a mão da etapa</span><input name="mao" type="text" maxlength="100" placeholder="Digite a mão que prefere" required autocomplete="off"><small>O resultado será contabilizado por opção escrita.</small></label></div>
      <div class="pq-step-actions"><button class="btn btn--primary" type="submit">Continuar para escolher meu nome <span aria-hidden="true">→</span></button><button class="btn btn--ghost" type="button" data-pq-back>Voltar</button></div>`;
    step.addEventListener("submit", (event) => {
      event.preventDefault();
      const form = new FormData(step);
      const janta = clean(form.get("janta")); const mao = clean(form.get("mao"));
      if (!janta || !mao) return;
      state.votes = { janta, mao };
      renderNameStep();
    });
    step.querySelector("[data-pq-back]").addEventListener("click", renderClosedOrReady);
    host.append(step);
  }

  function renderNameStep() {
    const host = $("#pq-signup-flow"); if (!host || !state.votes) return;
    host.replaceChildren();
    const form = document.createElement("form"); form.className = "pq-step-form"; form.id = "pq-name-form";
    form.innerHTML = `<div class="pq-step-head"><span class="pq-step-index">PASSO 2 DE 2</span><h2>Agora, escolha seu nome</h2><p>Se estiver lotada, sua confirmação fica na lista de espera, pela ordem de chegada.</p></div>
      <div class="pq-form-grid pq-form-grid--name"><label class="pq-field"><span>Seu nome</span><select name="nome" id="pq-player-select" required></select></label>
      <label class="pq-field pq-guest-field" hidden><span>Nome do convidado</span><input name="nome_convidado" type="text" maxlength="80" autocomplete="name" placeholder="Nome e sobrenome"></label>
      <label class="pq-field pq-inviter-field" hidden><span>Membro que convidou</span><select name="indicado_por" id="pq-inviter-select"></select></label></div>
      <div class="pq-captcha" id="pq-captcha-register"></div>
      <div class="pq-step-actions"><button class="btn btn--primary" type="submit">Confirmar presença <span aria-hidden="true">→</span></button><button class="btn btn--ghost" type="button" data-pq-back>Voltar aos votos</button></div>`;
    const players = form.querySelector("#pq-player-select"); const inviter = form.querySelector("#pq-inviter-select");
    renderPlayerOptions(players, true); renderPlayerOptions(inviter, false);
    players.addEventListener("change", () => {
      const isGuest = players.value === "__convidado__";
      form.querySelector(".pq-guest-field").hidden = !isGuest;
      form.querySelector(".pq-inviter-field").hidden = !isGuest;
      form.querySelector('[name="nome_convidado"]').required = isGuest;
      inviter.required = isGuest;
      form.querySelector("[name=nome]").required = !isGuest;
    });
    form.addEventListener("submit", submitRegistration);
    form.querySelector("[data-pq-back]").addEventListener("click", renderVoteStep);
    host.append(form);
    mountCaptcha("pq-captcha-register");
  }

  async function submitRegistration(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const select = form.querySelector("#pq-player-select");
    const guest = select.value === "__convidado__";
    const nome = guest ? clean(form.querySelector('[name="nome_convidado"]').value) : clean(select.value);
    const indicador = guest ? clean(form.querySelector('[name="indicado_por"]').value) : "";
    if (!nome || (guest && !indicador)) { setStatus("Preencha seu nome e o membro que fez o convite.", "error"); return; }
    const active = displayedLists().active;
    if (active.some((row) => key(row.nome) === key(nome))) { setStatus("Este nome já aparece na lista desta etapa. Procure a organização se precisar corrigir a inscrição.", "error"); return; }
    const data = { etapa: Number(state.config.etapa), nome, tipo: guest ? "convidado" : "integrante", indicado_por: indicador, janta: state.votes.janta, mao: state.votes.mao, acao: "inscricao" };
    await createParticipation(data, form);
  }

  async function createParticipation(data, form) {
    if (!state.db) { setStatus("A inscrição fica disponível no endereço publicado do site; a prévia privada não recebe cadastros.", "error"); return; }
    const button = form.querySelector('button[type="submit"]');
    if (button) { button.disabled = true; button.textContent = "Enviando…"; }
    try {
      const token = await readCaptchaToken();
      const table = state.db.table("participacoes");
      if (state.captchaKey) await table.create(data, { captchaToken: token });
      else await table.create(data);
      state.votes = null;
      setStatus("Presença registrada. A lista foi atualizada.", "success");
      await refreshRows();
      renderClosedOrReady();
    } catch (error) {
      console.error(error.status, error.code);
      setStatus(error?.status === 429 ? "Muitas tentativas em sequência. Aguarde um minuto e tente novamente." : `Não foi possível registrar agora${error?.message ? `: ${error.message}` : ". Tente novamente."}`, "error");
      if (button) { button.disabled = false; button.textContent = "Confirmar presença →"; }
    }
  }

  function renderClosedOrReady() {
    const host = $("#pq-signup-flow"); if (!host) return;
    host.replaceChildren();
    if (state.config?.aberta) {
      const card = document.createElement("div"); card.className = "pq-open-card";
      const h = document.createElement("h2"); h.textContent = "Inscrições abertas";
      const p = document.createElement("p"); p.textContent = "A primeira etapa é a votação da janta e da mão; depois você escolhe seu nome e confirma a presença.";
      const button = document.createElement("button"); button.type = "button"; button.className = "btn btn--primary"; button.textContent = "Votar e começar inscrição →"; button.addEventListener("click", startSignup);
      card.append(h, p, button); host.append(card);
    } else {
      const card = document.createElement("div"); card.className = "pq-closed-card";
      const h = document.createElement("h2"); h.textContent = "Inscrições fechadas";
      const p = document.createElement("p"); p.textContent = "A organização ainda não liberou a lista desta etapa. As datas e o status da inscrição serão atualizados no site.";
      card.append(h, p); host.append(card);
    }
  }

  function renderCancelForm() {
    const host = $("#pq-cancel-flow"); if (!host) return;
    host.replaceChildren();
    const active = displayedLists().active;
    if (!active.length) { const p = document.createElement("p"); p.className = "pq-vote-empty"; p.textContent = "Não há nomes para cancelar nesta etapa."; host.append(p); return; }
    const form = document.createElement("form"); form.className = "pq-cancel-form";
    form.innerHTML = `<label class="pq-field"><span>Selecione seu nome na lista</span><select name="nome" required></select></label><div class="pq-captcha" id="pq-captcha-cancel"></div><button class="btn btn--danger" type="submit">Cancelar minha inscrição</button>`;
    const select = form.querySelector("select");
    const ph = document.createElement("option"); ph.value = ""; ph.textContent = "Selecione seu nome…"; select.append(ph);
    active.forEach((row) => { const o = document.createElement("option"); o.value = clean(row.nome); o.textContent = clean(row.nome); select.append(o); });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = clean(select.value); const current = active.find((row) => key(row.nome) === key(name));
      if (!current) return;
      await createParticipation({ etapa: Number(state.config.etapa), nome: name, tipo: current.tipo || "integrante", indicado_por: current.indicado_por || "", janta: "", mao: "", acao: "cancelamento" }, form);
    });
    host.append(form); mountCaptcha("pq-captcha-cancel");
  }

  function buildListSection() {
    const host = $("#pq-presence-lists"); if (!host) return;
    const confirmedCard = document.createElement("section"); confirmedCard.className = "pq-list-card";
    confirmedCard.innerHTML = '<div class="pq-list-head"><div><p class="eyebrow">Lista oficial</p><h2>Confirmados</h2></div><span class="pq-count" id="pq-confirmed-list-count">0</span></div><ol id="pq-confirmed-list" class="pq-player-list"></ol>';
    const waitCard = document.createElement("section"); waitCard.className = "pq-list-card pq-list-card--wait";
    waitCard.innerHTML = '<div class="pq-list-head"><div><p class="eyebrow">Ordem de chegada</p><h2>Lista de espera</h2></div><span class="pq-count" id="pq-wait-list-count">0</span></div><ol id="pq-wait-list" class="pq-player-list"></ol>';
    host.replaceChildren(confirmedCard, waitCard);
  }

  function renderCsv() {
    const rows = displayedLists().active;
    const escape = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Posição", "Nome", "Tipo", "Janta", "Mão da etapa", "Status"].map(escape).join(";")];
    rows.forEach((row, index) => lines.push([index + 1, row.nome, row.tipo, row.janta, row.mao, index < (Number(state.config?.capacidade) || capacityDefault) ? "Confirmado" : "Lista de espera"].map(escape).join(";")));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a"); a.href = url; a.download = `poker-de-quinta-etapa-${state.config?.etapa || 1}-2027.csv`; a.click(); URL.revokeObjectURL(url);
  }

  async function ensureCaptcha() {
    if (state.captchaKey !== undefined) return state.captchaKey;
    try { state.captchaKey = await state.db.captchaSiteKey(); } catch { state.captchaKey = null; }
    return state.captchaKey;
  }

  async function loadTurnstile() {
    if (window.turnstile) return true;
    if (!state.captchaPromise) {
      state.captchaPromise = new Promise((resolve) => {
        const script = document.createElement("script"); script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"; script.async = true; script.defer = true;
        script.onload = () => resolve(Boolean(window.turnstile)); script.onerror = () => resolve(false); document.head.append(script);
      });
    }
    return state.captchaPromise;
  }

  async function mountCaptcha(id) {
    const host = document.getElementById(id); if (!host) return;
    const siteKey = await ensureCaptcha();
    if (!siteKey) { host.hidden = true; state.captchaReady = true; return; }
    host.hidden = false;
    const loaded = await loadTurnstile();
    if (!loaded || !document.getElementById(id)) return;
    try {
      window.turnstile.render(`#${id}`, { sitekey: siteKey, callback: (token) => { state.captchaToken = token; }, "expired-callback": () => { state.captchaToken = ""; } });
      state.captchaReady = true;
    } catch (error) { console.error(error); }
  }

  async function readCaptchaToken() {
    const siteKey = await ensureCaptcha();
    if (!siteKey) return null;
    if (!state.captchaToken) throw new Error("Conclua a verificação de segurança antes de enviar.");
    return state.captchaToken;
  }

  async function refreshRows() {
    if (!state.db) return;
    try {
      const result = await state.db.table("participacoes").list({ where: [["etapa", "eq", Number(state.config?.etapa) || 1]], order: ["created_at", "asc"], limit: 200 });
      state.rows = recordsFrom(result);
      updateCount();
      if (!$("#pq-cancel-flow")?.contains(document.activeElement)) renderCancelForm();
    } catch (error) {
      console.error(error.status, error.code);
      setStatus("A lista oficial ainda não está disponível neste endereço.", "info");
    }
  }

  async function refreshContent() {
    if (!state.db) return;
    try {
      const config = await state.db.content("inscricao_config");
      if (config && typeof config === "object") state.config = { ...state.config, ...config };
    } catch (error) { console.error(error.status, error.code); }
    try {
      const content = await state.db.content("jogadores");
      if (Array.isArray(content) && content.length) state.players = content;
    } catch (error) { console.error(error.status, error.code); }
    renderStage();
    if (!$("#pq-signup-flow")?.querySelector("form")) renderClosedOrReady();
    if (!$("#pq-cancel-flow")?.contains(document.activeElement)) renderCancelForm();
    await refreshRows();
  }

  function renderStage() {
    const stage = stageInfo(state.config?.etapa || 1);
    const label = $("#pq-current-stage"); const date = $("#pq-current-date"); const spots = $("#pq-spots-count");
    if (label) label.textContent = `Etapa ${String(stage.id).padStart(2, "0")}${stage.id === 13 ? " · Final" : ""}`;
    if (date) date.textContent = dateLabel(stage.date);
    if (spots) spots.textContent = String(Math.max(0, (Number(state.config?.capacidade) || capacityDefault) - displayedLists().confirmed.length));
    const openLabel = $("#pq-open-state"); if (openLabel) openLabel.textContent = state.config?.aberta ? "Inscrições abertas" : "Inscrições fechadas";
  }

  async function initSignupPage() {
    const page = $("#page-confirmar"); if (!page) return;
    page.replaceChildren();
    const container = document.createElement("div"); container.className = "container";
    container.innerHTML = `<header class="page-heading"><p class="eyebrow"><span class="eyebrow__line" aria-hidden="true"></span>Inscrição · Temporada 2027</p><div class="page-heading__row"><div><h1 id="confirmar-title">Vote. Confirme.<br><span class="text-gold">Sente à mesa.</span></h1><p class="page-deck">A votação da janta e da mão vem primeiro. Depois, escolha seu nome na lista suspensa para confirmar sua presença.</p></div><span class="confirm-system-pill"><span class="live-pill__dot" aria-hidden="true"></span>Lista da etapa</span></div></header>
      <section class="pq-stage-banner panel"><div><p class="eyebrow">Próxima inscrição</p><h2 id="pq-current-stage">Etapa 01</h2><p id="pq-current-date">Data</p></div><div class="pq-open-pill"><span class="pq-open-dot"></span><span id="pq-open-state">Inscrições fechadas</span></div></section>
      <div class="pq-layout"><main class="pq-main"><section class="pq-enroll panel"><div class="pq-enroll__head"><div><p class="eyebrow">Jornada de inscrição</p><h2>Comece pela votação</h2></div><span class="badge badge--next">Voto antes do nome</span></div><p class="pq-intro">As respostas são registradas ao confirmar presença. Use a mesma grafia para que as opções iguais sejam contadas juntas.</p><div id="pq-signup-flow"></div><div id="pq-inscricao-status" class="pq-status" role="status" hidden></div></section>
      <section class="pq-polls panel"><div class="pq-enroll__head"><div><p class="eyebrow">Parcial da etapa</p><h2>Como está a votação</h2></div></div><div class="pq-poll-grid"><div id="pq-dinner-results" class="pq-poll-column"></div><div id="pq-hand-results" class="pq-poll-column"></div></div></section>
      <section class="pq-cancel panel"><div><p class="eyebrow">Mudou de planos?</p><h2>Cancelar presença</h2><p>Selecione seu nome para liberar a vaga. O cancelamento é registrado na lista da etapa.</p></div><div id="pq-cancel-flow"></div></section></main>
      <aside class="pq-side"><section class="pq-count-panel panel"><p class="eyebrow">Vagas da etapa</p><div class="pq-stats"><div><strong id="pq-confirmed-count">0</strong><span>Confirmados</span></div><div><strong id="pq-spots-count">20</strong><span>Vagas restantes</span></div><div><strong id="pq-wait-count">0</strong><span>Em espera</span></div></div><p>Até 20 confirmações. As seguintes ficam na lista de espera por ordem de envio.</p><button class="btn btn--ghost btn--sm" id="pq-export-list" type="button">Exportar lista (CSV)</button></section><div id="pq-presence-lists" class="pq-list-stack"></div></aside></div>
      <div class="confirm-help-grid pq-help-grid"><article class="confirm-help"><span class="confirm-help__number">01</span><h2>Vote primeiro</h2><p>Escolha sua janta e a mão da etapa antes de selecionar seu nome.</p></article><article class="confirm-help"><span class="confirm-help__number">02</span><h2>Entre na lista</h2><p>Confirme apenas se pretende comparecer. Vagas excedentes seguem para a lista de espera.</p></article><article class="confirm-help"><span class="confirm-help__number">03</span><h2>Precisa cancelar?</h2><p>Use a área de cancelamento para liberar sua vaga e atualizar a ordem da lista.</p></article></div>
      <p class="pq-privacy-note">A lista de presença é pública para reproduzir a dinâmica oficial. Não informe dados além do nome e dos votos da etapa.</p></div>`;
    page.append(container);
    buildListSection();
    $("#pq-export-list")?.addEventListener("click", renderCsv);
    state.players = [];
    try { state.db = window.InnerData?.client ? window.InnerData.client() : null; } catch { state.db = null; }
    if (state.db) {
      try { state.config = state.db.initial("inscricao_config") || { etapa: 1, aberta: false, capacidade: 20 }; } catch { state.config = { etapa: 1, aberta: false, capacidade: 20 }; }
      try { state.players = state.db.initial("jogadores") || []; } catch { state.players = []; }
    } else {
      state.config = { etapa: 1, aberta: false, capacidade: 20 };
    }
    renderStage(); renderClosedOrReady(); renderCancelForm(); updateCount(); renderPollResults();
    if (state.db) refreshContent();
    window.setInterval(() => { if (!document.hidden) refreshContent(); }, 30000);
  }

  async function mountRules() {
    const page = $("#page-regulamento"); if (!page) return;
    try {
      const response = await fetch("content/regulamento.html", { cache: "no-cache" });
      if (!response.ok) throw new Error(`Regulamento indisponível (${response.status})`);
      const text = await response.text();
      const parsed = new DOMParser().parseFromString(text, "text/html");
      const content = parsed.body.firstElementChild;
      if (!content) throw new Error("O conteúdo do regulamento está vazio.");
      page.replaceChildren(document.importNode(content, true));
    } catch (error) {
      console.error(error);
      const note = document.createElement("p"); note.className = "page-deck"; note.textContent = "O regulamento não pôde ser carregado. Atualize a página para tentar novamente.";
      page.replaceChildren(note);
    }
  }

  function applySmallCorrections() {
    const nextNumber = $("#next-stage-number"); if (nextNumber) nextNumber.textContent = "01";
    const nextDate = $("#next-stage-date"); if (nextDate) nextDate.textContent = "QUINTA, 21 DE JANEIRO DE 2027 · 20H";
    const count = $("#carousel-counter"); if (count) count.textContent = "01 / 13";
    const summary = $("#page-inicio .hero__lead"); if (summary) summary.textContent = "Doze etapas regulares e uma final em datas especiais de 2027 — com fichas, estratégia e a rivalidade saudável que só a nossa mesa tem."
    const stat = $("#page-inicio .stat-strip .stat:first-child strong"); if (stat) stat.textContent = "13";
    const price = $("#page-inicio .next-stage__facts div:nth-child(2) dd"); if (price) price.textContent = "R$ 120 · composição detalhada em conferência";
    const dateFooter = $("#countdown-date"); if (dateFooter) dateFooter.textContent = "21 JAN 2027 · 20H00";
    const reserve = $("#next-stage-reserve"); if (reserve) { reserve.href = "#confirmar"; reserve.removeAttribute("target"); reserve.removeAttribute("rel"); reserve.dataset.routeLink = "confirmar"; reserve.textContent = "Confirmar presença →"; }
    const footerTagline = $(".site-footer__brand > p"); if (footerTagline) footerTagline.textContent = "13 encontros. 12 etapas regulares e uma final.\nUma comunidade que joga junto desde 2015.";
  }

  async function init() {
    await mountRules();
    await initSignupPage();
    applySmallCorrections();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init, { once: true });
  else init();
})();
