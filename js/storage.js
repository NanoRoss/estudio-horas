/**
 * Capa de datos de Estudio Horas.
 *
 * Hoy persiste en el almacenamiento del navegador. Las pantallas no leen ni
 * escriben localStorage: pasan por createStore. Un backend futuro puede
 * implementar el mismo contrato (getState, altas, reportes) sin rehacer la UI.
 *
 * Regla de negocio central: el valor hora pertenece a la categoría
 * (Junior, Semi Senior, Senior, Gerente, Socio). La persona solo elige
 * categoría y hereda ese valor. Ningún registro de persona guarda una tarifa.
 *
 * El consumo de un cliente es la suma de horas de tareas facturables
 * multiplicadas por el valor hora vigente de la categoría de quien las hizo.
 * Trabajos especiales, reintegros y tareas no facturables quedan afuera
 * de ese control.
 */

export const DATA_KEY = "estudio-horas.v1";
export const SESSION_KEY = "estudio-horas.sesion.v1";

export const DEPARTMENTS = [
  { id: "s_lab", name: "Laboral", order: 1 },
  { id: "s_imp", name: "Impuestos", order: 2 },
  { id: "s_soc", name: "Sociedades", order: 3 },
  { id: "s_aud", name: "Auditoría", order: 4 },
];

const LEGACY_SECTOR = {
  s_sue: "s_lab",
  s_con: "s_aud",
};

export const TASK_KINDS = {
  normal: {
    label: "Facturable",
    inControl: true,
    needsClient: true,
  },
  no_facturable: {
    label: "No facturable",
    inControl: false,
    needsClient: false,
  },
  trabajos_especiales: {
    label: "Trabajos especiales",
    inControl: false,
    needsClient: true,
  },
  reintegros: {
    label: "Reintegros",
    inControl: false,
    needsClient: true,
  },
};

const PERSON_KEYS = ["id", "name", "categoryId", "admin", "active"];

const DEFAULT_SESSION = {
  personId: "p_mariana",
  year: 2026,
  month: 11,
};

export function memoryBackend(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
}

export function amountOf(minutes, rate) {
  const rateCents = Math.round(Number(rate) * 100);
  const cents = Math.round((Number(minutes) * rateCents) / 60);
  return cents / 100;
}

export function trafficStatus(consumed, billed, settings) {
  if (!(billed > 0)) return consumed > 0 ? "red" : "empty";
  const pct = (consumed / billed) * 100;
  if (pct <= Number(settings.greenMaxPct) + 1e-6) return "green";
  if (pct <= Number(settings.yellowMaxPct) + 1e-6) return "yellow";
  return "red";
}

export function statusMeta(status, billed) {
  if (status === "green") return { label: "Bien", reason: "ok" };
  if (status === "yellow") return { label: "Al límite", reason: "limite" };
  if (status === "red" && !(billed > 0)) {
    return { label: "Exceso", reason: "sin_facturacion" };
  }
  if (status === "red") return { label: "Exceso", reason: "sobre_tope" };
  return { label: "Sin movimiento", reason: "vacio" };
}

function weekdaysOfMonth(year, month) {
  const days = [];
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  for (let day = 1; day <= last; day += 1) {
    const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay();
    if (weekday !== 0 && weekday !== 6) days.push(isoDate(year, month, day));
  }
  return days;
}

function isoDate(year, month, day) {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function hashString(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function placeAllocations(year, month, allocations) {
  const days = weekdaysOfMonth(year, month);
  if (!days.length) throw new Error(`No hay días hábiles en ${year}-${month}`);
  const load = new Map();
  const cursor = new Map();
  const entries = [];
  let sequence = 1;

  for (const alloc of allocations) {
    let remaining = alloc.minutes;
    if (!Number.isInteger(remaining) || remaining <= 0 || remaining % 15 !== 0) {
      throw new Error(`Los minutos de ejemplo tienen que ser múltiplos de 15 (${alloc.personId}).`);
    }
    let noted = false;
    while (remaining > 0) {
      const start = cursor.get(alloc.personId) ?? hashString(alloc.personId) % days.length;
      let date = null;
      let index = start;
      for (let step = 0; step < days.length; step += 1) {
        const candidate = days[index % days.length];
        index += 1;
        const used = load.get(`${alloc.personId}|${candidate}`) || 0;
        if (used + 15 <= 8 * 60) {
          date = candidate;
          break;
        }
      }
      if (!date) {
        throw new Error(`Sin lugar en el mes para ${alloc.personId} (${year}-${month}).`);
      }
      cursor.set(alloc.personId, index);
      const used = load.get(`${alloc.personId}|${date}`) || 0;
      let chunk = Math.min(remaining, 8 * 60 - used, 120);
      chunk -= chunk % 15;
      entries.push({
        id: `e${year}${String(month).padStart(2, "0")}-${String(sequence).padStart(3, "0")}`,
        personId: alloc.personId,
        clientId: alloc.clientId,
        taskId: alloc.taskId,
        date,
        minutes: chunk,
        notes: !noted && alloc.notes ? alloc.notes : "",
      });
      noted = true;
      sequence += 1;
      load.set(`${alloc.personId}|${date}`, used + chunk);
      remaining -= chunk;
    }
  }
  return entries;
}

function novemberAllocations() {
  return [
    { personId: "p_sofia", clientId: "cl_panaderia", taskId: "t_iva", minutes: 300 },
    { personId: "p_nicolas", clientId: "cl_panaderia", taskId: "t_reg", minutes: 180 },
    { personId: "p_carla", clientId: "cl_panaderia", taskId: "t_haberes", minutes: 600 },
    { personId: "p_lucia", clientId: "cl_panaderia", taskId: "t_ganancias", minutes: 375 },

    { personId: "p_diego", clientId: "cl_transportes", taskId: "t_iva", minutes: 720 },
    { personId: "p_lucia", clientId: "cl_transportes", taskId: "t_iibb", minutes: 480 },
    { personId: "p_martin", clientId: "cl_transportes", taskId: "t_reg", minutes: 960 },
    { personId: "p_julian", clientId: "cl_transportes", taskId: "t_haberes", minutes: 480 },
    { personId: "p_andres", clientId: "cl_transportes", taskId: "t_cierre", minutes: 60 },

    { personId: "p_andres", clientId: "cl_clinica", taskId: "t_cierre", minutes: 720 },
    { personId: "p_lucia", clientId: "cl_clinica", taskId: "t_iva", minutes: 840 },
    { personId: "p_diego", clientId: "cl_clinica", taskId: "t_ganancias", minutes: 600 },
    { personId: "p_carla", clientId: "cl_clinica", taskId: "t_haberes", minutes: 600 },
    { personId: "p_martin", clientId: "cl_clinica", taskId: "t_reg", minutes: 480 },
    { personId: "p_sofia", clientId: "cl_clinica", taskId: "t_cargas", minutes: 600 },
    { personId: "p_valentina", clientId: "cl_clinica", taskId: "t_reg", minutes: 360 },
    {
      personId: "p_mariana",
      clientId: "cl_clinica",
      taskId: "t_actas",
      minutes: 60,
      notes: "Revisión del acta de directorio.",
    },

    { personId: "p_diego", clientId: "cl_agro", taskId: "t_iva", minutes: 360 },
    { personId: "p_lucia", clientId: "cl_agro", taskId: "t_cierre", minutes: 240 },
    { personId: "p_carla", clientId: "cl_agro", taskId: "t_haberes", minutes: 480 },
    { personId: "p_nicolas", clientId: "cl_agro", taskId: "t_reg", minutes: 360 },
    {
      personId: "p_andres",
      clientId: "cl_agro",
      taskId: "t_especiales",
      minutes: 960,
      notes: "Due diligence por la compra de un campo. Se factura aparte.",
    },
    { personId: "p_lucia", clientId: "cl_agro", taskId: "t_especiales", minutes: 480 },
    {
      personId: "p_diego",
      clientId: "cl_agro",
      taskId: "t_reintegros",
      minutes: 120,
      notes: "Viáticos a Rosario. Se factura aparte.",
    },

    {
      personId: "p_mariana",
      clientId: "cl_beltran",
      taskId: "t_actas",
      minutes: 240,
      notes: "Asamblea anual.",
    },
    { personId: "p_lucia", clientId: "cl_beltran", taskId: "t_igj", minutes: 360 },
    { personId: "p_julian", clientId: "cl_beltran", taskId: "t_reg", minutes: 240 },

    { personId: "p_martin", clientId: "cl_indu", taskId: "t_haberes", minutes: 480 },
    { personId: "p_carla", clientId: "cl_indu", taskId: "t_cargas", minutes: 360 },
    { personId: "p_sofia", clientId: "cl_indu", taskId: "t_iva", minutes: 480 },
    { personId: "p_valentina", clientId: "cl_indu", taskId: "t_reg", minutes: 360 },

    { personId: "p_andres", clientId: "cl_metal", taskId: "t_eeff", minutes: 600 },
    { personId: "p_diego", clientId: "cl_metal", taskId: "t_reg", minutes: 720 },
    { personId: "p_lucia", clientId: "cl_metal", taskId: "t_cierre", minutes: 480 },
    { personId: "p_martin", clientId: "cl_metal", taskId: "t_iva", minutes: 960 },
    { personId: "p_nicolas", clientId: "cl_metal", taskId: "t_haberes", minutes: 720 },
    { personId: "p_julian", clientId: "cl_metal", taskId: "t_cargas", minutes: 480 },

    { personId: "p_carla", clientId: "cl_farmacia", taskId: "t_haberes", minutes: 480 },
    { personId: "p_sofia", clientId: "cl_farmacia", taskId: "t_iva", minutes: 300 },
    { personId: "p_valentina", clientId: "cl_farmacia", taskId: "t_reg", minutes: 180 },
    { personId: "p_diego", clientId: "cl_farmacia", taskId: "t_cierre", minutes: 60 },

    { personId: "p_diego", clientId: "cl_constructora", taskId: "t_iva", minutes: 720 },
    { personId: "p_martin", clientId: "cl_constructora", taskId: "t_reg", minutes: 720 },
    { personId: "p_nicolas", clientId: "cl_constructora", taskId: "t_haberes", minutes: 720 },

    { personId: "p_julian", clientId: "cl_andina", taskId: "t_iva", minutes: 360 },
    { personId: "p_martin", clientId: "cl_andina", taskId: "t_reg", minutes: 240 },

    { personId: "p_sofia", clientId: null, taskId: "t_admin", minutes: 180 },
    { personId: "p_martin", clientId: null, taskId: "t_reunion", minutes: 120 },
    { personId: "p_valentina", clientId: null, taskId: "t_capa", minutes: 90 },
    { personId: "p_nicolas", clientId: null, taskId: "t_admin", minutes: 120 },
  ];
}

function decemberAllocations() {
  return [
    { personId: "p_andres", clientId: "cl_clinica", taskId: "t_cierre", minutes: 240 },
    { personId: "p_lucia", clientId: "cl_clinica", taskId: "t_iva", minutes: 360 },
    { personId: "p_carla", clientId: "cl_clinica", taskId: "t_haberes", minutes: 240 },
    { personId: "p_martin", clientId: "cl_indu", taskId: "t_haberes", minutes: 360 },
    { personId: "p_sofia", clientId: "cl_indu", taskId: "t_iva", minutes: 240 },
    { personId: "p_diego", clientId: "cl_transportes", taskId: "t_iva", minutes: 480 },
    { personId: "p_carla", clientId: "cl_panaderia", taskId: "t_haberes", minutes: 240 },
    { personId: "p_sofia", clientId: "cl_panaderia", taskId: "t_iva", minutes: 120 },
    { personId: "p_julian", clientId: "cl_andina", taskId: "t_iva", minutes: 120 },
    {
      personId: "p_mariana",
      clientId: "cl_beltran",
      taskId: "t_actas",
      minutes: 120,
      notes: "Seguimiento de la asamblea.",
    },
    { personId: "p_martin", clientId: null, taskId: "t_reunion", minutes: 60 },
  ];
}

const BILLING_NOVEMBER = {
  cl_panaderia: { s_lab: 400000, s_imp: 420000, s_soc: 40000, s_aud: 40000 },
  cl_transportes: { s_lab: 200000, s_imp: 850000, s_aud: 450000 },
  cl_clinica: { s_lab: 500000, s_imp: 900000, s_soc: 100000, s_aud: 700000 },
  cl_agro: { s_lab: 450000, s_imp: 550000, s_soc: 530000, s_aud: 270000 },
  cl_beltran: { s_soc: 620000, s_aud: 80000 },
  cl_indu: { s_lab: 250000, s_imp: 100000, s_aud: 70000 },
  cl_metal: { s_lab: 600000, s_imp: 420000, s_soc: 480000, s_aud: 2000000 },
  cl_farmacia: { s_lab: 220000, s_imp: 90000, s_aud: 90000 },
  cl_constructora: { s_lab: 200000, s_imp: 480000, s_aud: 280000 },
};

function billingRows(year, month, byClient) {
  const rows = [];
  for (const [clientId, amounts] of Object.entries(byClient)) {
    for (const [sectorId, amount] of Object.entries(amounts)) {
      if (amount > 0) rows.push({ clientId, year, month, sectorId, amount });
    }
  }
  return rows;
}

export function splitLegacyBilling(amount) {
  const cents = Math.round(Number(amount) * 100);
  const base = Math.floor(cents / DEPARTMENTS.length);
  return DEPARTMENTS.map((_, index) => {
    if (index < DEPARTMENTS.length - 1) return base / 100;
    return (cents - base * (DEPARTMENTS.length - 1)) / 100;
  });
}

export function exampleDataset() {
  const categories = [
    { id: "c_junior", name: "Junior", rate: 15000, order: 1, locked: true },
    { id: "c_semi", name: "Semi Senior", rate: 25000, order: 2, locked: true },
    { id: "c_senior", name: "Senior", rate: 40000, order: 3, locked: true },
    { id: "c_gerente", name: "Gerente", rate: 60000, order: 4, locked: true },
    { id: "c_socio", name: "Socio", rate: 90000, order: 5, locked: true },
  ];
  const people = [
    { id: "p_mariana", name: "Mariana López", categoryId: "c_socio", admin: true, active: true },
    { id: "p_andres", name: "Andrés Pellegrini", categoryId: "c_gerente", admin: true, active: true },
    { id: "p_lucia", name: "Lucía Fernández", categoryId: "c_senior", admin: false, active: true },
    { id: "p_diego", name: "Diego Álvarez", categoryId: "c_senior", admin: false, active: true },
    { id: "p_carla", name: "Carla Benítez", categoryId: "c_semi", admin: false, active: true },
    { id: "p_martin", name: "Martín Ruiz", categoryId: "c_semi", admin: false, active: true },
    { id: "p_sofia", name: "Sofía Herrera", categoryId: "c_junior", admin: false, active: true },
    { id: "p_nicolas", name: "Nicolás Gómez", categoryId: "c_junior", admin: false, active: true },
    { id: "p_valentina", name: "Valentina Acosta", categoryId: "c_junior", admin: false, active: true },
    { id: "p_julian", name: "Julián Pereyra", categoryId: "c_junior", admin: false, active: true },
  ];
  const clients = [
    { id: "cl_panaderia", name: "Panadería Don Francisco SRL", cuit: "30-71234567-8", active: true },
    { id: "cl_transportes", name: "Transportes del Litoral SA", cuit: "30-70998811-3", active: true },
    { id: "cl_clinica", name: "Clínica Santa Lucía SA", cuit: "30-65443322-9", active: true },
    { id: "cl_agro", name: "Agropecuaria Los Álamos SA", cuit: "30-70112233-4", active: true },
    { id: "cl_beltran", name: "Estudio Jurídico Beltrán", cuit: "30-62334455-1", active: true },
    { id: "cl_indu", name: "Indumentaria Norte SRL", cuit: "30-71889900-6", active: true },
    { id: "cl_metal", name: "Metalúrgica Quilmes SA", cuit: "30-68776655-2", active: true },
    { id: "cl_farmacia", name: "Farmacia del Centro SRL", cuit: "30-71445566-7", active: true },
    { id: "cl_constructora", name: "Constructora Pampeana SRL", cuit: "30-70667788-5", active: true },
    { id: "cl_andina", name: "Distribuidora Andina SA", cuit: "30-69887766-4", active: true },
  ];
  const sectors = [
    { id: "s_lab", name: "Laboral", order: 1, department: true, system: false },
    { id: "s_imp", name: "Impuestos", order: 2, department: true, system: false },
    { id: "s_soc", name: "Sociedades", order: 3, department: true, system: false },
    { id: "s_aud", name: "Auditoría", order: 4, department: true, system: false },
    { id: "s_cod", name: "Códigos especiales", order: 5, department: false, system: true },
  ];
  const tasks = [
    { id: "t_haberes", name: "Liquidación de haberes", sectorId: "s_lab", kind: "normal", system: false },
    { id: "t_cargas", name: "Cargas sociales", sectorId: "s_lab", kind: "normal", system: false },
    { id: "t_iva", name: "Liquidación de IVA", sectorId: "s_imp", kind: "normal", system: false },
    { id: "t_iibb", name: "Ingresos brutos", sectorId: "s_imp", kind: "normal", system: false },
    { id: "t_ganancias", name: "Ganancias y bienes personales", sectorId: "s_imp", kind: "normal", system: false },
    { id: "t_actas", name: "Actas y libros societarios", sectorId: "s_soc", kind: "normal", system: false },
    { id: "t_igj", name: "Inscripciones y trámites", sectorId: "s_soc", kind: "normal", system: false },
    { id: "t_reg", name: "Registraciones y conciliaciones", sectorId: "s_aud", kind: "normal", system: false },
    { id: "t_eeff", name: "Estados contables", sectorId: "s_aud", kind: "normal", system: false },
    { id: "t_cierre", name: "Cierre mensual", sectorId: "s_aud", kind: "normal", system: false },
    { id: "t_admin", name: "Tareas administrativas", sectorId: "s_cod", kind: "no_facturable", system: true },
    { id: "t_reunion", name: "Reuniones internas", sectorId: "s_cod", kind: "no_facturable", system: true },
    { id: "t_capa", name: "Capacitación", sectorId: "s_cod", kind: "no_facturable", system: true },
    { id: "t_especiales", name: "Trabajos especiales", sectorId: "s_cod", kind: "trabajos_especiales", system: true },
    { id: "t_reintegros", name: "Reintegros", sectorId: "s_cod", kind: "reintegros", system: true },
  ];

  return {
    version: 1,
    meta: {
      origin: "example",
      description:
        "Juego de datos de ejemplo. Personas, clientes, facturación y horas son ficticios.",
      updatedAt: "2026-12-08T12:00:00.000Z",
    },
    settings: {
      firmName: "Rossi & Asociados",
      greenMaxPct: 90,
      yellowMaxPct: 100,
    },
    categories,
    people,
    clients,
    sectors,
    tasks,
    billing: [
      ...billingRows(2026, 11, BILLING_NOVEMBER),
      ...billingRows(2026, 12, BILLING_NOVEMBER),
    ],
    entries: [
      ...placeAllocations(2026, 11, novemberAllocations()),
      ...placeAllocations(2026, 12, decemberAllocations()),
    ],
  };
}

function clone(value) {
  return structuredClone(value);
}

function assertPeopleHaveNoRate(people) {
  for (const person of people) {
    for (const key of Object.keys(person)) {
      if (!PERSON_KEYS.includes(key)) {
        throw new Error("La persona no puede tener valor hora propio.");
      }
    }
  }
}

function uid(prefix) {
  if (typeof crypto !== "undefined" && crypto.randomUUID) return `${prefix}${crypto.randomUUID()}`;
  return `${prefix}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

function requireText(value, message) {
  const text = String(value ?? "").trim();
  if (!text) throw new Error(message);
  return text;
}

function parseRate(value) {
  const rate = typeof value === "number" ? value : Number(String(value).trim().replace(",", "."));
  if (!Number.isFinite(rate) || rate < 0) {
    throw new Error("El valor hora tiene que ser un número mayor o igual a cero.");
  }
  return Math.round(rate * 100) / 100;
}

function normalizeCategory(input, index) {
  return {
    id: requireText(input.id, "Falta el identificador de una categoría."),
    name: requireText(input.name, "Toda categoría necesita un nombre."),
    rate: parseRate(input.rate),
    order: Number.isFinite(Number(input.order)) ? Number(input.order) : index + 1,
    locked: Boolean(input.locked),
  };
}

function normalizePerson(input) {
  const person = {
    id: requireText(input.id, "Falta el identificador de una persona."),
    name: requireText(input.name, "Toda persona necesita un nombre."),
    categoryId: requireText(input.categoryId, "Toda persona tiene que tener una categoría."),
    admin: Boolean(input.admin),
    active: input.active !== false,
  };
  return person;
}

function normalizeClient(input) {
  return {
    id: requireText(input.id, "Falta el identificador de un cliente."),
    name: requireText(input.name, "Todo cliente necesita un nombre."),
    cuit: String(input.cuit ?? "").trim(),
    active: input.active !== false,
  };
}

function canonicalSectors(inputSectors) {
  const byId = new Map((inputSectors || []).map((sector) => [sector.id, sector]));
  const departments = DEPARTMENTS.map((department) => ({
    id: department.id,
    name: String(byId.get(department.id)?.name || department.name).trim() || department.name,
    order: department.order,
    department: true,
    system: false,
  }));
  return [
    ...departments,
    {
      id: "s_cod",
      name: String(byId.get("s_cod")?.name || "Códigos especiales").trim() || "Códigos especiales",
      order: 5,
      department: false,
      system: true,
    },
  ];
}

function remapTaskSector(task) {
  if (task.kind !== "normal") return "s_cod";
  const sectorId = LEGACY_SECTOR[task.sectorId] || task.sectorId;
  if (DEPARTMENTS.some((department) => department.id === sectorId)) return sectorId;
  return "s_aud";
}

function normalizeTask(input) {
  const kind = String(input.kind || "");
  if (!TASK_KINDS[kind]) throw new Error("Hay una tarea con un tipo desconocido.");
  return {
    id: requireText(input.id, "Falta el identificador de una tarea."),
    name: requireText(input.name, "Toda tarea necesita un nombre."),
    sectorId: input.sectorId ? String(input.sectorId) : null,
    kind,
    system: Boolean(input.system),
  };
}

function normalizeEntry(input) {
  const minutes = Number(input.minutes);
  if (!Number.isInteger(minutes) || minutes <= 0 || minutes % 15 !== 0) {
    throw new Error("Las horas se cargan de a 15 minutos.");
  }
  if (minutes > 12 * 60) throw new Error("Una imputación no puede superar las 12 horas.");
  const date = String(input.date || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("La fecha de una imputación no es válida.");
  return {
    id: requireText(input.id, "Falta el identificador de una imputación."),
    personId: requireText(input.personId, "Toda imputación tiene una persona."),
    clientId: input.clientId ? String(input.clientId) : null,
    taskId: requireText(input.taskId, "Toda imputación tiene una tarea."),
    date,
    minutes,
    notes: String(input.notes ?? "").trim().slice(0, 280),
  };
}

function normalizeBilling(input) {
  const month = Number(input.month);
  const year = Number(input.year);
  const amount = Number(input.amount);
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new Error("Hay una facturación con un mes inválido.");
  }
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("La facturación tiene que ser un importe mayor o igual a cero.");
  }
  return {
    clientId: requireText(input.clientId, "Hay una facturación sin cliente."),
    year,
    month,
    sectorId: input.sectorId ? String(input.sectorId) : null,
    amount: Math.round(amount * 100) / 100,
  };
}

function migrateBilling(rows) {
  const departmental = [];
  const legacy = [];
  for (const row of rows) {
    const mapped = row.sectorId ? LEGACY_SECTOR[row.sectorId] || row.sectorId : null;
    if (mapped && DEPARTMENTS.some((department) => department.id === mapped)) {
      departmental.push({ ...row, sectorId: mapped });
    } else {
      legacy.push(row);
    }
  }
  const covered = new Set(departmental.map((row) => `${row.clientId}|${row.year}|${row.month}`));
  for (const row of legacy) {
    const key = `${row.clientId}|${row.year}|${row.month}`;
    if (covered.has(key)) continue;
    splitLegacyBilling(row.amount).forEach((amount, index) => {
      if (amount > 0) {
        departmental.push({
          clientId: row.clientId,
          year: row.year,
          month: row.month,
          sectorId: DEPARTMENTS[index].id,
          amount,
        });
      }
    });
    covered.add(key);
  }
  const merged = new Map();
  for (const row of departmental) {
    const key = `${row.clientId}|${row.year}|${row.month}|${row.sectorId}`;
    const current = merged.get(key);
    if (current) current.amount = Math.round((current.amount + row.amount) * 100) / 100;
    else merged.set(key, { ...row });
  }
  return [...merged.values()].filter((row) => row.amount > 0);
}

export function normalizeDataset(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("El archivo no tiene un formato reconocible.");
  }
  if (input.version !== 1) throw new Error("La versión de los datos no es compatible con este prototipo.");

  const categories = (input.categories || []).map(normalizeCategory);
  const people = (input.people || []).map(normalizePerson);
  assertPeopleHaveNoRate(people);
  const categoryIds = new Set(categories.map((category) => category.id));
  for (const person of people) {
    if (!categoryIds.has(person.categoryId)) {
      throw new Error(`${person.name} tiene una categoría que no existe.`);
    }
  }

  const clients = (input.clients || []).map(normalizeClient);
  const sectors = canonicalSectors(input.sectors);
  const tasks = (input.tasks || []).map(normalizeTask).map((task) => ({
    ...task,
    sectorId: remapTaskSector(task),
  }));
  const clientIds = new Set(clients.map((client) => client.id));
  const sectorIds = new Set(sectors.map((sector) => sector.id));
  const taskIds = new Set(tasks.map((task) => task.id));
  const peopleIds = new Set(people.map((person) => person.id));

  for (const task of tasks) {
    if (task.sectorId && !sectorIds.has(task.sectorId)) {
      throw new Error(`La tarea ${task.name} apunta a un sector inexistente.`);
    }
    if (task.kind === "normal" && !task.sectorId) {
      throw new Error(`La tarea facturable ${task.name} tiene que pertenecer a un sector.`);
    }
  }
  for (const kind of ["no_facturable", "trabajos_especiales", "reintegros"]) {
    if (!tasks.some((task) => task.kind === kind)) {
      throw new Error("Tienen que existir los códigos No facturable, Trabajos especiales y Reintegros.");
    }
  }

  const entries = (input.entries || []).map(normalizeEntry);
  for (const entry of entries) {
    if (!peopleIds.has(entry.personId)) throw new Error("Hay horas de una persona que no existe.");
    const task = tasks.find((item) => item.id === entry.taskId);
    if (!task) throw new Error("Hay horas imputadas a una tarea que no existe.");
    const kind = TASK_KINDS[task.kind];
    if (kind.needsClient && !entry.clientId) {
      throw new Error("Esa tarea se imputa a un cliente.");
    }
    if (!kind.needsClient && entry.clientId) {
      throw new Error("Las tareas no facturables no llevan cliente.");
    }
    if (entry.clientId && !clientIds.has(entry.clientId)) {
      throw new Error("Hay horas de un cliente que no existe.");
    }
  }

  const billing = migrateBilling((input.billing || []).map(normalizeBilling).filter((row) => row.amount > 0));
  for (const row of billing) {
    if (!clientIds.has(row.clientId)) throw new Error("Hay facturación de un cliente que no existe.");
  }

  const settingsInput = input.settings || {};
  const greenMaxPct = Number(settingsInput.greenMaxPct ?? 90);
  const yellowMaxPct = Number(settingsInput.yellowMaxPct ?? 100);
  if (!Number.isFinite(greenMaxPct) || !Number.isFinite(yellowMaxPct) || greenMaxPct < 0 || yellowMaxPct <= greenMaxPct) {
    throw new Error("El umbral verde tiene que ser menor que el amarillo.");
  }

  const origin = ["example", "edited", "imported"].includes(input.meta?.origin)
    ? input.meta.origin
    : "imported";

  const dataset = {
    version: 1,
    meta: {
      origin,
      description: String(
        input.meta?.description ||
          "Datos locales de este navegador.",
      ),
      updatedAt: String(input.meta?.updatedAt || new Date().toISOString()),
    },
    settings: {
      firmName: requireText(settingsInput.firmName || "Estudio contable", "El estudio necesita un nombre."),
      greenMaxPct,
      yellowMaxPct,
    },
    categories,
    people,
    clients,
    sectors,
    tasks,
    billing,
    entries,
  };
  assertPeopleHaveNoRate(dataset.people);
  return dataset;
}

function indexBy(list) {
  return new Map(list.map((item) => [item.id, item]));
}

function entryValuation(entry, people, categories, tasks, sectors) {
  const person = people.get(entry.personId);
  const category = person ? categories.get(person.categoryId) : null;
  const task = tasks.get(entry.taskId);
  const sector = task?.sectorId ? sectors.get(task.sectorId) : null;
  const rate = category ? category.rate : 0;
  return {
    ...entry,
    personName: person?.name || "Persona dada de baja",
    categoryId: category?.id || "",
    categoryName: category?.name || "Sin categoría",
    categoryOrder: category?.order || 0,
    rate,
    taskName: task?.name || "Tarea",
    sectorId: sector?.department ? sector.id : "",
    sectorName: sector?.department ? sector.name : "",
    sectorOrder: sector?.department ? sector.order : 0,
    kind: task?.kind || "normal",
    inControl: task ? TASK_KINDS[task.kind].inControl : false,
    hours: entry.minutes / 60,
    amount: amountOf(entry.minutes, rate),
  };
}

function groupByCategory(rows) {
  const groups = new Map();
  for (const row of rows) {
    const current = groups.get(row.categoryId) || {
      categoryId: row.categoryId,
      name: row.categoryName,
      order: row.categoryOrder,
      rate: row.rate,
      minutes: 0,
      amount: 0,
      people: new Map(),
    };
    current.minutes += row.minutes;
    current.amount += row.amount;
    const person = current.people.get(row.personId) || {
      personId: row.personId,
      name: row.personName,
      minutes: 0,
      amount: 0,
    };
    person.minutes += row.minutes;
    person.amount += row.amount;
    current.people.set(row.personId, person);
    groups.set(row.categoryId, current);
  }
  return [...groups.values()]
    .map((group) => ({
      ...group,
      hours: group.minutes / 60,
      people: [...group.people.values()].sort((a, b) => a.name.localeCompare(b.name, "es")),
    }))
    .sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "es"));
}

function sumAmount(rows) {
  return rows.reduce((total, row) => total + row.amount, 0);
}

function sumMinutes(rows) {
  return rows.reduce((total, row) => total + row.minutes, 0);
}

function billedAmount(state, clientId, year, month, sectorId) {
  return state.billing
    .filter((item) => item.clientId === clientId && item.year === year && item.month === month && (!sectorId || item.sectorId === sectorId))
    .reduce((total, item) => total + item.amount, 0);
}

function monthEntries(state, year, month) {
  const prefix = `${year}-${String(month).padStart(2, "0")}`;
  return state.entries.filter((entry) => entry.date.startsWith(prefix));
}

export function buildClientReport(state, clientId, year, month) {
  const client = state.clients.find((item) => item.id === clientId);
  if (!client) throw new Error("No se encontró el cliente.");
  const people = indexBy(state.people);
  const categories = indexBy(state.categories);
  const tasks = indexBy(state.tasks);
  const sectors = indexBy(state.sectors);
  const valued = monthEntries(state, year, month)
    .filter((entry) => entry.clientId === clientId)
    .map((entry) => entryValuation(entry, people, categories, tasks, sectors));

  const inControl = valued.filter((row) => row.inControl);
  const especiales = valued.filter((row) => row.kind === "trabajos_especiales");
  const reintegros = valued.filter((row) => row.kind === "reintegros");
  const byDepartment = DEPARTMENTS.map((department) => {
    const sector = state.sectors.find((item) => item.id === department.id);
    const rows = inControl.filter((row) => row.sectorId === department.id);
    const billed = billedAmount(state, clientId, year, month, department.id);
    const consumed = sumAmount(rows);
    const minutes = sumMinutes(rows);
    const hasBilling = billed > 0;
    const status = trafficStatus(consumed, hasBilling ? billed : 0, state.settings);
    const meta = statusMeta(status, hasBilling ? billed : 0);
    return {
      sectorId: department.id,
      name: sector?.name || department.name,
      order: department.order,
      billed: hasBilling ? billed : 0,
      hasBilling,
      minutes,
      hours: minutes / 60,
      consumed,
      difference: hasBilling ? billed - consumed : null,
      pct: hasBilling ? (consumed / billed) * 100 : null,
      status,
      statusLabel: meta.label,
      statusReason: meta.reason,
      byCategory: groupByCategory(rows),
    };
  });
  const consumed = sumAmount(inControl);
  const billed = byDepartment.reduce((total, department) => total + department.billed, 0);
  const billingLoaded = byDepartment.some((department) => department.hasBilling);
  const status = trafficStatus(consumed, billingLoaded ? billed : 0, state.settings);
  const meta = statusMeta(status, billingLoaded ? billed : 0);
  const excludedAmount = sumAmount(especiales) + sumAmount(reintegros);
  const consumedIfIncluded = consumed + excludedAmount;

  return {
    client,
    year,
    month,
    billed: billingLoaded ? billed : 0,
    hasBilling: billingLoaded,
    consumed,
    difference: billingLoaded ? billed - consumed : null,
    pct: billingLoaded && billed > 0 ? (consumed / billed) * 100 : null,
    status,
    statusLabel: meta.label,
    statusReason: meta.reason,
    byDepartment,
    byCategory: groupByCategory(inControl),
    controlMinutes: sumMinutes(inControl),
    rows: inControl.sort(compareRows),
    excluded: {
      trabajos_especiales: summarizeExcluded(especiales),
      reintegros: summarizeExcluded(reintegros),
    },
    excludedAmount,
    consumedIfIncluded,
    pctIfIncluded: billingLoaded && billed > 0 ? (consumedIfIncluded / billed) * 100 : null,
    statusIfIncluded: trafficStatus(consumedIfIncluded, billingLoaded ? billed : 0, state.settings),
  };
}

function summarizeExcluded(rows) {
  return {
    minutes: sumMinutes(rows),
    hours: sumMinutes(rows) / 60,
    amount: sumAmount(rows),
    byCategory: groupByCategory(rows),
    rows: [...rows].sort(compareRows),
  };
}

function compareRows(a, b) {
  return a.date.localeCompare(b.date) || a.personName.localeCompare(b.personName, "es") || a.taskName.localeCompare(b.taskName, "es");
}

export function buildDashboard(state, year, month) {
  const rows = state.clients
    .filter((client) => client.active)
    .map((client) => buildClientReport(state, client.id, year, month))
    .filter((report) => report.hasBilling || report.consumed > 0 || report.excludedAmount > 0);

  const counts = { green: 0, yellow: 0, red: 0, empty: 0 };
  for (const row of rows) counts[row.status] += 1;

  const people = indexBy(state.people);
  const categories = indexBy(state.categories);
  const tasks = indexBy(state.tasks);
  const sectors = indexBy(state.sectors);
  const valued = monthEntries(state, year, month).map((entry) =>
    entryValuation(entry, people, categories, tasks, sectors),
  );
  const nonBillable = valued.filter((row) => row.kind === "no_facturable");

  return {
    year,
    month,
    thresholds: {
      greenMaxPct: state.settings.greenMaxPct,
      yellowMaxPct: state.settings.yellowMaxPct,
    },
    rows: rows.sort((a, b) => a.client.name.localeCompare(b.client.name, "es")),
    counts,
    totals: {
      billed: rows.reduce((total, row) => total + (row.hasBilling ? row.billed : 0), 0),
      consumed: rows.reduce((total, row) => total + row.consumed, 0),
      difference: rows.reduce((total, row) => total + (row.hasBilling ? row.billed - row.consumed : 0), 0),
    },
    nonBillableMinutes: sumMinutes(nonBillable),
  };
}

export function createStore(backend) {
  if (!backend) throw new Error("Falta el almacenamiento.");
  let memory = readData();
  let session = readSession();

  function readData() {
    const raw = backend.getItem(DATA_KEY);
    if (!raw) return exampleDataset();
    try {
      return normalizeDataset(JSON.parse(raw));
    } catch {
      return exampleDataset();
    }
  }

  function readSession() {
    const raw = backend.getItem(SESSION_KEY);
    let parsed = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    return sanitizeSession(parsed);
  }

  function sanitizeSession(input) {
    const people = memory.people.filter((person) => person.active);
    const fallback = people.find((person) => person.admin) || people[0] || memory.people[0];
    const requested = input?.personId;
    const person = people.find((item) => item.id === requested) || fallback;
    const year = Number(input?.year);
    const month = Number(input?.month);
    return {
      personId: person ? person.id : DEFAULT_SESSION.personId,
      year: Number.isInteger(year) ? year : DEFAULT_SESSION.year,
      month: Number.isInteger(month) && month >= 1 && month <= 12 ? month : DEFAULT_SESSION.month,
    };
  }

  function persistData(origin) {
    if (origin) memory.meta.origin = origin;
    else if (memory.meta.origin === "example") memory.meta.origin = "edited";
    memory.meta.updatedAt = new Date().toISOString();
    if (memory.meta.origin !== "example") {
      memory.meta.description = "Datos locales de este navegador.";
    }
    assertPeopleHaveNoRate(memory.people);
    backend.setItem(DATA_KEY, JSON.stringify(memory));
  }

  function persistSession() {
    session = sanitizeSession(session);
    backend.setItem(SESSION_KEY, JSON.stringify(session));
  }

  function categoryById(id) {
    const category = memory.categories.find((item) => item.id === id);
    if (!category) throw new Error("No se encontró la categoría.");
    return category;
  }

  function personById(id) {
    const person = memory.people.find((item) => item.id === id);
    if (!person) throw new Error("No se encontró la persona.");
    return person;
  }

  if (!backend.getItem(DATA_KEY)) persistData("example");
  persistSession();

  return {
    getState() {
      return clone(memory);
    },
    getSession() {
      return clone(session);
    },
    setSession(partial) {
      session = sanitizeSession({ ...session, ...partial });
      persistSession();
      return clone(session);
    },
    saveCategory(id, input) {
      const category = categoryById(id);
      category.name = requireText(input.name, "La categoría necesita un nombre.");
      category.rate = parseRate(input.rate);
      persistData();
    },
    savePerson(input) {
      const name = requireText(input.name, "El nombre es obligatorio.");
      categoryById(input.categoryId);
      if (input.id) {
        const person = personById(input.id);
        person.name = name;
        person.categoryId = input.categoryId;
        person.admin = Boolean(input.admin);
        person.active = input.active !== false;
      } else {
        memory.people.push({
          id: uid("p_"),
          name,
          categoryId: input.categoryId,
          admin: Boolean(input.admin),
          active: input.active !== false,
        });
      }
      assertPeopleHaveNoRate(memory.people);
      persistData();
      session = sanitizeSession(session);
      persistSession();
    },
    deletePerson(id) {
      if (memory.entries.some((entry) => entry.personId === id)) {
        throw new Error("Tiene horas cargadas. Desactivá a la persona para que no aparezca en el selector.");
      }
      memory.people = memory.people.filter((person) => person.id !== id);
      persistData();
    },
    saveClient(input) {
      const name = requireText(input.name, "El nombre del cliente es obligatorio.");
      const cuit = String(input.cuit ?? "").trim();
      if (input.id) {
        const client = memory.clients.find((item) => item.id === input.id);
        if (!client) throw new Error("No se encontró el cliente.");
        client.name = name;
        client.cuit = cuit;
        client.active = input.active !== false;
      } else {
        memory.clients.push({
          id: uid("cl_"),
          name,
          cuit,
          active: input.active !== false,
        });
      }
      persistData();
    },
    deleteClient(id) {
      const used = memory.entries.some((entry) => entry.clientId === id) || memory.billing.some((row) => row.clientId === id);
      if (used) throw new Error("El cliente tiene horas o facturación. Desactivalo si ya no se usa.");
      memory.clients = memory.clients.filter((client) => client.id !== id);
      persistData();
    },
    setDepartmentBilling(clientId, year, month, amounts) {
      if (!memory.clients.some((client) => client.id === clientId)) {
        throw new Error("No se encontró el cliente.");
      }
      const yearNum = Number(year);
      const monthNum = Number(month);
      if (!Number.isInteger(yearNum) || !Number.isInteger(monthNum) || monthNum < 1 || monthNum > 12) {
        throw new Error("El mes de facturación no es válido.");
      }
      const next = [];
      for (const department of DEPARTMENTS) {
        const raw = amounts?.[department.id];
        if (raw === null || raw === undefined || raw === "") continue;
        const row = normalizeBilling({
          clientId,
          year: yearNum,
          month: monthNum,
          sectorId: department.id,
          amount: raw,
        });
        if (row.amount > 0) next.push(row);
      }
      memory.billing = memory.billing.filter(
        (row) => !(row.clientId === clientId && row.year === yearNum && row.month === monthNum),
      );
      memory.billing.push(...next);
      persistData();
    },
    saveSector(input) {
      const name = requireText(input.name, "El departamento necesita un nombre.");
      const sector = memory.sectors.find((item) => item.id === input.id);
      if (!sector?.department) {
        throw new Error("Los departamentos del estudio son cuatro y no se agregan otros.");
      }
      sector.name = name;
      persistData();
    },
    deleteSector(id) {
      const sector = memory.sectors.find((item) => item.id === id);
      if (!sector) return;
      if (sector.department || sector.system) {
        throw new Error("Ese departamento forma parte del estudio y no se elimina.");
      }
      memory.sectors = memory.sectors.filter((item) => item.id !== id);
      persistData();
    },
    saveTask(input) {
      const name = requireText(input.name, "La tarea necesita un nombre.");
      const kind = String(input.kind || "normal");
      if (!TASK_KINDS[kind]) throw new Error("Elegí un tipo de tarea válido.");
      const sectorId = kind === "normal" ? requireText(input.sectorId, "Elegí el departamento.") : "s_cod";
      const sector = memory.sectors.find((item) => item.id === sectorId);
      if (!sector) throw new Error("No se encontró el departamento.");
      if (kind === "normal" && !sector.department) {
        throw new Error("La tarea facturable tiene que pertenecer a un departamento.");
      }
      if (input.id) {
        const task = memory.tasks.find((item) => item.id === input.id);
        if (!task) throw new Error("No se encontró la tarea.");
        if (task.system && task.kind !== kind) {
          throw new Error("No se puede cambiar el tipo de un código especial.");
        }
        task.name = name;
        if (!task.system) {
          task.kind = kind;
          task.sectorId = sectorId;
        }
      } else {
        memory.tasks.push({
          id: uid("t_"),
          name,
          sectorId,
          kind,
          system: false,
        });
      }
      persistData();
    },
    deleteTask(id) {
      const task = memory.tasks.find((item) => item.id === id);
      if (!task) return;
      if (task.system) throw new Error("Ese código forma parte del control y no se borra.");
      if (memory.entries.some((entry) => entry.taskId === id)) {
        throw new Error("Hay horas imputadas a esta tarea.");
      }
      if (!memory.tasks.some((item) => item.id !== id && item.kind === task.kind && TASK_KINDS[task.kind] && !TASK_KINDS[task.kind].inControl)) {
        const remaining = memory.tasks.filter((item) => item.id !== id && item.kind === task.kind);
        if (task.kind !== "normal" && remaining.length === 0) {
          throw new Error("Tiene que quedar al menos una tarea de ese código.");
        }
      }
      memory.tasks = memory.tasks.filter((item) => item.id !== id);
      persistData();
    },
    saveEntry(input, actorId) {
      const actor = personById(actorId);
      if (!actor.active) throw new Error("La persona que carga está inactiva.");
      const person = personById(input.personId);
      if (!person.active) throw new Error("No se pueden cargar horas a una persona inactiva.");
      if (!actor.admin && actor.id !== person.id) {
        throw new Error("Solo podés cargar tus propias horas.");
      }
      const task = memory.tasks.find((item) => item.id === input.taskId);
      if (!task) throw new Error("Elegí una tarea.");
      const kind = TASK_KINDS[task.kind];
      let clientId = input.clientId || null;
      if (!kind.needsClient && clientId) {
        throw new Error("Las tareas no facturables no llevan cliente.");
      }
      if (!kind.needsClient) clientId = null;
      if (kind.needsClient && !clientId) throw new Error("Elegí el cliente.");
      if (clientId && !memory.clients.some((client) => client.id === clientId && client.active)) {
        throw new Error("Elegí un cliente activo.");
      }
      const entry = normalizeEntry({
        id: input.id || uid("e_"),
        personId: person.id,
        clientId,
        taskId: task.id,
        date: input.date,
        minutes: Number(input.minutes),
        notes: input.notes,
      });
      if (input.id) {
        const index = memory.entries.findIndex((item) => item.id === input.id);
        if (index < 0) throw new Error("No se encontró la imputación.");
        const previous = memory.entries[index];
        if (!actor.admin && previous.personId !== actor.id) {
          throw new Error("Solo podés modificar tus propias horas.");
        }
        memory.entries[index] = entry;
      } else {
        memory.entries.push(entry);
      }
      persistData();
      return clone(entry);
    },
    deleteEntry(id, actorId) {
      const actor = personById(actorId);
      const entry = memory.entries.find((item) => item.id === id);
      if (!entry) return;
      if (!actor.admin && entry.personId !== actor.id) {
        throw new Error("Solo podés borrar tus propias horas.");
      }
      memory.entries = memory.entries.filter((item) => item.id !== id);
      persistData();
    },
    updateSettings(partial) {
      const next = {
        ...memory.settings,
        ...partial,
      };
      const greenMaxPct = Number(next.greenMaxPct);
      const yellowMaxPct = Number(next.yellowMaxPct);
      if (!Number.isFinite(greenMaxPct) || greenMaxPct < 0) {
        throw new Error("El umbral verde no es válido.");
      }
      if (!Number.isFinite(yellowMaxPct) || yellowMaxPct <= greenMaxPct) {
        throw new Error("El umbral amarillo tiene que ser mayor que el verde.");
      }
      memory.settings.firmName = requireText(next.firmName, "El estudio necesita un nombre.");
      memory.settings.greenMaxPct = greenMaxPct;
      memory.settings.yellowMaxPct = yellowMaxPct;
      persistData();
    },
    exportData() {
      return clone(memory);
    },
    importData(input) {
      memory = normalizeDataset(input);
      memory.meta.origin = input?.meta?.origin === "example" ? "example" : "imported";
      if (memory.meta.origin !== "example") {
        memory.meta.description = "Datos importados en este navegador.";
      }
      assertPeopleHaveNoRate(memory.people);
      backend.setItem(DATA_KEY, JSON.stringify(memory));
      session = sanitizeSession(session);
      persistSession();
    },
    resetExample() {
      memory = exampleDataset();
      persistData("example");
      session = { ...DEFAULT_SESSION };
      persistSession();
    },
  };
}
