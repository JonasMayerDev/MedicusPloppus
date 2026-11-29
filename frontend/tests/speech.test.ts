import { strict as assert } from "node:assert";
import { test } from "node:test";
import { cleanSpeech } from "../src/speech";

test("special characters are removed from spoken text", () => {
  assert.equal(cleanSpeech("*sighs* \"Well\" (honestly) it's #bad!"), "sighs Well honestly it's bad!");
  assert.equal(cleanSpeech("„Hallo“, sagt sie – ganz ruhig…"), "Hallo, sagt sie, ganz ruhig,");
  assert.equal(cleanSpeech("Is it bad? I don’t know: maybe; maybe not."), "Is it bad? I don't know, maybe, maybe not.");
});

test("words, numbers and sentence punctuation stay readable", () => {
  assert.equal(cleanSpeech("It itches 7/10 — a follow-up?"), "It itches 7 10, a follow up?");
  assert.equal(cleanSpeech("Hello.How are you?Fine,thanks"), "Hello. How are you? Fine, thanks");
  assert.equal(cleanSpeech("Temperature 36.6 degrees"), "Temperature 36.6 degrees");
  assert.equal(cleanSpeech("  ... okay ,  sure !! "), "okay, sure!!");
  assert.equal(cleanSpeech("Grüß Gott, Mamma mia!"), "Grüß Gott, Mamma mia!");
});
