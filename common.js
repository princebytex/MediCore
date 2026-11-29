/* MediCore shared helpers (API address, login check, small utilities) */
(function () {
  // Frontend and API are served by the same Node.js app in production.
  // This also works locally when you run: npm start
  var host = window.location.hostname;
  var isLocal = host === "localhost" || host === "127.0.0.1" || host === "";
  window.MEDICORE_API = isLocal ? "http://localhost:3000" : window.location.origin;

  var KEYS = ["medicore_user", "medicore_token"];

  function clearAuth() {
    KEYS.forEach(function (k) {
      localStorage.removeItem(k);
      sessionStorage.removeItem(k);
    });
  }

  function getAuth() {
    var user =
      localStorage.getItem("medicore_user") ||
      sessionStorage.getItem("medicore_user");
    var token =
      localStorage.getItem("medicore_token") ||
      sessionStorage.getItem("medicore_token");
    if (!user || !token) return null;
    try {
      return { user: JSON.parse(user), token: token };
    } catch (e) {
      return null;
    }
  }

  function goLogin() {
    window.location.replace("login.html");
  }

  // Redirects away if the visitor is not logged in with the right role.
  function requireRole(role) {
    var auth = getAuth();
    if (!auth) {
      clearAuth();
      goLogin();
      throw new Error("Authentication required.");
    }
    if (auth.user.role !== role) {
      alert("Access denied. " + role + " account required.");
      goLogin();
      throw new Error("Wrong role.");
    }
    return auth;
  }

  async function api(path, options) {
    options = options || {};
    var auth = getAuth();
    var headers = Object.assign({}, options.headers || {});
    if (auth) headers.Authorization = "Bearer " + auth.token;
    if (options.body && typeof options.body !== "string") {
      headers["Content-Type"] = "application/json";
      options = Object.assign({}, options, { body: JSON.stringify(options.body) });
    }

    var response;
    try {
      response = await fetch(window.MEDICORE_API + path, Object.assign({}, options, { headers: headers }));
    } catch (e) {
      throw new Error("Cannot connect to the server. Please check that the backend is running.");
    }

    if (options.raw) return response;

    var data = await response.json().catch(function () {
      return {};
    });

    if (response.status === 401) {
      clearAuth();
      goLogin();
      throw new Error(data.message || "Session expired.");
    }
    if (!response.ok) throw new Error(data.message || "Request failed.");
    return data;
  }

  var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

  function fmtDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
    if (!m) return "—";
    return Number(m[3]) + " " + MONTHS[Number(m[2]) - 1] + " " + m[1];
  }

  function pad(n, len) {
    return String(n).padStart(len || 2, "0");
  }

  function todayISO() {
    var d = new Date();
    return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate());
  }

  function fillProfile(name) {
    var n = String(name || "").trim();
    var strong = document.querySelector(".profile-name strong");
    var avatar = document.querySelector(".avatar");
    if (strong && n) strong.textContent = n;
    if (avatar && n) avatar.textContent = n.replace(/^(dr|prof)\.?\s+/i, "").charAt(0).toUpperCase();
  }

  // Build a table row. Each cell is a string or a DOM node.
  function tr(cells) {
    var row = document.createElement("tr");
    cells.forEach(function (c) {
      var td = document.createElement("td");
      if (c instanceof Node) td.appendChild(c);
      else td.textContent = c;
      row.appendChild(td);
    });
    return row;
  }

  function messageRow(tbody, cols, text) {
    tbody.replaceChildren();
    var row = document.createElement("tr");
    var td = document.createElement("td");
    td.colSpan = cols;
    td.textContent = text;
    row.appendChild(td);
    tbody.appendChild(row);
  }

  function statusBadge(status) {
    var span = document.createElement("span");
    span.className = "status " + String(status || "").toLowerCase();
    span.textContent = status;
    return span;
  }

  function logout() {
    clearAuth();
    goLogin();
  }

  document.addEventListener("DOMContentLoaded", function () {
    document.querySelectorAll('.side-bottom a[href="login.html"]').forEach(function (a) {
      a.addEventListener("click", function (e) {
        e.preventDefault();
        logout();
      });
    });
  });

  window.MediCore = {
    getAuth: getAuth,
    clearAuth: clearAuth,
    requireRole: requireRole,
    api: api,
    fmtDate: fmtDate,
    pad: pad,
    todayISO: todayISO,
    fillProfile: fillProfile,
    tr: tr,
    messageRow: messageRow,
    statusBadge: statusBadge,
    logout: logout,
    aptId: function (id) { return "APT-" + pad(id, 3); },
    rxId: function (id) { return "RX-" + pad(id, 3); },
  };
})();
