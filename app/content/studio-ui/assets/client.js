/*
 * Fumadocs Studio client — a clean-room port of nuxt/studio's UI & flow,
 * authored from scratch on a Nuxt-UI-style design system.
 *
 * Flow: Login → App shell (Content/Media tabs + Review) → Editor (Visual/
 * Markdown/Frontmatter) with live preview + IndexedDB drafts → Review page
 * (grouped Created/Updated/Deleted diffs + commit message) → Publish → Success.
 * ICONS/icon()/iconHTML() come from icons.js (concatenated before this file).
 */
(() => {
    var BOOT = window.__STUDIO__;
    var API = `${BOOT.base}/api`;
    var app = document.getElementById("app");

    /* ---------- theme ---------- */
    function initTheme() {
        var t = localStorage.getItem("studio-theme");
        if (!t)
            t = window.matchMedia?.("(prefers-color-scheme: dark)").matches
                ? "dark"
                : "light";
        document.documentElement.classList.toggle("dark", t === "dark");
    }
    function toggleTheme() {
        var dark = document.documentElement.classList.toggle("dark");
        localStorage.setItem("studio-theme", dark ? "dark" : "light");
        render();
    }
    initTheme();

    /* ---------- IndexedDB draft store ---------- */
    var DB_NAME = "fumadocs-studio-drafts",
        STORE = "drafts";
    function idb() {
        return new Promise((res, rej) => {
            var r = indexedDB.open(DB_NAME, 1);
            r.onupgradeneeded = () => {
                r.result.createObjectStore(STORE, { keyPath: "id" });
            };
            r.onsuccess = () => {
                res(r.result);
            };
            r.onerror = () => {
                rej(r.error);
            };
        });
    }
    function draftPut(d) {
        return idb().then(
            (db) =>
                new Promise((res, rej) => {
                    var tx = db.transaction(STORE, "readwrite");
                    tx.objectStore(STORE).put(d);
                    tx.oncomplete = () => {
                        res();
                    };
                    tx.onerror = () => {
                        rej(tx.error);
                    };
                }),
        );
    }
    function draftAll() {
        return idb().then(
            (db) =>
                new Promise((res) => {
                    var tx = db.transaction(STORE, "readonly");
                    var rq = tx.objectStore(STORE).getAll();
                    rq.onsuccess = () => {
                        res(rq.result || []);
                    };
                    rq.onerror = () => {
                        res([]);
                    };
                }),
        );
    }
    function draftDel(id) {
        return idb().then(
            (db) =>
                new Promise((res) => {
                    var tx = db.transaction(STORE, "readwrite");
                    tx.objectStore(STORE).delete(id);
                    tx.oncomplete = () => {
                        res();
                    };
                    tx.onerror = () => {
                        res();
                    };
                }),
        );
    }
    function draftClear() {
        return idb().then(
            (db) =>
                new Promise((res) => {
                    var tx = db.transaction(STORE, "readwrite");
                    tx.objectStore(STORE).clear();
                    tx.oncomplete = () => {
                        res();
                    };
                    tx.onerror = () => {
                        res();
                    };
                }),
        );
    }

    /* ---------- state ---------- */
    var state = {
        user: BOOT.user,
        route: "content", // content | media | review | success
        pages: [],
        media: [],
        activeId: null,
        active: null,
        drafts: {},
        editorTab: "visual",
        deploy: "live",
        lastCommit: null,
    };

    /* ---------- helpers ---------- */
    function h(html) {
        var t = document.createElement("template");
        t.innerHTML = html.trim();
        return t.content.firstChild;
    }
    function esc(s) {
        return String(s == null ? "" : s)
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;");
    }
    function api(p, o) {
        return fetch(
            API + p,
            Object.assign(
                { headers: { "content-type": "application/json" } },
                o,
            ),
        ).then((r) =>
            r.json().then((d) => ({ ok: r.ok, status: r.status, data: d })),
        );
    }
    function cap(s) {
        return s ? s.charAt(0).toUpperCase() + s.slice(1) : "";
    }
    function draftCount() {
        return Object.keys(state.drafts).length;
    }
    function statusFor(id) {
        var d = state.drafts[id];
        return d ? d.status : null;
    }
    function toast(msg, kind) {
        var box = document.querySelector(".toasts");
        if (!box) {
            box = h('<div class="toasts"></div>');
            document.body.appendChild(box);
        }
        var ic =
            kind === "error"
                ? "file-x"
                : kind === "success"
                  ? "check-circle"
                  : "file";
        var el = h(
            `<div class="toast ${kind || ""}">${iconHTML(ic)}<span>${msg}</span></div>`,
        );
        box.appendChild(el);
        setTimeout(() => {
            el.remove();
        }, 5500);
    }

    /* ---------- markdown (frontmatter split + tiny render for preview) ---------- */
    function splitFm(md) {
        var m = /^---\n([\s\S]*?)\n---\n?/.exec(md || "");
        if (!m) return { data: {}, body: md || "" };
        var data = {};
        m[1].split("\n").forEach((l) => {
            var i = l.indexOf(":");
            if (i < 0) return;
            var k = l.slice(0, i).trim();
            var v = l.slice(i + 1).trim();
            if (/^["'].*["']$/.test(v)) v = v.slice(1, -1);
            data[k] = v;
        });
        return { data: data, body: md.slice(m[0].length) };
    }
    function fmToString(d) {
        var ks = Object.keys(d || {});
        if (!ks.length) return "";
        return `---\n${ks
            .map((k) => {
                var v = d[k];
                if (typeof v === "string" && /[:#]/.test(v)) v = `"${v}"`;
                return `${k}: ${v}`;
            })
            .join("\n")}\n---\n`;
    }
    function renderMd(body) {
        var lines = (body || "").split("\n"),
            out = [],
            i = 0;
        function inl(s) {
            return esc(s)
                .replace(/`([^`]+)`/g, "<code>$1</code>")
                .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
                .replace(/\*([^*]+)\*/g, "<em>$1</em>")
                .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
        }
        while (i < lines.length) {
            var l = lines[i];
            if (/^\s*$/.test(l)) {
                i++;
                continue;
            }
            var hm = /^(#{1,6})\s+(.*)$/.exec(l);
            if (hm) {
                var d = hm[1].length;
                out.push(`<h${d}>${inl(hm[2])}</h${d}>`);
                i++;
                continue;
            }
            if (/^\x60\x60\x60/.test(l)) {
                var buf = [];
                i++;
                while (i < lines.length && !/^\x60\x60\x60/.test(lines[i])) {
                    buf.push(lines[i]);
                    i++;
                }
                i++;
                out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`);
                continue;
            }
            if (/^\s*[-*]\s+/.test(l)) {
                var items = [];
                while (i < lines.length && /^\s*[-*]\s+/.test(lines[i])) {
                    items.push(
                        `<li>${inl(lines[i].replace(/^\s*[-*]\s+/, ""))}</li>`,
                    );
                    i++;
                }
                out.push(`<ul>${items.join("")}</ul>`);
                continue;
            }
            if (/^>\s?/.test(l)) {
                out.push(
                    `<blockquote>${inl(l.replace(/^>\s?/, ""))}</blockquote>`,
                );
                i++;
                continue;
            }
            var para = [l];
            i++;
            while (
                i < lines.length &&
                !/^\s*$/.test(lines[i]) &&
                !/^#{1,6}\s/.test(lines[i]) &&
                !/^\s*[-*]\s/.test(lines[i])
            ) {
                para.push(lines[i]);
                i++;
            }
            out.push(`<p>${inl(para.join(" "))}</p>`);
        }
        return out.join("\n");
    }

    /* ---------- current content (draft merged over original) ---------- */
    function currentContent() {
        if (!state.active) return "";
        var d = state.drafts[state.activeId];
        if (d && d.content_md != null) return d.content_md;
        return state.active.content_md || "";
    }

    /* ====================================================================== */
    /* VIEWS                                                                  */
    /* ====================================================================== */

    function render() {
        if (!state.user) return renderLogin();
        if (state.route === "success") return renderSuccess();
        if (state.route === "review") return renderReview();
        renderShell();
    }

    function renderLogin() {
        app.innerHTML = "";
        app.appendChild(
            h(
                '<div class="login"><div class="card">' +
                    '<div class="dot">◆</div>' +
                    "<h1>Fumadocs Studio</h1>" +
                    "<p>Edit content visually and publish to " +
                    esc(cap(BOOT.repository.provider || "git")) +
                    ".</p>" +
                    (BOOT.hasOAuth
                        ? `<a class="btn btn-primary" style="width:100%;justify-content:center" href="${API}/auth/login">${iconHTML("git")}Sign in with ${esc(cap(BOOT.repository.provider))}</a>`
                        : '<p class="dimmed">OAuth not configured — set provider credentials or run in dev mode.</p>') +
                    "</div></div>",
            ),
        );
    }

    function topHeader() {
        var dc = draftCount();
        var dark = document.documentElement.classList.contains("dark");
        var head = h('<div class="app-header"></div>');
        head.appendChild(
            h(
                '<div class="app-logo"><span class="dot">◆</span><span>Studio</span></div>',
            ),
        );
        // tabs
        var tabs = h('<div class="tabs"></div>');
        [
            ["content", "Content", "file"],
            ["media", "Media", "image"],
        ].forEach((t) => {
            var b = h(
                `<button class="tab${state.route === t[0] ? " active" : ""}">${iconHTML(t[2])}<span>${t[1]}</span></button>`,
            );
            b.onclick = () => {
                state.route = t[0];
                render();
                if (t[0] === "media") loadMedia();
            };
            tabs.appendChild(b);
        });
        head.appendChild(tabs);
        head.appendChild(h('<div class="spacer"></div>'));
        // repo chip
        head.appendChild(
            h(
                `<div class="repo-chip">${iconHTML("git")}${esc(BOOT.repository.owner)}/${esc(BOOT.repository.repo)} <span class="branch">${esc(BOOT.repository.branch)}</span></div>`,
            ),
        );
        // deploy badge
        if (state.deploy === "pending")
            head.appendChild(
                h('<span class="badge badge-amber">deploying…</span>'),
            );
        // review button
        if (!BOOT.devMode || true) {
            var rev = h(
                `<button class="btn ${dc > 0 ? "btn-primary" : "btn-soft"}"${dc === 0 ? " disabled" : ""}>${iconHTML("file-diff")}Review${dc > 0 ? ` <span class="badge badge-neutral">${dc}</span>` : ""}</button>`,
            );
            rev.onclick = () => {
                if (dc > 0) {
                    state.route = "review";
                    render();
                }
            };
            head.appendChild(rev);
        }
        // theme toggle
        var th = h(
            `<button class="btn btn-ghost btn-icon" title="Toggle theme">${iconHTML(dark ? "sun" : "moon")}</button>`,
        );
        th.onclick = toggleTheme;
        head.appendChild(th);
        // user / logout
        if (state.user) {
            head.appendChild(
                h(
                    `<span class="repo-chip" title="${esc(state.user.email || "")}">${state.user.avatar ? `<img class="avatar" src="${esc(state.user.avatar)}"/>` : ""}${esc(state.user.name)}</span>`,
                ),
            );
        }
        if (!BOOT.devMode) {
            var lo = h(
                `<button class="btn btn-ghost btn-icon" title="Logout">${iconHTML("logout")}</button>`,
            );
            lo.onclick = () => {
                api("/auth/logout", { method: "POST" }).then(() => {
                    location.reload();
                });
            };
            head.appendChild(lo);
        }
        return head;
    }

    function renderShell() {
        app.innerHTML = "";
        var studio = h('<div class="studio"></div>');
        studio.appendChild(topHeader());

        // subbar: breadcrumb + actions
        var _crumbPath = state.active
            ? state.active.path
            : state.route === "media"
              ? "media"
              : "content";
        var sub = h(
            `<div class="subbar"><div class="crumb">${iconHTML(state.route === "media" ? "image" : "folder")}<span>${esc(state.route)}</span>${state.active ? `${iconHTML("chevron-right")}<b>${esc(state.active.path)}</b>` : ""}</div><div class="toolbar"></div></div>`,
        );
        if (state.active) {
            var tb = sub.querySelector(".toolbar");
            var ext = h(
                `<button class="btn btn-ghost btn-icon" title="Open on ${esc(cap(BOOT.repository.provider || "git"))}">${iconHTML("eye")}</button>`,
            );
            tb.appendChild(ext);
        }
        studio.appendChild(sub);

        if (state.route === "media") {
            studio.appendChild(renderMediaBody());
            app.appendChild(studio);
            return;
        }

        // body: sidebar + editor
        var body = h('<div class="body"></div>');
        body.appendChild(renderSidebar());
        body.appendChild(renderEditor());
        studio.appendChild(body);
        app.appendChild(studio);
    }

    function renderSidebar() {
        var side = h('<div class="sidebar"></div>');
        side.appendChild(
            h(
                `<div class="search">${iconHTML("search")}<input placeholder="Search files…" id="fileSearch"/></div>`,
            ),
        );
        // group into folders + files (single "Files" section to match studio sections)
        side.appendChild(
            h(
                `<div class="section-head">${iconHTML("file")}<h3>Files</h3><span class="badge badge-neutral">${state.pages.length}</span><span class="line"></span></div>`,
            ),
        );
        var tree = h('<div class="tree"></div>');
        function paint(filter) {
            tree.innerHTML = "";
            state.pages
                .filter(
                    (p) =>
                        !filter ||
                        p.path.toLowerCase().indexOf(filter) >= 0 ||
                        (p.title || "").toLowerCase().indexOf(filter) >= 0,
                )
                .forEach((p) => {
                    var st = statusFor(p.id);
                    var item = h(
                        `<div class="tree-item${p.id === state.activeId ? " active" : ""}">${iconHTML("file")}<span>${esc(p.title || p.path)}</span>${st ? `<span class="status ${st}"></span>` : ""}</div>`,
                    );
                    item.onclick = () => {
                        selectPage(p.id);
                    };
                    tree.appendChild(item);
                });
        }
        paint("");
        side.appendChild(tree);
        setTimeout(() => {
            var s = document.getElementById("fileSearch");
            if (s)
                s.oninput = () => {
                    paint(s.value.toLowerCase());
                };
        }, 0);
        return side;
    }

    function renderEditor() {
        var ed = h('<div class="editor"></div>');
        if (!state.active) {
            ed.appendChild(
                h(
                    `<div class="empty">${iconHTML("file-pen")}<div>Select a file to start editing</div></div>`,
                ),
            );
            return ed;
        }
        var tabs = h('<div class="editor-tabs"></div>');
        [
            ["visual", "Visual", "eye"],
            ["code", "Markdown", "code"],
            ["fields", "Frontmatter", "list"],
        ].forEach((t) => {
            var b = h(
                `<div class="etab${state.editorTab === t[0] ? " active" : ""}">${iconHTML(t[2])} ${t[1]}</div>`,
            );
            b.onclick = () => {
                state.editorTab = t[0];
                var area = ed.querySelector(".editor-body");
                renderEditorArea(area);
                tabs.querySelectorAll(".etab").forEach((x) => {
                    x.classList.remove("active");
                });
                b.classList.add("active");
            };
            tabs.appendChild(b);
        });
        ed.appendChild(tabs);
        var area = h('<div class="editor-body"></div>');
        ed.appendChild(area);
        renderEditorArea(area);
        return ed;
    }

    function renderEditorArea(area) {
        area.innerHTML = "";
        var tab = state.editorTab;
        if (tab === "fields") {
            var fm = splitFm(currentContent()).data;
            var box = h('<div class="fields"></div>');
            ["title", "description", "icon"].forEach((k) => {
                var w = h(
                    `<div><label>${k}</label><input data-fm="${k}" value="${esc(fm[k] || "")}"/></div>`,
                );
                box.appendChild(w);
            });
            box.querySelectorAll("input").forEach((inp) => {
                inp.oninput = () => {
                    var parts = splitFm(currentContent());
                    var data = parts.data;
                    var key = inp.getAttribute("data-fm");
                    if (inp.value) data[key] = inp.value;
                    else delete data[key];
                    onEdit(fmToString(data) + parts.body);
                };
            });
            area.appendChild(box);
        } else if (tab === "visual") {
            var bar = h(
                '<div class="editor-tabs" style="border-bottom:.5px solid var(--border)">' +
                    '<button class="btn btn-ghost btn-sm fmt" data-cmd="bold">' +
                    iconHTML("bold") +
                    "</button>" +
                    '<button class="btn btn-ghost btn-sm fmt" data-cmd="italic">' +
                    iconHTML("italic") +
                    "</button>" +
                    '<button class="btn btn-ghost btn-sm fmt" data-block="h1">H1</button>' +
                    '<button class="btn btn-ghost btn-sm fmt" data-block="h2">H2</button>' +
                    '<button class="btn btn-ghost btn-sm fmt" data-block="p">¶</button>' +
                    '<button class="btn btn-ghost btn-sm fmt" data-block="ul">' +
                    iconHTML("list") +
                    "</button>" +
                    '<button class="btn btn-ghost btn-sm fmt" data-block="blockquote">' +
                    iconHTML("quote") +
                    "</button>" +
                    "</div>",
            );
            var parts = splitFm(currentContent());
            var surf = h(
                '<div class="prose-area" contenteditable="true" id="visualSurface" style="outline:none;min-height:100%"></div>',
            );
            surf.innerHTML = renderMd(parts.body);
            var pending = null;
            function commit() {
                var pmdoc = domToPMDoc(surf);
                var fm = splitFm(currentContent()).data;
                if (pending) clearTimeout(pending);
                pending = setTimeout(() => {
                    api("/pm-to-markdown", {
                        method: "POST",
                        body: JSON.stringify({ pmdoc: pmdoc, frontmatter: fm }),
                    }).then((r) => {
                        if (r.ok && typeof r.data.markdown === "string")
                            onEdit(r.data.markdown, true);
                    });
                }, 250);
            }
            surf.addEventListener("input", commit);
            bar.querySelectorAll(".fmt").forEach((b) => {
                b.onmousedown = (e) => {
                    e.preventDefault();
                    var cmd = b.getAttribute("data-cmd"),
                        block = b.getAttribute("data-block");
                    surf.focus();
                    if (cmd) document.execCommand(cmd, false);
                    else if (block === "ul")
                        document.execCommand("insertUnorderedList", false);
                    else if (block)
                        document.execCommand("formatBlock", false, block);
                    commit();
                };
            });
            var wrap = h(
                '<div style="display:flex;flex-direction:column;height:100%"></div>',
            );
            wrap.appendChild(bar);
            wrap.appendChild(surf);
            area.appendChild(wrap);
        } else {
            var ta = h('<textarea class="code" spellcheck="false"></textarea>');
            ta.value = currentContent();
            ta.oninput = () => {
                onEdit(ta.value);
            };
            area.appendChild(ta);
        }
    }

    /* ---------- review page ---------- */
    function renderReview() {
        app.innerHTML = "";
        var studio = h('<div class="studio"></div>');
        studio.appendChild(topHeader());

        var drafts = Object.values(state.drafts);
        // commit bar
        var cbar = h('<div class="commit-bar"></div>');
        var back = h(
            `<button class="btn btn-soft btn-icon" title="Back (esc)">${iconHTML("arrow-left")}</button>`,
        );
        back.onclick = () => {
            state.route = "content";
            render();
        };
        var _prefix = "";
        var input = h(
            '<input id="commitMsg" placeholder="Commit message…" value="content: update via studio"/>',
        );
        var pub = h(
            `<button class="btn btn-success" id="confirmPub">${iconHTML("rocket")}Publish ${drafts.length} change${drafts.length === 1 ? "" : "s"}</button>`,
        );
        pub.onclick = () => {
            doPublish(input.value);
        };
        cbar.appendChild(back);
        cbar.appendChild(input);
        cbar.appendChild(pub);
        studio.appendChild(cbar);

        var rev = h('<div class="review"></div>');
        var list = h('<div class="review-list"></div>');
        var groups = [
            ["created", "Created", "file-plus"],
            ["updated", "Updated", "file-pen"],
            ["deleted", "Deleted", "file-x"],
        ];
        var _conflicts = [];
        groups.forEach((g) => {
            var items = drafts.filter((d) => d.status === g[0]);
            if (!items.length) return;
            var grp = h(
                `<div class="review-group"><div class="gh ${g[0]}">${iconHTML(g[2])}<span>${g[1]}</span><span class="badge badge-neutral">${items.length}</span></div></div>`,
            );
            items.forEach((d) => {
                grp.appendChild(renderDiffCard(d));
            });
            list.appendChild(grp);
        });
        if (!drafts.length)
            list.appendChild(
                h(
                    `<div class="empty">${iconHTML("check-circle")}<div>No changes to review</div></div>`,
                ),
            );
        rev.appendChild(list);
        studio.appendChild(rev);
        app.appendChild(studio);
        setTimeout(() => {
            input.focus();
            input.select();
        }, 0);
        document.onkeydown = (e) => {
            if (e.key === "Escape") {
                state.route = "content";
                render();
                document.onkeydown = null;
            }
        };
    }

    function renderDiffCard(d) {
        var _orig =
            state.active && state.activeId === d.id
                ? state.active.content_md
                : pageById(d.id)
                  ? ""
                  : "";
        var card = h(
            `<div class="diff-card"><div class="dh">${iconHTML("file-diff")}<span class="path">${esc(d.path)}</span>${iconHTML("chevron-right", "chev")}</div></div>`,
        );
        var bodyHost = h('<div class="diff-body"></div>');
        card.appendChild(bodyHost);
        card.querySelector(".dh").onclick = () => {
            card.classList.toggle("open");
            if (card.classList.contains("open") && !bodyHost.dataset.loaded) {
                bodyHost.dataset.loaded = "1";
                // fetch the original (server) to diff against the draft
                api(`/content/${encodeURIComponent(d.id)}`).then((r) => {
                    var oldText = r.ok ? r.data.content_md || "" : "";
                    var newText =
                        d.status === "deleted" ? "" : d.content_md || "";
                    bodyHost.innerHTML = renderDiff(oldText, newText);
                });
            }
        };
        return card;
    }

    /* line-based LCS diff → add/del/context lines */
    function renderDiff(oldText, newText) {
        var a = (oldText || "").split("\n"),
            b = (newText || "").split("\n");
        var n = a.length,
            m = b.length,
            dp = [];
        for (var i = 0; i <= n; i++) {
            dp[i] = [];
            for (var j = 0; j <= m; j++) dp[i][j] = 0;
        }
        for (i = n - 1; i >= 0; i--)
            for (j = m - 1; j >= 0; j--)
                dp[i][j] =
                    a[i] === b[j]
                        ? dp[i + 1][j + 1] + 1
                        : Math.max(dp[i + 1][j], dp[i][j + 1]);
        var out = [];
        i = 0;
        j = 0;
        function line(cls, sign, text) {
            return `<div class="diff-line ${cls}"><span class="gutter">${sign}</span><span>${esc(text)}</span></div>`;
        }
        while (i < n && j < m) {
            if (a[i] === b[j]) {
                out.push(line("", " ", a[i]));
                i++;
                j++;
            } else if (dp[i + 1][j] >= dp[i][j + 1]) {
                out.push(line("del", "-", a[i]));
                i++;
            } else {
                out.push(line("add", "+", b[j]));
                j++;
            }
        }
        while (i < n) {
            out.push(line("del", "-", a[i]));
            i++;
        }
        while (j < m) {
            out.push(line("add", "+", b[j]));
            j++;
        }
        return (
            out.join("") ||
            '<div class="diff-line"><span class="gutter"></span><span class="dimmed">(no changes)</span></div>'
        );
    }

    /* ---------- success page ---------- */
    function renderSuccess() {
        app.innerHTML = "";
        var studio = h('<div class="studio"></div>');
        studio.appendChild(topHeader());
        var url = state.lastCommit;
        studio.appendChild(
            h(
                '<div class="success"><div class="inner">' +
                    '<div class="circle">' +
                    iconHTML("check-circle") +
                    "</div>" +
                    "<div><h1>Changes published!</h1><p>Your content was committed to " +
                    esc(BOOT.repository.branch) +
                    ". CI will rebuild and deploy shortly.</p></div>" +
                    (url
                        ? `<a class="btn btn-soft commit-link" href="${esc(url)}" target="_blank" style="justify-content:center">${iconHTML("git")}View commit</a>`
                        : "") +
                    "</div></div>",
            ),
        );
        var b = h(
            '<button class="btn btn-primary" style="position:fixed;bottom:24px;left:50%;transform:translateX(-50%)">Back to Studio</button>',
        );
        b.onclick = () => {
            state.route = "content";
            render();
            pollDeploy();
        };
        studio.appendChild(b);
        app.appendChild(studio);
    }

    /* ---------- media page ---------- */
    function renderMediaBody() {
        var wrap = h(
            '<div class="editor-body" style="flex:1;overflow:auto"></div>',
        );
        var zone = h(
            `<div class="upload-zone">${iconHTML("upload")}<div style="margin-top:8px">Drag & drop or click to upload images</div><input type="file" accept="image/*" id="mediaFile" style="display:none"/></div>`,
        );
        zone.onclick = () => {
            zone.querySelector("#mediaFile").click();
        };
        zone.querySelector("#mediaFile").onchange = (e) => {
            uploadMedia(e.target.files?.[0]);
        };
        wrap.appendChild(zone);
        var grid = h('<div class="media-grid" id="mediaGrid"></div>');
        if (!state.media.length)
            grid.appendChild(
                h(
                    '<div class="dimmed" style="padding:8px">No media yet.</div>',
                ),
            );
        state.media.forEach((m) => {
            var cell = h(
                `<div class="media-cell"><div class="thumb">${m.mime.indexOf("image/") === 0 ? `<img src="${esc(m.url)}"/>` : iconHTML("image")}</div><div class="meta"><div class="nm">${esc(m.path)}</div><div class="sz">${(m.size / 1024).toFixed(1)} KB</div></div></div>`,
            );
            cell.onclick = () => {
                var md = `![${m.path.split("/").pop()}](${m.url})`;
                if (navigator.clipboard) navigator.clipboard.writeText(md);
                toast(`Copied markdown: ${md}`, "success");
            };
            grid.appendChild(cell);
        });
        wrap.appendChild(grid);
        return wrap;
    }
    function loadMedia() {
        api("/media").then((r) => {
            state.media = r.data?.items || [];
            if (state.route === "media") render();
        });
    }
    function uploadMedia(file) {
        if (!file) return;
        var reader = new FileReader();
        reader.onload = () => {
            var name = `images/${file.name.replace(/[^\w.-]/g, "_")}`;
            api("/media", {
                method: "POST",
                body: JSON.stringify({ path: name, base64: reader.result }),
            }).then((r) => {
                if (!r.ok) {
                    toast(`Upload failed: ${r.data.error || "error"}`, "error");
                    return;
                }
                var d = r.data.draft;
                state.drafts[d.id] = d;
                draftPut(d);
                toast(`Uploaded ${name} — commit on publish`, "success");
                loadMedia();
            });
        };
        reader.readAsDataURL(file);
    }

    /* ====================================================================== */
    /* ACTIONS                                                                */
    /* ====================================================================== */
    function pageById(id) {
        return state.pages.find((p) => p.id === id);
    }
    function selectPage(id) {
        api(`/content/${encodeURIComponent(id)}`).then((r) => {
            if (!r.ok) {
                toast("Failed to load page", "error");
                return;
            }
            state.activeId = id;
            state.active = r.data;
            render();
        });
    }
    function onEdit(md, _keepCaret) {
        var id = state.activeId;
        if (!id) return;
        var orig = state.active.content_md || "";
        if (md === orig) {
            delete state.drafts[id];
            draftDel(id);
        } else {
            var draft = {
                id: id,
                path: `content/${state.active.path}`,
                status: "updated",
                content_md: md,
                baseHash: state.active.content_hash,
            };
            state.drafts[id] = draft;
            draftPut(draft);
        }
        // update preview + counts without rebuilding the editor (keep caret)
        updateChrome();
    }
    function updateChrome() {
        // refresh sidebar status dots + header review count without losing editor focus
        var header = document.querySelector(".app-header");
        if (header) header.replaceWith(topHeader());
        document.querySelectorAll(".tree-item").forEach((_el) => {}); // sidebar repaint handled on next full render
        // lightweight: re-render sidebar tree statuses
        var side = document.querySelector(".sidebar");
        if (side) side.replaceWith(renderSidebar());
    }

    function doPublish(message) {
        var drafts = Object.values(state.drafts);
        var btn = document.getElementById("confirmPub");
        if (btn) {
            btn.disabled = true;
            btn.textContent = "Publishing…";
        }
        api("/publish", {
            method: "POST",
            body: JSON.stringify({ drafts: drafts, message: message }),
        }).then((r) => {
            if (r.status === 409) {
                renderConflicts(r.data.conflicts || []);
                toast(
                    `Publish blocked: ${(r.data.conflicts || []).length} conflict(s)`,
                    "error",
                );
                if (btn) {
                    btn.disabled = false;
                    btn.innerHTML = `${iconHTML("rocket")}Publish`;
                }
                return;
            }
            if (!r.ok) {
                toast(
                    `Publish failed: ${r.data.error || r.data.reason || "unknown"}`,
                    "error",
                );
                if (btn) {
                    btn.disabled = false;
                }
                return;
            }
            state.lastCommit = r.data.url || null;
            draftClear().then(() => {
                state.drafts = {};
                state.route = "success";
                render();
                pollDeploy();
            });
        });
    }
    function renderConflicts(conflicts) {
        var list = document.querySelector(".review-list");
        if (!list) return;
        var banner = h(
            `<div class="conflict"><h4>${iconHTML("file-x")}Conflicts detected — remote changed since you started</h4></div>`,
        );
        conflicts.forEach((c) => {
            banner.appendChild(
                h(
                    `<div style="margin-top:8px"><div class="dimmed" style="font-size:11px">${esc(c.path)}</div><pre>${esc(c.remoteContent)}</pre></div>`,
                ),
            );
        });
        list.insertBefore(banner, list.firstChild);
    }
    function pollDeploy() {
        api("/deploy-status").then((r) => {
            if (r.ok) {
                state.deploy = r.data.status;
                var hdr = document.querySelector(".app-header");
                if (hdr) hdr.replaceWith(topHeader());
            }
        });
    }

    /* ---------- DOM → ProseMirror doc (for visual editor save) ---------- */
    function domToPMDoc(root) {
        function addMark(marks, m) {
            for (var i = 0; i < marks.length; i++)
                if (marks[i].type === m.type) return marks;
            return marks.concat([m]);
        }
        function inline(el, marks) {
            marks = marks || [];
            var out = [];
            el.childNodes.forEach((n) => {
                if (n.nodeType === 3) {
                    if (n.nodeValue)
                        out.push({
                            type: "text",
                            text: n.nodeValue,
                            marks: marks.slice(),
                        });
                    return;
                }
                var tag = (n.tagName || "").toLowerCase();
                if (tag === "strong" || tag === "b")
                    out = out.concat(
                        inline(n, addMark(marks, { type: "strong" })),
                    );
                else if (tag === "em" || tag === "i")
                    out = out.concat(inline(n, addMark(marks, { type: "em" })));
                else if (tag === "code")
                    out.push({
                        type: "text",
                        text: n.textContent,
                        marks: addMark(marks, { type: "code" }),
                    });
                else if (tag === "a")
                    out = out.concat(
                        inline(
                            n,
                            addMark(marks, {
                                type: "link",
                                attrs: { href: n.getAttribute("href") || "" },
                            }),
                        ),
                    );
                else if (tag === "br")
                    out.push({
                        type: "text",
                        text: "\n",
                        marks: marks.slice(),
                    });
                else out = out.concat(inline(n, marks));
            });
            return out.map((t) => {
                if (t.marks && !t.marks.length) delete t.marks;
                return t;
            });
        }
        function block(n) {
            var tag = (n.tagName || "").toLowerCase();
            if (/^h[1-6]$/.test(tag))
                return {
                    type: "heading",
                    attrs: { level: +tag[1] },
                    content: inline(n),
                };
            if (tag === "p" || tag === "div")
                return { type: "paragraph", content: inline(n) };
            if (tag === "blockquote")
                return { type: "blockquote", content: childBlocks(n) };
            if (tag === "ul")
                return { type: "bullet_list", content: listItems(n) };
            if (tag === "ol")
                return { type: "ordered_list", content: listItems(n) };
            if (tag === "pre")
                return {
                    type: "code_block",
                    attrs: { lang: "" },
                    content: [{ type: "text", text: n.textContent }],
                };
            if (tag === "hr") return { type: "horizontal_rule" };
            return { type: "paragraph", content: inline(n) };
        }
        function listItems(n) {
            return Array.prototype.map.call(n.children, (li) => ({
                type: "list_item",
                content: [{ type: "paragraph", content: inline(li) }],
            }));
        }
        function childBlocks(n) {
            var b = [];
            Array.prototype.forEach.call(n.childNodes, (c) => {
                if (c.nodeType === 1) b.push(block(c));
                else if (c.nodeType === 3 && c.nodeValue.trim())
                    b.push({
                        type: "paragraph",
                        content: [{ type: "text", text: c.nodeValue }],
                    });
            });
            return b.length ? b : [{ type: "paragraph", content: inline(n) }];
        }
        var content = [];
        Array.prototype.forEach.call(root.childNodes, (c) => {
            if (c.nodeType === 1) content.push(block(c));
            else if (c.nodeType === 3 && c.nodeValue.trim())
                content.push({
                    type: "paragraph",
                    content: [{ type: "text", text: c.nodeValue.trim() }],
                });
        });
        return { type: "doc", content: content };
    }

    /* ---------- boot ---------- */
    function boot() {
        api("/auth/session")
            .then((r) => {
                if (!r.data.user) {
                    renderLogin();
                    return;
                }
                state.user = r.data.user;
                api("/content").then((c) => {
                    state.pages = c.data?.pages || [];
                    draftAll().then((list) => {
                        list.forEach((d) => {
                            state.drafts[d.id] = d;
                        });
                        render();
                        pollDeploy();
                        setInterval(pollDeploy, 8000);
                    });
                });
            })
            .catch(() => {
                renderLogin();
            });
    }
    boot();
})();
