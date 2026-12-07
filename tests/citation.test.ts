import { describe, expect, it } from "vite-plus/test";

import type { BibEntry } from "../src/ast.ts";

import {
  formatInTextCitation,
  formatReference,
  referenceUrl,
  resolveCitationStyle,
} from "../src/citation.ts";

it("preserves unstructured references extracted from PDFs", () => {
  const note = "Verbert, K. et al. 2020. Learning analytics dashboards.";
  expect(formatReference({ key: "ref-1", type: "misc", fields: { note } })).toEqual([
    { text: note, italic: false },
  ]);
});

const entries: Record<string, BibEntry> = {
  smith2024: {
    key: "smith2024",
    type: "article",
    fields: {
      author: "Smith, John",
      title: "A Study of Things",
      journal: "Journal of Testing",
      volume: "12",
      number: "3",
      pages: "45--50",
      year: "2024",
    },
  },
  duo2023: {
    key: "duo2023",
    type: "inproceedings",
    fields: {
      author: "Smith, John and Jones, Mary",
      title: "Pairing Methods",
      booktitle: "Proceedings of Testing",
      year: "2023",
    },
  },
  trio2022: {
    key: "trio2022",
    type: "article",
    fields: {
      author: "Smith, John and Jones, Mary and Lee, Ann",
      title: "Three Ways",
      journal: "Journal of Testing",
      year: "2022",
    },
  },
};

const lookup = (key: string) => entries[key];

describe("formatInTextCitation", () => {
  it("formats a single author", () => {
    expect(formatInTextCitation(["smith2024"], lookup)).toEqual([
      { text: "(" },
      { text: "Smith, 2024", key: "smith2024" },
      { text: ")" },
    ]);
  });

  it("formats two authors with an ampersand", () => {
    const segments = formatInTextCitation(["duo2023"], lookup);
    expect(segments[1]).toEqual({ text: "Smith & Jones, 2023", key: "duo2023" });
  });

  it("formats three or more authors with et al.", () => {
    const segments = formatInTextCitation(["trio2022"], lookup);
    expect(segments[1]).toEqual({ text: "Smith et al., 2022", key: "trio2022" });
  });

  it("joins multiple keys in one citation", () => {
    const segments = formatInTextCitation(["duo2023", "smith2024"], lookup);
    expect(segments.map((segment) => segment.text).join("")).toBe(
      "(Smith, 2024; Smith & Jones, 2023)",
    );
  });

  it("groups dates for works by the same author in chronological order", () => {
    const earlier = {
      ...entries.smith2024!,
      key: "earlier",
      fields: { author: "John Smith", year: "2021" },
    };
    const segments = formatInTextCitation(["smith2024", "earlier"], (key) =>
      key === "earlier" ? earlier : lookup(key),
    );
    expect(segments).toEqual([
      { text: "(" },
      { text: "Smith, 2021", key: "earlier" },
      { text: ", " },
      { text: "2024", key: "smith2024" },
      { text: ")" },
    ]);
  });

  it("keeps works by different authors with the same initials separate", () => {
    const other = {
      ...entries.smith2024!,
      key: "other",
      fields: { author: "Smith, Jane", year: "2025" },
    };
    const segments = formatInTextCitation(["smith2024", "other"], (key) =>
      key === "other" ? other : lookup(key),
    );
    expect(segments.map((segment) => segment.text).join("")).toBe("(Smith, 2025; Smith, 2024)");
  });

  it("keeps the original reference number alongside author–date citations", () => {
    const entry = { key: "ref-3", type: "misc", fields: { note: "Scanned reference." } };
    const segments = formatInTextCitation(["ref-3", "smith2024"], (key) =>
      key === entry.key ? entry : lookup(key),
    );
    expect(segments.map((segment) => segment.text).join("")).toBe("(Smith, 2024; [3])");
  });

  it("uses the title and n.d. when the author and year are missing", () => {
    const entry = { key: "report", type: "report", fields: { title: "Project Report" } };
    expect(formatInTextCitation([entry.key], () => entry)[1]).toEqual({
      text: "Project Report, n.d.",
      italicPrefix: "Project Report",
      key: "report",
    });
  });

  it("uses author–date for numbered PDF references when the note contains a byline", () => {
    const entry = {
      key: "ref-1",
      type: "misc",
      fields: { note: "Davies, S. & Öberg, M. Article title. J. Peace Res. 60, 691–708 (2023)." },
    };
    expect(formatInTextCitation([entry.key], () => entry)[1]).toEqual({
      key: "ref-1",
      text: "Davies & Öberg, 2023",
    });
  });

  it("falls back to the key when the entry is missing", () => {
    expect(formatInTextCitation(["missing"], lookup)).toEqual([
      { text: "(" },
      { text: "missing", key: "missing" },
      { text: ")" },
    ]);
  });
});

describe("formatReference", () => {
  it("formats a journal article in APA style", () => {
    const runs = formatReference(entries.smith2024!);
    expect(runs.map((run) => run.text).join("")).toBe(
      "Smith, J. (2024). A Study of Things. Journal of Testing, 12(3), 45–50.",
    );
    expect(runs.filter((run) => run.italic).map((run) => run.text)).toEqual([
      "Journal of Testing",
      "12",
    ]);
  });

  it("formats a conference paper in APA style", () => {
    expect(
      formatReference(entries.duo2023!)
        .map((run) => run.text)
        .join(""),
    ).toBe("Smith, J., & Jones, M. (2023). Pairing Methods. Proceedings of Testing.");
  });

  it("uses n.d. when no year is present", () => {
    const runs = formatReference({ key: "anon", type: "misc", fields: { title: "Untitled" } });
    expect(runs.map((run) => run.text).join("")).toBe("Untitled. (n.d.).");
  });
});

describe("resolveCitationStyle", () => {
  it("defaults to APA", () => {
    expect(resolveCitationStyle()).toBe(resolveCitationStyle("apa"));
  });

  it("falls back to APA for unknown names", () => {
    expect(resolveCitationStyle("unknown")).toBe(resolveCitationStyle("apa"));
  });
});

describe("referenceUrl", () => {
  it("uses an explicit web URL or a DOI resolver", () => {
    const entry = {
      key: "example",
      type: "article",
      fields: {
        url: "https://example.org/paper",
        doi: "10.1000/example",
      },
    };
    expect(referenceUrl(entry)).toBe("https://example.org/paper");
    expect(referenceUrl({ ...entry, fields: { doi: entry.fields.doi } })).toBe(
      "https://doi.org/10.1000/example",
    );
  });

  it("finds a printed URL and excludes surrounding punctuation", () => {
    expect(
      referenceUrl({
        key: "note",
        type: "misc",
        fields: {
          note: "Available at (https://example.org/paper(2024)).",
        },
      }),
    ).toBe("https://example.org/paper(2024)");
  });

  it("omits non-web URLs and references without links", () => {
    const entry = { key: "example", type: "misc", fields: { url: "javascript:void(0)" } };
    expect(referenceUrl(entry)).toBeUndefined();
    expect(referenceUrl({ ...entry, fields: {} })).toBeUndefined();
  });
});
