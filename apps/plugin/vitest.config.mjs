/** Vitest config — plain object so `npx vitest` works without local vitest install */
export default {
  test: {
    environment: "node",
    include: ["ui-src/**/*.test.ts"],
  },
};
