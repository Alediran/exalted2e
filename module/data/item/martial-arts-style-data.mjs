import { descriptionsField } from "./_shared/descriptions-field.mjs";

const fields = foundry.data.fields;

export const MA_ARMOR_LEVELS = ["none", "light", "medium", "heavy"];

export class MartialArtsStyleData extends foundry.abstract.TypeDataModel {

  /** Old items stored a yes/no `allowsArmor`. No maps to "none", yes to "heavy". */
  static migrateData(source) {
    if (source && "allowsArmor" in source) {
      if (source.armor === undefined) source.armor = source.allowsArmor === false ? "none" : "heavy";
      delete source.allowsArmor;
    }
    return super.migrateData?.(source) ?? source;
  }

  static defineSchema() {
    return {
      tier:            new fields.StringField({ initial: "terrestrial", blank: false, choices: ["terrestrial", "celestial", "sidereal"] }),
      nativeExaltType: new fields.StringField({ initial: "", blank: true }),
      weapons:         new fields.ArrayField(new fields.StringField({ blank: false })),
      // Heaviest armor the style allows: none, light, medium or heavy.
      armor:           new fields.StringField({ initial: "heavy", blank: false, choices: MA_ARMOR_LEVELS }),
      description:     new fields.HTMLField({ initial: "" }),
      descriptions:    descriptionsField()
    };
  }
}
