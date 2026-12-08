import {
  TASK_KINDS,
  buildClientReport,
  buildDashboard,
  createStore,
} from "./storage.js";

const store = createStore(localStorage);

const MONTHS = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

const NAV = [
  {
    group: "Seguimiento",
    items: [
      { id: "tablero", label: "Tablero de comando", admin: true },
      { id: "carga", label: "Carga de horas", admin: false },
      { id: "reporte", label: "Reporte mensual", admin: true },
    ],
  },
  {
    group: "Configuración",
    admin: true,
    items: [
      { id: "categorias", label: "Categorías y valor hora", admin: true, emphasis: true },
      { id: "personal", label: "Personal", admin: true },
      { id: "clientes", label: "Clientes", admin: true },
      { id: "tareas", label: "Departamentos y tareas", admin: true },
      { id: "datos", label: "Datos", admin: true },
    ],
  },
];

const ui = {
  draft: null,
  personDraft: null,
  entryError: "",
  pageError: "",
  personFilter: "all",
  clientId: null,
  billingYear: null,
  openDepts: {},
};

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}

function formatARS(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const number = Number(value);
  const cents = Math.abs(Math.round(number * 100) % 100);
  return new Intl.NumberFormat("es-AR", {
    style: "currency",
    currency: "ARS",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  }).format(number);
}

function formatPct(value) {
  if (value == null || !Number.isFinite(Number(value))) return "—";
  const rounded = Math.round(Number(value) * 10) / 10;
  const digits = Number.isInteger(rounded) ? 0 : 1;
  return `${new Intl.NumberFormat("es-AR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(rounded)} %`;
}

function formatHours(minutes) {
  const total = Math.round(Number(minutes) || 0);
  const hours = Math.floor(Math.abs(total) / 60);
  const mins = Math.abs(total) % 60;
  const sign = total < 0 ? "−" : "";
  if (hours === 0) return `${sign}${mins} min`;
  if (mins === 0) return `${sign}${hours} h`;
  return `${sign}${hours} h ${mins} min`;
}

function formatLongDate(iso) {
  const [year, month, day] = iso.split("-").map(Number);
  const weekday = new Intl.DateTimeFormat("es-AR", { weekday: "long", timeZone: "UTC" })
    .format(new Date(Date.UTC(year, month - 1, day)));
  const label = `${weekday} ${day} de ${monthName(month)}`;
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function monthName(month) {
  return MONTHS[month - 1] || "";
}

function periodLabel(year, month) {
  const name = monthName(month);
  return `${name.charAt(0).toUpperCase()}${name.slice(1)} ${year}`;
}

function monthValue(year, month) {
  return `${year}-${String(month).padStart(2, "0")}`;
}

function monthOptions(year, month) {
  const options = [];
  for (let y = year - 1; y <= year + 1; y += 1) {
    for (let m = 1; m <= 12; m += 1) {
      const value = monthValue(y, m);
      options.push(`<option value="${value}" ${y === year && m === month ? "selected" : ""}>${escapeHtml(periodLabel(y, m))}</option>`);
    }
  }
  return options.join("");
}

function shortNav(id) {
  return {
    tablero: "Tablero",
    carga: "Horas",
    reporte: "Reporte",
    categorias: "Valor hora",
    personal: "Personal",
    clientes: "Clientes",
    tareas: "Depto",
    datos: "Datos",
  }[id] || id;
}

function isoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function todayISO() {
  const now = new Date();
  return isoDate(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

function defaultDate(year, month) {
  const today = todayISO();
  if (today.startsWith(monthValue(year, month))) return today;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let day = last; day >= 1; day -= 1) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday !== 0 && weekday !== 6) return isoDate(year, month, day);
  }
  return isoDate(year, month, 1);
}

function parseMoney(raw) {
  if (raw == null) return NaN;
  let text = String(raw).trim().replace(/\$/g, "").replace(/\s/g, "");
  if (!text) return NaN;
  const hasComma = text.includes(",");
  const hasDot = text.includes(".");
  if (hasComma && hasDot) {
    if (text.lastIndexOf(",") > text.lastIndexOf(".")) {
      text = text.replace(/\./g, "").replace(",", ".");
    } else {
      text = text.replace(/,/g, "");
    }
  } else if (hasComma) {
    const parts = text.split(",");
    text = parts.length === 2 && parts[1].length <= 2
      ? `${parts[0].replace(/\./g, "")}.${parts[1]}`
      : text.replace(/,/g, "");
  } else if (hasDot) {
    const parts = text.split(".");
    if (!(parts.length === 2 && parts[1].length <= 2)) text = text.replace(/\./g, "");
  }
  return Number(text);
}

function parseRoute() {
  const parts = (location.hash.replace(/^#/, "") || "/tablero").split("/").filter(Boolean);
  const name = parts[0] || "tablero";
  const known = ["tablero", "carga", "reporte", "categorias", "personal", "clientes", "tareas", "datos"];
  if (!known.includes(name)) return { name: "tablero", arg: null, admin: true };
  return {
    name,
    arg: parts[1] ? decodeURIComponent(parts[1]) : null,
    admin: name !== "carga",
  };
}

function currentPerson(data, session) {
  return data.people.find((person) => person.id === session.personId)
    || data.people.find((person) => person.active)
    || data.people[0]
    || null;
}

function categoryOf(data, categoryId) {
  return data.categories.find((category) => category.id === categoryId) || null;
}

function personCategory(data, personId) {
  const person = data.people.find((item) => item.id === personId);
  return person ? categoryOf(data, person.categoryId) : null;
}

function sortedCategories(data) {
  return [...data.categories].sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "es"));
}

function entryDraft(data, session) {
  if (!ui.draft) {
    ui.draft = {
      id: null,
      date: defaultDate(session.year, session.month),
      personId: session.personId,
      clientId: "",
      taskId: "t_iva",
      minutes: 60,
      notes: "",
    };
  }
  const actor = currentPerson(data, session);
  if (!actor?.admin) ui.draft.personId = session.personId;
  const person = data.people.find((item) => item.id === ui.draft.personId && item.active);
  if (!person) ui.draft.personId = session.personId;
  if (!data.tasks.some((task) => task.id === ui.draft.taskId)) ui.draft.taskId = data.tasks[0]?.id || "";
  if (!Number.isFinite(Number(ui.draft.minutes)) || Number(ui.draft.minutes) <= 0) ui.draft.minutes = 60;
  return ui.draft;
}

function normalizeMinutes(value) {
  const minutes = Number(value);
  if (!Number.isInteger(minutes)) return 60;
  return Math.min(12 * 60, Math.max(15, minutes - (minutes % 15)));
}

function taskKind(data, taskId) {
  const task = data.tasks.find((item) => item.id === taskId);
  return task ? TASK_KINDS[task.kind] : null;
}

function captureEntryForm() {
  const form = document.querySelector("#entry-form");
  if (!form || !ui.draft) return;
  const data = new FormData(form);
  ui.draft = {
    ...ui.draft,
    date: String(data.get("date") || ui.draft.date),
    personId: String(data.get("personId") || ui.draft.personId),
    clientId: String(data.get("clientId") || ""),
    taskId: String(data.get("taskId") || ui.draft.taskId),
    minutes: Number(data.get("minutes") || ui.draft.minutes),
    notes: String(data.get("notes") || ""),
  };
}

function render() {
  const app = document.querySelector("#app");
  try {
    app.innerHTML = renderApp();
  } catch (error) {
    console.error(error);
    app.innerHTML = `<p class="banner">No se pudo dibujar la pantalla: ${escapeHtml(error.message)}</p>`;
  }
}

function renderApp() {
  const data = store.getState();
  const session = store.getSession();
  const person = currentPerson(data, session);
  const route = parseRoute();
  if (!person) {
    return `${banner(data)}<main class="recovery"><h1>No hay personal cargado</h1><button class="btn" type="button" data-action="reset-example">Volver a los datos de ejemplo</button></main>`;
  }
  document.title = `${titleFor(route.name)} · Estudio Horas`;
  const allowed = !route.admin || person.admin;
  return `${banner(data)}
    <div class="shell">
      ${sidebar(data, session, person, route)}
      <main class="main view-${escapeHtml(route.name)}" id="contenido">
        ${ui.pageError ? `<p class="alert" role="alert">${escapeHtml(ui.pageError)}</p>` : ""}
        ${allowed ? page(data, session, person, route) : accessDenied(person)}
      </main>
    </div>`;
}

function titleFor(name) {
  const item = NAV.flatMap((group) => group.items).find((entry) => entry.id === name);
  return item ? item.label : "Estudio Horas";
}

function banner(data) {
  const example = data.meta.origin === "example";
  const note = example
    ? "Datos de ejemplo · personas y clientes ficticios"
    : data.meta.origin === "imported"
      ? "Datos importados en este navegador"
      : "Datos modificados en este navegador";
  return `<div class="banner" data-testid="banner">
    <p>Prototipo – datos guardados en este navegador</p>
    <p>${escapeHtml(note)}</p>
  </div>`;
}

function sidebar(data, session, person, route) {
  const groups = NAV.map((group) => {
    const items = group.items.filter((item) => person.admin || !item.admin);
    if (!items.length || (group.admin && !person.admin)) return "";
    return `<p class="nav-label">${escapeHtml(group.group)}</p>
      ${items.map((item) => `<a href="#/${item.id}" class="${item.emphasis ? "emphasis" : ""}" ${route.name === item.id ? 'aria-current="page"' : ""}><span class="nav-long">${escapeHtml(item.label)}</span><span class="nav-short">${escapeHtml(shortNav(item.id))}</span></a>`).join("")}`;
  }).join("");
  const options = data.people
    .filter((item) => item.active)
    .map((item) => {
      const category = categoryOf(data, item.categoryId);
      return `<option value="${escapeHtml(item.id)}" ${item.id === person.id ? "selected" : ""}>${escapeHtml(item.name)} · ${escapeHtml(category?.name || "")}</option>`;
    })
    .join("");
  return `<aside class="sidebar">
    <div class="brand">
      <span class="mark" aria-hidden="true">EH</span>
      <span>
        <strong>Estudio Horas</strong>
        <small>${escapeHtml(data.settings.firmName)}</small>
      </span>
    </div>
    <nav class="nav" aria-label="Secciones">${groups}</nav>
    <div class="session">
      <label for="who">Estoy cargando como</label>
      <select id="who" data-action="set-person" aria-label="Estoy cargando como">${options}</select>
      <p class="session-meta">${person.admin ? "Administra el estudio" : "Carga sus propias horas"} · ${escapeHtml(categoryOf(data, person.categoryId)?.name || "")}</p>
      <label for="work-month">Mes de trabajo</label>
      <select id="work-month" data-action="set-month" aria-label="Mes de trabajo">${monthOptions(session.year, session.month)}</select>
    </div>
  </aside>`;
}

function accessDenied(person) {
  return `<section class="callout">
    <h1>Esta pantalla es de administración</h1>
    <p>${escapeHtml(person.name)} puede cargar sus horas. El tablero, los reportes y la configuración los ve quien administra el estudio.</p>
    <p><a class="btn" href="#/carga">Ir a la carga de horas</a></p>
  </section>`;
}

function page(data, session, person, route) {
  if (route.name === "tablero") return renderTablero(data, session);
  if (route.name === "carga") return renderCarga(data, session, person);
  if (route.name === "reporte") return renderReporte(data, session, route);
  if (route.name === "categorias") return renderCategorias(data);
  if (route.name === "personal") return renderPersonal(data);
  if (route.name === "clientes") return renderClientes(data, session, route);
  if (route.name === "tareas") return renderTareas(data);
  if (route.name === "datos") return renderDatos(data, session);
  return renderTablero(data, session);
}

function deptDots(report) {
  return `<span class="dept-dots">${report.byDepartment.map((department) => {
    const title = department.status === "empty"
      ? `${department.name}: sin movimiento`
      : `${department.name}: ${department.statusLabel}${department.hasBilling ? ` · ${formatPct(department.pct)}` : ""}`;
    return `<span class="dot ${department.status}" title="${escapeHtml(title)}">${escapeHtml(department.name.slice(0, 1))}</span>`;
  }).join("")}</span>`;
}

function deptCards(report) {
  return `<div class="dept-grid">${report.byDepartment.map((department) => `<article class="mini-dept status-${department.status}">
      <strong>${escapeHtml(department.name)}</strong>
      <span>${department.hasBilling ? `Facturado ${formatARS(department.billed)}` : "Sin facturar"}</span>
      <span>${formatHours(department.minutes)} · ${formatARS(department.consumed)}</span>
      <em class="pill ${department.status}">${escapeHtml(department.statusLabel)}</em>
    </article>`).join("")}</div>`;
}

function renderTablero(data, session) {
  const board = buildDashboard(data, session.year, session.month);
  const rows = board.rows.map((report) => {
    const pct = report.hasBilling ? formatPct(report.pct) : "—";
    const extra = report.statusReason === "sin_facturacion" ? `<small>Sin facturación</small>` : "";
    const difference = report.hasBilling ? formatARS(report.difference) : "—";
    const open = Boolean(ui.openDepts[report.client.id]);
    return `<tr class="status-${report.status}" data-status="${report.status}">
      <td class="client-name"><a href="#/reporte/${encodeURIComponent(report.client.id)}">${escapeHtml(report.client.name)}</a></td>
      <td class="num">${report.hasBilling ? formatARS(report.billed) : "—"}</td>
      <td class="num">${formatARS(report.consumed)}</td>
      <td class="num">${difference}</td>
      <td class="num">${pct}${extra}</td>
      <td class="estado-cell">
        <span class="pill ${report.status}">${escapeHtml(report.statusLabel)}</span>
        <button type="button" class="dept-toggle" data-action="toggle-depts" data-id="${escapeHtml(report.client.id)}" aria-expanded="${open ? "true" : "false"}" aria-label="Ver departamentos de ${escapeHtml(report.client.name)}">${deptDots(report)}</button>
      </td>
    </tr>
    <tr class="dept-detail ${open ? "is-open" : ""}"><td colspan="6">${deptCards(report)}</td></tr>`;
  }).join("");
  const cards = board.rows.map((report) => `<article class="client-card status-${report.status}">
      <div class="card-top">
        <h2><a href="#/reporte/${encodeURIComponent(report.client.id)}">${escapeHtml(report.client.name)}</a></h2>
        <span class="pill ${report.status}">${escapeHtml(report.statusLabel)}</span>
      </div>
      <p>${report.hasBilling ? formatPct(report.pct) + " de lo facturado" : "Sin facturación cargada"}</p>
      <dl>
        <div><dt>Facturado</dt><dd>${report.hasBilling ? formatARS(report.billed) : "—"}</dd></div>
        <div><dt>Consumido</dt><dd>${formatARS(report.consumed)}</dd></div>
        <div><dt>Diferencia</dt><dd>${report.hasBilling ? formatARS(report.difference) : "—"}</dd></div>
      </dl>
      ${deptDots(report)}
      <details>
        <summary>Ver departamentos</summary>
        ${deptCards(report)}
      </details>
    </article>`).join("");
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Seguimiento</p>
        <h1>Tablero de comando</h1>
        <p class="lede">${escapeHtml(periodLabel(session.year, session.month))}. El semáforo del cliente compara el total facturado —la suma de Laboral, Impuestos, Sociedades y Auditoría— con el consumo. Cada puntito es un departamento. Trabajos especiales y reintegros no entran.</p>
      </div>
      <div class="head-actions no-print">
        <button class="btn secondary" type="button" data-action="export-dashboard">Exportar CSV</button>
      </div>
    </header>
    <div class="print-header">
      <p>${escapeHtml(data.settings.firmName)} · Tablero de comando · ${escapeHtml(periodLabel(session.year, session.month))}</p>
    </div>
    <section class="summary" aria-label="Totales del mes">
      <article><span>Facturado</span><strong>${formatARS(board.totals.billed)}</strong></article>
      <article><span>Consumido</span><strong>${formatARS(board.totals.consumed)}</strong></article>
      <article><span>Diferencia</span><strong>${formatARS(board.totals.difference)}</strong><small>facturado − consumido</small></article>
      <article class="summary-counts">
        <span class="count green">${board.counts.green} bien</span>
        <span class="count yellow">${board.counts.yellow} al límite</span>
        <span class="count red">${board.counts.red} en exceso</span>
      </article>
    </section>
    <form class="thresholds no-print" data-form="thresholds">
      <span class="swatch green">Verde hasta</span>
      <input name="greenMaxPct" type="number" min="0" max="500" step="1" value="${escapeHtml(data.settings.greenMaxPct)}" aria-label="Verde hasta este porcentaje">
      <span>%</span>
      <span class="swatch yellow">Amarillo hasta</span>
      <input name="yellowMaxPct" type="number" min="1" max="500" step="1" value="${escapeHtml(data.settings.yellowMaxPct)}" aria-label="Amarillo hasta este porcentaje">
      <span>% · rojo por encima</span>
      <button class="btn tiny" type="submit">Aplicar</button>
    </form>
    <div class="table-wrap" data-testid="dashboard">
      <table class="desk dashboard-only">
        <thead>
          <tr>
            <th>Cliente</th>
            <th class="num">Facturado</th>
            <th class="num">Consumido</th>
            <th class="num">Diferencia</th>
            <th class="num">Consumo</th>
            <th>Estado</th>
          </tr>
        </thead>
        <tbody>${rows || `<tr><td colspan="6">No hay movimientos en este mes.</td></tr>`}</tbody>
      </table>
      <div class="cards">${cards || `<p class="empty">No hay movimientos en este mes.</p>`}</div>
    </div>
    <p class="footnote">Horas no facturables del mes: ${formatHours(board.nonBillableMinutes)}. No se asignan a ningún cliente. El valor hora vigente de cada categoría se aplica también a las horas ya cargadas.</p>`;
}

function renderCarga(data, session, actor) {
  const draft = entryDraft(data, session);
  const kind = taskKind(data, draft.taskId);
  const needsClient = !kind || kind.needsClient;
  const category = personCategory(data, draft.personId);
  const people = data.people.filter((person) => person.active || person.id === draft.personId);
  const personField = actor.admin
    ? `<label>Persona
        <select name="personId" data-action="draft-person">${people.map((person) => `<option value="${escapeHtml(person.id)}" ${person.id === draft.personId ? "selected" : ""}>${escapeHtml(person.name)}</option>`).join("")}</select>
      </label>`
    : `<input type="hidden" name="personId" value="${escapeHtml(actor.id)}">
      <p class="locked-person"><span>Persona</span><strong>${escapeHtml(actor.name)}</strong></p>`;
  const clients = data.clients.filter((client) => client.active || client.id === draft.clientId);
  const hint = !kind
    ? "Elegí una tarea."
    : !needsClient
      ? "Las tareas no facturables no se imputan a un cliente y no entran en el control."
      : kind.inControl
        ? "Entra en el consumo del cliente: horas × valor hora de la categoría."
        : "Queda en el cliente, pero fuera del control de facturación.";
  const entries = valuedEntries(data).filter((entry) => entry.date.startsWith(monthValue(session.year, session.month)));
  const visible = ui.personFilter === "all" ? entries : entries.filter((entry) => entry.personId === ui.personFilter);
  const inControl = visible.filter((entry) => entry.inControl);
  const outside = visible.filter((entry) => !entry.inControl);
  const groups = groupByDate(visible);
  const filterOptions = actor.admin
    ? `<label class="inline-filter">Ver
        <select data-action="filter-person">
          <option value="all" ${ui.personFilter === "all" ? "selected" : ""}>Todas las personas</option>
          ${data.people.filter((person) => person.active).map((person) => `<option value="${escapeHtml(person.id)}" ${ui.personFilter === person.id ? "selected" : ""}>${escapeHtml(person.name)}</option>`).join("")}
        </select>
      </label>`
    : "";
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Imputación</p>
        <h1>Carga de horas</h1>
        <p class="lede">${escapeHtml(periodLabel(session.year, session.month))}. Mínimo 15 minutos, de a un cuarto de hora.</p>
      </div>
      ${filterOptions}
    </header>
    <form id="entry-form" class="panel" data-form="entry" data-testid="entry-form">
      ${ui.entryError ? `<p class="alert" role="alert">${escapeHtml(ui.entryError)}</p>` : ""}
      <div class="entry-grid">
        <label>Fecha
          <input name="date" type="date" required value="${escapeHtml(draft.date)}">
          <small class="date-human">${escapeHtml(formatLongDate(draft.date))}</small>
        </label>
        ${personField}
        <label>Cliente
          <select name="clientId" data-action="draft-client" ${needsClient ? "required" : "disabled"}>
            <option value="">${needsClient ? "Elegí un cliente" : "Sin cliente"}</option>
            ${clients.map((client) => `<option value="${escapeHtml(client.id)}" ${client.id === draft.clientId ? "selected" : ""}>${escapeHtml(client.name)}</option>`).join("")}
          </select>
        </label>
        <label class="span-2">Tarea
          <select name="taskId" data-action="draft-task" required>${taskOptions(data, draft.taskId)}</select>
        </label>
        <div class="duration">
          <span class="field-label">Duración</span>
          <div class="stepper">
            <button class="btn secondary" type="button" data-action="minutes-step" data-step="-15" aria-label="Quitar 15 minutos">−</button>
            <strong id="duration-label">${formatHours(draft.minutes)}</strong>
            <button class="btn secondary" type="button" data-action="minutes-step" data-step="15" aria-label="Sumar 15 minutos">+</button>
          </div>
          <input id="minutes-input" name="minutes" type="hidden" value="${draft.minutes}">
          <div class="chips">
            ${[15, 30, 60, 90, 120, 240].map((minutes) => `<button type="button" data-action="set-minutes" data-minutes="${minutes}" class="${draft.minutes === minutes ? "is-selected" : ""}">${formatHours(minutes)}</button>`).join("")}
          </div>
        </div>
        <label class="span-all">Notas
          <input name="notes" maxlength="280" value="${escapeHtml(draft.notes)}" placeholder="Opcional">
        </label>
      </div>
      <p class="kind-hint">${escapeHtml(hint)}</p>
      <p class="applied-rate">
        <span>Valor hora que se aplica</span>
        <strong>${category ? `${escapeHtml(category.name)} · ${formatARS(category.rate)}` : "Sin categoría"}</strong>
        <small>Sale de la categoría, no de la persona.${actor.admin ? ` Se cambia en <a href="#/categorias">Categorías y valor hora</a>.` : ""}</small>
      </p>
      <div class="form-actions">
        <button class="btn" type="submit">${draft.id ? "Guardar cambios" : "Imputar horas"}</button>
        ${draft.id ? `<button class="btn secondary" type="button" data-action="cancel-entry">Cancelar</button>` : ""}
      </div>
    </form>
    <section class="list-head">
      <h2>Horas del mes</h2>
      <p>${formatHours(sumMinutes(inControl))} en control · ${formatARS(sumAmount(inControl))}. Fuera de control: ${formatHours(sumMinutes(outside))} · ${formatARS(sumAmount(outside))}.</p>
    </section>
    ${groups.length ? groups.map(([date, rows]) => `<section class="day-group">
        <h3>${escapeHtml(formatLongDate(date))}</h3>
        <ul class="entry-list">
          ${rows.map((entry) => entryItem(entry, actor)).join("")}
        </ul>
      </section>`).join("") : `<p class="empty">Todavía no hay horas en este mes.</p>`}`;
}

function entryItem(entry, actor) {
  const canEdit = actor.admin || actor.id === entry.personId;
  const badge = entry.inControl
    ? ""
    : `<span class="pill muted">${escapeHtml(TASK_KINDS[entry.kind].label)}</span>`;
  return `<li>
    <div>
      <strong>${escapeHtml(entry.personName)}</strong>
      <span>${escapeHtml(entry.clientId ? entry.clientName : "Sin cliente")}</span>
      <span>${escapeHtml(entry.taskName)}</span>
      ${entry.notes ? `<em>${escapeHtml(entry.notes)}</em>` : ""}
    </div>
    <div class="entry-figures">
      ${badge}
      <span>${escapeHtml(entry.categoryName)} · ${formatARS(entry.rate)}/h</span>
      <span>${formatHours(entry.minutes)}</span>
      <strong>${formatARS(entry.amount)}</strong>
    </div>
    ${canEdit ? `<div class="row-actions">
      <button type="button" data-action="edit-entry" data-id="${escapeHtml(entry.id)}">Editar</button>
      <button type="button" data-action="delete-entry" data-id="${escapeHtml(entry.id)}">Eliminar</button>
    </div>` : ""}
  </li>`;
}

function taskOptions(data, selected) {
  return [...data.sectors]
    .sort((a, b) => a.order - b.order)
    .map((sector) => {
      const tasks = data.tasks.filter((task) => task.sectorId === sector.id);
      if (!tasks.length) return "";
      return `<optgroup label="${escapeHtml(sector.name)}">${tasks.map((task) => `<option value="${escapeHtml(task.id)}" ${task.id === selected ? "selected" : ""}>${escapeHtml(task.name)}</option>`).join("")}</optgroup>`;
    })
    .join("");
}

function renderReporte(data, session, route) {
  const clients = [...data.clients].filter((client) => client.active).sort((a, b) => a.name.localeCompare(b.name, "es"));
  const clientId = clients.some((client) => client.id === route.arg) ? route.arg : clients[0]?.id;
  if (!clientId) return `<h1>Reporte mensual</h1><p class="empty">No hay clientes activos.</p>`;
  const report = buildClientReport(data, clientId, session.year, session.month);
  const options = clients.map((client) => `<option value="${escapeHtml(client.id)}" ${client.id === clientId ? "selected" : ""}>${escapeHtml(client.name)}</option>`).join("");
  const contrast = report.excludedAmount > 0
    ? `<p class="contrast">${report.hasBilling
      ? `Si se sumaran trabajos especiales y reintegros, el consumo pasaría a ${formatARS(report.consumedIfIncluded)} (${formatPct(report.pctIfIncluded)}) y el estado sería ${escapeHtml(statusWord(report.statusIfIncluded))}. Con la regla del estudio queda en ${escapeHtml(report.statusLabel)}: ${formatARS(report.consumed)}, ${formatPct(report.pct)} de lo facturado.`
      : `Trabajos especiales y reintegros suman ${formatARS(report.excludedAmount)} y no entran en el consumo.`}</p>`
    : "";
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Reporte mensual</p>
        <h1>${escapeHtml(report.client.name)}</h1>
        <p class="lede">${escapeHtml(periodLabel(session.year, session.month))}${report.client.cuit ? ` · CUIT ${escapeHtml(report.client.cuit)}` : ""}</p>
      </div>
      <div class="head-actions no-print">
        <label>Cliente
          <select data-action="set-report-client" aria-label="Cliente del reporte">${options}</select>
        </label>
        <button class="btn secondary" type="button" data-action="print">Imprimir</button>
        <button class="btn secondary" type="button" data-action="export-report" data-id="${escapeHtml(clientId)}">Exportar CSV</button>
      </div>
    </header>
    <div class="print-header">
      <p>${escapeHtml(data.settings.firmName)} · Reporte mensual · ${escapeHtml(periodLabel(session.year, session.month))}</p>
    </div>
    <section class="kpis" data-testid="report">
      <article><span>Facturado</span><strong>${report.hasBilling ? formatARS(report.billed) : "Sin cargar"}</strong></article>
      <article><span>Consumido</span><strong>${formatARS(report.consumed)}</strong><small>horas × valor hora de la categoría</small></article>
      <article><span>Diferencia</span><strong>${report.hasBilling ? formatARS(report.difference) : "—"}</strong><small>facturado − consumido</small></article>
      <article class="kpi-${report.status}"><span>Consumo</span><strong>${report.hasBilling ? formatPct(report.pct) : "—"}</strong><em class="pill ${report.status}">${escapeHtml(report.statusLabel)}</em></article>
    </section>
    ${report.statusReason === "sin_facturacion" ? `<p class="alert">No hay facturación cargada para este mes. El semáforo queda en exceso porque hay horas consumidas. <a href="#/clientes/${encodeURIComponent(clientId)}">Cargar facturación</a>.</p>` : ""}
    <section>
      <h2>Por departamento</h2>
      <p class="lede">Cada importe facturado se carga en su departamento. El consumo es la suma de horas de ese departamento × el valor hora de la categoría. El total del cliente es la suma de los cuatro.</p>
      ${departmentTable(report)}
    </section>
    <section>
      <h2>Consumo por categoría</h2>
      <p class="lede">Cada importe es horas × el valor hora de esa categoría.</p>
      ${categoryTable(report.byCategory, {
        totalLabel: "Total en control",
        minutes: report.controlMinutes,
        amount: report.consumed,
      })}
    </section>
    <section class="excluded">
      <h2>Fuera del control de facturación</h2>
      <p>Trabajos especiales y reintegros se facturan aparte. No modifican el semáforo ni el consumo de arriba.</p>
      ${excludedBlock("Trabajos especiales", report.excluded.trabajos_especiales)}
      ${excludedBlock("Reintegros", report.excluded.reintegros)}
      ${contrast}
    </section>
    <section class="detail-block">
      <h2>Detalle de imputaciones</h2>
      ${detailTable(report.rows, "En el control")}
      ${detailTable(report.excluded.trabajos_especiales.rows, "Trabajos especiales")}
      ${detailTable(report.excluded.reintegros.rows, "Reintegros")}
    </section>
    <p class="print-only footnote">El importe de cada categoría es horas × valor hora de esa categoría. Trabajos especiales y reintegros no integran el consumo.</p>`;
}

function statusWord(status) {
  if (status === "green") return "bien";
  if (status === "yellow") return "al límite";
  if (status === "red") return "exceso";
  return "sin movimiento";
}

function departmentTable(report) {
  const body = report.byDepartment.map((department) => `<tr class="status-${department.status}">
      <td>
        <strong>${escapeHtml(department.name)}</strong>
        ${department.byCategory.map((group) => `<span class="who">${escapeHtml(group.name)} · ${formatHours(group.minutes)} × ${formatARS(group.rate)} = ${formatARS(group.amount)}</span>`).join("") || `<span class="who">Sin horas en el control</span>`}
      </td>
      <td class="num">${department.hasBilling ? formatARS(department.billed) : "—"}</td>
      <td class="num">${formatHours(department.minutes)}</td>
      <td class="num">${formatARS(department.consumed)}</td>
      <td class="num">${department.hasBilling ? formatARS(department.difference) : "—"}</td>
      <td class="num">${department.hasBilling ? formatPct(department.pct) : department.consumed > 0 ? "Sin facturación" : "—"}</td>
      <td><span class="pill ${department.status}">${escapeHtml(department.statusLabel)}</span></td>
    </tr>`).join("");
  return `<div class="table-wrap"><table class="desk report-table dept-table" data-testid="dept-report">
      <thead><tr><th>Departamento</th><th class="num">Facturado</th><th class="num">Horas</th><th class="num">Consumido</th><th class="num">Diferencia</th><th class="num">Consumo</th><th>Estado</th></tr></thead>
      <tbody>${body}</tbody>
      <tfoot><tr>
        <td>Total</td>
        <td class="num">${report.hasBilling ? formatARS(report.billed) : "—"}</td>
        <td class="num">${formatHours(report.controlMinutes)}</td>
        <td class="num">${formatARS(report.consumed)}</td>
        <td class="num">${report.hasBilling ? formatARS(report.difference) : "—"}</td>
        <td class="num">${report.hasBilling ? formatPct(report.pct) : "—"}</td>
        <td><span class="pill ${report.status}">${escapeHtml(report.statusLabel)}</span></td>
      </tr></tfoot>
    </table></div>`;
}

function categoryTable(groups, total) {
  if (!groups.length) return `<p class="empty">No hay horas en el control para este mes.</p>`;
  const body = groups.map((group) => `<tr>
      <td>
        <strong>${escapeHtml(group.name)}</strong>
        ${group.people.map((person) => `<span class="who">${escapeHtml(person.name)} · ${formatHours(person.minutes)}</span>`).join("")}
        <span class="formula">${formatHours(group.minutes)} × ${formatARS(group.rate)}</span>
      </td>
      <td class="num">${formatARS(group.rate)}/h</td>
      <td class="num">${formatHours(group.minutes)}</td>
      <td class="num"><strong>${formatARS(group.amount)}</strong></td>
    </tr>`).join("");
  return `<div class="table-wrap"><table class="desk report-table">
    <thead><tr><th>Categoría</th><th class="num">Valor hora</th><th class="num">Horas</th><th class="num">Importe</th></tr></thead>
    <tbody>${body}</tbody>
    <tfoot><tr><td colspan="2">${escapeHtml(total.totalLabel)}</td><td class="num">${formatHours(total.minutes)}</td><td class="num">${formatARS(total.amount)}</td></tr></tfoot>
  </table></div>`;
}

function excludedBlock(title, bucket) {
  if (!bucket.minutes) return `<p class="exclude-empty"><strong>${escapeHtml(title)}.</strong> No hay en este mes.</p>`;
  const lines = bucket.byCategory.map((group) => `<li><span>${escapeHtml(group.name)} · ${group.people.map((person) => escapeHtml(person.name)).join(", ")}</span><span>${formatHours(group.minutes)} × ${formatARS(group.rate)} = <strong>${formatARS(group.amount)}</strong></span></li>`).join("");
  return `<div class="exclude-kind">
    <h3>${escapeHtml(title)} · ${formatARS(bucket.amount)}</h3>
    <ul>${lines}</ul>
  </div>`;
}

function detailTable(rows, title) {
  if (!rows.length) return "";
  return `<h3>${escapeHtml(title)}</h3>
    <div class="table-wrap"><table class="desk detail-table">
      <thead><tr><th>Fecha</th><th>Persona</th><th>Departamento</th><th>Categoría</th><th class="num">Valor hora</th><th>Tarea</th><th class="num">Horas</th><th class="num">Importe</th></tr></thead>
      <tbody>${rows.map((row) => `<tr>
        <td>${escapeHtml(formatShort(row.date))}</td>
        <td>${escapeHtml(row.personName)}</td>
        <td>${escapeHtml(row.sectorName || "—")}</td>
        <td>${escapeHtml(row.categoryName)}</td>
        <td class="num">${formatARS(row.rate)}/h</td>
        <td>${escapeHtml(row.taskName)}${row.notes ? `<small>${escapeHtml(row.notes)}</small>` : ""}</td>
        <td class="num">${formatHours(row.minutes)}</td>
        <td class="num">${formatARS(row.amount)}</td>
      </tr>`).join("")}</tbody>
    </table></div>`;
}

function formatShort(iso) {
  const [year, month, day] = iso.split("-");
  return `${day}/${month}/${year}`;
}

function renderCategorias(data) {
  const cards = sortedCategories(data).map((category) => {
    const people = data.people.filter((person) => person.categoryId === category.id && person.active);
    return `<article class="rate-card">
      <header>
        <h2>${escapeHtml(category.name)}</h2>
        <p>${people.length} ${people.length === 1 ? "persona" : "personas"}</p>
      </header>
      <label>Valor hora (ARS)
        <input name="rate:${escapeHtml(category.id)}" data-preview="rate" inputmode="decimal" value="${escapeHtml(category.rate)}" required>
      </label>
      <p class="rate-preview"><span>${formatARS(category.rate)} / hora</span><span>${formatARS(category.rate / 4)} / 15 min</span></p>
      <label>Nombre
        <input name="name:${escapeHtml(category.id)}" value="${escapeHtml(category.name)}" required>
      </label>
      <p class="who-list">${people.map((person) => escapeHtml(person.name)).join(" · ") || "Nadie activo en esta categoría"}</p>
    </article>`;
  }).join("");
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Configuración</p>
        <h1>Categorías y valor hora</h1>
      </div>
    </header>
    <aside class="callout">
      <h2>El valor hora es de la categoría</h2>
      <p>Junior, Semi Senior, Senior, Gerente y Socio tienen cada uno su tarifa. La persona solo elige una categoría y hereda ese valor: no existe un valor hora por persona.</p>
      <p>Consumo del cliente = Σ horas facturables × valor hora de la categoría de quien trabajó. Trabajos especiales y reintegros quedan afuera. En este prototipo, el valor vigente se aplica también a las horas ya cargadas.</p>
    </aside>
    <form data-form="categories" data-testid="category-form">
      <div class="rate-grid">${cards}</div>
      <div class="form-actions"><button class="btn" type="submit">Guardar valores hora</button></div>
    </form>`;
}

function renderPersonal(data) {
  const editing = ui.personDraft;
  const draft = editing || { id: "", name: "", categoryId: data.categories[0]?.id || "", admin: false, active: true };
  const rows = [...data.people].sort((a, b) => a.name.localeCompare(b.name, "es")).map((person) => {
    const category = categoryOf(data, person.categoryId);
    return `<tr>
      <td>${escapeHtml(person.name)}</td>
      <td>${escapeHtml(category?.name || "—")}</td>
      <td><span class="inherit">${category ? formatARS(category.rate) : "—"}</span><small>hereda de ${escapeHtml(category?.name || "la categoría")}</small></td>
      <td>${person.admin ? "Administra" : "Carga horas"}</td>
      <td>${person.active ? "Activo" : "Inactivo"}</td>
      <td class="row-actions no-print">
        <button type="button" data-action="edit-person" data-id="${escapeHtml(person.id)}">Editar</button>
        <button type="button" data-action="delete-person" data-id="${escapeHtml(person.id)}">Eliminar</button>
      </td>
    </tr>`;
  }).join("");
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Configuración</p>
        <h1>Personal</h1>
        <p class="lede">Cada persona tiene una categoría. El valor hora sale de esa categoría. <a href="#/categorias">Configurar valores hora</a>.</p>
      </div>
    </header>
    <form id="person-form" class="panel compact-form" data-form="person" data-testid="person-form">
      ${draft.id ? `<input type="hidden" name="id" value="${escapeHtml(draft.id)}">` : ""}
      <label>Nombre
        <input name="name" required value="${escapeHtml(draft.name)}" autocomplete="off">
      </label>
      <label>Categoría
        <select name="categoryId" required>
          ${sortedCategories(data).map((category) => `<option value="${escapeHtml(category.id)}" ${category.id === draft.categoryId ? "selected" : ""}>${escapeHtml(category.name)} — ${formatARS(category.rate)}/h</option>`).join("")}
        </select>
      </label>
      <p class="inherited-note">La tarifa no se escribe acá. Al elegir categoría, la persona hereda el valor hora de esa categoría.</p>
      <label class="check"><input type="checkbox" name="admin" ${draft.admin ? "checked" : ""}> Puede administrar (tablero, reportes y configuración)</label>
      <label class="check"><input type="checkbox" name="active" ${draft.active ? "checked" : ""}> Activo</label>
      <div class="form-actions">
        <button class="btn" type="submit">${draft.id ? "Guardar persona" : "Agregar persona"}</button>
        ${draft.id ? `<button class="btn secondary" type="button" data-action="cancel-person">Cancelar</button>` : ""}
      </div>
    </form>
    <div class="table-wrap">
      <table class="desk">
        <thead><tr><th>Nombre</th><th>Categoría</th><th>Valor hora heredado</th><th>Acceso</th><th>Estado</th><th class="no-print"></th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}

function renderClientes(data, session, route) {
  if (route.arg && data.clients.some((client) => client.id === route.arg)) ui.clientId = route.arg;
  if (!data.clients.some((client) => client.id === ui.clientId)) {
    ui.clientId = [...data.clients].sort((a, b) => a.name.localeCompare(b.name, "es"))[0]?.id || null;
  }
  const selected = data.clients.find((client) => client.id === ui.clientId);
  const year = ui.billingYear || session.year;
  const list = [...data.clients].sort((a, b) => a.name.localeCompare(b.name, "es")).map((client) => `<a class="${client.id === ui.clientId ? "is-selected" : ""}" href="#/clientes/${encodeURIComponent(client.id)}">${escapeHtml(client.name)}${client.active ? "" : " · inactivo"}</a>`).join("");
  const departments = departmentsOf(data);
  const months = selected ? Array.from({ length: 12 }, (_, index) => {
    const month = index + 1;
    const report = buildClientReport(data, selected.id, year, month);
    const current = session.year === year && session.month === month;
    const inputs = departments.map((department) => {
      const billing = data.billing.find((row) => row.clientId === selected.id && row.year === year && row.month === month && row.sectorId === department.id);
      const slice = report.byDepartment.find((item) => item.sectorId === department.id);
      return `<label>${escapeHtml(department.name)}
          <input name="m${month}:${escapeHtml(department.id)}" inputmode="decimal" value="${billing ? escapeHtml(billing.amount) : ""}" placeholder="0" aria-label="Facturación de ${escapeHtml(department.name)} en ${MONTHS[index]} ${year}">
          <small>${slice?.consumed ? `consumo ${formatARS(slice.consumed)}` : "sin consumo"}</small>
        </label>`;
    }).join("");
    return `<section class="billing-month ${current ? "is-current" : ""}">
        <h3>${escapeHtml(MONTHS[index])}</h3>
        <div class="billing-fields">${inputs}</div>
        <p>Total facturado ${report.hasBilling ? formatARS(report.billed) : "—"} · consumo ${formatARS(report.consumed)}</p>
      </section>`;
  }).join("") : "";
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Configuración</p>
        <h1>Clientes</h1>
        <p class="lede">La facturación del mes se carga por departamento. El total del cliente es la suma de Laboral, Impuestos, Sociedades y Auditoría.</p>
      </div>
    </header>
    <div class="split">
      <div class="panel list-panel">
        <h2>Cartera</h2>
        <div class="client-list">${list}</div>
        <form data-form="client" class="stack-form">
          <h3>Nuevo cliente</h3>
          <label>Nombre <input name="name" required autocomplete="off"></label>
          <label>CUIT <input name="cuit" autocomplete="off" placeholder="30-00000000-0"></label>
          <button class="btn" type="submit">Agregar cliente</button>
        </form>
      </div>
      ${selected ? `<form class="panel" data-form="billing" data-client="${escapeHtml(selected.id)}">
        <h2>${escapeHtml(selected.name)}</h2>
        <div class="inline-fields">
          <label>Nombre <input name="name" required value="${escapeHtml(selected.name)}"></label>
          <label>CUIT <input name="cuit" value="${escapeHtml(selected.cuit)}"></label>
          <label class="check"><input type="checkbox" name="active" ${selected.active ? "checked" : ""}> Activo</label>
        </div>
        <div class="year-row">
          <label>Año de facturación
            <select data-action="billing-year" aria-label="Año de facturación">
              ${[year - 1, year, year + 1].map((item) => `<option value="${item}" ${item === year ? "selected" : ""}>${item}</option>`).join("")}
            </select>
          </label>
          ${selected.entriesSafe ? "" : `<button class="btn danger tiny" type="button" data-action="delete-client" data-id="${escapeHtml(selected.id)}">Eliminar</button>`}
        </div>
        <h3>Facturación ${year} por departamento</h3>
        <div class="billing-year">${months}</div>
        <div class="form-actions"><button class="btn" type="submit">Guardar facturación</button></div>
      </form>` : ""}
    </div>`;
}

function departmentsOf(data) {
  return [...data.sectors].filter((sector) => sector.department).sort((a, b) => a.order - b.order);
}

function renderTareas(data) {
  const sectors = [...data.sectors].sort((a, b) => a.order - b.order);
  const cards = sectors.map((sector) => {
    const tasks = data.tasks.filter((task) => task.sectorId === sector.id);
    return `<article class="panel">
      <header class="panel-title">
        <h2>${escapeHtml(sector.name)}</h2>
      </header>
      ${sector.department ? `<p class="lede">Departamento fijo. La facturación mensual del cliente se carga acá, aparte de los otros tres.</p>` : ""}
      ${sector.system ? `<p class="lede">Estos códigos no entran en el control general. No facturable no lleva cliente. Trabajos especiales y reintegros se imputan al cliente pero se facturan aparte.</p>` : ""}
      <ul class="task-list">
        ${tasks.map((task) => `<li>
          <span>${escapeHtml(task.name)} <em>${escapeHtml(TASK_KINDS[task.kind].label)}</em></span>
          ${task.system ? "" : `<button type="button" data-action="delete-task" data-id="${escapeHtml(task.id)}">Eliminar</button>`}
        </li>`).join("")}
      </ul>
    </article>`;
  }).join("");
  const sectorOptions = departmentsOf(data).map((sector) => `<option value="${escapeHtml(sector.id)}">${escapeHtml(sector.name)}</option>`).join("");
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Configuración</p>
        <h1>Departamentos y tareas</h1>
        <p class="lede">Los departamentos son cuatro: Laboral, Impuestos, Sociedades y Auditoría. Las tareas facturables se agrupan en uno de ellos.</p>
      </div>
    </header>
    <div class="task-layout">${cards}</div>
    <form class="panel stack-form" data-form="task">
      <h2>Nueva tarea</h2>
      <label>Nombre <input name="name" required></label>
      <label>Tipo
        <select name="kind">
          <option value="normal">Facturable</option>
          <option value="no_facturable">No facturable</option>
          <option value="trabajos_especiales">Trabajos especiales</option>
          <option value="reintegros">Reintegros</option>
        </select>
      </label>
      <label>Departamento, si es facturable
        <select name="sectorId">${sectorOptions}</select>
      </label>
      <button class="btn" type="submit">Agregar tarea</button>
    </form>`;
}

function renderDatos(data, session) {
  const updated = data.meta.updatedAt ? formatShortStamp(data.meta.updatedAt) : "";
  return `<header class="page-head">
      <div>
        <p class="eyebrow">Configuración</p>
        <h1>Datos</h1>
        <p class="lede">${escapeHtml(data.meta.description)} ${updated ? `Último cambio: ${escapeHtml(updated)}.` : ""}</p>
      </div>
    </header>
    <div class="split">
      <form class="panel stack-form" data-form="firm">
        <h2>Estudio</h2>
        <label>Nombre <input name="firmName" required value="${escapeHtml(data.settings.firmName)}"></label>
        <button class="btn" type="submit">Guardar nombre</button>
      </form>
      <section class="panel">
        <h2>Respaldo</h2>
        <p>El JSON incluye personal, categorías, clientes, facturación y horas. No guarda un valor hora por persona.</p>
        <div class="form-actions">
          <button class="btn secondary" type="button" data-action="export-json">Exportar JSON</button>
          <button class="btn secondary" type="button" data-action="export-entries">Exportar horas (CSV)</button>
        </div>
        <label class="file-btn">Importar JSON
          <input id="import-json" type="file" accept="application/json,.json" data-action="import-json">
        </label>
      </section>
    </div>
    <section class="panel danger-zone">
      <h2>Volver a los datos de ejemplo</h2>
      <p>Reemplaza todo lo de este navegador por el juego ficticio de ${escapeHtml(data.settings.firmName === "Rossi & Asociados" ? "Rossi & Asociados" : "ejemplo")}, con noviembre 2026 como mes de trabajo. Los umbrales del semáforo se ajustan en el <a href="#/tablero">tablero de comando</a>.</p>
      <button class="btn danger" type="button" data-action="reset-example">Restablecer datos de ejemplo</button>
    </section>`;
}

function formatShortStamp(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("es-AR", { dateStyle: "short", timeStyle: "short" }).format(date);
}

function valuedEntries(data) {
  const people = new Map(data.people.map((person) => [person.id, person]));
  const categories = new Map(data.categories.map((category) => [category.id, category]));
  const tasks = new Map(data.tasks.map((task) => [task.id, task]));
  const clients = new Map(data.clients.map((client) => [client.id, client]));
  return data.entries.map((entry) => {
    const person = people.get(entry.personId);
    const category = person ? categories.get(person.categoryId) : null;
    const task = tasks.get(entry.taskId);
    const client = entry.clientId ? clients.get(entry.clientId) : null;
    const rate = category?.rate || 0;
    const kind = task?.kind || "normal";
    return {
      ...entry,
      personName: person?.name || "—",
      categoryName: category?.name || "—",
      rate,
      taskName: task?.name || "—",
      clientName: client?.name || "",
      kind,
      inControl: Boolean(TASK_KINDS[kind]?.inControl),
      amount: Math.round((entry.minutes * Math.round(rate * 100)) / 60) / 100,
    };
  });
}

function groupByDate(entries) {
  const groups = new Map();
  for (const entry of entries) {
    if (!groups.has(entry.date)) groups.set(entry.date, []);
    groups.get(entry.date).push(entry);
  }
  return [...groups.entries()].sort((a, b) => b[0].localeCompare(a[0]));
}

function sumMinutes(rows) {
  return rows.reduce((total, row) => total + row.minutes, 0);
}

function sumAmount(rows) {
  return rows.reduce((total, row) => total + row.amount, 0);
}

function toast(message) {
  const node = document.querySelector("#toast");
  node.textContent = message;
  node.classList.add("is-visible");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove("is-visible"), 3200);
}

function askConfirm({ title, body, confirmLabel, danger = true }) {
  const dialog = document.querySelector("#confirm");
  document.querySelector("#confirm-title").textContent = title;
  document.querySelector("#confirm-body").textContent = body;
  const button = document.querySelector("#confirm-ok");
  button.textContent = confirmLabel;
  button.classList.toggle("danger", danger);
  button.classList.toggle("btn", true);
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "ok"), { once: true });
  });
}

function download(filename, content, mime) {
  const blob = new Blob([content], { type: mime });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(link.href);
}

function csvEscape(value) {
  const text = String(value ?? "");
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function csvMoney(value) {
  return Number(value || 0).toFixed(2).replace(".", ",");
}

function csvHours(minutes) {
  return (Number(minutes) / 60).toFixed(2).replace(".", ",");
}

function toCsv(rows) {
  return `\uFEFF${rows.map((row) => row.map(csvEscape).join(";")).join("\n")}\n`;
}

function dashboardCsv() {
  const data = store.getState();
  const session = store.getSession();
  const board = buildDashboard(data, session.year, session.month);
  const rows = [["Cliente", "CUIT", "Departamento", "Facturado", "Consumido", "Diferencia", "Porcentaje", "Estado", "Horas", "Trabajos especiales", "Reintegros"]];
  for (const report of board.rows) {
    rows.push([
      report.client.name,
      report.client.cuit,
      "Total",
      report.hasBilling ? csvMoney(report.billed) : "",
      csvMoney(report.consumed),
      report.hasBilling ? csvMoney(report.difference) : "",
      report.pct == null ? "" : csvMoney(report.pct),
      report.statusLabel,
      csvHours(report.controlMinutes),
      csvMoney(report.excluded.trabajos_especiales.amount),
      csvMoney(report.excluded.reintegros.amount),
    ]);
    for (const department of report.byDepartment) {
      rows.push([
        report.client.name,
        report.client.cuit,
        department.name,
        department.hasBilling ? csvMoney(department.billed) : "",
        csvMoney(department.consumed),
        department.difference == null ? "" : csvMoney(department.difference),
        department.pct == null ? "" : csvMoney(department.pct),
        department.statusLabel,
        csvHours(department.minutes),
        "",
        "",
      ]);
    }
  }
  download(`tablero-${monthValue(session.year, session.month)}.csv`, toCsv(rows), "text/csv;charset=utf-8");
}

function reportCsv(clientId) {
  const data = store.getState();
  const session = store.getSession();
  const report = buildClientReport(data, clientId, session.year, session.month);
  const rows = [["Sección", "Departamento", "Fecha", "Persona", "Categoría", "Valor hora", "Tarea", "Horas", "Importe", "Facturado", "Diferencia", "Porcentaje", "Estado", "Notas"]];
  for (const department of report.byDepartment) {
    rows.push([
      "Por departamento",
      department.name,
      "",
      "",
      "",
      "",
      "",
      csvHours(department.minutes),
      csvMoney(department.consumed),
      department.hasBilling ? csvMoney(department.billed) : "",
      department.difference == null ? "" : csvMoney(department.difference),
      department.pct == null ? "" : csvMoney(department.pct),
      department.statusLabel,
      "",
    ]);
    for (const group of department.byCategory) {
      rows.push([
        "Categoría dentro del departamento",
        department.name,
        "",
        group.people.map((person) => person.name).join(", "),
        group.name,
        csvMoney(group.rate),
        "",
        csvHours(group.minutes),
        csvMoney(group.amount),
        "",
        "",
        "",
        "",
        `${formatHours(group.minutes)} × ${formatARS(group.rate)}`,
      ]);
    }
  }
  rows.push([
    "Total",
    "",
    "",
    "",
    "",
    "",
    "",
    csvHours(report.controlMinutes),
    csvMoney(report.consumed),
    report.hasBilling ? csvMoney(report.billed) : "",
    report.difference == null ? "" : csvMoney(report.difference),
    report.pct == null ? "" : csvMoney(report.pct),
    report.statusLabel,
    "",
  ]);
  for (const group of report.byCategory) {
    rows.push([
      "Consumo por categoría",
      "",
      "",
      group.people.map((person) => person.name).join(", "),
      group.name,
      csvMoney(group.rate),
      "",
      csvHours(group.minutes),
      csvMoney(group.amount),
      "",
      "",
      "",
      "",
      `${formatHours(group.minutes)} × ${formatARS(group.rate)}`,
    ]);
  }
  pushDetail(rows, "Detalle en control", report.rows);
  pushDetail(rows, "Trabajos especiales", report.excluded.trabajos_especiales.rows);
  pushDetail(rows, "Reintegros", report.excluded.reintegros.rows);
  const slug = report.client.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  download(`reporte-${slug}-${monthValue(session.year, session.month)}.csv`, toCsv(rows), "text/csv;charset=utf-8");
}

function pushDetail(rows, section, detail) {
  for (const row of detail) {
    rows.push([
      section,
      row.sectorName || "",
      row.date,
      row.personName,
      row.categoryName,
      csvMoney(row.rate),
      row.taskName,
      csvHours(row.minutes),
      csvMoney(row.amount),
      "",
      "",
      "",
      "",
      row.notes || "",
    ]);
  }
}

function entriesCsv() {
  const data = store.getState();
  const rows = [["Fecha", "Persona", "Categoría", "Valor hora de la categoría", "Cliente", "Tarea", "Código", "Minutos", "Horas", "Importe", "En control", "Notas"]];
  for (const entry of valuedEntries(data).sort((a, b) => a.date.localeCompare(b.date) || a.personName.localeCompare(b.personName, "es"))) {
    rows.push([
      entry.date,
      entry.personName,
      entry.categoryName,
      csvMoney(entry.rate),
      entry.clientName,
      entry.taskName,
      TASK_KINDS[entry.kind]?.label || entry.kind,
      entry.minutes,
      csvHours(entry.minutes),
      csvMoney(entry.amount),
      entry.inControl ? "Sí" : "No",
      entry.notes,
    ]);
  }
  download("estudio-horas-imputaciones.csv", toCsv(rows), "text/csv;charset=utf-8");
}

function showError(error) {
  ui.pageError = error.message || "No se pudo completar la acción.";
  render();
}

function clearPageError() {
  if (ui.pageError) ui.pageError = "";
}

document.addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button || button.closest("dialog")) return;
  const action = button.dataset.action;
  if (action === "set-minutes") {
    ui.draft.minutes = Number(button.dataset.minutes);
    captureEntryForm();
    ui.draft.minutes = Number(button.dataset.minutes);
    render();
    return;
  }
  if (action === "minutes-step") {
    captureEntryForm();
    ui.draft.minutes = normalizeMinutes(ui.draft.minutes + Number(button.dataset.step));
    render();
    return;
  }
  if (action === "cancel-entry") {
    const session = store.getSession();
    ui.draft = null;
    entryDraft(store.getState(), session);
    ui.entryError = "";
    render();
    return;
  }
  if (action === "edit-entry") {
    const entry = store.getState().entries.find((item) => item.id === button.dataset.id);
    if (!entry) return;
    ui.draft = {
      id: entry.id,
      date: entry.date,
      personId: entry.personId,
      clientId: entry.clientId || "",
      taskId: entry.taskId,
      minutes: entry.minutes,
      notes: entry.notes || "",
    };
    ui.entryError = "";
    if (parseRoute().name !== "carga") location.hash = "#/carga";
    else render();
    document.querySelector("#entry-form")?.scrollIntoView({ block: "start" });
    return;
  }
  if (action === "delete-entry") {
    const ok = await askConfirm({
      title: "Eliminar imputación",
      body: "Se borran esas horas de este navegador.",
      confirmLabel: "Eliminar",
    });
    if (!ok) return;
    try {
      store.deleteEntry(button.dataset.id, store.getSession().personId);
      if (ui.draft?.id === button.dataset.id) ui.draft = null;
      toast("Imputación eliminada.");
      clearPageError();
      render();
    } catch (error) {
      showError(error);
    }
    return;
  }
  if (action === "edit-person") {
    const person = store.getState().people.find((item) => item.id === button.dataset.id);
    if (!person) return;
    ui.personDraft = { ...person };
    render();
    document.querySelector("#person-form")?.scrollIntoView({ block: "start" });
    return;
  }
  if (action === "cancel-person") {
    ui.personDraft = null;
    render();
    return;
  }
  if (action === "delete-person") {
    const ok = await askConfirm({
      title: "Eliminar persona",
      body: "Solo se puede eliminar si no tiene horas cargadas.",
      confirmLabel: "Eliminar",
    });
    if (!ok) return;
    try {
      store.deletePerson(button.dataset.id);
      if (ui.personDraft?.id === button.dataset.id) ui.personDraft = null;
      toast("Persona eliminada.");
      clearPageError();
      render();
    } catch (error) {
      showError(error);
    }
    return;
  }
  if (action === "delete-client") {
    const ok = await askConfirm({
      title: "Eliminar cliente",
      body: "Solo se puede eliminar si no tiene horas ni facturación.",
      confirmLabel: "Eliminar",
    });
    if (!ok) return;
    try {
      store.deleteClient(button.dataset.id);
      ui.clientId = null;
      toast("Cliente eliminado.");
      clearPageError();
      render();
    } catch (error) {
      showError(error);
    }
    return;
  }
  if (action === "toggle-depts") {
    const id = button.dataset.id;
    ui.openDepts[id] = !ui.openDepts[id];
    render();
    return;
  }
  if (action === "delete-sector" || action === "delete-task") {
    try {
      if (action === "delete-sector") store.deleteSector(button.dataset.id);
      else store.deleteTask(button.dataset.id);
      toast("Listo.");
      clearPageError();
      render();
    } catch (error) {
      showError(error);
    }
    return;
  }
  if (action === "export-dashboard") {
    dashboardCsv();
    return;
  }
  if (action === "export-report") {
    reportCsv(button.dataset.id);
    return;
  }
  if (action === "export-json") {
    download("estudio-horas.json", `${JSON.stringify(store.exportData(), null, 2)}\n`, "application/json");
    return;
  }
  if (action === "export-entries") {
    entriesCsv();
    return;
  }
  if (action === "print") {
    window.print();
    return;
  }
  if (action === "reset-example") {
    const ok = await askConfirm({
      title: "Volver a los datos de ejemplo",
      body: "Se reemplaza todo lo guardado en este navegador por el juego de ejemplo. También se vuelve a noviembre 2026 y a Mariana López.",
      confirmLabel: "Restablecer",
    });
    if (!ok) return;
    store.resetExample();
    ui.draft = null;
    ui.personDraft = null;
    ui.clientId = null;
    ui.billingYear = null;
    ui.openDepts = {};
    ui.pageError = "";
    ui.entryError = "";
    toast("Volviste a los datos de ejemplo.");
    if (parseRoute().name !== "tablero") location.hash = "#/tablero";
    else render();
  }
});

document.addEventListener("change", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;
  if (target.dataset.action === "set-person") {
    const session = store.setSession({ personId: target.value });
    if (!ui.draft?.id) {
      entryDraft(store.getState(), session);
      ui.draft.personId = session.personId;
    }
    ui.pageError = "";
    render();
    return;
  }
  if (target.dataset.action === "set-month") {
    const [year, month] = target.value.split("-").map(Number);
    if (!year || !month) return;
    const session = store.setSession({ year, month });
    if (!ui.draft?.id) {
      entryDraft(store.getState(), session);
      ui.draft.date = defaultDate(year, month);
    }
    ui.pageError = "";
    render();
    return;
  }
  if (target.dataset.action === "draft-person" || target.dataset.action === "draft-task") {
    captureEntryForm();
    if (target.dataset.action === "draft-task") {
      const kind = taskKind(store.getState(), ui.draft.taskId);
      if (kind && !kind.needsClient) ui.draft.clientId = "";
    }
    render();
    return;
  }
  if (target.dataset.action === "filter-person") {
    ui.personFilter = target.value;
    render();
    return;
  }
  if (target.dataset.action === "set-report-client") {
    location.hash = `#/reporte/${encodeURIComponent(target.value)}`;
    return;
  }
  if (target.dataset.action === "billing-year") {
    ui.billingYear = Number(target.value);
    render();
    return;
  }
  if (target.dataset.action === "import-json") {
    const file = target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        const hadPersonalRate = Array.isArray(parsed?.people) && parsed.people.some((person) => person && ("rate" in person || "valorHora" in person || "hourlyRate" in person));
        const legacyBilling = Array.isArray(parsed?.billing) && parsed.billing.some((row) => row && Number(row.amount) > 0 && !row.sectorId);
        store.importData(parsed);
        ui.draft = null;
        ui.personDraft = null;
        ui.openDepts = {};
        ui.pageError = "";
        const notes = [];
        if (hadPersonalRate) notes.push("Se ignoró el valor hora que venía en las personas: la tarifa es de la categoría.");
        if (legacyBilling) notes.push("La facturación sin departamento se repartió en partes iguales entre los cuatro. El resto quedó en Auditoría.");
        toast(notes.length ? `Datos importados. ${notes.join(" ")}` : "Datos importados.");
        render();
      } catch (error) {
        showError(error);
      }
    };
    reader.readAsText(file);
  }
});

document.addEventListener("input", (event) => {
  const target = event.target;
  if (!(target instanceof HTMLInputElement) || target.dataset.preview !== "rate") return;
  const preview = target.closest(".rate-card")?.querySelector(".rate-preview");
  if (!preview) return;
  const value = parseMoney(target.value);
  preview.innerHTML = Number.isFinite(value)
    ? `<span>${formatARS(value)} / hora</span><span>${formatARS(value / 4)} / 15 min</span>`
    : "Importe no válido";
});

document.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement) || !form.dataset.form) return;
  event.preventDefault();
  const kind = form.dataset.form;
  try {
    if (kind === "entry") return submitEntry(form);
    if (kind === "thresholds") return submitThresholds(form);
    if (kind === "categories") return submitCategories(form);
    if (kind === "person") return submitPerson(form);
    if (kind === "client") return submitClient(form);
    if (kind === "billing") return submitBilling(form);
    if (kind === "sector") return submitSector(form);
    if (kind === "task") return submitTask(form);
    if (kind === "firm") return submitFirm(form);
  } catch (error) {
    if (kind === "entry") {
      ui.entryError = error.message;
      render();
      return;
    }
    showError(error);
  }
});

function submitEntry(form) {
  captureEntryForm();
  const data = store.getState();
  const session = store.getSession();
  const kindInfo = taskKind(data, ui.draft.taskId);
  const clientId = kindInfo && !kindInfo.needsClient ? null : ui.draft.clientId;
  store.saveEntry({
    id: ui.draft.id || undefined,
    personId: ui.draft.personId,
    clientId,
    taskId: ui.draft.taskId,
    date: ui.draft.date,
    minutes: Number(new FormData(form).get("minutes")),
    notes: ui.draft.notes,
  }, session.personId);
  const editing = Boolean(ui.draft.id);
  ui.draft = {
    ...ui.draft,
    id: null,
    notes: "",
    minutes: 60,
    clientId: "",
  };
  ui.entryError = "";
  ui.pageError = "";
  toast(editing ? "Cambios guardados." : "Horas imputadas.");
  render();
}

function submitThresholds(form) {
  const data = new FormData(form);
  const settings = store.getState().settings;
  store.updateSettings({
    firmName: settings.firmName,
    greenMaxPct: Number(data.get("greenMaxPct")),
    yellowMaxPct: Number(data.get("yellowMaxPct")),
  });
  ui.pageError = "";
  toast("Umbrales actualizados.");
  render();
}

function submitCategories(form) {
  const data = new FormData(form);
  const updates = store.getState().categories.map((category) => {
    const rate = parseMoney(data.get(`rate:${category.id}`));
    if (!Number.isFinite(rate) || rate < 0) throw new Error(`El valor hora de ${category.name} no es válido.`);
    const name = String(data.get(`name:${category.id}`) || "").trim();
    if (!name) throw new Error("Toda categoría necesita un nombre.");
    return { id: category.id, name, rate };
  });
  for (const update of updates) store.saveCategory(update.id, update);
  ui.pageError = "";
  toast("Valores hora guardados.");
  render();
}

function submitPerson(form) {
  const data = new FormData(form);
  store.savePerson({
    id: data.get("id") || undefined,
    name: data.get("name"),
    categoryId: data.get("categoryId"),
    admin: data.get("admin") === "on",
    active: data.get("active") === "on",
  });
  ui.personDraft = null;
  ui.pageError = "";
  toast("Persona guardada.");
  render();
}

function submitClient(form) {
  const data = new FormData(form);
  store.saveClient({ name: data.get("name"), cuit: data.get("cuit"), active: true });
  form.reset();
  ui.pageError = "";
  toast("Cliente agregado.");
  render();
}

function submitBilling(form) {
  const clientId = form.dataset.client;
  const data = new FormData(form);
  const year = ui.billingYear || store.getSession().year;
  const departments = departmentsOf(store.getState());
  const months = [];
  for (let month = 1; month <= 12; month += 1) {
    const amounts = {};
    for (const department of departments) {
      const raw = String(data.get(`m${month}:${department.id}`) ?? "").trim();
      if (!raw) {
        amounts[department.id] = null;
        continue;
      }
      const amount = parseMoney(raw);
      if (!Number.isFinite(amount) || amount < 0) {
        throw new Error(`La facturación de ${department.name} en ${monthName(month)} no es válida.`);
      }
      amounts[department.id] = amount;
    }
    months.push(amounts);
  }
  store.saveClient({
    id: clientId,
    name: data.get("name"),
    cuit: data.get("cuit"),
    active: data.get("active") === "on",
  });
  months.forEach((amounts, index) => store.setDepartmentBilling(clientId, year, index + 1, amounts));
  ui.pageError = "";
  toast("Facturación guardada.");
  render();
}

function submitSector(form) {
  const data = new FormData(form);
  store.saveSector({ name: data.get("name") });
  ui.pageError = "";
  toast("Sector agregado.");
  render();
}

function submitTask(form) {
  const data = new FormData(form);
  const kind = String(data.get("kind"));
  store.saveTask({
    name: data.get("name"),
    kind,
    sectorId: kind === "normal" ? data.get("sectorId") : "s_cod",
  });
  ui.pageError = "";
  toast("Tarea agregada.");
  render();
}

function submitFirm(form) {
  const settings = store.getState().settings;
  store.updateSettings({
    ...settings,
    firmName: new FormData(form).get("firmName"),
  });
  ui.pageError = "";
  toast("Nombre guardado.");
  render();
}

window.addEventListener("hashchange", render);

if (!location.hash) {
  const person = currentPerson(store.getState(), store.getSession());
  location.replace(person?.admin ? "#/tablero" : "#/carga");
} else {
  render();
}
