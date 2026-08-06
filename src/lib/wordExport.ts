import { AlignmentType, Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } from "docx";
import type { Recipe } from "../types";
import { saveDocumentBytes } from "./storage";

const safeFileName = (value: string) => value.replace(/[<>:"/\\|?*]/g, "-").trim() || "Resepti";

export async function exportRecipeDocx(recipe: Recipe): Promise<string | null> {
  const children: (Paragraph | Table)[] = [
    new Paragraph({ text: recipe.title, heading: HeadingLevel.TITLE, alignment: AlignmentType.CENTER }),
    ...(recipe.description ? [new Paragraph({ children: [new TextRun({ text: recipe.description, italics: true })], alignment: AlignmentType.CENTER })] : []),
    new Paragraph({ text: [recipe.servings ? `${recipe.servings} annosta` : "", recipe.totalMinutes ? `${recipe.totalMinutes} min` : "", recipe.temperature].filter(Boolean).join(" · "), alignment: AlignmentType.CENTER }),
  ];
  recipe.sections.forEach((section, index) => {
    const title = section.title || (recipe.sections.length > 1 ? `Osio ${index + 1}` : "");
    if (title) children.push(new Paragraph({ text: title, heading: HeadingLevel.HEADING_1 }));
    if (section.ingredients.length) {
      children.push(new Paragraph({ text: "Ainekset", heading: HeadingLevel.HEADING_2 }));
      children.push(new Table({ width: { size: 100, type: WidthType.PERCENTAGE }, rows: section.ingredients.filter((item) => item.name).map((ingredient) => new TableRow({ children: [new TableCell({ width: { size: 25, type: WidthType.PERCENTAGE }, children: [new Paragraph(`${ingredient.quantityText} ${ingredient.unit}`.trim())] }), new TableCell({ width: { size: 75, type: WidthType.PERCENTAGE }, children: [new Paragraph(`${ingredient.name}${ingredient.note ? ` – ${ingredient.note}` : ""}`)] })] })) }));
    }
    if (section.instructionSteps.length) {
      children.push(new Paragraph({ text: "Valmistus", heading: HeadingLevel.HEADING_2 }));
      section.instructionSteps.filter((step) => step.text).forEach((step) => children.push(new Paragraph({ text: step.text, numbering: { reference: "vaiheet", level: 0 } })));
    }
    if (section.notes) children.push(new Paragraph({ children: [new TextRun({ text: section.notes, italics: true })] }));
  });
  if (recipe.notes) children.push(new Paragraph({ text: "Muistiinpanot", heading: HeadingLevel.HEADING_1 }), new Paragraph(recipe.notes));
  if (recipe.source) children.push(new Paragraph({ children: [new TextRun({ text: "Lähde: ", bold: true }), new TextRun(recipe.source)] }));
  const document = new Document({ numbering: { config: [{ reference: "vaiheet", levels: [{ level: 0, format: "decimal", text: "%1.", alignment: AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] }, sections: [{ properties: {}, children }] });
  const blob = await Packer.toBlob(document); return saveDocumentBytes(new Uint8Array(await blob.arrayBuffer()), `${safeFileName(recipe.title)}.docx`);
}
