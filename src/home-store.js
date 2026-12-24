import { todayKey } from "./data.js";
import { copyIsOld, keepCopy, readCopy } from "./native.js";
import { calendarDay, nextDueDay } from "./schedule.js";
import { allowedFields, validTimestamp } from "./schema.js";

const dbName = "terrasense-household-v1";
const units = new Set(["ширхэг", "мл", "л", "г", "кг"]);
const levels = new Set(["low", "medium", "high", "unread"]);
const methods = new Set(["camera", "upload", "manual"]);
const dayMs = 86400000;
const scale = 1000000;
let openPromise;
let channel;
const subscribers = new Set();

export const emptyHome = () => ({
  householdId: crypto.randomUUID(),
  revision: 0,
  plan: null,
  stock: 0,
  events: [],
});

function error(code, message) {
  return Object.assign(new Error(message), { code });
}

function cleanText(value, limit, required = true) {
  if (value === undefined && !required) return "";
  if (
    typeof value !== "string" ||
    value.trim().length > limit ||
    (required && !value.trim())
  ) {
    throw error("INPUT", "Талбарын утга болон уртыг шалгана уу.");
  }
  return value.trim();
}

// Quantities are calculated as whole micro-units so decimal doses can be exhausted exactly.
function micros(value, allowZero = false) {
  const scaled = Math.round(value * scale);
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    (!allowZero && value === 0) ||
    !Number.isSafeInteger(scaled) ||
    scaled / scale !== value
  ) {
    throw error(
      "QUANTITY",
      "Хэмжээг зөв тоогоор, таслалаас хойш зургаа хүртэл оронтой оруулна уу.",
    );
  }
  return scaled;
}

function quantityFromMicros(amount) {
  const value = amount / scale;
  if (!Number.isSafeInteger(amount) || Math.round(value * scale) !== amount) {
    throw error("QUANTITY", "Үлдэгдлийн хэмжээ хэт их байна.");
  }
  return value;
}

function observedDate(input, now) {
  if (input === undefined)
    return { date: todayKey(now), measuredAt: now.toISOString() };
  if (calendarDay(input) && input <= todayKey(now)) return { date: input };
  if (validTimestamp(input) && Date.parse(input) <= now.getTime()) {
    const measured = new Date(input);
    return { date: todayKey(measured), measuredAt: measured.toISOString() };
  }
  throw error("DATE", "Өнөөдөр эсвэл өнгөрсөн өдрийн бодит огноог оруулна уу.");
}

function requiredPlan(state, command) {
  if (!state.plan || command.planId !== state.plan.id) {
    throw error(
      "CONFLICT",
      "Хуваарь өөрчлөгджээ. Сүүлчийн мэдээллийг нээгээд дахин оролдоно уу.",
    );
  }
  return state.plan;
}

const commandFields = {
  plan: ["product", "dose", "unit", "intervalDays", "nextDue", "stock"],
  use: ["planId", "due", "date"],
  stock: ["planId", "amount", "supplier"],
  condition: ["smell", "fill"],
  test: ["status", "method", "note", "kit", "readings", "scan"],
  emptying: ["date"],
  remove: [],
};
// These can be corrected afterwards: the command names the record it `replaces`. A plan is changed by a new plan.
const correctable = ["use", "stock", "condition", "test", "emptying"];

function retryMatches(event, command, now) {
  if (event.type !== command.type) return false;
  for (const key of commandFields[event.type]) {
    if (key === "readings" || key === "scan") continue;
    if (command[key] === undefined) continue;
    const value =
      typeof command[key] === "string" ? command[key].trim() : command[key];
    if (event[key] !== value) return false;
  }
  for (const key of ["readings", "scan"]) {
    if (command[key] !== undefined && JSON.stringify(event[key]) !== JSON.stringify(command[key])) return false;
  }
  if (event.type === "test" && command.date !== undefined) {
    const measured = observedDate(command.date, now);
    return (
      event.date === measured.date && event.measuredAt === measured.measuredAt
    );
  }
  return true;
}

const scanKeys = ["ammonium", "nitrate", "ph"];

// A card reading keeps the measured colour, so later calibration can be applied to old scans.
function validScan(scan) {
  return allowedFields(scan, ["card", "calibrated", "results"]) &&
    typeof scan.card === "string" && /^[\w-]{1,20}$/.test(scan.card) &&
    typeof scan.calibrated === "boolean" && Array.isArray(scan.results) &&
    scan.results.length > 0 && scan.results.length <= scanKeys.length &&
    new Set(scan.results.map((row) => row?.key)).size === scan.results.length &&
    scan.results.every((row) =>
      allowedFields(row, ["key", "position", "step", "lab"]) && scanKeys.includes(row.key) &&
      Number.isFinite(row.position) && row.position >= 0 && row.position <= 9 &&
      row.step === Math.round(row.position) + 1 &&
      Array.isArray(row.lab) && row.lab.length === 3 && row.lab.every(Number.isFinite));
}

// The kit did not give a reading at all, unlike a value that simply has no low/high class.
export const inconclusive = (test) => test?.status === "unread" && !test.readings && !test.scan;

const lastUse = (state, event) => Boolean(state.plan) && state.plan.id === event.planId &&
  !state.events.some((other) => other.type === "use" && other.planId === event.planId && other.due > event.due);

/** The latest use on the current plan decides the next date, so only its day can still be corrected. */
export const canCorrect = (state, event) => event.type === "use" ? lastUse(state, event)
  : event.type === "test" ? Boolean(event.readings) : event.type !== "plan";

// What an event did to the supplies. After a new plan the stock was counted again, so older events no longer matter.
const stockChange = (plan, event) => !plan || event.planId !== plan.id ? 0
  : event.type === "stock" ? micros(event.amount) : event.type === "use" ? -micros(event.dose) : 0;

// The numbers of deleted events are kept, or a phone that was offline would bring them back.
const forget = (state, id) => [...(state.removed ?? []), id];

function withoutEvent(state, id) {
  const event = state.events.find((item) => item.id === id);
  if (!event) return state;
  let { plan, stock } = state;
  if (event.type === "plan" && plan?.id === id) {
    plan = null;
    stock = 0;
  } else {
    stock = quantityFromMicros(Math.max(0, micros(stock, true) - stockChange(plan, event)));
    if (event.type === "use" && lastUse(state, event)) plan = { ...plan, nextDue: event.due };
  }
  return { ...state, revision: state.revision + 1, plan, stock,
    events: state.events.filter((item) => item !== event), removed: forget(state, id) };
}

function serviceDayDifference(later, earlier) {
  return (
    (Date.parse(later + "T00:00:00Z") - Date.parse(earlier + "T00:00:00Z")) /
    dayMs
  );
}

export function applyHomeCommand(state, command, now = new Date()) {
  if (
    !command ||
    !Object.hasOwn(commandFields, command.type) ||
    typeof command.id !== "string" ||
    !/^[\w.:-]{1,128}$/.test(command.id)
  ) {
    throw error("INPUT", "Бүртгэлийн үйлдлийг дахин сонгоно уу.");
  }
  if (command.type === "remove") return withoutEvent(state, command.event);
  // Done before, and deleted since. The phone that did it had not heard the answer.
  if (state.removed?.includes(command.id)) return state;
  const previous = state.events.find((event) => event.id === command.id);
  if (previous) {
    if (retryMatches(previous, command, now)) return state;
    throw error(
      "CONFLICT",
      "Ижил дугаартай өөр үйлдэл өмнө нь хадгалагдсан байна.",
    );
  }
  const today = todayKey(now);
  const old = command.replaces === undefined ? null
    : state.events.find((event) => event.id === command.replaces && event.type === command.type && correctable.includes(event.type));
  if (old === undefined) {
    throw error("CONFLICT", "Энэ тэмдэглэл өөр газраас өөрчлөгдсөн эсвэл устсан байна. Жагсаалтаас дахин нээнэ үү.");
  }
  const entry = {
    id: command.id,
    type: command.type,
    date: old?.date ?? today,
    recordedAt: old?.recordedAt ?? now.toISOString(),
  };
  let { plan, stock } = state;
  switch (command.type) {
    case "plan": {
      if (
        (command.expectedRevision !== undefined &&
          command.expectedRevision !== state.revision) ||
        (command.expectedPlanId !== undefined &&
          command.expectedPlanId !== (plan?.id ?? null)) ||
        (plan && command.expectedRevision === undefined)
      ) {
        throw error(
          "CONFLICT",
          "Өрхийн бүртгэл шинэчлэгджээ. Хуваарийн одоогийн мэдээллийг дахин нээнэ үү.",
        );
      }
      const product = cleanText(command.product, 160);
      const { dose, unit, intervalDays, nextDue } = command;
      micros(dose);
      if (!units.has(unit))
        throw error("UNIT", "Бүтээгдэхүүний хэмжих нэгжийг сонгоно уу.");
      if (!calendarDay(nextDue) || !nextDueDay(nextDue, intervalDays)) {
        throw error(
          "SCHEDULE",
          "Дараагийн өдөр болон давтамжийг бүхэл хоногоор оруулна уу.",
        );
      }
      const sameProduct = plan?.product === product && plan.unit === unit;
      if (command.stock === undefined && plan && !sameProduct) {
        throw error(
          "STOCK",
          "Шинэ бүтээгдэхүүний үлдэгдлийг сонгосон нэгжээр оруулна уу.",
        );
      }
      stock =
        command.stock === undefined ? (sameProduct ? stock : 0) : command.stock;
      micros(stock, true);
      plan = { id: command.id, product, dose, unit, intervalDays, nextDue };
      Object.assign(entry, plan, { stock });
      break;
    }
    case "stock": {
      if (old) {
        Object.assign(entry, old, { id: command.id, amount: command.amount, supplier: cleanText(command.supplier, 160, false) });
        micros(command.amount);
        // Part of it may have been used already, and nothing can be left below zero.
        stock = quantityFromMicros(Math.max(0, micros(stock, true) - stockChange(plan, old) + stockChange(plan, entry)));
        break;
      }
      requiredPlan(state, command);
      const sum = micros(stock, true) + micros(command.amount);
      stock = quantityFromMicros(sum);
      Object.assign(entry, {
        planId: plan.id,
        product: plan.product,
        unit: plan.unit,
        amount: command.amount,
        supplier: cleanText(command.supplier, 160, false),
      });
      break;
    }
    case "use": {
      if (old) {
        if (!lastUse(state, old)) throw error("CONFLICT", "Дараагийн хэрэглээ эсвэл шинэ хуваарь бүртгэгдсэн тул энэ огноог засах боломжгүй.");
        if (!calendarDay(command.date) || command.date > today || command.date < old.due) {
          throw error("DATE", "Товлосон өдрөөс өнөөдрийг хүртэлх огноо оруулна уу.");
        }
        Object.assign(entry, old, { id: command.id, date: command.date });
        plan = { ...plan, nextDue: nextDueDay(command.date, plan.intervalDays) };
        break;
      }
      requiredPlan(state, command);
      if (command.due !== plan.nextDue) {
        throw error(
          "CONFLICT",
          "Энэ тов шинэчлэгдсэн байна. Сүүлийн хуваариа шалгана уу.",
        );
      }
      if (today < plan.nextDue)
        throw error("EARLY", "Хэрэглэх өдөр хараахан болоогүй байна.");
      const remaining = micros(stock, true) - micros(plan.dose);
      if (remaining < 0)
        throw error(
          "STOCK",
          "Бэлдмэлийн үлдэгдэл хүрэхгүй байна. Нөөцөө шинэчилнэ үү.",
        );
      const nextDue = nextDueDay(today, plan.intervalDays);
      if (!nextDue)
        throw error(
          "SCHEDULE",
          "Дараагийн товын огноог тооцоолох боломжгүй байна.",
        );
      Object.assign(entry, {
        planId: plan.id,
        product: plan.product,
        unit: plan.unit,
        dose: plan.dose,
        due: plan.nextDue,
      });
      stock = quantityFromMicros(remaining);
      plan = { ...plan, nextDue };
      break;
    }
    case "condition": {
      const { smell, fill } = command;
      if (
        !["low", "medium", "strong"].includes(smell) ||
        !["low", "medium", "high"].includes(fill)
      ) {
        throw error("INPUT", "Үнэр болон дүүрэлтийн төлвийг сонгоно уу.");
      }
      Object.assign(entry, { smell, fill });
      break;
    }
    case "test": {
      if (!levels.has(command.status) || !methods.has(command.method)) {
        throw error("INPUT", "Тестийн үр дүн болон уншсан аргыг шалгана уу.");
      }
      let readings = null;
      if (command.readings !== undefined) {
        if (
          !command.readings ||
          typeof command.readings !== "object" ||
          Object.keys(command.readings).length !== 3 ||
          !["phosphate", "nitrate", "ph"].every((key) =>
            Object.hasOwn(command.readings, key),
          )
        ) {
          throw error("INPUT", "Фосфат, нитрат, pH-ийн гурван уншилтыг бүрэн оруулна уу.");
        }
        const phosphate = Number(command.readings.phosphate);
        const nitrate = Number(command.readings.nitrate);
        const ph = Number(command.readings.ph);
        if (
          !Number.isFinite(phosphate) ||
          !Number.isFinite(nitrate) ||
          !Number.isFinite(ph) ||
          phosphate < 1 ||
          phosphate > 22.5 ||
          nitrate < 10 ||
          nitrate > 100 ||
          ph < 5 ||
          ph > 8.5
        ) {
          throw error(
            "RANGE",
            "Фосфат 1–22.5 mg/L, нитрат 10–100 mg/L, pH 5.0–8.5 хүрээнд оруулна уу.",
          );
        }
        readings = { phosphate, nitrate, ph };
      }
      if (command.scan !== undefined && !validScan(command.scan)) {
        throw error("INPUT", "Картын уншилтын утга буруу байна. Дахин уншуулна уу.");
      }
      Object.assign(entry, old && command.date === undefined
        ? { date: old.date, ...(old.measuredAt ? { measuredAt: old.measuredAt } : {}) } : observedDate(command.date, now), {
        status: command.status,
        method: command.method,
        note: cleanText(command.note, 1600, false),
        kit: cleanText(command.kit, 100, false),
        ...(readings ? { readings } : {}),
        ...(command.scan ? { scan: structuredClone(command.scan) } : {}),
      });
      break;
    }
    case "emptying": {
      if (!calendarDay(command.date) || command.date > today) {
        throw error("DATE", "Соруулсан бодит огноогоо оруулна уу.");
      }
      if (
        state.events.some(
          (event) => event !== old && event.type === "emptying" && event.date === command.date,
        )
      ) {
        throw error(
          "DUPLICATE",
          "Энэ өдрийн соруулалтыг өмнө нь бүртгэсэн байна.",
        );
      }
      entry.date = command.date;
      break;
    }
  }
  return {
    ...state,
    revision: state.revision + 1,
    plan,
    stock,
    events: old ? state.events.map((event) => event === old ? entry : event) : [entry, ...state.events],
    ...(old ? { removed: forget(state, old.id) } : {}),
  };
}

const byTime = (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt);
const hasRecords = (state) => Boolean(state && (state.events.length || state.plan));

/**
 * Applies what was done on a phone, oldest first, to a household that may have changed on another phone since.
 * Each item is { command, at, planId }: when it was done, and which plan the person was looking at.
 */
export function applyCommands(state, items, now = new Date()) {
  const refused = [];
  let next = state;
  for (const { command, at, planId } of items) {
    // A phone clock that runs ahead must not record anything in the future.
    const when = new Date(Math.min(Date.parse(at), now.getTime()));
    try {
      next = applyHomeCommand(next, command.type === "plan"
        ? { ...command, expectedPlanId: planId, expectedRevision: next.revision } : command, when);
    } catch (problem) {
      if (!problem.code) throw problem;
      refused.push({ id: command.id, code: problem.code, message: problem.message });
    }
  }
  // Something done offline yesterday belongs below what another phone recorded today.
  return { state: next === state ? state : { ...next, events: [...next.events].sort(byTime) }, refused };
}

/** Joins the records a phone had before signing in with those already in the account. */
export function mergeHomes(server, local) {
  if (!hasRecords(server) || !hasRecords(local)) return hasRecords(local) ? local : server;
  // What was deleted on one side is deleted on the other too.
  const removed = [...new Set([...(server.removed ?? []), ...(local.removed ?? [])])];
  [server, local] = [server, local].map((state) => removed.reduce((next, id) => withoutEvent(next, id), state));
  const ids = new Set(server.events.map((event) => event.id));
  const emptied = new Set(server.events.filter((event) => event.type === "emptying").map((event) => event.date));
  const added = local.events.filter((event) => !ids.has(event.id) && !(event.type === "emptying" && emptied.has(event.date)));
  // Plan and stock belong together, so both come from the side that changed them last.
  const changed = (state) => Math.max(0, ...state.events.filter((event) => ["plan", "stock", "use"].includes(event.type)).map((event) => Date.parse(event.recordedAt)));
  const { plan, stock } = !server.plan || (local.plan && changed(local) > changed(server)) ? local : server;
  return {
    householdId: server.householdId,
    revision: Math.max(server.revision, local.revision) + 1,
    plan,
    stock,
    events: [...server.events, ...added].sort(byTime),
    ...(removed.length ? { removed } : {}),
  };
}

/** What the team's list shows for one household. */
export function homeBrief(state) {
  const { condition, lastTest, testCount, useCount, lastEmptying } = householdSummary(state);
  return {
    tests: testCount,
    uses: useCount,
    level: lastTest?.status ?? "unknown",
    smell: condition?.smell ?? null,
    fill: condition?.fill ?? null,
    lastEmptying,
    product: state.plan?.product ?? null,
    nextDue: state.plan?.nextDue ?? null,
    last: state.events[0]?.recordedAt ?? null,
  };
}

export function householdSummary(state, now = new Date()) {
  const today = todayKey(now);
  const condition = state.events.find((e) => e.type === "condition") ?? null;
  const allTests = state.events.filter((e) => e.type === "test");
  const lastTest = allTests.reduce((latest, event) => {
    if (!latest || latest.date < event.date) return event;
    if (
      event.date === latest.date &&
      event.measuredAt &&
      latest.measuredAt &&
      Date.parse(event.measuredAt) > Date.parse(latest.measuredAt)
    )
      return event;
    return latest;
  }, null);
  const uses = state.events.filter((e) => e.type === "use");
  const emptyings = state.events
    .filter((e) => e.type === "emptying")
    .map((e) => e.date)
    .sort()
    .reverse();
  const lastEmptying = emptyings[0] || null;
  const emptyingIntervals = emptyings
    .slice(1)
    .map((day, i) => serviceDayDifference(emptyings[i], day));
  const { plan, stock } = state;
  const dueDays = plan ? serviceDayDifference(plan.nextDue, today) : null;
  const stockDoses = plan
    ? Math.floor(micros(stock, true) / micros(plan.dose))
    : null;
  let status = "unknown";
  if (condition || lastTest?.status === "low") status = "low";
  if (inconclusive(lastTest) && status === "low") status = "unknown";
  if (
    condition?.fill === "medium" ||
    ["medium", "strong"].includes(condition?.smell) ||
    lastTest?.status === "medium" ||
    (dueDays !== null && dueDays <= 1)
  )
    status = "medium";
  if (condition?.fill === "high" || lastTest?.status === "high")
    status = "high";
  const careDays = new Set(
    [...uses, ...allTests.filter((e) => !inconclusive(e))].map(
      (e) => e.date,
    ),
  );
  return {
    today,
    condition,
    lastTest,
    status,
    dueDays,
    stockDoses,
    greenDays: careDays.size,
    stockWeeks: plan
      ? Math.round(((stockDoses * plan.intervalDays) / 7) * 10) / 10
      : null,
    canUse: !!plan && dueDays <= 0 && stockDoses > 0,
    useCount: uses.length,
    testCount: allTests.length,
    onTimeCount: uses.filter((e) => e.date === e.due).length,
    lastEmptying,
    emptyingIntervals,
    daysSinceEmptying: lastEmptying
      ? serviceDayDifference(today, lastEmptying)
      : null,
  };
}

const eventRules = {
  plan: (e) => validPlan(e) && validAmount(e.stock, true),
  use: (e) => validAmount(e.dose) && calendarDay(e.due) && text(e.product, 160) && units.has(e.unit),
  stock: (e) => validAmount(e.amount) && text(e.product, 160) && units.has(e.unit) && optional(e.supplier, 160),
  condition: (e) => ["low", "medium", "strong"].includes(e.smell) && ["low", "medium", "high"].includes(e.fill),
  test: (e) => levels.has(e.status) && methods.has(e.method) && optional(e.note, 1600) && optional(e.kit, 100) &&
    (e.measuredAt === undefined || validTimestamp(e.measuredAt)) && (e.scan === undefined || validScan(e.scan)) &&
    (e.readings === undefined || (allowedFields(e.readings, ["phosphate", "nitrate", "ph"]) &&
      ["phosphate", "nitrate", "ph"].every((key) => Number.isFinite(e.readings[key])))),
  emptying: () => true,
};
const eventFields = ["id", "type", "date", "recordedAt", "measuredAt", "planId", "product", "unit", "dose", "due",
  "amount", "supplier", "smell", "fill", "status", "method", "note", "kit", "readings", "scan", "intervalDays", "nextDue", "stock"];
const text = (value, max) => typeof value === "string" && value.trim().length > 0 && value.length <= max;
const optional = (value, max) => value === undefined || (typeof value === "string" && value.length <= max);
const validId = (value) => typeof value === "string" && /^[\w.:-]{1,128}$/.test(value);
function validAmount(value, allowZero = false) {
  try {
    micros(value, allowZero);
    return true;
  } catch {
    return false;
  }
}
const validPlan = (plan) => validId(plan.id) && text(plan.product, 160) && validAmount(plan.dose) && units.has(plan.unit) &&
  calendarDay(plan.nextDue) && Boolean(nextDueDay(plan.nextDue, plan.intervalDays));

/** Checks a household read from a file before it may replace the stored one. */
export function validateHome(state) {
  const ids = new Set();
  const valid = allowedFields(state, ["householdId", "revision", "plan", "stock", "events", "removed"]) &&
    /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(state.householdId) &&
    Number.isSafeInteger(state.revision) && state.revision >= 0 && validAmount(state.stock, true) &&
    (state.plan === null || (allowedFields(state.plan, ["id", "product", "dose", "unit", "intervalDays", "nextDue"]) && validPlan(state.plan))) &&
    Array.isArray(state.events) && state.events.every((event) => {
      if (!allowedFields(event, eventFields) || !Object.hasOwn(eventRules, event.type) || !validId(event.id) || ids.has(event.id) ||
          !calendarDay(event.date) || !validTimestamp(event.recordedAt)) return false;
      ids.add(event.id);
      return eventRules[event.type](event);
    }) && (state.removed === undefined || (Array.isArray(state.removed) && state.removed.every((id) => validId(id) && !ids.has(id))));
  if (!valid) throw error("INVALID", "Нөөц файлын утга буруу эсвэл бүрэн биш байна.");
  return state;
}

function openDatabase() {
  if (!openPromise) {
    openPromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(dbName, 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("household");
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          openPromise = undefined;
        };
        db.onclose = () => {
          openPromise = undefined;
        };
        resolve(db);
      };
      request.onerror = () => reject(request.error);
    }).catch(() => {
      openPromise = undefined;
      throw error(
        "STORAGE",
        "Өрхийн бүртгэлийг нээж чадсангүй. Төхөөрөмжийн сул зайг шалгана уу.",
      );
    });
  }
  return openPromise;
}

let recovered;
// `change` gets the household and the sync record, and returns the next [household, sync record].
// The sync record exists only on a phone that signed in: { account, queue, whole, revision }.
async function transaction(change) {
  const db = await openDatabase();
  recovered ??= readCopy("household", validateHome);
  const copied = await recovered;
  return new Promise((resolve, reject) => {
    // The first reader initializes a durable random household ID, even if two tabs open together.
    const tx = db.transaction("household", "readwrite");
    const store = tx.objectStore("household");
    const link = store.get("sync");
    const request = store.get("current");
    let result,
      sync,
      problem,
      changed = false;
    request.onsuccess = () => {
      try {
        const initial = request.result;
        const state = !initial
          ? (copied ?? emptyHome())
          : initial.householdId
            ? initial
            : { ...initial, householdId: crypto.randomUUID() };
        [result, sync] = change ? change(state, link.result) : [state, link.result];
        changed = result !== state;
        if (changed || state !== initial) store.put(result, "current");
        if (sync !== link.result) sync ? store.put(sync, "sync") : store.delete("sync");
      } catch (cause) {
        problem = cause;
        tx.abort();
      }
    };
    tx.onabort = () =>
      reject(
        problem ??
          error(
            "STORAGE",
            "Өрхийн бүртгэлийг хадгалж чадсангүй. Төхөөрөмжийн сул зайг шалгана уу.",
          ),
      );
    tx.oncomplete = () => {
      if (copyIsOld("household", copied, result) || result !== request.result) keepCopy("household", result);
      if (changed) {
        try {
          getChannel()?.postMessage(result.revision);
        } catch {
          /* Save is already committed. */
        }
      }
      resolve({ state: result, sync });
    };
  });
}

function getChannel() {
  if (
    !channel &&
    typeof BroadcastChannel === "function" &&
    typeof window !== "undefined"
  ) {
    try {
      channel = new BroadcastChannel("terrasense-household-updates");
      channel.onmessage = () => {
        for (const listener of subscribers) listener();
      };
    } catch {
      /* Persistence also works with cross-tab messaging disabled. */
    }
  }
  return channel;
}

export function subscribeHome(listener) {
  getChannel();
  subscribers.add(listener);
  return () => subscribers.delete(listener);
}

export const readHome = async () => (await transaction()).state;
export const readSync = () => transaction();
export async function changeHome(command) {
  if (!command) throw error("INPUT", "Бүртгэлийн үйлдлийг дахин сонгоно уу.");
  const safe = structuredClone(command);
  const now = new Date();
  return (await transaction((state, sync) => {
    const next = applyHomeCommand(state, safe, now);
    if (!sync || next === state) return [next, sync];
    return [next, { ...sync, queue: [...sync.queue, { command: safe, at: now.toISOString(), planId: state.plan?.id ?? null }] }];
  })).state;
}
// The higher revision makes every open tab replace what it shows.
const replacing = (state, next) => ({ ...next, revision: Math.max(state.revision, next.revision) + 1 });
export async function restoreHome(incoming) {
  const next = structuredClone(validateHome(incoming));
  return (await transaction((state, sync) => [replacing(state, next), sync && { ...sync, queue: [], whole: "replace:" + crypto.randomUUID() }])).state;
}

/** Connects this phone to an account. `keep` says whether the records already on the phone go with it. */
export const linkHome = (account, keep) => transaction((state, sync) => {
  if (sync?.account === account) return [state, sync];
  return [keep ? state : replacing(state, emptyHome()), { account, queue: [], whole: keep && hasRecords(state) ? "merge" : "", revision: 0 }];
});
/** The phone goes back to working by itself. */
export const unlinkHome = (erase) => transaction((state) => [erase ? replacing(state, emptyHome()) : state, undefined]);

/** Takes over the server's answer. Whatever was done here since the request was sent is applied on top of it. */
export const acceptHome = (account, server, sent, whole) => transaction((state, sync) => {
  if (sync?.account !== account) return [state, sync];
  const done = new Set(sent);
  const queue = sync.queue.filter((item) => !done.has(item.command.id));
  const kept = { ...sync, queue, whole: sync.whole === whole ? "" : sync.whole };
  // A backup restored meanwhile still has to be sent, and an answer older than the last one is not news.
  if (kept.whole || !server || server.revision < sync.revision) return [state, kept];
  const next = applyCommands(server, queue).state;
  const same = JSON.stringify({ ...next, revision: 0 }) === JSON.stringify({ ...state, revision: 0 });
  return [same ? state : replacing(state, next), { ...kept, revision: server.revision }];
});
