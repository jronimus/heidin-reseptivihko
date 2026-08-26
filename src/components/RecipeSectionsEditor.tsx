import { ArrowDown, ArrowUp, GripVertical, Plus, Trash2, X } from "lucide-react";
import type { Ingredient, MeasurementUnit, RecipeSection, RecipeStep } from "../types";
import { createIngredient, createSection, createStep } from "../data/defaultData";
import { moveItem } from "../lib/recipeUtils";
import { parseIngredientLine } from "../lib/recipeUtils";

interface Props {
  sections: RecipeSection[];
  units: MeasurementUnit[];
  onChange: (sections: RecipeSection[]) => void;
  onAddUnit: (name: string) => MeasurementUnit;
}

function UnitInput({ ingredient, units, onChange, onAddUnit }: { ingredient: Ingredient; units: MeasurementUnit[]; onChange: (patch: Partial<Ingredient>) => void; onAddUnit: (name: string) => MeasurementUnit }) {
  const listId = `units-${ingredient.id}`;
  const exact = units.find((unit) => unit.abbreviation.toLocaleLowerCase("fi-FI") === ingredient.unit.trim().toLocaleLowerCase("fi-FI"));
  const commit = () => {
    if (exact) onChange({ unitId: exact.id, unit: exact.abbreviation });
    else if (ingredient.unit.trim()) { const created = onAddUnit(ingredient.unit.trim()); onChange({ unitId: created.id, unit: created.abbreviation }); }
  };
  return <div className="unit-combobox"><input list={listId} value={ingredient.unit} onChange={(event) => { const value = event.target.value; const found = units.find((unit) => unit.abbreviation.toLocaleLowerCase("fi-FI") === value.toLocaleLowerCase("fi-FI")); onChange({ unit: value, unitId: found?.id ?? null }); }} placeholder="Yksikkö" aria-label="Yksikkö" /><datalist id={listId}>{[...units].sort((a, b) => a.sortOrder - b.sortOrder).map((unit) => <option key={unit.id} value={unit.abbreviation}>{unit.name}</option>)}</datalist>{ingredient.unit.trim() && !exact && <button type="button" onClick={commit} title="Lisää uusi yksikkö"><Plus /></button>}</div>;
}

export function RecipeSectionsEditor({ sections, units, onChange, onAddUnit }: Props) {
  const patchSection = (index: number, patch: Partial<RecipeSection>) => onChange(sections.map((section, itemIndex) => itemIndex === index ? { ...section, ...patch } : section));
  const changeIngredient = (sectionIndex: number, index: number, patch: Partial<Ingredient>) => {
    const section = sections[sectionIndex]; patchSection(sectionIndex, { ingredients: section.ingredients.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) });
  };
  const changeStep = (sectionIndex: number, index: number, patch: Partial<RecipeStep>) => {
    const section = sections[sectionIndex]; patchSection(sectionIndex, { instructionSteps: section.instructionSteps.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item) });
  };
  const moveStep = (sectionIndex: number, index: number, direction: -1 | 1) => {
    const section = sections[sectionIndex];
    patchSection(sectionIndex, { instructionSteps: moveItem(section.instructionSteps, index, direction) });
  };
  const moveIngredient = (sectionIndex: number, index: number, direction: -1 | 1) => {
    const section = sections[sectionIndex];
    patchSection(sectionIndex, { ingredients: moveItem(section.ingredients, index, direction) });
  };
  const insertStepAfter = (sectionIndex: number, index: number) => {
    const section = sections[sectionIndex];
    patchSection(sectionIndex, { instructionSteps: [...section.instructionSteps.slice(0, index + 1), createStep(), ...section.instructionSteps.slice(index + 1)] });
  };
  const moveSection = (index: number, direction: -1 | 1) => onChange(moveItem(sections, index, direction).map((section, sortOrder) => ({ ...section, sortOrder })));
  const moveIngredientTo = (from: number, ingredient: Ingredient, targetId: string) => onChange(sections.map((section, index) => index === from ? { ...section, ingredients: section.ingredients.filter((item) => item.id !== ingredient.id) } : section.id === targetId ? { ...section, ingredients: [...section.ingredients, ingredient] } : section));
  const moveStepTo = (from: number, step: RecipeStep, targetId: string) => onChange(sections.map((section, index) => index === from ? { ...section, instructionSteps: section.instructionSteps.filter((item) => item.id !== step.id) } : section.id === targetId ? { ...section, instructionSteps: [...section.instructionSteps, step] } : section));
  const mergePrevious = (index: number) => {
    if (index < 1) return; const previous = sections[index - 1]; const current = sections[index];
    onChange(sections.filter((_, itemIndex) => itemIndex !== index).map((section, itemIndex) => itemIndex === index - 1 ? { ...previous, ingredients: [...previous.ingredients, ...current.ingredients], instructionSteps: [...previous.instructionSteps, ...current.instructionSteps], notes: [previous.notes, current.notes].filter(Boolean).join("\n") } : section).map((section, sortOrder) => ({ ...section, sortOrder })));
  };

  return <div className="section-editor-list">{sections.map((section, sectionIndex) => <article className="recipe-section-editor" key={section.id}>
    <header><GripVertical /><input value={section.title} onChange={(event) => patchSection(sectionIndex, { title: event.target.value })} placeholder={sections.length === 1 ? "Osion nimi (valinnainen)" : "Esimerkiksi Pohja tai Täyte"} aria-label={`Osion ${sectionIndex + 1} nimi`} /><div className="section-header-actions">{sectionIndex > 0 && <button type="button" className="mini-text-button" onClick={() => mergePrevious(sectionIndex)}>Yhdistä edelliseen</button>}<button type="button" className="mini-text-button" onClick={() => onChange([...sections.slice(0, sectionIndex + 1), createSection("", sectionIndex + 1), ...sections.slice(sectionIndex + 1)].map((item, sortOrder) => ({ ...item, sortOrder })))}>Jaa tästä</button><div className="row-buttons"><button type="button" onClick={() => moveSection(sectionIndex, -1)} disabled={sectionIndex === 0} aria-label="Siirrä osio ylöspäin"><ArrowUp /></button><button type="button" onClick={() => moveSection(sectionIndex, 1)} disabled={sectionIndex === sections.length - 1} aria-label="Siirrä osio alaspäin"><ArrowDown /></button><button type="button" className="danger-text" onClick={() => onChange(sections.filter((_, index) => index !== sectionIndex))} disabled={sections.length === 1} aria-label="Poista osio"><Trash2 /></button></div></div></header>
    <div className="section-editor-columns"><fieldset><legend>Ainekset</legend>{section.ingredients.map((ingredient, index) => <div className="section-ingredient-row" key={ingredient.id}><input inputMode="decimal" value={ingredient.quantityText} onChange={(event) => { const value = event.target.value; if (value === "" || /^\d+(?:[.,]\d*)?$/.test(value)) changeIngredient(sectionIndex, index, { quantityText: value, amount: value === "" ? null : Number(value.replace(",", ".")) }); }} placeholder="Määrä" aria-label={`Aineksen ${index + 1} määrä`} /><UnitInput ingredient={ingredient} units={units} onAddUnit={onAddUnit} onChange={(value) => changeIngredient(sectionIndex, index, value)} /><input value={ingredient.name} onChange={(event) => changeIngredient(sectionIndex, index, { name: event.target.value })} placeholder="Ainesosa" aria-label={`Ainesosa ${index + 1}`} /><input value={ingredient.note} onChange={(event) => changeIngredient(sectionIndex, index, { note: event.target.value })} placeholder="Lisätieto" aria-label={`Aineksen ${index + 1} lisätieto`} /><button type="button" onClick={() => moveIngredient(sectionIndex, index, -1)} disabled={index === 0} aria-label="Siirrä ainesosa ylemmäs"><ArrowUp /></button><button type="button" onClick={() => moveIngredient(sectionIndex, index, 1)} disabled={index === section.ingredients.length - 1} aria-label="Siirrä ainesosa alemmas"><ArrowDown /></button><button type="button" title="Muuta valmistusvaiheeksi" onClick={() => { patchSection(sectionIndex, { ingredients: section.ingredients.filter((_, itemIndex) => itemIndex !== index), instructionSteps: [...section.instructionSteps, createStep([ingredient.quantityText, ingredient.unit, ingredient.name, ingredient.note].filter(Boolean).join(" "))] }); }}>→</button><button type="button" onClick={() => patchSection(sectionIndex, { ingredients: section.ingredients.filter((_, itemIndex) => itemIndex !== index) })} aria-label="Poista ainesosa"><X /></button>{sections.length > 1 && <select className="item-section-move" value={section.id} onChange={(event) => moveIngredientTo(sectionIndex, ingredient, event.target.value)} aria-label="Siirrä ainesosa osioon">{sections.map((target) => <option key={target.id} value={target.id}>{target.title || `Osio ${target.sortOrder + 1}`}</option>)}</select>}</div>)}<button type="button" className="text-button" onClick={() => patchSection(sectionIndex, { ingredients: [...section.ingredients, createIngredient()] })}><Plus /> Lisää ainesosa</button></fieldset>
      <fieldset><legend>Valmistus</legend>{section.instructionSteps.map((step, index) => <div className="section-step-row" key={step.id}><strong>{index + 1}</strong><textarea rows={2} value={step.text} onChange={(event) => changeStep(sectionIndex, index, { text: event.target.value })} placeholder="Työvaihe…" /><button type="button" onClick={() => moveStep(sectionIndex, index, -1)} disabled={index === 0} aria-label="Siirrä työvaihe ylöspäin"><ArrowUp /></button><button type="button" onClick={() => moveStep(sectionIndex, index, 1)} disabled={index === section.instructionSteps.length - 1} aria-label="Siirrä työvaihe alaspäin"><ArrowDown /></button><button type="button" title="Lisää uusi vaihe tämän jälkeen" onClick={() => insertStepAfter(sectionIndex, index)} aria-label={`Lisää vaihe kohdan ${index + 1} jälkeen`}><Plus /></button><button type="button" title="Muuta ainesosaksi" onClick={() => patchSection(sectionIndex, { instructionSteps: section.instructionSteps.filter((_, itemIndex) => itemIndex !== index), ingredients: [...section.ingredients, parseIngredientLine(step.text)] })}>←</button><button type="button" onClick={() => patchSection(sectionIndex, { instructionSteps: section.instructionSteps.filter((_, itemIndex) => itemIndex !== index) })} aria-label="Poista työvaihe"><X /></button>{sections.length > 1 && <select className="item-section-move" value={section.id} onChange={(event) => moveStepTo(sectionIndex, step, event.target.value)} aria-label="Siirrä työvaihe osioon">{sections.map((target) => <option key={target.id} value={target.id}>{target.title || `Osio ${target.sortOrder + 1}`}</option>)}</select>}</div>)}<button type="button" className="text-button" onClick={() => patchSection(sectionIndex, { instructionSteps: [...section.instructionSteps, createStep()] })}><Plus /> Lisää vaihe</button></fieldset></div>
    <label className="section-notes"><span>Osion huomio</span><input value={section.notes} onChange={(event) => patchSection(sectionIndex, { notes: event.target.value })} placeholder="Valinnainen huomio juuri tähän osioon" /></label>
  </article>)}<button type="button" className="add-row-button" onClick={() => onChange([...sections, createSection("", sections.length)])}><Plus /> Lisää uusi osio</button></div>;
}
