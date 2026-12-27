import assert from "node:assert/strict";
import { dataPoint } from "./index.js";

const hit = dataPoint({ outcome: "ok", cpuTime: 3, wallTime: 9, exceptions: [], event: { request: { url: "https://b.example/posts?token=secret", method: "GET", cf: { colo: "ORD" } }, response: { status: 200 } } });
assert.equal(hit.blobs[2], "/posts");
assert.ok(!JSON.stringify(hit).includes("secret"));
assert.deepEqual(hit.doubles, [200, 3, 9, 0]);

const cron = dataPoint({ outcome: "exceededCpu", exceptions: [{ name: "Error" }], event: { cron: "* * * * *" } });
assert.deepEqual([cron.indexes[0], cron.blobs[5], cron.doubles[3]], ["cron", "Error", 1]);
console.log("tail: ok");
