// Turns the small amount of markdown in the map data into DOM nodes (never HTML strings).

const LINK = /\[\[([^\]|]+?)(?:#[^\]|]*)?(?:\|([^\]]*))?\]\]/g;

/** Plain text: [[link|alias]] → alias, **bold** markers removed. */
export function clean(t: string | undefined): string {
  return String(t ?? "").replace(LINK, (_m, a: string, b: string | undefined) => b || a).replace(/\*\*/g, "");
}

const TOKEN = /(\*\*|<\/?(?:u|mark|sup)>|\[\[[^\]]+\]\])/;
/** The note's <u> becomes a span (styled as a red underline), the rest keep their tag. */
const make = (parent: HTMLElement, name: string): HTMLElement =>
  name === "u" ? parent.createSpan({ cls: "ul" }) : name === "mark" ? parent.createEl("mark") : parent.createEl("sup");

/**
 * Appends inline text to `parent`: **bold**, [[link|alias]] as text,
 * and (when `marks` is true) the note's own <u>, <mark>, <sup> markings.
 */
export function inline(parent: HTMLElement, s: string, marks = false): void {
  const stack: { el: HTMLElement; tag: string }[] = [{ el: parent, tag: "" }];
  const top = () => stack[stack.length - 1].el;
  for (const part of s.split(TOKEN)) {
    if (!part) continue;
    if (part === "**") {
      if (stack[stack.length - 1].tag === "b") stack.pop();
      else stack.push({ el: top().createEl("b"), tag: "b" });
      continue;
    }
    const tag = /^<(\/?)(u|mark|sup)>$/.exec(part);
    if (tag && marks) {
      const name = tag[2];
      if (tag[1]) {
        const i = stack.map((x) => x.tag).lastIndexOf(name);
        if (i > 0) stack.length = i;
      } else {
        stack.push({ el: make(top(), name), tag: name });
      }
      continue;
    }
    if (part.startsWith("[[")) {
      top().appendText(clean(part));
      continue;
    }
    top().appendText(part);
  }
}

/** A markdown table as a scrollable <table>. */
export function mdTable(parent: HTMLElement, t: string, cell: (el: HTMLElement, s: string) => void = (el, s) => inline(el, s)): void {
  const rows = t
    .trim()
    .split("\n")
    .filter((l) => !/^\|\s*-/.test(l))
    .map((l) => l.replace(/^\||\|$/g, "").split("|"));
  if (!rows.length) return;
  const table = parent.createDiv({ cls: "tw" }).createEl("table");
  rows.forEach((r, i) => {
    const tr = table.createEl("tr");
    for (const c of r) cell(tr.createEl(i ? "td" : "th"), c.trim());
  });
}

/** A source page note (원문) as readable blocks, keeping the reader's underline / circle / memo marks. */
export function srcText(parent: HTMLElement, t: string): void {
  let box: HTMLElement | null = null;
  for (const raw of t.split("\n")) {
    const l = raw.trimEnd();
    if (!l || /^# |^---|^!\[\[|^## 원본 사진|^> 📝|^> 인쇄된/.test(l)) continue;
    if (/^#{2,5} /.test(l)) {
      box = null;
      parent.createEl("h4", { text: l.replace(/^#+ /, "") });
      continue;
    }
    if (/^개념: /.test(l)) {
      box = null;
      inline(parent.createEl("p", { cls: "cloc" }), l);
      continue;
    }
    if (/^> \[!(memo|warning|note|info)\]/.test(l)) {
      box = parent.createDiv({ cls: "memo", text: l.replace(/^> \[!\w+\]-?\s*/, "") });
      continue;
    }
    if (/^> \[!tip\]/.test(l)) {
      box = parent.createDiv({ cls: "tip" });
      box.createEl("b", { text: l.replace(/^> \[!tip\]\s*/, "") });
      continue;
    }
    if (/^>/.test(l)) {
      const target = box ?? parent;
      target.createEl("br");
      inline(target, l.replace(/^>\s?/, ""), true);
      continue;
    }
    box = null;
    inline(parent.createEl("p"), l, true);
  }
}
