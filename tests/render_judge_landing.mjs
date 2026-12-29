// Actual public first render; no personal diary or network side effects.
import assert from "node:assert/strict";
import React from "../frontend/node_modules/react/index.js";
import { renderToStaticMarkup } from "../frontend/node_modules/react-dom/server.node.js";
import { LandingPage } from "../frontend/src/pages/LandingPage.tsx";
import { SAMPLE_DAYS, findSampleEvidence, sampleLetter } from "../frontend/src/data/landingSamples.ts";
globalThis.fetch = () => { throw new Error("The sample first render must not fetch"); };
const html = renderToStaticMarkup(React.createElement(LandingPage));
assert.match(html, /id="sample-ask"/);
assert.match(html, /id="sample-letter"/);
assert.match(html, /Local keyword lookup over public samples/);
assert.match(html, /Rohan ke saath cutting chai pi/);
assert.equal(findSampleEvidence("Cleopatra").length, 0);
const matches = findSampleEvidence("Who called Baa?");
assert.ok(matches.length);
for (const {day,evidence} of matches) assert.ok(day.transcript.includes(evidence.quote));
const letter=sampleLetter(["gu","mix"],"gu");
assert.equal(letter.days.length,2);assert.ok(letter.text.includes(SAMPLE_DAYS[0].evidence[0].quote));
assert.ok(letter.text.includes(SAMPLE_DAYS[2].evidence[0].quote));
