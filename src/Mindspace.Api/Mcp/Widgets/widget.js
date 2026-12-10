(function () {
  var KIND = "__KIND__";
  var ORIGIN = "__ORIGIN__";
  var root = document.getElementById("card");
  var rpcId = 1;
  var pending = {};
  var hostReady = false;
  var lastWidth = 0;
  var lastHeight = 0;

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null && text !== "") node.textContent = String(text);
    return node;
  }
  function n0(value) {
    var number = Number(value);
    return Number.isFinite(number) ? Math.round(number).toLocaleString("en-US") : "";
  }
  function n1(value) {
    var number = Number(value);
    return Number.isFinite(number) ? (Math.round(number * 10) / 10).toLocaleString("en-US") : "";
  }
  function arr(value) { return Array.isArray(value) ? value : []; }
  function themeOf(explicit) {
    if (explicit === "dark" || explicit === "light") return explicit;
    var host = window.openai && (window.openai.theme || (window.openai.hostContext && window.openai.hostContext.theme));
    if (host === "dark" || host === "light") return host;
    return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  function applyTheme(theme) {
    document.documentElement.setAttribute("data-theme", themeOf(theme));
  }
  function notify(method, params) {
    try { window.parent.postMessage({ jsonrpc: "2.0", method: method, params: params || {} }, "*"); }
    catch (ignore) {}
  }
  function sendSizeChanged() {
    if (!hostReady || !root) return;
    var rect = root.getBoundingClientRect ? root.getBoundingClientRect() : { width: 0, height: 0 };
    var width = Math.ceil(rect.width || root.scrollWidth || document.documentElement.scrollWidth || 0);
    var height = Math.ceil(rect.height || root.scrollHeight || (document.body && document.body.scrollHeight) || 0);
    if (!width && !height) return;
    if (width === lastWidth && height === lastHeight) return;
    lastWidth = width;
    lastHeight = height;
    notify("ui/notifications/size-changed", { width: width, height: height });
  }
  function request(method, params) {
    return new Promise(function (resolve) {
      var id = rpcId++;
      pending[id] = resolve;
      try { window.parent.postMessage({ jsonrpc: "2.0", id: id, method: method, params: params || {} }, "*"); }
      catch (error) { resolve({ error: String(error) }); }
    });
  }
  function callTool(name, args) {
    if (window.openai && typeof window.openai.callTool === "function") {
      return Promise.resolve(window.openai.callTool(name, args)).then(function (result) {
        note("Sent to " + name);
        return result;
      });
    }
    return request("tools/call", { name: name, arguments: args }).then(function (result) {
      note("Sent to " + name);
      return result;
    });
  }
  function note(text) {
    var line = document.getElementById("note");
    if (line) line.textContent = text;
  }
  function link(label) {
    var a = el("a", "open", label || "Open in Mindspace");
    a.href = ORIGIN || "https://mindspace-vault.onrender.com";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    return a;
  }
  function ring(remaining, goal) {
    var wrap = el("div", "ring");
    var goalN = Number(goal);
    var left = Number(remaining);
    var ratio = Number.isFinite(goalN) && goalN > 0 && Number.isFinite(left) ? Math.max(0, Math.min(1, left / goalN)) : 0;
    var c = 2 * Math.PI * 46;
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 120 120");
    svg.innerHTML = '<circle cx="60" cy="60" r="46" class="track" fill="none" stroke-width="10"></circle><circle cx="60" cy="60" r="46" class="arc" fill="none" stroke-width="10" stroke-linecap="round" transform="rotate(-90 60 60)" stroke-dasharray="' + c.toFixed(2) + '" stroke-dashoffset="' + (c * (1 - ratio)).toFixed(2) + '"></circle>';
    wrap.appendChild(svg);
    var label = el("div", "ring-label");
    label.appendChild(el("strong", null, Number.isFinite(left) ? n0(left) : "—"));
    label.appendChild(el("span", null, "Remaining"));
    wrap.appendChild(label);
    return wrap;
  }
  function macro(name, eaten, goal, tone) {
    var row = el("div", "macro");
    var eatenN = Number(eaten) || 0;
    var goalN = Number(goal) || 0;
    var pct = goalN > 0 ? Math.max(0, Math.min(100, (eatenN / goalN) * 100)) : 0;
    row.appendChild(el("span", "name", name));
    var bar = el("div", "bar");
    var fill = el("i", tone);
    fill.style.width = pct + "%";
    bar.appendChild(fill);
    row.appendChild(bar);
    row.appendChild(el("b", null, n0(eatenN) + (goalN ? "/" + n0(goalN) : "") + " g"));
    return row;
  }
  function spark(points) {
    var svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 280 72");
    svg.setAttribute("class", "spark");
    var list = arr(points).filter(function (p) { return Number.isFinite(Number(p.kg)); });
    if (!list.length) return svg;
    var min = Math.min.apply(null, list.map(function (p) { return Number(p.kg); }));
    var max = Math.max.apply(null, list.map(function (p) { return Number(p.kg); }));
    if (min === max) { min -= 1; max += 1; }
    var d = list.map(function (p, i) {
      var x = list.length === 1 ? 140 : 8 + (i * 264) / (list.length - 1);
      var y = 64 - ((Number(p.kg) - min) / (max - min)) * 52;
      return (i ? "L" : "M") + x.toFixed(1) + " " + y.toFixed(1);
    }).join(" ");
    svg.innerHTML = '<path d="' + d + '" fill="none" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" class="spark-line"></path>';
    return svg;
  }
  function glasses(ml, goal) {
    var row = el("div", "glasses");
    var total = Math.max(1, Math.round((Number(goal) || 2000) / 250));
    var filled = Math.max(0, Math.min(total, Math.round((Number(ml) || 0) / 250)));
    for (var i = 0; i < total; i++) row.appendChild(el("span", i < filled ? "glass on" : "glass"));
    return row;
  }

  function renderLogged(data, title) {
    var entries = arr(data.entries);
    var today = data.today || {};
    var goal = today.goal || {};
    var totals = today.totals || {};
    var head = el("div", "split");
    var copy = el("div");
    copy.appendChild(el("p", "kicker", title || "Logged"));
    if (entries.length === 1) {
      var one = entries[0];
      copy.appendChild(el("h1", null, one.label || "Food"));
      copy.appendChild(el("p", "muted", n1(one.quantity) + " " + (one.unit || "g") + " · " + n0(one.calories) + " kcal"));
    } else {
      copy.appendChild(el("h1", null, entries.length + " foods"));
      copy.appendChild(el("p", "muted", n0(entries.reduce(function (s, e) { return s + (Number(e.calories) || 0); }, 0)) + " kcal"));
    }
    head.appendChild(copy);
    if (goal.calories) head.appendChild(ring(today.remaining, goal.calories));
    root.appendChild(head);
    if (goal.calories) {
      root.appendChild(macro("Protein", totals.protein, goal.protein, "teal"));
      root.appendChild(macro("Carbs", totals.carbs, goal.carbs, "blue"));
      root.appendChild(macro("Fat", totals.fat, goal.fat, "amber"));
    }
    entries.forEach(function (entry) {
      var row = el("div", "food");
      row.appendChild(el("div", null, (entry.label || "Food") + (entry.estimate ? " · check" : "")));
      row.appendChild(el("b", null, n0(entry.calories) + " kcal"));
      root.appendChild(row);
    });
    var undo = el("button", "ghost", "Undo");
    undo.type = "button";
    undo.addEventListener("click", function () {
      callTool("undo_last_fitness_write", { idempotency_key: data.idempotency_key, vault: data.vault || "Fitness" });
    });
    root.appendChild(undo);
    root.appendChild(link("Open Fitness"));
  }
  function renderChoose(data) {
    root.appendChild(el("p", "kicker", "Choose a food"));
    root.appendChild(el("h1", null, "Nothing logged yet"));
    arr(data.items).forEach(function (item) {
      if (item.status && item.status !== "ambiguous") return;
      root.appendChild(el("p", "muted", (item.text || "Item") + " · " + n1(item.quantity || 1) + " " + (item.unit || "g")));
      arr(item.candidates).forEach(function (candidate) {
        var button = el("button", "choice", candidate.name || candidate.id);
        button.type = "button";
        var kcal = candidate.kcal_per_100g != null ? candidate.kcal_per_100g : candidate.calories_per_100;
        button.appendChild(el("small", null, n0(kcal) + " kcal / 100 g"));
        button.addEventListener("click", function () {
          callTool("log_food", {
            idempotency_key: "pick-" + (candidate.id || "food") + "-" + Date.now(),
            date: data.date,
            vault: data.vault || "Fitness",
            items_json: JSON.stringify([{ food_id: candidate.id, quantity: item.quantity || 1, unit: item.unit || "g", meal: item.meal || "lunch" }])
          });
        });
        root.appendChild(button);
      });
    });
  }
  function renderSearch(data) {
    root.appendChild(el("p", "kicker", "Foods"));
    root.appendChild(el("h1", null, data.query ? "Results for " + data.query : "Foods"));
    arr(data.results).forEach(function (food) {
      var row = el("div", "food");
      var copy = el("div");
      copy.appendChild(el("strong", null, food.name));
      var serving = arr(food.servings)[0];
      copy.appendChild(el("p", "muted", n0(food.calories_per_100) + " kcal / 100 " + (food.basis === "per_100_ml" ? "ml" : "g") + (serving ? " · " + serving.label : "")));
      row.appendChild(copy);
      root.appendChild(row);
    });
    if (!arr(data.results).length) root.appendChild(el("p", "muted", "No foods matched."));
    root.appendChild(link("Open Fitness"));
  }
  function renderDay(data) {
    var goal = data.goal || {};
    var totals = data.totals || {};
    var head = el("div", "split");
    var copy = el("div");
    copy.appendChild(el("p", "kicker", data.date || "Today"));
    copy.appendChild(el("h1", null, "Today"));
    copy.appendChild(el("p", "muted", n0(totals.calories) + " kcal eaten"));
    head.appendChild(copy);
    head.appendChild(ring(data.remaining, goal.calories));
    root.appendChild(head);
    root.appendChild(macro("Protein", totals.protein, goal.protein, "teal"));
    root.appendChild(macro("Carbs", totals.carbs, goal.carbs, "blue"));
    root.appendChild(macro("Fat", totals.fat, goal.fat, "amber"));
    ["breakfast", "lunch", "dinner", "snacks"].forEach(function (meal) {
      var items = data.meals && arr(data.meals[meal]);
      var block = el("section", "meal");
      var title = el("div", "meal-head");
      title.appendChild(el("strong", null, meal.charAt(0).toUpperCase() + meal.slice(1)));
      title.appendChild(el("b", null, n0((data.mealCalories && data.mealCalories[meal]) || 0)));
      block.appendChild(title);
      if (!items.length) block.appendChild(el("p", "empty", "No foods logged yet"));
      items.forEach(function (entry) {
        var row = el("div", "food");
        row.appendChild(el("span", null, entry.label));
        row.appendChild(el("b", null, n0(entry.calories)));
        block.appendChild(row);
      });
      root.appendChild(block);
    });
    renderExercise(data, true);
    root.appendChild(link("Open Fitness"));
  }
  function renderGoals(data) {
    root.appendChild(el("p", "kicker", data.date || "Goals"));
    root.appendChild(el("h1", null, n0(data.calories) + " kcal"));
    root.appendChild(el("p", "muted", "Daily targets"));
    root.appendChild(macro("Protein", data.protein, data.protein, "teal"));
    root.appendChild(macro("Carbs", data.carbs, data.carbs, "blue"));
    root.appendChild(macro("Fat", data.fat, data.fat, "amber"));
    root.appendChild(link("Open Fitness"));
  }
  function renderWeight(data) {
    var points = arr(data.points);
    var latest = points.length ? points[points.length - 1] : { kg: data.kg, date: data.date };
    root.appendChild(el("p", "kicker", "Weight"));
    root.appendChild(el("h1", null, n1(latest.kg) + " kg"));
    root.appendChild(el("p", "muted", latest.date || data.date || ""));
    root.appendChild(spark(points.length ? points : [{ kg: data.kg }]));
    root.appendChild(link("Open Fitness"));
  }
  function renderWater(data) {
    var ml = data.waterMl != null ? data.waterMl : data.ml;
    var goal = data.waterGoalMl || 2000;
    root.appendChild(el("p", "kicker", "Water"));
    root.appendChild(el("h1", null, n0(ml) + " ml"));
    root.appendChild(el("p", "muted", n0(ml) + " of " + n0(goal) + " ml"));
    root.appendChild(glasses(ml, goal));
    root.appendChild(link("Open Fitness"));
  }
  function renderExercise(data, nested) {
    var rows = arr(data.exercise || data.rows);
    if (!nested) {
      root.appendChild(el("p", "kicker", "Exercise"));
      root.appendChild(el("h1", null, data.name || "Activity"));
      root.appendChild(el("p", "muted", n0(data.minutes) + " min" + (data.calories != null ? " · " + n0(data.calories) + " kcal" : "")));
    } else if (rows.length || data.exerciseCalories) {
      root.appendChild(el("p", "kicker", "Exercise"));
    }
    rows.forEach(function (row) {
      var line = el("div", "food");
      line.appendChild(el("span", null, row.name));
      line.appendChild(el("b", null, n0(row.minutes) + " min"));
      root.appendChild(line);
    });
    if (!nested) root.appendChild(el("p", "muted", "Exercise is tracked separately and does not add calories back."));
  }
  function renderUndo(data) {
    root.appendChild(el("p", "kicker", data.replayed ? "Already undone" : "Undone"));
    root.appendChild(el("h1", null, "Last write reversed"));
    root.appendChild(el("p", "muted", data.key || data.idempotency_key || ""));
    root.appendChild(link("Open Fitness"));
  }
  function renderSimple(kicker, title, detail) {
    root.appendChild(el("p", "kicker", kicker));
    root.appendChild(el("h1", null, title));
    if (detail) root.appendChild(el("p", "muted", detail));
    root.appendChild(link(KIND === "generic" ? "Open in Mindspace" : "Open Fitness"));
  }
  function fieldsOf(data) {
    var skip = { result: 1, operations: 1 };
    var rows = [];
    Object.keys(data || {}).forEach(function (key) {
      if (skip[key] || rows.length >= 6) return;
      var value = data[key];
      if (value == null || typeof value === "object") return;
      rows.push([key, String(value)]);
    });
    return rows;
  }
  function unwrapResult(data) {
    if (data && typeof data === "object" && !Array.isArray(data) && Object.prototype.hasOwnProperty.call(data, "result") && Object.keys(data).length === 1) {
      return data.result;
    }
    return data;
  }
  function renderGeneric(payload) {
    var status = payload && typeof payload === "object" && !Array.isArray(payload) ? payload.status : null;
    root.appendChild(el("p", "kicker", "Mindspace"));
    root.appendChild(el("h1", null, status ? String(status) : "Result"));
    if (Array.isArray(payload)) root.appendChild(el("p", "muted", payload.length + " items"));
    else if (payload != null && typeof payload !== "object") root.appendChild(el("p", "muted", String(payload)));
    else fieldsOf(payload).forEach(function (pair) {
      var row = el("div", "food");
      row.appendChild(el("span", null, pair[0]));
      row.appendChild(el("b", null, pair[1]));
      root.appendChild(row);
    });
    root.appendChild(link("Open in Mindspace"));
  }

  function paint(data) {
    root.replaceChildren();
    data = unwrapResult(data);
    if (data == null) data = {};
    if (KIND === "log-food" || KIND === "recipe") {
      if (data.status === "needs_input" || data.status === "ambiguous") renderChoose(data);
      else renderLogged(data, KIND === "recipe" ? "Recipe" : "Logged");
    } else if (KIND === "search") renderSearch(data);
    else if (KIND === "day") renderDay(data);
    else if (KIND === "goals") renderGoals(data);
    else if (KIND === "weight") renderWeight(data);
    else if (KIND === "water") renderWater(data);
    else if (KIND === "exercise") renderExercise(data, false);
    else if (KIND === "undo") renderUndo(data);
    else if (KIND === "init") renderSimple("Fitness", data.status === "already_initialized" ? "Already ready" : "Fitness is ready", arr(data.created).length ? arr(data.created).length + " files created" : "Databases are in place");
    else if (KIND === "diary-update") renderSimple("Diary", "Entry updated", data.id || "");
    else if (KIND === "diary-delete") renderSimple("Diary", "Entry removed", data.id || "");
    else if (KIND === "custom-food") renderSimple("My foods", data.name || "Custom food", "Saved to your catalog");
    else renderGeneric(data);
    var status = el("p", "note");
    status.id = "note";
    root.appendChild(status);
    sendSizeChanged();
  }

  var samples = {
    "log-food": { status: "logged", wrote: true, date: "2026-12-07", idempotency_key: "sample-paneer", entries: [{ label: "Paneer", quantity: 120, unit: "g", calories: 318, protein: 22, carbs: 4, fat: 24, meal: "lunch" }], today: { totals: { calories: 760, protein: 62, carbs: 140, fat: 30 }, goal: { calories: 2000, protein: 120, carbs: 250, fat: 60 }, remaining: 1240 } },
    choose: { status: "needs_input", wrote: false, date: "2026-12-07", items: [{ text: "paneer", status: "ambiguous", quantity: 100, unit: "g", meal: "lunch", candidates: [{ id: "paneer-raw", name: "Paneer, raw", kcal_per_100g: 265 }, { id: "paneer-bhurji", name: "Paneer bhurji", kcal_per_100g: 290 }] }] },
    search: { query: "paneer", results: [{ id: "paneer-raw", name: "Paneer, raw", calories_per_100: 265, basis: "per_100_g", servings: [{ label: "100 g", grams: 100 }] }, { id: "paneer-bhurji", name: "Paneer bhurji", calories_per_100: 180, basis: "per_100_g", servings: [{ label: "1 bowl", grams: 180 }] }] },
    day: { date: "2026-12-07", totals: { calories: 980, protein: 62, carbs: 140, fat: 30 }, goal: { calories: 2000, protein: 120, carbs: 250, fat: 60 }, remaining: 1240, mealCalories: { breakfast: 420, lunch: 560, dinner: 0, snacks: 0 }, meals: { breakfast: [{ label: "Poha", calories: 270 }, { label: "Masala chai", calories: 120 }], lunch: [{ label: "Chapati", calories: 240 }, { label: "Paneer bhurji", calories: 140 }], dinner: [], snacks: [] }, exercise: [{ name: "Walk", minutes: 30, calories: 120 }], exerciseCalories: 120 },
    goals: { date: "2026-12-07", calories: 2000, protein: 120, carbs: 250, fat: 60, status: "saved" },
    weight: { status: "logged", date: "2026-06-09", kg: 72.4, points: [{ date: "2026-05-12", kg: 73.2 }, { date: "2026-05-19", kg: 72.6 }, { date: "2026-05-26", kg: 73.4 }, { date: "2026-06-02", kg: 72.1 }, { date: "2026-06-09", kg: 72.4 }] },
    water: { status: "logged", date: "2026-12-07", ml: 250, waterMl: 1250, waterGoalMl: 2000 },
    exercise: { status: "logged", date: "2026-12-07", name: "Walk", minutes: 30, calories: 120, exercise: [{ name: "Walk", minutes: 30 }] },
    undo: { key: "sample-paneer", replayed: false },
    init: { status: "initialized", created: ["Fitness/Foods.database.json"] },
    "diary-update": { status: "updated", id: "d-1" },
    "diary-delete": { status: "deleted", id: "d-1" },
    "custom-food": { status: "created", name: "Homemade paneer" },
    recipe: { status: "logged", idempotency_key: "sample-recipe", entries: [{ label: "Dal tadka", quantity: 1, unit: "cup", calories: 180, meal: "lunch" }], today: { totals: { calories: 180, protein: 9, carbs: 22, fat: 6 }, goal: { calories: 2000, protein: 120, carbs: 250, fat: 60 }, remaining: 1820 } },
    generic: { status: "saved", path: "Welcome.md", name: "Welcome" }
  };

  function dataFromHost(message) {
    if (!message) return null;
    var params = message.params || message.result || message;
    if (params.structuredContent != null) return params.structuredContent;
    if (params.toolResult && params.toolResult.structuredContent != null) return params.toolResult.structuredContent;
    if (params.toolOutput != null) return params.toolOutput;
    if (params.result && params.result.structuredContent != null) return params.result.structuredContent;
    return null;
  }
  function readOpenAiGlobals(event) {
    var globals = event && event.detail && event.detail.globals;
    if (globals) {
      if (globals.theme) applyTheme(globals.theme);
      if (globals.toolOutput != null) return globals.toolOutput;
      if (globals.structuredContent != null) return globals.structuredContent;
    }
    if (window.openai) {
      if (window.openai.theme || (window.openai.hostContext && window.openai.hostContext.theme)) applyTheme();
      if (window.openai.toolOutput != null) return window.openai.toolOutput;
      if (window.openai.structuredContent != null) return window.openai.structuredContent;
    }
    return null;
  }
  window.addEventListener("openai:set_globals", function (event) {
    var next = readOpenAiGlobals(event);
    if (next != null) paint(next);
  });
  window.addEventListener("message", function (event) {
    var msg = event.data;
    if (!msg || msg.jsonrpc !== "2.0") return;
    if (msg.id && pending[msg.id]) { pending[msg.id](msg); delete pending[msg.id]; return; }
    if (msg.method === "ui/notifications/tool-result") {
      var next = dataFromHost(msg);
      if (next != null) paint(next);
    }
    if (msg.method === "ui/notifications/host-context-changed") applyTheme(msg.params && (msg.params.theme || msg.params.colorScheme));
  });

  var query = new URLSearchParams(location.search);
  applyTheme(query.get("theme"));
  var sample = query.get("sample");
  var initial = null;
  if (sample === "1" || sample === "true") initial = samples[KIND];
  else if (sample) initial = samples[sample] || samples[KIND];
  else initial = readOpenAiGlobals(null);
  if (initial != null) paint(initial);
  if (!sample) {
    try {
      if (typeof ResizeObserver === "function" && root) {
        var observer = new ResizeObserver(function () { sendSizeChanged(); });
        observer.observe(root);
      }
    } catch (ignore) {}
    request("ui/initialize", {
      protocolVersion: "2026-01-26",
      appInfo: { name: "mindspace", version: "1.0.0" },
      appCapabilities: {}
    }).then(function (reply) {
      if (!reply || reply.error || !reply.result) return;
      var result = reply.result;
      applyTheme(result.hostContext && (result.hostContext.theme || result.hostContext.colorScheme));
      hostReady = true;
      notify("ui/notifications/initialized", {});
      sendSizeChanged();
      var payload = dataFromHost(result) || (result.toolResult && result.toolResult.structuredContent);
      if (payload != null) paint(payload);
    });
  }
  try {
    if (window.matchMedia) {
      var media = window.matchMedia("(prefers-color-scheme: dark)");
      if (media && media.addEventListener) media.addEventListener("change", function () { if (!query.get("theme")) applyTheme(); });
    }
  } catch (ignore) {}
})();
