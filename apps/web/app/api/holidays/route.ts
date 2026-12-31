import { requireAdmin } from "@/lib/admin-auth";

export const runtime = "nodejs";

type HolidayItem = {
  date: string;
  localName: string;
  name: string;
  global: boolean;
  counties: string[] | null;
  regionsLabel?: string;
};

type NagerHoliday = {
  date?: string;
  localName?: string;
  name?: string;
  global?: boolean;
  counties?: string[] | null;
};

const BOE_2027_FALLBACK: HolidayItem[] = [
  {
    date: "2027-01-01",
    localName: "A\u00f1o Nuevo",
    name: "New Year's Day",
    global: true,
    counties: null,
  },
  {
    date: "2027-01-06",
    localName: "Epifan\u00eda del Se\u00f1or (Reyes Magos)",
    name: "Epiphany",
    global: true,
    counties: null,
    regionsLabel: "Todas las comunidades aut\u00f3nomas",
  },
  {
    date: "2027-03-19",
    localName: "San Jos\u00e9",
    name: "Saint Joseph's Day",
    global: false,
    counties: null,
    regionsLabel: "Galicia, Madrid, Murcia, Navarra, Comunitat Valenciana",
  },
  {
    date: "2027-03-25",
    localName: "Jueves Santo",
    name: "Maundy Thursday",
    global: false,
    counties: null,
    regionsLabel: "Todas excepto Catalu\u00f1a y Comunitat Valenciana",
  },
  {
    date: "2027-03-26",
    localName: "Viernes Santo",
    name: "Good Friday",
    global: true,
    counties: null,
  },
  {
    date: "2027-05-01",
    localName: "Fiesta del Trabajo",
    name: "Labour Day",
    global: true,
    counties: null,
  },
  {
    date: "2027-08-16",
    localName: "Asunci\u00f3n de la Virgen (trasladado)",
    name: "Assumption of Mary",
    global: false,
    counties: null,
    regionsLabel:
      "Andaluc\u00eda, Arag\u00f3n, Asturias, Canarias, Castilla y Le\u00f3n, Madrid",
  },
  {
    date: "2027-10-12",
    localName: "Fiesta Nacional de Espa\u00f1a",
    name: "National Day of Spain",
    global: true,
    counties: null,
  },
  {
    date: "2027-11-01",
    localName: "Todos los Santos",
    name: "All Saints' Day",
    global: true,
    counties: null,
  },
  {
    date: "2027-12-06",
    localName: "D\u00eda de la Constituci\u00f3n Espa\u00f1ola",
    name: "Constitution Day",
    global: true,
    counties: null,
  },
  {
    date: "2027-12-08",
    localName: "La Inmaculada Concepci\u00f3n",
    name: "Immaculate Conception",
    global: true,
    counties: null,
  },
  {
    date: "2027-12-25",
    localName: "Natividad del Se\u00f1or (Navidad)",
    name: "Christmas Day",
    global: true,
    counties: null,
  },
];

function mergeByDate(items: HolidayItem[]): HolidayItem[] {
  const byDate = new Map<string, HolidayItem>();
  for (const item of items) {
    const existing = byDate.get(item.date);
    if (!existing) {
      byDate.set(item.date, item);
      continue;
    }
    const mergedGlobal = existing.global || item.global;
    const mergedCounties = mergedGlobal
      ? null
      : Array.from(
          new Set([...(existing.counties ?? []), ...(item.counties ?? [])]),
        );
    const mergedName =
      existing.localName === item.localName
        ? existing.localName
        : `${existing.localName} / ${item.localName}`;
    byDate.set(item.date, {
      date: item.date,
      localName: mergedName,
      name: existing.name,
      global: mergedGlobal,
      counties: mergedCounties && mergedCounties.length > 0 ? mergedCounties : null,
      regionsLabel: existing.regionsLabel || item.regionsLabel,
    });
  }
  return Array.from(byDate.values()).sort((a, b) =>
    a.date.localeCompare(b.date),
  );
}

export async function GET(request: Request) {
  const unauthorized = requireAdmin(request);
  if (unauthorized) return unauthorized;

  const { searchParams } = new URL(request.url);
  const rawYear = searchParams.get("year");
  const parsedYear = rawYear ? Number.parseInt(rawYear, 10) : 2027;

  if (!Number.isFinite(parsedYear) || parsedYear < 2025 || parsedYear > 2035) {
    return Response.json(
      { ok: false, error: "A\u00f1o no v\u00e1lido (2025\u20132035)." },
      { status: 400 },
    );
  }

  try {
    const res = await fetch(
      `https://date.nager.at/api/v3/PublicHolidays/${parsedYear}/ES`,
      {
        signal: AbortSignal.timeout(5000),
        next: { revalidate: 86400 },
        headers: { Accept: "application/json" },
      },
    );

    if (!res.ok) {
      throw new Error(`Nager.Date status ${res.status}`);
    }

    const raw = (await res.json()) as NagerHoliday[];
    const normalized: HolidayItem[] = (Array.isArray(raw) ? raw : [])
      .filter(
        (item) =>
          typeof item?.date === "string" &&
          /^\d{4}-\d{2}-\d{2}$/.test(item.date) &&
          typeof (item.localName || item.name) === "string",
      )
      .map((item) => ({
        date: item.date!,
        localName: (item.localName || item.name || "Festivo").trim(),
        name: (item.name || item.localName || "Holiday").trim(),
        global: Boolean(item.global),
        counties: Array.isArray(item.counties) ? item.counties : null,
      }));

    if (normalized.length === 0) {
      throw new Error("Empty holiday payload");
    }

    return Response.json({
      ok: true,
      year: parsedYear,
      source: "nager_date",
      notice:
        "Revisa los festivos auton\u00f3micos con el calendario oficial BOE (administracion.gob.es) y a\u00f1ade manualmente tus 2 festivos locales.",
      holidays: mergeByDate(normalized),
    });
  } catch (error) {
    console.error("[/api/holidays] external fetch failed:", error);
    if (parsedYear === 2027) {
      return Response.json({
        ok: true,
        year: 2027,
        source: "boe_2027_fallback",
        notice:
          "Fuente externa no disponible; mostrando el preset local BOE 2027. A\u00f1ade manualmente tus 2 festivos locales.",
        holidays: BOE_2027_FALLBACK,
      });
    }

    return Response.json(
      {
        ok: false,
        error:
          "No se pudo consultar Nager.Date para ese a\u00f1o. Revisa el BOE en administracion.gob.es y a\u00f1ade los festivos manualmente.",
      },
      { status: 502 },
    );
  }
}