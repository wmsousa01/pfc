/**
 * Troca, num texto já escrito (legenda, título, descrição), as menções à data
 * antiga do episódio pela data nova: "quarta, 25/11 às 19h" → "quinta, 03/12 às 20h".
 * Só mexe no que mudou (dia da semana, dia/mês, hora). "Hoje" e "amanhã" ficam
 * como estão: por isso a tela pede para conferir o texto depois.
 */

const TZ = "America/Sao_Paulo";
const DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

type Partes = { wd: string; dd: string; mm: string; yyyy: string; hh: string; min: string };

function partes(d: Date): Partes {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      weekday: "short",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(d)
      .map((x) => [x.type, x.value])
  );
  const wd = DIAS[["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(p.weekday)];
  return { wd, dd: p.day, mm: p.month, yyyy: p.year, hh: p.hour, min: p.minute };
}

/** Repete a caixa da palavra encontrada: "QUARTA", "Quarta" ou "quarta". */
function mesmaCaixa(achado: string, novo: string): string {
  if (achado === achado.toUpperCase()) return novo.toUpperCase();
  if (achado[0] === achado[0].toUpperCase()) return novo[0].toUpperCase() + novo.slice(1);
  return novo;
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function trocarData(texto: string, de: Date, para: Date): string {
  const a = partes(de);
  const b = partes(para);
  let t = texto;

  // Dia da semana, com ou sem "-feira" (sábado e domingo não têm).
  if (a.wd !== b.wd) {
    const feira = (wd: string) => wd !== "sábado" && wd !== "domingo";
    t = t.replace(new RegExp(`(?<!\\p{L})(${esc(a.wd)})(-feira)?(?!\\p{L})`, "giu"), (_m, palavra: string, sufixo?: string) => {
      const novo = mesmaCaixa(palavra, b.wd);
      return sufixo && feira(b.wd) ? novo + mesmaCaixa(sufixo, "-feira") : novo;
    });
  }

  // 25/11, 25/11/2026 e 25/11/26.
  if (a.dd !== b.dd || a.mm !== b.mm || a.yyyy !== b.yyyy) {
    const dia = String(Number(a.dd));
    t = t.replace(
      new RegExp(`(?<!\\d)0?${dia}/${esc(a.mm)}(?:/(${a.yyyy}|${a.yyyy.slice(2)}))?(?!\\d)`, "g"),
      (_m, ano?: string) => `${b.dd}/${b.mm}${ano ? `/${ano.length === 2 ? b.yyyy.slice(2) : b.yyyy}` : ""}`
    );
    // "dia 25"
    if (a.dd !== b.dd) t = t.replace(new RegExp(`(?<!\\p{L})(dia)\\s+0?${dia}(?!\\d|/)`, "giu"), (_m, w: string) => `${w} ${Number(b.dd)}`);
  }

  // 19h, 19h30, 19H, 19:00.
  if (a.hh !== b.hh || a.min !== b.min) {
    const h = String(Number(a.hh));
    const minA = a.min === "00" ? "(?:00)?" : a.min;
    const hNovo = String(Number(b.hh));
    t = t.replace(new RegExp(`(?<![\\d:])0?${h}([hH])${minA}(?![\\d])`, "g"), (_m, letra: string) => `${hNovo}${letra}${b.min === "00" ? "" : b.min}`);
    t = t.replace(new RegExp(`(?<![\\d:])0?${h}:${a.min}(?!\\d)`, "g"), `${b.hh}:${b.min}`);
  }
  return t;
}
