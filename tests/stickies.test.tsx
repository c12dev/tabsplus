import "fake-indexeddb/auto";
import * as React from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import {
  STICKY_THEMES,
  createStickyCollection,
  createStickyNote,
  deleteStickyCollectionFromState,
  duplicateStickyNote,
  filterStickies,
  getStickyDisplayTitle,
  renameStickyCollection,
  updateStickyNote,
} from "../src/stickies/stickies-model";
import {
  createNewSticky,
  createNewStickyCollection,
  deleteStickyCollectionById,
  duplicateStickyById,
  getStickyById,
  listStickiesState,
  patchStickyNote,
  permanentlyDeleteStickyById,
  restoreStickyById,
  subscribeStickiesSync,
  toggleStickyCollectionById,
  trashStickyById,
} from "../src/stickies/stickies-store";
import { StickiesSection } from "../src/stickies/StickiesSection";

afterEach(cleanup);

describe("Stickies pure domain model & collections", () => {
  it("supports themes, first-line title fallback, style updates, duplication, and collection CRUD", () => {
    expect(STICKY_THEMES.map((t) => t.id)).toEqual([
      "yellow",
      "blue",
      "green",
      "pink",
      "purple",
      "graphite",
    ]);

    const note = createStickyNote({
      text: "Launch checklist\nVerify offline fonts",
      theme: "yellow",
      fontFamily: "dm-sans",
      borderWidth: 2,
      padding: 16,
    });
    expect(getStickyDisplayTitle(note)).toBe("Launch checklist");

    const updated = updateStickyNote(note, {
      theme: "blue",
      borderWidth: 4,
      padding: 24,
      pinned: true,
    });
    expect(updated.theme).toBe("blue");
    expect(updated.borderWidth).toBe(4);
    expect(updated.padding).toBe(24);
    expect(updated.pinned).toBe(true);

    const copy = duplicateStickyNote(updated);
    expect(copy.id).not.toBe(updated.id);
    expect(copy.title).toContain("(Copy)");
    expect(copy.pinned).toBe(false);

    // Collections CRUD
    const c1 = createStickyCollection([], "Work");
    expect(c1.created).toBe(true);
    const dup = createStickyCollection(c1.collections, "work");
    expect(dup.created).toBe(false);

    const renamed = renameStickyCollection(c1.collections, c1.collection.id, "Engineering");
    expect(renamed[0].name).toBe("Engineering");

    const inCol = updateStickyNote(updated, { collectionId: c1.collection.id });
    const filtered = filterStickies([inCol, copy], renamed, {
      query: "engineering",
      theme: "blue",
    });
    expect(filtered.map((n) => n.id)).toEqual([inCol.id]);

    const uncategorizedAfterDelete = deleteStickyCollectionFromState(
      { notes: [inCol], collections: renamed },
      c1.collection.id,
      "uncategorize",
    );
    expect(uncategorizedAfterDelete.collections).toHaveLength(0);
    expect(uncategorizedAfterDelete.notes[0].collectionId).toBeNull();
    expect(uncategorizedAfterDelete.notes[0].trashedAt).toBeNull();

    const trashedAfterDelete = deleteStickyCollectionFromState(
      { notes: [inCol], collections: renamed },
      c1.collection.id,
      "trash-notes",
    );
    expect(trashedAfterDelete.notes[0].trashedAt).not.toBeNull();
  });
});

describe("Stickies offline IndexedDB store & real-time sync", () => {
  it("persists stickies and collections offline, supports trash/restore, and broadcasts sync notifications", async () => {
    const syncEvents: Array<{ noteId?: string; collectionId?: string }> = [];
    const unsubscribe = subscribeStickiesSync((payload) => {
      syncEvents.push({ noteId: payload.noteId, collectionId: payload.collectionId });
    });

    try {
      const colRes = await createNewStickyCollection("Design");
      expect(colRes.created).toBe(true);
      expect(syncEvents.some((e) => e.collectionId === colRes.collection.id)).toBe(true);

      const created = await createNewSticky({
        title: "Typography Spec",
        text: "Use Playfair Display for hero",
        collectionId: colRes.collection.id,
        theme: "purple",
        fontFamily: "playfair-display",
      });
      expect(syncEvents.some((e) => e.noteId === created.id)).toBe(true);

      const loaded = await getStickyById(created.id);
      expect(loaded?.title).toBe("Typography Spec");
      expect(loaded?.fontFamily).toBe("playfair-display");

      await patchStickyNote(created.id, {
        borderWidth: 2,
        borderColor: "#dc2626",
        padding: 24,
        collapsed: true,
      });
      const patched = await getStickyById(created.id);
      expect(patched?.borderWidth).toBe(2);
      expect(patched?.borderColor).toBe("#dc2626");
      expect(patched?.padding).toBe(24);
      expect(patched?.collapsed).toBe(true);

      await toggleStickyCollectionById(colRes.collection.id);
      const stateAfterToggle = await listStickiesState();
      expect(stateAfterToggle.collections.find((c) => c.id === colRes.collection.id)?.collapsed).toBe(true);

      const copy = await duplicateStickyById(created.id);
      expect(copy).not.toBeNull();

      await trashStickyById(created.id);
      expect((await getStickyById(created.id))?.trashedAt).not.toBeNull();
      await restoreStickyById(created.id);
      expect((await getStickyById(created.id))?.trashedAt).toBeNull();

      await permanentlyDeleteStickyById(created.id);
      if (copy) await permanentlyDeleteStickyById(copy.id);
      await deleteStickyCollectionById(colRes.collection.id, "uncategorize");
      expect(await getStickyById(created.id)).toBeNull();
    } finally {
      unsubscribe();
    }
  });
});

describe("StickiesSection React UI", () => {
  it("creates collections and stickies, exposes zero number inputs in style controls, and rolls up notes", async () => {
    render(<StickiesSection />);

    // Create a new collection
    fireEvent.click(screen.getByTestId("new-collection-btn"));
    const input = await screen.findByLabelText("Collection name");
    fireEvent.change(input, { target: { value: "Daily Notes" } });
    fireEvent.click(screen.getByRole("button", { name: "Create" }));

    // Verify collection header appears with + New Sticky inside it
    const addInColBtn = await screen.findByRole("button", { name: "New Sticky in Daily Notes" });
    fireEvent.click(addInColBtn);

    // Wait for sticky card to render and open its Style popover
    const styleBtn = await screen.findByRole("button", { name: "Sticky appearance and style" });
    fireEvent.click(styleBtn);

    const popover = await screen.findByRole("dialog", { name: "Sticky style controls" });
    // Ensure zero raw number input boxes exist in the sticky style controls
    expect(popover.querySelectorAll('input[type="number"]').length).toBe(0);

    // Verify bundled Google Fonts picker renders all 10 fonts
    fireEvent.click(screen.getByTestId("sticky-font-picker"));
    const fontMenu = screen.getByTestId("sticky-font-picker-menu");
    expect(within(fontMenu).getAllByRole("option")).toHaveLength(10);
    fireEvent.click(within(fontMenu).getByRole("option", { name: "JetBrains Mono" }));

    // Roll up sticky to title bar
    const collapseBtn = screen.getByRole("button", { name: "Roll up sticky" });
    fireEvent.click(collapseBtn);
    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Expand sticky" })).toBeTruthy();
    });
  });
});
