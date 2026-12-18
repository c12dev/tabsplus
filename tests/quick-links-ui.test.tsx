import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { SaveLinkForm } from "../src/SaveLinkPrompt";
import { QuickLinksSection } from "../src/QuickLinksSection";
import type { QuickLink, QuickLinkCategory, QuickLinksState } from "../src/quick-links.js";

afterEach(cleanup);

describe("SaveLinkForm category prompt", () => {
  const categories: QuickLinkCategory[] = [
    { id: "cat-work", name: "Work", collapsed: false },
    { id: "cat-read", name: "Reading", collapsed: true },
  ];
  const existingLinks: QuickLink[] = [
    { id: "l1", title: "GitHub", url: "https://github.com/", categoryId: "cat-work" },
  ];

  it("pre-fills title and URL, defaults to No category, and submits cleanly", () => {
    const onSubmit = vi.fn();
    render(
      <SaveLinkForm
        initialTitle="MDN Web Docs"
        initialUrl="https://developer.mozilla.org/"
        categories={categories}
        existingLinks={existingLinks}
        onSubmit={onSubmit}
      />,
    );

    expect((screen.getByLabelText("Title") as HTMLInputElement).value).toBe("MDN Web Docs");
    expect((screen.getByLabelText("URL") as HTMLInputElement).value).toBe("https://developer.mozilla.org/");
    expect((screen.getByLabelText("Category") as HTMLSelectElement).value).toBe("");

    fireEvent.click(screen.getByRole("button", { name: "Save to Quick Links" }));
    expect(onSubmit).toHaveBeenCalledWith({
      id: null,
      title: "MDN Web Docs",
      url: "https://developer.mozilla.org/",
      categoryId: null,
      newCategoryName: undefined,
    });
  });

  it("allows selecting an existing category or creating a brand-new category inline", () => {
    const onSubmit = vi.fn();
    render(
      <SaveLinkForm
        initialTitle="Figma"
        initialUrl="https://figma.com/"
        categories={categories}
        existingLinks={existingLinks}
        onSubmit={onSubmit}
      />,
    );

    // Pick existing category
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "cat-read" } });
    fireEvent.click(screen.getByRole("button", { name: "Save to Quick Links" }));
    expect(onSubmit).toHaveBeenLastCalledWith({
      id: null,
      title: "Figma",
      url: "https://figma.com/",
      categoryId: "cat-read",
      newCategoryName: undefined,
    });

    // Switch to create new category inline
    fireEvent.change(screen.getByLabelText("Category"), { target: { value: "__new__" } });
    const newCatInput = screen.getByLabelText("New category name");
    fireEvent.change(newCatInput, { target: { value: "Design Tools" } });
    fireEvent.click(screen.getByRole("button", { name: "Save to Quick Links" }));
    expect(onSubmit).toHaveBeenLastCalledWith({
      id: null,
      title: "Figma",
      url: "https://figma.com/",
      categoryId: null,
      newCategoryName: "Design Tools",
    });
  });

  it("shows a duplicate notice when saving an already-saved URL", () => {
    render(
      <SaveLinkForm
        initialTitle="GitHub"
        initialUrl="https://github.com/"
        categories={categories}
        existingLinks={existingLinks}
        onSubmit={vi.fn()}
      />,
    );
    expect(screen.getByRole("note").textContent).toContain("Already in Work");
  });
});

describe("QuickLinksSection New Tab collapsible UI", () => {
  function Harness({ initial }: { initial: QuickLinksState }) {
    const [state, setState] = React.useState(initial);
    return (
      <QuickLinksSection
        links={state.links}
        categories={state.categories}
        onChange={setState}
      />
    );
  }

  const initial: QuickLinksState = {
    links: [
      { id: "u1", title: "Mail", url: "https://mail.google.com/", categoryId: null },
      { id: "w1", title: "Linear", url: "https://linear.app/", categoryId: "cat-work" },
      { id: "w2", title: "GitHub", url: "https://github.com/", categoryId: "cat-work" },
    ],
    categories: [
      { id: "cat-work", name: "Work", collapsed: false },
    ],
  };

  it("renders uncategorized links in top Quick Links and categorized links in collapsible sections", () => {
    render(<Harness initial={initial} />);

    // Uncategorized link is in top nav
    const nav = screen.getByRole("navigation", { name: "Quick links" });
    expect(nav.textContent).toContain("Mail");
    expect(nav.textContent).not.toContain("Linear");

    // Category section is expanded with link count badge = 2
    const toggle = screen.getByRole("button", { name: /Work\s*2/i });
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Linear")).toBeTruthy();
    expect(screen.getByText("GitHub")).toBeTruthy();

    // Collapse the category
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Linear")).toBeNull();

    // Expand again
    fireEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByText("Linear")).toBeTruthy();
  });

  it("supports adding a link to a category, renaming a category, and deleting while keeping links uncategorized", () => {
    render(<Harness initial={initial} />);

    // Add link directly into Work
    fireEvent.click(screen.getByRole("button", { name: "Add link to Work" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Slack" } });
    fireEvent.change(screen.getByLabelText("URL"), { target: { value: "https://slack.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByText("Slack")).toBeTruthy();

    // Rename Work -> Engineering
    fireEvent.click(screen.getByRole("button", { name: "Rename Work" }));
    const renameInput = screen.getByLabelText("Category name");
    fireEvent.change(renameInput, { target: { value: "Engineering" } });
    fireEvent.click(screen.getByRole("button", { name: "Rename" }));
    expect(screen.getByRole("button", { name: /Engineering\s*3/i })).toBeTruthy();

    // Delete Engineering keeping links as uncategorized
    fireEvent.click(screen.getByRole("button", { name: "Delete Engineering" }));
    fireEvent.click(screen.getByRole("button", { name: "Keep links as uncategorized" }));

    expect(screen.queryByRole("button", { name: /Engineering/i })).toBeNull();
    const nav = screen.getByRole("navigation", { name: "Quick links" });
    expect(nav.textContent).toContain("Mail");
    expect(nav.textContent).toContain("Linear");
    expect(nav.textContent).toContain("Slack");
  });
});
