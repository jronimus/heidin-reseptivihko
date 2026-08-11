import { createEmptyRecipe, createId, flattenSections } from "../data/defaultData";
import type { ImportedRecipe, RecipeImage, RecipeSection } from "../types";
import { parseDurationInput, parseIngredientLine } from "./recipeUtils";
import { prepareEmbeddedImage } from "./images";

const ingredientHeadings = ["ainekset", "aineet", "tarvikkeet", "raaka-aineet"];
const instructionHeadings = ["valmistus", "valmistusohje", "valmistusohjeet", "ohje", "ohjeet", "työvaiheet"];
const notesHeadings = ["muistiinpanot", "huomio", "vinkki", "vinkit"];
type Major = "ingredients" | "steps" | "notes";
export interface DocumentBlock { text: string; kind: "heading" | "bold" | "list" | "table" | "paragraph"; level?: number; }

const normalize = (value: string) => value.toLocaleLowerCase("fi-FI").replace(/[.:;!?()[\]{}]/g, " ").replace(/\s+/g, " ").trim();
function headingType(line: string): Major | null {
  const value = normalize(line);
  if (ingredientHeadings.includes(value)) return "ingredients";
  if (instructionHeadings.includes(value)) return "steps";
  if (notesHeadings.includes(value)) return "notes";
  return null;
}

const stemWord = (word: string) => word.length < 5 ? word : word.replace(/(ssa|ssä|sta|stä|lla|llä|ksi|tta|ttä|ineen|en|n)$/u, "");
const sectionKey = (title: string) => normalize(title).split(" ").map(stemWord).join(" ");
function sameSectionTitle(left: string, right: string): boolean {
  const a = normalize(left); const b = normalize(right);
  if (a === b) return true;
  // Fuzzy inflection matching is intentionally allowed only for descriptive multi-word headings.
  const aw = a.split(" "); const bw = b.split(" ");
  if (aw.length < 2 || bw.length < 2 || aw.length !== bw.length) return false;
  return sectionKey(a) === sectionKey(b) || aw.every((word, index) => word.slice(0, 4) === bw[index].slice(0, 4));
}

function parseMinutes(text: string, label: RegExp): number | null {
  const match = text.match(label); if (!match) return null;
  const hours = Number(match.groups?.hours ?? 0); const minutes = Number(match.groups?.minutes ?? match.groups?.number ?? 0);
  return hours * 60 + minutes || null;
}

const servingWords: Record<string, number> = {
  yhdelle: 1, kahdelle: 2, kolmelle: 3, neljälle: 4, viidelle: 5, kuudelle: 6,
  seitsemälle: 7, kahdeksalle: 8, yhdeksälle: 9, kymmenelle: 10,
  yhdelletoista: 11, kahdelletoista: 12,
};

function parseServings(text: string): number | null {
  const labelled = text.match(/(?:annoksia|annosmäärä)\s*:?\s*(\d+)/i);
  if (labelled) return Number(labelled[1]);
  const people = text.match(/\b(\d+|[a-zåäö]+)\s+(?:hengelle|henkilölle)\b/iu);
  if (!people) return null;
  return /^\d+$/.test(people[1]) ? Number(people[1]) : servingWords[people[1].toLocaleLowerCase("fi-FI")] ?? null;
}

const isMetadata = (line: string) => /^(annoksia|annosmäärä|valmisteluaika|kypsennysaika|kokonaisaika|lämpötila)\b/i.test(line) || parseServings(line) !== null;
const looksLikeSubheading = (block: DocumentBlock, major: Major | null): boolean => {
  if (!major || major === "notes" || headingType(block.text) || isMetadata(block.text)) return false;
  if (block.kind === "heading" || block.kind === "bold") return block.text.length <= 90;
  return /:$/.test(block.text) && block.text.length <= 70 && !/^\d/.test(block.text);
};

export function parseRecipeBlocks(blocks: DocumentBlock[], rawText: string, fileName: string): ImportedRecipe {
  const base = createEmptyRecipe();
  const usable = blocks.map((block) => ({ ...block, text: block.text.replace(/\s+/g, " ").trim() })).filter((block) => block.text);
  const titleIndex = usable.findIndex((block) => !headingType(block.text) && !isMetadata(block.text));
  const title = usable[titleIndex]?.text.replace(/^resepti:\s*/i, "") || fileName.replace(/\.docx$/i, "");
  const sections: RecipeSection[] = [];
  const unknown: string[] = [];
  const notes: string[] = [];
  let major: Major | null = null;
  let current: RecipeSection | null = null;

  const newSection = (sectionTitle = "") => {
    const found = major === "steps" ? sections.find((section) => sameSectionTitle(section.title, sectionTitle)) : undefined;
    if (found) { current = found; return found; }
    const section: RecipeSection = { id: createId(), title: sectionTitle.replace(/:$/, "").trim(), ingredients: [], instructionSteps: [], notes: "", sortOrder: sections.length };
    sections.push(section); current = section; return section;
  };
  const ensureSection = () => current ?? newSection("");

  usable.forEach((block, index) => {
    if (index === titleIndex) return;
    const nextMajor = headingType(block.text);
    if (nextMajor) { major = nextMajor; current = null; return; }
    if (isMetadata(block.text)) return;
    if (looksLikeSubheading(block, major)) { newSection(block.text); return; }
    if (major === "ingredients") ensureSection().ingredients.push(parseIngredientLine(block.text));
    else if (major === "steps") {
      const text = block.text.replace(/^\d+[.)]\s*/, "");
      ensureSection().instructionSteps.push({ id: createId(), text });
    } else if (major === "notes") notes.push(block.text);
    else unknown.push(block.text);
  });

  const nonEmptySections = sections.filter((section) => section.ingredients.length || section.instructionSteps.length || section.title);
  const safeSections = nonEmptySections.length ? nonEmptySections : base.sections;
  const flat = flattenSections(safeSections);
  const servings = parseServings(rawText);
  const prepMinutes = parseMinutes(rawText, /valmisteluaika\s*:?\s*(?:(?<hours>\d+)\s*(?:h|t))?\s*(?<minutes>\d+)?\s*min?/i);
  const cookTimeText = rawText.match(/kypsennysaika\s*:?\s*([^\r\n]+)/i)?.[1]?.trim() ?? "";
  const cookMinutes = parseDurationInput(cookTimeText);
  const total = parseMinutes(rawText, /kokonaisaika\s*:?\s*(?:(?<hours>\d+)\s*(?:h|t))?\s*(?<minutes>\d+)?\s*min?/i);
  const temperature = rawText.match(/lämpötila\s*:?\s*([^\n]+)/i)?.[1]?.trim() ?? "";
  return {
    ...base, title, sections: safeSections, ...flat, servings,
    prepMinutes, cookMinutes, cookTimeText, totalMinutes: total ?? (prepMinutes === null && cookMinutes === null ? null : (prepMinutes ?? 0) + (cookMinutes ?? 0)), temperature,
    notes: [...notes, ...(unknown.length ? ["Tunnistamaton sisältö:", ...unknown] : [])].join("\n"),
    originalText: rawText, source: fileName, sourceFile: fileName, selected: true,
  };
}

export function parseRecipeText(text: string, fileName: string): ImportedRecipe {
  const blocks: DocumentBlock[] = text.split(/\r?\n/).map((line) => ({ text: line.trim(), kind: "paragraph" as const })).filter((block) => block.text);
  return parseRecipeBlocks(blocks, text, fileName);
}

function htmlBlocks(document: Document): DocumentBlock[] {
  const blocks: DocumentBlock[] = [];
  document.body.querySelectorAll("h1,h2,h3,h4,h5,h6,p,li,tr").forEach((element) => {
    // A list paragraph nested in a table is represented by its table row once.
    if (element.matches("p,li") && element.closest("tr")) return;
    const text = element.matches("tr")
      ? Array.from(element.querySelectorAll(":scope > td, :scope > th")).map((cell) => cell.textContent?.trim()).filter(Boolean).join(" ")
      : element.textContent?.trim() ?? "";
    if (!text) return;
    const tag = element.tagName.toLowerCase();
    const kind: DocumentBlock["kind"] = tag.startsWith("h") ? "heading" : tag === "li" ? "list" : tag === "tr" ? "table" : element.querySelector("strong,b") ? "bold" : "paragraph";
    blocks.push({ text, kind, level: tag.startsWith("h") ? Number(tag.slice(1)) : undefined });
  });
  return blocks;
}

export async function importDocx(bytes: Uint8Array, fileName: string): Promise<ImportedRecipe> {
  const mammoth = await import("mammoth");
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  const [raw, html] = await Promise.all([
    mammoth.extractRawText({ arrayBuffer: buffer }),
    mammoth.convertToHtml({ arrayBuffer: buffer }, { convertImage: mammoth.images.imgElement(async (image) => ({ src: `data:${image.contentType};base64,${await image.read("base64")}` })) }),
  ]);
  const document = new DOMParser().parseFromString(html.value, "text/html");
  const recipe = parseRecipeBlocks(htmlBlocks(document), raw.value, fileName);
  const imageSources = Array.from(document.querySelectorAll("img")).map((image) => image.getAttribute("src")).filter((source): source is string => !!source?.startsWith("data:image/"));
  const images: RecipeImage[] = [];
  for (const [index, source] of imageSources.entries()) images.push(await prepareEmbeddedImage(source, `${fileName} – kuva ${index + 1}`, index === 0));
  return { ...recipe, images };
}
