import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("App", () => {
  it("renders the KasFlow heading", () => {
    render(<App />);

    expect(
      screen.getByRole("heading", { name: "KasFlow", level: 1 }),
    ).toBeInTheDocument();
  });
});
