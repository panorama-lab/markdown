import type { BibEntry, CitationStyleName } from "./ast.ts";

export type TextRun = {
  text: string;
  italic?: boolean;
};

export type CitationSegment = {
  text: string;
  key?: string;
  italicPrefix?: string;
};

export type CitationStyle = {
  inText: (keys: string[], lookup: (key: string) => BibEntry | undefined) => CitationSegment[];
  reference: (entry: BibEntry) => TextRun[];
};

function splitAuthors(field: string): string[] {
  return field
    .split(/\s+and\s+(?![^{}]*\})/i)
    .map((name) => name.trim())
    .filter(Boolean);
}

function familyName(name: string): string {
  const trimmed = name.trim();
  if (trimmed.startsWith("{") && trimmed.endsWith("}")) return trimmed.slice(1, -1);
  if (trimmed.includes(",")) return trimmed.split(",")[0]!.trim();
  return /(?:^|\s)((?:\p{Ll}+\s+)*\S+)$/u.exec(trimmed)?.[1] ?? trimmed;
}

function initials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => `${part[0]!.toUpperCase()}.`)
    .join(" ");
}

function authorName(name: string): { family: string; given: string } {
  const family = familyName(name);
  if (name.startsWith("{") && name.endsWith("}")) return { family, given: "" };
  const given = name.includes(",") ? (name.split(",").at(-1) ?? "") : name.slice(0, -family.length);
  return { family, given: given.trim() };
}

function formatReferenceAuthor(name: string): string {
  const { family, given } = authorName(name);
  const formatted = initials(given);
  return formatted ? `${family}, ${formatted}` : family;
}

function bylineIdentity(names: string[]): string {
  return names
    .map((name) => {
      const { family, given } = authorName(name);
      return given ? `${family}, ${given.replace(/\s+/g, " ")}` : family;
    })
    .join(" and ");
}

function joinReferenceAuthors(names: string[]): string {
  if (names.length === 0) return "";
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]}, & ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}, & ${names[names.length - 1]}`;
}

function yearOf(value: string | undefined): string {
  if (value?.trim().toLowerCase() === "in press") return "in press";
  const match = value?.match(/\b\d{4}[a-z]?\b/i);
  return match?.[0] ?? "n.d.";
}

function stripTrailingPeriod(value: string): string {
  return value.replace(/\.\s*$/, "");
}

export function formatInTextCitation(
  keys: string[],
  lookup: (key: string) => BibEntry | undefined,
): CitationSegment[] {
  const entries = [...new Set(keys)].map((key) => {
    const entry = lookup(key);
    const note = unstructuredReference(entry);
    const data = note ? parseReferenceNote(note) : entry && structuredCitation(entry);
    const number = !data && note ? /^ref-(\d+)$/.exec(key)?.[1] : undefined;
    return { key, data, number };
  });
  if (entries.length > 0 && entries.every(({ number }) => number !== undefined)) {
    return [
      { text: "[" },
      ...entries.flatMap(({ key, number }, index) => [
        ...(index > 0 ? [{ text: ", " }] : []),
        { text: number!, key },
      ]),
      { text: "]" },
    ];
  }

  const collator = new Intl.Collator("en", { sensitivity: "base" });
  entries.sort((a, b) => {
    if (!a.data || !b.data) return Number(!a.data) - Number(!b.data);
    return (
      collator.compare(a.data.sortName, b.data.sortName) ||
      collator.compare(a.data.byline ?? "", b.data.byline ?? "") ||
      dateOrder(a.data.year).localeCompare(dateOrder(b.data.year), "en")
    );
  });
  const segments: CitationSegment[] = [{ text: "(" }];
  let previousByline: string | undefined;
  entries.forEach(({ key, data, number }, index) => {
    const sameAuthors = Boolean(data?.byline && data.byline === previousByline);
    if (index > 0) segments.push({ text: sameAuthors ? ", " : "; " });
    if (data?.italic && !sameAuthors) {
      segments.push({ text: `${data.author}, ${data.year}`, italicPrefix: data.author, key });
    } else {
      const text = data
        ? sameAuthors
          ? data.year
          : `${data.author}, ${data.year}`
        : number
          ? `[${number}]`
          : key;
      segments.push({ text, key });
    }
    previousByline = data?.byline;
  });
  segments.push({ text: ")" });
  return segments;
}

type CitationData = {
  author: string;
  year: string;
  sortName: string;
  byline?: string;
  italic?: boolean;
};

function dateOrder(year: string): string {
  if (year === "n.d.") return "";
  return year;
}

function structuredCitation(entry: BibEntry): CitationData {
  const { author, year: date, title } = entry.fields;
  const year = yearOf(date);
  const names = author ? splitAuthors(author) : [];
  if (names.length) {
    const families = names.map(familyName);
    return {
      author: authorLabel(families),
      year,
      sortName: families.join(" "),
      byline: bylineIdentity(names),
    };
  }
  if (!title) return { author: `[${entry.key}]`, year, sortName: entry.key };
  const standalone = isStandalone(entry);
  return { author: standalone ? title : `“${title}”`, year, sortName: title, italic: standalone };
}

function isStandalone(entry: BibEntry): boolean {
  return !entry.fields.journal && !entry.fields.booktitle && entry.type !== "article";
}

function parseReferenceNote(note: string): CitationData | undefined {
  const source = note.trim();
  const initialsByline =
    /^([^,.]+,\s*(?:\p{Lu}\.[\s-]*)+(?:(?:,?\s*(?:&|and)\s*|,\s*)[^,.]+,\s*(?:\p{Lu}\.[\s-]*)+)*(?:,?\s*et al\.)?)/u.exec(
      source,
    )?.[1];
  const afterByline = initialsByline ? source.slice(initialsByline.length).trimStart() : "";
  const parenthesizedDate = /^\((\d{4}[a-z]?|n\.d\.|in press)(?:,[^)]*)?\)(?:[.\s]|$)/i.exec(
    afterByline,
  )?.[1];
  const dateAfterByline = /^(\d{4}[a-z]?)\./i.exec(afterByline)?.[1];
  const trailingDate = /\((\d{4}[a-z]?)\)\.?\s*$/i.exec(source)?.[1];
  const group = /^([^.,()]+?)\s+\((\d{4}[a-z]?|n\.d\.|in press)\)(?:[.\s]|$)/i.exec(source);
  const fullNameByline = /^([^.!?]+)\.\s+(\d{4}[a-z]?)\./i.exec(source);
  if (!initialsByline && fullNameByline) {
    const names = fullNameByline[1]!.split(/,?\s+and\s+|,\s+/);
    if (
      names.length > 1 &&
      names.every((name) => /^(?:\p{Lu}[\p{L}\p{M}'’-]*\s+)+\p{Lu}[\p{L}\p{M}'’-]*$/u.test(name))
    ) {
      const families = names.map(familyName);
      return {
        author: authorLabel(families),
        year: fullNameByline[2]!,
        sortName: families.join(" "),
        byline: bylineIdentity(names),
      };
    }
  }
  const year = initialsByline ? (parenthesizedDate ?? dateAfterByline ?? trailingDate) : group?.[2];
  const byline = (initialsByline ?? group?.[1])?.trim();
  if (!year || !byline) return;
  const names = [
    ...byline.matchAll(/(?:^|,\s*|\s+)(?:(?:&|and)\s+)?([^,]+?),\s*(?:\p{Lu}\.[\s-]*)+/gu),
  ].map((match) => match[1]!.trim());
  const abbreviated = /et al\.$/i.test(byline);
  const author = names.length ? (abbreviated ? `${names[0]} et al.` : authorLabel(names)) : byline;
  return {
    author,
    year,
    sortName: names.length ? names.join(" ") : author,
    byline: abbreviated ? undefined : byline,
  };
}

function unstructuredReference(entry: BibEntry | undefined): string | undefined {
  const fields = entry?.fields;
  if (fields && !fields.author && !fields.title && !fields.year) return fields.note;
}

function authorLabel(names: string[]): string {
  if (names.length === 1) return names[0]!;
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  return `${names[0]} et al.`;
}

function doiUrl(doi: string): string {
  return `https://doi.org/${doi.replace(/^https?:\/\/(?:dx\.)?doi\.org\//i, "")}`;
}

export function referenceUrl(entry: BibEntry, metadata?: BibEntry): string | undefined {
  const doi = entry.fields.doi || metadata?.fields.doi;
  const noteUrl = entry.fields.note?.match(/https?:\/\/(?:[^\s<>"”()]|\([^\s<>"”()]*\))+/i)?.[0];
  // Trim sentence punctuation from URLs extracted from a printed bibliography.
  const extractedUrl = noteUrl?.replace(/[.,;]+$/, "");
  for (const value of [entry.fields.url, metadata?.fields.url, doi && doiUrl(doi), extractedUrl]) {
    if (!value) continue;
    try {
      const url = new URL(value);
      if (url.protocol === "https:" || url.protocol === "http:") return url.href;
    } catch {
      // An invalid field can still have a usable DOI or printed URL.
    }
  }
}

export function formatReference(entry: BibEntry): TextRun[] {
  const f = entry.fields;
  const note = unstructuredReference(entry);
  if (note) return [{ text: note, italic: false }];
  const runs: TextRun[] = [];
  const push = (text: string, italic = false) => {
    if (text) runs.push({ text, italic });
  };

  const authors = f.author
    ? joinReferenceAuthors(splitAuthors(f.author).map(formatReferenceAuthor))
    : "";
  if (authors) push(`${stripTrailingPeriod(authors)}. `);
  if (!authors && f.title) {
    push(stripTrailingPeriod(f.title), isStandalone(entry));
    push(". ");
  }
  push(`(${yearOf(f.year)}).`);
  if (authors && f.title) {
    push(" ");
    push(stripTrailingPeriod(f.title), isStandalone(entry));
    push(".");
  }

  const container = f.journal ?? f.booktitle;
  if (container) {
    push(" ");
    push(stripTrailingPeriod(container), true);
    if (f.volume) {
      push(", ");
      push(f.volume, true);
      if (f.number) push(`(${f.number})`);
    }
    if (f.pages) push(`, ${f.pages.replace(/--/g, "–")}`);
    push(".");
  } else if (f.publisher) {
    push(` ${stripTrailingPeriod(f.publisher)}.`);
  }

  const url = f.doi ? doiUrl(f.doi) : f.url;
  if (url) push(` ${url}`);

  if (runs.length === 0) push(entry.key);
  return runs;
}

export const apaCitationStyle: CitationStyle = {
  inText: formatInTextCitation,
  reference: formatReference,
};

export const citationStyles: Record<CitationStyleName, CitationStyle> = {
  apa: apaCitationStyle,
};

export function resolveCitationStyle(name?: CitationStyleName | string): CitationStyle {
  if (name && name in citationStyles) return citationStyles[name as CitationStyleName];
  return apaCitationStyle;
}
