(function () {
  var f = document.getElementById('login'), msg = document.getElementById('msg'), go = document.getElementById('go');
  f.addEventListener('submit', function (e) {
    e.preventDefault();
    var u = document.getElementById('u').value.trim(), p = document.getElementById('p').value;
    if (!u || !p) { msg.className = 'msg err'; msg.textContent = 'Enter your username and password.'; return; }
    go.disabled = true; msg.className = 'msg'; msg.textContent = 'Signing in...';
    fetch('/api/admin/login', {
      method: 'POST', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ username: u, password: p })
    }).then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) throw new Error(x.j.error || 'Could not sign in');
        location.href = '/admin';
      })
      .catch(function (err) { msg.className = 'msg err'; msg.textContent = err.message; document.getElementById('p').value = ''; go.disabled = false; });
  });
})();
