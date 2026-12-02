import { describe, it, expect } from "vitest";
import { CommandData } from "../../../module/data/item/command-data.mjs";
import { CultData } from "../../../module/data/item/cult-data.mjs";
import { FollowersData } from "../../../module/data/item/followers-data.mjs";
import { HearthstoneData } from "../../../module/data/item/hearthstone-data.mjs";
import { MeritFlawData } from "../../../module/data/item/meritflaw-data.mjs";
import { ThaummArtData } from "../../../module/data/item/thaum-art-data.mjs";
import { UrgeData } from "../../../module/data/item/urge-data.mjs";

const keys = (s) => Object.keys(s).sort();

describe("CommandData.defineSchema", () => {
  const s = CommandData.defineSchema();
  it("declares its keys and blank text defaults", () => {
    expect(keys(s)).toEqual(["backgroundId", "description", "descriptions", "unitType"]);
    for (const k of ["backgroundId", "unitType", "description"])
      expect(s[k].options).toMatchObject({ blank: true, initial: "" });
  });
});

describe("CultData.defineSchema", () => {
  const s = CultData.defineSchema();
  it("declares its keys and blank text defaults", () => {
    expect(keys(s)).toEqual(["backgroundId", "description", "descriptions"]);
    for (const k of ["backgroundId", "description"])
      expect(s[k].options).toMatchObject({ blank: true, initial: "" });
  });
});

describe("FollowersData.defineSchema", () => {
  const s = FollowersData.defineSchema();
  it("declares its keys and blank text defaults", () => {
    expect(keys(s)).toEqual(["backgroundId", "description", "descriptions", "followerType"]);
    for (const k of ["backgroundId", "followerType", "description"])
      expect(s[k].options).toMatchObject({ blank: true, initial: "" });
  });
});

describe("HearthstoneData.defineSchema", () => {
  const s = HearthstoneData.defineSchema();
  it("declares its keys", () => {
    expect(keys(s)).toEqual(["description", "descriptions", "hearthstoneType", "rating"]);
    expect(s.hearthstoneType.options).toMatchObject({ initial: "", blank: true });
  });
  it("rating is a 1-5 integer defaulting to 1", () => {
    expect(s.rating.options).toMatchObject({ initial: 1, min: 1, max: 5, integer: true });
  });
});

describe("MeritFlawData.defineSchema", () => {
  const s = MeritFlawData.defineSchema();
  it("declares its keys", () => {
    expect(keys(s)).toEqual(["description", "descriptions", "meritFlawType", "value"]);
  });
  it("is a merit by default and only accepts merit or flaw", () => {
    expect(s.meritFlawType.options).toMatchObject({ initial: "merit", choices: ["merit", "flaw"] });
  });
  it("value is a 1-5 integer defaulting to 1", () => {
    expect(s.value.options).toMatchObject({ initial: 1, min: 1, max: 5, integer: true });
  });
});

describe("ThaummArtData.defineSchema", () => {
  const s = ThaummArtData.defineSchema();
  it("declares its keys", () => {
    expect(keys(s)).toEqual(["artName", "degree", "description", "descriptions"]);
    expect(s.artName.options).toMatchObject({ required: true, initial: "", blank: true });
  });
  it("degree is a 1-3 integer defaulting to 1", () => {
    expect(s.degree.options).toMatchObject({ required: true, initial: 1, min: 1, max: 3, integer: true });
  });
});

describe("UrgeData.defineSchema", () => {
  it("declares description and descriptions only", () => {
    const s = UrgeData.defineSchema();
    expect(keys(s)).toEqual(["description", "descriptions"]);
    expect(s.description.options.initial).toBe("");
  });
});
