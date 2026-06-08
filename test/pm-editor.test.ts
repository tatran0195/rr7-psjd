/**
 * Real ProseMirror VIEW test, using happy-dom to provide a browser DOM.
 * Mounts an actual prosemirror-view, applies a real transaction (toggle bold),
 * and verifies the change flows back as our PMDoc with a mark — proving the live
 * transaction system works, not just the model.
 */
import { beforeAll, expect, test } from "bun:test";
import { GlobalRegistrator } from "@happy-dom/global-registrator";

beforeAll(() => {
    if (typeof document === "undefined") GlobalRegistrator.register();
});

test("createEditor mounts a real PM view and emits PMDoc changes", async () => {
    const { createEditor } = await import("../app/content/editor/pm-editor.ts");
    const { mdastToPM } = await import("../app/content/editor/convert.ts");
    const { parseContent } = await import("../app/content/parse.ts");

    const doc = mdastToPM(parseContent("# Title\n\nhello world\n").mdast);
    const mount = document.createElement("div");
    document.body.appendChild(mount);

    let latest: any = null;
    const editor = createEditor({ mount, doc, onChange: (d) => (latest = d) });

    // a real ProseMirror DOM was rendered
    expect(mount.querySelector(".ProseMirror")).toBeTruthy();
    expect(mount.textContent).toContain("Title");
    expect(mount.textContent).toContain("hello world");

    // select the whole document and toggle strong via the real command + transaction
    const { TextSelection } = await import("prosemirror-state");
    const view = editor.view;
    const tr = view.state.tr.setSelection(
        TextSelection.create(
            view.state.doc,
            1,
            view.state.doc.content.size - 1,
        ),
    );
    view.dispatch(tr);
    editor.commands.toggleStrong();

    // onChange fired with a doc containing a strong mark
    expect(latest).toBeTruthy();
    expect(JSON.stringify(latest)).toContain('"strong"');

    // getDoc returns valid PMDoc
    const out = editor.getDoc();
    expect(out.type).toBe("doc");

    editor.destroy();
});

test("history (undo) is wired", async () => {
    const { createEditor } = await import("../app/content/editor/pm-editor.ts");
    const { mdastToPM } = await import("../app/content/editor/convert.ts");
    const { parseContent } = await import("../app/content/parse.ts");
    const { undo } = await import("prosemirror-history");

    const doc = mdastToPM(parseContent("# H\n\ntext\n").mdast);
    const mount = document.createElement("div");
    document.body.appendChild(mount);
    const editor = createEditor({ mount, doc });

    const before = JSON.stringify(editor.getDoc());
    // make a change
    const { TextSelection } = await import("prosemirror-state");
    const view = editor.view;
    view.dispatch(
        view.state.tr.setSelection(TextSelection.create(view.state.doc, 4, 8)),
    );
    editor.commands.toggleStrong();
    expect(JSON.stringify(editor.getDoc())).not.toBe(before);

    // undo restores
    undo(view.state, view.dispatch);
    expect(JSON.stringify(editor.getDoc())).toBe(before);
    editor.destroy();
});
