/* Design preview only: scripted, no server. Names, prices and times come from the real dataset. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const P = window.PHOTOS;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const EASE = "cubic-bezier(.2,.8,.2,1)";
/** One gate for every scripted animation: under reduced motion nothing plays. */
const anim = (el, frames, o) =>
  calm.matches || !el ? null : el.animate(frames, { easing: EASE, fill: "backwards", ...o });
const sleep = (ms) => new Promise((r) => setTimeout(r, calm.matches ? Math.min(ms, 60) : ms));
const icon = (d, s = 20) =>
  `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const kolam = (id) =>
  `<svg class="kolam" aria-hidden="true"><defs><pattern id="${id}" width="56" height="56" patternUnits="userSpaceOnUse"><g fill="none" stroke="currentColor" stroke-width="2"><circle cx="28" cy="28" r="20"/><circle cx="0" cy="0" r="20"/><circle cx="56" cy="0" r="20"/><circle cx="0" cy="56" r="20"/><circle cx="56" cy="56" r="20"/></g><g fill="currentColor"><circle cx="28" cy="28" r="3"/><circle cx="0" cy="0" r="3"/><circle cx="56" cy="0" r="3"/><circle cx="0" cy="56" r="3"/><circle cx="56" cy="56" r="3"/></g></pattern></defs><rect width="100%" height="100%" fill="url(#${id})"/></svg>`;
const veg = '<span class="vm" role="img" aria-label="Vegetarian"></span>';
const star = icon(
  '<path fill="currentColor" d="M12 3l2.700 5.700 6.300.8-4.600 4.300 1.200 6.200L12 17l-5.600 3 1.200-6.200L3 9.500l6.300-.8z"/>',
  13,
);
const ALT = {
  "medu-vada": "Two medu vadas on a glass plate with coconut chutney",
  "aloo-paratha": "Aloo parathas with butter, onion, green chillies and lassi",
  "aloo-paratha-b": "Aloo paratha quarters with curd and pickle",
  dabeli: "Dabeli buns filled with spiced potato, peanuts and pomegranate",
  "gulab-jamun": "Two gulab jamuns in syrup",
  rasmalai: "Rasmalai in saffron milk with pistachio",
  "idli-sambar": "Six idlis with a bowl of sambar",
  "paneer-butter-masala": "Paneer butter masala finished with cream and coriander",
  "schezwan-fried-rice": "Vegetable schezwan fried rice with a bowl of gravy",
  "kadai-paneer": "Kadai paneer in a steel kadai with naan",
  "fruit-custard": "Fruit custard in a glass bowl",
  "pav-bhaji": "Pav bhaji with buttered buns, onion and lemon",
  "bhel-puri": "A plate of bhel puri with tomato and coriander",
  "mysore-masala-dosa": "Mysore masala dosa with coconut chutney",
  "masala-dosa": "Masala dosa cone with chutney and sambar",
  "rava-upma": "Rava upma on a banana leaf with chutney",
  "lemon-rice": "Lemon rice with curry leaves, red chilli and lime",
};

/* ---------- Home ---------- */
const CUISINES = [
  ["All", "sunk", '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3.500"/>'],
  [
    "South Indian",
    "saffron-soft",
    '<path d="M4 18L15 4c4 2 6 7 4 12z"/><path d="M8 18c2-5 5-8 9-9"/>',
  ],
  [
    "North Indian",
    "chilli-soft",
    '<path d="M4 11h16a8 8 0 01-16 0z"/><path d="M9 4c-1 1.500 1 2.500 0 4M14 4c-1 1.500 1 2.500 0 4"/>',
  ],
  [
    "Biryani",
    "turmeric-soft",
    '<path d="M5 10h14l-1.500 8a2 2 0 01-2 2h-7a2 2 0 01-2-2z"/><path d="M4 10c0-3 4-5 8-5s8 2 8 5M12 5V3"/>',
  ],
  [
    "Chinese",
    "chilli-soft",
    '<path d="M4 12h16a8 8 0 01-16 0z"/><path d="M8 12V7m4 5V6m4 6V7M13 3l7-1M13 6l7-1"/>',
  ],
  ["Street Food", "saffron-soft", '<path d="M5 13a7 7 0 0114 0z"/><path d="M4 16h16M6 19h12"/>'],
  [
    "Seafood",
    "mint-soft",
    '<path d="M3 12c4-6 11-6 15 0-4 6-11 6-15 0z"/><path d="M18 12l3-4v8zM8 11.500v.01"/>',
  ],
  [
    "Healthy",
    "mint-soft",
    '<path d="M5 19C4 10 10 4 20 4c0 10-6 16-15 15z"/><path d="M5 19c3-5 6-8 10-10"/>',
  ],
  [
    "Desserts",
    "turmeric-soft",
    '<circle cx="8.500" cy="14" r="4.500"/><circle cx="16" cy="14" r="4.500"/><circle cx="12" cy="7.500" r="4"/>',
  ],
];
// name, cuisine, rating, min, km, dish, price, photo
const R = {
  85: ["Sweet Corner 85", "South Indian", "4.6", 22, "2.1", "Medu Vada", 341, "medu-vada"],
  25: ["Dosa Co 25", "North Indian", "3.6", 27, "3.9", "Aloo Paratha (Combo)", 341, "aloo-paratha"],
  109: ["Urban Junction 109", "Street Food", "4.4", 28, "4.1", "Dabeli (Large)", 92, "dabeli"],
  97: [
    "Dosa Junction 97",
    "North Indian",
    "3.8",
    29,
    "4.4",
    "Aloo Paratha (Combo)",
    228,
    "aloo-paratha",
  ],
  7: ["Dosa Junction 7", "Desserts", "3.6", 29, "4.4", "Gulab Jamun (Regular)", 148, "gulab-jamun"],
  31: ["Biryani Express 31", "Desserts", "4.7", 39, "7.7", "Rasmalai (Large)", 124, "rasmalai"],
  1: ["Chaat Hub 1", "South Indian", "4.7", 42, "8.7", "Idli Sambar (Combo)", 343, "idli-sambar"],
  73: [
    "Tadka Cafe 73",
    "North Indian",
    "4.6",
    32,
    "5.5",
    "Paneer Butter Masala",
    409,
    "paneer-butter-masala",
  ],
  19: [
    "Royal Co 19",
    "Chinese",
    "4.4",
    41,
    "8.4",
    "Schezwan Fried Rice",
    286,
    "schezwan-fried-rice",
  ],
  49: [
    "Chaat House 49",
    "North Indian",
    "4.1",
    39,
    "7.8",
    "Kadai Paneer (Combo)",
    184,
    "kadai-paneer",
  ],
  55: ["Desi Cafe 55", "Desserts", "4.0", 46, "10.0", "Fruit Custard", 100, "fruit-custard"],
  61: ["Royal Darbar 61", "Street Food", "3.7", 35, "6.6", "Pav Bhaji (Large)", 114, "pav-bhaji"],
  37: ["Urban Co 37", "Street Food", "3.7", 39, "7.8", "Bhel Puri (Regular)", 136, "bhel-puri"],
};
const RAILS = [
  ["Fastest near you", "Open now, quickest delivery first", "mint-soft", [85, 25, 109, 97, 7, 73]],
  ["Top rated", "", "", [31, 1, 85, 73, 109, 19]],
  ["Dishes under ₹200", "Before delivery and GST", "turmeric-soft", [31, 109, 49, 55, 61, 37]],
];
/** Same dish twice in a row: the second card takes the dish's second photo. */
function rowPhotos(ids) {
  const used = new Set();
  return ids.map((id) => {
    const key = [R[id][7], `${R[id][7]}-b`].find((k) => P[k] && !used.has(k));
    used.add(key);
    return key;
  });
}
const card = (id, photo) => {
  const [n, c, r, m, km, d, p] = R[id];
  return `<li><button class="rc" data-r="${id}" aria-label="${n}, ${c}, rated ${r}, ${m} minutes. ${d}, ₹${p}"><div class="ph"><img src="${P[photo]}" alt="${ALT[photo]}" width="366" height="226"><span class="frost r num">${star}${r}</span><span class="frost d">${veg}<span>${d}</span><span class="num">₹${p}</span></span></div><div class="t"><span>${n}</span><span class="eta num">${m} min</span></div><p class="meta num">${c} · ${km} km</p></button></li>`;
};
function rails(filter) {
  const html = RAILS.map(([t, s, tone, ids]) => {
    const l = ids.filter((i) => filter === "All" || R[i][1] === filter);
    if (!l.length) return "";
    const ph = rowPhotos(l);
    return `<section class="rail ${tone ? "tone" : "plain"}" ${tone ? `style="--tone:var(--${tone})"` : ""}><header><div><h2>${t}</h2>${s ? `<p class="meta">${s}</p>` : ""}</div><div class="arrows"><button data-s="-1" aria-label="Scroll ${t} back">${icon('<path d="M15 5l-7 7 7 7"/>')}</button><button data-s="1" aria-label="Scroll ${t} forward">${icon('<path d="M9 5l7 7-7 7"/>')}</button></div></header><ul class="track">${l.map((i, k) => card(i, ph[k])).join("")}</ul></section>`;
  }).join("");
  $("#rails").innerHTML =
    html ||
    '<section class="rail plain"><h2>Not in this preview</h2><p class="meta">The sample has no open restaurant for this cuisine. The live app has.</p></section>';
  const io = new IntersectionObserver(
    (es) => {
      for (const e of es) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        $$("li", e.target).forEach((li, i) =>
          anim(li, [{ opacity: 0, transform: "translateY(14px)" }, {}], {
            duration: 320,
            delay: i * 40,
          }),
        );
      }
    },
    { threshold: 0.15 },
  );
  $$("#rails .track").forEach((t) => io.observe(t));
  $$("#rails .rc").forEach((b) => (b.onclick = () => openMenu(b)));
  $$("#rails [data-s]").forEach(
    (b) =>
      (b.onclick = () => {
        const t = b.closest(".rail").querySelector(".track");
        t.scrollBy({
          left: b.dataset.s * t.clientWidth,
          behavior: calm.matches ? "auto" : "smooth",
        });
      }),
  );
}
function movePill(btn, instant) {
  const pill = $(".pill");
  const from = pill.getBoundingClientRect();
  Object.assign(pill.style, {
    left: `${btn.offsetLeft}px`,
    top: `${btn.offsetTop}px`,
    width: `${btn.offsetWidth}px`,
    height: `${btn.offsetHeight}px`,
  });
  const to = pill.getBoundingClientRect();
  if (!instant)
    anim(
      pill,
      [
        { transform: `translateX(${from.left - to.left}px)`, width: `${from.width}px` },
        { transform: "none", width: `${to.width}px` },
      ],
      { duration: 300 },
    );
}
let loadRun = 0;
function home() {
  $("#cuisines").innerHTML =
    `<span class="pill"></span>${CUISINES.map(([n, t, d], i) => `<button aria-pressed="${!i}"><span class="ic" style="--tone:var(--${t})">${icon(d)}</span><span>${n}</span></button>`).join("")}`;
  $$("#cuisines button").forEach(
    (b, i) =>
      (b.onclick = async () => {
        $$("#cuisines button").forEach((x) => x.setAttribute("aria-pressed", x === b));
        movePill(b);
        const run = ++loadRun;
        $("#rails").innerHTML =
          `<section class="rail plain" aria-busy="true"><ul class="track">${'<li><div class="skel"></div></li>'.repeat(4)}</ul></section>`;
        await sleep(500);
        if (run === loadRun) rails(CUISINES[i][0]);
      }),
  );
  rails("All");
}

/* ---------- Pages ---------- */
function setPage(p) {
  $$("[data-page]").forEach((x) => (x.hidden = x.dataset.page !== p));
  $$("[data-go]").forEach((x) =>
    x.classList.contains("rv")
      ? x.setAttribute("aria-pressed", x.dataset.go === p)
      : x.toggleAttribute("aria-current", x.dataset.go === p),
  );
  if (p === "home") movePill($('#cuisines [aria-pressed="true"]'), true);
  scrollTo(0, 0);
}
function go(p, after) {
  const swap = () => {
    setPage(p);
    after?.();
  };
  if (document.startViewTransition && !calm.matches) return document.startViewTransition(swap);
  swap();
}
/** List → menu: the card's photo morphs into the menu photo. */
function openMenu(b) {
  const img = $("img", b);
  const [n, c, r, , km, d, p] = R[b.dataset.r];
  img.style.viewTransitionName = "shot";
  const swap = () => {
    img.style.viewTransitionName = "";
    $("#mimg").src = img.src;
    $("#mimg").alt = img.alt;
    $("#mdish").innerHTML = `${veg}<span>${d}</span><span class="num">₹${p}</span>`;
    $("#mname").textContent = n;
    $("#mfacts").innerHTML =
      `<span>${c}</span><span>★ ${r}</span><span>Hours 10:00–23:00</span><span>${km} km · Bengaluru</span>`;
    $("#mimg").style.viewTransitionName = "shot";
  };
  const t = go("menu", swap);
  if (t) t.finished.finally(() => ($("#mimg").style.viewTransitionName = ""));
}

/* ---------- Menu ---------- */
const DISHES = [
  ["Mysore Masala Dosa", 343, 42, 4, "No allergens listed", "mysore-masala-dosa"],
  ["Masala Dosa (Regular)", 286, 62, 2, "No allergens listed", "masala-dosa"],
  ["Rava Upma", 343, 42, 1, "contains gluten, tree nut", "rava-upma"],
  ["Lemon Rice (Regular)", 228, 57, 2, "contains peanut", "lemon-rice"],
  ["Idli Sambar", 286, 62, 2, "No allergens listed", "idli-sambar"],
  ["Medu Vada", 343, 50, 2, "No allergens listed", "medu-vada"],
];
const qty = {};
const count = () => Object.values(qty).reduce((a, b) => a + b, 0);
function badge() {
  const n = count();
  $("#badge").textContent = n;
  $("#badge").classList.toggle("on", n > 0);
  anim(
    $("#badge"),
    [{ transform: "scale(1)" }, { transform: "scale(1.35)" }, { transform: "scale(1)" }],
    { duration: 280 },
  );
  const sub = DISHES.reduce((s, d, i) => s + d[1] * (qty[i] ?? 0), 0);
  const total = sub + 20 + sub * 0.05;
  $("#cbar").hidden = !n;
  $("#cbart").innerHTML =
    `<b>${n} item${n === 1 ? "" : "s"}</b> · ₹${total.toLocaleString("en-IN", { minimumFractionDigits: total % 1 ? 2 : 0, maximumFractionDigits: 2 })} incl. delivery and GST`;
}
function fly(src) {
  if (calm.matches) return;
  const a = src.getBoundingClientRect();
  const b = $("#badge").getBoundingClientRect();
  const c = src.cloneNode();
  c.className = "fly";
  c.alt = "";
  Object.assign(c.style, {
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
  });
  document.body.append(c);
  const dx = b.left + b.width / 2 - a.left - a.width / 2;
  const dy = b.top + b.height / 2 - a.top - a.height / 2;
  c.animate(
    [
      { transform: "none", opacity: 1 },
      {
        transform: `translate(${dx * 0.55}px,${dy * 0.75 - 30}px) scale(.55)`,
        opacity: 1,
        offset: 0.55,
      },
      { transform: `translate(${dx}px,${dy}px) scale(.12)`, opacity: 0.4 },
    ],
    { duration: 480, easing: "cubic-bezier(.4,0,.3,1)" },
  ).finished.then(() => c.remove());
}
function act(i, dir) {
  const a = $(`#act${i}`);
  const q = qty[i] ?? 0;
  const n = DISHES[i][0];
  a.innerHTML = q
    ? `<div class="step"><button aria-label="Remove one ${n}">−</button><div class="roll num" aria-live="polite"><div>${q}</div></div><button aria-label="Add one more ${n}">+</button></div>`
    : `<button class="btn add" aria-label="Add ${n}">Add</button>`;
  const set = (d) => {
    qty[i] = Math.max(0, q + d);
    act(i, d);
    badge();
    const f = $$("button", a);
    (d > 0 ? f.at(-1) : f[0]).focus({ preventScroll: true });
  };
  if (q) {
    const [m, p] = $$("button", a);
    m.onclick = () => set(-1);
    p.onclick = () => set(1);
    if (dir)
      anim($(".roll div", a), [{ transform: `translateY(${dir * 22}px)`, opacity: 0 }, {}], {
        duration: 200,
      });
  } else
    $("button", a).onclick = () => {
      fly($(`#dimg${i}`));
      set(1);
    };
}
function menu() {
  $("#dishes").innerHTML = DISHES.map(
    ([n, p, m, s, al, k], i) =>
      `<li class="dish"><img id="dimg${i}" src="${P[k]}" alt="${ALT[k]}" width="128" height="108"><div class="b"><div class="nm">${veg}<span>${n}</span></div><p class="pr num">₹${p}</p><p class="meta num">${m} min · Spice ${s} of 5</p><p class="meta">${al}</p></div><div class="act" id="act${i}"></div></li>`,
  ).join("");
  DISHES.forEach((_, i) => act(i));
}

/* ---------- Genie ---------- */
const LEAF = [
  "M15 22C8 19 7 12 10 7C16 10 18 16 15 22Z",
  "M24 19.500C26 26 32 29 38 28C37 22 31 18.500 24 19.500Z",
  "M34 16C28 12 28 5 32 1C37 5 38 11 34 16Z",
];
const twig = (n, bud) =>
  `<svg class="twig" viewBox="0 0 52 30" aria-hidden="true"><path class="stem" d="M3 25C16 24 30 19 48 9"/>${LEAF.map((d, i) => `<path class="leaf ${i < n ? "on" : i === n && bud ? "bud" : ""}" d="${d}"/>`).join("")}</svg>`;
const EMPTY = '<h2>Cart</h2><p class="meta">Your dishes appear here as Genie adds them.</p>';
const FULL = `<h2>Cart</h2><p class="meta">Chaat Hub 1</p><div class="row" style="margin:12px 0"><span style="display:flex;gap:8px;align-items:center">${veg}1 × Mysore Masala Dosa</span><span class="num">₹343</span></div><div class="num meta"><div class="row"><span>Delivery and GST</span><span>₹37.15</span></div><div class="row" style="color:var(--ink);font-size:18px;font-weight:650"><span>Total</span><span>₹380.15</span></div></div><div class="budget"><i></i></div><p class="meta num" style="color:var(--ok)">₹119.85 left of your ₹500 budget</p>`;
let run = 0;
let timer;
function say(html, cls) {
  const e = document.createElement("div");
  e.className = cls;
  e.innerHTML = html;
  $("#log").append(e);
  $("#log").scrollTop = 1e6;
  if (cls !== "conf")
    anim(e, [{ opacity: 0, transform: "translateY(8px)" }, {}], { duration: 240 });
  return e;
}
async function think(id, steps) {
  const e = say(`${twig(0, true)}<span class="lab"></span>`, "think");
  const lv = $$(".leaf", e);
  for (let i = 0; i < steps.length; i++) {
    $(".lab", e).textContent = steps[i][0];
    $("#sr").textContent = steps[i][0];
    await sleep(steps[i][1]);
    if (id !== run) return e.remove();
    steps[i][2]?.();
    lv[i]?.classList.replace("bud", "on");
    lv[i + 1]?.classList.add("bud");
  }
  await sleep(300);
  e.remove();
}
function cart(full) {
  const c = $("#gcart");
  c.innerHTML = full ? FULL : EMPTY;
  $("#mb").hidden = !full;
  c.classList.remove("flash");
  if (full) {
    void c.offsetWidth;
    c.classList.add("flash");
  }
}
async function genie() {
  const id = ++run;
  clearInterval(timer);
  $("#log").innerHTML = "";
  cart(false);
  say("Something spicy, under my budget", "u");
  await think(id, [
    ["Searching Bengaluru kitchens", 1300],
    ["Adding Mysore Masala Dosa to your cart", 1100, () => cart(true)],
    ["Checking the price and delivery time", 1100],
  ]);
  if (id !== run) return;
  say(`${twig(3)}<span class="num">How I did this · 3 steps</span>`, "trace");
  say(
    "Mysore Masala Dosa from Chaat Hub 1 is the spicy one: 4 out of 5. It fits your ₹500 budget and arrives in about 42 minutes.",
    "a",
  );
  // Allergens, prices, the total and both buttons are in place from the first frame. Only the photo and title scale in.
  const c = say(
    `<div class="cbody"><img src="${P["mysore-masala-dosa"]}" alt="${ALT["mysore-masala-dosa"]}" width="92" height="92"><div style="flex:1;min-width:0"><h3>Chaat Hub 1</h3><div class="row"><span style="display:flex;gap:8px">${veg.replace('class="vm"', 'class="vm" style="margin-top:3px"')}1 × Mysore Masala Dosa</span><span class="num">₹343</span></div><p class="meta" style="margin-top:3px">Spice 4 of 5 · No allergens listed</p></div></div><div class="tot num"><div class="row"><span>Delivery</span><span>₹20</span></div><div class="row"><span>GST</span><span>₹17.15</span></div><div class="row t"><span>Total</span><span>₹380.15</span></div><div class="row"><span>Arrives in</span><span>about 42 min</span></div></div><div class="foot"><span class="held num"><svg class="ring" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="13"/><circle class="fg" cx="16" cy="16" r="13" pathLength="300" stroke-dasharray="300"/></svg><span>Price held for <span class="cd">5:00</span></span></span><button class="btn">Change it</button><button class="btn p" id="place">Place order</button></div>`,
    "conf",
  );
  anim($("img", c), [{ transform: "scale(.8)", opacity: 0 }, {}], { duration: 260 });
  anim(
    $("h3", c),
    [{ transform: "scale(.94)", opacity: 0, transformOrigin: "left" }, { transformOrigin: "left" }],
    { duration: 260 },
  );
  let left = 300;
  timer = setInterval(() => {
    left = Math.max(0, left - 1);
    $(".cd", c).textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
    $(".fg", c).style.strokeDashoffset = 300 - left;
  }, 1000);
  $("#place").onclick = () => place(c);
}
function burst(el) {
  if (calm.matches) return;
  const b = el.getBoundingClientRect();
  const shapes = [
    '<circle cx="6" cy="6" r="4"/>',
    '<path d="M1 11C1 4 5 1 11 1c0 7-4 10-10 10z"/>',
    '<rect x="2" y="4" width="8" height="4" rx="2"/>',
  ];
  const tones = ["turmeric", "saffron", "chilli", "mint", "primary"];
  for (let i = 0; i < 26; i++) {
    const s = document.createElement("span");
    s.className = "bit";
    s.innerHTML = `<svg viewBox="0 0 12 12" fill="var(--${tones[i % 5]})">${shapes[i % 3]}</svg>`;
    Object.assign(s.style, { left: `${b.left + 14}px`, top: `${b.top + 14}px` });
    document.body.append(s);
    const a = -Math.PI / 2 + ((i / 25) * 2 - 1) * 1.45;
    const d = 90 + ((i * 47) % 100);
    const x = Math.cos(a) * d * 1.5;
    const y = Math.sin(a) * d;
    s.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: `translate(${x}px,${y}px) rotate(${i * 40}deg)`, opacity: 1, offset: 0.45 },
        { transform: `translate(${x * 1.2}px,${y + 130}px) rotate(${i * 80}deg)`, opacity: 0 },
      ],
      { duration: 1100, easing: "cubic-bezier(.15,.7,.4,1)" },
    ).finished.then(() => s.remove());
  }
}
async function place(c) {
  const id = ++run;
  clearInterval(timer);
  $(".foot", c).innerHTML = '<span class="meta">You confirmed this order.</span>';
  say("Yes, cash on delivery", "u");
  await think(id, [["Placing your order", 1200]]);
  if (id !== run) return;
  const e = say(
    '<svg class="tick" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="20"/><path d="M12 21l6 6 11-13"/></svg><span>Order placed. Arriving in about 42 min.</span>',
    "placed",
  );
  $("#sr").textContent = "Order placed";
  anim($(".tick path", e), [{ strokeDashoffset: 24 }, { strokeDashoffset: 0 }], {
    duration: 380,
    delay: 120,
  });
  burst($(".tick", e));
  cart(false);
  const t = say('<button class="btn">Track order</button>', "a");
  $("button", t).onclick = () => go("track", () => track(0));
}

/* ---------- Tracking ---------- */
const ST = [
  ["Placed", "21:27"],
  ["Accepted", "21:28"],
  ["Preparing", "21:31"],
  ["Out for delivery", "21:49"],
  ["Delivered", "22:09"],
];
const HEAD = [
  "Arriving about 22:09",
  "Arriving about 22:09",
  "Arriving about 22:09",
  "Arriving about 22:09",
  "Delivered at 22:09",
];
let ts = 0;
let ride;
function track(n) {
  ts = n;
  cancelAnimationFrame(ride);
  const ol = $("#tl");
  if (!ol.children.length)
    ol.innerHTML = ST.map(
      ([s], i) =>
        `<li><span class="dot">${icon('<path stroke-width="3.500" d="M5 12.500l5 5 9-11"/>', 14)}</span>${i < 4 ? '<span class="ln"><i></i></span>' : ""}<span>${s}</span><span class="num tm"></span></li>`,
    ).join("");
  [...ol.children].forEach((li, i) => {
    li.className = i < n ? "done" : i === n ? "now" : "";
    li.toggleAttribute("aria-current", i === n);
    if (i === n) li.setAttribute("aria-current", "step");
    $(".tm", li).textContent = (i > n ? "~" : "") + ST[i][1];
  });
  ol.classList.toggle("fin", n === 4);
  $("#thead").textContent = HEAD[n];
  $("#tsub").textContent = `Chaat Hub 1 · ${ST[n][0]}`;
  $("#can").hidden = n > 1;
  const path = $("#rp");
  const len = path.getTotalLength();
  const prog = $("#rprog");
  const sc = $("#scoot");
  const at = (f) => {
    const a = path.getPointAtLength(len * f);
    const b = path.getPointAtLength(Math.min(len, len * f + 2));
    const tilt = Math.max(-14, Math.min(14, (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI));
    sc.setAttribute("transform", `translate(${a.x} ${a.y}) rotate(${tilt})`);
    prog.style.strokeDasharray = `${len * f} ${len}`;
  };
  sc.style.display = n === 3 ? "" : "none";
  if (n < 3) return at(0);
  if (n === 4) return at(1);
  if (calm.matches) return at(0.55);
  // Eases to where the elapsed time says the order is, then rests. No endless loop.
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / 1800);
    at(0.55 * (1 - (1 - k) ** 3));
    if (k < 1) ride = requestAnimationFrame(step);
  };
  ride = requestAnimationFrame(step);
}

/* ---------- Boot ---------- */
$$("[data-k]").forEach((x) => (x.outerHTML = kolam(x.dataset.k)));
$("#plate").src = P["veg-thali"];
$("#mimg").src = P["idli-sambar"];
home();
menu();
$$("[data-go]").forEach(
  (b) =>
    (b.onclick = () =>
      go(b.dataset.go, () => {
        if (b.dataset.go === "genie") genie();
        if (b.dataset.go === "track") track(ts);
      })),
);
$("#theme").onclick = (e) => {
  const d = document.documentElement.classList.toggle("dark");
  e.target.setAttribute("aria-pressed", d);
};
$("#next").onclick = () => track((ts + 1) % 5);
$("#replay").onclick = () => go("genie", genie);
const q = new URLSearchParams(location.search);
if (q.get("theme") === "dark") $("#theme").click();
setPage(q.get("page") ?? "home");
if (q.get("page") === "genie") genie();
track(+(q.get("step") ?? 0));
document.fonts.ready.then(() => {
  if (!$('[data-page="home"]').hidden) movePill($('#cuisines [aria-pressed="true"]'), true);
});
addEventListener("resize", () => {
  if (!$('[data-page="home"]').hidden) movePill($('#cuisines [aria-pressed="true"]'), true);
});
