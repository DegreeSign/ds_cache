/*
    Showcase behaviour for @degreesign/cache. Loaded with defer from index.html;
    keep every script rule in this file.
*/
const BUNDLE_URL = `../dist/node/degreesign.node.min.js`;

const createSandbox = () => {
    const entries = new Map();
    const cwd = `/home/demo`;
    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    const split = (value) => {
        const parts = [];
        for (const part of String(value).split(`/`)) {
            if (!part || part === `.`) continue;
            if (part === `..`) parts.pop();
            else parts.push(part);
        }
        return parts;
    };

    const resolvePath = (value) => {
        const raw = String(value ?? ``);
        const parts = raw.startsWith(`/`) ? [] : split(cwd);
        for (const part of raw.split(`/`)) {
            if (!part || part === `.`) continue;
            if (part === `..`) parts.pop();
            else parts.push(part);
        }
        return `/${parts.join(`/`)}`;
    };

    const toBytes = (data) => {
        if (typeof data === `string`) return encoder.encode(data);
        if (data instanceof Uint8Array) return new Uint8Array(data);
        return encoder.encode(String(data));
    };

    const ensureDir = (path) => {
        const parts = split(resolvePath(path));
        let at = ``;
        entries.set(`/`, { type: `dir`, mode: 0o755, size: 0, mtimeMs: Date.now() });
        for (const part of parts) {
            at += `/${part}`;
            if (!entries.has(at)) entries.set(at, { type: `dir`, mode: 0o755, size: 0, mtimeMs: Date.now() });
        }
    };

    const requireParent = (path) => {
        const parent = resolvePath(path).replace(/\/[^/]*$/, ``) || `/`;
        if (!entries.has(parent)) throw new Error(`ENOENT: no such directory, ${parent}`);
    };

    const fsShim = {
        existsSync: (path) => entries.has(resolvePath(path)),
        mkdirSync: (path) => { ensureDir(path); },
        writeFileSync: (path, data) => {
            const target = resolvePath(path);
            requireParent(target);
            const bytes = toBytes(data);
            const existing = entries.get(target);
            entries.set(target, {
                type: `file`,
                data: bytes,
                size: bytes.length,
                mode: existing?.type === `file` ? existing.mode : 0o644,
                mtimeMs: Date.now(),
            });
        },
        readFileSync: (path, encoding) => {
            const target = resolvePath(path);
            const entry = entries.get(target);
            if (!entry || entry.type !== `file`) throw new Error(`ENOENT: no such file, ${target}`);
            if (encoding) return decoder.decode(entry.data);
            return new Uint8Array(entry.data);
        },
        statSync: (path, options) => {
            const target = resolvePath(path);
            const entry = entries.get(target);
            if (!entry) {
                if (options?.throwIfNoEntry === false) return undefined;
                throw new Error(`ENOENT: no such entry, ${target}`);
            }
            return {
                mode: entry.mode,
                size: entry.size,
                mtimeMs: entry.mtimeMs,
                isFile: () => entry.type === `file`,
                isDirectory: () => entry.type === `dir`,
            };
        },
        chmodSync: (path, mode) => {
            const target = resolvePath(path);
            const entry = entries.get(target);
            if (!entry) throw new Error(`ENOENT: no such entry, ${target}`);
            entry.mode = mode;
        },
        renameSync: (from, to) => {
            const source = resolvePath(from);
            const target = resolvePath(to);
            const entry = entries.get(source);
            if (!entry) throw new Error(`ENOENT: no such entry, ${source}`);
            requireParent(target);
            entries.delete(source);
            entries.set(target, entry);
        },
        rmSync: (path, options = {}) => {
            const target = resolvePath(path);
            if (!entries.has(target)) {
                if (options.force) return;
                throw new Error(`ENOENT: no such entry, ${target}`);
            }
            for (const key of [...entries.keys()]) {
                if (key === target || key.startsWith(`${target}/`)) entries.delete(key);
            }
        },
        unlinkSync: (path) => {
            const target = resolvePath(path);
            const entry = entries.get(target);
            if (!entry || entry.type !== `file`) throw new Error(`ENOENT: no such file, ${target}`);
            entries.delete(target);
        },
    };

    const pathShim = {
        sep: `/`,
        resolve: (...parts) => {
            if (!parts.length) return cwd;
            const joined = parts
                .filter((part) => part !== undefined)
                .map((part) => String(part))
                .join(`/`);
            return resolvePath(joined);
        },
        parse: (value) => ({ root: String(value).startsWith(`/`) ? `/` : `` }),
        join: (...parts) => resolvePath(parts.map((part) => String(part)).join(`/`)),
    };

    const zlibShim = {
        gzipSync: () => { throw new Error(`gzipSync is not available in this browser sandbox`); },
        gunzipSync: () => { throw new Error(`gunzipSync is not available in this browser sandbox`); },
    };

    const requireShim = (name) => {
        if (name === `node:fs` || name === `fs`) return fsShim;
        if (name === `node:path` || name === `path`) return pathShim;
        if (name === `node:zlib` || name === `zlib`) return zlibShim;
        throw new Error(`Unsupported module in browser sandbox: ${name}`);
    };

    const reset = () => {
        entries.clear();
        ensureDir(cwd);
    };

    reset();
    return { requireShim, reset };
};

const sandbox = createSandbox();
let bundlePromise = null;
let cancelRun = null;
let busy = false;
let activeRun = null;
let lastInput = ``;
let runId = 0;

const card = document.getElementById(`demo-card`);
const thread = document.getElementById(`demo-thread`);
const empty = document.getElementById(`demo-empty`);
const statusEl = document.getElementById(`demo-status`);
const speedEl = document.getElementById(`demo-speed`);
const badge = document.getElementById(`demo-badge`);
const runtimeEl = document.getElementById(`demo-runtime`);
const modeEl = document.getElementById(`demo-mode`);
const progress = document.getElementById(`demo-progress`);
const optionEl = document.getElementById(`demo-option`);
const form = document.getElementById(`demo-form`);
const input = document.getElementById(`demo-input`);
const send = document.getElementById(`demo-send`);
const stop = document.getElementById(`demo-stop`);
const reset = document.getElementById(`demo-reset`);
const copy = document.getElementById(`copy-install`);

const setStatus = (text, kind = ``) => {
    statusEl.textContent = text;
    statusEl.dataset.kind = kind;
};

const setBusy = (value) => {
    busy = value;
    send.disabled = value;
    stop.hidden = !value;
    card.setAttribute(`aria-busy`, String(value));
};

const loadBundle = () => {
    if (!bundlePromise) {
        bundlePromise = new Promise((resolve, reject) => {
            const previousExports = window.exports;
            const previousRequire = window.require;
            const previousProcess = window.process;
            window.exports = {};
            window.require = sandbox.requireShim;
            window.process = previousProcess || { pid: 1, env: {} };
            const script = document.createElement(`script`);
            script.src = BUNDLE_URL;
            script.onload = () => {
                const loaded = window.exports;
                window.exports = previousExports;
                window.require = previousRequire;
                if (!loaded || typeof loaded.wrtJ !== `function` || typeof loaded.wrtA !== `function`) {
                    window.process = previousProcess;
                    reject(new Error(`The bundle loaded but its public API was not found.`));
                    return;
                }
                resolve(loaded);
            };
            script.onerror = () => {
                window.exports = previousExports;
                window.require = previousRequire;
                window.process = previousProcess;
                script.remove();
                reject(new Error(`Could not load ${BUNDLE_URL}. Serve the repository root or open the page beside dist/.`));
            };
            document.head.append(script);
        }).catch((error) => {
            bundlePromise = null;
            throw error;
        });
    }
    return bundlePromise;
};

const addRun = (value, payload) => {
    const group = document.createElement(`div`);
    group.className = `run`;
    const head = document.createElement(`div`);
    head.className = `run-head`;
    const tag = document.createElement(`span`);
    tag.className = `run-tag`;
    tag.textContent = `request`;
    const key = document.createElement(`code`);
    key.className = `run-key`;
    key.textContent = value;
    const preview = document.createElement(`code`);
    preview.className = `run-payload`;
    preview.textContent = payload.replace(/\s+/g, ` `);
    preview.title = payload;
    head.append(tag, key, preview);
    const log = document.createElement(`ol`);
    log.className = `run-log`;
    group.append(head, log);
    thread.append(group);
    empty.hidden = true;
    thread.scrollTop = thread.scrollHeight;
    return { group, log, count: 0 };
};

const addStep = (run, step) => {
    const node = document.createElement(`li`);
    node.className = `run-step`;
    if (step.ok === false) node.classList.add(`is-fail`);
    else if (step.ok === true) node.classList.add(`is-ok`);
    else node.classList.add(`is-info`);
    const index = document.createElement(`span`);
    index.className = `run-index`;
    index.textContent = String(step.index).padStart(2, `0`);
    const call = document.createElement(`code`);
    call.className = `run-call`;
    call.textContent = step.call;
    const result = document.createElement(`span`);
    result.className = `run-result`;
    result.textContent = step.result;
    node.append(index, call, result);
    run.log.append(node);
    run.count += 1;
    thread.scrollTop = thread.scrollHeight;
};

const finish = (message = ``, kind = ``) => {
    if (!busy) return;
    setBusy(false);
    progress.hidden = true;
    progress.value = 0;
    const run = activeRun;
    activeRun = null;
    if (run && !run.count) {
        run.group.remove();
        if (!thread.querySelector(`.run`)) empty.hidden = false;
        if (!input.value.trim()) input.value = lastInput;
    }
    cancelRun = null;
    if (message) setStatus(message, kind);
};

const fail = (message) => {
    if (!busy) return;
    finish();
    setStatus(message, `error`);
    badge.textContent = `error`;
};

const nextFrame = () => new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
});

const startRun = ({ value, option, onStep, onProgress, onDone, onError }) => {
    let cancelled = false;
    const cancel = () => { cancelled = true; };

    (async () => {
        try {
            const module = await loadBundle();
            if (cancelled) return;

            runtimeEl.textContent = `browser sandbox`;
            modeEl.textContent = `sync`;
            badge.textContent = `node bundle loaded`;

            if (!/^[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(value)) {
                throw new Error(`Cache key may only contain letters, digits, _ and -, separated by / for subfolders.`);
            }

            let parsed;
            try {
                parsed = JSON.parse(option);
            } catch (error) {
                throw new Error(`The value must be valid JSON: ${error?.message || String(error)}`);
            }
            if (parsed == null || typeof parsed !== `object` || !Object.keys(parsed).length) {
                throw new Error(`wrtJ only serialises non-empty objects or arrays; provide a non-empty JSON value.`);
            }

            const folder = `/sandbox${value.includes(`/`) ? `/${value.slice(0, value.lastIndexOf(`/`))}` : ``}`;
            const file = `/sandbox/${value}.json`;
            const textFile = `/sandbox/${value}.txt`;
            const text = JSON.stringify(parsed);
            const total = 7;
            let done = 0;
            const emit = (call, result, ok) => {
                done += 1;
                onStep({ call, result, ok, index: done, total });
                onProgress(Math.round((done / total) * 100));
            };

            onProgress(0);
            if (cancelled) return;

            const atomic = module.cacheConfig({ writeAtomic: true });
            emit(`cacheConfig({ writeAtomic: true })`, `${atomic}`, atomic === true);
            await nextFrame();
            if (cancelled) return;

            const folderOk = module.safeFolder(folder);
            emit(`safeFolder(${JSON.stringify(folder)})`, `${folderOk}`, folderOk === true);
            await nextFrame();
            if (cancelled) return;

            const wrtOk = module.wrt(textFile, text);
            const redValue = module.red(textFile, true);
            const roundTrip = redValue === text;
            emit(
                `wrt + red`,
                `${wrtOk} / ${roundTrip ? `round-trip ok` : `mismatch`}`,
                wrtOk === true && roundTrip,
            );
            await nextFrame();
            if (cancelled) return;

            const wrtJOk = module.wrtJ(file, parsed);
            const redJValue = module.redJ(file, true);
            emit(
                `wrtJ + redJ`,
                `${wrtJOk} / ${JSON.stringify(redJValue)}`,
                wrtJOk === true && redJValue != null,
            );
            await nextFrame();
            if (cancelled) return;

            module.setCacheDir(`/sandbox/cache/`);
            const saved = module.saveCache(value, parsed);
            const cached = module.readCache(value);
            emit(
                `saveCache + readCache(${JSON.stringify(value)})`,
                `${saved} / ${JSON.stringify(cached)}`,
                saved === true && cached != null,
            );
            await nextFrame();
            if (cancelled) return;

            const stats = module.fileStats(file);
            emit(
                `fileStats(${JSON.stringify(file)})`,
                stats ? `${stats.size} bytes, mode ${stats.mode.toString(8)}` : `missing`,
                stats ? true : false,
            );
            await nextFrame();
            if (cancelled) return;

            const delFileOk = module.delFile(textFile);
            const delFolderOk = module.delFolder(`/sandbox`);
            emit(
                `delFile + delFolder`,
                `${delFileOk} / ${delFolderOk}`,
                delFileOk === true && delFolderOk === true,
            );
            if (cancelled) return;

            onProgress(100);
            onDone();
        } catch (error) {
            if (!cancelled) onError(error?.message || String(error));
        }
    })();

    return cancel;
};

const submit = async (event) => {
    event.preventDefault();
    const value = input.value.trim();
    if (!value || busy) return;
    const id = ++runId;
    lastInput = value;
    setBusy(true);
    input.value = ``;
    setStatus(`Loading the package bundle...`);
    progress.hidden = true;
    speedEl.textContent = `0/7 steps`;
    activeRun = addRun(value, optionEl?.value.trim() ?? ``);

    let stopRun;
    try {
        stopRun = await startRun({
            value,
            option: optionEl?.value.trim() ?? ``,
            onStep: (step) => {
                if (id !== runId) return;
                addStep(activeRun, step);
                speedEl.textContent = `${step.index}/${step.total} steps`;
            },
            onProgress: (percent) => {
                if (id !== runId) return;
                progress.hidden = false;
                if (typeof percent === `number` && Number.isFinite(percent)) {
                    progress.value = Math.max(0, Math.min(100, percent));
                    setStatus(`Working / ${Math.round(percent)}%`);
                } else {
                    progress.removeAttribute(`value`);
                    setStatus(`Working`);
                }
            },
            onDone: () => {
                if (id !== runId) return;
                finish(`Finished. Sandbox state cleaned up.`, `ok`);
            },
            onError: (message) => {
                if (id !== runId) return;
                fail(message || `The run failed.`);
            },
        });
    } catch (error) {
        if (id !== runId) return;
        bundlePromise = null;
        activeRun?.group.remove();
        activeRun = null;
        input.value = value;
        if (!thread.querySelector(`.run`)) empty.hidden = false;
        setBusy(false);
        progress.hidden = true;
        badge.textContent = `error`;
        setStatus(
            `Could not start the demo. Check the bundle URL and the API wiring.`,
            `error`,
        );
        return;
    }

    if (id !== runId || !busy) {
        if (!busy) stopRun?.();
        return;
    }
    cancelRun = stopRun || null;
};

const stopRun = () => {
    runId += 1;
    const call = cancelRun;
    cancelRun = null;
    badge.textContent = `stopped`;
    finish(`Stopped.`);
    call?.();
};

const resetDemo = () => {
    runId += 1;
    const call = cancelRun;
    cancelRun = null;
    setBusy(false);
    activeRun = null;
    lastInput = ``;
    input.value = `users/1`;
    optionEl.value = `{"id":1,"name":"Ada","role":"admin"}`;
    sandbox.reset();
    thread.replaceChildren(empty);
    empty.hidden = false;
    progress.hidden = true;
    progress.value = 0;
    speedEl.textContent = `-`;
    badge.textContent = `idle`;
    runtimeEl.textContent = `auto`;
    modeEl.textContent = `auto`;
    setStatus(`Idle. Sandbox reset.`);
    call?.();
};

form.addEventListener(`submit`, submit);
stop.addEventListener(`click`, stopRun);
reset.addEventListener(`click`, resetDemo);

copy.addEventListener(`click`, async () => {
    const command = copy.dataset.copy;
    let copied = false;
    try {
        await navigator.clipboard.writeText(command);
        copied = true;
    } catch {
        const area = document.createElement(`textarea`);
        area.value = command;
        area.setAttribute(`readonly`, ``);
        area.style.position = `fixed`;
        area.style.opacity = `0`;
        document.body.append(area);
        area.select();
        copied = document.execCommand(`copy`);
        area.remove();
    }
    copy.textContent = copied ? `Copied` : `Copy failed`;
    setTimeout(() => {
        copy.textContent = `Copy`;
    }, 1600);
});

/* Scroll spy and auto-centering for the floating menu. */
const menuLinks = [...document.querySelectorAll(`.float-button`)];
const menu = document.querySelector(`.floating-menu`);
const reduceMotion = window.matchMedia(`(prefers-reduced-motion: reduce)`).matches;
let activeLink = null;

const centerMenu = (link) => {
    if (!menu || !link) return;
    const menuRect = menu.getBoundingClientRect();
    const linkRect = link.getBoundingClientRect();
    menu.scrollTo({
        left: linkRect.left - menuRect.left + menu.scrollLeft -
            (menuRect.width - linkRect.width) / 2,
        behavior: reduceMotion ? `auto` : `smooth`,
    });
};

const setActive = (target) => {
    const link = menuLinks.find((item) => item.dataset.target === target);
    if (!link || link === activeLink) return;
    activeLink = link;
    for (const item of menuLinks) {
        const active = item === link;
        item.classList.toggle(`is-selected`, active);
        if (active) item.setAttribute(`aria-current`, `page`);
        else item.removeAttribute(`aria-current`);
    }
    centerMenu(link);
};

const sections = menuLinks
    .map((link) => document.querySelector(link.dataset.target))
    .filter((node) => node && node.id !== `top`);

const onScroll = () => {
    const mark = window.scrollY + window.innerHeight * 0.45;
    let active = `#top`;
    for (const section of sections) {
        if (section.offsetTop <= mark) active = `#${section.id}`;
    }
    setActive(active);
};

window.addEventListener(`scroll`, onScroll, { passive: true });
window.addEventListener(`resize`, () => centerMenu(activeLink));
for (const link of menuLinks) {
    link.addEventListener(`click`, () => setActive(link.dataset.target));
}
onScroll();

/* Reveal on scroll, with a no-observer fallback. */
const revealItems = document.querySelectorAll(`.reveal`);
if (`IntersectionObserver` in window) {
    const observer = new IntersectionObserver((entries) => {
        for (const entry of entries) {
            if (!entry.isIntersecting) continue;
            entry.target.classList.add(`in`);
            observer.unobserve(entry.target);
        }
    }, { rootMargin: `0px 0px -8% 0px`, threshold: 0.08 });
    for (const item of revealItems) observer.observe(item);
} else {
    for (const item of revealItems) item.classList.add(`in`);
}
