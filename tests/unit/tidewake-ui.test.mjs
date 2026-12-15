import { JSDOM } from "jsdom";
import { afterEach, expect, test, vi } from "vitest";

const gpu = vi.hoisted(() => ({ size: vi.fn(), render: vi.fn() }));
vi.mock("three", async (original) => {
  const actual = await original();
  return {
    ...actual,
    WebGLRenderer: class {
      shadowMap = {};
      setPixelRatio() {}
      setClearColor() {}
      setSize = gpu.size;
      render = gpu.render;
    },
  };
});

let dom;
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  dom?.window.close();
});

const snapshot = (position, fields = {}) => ({
  scenePosition: position,
  defeatedEncounters: [],
  partyHp: { kael: 40, maera: 32, orun: 48 },
  echoShards: 0,
  unlockedNodes: [],
  ...fields,
});

async function open({ saved, suspended = false } = {}) {
  vi.resetModules();
  gpu.size.mockClear();
  gpu.render.mockClear();
  dom = new JSDOM('<div id="app"></div>', { url: "http://127.0.0.1/" });
  const { window } = dom;
  const { document, localStorage } = window;
  if (saved)
    localStorage.setItem(
      "tidewake-save",
      typeof saved === "string" ? saved : JSON.stringify(saved),
    );
  const canvas = window.HTMLCanvasElement.prototype;
  canvas.getBoundingClientRect = () => ({
    width: 900,
    height: 700,
    left: 0,
    top: 0,
    right: 900,
    bottom: 700,
  });
  let now = 100,
    frame;
  const nodes = [],
    gains = [];
  const resume = vi.fn();
  class Audio {
    currentTime = 0;
    state = suspended ? "suspended" : "running";
    async resume() {
      resume();
      this.state = "running";
    }
    createOscillator() {
      const node = {
        frequency: {},
        connect() {},
        start: vi.fn(),
        stop: vi.fn(),
        disconnect: vi.fn(),
      };
      nodes.push(node);
      return node;
    }
    createGain() {
      const result = {
        gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} },
        connect() {},
        disconnect: vi.fn(),
      };
      gains.push(result);
      return result;
    }
  }
  vi.spyOn(performance, "now").mockImplementation(() => now);
  for (const [key, value] of Object.entries({
    window,
    document,
    localStorage,
    AudioContext: Audio,
    HTMLElement: window.HTMLElement,
    requestAnimationFrame(callback) {
      frame = callback;
    },
  }))
    vi.stubGlobal(key, value);
  await import("../../src/main");
  const $ = (s) => document.querySelector(s);
  const tid = (id) => $(`[data-testid="${id}"]`);
  return {
    $,
    tid,
    window,
    nodes,
    gains,
    resume,
    click(s) {
      $(s).click();
    },
    key(code, event = "keydown") {
      window.dispatchEvent(new window.KeyboardEvent(event, { code }));
    },
    pointer(x, y) {
      $("canvas").dispatchEvent(
        new window.PointerEvent("pointerdown", { clientX: x, clientY: y }),
      );
    },
    tick(n = 1) {
      for (let i = 0; i < n; i++) frame((now += 80));
    },
    save() {
      return JSON.parse(localStorage.getItem("tidewake-save"));
    },
  };
}
async function settle() {
  for (let i = 0; i < 8; i++) await Promise.resolve();
}

test("walking and click destinations drive the actual scene and camera; audio is opt-in", async () => {
  const game = await open({ saved: "bad snapshot", suspended: true });
  expect(game.tid("camera-volume").textContent).toMatch(/Village Square/);
  expect(gpu.size).toHaveBeenCalledWith(
    expect.any(Number),
    expect.any(Number),
    false,
  );
  for (const code of [
    "KeyW",
    "KeyS",
    "KeyA",
    "KeyD",
    "ArrowUp",
    "ArrowDown",
    "ArrowLeft",
    "ArrowRight",
  ]) {
    game.key(code);
    game.tick();
    game.key(code, "keyup");
  }
  game.key("ArrowRight");
  game.tick(32);
  game.key("ArrowRight", "keyup");
  expect(game.tid("camera-volume").textContent).toMatch(/Beach Bend/);
  game.tick();
  // The pointer ray needs the current scene camera matrices. Rendering in
  // this fixture can update them without requiring the GPU.
  const scene = gpu.render.mock.calls.at(-1)[0];
  const camera = gpu.render.mock.calls.at(-1)[1];
  scene.updateMatrixWorld();
  camera.updateMatrixWorld();
  game.pointer(450, 350);
  game.tick(10);
  game.window.dispatchEvent(new game.window.Event("resize"));
  expect(gpu.render).toHaveBeenCalled();
  expect(game.nodes).toHaveLength(0);
  game.click("[data-testid='audio-toggle']");
  await settle();
  expect(game.resume).toHaveBeenCalledOnce();
  expect(game.tid("audio-toggle").textContent).toBe("Audio On");
  expect(game.nodes.some((osc) => osc.frequency.value === 146.8)).toBe(true);
  game.click("[data-testid='audio-toggle']");
  await settle();
  expect(game.tid("audio-toggle").textContent).toBe("Audio Off");
  expect(game.nodes[0].disconnect).toHaveBeenCalledOnce();
});

test("inspect the live battle, swap either ally, win once, spend the shard and save at the tide", async () => {
  const game = await open({ saved: snapshot({ x: -0.6, z: -1.8 }) });
  const battle = game.tid("battle-panel");
  game.click("[data-testid='audio-toggle']");
  await settle();
  game.key("KeyE");
  await settle();
  expect(battle.hidden).toBe(false);
  expect(game.tid("turn-timeline").textContent).toMatch(/Kael/);
  game.click('[data-command="swap-orun"]');
  expect(game.tid("combatant-orun").classList.contains("active")).toBe(true);
  game.click('[data-command="swap-maera"]');
  game.click('[data-command="inspect"]');
  expect(game.tid("battle-log").textContent).toMatch(/Kael can catch it/);
  game.tick();
  expect(game.nodes.some((osc) => osc.frequency.value === 98)).toBe(true);
  for (let i = 0; i < 12 && !battle.hidden; i++)
    game.click('[data-command="attack"]');
  await settle();
  expect(battle.hidden).toBe(true);
  expect(game.tid("echo-shards").textContent).toBe("Echo Shards: 1");
  game.click("[data-node='quick-step']");
  expect(game.tid("board-status").textContent).toMatch(/quick-step/);
  game.key("KeyE");
  expect(battle.hidden).toBe(true);
  game.key("KeyA");
  game.tick(32);
  game.key("KeyA", "keyup");
  game.key("KeyS");
  game.tick(9);
  game.key("KeyS", "keyup");
  game.key("KeyE");
  await settle();
  expect(game.save()).toMatchObject({
    echoShards: 0,
    unlockedNodes: ["quick-step"],
    defeatedEncounters: ["skitterfin"],
  });
  expect(game.nodes.some((osc) => osc.frequency.value === 880)).toBe(true);
  expect(
    game.nodes.find((osc) => osc.frequency.value === 98).disconnect,
  ).toHaveBeenCalled();
});

test("valid saves restore scene and board, and a duplicate battle loop is not started", async () => {
  const game = await open({
    saved: snapshot(
      { x: -16.2, z: 2.4 },
      { echoShards: 2, unlockedNodes: ["quick-step"] },
    ),
  });
  game.key("KeyM");
  const board = game.tid("board-panel");
  const visible = !board.hidden;
  game.key("KeyM");
  expect(!board.hidden).not.toBe(visible);
  expect(game.tid("echo-shards").textContent).toBe("Echo Shards: 2");
  expect(game.$("[data-node='quick-step']").disabled).toBe(true);
  game.key("KeyE");
  expect(game.save().unlockedNodes).toEqual(["quick-step"]);
  const { TidewakeAudio } = await import("../../src/audio");
  const audio = new TidewakeAudio();
  expect(audio.isMuted).toBe(true);
  await audio.startBattleLoop();
  await audio.toggle();
  expect(audio.isMuted).toBe(false);
  await audio.startBattleLoop();
  await audio.startBattleLoop();
  expect(game.nodes.filter((osc) => osc.frequency.value === 98)).toHaveLength(
    1,
  );
  await audio.toggle();
  expect(
    game.nodes.find((osc) => osc.frequency.value === 98).stop,
  ).toHaveBeenCalledOnce();
});

test("invalid save shapes fall back without changing the authored save parser's stored input", async () => {
  const game = await open({
    saved: '{"scenePosition":{"x":1,"z":2},"unlockedNodes":true}',
  });
  expect(game.tid("board-status").textContent).toBe("Choose a first node.");
  expect(game.save().unlockedNodes).toBe(true);
});

test("a new run starts without a save and ignores stale battle controls", async () => {
  const game = await open();
  expect(game.save()).toBeNull();
  expect(game.tid("camera-volume").textContent).toMatch(/Village Square/);
  expect(game.tid("battle-panel").hidden).toBe(true);
  const log = game.tid("battle-log").textContent;
  game.click('[data-command="attack"]');
  game.click('[data-command="inspect"]');
  game.click('[data-command="swap-orun"]');
  expect(game.tid("battle-panel").hidden).toBe(true);
  expect(game.tid("battle-log").textContent).toBe(log);
  expect(game.save()).toBeNull();
});

test("rapid mute and unmute reuse a single ambient oscillator", async () => {
  const game = await open({ suspended: true });
  const { TidewakeAudio } = await import("../../src/audio");
  const audio = new TidewakeAudio();
  await Promise.all([audio.toggle(), audio.toggle(), audio.toggle()]);
  const ambient = game.nodes.filter((oscillator) => oscillator.frequency.value === 146.8);
  expect(audio.isMuted).toBe(false);
  expect(ambient).toHaveLength(1);
  expect(ambient[0].start).toHaveBeenCalledOnce();
  await audio.toggle();
  expect(ambient[0].stop).toHaveBeenCalledOnce();
  expect(ambient[0].disconnect).toHaveBeenCalledOnce();
});
