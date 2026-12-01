import { refusedUpdate } from "../refused.mjs";

describe("a build signed by a key the app does not trust", () => {
  refusedUpdate();
});
