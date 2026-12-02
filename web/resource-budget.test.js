import test from "node:test";
import assert from "node:assert/strict";
import { createResourcePlan, splitIntoTimeChunks } from "./resource-budget.js";

test("routes tasks that fit the server safe RAM budget to a worker", () => {
  const plan = createResourcePlan({ availableRamMb: 4096, taskRamMb: 512 });
  assert.equal(plan.executionTarget, "server-worker");
  assert.equal(plan.serverUsableRamMb, 3584);
});

test("splits tasks larger than the per-worker RAM ceiling", () => {
  const plan = createResourcePlan({ availableRamMb: 8192, taskRamMb: 2048 });
  assert.equal(plan.executionTarget, "split-task");
});

test("uses user device only when explicit opt-in and enough memory exist", () => {
  const noConsent = createResourcePlan({
    availableRamMb: 512, taskRamMb: 1024, userDeviceOptIn: false, userDeviceRamMb: 8192
  });
  assert.notEqual(noConsent.executionTarget, "user-device-opt-in");
  const consented = createResourcePlan({
    availableRamMb: 512, taskRamMb: 1024, userDeviceOptIn: true, userDeviceRamMb: 4096
  });
  assert.equal(consented.executionTarget, "user-device-opt-in");
});

test("defers tasks when neither server nor opted-in device can safely run them", () => {
  const plan = createResourcePlan({
    availableRamMb: 512, taskRamMb: 1024, userDeviceOptIn: true, userDeviceRamMb: 900
  });
  assert.equal(plan.executionTarget, "defer-or-reduce");
});

test("splits long videos into bounded chunks with a small overlap", () => {
  const chunks = splitIntoTimeChunks(300, { chunkSeconds: 120, overlapSeconds: 2 });
  assert.deepEqual(chunks.map(c => [c.start, c.end]), [[0, 120], [118, 238], [236, 300]]);
});

test("rejects invalid memory and chunk settings", () => {
  assert.throws(() => createResourcePlan({ availableRamMb: -1, taskRamMb: 100 }), TypeError);
  assert.throws(() => splitIntoTimeChunks(100, { chunkSeconds: 10, overlapSeconds: 10 }), TypeError);
});
