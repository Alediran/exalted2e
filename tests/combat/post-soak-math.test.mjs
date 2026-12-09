// The defender's per-mote post-soak spend: when it is offered and how the motes are split.
import { describe, it, expect } from "vitest";
import { postSoakMoteOffer, splitMoteSpend } from "../../module/combat/post-soak-math.mjs";

const base = { rate: 2, scaledPostSoakPool: 6, peripheral: 3, personal: 4 };

describe("postSoakMoteOffer", () => {
  it("offers the spend with a cap of the smaller of motes and pool", () => {
    expect(postSoakMoteOffer(base)).toEqual({ rate: 2, damage: 6, periAvail: 3, persAvail: 4, available: 7, maxSpend: 6 });
    expect(postSoakMoteOffer({ ...base, scaledPostSoakPool: 20 }).maxSpend).toBe(7);
  });
  it("offers nothing without a rate, a post-soak pool or motes", () => {
    expect(postSoakMoteOffer({ ...base, rate: 0 })).toBeNull();
    expect(postSoakMoteOffer({ ...base, scaledPostSoakPool: 0 })).toBeNull();
    expect(postSoakMoteOffer({ ...base, peripheral: 0, personal: 0 })).toBeNull();
    expect(postSoakMoteOffer({})).toBeNull();
  });
  it("treats missing mote values as zero", () => {
    expect(postSoakMoteOffer({ rate: 1, scaledPostSoakPool: 3, personal: 2 })).toMatchObject({ periAvail: 0, persAvail: 2, maxSpend: 2 });
  });
});

describe("splitMoteSpend", () => {
  it("spends peripheral first, then personal", () => {
    expect(splitMoteSpend(2, 3)).toEqual({ peripheral: 2, personal: 0 });
    expect(splitMoteSpend(5, 3)).toEqual({ peripheral: 3, personal: 2 });
    expect(splitMoteSpend(0, 3)).toEqual({ peripheral: 0, personal: 0 });
  });
});
