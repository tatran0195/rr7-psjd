/**
 * Real ProseMirror editor factory — wires the live schema (pm-schema.ts) into an
 * EditorState/EditorView with history, keymaps, and list/format commands.
 *
 * `createEditor` mounts a genuine prosemirror-view; `onChange` fires with our
 * portable PMDoc JSON after every doc-changing transaction, which the host
 * serializes to markdown (via pmToMdast). This replaces the contenteditable
 * scraping with a true transaction-based editor (the nuxt-studio/TipTap model).
 */

import {
    baseKeymap,
    setBlockType,
    toggleMark,
    wrapIn,
} from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import {
    liftListItem,
    sinkListItem,
    splitListItem,
    wrapInList,
} from "prosemirror-schema-list";
import { EditorState, type Transaction } from "prosemirror-state";
import { EditorView } from "prosemirror-view";

import { nodeToPMDoc, pmDocToNode, pmSchema } from "./pm-schema.ts";
import type { PMDoc } from "./prosemirror-schema.ts";

export interface CreateEditorOptions {
    /** DOM element to mount into */
    mount: HTMLElement;
    /** initial document (our portable PMDoc) */
    doc: PMDoc;
    /** fires with updated PMDoc JSON after doc changes */
    onChange?: (doc: PMDoc) => void;
}

export interface EditorHandle {
    view: EditorView;
    /** current document as portable PMDoc JSON */
    getDoc(): PMDoc;
    /** replace the document */
    setDoc(doc: PMDoc): void;
    /** toolbar commands */
    commands: EditorCommands;
    destroy(): void;
}

export interface EditorCommands {
    toggleStrong(): void;
    toggleEm(): void;
    toggleCode(): void;
    setParagraph(): void;
    setHeading(level: number): void;
    toggleBlockquote(): void;
    bulletList(): void;
    orderedList(): void;
}

export function buildKeymap() {
    const t = pmSchema;
    return keymap({
        "Mod-z": undo,
        "Mod-y": redo,
        "Mod-Shift-z": redo,
        "Mod-b": toggleMark(t.marks.strong),
        "Mod-i": toggleMark(t.marks.em),
        "Mod-`": toggleMark(t.marks.code),
        Enter: splitListItem(t.nodes.list_item),
        Tab: sinkListItem(t.nodes.list_item),
        "Shift-Tab": liftListItem(t.nodes.list_item),
    });
}

export function createEditorState(doc: PMDoc): EditorState {
    return EditorState.create({
        doc: pmDocToNode(doc),
        plugins: [history(), buildKeymap(), keymap(baseKeymap)],
    });
}

export function createEditor(options: CreateEditorOptions): EditorHandle {
    let state = createEditorState(options.doc);
    const view = new EditorView(options.mount, {
        state,
        dispatchTransaction(tr: Transaction) {
            state = view.state.apply(tr);
            view.updateState(state);
            if (tr.docChanged) options.onChange?.(nodeToPMDoc(state.doc));
        },
    });

    const run = (
        cmd: (s: EditorState, d?: typeof view.dispatch) => boolean,
    ) => {
        cmd(view.state, view.dispatch);
        view.focus();
    };
    const t = pmSchema;

    const commands: EditorCommands = {
        toggleStrong: () => run(toggleMark(t.marks.strong)),
        toggleEm: () => run(toggleMark(t.marks.em)),
        toggleCode: () => run(toggleMark(t.marks.code)),
        setParagraph: () => run(setBlockType(t.nodes.paragraph)),
        setHeading: (level) => run(setBlockType(t.nodes.heading, { level })),
        toggleBlockquote: () => run(wrapIn(t.nodes.blockquote)),
        bulletList: () => run(wrapInList(t.nodes.bullet_list)),
        orderedList: () => run(wrapInList(t.nodes.ordered_list)),
    };

    return {
        view,
        getDoc: () => nodeToPMDoc(view.state.doc),
        setDoc: (doc) => {
            const newState = createEditorState(doc);
            view.updateState(newState);
            state = newState;
        },
        commands,
        destroy: () => view.destroy(),
    };
}
