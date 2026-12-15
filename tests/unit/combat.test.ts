import { describe, expect, it } from "vitest";
import {
  attack,
  createTeachingBattle,
  getCurrentActor,
  getTurnTimeline,
  inspect,
  partySwap
} from "../../src/combat";

describe("teaching battle", () => {
  it("starts with Kael ready and a visible turn timeline", () => {
    const battle = createTeachingBattle();

    expect(getCurrentActor(battle).name).toBe("Kael");
    expect(getTurnTimeline(battle).map((combatant) => combatant.name)).toEqual([
      "Kael",
      "Skitterfin",
      "Maera",
      "Orun"
    ]);
  });

  it("uses action delay after an attack instead of round-robin turns", () => {
    const battle = attack(createTeachingBattle());

    expect(battle.combatants.find((combatant) => combatant.id === "skitterfin")?.hp).toBe(12);
    expect(getCurrentActor(battle).name).toBe("Skitterfin");
  });

  it("makes party swap a low-delay action that changes the active party member", () => {
    const battle = partySwap(createTeachingBattle(), "orun");

    expect(battle.combatants.find((combatant) => combatant.id === "orun")?.active).toBe(true);
    expect(getCurrentActor(battle).name).toBe("Skitterfin");
    expect(getTurnTimeline(battle).map((combatant) => combatant.name)).toContain("Kael");
  });

  it("reveals inspect hints through the command menu", () => {
    const battle = inspect(createTeachingBattle());

    expect(battle.inspected).toContain("skitterfin");
    expect(battle.log[0]).toContain("Kael can catch it");
  });
});

describe("combat action boundaries", () => {
  it("takes the enemy turn against the active party member without mutating the input", () => {
    const enemyTurn = partySwap(createTeachingBattle(), "orun");
    expect(getCurrentActor(enemyTurn).id).toBe("skitterfin");
    const orun = enemyTurn.combatants.find((combatant) => combatant.id === "orun");
    const next = attack(enemyTurn);
    expect(orun).toBeDefined();
    expect(next.combatants.find((combatant) => combatant.id === "orun")?.hp).toBe(
      orun!.hp - 7
    );
    expect(next.log[0]).toMatch(/Skitterfin snaps at Orun/);
    expect(enemyTurn.log[0]).not.toMatch(/snaps/);
    const withoutTarget = {
      ...enemyTurn,
      combatants: enemyTurn.combatants.map((combatant) =>
        combatant.side === "party" ? { ...combatant, active: false } : combatant
      )
    };
    expect(attack(withoutTarget)).toBe(withoutTarget);
  });

  it("keeps the inspect entry unique and leaves completed battles unchanged", () => {
    const inspected = inspect(inspect(createTeachingBattle()));
    expect(inspected.inspected).toEqual(["skitterfin"]);
    const finished = { ...inspected, won: true };
    expect(attack(finished)).toBe(finished);
    const noTarget = {
      ...inspected,
      combatants: inspected.combatants.filter((combatant) => combatant.side !== "enemy")
    };
    expect(attack(noTarget)).toBe(noTarget);
    expect(inspect(noTarget)).toBe(noTarget);
  });
});
