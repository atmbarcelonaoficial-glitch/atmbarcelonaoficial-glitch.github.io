import assert from "node:assert/strict";
import test from "node:test";
import { avatarInitial } from "../app/lib/emma-avatar.ts";

test("the avatar uses the initial of the name, including accents", () => {
  assert.equal(avatarInitial({ name: "  èlia Serra ", email: "test@exemple.cat" }), "È");
  assert.equal(avatarInitial({ name: "e\u0300lia", email: "test@exemple.cat" }), "È");
});

test("the avatar falls back to the email when there is no name", () => {
  assert.equal(avatarInitial({ name: " ", email: "alex@exemple.cat" }), "A");
  assert.equal(avatarInitial({ email: "" }), "?");
});
