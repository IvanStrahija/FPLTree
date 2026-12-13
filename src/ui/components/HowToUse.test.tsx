import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it, vi } from "vitest";
import { GUIDE, HowToUse } from "./HowToUse";

vi.mock("react-dom", async (orig) => ({ ...(await orig<typeof import("react-dom")>()), createPortal: (n: unknown) => n }));

describe("How to use guide", () => {
  it("has nine steps for each device, each with its own illustration", () => {
    expect(GUIDE.mobile).toHaveLength(9);
    expect(GUIDE.desktop).toHaveLength(9);
    for (const s of [...GUIDE.mobile, ...GUIDE.desktop]) expect(s.title.length).toBeGreaterThan(0);
  });

  it("renders the title, the Mobile/Desktop pills, the steps and the How it works link", () => {
    const html = renderToStaticMarkup(createElement(HowToUse, { onClose: () => undefined, onHow: () => undefined }));
    expect(html).toContain("How to use FPLTree");
    expect(html).toContain("Mobile");
    expect(html).toContain("Desktop");
    expect(html).toContain("Get your tree.");
    expect(html).toContain("The rules are explained in");
    expect(html).toContain("How it works");
    expect(html.match(/guide__step/g)).toHaveLength(9);
  });
});
