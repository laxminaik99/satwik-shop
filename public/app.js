// ---- Edit these lines ----
const WHATSAPP = "910000000000"; // WhatsApp number with country code, no + or spaces
const QR_ONLY = true; // true = online payment shows only the UPI QR code
const QR_ONLY_IN_TEST = false; // false = in Test Mode show all methods so you can test with success@razorpay
let SHIP_KA = 35,
  SHIP_OTHER = 45,
  FREE_ABOVE = 0,
  shipState = "Karnataka"; // prices are loaded from the server (admin panel > Shipping)
const STATES = [
  "Andaman and Nicobar Islands",
  "Andhra Pradesh",
  "Arunachal Pradesh",
  "Assam",
  "Bihar",
  "Chandigarh",
  "Chhattisgarh",
  "Dadra and Nagar Haveli and Daman and Diu",
  "Delhi",
  "Goa",
  "Gujarat",
  "Haryana",
  "Himachal Pradesh",
  "Jammu and Kashmir",
  "Jharkhand",
  "Karnataka",
  "Kerala",
  "Ladakh",
  "Lakshadweep",
  "Madhya Pradesh",
  "Maharashtra",
  "Manipur",
  "Meghalaya",
  "Mizoram",
  "Nagaland",
  "Odisha",
  "Puducherry",
  "Punjab",
  "Rajasthan",
  "Sikkim",
  "Tamil Nadu",
  "Telangana",
  "Tripura",
  "Uttar Pradesh",
  "Uttarakhand",
  "West Bengal",
];
// --------------------------
let P = [];
const FIL = [
  ["all", "All cereals"],
  ["6m", "For babies 6m+"],
  ["fam", "For the family"],
];
const $ = (s) => document.querySelector(s),
  inr = (n) => "₹" + n.toLocaleString("en-IN");
let cart = {},
  filter = "all",
  stage = "cart";
try {
  cart = JSON.parse(localStorage.getItem("satwik-cart") || "{}");
} catch (e) {}
const save = () => {
  try {
    localStorage.setItem("satwik-cart", JSON.stringify(cart));
  } catch (e) {}
};
const carton = (p) =>
  `<img src="images/${p.img}" alt="${esc(p.name)}" width="300" height="360">`;
function renderStage() {
  $("#stage").innerHTML =
    `<div class="side l">${carton(P[0])}</div><div class="hero-box">${carton(P[3])}</div><div class="side r">${carton(P[2])}</div><span class="fl" style="top:4%;left:8%">🌾</span><span class="fl" style="top:8%;right:6%;animation-delay:1s">🥕</span><span class="fl" style="bottom:0;left:44%;animation-delay:2s">🍎</span>`;
}
$("#chips").innerHTML = FIL.map(
  ([k, l]) =>
    `<button class="chip" data-f="${k}" aria-pressed="${k === filter}">${l}</button>`,
).join("");
$("#chips").onclick = (e) => {
  const b = e.target.closest("[data-f]");
  if (!b) return;
  filter = b.dataset.f;
  document
    .querySelectorAll(".chip")
    .forEach((c) => c.setAttribute("aria-pressed", c.dataset.f === filter));
  renderGrid();
};
function renderGrid() {
  const L = P.filter(
    (p) =>
      filter === "all" ||
      (filter === "6m" && p.age === "6m") ||
      (filter === "fam" && p.age === "all"),
  );
  $("#grid").innerHTML = L.map((p) => {
    const q = cart[p.id] || 0,
      off = Math.round((1 - p.price / p.mrp) * 100);
    return `<article class="card"><div class="pic" style="background:${p.bg}">${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ""}${off > 0 ? `<span class="off">${off}%<br>off</span>` : ""}${carton(p)}</div>
<div class="info"><h3>${esc(p.name)}</h3>${p.r ? `<div class="stars">★★★★★<small>${esc(p.r)} rating</small></div>` : ""}<div class="tag">${esc(p.tag)}</div>
<div class="price">${inr(p.price)}<s>${inr(p.mrp)}</s></div>
<div class="row">${q ? `<div class="qty"><button data-d="-1" data-id="${p.id}" aria-label="Remove one">−</button><span>${q}</span><button data-d="1" data-id="${p.id}" aria-label="Add one">+</button></div><button class="add" data-open>View cart</button>` : `<button class="add" data-add="${p.id}">🛒 Add to cart</button>`}</div></div></article>`;
  }).join("");
}
$("#grid").onclick = (e) => {
  const a = e.target.closest("[data-add]"),
    d = e.target.closest("[data-d]");
  if (a) {
    change(+a.dataset.add, 1);
    toast("Added to cart");
  } else if (d) change(+d.dataset.id, +d.dataset.d);
  else if (e.target.closest("[data-open]")) openCart();
};
function change(id, d) {
  cart[id] = (cart[id] || 0) + d;
  if (cart[id] <= 0) delete cart[id];
  save();
  update();
}
const items = () =>
  P.filter((p) => cart[p.id]).map((p) => ({ ...p, q: cart[p.id] }));
const sub = () => items().reduce((s, i) => s + i.price * i.q, 0);
const ship = () =>
  sub() === 0
    ? 0
    : FREE_ABOVE && sub() >= FREE_ABOVE
      ? 0
      : shipState === "Karnataka"
        ? SHIP_KA
        : SHIP_OTHER;
function refreshTotals() {
  const a = $("#shipAmt");
  if (!a) return;
  $("#shipLbl").textContent = "Shipping (" + shipState + ")";
  a.textContent = ship() ? inr(ship()) : "Free";
  $("#totAmt").textContent = inr(sub() + ship());
  const b = $("#placeBtn");
  if (b && !b.disabled) b.textContent = "Place order · " + inr(sub() + ship());
}
function update() {
  $("#count").textContent = Object.values(cart).reduce((a, b) => a + b, 0);
  renderGrid();
  if ($("#drawer").classList.contains("on") && stage !== "done") renderCart();
}
function renderCart() {
  const its = items(),
    b = $("#cartBody");
  if (!its.length) {
    b.innerHTML = `<div class="empty">Your cart is empty.<br><br><button class="add" id="keep" style="max-width:230px">Browse cereals</button></div>`;
    $("#keep").onclick = closeCart;
    return;
  }
  b.innerHTML =
    its
      .map(
        (i) =>
          `<div class="line"><img class="mini" src="images/${i.img}" alt=""><div>${esc(i.name)}<small>${inr(i.price)} each</small></div><div class="qty"><button data-d="-1" data-id="${i.id}" aria-label="Remove one">−</button><span>${i.q}</span><button data-d="1" data-id="${i.id}" aria-label="Add one">+</button></div><div style="min-width:60px;text-align:right;font-weight:800">${inr(i.price * i.q)}</div></div>`,
      )
      .join("") +
    `<div class="tot" style="font:600 16px Nunito;margin-bottom:0"><span>Subtotal</span><span>${inr(sub())}</span></div><div class="tot" style="font:600 16px Nunito;margin:4px 0"><span id="shipLbl">Shipping (${esc(shipState)})</span><span id="shipAmt">${ship() ? inr(ship()) : "Free"}</span></div>${FREE_ABOVE && (SHIP_KA || SHIP_OTHER) && sub() < FREE_ABOVE ? `<p class="tag" style="margin:0 0 6px">Add ${inr(FREE_ABOVE - sub())} more for free shipping.</p>` : ""}<div class="tot"><span>Total</span><span id="totAmt">${inr(sub() + ship())}</span></div>
<form id="co" novalidate><h3>Delivery details</h3>
<label>Full name<input name="n" value="${esc(U().name)}" autocomplete="name" required></label>
<label>Phone<input name="p" type="tel" inputmode="numeric" value="${esc(U().phone)}" autocomplete="tel" placeholder="10-digit mobile" required></label>
<label>Email (optional)<input name="e" type="email" value="${esc(U().email)}" autocomplete="email"></label>
<label>Address<textarea name="a" rows="2" autocomplete="street-address" required></textarea></label>
<label>State<select name="s" id="stSel">${STATES.map((x) => `<option ${x === shipState ? "selected" : ""}>${x}</option>`).join("")}</select></label>
<label>Pincode<input name="z" inputmode="numeric" maxlength="6" autocomplete="postal-code" required></label>
<label>Payment</label><div class="pay"><label><input type="radio" name="m" value="Online" checked> Pay online (UPI QR)</label><label><input type="radio" name="m" value="Cash on delivery"> Cash on delivery</label></div>
<div class="err" id="err" role="alert"></div><button class="place" id="placeBtn" type="submit">Place order · ${inr(sub() + ship())}</button></form>`;
  if (!user) {
    $("#co").outerHTML =
      `<div class="needlogin"><p><b>Log in or create an account to place your order.</b> Your cart will be kept.</p><button class="place" id="needLogin" type="button">Log in / Sign up</button></div>`;
    $("#needLogin").onclick = () => openAuth("login");
    return;
  }
  $("#stSel").onchange = () => {
    shipState = $("#stSel").value;
    refreshTotals();
  };
  $("#co").onsubmit = place;
}
$("#cartBody").onclick = (e) => {
  const d = e.target.closest("[data-d]");
  if (d) change(+d.dataset.id, +d.dataset.d);
};
async function place(e) {
  e.preventDefault();
  const f = new FormData(e.target),
    v = (k) => (f.get(k) || "").trim();
  if (v("n").length < 2) return err("Please enter your name.");
  if (!/^[6-9]\d{9}$/.test(v("p").replace(/\D/g, "").slice(-10)))
    return err("Enter a valid 10-digit mobile number.");
  if (v("a").length < 8) return err("Please enter your full address.");
  if (!/^\d{6}$/.test(v("z"))) return err("Pincode should be 6 digits.");
  const btn = e.target.querySelector(".place"),
    label = btn.textContent;
  btn.disabled = true;
  btn.textContent = "Please wait…";
  err("");
  const reset = () => {
    btn.disabled = false;
    btn.textContent = label;
  };
  const cust = {
    name: v("n"),
    phone: v("p"),
    email: v("e"),
    address: v("a"),
    state: v("s"),
    pincode: v("z"),
  };
  const snap = {
    lines: items()
      .map((i) => `${i.q} x ${i.name} = ${inr(i.price * i.q)}`)
      .join("\n"),
    method: v("m"),
  };
  let j;
  try {
    const r = await fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ...cust,
        payment: v("m"),
        items: Object.entries(cart).map(([k, q]) => ({ id: +k, q })),
      }),
    });
    j = await r.json();
    if (!r.ok) {
      reset();
      if (r.status === 401) {
        user = null;
        renderHead();
        renderCart();
        openAuth("login");
        return;
      }
      return err(j.error || "Could not place the order. Please try again.");
    }
  } catch (x) {
    reset();
    return err("Network problem. Please try again.");
  }
  snap.total = j.total;
  snap.cust = cust;
  if (!j.razorpay) return finish(j.id, snap, false);
  if (!window.Razorpay) {
    reset();
    return err(
      "Could not load the payment window. Check your internet and try again.",
    );
  }
  const rz = new Razorpay({
    key: j.razorpay.keyId,
    amount: j.razorpay.amount,
    currency: "INR",
    name: "Satwik Food",
    description: "Order " + j.id,
    order_id: j.razorpay.orderId,
    prefill: { name: cust.name, email: cust.email, contact: cust.phone },
    theme: { color: "#a3282c" },
    ...(QR_ONLY &&
    (QR_ONLY_IN_TEST || !j.razorpay.keyId.startsWith("rzp_test_"))
      ? {
          config: {
            display: {
              blocks: {
                qr: {
                  name: "Pay with UPI QR",
                  instruments: [{ method: "upi", flows: ["qr"] }],
                },
              },
              sequence: ["block.qr"],
              preferences: { show_default_blocks: false },
            },
          },
        }
      : {}),
    handler: async (resp) => {
      try {
        const r = await fetch("/api/payments/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ orderId: j.id, ...resp }),
        });
        if (!r.ok) throw new Error();
        finish(j.id, snap, true);
      } catch (x) {
        stage = "done";
        $("#cartBody").innerHTML =
          `<div class="done"><h3>Payment received</h3><p>We could not confirm it on screen. Your order number is ${j.id}. Please WhatsApp us this number and we will confirm it.</p></div>`;
      }
    },
    modal: {
      ondismiss: () => {
        reset();
        err(
          "Payment was not completed. Your cart is saved, you can try again.",
        );
      },
    },
  });
  rz.on("payment.failed", (r) => {
    reset();
    err(
      "Payment failed: " +
        ((r.error && r.error.description) || "please try again."),
    );
  });
  rz.open();
}
function finish(id, s, paid) {
  const c = s.cust,
    msg = `New order ${id}\n${s.lines}\nTotal: ${inr(s.total)}\nPayment: ${paid ? "Paid online" : "Cash on delivery"}\n\nName: ${c.name}\nPhone: ${c.phone}\nEmail: ${c.email || "-"}\nAddress: ${c.address}, ${c.state}, ${c.pincode}`;
  const url = `https://wa.me/${WHATSAPP}?text=${encodeURIComponent(msg)}`;
  stage = "done";
  cart = {};
  save();
  update();
  $("#cartBody").innerHTML =
    `<div class="done"><h3>${paid ? "Payment successful 🎉" : "Order received 🎉"}</h3><p>Order number <b>${id}</b>. Thank you, ${esc(c.name.split(" ")[0])}! ${paid ? "We have received your payment and will pack your order soon." : "We will call you to confirm delivery. You pay when it arrives."}</p>
<a class="add" style="display:block;text-decoration:none;padding:13px;margin-top:14px" href="${url}" target="_blank" rel="noopener">Send order details on WhatsApp</a><button class="chip" style="margin-top:16px" id="back">Continue shopping</button></div>`;
  $("#back").onclick = () => {
    stage = "cart";
    closeCart();
  };
}
function err(m) {
  $("#err").textContent = m;
}
function openCart() {
  stage = "cart";
  renderCart();
  $("#drawer").classList.add("on");
  $("#scrim").classList.add("on");
  $("#drawer").setAttribute("aria-hidden", "false");
}
function closeCart() {
  $("#drawer").classList.remove("on");
  $("#scrim").classList.remove("on");
  $("#drawer").setAttribute("aria-hidden", "true");
}
$("#openCart").onclick = openCart;
$("#closeCart").onclick = closeCart;
$("#scrim").onclick = closeCart;
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeCart();
});
let tt;
function toast(m) {
  const t = $("#toast");
  t.textContent = m;
  t.classList.add("on");
  clearTimeout(tt);
  tt = setTimeout(() => t.classList.remove("on"), 1400);
}
$("#waLink").href = `https://wa.me/${WHATSAPP}`;
fetch("/api/products")
  .then((r) => r.json())
  .then((d) => {
    P = d;
    renderStage();
    update();
  })
  .catch(() => {
    $("#grid").innerHTML = "<p>Could not load products. Please refresh.</p>";
  });

// ---- accounts ----
function esc(s) {
  return String(s == null ? "" : s).replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
}
let user = null;
const U = () => user || {};
const dlg = $("#dlg");
async function api(url, body) {
  const r = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {},
  );
  let j = {};
  try {
    j = await r.json();
  } catch (e) {}
  return { ok: r.ok, status: r.status, j };
}
function renderHead() {
  $("#acct").textContent = user ? "Hi, " + user.name.split(" ")[0] : "Log in";
}
function openAuth(mode) {
  const su = mode === "signup";
  dlg.innerHTML = `<div class="dbox"><div class="tabs"><button class="chip" data-m="login" aria-pressed="${!su}">Log in</button><button class="chip" data-m="signup" aria-pressed="${su}">Sign up</button><button class="x" id="dx" aria-label="Close" style="margin-left:auto">&times;</button></div>
<form id="af" novalidate>${su ? `<label>Full name<input name="name" autocomplete="name" required></label>` : ""}
<label>Email<input name="email" type="email" autocomplete="email" required></label>
${su ? `<label>Mobile number<input name="phone" type="tel" inputmode="numeric" autocomplete="tel" required></label>` : ""}
<label>Password${su ? " (at least 8 characters)" : ""}<input name="password" type="password" autocomplete="${su ? "new-password" : "current-password"}" required></label>
<div class="err" id="aerr" role="alert"></div><button class="place" type="submit">${su ? "Create account" : "Log in"}</button></form></div>`;
  dlg
    .querySelectorAll("[data-m]")
    .forEach((b) => (b.onclick = () => openAuth(b.dataset.m)));
  $("#dx").onclick = () => dlg.close();
  $("#af").onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target)),
      b = e.target.querySelector(".place");
    b.disabled = true;
    const r = await api(su ? "/api/auth/signup" : "/api/auth/login", f);
    b.disabled = false;
    if (!r.ok)
      return ($("#aerr").textContent =
        r.j.error || "Something went wrong. Please try again.");
    user = r.j.user;
    renderHead();
    dlg.close();
    toast("Welcome, " + user.name.split(" ")[0]);
    if ($("#drawer").classList.contains("on") && stage !== "done") renderCart();
  };
  if (!dlg.open) dlg.showModal();
}
async function openAccount() {
  const isS = user.role === "admin" || user.role === "staff";
  dlg.innerHTML = `<div class="dbox"><div class="tabs"><b style="font:800 22px 'Baloo 2'">Hi, ${esc(user.name.split(" ")[0])}</b><button class="x" id="dx" style="margin-left:auto" aria-label="Close">&times;</button></div>
<p class="tag">${esc(user.email)}</p>${user.role === "admin" || user.role === "staff" ? '<a class="add" style="display:block;text-align:center;text-decoration:none;padding:11px;margin-bottom:10px" href="/admin.html">Open staff panel</a>' : ""}
<h3 style="font-size:20px;margin:6px 0">${isS ? "Customer orders" : "My orders"}</h3><div id="mo">Loading…</div><button class="chip" id="lo" style="margin-top:14px">Log out</button></div>`;
  $("#dx").onclick = () => dlg.close();
  $("#lo").onclick = async () => {
    await api("/api/auth/logout", {});
    user = null;
    renderHead();
    dlg.close();
    toast("Logged out");
    if ($("#drawer").classList.contains("on") && stage !== "done") renderCart();
  };
  if (!dlg.open) dlg.showModal();
  if (isS) {
    const q = await api("/api/admin/stats"),
      x = q.j || {},
      todo = x.toConfirm || 0,
      all = x.total || 0;
    $("#mo").innerHTML = q.ok
      ? `<b>${todo}</b> order${todo === 1 ? "" : "s"} waiting to be confirmed<br>${all} order${all === 1 ? "" : "s"} in total. Open the staff panel to see and update them.`
      : "Could not load orders.";
    return;
  }
  const r = await api("/api/my-orders");
  $("#mo").innerHTML = !r.ok
    ? "Could not load orders."
    : r.j.length
      ? r.j
          .map(
            (o) =>
              `<div class="mord"><div><b>${esc(o.id)}</b> <span class="st st-${esc(o.status)}">${esc(o.status)}</span> <span class="st st-${o.paymentStatus === "paid" ? "paid" : "pending"}">${o.paymentStatus === "paid" ? "Paid" : "Payment pending"}</span></div><div class="tag">${new Date(o.createdAt).toLocaleDateString("en-IN")} · ${esc(o.items.map((i) => i.qty + " x " + i.name).join(", "))}</div><div><b>${inr(o.total)}</b> · ${esc(o.payment)}</div></div>`,
          )
          .join("")
      : "No orders yet.";
}
$("#acct").onclick = () => (user ? openAccount() : openAuth("login"));
api("/api/auth/me").then((r) => {
  if (r.ok && r.j.user) {
    user = r.j.user;
    renderHead();
  }
});
fetch("/api/settings")
  .then((r) => r.json())
  .then((d) => {
    if (Number.isFinite(+d.shippingKarnataka)) SHIP_KA = +d.shippingKarnataka;
    if (Number.isFinite(+d.shippingOther)) SHIP_OTHER = +d.shippingOther;
    FREE_ABOVE = +d.freeAbove || 0;
    const n = $("#shipnote");
    if (n && (SHIP_KA || SHIP_OTHER))
      n.textContent =
        "Shipping " +
        inr(SHIP_KA) +
        " within Karnataka, " +
        inr(SHIP_OTHER) +
        " outside" +
        (FREE_ABOVE
          ? ". Free on orders of " + inr(FREE_ABOVE) + " or more."
          : ".");
    update();
  })
  .catch(() => {});
